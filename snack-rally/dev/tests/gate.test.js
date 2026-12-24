/* SNACK RALLY - gate.test.js : the foundation check run before the feature lanes.
 * Owned by the skeleton gate; lanes add their own <lane>.test.js instead.
 *   node snack-rally/dev/test.js gate
 *   SR_STRESS=200 node snack-rally/dev/test.js gate     (the full 200-race sweep)
 * What it proves:
 *   - many races across seeds and classes: everyone finishes, nobody leaves the
 *     barrier, no NaN, nobody goes without progress for long;
 *   - a 7-year-old stand-in (T.kid) and a button-mashing monkey stay inside and
 *     never get stuck; hit costs and lap times are child-sized;
 *   - every gadget and track gag in the bible can be built from the public
 *     sim API alone (prototypes below use 'gate-*' ids, never the real ones);
 *   - the documented event list matches what the sim emits;
 *   - a Snack Cup runs end to end through SR.game and SR.modes alone. */
'use strict';
module.exports = function (T) {
  var SR = T.SR;
  var STRESS = +(process.env.SR_STRESS || 0);

  SR.tracks.register('gate-hairpin', {
    name: 'Gate Hairpin', width: 7, shoulder: 8,
    points: [[0, 0], [0, 60], [0, 110], [6, 134], [20, 142], [34, 134], [40, 110], [40, 70], [52, 40],
      [90, 30], [130, 50], [160, 90], [200, 100], [230, 60], [220, 0], [180, -50], [120, -80], [60, -85], [15, -60]],
    features: [{ type: 'lunchboxes', d: 60, count: 3 }, { type: 'ramp', d: 420, lat: 0, width: 10 },
      { type: 'boost', d: 520, lat: 0 }, { type: 'lunchboxes', d: 600, count: 3 }]
  });

  function count(race, type, pred) {
    return race.log.filter(function (e) { return e.type === type && (!pred || pred(e)); }).length;
  }
  function placeAt(race, k, d, lat, speed) {
    var p = race.track.pointAt(d, lat || 0);
    k.x = p.x; k.z = p.z; k.y = 0; k.vy = 0; k.heading = p.heading;
    k.vf = speed || 0; k.vx = Math.sin(p.heading) * k.vf; k.vz = Math.cos(p.heading) * k.vf;
    var pr = race.track.project(k.x, k.z, -1, k.proj); k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
    k.px = k.x; k.pz = k.z; k.ph = k.heading;
  }
  /* watches a race: NaN, barrier, ranks, longest stretch without progress per kart */
  function watcher() {
    var w = { nan: 0, outside: 0, badRanks: 0, worstNoProg: 0, worstWho: '', last: {}, np: {}, race: null };
    w.each = function (race) {
      var seen = {};
      if (w.race !== race) { w.race = race; w.last = {}; w.np = {}; }
      for (var i = 0; i < race.karts.length; i++) {
        var k = race.karts[i];
        if (!T.finite(k)) w.nan++;
        if (Math.abs(k.lat) > k.proj.wall + 0.05) w.outside++;
        if (seen[k.rank]) w.badRanks++; seen[k.rank] = 1;
        if (race.phase !== 'racing' || k.finished) continue;
        if (w.last[i] == null || k.raceDist > w.last[i] + 0.5) { w.last[i] = k.raceDist; w.np[i] = 0; }
        else {
          w.np[i] += SR.DT;
          if (w.np[i] > w.worstNoProg) { w.worstNoProg = w.np[i]; w.worstWho = race.track.id + '/' + race.cls.id + ' seed ' + race.seed + ' ' + k.racerId + ' at d=' + k.d.toFixed(0); }
        }
      }
    };
    return w;
  }

  T.test('stress: AI races across seeds and classes all finish inside the barrier (SR_STRESS=n for more)', function () {
    var n = STRESS || 12, classes = ['chill', 'zippy', 'turbo'], tracks = ['grove', 'gate-hairpin'];
    var w = watcher(), unfinished = 0, rescues = 0, maxRescues = 0, hits = 0, laps = { chill: [], zippy: [], turbo: [] };
    for (var s = 0; s < n; s++) {
      var cls = classes[s % 3], tid = tracks[Math.floor(s / 3) % 2];
      var race = T.race({ track: tid, cls: cls, seed: 1000 + s });
      T.runRace(race, { maxSeconds: 900, each: w.each, keepGoing: true, until: function (r) {
        return r.karts.every(function (k) { return k.finished; }); } });
      race.karts.forEach(function (k) {
        if (!k.finished) unfinished++;
        else if (tid === 'grove') laps[cls].push(Math.min.apply(null, k.lapTimes.slice(1)));
        rescues += k.tally.rescues; maxRescues = Math.max(maxRescues, k.tally.rescues); hits += k.tally.hitsTaken;
      });
    }
    function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : NaN; }
    T.log(n + ' races: rescues ' + rescues + ' (max ' + maxRescues + ' per kart), hits ' + hits + ', longest no-progress ' +
      w.worstNoProg.toFixed(2) + ' s (' + w.worstWho + '); median grove lap chill ' + med(laps.chill).toFixed(1) +
      ' s, zippy ' + med(laps.zippy).toFixed(1) + ' s, turbo ' + med(laps.turbo).toFixed(1) + ' s');
    T.eq(unfinished, 0, 'every kart finishes');
    T.eq(w.nan, 0, 'no NaN'); T.eq(w.outside, 0, 'nobody outside the barrier'); T.eq(w.badRanks, 0, 'ranks stay a permutation');
    T.ok(w.worstNoProg < 5, 'nobody goes 5 s without progress: ' + w.worstNoProg.toFixed(2) + ' s (' + w.worstWho + ')');
    T.ok(maxRescues <= 2, 'no kart needs more than 2 rescues in a race: ' + maxRescues);
  });

  T.test('a 7-year-old (T.kid) and a button-masher never escape, never get stuck, always finish', function () {
    var w = watcher(), ranks = [], rescues = 0, walls = 0;
    ['grove', 'gate-hairpin'].forEach(function (tid) {
      for (var s = 1; s <= 4; s++) {
        var race = T.race({ track: tid, cls: 'chill', seed: s, players: [{ racer: 'capy' }] });
        var me = race.humans[0], kid = T.kid(race, me, s);
        T.runRace(race, { maxSeconds: 900, inputs: function () { return [kid()]; }, each: w.each });
        T.ok(me.finished, tid + ' seed ' + s + ': the kid finishes');
        ranks.push(me.finishRank); rescues += me.tally.rescues; walls += me.tally.walls;
      }
    });
    T.log('kid on chill (stub AI, no rubber band yet): places ' + ranks.join(' ') + ', walls ' + walls + ', rescues ' + rescues +
      ', longest no-progress ' + w.worstNoProg.toFixed(1) + ' s');
    T.eq(w.outside, 0, 'kid stays inside'); T.eq(w.nan, 0, 'no NaN');
    T.ok(w.worstNoProg < 6, 'kid never loses more than 6 s in one go: ' + w.worstNoProg.toFixed(1) + ' (' + w.worstWho + ')');
    /* the monkey: random steering, gas, brake, drift and gadget presses at turbo */
    var out = 0, nan = 0;
    for (var m = 1; m <= 4; m++) {
      var r2 = T.race({ track: m % 2 ? 'grove' : 'gate-hairpin', cls: 'turbo', seed: m, countdown: 0, players: [{ racer: 'boss' }], items: ['soda', 'berry'] });
      var k = r2.humans[0], rng = new SR.RNG(m * 99), cur = { gas: 1 };
      T.runRace(r2, { maxSeconds: 90, keepGoing: true, inputs: function () {
        if (rng.chance(0.03)) cur = { steer: rng.range(-1, 1), gas: rng.chance(0.8) ? 1 : 0, brake: rng.chance(0.15), drift: rng.chance(0.3), use: rng.chance(0.2) };
        return [cur];
      }, each: function (r) {
        if (Math.abs(k.lat) > k.proj.wall + 0.05) out++;
        if (!T.finite(k)) nan++;
      } });
    }
    T.eq(out, 0, 'monkey stays inside'); T.eq(nan, 0, 'monkey never NaN');
  });

  T.test('driving numbers are child-sized: lap time, hit costs, nose-in-the-wall recovery', function () {
    function lapTime(cls, hit) {
      var race = T.race({ track: 'grove', cls: cls, seed: 3, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
      var me = race.humans[0];
      T.runRace(race, { maxSeconds: 200, keepGoing: true, until: function () { return me.lap >= 2; }, inputs: function (r) {
        if (hit && r.frame === 600) SR.sim.applyHit(r, me, { kind: hit });
        return [T.follower(r, me)];
      } });
      return race.t;
    }
    var report = [];
    ['chill', 'turbo'].forEach(function (cls) {
      var base = lapTime(cls, null), c = {};
      ['spin', 'squash', 'launch', 'wobble'].forEach(function (h) { c[h] = lapTime(cls, h) - base; });
      report.push(cls + ' lap ' + base.toFixed(1) + ' s; cost spin ' + c.spin.toFixed(2) + ' squash ' + c.squash.toFixed(2) +
        ' launch ' + c.launch.toFixed(2) + ' wobble ' + c.wobble.toFixed(2));
      if (cls === 'chill') T.ok(base > 35 && base < 70, 'a chill lap of the 954 m stub takes 35-70 s: ' + base.toFixed(1));
      T.ok(c.spin > 0.8 && c.spin < 3, cls + ' a spin-out costs 1-3 s: ' + c.spin.toFixed(2));
      T.ok(c.launch > 0.5 && c.launch < 3, cls + ' a launch costs under 3 s: ' + c.launch.toFixed(2));
      T.ok(c.squash < 2 && c.wobble < 2, cls + ' squash and wobble cost under 2 s');
    });
    T.log(report.join(' | '));
    /* head-on into the barrier at full chill speed: back to racing quickly */
    var race = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'capy' }], karts: 1, log: true });
    var k = race.humans[0];
    SR.sim.step(race, [{}]);
    var p = race.track.pointAt(300, 0);
    placeAt(race, k, 300, p.hw + p.sh - 4, 0);
    k.heading = SR.wrapAngle(p.heading - Math.PI / 2 + 0.15);
    k.vx = Math.sin(k.heading) * 18; k.vz = Math.cos(k.heading) * 18; k.vf = 18;
    var d0 = k.raceDist;
    T.runRace(race, { maxSeconds: 3, keepGoing: true, inputs: function () { return [{ gas: 1 }]; } });
    T.ok(count(race, 'wall') >= 1, 'it hit the wall');
    T.ok(k.raceDist - d0 > 20, 'and drives on along the barrier within 3 s: ' + (k.raceDist - d0).toFixed(1) + ' m');
  });

  T.test('interpolation fields: px/py/pz/ph hold the pose from before the last step', function () {
    var race = T.race({ track: 'grove', seed: 1, countdown: 0 });
    SR.sim.run(race, 2);
    var k = race.karts[2], x = k.x, z = k.z, h = k.heading;
    SR.sim.step(race, null);
    T.eq(k.px, x); T.eq(k.pz, z); T.eq(k.ph, h);
    T.ok(k.x !== x || k.z !== z, 'the kart moved');
    var e = SR.sim.spawnEntity(race, 'berryShot', { x: k.x, z: k.z, y: 1, vx: 5, owner: -1 });
    var ex = e.x;
    SR.sim.step(race, null);
    T.eq(e.px, ex, 'entities too');
  });

  /* ---------------------------------------------------------------------
   * Gadget prototypes built ONLY from the public API (the Items lane's job;
   * these prove the hooks exist and document one way to do each).
   * ------------------------------------------------------------------- */
  function arena(n) {
    var race = T.race({ track: 'grove', seed: 7, countdown: 0, players: [{ racer: 'capy' }, { racer: 'dash' }], karts: n || 2, items: [], log: true });
    SR.sim.step(race, [{}, {}]);
    race.karts.forEach(function (k) { if (!k.human) k.speedMul = 0; });       /* parked AI */
    return race;
  }
  var still = function () { return [{}, {}]; };

  T.test('gadget hooks: a homing lob splashes everyone within 5 m of the racer ahead', function () {
    SR.entities.register('gate-lob', {
      model: 'melon', radius: 0, gravity: 26, ttl: 5, swattable: true,
      init: function (race, e, o) { e.data.target = o.target; },
      update: function (race, e, dt) {
        var t = race.karts[e.data.target];
        if (t) {   /* home in: aim the horizontal velocity at where the target is when we land */
          var tl = Math.max(0.05, (e.vy + Math.sqrt(Math.max(0, e.vy * e.vy + 2 * e.gravity * e.y))) / e.gravity);
          e.vx = SR.lerp(e.vx, (t.x - e.x) / tl + t.vx, 0.2); e.vz = SR.lerp(e.vz, (t.z - e.z) / tl + t.vz, 0.2);
        }
        SR.sim.moveEntity(race, e, dt);
      },
      onGround: function (race, e) {
        SR.sim.kartsNear(race, e.x, e.z, 5).forEach(function (k) {
          SR.sim.applyHit(race, k, { kind: 'squash', source: race.karts[e.owner] || null, item: 'gate-melon', entity: e });
        });
        SR.sim.despawn(race, e, 'splash');
      }
    });
    SR.items.register('gate-melon', {
      name: 'Test Lob', aiHint: 'lob-ahead', odds: [0, 0, 0, 0, 0, 0, 0, 0],
      target: function (race, k) { return SR.sim.kartAhead(race, k); },
      use: function (race, k, ctx) {
        var t = ctx.def.target(race, k);
        SR.sim.spawnEntity(race, 'gate-lob', { x: k.x, y: 2, z: k.z, vy: 16, owner: k.idx, item: 'gate-melon', target: t ? t.idx : -1 });
      }
    });
    var race = arena(3), a = race.humans[0], b = race.humans[1], c = race.karts.filter(function (k) { return !k.human; })[0];
    placeAt(race, a, 20, 0); placeAt(race, b, 60, -2); placeAt(race, c, 60, 7);
    SR.sim.step(race, still());
    T.ok(SR.sim.kartAhead(race, a) === b || SR.sim.kartAhead(race, a) === c, 'someone is ahead');
    SR.sim.giveItem(race, a, 'gate-melon');
    /* aim at b explicitly to keep the test about the hooks */
    SR.items.get('gate-melon').target = function () { return b; };
    SR.sim.step(race, [{ use: true }, {}]);
    T.runRace(race, { maxSeconds: 3, keepGoing: true, inputs: still });
    T.eq(count(race, 'hit', function (e) { return e.kart === b && e.kind === 'squash' && e.source === a && e.item === 'gate-melon'; }), 1, 'target squashed');
    T.eq(count(race, 'hit', function (e) { return e.kart === c || e.kart === a; }), 0, 'karts 9 m away and the thrower are fine');
    T.eq(count(race, 'entityDespawn', function (e) { return e.reason === 'splash'; }), 1, 'the lob splashed');
  });

  T.test('gadget hooks: a dropped trap spins the kart behind and stays for the next one', function () {
    SR.entities.register('gate-puddle', {
      model: 'puddle', radius: 1.8, height: 1.5, ttl: 20, ownerGrace: 1.0,
      onKart: function (race, e, k) {
        SR.sim.applyHit(race, k, { kind: 'spin', source: race.karts[e.owner] || null, item: 'gate-puddle', entity: e });
        return false;                                  /* stays on the road */
      }
    });
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 60, 0); placeAt(race, b, 25, 0, 12);
    var e = SR.sim.spawnEntity(race, 'gate-puddle', { x: a.x - Math.sin(a.heading) * (a.R + 2), z: a.z - Math.cos(a.heading) * (a.R + 2), owner: a.idx, item: 'gate-puddle' });
    placeAt(race, a, 150, 0);
    T.runRace(race, { maxSeconds: 4, keepGoing: true, inputs: function (r) { return [{}, T.follower(r, b, 0)]; } });
    T.eq(count(race, 'hit', function (ev) { return ev.kart === b && ev.kind === 'spin' && ev.source === a && ev.entity === e; }), 1, 'b slid and spun');
    T.ok(e.alive, 'the puddle is still there for the next kart');
  });

  T.test('gadget hooks: a swarm flies up the track to the leader and pesters it for ~3 s', function () {
    SR.entities.register('gate-bees', {
      model: 'bee', radius: 0, ttl: 20, swattable: true,
      init: function (race, e, o) { e.data.target = o.target; e.data.d = e.d; e.data.phase = 'fly'; },
      update: function (race, e, dt) {
        var t = race.karts[e.data.target];
        if (!t) { SR.sim.despawn(race, e, 'lost'); return; }
        if (e.data.phase === 'fly') {
          var tr = race.track, gap = SR.mod(t.d - e.data.d, tr.length);
          e.data.d += Math.min(gap, 70 * dt);
          var p = tr.pointAt(e.data.d, t.lat * 0.5);
          e.x = p.x; e.z = p.z; e.y = 2.6; e.heading = p.heading;
          if (SR.dist(e.x, e.z, t.x, t.z) < 3) {
            var res = SR.sim.applyHit(race, t, { kind: 'wobble', duration: 3, source: race.karts[e.owner] || null, item: 'gate-bees', entity: e });
            if (res !== 'hit') { SR.sim.despawn(race, e, res); return; }
            e.data.phase = 'pester'; e.data.left = 3;
          }
        } else {
          e.x = t.x; e.z = t.z; e.y = t.y + 2.4;
          e.data.left -= dt;
          if (e.data.left <= 0) SR.sim.despawn(race, e, 'done');
        }
      }
    });
    var race = arena(2), a = race.humans[0], b = race.humans[1];
    placeAt(race, a, 20, 0); placeAt(race, b, 320, 2, 15);
    SR.sim.step(race, still());
    T.eq(SR.sim.leader(race), b, 'b leads');
    var bees = SR.sim.spawnEntity(race, 'gate-bees', { x: a.x, z: a.z, y: 2, owner: a.idx, target: SR.sim.leader(race).idx, item: 'gate-bees' });
    var nearHead = 0, frames = 0;
    T.runRace(race, { maxSeconds: 15, keepGoing: true, inputs: function (r) { return [{}, T.follower(r, b, 2)]; },
      until: function () { return !bees.alive; },
      each: function () { if (bees.data.phase === 'pester') { frames++; if (SR.dist(bees.x, bees.z, b.x, b.z) < 0.5) nearHead++; } } });
    var hitEv = race.log.filter(function (e) { return e.type === 'hit' && e.kart === b && e.kind === 'wobble' && e.item === 'gate-bees'; });
    T.eq(hitEv.length, 1, 'the leader got the bees');
    T.ok(hitEv[0].t < 10, 'they arrived in time: ' + hitEv[0].t.toFixed(1) + ' s');
    T.ok(frames > 150 && nearHead >= frames - 1, 'bees stay on the head while pestering (' + nearHead + ' of ' + frames + ' frames; the first is the arrival)');
    T.eq(count(race, 'statusEnd', function (e) { return e.kart === b && e.kind === 'wobble'; }), 1, 'wobble wore off');
    T.eq(count(race, 'entityDespawn', function (e) { return e.entity === bees && e.reason === 'done'; }), 1, 'swarm left');
  });

  T.test('gadget hooks: a radial shockwave spins nearby karts and swats incoming projectiles', function () {
    SR.entities.register('gate-ring', { model: 'honk-ring', radius: 0, ttl: 0.5, update: function (race, e) { e.scale = 1 + e.age * 4; } });
    SR.items.register('gate-honk', {
      name: 'Test Honk', aiHint: 'burst-near', odds: [0, 0, 0, 0, 0, 0, 0, 0],
      use: function (race, k) {
        SR.sim.kartsNear(race, k.x, k.z, 5, k).forEach(function (v) {
          if (SR.sim.applyHit(race, v, { kind: 'spin', source: k, item: 'gate-honk' }) === 'hit') {
            var dx = v.x - k.x, dz = v.z - k.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
            SR.sim.shove(race, v, dx / l * 8, dz / l * 8);
          }
        });
        SR.sim.entitiesNear(race, k.x, k.z, 9, function (e) { return e.swattable && e.owner !== k.idx; })
          .forEach(function (e) { SR.sim.despawn(race, e, 'swatted'); });
        SR.sim.spawnEntity(race, 'gate-ring', { x: k.x, z: k.z, owner: k.idx });
      }
    });
    var race = arena(3), a = race.humans[0], b = race.humans[1], c = race.karts.filter(function (k) { return !k.human; })[0];
    placeAt(race, a, 100, 0); placeAt(race, b, 103, 1.5); placeAt(race, c, 100, 7);
    var fx = Math.sin(a.heading), fz = Math.cos(a.heading);
    var berry = SR.sim.spawnEntity(race, 'berryShot', { x: a.x + fx * 7, z: a.z + fz * 7, y: 0.7, vx: -fx * 20, vz: -fz * 20, owner: c.idx, item: 'berry' });
    SR.sim.giveItem(race, a, 'gate-honk');
    SR.sim.step(race, [{ use: true }, {}]);
    T.eq(count(race, 'hit', function (e) { return e.kart === b && e.kind === 'spin' && e.item === 'gate-honk'; }), 1, 'b (3 m away) spun');
    T.eq(count(race, 'hit', function (e) { return e.kart === c || e.kart === a; }), 0, 'c (7 m away) and the honker are fine');
    T.ok(!berry.alive && count(race, 'entityDespawn', function (e) { return e.entity === berry && e.reason === 'swatted'; }) === 1, 'incoming berry swatted');
    T.ok(race.entities.some(function (e) { return e.type === 'gate-ring'; }), 'ring entity for the visual');
    var ghost = SR.sim.spawnEntity(race, 'gate-ring', { x: 0, z: 0, hidden: true });
    T.ok(ghost.hidden && ghost.active, 'entities carry hidden (render skips) and active (kart contact) flags');
  });

  /* ---------------------------------------------------------------------
   * Track gags built ONLY from the public API (the Tracks lane's job).
   * ------------------------------------------------------------------- */
  T.test('track hooks: a timed geyser pops karts only while it is blowing', function () {
    SR.entities.register('gate-geyser', {
      model: 'geyser', radius: 2.6, height: 4,
      init: function (race, e, o) { e.data.period = o.period || 3; e.data.on = o.on || 1.2; e.data.last = {}; },
      update: function (race, e) { e.active = SR.mod(race.t, e.data.period) < e.data.on; },
      onKart: function (race, e, k) {
        var last = e.data.last[k.idx];
        if (last != null && race.t - last < 1) return false;
        e.data.last[k.idx] = race.t;
        SR.sim.hop(race, k, 11, 'geyser');
        SR.sim.emit(race, 'hazard', { kart: k, entity: e, kind: 'geyser' });
        return false;
      }
    });
    var def = {}; var g = SR.tracks.get('grove'); for (var key in g) if (key !== 'id') def[key] = g[key];
    def.features = [{ type: 'hazard', entity: 'gate-geyser', d: 150, lat: 0, period: 2, on: 1.4 },
      { type: 'hazard', entity: 'gate-geyser', d: 450, lat: 0, period: 2, on: 1.4 }];
    SR.tracks.register('gate-geysers', def);
    var race = T.race({ track: 'gate-geysers', seed: 2, laps: 2, players: [{ racer: 'capy' }], log: true });
    var me = race.humans[0], wrong = 0;
    T.runRace(race, { maxSeconds: 200, inputs: function (r) { return [T.follower(r, me, 0)]; }, each: function (r) {
      r.events.forEach(function (e) { if (e.type === 'hazard' && !e.entity.active) wrong++; });
    } });
    var pops = count(race, 'hazard', function (e) { return e.kind === 'geyser'; });
    T.ok(pops >= 1, 'geysers popped karts: ' + pops);
    T.eq(wrong, 0, 'never while idle');
    T.ok(count(race, 'land', function (e) { return e.airTime > 0.5; }) >= 1, 'popped karts fly and land');
  });

  T.test('track hooks: a shallow-water shortcut beside the road is slow unless boosting; grass patches work inside a wide road', function () {
    var g = SR.tracks.get('grove'), pts = g.points.map(function (p) { return p.slice(); });
    pts[1] = [pts[1][0], pts[1][1], 20, 8];           /* widen the first straight to 20 m half-width */
    SR.tracks.register('gate-shortcut', {
      points: pts, width: 8.5, shoulder: 8,
      features: [{ type: 'zone', kind: 'shallow', d: 40, len: 70, lat: -14, width: 12 },
        { type: 'zone', kind: 'grass', d: 40, len: 70, lat: 14, width: 12 }]
    });
    function run(lat, boost) {
      var race = T.race({ track: 'gate-shortcut', seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
      var k = race.humans[0], best = 0, zone = null, surf = null;
      SR.sim.step(race, [{}]);
      placeAt(race, k, 20, lat, k.top * 0.9);
      T.runRace(race, { maxSeconds: 6, keepGoing: true, until: function () { return k.d > 105; }, inputs: function (r) {
        if (boost) SR.sim.giveBoost(r, k, 0.5, { power: 1.3, source: 'test', silent: true });
        return [T.follower(r, k, lat)];
      }, each: function () {
        if (k.d > 70 && k.d < 105) { best = Math.max(best, k.speed); zone = k.zone && k.zone.kind; surf = k.surface; }
      } });
      return { v: best, zone: zone, surf: surf, top: k.top };
    }
    var road = run(0), water = run(-14), wb = run(-14, true), grass = run(14);
    T.log('road ' + road.v.toFixed(1) + ' m/s, shallow ' + water.v.toFixed(1) + ' (boosting ' + wb.v.toFixed(1) + '), grass patch ' + grass.v.toFixed(1));
    T.eq(water.zone, 'shallow'); T.eq(water.surf, 'road', 'shallow counts as road (no rescue, no grass penalty)');
    T.ok(water.v < road.v * 0.7, 'shallow water is slow');
    T.ok(wb.v > road.v, 'boosting skims over it');
    T.eq(grass.zone, 'grass'); T.ok(grass.v < road.v * 0.65, 'grass patch is slow');
  });

  /* ---------------------------------------------------------------------
   * Contract drift: the event list in the core.js header is what sim emits.
   * ------------------------------------------------------------------- */
  T.test('every event the sim emits is documented in core.js, and vice versa', function () {
    var fs = require('fs'), path = require('path'), dir = path.resolve(__dirname, '../..');
    var sim = fs.readFileSync(path.join(dir, 'sim.js'), 'utf8'), core = fs.readFileSync(path.join(dir, 'core.js'), 'utf8');
    var emitted = {}, m, re = /emit\(race, '(\w+)'/g;
    while ((m = re.exec(sim))) emitted[m[1]] = 1;
    var block = core.slice(core.indexOf('SIM EVENTS'), core.indexOf('END SIM EVENTS'));
    T.ok(block.length > 100, 'core.js has a SIM EVENTS ... END SIM EVENTS block');
    var documented = {}, re2 = /^ \*\s+(\w+)\s+\{/gm;
    while ((m = re2.exec(block))) documented[m[1]] = 1;
    Object.keys(emitted).forEach(function (t) { T.ok(documented[t], 'sim emits "' + t + '" but core.js does not document it'); });
    Object.keys(documented).forEach(function (t) { T.ok(emitted[t], 'core.js documents "' + t + '" but sim never emits it'); });
  });

  T.test('AI honours gadget def.target and the per-class human cooldown', function () {
    SR.items.register('gate-seek', { name: 'Seek', aiHint: 'target-leader', odds: [0, 0, 0, 0, 0, 0, 0, 0],
      target: function (race) { return race.humans[0]; }, use: function () {} });
    var race = T.race({ track: 'grove', seed: 5, countdown: 0, players: [{ racer: 'capy' }], items: [] });
    var ai = race.karts.filter(function (k) { return !k.human; })[0], h = race.humans[0];
    SR.sim.step(race, [{}]);
    SR.sim.giveItem(race, ai, 'gate-seek');
    race.aiState.lastTargeted = {}; race.aiState.lastTargeted[h.idx] = race.t;
    var used = false;
    for (var i = 0; i < 60 * 6; i++) { if (SR.ai.think(race, ai).use) used = true; }
    T.ok(!used, 'no use on a human targeted < 8 s ago (chill)');
    race.aiState.lastTargeted[h.idx] = race.t - 9;
    for (i = 0; i < 60 * 6 && !used; i++) { if (SR.ai.think(race, ai).use) used = true; }
    T.ok(used, 'used once the cooldown is over');
  });

  /* ---------------------------------------------------------------------
   * UI and audio can run on events and the game API alone.
   * ------------------------------------------------------------------- */
  T.test('a Snack Cup runs end to end through SR.game and SR.modes; points survive a warp', function () {
    ['gl.js', 'models.js', 'fx.js', 'render.js', 'audio.js', 'input.js', 'ui.js', 'modes.js', 'scenery.js', 'game.js'].forEach(function (f) { T.load(f); });
    var g = SR.game, cup = SR.modes.cup, states = [], ends = 0, says = 0;
    var off1 = SR.events.on('state', function (ev) { states.push(ev.state); });
    var off2 = SR.events.on('raceEnd', function () { ends++; });
    var off3 = SR.events.on('say', function (ev) { if (ev.kart && ev.text) says++; });
    T.ok(cup.start({ demo: true, laps: 1, countdown: 0, seed: 3, players: 1 }), 'cup started');
    T.eq(g.config.mode, 'cup');
    var races = 0;
    for (var guard = 0; guard < 5 && cup.active; guard++) {
      g.warp(400);                                   /* whole race inside one warp */
      T.eq(g.state, 'results', 'race ' + (races + 1) + ' reaches results');
      races++;
      if (!cup.next()) break;
    }
    T.ok(!cup.active, 'cup over after ' + races + ' race(s) (' + cup.tracks.join(',') + ')');
    T.eq(races, cup.tracks.length, 'one race per track');
    var st = cup.standings(), sum = st.reduce(function (a, s) { return a + s.points; }, 0);
    T.eq(st.length, 8, 'eight racers in the standings');
    T.eq(sum, 39 * races, 'points 10..1 per race, counted even when the race ended inside a warp');
    T.ok(st.some(function (s) { return s.key === 'P1' && s.human; }), 'the human is P1');
    SR.render.say(g.race.karts[0], 'Hey!');
    T.ok(says >= 1, 'speech bubbles are announced on the bus as "say" (for voices)');
    /* gadget owners pick their own bubble words */
    SR.items.register('gate-word', { name: 'Word', hitWord: 'Toot!', useWord: 'HONK!', odds: [0, 0, 0, 0, 0, 0, 0, 0], use: function () {} });
    var heard = [], off4 = SR.events.on('say', function (ev) { heard.push(ev.text); });
    SR.render.reactions.hit({ type: 'hit', race: g.race, kart: g.race.karts[1], kind: 'launch', item: 'gate-word', entity: null });
    SR.render.reactions.itemUse({ type: 'itemUse', race: g.race, kart: g.race.karts[2], item: 'gate-word' });
    off4();
    T.ok(heard.indexOf('Toot!') >= 0 && heard.indexOf('HONK!') >= 0, 'hitWord / useWord reach the bubbles: ' + heard.join(','));
    g.quit(); T.eq(g.state, 'menu');
    off1(); off2(); off3();
    T.eq(ends, races, 'one raceEnd per race');
  });
};
