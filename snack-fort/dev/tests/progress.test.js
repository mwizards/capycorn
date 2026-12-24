'use strict';
module.exports = function (T) {
  var SF = T.SF, G = SF.progress;
  function count(a) { var o = {}; a.forEach(function (x) { o[x] = (o[x] || 0) + 1; }); return o; }
  function same(a, b, m) { T.eq(JSON.stringify(a), JSON.stringify(b), m); }
  var WIN = { kept: 8, lost: 0 }, SOME = { kept: 5, lost: 3 }, NONE = { kept: 0, lost: 8 };

  T.test('a new child sees only blocks, doors, ramps, roofs and flowers, then gets the first present', function () {
    var fs = G.newFort(7);
    same(G.unlocked(fs), ['block', 'door', 'roof', 'ramp', 'flowers']);
    var g = G.starter(fs);
    same(g.unlock, ['tramp', 'bath']); same(g.start, { tramp: 2, bath: 1 }); same(fs.stock, { tramp: 2, bath: 1 });
    T.ok(G.unlocked(fs).indexOf('tramp') >= 0);
    same(G.starter(fs).unlock, [], 'the first present comes once'); same(fs.stock, { tramp: 2, bath: 1 });
  });
  T.test('ringing the moon before the first present loses nothing', function () {
    var fs = G.newFort(7), g = G.dawn(fs, WIN);
    same(g.unlock, ['tramp', 'bath', 'whoopee', 'lantern'].sort(function (a, b) { return SF.TRAY.indexOf(a) - SF.TRAY.indexOf(b); }));
    same(fs.stock, { tramp: 2, bath: 1, whoopee: 2 });
  });
  T.test('the unlock schedule follows the tables for 15 dawns', function () {
    var fs = G.newFort(3, true), seen = {}, yards = {}, hats = {}, cols = {};
    for (var d = 1; d <= 15; d++) {
      var g = G.dawn(fs, null); g.unlock.forEach(function (id) { seen[id] = d; });
      if (g.yard != null) yards[d] = g.yard; if (g.hat) hats[d] = g.hat; if (g.colors != null) cols[d] = g.colors;
      T.eq(g.choices.length, 3); T.eq(count(g.choices)[g.choices[0]], 1);
      g.choices.forEach(function (id) { T.ok(SF.P[id].toy && SF.P[id].dawn <= d, id + ' at dawn ' + d); });
      T.eq(G.choose(fs, g.choices[0], 1) > 0, true);
    }
    SF.TRAY.forEach(function (id) { var p = SF.P[id]; T.eq(seen[id] || 0, p.dawn, id); });
    same(yards, { 5: 1, 10: 2 }); same(hats, { 12: 'crown', 13: 'wizard', 14: 'pirate' }); same(cols, { 8: 16, 11: 17, 15: 18 });
    T.eq(fs.raidNight, 1, 'quiet nights do not advance the raids'); T.eq(fs.hat, 'pirate'); T.eq(G.unlocked(fs).length, SF.TRAY.length);
  });
  T.test('copies: 2 for a perfect night, 1 for any other, so the toy box is not full in a week', function () {
    [[WIN, 2], [SOME, 1], [NONE, 1], [null, 1]].forEach(function (c) {
      var fs = G.newFort(5, true), g = G.dawn(fs, c[0]), id = g.choices[0], had = fs.stock[id];
      T.eq(g.copies, c[1]); T.eq(G.choose(fs, id, g.copies), c[1]); T.eq(fs.stock[id], had + c[1]); T.eq(fs.gift, null);
    });
  });
  T.test('copies never pass the maximum (8, beds 4); pipes come in pairs; maxed toys are not offered', function () {
    var fs = G.newFort(5, true); fs.dawns = 9; G.dawn(fs, null);
    for (var i = 0; i < 9; i++) { G.choose(fs, 'bed', 3); G.choose(fs, 'tramp', 3); }
    T.eq(fs.stock.bed, 4); T.eq(fs.stock.tramp, 8); T.eq(fs.stock.pipe, 2); T.eq(G.choose(fs, 'pipe', 1), 2); T.eq(fs.stock.pipe, 4);
    T.eq(G.choose(fs, 'block', 3), 0); T.eq(G.choose(fs, 'nonsense', 3), 0);
    for (i = 0; i < 30; i++) T.ok(G.dawn(fs, null).choices.every(function (id) { return id !== 'bed' && id !== 'tramp'; }));
    SF.TOYS.forEach(function (id) { G.choose(fs, id, 8); }); var g = G.dawn(fs, null); same(g.choices, []); T.eq(fs.gift, G.empty(g) ? null : g);
    for (i = 0; i < 20; i++) g = G.dawn(fs, null); T.ok(G.empty(g)); T.eq(fs.gift, null, 'nothing left at all: no box');
  });
  T.test('there is something in the box every morning until dawn 40, also for a child who always wins', function () {
    ['book', 'plain'].forEach(function (how) {
      var fs = G.newFort(8, true), late = 0, hat = 0, d, g, cols = 18, rng = new SF.RNG(4);
      for (d = 1; d <= 40; d++) {
        g = G.dawn(fs, WIN); T.ok(!G.empty(g), how + ' dawn ' + d + ' is empty');; if (d > 15 && (g.colors || g.hat)) late++; if (d > 15 && g.hat) { hat++; T.eq(g.hat, 'party'); T.ok(G.hats(fs).indexOf('party') >= 0); }
        if (d > 15 && g.colors) { T.eq(g.colors, cols + 1, 'one at a time'); cols = g.colors; T.ok(SF.COLORS[cols - 1]); }
        if (g.choices.length) G.choose(fs, rng.pick(g.choices), g.copies); else fs.gift = null;
        if (how === 'book' && d % 3 === 0) G.sticker(fs, G.pairs[d]);
      }
      T.log(how + ': late surprises ' + late + ', hats ' + hat + ', colours ' + G.colors(fs)); T.eq(hat, 1); T.ok(G.colors(fs) <= SF.COLORS.length && SF.COLORS.length <= 32, 'the mesh keeps colours in five bits');
      var P = G.create(); P.forts[0] = fs; T.eq(G.colors(G.load(P.json()).forts[0]), G.colors(fs), 'saved');
    });
  });
  T.test('dare: good nights bring more cheetahs, bad ones take them back; never before night 3', function () {
    var fs = G.newFort(2, true); G.dawn(fs, WIN); G.dawn(fs, WIN); T.eq(fs.dare, 0); for (var i = 0; i < 12; i++) G.dawn(fs, WIN); T.eq(fs.dare, SF.DARE.max);
    T.ok(G.tonight(fs).length > G.nightList(fs.raidNight, 0, new SF.RNG(1)).length); G.dawn(fs, null); T.eq(fs.dare, SF.DARE.max, 'a quiet night changes nothing'); G.dawn(fs, SOME); T.eq(fs.dare, SF.DARE.max - 1); G.dawn(fs, NONE); T.eq(fs.dare, SF.DARE.max - 4);
    for (i = 1; i < 60; i++) { var a = G.nightList(i, 0, new SF.RNG(i)), b = G.nightList(i, 0, new SF.RNG(i), 8); T.ok(b.length <= SF.DARE.list && b.length >= a.length && (i > 2 || a.length === b.length), 'night ' + i); T.eq(count(b).boss || 0, count(a).boss || 0); b.forEach(function (k) { T.ok(SF.RAIDERS[k].from <= i, k + ' on night ' + i); }); }
  });
  T.test('a moon rung early: day two goes on where the child was, day three is over', function () {
    var fs = G.newFort(7); fs.todo = G.TUT.TOY; fs.tut = G.TUT.MOON; var g = G.dawn(fs, WIN); T.eq(fs.tut, G.TUT.TOY); T.ok(g.unlock.indexOf('tramp') >= 0 && g.unlock.indexOf('bath') >= 0, 'the toys of the first present are shown');
    var P = G.create(); P.forts[0] = fs; T.eq(G.load(P.json()).forts[0].tut, G.TUT.TOY, 'also after a reload'); G.dawn(fs, WIN); T.eq(fs.tut, G.TUT.DONE);
  });
  T.test('help: losing 6+ removes a raider (max 3), two perfect nights in a row give one back', function () {
    var fs = G.newFort(1, true);
    G.dawn(fs, { kept: 3 }); T.eq(fs.help, 0, 'lost 5'); G.dawn(fs, { kept: 2 }); T.eq(fs.help, 1, 'lost 6');
    for (var i = 0; i < 5; i++) G.dawn(fs, NONE); T.eq(fs.help, 3);
    G.dawn(fs, WIN); T.eq(fs.help, 3); G.dawn(fs, SOME); G.dawn(fs, WIN); T.eq(fs.help, 3, 'not in a row'); G.dawn(fs, WIN); T.eq(fs.help, 2);
    G.dawn(fs, WIN); T.eq(fs.help, 2, 'a new pair is needed'); G.dawn(fs, WIN); T.eq(fs.help, 1);
    G.dawn(fs, WIN); G.dawn(fs, null); G.dawn(fs, WIN); T.eq(fs.help, 0, 'a quiet night does not break the row');
    T.eq(fs.best, fs.raidNight - 1);
  });
  T.test('nights 1-15 match the table and open with a tiptoe', function () {
    for (var n = 1; n <= 15; n++) {
      var l = G.nightList(n, 0, new SF.RNG(n)), c = count(l);
      SF.RAIDER_IDS.forEach(function (id, k) { T.eq(c[id] || 0, SF.NIGHTS[n][k] || 0, 'night ' + n + ' ' + id); });
      T.eq(l[0], 'tiptoe'); same(l, G.nightList(n, 0, new SF.RNG(n)), 'deterministic');
    }
  });
  T.test('help thins the night but never empties it and never cancels the Boss', function () {
    T.eq(G.nightList(1, 3).length, 1); T.eq(G.nightList(2, 3).length, 1); T.eq(G.nightList(4, 2).length, 2); T.eq(G.nightList(8, 3).length, 2);
    var c = count(G.nightList(10, 3)); T.eq(c.boss, 1); T.eq(G.nightList(10, 3).length, SF.NIGHTS[10].reduce(function (a, b) { return a + b; }) - 3);
  });
  T.test('endless nights: budget, Boss every fifth, focus cycle, at most 14', function () {
    var price = { tiptoe: 1, springs: 2, climber: 2, digger: 3, boss: 6 }, focus = ['springs', 'climber', 'digger', 'tiptoe'], sizes = 0;
    for (var n = 16; n <= 120; n++) {
      var l = G.nightList(n, 0, new SF.RNG(n * 31)), c = count(l), B = Math.min(34, 20 + Math.floor((n - 15) / 2)), sum = l.reduce(function (a, id) { return a + price[id]; }, 0);
      T.ok(sum <= B, 'night ' + n + ' costs ' + sum + ' of ' + B); T.ok(l.length <= 14 && l.length >= 6, 'night ' + n + ' has ' + l.length);
      T.eq(c.boss || 0, n % 5 === 0 ? 1 : 0, 'boss ' + n);
      var f = focus[(n - 16) % 4], half = Math.floor((B - (n % 5 === 0 ? 6 : 0)) / 2); T.ok((c[f] || 0) >= Math.min(13, Math.floor(half / price[f])), 'focus ' + f + ' on night ' + n);
      sizes += l.length;
    }
    T.log('average endless raid ' + (sizes / 105).toFixed(1) + ' cheetahs');
  });
  T.test('the book has 36 pairs; a sticker is new once in either order and gives the second toy', function () {
    T.eq(G.pairs.length, 36); T.eq(Object.keys(count(G.pairs)).length, 36);
    var fs = G.newFort(1, true), had = fs.stock.bath;
    T.eq(G.sticker(fs, 'tramp>bath'), true); T.eq(fs.stock.bath, had + 1); T.eq(G.sticker(fs, 'bath>tramp'), false); T.eq(fs.stock.tramp, 2);
    T.eq(G.sticker(fs, 'tramp>tramp'), false); T.eq(G.sticker(fs, 'tramp>pillow'), false); T.eq(G.sticker(fs, null), false); T.eq(fs.book.length, 1);
    fs.dawns = 15; G.pairs.forEach(function (p) { G.sticker(fs, p); }); T.eq(fs.book.length, 36);
  });
  T.test('save and load round trip, including an unopened present', function () {
    var P = G.create(); P.slot = 2; P.muted = true; P.forts[2] = G.newFort(99, true);
    G.dawn(P.forts[2], WIN); G.sticker(P.forts[2], 'tramp>whoopee'); P.forts[2].cells = 'abc'; P.forts[2].pipes = [[1, 2]]; P.forts[2].extra = 5;
    var Q = G.load(P.json()); T.eq(Q.json(), P.json()); T.eq(Q.bad, false); T.ok(Q.forts[2].gift.choices.length === 3);
  });
  T.test('load survives any garbage', function () {
    var junk = ['', 'x', '{', 'null', '[]', '5', '"a"', '{}', '{"v":1}', '{"forts":5}', '{"v":1,"forts":[1,"a",[]]}', '{"v":-5,"forts":[{}]}', '{"v":99,"slot":9,"forts":[{"dawns":3}]}', undefined, null, 7, [], function () {}];
    junk.forEach(function (j) { var P = G.load(j); T.eq(P.forts.length, 3, String(j)); T.ok(P.slot >= 0 && P.slot <= 2); JSON.parse(P.json()); });
    /* wrong types everywhere, 3000 random mutations of a real save */
    var P0 = G.create(); P0.forts[0] = G.newFort(4, true); for (var i = 0; i < 6; i++) G.dawn(P0.forts[0], WIN);
    var base = P0.json(), rng = new SF.RNG(12), vals = [null, -1, 1e99, 'x', [], {}, true, 3.7, '__proto__', [null], { a: 1 }];
    for (i = 0; i < 3000; i++) {
      var o = JSON.parse(base), f = o.forts[0], k = Object.keys(f); for (var j = 0; j < 3; j++) f[rng.pick(k)] = rng.pick(vals);
      if (rng.chance(0.3)) f.gift = { choices: rng.pick(vals), unlock: rng.pick(vals), start: rng.pick(vals) };
      var g = G.load(JSON.stringify(o)).forts[0]; if (!g) continue;
      T.ok(g.dawns >= 0 && g.raidNight >= 1 && g.help <= 3 && g.yard <= 2 && Array.isArray(g.book) && G.unlocked(g).length >= 5);
      for (var id in g.stock) T.ok(g.stock[id] >= 0 && g.stock[id] <= SF.P[id].max);
      G.dawn(g, SOME); if (g.gift) G.choose(g, g.gift.choices[0], 2); G.nightList(g.raidNight, g.help);
    }
    var cut = base.slice(0, base.length / 2); T.eq(G.load(cut).bad, true); T.eq(G.load(base).bad, false);
  });
  T.test('migration hook runs old saves forward', function () {
    G.migrate[0] = function (o) { return { v: 1, slot: 0, forts: [{ dawns: o.day, tut: 9 }] }; };
    var P = G.load({ v: 0, day: 4 }); T.eq(P.forts[0].dawns, 4); T.ok(P.forts[0].stock.glove === 2, 'toys earned before are handed out'); delete G.migrate[0];
  });
  T.test('reconcile heals the toy count from what stands in the fort', function () {
    var fs = G.newFort(1, true), f = { id: new Uint8Array(SF.N) }; f.id[5] = SF.P.tramp.n; f.id[9] = SF.P.block.n;
    fs.stock.tramp = 7; G.reconcile(fs, f); T.eq(fs.stock.tramp, 1); T.eq(fs.stock.bath, 1);
    f.id[6] = f.id[7] = SF.P.tramp.n; G.reconcile(fs, f); T.eq(fs.stock.tramp, 0); T.eq(fs.own.tramp, 3);
  });
};
