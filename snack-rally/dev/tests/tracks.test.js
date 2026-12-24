/* SNACK RALLY - tracks.test.js : the Tracks lane (tracks.js, scenery.js).
 *   node snack-rally/dev/test.js tracks
 *   SR_TRACK_SEEDS=20 node snack-rally/dev/test.js tracks    (full 20-seed sweep, ~20 s)
 * What it proves:
 *   - every track in SR.TRACK_IDS builds, validates with no warnings, have the
 *     straight the grid needs, keep boxes/gags off the grid, and every
 *     feature sits inside the barriers;
 *   - 8 AI karts finish 3 laps on every class and track, never rescued,
 *     never stuck, lap times in range;
 *   - a 7-year-old (T.kid) finishes every track on chill and never loses
 *     more than 6 s in one go;
 *   - every gag (orange, geyser, tumbleweed) and every zone (boost, ramp,
 *     boardwalk, shallow, sand) actually fires in real races;
 *   - the gags behave: oranges roll between the barriers and squash once,
 *     geysers pop only while blowing, tumbleweeds spin, everything is
 *     frozen in the countdown, oranges appear 8 s after GO;
 *   - the lagoon's shallow shortcut pays only with a boost;
 *   - scenery (render side, built in Node without GL) stays off the road and
 *     inside the draw-call and triangle budget. */
