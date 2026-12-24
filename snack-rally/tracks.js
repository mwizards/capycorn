/* =====================================================================
 * SNACK RALLY - tracks.js : the race tracks and their track gags.
 * OWNER: Tracks lane (also owns scenery.js). DOM-free and deterministic:
 * loaded by Node tests. Track definition format: see the track.js header;
 * look keys: see the render.js header.
 * =====================================================================
 * TRACKS (ids fixed by the bible)
 *   grove   Orange Grove Loop    easy
 *   lagoon  Hot Spring Lagoon    medium
 *   canyon  Cheetah Canyon       hard
 *   tank    Big Fish Tank        easy    (seen from above the lap is a fish)
 *   jungle  Rumble Rainforest    medium  (a fat snake: tail, body, head)
 *   moon    Cheese Moon          hard    (a crescent; half gravity)
 * Each layout is drawn "turtle style" (straights and arcs, see turtle()
 * below) and sampled into control points, so corner radii are exact and
 * the loop closes by construction. def.parts = {name: {d0, len}} gives the
 * lap distance of every named piece (scenery.js uses it); def.lengthHint is
 * the turtle length (the built track length differs by < 1 %).
 *
 * TRACK GAGS (sim entities, spawned from {type:'hazard'} features; they only
 * move while racing, never during the countdown)
 *   'orange'     a giant orange rolling slowly back and forth across a
 *                straight (lat ping-pongs between the barriers). Touching it
 *                squashes the kart flat (applyHit kind 'squash', item
 *                'orange', hazard:true -> 'hit' + 'hazard' events).
 *                Feature params: speed (m/s across, default 3.2), phase
 *                (0..1 start position), r (contact radius, 1.5).
 *                e.data.roll = rolling angle (render), e.data.vlat.
 *   'geyser'     a steam vent in the road. e.active is true while it blows
 *                (feature params period, on, phase in seconds); a kart
 *                driving over a blowing geyser is popped into the air
 *                (SR.sim.hop 11 m/s, harmless) and the 'hazard' event
 *                {kind:'geyser'} fires. e.data.warn is true in the 0.9 s
 *                before it blows (render: bubbling). Per-kart cooldown.
 *   'tumbleweed' a tumbleweed blown across the road by the wind (one way,
 *                wraps from beyond one barrier to beyond the other, hopping).
 *                Touching it spins the kart out briefly (kind 'spin', 0.8 s,
 *                item 'tumbleweed', hazard:true). e.scale shrinks to 0 past
 *                the rocks (it pops in and out of sight there).
 *   'puffer'     (tank) a pufferfish swimming across the road like the orange;
 *                it swells and shrinks (e.radius .95 .. 1.7, e.data.puff
 *                0..1). Touching it spins the kart (item 'puffer').
 *   'bubbler'    (tank) an aquarium air stone puffing bubbles: a geyser with its
 *                own look, pops karts 9 m/s, 'hazard' kind 'bubbles'.
 *   'monkey'     (jungle) swings across the road on a vine (a pendulum,
 *                e.data.th = rope angle). It is low only in the middle of
 *                the road; touching it spins the kart (item 'monkey').
 *   'shroom'     (jungle) a bouncy mushroom, always on: pops karts 8.5 m/s,
 *                harmless, 'hazard' kind 'boing', e.data.hitT = last bounce.
 *   'cheese'     (moon) a cheese wheel; exactly the orange, other model.
 *   'ufo'        (moon) hovers from side to side; while its beam is on
 *                (e.active) it lifts karts 8 m/s, 'hazard' kind 'ufo'.
 *   The grove spawns its oranges 8 s after GO (feature type 'gag', see
 *   spawnGags); lagoon and canyon use plain {type:'hazard'} features.
 *   Every gag: e.hazard = true, e.radius = contact radius, e.feature = the
 *   track feature. One hit per kart per 1.5 s (no hitImmune spam).
 *   Hit events carry the entity type as item (free tags, not gadgets).
 *
 * ZONE KINDS added here
 *   'boardwalk'  wooden boardwalk over the lagoon: counts as road, no speed
 *                change, effect 'boards' (audio may clack). Drawn by
 *                scenery.js, not by render's zone styles.
 *   'sand'       a soft sand patch inside a widened road (like 'grass':
 *                speedMul .55, gripMul .8), effect 'sand'. The lagoon's Bay
 *                uses it on the outside of the U-turn.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var RAD = Math.PI / 180;

  SR.zones.register('boardwalk', { road: true, effect: 'boards' });
  SR.zones.register('sand', { speedMul: 0.55, gripMul: 0.8, effect: 'sand' });

  /* ------------------------------------------------------------ turtle
   * segs: [{s: len} straight | {l: radius, a: degrees} left arc (heading
   * grows) | {r: radius, a: degrees} right arc; optional name, hw, sh
   * (number or [from, to] ramp), step (control point spacing, default 18 m
   * on straights), auto: 'a' | 'b' (straights whose length is solved so the
   * loop closes; the solved length is ADDED to s)]
   * Starts at (0, 0) heading 0 (+Z): that point is the start line. */
  function turtle(segs, o) {
    o = o || {};
    var hw0 = o.width || 8, sh0 = o.shoulder != null ? o.shoulder : 8;
    function walk(extra, emit) {
      var x = 0, z = 0, h = 0, d = 0, dirs = {};
      segs.forEach(function (sg) {
        var len, isArc = sg.s == null, R = sg.l || sg.r || 0, sgn = sg.l ? 1 : -1;
        var turn = isArc ? sg.a * RAD * sgn : 0;
        if (isArc) len = R * Math.abs(turn);
        else { len = sg.s + (sg.auto ? (extra[sg.auto] || 0) : 0); if (sg.auto) dirs[sg.auto] = [Math.sin(h), Math.cos(h)]; }
        var step = sg.step || (isArc ? Math.min(10, R * 0.45) : 18), n = Math.max(1, Math.round(len / step));
        if (emit) {
          sg.d0 = d; sg.len = len;
          for (var i = 0; i < n; i++) {
            var u = i / n, px, pz;
            if (!isArc) { px = x + Math.sin(h) * len * u; pz = z + Math.cos(h) * len * u; }
            else {
              /* centre of the arc sits on the turning side */
              var cx = x + Math.cos(h) * R * sgn, cz = z - Math.sin(h) * R * sgn, hh = h + turn * u;
              px = cx - Math.cos(hh) * R * sgn; pz = cz + Math.sin(hh) * R * sgn;
            }
            emit(px, pz, sg, u);
          }
        }
        if (!isArc) { x += Math.sin(h) * len; z += Math.cos(h) * len; }
        else {
          var cx2 = x + Math.cos(h) * R * sgn, cz2 = z - Math.sin(h) * R * sgn;
          h += turn; x = cx2 - Math.cos(h) * R * sgn; z = cz2 + Math.sin(h) * R * sgn;
        }
        d += len;
      });
      return { x: x, z: z, h: h, d: d, dirs: dirs };
    }
    var first = walk({}), extra = {};
    var A = first.dirs.a, B = first.dirs.b;
    if (A && B) {
      /* a*A + b*B = -end */
      var det = A[0] * B[1] - A[1] * B[0];
      extra.a = (-first.x * B[1] + first.z * B[0]) / det;
      extra.b = (-A[0] * first.z + A[1] * first.x) / det;
    }
    var pts = [], parts = {};
    function val(v, u, dflt) { return v == null ? dflt : Array.isArray(v) ? v[0] + (v[1] - v[0]) * u : v; }
    var end = walk(extra, function (x, z, sg, u) {
      pts.push([+x.toFixed(2), +z.toFixed(2), val(sg.hw, u, hw0), val(sg.sh, u, sh0)]);
    });
    segs.forEach(function (sg) { if (sg.name) parts[sg.name] = { d0: sg.d0, len: sg.len }; });
    return { points: pts, parts: parts, length: end.d, close: Math.hypot(end.x, end.z), extra: extra };
  }
  SR.tracks.turtle = turtle;

  /* ------------------------------------------------------------ gags */
  var tmpP = {};

  /* a hit with a per-kart cooldown so a kart touching a gag for several
   * steps gets exactly one hit (no hitImmune spam) */
  function gagHit(race, e, k, kind, extra) {
    var last = e.data.last[k.idx];
    if (last != null && race.t - last < 1.5) return;
    e.data.last[k.idx] = race.t;
    var o = { kind: kind, entity: e, item: e.type, hazard: true };
    if (extra) for (var key in extra) o[key] = extra[key];
    SR.sim.applyHit(race, k, o);
  }

  /* gags that wander from barrier to barrier: o = {radius, height, word, kind, extra (hit options), tick(race, e)} */
  function roller(id, o) {
    SR.entities.register(id, {
      model: id, radius: o.radius, height: o.height, hitWord: o.word,
      init: function (race, e, op) {
        var p = race.track.pointAt(op.d || 0, 0);
        e.radius = op.r || o.radius;
        e.data.span = Math.max(2, p.hw + p.sh - e.radius - 0.9);     /* roll between the barriers */
        e.data.speed = op.speed || 3.2;
        e.data.phase = op.phase || 0;
        e.data.last = {};
        e.data.roll = 0; e.data.vlat = 0;
        rollOrange(race, e, 0);
        if (o.tick) o.tick(race, e);
      },
      update: function (race, e, dt) { rollOrange(race, e, dt); if (o.tick) o.tick(race, e); SR.sim.moveEntity(race, e, 0); },
      onKart: function (race, e, k) { gagHit(race, e, k, o.kind, o.extra); return false; }
    });
  }
  roller('orange', { radius: 1.5, height: 2.6, word: 'Squish!', kind: 'squash' });
  roller('cheese', { radius: 1.5, height: 2.6, word: 'Squeak!', kind: 'squash' });
  roller('puffer', { radius: 1.7, height: 2.4, word: 'Boing!', kind: 'spin', extra: { duration: 0.8 },
    tick: function (race, e) {
      var u = 0.5 - 0.5 * Math.cos(race.raceTime * 1.9 + e.data.phase * 17);
      e.data.puff = u * u * (3 - 2 * u);
      e.radius = 0.95 + 0.75 * e.data.puff;
    } });
  /* lat(t) = span * cos(...): a smooth ping-pong, so the orange slows down,
   * nudges the hay bale and rolls back. Mean speed across = speed. */
  function rollOrange(race, e, dt) {
    var D = e.data, f = e.feature || {};
    var period = 4 * D.span / D.speed;        /* there and back at the mean speed */
    var w = SR.TAU / period, u = race.raceTime * w + D.phase * SR.TAU;
    var lat = D.span * Math.cos(u);
    D.vlat = -D.span * w * Math.sin(u);
    race.track.pointAt(f.d || 0, lat, tmpP);
    e.x = tmpP.x; e.z = tmpP.z; e.y = 0;
    e.heading = tmpP.heading;            /* the model rolls about the road direction */
    D.roll += D.vlat * dt / Math.max(0.5, e.radius);
  }

  /* gags that blow on a timer and pop karts: o = {radius, word, hop (m/s), kind ('hazard' event), move(race, e)} */
  function vent(id, o) {
    SR.entities.register(id, {
      model: id, radius: o.radius, height: 4, hitWord: o.word,
      init: function (race, e, op) {
        e.data.period = op.period || 3.4;
        e.data.on = op.on || 1.1;
        e.data.phase = op.phase || 0;
        e.data.last = {};
        e.data.warn = false;
        e.data.t = SR.mod(e.data.phase, e.data.period);
        e.active = false;
        if (o.move) o.move(race, e);
      },
      update: function (race, e) {
        var D = e.data, ph = SR.mod(race.raceTime + D.phase, D.period);
        e.active = ph < D.on;
        D.warn = !e.active && ph > D.period - 0.9;
        D.t = ph;
        if (o.move) { o.move(race, e); SR.sim.moveEntity(race, e, 0); }
      },
      onKart: function (race, e, k) {
        popKart(race, e, k, o.hop, o.kind);
        return false;
      }
    });
  }
  /* a harmless pop into the air, at most once per 1.2 s and kart */
  function popKart(race, e, k, vy, kind) {
    var last = e.data.last[k.idx];
    if (last != null && race.t - last < 1.2) return false;
    if (k.fx.launch > 0) return false;
    e.data.last[k.idx] = race.t;
    SR.sim.hop(race, k, vy, kind);
    SR.sim.emit(race, 'hazard', { kart: k, entity: e, kind: kind });
    return true;
  }
  vent('geyser', { radius: 2.4, word: 'Wheee!', hop: 11, kind: 'geyser' });
  vent('bubbler', { radius: 2.3, word: 'Bloop!', hop: 9, kind: 'bubbles' });
  vent('ufo', { radius: 2.4, word: 'Whoa!', hop: 8, kind: 'ufo',
    move: function (race, e) {
      var f = e.feature || {}, A = f.sweep != null ? f.sweep : 4.5;
      race.track.pointAt(f.d || 0, A * Math.sin(race.raceTime * 0.55 + e.data.phase * 2), tmpP);
      e.x = tmpP.x; e.z = tmpP.z; e.y = 0; e.heading = tmpP.heading;
    } });

  SR.entities.register('shroom', {
    model: 'shroom', radius: 1.5, height: 2, hitWord: 'Boing!',
    init: function (race, e) { e.data.last = {}; e.data.hitT = -9; },
    update: function () { /* it just sits there */ },
    onKart: function (race, e, k) { if (popKart(race, e, k, 8.5, 'boing')) e.data.hitT = race.t; return false; }
  });

  var VINE = SR.tracks.VINE = { pivot: 10.6, rope: 9.2, swing: 0.95 };    /* metres, metres, radians */
  SR.entities.register('monkey', {
    model: 'monkey', radius: 0.8, height: 1.5, hitWord: 'Ooh-ooh!',
    init: function (race, e, o) {
      e.data.period = o.period || 5.6; e.data.phase = o.phase || 0; e.data.last = {};
      swing(race, e);
    },
    update: function (race, e) { swing(race, e); SR.sim.moveEntity(race, e, 0); },
    onKart: function (race, e, k) { gagHit(race, e, k, 'spin', { duration: 0.8 }); return false; }
  });
  function swing(race, e) {
    var D = e.data, f = e.feature || {};
    D.th = VINE.swing * Math.sin((race.raceTime / D.period + D.phase) * SR.TAU);
    race.track.pointAt(f.d || 0, VINE.rope * Math.sin(D.th), tmpP);
    e.x = tmpP.x; e.z = tmpP.z; e.y = VINE.pivot - VINE.rope * Math.cos(D.th);
    e.heading = tmpP.heading;
  }

  SR.entities.register('tumbleweed', {
    model: 'tumbleweed', radius: 1.0, height: 2.2, hitWord: 'Whoa!',
    init: function (race, e, o) {
      var p = race.track.pointAt(o.d || 0, 0);
      e.data.span = p.hw + p.sh + 3;            /* starts and ends past the rocks */
      e.data.speed = o.speed || 5;
      e.data.dir = o.dir || 1;                  /* +1 blows toward the driver's right */
      e.data.phase = o.phase || 0;
      e.data.last = {};
      e.data.roll = 0;
      tumble(race, e, 0);
    },
    update: function (race, e, dt) { tumble(race, e, dt); SR.sim.moveEntity(race, e, 0); },
    onKart: function (race, e, k) { gagHit(race, e, k, 'spin', { duration: 0.8 }); return false; }
  });
  function tumble(race, e, dt) {
    var D = e.data, f = e.feature || {}, L = 2 * D.span;
    var s = SR.mod(race.raceTime * D.speed + D.phase * L, L);     /* 0..L across the road */
    var lat = D.dir * (s - D.span);
    var wander = Math.sin(race.raceTime * 0.7 + D.phase * 9) * 3; /* drifts a little along the road */
    race.track.pointAt((f.d || 0) + wander, lat, tmpP);
    e.x = tmpP.x; e.z = tmpP.z;
    e.y = Math.abs(Math.sin(s / L * Math.PI * 6)) * 1.0;          /* hops as it rolls */
    e.heading = tmpP.heading;
    var edge = Math.min(s, L - s);
    e.scale = SR.clamp(edge / 2.5, 0, 1);
    e.active = Math.abs(lat) < D.span - 2.5;
    D.roll += D.speed * D.dir * dt / 0.9;
  }

  /* ------------------------------------------------------------ helpers */
  function make(id, def, segs) {
    var t = turtle(segs, def);
    def.points = t.points; def.parts = t.parts; def.lengthHint = t.length;
    var feats = typeof def.features === 'function' ? def.features(t.parts, t.length) : def.features;
    def.features = feats || [];
    return SR.tracks.register(id, def);
  }
  function at(p, f) { return p.d0 + p.len * f; }

  /* Delayed gags: {type:'gag', entity, d, lat, after: seconds, ...params}
   * features are spawned as hazard entities (exactly like {type:'hazard'})
   * `after` seconds after GO, by the track's update(). The grove uses this
   * for its oranges: they roll out of the orchard 8 s into the race, long
   * before anyone reaches the alley; and grove stays hazard-free for the
   * first seconds of a race, which the core/gate tests that use grove as
   * their plain test track rely on. */
  function spawnGags(race) {
    if (race.phase !== 'racing') return;
    var st = race.trackState, fs = race.track.features;
    if (st.gagsDone) return;
    var left = 0;
    st.gagSpawned = st.gagSpawned || {};
    for (var i = 0; i < fs.length; i++) {
      var f = fs[i];
      if (f.type !== 'gag') continue;
      if (st.gagSpawned[i]) continue;
      if (race.raceTime < (f.after != null ? f.after : 8)) { left++; continue; }
      st.gagSpawned[i] = true;
      if (!SR.entities.has(f.entity)) { race.warnings.push('no entity behaviour for gag ' + f.entity); continue; }
      var opts = {}; for (var k in f) opts[k] = f[k];
      opts.owner = -1; opts.hazard = true; opts.feature = f; opts.ttl = Infinity;
      SR.sim.spawnEntity(race, f.entity, opts);
    }
    if (!left) st.gagsDone = true;
  }
  SR.tracks.spawnGags = spawnGags;

  /* ======================================================================
   * ORANGE GROVE LOOP  (easy) - a sunny morning among orange trees.
   * Wide road, wide grass, a 200 m start straight, two big sweeping bends,
   * a soft S through the orchard, and the Orange Alley: the bottom straight
   * where giant oranges roll lazily from hay bale to hay bale.
   * ==================================================================== */
  make('grove', {
    name: 'Orange Grove Loop', difficulty: 1, width: 9, shoulder: 9, laps: 3,
    road: 'asphalt', ground: 'grass', barrier: 'hay', curbs: true,
    palette: {
      road: [0.6, 0.57, 0.6], roadLine: [1, 0.98, 0.92], roadDash: [1, 0.72, 0.2],
      grass: [0.5, 0.79, 0.33], grass2: [0.43, 0.71, 0.29], shoulder: [0.66, 0.85, 0.4],
      curbA: [1, 0.55, 0.12], curbB: [1, 0.98, 0.9],
      barrierA: [0.99, 0.83, 0.4], barrierB: [0.92, 0.7, 0.28],
      hills: [[0.42, 0.7, 0.34], [0.36, 0.62, 0.32], [0.5, 0.76, 0.38]]
    },
    sky: { top: [0.36, 0.64, 0.97], horizon: [0.96, 0.93, 0.82], sun: { dir: [0.5, 0.45, 0.7], color: [1, 0.92, 0.6], size: 0.075 },
      clouds: { count: 7, seed: 11 } },
    fog: { color: [0.95, 0.93, 0.84], near: 130, far: 460 },
    light: { dir: [0.5, 0.85, 0.4], color: [0.82, 0.77, 0.66] },
    hills: { style: 'hills', minH: 12, maxH: 30, seed: 7 },
    music: 'grove',
    update: function (race) { spawnGags(race); },
    features: function (P, L) {
      var f = [];
      f.push({ type: 'lunchboxes', d: at(P.sweep1, 0.85), count: 4 });
      f.push({ type: 'lunchboxes', d: at(P.east, 0.3), count: 4 });
      f.push({ type: 'lunchboxes', d: at(P.alley, 0.1), count: 4 });
      f.push({ type: 'boost', d: at(P.top, 0.4), lat: 0, len: 12, width: 5 });
      f.push({ type: 'boost', d: at(P.esB, 0.85), lat: 0, len: 10, width: 5 });
      /* the Orange Alley: three giant oranges rolling across */
      f.push({ type: 'gag', entity: 'orange', d: at(P.alley, 0.4), phase: 0.0, speed: 3.0 });
      f.push({ type: 'gag', entity: 'orange', d: at(P.alley, 0.6), phase: 0.5, speed: 3.4 });
      f.push({ type: 'gag', entity: 'orange', d: at(P.alley, 0.8), phase: 0.25, speed: 2.8 });
      return f;
    }
  }, [
    /* start: one control point at d=70 (keeps the gate shortcut test's
     * "widen points[1]" trick on a straight) */
    { s: 140, step: 70, name: 'start' },
    { l: 65, a: 90, name: 'sweep1' },
    { s: 40, name: 'top' },
    { l: 60, a: 90, name: 'sweep2' },
    { s: 0, auto: 'a', name: 'east' },
    { r: 42, a: 50, name: 'esA' },
    { l: 45, a: 110, name: 'esB' },
    { s: 0, auto: 'b', name: 'alley' },
    { l: 50, a: 120, name: 'turn4' },
    { s: 60, name: 'home' }
  ]);

  /* ======================================================================
   * HOT SPRING LAGOON  (medium) - a turquoise lagoon, wooden boardwalks,
   * steam geysers that pop karts into the air, and the Bay: a deep U-turn
   * whose inside is shallow warm water. Cut across it only with a boost
   * (there is a boost strip on the inside lane just before it).
   * ==================================================================== */
  make('lagoon', {
    name: 'Hot Spring Lagoon', difficulty: 2, width: 8, shoulder: 8, laps: 3,
    road: 'asphalt', ground: 'sand', barrier: 'fence', curbs: true,
    palette: {
      road: [0.66, 0.6, 0.64], roadLine: [1, 1, 0.97], roadDash: [0.35, 0.85, 0.9],
      grass: [0.24, 0.74, 0.8], grass2: [0.2, 0.66, 0.75], shoulder: [0.97, 0.88, 0.66],
      curbA: [0.2, 0.75, 0.85], curbB: [1, 1, 0.97],
      hills: [[0.3, 0.68, 0.4], [0.24, 0.6, 0.38], [0.38, 0.74, 0.42]]
    },
    sky: { top: [0.25, 0.6, 0.95], horizon: [0.82, 0.96, 0.98], sun: { dir: [-0.4, 0.55, 0.6], color: [1, 0.95, 0.75], size: 0.07 },
      clouds: { count: 6, seed: 23 } },
    fog: { color: [0.8, 0.94, 0.96], near: 120, far: 440 },
    light: { dir: [-0.45, 0.85, 0.45], color: [0.8, 0.78, 0.7], sky: [0.42, 0.52, 0.58] },
    hills: { style: 'hills', minH: 14, maxH: 40, seed: 19 },
    music: 'lagoon',
    features: function (P, L) {
      var f = [];
      f.push({ type: 'lunchboxes', d: at(P.top, 0.75), count: 4 });
      f.push({ type: 'lunchboxes', d: at(P.bayIn, 0.15), count: 4 });
      f.push({ type: 'lunchboxes', d: at(P.bottom, 0.15), count: 4 });
      f.push({ type: 'lunchboxes', d: at(P.home, 0.45), count: 4 });
      /* boardwalks over the water */
      f.push({ type: 'zone', kind: 'boardwalk', d: at(P.top, 0.05), len: P.top.len * 0.9, lat: 0, width: 16 });
      f.push({ type: 'zone', kind: 'boardwalk', d: at(P.turn4, 0.1), len: P.turn4.len * 0.9 + P.east2.len, lat: 0, width: 16 });
      /* the Bay: a widened U-turn, shallow water on the inside (the bend
       * goes right, so the inside is lat > 0), sand on the outside */
      f.push({ type: 'boost', d: at(P.bayIn, 0.62), lat: 5, len: 10, width: 5, boost: 2.2 });
      f.push({ type: 'zone', kind: 'shallow', d: at(P.bay, 0) - 6, len: P.bay.len + 12, lat: 11.5, width: 9, speedMul: 0.45 });
      f.push({ type: 'zone', kind: 'sand', d: at(P.bay, 0) - 6, len: P.bay.len + 12, lat: -11.5, width: 9 });
      /* steam geysers on the bottom straight */
      f.push({ type: 'hazard', entity: 'geyser', d: at(P.bottom, 0.4), lat: -3.5, period: 3.4, on: 1.1, phase: 0 });
      f.push({ type: 'hazard', entity: 'geyser', d: at(P.bottom, 0.58), lat: 3.5, period: 3.4, on: 1.1, phase: 1.1 });
      f.push({ type: 'hazard', entity: 'geyser', d: at(P.bottom, 0.76), lat: 0, period: 3.4, on: 1.1, phase: 2.2 });
      f.push({ type: 'boost', d: at(P.east2, 0.5), lat: 0, len: 10, width: 4 });
      return f;
    }
  }, [
    { s: 50, name: 'start' },
    { l: 55, a: 90, name: 'turn1' },
    { s: 72, name: 'top' },
    { l: 45, a: 90, name: 'turn2' },
    { s: 20, name: 'east1' },
    { l: 40, a: 90, name: 'turn3' },
    { s: 34, name: 'bayIn', hw: [8, 15] },
    { r: 36, a: 180, name: 'bay', hw: 15 },
    { s: 34, name: 'bayOut', hw: [15, 8] },
    { l: 40, a: 90, name: 'turn4' },
    { s: 0, auto: 'a', name: 'east2' },
    { l: 50, a: 90, name: 'turn5' },
    { s: 0, auto: 'b', name: 'bottom' },
    { l: 50, a: 90, name: 'turn6' },
    { s: 130, name: 'home' }
  ]);

  /* ======================================================================
   * CHEETAH CANYON  (hard) - a sunset mesa. Narrower dirt road, tighter
   * turns, tumbleweeds blowing across the top straight and the canyon
   * floor, esses, a big jump ramp on the long bottom straight and a
   * hairpin at its end.
   * ==================================================================== */
  make('canyon', {
    name: 'Cheetah Canyon', difficulty: 3, width: 7.5, shoulder: 7, laps: 3,
    road: 'dirt', ground: 'rock', barrier: 'rocks', curbs: false,
    palette: {
      road: [0.66, 0.43, 0.32], roadLine: [0.98, 0.86, 0.66], roadDash: [0.98, 0.86, 0.66],
      grass: [0.88, 0.6, 0.38], grass2: [0.8, 0.52, 0.33], shoulder: [0.95, 0.75, 0.5],
      barrierA: [0.62, 0.38, 0.28], barrierB: [0.54, 0.32, 0.24],
      hills: [[0.8, 0.42, 0.3], [0.7, 0.34, 0.27], [0.9, 0.56, 0.36]]
    },
    sky: { top: [0.32, 0.27, 0.58], horizon: [1, 0.66, 0.42], bottom: [0.95, 0.6, 0.42],
      sun: { dir: [-0.7, 0.12, 0.6], color: [1, 0.75, 0.45], size: 0.11 }, clouds: { count: 5, seed: 31, color: [1, 0.86, 0.78], shade: [0.95, 0.66, 0.6] } },
    fog: { color: [0.98, 0.7, 0.52], near: 110, far: 420 },
    light: { dir: [-0.6, 0.6, 0.5], color: [0.9, 0.74, 0.6], sky: [0.5, 0.42, 0.55], ground: [0.38, 0.27, 0.22] },
    hills: { style: 'mesas', minH: 18, maxH: 46, seed: 5 },
    music: 'canyon',
    features: function (P, L) {
      var f = [];
      f.push({ type: 'lunchboxes', d: at(P.top, 0.35), count: 3 });
      f.push({ type: 'lunchboxes', d: at(P.west, 0.3), count: 3 });
      f.push({ type: 'lunchboxes', d: at(P.floor, 0.2), count: 3 });
      f.push({ type: 'lunchboxes', d: at(P.back, 0.5), count: 3 });
      f.push({ type: 'boost', d: at(P.floor, 0.44), lat: 0, len: 10, width: 4 });
      f.push({ type: 'ramp', d: at(P.floor, 0.55), lat: 0, len: 6, width: 12, launch: 9 });
      f.push({ type: 'boost', d: at(P.home, 0.3), lat: -3, len: 10, width: 4 });
      /* tumbleweeds on the windy top straight and the canyon floor */
      f.push({ type: 'hazard', entity: 'tumbleweed', d: at(P.top, 0.7), dir: 1, speed: 4.5, phase: 0 });
      f.push({ type: 'hazard', entity: 'tumbleweed', d: at(P.west, 0.6), dir: -1, speed: 5, phase: 0.5 });
      f.push({ type: 'hazard', entity: 'tumbleweed', d: at(P.floor, 0.82), dir: 1, speed: 5.5, phase: 0.3 });
      return f;
    }
  }, [
    { s: 55, name: 'start' },
    { r: 32, a: 90, name: 'turn1' },
    { s: 70, name: 'top' },
    { r: 28, a: 90, name: 'turn2' },
    { s: 40, name: 'drop' },
    { l: 30, a: 70, name: 'esA' },
    { r: 30, a: 70, name: 'esB' },
    { s: 0, auto: 'a', name: 'west' },
    { r: 40, a: 90, name: 'turn3' },
    { s: 0, auto: 'b', name: 'floor' },
    { r: 22, a: 180, name: 'hairpin' },
    { s: 40, name: 'back' },
    { l: 30, a: 90, name: 'turn4' },
    { s: 90, name: 'home' }
  ]);

  /* ======================================================================
   * BIG FISH TANK  (easy) - the race shrinks into somebody's aquarium: sand,
   * coral, kelp, a toy castle, and a giant kitty behind the glass. The lap
   * is a fish: the start is on the tail fin, the far bend is its nose.
   * Water makes jumps floaty. Pufferfish cross the back and the belly,
   * air stones puff bubbles that lift karts.
   * ==================================================================== */
  make('tank', {
    name: 'Big Fish Tank', difficulty: 1, width: 8.5, shoulder: 8, laps: 3, gravity: 0.65,
    road: 'asphalt', ground: 'sand', barrier: 'hay', curbs: true,
    palette: {
      road: [0.38, 0.5, 0.68], roadLine: [1, 1, 0.97], roadDash: [1, 0.85, 0.3],
      grass: [0.74, 0.64, 0.44], grass2: [0.82, 0.5, 0.46], shoulder: [0.82, 0.72, 0.5],
      curbA: [1, 0.45, 0.55], curbB: [1, 0.98, 0.94],
      barrierA: [0.98, 0.5, 0.42], barrierB: [1, 0.72, 0.5]
    },
    sky: { top: [0.45, 0.88, 0.96], horizon: [0.12, 0.52, 0.78], bottom: [0.1, 0.42, 0.68], sun: false, clouds: false },
    fog: { color: [0.13, 0.54, 0.79], near: 45, far: 300 },
    light: { dir: [0.25, 0.95, 0.2], color: [0.66, 0.74, 0.72], sky: [0.4, 0.56, 0.64], ground: [0.32, 0.38, 0.42] },
    hills: false,
    map: { top: [0.2, 0.68, 0.9], bottom: [0.1, 0.42, 0.72], road: [1, 0.6, 0.2] },      /* a goldfish on the menu card */
    music: 'tank',
    features: function (P, L) {
      return [
        { type: 'lunchboxes', d: at(P.neckTop, 0.7), count: 4 },
        { type: 'lunchboxes', d: at(P.nose, 0.3), count: 4 },
        { type: 'lunchboxes', d: at(P.neckBot, 0.4), count: 4 },
        { type: 'ramp', d: at(P.tailIn, 0.05), lat: 0, len: 6, width: 10, launch: 7.5 },
        { type: 'boost', d: at(P.back, 0.12), lat: 0, len: 10, width: 5 },
        { type: 'boost', d: at(P.belly, 0.08), lat: 0, len: 10, width: 5 },
        { type: 'hazard', entity: 'puffer', d: at(P.back, 0.7), speed: 3.0, phase: 0 },
        { type: 'hazard', entity: 'puffer', d: at(P.belly, 0.45), speed: 3.4, phase: 0.3 },
        { type: 'hazard', entity: 'puffer', d: at(P.belly, 0.75), speed: 2.8, phase: 0.8 },
        { type: 'hazard', entity: 'bubbler', d: at(P.nose, 0.62), lat: 3.8, period: 3.6, on: 1.2, phase: 0 },
        { type: 'hazard', entity: 'bubbler', d: at(P.nose, 0.8), lat: -3.8, period: 3.6, on: 1.2, phase: 1.8 },
        { type: 'hazard', entity: 'bubbler', d: at(P.tailOut, 0.5), lat: 0, period: 3.6, on: 1.2, phase: 0.9 }
      ];
    }
  }, [
    { s: 27, name: 'start' },
    { l: 28.5, a: 125, name: 'finTop' },
    { s: 0, auto: 'a', name: 'tailIn' },
    { r: 55, a: 70, name: 'neckTop' },
    { l: 130, a: 55, name: 'back' },
    { l: 66, a: 140, name: 'nose' },
    { l: 130, a: 55, name: 'belly' },
    { r: 55, a: 70, name: 'neckBot' },
    { s: 36, name: 'tailOut' },
    { l: 28.5, a: 125, name: 'finBot' },
    { s: 0, auto: 'b', name: 'home' }
  ]);

  /* ======================================================================
   * RUMBLE RAINFOREST  (medium) - a muddy jungle road. The lap is a fat
   * snake: tail tip at the start, two big body bends, a round head. A river
   * cuts across the neck: jump it on the way up, take the plank bridge on
   * the way back. Monkeys swing across the road on vines; mushrooms bounce.
   * ==================================================================== */
  make('jungle', {
    name: 'Rumble Rainforest', difficulty: 2, width: 8, shoulder: 7, laps: 3,
    road: 'dirt', ground: 'grass', barrier: 'hay', curbs: false,
    palette: {
      road: [0.62, 0.44, 0.3], roadLine: [0.85, 0.7, 0.45], roadDash: [0.85, 0.7, 0.45],
      grass: [0.24, 0.52, 0.24], grass2: [0.17, 0.43, 0.22], shoulder: [0.27, 0.47, 0.2],
      barrierA: [0.5, 0.33, 0.2], barrierB: [0.42, 0.27, 0.17],
      hills: [[0.14, 0.42, 0.25], [0.1, 0.34, 0.23], [0.2, 0.5, 0.27]]
    },
    sky: { top: [0.3, 0.66, 0.68], horizon: [0.8, 0.93, 0.72], sun: { dir: [0.4, 0.5, 0.7], color: [1, 0.95, 0.65], size: 0.08 }, clouds: false },
    fog: { color: [0.62, 0.82, 0.62], near: 60, far: 330 },
    light: { dir: [0.45, 0.85, 0.4], color: [0.78, 0.78, 0.58], sky: [0.4, 0.52, 0.45], ground: [0.26, 0.32, 0.2] },
    hills: { style: 'hills', minH: 34, maxH: 78, seed: 29 },
    music: 'jungle',
    features: function (P, L) {
      /* the river: `up` metres before the end of 'river' = `up` metres into 'bridge' (the two run side by side) */
      var up = 37, w = 10, rv = P.river.d0 + P.river.len - up - w;
      return [
        { type: 'lunchboxes', d: at(P.bend1, 0.3), count: 4 },
        { type: 'lunchboxes', d: at(P.head, 0.12), count: 4 },
        { type: 'lunchboxes', d: at(P.bridge, 0.88), count: 4 },
        { type: 'lunchboxes', d: at(P.mid2, 0.6), count: 4 },
        { type: 'boost', d: rv - 24, lat: 0, len: 9, width: 5 },
        { type: 'ramp', d: rv - 6.5, lat: 0, len: 6, width: 12, launch: 9 },
        { type: 'zone', kind: 'water', d: rv, len: w, lat: 0, width: 29.8, river: true },
        { type: 'zone', kind: 'boardwalk', d: P.bridge.d0 + up - 3, len: w + 6, lat: 0, width: 16 },
        { type: 'boost', d: at(P.bend3, 0.1), lat: 0, len: 9, width: 4.5 },
        { type: 'zone', kind: 'mud', d: at(P.bend1, 0.55), len: 10, lat: 4.4, width: 5 },
        { type: 'zone', kind: 'mud', d: at(P.head, 0.5), len: 10, lat: 4.4, width: 5 },
        { type: 'zone', kind: 'mud', d: at(P.bend4, 0.45), len: 9, lat: -4.4, width: 5 },
        { type: 'hazard', entity: 'monkey', d: at(P.bend1, 0.85), phase: 0 },
        { type: 'hazard', entity: 'monkey', d: at(P.bend3, 0.55), phase: 0.4, period: 6 },
        { type: 'hazard', entity: 'monkey', d: at(P.tail, 0.75), phase: 0.7, period: 5.2 },
        { type: 'hazard', entity: 'shroom', d: at(P.head, 0.8), lat: 4 },
        { type: 'hazard', entity: 'shroom', d: at(P.bend3, 0.8), lat: -4.5 },
        { type: 'hazard', entity: 'shroom', d: at(P.tail, 0.25), lat: 0 }
      ];
    }
  }, [
    { s: 26, name: 'start' },
    { l: 76, a: 110, name: 'bend1' },
    { s: 12, name: 'mid1' },
    { r: 32, a: 110, name: 'bend2' },
    { s: 78, name: 'river' },
    { r: 50, a: 22, name: 'jawA' },
    { l: 31, a: 224, name: 'head' },
    { r: 50, a: 22, name: 'jawB' },
    { s: 78, name: 'bridge' },
    { l: 76, a: 110, name: 'bend3' },
    { s: 0, auto: 'a', name: 'mid2' },
    { r: 32, a: 110, name: 'bend4' },
    { s: 89, name: 'tail' },
    { l: 23, a: 180, name: 'tip' },
    { s: 0, auto: 'b', name: 'home' }
  ]);

  /* ======================================================================
   * CHEESE MOON  (hard) - the moon really is made of cheese. The lap is a
   * crescent with a hairpin at each tip. Half gravity: three ramps send
   * karts floating over the craters. Cheese wheels roll across the inside,
   * flying saucers on the rims beam karts up.
   * ==================================================================== */
  make('moon', {
    name: 'Cheese Moon', difficulty: 3, width: 8.5, shoulder: 7.5, laps: 3, gravity: 0.5,
    road: 'asphalt', ground: 'rock', barrier: 'hay', curbs: true,
    palette: {
      road: [0.5, 0.45, 0.68], roadLine: [1, 0.97, 0.85], roadDash: [0.45, 0.95, 0.9],
      grass: [0.92, 0.72, 0.24], grass2: [0.84, 0.6, 0.16], shoulder: [0.95, 0.8, 0.4],
      curbA: [0.3, 0.85, 0.85], curbB: [1, 0.98, 0.92],
      barrierA: [0.97, 0.94, 0.88], barrierB: [0.72, 0.55, 0.92],
      hills: [[1, 0.8, 0.22], [0.96, 0.66, 0.14], [1, 0.88, 0.4]]
    },
    sky: { top: [0.05, 0.03, 0.16], horizon: [0.3, 0.17, 0.46], bottom: [0.45, 0.28, 0.42], sun: false, clouds: false },
    fog: { color: [0.33, 0.2, 0.46], near: 130, far: 520 },
    light: { dir: [-0.5, 0.75, 0.45], color: [0.88, 0.84, 0.76], sky: [0.42, 0.38, 0.62], ground: [0.4, 0.3, 0.26] },
    hills: { style: 'mesas', minH: 12, maxH: 34, seed: 13 },
    music: 'moon',
    features: function (P, L) {
      return [
        { type: 'lunchboxes', d: at(P.rimA, 0.3), count: 3 },
        { type: 'lunchboxes', d: at(P.inA, 0.6), count: 3 },
        { type: 'lunchboxes', d: at(P.dip, 0.75), count: 3 },
        { type: 'lunchboxes', d: at(P.rimB, 0.2), count: 3 },
        { type: 'ramp', d: at(P.in1, 0.06), lat: 0, len: 6, width: 10, launch: 7.5 },
        { type: 'ramp', d: at(P.in2, 0.06), lat: 0, len: 6, width: 10, launch: 7.5 },
        { type: 'ramp', d: P.start.d0 + 34, lat: 0, len: 6, width: 10, launch: 7.5 },
        { type: 'boost', d: at(P.rimA, 0.75), lat: 0, len: 10, width: 4 },
        { type: 'boost', d: at(P.rimB, 0.85), lat: 0, len: 10, width: 4 },
        { type: 'hazard', entity: 'cheese', d: at(P.dip, 0.35), speed: 3.2, phase: 0 },
        { type: 'hazard', entity: 'cheese', d: at(P.inB, 0.8), speed: 3.6, phase: 0.5 },
        { type: 'hazard', entity: 'ufo', d: at(P.rimA, 0.55), period: 4, on: 1.6, phase: 0 },
        { type: 'hazard', entity: 'ufo', d: at(P.rimB, 0.5), period: 4, on: 1.6, phase: 2 }
      ];
    }
  }, [
    { s: 81, name: 'start' },
    { l: 99, a: 100, name: 'rimA' },
    { l: 27, a: 150, name: 'tipA' },
    { r: 75, a: 38, name: 'inA' },
    { s: 0, auto: 'a', name: 'in1' },
    { r: 60, a: 64, name: 'dip' },
    { s: 60, name: 'in2' },
    { r: 75, a: 38, name: 'inB' },
    { l: 27, a: 150, name: 'tipB' },
    { l: 99, a: 100, name: 'rimB' },
    { s: 0, auto: 'b', name: 'home' }
  ]);
})();
