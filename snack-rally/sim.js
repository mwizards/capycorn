/* =====================================================================
 * SNACK RALLY - sim.js : deterministic, DOM-free race simulation.
 * =====================================================================
 * API
 *   race = SR.sim.createRace(config)
 *   SR.sim.step(race, inputs)          advance exactly SR.DT (1/60 s)
 *        inputs[player] = {steer -1..1 (+ = right), gas 0..1|bool,
 *                          brake bool, drift bool, use bool, horn bool}
 *        Human karts read inputs[kart.player]; every other kart (and humans
 *        when race.demo or kart.autopilot) is driven by SR.ai.think(race, kart).
 *        `use` and `horn` are edge-triggered inside the sim (hold = once).
 *   SR.sim.run(race, seconds, inputsFn?) steps many times (tests/warp)
 *   SR.sim.applyHit(race, kart, {kind, source, item, entity, duration,
 *        power, invuln, ignoreShield, ignoreInvuln, hazard})
 *        -> 'hit' | 'blocked' | 'immune' | 'ignored'
 *        kinds: spin | launch | squash | wobble (+ any in SR.sim.hitKinds)
 *   SR.sim.giveBoost(race, kart, seconds, {power 1.3, source, ram,
 *        ignoreGrass, onRam(race, rammer, victim)})
 *   SR.sim.giveShield(race, kart, seconds=10)
 *   SR.sim.giveItem(race, kart, itemId)     straight into the hands
 *   SR.sim.hop(race, kart, vy, why)          harmless pop into the air (no
 *        event: emit 'hazard' yourself for a geyser; lands with 'land')
 *   SR.sim.shove(race, kart, ix, iz)         velocity impulse / mass
 *   SR.sim.rescue(race, kart, reason)        soap-bubble rescue now
 *   SR.sim.spawnEntity(race, type, opts) -> entity
 *        opts: {x, y, z, vx, vy, vz, heading, owner (kart idx|-1), ttl,
 *               radius, model, item, ...anything; behaviour init gets opts}
 *   SR.sim.despawn(race, entity, reason)
 *   SR.sim.moveEntity(race, e, dt)   default entity motion (see below)
 *   SR.sim.entitiesNear(race, x, z, r, filterFn?) -> [entity]
 *   SR.sim.kartsNear(race, x, z, r, exceptKart?) -> [kart]
 *   SR.sim.leader(race), SR.sim.kartAtRank(race, rank), SR.sim.kartAhead(race, kart),
 *   SR.sim.kartBehind(race, kart)
 *   SR.sim.rollItem(race, kart) -> item id   (rank-weighted roulette)
 *   SR.sim.pickRivals(rng, humanIds, count, order?) -> AI racer ids for a race
 *        (seeded pick from the roster; see the function; race.rivals = the result)
 *   SR.sim.emit(race, type, fields)          emit a custom event
 *   SR.sim.results(race) -> [{idx, kart, racerId, name, human, player, rank,
 *        finished, time, points}] sorted by rank (unfinished: estimated time)
 *   SR.sim.addHook(name, fn)  name: 'create'(race) 'preStep'(race)
 *        'postStep'(race) 'kart'(race, kart, input) after physics each step
 *   SR.sim.KART_R (kart collision radius), SR.sim.GRAVITY
 *
 * CONFIG for createRace (all optional)
 *   {track:'grove'|def|built, cls:'chill'|'zippy'|'turbo', laps:3, seed:1,
 *    players:[{racer:'capy'}, {racer:'dash'}]   (0, 1 or 2 humans),
 *    racers:[...ids] grid fill order for AI (default: seeded shuffle),
 *    karts:8, demo:false, give:'berry' (player 1 item), items:[allowed ids],
 *    countdown:3 (seconds, 0 = instant GO), log:false}
 *
 * RACE OBJECT
 *   {config, track (built), cls (class def), rng (SR.RNG), t (sim s),
 *    frame, phase: 'countdown'|'racing'|'done', goT (t of GO|null),
 *    raceTime (s since GO, 0 before), laps, karts[], humans[] (karts),
 *    boxes[], entities[], events[] (this step), log[] (if config.log),
 *    finishCount, demo, results (set at end), nextId, warnings[],
 *    countdown (s, GO time), cdStage (0 before 'Ready', 1 Ready, 2 Set),
 *    trackState{}, itemState{}, aiState{}  (free scratch per lane: put
 *    per-kart lane data in e.g. race.itemState[kart.idx], not on the kart)}
 *
 * KART OBJECT (fields other lanes read; never replace the object)
 *   idx, racerId, racer (def), name, human, player (0|1|-1), autopilot
 *   x, y, z, vx, vy, vz, heading, vf (signed forward speed), speed (|v| xz)
 *   px, py, pz, ph = position/heading at the start of the last step: render
 *       interpolates  lerp(px, x, alpha)  with alpha = accumulator / SR.DT
 *   steer (smoothed -1..1), grounded, airT, top (m/s top speed for class)
 *   lap (lap being driven, 0 on grid, laps+1 after finishing), cp (gate),
 *   d (lap distance), lat (lateral offset), si (sample hint), raceDist
 *   rank (1..n), finished, finishTime, finishRank, lapTimes[]
 *   item {id, uses} | null, roulette {t, dur, item} | null
 *   fx {spin, launch, squash, wobble, dizzy, boost, shield, invuln}: seconds
 *       left (launch is 1 while flying from a hit); fxDur{} = full duration
 *   boostPower, boostSource, drift {active, dir, t, stage 0..2}
 *   surface 'road'|'shoulder'|'wall', zone (track zone|null)
 *   wrongWay, lostT, rescue {t, dur, ...} | null
 *   input (this step), prevInput, aiSpeedMul (AI rubber band, AI karts only),
 *   speedMul (any lane may scale top speed), lastHit {t (race.t), kind,
 *       source (kart idx|-1), item} (overlays: age = race.t - lastHit.t)
 *   ai {} (AI lane scratch), vis {spin (extra yaw), lean, squash 0..1},
 *   tally {hitsGiven, hitsTaken, items, bonks, rescues, walls, drifts, topSpeed}
 *
 * ENTITY OBJECT  {id, type, model, x, y, z, vx, vy, vz, heading, spin,
 *   px, py, pz, ph (previous step, for interpolation),
 *   radius, height, owner (kart idx|-1), age, ttl, alive, hazard, item,
 *   ownerGrace, gravity, bounceWalls, swattable, si, d, lat, scale, data{},
 *   feature (hazards), bounces, beh (the behaviour def),
 *   active (default true; false = no kart contact this step),
 *   hidden (opts.hidden or behaviour.hidden; render skips it)}
 *   Kart contact: xz distance < e.radius + kart.R and |e.y - (kart.y+0.6)|
 *   < e.height; radius 0 = never touches. The owner is skipped while
 *   e.age < ownerGrace; karts in a rescue bubble are skipped. Entities do
 *   not touch each other: use entitiesNear + despawn (e.g. swatting).
 *   Entities only update while racing (frozen during the countdown).
 * ENTITY BEHAVIOUR  SR.entities.register(type, {
 *   model, radius 1, height 2, ttl Infinity, ownerGrace 0.35, gravity 0,
 *   bounceWalls false, swattable false,
 *   init(race, e, opts), update(race, e, dt) (default: SR.sim.moveEntity),
 *   onKart(race, e, kart) -> true to despawn, onGround(race, e),
 *   onWall(race, e), onExpire(race, e), onDespawn(race, e, reason),
 *   hitWord: 'Toot!' | fn(ev) (speech bubble over karts it hits) })
 *   moveEntity integrates velocity, applies e.gravity, calls onGround when
 *   y <= 0, keeps e.si/d/lat projected, bounces off walls if e.bounceWalls
 *   (calls onWall) else despawns it 'out' when far beyond the wall.
 *
 * GADGET DEF  SR.items.register(id, {name, desc, uses 1, cooldown 0.3,
 *   aiHint (one of SR.AI_HINTS), odds [w1st..w8th] | fn(race, kart, pos0to7),
 *   use(race, kart, ctx{def, item}) -> false to keep it unused,
 *   target(race, kart) -> kart|null  (optional: whom it would hit; the AI
 *        checks it against the per-class human cooldown before using),
 *   model (entity model id, documentation only), hitWord / useWord
 *        (speech bubbles, string | fn(ev)) })
 *   use() runs only when the kart holds it, is not spinning, launched,
 *   rescued, finished, mid-roulette or in the cooldown; uses then drops by
 *   one and itemUse is emitted.
 *
 * BOX OBJECT  {id, x, y, z, d, lat, row, active, timer, spin}
 * SPEED CLASS SR.classes: {name, top (m/s), ai:{speedMul, skill 0..1,
 *   mistakes 0..1, itemDelay [min,max] s, targetCooldown s}}
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var DT = SR.DT;
  var KART_R = 1.2;
  var GRAVITY = 26, RAMP_GRAVITY = 18, LAUNCH_GRAVITY = 13;
  var BOX_R = 1.1, BOX_RESPAWN = 4, ROULETTE = 1.3;
  var INVULN = 2.5;
  var FX_KEYS = ['spin', 'launch', 'squash', 'wobble', 'dizzy', 'boost', 'shield', 'invuln'];
  var EMPTY = { steer: 0, gas: 0, brake: false, drift: false, use: false, horn: false };

  /* wanderRescue: on chill a human driving the wrong way, or wandering on the grass without
   * heading on round the track, gets the soap bubble after this many seconds.
   * laps: the class's default lap count for races started from the game (menu, URL, cup) when
   * none is given - chill is 2 laps, about 2 min for a young kid instead of 3+ min */
  SR.classes.register('chill', { name: 'Chill', top: 20, wanderRescue: 4, laps: 2,
    ai: { speedMul: 0.86, skill: 0.35, mistakes: 0.5, itemDelay: [1.5, 5], targetCooldown: 8 } });
  SR.classes.register('zippy', { name: 'Zippy', top: 25,
    ai: { speedMul: 0.95, skill: 0.65, mistakes: 0.25, itemDelay: [0.8, 3], targetCooldown: 4 } });
  SR.classes.register('turbo', { name: 'Turbo', top: 30,
    ai: { speedMul: 1.0, skill: 0.92, mistakes: 0.08, itemDelay: [0.3, 1.5], targetCooldown: 0 } });

  var hooks = { create: [], preStep: [], postStep: [], kart: [] };
  function runHooks(name, a, b, c) { var h = hooks[name]; for (var i = 0; i < h.length; i++) h[i](a, b, c); }

  /* ------------------------------------------------------------ events */
  function emit(race, type, fields) {
    var ev = { type: type, t: race.t, race: race };
    if (fields) for (var k in fields) ev[k] = fields[k];
    race.events.push(ev);
    if (race.log) race.log.push(ev);
    SR.events.emit(type, ev);
    return ev;
  }

  /* ------------------------------------------------------------ creation */
  function resolveTrack(t) {
    if (!t) t = 'grove';
    if (typeof t === 'string') return SR.track.get(t);
    if (t.samples && t.project) return t;
    return SR.track.build(t);
  }

  function makeKart(race, idx, racerId, human, player) {
    var r = SR.racers.get(racerId) || SR.racers.list()[0];
    var st = r.stats, cls = race.cls;
    var k = {
      idx: idx, racerId: r.id, racer: r, name: r.name, human: !!human, player: human ? player : -1,
      autopilot: false,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, vf: 0, speed: 0, steer: 0,
      grounded: true, airT: 0, airKind: null,
      top: cls.top * (0.94 + 0.03 * (st.speed - 1)),
      accelK: 0.67 + 0.155 * st.accel,
      yawMax: 2.0 + 0.12 * (st.handling - 3),
      grip: 8 + 1.2 * st.handling,
      mass: 0.7 + 0.15 * st.weight,
      R: KART_R,
      lap: 0, cp: 0, d: 0, lat: 0, si: -1, raceDist: 0, rank: idx + 1,
      finished: false, finishTime: 0, finishRank: 0, lapTimes: [], lapStartT: 0,
      item: null, roulette: null, itemCooldown: 0,
      fx: {}, fxDur: {}, boostPower: 1, boostSource: null, boostRam: false, boostIgnoreGrass: false, boostOnRam: null,
      drift: { active: false, dir: 0, t: 0, stage: 0 },
      surface: 'road', zone: null,
      wrongWay: false, wrongT: 0, lostT: 0, wanderT: 0, alongAvg: 0, rescue: null,
      input: EMPTY, prevInput: EMPTY, aiSpeedMul: 1, speedMul: 1, lastHit: null,
      ai: {}, vis: { spin: 0, lean: 0, squash: 0 },
      tally: { hitsGiven: 0, hitsTaken: 0, items: 0, bonks: 0, rescues: 0, walls: 0, drifts: 0, topSpeed: 0 },
      gasHeldT: 0, wallCd: 0, bonkCd: 0, proj: {}
    };
    FX_KEYS.forEach(function (key) { k.fx[key] = 0; k.fxDur[key] = 0; });
    k.px = k.x; k.py = k.y; k.pz = k.z; k.ph = k.heading;
    return k;
  }

  function createRace(config) {
    config = config || {};
    var track = resolveTrack(config.track);
    var cls = SR.classes.get(config.cls || 'chill') || SR.classes.get('chill');
    var seed = config.seed != null ? config.seed : 1;
    var race = {
      config: config, track: track, cls: cls, rng: new SR.RNG(seed), seed: seed,
      t: 0, frame: 0, phase: 'countdown', goT: null, raceTime: 0,
      laps: config.laps || (track.def && track.def.laps) || 3,
      karts: [], humans: [], boxes: [], entities: [], events: [], log: config.log ? [] : null,
      finishCount: 0, demo: !!config.demo, results: null, nextId: 1,
      countdown: config.countdown != null ? config.countdown : 3, cdStage: 0,
      trackState: {}, itemState: {}, aiState: {}, warnings: []
    };
    var nK = config.karts || SR.GRID_KARTS || 8;
    var players = (config.players || []).slice(0, nK);
    /* the rivals: the roster is bigger than the grid, so pick who races (seeded) */
    var taken = players.map(function (p) { return p.racer; });
    var pool = pickRivals(race.rng, taken, nK - players.length, config.racers);
    race.rivals = pool.slice();
    /* humans start mid-pack */
    var humanSlots = players.length === 1 ? [Math.min(4, nK - 1)] :
      players.length === 2 ? [Math.min(3, nK - 2), Math.min(4, nK - 1)] : [];
    var ai = 0;
    for (var s = 0; s < nK; s++) {
      var hs = humanSlots.indexOf(s), k;
      if (hs >= 0) k = makeKart(race, s, players[hs].racer, true, hs);
      else k = makeKart(race, s, pool[(ai++) % pool.length], false, -1);
      placeOnGrid(race, k, s);
      race.karts.push(k);
      if (k.human) race.humans.push(k);
    }
    race.humans.sort(function (a, b) { return a.player - b.player; });
    /* lunchboxes */
    track.boxRows.forEach(function (row, ri) {
      row.lats.forEach(function (lat) {
        var p = track.pointAt(row.d, lat);
        race.boxes.push({ id: race.nextId++, x: p.x, y: 1.0, z: p.z, d: row.d, lat: lat, row: ri,
          active: true, timer: 0, spin: race.rng.range(0, SR.TAU) });
      });
    });
    /* hazards */
    track.hazards.forEach(function (f) {
      if (!SR.entities.has(f.entity)) { race.warnings.push('no entity behaviour for hazard ' + f.entity); return; }
      var opts = {}; for (var key in f) opts[key] = f[key];
      opts.owner = -1; opts.hazard = true; opts.feature = f;
      if (opts.ttl == null) opts.ttl = Infinity;
      spawnEntity(race, f.entity, opts);
    });
    if (config.give && race.humans[0] && SR.items.has(config.give)) giveItem(race, race.humans[0], config.give);
    if (track.def && typeof track.def.init === 'function') track.def.init(race);
    if (race.countdown <= 0) startRace(race);
    runHooks('create', race);
    updateRanks(race, true);
    return race;
  }

  /* pickRivals(rng, humanIds, count, order?) -> [count AI racer ids], grid fill order.
   * Never a human's pick; no repeats while the roster has enough racers. With `order`
   * (a Snack Cup's standings order) those racers come first, in that order; any gap
   * is filled at random from rng (the race RNG: one shuffle, as before ten racers), so
   * the choice is fixed by the race seed. Every non-human racer is equally likely to
   * get a seat. */
  function pickRivals(rng, humanIds, count, order) {
    var taken = (humanIds || []).slice(), ids = SR.racers.ids(), out = [];
    function take(id) { if (out.length < count && SR.racers.has(id) && taken.indexOf(id) < 0 && out.indexOf(id) < 0) out.push(id); }
    if (order) order.forEach(take);
    if (out.length < count) {
      var rest = ids.filter(function (id) { return taken.indexOf(id) < 0 && out.indexOf(id) < 0; });
      rng.shuffle(rest).forEach(take);
    }
    /* a roster smaller than the grid: repeat rivals (then humans' racers) to fill it */
    var base = out.length ? out.slice() : ids.slice();
    for (var i = 0; out.length < count && base.length; i++) out.push(base[i % base.length]);
    return out;
  }
  function placeOnGrid(race, k, slot) {
    var tr = race.track, row = Math.floor(slot / 2), col = slot % 2;
    var p0 = tr.pointAt(0, 0);
    var d = tr.length - 8 - row * 7 - col * 3.5;
    var lat = (col ? 1 : -1) * Math.min(p0.hw * 0.38, 3.2);
    var p = tr.pointAt(d, lat);
    k.x = p.x; k.z = p.z; k.y = 0; k.heading = p.heading;
    var pr = tr.project(k.x, k.z, -1, k.proj);
    k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
    k.cp = tr.G - 1; k.lap = 0;
    k.raceDist = computeRaceDist(race, k);
    k.px = k.x; k.py = k.y; k.pz = k.z; k.ph = k.heading;
  }

  function startRace(race) {
    race.phase = 'racing'; race.goT = race.t;
    race.karts.forEach(function (k) { k.lapStartT = race.t; });
    emit(race, 'go', {});
    race.karts.forEach(function (k) {
      var g = k.input && +k.input.gas;
      if (g > 0.5 && race.countdown > 0) {
        var good = k.gasHeldT <= 1.5;
        var dur = good ? 1.2 : 0.6, pw = good ? 1.3 : 1.15;
        giveBoost(race, k, dur, { power: pw, source: 'zoomy' });
        k.vf = k.top * (good ? 0.45 : 0.25);
        k.vx = Math.sin(k.heading) * k.vf; k.vz = Math.cos(k.heading) * k.vf;
        emit(race, 'zoomyStart', { kart: k, power: good ? 2 : 1 });
      }
    });
  }

  /* ------------------------------------------------------------ status */
  var hitKinds = {
    spin: { apply: function (race, k, o) {
      var dur = o.duration || 1.2;
      k.fx.spin = dur; k.fxDur.spin = dur;
      k.fx.dizzy = Math.max(k.fx.dizzy, dur + 0.5); k.fxDur.dizzy = k.fx.dizzy;
      k.vx *= 0.45; k.vz *= 0.45; k.vis.spin = 0;
    } },
    launch: { apply: function (race, k, o) {
      k.vy = o.power || 13; k.y = Math.max(k.y, 0.05);
      k.grounded = false; k.airT = 0; k.airKind = 'launch';
      k.fx.launch = 1; k.fxDur.launch = 1;
      k.vx *= 0.5; k.vz *= 0.5;
    } },
    squash: { apply: function (race, k, o) {
      var dur = o.duration || 1.0;
      k.fx.squash = dur; k.fxDur.squash = dur; k.vis.squash = 1;
      k.vx *= 0.5; k.vz *= 0.5;
    } },
    wobble: { apply: function (race, k, o) {
      var dur = o.duration || 3.0;
      k.fx.wobble = Math.max(k.fx.wobble, dur); k.fxDur.wobble = k.fx.wobble;
    } }
  };

  function applyHit(race, kart, o) {
    o = o || {};
    var kind = o.kind || 'spin';
    if (!kart || kart.rescue) return 'ignored';
    var hk = hitKinds[kind];
    if (!hk) { race.warnings.push('unknown hit kind ' + kind); return 'ignored'; }
    var src = o.source || null;
    if (!o.ignoreInvuln && kart.fx.invuln > 0) {
      emit(race, 'hitImmune', { kart: kart, kind: kind, item: o.item || null });
      return 'immune';
    }
    if (!o.ignoreShield && kart.fx.shield > 0) {
      kart.fx.shield = 0;
      kart.fx.invuln = Math.max(kart.fx.invuln, 0.6); kart.fxDur.invuln = kart.fx.invuln;
      emit(race, 'shieldBlock', { kart: kart, kind: kind, source: src, item: o.item || null });
      emit(race, 'shieldPop', { kart: kart, reason: 'block' });
      return 'blocked';
    }
    if (kart.drift.active) endDrift(race, kart, false);
    hk.apply(race, kart, o);
    if (o.invuln !== 0) { kart.fx.invuln = Math.max(kart.fx.invuln, o.invuln || INVULN); kart.fxDur.invuln = kart.fx.invuln; }
    kart.lastHit = { t: race.t, kind: kind, source: src ? src.idx : -1, item: o.item || null };
    kart.tally.hitsTaken++;
    if (src && src !== kart) src.tally.hitsGiven++;
    emit(race, 'hit', { kart: kart, kind: kind, source: src, item: o.item || null, entity: o.entity || null });
    if (o.hazard) emit(race, 'hazard', { kart: kart, entity: o.entity || null, kind: kind });
    return 'hit';
  }

  function giveBoost(race, kart, seconds, o) {
    o = o || {};
    var pw = o.power || 1.3;
    if (kart.fx.boost <= 0 || pw >= kart.boostPower || o.ram) {
      kart.boostPower = pw; kart.boostSource = o.source || 'boost';
      kart.boostRam = !!o.ram; kart.boostIgnoreGrass = !!o.ignoreGrass; kart.boostOnRam = o.onRam || null;
    }
    kart.fx.boost = Math.max(kart.fx.boost, seconds); kart.fxDur.boost = kart.fx.boost;
    if (kart.vf >= 0 && race.phase !== 'countdown') {
      var kick = Math.min(kart.top * 0.6, kart.vf + 4) - kart.vf;
      if (kick > 0) { kart.vx += Math.sin(kart.heading) * kick; kart.vz += Math.cos(kart.heading) * kick; }
    }
    if (!o.silent) emit(race, 'boost', { kart: kart, source: kart.boostSource, duration: seconds });
  }

  function giveShield(race, kart, seconds) {
    kart.fx.shield = seconds || 10; kart.fxDur.shield = kart.fx.shield;
    emit(race, 'shieldUp', { kart: kart });
  }

  function giveItem(race, kart, id) {
    var def = SR.items.get(id);
    if (!def) return false;
    kart.item = { id: id, uses: def.uses || 1 };
    kart.roulette = null;
    return true;
  }

  function hop(race, kart, vy, why) {
    if (kart.rescue) return;
    kart.vy = Math.max(kart.vy, vy); kart.y = Math.max(kart.y, 0.02);
    if (kart.grounded) { kart.airT = 0; }
    kart.grounded = false; kart.airKind = why || 'hop';
  }

  function shove(race, kart, ix, iz) {
    if (kart.rescue) return;
    kart.vx += ix / kart.mass; kart.vz += iz / kart.mass;
  }

  function tickStatus(race, k) {
    for (var i = 0; i < FX_KEYS.length; i++) {
      var key = FX_KEYS[i];
      if (key === 'launch') continue;
      if (k.fx[key] > 0) {
        k.fx[key] -= DT;
        if (k.fx[key] <= 0) {
          k.fx[key] = 0;
          if (key === 'shield') emit(race, 'shieldPop', { kart: k, reason: 'timeout' });
          else {
            if (key === 'boost') { k.boostRam = false; k.boostIgnoreGrass = false; k.boostOnRam = null; k.boostPower = 1; }
            emit(race, 'statusEnd', { kart: k, kind: key });
          }
        }
      }
    }
    if (k.itemCooldown > 0) k.itemCooldown -= DT;
    if (k.wallCd > 0) k.wallCd -= DT;
    if (k.bonkCd > 0) k.bonkCd -= DT;
    /* visuals */
    if (k.fx.spin > 0) {
      var u = 1 - k.fx.spin / k.fxDur.spin;
      k.vis.spin = (1 - Math.pow(1 - u, 2)) * SR.TAU * 2;
    } else k.vis.spin = 0;
    k.vis.squash = k.fx.squash > 0 ? 1 : Math.max(0, k.vis.squash - DT * 4);
  }

  /* ------------------------------------------------------------ items */
  function rollItem(race, kart) {
    var allowed = race.config.items;
    var defs = SR.items.list().filter(function (d) { return !allowed || allowed.indexOf(d.id) >= 0; });
    if (!defs.length) return null;
    var n = race.karts.length;
    var pos = n > 1 ? Math.round((kart.rank - 1) / (n - 1) * 7) : 0;
    var w = defs.map(function (d) {
      if (typeof d.odds === 'function') return d.odds(race, kart, pos);
      if (Array.isArray(d.odds)) return d.odds[pos] || 0;
      return 1;
    });
    var i = race.rng.weighted(w);
    return i < 0 ? null : defs[i].id;
  }

  function useItem(race, kart) {
    if (!kart.item || kart.itemCooldown > 0 || kart.roulette || kart.rescue) return false;
    if (kart.fx.spin > 0 || kart.fx.launch > 0) return false;
    var def = SR.items.get(kart.item.id);
    if (!def) { kart.item = null; return false; }
    var res = def.use ? def.use(race, kart, { def: def, item: kart.item }) : true;
    if (res === false) return false;
    kart.item.uses--;
    kart.itemCooldown = def.cooldown != null ? def.cooldown : 0.3;
    kart.tally.items++;
    var left = kart.item.uses, id = kart.item.id;
    if (left <= 0) kart.item = null;
    emit(race, 'itemUse', { kart: kart, item: id, usesLeft: left });
    return true;
  }

  /* ------------------------------------------------------------ entities */
  function spawnEntity(race, type, opts) {
    opts = opts || {};
    var beh = SR.entities.get(type) || {};
    var e = {
      id: race.nextId++, type: type, model: opts.model || beh.model || type,
      x: opts.x || 0, y: opts.y || 0, z: opts.z || 0,
      vx: opts.vx || 0, vy: opts.vy || 0, vz: opts.vz || 0,
      heading: opts.heading || 0, spin: opts.spin || 0,
      radius: opts.radius != null ? opts.radius : (beh.radius != null ? beh.radius : 1),
      height: opts.height != null ? opts.height : (beh.height != null ? beh.height : 2),
      owner: opts.owner != null ? opts.owner : -1,
      age: 0, ttl: opts.ttl != null ? opts.ttl : (beh.ttl != null ? beh.ttl : Infinity),
      alive: true, active: true, hidden: !!(opts.hidden != null ? opts.hidden : beh.hidden),
      hazard: !!opts.hazard, item: opts.item || null,
      ownerGrace: opts.ownerGrace != null ? opts.ownerGrace : (beh.ownerGrace != null ? beh.ownerGrace : 0.35),
      gravity: opts.gravity != null ? opts.gravity : (beh.gravity || 0),
      bounceWalls: opts.bounceWalls != null ? opts.bounceWalls : !!beh.bounceWalls,
      swattable: opts.swattable != null ? opts.swattable : !!beh.swattable,
      si: -1, d: 0, lat: 0, scale: opts.scale || 1, bounces: 0,
      feature: opts.feature || null, data: {}, beh: beh, proj: {}
    };
    var pr = race.track.project(e.x, e.z, -1, e.proj);
    e.si = pr.i; e.d = pr.d; e.lat = pr.lat;
    if (beh.init) beh.init(race, e, opts);
    e.px = e.x; e.py = e.y; e.pz = e.z; e.ph = e.heading;
    race.entities.push(e);
    emit(race, 'entitySpawn', { entity: e });
    return e;
  }

  function despawn(race, e, reason) {
    if (!e.alive) return;
    e.alive = false;
    if (e.beh.onDespawn) e.beh.onDespawn(race, e, reason || 'gone');
    emit(race, 'entityDespawn', { entity: e, reason: reason || 'gone' });
  }

  var wallTmp = {};
  function moveEntity(race, e, dt) {
    if (e.gravity) e.vy -= e.gravity * dt;
    e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
    if (e.spin) e.heading += e.spin * dt;
    if (e.gravity && e.y <= 0) {
      e.y = 0;
      if (e.beh.onGround) e.beh.onGround(race, e);
      else e.vy = 0;
    }
    if (!e.alive) return;
    var pr = race.track.project(e.x, e.z, e.si, e.proj);
    e.si = pr.i; e.d = pr.d; e.lat = pr.lat;
    if (e.bounceWalls) {
      var c = race.track.clampToWalls(e.x, e.z, pr, e.radius, wallTmp);
      if (c.hit) {
        e.x = c.x; e.z = c.z;
        var vn = e.vx * c.nx + e.vz * c.nz;
        if (vn < 0) { e.vx -= 2 * vn * c.nx; e.vz -= 2 * vn * c.nz; }
        e.bounces++;
        if (e.beh.onWall) e.beh.onWall(race, e);
      }
    } else if (Math.abs(pr.lat) > pr.wall + 6) despawn(race, e, 'out');
  }

  function updateEntities(race) {
    var ents = race.entities, n = ents.length, karts = race.karts;
    for (var i = 0; i < n; i++) {
      var e = ents[i];
      if (!e.alive) continue;
      e.age += DT;
      if (e.beh.update) e.beh.update(race, e, DT); else moveEntity(race, e, DT);
      if (!e.alive) continue;
      if (e.beh.onKart && e.radius > 0 && e.active !== false) {
        for (var j = 0; j < karts.length; j++) {
          var k = karts[j];
          if (k.rescue) continue;
          if (k.idx === e.owner && e.age < e.ownerGrace) continue;
          var rr = e.radius + k.R;
          if (SR.dist2(e.x, e.z, k.x, k.z) > rr * rr) continue;
          if (Math.abs(e.y - (k.y + 0.6)) > e.height) continue;
          if (e.beh.onKart(race, e, k) === true) { despawn(race, e, 'hit'); break; }
          if (!e.alive) break;
        }
      }
      if (!e.alive) continue;
      e.ttl -= DT;
      if (e.ttl <= 0) {
        if (e.beh.onExpire) e.beh.onExpire(race, e);
        despawn(race, e, 'expired');
      }
    }
    var w = 0;
    for (i = 0; i < ents.length; i++) if (ents[i].alive) ents[w++] = ents[i];
    ents.length = w;
  }

  function entitiesNear(race, x, z, r, filter) {
    var out = [], r2 = r * r;
    for (var i = 0; i < race.entities.length; i++) {
      var e = race.entities[i];
      if (e.alive && SR.dist2(x, z, e.x, e.z) <= r2 && (!filter || filter(e))) out.push(e);
    }
    return out;
  }
  function kartsNear(race, x, z, r, except) {
    var out = [], r2 = r * r;
    for (var i = 0; i < race.karts.length; i++) {
      var k = race.karts[i];
      if (k !== except && !k.rescue && SR.dist2(x, z, k.x, k.z) <= r2) out.push(k);
    }
    return out;
  }

  /* ------------------------------------------------------------ kart physics */
  function readInput(race, k, inputs) {
    var inp;
    if (k.human && !k.autopilot && !race.demo) inp = (inputs && inputs[k.player]) || EMPTY;
    else inp = (SR.ai && SR.ai.think) ? (SR.ai.think(race, k) || EMPTY) : EMPTY;
    return {
      steer: SR.clamp(+inp.steer || 0, -1, 1),
      gas: inp.gas === true ? 1 : SR.clamp(+inp.gas || 0, 0, 1),
      brake: !!inp.brake, drift: !!inp.drift, use: !!inp.use, horn: !!inp.horn
    };
  }

  function endDrift(race, k, release) {
    var d = k.drift;
    if (!d.active) return;
    if (release && d.stage > 0) {
      var dur = d.stage === 2 ? 1.0 : 0.5, pw = d.stage === 2 ? 1.28 : 1.2;
      giveBoost(race, k, dur, { power: pw, source: 'drift' });
      k.tally.drifts++;
    }
    emit(race, 'drift', { kart: k, phase: release ? 'release' : 'cancel', stage: d.stage });
    d.active = false; d.dir = 0; d.t = 0; d.stage = 0;
  }

  var surf = {};
  function kartPhysics(race, k, inp) {
    var tr = race.track;
    var spinning = k.fx.spin > 0, flying = k.fx.launch > 0;
    var steerIn = inp.steer, gas = inp.gas, brake = inp.brake;
    if (spinning || flying) { steerIn = 0; gas = 0; brake = false; }
    if (k.fx.wobble > 0) steerIn = SR.clamp(steerIn * 0.8 + Math.sin(race.t * 9 + k.idx * 1.7) * 0.45, -1, 1);
    if (k.fx.dizzy > 0 && !spinning) steerIn *= 0.75;

    /* surface from last projection */
    tr.surface(k.proj, surf);
    var zone = surf.zone;
    var boosting = k.fx.boost > 0;
    if (zone && zone.ignoreWhenBoosting && boosting) zone = null;
    var onRoad = surf.kind === 'road' || (zone && zone.road);
    var prevZone = k.zone;
    k.surface = onRoad ? 'road' : surf.kind; k.zone = zone;

    /* steering smoothing */
    var rate = Math.abs(steerIn) > Math.abs(k.steer) && SR.sign(steerIn) === SR.sign(k.steer) ? 7 : 11;
    k.steer = SR.approach(k.steer, steerIn, rate * DT);

    var h = k.heading, fx = Math.sin(h), fz = Math.cos(h), rx = -fz, rz = fx;
    var vf = k.vx * fx + k.vz * fz, vl = k.vx * rx + k.vz * rz;

    if (k.grounded) {
      /* zone triggers */
      if (zone) {
        if (zone.rescue) { rescue(race, k, 'zone'); return; }
        if (zone.boost) {
          if (zone !== prevZone) giveBoost(race, k, zone.boost, { power: zone.boostPower || 1.3, source: 'strip' });
          else { k.fx.boost = Math.max(k.fx.boost, zone.boost); }
          boosting = true;
        }
        if (zone.launch && zone !== prevZone && vf > 4) {
          var vy = zone.launch * SR.clamp(vf / 22, 0.55, 1.25);
          hop(race, k, vy, 'ramp');
          emit(race, 'ramp', { kart: k, vy: vy });
        }
      }
      /* drift state */
      var d = k.drift;
      if (!d.active && inp.drift && Math.abs(inp.steer) > 0.35 && vf > 9 && !spinning && !flying && k.grounded) {
        d.active = true; d.dir = SR.sign(inp.steer); d.t = 0; d.stage = 0;
        hop(race, k, 3.2, 'drift'); emit(race, 'hop', { kart: k });
        emit(race, 'drift', { kart: k, phase: 'start', stage: 0 });
      } else if (d.active) {
        if (!inp.drift) endDrift(race, k, true);
        /* a bump mid-slide pushes velocity sideways: only a real stop (or a hit) ends the drift */
        else if (spinning || vf < 3 || vf * vf + vl * vl < 36) endDrift(race, k, false);
      }
    }
    var d2 = k.drift;
    var grounded = k.grounded;

    /* target speed */
    var mul = k.speedMul * (k.human && !race.demo ? 1 : k.aiSpeedMul);
    if (!onRoad && !(boosting && k.boostIgnoreGrass)) mul *= 0.55;
    if (zone && zone.speedMul) mul *= zone.speedMul;
    if (k.fx.squash > 0) mul *= 0.5;
    if (k.fx.wobble > 0) mul *= 0.8;
    if (k.fx.dizzy > 0) mul *= 0.9;
    if (d2.active) mul *= 0.97;
    var top = k.top * mul;
    if (boosting) top = Math.max(top, k.top * k.boostPower * (onRoad || k.boostIgnoreGrass ? 1 : 0.7));

    /* grip: rotate velocity toward heading, keep most of the speed */
    var grip = k.grip;
    if (d2.active) grip = 2.4;
    if (spinning) grip = 1.2;
    if (!onRoad) grip *= 0.8;
    if (zone && zone.gripMul) grip *= zone.gripMul;
    if (grounded) {
      var mag = Math.sqrt(vf * vf + vl * vl);
      var vl2 = vl * Math.exp(-grip * DT);
      var scrub = Math.abs(vl - vl2) * (d2.active ? 0.05 : 0.12);
      mag = Math.max(0, mag - scrub);
      var vfm = Math.sqrt(Math.max(0, mag * mag - vl2 * vl2));
      vf = vf < 0 ? -vfm : vfm; vl = vl2;

      /* longitudinal */
      if (spinning) vf *= Math.exp(-2.2 * DT);
      else if (brake && vf > 0.5) vf = Math.max(0, vf - 24 * DT);
      else if (brake) vf = SR.approach(vf, -6, 10 * DT);
      else if (gas > 0 && vf < -0.5) vf = Math.min(0, vf + 24 * DT);
      else if (gas > 0 || boosting) {
        var tgt = boosting ? top : top * Math.max(gas, 0);
        if (vf < tgt) {
          var a = boosting ? Math.max((tgt - vf) * 5, 15) : Math.max((tgt - vf) * k.accelK, 2.5);
          vf = Math.min(tgt, vf + a * DT);
        } else vf -= (vf - tgt) * SR.damp(2.2, DT);
      } else {
        vf = SR.approach(vf, 0, (2.5 + 0.12 * Math.abs(vf)) * DT);
      }
      if (vf > top && !boosting) vf -= (vf - top) * SR.damp(2.2, DT);
    } else {
      vf *= Math.exp(-0.05 * DT);
    }

    /* yaw */
    var aspd = Math.abs(vf);
    var yawScale = Math.min(1, aspd / 5) * (1 - 0.16 * SR.clamp(aspd / k.top, 0, 1.3));
    var steerEff = k.steer;
    if (d2.active) {
      steerEff = d2.dir * SR.clamp(0.6 + 0.5 * k.steer * d2.dir, 0.12, 1.1) * 1.18;
      var chargeRate = onRoad ? 1 + 0.5 * Math.max(0, k.steer * d2.dir) : 0.3;
      d2.t += DT * chargeRate;
      var st = d2.t >= 1.8 ? 2 : d2.t >= 0.8 ? 1 : 0;
      if (st > d2.stage) { d2.stage = st; emit(race, 'drift', { kart: k, phase: 'stage', stage: st }); }
    }
    if (zone && zone.steerMul) steerEff *= zone.steerMul;
    var yaw = -steerEff * k.yawMax * yawScale * (vf < 0 ? -1 : 1);
    if (!grounded) yaw *= 0.35;
    if (spinning) yaw = 0;
    k.heading = SR.wrapAngle(k.heading + yaw * DT);

    /* recompose velocity in the old basis */
    k.vx = fx * vf + rx * vl; k.vz = fz * vf + rz * vl;
    k.vf = vf;

    /* vertical */
    if (!k.grounded || k.y > 0 || k.vy > 0) {
      var g = k.fx.launch > 0 ? LAUNCH_GRAVITY : k.airKind === 'ramp' ? RAMP_GRAVITY : GRAVITY;
      /* floaty tracks (def.gravity < 1): long jumps and pops, but drift hops and hits stay short */
      if (k.fx.launch <= 0 && k.airKind !== 'drift') g *= tr.def.gravity || 1;
      k.vy -= g * DT;
      k.y += k.vy * DT;
      k.airT += DT;
      k.grounded = false;
      if (k.y <= 0) {
        k.y = 0; k.vy = 0; k.grounded = true;
        var wasLaunch = k.fx.launch > 0;
        if (wasLaunch) {
          k.fx.launch = 0;
          k.fx.dizzy = Math.max(k.fx.dizzy, 1.2); k.fxDur.dizzy = k.fx.dizzy;
          emit(race, 'statusEnd', { kart: k, kind: 'launch' });
        }
        if (k.airT > 0.25 || wasLaunch) emit(race, 'land', { kart: k, airTime: k.airT, dizzy: wasLaunch });
        k.airT = 0; k.airKind = null;
      }
    }

    /* integrate */
    k.x += k.vx * DT; k.z += k.vz * DT;
    var pr = tr.project(k.x, k.z, k.si, k.proj);
    var c = tr.clampToWalls(k.x, k.z, pr, k.R * 0.5, wallTmp);
    if (c.hit) {
      k.x = c.x; k.z = c.z;
      pr.lat += (c.nx * pr.nx + c.nz * pr.nz) * c.hit;
      var vn = k.vx * c.nx + k.vz * c.nz;
      if (vn < 0) {
        k.vx -= 1.35 * vn * c.nx; k.vz -= 1.35 * vn * c.nz;
        k.vx *= 0.94; k.vz *= 0.94;
        if (-vn > 3 && k.wallCd <= 0) {
          k.wallCd = 0.4; k.tally.walls++;
          emit(race, 'wall', { kart: k, speed: -vn });
        }
      }
      /* kid-friendly barrier: contact gently swings the nose toward the
       * driving direction, so a head-on hit becomes a slide along the
       * barrier instead of a nose-in-the-wall stall (gate tuning). */
      if (k.grounded && !spinning && !k.drift.active) {
        var wantH = Math.atan2(pr.tx, pr.tz), dh = SR.angleDiff(k.heading, wantH);
        if (Math.abs(dh) > 0.12) {
          var turn = vn < -3 ? 0.35 : SR.damp(9, DT);
          k.heading = SR.wrapAngle(k.heading + dh * turn);
        }
      }
    }
    k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
    k.speed = Math.sqrt(k.vx * k.vx + k.vz * k.vz);
    if (k.speed > k.tally.topSpeed) k.tally.topSpeed = k.speed;
    k.vis.lean = -k.steer * SR.clamp(aspd / k.top, 0, 1) * 0.18;
  }

  /* ------------------------------------------------------------ rescue */
  function rescue(race, k, reason) {
    if (k.rescue) return;
    var tr = race.track;
    var pr = tr.project(k.x, k.z, k.si, k.proj);
    var lat = SR.clamp(pr.lat, -pr.hw * 0.4, pr.hw * 0.4);
    var dd = pr.d;
    /* step back out of a rescue zone if we are in one */
    for (var tries = 0; tries < 20; tries++) {
      var tp = tr.pointAt(dd, lat), tpr = tr.project(tp.x, tp.z, pr.i);
      var sf = tr.surface(tpr, {});
      if (!sf.zone || !sf.zone.rescue) break;
      dd -= 4;
    }
    var p = tr.pointAt(dd, lat);
    if (k.drift.active) endDrift(race, k, false);
    k.rescue = { t: 0, dur: 1.6, reason: reason || 'lost', x0: k.x, y0: k.y, z0: k.z, h0: k.heading,
      x1: p.x, z1: p.z, h1: p.heading };
    k.vx = k.vz = k.vy = 0; k.vf = 0;
    k.fx.spin = 0; k.fx.launch = 0; k.fx.squash = 0; k.fx.wobble = 0; k.fx.boost = 0;
    k.lostT = 0; k.wrongT = 0;
    k.tally.rescues++;
    emit(race, 'rescue', { kart: k, phase: 'start', reason: reason || 'lost' });
  }

  function updateRescue(race, k) {
    var r = k.rescue;
    r.t += DT;
    var u = SR.clamp(r.t / r.dur, 0, 1), e = SR.smoothstep(0, 1, u);
    k.x = SR.lerp(r.x0, r.x1, e); k.z = SR.lerp(r.z0, r.z1, e);
    k.y = SR.lerp(r.y0, 0, e) + Math.sin(Math.PI * u) * 4;
    k.heading = SR.wrapAngle(r.h0 + SR.angleDiff(r.h0, r.h1) * e);
    k.grounded = false;
    if (u >= 1) {
      k.y = 0; k.vy = 0; k.grounded = true; k.airT = 0; k.airKind = null;
      k.rescue = null; k.lostT = 0; k.wanderT = 0;
      k.fx.invuln = Math.max(k.fx.invuln, 1.5); k.fxDur.invuln = k.fx.invuln;
      var pr = race.track.project(k.x, k.z, -1, k.proj);
      k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
      emit(race, 'rescue', { kart: k, phase: 'end' });
    }
  }

  /* ------------------------------------------------------------ progress */
  function computeRaceDist(race, k) {
    var tr = race.track, L = tr.length;
    var cpD = k.cp * tr.gateLen;
    var delta = SR.mod(k.d - cpD + L / 2, L) - L / 2;
    return (k.lap - 1) * L + cpD + delta;
  }

  function updateProgress(race, k) {
    var tr = race.track;
    var seg = tr.gateOf(k.d);
    if (seg === (k.cp + 1) % tr.G) {
      k.cp = seg;
      if (seg === 0) crossLine(race, k);
    }
    k.raceDist = computeRaceDist(race, k);
    if (race.phase === 'countdown' || k.rescue) return;
    /* wrong way */
    var s = tr.samples[k.si];
    var dot = Math.sin(k.heading) * s.tx + Math.cos(k.heading) * s.tz;
    var moving = Math.abs(k.vf) > 1.5 || k.input.gas > 0;
    if (dot < -0.35 && moving) k.wrongT += DT;
    else if (dot > 0.1) k.wrongT = Math.max(0, k.wrongT - 2 * DT);
    if (!k.wrongWay && k.wrongT > 0.8) { k.wrongWay = true; emit(race, 'wrongWay', { kart: k, on: true }); }
    else if (k.wrongWay && k.wrongT < 0.2) { k.wrongWay = false; emit(race, 'wrongWay', { kart: k, on: false }); }
    /* lost / stuck */
    var offRoad = Math.abs(k.lat) > k.proj.hw + 0.5 && k.surface !== 'road';
    var busy = k.fx.spin > 0 || k.fx.launch > 0 || !k.grounded;
    var lost = false;
    if (!busy) {
      if (offRoad && (Math.abs(k.vf) < 3 || dot < -0.2)) lost = true;
      else if (Math.abs(k.vf) < 1 && k.input.gas > 0) lost = true;
    }
    if (lost) k.lostT += DT;
    else if (k.wrongWay && !busy) k.lostT += DT * 0.5;
    else k.lostT = Math.max(0, k.lostT - 2 * DT);
    if (k.lostT >= 3) { rescue(race, k, 'lost'); return; }
    /* chill: a kid going the wrong way or circling / heading off across the grass (not along
     * the track) is helped back after ~4 s, without waiting for the slower 'stuck' rule above */
    var wr = race.cls && race.cls.wanderRescue;
    if (wr && k.human && !k.finished) {
      /* speed along the track, smoothed over ~1.5 s, so driving in circles on the grass counts */
      k.alongAvg = (k.alongAvg || 0) + (k.vf * dot - (k.alongAvg || 0)) * Math.min(1, DT / 1.5);
      var wander = !busy && ((dot < -0.35 && moving) || (offRoad && k.alongAvg < 5));
      if (wander) k.wanderT += DT;
      else if (!busy) k.wanderT = Math.max(0, k.wanderT - 0.5 * DT);
      if (k.wanderT >= wr) rescue(race, k, 'lost');
    }
  }

  function crossLine(race, k) {
    var prevLap = k.lap;
    k.lap++;
    if (prevLap === 0) { k.lapStartT = race.goT != null ? race.goT : race.t; return; }
    var lapTime = race.t - k.lapStartT;
    k.lapTimes.push(lapTime);
    k.lapStartT = race.t;
    if (k.lap > race.laps && !k.finished) {
      k.finished = true;
      k.finishTime = race.t - race.goT;
      k.finishRank = ++race.finishCount;
      k.autopilot = true;
      k.item = null; k.roulette = null;
      emit(race, 'finish', { kart: k, rank: k.finishRank, time: k.finishTime });
      return;
    }
    if (k.lap <= race.laps) {
      emit(race, 'lap', { kart: k, lap: k.lap, lapTime: lapTime });
      if (k.lap === race.laps && race.laps > 1) emit(race, 'finalLap', { kart: k });
    }
  }

  var rankBuf = [];
  function updateRanks(race, silent) {
    var ks = race.karts, i;
    rankBuf.length = 0;
    for (i = 0; i < ks.length; i++) rankBuf.push(ks[i]);
    rankBuf.sort(function (a, b) {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished) return a.finishRank - b.finishRank;
      if (b.raceDist !== a.raceDist) return b.raceDist - a.raceDist;
      return a.idx - b.idx;
    });
    for (i = 0; i < rankBuf.length; i++) {
      var k = rankBuf[i], r = i + 1;
      if (k.rank !== r) {
        var from = k.rank; k.rank = r;
        if (!silent && race.phase !== 'countdown') emit(race, 'rank', { kart: k, from: from, to: r });
      }
    }
  }

  /* ------------------------------------------------------------ collisions */
  function kartCollisions(race) {
    var ks = race.karts, n = ks.length, D = KART_R * 2;
    for (var i = 0; i < n; i++) {
      var a = ks[i];
      if (a.rescue) continue;
      for (var j = i + 1; j < n; j++) {
        var b = ks[j];
        if (b.rescue) continue;
        if (Math.abs(a.y - b.y) > 1.4) continue;
        var dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 >= D * D) continue;
        var d = Math.sqrt(d2);
        var nx, nz;
        if (d < 1e-4) { nx = Math.cos(a.heading); nz = -Math.sin(a.heading); d = 0; }
        else { nx = dx / d; nz = dz / d; }
        var ma = a.mass, mb = b.mass, sum = ma + mb, over = D - d;
        a.x -= nx * over * (mb / sum); a.z -= nz * over * (mb / sum);
        b.x += nx * over * (ma / sum); b.z += nz * over * (ma / sum);
        var vrel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
        if (vrel < 0) {
          var jimp = -(1 + 0.5) * vrel / (1 / ma + 1 / mb);
          jimp = Math.max(jimp, 2.2 * Math.min(ma, mb));   /* always a little comic shove */
          a.vx -= jimp / ma * nx; a.vz -= jimp / ma * nz;
          b.vx += jimp / mb * nx; b.vz += jimp / mb * nz;
          if (-vrel > 1 && (a.bonkCd <= 0 || b.bonkCd <= 0)) {
            a.bonkCd = b.bonkCd = 0.35; a.tally.bonks++; b.tally.bonks++;
            emit(race, 'bonk', { a: a, b: b, speed: -vrel });
          }
        }
        if (a.fx.boost > 0 && a.boostRam && b.fx.boost <= 0) ram(race, a, b);
        else if (b.fx.boost > 0 && b.boostRam && a.fx.boost <= 0) ram(race, b, a);
      }
    }
  }

  function ram(race, rammer, victim) {
    if (rammer.boostOnRam) { rammer.boostOnRam(race, rammer, victim); return; }
    var r = applyHit(race, victim, { kind: 'spin', source: rammer, item: rammer.boostSource, duration: 0.9 });
    if (r === 'hit') {
      var dx = victim.x - rammer.x, dz = victim.z - rammer.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
      shove(race, victim, dx / l * 9, dz / l * 9);
    }
  }

  /* ------------------------------------------------------------ boxes */
  function updateBoxes(race) {
    var bs = race.boxes, ks = race.karts, rr = (KART_R + BOX_R) * (KART_R + BOX_R);
    for (var i = 0; i < bs.length; i++) {
      var b = bs[i];
      b.spin += DT * 2;
      if (!b.active) {
        b.timer -= DT;
        if (b.timer <= 0) { b.active = true; emit(race, 'boxRespawn', { box: b }); }
        continue;
      }
      if (race.phase === 'countdown') continue;
      for (var j = 0; j < ks.length; j++) {
        var k = ks[j];
        if (k.rescue || k.y > 2.5 || k.finished) continue;
        if (SR.dist2(b.x, b.z, k.x, k.z) > rr) continue;
        b.active = false; b.timer = BOX_RESPAWN;
        var got = !k.item && !k.roulette;
        if (got) {
          var id = rollItem(race, k);
          if (id) k.roulette = { t: ROULETTE, dur: ROULETTE, item: id };
          else got = false;
        }
        emit(race, 'pickup', { kart: k, box: b, got: got });
        break;
      }
    }
  }

  function updateRoulette(race, k) {
    if (!k.roulette) return;
    k.roulette.t -= DT;
    if (k.roulette.t <= 0) {
      var id = k.roulette.item;
      k.roulette = null;
      giveItem(race, k, id);
      emit(race, 'roulette', { kart: k, item: id });
    }
  }

  /* ------------------------------------------------------------ step */
  function step(race, inputs) {
    race.events.length = 0;
    if (race.frame === 0) emit(race, 'raceStart', {});
    race.frame++;
    race.t += DT;
    var tr = race.track, ks = race.karts, i, k, inp;
    for (i = 0; i < ks.length; i++) { k = ks[i]; k.px = k.x; k.py = k.y; k.pz = k.z; k.ph = k.heading; }
    for (i = 0; i < race.entities.length; i++) {
      var en = race.entities[i]; en.px = en.x; en.py = en.y; en.pz = en.z; en.ph = en.heading;
    }
    runHooks('preStep', race);

    if (race.phase === 'countdown') {
      var cd = race.countdown;
      if (race.cdStage === 0 && race.t >= cd - 2.4) { race.cdStage = 1; emit(race, 'countdown', { n: 2, word: 'Ready' }); }
      if (race.cdStage === 1 && race.t >= cd - 1.2) { race.cdStage = 2; emit(race, 'countdown', { n: 1, word: 'Set' }); }
      for (i = 0; i < ks.length; i++) {
        k = ks[i];
        inp = readInput(race, k, inputs);
        k.prevInput = k.input; k.input = inp;
        if (inp.gas > 0.5) k.gasHeldT += DT; else k.gasHeldT = 0;
        if (inp.horn && !k.prevInput.horn) emit(race, 'horn', { kart: k });
      }
      if (race.t >= cd - 1e-9) startRace(race);
    } else {
      race.raceTime = race.t - race.goT;
      for (i = 0; i < ks.length; i++) {
        k = ks[i];
        inp = readInput(race, k, inputs);
        k.prevInput = k.input; k.input = inp;
        tickStatus(race, k);
        if (k.rescue) { updateRescue(race, k); continue; }
        if (inp.horn && !k.prevInput.horn) emit(race, 'horn', { kart: k });
        updateRoulette(race, k);
        if (inp.use && !k.prevInput.use && !k.finished) useItem(race, k);
        kartPhysics(race, k, inp);
        runHooks('kart', race, k, inp);
      }
      kartCollisions(race);
      updateEntities(race);
      updateBoxes(race);
      for (i = 0; i < ks.length; i++) {
        k = ks[i];
        if (k.rescue) continue;
        /* re-project after bonk pushes */
        var pr = tr.project(k.x, k.z, k.si, k.proj);
        var c = tr.clampToWalls(k.x, k.z, pr, k.R * 0.5, wallTmp);
        if (c.hit) { k.x = c.x; k.z = c.z; pr = tr.project(k.x, k.z, k.si, k.proj); }
        k.si = pr.i; k.d = pr.d; k.lat = pr.lat;
        updateProgress(race, k);
      }
      updateRanks(race, false);
      if (race.phase === 'racing') checkEnd(race);
    }
    if (tr.def && typeof tr.def.update === 'function') tr.def.update(race, DT);
    runHooks('postStep', race);
  }

  function checkEnd(race) {
    var pool = race.humans.length ? race.humans : race.karts;
    for (var i = 0; i < pool.length; i++) if (!pool[i].finished) return;
    race.phase = 'done';
    race.results = results(race);
    emit(race, 'raceEnd', { results: race.results });
  }

  function results(race) {
    var L = race.track.length, total = race.laps * L;
    var list = race.karts.slice().sort(function (a, b) { return a.rank - b.rank; });
    var lastFinish = 0;
    return list.map(function (k, i) {
      var time = k.finishTime;
      if (k.finished) lastFinish = Math.max(lastFinish, time);
      else {
        var rt = Math.max(race.raceTime, 1);
        var avg = Math.max(5, k.raceDist / rt);
        time = Math.max(lastFinish + 0.5, rt + Math.max(0, total - k.raceDist) / avg);
        lastFinish = time;
      }
      return { idx: k.idx, kart: k, racerId: k.racerId, name: k.name, human: k.human, player: k.player,
        rank: i + 1, finished: k.finished, time: time, points: SR.CUP_POINTS[i] || 0 };
    });
  }

  function run(race, seconds, inputsFn) {
    var n = Math.round(seconds / DT);
    for (var i = 0; i < n; i++) step(race, inputsFn ? inputsFn(race) : null);
    return race;
  }

  function byRank(race, r) {
    for (var i = 0; i < race.karts.length; i++) if (race.karts[i].rank === r) return race.karts[i];
    return null;
  }

  SR.sim = {
    createRace: createRace, step: step, run: run,
    applyHit: applyHit, hitKinds: hitKinds,
    giveBoost: giveBoost, giveShield: giveShield, giveItem: giveItem, useItem: useItem,
    hop: hop, shove: shove, rescue: rescue, rollItem: rollItem,
    spawnEntity: spawnEntity, despawn: despawn, moveEntity: moveEntity,
    entitiesNear: entitiesNear, kartsNear: kartsNear,
    leader: function (race) { return byRank(race, 1); },
    kartAtRank: byRank,
    kartAhead: function (race, k) { return k.rank > 1 ? byRank(race, k.rank - 1) : null; },
    kartBehind: function (race, k) { return byRank(race, k.rank + 1); },
    emit: emit, results: results, pickRivals: pickRivals,
    addHook: function (name, fn) { (hooks[name] || (hooks[name] = [])).push(fn); return fn; },
    removeHook: function (name, fn) { var h = hooks[name]; if (h && h.indexOf(fn) >= 0) h.splice(h.indexOf(fn), 1); },
    hooks: hooks,
    KART_R: KART_R, GRAVITY: GRAVITY, INVULN: INVULN, FX_KEYS: FX_KEYS
  };
})();
