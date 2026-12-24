/* Invaders lane tests: every invader type and hostile structure in staged scenes, the group rules, the boss, a
   soak, and the tuning tables (bots vs each type, and the boss fight on every difficulty).
   Run: node orange-squad/dev/test.js --file=enemies   (add --quick for fewer seeds) */
module.exports = function (t) {
  var sim = SQ.sim, MAP = SQ.map, MASK = SQ.MASK, m = SQ.m, TU = SQ.tune.invaders;

  function open(w, h, extra) { var rows = []; for (var j = 0; j < h; j++) { var r = ''; for (var i = 0; i < w; i++) r += (extra && extra(i, j)) || '.'; rows.push(r); } return rows; }
  function clearSpawns(st) { st.spawnQueue.length = 0; st.raids.length = 0; st.mission.nextRaidT = Infinity; }
  function stepN(st, n, inp) { for (var i = 0; i < n; i++) sim.step(st, typeof inp === 'function' ? inp(st, i) : (inp || [])); }
  function listen(name, st, out) { var f = SQ.events.on(name, function (ev, s) { if (s === st) out.push(ev); }); return function () { SQ.events.off(name, f); }; }
  function make(rows, objects, extra, cfg) {
    var id = t.map(rows, objects, extra);
    var st = sim.create(Object.assign({ mission: id, players: 1, difficulty: 'brave', seed: 3 }, cfg || {}));
    clearSpawns(st); return st;
  }
  function lanes(st, owner) { return st.telegraphs.filter(function (g) { return g.owner === owner && !g.dead; }); }

  // ---------------------------------------------------------------- registry
  t.test('invaders: every bible id is registered, with art anims for every state the behaviours use', function () {
    ['cub', 'sprinter', 'bruiser', 'slinger', 'king'].forEach(function (id) { t.ok(SQ.enemies.has(id), 'enemy ' + id); t.eq(SQ.enemies.get(id).sprite, 'enemy.' + id); });
    ['portal', 'tent', 'cannon', 'crate', 'fence'].forEach(function (id) { t.ok(SQ.structures.has(id), 'structure ' + id); });
    t.ok(SQ.projectiles.has('crown'), 'crown boomerang behaviour');
    t.ok(SQ.enemies.get('king').boss, 'the king is the boss');
    var need = { cub: ['run', 'attack', 'dizzy'], sprinter: ['run', 'attack', 'dizzy'], bruiser: ['run', 'charge', 'dizzy'], slinger: ['run', 'attack', 'dizzy'], king: ['idle', 'run', 'roar', 'charge', 'dizzy'] };
    var art = {}; (SQ.artQueue || []).forEach(function (a) { if (!art[a.id] || (a.priority || 0) > (art[a.id].priority || 0)) art[a.id] = a; });
    Object.keys(need).forEach(function (id) {
      var a = art['enemy.' + id];
      if (!a) { t.log('(no art entry for enemy.' + id + ' in this run)'); return; }
      need[id].forEach(function (an) { t.ok(a.anims && a.anims[an], 'enemy.' + id + ' has anim ' + an); });
    });
  });

  // ---------------------------------------------------------------- cub
  t.test('cub: the pounce shows a red lane first, lands on a hero who stays, misses one who steps off', function () {
    [true, false].forEach(function (stay) {
      var st = make(open(20, 12), [{ type: 'heroStart', x: 5.5, y: 6.5 }]);
      var h = st.heroes[0], e = sim.spawnEnemy(st, 'cub', 8, 6.5, {}); e.atkCd = 0;
      var warn = [], pounce = [], hurt = [], u = [listen('pounceWarn', st, warn), listen('pounce', st, pounce), listen('heroHurt', st, hurt)];
      for (var k = 0; k < 120 && e.mode !== 'windup'; k++) sim.step(st, []);
      t.eq(e.mode, 'windup', 'crouched');
      t.eq(warn.length, 1, 'pounceWarn');
      var ln = lanes(st, e.id);
      t.ok(ln.length === 1 && ln[0].shape === 'line' && ln[0].tag === 'pounce', 'a red lane on the ground');
      t.near(ln[0].total, TU.cub.windup * st.diff.telegraph, 1e-6, 'lane lasts the whole wind-up');
      var lx = ln[0].x2, ly = ln[0].y2;
      if (!stay) { h.y += 1.6; }
      stepN(st, 60);
      t.eq(pounce.length, 1, 'leapt');
      if (stay) t.eq(hurt.length, 1, 'a hero who stays on the lane is hit');
      else { t.eq(hurt.length, 0, 'a hero who steps off the lane is safe'); t.ok(m.dist(e.x, e.y, lx, ly) < 0.6, 'landed where the lane ended (' + m.dist(e.x, e.y, lx, ly).toFixed(2) + ')'); }
      t.ok(e.mode === 'recover' || e.mode === 'run', 'sits panting after the leap (' + e.mode + ')');
      t.eq(lanes(st, e.id).length, 0, 'lane gone');
      u.forEach(function (f) { f(); });
    });
    // the wind-up is longer on chill
    var c = make(open(20, 12), [{ type: 'heroStart', x: 5.5, y: 6.5 }], null, { difficulty: 'chill' });
    var e2 = sim.spawnEnemy(c, 'cub', 7.6, 6.5, {}); e2.atkCd = 0;
    for (var k = 0; k < 120 && e2.mode !== 'windup'; k++) sim.step(c, []);
    t.ok(e2.modeT > TU.cub.windup * 1.4, 'chill wind-up ' + e2.modeT.toFixed(2) + ' s');
  });

  t.test('group rule: never more than diff.maxAttackers invaders attack one hero at once; the rest circle and wait', function () {
    [['chill', 2], ['brave', 4]].forEach(function (pair) {
      var st = make(open(26, 26), [{ type: 'heroStart', x: 13, y: 13 }], null, { difficulty: pair[0], god: true });
      var h = st.heroes[0];
      var types = ['cub', 'cub', 'cub', 'sprinter', 'cub', 'bruiser', 'cub', 'cub', 'sprinter', 'cub'];
      types.forEach(function (tp, k) { var a = k / types.length * Math.PI * 2; var e = sim.spawnEnemy(st, tp, 13 + Math.cos(a) * 4, 13 + Math.sin(a) * 4, { hunt: true }); e.atkCd = 0; });
      var worst = 0, attacks = 0, moved = 0, last = st.enemies.map(function (e) { return [e.x, e.y]; });
      for (var k = 0; k < 60 * 12; k++) {
        sim.step(st, [{ mx: Math.sin(k / 50) * 0.6, my: Math.cos(k / 70) * 0.6 }]);
        var n = st.enemies.filter(function (e) { return !e.dizzy && (e.mode === 'windup' || e.mode === 'lunge' || e.mode === 'charge') && e.vars.atk === 0; }).length;
        worst = Math.max(worst, n);
        if (k % 60 === 0) { st.enemies.forEach(function (e, i) { if (last[i] && m.dist(e.x, e.y, last[i][0], last[i][1]) > 0.2) moved++; }); last = st.enemies.map(function (e) { return [e.x, e.y]; }); }
      }
      var pw = 0; st.enemies.forEach(function (e) { pw += e.vars.lastAtk != null ? 1 : 0; });
      t.log(pair[0] + ': at most ' + worst + ' attacking at once (cap ' + pair[1] + '), ' + pw + '/' + st.enemies.length + ' got a turn');
      t.ok(worst <= pair[1], pair[0] + ': cap holds (' + worst + ')');
      t.ok(worst >= 1 && pw >= 3, pair[0] + ': and they do take turns');
      t.ok(moved > st.enemies.length * 4, 'the waiting ones keep moving (' + moved + ')');
      attacks++;
    });
  });

  // ---------------------------------------------------------------- sprinter
  t.test('sprinter: in defence it runs for the snacks, zigzags off to the portal, drops the snack when hit; unhit it escapes', function () {
    function scene(hitIt) {
      var id = t.map(open(30, 14), [{ type: 'palace', x: 20, y: 7 }, { type: 'portal', x: 3.5, y: 7 }, { type: 'heroStart', x: 27.5, y: 12.5 }],
        { type: 'defence', snacks: 5, objectives: [{ type: 'protect' }, { type: 'custom', check: function () { return false; } }] });
      var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 2 }); clearSpawns(st);
      st.mission.phase = 'play'; st.mission.waveState = 'done'; st.mission.waves = 0;
      var h = st.heroes[0], e = sim.spawnEnemy(st, 'sprinter', 9, 7, {});
      var ev = { stolen: [], dropped: [], lost: [] }, u = [listen('snackStolen', st, ev.stolen), listen('snackDropped', st, ev.dropped), listen('snackLost', st, ev.lost)];
      var side = [];
      for (var k = 0; k < 600 && !ev.stolen.length; k++) { sim.step(st, []); if (e.x > 11 && e.x < 16) side.push(e.y); }
      t.ok(ev.stolen.length === 1 && e.carry === 1, 'grabbed a snack (' + (k / 60).toFixed(1) + ' s)');
      var lo = Math.min.apply(null, side), hi = Math.max.apply(null, side);
      t.ok(hi - lo > 0.35, 'zigzagged on the way in (' + (hi - lo).toFixed(2) + ' tiles side to side)');
      var x0 = e.x; stepN(st, 40);
      t.ok(e.x < x0 - 1.5, 'runs off toward the portal with it');
      var spd = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
      t.ok(spd < e.speed * 0.95, 'slower while carrying (' + spd.toFixed(2) + ' < ' + e.speed.toFixed(2) + ')');
      if (hitIt) {
        sim.damage(st, e, 0.5, { team: 'hero', x: e.x + 1, y: e.y });
        t.eq(ev.dropped.length, 1, 'dropped on a hit'); t.eq(e.carry, 0);
        var ex = e.x; stepN(st, 30);
        t.ok(st.snacks.dropped === 1 && st.pickups.some(function (p) { return p.type === 'snack'; }), 'the snack lies on the ground');
        t.ok(st.events.length >= 0 && m.dist(e.x, e.y, h.x, h.y) > 3, 'scampered');
      } else {
        stepN(st, 60 * 8);
        t.eq(ev.lost.length, 1, 'escaped through the portal with it');
        t.eq(st.snacks.lost, 1);
      }
      u.forEach(function (f) { f(); });
    }
    scene(true); scene(false);
  });

  t.test('sprinter: in assault it plays hit-and-run (dart in, swipe, dart out)', function () {
    var st = make(open(26, 20), [{ type: 'heroStart', x: 13, y: 10 }], null, { god: true });
    var h = st.heroes[0], e = sim.spawnEnemy(st, 'sprinter', 19, 10, { hunt: true }); e.atkCd = 0;
    var pounce = [], u = listen('pounce', st, pounce), far = 0, near = 0;
    for (var k = 0; k < 60 * 10; k++) { sim.step(st, []); var d = m.dist(e.x, e.y, h.x, h.y); if (d < 1.6) near++; if (d > 3.2) far++; }
    u();
    t.ok(pounce.length >= 3, 'swiped repeatedly (' + pounce.length + ')');
    t.ok(far > 60 && near > 10, 'in and out (' + near + ' frames close, ' + far + ' far)');
  });

  // ---------------------------------------------------------------- bruiser
  t.test('bruiser: lines up with a long lane, charges, is stunned on a wall and takes double damage; a hero who steps aside is safe', function () {
    var rows = open(26, 14, function (i, j) { return i === 5 && j > 2 && j < 12 ? '#' : null; });
    // 1) hero between the bruiser and a rock wall: the bruiser tracks, charges, hits the hero, bonks the wall
    var st = make(rows, [{ type: 'heroStart', x: 9, y: 7.5 }]);
    var h = st.heroes[0], e = sim.spawnEnemy(st, 'bruiser', 15, 7.5, {}); e.atkCd = 0;
    var hurt = [], u = listen('heroHurt', st, hurt);
    for (var k = 0; k < 120 && e.mode !== 'windup'; k++) sim.step(st, []);
    t.eq(e.mode, 'windup', 'winding up'); t.eq(e.vars.ak, 'charge');
    var ln = lanes(st, e.id)[0];
    t.ok(ln && ln.shape === 'line' && ln.tag === 'charge', 'charge lane on the ground');
    t.ok(ln.total >= 1.0, 'a long telegraph on brave (' + ln.total.toFixed(2) + ' s)');
    t.ok(m.dist(ln.x, ln.y, ln.x2, ln.y2) > 5, 'the lane runs the whole way (' + m.dist(ln.x, ln.y, ln.x2, ln.y2).toFixed(1) + ' tiles)');
    // hero sidesteps during the tracking part: the lane follows
    h.y = 8.6; stepN(st, 8);
    t.ok(Math.abs(ln.y2 - ln.y - (8.6 - 7.5) / (15 - 9) * (ln.x2 - ln.x)) < 0.6 || ln.y2 > 7.6, 'the lane turned to follow the hero while lining up');
    for (k = 0; k < 200 && e.stunT <= 0; k++) sim.step(st, []);
    t.eq(hurt.length, 1, 'the hero on the lane was bowled over');
    t.ok(e.stunT > 0, 'stunned by the wall');
    var hp = e.hp; sim.damage(st, e, 1, { team: 'hero', x: e.x + 1, y: e.y });
    t.near(hp - e.hp, TU.bruiser.stunMul, 1e-9, 'double damage while stunned');
    u();
    // 2) a hero who steps off the lane after it locks is safe
    var s2 = make(rows, [{ type: 'heroStart', x: 9, y: 7.5 }]);
    var g = s2.heroes[0], b = sim.spawnEnemy(s2, 'bruiser', 15, 7.5, {}); b.atkCd = 0;
    var hurt2 = [], u2 = listen('heroHurt', s2, hurt2);
    for (k = 0; k < 120 && !(b.mode === 'windup' && b.modeT < b.vars.wind * (1 - TU.bruiser.track) - 0.05); k++) sim.step(s2, []);
    g.y += 2.2;
    for (k = 0; k < 200 && b.mode !== 'run'; k++) sim.step(s2, []);
    u2();
    t.eq(hurt2.length, 0, 'stepping aside after the lane locks is safe');
    t.ok(b.x < 9, 'it charged on past (x ' + b.x.toFixed(1) + ')');
  });

  // ---------------------------------------------------------------- slinger
  t.test('slinger: keeps its distance, backs away when approached, and its acorn lands exactly on the marked ring', function () {
    var st = make(open(30, 16), [{ type: 'heroStart', x: 8, y: 8 }]);
    var h = st.heroes[0], e = sim.spawnEnemy(st, 'slinger', 14, 8, {}); e.atkCd = 0;
    var lands = [], hurt = [], u = [listen('projLand', st, lands), listen('heroHurt', st, hurt)];
    var lob = null;
    for (var k = 0; k < 240 && !lob; k++) { sim.step(st, []); lob = st.projectiles.filter(function (p) { return p.team === 'enemy' && p.mode === 'lob'; })[0]; }
    t.ok(lob, 'lobbed an acorn'); t.ok(lob.mark, 'its landing spot is marked');
    t.ok(m.dist(lob.tx, lob.ty, h.x, h.y) < 0.3, 'aimed where the hero stands');
    var tx = lob.tx, ty = lob.ty;
    t.ok(lob.flight >= 1.0, 'slow (' + lob.flight.toFixed(2) + ' s in the air)');
    stepN(st, Math.ceil(lob.flight * 60) + 2);
    var l = lands.filter(function (ev) { return ev.p === lob; })[0];
    t.ok(l && m.dist(l.x, l.y, tx, ty) < 1e-6, 'landed exactly on its marker');
    t.eq(hurt.length, 1, 'a hero who stays on the mark is hit');
    // brave: a quick follow-up acorn lands where the hero was running to, with its own marker
    var all = st.projectiles.filter(function (p) { return p.team === 'enemy' && p.mode === 'lob'; });
    t.ok(lands.length + all.length >= 2, 'brave throws a follow-up acorn (' + (lands.length + all.length) + ')');
    // chill: one acorn per throw; a hero who walks off the mark is safe
    var c = make(open(30, 16), [{ type: 'heroStart', x: 8, y: 8 }], null, { difficulty: 'chill' });
    var ch = c.heroes[0], cs = sim.spawnEnemy(c, 'slinger', 14, 8, {}); cs.atkCd = 0;
    var churt = [], uc = listen('heroHurt', c, churt), lob2 = null;
    for (k = 0; k < 400 && !lob2; k++) { sim.step(c, []); lob2 = c.projectiles.filter(function (p) { return p.team === 'enemy' && p.mode === 'lob'; })[0]; }
    t.ok(lob2 && lob2.flight >= TU.slinger.flight * 1.2, 'an acorn, slower on chill (' + (lob2 && lob2.flight.toFixed(2)) + ' s)');
    stepN(c, Math.ceil(lob2.flight * 60) + 30, [{ mx: 0, my: 1 }]);
    t.eq(churt.length, 0, 'walking off the mark dodges it');
    t.eq(c.projectiles.filter(function (p) { return p.team === 'enemy'; }).length, 0, 'no follow-up acorn on chill');
    uc();
    // backs away when approached
    var s2 = make(open(30, 16), [{ type: 'heroStart', x: 8, y: 8 }], null, { god: true });
    var g = s2.heroes[0], sl = sim.spawnEnemy(s2, 'slinger', 13, 8, {}); sl.atkCd = 99;
    stepN(s2, 30);
    var dists = [];
    for (k = 0; k < 240; k++) { var dx = sl.x - g.x, dy = sl.y - g.y, dl = Math.sqrt(dx * dx + dy * dy); var sd = m.worldToScreenDir(dx / dl, dy / dl); sim.step(s2, [{ mx: sd.x, my: sd.y }]); if (k % 30 === 0) dists.push(m.dist(sl.x, sl.y, g.x, g.y)); }
    t.log('distance while a hero walks straight at it: ' + dists.map(function (d) { return d.toFixed(1); }).join(' ') + ' (heroes are faster: a slinger can be caught)');
    t.ok(sl.x > 13 + 3, 'it backed away from the hero (' + (sl.x - 13).toFixed(1) + ' tiles)');
    t.ok(dists[2] > 2.2, 'it takes a couple of seconds to catch (' + dists[2].toFixed(1) + ' tiles after 2 s)');
    u.forEach(function (f) { f(); });
  });

  // ---------------------------------------------------------------- off-screen rule
  t.test('fairness: no ranged attack or charge starts from off screen', function () {
    var st = make(open(70, 20), [{ type: 'heroStart', x: 5, y: 10 }], null, { god: true });
    var h = st.heroes[0];
    var sl = sim.spawnEnemy(st, 'slinger', 22, 10, { hunt: true }); sl.atkCd = 0;
    var br = sim.spawnEnemy(st, 'bruiser', 21, 12, { hunt: true }); br.atkCd = 0;
    var cn = sim.addStructure(st, 'cannon', { x: 13.5, y: 1.5 });
    var cannonBefore = st.projectiles.length;
    var started = 0;
    for (var k = 0; k < 60 * 3; k++) {
      sl.x = 22; sl.y = 10; br.x = 21; br.y = 12; // pinned off screen
      sim.step(st, []);
      if (sl.mode === 'windup' || br.mode === 'windup' || cn.vars.st === 'aim') started++;
    }
    t.ok(!sim.inView(st, 22, 10, 0), 'they are off screen');
    t.eq(started, 0, 'nothing started an attack from off screen');
    t.eq(st.projectiles.filter(function (p) { return p.team === 'enemy'; }).length, 0, 'nothing fired');
  });

  // ---------------------------------------------------------------- hideouts: each type searches, then gives up
  t.test('lost: every type loses a hidden hero, searches the spot with a question mark, then gives up', function () {
    ['cub', 'sprinter', 'bruiser', 'slinger', 'king'].forEach(function (tp) {
      var st = make(open(28, 16), [{ type: 'hideout', x: 10, y: 8 }, { type: 'heroStart', x: 13, y: 8 }], null, { difficulty: 'brave' });
      var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0], h = st.heroes[0];
      var e = sim.spawnEnemy(st, tp, 21, 8, { hunt: tp !== 'king' ? false : true }); e.atkCd = 99;
      stepN(st, 30);
      t.ok(e.tgt && e.tgt.k === 'hero', tp + ': after the hero');
      var lost = [], give = [], u = [listen('enemyLost', st, lost), listen('enemyGiveUp', st, give)];
      h.x = den.x; h.y = den.y; stepN(st, 2);
      t.ok(h.hidden && e.lost, tp + ': lost track');
      var d0 = m.dist(e.x, e.y, den.x, den.y);
      stepN(st, 60);
      var d1 = m.dist(e.x, e.y, den.x, den.y);
      t.ok(d1 < d0 - 0.5 || d1 < 5, tp + ': went to look (' + d0.toFixed(1) + ' -> ' + d1.toFixed(1) + ')');
      stepN(st, 60 * 3);
      t.ok(give.length >= 1 || !e.lost, tp + ': gave up searching');
      u.forEach(function (f) { f(); });
    });
  });

  // ---------------------------------------------------------------- the King
  function kingArena(kit) {
    var rows = open(32, 32, function (i, j) {
      if (i === 0 || j === 0 || i === 31 || j === 31) return '#';
      if ((i === 8 || i === 23) && (j === 8 || j === 23)) return '#';
      return null;
    });
    var objs = [{ type: 'heroStart', x: 16, y: 24 }, { type: 'heroStart', x: 18, y: 24 }, { type: 'hideout', x: 4, y: 4 }, { type: 'hideout', x: 27, y: 27 }, { type: 'hideout', x: 4, y: 27 }];
    var id = t.map(rows, objs, { objectives: [{ type: 'defeatBoss' }], init: function (st) {
      // by the King's arena the heroes have picked up weapon upgrades (the real mission's bots reach him at level 2-3)
      if (kit) st.heroes.forEach(function (h) { h.level = 2; });
      sim.spawnEnemy(st, 'king', 16, 12, { hunt: true, from: 'arena', spawnT: 0.8 });
    } });
    return id;
  }
  t.test('king: three phases at 2/3 and 1/3, each with a roar, a banner, rings and cubs; a roar is briefly unhurtable', function () {
    var st = sim.create({ mission: kingArena(), players: 1, difficulty: 'brave', seed: 5, god: true }); clearSpawns(st);
    var k = st.enemies.filter(function (e) { return e.type === 'king'; })[0];
    stepN(st, 60);
    t.eq(k.phase, 1, 'phase 1');
    var banners = [], rings = [], u = [listen('banner', st, banners), listen('shockwave', st, rings)];
    var src = { team: 'hero', x: k.x, y: k.y + 3 };
    while (k.hp > k.maxHp * 2 / 3 + 0.5) { k.hitT = 0; sim.damage(st, k, Math.min(1, k.hp - k.maxHp * 2 / 3 - 0.3), src); }
    stepN(st, 1); t.eq(k.phase, 1, 'still phase 1 just above 2/3');
    sim.damage(st, k, 1, src); stepN(st, 1);
    t.eq(k.phase, 2, 'phase 2 right after 2/3'); t.eq(k.mode, 'k_roar', 'roars'); t.ok(k.vars.inv, 'unhurtable while roaring');
    var hp = k.hp; t.ok(!sim.damage(st, k, 5, src) && k.hp === hp, 'shots bounce off the roar');
    t.ok(banners.some(function (b) { return /King/.test(b.text); }), 'banner'); t.ok(rings.length >= 1, 'a shockwave ring');
    var cubs0 = st.enemies.filter(function (e) { return e.from === 'king'; }).length;
    stepN(st, Math.ceil((TU.king.roar + 0.3) * 60) + 2);
    t.ok(st.enemies.filter(function (e) { return e.from === 'king'; }).length > cubs0, 'summoned cubs');
    t.ok(!k.vars.inv, 'hurtable again after the roar');
    while (k.hp > k.maxHp / 3 + 0.5) { if (k.vars.inv) stepN(st, 5); else sim.damage(st, k, 1, src); }
    stepN(st, 1); sim.damage(st, k, 1, src); stepN(st, 1);
    t.eq(k.phase, 3, 'phase 3 right after 1/3');
    u.forEach(function (f) { f(); });
    // defeat: bossDefeated, the summoned cubs pop
    stepN(st, 120);
    var popped = [], bd = [], u2 = [listen('enemySplat', st, popped), listen('bossDefeated', st, bd)];
    while (!k.dizzy) { if (k.vars.inv) stepN(st, 5); else { k.stunT = 0; sim.damage(st, k, 3, src); } }
    t.eq(bd.length, 1, 'bossDefeated');
    t.ok(st.enemies.filter(function (e) { return e.from === 'king' && !e.dizzy; }).length === 0, 'every summoned cub popped');
    t.ok(st.pickups.filter(function (p) { return p.type === 'orange'; }).length >= 10, 'a shower of oranges');
    u2.forEach(function (f) { f(); });
  });

  t.test('king: charge (lane, then bonk on a rock and double damage), stomp rings with gaps that protect, the crown flies out and back', function () {
    var st = sim.create({ mission: kingArena(), players: 1, difficulty: 'brave', seed: 9 }); clearSpawns(st);
    var k = st.enemies.filter(function (e) { return e.type === 'king'; })[0], h = st.heroes[0];
    stepN(st, 60);
    // charge: put the hero in front of a rock so the charge ends in a bonk
    h.x = 16; h.y = 9.5; k.x = 16; k.y = 17; k.atkCd = 0; k.vars.ci = 0; // cycle[1][0] = charge
    h.status.shield = 99; // soak the hits for this scene
    for (var i = 0; i < 200 && k.mode !== 'k_aim'; i++) { h.x = 16; h.y = 9.5; sim.step(st, []); }
    t.eq(k.mode, 'k_aim', 'aims a charge');
    var ln = lanes(st, k.id).filter(function (g) { return g.tag === 'charge'; })[0];
    t.ok(ln && ln.total >= 1.1, 'a long charge lane (' + (ln && ln.total.toFixed(2)) + ' s)');
    h.x = 8.5; h.y = 8.5; // step aside so he hits the rock at (8..9, 8..9)? no: he locked on the old spot
    for (i = 0; i < 300 && k.stunT <= 0 && k.mode !== 'run'; i++) sim.step(st, []);
    t.ok(k.stunT > 0 || k.vars.charges === 0, 'charge ended (' + k.mode + ')');
    if (k.stunT > 0) { var hp = k.hp; sim.damage(st, k, 1, { team: 'hero', x: k.x, y: k.y + 1 }); t.near(hp - k.hp, TU.king.stunMul, 1e-9, 'double damage while bonked'); }
    // stomp rings with gaps: a hero standing in a gap is passed by; one in the band is hit
    var st2 = sim.create({ mission: kingArena(), players: 2, difficulty: 'brave', seed: 4 }); clearSpawns(st2);
    var k2 = st2.enemies.filter(function (e) { return e.type === 'king'; })[0], a = st2.heroes[0], b = st2.heroes[1];
    stepN(st2, 60);
    k2.hp = Math.floor(k2.maxHp * 0.6); k2.phase = 2; k2.x = 16; k2.y = 16; k2.vars.ci = 0; k2.atkCd = 0; // cycle[2][0] = stomp
    a.x = 16; a.y = 21; b.x = 16; b.y = 11;
    for (i = 0; i < 200 && !st2.telegraphs.some(function (g) { return g.gaps; }); i++) { a.x = 16; a.y = 21; b.x = 16; b.y = 11; sim.step(st2, []); }
    var ring = st2.telegraphs.filter(function (g) { return g.gaps; })[0];
    t.ok(ring && ring.shape === 'ring' && ring.gaps.length >= 2, 'a ring with gaps');
    var gp = ring.gaps[0][0], other = m.wrap(gp + Math.PI / ring.gaps.length);
    var inside = true; for (var q = 0; q < ring.gaps.length; q++) if (Math.abs(m.angDiff(other, ring.gaps[q][0])) < ring.gaps[q][1] + 0.3) inside = false;
    if (inside) {
      a.x = ring.x + Math.cos(gp) * 4.5; a.y = ring.y + Math.sin(gp) * 4.5;      // in a gap
      b.x = ring.x + Math.cos(other) * 4.5; b.y = ring.y + Math.sin(other) * 4.5; // in the band
      var hurt = [], u = listen('heroHurt', st2, hurt);
      for (i = 0; i < 120; i++) { a.x = ring.x + Math.cos(gp) * 4.5; a.y = ring.y + Math.sin(gp) * 4.5; b.x = ring.x + Math.cos(other) * 4.5; b.y = ring.y + Math.sin(other) * 4.5; a.hurtT = b.hurtT = 0; sim.step(st2, []); if (ring.dead) break; }
      u();
      var hitA = hurt.filter(function (ev) { return ev.hero === a && ev.src.kind === 'shockwave'; }).length, hitB = hurt.filter(function (ev) { return ev.hero === b && ev.src.kind === 'shockwave'; }).length;
      t.eq(hitA, 0, 'the hero in the green gap was passed by');
      t.eq(hitB, 1, 'the hero in the band was hit');
    } else t.log('(gaps too wide for this seed to find a band angle; skipped)');
    // crown: out and back, the king takes extra damage while it is away
    var st3 = sim.create({ mission: kingArena(), players: 1, difficulty: 'brave', seed: 2 }); clearSpawns(st3);
    var k3 = st3.enemies.filter(function (e) { return e.type === 'king'; })[0], g = st3.heroes[0];
    stepN(st3, 60);
    k3.hp = Math.floor(k3.maxHp * 0.6); k3.phase = 2; k3.vars.ci = 2; k3.atkCd = 0; k3.x = 16; k3.y = 14; g.x = 16; g.y = 19; g.status.shield = 99;
    for (i = 0; i < 300 && !k3.vars.crownAway; i++) { g.x = 16; g.y = 19; sim.step(st3, []); }
    t.ok(k3.vars.crownAway, 'threw his crown');
    var crown = st3.projectiles.filter(function (p) { return p.behave === 'crown'; })[0];
    t.ok(crown, 'crown in flight');
    var hp3 = k3.hp; sim.damage(st3, k3, 1, { team: 'hero', x: k3.x, y: k3.y + 1 });
    t.near(hp3 - k3.hp, TU.king.crownMul, 1e-9, 'extra damage while the crown is away');
    var far = 0; for (i = 0; i < 400 && !crown.dead; i++) { sim.step(st3, []); far = Math.max(far, m.dist(crown.x, crown.y, k3.x, k3.y)); }
    t.ok(crown.dead && crown.vars.home, 'the crown came back to him'); t.ok(far > 4, 'after flying out ' + far.toFixed(1) + ' tiles');
    t.ok(!k3.vars.crownAway, 'crown back on');
  });

  // ---------------------------------------------------------------- structures
  t.test('tent: sleeps until a hero comes near (or shoots it), releases guards, sends a few more, breaks for loot', function () {
    var id = t.map(open(30, 16), [{ type: 'heroStart', x: 3, y: 8 }, { type: 'tent', x: 18, y: 8, guards: 3 }], { objectives: [{ type: 'destroyAll', of: 'tent' }] });
    var st = sim.create({ mission: id, players: 1, difficulty: 'brave', seed: 1, god: true }); clearSpawns(st);
    var tent = st.structures.filter(function (s) { return s.type === 'tent'; })[0], h = st.heroes[0];
    stepN(st, 120);
    t.ok(!tent.vars.awake && st.enemies.length === 0, 'asleep while nobody is near');
    h.x = 13; h.y = 8; stepN(st, 40);
    t.ok(tent.vars.awake, 'woke up');
    var guards = st.enemies.filter(function (e) { return e.from === 'tent' + tent.id; });
    t.eq(guards.length, 3, 'three guards came out');
    guards.forEach(function (e) { t.ok(MAP.walkable(st.map, e.x, e.y, MASK.ENEMY), 'guard on walkable ground'); });
    guards.forEach(function (e) { sim.damage(st, e, 99, { team: 'hero', x: h.x, y: h.y }); });
    stepN(st, 60 * 12);
    t.ok(st.enemies.some(function (e) { return e.from === 'tent' + tent.id && !e.dizzy; }), 'sent a reinforcement');
    while (!tent.dead) sim.damage(st, tent, 3, { team: 'hero', x: h.x, y: h.y });
    stepN(st, 3);
    t.ok(st.result && st.result.win, 'destroyAll tent objective done');
    // shooting a sleeping tent wakes it
    var s2 = sim.create({ mission: id, players: 1, difficulty: 'chill', seed: 1, god: true }); clearSpawns(s2);
    var t2 = s2.structures.filter(function (s) { return s.type === 'tent'; })[0];
    t.ok(t2.maxHp < TU.tent.hp, 'tents are a little softer on chill (' + t2.maxHp + ')');
    sim.damage(s2, t2, 1, { team: 'hero', x: 3, y: 8 });
    t.ok(t2.vars.awake && s2.enemies.length >= 2, 'a shot wakes it (' + s2.enemies.length + ' guards on chill)');
  });

  t.test('cannon: turns, shows a lane, fires down it; dens block it; it ignores hidden heroes; it can be destroyed', function () {
    var st = make(open(24, 14), [{ type: 'heroStart', x: 6, y: 7 }, { type: 'cannon', x: 14, y: 7 }, { type: 'hideout', x: 6, y: 3 }]);
    var c = st.structures.filter(function (s) { return s.type === 'cannon'; })[0], h = st.heroes[0];
    var hurt = [], u = listen('heroHurt', st, hurt), tg = null;
    for (var i = 0; i < 400 && !tg; i++) { sim.step(st, []); tg = lanes(st, c.id)[0]; }
    t.ok(tg && tg.shape === 'line' && tg.tag === 'cannon', 'a lane before the shot');
    t.ok(tg.total >= 0.9, 'aims for ' + tg.total.toFixed(2) + ' s');
    var ang = Math.atan2(h.y - c.y, h.x - c.x); t.ok(Math.abs(m.angDiff(c.aim, ang)) < 0.15, 'pointed at the hero');
    stepN(st, Math.ceil(tg.total * 60) + 2);
    var shot = st.projectiles.filter(function (p) { return p.team === 'enemy' && p.owner === c.id; })[0];
    t.ok(shot, 'fired'); t.ok(Math.abs(m.angDiff(Math.atan2(shot.vy, shot.vx), c.aim)) < 1e-6, 'down the lane');
    stepN(st, 120);
    t.eq(hurt.length, 1, 'the acorn hit the hero who stood there');
    // hidden: ignored
    h.x = 6; h.y = 3; stepN(st, 5); t.ok(h.hidden, 'hero hidden');
    var n0 = st.projectiles.length, lanes0 = 0;
    for (i = 0; i < 180; i++) { sim.step(st, []); if (lanes(st, c.id).length) lanes0++; }
    t.eq(lanes0, 0, 'no aiming at a hidden hero');
    // destroyed
    while (!c.dead) sim.damage(st, c, 2, { team: 'hero', x: h.x, y: h.y });
    t.ok(c.dead, 'destroyed');
    u();
  });

  t.test('portal: a closable portal trickles guards only while heroes are near, never past its cap, and stops when closed', function () {
    var st = make(open(40, 14), [{ type: 'heroStart', x: 3, y: 7 }, { type: 'portal', x: 30, y: 7, hp: 30 }], null, { god: true });
    var p = st.structures.filter(function (s) { return s.type === 'portal'; })[0], h = st.heroes[0];
    t.ok(p.closable && p.hp === 30, 'closable portal with its hp on brave');
    stepN(st, 60 * 10);
    t.eq(st.enemies.length, 0, 'quiet while the heroes are far');
    h.x = 24; h.y = 7;
    var most = 0;
    for (var i = 0; i < 60 * 40; i++) { sim.step(st, []); h.x = 24; h.y = 7; most = Math.max(most, st.enemies.filter(function (e) { return !e.dizzy; }).length); }
    t.ok(most >= 2 && most <= TU.portal.guards, 'guards trickle out, capped (' + most + ')');
    sim.damage(st, p, 999, { team: 'hero', x: h.x, y: h.y });
    t.ok(!p.open, 'closed');
    var spawned = [], u = listen('enemySpawn', st, spawned); stepN(st, 60 * 10, function () { h.x = 24; h.y = 7; return []; }); u();
    t.eq(spawned.length, 0, 'nothing more comes out');
  });

  // ---------------------------------------------------------------- soak: everything at once, bots playing
  function mixedArena(seedTag) {
    var rows = open(40, 30, function (i, j) {
      if ((i === 12 && j > 4 && j < 12) || (j === 20 && i > 22 && i < 32)) return '#';
      if (i > 26 && i < 31 && j > 6 && j < 11) return 'w';
      if ((i * 7 + j * 13) % 41 === 0) return 'P';
      return null;
    });
    var objs = [{ type: 'heroStart', x: 6, y: 24 }, { type: 'heroStart', x: 7, y: 25 }, { type: 'tent', x: 24, y: 14, guards: 3 }, { type: 'cannon', x: 33, y: 24 },
      { type: 'portal', x: 34, y: 5, hp: 30 }, { type: 'hideout', x: 9, y: 20 }, { type: 'hideout', x: 20, y: 6 }, { type: 'hideout', x: 30, y: 16 }];
    return t.map(rows, objs, {
      objectives: [{ type: 'destroyAll', of: 'portal' }, { type: 'destroyAll', of: 'tent' }],
      raids: { first: 6, every: [10, 14], size: [2, 4], types: { cub: 3, sprinter: 2, bruiser: 1, slinger: 2 }, grow: 0.2, max: 6, cap: 18, from: 'edge', hunt: true },
      init: function (st) { [['bruiser', 18, 22], ['slinger', 22, 20], ['sprinter', 14, 14], ['cub', 16, 18], ['cub', 26, 25]].forEach(function (p) { sim.spawnEnemy(st, p[0], p[1], p[2], { from: 'camp' }); }); }
    });
  }
  t.test('soak: bots fight every type and structure on every difficulty; nothing stuck, in a wall, NaN or leaking', function () {
    var runs = t.quick ? 3 : 9, id = mixedArena(), out = [], worstStep = 0;
    for (var s = 0; s < runs; s++) {
      var diff = ['chill', 'brave', 'wild'][s % 3];
      var st = sim.create({ mission: id, players: 1 + (s % 2), difficulty: diff, seed: 40 + s, demo: true });
      var track = {}, stuck = [];
      while (!st.result && st.t < 420) {
        var t0 = process.hrtime.bigint();
        sim.step(st, []);
        worstStep = Math.max(worstStep, Number(process.hrtime.bigint() - t0) / 1e6);
        if (st.frame % 60 === 0) {
          var bad = t.checkState(st); t.ok(!bad.length, diff + ' seed ' + s + ': ' + bad.slice(0, 2).join('; '));
          t.ok(st.projectiles.length < 300 && st.telegraphs.length < 80, 'bounded');
          st.projectiles.forEach(function (p) { t.ok(p.age <= p.life + 0.6, 'projectile outlived its life (' + p.behave + ')'); });
          st.telegraphs.forEach(function (g) { t.ok(g.t <= g.total + 1e-6 && g.t > -0.5, 'telegraph sane'); });
          st.enemies.forEach(function (e) {
            if (e.dizzy || e.spawnT > 0) return;
            var tr = track[e.id] || (track[e.id] = { x: e.x, y: e.y, t: st.t, moved: 0 });
            tr.moved += m.dist(tr.x, tr.y, e.x, e.y); tr.x = e.x; tr.y = e.y;
            if (st.t - tr.t >= 8) { if (tr.moved < 0.5 && e.tgt) stuck.push(e.type + '#' + e.id + ' ' + e.mode + ' at ' + e.x.toFixed(1) + ',' + e.y.toFixed(1)); tr.t = st.t; tr.moved = 0; }
          });
        }
      }
      t.ok(!stuck.length, diff + ' seed ' + s + ': stuck: ' + stuck.slice(0, 3).join('; '));
      out.push(diff + (st.config.players > 1 ? ' 2P' : ' 1P') + ': ' + (st.result ? (st.result.win ? 'won' : 'lost') : 'timeout') + ' ' + st.t.toFixed(0) + ' s, ' + st.stats.hits + ' hero hits, ' + st.stats.splats + ' splats');
      if (diff === 'chill') t.ok(st.result && st.result.win, 'chill soak won');
    }
    out.forEach(function (l) { t.log(l); });
    t.log('worst step ' + worstStep.toFixed(2) + ' ms');
  });

  // ---------------------------------------------------------------- tuning tables (bots vs each type)
  // the sharp bot (skill per class) and the sloppy 'kid' bot (config.botSkill = 'kid', what a young player feels)
  function playBot(o) {
    var st = sim.create({ mission: o.mission, players: o.players || 1, difficulty: o.difficulty, seed: o.seed, demo: true, buddy: !!o.buddy, botSkill: o.kid ? 'kid' : undefined });
    var kinds = {}, f = SQ.events.on('heroHurt', function (ev, s) { if (s === st) { var k = (ev.src && ev.src.kind) || 'melee'; kinds[k] = (kinds[k] || 0) + 1; } });
    var max = Math.round(o.maxSeconds * 60), bad = [];
    for (var n = 0; n < max && !st.result; n++) { sim.step(st, []); if (n % 60 === 0) bad = bad.concat(t.checkState(st)); }
    SQ.events.off('heroHurt', f);
    return { st: st, won: !!(st.result && st.result.win), seconds: st.t, kinds: kinds, bad: bad };
  }
  function pad(x, n) { x = String(x); while (x.length < n) x += ' '; return x; }
  t.test('tuning: bots against waves of each invader type from every side (a different little problem each), chill / brave / wild', function () {
    var seeds = t.quick ? 1 : 3;
    var groups = { cub: { cub: 5 }, sprinter: { sprinter: 4 }, bruiser: { bruiser: 2 }, slinger: { slinger: 3 }, mixed: { cub: 3, sprinter: 1, slinger: 1, bruiser: 1 } };
    var rows = open(44, 44, function (i, j) { if ((i * 7 + j * 13) % 37 === 0) return 'P'; if ((i === 14 || i === 30) && j > 16 && j < 28) return '#'; return null; });
    var sides = ['left', 'right', 'top', 'bottom'], corners = ['bottomRight', 'topLeft', 'bottomLeft', 'topRight'];
    t.log('waves of 2 groups x 4, from the sides and the corners, 1 hero; hits = hero hits taken per minute; by = what hit');
    t.log(pad('type', 10) + pad('diff', 7) + pad('bot', 6) + pad('win', 6) + pad('time', 7) + pad('hits/min', 10) + 'by');
    var kidHits = 0;
    Object.keys(groups).forEach(function (g) {
      var waves = [0, 1, 2, 3].map(function (k) { return { delay: k ? 5 : 2, groups: [{ from: 'edge:' + sides[k], enemies: groups[g] }, { from: 'edge:' + corners[k], enemies: groups[g], delay: 3 }] }; });
      var id = t.map(rows, [{ type: 'heroStart', x: 22, y: 22 }, { type: 'heroStart', x: 23, y: 22 }, { type: 'hideout', x: 18, y: 12 }, { type: 'hideout', x: 30, y: 32 }, { type: 'hideout', x: 12, y: 30 }],
        { type: 'assault', waves: waves, objectives: [{ type: 'surviveWaves' }] });
      ['chill', 'brave', 'wild'].forEach(function (diff) {
        [false, true].forEach(function (kid) {
          var wins = 0, time = 0, hits = 0, kinds = {};
          for (var s = 1; s <= seeds; s++) {
            var r = playBot({ mission: id, difficulty: diff, seed: s, kid: kid, maxSeconds: 300 });
            t.ok(!r.bad.length, g + ' ' + diff + ': ' + r.bad.slice(0, 2).join('; '));
            if (r.won) wins++;
            time += r.seconds; hits += r.st.stats.hits;
            for (var k in r.kinds) kinds[k] = (kinds[k] || 0) + r.kinds[k];
          }
          if (kid && diff === 'brave') kidHits += hits;
          t.log(pad(g, 10) + pad(diff, 7) + pad(kid ? 'kid' : 'sharp', 6) + pad(wins + '/' + seeds, 6) + pad((time / seeds).toFixed(0) + ' s', 7) + pad((hits / (time / 60)).toFixed(2), 10) + JSON.stringify(kinds));
          if (diff === 'chill') t.eq(wins, seeds, g + ' chill: always won (' + (kid ? 'kid' : 'sharp') + ' bot)');
        });
      });
    });
    t.ok(kidHits > 0, 'on brave the sloppy bot does get caught sometimes (' + kidHits + ' hits)');
    t.log('tuning numbers: ' + JSON.stringify({ cub: TU.cub, sprinter: TU.sprinter, bruiser: TU.bruiser, slinger: TU.slinger }));
  });

  t.test('tuning: the King fight (child + AI buddy) on chill takes about two minutes and is always won; the table for every class', function () {
    var seeds = t.quick ? 1 : 4;
    t.log(pad('diff', 7) + pad('heroes', 9) + pad('bot', 6) + pad('win', 6) + pad('fight s (min-max)', 19) + pad('hits', 6) + pad('dizzies', 9) + 'by');
    ['chill', 'brave', 'wild'].forEach(function (diff) {
      [false, true].forEach(function (kid) {
        var id = kingArena(true), wins = 0, time = 0, hits = 0, dz = 0, times = [], kinds = {};
        for (var s = 1; s <= seeds; s++) {
          var r = playBot({ mission: id, buddy: true, difficulty: diff, seed: s, kid: kid, maxSeconds: 420 });
          t.ok(!r.bad.length, 'king ' + diff + ': ' + r.bad.slice(0, 2).join('; '));
          if (r.won) wins++;
          time += r.seconds; times.push(r.seconds); hits += r.st.stats.hits; dz += r.st.stats.dizzies;
          for (var k in r.kinds) kinds[k] = (kinds[k] || 0) + r.kinds[k];
        }
        t.log(pad(diff, 7) + pad('1+buddy', 9) + pad(kid ? 'kid' : 'sharp', 6) + pad(wins + '/' + seeds, 6) + pad((time / seeds).toFixed(0) + ' (' + Math.min.apply(null, times).toFixed(0) + '-' + Math.max.apply(null, times).toFixed(0) + ')', 19) +
          pad((hits / seeds).toFixed(1), 6) + pad((dz / seeds).toFixed(1), 9) + JSON.stringify(kinds));
        t.eq(wins, seeds, diff + ': the bots always beat him');
        if (diff === 'chill') t.ok(time / seeds > 70 && time / seeds < 170, 'chill: about two minutes (' + (time / seeds).toFixed(0) + ' s, ' + (kid ? 'kid' : 'sharp') + ' bot)');
      });
    });
    // one hero alone (no buddy) on chill: a smaller King, still about two minutes
    var solo = playBot({ mission: kingArena(true), difficulty: 'chill', seed: 1, kid: true, maxSeconds: 420 });
    t.log('chill solo kid: ' + (solo.won ? 'won' : 'lost') + ' in ' + solo.seconds.toFixed(0) + ' s, ' + solo.st.stats.hits + ' hits');
    t.ok(solo.won && solo.seconds < 200, 'chill solo: won in ' + solo.seconds.toFixed(0) + ' s');
    // the real King's Portal mission, when the Missions lane has registered it: time from the King's entrance to his defeat
    if (SQ.missions.has('king')) {
      var rt = [];
      for (var s = 1; s <= (t.quick ? 1 : 3); s++) {
        var st = sim.create({ mission: 'king', players: 1, buddy: true, difficulty: 'chill', seed: s, demo: true }), b0 = null, b1 = null;
        while (!st.result && st.t < 900) { sim.step(st, []); var b = st.enemies.filter(function (e) { return e.boss; })[0]; if (b && b0 == null) b0 = st.t; if (b && b.dizzy && b1 == null) b1 = st.t; }
        t.ok(st.result && st.result.win, "King's Portal chill seed " + s + ' won');
        if (b0 != null && b1 != null) rt.push(b1 - b0);
      }
      t.log("King's Portal mission, chill, 1+buddy: boss fights of " + rt.map(function (x) { return x.toFixed(0) + ' s'; }).join(', '));
    }
    t.log('king numbers: ' + JSON.stringify(TU.king));
  });
};
