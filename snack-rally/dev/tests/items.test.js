/* SNACK RALLY - items.test.js : the eight gadgets (Items lane).
 *   node snack-rally/dev/test.js items
 *   SR_BALANCE=300 node snack-rally/dev/test.js items     (the full balance sweep + table)
 * Every gadget: staged situation -> the right victim, the right event, shield
 * and invulnerability respected, owner safe, entity cleaned up. Then the rank
 * odds, the AI using every hint, determinism and a balance table over many
 * full AI races. */
'use strict';
module.exports = function (T) {
  var SR = T.SR;
  var BALANCE = +(process.env.SR_BALANCE || 0);

  /* a long straight test loop owned by this file, so gadget geometry does not
   * depend on the Tracks lane's layouts */
  SR.tracks.register('items-test-loop', {
    name: 'Items Test Loop', width: 8, shoulder: 8, laps: 3,
    points: [[0, 0], [0, 100], [0, 200], [0, 300], [0, 400], [30, 460], [90, 480], [150, 460], [180, 400],
      [180, 300], [180, 200], [180, 100], [180, 0], [150, -60], [90, -80], [30, -60]],
    features: []
  });

  function count(race, type, pred) {
    return race.log.filter(function (e) { return e.type === type && (!pred || pred(e)); }).length;
  }
  function find(race, type, pred) {
    return race.log.filter(function (e) { return e.type === type && (!pred || pred(e)); });
  }
  function placeAt(race, k, d, lat, speed) {
    var p = race.track.pointAt(d, lat || 0);
    k.x = p.x; k.z = p.z; k.y = 0; k.vy = 0; k.heading = p.heading; k.grounded = true;
    k.vf = speed || 0; k.vx = Math.sin(p.heading) * k.vf; k.vz = Math.cos(p.heading) * k.vf;
    var pr = race.track.project(k.x, k.z, -1, k.proj); k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
    k.px = k.x; k.pz = k.z; k.ph = k.heading;
  }
  /* two human karts (a, b) plus n-2 parked AI karts on the test loop */
  function arena(n, cls) {
    var race = T.race({ track: 'items-test-loop', cls: cls || 'chill', seed: 7, countdown: 0, players: [{ racer: 'capy' }, { racer: 'dash' }],
      karts: n || 2, items: [], log: true });
    SR.sim.step(race, [{}, {}]);
    race.karts.forEach(function (k) { if (!k.human) k.speedMul = 0; });
    return race;
  }
  function others(race) { return race.karts.filter(function (k) { return !k.human; }); }
  /* run with optional per-step inputs; parked AI karts never count as lost */
  function run(race, sec, inputs, until) {
    return T.runRace(race, { maxSeconds: sec, keepGoing: true, inputs: inputs || function () { return [{}, {}]; },
      until: until, each: function (r) { r.karts.forEach(function (k) { if (!k.human && k.speedMul === 0) k.lostT = 0; }); } });
  }
  function use(race, k, id) {
    SR.sim.giveItem(race, k, id);
    k.itemCooldown = 0;
    T.ok(SR.sim.useItem(race, k), id + ' used');
  }
  function settle(race) { SR.sim.step(race, [{}, {}]); }
  var KINDS = { berry: 'spin', melon: 'squash', puddle: 'spin', whoopee: 'launch', soda: 'spin', bees: 'wobble', honker: 'spin' };

  /* ------------------------------------------------------------------ defs */
  T.test('items: all eight gadgets registered with name, short word, icon, uses, aiHint and 8 odds', function () {
    T.eq(SR.ITEM_IDS.filter(function (id) { return SR.items.has(id); }).length, 8, 'all bible ids registered');
    SR.ITEM_IDS.forEach(function (id) {
      var d = SR.items.get(id);
      T.ok(d.name && d.short && d.desc, id + ' has words');
      T.ok(d.uses >= 1, id + ' uses');
      T.ok(SR.AI_HINTS.indexOf(d.aiHint) >= 0, id + ' aiHint ' + d.aiHint);
      T.ok(Array.isArray(d.table) && d.table.length === 8 && typeof d.odds === 'function', id + ' odds table for 8 places');
      T.ok(typeof d.icon === 'function', id + ' icon');
      T.ok(Array.isArray(d.color) && d.color.length === 3, id + ' colour');
    });
    T.eq(SR.items.get('berry').uses, 3, 'three berries');
    ['berry', 'melon', 'bees', 'honker'].forEach(function (id) { T.ok(typeof SR.items.get(id).target === 'function', id + ' says whom it targets'); });
    var hints = {};
    SR.ITEM_IDS.forEach(function (id) { hints[SR.items.get(id).aiHint] = 1; });
    T.eq(Object.keys(hints).length, SR.AI_HINTS.length, 'every AI hint is used by some gadget');
  });

  T.test('items: icons draw on a 2D context without throwing and leave its state balanced', function () {
    var calls = 0, depth = 0, minDepth = 0;
    var ctx = new Proxy({}, {
      get: function (o, k) {
        if (k === 'save') return function () { depth++; calls++; };
        if (k === 'restore') return function () { depth--; minDepth = Math.min(minDepth, depth); calls++; };
        if (k in o) return o[k];
        return function () { calls++; };
      },
      set: function (o, k, v) { o[k] = v; return true; }
    });
    SR.ITEM_IDS.forEach(function (id) {
      var before = calls;
      SR.items.get(id).icon(ctx, 50, 50, 64, 1.3);
      T.ok(calls - before > 10, id + ' icon draws something (' + (calls - before) + ' calls)');
      T.eq(depth, 0, id + ' icon restores what it saves');
    });
    T.eq(minDepth, 0, 'never restores more than it saved');
  });

  /* ------------------------------------------------------------------ berry */
  T.test('berry: three straight shots; the kart ahead spins in a purple splat; owner, wall and ttl handled', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 40, 0); placeAt(race, b, 70, 2.5); settle(race);
    use(race, a, 'berry');
    T.eq(a.item.uses, 2, 'two berries left');
    var e = race.entities.filter(function (x) { return x.type === 'berryShot'; })[0];
    T.ok(e && e.model === 'berry' && e.swattable && e.owner === a.idx, 'berry entity in flight');
    T.ok(Math.abs(e.y - 0.7) < 0.01, 'rolling at ground height');
    T.eq(count(race, 'itemsFire', function (v) { return v.item === 'berry' && v.target === b; }), 1, 'aim assist locked on b (2.5 m off the centre line)');
    run(race, 2);
    var hits = find(race, 'hit', function (v) { return v.item === 'berry'; });
    T.eq(hits.length, 1, 'one berry hit');
    T.ok(hits[0].kart === b && hits[0].kind === 'spin' && hits[0].source === a && hits[0].entity === e, 'b spun by a');
    T.near(b.fxDur.spin, 1.2, 1e-9, 'spin lasts 1.2 s');
    T.ok(b.lastHit.item === 'berry' && b.lastHit.source === a.idx, 'lastHit drives the purple overlay');
    T.ok(!e.alive && race.entities.length === 0, 'berry cleaned up');
    /* invulnerability: the second berry is eaten by the blinking */
    T.ok(b.fx.invuln > 0, 'b blinks');
    a.itemCooldown = 0; SR.sim.useItem(race, a);
    run(race, 1.2);
    T.eq(count(race, 'hitImmune', function (v) { return v.kart === b && v.item === 'berry'; }), 1, 'second berry hits invulnerable b: hitImmune');
    T.eq(count(race, 'hit', function (v) { return v.item === 'berry'; }), 1, 'still one hit');
    /* third berry, nobody ahead: rolls on, pops on the barrier or expires */
    placeAt(race, a, 200, 0); a.heading += 0.6; a.itemCooldown = 0;
    SR.sim.useItem(race, a);
    T.ok(!a.item, 'all three used');
    run(race, 3);
    T.eq(count(race, 'entityDespawn', function (v) { return v.entity.type === 'berryShot' && v.reason === 'popped'; }), 1, 'popped on the barrier');
    T.eq(race.entities.length, 0);
    /* a straight berry with nobody near expires after ~2.5 s */
    var r2 = arena(2), a2 = r2.humans[0];
    placeAt(r2, a2, 20, 0); settle(r2);
    use(r2, a2, 'berry');
    run(r2, 3);
    var ex = find(r2, 'entityDespawn', function (v) { return v.entity.type === 'berryShot'; });
    T.ok(ex.length === 1 && ex[0].reason === 'expired' && ex[0].t < 2.7, 'expired after ~2.5 s');
    /* never your own berry: a berry owned by a flying straight back into a */
    var r3 = arena(2), a3 = r3.humans[0];
    placeAt(r3, a3, 100, 0); settle(r3);
    SR.sim.spawnEntity(r3, 'berryShot', { x: a3.x, z: a3.z + 10, y: 0.7, vz: -25, owner: a3.idx, item: 'berry' });
    run(r3, 1);
    T.eq(count(r3, 'hit'), 0, 'own berry never hurts');
  });

  T.test('berry: a bubble shield blocks it and pops', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 40, 0); placeAt(race, b, 65, 0); settle(race);
    use(race, b, 'bubble');
    use(race, a, 'berry');
    run(race, 1.5);
    T.eq(count(race, 'shieldBlock', function (v) { return v.kart === b && v.item === 'berry' && v.source === a; }), 1, 'blocked');
    T.eq(count(race, 'shieldPop', function (v) { return v.kart === b && v.reason === 'block'; }), 1, 'bubble popped');
    T.eq(count(race, 'hit'), 0, 'no hit');
    T.eq(b.fx.shield, 0);
    T.eq(race.entities.length, 0, 'berry consumed');
  });

  /* ------------------------------------------------------------------ melon */
  T.test('melon: a visible high lob at the racer ahead, landing marker, 5 m splash squashes, pops back', function () {
    var race = arena(4), a = race.humans[0], b = race.humans[1], o = others(race), c = o[0], d = o[1];
    placeAt(race, a, 30, 0); placeAt(race, b, 70, 0); placeAt(race, c, 70, -3.5); placeAt(race, d, 70, 7.5);
    settle(race);
    T.ok(SR.items.get('melon').target(race, a) !== null, 'someone ahead');
    /* the racer directly ahead of a by rank is one of b, c, d (all at d=70) */
    var tgt = SR.items.get('melon').target(race, a);
    T.ok(tgt === b || tgt === c || tgt === d, 'target is the racer just ahead');
    use(race, a, 'melon');
    var lob = race.entities.filter(function (e) { return e.type === 'melonLob'; })[0];
    var mark = race.entities.filter(function (e) { return e.type === 'melonMark'; })[0];
    T.ok(lob && lob.model === 'melon' && lob.swattable, 'melon in the air');
    T.ok(mark && mark.model === 'melon-target' && mark.data.radius === 5, 'landing marker on the ground');
    T.ok(SR.dist(mark.x, mark.z, tgt.x, tgt.z) < 1.5, 'marker under the target');
    var top = 0, flight = 0;
    run(race, 4, null, function () { if (lob.alive) { top = Math.max(top, lob.y); flight = lob.age; } return !lob.alive; });
    T.ok(top > 6, 'a high arc: ' + top.toFixed(1) + ' m');
    T.ok(flight > 1.1 && flight < 2.8, 'hang time ' + flight.toFixed(2) + ' s');
    T.ok(!mark.alive, 'marker gone with the melon');
    var splash = find(race, 'itemsSplash');
    T.eq(splash.length, 1, 'one splash'); T.eq(splash[0].radius, 5); T.eq(splash[0].kart, a);
    var victims = find(race, 'hit', function (v) { return v.item === 'melon'; });
    T.ok(victims.every(function (v) { return v.kind === 'squash' && v.source === a && v.entity === lob; }), 'squash from a');
    var who = victims.map(function (v) { return v.kart; });
    T.ok(who.indexOf(tgt) >= 0, 'target squashed');
    who.forEach(function (k) { T.ok(SR.dist(k.x, k.z, lob.x, lob.z) <= 5.5, 'victims inside the splash'); });
    T.ok(who.indexOf(a) < 0, 'thrower fine');
    T.ok(SR.dist(d.x, d.z, lob.x, lob.z) > 5 ? who.indexOf(d) < 0 : true, 'd outside the splash is fine');
    T.ok(who.length >= 2, 'splash got two karts parked 3.5 m apart: ' + who.length);
    T.eq(count(race, 'entityDespawn', function (v) { return v.entity === lob && v.reason === 'splash'; }), 1);
    run(race, 1.2);
    T.eq(count(race, 'statusEnd', function (v) { return v.kind === 'squash' && v.kart === tgt; }), 1, 'pops back (boing)');
    T.eq(race.entities.length, 0, 'all cleaned up');
  });

  T.test('melon: never squashes its thrower; leader lobs it up the road; honk swats it', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 60, 0); placeAt(race, b, 63, 1); settle(race);
    use(race, a, 'melon');
    run(race, 3);
    T.eq(count(race, 'hit', function (v) { return v.kart === a; }), 0, 'thrower 3 m from the target is never squashed');
    T.eq(count(race, 'hit', function (v) { return v.kart === b && v.item === 'melon'; }), 1, 'b squashed');
    /* leader: nobody ahead, it lands ~40 m up the road */
    var r2 = arena(2), l = r2.humans[0], f = r2.humans[1];
    placeAt(r2, l, 100, 0); placeAt(r2, f, 20, 0); settle(r2);
    T.eq(SR.items.get('melon').target(r2, l), null, 'leader has no target');
    use(r2, l, 'melon');
    var lob = r2.entities.filter(function (e) { return e.type === 'melonLob'; })[0];
    run(r2, 3);
    T.ok(lob.d > 120 && lob.d < 160, 'landed up the road at d=' + lob.d.toFixed(0));
    T.eq(count(r2, 'hit'), 0);
    /* honk swats an incoming melon */
    var r3 = arena(2), x = r3.humans[0], y = r3.humans[1];
    placeAt(r3, x, 40, 0); placeAt(r3, y, 70, 0); settle(r3);
    use(r3, x, 'melon');
    var m3 = r3.entities.filter(function (e) { return e.type === 'melonLob'; })[0];
    run(r3, 2, null, function () { return SR.dist(m3.x, m3.z, y.x, y.z) < 8; });
    use(r3, y, 'honker');
    T.ok(!m3.alive, 'melon swatted');
    T.eq(count(r3, 'entityDespawn', function (v) { return v.entity === m3 && v.reason === 'swatted'; }), 1);
    T.eq(count(r3, 'itemsSwat', function (v) { return v.entity === m3 && v.kart === y; }), 1);
    run(r3, 2);
    T.eq(count(r3, 'hit', function (v) { return v.item === 'melon'; }), 0, 'nobody squashed');
    T.eq(r3.entities.filter(function (e) { return e.type === 'melonMark'; }).length, 0, 'marker removed too');
  });

  /* ------------------------------------------------------------------ traps */
  T.test('puddle: dropped behind, the kart behind slides and spins, it stays for the next kart, then dries up', function () {
    var race = arena(2, 'zippy'), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 120, 0, 15); placeAt(race, b, 60, 0, 15); settle(race);
    use(race, a, 'puddle');
    var p = race.entities.filter(function (e) { return e.type === 'juicePuddle'; })[0];
    T.ok(p && p.model === 'puddle' && p.owner === a.idx, 'puddle down');
    T.ok(p.d < a.d - 2 && p.d > a.d - 6, 'behind the kart (puddle d ' + p.d.toFixed(1) + ', kart d ' + a.d.toFixed(1) + ')');
    T.eq(count(race, 'itemsDrop', function (v) { return v.item === 'puddle' && v.entity === p; }), 1);
    var px = p.x, pz = p.z, speedAfter = -1, hitT = -1;
    placeAt(race, a, 300, 0);
    run(race, 6, function (r) { return [{}, T.follower(r, b, 0)]; }, function (r) {
      if (hitT < 0 && b.fx.spin > 0) hitT = r.t;
      if (hitT > 0 && speedAfter < 0 && r.t - hitT > 0.3) speedAfter = b.speed;
      return speedAfter >= 0;
    });
    var h = find(race, 'hit', function (v) { return v.item === 'puddle'; });
    T.eq(h.length, 1, 'one hit');
    T.ok(h[0].kart === b && h[0].kind === 'spin' && h[0].source === a && h[0].entity === p, 'b spun by a\'s puddle');
    T.ok(speedAfter > 4, 'b slides on (speed ' + speedAfter.toFixed(1) + ' m/s 0.3 s after)');
    T.ok(p.alive, 'puddle still there');
    T.eq(count(race, 'itemsTrap', function (v) { return v.kart === b && v.result === 'hit'; }), 1);
    /* more victims dry it up (SR.items.tuning.puddle.victims in all) */
    var V = SR.items.tuning.puddle.victims;
    T.ok(V >= 2, 'a puddle catches more than one kart');
    for (var n = 1; n < V; n++) {
      placeAt(race, b, 250, 0); run(race, 1.6);         /* the puddle ignores the same kart for 1.5 s */
      b.fx.invuln = 0; b.fx.spin = 0; b.fx.dizzy = 0;
      placeAt(race, b, p.d - 8, p.lat, 14);
      run(race, 2, function (r) { return [{}, T.follower(r, b, p.lat)]; }, function () { return !p.alive || b.fx.spin > 0; });
    }
    T.eq(count(race, 'hit', function (v) { return v.item === 'puddle'; }), V, V + ' slides');
    T.ok(!p.alive && count(race, 'entityDespawn', function (v) { return v.entity === p && v.reason === 'dried'; }) === 1, 'dried up');
    T.ok(px === p.x && pz === p.z, 'never moved');
    /* on chill a puddle catches one kart only (kinder to the pack) */
    var r2 = arena(2, 'chill'), a2 = r2.humans[0], b2 = r2.humans[1];
    placeAt(r2, a2, 120, 0, 15); placeAt(r2, b2, 60, 0, 15); settle(r2);
    use(r2, a2, 'puddle'); placeAt(r2, a2, 300, 0);
    var p2 = r2.entities[0];
    run(r2, 6, function (r) { return [{}, T.follower(r, b2, 0)]; }, function () { return !p2.alive; });
    T.eq(count(r2, 'hit', function (v) { return v.item === 'puddle' && v.kart === b2; }), 1, 'chill: b slid');
    T.ok(!p2.alive && count(r2, 'entityDespawn', function (v) { return v.entity === p2 && v.reason === 'dried'; }) === 1, 'chill: dried after one kart');
  });

  T.test('puddle and whoopee: the dropper reversing straight back is safe for 2.5 s', function () {
    ['puddle', 'whoopee'].forEach(function (id) {
      var race = arena(2), a = race.humans[0];
      placeAt(race, a, 100, 0, 0); settle(race);
      use(race, a, id);
      run(race, 2.2, function () { return [{ brake: true }, {}]; });
      T.ok(a.vf < -2, id + ': reversed (' + a.vf.toFixed(1) + ' m/s)');
      T.eq(count(race, 'hit'), 0, id + ': owner untouched');
    });
  });

  T.test('whoopee: first kart over it goes up with a toot, huge hang time, lands dizzy; then it is gone', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 140, 0, 10); placeAt(race, b, 80, 0, 15); settle(race);
    use(race, a, 'whoopee');
    var w = race.entities.filter(function (e) { return e.type === 'whoopeeCushion'; })[0];
    T.ok(w && w.model === 'whoopee', 'cushion down');
    placeAt(race, a, 300, 0);
    run(race, 9, function (r) { return [{}, T.follower(r, b, w.lat)]; }, function () {
      return count(race, 'land', function (v) { return v.kart === b; }) > 0;
    });
    var h = find(race, 'hit', function (v) { return v.item === 'whoopee'; });
    T.eq(h.length, 1, 'one launch');
    T.ok(h[0].kart === b && h[0].kind === 'launch' && h[0].source === a, 'b launched by a');
    T.eq(SR.entities.get('whoopeeCushion').hitWord, 'Toot!');
    T.eq(SR.items.get('whoopee').hitWord, 'Toot!');
    var land = find(race, 'land', function (v) { return v.kart === b; })[0];
    T.ok(land && land.dizzy, 'lands dizzy');
    T.ok(land.airTime > 2.2, 'absurd hang time: ' + land.airTime.toFixed(2) + ' s');
    T.ok(!w.alive && count(race, 'entityDespawn', function (v) { return v.entity === w && v.reason === 'hit'; }) === 1, 'cushion used up');
    /* with a bubble: blocked and the cushion is still used up */
    var r2 = arena(2), a2 = r2.humans[0], b2 = r2.humans[1];
    placeAt(r2, a2, 140, 0); placeAt(r2, b2, 100, 0, 15); settle(r2);
    use(r2, a2, 'whoopee'); placeAt(r2, a2, 300, 0);
    use(r2, b2, 'bubble');
    run(r2, 5, function (r) { return [{}, T.follower(r, b2, 0)]; }, function () { return r2.entities.length === 0; });
    T.eq(count(r2, 'shieldBlock', function (v) { return v.kart === b2 && v.item === 'whoopee'; }), 1, 'bubble blocks the launch');
    T.eq(count(r2, 'hit'), 0);
    T.eq(r2.entities.length, 0, 'cushion gone');
    /* invulnerable karts roll over without a toot and leave it for the next kart */
    var r3 = arena(2), a3 = r3.humans[0], b3 = r3.humans[1];
    placeAt(r3, a3, 140, 0); placeAt(r3, b3, 100, 0, 15); settle(r3);
    use(r3, a3, 'whoopee'); placeAt(r3, a3, 300, 0);
    b3.fx.invuln = 5;
    run(r3, 5, function (r) { return [{}, T.follower(r, b3, 0)]; }, function () { return b3.d > 150; });
    T.eq(count(r3, 'hitImmune'), 1, 'one hitImmune, not one per frame');
    T.eq(r3.entities.length, 1, 'still there');
  });

  /* ------------------------------------------------------------------ soda */
  T.test('soda: ~2 s foamy boost that ignores grass and bonks a rammed kart aside once', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 30, 0, 10); placeAt(race, b, 50, 0.6, 0); settle(race);
    use(race, a, 'soda');
    T.ok(a.fx.boost > 1.9 && a.fx.boost <= 2.0 && a.boostSource === 'soda' && a.boostRam && a.boostIgnoreGrass, 'boost on');
    T.eq(count(race, 'boost', function (v) { return v.kart === a && v.source === 'soda'; }), 1);
    var lat0 = b.lat;
    run(race, 2.2, function (r) { return [T.follower(r, a, 0), {}]; });
    var h = find(race, 'hit', function (v) { return v.item === 'soda'; });
    T.eq(h.length, 1, 'one ram hit');
    T.ok(h[0].kart === b && h[0].kind === 'spin' && h[0].source === a, 'b spun by a');
    T.ok(Math.abs(b.lat - lat0) > 1.5, 'b bonked aside: ' + (b.lat - lat0).toFixed(1) + ' m');
    T.eq(count(race, 'itemsRam', function (v) { return v.kart === a && v.victim === b; }), 1, 'one ram event');
    T.ok(count(race, 'statusEnd', function (v) { return v.kart === a && v.kind === 'boost'; }) === 1, 'boost ended after ~2 s');
    T.eq(count(race, 'hit', function (v) { return v.kart === a; }), 0, 'rammer fine');
  });

  /* ------------------------------------------------------------------ bubble */
  T.test('bubble: shield for 10 s that eats exactly one hit', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 50, 0); placeAt(race, b, 100, 0); settle(race);
    use(race, a, 'bubble');
    T.near(a.fx.shield, 10, 1e-9, 'ten seconds');
    T.eq(count(race, 'shieldUp', function (v) { return v.kart === a; }), 1);
    T.eq(SR.sim.applyHit(race, a, { kind: 'spin', source: b, item: 'berry' }), 'blocked', 'first hit blocked');
    a.fx.invuln = 0;
    T.eq(SR.sim.applyHit(race, a, { kind: 'spin', source: b, item: 'berry' }), 'hit', 'second hit lands');
    /* timeout */
    var r2 = arena(2), c = r2.humans[0];
    use(r2, c, 'bubble');
    run(r2, 10.2);
    T.eq(count(r2, 'shieldPop', function (v) { return v.kart === c && v.reason === 'timeout'; }), 1, 'pops after 10 s');
  });

  /* ------------------------------------------------------------------ bees */
  T.test('bees: the swarm flies up the track faster than any kart to the leader and pesters it for 3 s', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 20, 0); placeAt(race, b, 330, 2, 20); settle(race);
    T.eq(SR.items.get('bees').target(race, a), b, 'targets the leader');
    use(race, a, 'bees');
    var s = race.entities.filter(function (e) { return e.type === 'beeSwarm'; })[0];
    T.ok(s && s.model === 'bee' && s.swattable && !s.hidden && s.data.phase === 'fly', 'swarm flying');
    var t0 = race.t, pesterFrames = 0, onHead = 0, hiddenFrames = 0;
    run(race, 15, function (r) { return [{}, T.follower(r, b, 2)]; }, function () { return !s.alive; });
    var arrive = find(race, 'hit', function (v) { return v.item === 'bees'; });
    T.eq(arrive.length, 1, 'one wobble hit');
    T.ok(arrive[0].kart === b && arrive[0].kind === 'wobble' && arrive[0].source === a && arrive[0].entity === s, 'b pestered by a\'s bees');
    var flyT = arrive[0].t - t0, closing = (330 - 20 + 20 * flyT) / flyT;
    T.ok(closing > 45, 'swarm speed ' + closing.toFixed(0) + ' m/s beats any kart (turbo boost ~41)');
    T.eq(count(race, 'itemsBeesArrive', function (v) { return v.kart === b && v.result === 'hit'; }), 1);
    T.eq(count(race, 'statusEnd', function (v) { return v.kart === b && v.kind === 'wobble'; }), 1, 'wobble wore off');
    var done = find(race, 'entityDespawn', function (v) { return v.entity === s; });
    T.ok(done.length === 1 && done[0].reason === 'done', 'swarm left: ' + (done[0] && done[0].reason));
    T.near(done[0].t - arrive[0].t, 3, 0.1, 'pestered ~3 s');
    /* hidden while pestering, on the head */
    var r2 = arena(2), a2 = r2.humans[0], b2 = r2.humans[1];
    placeAt(r2, a2, 20, 0); placeAt(r2, b2, 120, 0, 15); settle(r2);
    use(r2, a2, 'bees');
    var s2 = r2.entities[0];
    run(r2, 10, function (r) { return [{}, T.follower(r, b2, 0)]; }, function () {
      if (s2.alive && s2.data.phase === 'pester') { pesterFrames++; if (s2.hidden) hiddenFrames++; if (SR.dist(s2.x, s2.z, b2.x, b2.z) < 0.6) onHead++; }
      return !s2.alive;
    });
    T.ok(pesterFrames > 150 && hiddenFrames === pesterFrames && onHead >= pesterFrames - 1, 'hidden and on the head (' + onHead + '/' + pesterFrames + ')');
  });

  T.test('bees: the leader\'s bees go to the racer behind; never at the user; bubble blocks; waits out blinking', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 200, 0); placeAt(race, b, 120, 0, 10); settle(race);
    T.eq(SR.sim.leader(race), a);
    T.eq(SR.items.get('bees').target(race, a), b, 'leader\'s bees target the racer behind');
    use(race, a, 'bees');
    run(race, 6, function (r) { return [{}, T.follower(r, b, 0)]; });
    T.eq(count(race, 'hit', function (v) { return v.kart === b && v.item === 'bees'; }), 1, 'b pestered');
    T.eq(count(race, 'hit', function (v) { return v.kart === a; }), 0, 'user never');
    /* bubble */
    var r2 = arena(2), a2 = r2.humans[0], b2 = r2.humans[1];
    placeAt(r2, a2, 20, 0); placeAt(r2, b2, 200, 0); settle(r2);
    use(r2, b2, 'bubble'); use(r2, a2, 'bees');
    var s2 = r2.entities.filter(function (e) { return e.type === 'beeSwarm'; })[0];
    run(r2, 6);
    T.eq(count(r2, 'shieldBlock', function (v) { return v.kart === b2 && v.item === 'bees'; }), 1, 'bubble blocks the bees');
    T.ok(!s2.alive && count(r2, 'entityDespawn', function (v) { return v.entity === s2 && v.reason === 'blocked'; }) === 1, 'swarm gives up');
    T.eq(count(r2, 'hit'), 0);
    /* blinking target: the swarm hovers until it can sting, without spamming hitImmune */
    var r3 = arena(2), a3 = r3.humans[0], b3 = r3.humans[1];
    placeAt(r3, a3, 20, 0); placeAt(r3, b3, 100, 0); settle(r3);
    b3.fx.invuln = 3; b3.fxDur.invuln = 3;
    use(r3, a3, 'bees');
    run(r3, 6);
    T.eq(count(r3, 'hitImmune'), 0, 'no hitImmune spam');
    var h3 = find(r3, 'hit', function (v) { return v.kart === b3 && v.item === 'bees'; });
    T.ok(h3.length === 1 && h3[0].t >= 3, 'stung once the blinking stopped (t ' + (h3[0] && h3[0].t.toFixed(2)) + ')');
  });

  T.test('bees: a honk swats them off your head and the wobble stops at once', function () {
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 20, 0); placeAt(race, b, 90, 0); settle(race);
    use(race, a, 'bees');
    var s = race.entities[0];
    run(race, 4, null, function () { return s.data.phase === 'pester'; });
    T.eq(s.data.phase, 'pester');
    run(race, 0.5);
    T.ok(b.fx.wobble > 2, 'wobbling');
    b.fx.spin = 0;
    use(race, b, 'honker');
    T.ok(!s.alive && count(race, 'entityDespawn', function (v) { return v.entity === s && v.reason === 'swatted'; }) === 1, 'swatted');
    run(race, 0.1);
    T.eq(b.fx.wobble, 0, 'wobble over');
    T.eq(count(race, 'statusEnd', function (v) { return v.kart === b && v.kind === 'wobble'; }), 1, 'statusEnd wobble');
  });

  /* ------------------------------------------------------------------ honker */
  T.test('honker: HONK spins karts in 5.5 m, shoves to 8 m, swats hostile berries, not your own', function () {
    var race = arena(5), a = race.humans[0], b = race.humans[1], o = others(race), c = o[0], d = o[1], e = o[2];
    placeAt(race, a, 100, 0); placeAt(race, b, 103.5, 1.5); placeAt(race, c, 100, 7); placeAt(race, d, 115, 0); placeAt(race, e, 96, -2.5);
    settle(race);
    e.fx.invuln = 2;                                              /* blinking: shoved, not spun */
    var fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    var hostile = SR.sim.spawnEntity(race, 'berryShot', { x: a.x + fx * 8, z: a.z + fz * 8, y: 0.7, vx: -fx * 20, vz: -fz * 20, owner: d.idx, item: 'berry' });
    var mine = SR.sim.spawnEntity(race, 'berryShot', { x: a.x + fx * 5, z: a.z + fz * 5, y: 0.7, vx: fx * 30, vz: fz * 30, owner: a.idx, item: 'berry' });
    var cv0 = [c.vx, c.vz];
    use(race, a, 'honker');
    T.eq(SR.items.get('honker').useWord, 'HONK!');
    T.eq(count(race, 'hit', function (v) { return v.kart === b && v.kind === 'spin' && v.item === 'honker' && v.source === a; }), 1, 'b (3.8 m) spun');
    T.eq(count(race, 'hit', function (v) { return v.kart === c || v.kart === d || v.kart === a; }), 0, 'c (7 m), d (15 m) and the honker not spun');
    T.eq(count(race, 'hitImmune', function (v) { return v.kart === e && v.item === 'honker'; }), 1, 'blinking e immune');
    T.ok(Math.abs(c.vx - cv0[0]) + Math.abs(c.vz - cv0[1]) > 3, 'c shoved aside');
    T.ok(SR.len2d(d.vx, d.vz) < 0.01, 'd untouched');
    T.ok(!hostile.alive && count(race, 'itemsSwat', function (v) { return v.entity === hostile; }) === 1, 'hostile berry swatted');
    T.ok(mine.alive, 'own berry not swatted');
    var hk = find(race, 'itemsHonk')[0];
    T.ok(hk && hk.kart === a && hk.radius === 8 && hk.victims.length === 1 && hk.swatted === 1, 'itemsHonk payload');
    T.ok(hk.shoved.indexOf(c) >= 0 && hk.shoved.indexOf(e) >= 0, 'shoved list');
    var ring = race.entities.filter(function (x) { return x.type === 'honkRing'; })[0];
    T.ok(ring && ring.model === 'honk-ring' && ring.radius === 0, 'ring visual, no contact');
    var r0 = ring.data.radius;
    run(race, 0.3);
    T.ok(ring.data.radius > r0 + 4 && ring.scale > 1.5, 'ring grows: ' + ring.data.radius.toFixed(1) + ' m');
    run(race, 0.3);
    T.ok(!ring.alive, 'ring gone');
  });

  /* ------------------------------------------------------------------ odds */
  T.test('odds: leaders get light gadgets, the back gets soda, melon and bees; the leader never rolls bees', function () {
    var race = T.race({ track: 'items-test-loop', seed: 3 }), k = race.karts[0], table = [];
    for (var rank = 1; rank <= 8; rank++) {
      k.rank = rank;
      var tally = {}, N = 6000;
      SR.ITEM_IDS.forEach(function (id) { tally[id] = 0; });
      for (var i = 0; i < N; i++) tally[SR.sim.rollItem(race, k)]++;
      SR.ITEM_IDS.forEach(function (id) { tally[id] /= N; });
      table[rank] = tally;
    }
    T.log('rank   ' + SR.ITEM_IDS.map(function (id) { return (id + '      ').slice(0, 7); }).join(''));
    for (rank = 1; rank <= 8; rank++) {
      T.log(rank + '      ' + SR.ITEM_IDS.map(function (id) { return ((table[rank][id] * 100).toFixed(0) + '%      ').slice(0, 7); }).join(''));
    }
    T.eq(table[1].bees, 0, 'leader never rolls bees');
    var light1 = table[1].puddle + table[1].whoopee + table[1].berry + table[1].bubble;
    T.ok(light1 > 0.85, 'leader: puddle/whoopee/berry/bubble ' + (light1 * 100).toFixed(0) + '%');
    var heavy8 = table[8].soda + table[8].melon + table[8].bees;
    T.ok(heavy8 > 0.6, 'last: soda/melon/bees ' + (heavy8 * 100).toFixed(0) + '%');
    SR.ITEM_IDS.forEach(function (id) { T.ok(table[4][id] > 0.02 && table[5][id] > 0.02, 'middle can roll ' + id); });
    T.ok(table[8].soda > table[1].soda * 2 && table[8].melon > table[2].melon * 3, 'strong gadgets grow toward the back');
    /* other pack sizes map onto the 8 places: 2 karts -> 1st and 8th */
    var r2 = T.race({ track: 'items-test-loop', seed: 3, karts: 2 }), lead = r2.karts[0];
    lead.rank = 1; var bees = 0;
    for (i = 0; i < 2000; i++) if (SR.sim.rollItem(r2, lead) === 'bees') bees++;
    T.eq(bees, 0, 'leader of a 2-kart race never rolls bees');
  });

  /* ------------------------------------------------------------------ AI + full races */
  function realTracks() { return SR.TRACK_IDS.filter(function (id) { return SR.tracks.has(id); }); }

  T.test('AI: every gadget (and so every aiHint) gets used in real races', function () {
    var tracks = realTracks().length ? realTracks() : ['items-test-loop'];
    var report = [];
    SR.ITEM_IDS.forEach(function (id, n) {
      var used = 0, landed = 0;
      for (var s = 0; s < 2 && !used; s++) {
        var race = T.race({ track: tracks[(n + s) % tracks.length], cls: 'zippy', seed: 300 + n * 7 + s, laps: 2, items: [id], log: true });
        T.runRace(race, { maxSeconds: 400, keepGoing: true, until: function (r) { return r.karts.every(function (k) { return k.finished; }); } });
        used += count(race, 'itemUse', function (v) { return v.item === id; });
        landed += count(race, 'hit', function (v) { return v.item === id; }) + count(race, 'shieldUp');
      }
      report.push(id + ' ' + used + '/' + landed);
      T.ok(used > 0, 'AI used ' + id + ' (' + SR.items.get(id).aiHint + ')');
    });
    T.log('uses/lands per gadget-only race: ' + report.join(', '));
  });

  T.test('owner safety and clean-up over full gadget races; deterministic', function () {
    var tracks = realTracks().length ? realTracks() : ['items-test-loop'];
    function sig(race) {
      return race.log.filter(function (e) { return e.type === 'hit' || e.type === 'itemUse'; })
        .map(function (e) { return e.type[0] + e.kart.idx + (e.item || '') + Math.round(e.t * 60); }).join(',');
    }
    var self = 0, nan = 0, leftovers = 0, sigs = [];
    for (var s = 0; s < 6; s++) {
      var race = T.race({ track: tracks[s % tracks.length], cls: ['chill', 'zippy', 'turbo'][s % 3], seed: 40 + s, laps: 2, log: true });
      var drops = {};
      T.runRace(race, { maxSeconds: 500, keepGoing: true, until: function (r) { return r.karts.every(function (k) { return k.finished; }); },
        each: function (r) {
          r.events.forEach(function (e) {
            if (e.type === 'itemsDrop') drops[e.entity.id] = e.t;
            if (e.type === 'hit' && e.source === e.kart) {
              var tr = e.entity && drops[e.entity.id] != null ? e.t - drops[e.entity.id] : 0;
              if (!(e.item === 'puddle' || e.item === 'whoopee') || tr < 2.5) self++;
            }
          });
          r.karts.forEach(function (k) { if (!T.finite(k)) nan++; });
        } });
      /* 7 s later every flying gadget has landed, popped or expired */
      T.runRace(race, { maxSeconds: 7, keepGoing: true });
      race.entities.forEach(function (e) {
        if (!e.hazard && e.type !== 'juicePuddle' && e.type !== 'whoopeeCushion') { leftovers++; T.log('left over: ' + e.type + ' age ' + e.age.toFixed(1)); }
      });
      if (s < 2) sigs.push(sig(race));
    }
    T.eq(self, 0, 'nobody hurt by their own gadget right after using it');
    T.eq(nan, 0, 'no NaN');
    T.eq(leftovers, 0, 'no flying gadget left over at the end');
    var again = T.race({ track: tracks[0], cls: 'chill', seed: 40, laps: 2, log: true });
    T.runRace(again, { maxSeconds: 500, keepGoing: true, until: function (r) { return r.karts.every(function (k) { return k.finished; }); } });
    T.eq(sig(again), sigs[0], 'same seed, same gadget story');
  });

  /* ------------------------------------------------------------------ balance */
  T.test('balance: rolled / used / landed per gadget, hits per kart, catch-up (SR_BALANCE=300 for the full table)', function () {
    var N = BALANCE || 18, tracks = realTracks().length ? realTracks() : ['items-test-loop'], classes = SR.CLASS_IDS;
    var G = {}; SR.ITEM_IDS.forEach(function (id) { G[id] = { rolled: 0, used: 0, victims: 0, blocked: 0, immune: 0 }; });
    var per = { chill: [], zippy: [], turbo: [] }, perG = { chill: [], zippy: [], turbo: [] }, kidHits = [], kidRank = [], unfinished = 0, rescues = 0;
    var corr = [], baseWinnerWins = 0, fastestWins = 0, winners = {}, backGain = [], hazardHits = 0;
    function spearman(a, b) {           /* a, b: rank arrays by kart idx */
      var n = a.length, s = 0;
      for (var i = 0; i < n; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
      return 1 - 6 * s / (n * (n * n - 1));
    }
    function finishRanks(race) { return race.karts.map(function (k) { return k.finished ? k.finishRank : k.rank; }); }
    function fullRace(cfg, inputs) {
      var race = T.race(cfg);
      T.runRace(race, { maxSeconds: 900, keepGoing: true, inputs: inputs && inputs(race),
        until: function (r) { return r.karts.every(function (k) { return k.finished; }); } });
      return race;
    }
    var t0 = Date.now();
    for (var s = 0; s < N; s++) {
      var cls = classes[s % 3], tid = tracks[Math.floor(s / 3) % tracks.length], seed = 5000 + s;
      var withKid = cls === 'chill' && s % 2 === 0;
      var cfg = { track: tid, cls: cls, seed: seed, log: true };
      if (withKid) cfg.players = [{ racer: 'capy' }];
      var race = fullRace(cfg, withKid ? function (r) { var kid = T.kid(r, r.humans[0], seed); return function () { return [kid()]; }; } : null);
      race.log.forEach(function (e) {
        if (e.type === 'roulette') G[e.item].rolled++;
        else if (e.type === 'itemUse') G[e.item].used++;
        else if (e.type === 'hit' && G[e.item]) G[e.item].victims++;
        else if (e.type === 'shieldBlock' && G[e.item]) G[e.item].blocked++;
        else if (e.type === 'hitImmune' && G[e.item]) G[e.item].immune++;
        else if (e.type === 'hit' && !G[e.item]) hazardHits++;
      });
      race.karts.forEach(function (k) {
        per[cls].push(k.tally.hitsTaken); rescues += k.tally.rescues;
        perG[cls].push(race.log.filter(function (e) { return e.type === 'hit' && e.kart === k && G[e.item]; }).length);
        if (!k.finished) unfinished++;
      });
      if (withKid) { kidHits.push(race.humans[0].tally.hitsTaken); kidRank.push(race.humans[0].finishRank); }
      else {
        /* the same race with no gadgets: how much do gadgets reshuffle the order? */
        var base = fullRace({ track: tid, cls: cls, seed: seed, items: [] });
        var rb = finishRanks(base), ri = finishRanks(race);
        corr.push(spearman(rb, ri));
        var bw = rb.indexOf(1);
        if (ri[bw] === 1) baseWinnerWins++;
        var fastest = race.karts.slice().sort(function (x, y) { return y.top - x.top || x.idx - y.idx; })[0];
        if (fastest.finishRank === 1) fastestWins++;
        /* catch-up: the bottom three without gadgets, how many places do they gain with them */
        race.karts.forEach(function (k) { if (rb[k.idx] >= 6) backGain.push(rb[k.idx] - ri[k.idx]); });
      }
      race.karts.forEach(function (k) { if (k.finishRank === 1) winners[k.racerId] = (winners[k.racerId] || 0) + 1; });
    }
    function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : NaN; }
    function pct(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN; }
    function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
    var races = N;
    T.log(races + ' races on ' + tracks.join('/') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s); per race:');
    T.log(pad('gadget', 9) + pad('rolled', 8) + pad('used', 8) + pad('victims', 9) + pad('blocked', 9) + pad('immune', 8) + 'victims/use');
    SR.ITEM_IDS.forEach(function (id) {
      var g = G[id];
      T.log(pad(id, 9) + pad((g.rolled / races).toFixed(2), 8) + pad((g.used / races).toFixed(2), 8) + pad((g.victims / races).toFixed(2), 9) +
        pad((g.blocked / races).toFixed(2), 9) + pad((g.immune / races).toFixed(2), 8) + (g.used ? (g.victims / g.used).toFixed(2) : '-'));
    });
    ['chill', 'zippy', 'turbo'].forEach(function (c) {
      if (per[c].length) T.log('hits taken per kart per race, ' + c + ': all ' + avg(per[c]).toFixed(2) + ' avg / p95 ' + pct(per[c], 0.95) + ' / max ' + Math.max.apply(null, per[c]) +
        '; gadgets only ' + avg(perG[c]).toFixed(2) + ' / p95 ' + pct(perG[c], 0.95) + ' / max ' + Math.max.apply(null, perG[c]));
    });
    if (kidHits.length) T.log('kid on chill: hits avg ' + avg(kidHits).toFixed(2) + ' max ' + Math.max.apply(null, kidHits) + '; places ' + kidRank.join(' '));
    T.log('track hazard hits per race ' + (hazardHits / races).toFixed(2) + '; rescues ' + rescues + '; unfinished ' + unfinished);
    if (corr.length) {
      T.log('order with vs without gadgets: Spearman avg ' + avg(corr).toFixed(2) + '; no-gadget winner still wins ' + baseWinnerWins + '/' + corr.length +
        '; fastest-stat kart wins ' + fastestWins + '/' + corr.length + '; bottom three gain ' + avg(backGain).toFixed(2) + ' places on average');
    }
    T.log('winners: ' + Object.keys(winners).map(function (k) { return k + ' ' + winners[k]; }).join(', '));
    T.eq(unfinished, 0, 'every kart finishes');
    SR.ITEM_IDS.forEach(function (id) { T.ok(G[id].rolled > 0 && G[id].used > 0, id + ' rolled and used'); });
    if (per.chill.length) {
      T.ok(pct(perG.chill, 0.95) <= 5, 'on chill 95% of karts take at most 5 gadget hits a race (p95 ' + pct(perG.chill, 0.95) + ')');
      T.ok(pct(per.chill, 0.95) <= 6, 'on chill 95% of karts are hit at most 6 times a race, track gags included (p95 ' + pct(per.chill, 0.95) + ')');
    }
    if (kidHits.length) T.ok(Math.max.apply(null, kidHits) <= 7, 'the kid is never hit more than ~6 times on chill: max ' + Math.max.apply(null, kidHits));
    if (corr.length >= 3) {
      T.ok(avg(corr) > 0.1 && avg(corr) < 0.95, 'driving still matters but gadgets reshuffle: Spearman ' + avg(corr).toFixed(2));
      T.ok(avg(backGain) > 0, 'the back catches up a bit: ' + avg(backGain).toFixed(2));
    }
  });
};
