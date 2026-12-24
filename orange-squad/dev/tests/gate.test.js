/* Gate tests: the owner's four additions staged end to end, plus the extension hooks every lane relies on.
   Owned by the core. Run: node orange-squad/dev/test.js --file=gate */
(function () {
  var t = SQ.dev, sim = SQ.sim, MAP = SQ.map, MASK = SQ.MASK, m = SQ.m;

  function clearSpawns(st) { st.spawnQueue.length = 0; st.raids.length = 0; st.mission.nextRaidT = Infinity; st.enemies.length = 0; }
  function stepN(st, n, inp) { for (var i = 0; i < n; i++) sim.step(st, typeof inp === 'function' ? inp(st, i) : (inp || [])); }
  function listen(name, st, out) { var f = SQ.events.on(name, function (ev, s) { if (s === st) out.push(ev); }); return function () { SQ.events.off(name, f); }; }
  function screenAngleOf(st, x, y) { var c = st.cam; return Math.atan2(((x + y) - (c.x + c.y)) * 20, ((x - y) - (c.x - c.y)) * 40); }

  // a big open map; world y < 14 (screen up-right) is deep water, world x < 14 (screen up-left) is cliff,
  // so the TOP of the screen and its corners have no ground at all near the view edge
  function bigMap(objects, extra) {
    var rows = [];
    for (var j = 0; j < 64; j++) {
      var r = '';
      for (var i = 0; i < 64; i++) r += j < 14 ? 'w' : i < 14 ? '^' : ((i * 7 + j * 3) % 23 === 0 ? 'P' : '.');
      rows.push(r);
    }
    return t.map(rows, [{ type: 'heroStart', x: 34.5, y: 34.5 }, { type: 'heroStart', x: 35.5, y: 34.5 }].concat(objects || []), extra);
  }

  // ---------------------------------------------------------------- 1. waves from every side
  t.test('gate: raid parties come from every side and corner, arrows first, even where some sides are water or cliff', function () {
    var id = bigMap();
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 9 }); clearSpawns(st);
    stepN(st, 2);
    var warns = [], arrives = [], spawns = [];
    var u1 = listen('raidWarning', st, warns), u2 = listen('raidArrive', st, arrives), u3 = listen('enemySpawn', st, spawns);
    var sides = Object.keys(sim.SIDES), h = st.heroes[0], f = sim.field(st, 'heroes');
    sides.forEach(function (sd) {
      var before = warns.length;
      var r = sim.raid(st, { from: 'edge:' + sd, enemies: { cub: 2 }, raw: true }, -1);
      t.ok(r, sd + ': a party was scheduled');
      t.eq(warns.length, before + 1, sd + ': warned at once');
      t.ok(MAP.walkable(st.map, r.x, r.y, MASK.ENEMY), sd + ': enters on walkable ground');
      t.ok(MAP.fieldDist(st.map, f, r.x, r.y) < Infinity, sd + ': has a path to the heroes');
      t.ok(m.dist(r.x, r.y, h.x, h.y) >= SQ.tune.raid.minHeroDist, sd + ': at least 6 tiles from the hero');
      t.ok(!sim.inView(st, r.x, r.y, 0), sd + ': enters outside the view');
      t.near(r.t, st.diff.warn, 1e-9, sd + ': warned diff.warn seconds ahead');
      t.ok(isFinite(r.angle), sd + ': arrow angle');
    });
    // sides with ground nearby enter roughly from that direction of the screen
    var want = { bottom: Math.PI / 2, left: Math.PI, right: 0, bottomLeft: Math.PI * 0.75, bottomRight: Math.PI * 0.25 };
    warns.forEach(function (w) {
      if (want[w.side] == null) return;
      var a = screenAngleOf(st, w.x, w.y), d = Math.abs(m.angDiff(a, want[w.side]));
      t.ok(d < 1.0, w.side + ' party enters from that side of the screen (off by ' + d.toFixed(2) + ' rad)');
    });
    // top + top corners are water/cliff: they still find ground (checked above), off screen
    t.eq(spawns.length, 0, 'nobody appears during the warning');
    stepN(st, Math.ceil(st.diff.warn * 60) + 60);
    t.eq(arrives.length, sides.length, 'every party arrived');
    t.ok(spawns.length >= sides.length * 2, 'every invader entered (' + spawns.length + ')');
    spawns.forEach(function (ev) { t.ok(MAP.walkable(st.map, ev.enemy.x, ev.enemy.y, MASK.ENEMY), 'entered on walkable ground'); });
    // and they come for the hero
    var d0 = st.enemies.map(function (e) { return m.dist(e.x, e.y, h.x, h.y); });
    stepN(st, 120);
    var closer = st.enemies.filter(function (e, k) { return !e.dizzy && m.dist(e.x, e.y, h.x, h.y) < d0[k] - 1; }).length;
    t.ok(closer >= st.enemies.length * 0.8, 'raiders head for the hero (' + closer + '/' + st.enemies.length + ')');
    u1(); u2(); u3();
    // random 'edge' parties cover all eight sides over a mission
    var st2 = sim.create({ mission: id, players: 1, difficulty: 'chill', seed: 4 }); clearSpawns(st2);
    var seen = {};
    for (var k = 0; k < 40; k++) { var r2 = sim.raid(st2, { from: 'edge', enemies: { cub: 1 } }, -1); if (r2) seen[r2.side] = 1; }
    t.eq(Object.keys(seen).length, 8, 'random parties use all eight sides and corners');
    t.ok(st2.raids[0].t >= 3.5 - 1e-9, 'chill warns longer (' + st2.raids[0].t + ' s)');
  });

  t.test('gate: a party never pops out next to a hero who walked onto its entry point during the warning', function () {
    var id = bigMap();
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 2 }); clearSpawns(st);
    stepN(st, 2);
    var r = sim.raid(st, { from: 'edge:bottom', enemies: { cub: 3 }, raw: true }, -1), h = st.heroes[0];
    var spawns = [], u = listen('enemySpawn', st, spawns);
    stepN(st, 30);
    h.x = r.x; h.y = r.y; // the child ran to the arrow
    stepN(st, Math.ceil(st.diff.warn * 60) + 40);
    u();
    t.eq(spawns.length, 3, 'party arrived');
    spawns.forEach(function (ev) { t.ok(m.dist(ev.enemy.x, ev.enemy.y, h.x, h.y) >= SQ.tune.raid.minHeroDist * 0.75 - 0.6, 'entered away from the hero (' + m.dist(ev.enemy.x, ev.enemy.y, h.x, h.y).toFixed(1) + ')'); });
  });

  t.test('gate: mission waves can be scripted from every side (edge:<side> groups) and are bannered', function () {
    var waves = [{ delay: 1, banner: 'From all sides!', groups: Object.keys(sim.SIDES).map(function (sd, k) { return { from: 'edge:' + sd, enemies: { cub: 1 }, delay: k * 0.2, raw: true }; }) }];
    var id = bigMap([{ type: 'palace', x: 40.5, y: 40.5 }], { type: 'defence', snacks: 5, waves: waves, objectives: [{ type: 'protect' }, { type: 'surviveWaves' }] });
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 3, god: true });
    var banners = [], warns = [], u1 = listen('banner', st, banners), u2 = listen('raidWarning', st, warns);
    stepN(st, 60 * 3);
    u1(); u2();
    t.ok(banners.some(function (b) { return b.text === 'From all sides!'; }), 'wave banner');
    t.eq(warns.length, 8, 'eight warnings, one per side');
    var sides = {}; warns.forEach(function (w) { sides[w.side] = 1; });
    t.eq(Object.keys(sides).length, 8, 'all eight sides');
  });

  // ---------------------------------------------------------------- 2. hideouts
  // a deliberately stubborn custom invader: its own perceive keeps choosing hero 0, its update chases and pounces
  SQ.enemies.register('gate.stubborn', { name: 'Stubborn', sprite: 'enemy.cub', hp: 50, speed: 3, sight: 30,
    perceive: function (st, e) { e.tgt = { k: 'hero', i: 0 }; },
    update: function (st, e, dt) { var h = e.tgt && e.tgt.k === 'hero' ? st.heroes[e.tgt.i] : null; if (h) { SQ.ai.chase(st, e, h, 1); SQ.ai.melee(st, e, h, null); } else SQ.ai.wander(st, e, 0.3); } });

  t.test('gate: every invader type drops a hero who hides, cannot hurt them, and the den shields, heals and times out', function () {
    var types = SQ.enemies.ids().filter(function (k) { return k.indexOf('gate.') !== 0 || k === 'gate.stubborn'; });
    var id = t.map([
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................',
      '........................'
    ], [{ type: 'hideout', x: 8.5, y: 6.5 }]);
    types.forEach(function (tp) {
      var st = sim.create({ mission: id, players: 1, difficulty: 'wild', seed: 5 }); clearSpawns(st);
      var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0], h = st.heroes[0];
      h.x = 13.5; h.y = 6.5; h.hearts = 1;
      var e = sim.spawnEnemy(st, tp, 17.5, 6.5, { hunt: true });
      e.atkCd = 99;
      stepN(st, 30);
      t.ok(e.tgt && e.tgt.k === 'hero', tp + ': chasing the hero first');
      var lost = [], hurt = [], u1 = listen('enemyLost', st, lost), u2 = listen('heroHurt', st, hurt);
      h.x = den.x; h.y = den.y; e.atkCd = 0;
      stepN(st, 20);
      t.ok(h.hidden === den.id, tp + ': hero hidden');
      t.ok(!(e.tgt && e.tgt.k === 'hero'), tp + ': invader dropped the hero');
      t.ok(lost.length >= 1 && lost[0].enemy === e, tp + ': enemyLost event (question mark)');
      // keep the invader right beside the den for 4 s: no harm can come through
      for (var k = 0; k < 240; k++) {
        if (m.dist(e.x, e.y, den.x, den.y) > 2.2) { e.x = den.x + 1.6; e.y = den.y; }
        sim.step(st, []);
        t.ok(!(e.tgt && e.tgt.k === 'hero' && e.tgt.i === 0) || !h.hidden, tp + ': never re-targets a hidden hero');
      }
      t.eq(hurt.length, 0, tp + ': a hidden hero is never hurt');
      t.ok(h.hearts >= 2, tp + ': healed while hiding (' + h.hearts + ')');
      u1(); u2();
    });
  });

  t.test('gate: den shelter ring, falling leaves, regrowth, firing reveals, both heroes fit, splash and lobs are blocked', function () {
    var id = t.map(['....................', '....................', '....................', '....................', '....................', '....................',
      '....................', '....................', '....................', '....................'], [{ type: 'hideout', x: 6.5, y: 5.5 }]);
    var st = sim.create({ mission: id, players: 2, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0], a = st.heroes[0], b = st.heroes[1];
    var ev = { shelter: [], bare: [], regrow: [], hide: [], reveal: [], heal: [] };
    var offs = [listen('denShelter', st, ev.shelter), listen('denBare', st, ev.bare), listen('denRegrow', st, ev.regrow), listen('heroHide', st, ev.hide), listen('heroReveal', st, ev.reveal), listen('heroHeal', st, ev.heal)];
    a.x = den.x - 0.3; a.y = den.y; b.x = den.x + 0.3; b.y = den.y; a.hearts = 1; b.hearts = 1;
    stepN(st, 3);
    t.ok(a.hidden && b.hidden, 'both heroes fit in one den'); t.eq(ev.shelter.length, 1); t.eq(den.den, 'shelter');
    t.ok(m.dist(a.x, a.y, b.x, b.y) > 0.3, 'heroes do not stand inside each other');
    // enemy splash and a lob onto the den do nothing
    var hurt = [], u = listen('heroHurt', st, hurt);
    sim.splash(st, den.x, den.y, 2, 1, { team: 'enemy' });
    var e = sim.spawnEnemy(st, 'cub', den.x + 4, den.y, {}); e.perT = 1e9; e.speed = 0;
    SQ.ai.lobAt(st, e, den.x, den.y, { splash: 1 });
    stepN(st, 120);
    u(); t.eq(hurt.length, 0, 'splash and lobs on a sheltering den hurt nobody');
    t.ok(den.left < SQ.tune.hideout.shelter - 1.5 && den.left > 0, 'shelter ring counts down (' + den.left.toFixed(2) + ' s left)');
    stepN(st, Math.ceil(den.left * 60) + 2);
    t.eq(den.den, 'bare', 'leaves fall after ~6 s'); t.ok(!a.hidden && !b.hidden, 'both revealed');
    t.ok(ev.reveal.every(function (r) { return r.reason === 'leaves'; }), 'reason: leaves');
    t.ok(ev.heal.length >= 2, 'about one heart per 3 s each (' + ev.heal.length + ' heals)');
    a.x = den.x - 3; b.x = den.x + 3; // step out while the leaves regrow
    stepN(st, 60 * 11);
    t.eq(den.den, 'bare', 'still regrowing at 11 s');
    stepN(st, 60 * 1 + 10);
    t.eq(den.den, 'ready', 'regrown after ~12 s'); t.eq(ev.regrow.length, 1);
    // firing from inside ends hiding at once, and a hero who fired cannot re-hide without stepping out
    a.x = den.x; a.y = den.y; stepN(st, 2); t.ok(a.hidden, 'hidden again');
    sim.step(st, [{ fire: true }, {}]);
    t.ok(!a.hidden, 'firing revealed at once'); t.eq(ev.reveal[ev.reveal.length - 1].reason, 'fire');
    stepN(st, 30); t.ok(!a.hidden, 'no instant re-hide while still standing there');
    offs.forEach(function (f) { f(); });
  });

  // ---------------------------------------------------------------- 3. exploring
  t.test('gate: exploration is tracked per tile around the heroes; secrets are found once and reach the result', function () {
    var rows = []; for (var j = 0; j < 40; j++) rows.push(new Array(41).join('.'));
    var id = t.map(rows, [{ type: 'heroStart', x: 5.5, y: 5.5 }, { type: 'secret', name: 'a', x: 30.5, y: 30.5, r: 1.5 }, { type: 'secret', name: 'b', x: 5.5, y: 35.5, r: 1.5 },
      { type: 'secret', name: 'c', x: 35.5, y: 5.5, r: 1.5 }], { objectives: [{ type: 'custom', check: function (s) { return s.t > 3; } }] });
    var st = sim.create({ mission: id, players: 1, difficulty: 'chill', seed: 1 }); clearSpawns(st);
    var R = SQ.tune.explore.radius, ex = st.explored, w = st.map.w;
    t.eq(st.secrets.total, 3); t.eq(st.secrets.found, 0);
    t.ok(ex[5 * w + 5] === 1 && ex[5 * w + 5 + R - 1] === 1, 'tiles near the start are explored');
    t.ok(ex[30 * w + 30] === 0 && ex[5 * w + 5 + R + 2] === 0, 'far tiles are not');
    var v0 = st.exploreVersion, c0 = st.exploredCount, found = [], u = listen('secretFound', st, found);
    var h = st.heroes[0]; h.x = 30.5; h.y = 29; stepN(st, 20);
    t.ok(st.exploreVersion > v0 && st.exploredCount > c0, 'exploring bumps the version and the count');
    var cnt = 0; for (var k = 0; k < ex.length; k++) cnt += ex[k];
    t.eq(cnt, st.exploredCount, 'count matches the per-tile array');
    h.x = 30.5; h.y = 30.5; stepN(st, 20); stepN(st, 20);
    t.eq(found.length, 1, 'secret found exactly once'); t.eq(found[0].found, 1); t.eq(found[0].total, 3);
    // a retry from the checkpoint keeps what was explored and found
    var cnt0 = st.exploredCount; sim.checkpoint(st); h.x = 35.5; h.y = 5.5; stepN(st, 20);
    t.eq(st.secrets.found, 2, 'second secret');
    sim.retryCheckpoint(st, 'test');
    t.eq(st.secrets.found, 2, 'secrets survive a retry'); t.ok(st.exploredCount > cnt0, 'explored tiles survive a retry');
    stepN(st, 200);
    u();
    t.ok(st.result && st.result.win, 'won');
    t.eq(st.result.secretsFound, 2); t.eq(st.result.secretsTotal, 3);
    t.ok(st.result.explored > 0 && st.result.explored < 1, 'explored fraction in the result');
  });

  // ---------------------------------------------------------------- 4. power-ups and blaster levels
  t.test('gate: blaster levels 1-3 grow every weapon; level 3 doubles the shots; all four power-ups work and time out', function () {
    var id = t.map(['..............................', '..............................', '..............................', '..............................',
      '..............................', '..............................', '..............................', '..............................'], [{ type: 'heroStart', x: 3.5, y: 4.5 }]);
    var weapons = ['orange', 'triple', 'rapid', 'lobber', 'bouncer'].filter(function (w) { return SQ.weapons.has(w); });
    t.eq(weapons.length, 5, 'base weapon and four crate weapons registered');
    weapons.forEach(function (wid) {
      var prev = null;
      [1, 2, 3].forEach(function (lvl) {
        var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st);
        var h = st.heroes[0]; h.level = lvl; if (wid !== 'orange') { h.weapon = wid; h.weaponT = 99; }
        sim.step(st, [{ fire: true, aimX: 20, aimY: 4.5 }]);
        var ps = st.projectiles.filter(function (p) { return p.team === 'hero'; });
        var st2 = sim.weaponStats(st, h, wid);
        var cur = { n: ps.length, r: ps[0].r, dmg: ps[0].dmg, speed: st2.speed, rate: st2.rate, splash: st2.splash };
        t.ok(cur.n >= 1, wid + ' L' + lvl + ' fires');
        if (prev) {
          t.ok(cur.r > prev.r && cur.dmg > prev.dmg && cur.speed > prev.speed && cur.rate > prev.rate, wid + ' L' + lvl + ' is bigger, stronger, faster');
          if (wid === 'lobber') t.ok(cur.splash > prev.splash, 'lobber splash grows');
        }
        if (lvl === 3) t.ok(cur.n >= 2 * (prev ? prevN[wid] : 1) || cur.n === prevN[wid] + 2, wid + ' L3 doubles the shots (' + prevN[wid] + ' -> ' + cur.n + ')');
        if (lvl === 1) prevN[wid] = cur.n;
        prev = cur;
      });
    });
    // power pickup raises the level, dizzy costs one
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    var h = st.heroes[0], evs = [], offs = ['levelUp', 'levelDown', 'powerUp', 'powerEnd'].map(function (n) { return listen(n, st, evs); });
    sim.spawnPickup(st, 'power', h.x, h.y, {}); stepN(st, 2); t.eq(h.level, 2, 'power -> level 2');
    sim.spawnPickup(st, 'power', h.x, h.y, {}); stepN(st, 2); t.eq(h.level, 3, 'power -> level 3');
    h.hearts = 1; h.hurtT = 0; sim.damage(st, h, 1, { team: 'enemy', x: h.x + 1, y: h.y });
    t.ok(h.dizzy && h.level === 2, 'going dizzy costs one level');
    // shield soaks hits for ~8 s
    var s2 = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(s2);
    var g = s2.heroes[0], hearts = g.hearts;
    sim.spawnPickup(s2, 'shield', g.x, g.y, {}); stepN(s2, 2);
    t.ok(!sim.damage(s2, g, 1, { team: 'enemy', x: g.x + 1, y: g.y }) && g.hearts === hearts, 'shield soaks a hit');
    stepN(s2, 60 * 7); t.ok(g.status.shield > 0, 'shield still up at 7 s');
    stepN(s2, 60 * 1.2); t.eq(g.status.shield, 0, 'shield gone after ~8 s');
    g.hurtT = 0; t.ok(sim.damage(s2, g, 1, { team: 'enemy', x: g.x + 1, y: g.y }), 'hits land again');
    // zoom ~8 s, magnet ~12 s pulls oranges AND other pickups from far away
    var s3 = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(s3);
    var z = s3.heroes[0];
    sim.spawnPickup(s3, 'zoom', z.x, z.y, {}); sim.spawnPickup(s3, 'magnet', z.x, z.y, {}); stepN(s3, 2);
    t.ok(z.status.zoom > 7 && z.status.magnet > 11, 'zoom and magnet on');
    var far = [sim.spawnPickup(s3, 'orange', z.x + 8, z.y, {}), sim.spawnPickup(s3, 'heart', z.x + 7, z.y + 2, {}), sim.spawnPickup(s3, 'bomb', z.x + 7.5, z.y - 2, {})];
    z.hearts = z.maxHearts - 1; var o0 = s3.oranges, b0 = z.specials;
    stepN(s3, 120);
    t.ok(far.every(function (p) { return p.dead; }) && s3.oranges === o0 + 1 && z.specials === b0 + 1 && z.hearts === z.maxHearts, 'magnet pulled an orange, a heart and a bomb from ~8 tiles');
    stepN(s3, 60 * 7); t.eq(z.status.zoom, 0, 'zoom over after ~8 s');
    stepN(s3, 60 * 3); t.eq(z.status.magnet, 0, 'magnet over after ~12 s');
    t.ok(evs.length >= 5, 'levelUp / levelDown / powerUp / powerEnd events (' + evs.length + ')');
    offs.forEach(function (f) { f(); });
  });
  var prevN = {};

  // ---------------------------------------------------------------- 5. hooks the lanes need
  t.test('gate: custom projectile behaviours (boomerang crown) and shockwave rings', function () {
    var id = t.map(['..................', '..................', '..................', '..................', '..................', '..................',
      '..................', '..................'], [{ type: 'heroStart', x: 3.5, y: 4.5 }]);
    SQ.projectiles.register('gate.boomerang', {
      update: function (st, p, dt) { // fly out, then home back to the owner
        if (p.age > 0.5) { var o = sim.find(st, p.owner); if (o) { var a = Math.atan2(o.y - p.y, o.x - p.x), sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; if (m.dist(o.x, o.y, p.x, p.y) < 0.4) { p.dead = true; p.vars.home = true; return true; } } }
        return false;
      },
      onHit: function (st, p, target) { p.vars.hits = (p.vars.hits || 0) + 1; sim.damage(st, target, 1, { team: p.team, x: p.x, y: p.y }); return true; } // keeps flying
    });
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    var boss = sim.spawnEnemy(st, 'cub', 12.5, 4.5, {}); boss.speed = 0; boss.perT = 1e9; boss.hp = 99;
    var h = st.heroes[0]; h.x = 8.5; h.y = 4.5;
    var p = sim.spawnProjectile(st, { team: 'enemy', owner: boss.id, ownerKind: 'enemy', behave: 'gate.boomerang', art: 'enemy.king', anim: 'crown', x: boss.x - 0.5, y: boss.y, z: 0.6, angle: Math.PI, speed: 8, life: 4, r: 0.3 });
    var hearts = h.hearts;
    stepN(st, 120);
    t.ok(p.vars.hits >= 1 && h.hearts < hearts, 'crown hit the hero on the way');
    t.ok(p.vars.home && p.dead, 'and came back to the thrower');
    t.eq(p.art, 'enemy.king', 'art id travels with the projectile for the renderer');
    // shockwave ring: hits once, a roll dodges it, a den shelters
    var st2 = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st2);
    var g = st2.heroes[0]; g.x = 8.5; g.y = 4.5; var hh = g.hearts, hurt = [], u = listen('heroHurt', st2, hurt);
    var tg = sim.shockwave(st2, { x: 4.5, y: 4.5, r0: 0.5, r1: 7, speed: 6 });
    t.eq(tg.shape, 'ring');
    stepN(st2, 90);
    t.eq(hurt.length, 1, 'the ring hit the hero exactly once'); t.ok(tg.dead && tg.r === 7, 'ring expanded to r1 and ended');
    g.hurtT = 0; g.x = 8.5;
    sim.shockwave(st2, { x: 4.5, y: 4.5, r0: 0.5, r1: 7, speed: 6 });
    stepN(st2, 22); sim.step(st2, [{ roll: true, mx: -1, my: -1 }]); stepN(st2, 70); // roll inward, through the band
    u();
    t.eq(hurt.length, 1, 'rolling through the ring dodges it (' + hurt.length + ')');
  });

  t.test('gate: a hero who hides mid-pounce is not hit; invaders keep the palace under attack in defence when they lose the heroes', function () {
    var id = t.map(['....................', '....................', '....................', '....................', '....................', '....................',
      '....................', '....................', '....................', '....................'], [{ type: 'hideout', x: 6.5, y: 5.5 }, { type: 'palace', x: 16, y: 5 }],
    { type: 'defence', snacks: 5, objectives: [{ type: 'protect' }, { type: 'custom', check: function () { return false; } }] });
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1 }); clearSpawns(st);
    var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0], h = st.heroes[0];
    h.x = den.x + 1.3; h.y = den.y;
    var e = sim.spawnEnemy(st, 'cub', den.x + 2.2, den.y, {}); e.atkCd = 0; e.tgt = { k: 'hero', i: 0 };
    var hurt = [], u = listen('heroHurt', st, hurt);
    for (var k = 0; k < 120 && e.mode !== 'windup'; k++) sim.step(st, []);
    t.eq(e.mode, 'windup', 'pounce wound up');
    h.x = den.x; h.y = den.y; stepN(st, 60);
    t.eq(hurt.length, 0, 'the pounce missed the hidden hero');
    stepN(st, 60 * 4);
    t.ok(e.tgt && e.tgt.k === 'palace', 'having lost the hero, the invader turns on the palace');
    u();
  });

  t.test('gate: every event in state.events carries its own name as type, and every emitted name is documented in core.js', function () {
    var doc = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'core.js'), 'utf8');
    doc = doc.slice(doc.indexOf(' EVENTS (payload fields'), doc.indexOf('Full SQ.sim / SQ.ai API'));
    var seen = {}, mismatch = [];
    var w = SQ.events.on('*', function (name, payload, s) { seen[name] = 1; });
    ['core.picnic', 'core.grove'].forEach(function (mid) {
      var st = sim.create({ mission: mid, players: 2, difficulty: 'wild', seed: 8, demo: true, spawn: 'cub:3' });
      var first = st.events.slice();
      while (!st.result && st.t < 300) {
        sim.step(st, []);
        st.events.forEach(function (ev) { if (!seen[ev.type]) mismatch.push(ev.type); });
      }
      first.forEach(function (ev) { if (!seen[ev.type]) mismatch.push(ev.type); });
      sim.shockwave(st, { x: 5, y: 5 }); sim.step(st, []);
    });
    SQ.events.off('*', w);
    t.eq(mismatch.length, 0, 'state.events types that were never emitted under that name: ' + mismatch.slice(0, 5));
    var undocumented = Object.keys(seen).filter(function (n) { return !new RegExp('\\b' + n + ' \\{').test(doc); });
    t.eq(undocumented.length, 0, 'events emitted but not documented in core.js EVENTS: ' + undocumented.join(', '));
  });

  // ---------------------------------------------------------------- 6. a reduced soak (the full 300-game soak is in the gate report)
  t.test('gate: soak - bots play the fixture missions; no walls, NaN, stuck invaders or leaking projectiles', function () {
    var runs = t.quick ? 6 : 24, n = 0, worst = 0, steps = 0, total = 0;
    ['core.picnic', 'core.grove'].forEach(function (mid) {
      for (var s = 0; s < runs / 2; s++) {
        var diff = ['chill', 'brave', 'wild'][s % 3], players = 1 + (s % 2);
        var st = sim.create({ mission: mid, players: players, difficulty: diff, seed: 500 + s, demo: true });
        var track = {}, stuck = [];
        while (!st.result && st.t < 600) {
          var t0 = process.hrtime.bigint();
          sim.step(st, []);
          var dt = Number(process.hrtime.bigint() - t0) / 1e6; total += dt; steps++; if (dt > worst) worst = dt;
          if (st.frame % 60 === 0) {
            var bad = t.checkState(st); t.ok(!bad.length, mid + ' ' + diff + ' seed ' + s + ': ' + bad.slice(0, 2).join('; '));
            t.ok(st.projectiles.length < 400, 'projectiles bounded (' + st.projectiles.length + ')');
            st.projectiles.forEach(function (p) { t.ok(p.age <= p.life + 0.6, 'projectile outlived its life'); });
            st.enemies.forEach(function (e) {
              if (e.dizzy || e.spawnT > 0) return;
              var tr = track[e.id] || (track[e.id] = { x: e.x, y: e.y, t: st.t, moved: 0 });
              tr.moved += m.dist(tr.x, tr.y, e.x, e.y); tr.x = e.x; tr.y = e.y;
              if (st.t - tr.t >= 8) { if (tr.moved < 0.5 && e.tgt) stuck.push(e.type + '#' + e.id + ' at ' + e.x.toFixed(1) + ',' + e.y.toFixed(1)); tr.t = st.t; tr.moved = 0; }
            });
          }
        }
        t.ok(st.result, mid + ' ' + diff + ' seed ' + s + ' ended');
        if (diff === 'chill') t.ok(st.result.win, mid + ' chill seed ' + s + ' won');
        t.ok(!stuck.length, mid + ' seed ' + s + ': invaders stuck with a target: ' + stuck.slice(0, 3).join('; '));
        n++;
      }
    });
    t.log(n + ' games, avg step ' + (total / steps).toFixed(3) + ' ms, worst ' + worst.toFixed(2) + ' ms');
    t.ok(total / steps < 1, 'average step under 1 ms');
  });
})();
