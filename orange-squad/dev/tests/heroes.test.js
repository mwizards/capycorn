/* Heroes lane tests: heroes, weapons, specials, pickups, aim feel, co-op, drops, balance tables.
   Run: node orange-squad/dev/test.js --file=heroes [--quick]   (prints the balance tables with the results) */
module.exports = function (t) {
  var SQ = globalThis.SQ, sim = SQ.sim, m = SQ.m, HL = SQ.tune.heroLane;

  // ---------------------------------------------------------------- fixtures (own ids only)
  var OPEN = [], i;
  for (i = 0; i < 24; i++) OPEN.push('........................');
  var WALLED = [   // a rock column at x = 12 for bounces
    '........................', '........................', '............#...........', '............#...........',
    '............#...........', '............#...........', '............#...........', '............#...........',
    '............#...........', '............#...........', '........................', '........................'];
  var openId = t.map(OPEN, [{ type: 'heroStart', x: 6.5, y: 12.5 }, { type: 'heroStart', x: 6.5, y: 13.5 }]);
  var wallId = t.map(WALLED, [{ type: 'heroStart', x: 4.5, y: 5.5 }]);

  // an invader that strafes round hero 0 at ~4.5 tiles and turns back now and then (the hardest thing to hit)
  // registered only while the aim test runs (other lanes' tests iterate every registered invader type)
  var STRAFER = { name: 'strafer', sprite: 'enemy.cub', hp: 100000, speed: 3.2, radius: 0.36, worth: 0,
    init: function (st, e) { e.vars.per = 1; e.vars.dir = 1; e.vars.tt = 0; },
    perceive: function () {},
    update: function (st, e, dt) {
      var h = st.heroes[0], dx = e.x - h.x, dy = e.y - h.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      e.vars.tt += dt; if (e.vars.tt > e.vars.per) { e.vars.tt = 0; e.vars.dir *= -1; e.vars.per = st.rng.range(0.5, 1.6); }
      var tx = -dy / d * e.vars.dir, ty = dx / d * e.vars.dir, rad = (4.5 - d) * 0.8;
      e.vx = (tx + dx / d * rad) * e.speed; e.vy = (ty + dy / d * rad) * e.speed; e.anim = 'run';
    } };
  function withStrafer(fn) {
    var R = SQ.enemies;
    R.register('hl.strafer', STRAFER);
    try { fn(); } finally { delete R.map['hl.strafer']; var k = R.order.indexOf('hl.strafer'); if (k >= 0) R.order.splice(k, 1); }
  }

  function make(id, o) { var st = sim.create(Object.assign({ mission: id, players: 1, difficulty: 'brave', seed: 7 }, o || {})); st.spawnQueue.length = 0; st.raids.length = 0; st.mission.nextRaidT = Infinity; return st; }
  function stepN(st, n, inp) { for (var k = 0; k < n; k++) sim.step(st, typeof inp === 'function' ? inp(st, k) : (inp || [])); }
  function dummy(st, x, y, hp, type) { var e = sim.spawnEnemy(st, type || 'cub', x, y, {}); e.speed = 0; e.perT = 1e9; e.atkCd = 1e9; e.tgt = null; e.hp = e.maxHp = hp || 1e4; e.mass = 1e3; return e; }
  function collect(st, n, inp, names) {
    var out = []; for (var k = 0; k < n; k++) { sim.step(st, typeof inp === 'function' ? inp(st, k) : (inp || [])); st.events.forEach(function (ev) { if (!names || names.indexOf(ev.type) >= 0) out.push(ev); }); }
    return out;
  }
  function heroShots(st) { return st.projectiles.filter(function (p) { return p.team === 'hero' && !p.dead; }); }
  function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }
  function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
  var WEAPONS = ['orange', 'triple', 'rapid', 'lobber', 'bouncer'];

  // ---------------------------------------------------------------- the two heroes
  t.test('heroes: capy and sparkle feel different (speed, acceleration, roll, fire rate, hearts)', function () {
    var res = {};
    ['capy', 'sparkle'].forEach(function (hid) {
      var st = make(openId, { heroes: [hid] }), h = st.heroes[0], r = {};
      h.x = 3.5; h.y = 12.5;
      var n90 = -1, top = SQ.heroes.get(hid).speed;
      for (var k = 0; k < 60; k++) { sim.step(st, [{ mx: 1, my: 0 }]); if (n90 < 0 && h.speedNow >= 0.9 * top) n90 = k + 1; }
      r.top = h.speedNow; r.t90 = n90 / 60;
      stepN(st, 40, [{}]);   // stop
      var x0 = h.x, y0 = h.y;
      sim.step(st, [{ roll: true, mx: 0, my: 1 }]);
      r.inv = h.rollInv; r.cd = h.rollCd;
      var cd0 = h.rollCd; stepN(st, 5, [{ roll: false, mx: 0, my: 1 }]); sim.step(st, [{ roll: true, mx: 0, my: 1 }]);
      t.ok(h.rollCd < cd0 && h.rollCd > 0, hid + ': a second roll inside the cooldown is ignored');
      stepN(st, 30, [{}]);
      r.roll = m.dist(x0, y0, h.x, h.y);
      // fire rate with the orange, manual aim
      var st2 = make(openId, { heroes: [hid] }), g = st2.heroes[0];
      var shots = collect(st2, 120, [{ fire: true, aimX: g.x + 6, aimY: g.y }], ['shoot']).length;
      r.rate = shots / 2; r.hearts = g.maxHearts;
      res[hid] = r;
      t.log(pad(hid, 8) + 'top ' + r.top.toFixed(2) + ' t/s, 90% in ' + r.t90.toFixed(2) + ' s, roll ' + r.roll.toFixed(2) + ' tiles (safe ' + r.inv.toFixed(2) + ' s, cooldown ' + r.cd.toFixed(2) + ' s), ' + r.rate.toFixed(1) + ' oranges/s, ' + r.hearts + ' hearts');
      t.ok(r.roll > 2.2 && r.roll < 3.4, hid + ' roll distance ' + r.roll.toFixed(2));
      t.ok(r.inv > SQ.heroes.get(hid).rollTime, hid + ': the roll keeps you safe a little longer than it moves you');
    });
    t.ok(res.capy.top < res.sparkle.top, 'capy is slower');
    t.ok(res.capy.t90 > res.sparkle.t90, 'capy is heavier to get going');
    t.ok(res.capy.hearts === 4 && res.sparkle.hearts === 3, 'hearts 4 / 3');
    t.ok(res.sparkle.rate > res.capy.rate * 1.2, 'sparkle fires faster');
    var c = sim.weaponStats(make(openId, { heroes: ['capy'] }), make(openId, { heroes: ['capy'] }).heroes[0], 'orange');
    var s = sim.weaponStats(make(openId, { heroes: ['sparkle'] }), make(openId, { heroes: ['sparkle'] }).heroes[0], 'orange');
    t.ok(c.r > s.r && c.dmg > s.dmg, 'capy shoots chunkier oranges');
  });

  // ---------------------------------------------------------------- every weapon fires, travels, hits, expires
  t.test('heroes: every weapon fires, travels, hits and expires as designed', function () {
    WEAPONS.concat(['melonbomb']).forEach(function (wid) {
      var special = wid === 'melonbomb';
      // hit
      var st = make(openId), h = st.heroes[0]; h.x = 4.5; h.y = 12.5;
      if (!special && wid !== 'orange') { h.weapon = wid; h.weaponT = 99; }
      var e = dummy(st, 9.0, 12.5);
      var evs = collect(st, 1, [special ? { special: true, aimX: e.x, aimY: e.y } : { fire: true, aimX: e.x, aimY: e.y }]);
      t.ok(evs.some(function (ev) { return ev.type === (special ? 'special' : 'shoot'); }), wid + ' fires');
      var fired = heroShots(st);
      t.ok(fired.length >= 1, wid + ' made projectiles');
      var x0 = fired[0].x, moved = false;
      sim.step(st, []); if (m.dist(x0, 0, fired[0].x, 0) > 0.05) moved = true;
      t.ok(moved, wid + ' travels');
      evs = collect(st, 180, []);
      t.ok(e.hp < e.maxHp, wid + ' hit the invader (' + (e.maxHp - e.hp).toFixed(2) + ' dmg)');
      t.ok(evs.some(function (ev) { return ev.type === 'projHit' || ev.type === 'projLand' || ev.type === 'splash'; }), wid + ' hit/land event');
      t.eq(heroShots(st).length, 0, wid + ': every projectile is gone afterwards');
      // expiry into empty space: straight shots stop at about their range, lobs land inside it
      var st2 = make(openId), g = st2.heroes[0]; g.x = 3.5; g.y = 6.5;
      if (!special && wid !== 'orange') { g.weapon = wid; g.weaponT = 99; }
      var ws = special ? SQ.weapons.get(wid) : sim.weaponStats(st2, g, wid);
      var aim = { aimX: g.x + 30, aimY: g.y };
      sim.step(st2, [special ? Object.assign({ special: true }, aim) : Object.assign({ fire: true }, aim)]);
      var ps = heroShots(st2), far = 0, ends = [];
      for (var k = 0; k < 240 && heroShots(st2).length; k++) {
        sim.step(st2, []);
        st2.events.forEach(function (ev) { if ((ev.type === 'projEnd' || ev.type === 'projLand') && ev.team === 'hero') ends.push(ev); });
      }
      ps.forEach(function (p) { far = Math.max(far, m.dist(g.x, g.y, p.x, p.y)); });
      t.ok(ends.length >= ps.length && !heroShots(st2).length, wid + ' expires (' + ends.length + ' ends)');
      var range = ws.range;
      if (ws.kind === 'lob' || special) t.ok(far <= range + 0.6 && far >= range * 0.6, wid + ' lands inside its reach: ' + far.toFixed(2) + ' of ' + range);
      else t.ok(far >= range * 0.85 && far <= range * 1.25, wid + ' flies about its range: ' + far.toFixed(2) + ' of ' + range);
    });
  });

  // ---------------------------------------------------------------- splash, bounce, signature specials
  t.test('heroes: lobber splash, bouncer bounce count, and each hero\'s signature melon bomb', function () {
    // lobber: a group in the radius is splashed, one outside is not
    var st = make(openId), h = st.heroes[0]; h.x = 4.5; h.y = 12.5; h.weapon = 'lobber'; h.weaponT = 99;
    var a = dummy(st, 10.5, 12.5), b = dummy(st, 11.3, 12.9), c = dummy(st, 10.5, 11.6), far = dummy(st, 13.8, 12.5);
    stepN(st, 1, [{ fire: true, aimX: 10.5, aimY: 12.5 }]); stepN(st, 90);
    t.ok(a.hp < a.maxHp && b.hp < b.maxHp && c.hp < c.maxHp, 'lobber splashed all three in the radius');
    t.eq(far.hp, far.maxHp, 'lobber left the far one alone');
    // lob flies over a rock wall
    var sw = make(wallId), hw = sw.heroes[0]; hw.x = 9.5; hw.y = 5.5; hw.weapon = 'lobber'; hw.weaponT = 99;
    var behind = dummy(sw, 15.5, 5.5);
    stepN(sw, 1, [{ fire: true, aimX: 15.5, aimY: 5.5 }]); stepN(sw, 90);
    t.ok(behind.hp < behind.maxHp, 'lobber melon goes over the wall');
    // bouncer: 1 + 3 bounces = up to 4 different invaders, never more
    var sb = make(openId), hb = sb.heroes[0]; hb.x = 3.5; hb.y = 12.5; hb.weapon = 'bouncer'; hb.weaponT = 99;
    var line = []; for (var k = 0; k < 6; k++) line.push(dummy(sb, 6.0 + k * 1.7, 12.5 + (k % 2 ? 0.8 : -0.8)));
    stepN(sb, 1, [{ fire: true, aimX: line[0].x, aimY: line[0].y }]); stepN(sb, 200);
    var hitN = line.filter(function (e) { return e.hp < e.maxHp; }).length;
    t.eq(hitN, 4, 'one lemon hits exactly 4 invaders (1 + 3 bounces)');
    // bouncer ricochets off a wall
    var sr = make(wallId), hr = sr.heroes[0]; hr.x = 8.5; hr.y = 5.5; hr.weapon = 'bouncer'; hr.weaponT = 99;
    var bounced = collect(sr, 60, function (s, i) { return [{ fire: i === 0, aimX: 20, aimY: 5.5 }]; }, ['projBounce']).length;
    t.ok(bounced >= 1, 'lemon bounced off the rock');
    // signature specials
    var sizes = {};
    ['capy', 'sparkle'].forEach(function (hid) {
      var s2 = make(openId, { heroes: [hid] }), g = s2.heroes[0]; g.x = 4.5; g.y = 12.5;
      var e1 = dummy(s2, 9.5, 12.5, 100);
      var evs = collect(s2, 90, function (s, i) { return [{ special: i === 0, aimX: 9.5, aimY: 12.5 }]; });
      var sp = evs.filter(function (ev) { return ev.type === 'splash' && ev.weapon === 'melonbomb' && ev.r > 1.5; })[0];
      t.ok(sp, hid + ' bomb splashed');
      var shardIds = {};
      evs.forEach(function (ev) { if ((ev.type === 'projEnd' || ev.type === 'projHit') && ev.sprite === 'star' && ev.p) shardIds[ev.p.id] = 1; });
      sizes[hid] = { r: sp ? sp.r : 0, dmg: e1.maxHp - e1.hp, shards: Object.keys(shardIds).length,
        shake: evs.some(function (ev) { return ev.type === 'shake'; }) };
      t.log(hid + ' melon bomb: splash ' + sizes[hid].r.toFixed(2) + ' tiles, ' + sizes[hid].dmg.toFixed(1) + ' damage on the target, ' + sizes[hid].shards + ' star shards, shake ' + sizes[hid].shake);
      t.ok(sizes[hid].shake, hid + ' bomb shakes the screen');
    });
    t.ok(sizes.capy.r > sizes.sparkle.r * 1.2, 'capy\'s bomb is the big splash');
    t.ok(sizes.sparkle.shards >= 5, 'sparkle\'s rainbow bomb bursts into star shards');
    t.ok(sizes.sparkle.dmg < sizes.capy.dmg * 1.15, 'shards do not hit the splashed target a second time (' + sizes.sparkle.dmg.toFixed(1) + ' vs ' + sizes.capy.dmg.toFixed(1) + ')');
    // shards splat invaders standing just outside the splash
    var s3 = make(openId, { heroes: ['sparkle'] }), sh = s3.heroes[0]; sh.x = 4.5; sh.y = 12.5;
    var ring = []; for (k = 0; k < 6; k++) ring.push(dummy(s3, 10.5 + Math.cos(k * 1.047) * 2.9, 12.5 + Math.sin(k * 1.047) * 2.9, 50));
    stepN(s3, 90, function (s, i) { return [{ special: i === 0, aimX: 10.5, aimY: 12.5 }]; });
    t.ok(ring.filter(function (e) { return e.hp < e.maxHp; }).length >= 3, 'star shards reach past the splash');
  });

  // ---------------------------------------------------------------- crates
  t.test('heroes: crate weapons time out and revert; chill crates last longer; the same crate adds time', function () {
    [['brave', 12], ['chill', 12 * HL.crateTime.chill], ['wild', 12 * HL.crateTime.wild]].forEach(function (c) {
      ['triple', 'rapid', 'lobber', 'bouncer'].forEach(function (wid) {
        var st = make(openId, { difficulty: c[0] }), h = st.heroes[0];
        var got = collect(st, 2, [{}], ['weaponGet']); sim.spawnPickup(st, 'weaponCrate', h.x, h.y, { weapon: wid });
        got = collect(st, 2, [{}], ['weaponGet']);
        t.ok(got.length === 1 && h.weapon === wid, c[0] + ' ' + wid + ' picked up');
        t.near(h.weaponMax, c[1], 0.05, c[0] + ' ' + wid + ' full time');
        stepN(st, Math.round((c[1] - 0.3) * 60));
        t.eq(h.weapon, wid, c[0] + ' ' + wid + ' still on just before the end');
        var end = collect(st, 40, [{}], ['weaponEnd']);
        t.ok(h.weapon === 'orange' && end.length === 1, c[0] + ' ' + wid + ' reverted to the orange with a weaponEnd event');
      });
    });
    var st = make(openId), h = st.heroes[0];
    sim.spawnPickup(st, 'weaponCrate', h.x, h.y, { weapon: 'rapid' }); stepN(st, 2);
    stepN(st, 60 * 6);
    sim.spawnPickup(st, 'weaponCrate', h.x, h.y, { weapon: 'rapid' }); stepN(st, 2);
    t.ok(h.weaponT > 15 && h.weaponT <= 12 * HL.crateStack + 0.01, 'a second rapid crate adds time (' + h.weaponT.toFixed(1) + ' s)');
    sim.spawnPickup(st, 'weaponCrate', h.x, h.y, { weapon: 'lobber' }); stepN(st, 2);
    t.ok(h.weapon === 'lobber' && Math.abs(h.weaponT - 12) < 0.1, 'a different crate swaps the weapon');
    // bombs: capped, and the extra one waits on the ground for the partner
    var sb = make(openId), g = sb.heroes[0]; g.specials = HL.bombCap;
    var bomb = sim.spawnPickup(sb, 'bomb', g.x, g.y, {}); stepN(sb, 30);
    t.ok(!bomb.dead && g.specials === HL.bombCap, 'a hero with a full bag leaves the bomb');
    g.specials = 1; stepN(sb, 30); t.ok(bomb.dead && g.specials === 2, 'then takes it when there is room');
  });

  // ---------------------------------------------------------------- roll and revive
  t.test('heroes: the roll dodges for its window; revive by hug, alone, and on chill', function () {
    ['capy', 'sparkle'].forEach(function (hid) {
      var st = make(openId, { heroes: [hid] }), h = st.heroes[0], d = SQ.heroes.get(hid);
      var src = { team: 'enemy', x: h.x + 1, y: h.y };
      sim.step(st, [{ roll: true, mx: 1 }]);
      var safe = 0;
      for (var k = 0; k < 60; k++) { if (sim.damage(st, h, 1, src)) break; safe++; sim.step(st, [{}]); }
      t.near(safe / 60, d.rollInvuln - 1 / 60, 0.04, hid + ' roll protects for ~' + d.rollInvuln + ' s (got ' + (safe / 60).toFixed(2) + ')');
    });
    ['brave', 'chill'].forEach(function (diff) {
      var st = make(openId, { players: 2, difficulty: diff }), a = st.heroes[0], b = st.heroes[1];
      a.x = 6.5; a.y = 12.5; b.x = 14.5; b.y = 12.5;
      while (a.hearts > 0) { a.hurtT = 0; sim.damage(st, a, 1, { team: 'enemy', x: 5.5, y: 12.5 }); }
      t.ok(a.dizzy, diff + ' dizzy');
      b.x = a.x + 1.35; b.y = a.y;  // a hug from a little way off still counts
      var n = 0; while (a.dizzy && n < 600) { sim.step(st, [{}, {}]); n++; b.x = a.x + 1.35; b.y = a.y; }
      t.near(n / 60, st.diff.reviveTime, 0.05, diff + ' hug revive takes ' + st.diff.reviveTime + ' s');
      t.ok(a.hearts >= 2 && a.hurtT > 1.5, diff + ' revived with hearts and a safe moment');
    });
    var s1 = make(openId), solo = s1.heroes[0];
    while (solo.hearts > 0) { solo.hurtT = 0; sim.damage(s1, solo, 1, { team: 'enemy', x: 5.5, y: 12.5 }); }
    var n1 = 0; while (solo.dizzy && n1 < 900) { sim.step(s1, [{}]); n1++; }
    t.near(n1 / 60, s1.diff.soloRevive, 0.05, 'alone you get up after ' + s1.diff.soloRevive + ' s');
  });

  // ---------------------------------------------------------------- co-op team bonus
  t.test('heroes: both heroes hitting the same invader do a team bonus and earn an extra orange', function () {
    var st = make(openId, { players: 2 }), a = st.heroes[0], b = st.heroes[1];
    var e = dummy(st, 10.5, 12.5, 20);
    var src = function (idx) { return { team: 'hero', ownerKind: 'hero', heroIdx: idx, owner: st.heroes[idx].id, x: e.x - 1, y: e.y }; };
    sim.damage(st, e, 1, src(0)); t.near(e.hp, 19, 1e-9, 'first hero: normal damage');
    sim.damage(st, e, 1, src(0)); t.near(e.hp, 18, 1e-9, 'same hero again: normal damage');
    sim.damage(st, e, 1, src(1)); t.near(e.hp, 18 - HL.team.dmgMul, 1e-9, 'partner joins in: team bonus');
    st.t += HL.team.window + 0.5;
    var e2 = dummy(st, 12.5, 14.5, 20); sim.damage(st, e2, 1, src(0)); st.t += HL.team.window + 0.5; sim.damage(st, e2, 1, src(1));
    t.near(e2.hp, 18, 1e-9, 'too far apart in time: no bonus');
    // team splat: a bonus orange and a Team! bubble
    var oranges = st.pickups.filter(function (p) { return p.type === 'orange'; }).length;
    var says = [];
    var off = function (pl, s) { if (s === st && pl.text === 'Team!') says.push(pl); };
    SQ.events.on('say', off);
    e.hp = 0.5; sim.damage(st, e, 1, src(0));
    SQ.events.off('say', off);
    t.ok(e.dizzy, 'splatted');
    var after = st.pickups.filter(function (p) { return p.type === 'orange'; }).length;
    t.ok(after - oranges >= 1 + HL.team.oranges - 1 && st.heroLane.team === 1, 'team splat counted and dropped its bonus orange (' + (after - oranges) + ' oranges)');
    t.eq(says.length, 1, 'Team! bubble');
  });

  // ---------------------------------------------------------------- drops
  t.test('heroes: drop table over thousands of splats (generous on chill, a crate never stays away too long)', function () {
    var N = t.quick ? 600 : 3000, rows = [];
    ['chill', 'brave', 'wild'].forEach(function (diff) {
      var st = make(openId, { difficulty: diff, seed: 11 }), cnt = { orange: 0, heart: 0, bomb: 0, weaponCrate: 0, power: 0 }, gap = 0, maxGap = 0, kinds = {};
      st.heroes[0].hearts = 1; st.heroes[0].specials = 1;
      for (var k = 0; k < N; k++) {
        var e = sim.spawnEnemy(st, 'cub', 12.5, 12.5, {}); e.hits = 1;
        var n0 = st.pickups.length;
        sim.defeat(st, e, { team: 'hero', ownerKind: 'hero', heroIdx: 0 });
        var crate = false;
        for (var q = n0; q < st.pickups.length; q++) {
          var p = st.pickups[q]; cnt[p.type] = (cnt[p.type] || 0) + 1;
          if (p.type === 'weaponCrate') { crate = true; kinds[p.weapon] = (kinds[p.weapon] || 0) + 1; }
        }
        gap = crate ? 0 : gap + 1; maxGap = Math.max(maxGap, gap);
        st.pickups.length = 0; st.enemies.length = 0;   // keep it light; pity counters live on state.heroLane
      }
      var per100 = function (x) { return (100 * (x || 0) / N).toFixed(1); };
      rows.push(pad(diff, 6) + ' crates ' + pad(per100(cnt.weaponCrate), 5) + ' bombs ' + pad(per100(cnt.bomb), 5) + ' hearts ' + pad(per100(cnt.heart), 5) +
        ' oranges ' + pad(per100(cnt.orange), 6) + ' per 100 splats; longest wait for a crate ' + maxGap + ' splats; crate mix ' + JSON.stringify(kinds));
      t.ok(maxGap < HL.drops.crateEvery[diff], diff + ': a crate always turns up within ' + HL.drops.crateEvery[diff] + ' splats');
      t.ok(Object.keys(kinds).length === 4, diff + ': every crate weapon drops');
      st._cnt = cnt; rows[diff] = cnt;
    });
    rows.slice(0, 3).forEach(function (r) { t.log(r); });
    t.ok(rows.chill.weaponCrate > rows.brave.weaponCrate && rows.brave.weaponCrate > rows.wild.weaponCrate, 'crates: chill > brave > wild');
    t.ok(rows.chill.heart > rows.wild.heart, 'hearts: chill > wild');
    t.ok(rows.chill.orange > rows.wild.orange, 'oranges: chill > wild');
  });

  // ---------------------------------------------------------------- aim feel
  function aimRun(diff, mode, weapon, hero, seed) {
    var st = make(openId, { difficulty: diff, god: true, seed: seed, heroes: [hero || 'capy'] }), h = st.heroes[0];
    h.x = 12; h.y = 12;
    if (weapon !== 'orange') { h.weapon = weapon; h.weaponT = 9999; }
    for (var k = 0; k < 2; k++) { var a = st.rng.angle(); sim.spawnEnemy(st, 'hl.strafer', h.x + Math.cos(a) * 4.5, h.y + Math.sin(a) * 4.5, {}); }
    var shots = 0, hit = {}, n = t.quick ? 60 * 10 : 60 * 20;
    for (var s = 0; s < n; s++) {
      var inp = { fire: true };
      if (mode === 'circle') { var ang = s / 60 * 1.6; inp.mx = Math.cos(ang); inp.my = Math.sin(ang); }
      sim.step(st, [inp]);
      for (var q = 0; q < st.events.length; q++) {
        var ev = st.events[q];
        if (ev.type === 'shoot' && ev.shooter === h) shots += ev.count;
        else if (ev.type === 'projHit' && ev.on === 'enemy' && ev.p.owner === h.id) hit[ev.p.id] = 1;
      }
    }
    return { shots: shots, hits: Object.keys(hit).length };
  }
  t.test('heroes: aim feel - holding fire while running in circles lands most shots; manual aim is exact', function () { withStrafer(function () {
    var table = {};
    ['chill', 'brave', 'wild'].forEach(function (diff) {
      ['circle', 'still'].forEach(function (mode) {
        var S = 0, H = 0, seeds = t.quick ? 1 : 3;
        for (var s = 1; s <= seeds; s++) { var r = aimRun(diff, mode, 'orange', s % 2 ? 'capy' : 'sparkle', s); S += r.shots; H += r.hits; }
        table[diff + mode] = H / S;
        t.log(pad(diff, 6) + pad(mode, 7) + 'smart aim vs strafing invaders: ' + (100 * H / S).toFixed(0) + '% of oranges land (' + H + '/' + S + ')');
      });
    });
    t.ok(table.chillcircle >= 0.9, 'chill: a child running in circles lands at least 90%');
    t.ok(table.bravecircle >= 0.8, 'brave: at least 80%');
    t.ok(table.wildcircle < table.chillcircle, 'wild asks for more skill than chill');
    // manual aim is never bent by homing
    var st = make(openId), h = st.heroes[0]; h.x = 6.5; h.y = 12.5;
    var e = dummy(st, 11.5, 13.5);
    sim.step(st, [{ fire: true, aimX: h.x + 5, aimY: h.y - 2 }]);
    var p = heroShots(st)[0], a0 = Math.atan2(p.vy, p.vx);
    stepN(st, 20, [{}]);
    t.near(m.angDiff(Math.atan2(p.vy, p.vx), a0), 0, 1e-9, 'a mouse-aimed orange flies dead straight');
    t.ok(e.hp === e.maxHp, 'and misses the invader it was not aimed at');
  }); });

  // ---------------------------------------------------------------- blaster levels
  t.test('heroes: blaster levels are a thrill but not a wipe (damage per second by level)', function () {
    var rows = [];
    WEAPONS.forEach(function (wid) {
      var dps = [];
      [1, 2, 3].forEach(function (lvl) {
        var st = make(openId, { heroes: ['capy'] }), h = st.heroes[0]; h.level = lvl;
        if (wid !== 'orange') { h.weapon = wid; h.weaponT = 99; }
        var e = dummy(st, h.x + 4, h.y, 1e6);
        stepN(st, 180, [{ fire: true, aimX: e.x, aimY: e.y }]);
        dps.push((e.maxHp - e.hp) / 3);
      });
      rows.push(pad(wid, 8) + 'single-target dmg/s  L1 ' + dps[0].toFixed(1) + '  L2 ' + dps[1].toFixed(1) + '  L3 ' + dps[2].toFixed(1) + '  (L3 = x' + (dps[2] / dps[0]).toFixed(2) + ')');
      t.ok(dps[1] > dps[0] && dps[2] > dps[1], wid + ' every level is stronger');
      t.ok(dps[2] / dps[0] < 3.4, wid + ' level 3 stays under 3.4x');
    });
    rows.forEach(function (r) { t.log(r); });
  });

  // ---------------------------------------------------------------- balance by simulation
  function realEnemies() { return SQ.enemies.ids().filter(function (id) { return id.indexOf('.') < 0 && !(SQ.enemies.get(id) || {}).boss; }); }
  function ttk(type, weapon, hero, diff, seed) {
    // the hero holds fire (smart aim) and walks up only when the invader is out of reach (like a child would); one
    // invader at a time appears 6.5 tiles away; god mode so we can time it
    var st = make(openId, { difficulty: diff, seed: seed, god: true, heroes: [hero] }), h = st.heroes[0];
    h.x = 12; h.y = 12;
    if (weapon !== 'orange') { h.weapon = weapon; h.weaponT = 9999; }
    var times = [], shotsPer = [], cur = null, born = 0, shots = 0, pounces = 0;
    for (var s = 0; s < 60 * 60 && times.length < 6; s++) {
      if (!cur || cur.dizzy || cur.dead) {
        if (cur) { times.push(st.t - born); shotsPer.push(shots); }
        var a = st.rng.angle(); cur = sim.spawnEnemy(st, type, h.x + Math.cos(a) * 6.5, h.y + Math.sin(a) * 6.5, { hunt: true }); born = st.t; shots = 0;
      }
      var inp = { fire: true }, reach = sim.weaponStats(st, h, h.weapon).range;
      if (m.dist(h.x, h.y, cur.x, cur.y) > reach - 0.3) { var sd = m.worldToScreenDir(cur.x - h.x, cur.y - h.y); inp.mx = sd.x; inp.my = sd.y; }
      sim.step(st, [inp]);
      for (var q = 0; q < st.events.length; q++) { var ev = st.events[q]; if (ev.type === 'shoot' && ev.shooter === h) shots += ev.count; if (ev.type === 'pounce') pounces++; }
    }
    return { t: avg(times), shots: avg(shotsPer), pounces: pounces / Math.max(1, times.length), n: times.length };
  }
  function crowd(weapon, hero, diff, seed, type) {
    // six invaders rush in on a 150-degree front: how long until the hero has splatted them all
    var st = make(openId, { difficulty: diff, seed: seed, god: true, heroes: [hero] }), h = st.heroes[0];
    h.x = 9; h.y = 9;
    if (weapon !== 'orange') { h.weapon = weapon; h.weaponT = 9999; }
    var list = [];
    for (var k = 0; k < 6; k++) { var a = Math.PI / 4 - 1.3 + k * 0.52; list.push(sim.spawnEnemy(st, type, h.x + Math.cos(a) * 7, h.y + Math.sin(a) * 7, { hunt: true })); }
    var pounces = 0, s;
    for (s = 0; s < 60 * 40; s++) {
      if (list.every(function (e) { return e.dizzy || e.dead; })) break;
      sim.step(st, [{ fire: true }]);
      for (var q = 0; q < st.events.length; q++) if (st.events[q].type === 'pounce') pounces++;
    }
    return { t: s / 60, pounces: pounces };
  }
  t.test('heroes: balance - time to splat each invader type with each weapon (brave, standing still, smart aim)', function () {
    var types = realEnemies(), seeds = t.quick ? 1 : 3, base = {};
    t.log('invader types measured: ' + types.join(', ') + '   (columns: seconds from spawn to splat / shots per splat)');
    t.log(pad('', 18) + WEAPONS.map(function (w) { return pad(w, 13); }).join(''));
    types.forEach(function (type) {
      ['capy', 'sparkle'].forEach(function (hero) {
        var cells = WEAPONS.map(function (w) {
          var tt = [], sh = [];
          for (var s = 1; s <= seeds; s++) { var r = ttk(type, w, hero, 'brave', s); if (r.n) { tt.push(r.t); sh.push(r.shots); } }
          var v = { t: avg(tt), shots: avg(sh) };
          base[type + hero + w] = v;
          return pad(v.t.toFixed(2) + 's/' + v.shots.toFixed(1), 13);
        });
        t.log(pad(type + ' ' + hero, 18) + cells.join(''));
      });
    });
    // no weapon is useless against a lone invader: at worst 1.6x the orange's time (lobber/bouncer are crowd tools)
    types.forEach(function (type) { ['capy', 'sparkle'].forEach(function (hero) {
      var o = base[type + hero + 'orange'].t;
      WEAPONS.forEach(function (w) { var v = base[type + hero + w].t; if (o > 0) t.ok(v > 0 && v <= o * 1.6, type + ' ' + hero + ' ' + w + ' is not useless: ' + v.toFixed(2) + ' s vs orange ' + o.toFixed(2)); });
    }); });
  });
  t.test('heroes: balance - clearing a rush of six (each crate weapon earns its place in a crowd)', function () {
    var types = realEnemies().filter(function (id) { return !(SQ.enemies.get(id) || {}).boss; }).slice(0, 3), seeds = t.quick ? 1 : 3;
    t.log(pad('', 18) + WEAPONS.map(function (w) { return pad(w, 13); }).join('') + '  (seconds to splat all six / pounces that would have landed)');
    types.forEach(function (type) {
      ['brave', 'wild'].forEach(function (diff) {
        var res = {};
        var cells = WEAPONS.map(function (w) {
          var tt = [], pp = [];
          for (var s = 1; s <= seeds; s++) { var r = crowd(w, s % 2 ? 'capy' : 'sparkle', diff, s, type); tt.push(r.t); pp.push(r.pounces); }
          res[w] = avg(tt);
          return pad(avg(tt).toFixed(2) + 's/' + avg(pp).toFixed(1), 13);
        });
        t.log(pad(type + ' ' + diff, 18) + cells.join(''));
        var best = Math.min.apply(null, WEAPONS.map(function (w) { return res[w]; }));
        ['triple', 'lobber', 'bouncer'].forEach(function (w) { t.ok(res[w] <= res.orange * 1.05, type + ' ' + diff + ': ' + w + ' is at least as good as the orange in a crowd (' + res[w].toFixed(2) + ' vs ' + res.orange.toFixed(2) + ')'); });
        t.ok(best >= res.orange * 0.3, type + ' ' + diff + ': no crate weapon trivialises a rush (best ' + best.toFixed(2) + ' vs orange ' + res.orange.toFixed(2) + ')');
      });
    });
  });
  t.test('heroes: balance - whole missions per weapon and difficulty (bots; hits taken, time, result)', function () {
    // default: the frozen fixtures on every difficulty + the real missions on brave (1 seed, capped at 8 min);
    // --quick: fixtures only; SQ_BALANCE=full: everything, 2 seeds, every difficulty (slow: about a minute)
    var full = (typeof process !== 'undefined' && process.env && process.env.SQ_BALANCE === 'full');
    var real = SQ.missions.ids().filter(function (id) { return !/^t\d|^core\.|^tmp/.test(id) && id !== 'endless'; });
    var mids = ['core.picnic', 'core.grove'].concat(t.quick && !full ? [] : real);
    var seeds = full ? 2 : 1, diffsFor = function (mid) { return full || mid.indexOf('core.') === 0 ? ['chill', 'brave', 'wild'] : ['brave']; }, notes = [];
    t.log('missions: ' + mids.join(', ') + '   (cells: win% / avg minutes / avg hero hits)');
    t.log(pad('', 22) + WEAPONS.map(function (w) { return pad(w, 15); }).join(''));
    mids.forEach(function (mid) {
      diffsFor(mid).forEach(function (diff) {
        var cells = WEAPONS.map(function (w) {
          var won = 0, time = 0, hits = 0;
          for (var s = 1; s <= seeds; s++) {
            var st = sim.create({ mission: mid, players: 1, difficulty: diff, seed: s, demo: true, give: w === 'orange' ? undefined : w });
            while (!st.result && st.t < (mid.indexOf('core.') === 0 ? 600 : 480)) sim.step(st, []);
            if (st.result && st.result.win) won++;
            time += st.mission.t; hits += st.stats.hits;
            var bad = t.checkState(st), fixture = mid.indexOf('core.') === 0;
            // the frozen fixtures must hold; the real missions belong to the Missions lane: their problems are reported, not asserted
            if (fixture) {
              t.ok(!bad.length, mid + ' ' + diff + ' ' + w + ': ' + bad.slice(0, 2).join('; '));
              if (diff === 'chill') t.ok(st.result && st.result.win, mid + ' chill with ' + w + ' (seed ' + s + ') is won by the bot');
            } else if (bad.length) notes.push(mid + ' ' + diff + ' ' + w + ' seed ' + s + ': ' + bad[0]);
            else if (diff === 'chill' && !(st.result && st.result.win)) notes.push(mid + ' chill ' + w + ' seed ' + s + ': not won (' + (st.result ? st.result.reason : 'timeout') + ')');
          }
          return pad(Math.round(100 * won / seeds) + '% ' + (time / seeds / 60).toFixed(1) + 'm ' + (hits / seeds).toFixed(1) + 'h', 15);
        });
        t.log(pad(mid + ' ' + diff, 22) + cells.join(''));
      });
    });
    notes.slice(0, 8).forEach(function (n) { t.log('note (other lane): ' + n); });
  });
};
