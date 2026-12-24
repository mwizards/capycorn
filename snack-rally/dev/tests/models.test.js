/* SNACK RALLY - models.test.js : the Models lane (models.js + fx.js).
 * Builds every kart and gadget model in Node, checks budgets, the pose and
 * draw hooks, the particle kinds, the speech-bubble swap and the per-player
 * screen overlay (against a recording fake 2D context). */
module.exports = function (T) {
  var BROWSER = ['gl.js', 'models.js', 'fx.js', 'render.js'];
  function loadAll() { BROWSER.forEach(function (f) { T.load(f); }); return T.SR; }
  function fakeG(SR) {
    var calls = [], sprites = [];
    return { m4: SR.gl.m4, calls: calls, sprites: sprites,
      draw: function (mesh, M, o) { calls.push({ mesh: mesh, M: M ? new Float32Array(M) : null, view: o && o.view, alpha: o && o.alpha }); },
      sprite: function (o) { sprites.push(Object.assign({}, o)); }, shadow: function () {}, text: function () {} };
  }
  function fake2d() {
    var log = { calls: 0 };
    var noop = function () { log.calls++; };
    var c = { log: log, globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1 };
    ['save', 'restore', 'beginPath', 'rect', 'clip', 'arc', 'ellipse', 'fill', 'stroke', 'fillRect', 'moveTo', 'lineTo', 'closePath',
      'translate', 'rotate', 'scale', 'quadraticCurveTo'].forEach(function (m) { c[m] = noop; });
    c.createRadialGradient = function () { log.calls++; return { addColorStop: function () {} }; };
    return c;
  }

  T.test('models: all ten racers build a kart with a separate head, a cheering body and four wheels, inside the budget', function () {
    var SR = loadAll(), R = SR.render;
    var st = SR.models.driverStats();
    T.eq(SR.RACER_IDS.length, 10, 'ten racers on the roster');
    SR.RACER_IDS.forEach(function (id) {
      T.ok(SR.models.has('kart:' + id), 'kart:' + id + ' registered');
      var p = R.kartParts(id);
      T.ok(p.def === SR.models.get('kart:' + id), id + ' uses its own model, not the fallback');
      T.ok(p.body && p.body.tris > 300 && p.bodyCheer && p.bodyCheer.tris > 300 && p.head && p.head.tris > 100, id + ' body/cheer/head meshes');
      T.eq(p.wheels.length, 4, id + ' wheels');
      T.ok(p.wheels.every(function (w) { return w.length === 5 && w[3] > 0.3; }), id + ' wheel hubs');
      T.ok(p.headAt.length === 3 && p.headAt[1] > 1.7 && p.headAt[1] < 2.2, id + ' head sits up high: ' + p.headAt[1]);
      T.ok(p.exhaust.length >= 1 && p.shadow > 1, id + ' exhaust + shadow');
      T.ok(st[id].body <= 2500, id + ' body triangles ' + st[id].body + ' <= 2500');
      T.ok(st[id].head <= 1600, id + ' head triangles ' + st[id].head + ' <= 1600');
      T.ok(st[id].wheel <= 300, id + ' wheel triangles ' + st[id].wheel);
      /* the head mesh is built around its own centre (our draw() places it at headAt) */
      var b = p.head.bounds;
      T.ok(Math.abs(b.center[1]) < 0.4 && b.radius < 1.1, id + ' head centred: ' + b.center.map(function (v) { return v.toFixed(2); }));
      var bb = p.body.bounds;
      T.ok(bb.min[1] > -0.05 && bb.max[1] < 2.0 && bb.max[2] < 1.8 && bb.min[2] > -1.9, id + ' body fits the kart: ' + bb.min.map(function (v) { return v.toFixed(2); }) + ' / ' + bb.max.map(function (v) { return v.toFixed(2); }));
      var cb = p.bodyCheer.bounds;
      T.ok(cb.max[1] > bb.max[1] + 0.5, id + ' arms go up when cheering');
    });
    T.ok(SR.models.has('kart'), 'generic kart for unknown racers');
    T.eq(R.warnings.length, 0, 'no render warnings: ' + R.warnings.join('; '));
  });

  T.test('models: every gadget and world model builds a real mesh (no fallback balls)', function () {
    var SR = loadAll(), R = SR.render;
    ['lunchbox', 'berry', 'melon', 'puddle', 'whoopee', 'bubble', 'bee', 'bee-one', 'honk-ring', 'rescue-bubble'].forEach(function (id) {
      T.ok(SR.models.has(id), id + ' registered');
      var m = R.modelMesh(id);
      T.ok(m && !m.fallback && m.tris > 20, id + ' mesh: ' + (m && m.tris) + ' tris');
      T.ok(m.tris < 3000, id + ' is cheap: ' + m.tris);
    });
    T.ok(SR.models.has('melon-target'), 'melon-target registered (items.js melonMark)');
    /* honk ring: items.js scales it to radius / 3.5, so the yellow ring must sit at ~3.5 m */
    var hb = R.modelMesh('honk-ring').bounds;
    T.ok(hb.max[0] > 3.4 && hb.max[0] < 4.3, 'honk ring radius ~3.5 at scale 1: ' + hb.max[0].toFixed(2));
    /* melon-target draws its rings itself, sized to the splash radius */
    var G = fakeG(SR), def = SR.models.get('melon-target');
    T.ok(def.draw(G, { data: { radius: 5, u: 0.5 } }, { x: 1, y: 0, z: 2 }, null, { time: 1 }) === true, 'melon-target draws itself');
    T.ok(G.sprites.some(function (s) { return s.ground && Math.abs(s.size - 10) < 1; }), 'ring matches the 5 m splash');
    T.eq(R.warnings.length, 0, 'no render warnings: ' + R.warnings.join('; '));
  });

  T.test('models: pose hook turns the head into corners, bounces on landing, cheers and wiggles at the finish', function () {
    var SR = loadAll(), R = SR.render;
    var race = T.race({ track: 'grove', seed: 4, countdown: 0, players: [{ racer: 'capy' }] });
    var k = race.humans[0], def = SR.models.get('kart:capy');
    function pose(t, dt) { var p = R.kartPose(k, 1, t, dt, {}); def.pose(k, p, { time: t, dt: dt, race: race, R: R }); return p; }
    SR.sim.run(race, 1, function () { return [{ gas: 1 }]; });
    k.steer = 1;                                                     /* steering right */
    var p; for (var i = 0; i < 40; i++) p = pose(1 + i / 60, 1 / 60);
    T.ok(p.hy < -0.25, 'head looks right (negative yaw) when steering right: ' + p.hy.toFixed(2));
    T.ok(p.hr > 0.05, 'head leans into the turn: ' + p.hr.toFixed(2));
    k.steer = -1;
    for (i = 0; i < 40; i++) p = pose(2 + i / 60, 1 / 60);
    T.ok(p.hy > 0.25, 'head looks left when steering left: ' + p.hy.toFixed(2));
    T.ok(!p.cheer, 'no cheering mid-race');
    /* landing bounce */
    k.steer = 0; k.grounded = false; k.airT = 0.8; pose(3, 1 / 60); k.grounded = true;
    var minHb = 0; for (i = 0; i < 30; i++) { p = pose(3 + i / 60, 1 / 60); minHb = Math.min(minHb, p.hb); }
    T.ok(minHb < -0.05, 'head dips on landing: ' + minHb.toFixed(3));
    for (i = 0; i < 120; i++) p = pose(4 + i / 60, 1 / 60);
    T.ok(Math.abs(p.hb) < 0.02, 'and springs back: ' + p.hb.toFixed(3));
    /* dizzy: the head wobbles around */
    k.fx.dizzy = 2; var hrs = [];
    for (i = 0; i < 60; i++) { p = pose(6 + i / 60, 1 / 60); hrs.push(p.hr); }
    T.ok(Math.max.apply(null, hrs) - Math.min.apply(null, hrs) > 0.3, 'dizzy head wobbles');
    k.fx.dizzy = 0;
    /* launched: arms up */
    k.fx.launch = 1; p = pose(8, 1 / 60); T.ok(p.cheer, 'arms up while flying'); k.fx.launch = 0;
    /* finish: arms up + victory wiggle */
    k.finished = true; var rolls = [];
    for (i = 0; i < 90; i++) { p = pose(10 + i / 60, 1 / 60); rolls.push(p.hr); }
    T.ok(p.cheer, 'arms up after the finish');
    T.ok(Math.max.apply(null, rolls) - Math.min.apply(null, rolls) > 0.4, 'victory wiggle');
    ['hy', 'hp', 'hr', 'hb', 'x', 'y', 'z', 'roll'].forEach(function (f) { T.ok(isFinite(p[f]), f + ' finite'); });
  });

  T.test('models: draw hook draws body (or cheer body) + head at its own matrix + 4 wheels (+ flap), and hides per view', function () {
    var SR = loadAll(), R = SR.render, m4 = SR.gl.m4;
    var race = T.race({ track: 'grove', seed: 4, countdown: 0, players: [{ racer: 'boss' }] });
    var k = race.humans[0], parts = R.kartParts('boss'), def = parts.def, G = fakeG(SR);
    var p = R.kartPose(k, 1, 1, 1 / 60, {});
    def.pose(k, p, { time: 1, dt: 1 / 60, race: race, R: R });
    p.matrix = m4.fromTRS(m4.create(), [p.x, p.y, p.z], [p.pitch, p.yaw, p.roll], [p.sx, p.sy, p.sz]);
    var done = def.draw(G, k, p, parts, { time: 1, dt: 1 / 60, race: race, R: R });
    T.ok(done === true, 'replaces the default draw');
    /* the streaming back piece (cape, scarf tails...) is one more draw when the racer has one */
    var nDraw = 6 + (parts.flap ? 1 : 0);
    T.eq(G.calls.length, nDraw, 'body + head + 4 wheels' + (parts.flap ? ' + flap' : ''));
    if (parts.flap) T.ok(G.calls.some(function (c) { return c.mesh === parts.flap; }), 'flap drawn');
    T.ok(G.calls[0].mesh === parts.body && G.calls[1].mesh === parts.head, 'body then head');
    var hp = [G.calls[1].M[12], G.calls[1].M[13], G.calls[1].M[14]], want = m4.transformPoint([0, 0, 0], p.matrix, parts.headAt);
    T.ok(Math.abs(hp[0] - want[0]) + Math.abs(hp[1] - want[1]) + Math.abs(hp[2] - want[2]) < 0.05, 'head drawn at headAt');
    p.cheer = true; G.calls.length = 0;
    def.draw(G, k, p, parts, { time: 1, dt: 1 / 60, race: race, R: R });
    T.ok(G.calls[0].mesh === parts.bodyCheer, 'cheer body when cheering');
    /* a camera right behind another kart: that kart is hidden in that view only (a big
     * half-transparent kart smeared over the screen read as a ghost), drawn solid in the other */
    var other = race.karts[(k.idx + 1) % 8], po = R.kartPose(other, 1, 1, 1 / 60, {});
    def.pose(other, po, { time: 1, dt: 1 / 60, race: race, R: R });
    po.matrix = m4.fromTRS(m4.create(), [po.x, po.y, po.z], [0, po.yaw, 0], 1);
    var saveViews = R._views, saveCams = R.cams;
    R._views = [{ kart: k }, { kart: race.karts[(k.idx + 2) % 8] }];
    var fx = Math.sin(po.yaw), fz = Math.cos(po.yaw);
    R.cams = [{ eye: [po.x - fx * 2.5, 3, po.z - fz * 2.5], look: [po.x + fx * 5, 1.2, po.z + fz * 5], snap: false },
      { eye: [po.x - fx * 40, 3, po.z - fz * 40], look: [po.x, 1.2, po.z], snap: false }];
    G.calls.length = 0;
    def.draw(G, other, po, R.kartParts(other.racerId), { time: 1, dt: 1 / 60, race: race, R: R });
    R._views = saveViews; R.cams = saveCams;
    var nOther = 6 + (R.kartParts(other.racerId).flap ? 1 : 0);
    T.eq(G.calls.length, nOther, 'drawn in one view only');
    T.ok(G.calls.every(function (c) { return c.view === 1 && c.alpha === 1; }), 'hidden in the close view, solid in the far one');
  });

  T.test('fx: particle kinds, status looks and event reactions run against a fake renderer', function () {
    var SR = loadAll();
    ['splat', 'juice', 'foam', 'toot', 'honk', 'boing', 'stars', 'confetti', 'steam', 'clippings', 'seeds'].forEach(function (id) { T.ok(SR.fx.has(id), 'kind ' + id); });
    ['dust', 'puff', 'spark', 'flame', 'ring', 'bubbles', 'sparkle', 'splash', 'mud', 'driftSpark'].forEach(function (id) { T.ok(SR.fx.has(id), 'render kind still there: ' + id); });
    ['dizzy', 'wobble', 'shield', 'rescue', 'boost', 'drift', 'offroad', 'splash'].forEach(function (s) { T.ok(typeof SR.fx.status[s] === 'function', 'status ' + s); });
    var parts = [], bursts = [];
    var R = { particle: function (p) { parts.push(p); return p; }, burst: function (id) { bursts.push(id); var d = SR.fx.get(id); if (d && d.spawn) d.spawn(R, 0, 1, 0, {}); },
      shake: function () {}, quality: SR.render.quality, modelMesh: SR.render.modelMesh, kartParts: SR.render.kartParts, T: null };
    ['splat', 'juice', 'foam', 'toot', 'honk', 'boing'].forEach(function (id) { SR.fx.get(id).spawn(R, 0, 1, 0, {}); });
    T.ok(parts.length > 50, 'spawn functions made particles: ' + parts.length);
    T.ok(parts.every(function (p) { return isFinite(p.x + p.y + p.z + (p.vx || 0) + (p.vy || 0) + (p.vz || 0)) && p.life > 0; }), 'finite particles');
    var race = T.race({ track: 'grove', seed: 5, countdown: 0, players: [{ racer: 'dash' }] }), k = race.humans[0];
    function ev(type, f) { var e = { type: type, t: 0, race: race }; for (var key in f) e[key] = f[key]; return e; }
    T.eq(SR.fx.react(ev('hit', { kart: k, kind: 'launch', item: 'whoopee' }), R), false, 'keeps the built-in reaction too');
    T.ok(bursts.indexOf('toot') >= 0, 'whoopee toot');
    SR.fx.react(ev('itemUse', { kart: k, item: 'honker' }), R); T.ok(bursts.indexOf('honk') >= 0, 'honker shockwave');
    SR.fx.react(ev('statusEnd', { kart: k, kind: 'squash' }), R); T.ok(bursts.indexOf('boing') >= 0, 'boing');
    SR.fx.react(ev('entityDespawn', { entity: { model: 'melon', x: 1, y: 0, z: 2 }, reason: 'splash' }), R); T.ok(bursts.indexOf('juice') >= 0, 'melon splash');
    /* status looks with a fake G */
    var G = fakeG(SR), m4 = SR.gl.m4, pose = SR.render.kartPose(k, 1, 1, 1 / 60, {});
    pose.matrix = m4.fromTRS(m4.create(), [pose.x, pose.y, pose.z], [0, pose.yaw, 0], 1); pose.head = [pose.x, 2, pose.z];
    var ctx = { time: 1, dt: 1 / 60, alpha: 1, race: race, R: R };
    k.fx.shield = 5; k.drift.stage = 2; k.boostSource = 'soda'; k.zone = { effect: 'splash' };
    Object.keys(SR.fx.status).forEach(function (s) { SR.fx.status[s](G, k, pose, ctx); });
    T.ok(G.sprites.length > 10 && G.calls.length >= 4, 'status looks drew sprites (' + G.sprites.length + ') and meshes (' + G.calls.length + ')');
    T.ok(G.sprites.every(function (s) { return isFinite(s.x + s.y + s.z + s.size); }), 'finite sprites');
  });

  T.test('fx: speech bubbles replace render.say, keep its contract and emit the say event', function () {
    var SR = loadAll(), R = SR.render;
    var race = T.race({ track: 'grove', seed: 6, countdown: 0, players: [{ racer: 'momo' }] }), k = race.humans[0];
    T.ok(SR.fx.installSay(), 'installed');
    T.ok(R.say === SR.fx.say && typeof R._builtinSay === 'function', 'render.say swapped, original kept');
    T.ok(!SR.fx.installSay(), 'installing twice is a no-op');
    var said = [], off = SR.events.on('say', function (e) { said.push(e); });
    R.say(k, 'Splat!', { force: true });
    R.say(k, 'Hey!');                                            /* < 0.6 s later, not forced: skipped */
    R.say(k, 'Wheee!', { force: true });
    off();
    T.eq(said.length, 2, 'two bubbles popped');
    T.ok(said[0].kart === k && said[0].text === 'Splat!' && said[1].text === 'Wheee!', 'say payload');
  });

  T.test('fx: the screen overlay paints juice, bees and boost only when something is going on', function () {
    var SR = loadAll();
    var race = T.race({ track: 'grove', seed: 7, countdown: 0, players: [{ racer: 'coincat' }] }), k = race.humans[0];
    SR.game = SR.game || {}; var saveRace = SR.game.race; SR.game.race = race;
    var rect = { x: 0, y: 0, w: 640, h: 360 };
    SR.sim.run(race, 2, function () { return [{ gas: 1 }]; });
    var c = fake2d();
    SR.fx.drawOverlay(c, rect, k, 2);
    T.eq(c.log.calls, 0, 'idle: draws nothing');
    ['berry', 'melon', 'puddle', 'whoopee'].forEach(function (item) {
      k.lastHit = { t: race.t - 0.5, kind: 'spin', source: -1, item: item };
      c = fake2d(); SR.fx.drawOverlay(c, rect, k, 2.5);
      T.ok(c.log.calls > 10, item + ' overlay drawn (' + c.log.calls + ' calls)');
      T.eq(c.globalAlpha, 1, item + ' leaves globalAlpha at 1');
    });
    k.lastHit = { t: race.t - 5, kind: 'spin', source: -1, item: 'berry' };
    c = fake2d(); SR.fx.drawOverlay(c, rect, k, 3); T.eq(c.log.calls, 0, 'old splat has dripped away');
    k.fx.wobble = 2; c = fake2d(); SR.fx.drawOverlay(c, rect, k, 3); T.ok(c.log.calls > 20, 'bees cross the screen'); k.fx.wobble = 0;
    k.fx.boost = 1; k.boostSource = 'soda'; c = fake2d(); SR.fx.drawOverlay(c, rect, k, 3); T.ok(c.log.calls > 40, 'speed lines + foam'); k.fx.boost = 0;
    SR.game.race = saveRace;
  });

  T.test('models: portraits need a browser and say so quietly in Node', function () {
    var SR = loadAll();
    T.eq(SR.models.portrait('capy', 128), null, 'no canvas in Node');
    T.eq(SR.models.portraitURL('nobody', 128), null, 'unknown racer');
  });
};
