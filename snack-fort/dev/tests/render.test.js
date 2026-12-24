/* render.js in Node: the real SR.gl, mesh, models, sim and nav run on a pretend WebGL context, so camera, ribbon, cutaway, events and
 * draw budgets are the real thing. Only the pixels are missing (those were checked with screenshots). */
'use strict';
module.exports = function (T) {
  /* ---------------- a pretend browser ---------------- */
  var made = 0, sub = null;
  function anything(over) { return new Proxy(over || {}, { get: function (o, k) { if (k in o) return o[k]; if (typeof k === 'symbol') return undefined; if (/^[A-Z0-9_]+$/.test(k)) return k.length; return function () { return over.self; }; }, set: function (o, k, v) { o[k] = v; return true; } }); }
  function ctx2d(cv) { var o = { canvas: cv, measureText: function (s) { return { width: String(s).length * 20 }; }, createLinearGradient: function () { return { addColorStop: function () {} }; }, createRadialGradient: function () { return { addColorStop: function () {} }; }, getImageData: function (x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; }, createImageData: function (w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; } }; return anything(o); }
  function webgl(cv) { var o = { canvas: cv, getShaderParameter: function () { return true; }, getProgramParameter: function (p, k) { return k === o.ACTIVE_UNIFORMS ? 0 : true; }, ACTIVE_UNIFORMS: 7777, getError: function () { return 0; }, getExtension: function () { return null; }, getParameter: function () { return 4096; }, isContextLost: function () { return false; }, bufferSubData: function (t, off, d) { sub = d; } };
    ['createBuffer', 'createTexture', 'createProgram', 'createShader', 'createFramebuffer', 'createRenderbuffer', 'getUniformLocation'].forEach(function (k) { o[k] = function () { return { n: ++made }; }; }); return anything(o); }
  function canvas(w, h) { var c = { width: w || 300, height: h || 150, clientWidth: 1280, clientHeight: 720, style: {}, addEventListener: function () {}, getBoundingClientRect: function () { return { left: 0, top: 0, width: 1280, height: 720 }; } }, c2 = null, c3 = null; c.getContext = function (t) { return t === '2d' ? c2 || (c2 = ctx2d(c)) : c3 || (c3 = webgl(c)); }; return c; }
  var keep = { document: globalThis.document, window: globalThis.window };
  globalThis.document = { createElement: function () { return canvas(); }, body: { appendChild: function () {} }, addEventListener: function () {}, documentElement: {} };
  globalThis.window = globalThis; if (!globalThis.addEventListener) globalThis.addEventListener = function () {};
  ['../snack-rally/gl.js', 'mesh.js', 'models.js', 'render.js'].forEach(T.load);
  var SF = T.SF, R = SF.render, G = globalThis.SR.gl, g = SF.grid, I = SF.I, log = [], time = 0;
  var mine = 0, started = R.init(canvas(1280, 720), canvas(1280, 720)); R.setQuality(2);
  var draw = G.draw; G.draw = function (m, a, o) { log.push(m.name); if (/^(sea|foam|beach|decor|flowers|far|clouds|duck|ribbon|cage|soft|away|ghost|p-)/.test(m.name)) mine += (m.count || 0) / 3; if (m.name === 'ribbon' && sub) ribbon = Float32Array.from(sub); return draw.apply(G, arguments); }; var ribbon = null;
  function wall(f, x0, z0, x1, z1, y1) { for (var y = 0; y <= (y1 || 0); y++) for (var x = x0; x <= x1; x++) for (var z = z0; z <= z1; z++) { var r = g.place(f, 'block', x, y, z, 0, 0); T.ok(r.ok, 'wall ' + [x, y, z] + ' ' + r.why); } }
  function info(f, state, S) { return { S: S || null, B: null, state: state || 'day', dt: 1 / 60, time: time, alpha: 1, ribbons: [], replay: null, fort: f }; }
  function go(i, n, each) { for (var k = 0; k < n; k++) { time += 1 / 60; i.time = time; log.length = 0; mine = 0; if (i.S && i.S.mode) { SF.sim.step(i.S, i.inputs || [null, null]); i.S.events.forEach(function (e) { SF.events.emit(e.type, e); }); } R.frame(i); if (each) each(k); } }
  function insideWall(f, p) { var x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]); return SF.inside(x, y, z) && !!g.solid(f, x, y, z); }
  function centres() { var a = [], i; if (ribbon) for (i = 0; i + 84 <= ribbon.length; i += 84) a.push([(ribbon[i] + ribbon[i + 28]) / 2, (ribbon[i + 1] + ribbon[i + 29]) / 2, (ribbon[i + 2] + ribbon[i + 30]) / 2]); return a; }

  T.test('it starts, and draws the whole island with a fort', function () {
    T.eq(started, true); var f = SF.dev.build('castle'); R.setFort(f); go(info(f), 5);
    ['sea', 'beach', 'decor', 'capy'].forEach(function (n) { if (n !== 'capy') T.ok(log.indexOf(n) >= 0, n + ' was not drawn: ' + log.join()); }); T.ok(log.filter(function (n) { return /^chunk/.test(n); }).length >= 4);
  });

  T.test('camera: limits hold, turns are eased, the eye is never inside a piece', function () {
    var f = SF.dev.build('bigCastle'), r = new SF.RNG(5), i = info(f), n = 0, p = null, big = 0; R.setFort(f); R.focus(12, 1, 12); R.snap(); go(i, 60);
    var y0 = R.cam.yaw; R.turn(1); T.near(Math.abs(R.cam.yaw - y0), Math.PI / 4, 1e-6, 'one turn'); go(i, 1); var q = R.camera.pos.slice(); go(i, 1); T.ok(Math.hypot(R.camera.pos[0] - q[0], R.camera.pos[2] - q[2]) < 2, 'the turn jumps');
    for (var k = 0; k < 90; k++) {
      R.orbit(r.range(-1.5, 1.5), r.range(-1, 1)); R.zoom(r.range(0.4, 2)); R.focus(r.range(2, 22), r.range(0, 4), r.range(2, 22));
      T.ok(R.cam.pitch >= 25 * Math.PI / 180 - 1e-6 && R.cam.pitch <= 75 * Math.PI / 180 + 1e-6, 'pitch ' + R.cam.pitch); T.ok(R.cam.dist >= 7 - 1e-6 && R.cam.dist <= 30 + 1e-6, 'dist ' + R.cam.dist);
      go(i, 14, function () { var e = R.camera.pos; n++; if (insideWall(f, e)) T.fail('eye in a piece at ' + e); T.ok(e[1] > 0.3, 'eye under the lawn'); if (p) big = Math.max(big, Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2])); p = e.slice(); });
    }
    /* a calm look round: one slow circle, as a child does it. Whatever the camera dodges, it may never lurch */
    [[0.9, 17], [0.5, 12], [0.7, 24]].forEach(function (v) { R.cam.pitch = v[0]; R.cam.dist = v[1]; R.focus(12, 1, 12); R.snap(); go(i, 90); p = null; var worst = 0; go(i, 360, function () { R.orbit(Math.PI / 180, 0); var e = R.camera.pos; if (insideWall(f, e)) T.fail('eye in a piece at ' + e); if (p) worst = Math.max(worst, Math.hypot(e[0] - p[0], e[1] - p[1], e[2] - p[2])); p = e.slice(); }); T.log('slow circle, dist ' + v[1] + ': largest step ' + worst.toFixed(2)); T.ok(worst < v[1] * 0.0175 * 2 + 0.12, 'the camera lurches ' + worst); });
  });

  T.test('pick and project agree: tapping where a block is drawn finds that block', function () {
    var f = g.create(); f.yard = 2; wall(f, 6, 6, 6, 6, 2); wall(f, 15, 9, 15, 9); wall(f, 9, 17, 9, 17, 1); R.setFort(f); R.focus(12, 0, 12); R.snap(); go(info(f), 90);
    [[6, 2, 6], [15, 0, 9], [9, 1, 17]].forEach(function (c) { var p = R.project(c[0] + 0.5, c[1] + 1, c[2] + 0.5), h = R.pick(p.x, p.y); T.ok(h, 'nothing hit'); T.eq([h.x, h.y, h.z, h.f].join(), c.concat(2).join()); });
  });

  T.test('ribbon: from the bush to the stand, along the open cells, and it glides to a new route', function () {
    var f = g.create(); f.yard = 2; R.setFort(f); var i = info(f); i.ribbons = [SF.nav.ribbon(f, 0)]; go(i, 200);
    var a = centres(), s = SF.XYZ(f.stand), e = a[a.length - 1], b = SF.GATES[0].bush; T.ok(a.length > 60, 'no ribbon'); T.ok(Math.hypot(a[0][0] - b[0], a[0][2] - b[1]) < 1.2, 'starts at ' + a[0]); T.ok(Math.hypot(e[0] - s[0] - 0.5, e[2] - s[2] - 0.5) < 1.6, 'ends at ' + e);
    wall(f, 8, 5, 8, 18, 1); R.changed(); i.ribbons = [SF.nav.ribbon(f, 0)]; var prev = a, worst = 0;
    go(i, 240, function () { var c = centres(); for (var k = 0; k < Math.min(c.length, prev.length); k++) worst = Math.max(worst, Math.hypot(c[k][0] - prev[k][0], c[k][2] - prev[k][2])); prev = c; });
    T.ok(worst > 0.05 && worst < 1.6, 'largest step while re-routing ' + worst); var bad = prev.filter(function (p) { return I(Math.floor(p[0]), 0, Math.floor(p[2])) !== f.stand && insideWall(f, [p[0], 0.5, p[2]]); }).length;      /* the curl over the cupcakes is allowed */
    T.ok(bad === 0, bad + ' of ' + prev.length + ' points run through the wall');
    T.ok(prev.some(function (p) { return p[2] < 5.2 || p[2] > 18.8; }), 'it did not go round the wall'); i.ribbons = []; go(i, 120); T.ok(log.indexOf('ribbon') < 0, 'a closed gate still smells');
  });

  function night(f, n, over) { var S = SF.sim.create({ mode: 'night', fort: f, night: n || 1, seed: 2, players: 1, quiet: true }), s = { heroes: S.heroes, raiders: [], t: 0, night: n || 1, toys: {}, doors: {}, pushed: [] }; for (var k in over || {}) s[k] = over[k]; return info(f, 'night', s); }
  function ghostsOver(f, x, z) { var n = 0; for (var y = 1; y < SF.H; y++) if (f.id[I(x, y, z)] && R.ghosted(x, y, z)) n++; return n; }

  T.test('see-through: the roof over Capy is ghost at night, by day the whole fort shows', function () {
    var f = SF.dev.build('house6'); R.reset(); R.setFort(f); R.setNight(1, 0); var i = night(f), h = i.S.heroes[0], x = Math.floor(h.x), z = Math.floor(h.z), flips = 0, was;
    go(i, 90); T.ok(ghostsOver(f, x, z) > 0, 'the roof over him is solid'); T.eq(R.cut, null, 'R.cut is only what the player asked for');
    was = true; go(i, 200, function () { var o = ghostsOver(f, x, z) > 0; if (o !== was) { flips++; was = o; } }); T.eq(flips, 0, 'flicker');
    var c = SF.XYZ(f.stand); T.ok(!R.ghosted(c[0], c[1], c[2]), 'the stand is never ghost');
    R.setNight(0, 0); var d = info(f); go(d, 30); T.eq(ghostsOver(f, x, z), 0, 'ghosts by day');
  });

  T.test('see-through: a house only a cheetah is in opens for him, and shuts once he is gone', function () {
    var f = g.create(); f.yard = 2; function hut(x0, z0) { for (var x = x0; x < x0 + 5; x++) for (var z = z0; z < z0 + 5; z++) { var edge = x === x0 || z === z0 || x === x0 + 4 || z === z0 + 4; if (edge) wall(f, x, z, x, z, 1); T.ok(g.place(f, 'block', x, 2, z, 0, 1).ok); } }
    hut(4, 4); hut(16, 4); R.reset(); R.setFort(f); R.setNight(1, 0); var r = { uid: 9, kind: 'tiptoe', x: 18.5, y: 0, z: 6.5, ox: 18.5, oy: 0, oz: 6.5, h: 0, act: 'walk', actT: 0, stars: [], need: 2, used: {}, going: null, mood: 1 }, i = night(f, 1, { raiders: [r] }), h = i.S.heroes[0];
    h.x = h.ox = 12.5; h.z = h.oz = 20.5; go(i, 90); T.ok(R.ghosted(18, 2, 6), 'his house is shut'); T.ok(!R.ghosted(6, 2, 6), 'an empty house is open');
    r.x = r.ox = 12.5; r.z = r.oz = 17.5; go(i, 30); T.ok(R.ghosted(18, 2, 6), 'it shuts at once, so a doorway would strobe'); go(i, 240); T.ok(!R.ghosted(18, 2, 6), 'it never shuts'); R.setNight(0, 0);
  });

  T.test('framing: people are big enough at 1280x720', function () {
    var f = SF.dev.build('house6'), w = G.cssWidth, hh = G.cssHeight; R.reset(); R.setFort(f); R.setNight(1, 0); var i = night(f), h = i.S.heroes[0];
    function px() { var a = R.project(h.x, h.y, h.z), b = R.project(h.x, h.y + 1, h.z); return Math.hypot(a.x - b.x, a.y - b.y); }
    go(i, 400); T.log('night: eye ' + R.camera.eyeDist.toFixed(1) + ', one cell up is ' + px().toFixed(0) + ' px'); T.ok(R.camera.eyeDist > 7 && R.camera.eyeDist < 12.8, 'night distance ' + R.camera.eyeDist); R.setNight(0, 0);
    T.ok(px() >= 60, 'one cell is only ' + px() + ' px high'); T.ok(w === 1280 && hh === 720);
  });

  T.test('quality: a slow machine steps down, a screen that is simply 30 Hz does not, a good one climbs back', function () {
    var W = R.watch, k; W.reset(); for (k = 0; k < 40; k++) W.step(400); T.ok(R.stats.quality < 2, 'pictures of 400 ms were ignored');
    W.reset(); for (k = 0; k < 400; k++) W.step(33.4); T.eq(R.stats.quality, 2, 'a 30 Hz screen lost quality for nothing'); for (k = 0; k < 400; k++) W.step(33.4); T.eq(R.stats.quality, 2, 'and stays put');
    W.reset(); for (k = 0; k < 200 && R.stats.quality === 2; k++) W.step(28); T.eq(R.stats.quality, 1); for (k = 0; k < 1500; k++) W.step(16.6); T.eq(R.stats.quality, 2, 'never climbs back'); R.setQuality(2);
  });

  T.test('a digger is drawn on the lawn, not under it, and the first pair of a chain says 2', function () {
    var f = SF.dev.build('nothing'), X = SF.models, keep = X.raider, low = 9, seen = 0; R.reset(); R.setFort(f); R.setNight(1, 0);
    X.raider = function (G2, kind, p) { low = Math.min(low, p.y); seen++; return keep.apply(this, arguments); };
    try { var r = { uid: 4, kind: 'digger', x: 9.5, y: -0.95, z: 9.5, ox: 9.5, oy: -0.95, oz: 9.5, h: 0, act: 'dig', actT: 0.4, actD: 2, stars: [], need: 3, used: {}, going: null, mood: 1 }; go(night(f, 1, { raiders: [r] }), 30); } finally { X.raider = keep; R.setNight(0, 0); }
    T.ok(seen > 0, 'not drawn'); T.ok(low >= 0, 'drawn at ' + low);
  });

  T.test('the mesh follows a fort nobody reported (a push at night)', function () {
    var f = SF.dev.build('starterHouse'), i = info(f), k; R.setFort(f); go(i, 5); for (k = 0; k < SF.N; k++) if (f.id[k] === SF.P.block.n) break; var c = SF.XYZ(k); T.ok(g.remove(f, c[0], c[1], c[2]).ok !== false); T.eq(f.id[k], 0); go(i, 12);
    var got = SF.mesh._.chunks().map(function (m) { return m.count; }).join(); SF.mesh.setFort(f, true); T.eq(got, SF.mesh._.chunks().map(function (m) { return m.count; }).join(), 'the mesh is stale');
  });

  T.test('whole nights with every raider: no event breaks it, budgets hold', function () {
    var seen = {}, off = SF.events.on('*', function (e, t) { seen[t] = (seen[t] || 0) + 1; }), most = 0, tris = 0, own = 0; R.setNight(1, 0);
    ['house6', 'castle', 'corridorMix', 'maze', 'nothing', 'sealed', 'bigCastle'].forEach(function (name, n) {
      var f = SF.dev.build(name); R.setFort(f); var S = SF.sim.create({ mode: 'night', fort: f, night: 14, seed: 11 + n, players: 2, list: ['tiptoe', 'springs', 'climber', 'digger', 'boss', 'tiptoe', 'springs', 'digger'] }), i = info(f, 'night', S);
      i.inputs = [{ mx: 0, mz: 0, hunt: null }, { mx: 0, mz: 0, hunt: null }]; go(i, 60 * 45, function (k) { if (k % 60 === 0) { var r = S.raiders[(k / 60) % Math.max(1, S.raiders.length)]; if (r && r.going !== 'gone') i.inputs[0].hunt = r.uid; } most = Math.max(most, R.stats.draws); tris = Math.max(tris, R.stats.tris); own = Math.max(own, mine); });
    });
    off(); T.log('most draws ' + most + ', most triangles ' + tris + ' (contract 150000; mesh.js and models.js own most of them), of which render.js, without outlines ' + Math.round(own) + ', events ' + Object.keys(seen).join(' ')); T.ok(most <= 100, most + ' draws'); T.ok(tris <= 150000, tris + ' triangles in a night'); T.ok(own > 1000 && own <= 20000, own + ' triangles in the scenery');
    ['toy', 'star', 'fly', 'push', 'grab', 'pillow', 'door', 'chain', 'gone'].forEach(function (t) { T.ok(seen[t], 'never happened: ' + t); });
  });

  T.test('tapping a raider finds him, a sleeping one is left alone', function () {
    var f = g.create(); R.setFort(f); var S = SF.sim.create({ mode: 'night', fort: f, night: 2, seed: 3, players: 1, list: ['tiptoe'] }), i = info(f, 'night', S); var r = null, k, b;
    go(i, 1); R.cam.yaw = -Math.PI / 2; R.cam.dist = 11; R.snap();      /* look from his gate towards the stand: he starts behind the camera */
    for (k = 0; k < 600 && !R.badges.length; k++) go(i, 1); r = S.raiders[0]; b = R.badges[0]; T.ok(r && b, 'no badge for a raider outside the picture'); T.ok(b.x > 0 && b.x < 1280 && b.y > 0 && b.y < 720, 'badge off the screen'); T.eq(R.pickRaider(b.x, b.y, S), r.uid, 'his badge');
    for (k = 0; k < 1200 && !(p && p.visible && p.y < 600 && !R.badges.length); k++) { go(i, 1); var p = R.project(r.x, r.y + 0.5, r.z); } T.ok(p.visible, 'he never came into view');
    T.eq(R.pickRaider(p.x + 12, p.y - 9, S), r.uid); T.eq(R.pickRaider(p.x + (p.x < 640 ? 300 : -300), p.y, S), null); var act = r.act; r.act = 'sleep'; T.eq(R.pickRaider(p.x, p.y, S), null); r.act = act; R.setNight(0, 0);
  });

  T.test('photo gives a framed picture and leaves the game view as it was', function () {
    var f = SF.dev.build('castle'), i = info(f); R.setFort(f); i.ribbons = [SF.nav.ribbon(f, 0)]; go(i, 60); var c = [R.cam.yaw, R.cam.pitch, R.cam.dist].join(); log.length = 0; var p = R.photo(); T.ok(p.width > 1000 && p.height > 800); T.ok(log.indexOf('ribbon') < 0, 'ribbon in the photo'); T.eq([R.cam.yaw, R.cam.pitch, R.cam.dist].join(), c); go(i, 2); T.ok(log.indexOf('ribbon') >= 0, 'ribbon is gone after the photo');
    globalThis.document = keep.document; globalThis.window = keep.window; if (keep.document === undefined) delete globalThis.document; if (keep.window === undefined) delete globalThis.window;
  });
};
