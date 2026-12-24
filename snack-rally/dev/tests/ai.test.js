/* SNACK RALLY - ai.test.js : the computer drivers (AI lane).
 *   node snack-rally/dev/test.js ai
 *   SR_STRESS=1 node snack-rally/dev/test.js ai     (30 seeds for EVERY track x class)
 * Runs on whatever real tracks are registered (grove lagoon canyon) and uses
 * test-only gadget ids ('ai-test-*') so it does not depend on the Items lane. */
'use strict';
module.exports = function (T) {
  var SR = T.SR;
  var STRESS = +(process.env.SR_STRESS || 0);
  var CLASSES = ['chill', 'zippy', 'turbo'];
  function realTracks() { return SR.TRACK_IDS.filter(function (id) { return SR.tracks.has(id); }); }

  function placeAt(race, k, d, lat, speed, heading) {
    var p = race.track.pointAt(d, lat || 0);
    k.x = p.x; k.z = p.z; k.y = 0; k.vy = 0; k.heading = heading != null ? heading : p.heading;
    k.vf = speed || 0; k.vx = Math.sin(k.heading) * k.vf; k.vz = Math.cos(k.heading) * k.vf;
    var pr = race.track.project(k.x, k.z, -1, k.proj); k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
    k.px = k.x; k.pz = k.z; k.ph = k.heading;
    /* keep lap/gate consistent so raceDist and ranks are right after the move */
    k.lap = Math.max(k.lap, 1); k.cp = race.track.gateOf(pr.d);
  }
  function untilAll(r) { return r.karts.every(function (k) { return k.finished; }); }
  function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
  function med(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : NaN; }

  /* ------------------------------------------------------------------ */
  T.test('racing line: inside the road, out of slow zones, uses the width (wide-apex-wide)', function () {
    var rows = [];
    realTracks().forEach(function (id) {
      var tr = SR.track.get(id), t0 = Date.now(), ln = SR.ai.line(tr), ms = Date.now() - t0;
      var maxC = 0, maxLC = 0, minLat = Infinity, maxLat = -Infinity, minM = Infinity, maxM = -Infinity, inSlow = 0, outside = 0, i;
      for (i = 0; i < tr.n; i++) {
        var s = tr.samples[i], lat = ln.lat[i];
        maxC = Math.max(maxC, Math.abs(s.curv)); maxLC = Math.max(maxLC, Math.abs(ln.curv[i]));
        minLat = Math.min(minLat, lat / s.hw); maxLat = Math.max(maxLat, lat / s.hw);
        minM = Math.min(minM, lat); maxM = Math.max(maxM, lat);
        if (Math.abs(lat) > s.hw - 1.2) outside++;
        var p = tr.pointAt(s.d, lat), pr = tr.project(p.x, p.z, i), sf = tr.surface(pr);
        if (sf.zone && sf.zone.river) {      /* the jungle river spans the whole road: the line must cross it on the ramp */
          var rp = tr.features.filter(function (f) { return f.type === 'ramp' && SR.mod(sf.zone.d0 - f.d, tr.length) < 12; })[0];
          T.ok(rp && Math.abs(lat - (rp.lat || 0)) <= rp.width / 2 - 1.2, id + ': the line crosses the river over the ramp, lat ' + lat.toFixed(1));
        } else if (sf.zone && (sf.zone.rescue || (sf.zone.speedMul != null && sf.zone.speedMul < 0.95))) inSlow++;
      }
      rows.push(pad(id, 8) + ' L ' + tr.length.toFixed(0) + ' m, tightest radius centre ' + (1 / maxC).toFixed(1) + ' m -> line ' +
        (1 / maxLC).toFixed(1) + ' m, lat/hw ' + minLat.toFixed(2) + '..' + maxLat.toFixed(2) + ', built in ' + ms + ' ms');
      T.eq(outside, 0, id + ': the line stays at least 1.2 m inside the road edge');
      T.ok(inSlow <= 3, id + ': the line keeps out of mud/sand/shallow/deep zones (' + inSlow + ' samples)');
      var len = 0;
      for (i = 0; i < tr.n; i++) {
        var j = (i + 1) % tr.n, pa = tr.pointAt(tr.samples[i].d, ln.lat[i]), pb = tr.pointAt(tr.samples[j].d, ln.lat[j]);
        len += Math.sqrt((pb.x - pa.x) * (pb.x - pa.x) + (pb.z - pa.z) * (pb.z - pa.z));
      }
      rows[rows.length - 1] += ', ' + ((1 - len / tr.length) * 100).toFixed(1) + '% shorter than the centre line';
      T.ok(len < tr.length * 0.97, id + ': the line cuts the corners (' + len.toFixed(0) + ' m vs ' + tr.length.toFixed(0) + ' m)');
      /* a short line hugs the inside of a hairpin (radius minus the usable half-width): fine; a kink beyond that is not */
      T.ok(maxLC < maxC / 0.6, id + ': and has no kink much tighter than the road itself (radius ' + (1 / maxC).toFixed(1) + ' -> ' + (1 / maxLC).toFixed(1) + ')');
      var hwMed = med(tr.samples.map(function (q) { return q.hw; }));
      T.ok(minM < -hwMed * 0.4 && maxM > hwMed * 0.4 && maxM - minM > hwMed, id + ': the line swings across the road, not down the middle (' +
        minM.toFixed(1) + '..' + maxM.toFixed(1) + ' m)');
      T.ok(ms < 200, id + ': built quickly (' + ms + ' ms)');
    });
    T.log(rows.join('\n      '));
  });

  /* ------------------------------------------------------------------ */
  T.test('all-AI races: everyone finishes, no rescues, no NaN, varied winners, sensible spread (table)', function () {
    var tracks = realTracks(), seedsPer = STRESS ? 30 : 10, table = [], allWins = {}, totalRaces = 0, t0 = Date.now();
    var worstNoProg = 0, worstWho = '', wrongWay = 0;
    var offWW = SR.events.on('wrongWay', function (ev) { if (ev.on && !ev.kart.human) wrongWay++; });
    CLASSES.forEach(function (cls) {
      tracks.forEach(function (tid, ti) {
        var wins = {}, unf = 0, rescues = 0, walls = 0, nan = 0, spreads = [], wtimes = [], drifts = 0, strips = 0;
        for (var s = 0; s < seedsPer; s++) {
          /* 30 distinct seeds across the tracks of a class by default; 30 per pair under SR_STRESS */
          var seed = STRESS ? 100 + s : 100 + s * tracks.length + ti;
          var race = T.race({ track: tid, cls: cls, seed: seed, log: true });
          var last = {}, np = {};
          T.runRace(race, { maxSeconds: 900, keepGoing: true, until: untilAll, each: function (r) {
            for (var i = 0; i < r.karts.length; i++) {
              var k = r.karts[i];
              if (!T.finite(k)) nan++;
              if (r.phase !== 'racing' || k.finished) continue;
              if (last[i] == null || k.raceDist > last[i] + 0.5) { last[i] = k.raceDist; np[i] = 0; }
              else if ((np[i] += SR.DT) > worstNoProg) { worstNoProg = np[i]; worstWho = tid + '/' + cls + ' seed ' + seed + ' ' + k.racerId + ' d=' + k.d.toFixed(0); }
            }
          } });
          var fin = race.karts.filter(function (k) { return k.finished; }).sort(function (a, b) { return a.finishTime - b.finishTime; });
          race.karts.forEach(function (k) { if (!k.finished) unf++; rescues += k.tally.rescues; walls += k.tally.walls; drifts += k.tally.drifts; });
          strips += race.log.filter(function (e) { return e.type === 'boost' && e.source === 'strip'; }).length;
          if (fin.length) {
            wins[fin[0].racerId] = (wins[fin[0].racerId] || 0) + 1;
            allWins[fin[0].racerId] = (allWins[fin[0].racerId] || 0) + 1;
            wtimes.push(fin[0].finishTime);
            spreads.push((fin[fin.length - 1].finishTime - fin[0].finishTime) / fin[0].finishTime);
          }
          totalRaces++;
        }
        var maxWins = Math.max.apply(null, Object.keys(wins).map(function (k) { return wins[k]; }));
        table.push(pad(tid + '/' + cls, 14) + pad(seedsPer, 6) + pad(unf, 5) + pad(rescues, 7) + pad((walls / seedsPer / 8).toFixed(2), 7) +
          pad(med(wtimes).toFixed(1), 8) + pad((med(spreads) * 100).toFixed(1) + '%', 8) + pad((Math.max.apply(null, spreads) * 100).toFixed(1) + '%', 8) +
          pad((drifts / seedsPer).toFixed(1), 7) + pad((strips / seedsPer).toFixed(1), 7) + JSON.stringify(wins));
        T.eq(unf, 0, tid + '/' + cls + ': every kart finishes');
        T.eq(rescues, 0, tid + '/' + cls + ': no soap-bubble rescues');
        T.eq(nan, 0, tid + '/' + cls + ': no NaN');
        T.ok(walls / seedsPer / 8 < 1.5, tid + '/' + cls + ': fewer than 1.5 wall touches per kart per race (' + (walls / seedsPer / 8).toFixed(2) + ')');
        T.ok(maxWins <= Math.ceil(seedsPer * 0.6), tid + '/' + cls + ': no racer wins more than ~half (' + JSON.stringify(wins) + ')');
        T.ok(med(spreads) > 0.01 && med(spreads) < 0.15 && Math.max.apply(null, spreads) < 0.3,
          tid + '/' + cls + ': first-to-last AI spread is a race, not a parade or a procession (' + (med(spreads) * 100).toFixed(1) + '%)');
        if (cls !== 'chill') T.ok(strips / seedsPer > 2, tid + '/' + cls + ': boost strips are taken on purpose');
        if (cls === 'chill') T.eq(drifts, 0, 'no drifting on chill');
      });
    });
    offWW();
    T.log(pad('track/class', 14) + pad('races', 6) + pad('unf', 5) + pad('resc', 7) + pad('walls', 7) + pad('win s', 8) + pad('spread', 8) + pad('max', 8) +
      pad('drift', 7) + pad('strip', 7) + 'winners\n      ' + table.join('\n      '));
    var top = Object.keys(allWins).sort(function (a, b) { return allWins[b] - allWins[a]; });
    T.log(totalRaces + ' races in ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s; overall winners ' + top.map(function (k) { return k + ' ' + allWins[k]; }).join(', ') +
      '; AI wrong-way flags ' + wrongWay + '; longest no-progress ' + worstNoProg.toFixed(2) + ' s (' + worstWho + ')');
    T.ok(allWins[top[0]] <= totalRaces * 0.4, 'no racer dominates overall');
    T.ok(Object.keys(allWins).length >= 5, 'at least five different winners overall');
    T.eq(wrongWay, 0, 'AI never drives the wrong way');
    T.ok(worstNoProg < 3, 'no AI kart is stuck for 3 s: ' + worstNoProg.toFixed(2) + ' (' + worstWho + ')');
  });

  /* ------------------------------------------------------------------ */
  T.test('a 7-year-old (T.kid) on chill: top 3 in at least half of 12 seeds per track, last in at most 2', function () {
    var rows = [];
    realTracks().forEach(function (tid) {
      var places = [], hits = 0;
      for (var s = 1; s <= 12; s++) {
        var race = T.race({ track: tid, cls: 'chill', seed: s, players: [{ racer: 'capy' }] });
        var me = race.humans[0], kid = T.kid(race, me, s);
        T.runRace(race, { maxSeconds: 900, inputs: function () { return [kid()]; } });
        T.ok(me.finished, tid + ' seed ' + s + ': the kid finishes');
        places.push(me.finishRank); hits += me.tally.hitsTaken;
      }
      var top3 = places.filter(function (p) { return p <= 3; }).length, last = places.filter(function (p) { return p === 8; }).length;
      var wins = places.filter(function (p) { return p === 1; }).length;
      rows.push(pad(tid, 8) + ' places ' + places.join(' ') + '  top3 ' + top3 + '/12, wins ' + wins + ', last ' + last + ', hits/race ' + (hits / 12).toFixed(1));
      T.ok(top3 >= 6, tid + ': kid top 3 in >= 6 of 12 (' + places.join(' ') + ')');
      T.ok(last <= 2, tid + ': kid last in <= 2 of 12 (' + places.join(' ') + ')');
    });
    T.log(rows.join('\n      '));
  });

  /* ------------------------------------------------------------------ */
  T.test('a steady human (follower at 90% throttle): near the front on chill, mid-pack on zippy; turbo rivals beat a full-throttle follower', function () {
    var rows = [], avg = {};
    [['chill', 0.9], ['zippy', 0.9], ['turbo', 1.0]].forEach(function (c) {
      var cls = c[0], gas = c[1], places = [];
      realTracks().forEach(function (tid) {
        for (var s = 1; s <= 6; s++) {
          var race = T.race({ track: tid, cls: cls, seed: 40 + s, players: [{ racer: 'capy' }] });
          var me = race.humans[0];
          T.runRace(race, { maxSeconds: 900, inputs: function (r) { var f = T.follower(r, me, 0); f.gas = gas; return [f]; } });
          places.push(me.finishRank);
        }
      });
      avg[cls] = places.reduce(function (a, b) { return a + b; }, 0) / places.length;
      rows.push(pad(cls, 6) + ' gas ' + gas + '  places ' + places.join(' ') + '  avg ' + avg[cls].toFixed(2) +
        '  wins ' + places.filter(function (p) { return p === 1; }).length + '/' + places.length);
      if (cls === 'turbo') T.ok(places.filter(function (p) { return p > 1; }).length >= places.length * 0.75, 'turbo: a rival beats the steady driver in most races');
    });
    T.log(rows.join('\n      '));
    T.ok(avg.chill <= 3, 'chill: the steady driver finishes near the front (avg place ' + avg.chill.toFixed(2) + ')');
    T.ok(avg.zippy >= 2.5 && avg.zippy <= 6.5, 'zippy: the steady driver finishes mid-pack (avg place ' + avg.zippy.toFixed(2) + ')');
    T.ok(avg.turbo > avg.zippy - 0.5, 'turbo is no easier than zippy');
  });

  /* ------------------------------------------------------------------ */
  T.test('mercy rule over 100 chill races: a human is never targeted twice within 8 s, never by two rivals at once', function () {
    var tracks = realTracks(), targeted = 0, violations = [], aiHits = 0, aiHitsSoon = 0, perHint = {};
    for (var n = 0; n < 100; n++) {
      var two = n % 4 === 3;
      var race = T.race({ track: tracks[n % tracks.length], cls: 'chill', seed: 500 + n, laps: 1,
        players: two ? [{ racer: 'capy' }, { racer: 'momo' }] : [{ racer: 'capy' }] });
      var cd = race.cls.ai.targetCooldown, last = {}, lastHit = {};
      var kids = race.humans.map(function (h, i) { return T.kid(race, h, n * 3 + i); });
      var off1 = SR.events.on('aiTarget', function (ev) {
        if (ev.race !== race) return;
        perHint[ev.hint] = (perHint[ev.hint] || 0) + 1;
        if (!ev.target || !ev.target.human) return;
        targeted++;
        var i = ev.target.idx;
        if (last[i] != null && ev.t - last[i] < cd - 1e-9) violations.push('race ' + n + ': ' + ev.kart.racerId + ' at ' + ev.t.toFixed(2) + ' after ' + last[i].toFixed(2));
        if (lastHit[i] != null && ev.t - lastHit[i] < cd - 1e-9) violations.push('race ' + n + ': ' + ev.kart.racerId + ' targeted a human hit at ' + lastHit[i].toFixed(2));
        last[i] = ev.t;
      });
      var off2 = SR.events.on('hit', function (ev) {
        if (ev.race !== race || !ev.kart.human) return;
        if (ev.source && !ev.source.human) {
          aiHits++;
          if (lastHit[ev.kart.idx] != null && ev.t - lastHit[ev.kart.idx] < cd) aiHitsSoon++;
        }
        lastHit[ev.kart.idx] = ev.t;
      });
      T.runRace(race, { maxSeconds: 400, inputs: function () { return kids.map(function (f) { return f(); }); } });
      off1(); off2();
    }
    T.log('aiTarget at humans ' + targeted + ' (by hint ' + JSON.stringify(perHint) + '); hits on humans from rivals ' + aiHits +
      ', of which ' + aiHitsSoon + ' landed < 8 s after an earlier hit (old traps and stray shots, not aimed)');
    T.ok(targeted > 30, 'rivals do go after humans sometimes (' + targeted + ')');
    T.eq(violations.length, 0, 'mercy rule violations: ' + violations.slice(0, 3).join('; '));
    T.ok(aiHitsSoon <= aiHits * 0.25, 'most rival hits on a human are not piled on top of another hit');
  });

  /* ------------------------------------------------------------------ */
  /* karts[0] is the AI under test; karts[1] and [2] are idle humans (no input), so they
   * stay where they are put (a parked AI would back out of its "stuck" state) */
  function gadgetArena(cfg) {
    var race = T.race({ track: cfg.track || 'grove', cls: cfg.cls || 'turbo', seed: cfg.seed || 3, countdown: 0, items: [], log: true,
      players: [{ racer: 'momo' }, { racer: 'boss' }], karts: 3 });
    SR.sim.step(race, [{}, {}]);
    T.ok(!race.karts[0].human && race.karts[1].human && race.karts[2].human, 'arena layout');
    return race;
  }
  var used;
  ['shoot-ahead', 'lob-ahead', 'drop-behind', 'boost', 'defend', 'target-leader', 'burst-near'].forEach(function (h) {
    SR.items.register('ai-test-' + h, { name: 'Test ' + h, aiHint: h, uses: 1, odds: [0, 0, 0, 0, 0, 0, 0, 0],
      use: function (race, k) { used.push({ hint: h, t: race.t, kart: k }); } });
  });
  /* one scenario per hint: the AI must use it when the situation fits and hold it when it does not */
  function scenario(hint, setup, seconds, aGas) {
    used = [];
    var race = gadgetArena({});
    var me = race.karts[0], a = race.karts[1], b = race.karts[2];
    setup(race, me, a, b);
    SR.sim.step(race, null);
    SR.sim.giveItem(race, me, 'ai-test-' + hint);
    /* a (player 0) can drive along the centre line at aGas; b stays idle */
    T.runRace(race, { maxSeconds: seconds || 4, keepGoing: true, inputs: function (r) {
      if (!aGas) return [{}, {}];
      var f = T.follower(r, a, 0); f.gas = aGas; return [f, {}];
    } });
    return used.filter(function (u) { return u.kart === me; });
  }

  T.test('gadgets by aiHint only: each hint is used when the situation fits and held when it does not', function () {
    var rows = [];
    /* shoot-ahead: a kart lined up 20 m ahead */
    var u = scenario('shoot-ahead', function (r, me, a, b) { placeAt(r, me, 300, 0, 25); placeAt(r, a, 330, 0, 22); placeAt(r, b, 600, 0); }, 4, 0.85);
    T.ok(u.length === 1 && u[0].t < 4, 'shoot-ahead lines up and fires at the kart ahead'); rows.push('shoot-ahead target 30 m ahead: used at ' + (u[0] ? u[0].t.toFixed(2) : '-') + ' s');
    u = scenario('shoot-ahead', function (r, me, a, b) { placeAt(r, me, 300, 0, 25); placeAt(r, a, 150, 0); placeAt(r, b, 700, 0); }, 3);
    T.eq(u.length, 0, 'shoot-ahead holds fire with nobody ahead in range'); rows.push('shoot-ahead nobody in range: held');
    /* lob-ahead: someone ahead within range */
    u = scenario('lob-ahead', function (r, me, a, b) { placeAt(r, me, 300, 0, 25); placeAt(r, a, 345, 5, 25); placeAt(r, b, 100, 0); });
    T.eq(u.length, 1, 'lob-ahead lobs at the racer ahead'); rows.push('lob-ahead target 45 m ahead: used');
    /* drop-behind: someone right behind */
    u = scenario('drop-behind', function (r, me, a, b) { placeAt(r, me, 300, 0, 25); placeAt(r, a, 288, 0, 27); placeAt(r, b, 700, 0); }, 4, 1);
    T.eq(u.length, 1, 'drop-behind drops a trap for the kart right behind'); rows.push('drop-behind chaser 12 m back: used');
    u = scenario('drop-behind', function (r, me, a, b) { placeAt(r, me, 300, 0, 25); placeAt(r, a, 150, 0, 0); placeAt(r, b, 700, 0); }, 3);
    T.eq(u.length, 0, 'drop-behind waits when nobody is close behind'); rows.push('drop-behind nobody near: held');
    /* boost: on a straight, on the road */
    u = scenario('boost', function (r, me, a, b) {
      var tr = r.track, best = 0, bs = 1e9;
      for (var d = 20; d < tr.length - 60; d += 10) { var c = tr.curvAhead(d, 70); if (c < bs) { bs = c; best = d; } }
      placeAt(r, me, best, 0, 20); placeAt(r, a, best + 300, 0); placeAt(r, b, best + 400, 0)
    });
    T.eq(u.length, 1, 'boost fires on a straight'); rows.push('boost on a straight: used');
    /* defend: an incoming swattable projectile */
    u = scenario('defend', function (r, me, a, b) {
      placeAt(r, me, 300, 0, 20); placeAt(r, a, 260, 0, 0); placeAt(r, b, 700, 0);
      var p = r.track.pointAt(282, 0);
      SR.sim.spawnEntity(r, 'ai-test-shot', { x: p.x, z: p.z, y: 0.8, owner: a.idx, vx: Math.sin(p.heading) * 34, vz: Math.cos(p.heading) * 34, swattable: true, radius: 0.6 });
    }, 1.2);
    T.eq(u.length, 1, 'defend goes up when a shot is incoming'); rows.push('defend incoming shot: used at once');
    /* target-leader: used when not leading, held while leading */
    u = scenario('target-leader', function (r, me, a, b) { placeAt(r, me, 300, 0, 20); placeAt(r, a, 500, 0, 20); placeAt(r, b, 100, 0); });
    T.eq(u.length, 1, 'target-leader sends it at the leader'); rows.push('target-leader not leading: used');
    u = scenario('target-leader', function (r, me, a, b) { placeAt(r, me, 500, 0, 20); placeAt(r, a, 300, 0, 20); placeAt(r, b, 100, 0); }, 3);
    T.eq(u.length, 0, 'target-leader is held while leading'); rows.push('target-leader while leading: held');
    /* burst-near: a kart alongside */
    u = scenario('burst-near', function (r, me, a, b) { placeAt(r, me, 300, -2, 22); placeAt(r, a, 302, 2, 22); placeAt(r, b, 700, 0); }, 4, 0.75);
    T.eq(u.length, 1, 'burst-near goes off with a kart alongside'); rows.push('burst-near kart alongside: used');
    u = scenario('burst-near', function (r, me, a, b) { placeAt(r, me, 300, 0, 20); placeAt(r, a, 100, 0); placeAt(r, b, 700, 0); }, 3);
    T.eq(u.length, 0, 'burst-near is held when alone'); rows.push('burst-near alone: held');
    T.log(rows.join('; '));
    /* the AI never refers to a gadget by id */
    var src = require('fs').readFileSync(require('path').resolve(__dirname, '../../ai.js'), 'utf8');
    SR.ITEM_IDS.forEach(function (id) {
      T.ok(src.indexOf("'" + id + "'") < 0 && src.indexOf('"' + id + '"') < 0, 'ai.js never names gadget "' + id + '"');
    });
  });
  SR.entities.register('ai-test-shot', { model: 'berry', radius: 0.6, height: 2, ttl: 5, onKart: function () { return true; } });

  T.test('every hint gets used during real races with the real gadget list', function () {
    var hints = {}, uses = 0;
    var off = SR.events.on('itemUse', function (ev) {
      if (ev.kart.human) return;
      var d = SR.items.get(ev.item); if (d) hints[d.aiHint || 'none'] = (hints[d.aiHint || 'none'] || 0) + 1;
      uses++;
    });
    realTracks().forEach(function (tid, i) {
      for (var s = 0; s < 3; s++) T.runRace(T.race({ track: tid, cls: CLASSES[s], seed: 70 + s + i * 3 }), { maxSeconds: 900, keepGoing: true, until: untilAll });
    });
    off();
    var wanted = {};
    SR.items.list().forEach(function (d) { if (d.aiHint && !/^ai-test-/.test(d.id) && !/^gate-/.test(d.id)) wanted[d.aiHint] = 1; });
    T.log('real gadgets used by rivals: ' + uses + ' ' + JSON.stringify(hints));
    Object.keys(wanted).forEach(function (h) { T.ok(hints[h] > 0, 'hint ' + h + ' used in real races'); });
  });

  /* ------------------------------------------------------------------ */
  T.test('recovery: facing backwards, nose in the barrier, parked on the grass - back to racing fast, no rescue', function () {
    var rows = [];
    function trial(name, setup, limit) {
      var race = T.race({ track: 'grove', cls: 'zippy', seed: 9, countdown: 0, karts: 1, items: [], log: true });
      SR.sim.step(race, null);
      var k = race.karts[0];
      setup(race, k);
      /* progress along the track, accumulated from k.d (placeAt leaves the lap gate stale) */
      var t0 = race.t, ok = -1, prog = 0, pd = k.d, L = race.track.length;
      T.runRace(race, { maxSeconds: limit, keepGoing: true, each: function (r) {
        prog += SR.mod(k.d - pd + L / 2, L) - L / 2; pd = k.d;
        if (ok < 0 && prog > 25 && Math.abs(SR.angleDiff(k.heading, r.track.samples[k.si].heading)) < 0.5) ok = r.t - t0;
      } });
      rows.push(name + ' ' + (ok >= 0 ? ok.toFixed(2) + ' s' : 'NOT RECOVERED'));
      T.ok(ok >= 0, name + ': drives on within ' + limit + ' s');
      T.eq(k.tally.rescues, 0, name + ': without a rescue bubble');
      T.eq(race.log.filter(function (e) { return e.type === 'wrongWay' && e.on; }).length, 0, name + ': no wrong-way warning');
    }
    trial('backwards', function (r, k) { var p = r.track.pointAt(200, 0); placeAt(r, k, 200, 0, 0, SR.wrapAngle(p.heading + Math.PI)); }, 4.5);
    trial('sideways after a spin', function (r, k) { var p = r.track.pointAt(400, 2); placeAt(r, k, 400, 2, 3, SR.wrapAngle(p.heading + 1.9)); }, 3.5);
    trial('nose in the barrier', function (r, k) {
      var p = r.track.pointAt(300, 0), lat = p.hw + p.sh - 1.2;
      placeAt(r, k, 300, lat, 0, SR.wrapAngle(p.heading - Math.PI / 2 + 0.1));
    }, 4.5);
    trial('parked on the grass', function (r, k) { var p = r.track.pointAt(500, 0); placeAt(r, k, 500, -(p.hw + 4), 0, SR.wrapAngle(p.heading + 0.7)); }, 3);
    T.log(rows.join(', '));
  });

  /* ------------------------------------------------------------------ */
  T.test('avoidance: sharp rivals steer around a trap on their line; chill ones see fewer of them', function () {
    SR.entities.register('ai-test-trap', { model: 'puddle', radius: 1.6, height: 1.5, ttl: 30,
      onKart: function (race, e, k) { e.data.hits = (e.data.hits || 0) + 1; return false; } });
    var res = {};
    ['turbo', 'chill'].forEach(function (cls) {
      var dodged = 0, n = 20, n2 = 0;
      for (var s = 0; s < n; s++) {
        /* counterfactual: the same seed with a blind driver must hit the trap */
        var hit = [true, false].map(function (blind) {
          var race = T.race({ track: 'grove', cls: cls, seed: 300 + s, countdown: 0, karts: 1, items: [] });
          SR.sim.step(race, null);
          var k = race.karts[0];
          if (blind) k.ai.see = 0;
          placeAt(race, k, 100, SR.ai.latAt(SR.ai.line(race.track), 100), 15);
          for (var i = 0; i < 30; i++) SR.sim.step(race, null);           /* settle on its line */
          var dT = k.d + 45, ln = SR.ai.line(race.track);
          var p = race.track.pointAt(dT, SR.ai.latAt(ln, dT) * k.ai.lineUse + k.ai.bias + k.ai.err);
          var trap = SR.sim.spawnEntity(race, 'ai-test-trap', { x: p.x, z: p.z, owner: -1 });
          T.runRace(race, { maxSeconds: 4, keepGoing: true });
          return !!trap.data.hits;
        });
        if (!hit[0]) continue;                       /* the trap was not on its path anyway */
        n2++;
        if (!hit[1]) dodged++;
      }
      res[cls] = dodged / Math.max(1, n2); res[cls + 'N'] = n2;
    });
    T.log('trap dodged (of the runs where a blind driver hits it): turbo ' + (res.turbo * 100).toFixed(0) + '% of ' + res.turboN +
      ', chill ' + (res.chill * 100).toFixed(0) + '% of ' + res.chillN);
    T.ok(res.turboN >= 8 && res.chillN >= 8, 'enough trials where the trap was on the line');
    T.ok(res.turbo >= 0.75, 'turbo rivals dodge most traps');
    T.ok(res.chill < res.turbo, 'chill rivals miss more of them');
    T.ok(res.chill >= 0.2, 'but chill rivals are not blind');
  });

  T.test('avoidance: a rival behind a spun-out kart goes around it instead of rear-ending it', function () {
    var bonks = 0, n = 10;
    for (var s = 0; s < n; s++) {
      var race = T.race({ track: 'grove', cls: 'zippy', seed: 900 + s, countdown: 0, karts: 2, items: [], log: true, players: [{ racer: 'momo' }] });
      SR.sim.step(race, [{}]);
      var a = race.humans[0], b = race.karts[0];                  /* a: idle human = a stopped kart */
      T.ok(!b.human, 'b is the AI');
      var lat = SR.ai.latAt(SR.ai.line(race.track), 140);
      placeAt(race, a, 140, lat, 0);
      placeAt(race, b, 95, SR.ai.latAt(SR.ai.line(race.track), 95), 20);
      T.runRace(race, { maxSeconds: 3.5, keepGoing: true });
      if (race.log.some(function (e) { return e.type === 'bonk' && e.speed > 6; })) bonks++;
    }
    T.log('hard rear-end bonks into a parked kart: ' + bonks + ' of ' + n);
    T.ok(bonks <= 2, 'rivals swerve around a stopped kart');
  });

  /* ------------------------------------------------------------------ */
  T.test('rubber band: bounded, off in demo races and once the humans finish; slots spread the pack', function () {
    var rows = [];
    CLASSES.forEach(function (cls) {
      var B = SR.ai.BANDS[cls], lo = 0, hi = 0;
      for (var s = 0; s < 3; s++) {
        var race = T.race({ track: realTracks()[s % realTracks().length], cls: cls, seed: 60 + s, players: [{ racer: 'capy' }] });
        var me = race.humans[0], kid = T.kid(race, me, s);
        T.runRace(race, { maxSeconds: 900, keepGoing: true, until: untilAll, inputs: function () { return [kid()]; }, each: function (r) {
          r.karts.forEach(function (k) { if (!k.human && k.ai.ready) { lo = Math.min(lo, k.ai.band); hi = Math.max(hi, k.ai.band); } });
          if (me.finished) r.karts.forEach(function (k) { if (!k.human && k.ai.ready && r.t - me.finishTime - r.goT > 12) T.ok(Math.abs(k.ai.band) < 0.01, 'band fades after the human finishes'); });
        } });
      }
      rows.push(cls + ' band ' + (lo * 100).toFixed(1) + '%..+' + (hi * 100).toFixed(1) + '% (caps -' + (B.max * 100) + '% / +' + (B.behind * 100) + '%)');
      T.ok(lo >= -B.max - 1e-9 && hi <= B.behind + 1e-9, cls + ': band inside its caps');
    });
    var demo = T.race({ track: 'grove', cls: 'chill', seed: 5, demo: true, players: [{ racer: 'capy' }] });
    T.runRace(demo, { maxSeconds: 60, keepGoing: true });
    T.ok(demo.karts.every(function (k) { return Math.abs(k.ai.band) < 1e-9; }), 'no band in demo races');
    T.log(rows.join('; '));
  });

  /* ------------------------------------------------------------------ */
  T.test('drifting through long corners on zippy and turbo; shallow shortcut only while boosting', function () {
    var rows = [];
    ['zippy', 'turbo'].forEach(function (cls) {
      var drifts = 0, stages = 0;
      realTracks().forEach(function (tid, i) {
        var race = T.race({ track: tid, cls: cls, seed: 11 + i, log: true });
        T.runRace(race, { maxSeconds: 900, keepGoing: true, until: untilAll });
        race.log.forEach(function (e) { if (e.type === 'drift' && e.phase === 'release') { drifts++; if (e.stage > 0) stages++; } });
      });
      rows.push(cls + ' drift releases ' + drifts + ' (with a boost ' + stages + ')');
      T.ok(drifts > 10 && stages > drifts * 0.5, cls + ': rivals drift and most drifts earn a boost');
    });
    var hasSkim = realTracks().filter(function (id) { return SR.ai.line(SR.track.get(id)).skim.length; });
    if (!hasSkim.length) { T.log('no shallow shortcut on the registered tracks: skipped'); return; }
    var inS = 0, boosted = 0, sf = {};
    hasSkim.forEach(function (tid) {
      ['zippy', 'turbo'].forEach(function (cls, ci) {
        var race = T.race({ track: tid, cls: cls, seed: 21 + ci });
        T.runRace(race, { maxSeconds: 900, keepGoing: true, until: untilAll, each: function (r) {
          /* the sim clears kart.zone while boosting over shallow water, so ask the track */
          r.karts.forEach(function (k) {
            var z = r.track.surface(k.proj, sf).zone;
            if (z && z.ignoreWhenBoosting && z.speedMul < 0.95) { inS++; if (k.fx.boost > 0) boosted++; }
          });
        } });
      });
    });
    rows.push('shallow shortcut steps ' + inS + ', boosting ' + (inS ? (boosted / inS * 100).toFixed(0) : 0) + '%');
    T.log(rows.join('; '));
    T.ok(inS > 30, 'rivals cut across the shallow water');
    T.ok(boosted >= inS * 0.75, 'and only while boosting (mostly)');
  });

  /* ------------------------------------------------------------------ */
  T.test('deterministic and cheap: same seed same race; think() time per kart per step', function () {
    function sig(seed) {
      var r = T.race({ track: realTracks()[0], cls: 'zippy', seed: seed });
      SR.sim.run(r, 40);
      return r.karts.map(function (k) { return k.x.toFixed(6) + ',' + k.z.toFixed(6) + ',' + (k.item ? k.item.id : '-'); }).join('|');
    }
    T.eq(sig(77), sig(77), 'same seed, same positions after 40 s');
    T.ok(sig(77) !== sig(78), 'a different seed gives a different race');
    var race = T.race({ track: realTracks()[realTracks().length - 1], cls: 'turbo', seed: 3 });
    SR.sim.run(race, 20);
    var ns = 0, calls = 0;
    for (var i = 0; i < 600; i++) {
      var t0 = process.hrtime.bigint();
      for (var j = 0; j < race.karts.length; j++) { SR.ai.think(race, race.karts[j]); calls++; }
      ns += Number(process.hrtime.bigint() - t0);
      SR.sim.step(race, null);
    }
    var us = ns / 1e3 / calls;
    var stepUs = T.time(function () { SR.sim.step(race, null); }, 600) * 1000;
    T.log('think ' + us.toFixed(1) + ' us per kart per step; a whole 8-kart sim step ' + stepUs.toFixed(0) + ' us');
    T.ok(us < 25, 'think() stays tiny: ' + us.toFixed(1) + ' us');
    T.ok(stepUs < 1000, 'a full sim step with 8 AI drivers stays under 1 ms');
  });
};
