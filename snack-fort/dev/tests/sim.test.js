'use strict';
/* SNACK FORT - sim.js: what every toy does to a cheetah and to Capy, the rules of a night, and a long fuzz. */
module.exports = function (T) {
  var SF = T.SF, sim = SF.sim, g = SF.grid, DT = SF.DT, I = SF.I;
  var RACTS = 'wait walk door push squeeze clamber drop float jump dig fly land stuck bathe hop slide sink pipe grab sleep giggle run trip refuse'.split(' ');
  var HACTS = 'idle walk hop fall fly stuck bathe slide sink pipe nap bubble swing'.split(' ');

  /* ---------- helpers ---------- */
  function fort(list, stand) {                    /* [[id,x,y,z,rot]...] */
    var f = g.create(); f.yard = 2;
    (list || []).forEach(function (p) { var r = g.place(f, p[0], p[1], p[2], p[3], p[4] || 0, 0); T.ok(r.ok, 'place ' + p.join() + ' ' + r.why); }); if (stand) T.ok(g.moveStand(f, stand[0], stand[1], stand[2]).ok, 'stand'); return f;
  }
  function box(id, x0, y0, z0, x1, y1, z1, skip) { var a = []; for (var y = y0; y <= y1; y++) for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) if (!skip || skip.indexOf([x, y, z].join()) < 0) a.push([id, x, y, z]); return a; }
  /* the lane from the west gate: walls on both sides of z 12, x 1..n */
  function lane(toys, n) { return box('block', 1, 0, 11, n || 9, 1, 11).concat(box('block', 1, 0, 13, n || 9, 1, 13), toys); }
  function night(f, o) { o = o || {}; o.mode = 'night'; o.fort = f; o.night = o.night || 4; o.list = o.list || ['tiptoe']; var S = sim.create(o); if (!o.hero) park(S); S.log = []; return S; }
  function park(S) { var h = S.heroes[0]; h.x = h.ox = 22.5; h.z = h.oz = 22.5; h.y = h.oy = 0; h.cell = [22, 0, 22]; }
  function tick(S, inp) { sim.step(S, inp); S.events.forEach(function (e) { S.log.push({ t: S.t, type: e.type, id: e.id, i: e.i, r: e.r, h: e.h, first: e.first, n: e.n, a: e.a, b: e.b, fell: e.fell, on: e.on, how: e.how, open: e.open, x: e.x, y: e.y, z: e.z, cell: (e.r || e.h || { cell: [] }).cell.slice() }); }); }
  function until(S, fn, max, what, inp) { var t = 0; while (!fn(S)) { if (t > (max || 30)) T.fail('waited for ' + (what || fn) + '; last: ' + S.log.slice(-6).map(function (e) { return e.type + ':' + (e.id || '') + '@' + e.t.toFixed(1); }).join(' ')); tick(S, typeof inp === 'function' ? inp(S) : inp); t += DT; } return t; }
  function find(S, type, id) { return S.log.filter(function (e) { return e.type === type && (id === undefined || e.id === id); }); }
  function saw(type, id) { return function (S) { return find(S, type, id).length > 0; }; }
  function cakes(S) { return S.cakes.stand + S.cakes.lost + S.cakes.loose.length + S.raiders.filter(function (r) { return r.cake && r.going !== 'gone'; }).length; }
  function raider(S) { until(S, function (S) { return S.raiders.length > 0; }, 10, 'a raider'); return S.raiders[0]; }
  function hero(f, x, z, o) { var S = sim.create(Object.assign({ mode: 'day', fort: f }, o)); S.log = []; var h = S.heroes[0]; h.x = h.ox = x + 0.5; h.z = h.oz = z + 0.5; h.y = h.oy = 0; h.cell = [x, 0, z]; return S; }
  function go(mx, mz, swing) { return [{ mx: mx, mz: mz, swing: !!swing, go: null, hunt: null }]; }

  /* ---------- the flight function ---------- */
  T.test('fly: arc, bonk, roof, big drop, the edge of the world', function () {
    var P = SF.TOY.tramp.profile, f = fort([]), r = sim.fly(f, [5, 0, 5], 0, P);
    T.eq(JSON.stringify(r.cells), '[[6,2,5],[7,3,5],[8,2,5],[9,0,5]]'); T.eq(r.end.join(), '9,0,5'); T.eq(r.fell, 0); T.eq(r.bonk, false);
    r = sim.fly(fort(box('block', 8, 0, 5, 8, 4, 5)), [5, 0, 5], 0, P); T.eq(r.end.join(), '7,0,5', 'stops before the wall'); T.eq(r.bonk, true);
    r = sim.fly(fort(box('block', 7, 0, 5, 7, 2, 5)), [5, 0, 5], 0, P); T.eq(r.end.join(), '9,0,5', 'over a wall 3 high at the top of the arc');
    r = sim.fly(fort(box('block', 4, 0, 4, 4, 1, 4).concat(box('block', 4, 1, 5, 9, 1, 5))), [5, 0, 5], 0, P); T.ok(r.cells.every(function (c) { return c[1] === 0; }), 'stays under the roof'); T.eq(r.end.join(), '9,0,5');
    f = fort(box('block', 5, 0, 5, 5, 3, 5)); r = sim.fly(f, [5, 4, 5], 0, P); T.eq(r.fell, 4); T.eq(r.end.join(), '9,0,5');
    r = sim.fly(fort([]), [22, 0, 5], 0, P); T.eq(r.end.join(), '23,0,5'); T.eq(r.bonk, true); r = sim.fly(fort([]), [5, 0, 5], 3, SF.TOY.whoopee.profile); T.eq(r.end.join(), '5,0,3');
  });

  /* ---------- toys and cheetahs ---------- */
  T.test('trampoline: squash, flight along its arrow for 0.9 s, a star, re-arms', function () {
    var S = night(fort([['tramp', 5, 0, 12, 1]])); until(S, saw('land'), 20); var y = find(S, 'toy', 'tramp')[0], fl = find(S, 'fly', 'tramp')[0], l = find(S, 'land')[0];
    T.near(fl.t - y.t, 0.12, 0.03, 'anticipation'); T.near(l.t - fl.t, 0.9, 0.05); T.eq(l.cell.join(), '5,0,16'); T.eq(y.first, true); T.eq(find(S, 'star', 'tramp').length, 1); T.eq(S.raiders[0].stars.join(), 'tramp');
    var st = S.toys[I(5, 0, 12)]; T.ok(st.usedAt < S.t && st.readyAt - st.usedAt >= 1); T.eq(S.raiders[0].act, 'land'); var t = until(S, function (S) { return S.raiders[0].act !== 'land'; }, 2); T.ok(t > 0.15 && t < 0.4, 'a short recover');
  });
  T.test('each kind works twice, one star; the third time he taps his nose', function () {
    var S = night(fort(lane([['honey', 3, 0, 12], ['honey', 5, 0, 12], ['honey', 7, 0, 12]]))); until(S, saw('refuse', 'honey'), 40); var r = S.raiders[0];
    var y = find(S, 'toy', 'honey'); T.eq(y.length, 2); T.eq(y[0].first, true); T.eq(y[1].first, false); T.eq(r.stars.join(), 'honey'); T.eq(r.uses.honey, 2); T.eq(find(S, 'refuse')[0].i, I(7, 0, 12)); T.eq(find(S, 'star').length, 1);
    T.near(find(S, 'step').filter(function (e) { return e.t > y[0].t; })[0].t - y[0].t, 3, 0.5, 'stuck three seconds'); until(S, saw('grab'), 20);
  });
  T.test('others step over the one in the honey', function () {
    var S = night(fort([['honey', 5, 0, 12]]), { list: ['tiptoe', 'tiptoe'], night: 3 }); S.queue[1].t = S.queue[0].t + 1.2; until(S, function (S) { return S.raiders.length === 2 && S.raiders[1].cell[0] > 6; }, 20, 'second passes');
    T.eq(S.raiders[0].act, 'stuck'); T.eq(S.toys[I(5, 0, 12)].by, S.raiders[0].uid); T.eq(S.raiders[1].stars.length, 0);
  });
  T.test('whoopee: back two cells, and neighbours within two cells hop and get the star', function () {
    var S = night(fort([['whoopee', 6, 0, 12]]), { list: ['tiptoe', 'tiptoe', 'tiptoe'], night: 3 }); S.queue[1].t = S.queue[0].t + 0.7; S.queue[2].t = S.queue[0].t + 5; until(S, saw('toy', 'whoopee'), 20); var A = S.raiders[0], B = S.raiders[1];
    T.eq(A.cell.join(), '6,0,12'); T.eq(B.act, 'hop'); T.eq(B.stars.join(), 'whoopee'); var bx = B.cell[0]; until(S, function () { return A.act === 'land'; }, 2); T.eq(A.cell.join(), '4,0,12', 'leapt back'); until(S, function () { return B.act !== 'hop' && B.act !== 'land'; }, 2); T.ok(B.cell[0] === bx - 1, 'one cell away');
  });
  T.test('boxing glove: whoever enters the cell in front flies four cells', function () {
    var S = night(fort([['glove', 6, 0, 13, 3]])); until(S, saw('land'), 20); var y = find(S, 'toy', 'glove')[0];
    T.eq(y.cell.join(), '6,0,12'); T.eq(find(S, 'land')[0].cell.join(), '6,0,8'); T.near(find(S, 'land')[0].t - find(S, 'fly')[0].t, SF.TOY.glove.time, 0.05); T.near(S.raiders[0].actLen, 0.55, 1e-9, 'flat on his back for a moment'); T.eq(S.raiders[0].stars.join(), 'glove'); T.ok(S.raiders[0].y === 0);
  });
  T.test('soap: slides on at 5 cells a second, at most six, off an edge too', function () {
    var S = night(fort([['soap', 3, 0, 12]])); until(S, function (S) { return S.raiders[0] && S.raiders[0].act === 'slide'; }, 20); var t = until(S, function (S) { return S.raiders[0].act !== 'slide'; }, 5); T.eq(S.raiders[0].cell.join(), '9,0,12'); T.near(t, 0.1 + 6 / 5, 0.08);
    S = night(fort([['soap', 3, 0, 12], ['block', 6, 0, 12], ['block', 6, 1, 12]])); until(S, saw('bonk'), 20); T.eq(S.raiders[0].cell.join(), '5,0,12');
    S = night(fort([['soap', 3, 0, 12], ['soap', 6, 0, 12]])); until(S, function (S) { return S.raiders[0] && S.raiders[0].cell[0] === 11; }, 20, 'one long slide'); T.eq(S.raiders[0].uses.soap, 1); T.eq(find(S, 'toy', 'soap').length, 2);
    S = night(fort([['soap', 3, 0, 12], ['honey', 6, 0, 12]])); until(S, saw('chain'), 20); T.eq(find(S, 'chain')[0].a + find(S, 'chain')[0].b, 'soaphoney'); T.eq(S.raiders[0].act, 'stuck');
  });
  T.test('bath: heart eyes, a detour through the door of a room, four seconds, busy for others, then giggles home', function () {
    var walls = box('block', 6, 0, 8, 12, 0, 8).concat(box('block', 6, 0, 11, 12, 0, 11, ['8,0,11']), box('block', 6, 0, 9, 6, 0, 10), box('block', 12, 0, 9, 12, 0, 10), [['door', 8, 0, 11], ['bath', 11, 0, 9]]), f = fort(walls, [14, 0, 14]); T.eq(f.rooms.length, 1);
    var S = night(f, { night: 1 }), r = raider(S); until(S, function () { return r.wants !== null; }, 15, 'heart eyes'); T.eq(r.wants, I(11, 0, 9)); T.ok(r.cell[2] >= 11, 'from outside');
    until(S, saw('toy', 'bath'), 15); T.ok(find(S, 'door')[0].open); T.eq(r.act, 'bathe'); T.eq(S.toys[I(11, 0, 9)].by, r.uid); T.near(until(S, function () { return r.act !== 'bathe'; }, 6), 4, 0.05); T.eq(r.act, 'giggle', 'one star is enough on night 1'); T.ok(saw('full')(S)); T.near(S.toys[I(11, 0, 9)].readyAt - S.t, 2, 0.05, 'refills');
    until(S, saw('gone'), 12); T.eq(find(S, 'gone')[0].how, 'home'); until(S, function (S) { return S.over; }, 3); T.eq(S.result.home, 1); T.eq(S.result.kept, 8); T.eq(S.cakes.stand, 8);
  });
  T.test('no detour for a bath four steps away in the open; three steps is close enough', function () {
    [[8, 0], [10, 1]].forEach(function (q) { var S = night(fort([['bath', 5, 0, q[0] ]])); until(S, function (S) { return saw('grab')(S) || saw('toy', 'bath')(S); }, 30); T.eq(find(S, 'toy', 'bath').length, q[1]); });
  });
  T.test('bed: only after a star, then he sleeps till dawn and the night can end', function () {
    var S = night(fort([['bed', 5, 0, 12]])); until(S, saw('grab'), 20); T.eq(find(S, 'sleep').length, 0);
    S = night(fort([['honey', 3, 0, 12], ['bed', 5, 0, 12]])); until(S, saw('sleep'), 20); var r = S.raiders[0]; T.eq(r.act, 'sleep'); T.eq(find(S, 'chain').length, 1); T.eq(r.stars.join(), 'honey', 'a bed gives no star'); T.near(until(S, function (S) { return S.over; }, 60), 1.2, 0.1); T.eq(S.result.slept, 1); T.eq(S.result.pairs.join(), 'honey>bed'); T.eq(S.result.home, 0); T.eq(S.result.kept, 8);
  });
  T.test('trapdoor: looks solid for 0.3 s, then down; three levels is a Big Fall; on the lawn he pops back up', function () {
    var S = night(fort([['ramp', 4, 0, 12, 0], ['block', 5, 0, 12], ['trapdoor', 6, 0, 12]], [7, 0, 12])); S.fort.id[I(6, 0, 12)] = SF.P.trapdoor.n; until(S, saw('toy', 'trapdoor'), 20); var r = S.raiders[0]; T.eq(r.act, 'sink'); T.eq(r.cell.join(), '6,1,12'); var low = 9; until(S, function () { low = Math.min(low, r.y); return r.act !== 'sink'; }, 4); T.ok(low < 0.2, 'in the box'); T.eq(r.cell.join(), '6,1,12'); T.eq(r.stars.join(), 'trapdoor');
    var tower = box('block', 5, 0, 12, 5, 3, 12).concat([['trapdoor', 6, 3, 12], ['block', 7, 3, 12]]), f = fort(tower, [7, 4, 12]); S = night(f, { list: ['climber'] }); until(S, saw('bigfall'), 40, 'the big fall'); r = S.raiders[0];
    T.eq(r.cell.join(), '6,0,12'); T.near(find(S, 'bigfall')[0].t - find(S, 'toy', 'trapdoor')[0].t, 0.3 + Math.sqrt(8 / 24), 0.08); T.eq(r.stars.join(), 'trapdoor,bigfall'); until(S, saw('full'), 3);
  });
  T.test('pipe: in one end, out of the other, and the only teleport there is', function () {
    var S = night(fort([['pipe', 5, 0, 13, 3], ['pipe', 5, 0, 18, 0]])); T.eq(S.fort.pipes.length, 1); until(S, saw('toy', 'pipe'), 20); var r = S.raiders[0], j = 0; T.eq(r.cell.join(), '5,0,12');
    until(S, function () { if (r.tele) { j++; T.eq(r.ox, 5.5); T.eq(r.oz, 18.5); } return saw('land')(S); }, 3); T.eq(j, 1); T.eq(find(S, 'land')[0].cell.join(), '7,0,18'); T.near(find(S, 'fly')[0].t - find(S, 'toy')[0].t, 0.4, 0.04); T.eq(r.stars.join(), 'pipe');
    S = night(fort([['pipe', 5, 0, 13, 3]])); until(S, saw('grab'), 20); T.eq(find(S, 'toy').length, 0, 'a lone end does nothing');
  });
  T.test('chains: landing on an armed toy fires it at once; b within 3 s of leaving a', function () {
    var S = night(fort([['tramp', 5, 0, 12, 1], ['honey', 5, 0, 16], ['soap', 6, 0, 16]])); until(S, saw('toy', 'honey'), 20); T.near(find(S, 'toy', 'honey')[0].t - find(S, 'land')[0].t, 0, 1e-6); var c = find(S, 'chain')[0]; T.eq(c.a + '>' + c.b + c.n, 'tramp>honey2'); until(S, saw('full'), 5); T.near(find(S, 'full')[0].t - find(S, 'toy', 'honey')[0].t, 3, 0.1, 'he giggles when the honey lets go');
    S = night(fort([['honey', 3, 0, 12], ['whoopee', 8, 0, 12]])); until(S, saw('toy', 'whoopee'), 20); T.eq(find(S, 'chain').length, 0, '3.1 s of walking is too long'); S = night(fort([['honey', 3, 0, 12], ['whoopee', 6, 0, 12]])); until(S, saw('toy', 'whoopee'), 20); T.eq(find(S, 'chain').length, 1);
  });

  /* ---------- routes, cupcakes, kinds ---------- */
  T.test('stealing: 1 s at the stand, 75% speed, lost only at the gate; a toy makes him drop it, Capy brings it back', function () {
    var S = night(fort([])), r = raider(S); until(S, saw('grab'), 20); var t0 = S.t; T.eq(r.cake, true); T.eq(S.cakes.stand, 7); T.eq(cakes(S), 8); T.eq(S.cakes.lost, 0); until(S, saw('stolen'), 20); T.near(S.t - t0, 11 / 1.2, 0.3); T.eq(S.cakes.lost, 1); T.eq(cakes(S), 8); until(S, saw('gone'), 5); T.eq(find(S, 'gone')[0].how, 'stole'); T.ok(r.x < -2); until(S, function (S) { return S.over; }, 3); T.eq(S.result.kept, 7); T.eq(S.result.home, 0);
    S = night(fort([['tramp', 11, 0, 12, 1]])); r = raider(S); S.toys[I(11, 0, 12)] = { readyAt: 99, usedAt: 0, by: null, n: SF.P.tramp.n }; until(S, function () { return r.act === 'grab'; }, 20); r.sat.length = 0; until(S, function () { return r.actT > 0.9; }, 2); S.toys[I(11, 0, 12)].readyAt = 0; until(S, saw('dropcake'), 5); T.eq(r.cake, false); T.eq(r.going, 'in'); T.eq(S.cakes.loose.length, 1); T.eq(cakes(S), 8);
    var c = S.cakes.loose[0]; T.eq([c.x, c.y, c.z].join(), '11.5,0,12.5'); until(S, saw('rescue'), 20, 'rescue', function (S) { return [{ mx: 0, mz: 0, go: [11, 0, 12] }]; }); T.eq(S.cakes.loose.length, 0); T.eq(cakes(S), 8); T.eq(S.cakes.lost, 0);
  });
  T.test('night 1: sleepy Tiptoe trips after 25 s, or at the gate, and never costs a cupcake', function () {
    var S = night(fort([]), { night: 1 }); until(S, function (S) { return S.over; }, 60); T.ok(saw('grab')(S)); T.eq(find(S, 'stolen').length, 0); T.eq(find(S, 'gone')[0].how, 'trip'); T.eq(S.result.kept, 8); T.eq(S.result.trip, 1); T.eq(S.result.home, 1);
    S = night(SF.dev.build('maze'), { night: 1 }); var r = raider(S), born = S.t; until(S, function () { return r.act === 'trip'; }, 40, 'the trip'); T.near(S.t - born, 25, 2.1);
  });
  T.test('blocked: pushes a piece out (it is real, the child\'s fort is not touched), Capy puts it back', function () {
    var f = SF.dev.build('sealed'), n = f.count, S = night(f), r = raider(S); until(S, function () { return r.act === 'push'; }, 20); T.near(until(S, saw('push'), 4), 2, 0.05, 'two seconds'); T.eq(f.count, n); T.eq(S.fort.count, n - 1); T.eq(S.pushed.length, 1); var p = S.pushed[0]; T.eq(p.id, 'block'); T.eq(S.fort.id[p.i], 0);
    until(S, saw('stolen'), 30); var h = S.heroes[0], c = SF.XYZ(p.i); until(S, saw('restore'), 20, 'restore', function () { return [{ mx: 0, mz: 0, go: [c[0] - 1, 0, c[2]] }]; }); T.eq(S.fort.count, n); T.eq(S.pushed.length, 0); T.eq(find(S, 'restore')[0].h, h);
  });
  T.test('springs jumps, climber climbs fast, digger digs, the Boss pushes in half a second and jams in doors', function () {
    var ring = box('block', 10, 0, 10, 14, 0, 14).filter(function (p) { return p[1] === 10 || p[1] === 14 || p[3] === 10 || p[3] === 14; }), high = ring.concat(ring.map(function (p) { return ['block', p[1], 1, p[3]]; })), acts, S, r;
    function watch(list, kind) { S = night(fort(list), { list: [kind], night: 11, len: 90 }); r = raider(S); acts = {}; until(S, function () { acts[r.act] = (acts[r.act] || 0) + DT; return saw('grab')(S); }, 60, kind); return S; }
    watch(ring, 'springs'); T.near(acts.jump, 0.6, 0.05); T.ok(!acts.push); watch(high, 'climber'); T.near(acts.clamber, 1.4, 0.1); T.ok(!acts.push); watch(high, 'digger'); T.ok(acts.dig > 1, 'dug'); T.eq(find(S, 'push').length, 0); watch(high, 'tiptoe'); T.near(acts.push, 2, 0.1); watch(high, 'boss'); T.near(acts.push, 0.5, 0.05);
    var door = high.filter(function (p) { return !(p[1] === 10 && p[2] === 0 && p[3] === 12); }).concat([['door', 10, 0, 12]]); watch(door, 'boss'); T.near(find(S, 'star', 'door')[0].t - find(S, 'jam')[0].t, 3, 0.1); T.eq(r.stars.join(), 'door'); T.eq(find(S, 'push').length, 0); watch(door, 'tiptoe'); T.eq(find(S, 'jam').length, 0); T.near(acts.door, 1 + 1 / 1.6, 0.1); T.ok(find(S, 'door').some(function (e) { return e.open === false; }), 'shuts again');
  });
  T.test('floats by choice without a star; the floor pushed away under him is a fall', function () {
    var S = night(fort(box('block', 9, 0, 12, 9, 3, 12).concat([['block', 10, 3, 12]]), [10, 4, 12]), { list: ['climber'] }), r = raider(S), fl = 0; until(S, function () { if (r.act === 'float') fl += DT; return saw('stolen')(S); }, 60); T.ok(fl > 1, 'parasol'); T.eq(r.stars.length, 0); T.eq(find(S, 'bigfall').length, 0);
    S = night(fort(box('block', 9, 0, 12, 9, 3, 12).concat([['block', 10, 3, 12]]), [10, 4, 12]), { list: ['climber'] }); r = raider(S); until(S, function () { return r.act === 'grab'; }, 40); T.eq(r.cell.join(), '9,4,12'); for (var y = 3; y >= 0; y--) g.push(S.fort, 9, y, 12); until(S, saw('bigfall'), 4); T.eq(r.cell[1], 0); T.ok(r.stars.indexOf('bigfall') >= 0);
  });

  /* ---------- Capy ---------- */
  T.test('Capy: 3.2 cells a second, stops at walls, slips round corners, hops one level, falls without harm', function () {
    var f = fort([['block', 8, 0, 5], ['block', 12, 0, 5], ['block', 12, 1, 5]]), S = hero(f, 4, 5), h = S.heroes[0]; for (var i = 0; i < 60; i++) tick(S, go(1, 0)); T.near(h.x, 4.5 + 3.2 - 0.2, 0.15); T.near(h.speed, 3.2, 0.01); T.eq(h.act, 'walk');
    var hop = 0; until(S, function () { if (h.act === 'hop') hop += DT; return h.cell[1] === 1; }, 2, 'on the block', go(1, 0)); T.near(hop, 0.25, 0.04); until(S, function () { return h.cell[0] === 10; }, 2, 'down again', go(1, 0)); T.eq(h.y, 0); T.ok(saw('land')(S));
    until(S, function () { return h.x > 11.69; }, 2, 'at the wall', go(1, 0)); for (i = 0; i < 15; i++) tick(S, go(1, 0)); T.near(h.x, 12 - 0.3, 0.01); T.eq(h.act === 'bubble', false);
    S = hero(fort([['block', 8, 0, 5]]), 6, 6); h = S.heroes[0]; h.z = 6.12; until(S, function () { return h.x > 10; }, 2.5, 'round the corner', go(1, 0)); T.eq(h.cell[1], 0);
  });
  T.test('Capy walks up a ramp and down again without a jump in height', function () {
    var S = hero(fort([['ramp', 6, 0, 5, 0], ['block', 7, 0, 5], ['ramp', 8, 0, 5, 2]]), 4, 5), h = S.heroes[0], top = 0, was = 0; until(S, function () { T.ok(Math.abs(h.y - was) < 0.08, 'smooth, not ' + (h.y - was)); T.ok(h.act !== 'hop' && h.act !== 'fall', h.act); was = h.y; top = Math.max(top, h.y); if (Math.abs(h.x - 6.5) < 0.03) T.near(h.y, 0.5, 0.06); return h.x > 10; }, 4, 'over', go(1, 0)); T.near(top, 1, 0.01); T.eq(h.y, 0);
  });
  T.test('a wall for 0.4 s: Capy floats through in his bubble; he can never be trapped', function () {
    var S = hero(fort(box('block', 7, 0, 4, 7, 1, 6)), 5, 5), h = S.heroes[0], t = until(S, saw('bubble'), 3, 'bubble', go(1, 0)); T.ok(t > 0.7 && t < 1.1, 'after ' + t); until(S, function () { return h.act === 'idle'; }, 2, 'through'); T.eq(h.cell.join(), '8,0,5'); T.eq(find(S, 'bubble').length, 2);
    var f = fort(box('block', 4, 0, 4, 6, 1, 6, ['5,0,5'])); S = hero(f, 5, 5); h = S.heroes[0]; until(S, function () { return h.act === 'idle' && h.x > 7; }, 4, 'out', function () { return h.x > 7 ? null : go(1, 0); });
    S = hero(f, 5, 5); h = S.heroes[0]; tick(S, [{ mx: 0, mz: 0, go: [2, 0, 2] }]); until(S, function () { return h.cell.join() === '2,0,2' && h.act === 'idle'; }, 5, 'tap out of a closed room');
    f = fort([]); S = hero(f, 5, 5); h = S.heroes[0]; g.place(f, 'block', 5, 0, 5, 0, 0); until(S, function () { return h.act === 'idle' && g.open(f, h.cell[0], h.cell[1], h.cell[2]); }, 3, 'a block dropped on his head');
  });
  T.test('what a toy does to them it does to Capy', function () {
    function ride(list, x, z, fn, max) { var S = hero(fort(list), x, z), h = S.heroes[0], seen = {}; until(S, function () { seen[h.act] = (seen[h.act] || 0) + DT; return fn(S, h); }, max || 6, 'ride', function (S) { return saw('toy')(S) ? null : go(1, 0); }); return { S: S, h: h, seen: seen }; }
    var q = ride([['tramp', 6, 0, 5, 1]], 4, 5, function (S, h) { return saw('land')(S); }); T.eq(q.h.cell.join(), '6,0,9'); T.eq(find(q.S, 'fly')[0].h, q.h);
    q = ride([['glove', 6, 0, 4, 1]], 4, 5, function (S) { return saw('land')(S); }); T.eq(q.h.cell.join(), '6,0,9'); q = ride([['whoopee', 6, 0, 5]], 4, 5, function (S) { return saw('land')(S); }); T.eq(q.h.cell.join(), '4,0,5');
    function sat(act) { return function (S, h) { return saw('toy')(S) && h.act !== act; }; } q = ride([['bath', 6, 0, 5]], 4, 5, sat('bathe')); T.near(q.seen.bathe, 1.2, 0.05); q = ride([['honey', 6, 0, 5]], 4, 5, sat('stuck')); T.near(q.seen.stuck, 1, 0.05); q = ride([['bed', 6, 0, 5]], 4, 5, sat('nap')); T.near(q.seen.nap, 1.5, 0.05); q = ride([['soap', 6, 0, 5]], 4, 5, sat('slide')); T.eq(q.h.cell.join(), '12,0,5');
    q = ride([['pipe', 6, 0, 4, 1], ['pipe', 14, 0, 14, 0]], 4, 5, function (S) { return saw('land')(S); }); T.eq(q.h.cell.join(), '16,0,14');
    var S = hero(fort(box('block', 5, 0, 5, 5, 2, 5).concat([['trapdoor', 6, 2, 5]])), 4, 5), h = S.heroes[0]; h.cell = [5, 3, 5]; h.x = 5.5; h.y = 3; until(S, saw('toy', 'trapdoor'), 3, 'trap', go(1, 0)); until(S, function () { return h.act === 'idle'; }, 3); T.eq(h.cell.join(), '6,0,5');
    T.eq(S.toys[I(6, 2, 5)].by, null); q = ride([['bath', 6, 0, 5]], 4, 5, sat('bathe')); T.ok(q.S.toys[I(6, 0, 5)].readyAt > q.S.t + 1.5, 'the tub needs to refill after Capy too');
  });
  T.test('tap to walk: round a wall, avoiding toys unless he is sent onto one', function () {
    var S = hero(fort(box('block', 8, 0, 3, 8, 1, 7).concat([['honey', 6, 0, 5], ['tramp', 10, 0, 5, 0]])), 4, 5), h = S.heroes[0]; tick(S, [{ mx: 0, mz: 0, go: [12, 0, 5] }]); var t = until(S, function () { return h.act === 'idle' && Math.abs(h.x - 12.5) < 0.1; }, 8, 'there'); T.near(h.z, 5.5, 0.1); T.eq(find(S, 'toy').length, 0); T.ok(t < 5.5, 'quick: ' + t); T.eq(h.path, null);
    tick(S, [{ mx: 0, mz: 0, go: [10, 0, 5] }]); until(S, saw('toy', 'tramp'), 5); tick(S, [{ mx: 0, mz: 0, go: [4, 0, 5] }]); until(S, function () { return h.x < 9; }, 8, 'walks on after the flight'); T.ok(h.path); tick(S, go(0, 1)); T.eq(h.path, null, 'keys take over'); T.eq(h.goal, null);
  });
  T.test('pillow: directly away, one of four directions, one star ever, 0.8 s cooldown, 1.5 s per cheetah', function () {
    var S = night(fort([])), r = raider(S), h = S.heroes[0]; until(S, function () { return r.cell[0] === 5 && r.act === 'walk'; }, 10); h.x = r.x - 0.2; h.z = r.z - 1.1; h.cell = [Math.floor(h.x), 0, Math.floor(h.z)]; tick(S, go(0, 0, true)); T.eq(find(S, 'pillow').length, 1); T.eq(r.stars.join(), 'pillow'); T.eq(r.d, 1);
    var x0 = Math.floor(r.x); until(S, saw('land'), 2); T.eq(r.cell.join(), [x0, 0, 14].join()); T.near(find(S, 'land')[0].t - find(S, 'fly', 'pillow')[0].t, 0.4, 0.04);
    var n = 0; for (var i = 0; i < 300; i++) { h.x = r.x; h.z = Math.max(0.5, r.z - 0.9); h.cell = [Math.floor(h.x), 0, Math.floor(h.z)]; h.goal = null; tick(S, go(0, 0, true)); } var sw = find(S, 'swing'), p = find(S, 'pillow'); for (i = 1; i < sw.length; i++) T.ok(sw[i].t - sw[i - 1].t >= 0.79, 'cooldown'); for (i = 1; i < p.length; i++) T.ok(p[i].t - p[i - 1].t >= 1.49, 'again'); T.ok(p.length > 2); T.eq(find(S, 'star').length, 1);
  });
  T.test('hunting a cheetah: run there and swing; player two has the same numbers', function () {
    var S = night(fort([]), { hero: true, players: 2 }), r = raider(S); T.eq(S.heroes.length, 2); T.eq(S.heroes[1].who, 'sparkle'); tick(S, [null, { mx: 0, mz: 0, hunt: r.uid }]); until(S, saw('pillow'), 15); T.eq(find(S, 'pillow')[0].h, S.heroes[1]); T.eq(S.heroes[1].hunt, null); T.eq(sim.addHero(S, 'sparkle'), S.heroes[1]); T.eq(S.heroes.length, 2);
    S = night(fort([])); T.eq(S.heroes.length, 1); sim.addHero(S, 'sparkle'); T.eq(S.heroes.length, 2);
  });
  T.test('pillowed off a wall: a Big Fall too', function () {
    var S = night(fort(box('block', 9, 0, 11, 10, 5, 13), [10, 6, 12]), { list: ['climber'] }), r = raider(S), h = S.heroes[0]; until(S, function () { return r.act === 'clamber' && r.y > 4.2; }, 30, 'high on the wall'); h.x = r.x; h.z = r.z - 0.8; h.y = r.y; h.cell = r.cell.slice(); h.act = 'fly'; h.tr = null; h.act = 'idle';
    h.act = 'fall'; h.takeY = 5; h.vy = 0; tick(S, go(0, 0, true)); T.eq(find(S, 'pillow').length, 1); until(S, saw('bigfall'), 4); T.eq(r.cell[1], 0); T.eq(r.stars.join(), 'pillow,bigfall'); until(S, saw('full'), 2);
  });

  /* ---------- day ---------- */
  T.test('wind-up cheetah: walks the ribbon, rides toys, squeezes through walls, hugs the stand, steals nothing', function () {
    var f = fort([['tramp', 5, 0, 12, 1]]), S = hero(f, 20, 20), r = sim.windup(S, 'tiptoe', 0); T.eq(r.windup, true); until(S, function (S) { return saw('windupEnd')(S); }, 40); T.eq(find(S, 'toy', 'tramp').length, 1); T.eq(S.cakes.stand, 8); T.eq(find(S, 'grab').length, 0); tick(S); T.eq(S.raiders.length, 0);
    f = SF.dev.build('sealed'); var n = f.count, v = f.version; S = hero(f, 20, 20); sim.windup(S, 'tiptoe', 1); until(S, saw('windupEnd'), 40); T.ok(find(S, 'squeeze').length >= 1); T.eq(find(S, 'push').length, 0); T.eq(f.count, n); T.eq(f.version, v, 'never changes the real fort');
    sim.windup(S, 'springs', 0); for (var i = 0; i < 60; i++) tick(S); r = sim.windup(S, 'boss', 2); T.eq(S.raiders.length, 1); T.eq(S.raiders[0], r);
  });
  T.test('day: the wind-up cheetah follows live edits and survives everything being built or removed under him', function () {
    var rng = new SF.RNG(5), ends = 0, starts = 0; for (var k = 0; k < 12; k++) {
      var f = SF.dev.build(['starterHouse', 'house6', 'castle', 'nothing'][k % 4]), S = hero(f, 3, 3); f.yard = 2; for (var i = 0; i < 60 * 40; i++) {
        if (!S.raiders.some(function (r) { return r.going !== 'gone'; })) { sim.windup(S, rng.pick(SF.RAIDER_IDS), rng.int(0, 3)); starts++; }
        if (i % 9 === 0) { var r = S.raiders[0], q = rng.chance(0.5) && r ? [r.cell[0] + rng.int(-1, 1), r.cell[1] + rng.int(-1, 1), r.cell[2] + rng.int(-1, 1)] : rng.chance(0.3) ? S.heroes[0].cell : [rng.int(1, 22), rng.int(0, 4), rng.int(1, 22)]; if (rng.chance(0.5)) g.remove(f, q[0], q[1], q[2]); else g.place(f, rng.pick(SF.TRAY), q[0], q[1], q[2], rng.int(0, 3), 0); if (rng.chance(0.02)) g.moveStand(f, rng.int(1, 22), 0, rng.int(1, 22)); }
        sim.step(S, i % 200 < 100 ? [{ mx: Math.cos(i / 100), mz: Math.sin(i / 70), swing: i % 50 === 0, go: null, hunt: null }] : null); check(S, 'day ' + k); S.events.forEach(function (e) { if (e.type === 'windupEnd') ends++; });
      }
    } T.ok(starts > 12 && ends >= starts - 12, starts + ' started, ' + ends + ' ended');
  });

  /* ---------- the night ---------- */
  T.test('director: numbers, spacing, gates, at most eight outside, help, quiet nights', function () {
    [1, 4, 8, 15].forEach(function (n) { var S = sim.create({ mode: 'night', fort: g.create(), night: n, seed: 3 }), c = SF.NIGHTS[n].reduce(function (a, b) { return a + b; }, 0), gates = {}, at = [], most = 0; T.eq(S.left, c); T.eq(S.len, SF.nightLen(n)); while (!S.over) { sim.step(S, null); S.events.forEach(function (e) { if (e.type === 'raider') { at.push(S.t); gates[e.r.gate] = 1; } }); most = Math.max(most, S.raiders.filter(function (r) { return r.going !== 'gone'; }).length); }
      T.eq(at.length, c); T.near(at[0], SF.PACE.first, 0.03); if (n >= SF.PACE.pairs) T.near(at[1] - at[0], SF.PACE.gap, 0.03, 'they come in pairs'); T.ok(at[c - 1] <= S.len * 0.55 + 0.1); T.eq(Object.keys(gates).length, Math.min(c, SF.nightGates(n))); T.ok(most <= 8); });
    var S = sim.create({ mode: 'night', fort: g.create(), night: 40, list: Array(14).fill('boss') }), most = 0; while (!S.over) { sim.step(S, null); most = Math.max(most, S.raiders.filter(function (r) { return r.going !== 'gone'; }).length); } T.eq(most, 8); T.eq(S.result.kept + S.result.lost, 8); T.ok(S.t <= S.len + 0.1);
    S = sim.create({ mode: 'night', fort: g.create(), quiet: true }); T.eq(S.left, 0); T.near(until(Object.assign(S, { log: [] }), function (S) { return S.over; }, 20), 8, 0.05); T.eq(S.result.kept, 8);
    if (SF.progress) for (var n = 1; n < 60; n++) for (var h = 0; h < 4; h++) for (var d = 0; d < 9; d += 4) T.eq(sim.nightList(n, h, new SF.RNG(n * 7 + h), d).join(), SF.progress.nightList(n, h, new SF.RNG(n * 7 + h), d).join(), 'own list, night ' + n);
  });
  T.test('same seed, same night, to the last event', function () {
    function play(seed) { var S = sim.create({ mode: 'night', fort: SF.dev.build('castle'), night: 11, seed: seed, players: 2 }), out = '', n = 0; while (!S.over) { sim.step(S, [{ mx: Math.sin(n / 40), mz: Math.cos(n / 90), swing: n % 70 === 0, go: null, hunt: null }, null]); n++; S.events.forEach(function (e) { out += e.type + (e.id || '') + (e.x || 0).toFixed(4) + ','; }); } return SF.hash(out) + ':' + out.length; }
    var a = play(9); T.eq(play(9), a); T.ok(play(10) !== a);
  });
  T.test('previews match what really happens', function () {
    var f = fort([['tramp', 5, 0, 12, 1]]), p = sim.preview(f, 'tramp', 5, 0, 12, 1), e = p[p.length - 1]; T.eq([e[0], e[2]].join(), '5.5,16.5'); T.eq([p[0][0], p[0][2]].join(), '5.5,12.5'); T.ok(p.length > 12 && p.some(function (q) { return q[1] > 3; })); p = sim.preview(f, 'glove', 6, 0, 13, 3); e = p[p.length - 1]; T.eq([e[0], e[2]].join(), '6.5,8.5');
    p = sim.preview(g.create(), 'soap', 5, 0, 12, 0); e = p[p.length - 1]; T.eq([e[0], e[2]].join(), '11.5,12.5'.replace('11.5', String(e[0]))); T.ok(e[0] >= 10.5); T.eq(sim.preview(g.create(), 'soap', 5, 0, 3, 0), null, 'nobody passes there'); T.eq(sim.preview(f, 'bath', 5, 0, 5, 0), null); T.eq(sim.preview(f, 'pipe', 5, 0, 5, 0), null); f = fort([['pipe', 5, 0, 18, 0]]); p = sim.preview(f, 'pipe', 5, 0, 13, 3); e = p[p.length - 1]; T.eq([e[0], e[2]].join(), '7.5,18.5'); T.eq(sim.preview(f, 'tramp', -1, 0, 0, 0), null);
  });

  /* ---------- how many stars, how brave, how fast ---------- */
  T.test('stars grow with the night; dare adds at most two and never on nights 1-2', function () {
    function row(k) { return [1, 2, 3, 7, 8, 11, 12, 30].map(function (n) { return SF.needFor(k, n); }).join(''); }
    ['tiptoe', 'springs', 'climber'].forEach(function (k) { T.eq(row(k), '11223333', k); }); T.eq(row('digger'), '33333344'); T.eq(row('boss'), '55555555');
    T.eq(SF.needFor('tiptoe', 2, 8), 1); T.eq([0, 2, 3, 6, 8].map(function (d) { return SF.needFor('tiptoe', 8, d); }).join(''), '33455');
    T.eq(SF.nextDare(0, 2, 0), 0, 'not yet on night 2'); T.eq(SF.nextDare(0, 3, 0), 1); T.eq(SF.nextDare(8, 9, 0), 8); T.eq(SF.nextDare(4, 9, 2), 4); T.eq(SF.nextDare(4, 9, 3), 3); T.eq(SF.nextDare(4, 9, 5), 1); T.eq(SF.nextDare(1, 9, 8), 0); T.eq(SF.nextDare(undefined, 9, 0), 1, 'an old save');
    T.ok(SF.dareMore(4, 8, 4).every(function (k) { return k === 'tiptoe' || k === 'springs'; }), 'only kinds he has met'); T.eq(SF.dareMore(20, 8, 14).length, 2, 'sixteen at most'); T.eq(SF.dareMore(2, 8, 2).length, 0);
    var S = night(fort([]), { night: 8, dare: 3 }); T.eq(raider(S).need, 4); S = night(fort([]), { night: 8 }); T.eq(raider(S).need, 3);
  });
  T.test('nobody left to play with: the next ones come early', function () {
    var S = night(fort([['bath', 3, 0, 12]]), { list: ['tiptoe', 'tiptoe'], night: 2 }), t = 0; until(S, saw('full'), 20); until(S, function (S) { return find(S, 'raider').length === 2; }, 5, 'the second one'); T.ok(find(S, 'raider')[1].t - find(S, 'full')[0].t < SF.PACE.rest + 0.2); T.ok(S.t < 20, 'not at ' + S.t);
  });
  T.test('he scampers over bare lawn and tiptoes near the fort', function () {
    var S = night(fort([])), r = raider(S); until(S, function () { return r.cell[0] === 4 && !r.out; }, 10); T.ok(r.dash); var x = r.x; for (var i = 0; i < 30; i++) tick(S); T.near(r.x - x, 0.5 * 1.6 * SF.PACE.scamper, 0.1); until(S, function () { return r.cell[0] === 10; }, 10); T.eq(r.dash, false);
  });
  T.test('night 1: while a toy is waiting on his way, the pillow is only a laugh', function () {
    function bop(list) { var S = night(fort(list), { night: 1 }), r = raider(S), h = S.heroes[0]; until(S, function () { return r.cell[0] === 3 && r.act === 'walk'; }, 10); h.x = r.x; h.z = r.z + 1; h.cell = [Math.floor(h.x), 0, Math.floor(h.z)]; tick(S, go(0, 0, true)); T.eq(find(S, 'pillow').length, 1); park(S); return S; }
    var S = bop([['tramp', 8, 0, 12, 1]]); T.eq(find(S, 'star').length, 0); until(S, saw('full'), 20); T.eq(find(S, 'toy', 'tramp').length, 1); T.eq(S.raiders[0].stars.join(), 'tramp'); S = bop([]); T.eq(S.raiders[0].stars.join(), 'pillow', 'nothing else to laugh at');
  });
  T.test('the cheeky one: plays everything once, wants a cupcake first, and one bop later he goes home happy', function () {
    var S = night(fort(lane([['honey', 3, 0, 12], ['whoopee', 5, 0, 12], ['honey', 7, 0, 12], ['soap', 9, 0, 12]])), { night: 3, list: ['tiptoe', 'tiptoe', 'tiptoe'] }); until(S, function (S) { return S.raiders.length === 2; }, 5); var r = S.raiders[1]; T.eq(r.cheeky, true); T.eq(S.raiders[0].cheeky, false);
    until(S, function () { T.ok(r.act !== 'giggle'); T.ok(r.stars.length < r.need, 'one star is always missing'); return r.cake; }, 50, 'the grab'); T.ok(r.stars.length >= 2); var h = S.heroes[0]; until(S, function () { h.x = r.x; h.z = Math.min(23, r.z + 0.9); h.y = r.y; h.cell = [Math.floor(h.x), 0, Math.floor(h.z)]; tick(S, go(0, 0, true)); return !r.cake; }, 3, 'the bop'); until(S, function () { return r.act === 'giggle'; }, 5, 'home'); T.eq(S.cakes.lost, 0);
    S = night(fort([]), { night: 2, list: ['tiptoe', 'tiptoe'] }); T.ok(!S.queue.some(function (q) { return q.cheeky; }), 'not on night 2');
  });
  T.test('he taps his nose once for each kind he knows, then just steps over it', function () {
    var S = night(fort(lane([['honey', 2, 0, 12], ['honey', 4, 0, 12], ['honey', 6, 0, 12], ['honey', 8, 0, 12]]))); until(S, saw('grab'), 40); T.eq(find(S, 'refuse').length, 1); T.eq(find(S, 'toy').length, 2);
  });
  T.test('lost his cupcake and nothing new to see: he trips and goes home', function () {
    var S = night(fort([['honey', 11, 0, 12]]), { night: 8 }), r = raider(S), h = S.heroes[0]; r.stars = ['honey', 'pillow']; r.uses = { honey: 2 }; r.refused = { honey: 1 }; until(S, function () { return r.cake; }, 20); h.x = r.x; h.z = r.z + 1; h.cell = [Math.floor(h.x), 0, Math.floor(h.z)]; tick(S, go(0, 0, true)); until(S, function () { return r.act === 'trip'; }, 3, 'the trip'); until(S, saw('gone'), 12); T.eq(find(S, 'gone')[0].how, 'trip'); T.eq(S.cakes.lost, 0);
  });
  T.test('the Boss gets sleepy after three stars, not after one', function () {
    [[1, 0], [2, 0], [3, 1]].forEach(function (q) { var S = night(fort([['bed', 5, 0, 12]]), { list: ['boss'], night: 10 }), r = raider(S); r.stars = ['tramp', 'glove', 'soap'].slice(0, q[0]); until(S, function (S) { return saw('sleep')(S) || saw('grab')(S); }, 40); T.eq(find(S, 'sleep').length, q[1], q[0] + ' stars'); });
  });
  T.test('a trapdoor on the lawn: the way goes over it, he drops in and pops out with a star', function () {
    var f = fort([['trapdoor', 6, 0, 12]]), R = SF.nav.ribbon(f, 0); T.ok(R.some(function (c) { return c.join() === '6,1,12'; }), 'the ribbon hops over it'); var S = night(f); until(S, saw('land'), 20); T.eq(find(S, 'toy', 'trapdoor').length, 1); T.eq(S.raiders[0].stars.join(), 'trapdoor'); until(S, saw('grab'), 20);
  });
  T.test('digger: the mound travels at the height of the lawn', function () {
    var S = night(fort(box('block', 6, 0, 8, 6, 1, 16)), { list: ['digger'], night: 8 }), r = raider(S), n = 0; until(S, function () { if (r.act === 'dig') { n++; T.ok(r.y >= 0 && r.y <= 0.31, 'y ' + r.y); } return r.cell[0] > 6 && r.act !== 'dig'; }, 30); T.ok(n > 20);
  });
  T.test('the wind-up cheetah tries every toy, wakes up again, and his arrival is told in the next step', function () {
    var f = fort(lane([['honey', 2, 0, 12], ['soap', 4, 0, 12], ['whoopee', 8, 0, 12]]).concat([['bed', 10, 0, 12]])), S = hero(f, 20, 20), r = sim.windup(S, 'tiptoe', 0); T.eq(S.events.length, 0); tick(S); T.eq(find(S, 'raider').length, 1); T.eq(find(S, 'raider')[0].r, r); tick(S); T.eq(find(S, 'raider').length, 1, 'once');
    until(S, saw('windupEnd'), 60); T.eq(find(S, 'full').length, 0); ['honey', 'soap', 'whoopee', 'bed'].forEach(function (id) { T.ok(find(S, 'toy', id).length > 0, id); }); T.ok(r.hugged, 'and hugs the stand');
    sim.windup(S, 'springs', 0); tick(S); sim.windup(S, 'boss', 0); tick(S); T.eq(find(S, 'windupEnd').length, 2, 'the one he replaces is told too');
  });
  T.test('Capy walks into the night from where the evening left him', function () {
    var f = fort([]), S = sim.create({ mode: 'night', fort: f, night: 2, start: { x: 2.4, y: 0, z: 3.3, heading: 1 } }), h = S.heroes[0]; S.log = []; T.eq([h.x, h.z, h.heading].join(), '2.4,3.3,1'); T.eq(h.act, 'bubble'); tick(S); T.eq(find(S, 'bubble').length, 1); T.ok(Math.abs(h.x - 2.4) < 0.2); until(S, function () { return h.act === 'idle'; }, 4); T.ok(SF.nav.atStand(f, h.cell[0], h.cell[1], h.cell[2]));
    S = sim.create({ mode: 'night', fort: f, night: 2, start: [12, 0, 8] }); h = S.heroes[0]; S.log = []; T.eq(h.act, 'idle'); until(S, function () { return SF.nav.atStand(f, h.cell[0], h.cell[1], h.cell[2]) && h.act === 'idle'; }, 3); T.eq(find(S, 'bubble').length, 0);
    S = sim.create({ mode: 'night', fort: f, night: 2, start: [-3, 0, 99] }); T.ok(SF.nav.atStand(f, S.heroes[0].cell[0], 0, S.heroes[0].cell[2]), 'nonsense: beside the cakes');
  });
  T.test('Capy hops over his own toy when round it is far, and up a wall two high; the toys leave him alone', function () {
    var S = hero(fort(box('block', 8, 0, 1, 8, 2, 22, ['8,0,5', '8,1,5', '8,2,5']).concat([['honey', 8, 0, 5]])), 5, 5), h = S.heroes[0], top = 0; tick(S, [{ mx: 0, mz: 0, go: [11, 0, 5] }]); until(S, function () { if (h.act === 'hop') top = Math.max(top, h.y); return h.cell[0] === 11 && h.act === 'idle'; }, 4, 'over the honey'); T.ok(top > 0.5); T.eq(find(S, 'toy').length, 0); T.eq(find(S, 'bubble').length, 0);
    S = hero(fort(box('block', 8, 0, 1, 8, 1, 22)), 5, 5); h = S.heroes[0]; tick(S, [{ mx: 0, mz: 0, go: [11, 0, 5] }]); until(S, function () { return h.cell[0] === 11 && h.act === 'idle'; }, 4, 'over the wall'); T.eq(find(S, 'bubble').length, 0);
  });
  T.test('from the tap to the bonk: seconds, on every fort', function () {
    ['starterHouse', 'house6', 'castle'].forEach(function (name) {
      var lat = [], bub = 0, n = 0; [3, 5, 8, 10].forEach(function (nt) { for (var s = 1; s <= 3; s++) {
        var S = sim.create({ mode: 'night', fort: SF.dev.build(name), night: nt, seed: s * 31 }), who = null, h = S.heroes[0], inp = [null], k; k = 0;
        while (!S.over) { inp[0] = null; if (!who) { S.raiders.forEach(function (r) { if (!who && !r.out && r.going === 'in' && r.act === 'walk' && r.stars.indexOf('pillow') < 0 && Math.hypot(r.x - h.x, r.z - h.z) < 9) who = { uid: r.uid, t: S.t }; }); if (who) inp[0] = { mx: 0, mz: 0, hunt: who.uid }; } sim.step(S, inp); n++; if (h.act === 'bubble') bub++;
          if (who) { if (S.events.some(function (e) { return e.type === 'pillow' && e.r.uid === who.uid; })) { lat.push(S.t - who.t); who = null; } else if (S.t - who.t > 12 || (h.hunt === null && h.swingT > 0.3)) who = null; } }
      } }); lat.sort(function (a, b) { return a - b; }); T.log(name + ': ' + lat.length + ' bonks, median ' + lat[lat.length >> 1].toFixed(1) + ' s, in the bubble ' + Math.round(100 * bub / n) + '%'); T.ok(lat[lat.length >> 1] <= 3, name + ' median ' + lat[lat.length >> 1]); T.ok(bub / n < 0.05, 'bubble');
    });
  });

  /* ---------- fuzz ---------- */
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function check(S, what) {
    function body(b, acts) {
      if (!(num(b.x) && num(b.y) && num(b.z) && num(b.ox) && num(b.oy) && num(b.oz) && num(b.heading) && num(b.actT) && num(b.actLen))) T.fail(what + ' NaN in ' + (b.kind || b.who) + ' ' + b.act);
      if (acts.indexOf(b.act) < 0) T.fail('unknown act ' + b.act); var c = b.cell; if (!SF.inside(c[0], c[1], c[2])) T.fail(what + ' cell ' + c);
      var d = Math.abs(b.x - b.ox) + Math.abs(b.z - b.oz), dy = Math.abs(b.y - b.oy); if (d > 0.22 || dy > 0.42) T.fail(what + ' jump of ' + d.toFixed(2) + ' / ' + dy.toFixed(2) + ' ' + (b.kind || b.who) + ' ' + b.act + ' ' + b.actT.toFixed(3) + ' at ' + b.cell + ' t ' + S.t.toFixed(2));
      if (b.y < -1.01 || b.y > SF.H + 0.5) T.fail(what + ' height ' + b.y + ' ' + b.act);
    }
    S.raiders.forEach(function (r) { body(r, RACTS); }); S.heroes.forEach(function (h) { body(h, HACTS); if (h.x < 0 || h.z < 0 || h.x > SF.W || h.z > SF.D) T.fail('Capy left the island'); }); if (cakes(S) !== 8) T.fail(what + ' cupcakes ' + cakes(S) + ' ' + JSON.stringify(S.cakes));
  }
  function randomFort(rng) {
    var f = g.create(), n, k, x, y, z, a; f.yard = 2; if (rng.chance(0.7)) g.moveStand(f, rng.int(1, 22), 0, rng.int(1, 22));
    for (n = rng.int(5, 40); n > 0; n--) { x = rng.int(1, 22); z = rng.int(1, 22); a = rng.int(0, 3); var id = rng.chance(0.8) ? 'block' : rng.pick(['ramp', 'window', 'fence', 'door', 'roof', 'trapdoor']), h = rng.int(1, 4); for (k = rng.int(1, 9); k > 0; k--) { for (y = 0; y < h; y++) g.place(f, id, x, y, z, a, 0); x += SF.DIRS[a][0]; z += SF.DIRS[a][1]; } }
    for (n = rng.int(5, 70); n > 0; n--) { x = rng.int(1, 22); z = rng.int(1, 22); y = g.drop(f, x, 7, z); g.place(f, rng.pick(SF.TOYS), x, y, z, rng.int(0, 3), 0); }
    for (n = rng.int(0, 6); n > 0; n--) g.remove(f, rng.int(1, 22), 0, rng.int(1, 22)); return f;
  }
  T.test('fuzz: 300 nights on random forts with two wild players', function () {
    var rng = new SF.RNG('fuzz'), acts = {}, toys = {}, how = {}, puffs = 0, idle = 0, total = 0;
    for (var k = 0; k < 300; k++) {
      var f = randomFort(rng), S = sim.create({ mode: 'night', fort: f, night: rng.int(1, 30), seed: k, players: 1 + k % 2 }), a = [{ mx: 0, mz: 0 }, { mx: 0, mz: 0 }], n = 0, still = {};
      while (!S.over) {
        if (n % 20 === 0) a.forEach(function (q) { var m = rng.next(), t = rng.next() * 6.283; q.mx = m < 0.5 ? Math.cos(t) : 0; q.mz = m < 0.5 ? Math.sin(t) : 0; q.swing = rng.chance(0.4); q.go = rng.chance(0.1) ? [rng.int(-1, 24), rng.int(0, 7), rng.int(0, 23)] : null; q.hunt = rng.chance(0.1) && S.raiders.length ? rng.pick(S.raiders).uid : null; });
        sim.step(S, a); a[0].go = a[1].go = null; a[0].hunt = a[1].hunt = null; n++; total++; check(S, 'night fuzz ' + k);
        S.events.forEach(function (e) { if (e.type === 'toy') toys[e.id] = (toys[e.id] || 0) + 1; if (e.type === 'gone') how[e.how] = (how[e.how] || 0) + 1; });
        S.raiders.forEach(function (r) { acts[r.act] = 1; var c = r.cell.join() + r.out, s = still[r.uid] || (still[r.uid] = { c: '', t: 0 }); if (s.c !== c || r.act === 'sleep') { s.c = c; s.t = S.t; } else if (S.t - s.t > 14) { idle++; s.t = S.t; } });
      }
      T.ok(S.t <= S.len + 0.05, 'night ' + k + ' lasted ' + S.t); T.eq(S.result.kept + S.result.lost, 8); T.eq(S.result.lost, S.cakes.lost);
    }
    T.log(total + ' steps; toys ' + JSON.stringify(toys) + '; gone ' + JSON.stringify(how) + '; 14 s in one cell: ' + idle); T.log('acts seen: ' + Object.keys(acts).join(' ')); T.ok(Object.keys(toys).length === 9, 'all toys'); T.eq(idle, 0, 'nobody stands still for 14 s');
  });
  T.test('speed: eight cheetahs on a 1000-piece fort', function () {
    var f = g.create(), x, y, z; f.yard = 2; for (y = 0; y < 8; y++) for (z = 2; z < 22; z++) for (x = 2; x < 22; x++) { if (f.count >= 1000) break; if ((x % 3 === 0 || z % 3 === 0) && (x * 5 + z * 3 + y * 11) % 7) g.place(f, 'block', x, y, z, 0, 0); }
    var S = sim.create({ mode: 'night', fort: f, night: 40, list: ['boss', 'tiptoe', 'springs', 'climber', 'digger', 'boss', 'tiptoe', 'climber'], len: 90 }); S.queue.forEach(function (q, i) { q.t = 0.1 + i * 0.2; }); for (var i = 0; i < 300; i++) sim.step(S, null);
    var t0 = process.hrtime.bigint(), n = 0, worst = 0; while (!S.over && n < 2400) { var a = process.hrtime.bigint(); sim.step(S, null); worst = Math.max(worst, Number(process.hrtime.bigint() - a) / 1e6); n++; } var ms = Number(process.hrtime.bigint() - t0) / 1e6 / n; T.log(f.count + ' pieces: ' + ms.toFixed(4) + ' ms a step on average, worst ' + worst.toFixed(2) + ' ms, ' + n + ' steps'); T.ok(ms < 0.3); T.ok(f.count >= 900, 'pieces ' + f.count);
  });
};
