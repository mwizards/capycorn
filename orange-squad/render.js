/* =============================================================================
 ORANGE SQUAD — render.js : simulation state -> SQ.iso draw calls (core file).
 Loaded after iso.js, terrain.js and fx.js. No DOM access at load time (loads in Node for the tests).
 ------------------------------------------------------------------------------
 SQ.render.attach(state)          once per new sim state (game.js): terrain, decor, caches, night
 SQ.render.frame(state, dt, o)    once per animation frame (dt real seconds, 0 while paused).
                                  o {cam: 'follow'|'map', game} . Draws the world, flushes, then the screen
                                  overlays (objective/partner arrows, SQ.ui.drawHud). Returns R.stats.
 SQ.render.onEvent(ev, state)     game.js forwards every live sim event (sounds/effects live in fx.js, audio.js)
 EXTENSION POINTS (lanes plug in here; no need to edit this file)
   SQ.render.drawStructure[type] = fn(state, s, R) -> true to skip the default drawing of that structure type
   SQ.render.drawEnemy[type]     = fn(state, e, R, opts) called after the default sprite opts are built; mutate
                                   opts (anim, tint, scale, glow ...) or return true to draw it yourself.
                                   drawEnemy['*'] runs first for every invader (Look lane styling)
   These tables may be filled from ANY lane file that loads before render.js: render.js keeps existing entries.
     SQ.render = SQ.render || {}; (SQ.render.drawEnemy = SQ.render.drawEnemy || {}).king = function (st, e, R, o) {...};
   Only touch SQ.iso inside the function body (it runs in the browser); assigning the function is DOM-free.
   SQ.render.drawHero            = fn(state, h, R, opts) same idea for heroes (opts of the body sprite)
   SQ.render.drawProjectile[key] = fn(state, p, R, opts) key = p.behave, else p.sprite (opts: the item.sheet or
                                   p.art sprite opts; mutate or return true). A projectile with p.art draws that art
                                   id (anim p.anim) instead of an item.sheet frame (e.g. the king's thrown crown)
   SQ.render.drawPickup[type]    = fn(state, p, R, opts)   SQ.render.drawFriend[type] = fn(state, f, R, opts)
   Telegraph shapes drawn here: 'circle' (fills as it counts down), 'line', 'ring' (sim.shockwave: an expanding band)
   SQ.hooks 'renderWorld'  (state, R)        after the default world submissions, before iso.flush (add sprites,
                                             lights, ground marks, effects that follow state)
   SQ.hooks 'renderScreen' (state, ctx, R)   after flush and the HUD, ctx in logical px (screen-space overlays)
   SQ.ui.drawHud(ctx, state, R)  the HUD (UI lane) is called after flush every frame when it exists
 HELPERS FOR LANES
   R.icon(ctx, artId, animOrFrame, cx, cy, size, alpha) draw one art frame centred at a screen point (HUD icons)
   R.art(ctx, artId, anim, x, y, height, o)   draw a frame with its anchor (feet) on a screen point (portraits);
                                   height = how tall one whole cell is drawn; o {flip, alpha}
   R.top(artId)                    approx. logical px from the feet to the top of the art (for bubbles, bars)
   R.anim(id, name, dt)            per-instance animation clock (resets when the name changes)
   R.edgeArrow(ctx, x, y, z, o)    draw an off-screen arrow badge for a world point; o {color, icon, frame, label}
   R.cam = 'follow' | 'map'        camera mode (URL cam=map)
   R.stats {submitted, sprites, ms}
 Sizes: art drawHeight decides (heroes about 90-100 px tall, cubs about 80, king about 190 at zoom 1).
============================================================================= */
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var R = SQ.render = SQ.render || {};
  var m = SQ.m, TAU = Math.PI * 2;
  R.drawStructure = R.drawStructure || {};
  R.drawEnemy = R.drawEnemy || {};
  R.drawHero = R.drawHero || null;
  R.drawProjectile = R.drawProjectile || {};
  R.drawPickup = R.drawPickup || {};
  R.drawFriend = R.drawFriend || {};
  R.cam = 'follow';
  R.stats = { submitted: 0, sprites: 0, ms: 0 };
  R.state = null;

  var cache = new Map(), frameNo = 0, decor = [], props = [], lanterns = [], nightDark = 0;
  var GLOW = { power: '#ffb000', shield: '#7fd6ff', zoom: '#5ad1ff', magnet: '#ff6a6a', weaponCrate: '#ffe066', snack: '#ffd84a' };

  function iso() { return SQ.iso; }
  function C(id) {
    var c = cache.get(id);
    if (!c) { c = { anim: null, t: 0, born: frameNo, seen: frameNo, trail: [] }; cache.set(id, c); }
    c.seen = frameNo;
    return c;
  }
  R.anim = function (id, name, dt) {
    var c = C(id);
    if (c.anim !== name) { c.anim = name; c.t = 0; } else c.t += dt;
    return c.t;
  };
  var topCache = {};
  R.top = function (id) {
    var en = iso().art.get(id);
    if (!en) return 80;
    var k = id + ':' + en.priority + ':' + en.status;
    if (topCache[k] == null) topCache[k] = en.drawHeight * en.anchor[1] / en.cell[1] * (en.single ? 0.95 : 0.82);
    return topCache[k];
  };
  function sub(id, x, y, z, o) { iso().sprite(id, x, y, z, o); R.stats.submitted++; }

  // ---------------------------------------------------------------- attach
  R.attach = function (state) {
    var I = iso(); R.state = state;
    cache.clear(); frameNo = 0;
    var map = state.map, T = SQ.terrain;
    if (T && T.grid) I.setTerrain(T.grid(map), T.stylesFor ? T.stylesFor(map) : null);
    else I.setTerrain({ w: map.w, h: map.h, get: function (i, j) { var k = map.kinds[map.terrain[j * map.w + i]]; return k === 'flowers' ? 'meadow' : k === 'shallow' ? 'water' : k === 'rock' ? 'cliff' : k; } });
    decor = T && T.scatter ? T.scatter(map) : [];
    decor.forEach(function (d) { d.o = { scale: d.scale || 1, flip: !!d.flip }; });
    props = map.props.map(function (p) {
      var o = T && T.propOpts ? T.propOpts(p) : { scale: p.scale || 1, flip: !!p.flip };
      return o ? { p: p, o: o } : null;
    }).filter(Boolean);
    lanterns = map.props.filter(function (p) { return p.sprite === 'prop.lantern'; });
    var md = SQ.missions.get(state.mission.id) || {}, th = T && T.theme ? T.theme(map) : {};
    nightDark = map.night || md.night ? (th.night || 0.62) : 0;
    I.setNight(nightDark, th.nightColor || '#0c1838');
    if (I.decals) I.decals.list.length = 0;
    if (I.particles) I.particles.list.forEach(function (p) { p.alive = false; });
    R.snapCamera(state);
  };

  R.snapCamera = function (state) {
    var I = iso(), c = state.cam;
    if (R.cam === 'map') { var f = mapFrame(state); I.camSnap(f.x, f.y, f.z); }
    else I.camSnap(c.x, c.y, c.zoom);
  };
  function mapFrame(state) {
    var I = iso(), w = state.map.w, h = state.map.h;
    var z = Math.min(I.W / ((w + h) * 40 + 60), I.H / ((w + h) * 20 + 190)) * 0.98;
    // centre on the map diamond, nudged down so tall sprites at the top edge stay in view
    var off = 70 / z / 40;
    return { x: w / 2 - off, y: h / 2 - off, z: z };
  }

  R.onEvent = function (ev, state) {
    // structures that pop up get a fresh birth time for the boing
    if (ev.type === 'towerBuilt' && ev.tower) { var c = C(ev.tower.id); c.born = frameNo; }
  };

  // ---------------------------------------------------------------- frame
  R.frame = function (state, dt, o) {
    var I = iso(); o = o || {};
    var t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    frameNo++;
    R.stats.submitted = 0;
    if (o.cam) R.cam = o.cam;
    if (state !== R.state) R.attach(state);
    // camera: the sim frames the heroes (shared co-op camera); the engine only adds shake
    if (R.cam === 'map') { var f = mapFrame(state); I.cam.x = I.cam.tx = f.x; I.cam.y = I.cam.ty = f.y; I.cam.zoom = I.cam.tzoom = f.z; }
    else { var c = state.cam; I.cam.x = I.cam.tx = c.x; I.cam.y = I.cam.ty = c.y; I.cam.zoom = I.cam.tzoom = c.zoom; }
    I.beginFrame(dt);
    drawWorld(state, dt);
    SQ.hooks.run('renderWorld', state, R);
    I.flush();
    var ctx = I.ctx;
    if (ctx) {
      var P = I.pixelScale;
      ctx.setTransform(P, 0, 0, P, 0, 0);
      drawArrows(ctx, state, o.game);
      if (SQ.ui && SQ.ui.drawHud) { ctx.setTransform(P, 0, 0, P, 0, 0); ctx.save(); SQ.ui.drawHud(ctx, state, R); ctx.restore(); }
      ctx.setTransform(P, 0, 0, P, 0, 0);
      SQ.hooks.run('renderScreen', state, ctx, R);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    if (frameNo % 120 === 0) cache.forEach(function (v, k) { if (frameNo - v.seen > 90) cache.delete(k); });
    R.stats.sprites = I.stats.sprites;
    R.stats.ms = t0 ? Math.round((performance.now() - t0) * 100) / 100 : 0;
    return R.stats;
  };

  function drawWorld(state, dt) {
    var I = iso(), i, n;
    // decorative frame + map props (culled)
    for (i = 0; i < decor.length; i++) { var d = decor[i]; if (I.onScreen(d.x, d.y, 0, 220)) sub(d.sprite, d.x, d.y, 0, d.o); }
    for (i = 0; i < props.length; i++) { var pp = props[i]; if (I.onScreen(pp.p.x, pp.p.y, 0, 220)) sub(pp.p.sprite, pp.p.x, pp.p.y, 0, pp.o); }
    // telegraphs (ground)
    for (i = 0; i < state.telegraphs.length; i++) {
      var tg = state.telegraphs[i]; if (tg.dead) continue;
      var col = tg.team === 'enemy' ? '#ff5a3c' : '#5ad1ff', pr = 1 - tg.t / (tg.total || 1);
      if (tg.shape === 'line') I.groundLine(tg.x, tg.y, tg.x2, tg.y2, { width: tg.w, color: col, progress: pr });
      else if (tg.shape === 'ring') {
        I.groundCircle(tg.x, tg.y, Math.max(0.1, tg.r), { color: col, alpha: 0.95, fill: 0, width: Math.max(4, tg.w * 18) });
        if (tg.r1) I.groundCircle(tg.x, tg.y, tg.r1, { color: col, alpha: 0.35, fill: 0, width: 2, dash: true });
      }
      else I.groundCircle(tg.x, tg.y, tg.r, { color: col, progress: pr, pulse: true });
    }
    for (i = 0, n = state.structures.length; i < n; i++) {
      var ss = state.structures[i];
      drawStructure(state, ss, dt);
      if (ss.vars && ss.vars.shielded && !ss.dead) shieldDome(ss);
    }
    for (i = 0; i < state.pickups.length; i++) drawPickup(state, state.pickups[i]);
    for (i = 0; i < state.friends.length; i++) drawFriend(state, state.friends[i], dt);
    for (i = 0; i < state.enemies.length; i++) drawEnemy(state, state.enemies[i], dt);
    for (i = 0; i < state.heroes.length; i++) drawHero(state, state.heroes[i], dt);
    for (i = 0; i < state.projectiles.length; i++) drawProjectile(state, state.projectiles[i]);
    // aim markers in each player's colour
    for (i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      if (!h.aimTarget || h.dizzy) continue;
      var tgt = SQ.sim.find(state, h.aimTarget);
      if (tgt && !tgt.dead && !tgt.dizzy) I.targetMarker(tgt.x, tgt.y, { color: h.color, r: (tgt.r || 0.4) + 0.22 });
    }
    if (nightDark > 0) lights(state);
  }

  function lights(state) {
    var I = iso(), i;
    for (i = 0; i < lanterns.length; i++) I.light(lanterns[i].x, lanterns[i].y, 1.6, 4.4, { color: '#ffcf6b' });
    for (i = 0; i < state.heroes.length; i++) { var h = state.heroes[i]; I.light(h.x, h.y, 1, 3.4, { color: '#ffe2b0', intensity: 0.85 }); }
    for (i = 0; i < state.structures.length; i++) {
      var s = state.structures[i]; if (s.dead && s.type !== 'portal') continue;
      if (s.type === 'palace') I.light(s.x, s.y, 1, 5.5, { color: '#ffb35a', intensity: 0.9 });
      else if (s.type === 'portal' && s.open) I.light(s.x, s.y, 1.5, 4.2, { color: '#c98cff' });
      else if (s.type === 'tower') I.light(s.x, s.y, 1, 2.6, { color: '#ffe08a', intensity: 0.7 });
    }
    for (i = 0; i < state.projectiles.length; i += 3) { var p = state.projectiles[i]; if (p.team === 'hero') I.light(p.x, p.y, p.z, 1.1, { color: '#ffb340', intensity: 0.6, flicker: 0 }); }
  }

  // ---------------------------------------------------------------- heroes
  var shoulderCache = {};
  function shoulder(id) {
    var en = iso().art.get(id); if (!en) return [16, -34];
    var k = id + ':' + en.priority;
    if (!shoulderCache[k]) {
      var s = en.shoulder, f = en.drawHeight / en.cell[1];
      shoulderCache[k] = s ? [(s[0] - en.anchor[0]) * f, (s[1] - en.anchor[1]) * f] : [16, -34];
    }
    return shoulderCache[k];
  }
  function drawHero(state, h, dt) {
    var I = iso(), d = SQ.heroes.get(h.type) || {}, id = d.sprite || ('hero.' + h.type), bid = d.blaster || ('blaster.' + h.type);
    var anim = h.anim === 'roll' ? 'run' : h.anim;
    var t = R.anim(h.id, anim, dt), c = C(h.id);
    var face = h.face < 0 ? -1 : 1;
    var o = { anim: anim, t: t, flip: face < 0, move: h.speedNow > 0.3 ? 1 : 0, seed: h.idx * 3, xray: true };
    if (h.anim === 'roll') { o.sx = 1.12; o.sy = 0.84; o.rot = 0.35; }
    if (h.hurtT > 0 && !h.dizzy && Math.floor(I.time * 14) % 2) o.alpha = 0.45;
    if (h.hidden) { o.alpha = 0.55; o.depthBias = -1.6; }
    if (h.status.zoom > 0) {
      if (!c.trailT || I.time - c.trailT > 0.05) { c.trailT = I.time; c.trail.unshift({ x: h.x, y: h.y, f: o.flip }); if (c.trail.length > 6) c.trail.length = 6; }
      for (var q = 1; q < c.trail.length; q += 2) sub(id, c.trail[q].x, c.trail[q].y, h.z, { anim: anim, t: t, flip: c.trail[q].f, alpha: 0.28 - q * 0.035, tint: '#5ad1ff', tintAmt: 0.6, shadow: false });
    } else c.trail.length = 0;
    I.ringUnder(h.x, h.y, { color: h.color, r: 0.42 });
    var skip = R.drawHero && R.drawHero(state, h, R, o) === true;
    if (!skip) sub(id, h.x, h.y, h.z, o);
    // blaster: rotates round the shoulder toward the aim; behind the body when aiming up the screen; kicks back
    if (!h.dizzy && h.anim !== 'cheer' && !skip) {
      var sh = shoulder(id), a = h.aimScreen, ca = Math.cos(a), sa = Math.sin(a), left = ca < 0;
      var kick = h.kick * 7, lvl = h.level || 1;
      var bo = { rot: a, flipY: left, ox: sh[0] * face - ca * kick, oy: sh[1] - sa * kick + (h.anim === 'roll' ? 10 : 0),
        depthBias: sa < -0.85 ? -0.004 : 0.004, shadow: false, xray: false, scale: 1 + 0.12 * (lvl - 1),
        glow: lvl >= 3 ? '#ff9f1a' : lvl === 2 ? '#ffe066' : null, alpha: o.alpha };
      if (h.hidden) bo.depthBias = -1.6;
      sub(bid, h.x, h.y, h.z, bo);
    }
    if (h.status.shield > 0) shieldBubble(h);
    if (h.dizzy) {
      dizzyStars(h.x, h.y, R.top(id) * 0.8, '#ffd84a');
      var df = state.diff, fr = h.reviveT / (df.reviveTime || 1.5), up = state.heroes.some(function (o2) { return o2 !== h && !o2.dizzy; });
      var self = df.selfRevive > 0 ? h.dizzyT / df.selfRevive : (!up ? h.dizzyT / (df.soloRevive || 4) : 0);
      I.ring(h.x, h.y, h.z, Math.max(fr, self), { oy: R.top(id) + 14, r: 14, color: fr > self ? '#ff5a7a' : '#ffd84a', icon: '+' });
    }
    if (state.heroes.length > 1 && !h.ai && state.config.players > 1) {
      I.addOverlay(h.x, h.y, h.z, function (cx, p) {
        var k = Math.max(0.8, Math.min(1.15, p.k)), y = p.y - (R.top(id) + 10) * k;
        cx.fillStyle = h.color; cx.strokeStyle = '#3b2414'; cx.lineWidth = 2.5;
        cx.beginPath(); cx.moveTo(p.x - 8 * k, y - 9 * k); cx.lineTo(p.x + 8 * k, y - 9 * k); cx.lineTo(p.x, y); cx.closePath(); cx.fill(); cx.stroke();
      });
    }
  }
  // a camp or portal under an assault 'hold' wears a soap-bubble dome until its defenders are splatted
  function shieldDome(s) {
    var I = iso(), id = s.sprite || (s.type === 'portal' ? 'building.portal' : 'prop.' + s.type), top = Math.max(60, R.top(id));
    I.add(s.x, s.y, 0, function (cx, p) {
      var k = p.k, rx = Math.max(56, top * 0.62) * k, ry = (top * 0.62 + 12) * k, y = p.y - ry * 0.82, w = 0.5 + 0.5 * Math.sin(p.t * 3);
      var g = cx.createRadialGradient(p.x - rx * 0.35, y - ry * 0.4, rx * 0.08, p.x, y, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(0.55, 'rgba(170,225,255,0.12)'); g.addColorStop(1, 'rgba(140,200,255,' + (0.3 + 0.12 * w) + ')');
      cx.fillStyle = g; cx.beginPath(); cx.ellipse(p.x, y, rx, ry, 0, 0, TAU); cx.fill();
      cx.lineWidth = 3 * k; cx.strokeStyle = 'rgba(127,214,255,' + (0.75 + 0.2 * w) + ')'; cx.stroke();
      cx.lineWidth = 4 * k; cx.strokeStyle = 'rgba(255,255,255,0.7)'; cx.beginPath(); cx.ellipse(p.x, y, rx * 0.78, ry * 0.78, 0, Math.PI * 1.08, Math.PI * 1.38); cx.stroke();
    }, { depthBias: 0.05 });
  }
  function shieldBubble(h) {
    var I = iso(), left = h.status.shield;
    if (left < 2 && Math.floor(I.time * 8) % 2) return;
    I.add(h.x, h.y, h.z, function (cx, p) {
      var k = p.k, r = 50 * k, y = p.y - 44 * k;
      var g = cx.createRadialGradient(p.x - r * 0.3, y - r * 0.35, r * 0.1, p.x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(160,230,255,0.16)'); g.addColorStop(1, 'rgba(120,200,255,0.42)');
      cx.fillStyle = g; cx.beginPath(); cx.ellipse(p.x, y, r * 0.86, r, 0, 0, TAU); cx.fill();
      cx.lineWidth = 2.5 * k; cx.strokeStyle = 'rgba(127,214,255,0.9)'; cx.stroke();
    }, { depthBias: 0.02 });
  }
  function dizzyStars(x, y, oy, col) {
    iso().add(x, y, 0, function (cx, p) {
      var k = p.k;
      for (var q = 0; q < 3; q++) {
        var a = p.t * 4 + q * TAU / 3, sx = p.x + Math.cos(a) * 22 * k, sy = p.y - oy * k + Math.sin(a) * 7 * k;
        cx.fillStyle = col; cx.strokeStyle = '#8a5a12'; cx.lineWidth = 1.5;
        cx.beginPath();
        for (var s = 0; s < 10; s++) { var aa = s / 10 * TAU - Math.PI / 2, rr = (s % 2 ? 3 : 7) * k; cx.lineTo(sx + Math.cos(aa) * rr, sy + Math.sin(aa) * rr); }
        cx.closePath(); cx.fill(); cx.stroke();
      }
    }, { depthBias: 0.03 });
  }
  R.dizzyStars = dizzyStars;

  // ---------------------------------------------------------------- invaders
  function drawEnemy(state, e, dt) {
    if (e.dead) return;
    var I = iso(), d = SQ.enemies.get(e.type) || {}, id = d.sprite || ('enemy.' + e.type);
    var anim = e.dizzy ? 'dizzy' : (e.mode === 'windup' ? (e.anim === 'charge' ? 'windup' : 'attack') : (e.carry > 0 && e.anim === 'run' ? 'carry' : e.anim || 'run'));
    var t = R.anim(e.id, anim, dt);
    var x = e.x, y = e.y, z = e.z || 0;
    var spd = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    // hit flash: a short white blink per hit, at most every 0.3 s, so an invader under a stream of oranges
    // (the King above all) keeps its colours instead of turning into a white ghost
    var ce = C(e.id), fl = 0;
    if (e.hitT > (ce.hitT || 0) + 0.001 && !(I.time - (ce.flashAt || -9) < 0.3)) ce.flashAt = I.time;
    ce.hitT = e.hitT;
    var fs = I.time - (ce.flashAt || -9);
    if (fs < 0.1) fl = (1 - fs / 0.1) * (e.boss ? 0.45 : 0.7);
    var o = { anim: anim, t: t, flip: e.face < 0, move: spd > 0.2 ? 1 : 0.2, seed: e.id, flash: fl };
    if (e.spawnT > 0) {
      if (e.from && e.from.indexOf('edge') < 0 && e.spawnT <= 0.5) { var g = 1 - e.spawnT / 0.5; o.scale = 0.3 + 0.7 * g; o.alpha = 0.4 + 0.6 * g; }
      else o.alpha = Math.max(0.2, 1 - e.spawnT);
    }
    if (e.mode === 'windup' && !e.dizzy) { o.tint = '#ff3b2f'; o.tintAmt = 0.25 + 0.2 * Math.sin(I.time * 30); }
    if (e.slowT > 0 && !e.dizzy) { o.tint = '#7fd6ff'; o.tintAmt = 0.35; }
    if (e.sucked) {
      var p = m.clamp(1 - e.modeT / 0.45, 0, 1), ex = e.exitTo, ee = p * p;
      if (ex && m.dist(x, y, ex.x, ex.y) < 12) { x = x + (ex.x - x) * ee; y = y + (ex.y - y) * ee; z = Math.sin(p * Math.PI) * 1.6; }
      else z = p * 2.5;
      o.scale = (o.scale || 1) * (1 - 0.85 * p); o.rot = p * 14; o.shadow = false;
    } else if (e.dizzy) { o.rot = Math.sin(I.time * 9 + e.id) * 0.12; }
    var all = R.drawEnemy['*'], hook = R.drawEnemy[e.type];
    if (all && all(state, e, R, o) === true) return;   // Look lane: styling for every invader
    if (hook && hook(state, e, R, o) === true) return;  // Invaders lane: per type
    sub(id, x, y, z, o);
    var top = R.top(id) * (o.scale || 1);
    if (e.dizzy && !e.sucked) dizzyStars(x, y, top * 0.85, '#fff3a8');
    if (e.sucked) return;
    if (e.mode === 'windup' && !e.dizzy) I.bubble('!', x, y, z, { oy: top, color: '#e8553e', size: 20 });
    else if (e.lost && !e.dizzy) I.bubble('?', x, y, z, { oy: top, size: 18 });
    if (e.carry > 0 && !e.dizzy) sub('item.sheet', x, y, z + 0.1, { anim: (SQ.pickups.get('snack') || {}).frame || 'star', oy: -top * 0.55, scale: 0.8, shadow: false, depthBias: 0.01, glow: '#ffd84a' });
    if (!e.dizzy && !e.boss && e.maxHp >= 3 && e.hp < e.maxHp) I.bar(x, y, z, e.hp / e.maxHp, { oy: top + 6, w: 38, h: 6 });
  }

  // ---------------------------------------------------------------- projectiles
  var FRAMES = { orange: 1, tangerine: 1, melon: 1, lemon: 1, star: 1, acorn: 1, heart: 1, bomb: 1, weaponCrate: 1, power: 1, shield: 1, zoom: 1, magnet: 1 };
  function drawProjectile(state, p) {
    if (p.dead) return;
    var I = iso();
    var frame = FRAMES[p.sprite] ? p.sprite : (p.team === 'enemy' ? 'acorn' : 'orange');
    var sc = (p.big ? 1.15 : 0.6) * (p.scale || 1);
    if (frame === 'melon' && !p.big) sc *= 1.2;
    var wob = Math.sin(p.spin * 1.7) * 0.08;
    var o = { anim: p.art ? (p.anim || 'idle') : frame, scale: p.art ? (p.scale || 1) : sc, sx: 1 + wob, sy: 1 - wob, shadow: Math.max(0.1, 0.2 * sc), glow: p.level >= 3 ? '#fff3a8' : null };
    if (p.art) o.rot = p.spin;
    var hook = R.drawProjectile[p.behave] || R.drawProjectile[p.sprite];
    if (!(hook && hook(state, p, R, o) === true)) sub(p.art || 'item.sheet', p.x, p.y, p.z, o);
    if (p.mode === 'lob' && (p.mark || p.big)) {
      var col = p.team === 'enemy' ? '#ff7a3c' : '#ffd84a';
      I.groundCircle(p.tx, p.ty, Math.max(0.45, p.splash || 0.5), { color: col, progress: m.clamp(p.age / (p.flight || 1), 0, 1), dash: p.team !== 'enemy', alpha: p.team === 'enemy' ? 0.9 : 0.6 });
    }
  }

  // ---------------------------------------------------------------- pickups
  function drawPickup(state, p) {
    if (p.dead) return;
    var I = iso(), d = SQ.pickups.get(p.type) || {};
    var frame = d.frame || (d.kind === 'weapon' ? 'weaponCrate' : p.type);
    if (!FRAMES[frame]) frame = 'star';
    var bob = p.attract >= 0 || p.z > 0.05 ? 0 : 0.12 + 0.08 * Math.sin(I.time * 3.2 + p.id);
    var o = { anim: frame, scale: frame === 'weaponCrate' ? 1.15 : frame === 'orange' ? 0.8 : 0.95, shadow: 0.2, glow: GLOW[frame] || GLOW[p.type] || null };
    if (p.life != null && p.life - p.age < 3 && Math.floor(I.time * 8) % 2) o.alpha = 0.35;
    var hook = R.drawPickup[p.type];
    if (hook && hook(state, p, R, o) === true) return;
    sub('item.sheet', p.x, p.y, p.z + bob, o);
  }

  // ---------------------------------------------------------------- friends
  function drawFriend(state, f, dt) {
    var d = SQ.friends.get(f.type) || {}, id = d.sprite || ('friend.' + f.type);
    var anim = f.anim || 'idle', t = R.anim(f.id, anim, dt);
    var hop = f.hop > 0 ? Math.sin(f.hop * Math.PI) * 0.6 : 0;
    var o = { anim: anim, t: t, flip: f.face < 0, move: anim === 'run' ? 1 : 0, seed: f.id, xray: true };
    var hook = R.drawFriend[f.type];
    if (hook && hook(state, f, R, o) === true) return;
    sub(id, f.x, f.y, (f.z || 0) + hop, o);
  }

  // ---------------------------------------------------------------- structures
  function drawStructure(state, s, dt) {
    if (s.dead && s.type !== 'portal') return;
    var I = iso();
    if (!I.onScreen(s.x, s.y, 0, 260)) return;
    var hook = R.drawStructure[s.type];
    if (hook && hook(state, s, R) === true) return;
    var shake = s.hitT > 0 ? Math.sin(I.time * 70) * 3 * s.hitT / 0.12 : 0;
    switch (s.type) {
      case 'palace': {
        sub(s.sprite || 'building.palace', s.x, s.y, 0, { ox: shake });
        var sn = state.snacks;
        if (sn.max > 0) {
          var top = R.top(s.sprite || 'building.palace');
          I.bar(s.x, s.y, 0, sn.stock / sn.max, { oy: top + 4, w: Math.min(120, 12 * sn.max), h: 9, segs: sn.max, color: '#ffd84a' });
          sub('item.sheet', s.x, s.y, 0, { anim: 'star', layer: 'overlay', oy: -top - 2, ox: -Math.min(120, 12 * sn.max) / 2 - 16, scale: 0.6 });
        }
        return;
      }
      case 'portal': return drawPortal(state, s);
      case 'pad': return drawPad(state, s);
      case 'tower': {
        var c = C(s.id), age = (frameNo - c.born) / 60, pop = age < 0.6 ? 1 + Math.sin(age * 16) * 0.35 * (1 - age / 0.6) : 1;
        var aimS = s.aim != null ? m.screenAngle(s.aim) : 0;
        sub(s.sprite || ('tower.' + s.tower), s.x, s.y, 0, { anim: 'idle', sx: 1 + (s.kick || 0) * 0.06, sy: pop * (1 - (s.kick || 0) * 0.07), flip: Math.cos(aimS) < 0,
          glow: s.level >= 2 ? '#ffd84a' : null, move: 0 });
        return;
      }
      case 'hideout': {
        var occ = s.occupants > 0 && s.den === 'shelter';
        sub(s.sprite || 'prop.hideout', s.x, s.y, 0, { anim: s.den === 'bare' ? 'bare' : 'idle', sx: occ ? 1 + Math.sin(I.time * 18) * 0.02 : 1, sy: occ ? 1 - Math.sin(I.time * 18) * 0.02 : 1 });
        var H = SQ.tune.hideout, tp = R.top(s.sprite || 'prop.hideout');
        if (s.den === 'shelter') I.ring(s.x, s.y, 0, s.left / H.shelter, { oy: tp + 6, r: 13, color: '#7ee36b' });
        else if (s.den === 'bare') I.ring(s.x, s.y, 0, 1 - s.regrowT / H.regrow, { oy: tp * 0.6, r: 11, color: '#c9a443', back: 'rgba(255,255,255,0.5)' });
        else I.groundCircle(s.x, s.y, H.radius, { color: '#7ee36b', alpha: 0.45, fill: 0.06, width: 2, dash: true });
        return;
      }
      case 'cage': {
        if (!s.open) sub('friend.' + s.friend, s.x, s.y, 0, { anim: 'idle', depthBias: -0.05, scale: 0.85, seed: s.id });
        sub(s.sprite || 'prop.cage', s.x, s.y, 0, { anim: s.open ? 'open' : 'idle', ox: shake });
        if (!s.open && s.progress > 0) I.ring(s.x, s.y, 0, s.progress, { oy: R.top(s.sprite || 'prop.cage') + 8, r: 13, color: '#ff8fb8', icon: '' });
        if (!s.open && !s.progress) I.bubble('Help!', s.x, s.y, 0, { oy: R.top(s.sprite || 'prop.cage') + 2, size: 14 });
        return;
      }
      default: {
        if (!s.sprite) return;
        sub(s.sprite, s.x, s.y, 0, { ox: shake, anim: s.anim || 'idle', flip: !!s.flip, alpha: s.dead ? 0.5 : 1 });
        if (s.maxHp > 0 && s.hp > 0 && s.team !== 'hero' && s.hp < s.maxHp) I.bar(s.x, s.y, 0, s.hp / s.maxHp, { oy: R.top(s.sprite) + 4, w: 40, h: 6 });
      }
    }
  }
  function drawPortal(state, s) {
    var I = iso(), id = s.sprite || 'building.portal', en = I.art.get(id);
    var hole = (en && en.hole) || null, f = en ? en.drawHeight / en.cell[1] : 1;
    var hy = hole ? (en.anchor[1] - hole[1]) * f : 87, rx = hole ? hole[2] * f : 36, ry = hole ? hole[3] * f : 54;
    if (s.open) {
      I.add(s.x, s.y, 0, function (c, p) {
        var k = p.k, cx = p.x, cy = p.y - hy * k, RX = rx * k, RY = ry * k;
        c.save(); c.beginPath(); c.ellipse(cx, cy, RX, RY, 0, 0, TAU); c.clip();
        var cols = ['#ff5a7a', '#ff9f1a', '#ffd84a', '#7ee36b', '#5ad1ff', '#b98cff'];
        for (var q = 0; q < 12; q++) {
          var a0 = p.t * 2.2 + q * Math.PI / 6;
          c.fillStyle = cols[q % 6]; c.beginPath(); c.moveTo(cx, cy);
          for (var st = 0; st <= 10; st++) { var a = a0 + st * 0.06, r = st / 10 * 70 * k; c.lineTo(cx + Math.cos(a + st * 0.25) * r, cy + Math.sin(a + st * 0.25) * r * 1.4); }
          c.arc(cx, cy, 80 * k, a0 + 0.85, a0 + 0.6, true); c.closePath(); c.fill();
        }
        var g = c.createRadialGradient(cx, cy, 0, cx, cy, RY); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(80,0,120,0.35)');
        c.fillStyle = g; c.fillRect(cx - RX, cy - RY, RX * 2, RY * 2); c.restore();
      }, { depthBias: -0.01 });
    }
    var shake = s.hitT > 0 ? Math.sin(I.time * 70) * 3 : 0;
    sub(id, s.x, s.y, 0, { ox: shake, alpha: s.open ? 1 : 0.6, tint: s.open ? null : '#8a8a8a', tintAmt: s.open ? 0 : 0.5 });
    if (s.open && s.closable && s.maxHp > 0) I.bar(s.x, s.y, 0, s.hp / s.maxHp, { oy: R.top(id) + 6, w: 76, h: 9, color: '#b98cff' });
  }
  function drawPad(state, s) {
    var I = iso(), td = SQ.towers.get(s.tower) || {}, built = !!s.built;
    var cost = !built ? (s.cost == null ? (td.cost || 10) : s.cost) : (s.level < (td.maxLevel || 2) ? (s.upCost == null ? (td.upCost || 15) : s.upCost) : 0);
    var near = state.heroes.some(function (h) { return !h.dizzy && m.dist(h.x, h.y, s.x, s.y) < 2.6; });
    var can = state.oranges >= cost;
    if (!built) {
      I.addGround(s.x, s.y, function (c, p) {
        var k = p.k, rx = (s.r || 1) * 40 * Math.SQRT2 * k * 0.8, ry = rx / 2, pul = 0.75 + 0.25 * Math.sin(p.t * 4);
        c.globalAlpha = 0.9;
        c.fillStyle = 'rgba(255,240,180,' + (0.28 * pul) + ')'; c.strokeStyle = can ? '#ffd84a' : '#f3e6cf'; c.lineWidth = 3 * k;
        c.beginPath(); c.moveTo(p.x, p.y - ry); c.lineTo(p.x + rx, p.y); c.lineTo(p.x, p.y + ry); c.lineTo(p.x - rx, p.y); c.closePath(); c.fill(); c.stroke();
        if (s.progress > 0) { c.fillStyle = 'rgba(255,216,74,0.55)'; var f = s.progress; c.beginPath(); c.moveTo(p.x, p.y - ry * f); c.lineTo(p.x + rx * f, p.y); c.lineTo(p.x, p.y + ry * f); c.lineTo(p.x - rx * f, p.y); c.closePath(); c.fill(); }
      });
      sub('tower.' + s.tower, s.x, s.y, 0, { anim: 'idle', alpha: 0.5, scale: 0.6, shadow: false, tint: '#ffffff', tintAmt: 0.35 });
    }
    if (cost > 0 && (!built || near)) priceTag(s.x, s.y, built ? 120 : 76, cost, can, built);
    if (built && s.progress > 0) I.ring(s.x, s.y, 0, s.progress, { oy: 130, r: 13, color: '#ffd84a', icon: '' });
  }
  function priceTag(x, y, oy, cost, can, up) {
    iso().addOverlay(x, y, 0, function (c, p) {
      var k = Math.max(0.8, Math.min(1.15, p.k)), cy = p.y - oy * k, txt = (up ? '+ ' : '') + cost;
      c.font = '900 ' + (17 * k).toFixed(1) + 'px ' + iso().font;
      var w = c.measureText(txt).width + 34 * k, h = 26 * k;
      c.fillStyle = can ? '#fff6d8' : '#f2dccb'; c.strokeStyle = '#3b2414'; c.lineWidth = 3;
      iso().roundRect(c, p.x - w / 2, cy - h / 2, w, h, h / 2); c.fill(); c.stroke();
      R.icon(c, 'item.sheet', 'orange', p.x - w / 2 + 14 * k, cy, 20 * k);
      c.fillStyle = can ? '#3b2414' : '#b0472e'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, p.x + 8 * k, cy + 1);
    });
  }

  // ---------------------------------------------------------------- screen-space helpers
  var RECT = [0, 0, 0, 0];
  function frameOf(en, name) {
    var f = 0;
    if (typeof name === 'number') f = name;
    else if (name && en.anims[name]) f = en.anims[name].frames[0];
    else if (name && en.names && en.names[name] != null) f = en.names[name];
    if (en.rects) { var r = en.rects[f] || en.rects[0]; RECT[0] = r[0]; RECT[1] = r[1]; RECT[2] = r[2]; RECT[3] = r[3]; return RECT; }
    var off = en.offset || [0, 0], cw = en.cell[0], chh = en.cell[1];
    var cols = en.cols || Math.max(1, Math.floor((en.iw - off[0]) / cw + 0.01));
    RECT[0] = off[0] + (f % cols) * cw; RECT[1] = off[1] + Math.floor(f / cols) * chh; RECT[2] = cw; RECT[3] = chh;
    return RECT;
  }
  R.icon = function (ctx, id, name, cx, cy, size, alpha) {
    var en = iso().art.get(id);
    if (!en || en.status !== 'ok') { ctx.fillStyle = '#ff9f1a'; ctx.beginPath(); ctx.arc(cx, cy, size * 0.35, 0, TAU); ctx.fill(); return false; }
    var r = frameOf(en, name), s = size / Math.max(r[2], r[3]);
    var ga = ctx.globalAlpha; if (alpha != null) ctx.globalAlpha = ga * alpha;
    ctx.drawImage(en.img, r[0], r[1], r[2], r[3], cx - r[2] * s / 2, cy - r[3] * s / 2, r[2] * s, r[3] * s);
    ctx.globalAlpha = ga;
    return true;
  };
  R.art = function (ctx, id, name, x, y, height, o) {
    o = o || {};
    var en = iso().art.get(id);
    if (!en || en.status !== 'ok') return false;
    var r = frameOf(en, name || 'idle'), s = height / en.cell[1]; // height = how tall one whole cell is drawn
    ctx.save(); ctx.translate(x, y); if (o.flip) ctx.scale(-1, 1);
    if (o.alpha != null) ctx.globalAlpha *= o.alpha;
    ctx.drawImage(en.img, r[0], r[1], r[2], r[3], -en.anchor[0] * s, -en.anchor[1] * s, r[2] * s, r[3] * s);
    ctx.restore();
    return true;
  };
  R.edgeArrow = function (ctx, x, y, z, o) {
    o = o || {};
    var I = iso(), ep = I.edgePoint(x, y, z || 0, o.margin || 46);
    if (ep.inside) return false;
    var col = o.color || '#ffd84a', a = ep.angle, pul = 1 + 0.08 * Math.sin(I.time * 6);
    ctx.save(); ctx.translate(ep.x, ep.y); ctx.scale(pul, pul);
    ctx.rotate(a);
    ctx.fillStyle = col; ctx.strokeStyle = '#3b2414'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(34, 0); ctx.lineTo(18, -11); ctx.lineTo(18, 11); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.rotate(-a);
    ctx.fillStyle = '#fff8e6'; ctx.beginPath(); ctx.arc(0, 0, 19, 0, TAU); ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = col; ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = '#3b2414'; ctx.beginPath(); ctx.arc(0, 0, 21, 0, TAU); ctx.stroke();
    if (o.frame) R.icon(ctx, o.art || 'item.sheet', o.frame, 0, 0, 28);
    else if (o.icon) { ctx.fillStyle = '#3b2414'; ctx.font = '900 18px ' + I.font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(o.icon, 0, 1); }
    if (o.label) { ctx.font = '900 13px ' + I.font; ctx.lineWidth = 4; ctx.strokeStyle = '#3b2414'; ctx.textAlign = 'center'; ctx.strokeText(o.label, 0, 30); ctx.fillStyle = '#fff'; ctx.fillText(o.label, 0, 30); }
    ctx.restore();
    return true;
  };
  // objective and partner arrows (raid-party arrows are the UI lane's, in ui.js)
  function drawArrows(ctx, state) {
    if (R.cam === 'map' || !state.mission || state.result) return;
    var I = iso(), M = state.mission, i, s;
    for (i = 0; i < state.structures.length; i++) {
      s = state.structures[i];
      if (s.type === 'portal' && s.open && s.closable && M.type !== 'defence') R.edgeArrow(ctx, s.x, s.y, 1, { color: '#b98cff', icon: '!' });
      else if (s.type === 'cage' && !s.open) R.edgeArrow(ctx, s.x, s.y, 0.5, { color: '#ff8fb8', frame: 'heart' });
      else if (s.type === 'palace' && state.snacks.max > 0 && (state.snacks.stock < state.snacks.max || M.waveState === 'active')) R.edgeArrow(ctx, s.x, s.y, 1, { color: '#ffd84a', frame: 'star' });
    }
    for (i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      if (!I.onScreen(h.x, h.y, 0.8, -10)) R.edgeArrow(ctx, h.x, h.y, 0.8, { color: h.color, icon: h.dizzy ? '+' : String(i + 1) });
    }
  }
})();
