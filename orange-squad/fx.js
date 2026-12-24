/* ORANGE SQUAD — fx.js (LOOK LANE owns this file; with terrain.js). Loaded after iso.js and terrain.js, before render.js.
   Every hit, splat, pop and sparkle. Presentation only: it reads the live sim state and never changes it.

   SQ.fx is the core registry (core.js). One entry per effect kind:
     SQ.fx.register(kind, { on: 'eventName' | ['eventA', 'eventB'] (sim events, see core.js EVENTS),
                            run: function (ev, state, iso) { ... } })
       ev is the sim event {type, ...payload}; payload entities are live objects (read them, never change them).
   Who calls it: game.js feeds every sim event of the LIVE game (never warp steps or Node sims) to SQ.fx.handle(ev, state).
   SQ.fx.play(kind, ev, state)   run one kind by hand
   SQ.fx.juice(sprite)           juice colours for a projectile/item frame name ('orange','melon','lemon',...)
   SQ.fx.heightOf(ent)           rough logical px height of an entity (for bubbles and stars)
   Extra helpers (presentation only, all pooled and capped):
     SQ.fx.chunk(artId, anim, x, y, z, opts)   an illustrated sprite flung through the air (orange halves, melon rind, hearts,
                                                power-up icons, the King's crown); opts {vx,vy,vz,g,life,scale,spin,tint,tintAmt,
                                                fade,bounce,floatUp,rot}
     SQ.fx.anim(o)                             a short code-drawn effect {x,y,z,life,layer:'ground'|'object'|'overlay',
                                                depthBias, draw(ctx, p, f 0..1, a)} (rings, flashes, rays, chevrons, notes)
     SQ.fx.later(seconds, fn)                  run fn after a delay (render time; pauses with the game)
     SQ.fx.gate(key, seconds) -> bool          rate limiter for words and bubbles
   Per-frame juice (SQ.hooks 'renderWorld'): running dust and water splashes, roll trails, charge streaks, portal suction
   sparkles, power-up auras and glows, chill-tower frost, telegraph chevrons and countdown rings, shockwave dust, screen-edge
   warning glows for incoming raid parties (state.raids), fireflies at night, falling leaves in orange groves.
   Render hooks (chained, so another lane's hook keeps working): drawHero (a silhouette in the player's colour when a hero
   stands behind a tree, a building or inside a den, instead of a ghostly see-through copy), drawEnemy['*'] (squash on hit,
   stretch when sucked home), drawPickup power/shield/zoom/magnet/weaponCrate/heart (turning light rays and a ground glow),
   drawStructure.hideout (a leafy ground patch; drifting leaves while it shelters).
   Procedural sticker art: 'deco.crown' (the King's crown that flies off when he is beaten; it lands where his dizzy frame's
   own fallen crown lies and fades into it).
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var FX = SQ.fx;
  var TAU = Math.PI * 2;
  var idx = null;
  var baseRegister = Object.getPrototypeOf(FX).register, baseExtend = Object.getPrototypeOf(FX).extend;
  FX.register = function (id, d) { idx = null; return baseRegister.call(this, id, d); };
  FX.extend = function (id, d) { idx = null; return baseExtend.call(this, id, d); };
  function index() {
    if (idx) return idx;
    idx = {};
    FX.all().forEach(function (d) {
      var on = d.on == null ? [] : Array.isArray(d.on) ? d.on : [d.on];
      on.forEach(function (n) { (idx[n] = idx[n] || []).push(d); });
    });
    return idx;
  }
  var warned = {};
  FX.handle = function (ev, state) {
    var iso = SQ.iso, list = index()[ev.type];
    if (!list || !iso) return;
    for (var i = 0; i < list.length; i++) {
      try { list[i].run(ev, state, iso); } catch (e) { if (!warned[list[i].id] && typeof console !== 'undefined') { warned[list[i].id] = 1; console.warn('[fx] ' + list[i].id + ' failed', e); } }
    }
  };
  FX.play = function (kind, ev, state) { var d = FX.get(kind); if (d && SQ.iso) d.run(ev || {}, state, SQ.iso); };

  // ------------------------------------------------------------------ colours
  var JUICE = {
    orange: ['#ff9f1a', '#ffb53d', '#ffd36b'], tangerine: ['#ff7a1a', '#ff9a3d', '#ffc06b'],
    melon: ['#ff4f6e', '#ff7f97', '#ff3355'], lemon: ['#ffe14a', '#fff07a', '#fffbd0'],
    acorn: ['#a86a3a', '#c98d54', '#7a4a26'], star: ['#ffd84a', '#fff3a8'], water: ['#bdf0ff', '#ffffff', '#7fd6ff'],
    wood: ['#c98d54', '#9a6437', '#e2ab6e'], leaf: ['#6fbf4a', '#9bd65b', '#4f9a3e'], gold: ['#ffd84a', '#fff3a8', '#ffb000'],
    rainbow: ['#ff5a7a', '#ff9f1a', '#ffd84a', '#7ee36b', '#5ad1ff', '#b98cff'], seed: ['#2b1a10', '#3b2414'],
    canvas: ['#ffd23f', '#e8b030', '#d9392e'], frost: ['#dff6ff', '#a8e6ff', '#ffffff']
  };
  FX.JUICE = JUICE;
  var BY_WEAPON = { orange: 'orange', triple: 'orange', rapid: 'tangerine', lobber: 'melon', melonbomb: 'melon', bouncer: 'lemon',
    mortar: 'melon', snacker: 'orange', acorn: 'acorn', cannon: 'acorn' };
  function fruitOf(sprite, weapon) {
    if (sprite && JUICE[sprite] && sprite !== 'star') return sprite;
    if (weapon && BY_WEAPON[weapon]) return BY_WEAPON[weapon];
    if (weapon && /melon|mortar|lob/.test(weapon)) return 'melon';
    return 'orange';
  }
  FX.fruitOf = fruitOf;
  FX.juice = function (sprite) { return JUICE[sprite] || JUICE.orange; };
  function heightOf(ent) {
    if (!ent) return 90;
    return ent.kind === 'hero' ? 100 : ent.kind === 'enemy' ? (ent.boss ? 200 : 84) : ent.kind === 'friend' ? 70 : 120;
  }
  FX.heightOf = heightOf;
  var POWER_COL = { power: '#ffb000', shield: '#7fd6ff', zoom: '#5ad1ff', magnet: '#ff6a6a', weaponCrate: '#ffe066', heart: '#ff7a9a', snack: '#ffd84a', bomb: '#ff7f97' };
  var WEAPON_ICON = { orange: 'orange', triple: 'orange', rapid: 'tangerine', lobber: 'melon', bouncer: 'lemon', melonbomb: 'bomb' };

  // ------------------------------------------------------------------ small engines: clock, gates, timers, chunks, anims
  function now() { return SQ.iso ? SQ.iso.time : 0; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  var gates = {};
  FX.gate = function (key, sec) { var t = now(); if (gates[key] != null && t - gates[key] < sec && t >= gates[key]) return false; gates[key] = t; return true; };
  var timers = [];
  FX.later = function (delay, fn) { if (timers.length < 120) timers.push({ t: delay, fn: fn }); };

  var chunks = [], CHUNK_MAX = 90;
  FX.chunks = chunks;
  FX.chunk = function (id, anim, x, y, z, o) {
    o = o || {};
    var c = null;
    for (var q = 0; q < chunks.length; q++) if (!chunks[q].alive) { c = chunks[q]; break; }
    if (!c) { if (chunks.length >= CHUNK_MAX) c = chunks[Math.floor(Math.random() * chunks.length)]; else { c = { so: {} }; chunks.push(c); } }
    var ang = o.dir != null ? o.dir + rnd(-0.5, 0.5) * (o.spread != null ? o.spread : 1) : Math.random() * TAU, sp = o.speed != null ? o.speed * rnd(0.6, 1.2) : rnd(0.8, 2.2);
    c.alive = true; c.id = id; c.anim = anim; c.x = x; c.y = y; c.z = z || 0;
    c.vx = o.vx != null ? o.vx : Math.cos(ang) * sp; c.vy = o.vy != null ? o.vy : Math.sin(ang) * sp; c.vz = o.vz != null ? o.vz : rnd(2.5, 4.5);
    c.g = o.g != null ? o.g : 11; c.life = o.life || 0.9; c.age = 0; c.scale = o.scale || 0.4; c.rot = o.rot != null ? o.rot : rnd(-0.5, 0.5);
    c.vr = o.spin != null ? o.spin * rnd(0.6, 1.3) * (Math.random() < 0.5 ? -1 : 1) : rnd(-8, 8); c.bounce = o.bounce != null ? o.bounce : 0.35;
    c.fade = o.fade != null ? o.fade : 0.3; c.tint = o.tint || null; c.tintAmt = o.tintAmt || 0; c.grow = o.grow || 0; c.pop = o.pop !== false;
    c.drag = o.drag != null ? o.drag : 0.4; c.onEnd = o.onEnd || null; c.glow = o.glow || null; c.layer = o.layer || 'object';
    return c;
  };
  function updateChunks(dt) {
    var I = SQ.iso;
    for (var q = 0; q < chunks.length; q++) {
      var c = chunks[q]; if (!c.alive) continue;
      c.age += dt;
      if (c.age >= c.life) { c.alive = false; if (c.onEnd) { var f = c.onEnd; c.onEnd = null; try { f(c); } catch (e) { /* presentation only */ } } continue; }
      var dr = Math.max(0, 1 - c.drag * dt);
      c.vx *= dr; c.vy *= dr; c.vz -= c.g * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.rot += c.vr * dt;
      if (c.z < 0) { c.z = 0; if (c.vz < -1.5 && c.bounce > 0) { c.vz = -c.vz * c.bounce; c.vx *= 0.6; c.vy *= 0.6; c.vr *= 0.5; } else { c.vz = 0; c.vx *= 0.8; c.vy *= 0.8; c.vr *= 0.8; } }
      if (!I.onScreen(c.x, c.y, c.z, 120)) continue;
      var life = c.age / c.life, so = c.so;
      var a = life > 1 - c.fade ? (1 - life) / c.fade : 1, pop = c.pop ? Math.min(1, c.age * 9) : 1;
      so.anim = c.anim; so.scale = c.scale * (0.4 + 0.6 * pop) * (1 + c.grow * life); so.rot = c.rot; so.alpha = a; so.shadow = c.layer === 'overlay' ? false : Math.max(0.06, 0.16 * c.scale);
      so.tint = c.tint; so.tintAmt = c.tintAmt; so.glow = c.glow; so.layer = c.layer; so.depthBias = 0.05;
      I.sprite(c.id, c.x, c.y, c.z, so);
    }
  }

  var anims = [], ANIM_MAX = 140;
  FX.anims = anims;
  FX.anim = function (o) {
    if (anims.length >= ANIM_MAX) anims.shift();
    o.age = 0; o.life = o.life || 0.5; o.z = o.z || 0; o.layer = o.layer || 'object';
    o.cb = function (c, p) { o.draw(c, p, Math.min(1, o.age / o.life), o); };
    anims.push(o);
    return o;
  };
  function updateAnims(dt) {
    var I = SQ.iso;
    for (var q = anims.length - 1; q >= 0; q--) {
      var a = anims[q];
      a.age += dt;
      if (a.age >= a.life || (a.until && a.until())) { anims.splice(q, 1); continue; }
      if (a.follow) { a.x = a.follow.x; a.y = a.follow.y; }
      if (a.vz) a.z += a.vz * dt;
      if (!I.onScreen(a.x, a.y, a.z, 260)) continue;
      if (a.layer === 'ground') I.addGround(a.x, a.y, a.cb);
      else if (a.layer === 'overlay') I.addOverlay(a.x, a.y, a.z, a.cb);
      else I.add(a.x, a.y, a.z, a.cb, { depthBias: a.depthBias || 0.04 });
    }
  }
  function clearAll() {
    anims.length = 0; timers.length = 0;
    for (var q = 0; q < chunks.length; q++) chunks[q].alive = false;
    flies.length = 0; nextT = {};
  }
  FX.clear = clearAll;

  // ------------------------------------------------------------------ drawing helpers (ctx in logical px, p from iso)
  function gEll(c, p, rT, k) { c.ellipse(p.x, p.y, rT * 40 * Math.SQRT2 * k, rT * 20 * Math.SQRT2 * k, 0, 0, TAU); }
  function ringAnim(x, y, o) {
    o = o || {};
    return FX.anim({ x: x, y: y, life: o.life || 0.45, layer: 'ground', r0: o.r0 || 0.2, r1: o.r1 || 1.2, color: o.color || '#ffffff', width: o.width || 6, alpha: o.alpha || 0.9,
      draw: function (c, p, f, a) {
        var e = 1 - Math.pow(1 - f, 3), r = a.r0 + (a.r1 - a.r0) * e;
        c.globalAlpha = a.alpha * (1 - f); c.lineWidth = a.width * p.k * (1 - f * 0.6); c.strokeStyle = a.color;
        c.beginPath(); gEll(c, p, r, p.k); c.stroke(); c.globalAlpha = 1;
      } });
  }
  FX.ring = ringAnim;
  function flashAnim(x, y, z, o) {
    o = o || {};
    return FX.anim({ x: x, y: y, z: z || 0.5, life: o.life || 0.18, layer: o.layer || 'overlay', r: o.r || 60, color: o.color || '#ffffff',
      draw: function (c, p, f, a) {
        var r = a.r * p.k * (0.6 + 0.6 * f), g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
        g.addColorStop(0, SQ.iso.util.rgba(a.color, 0.85 * (1 - f))); g.addColorStop(1, SQ.iso.util.rgba(a.color, 0));
        c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill();
      } });
  }
  FX.flash = flashAnim;
  function raysAnim(x, y, z, o) {
    o = o || {};
    return FX.anim({ x: x, y: y, z: z || 1, life: o.life || 0.8, layer: o.layer || 'object', depthBias: -0.02, color: o.color || '#ffd84a', r: o.r || 70, follow: o.follow || null,
      draw: function (c, p, f, a) {
        var r = a.r * p.k * Math.sin(Math.min(1, f * 2.5) * Math.PI / 2), rot = p.t * 1.6;
        c.globalAlpha = 0.55 * (1 - f * f);
        c.fillStyle = a.color;
        for (var q = 0; q < 10; q++) { var an = rot + q / 10 * TAU; c.beginPath(); c.moveTo(p.x, p.y); c.arc(p.x, p.y, r, an, an + 0.18); c.closePath(); c.fill(); }
        c.globalAlpha = 1;
      } });
  }
  FX.rays = raysAnim;
  function noteAnim(x, y, z, col) {
    var dx = rnd(-14, 14);
    return FX.anim({ x: x, y: y, z: z, vz: 0.9, life: 1.1, layer: 'overlay', col: col || '#ff8fb8', dx: dx, ph: Math.random() * TAU,
      draw: function (c, p, f, a) {
        var k = Math.max(0.8, Math.min(1.15, p.k)), sx = p.x + (a.dx + Math.sin(p.t * 5 + a.ph) * 6) * k, sy = p.y;
        c.globalAlpha = f > 0.7 ? (1 - f) / 0.3 : Math.min(1, f * 8);
        c.translate(sx, sy); c.scale(k, k); c.rotate(Math.sin(p.t * 4 + a.ph) * 0.2);
        c.lineWidth = 2.5; c.strokeStyle = '#3b2414'; c.fillStyle = a.col;
        c.beginPath(); c.ellipse(-4, 6, 5.5, 4.2, -0.4, 0, TAU); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(1, 5); c.lineTo(1, -12); c.quadraticCurveTo(8, -9, 9, -2); c.stroke();
        c.globalAlpha = 1;
      } });
  }
  function wordPop(text, x, y, z, o) {
    o = o || {};
    SQ.iso.floatText(text, x, y, z || 0, { oy: o.oy || 80, color: o.color || '#ffffff', size: o.size || 26, life: o.life || 0.9, rise: o.rise != null ? o.rise : 34, stroke: o.stroke });
  }
  FX.word = wordPop;
  function stains(x, y, col, size, dir, n, o) {
    o = o || {};
    var I = SQ.iso;
    I.decal('splat', x, y, { color: col, size: size, life: o.life || 9, fade: 3, alpha: o.alpha || 0.72 });
    for (var q = 0; q < (n || 0); q++) {
      var a = dir != null ? dir + rnd(-0.7, 0.7) : Math.random() * TAU, d = size * rnd(1.1, 2.2);
      I.decal('splat', x + Math.cos(a) * d, y + Math.sin(a) * d, { color: col, size: size * rnd(0.2, 0.38), life: (o.life || 9) * 0.8, fade: 2.5, alpha: (o.alpha || 0.72) * 0.9 });
    }
  }

  // ------------------------------------------------------------------ procedural crown (small sticker; the King's own art has no crown frame)
  SQ.artQueue = SQ.artQueue || [];
  SQ.artQueue.push({ id: 'deco.crown', cell: [110, 84], anchor: [55, 78], drawHeight: 42, priority: 0, puppet: 'static', anims: { idle: { frames: [0], fps: 1 } },
    canvas: function () {
      return SQ.iso.sticker(100, 74, function (c) {
        var b = 66;
        c.fillStyle = '#ffc61a'; c.beginPath(); c.moveTo(8, b); c.lineTo(4, 18); c.lineTo(26, 40); c.lineTo(36, 8); c.lineTo(50, 36); c.lineTo(64, 8); c.lineTo(74, 40); c.lineTo(96, 18); c.lineTo(92, b); c.closePath(); c.fill();
        c.fillStyle = '#ffe58a'; c.beginPath(); c.moveTo(12, b - 4); c.lineTo(10, 30); c.lineTo(26, 46); c.lineTo(36, 20); c.lineTo(40, 40); c.lineTo(20, 52); c.closePath(); c.fill();
        c.fillStyle = '#e09a00'; c.fillRect(8, b - 14, 84, 14);
        c.fillStyle = '#ffd84a'; c.fillRect(8, b - 14, 84, 5);
        [[24, '#e8353a'], [50, '#3a8bff'], [76, '#e8353a']].forEach(function (g) { c.fillStyle = g[1]; c.beginPath(); c.arc(g[0], b - 7, 5.5, 0, TAU); c.fill(); c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.arc(g[0] - 1.8, b - 9, 1.8, 0, TAU); c.fill(); });
        [[4, 18], [36, 8], [64, 8], [96, 18]].forEach(function (t) { c.fillStyle = '#ffe58a'; c.beginPath(); c.arc(t[0], t[1], 5, 0, TAU); c.fill(); });
      }, { outline: 4, color: '#4a2c1a' });
    } });

  // ================================================================== EVENT EFFECTS
  // speech bubbles: Splat! Hey! Yum! Oops! (sim 'say' events)
  var lastSay = {};
  FX.register('speech', { on: 'say', run: function (ev, st, iso) {
    var e = ev.ent; if (!e) return;
    lastSay[e.id] = now();
    iso.say(ev.text, e.x, e.y, e.z || 0, { follow: e, oy: heightOf(e), life: 1.3, fill: e.kind === 'enemy' ? '#fff1d6' : '#ffffff' });
  } });
  // a bubble of our own only when the sim has not just said something for that entity
  function bubble(ent, text, cd) {
    if (!ent || !SQ.iso) return;
    if (lastSay[ent.id] != null && now() - lastSay[ent.id] < 1.2 && now() >= lastSay[ent.id]) return;
    if (!FX.gate('say' + ent.id, cd || 2.5)) return;
    lastSay[ent.id] = now();
    SQ.iso.say(text, ent.x, ent.y, ent.z || 0, { follow: ent, oy: heightOf(ent), life: 1.1, fill: ent.kind === 'enemy' ? '#fff1d6' : '#ffffff' });
  }
  FX.bubble = bubble;

  // ---- shooting
  FX.register('muzzle', { on: 'shoot', run: function (ev, st, iso) {
    var s = ev.shooter; if (!s) return;
    var a = ev.angle, ca = Math.cos(a), sa = Math.sin(a), fr = fruitOf(null, ev.weapon), cols = JUICE[fr];
    if (s.kind === 'hero') {
      var mx = s.x + ca * 0.78, my = s.y + sa * 0.78, lvl = ev.level || 1;
      iso.emit('puff', mx, my, 0.85, { size: 5 + lvl, life: 0.22, speed: 0.6, dir: a, spread: 0.8, colors: ['#ffffff', '#fff3dc'] });
      if (FX.gate('mz' + s.id, ev.weapon === 'rapid' ? 0.09 : 0)) {
        iso.burst('juice', mx, my, 0.85, ev.weapon === 'rapid' ? 1 : 2, { colors: cols, speed: 2.2, dir: a, spread: 0.7, up: 1.2, life: 0.3, size: 3 });
        FX.anim({ x: mx, y: my, z: 0.85, life: 0.08, layer: 'object', depthBias: 0.06, sa: SQ.m.screenAngle(a), lvl: lvl,
          draw: function (c, p, f, an) {
            var k = p.k, r = (12 + an.lvl * 3) * k * (1 - f * 0.5);
            c.translate(p.x, p.y); c.rotate(an.sa);
            c.fillStyle = an.lvl >= 3 ? '#ffe9a8' : '#fff6dc'; c.globalAlpha = 0.95 * (1 - f);
            c.beginPath(); c.moveTo(r * 1.6, 0); c.lineTo(0, -r * 0.45); c.lineTo(-r * 0.3, 0); c.lineTo(0, r * 0.45); c.closePath(); c.fill();
            c.beginPath(); c.arc(0, 0, r * 0.5, 0, TAU); c.fill(); c.globalAlpha = 1;
          } });
      }
    } else if (s.kind === 'structure') { // towers and cannons
      iso.emit('puff', s.x + ca * 0.5, s.y + sa * 0.5, 1.0, { size: 7, life: 0.3, speed: 0.5, dir: a, spread: 1 });
      if (ev.team === 'enemy') iso.burst('dust', s.x + ca * 0.7, s.y + sa * 0.7, 0.7, 4, { speed: 1.2, dir: a, spread: 0.9 });
    } else if (s.kind === 'friend') {
      if (FX.gate('mzf' + s.id, 0.3)) iso.emit('puff', s.x + ca * 0.4, s.y + sa * 0.4, 0.5, { size: 4, life: 0.2, speed: 0.4 });
    } else if (s.kind === 'enemy') {
      iso.burst('dust', s.x + ca * 0.5, s.y + sa * 0.5, 0.6, 3, { speed: 0.9, dir: a, spread: 1 });
    }
  } });
  FX.register('special', { on: 'special', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('sparkle', h.x, h.y, 1.4, 10, { colors: JUICE.melon.concat(['#7ee36b']) });
    iso.burst('puff', h.x, h.y, 0.2, 6, { speed: 1.4 });
    ringAnim(h.x, h.y, { r1: 1.1, color: '#ff7f97', life: 0.35, width: 5 });
  } });

  // ---- shots landing
  var hitCount = 0;
  FX.register('juiceHit', { on: 'projHit', run: function (ev, st, iso) {
    var p = ev.p || {}, fr = fruitOf(ev.sprite, p.weapon), cols = JUICE[fr], dir = Math.atan2(p.vy || 0, p.vx || 0), z = ev.z != null ? ev.z : 0.6;
    hitCount++;
    if (fr === 'acorn') { // invader shots: wood chips and a bonk
      iso.burst('leaf', ev.x, ev.y, z, 6, { colors: JUICE.wood, speed: 1.6, size: 5 });
      iso.burst('star', ev.x, ev.y, z + 0.2, ev.on === 'hero' ? 3 : 1, { speed: 1.2 });
      if (ev.on === 'hero') { flashAnim(ev.x, ev.y, z, { r: 40, color: '#fff3a8' }); }
      return;
    }
    var big = fr === 'melon', small = fr === 'tangerine';
    var n = ev.on === 'wall' ? (small ? 3 : 5) : big ? 16 : small ? 5 : 9;
    iso.burst('juice', ev.x, ev.y, z, n, { colors: cols, speed: big ? 3 : 2.4, dir: dir + Math.PI, spread: 2.6, up: 3.4 });
    if (ev.on === 'enemy') {
      iso.burst('juice', ev.x, ev.y, z, small ? 2 : 4, { colors: cols, speed: 3.2, dir: dir, spread: 0.9, up: 2.4, size: 3 });
      if (fr === 'lemon') iso.burst('sparkle', ev.x, ev.y, z + 0.2, 3, { colors: ['#fff9c4', '#ffffff'] });
      if (big) { iso.burst('juice', ev.x, ev.y, z, 5, { colors: JUICE.seed, size: 2.6, speed: 2.6, up: 3 }); FX.chunk('item.sheet', 'melon', ev.x, ev.y, z, { scale: 0.28, life: 0.8, speed: 1.6 }); }
      if (!small || hitCount % 2 === 0) stains(ev.x, ev.y, cols[0], big ? 0.42 : small ? 0.18 : 0.26, dir, big ? 3 : small ? 1 : 2);
      FX.anim({ x: ev.x, y: ev.y, z: z, life: 0.12, layer: 'object', depthBias: 0.08, col: cols[2] || '#ffffff', r: big ? 26 : small ? 12 : 18,
        draw: function (c, pp, f, a) { c.globalAlpha = 1 - f; c.fillStyle = '#ffffff'; c.beginPath(); c.arc(pp.x, pp.y, a.r * pp.k * (0.5 + f), 0, TAU); c.fill(); c.globalAlpha = 1; } });
    } else if (ev.on === 'wall') {
      stains(ev.x, ev.y, cols[0], small ? 0.14 : 0.2, null, 0, { life: 6 });
    } else if (ev.on === 'hero') {
      iso.burst('star', ev.x, ev.y, z, 2);
    } else stains(ev.x, ev.y, cols[0], 0.2, dir, 1);
  } });
  FX.register('projEnd', { on: 'projEnd', run: function (ev, st, iso) {
    var p = ev.p || {}; if (ev.team !== 'hero' || p.mode === 'lob') return;
    if (!FX.gate('pe', 0.05)) return;
    var cols = JUICE[fruitOf(ev.sprite, p.weapon)];
    iso.burst('juice', ev.x, ev.y, Math.max(0.05, p.z || 0.3), 3, { colors: cols, speed: 1, up: 1.5 });
    iso.decal('splat', ev.x, ev.y, { color: cols[0], size: 0.12, life: 5, fade: 2, alpha: 0.6 });
  } });
  FX.register('lobLand', { on: 'projLand', run: function (ev, st, iso) {
    if (ev.splash > 0) return; // the splash effect covers it
    var fr = fruitOf(ev.sprite, ev.p && ev.p.weapon);
    iso.burst(fr === 'acorn' ? 'leaf' : 'juice', ev.x, ev.y, 0.1, 6, { colors: fr === 'acorn' ? JUICE.wood : JUICE[fr] });
    iso.burst('dust', ev.x, ev.y, 0.05, 4, { speed: 1 });
  } });
  FX.register('bounce', { on: 'projBounce', run: function (ev, st, iso) {
    iso.burst('sparkle', ev.x, ev.y, 0.6, 3, { colors: ['#fff9c4', '#ffe14a', '#ffffff'], speed: 1.4 });
    iso.emit('star', ev.x, ev.y, 0.7, { size: 6, speed: 1 });
    ringAnim(ev.x, ev.y, { r0: 0.05, r1: 0.45, color: '#ffe14a', life: 0.22, width: 4 });
  } });
  FX.register('splash', { on: 'splash', run: function (ev, st, iso) {
    var r = ev.r || 1;
    if (ev.team === 'enemy') { // an acorn lob or cannon ball: dust, chips, a cracked ground mark
      iso.burst('dust', ev.x, ev.y, 0.1, 10, { speed: 1.2 + r, colors: ['#e9d3ae', '#cdb28a'] });
      iso.burst('leaf', ev.x, ev.y, 0.2, 8, { colors: JUICE.wood, speed: 2 + r });
      iso.decal('star', ev.x, ev.y, { color: '#7a5a3a', size: r * 0.7, life: 6, alpha: 0.35 });
      ringAnim(ev.x, ev.y, { r1: r, color: '#ffd9a8', life: 0.35, width: 5 });
      return;
    }
    var fr = fruitOf(null, ev.weapon), cols = JUICE[fr], big = ev.big || ev.weapon === 'melonbomb';
    iso.burst('juice', ev.x, ev.y, 0.25, big ? 44 : 18, { colors: cols, speed: 2 + r * 1.6, up: big ? 5.5 : 4 });
    if (fr === 'melon') {
      iso.burst('juice', ev.x, ev.y, 0.3, big ? 16 : 7, { colors: JUICE.seed, size: 3, speed: 1.5 + r, up: 4 });
      for (var q = 0; q < (big ? 7 : 2); q++) FX.chunk('item.sheet', 'melon', ev.x, ev.y, 0.4, { scale: big ? rnd(0.32, 0.5) : 0.3, life: big ? 1.2 : 0.9, speed: 1.5 + r, vz: rnd(4, 6.5) });
    }
    stains(ev.x, ev.y, cols[0], Math.min(1.2, r * (big ? 0.5 : 0.42)), null, big ? 6 : 3, { life: big ? 10 : 7, alpha: 0.55 });
    ringAnim(ev.x, ev.y, { r0: r * 0.3, r1: r * (big ? 1.35 : 1.1), color: '#ffffff', life: big ? 0.5 : 0.35, width: big ? 10 : 6 });
    if (big) {
      ringAnim(ev.x, ev.y, { r0: r * 0.2, r1: r * 1.7, color: cols[0], life: 0.7, width: 7, alpha: 0.7 });
      flashAnim(ev.x, ev.y, 0.6, { r: 150, color: '#fff3f5', life: 0.22 });
      iso.burst('puff', ev.x, ev.y, 0.3, 10, { speed: 2 });
      iso.burst('star', ev.x, ev.y, 1, 6, { speed: 2.4 });
      wordPop('SPLAT!', ev.x, ev.y, 0.5, { oy: 70, color: '#ff7f97', size: 38, life: 1.1 });
    } else iso.burst('puff', ev.x, ev.y, 0.2, 3, { speed: 1 });
  } });
  FX.register('shake', { on: 'shake', run: function (ev, st, iso) { iso.camShake(Math.min(0.85, (ev.amount || 0.4) * 0.9)); } });

  // ---- invaders
  FX.register('enemySpawn', { on: 'enemySpawn', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e || !iso.onScreen(e.x, e.y, 0, 60)) return;
    var from = String(ev.from || e.from || '');
    if (from.indexOf('edge') >= 0 || e.raid) iso.burst('dust', e.x, e.y, 0.05, 5, { speed: 1.1 });
    else { iso.burst('sparkle', e.x, e.y, 1.0, 6, { colors: JUICE.rainbow, speed: 1.4 }); iso.burst('puff', e.x, e.y, 0.4, 3, { speed: 0.8 }); }
    if (e.boss) { iso.camShake(0.5); ringAnim(e.x, e.y, { r1: 3, color: '#ff5a3c', life: 0.7, width: 8 }); iso.burst('dust', e.x, e.y, 0.1, 18, { speed: 2.5 }); }
  } });
  FX.register('raidArrive', { on: 'raidArrive', run: function (ev, st, iso) {
    iso.burst('dust', ev.x, ev.y, 0.1, 10, { speed: 1.6, colors: ['#efe0c0', '#d8bf94'] });
    for (var q = 0; q < 3; q++) iso.decal('paw', ev.x + rnd(-0.8, 0.8), ev.y + rnd(-0.8, 0.8), { color: '#7a5a3a', size: 0.22, life: 6, alpha: 0.3 });
  } });
  FX.register('enemySplat', { on: 'enemySplat', run: function (ev, st, iso) {
    var e = ev.enemy || {}, boss = !!e.boss, s = boss ? 2 : 1;
    iso.burst('juice', ev.x, ev.y, 0.7 * s, 20 * s, { colors: JUICE.orange, speed: 3 * s, up: 4.5 });
    iso.burst('star', ev.x, ev.y, 1.1 * s, 5 * s, { speed: 2 });
    stains(ev.x, ev.y, '#ff9f1a', boss ? 1.1 : 0.45, null, boss ? 7 : 3, { life: 9, alpha: 0.6 });
    ringAnim(ev.x, ev.y, { r1: boss ? 2.6 : 1.1, color: '#ffe9a8', life: 0.4, width: 6 });
    flashAnim(ev.x, ev.y, 0.9 * s, { r: boss ? 120 : 55, color: '#fff6dc', life: 0.16 });
    for (var q = 0; q < (boss ? 6 : 2); q++) FX.chunk('item.sheet', 'orange', ev.x, ev.y, 0.8, { scale: rnd(0.26, 0.36), life: 0.9, speed: 2 });
    if (FX.gate('splatword', 0.7) || boss) wordPop('Splat!', ev.x, ev.y, 0, { oy: boss ? 200 : 96, color: '#ffb53d', size: boss ? 40 : 27 });
  } });
  FX.register('enemySucked', { on: 'enemySucked', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    iso.burst('sparkle', e.x, e.y, 0.8, 8, { colors: JUICE.rainbow, speed: 1.6 });
    iso.burst('puff', e.x, e.y, 0.3, 4, { speed: 0.8 });
    var to = ev.to;
    if (to && SQ.m.dist(e.x, e.y, to.x, to.y) < 12) {
      FX.anim({ x: e.x, y: e.y, z: 0.8, life: 0.55, layer: 'object', depthBias: 0.1, fx0: e.x, fy0: e.y, tx: to.x, ty: to.y,
        draw: function (c, p, f, a) {
          var I = SQ.iso, A = I.toScreen(a.fx0, a.fy0, 0.8, {}), B = I.toScreen(a.tx, a.ty, 1.6, {});
          var mx = (A.x + B.x) / 2, my = Math.min(A.y, B.y) - 50 * p.k, head = Math.min(1, f * 1.8), tail = Math.max(0, f * 1.8 - 0.8);
          c.lineCap = 'round';
          for (var q = 0; q < 6; q++) {
            c.strokeStyle = JUICE.rainbow[q]; c.lineWidth = 4 * p.k; c.globalAlpha = 0.85 * (1 - f * 0.5);
            c.beginPath();
            for (var s2 = 0; s2 <= 12; s2++) {
              var u = tail + (head - tail) * s2 / 12, o = (q - 2.5) * 3.2 * p.k * (1 - u);
              var x = (1 - u) * (1 - u) * A.x + 2 * (1 - u) * u * mx + u * u * B.x, y = (1 - u) * (1 - u) * A.y + 2 * (1 - u) * u * my + u * u * B.y + o;
              if (s2) c.lineTo(x, y); else c.moveTo(x, y);
            }
            c.stroke();
          }
          c.globalAlpha = 1;
        } });
    }
  } });
  FX.register('enemyGone', { on: 'enemyGone', run: function (ev, st, iso) {
    var to = ev.to, x = ev.x, y = ev.y, z = 2.4;
    if (to && SQ.m.dist(x, y, to.x, to.y) < 12) { x = to.x; y = to.y; z = 1.4; }
    iso.burst('puff', x, y, z, 6, { speed: 1.3 });
    iso.burst('sparkle', x, y, z, 8, { colors: JUICE.rainbow, speed: 1.8 });
    FX.anim({ x: x, y: y, z: z, life: 0.3, layer: 'overlay', draw: function (c, p, f) {
      c.globalAlpha = 1 - f; c.lineWidth = 4 * p.k; c.strokeStyle = '#ffffff';
      c.beginPath(); c.arc(p.x, p.y, (8 + 36 * f) * p.k, 0, TAU); c.stroke(); c.globalAlpha = 1;
    } });
    if (FX.gate('popword', 0.45) && iso.onScreen(x, y, z, 0)) wordPop('Pop!', x, y, z, { oy: 20, color: '#c9a8ff', size: 20, life: 0.7, rise: 24 });
  } });
  FX.register('enemyEscape', { on: 'enemyEscape', run: function (ev, st, iso) { var e = ev.enemy; if (e) iso.burst('puff', e.x, e.y, 0.5, 6, { speed: 1 }); } });
  FX.register('pounceWarn', { on: 'pounceWarn', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    iso.burst('dust', e.x, e.y, 0.05, 4, { speed: 0.8 });
    FX.anim({ x: e.x, y: e.y, life: Math.max(0.25, ev.t || 0.5), layer: 'ground', follow: e, draw: function (c, p, f) {
      c.globalAlpha = 0.5 + 0.4 * Math.sin(p.t * 30); c.strokeStyle = '#ff3b2f'; c.lineWidth = 3 * p.k;
      c.beginPath(); gEll(c, p, 0.55 + 0.25 * (1 - f), p.k); c.stroke(); c.globalAlpha = 1;
    } });
  } });
  FX.register('pounce', { on: 'pounce', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    var h = ev.hero, dir = h ? Math.atan2(h.y - e.y, h.x - e.x) : 0;
    iso.burst('dust', e.x, e.y, 0.05, 7, { speed: 1.6, dir: dir + Math.PI, spread: 1.4 });
  } });
  FX.register('lost', { on: 'enemyLost', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    var hgt = heightOf(e);
    iso.floatText('?', e.x, e.y, 0, { oy: hgt + 6, color: '#ffd84a', size: 34, life: 1.0, rise: 26 });
    iso.burst('juice', e.x, e.y, hgt / 40, 3, { colors: ['#bdf0ff', '#7fd6ff'], speed: 0.8, up: 1.5, size: 4 });
  } });
  FX.register('found', { on: 'enemyFound', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    iso.floatText('!', e.x, e.y, 0, { oy: heightOf(e) + 6, color: '#ff6b4a', size: 34, life: 0.8, rise: 22 });
    iso.burst('dust', e.x, e.y, 0.05, 3);
  } });
  FX.register('giveUp', { on: 'enemyGiveUp', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    iso.burst('puff', e.x, e.y, heightOf(e) / 40 - 0.3, 3, { speed: 0.5, size: 6, colors: ['#ffffff', '#e8e2d6'] });
  } });
  FX.register('telegraphPop', { on: 'telegraph', run: function (ev, st, iso) {
    var tg = ev.tg; if (!tg || tg.team === 'hero') return;
    if (tg.shape === 'line' || tg.shape === 'circle') ringAnim(tg.x, tg.y, { r0: 0.1, r1: tg.shape === 'circle' ? (tg.r || 1) * 1.3 : 0.9, color: '#ff5a3c', life: 0.3, width: 5 });
  } });
  FX.register('shockwave', { on: 'shockwave', run: function (ev, st, iso) {
    iso.burst('dust', ev.x, ev.y, 0.1, 14, { speed: 2.5, colors: ['#efe0c0', '#d8bf94'] });
    iso.decal('star', ev.x, ev.y, { color: '#6b4a2a', size: 1.1, life: 7, alpha: 0.3 });
    iso.camShake(0.35);
  } });
  FX.register('bossDefeated', { on: 'bossDefeated', run: function (ev, st, iso) {
    var e = ev.enemy; if (!e) return;
    var face = e.face < 0 ? -1 : 1, d = SQ.m.screenToWorldDir(face, 0.25);
    var tx = e.x + d.x * 1.15, ty = e.y + d.y * 1.15, fl = 1.1, z0 = 4.4;
    // the crown pops off his head, spins up and lands in front of his nose, where his dizzy frame shows it lying
    FX.chunk('deco.crown', 'idle', e.x, e.y, z0, { vx: (tx - e.x) / fl, vy: (ty - e.y) / fl, vz: (0.5 * 11 * fl * fl - z0) / fl, g: 11, life: fl, scale: 1.2,
      spin: 9, bounce: 0, drag: 0, fade: 0.12, pop: false, glow: '#ffd84a',
      onEnd: function (c) { SQ.iso.burst('sparkle', c.x, c.y, 0.3, 14, { colors: JUICE.gold }); SQ.iso.burst('star', c.x, c.y, 0.4, 5); ringAnim(c.x, c.y, { r1: 0.9, color: '#ffd84a', life: 0.4 }); } });
    iso.burst('star', e.x, e.y, 4, 14, { speed: 3 });
    iso.burst('confetti', e.x, e.y, 3, 60);
    raysAnim(e.x, e.y, 2.4, { r: 170, life: 1.4, color: '#ffe58a' });
    iso.camShake(0.8);
    wordPop('Hooray!', e.x, e.y, 0, { oy: 230, color: '#ffd84a', size: 44, life: 1.6 });
    FX.later(0.5, function () { SQ.iso.burst('confetti', e.x, e.y, 3.5, 50); });
    FX.later(1.0, function () { SQ.iso.burst('confetti', e.x + 1, e.y - 1, 3.5, 40); SQ.iso.burst('star', e.x, e.y, 3, 8); });
  } });

  // ---- heroes
  FX.register('heroHurt', { on: 'heroHurt', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('star', h.x, h.y, 1.7, 6, { speed: 2 });
    iso.camShake(0.3);
    flashAnim(h.x, h.y, 1.1, { r: 70, color: '#ff8a7a', life: 0.2 });
    FX.chunk('item.sheet', 'heart', h.x, h.y, 2.2, { scale: 0.55, life: 0.9, vz: 4, speed: 0.8, spin: 5, tint: '#8a7a7a', tintAmt: 0.55, fade: 0.5 });
    bubble(h, 'Oops!', 3);
  } });
  FX.register('heroDizzy', { on: 'heroDizzy', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('star', h.x, h.y, 1.6, 10, { speed: 2.2 });
    iso.burst('puff', h.x, h.y, 0.2, 7, { speed: 1.4 });
    iso.camShake(0.35);
    bubble(h, 'Oops!', 1.5);
  } });
  FX.register('heroRevive', { on: 'heroRevive', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('confetti', h.x, h.y, 1.4, ev.hug ? 26 : 12);
    iso.burst('sparkle', h.x, h.y, 1.2, 10);
    ringAnim(h.x, h.y, { r1: 1.4, color: '#ff8fb8', life: 0.5 });
    if (ev.hug) {
      for (var q = 0; q < 5; q++) FX.chunk('item.sheet', 'heart', h.x + rnd(-0.4, 0.4), h.y + rnd(-0.4, 0.4), 1.8, { scale: rnd(0.35, 0.5), life: 1.3, g: -1.2, vz: rnd(0.8, 1.6), speed: 0.5, spin: 1.5, fade: 0.4 });
      for (q = 0; q < 4; q++) (function (qq) { FX.later(qq * 0.18, function () { noteAnim(h.x, h.y, 2.3, ['#ff8fb8', '#5ad1ff', '#ffd84a', '#7ee36b'][qq]); }); })(q);
      iso.floatText('Hug!', h.x, h.y, 0, { oy: 118, color: '#ff8fb8', size: 30, life: 1.2 });
    } else bubble(h, 'Hey!', 1);
  } });
  FX.register('heroRoll', { on: 'heroRoll', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    var dir = Math.atan2(h.vy || 0, h.vx || 0) + Math.PI;
    iso.burst('dust', h.x, h.y, 0.05, 7, { speed: 1.4, dir: dir, spread: 1.2 });
  } });
  FX.register('heroHide', { on: ['heroHide', 'heroReveal', 'denShelter'], run: function (ev, st, iso) {
    var d = ev.den || {}, h = ev.hero || {}, x = d.x != null ? d.x : h.x, y = d.y != null ? d.y : h.y;
    if (x == null) return;
    iso.burst('leaf', x, y, 1.4, ev.type === 'heroHide' ? 10 : 6, { speed: 1.2, colors: JUICE.leaf.concat(['#d8b54a']) });
    if (ev.type === 'heroHide') { iso.burst('sparkle', x, y, 1.2, 4, { colors: ['#e9ffd0', '#ffffff'] }); }
  } });
  FX.register('denBare', { on: 'denBare', run: function (ev, st, iso) {
    var d = ev.den; if (!d) return;
    iso.burst('leaf', d.x, d.y, 2.2, 26, { speed: 1.6, up: 2.2, life: 2.2, colors: ['#6fbf4a', '#9bd65b', '#d8b54a', '#c98d2e'] });
    iso.burst('puff', d.x, d.y, 0.3, 5, { speed: 0.9 });
  } });
  FX.register('denRegrow', { on: 'denRegrow', run: function (ev, st, iso) {
    var d = ev.den; if (!d) return;
    iso.burst('leaf', d.x, d.y, 0.6, 14, { speed: 1.2, up: 4, colors: JUICE.leaf });
    iso.burst('sparkle', d.x, d.y, 1.4, 10, { colors: ['#e9ffd0', '#7ee36b', '#ffffff'] });
    ringAnim(d.x, d.y, { r1: 1.3, color: '#7ee36b', life: 0.5 });
  } });
  FX.register('heroHeal', { on: 'heroHeal', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    FX.chunk('item.sheet', 'heart', h.x, h.y, 2.0, { scale: 0.5, life: 1.1, g: -1.5, vz: 1.2, speed: 0.15, spin: 1, fade: 0.35, layer: 'overlay' });
    iso.floatText('+1', h.x, h.y, 0, { oy: 104, color: '#ff6b8a', size: 22 });
  } });
  FX.register('shieldBlock', { on: 'shieldBlock', run: function (ev, st, iso) {
    iso.burst('bubble', ev.x, ev.y, 1, 10, { speed: 1.5 });
    iso.burst('sparkle', ev.x, ev.y, 1.1, 5, { colors: ['#ffffff', '#bdf3ff'] });
    ringAnim(ev.x, ev.y, { r1: 1.2, color: '#7fd6ff', life: 0.35, width: 6 });
  } });
  FX.register('shieldDown', { on: 'shieldDown', run: function (ev, st, iso) {
    iso.burst('bubble', ev.x, ev.y, 1.2, 18, { speed: 2.6 });
    iso.burst('sparkle', ev.x, ev.y, 1.4, 10, { colors: ['#ffffff', '#bdf3ff', '#ffe066'] });
    ringAnim(ev.x, ev.y, { r1: 2.4, color: '#7fd6ff', life: 0.5, width: 8 });
    iso.floatText('Pop!', ev.x, ev.y, 0, { oy: 150, color: '#7fd6ff', size: 30, life: 1.1 });
  } });
  function iconPop(h, frame, col, word) {
    FX.chunk('item.sheet', frame, h.x, h.y, 2.4, { scale: 0.75, life: 1.1, g: -0.6, vz: 1, speed: 0, vx: 0, vy: 0, spin: 0, rot: 0, fade: 0.35, glow: col, layer: 'overlay', grow: 0.2 });
    if (word) SQ.iso.floatText(word, h.x, h.y, 0, { oy: 150, color: col, size: 24, life: 1.0 });
  }
  FX.register('levelUp', { on: 'levelUp', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    raysAnim(h.x, h.y, 1.2, { color: '#ffd84a', r: 80, life: 0.9, follow: h });
    iso.burst('star', h.x, h.y, 1.4, 8, { speed: 2 });
    for (var q = 0; q < 6; q++) iso.emit('sparkle', h.x + rnd(-0.4, 0.4), h.y + rnd(-0.4, 0.4), rnd(0.2, 1.8), { colors: JUICE.gold, up: 3, speed: 0.3, life: 0.9 });
    iconPop(h, 'power', '#ffb000', 'Power!');
  } });
  FX.register('levelDown', { on: 'levelDown', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('puff', h.x, h.y, 1.6, 5, { colors: ['#d8d2c8', '#ffffff'], speed: 0.8 });
    FX.chunk('item.sheet', 'power', h.x, h.y, 2.4, { scale: 0.5, life: 0.9, vz: 2.5, speed: 0.8, tint: '#7a7a7a', tintAmt: 0.6, fade: 0.5 });
  } });
  FX.register('powerUp', { on: 'powerUp', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    var pw = ev.power, col = POWER_COL[pw] || '#ffd84a';
    if (pw === 'power') return; // levelUp shows it
    ringAnim(h.x, h.y, { r1: 1.5, color: col, life: 0.5, width: 7 });
    iso.burst('sparkle', h.x, h.y, 1.2, 12, { colors: [col, '#ffffff'] });
    if (pw === 'shield') iso.burst('bubble', h.x, h.y, 1.2, 10, { speed: 1.2 });
    if (pw === 'zoom') iso.burst('dust', h.x, h.y, 0.05, 8, { speed: 2 });
    if (pw === 'magnet') for (var q = 0; q < 8; q++) iso.emit('sparkle', h.x + Math.cos(q / 8 * TAU) * 1.6, h.y + Math.sin(q / 8 * TAU) * 1.6, 0.8, { dir: q / 8 * TAU + Math.PI, spread: 0, speed: 3, colors: ['#ff6a6a', '#5ad1ff'], life: 0.5 });
    iconPop(h, pw, col, null);
  } });
  FX.register('powerEnd', { on: ['powerEnd', 'weaponEnd'], run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    var col = POWER_COL[ev.power] || '#e8e2d6';
    iso.burst('puff', h.x, h.y, 1.2, 4, { colors: [col, '#ffffff'], speed: 0.7, size: 7 });
  } });
  FX.register('weaponGet', { on: 'weaponGet', run: function (ev, st, iso) {
    var h = ev.hero; if (!h) return;
    iso.burst('leaf', h.x, h.y, 0.8, 8, { colors: JUICE.wood, speed: 1.8 });
    iso.burst('sparkle', h.x, h.y, 1.2, 12, { colors: JUICE.gold.concat(['#ffffff']) });
    raysAnim(h.x, h.y, 1.2, { color: '#ffe066', r: 64, life: 0.7, follow: h });
    iconPop(h, WEAPON_ICON[ev.weapon] || 'weaponCrate', '#ffe066', null);
  } });
  var orangeCount = {};
  FX.register('pickup', { on: 'pickup', run: function (ev, st, iso) {
    var item = ev.item, h = ev.hero, v = (ev.pickup && ev.pickup.value) || 1;
    if (item === 'orange') {
      iso.burst('sparkle', ev.x, ev.y, 0.4, 3, { colors: JUICE.orange.concat(['#ffffff']) });
      if (!h) return;
      // one counter per hero that adds up while a magnet pulls a whole row in
      var oc = orangeCount[h.id];
      if (oc && oc.age < oc.life - 0.05 && anims.indexOf(oc) >= 0) { oc.n += v; oc.age = Math.min(oc.age, 0.15); return; }
      orangeCount[h.id] = FX.anim({ x: h.x, y: h.y, z: 0, follow: h, life: 0.9, layer: 'overlay', n: v,
        draw: function (c, p, f, a) {
          var k = Math.max(0.8, Math.min(1.15, p.k)), y = p.y - (112 + 24 * Math.min(1, f * 2)) * k, al = f > 0.7 ? (1 - f) / 0.3 : 1;
          c.globalAlpha = al; c.font = '900 ' + (20 * k).toFixed(1) + 'px ' + SQ.iso.font; c.textAlign = 'left'; c.textBaseline = 'middle';
          var txt = '+' + a.n, w = c.measureText(txt).width;
          SQ.render && SQ.render.icon && SQ.render.icon(c, 'item.sheet', 'orange', p.x - w / 2 - 6 * k, y, 22 * k);
          c.lineJoin = 'round'; c.lineWidth = 5; c.strokeStyle = '#3b2414'; c.strokeText(txt, p.x - w / 2 + 6 * k, y); c.fillStyle = '#ffb53d'; c.fillText(txt, p.x - w / 2 + 6 * k, y);
          c.globalAlpha = 1;
        } });
      return;
    }
    iso.burst('sparkle', ev.x, ev.y, 0.5, 8, { colors: [POWER_COL[item] || '#ffd84a', '#ffffff'] });
    if (item === 'heart' && h) {
      for (var q = 0; q < 3; q++) FX.chunk('item.sheet', 'heart', h.x + rnd(-0.3, 0.3), h.y + rnd(-0.3, 0.3), 1.6, { scale: 0.4, life: 1, g: -1.4, vz: 1.2, speed: 0.4, spin: 1, fade: 0.4 });
      bubble(h, 'Yum!', 2);
    } else if (item === 'bomb' && h) iconPop(h, 'bomb', '#ff7f97', null);
    else if (item === 'snack') iso.burst('star', ev.x, ev.y, 0.6, 4);
  } });
  FX.register('pickupExpire', { on: 'pickupExpire', run: function (ev, st, iso) { var p = ev.pickup; if (p) iso.burst('puff', p.x, p.y, 0.3, 3, { speed: 0.5, size: 6 }); } });

  // ---- the palace and its snacks
  FX.register('snack', { on: ['snackStolen', 'snackSaved', 'snackDropped', 'snackLost'], run: function (ev, st, iso) {
    var e = ev.enemy;
    if (ev.type === 'snackSaved') {
      iso.burst('sparkle', ev.x, ev.y, 0.6, 10, { colors: ['#ffd84a', '#ffffff'] });
      FX.chunk('item.sheet', 'star', ev.x, ev.y, 0.6, { scale: 0.55, life: 0.8, vz: 4, speed: 0.4, spin: 3 });
      if (ev.hero) bubble(ev.hero, 'Yum!', 2.5);
    } else if (ev.type === 'snackStolen' && e) {
      iso.floatText('-1', e.x, e.y, 0, { oy: 104, color: '#ff6b4a', size: 24 });
      bubble(e, 'Yum!', 4);
    } else if (ev.type === 'snackDropped') {
      iso.burst('sparkle', ev.x, ev.y, 0.6, 8, { colors: JUICE.gold });
      if (e) bubble(e, 'Oops!', 3);
    } else if (ev.type === 'snackLost') {
      iso.burst('puff', ev.x, ev.y, 0.5, 5, { speed: 0.8 });
      FX.chunk('item.sheet', 'star', ev.x, ev.y, 1, { scale: 0.45, life: 0.9, vz: 3, tint: '#6a6a6a', tintAmt: 0.6, fade: 0.6 });
    }
  } });

  // ---- world
  FX.register('structureHit', { on: 'structureHit', run: function (ev, st, iso) {
    var s = ev.s; if (!s) return;
    if (s.type === 'portal') iso.burst('sparkle', s.x, s.y, 1.4, 4, { colors: JUICE.rainbow, speed: 1.6 });
    else if (s.type === 'tent') iso.burst('leaf', s.x, s.y, 1.2, 4, { colors: JUICE.canvas, speed: 1.4 });
    else if (s.type === 'crate' || s.type === 'fence' || s.type === 'cannon') iso.burst('leaf', s.x, s.y, 0.6, 3, { colors: JUICE.wood, speed: 1.4 });
  } });
  FX.register('structureDestroyed', { on: 'structureDestroyed', run: function (ev, st, iso) {
    var s = ev.s; if (!s || s.type === 'crate' || s.type === 'fence' || s.type === 'portal') return;
    iso.burst('puff', s.x, s.y, 0.6, 12, { speed: 2 });
    iso.burst(s.type === 'tent' ? 'leaf' : 'leaf', s.x, s.y, 1.2, 16, { colors: s.type === 'tent' ? JUICE.canvas : JUICE.wood, speed: 2.4, up: 4.5 });
    iso.burst('star', s.x, s.y, 1.5, 6, { speed: 2 });
    ringAnim(s.x, s.y, { r1: 1.8, color: '#ffffff', life: 0.45, width: 7 });
    iso.camShake(0.35);
    if (FX.gate('popword', 0.3)) wordPop('Pop!', s.x, s.y, 0, { oy: 120, color: '#ffd84a', size: 30 });
  } });
  FX.register('crateBreak', { on: 'crateBreak', run: function (ev, st, iso) {
    iso.burst('puff', ev.x, ev.y, 0.4, 7, { speed: 1.4 });
    iso.burst('leaf', ev.x, ev.y, 0.7, 12, { colors: JUICE.wood, speed: 2.2, up: 4, size: 7 });
    iso.decal('star', ev.x, ev.y, { color: '#9a6437', size: 0.5, life: 8, alpha: 0.25 });
    iso.camShake(0.12);
  } });
  FX.register('portalClosed', { on: 'portalClosed', run: function (ev, st, iso) {
    var x = ev.x, y = ev.y;
    // implosion: rainbow motes rush into the hole, the ring shrinks, then a big rainbow pop
    for (var q = 0; q < 26; q++) { var a = q / 26 * TAU, r = rnd(1.6, 2.6); iso.emit('sparkle', x + Math.cos(a) * r, y + Math.sin(a) * r, rnd(0.6, 2.6), { dir: a + Math.PI, spread: 0, speed: r * 2.6, drag: 0, up: 0, gravity: 0, life: 0.42, colors: JUICE.rainbow, size: 8 }); }
    FX.anim({ x: x, y: y, z: 1.9, life: 0.45, layer: 'object', depthBias: 0.2, draw: function (c, p, f) {
      var r = (110 * (1 - f * f)) * p.k;
      for (var k = 0; k < 6; k++) { c.strokeStyle = JUICE.rainbow[k]; c.lineWidth = 5 * p.k; c.globalAlpha = 0.9; c.beginPath(); c.ellipse(p.x, p.y, r * (1 - k * 0.07), r * 1.3 * (1 - k * 0.07), 0, p.t * 6 + k, p.t * 6 + k + 4.6); c.stroke(); }
      c.globalAlpha = 1;
    } });
    iso.camShake(0.25);
    FX.later(0.42, function () {
      var I = SQ.iso;
      I.burst('confetti', x, y, 1.8, 60); I.burst('sparkle', x, y, 2, 24, { colors: JUICE.rainbow, speed: 3 }); I.burst('star', x, y, 2, 8, { speed: 3 });
      flashAnim(x, y, 1.8, { r: 170, color: '#ffffff', life: 0.3 });
      ringAnim(x, y, { r0: 0.3, r1: 3.2, color: '#ffffff', life: 0.6, width: 10 });
      ringAnim(x, y, { r0: 0.2, r1: 2.6, color: '#b98cff', life: 0.7, width: 7 });
      I.decal('ring', x, y, { color: '#b98cff', size: 1.4, life: 4, fade: 2, alpha: 0.4 });
      I.camShake(0.55);
      wordPop('Pop!', x, y, 0, { oy: 150, color: '#c9a8ff', size: 42, life: 1.2 });
    });
  } });
  FX.register('towerBuilt', { on: ['towerBuilt', 'towerUpgraded'], run: function (ev, st, iso) {
    var t = ev.tower; if (!t) return;
    iso.burst('confetti', t.x, t.y, 1.2, 26);
    for (var q = 0; q < 10; q++) { var a = q / 10 * TAU; iso.emit('puff', t.x + Math.cos(a) * 0.5, t.y + Math.sin(a) * 0.5, 0.1, { dir: a, spread: 0.2, speed: 1.6, size: 9 }); }
    iso.burst('star', t.x, t.y, 1.5, 6, { speed: 2 });
    ringAnim(t.x, t.y, { r1: 1.5, color: '#ffd84a', life: 0.45, width: 7 });
    wordPop('Boing!', t.x, t.y, 0, { oy: 130, color: '#ffd84a', size: 30, life: 1 });
    iso.camShake(0.15);
  } });
  FX.register('padNeed', { on: 'padNeedOranges', run: function (ev, st, iso) {
    var pd = ev.pad; if (!pd || !FX.gate('pad' + pd.id, 1.6)) return;
    var need = Math.max(1, (ev.cost || 0) - (ev.have || 0));
    FX.anim({ x: pd.x, y: pd.y, z: 0, life: 1.2, layer: 'overlay', need: need, draw: function (c, p, f, a) {
      var k = Math.max(0.8, Math.min(1.15, p.k)), y = p.y - 100 * k, sh = Math.sin(p.t * 40) * 4 * Math.max(0, 1 - f * 3) * k;
      c.globalAlpha = f > 0.75 ? (1 - f) / 0.25 : 1;
      c.font = '900 ' + (20 * k).toFixed(1) + 'px ' + SQ.iso.font; c.textAlign = 'left'; c.textBaseline = 'middle';
      var txt = String(a.need), w = c.measureText(txt).width + 40 * k, h = 30 * k, x0 = p.x - w / 2 + sh;
      c.fillStyle = '#ffe3d6'; c.strokeStyle = '#b0472e'; c.lineWidth = 3; SQ.iso.roundRect(c, x0, y - h / 2, w, h, h / 2); c.fill(); c.stroke();
      if (SQ.render && SQ.render.icon) SQ.render.icon(c, 'item.sheet', 'orange', x0 + 15 * k, y, 22 * k);
      c.fillStyle = '#b0472e'; c.fillText(txt, x0 + 28 * k, y + 1);
      c.globalAlpha = 1;
    } });
  } });
  FX.register('treeShake', { on: 'treeShake', run: function (ev, st, iso) {
    var t = ev.tree; if (!t) return;
    if (SQ.terrain && SQ.terrain._treeShake) SQ.terrain._treeShake[t.id] = now();
    iso.burst('leaf', t.x, t.y, 2.6, 12, { speed: 1.4, up: 1, life: 2 });
  } });
  FX.register('treeGrow', { on: 'treeGrow', run: function (ev, st, iso) { var t = ev.tree; if (t && iso.onScreen(t.x, t.y, 2, 0)) iso.burst('sparkle', t.x, t.y, 2.6, 4, { colors: JUICE.orange.concat(['#ffffff']), speed: 0.8 }); } });
  FX.register('cageOpen', { on: 'cageOpen', run: function (ev, st, iso) {
    var s = ev.s; if (!s) return;
    iso.burst('confetti', s.x, s.y, 1.2, 32); iso.burst('leaf', s.x, s.y, 0.8, 10, { colors: JUICE.wood, speed: 2 });
    for (var q = 0; q < 4; q++) FX.chunk('item.sheet', 'heart', s.x + rnd(-0.4, 0.4), s.y + rnd(-0.4, 0.4), 1.4, { scale: 0.4, life: 1.3, g: -1.2, vz: 1.4, speed: 0.6, spin: 1.5, fade: 0.4 });
    ringAnim(s.x, s.y, { r1: 1.6, color: '#ff8fb8', life: 0.5 });
  } });
  FX.register('friendFreed', { on: 'friendFreed', run: function (ev, st, iso) { var f = ev.friend; if (f) { iso.burst('sparkle', f.x, f.y, 1, 8); bubble(f, 'Hey!', 2); } } });
  FX.register('friendHop', { on: ['friendHop', 'friendJoin'], run: function (ev, st, iso) {
    var f = ev.friend; if (!f || !FX.gate('fh' + f.id, 0.4)) return;
    iso.burst('dust', f.x, f.y, 0.05, ev.type === 'friendJoin' ? 6 : 3, { speed: 0.9 });
    if (ev.type === 'friendJoin') iso.burst('sparkle', f.x, f.y, 1, 6);
  } });
  FX.register('secretFound', { on: 'secretFound', run: function (ev, st, iso) {
    var s = ev.secret; if (!s) return;
    raysAnim(s.x, s.y, 1, { r: 120, life: 1.4, color: '#fff3a8' });
    iso.burst('star', s.x, s.y, 1, 12, { speed: 2.4 }); iso.burst('sparkle', s.x, s.y, 1, 16, { colors: JUICE.gold.concat(['#ffffff']) });
    FX.chunk('item.sheet', 'star', s.x, s.y, 1.2, { scale: 1.1, life: 1.5, g: -0.6, vz: 1.3, speed: 0, vx: 0, vy: 0, spin: 2, glow: '#ffd84a', layer: 'overlay', fade: 0.3 });
    for (var q = 1; q <= 3; q++) FX.later(q * 0.28, function () { SQ.iso.burst('sparkle', s.x + rnd(-1, 1), s.y + rnd(-1, 1), rnd(0.5, 2), 8, { colors: JUICE.gold }); });
  } });
  var pendingStart = null;
  function arrival(st) {
    var iso = SQ.iso;
    (st.heroes || []).forEach(function (h) {
      iso.burst('puff', h.x, h.y, 0.1, 8, { speed: 1.4 }); iso.burst('sparkle', h.x, h.y, 1, 8);
      ringAnim(h.x, h.y, { r1: 1.2, color: h.color || '#ffd84a', life: 0.5 });
    });
  }
  // the renderer clears particles when it attaches a new mission, so the arrival puff waits for the first frame
  FX.register('missionStart', { on: ['missionStart', 'retry'], run: function (ev, st) { if (ev.type === 'retry') arrival(st); else pendingStart = st; } });
  FX.register('waveClear', { on: ['waveClear', 'objectiveDone'], run: function (ev, st, iso) {
    (st.heroes || []).forEach(function (h) { if (!h.dizzy) { iso.burst('sparkle', h.x, h.y, 1.5, 10, { colors: JUICE.gold.concat(['#ffffff']) }); iso.burst('confetti', h.x, h.y, 2, 12); } });
  } });
  FX.register('win', { on: 'win', run: function (ev, st, iso) {
    var pts = (st.heroes || []).map(function (h) { return [h.x, h.y]; });
    var pal = SQ.sim && SQ.sim.palace ? SQ.sim.palace(st) : null;
    if (pal) pts.push([pal.x, pal.y]);
    for (var q = 0; q < 7; q++) (function (qq) {
      FX.later(qq * 0.32, function () {
        var p = pts[qq % pts.length]; if (!p) return;
        SQ.iso.burst('confetti', p[0] + rnd(-1, 1), p[1] + rnd(-1, 1), 2.4, 36);
        SQ.iso.burst('star', p[0], p[1], 2, 4, { speed: 2 });
      });
    })(q);
    (st.heroes || []).forEach(function (h) { raysAnim(h.x, h.y, 1.2, { r: 100, life: 2, color: '#fff3a8', follow: h }); });
  } });

  // ================================================================== PER-FRAME JUICE (renderWorld)
  var nextT = {}, frameN = 0, lastState = null, flies = [];
  function due(key, every) { var t = now(); if (nextT[key] != null && t < nextT[key] && nextT[key] - t <= every) return false; nextT[key] = t + every; return true; }
  FX.frame = function (state, R) {
    var I = SQ.iso; if (!I || !state) return;
    if (state !== lastState) { lastState = state; clearAll(); }
    if (pendingStart === state) { pendingStart = null; arrival(state); }
    var dt = I.dt || 0;
    frameN++;
    if (frameN % 600 === 0) { var t0 = now(); for (var k in nextT) if (t0 - nextT[k] > 10) delete nextT[k]; for (k in lastSay) if (t0 - lastSay[k] > 10) delete lastSay[k]; }
    for (var q = timers.length - 1; q >= 0; q--) { timers[q].t -= dt; if (timers[q].t <= 0) { var fn = timers[q].fn; timers.splice(q, 1); try { fn(); } catch (e) { /* presentation only */ } } }
    updateChunks(dt);
    updateAnims(dt);
    if (dt > 0) emitters(state, I, dt);
    drawTelegraphs(state, I);
    edgeGlow(state, I);
    ambient(state, I, dt);
  };

  function wetAt(map, x, y) { var t = SQ.map && SQ.map.terrainAt ? SQ.map.terrainAt(map, x, y) : null; return !!(t && t.wet); }
  function emitters(state, I, dt) {
    var i, h, e, s, map = state.map, vb = I.viewBounds(60);
    function vis(x, y) { return x > vb.x0 - 1 && x < vb.x1 + 1 && y > vb.y0 - 1 && y < vb.y1 + 1 && I.onScreen(x, y, 0, 40); }
    // heroes: feet dust, water splashes, rolls, power-up auras
    for (i = 0; i < state.heroes.length; i++) {
      h = state.heroes[i]; if (h.dizzy || h.hidden) continue;
      var spd = h.speedNow || 0, back = Math.atan2(h.vy || 0, h.vx || 0) + Math.PI;
      if (h.rollT > 0 && due('roll' + h.id, 0.035)) I.emit('dust', h.x, h.y, 0.05, { speed: 0.6, dir: back, spread: 1, size: 8 });
      if (spd > 1.6 && due('step' + h.id, 0.13)) {
        if (wetAt(map, h.x, h.y)) {
          I.burst('juice', h.x, h.y, 0.05, 3, { colors: JUICE.water, speed: 1, up: 2.2, size: 3.5, life: 0.4 });
          I.decal('ring', h.x, h.y, { color: '#ffffff', size: 0.35, life: 0.6, fade: 0.5, alpha: 0.5 });
        } else I.emit('dust', h.x, h.y, 0.03, { speed: 0.4, dir: back, spread: 1.4, size: 6 });
      }
      var st2 = h.status || {};
      if (st2.zoom > 0 && spd > 1 && due('zoom' + h.id, 0.05)) I.emit('sparkle', h.x + Math.cos(back) * 0.3, h.y + Math.sin(back) * 0.3, rnd(0.2, 1.2), { colors: ['#5ad1ff', '#bdf3ff', '#ffffff'], speed: 0.3, up: 0.2, life: 0.4, size: 5 });
      if (st2.magnet > 0 && due('mag' + h.id, 0.12)) { var ma = Math.random() * TAU, mr = rnd(1.2, 2.2); I.emit('sparkle', h.x + Math.cos(ma) * mr, h.y + Math.sin(ma) * mr, rnd(0.3, 1), { dir: ma + Math.PI, spread: 0.2, speed: mr * 2.4, drag: 0, gravity: 0, up: 0, life: 0.42, colors: Math.random() < 0.5 ? ['#ff6a6a'] : ['#5ad1ff'], size: 5 }); }
      if (st2.shield > 0 && due('shg' + h.id, 0.5)) I.emit('sparkle', h.x + rnd(-0.4, 0.4), h.y + rnd(-0.4, 0.4), rnd(0.6, 2), { colors: ['#ffffff', '#bdf3ff'], speed: 0.2, up: 0.3, life: 0.5 });
      if ((h.level || 1) >= 3 && due('lv' + h.id, 0.25)) I.emit('sparkle', h.x + rnd(-0.3, 0.3), h.y + rnd(-0.3, 0.3), rnd(0.7, 1.5), { colors: ['#ffb000', '#ffd84a', '#fff3a8'], speed: 0.3, up: 0.8, life: 0.5, size: 5 });
    }
    // invaders: running dust, charge streaks, rainbow trail when sucked home
    var dustBudget = 6;
    for (i = 0; i < state.enemies.length; i++) {
      e = state.enemies[i]; if (e.dead || !vis(e.x, e.y)) continue;
      if (e.sucked) { if (due('suck' + e.id, 0.03)) I.emit('sparkle', e.x, e.y, rnd(0.6, 1.8), { colors: JUICE.rainbow, speed: 0.4, up: 0.3, life: 0.4, size: 6 }); continue; }
      if (e.dizzy) continue;
      var es = Math.sqrt(e.vx * e.vx + e.vy * e.vy), eb = Math.atan2(e.vy, e.vx) + Math.PI;
      if (e.anim === 'charge' && es > 2) {
        if (due('chg' + e.id, 0.045)) { I.emit('dust', e.x, e.y, 0.05, { speed: 1.2, dir: eb, spread: 0.9, size: 10 }); }
        if (due('chl' + e.id, 0.09)) speedLines(e, eb);
      } else if (es > 1.2 && dustBudget > 0 && due('ed' + e.id, e.boss ? 0.12 : 0.22)) {
        dustBudget--;
        if (wetAt(map, e.x, e.y)) I.burst('juice', e.x, e.y, 0.05, 2, { colors: JUICE.water, speed: 0.8, up: 2, size: 3, life: 0.35 });
        else I.emit('dust', e.x, e.y, 0.03, { speed: 0.4, dir: eb, spread: 1.4, size: e.boss ? 12 : 6 });
      }
      if (e.spawnT > 0 && String(e.from || '').indexOf('edge') >= 0 && due('ent' + e.id, 0.1)) I.emit('dust', e.x, e.y, 0.05, { speed: 0.8, size: 9 });
    }
    // big lobbed melons drip juice; level-3 shots twinkle
    var pb = 8;
    for (i = 0; i < state.projectiles.length && pb > 0; i++) {
      var p = state.projectiles[i]; if (p.dead || p.team !== 'hero') continue;
      if ((p.big || p.mode === 'lob') && due('pj' + p.id, 0.06)) { pb--; I.emit('juice', p.x, p.y, p.z, { colors: JUICE[fruitOf(p.sprite, p.weapon)], speed: 0.2, up: 0, size: 3, life: 0.4 }); }
      else if ((p.level || 1) >= 3 && due('pj' + p.id, 0.07)) { pb--; I.emit('sparkle', p.x, p.y, p.z, { colors: ['#fff3a8', '#ffffff'], speed: 0.1, up: 0, life: 0.25, size: 4 }); }
    }
    // structures: portal suction, sheltering dens, chill-tower frost, tree leaves
    for (i = 0; i < state.structures.length; i++) {
      s = state.structures[i];
      if (s.dead || !vis(s.x, s.y)) continue;
      if (s.type === 'portal' && s.open) {
        if (due('por' + s.id, 0.07)) { var a = Math.random() * TAU, r = rnd(1.3, 2.1); I.emit('sparkle', s.x + Math.cos(a) * r, s.y + Math.sin(a) * r, rnd(0.6, 2.6), { dir: a + Math.PI, spread: 0, speed: r * 1.7, drag: 0, gravity: 0, up: 0, life: 0.55, colors: JUICE.rainbow, size: 6 }); }
      } else if (s.type === 'hideout') {
        if (s.den === 'shelter' && due('den' + s.id, 0.45)) I.emit('leaf', s.x + rnd(-0.6, 0.6), s.y + rnd(-0.6, 0.6), 2, { speed: 0.3, up: 0.2, life: 1.8, colors: JUICE.leaf });
      } else if (s.type === 'tower') {
        var td = SQ.towers && SQ.towers.get(s.tower);
        if (td && td.aura && due('aura' + s.id, 0.16)) { var aa = Math.random() * TAU, ar = Math.sqrt(Math.random()) * td.aura; I.emit('sparkle', s.x + Math.cos(aa) * ar, s.y + Math.sin(aa) * ar, rnd(0.1, 0.8), { colors: JUICE.frost, speed: 0.15, up: 0.3, gravity: -0.2, life: 0.9, size: 5 }); }
        if (td && td.aura) frostRing(s, td.aura);
      } else if (s.type === 'orangeTree' && due('tl' + s.id, rnd(2.5, 5))) {
        I.emit('leaf', s.x + rnd(-0.7, 0.7), s.y + rnd(-0.7, 0.7), 2.6, { speed: 0.3, up: 0, life: 2.6, colors: ['#6fbf4a', '#9bd65b', '#d8b54a'] });
      }
    }
    // power-ups on the ground shimmer
    for (i = 0; i < state.pickups.length; i++) {
      var pk = state.pickups[i]; if (pk.dead || !POWER_COL[pk.type] || pk.type === 'heart' || pk.type === 'bomb' || !vis(pk.x, pk.y)) continue;
      if (due('pk' + pk.id, 0.3)) I.emit('sparkle', pk.x + rnd(-0.3, 0.3), pk.y + rnd(-0.3, 0.3), rnd(0.3, 1.1), { colors: [POWER_COL[pk.type], '#ffffff'], speed: 0.15, up: 0.6, life: 0.7, size: 5 });
    }
  }
  function speedLines(e, back) {
    var sa = SQ.m.screenAngle(back);
    FX.anim({ x: e.x, y: e.y, z: 0, life: 0.22, layer: 'object', depthBias: -0.05, sa: sa, follow: null, seed: Math.random(), draw: function (c, p, f, a) {
      c.translate(p.x, p.y); c.rotate(a.sa); c.globalAlpha = 0.75 * (1 - f); c.strokeStyle = '#ffffff'; c.lineCap = 'round';
      for (var q = 0; q < 4; q++) { var yy = (-60 + q * 16 + a.seed * 8) * p.k, x0 = (30 + q * 9) * p.k + f * 30 * p.k; c.lineWidth = (4 - q * 0.5) * p.k; c.beginPath(); c.moveTo(x0, yy * 0.6); c.lineTo(x0 + (40 + q * 8) * p.k, yy * 0.6); c.stroke(); }
      c.globalAlpha = 1;
    } });
  }
  function frostRing(s, r) {
    SQ.iso.addGround(s.x, s.y, function (c, p) {
      var pul = 0.85 + 0.15 * Math.sin(p.t * 2.2);
      c.globalAlpha = 0.16 * pul; c.fillStyle = '#bfeeff'; c.beginPath(); gEll(c, p, r, p.k); c.fill();
      c.globalAlpha = 0.5 * pul; c.strokeStyle = '#e6fbff'; c.lineWidth = 2.5 * p.k; c.setLineDash([6 * p.k, 6 * p.k]); c.lineDashOffset = -p.t * 12;
      c.beginPath(); gEll(c, p, r, p.k); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
    });
  }

  // telegraphs: the core draws the shapes; these extras make them impossible to miss
  function drawTelegraphs(state, I) {
    var L = state.telegraphs;
    for (var i = 0; i < L.length; i++) {
      var tg = L[i]; if (tg.dead || tg.team === 'hero') continue;
      var pr = 1 - tg.t / (tg.total || 1);
      if (tg.shape === 'line') (function (tg, pr) {
        I.addGround(tg.x, tg.y, function (c, p) {
          var dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, L2 = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / L2, uy = dy / L2, w = (tg.w || 0.8) * 0.42;
          var n = Math.max(2, Math.floor(L2 / 1.2));
          c.lineJoin = 'round'; c.lineCap = 'round';
          for (var q = 0; q < n; q++) {
            var u = ((q + p.t * 2.2) % n) / n, cx = tg.x + dx * u, cy = tg.y + dy * u;
            var tip = I.toScreen(cx + ux * 0.35, cy + uy * 0.35, 0, {}), l = I.toScreen(cx - uy * w, cy + ux * w, 0, {}), r = I.toScreen(cx + uy * w, cy - ux * w, 0, {});
            c.globalAlpha = (0.35 + 0.6 * pr) * Math.sin(u * Math.PI);
            c.strokeStyle = '#3b2414'; c.lineWidth = 7 * p.k; c.beginPath(); c.moveTo(l.x, l.y); c.lineTo(tip.x, tip.y); c.lineTo(r.x, r.y); c.stroke();
            c.strokeStyle = '#ffd84a'; c.lineWidth = 4 * p.k; c.stroke();
          }
          c.globalAlpha = 1;
        });
      })(tg, pr);
      else if (tg.shape === 'circle') (function (tg, pr) {
        I.addGround(tg.x, tg.y, function (c, p) {
          var r = (tg.r || 1) * (1 + 0.9 * (1 - pr));
          c.globalAlpha = 0.25 + 0.6 * pr; c.strokeStyle = '#ffffff'; c.lineWidth = 3 * p.k;
          c.beginPath(); gEll(c, p, r, p.k); c.stroke();
          var rx = (tg.r || 1) * 40 * Math.SQRT2 * p.k * 0.45, ry = rx * 0.5;
          c.strokeStyle = '#ff3b2f'; c.lineWidth = 3 * p.k; c.globalAlpha = 0.85;
          c.beginPath(); c.moveTo(p.x - rx, p.y); c.lineTo(p.x + rx, p.y); c.moveTo(p.x, p.y - ry); c.lineTo(p.x, p.y + ry); c.stroke();
          c.globalAlpha = 1;
        });
      })(tg, pr);
      else if (tg.shape === 'ring' && tg.r > 0.3 && due('rg' + tg.id, 0.05)) {
        for (var q = 0; q < 5; q++) { var a = Math.random() * TAU; I.emit('dust', tg.x + Math.cos(a) * tg.r, tg.y + Math.sin(a) * tg.r, 0.05, { speed: 0.8, dir: a, spread: 0.3, size: 9, colors: ['#efe0c0', '#d8bf94'] }); }
      }
    }
  }

  // incoming raid parties: a warm glow pulses on the screen edge they will run in from (the UI lane draws the arrows)
  function edgeGlow(state, I) {
    var L = state.raids; if (!L || !L.length || (SQ.render && SQ.render.cam === 'map')) return;
    var any = false; for (var i = 0; i < L.length; i++) if (L[i].t > 0) any = true;
    if (!any) return;
    I.addOverlay(I.cam.x, I.cam.y, 0, function (c, p) {
      for (var i = 0; i < L.length; i++) {
        var r = L[i]; if (!(r.t > 0)) continue;
        var ep = I.edgePoint(r.x, r.y, 0, 0);
        var urg = 1 - Math.min(1, r.t / (r.total || 2)), pul = 0.78 + 0.22 * Math.sin(p.t * (6 + urg * 8));
        var R = 170 + 70 * urg, g = c.createRadialGradient(ep.x, ep.y, 0, ep.x, ep.y, R);
        g.addColorStop(0, 'rgba(255,60,50,' + ((0.45 + 0.3 * urg) * pul).toFixed(3) + ')'); g.addColorStop(0.45, 'rgba(255,80,60,' + ((0.18 + 0.12 * urg) * pul).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,90,60,0)');
        c.fillStyle = g; c.beginPath(); c.arc(ep.x, ep.y, R, 0, TAU); c.fill();
        // sonar waves rolling in from the edge: readable on grass, sand, water and at night
        var sp = 0.7 + urg * 0.9;
        for (var j = 0; j < 3; j++) {
          var ph = (p.t * sp + j / 3) % 1, rr = 30 + ph * (120 + 50 * urg);
          c.globalAlpha = Math.pow(1 - ph, 0.7) * (0.8 + 0.2 * urg);
          c.lineWidth = 9; c.strokeStyle = '#ff4b3a'; c.beginPath(); c.arc(ep.x, ep.y, rr, 0, TAU); c.stroke();
          c.lineWidth = 2.5; c.strokeStyle = '#fff3dc'; c.stroke();
        }
        c.globalAlpha = 1;
      }
    });
  }

  // fireflies at night, drifting pollen on sunny days (few, around the view)
  function ambient(state, I, dt) {
    var night = SQ.terrain && SQ.terrain.themeId ? SQ.terrain.themeId(state.map) === 'night' : false;
    if (!night) { flies.length = 0; return; }
    var vb = I.viewBounds(0), want = 16;
    while (flies.length < want) flies.push({ x: rnd(vb.x0, vb.x1), y: rnd(vb.y0, vb.y1), z: rnd(0.4, 1.8), ph: Math.random() * TAU, sp: rnd(0.3, 0.7), a: Math.random() * TAU });
    for (var q = 0; q < flies.length; q++) {
      var f = flies[q];
      f.a += (Math.random() - 0.5) * dt * 3; f.x += Math.cos(f.a) * f.sp * dt; f.y += Math.sin(f.a) * f.sp * dt; f.z += Math.sin(I.time * 1.3 + f.ph) * dt * 0.3;
      if (!I.onScreen(f.x, f.y, f.z, 40)) { f.x = rnd(vb.x0, vb.x1); f.y = rnd(vb.y0, vb.y1); if (!I.onScreen(f.x, f.y, f.z, 0)) continue; }
      (function (f) {
        I.addOverlay(f.x, f.y, f.z, function (c, p) {
          var b = 0.5 + 0.5 * Math.sin(p.t * 3 + f.ph); if (b < 0.15) return;
          var r = 9 * p.k, g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          g.addColorStop(0, 'rgba(255,250,170,' + (0.9 * b).toFixed(3) + ')'); g.addColorStop(0.35, 'rgba(220,255,120,' + (0.45 * b).toFixed(3) + ')'); g.addColorStop(1, 'rgba(200,255,100,0)');
          c.globalCompositeOperation = 'lighter'; c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, r, 0, TAU); c.fill(); c.globalCompositeOperation = 'source-over';
        });
      })(f);
    }
  }

  if (SQ.hooks && SQ.hooks.add) SQ.hooks.add('renderWorld', function (state, R) {
    try { FX.frame(state, R); } catch (e) { if (!warned.frame && typeof console !== 'undefined') { warned.frame = 1; console.warn('[fx] frame failed', e); } }
  }, 10);

  // ================================================================== RENDER RESTYLES (chained)
  SQ.render = SQ.render || {};
  var RR = SQ.render;
  RR.drawEnemy = RR.drawEnemy || {}; RR.drawPickup = RR.drawPickup || {}; RR.drawStructure = RR.drawStructure || {};
  function chain(table, key, fn) {
    var prev = table[key];
    table[key] = function (a, b, c, d) { var r = fn(a, b, c, d); if (r === true) return true; return prev ? prev(a, b, c, d) : r; };
  }
  // every invader: squash when hit, stretch while being sucked home
  chain(RR.drawEnemy, '*', function (state, e, R, o) {
    if (e.hitT > 0 && !e.sucked) { var k = Math.min(1, e.hitT / 0.12); o.sx = (o.sx || 1) * (1 + 0.16 * k); o.sy = (o.sy || 1) * (1 - 0.14 * k); }
    if (e.sucked) { o.sy = (o.sy || 1) * 1.25; o.sx = (o.sx || 1) * 0.8; }
  });
  // power-ups: slowly turning light rays and a soft glow pool under them
  var RAYS = { power: '#ffcf4a', shield: '#9fe3ff', zoom: '#8fe6ff', magnet: '#ff9a9a', weaponCrate: '#ffe066', heart: '#ffb3c6' };
  Object.keys(RAYS).forEach(function (type) {
    chain(RR.drawPickup, type, function (state, p, R, o) {
      if (p.dead || (p.attract >= 0)) return;
      var col = RAYS[type], big = type !== 'heart', I = SQ.iso;
      I.addGround(p.x, p.y, function (c, pp) {
        var g = c.createRadialGradient(pp.x, pp.y, 0, pp.x, pp.y, 34 * pp.k);
        g.addColorStop(0, SQ.iso.util.rgba(col, 0.55)); g.addColorStop(1, SQ.iso.util.rgba(col, 0));
        c.fillStyle = g; c.save(); c.translate(pp.x, pp.y); c.scale(1, 0.5); c.beginPath(); c.arc(0, 0, 34 * pp.k, 0, TAU); c.restore(); c.fill();
      });
      if (big) I.add(p.x, p.y, 0.55, function (c, pp) {
        var r = 34 * pp.k, rot = pp.t * 0.9;
        c.globalAlpha = 0.5; c.fillStyle = col;
        for (var q = 0; q < 8; q++) { var a = rot + q / 8 * TAU; c.beginPath(); c.moveTo(pp.x, pp.y); c.arc(pp.x, pp.y, r, a, a + 0.26); c.closePath(); c.fill(); }
        c.globalAlpha = 1;
      }, { depthBias: -0.01 });
    });
  });
  // dens: a leafy patch on the ground so the den sits in the world
  chain(RR.drawStructure, 'hideout', function (state, s, R) {
    SQ.iso.addGround(s.x, s.y, function (c, p) {
      var bare = s.den === 'bare';
      c.globalAlpha = bare ? 0.18 : 0.28; c.fillStyle = bare ? '#8a6a3a' : '#3f8a32';
      c.beginPath(); gEll(c, p, 1.05, p.k); c.fill();
      c.globalAlpha = bare ? 0.35 : 0.5;
      for (var q = 0; q < 9; q++) {
        var a = q / 9 * TAU + s.id, rr = 0.85 + (q % 3) * 0.08, x = p.x + Math.cos(a) * rr * 56 * p.k, y = p.y + Math.sin(a) * rr * 28 * p.k;
        c.fillStyle = bare ? (q % 2 ? '#c98d2e' : '#a8762e') : (q % 2 ? '#6fbf4a' : '#9bd65b');
        c.beginPath(); c.ellipse(x, y, 7 * p.k, 3.5 * p.k, a, 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
    });
  });
  // heroes behind a tree, a building or inside a den: a flat silhouette in the player's colour, drawn ONLY where the thing in
  // front covers the hero (hero shape masked by the occluder's own shape), instead of iso's see-through ghost copy
  var TALL_PROP = { 'prop.pine': 1, 'prop.orangeTree': 1, 'prop.tent': 1, 'prop.boulder': 1, 'prop.cannon': 1, 'prop.hay': 1 };
  var TALL_STRUCT = { palace: 1, orangeTree: 1, portal: 1, tent: 1, tower: 1, hideout: 1, cage: 1, cannon: 1 };
  function structId(s) {
    if (s.sprite) return s.sprite;
    return s.type === 'palace' ? 'building.palace' : s.type === 'tower' ? 'tower.' + s.tower : s.type === 'hideout' ? 'prop.hideout' :
      s.type === 'orangeTree' ? 'prop.orangeTree' : s.type === 'tent' ? 'prop.tent' : s.type === 'cannon' ? 'prop.cannon' : 'building.' + s.type;
  }
  function boxOf(en, scale) { var f = en.drawHeight / en.cell[1] * (scale || 1); return { l: en.anchor[0] * f, r: (en.cell[0] - en.anchor[0]) * f, t: en.anchor[1] * f, b: (en.cell[1] - en.anchor[1]) * f }; }
  // occluders: [id, x, y, scale, flip, frameName] of things drawn in front of the hero whose box overlaps the hero's box
  function occluders(state, h, hen, out) {
    out.length = 0;
    var I = SQ.iso, hb = boxOf(hen, 1), hd = h.x + h.y, hs = h.x - h.y, L = state.structures, i, o, en;
    function test(ox, oy, id, scale, flip, frame) {
      var dd = ox + oy - hd; if (dd <= 0.02 || dd > 9) return;
      en = I.art.get(id); if (!en || en.status !== 'ok') return;
      var ob = boxOf(en, scale), dx = (ox - oy - hs) * 40, dy = dd * 20;
      // screen boxes relative to the hero's feet (y down)
      if (dx - ob.l > hb.r * 0.8 || dx + ob.r < -hb.l * 0.8) return;
      if (dy - ob.t > -hb.t * 0.15 || dy + ob.b < -hb.t) return;
      out.push([id, ox, oy, scale, flip, frame]);
    }
    for (i = 0; i < L.length; i++) {
      o = L[i]; if (o.dead || !TALL_STRUCT[o.type]) continue;
      if (o.type === 'orangeTree') { var lk = SQ.terrain && SQ.terrain.treeLook ? SQ.terrain.treeLook(o) : { scale: 1, flip: false }; test(o.x, o.y, structId(o), lk.scale, lk.flip, 'idle'); }
      else if (o.type === 'tower') test(o.x, o.y, structId(o), 1, false, 'idle');
      else test(o.x, o.y, structId(o), 1, !!o.flip, o.type === 'hideout' && o.den === 'bare' ? 'bare' : 'idle');
    }
    var P = state.map.props;
    for (i = 0; i < P.length; i++) {
      o = P[i]; if (!TALL_PROP[o.sprite]) continue;
      var po = SQ.terrain && SQ.terrain.propOpts ? SQ.terrain.propOpts(o) : { scale: o.scale || 1, flip: !!o.flip };
      test(o.x, o.y, o.sprite, po.scale, po.flip, 'idle');
    }
    return out;
  }
  FX.occluders = occluders;
  function frameIndex(en, anim, t) {
    var A = en.anims && (en.anims[anim] || en.anims.idle);
    if (!A) return en.names && en.names[anim] != null ? en.names[anim] : 0;
    var n = A.frames.length, k = Math.floor((t || 0) * (A.fps || 8));
    k = A.loop === false ? Math.min(k, n - 1) : ((k % n) + n) % n;
    return A.frames[k];
  }
  function blit(c, en, frame, x, y, s, flip) {
    if (en.faces === 'left') flip = !flip;
    var r = RECT4;
    if (en.rects) { var rr = en.rects[frame] || en.rects[0]; r[0] = rr[0]; r[1] = rr[1]; r[2] = rr[2]; r[3] = rr[3]; }
    else {
      var off = en.offset || [0, 0], cw = en.cell[0], ch = en.cell[1], cols = en.cols || Math.max(1, Math.floor((en.iw - off[0]) / cw + 0.01));
      r[0] = off[0] + (frame % cols) * cw; r[1] = off[1] + Math.floor(frame / cols) * ch; r[2] = cw; r[3] = ch;
    }
    c.save(); c.translate(x, y); if (flip) c.scale(-1, 1);
    c.drawImage(en.img, r[0], r[1], r[2], r[3], -en.anchor[0] * s, -en.anchor[1] * s, r[2] * s, r[3] * s);
    c.restore();
  }
  var RECT4 = [0, 0, 0, 0], silCv = null, maskCv = null, occTmp = [];
  function silhouette(h, id, o, occ) {
    var I = SQ.iso, hen = I.art.get(id); if (!hen || hen.status !== 'ok' || !I.newCanvas) return;
    var col = h.color || '#ffd84a', list = occ.slice(), hx = h.x, hy = h.y, hz = h.z || 0, anim = o.anim, t = o.t, flip = !!o.flip, hidden = !!h.hidden;
    I.addOverlay(hx, hy, hz, function (c, p) {
      var P = I.pixelScale || 1, k = p.k, hs = hen.drawHeight / hen.cell[1] * k * (o.sy || 1), hb = boxOf(hen, k);
      var x0 = p.x - hb.l - 4, y0 = p.y - hb.t - 4, w = hb.l + hb.r + 8, hh = hb.t + hb.b + 8;
      var W = Math.ceil(w * P), H = Math.ceil(hh * P); if (W < 2 || H < 2) return;
      if (!silCv) { silCv = I.newCanvas(W, H); maskCv = I.newCanvas(W, H); }
      if (silCv.width < W || silCv.height < H) { silCv.width = maskCv.width = Math.max(silCv.width, W); silCv.height = maskCv.height = Math.max(silCv.height, H); }
      var sc = silCv.getContext('2d'), mc = maskCv.getContext('2d');
      sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'source-over'; sc.globalAlpha = 1; sc.clearRect(0, 0, W, H);
      mc.setTransform(1, 0, 0, 1, 0, 0); mc.globalCompositeOperation = 'source-over'; mc.globalAlpha = 1; mc.clearRect(0, 0, W, H);
      sc.setTransform(P, 0, 0, P, -x0 * P, -y0 * P); mc.setTransform(P, 0, 0, P, -x0 * P, -y0 * P);
      blit(sc, hen, frameIndex(hen, anim, t), p.x + (o.ox || 0) * k, p.y + (o.oy || 0) * k, hs, flip);
      sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = 'source-in'; sc.fillStyle = col; sc.fillRect(0, 0, W, H);
      // the union of everything in front of the hero
      for (var q = 0; q < list.length; q++) {
        var L = list[q], en = I.art.get(L[0]); if (!en || en.status !== 'ok') continue;
        var sp = I.toScreen(L[1], L[2], 0, {});
        blit(mc, en, en.names && en.names[L[5]] != null ? en.names[L[5]] : frameIndex(en, L[5], 0), sp.x, sp.y, en.drawHeight / en.cell[1] * k * (L[3] || 1), L[4]);
      }
      sc.globalCompositeOperation = 'destination-in'; sc.drawImage(maskCv, 0, 0);
      sc.globalCompositeOperation = 'source-over';
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = hidden ? 0.55 : 0.72; c.drawImage(silCv, 0, 0, W, H, Math.round(x0 * P), Math.round(y0 * P), W, H);
      c.restore();
    });
  }
  var prevHero = RR.drawHero;
  RR.drawHero = function (state, h, R, o) {
    var r = prevHero ? prevHero(state, h, R, o) : undefined;
    if (r === true || !SQ.iso || !h || h.dizzy) return r;
    var d = SQ.heroes.get(h.type) || {}, id = d.sprite || ('hero.' + h.type), en = SQ.iso.art.get(id);
    if (!en || en.status !== 'ok') return r;
    occluders(state, h, en, occTmp);
    if (occTmp.length) { o.xray = false; silhouette(h, id, o, occTmp); }
    return r;
  };
})();
