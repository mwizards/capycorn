/* mesh.js in Node: the real SR.gl builder runs without a canvas, so chunks, light, picking and budgets are the real thing. */
'use strict';
module.exports = function (T) {
  T.load('../snack-rally/gl.js'); T.load('mesh.js'); if (require('fs').existsSync(require('path').join(__dirname, '../../models.js'))) T.load('models.js');
  var SF = T.SF, M = SF.mesh, g = SF.grid, I = SF.I;
  M.init(globalThis.SR.gl);
  function empty(yard) { var f = g.create(); f.yard = yard == null ? 2 : yard; return f; }
  function put(f, id, x, y, z, rot, col) { var r = g.place(f, id, x, y, z, rot || 0, col || 0); T.ok(r.ok, 'could not place ' + id + ' at ' + [x, y, z] + ': ' + r.why); return r; }
  function box(f, id, x0, y0, z0, x1, y1, z1, col) { for (var y = y0; y <= y1; y++) for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) put(f, id, x, y, z, 0, col); }
  function dir(a, b) { var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]); return { o: a.slice(), aim: b, d: [d[0] / l, d[1] / l, d[2] / l] }; }
  function drain() { for (var n = 0; !M.idle(); n++) { M.flush(-1); if (n > 60) T.fail('the work list never ends'); } return n; }
  function snap() { return M._.chunks().concat(M._.patches()).map(function (m) { return m.data; }); }
  function hut(f) { box(f, 'block', 8, 0, 14, 12, 0, 14); box(f, 'block', 8, 0, 18, 12, 0, 18); box(f, 'block', 8, 0, 15, 8, 0, 17); put(f, 'block', 12, 0, 15); put(f, 'block', 12, 0, 17); put(f, 'door', 12, 0, 16); }

  T.test('pick: 6000 random rays agree with a brute force search over every block', function () {
    var f = empty(), r = new SF.RNG(7), list = [], k, n = 0, hits = 0;
    for (k = 0; k < 900; k++) { var x = r.int(4, 19), z = r.int(4, 19), y = r.int(0, 5); if (g.place(f, 'block', x, y, z, 0, 0).ok) list.push([x, y, z]); }
    list.push(SF.XYZ(f.stand)); M.setFort(f);
    for (k = 0; k < 6000; k++) {
      var a = [12 + r.range(-26, 26), r.range(6, 24), 12 + r.range(-26, 26)], ray = dir(a, [r.range(-1, 25), r.range(0, 5), r.range(-1, 25)]), best = 1e9, bi = null, bf = -1;
      list.forEach(function (p) { var lo = -1e9, hi = 1e9, fa = -1; for (var i = 0; i < 3; i++) { var u = (p[i] - ray.o[i]) / ray.d[i], v = (p[i] + 1 - ray.o[i]) / ray.d[i]; if (Math.min(u, v) > lo) { lo = Math.min(u, v); fa = i * 2 + (ray.d[i] > 0 ? 1 : 0); } hi = Math.min(hi, Math.max(u, v)); } if (hi >= lo && lo > 0 && lo < best) { best = lo; bi = p; bf = fa; } });
      if (a[0] > 0 && a[0] < 24 && a[2] > 0 && a[2] < 24 && a[1] < 6 && f.id[I(Math.floor(a[0]), Math.floor(a[1]), Math.floor(a[2]))]) continue;
      var t = -ray.o[1] / ray.d[1], gx = ray.o[0] + ray.d[0] * t, gz = ray.o[2] + ray.d[2] * t, want = 'null';
      if (bi && best < t) want = bi.concat(bf).join(); else if (gx >= 0 && gz >= 0 && gx < 24 && gz < 24) want = [Math.floor(gx), -1, Math.floor(gz), 2].join();
      var h = M.pick(ray), got = h ? [h.x, h.y, h.z, h.f].join() : 'null'; n++; if (h && h.y >= 0) hits++;
      T.eq(got, want, 'ray ' + JSON.stringify(ray)); if (h && h.y >= 0) T.near(h.t, best, 1e-6, 'distance');
    }
    T.ok(hits > 1500, 'only ' + hits + ' rays hit a block');
  });

  T.test('pick: a tap on a thin toy answers with the toy, a tap beside it goes through', function () {
    var f = empty(); put(f, 'tramp', 10, 0, 16); put(f, 'honey', 14, 0, 16); put(f, 'rug', 16, 0, 16); box(f, 'block', 8, 0, 19, 9, 0, 19); put(f, 'soap', 8, 1, 19); M.setFort(f);
    [[10, 0, 16], [14, 0, 16], [16, 0, 16], [8, 1, 19]].forEach(function (c) {
      for (var a = 0; a < 6.2; a += 0.5) { var h = M.pick(dir([c[0] + 0.5 + Math.sin(a) * 9, c[1] + 11, c[2] + 0.5 + Math.cos(a) * 9], [c[0] + 0.5, c[1] + 0.05, c[2] + 0.5])); T.eq([h.x, h.y, h.z, h.f].join(), c.concat(2).join()); T.eq([h.px, h.py, h.pz].join(), [c[0], c[1] + 1, c[2]].join()); }
    });
    var h = M.pick(dir([2, 0.7, 16.5], [20, 0.5, 16.5])); T.ok(!h || h.x !== 10, 'a ray above the trampoline must not hit it');
    h = M.pick(dir([10.5, 6, 10], [10.5, 0, 17.5])); T.eq([h.x, h.y, h.z].join(), '10,-1,17', 'lawn behind the toy');
  });

  T.test('pick: doors are thin across their wall, fences are low, ramps are slopes', function () {
    var f = empty(); hut(f); put(f, 'fence', 16, 0, 16); put(f, 'ramp', 18, 0, 16, 0); M.setFort(f);
    T.eq(g.doorAxis(f, 12, 0, 16), 1, 'the wall of this door runs along z');
    var h = M.pick(dir([17.5, 0.75, 16.5], [12.5, 0.75, 16.5])); T.eq([h.x, h.y, h.z, h.f].join(), '12,0,16,0', 'door from the front, over the fence');
    h = M.pick({ o: [12.1, 5, 16.5], d: [0, -1, 0] }); T.eq([h.x, h.y].join(), '12,-1', 'beside the door leaf');
    h = M.pick({ o: [12.5, 5, 16.5], d: [0, -1, 0] }); T.eq([h.x, h.y, h.f].join(), '12,0,2', 'on top of the door leaf');
    h = M.pick({ o: [16.5, 5, 16.5], d: [0, -1, 0] }); T.near(h.t, 5 - 0.62, 1e-6, 'fence top');
    h = M.pick({ o: [18.25, 5, 16.5], d: [0, -1, 0] }); T.near(h.t, 4.75, 1e-6, 'low side of the ramp'); T.eq(h.f, 2);
    h = M.pick({ o: [18.9, 5, 16.5], d: [0, -1, 0] }); T.near(h.t, 4.1, 1e-6, 'high side of the ramp');
    h = M.pick({ o: [22, 0.5, 16.5], d: [-1, 0, 0] }); T.eq([h.x, h.f].join(), '18,0', 'back of the ramp');
  });

  T.test('pick: respects the level cut, maxT, the edge of the grid and an eye inside a block', function () {
    var f = empty(); box(f, 'block', 10, 0, 16, 10, 3, 16); M.setFort(f); var down = { o: [10.5, 9, 16.5], d: [0, -1, 0] };
    T.eq(M.pick(down).y, 3); M.setCut(1); T.eq(M.pick(down).y, 1); T.near(M.pick(down).t, 7, 1e-6); M.setCut(null); T.eq(M.pick(down).y, 3);
    T.eq(M.pick(down, 4), null); T.eq(M.pick({ o: [25.5, 9, 3], d: [0, -1, 0] }), null, 'outside the grid');
    var h = M.pick({ o: [10.5, 2.5, 16.5], d: [0, -1, 0] }); T.ok(h && h.y === 1, 'from inside a block the next one is hit');
    M.setHidden(new Set([I(10, 3, 16)])); T.eq(M.pick(down).y, 3, 'hidden (animated) pieces can still be picked'); M.setHidden(null); drain();
  });

  T.test('ray: a pixel goes out and comes back through cam.project', function () {
    var G = globalThis.SR.gl, cam = G.camera({ fov: 0.8 }), r = new SF.RNG(2), worst = 0; G.cssWidth = 1280; G.cssHeight = 720; if (!(cam.project([0, 0, 0]).x >= -1e9)) return T.log('project needs a canvas size: checked in the browser');
    cam.lookAt([3, 14, 30], [12, 0, 12]).update(1280 / 720);
    for (var k = 0; k < 50; k++) { var px = r.range(0, 1280), py = r.range(0, 720), ray = M.ray(cam, px, py), p = [0, 1, 2].map(function (i) { return ray.o[i] + ray.d[i] * 15; }), m = cam.viewProj, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15], x = ((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * 0.5 + 0.5) * 1280, y = (0.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * 0.5) * 720; worst = Math.max(worst, Math.hypot(x - px, y - py)); }
    T.ok(worst < 0.05, 'off by ' + worst + ' px');
  });

  T.test('sun: open lawn is lit, under a roof is dark, the shadow falls away from the sun', function () {
    var f = empty(); hut(f); for (var x = 8; x <= 12; x++) for (var z = 14; z <= 18; z++) put(f, 'roof', x, 1, z); M.setFort(f);
    T.eq(M.light(3.5, 0.5, 3.5)[1], 1); T.ok(M.light(10.5, 0.5, 16.5)[1] < 0.05, 'room under a roof'); T.eq(M.light(10.5, 2.5, 16.5)[1], 1, 'on the roof');
    T.ok(M.light(7.5, 0.5, 13.5)[1] < 0.6, 'shadow side'); T.eq(M.light(13.5, 0.5, 19.5)[1], 1, 'sunny side');
  });

  T.test('lanterns: fade with distance, stop at walls, walk round corners', function () {
    var f = empty(), k; put(f, 'lantern', 6, 0, 6); M.setFort(f); var last = 2;
    for (k = 0; k < 7; k++) { var u = M.light(6.5 + k, 0.5, 6.5)[0]; T.ok(u <= last + 1e-6, 'must fade'); last = u; } T.ok(M.light(6.5, 0.5, 6.5)[0] > 0.95); T.ok(last < 0.02, 'gone after 6 cells: ' + last); T.ok(M.light(9.5, 0.5, 6.5)[0] > 0.2, 'three cells away is still lit');
    for (var z = 3; z <= 9; z++) for (var y = 0; y < 3; y++) put(f, 'block', 8, y, z); M.touch(); drain();
    T.ok(M.light(9.5, 0.5, 6.5)[0] < 0.02, 'behind a long wall'); g.remove(f, 8, 0, 7); M.touch(); drain(); u = M.light(9.5, 0.5, 7.5)[0]; T.ok(u > 0.15, 'through the gap: ' + u);
    T.eq(M._.lamps.length, 1); var t = M.tint(6.5, 0, 6.5); M.setNight(1, 1); var n = M.tint(6.5, 0, 6.5), d = M.tint(20.5, 0, 20.5); T.ok(n[0] > d[0] + 0.5, 'a character by a lantern is warm at night'); M.setNight(0, 1); T.ok(t[0] <= 1.01);
  });

  T.test('a hundred random edits, cuts and hidden toys end in exactly the same meshes as a full rebuild', function () {
    var f = SF.dev.build('castle'), r = new SF.RNG(5), ids = ['block', 'block', 'block', 'roof', 'fence', 'rug', 'lantern', 'door', 'window', 'tramp', 'ramp'], n = 0; f.yard = 2; M.setFort(f);
    for (var k = 0; k < 400 && n < 100; k++) {
      var x = r.int(1, 22), z = r.int(1, 22), y = r.int(0, 4), res = r.chance(0.35) ? g.remove(f, x, y, z) : g.place(f, r.pick(ids), x, y, z, r.int(0, 3), r.int(0, 17));
      if (!res.ok) continue; n++; M.touch(res.changes); if (n % 3 === 0) M.flush(-1); if (n === 40) M.setCut(1); if (n === 60) M.setCut(null); if (n === 70) M.setHidden(new Set([I(x, y, z), I(12, 0, 12)]));
    }
    drain(); var a = snap(); M.setFort(f, true); var b = snap(), worst = 0;
    for (k = 0; k < a.length; k++) { T.eq(a[k].length, b[k].length, 'mesh ' + k + ' size'); for (var i = 0; i < a[k].length; i++) worst = Math.max(worst, Math.abs(a[k][i] - b[k][i])); }
    M.setHidden(null); drain(); T.ok(worst < 0.025, 'worst difference ' + worst);
  });

  T.test('one edit: the chunk it is in changes in the same flush, light-only work goes one mesh at a time', function () {
    var f = SF.dev.build('castle'); f.yard = 2; M.setFort(f); T.ok(M.idle()); var id = 1 + 3 * 1, before = M._.chunks()[id].data, b0 = M.stats.builds;
    var res = put(f, 'block', 12, 4, 13); M.touch(res.changes); M.flush(-1); T.ok(M._.chunks()[id].data !== before, 'own chunk'); T.ok(M.stats.builds - b0 <= 2, 'own chunk plus one, got ' + (M.stats.builds - b0));
    while (!M.idle()) { b0 = M.stats.builds; M.flush(-1); T.eq(M.stats.builds - b0, 1, 'one mesh per call'); }
    b0 = M.stats.builds; M.touch([]); M.flush(-1); T.eq(M.stats.builds, b0, 'nothing changed, nothing built');
  });

  T.test('blocks: triangles face outward and no ray finds a hole', function () {
    var f = empty(), r = new SF.RNG(9), k; f.id[f.stand] = 0; g.refresh(f);
    for (k = 0; k < 260; k++) g.place(f, 'block', r.int(9, 13), r.int(0, 4), r.int(9, 13), 0, r.int(0, 7)); M.setFort(f, true);
    var tri = []; M._.chunks().forEach(function (m) { for (var i = 0; i < m.data.length; i += 42) tri.push(Array.prototype.slice.call(m.data, i, i + 42)); });
    tri.forEach(function (t) {
      var a = [t[14] - t[0], t[15] - t[1], t[16] - t[2]], b = [t[28] - t[0], t[29] - t[1], t[30] - t[2]], N = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(N[0], N[1], N[2]);
      T.ok(l > 1e-6, 'degenerate triangle'); var d = N[0] * (t[3] + t[17] + t[31]) + N[1] * (t[4] + t[18] + t[32]) + N[2] * (t[5] + t[19] + t[33]); T.ok(d > 0, 'triangle turned inside out'); t.N = N;
    });
    var inside = []; for (var i = 0; i < SF.N; i++) if (f.id[i] === 2) inside.push(SF.XYZ(i)); var tested = 0;
    for (k = 0; k < 4000; k++) {
      var c = r.pick(inside), ray = dir([11.5 + r.range(-9, 9), r.range(0.2, 12), 11.5 + r.range(-9, 9)], [c[0] + 0.5 + r.range(-0.34, 0.34), c[1] + 0.5 + r.range(-0.34, 0.34), c[2] + 0.5 + r.range(-0.34, 0.34)]), h = M.pick(ray); if (!h || h.y < 0 || f.id[I(Math.floor(ray.o[0]), Math.min(11, Math.floor(ray.o[1])), Math.floor(ray.o[2]))]) continue;
      var best = 1e9, goal = Math.hypot(ray.aim[0] - ray.o[0], ray.aim[1] - ray.o[1], ray.aim[2] - ray.o[2]);        /* the point aimed at is deep inside a block: a front face must come first */
      tri.forEach(function (t) {
        var dn = t.N[0] * ray.d[0] + t.N[1] * ray.d[1] + t.N[2] * ray.d[2]; if (dn > -1e-9) return;
        var s = (t.N[0] * (t[0] - ray.o[0]) + t.N[1] * (t[1] - ray.o[1]) + t.N[2] * (t[2] - ray.o[2])) / dn; if (s < 0 || s > best) return; var P = [0, 1, 2].map(function (q) { return ray.o[q] + ray.d[q] * s; });
        for (var e = 0; e < 3; e++) { var A = e * 14, B = (e + 1) % 3 * 14, u = [t[B] - t[A], t[B + 1] - t[A + 1], t[B + 2] - t[A + 2]], v = [P[0] - t[A], P[1] - t[A + 1], P[2] - t[A + 2]]; if ((u[1] * v[2] - u[2] * v[1]) * t.N[0] + (u[2] * v[0] - u[0] * v[2]) * t.N[1] + (u[0] * v[1] - u[1] * v[0]) * t.N[2] < -2e-6) return; }
        best = s;
      });
      tested++; T.ok(best < goal, 'a ray reached the inside of block ' + c + ' from ' + ray.o.map(function (v) { return v.toFixed(2); }));
    }
    T.ok(tested > 1500);
  });

  T.test('cut: nothing sticks out above the cut and the walls get closed pale tops', function () {
    var f = empty(); hut(f); box(f, 'block', 8, 1, 14, 12, 2, 14, 2); M.setFort(f); M.setCut(0); drain(); var top = 0, tops = 0;
    M._.chunks().forEach(function (m) { for (var i = 0; i < m.data.length; i += 14) { top = Math.max(top, m.data[i + 1]); if (m.data[i + 4] === 1 && m.data[i + 1] > 0.99) tops++; } });
    T.ok(top <= 1.35, 'highest vertex ' + top); T.ok(tops >= 16 * 6, 'closed tops'); M.setCut(null); drain(); top = 0; M._.chunks().forEach(function (m) { for (var i = 0; i < m.data.length; i += 14) top = Math.max(top, m.data[i + 1]); }); T.ok(top > 2.99);
  });

  T.test('ghost: what is above the cut is drawn faintly as one skin, without outline, and opening a mask leaves the rest alone', function () {
    var f = empty(); hut(f); box(f, 'block', 8, 1, 14, 12, 2, 14, 2); M.setFort(f); M.setCut(0); drain(); var gh = M._.ghosts().filter(function (m) { return m && m.count; }), low = 9; T.ok(gh.length > 0, 'no ghost'); gh.forEach(function (m) { for (var i = 0; i < m.data.length; i += 14) low = Math.min(low, m.data[i + 1]); }); T.ok(low > 0.9, 'a ghost below the cut ' + low);
    var drawn = []; for (var n0 = 0; n0 < 60; n0++) M.draw({ draw: function () {} }, 1 / 60); M.draw({ draw: function (m, a, o) { drawn.push([m, o]); } }, 1 / 60); var g1 = drawn.filter(function (d) { return gh.indexOf(d[0]) >= 0; }); T.ok(g1.length > 0, 'ghosts are not drawn'); g1.forEach(function (d) { T.ok(d[1].alpha > 0.05 && d[1].alpha <= 0.2, 'alpha ' + d[1].alpha); T.ok(d[1].transparent && d[1].outline === false, 'outlined'); });
    M.setCut(null); drain(); var full = M.stats.tris, mask = new Uint8Array(SF.N); mask[SF.I(8, 2, 14)] = 1; M.setOpen(mask); drain(); T.ok(M.ghostly(SF.I(8, 2, 14)), 'not open'); T.ok(!M.ghostly(SF.I(12, 2, 14)), 'its neighbour opened too'); M.setOpen(null); for (var k = 0; k < 20; k++) M.draw({ draw: function () {} }, 1 / 60); drain(); T.ok(!M.ghostly(SF.I(8, 2, 14)), 'still open'); T.eq(M.stats.tris, full, 'the fort is not whole again');
  });

  T.test('rooms: closing a loop with a door warms the floor, opening it cools it again', function () {
    var f = empty(); hut(f); g.remove(f, 8, 0, 16); M.setFort(f);
    function floor() { var m = M._.patches()[4 + 3], s = 0, n = 0; for (var i = 0; i < m.data.length; i += 14) if (m.data[i] > 9.2 && m.data[i] < 10.8 && m.data[i + 2] > 16.2 && m.data[i + 2] < 17.8) { s += m.data[i + 6] - m.data[i + 7]; n++; } return n ? s / n : 0; }
    var cold = floor(); put(f, 'block', 8, 0, 16); T.eq(f.rooms.length, 1); M.touch(); drain(); var warm = floor(); T.ok(warm > cold + 0.2, cold + ' -> ' + warm); g.remove(f, 8, 0, 16); M.touch(); drain(); T.near(floor(), cold, 0.02);
  });

  T.test('doors and windows: the door opens the way bodies pass, faces against a block are left out', function () {
    var f = empty(); hut(f); M.setFort(f); function box2(x, z, y0) { var b = [99, -99, 99, -99]; M._.chunks().forEach(function (m) { for (var i = 0; i < m.data.length; i += 14) { var X = m.data[i] - x, Y = m.data[i + 1], Z = m.data[i + 2] - z; if (X > 0.001 && X < 0.999 && Z > 0.001 && Z < 0.999 && Y > 0.3 && Y < 0.7 && Math.abs(X - 0.5) < 0.2 ) { b[2] = Math.min(b[2], Z); b[3] = Math.max(b[3], Z); } if (X > 0.001 && X < 0.999 && Z > 0.001 && Z < 0.999 && Y > 0.3 && Y < 0.7 && Math.abs(Z - 0.5) < 0.2) { b[0] = Math.min(b[0], X); b[1] = Math.max(b[1], X); } } }); return b; }
    var b = box2(12, 16); T.ok(b[1] - b[0] < 0.3, 'the leaf is thin along x, the way through: ' + b);
    f = empty(); put(f, 'window', 10, 0, 16); M.setFort(f); var alone = M.stats.tris; put(f, 'block', 9, 0, 16); put(f, 'block', 11, 0, 16); M.setFort(f); var both = M.stats.tris; f = empty(); put(f, 'block', 9, 0, 16); put(f, 'block', 11, 0, 16); M.setFort(f); T.ok(both - M.stats.tris < alone * 0.85, alone + ' alone, ' + (both - M.stats.tris) + ' in a wall');
  });

  T.test('budgets: every dev fort, 1200 building pieces and a toy-packed 1200-piece castle', function () {
    var f = SF.dev.build('bigCastle'), r = new SF.RNG(3), k, i;
    /* building parts only, walls grown to 1200 pieces: the contract's 45k */
    for (i = 0; i < SF.N; i++) if (f.id[i] > 1 && !(SF.PIECES[f.id[i]].id === 'block' || SF.PIECES[f.id[i]].id === 'roof')) { var q = SF.XYZ(i); g.remove(f, q[0], q[1], q[2]); }
    for (var y = 2; y < 9; y++) for (k = 2; k <= 21 && f.count < 1200; k++) { g.place(f, 'block', k, y, 2, 0, 0); g.place(f, 'block', 2, y, k, 0, 0); g.place(f, 'block', k, y, 21, 0, 0); g.place(f, 'block', 21, y, k, 0, 0); }
    for (k = 0; k < 20000 && f.count < 1200; k++) g.place(f, 'block', r.int(3, 20), r.int(0, 6), r.int(3, 20), 0, r.int(0, 7));
    M.setFort(f); T.log(f.count + ' building pieces: ' + M.stats.tris + ' triangles, worst chunk ' + Math.max.apply(null, M.stats.chunk)); T.ok(f.count >= 1190); T.ok(M.stats.tris < 45000, 'triangles ' + M.stats.tris); T.ok(Math.max.apply(null, M.stats.chunk) < 8000);
    f = SF.dev.build('bigCastle');
    for (k = 0; k < 20000 && f.count < 1200; k++) g.place(f, 'block', r.int(3, 20), r.int(0, 6), r.int(3, 20), 0, r.int(0, 7));
    M.setFort(f); T.ok(f.count >= 1190, 'pieces ' + f.count); T.log('1200 with 42 windows, 33 flower beds and all toys: ' + M.stats.tris + ' triangles, worst chunk ' + Math.max.apply(null, M.stats.chunk)); T.ok(M.stats.tris < 70000, 'triangles ' + M.stats.tris); T.ok(Math.max.apply(null, M.stats.chunk) < 17000, 'worst chunk ' + Math.max.apply(null, M.stats.chunk));
    SF.dev.names.forEach(function (n) { M.setFort(SF.dev.build(n)); var gt = M._.patches().reduce(function (s, p) { return s + p.tris; }, 0); T.ok(gt < 9000, n + ' ground ' + gt); M._.chunks().forEach(function (m) { for (var i = 0; i < m.data.length; i++) if (!(Math.abs(m.data[i]) < 100)) T.fail(n + ': bad number in a mesh'); }); });
  });
};
