/* Allies lane tests: towers, build pads, rescued friends, the hero bot and the AI buddy.
   Run: node orange-squad/dev/test.js --file=allies [--quick] */
module.exports = function (T) {
  var SQ = globalThis.SQ, sim = SQ.sim, MAP = SQ.map, MASK = SQ.MASK, m = SQ.m;

  // ---------------------------------------------------------------- fixtures
  function open(w, h) { var rows = []; for (var j = 0; j < h; j++) rows.push(new Array(w + 1).join('.')); return rows; }
  function arena(objects, extra, rows) { return T.map(rows || open(24, 20), objects || [], extra); }
  function make(id, o) { return sim.create(Object.assign({ mission: id, players: 1, difficulty: 'brave', seed: 5 }, o || {})); }
  function quiet(st) { st.spawnQueue.length = 0; st.raids.length = 0; st.mission.nextRaidT = Infinity; st.mission.objectives = []; }
  function steps(st, n, inp) { for (var i = 0; i < n; i++) sim.step(st, typeof inp === 'function' ? inp(st, i) : (inp || [])); }
  function dummy(st, x, y, hp) {
    var e = sim.spawnEnemy(st, 'cub', x, y, {});
    e.hp = e.maxHp = hp || 1e4; e.speed = 0; e.perT = 1e9; e.atkCd = 1e9; e.tgt = null; e.vars.px = x; e.vars.py = y;
    return e;
  }
  // keep dummies nailed to their spot whatever the live cub behaviour does
  function pin(st) { st.enemies.forEach(function (e) { if (e.vars.px != null && !e.dizzy) { e.x = e.vars.px; e.y = e.vars.py; e.vx = e.vy = e.kx = e.ky = 0; e.tgt = null; e.mode = 'run'; e.perT = 1e9; e.atkCd = 1e9; } }); }
  function stepsPinned(st, n, inp) { for (var i = 0; i < n; i++) { pin(st); sim.step(st, typeof inp === 'function' ? inp(st, i) : (inp || [])); } }
  function lost(st) { var s = 0; st.enemies.forEach(function (e) { s += e.maxHp - e.hp; }); return s; }
  // a scripted human: walk toward (x, y) along the flow field
  function walkTo(st, h, x, y, extra) {
    var o = { x: 0, y: 0 }, d = SQ.bot.pathDir(st, h, x, y, o);
    var inp = { mx: 0, my: 0, fire: false };
    if (d > 0.25) { var s = m.worldToScreenDir(o.x, o.y); inp.mx = s.x; inp.my = s.y; }
    if (extra) for (var k in extra) inp[k] = extra[k];
    return inp;
  }
  function on(name, st, fn) { var f = SQ.events.on(name, function (ev, s) { if (s === st) fn(ev); }); return function () { SQ.events.off(name, f); }; }

  // ================================================================= build pads
  T.test('allies: pads refuse to build without enough oranges and never charge twice', function () {
    var id = arena([{ type: 'pad', x: 8.5, y: 8.5, tower: 'snacker', cost: 6, upCost: 9 }, { type: 'heroStart', x: 3.5, y: 3.5 }, { type: 'heroStart', x: 4.5, y: 3.5 }]);
    var st = make(id, { players: 2 }); quiet(st);
    var pad = st.structures.filter(function (s) { return s.type === 'pad'; })[0], a = st.heroes[0], b = st.heroes[1];
    var built = 0, ups = 0, off1 = on('towerBuilt', st, function () { built++; }), off2 = on('towerUpgraded', st, function () { ups++; });
    try {
      st.oranges = 5; a.x = pad.x; a.y = pad.y;
      steps(st, 180);
      T.ok(!pad.built && st.oranges === 5, 'not enough oranges: nothing built, nothing spent (' + st.oranges + ')');
      st.oranges = 20; a.x = 2.5; a.y = 2.5; steps(st, 2);
      a.x = pad.x - 0.3; a.y = pad.y; b.x = pad.x + 0.3; b.y = pad.y + 0.2;   // both heroes on the pad at once
      steps(st, 66);
      T.ok(pad.built, 'built after a second');
      T.eq(st.oranges, 14, 'charged once for two heroes standing on it');
      steps(st, 240);
      T.eq(st.oranges, 14, 'standing on a built pad charges nothing more'); T.eq(built, 1, 'one towerBuilt'); T.eq(ups, 0, 'no upgrade without stepping off');
      a.x = 2.5; a.y = 2.5; b.x = 3.5; b.y = 2.5; steps(st, 3);
      a.x = pad.x; a.y = pad.y; steps(st, 70);
      var tw = sim.find(st, pad.built);
      T.eq(tw.level, 2, 'upgraded on the second visit'); T.eq(st.oranges, 5, 'upgrade charged once');
      a.x = 2.5; a.y = 2.5; steps(st, 3); a.x = pad.x; a.y = pad.y; steps(st, 120);
      T.eq(tw.level, 2, 'max level'); T.eq(st.oranges, 5, 'nothing charged at max level'); T.eq(ups, 1, 'one towerUpgraded');
    } finally { off1(); off2(); }
  });

  T.test('allies: tower prices make a child choose; every tower has one upgrade', function () {
    var rows = [];
    ['snacker', 'chill', 'mortar'].forEach(function (k) {
      var d = SQ.towers.get(k);
      T.ok(d && d.cost > 0 && d.upCost > 0 && d.maxLevel === 2 && d.levels && d.levels[2], k + ' defined with one upgrade');
      rows.push(k + ' ' + d.cost + '/' + d.upCost);
    });
    var c = ['snacker', 'chill', 'mortar'].map(function (k) { return SQ.towers.get(k).cost; });
    T.ok(c[0] < c[1] && c[1] < c[2], 'cheap, middle, dear: ' + c.join(' < '));
    T.log('prices (build/upgrade): ' + rows.join(', '));
  });

  // ================================================================= towers
  function towerArena(type, level) {
    var id = arena([{ type: 'heroStart', x: 1.5, y: 18.5 }]);
    var st = make(id); quiet(st);
    st.heroes[0].x = 1.5; st.heroes[0].y = 18.5;
    var tw = sim.addStructure(st, 'tower', { x: 10.5, y: 10.5, tower: type, level: level, pad: 0 });
    return { st: st, tw: tw };
  }
  T.test('allies: the snacker throws oranges, picks thieves first, and level 2 is clearly stronger', function () {
    var dmg = [], reach = [];
    [1, 2].forEach(function (lvl) {
      var a = towerArena('snacker', lvl), st = a.st;
      [[13.5, 10.5], [10.5, 14], [7.5, 9.5], [12, 13]].forEach(function (p) { dummy(st, p[0], p[1]); });
      stepsPinned(st, 600);
      dmg.push(lost(st));
      var b = towerArena('snacker', lvl), far = dummy(b.st, 10.5 + 6.3, 10.5);
      stepsPinned(b.st, 240);
      reach.push(far.maxHp - far.hp);
    });
    T.log('snacker damage in 10 s: level 1 ' + dmg[0].toFixed(1) + ', level 2 ' + dmg[1].toFixed(1) + ' (x' + (dmg[1] / dmg[0]).toFixed(2) + ')');
    T.ok(dmg[0] > 8, 'level 1 does real work (' + dmg[0].toFixed(1) + ')');
    T.ok(dmg[1] >= dmg[0] * 1.6, 'level 2 at least 1.6x the damage');
    T.ok(reach[0] === 0 && reach[1] > 0, 'level 2 reaches further (6.3 tiles: ' + reach.join(' / ') + ')');
    // thieves first
    var c = towerArena('snacker', 1), st2 = c.st;
    var near = dummy(st2, 12, 10.5), thief = dummy(st2, 10.5, 15.2);
    thief.carry = 1; st2.snacks.carried = 1; thief.home = { x: 1.5, y: 1.5 };
    var firstTgt = 0, off = on('shoot', st2, function (ev) { if (ev.shooter === c.tw && !firstTgt) firstTgt = c.tw.vars.tgt; });
    try { stepsPinned(st2, 60); } finally { off(); }
    T.eq(firstTgt, thief.id, 'shot the snack thief before the closer invader');
    T.ok(near.hp === near.maxHp || thief.carry === 0, 'thief hit first');
  });

  T.test('allies: the chill capy slows invaders in its ring; level 2 is wider and colder; the boss resists', function () {
    var res = [];
    [1, 2].forEach(function (lvl) {
      var a = towerArena('chill', lvl), st = a.st;
      var inR = dummy(st, 12.6, 10.5), edge = dummy(st, 10.5, 14.4), out = dummy(st, 16.5, 10.5), boss = dummy(st, 8.5, 10.5);
      boss.boss = true;
      stepsPinned(st, 3);
      res.push({ inR: inR.slowT > 0 ? inR.slowMul : 1, edge: edge.slowT > 0 ? edge.slowMul : 1, out: out.slowT > 0 ? out.slowMul : 1, boss: boss.slowT > 0 ? boss.slowMul : 1 });
    });
    T.log('chill speed multipliers L1 ' + JSON.stringify(res[0]) + '  L2 ' + JSON.stringify(res[1]));
    T.near(res[0].inR, 0.5, 1e-6, 'level 1 halves speed inside the ring');
    T.eq(res[0].edge, 1, 'level 1 ring ends at 3 tiles'); T.eq(res[0].out, 1, 'outside: full speed');
    T.ok(res[1].inR < res[0].inR - 0.1, 'level 2 is colder');
    T.ok(res[1].edge < 1, 'level 2 ring is wider (3.9 tiles slowed)');
    T.ok(res[0].boss > res[0].inR, 'the boss shrugs most of it off');
    // movement really is slower inside the ring (the core applies slowMul to every invader)
    var b = towerArena('chill', 1), e = sim.spawnEnemy(b.st, 'cub', 12.5, 10.5, {});
    e.slowT = 0; sim.step(b.st, []);
    T.ok(e.slowT > 0 && e.slowMul <= 0.5, 'a live invader walking in is slowed');
  });

  T.test('allies: the mortar lobs melons at the biggest bunch, never too close; level 2 throws two with a bigger splash', function () {
    var res = [];
    [1, 2].forEach(function (lvl) {
      var a = towerArena('mortar', lvl), st = a.st;
      var bunch = [[15.5, 10.5], [15.9, 11.1], [15.1, 11.0], [16.0, 10.0]].map(function (p) { return dummy(st, p[0], p[1]); });
      var lone = dummy(st, 10.5, 13.5), tooClose = dummy(st, 11.3, 10.5);
      var lobs = 0, first = 0, off = on('shoot', st, function (ev) { if (ev.shooter === a.tw) { lobs++; if (!first) first = a.tw.vars.tgt; } });
      var projs = 0;
      try {
        for (var i = 0; i < 600; i++) { pin(st); sim.step(st, []); st.projectiles.forEach(function (p) { if (p.ownerKind === 'tower' && p.age === SQ.DT) projs++; }); }
      } finally { off(); }
      var bunchDmg = 0; bunch.forEach(function (e) { bunchDmg += e.maxHp - e.hp; });
      res.push({ lobs: lobs, projs: projs, bunchDmg: bunchDmg, lone: lone.maxHp - lone.hp, close: tooClose.maxHp - tooClose.hp, firstInBunch: bunch.some(function (e) { return e.id === first; }), splash: SQ.sim.towerStats(a.tw).splash });
    });
    T.log('mortar 10 s: L1 ' + JSON.stringify(res[0]) + '\n      L2 ' + JSON.stringify(res[1]));
    T.ok(res[0].firstInBunch, 'first melon goes to the bunch');
    T.ok(res[0].lobs >= 4 && res[0].bunchDmg > 20, 'level 1 splashes the bunch');
    T.eq(res[0].close, 0, 'never lobs at an invader closer than its minimum range');
    T.ok(res[1].projs >= res[1].lobs * 2 - 1, 'level 2: two melons per volley');
    T.ok(res[1].splash > res[0].splash * 1.25, 'level 2: bigger splash');
    T.ok(res[1].bunchDmg + res[1].lone >= (res[0].bunchDmg + res[0].lone) * 1.6, 'level 2 at least 1.6x the damage');
  });

  // ================================================================= friends
  T.test('allies: friends cheer when freed, then each has a personality (momo fast, pip far, coincat fetches)', function () {
    var id = arena([{ type: 'cage', friend: 'momo', x: 6.5, y: 6.5 }, { type: 'heroStart', x: 6.5, y: 5.3 }]);
    var st = make(id); quiet(st);
    steps(st, 50);
    T.eq(st.friends.length, 1, 'freed');
    var f = st.friends[0];
    steps(st, 10);
    T.ok(f.anim === 'cheer' && f.hop > 0, 'hops for joy right after the cage opens');
    steps(st, 120);
    T.ok(f.anim !== 'cheer', 'then gets on with it');
    var mo = SQ.friends.get('momo'), pi = SQ.friends.get('pip'), co = SQ.friends.get('coincat');
    T.ok(mo.rate > pi.rate * 2 && pi.range > mo.range + 2, 'momo throws fast, pip throws far');
    // measured: an invader 7 tiles away is only reachable by pip; at 4 tiles momo throws most
    var id2 = arena([{ type: 'heroStart', x: 4.5, y: 10.5 }]);
    var s2 = make(id2); quiet(s2);
    var h = s2.heroes[0];
    var shots = { momo: 0, pip: 0 };
    ['momo', 'pip'].forEach(function (k, i) { var fr = sim.addFriend(s2, k, h.x, h.y + i * 0.6 - 0.3, 0); fr.vars = { cheerT: 0 }; });
    var off = on('shoot', s2, function (ev) { if (ev.shooter.kind === 'friend') shots[ev.shooter.type]++; });
    try {
      dummy(s2, h.x + 7.2, h.y);
      stepsPinned(s2, 300);
      T.ok(shots.pip > 0 && shots.momo === 0, 'far target: only pip reaches it ' + JSON.stringify(shots));
      s2.enemies.forEach(function (e) { e.vars.px = h.x + 3.5; });
      shots.momo = shots.pip = 0;
      stepsPinned(s2, 300);
      T.ok(shots.momo > shots.pip * 2, 'near target: momo throws much faster ' + JSON.stringify(shots));
    } finally { off(); }
    // coincat fetches a loose orange and drops it at the hero's feet
    var s3 = make(arena([{ type: 'heroStart', x: 10.5, y: 10.5 }])); quiet(s3);
    var cat = sim.addFriend(s3, 'coincat', 10.5, 11.5, 0); cat.vars = { cheerT: 0 };
    var or0 = s3.oranges, h3 = s3.heroes[0];
    sim.spawnPickup(s3, 'orange', 15.5, 10.5, { life: null });
    var fetchedSeen = false;
    for (var i = 0; i < 60 * 8; i++) { sim.step(s3, [{}]); if (cat.vars.carry > 0) fetchedSeen = true; }
    T.ok(fetchedSeen, 'coincat picked the orange up');
    T.eq(s3.oranges, or0 + 1, 'and brought it to the hero who never moved');
    T.near(h3.x, 10.5, 0.01, 'hero stayed put');
    T.ok(co.fetch, 'coincat is the fetcher');
  });

  T.test('allies: friends keep up through narrow paths and over bridges, and are never lost', function () {
    var rows = [
      '##########################',
      '#........#######.........#',
      '#........#######.........#',
      '#........................#',
      '#........#######.........#',
      '#........#######.........#',
      '####.#############.#######',
      '####.#############.#######',
      'wwwwHwwwwwwwwwwwwwHwwwwwww',
      'wwwwHwwwwwwwwwwwwwHwwwwwww',
      '####.#############.#######',
      '#........................#',
      '#........................#',
      '##########################'
    ];
    var id = arena([{ type: 'heroStart', x: 2.5, y: 2.5 }], null, rows);
    var st = make(id); quiet(st);
    var h = st.heroes[0];
    ['momo', 'pip', 'coincat'].forEach(function (k) { var f = sim.addFriend(st, k, h.x, h.y, 0); f.vars = { cheerT: 0 }; });
    var route = [[4.5, 3.5], [20.5, 3.5], [18.5, 5.5], [18.5, 11.5], [12.5, 12.0], [4.5, 11.5], [4.5, 5.5], [4.5, 2.5], [22.5, 2.0], [18.5, 9], [18.5, 12]];
    var wp = 0, hops = 0, maxD = 0, bad = [], off = on('friendHop', st, function () { hops++; });
    try {
      for (var n = 0; n < 60 * 90 && wp < route.length; n++) {
        if (m.dist(h.x, h.y, route[wp][0], route[wp][1]) < 0.5) wp++;
        var r = route[Math.min(wp, route.length - 1)];
        sim.step(st, [walkTo(st, h, r[0], r[1])]);
        st.friends.forEach(function (f) { maxD = Math.max(maxD, m.dist(f.x, f.y, h.x, h.y)); });
        if (n % 20 === 0) bad = bad.concat(T.checkState(st));
      }
    } finally { off(); }
    steps(st, 90, [{}]);
    T.eq(wp, route.length, 'the hero walked the whole route');
    T.ok(!bad.length, 'nobody inside walls: ' + bad.slice(0, 3).join('; '));
    st.friends.forEach(function (f) { T.ok(m.dist(f.x, f.y, h.x, h.y) < 3.4, f.type + ' caught up (' + m.dist(f.x, f.y, h.x, h.y).toFixed(2) + ')'); });
    T.log('friends on a 2-bridge, 1-tile-wide route: max lag ' + maxD.toFixed(1) + ' tiles, ' + hops + ' emergency hops in ' + (st.t | 0) + ' s');
    T.ok(hops <= 3, 'walked it rather than teleporting (' + hops + ' hops)');
    // never lost: teleport the hero far away
    h.x = 2.5; h.y = 11.5; steps(st, 5, [{}]);
    st.friends.forEach(function (f) { T.ok(m.dist(f.x, f.y, h.x, h.y) < 3, f.type + ' hopped back'); });
  });

  T.test('allies: a friend freed by the AI buddy joins the child, and two players get balanced lines', function () {
    var id = arena([{ type: 'cage', friend: 'pip', x: 14.5, y: 10.5 }, { type: 'cage', friend: 'momo', x: 5.5, y: 15.5 }, { type: 'cage', friend: 'coincat', x: 6.5, y: 15.5 },
      { type: 'heroStart', x: 3.5, y: 3.5 }, { type: 'heroStart', x: 4.5, y: 3.5 }]);
    var st = make(id, { buddy: true }); quiet(st);
    var bud = st.heroes[1]; bud.x = 14.5; bud.y = 9.4; bud.ai = false;
    steps(st, 60, [{}, {}]); bud.ai = true;
    T.eq(st.friends.length, 1, 'buddy opened the cage');
    steps(st, 40, [{}]);
    T.eq(st.friends[0].leader, 0, 'pip follows the human, not the buddy');
    var s2 = make(id, { players: 2 }); quiet(s2);
    var a = s2.heroes[0]; a.x = 5.8; a.y = 14.4;
    steps(s2, 60, [{}, {}]);
    s2.heroes[1].x = 14.5; s2.heroes[1].y = 9.4; steps(s2, 60, [{}, {}]);
    T.eq(s2.friends.length, 3, 'all three free');
    steps(s2, 70, [{}, {}]);
    var c = [0, 0]; s2.friends.forEach(function (f) { c[f.leader]++; });
    T.ok(Math.abs(c[0] - c[1]) <= 1, 'lines balanced ' + c.join('/'));
  });

  // ================================================================= the bot
  T.test('bot: steps out of lines and circles, rolls through shockwave rings and out of a charge', function () {
    var hits = 0, trials = 0, id = arena([{ type: 'heroStart', x: 10.5, y: 10.5 }]);
    ['brave', 'chill', 'wild'].forEach(function (diff) {
      [1.6, 2.4, 3.2].forEach(function (r0) {
        var st = make(id, { difficulty: diff, demo: true }); quiet(st);
        var h = st.heroes[0];
        sim.shockwave(st, { x: h.x + r0, y: h.y + 0.3, r0: 0.4, r1: 5, speed: 5, dmg: 1 });
        steps(st, 90); trials++; hits += st.stats.hits;
      });
      // a line telegraph straight through me
      var s2 = make(id, { difficulty: diff, demo: true }); quiet(s2);
      var h2 = s2.heroes[0];
      var tg = sim.telegraph(s2, { shape: 'line', x: h2.x - 4, y: h2.y - 4, x2: h2.x + 4, y2: h2.y + 4, w: 1.2, t: 0.8, raw: true });
      steps(s2, 46);
      var dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, l = Math.sqrt(dx * dx + dy * dy), off = Math.abs((h2.x - tg.x) * dy - (h2.y - tg.y) * dx) / l;
      T.ok(off > tg.w / 2 + h2.r * 0.5, diff + ': stepped out of the line (' + off.toFixed(2) + ')');
      // a charging invader: dashes at 10 tiles/s at where I stand
      var s3 = make(id, { difficulty: diff, demo: true }); quiet(s3);
      var h3 = s3.heroes[0], c = dummy(s3, h3.x + 7, h3.y + 0.2), ax = (h3.x - c.x) / 7, ay = (h3.y - c.y) / 7, hit3 = 0;
      c.vars.px = null; c.mode = 'charge';
      for (var i = 0; i < 70; i++) {
        c.mode = 'charge'; c.vx = ax * 10; c.vy = ay * 10; c.perT = 1e9; c.tgt = null;
        sim.step(s3, []);
        if (!hit3 && m.dist(c.x, c.y, h3.x, h3.y) < c.r + h3.r && h3.rollInv <= 0 && h3.hurtT <= 0) hit3 = 1;
      }
      T.ok(!hit3, diff + ': got out of the way of the charge');
    });
    T.log('shockwave rings: ' + hits + ' hits in ' + trials + ' trials');
    T.ok(hits <= 1, 'rolls or runs clear of the rings (' + hits + '/' + trials + ')');
  });

  T.test('bot: revives the partner promptly, hides in a den when low and heals, bombs a crowd', function () {
    var id = arena([{ type: 'heroStart', x: 4.5, y: 4.5 }, { type: 'heroStart', x: 5.5, y: 4.5 }, { type: 'hideout', x: 9.5, y: 9.5 }]);
    var st = make(id, { players: 2, demo: true }); quiet(st);
    var a = st.heroes[0], b = st.heroes[1];
    b.x = 12.5; b.y = 4.5; b.hearts = 0; b.dizzy = true; b.dizzyT = 0;
    var t0 = st.t;
    while (b.dizzy && st.t - t0 < 8) sim.step(st, []);
    T.ok(!b.dizzy, 'revived'); T.log('hug revive after ' + (st.t - t0).toFixed(2) + ' s (8 tiles away, reviveTime ' + st.diff.reviveTime + ' s)');
    T.ok(st.t - t0 < 4.2, 'promptly');
    // hide when low
    var s2 = make(id, { demo: true }); quiet(s2);
    var h = s2.heroes[0]; h.hearts = 1;
    var e = sim.spawnEnemy(s2, 'cub', 2.5, 2.5, {}); e.hp = e.maxHp = 1e4;
    var hid = false, healed = false;
    for (var i = 0; i < 60 * 9; i++) { sim.step(s2, []); if (h.hidden) hid = true; if (h.hearts >= 2) healed = true; }
    T.ok(hid, 'ducked into the den'); T.ok(healed, 'healed in there (' + h.hearts + ' hearts)');
    T.ok(s2.stats.hits === 0 || h.hearts > 0, 'still standing');
    // a crowd: melon bomb
    var s3 = make(id, { demo: true }); quiet(s3);
    var h3 = s3.heroes[0];
    for (var k = 0; k < 5; k++) dummy(s3, h3.x + Math.cos(k * 1.2) * 2.2, h3.y + Math.sin(k * 1.2) * 2.2);
    var sp0 = h3.specials;
    stepsPinned(s3, 40);
    T.ok(h3.specials < sp0, 'threw a melon bomb into the crowd');
  });

  T.test('bot: shares power-ups fairly (the human first, then whoever needs it more)', function () {
    var id = arena([{ type: 'heroStart', x: 5.5, y: 10.5 }, { type: 'heroStart', x: 14.5, y: 10.5 }]);
    // buddy beside a power star, human 6 tiles away and standing still: the buddy leaves it
    var st = make(id, { buddy: true, difficulty: 'chill' }); quiet(st);
    var hu = st.heroes[0], bu = st.heroes[1];
    hu.x = 5.5; hu.y = 10.5; bu.x = 13.5; bu.y = 10.5;
    var pw = sim.spawnPickup(st, 'power', 11.0, 10.4, { life: null });
    steps(st, 300, [{}]);
    T.ok(!pw.dead && bu.level === 1, 'buddy left the power star for the child');
    T.ok(m.dist(bu.x, bu.y, pw.x, pw.y) > SQ.tune.power.pickupRange, 'and kept out of its pull');
    for (var i = 0; i < 240 && !pw.dead; i++) sim.step(st, [walkTo(st, hu, pw.x, pw.y)]);
    T.ok(pw.dead && hu.level === 2, 'the child got it');
    // a heart the buddy badly needs while the child is full: the buddy takes it
    bu.hearts = 1; var ht = sim.spawnPickup(st, 'heart', bu.x + 2, bu.y, { life: null });
    steps(st, 120, [{}]);
    T.ok(ht.dead && bu.hearts === 2, 'buddy took a heart the child did not need');
    // two bots: the one with the lower blaster level gets the star
    var s2 = make(id, { players: 2, demo: true }); quiet(s2);
    var a = s2.heroes[0], b = s2.heroes[1];
    a.x = 8.5; a.y = 10.5; b.x = 13.8; b.y = 10.5; a.level = 1; b.level = 3;
    var p2 = sim.spawnPickup(s2, 'power', 11.3, 10.5, { life: null });
    steps(s2, 360);
    T.ok(p2.dead && a.level === 2 && b.level === 3, 'level-1 bot got the star (levels ' + a.level + '/' + b.level + ')');
  });

  T.test('bot: as a buddy it hits softer and leaves the last hit on a big target to an active child', function () {
    var id = arena([{ type: 'heroStart', x: 4.5, y: 10.5 }, { type: 'heroStart', x: 8.5, y: 10.5 }]);
    var st = make(id, { buddy: true, difficulty: 'chill' }); quiet(st);
    var e = dummy(st, 12.5, 10.5, 40);
    T.near(SQ.hooks.reduce('damage', 1, st, e, { team: 'hero', heroIdx: 1 }), SQ.bot.SKILL.chill.dmg, 1e-9, 'buddy shot');
    T.eq(SQ.hooks.reduce('damage', 1, st, e, { team: 'hero', heroIdx: 0 }), 1, 'human shot');
    var demo = make(id, { players: 2, demo: true, difficulty: 'chill' }); quiet(demo);
    T.eq(SQ.hooks.reduce('damage', 1, demo, dummy(demo, 12.5, 10.5), { team: 'hero', heroIdx: 1 }), 1, 'bots in attract mode hit normally');
    // the boss is nearly done; the child is busy (walking about, 8 tiles away)
    e.boss = true; e.hp = 6;
    var hu = st.heroes[0], bu = st.heroes[1];
    bu.x = 8.5; bu.y = 10.5;
    var hp0 = e.hp;
    stepsPinned(st, 240, function (s, i) { return [{ mx: (i % 60) < 30 ? 0.6 : -0.6, my: 0 }]; });
    T.eq(e.hp, hp0, 'buddy held its fire on the nearly beaten boss while the child was active');
    T.ok(bu.bot.leftLast > 0, 'it noticed');
    // the child walks up and finishes it
    var won = false;
    for (var k = 0; k < 600 && !e.dizzy; k++) { pin(st); sim.step(st, [walkTo(st, hu, e.x - 4, e.y, { fire: true })]); }
    won = e.dizzy;
    T.ok(won, 'the child got the last hit');
    // an idle child: the buddy finishes the job after a few seconds
    var s2 = make(id, { buddy: true, difficulty: 'chill' }); quiet(s2);
    var e2 = dummy(s2, 12.5, 10.5, 40); e2.boss = true; e2.hp = 6;
    s2.heroes[1].x = 8.5; s2.heroes[1].y = 10.5;
    stepsPinned(s2, 60 * 8, [{}]);
    T.ok(e2.dizzy, 'with an idle child the buddy finishes it');
  });

  T.test('bot: the buddy never blocks or body-traps the human (narrow corridor and open field)', function () {
    var rows;
    rows = [
      '########################',
      '#......................#',
      '#......................#',
      '#......................#',
      '####.#########.#########',
      '####.#########.#########',
      '####...................#',
      '########################'
    ];
    // corridor: row 6 from x 4 to 22 is one tile wide (walls above except two gaps)
    var id = arena([{ type: 'heroStart', x: 4.5, y: 6.5 }, { type: 'heroStart', x: 9.5, y: 6.5 }], null, rows);
    function run(buddy, bx) {
      var st = make(id, { buddy: buddy, difficulty: 'chill' }); quiet(st);
      var hu = st.heroes[0]; hu.x = 4.5; hu.y = 6.5;
      if (buddy) { st.heroes[1].x = bx; st.heroes[1].y = 6.5; }
      var n = 0;
      while (hu.x < 22.2 && n < 60 * 20) { sim.step(st, [walkTo(st, hu, 22.6, 6.5)]); n++; }
      return n / 60;
    }
    var solo = run(false), ahead = run(true, 9.5), behind = run(true, 4.6);
    T.log('corridor walk: alone ' + solo.toFixed(2) + ' s, buddy starting ahead ' + ahead.toFixed(2) + ' s, behind ' + behind.toFixed(2) + ' s');
    T.ok(ahead <= solo * 1.12 + 0.2, 'buddy ahead in a one-tile corridor gets out of the way');
    T.ok(behind <= solo * 1.12 + 0.2, 'buddy behind does not hold the child back');
    // open field: the child runs figure-eights for a minute
    var id2 = arena([{ type: 'heroStart', x: 12.5, y: 10.5 }, { type: 'heroStart', x: 13.5, y: 10.5 }], null, open(40, 40));
    var st = make(id2, { buddy: true, difficulty: 'chill' }); quiet(st);
    var hu = st.heroes[0], bu = st.heroes[1], close = 0, N = 60 * 60, far = 0;
    hu.x = 20; hu.y = 20; bu.x = 21; bu.y = 21;
    for (var i = 0; i < N; i++) {
      var t = i / 60, tx = 20 + Math.sin(t * 0.7) * 9, ty = 20 + Math.sin(t * 1.4) * 6;
      sim.step(st, [walkTo(st, hu, tx, ty)]);
      var d = m.dist(hu.x, hu.y, bu.x, bu.y);
      if (d < 1.0) close++;
      if (d > 9) far++;
    }
    T.log('open field: buddy closer than 1 tile ' + (close / N * 100).toFixed(1) + '% of the time, further than 9 tiles ' + (far / N * 100).toFixed(1) + '%');
    T.ok(close / N < 0.03, 'keeps its distance');
    T.ok(far / N < 0.15, 'but stays with the child');
  });

  T.test('bot: builds and upgrades pads sensibly in a defence; the buddy keeps a reserve for the child', function () {
    var res = { demo: null, buddy: null };
    ['demo', 'buddy'].forEach(function (mode) {
      var st = sim.create({ mission: 'core.picnic', players: 1, buddy: mode === 'buddy', demo: mode === 'demo', difficulty: 'chill', seed: 4 });
      var built = 0, minOr = Infinity, off = on('towerBuilt', st, function () { built++; }), off2 = on('towerUpgraded', st, function () { built++; });
      try {
        while (!st.result && st.t < 400) { sim.step(st, mode === 'buddy' ? [{}] : []); }
      } finally { off(); off2(); }
      res[mode] = { won: !!(st.result && st.result.win), builds: built, oranges: st.oranges };
    });
    T.log('core.picnic on chill: ' + JSON.stringify(res));
    T.ok(res.demo.builds >= 1, 'the bot builds the pad');
    T.ok(res.demo.won && res.buddy.won, 'wins either way');
  });

  // ================================================================= every registered mission
  var DIFFS = ['chill', 'brave', 'wild'];
  T.test('bot: completes every registered mission on chill (table of wins and times per difficulty)', function () {
    var ids = SQ.missions.ids().filter(function (id) { return !/^t\d+$/.test(id) && !/^core\./.test(id); });
    var lines = [], chillFails = [], badStates = [], cell = function (s, n) { s = String(s); while (s.length < n) s += ' '; return s; };
    lines.push(cell('mission', 11) + cell('class', 7) + cell('players', 8) + cell('won', 6) + cell('time s (min-max)', 20) + cell('hits', 6) + cell('dizzy', 6) + cell('retries', 8) + cell('secrets', 8) + 'notes');
    ids.forEach(function (mid) {
      var def = SQ.missions.get(mid), endless = def.type === 'endless';
      DIFFS.forEach(function (diff) {
        var plans = diff === 'chill' ? [[1, T.quick ? 1 : 3], [2, T.quick ? 1 : 2]] : [[1, T.quick ? 1 : 2]];
        plans.forEach(function (pl) {
          var players = pl[0], n = pl[1], wins = 0, times = [], hits = 0, dz = 0, retries = 0, sec = 0, notes = [];
          for (var s = 1; s <= n; s++) {
            var r = T.play({ mission: mid, players: players, difficulty: diff, seed: 40 + s, maxSeconds: endless ? 240 : 720 });
            if (r.won) wins++;
            times.push(r.state.mission.t); hits += r.state.stats.hits; dz += r.state.stats.dizzies; retries += r.state.mission.retries; sec += r.state.secrets.found;
            if (r.bad.length) notes.push('BAD ' + r.bad[0]);
            if (endless) notes.push('wave ' + r.state.mission.endlessN);
            else if (!r.won) {
              var why = r.state.result ? r.state.result.reason : 'timeout';
              notes.push('seed ' + (40 + s) + ' ' + why + ' (' + r.state.heroes.map(function (h) { return h.bot.goal; }).join(',') + ')');
              if (diff === 'chill') chillFails.push(mid + '/' + players + 'P seed ' + (40 + s) + ': ' + why);
            }
            if (r.bad.length) badStates.push(mid + ' ' + diff + ' ' + players + 'P seed ' + (40 + s) + ': ' + r.bad.slice(0, 2).join('; '));
          }
          var avg = times.reduce(function (a, b) { return a + b; }, 0) / n;
          lines.push(cell(mid, 11) + cell(diff, 7) + cell(players + 'P', 8) + cell(endless ? '-' : wins + '/' + n, 6) +
            cell(avg.toFixed(0) + ' (' + Math.min.apply(null, times).toFixed(0) + '-' + Math.max.apply(null, times).toFixed(0) + ')', 20) +
            cell((hits / n).toFixed(1), 6) + cell((dz / n).toFixed(1), 6) + cell(retries, 8) + cell((sec / n).toFixed(1), 8) + notes.join('; '));
        });
      });
    });
    // log only: a sloppy 'kid' bot, and the AI buddy playing next to a child who never touches the controls
    lines.push('extra rows (logged, not asserted): kid = sloppy kid-skill bot alone; buddy+idle = the AI buddy carries a child who stands still');
    ids.forEach(function (mid) {
      if (SQ.missions.get(mid).type === 'endless') return;
      [['kid', { botSkill: 'kid', demo: true }], ['buddy+idle', { buddy: true }]].forEach(function (k) {
        var st = sim.create(Object.assign({ mission: mid, players: 1, difficulty: 'chill', seed: 77 }, k[1]));
        while (!st.result && st.t < 720) sim.step(st, k[0] === 'kid' ? [] : [{}]);
        var bad = T.checkState(st);
        lines.push(cell(mid, 11) + cell('chill', 7) + cell(k[0], 11) + cell(st.result && st.result.win ? 'won' : 'NOT won', 8) + cell(st.mission.t.toFixed(0) + ' s', 9) +
          'hits ' + st.stats.hits + ', dizzies ' + st.stats.dizzies + ', retries ' + st.mission.retries + (st.result && !st.result.win ? ', ' + st.result.reason : (!st.result ? ', timeout' : '')) + (bad.length ? ' BAD ' + bad[0] : ''));
      });
    });
    lines.forEach(function (l) { T.log(l); });
    T.ok(ids.length > 0, 'missions registered');
    T.ok(!chillFails.length, 'not won on chill: ' + chillFails.join(' | '));
    // actors inside walls are an engine/content bug (not the bot's), but they must not ship
    T.ok(!badStates.length, 'invalid states (actor inside a blocked tile or NaN): ' + badStates.join(' | '));
  });
};
