/* =====================================================================
 * SNACK RALLY - fx.js : particles, status effects and screen overlays.
 * OWNER: Models lane (also owns models.js).
 * =====================================================================
 * SR.fx is the particle-kind registry from core.js, plus a few hooks that
 * render.js and ui.js call. Everything here is optional: render.js has a
 * built-in version of each piece and only uses yours when it exists.
 *
 * PARTICLE KINDS  SR.fx.register(id, def). render.js registers its built-in
 *   kinds (dust puff spark stars splat juice confetti flame ring bubbles
 *   sparkle smoke splash mud driftSpark) only for ids you have NOT
 *   registered, so registering one here replaces the built-in.
 *   Declarative def (all optional):
 *     {count: n|[min,max], life: [min,max] s, size: [min,max] m, grow: end
 *      size multiplier, speed: [min,max] m/s outward, up: [min,max] m/s,
 *      spread: radians around opts.dir (default all round), gravity: m/s2
 *      (down), drag: 1/s, tex: SR.gl sprite name or texture, colors:
 *      [[r,g,b],...], alpha, blend: 'add'|'normal', ground: true (flat),
 *      spin: [min,max] rad/s, jitter: start radius m, inherit: 0..1 of the
 *      emitter velocity}
 *   or a function def: {spawn(R, x, y, z, opts)} that calls
 *      R.particle({x,y,z,vx,vy,vz,life,size,grow,tex,color,alpha,blend,
 *                  ground,rot,vrot,gravity,drag,view}) as often as it likes.
 *   Fire one: SR.render.burst(id, x, y, z, opts)  opts: {dir: heading,
 *   count (multiplier), color, scale, vx, vy, vz, view (split-screen id)}.
 *
 * HOOKS (render.js / ui.js call them if you define them)
 *   SR.fx.react(ev, R) -> true      called for EVERY sim event of the race
 *        on screen (ev = bus payload). Return true to suppress render.js's
 *        built-in reaction to that event (its bursts and speech bubbles).
 *   SR.fx.status[key](G, kart, pose, ctx)   replaces the built-in look of a
 *        status, key one of: dizzy wobble shield rescue boost drift offroad
 *        splash. pose.head = [x,y,z] world head position.
 *   SR.fx.kart(G, kart, pose, ctx)     extra per-kart drawing every frame.
 *   SR.fx.frame(G, race, ctx)          extra world drawing every frame.
 *   SR.fx.drawOverlay(ctx2d, rect, kart, time)   2D overlay on the HUD
 *        canvas for one player's viewport (rect = {x,y,w,h} in CSS px):
 *        berry juice on the screen, dizzy wobble, etc. ui.js calls it once
 *        per human player per frame, after the HUD.
 *   ctx (3D hooks) = {time, dt, alpha, race, R: SR.render}
 *
 * WHAT THIS FILE ADDS (Models lane)
 *   Kinds (replacing render's built-ins of the same id): splat (berry),
 *     juice (melon), confetti, stars; new: foam (soda), toot (whoopee),
 *     honk (shockwave burst), boing (squash pop-back), steam (geysers),
 *     clippings (grass), seeds (melon seeds).
 *   Status looks: dizzy stars, bees round the head, soap-bubble shield,
 *     rescue bubble, boost flames (soda = foam jets), drift sparks that
 *     change colour with the charge, grass clippings, water splashes.
 *   Speech bubbles: SR.render.say is swapped (at runtime, once render.js has
 *     loaded) for a comic bubble sprite drawn by SR.fx.kart. Same signature
 *     say(kart, text, {dur, color, size, force}) and the same 'say' bus event
 *     {kart, text, race, t}. SR.fx.say is the same function; SR.fx.installSay()
 *     re-installs it. color = the bubble's fill (default white).
 *   Screen overlay per player (drawOverlay): purple berry juice that splats
 *     and drips away, melon juice + seeds + rind chunks, bees zooming across,
 *     orange juice drops (puddle), speed lines while boosting, soda foam at
 *     the edges, a soap-bubble rim while rescued, toot clouds (whoopee).
 *   Hit age comes from kart.lastHit {t, item} and SR.game.race.t (fallback:
 *   the time argument).
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var TAU = Math.PI * 2, PI = Math.PI;
  SR.fx.status = SR.fx.status || {};

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rr(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function warping() { return !!(SR.game && SR.game.warping); }
  function itemIs(item, name) { return typeof item === 'string' && item.indexOf(name) >= 0; }
  var per = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function KS(k) { var s = per && per.get(k); if (!s) { s = { acc: {}, say: null }; if (per) per.set(k, s); } return s; }
  function rate(st, key, perSec, dt, R) {
    var q = R && R.quality ? R.quality.levels[R.quality.level].emit : 1;
    var acc = (st.acc[key] || 0) + perSec * dt * q, n = Math.floor(acc);
    st.acc[key] = acc - n;
    return n;
  }

  /* ------------------------------------------------------------ particle kinds */
  var PURPLE = [[0.48, 0.18, 0.82], [0.62, 0.3, 0.94], [0.38, 0.12, 0.62]];
  var MELON = [[1, 0.36, 0.45], [1, 0.5, 0.56], [0.95, 0.22, 0.32]];
  function drops(R, x, y, z, o, cols, n, sp, up, size) {
    n = Math.round(n * (o.count || 1) * (R.quality ? R.quality.levels[R.quality.level].emit : 1));
    for (var i = 0; i < n; i++) {
      var a = Math.random() * TAU, s = rr(sp[0], sp[1]) * (o.scale || 1);
      R.particle({ x: x, y: y, z: z, vx: Math.sin(a) * s, vy: rr(up[0], up[1]), vz: Math.cos(a) * s, life: rr(0.5, 0.95),
        size: rr(size[0], size[1]) * (o.scale || 1), grow: 0.8, tex: 'drop', color: cols[i % cols.length], gravity: 15, rot: a + PI, view: o.view });
    }
  }
  /* berry: a purple splash, flying berry bits and a juicy stain on the road */
  SR.fx.register('splat', { spawn: function (R, x, y, z, o) {
    drops(R, x, y, z, o, PURPLE, 12, [2.5, 5.5], [2, 5], [0.22, 0.42]);
    for (var i = 0; i < 4; i++) R.particle({ x: x, y: y, z: z, vx: rr(-3, 3), vy: rr(4, 7), vz: rr(-3, 3), life: 0.8, size: 0.2, tex: 'circle', color: PURPLE[0], gravity: 16, view: o.view });
    R.particle({ x: x, y: 0.06, z: z, life: 3, size: 3 * (o.scale || 1), grow: 1.2, tex: 'splat', color: [0.5, 0.18, 0.78], alpha: 0.9, ground: true, rot: Math.random() * TAU, view: o.view });
    R.particle({ x: x, y: y, z: z, life: 0.25, size: 1.6 * (o.scale || 1), grow: 1.5, tex: 'burst', color: [0.7, 0.4, 1], alpha: 0.85, view: o.view });
  } });
  /* melon: pink juice, black seeds, green rind chunks, a big pink stain */
  SR.fx.register('juice', { spawn: function (R, x, y, z, o) {
    drops(R, x, y, z, o, MELON, 14, [3, 7], [3, 7], [0.25, 0.5]);
    R.burst('seeds', x, y, z, o);
    var n = Math.round(5 * (o.count || 1));
    for (var i = 0; i < n; i++) R.particle({ x: x, y: y, z: z, vx: rr(-5, 5), vy: rr(5, 9), vz: rr(-5, 5), life: rr(0.8, 1.2), size: rr(0.2, 0.32), tex: 'square', color: i % 2 ? [0.18, 0.6, 0.26] : [0.55, 0.9, 0.55], gravity: 18, vrot: rr(-9, 9), view: o.view });
    R.particle({ x: x, y: 0.06, z: z, life: 3, size: 4.2 * (o.scale || 1), grow: 1.15, tex: 'splat', color: [1, 0.38, 0.48], alpha: 0.85, ground: true, rot: Math.random() * TAU, view: o.view });
    R.particle({ x: x, y: y, z: z, life: 0.25, size: 2 * (o.scale || 1), grow: 1.5, tex: 'burst', color: [1, 0.55, 0.6], alpha: 0.85, view: o.view });
  } });
  SR.fx.register('seeds', { count: [6, 9], life: [0.6, 1], size: [0.1, 0.15], speed: [2, 6], up: [3, 7], gravity: 16, tex: 'drop', colors: [[0.12, 0.08, 0.07]], spin: [-6, 6] });
  /* soda: fizzy foam and bubbles */
  SR.fx.register('foam', { spawn: function (R, x, y, z, o) {
    var n = Math.round(10 * (o.count || 1));
    for (var i = 0; i < n; i++) {
      var a = (o.dir != null ? o.dir + PI : Math.random() * TAU) + rr(-0.8, 0.8), s = rr(1.5, 5);
      R.particle({ x: x, y: y, z: z, vx: Math.sin(a) * s + (o.vx || 0) * 0.3, vy: rr(0.5, 3), vz: Math.cos(a) * s + (o.vz || 0) * 0.3, life: rr(0.4, 0.9),
        size: rr(0.35, 0.8), grow: 1.6, tex: i % 3 ? 'puff' : 'bubble', color: i % 2 ? [1, 1, 1] : [0.8, 0.95, 1], alpha: 0.95, drag: 2.5, gravity: -1, view: o.view });
    }
  } });
  /* whoopee: a pinky-green toot cloud */
  SR.fx.register('toot', { spawn: function (R, x, y, z, o) {
    for (var i = 0; i < 9; i++) {
      var a = i / 9 * TAU + rr(-0.3, 0.3), s = rr(1.5, 3.5);
      R.particle({ x: x, y: y, z: z, vx: Math.sin(a) * s, vy: rr(0.3, 1.6), vz: Math.cos(a) * s, life: rr(0.9, 1.4), size: rr(0.9, 1.5), grow: 2.2,
        tex: i % 3 ? 'puff' : 'smoke', color: i % 2 ? [0.78, 0.95, 0.55] : [1, 0.72, 0.86], alpha: 0.8, drag: 1.8, view: o.view });
    }
    R.particle({ x: x, y: y + 0.6, z: z, life: 0.5, size: 2.2, grow: 2.2, tex: 'swirl', color: [1, 0.6, 0.8], alpha: 0.9, vrot: 6, view: o.view });
  } });
  /* the giant honker: yellow shock rings and a starburst */
  SR.fx.register('honk', { spawn: function (R, x, y, z, o) {
    R.particle({ x: x, y: 0.15, z: z, life: 0.5, size: 2, grow: 6, tex: 'ring', color: [1, 0.85, 0.25], alpha: 1, ground: true, view: o.view });
    R.particle({ x: x, y: 0.2, z: z, life: 0.65, size: 1.5, grow: 8, tex: 'ring', color: [1, 1, 1], alpha: 0.8, ground: true, view: o.view });
    R.particle({ x: x, y: y + 3, z: z, life: 0.25, size: 1.5, grow: 1.6, tex: 'burst', color: [1, 0.9, 0.3], alpha: 0.9, view: o.view });
    for (var i = 0; i < 12; i++) {
      var a = i / 12 * TAU;
      R.particle({ x: x + Math.sin(a) * 1.5, y: y + 0.8, z: z + Math.cos(a) * 1.5, vx: Math.sin(a) * 14, vy: 1, vz: Math.cos(a) * 14, life: 0.35, size: 0.5, grow: 0.3, tex: 'streak', color: [1, 0.95, 0.6], alpha: 0.9, rot: -a + PI / 2, view: o.view });
    }
  } });
  /* pop back from a pancake: a ring + stars */
  SR.fx.register('boing', { spawn: function (R, x, y, z, o) {
    R.particle({ x: x, y: 0.1, z: z, life: 0.4, size: 2.5, grow: 2.2, tex: 'ring', color: [1, 1, 1], alpha: 0.9, ground: true, view: o.view });
    for (var i = 0; i < 6; i++) {
      var a = i / 6 * TAU;
      R.particle({ x: x, y: y, z: z, vx: Math.sin(a) * 4, vy: rr(4, 6), vz: Math.cos(a) * 4, life: 0.7, size: 0.6, grow: 0.6, tex: 'star', color: [1, 0.86, 0.25], gravity: 12, vrot: rr(-5, 5), view: o.view });
    }
  } });
  SR.fx.register('stars', { count: [6, 8], life: [0.55, 0.9], size: [0.32, 0.55], grow: 0.6, speed: [1.8, 3.2], up: [3, 5], gravity: 10, tex: 'star',
    colors: [[1, 0.85, 0.2], [1, 1, 0.6], [1, 0.7, 0.3]], spin: [-5, 5] });
  SR.fx.register('confetti', { count: [16, 22], life: [0.9, 1.5], size: [0.28, 0.45], speed: [2, 6], up: [5, 9], gravity: 9, drag: 1.2, tex: 'square', spin: [-9, 9],
    colors: [[1, 0.35, 0.35], [1, 0.8, 0.2], [0.3, 0.75, 1], [0.45, 0.9, 0.4], [0.85, 0.45, 1], [1, 0.55, 0.8]] });
  SR.fx.register('steam', { count: [10, 14], life: [0.8, 1.4], size: [0.9, 1.6], grow: 2.4, speed: [0.5, 2], up: [5, 9], drag: 1.6, tex: 'puff', colors: [[1, 1, 1], [0.9, 0.97, 1]], alpha: 0.85 });
  SR.fx.register('clippings', { count: [2, 3], life: [0.3, 0.6], size: [0.18, 0.3], speed: [1, 3], up: [2, 4], gravity: 14, tex: 'square', spin: [-10, 10],
    colors: [[0.35, 0.7, 0.25], [0.5, 0.82, 0.3], [0.3, 0.6, 0.2]] });

  /* ------------------------------------------------------------ event reactions (on top of render's) */
  SR.fx.react = function (ev, R) {
    var k = ev.kart, t = ev.type;
    if (t === 'hit' && k) {
      if (ev.kind === 'launch' && itemIs(ev.item, 'whoopee')) { R.burst('toot', k.x, 0.8, k.z); R.shake(k, 0.8); }
      else if (ev.kind === 'spin') R.burst('stars', k.x, k.y + 2.4, k.z, { count: 0.6 });
      else if (ev.kind === 'wobble') R.burst('puff', k.x, k.y + 2.6, k.z, { count: 0.4 });
      if (itemIs(ev.item, 'puddle')) R.burst('splash', k.x, 0.4, k.z, { color: [1, 0.62, 0.12], count: 2 });
    } else if (t === 'itemUse' && k) {
      var fx = Math.sin(k.heading), fz = Math.cos(k.heading);
      if (itemIs(ev.item, 'honk')) { R.burst('honk', k.x, k.y, k.z); R.shake(k, 0.5); }
      else if (itemIs(ev.item, 'soda')) R.burst('foam', k.x - fx * 1.6, 0.9, k.z - fz * 1.6, { dir: k.heading, count: 2 });
      else if (itemIs(ev.item, 'bubble')) R.burst('bubbles', k.x, k.y + 1.2, k.z, { count: 1.5 });
      else if (itemIs(ev.item, 'bees')) R.burst('puff', k.x, k.y + 2, k.z, { count: 0.5, color: [1, 0.9, 0.4] });
      else if (itemIs(ev.item, 'berry')) R.burst('puff', k.x + fx * 2, 1, k.z + fz * 2, { count: 0.4, color: [0.85, 0.7, 1] });
    } else if (t === 'statusEnd' && k) {
      if (ev.kind === 'squash') R.burst('boing', k.x, k.y + 1.2, k.z);
    } else if (t === 'land' && k) {
      if (ev.dizzy) R.burst('stars', k.x, k.y + 2.2, k.z, { count: 0.7 });
    } else if (t === 'finish' && k) {
      if (ev.rank <= 3) R.burst('confetti', k.x, 3, k.z, { count: 2 });
    } else if (t === 'entityDespawn' && ev.entity) {
      var e = ev.entity;
      if (e.model === 'melon' && (ev.reason === 'splash' || ev.reason === 'hit' || ev.reason === 'ground')) R.burst('juice', e.x, 0.8, e.z, { scale: 1.3, count: 1.4 });
      else if (e.model === 'berry' && ev.reason === 'popped') R.burst('splat', e.x, Math.max(0.5, e.y), e.z, { scale: 0.6, count: 0.6 });
      else if (ev.reason === 'swatted') R.burst('stars', e.x, Math.max(1, e.y), e.z, { count: 0.6 });
    } else if (t === 'hazard' && k) {
      if (ev.kind === 'geyser') R.burst('steam', k.x, 0.5, k.z);
    } else if (t === 'shieldPop' && k) {
      R.burst('sparkle', k.x, k.y + 1.2, k.z);
    } else if (t === 'boost' && k && ev.source === 'soda') {
      R.burst('foam', k.x, 0.8, k.z, { dir: k.heading, count: 1.5 });
    }
    return false;
  };

  /* ------------------------------------------------------------ status looks */
  var m4 = SR.gl && SR.gl.m4, _M = m4 ? m4.create() : null, _p = [0, 0, 0];
  var BOPT = { alpha: 0.35, outline: false, transparent: true }, BEEOPT = {};
  SR.fx.status.dizzy = function (G, k, pose, ctx) {
    var h = pose.head, t = ctx.time;
    for (var s = 0; s < 4; s++) {
      var a = t * 4.2 + s / 4 * TAU, r = 0.75;
      G.sprite({ x: h[0] + Math.sin(a) * r, y: h[1] + 0.72 + Math.sin(a * 2 + s) * 0.08, z: h[2] + Math.cos(a) * r, size: 0.5 + 0.08 * Math.sin(t * 9 + s), tex: 'star', color: s % 2 ? [1, 0.86, 0.2] : [1, 1, 0.55], rot: a });
    }
    G.sprite({ x: h[0], y: h[1] + 0.75, z: h[2], size: 0.8, tex: 'swirl', color: [1, 1, 1], alpha: 0.55, rot: -t * 6 });
  };
  SR.fx.status.wobble = function (G, k, pose, ctx) {
    var mesh = ctx.R && ctx.R.modelMesh ? ctx.R.modelMesh('bee-one') : null, h = pose.head, t = ctx.time;
    for (var i = 0; i < 4; i++) {
      var a = t * (5.5 + i * 0.8) + i * 1.57, r = 0.85 + 0.2 * Math.sin(t * 3 + i);
      var x = h[0] + Math.sin(a) * r, y = h[1] + 0.35 + Math.sin(t * 9 + i * 2) * 0.25, z = h[2] + Math.cos(a) * r;
      if (mesh && m4) { m4.fromTRS(_M, [x, y, z], [0, a + PI / 2, Math.sin(t * 40 + i) * 0.3], 1); G.draw(mesh, _M, BEEOPT); }
      else G.sprite({ x: x, y: y, z: z, size: 0.34, tex: 'circle', color: [1, 0.84, 0.15] });
      /* a dotted buzz trail */
      G.sprite({ x: h[0] + Math.sin(a - 0.5) * r, y: y, z: h[2] + Math.cos(a - 0.5) * r, size: 0.12, tex: 'dot', color: [1, 1, 1], alpha: 0.7 });
    }
  };
  function bubbleAt(G, ctx, x, y, z, r, alpha, t) {
    var mesh = ctx.R && ctx.R.modelMesh ? ctx.R.modelMesh('rescue-bubble') : null;
    var wx = 1 + Math.sin(t * 5.3) * 0.04, wy = 1 + Math.sin(t * 5.3 + 1.6) * 0.04;
    if (mesh && m4) {
      m4.fromTRS(_M, [x, y, z], [0, t * 0.5, 0], [r * wx, r * wy, r * wx]);
      BOPT.alpha = alpha; G.draw(mesh, _M, BOPT);
    }
    G.sprite({ x: x, y: y, z: z, size: r * 2.1, tex: 'bubble', color: [0.9, 0.97, 1], alpha: Math.min(1, alpha * 2.2) });
    G.sprite({ x: x - r * 0.35, y: y + r * 0.45, z: z, size: r * 0.35, tex: 'dot', color: [1, 1, 1], alpha: 0.9 });
  }
  SR.fx.status.shield = function (G, k, pose, ctx) {
    var t = ctx.time, blink = k.fx.shield < 1.5 ? (Math.floor(t * 10) % 2 ? 0.4 : 1) : 1;
    bubbleAt(G, ctx, pose.x, pose.y + 1.2, pose.z, 1.85, 0.3 * blink, t);
  };
  SR.fx.status.rescue = function (G, k, pose, ctx) {
    var t = ctx.time;
    bubbleAt(G, ctx, pose.x, pose.y + 1.25, pose.z, 2.3, 0.4, t);
    if (ctx.dt > 0 && Math.random() < ctx.dt * 6) ctx.R.particle({ x: pose.x + rr(-1.5, 1.5), y: pose.y + rr(0.5, 2.5), z: pose.z + rr(-1.5, 1.5), vy: 0.6, life: 0.6, size: 0.4, tex: 'spark', color: [1, 1, 0.8], blend: 'add' });
  };
  SR.fx.status.boost = function (G, k, pose, ctx) {
    var R = ctx.R, st = KS(k), M = pose.matrix, ex = (R && R.kartParts ? R.kartParts(k.racerId).exhaust : null) || [[0, 0.8, -1.6]];
    var t = ctx.time, soda = k.boostSource === 'soda', fxs = Math.sin(pose.yaw), fzs = Math.cos(pose.yaw);
    for (var i = 0; i < ex.length; i++) {
      m4.transformPoint(_p, M, ex[i]);
      var fl = 0.8 + 0.25 * Math.sin(t * 47 + i * 2), back = 0.35;
      /* the steady flame (sprites, no particles): a hot core and an outer glow */
      G.sprite({ x: _p[0] - fxs * back, y: _p[1], z: _p[2] - fzs * back, size: 1.1 * fl, tex: 'puff', color: soda ? [0.55, 0.85, 1] : [1, 0.55, 0.12], alpha: 0.9, blend: 'add' });
      G.sprite({ x: _p[0] - fxs * back * 0.6, y: _p[1], z: _p[2] - fzs * back * 0.6, size: 0.6 * fl, tex: 'dot', color: [1, 1, 0.8], alpha: 1, blend: 'add' });
    }
    if (ctx.dt > 0) {
      var n = rate(st, 'boost', soda ? 50 : 34, ctx.dt, R);
      for (var q = 0; q < n; q++) {
        m4.transformPoint(_p, M, ex[q % ex.length]);
        if (soda) R.particle({ x: _p[0], y: _p[1], z: _p[2], vx: -fxs * 6 + rr(-1, 1), vy: rr(0.5, 2), vz: -fzs * 6 + rr(-1, 1), life: rr(0.35, 0.6), size: rr(0.35, 0.6), grow: 1.8,
          tex: q % 3 ? 'puff' : 'bubble', color: q % 2 ? [1, 1, 1] : [0.75, 0.93, 1], alpha: 0.95, drag: 3 });
        else R.particle({ x: _p[0], y: _p[1], z: _p[2], vx: -fxs * 4 + rr(-0.5, 0.5), vy: rr(0.5, 1.5), vz: -fzs * 4 + rr(-0.5, 0.5), life: 0.25, size: 0.7, grow: 0.3,
          tex: 'puff', color: q % 2 ? [1, 0.5, 0.12] : [1, 0.85, 0.3], blend: 'add' });
      }
    }
  };
  var DRIFT_COL = [[1, 1, 1], [0.35, 0.78, 1], [1, 0.45, 0.85]];
  SR.fx.status.drift = function (G, k, pose, ctx) {
    var R = ctx.R, st = KS(k), stg = clamp(k.drift.stage | 0, 0, 2), col = DRIFT_COL[stg], t = ctx.time;
    var fxs = Math.sin(pose.yaw), fzs = Math.cos(pose.yaw), rx = -fzs, rz = fxs;
    for (var side = -1; side <= 1; side += 2) {
      var wx = pose.x - fxs * 0.95 + rx * side * 0.95, wz = pose.z - fzs * 0.95 + rz * side * 0.95;
      if (stg > 0) {
        var gl = (stg === 2 ? 0.95 : 0.65) * (0.85 + 0.15 * Math.sin(t * 40 + side));
        G.sprite({ x: wx, y: 0.3, z: wz, size: gl, tex: 'spark', color: col, alpha: 1, blend: 'add', rot: t * 9 * side });
        G.sprite({ x: wx, y: 0.3, z: wz, size: gl * 1.3, tex: 'dot', color: col, alpha: 0.7, blend: 'add' });
      }
    }
    if (ctx.dt > 0) {
      var n = rate(st, 'drift', stg ? 34 : 14, ctx.dt, R);
      for (var q = 0; q < n; q++) {
        var s2 = q % 2 ? 1 : -1, px = pose.x - fxs * 0.95 + rx * s2 * 0.95, pz = pose.z - fzs * 0.95 + rz * s2 * 0.95;
        if (stg) {
          var a = pose.heading + PI + rr(-0.9, 0.9), sp = rr(3, 7);
          R.particle({ x: px, y: 0.25, z: pz, vx: Math.sin(a) * sp, vy: rr(1, 3.5), vz: Math.cos(a) * sp, life: rr(0.15, 0.35), size: rr(0.2, 0.38), grow: 0.4, tex: 'spark', color: col, blend: 'add', gravity: 12 });
        } else R.particle({ x: px, y: 0.3, z: pz, vy: 0.8, life: 0.55, size: 0.6, grow: 2.2, tex: 'puff', color: [1, 1, 1], alpha: 0.6, drag: 1 });
      }
    }
  };
  SR.fx.status.offroad = function (G, k, pose, ctx) {
    if (!(ctx.dt > 0)) return;
    var R = ctx.R, st = KS(k), n = rate(st, 'offroad', 12, ctx.dt, R), fxs = Math.sin(pose.yaw), fzs = Math.cos(pose.yaw);
    var g = R.T && R.T.look ? R.T.look.palette.grass2 : [0.45, 0.7, 0.3];
    for (var q = 0; q < n; q++) {
      if (q % 2) R.burst('clippings', pose.x - fxs * 1.2 + rr(-0.8, 0.8), 0.3, pose.z - fzs * 1.2 + rr(-0.8, 0.8), { count: 0.5, dir: pose.heading + PI });
      else R.burst('dust', pose.x - fxs * 1.2, 0.3, pose.z - fzs * 1.2, { count: 0.25, color: g });
    }
  };
  SR.fx.status.splash = function (G, k, pose, ctx) {
    if (!(ctx.dt > 0)) return;
    var R = ctx.R, st = KS(k), z = k.zone, mud = z && z.effect === 'mud', n = rate(st, 'splash', 16, ctx.dt, R);
    var fxs = Math.sin(pose.yaw), fzs = Math.cos(pose.yaw), rx = -fzs, rz = fxs;
    for (var q = 0; q < n; q++) {
      var s = q % 2 ? 1 : -1;
      R.burst(mud ? 'mud' : 'splash', pose.x - fxs * 0.8 + rx * s * 1.1, 0.2, pose.z - fzs * 0.8 + rz * s * 1.1, { count: 0.35 });
    }
    if (!mud) {
      var t = ctx.time;
      G.sprite({ x: pose.x, y: 0.08, z: pose.z, size: 3.2 + Math.sin(t * 8) * 0.2, tex: 'ring', color: [0.9, 0.98, 1], alpha: 0.6, ground: true });
    }
  };

  /* ------------------------------------------------------------ comic speech bubbles */
  var bubTex = {}, bubKeys = [];
  var FONT = 'ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  function bubbleTexture(G, text, fill) {
    var key = text + '|' + fill;
    if (bubTex[key]) return bubTex[key];
    var px = 56, pad = 22, sw = 7;
    var font = '900 ' + px + 'px ' + FONT;
    var m = (typeof document !== 'undefined' ? document.createElement('canvas') : null);
    if (!m) return null;
    var mc = m.getContext('2d'); mc.font = font;
    var tw = Math.ceil(mc.measureText(text).width);
    var bw = Math.max(tw + pad * 2, px * 1.6), bh = Math.round(px * 1.15 + pad), tail = 24;
    var W = Math.ceil(bw + sw * 2 + 4), H = Math.ceil(bh + tail + sw * 2 + 4);
    var tex = G.makeTexture(W, H, function (c) {
      var x0 = sw + 2, y0 = sw + 2, r = Math.min(bh / 2, 34);
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(x0 + r, y0); c.lineTo(x0 + bw - r, y0); c.quadraticCurveTo(x0 + bw, y0, x0 + bw, y0 + r);
      c.lineTo(x0 + bw, y0 + bh - r); c.quadraticCurveTo(x0 + bw, y0 + bh, x0 + bw - r, y0 + bh);
      c.lineTo(x0 + bw * 0.42, y0 + bh); c.lineTo(x0 + bw * 0.3, y0 + bh + tail); c.lineTo(x0 + bw * 0.28, y0 + bh);
      c.lineTo(x0 + r, y0 + bh); c.quadraticCurveTo(x0, y0 + bh, x0, y0 + bh - r);
      c.lineTo(x0, y0 + r); c.quadraticCurveTo(x0, y0, x0 + r, y0); c.closePath();
      c.fillStyle = fill; c.fill();
      c.lineWidth = sw; c.strokeStyle = '#2b1d14'; c.stroke();
      c.font = font; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#2b1d14';
      c.fillText(text, x0 + bw / 2, y0 + bh / 2 + px * 0.05);
    }, { premultiply: true, mipmap: false });
    bubTex[key] = tex; bubKeys.push(key);
    if (bubKeys.length > 80) { var old = bubKeys.shift(); if (G.freeTexture) G.freeTexture(bubTex[old]); delete bubTex[old]; }
    return tex;
  }
  SR.fx.say = function (kart, text, o) {
    if (!kart) return;
    o = o || {};
    var st = KS(kart), R = SR.render || {};
    if (st.say && st.say.age < 0.6 && !o.force) return;           /* one bubble at a time; no spam */
    st.say = { text: String(text), age: 0, dur: o.dur || 1.1, color: o.color || '#ffffff', size: o.size || 0.95 };
    /* audio babbles the racer's silly voice when a bubble pops (same event as render.js) */
    SR.events.emit('say', { type: 'say', t: R.race ? R.race.t : 0, race: R.race || null, kart: kart, text: text });
  };
  SR.fx.installSay = function () {
    var R = SR.render;
    if (!R || typeof R.say !== 'function' || R.say === SR.fx.say) return false;
    R._builtinSay = R.say;
    R.say = SR.fx.say;
    return true;
  };
  function drawBubble(G, k, pose, ctx) {
    var st = KS(k), s = st.say;
    if (!s) return;
    s.age += ctx.dt || 0;
    if (s.age > s.dur) { st.say = null; return; }
    var tex = bubbleTexture(G, s.text, s.color);
    if (!tex) return;
    var u = s.age / 0.2, pop = u < 1 ? 1 + 2.4 * Math.pow(u - 1, 3) + 1.3 * Math.pow(u - 1, 2) : 1;
    var fade = Math.min(1, (s.dur - s.age) / 0.25), h = pose.head;
    var y = h[1] + 1.3 + s.age * 0.35, size = 1.05 * s.size * Math.max(0.05, pop);
    var R = ctx.R || {}, views = R._views;
    if (!views) { G.sprite({ x: h[0], y: y, z: h[2], size: size, tex: tex, alpha: fade }); return; }
    for (var vi = 0; vi < views.length; vi++) {
      var cs = R.cams && R.cams[vi];
      if (!cs) continue;
      var vw = views.length > 1 ? vi : undefined;
      var lx = cs.look[0] - cs.eye[0], lz = cs.look[2] - cs.eye[2], ll = Math.sqrt(lx * lx + lz * lz) || 1;
      lx /= ll; lz /= ll;
      if (views[vi].kart === k) {
        /* your own bubble: small, solid, beside your head (not up over the gadget slot) */
        G.sprite({ x: h[0] - lz * 1.05, y: h[1] + 0.72 + s.age * 0.12, z: h[2] + lx * 1.05, size: size * 0.6, tex: tex, alpha: fade, view: vw });
        continue;
      }
      /* depth along this camera's view: karts beside or just behind the lens would throw their
       * bubble onto the HUD corners (lap counter), and hidden karts (render kartFade) say nothing */
      var dx = h[0] - cs.eye[0], dz = h[2] - cs.eye[2], depth = dx * lx + dz * lz;
      var a = clamp((depth - 4.2) / 1.6, 0, 1) * fade;
      if (a > 0.02 && R.kartFade && R.kartFade(k, pose, vi, ctx.dt || 0) < 0.5) a = 0;
      if (a <= 0.02) continue;
      G.sprite({ x: h[0], y: y, z: h[2], size: size * clamp(depth / 12, 1, 2.2), tex: tex, alpha: a, view: vw });
    }
  }
  SR.fx.kart = function (G, k, pose, ctx) { drawBubble(G, k, pose, ctx); };
  SR.fx.frame = function () { SR.fx.installSay(); };
  if (SR.events && SR.events.on) SR.events.on('raceSetup', function () { SR.fx.installSay(); });
  if (typeof window !== 'undefined' && typeof setTimeout === 'function') setTimeout(function () { SR.fx.installSay(); }, 0);

  /* ------------------------------------------------------------ the per-player screen overlay */
  function srng(seed) {
    var a = (seed >>> 0) || 1;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function popScale(age) { var u = age / 0.14; return u >= 1 ? 1 : Math.max(0, 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2)); }
  function blob(c, x, y, r, rnd, n) {
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
    for (var i = 0; i < n; i++) {
      var a = rnd() * TAU, d = r * (0.85 + rnd() * 0.5), rr2 = r * (0.18 + rnd() * 0.3);
      c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, rr2, 0, TAU); c.fill();
      if (rnd() < 0.5) { c.beginPath(); c.arc(x + Math.cos(a) * d * 1.45, y + Math.sin(a) * d * 1.45, rr2 * 0.45, 0, TAU); c.fill(); }
    }
  }
  /* splat + drips. cols = [main, light, dark] css strings */
  function juiceSplats(c, rect, age, seed, cols, count, seeds, zone) {
    zone = zone || [0.1, 0.6, 1];                                /* [top, height, size] as fractions */
    var rnd = srng(seed), S = Math.min(rect.w, rect.h), life = 3.2;
    var alpha = age < 2 ? 1 : clamp(1 - (age - 2) / (life - 2), 0, 1);
    if (alpha <= 0) return;
    c.globalAlpha = alpha;
    for (var i = 0; i < count; i++) {
      var x = rect.x + rect.w * (0.12 + rnd() * 0.76), y = rect.y + rect.h * (zone[0] + rnd() * zone[1]);
      var r = S * (0.05 + rnd() * 0.06) * zone[2] * popScale(age - i * 0.04), slide = Math.max(0, age - 0.4) * S * (0.04 + rnd() * 0.05);
      if (r <= 0) continue;
      y += slide * 0.5;
      /* drips running down */
      var nd = 2 + ((rnd() * 3) | 0);
      c.fillStyle = cols[0];
      for (var j = 0; j < nd; j++) {
        var dx = x + (rnd() - 0.5) * r * 1.5, w = r * (0.16 + rnd() * 0.14), len = r * 0.4 + Math.max(0, age - 0.25) * S * (0.06 + rnd() * 0.12);
        c.fillRect(dx - w / 2, y, w, len);
        c.beginPath(); c.arc(dx, y + len, w * 0.75, 0, TAU); c.fill();
      }
      c.fillStyle = cols[2]; blob(c, x + r * 0.08, y + r * 0.1, r * 1.04, srng(seed + i * 7), 7);
      c.fillStyle = cols[0]; blob(c, x, y, r, srng(seed + i * 7), 7);
      c.fillStyle = cols[1]; c.beginPath(); c.arc(x - r * 0.15, y - r * 0.12, r * 0.55, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.beginPath(); c.ellipse(x - r * 0.38, y - r * 0.42, r * 0.2, r * 0.11, -0.6, 0, TAU); c.fill();
      if (seeds) {
        c.fillStyle = '#1c1210';
        for (var q = 0; q < 4; q++) {
          var sx = x + (rnd() - 0.5) * r * 1.4, sy = y + (rnd() - 0.5) * r + Math.max(0, age - 0.3) * S * 0.08 * (1 + q * 0.3);
          c.beginPath(); c.ellipse(sx, sy, r * 0.07, r * 0.12, rnd() - 0.5, 0, TAU); c.fill();
        }
      }
    }
    c.globalAlpha = 1;
  }
  function rindChunks(c, rect, age, seed) {
    if (age > 1.6) return;
    var rnd = srng(seed + 99), S = Math.min(rect.w, rect.h);
    for (var i = 0; i < 3; i++) {
      var x0 = rect.x + rect.w * (0.2 + rnd() * 0.6), y0 = rect.y + rect.h * (0.25 + rnd() * 0.3);
      var vx = (rnd() - 0.5) * S * 1.2, vy = -S * (0.5 + rnd() * 0.4), g = S * 3.2;
      var x = x0 + vx * age, y = y0 + vy * age + g * age * age / 2, r = S * (0.06 + rnd() * 0.03), rot = (rnd() - 0.5) * 8 * age;
      c.save(); c.translate(x, y); c.rotate(rot);
      c.fillStyle = '#ff5d73'; c.beginPath(); c.arc(0, 0, r, 0, PI); c.fill();
      c.lineWidth = r * 0.28; c.strokeStyle = '#2f9e44'; c.beginPath(); c.arc(0, 0, r, 0.05, PI - 0.05); c.stroke();
      c.lineWidth = r * 0.1; c.strokeStyle = '#b2f2bb'; c.beginPath(); c.arc(0, 0, r * 0.86, 0.1, PI - 0.1); c.stroke();
      c.fillStyle = '#1c1210'; c.beginPath(); c.ellipse(-r * 0.3, r * 0.3, r * 0.08, r * 0.13, 0.3, 0, TAU); c.ellipse(r * 0.25, r * 0.35, r * 0.08, r * 0.13, -0.3, 0, TAU); c.fill();
      c.restore();
    }
  }
  function drawBee(c, x, y, s, t, dir) {
    c.save(); c.translate(x, y); c.scale(dir, 1); c.rotate(Math.sin(t * 9) * 0.25);
    c.fillStyle = 'rgba(230,245,255,0.9)'; c.strokeStyle = '#2b1d14'; c.lineWidth = s * 0.08;
    var flap = 0.7 + 0.3 * Math.sin(t * 60);
    c.beginPath(); c.ellipse(-s * 0.15, -s * 0.55, s * 0.32, s * 0.45 * flap, -0.4, 0, TAU); c.fill(); c.stroke();
    c.beginPath(); c.ellipse(s * 0.2, -s * 0.55, s * 0.28, s * 0.4 * flap, 0.4, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#ffd43b'; c.beginPath(); c.ellipse(0, 0, s * 0.62, s * 0.45, 0, 0, TAU); c.fill(); c.stroke();
    c.save(); c.beginPath(); c.ellipse(0, 0, s * 0.62, s * 0.45, 0, 0, TAU); c.clip();
    c.fillStyle = '#2b1d14'; c.fillRect(-s * 0.25, -s, s * 0.17, s * 2); c.fillRect(s * 0.05, -s, s * 0.17, s * 2);
    c.restore();
    c.fillStyle = '#2b1d14'; c.beginPath(); c.arc(s * 0.4, -s * 0.08, s * 0.07, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(-s * 0.62, 0); c.lineTo(-s * 0.85, s * 0.06); c.lineTo(-s * 0.6, s * 0.12); c.fill();
    c.restore();
  }
  function speedLines(c, rect, t, strength, seed) {
    var rnd = srng(seed), cx = rect.x + rect.w / 2, cy = rect.y + rect.h * 0.55, D = Math.sqrt(rect.w * rect.w + rect.h * rect.h) / 2;
    c.fillStyle = '#ffffff';
    for (var i = 0; i < 22; i++) {
      var a = rnd() * TAU, ph = (t * (2.5 + rnd() * 2) + rnd()) % 1, w = 0.012 + rnd() * 0.012;
      var r0 = D * (0.62 + ph * 0.3), r1 = r0 + D * (0.16 + rnd() * 0.12);
      c.globalAlpha = 0.45 * strength * Math.sin(ph * PI);
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a + w) * r1, cy + Math.sin(a + w) * r1);
      c.lineTo(cx + Math.cos(a - w) * r1, cy + Math.sin(a - w) * r1);
      c.closePath(); c.fill();
    }
    c.globalAlpha = 1;
  }
  function foamEdges(c, rect, t, strength) {
    var S = Math.min(rect.w, rect.h), n = 26;
    c.globalAlpha = 0.9 * strength;
    for (var i = 0; i < n; i++) {
      var u = i / (n - 1), side = i % 3;
      var x, y, r = S * (0.03 + 0.025 * Math.sin(i * 1.7 + t * 6) + 0.025);
      if (side === 0) { x = rect.x + u * rect.w; y = rect.y + rect.h - r * 0.4 + Math.sin(t * 7 + i) * r * 0.3; }
      else if (side === 1) { x = rect.x + r * 0.3; y = rect.y + rect.h * (0.35 + u * 0.65); }
      else { x = rect.x + rect.w - r * 0.3; y = rect.y + rect.h * (0.35 + u * 0.65); }
      c.fillStyle = i % 2 ? '#ffffff' : '#dff4ff';
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(120,190,230,0.8)'; c.lineWidth = Math.max(1, r * 0.12); c.stroke();
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.2, 0, TAU); c.fill();
    }
    c.globalAlpha = 1;
  }
  function tootClouds(c, rect, age) {
    if (age > 1.4) return;
    var S = Math.min(rect.w, rect.h), a = clamp(1 - age / 1.4, 0, 1), g = 1 + age * 0.8;
    c.globalAlpha = 0.75 * a;
    [[0.06, 0.92, '#c9f2a0'], [0.94, 0.9, '#ffc2dc'], [0.15, 0.98, '#ffc2dc'], [0.85, 0.99, '#c9f2a0']].forEach(function (p, i) {
      var x = rect.x + rect.w * p[0], y = rect.y + rect.h * p[1] - age * S * 0.12, r = S * 0.09 * g;
      c.fillStyle = p[2];
      c.beginPath(); c.arc(x, y, r, 0, TAU); c.arc(x + r * 0.8, y + r * 0.2, r * 0.75, 0, TAU); c.arc(x - r * 0.75, y + r * 0.25, r * 0.7, 0, TAU); c.fill();
      void i;
    });
    c.globalAlpha = 1;
  }
  function bubbleRim(c, rect, t) {
    var cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2, R = Math.sqrt(rect.w * rect.w + rect.h * rect.h) / 2;
    var g = c.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
    g.addColorStop(0, 'rgba(200,235,255,0)'); g.addColorStop(0.7, 'rgba(200,235,255,0.18)'); g.addColorStop(0.86, 'rgba(255,200,240,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0.6)');
    c.fillStyle = g; c.fillRect(rect.x, rect.y, rect.w, rect.h);
    c.globalAlpha = 0.85; c.fillStyle = '#ffffff';
    c.beginPath(); c.ellipse(rect.x + rect.w * 0.2, rect.y + rect.h * 0.18, rect.w * 0.05, rect.h * 0.025, -0.6, 0, TAU); c.fill();
    c.globalAlpha = 1;
    void t;
  }
  SR.fx.drawOverlay = function (c, rect, kart, time) {
    if (!c || !rect || !kart) return;
    var race = (SR.game && SR.game.race) || null, now = race ? race.t : time;
    var lh = kart.lastHit, age = lh ? now - lh.t : 99, seed = lh ? ((Math.floor(lh.t * 60) * 131 + kart.idx * 17) >>> 0) : 1;
    var fx = kart.fx || {};
    var busy = (lh && age < 3.3) || fx.wobble > 0 || fx.boost > 0 || kart.rescue;
    if (!busy) return;
    c.save();
    c.beginPath(); c.rect(rect.x, rect.y, rect.w, rect.h); c.clip();
    if (fx.boost > 0) {
      var str = clamp(fx.boost / 0.4, 0, 1);
      speedLines(c, rect, time, str, 7 + kart.idx);
      if (kart.boostSource === 'soda') foamEdges(c, rect, time, str);
    }
    if (lh && age >= 0 && age < 3.3) {
      if (itemIs(lh.item, 'berry')) juiceSplats(c, rect, age, seed, ['#7b2fd0', '#a35cf2', '#4c1a86'], 4, false);
      else if (itemIs(lh.item, 'melon')) { juiceSplats(c, rect, age, seed, ['#ff4f6a', '#ff8fa0', '#c42443'], 5, true); rindChunks(c, rect, age, seed); }
      else if (itemIs(lh.item, 'puddle') && age < 1.8) juiceSplats(c, rect, age + 1.2, seed, ['#ff9f1c', '#ffc35c', '#d9780a'], 5, false, [0.8, 0.15, 0.45]);
      else if (itemIs(lh.item, 'whoopee')) tootClouds(c, rect, age);
    }
    if (fx.wobble > 0) {
      var S = Math.min(rect.w, rect.h);
      for (var i = 0; i < 4; i++) {
        var dir = i % 2 ? -1 : 1, p = (time * (0.32 + i * 0.05) + i * 0.29) % 1;
        var x = dir > 0 ? rect.x - S * 0.1 + p * (rect.w + S * 0.2) : rect.x + rect.w + S * 0.1 - p * (rect.w + S * 0.2);
        var y = rect.y + rect.h * (0.2 + i * 0.15) + Math.sin(time * 5 + i * 2) * S * 0.06;
        c.fillStyle = 'rgba(255,255,255,0.7)';
        for (var d = 1; d < 5; d++) { c.beginPath(); c.arc(x - dir * d * S * 0.035, y - Math.sin(time * 5 + i * 2 - d * 0.3) * S * 0.01 * d, S * 0.006, 0, TAU); c.fill(); }
        drawBee(c, x, y, S * 0.055, time + i, dir);
      }
    }
    if (kart.rescue) bubbleRim(c, rect, time);
    c.restore();
  };
  void pick;
})();
