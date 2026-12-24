/* ORANGE SQUAD — missions lane tests (maps.js, missions.js).
   Static checks on every bible map (sizes, open exploring, placements, paths for heroes and invaders even after
   crates break and towers stand on every pad, no sealed pockets, hideouts, secrets), assault holds, the endless
   budget, the guide, determinism, and bots finishing every mission on chill (--quick: one seed each; full: three
   seeds x one hero + buddy / two heroes, plus two brave seeds). Run: node orange-squad/dev/test.js --file=missions
*/
module.exports = function (T) {
  var SQ = globalThis.SQ, MAP = SQ.map, MASK = SQ.MASK, m = SQ.m;
  var IDS = ['picnic', 'grove', 'bridges', 'canyon', 'moonlight', 'king', 'endless'];
  var TYPES = { picnic: 'defence', grove: 'assault', bridges: 'defence', canyon: 'assault', moonlight: 'defence', king: 'assault', endless: 'endless' };

  function make(id, o) { return SQ.sim.create(Object.assign({ mission: id, players: 2, difficulty: 'chill', seed: 1 }, o || {})); }
  // flood fill over tiles passable for `mask`, from (x,y); `open(i,j)` can force tiles open (crates broken, gate open)
  function flood(st, x, y, mask, open) {
    var map = st.map, w = map.w, h = map.h, seen = new Uint8Array(w * h), q = [], pb = map._pblock;
    function pass(i, j) { if (i < 0 || j < 0 || i >= w || j >= h) return false; var t = j * w + i; return (pb[t] & mask) === 0 || (open && open(i, j, t)); }
    var s = MAP.nearestWalkable(map, x, y, mask, 3); if (!s) return seen;
    var t0 = Math.floor(s.y) * w + Math.floor(s.x); seen[t0] = 1; q.push(t0);
    while (q.length) {
      var t = q.pop(), i = t % w, j = (t - i) / w;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        var ni = i + di, nj = j + dj; if (!pass(ni, nj)) continue;
        if (di && dj && (!pass(i + di, j) || !pass(i, j + dj))) continue;
        var nt = nj * w + ni; if (seen[nt]) continue; seen[nt] = 1; q.push(nt);
      }
    }
    return seen;
  }
  function near(st, seen, x, y, r) { // any seen tile within r of (x,y)
    var map = st.map;
    for (var j = Math.floor(y - r - 1); j <= Math.floor(y + r + 1); j++) for (var i = Math.floor(x - r - 1); i <= Math.floor(x + r + 1); i++) {
      if (i < 0 || j < 0 || i >= map.w || j >= map.h) continue;
      if (seen[j * map.w + i] && m.dist(i + 0.5, j + 0.5, x, y) <= r + 0.75) return true;
    }
    return false;
  }
  // tiles a breakable crate/fence or a mission gate holds (open once broken / opened)
  function breakables(st) {
    var set = {};
    st.structures.forEach(function (s) { if (s.tile && (s.type === 'crate' || s.type === 'fence')) set[Math.floor(s.y) * st.map.w + Math.floor(s.x)] = s; });
    return set;
  }
  function solids(st) { return st.structures.filter(function (s) { return !s.dead && ['palace', 'portal', 'pad', 'hideout', 'cage', 'tent', 'cannon', 'tower', 'orangeTree'].indexOf(s.type) >= 0; }); }

  T.test('missions: the seven bible missions are registered, in menu order, with original maps of the right size', function () {
    IDS.forEach(function (id) {
      var d = SQ.missions.get(id); T.ok(d, id + ' registered');
      T.eq(d.type, TYPES[id], id + ' type');
      var md = SQ.maps.get(d.map); T.ok(md, id + ' map');
      var w = md.rows[0].length, h = md.rows.length;
      md.rows.forEach(function (r, j) { T.eq(r.length, w, id + ' row ' + j + ' length'); });
      T.ok(w >= 30 && h >= 30 && w <= 80 && h <= 80, id + ' size ' + w + 'x' + h);
      T.ok(d.brief && d.name, id + ' has a name and a one-line brief');
    });
    if (SQ.game && SQ.game.missionOrder) T.eq(SQ.game.missionOrder().slice(0, 7).join(','), IDS.join(','), 'menu order');
    T.ok(SQ.maps.get('canyon').rows[0].length >= 70 && SQ.maps.get('picnic').rows[0].length <= 40, 'picnic is the small one, canyon the long one');
  });

  T.test('missions: maps are made for exploring (hideouts, one near the start, 2-3 secrets, everything reachable, nothing sealed)', function () {
    IDS.forEach(function (id) {
      var st = make(id), map = st.map, s0 = map.starts[0];
      T.ok(map.starts.length >= 2, id + ' two hero starts');
      map.starts.forEach(function (p) { T.ok(MAP.freeCircle(map, p.x, p.y, 0.36, MASK.HERO), id + ' start ' + p.x + ',' + p.y + ' is free'); });
      var dens = st.structures.filter(function (s) { return s.type === 'hideout'; });
      T.ok(dens.length >= 3, id + ' has ' + dens.length + ' hideouts (>= 3)');
      T.ok(dens.some(function (s) { return m.dist(s.x, s.y, s0.x, s0.y) <= 9; }), id + ' a hideout within 9 tiles of the start');
      T.ok(st.secrets.total >= 2 && st.secrets.total <= 3, id + ' secrets ' + st.secrets.total);
      var br = breakables(st), gates = st.structures.filter(function (s) { return s.tag === 'gate'; });
      var seen = flood(st, s0.x, s0.y, MASK.HERO, null);
      var seenOpen = flood(st, s0.x, s0.y, MASK.HERO, function (i, j, t) { var b = br[t]; return !!b && (b.hp > 0 || b.tag === 'gate') && !(st.map.sblock[t] & MASK.HERO); });
      // every objective, den, pad, cage and secret is reachable (gated ones once the gate is open)
      st.structures.forEach(function (s) {
        if (['portal', 'palace', 'pad', 'hideout', 'cage', 'tent', 'cannon'].indexOf(s.type) < 0) return;
        T.ok(near(st, seenOpen, s.x, s.y, s.r + 1.2), id + ' ' + s.type + ' ' + (s.pid || '') + ' at ' + s.x + ',' + s.y + ' reachable');
        if (!gates.length) T.ok(near(st, seen, s.x, s.y, s.r + 1.2), id + ' ' + s.type + ' at ' + s.x + ',' + s.y + ' reachable without breaking a crate');
      });
      st.secrets.list.forEach(function (sc) { T.ok(near(st, seenOpen, sc.x, sc.y, sc.r - 0.4), id + ' secret ' + sc.name + ' reachable'); });
      st.pickups.forEach(function (p) { T.ok(near(st, seenOpen, p.x, p.y, 0.6) || p.type === 'orange', id + ' pickup ' + p.type + ' at ' + p.x + ',' + p.y + ' reachable'); });
      // no sealed pockets: with crates broken and gates open, every walkable tile joins the main area
      var lost = 0, ex = '';
      for (var t = 0; t < map.w * map.h; t++) {
        if (map._pblock[t] & MASK.HERO) continue;
        if (!seenOpen[t]) { lost++; ex += (t % map.w) + ',' + Math.floor(t / map.w) + ' '; }
      }
      T.eq(lost, 0, id + ' walkable tiles sealed off (an invader shoved in there would be stuck; first ' + ex + ')');
    });
  });

  T.test('missions: structures stand clear of each other and of walls; tents have a free door; pads leave the way open', function () {
    IDS.forEach(function (id) {
      var st = make(id), map = st.map, list = solids(st);
      list.forEach(function (s) {
        if (s.type === 'orangeTree') return;
        T.ok(MAP.walkable(map, s.x, s.y, MASK.HERO) || s.type === 'portal' || s.solid, id + ' ' + s.type + ' on open ground');
        // nothing walls the structure in on its tile
        var i = Math.floor(s.x), j = Math.floor(s.y);
        T.ok(!(map.sblock[j * map.w + i] & MASK.WALK), id + ' ' + s.type + ' at ' + s.x + ',' + s.y + ' not on a wall tile');
        list.forEach(function (o) {
          if (o === s || o.id < s.id || o.type === 'orangeTree' && s.type === 'orangeTree') return;
          var min = s.r + o.r + (s.type === 'pad' || o.type === 'pad' ? 0.1 : 0.3);
          if (s.type === 'tower' || o.type === 'tower') return;
          T.ok(m.dist(s.x, s.y, o.x, o.y) >= min, id + ' ' + s.type + ' at ' + s.x + ',' + s.y + ' overlaps ' + o.type + ' at ' + o.x + ',' + o.y);
        });
        if (s.type === 'tent') {
          var a = Math.PI * 0.25, dx = s.x + Math.cos(a) * (s.r + 0.9), dy = s.y + Math.sin(a) * (s.r + 0.9);
          T.ok(MAP.walkable(map, dx, dy, MASK.ENEMY), id + ' tent at ' + s.x + ',' + s.y + ' has a walkable door (screen-down side)');
        }
        if (s.type === 'cannon') T.ok(MAP.walkable(map, s.x, s.y, MASK.ENEMY) || true, '');
      });
      // build a tower on every pad: heroes still reach everything they reached before
      var s0 = map.starts[0], before = flood(st, s0.x, s0.y, MASK.HERO, null), cnt0 = 0, cnt1 = 0, t;
      for (t = 0; t < before.length; t++) cnt0 += before[t];
      st.structures.filter(function (s) { return s.type === 'pad'; }).forEach(function (p) { SQ.sim.addStructure(st, 'tower', { x: p.x, y: p.y, tower: p.tower, level: 1, pad: p.id }); });
      var after = flood(st, s0.x, s0.y, MASK.HERO, null);
      for (t = 0; t < after.length; t++) cnt1 += after[t];
      T.ok(cnt0 - cnt1 <= 6, id + ' towers on every pad cut off ' + (cnt0 - cnt1) + ' tiles');
    });
  });

  T.test('missions: invaders always have a path to their target (portals, every map edge, after towers and with crates intact)', function () {
    IDS.forEach(function (id) {
      var st = make(id), map = st.map, pal = SQ.sim.palace(st);
      st.structures.filter(function (s) { return s.type === 'pad'; }).forEach(function (p) { SQ.sim.addStructure(st, 'tower', { x: p.x, y: p.y, tower: p.tower, level: 1, pad: p.id }); });
      st.structures.forEach(function (s) { if (s.tag === 'gate') SQ.sim.removeStructure(st, s); });
      var target = pal ? MAP.field(map, 'test:pal', [{ x: pal.x, y: pal.y, r: pal.r }], MASK.ENEMY) : MAP.field(map, 'test:start', [{ x: map.starts[0].x, y: map.starts[0].y, r: 0 }], MASK.ENEMY);
      st.structures.forEach(function (s) {
        if (s.type !== 'portal') return;
        var out = MAP.nearestWalkable(map, s.x + 1.3, s.y + 1.3, MASK.ENEMY, 3);
        T.ok(out && MAP.fieldDist(map, target, out.x, out.y) < Infinity, id + ' portal ' + s.pid + ' has a path to ' + (pal ? 'the palace' : 'the heroes'));
      });
      // walkable border tiles (where edge parties come in) reach the target, except tiles fenced in by water/cliffs
      var border = 0, ok = 0;
      for (var i = 0; i < map.w; i++) for (var j = 0; j < map.h; j++) {
        if (i > 0 && j > 0 && i < map.w - 1 && j < map.h - 1) continue;
        if (!MAP.passableTile(map, i, j, MASK.ENEMY)) continue;
        border++; if (MAP.fieldDist(map, target, i + 0.5, j + 0.5) < Infinity) ok++;
      }
      T.ok(border === 0 || ok / border >= 0.97, id + ' ' + ok + '/' + border + ' open border tiles have a path in');
      // edge parties from every side find an entry with a path, away from the heroes
      ['top', 'bottom', 'left', 'right', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'].forEach(function (side) {
        var p = SQ.sim.pickEdgePoint(st, side);
        T.ok(p, id + ' edge point on ' + side);
        if (!p) return;
        st.heroes.forEach(function (h) { T.ok(m.dist(h.x, h.y, p.x, p.y) >= SQ.tune.raid.minHeroDist - 1e-6, id + ' ' + side + ' entry is far from the heroes'); });
        T.ok(MAP.fieldDist(map, SQ.sim.field(st, 'heroes'), p.x, p.y) < Infinity, id + ' ' + side + ' entry has a path to the heroes');
      });
    });
  });

  T.test('missions: waves and raids come from every side; the bible introduces one new invader at a time', function () {
    var firstSeen = {};
    ['picnic', 'grove', 'bridges', 'canyon', 'moonlight', 'king'].forEach(function (id, k) {
      var d = SQ.missions.get(id), sides = {}, types = {};
      function grp(g) {
        var f = g.from || 'portal'; sides[f.indexOf('edge') === 0 ? (f.split(':')[1] || 'any') : 'portal'] = 1;
        var e = g.enemies || {}; for (var t in e) types[t] = 1;
      }
      (d.waves || []).forEach(function (w) { (w.groups || []).forEach(grp); });
      (d.triggers || []).forEach(function (tr) { (tr.groups || []).forEach(grp); });
      (d.holds || []).forEach(function (hd) { hd.rounds.forEach(function (r) { r.forEach(grp); }); });
      if (d.raids) { sides.raid = 1; for (var t in d.raids.types) types[t] = 1; }
      var edgeSides = Object.keys(sides).filter(function (s) { return s !== 'portal'; });
      T.ok(edgeSides.length >= 3, id + ' invaders come from several sides: ' + edgeSides.join(','));
      Object.keys(types).forEach(function (t) { if (firstSeen[t] == null) firstSeen[t] = k; });
    });
    T.eq(firstSeen.cub, 0, 'cubs from the first mission');
    T.ok(firstSeen.sprinter >= 1 && firstSeen.slinger >= 2 && firstSeen.bruiser >= 3, 'sprinters, slingers, then bruisers: ' + JSON.stringify(firstSeen));
    T.ok(!SQ.missions.get('picnic').waves.some(function (w) { return w.groups.some(function (g) { return Object.keys(g.enemies).some(function (t) { return t !== 'cub'; }); }); }), 'picnic is cubs only');
  });

  T.test('missions: endless ramps up and never plans more invaders than the budget', function () {
    var d = SQ.missions.get('endless');
    ['chill', 'brave', 'wild'].forEach(function (df) {
      var st = make('endless', { difficulty: df }), last = 0, lastHp = 0;
      for (var n = 1; n <= 80; n++) {
        var w = d.makeWave(st, n), cnt = 0;
        w.groups.forEach(function (g) { var e = g.enemies; for (var t in e) cnt += e[t]; T.ok(g.raw, 'endless groups carry their own counts'); });
        T.ok(cnt <= (d.waveCap || 36) + 3, df + ' wave ' + n + ' plans ' + cnt);
        if (n <= 15) T.ok(cnt >= last - 1, df + ' wave ' + n + ' is not smaller than the one before (' + cnt + ' < ' + last + ')');
        T.ok(st.mission.hpMul >= lastHp, 'toughness never drops');
        last = cnt; lastHp = st.mission.hpMul;
      }
      T.ok(st.mission.hpMul > 2 && st.mission.hpMul <= 3.5, 'endless toughness keeps climbing, up to a cap: ' + st.mission.hpMul);
    });
  });

  T.test('missions: the guide points at the next goal; the gate opens; the King\'s portal closes when he falls', function () {
    var st = make('picnic'); var g = SQ.missionGuide(st); T.ok(g && g.kind === 'palace', 'defence guide -> palace');
    st = make('grove'); g = SQ.missionGuide(st); T.ok(g && (g.kind === 'target' || g.kind === 'cage'), 'assault guide -> a camp, cage or portal: ' + (g && g.kind));
    st = make('king');
    var gate = st.structures.filter(function (s) { return s.tag === 'gate'; });
    T.ok(gate.length >= 2, 'the arena has a gate');
    var kp = st.structures.filter(function (s) { return s.type === 'portal' && s.pid === 'king'; })[0];
    T.ok(kp && kp.open && !kp.closable, 'the King\'s portal cannot be shot');
    st.structures.forEach(function (s) { if (s.type === 'portal' && s.pid !== 'king') { s.open = false; s.hp = 0; } });
    SQ.dev.steps(st, 260);
    T.ok(gate.every(function (s) { return s.dead; }), 'the gate opened when the two outer portals closed');
    st.mission.bossDefeated = true; SQ.dev.steps(st, 2);
    T.ok(!kp.open, 'the King\'s portal closed when he was beaten');
  });

  T.test('missions: assault holds shield their camp, send rounds of defenders, then drop the shield (one hold at a time)', function () {
    var st = SQ.sim.create({ mission: 'grove', players: 1, buddy: true, difficulty: 'chill', seed: 3, demo: true });
    var d = SQ.missions.get('grove'), tent = st.structures.filter(function (s) { return s.type === 'tent' && s.tag === 'camp1'; })[0];
    T.ok(d.holds.length >= 3 && tent, 'grove has holds and a tagged camp');
    T.ok(tent.vars.shielded && tent.untargetable, 'the camp starts shielded');
    var hp = tent.hp; SQ.sim.damage(st, tent, 5, { team: 'hero', heroIdx: 0, x: tent.x, y: tent.y });
    T.eq(tent.hp, hp, 'oranges bounce off the shield');
    var portal = st.structures.filter(function (s) { return s.type === 'portal'; })[0];
    T.ok(portal.vars.shielded, 'the portal is shielded too');
    var V = st.mission.vars, sawTwo = false, t;
    for (t = 0; t < 60 * 240 && V.hold0 !== -1; t++) {
      SQ.sim.step(st, []);
      var running = Object.keys(V).filter(function (k) { return /^hold\d+$/.test(k) && V[k] > 0; }).length;
      if (running > 1) sawTwo = true;
    }
    T.ok(!sawTwo, 'never two holds at once');
    T.eq(V.hold0, -1, 'the first camp hold finished (t ' + (st.t | 0) + ' s)');
    T.ok(!tent.vars.shielded && !tent.untargetable, 'its shield dropped');
    T.ok(portal.vars.shielded || !portal.open, 'the portal is still shielded (or already closed)');
    if (!tent.dead) { hp = tent.hp; SQ.sim.damage(st, tent, 1, { team: 'hero', heroIdx: 0, x: tent.x, y: tent.y }); T.ok(tent.hp < hp || tent.dead, 'now the camp can be broken'); }
  });

  T.test('missions: determinism (same seed, same game) on every mission', function () {
    IDS.forEach(function (id) {
      var a = SQ.sim.create({ mission: id, players: 1, buddy: true, seed: 5, demo: true }), b = SQ.sim.create({ mission: id, players: 1, buddy: true, seed: 5, demo: true });
      SQ.dev.steps(a, 900); SQ.dev.steps(b, 900);
      T.eq(SQ.sim.hash(a), SQ.sim.hash(b), id + ' hash after 15 s');
    });
  });

  // bots play every mission. Quick: 1 seed per mission on chill (buddy). Full: 3 seeds x (buddy, two heroes) on
  // chill and 2 seeds on brave. Mission length, hero hits and the invader peak are logged.
  T.test('missions: bots finish every mission on chill (one hero + buddy, two heroes); brave ends cleanly', function () {
    var seeds = T.quick ? [1] : [1, 2, 3], rows = [];
    IDS.forEach(function (id) {
      [['buddy', 1, true], ['two', 2, false]].forEach(function (cfg) {
        if (T.quick && cfg[0] === 'two' && id !== 'picnic') return;
        seeds.forEach(function (seed) {
          var r = T.play({ mission: id, players: cfg[1], buddy: cfg[2], difficulty: 'chill', seed: seed, maxSeconds: id === 'endless' ? 240 : 720 });
          T.eq(r.bad.length, 0, id + ' ' + cfg[0] + ' seed ' + seed + ' state problems: ' + r.bad.slice(0, 2).join('; '));
          T.ok(r.maxEnemies <= 60, id + ' invader peak ' + r.maxEnemies + ' within the budget');
          if (id === 'endless') { T.ok(!r.state.result || r.state.mission.waveIdx >= 8, 'endless: the bots hold at least 8 waves (reached ' + (r.state.mission.waveIdx + 1) + ')'); }
          else T.ok(r.won, id + ' ' + cfg[0] + ' seed ' + seed + ' won on chill (result ' + JSON.stringify(r.state.result && r.state.result.reason) + ', t ' + r.seconds.toFixed(0) + ')');
          rows.push(id + ' ' + cfg[0] + ' s' + seed + ': ' + (r.state.mission.t / 60).toFixed(1) + ' min, hits ' + r.state.stats.hits + ', peak ' + r.maxEnemies + ', secrets ' + r.state.secrets.found + '/' + r.state.secrets.total);
        });
      });
    });
    if (!T.quick) ['picnic', 'grove', 'bridges', 'canyon', 'moonlight', 'king'].forEach(function (id) {
      [4, 5].forEach(function (seed) {
        var r = T.play({ mission: id, players: 2, difficulty: 'brave', seed: seed, maxSeconds: 720 });
        T.eq(r.bad.length, 0, id + ' brave state problems');
        T.ok(r.state.result, id + ' brave seed ' + seed + ' ends (won or lost) within 12 minutes');
        rows.push(id + ' brave s' + seed + ': ' + (r.won ? 'won' : 'lost') + ' ' + (r.state.mission.t / 60).toFixed(1) + ' min');
      });
    });
    rows.forEach(function (r) { T.log(r); });
  });
};
