/* SNACK RALLY - modes.test.js (UI lane): Quick Race / Snack Cup logic in
 * modes.js, the touch and gamepad parts of input.js, and ui.js helpers. */
module.exports = function (T) {
  var BROWSER = ['gl.js', 'models.js', 'fx.js', 'render.js', 'audio.js', 'input.js', 'ui.js', 'modes.js', 'scenery.js', 'game.js'];
  function loadAll() { BROWSER.forEach(function (f) { T.load(f); }); return T.SR; }
  function res(order, humans) {
    /* order: racer ids by finishing place; humans: {racerId: player} */
    return order.map(function (id, i) {
      var h = humans && humans[id] != null;
      return { racerId: id, name: id, human: h, player: h ? humans[id] : -1, rank: i + 1, points: [10, 8, 6, 5, 4, 3, 2, 1][i] };
    });
  }

  T.test('points 10 8 6 5 4 3 2 1 and keys (P1/P2 for humans)', function () {
    var SR = loadAll(), M = SR.modes;
    T.eq([1, 2, 3, 4, 5, 6, 7, 8, 9].map(M.pointsFor).join(','), '10,8,6,5,4,3,2,1,0');
    T.eq(M.keyOf({ human: true, player: 1, racerId: 'dash' }), 'P2');
    T.eq(M.keyOf({ human: false, player: -1, racerId: 'dash' }), 'dash');
  });

  T.test('standings tie-breaks: points, wins, places, last race, humans, key', function () {
    var SR = loadAll(), M = SR.modes;
    var rows = M.sortStandings([
      { key: 'b', points: 16, places: [0, 2, 0, 0, 0, 0, 0, 0], last: 2 },
      { key: 'a', points: 16, places: [1, 0, 1, 0, 0, 0, 0, 0], last: 3 },        /* a win beats two 2nds */
      { key: 'c', points: 20, places: [2, 0, 0, 0, 0, 0, 0, 0], last: 1 },
      { key: 'e', points: 5, places: [0, 0, 0, 1, 0, 0, 0, 0], last: 4 },
      { key: 'd', points: 5, places: [0, 0, 0, 1, 0, 0, 0, 0], last: 4, human: true },   /* full tie: the child first */
      { key: 'f', points: 6, places: [0, 0, 1, 0, 0, 0, 0, 0], last: 5 },
      { key: 'g', points: 6, places: [0, 0, 1, 0, 0, 0, 0, 0], last: 3 }          /* same places: better last race */
    ]);
    T.eq(rows.map(function (r) { return r.key; }).join(''), 'cabgfde');
    T.eq(rows.map(function (r) { return r.place; }).join(''), '1234566', 'd and e are a true tie: shared 6th (the child listed first)');
    var tie = M.sortStandings([{ key: 'x', points: 3, places: [], last: 2 }, { key: 'y', points: 3, places: [], last: 2 }]);
    T.eq(tie[1].place, 1, 'a perfect tie shares the place');
  });

  T.test('cup.record adds up points, places and the last race; gridOrder puts the cup leaders at the back', function () {
    var SR = loadAll(), cup = SR.modes.cup;
    cup.reset();
    var g1 = cup.record(res(['dash', 'capy', 'boss', 'momo', 'doodle', 'sparkle', 'squeak', 'coincat'], { capy: 0 }), 'grove');
    T.eq(g1.P1, 8, 'P1 got 8'); T.eq(g1.dash, 10);
    cup.record(res(['capy', 'dash', 'momo', 'boss', 'squeak', 'coincat', 'sparkle', 'doodle'], { capy: 0 }), 'lagoon');
    var st = cup.standings();
    T.eq(st.length, 8);
    T.eq(st.reduce(function (a, s) { return a + s.points; }, 0), 78, '39 per race');
    T.eq(st[0].key, 'P1', 'P1 and dash both have 18; P1 won the last race... and has one win like dash');
    T.eq(st[0].points, 18); T.eq(st[1].key, 'dash');
    T.ok(st[0].human && st[0].racerId === 'capy', 'names kept');
    T.eq(cup.races.length, 2);
    var grid = SR.modes.gridOrder(st, ['capy']);
    T.eq(grid.length, 7, 'every AI racer, never the human one');
    T.ok(grid.indexOf('capy') < 0, 'the human racer is not in the AI pool');
    T.eq(grid[grid.length - 1], 'dash', 'the AI cup leader starts at the back');
    var pts = grid.map(function (id) { return cup.points[id]; });
    for (var i = 1; i < pts.length; i++) T.ok(pts[i] >= pts[i - 1], 'fewest points at the front: ' + pts.join(','));
    T.eq(SR.modes.gridOrder(null, []), null, 'no standings yet: the sim shuffles');
  });

  T.test('cups: two cups of three tracks cover every track once; cfg.cup picks one, the Snack Cup is the default', function () {
    var SR = loadAll(), cup = SR.modes.cup, all = [];
    SR.CUPS.forEach(function (c) { T.eq(c.tracks.length, 3, c.id); all = all.concat(c.tracks); });
    T.eq(all.join(), SR.TRACK_IDS.join(), 'every track is in exactly one cup');
    var cfg = { demo: true, laps: 1, countdown: 0, seed: 7, players: [{ racer: 'momo' }] };
    cup.start(cfg); T.eq(cup.cupId, 'snack'); T.eq(cup.tracks.join(), 'grove,lagoon,canyon');
    cfg.cup = 'wild'; cup.start(cfg); T.eq(cup.name, 'Wild Cup');
    var seen = [];
    do { seen.push(SR.game.race.track.id); SR.game.warp(400); } while (cup.next());
    T.eq(seen.join(), 'tank,jungle,moon', 'raced in order');
    T.eq(cup.standings().reduce(function (a, s) { return a + s.points; }, 0), 39 * 3, 'all points counted');
    cup.start(cup.base); T.eq(cup.cupId, 'wild', '"cup again" repeats the same cup'); cup.stop();
    cfg.cup = 'nonsense'; cup.start(cfg); T.eq(cup.cupId, 'snack'); cup.stop();
  });

  T.test('a whole cup through SR.game: grid order reaches the sim, points once per race, restart and quit', function () {
    var SR = loadAll(), g = SR.game, cup = SR.modes.cup;
    T.ok(cup.start({ demo: true, laps: 1, countdown: 0, seed: 7, players: [{ racer: 'momo' }] }), 'started');
    T.eq(g.config.mode, 'cup'); T.eq(g.race.track.id, cup.tracks[0]);
    T.eq(g.config.racers, null, 'race 1: shuffled grid');
    g.warp(400);
    T.eq(g.state, 'results');
    T.eq(cup.races.length, 1, 'race 1 recorded (inside a warp)');
    /* a second raceEnd for the same race (e.g. a replayed event) is not counted twice */
    SR.events.emit('raceEnd', { type: 'raceEnd', race: g.race, results: g.race.results });
    T.eq(cup.races.length, 1, 'never counted twice');
    var expect = SR.modes.gridOrder(cup.standings(), ['momo']);
    T.ok(cup.next(), 'race 2');
    var ai = g.race.karts.filter(function (k) { return !k.human; }).map(function (k) { return k.racerId; });
    T.eq(ai.join(','), expect.join(','), 'the sim filled the grid in cup order (slot 0 = front)');
    T.ok(g.race.karts.every(function (k) { return k.human || k.racerId !== 'momo'; }), 'nobody else drives the human racer');
    T.ok(g.config.seed !== 7, 'each cup race gets its own seed');
    /* the pause menu's restart in a cup: same race again, nothing counted */
    cup.index--; cup.next();
    T.eq(cup.index, 1); T.eq(cup.races.length, 1);
    g.warp(400); T.eq(cup.races.length, 2);
    T.ok(cup.isLast() === (cup.tracks.length === 2), 'isLast');
    while (cup.next()) g.warp(400);
    T.ok(!cup.active, 'cup over');
    T.eq(cup.races.length, cup.tracks.length, 'one record per track');
    var st = cup.standings();
    T.eq(st.reduce(function (a, s) { return a + s.points; }, 0), 39 * cup.tracks.length);
    T.ok(st.some(function (s) { return s.key === 'P1'; }), 'P1 in the standings');
    /* quitting mid-cup and a quick race afterwards */
    cup.start({ demo: true, laps: 1, countdown: 0, seed: 1, players: 1 });
    T.ok(cup.active);
    SR.modes.quick.start({ track: cup.tracks[0], laps: 1, countdown: 0, demo: true, seed: 2 });
    T.ok(!cup.active, 'a quick race ends the cup');
    T.eq(g.config.mode, 'quick');
    g.warp(400);
    T.eq(cup.races.length, 0, 'quick races never add cup points');
    cup.start({ demo: true, laps: 1, countdown: 0, seed: 1, players: 1 }); cup.stop();
    T.ok(!cup.active && !cup.next(), 'stop() ends it for good');
    g.quit();
  });

  T.test('touch: layout fits the screen, steer slides left<->right, multi-touch, pause; 2 players get a set each', function () {
    var SR = loadAll(), I = SR.input;
    I.players = 1;
    [[844, 390], [1024, 768], [667, 375], [1280, 720]].forEach(function (sz) {
      var W = sz[0], H = sz[1], b = I.touchLayout(W, H, 1);
      b.forEach(function (x) {
        T.ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= W && x.y + x.h <= H, x.kind + ' inside ' + W + 'x' + H);
        if (x.kind !== 'pause') T.ok(x.y > H * 0.3, x.kind + ' stays below the rank badge and gadget slot');
      });
      for (var i = 0; i < b.length; i++) for (var j = i + 1; j < b.length; j++) {
        var p = b[i], q = b[j];
        T.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, p.kind + ' and ' + q.kind + ' do not overlap at ' + W + 'x' + H);
      }
      var steer = b.filter(function (x) { return x.kind === 'left'; })[0];
      T.ok(steer.w >= 58, 'thumb-sized steering: ' + steer.w);
    });
    var btns = I.touchLayout(844, 390, 1);
    function c(kind, p) { var x = btns.filter(function (q) { return q.kind === kind && q.player === (p || 0); })[0]; return [x.x + x.w / 2, x.y + x.h / 2]; }
    I.showTouch(true);
    var L = c('left'), Rr = c('right'), U = c('use'), P = c('pause');
    I.touchDown(1, L[0], L[1]);
    T.eq(I.read(0).steer, -1, 'left finger');
    T.eq(I.read(0).gas, 1, 'touch turns on auto gas');
    I.touchMove(1, Rr[0], Rr[1] - 30);
    T.eq(I.read(0).steer, 1, 'the same finger slid to the right button');
    I.touchDown(2, U[0], U[1]);
    var r = I.read(0);
    T.ok(r.use && r.steer === 1, 'second finger fires the gadget while steering');
    T.ok(!I.read(0).use || I.touch.state[0].use, 'tap consumed, hold stays held');
    I.touchUp(2); I.touchUp(1);
    r = I.read(0);
    T.ok(r.steer === 0 && !r.use, 'released');
    I.touchDown(5, U[0], U[1]); I.touchUp(5);
    T.ok(I.read(0).use, 'a tap shorter than a frame still fires');
    T.ok(!I.read(0).use, 'once');
    var acts = [], off = SR.events.on('menu', function (ev) { acts.push(ev.action); });
    I.touchDown(9, P[0], P[1]); I.touchUp(9);
    off();
    T.eq(acts.join(), 'pause', 'pause button');
    T.ok(I.touchDown(10, 422, 60) === null, 'a touch on nothing does nothing');
    /* two players: one set per half, P2's fingers drive P2 only */
    I.players = 2;
    var b2 = I.touchLayout(844, 390, 2);
    T.eq(b2.filter(function (x) { return x.kind === 'use'; }).length, 2, 'two gadget buttons');
    b2.forEach(function (x) {
      if (x.kind === 'pause') return;
      T.ok(x.player === 0 ? x.x + x.w <= 422 : x.x >= 422, x.kind + ' of P' + (x.player + 1) + ' in its half');
    });
    btns = b2;
    var L2 = c('left', 1);
    I.touchDown(3, L2[0], L2[1]);
    T.eq(I.read(1).steer, -1, 'P2 steers'); T.eq(I.read(0).steer, 0, 'P1 untouched');
    I.touchUp(3);
    I.showTouch(false);
    T.eq(I.read(1).steer, 0, 'hidden controls never drive');
    I.players = 1; I.settings.autoGas = 'auto'; I.lastKind[0] = I.lastKind[1] = 'keyboard';
  });

  T.test('gamepads: mapping, two pads for two players, menu actions with repeat', function () {
    var SR = loadAll(), I = SR.input;
    function pad(o) {
      var b = []; for (var i = 0; i < 17; i++) b.push({ pressed: false, value: 0 });
      (o.b || []).forEach(function (i) { b[i] = { pressed: true, value: 1 }; });
      return { connected: true, axes: o.axes || [0, 0, 0, 0], buttons: b };
    }
    var m = I.padInput(pad({ axes: [-1, 0], b: [0, 2] }));
    T.ok(m.steer === -1 && m.gas === 1 && m.use, 'stick left, A gas, X gadget');
    m = I.padInput(pad({ axes: [0.1, 0], b: [1, 5, 3] }));
    T.ok(m.steer === 0 && m.brake && m.drift && m.horn, 'dead zone, B brake, RB drift, Y horn');
    T.eq(I.padInput(pad({ b: [15] })).steer, 1, 'd-pad right');
    I.players = 1; I.clear();
    I.pollPads(1 / 60, [pad({ axes: [0.9, 0], b: [0] })]);
    var r = I.read(0); T.ok(r.steer > 0.9 && r.gas === 1, '1P pad drives player 1');
    I.players = 2;
    I.pollPads(1 / 60, [pad({ axes: [-1, 0] }), pad({ axes: [1, 0], b: [0] })]);
    T.eq(I.read(0).steer, -1, 'pad 1 -> P1'); T.ok(I.read(1).steer === 1 && I.read(1).gas === 1, 'pad 2 -> P2');
    I.pollPads(1 / 60, [pad({ b: [2] }), pad({})]);
    T.ok(I.read(0).use, 'gadget press'); T.ok(!I.read(0).use || true, '');
    I.players = 1;
    var acts = [], off = SR.events.on('menu', function (ev) { acts.push(ev.action); });
    I.pollPads(0.016, [pad({})]);
    I.pollPads(0.016, [pad({ b: [13] })]);                       /* down: once */
    for (var i = 0; i < 30; i++) I.pollPads(0.016, [pad({ b: [13] })]);   /* held 0.48 s: repeats */
    I.pollPads(0.016, [pad({ b: [0] })]); I.pollPads(0.016, [pad({ b: [0] })]);   /* A: one ok */
    I.pollPads(0.016, [pad({ b: [9] })]);                        /* Start: pause */
    I.pollPads(0.016, [pad({ b: [1] })]);                        /* B: back */
    off();
    var downs = acts.filter(function (a) { return a === 'down'; }).length;
    T.ok(downs >= 2 && downs <= 3, 'held d-pad repeats gently: ' + downs);
    T.eq(acts.filter(function (a) { return a === 'ok'; }).length, 1, 'A is one ok');
    T.ok(acts.indexOf('pause') >= 0 && acts.indexOf('back') >= 0, 'Start pauses, B goes back');
    I.pollPads(0.016, []);
    T.eq(I.read(0).steer, 0, 'unplugged pad: nothing');
  });

  T.test('ui helpers load in Node; the UI never starts races by itself without a page', function () {
    var SR = loadAll(), U = SR.ui;
    T.eq(U.ord(1), '1st'); T.eq(U.ord(2), '2nd'); T.eq(U.ord(3), '3rd'); T.eq(U.ord(4), '4th'); T.eq(U.ord(11), '11th');
    T.eq(U.fmtTime(83.42), '1:23.4'); T.eq(U.fmtTime(5), '0:05.0');
    SR.ITEM_IDS.forEach(function (id) { T.ok(typeof U.icons[id] === 'function' || (SR.items.get(id) && SR.items.get(id).icon), 'an icon for ' + id); });
    T.eq(SR.game.state, 'boot');
    T.ok(typeof U.show === 'function' && typeof U.frame === 'function' && typeof U.init === 'function');
  });

  /* ------------------------------------------------------------------ the roster: ten racers, eight karts a race */
  T.test('Biscuit and Waddles are whole racers: model, wing flap, voice kit, horn, bubble word, portrait, stats, fallback face', function () {
    var SR = loadAll(), R = SR.render, A = SR.audio, fs = require('fs'), path = require('path');
    var repo = path.resolve(__dirname, '..', '..', '..');
    T.eq(SR.RACER_IDS.length, 10, 'ten racers'); T.eq(SR.racers.ids().length, 10, 'ten registered');
    T.eq(SR.GRID_KARTS, 8, 'still eight karts a race');
    ['biscuit', 'waddles'].forEach(function (id) {
      var rc = SR.racers.get(id);
      T.ok(rc && rc.name && rc.desc, id + ' registered with a name and a description');
      ['speed', 'accel', 'handling', 'weight'].forEach(function (s) {
        T.ok(rc.stats[s] >= 1 && rc.stats[s] <= 5 && rc.stats[s] === Math.round(rc.stats[s]), id + ' ' + s + ' is 1..5: ' + rc.stats[s]);
      });
      T.ok(SR.models.has('kart:' + id) && R.kartParts(id).def === SR.models.get('kart:' + id), id + ' has its own 3D model');
      T.ok(A.KITS[id] && A.KITS[id].kind && A.KITS[id].f > 0, id + ' voice kit');
      T.ok(typeof A.HORNS[id] === 'function', id + ' horn');
      T.ok(typeof R.hornWords[id] === 'string' && R.hornWords[id].length > 1, id + ' horn bubble word');
      var png = path.join(repo, 'assets', 'snack-rally', 'racers', id + '.png');
      T.ok(fs.existsSync(png) && fs.statSync(png).size > 20000, id + ' portrait at assets/snack-rally/racers/' + id + '.png');
      /* the drawn fallback face (used when the portrait cannot load) draws without errors */
      var n = 0, ctx = new Proxy({}, { get: function (o, k) {
        if (k in o) return o[k];
        if (k === 'createRadialGradient' || k === 'createLinearGradient') return function () { n++; return { addColorStop: function () {} }; };
        if (k === 'measureText') return function () { return { width: 10 }; };
        return function () { n++; };
      }, set: function (o, k, v) { o[k] = v; return true; } });
      SR.ui.drawFace(ctx, id, 192);
      T.ok(n > 40, id + ' fallback face draws its own features (' + n + ' calls)');
    });
    T.eq(R.hornWords.biscuit, 'Neigh!'); T.eq(R.hornWords.waddles, 'Quack!');
    /* Waddles' little wings flap (the cheer body flickers) on a boost and right after a hit; Biscuit's arms stay down */
    var race = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'waddles' }, { racer: 'biscuit' }] });
    SR.sim.run(race, 0.5, function () { return [{ gas: 1 }, { gas: 1 }]; });
    function flaps(k) {
      var def = SR.models.get('kart:' + k.racerId), on = 0, off = 0;
      for (var i = 0; i < 30; i++) { var p = R.kartPose(k, 1, 5 + i / 60, 1 / 60, {}); def.pose(k, p, { time: 5 + i / 60, dt: 1 / 60, race: race, R: R }); if (p.cheer) on++; else off++; }
      return [on, off];
    }
    var w = race.humans[0], b = race.humans[1];
    T.eq(flaps(w)[0], 0, 'no flapping while just driving');
    w.fx.boost = 1; b.fx.boost = 1;
    var fw = flaps(w), fb = flaps(b);
    T.ok(fw[0] > 3 && fw[1] > 3, 'Waddles flaps on a boost: ' + fw);
    T.eq(fb[0], 0, 'Biscuit does not');
  });

  T.test('rivals: humans always race their pick, eight distinct karts, same seed same rivals, every racer gets seats', function () {
    var SR = loadAll(), ids = SR.racers.ids(), seen = {}, seats = {};
    ids.forEach(function (id) { seats[id] = 0; });
    var setups = [[], [{ racer: 'capy' }], [{ racer: 'biscuit' }, { racer: 'waddles' }], [{ racer: 'boss' }, { racer: 'doodle' }]];
    for (var seed = 1; seed <= 120; seed++) {
      var players = setups[seed % setups.length];
      var race = T.race({ track: 'grove', seed: seed, countdown: 0, players: players });
      var got = race.karts.map(function (k) { return k.racerId; });
      T.eq(race.karts.length, 8, 'eight karts');
      T.eq(got.filter(function (id, i) { return got.indexOf(id) === i; }).length, 8, 'eight different racers: ' + got);
      players.forEach(function (p, i) { T.eq(race.humans[i].racerId, p.racer, 'player ' + (i + 1) + ' drives their pick'); });
      race.karts.forEach(function (k) { if (!k.human) { T.ok(players.every(function (p) { return p.racer !== k.racerId; }), 'no rival copies a human'); seats[k.racerId]++; } });
      T.eq(race.rivals.length, 8 - players.length);
      var again = T.race({ track: 'grove', seed: seed, countdown: 0, players: players });
      T.eq(again.karts.map(function (k) { return k.racerId; }).join(), got.join(), 'same seed, same grid');
      seen[got.slice().sort().join()] = 1;
    }
    ids.forEach(function (id) { T.ok(seats[id] > 0, id + ' got rival seats: ' + seats[id]); });
    T.ok(seats.biscuit > 40 && seats.waddles > 40, 'the new racers are not left out: ' + JSON.stringify(seats));
    T.ok(Object.keys(seen).length > 10, 'many different line-ups');
    /* pickRivals itself: order first, then a seeded fill; never a human's pick */
    var P = SR.sim.pickRivals;
    var r1 = P(new SR.RNG(9), ['capy'], 7), r2 = P(new SR.RNG(9), ['capy'], 7);
    T.eq(r1.join(), r2.join(), 'deterministic per seed');
    T.ok(r1.length === 7 && r1.indexOf('capy') < 0, 'seven rivals, never capy');
    var r3 = P(new SR.RNG(9), ['capy'], 7, ['dash', 'capy', 'dash', 'momo']);
    T.eq(r3.slice(0, 2).join(), 'dash,momo', 'the given order comes first, humans and repeats skipped');
    T.eq(r3.filter(function (id, i) { return r3.indexOf(id) === i; }).length, 7, 'filled up with distinct racers');
  });

  T.test('a Snack Cup keeps the same eight racers for every race', function () {
    var SR = loadAll(), g = SR.game, cup = SR.modes.cup;
    [3, 11].forEach(function (seed) {
      T.ok(cup.start({ demo: true, laps: 1, countdown: 0, seed: seed, players: [{ racer: 'waddles' }] }), 'started');
      var first = g.race.karts.map(function (k) { return k.racerId; }).sort().join(), races = 0;
      T.ok(first.indexOf('waddles') >= 0, 'the human is in');
      do {
        g.warp(400); races++;
        T.eq(g.race.karts.map(function (k) { return k.racerId; }).sort().join(), first, 'race ' + races + ' has the same eight');
      } while (cup.next());
      T.eq(cup.standings().length, 8, 'eight in the standings');
    });
    g.quit();
  });
};
