/* SNACK FORT - does the game play the way DESIGN.md says? Real nights through SF.sim on the dev forts.
 *   node snack-fort/dev/test.js balance               the asserted nights, about 10 s
 *   BALANCE=all node snack-fort/dev/test.js balance   prints nights 1-15 on every fort as well
 *   BALANCE_SEEDS=n (default 4)
 * "alone" = nobody touches Capy (he stands by the cakes). "Capy" = a simple child: first tap after 5 s, then one tap every 2 s,
 * three in ten wasted; taps the nearest thief, a loose cake, or the nearest cheetah. Cells of the table: cakes lost / raiders that come, h = went home with full stars, z = asleep. */
'use strict';
module.exports = function (T) {
  var SF = T.SF; if (!SF.sim) { T.test('balance: sim.js is not there yet', function () { T.log('skipped'); }); return; }
  var SEEDS = +process.env.BALANCE_SEEDS || 4, ALL = process.env.BALANCE === 'all';
  var TOYACT = { fly: 1, stuck: 1, bathe: 1, hop: 1, slide: 1, sink: 1, pipe: 1, sleep: 1, giggle: 1, wait: 0 }, memo = {}, forts = {}, stuck = [], endless = [], steps = 0, ms = 0;

  /* a seven-year-old with one finger: one decision, or null for a wasted tap */
  function child(S, rng) {
    if (rng.chance(0.3)) return null;
    var h = S.heroes[0], best = null, bd = 1e9; if (!h) return null;
    S.raiders.forEach(function (r) {
      if (r.going === 'home' || r.going === 'gone' || r.act === 'sleep' || r.act === 'giggle') return;
      var d = Math.abs(r.x - h.x) + Math.abs(r.z - h.z) + 2 * Math.abs(r.y - h.y) - (r.cake ? 8 : 0); if (d < bd) { bd = d; best = r; }
    });
    var c = S.cakes.loose[0];
    if (c && (!best || !best.cake)) return { mx: 0, mz: 0, swing: false, go: [Math.floor(c.x), Math.floor(c.y + 0.01), Math.floor(c.z)], hunt: null };
    return { mx: 0, mz: 0, swing: false, go: null, hunt: best ? best.uid : null };
  }
  function play(name, night, seed, hero) {
    var f = forts[name] || (forts[name] = SF.dev.build(name)), S = SF.sim.create({ mode: 'night', fort: f, night: night, seed: seed, help: 0, players: 1 }), watch = {}, inp = [null], n = 0, rng = new SF.RNG(seed + 7), cap = (SF.nightLen(night) + 45) * 60, t0 = Date.now();
    while (!S.over && n < cap) {
      inp[0] = hero && n >= 300 && n % 120 === 0 ? child(S, rng) : null; SF.sim.step(S, inp); n++;
      if (n % 30 === 0) S.raiders.forEach(function (r) {
        var w = watch[r.uid] || (watch[r.uid] = {}), key = r.act + r.cell.join(); if (TOYACT[r.act] || r.going === 'gone') { w.key = ''; return; }
        if (w.key !== key) { w.key = key; w.t = S.t; } else if (S.t - w.t > 15 && !w.told) { w.told = 1; stuck.push(name + ' night ' + night + ' seed ' + seed + (hero ? ' Capy ' : ' alone ') + r.kind + ' ' + r.act + ' at ' + r.cell); }
      });
    }
    steps += n; ms += Date.now() - t0;
    if (!S.over) { endless.push(name + ' night ' + night + ' seed ' + seed); return { lost: 8, home: 0, slept: 0, t: S.t }; }
    return { lost: S.result.lost, home: S.result.home, slept: S.result.slept, t: S.t };
  }
  function raiders(n) { return SF.NIGHTS[n].reduce(function (a, b) { return a + b; }, 0); }
  function avg(name, night, hero) {
    var k = name + night + !!hero; if (memo[k]) return memo[k];
    var o = { lost: 0, home: 0, slept: 0, t: 0 }, s; for (s = 1; s <= SEEDS; s++) { var r = play(name, night, s * 101, hero); for (var q in o) o[q] += r[q] / SEEDS; }
    o.n = raiders(night); return (memo[k] = o);
  }
  function row(name, nights, hero) {
    T.log((name + (hero ? ' +Capy' : '')).padEnd(21) + nights.map(function (n) { var o = avg(name, n, hero); return (o.lost.toFixed(1) + '/' + o.n + ' h' + o.home.toFixed(1) + (o.slept ? ' z' + o.slept.toFixed(1) : '') + ' ' + Math.round(o.t) + 's').padEnd(21); }).join(''));
  }
  function table(names, nights, heroes) { T.log(''.padEnd(21) + nights.map(function (n) { return ('night ' + n).padEnd(21); }).join('')); names.forEach(function (n) { heroes.forEach(function (h) { row(n, nights, h); }); }); }
  function sum(name, nights, hero) { var a = { lost: 0, n: 0 }; nights.forEach(function (n) { var o = avg(name, n, hero); a.lost += o.lost; a.n += Math.min(8, o.n); }); return a.lost / a.n; }
  function pct(v) { return Math.round(v * 100) + '%'; }

  T.test('no fort: from night 4 most cakes are gone', function () {
    table(['nothing'], [1, 4, 8, 11, 15], [false, true]); [4, 8, 11, 15].forEach(function (n) { var o = avg('nothing', n); T.ok(o.lost >= 0.7 * Math.min(8, o.n), 'night ' + n + ' lost only ' + o.lost); });
  });
  T.test('nights 1-2 are kind: with Capy and nothing built, most cakes stay', function () { var v = sum('nothing', [1, 2], true); T.log('lost ' + pct(v)); T.ok(v <= 0.5); });
  T.test('a sealed box, a cube or a tower never wins by itself', function () {
    table(['sealed', 'cube', 'tower', 'mushroom', 'floating', 'maze'], [4, 8, 11, 15], [false]);
    ['sealed', 'cube'].forEach(function (f) { var v = sum(f, [4, 8, 11, 15]); T.ok(v >= 0.7, f + ' lost only ' + pct(v)); });
    ['tower', 'mushroom', 'floating', 'maze'].forEach(function (f) { var v = sum(f, [4, 8, 11, 15]); T.ok(v >= 0.5, f + ' lost only ' + pct(v)); });
  });
  T.test('doors in the air are no hiding place: a stand on a stack of doors, on a floating block with a door', function () {
    SF.dev.forts.doorTower = function (F) { F.box('door', 8, 0, 8, 8, 4, 8); F.put('block', 8, 5, 8); F.stand(8, 6, 8); };
    SF.dev.forts.floatDoor = function (F) { for (var y = 0; y < 4; y++) F.temp(9, y, 9); F.put('block', 9, 4, 9); F.put('door', 8, 4, 9); F.stand(9, 5, 9); };
    table(['doorTower', 'floatDoor'], [4, 8, 11], [false]); ['doorTower', 'floatDoor'].forEach(function (f) { T.ok(sum(f, [4, 8, 11]) >= 0.5, f + ' lost only ' + pct(sum(f, [4, 8, 11]))); delete SF.dev.forts[f]; });
  });
  T.test('seven trampolines lose; three different toys in the same corridor do clearly better', function () {
    table(['corridorTramps', 'corridorMix'], [4, 6, 8, 11, 15], [false]); var a = sum('corridorTramps', [4, 6, 8, 11, 15]), b = sum('corridorMix', [4, 6, 8, 11, 15]); T.log('trampolines lose ' + pct(a) + ', mix loses ' + pct(b));
    T.ok(a >= 0.6, 'spam lost only ' + pct(a)); T.ok(b <= a - 0.2, 'variety is not worth it');
  });
  /* the stars a cheetah needs grow (SF.NEED): kind to a child with a varied house who taps now and then, and no longer a night to sleep through */
  T.test('two rooms, six toys, a clumsy child: 0-2 lost to night 7, at most 3 to night 12, 1-4 on nights 13-15; without Capy it gets hard from night 9', function () {
    table(['house6'], [4, 6, 8, 9, 10, 11, 12, 13, 14, 15], [false, true]);
    [3, 4, 5, 6, 7].forEach(function (n) { var o = avg('house6', n, true); T.ok(o.lost <= 2, 'night ' + n + ' lost ' + o.lost); }); [8, 9, 10, 11, 12].forEach(function (n) { var o = avg('house6', n, true); T.ok(o.lost <= 3, 'night ' + n + ' lost ' + o.lost); });
    var late = (avg('house6', 13, true).lost + avg('house6', 14, true).lost + avg('house6', 15, true).lost) / 3; T.ok(late >= 1 && late <= 4, 'nights 13-15 lost ' + late); [4, 6, 8].forEach(function (n) { var o = avg('house6', n); T.ok(o.lost <= 3, 'alone, night ' + n + ' lost ' + o.lost); });
    [10, 11, 12, 15].forEach(function (n) { T.ok(avg('house6', n).lost > avg('house6', n, true).lost + 1, 'Capy matters on night ' + n); });
  });
  T.test('three toys are not enough for ever: the first house loses cakes from night 8, but never most of them', function () {
    var N = [8, 9, 10, 11, 12, 13, 14, 15], a = 0; table(['starterHouse'], N, [true]); N.forEach(function (n) { var o = avg('starterHouse', n, true); a += o.lost / N.length; T.ok(o.lost <= 5, 'night ' + n + ' lost ' + o.lost); }); T.ok(a >= 1.2, 'on average only ' + a);
  });
  T.test('from night 3 somebody gets his paws on a cupcake nearly every night, and Capy mostly gets it back', function () {
    var grabs = 0, back = 0, lost = 0, nights = 0; ['starterHouse', 'house6'].forEach(function (name) { [3, 4, 5, 6, 7].forEach(function (n) { for (var s = 1; s <= SEEDS; s++) {
      var S = SF.sim.create({ mode: 'night', fort: forts[name] || SF.dev.build(name), night: n, seed: s * 101 }), rng = new SF.RNG(s + 7), k = 0, got = 0, inp = [null]; while (!S.over) { inp[0] = k >= 300 && k % 120 === 0 ? child(S, rng) : null; SF.sim.step(S, inp); k++; S.events.forEach(function (e) { if (e.type === 'grab') got = 1; if (e.type === 'dropcake') back++; }); } nights++; grabs += got; lost += S.result.lost;
    } }); }); T.log(nights + ' nights, a grab in ' + grabs + ', dropped ' + back + ', lost ' + lost); T.ok(grabs >= 0.7 * nights); T.ok(lost <= 0.4 * nights);
  });
  T.test('a child who puts down two toys a day is still raided for real (dare), and is never crushed', function () {
    var NN = 18, seeds = 6, lost = new Array(NN + 1).fill(0), bad = 0, s, n, k, top = 0; if (!SF.progress) return;
    for (s = 1; s <= seeds; s++) {
      var fs = SF.progress.newFort(s * 13, true), f = SF.dev.build('starterHouse'), rng = new SF.RNG(s * 77); f.id.forEach(function (v, i) { if (v && SF.PIECES[v].toy) { var c = SF.XYZ(i); SF.grid.remove(f, c[0], c[1], c[2]); } }); fs.dare = fs.dare || 0;
      for (n = 1; n <= NN; n++) {
        f.yard = fs.yard; SF.progress.reconcile(fs, f);
        for (k = 0; k < (n === 1 ? 3 : 2); k++) {                      /* on the smell ribbon, pointing away from the cakes, a kind he has not used yet if there is one */
          var used = {}, av = SF.TOYS.filter(function (id) { return id !== 'pipe' && fs.stock[id] > 0; }), fresh, id, R, c, d, st = SF.XYZ(f.stand); if (!av.length) break; f.id.forEach(function (v) { if (v) used[SF.PIECES[v].id] = 1; }); fresh = av.filter(function (id) { return !used[id]; }); id = rng.pick(fresh.length ? fresh : av);
          R = SF.nav.ribbon(f, rng.int(0, SF.nightGates(n) - 1)).filter(function (c) { return SF.inYard(f.yard, c[0], c[2]) && !f.id[SF.I(c[0], c[1], c[2])]; }); if (!R.length) continue; c = rng.pick(R); d = Math.abs(c[0] - st[0]) >= Math.abs(c[2] - st[2]) ? (c[0] > st[0] ? 0 : 2) : (c[2] > st[2] ? 1 : 3); SF.grid.place(f, id, c[0], c[1], c[2], d, 0); SF.progress.reconcile(fs, f);
        }
        var S = SF.sim.create({ mode: 'night', fort: f, night: n, seed: SF.hash(s + ':' + n), list: SF.progress.tonight(fs), dare: fs.dare }), q = 0, inp = [null], r2 = new SF.RNG(s + n); while (!S.over) { inp[0] = q >= 300 && q % 120 === 0 ? child(S, r2) : null; SF.sim.step(S, inp); q++; }
        lost[n] += S.result.lost / seeds; if (S.result.lost >= 6) bad++; var g = SF.progress.dawn(fs, S.result); if (g.choices.length) SF.progress.choose(fs, rng.pick(g.choices), g.copies); top = Math.max(top, fs.dare);
      }
    }
    var mid = lost.slice(8).reduce(function (a, b) { return a + b; }, 0) / (NN - 7); T.log('lost, nights 1-' + NN + ': ' + lost.slice(1).map(function (v) { return v.toFixed(1); }).join(' ') + '; most dare ' + top); T.ok(mid >= 0.4 && mid <= 3, 'nights 8-' + NN + ' lose ' + mid); T.ok(bad <= 0.05 * seeds * NN, bad + ' nights lost six or more'); T.ok(top >= 4);
  });
  T.test('the first house holds nights 1-3, and Capy helps', function () { table(['starterHouse'], [1, 2, 3, 4, 5], [false, true]); var v = sum('starterHouse', [1, 2, 3], true); T.ok(v <= 0.4, 'lost ' + pct(v)); T.ok(sum('starterHouse', [4, 5]) > sum('starterHouse', [4, 5], true), 'Capy makes a difference'); });
  T.test('castles hold', function () { table(['castle', 'bigCastle'], [6, 8, 11, 15], [false, true]); T.ok(sum('castle', [6, 8, 11]) <= 0.45, 'castle ' + pct(sum('castle', [6, 8, 11]))); T.ok(sum('bigCastle', [8, 11, 15], true) <= 0.45, 'bigCastle ' + pct(sum('bigCastle', [8, 11, 15], true))); });
  if (ALL) T.test('everything', function () { for (var a = 1; a <= 15; a += 5) table(SF.dev.names, [a, a + 1, a + 2, a + 3, a + 4], [false, true]); });
  T.test('every night ends, nobody gets stuck', function () {
    T.log(Object.keys(memo).length * SEEDS + ' nights, ' + (ms / steps * 1000).toFixed(1) + ' us per step'); T.eq(endless.slice(0, 5).join('; '), '', endless.length + ' endless'); T.eq(stuck.slice(0, 5).join('; '), '', stuck.length + ' stuck');
  });
};