'use strict';
module.exports = function (T) {
  var SR = T.SR;
  var TRACKS = SR.TRACK_IDS.slice();
  var SEEDS = +(process.env.SR_TRACK_SEEDS || 3);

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
  function inGrid(tr, d) { return d > tr.length - 42 || d < 8; }
  /* watches a race: NaN, barrier, longest stretch without progress, zones */
  function watcher() {
    var w = { nan: 0, outside: 0, worstNoProg: 0, worstWho: '', last: {}, np: {}, race: null, zones: {} };
    w.each = function (race) {
      if (w.race !== race) { w.race = race; w.last = {}; w.np = {}; }
      for (var i = 0; i < race.karts.length; i++) {
        var k = race.karts[i];
        if (!T.finite(k)) w.nan++;
        if (Math.abs(k.lat) > k.proj.wall + 0.05) w.outside++;
        if (k.zone) w.zones[k.zone.kind] = (w.zones[k.zone.kind] || 0) + 1;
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
  function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : NaN; }

  T.test('tracks: every layout builds, validates with no warnings and respects the grid', function () {
    TRACKS.forEach(function (id) {
      var def = SR.tracks.get(id);
      T.ok(def, id + ' registered');
      var tr = SR.track.get(id), v = SR.track.validate(tr);
      T.ok(v.ok, id + ' valid: ' + v.errors.join('; '));
      T.eq(v.warnings.length, 0, id + ' warnings: ' + v.warnings.join('; '));
      T.ok(tr.length > 750 && tr.length < 1100, id + ' lap length ' + tr.length.toFixed(0) + ' m');
      T.ok(v.minRadius > 20, id + ' tightest corner radius ' + v.minRadius.toFixed(1) + ' m (turbo full-lock radius is ~15 m)');
      /* the grid sits 8-35 m behind the line: 45 m of straight before d=0, 20 after */
      for (var d = -48; d <= 20; d += 2) {
        var c = Math.abs(tr.sampleAt(d).curv);
        T.ok(c < 1 / 300, id + ' straight around the start line (d=' + d + ', radius ' + (1 / c).toFixed(0) + ')');
      }
      T.ok(def.name && def.difficulty >= 1 && def.difficulty <= 3 && def.music, id + ' has name, difficulty, music');
      T.ok(def.sky && def.fog && def.palette && def.light, id + ' has its look');
      T.ok(tr.boxRows.length >= 3, id + ' has lunchbox rows: ' + tr.boxRows.length);
      tr.features.forEach(function (f) {
        var p = tr.pointAt(f.d, 0);
        if (f.type === 'lunchboxes' || f.type === 'hazard' || f.type === 'gag' || f.type === 'boost' || f.type === 'ramp') {
          T.ok(!inGrid(tr, f.d), id + ' ' + f.type + ' at d=' + f.d.toFixed(0) + ' is off the grid');
        }
        if (f.type === 'lunchboxes') f.lats.forEach(function (l) { T.ok(Math.abs(l) < p.hw - 0.5, id + ' box on the road'); });
        if (f.type === 'hazard' || f.type === 'gag') T.ok(SR.entities.has(f.entity), id + ' gag ' + f.entity + ' has a behaviour');
      });
      tr.zones.forEach(function (z) {
        var p = tr.pointAt(z.d0 + z.len / 2, 0);
        T.ok(z.latMin >= -(p.hw + p.sh) && z.latMax <= p.hw + p.sh, id + ' zone ' + z.kind + ' inside the barriers');
      });
      /* the race starts clean */
      var race = T.race({ track: id, seed: 1 });
      T.eq(race.warnings.length, 0, id + ' race warnings: ' + race.warnings.join('; '));
    });
  });

  T.test('tracks: 8 AI karts finish 3 laps on every class, never rescued or stuck; lap times in range (SR_TRACK_SEEDS=n)', function () {
    var w = watcher(), unfinished = 0, rescues = 0, report = [], gags = {}, zones = {};
    TRACKS.forEach(function (id) {
      ['chill', 'zippy', 'turbo'].forEach(function (cls) {
        var laps = [];
        for (var s = 0; s < SEEDS; s++) {
          var race = T.race({ track: id, cls: cls, seed: 500 + s, log: true });
          T.runRace(race, { maxSeconds: 600, each: w.each, keepGoing: true, until: function (r) {
            return r.karts.every(function (k) { return k.finished; }); } });
          race.karts.forEach(function (k) {
            if (!k.finished) unfinished++;
            rescues += k.tally.rescues;
            laps.push.apply(laps, k.lapTimes.slice(1));
          });
          race.log.forEach(function (e) { if (e.type === 'hazard') { var key = e.entity ? e.entity.type : e.kind; gags[key] = (gags[key] || 0) + 1; } });
        }
        var m = med(laps);
        report.push(id + '/' + cls + ' ' + m.toFixed(1) + ' s');
        if (cls === 'chill') T.ok(m > 35 && m < 60, id + ' chill AI lap ' + m.toFixed(1) + ' s');
        if (cls === 'turbo') T.ok(m > 22 && m < 40, id + ' turbo AI lap ' + m.toFixed(1) + ' s');
      });
    });
    for (var k in w.zones) zones[k] = 1;
    T.log(SEEDS + ' seeds x 3 classes x ' + TRACKS.length + ' tracks; median AI laps: ' + report.join(', '));
    T.log('gag events: ' + JSON.stringify(gags) + '; zones driven: ' + Object.keys(zones).join(' ') +
      '; longest no-progress ' + w.worstNoProg.toFixed(2) + ' s (' + w.worstWho + ')');
    T.eq(unfinished, 0, 'every kart finishes');
    T.eq(rescues, 0, 'nobody needs a rescue');
    T.eq(w.nan, 0, 'no NaN'); T.eq(w.outside, 0, 'nobody outside the barrier');
    T.ok(w.worstNoProg < 4, 'nobody goes 4 s without progress: ' + w.worstNoProg.toFixed(2) + ' (' + w.worstWho + ')');
    ['orange', 'geyser', 'tumbleweed', 'puffer', 'bubbler', 'monkey', 'shroom', 'cheese', 'ufo'].forEach(function (g) { T.ok(gags[g] > 0, 'gag ' + g + ' fired: ' + (gags[g] || 0)); });
    ['boost', 'ramp', 'boardwalk', 'sand'].forEach(function (z) { T.ok(zones[z], 'zone ' + z + ' was driven'); });
    /* (the AI may or may not wade through the shallows or the jungle mud: it steers round both) */
  });

  T.test('tracks: a 7-year-old finishes every track on chill and never loses more than 6 s in one go', function () {
    var w = watcher(), out = [];
    TRACKS.forEach(function (id) {
      for (var s = 1; s <= Math.max(2, SEEDS); s++) {
        var race = T.race({ track: id, cls: 'chill', seed: s, players: [{ racer: 'capy' }], log: true });
        var me = race.humans[0], kid = T.kid(race, me, s);
        T.runRace(race, { maxSeconds: 600, inputs: function () { return [kid()]; }, each: w.each });
        T.ok(me.finished, id + ' seed ' + s + ': the kid finishes');
        var gagHits = count(race, 'hazard', function (e) { return e.kart === me && ['geyser', 'bubbles', 'boing', 'ufo'].indexOf(e.kind) < 0; });
        out.push(id + ':' + me.finishRank + (me.tally.rescues ? ' r' + me.tally.rescues : '') + ' (' + me.finishTime.toFixed(0) + ' s, gag hits ' + gagHits + ')');
        T.ok(gagHits <= 4, id + ' seed ' + s + ': gags hit the kid at most 4 times in 3 laps: ' + gagHits);
        T.ok(me.finishTime < 240, id + ' seed ' + s + ': the kid is done in under 4 minutes: ' + me.finishTime.toFixed(0));
      }
    });
    T.log('kid on chill: ' + out.join(', ') + '; longest no-progress ' + w.worstNoProg.toFixed(1) + ' s (' + w.worstWho + ')');
    T.eq(w.outside, 0, 'kid stays inside'); T.eq(w.nan, 0, 'no NaN');
    T.ok(w.worstNoProg < 6, 'never loses more than 6 s: ' + w.worstNoProg.toFixed(1));
  });

  T.test('tracks: a steady driver laps each track in 35-50 s on chill', function () {
    var out = [];
    TRACKS.forEach(function (id) {
      var race = T.race({ track: id, cls: 'chill', seed: 3, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
      var me = race.humans[0];
      T.runRace(race, { maxSeconds: 300, keepGoing: true, until: function () { return me.lap >= 3; },
        inputs: function (r) { return [T.follower(r, me)]; } });
      var lap = me.lapTimes[1];
      out.push(id + ' ' + lap.toFixed(1) + ' s');
      T.ok(lap > 35 && lap < 50, id + ' chill lap ' + lap.toFixed(1) + ' s');
    });
    T.log('steady-driver chill laps: ' + out.join(', '));
  });

  T.test('gags: oranges roll between the barriers, squash once, appear 8 s after GO', function () {
    var race = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [], log: true });
    var me = race.humans[0];
    T.eq(race.entities.length, 0, 'no oranges at GO');
    T.runRace(race, { maxSeconds: 7.9, keepGoing: true, inputs: function () { return [{}]; } });
    T.eq(race.entities.length, 0, 'still none at 7.9 s');
    T.runRace(race, { maxSeconds: 0.2, keepGoing: true, inputs: function () { return [{}]; } });
    var oranges = race.entities.filter(function (e) { return e.type === 'orange'; });
    T.eq(oranges.length, 3, 'three oranges rolling at 8 s');
    T.ok(oranges.every(function (e) { return e.hazard && e.model === 'orange' && e.radius > 1; }), 'hazard flags');
    /* they cover the whole road width and never leave the barrier */
    var o = oranges[0], minLat = 0, maxLat = 0;
    T.runRace(race, { maxSeconds: 20, keepGoing: true, inputs: function () { return [{}]; }, each: function () {
      minLat = Math.min(minLat, o.lat); maxLat = Math.max(maxLat, o.lat);
      T.ok(Math.abs(o.lat) + o.radius < o.proj.wall, 'orange inside the barrier');
    } });
    var hw = race.track.pointAt(o.feature.d, 0).hw;
    T.ok(minLat < -hw && maxLat > hw, 'it rolls from shoulder to shoulder: ' + minLat.toFixed(1) + '..' + maxLat.toFixed(1));
    /* a kart parked in its path is squashed exactly once */
    placeAt(race, me, o.feature.d, 0, 0);
    var hits0 = count(race, 'hit', function (e) { return e.kart === me; });
    T.runRace(race, { maxSeconds: 12, keepGoing: true, inputs: function () { return [{}]; }, until: function () {
      return count(race, 'hit', function (e) { return e.kart === me; }) > hits0; } });
    var h = race.log.filter(function (e) { return e.type === 'hit' && e.kart === me; }).pop();
    T.ok(h && h.kind === 'squash' && h.item === 'orange' && h.entity && h.entity.type === 'orange' && h.source === null, 'squashed by an orange');
    T.eq(count(race, 'hazard', function (e) { return e.kart === me && e.kind === 'squash'; }), 1, 'hazard event');
    T.eq(count(race, 'hitImmune', function (e) { return e.kart === me; }), 0, 'no hitImmune spam while touching it');
  });

  T.test('gags: geysers pop karts only while blowing; tumbleweeds spin; all frozen in the countdown', function () {
    /* frozen during the countdown */
    var race = T.race({ track: 'canyon', seed: 4, log: true });
    var tw = race.entities.filter(function (e) { return e.type === 'tumbleweed'; });
    T.eq(tw.length, 3, 'three tumbleweeds');
    var x0 = tw.map(function (e) { return e.x; });
    T.runRace(race, { maxSeconds: 2.5, keepGoing: true, until: function (r) { return r.phase !== 'countdown'; } });
    T.ok(tw.every(function (e, i) { return e.x === x0[i]; }), 'tumbleweeds frozen in the countdown');
    T.runRace(race, { maxSeconds: 1.5, keepGoing: true });
    T.ok(tw.some(function (e, i) { return e.x !== x0[i]; }), 'and blowing after GO');
    /* a tumbleweed spins a kart that sits in its path */
    var r2 = T.race({ track: 'canyon', seed: 4, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [], log: true });
    var me = r2.humans[0], t0 = r2.entities.filter(function (e) { return e.type === 'tumbleweed'; })[0];
    SR.sim.step(r2, [{}]);
    placeAt(r2, me, t0.feature.d, 0, 0);
    T.runRace(r2, { maxSeconds: 12, keepGoing: true, inputs: function () { placeAt(r2, me, t0.feature.d, 0, 0); return [{}]; },
      until: function () { return count(r2, 'hit') > 0; } });
    var h = r2.log.filter(function (e) { return e.type === 'hit'; })[0];
    T.ok(h && h.kart === me && h.kind === 'spin' && h.item === 'tumbleweed', 'tumbleweed spins the kart');
    T.ok(me.fx.spin <= 0.8 + 1e-9, 'a short spin');
    /* geysers */
    var r3 = T.race({ track: 'lagoon', seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [], log: true });
    var k3 = r3.humans[0], gs = r3.entities.filter(function (e) { return e.type === 'geyser'; });
    T.eq(gs.length, 3, 'three geysers');
    var wrong = 0, pops = 0, active = 0, steps = 0;
    T.runRace(r3, { maxSeconds: 30, keepGoing: true, inputs: function () {
      /* sit on the first geyser */
      if (k3.grounded) placeAt(r3, k3, gs[0].feature.d, gs[0].feature.lat, 0);
      return [{}];
    }, each: function (r) {
      steps++; if (gs[0].active) active++;
      r.events.forEach(function (e) {
        if (e.type === 'hazard') { pops++; if (!e.entity.active || e.kind !== 'geyser') wrong++; }
      });
    } });
    T.ok(pops >= 5, 'a kart parked on a geyser is popped again and again: ' + pops);
    T.eq(wrong, 0, 'never while the geyser rests');
    T.ok(active / steps > 0.2 && active / steps < 0.5, 'blows about a third of the time: ' + (active / steps).toFixed(2));
    T.eq(count(r3, 'hit', function (e) { return e.kart === k3; }), 0, 'a geyser pop is not a hit');
    T.ok(count(r3, 'land', function (e) { return e.kart === k3 && e.airTime > 0.6; }) >= 3, 'popped karts fly and land');
  });

  /* park a lone kart at (d, lat) of a gag and watch */
  function park(track, type, seconds, each) {
    var race = T.race({ track: track, seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [], log: true });
    var me = race.humans[0], e = race.entities.filter(function (q) { return q.type === type; })[0];
    T.ok(e && e.hazard && e.model === type, track + ' has a ' + type);
    T.runRace(race, { maxSeconds: seconds, keepGoing: true, each: function () { if (each) each(race, me, e); },
      inputs: function () { if (me.grounded && !(me.fx.spin > 0)) placeAt(race, me, e.feature.d, e.feature.lat || 0, 0); return [{}]; } });
    return { race: race, me: me, e: e, hits: race.log.filter(function (q) { return q.type === 'hit' && q.kart === me; }),
      pops: race.log.filter(function (q) { return q.type === 'hazard' && q.kart === me; }) };
  }
  T.test('wild gags: puffer, monkey and cheese hit; bubbler, shroom and ufo only pop', function () {
    var lo = 9, hi = 0;
    var r = park('tank', 'puffer', 20, function (race, me, e) { lo = Math.min(lo, e.radius); hi = Math.max(hi, e.radius); T.ok(Math.abs(e.lat) + e.radius < e.proj.wall, 'puffer inside the barrier'); });
    T.ok(r.hits.length && r.hits[0].kind === 'spin' && r.hits[0].item === 'puffer', 'puffer spins');
    T.ok(lo < 1.05 && hi > 1.6, 'it swells and shrinks: ' + lo.toFixed(2) + '..' + hi.toFixed(2));
    var low = 99, high = 0, latAtLow = 9;
    r = park('jungle', 'monkey', 12, function (race, me, e) { if (e.y < low) { low = e.y; latAtLow = e.lat; } high = Math.max(high, e.y); });
    T.ok(r.hits.length && r.hits[0].kind === 'spin' && r.hits[0].item === 'monkey', 'monkey spins');
    T.ok(low > 1 && low < 2 && high > 4 && Math.abs(latAtLow) < 1, 'it swings low over the middle, high at the sides: ' + low.toFixed(1) + '..' + high.toFixed(1));
    r = park('moon', 'cheese', 20);
    T.ok(r.hits.length && r.hits[0].kind === 'squash' && r.hits[0].item === 'cheese', 'cheese squashes');
    [['tank', 'bubbler', 'bubbles'], ['jungle', 'shroom', 'boing'], ['moon', 'ufo', 'ufo']].forEach(function (q) {
      var p = park(q[0], q[1], 30);
      T.eq(p.hits.length, 0, q[1] + ' never hurts');
      T.ok(p.pops.length >= 2 && p.pops.every(function (e) { return e.kind === q[2]; }), q[1] + ' pops: ' + p.pops.length);
      T.ok(p.race.log.some(function (e) { return e.type === 'land'; }), q[1] + ': the kart lands again');
    });
  });

  T.test('gravity: ramps float on the moon, drift hops and hits do not', function () {
    function air(track, why, vy, launch) {
      var race = T.race({ track: track, seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] }), k = race.humans[0], t = 0;
      SR.sim.step(race, [{}]);
      if (launch) SR.sim.applyHit(race, k, { kind: 'launch', power: vy }); else SR.sim.hop(race, k, vy, why);
      while (!k.grounded && t < 20) { SR.sim.step(race, [{}]); t += SR.DT; }
      return t;
    }
    T.near(air('moon', 'ramp', 8) / air('grove', 'ramp', 8), 2, 0.1, 'a moon jump lasts twice as long');
    T.ok(air('tank', 'ramp', 8) > air('grove', 'ramp', 8) * 1.3, 'the tank is floaty');
    T.near(air('moon', 'drift', 3.2), air('grove', 'drift', 3.2), 0.02, 'drift hops are the same');
    T.near(air('moon', null, 16, true), air('grove', null, 16, true), 0.02, 'whoopee launches are the same');
  });

  T.test('jungle: the ramp clears the river; without it you wade', function () {
    var P = SR.track.get('jungle').zones.filter(function (z) { return z.river; })[0];
    function run(lat) {
      var race = T.race({ track: 'jungle', seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] }), k = race.humans[0], wet = 0;
      SR.sim.step(race, [{}]); placeAt(race, k, P.d0 - 14, lat, k.top * 0.95);
      T.runRace(race, { maxSeconds: 8, keepGoing: true, until: function () { return k.d > P.d0 + P.len + 6; },
        inputs: function (r) { return [T.follower(r, k, lat)]; }, each: function () { if (k.grounded && k.zone && k.zone.kind === 'water') wet++; } });
      return wet;
    }
    T.eq(run(0), 0, 'over the ramp: dry'); T.ok(run(-7) > 10, 'beside the ramp: splash');
  });

  T.test('lagoon: the shallow inside of the Bay is a shortcut only with a boost', function () {
    var P = SR.tracks.get('lagoon').parts, d0 = P.bayIn.d0, d1 = P.bayOut.d0 + P.bayOut.len;
    function run(lat, boost) {
      var race = T.race({ track: 'lagoon', seed: 1, countdown: 0, players: [{ racer: 'capy' }], karts: 1, items: [] });
      var k = race.humans[0], t0 = null, zone = {};
      SR.sim.step(race, [{}]);
      placeAt(race, k, d0 - 20, 0, k.top * 0.95);
      T.runRace(race, { maxSeconds: 20, keepGoing: true, until: function () { return k.d > d1 && k.d < d1 + 50; }, inputs: function (r) {
        if (t0 === null && k.d > d0) t0 = r.t;
        if (boost && k.d > d0 && k.d < d1 - 30) SR.sim.giveBoost(r, k, 0.3, { power: 1.3, source: 'test', silent: true });
        if (!boost) k.fx.boost = 0;          /* a kart that missed the boost strip in front of the Bay */
        return [T.follower(r, k, k.d > d0 + 15 && k.d < d1 - 15 ? lat : 0)];
      }, each: function () { if (k.zone) zone[k.zone.kind] = 1; } });
      return { t: race.t - t0, zone: zone };
    }
    var road = run(0), water = run(13), wb = run(13, true), roadB = run(0, true);
    T.log('Bay: road ' + road.t.toFixed(2) + ' s, shallow ' + water.t.toFixed(2) + ' s, shallow+boost ' + wb.t.toFixed(2) + ' s, road+boost ' + roadB.t.toFixed(2) + ' s');
    T.ok(water.zone.shallow, 'the inside lane is shallow water');
    T.ok(water.t > road.t, 'wading is slower than the road');
    T.ok(wb.t < roadB.t - 0.5, 'with a boost the shallows beat the road by half a second or more');
  });

  T.test('scenery: builds in Node, stays off the road, inside the budget; gag models exist', function () {
    ['gl.js', 'models.js', 'fx.js', 'render.js', 'scenery.js'].forEach(function (f) { T.load(f); });
    var G = SR.gl, R = SR.render;
    ['orange', 'geyser', 'tumbleweed', 'puffer', 'bubbler', 'monkey', 'shroom', 'cheese', 'ufo', 'ufo-beam'].forEach(function (m) {
      var def = SR.models.get(m);
      T.ok(def && (def.add || def.build), 'model ' + m + ' registered');
    });
    TRACKS.forEach(function (id) {
      var tr = SR.track.get(id);
      var sc = SR.scenery.build(tr, G, R);
      var meshes = sc.meshes || [], draws = 0, tris = 0;
      meshes.forEach(function (m) { var mesh = m.mesh || m; draws += mesh.outline ? 2 : 1; tris += mesh.tris * (mesh.outline ? 2 : 1); });
      T.ok(draws <= 30, id + ' scenery draw calls ' + draws);
      T.ok(tris <= 40000, id + ' scenery triangles ' + tris);
      T.ok((sc.props || []).length > 40, id + ' has scenery: ' + (sc.props || []).length + ' props');
      var bad = (sc.props || []).filter(function (p) { return !R.util.clearOfTrack(tr, p.x, p.z, p.r || 0); });
      T.eq(bad.length, 0, id + ' props on the racing surface: ' + bad.slice(0, 3).map(function (p) { return p.kind + '@' + p.x.toFixed(0) + ',' + p.z.toFixed(0); }).join(' '));
      T.log(id + ': ' + (sc.props || []).length + ' props, ' + draws + ' draws, ' + tris + ' triangles');
    });
  });
};
