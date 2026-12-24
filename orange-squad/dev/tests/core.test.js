/* Core simulation tests (owned by the simulation core). Run: node orange-squad/dev/test.js [--quick] */
(function () {
  var t = SQ.dev, sim = SQ.sim, MAP = SQ.map, MASK = SQ.MASK, m = SQ.m;

  // ---------------------------------------------------------------- fixtures
  var ARENA = [
    '....................',
    '....................',
    '.......#............',
    '.......#.....www....',
    '.......#.....www....',
    '.......#.....www....',
    '....................',
    '..........~~~.......',
    '....................',
    '....................',
    '....................',
    '....................'
  ];
  function arena(objects, extra) { return t.map(ARENA, objects || [], extra); }
  function fresh(id, o) { return sim.create(Object.assign({ mission: id, players: 1, difficulty: 'brave', seed: 3 }, o || {})); }
  function clearSpawns(st) { st.spawnQueue.length = 0; st.raids.length = 0; st.mission.nextRaidT = Infinity; st.mission.objectives = []; }
  function stepN(st, n, inp) { for (var i = 0; i < n; i++) sim.step(st, typeof inp === 'function' ? inp(st, i) : (inp || [])); }
  function place(st, type, x, y) { var e = sim.spawnEnemy(st, type || 'cub', x, y, {}); e.perT = 99; e.atkCd = 99; return e; }
  function freeze(e) { e.speed = 0; e.perT = 1e9; e.atkCd = 1e9; e.tgt = null; }

  // ---------------------------------------------------------------- missions played by bots
  var SEEDS = t.quick ? 4 : 20;
  var tuning = {};
  ['core.picnic', 'core.grove'].forEach(function (mid) {
    [1, 2].forEach(function (players) {
      ['chill', 'brave', 'wild'].forEach(function (diff) {
        t.test('bots complete ' + mid + ' with ' + players + ' hero' + (players > 1 ? 'es' : '') + ' on ' + diff + ' (' + SEEDS + ' seeds)', function () {
          var times = [], hits = [], fails = [], ms = 0, retries = 0, maxEn = 0;
          for (var s = 1; s <= SEEDS; s++) {
            var r = t.play({ mission: mid, players: players, difficulty: diff, seed: s, maxSeconds: 600 });
            ms += r.ms;
            t.ok(!r.bad.length, mid + ' seed ' + s + ': ' + r.bad.slice(0, 3).join('; '));
            if (!r.won) fails.push(s + ':' + (r.state.result ? r.state.result.reason : 'timeout'));
            times.push(r.state.mission.t); hits.push(r.state.stats.hits); retries += r.state.mission.retries; maxEn = Math.max(maxEn, r.maxEnemies);
            var bs = r.state.stats.bySplat;
            for (var k in bs) {
              var tk = tuning[k] || (tuning[k] = { n: 0, hits: 0, underFire: 0 });
              tk.n += bs[k].n; tk.hits += bs[k].hits; tk.underFire += bs[k].underFire;
            }
          }
          var avg = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
          t.log('mission time avg ' + avg(times).toFixed(1) + ' s (min ' + Math.min.apply(null, times).toFixed(1) + ', max ' + Math.max.apply(null, times).toFixed(1) +
            ')  hero hits avg ' + avg(hits).toFixed(1) + ' (max ' + Math.max.apply(null, hits) + ')  retries ' + retries + '  peak invaders ' + maxEn + '  sim ' + (ms / SEEDS).toFixed(0) + ' ms/run');
          // chill: a 7-year-old (and this bot) always wins. brave/wild: the engine must END the game cleanly (win or a
          // real fail result, never a timeout); how often it is won depends on the lanes' balance, so it is only logged.
          if (diff === 'chill') t.ok(!fails.length, 'not completed on chill: seeds ' + fails.join(', '));
          else { t.ok(!fails.some(function (f) { return /timeout/.test(f); }), 'game never ended: ' + fails.join(', ')); if (fails.length) t.log('not won: ' + fails.join(', ')); }
        });
      });
    });
  });
  t.test('a sloppy kid-skill bot still wins every stub mission on chill', function () {
    ['core.picnic', 'core.grove'].forEach(function (mid) {
      var hits = 0, dz = 0, time = 0, n = t.quick ? 3 : 8;
      for (var s = 1; s <= n; s++) {
        var st = sim.create({ mission: mid, players: 1, difficulty: 'chill', seed: 100 + s, demo: true, botSkill: 'kid' });
        while (!st.result && st.t < 600) sim.step(st, []);
        t.ok(st.result && st.result.win, mid + ' seed ' + s + ' not won by the kid bot');
        hits += st.stats.hits; dz += st.stats.dizzies; time += st.mission.t;
      }
      t.log(mid + ' (kid bot, chill): ' + (time / n).toFixed(0) + ' s, ' + (hits / n).toFixed(1) + ' hits and ' + (dz / n).toFixed(1) + ' dizzies per game');
    });
  });
  t.test('time to splat each invader type (from the bot runs above)', function () {
    for (var k in tuning) t.log(k + ': ' + tuning[k].n + ' splats, ' + (tuning[k].hits / tuning[k].n).toFixed(2) + ' hits each, ' + (tuning[k].underFire / tuning[k].n).toFixed(2) + ' s from first hit to splat');
    t.ok(Object.keys(tuning).length > 0, 'no splats recorded');
  });

  // ---------------------------------------------------------------- determinism
  t.test('determinism: same seed and inputs -> identical hash; other seed differs', function () {
    function run(seed) {
      var st = sim.create({ mission: 'core.picnic', players: 2, difficulty: 'brave', seed: seed, demo: true });
      stepN(st, 2400, function (s, i) { return [null, { mx: Math.sin(i / 50), my: Math.cos(i / 70), fire: (i % 90) < 60, roll: i % 200 === 0 }]; });
      st.heroes[1].ai = false;
      return sim.hash(st);
    }
    var a = run(11), b = run(11), c = run(12);
    t.eq(a, b, 'same seed');
    t.ok(a !== c, 'different seed should differ');
    // snapshot/restore round trip reproduces the future
    var s1 = sim.create({ mission: 'core.grove', players: 2, difficulty: 'wild', seed: 5, demo: true });
    stepN(s1, 600);
    var snap = sim.snapshot(s1);
    stepN(s1, 900); var h1 = sim.hash(s1);
    var s2 = sim.create({ mission: 'core.grove', players: 2, difficulty: 'wild', seed: 5, demo: true });
    sim.restore(s2, snap); s2.t = snap.t; stepN(s2, 900);
    t.eq(sim.hash(s2), h1, 'restored snapshot replays identically');
  });

  // ---------------------------------------------------------------- collision
  t.test('collision: no actor ever enters a blocked tile, at any game speed', function () {
    var rows = [
      '##############',
      '#....#.......#',
      '#....#..ww...#',
      '#.o.....ww...#',
      '#....P.......#',
      '###..#####.###',
      '#............#',
      '#...cccc.....#',
      '#............#',
      '##############'
    ];
    var id = t.map(rows, [{ type: 'hideout', x: 11.5, y: 7.5 }]);
    var st = fresh(id);
    var e = { x: 2.5, y: 1.5, r: 0.3 }, rng = SQ.rng(9), worst = 0;
    var speeds = [2, 5, 10.5, 14, 25, 40];
    for (var it = 0; it < 20000; it++) {
      var sp = speeds[it % speeds.length], a = rng.angle(), r = [0.2, 0.28, 0.36, 0.5][it % 4];
      e.r = r;
      var mask = it % 2 ? MASK.HERO : MASK.ENEMY;
      MAP.move(st.map, e, Math.cos(a) * sp * SQ.DT, Math.sin(a) * sp * SQ.DT, mask);
      var i = Math.floor(e.x), j = Math.floor(e.y);
      t.ok(!MAP.blocked(st.map, i, j, mask), 'centre inside blocked tile ' + i + ',' + j + ' at speed ' + sp);
      // overlap with blocked tiles stays tiny
      for (var jj = j - 1; jj <= j + 1; jj++) for (var ii = i - 1; ii <= i + 1; ii++) {
        if (!MAP.blocked(st.map, ii, jj, mask)) continue;
        var px = m.clamp(e.x, ii, ii + 1), py = m.clamp(e.y, jj, jj + 1), d = m.dist(e.x, e.y, px, py);
        worst = Math.max(worst, e.r - d);
      }
      if (it % 500 === 0) { var p = MAP.nearestWalkable(st.map, rng.range(1, 13), rng.range(1, 9), MASK.WALK, 6); e.x = p.x; e.y = p.y; }
    }
    t.ok(worst < 0.02, 'max overlap with a wall ' + worst.toFixed(4));
    // knockback burst + roll at huge speed against walls
    st.heroes[0].x = 6.5; st.heroes[0].y = 3.5;
    for (var k = 0; k < 120; k++) { st.heroes[0].vx = 60 * Math.cos(k); st.heroes[0].vy = 60 * Math.sin(k); MAP.move(st.map, st.heroes[0], st.heroes[0].vx * SQ.DT, st.heroes[0].vy * SQ.DT, MASK.HERO);
      t.ok(MAP.walkable(st.map, st.heroes[0].x, st.heroes[0].y, MASK.HERO), 'hero in wall after burst'); }
  });

  // ---------------------------------------------------------------- flow fields
  t.test('flow fields reach every connected walkable tile and update when a crate breaks', function () {
    var rows = [
      '##########',
      '#...#....#',
      '#...#....#',
      '#...c....#',
      '#...#....#',
      '##########'
    ];
    var id = t.map(rows);
    var st = fresh(id);
    var map = st.map;
    var f = MAP.fieldTo(map, 1.5, 1.5, MASK.ENEMY);
    t.ok(MAP.fieldDist(map, f, 6.5, 2.5) === Infinity, 'right room unreachable behind the crate');
    t.ok(MAP.fieldDist(map, f, 3.5, 4.5) < Infinity, 'left room reachable');
    var crate = st.structures.filter(function (s) { return s.type === 'crate'; })[0];
    t.ok(crate, 'crate exists');
    sim.damage(st, crate, 99, { team: 'hero' });
    t.ok(crate.dead, 'crate broken');
    f = MAP.fieldTo(map, 1.5, 1.5, MASK.ENEMY);
    t.ok(MAP.fieldDist(map, f, 6.5, 2.5) < Infinity, 'right room reachable after the crate broke');
    // every walkable tile reached on a real map, and following the field arrives
    var st2 = sim.create({ mission: 'core.picnic', players: 1, seed: 1 });
    var pal = sim.palace(st2), pf = sim.field(st2, 'palace'), unreached = 0, total = 0;
    // connectivity by plain BFS from the palace ring
    var M2 = st2.map, seen = new Uint8Array(M2.w * M2.h), q = [];
    for (var s = 0; s < pf.src.length; s++) { seen[pf.src[s]] = 1; q.push(pf.src[s]); }
    while (q.length) {
      var c = q.shift(), ci = c % M2.w, cj = (c - ci) / M2.w;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var ni = ci + d[0], nj = cj + d[1];
        if (MAP.passableTile(M2, ni, nj, MASK.ENEMY) && !seen[nj * M2.w + ni]) { seen[nj * M2.w + ni] = 1; q.push(nj * M2.w + ni); }
      });
    }
    for (var tI = 0; tI < seen.length; tI++) if (seen[tI]) { total++; if (pf.dist[tI] >= MAP.INF) unreached++; }
    t.eq(unreached, 0, 'tiles connected to the palace but missing from its field');
    t.ok(total > 800, 'meadow is mostly walkable (' + total + ')');
    var walker = { x: 1.5, y: 30.5, r: 0.36 }, out = { x: 0, y: 0 };
    for (var k = 0; k < 3000 && m.dist(walker.x, walker.y, pal.x, pal.y) > pal.r + 1.2; k++) {
      MAP.flow(M2, pf, walker.x, walker.y, out);
      MAP.move(M2, walker, out.x * 3 * SQ.DT, out.y * 3 * SQ.DT, MASK.ENEMY);
    }
    t.ok(m.dist(walker.x, walker.y, pal.x, pal.y) <= pal.r + 1.2, 'walker following the palace field arrived');
  });

  // ---------------------------------------------------------------- line of sight
  t.test('line of sight: cliffs and rock block shots, deep water does not', function () {
    var rows = [
      '............',
      '....^.......',
      '....^..ww...',
      '....^..ww...',
      '............'
    ];
    var id = t.map(rows, [{ type: 'prop', sprite: 'prop.boulder', x: 10.5, y: 0.5, r: 0.45, solid: true, shots: true }]);
    var st = fresh(id), map = st.map;
    t.ok(!MAP.los(map, 2.5, 2.5, 6.5, 2.5, MASK.HSHOT), 'cliff blocks');
    t.ok(MAP.los(map, 5.5, 2.5, 10.5, 2.5, MASK.HSHOT), 'deep water lets shots over');
    t.ok(!MAP.walkable(map, 7.5, 2.5, MASK.HERO), 'deep water blocks walkers');
    t.ok(!MAP.los(map, 9.5, 0.5, 11.5, 0.5, MASK.HSHOT), 'boulder blocks');
    t.ok(MAP.los(map, 9.5, 0.5, 10.5, 0.5, MASK.HSHOT), 'target\'s own circle never blocks');
    // an orange fired across the water reaches an enemy; one fired at the cliff splats
    st = fresh(id); clearSpawns(st);
    var h = st.heroes[0]; h.x = 5.5; h.y = 2.5;
    var e = place(st, 'cub', 10.5, 2.5); freeze(e);
    var hp = e.hp;
    stepN(st, 60, [{ fire: true }]);
    t.ok(e.hp < hp || e.dizzy, 'shot over deep water hit');
    var st3 = fresh(id); clearSpawns(st3);
    st3.heroes[0].x = 2.5; st3.heroes[0].y = 2.5;
    var e3 = place(st3, 'cub', 6.5, 2.5); freeze(e3);
    t.ok(!sim.findTarget(st3, st3.heroes[0], 7, 0), 'smart aim ignores targets behind cliffs');
    sim.fire(st3, st3.heroes[0], 'orange', 0, null, 'hero');
    var hit = false; SQ.events.on('projHit', function f(p) { if (p.on === 'wall') hit = true; });
    stepN(st3, 40);
    t.ok(hit && e3.hp === e3.maxHp, 'orange splatted on the cliff');
  });

  // ---------------------------------------------------------------- smart aim
  t.test('smart aim picks the nearest visible target and sticks to it', function () {
    var id = arena();
    var st = fresh(id); clearSpawns(st);
    var h = st.heroes[0]; h.x = 3.5; h.y = 8.5;
    var a = place(st, 'cub', 7.5, 8.5), b = place(st, 'cub', 3.5, 13.0 - 1.5);
    freeze(a); freeze(b);
    b.y = 8.5 + 4.6;  // b farther (4.6 vs 4)
    b.y = 11.9; b.x = 3.5; // keep on map: distance 3.4 -> b is nearer
    var tg = sim.findTarget(st, h, 7, 0);
    t.eq(tg && tg.id, b.id, 'nearest chosen');
    // stickiness: a gets a little closer than b, still b
    a.x = 3.5 + 3.2; // a at 3.2, b at 3.4
    t.eq(sim.findTarget(st, h, 7, b.id).id, b.id, 'sticks to current target');
    a.x = 3.5 + 1.5;
    t.eq(sim.findTarget(st, h, 7, b.id).id, a.id, 'switches when another is clearly nearer');
    // blocked one is skipped
    var st2 = fresh(id); clearSpawns(st2);
    var h2 = st2.heroes[0]; h2.x = 5.5; h2.y = 3.5;
    var c = place(st2, 'cub', 9.5, 3.5), d = place(st2, 'cub', 5.5, 9.0); freeze(c); freeze(d);
    t.eq(sim.findTarget(st2, h2, 7, 0).id, d.id, 'target behind the rock wall skipped');
    // the shot actually goes at the target
    st.heroes[0].aimTarget = 0;
    stepN(st, 1, [{ fire: true }]);
    t.ok(st.heroes[0].aimTarget === a.id, 'aimTarget set while firing');
    var ang = Math.atan2(a.y - h.y, a.x - h.x);
    t.near(Math.abs(m.angDiff(st.heroes[0].aim, ang)), 0, 0.05, 'aim points at target');
    // manual aim overrides
    stepN(st, 1, [{ fire: true, aimX: h.x, aimY: h.y - 5 }]);
    t.ok(st.heroes[0].aimManual, 'manual aim');
    t.near(m.angDiff(st.heroes[0].aim, -Math.PI / 2), 0, 1e-6, 'manual aim angle');
  });

  // ---------------------------------------------------------------- projectiles
  t.test('projectiles: straight, lobbed, bouncing, splash', function () {
    var id = arena();
    // straight
    var st = fresh(id); clearSpawns(st);
    var e = place(st, 'cub', 9.5, 9.5); freeze(e); e.hp = e.maxHp = 10;
    sim.spawnProjectile(st, { team: 'hero', x: 3.5, y: 9.5, angle: 0, speed: 10, range: 10, dmg: 2 });
    stepN(st, 50);
    t.eq(e.hp, 8, 'straight orange hit for 2');
    // friendly fire never: enemy-team shot passes through enemies, hero-team shot never hurts heroes
    var h = st.heroes[0]; h.x = 3.5; h.y = 11.5; h.hurtT = 0;
    sim.spawnProjectile(st, { team: 'hero', x: 1.5, y: 11.5, angle: 0, speed: 10, range: 6, dmg: 2 });
    var hearts = h.hearts; stepN(st, 40); t.eq(h.hearts, hearts, 'hero shot does not hurt heroes');
    // lobbed: lands at target after flight and splashes everyone in radius
    var st2 = fresh(id); clearSpawns(st2);
    var e1 = place(st2, 'cub', 12.5, 9.5), e2 = place(st2, 'cub', 13.3, 9.9), e3 = place(st2, 'cub', 16.5, 9.5);
    [e1, e2, e3].forEach(function (x) { freeze(x); x.hp = x.maxHp = 10; });
    var p = sim.spawnProjectile(st2, { team: 'hero', mode: 'lob', x: 2.5, y: 9.5, z: 0.5, tx: 12.8, ty: 9.6, flight: 0.8, dmg: 3, splash: 1.3, splashDmg: 3 });
    t.ok(p.vz > 0, 'lob goes up');
    var maxZ = 0, landed = null;
    SQ.events.once('projLand', function (ev) { landed = ev; });
    for (var k = 0; k < 70 && !landed; k++) { sim.step(st2, []); maxZ = Math.max(maxZ, p.z); }
    t.ok(landed, 'landed');
    t.near(landed.x, 12.8, 0.05, 'landed at target x'); t.near(landed.y, 9.6, 0.05, 'landed at target y');
    t.near(st2.t, 0.8, 0.05, 'flight time');
    t.ok(maxZ > 1, 'arc height ' + maxZ.toFixed(2));
    t.eq(e1.hp, 7, 'splash hit e1'); t.eq(e2.hp, 7, 'splash hit e2'); t.eq(e3.hp, 10, 'outside radius untouched');
    // lob flies over the rock wall
    var st3 = fresh(id); clearSpawns(st3);
    var e4 = place(st3, 'cub', 9.5, 3.5); freeze(e4); e4.hp = e4.maxHp = 10;
    sim.spawnProjectile(st3, { team: 'hero', mode: 'lob', x: 5.5, y: 3.5, z: 0.5, tx: 9.5, ty: 3.5, flight: 0.7, dmg: 2, splash: 0.8, splashDmg: 2 });
    stepN(st3, 60); t.eq(e4.hp, 8, 'lob over the wall hit');
    // bouncing: reflects off a wall and goes on to a second invader
    var st4 = fresh(id); clearSpawns(st4);
    var b = sim.spawnProjectile(st4, { team: 'hero', mode: 'bounce', x: 4.5, y: 3.5, angle: 0, speed: 10, range: 12, dmg: 1, bounces: 2 });
    var vx0 = b.vx, bounced = false;
    for (k = 0; k < 20; k++) { sim.step(st4, []); if (b.vx * vx0 < 0) bounced = true; }
    t.ok(bounced, 'lemon bounced off the rock wall');
    var st5 = fresh(id); clearSpawns(st5);
    var f1 = place(st5, 'cub', 6.5, 9.5), f2 = place(st5, 'cub', 8.5, 11.5); freeze(f1); freeze(f2); f1.hp = f2.hp = 10;
    sim.spawnProjectile(st5, { team: 'hero', mode: 'bounce', x: 2.5, y: 9.5, angle: 0, speed: 10, range: 12, dmg: 1, bounces: 2 });
    stepN(st5, 90);
    t.eq(f1.hp, 9, 'bouncer hit first'); t.eq(f2.hp, 9, 'bouncer bounced to the second');
    // melon bomb special: splash + shake
    var st6 = fresh(id); clearSpawns(st6);
    var g1 = place(st6, 'cub', 7.5, 9.5), g2 = place(st6, 'cub', 8.5, 10.5); freeze(g1); freeze(g2);
    var hh = st6.heroes[0]; hh.x = 3.5; hh.y = 9.5; hh.aim = 0;
    var shook = false; SQ.events.once('shake', function () { shook = true; });
    var sp0 = hh.specials;
    stepN(st6, 2, function (s, i) { return [{ special: i === 0, aimX: 8, aimY: 10 }]; });
    t.eq(hh.specials, sp0 - 1, 'special used');
    stepN(st6, 80);
    t.ok(g1.dizzy && g2.dizzy, 'melon bomb splatted both'); t.ok(shook, 'screen shake event');
  });

  // ---------------------------------------------------------------- hurt / invulnerability / dizzy / revive
  t.test('hurt, invulnerability, dizzy and revive', function () {
    var id = arena();
    var st = sim.create({ mission: id, players: 2, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    var a = st.heroes[0], b = st.heroes[1];
    a.x = 4.5; a.y = 9.5; b.x = 12.5; b.y = 9.5;
    var src = { team: 'enemy', x: 3.5, y: 9.5 };
    var h0 = a.hearts;
    t.ok(sim.damage(st, a, 1, src), 'first hit lands');
    t.eq(a.hearts, h0 - 1, 'one heart');
    t.ok(!sim.damage(st, a, 1, src), 'invulnerable right after');
    t.ok(a.vx > 0, 'knocked back away from the source');
    stepN(st, 90);
    t.ok(a.hurtT === 0, 'invulnerability wears off');
    // roll gives invulnerability
    stepN(st, 1, [{ roll: true, mx: 1 }]);
    t.ok(a.rollT > 0 && !sim.damage(st, a, 1, src), 'rolling hero is not hurt');
    stepN(st, 60, [{ roll: false }]);
    // shield soaks
    a.status.shield = 3; var hs = a.hearts;
    t.ok(!sim.damage(st, a, 1, src) && a.hearts === hs, 'shield soaks a hit'); a.status.shield = 0; a.hurtT = 0;
    // down to dizzy (and the blaster level drops)
    a.level = 3;
    while (a.hearts > 0) { a.hurtT = 0; sim.damage(st, a, 1, src); }
    t.ok(a.dizzy, 'dizzy at zero hearts'); t.eq(a.level, 2, 'dizzy costs a blaster level');
    stepN(st, 60);
    t.ok(a.dizzy, 'stays dizzy while partner is away (brave)');
    b.x = a.x + 0.9; b.y = a.y;
    var revived = null; SQ.events.once('heroRevive', function (ev) { revived = ev; });
    stepN(st, Math.ceil(st.diff.reviveTime * 60) + 3);
    t.ok(!a.dizzy && revived && revived.hug, 'partner hug revives');
    t.ok(a.hearts >= 2, 'revived with hearts');
    // alone: gets up by himself
    var st2 = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st2);
    var s = st2.heroes[0]; while (s.hearts > 0) { s.hurtT = 0; sim.damage(st2, s, 1, src); }
    t.ok(s.dizzy, 'solo dizzy');
    stepN(st2, Math.ceil(st2.diff.soloRevive * 60) + 2);
    t.ok(!s.dizzy, 'solo hero gets up after ' + st2.diff.soloRevive + ' s');
    // chill: co-op heroes also get up by themselves
    var st3 = sim.create({ mission: id, players: 2, difficulty: 'chill', seed: 1 }); clearSpawns(st3);
    var c = st3.heroes[0]; st3.heroes[1].x = 15.5; while (c.hearts > 0) { c.hurtT = 0; sim.damage(st3, c, 1, src); }
    stepN(st3, Math.ceil(st3.diff.selfRevive * 60) + 2);
    t.ok(!c.dizzy, 'chill self revive in co-op');
    // pounce actually hurts (with a visible wind-up first)
    var st4 = fresh(id); clearSpawns(st4);
    var hh = st4.heroes[0]; hh.x = 5.5; hh.y = 9.5;
    var e = sim.spawnEnemy(st4, 'cub', 7.5, 9.5, {}); e.atkCd = 0;
    var warn = false; SQ.events.once('pounceWarn', function () { warn = true; });
    var hb = hh.hearts;
    stepN(st4, 120);
    t.ok(warn, 'wind-up telegraphed'); t.ok(hh.hearts < hb, 'pounce hurt the hero');
  });

  // ---------------------------------------------------------------- snack thief
  t.test('a snack thief that is hit drops its snack, and heroes bring it home', function () {
    var st = sim.create({ mission: 'core.picnic', players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    st.mission.phase = 'play'; st.mission.waveState = 'done'; st.mission.waves = 0;
    var pal = sim.palace(st);
    var e = sim.spawnEnemy(st, 'cub', pal.x + pal.r + 0.6, pal.y, {});
    e.tgt = { k: 'palace' };
    var stolen = false; SQ.events.once('snackStolen', function () { stolen = true; });
    st.heroes[0].x = pal.x - 6; st.heroes[0].y = pal.y + 6;
    for (var i = 0; i < 30 && !stolen; i++) { e.perT = 1; SQ.ai.steal(st, e); sim.step(st, []); }
    t.ok(stolen && e.carry === 1, 'thief grabbed a snack');
    t.eq(st.snacks.stock, 9); t.eq(st.snacks.carried, 1);
    sim.damage(st, e, 0.5, { team: 'hero', x: e.x - 1, y: e.y });
    t.eq(e.carry, 0, 'dropped on hit'); t.eq(st.snacks.carried, 0); t.eq(st.snacks.dropped, 1);
    var sn = st.pickups.filter(function (p) { return p.type === 'snack'; })[0];
    t.ok(sn, 'snack pickup on the ground');
    freeze(e); e.x = pal.x + 6; e.y = pal.y - 6;
    stepN(st, 60);
    st.heroes[0].x = sn.x; st.heroes[0].y = sn.y + 0.1;
    stepN(st, 10);
    t.eq(st.snacks.stock, 10, 'snack returned'); t.eq(st.snacks.dropped, 0);
  });

  // ---------------------------------------------------------------- build pad
  t.test('a build pad spends oranges, builds a tower, upgrades once', function () {
    var id = arena([{ type: 'pad', x: 4.5, y: 9.5, tower: 'snacker', cost: 5, upCost: 7 }]);
    var st = fresh(id); clearSpawns(st);
    var pad = st.structures.filter(function (s) { return s.type === 'pad'; })[0];
    var h = st.heroes[0]; h.x = 1.5; h.y = 1.5; st.oranges = 4;
    h.x = pad.x; h.y = pad.y;
    var need = false; SQ.events.once('padNeedOranges', function () { need = true; });
    stepN(st, 90);
    t.ok(need && !pad.built, 'not enough oranges: nothing built, hint event');
    st.oranges = 13; h.x = 1.5; h.y = 1.5; stepN(st, 2); h.x = pad.x; h.y = pad.y;
    stepN(st, 50); t.ok(!pad.built, 'needs a full second');
    stepN(st, 15);
    t.ok(pad.built, 'built'); t.eq(st.oranges, 8, 'spent 5');
    var tower = sim.find(st, pad.built);
    t.ok(tower && tower.type === 'tower' && tower.tower === 'snacker' && tower.level === 1, 'tower structure');
    stepN(st, 120); t.eq(tower.level, 1, 'no upgrade without stepping off');
    h.x = 1.5; h.y = 1.5; stepN(st, 2); h.x = pad.x + 0.8; h.y = pad.y;
    stepN(st, 70);
    t.eq(tower.level, 2, 'upgraded'); t.eq(st.oranges, 1, 'spent 7');
    // the tower shoots invaders
    var e = place(st, 'cub', pad.x + 3, pad.y); freeze(e); e.hp = e.maxHp = 20;
    h.x = 16.5; h.y = 10.5;
    stepN(st, 120);
    t.ok(e.hp < 20, 'tower hits invaders');
  });

  // ---------------------------------------------------------------- soft fail
  t.test('soft-fail on chill retries the wave; brave fails the mission', function () {
    var st = sim.create({ mission: 'core.picnic', players: 1, difficulty: 'chill', seed: 2, demo: true });
    while (st.mission.waveIdx < 1 && st.t < 300) sim.step(st, []);
    t.eq(st.mission.waveIdx, 1, 'reached wave 2');
    var retried = null; SQ.events.once('retry', function (ev) { retried = ev; });
    st.snacks.stock = 0; st.snacks.carried = 0; st.snacks.dropped = 0;
    sim.step(st, []);
    t.ok(retried, 'retry event');
    t.ok(!st.result, 'mission not over');
    t.eq(st.mission.retries, 1);
    t.eq(st.mission.waveIdx, 0, 'back to the break before wave 2');
    t.eq(st.mission.waveState, 'break');
    t.ok(st.snacks.stock >= 3, 'snacks back (' + st.snacks.stock + ')');
    while (!st.result && st.t < 600) sim.step(st, []);
    t.ok(st.result && st.result.win, 'and then won');
    var st2 = sim.create({ mission: 'core.picnic', players: 1, difficulty: 'brave', seed: 2, demo: true });
    while (st2.mission.waveIdx < 1 && st2.t < 300) sim.step(st2, []);
    st2.snacks.stock = 0; st2.snacks.carried = 0; st2.snacks.dropped = 0;
    sim.step(st2, []);
    t.ok(st2.result && !st2.result.win && st2.result.reason === 'snacks', 'brave: mission failed');
    t.ok(sim.retryCheckpoint(st2, 'button'), 'brave: retry from checkpoint on request');
    t.ok(!st2.result && st2.mission.phase === 'play', 'playing again');
  });

  // ---------------------------------------------------------------- hideouts
  t.test('hideouts: hidden heroes are lost by invaders, heal, and the den runs out', function () {
    var id = arena([{ type: 'hideout', x: 4.5, y: 9.5 }]);
    var st = fresh(id, { difficulty: 'brave' }); clearSpawns(st);
    var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0];
    var h = st.heroes[0]; h.x = 8.5; h.y = 9.5; h.hearts = 1;
    var e = sim.spawnEnemy(st, 'cub', 14.5, 9.5, {}); e.atkCd = 99;
    stepN(st, 20);
    t.ok(e.tgt && e.tgt.k === 'hero', 'invader chasing the hero');
    var lost = false; SQ.events.once('enemyLost', function () { lost = true; });
    h.x = den.x; h.y = den.y;
    stepN(st, 30);
    t.ok(h.hidden === den.id, 'hero hidden'); t.eq(den.den, 'shelter');
    t.ok(lost && e.lost && !e.tgt, 'invader lost track (question mark)');
    t.ok(!sim.damage(st, h, 1, { team: 'enemy', x: h.x + 1, y: h.y }), 'hidden hero cannot be hurt');
    // enemy shots at the den are blocked
    var p = SQ.ai.shootAt(st, e, Math.atan2(den.y - e.y, den.x - e.x), { speed: 8 });
    stepN(st, 1);
    var hb = h.hearts;
    stepN(st, 120);
    t.ok(p.dead, 'acorn stopped'); t.ok(h.hearts >= hb, 'not hurt');
    stepN(st, 60 * 4);
    t.eq(den.den, 'bare', 'leaves fell after ~6 s'); t.ok(!h.hidden, 'revealed');
    t.ok(h.hearts >= 2, 'healed about one heart every 3 s while hidden (' + h.hearts + ')');
    h.x = den.x + 3; h.y = den.y;
    stepN(st, 60 * 12 + 10);
    t.eq(den.den, 'ready', 'regrew after ~12 s');
    // firing from inside ends hiding at once
    h.x = den.x; h.y = den.y; stepN(st, 5); t.ok(h.hidden, 'hidden again');
    stepN(st, 2, [{ fire: true }]);
    t.ok(!h.hidden, 'firing revealed the hero');
    // both heroes fit
    var st2 = sim.create({ mission: id, players: 2, difficulty: 'brave', seed: 1 }); clearSpawns(st2);
    var d2 = st2.structures.filter(function (s) { return s.type === 'hideout'; })[0];
    st2.heroes[0].x = d2.x - 0.35; st2.heroes[0].y = d2.y; st2.heroes[1].x = d2.x + 0.35; st2.heroes[1].y = d2.y;
    stepN(st2, 5);
    t.ok(st2.heroes[0].hidden && st2.heroes[1].hidden, 'two heroes in one den');
  });

  // ---------------------------------------------------------------- raids from the screen edges
  t.test('raid parties: warned ahead, enter outside the view, far from heroes, with a path', function () {
    var st = sim.create({ mission: 'core.picnic', players: 2, difficulty: 'brave', seed: 4 }); clearSpawns(st);
    st.mission.phase = 'play'; st.mission.waveState = 'done';
    var warnings = [], spawns = [];
    var onW = SQ.events.on('raidWarning', function (ev) { warnings.push({ t: ev.t, at: st.t, x: ev.x, y: ev.y, side: ev.side }); });
    var onS = SQ.events.on('enemySpawn', function (ev) { if (ev.from === 'edge') spawns.push({ at: st.t, e: ev.enemy }); });
    var sides = ['top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'corner', 'any'];
    sides.forEach(function (sd) { sim.raid(st, { from: 'edge:' + sd, enemies: { cub: 2 } }, -1); });
    stepN(st, 1);
    t.eq(warnings.length, sides.length, 'one warning per party');
    var f = sim.field(st, 'heroes');
    warnings.forEach(function (w) {
      var hd = Math.min.apply(null, st.heroes.map(function (h) { return m.dist(h.x, h.y, w.x, w.y); }));
      t.ok(hd >= SQ.tune.raid.minHeroDist, 'far from heroes (' + hd.toFixed(1) + ')');
      t.ok(MAP.fieldDist(st.map, f, w.x, w.y) < Infinity, 'has a path');
      t.near(w.t, st.diff.warn, 1e-9, 'warning time');
    });
    var outside = warnings.filter(function (w) { return !sim.inView(st, w.x, w.y, 0); }).length;
    t.ok(outside >= sides.length - 2, 'entry points outside the camera view (' + outside + '/' + sides.length + ')');
    t.eq(spawns.length, 0, 'nobody spawns before the warning ends');
    stepN(st, Math.ceil(st.diff.warn * 60) + 60);
    t.ok(spawns.length >= sides.length * 2 * 0.9, 'parties arrived (' + spawns.length + ')');
    spawns.forEach(function (s) { t.ok(s.at >= st.diff.warn, 'spawned after the warning'); });
    // sides spread around the screen
    var dirs = {}; warnings.forEach(function (w) { dirs[w.side] = 1; });
    t.ok(Object.keys(dirs).length >= 6, 'many different sides');
    SQ.events.off('raidWarning', onW); SQ.events.off('enemySpawn', onS);
    // chill warns longer
    t.ok(SQ.difficulty.chill.warn > SQ.difficulty.brave.warn, 'chill warns longer');
  });

  // ---------------------------------------------------------------- exploring
  t.test('exploration fills in as heroes move; secrets are counted', function () {
    var st = sim.create({ mission: 'core.picnic', players: 1, difficulty: 'chill', seed: 1 }); clearSpawns(st);
    var c0 = st.exploredCount;
    t.ok(c0 > 0 && c0 < st.exploreTotal * 0.3, 'starts partly explored (' + c0 + '/' + st.exploreTotal + ')');
    var h = st.heroes[0], found = null;
    SQ.events.once('secretFound', function (ev) { found = ev; });
    h.x = 2.5; h.y = 16.5; stepN(st, 20);
    t.ok(st.exploredCount > c0, 'more explored');
    h.x = 1.5; h.y = 16.5; stepN(st, 20);
    t.ok(found && found.secret.name === 'rocks' && found.total === 3, 'secret found and counted');
    t.eq(st.secrets.found, 1);
  });

  // ---------------------------------------------------------------- power-ups and blaster levels
  t.test('power-ups: blaster levels, shield, zoom, magnet; weapon crates time out', function () {
    var id = arena();
    var st = fresh(id); clearSpawns(st);
    var h = st.heroes[0]; h.x = 3.5; h.y = 9.5;
    var count = function () { return st.projectiles.filter(function (p) { return p.team === 'hero'; }).length; };
    stepN(st, 1, [{ fire: true, aimX: 10, aimY: 9.5 }]);
    t.eq(count(), 1, 'level 1: one orange');
    var r1 = st.projectiles[0].r, d1 = st.projectiles[0].dmg;
    for (var k = 0; k < 3; k++) { var p = sim.spawnPickup(st, 'power', h.x, h.y, {}); }
    stepN(st, 2);
    t.eq(h.level, 3, 'level capped at 3');
    st.projectiles.length = 0; h.fireCd = 0;
    stepN(st, 1, [{ fire: true, aimX: 10, aimY: 9.5 }]);
    t.eq(count(), 2, 'level 3 fires two at once');
    t.ok(st.projectiles[0].r > r1 && st.projectiles[0].dmg > d1, 'bigger and stronger');
    // triple at level 3 is a five-way fan
    sim.spawnPickup(st, 'weaponCrate', h.x, h.y, { weapon: 'triple' }); stepN(st, 2);
    t.eq(h.weapon, 'triple');
    st.projectiles.length = 0; h.fireCd = 0;
    stepN(st, 1, [{ fire: true, aimX: 10, aimY: 9.5 }]);
    t.eq(count(), 5, 'level-3 triple = five-way');
    stepN(st, 60 * 13, [{ fire: false }]);
    t.eq(h.weapon, 'orange', 'temporary weapon ran out');
    // zoom: faster
    var st2 = fresh(id); clearSpawns(st2);
    var z = st2.heroes[0]; z.x = 2.5; z.y = 9.5;
    stepN(st2, 60, [{ mx: 1, my: 0 }]); var slow = z.speedNow;
    sim.spawnPickup(st2, 'zoom', z.x, z.y, {}); stepN(st2, 60, [{ mx: -1, my: 0 }]);
    t.ok(z.status.zoom > 0 && z.speedNow > slow * 1.3, 'zoom speeds the hero up (' + slow.toFixed(2) + ' -> ' + z.speedNow.toFixed(2) + ')');
    // magnet: pulls far oranges
    var st3 = fresh(id); clearSpawns(st3);
    var g = st3.heroes[0]; g.x = 3.5; g.y = 9.5;
    var o = sim.spawnPickup(st3, 'orange', 10.5, 9.5, {}); var or0 = st3.oranges;
    stepN(st3, 60); t.eq(st3.oranges, or0, 'far orange not taken without magnet');
    g.status.magnet = SQ.tune.power.magnet;
    stepN(st3, 90); t.eq(st3.oranges, or0 + 1, 'magnet pulled it in');
    // shield status from the pickup
    sim.spawnPickup(st3, 'shield', g.x, g.y, {}); stepN(st3, 2);
    t.near(g.status.shield, SQ.tune.power.shield, 0.1, 'shield ~8 s');
  });

  // ---------------------------------------------------------------- friends
  t.test('caged friends: freed by touch, follow in a line, throw oranges, cannot be lost', function () {
    var id = arena([{ type: 'cage', friend: 'momo', x: 10.5, y: 10.5 }]);
    var st = fresh(id); clearSpawns(st);
    var h = st.heroes[0]; h.x = 10.5; h.y = 9.3;
    stepN(st, 60);
    t.eq(st.friends.length, 1, 'freed');
    for (var i = 0; i < 240; i++) sim.step(st, [{ mx: i < 120 ? 1 : -1, my: 0.3 }]);
    var f = st.friends[0];
    t.ok(m.dist(f.x, f.y, h.x, h.y) < 3, 'follows the hero');
    h.x = 16.5; h.y = 1.5; stepN(st, 3);
    t.ok(m.dist(f.x, f.y, h.x, h.y) < 3, 'hops back when far');
    var e = place(st, 'cub', h.x - 2, h.y + 3); freeze(e); e.hp = 30; var hp = e.hp;
    stepN(st, 120);
    t.ok(e.hp < hp, 'friend throws oranges');
  });

  // ---------------------------------------------------------------- co-op camera leash
  t.test('shared camera: heroes cannot walk out of the frame', function () {
    var rows = []; for (var j = 0; j < 60; j++) rows.push(new Array(61).join('.'));
    var id = t.map(rows, [{ type: 'heroStart', x: 30, y: 30 }, { type: 'heroStart', x: 31, y: 30 }]);
    var st = sim.create({ mission: id, players: 2, difficulty: 'brave', seed: 1 });
    stepN(st, 600, [{ mx: -1, my: 0 }, { mx: 1, my: 0 }]);
    var a = st.heroes[0], b = st.heroes[1];
    var sx = Math.abs(((a.x - a.y) - (b.x - b.y)) * 40);
    var LX = st.cam.w / SQ.tune.camera.minZoom - 2 * SQ.tune.camera.marginX;
    t.ok(sx <= LX + 2, 'horizontal separation ' + sx.toFixed(0) + ' <= ' + LX.toFixed(0));
    t.ok(sx > LX * 0.9, 'they did spread to the limit');
    t.near(st.cam.zoom, SQ.tune.camera.minZoom, 0.03, 'camera zoomed out');
    stepN(st, 600, [{ mx: 0, my: -1 }, { mx: 0, my: 1 }]);
    var sy = Math.abs(((a.x + a.y) - (b.x + b.y)) * 20);
    var LY = st.cam.h / SQ.tune.camera.minZoom - SQ.tune.camera.marginTop - SQ.tune.camera.marginBottom;
    t.ok(sy <= LY + 2, 'vertical separation ' + sy.toFixed(0) + ' <= ' + LY.toFixed(0));
    // screen-relative movement: pressing up moves up the screen
    var s2 = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 });
    var h = s2.heroes[0], y0 = (h.x + h.y) * 20, x0 = (h.x - h.y) * 40;
    stepN(s2, 30, [{ mx: 0, my: -1 }]);
    t.ok((h.x + h.y) * 20 < y0 - 20 && Math.abs((h.x - h.y) * 40 - x0) < 1, 'up = up the screen');
  });

  // ---------------------------------------------------------------- performance
  t.test('performance: 2 heroes, 60 invaders, 200 projectiles', function () {
    var st = sim.create({ mission: 'core.picnic', players: 2, difficulty: 'brave', seed: 1, demo: true, god: true });
    clearSpawns(st); st.mission.phase = 'play'; st.mission.waveState = 'done'; st.mission.waves = 0;
    var pal = sim.palace(st), rng = SQ.rng(3);
    function top() {
      while (st.enemies.filter(function (e) { return !e.dizzy; }).length < 60) {
        var p = MAP.nearestWalkable(st.map, rng.range(2, 34), rng.range(2, 30), MASK.WALK, 4);
        var e = sim.spawnEnemy(st, 'cub', p.x, p.y, {}); e.hp = e.maxHp = 1e6;
      }
      var n = st.projectiles.length;
      for (var k = n; k < 200; k++) {
        var team = k % 4 === 0 ? 'enemy' : 'hero', mode = k % 7 === 0 ? 'lob' : (k % 5 === 0 ? 'bounce' : 'straight');
        var x = rng.range(3, 33), y = rng.range(3, 29);
        if (!MAP.walkable(st.map, x, y, MASK.WALK)) { x = pal.x + 3; y = pal.y + 3; }
        sim.spawnProjectile(st, { team: team, mode: mode, x: x, y: y, angle: rng.angle(), speed: 9, range: 9, dmg: 0.001, bounces: 2,
          tx: x + rng.range(-4, 4), ty: y + rng.range(-4, 4), flight: 1.2, splash: mode === 'lob' ? 1 : 0, splashDmg: 0.001 });
      }
    }
    top(); stepN(st, 30);
    var N = 600, total = 0, worst = 0;
    for (var i = 0; i < N; i++) {
      top();
      var t0 = process.hrtime.bigint();
      sim.step(st, []);
      var dt = Number(process.hrtime.bigint() - t0) / 1e6;
      total += dt; worst = Math.max(worst, dt);
    }
    var avg = total / N;
    t.log('avg step ' + avg.toFixed(3) + ' ms, worst ' + worst.toFixed(2) + ' ms (' + st.enemies.length + ' invaders, ' + st.projectiles.length + ' projectiles); flow fields computed ' + MAP.stats.fields);
    t.ok(avg < 1, 'average step under 1 ms');
    t.ok(!t.checkState(st).length, 'state valid: ' + t.checkState(st).slice(0, 2).join('; '));
  });

  // ---------------------------------------------------------------- endless
  t.test('endless mode: waves keep coming and get tougher; ends when the snacks are gone', function () {
    var id = arena([{ type: 'palace', x: 10, y: 9.5 }, { type: 'portal', x: 2.5, y: 1.5 }], { type: 'endless', snacks: 5, intro: 0, objectives: [{ type: 'protect' }] });
    var st = sim.create({ mission: id, players: 1, difficulty: 'chill', seed: 1, demo: true });
    var maxWave = 0, hp1 = 0, hpN = 0;
    SQ.events.on('enemySpawn', function f(ev, s) { if (s === st) { if (s.mission.endlessN === 1) hp1 = ev.enemy.maxHp; hpN = ev.enemy.maxHp; } });
    stepN(st, 60 * 240);
    maxWave = st.mission.endlessN;
    t.ok(maxWave >= 5, 'reached wave ' + maxWave);
    t.ok(st.mission.hpMul > 1.2, 'enemies tougher (x' + st.mission.hpMul.toFixed(2) + ')');
    st.snacks.stock = 0; st.snacks.carried = 0; st.snacks.dropped = 0; sim.step(st, []);
    t.ok(st.result && !st.result.win && st.result.points > 0, 'game over with a score, never a soft retry');
  });

  // ---------------------------------------------------------------- bot and buddy
  t.test('bot dodges a telegraph; the AI buddy plays the second hero in a one-player game', function () {
    var id = arena();
    var st = fresh(id); clearSpawns(st);
    var h = st.heroes[0]; h.x = 10.5; h.y = 9.5; h.ai = true;
    var tg = sim.telegraph(st, { x: h.x, y: h.y, r: 1.2, t: 0.9, raw: true });
    stepN(st, 54);
    t.ok(m.dist(h.x, h.y, tg.x, tg.y) > tg.r + h.r * 0.5, 'bot stepped out of the marked circle (' + m.dist(h.x, h.y, tg.x, tg.y).toFixed(2) + ')');
    var st2 = sim.create({ mission: 'core.picnic', players: 1, buddy: true, difficulty: 'chill', seed: 3 });
    t.eq(st2.heroes.length, 2, 'buddy added'); t.ok(!st2.heroes[0].ai && st2.heroes[1].ai, 'second hero is the bot');
    t.ok(st2.heroes[1].type !== st2.heroes[0].type, 'buddy is the other hero');
    var shots = 0, l = SQ.events.on('shoot', function (ev, s) { if (s === st2 && ev.shooter === st2.heroes[1]) shots++; });
    while (!st2.result && st2.t < 400) sim.step(st2, [{}]);  // the player stands still; the buddy wins it
    SQ.events.off('shoot', l);
    t.ok(shots > 20, 'buddy shot (' + shots + ')');
    t.ok(st2.result && st2.result.win, 'buddy carried the mission on chill');
  });

  // ---------------------------------------------------------------- self test entry point
  t.test('SQ.sim.selfTest runs every registered mission briefly', function () {
    var r = sim.selfTest({ mission: 'core.picnic', seconds: 20 });
    t.ok(r.ok, JSON.stringify(r.errors));
    t.ok(r.missions['core.picnic'].t > 0);
  });
})();
