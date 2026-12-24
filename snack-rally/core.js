/* =====================================================================
 * SNACK RALLY - core.js : namespace, math, RNG, event bus, registries.
 * THIS COMMENT IS THE CONTRACT every lane reads. Keep it accurate.
 * (dev/tests/gate.test.js checks the SIM EVENTS list below against sim.js.)
 * =====================================================================
 *
 * FILES / LOAD ORDER (classic scripts, no modules; each file is an IIFE
 * starting with  var SR = globalThis.SR = globalThis.SR || {};  the only
 * global is SR)
 *   DOM-free (also loaded by Node tests, in this order):
 *     core.js racers.js track.js sim.js tracks.js items.js ai.js
 *   Browser only: gl.js models.js fx.js render.js audio.js input.js ui.js
 *     modes.js scenery.js game.js
 *   Tests:  node snack-rally/dev/test.js [filter]   (SR_STRESS=200 for the
 *     full gate sweep).  Screenshots: snack-rally/dev/shot.sh (see its head).
 *   Other headers: track.js (track defs, features, zones), sim.js (race,
 *     kart, entity, gadget shapes), gl.js (engine), render.js (renderer,
 *     track LOOK), models.js, fx.js, scenery.js, input.js, ui.js, audio.js,
 *     modes.js, game.js (state machine, URL hooks).
 *
 * CONVENTIONS
 *   metres, seconds, radians. Right-handed, Y up, ground = XZ plane, y=0.
 *   heading h: forward = (sin h, 0, cos h). h=0 faces +Z.
 *   Kart RIGHT vector = (-cos h, 0, sin h). Steering input +1 = steer RIGHT,
 *   which DECREASES heading. (SR.fwdX/fwdZ/rightX/rightZ below.) The chase
 *   camera shows the kart's right on the right of the screen (selftest).
 *   Track normal n at a sample = the right of the driving direction, so a
 *   positive lateral offset `lat` is on the driver's right.
 *   Track curvature `curv` is signed like steering: + bends right.
 *   Colours [r,g,b] 0..1. Sim step is exactly SR.DT = 1/60 s.
 *   The sim is deterministic: ALL randomness inside a race comes from
 *   race.rng (an SR.RNG). Never call Math.random, Date or the DOM in
 *   sim/items/ai/entity/track code (render, ui, audio may).
 *
 * REGISTRIES (SR.makeRegistry): .register(id, def) -> def (def.id = id,
 *   re-registering replaces), .get(id) -> def|undefined, .has(id),
 *   .list() -> defs in registration order, .ids() -> ids, .remove(id).
 *   SR.racers    racer defs        (racers.js)       see shape below
 *   SR.classes   speed classes     (sim.js)          chill | zippy | turbo
 *   SR.tracks    track defs        (tracks.js)       see track.js header
 *   SR.zones     surface zone kinds(track.js)        mud water shallow slick
 *                                                    deep pave grass boost ramp
 *   SR.items     gadget defs       (items.js)        see sim.js header
 *   SR.entities  entity behaviours by type (items.js, tracks.js)
 *   SR.models    mesh builders by model id (models.js, scenery.js; render)
 *   SR.fx        particle kinds by id  (fx.js; render reads)
 *   Fixed id lists: SR.RACER_IDS CLASS_IDS ITEM_IDS TRACK_IDS AI_HINTS
 *   CUP_POINTS GRID_KARTS (bottom of this file). Racer ids (10) are capy
 *   sparkle coincat momo dash boss doodle squeak biscuit waddles (coincat
 *   has no dash). A race has GRID_KARTS = 8 karts: the humans' picks plus
 *   rivals drawn from the rest of the roster with the race's seeded RNG
 *   (SR.sim.pickRivals in sim.js); a Snack Cup keeps its 8 for every race.
 *
 * RACER DEF  { id, name, stats:{speed,accel,handling,weight} (1..5),
 *              colors:{main,second,accent,kart} ([r,g,b]), palette:[...4],
 *              desc, voice:{pitch, wobble} (hint for audio), art (DOM path
 *              or null; older sprite sheets, not portraits) }
 *              sparkle also has mane:[6 rgb]; coincat has eyes:[rgb];
 *              biscuit has hat:[rgb] (straw).
 *
 * EVENT BUS  SR.events.on(type, fn) -> unsubscribe fn; .off(type, fn);
 *   .once(type, fn); .emit(type, payload); .clear(); .count(type);
 *   type '*' receives every event as fn(payload, type).
 *   The bus is GLOBAL and outlives races: subscribe once at load (or keep
 *   the unsubscribe fn), and check ev.race === SR.game.race.
 *   WARPING: SR.game.warp() runs many seconds of sim in one go with
 *   SR.game.warping = true. PRESENTATION listeners (render, fx, audio,
 *   speech bubbles, HUD flashes) ignore events while warping. GAME-LOGIC
 *   listeners (cup points, unlocks, saves) must NOT ignore them.
 *   The sim emits every event as payload {type, t, race, ...fields} on the
 *   bus AND appends it to race.events (cleared at the start of each step;
 *   if race.config.log, also appended to race.log forever).
 *   `kart`, `a`, `b`, `source` fields are kart objects (source may be null);
 *   `entity` fields are entity objects; `item` is a gadget id (or a free
 *   tag such as a hazard name) or null.
 *   SIM EVENTS (sim.js emits exactly these; one per line):
 *     raceStart {}                     first step of a race
 *     countdown {n, word}              n = 2 'Ready' (t 0.6 s), 1 'Set' (1.8 s)
 *     go {}                            GO at t = countdown (3 s)
 *     zoomyStart {kart, power}         power 2 = good timing, 1 = early
 *     lap {kart, lap, lapTime}         lap = the lap now being driven (>= 2)
 *     finalLap {kart}                  entering the last lap (laps > 1)
 *     finish {kart, rank, time}        crossing the line after the last lap
 *     raceEnd {results}                every human finished (results below)
 *     rank {kart, from, to}            position changes while racing
 *     pickup {kart, box, got}          got=false: already holding a gadget
 *     boxRespawn {box}                 4 s after a pickup
 *     roulette {kart, item}            the 1.3 s roulette landed: item in hand
 *     itemUse {kart, item, usesLeft}   after the gadget's use() ran
 *     hit {kart, kind, source, item, entity}   kind spin|launch|squash|wobble
 *     hitImmune {kart, kind, item}     blinking invulnerability ate a hit
 *     shieldUp {kart}
 *     shieldBlock {kart, kind, source, item}
 *     shieldPop {kart, reason}         reason 'block' | 'timeout'
 *     statusEnd {kart, kind}           spin|squash|wobble|dizzy|boost|invuln|
 *                                      launch (squash end = the 'boing'
 *                                      pop-back; launch end = landing)
 *     land {kart, airTime, dizzy}      after > 0.25 s in the air, or a launch
 *     ramp {kart, vy}                  a ramp zone threw the kart up
 *     hop {kart}                       the little drift-start hop
 *     bonk {a, b, speed}               kart-to-kart contact
 *     wall {kart, speed}               barrier hit faster than 3 m/s
 *     boost {kart, source, duration}   source zoomy|strip|drift|soda|...
 *     drift {kart, phase, stage}       phase start|stage|release|cancel
 *     rescue {kart, phase, reason}     phase start|end; reason 'lost'|'zone'
 *     wrongWay {kart, on}
 *     horn {kart}                      the horn button (edge-triggered)
 *     hazard {kart, entity, kind}      a hit with opts.hazard, or a track gag
 *                                      calling SR.sim.emit(race,'hazard',..)
 *     entitySpawn {entity}
 *     entityDespawn {entity, reason}   hit|expired|out|popped|lost|... (any
 *                                      string a lane passes to despawn)
 *   END SIM EVENTS
 *   Lanes may emit their own sim events via SR.sim.emit(race, type, fields)
 *   (same payload shape, appended to race.events). Prefix custom types with
 *   the lane name if they are not in the list above (e.g. 'itemsBeesArrive').
 *   OTHER BUS EVENTS (not from the sim):
 *     state {state, prev, paused, game}     game.js: boot|menu|countdown|
 *                                           race|results, also on pause
 *     raceSetup {race, game} / raceTeardown {race, game}   game.js
 *     pause {paused, game}                  game.js
 *     menu {action, code, player}           input.js: up down left right ok
 *                                           back pause mute
 *     say {kart, text, race, t}             render.js: a speech bubble
 *                                           popped (audio: babble a voice)
 *
 * GATE ADDITIONS (after the skeleton review; all covered by gate.test.js)
 *   - entity.active (default true): false = no kart contact this step
 *     (timed geysers). entity.hidden (opts.hidden or behaviour.hidden):
 *     render skips it (pure logic entities, e.g. a shockwave trigger).
 *   - gadget def.target(race, kart) -> kart|null (optional): whom the gadget
 *     would hit; the AI uses it to honour the per-class human cooldown.
 *   - zone kind 'grass' (speedMul .55, gripMul .8) for grass patches inside
 *     a widened road; with 'shallow' it builds a side shortcut (see the
 *     gate test 'shallow-water shortcut').
 *   - kid-friendly barrier: wall contact swings the kart's nose toward the
 *     driving direction, so head-on hits turn into slides (sim.js).
 *   - SR.game.warp() moves a finished race straight to 'results'.
 *   - test helper T.kid(race, kart, seed) = a 7-year-old's inputs.
 *
 * RACE / KART / ENTITY / BOX object shapes: see the header of sim.js.
 * TRACK object and feature declarations: see the header of track.js.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};

  SR.VERSION = '0.1.0';
  SR.DT = 1 / 60;
  SR.TAU = Math.PI * 2;

  /* ---------------- math helpers ---------------- */
  SR.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  SR.lerp = function (a, b, t) { return a + (b - a) * t; };
  SR.sign = function (v) { return v > 0 ? 1 : v < 0 ? -1 : 0; };
  SR.smoothstep = function (a, b, v) {
    var t = SR.clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t);
  };
  /* move v toward target by at most step */
  SR.approach = function (v, target, step) {
    return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
  };
  /* exponential damping factor for rate k over dt (frame-rate safe) */
  SR.damp = function (k, dt) { return 1 - Math.exp(-k * dt); };
  /* wrap angle to (-PI, PI] */
  SR.wrapAngle = function (a) {
    a = (a + Math.PI) % SR.TAU;
    if (a <= 0) a += SR.TAU;
    return a - Math.PI;
  };
  SR.angleDiff = function (from, to) { return SR.wrapAngle(to - from); };
  /* positive modulo */
  SR.mod = function (a, n) { a %= n; return a < 0 ? a + n : a; };
  SR.dist2 = function (ax, az, bx, bz) { var dx = bx - ax, dz = bz - az; return dx * dx + dz * dz; };
  SR.dist = function (ax, az, bx, bz) { return Math.sqrt(SR.dist2(ax, az, bx, bz)); };
  SR.len2d = function (x, z) { return Math.sqrt(x * x + z * z); };
  SR.fwdX = function (h) { return Math.sin(h); };
  SR.fwdZ = function (h) { return Math.cos(h); };
  SR.rightX = function (h) { return -Math.cos(h); };
  SR.rightZ = function (h) { return Math.sin(h); };
  SR.headingOf = function (dx, dz) { return Math.atan2(dx, dz); };
  SR.v3 = function (x, y, z) { return [x || 0, y || 0, z || 0]; };
  SR.hashString = function (s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  };

  /* ---------------- seeded RNG (mulberry32) ----------------
   * var r = new SR.RNG(seed); r.next() in [0,1); r.range(a,b); r.int(a,b)
   * (inclusive); r.chance(p); r.pick(arr); r.shuffle(arr) (in place);
   * r.weighted(weights) -> index; r.weightedPick(items, weightFn) -> item;
   * r.fork(salt) -> independent RNG; r.state / r.setState(s). */
  function RNG(seed) {
    if (typeof seed === 'string') seed = SR.hashString(seed);
    this.s = (seed >>> 0) || 0x9e3779b9;
  }
  RNG.prototype.next = function () {
    var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  RNG.prototype.range = function (a, b) { return a + (b - a) * this.next(); };
  RNG.prototype.int = function (a, b) { return a + Math.floor(this.next() * (b - a + 1)); };
  RNG.prototype.chance = function (p) { return this.next() < p; };
  RNG.prototype.pick = function (arr) { return arr[Math.floor(this.next() * arr.length)]; };
  RNG.prototype.shuffle = function (arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(this.next() * (i + 1)); var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  };
  RNG.prototype.weighted = function (weights) {
    var total = 0, i;
    for (i = 0; i < weights.length; i++) total += Math.max(0, weights[i] || 0);
    if (total <= 0) return -1;
    var r = this.next() * total;
    for (i = 0; i < weights.length; i++) {
      r -= Math.max(0, weights[i] || 0);
      if (r < 0) return i;
    }
    return weights.length - 1;
  };
  RNG.prototype.weightedPick = function (items, weightFn) {
    var w = items.map(weightFn); var i = this.weighted(w); return i < 0 ? undefined : items[i];
  };
  RNG.prototype.fork = function (salt) {
    return new RNG((Math.imul(this.s ^ SR.hashString(String(salt)), 2654435761) >>> 0) || 1);
  };
  Object.defineProperty(RNG.prototype, 'state', { get: function () { return this.s; } });
  RNG.prototype.setState = function (s) { this.s = s >>> 0; };
  SR.RNG = RNG;

  /* ---------------- event bus ---------------- */
  var listeners = {};
  SR.events = {
    on: function (type, fn) {
      (listeners[type] || (listeners[type] = [])).push(fn);
      return function () { SR.events.off(type, fn); };
    },
    off: function (type, fn) {
      var l = listeners[type]; if (!l) return;
      var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
    },
    once: function (type, fn) {
      var off = SR.events.on(type, function (p) { off(); fn(p); });
      return off;
    },
    emit: function (type, payload) {
      var l = listeners[type], i;
      if (l && l.length) { l = l.slice(); for (i = 0; i < l.length; i++) l[i](payload, type); }
      var a = listeners['*'];
      if (a && a.length) { a = a.slice(); for (i = 0; i < a.length; i++) a[i](payload, type); }
    },
    clear: function (type) { if (type) delete listeners[type]; else listeners = {}; },
    count: function (type) { return (listeners[type] || []).length; }
  };

  /* ---------------- registries ---------------- */
  SR.makeRegistry = function (name) {
    var map = Object.create(null), order = [];
    return {
      name: name,
      register: function (id, def) {
        def = def || {};
        def.id = id;
        if (!(id in map)) order.push(id);
        map[id] = def;
        return def;
      },
      get: function (id) { return map[id]; },
      has: function (id) { return id in map; },
      list: function () { return order.map(function (id) { return map[id]; }); },
      ids: function () { return order.slice(); },
      remove: function (id) {
        if (!(id in map)) return;
        delete map[id]; order.splice(order.indexOf(id), 1);
      }
    };
  };
  ['racers', 'classes', 'tracks', 'zones', 'items', 'entities', 'models', 'fx'].forEach(function (n) {
    if (!SR[n] || typeof SR[n].register !== 'function') SR[n] = SR.makeRegistry(n);
  });

  /* fixed id lists from the design bible (for validation and menus) */
  SR.RACER_IDS = ['capy', 'sparkle', 'coincat', 'momo', 'dash', 'boss', 'doodle', 'squeak', 'biscuit', 'waddles'];
  SR.GRID_KARTS = 8;          /* karts in a race; the roster is bigger, so rivals are picked per race */
  SR.CLASS_IDS = ['chill', 'zippy', 'turbo'];
  SR.ITEM_IDS = ['berry', 'melon', 'puddle', 'whoopee', 'soda', 'bubble', 'bees', 'honker'];
  SR.TRACK_IDS = ['grove', 'lagoon', 'canyon', 'tank', 'jungle', 'moon'];
  /* the cups: three races each (one row of the track menu); the first is the default */
  SR.CUPS = [
    { id: 'snack', name: 'Snack Cup', tracks: ['grove', 'lagoon', 'canyon'] },
    { id: 'wild', name: 'Wild Cup', tracks: ['tank', 'jungle', 'moon'] }
  ];
  SR.AI_HINTS = ['shoot-ahead', 'lob-ahead', 'drop-behind', 'boost', 'defend', 'target-leader', 'burst-near'];
  SR.CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
})();
