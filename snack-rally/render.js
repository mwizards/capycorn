/* =====================================================================
 * SNACK RALLY - render.js : the scene renderer (SR.render). Core file.
 * =====================================================================
 * Draws a race with SR.gl: track, sky, scenery, karts, entities, boxes,
 * particles, speech bubbles and status effects; owns the cameras and the
 * split-screen viewports; reacts to sim events with particle bursts; drops
 * quality automatically when frames run long.
 *
 * GAME-FACING API (game.js calls these)
 *   R.init(canvas) -> bool          creates the WebGL context
 *   R.setTrack(trackOrId)           build (cached) meshes + look for a track
 *   R.setRace(race|null)            attach to a race (subscribes to events)
 *   R.setViews(views)               views = [{player, kart, rect:{x,y,w,h}
 *                                   fractions of the canvas}]; render adds
 *                                   view.cam (SR.gl camera, use cam.project
 *                                   for DOM bubbles) and view.px (CSS px rect)
 *   R.frame(race, views, alpha, dt, time)   draw one frame. alpha = sim
 *                                   interpolation (accumulator / SR.DT), dt =
 *                                   real seconds (0 while paused)
 *   R.snapCameras()                 jump cameras to their targets (warp/start)
 *   R.camMode = 'chase'|'top'|'orbit'   R.setQuality(level 0..2, auto)
 *   view.camMode overrides it per view ('drone' = high side camera for the
 *   menu backdrop, view.droneSide = 1|-1)
 *   R.kartFade(kart, pose, viewIdx, dt) -> 0..1  rivals right under a chase
 *   camera are hidden quickly instead of drawn as a big see-through smear
 *
 * LANE-FACING API
 *   R.burst(kind, x, y, z, opts)    particle burst by SR.fx kind (fx.js doc)
 *   R.particle(p)                   add one raw particle (fx.js doc)
 *   R.say(kart, text, {dur, color, size})   comic speech bubble over a kart
 *   R.shake(kart, amount)           shake the camera of the view showing kart
 *   R.reactions[eventType] = fn(ev) built-in event reactions (replaceable);
 *                                   SR.fx.react(ev, R) runs first and may
 *                                   return true to skip them
 *   R.hornWords[racerId]            word shown when a racer honks
 *   Gadget defs / entity behaviours may carry hitWord (bubble over the
 *   victim) and gadget defs useWord (bubble over the user): a string or
 *   fn(ev) -> string. R.say(...) also emits SR.events 'say' {kart, text}.
 *   R.zoneStyles[kind] = {tex: 'water'|'mud'|'slick'|'road'|'deep'|'grass'|
 *        null, color:[r,g,b], scroll:[u,v] per s, unlit, alpha}   zone looks
 *   R.kartPose(kart, alpha, time, dt, out)  the default pose (pure)
 *   R.kartParts(racerId)            built kart parts (models.js doc)
 *   R.modelMesh(id)                 cached mesh for a model id (with fallback)
 *   Entities draw by entity.model at (lerped) x,y,z, yaw = heading, scale =
 *   entity.scale; entity.hidden = true skips one (logic-only entities).
 *   R.util.rng / clearOfTrack / edgePoint / subPath / zoneTex   (see scenery.js)
 *   R.trackGeometry(track, look)    the static track as SR.gl builders (pure)
 *   R.look(trackDef)                resolved LOOK of a track (below)
 *   R.warnings[]                    missing models, failing hooks (deduped)
 *   R.stats {frames, drawCalls, sprites, particles, quality}
 *
 * POSE (what render computes for a kart each frame; SR.models[...].pose may
 * change it before drawing): {x, y, z, heading (travel), yaw (drawn, incl.
 * spin-out and drift slide), pitch (+ = nose down), roll (+ = left side up),
 * sx, sy, sz (squash), wheelSpin (rad), steer (front-wheel yaw rad), bob,
 * flash 0..1, alpha, tint|null, visible, drift (-1|0|1), head [x,y,z] world
 * (filled after the matrix is known), matrix (Float32Array, after)}
 *
 * TRACK LOOK keys (all optional, on the track def; colours [r,g,b]):
 *   road: 'asphalt'|'dirt'|'boards'      ground: 'grass'|'sand'|'rock'
 *   barrier: 'hay'|'cushion'|'fence'|'rocks'|'none'   curbs: true|false
 *   palette: {road, roadLine (alias edge), roadDash, grass, grass2, shoulder,
 *     curbA, curbB, barrierA, barrierB, startA, startB, hills:[...]}
 *   sky: {top, horizon, bottom, sun:{dir,color,size}|false, clouds:{...}|false}
 *        (horizon defaults to fog.color, then to sky.bottom)
 *   fog: {color, near, far}    light: {dir, color, sky, ground} (SR.gl)
 *   hills: {style:'hills'|'mesas', colors, count, minH, maxH, seed} | false
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var R = SR.render = SR.render || {};
  var G = SR.gl, m4 = G.m4;
  var TAU = Math.PI * 2;
  var WHEEL_R = 0.38;

  R.camMode = 'chase';
  R.warnings = [];
  R.ready = false;
  R.race = null;
  R.T = null;
  R.cams = [];
  R.stats = { frames: 0, drawCalls: 0, sprites: 0, particles: 0, quality: 2 };

  /* ------------------------------------------------------------ helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function shade(c, k) { return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)]; }
  function css(c, a) {
    var s = Math.round(clamp(c[0], 0, 1) * 255) + ',' + Math.round(clamp(c[1], 0, 1) * 255) + ',' + Math.round(clamp(c[2], 0, 1) * 255);
    return a == null ? 'rgb(' + s + ')' : 'rgba(' + s + ',' + a + ')';
  }
  function damp(k, dt) { return 1 - Math.exp(-k * dt); }
  function rr(a) { return Array.isArray(a) ? a[0] + Math.random() * (a[1] - a[0]) : (a || 0); }
  var warned = {};
  function warn(msg) {
    if (warned[msg]) return;
    warned[msg] = true; R.warnings.push(msg);
    if (typeof console !== 'undefined') console.warn('[snack-rally render] ' + msg);
  }
  R.warn = warn;

  /* ------------------------------------------------------------ look */
  var DEF_PAL = {
    road: [0.56, 0.55, 0.62], roadLine: [1, 0.98, 0.92], roadDash: [1, 0.84, 0.3],
    grass: [0.48, 0.77, 0.34], grass2: [0.4, 0.69, 0.3], shoulder: [0.62, 0.8, 0.38],
    curbA: [0.93, 0.27, 0.25], curbB: [0.97, 0.96, 0.92],
    barrierA: [0.98, 0.82, 0.38], barrierB: [0.9, 0.68, 0.27],
    startA: [1, 1, 1], startB: [0.16, 0.13, 0.15], hills: null
  };
  var DEF_SKY = { top: [0.33, 0.62, 0.95], horizon: [0.84, 0.92, 1.0], bottom: [0.72, 0.84, 0.62],
    sun: { dir: [0.5, 0.42, 0.75], color: [1, 0.9, 0.55], size: 0.07 }, clouds: { count: 6, seed: 5 } };
  var DEF_LIGHT = { dir: [0.5, 0.85, 0.45] };

  R.look = function (def) {
    def = def || {};
    var P = {}, k;
    for (k in DEF_PAL) P[k] = DEF_PAL[k];
    if (def.palette) for (k in def.palette) P[k] = def.palette[k];
    if (def.palette && def.palette.edge && !def.palette.roadLine) P.roadLine = def.palette.edge;
    if (def.palette && def.palette.grass && !def.palette.grass2) P.grass2 = shade(def.palette.grass, 0.88);
    if (def.palette && def.palette.grass && !def.palette.shoulder) P.shoulder = mix(def.palette.grass, [1, 0.95, 0.6], 0.22);
    var sky = {};
    for (k in DEF_SKY) sky[k] = DEF_SKY[k];
    if (def.sky) for (k in def.sky) sky[k] = def.sky[k];
    if (!(def.sky && def.sky.horizon)) sky.horizon = (def.fog && def.fog.color) || (def.sky && def.sky.bottom) || DEF_SKY.horizon;
    if (!(def.sky && def.sky.bottom)) sky.bottom = mix(sky.horizon, P.grass, 0.5);
    var fog = { color: (def.fog && def.fog.color) || sky.horizon, near: def.fog && def.fog.near != null ? def.fog.near : 110,
      far: def.fog && def.fog.far != null ? def.fog.far : 430 };
    var light = {};
    for (k in DEF_LIGHT) light[k] = DEF_LIGHT[k];
    if (def.light) for (k in def.light) light[k] = def.light[k];
    var ground = def.ground || 'grass';
    var hills = def.hills === false ? false : {};
    if (hills) {
      hills.style = ground === 'rock' ? 'mesas' : 'hills';
      if (P.hills) hills.colors = P.hills;
      if (def.hills) for (k in def.hills) hills[k] = def.hills[k];
    }
    return { road: def.road || 'asphalt', ground: ground, barrier: def.barrier || 'hay', curbs: def.curbs !== false,
      palette: P, sky: sky, fog: fog, light: light, hills: hills };
  };

  /* ------------------------------------------------------------ zone looks */
  R.zoneStyles = {
    boost: { tex: 'chevron', color: [1, 1, 1], scroll: [0, -1.6], unlit: true },
    water: { tex: 'water', color: [0.85, 0.95, 1], scroll: [0.02, -0.12] },
    shallow: { tex: 'water', color: [0.95, 1, 1], scroll: [0.02, -0.12] },
    deep: { tex: 'water', color: [0.55, 0.65, 0.9], scroll: [0.01, -0.08] },
    mud: { tex: 'mud', color: [1, 1, 1] },
    slick: { tex: 'slick', color: [1, 1, 1], scroll: [0, -0.05] },
    pave: { tex: 'road', color: [1, 1, 1] },
    grass: { tex: 'grass', color: [1, 1, 1] }
  };

  /* ------------------------------------------------------------ utilities for lanes */
  R.util = {
    rng: function (seed) { return G.rng(seed >>> 0); },
    clearOfTrack: function (track, x, z, margin) {
      var S = track.samples, m = margin || 0;
      for (var i = 0; i < S.length; i++) {
        var s = S[i], r = s.hw + s.sh + m + 1.2;
        var dx = s.x - x, dz = s.z - z;
        if (dx * dx + dz * dz < r * r) return false;
      }
      return true;
    },
    edgePoint: function (track, d, side, extra) {
      var p = track.pointAt(d, 0);
      return track.pointAt(d, (side < 0 ? -1 : 1) * (p.hw + p.sh + (extra || 0)));
    },
    /* points along the centre line from d0 for len metres -> [[x,0,z],...] plus hw per point */
    subPath: function (track, d0, len, step) {
      step = step || 1;
      var n = Math.max(2, Math.ceil(len / step) + 1), path = [], hw = [], tmp = {};
      for (var i = 0; i < n; i++) {
        var p = track.pointAt(d0 + len * i / (n - 1), 0, tmp);
        path.push([p.x, 0, p.z]); hw.push(p.hw);
      }
      return { path: path, hw: hw };
    },
    /* the scrolling 'water' (or any zone) texture, for scenery; browser only (R.ready) */
    zoneTex: function (name, look) { return zoneTex(name, look); }
  };

  /* ------------------------------------------------------------ static track geometry (pure) */
  R.trackGeometry = function (track, look) {
    look = look || R.look(track.def);
    var S = track.samples, n = S.length, P = look.palette, i;
    var path = [], hw = [], nhw = [], wall = [], nwall = [];
    for (i = 0; i < n; i++) {
      var s = S[i];
      path.push([s.x, 0, s.z]); hw.push(s.hw); nhw.push(-s.hw); wall.push(s.hw + s.sh); nwall.push(-(s.hw + s.sh));
    }
    function edgePath(side, off) {
      var out = [];
      for (var j = 0; j < n; j++) { var q = S[j], l = side * (q.hw + off(q)); out.push([q.x + q.nx * l, 0, q.z + q.nz * l]); }
      return out;
    }
    var geo = {};
    var b = G.builder();
    b.ribbon({ path: path, closed: true, from: nhw, to: hw, y: 0.02, vScale: 12 });
    geo.road = b;

    b = G.builder();
    var shoulderCol = mix([1, 1, 1], P.shoulder, 0.0);
    b.ribbon({ path: path, closed: true, from: hw, to: wall, y: 0.01, vScale: 10, color: shoulderCol });
    b.ribbon({ path: path, closed: true, from: nwall, to: nhw, y: 0.01, vScale: 10, color: shoulderCol });
    geo.shoulder = b;

    if (look.curbs) {
      b = G.builder();
      [-1, 1].forEach(function (side) {
        b.extrude({ path: edgePath(side, function () { return 0.55; }), closed: true,
          shape: [[-0.6, 0], [0.6, 0], [0.5, 0.13], [-0.5, 0.13]],
          colorFn: function (seg) { return Math.floor(seg / 2) % 2 ? P.curbA : P.curbB; } });
      });
      geo.curbs = b;
    }

    var bs = look.barrier;
    if (bs && bs !== 'none') {
      b = G.builder();
      var A = P.barrierA, B = P.barrierB;
      if (bs === 'cushion') { A = [0.93, 0.27, 0.25]; B = [0.97, 0.96, 0.92]; }
      if (bs === 'rocks') { A = shade(P.grass, 0.75); B = shade(P.grass, 0.62); }
      [-1, 1].forEach(function (side) {
        var ep = edgePath(side, function (q) { return q.sh + 0.6; });
        if (bs === 'fence') {
          b.extrude({ path: ep, closed: true, shape: [[-0.08, 0.55], [0.08, 0.55], [0.08, 0.7], [-0.08, 0.7]], color: [0.98, 0.97, 0.94] });
          b.extrude({ path: ep, closed: true, shape: [[-0.08, 0.95], [0.08, 0.95], [0.08, 1.1], [-0.08, 1.1]], color: [0.98, 0.97, 0.94] });
          for (var j = 0; j < n; j += 2) b.box({ size: [0.22, 1.3, 0.22], at: [ep[j][0], 0.65, ep[j][2]], color: [0.96, 0.95, 0.9] });
        } else {
          b.extrude({ path: ep, closed: true, flat: bs === 'rocks',
            shape: [[-0.62, 0], [0.62, 0], [0.64, 0.55], [0.42, 0.92], [-0.42, 0.92], [-0.64, 0.55]],
            colorFn: function (seg) { return Math.floor(seg / 2) % 2 ? A : B; } });
        }
      });
      geo.barrier = b;
    }

    /* start line + arch */
    var st = R.util.subPath(track, -1.6, 3.2, 0.4);
    b = G.builder();
    b.ribbon({ path: st.path, closed: false, from: st.hw.map(function (v) { return -v; }), to: st.hw, y: 0.05, vScale: 3.2,
      uRepeat: Math.max(2, Math.round(st.hw[0] * 2 / 3.2)) });
    geo.startLine = b;
    b = G.builder();
    var p0 = track.pointAt(0, 0), span = p0.hw + p0.sh + 1.8, H = 7;
    b.push({ at: [p0.x, 0, p0.z], rot: [0, p0.heading, 0] });
    b.cylinder({ r: 0.45, h: H, seg: 10, at: [span, H / 2, 0], color: P.startA });
    b.cylinder({ r: 0.45, h: H, seg: 10, at: [-span, H / 2, 0], color: P.startA });
    var cells = Math.max(6, Math.round(span * 2 / 1.5)), cw = span * 2 / cells;
    for (i = 0; i < cells; i++) for (var row = 0; row < 2; row++) {
      b.box({ size: [cw, 0.7, 0.5], at: [-span + cw * (i + 0.5), H - 0.35 + row * 0.7, 0],
        color: (i + row) % 2 ? P.startA : P.startB, outline: false });
    }
    b.box({ size: [span * 2 + 1, 1.6, 0.44], at: [0, H + 0.35, 0], color: [0.2, 0.15, 0.2] });   /* hull for the banner */
    b.pop();
    geo.arch = b;

    /* zones */
    geo.zones = {}; geo.boost = null; geo.ramps = null;
    track.zones.forEach(function (z) {
      if (z.launch) {
        if (!geo.ramps) geo.ramps = G.builder();
        var mid = track.pointAt(z.d0 + z.len / 2, (z.latMin + z.latMax) / 2), w = z.latMax - z.latMin;
        geo.ramps.wedge({ size: [w, 1.0, z.len], at: [mid.x, 0, mid.z], rot: [0, mid.heading, 0],
          colorFn: function (p) { return Math.floor((p[0] + w) / 1.2) % 2 ? [1, 0.82, 0.25] : [0.93, 0.33, 0.24]; } });
        return;
      }
      var key = z.boost ? 'boost' : z.kind;
      var style = R.zoneStyles[key] || (z.effect === 'splash' ? R.zoneStyles.water : z.effect === 'mud' ? R.zoneStyles.mud : null);
      if (!style) return;
      var sp = R.util.subPath(track, z.d0, z.len, 1);
      var bb;
      if (key === 'boost') bb = geo.boost || (geo.boost = G.builder());
      else bb = geo.zones[key] || (geo.zones[key] = G.builder());
      bb.ribbon({ path: sp.path, closed: false, from: z.latMin, to: z.latMax, y: key === 'boost' ? 0.05 : 0.035,
        vScale: key === 'boost' ? 2.5 : 6, uRepeat: key === 'boost' ? 1 : Math.max(1, Math.round((z.latMax - z.latMin) / 6)), color: style.color });
      bb.zoneStyle = style;
    });

    /* scenery features: merged into one builder through SR.models add() */
    if (track.scenery.length) {
      b = G.builder();
      track.scenery.forEach(function (f) {
        var def = SR.models.get(f.model);
        if (!def || !def.add) { warn('scenery model "' + f.model + '" has no add()'); return; }
        b.push({ at: [f.x, f.y || 0, f.z], rot: [0, f.heading + (f.rot || 0), 0], scale: f.scale || 1 });
        try { def.add(b, f); } catch (e) { warn('scenery model ' + f.model + ': ' + e.message); }
        b.pop();
      });
      geo.sceneryFeatures = b;
    }

    var bd = track.bounds, cx = (bd.minX + bd.maxX) / 2, cz = (bd.minZ + bd.maxZ) / 2;
    var ext = Math.max(bd.maxX - bd.minX, bd.maxZ - bd.minZ) / 2;
    geo.center = [cx, 0, cz]; geo.extent = ext;
    return geo;
  };

  /* ------------------------------------------------------------ textures (browser only) */
  var texCache = {};
  function tex(name, look, draw, opts) {
    var key = name + '|' + JSON.stringify(look ? look.palette : 0) + '|' + (look ? look.road + look.ground : '');
    if (texCache[key]) return texCache[key];
    var t = G.makeTexture(opts && opts.w || 256, opts && opts.h || 256, draw, { repeat: true });
    texCache[key] = t;
    return t;
  }
  function texRoad(look) {
    var P = look.palette, style = look.road;
    return tex('road', look, function (ctx, w, h) {
      var r = G.rng(9), i;
      ctx.fillStyle = css(P.road); ctx.fillRect(0, 0, w, h);
      if (style === 'boards') {
        for (var y = 0; y < h; y += 32) {
          ctx.fillStyle = css(shade(P.road, 0.9 + r() * 0.2)); ctx.fillRect(0, y, w, 30);
          ctx.fillStyle = css(shade(P.road, 0.55)); ctx.fillRect(0, y + 30, w, 2);
          for (i = 0; i < 6; i++) { ctx.fillStyle = css(shade(P.road, 0.75)); ctx.fillRect(r() * w, y + 4 + r() * 22, 30 + r() * 40, 1.5); }
          ctx.fillStyle = css(shade(P.road, 0.45)); ctx.fillRect(10, y + 14, 3, 3); ctx.fillRect(w - 13, y + 14, 3, 3);
        }
        return;
      }
      for (i = 0; i < 1600; i++) {
        ctx.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(30,20,50,0.10)';
        ctx.fillRect(r() * w, r() * h, 2 + r() * 2, 2 + r() * 2);
      }
      if (style === 'dirt') {
        ctx.fillStyle = css(shade(P.road, 0.82), 0.6);
        ctx.fillRect(w * 0.26, 0, w * 0.1, h); ctx.fillRect(w * 0.64, 0, w * 0.1, h);
        for (i = 0; i < 60; i++) { ctx.fillStyle = css(shade(P.road, 0.7 + r() * 0.5)); ctx.beginPath(); ctx.arc(r() * w, r() * h, 1.5 + r() * 2.5, 0, TAU); ctx.fill(); }
        return;
      }
      ctx.fillStyle = css(P.roadLine); ctx.fillRect(6, 0, 7, h); ctx.fillRect(w - 13, 0, 7, h);
      ctx.fillStyle = css(P.roadDash); ctx.fillRect(w / 2 - 3, 0, 6, h * 0.5);
    });
  }
  function texGround(look, which) {
    var P = look.palette, g = look.ground;
    return tex('ground-' + which, look, function (ctx, w, h) {
      var r = G.rng(which === 'shoulder' ? 5 : 3), i;
      var base = which === 'shoulder' ? P.shoulder : P.grass;
      ctx.fillStyle = css(base); ctx.fillRect(0, 0, w, h);
      var cols = [shade(base, 0.9), shade(base, 1.08), which === 'shoulder' ? shade(base, 0.8) : P.grass2, shade(base, 1.15)];
      for (i = 0; i < 900; i++) {
        var x = r() * w, y = r() * h;
        ctx.fillStyle = css(cols[i % 4]);
        if (g === 'grass') ctx.fillRect(x, y, 2 + r() * 3, 5 + r() * 6);
        else { ctx.beginPath(); ctx.arc(x, y, 1 + r() * 2.5, 0, TAU); ctx.fill(); }
      }
      if (g === 'grass' && which !== 'shoulder') {
        for (i = 0; i < 14; i++) {
          var fx = r() * w, fy = r() * h;
          ctx.fillStyle = ['#fff6d5', '#ffd1e8', '#ffffff'][i % 3];
          ctx.beginPath(); ctx.arc(fx, fy, 3, 0, TAU); ctx.fill();
          ctx.fillStyle = '#ffcf3a'; ctx.beginPath(); ctx.arc(fx, fy, 1.3, 0, TAU); ctx.fill();
        }
      }
    });
  }
  function texChecker(look) {
    var P = look.palette;
    return tex('checker', look, function (ctx, w, h) {
      ctx.fillStyle = css(P.startA); ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = css(P.startB); ctx.fillRect(0, 0, w / 2, h / 2); ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
    }, { w: 64, h: 64 });
  }
  function texZone(kind, look) {
    return tex('zone-' + kind, look, function (ctx, w, h) {
      var r = G.rng(kind.length * 7), i;
      if (kind === 'chevron') {
        ctx.fillStyle = '#ff8a1f'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffd23f'; ctx.fillRect(0, 0, 18, h); ctx.fillRect(w - 18, 0, 18, h);
        ctx.fillStyle = '#fffbe8'; ctx.lineJoin = 'round';
        /* chevron pointing toward +v (down the canvas) = the driving direction */
        ctx.beginPath(); ctx.moveTo(34, 40); ctx.lineTo(w / 2, 150); ctx.lineTo(w - 34, 40); ctx.lineTo(w - 34, 100);
        ctx.lineTo(w / 2, 210); ctx.lineTo(34, 100); ctx.closePath(); ctx.fill();
      } else if (kind === 'water') {
        ctx.fillStyle = '#3cc3e0'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        for (i = 0; i < 22; i++) {
          var x = r() * w, y = r() * h, l = 14 + r() * 26;
          for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) {
            ctx.beginPath(); ctx.arc(x + dx * w, y + dy * h, l, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
          }
        }
      } else if (kind === 'mud') {
        ctx.fillStyle = '#7a5232'; ctx.fillRect(0, 0, w, h);
        for (i = 0; i < 70; i++) {
          ctx.fillStyle = ['#5e3d22', '#8d6240', '#6a4529'][i % 3];
          var mx = r() * w, my = r() * h, mr = 6 + r() * 16;
          for (var ex = -1; ex <= 1; ex++) for (var ey = -1; ey <= 1; ey++) { ctx.beginPath(); ctx.arc(mx + ex * w, my + ey * h, mr, 0, TAU); ctx.fill(); }
        }
      } else if (kind === 'slick') {
        ctx.fillStyle = '#d987ff'; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 5;
        for (i = 0; i < 10; i++) { ctx.beginPath(); ctx.arc(r() * w, r() * h, 10 + r() * 30, 0, 4); ctx.stroke(); }
      }
    });
  }
  function zoneTex(name, look) {
    if (name === 'road') return texRoad(look);
    if (name === 'grass') return texGround(look, 'ground');
    if (name === 'deep') return texZone('water', look);
    return texZone(name, look);
  }

  /* ------------------------------------------------------------ track setup */
  function freeTrack(T) {
    if (!T) return;
    T.draws.forEach(function (d) { if (d.mesh && d.own) G.freeMesh(d.mesh); });
    var sc = T.scenery;
    if (sc && sc.own) sc.own.forEach(function (m) { G.freeMesh(m); });
    if (sc && sc.tex) G.freeTexture(sc.tex);
  }
  R.setTrack = function (track) {
    if (typeof track === 'string') track = SR.track.get(track);
    if (!track) return;
    if (R.T && R.T.track === track) { applyLook(R.T.look); return R.T; }
    freeTrack(R.T);
    var look = R.look(track.def), geo = R.trackGeometry(track, look);
    var T = { track: track, look: look, geo: geo, draws: [], animated: [], scenery: null };
    function add(builder, name, opts, outline) {
      if (!builder || !builder.data.length) return null;
      var mesh = builder.build({ name: name, outline: !!outline });
      var d = { mesh: mesh, opts: opts || {}, own: true, name: name };
      T.draws.push(d);
      return d;
    }
    if (R.ready) {
      var size = 2 * (geo.extent + 420), gb = G.builder();
      gb.quad({ size: [size, size], uv: [size / 10, size / 10], at: geo.center });
      add(gb, 'ground', { tex: texGround(look, 'ground'), outline: false });
      add(geo.shoulder, 'shoulder', { tex: texGround(look, 'shoulder'), offset: 1 });
      add(geo.road, 'road', { tex: texRoad(look), offset: 2 });
      add(geo.curbs, 'curbs', {}, true);
      add(geo.barrier, 'barrier', {}, true);
      add(geo.startLine, 'startline', { tex: texChecker(look), offset: 4 });
      add(geo.arch, 'arch', {}, true);
      add(geo.ramps, 'ramps', {}, true);
      Object.keys(geo.zones).forEach(function (k) {
        var st = geo.zones[k].zoneStyle || {};
        var d = add(geo.zones[k], 'zone-' + k, { tex: st.tex ? zoneTex(st.tex, look) : null, offset: 3, unlit: !!st.unlit, alpha: st.alpha });
        if (d && st.scroll) T.animated.push({ d: d, scroll: st.scroll });
      });
      if (geo.boost) {
        var bst = R.zoneStyles.boost;
        var bd = add(geo.boost, 'boost', { tex: zoneTex(bst.tex, look), offset: 4, unlit: true });
        if (bd && bst.scroll) T.animated.push({ d: bd, scroll: bst.scroll });
      }
      add(geo.sceneryFeatures, 'scenery-features', {}, true);
      if (look.hills) {
        var ho = { radius: geo.extent + 150, center: geo.center, seed: 4 };
        for (var k in look.hills) ho[k] = look.hills[k];
        T.draws.push({ mesh: G.buildHills(ho), opts: { fog: 0.3 }, own: true, name: 'hills' });
      }
      if (SR.scenery && typeof SR.scenery.build === 'function') {
        try {
          var sc = SR.scenery.build(track, G, R) || {};
          var list = Array.isArray(sc) ? sc : (sc.meshes || []);
          list.forEach(function (m) {
            if (!m) return;
            if (m.mesh) T.draws.push({ mesh: m.mesh, opts: m.opts || {}, own: true, name: 'scenery' });
            else T.draws.push({ mesh: m, opts: {}, own: true, name: 'scenery' });
          });
          T.scenery = sc;
        } catch (e) { warn('SR.scenery.build failed: ' + e.message); }
      }
    }
    R.T = T;
    applyLook(look);
    return T;
  };
  function applyLook(look) {
    if (!R.ready) return;
    var s = look.sky;
    G.setSky({ top: s.top, horizon: s.horizon, bottom: s.bottom, sun: s.sun, clouds: s.clouds, fogMatches: false });
    G.setFog(look.fog.color, look.fog.near, look.fog.far);
    G.setLight(look.light);
  }

  /* ------------------------------------------------------------ models */
  var partsCache = {}, meshCache = {};
  R.invalidateModels = function () { partsCache = {}; meshCache = {}; };
  function builtinKart(racer) {
    var c = racer ? racer.colors : { kart: [0.9, 0.3, 0.3], main: [0.7, 0.5, 0.3], second: [0.3, 0.4, 0.8], accent: [1, 0.8, 0.2] };
    var b = G.builder();
    b.roundBox({ size: [1.6, 0.45, 2.5], r: 0.15, at: [0, 0.55, 0], color: c.kart });
    b.capsule({ r: 0.4, h: 1.0, at: [0, 1.2, -0.2], color: c.second });
    b.sphere({ r: 0.5, at: [0, 1.9, -0.1], color: c.main });
    var w = G.builder();
    w.cylinder({ r: WHEEL_R, h: 0.36, seg: 12, rot: [0, 0, Math.PI / 2], color: [0.15, 0.15, 0.18] });
    w.box({ size: [0.4, 0.5, 0.12], color: [1, 0.85, 0.3], outline: false });
    return { body: b.build({ name: 'kart-fallback' }), wheel: w.build({ name: 'wheel-fallback' }),
      wheels: [[0.94, 0.36, 0.86, 0.36, true], [-0.94, 0.36, 0.86, 0.36, true], [0.94, 0.4, -0.86, 0.4, false], [-0.94, 0.4, -0.86, 0.4, false]],
      headAt: [0, 1.9, -0.1], exhaust: [[0, 0.8, -1.4]], size: 2.6, shadow: 1.7 };
  }
  R.kartParts = function (racerId) {
    if (partsCache[racerId]) return partsCache[racerId];
    var racer = SR.racers.get(racerId);
    var def = SR.models.get('kart:' + racerId) || SR.models.get('kart');
    var parts = null;
    if (def && def.build) {
      try { parts = def.build(G, { racer: racer, racerId: racerId }); } catch (e) { warn('kart model for ' + racerId + ': ' + e.message); }
    }
    if (!parts || !parts.body) { if (def) warn('kart model for ' + racerId + ' returned no body'); parts = builtinKart(racer); def = null; }
    if (!parts.wheels) parts.wheels = [];
    if (!parts.headAt) parts.headAt = [0, 1.95, 0];
    if (!parts.exhaust) parts.exhaust = [[0, 0.8, -1.4]];
    if (!parts.shadow) parts.shadow = 1.7;
    parts.def = def;
    partsCache[racerId] = parts;
    return parts;
  };
  function ballMesh(id, radius) {
    var h = SR.hashString(String(id)), b = G.builder();
    b.sphere({ r: radius || 1, seg: 10, rings: 7, color: [0.4 + (h & 255) / 425, 0.4 + ((h >> 8) & 255) / 425, 0.4 + ((h >> 16) & 255) / 425] });
    return b.build({ name: 'fallback-' + id });
  }
  R.modelMesh = function (id) {
    if (meshCache[id]) return meshCache[id];
    var def = SR.models.get(id), mesh = null;
    try {
      if (def && def.build) {
        var r = def.build(G, { id: id });
        mesh = r && r.count != null ? r : r && r.body ? r.body : null;
      } else if (def && def.add) {
        var b = G.builder(); def.add(b, { id: id });
        mesh = b.build({ name: id, outline: def.outline !== false });
      }
    } catch (e) { warn('model ' + id + ': ' + e.message); }
    if (!mesh) { warn('no model "' + id + '" (drawing a ball)'); mesh = ballMesh(id, 1); mesh.fallback = true; }
    meshCache[id] = mesh;
    return mesh;
  };

  /* ------------------------------------------------------------ per-kart render state + pose */
  var kst = [];
  function KS(k) {
    return kst[k.idx] || (kst[k.idx] = { wheel: 0, sq: 0, sqv: 0, land: 0, say: null, emit: {}, pose: newPose(), M: m4.create() });
  }
  function newPose() {
    return { x: 0, y: 0, z: 0, heading: 0, yaw: 0, pitch: 0, roll: 0, sx: 1, sy: 1, sz: 1, wheelSpin: 0, steer: 0, bob: 0,
      flash: 0, alpha: 1, tint: null, visible: true, drift: 0, head: [0, 0, 0], matrix: null };
  }
  R.kartPose = function (k, alpha, time, dt, out) {
    var st = KS(k), p = out || st.pose;
    if (alpha == null) alpha = 1;
    p.x = lerp(k.px, k.x, alpha); p.y = lerp(k.py, k.y, alpha); p.z = lerp(k.pz, k.z, alpha);
    p.heading = k.ph + SR.angleDiff(k.ph, k.heading) * alpha;
    p.yaw = p.heading + (k.vis.spin || 0);
    p.drift = k.drift.active ? k.drift.dir : 0;
    if (p.drift) p.yaw -= p.drift * 0.28;
    if (k.fx.wobble > 0) p.yaw += Math.sin(time * 15 + k.idx) * 0.12;
    /* squash spring: flat while squashed, then a springy boing back */
    var target = k.fx.squash > 0 ? 1 : 0;
    if (dt > 0) {
      var sdt = Math.min(dt, 1 / 30);
      st.sqv += ((target - st.sq) * (target ? 400 : 220) - st.sqv * (target ? 30 : 9)) * sdt;
      st.sq += st.sqv * sdt;
      st.land = Math.max(0, st.land - dt * 4);
    } else if (target && st.sq < 0.5) st.sq = 1;
    var s = st.sq;
    p.sx = p.sz = 1 + 0.5 * s; p.sy = Math.max(0.22, 1 - 0.75 * s - 0.18 * st.land);
    var spd = clamp(k.speed / (k.top || 20), 0, 1.3);
    p.bob = k.grounded ? Math.sin(time * 19 + k.idx * 1.3) * (0.012 + 0.025 * spd) : 0;
    p.y += p.bob;
    p.roll = (k.vis.lean || 0) * 1.2 + (p.drift ? p.drift * 0.1 : 0);
    p.pitch = k.grounded ? 0 : clamp(-k.vy * 0.025, -0.3, 0.3);
    if (k.fx.launch > 0) p.pitch = k.airT * 7.5;                   /* comic tumble while launched */
    if (k.rescue) p.roll += Math.sin(time * 3 + k.idx) * 0.15;
    if (dt > 0) st.wheel += k.vf * dt / WHEEL_R;
    p.wheelSpin = st.wheel;
    p.steer = -k.steer * 0.45;
    p.flash = k.fx.invuln > 0 && !k.rescue ? (Math.floor(time * 12) % 2 ? 0.65 : 0) : 0;
    p.alpha = 1; p.tint = null; p.visible = true;
    return p;
  };

  /* ------------------------------------------------------------ particles */
  var parts = [];
  R.particles = parts;
  var Q = { level: 2, auto: true, ema: 1 / 60, slowT: 0, levels: [
    { dpr: 1, particles: 350, emit: 0.4, wheelOutline: false },
    { dpr: 1.35, particles: 800, emit: 0.7, wheelOutline: true },
    { dpr: 2, particles: 1600, emit: 1, wheelOutline: true }] };
  R.quality = Q;
  R.setQuality = function (level, auto) {
    Q.level = clamp(level | 0, 0, 2);
    if (auto != null) Q.auto = !!auto;
    if (R.ready) G.setDprCap(Math.min(Q.levels[Q.level].dpr, R.split ? 1.5 : 2));
    R.stats.quality = Q.level;
  };
  function qualityTick(dt) {
    if (!Q.auto || !(dt > 0) || dt > 0.25) return;
    Q.ema = Q.ema * 0.95 + dt * 0.05;
    if (Q.ema > 1 / 42) Q.slowT += dt; else Q.slowT = Math.max(0, Q.slowT - dt);
    if (Q.slowT > 2.5 && Q.level > 0) {
      R.setQuality(Q.level - 1);
      Q.slowT = 0; Q.ema = 1 / 60;
      if (typeof console !== 'undefined') console.info('[snack-rally] frames running long: quality ' + Q.level);
    }
  }

  R.particle = function (p) {
    if (parts.length >= Q.levels[Q.level].particles) return null;
    if (p.life == null) p.life = 0.6;
    p.age = 0;
    if (p.size == null) p.size = 0.6;
    if (p.grow == null) p.grow = 1;
    if (p.alpha == null) p.alpha = 1;
    if (!p.tex) p.tex = 'puff';
    if (!p.color) p.color = [1, 1, 1];
    p.vx = p.vx || 0; p.vy = p.vy || 0; p.vz = p.vz || 0;
    p.rot = p.rot || 0; p.vrot = p.vrot || 0; p.gravity = p.gravity || 0; p.drag = p.drag || 0;
    parts.push(p);
    return p;
  };
  var BUILTIN_FX = {
    dust: { count: [5, 8], life: [0.4, 0.8], size: [0.5, 0.9], grow: 2, speed: [1, 3], up: [0.5, 2], drag: 2.5, tex: 'puff', colors: [[0.93, 0.88, 0.78], [0.85, 0.8, 0.7]], alpha: 0.8 },
    puff: { count: [6, 9], life: [0.35, 0.6], size: [0.6, 1], grow: 1.8, speed: [2, 4], up: [0.5, 2], drag: 3, tex: 'puff', colors: [[1, 1, 1]] },
    spark: { count: [6, 10], life: [0.2, 0.45], size: [0.25, 0.45], grow: 0.5, speed: [4, 9], up: [1, 4], gravity: 14, tex: 'spark', colors: [[1, 0.8, 0.3], [1, 0.6, 0.2]], blend: 'add' },
    stars: { count: [5, 7], life: [0.5, 0.8], size: [0.5, 0.8], grow: 0.6, speed: [2, 4], up: [3, 5], gravity: 9, tex: 'star', colors: [[1, 0.85, 0.2], [1, 1, 0.6]], spin: [-4, 4] },
    splat: { spawn: function (R2, x, y, z, o) {
      splashy(x, y, z, o, [[0.55, 0.18, 0.75], [0.72, 0.32, 0.9]]);
      R2.particle({ x: x, y: 0.06, z: z, life: 2.5, size: 2.6 * (o.scale || 1), grow: 1.15, tex: 'splat', color: [0.55, 0.2, 0.75], alpha: 0.9, ground: true, rot: Math.random() * TAU });
    } },
    juice: { spawn: function (R2, x, y, z, o) {
      splashy(x, y, z, o, [[0.95, 0.3, 0.35], [0.35, 0.8, 0.3], [1, 0.55, 0.6]]);
      R2.particle({ x: x, y: 0.06, z: z, life: 2.5, size: 3.4 * (o.scale || 1), grow: 1.1, tex: 'splat', color: [0.95, 0.35, 0.4], alpha: 0.85, ground: true, rot: Math.random() * TAU });
    } },
    confetti: { count: [12, 16], life: [0.7, 1.2], size: [0.25, 0.4], speed: [2, 5], up: [4, 8], gravity: 10, drag: 1, tex: 'square', spin: [-8, 8],
      colors: [[1, 0.35, 0.35], [1, 0.8, 0.2], [0.3, 0.75, 1], [0.45, 0.9, 0.4], [0.85, 0.45, 1]] },
    flame: { count: [1, 2], life: [0.15, 0.3], size: [0.5, 0.8], grow: 0.4, speed: [0, 0.5], up: [0, 0.5], tex: 'puff', colors: [[1, 0.6, 0.15], [1, 0.85, 0.3], [1, 0.4, 0.2]], blend: 'add' },
    ring: { count: 1, life: [0.45, 0.45], size: [1, 1], grow: 5, tex: 'ring', colors: [[1, 1, 1]], ground: true },
    bubbles: { count: [8, 12], life: [0.6, 1.1], size: [0.3, 0.7], speed: [1, 2.5], up: [1, 3], gravity: -1, tex: 'bubble', colors: [[0.85, 0.95, 1]], alpha: 0.85 },
    sparkle: { count: [6, 10], life: [0.4, 0.7], size: [0.3, 0.5], speed: [1, 3], up: [1, 3], tex: 'spark', blend: 'add', colors: [[1, 1, 0.7], [0.8, 0.95, 1]] },
    smoke: { count: [2, 3], life: [0.6, 1], size: [0.6, 1], grow: 2.2, speed: [0.3, 1], up: [0.8, 1.6], tex: 'smoke', colors: [[0.5, 0.5, 0.55]], alpha: 0.6 },
    splash: { count: [5, 8], life: [0.3, 0.6], size: [0.3, 0.6], grow: 1.5, speed: [1.5, 3.5], up: [2.5, 5], gravity: 16, tex: 'drop', colors: [[0.7, 0.9, 1], [1, 1, 1]], alpha: 0.9 },
    mud: { count: [4, 6], life: [0.3, 0.6], size: [0.3, 0.5], speed: [1.5, 3], up: [2, 4], gravity: 16, tex: 'drop', colors: [[0.45, 0.3, 0.18], [0.55, 0.38, 0.22]] },
    driftSpark: { count: [2, 3], life: [0.15, 0.3], size: [0.2, 0.35], grow: 0.5, speed: [2, 5], up: [1, 3], gravity: 10, tex: 'spark', blend: 'add', colors: [[1, 1, 1]] }
  };
  function splashy(x, y, z, o, cols) {
    var n = Math.round(rr([8, 12]) * (o.count || 1) * Q.levels[Q.level].emit);
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, sp = rr([3, 6]);
      R.particle({ x: x, y: y, z: z, vx: Math.sin(a) * sp, vy: rr([2, 5]), vz: Math.cos(a) * sp, life: rr([0.5, 0.9]),
        size: rr([0.5, 0.9]), grow: 0.9, tex: 'drop', color: cols[i % cols.length], gravity: 14, rot: a });
    }
  }
  /* register built-in kinds only where fx.js has not */
  Object.keys(BUILTIN_FX).forEach(function (id) { if (!SR.fx.has(id)) SR.fx.register(id, BUILTIN_FX[id]); });

  R.burst = function (kind, x, y, z, o) {
    o = o || {};
    var def = SR.fx.get(kind);
    if (!def) { warn('no fx kind "' + kind + '"'); return; }
    if (def.spawn) { try { def.spawn(R, x, y, z, o); } catch (e) { warn('fx ' + kind + ': ' + e.message); } return; }
    var n = Math.max(1, Math.round(rr(def.count || 6) * (o.count || 1) * Q.levels[Q.level].emit));
    var sc = o.scale || 1, cols = def.colors || [[1, 1, 1]];
    for (var i = 0; i < n; i++) {
      var a = o.dir != null ? o.dir + (Math.random() - 0.5) * (def.spread != null ? def.spread : 1.2) : Math.random() * TAU;
      var sp = rr(def.speed || [1, 3]) * sc, j = def.jitter || 0;
      R.particle({ x: x + (Math.random() - 0.5) * j, y: y, z: z + (Math.random() - 0.5) * j,
        vx: Math.sin(a) * sp + (o.vx || 0) * (def.inherit || 0), vy: rr(def.up || [0, 1]) * sc + (o.vy || 0) * (def.inherit || 0),
        vz: Math.cos(a) * sp + (o.vz || 0) * (def.inherit || 0),
        life: rr(def.life || [0.4, 0.8]), size: rr(def.size || [0.4, 0.8]) * sc, grow: def.grow == null ? 1 : def.grow,
        tex: def.tex || 'puff', color: o.color || cols[(Math.random() * cols.length) | 0], alpha: def.alpha == null ? 1 : def.alpha,
        blend: def.blend, ground: !!def.ground, rot: Math.random() * TAU, vrot: rr(def.spin || 0),
        gravity: def.gravity || 0, drag: def.drag || 0, view: o.view });
    }
  };
  function updateParticles(dt) {
    if (!(dt > 0)) return;
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.age += dt;
      if (p.age >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      p.vy -= p.gravity * dt;
      if (p.drag) { var f = Math.exp(-p.drag * dt); p.vx *= f; p.vy *= f; p.vz *= f; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vrot * dt;
      if (!p.ground && p.y < 0.05 && p.vy < 0) { p.y = 0.05; p.vy *= -0.3; p.vx *= 0.7; p.vz *= 0.7; }
    }
  }
  var SPR = {};
  function sprite(x, y, z, size, tex, color, alpha, o) {
    SPR.x = x; SPR.y = y; SPR.z = z; SPR.size = size; SPR.tex = tex; SPR.color = color; SPR.alpha = alpha;
    SPR.rot = o && o.rot || 0; SPR.blend = o && o.blend; SPR.ground = o && o.ground; SPR.view = o && o.view != null ? o.view : undefined;
    SPR.w = undefined; SPR.h = undefined;
    G.sprite(SPR);
  }
  R.sprite = sprite;
  function drawParticles() {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], k = p.age / p.life;
      var size = p.size * (1 + (p.grow - 1) * k), a = p.alpha * Math.min(1, (1 - k) / 0.4);
      sprite(p.x, p.y, p.z, size, p.tex, p.color, a, p);
    }
  }

  /* ------------------------------------------------------------ speech bubbles */
  R.hornWords = { capy: 'Toot!', sparkle: 'Ting!', coincat: 'Mew!', momo: 'Honk!', dash: 'Beep!', boss: 'HONK!', doodle: 'Boo!', squeak: 'Eek!', biscuit: 'Neigh!', waddles: 'Quack!' };
  R.say = function (kart, text, o) {
    if (!kart) return;
    o = o || {};
    var st = KS(kart);
    if (st.say && st.say.age < 0.6 && !o.force) return;           /* one bubble at a time; no spam */
    st.say = { text: text, age: 0, dur: o.dur || 1.1, color: o.color || '#ffffff', size: o.size || 0.95 };
    /* gate hook: audio babbles the racer's silly voice when a bubble pops */
    SR.events.emit('say', { type: 'say', t: R.race ? R.race.t : 0, race: R.race || null, kart: kart, text: text });
  };
  function drawSay(k, st, dt) {
    var s = st.say;
    if (!s) return;
    s.age += dt;
    if (s.age > s.dur) { st.say = null; return; }
    var u = s.age / 0.18, pop = u < 1 ? (1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2)) : 1;
    var fade = Math.min(1, (s.dur - s.age) / 0.25);
    var h = st.pose.head, y = h[1] + 1.25 + s.age * 0.5, size = s.size * Math.max(0.05, pop);
    var views = R._views;
    if (!views) { G.text(s.text, h[0], y, h[2], size, { color: s.color, px: 64, alpha: fade }); return; }
    /* per view: fade bubbles right in front of the lens, grow far ones so they stay readable */
    for (var vi = 0; vi < views.length; vi++) {
      var cs = R.cams[vi];
      if (!cs) continue;
      var dx = h[0] - cs.eye[0], dz = h[2] - cs.eye[2], d = Math.sqrt(dx * dx + dz * dz);
      var a = clamp((d - 3.5) / 3.5, 0, 1) * fade;
      if (a <= 0.02) continue;
      G.text(s.text, h[0], y, h[2], size * clamp(d / 12, 1, 2.2), { color: s.color, px: 64, alpha: a, view: views.length > 1 ? vi : undefined });
    }
  }

  /* ------------------------------------------------------------ event reactions */
  function head(k) { return [k.x, k.y + 2.2, k.z]; }
  R.shake = function (kart, amt) {
    for (var i = 0; i < R.cams.length; i++) {
      var cs = R.cams[i];
      if (cs && cs.kart === kart) cs.shake = Math.max(cs.shake, amt);
    }
  };
  R.reactions = {
    hit: function (ev) {
      var k = ev.kart, h = head(k);
      if (ev.item === 'berry') R.burst('splat', h[0], h[1] - 0.6, h[2]);
      else if (ev.item === 'melon') R.burst('juice', h[0], h[1] - 0.6, h[2]);
      else R.burst('stars', h[0], h[1], h[2]);
      var words = { spin: 'Oof!', launch: 'Wheee!', squash: 'Squish!', wobble: 'Bzzz!' };
      /* gadget and hazard owners choose their own words: entity behaviour
       * hitWord, then gadget def hitWord (string or fn(ev) -> string) */
      var idef = ev.item ? SR.items.get(ev.item) : null, beh = ev.entity && ev.entity.beh;
      var hw = (beh && beh.hitWord) || (idef && idef.hitWord);
      if (typeof hw === 'function') { try { hw = hw(ev); } catch (e) { hw = null; } }
      R.say(k, hw || (ev.item === 'berry' ? 'Splat!' : words[ev.kind] || 'Oof!'), { force: true });
    },
    shieldBlock: function (ev) { var h = head(ev.kart); R.burst('sparkle', h[0], h[1] - 1, h[2]); R.say(ev.kart, 'Ha!'); },
    shieldPop: function (ev) { var k = ev.kart; R.burst('bubbles', k.x, k.y + 1.2, k.z); },
    land: function (ev) { var k = ev.kart; R.burst('dust', k.x, 0.3, k.z, { count: ev.airTime > 0.6 ? 1.6 : 0.8 }); KS(k).land = 1; },
    wall: function (ev) { var k = ev.kart; R.burst('spark', k.x, 0.6, k.z, { count: 0.7 }); },
    bonk: function (ev) {
      var a = ev.a, b = ev.b;
      R.burst('stars', (a.x + b.x) / 2, 1.4, (a.z + b.z) / 2, { count: 0.5, scale: 0.8 });
      if (ev.speed > 4 && Math.random() < 0.3) R.say(a.mass < b.mass ? a : b, 'Hey!', { dur: 0.8 });
    },
    boost: function (ev) {
      var k = ev.kart;
      R.burst('flame', k.x - Math.sin(k.heading) * 1.5, 0.8, k.z - Math.cos(k.heading) * 1.5, { count: 4 });
      if (ev.source === 'zoomy') R.say(k, 'Zoom!');
    },
    pickup: function (ev) { var b = ev.box; R.burst(ev.got ? 'confetti' : 'puff', b.x, b.y, b.z); },
    boxRespawn: function (ev) { var b = ev.box; R.burst('puff', b.x, b.y, b.z, { count: 0.5 }); },
    itemUse: function (ev) {
      var k = ev.kart; R.burst('puff', k.x, 1, k.z, { count: 0.4 });
      var idef = SR.items.get(ev.item), uw = idef && idef.useWord;   /* e.g. honker: 'HONK!' */
      if (typeof uw === 'function') { try { uw = uw(ev); } catch (e) { uw = null; } }
      if (uw) R.say(k, uw, { force: true, color: '#ffe066' });
    },
    drift: function (ev) {
      var k = ev.kart;
      if (ev.phase === 'release' && ev.stage > 0) R.burst('spark', k.x, 0.4, k.z, { color: ev.stage === 2 ? [1, 0.55, 0.85] : [0.4, 0.8, 1] });
      else if (ev.phase === 'start') R.burst('dust', k.x, 0.3, k.z, { count: 0.5 });
    },
    rescue: function (ev) {
      var k = ev.kart;
      R.burst(ev.phase === 'start' ? 'bubbles' : 'sparkle', k.x, k.y + 1, k.z);
      if (ev.phase === 'start') R.say(k, 'Uh-oh!');
    },
    horn: function (ev) { R.say(ev.kart, R.hornWords[ev.kart.racerId] || 'Beep!', { color: '#ffe066', dur: 0.8 }); },
    finish: function (ev) { var k = ev.kart; R.burst('confetti', k.x, 2.5, k.z, { count: 2 }); R.say(k, ev.rank === 1 ? 'Yay!!' : 'Yay!', { force: true }); },
    ramp: function (ev) { if (Math.random() < 0.6) R.say(ev.kart, 'Wheee!'); },
    statusEnd: function (ev) {
      if (ev.kind === 'squash') { var k = ev.kart; R.burst('puff', k.x, 0.8, k.z, { count: 0.6 }); R.say(k, 'Boing!'); }
    },
    entityDespawn: function (ev) {
      var e = ev.entity;
      if (ev.reason === 'hit' || ev.reason === 'popped' || ev.reason === 'expired') R.burst('puff', e.x, Math.max(0.4, e.y), e.z, { count: 0.5 });
    }
  };
  function onEvent(ev, type) {
    if (!ev || !R.race || ev.race !== R.race) return;
    if (SR.game && SR.game.warping) return;
    if (type === 'hit') R.shake(ev.kart, 1);
    else if (type === 'wall' && ev.speed > 8) R.shake(ev.kart, 0.35);
    else if (type === 'land' && ev.airTime > 0.6) R.shake(ev.kart, 0.3);
    else if (type === 'bonk') { R.shake(ev.a, 0.2); R.shake(ev.b, 0.2); }
    if (typeof SR.fx.react === 'function') {
      try { if (SR.fx.react(ev, R) === true) return; } catch (e) { warn('SR.fx.react: ' + e.message); }
    }
    var f = R.reactions[type];
    if (f) { try { f(ev); } catch (e) { warn('reaction ' + type + ': ' + e.message); } }
  }

  /* ------------------------------------------------------------ init / race */
  R.init = function (canvas, opts) {
    opts = opts || {};
    if (!G.init(canvas, { dprCap: 2, onFail: opts.onFail })) return false;
    R.ready = true;
    G.setOutline({ thickness: 0.05 });
    R.setQuality(Q.level);
    return true;
  };
  var unsub = null;
  R.setRace = function (race) {
    if (unsub) { unsub(); unsub = null; }
    R.race = race;
    kst = []; parts.length = 0;
    if (race) {
      R.setTrack(race.track);
      unsub = SR.events.on('*', onEvent);
      race.karts.forEach(function (k) { R.kartParts(k.racerId); });
    }
  };
  R.setViews = function (views) {
    var split = views.length > 1;
    if (split !== R.split) { R.split = split; R.setQuality(Q.level); }
    views.forEach(function (v, i) {
      var cs = camState(i);
      cs.kart = v.kart; cs.snap = true;
      v.cam = cs.cam;
    });
    R.cams.length = Math.max(views.length, 1);
  };
  R.snapCameras = function () { R.cams.forEach(function (cs) { if (cs) cs.snap = true; }); };

  /* ------------------------------------------------------------ cameras */
  function camState(i) {
    return R.cams[i] || (R.cams[i] = { cam: G.camera({ fov: 1.0, near: 0.3, far: 900 }), yaw: 0, eye: [0, 5, -10], look: [0, 0, 0],
      fov: 1.0, shake: 0, snap: true, kart: null });
  }
  R.camState = camState;
  var _eye = [0, 0, 0], _look = [0, 0, 0];
  R.chaseCamera = function (cs, k, pose, dt, split) {
    var cam = cs.cam;
    var h = pose.heading;
    if (cs.snap) cs.yaw = h; else cs.yaw += SR.angleDiff(cs.yaw, h) * damp(5, dt);
    var spd = clamp(k.speed / (k.top || 20), 0, 1.4);
    var dist = 5.4 + spd * 0.6, hgt = 2.7 + spd * 0.15;
    var fx = Math.sin(cs.yaw), fz = Math.cos(cs.yaw);
    var ky = Math.max(0, pose.y);
    _eye[0] = pose.x - fx * dist; _eye[1] = hgt + ky * 0.7; _eye[2] = pose.z - fz * dist;
    _look[0] = pose.x + fx * 5; _look[1] = 1.2 + ky * 0.9; _look[2] = pose.z + fz * 5;
    var baseFov = split ? 1.12 : 1.0;
    var fovT = baseFov + spd * 0.04 + (k.fx.boost > 0 ? 0.14 : 0);
    if (cs.snap) {
      cs.eye[0] = _eye[0]; cs.eye[1] = _eye[1]; cs.eye[2] = _eye[2];
      cs.look[0] = _look[0]; cs.look[1] = _look[1]; cs.look[2] = _look[2];
      cs.fov = fovT; cs.snap = false;
    } else {
      var a = damp(14, dt), b = damp(20, dt);
      for (var i = 0; i < 3; i++) { cs.eye[i] += (_eye[i] - cs.eye[i]) * a; cs.look[i] += (_look[i] - cs.look[i]) * b; }
      cs.fov += (fovT - cs.fov) * damp(4, dt);
    }
    if (cs.eye[1] < 1.0) cs.eye[1] = 1.0;
    var ex = cs.eye[0], ey = cs.eye[1], ez = cs.eye[2], lx = cs.look[0], ly = cs.look[1], lz = cs.look[2];
    if (cs.shake > 0) {
      var m = cs.shake * cs.shake * 0.45;
      ex += (Math.random() - 0.5) * m; ey += (Math.random() - 0.5) * m * 0.6; lx += (Math.random() - 0.5) * m; ly += (Math.random() - 0.5) * m * 0.6;
      cs.shake = Math.max(0, cs.shake - dt * 2.2);
    }
    cam.fov = cs.fov;
    cam.far = 900;
    cam.lookAt([ex, ey, ez], [lx, ly, lz], [0, 1, 0]);
    return cam;
  };
  function topCamera(cs, aspect) {
    var T = R.T, g = T.geo, bd = T.track.bounds;
    var w = (bd.maxX - bd.minX) / 2 + 6, d = (bd.maxZ - bd.minZ) / 2 + 6, t = Math.tan(0.45);
    var H = Math.max(d / t, w / (t * aspect)) * 1.04;
    cs.cam.fov = 0.9; cs.cam.far = H * 1.6 + 50;
    cs.cam.lookAt([g.center[0], H, g.center[2] - 0.01], [g.center[0], 0, g.center[2]], [0, 0, 1]);
    return H;
  }
  function orbitCamera(cs, k, pose, time) {
    var a = time * 0.35;
    cs.cam.fov = 0.95; cs.cam.far = 900;
    cs.eye[0] = pose.x + Math.sin(a) * 10; cs.eye[1] = pose.y + 4.5; cs.eye[2] = pose.z + Math.cos(a) * 10;
    cs.look[0] = pose.x; cs.look[1] = pose.y + 1; cs.look[2] = pose.z; cs.snap = false;
    cs.cam.lookAt(cs.eye.slice(), cs.look.slice(), [0, 1, 0]);
  }
  /* drone: high and to one side, well back, for the menu backdrop: the karts stay small, in the
   * middle band of the screen, clear of the title logo, the Play button and the racer cards */
  R.droneCamera = function (cs, k, pose, dt, side) {
    var h = pose.heading;
    if (cs.snap) cs.yaw = h; else cs.yaw += SR.angleDiff(cs.yaw, h) * damp(1.8, dt);
    var fx = Math.sin(cs.yaw), fz = Math.cos(cs.yaw), rx = -fz, rz = fx, sd = side || 1;
    _eye[0] = pose.x - fx * 13 + rx * sd * 7; _eye[1] = 9; _eye[2] = pose.z - fz * 13 + rz * sd * 7;
    _look[0] = pose.x + fx * 9 - rx * sd * 1.5; _look[1] = 0; _look[2] = pose.z + fz * 9 - rz * sd * 1.5;
    if (cs.snap) {
      for (var i = 0; i < 3; i++) { cs.eye[i] = _eye[i]; cs.look[i] = _look[i]; }
      cs.snap = false;
    } else {
      var a = damp(3, dt), b = damp(4, dt);
      for (var j = 0; j < 3; j++) { cs.eye[j] += (_eye[j] - cs.eye[j]) * a; cs.look[j] += (_look[j] - cs.look[j]) * b; }
    }
    cs.fov = 0.85; cs.cam.fov = 0.85; cs.cam.far = 900;
    cs.cam.lookAt(cs.eye.slice(), cs.look.slice(), [0, 1, 0]);
    return cs.cam;
  };
  function menuCamera(cs, time) {
    var g = R.T.geo, a = time * 0.06, r = g.extent * 0.95 + 30;
    cs.cam.fov = 0.95; cs.cam.far = 900;
    cs.cam.lookAt([g.center[0] + Math.sin(a) * r, 48, g.center[2] + Math.cos(a) * r], [g.center[0], 0, g.center[2]], [0, 1, 0]);
  }

  /* ------------------------------------------------------------ drawing */
  var _M = m4.create(), _L = m4.create(), _W = m4.create(), _p3 = [0, 0, 0];
  var DOPT = {};
  function drawStatic(time) {
    var T = R.T;
    T.animated.forEach(function (a) {
      var o = a.d.opts;
      o.uvOffset = o.uvOffset || [0, 0];
      o.uvOffset[0] = (a.scroll[0] * time) % 1; o.uvOffset[1] = (a.scroll[1] * time) % 1;
    });
    for (var i = 0; i < T.draws.length; i++) G.draw(T.draws[i].mesh, null, T.draws[i].opts);
  }

  function drawBoxes(race, time) {
    var def = SR.models.get('lunchbox') || {}, mesh = R.modelMesh('lunchbox');
    for (var i = 0; i < race.boxes.length; i++) {
      var b = race.boxes[i];
      var bs = b._r || (b._r = { pop: 1, was: true });
      if (b.active && !bs.was) bs.pop = 0;
      bs.was = b.active;
      if (!b.active) continue;
      bs.pop = Math.min(1, bs.pop + (R._dt || 0) * 3);
      var u = bs.pop, sc = u < 1 ? Math.sin(u * Math.PI * 0.5) * (1 + 0.3 * Math.sin(u * Math.PI)) : 1;
      var y = b.y - 0.5 + Math.sin(time * 2.4 + b.id) * (def.bob != null ? def.bob : 0.18);
      var pose = { x: b.x, y: y, z: b.z, yaw: b.spin * (def.spinY != null ? def.spinY / 2 : 0.6), scale: sc * (def.scale || 1) };
      if (def.pose) def.pose(b, pose, ctx);
      if (def.draw && def.draw(G, b, pose, null, ctx) === true) continue;
      G.draw(mesh, m4.fromTRS(_M, [pose.x, pose.y, pose.z], [0, pose.yaw, 0], pose.scale), DOPT);
      if (def.shadow !== false) G.shadow(b.x, 0, b.z, (def.shadow || 0.9) * sc, 0.28);
    }
  }

  var EOPT = {};
  function drawEntities(race, alpha, time) {
    for (var i = 0; i < race.entities.length; i++) {
      var e = race.entities[i];
      if (!e.alive || e.hidden) continue;
      var def = SR.models.get(e.model) || {};
      var pose = e._pose || (e._pose = {});
      pose.x = lerp(e.px, e.x, alpha); pose.y = lerp(e.py, e.y, alpha); pose.z = lerp(e.pz, e.z, alpha);
      pose.yaw = e.ph + SR.angleDiff(e.ph, e.heading) * alpha + (def.spinY ? time * def.spinY : 0);
      pose.pitch = 0; pose.roll = 0;
      pose.scale = (e.scale || 1) * (def.scale || 1);
      pose.alpha = def.alpha == null ? 1 : def.alpha;
      if (def.pose) { try { def.pose(e, pose, ctx); } catch (er) { warn('model ' + e.model + ' pose: ' + er.message); } }
      if (def.draw) {
        var done = false;
        try { done = def.draw(G, e, pose, null, ctx) === true; } catch (er2) { warn('model ' + e.model + ' draw: ' + er2.message); }
        if (done) continue;
      }
      var mesh = R.modelMesh(e.model), sc = pose.scale;
      if (mesh.fallback) sc *= e.radius || 1;
      EOPT.alpha = pose.alpha; EOPT.unlit = !!def.unlit;
      EOPT.outline = def.outline === false ? false : undefined;
      G.draw(mesh, m4.fromTRS(_M, [pose.x, pose.y + (def.yOffset || 0), pose.z], [pose.pitch, pose.yaw, pose.roll], sc), EOPT);
      if (def.shadow !== false && !def.flat) G.shadow(pose.x, 0, pose.z, (def.shadow || e.radius || 1) * 0.9 * (pose.scale || 1), 0.3 * (1 - Math.min(pose.y / 10, 0.8)));
    }
  }

  var ctx = { time: 0, dt: 0, alpha: 1, race: null, R: R };
  var KOPT = { flash: 0, tint: null, alpha: 1 }, WOPT = { flash: 0, outline: undefined };
  function statusFx(key, k, pose) {
    var f = SR.fx.status && SR.fx.status[key];
    if (typeof f === 'function') { try { f(G, k, pose, ctx); } catch (e) { warn('SR.fx.status.' + key + ': ' + e.message); } return true; }
    return false;
  }
  function rate(st, key, perSec, dt) {
    var acc = (st.emit[key] || 0) + perSec * dt * Q.levels[Q.level].emit;
    var n = Math.floor(acc); st.emit[key] = acc - n;
    return n;
  }
  var _fade = [1, 1, 1, 1];
  /* TRAFFIC UNDER THE LENS. A rival kart (or the other player) that comes close under a chase camera
   * would fill the lower half of the view. It is hidden instead: quickly (about 0.1 s), with hysteresis
   * on its depth along the camera's view so it never sits there half see-through. Karts beside or
   * behind the camera are off screen anyway. Used by render.js and models.js (kartDraw). */
  var FADE_HIDE = 3.8, FADE_SHOW = 4.4, FADE_RATE = 10;
  R.kartFade = function (k, pose, vi, dt) {
    var views = R._views, cs = R.cams[vi], v = views && views[vi];
    if (!v || !cs || v.kart === k) return 1;
    var st = KS(k), f = st.fade || (st.fade = []);
    var e = f[vi] || (f[vi] = { a: 1, hide: false, frame: -9 });
    if (e.frame === R.stats.frames) return e.a;               /* once per frame per view */
    var fresh = cs.snap || e.frame < R.stats.frames - 1 || !(dt > 0);
    e.frame = R.stats.frames;
    var ex, ez, lx, lz, fk = v.kart;
    if (!cs.eye) return 1;
    if ((cs.snap || !cs.look) && fk && (v.camMode || R.camMode) === 'chase') {   /* the camera jumps this frame: use where it will be */
      lx = Math.sin(fk.heading); lz = Math.cos(fk.heading); ex = fk.x - lx * 5.4; ez = fk.z - lz * 5.4;
    } else {
      var lk = cs.look || pose;
      ex = cs.eye[0]; ez = cs.eye[2]; lx = (lk[0] != null ? lk[0] : lk.x) - ex; lz = (lk[2] != null ? lk[2] : lk.z) - ez;
      var ll = Math.sqrt(lx * lx + lz * lz) || 1; lx /= ll; lz /= ll;
    }
    var dx = pose.x - ex, dz = pose.z - ez, depth = dx * lx + dz * lz, side = Math.abs(dx * lz - dz * lx), near;
    if ((v.camMode || R.camMode) === 'drone') {               /* menu drone: nothing big right under the lens */
      var dy = pose.y - cs.eye[1];
      near = Math.sqrt(dx * dx + dy * dy + dz * dz) < (e.hide ? 14 : 12.5);
    } else near = depth < (e.hide ? FADE_SHOW : FADE_HIDE) && depth > -2.5 && side < 3.2 + Math.max(0, depth) * 0.6;
    e.hide = near;
    var target = near ? 0 : 1;
    e.a = fresh ? target : SR.approach(e.a, target, dt * FADE_RATE);
    return e.a;
  };
  function drawKartParts(parts3, pose, M, alpha, view) {
    KOPT.flash = pose.flash; KOPT.tint = pose.tint; KOPT.alpha = alpha; KOPT.view = view;
    G.draw(parts3.body, M, KOPT);
    if (parts3.head) G.draw(parts3.head, M, KOPT);
    if (!parts3.wheel) return;
    WOPT.flash = pose.flash; WOPT.alpha = alpha; WOPT.view = view;
    WOPT.outline = Q.levels[Q.level].wheelOutline ? undefined : false;
    for (var i = 0; i < parts3.wheels.length; i++) {
      var w = parts3.wheels[i];
      m4.fromTRS(_L, w, [pose.wheelSpin * (WHEEL_R / (w[3] || WHEEL_R)), w[4] ? pose.steer : 0, 0], (w[3] || WHEEL_R) / WHEEL_R);
      m4.mul(_W, M, _L);
      G.draw(parts3.wheel, _W, WOPT);
    }
  }
  function drawKart(k, alpha, time, dt) {
    var parts3 = R.kartParts(k.racerId), st = KS(k);
    var pose = R.kartPose(k, alpha, time, dt, st.pose);
    var def = parts3.def;
    if (def && def.pose) { try { def.pose(k, pose, ctx); } catch (e) { warn('kart pose: ' + e.message); } }
    var M = st.M;
    m4.fromTRS(M, [pose.x, pose.y, pose.z], [pose.pitch, pose.yaw, pose.roll], [pose.sx, pose.sy, pose.sz]);
    pose.matrix = M;
    m4.transformPoint(pose.head, M, parts3.headAt);
    var custom = false;
    if (def && def.draw) { try { custom = def.draw(G, k, pose, parts3, ctx) === true; } catch (e2) { warn('kart draw: ' + e2.message); } }
    if (!custom && pose.visible) {
      /* a rival right under a camera is hidden (R.kartFade) so it never blocks the view */
      var views = R._views, fadeAny = false, nv = views ? views.length : 0, vi;
      for (vi = 0; vi < nv; vi++) {
        var fa = R.kartFade(k, pose, vi, dt);
        _fade[vi] = fa;
        if (fa < 1) fadeAny = true;
      }
      if (!fadeAny) drawKartParts(parts3, pose, M, pose.alpha, undefined);
      else for (vi = 0; vi < nv; vi++) if (_fade[vi] > 0.01) drawKartParts(parts3, pose, M, pose.alpha * _fade[vi], nv > 1 ? vi : undefined);
    }
    var shy = Math.max(0, pose.y), seen = R._views ? 0 : 1;
    if (R._views) for (var sv = 0; sv < R._views.length; sv++) seen = Math.max(seen, R.kartFade(k, pose, sv, dt));
    G.shadow(pose.x, 0, pose.z, parts3.shadow * (1 + 0.3 * Math.max(0, pose.sx - 1)), 0.42 * (1 - Math.min(shy / 9, 0.8)) * (0.4 + 0.6 * seen));

    /* status visuals */
    var hd = pose.head;
    if (k.fx.dizzy > 0 && !statusFx('dizzy', k, pose)) {
      for (var s = 0; s < 3; s++) {
        var a = time * 4 + s / 3 * TAU;
        sprite(hd[0] + Math.sin(a) * 0.85, hd[1] + 0.75 + Math.sin(a * 2) * 0.08, hd[2] + Math.cos(a) * 0.85, 0.5, 'star', [1, 0.86, 0.2], 1, { rot: a });
      }
    }
    if (k.fx.wobble > 0 && !statusFx('wobble', k, pose)) {
      for (var bI = 0; bI < 4; bI++) {
        var ba = time * (5 + bI) + bI * 1.7, br = 0.8 + 0.25 * Math.sin(time * 3 + bI);
        var bx = hd[0] + Math.sin(ba) * br, by = hd[1] + 0.4 + Math.sin(time * 9 + bI) * 0.25, bz = hd[2] + Math.cos(ba) * br;
        sprite(bx, by, bz, 0.34, 'circle', [1, 0.84, 0.15], 1);
        sprite(bx, by + 0.12, bz, 0.26, 'dot', [1, 1, 1], 0.8);
      }
    }
    if (k.fx.shield > 0 && !statusFx('shield', k, pose)) {
      var pulse = 1 + Math.sin(time * 5) * 0.04, fade = k.fx.shield < 1.5 ? (Math.floor(time * 10) % 2 ? 0.25 : 0.6) : 0.6;
      sprite(pose.x, pose.y + 1.2, pose.z, 3.8 * pulse, 'bubble', [0.85, 0.95, 1], fade);
    }
    if (k.rescue && !statusFx('rescue', k, pose)) sprite(pose.x, pose.y + 1.2, pose.z, 4.4 + Math.sin(time * 4) * 0.15, 'bubble', [0.9, 0.97, 1], 0.8);
    if (dt > 0) {
      var fxs = Math.sin(pose.yaw), fzs = Math.cos(pose.yaw), rx = -fzs, rz = fxs;
      if (k.fx.boost > 0 && !statusFx('boost', k, pose)) {
        var nb = rate(st, 'boost', 45, dt);
        for (var q = 0; q < nb; q++) {
          var ex = parts3.exhaust[q % parts3.exhaust.length];
          m4.transformPoint(_p3, M, ex);
          R.particle({ x: _p3[0], y: _p3[1], z: _p3[2], vx: -fxs * 4 + (Math.random() - 0.5), vy: 0.5 + Math.random(), vz: -fzs * 4 + (Math.random() - 0.5),
            life: 0.22, size: 0.75, grow: 0.3, tex: 'puff', color: q % 2 ? [1, 0.55, 0.15] : [1, 0.85, 0.3], blend: 'add' });
        }
      }
      if (k.drift.active && k.grounded && !statusFx('drift', k, pose)) {
        var col = k.drift.stage === 2 ? [1, 0.5, 0.85] : k.drift.stage === 1 ? [0.35, 0.75, 1] : [1, 1, 1];
        var nd = rate(st, 'drift', k.drift.stage ? 30 : 12, dt);
        for (q = 0; q < nd; q++) {
          var side = q % 2 ? 1 : -1;
          var wx = pose.x - fxs * 0.9 + rx * side * 0.95, wz = pose.z - fzs * 0.9 + rz * side * 0.95;
          if (k.drift.stage) R.burst('driftSpark', wx, 0.25, wz, { color: col, count: 0.5, dir: pose.heading + Math.PI });
          else R.particle({ x: wx, y: 0.3, z: wz, vy: 0.8, life: 0.5, size: 0.6, grow: 2, tex: 'puff', color: [1, 1, 1], alpha: 0.6 });
        }
      }
      var zone = k.zone;
      if (k.grounded && k.speed > 4) {
        if (zone && (zone.effect === 'splash' || zone.effect === 'mud')) {
          if (!statusFx('splash', k, pose)) {
            var ns = rate(st, 'splash', 14, dt);
            for (q = 0; q < ns; q++) R.burst(zone.effect === 'mud' ? 'mud' : 'splash', pose.x - fxs + rx * (q % 2 ? 1 : -1), 0.2, pose.z - fzs + rz * (q % 2 ? 1 : -1), { count: 0.3 });
          }
        } else if (k.surface === 'shoulder' && !statusFx('offroad', k, pose)) {
          var no = rate(st, 'offroad', 10, dt);
          for (q = 0; q < no; q++) R.burst('dust', pose.x - fxs * 1.2, 0.3, pose.z - fzs * 1.2, { count: 0.3, color: R.T ? R.T.look.palette.grass2 : null });
        }
      }
    }
    if (typeof SR.fx.kart === 'function') { try { SR.fx.kart(G, k, pose, ctx); } catch (e3) { warn('SR.fx.kart: ' + e3.message); } }
    drawSay(k, st, dt);
  }

  R.frame = function (race, views, alpha, dt, time) {
    if (!R.ready || G.lost) return;
    R._dt = dt;
    R._views = views && views.length && R.camMode === 'chase' ? views : null;
    qualityTick(dt);
    ctx.time = time; ctx.dt = dt; ctx.alpha = alpha; ctx.race = race;
    G.beginFrame(time);
    if (!R.T) { G.endFrame(); return; }
    drawStatic(time);
    if (R.T.scenery && typeof R.T.scenery.frame === 'function') {
      try { R.T.scenery.frame(G, race, ctx); } catch (e) { warn('scenery frame: ' + e.message); }
    }
    if (race) {
      drawBoxes(race, time);
      drawEntities(race, alpha, time);
      for (var i = 0; i < race.karts.length; i++) drawKart(race.karts[i], alpha, time, dt);
    }
    if (typeof SR.fx.frame === 'function') { try { SR.fx.frame(G, race, ctx); } catch (e2) { warn('SR.fx.frame: ' + e2.message); } }
    updateParticles(dt);
    drawParticles();

    var W = G.cssWidth, H = G.cssHeight, split = views && views.length > 1;
    if (!views || !views.length || !race) {
      var cs0 = camState(0);
      menuCamera(cs0, time);
      G.render(cs0.cam);
    } else {
      for (var v = 0; v < views.length; v++) {
        var view = views[v], cs = camState(v), k = view.kart;
        cs.kart = k; view.cam = cs.cam;
        var rect = view.rect || { x: 0, y: 0, w: 1, h: 1 };
        view.px = { x: rect.x * W, y: rect.y * H, w: rect.w * W, h: rect.h * H };
        var pose = KS(k).pose, mode = view.camMode || R.camMode, fogSet = false;
        if (mode === 'top') {
          var hh = topCamera(cs, (rect.w * W) / Math.max(1, rect.h * H));
          G.setFog(null, hh * 1.5, hh * 4); fogSet = true;
        } else if (mode === 'orbit') orbitCamera(cs, k, pose, time);
        else if (mode === 'drone') R.droneCamera(cs, k, pose, dt, view.droneSide);
        else R.chaseCamera(cs, k, pose, dt, split);
        G.render(cs.cam, rect, split ? v : undefined);
        if (fogSet) G.setFog(null, R.T.look.fog.near, R.T.look.fog.far);
      }
    }
    G.endFrame();
    R.stats.frames++;
    R.stats.drawCalls = G.stats.drawCalls; R.stats.sprites = G.stats.sprites; R.stats.particles = parts.length;
    R.stats.triangles = G.stats.triangles;
  };
})();
