/* SNACK FORT - nav.js and dev/forts.js. Forts here are real ones, placed through SF.grid. */
'use strict';
module.exports = function (T) {
  var SF = T.SF, G = SF.grid, nav = SF.nav, I = SF.I, KINDS = SF.RAIDER_IDS;
  function fort(yard) { var f = G.create(); f.yard = yard == null ? 2 : yard; return f; }
  function put(f, id, x, y, z, rot) { var r = G.place(f, id, x, y, z, rot || 0, 0); T.ok(r.ok, 'cannot place ' + id + ' ' + [x, y, z] + ' ' + r.why); }
  function box(f, id, a, b) { for (var y = a[1]; y <= b[1]; y++) for (var z = a[2]; z <= b[2]; z++) for (var x = a[0]; x <= b[0]; x++) if (!f.id[I(x, y, z)]) put(f, id, x, y, z); }
  function moves(r) { return r.steps.map(function (s) { return s.move; }).join(' '); }
  function has(r, m) { return r.steps.some(function (s) { return s.move === m; }); }
  /* a square of walls round the stand, inside 3x3 */
  function boxed(h, roof) { var f = fort(), y, x, z; for (y = 0; y < h; y++) for (z = 10; z <= 14; z++) for (x = 10; x <= 14; x++) if (x === 10 || x === 14 || z === 10 || z === 14) put(f, 'block', x, y, z); if (roof) box(f, 'roof', [10, h, 10], [14, h, 14]); return f; }

  T.test('open lawn: straight line, cost 11, ends beside the stand', function () {
    var f = fort(), r = nav.route(f, [0, 0, 12], 'tiptoe', 'stand'); T.eq(r.cost, 11); T.eq(r.steps.length, 11);
    T.ok(r.steps.every(function (s) { return s.dir === 0 && s.move === 'walk' && s.to[2] === 12; })); T.near(r.time, 11 / 1.6, 1e-9);
    var e = r.steps[10].to; T.ok(nav.atStand(f, e[0], e[1], e[2])); T.eq(e.join(), '11,0,12');
    T.near(nav.route(f, [0, 0, 12], 'tiptoe', 'stand', { speedMul: SF.NAV.CAKE_SPEED }).time, 11 / 1.2, 1e-9);
  });
  T.test('atStand: four sides and the top only', function () {
    var f = fort(); [[11, 0, 12], [13, 0, 12], [12, 0, 11], [12, 0, 13], [12, 1, 12]].forEach(function (p) { T.ok(nav.atStand(f, p[0], p[1], p[2]), '' + p); });
    [[11, 0, 11], [11, 1, 12], [12, 0, 12], [12, 2, 12], [10, 0, 12]].forEach(function (p) { T.ok(!nav.atStand(f, p[0], p[1], p[2]), '' + p); });
  });
  T.test('no wrap round the edges of the grid', function () {
    var f = fort(), r = nav.route(f, [23, 0, 5], 'tiptoe', [0, 0, 6]); T.eq(r.cost, 24);
    r = nav.route(f, [3, 0, 23], 'tiptoe', [3, 0, 0]); T.eq(r.cost, 23);
  });
  T.test('equal routes take the fewest turns, and keep their line when asked again halfway', function () {
    var f = fort(), r = nav.route(f, [0, 0, 0], 'tiptoe', [9, 0, 7]), t = 0; r.steps.forEach(function (s, i) { if (i && s.dir !== r.steps[i - 1].dir) t++; }); T.eq(t, 1); T.eq(r.cost, 16);
    var c = [0, 0, 0], dir, t2 = 0, n = 0, s; while ((s = nav.next(f, c, 'tiptoe', [9, 0, 7], { dir: dir }))) { if (n++ && s.dir !== dir) t2++; dir = s.dir; c = s.to; } T.eq(n, 16); T.eq(t2, 1);
  });
  T.test('door: goes round to it, knocks', function () {
    var f = boxed(2, true); G.remove(f, 14, 0, 12); put(f, 'door', 14, 0, 12);
    var r = nav.route(f, [0, 0, 12], 'tiptoe', 'stand'), d = r.steps.filter(function (s) { return s.move === 'door'; }); T.eq(d.length, 1); T.eq(d[0].to.join(), '14,0,12'); T.near(d[0].time, 1 / 1.6 + 1, 1e-9); T.ok(!has(r, 'push'));
    T.eq(nav.route(f, [0, 0, 12], 'tiptoe', 'stand', { maxCost: r.cost - 1 }), null); T.ok(nav.route(f, [0, 0, 12], 'tiptoe', 'stand', { maxCost: r.cost }));
  });
  T.test('sealed box: one push, time = hp of the piece, a fence is quicker', function () {
    var f = boxed(1, true), r = nav.route(f, [0, 0, 12], 'tiptoe', 'stand'), p = r.steps.filter(function (s) { return s.push != null; }); T.eq(p.length, 1); T.eq(p[0].move, 'push'); T.eq(p[0].time, 2); T.eq(p[0].push, I(p[0].to[0], p[0].to[1], p[0].to[2]));
    T.near(nav.route(f, [0, 0, 12], 'boss', 'stand').steps.filter(function (s) { return s.push != null; })[0].time, 0.5, 1e-9);
    G.remove(f, 10, 0, 12); put(f, 'fence', 10, 0, 12);
    f.id.forEach(function (n, i) { if (n === SF.P.block.n) { f.id[i] = SF.P.fence.n; } }); G.refresh(f);
    T.eq(nav.route(f, [0, 0, 12], 'tiptoe', 'stand').steps.filter(function (s) { return s.push != null; })[0].time, 1);
  });
  T.test('noPush: over an open-topped wall by clambering, never into a sealed one', function () {
    var f = boxed(2, false), r = nav.route(f, [0, 0, 12], 'tiptoe', 'stand', { noPush: true }); T.ok(has(r, 'clamber')); T.ok(!r.steps.some(function (s) { return s.push != null; }));
    T.eq(nav.route(boxed(2, true), [0, 0, 12], 'tiptoe', 'stand', { noPush: true }), null);
  });
  T.test('springs hop a wall 1 high, not one 2 high; climbers climb; diggers dig', function () {
    var low = boxed(1, false), high = boxed(2, false), r;
    r = nav.route(low, [0, 0, 12], 'springs', 'stand'); T.ok(has(r, 'jump')); T.ok(!has(r, 'push')); T.ok(!has(nav.route(low, [0, 0, 12], 'tiptoe', 'stand'), 'jump'));
    T.ok(!has(nav.route(high, [0, 0, 12], 'springs', 'stand'), 'jump'));
    r = nav.route(high, [0, 0, 12], 'climber', 'stand'); T.eq(moves(r).split(' ').filter(function (m) { return m === 'clamber'; }).length, 2); T.ok(!has(r, 'push'));
    r = nav.route(high, [0, 0, 12], 'digger', 'stand'); T.ok(has(r, 'dig')); var d = r.steps.filter(function (s) { return s.move === 'dig'; })[0]; T.near(d.time, 0.5 + 1 / 1.5, 1e-9);
  });
  T.test('digger: 4 solids yes, 5 no, and a rug behind the wall stops him', function () {
    function wall(n) { var f = fort(); box(f, 'block', [3, 0, 3], [2 + n, 1, 20]); return f; }
    var dug = function (f) { return has(nav.route(f, [1, 0, 12], 'digger', 'stand'), 'dig'); };
    T.ok(dug(wall(4))); T.ok(!dug(wall(5)));
    var f = boxed(2, true); box(f, 'rug', [11, 0, 11], [13, 0, 13]); T.ok(!dug(f)); G.remove(f, 11, 0, 11); T.ok(dug(f), 'one bare cell is bait');
  });
  T.test('ramp: up along its arrow only, down again, and it is one walking step', function () {
    var f = fort(); box(f, 'block', [8, 0, 11], [10, 0, 13]); put(f, 'ramp', 7, 0, 12, 0); var r = nav.route(f, [5, 0, 12], 'tiptoe', [9, 1, 12]);
    T.eq(moves(r), 'walk ramp walk walk'); T.eq(r.steps[1].to.join(), '7,1,12'); T.eq(r.cost, 4);
    r = nav.route(f, [9, 1, 12], 'tiptoe', [5, 0, 12]); T.eq(moves(r), 'walk walk ramp walk'); T.eq(r.steps[2].to.join(), '6,0,12'); T.near(r.steps[2].time, 1 / 1.6, 1e-9);
    T.ok(!has(nav.route(f, [7, 0, 10], 'tiptoe', [9, 1, 12], { noPush: true }), 'jump'));
    f = fort(); box(f, 'block', [8, 0, 11], [10, 0, 13]); put(f, 'ramp', 7, 0, 12, 2); r = nav.route(f, [5, 0, 12], 'tiptoe', [9, 1, 12]); T.ok(!has(r, 'ramp'));
  });
  T.test('off an edge: drop for 1-2 levels, parasol for more, with the right times', function () {
    var f = fort(); box(f, 'block', [8, 0, 12], [8, 4, 12]);
    var r = nav.route(f, [8, 5, 12], 'tiptoe', [6, 0, 12]); T.eq(moves(r), 'float walk'); T.eq(r.steps[0].to.join(), '7,0,12'); T.near(r.steps[0].time, 1 / 1.6 + 5 / 3, 1e-9); T.near(r.cost, 1 + 2.5 + 1, 1e-9);
    f = fort(); box(f, 'block', [8, 0, 12], [8, 1, 12]); r = nav.route(f, [8, 2, 12], 'tiptoe', [6, 0, 12]); T.eq(moves(r), 'drop walk'); T.near(r.steps[0].time, 1 / 1.6 + 0.3, 1e-9);
  });
  T.test('out again with a cake, from inside a solid cell, from a rope, from thin air', function () {
    var f = boxed(3, true), k; for (k in KINDS) { T.ok(nav.route(f, [11, 0, 12], KINDS[k], 'exit', { speedMul: 0.75 })); T.ok(nav.route(f, [10, 0, 12], KINDS[k], 'stand')); T.ok(nav.route(f, [10, 1, 12], KINDS[k], 'exit')); T.ok(nav.route(f, [3, 6, 3], KINDS[k], 'exit')); }
    var r = nav.route(f, [11, 0, 12], 'tiptoe', 'exit'), e = r.steps[r.steps.length - 1].to; T.ok(SF.GATES.some(function (g) { return g.cell.join() === e.join(); })); T.ok(nav.atGoal(f, e, 'exit'));
    f = SF.dev.build('floating'); var rope = f.rope.indexOf(1); T.ok(rope >= 0, 'a rope'); T.ok(has(nav.route(f, SF.XYZ(rope), 'tiptoe', 'stand'), 'clamber'));
  });
  T.test('doors in the air hold a climber: a stack of doors, a door on a floating fort', function () {
    var f = fort(), y; for (y = 0; y < 5; y++) put(f, 'door', 12 - 4, y, 8); put(f, 'block', 8, 5, 8); T.ok(G.moveStand(f, 8, 6, 8).ok);
    KINDS.forEach(function (k) { T.ok(nav.route(f, [0, 0, 12], k, 'stand'), 'doors ' + k); });
    f = fort(); for (y = 0; y < 4; y++) put(f, 'block', 9, y, 9); put(f, 'block', 9, 4, 9); put(f, 'door', 8, 4, 9); for (y = 0; y < 4; y++) G.remove(f, 9, y, 9); T.ok(G.moveStand(f, 9, 5, 9).ok);
    KINDS.forEach(function (k) { T.ok(nav.route(f, [0, 0, 12], k, 'stand'), 'floating door ' + k); T.ok(nav.route(f, [8, 5, 9], k, 'exit'), 'out ' + k); });
  });

  T.test('ribbon: from the gate to the stand, cached until the fort changes, per fort', function () {
    var f = fort(), a = nav.ribbon(f, 0); T.eq(a[0].join(), '0,0,12'); T.eq(a.length, 12); T.ok(nav.ribbon(f, 0) === a, 'cached'); T.ok(nav.ribbon(f, 1) !== a);
    box(f, 'block', [9, 0, 9], [9, 0, 15]); var b = nav.ribbon(f, 0); T.ok(b !== a && b.length > a.length, 'bends round the wall'); T.ok(b.every(function (c) { return !G.solid(f, c[0], c[1], c[2]); }));
    var c = G.clone(f); T.ok(nav.ribbon(c, 0) !== b); G.moveStand(f, 5, 0, 12); T.eq(nav.ribbon(f, 0).length, 5);
  });
  T.test('comfy: 3 steps in the open, 10 in a room, walls count, only wanted ones', function () {
    var f = fort(), yes = function () { return true; }; put(f, 'bath', 6, 0, 6);
    T.eq(nav.comfy(f, 9, 0, 6, yes).steps, 3); T.eq(nav.comfy(f, 10, 0, 6, yes), null); T.eq(nav.comfy(f, 8, 0, 6, function () { return false; }), null); T.eq(nav.comfy(f, 7, 0, 6, yes).i, I(6, 0, 6));
    box(f, 'block', [7, 0, 5], [7, 0, 7]); T.eq(nav.comfy(f, 8, 0, 6, yes), null, 'round the wall is more than 3');
    f = SF.dev.build('house6'); var r = nav.comfy(f, 8, 0, 16, yes); T.ok(r && f.id[r.i] === SF.P.bed.n && r.steps === 2, JSON.stringify(r));
    T.ok(nav.comfy(f, 4, 0, 12, yes), 'the house pulls him in from outside the door'); T.eq(nav.comfy(f, 0, 0, 0, yes), null);
    r = nav.comfy(f, 8, 0, 16, function (i) { return f.id[i] === SF.P.bath.n; }); T.eq(f.id[r.i], SF.P.bath.n);
  });
  T.test('hero walk: shortest, hops 1 up, drops, doors, round toys, null when shut out', function () {
    var f = fort(), w = nav.walk(f, [5, 0, 5], [9, 0, 5]); T.eq(w.length, 4); T.eq(w[3].join(), '9,0,5'); T.eq(w[0].join(), '6,0,5'); T.eq(nav.walk(f, [5, 0, 5], [5, 0, 5]).length, 0);
    put(f, 'honey', 7, 0, 5); w = nav.walk(f, [5, 0, 5], [9, 0, 5]); T.eq(w.length, 6); T.ok(w.every(function (c) { return !(c[0] === 7 && c[2] === 5); })); w = nav.walk(f, [5, 0, 5], [7, 0, 5]); T.eq(w.length, 2, 'the toy itself is fine when tapped'); T.ok(nav.hazard(f, 7, 0, 5) && !nav.hazard(f, 6, 0, 5));
    put(f, 'glove', 7, 0, 7, 1); w = nav.walk(f, [6, 0, 8], [8, 0, 8]); T.ok(w.every(function (c) { return c.join() !== '7,0,8'; }), 'not in front of the glove'); T.eq(nav.walk(f, [6, 0, 8], [7, 0, 8]).length, 1);
    f = fort(); box(f, 'block', [8, 0, 8], [8, 0, 8]); box(f, 'block', [9, 0, 8], [9, 1, 8]); w = nav.walk(f, [7, 0, 8], [9, 2, 8]); T.eq(w.map(String).join(' '), '8,1,8 9,2,8');
    w = nav.walk(f, [9, 2, 8], [10, 0, 8]); T.eq(w.length, 1, 'any drop'); T.eq(nav.walk(f, [7, 0, 8], [10, 1, 8]).slice(-1)[0].join(), '10,0,8', 'a target in the air is the floor under it');
    w = nav.walk(fort(), [11, 0, 12], [13, 0, 12]); T.eq(w.length, 4, 'round the stand, not over it');
    f = boxed(2, false); T.ok(nav.walk(f, [5, 0, 12], [11, 0, 12]).some(function (c) { return c[1] === 2; }), 'up a wall two high'); T.eq(nav.walk(boxed(3, false), [5, 0, 12], [11, 0, 12]), null, 'three is too high');
    f = fort(); box(f, 'block', [8, 0, 1], [8, 2, 4]); box(f, 'block', [8, 0, 6], [8, 2, 22]); put(f, 'honey', 8, 0, 5); T.eq(nav.walk(f, [5, 0, 5], [11, 0, 5]).length, 6, 'over his own toy when there is no other way near');
    f = boxed(2, true); T.eq(nav.walk(f, [5, 0, 12], [11, 0, 12]), null); G.remove(f, 10, 0, 12); put(f, 'door', 10, 0, 12); T.ok(nav.walk(f, [5, 0, 12], [11, 0, 12])); T.eq(nav.walk(f, [5, 0, 12], [10, 1, 12]), null, 'into a wall');
  });
  T.test('never changes the fort, same answer twice', function () {
    var f = SF.dev.build('castle'), id = f.id.slice(), v = f.version, a = JSON.stringify(nav.route(f, [0, 0, 12], 'digger', 'stand')); nav.walk(f, [0, 0, 0], [8, 0, 8]); nav.ribbon(f, 2);
    T.eq(JSON.stringify(nav.route(f, [0, 0, 12], 'digger', 'stand')), a); T.eq(f.version, v); T.ok(id.every(function (n, i) { return n === f.id[i]; }));
  });

  /* steps must be physically possible: check a whole route on the fort, applying pushes */
  function follow(f, from, r) {
    var g = G.clone(f), c = from;
    r.steps.forEach(function (s) {
      T.ok(s.time > 0 && s.dir >= 0 && s.dir < 4, 'time/dir'); if (s.push != null) { T.ok(G.push(g, SF.XYZ(s.push)[0], SF.XYZ(s.push)[1], SF.XYZ(s.push)[2]).ok, 'push ' + SF.XYZ(s.push)); }
      T.ok(G.open(g, s.to[0], s.to[1], s.to[2]), s.move + ' into something at ' + s.to); T.ok(Math.abs(s.to[0] - c[0]) + Math.abs(s.to[2] - c[2]) <= (s.move === 'dig' ? 5 : 1), 'too far'); c = s.to;
    });
    return g;
  }
  T.test('fuzz: 1200 legal forts, all raiders reach the cakes and get out; route times', function () {
    var rng = new SF.RNG(5), pool = ['block', 'block', 'block', 'block', 'roof', 'window', 'fence', 'door', 'ramp', 'glove', 'trapdoor', 'pipe', 'rug', 'honey', 'flowers'], n = 0, sum = 0, worst = 0, k, j;
    for (k = 0; k < 1200; k++) {
      var f = fort(), many = k % 4 === 0 ? rng.int(200, 1100) : rng.int(5, 40);
      for (j = 0; j < many; j++) {
        var id = rng.pick(pool), x = rng.int(1, 22), y = rng.int(0, 7), z = rng.int(1, 22), sx = k % 4 ? rng.int(0, 5) : 0, sy = k % 4 ? rng.int(0, 4) : 0, sz = k % 4 ? rng.int(0, 5) : 0;
        for (var c = y; c <= Math.min(7, y + sy); c++) for (var b = z; b <= Math.min(22, z + sz); b++) for (var a = x; a <= Math.min(22, x + sx); a++) G.place(f, id, a, c, b, rng.int(0, 3), 0);
      }
      for (j = 0; j < 12; j++) G.moveStand(f, rng.int(1, 22), rng.int(0, 7), rng.int(1, 22));
      for (j = 0; j < 60; j++) G.remove(f, rng.int(1, 22), rng.int(0, 7), rng.int(1, 22));          /* leaves parts floating */
      var gate = SF.GATES[k % 4].cell, kind = KINDS[k % 5], t0 = performance.now(), r = nav.route(f, gate, kind, 'stand'), dt = performance.now() - t0; n++; sum += dt; if (k > 30) worst = Math.max(worst, dt);
      T.ok(r, 'fort ' + k + ': ' + kind + ' cannot reach the stand at ' + SF.XYZ(f.stand));
      var g = follow(f, gate, r), at = r.steps.length ? r.steps[r.steps.length - 1].to : gate, out = nav.route(g, at, kind, 'exit', { speedMul: 0.75 }); T.ok(out, 'fort ' + k + ': no way out'); follow(g, at, out);
      var p = [rng.int(0, 23), rng.int(0, 8), rng.int(0, 23)]; if (SF.I(p[0], p[1], p[2]) !== f.stand) { T.ok(nav.route(f, p, kind, 'stand'), 'fort ' + k + ' from ' + p); T.ok(nav.route(f, p, kind, 'exit'), 'fort ' + k + ' out from ' + p); }
    }
    T.log('routes ' + n + ', average ' + (sum / n).toFixed(3) + ' ms, worst ' + worst.toFixed(2) + ' ms'); T.ok(sum / n < 0.5, 'average too slow'); T.ok(worst < 15, 'worst too slow');
  });

  /* ---------------- the named forts ---------------- */
  T.test('every dev fort builds without a refused piece, and has a ribbon and a way out', function () {
    var want = ['nothing', 'sealed', 'cube', 'tower', 'mushroom', 'floating', 'maze', 'corridorTramps', 'corridorMix', 'starterHouse', 'house6', 'castle', 'bigCastle'], line = [];
    want.forEach(function (n) {
      var f = SF.dev.build(n); T.ok(f, n); T.eq(SF.dev.lastFails.join('; '), '', n); line.push(n + ' ' + f.count);
      for (var g = 0; g < 4; g++) T.ok(nav.ribbon(f, g).length > 1, n + ' ribbon ' + g);
      var e = SF.grid.encode(f), d = SF.grid.decode(JSON.parse(JSON.stringify(e))); T.ok(d && d.id.every(function (v, i) { return v === f.id[i]; }), n + ' save round trip');
      SF.PIECES.forEach(function (p) { if (p && p.toy) { var c = 0; f.id.forEach(function (v) { if (v === p.n) c++; }); T.ok(c <= p.max, n + ' has ' + c + ' ' + p.id); } });
    });
    T.log(line.join(', ')); T.eq(SF.dev.build('nope'), null);
  });
  T.test('dev forts are what they say: rooms, balloon, door-only ways in', function () {
    var h = SF.dev.build('house6'), s = SF.dev.build('starterHouse'), c = SF.dev.build('castle'), b = SF.dev.build('bigCastle');
    T.ok(h.rooms.length >= 2, 'house6 rooms ' + h.rooms.length); T.ok(s.rooms.length >= 1); T.ok(c.rooms.length >= 2, 'castle rooms ' + c.rooms.length); T.ok(b.rooms.length >= 5, 'big rooms ' + b.rooms.length); T.eq(SF.dev.build('floating').balloons.length, 1);
    T.ok(c.count >= 320 && c.count <= 430, 'castle ' + c.count); T.ok(b.count >= 850 && b.count <= SF.CAP, 'bigCastle ' + b.count); T.eq(b.pipes.length, 1);
    [h, s, c, b].forEach(function (f, i) { var r = nav.route(f, SF.GATES[0].cell, 'tiptoe', 'stand'); T.ok(!r.steps.some(function (q) { return q.push != null || q.move === 'clamber'; }), ['house6', 'starter', 'castle', 'big'][i] + ' has an honest way in: ' + moves(r)); });
    T.ok(nav.walk(b, [23, 0, 11], [14, 2, 13]), 'Capy can walk upstairs in the big castle');
  });
};
