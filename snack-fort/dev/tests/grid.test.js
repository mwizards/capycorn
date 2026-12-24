/* SNACK FORT - grid.js: placing, falling, rooms, balloons, pipes, saves, speed. */
'use strict';
module.exports = function (T) {
  var SF = T.SF, G = SF.grid, I = SF.I, P = SF.P, L = SF.W * SF.D;
  function put(f, id, x, y, z, rot, col) { var r = G.place(f, id, x, y, z, rot, col); T.ok(r.ok, id + ' ' + [x, y, z] + ' refused: ' + r.why); return r; }
  function why(f, id, x, y, z) { return G.canPlace(f, id, x, y, z).why; }
  function ring(f, x0, z0, x1, z1, y, door) { var fresh = 0; for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) if (x === x0 || x === x1 || z === z0 || z === z1) fresh += put(f, door && x === door[0] && z === door[1] ? 'door' : 'block', x, y, z).newRooms.length; return fresh; }
  /* written from the rules, on purpose nothing like grid.js: slow and simple */
  function check(f) {
    var x, y, z, i, seen = {}, count = 0, stands = 0;
    function id(x, y, z) { return SF.inside(x, y, z) ? f.id[I(x, y, z)] : 0; }
    function wall(n) { return n && (SF.PIECES[n].solid || SF.PIECES[n].door); }
    for (i = 0; i < SF.N; i++) {
      var n = f.id[i], c = SF.XYZ(i); if (!n) { T.ok(!f.rot[i] && !f.col[i], 'dirt in an empty cell'); continue; }
      T.ok(c[0] > 0 && c[2] > 0 && c[0] < 23 && c[2] < 23 && c[1] <= 7, 'piece outside ' + c);
      if (n === 1) { stands++; T.eq(f.stand, i, 'stand index'); T.ok(c[1] === 0 || id(c[0], c[1] - 1, c[2]), 'stand in the air'); } else count++;
      if (SF.PIECES[n].flat) T.ok(c[1] === 0 || G.solid(f, c[0], c[1] - 1, c[2]), 'floating ' + SF.PIECES[n].id + ' at ' + c);
    }
    T.eq(stands, 1, 'stands'); T.eq(f.count, count, 'count');
    /* rooms by flooding every cell */
    var want = {};
    for (y = 0; y < 8; y++) for (z = 0; z < 24; z++) for (x = 0; x < 24; x++) {
      i = I(x, y, z); if (seen[i] || wall(f.id[i])) continue;
      var q = [[x, z]], doors = 0, floor = 0, out = false; seen[i] = 1;
      for (var a = 0; a < q.length; a++) {
        var u = q[a][0], v = q[a][1]; if (u === 0 || v === 0 || u === 23 || v === 23) out = true; if (G.solid(f, u, y - 1, v)) floor++;
        [[u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1]].forEach(function (p) { if (!SF.inside(p[0], y, p[1])) return; var j = I(p[0], y, p[1]); if (wall(f.id[j])) { if (f.id[j] === P.door.n) doors++; } else if (!seen[j]) { seen[j] = 1; q.push(p); } });
      }
      if (!out && doors && q.length <= 48 && floor * 2 >= q.length) want[i] = q.length;
    }
    var have = {}; f.rooms.forEach(function (r, k) { have[r.cells[0]] = r.cells.length; r.cells.forEach(function (i) { T.eq(f.roomOf[i], k, 'roomOf'); }); });
    T.eq(JSON.stringify(have), JSON.stringify(want), 'rooms');
    /* what is not linked to the ground hangs on a balloon with a rope that starts beside it */
    var up = {}, list = [], ways = [1, -1, 24, -24, L, -L];
    for (i = 0; i < L; i++) if (wall(f.id[i])) { up[i] = 1; list.push(i); }
    for (a = 0; a < list.length; a++) ways.forEach(function (d) { var j = list[a] + d; if (j >= 0 && j < SF.N && wall(f.id[j]) && !up[j]) { up[j] = 1; list.push(j); } });
    var float = {}; f.balloons.forEach(function (b) { b.cells.forEach(function (i) { T.ok(!float[i], 'cell on two balloons'); float[i] = 1; }); T.ok(b.rope.length > 0, 'no rope'); T.ok(b.rope.every(function (i) { return f.rope[i] && !G.solid.apply(null, [f].concat(SF.XYZ(i))); }), 'rope in a wall'); var e = SF.XYZ(b.rope[b.rope.length - 1]); T.ok(G.support(f, e[0], e[1], e[2]), 'rope hangs short'); });
    for (i = 0; i < SF.N; i++) if (wall(f.id[i])) { var held = up[i] || float[i] || (f.id[i] === 1) || f.id[f.stand - L]; T.ok(held, 'no balloon at ' + SF.XYZ(i)); T.ok(!(up[i] && float[i]), 'balloon on a grounded piece'); }
    var g = G.clone(f); G.refresh(g); T.ok(G.same(f, g), 'derived data differs from a full refresh');
  }
  function random(seed, steps, f) {
    var R = new SF.RNG(seed), ids = SF.TRAY; f = f || G.create(); f.yard = 2;
    for (var k = 0; k < steps; k++) {
      var lo = R.chance(0.7) ? 8 : 1, x = R.int(lo, 24 - lo), z = R.int(lo, 24 - lo), y = R.int(0, R.chance(0.8) ? 2 : 8), p = R.next();
      if (p < 0.72) G.place(f, R.chance(0.55) ? 'block' : R.pick(ids), x, y, z, R.int(0, 3), R.int(0, 17)); else if (p < 0.9) G.remove(f, x, y, z); else if (p < 0.93) G.push(f, x, y, z); else if (p < 0.96) G.paint(f, x, y, z, R.int(0, 17)); else G.moveStand(f, x, y, z);
    }
    return f;
  }

  T.test('a new island has the stand and nothing else', function () {
    var f = G.create(); T.eq(f.stand, I(12, 0, 12)); T.eq(f.count, 0); T.eq(f.yard, 0); check(f);
    T.ok(G.solid(f, 12, 0, 12) && G.solid(f, 3, -1, 3) && !G.solid(f, 3, 0, 3) && G.open(f, 3, 0, 3) && !G.open(f, 24, 0, 3) && G.def(f, -1, 0, 0) === null);
  });
  T.test('placement rules and their reasons', function () {
    var f = G.create();
    T.eq(why(f, 'block', 12, 0, 12), 'taken'); T.eq(why(f, 'block', 4, 0, 8), 'yard'); T.eq(why(f, 'block', 0, 0, 8), 'ring'); T.eq(why(f, 'block', 8, 8, 8), 'height'); T.eq(why(f, 'block', 8, -1, 8), 'height');
    T.eq(why(f, 'block', 8, 2, 8), 'support'); T.eq(why(f, 'bath', 8, 1, 8), 'support'); T.eq(why(f, 'nonsense', 8, 0, 8), 'id'); T.eq(why(f, 'block', 8.5, 0, 8), 'height'); T.eq(why(f, 'block', NaN, 0, 8), 'height');
    put(f, 'flowers', 8, 0, 8); T.eq(why(f, 'block', 8, 1, 8), 'support', 'nothing stands on flowers'); put(f, 'block', 9, 0, 8); put(f, 'block', 9, 1, 8); T.eq(why(f, 'block', 8, 1, 8), null, 'but beside a wall it can hang');
    T.eq(why(f, 'bath', 10, 1, 8), 'support', 'thin pieces need a floor'); put(f, 'bath', 9, 2, 8); f.yard = 1; T.eq(why(f, 'block', 3, 0, 8), null); check(f);
    f.yard = 2; for (var y = 0; y < 8; y++) for (var z = 1; z < 23; z++) for (var x = 1; x < 23; x++) if (f.count < SF.CAP) G.place(f, 'block', x, y, z);
    T.eq(f.count, SF.CAP); for (y = 0; y < 8; y++) if (G.def(f, 5, y, 5) === null) break; T.eq(why(f, 'block', 5, y, 5) === 'full' || why(f, 'block', 5, y, 5) === 'support', true); check(f);
  });
  T.test('taking a floor away: things fall, land, or go back to the tray', function () {
    var f = G.create(); put(f, 'block', 8, 0, 8); put(f, 'block', 8, 1, 8); put(f, 'tramp', 8, 2, 8, 3);
    var r = G.remove(f, 8, 1, 8); T.eq(r.dropped.length, 1); T.eq(r.changes.length, 2); T.eq(f.id[I(8, 1, 8)], P.tramp.n); T.eq(f.rot[I(8, 1, 8)], 3); T.eq(r.returned.length, 0);
    put(f, 'block', 9, 0, 8); put(f, 'block', 9, 1, 8); put(f, 'block', 9, 2, 8); put(f, 'block', 8, 2, 8); put(f, 'bath', 8, 3, 8);
    r = G.remove(f, 8, 2, 8); T.eq(r.returned.join(), 'bath', 'the trampoline is in the way'); T.eq(f.count, 5); check(f);
    /* the stand lands on top, and follows when that goes too */
    T.ok(!G.moveStand(f, 8, 1, 8).ok); T.ok(G.moveStand(f, 9, 3, 8).ok); put(f, 'flag', 9, 4, 8); r = G.remove(f, 9, 2, 8); T.eq(f.stand, I(9, 2, 8)); T.eq(f.id[I(9, 3, 8)], P.flag.n, 'the flag rides along'); check(f);
    T.eq(G.remove(f, 9, 2, 8).why, 'stand'); T.eq(G.remove(f, 3, 3, 3).why, 'empty');
    f = G.create(); put(f, 'flowers', 8, 0, 8); put(f, 'block', 7, 0, 8); put(f, 'block', 7, 1, 8); put(f, 'block', 8, 1, 8); G.moveStand(f, 8, 2, 8); G.remove(f, 8, 1, 8); T.eq(f.stand, I(8, 1, 8), 'on the flowers'); T.eq(f.balloons.length, 0); check(f); G.remove(f, 8, 0, 8); T.eq(f.stand, I(8, 0, 8)); check(f);
  });
  T.test('push, restore, and back again with applyChanges', function () {
    var f = G.create(); put(f, 'block', 8, 0, 8, 0, 5); put(f, 'honey', 8, 1, 8); put(f, 'door', 9, 0, 8); var g = G.clone(f), v = f.version;
    T.eq(G.push(f, 9, 0, 8).why, 'hard'); T.eq(G.push(f, 12, 0, 12).why, 'stand'); T.eq(f.version, v, 'nothing changed');
    var r = G.push(f, 8, 0, 8); T.ok(r.ok); T.eq(f.id[I(8, 0, 8)], P.honey.n); T.ok(f.version > v); T.eq(G.restore(f, { i: I(8, 0, 8), id: 'block', rot: 0, col: 5 }).why, 'taken');
    T.ok(G.applyChanges(f, r.changes, true).ok); T.ok(G.same(f, g)); G.applyChanges(f, r.changes, false); T.eq(f.id[I(8, 1, 8)], 0);
    G.remove(f, 8, 0, 8); r = G.restore(f, { i: I(8, 0, 8), id: P.block.n, rot: 0, col: 5 }); T.ok(r.ok); T.eq(f.col[I(8, 0, 8)], 5); T.eq(r.changes[0].a.join(), '0,0,0'); check(f);
  });
  T.test('a loop with a door is a room, once', function () {
    var f = G.create(), r = ring(f, 7, 7, 10, 10, 0, [8, 7]); T.eq(r, 1); T.eq(f.rooms[0].cells.length, 4); T.eq(f.rooms[0].doors.join(), String(I(8, 0, 7))); T.eq(f.rooms[0].roofed, false); check(f);
    r = put(f, 'bath', 8, 0, 8); T.eq(r.newRooms.length, 0, 'furniture'); put(f, 'block', 9, 0, 9); T.eq(f.rooms[0].cells.length, 3); G.remove(f, 9, 0, 9);
    r = G.remove(f, 7, 0, 8); T.eq(f.rooms.length, 0); T.eq(put(f, 'window', 7, 0, 8).newRooms.length, 1);
    for (var z = 7; z < 10; z++) for (var x = 7; x < 11 - (z === 9); x++) { T.eq(f.rooms[0].roofed, false); put(f, 'roof', x, 1, z); } T.eq(f.rooms[0].roofed, true, 'corners are not needed'); check(f);
    f = G.create(); ring(f, 6, 6, 10, 9, 0, [7, 6]); put(f, 'door', 8, 0, 7); r = put(f, 'door', 8, 0, 8); T.eq(f.rooms.length, 2); T.eq(r.newRooms.length, 1, 'one of the halves is new'); check(f);
    f = G.create(); ring(f, 7, 7, 10, 10, 0); T.eq(f.rooms.length, 0, 'no door, no room');
  });
  T.test('rooms: 48 cells at most, not in mid-air, upstairs fine', function () {
    var f = G.create(); f.yard = 1; ring(f, 3, 3, 10, 12, 0, [5, 3]); T.eq(f.rooms.length, 1, '6 x 8'); ring(f, 13, 3, 20, 11, 0, [15, 3]); G.remove(f, 15, 0, 11); put(f, 'block', 14, 0, 12); put(f, 'block', 15, 0, 13); put(f, 'block', 16, 0, 12); T.eq(f.rooms.length, 2, '43 cells'); check(f);
    f = G.create(); f.yard = 1; ring(f, 3, 3, 11, 10, 0, [5, 3]); T.eq(f.rooms.length, 1, '7 x 6 = 42'); f = G.create(); f.yard = 1; ring(f, 3, 3, 11, 11, 0, [5, 3]); T.eq(f.rooms.length, 0, '7 x 7 = 49'); check(f);
    f = G.create(); ring(f, 6, 6, 9, 9, 0, [7, 6]); ring(f, 6, 6, 9, 9, 1, [7, 6]); T.eq(f.rooms.length, 1, 'a door on a door makes no room in the air');
    for (var z = 7; z < 9; z++) for (var x = 7; x < 9; x++) put(f, 'block', x, 0, z); T.eq(f.rooms.length, 1); T.eq(f.rooms[0].y, 1); check(f);
  });
  T.test('what floats gets a balloon and a rope down to the first solid', function () {
    var f = G.create(), k; for (k = 0; k < 4; k++) put(f, 'block', 8, k, 8); put(f, 'block', 9, 3, 8); put(f, 'block', 9, 3, 9); put(f, 'block', 7, 0, 8); T.eq(f.balloons.length, 0);
    var r = G.remove(f, 8, 1, 8); T.ok(r.ok); T.eq(f.balloons.length, 1); var b = f.balloons[0]; T.eq(b.cells.length, 4); T.eq(b.rope.map(SF.XYZ).join(' '), '7,2,8 7,1,8'); T.eq(b.at[1], 4); T.ok(G.solid(f, b.at[0] - 0.5, 3, b.at[2] - 0.5)); check(f);
    put(f, 'block', 8, 1, 8); T.eq(f.balloons.length, 0); T.eq(f.rope[I(7, 2, 8)], 0); check(f);
  });
  T.test('pipes pair up one end at a time and undo keeps the pairs', function () {
    var f = G.create(); put(f, 'pipe', 7, 0, 7); T.eq(f.pipes.length, 0); put(f, 'pipe', 15, 0, 7); T.eq(JSON.stringify(f.pipes), JSON.stringify([[I(7, 0, 7), I(15, 0, 7)]]));
    put(f, 'pipe', 7, 0, 9); put(f, 'pipe', 15, 0, 9); T.eq(f.pipes.length, 2); T.ok(f.col[I(7, 0, 9)] !== f.col[I(7, 0, 7)]); var g = G.clone(f);
    var a = G.push(f, 7, 0, 7); T.eq(f.pipes.length, 1); G.restore(f, { i: I(7, 0, 7), id: 'pipe', rot: 0, col: a.changes[0].a[2] }); T.ok(G.same(f, g), 'restored as it was');
    a = G.remove(f, 7, 0, 7); var b = G.remove(f, 15, 0, 9); T.eq(JSON.stringify(f.pipes), JSON.stringify([[I(15, 0, 7), I(7, 0, 9)]]), 'the two lone ends find each other');
    G.applyChanges(f, b.changes, true); G.applyChanges(f, a.changes, true); T.ok(G.same(f, g));
    f = G.create(); f.yard = 2; for (var k = 0; k < 8; k++) put(f, 'pipe', 2 + k * 2, 0, 4); T.eq(f.pipes.length, 4); check(f);
  });
  T.test('door axis, lamps, drop, paint', function () {
    var f = G.create(); put(f, 'block', 7, 0, 8); put(f, 'door', 8, 0, 8); put(f, 'block', 9, 0, 8); T.eq(G.doorAxis(f, 8, 0, 8), 0); put(f, 'block', 7, 0, 9); put(f, 'door', 7, 0, 10); put(f, 'block', 7, 0, 11); T.eq(G.doorAxis(f, 7, 0, 10), 1);
    put(f, 'lantern', 9, 1, 8); T.eq(f.lamps.join(), String(I(9, 1, 8))); T.eq(G.drop(f, 9, 6, 8), 1); T.eq(G.drop(f, 8, 6, 8), 0, 'through a door'); T.eq(G.drop(f, 5, 11, 5), 0);
    T.eq(G.paint(f, 7, 0, 8, 4).changes.length, 1); T.eq(G.paint(f, 7, 0, 8, 4).why, 'same'); T.eq(G.paint(f, 9, 1, 8, 4).why, 'id'); T.eq(G.paint(f, 7, 0, 8, 99).why, 'id'); check(f);
  });
  T.test('40 random forts, 400 edits each: rules hold, saves are exact, edits reverse', function () {
    for (var s = 0; s < 40; s++) {
      var f = random('grid' + s, 400); check(f);
      var o = G.encode(f), g = G.decode(JSON.parse(JSON.stringify(o))); T.ok(g && G.same(f, g), 'decode(encode) differs, seed ' + s); T.eq(JSON.stringify(G.encode(g)), JSON.stringify(o));
      var R = new SF.RNG(s), h = G.clone(f), log = [];
      for (var k = 0; k < 60; k++) { var x = R.int(8, 16), y = R.int(0, 3), z = R.int(8, 16), r = R.chance(0.5) ? G.remove(f, x, y, z) : R.chance(0.5) ? G.place(f, R.pick(SF.TRAY), x, y, z, 1, 2) : G.moveStand(f, x, y, z); log.push(r.changes); var n = G.clone(f); G.refresh(n); T.ok(G.same(f, n)); }
      while (log.length) G.applyChanges(f, log.pop(), true); T.ok(G.same(f, h), 'back to the start, seed ' + s);
    }
  });
  T.test('a copy is independent and versions never lie', function () {
    var f = random('copy', 300), g = G.clone(f), o = JSON.stringify(G.encode(f)); T.eq(f.version, g.version); G.place(g, 'block', 6, 0, 6); G.remove(g, 6, 0, 6); random('more', 300, g);
    T.eq(JSON.stringify(G.encode(f)), o); T.ok(f.version !== g.version); G.copy(f, g); T.ok(G.same(f, g)); T.eq(f.version, g.version); var h = G.clone(f); G.place(f, 'flowers', 1, 0, 1); G.place(h, 'block', 1, 0, 1); T.ok(f.version !== h.version);
  });
  T.test('damaged saves give null, never an exception', function () {
    var o = G.encode(random('bad', 500)), R = new SF.RNG(5), n = 0;
    [null, undefined, 0, 'x', [], {}, { cells: 5 }, { cells: '' }, { cells: '====' }, { cells: 'AAAA' }, { yard: 9, cells: o.cells }, { cells: o.cells.slice(0, 40) }, { cells: o.cells + 'AAAA' }].forEach(function (b, k) { T.eq(G.decode(b), null, 'case ' + k); });
    for (var k = 0; k < 3000; k++) { var s = o.cells.split(''); for (var j = R.int(1, 4); j > 0; j--) s[R.int(0, s.length - 1)] = String.fromCharCode(R.int(32, 126)); var f = G.decode({ yard: 2, cells: s.join('') }); if (f) { n++; if (n % 20 === 0) check(f); } }
    T.ok(G.decode({ yard: 1, cells: G.encode(G.create()).cells }).yard === 1);
  });
  T.test('size and speed with 1200 pieces', function () {
    var R = new SF.RNG(9), f = G.create(); f.yard = 2;
    for (var k = 0; k < 60000 && f.count < SF.CAP; k++) G.place(f, R.chance(0.7) ? 'block' : R.pick(SF.TRAY), R.int(1, 22), R.int(0, 7), R.int(1, 22), R.int(0, 3), R.int(0, 17));
    T.eq(f.count, SF.CAP); check(f); var o = JSON.stringify(G.encode(f)); T.ok(o.length < 10240, 'save is ' + o.length);
    G.remove(f, 5, 0, 5); var t = [], t0;
    for (k = 0; k < 3000; k++) { var x = R.int(1, 22), y = R.int(0, 7), z = R.int(1, 22); t0 = process.hrtime.bigint(); var r = k & 1 ? G.remove(f, x, y, z) : G.place(f, 'block', x, y, z); if (r.changes.length) t.push(Number(process.hrtime.bigint() - t0) / 1e6); }
    t.sort(function (a, b) { return a - b; }); T.log('save ' + o.length + ' bytes; ' + t.length + ' edits: median ' + t[t.length >> 1].toFixed(3) + ' ms, 99% ' + t[Math.floor(t.length * 0.99)].toFixed(3) + ' ms, worst ' + t[t.length - 1].toFixed(3) + ' ms');
    T.ok(t[t.length >> 1] < 0.5 && t[Math.floor(t.length * 0.99)] < 3);
  });
};
