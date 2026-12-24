/* SNACK FORT - build.js: taps, drags, fills, turning, the stand, undo, and a very wild child. */
'use strict';
module.exports = function (T) {
  var SF = T.SF, G = SF.grid, I = SF.I, P = SF.P, N3 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  /* a camera looking at x,z from yaw, pitch, dist, like the game's; sx, sy = -1..1 on the screen */
  function camera(x, z, yaw, pitch, dist) {
    var cp = Math.cos(pitch), f = [-Math.sin(yaw) * cp, -Math.sin(pitch), -Math.cos(yaw) * cp], o = [x - f[0] * dist, -f[1] * dist, z - f[2] * dist], r = [Math.cos(yaw), 0, -Math.sin(yaw)], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return { ray: function (sx, sy) { var k = Math.tan(0.4), d = [0, 1, 2].map(function (i) { return f[i] + r[i] * sx * k * 1.7 + u[i] * sy * k; }), l = Math.hypot(d[0], d[1], d[2]); return { o: o, d: d.map(function (v) { return v / l; }) }; },
      at: function (x, y, z) { var v = [x - o[0], y - o[1], z - o[2]], l = Math.hypot(v[0], v[1], v[2]); return { o: o, d: v.map(function (a) { return a / l; }) }; } };
  }
  /* what SF.mesh.pick does: first piece on the ray (thin ones as low boxes, always their top face), else the lawn */
  function pick(f, ray) {
    var o = ray.o, d = ray.d, best = null;
    for (var i = 0; i < 24 * 24 * 8; i++) {
      if (!f.id[i]) continue; var c = SF.XYZ(i), p = SF.PIECES[f.id[i]], t0 = 1e-6, t1 = 1e9, face = -1;
      for (var k = 0; k < 3; k++) { var lo = c[k], hi = c[k] + (k === 1 ? Math.max(p.h, 0.07) : 1), a = (lo - o[k]) / d[k], b = (hi - o[k]) / d[k]; if (a > b) { var s = a; a = b; b = s; } if (a > t0) { t0 = a; face = k * 2 + (d[k] > 0 ? 1 : 0); } if (b < t1) t1 = b; }
      if (face < 0 || t0 > t1 || (best && best.t <= t0)) continue; if (p.flat) face = 2;
      best = { x: c[0], y: c[1], z: c[2], f: face, px: c[0] + N3[face][0], py: c[1] + N3[face][1], pz: c[2] + N3[face][2], t: t0 };
    }
    if (best || d[1] >= 0) return best;
    var t = -o[1] / d[1], x = Math.floor(o[0] + d[0] * t), z = Math.floor(o[2] + d[2] * t); return SF.inside(x, 0, z) ? { x: x, y: -1, z: z, f: 2, px: x, py: 0, pz: z, t: t } : null;
  }
  function lawn(x, z) { return { x: x, y: -1, z: z, f: 2, px: x, py: 0, pz: z, t: 9 }; }
  function on(x, y, z, f) { f = f == null ? 2 : f; return { x: x, y: y, z: z, f: f, px: x + N3[f][0], py: y + N3[f][1], pz: z + N3[f][2], t: 9 }; }
  function toys() { var s = {}; SF.TOYS.forEach(function (t) { s[t] = 4; }); return s; }
  function make(yard) { var f = G.create(); f.yard = yard || 0; return SF.build.create(f, toys()); }
  function tap(B, h, erase) { var r = B.begin(h, erase), e = B.end(); r.end = e; return r; }
  function id(B, x, y, z) { var p = G.def(B.fort, x, y, z); return p ? p.id : null; }
  function put(B, n, x, y, z, rot, col) { var r = G.place(B.fort, n, x, y, z, rot, col); T.ok(r.ok, n + ' ' + [x, y, z] + ' ' + r.why); }
  function house(B, x0, z0, x1, z1, h) { for (var y = 0; y < h; y++) for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) if (x === x0 || x === x1 || z === z0 || z === z1) put(B, y === 0 && x === x0 + 1 && z === z1 ? 'door' : 'block', x, y, z); }
  function row(B, y) { var s = []; for (var i = 576 * (y || 0); i < 576 * ((y || 0) + 1); i++) if (B.fort.id[i] > 1) { var c = SF.XYZ(i); s.push(c[0] + ',' + c[2]); } return s.join(' '); }
  function total(B) { var s = {}; SF.TOYS.forEach(function (t) { s[t] = B.stock[t]; }); for (var i = 0; i < SF.N; i++) { var p = SF.PIECES[B.fort.id[i]]; if (p && p.toy) s[p.id]++; } return JSON.stringify(s); }

  T.test('pieces have the colour of their picture until a pot is used', function () {
    var B = make(); B.select('door'); tap(B, lawn(8, 8)); T.eq(B.fort.col[I(8, 0, 8)], 5); B.select('roof'); T.eq(B.hover(lawn(9, 9)).col, 4); tap(B, lawn(10, 8)); T.eq(B.fort.col[I(10, 0, 8)], 4); B.select('ramp'); tap(B, lawn(12, 8)); T.eq(B.fort.col[I(12, 0, 8)], 1); B.select('block'); tap(B, lawn(14, 8)); T.eq(B.fort.col[I(14, 0, 8)], 0);
    B.setColor(3); B.select('door'); tap(B, lawn(8, 12)); T.eq(B.fort.col[I(8, 0, 12)], 3); B.setColor(0); tap(B, lawn(10, 12)); T.eq(B.fort.col[I(10, 0, 12)], 0, 'also the first pot');
  });
  T.test('ramps dragged along make a stair to walk up, one undo', function () {
    [[1, 0, 0], [-1, 0, 2], [0, 1, 1], [0, -1, 3]].forEach(function (v) {
      var B = make(), cam = camera(11, 11, 0.4, 0.9, 17), k, r = cam.at(11.5, 0, 11.5 - 4 * 0), x = 9 + (v[0] < 0 ? 4 : 0), z = 7 + (v[1] < 0 ? 3 : 0); if (v[0]) z = 16; B.select('ramp'); r = cam.at(x + 0.5, 0, z + 0.5); B.begin(pick(B.fort, r), false, r);
      for (k = 0.4; k <= 3.01; k += 0.2) { r = cam.at(x + 0.5 + k * v[0], 0, z + 0.5 + k * v[1]); B.drag(pick(B.fort, r), r); } B.end();
      for (k = 0; k < 4; k++) { T.eq(id(B, x + k * v[0], k, z + k * v[1]), 'ramp', 'step ' + k + ' ' + v); T.eq(B.fort.rot[I(x + k * v[0], k, z + k * v[1])], v[2]); for (var y = 0; y < k; y++) T.eq(id(B, x + k * v[0], y, z + k * v[1]), 'block'); }
      T.eq(B.fort.count, 10); T.eq(B.steps, 1); B.undo(); T.eq(B.fort.count, 0);
    });
  });
  T.test('a tap builds one piece, on the lawn, on top and on a side', function () {
    var B = make(), r = tap(B, lawn(8, 8)); T.ok(r.ok); T.eq(r.placed.length, 1); T.eq(r.placed[0].id, 'block'); T.eq(id(B, 8, 0, 8), 'block');
    tap(B, on(8, 0, 8)); tap(B, on(8, 1, 8, 0)); T.eq(id(B, 9, 1, 8), 'block'); T.eq(B.steps, 3); r = tap(B, lawn(2, 8)); T.ok(!r.ok); T.eq(r.why, 'yard'); T.eq(B.steps, 3, 'nothing to undo');
    T.eq(tap(B, null).why, 'air'); T.ok(B.drag(lawn(9, 9)).ok && B.end().ok, 'a drag with no stroke does nothing'); T.eq(B.fort.count, 3);
  });
  T.test('a drag is a straight line until the finger strays, then follows, without gaps', function () {
    var B = make(); B.begin(lawn(6, 6)); B.drag(lawn(9, 6)); T.eq(row(B), '6,6 7,6 8,6 9,6', 'fast finger'); B.end();
    var cam = camera(10, 9, 0, 0.9, 17); B = make(); function go(x, z) { var r = cam.at(x, 0, z); return B.drag(pick(B.fort, r), r); }
    var r0 = cam.at(6.5, 0, 8.5); B.begin(pick(B.fort, r0), false, r0); [7.2, 8.1, 9, 9.9, 10.5].forEach(function (x, k) { go(x, 8.5 + k * 0.16); }); T.eq(row(B), '6,8 7,8 8,8 9,8 10,8', 'wobble stays on the line');
    go(10.5, 9.7); go(10.5, 11.6); T.ok(/10,9 .*10,10 .*10,11/.test(row(B)), 'then round the corner: ' + row(B)); B.end(); T.eq(B.steps, 1); B.undo(); T.eq(B.fort.count, 0);
  });
  T.test('drags keep their level', function () {
    var B = make(); tap(B, lawn(6, 6)); tap(B, on(6, 0, 6)); var cam = camera(10, 9, 0.6, 0.9, 17), r = cam.at(6.5, 2, 6.5); B.begin(pick(B.fort, r), false, r); T.eq(id(B, 6, 2, 6), 'block');
    for (var x = 7; x <= 10.7; x += 0.4) { r = cam.at(x, 2, 6.5); B.drag(pick(B.fort, r), r); } B.end(); T.eq(row(B, 2), '6,6 7,6 8,6 9,6 10,6'); T.eq(B.fort.count, 7); T.eq(B.fort.balloons.length, 0);
    /* a tall wall in the way: stop at it, nothing hidden behind it */
    B = make(); for (var z = 5; z < 12; z++) for (var y = 0; y < 3; y++) put(B, 'block', z, y, 7); cam = camera(9, 9, 0, 0.8, 17); r = cam.at(8.5, 0, 10.5); B.begin(pick(B.fort, r), false, r);
    for (z = 10; z > 5; z -= 0.3) { r = cam.at(8.5, 0, z); B.drag(pick(B.fort, r), r); } T.eq(row(B).replace(/\S+,7 ?/g, '').trim(), '8,8 8,9 8,10');
  });
  T.test('from the side of a wall: along the wall, or out over the lawn', function () {
    var B = make(), x; for (x = 6; x < 13; x++) for (var y = 0; y < 3; y++) if (x !== 12) put(B, 'block', x, y, 7);
    var cam = camera(9, 9, 0, 0.7, 17), r = cam.at(7.5, 1.5, 8); B.begin(pick(B.fort, r), false, r); T.eq(id(B, 7, 1, 8), 'block'); for (x = 7.5; x < 10.5; x += 0.3) { r = cam.at(x, 1.5, 8); B.drag(pick(B.fort, r), r); } T.eq(row(B, 1).replace(/\S+,7 ?/g, '').trim(), '7,8 8,8 9,8 10,8'); B.cancel(); T.eq(B.fort.count, 18, 'cancel puts it back'); T.eq(B.steps, 0);
    r = cam.at(7.5, 0.5, 8); B.begin(pick(B.fort, r), false, r); for (var z = 8.5; z < 12; z += 0.3) { r = cam.at(7.5, 0, z); B.drag(pick(B.fort, r), r); } T.eq(row(B).replace(/\S+,7 ?/g, '').trim(), '7,8 7,9 7,10 7,11');
  });
  T.test('roof on a room: one tap, pretty lid, one undo', function () {
    var B = make(); house(B, 6, 6, 10, 9, 1); B.select('roof'); var g = B.hover(lawn(8, 7)); T.eq(g.special, 'roof'); T.eq(g.cells.length, 20); T.eq(g.room, B.fort.rooms[0]);
    var r = tap(B, lawn(8, 7)); T.eq(r.special, 'roof'); T.eq(r.placed.length, 20); T.ok(B.fort.rooms[0].roofed); T.eq(B.steps, 1); T.eq(B.fort.balloons.length, 0); B.undo(); T.ok(!B.fort.rooms[0].roofed);
    T.eq(tap(B, on(6, 0, 7)).special, 'roof', 'a wall top'); B.undo(); T.eq(tap(B, on(6, 0, 7, 1)).special, 'roof', 'the outside'); B.setColor(6); T.eq(tap(B, lawn(8, 7)).special, 'roof', 'new colour'); T.eq(B.fort.col[I(8, 1, 7)], 6); T.eq(B.fort.count, 34);
    r = tap(B, on(8, 1, 7)); T.eq(r.special, null); T.eq(id(B, 8, 2, 7), 'roof', 'on a finished roof a tap is one piece');
    /* two storeys of wall, and the stand indoors */
    B = make(); house(B, 10, 10, 14, 14, 2); B.select('roof'); r = tap(B, lawn(11, 11)); T.eq(row(B, 2).split(' ').length, 25, 'over the stand too'); T.ok(B.fort.rooms[0].roofed);
  });
  T.test('rug fills the free floor', function () {
    var B = make(); house(B, 6, 6, 10, 9, 1); put(B, 'bath', 7, 0, 7); B.select('rug'); var r = tap(B, on(7, 0, 7)); T.eq(r.special, 'rug'); T.eq(r.placed.length, 5); T.eq(id(B, 7, 0, 7), 'bath'); r = tap(B, lawn(15, 15)); T.eq(r.special, null); T.eq(r.placed.length, 1);
    B.select('bed'); r = tap(B, on(8, 0, 7)); T.ok(r.ok, 'a bed takes the place of a bit of rug'); T.eq(id(B, 8, 0, 7), 'bed'); B.undo(); T.eq(id(B, 8, 0, 7), 'rug'); T.eq(B.stock.bed, 4);
  });
  T.test('a door goes into the wall', function () {
    var B = make(); for (var x = 6; x < 11; x++) put(B, 'block', x, 0, 7, 0, 3); B.select('door'); var r = tap(B, on(8, 0, 7, 4)); T.ok(r.ok); T.eq(id(B, 8, 0, 7), 'door'); T.eq(id(B, 8, 0, 8), null); T.eq(r.removed[0].id, 'block');
    tap(B, on(10, 0, 7, 0)); T.eq(id(B, 11, 0, 7), 'door', 'at the end of the wall it goes next to it'); B.select('window'); B.begin(on(6, 0, 7, 4)); B.drag(on(7, 0, 7, 4)); B.end(); T.eq(id(B, 6, 0, 7) + id(B, 7, 0, 7), 'windowwindow');
    put(B, 'flowers', 9, 1, 7); B.select('door'); tap(B, on(9, 0, 7, 4)); T.eq(id(B, 9, 1, 7), 'flowers', 'never drops what stands on the wall');
  });
  T.test('a door tapped on top of a one-high wall goes into it; on a second storey it stands on top', function () {
    var B = make(); for (var x = 6; x < 11; x++) put(B, 'block', x, 0, 7); B.select('door'); T.eq(B.hover(on(8, 0, 7)).cells[0].join(), '8,0,7'); tap(B, on(8, 0, 7)); T.eq(id(B, 8, 0, 7), 'door'); T.eq(id(B, 8, 1, 7), null);
    B = make(); for (x = 6; x < 11; x++) { put(B, 'block', x, 0, 7); if (x !== 8) put(B, 'block', x, 1, 7); } B.select('door'); tap(B, on(8, 0, 7)); T.eq(id(B, 8, 1, 7), 'door'); T.eq(id(B, 8, 0, 7), 'block'); tap(B, on(6, 1, 7)); T.eq(id(B, 6, 2, 7), 'door');
  });
  T.test('tapping a placed toy or ramp turns it', function () {
    var B = make(); B.select('tramp'); tap(B, lawn(8, 8)); var rot = B.fort.rot[I(8, 0, 8)], r = tap(B, on(8, 0, 8)); T.eq(r.special, 'turn'); T.eq(B.fort.rot[I(8, 0, 8)], (rot + 1) & 3); T.eq(B.stock.tramp, 3); B.undo(); T.eq(B.fort.rot[I(8, 0, 8)], rot); T.eq(B.hover(on(8, 0, 8)).special, 'turn');
    B.select('ramp'); tap(B, lawn(6, 6)); rot = B.fort.rot[I(6, 0, 6)]; tap(B, on(6, 0, 6, 4)); T.eq(B.fort.rot[I(6, 0, 6)], (rot + 1) & 3);
  });
  T.test('new pieces look the right way', function () {
    var B = make(); [[16, 12, 0], [12, 16, 1], [8, 12, 2], [12, 8, 3], [16, 13, 0]].forEach(function (a) { ['tramp', 'glove'].forEach(function (t) { B.select(t); T.eq(B.hover(lawn(a[0], a[1])).rot, a[2], t + ' at ' + a); }); });
    put(B, 'block', 17, 0, 12); B.select('glove'); T.ok(B.hover(lawn(16, 12)).rot !== 0, 'a glove does not punch a wall'); B.select('ramp'); tap(B, on(17, 0, 12, 4)); T.eq(B.fort.rot[I(17, 0, 13)], 3, 'uphill to the wall'); tap(B, on(17, 0, 12)); T.eq(B.fort.rot[I(17, 1, 12)], 3, 'and on up');
    B.select('tramp'); B.hover(lawn(16, 15)); var r0 = B.ghost.rot; T.eq(B.turn().rot, (r0 + 1) & 3); tap(B, lawn(16, 15)); T.eq(B.fort.rot[I(16, 0, 15)], (r0 + 1) & 3); T.eq(B.hover(lawn(6, 12)).rot, (r0 + 1) & 3, 'stays as turned');
  });
  T.test('a toy goes along with the finger; stock never lies', function () {
    var B = make(), all = total(B); put(B, 'rug', 9, 0, 8); B.select('honey'); B.begin(lawn(8, 8)); T.eq(B.stock.honey, 3); B.drag(on(9, 0, 8)); T.eq(id(B, 9, 0, 8), 'honey'); B.drag(lawn(10, 8)); B.end(); T.eq(id(B, 9, 0, 8), 'rug', 'the rug is back'); T.eq(id(B, 10, 0, 8), 'honey'); T.eq(B.fort.count, 2); T.eq(B.stock.honey, 3); T.eq(total(B), all);
    var rot = B.fort.rot[I(10, 0, 8)]; B.begin(on(10, 0, 8)); B.drag(lawn(11, 9)); B.end(); T.eq(id(B, 11, 0, 9), 'honey'); T.eq(B.fort.rot[I(11, 0, 9)], rot, 'carried, not turned'); B.undo(); T.eq(id(B, 10, 0, 8), 'honey');
    B.select('soap'); tap(B, on(10, 0, 8)); T.eq(id(B, 10, 0, 8), 'soap', 'swapped'); T.eq(B.stock.honey, 4); B.stock.soap = 0; all = total(B); var r = tap(B, lawn(6, 6)); T.eq(r.why, 'stock'); T.eq(B.hover(lawn(6, 6)).why, 'stock'); T.eq(tap(B, on(10, 0, 8)).special, 'turn');
    tap(B, on(10, 0, 8), true); T.eq(B.stock.soap, 1); B.undo(); T.eq(B.stock.soap, 0); T.eq(total(B), all);
    /* one end of a pipe pair is carried: still that pair */
    B = make(); B.select('pipe'); [6, 8, 14, 16].forEach(function (x) { tap(B, lawn(x, 6)); }); T.eq(B.fort.pipes.length, 2); B.begin(on(6, 0, 6)); B.drag(lawn(6, 9)); B.end(); T.ok(B.fort.pipes.some(function (p) { return p[0] === I(8, 0, 6) && p[1] === I(6, 0, 9); }));
  });
  T.test('the stand: tap, tap; or drag', function () {
    var B = make(), h = on(12, 0, 12), r = tap(B, h); T.eq(r.special, 'stand'); T.ok(r.held && B.held); T.eq(B.hover(lawn(8, 8)).id, 'stand'); r = tap(B, lawn(8, 8)); T.ok(r.ok); T.eq(B.fort.stand, I(8, 0, 8)); T.ok(!B.held); B.undo(); T.eq(B.fort.stand, I(12, 0, 12));
    tap(B, h); r = tap(B, lawn(2, 2)); T.ok(!r.ok && B.held, 'a bad spot: still in the hand'); tap(B, h); T.ok(!B.held); T.eq(B.steps, 0);
    B.begin(h); B.drag(lawn(13, 13)); B.drag(lawn(14, 15)); r = B.end(); T.ok(!B.held); T.eq(B.fort.stand, I(14, 0, 15)); T.eq(B.steps, 1); put(B, 'block', 9, 0, 9); tap(B, on(14, 0, 15)); tap(B, on(9, 0, 9)); T.eq(B.fort.stand, I(9, 1, 9));
    T.eq(tap(B, on(9, 1, 9), true).why, 'stand', 'cannot be swept away'); tap(B, on(9, 0, 9, 0), true); T.eq(B.fort.stand, I(9, 0, 9), 'plop'); B.undo(); T.eq(B.fort.stand, I(9, 1, 9));
  });
  T.test('broom: one layer, never deeper', function () {
    var B = make(), cam = camera(9, 8, 0, 0.9, 17), r; for (var x = 6; x < 13; x++) for (var z = 5; z < 9; z++) for (var y = 0; y < 2; y++) put(B, 'block', x, y, z);
    B.setTool('broom'); r = cam.at(6.5, 2, 7.5); B.begin(pick(B.fort, r), false, r); for (x = 6.5; x < 12.5; x += 0.25) { r = cam.at(x, 2, 7.5); for (y = 0; y < 3; y++) B.drag(pick(B.fort, r), r); } B.end(); T.eq(row(B, 0).split(' ').length, 28); T.eq(row(B, 1).split(' ').length, 21); T.ok(!/,7/.test(row(B, 1))); B.undo(); T.eq(B.fort.count, 56);
    B.setTool('place'); r = B.begin(on(6, 1, 5), true); T.eq(r.removed.length, 1, 'right button'); B.end(); T.eq(B.tool, 'place');
  });
  T.test('paint: tap = all walls of the room, drag = piece by piece', function () {
    var B = make(); house(B, 6, 6, 10, 9, 2); put(B, 'block', 13, 0, 9); B.setTool('paint'); B.setColor(5); T.eq(B.hover(on(6, 0, 7, 1)).cells.length, 27); var r = tap(B, on(6, 0, 7, 1)), c = 0; T.eq(r.changes.length + r.end.changes.length, 27); for (var i = 0; i < SF.N; i++) if (B.fort.id[i] === P.block.n && B.fort.col[i] === 5) c++; T.eq(c, 27, 'both levels, not the door, not the other block'); T.eq(B.steps, 1); B.undo(); T.eq(B.fort.col[I(6, 0, 7)], 0);
    B.begin(on(6, 0, 7, 1)); B.drag(on(6, 0, 9, 1)); B.end(); T.eq(B.fort.col[I(6, 0, 8)], 5); T.eq(B.fort.col[I(6, 0, 6)], 0); T.eq(tap(B, lawn(8, 7)).end.changes.length, 24, 'a tap on the floor'); T.eq(tap(B, lawn(16, 16)).why, 'empty');
  });
  T.test('forgiving: beside the yard, on a wall, on flowers', function () {
    var B = make(), cam = camera(8, 8, 0, 0.9, 17), r = cam.at(4.8, 0, 8.5); T.ok(B.hover(pick(B.fort, r), r).ok); T.eq(B.ghost.cells[0].join(), '5,0,8'); r = cam.at(4.3, 0, 8.5); T.ok(!B.hover(pick(B.fort, r), r).ok);
    put(B, 'block', 8, 0, 8); put(B, 'block', 8, 1, 8); B.select('bath'); tap(B, on(8, 1, 8, 4)); T.eq(id(B, 8, 0, 9), 'bath', 'slides down to the floor'); put(B, 'flowers', 7, 0, 7); B.select('block'); tap(B, on(7, 0, 7)); T.eq(id(B, 7, 0, 7), 'block'); tap(B, on(8, 0, 9)); T.eq(id(B, 8, 0, 9), 'bath', 'a bath is never crushed');
  });
  T.test('fifty undos, all the way back', function () {
    var B = make(), k; for (k = 0; k < 60; k++) tap(B, lawn(5 + k % 7, 5 + (k / 7 | 0))); T.eq(B.steps, 50); var n = 0; while (B.undo()) n++; T.eq(n, 50); T.eq(B.fort.count, 10); T.eq(B.undo(), null);
  });

  /* random taps, drags, tools, colours, second fingers and undos, with rays from a moving camera or with hits only */
  function wild(seed, strokes, fort) {
    var R = new SF.RNG(seed), B = fort ? SF.build.create(fort, toys()) : make(R.int(0, 2)); if (!fort && R.chance(0.5)) { house(B, 6, 6, 10, 10, R.int(1, 2)); house(B, 13, 6, 17, 11, 1); } var all = total(B), snaps = [], st = 0, edits = 0, worst = 0;
    function rules() {
      T.eq(total(B), all, 'toys were lost or made, seed ' + seed); T.eq(B.fort.id[B.fort.stand], 1, 'stand'); var s = 0, f = B.fort;
      for (var i = 0; i < SF.N; i++) { if (!f.id[i]) continue; if (f.id[i] === 1) s++; var p = SF.PIECES[f.id[i]], c = SF.XYZ(i); T.ok(SF.inYard(f.yard, c[0], c[2]) && c[1] < 8, 'outside the yard'); if (p.flat) T.ok(c[1] === 0 || G.solid(f, c[0], c[1] - 1, c[2]), 'floating ' + p.id); }
      T.eq(s, 1, 'stands'); SF.TOYS.forEach(function (t) { T.ok(B.stock[t] >= 0, 'negative stock'); });
    }
    function mirror(r, g) { if (r && r.changes) { G.applyChanges(g, r.changes, false); edits += r.changes.length; } }
    var g = G.clone(B.fort);                          /* what the picture on screen would be: only fed by the returned changes */
    for (var k = 0; k < strokes; k++) {
      var cam = camera(R.range(8, 16), R.range(8, 16), R.range(0, 6.3), R.range(0.45, 1.3), R.range(9, 25)), rays = R.chance(0.75), sx = R.range(-0.9, 0.9), sy = R.range(-0.9, 0.9);
      if (R.chance(0.5)) B.select(R.pick(SF.TRAY)); else if (R.chance(0.25)) B.setTool(R.pick(['place', 'broom', 'paint'])); if (R.chance(0.3)) B.setColor(R.int(0, 17)); if (R.chance(0.1)) B.turn();
      var ray = cam.ray(sx, sy), h = pick(B.fort, ray), before = JSON.stringify([G.encode(B.fort), B.stock]); B.hover(h, rays ? ray : null);
      if (R.chance(0.12)) { mirror(B.undo(), g); if (snaps.length) T.eq(JSON.stringify([G.encode(B.fort), B.stock]), snaps.pop(), 'undo, seed ' + seed); }
      else {
        var t0 = process.hrtime.bigint(); mirror(B.begin(h, R.chance(0.12), rays ? ray : undefined), g); var m = R.chance(0.35) ? 0 : R.int(1, 12);
        while (m-- > 0) { var big = R.chance(0.15) ? 0.8 : 0.12; sx += R.range(-big, big); sy += R.range(-big, big); ray = cam.ray(sx, sy); h = R.chance(0.03) ? null : pick(B.fort, ray); t0 = process.hrtime.bigint(); mirror(B.drag(h, rays ? ray : undefined), g); worst = Math.max(worst, Number(process.hrtime.bigint() - t0) / 1e6); }
        if (R.chance(0.06)) { var held = B.held; mirror(B.cancel(), g); T.eq(JSON.stringify([G.encode(B.fort), B.stock]), before, 'cancel'); if (held) B.held = false; } else mirror(B.end(), g);
        if (JSON.stringify([G.encode(B.fort), B.stock]) !== before) { snaps.push(before); if (snaps.length > 50) snaps.shift(); }
      }
      T.eq(B.steps, snaps.length, 'undo steps, stroke ' + k + ' seed ' + seed); st++; if (k % 8 === 0) { rules(); T.ok(G.same(B.fort, g), 'the returned changes do not add up, seed ' + seed); }
    }
    rules(); var c = G.clone(B.fort); G.refresh(c); T.ok(G.same(c, B.fort), 'derived'); T.ok(G.same(G.decode(G.encode(B.fort)), B.fort), 'save');
    var end = G.clone(B.fort).count; while (snaps.length) { mirror(B.undo(), g); T.eq(JSON.stringify([G.encode(B.fort), B.stock]), snaps.pop(), 'undo, seed ' + seed); } T.eq(B.undo(), null); T.ok(G.same(B.fort, g));
    return { strokes: st, edits: edits, end: end, worst: worst };
  }
  T.test('a wild child: 6000 strokes', function () {
    var s = 0, e = 0, w = 0, c = 0; for (var k = 0; k < 40; k++) { var r = wild('wild' + k, 150); s += r.strokes; e += r.edits; w = Math.max(w, r.worst); c = Math.max(c, r.end); } T.log(s + ' strokes, ' + e + ' changed cells, biggest fort ' + c + ', slowest drag step ' + w.toFixed(2) + ' ms');
  });
  T.test('a wild child in every dev fort, and in a full one', function () {
    if (!SF.dev.build) return; var w = 0;
    SF.dev.names.forEach(function (n) { var f = SF.dev.build(n); w = Math.max(w, wild(n, 60, f).worst); });
    var f = G.create(); f.yard = 2; for (var i = 0; f.count < SF.CAP - 3; i++) { var c = SF.XYZ(i); G.place(f, 'block', c[0], c[1], c[2]); } w = Math.max(w, wild('full', 150, f).worst); T.log('slowest drag step ' + w.toFixed(2) + ' ms');
  });
};
