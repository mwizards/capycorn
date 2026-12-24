/* Core tests for the simulation lane: track, sim, status effects, entities,
 * pickups, determinism, timing. Run: node snack-rally/dev/test.js core */
'use strict';
module.exports = function (T) {
  var SR = T.SR;

  /* A deliberately hard layout (hairpin ~20 m radius, ramp, mud, boost) so the
   * sim is proven on tighter corners than the easy stub track. Test-only id. */
  SR.tracks.register('test-hairpin', {
    name: 'Test Hairpin', width: 7, shoulder: 8,
    points: [[0, 0], [0, 60], [0, 110], [6, 134], [20, 142], [34, 134], [40, 110], [40, 70], [52, 40],
      [90, 30], [130, 50], [160, 90], [200, 100], [230, 60], [220, 0], [180, -50], [120, -80], [60, -85], [15, -60]],
    features: [
      { type: 'lunchboxes', d: 60, count: 3 },
      { type: 'zone', kind: 'mud', d: 330, len: 25, lat: 4, width: 6 },
      { type: 'ramp', d: 420, lat: 0, width: 10 },
      { type: 'boost', d: 520, lat: 0 },
      { type: 'lunchboxes', d: 600, count: 3 }
    ]
  });
  /* huge open circle for handling measurements */
  var pad = [];
  for (var i = 0; i < 16; i++) { var a = i / 16 * Math.PI * 2; pad.push([Math.sin(a) * 600, Math.cos(a) * 600, 150, 8]); }
  SR.tracks.register('test-pad', { points: pad });

  function count(race, type, pred) {
    return race.log.filter(function (e) { return e.type === type && (!pred || pred(e)); }).length;
  }
  function checkRanks(race) {
    var seen = {};
    race.karts.forEach(function (k) {
      T.ok(k.rank >= 1 && k.rank <= race.karts.length, 'rank in range');
      T.ok(!seen[k.rank], 'duplicate rank ' + k.rank);
      seen[k.rank] = 1;
    });
  }
  function placeAt(race, k, d, lat, back) {
    var p = race.track.pointAt(d, lat || 0);
    k.x = p.x; k.z = p.z; k.y = 0; k.vx = k.vz = k.vy = 0; k.vf = 0;
    k.heading = back ? SR.wrapAngle(p.heading + Math.PI) : p.heading;
    var pr = race.track.project(k.x, k.z, -1, k.proj); k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
  }

  T.test('track builds, validates and projects round-trip', function () {
    ['grove', 'test-hairpin'].forEach(function (id) {
      var tr = SR.track.get(id), v = SR.track.validate(tr);
      T.ok(v.ok, id + ' validate errors: ' + v.errors.join('; '));
      T.ok(tr.length > 300 && tr.length < 3000, id + ' length ' + tr.length);
      T.log(id + ': length ' + tr.length.toFixed(0) + ' m, ' + tr.n + ' samples, ' + tr.G + ' gates, min radius ' +
        v.minRadius.toFixed(1) + ' m' + (v.warnings.length ? ', warnings: ' + v.warnings.join('; ') : ''));
      for (var d = 0; d < tr.length; d += 37) {
        [-5, 0, 6].forEach(function (lat) {
          var p = tr.pointAt(d, lat), pr = tr.project(p.x, p.z, -1);
          var dd = Math.abs(SR.mod(pr.d - d + tr.length / 2, tr.length) - tr.length / 2);
          /* offset points inside a tight corner map slightly non-linearly onto the centre line */
          T.ok(dd < (lat ? 0.6 : 0.1), id + ' d round-trip at ' + d + ' lat ' + lat + ': ' + pr.d);
          T.near(pr.lat, lat, 0.15, id + ' lat round-trip at d=' + d);
        });
      }
      /* windowed search follows a moving point all the way round */
      var hint = -1;
      for (d = 0; d < tr.length * 1.02; d += 0.9) {
        var q = tr.pointAt(d, 3), r = tr.project(q.x, q.z, hint);
        hint = r.i;
        T.ok(Math.abs(SR.mod(r.d - d + tr.length / 2, tr.length) - tr.length / 2) < 0.5, id + ' windowed follow at ' + d);
      }
      var s = tr.surface(tr.project(tr.pointAt(10, tr.samples[5].hw + 3).x, tr.pointAt(10, tr.samples[5].hw + 3).z, -1));
      T.eq(s.kind, 'shoulder', id + ' shoulder surface');
    });
    var tr2 = SR.track.get('test-hairpin');
    var mud = tr2.pointAt(340, 4), ms = tr2.surface(tr2.project(mud.x, mud.z, -1));
    T.ok(ms.zone && ms.zone.kind === 'mud', 'mud zone found');
  });

  T.test('8 AI karts finish 3 laps in every class and track (no NaN, inside walls, ranks permutation)', function () {
    ['grove', 'test-hairpin'].forEach(function (tid) {
      ['chill', 'zippy', 'turbo'].forEach(function (cls) {
        var race = T.race({ track: tid, cls: cls, seed: 11, log: true });
        var L = race.track.length, bad = 0, nan = 0;
        T.runRace(race, { maxSeconds: 900, each: function (r) {
          r.karts.forEach(function (k) {
            if (!T.finite(k)) nan++;
            if (Math.abs(k.lat) > k.proj.wall + 0.05) bad++;
          });
          if (r.frame % 7 === 0) checkRanks(r);
        } });
        T.eq(nan, 0, tid + '/' + cls + ' NaN states');
        T.eq(bad, 0, tid + '/' + cls + ' kart outside barrier');
        T.eq(race.phase, 'done', tid + '/' + cls + ' race ended');
        race.karts.forEach(function (k) { T.ok(k.finished, tid + '/' + cls + ' ' + k.racerId + ' finished'); });
        checkRanks(race);
        var times = race.karts.map(function (k) { return k.finishTime; });
        var best = Math.min.apply(null, times), worst = Math.max.apply(null, times);
        var top = race.cls.top;
        T.ok(best > 3 * L / (top * 1.4), tid + '/' + cls + ' too fast: ' + best);
        T.ok(worst < 3 * L / (top * 0.45), tid + '/' + cls + ' too slow: ' + worst);
        var topSp = Math.max.apply(null, race.karts.map(function (k) { return k.tally.topSpeed; }));
        var rescues = race.karts.reduce(function (a, k) { return a + k.tally.rescues; }, 0);
        var walls = race.karts.reduce(function (a, k) { return a + k.tally.walls; }, 0);
        T.log(tid + '/' + cls + ': finish ' + best.toFixed(1) + '-' + worst.toFixed(1) + ' s, best lap ' +
          Math.min.apply(null, race.karts.map(function (k) { return Math.min.apply(null, k.lapTimes); })).toFixed(1) +
          ' s, top speed seen ' + topSp.toFixed(1) + ' m/s, hits ' + count(race, 'hit') + ', bonks ' + count(race, 'bonk') +
          ', walls ' + walls + ', rescues ' + rescues + ', pickups ' + count(race, 'pickup'));
        T.ok(rescues <= 4, tid + '/' + cls + ' too many rescues: ' + rescues);
      });
    });
  });

  T.test('determinism: same seed identical, different seed differs', function () {
    function finish(seed) {
      var race = T.race({ track: 'grove', cls: 'zippy', seed: seed });
      T.runRace(race, { maxSeconds: 600 });
      return race.karts.map(function (k) { return k.racerId + ':' + k.finishTime.toFixed(6) + ':' + k.x.toFixed(6); }).join(',');
    }
    var a = finish(42), b = finish(42), c = finish(43);
    T.eq(a, b, 'same seed same result');
    T.ok(a !== c, 'different seed should differ');
  });

  T.test('human kart on steady gas + simple follower finishes and ends the race', function () {
    ['chill', 'turbo'].forEach(function (cls) {
      ['grove', 'test-hairpin'].forEach(function (tid) {
        var race = T.race({ track: tid, cls: cls, seed: 3, players: [{ racer: 'capy' }], log: true });
        var me = race.humans[0];
        T.eq(me.rank, 5, 'human starts mid-pack');
        T.runRace(race, { maxSeconds: 900, inputs: function (r) { return [T.follower(r, me, 0)]; } });
        T.ok(me.finished, tid + '/' + cls + ' human finished');
        T.eq(race.phase, 'done', 'race done when the human finished');
        T.eq(count(race, 'raceEnd'), 1, 'one raceEnd');
        T.ok(me.autopilot, 'autopilot after finish');
        T.log(tid + '/' + cls + ': steady-gas human finished ' + me.finishRank + ' of 8 in ' + me.finishTime.toFixed(1) + ' s');
        var res = SR.sim.results(race);
        T.eq(res.length, 8, 'results length');
        T.ok(res.every(function (r, i) { return r.rank === i + 1 && isFinite(r.time); }), 'results ranks/times');
      });
    });
  });

  T.test('two humans start mid-pack side by side', function () {
    var race = T.race({ track: 'grove', players: [{ racer: 'capy' }, { racer: 'sparkle' }] });
    T.eq(race.humans.length, 2);
    T.eq(race.humans[0].player, 0); T.eq(race.humans[1].player, 1);
    T.eq(race.humans[0].idx, 3); T.eq(race.humans[1].idx, 4);
  });

  T.test('reversing over the line (and a whole lap backwards) never counts', function () {
    var race = T.race({ track: 'grove', seed: 5, countdown: 0, players: [{ racer: 'capy' }], karts: 1, log: true });
    var me = race.karts[0], L = race.track.length;
    T.runRace(race, { maxSeconds: 30, until: function () { return me.lap === 1 && me.d > 15 && me.d < L / 2; },
      inputs: function (r) { return [T.follower(r, me)]; } });
    T.eq(me.lap, 1, 'on lap 1 after crossing');
    T.runRace(race, { maxSeconds: 20, until: function () { return me.d > L - 25; },
      inputs: function () { return [{ brake: true, steer: 0 }]; } });
    T.ok(me.d > L - 25, 'reversed behind the line, d=' + me.d.toFixed(1));
    T.runRace(race, { maxSeconds: 20, until: function () { return me.d > 30 && me.d < L / 2; },
      inputs: function (r) { return [T.follower(r, me)]; } });
    T.eq(me.lap, 1, 'driving forward again over the line does not add a lap');
    T.eq(count(race, 'lap'), 0, 'no lap events');
    /* walk a whole lap backwards by teleport */
    for (var d = me.d; d > me.d - L - 20; d -= 1.0) {
      var p = race.track.pointAt(d, 0);
      me.x = p.x; me.z = p.z; me.vx = me.vz = 0; me.heading = SR.wrapAngle(p.heading + Math.PI);
      SR.sim.step(race, [{}]);
      me.lostT = 0;
    }
    T.eq(me.lap, 1, 'a backwards lap does not count');
    T.eq(count(race, 'lap'), 0, 'still no lap events');
    T.ok(count(race, 'wrongWay', function (e) { return e.on; }) >= 1, 'wrong-way shown while going backwards');
  });

  T.test('kart parked off-road facing backwards is bubble-rescued onto the road facing forward', function () {
    var race = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'momo' }], karts: 1, log: true });
    var me = race.karts[0];
    SR.sim.step(race, [{}]);
    placeAt(race, me, 200, race.track.pointAt(200, 0).hw + 4, true);
    T.runRace(race, { maxSeconds: 7, inputs: function () { return [{}]; }, until: function (r) {
      return count(r, 'rescue', function (e) { return e.phase === 'end'; }) > 0; } });
    T.ok(race.t > 3, 'not rescued too early: ' + race.t.toFixed(2));
    T.eq(count(race, 'rescue', function (e) { return e.phase === 'start'; }), 1, 'rescue started');
    T.eq(count(race, 'rescue', function (e) { return e.phase === 'end'; }), 1, 'rescue ended');
    T.ok(Math.abs(me.lat) < me.proj.hw, 'back on the road, lat=' + me.lat.toFixed(1));
    var s = race.track.samples[me.si];
    T.ok(Math.sin(me.heading) * s.tx + Math.cos(me.heading) * s.tz > 0.95, 'facing forward');
    T.ok(me.fx.invuln > 0, 'blinking after the drop');
    /* stuck against a wall with gas held also gets rescued */
    var race2 = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'capy' }], karts: 1, log: true });
    var k2 = race2.karts[0];
    SR.sim.step(race2, [{}]);
    var wallLat = race2.track.pointAt(300, 0).hw + race2.track.pointAt(300, 0).sh - 0.7;
    placeAt(race2, k2, 300, wallLat);
    k2.heading = SR.wrapAngle(race2.track.pointAt(300, 0).heading - Math.PI / 2);   /* nose into the right wall */
    var d0 = k2.raceDist;
    T.runRace(race2, { maxSeconds: 3.5, inputs: function () { return [{ gas: 1 }]; } });
    /* gate: the barrier swings the nose round, so a kart pinned nose-first
     * into the wall with gas held drives free (or is rescued) within 3.5 s */
    T.ok(k2.raceDist > d0 + 15 || count(race2, 'rescue') >= 1,
      'nose-in-the-wall kart is not stuck: progress ' + (k2.raceDist - d0).toFixed(1) + ' m');
    var sNow = race2.track.samples[k2.si];
    T.ok(Math.sin(k2.heading) * sNow.tx + Math.cos(k2.heading) * sNow.tz > 0.8, 'and it ends up facing forward');
    /* a kart that cannot move at all with gas held is rescued */
    var race3 = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'capy' }], karts: 1, log: true });
    var k3 = race3.karts[0];
    k3.speedMul = 0;
    T.runRace(race3, { maxSeconds: 4, inputs: function () { return [{ gas: 1 }]; } });
    T.eq(count(race3, 'rescue', function (e) { return e.phase === 'start' && e.reason === 'lost'; }), 1, 'immobile kart with gas held is rescued');
  });

  T.test('every status kind applies, expires, and is blocked by shield and invulnerability', function () {
    ['spin', 'launch', 'squash', 'wobble'].forEach(function (kind) {
      var race = T.race({ track: 'grove', seed: 9, countdown: 0, karts: 2, items: [], log: true });
      var k = race.karts[0];
      T.runRace(race, { maxSeconds: 3 });
      T.eq(SR.sim.applyHit(race, k, { kind: kind, item: 'test' }), 'hit', kind + ' applies');
      T.ok(k.fx[kind] > 0, kind + ' active');
      T.eq(count(race, 'hit', function (e) { return e.kart === k && e.kind === kind; }), 1, kind + ' hit event');
      T.eq(SR.sim.applyHit(race, k, { kind: 'spin' }), 'immune', kind + ': invulnerable right after');
      T.runRace(race, { maxSeconds: 5 });
      T.eq(k.fx[kind], 0, kind + ' expired');
      T.ok(count(race, 'statusEnd', function (e) { return e.kart === k && e.kind === kind; }) >= 1, kind + ' statusEnd');
      if (kind === 'launch') T.ok(count(race, 'land', function (e) { return e.kart === k && e.dizzy; }) === 1, 'launch lands dizzy');
      T.ok(k.fx.invuln === 0, 'invulnerability gone');
      SR.sim.giveShield(race, k, 10);
      T.eq(SR.sim.applyHit(race, k, { kind: kind }), 'blocked', kind + ' blocked by shield');
      T.eq(k.fx.shield, 0, 'shield popped');
      T.eq(k.fx[kind === 'launch' ? 'launch' : kind], 0, kind + ' not applied through shield');
      T.ok(count(race, 'shieldBlock') === 1 && count(race, 'shieldPop', function (e) { return e.reason === 'block'; }) === 1, 'shield events');
      T.ok(T.finite(k), 'finite after ' + kind);
    });
    var race = T.race({ track: 'grove', seed: 9, countdown: 0, karts: 1, items: [], log: true });
    SR.sim.giveShield(race, race.karts[0], 2);
    T.runRace(race, { maxSeconds: 2.5 });
    T.eq(count(race, 'shieldPop', function (e) { return e.reason === 'timeout'; }), 1, 'shield times out');
  });

  T.test('berry fired at a kart ahead hits it and emits the hit event', function () {
    var race = T.race({ track: 'grove', seed: 4, countdown: 0, players: [{ racer: 'capy' }, { racer: 'dash' }], karts: 2, log: true });
    var a = race.humans[0], b = race.humans[1];
    SR.sim.step(race, [{}, {}]);
    placeAt(race, a, 20, 0); placeAt(race, b, 45, 0);
    T.ok(SR.sim.giveItem(race, a, 'berry'), 'berry given');
    SR.sim.step(race, [{ use: true }, {}]);
    T.eq(count(race, 'itemUse', function (e) { return e.kart === a && e.item === 'berry'; }), 1, 'berry used');
    T.eq(a.item && a.item.uses, 2, 'two berries left');
    T.runRace(race, { maxSeconds: 2, inputs: function () { return [{}, {}]; } });
    T.eq(count(race, 'hit', function (e) { return e.kart === b && e.item === 'berry' && e.source === a && e.kind === 'spin'; }), 1, 'b hit by a berry');
    T.eq(count(race, 'entitySpawn'), 1); T.eq(count(race, 'entityDespawn', function (e) { return e.reason === 'hit'; }), 1);
    T.eq(race.entities.length, 0, 'berry removed');
    T.eq(a.tally.hitsGiven, 1);
  });

  T.test('soda boosts, ignores grass and spins a rammed kart', function () {
    var race = T.race({ track: 'grove', seed: 4, countdown: 0, players: [{ racer: 'capy' }, { racer: 'dash' }], karts: 2, log: true });
    var a = race.humans[0], b = race.humans[1];
    SR.sim.step(race, [{}, {}]);
    var hw = race.track.pointAt(60, 0).hw;
    placeAt(race, a, 30, hw + 3); placeAt(race, b, 52, hw + 3);
    SR.sim.giveItem(race, a, 'soda');
    T.runRace(race, { maxSeconds: 0.5, inputs: function () { return [{ gas: 1, use: true }, {}]; } });
    T.ok(a.fx.boost > 0 && a.boostSource === 'soda', 'boosting with soda');
    T.ok(a.surface === 'shoulder', 'on the grass');
    T.runRace(race, { maxSeconds: 1.2, inputs: function (r) { return [{ gas: 1, steer: T.follower(r, a, hw + 3).steer }, {}]; } });
    T.ok(a.tally.topSpeed > a.top * 1.1, 'grass did not slow the soda: ' + a.tally.topSpeed.toFixed(1));
    T.ok(count(race, 'hit', function (e) { return e.kart === b && e.item === 'soda'; }) === 1, 'rammed kart spun');
  });

  T.test('lunchboxes are picked up, roll a gadget and respawn; odds follow rank', function () {
    var race = T.race({ track: 'grove', seed: 8, countdown: 0, players: [{ racer: 'capy' }], karts: 1, log: true });
    var me = race.karts[0], box = race.boxes[0];
    T.ok(race.boxes.length >= 8, 'boxes placed: ' + race.boxes.length);
    SR.sim.step(race, [{}]);
    me.x = box.x; me.z = box.z;
    SR.sim.step(race, [{}]);
    T.eq(count(race, 'pickup', function (e) { return e.kart === me && e.got; }), 1, 'pickup');
    T.ok(!box.active, 'box gone');
    T.ok(me.roulette, 'roulette spinning');
    placeAt(race, me, box.d + 40, 0);
    T.runRace(race, { maxSeconds: 1.5, inputs: function () { return [{}]; } });
    T.ok(me.item && SR.items.has(me.item.id), 'gadget in hand');
    T.eq(count(race, 'roulette'), 1);
    T.runRace(race, { maxSeconds: 3, inputs: function () { return [{}]; } });
    T.ok(box.active, 'box respawned');
    T.eq(count(race, 'boxRespawn'), 1);
    /* rank-weighted odds: soda is rarer for the leader than for last place */
    var r2 = T.race({ track: 'grove', seed: 1 }), k = r2.karts[0], tallies = {};
    [1, 8].forEach(function (rank) {
      k.rank = rank; var soda = 0;
      for (var i = 0; i < 3000; i++) if (SR.sim.rollItem(r2, k) === 'soda') soda++;
      tallies[rank] = soda / 3000;
    });
    T.log('soda odds: 1st ' + (tallies[1] * 100).toFixed(0) + '%, 8th ' + (tallies[8] * 100).toFixed(0) + '%');
    T.ok(tallies[8] > tallies[1] * 2, 'back of the pack gets more soda');
  });

  T.test('countdown, zoomy start, lap and finish events', function () {
    var race = T.race({ track: 'grove', seed: 6, laps: 2, players: [{ racer: 'sparkle' }], log: true });
    var me = race.humans[0];
    var tSet = null;
    T.runRace(race, { maxSeconds: 400, inputs: function (r) {
      if (r.phase === 'countdown') return [{ gas: r.t > r.countdown - 0.8 ? 1 : 0 }];
      return [T.follower(r, me)];
    } });
    T.eq(count(race, 'countdown'), 2); T.eq(count(race, 'go'), 1);
    T.eq(count(race, 'zoomyStart', function (e) { return e.kart === me && e.power === 2; }), 1, 'zoomy start');
    T.eq(count(race, 'lap', function (e) { return e.kart === me; }), 1, 'one lap event in a 2-lap race');
    T.eq(count(race, 'finalLap', function (e) { return e.kart === me; }), 1, 'final lap');
    T.eq(count(race, 'finish', function (e) { return e.kart === me; }), 1, 'finish');
    T.eq(me.lapTimes.length, 2);
  });

  T.test('drift charges two stages and releases a boost', function () {
    var race = T.race({ track: 'test-pad', cls: 'zippy', countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [], log: true });
    var me = race.karts[0];
    T.runRace(race, { maxSeconds: 3, inputs: function () { return [{ gas: 1 }]; } });
    T.runRace(race, { maxSeconds: 2.4, inputs: function () { return [{ gas: 1, steer: 1, drift: true }]; } });
    T.eq(me.drift.stage, 2, 'stage 2 reached');
    SR.sim.step(race, [{ gas: 1 }]);
    T.eq(count(race, 'drift', function (e) { return e.phase === 'release' && e.stage === 2; }), 1, 'release');
    T.ok(me.fx.boost > 0 && me.boostSource === 'drift', 'drift boost');
  });

  T.test('handling numbers: acceleration and full-lock turn radius per class', function () {
    var tightest = SR.track.validate(SR.track.get('test-hairpin')).minRadius;
    ['chill', 'zippy', 'turbo'].forEach(function (cls) {
      function circle(frac, drift) {
        var race = T.race({ track: 'test-pad', cls: cls, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
        var k = race.karts[0], v = k.top * frac, ys = 0, ss = 0, n = 0;
        k.vx = Math.sin(k.heading) * v; k.vz = Math.cos(k.heading) * v; k.vf = v;
        for (var s = 0; s < 150; s++) {
          var h0 = k.heading;
          SR.sim.step(race, [{ gas: frac >= 1 ? 1 : (k.vf < v ? 1 : 0), steer: s > 4 ? 1 : 0, drift: drift && s > 4 }]);
          if (s > 60) { ys += Math.abs(SR.wrapAngle(k.heading - h0)) / SR.DT; ss += k.speed; n++; }
        }
        return { R: (ss / n) / (ys / n), v: ss / n };
      }
      var race = T.race({ track: 'test-pad', cls: cls, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
      var k = race.karts[0], t = 0;
      while (k.vf < k.top * 0.9 && t < 10) { SR.sim.step(race, [{ gas: 1 }]); t += SR.DT; }
      var full = circle(1, false), half = circle(0.6, false), drift = circle(1, true);
      T.log(cls + ': top ' + k.top.toFixed(1) + ' m/s, 0-90% in ' + t.toFixed(2) + ' s, full-lock radius at top ' +
        full.R.toFixed(1) + ' m (' + full.v.toFixed(1) + ' m/s), drifting ' + drift.R.toFixed(1) + ' m, at 60% speed ' + half.R.toFixed(1) + ' m');
      T.ok(t < 3, cls + ' accelerates quickly');
      T.ok(half.R < tightest, cls + ' radius at corner speed ' + half.R.toFixed(1) + ' vs tightest corner ' + tightest.toFixed(1));
      T.ok(drift.R < full.R, cls + ' drifting turns tighter');
      if (cls === 'chill') T.ok(full.R < tightest, 'chill full lock at top speed fits the tightest corner');
    });
  });

  T.test('timing: one sim step with 8 karts', function () {
    var race = T.race({ track: 'grove', cls: 'turbo', seed: 1 });
    SR.sim.run(race, 4);
    var ms = T.time(function () { SR.sim.step(race); }, 3000);
    var race2 = T.race({ track: 'grove', cls: 'turbo', seed: 1 });
    var whole = T.time(function () { T.runRace(race2, { maxSeconds: 600 }); }, 1);
    T.log('avg step ' + (ms * 1000).toFixed(1) + ' us with 8 karts; full 3-lap turbo race in ' + whole.toFixed(0) + ' ms');
    T.ok(ms < 0.5, 'step under 0.5 ms: ' + ms);
  });

  T.test('track hazards run through the entity system; track scripts, bus, ramps and mud work', function () {
    /* a hazard that rolls across the road and squashes whoever it touches */
    SR.entities.register('test-roller', {
      model: 'orange', radius: 1.5,
      init: function (race, e, opts) { e.data.base = opts.lat; e.data.speed = opts.speed || 6; },
      update: function (race, e, dt) {
        var lat = e.data.base + Math.sin(e.age * e.data.speed / 8) * 8;
        var p = race.track.pointAt(e.feature.d, lat);
        e.x = p.x; e.z = p.z; e.y = 1.5;
        SR.sim.moveEntity(race, e, 0);
      },
      onKart: function (race, e, kart) {
        SR.sim.applyHit(race, kart, { kind: 'squash', entity: e, item: 'roller', hazard: true });
        return false;
      }
    });
    var ticks = 0;
    SR.tracks.register('test-hazard', {
      points: SR.tracks.get('grove').points, width: 8.5,
      features: [{ type: 'hazard', entity: 'test-roller', d: 120, lat: 0, speed: 7 },
        { type: 'hazard', entity: 'nobody-registered-this', d: 300 },
        { type: 'ramp', d: 400, width: 17 }, { type: 'zone', kind: 'mud', d: 500, len: 30, width: 17 }],
      init: function (race) { race.trackState.inited = true; },
      update: function () { ticks++; }
    });
    var heard = [];
    var off = SR.events.on('hazard', function (e) { heard.push(e); });
    var race = T.race({ track: 'test-hazard', seed: 1, players: [{ racer: 'capy' }], log: true });
    var me = race.humans[0];
    T.ok(race.trackState.inited, 'track init ran');
    T.eq(race.entities.length, 1, 'hazard spawned at race creation');
    T.ok(race.entities[0].hazard && race.entities[0].ttl === Infinity && race.entities[0].owner === -1, 'hazard entity shape');
    T.ok(race.warnings.length === 1, 'missing behaviour reported, not thrown');
    var mudSpeed = 0, roadSpeed = 0;
    T.runRace(race, { maxSeconds: 200, inputs: function (r) { return [T.follower(r, me, 0)]; }, each: function (r) {
      if (me.lap === 2 && me.d > 510 && me.d < 525) mudSpeed = Math.max(mudSpeed, me.speed);
      if (me.lap === 2 && me.d > 600 && me.d < 640) roadSpeed = Math.max(roadSpeed, me.speed);
    } });
    off();
    T.ok(ticks > 100, 'track update ran');
    T.ok(count(race, 'hazard') > 0, 'hazard events: ' + count(race, 'hazard'));
    T.eq(heard.length, count(race, 'hazard'), 'bus delivered the same events');
    T.ok(heard[0].race === race && heard[0].kart && heard[0].entity, 'payload shape');
    T.ok(count(race, 'ramp', function (e) { return e.kart === me; }) >= 2, 'ramp launched the human every lap');
    T.ok(count(race, 'land', function (e) { return e.kart === me && e.airTime > 0.5; }) >= 2, 'ramp hang time');
    T.ok(mudSpeed > 0 && mudSpeed < roadSpeed * 0.8, 'mud slows: ' + mudSpeed.toFixed(1) + ' vs ' + roadSpeed.toFixed(1));
  });
};
