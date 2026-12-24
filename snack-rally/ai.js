/* =====================================================================
 * SNACK RALLY - ai.js : computer drivers (AI lane owns this file).
 * =====================================================================
 * CONTRACT
 *   SR.ai.think(race, kart) -> {steer -1..1, gas 0..1, brake, drift, use, horn}
 *   Called by the sim once per step for every AI kart, for human karts after
 *   they finish (autopilot) and for humans when race.demo. Deterministic:
 *   all randomness comes from race.rng (each kart forks its own stream from
 *   it on its first think). The returned object is reused per kart: read it
 *   at once, do not keep it.
 *
 * HOW A RIVAL DRIVES
 *   - Racing line: per track, a minimum-curvature line inside the road
 *     (wide in, apex, wide out), kept EDGE m from the road edge and out of
 *     slow zones (mud, grass patches, shallow water, slick, deep). Built once
 *     per built track object (cached; SR.ai.line(track)).
 *   - Pure-pursuit steering to a look-ahead point on that line plus a
 *     personal lane bias, mistakes and avoidance offsets.
 *   - Corner speed from the line curvature and the kart's own yaw ability,
 *     with braking distance planned ahead; chill rivals lift earlier.
 *   - Avoids traps and hazards (entities with onKart and a radius, moving
 *     ones predicted), slower or spun karts ahead; aims for boost strips and
 *     ramps; skims shallow-water shortcuts only while boosting (and fires a
 *     'boost' gadget to do it).
 *   - Drifts through long corners on zippy and turbo (class skill >= 0.6).
 *   - Recovers from grass, hits, walls (backs out) and wrong-way headings.
 *   - Gadgets by def.aiHint only (never by id): shoot-ahead, lob-ahead,
 *     drop-behind, boost, defend, target-leader, burst-near; anything else is
 *     used after a short delay.
 *
 * PERSONALITY  kart.ai.style 'bold' | 'careful' | 'wobbly' (from stats and
 *   the seed): corner commitment, lane bias, mistakes, gadget eagerness,
 *   drift appetite and a small seeded "form" (+-2.5 % top speed).
 *
 * DIFFICULTY  race.cls.ai {speedMul, skill, mistakes, itemDelay, targetCooldown}
 *   (sim.js). Rubber band (SR.ai.BANDS by class id): rivals ahead of the
 *   leading human ease off, rivals behind the last human push a little; it
 *   is bounded (|band| <= slow/fast below) and off in demo races, once every
 *   human has finished, and for autopilot karts. kart.aiSpeedMul =
 *   cls.speedMul * (1 + form) * statTrim * (1 + band).
 *
 * MERCY RULE  A human is a fair target only if no rival targeted them and
 *   they were not hit within cls.targetCooldown seconds (8 s on chill), and
 *   never while blinking. One shared log, race.aiState.lastTargeted[idx] =
 *   race.t, so two rivals never gang up. Every deliberate targeting emits
 *   the custom sim event  aiTarget {kart, target, hint}  (target may be
 *   null for an untargeted use) - tests watch it on the bus.
 *
 * DEBUG  SR.ai.line(track) -> {lat[], lo[], hi[], curv[], n, spacing, L}
 *   SR.ai.latAt(line, d); SR.ai.debug(kart) -> short state string.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var DT = SR.DT;

  var EDGE = 1.8;          /* racing line keeps this far from the road edge (m) */
  var PLAN_DECEL = 13;
  var CURVE_MIX = 0.3;     /* racing line: 0 = shortest path, 1 = minimum curvature */     /* m/s^2 assumed when planning a corner entry */
  /* RUBBER BAND per class (fractions of the rival's normal top speed).
   * Every rival gets a PACK SLOT: a target gap to the humans (metres, + =
   * ahead), seeded and spread over [slotMin, slotMax], and two rivals swap
   * slots now and then (overtakes). The band works on PACE: the sim keeps
   * an average of each human's progress speed (race.aiState.pace[idx]).
   *  - rival ahead of its slot: runs at that pace minus a margin (ahead0
   *    close, growing to `ahead` over `range` m), so it drifts back;
   *  - rival a little behind its slot: matches the pace (factor `near`);
   *  - rival far behind its slot: pushes up to `behind` faster.
   * A strong driver's pace is at or above the rivals' own, so for them only
   * the small margins remain and the slots are what they beat: the child
   * stays in a pack, the adult is still chased. `max` caps the ease-off.
   * Off in demo races, once every human has finished, and for autopilot. */
  var BANDS = {
    /* integration: chill max .32 -> .45 and zippy .18 -> .36. With the old caps a slightly weaker simulated kid
     * (0.25 s reaction, more lapses) came LAST on chill in about half the races on lagoon and canyon, and a typical
     * kid was last in 11-12 of 12 on zippy. The band follows the human's pace, so a strong driver never sees it. */
    chill: { ahead0: 0.08, ahead: 0.14, behind: 0.05, range: 60, near: 1.0, max: 0.45, slotMin: -100, slotMax: 10 },
    zippy: { ahead0: 0.03, ahead: 0.07, behind: 0.05, range: 90, near: 0.8, max: 0.36, slotMin: -40, slotMax: 30 },
    turbo: { ahead0: 0.0, ahead: 0.03, behind: 0.04, range: 110, near: 0.0, max: 0.05, slotMin: 0, slotMax: 0 }
  };
  /* driving knobs (tests and tuning may change them) */
  var TUNE = {
    driftLook: 50,        /* m of line ahead summed to decide on a drift */
    driftMinTurn: 0.9,    /* rad of turn in that stretch to start one */
    driftMinSpeed: 13,    /* m/s */
    skimCover: 0.45       /* share of a shallow zone the boost must cover to cut across */
  };
  var DEFAULT_BAND = { ahead0: 0.0, ahead: 0.04, behind: 0.04, range: 90, near: 0, max: 0.06, slotMin: 0, slotMax: 0 };

  /* =================================================== racing line */
  var lineCache = new WeakMap();

  function zoneSlow(z) {
    return !!(z.rescue || (z.speedMul != null && z.speedMul < 0.95) ||
      (z.gripMul != null && z.gripMul < 0.7) || (z.steerMul != null && z.steerMul < 0.7));
  }
  function zoneRel(tr, z, d) { return SR.mod(d - z.d0, tr.length); }   /* metres since zone start */

  /* allowed lateral range at a sample: the road minus slow zones (widest piece) */
  var blk = [];
  function allowedRange(tr, s, out) {
    var a = -s.hw + EDGE, b = s.hw - EDGE, i;
    if (b < a) { a = b = 0; }
    blk.length = 0;
    for (i = 0; i < tr.zones.length; i++) {
      var z = tr.zones[i];
      if (!zoneSlow(z)) continue;
      var rel = SR.mod(s.d - z.d0 + 10, tr.length);
      if (rel > z.len + 13) continue;                  /* from 10 m before to 3 m after */
      blk.push([z.latMin - 1.6, z.latMax + 1.6]);
    }
    out[0] = a; out[1] = b;
    if (!blk.length) return out;
    blk.sort(function (p, q) { return p[0] - q[0]; });
    var cur = a, bw = -1, b0 = a, b1 = b;
    for (i = 0; i <= blk.length; i++) {
      var end = i < blk.length ? Math.min(blk[i][0], b) : b;
      if (end - cur > bw) { bw = end - cur; b0 = cur; b1 = end; }
      if (i < blk.length) cur = Math.max(cur, blk[i][1]);
    }
    if (bw >= 0.6) { out[0] = b0; out[1] = b1; }
    return out;
  }

  function buildLine(tr) {
    var S = tr.samples, n = tr.n, i, it, s;
    var lo = new Float64Array(n), hi = new Float64Array(n), lat = new Float64Array(n);
    var px = new Float64Array(n), pz = new Float64Array(n), r2 = [0, 0];
    for (i = 0; i < n; i++) {
      allowedRange(tr, S[i], r2); lo[i] = r2[0]; hi[i] = r2[1];
      lat[i] = SR.clamp(0, lo[i], hi[i]);
      px[i] = S[i].x + S[i].nx * lat[i]; pz[i] = S[i].z + S[i].nz * lat[i];
    }
    /* multi-scale relaxation, each point sliding along its normal and clamped
     * to the allowed range. The target is the chord midpoint of its
     * neighbours (shortest path) bent by CURVE_MIX of the curvature that
     * would make its curvature the mean of theirs (minimum curvature).
     * Measured: these karts take most bends nearly flat out, so a short
     * path wins; pure minimum curvature was 2-7 % slower per race, pure
     * shortest path and CURVE_MIX 0.3 were the fastest (0.3 is smoother).
     * The result still runs wide in, clips the apex and runs wide out. */
    function k3(a, i, b) {
      var ux = px[i] - px[a], uz = pz[i] - pz[a], vx = px[b] - px[i], vz = pz[b] - pz[i];
      var wx = px[b] - px[a], wz = pz[b] - pz[a];
      var den = Math.sqrt((ux * ux + uz * uz) * (vx * vx + vz * vz) * (wx * wx + wz * wz)) || 1e-9;
      return 2 * (ux * vz - uz * vx) / den;
    }
    var levels = [[12, 120], [6, 120], [3, 120], [2, 120], [1, 160]];
    for (var lv = 0; lv < levels.length; lv++) {
      var st = levels[lv][0], iters = levels[lv][1];
      if (st * 4 >= n) continue;
      for (it = 0; it < iters; it++) {
        for (i = 0; i < n; i++) {
          var a = (i - st + n) % n, b = (i + st) % n, a2 = (i - 2 * st + 2 * n) % n, b2 = (i + 2 * st) % n;
          var kw = 0.5 * (k3(a2, a, i) + k3(i, b, b2));
          var cx = px[b] - px[a], cz = pz[b] - pz[a], Lc = Math.sqrt(cx * cx + cz * cz) || 1e-9;
          var h = -kw * Lc * Lc / 8 * CURVE_MIX;
          var tx = (px[a] + px[b]) / 2 + h * (-cz / Lc), tz = (pz[a] + pz[b]) / 2 + h * (cx / Lc);
          s = S[i];
          var nl = SR.clamp(lat[i] + 0.8 * ((tx - px[i]) * s.nx + (tz - pz[i]) * s.nz), lo[i], hi[i]);
          lat[i] = nl; px[i] = s.x + s.nx * nl; pz[i] = s.z + s.nz * nl;
        }
      }
    }
    /* curvature of the line (signed like track curv: + bends right) */
    var head = new Float64Array(n), raw = new Float64Array(n), curv = new Float64Array(n);
    for (i = 0; i < n; i++) {
      var ia = (i - 1 + n) % n, ib = (i + 1) % n;
      head[i] = Math.atan2(px[ib] - px[ia], pz[ib] - pz[ia]);
    }
    for (i = 0; i < n; i++) {
      var ja = (i - 1 + n) % n, jb = (i + 1) % n;
      var dd = Math.max(0.5, SR.dist(px[ja], pz[ja], px[jb], pz[jb]));
      raw[i] = -SR.wrapAngle(head[jb] - head[ja]) / dd;
    }
    for (i = 0; i < n; i++) {
      var acc = 0;
      for (var q = -2; q <= 2; q++) acc += raw[(i + q + n) % n];
      curv[i] = acc / 5;
    }
    /* zones the driver cares about at run time */
    var attract = [], skim = [];
    tr.zones.forEach(function (z) {
      var c = (z.latMin + z.latMax) / 2;
      if (z.boost || z.launch) attract.push({ z: z, c: c, kind: z.boost ? 'boost' : 'ramp' });
      else if (z.ignoreWhenBoosting && zoneSlow(z) && !z.rescue) skim.push({ z: z, c: c });
    });
    /* ramp launch speed per sample (for flight-aware corner planning) */
    var ramp = new Float64Array(n), rampLo = new Float64Array(n), rampHi = new Float64Array(n);
    tr.zones.forEach(function (z) {
      if (!z.launch) return;
      for (var q2 = 0; q2 < n; q2++) {
        if (zoneRel(tr, z, S[q2].d) > z.len) continue;
        if (!(ramp[q2] > 0)) { rampLo[q2] = z.latMin; rampHi[q2] = z.latMax; }
        else { rampLo[q2] = Math.min(rampLo[q2], z.latMin); rampHi[q2] = Math.max(rampHi[q2], z.latMax); }
        ramp[q2] = Math.max(ramp[q2], z.launch);
      }
    });
    /* safe take-off speed per ramp sample: in the air the velocity does not
     * turn at all (sim), so a straight flight from anywhere across the ramp
     * must land inside the walls */
    var rampSafe = new Float64Array(n);
    for (i = 0; i < n; i++) {
      rampSafe[i] = Infinity;
      if (!(ramp[i] > 0)) continue;
      for (var vt = 40; vt >= 8; vt -= 1) {
        var vy0 = ramp[i] * SR.clamp(vt / 22, 0.55, 1.25), F = vt * 2 * vy0 / (18 * (tr.def.gravity || 1)) + 3;
        var th = 0, dev = 0, cnt2 = Math.ceil(F / tr.spacing), ok2 = true;
        for (var q3 = 1; q3 <= cnt2; q3++) {
          var sj = S[(i + q3) % n];
          th += curv[(i + q3) % n] * tr.spacing;         /* + = line turned right */
          dev -= th * tr.spacing;                           /* straight flight vs a right bend: drifts left */
          var lim = sj.hw + sj.sh - 3;
          if (Math.abs(rampLo[i] + dev) > lim || Math.abs(rampHi[i] + dev) > lim) { ok2 = false; break; }
        }
        if (ok2) { rampSafe[i] = vt >= 40 ? Infinity : vt; break; }
        rampSafe[i] = vt;
      }
    }
    return { lat: lat, lo: lo, hi: hi, curv: curv, ramp: ramp, rampSafe: rampSafe, n: n, spacing: tr.spacing, L: tr.length,
      attract: attract, skim: skim, track: tr };
  }

  function getLine(tr) {
    var ln = lineCache.get(tr);
    if (!ln) { ln = buildLine(tr); lineCache.set(tr, ln); }
    return ln;
  }
  function latAt(ln, d) {
    var f = SR.mod(d, ln.L) / ln.spacing, i = Math.floor(f) % ln.n, t = f - Math.floor(f);
    return SR.lerp(ln.lat[i], ln.lat[(i + 1) % ln.n], t);
  }
  function idxAt(ln, d) { return Math.floor(SR.mod(d, ln.L) / ln.spacing) % ln.n; }

  /* ============================================== personality */
  function init(race, k) {
    var ai = k.ai, cls = race.cls.ai || {}, st = k.racer.stats, skill = cls.skill != null ? cls.skill : 0.5;
    var r = race.rng.fork('ai' + k.idx);
    ai.rng = r; ai.ready = true;
    ai.bold = SR.clamp(r.range(0, 0.7) + 0.075 * (st.weight - 1) + 0.05 * (st.speed - 1) - 0.05, 0, 1);
    ai.wobbly = SR.clamp(r.range(0, 0.8) + (st.handling <= 2 ? 0.15 : 0) + (k.racerId === 'doodle' ? 0.2 : 0), 0, 1);
    ai.style = ai.bold > 0.6 ? 'bold' : ai.wobbly > 0.6 ? 'wobbly' : 'careful';
    ai.form = r.range(-0.025, 0.025);
    /* AI-only trim: take 80 % of the top-speed spread from the speed stat
     * away so one racer does not win most all-AI races (measured: with half
     * of it Dash won 40 %); humans keep their stats. */
    ai.statTrim = 1 - 0.8 * 0.03 * (st.speed - 3);
    ai.commit = SR.clamp(0.56 + 0.34 * skill + 0.1 * (ai.bold - 0.5) + r.range(-0.03, 0.03), 0.45, 0.95);
    ai.lineUse = SR.clamp(0.45 + 0.5 * skill + r.range(-0.1, 0.1), 0.3, 1);
    ai.bias = r.range(-1, 1) * (1.0 + 1.6 * ai.wobbly) * (1.2 - 0.6 * skill);
    ai.biasT = r.range(3, 8);
    ai.see = SR.clamp(0.4 + 0.55 * skill + 0.1 * (0.5 - ai.wobbly), 0.2, 0.97);
    ai.driftAppetite = skill >= 0.6 ? SR.clamp(0.35 + 0.6 * ai.bold + 0.2 * skill, 0, 1) : 0;
    ai.itemEager = 0.7 + 0.6 * (1 - ai.bold);          /* multiplies the gadget delay */
    ai.phase = r.range(0, SR.TAU);
    /* start: most press the gas in time for a zoomy start, some too early, some late */
    var good = r.chance(0.35 + 0.55 * skill);
    ai.gasAt = good ? r.range(0.35, 1.4) : (r.chance(0.5) ? r.range(1.7, 2.6) : r.range(-0.3, 0.05));
    ai.out = { steer: 0, gas: 0, brake: false, drift: false, use: false, horn: false };
    ai.off = 0; ai.err = 0; ai.errT = 0; ai.errTarget = 0; ai.liftT = 0;
    ai.slowT = 0; ai.revT = 0; ai.revSteer = 0;
    ai.itemT = 0; ai.itemDelay = 0; ai.lastUse = false; ai.itemKey = null;
    ai.band = 0; ai.seen = {}; ai.seenN = 0; ai.stripPlan = {};
    ai.driftT = 0; ai.driftOffT = 0; ai.prevRank = k.rank; ai.hornCd = 0; ai.bonks = 0;
    ai.wallT = 0; ai.eff = 0.9; ai.paceD = null; ai.skimOk = true; ai.skimming = false; ai.skimZone = null; ai.lead = null; ai.leadGap = 0;
  }

  /* ============================================== mercy rule */
  function mercyOk(race, target) {
    if (!target || !target.human) return true;
    if (target.fx.invuln > 0.3 || target.rescue) return false;
    var cd = (race.cls.ai && race.cls.ai.targetCooldown) || 0;
    if (cd <= 0) return true;
    var log = race.aiState.lastTargeted || (race.aiState.lastTargeted = {});
    var last = log[target.idx];
    if (last != null && race.t - last < cd) return false;
    if (target.lastHit && race.t - target.lastHit.t < cd) return false;
    return true;
  }
  function markTarget(race, k, target, hint) {
    if (target && target.human) (race.aiState.lastTargeted || (race.aiState.lastTargeted = {}))[target.idx] = race.t;
    SR.sim.emit(race, 'aiTarget', { kart: k, target: target || null, hint: hint });
  }

  /* ============================================== speed planning */
  function cornerSpeed(k, c, f) {
    var Y = f * k.yawMax;
    return Y / (c + Y * 0.16 / k.top + 1e-6);
  }
  function allowedSpeed(k, ln, f, extraC) {
    var v = Math.max(k.vf, 0), sp = ln.spacing, n = ln.n;
    var dist = Math.min(90, 10 + v * v / (2 * PLAN_DECEL));
    var cnt = Math.ceil(dist / sp), i0 = idxAt(ln, k.d), best = Infinity;
    for (var j = 0; j <= cnt; j++) {
      var ii = (i0 + j) % n, c = Math.abs(ln.curv[ii]) * 1.08 + extraC;
      var vm = Math.min(cornerSpeed(k, c, f), ln.rampSafe[ii]);
      var s = Math.max(0, j * sp - 2);
      var a = Math.sqrt(vm * vm + 2 * PLAN_DECEL * s);
      if (a < best) best = a;
    }
    return best;
  }
  function rampWithin(ln, d, dist) {
    var i0 = idxAt(ln, d), cnt = Math.ceil(dist / ln.spacing);
    for (var j = 0; j <= cnt; j++) if (ln.ramp[(i0 + j) % ln.n] > 0) return true;
    return false;
  }
  function turnAhead(ln, d, from, dist) {
    var sp = ln.spacing, i0 = idxAt(ln, d + from), cnt = Math.max(1, Math.round(dist / sp)), s = 0;
    for (var j = 0; j < cnt; j++) s += ln.curv[(i0 + j) % ln.n] * sp;
    return s;
  }

  /* ============================================== rubber band */
  /* average progress speeds: humans (race.aiState.pace) and each rival's own
   * efficiency (pace / its current top speed) */
  SR.sim.addHook('postStep', function (race) {
    if (race.phase !== 'racing' || !race.humans.length) return;
    var st = race.aiState, pace = st.pace || (st.pace = {}), prev = st.paceD || (st.paceD = {});
    for (var i = 0; i < race.humans.length; i++) {
      var h = race.humans[i], p = prev[h.idx];
      prev[h.idx] = h.raceDist;
      if (p == null) { pace[h.idx] = h.top * 0.85; continue; }
      var v = SR.clamp((h.raceDist - p) / DT, -5, h.top * 1.6);
      pace[h.idx] += (v - pace[h.idx]) * SR.damp(1 / 7, DT);
    }
  });
  function trackEff(race, k) {
    var ai = k.ai, p = ai.paceD;
    ai.paceD = k.raceDist;
    if (p == null || race.phase !== 'racing' || k.rescue) return;
    var top = k.top * (k.aiSpeedMul || 1) * (k.speedMul || 1);
    var e = SR.clamp((k.raceDist - p) / DT / Math.max(top, 1), 0, 1.4);
    ai.eff += (e - ai.eff) * SR.damp(1 / 12, DT);
  }
  function slots(race, B) {
    var st = race.aiState;
    if (!st.slots) {
      var r = race.rng.fork('aiSlots'), ais = race.karts.filter(function (k) { return !k.human; });
      r.shuffle(ais);
      st.slots = {}; st.slotT = r.range(12, 22); st.slotRng = r;
      ais.forEach(function (k, i) {
        var u = ais.length > 1 ? i / (ais.length - 1) : 0.5;
        st.slots[k.idx] = SR.lerp(B.slotMax, B.slotMin, u) + r.range(-4, 4) * (B.slotMax > B.slotMin ? 1 : 0);
      });
    }
    return st.slots;
  }
  /* once per step (from the first rival that thinks): maybe swap two slots */
  function slotSwap(race, B) {
    var st = race.aiState;
    if (!st.slots || st.slotFrame === race.frame) return;
    st.slotFrame = race.frame;
    st.slotT -= DT;
    if (st.slotT > 0) return;
    var r = st.slotRng, ids = Object.keys(st.slots);
    st.slotT = r.range(12, 22);
    if (ids.length < 2 || B.slotMax <= B.slotMin) return;
    var i = r.int(0, ids.length - 2), sorted = ids.slice().sort(function (a, b) { return st.slots[b] - st.slots[a]; });
    var a = sorted[i], b = sorted[i + 1], t = st.slots[a];
    st.slots[a] = st.slots[b]; st.slots[b] = t;
  }
  function bandTarget(race, k, base) {
    if (race.demo || k.human || race.phase !== 'racing') return 0;
    var hs = race.humans, hi = -Infinity, lo = Infinity, hiK = null, loK = null, i;
    for (i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.finished) continue;
      if (h.raceDist > hi) { hi = h.raceDist; hiK = h; }
      if (h.raceDist < lo) { lo = h.raceDist; loK = h; }
    }
    if (!hiK) return 0;
    var B = BANDS[race.cls.id] || DEFAULT_BAND, pace = race.aiState.pace || {};
    var slot = slots(race, B)[k.idx] || 0;
    slotSwap(race, B);
    var ref = slot >= 0 ? hi + slot : lo + slot, refK = slot >= 0 ? hiK : loK;
    var normal = k.top * base * SR.clamp(k.ai.eff, 0.6, 1.1);          /* this rival's usual pace */
    var p = pace[refK.idx], deficit = p == null ? 0 : SR.clamp(1 - p / Math.max(normal, 1), 0, B.max);
    var g = k.raceDist - ref;
    if (g > 0) {
      return -Math.min(B.max, deficit + B.ahead0 + (B.ahead - B.ahead0) * SR.smoothstep(0, B.range, g)) *
        SR.smoothstep(-2, 6, g);
    }
    g = -g;
    return -deficit * B.near * (1 - SR.smoothstep(8, 45, g)) + B.behind * SR.smoothstep(30, B.range + 30, g);
  }

  /* ============================================== lateral planning */
  var ivs = [];
  for (var _i = 0; _i < 24; _i++) ivs.push([0, 0]);
  var nIv = 0;
  function block(a, b) { if (nIv < ivs.length) { ivs[nIv][0] = a; ivs[nIv][1] = b; nIv++; } }
  function isFree(x) { for (var i = 0; i < nIv; i++) if (x > ivs[i][0] && x < ivs[i][1]) return false; return true; }
  function chooseLat(want, lo, hi) {
    want = SR.clamp(want, lo, hi);
    if (isFree(want)) return want;
    var best = want, bd = Infinity;
    for (var i = 0; i < nIv; i++) {
      for (var e = 0; e < 2; e++) {
        var c = SR.clamp(e ? ivs[i][1] + 0.15 : ivs[i][0] - 0.15, lo, hi);
        if (!isFree(c)) continue;
        var dd = Math.abs(c - want);
        if (dd < bd) { bd = dd; best = c; }
      }
    }
    return best;
  }

  function harmful(e, k) {
    if (!e.alive || e.active === false || e.hidden || !(e.radius > 0) || !e.beh || !e.beh.onKart) return false;
    if (e.y > 3) return false;
    if (e.owner === k.idx && e.age < e.ownerGrace) return false;
    return true;
  }

  /* where to be across the road at look-ahead distance dl */
  function planLat(race, k, ln, dl, v) {
    var ai = k.ai, tr = race.track, L = tr.length, i;
    var li = idxAt(ln, dl), lo = ln.lo[li], hi = ln.hi[li];
    var want = latAt(ln, dl) * ai.lineUse + ai.bias + ai.err;
    /* shallow shortcuts while boosting (first: the boost is already in hand),
     * else boost strips and ramps on purpose */
    var bestGap = 70, pull = null;
    var boostLeft = k.fx.boost, boostItem = holdsHint(k, 'boost');
    ai.skimming = false;
    if (ai.skimZone && (boostLeft <= 0.15 || zoneRel(tr, ai.skimZone, k.d) > ai.skimZone.len + 5 && SR.mod(ai.skimZone.d0 - k.d, L) > 50)) ai.skimZone = null;
    if (ai.skimOk) {
      for (i = 0; i < ln.skim.length; i++) {
        var Z = ln.skim[i], zz = Z.z, g2 = SR.mod(zz.d0 - k.d, L), in2 = zoneRel(tr, zz, k.d) <= zz.len;
        if (in2) g2 = 0;
        if (g2 >= bestGap || g2 > 45) continue;
        var need = (g2 + zz.len * TUNE.skimCover) / Math.max(v, 8);
        var going = ai.skimZone === zz && boostLeft > 0.15;            /* committed: ride the boost out */
        if (going || boostLeft > need || (boostItem && g2 < 40 && !in2)) {
          ai.skimZone = zz;
          bestGap = g2; pull = Z; ai.skimming = true;
          if (boostItem && boostLeft <= 0 && g2 < 9) ai.fireBoost = true;
        }
      }
    }
    for (i = 0; i < ln.attract.length && !pull; i++) {
      var A = ln.attract[i], z = A.z, gap = SR.mod(z.d0 - k.d, L), inside = zoneRel(tr, z, k.d) <= z.len;
      if (inside) gap = 0;
      if (gap >= bestGap) continue;
      var key = z.d0 + ':' + A.c;
      var plan = ai.stripPlan[key];
      if (plan == null || (gap > 60 && plan.lap !== k.lap)) {
        plan = ai.stripPlan[key] = { lap: k.lap, go: ai.rng.chance(A.kind === 'boost' ? 0.45 + 0.5 * ai.bold + 0.1 * ai.see : 0.5 + 0.4 * ai.bold) };
      }
      if (!plan.go) continue;
      bestGap = gap; pull = A;
    }
    if (pull) {
      var w = pull.kind ? SR.smoothstep(55, 18, bestGap) : SR.smoothstep(45, 15, bestGap);
      want = SR.lerp(want, pull.c, w);
      var p = pull.z;
      lo = Math.min(lo, p.latMin + 1); hi = Math.max(hi, p.latMax - 1);
      lo = Math.max(lo, -ln.track.samples[li].hw + 1.2); hi = Math.min(hi, ln.track.samples[li].hw - 1.2);
    }
    /* line up a shot: drift toward the lane of a fair target ahead */
    ai.aimAt = null;
    if (!ai.skimming && holdsHint(k, 'shoot-ahead') && ai.itemT > ai.itemDelay * 0.5) {
      var tg = null, tgGap = 45;
      for (i = 0; i < race.karts.length; i++) {
        var c = race.karts[i], cg = c.raceDist - k.raceDist;
        if (c === k || c.rescue || c.finished || cg < 6 || cg > tgGap || !mercyOk(race, c)) continue;
        tg = c; tgGap = cg;
      }
      if (tg) { ai.aimAt = tg; want = SR.lerp(want, tg.lat, 0.3 + 0.6 * ((race.cls.ai && race.cls.ai.skill) || 0.5)); }
    }
    /* obstacles: traps, hazards, slow karts */
    nIv = 0;
    var ents = race.entities;
    for (i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (!harmful(e, k)) continue;
      var eg = SR.mod(e.d - k.d, L);
      if (eg > 48 || eg < -1) continue;
      var seen = ai.seen[e.id];
      if (seen == null) {
        if (ai.seenN > 80) { ai.seen = {}; ai.seenN = 0; }
        seen = ai.seen[e.id] = ai.rng.chance(e.hazard ? Math.min(0.97, ai.see + 0.1) : ai.see); ai.seenN++;
      }
      if (!seen) continue;
      var smp = tr.samples[e.si] || tr.samples[0];
      var lv = ((e.x - e.px) * smp.nx + (e.z - e.pz) * smp.nz) / DT;
      var ta = Math.min(2, eg / Math.max(v, 6));
      var el = e.lat + SR.clamp(lv, -15, 15) * ta, rr = e.radius + k.R + 0.9;
      block(el - rr, el + rr);
    }
    ai.lead = null;
    var leadGap = 18;
    for (i = 0; i < race.karts.length; i++) {
      var o = race.karts[i];
      if (o === k || o.rescue || o.y > 2) continue;
      var og = o.raceDist - k.raceDist;
      if (og > -3 && og < 1.5) {
        /* alongside and sliding toward us: sidestep where it is heading */
        var as = tr.samples[o.si] || tr.samples[0], alv = o.vx * as.nx + o.vz * as.nz - (k.vx * as.nx + k.vz * as.nz);
        var dl2 = k.lat - o.lat;
        if (Math.abs(dl2) < 4.5 && alv * dl2 > 1.5) {
          var pa = o.lat + SR.clamp(alv, -10, 10) * 0.6;
          block(Math.min(o.lat, pa) - 2.8, Math.max(o.lat, pa) + 2.8);
        }
        continue;
      }
      if (og < 1.5 || og > 24 || (o === ai.aimAt && og > 9)) continue;
      /* speed ALONG the track: a kart sliding sideways or spinning is slow
       * even if its own forward speed is high */
      var os = tr.samples[o.si] || tr.samples[0];
      var ovt = o.vx * os.tx + o.vz * os.tz;
      var slow = o.fx.spin > 0 || o.fx.squash > 0 || ovt < 5 || v - ovt > 1 + 0.12 * og;
      if (!slow) continue;
      /* where it will be across the road when we get there (karts slide too) */
      var olv = SR.clamp((o.vx * os.nx + o.vz * os.nz), -12, 12);
      var pl = o.lat + olv * Math.min(1.5, og / Math.max(v - ovt, 3));
      block(Math.min(o.lat, pl) - 2.8, Math.max(o.lat, pl) + 2.8);
      if (og < leadGap) { leadGap = og; ai.lead = o; ai.leadGap = og; ai.leadV = ovt; }
    }
    return nIv ? chooseLat(want, lo, hi) : SR.clamp(want, lo, hi);
  }

  function holdsHint(k, hint) {
    if (!k.item) return false;
    var def = SR.items.get(k.item.id);
    return !!(def && def.aiHint === hint);
  }

  /* ============================================== gadgets */
  function firstInCone(race, k, maxD) {
    var fx = Math.sin(k.heading), fz = Math.cos(k.heading), best = null, bd = maxD;
    for (var i = 0; i < race.karts.length; i++) {
      var o = race.karts[i];
      if (o === k || o.rescue || o.finished || Math.abs(o.y - k.y) > 1.6) continue;
      var dx = o.x - k.x, dz = o.z - k.z, f = dx * fx + dz * fz;
      if (f < 3 || f > bd) continue;
      var side = Math.abs(dx * -fz + dz * fx);
      if (side < 1.5 + f * 0.03) { best = o; bd = f; }
    }
    return best;
  }
  function threatNear(race, k, r) {
    var ents = race.entities;
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (!e.alive || e.owner === k.idx || !(e.swattable || (e.hazard && e.radius > 0)) || e.hidden) continue;
      if (SR.dist2(e.x, e.z, k.x, k.z) < r * r) return true;
    }
    return false;
  }

  function wantItem(race, k, def) {
    var ai = k.ai, t, gap, i;
    /* a shield goes up at once (after a short reaction) when a shot is coming */
    if (def.aiHint === 'defend' && ai.itemT > 0.25 + 0.5 * (1 - ai.see) && threatNear(race, k, 22)) return { target: null };
    if (ai.itemT < ai.itemDelay) return false;
    var ttgt = typeof def.target === 'function' ? def.target(race, k) : undefined;
    if (ttgt && ttgt !== k && !mercyOk(race, ttgt)) return false;
    switch (def.aiHint) {
      case 'shoot-ahead':
        t = firstInCone(race, k, 50);
        if (t) { if (!mercyOk(race, t)) return false; return { target: t }; }
        if (ai.itemT > 9 + 4 * (1 - ai.bold)) {
          /* nothing lined up for a while: fire down a straight if no human is in reach */
          t = firstInCone(race, k, 90);
          if (t && t.human) return false;
          return { target: null };
        }
        return false;
      case 'lob-ahead':
        t = ttgt !== undefined ? ttgt : SR.sim.kartAhead(race, k);
        if (!t || t === k) return ai.itemT > 8 ? { target: null } : false;
        gap = t.raceDist - k.raceDist;
        if (gap > 4 && gap < 75 && mercyOk(race, t)) return { target: t };
        return false;
      case 'drop-behind':
        t = SR.sim.kartBehind(race, k);
        if (t && !t.finished) {
          gap = k.raceDist - t.raceDist;
          if (gap > 2 && gap < 26 && Math.abs(t.lat - k.lat) < 4) return mercyOk(race, t) ? { target: t } : false;
          if (gap < 40 && t.human && !mercyOk(race, t)) return false;
        }
        return ai.itemT > 10 ? { target: null } : false;
      case 'boost':
        if (ai.fireBoost) return { target: null };
        if (k.fx.boost > 0.3) return false;
        if (k.surface !== 'road' && k.vf > 3) return { target: null };          /* grass rescue */
        var v1 = k.top * 1.3;
        if (allowedSpeed(k, ai.line, ai.commit * 1.05, 0) > v1 * 0.95) return { target: null };
        return ai.itemT > 12 ? { target: null } : false;
      case 'defend':
        if (threatNear(race, k, 22)) return { target: null };
        t = SR.sim.kartBehind(race, k);
        if (t && (t.item || t.roulette) && k.raceDist - t.raceDist < 15) return { target: null };
        return ai.itemT > ai.itemDelay + 2.5 + 3 * (1 - ai.bold) ? { target: null } : false;
      case 'target-leader':
        t = ttgt !== undefined ? ttgt : SR.sim.leader(race);
        if (!t || t === k) return ai.itemT > 9 ? { target: null } : false;
        return mercyOk(race, t) ? { target: t } : false;
      case 'burst-near':
        var near = SR.sim.kartsNear(race, k.x, k.z, 7.5, k);
        for (i = 0; i < near.length; i++) if (near[i].human && !mercyOk(race, near[i])) return false;
        if (near.length) return { target: near[0] };
        if (SR.sim.entitiesNear(race, k.x, k.z, 14, function (e) { return e.swattable && e.owner !== k.idx; }).length) return { target: null };
        return ai.itemT > 14 ? { target: null } : false;
      default:
        if (ttgt && ttgt !== k) return { target: ttgt };
        return ai.itemT > 3 ? { target: null } : false;
    }
  }

  function gadgets(race, k, out) {
    var ai = k.ai, cls = race.cls.ai || {};
    if (!k.item || k.finished || k.roulette) { ai.itemT = 0; ai.itemKey = null; ai.lastUse = false; ai.fireBoost = false; return; }
    var key = k.item.id + ':' + k.item.uses;
    if (ai.itemKey !== key) {
      ai.itemKey = key;
      var dl = cls.itemDelay || [1, 3];
      ai.itemDelay = ai.rng.range(dl[0], dl[1]) * (ai.itemT > 0 ? 0.35 : ai.itemEager);
      ai.itemT = 0;
    }
    ai.itemT += DT;
    if (ai.lastUse) { ai.lastUse = false; return; }
    if (k.fx.spin > 0 || k.fx.launch > 0 || k.itemCooldown > 0) return;
    var def = SR.items.get(k.item.id);
    if (!def) return;
    var w = wantItem(race, k, def);
    if (!w) return;
    ai.fireBoost = false;
    if (w.target || def.aiHint !== 'boost') markTarget(race, k, w.target, def.aiHint || 'other');
    out.use = true; ai.lastUse = true;
  }

  /* ============================================== driving */
  function think(race, k) {
    var ai = k.ai, cls = race.cls.ai || {};
    if (!ai.ready) init(race, k);
    var out = ai.out, tr = race.track, ln = getLine(tr);
    ai.line = ln;
    out.steer = 0; out.gas = 0; out.brake = false; out.drift = false; out.use = false; out.horn = false;
    var skill = cls.skill != null ? cls.skill : 0.5, mistakes = cls.mistakes || 0;

    /* top-speed knob (only AI-driven karts are scaled by it in the sim) */
    var base = (cls.speedMul || 1) * (1 + ai.form) * ai.statTrim;
    trackEff(race, k);
    ai.band = SR.approach(ai.band, bandTarget(race, k, base), 0.1 * DT);
    if (!k.human || race.demo) k.aiSpeedMul = base * (1 + ai.band);

    if (race.phase === 'countdown') {
      out.gas = race.t >= race.countdown - ai.gasAt ? 1 : 0;
      return out;
    }

    var v = Math.max(0, k.vf), rng = ai.rng;
    var pr = k.proj, hw = pr.hw || 7;

    /* ---- slow drifts of character: lane bias, mistakes ---- */
    ai.biasT -= DT;
    if (ai.biasT <= 0) {
      ai.bias = rng.range(-1, 1) * (1.0 + 1.6 * ai.wobbly) * (1.2 - 0.6 * skill);
      ai.biasT = rng.range(3, 8);
    }
    if (ai.errT > 0) { ai.errT -= DT; if (ai.errT <= 0) ai.errTarget = 0; }
    else if (rng.chance(mistakes * (0.5 + ai.wobbly) * 0.09 * DT)) {
      ai.errTarget = (rng.chance(0.5) ? 1 : -1) * rng.range(1.5, 3.5); ai.errT = rng.range(0.8, 2.0);
    }
    ai.err = SR.approach(ai.err, ai.errTarget, 3 * DT);
    if (ai.liftT > 0) ai.liftT -= DT;
    else if (!k.finished && rng.chance(mistakes * 0.035 * DT)) ai.liftT = rng.range(0.25, 0.7);

    /* ---- where to aim ---- */
    var look = SR.clamp(5 + v * (0.42 + 0.1 * (1 - skill)), 6, 24);
    if (!k.grounded && k.airKind === 'ramp') look = Math.max(look, v * 0.8);   /* aim for the landing */
    var dl = k.d + look;
    var wantLat = planLat(race, k, ln, dl, v);
    ai.off = wantLat;
    var P = tr.pointAt(dl, wantLat);
    var dx = P.x - k.x, dz = P.z - k.z, dist = Math.sqrt(dx * dx + dz * dz) || 1;
    var diff = SR.angleDiff(k.heading, Math.atan2(dx, dz));      /* + = target is to the left */
    var yawScale = Math.min(1, v / 5) * (1 - 0.16 * SR.clamp(v / k.top, 0, 1.3));
    var omega = v * 2 * Math.sin(diff) / dist;                   /* pure pursuit: heading rate wanted */
    var steer;
    if (v > 6 && Math.abs(diff) < 1.1) steer = -omega / (k.yawMax * Math.max(yawScale, 0.2));
    else steer = -diff * 2.6;
    steer += Math.sin(race.t * 2.7 + ai.phase) * ai.wobbly * (1 - skill) * 0.12;
    steer = SR.clamp(steer, -1, 1);

    /* ---- wrong way / facing sideways after a hit ---- */
    var s0 = tr.samples[k.si] || tr.samples[0];
    var trackDiff = SR.angleDiff(k.heading, s0.heading);
    if (Math.abs(trackDiff) > 1.7) steer = trackDiff > 0 ? -1 : 1;

    /* ---- speed ---- */
    var commit = ai.commit * (k.fx.dizzy > 0 ? 0.9 : 1);
    var extraC = Math.abs(ai.err) > 0.5 ? 0.004 : 0;
    var allowed = allowedSpeed(k, ln, commit, extraC);
    var gas = 1, brake = false;
    var topNow = k.top * (k.aiSpeedMul || 1) * (k.speedMul || 1);
    if (v > allowed + 0.4) {
      gas = SR.clamp(allowed / Math.max(topNow, 1), 0, 1);
      if (v > allowed + 3.5 && k.fx.boost <= 0) brake = true;
    }
    if (Math.abs(diff) > 1.1 && v > 9) gas = Math.min(gas, 0.4);
    /* a slower kart right in front that we cannot get around in time: ease
     * off rather than ram it (bonks stay soft and funny, not a rear-end) */
    var ld = ai.lead;
    if (ld && Math.abs(ld.lat - k.lat) < 2.6) {
      var closing = v - Math.max(0, ai.leadV);
      if (closing > 2 && ai.leadGap < 3 + closing * 1.1) {
        gas = Math.min(gas, SR.clamp((Math.max(0, ai.leadV) - 0.5) / Math.max(topNow, 1), 0, 1));
        if (closing > 5 && ai.leadGap < 3 + closing * 0.6) brake = true;
      }
    }
    if (ai.liftT > 0) gas = 0;
    if (k.finished) gas = Math.min(gas, 0.85);

    /* ---- drifting (zippy / turbo) ---- */
    var drift = false, d = k.drift;
    if (ai.driftAppetite > 0 && !k.finished) {
      ai.driftOffT -= DT;
      if (d.active) {
        ai.driftT += DT;
        var rem = turnAhead(ln, k.d, 0, 16), dir = d.dir;
        var s = (-omega / (k.yawMax * Math.max(yawScale, 0.3))) * dir / 1.18;   /* wanted steerEff/dir */
        var ds = SR.clamp((s - 0.6) / 0.5, -1, 1);
        var edgeOut = k.lat * dir < -(hw - 1.2);                                  /* sliding out wide */
        if (rem * dir < 0.12 || rampWithin(ln, k.d, 18) || (k.fx.boost > 0 && d.stage === 0) || s < 0.05 || v < 8 || ai.driftT > 3.2 || edgeOut || Math.abs(diff) > 0.9) {
          drift = false; ai.driftOffT = 0.6;
        } else { drift = true; steer = dir * Math.max(ds, -1); }
      } else if (ai.driftOffT <= 0 && v > TUNE.driftMinSpeed && k.grounded && k.surface === 'road' && k.fx.wobble <= 0 &&
        k.fx.dizzy <= 0 && k.fx.boost <= 0 && !ai.skimZone && Math.abs(diff) < 0.6) {
        var ta = turnAhead(ln, k.d, 4, TUNE.driftLook), cNow = ln.curv[idxAt(ln, k.d + 6)];
        if (!rampWithin(ln, k.d, 45) && Math.abs(ta) > TUNE.driftMinTurn && cNow * ta > 0 && Math.abs(cNow) > 0.012) {
          var key = Math.floor(SR.mod(k.d, ln.L) / 40) + ':' + k.lap;
          if (ai.driftKey !== key) { ai.driftKey = key; ai.driftGo = rng.chance(ai.driftAppetite); }
          if (ai.driftGo) {
            drift = true; ai.driftT = 0;
            var sd = ta > 0 ? 1 : -1;
            steer = sd * Math.max(0.55, Math.abs(steer));
          }
        }
      }
    }

    /* ---- stuck: back out of the barrier ---- */
    var busy = k.fx.spin > 0 || k.fx.launch > 0 || !k.grounded;
    if (ai.revT > 0) {
      ai.revT -= DT;
      out.steer = -ai.revSteer; out.gas = 0; out.brake = true; out.drift = false;
      gadgets(race, k, out);
      return out;
    }
    if (!busy && v < 1.2 && race.raceTime > 1.5) ai.slowT += DT; else ai.slowT = Math.max(0, ai.slowT - 2 * DT);
    if (ai.slowT > 0.6) {
      ai.slowT = 0;
      var nearWall = Math.abs(k.lat) > (pr.wall || hw + 8) - 2.6;
      if (nearWall || Math.abs(diff) > 0.6) { ai.revT = 0.75; ai.revSteer = steer >= 0 ? 1 : -1; }
    }

    /* ---- horn: a cheeky toot when slipping past a human, or after a bonk ---- */
    if (ai.hornCd > 0) ai.hornCd -= DT;
    else if (!race.demo) {
      var kb = k.rank < ai.prevRank ? SR.sim.kartBehind(race, k) : null;
      if (kb && kb.human && SR.dist2(kb.x, kb.z, k.x, k.z) < 144 && rng.chance(0.35)) { out.horn = true; ai.hornCd = 9; }
      else if (k.tally.bonks > ai.bonks && rng.chance(0.12)) { out.horn = true; ai.hornCd = 9; }
    }
    ai.prevRank = k.rank; ai.bonks = k.tally.bonks;

    out.steer = steer; out.gas = gas; out.brake = brake; out.drift = drift;
    gadgets(race, k, out);
    return out;
  }

  /* build the line when a race is created, not on its first frame */
  SR.sim.addHook('create', function (race) { getLine(race.track); });

  SR.ai = {
    think: think,
    line: getLine,
    latAt: latAt,
    BANDS: BANDS,
    TUNE: TUNE,
    mercyOk: mercyOk,
    debug: function (k) {
      var a = k.ai || {};
      return k.name + ' ' + (a.style || '?') + ' band ' + ((a.band || 0) * 100).toFixed(1) + '% lat ' + (k.lat || 0).toFixed(1) +
        '->' + (a.off || 0).toFixed(1) + ' v ' + (k.vf || 0).toFixed(1);
    }
  };
})();
