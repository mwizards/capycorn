/* =====================================================================
 * SNACK RALLY - items.js : the eight gadgets and their entities (Items lane).
 * =====================================================================
 * DOM-free and deterministic (race.rng only; never Math.random/Date/DOM).
 * Shapes of gadget defs, entity behaviours and hits: see the sim.js header.
 *
 * GADGETS (SR.items, ids fixed by the bible)
 *   id       name             uses aiHint         what it does
 *   berry    Berry Blast        3  shoot-ahead    berry rolls straight ahead
 *                                                (small aim assist), spin
 *   melon    Melon Mortar       1  lob-ahead      high lob at the next racer
 *                                                ahead, 5 m splash, squash
 *   puddle   Juice Puddle       1  drop-behind    trap behind: slide + spin,
 *                                                2 victims (1 on chill),
 *                                                then dries up
 *   whoopee  Whoopee Cushion    1  drop-behind    trap behind: first kart is
 *                                                launched (huge hang time)
 *   soda     Fizzy Soda         1  boost          2 s rocket boost, ignores
 *                                                grass, rams spin + shove
 *   bubble   Bubble Shield      1  defend         blocks one hit, 10 s
 *   bees     Bee Buddies        1  target-leader  swarm flies up the track to
 *                                                the leader, 3 s wobble
 *   honker   Giant Honker       1  burst-near     shockwave: spins karts in
 *                                                5.5 m, shoves to 8 m, swats
 *                                                hostile berries/melons/bees
 *
 * EXTRA FIELDS on every gadget def (besides the sim.js shape)
 *   short       one kid-sized word for buttons/HUD ('Berries', 'HONK', ...)
 *   table       [8] base roulette weights 1st..8th; odds() = table x class
 *               factor (see CLASS_ODDS below)
 *   color       [r,g,b] main colour (HUD chip / roulette tint)
 *   icon(ctx, cx, cy, r, time?)   draws the gadget on a 2D canvas, centred
 *               on (cx, cy), filling a circle of radius r (matches the UI
 *               lane's SR.ui.drawIcon(ctx, id, cx, cy, r)), thick outlines.
 *               Pure canvas paths: no images, no emoji, no state change left
 *               behind (save/restore). time (s) is optional (tiny wiggle).
 *   model       entity model id it spawns (documentation)
 *   target(race, kart) -> kart|null   whom it would hit (AI human cooldown)
 *   hitWord / useWord  speech bubbles (render.js reads them)
 *
 * ENTITY TYPES (SR.entities)       model        notes for Models / Audio
 *   berryShot     'berry'        rolls at y 0.7, pops on the barrier
 *                                ('popped') or after 2.5 s ('expired')
 *   melonLob      'melon'        flying; e.data.target (kart idx),
 *                                e.data.landX/landZ (predicted landing),
 *                                e.data.flight (s); tumbles (heading spins)
 *   melonMark     'melon-target' ground marker under the predicted landing;
 *                                e.data.radius 5, e.data.u 0..1 = flight
 *                                progress. Default look registered below
 *                                (a pulsing ground ring sprite) unless the
 *                                Models lane registers 'melon-target'.
 *   juicePuddle   'puddle'       flat; e.scale grows 0.3 -> 1 when dropped;
 *                                despawns 'dried' after 2 victims (1 on
 *                                chill), 'expired' after 15 s
 *   whoopeeCushion'whoopee'      despawns 'hit' after launching someone
 *   beeSwarm      'bee'          e.data.phase 'fly'|'wait'|'pester',
 *                                e.data.target (kart idx). hidden = true
 *                                while pestering (the wobble status visual
 *                                draws the bees round the head). Despawn
 *                                reasons: done | blocked | swatted | lost.
 *   honkRing      'honk-ring'    visual only (radius 0): e.data.radius =
 *                                current ring radius in metres (0.5 -> 8 in
 *                                0.35 s), e.scale = radius / 3.5 (the stub
 *                                torus has R 3.5), e.data.u 0..1 = age.
 *
 * EVENTS (all through SR.sim.emit, so on the bus and in race.events)
 *   standard: itemUse, hit {item: gadget id, entity}, shieldBlock,
 *     entitySpawn / entityDespawn (reasons above), boost {source:'soda'}
 *   custom (Items lane prefix):
 *     itemsFire  {kart, item, entity, target}   a berry / melon / swarm left
 *     itemsDrop  {kart, item, entity}           a trap was put down
 *     itemsSplash{kart (thrower), entity, x, z, radius, victims[]}  melon landed
 *     itemsTrap  {kart (victim), item, entity, result}  a trap was set off
 *     itemsBeesArrive {kart (victim), source, entity, result}
 *     itemsHonk  {kart, x, z, radius, victims[], shoved[], swatted}
 *     itemsSwat  {kart (honker), entity, item}  one hostile thing swatted
 *     itemsRam   {kart (rammer), victim, result}   soda ram
 *
 * OWNER SAFETY: nothing a kart fires or drops can hurt it right away:
 *   berries and melon splashes never hit their owner, traps ignore the
 *   owner for 2.5 s, bees never target the user, the honk skips the honker.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};

  /* ---------------------------------------------------------------- tuning */
  var TUNE = {
    berry: { speed: 30, ttl: 2.5, y: 0.7, assistAngle: 0.2, assistRange: 70, spin: 1.2 },
    melon: { gravity: 24, splash: 5, squash: 1.0, minFlight: 1.25, maxFlight: 2.6, perMetre: 1 / 45, home: 0.14, noTargetAhead: 40 },
    puddle: { radius: 1.7, ttl: 15, victims: 2, victimsChill: 1, spin: 1.1, slideKeep: 1.45, ownerSafe: 2.5 },
    whoopee: { radius: 1.4, ttl: 20, launch: 16, ownerSafe: 2.5 },
    soda: { time: 2.0, power: 1.35, ramSpin: 0.9, ramShove: 10 },
    bubble: { time: 10 },
    bees: { speed: 72, ttl: 20, wobble: 3.0, reach: 3.5, y: 2.6 },
    honker: { spin: 5.5, shove: 8, swat: 10, spinTime: 1.0, shoveNear: 9, shoveFar: 6 },
    dropBack: 3.6
  };
  SR.items.tuning = TUNE;

  /* ---------------------------------------------------------------- helpers */
  function owner(race, e) { return e.owner >= 0 ? race.karts[e.owner] || null : null; }
  var tmpP = {};

  /* nearest unfinished racer ahead of k by rank (null if none) */
  function racerAhead(race, k) {
    var best = null;
    for (var i = 0; i < race.karts.length; i++) {
      var o = race.karts[i];
      if (o === k || o.finished || o.rank >= k.rank) continue;
      if (!best || o.rank > best.rank) best = o;
    }
    return best;
  }
  /* the leader among the OTHER unfinished racers (the racer behind if k leads) */
  function leaderOfOthers(race, k) {
    var best = null;
    for (var i = 0; i < race.karts.length; i++) {
      var o = race.karts[i];
      if (o === k || o.finished) continue;
      if (!best || o.rank < best.rank) best = o;
    }
    return best;
  }
  /* a spot `back` metres behind the kart, kept inside the barrier */
  function dropSpot(race, k, back) {
    var x = k.x - Math.sin(k.heading) * back, z = k.z - Math.cos(k.heading) * back;
    var tr = race.track, pr = tr.project(x, z, k.si, tmpP);
    var lim = Math.max(0, pr.wall - 1.8);
    if (Math.abs(pr.lat) > lim) {
      var p = tr.pointAt(pr.d, SR.clamp(pr.lat, -lim, lim));
      x = p.x; z = p.z;
    }
    return { x: x, z: z };
  }
  /* per-kart debounce for traps so one contact is one event, not 60 */
  function debounced(race, e, k, sec) {
    var seen = e.data.seen || (e.data.seen = {});
    var last = seen[k.idx];
    if (last != null && race.t - last < sec) return true;
    seen[k.idx] = race.t;
    return false;
  }

  /* ================================================================ BERRY */
  SR.entities.register('berryShot', {
    model: 'berry', radius: 0.7, height: 2.2, ttl: TUNE.berry.ttl, bounceWalls: true, swattable: true,
    init: function (race, e) { e.spin = 14; },
    update: function (race, e, dt) {
      SR.sim.moveEntity(race, e, dt);
      if (!e.alive) return;
      /* follows the ground: settles to rolling height after a jump */
      if (e.y > TUNE.berry.y) e.y = Math.max(TUNE.berry.y, e.y - 6 * dt);
      else e.y = TUNE.berry.y;
    },
    onWall: function (race, e) { SR.sim.despawn(race, e, 'popped'); },
    onKart: function (race, e, k) {
      if (k.idx === e.owner) return false;                  /* never your own berry */
      SR.sim.applyHit(race, k, { kind: 'spin', duration: TUNE.berry.spin, source: owner(race, e), item: 'berry', entity: e });
      return true;
    },
    hitWord: 'Splat!'
  });

  /* the kart a berry fired now would lock on to (small, kid-sized aim assist) */
  function berryLock(race, k) {
    var best = null, bestScore = Infinity, h = k.heading, B = TUNE.berry;
    for (var i = 0; i < race.karts.length; i++) {
      var o = race.karts[i];
      if (o === k || o.rescue) continue;
      var dx = o.x - k.x, dz = o.z - k.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d < 1 || d > B.assistRange) continue;
      var a = Math.abs(SR.angleDiff(h, Math.atan2(dx, dz)));
      if (a > B.assistAngle) continue;
      var score = d * (1 + 4 * a);
      if (score < bestScore) { bestScore = score; best = o; }
    }
    return best;
  }

  /* ================================================================ MELON */
  SR.entities.register('melonLob', {
    model: 'melon', radius: 0, ttl: 6, gravity: TUNE.melon.gravity, swattable: true,
    init: function (race, e, o) {
      e.data.target = o.target != null ? o.target : -1;
      e.data.flight = o.flight || 1.5;
      e.data.landX = o.landX; e.data.landZ = o.landZ;
      e.spin = 5;
    },
    update: function (race, e, dt) {
      var t = e.data.target >= 0 ? race.karts[e.data.target] : null;
      var g = e.gravity;
      /* time left until we reach the ground on the current arc */
      var tl = Math.max(0.05, (e.vy + Math.sqrt(Math.max(0, e.vy * e.vy + 2 * g * e.y))) / g);
      if (t && !t.rescue && tl > 0.12) {
        var tx = t.x + t.vx * tl, tz = t.z + t.vz * tl;
        e.vx = SR.lerp(e.vx, (tx - e.x) / tl, TUNE.melon.home);
        e.vz = SR.lerp(e.vz, (tz - e.z) / tl, TUNE.melon.home);
      }
      e.data.landX = e.x + e.vx * tl; e.data.landZ = e.z + e.vz * tl;
      e.data.u = SR.clamp(e.age / e.data.flight, 0, 1);
      var m = e.data.mark;
      if (m && m.alive) { m.x = e.data.landX; m.z = e.data.landZ; m.data.u = e.data.u; }
      SR.sim.moveEntity(race, e, dt);
    },
    onGround: function (race, e) {
      var own = owner(race, e), victims = [], R = TUNE.melon.splash;
      SR.sim.kartsNear(race, e.x, e.z, R).forEach(function (k) {
        if (k === own) return;                                 /* never your own melon */
        SR.sim.applyHit(race, k, { kind: 'squash', duration: TUNE.melon.squash, source: own, item: 'melon', entity: e });
        victims.push(k);
      });
      SR.sim.emit(race, 'itemsSplash', { kart: own, entity: e, x: e.x, z: e.z, radius: R, victims: victims });
      SR.sim.despawn(race, e, 'splash');
    },
    onDespawn: function (race, e) {
      var m = e.data.mark;
      if (m && m.alive) SR.sim.despawn(race, m, 'gone');
    },
    hitWord: 'Squish!'
  });
  SR.entities.register('melonMark', {
    model: 'melon-target', radius: 0, ttl: 6,
    init: function (race, e) { e.data.radius = TUNE.melon.splash; e.data.u = 0; },
    update: function () {}                                     /* moved by its melon */
  });

  /* ================================================================ TRAPS */
  SR.entities.register('juicePuddle', {
    model: 'puddle', radius: TUNE.puddle.radius, height: 1.6, ttl: TUNE.puddle.ttl, ownerGrace: TUNE.puddle.ownerSafe,
    init: function (race, e) { e.data.victims = 0; e.scale = 0.3; },
    update: function (race, e, dt) { if (e.scale < 1) e.scale = Math.min(1, e.scale + dt * 3); },
    onKart: function (race, e, k) {
      if (debounced(race, e, k, 1.5)) return false;
      var res = SR.sim.applyHit(race, k, { kind: 'spin', duration: TUNE.puddle.spin, source: owner(race, e), item: 'puddle', entity: e });
      if (res === 'hit') { k.vx *= TUNE.puddle.slideKeep; k.vz *= TUNE.puddle.slideKeep; }   /* a slide, not a stop */
      SR.sim.emit(race, 'itemsTrap', { kart: k, item: 'puddle', entity: e, result: res });
      if (res === 'hit' || res === 'blocked') e.data.victims++;
      var cap = race.cls && race.cls.id === 'chill' ? TUNE.puddle.victimsChill : TUNE.puddle.victims;
      if (e.data.victims >= cap) SR.sim.despawn(race, e, 'dried');
      return false;
    },
    hitWord: 'Whoa!'
  });
  SR.entities.register('whoopeeCushion', {
    model: 'whoopee', radius: TUNE.whoopee.radius, height: 1.5, ttl: TUNE.whoopee.ttl, ownerGrace: TUNE.whoopee.ownerSafe,
    onKart: function (race, e, k) {
      if (debounced(race, e, k, 1.5)) return false;
      var res = SR.sim.applyHit(race, k, { kind: 'launch', power: TUNE.whoopee.launch, source: owner(race, e), item: 'whoopee', entity: e });
      SR.sim.emit(race, 'itemsTrap', { kart: k, item: 'whoopee', entity: e, result: res });
      return res === 'hit' || res === 'blocked';                /* immune karts roll over it */
    },
    hitWord: 'Toot!'
  });

  function dropTrap(race, k, type, item) {
    var p = dropSpot(race, k, TUNE.dropBack);
    var e = SR.sim.spawnEntity(race, type, { x: p.x, y: 0, z: p.z, heading: k.heading, owner: k.idx, item: item });
    SR.sim.emit(race, 'itemsDrop', { kart: k, item: item, entity: e });
    return e;
  }

  /* ================================================================ BEES */
  SR.entities.register('beeSwarm', {
    model: 'bee', radius: 0, ttl: TUNE.bees.ttl, swattable: true,
    init: function (race, e, o) {
      e.data.target = o.target; e.data.phase = 'fly';
      e.data.rd = o.rd; e.data.lat = e.lat; e.data.left = 0;
    },
    update: function (race, e, dt) {
      var t = race.karts[e.data.target], B = TUNE.bees, tr = race.track;
      if (e.data.phase !== 'pester' && (!t || t.finished)) {
        /* the target crossed the line first: chase whoever leads now */
        var own = owner(race, e);
        t = own ? leaderOfOthers(race, own) : null;
        if (!t) { SR.sim.despawn(race, e, 'lost'); return; }
        e.data.target = t.idx;
      }
      var ph = e.data.phase;
      if (ph === 'pester') {
        if (t.rescue) { SR.sim.despawn(race, e, 'done'); return; }
        e.x = t.x; e.z = t.z; e.y = t.y + 2.4; e.heading = t.heading;
        e.data.left -= dt;
        if (e.data.left <= 0) SR.sim.despawn(race, e, 'done');
        return;
      }
      /* fly along the track (race distance) toward the target, faster than any kart */
      var gap = t.raceDist - e.data.rd, step = B.speed * dt;
      e.data.rd += Math.abs(gap) <= step ? gap : SR.sign(gap) * step;
      e.data.lat = SR.lerp(e.data.lat, t.lat, Math.min(1, dt * (Math.abs(gap) < 25 ? 8 : 1.5)));
      var p = tr.pointAt(SR.mod(e.data.rd, tr.length), e.data.lat, tmpP);
      e.x = p.x; e.z = p.z; e.y = B.y + Math.sin(e.age * 9) * 0.3;
      e.heading = gap >= 0 ? p.heading : SR.wrapAngle(p.heading + Math.PI);
      if (Math.abs(t.raceDist - e.data.rd) > B.reach || SR.dist(e.x, e.z, t.x, t.z) > B.reach + 1.5) return;
      /* arrived: wait out blinking invulnerability or a rescue bubble, then pester */
      if (t.rescue || t.fx.invuln > 0) { e.data.phase = 'wait'; return; }
      var res = SR.sim.applyHit(race, t, { kind: 'wobble', duration: B.wobble, source: owner(race, e), item: 'bees', entity: e });
      SR.sim.emit(race, 'itemsBeesArrive', { kart: t, source: owner(race, e), entity: e, result: res });
      if (res !== 'hit') { SR.sim.despawn(race, e, res === 'blocked' ? 'blocked' : 'lost'); return; }
      e.data.phase = 'pester'; e.data.left = B.wobble; e.hidden = true;
      e.ttl = Math.max(e.ttl, B.wobble + 0.5);
      e.x = t.x; e.z = t.z; e.y = t.y + 2.4;
    },
    onDespawn: function (race, e, reason) {
      /* swatted off the head: the wobble stops at once (statusEnd next step) */
      if (reason === 'swatted' && e.data.phase === 'pester') {
        var t = race.karts[e.data.target];
        if (t && t.fx.wobble > 0) t.fx.wobble = Math.min(t.fx.wobble, SR.DT * 0.5);
      }
    },
    hitWord: 'Bzzz!'
  });

  /* ================================================================ HONK */
  SR.entities.register('honkRing', {
    model: 'honk-ring', radius: 0, ttl: 0.45,
    init: function (race, e) { e.data.radius = 0.5; e.data.u = 0; e.scale = 0.5 / 3.5; },
    update: function (race, e) {
      var k = owner(race, e);
      if (k) { e.x = k.x; e.z = k.z; e.y = k.y; }
      var u = SR.clamp(e.age / 0.35, 0, 1);
      e.data.u = u;
      e.data.radius = 0.5 + (TUNE.honker.shove - 0.5) * (1 - (1 - u) * (1 - u));
      e.scale = e.data.radius / 3.5;
    }
  });

  function honk(race, k) {
    var H = TUNE.honker, victims = [], shoved = [], swatted = 0;
    SR.sim.kartsNear(race, k.x, k.z, H.shove, k).forEach(function (v) {
      var dx = v.x - k.x, dz = v.z - k.z, l = Math.sqrt(dx * dx + dz * dz);
      if (l < 1e-3) { dx = -Math.cos(k.heading); dz = Math.sin(k.heading); l = 1; }
      dx /= l; dz /= l;
      if (l <= H.spin) {
        var res = SR.sim.applyHit(race, v, { kind: 'spin', duration: H.spinTime, source: k, item: 'honker' });
        if (res === 'hit') { SR.sim.shove(race, v, dx * H.shoveNear, dz * H.shoveNear); victims.push(v); }
        else if (res !== 'ignored') { SR.sim.shove(race, v, dx * H.shoveFar, dz * H.shoveFar); shoved.push(v); }
      } else {
        SR.sim.shove(race, v, dx * H.shoveFar, dz * H.shoveFar); shoved.push(v);
      }
    });
    /* hostile berries, melons and bee swarms in range (incl. bees on the
     * honker's own head: they sit right above it) are swatted away */
    SR.sim.entitiesNear(race, k.x, k.z, H.swat, function (e) {
      return e.swattable && e.owner !== k.idx;
    }).forEach(function (e) {
      SR.sim.emit(race, 'itemsSwat', { kart: k, entity: e, item: e.item });
      SR.sim.despawn(race, e, 'swatted'); swatted++;
    });
    SR.sim.spawnEntity(race, 'honkRing', { x: k.x, y: k.y, z: k.z, owner: k.idx, item: 'honker' });
    SR.sim.emit(race, 'itemsHonk', { kart: k, x: k.x, z: k.z, radius: H.shove, victims: victims, shoved: shoved, swatted: swatted });
  }

  /* ================================================================ SODA */
  function sodaRam(race, rammer, victim) {
    var log = race.itemState.ram || (race.itemState.ram = {}), key = rammer.idx * 64 + victim.idx;
    if (log[key] != null && race.t - log[key] < 1.0) return;
    log[key] = race.t;
    var S = TUNE.soda;
    var res = SR.sim.applyHit(race, victim, { kind: 'spin', duration: S.ramSpin, source: rammer, item: 'soda' });
    if (res === 'hit' || res === 'immune') {
      /* bonk them aside: away from the rammer, mostly sideways */
      var dx = victim.x - rammer.x, dz = victim.z - rammer.z;
      var rx = -Math.cos(rammer.heading), rz = Math.sin(rammer.heading);
      var side = dx * rx + dz * rz >= 0 ? 1 : -1;
      var ix = rx * side + Math.sin(rammer.heading) * 0.4, iz = rz * side + Math.cos(rammer.heading) * 0.4;
      var l = Math.sqrt(ix * ix + iz * iz) || 1, f = res === 'hit' ? S.ramShove : S.ramShove * 0.5;
      SR.sim.shove(race, victim, ix / l * f, iz / l * f);
    }
    SR.sim.emit(race, 'itemsRam', { kart: rammer, victim: victim, result: res });
  }

  /* ================================================================ ICONS
   * icon(ctx, cx, cy, r, time): drawn in a 100 x 100 box centred on 0,0,
   * scaled so the art spans about 0.8 r around the centre. */
  var INK = '#2b1d14';
  function iconWrap(draw) {
    return function (ctx, x, y, r, time) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(r / 62, r / 62);                 /* art spans about 0.8 r */
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = INK; ctx.lineWidth = 6;
      draw(ctx, time || 0);
      ctx.restore();
    };
  }
  function circle(ctx, x, y, r, fill, stroke) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke !== false) ctx.stroke();
  }
  function shine(ctx, x, y, r) {
    ctx.save(); ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, -0.6, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  var ICONS = {
    berry: iconWrap(function (c) {
      /* leaf */
      c.beginPath(); c.moveTo(0, -30); c.quadraticCurveTo(18, -52, 36, -40); c.quadraticCurveTo(20, -24, 0, -30);
      c.fillStyle = '#51cf66'; c.fill(); c.stroke();
      [[-19, 12], [19, 12], [0, -16]].forEach(function (p) {
        circle(c, p[0], p[1], 22, '#8e3fd6');
        shine(c, p[0] - 8, p[1] - 8, 6);
      });
    }),
    melon: iconWrap(function (c) {
      c.save();
      c.beginPath(); c.ellipse(0, 4, 42, 38, 0, 0, Math.PI * 2); c.closePath();
      c.fillStyle = '#2f9e44'; c.fill();
      c.clip();
      c.strokeStyle = '#8ce99a'; c.lineWidth = 7;
      for (var i = -2; i <= 2; i++) {
        c.beginPath(); c.moveTo(i * 17, -40);
        c.bezierCurveTo(i * 17 + 10, -14, i * 17 - 10, 18, i * 17, 46); c.stroke();
      }
      c.restore();
      c.beginPath(); c.ellipse(0, 4, 42, 38, 0, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(0, -33); c.quadraticCurveTo(4, -46, 12, -48); c.lineWidth = 6; c.stroke();
      shine(c, -20, -14, 8);
    }),
    puddle: iconWrap(function (c, t) {
      c.beginPath();
      c.moveTo(-44, 18); c.bezierCurveTo(-50, 0, -30, -6, -18, 0);
      c.bezierCurveTo(-10, -14, 14, -14, 20, -2); c.bezierCurveTo(36, -8, 52, 8, 42, 22);
      c.bezierCurveTo(36, 40, 8, 38, -2, 34); c.bezierCurveTo(-20, 42, -40, 36, -44, 18); c.closePath();
      c.fillStyle = '#ff922b'; c.fill(); c.stroke();
      c.beginPath(); c.ellipse(-4, 16, 22, 9, -0.1, 0, Math.PI * 2); c.fillStyle = '#ffc078'; c.fill();
      /* a falling drop */
      var dy = -46 + (Math.sin(t * 3) * 0.5 + 0.5) * 6;
      c.beginPath(); c.moveTo(14, dy - 14); c.quadraticCurveTo(24, dy + 2, 14, dy + 6); c.quadraticCurveTo(4, dy + 2, 14, dy - 14);
      c.fillStyle = '#ff922b'; c.fill(); c.stroke();
      shine(c, -22, 8, 5);
    }),
    whoopee: iconWrap(function (c) {
      /* toot lines */
      c.lineWidth = 5;
      [[-44, -18, -36, -8], [-48, 4, -38, 4], [-44, 26, -36, 16]].forEach(function (s) {
        c.beginPath(); c.moveTo(s[0], s[1]); c.lineTo(s[2], s[3]); c.stroke();
      });
      c.lineWidth = 6;
      /* nozzle */
      c.beginPath(); c.moveTo(-30, -4); c.lineTo(-20, -9); c.lineTo(-20, 17); c.lineTo(-30, 12); c.closePath();
      c.fillStyle = '#e64980'; c.fill(); c.stroke();
      /* cushion */
      c.beginPath(); c.ellipse(12, 4, 34, 28, 0, 0, Math.PI * 2);
      c.fillStyle = '#f783ac'; c.fill(); c.stroke();
      c.beginPath(); c.ellipse(12, 4, 20, 14, 0, 0, Math.PI * 2); c.strokeStyle = '#e64980'; c.lineWidth = 4; c.stroke();
      shine(c, 0, -10, 6);
    }),
    soda: iconWrap(function (c, t) {
      /* foam */
      var w = Math.sin(t * 6) * 2;
      [[-10, -34, 10], [6, -40 + w, 12], [-2, -50 - w, 9], [16, -28, 8], [-18, -26, 8]].forEach(function (b) {
        circle(c, b[0], b[1], b[2], '#ffffff');
      });
      /* can */
      rrect(c, -22, -26, 44, 70, 9); c.fillStyle = '#e03131'; c.fill(); c.stroke();
      c.fillStyle = '#ffffff'; c.fillRect(-19, 0, 38, 14);
      c.beginPath(); c.moveTo(-22, 0); c.lineTo(22, 0); c.moveTo(-22, 14); c.lineTo(22, 14); c.lineWidth = 4; c.stroke();
      c.fillStyle = '#e03131';
      circle(c, 0, 7, 4, '#ffd43b', false);
      shine(c, -12, -14, 5);
    }),
    bubble: iconWrap(function (c, t) {
      var r = 40 + Math.sin(t * 4) * 1.5;
      circle(c, 0, 0, r, 'rgba(165,216,255,0.6)');
      c.save(); c.strokeStyle = 'rgba(255,255,255,0.95)'; c.lineWidth = 7;
      c.beginPath(); c.arc(0, 0, r - 11, Math.PI * 1.08, Math.PI * 1.45); c.stroke(); c.restore();
      circle(c, 16, 16, 5, 'rgba(255,255,255,0.9)', false);
      c.save(); c.strokeStyle = '#cc5de8'; c.lineWidth = 3;
      c.beginPath(); c.arc(0, 0, r - 4, 0.2, 1.1); c.stroke(); c.restore();
    }),
    bees: iconWrap(function (c, t) {
      function bee(x, y, s, flap) {
        c.save(); c.translate(x, y); c.scale(s, s);
        /* wings */
        c.fillStyle = 'rgba(231,245,255,0.95)';
        c.beginPath(); c.ellipse(-8, -22 - flap, 12, 17, -0.4, 0, Math.PI * 2); c.fill(); c.stroke();
        c.beginPath(); c.ellipse(10, -22 - flap, 12, 17, 0.4, 0, Math.PI * 2); c.fill(); c.stroke();
        /* body with stripes */
        c.save();
        c.beginPath(); c.ellipse(0, 0, 28, 20, 0, 0, Math.PI * 2); c.fillStyle = '#ffd43b'; c.fill(); c.clip();
        c.fillStyle = '#212529'; c.fillRect(-8, -22, 8, 44); c.fillRect(8, -22, 8, 44);
        c.restore();
        c.beginPath(); c.ellipse(0, 0, 28, 20, 0, 0, Math.PI * 2); c.stroke();
        /* stinger and eye */
        c.beginPath(); c.moveTo(-28, -3); c.lineTo(-38, 0); c.lineTo(-28, 4); c.fillStyle = INK; c.fill();
        circle(c, 18, -5, 4, INK, false);
        c.restore();
      }
      var f = Math.sin(t * 20) * 2;
      bee(26, -24, 0.55, -f);
      bee(-6, 12, 1, f);
    }),
    honker: iconWrap(function (c) {
      c.translate(-6, 0); c.scale(0.82, 0.82);      /* the widest drawing: keep it in the box */
      /* sound lines */
      c.lineWidth = 5;
      c.beginPath(); c.arc(38, 0, 16, -0.7, 0.7); c.stroke();
      c.beginPath(); c.arc(38, 0, 28, -0.6, 0.6); c.stroke();
      c.lineWidth = 6;
      /* brass bell + tube */
      c.beginPath(); c.moveTo(-14, -7); c.lineTo(14, -7); c.lineTo(36, -30); c.lineTo(36, 30); c.lineTo(14, 7); c.lineTo(-14, 7); c.closePath();
      c.fillStyle = '#fcc419'; c.fill(); c.stroke();
      c.beginPath(); c.ellipse(36, 0, 6, 30, 0, 0, Math.PI * 2); c.fillStyle = '#f08c00'; c.fill(); c.stroke();
      /* red rubber bulb */
      circle(c, -30, 0, 22, '#fa5252');
      shine(c, -36, -9, 6);
    })
  };

  /* ================================================================ GADGETS
   * table: base roulette weight per position 1st..8th (rollItem scales
   * other pack sizes onto these 8). Leaders: puddle, whoopee, berry,
   * bubble. Middle: all. Back: soda, melon, bees. The leader can never
   * roll bees (weight 0). def.odds(race, kart, pos) = table[pos] times a
   * per-class factor (CLASS_ODDS): on chill fewer berries and traps and more
   * bubbles, so a 7-year-old's pack is not a pinball machine. */
  var CLASS_ODDS = {
    chill: { berry: 0.7, puddle: 0.75, whoopee: 0.85, honker: 0.8, bubble: 1.6, soda: 1.2 }
  };
  SR.items.register('berry', {
    name: 'Berry Blast', short: 'Berries', desc: 'Three berries, straight ahead!',
    uses: 3, cooldown: 0.25, aiHint: 'shoot-ahead', model: 'berry', color: [0.56, 0.25, 0.84],
    table: [6, 6, 6, 5, 5, 4, 3, 2],
    target: function (race, k) { return berryLock(race, k) || racerAhead(race, k); },
    use: function (race, k) {
      var B = TUNE.berry, h = k.heading, lock = berryLock(race, k);
      var v = Math.max(k.vf, 0) + B.speed;
      if (lock) {
        /* lead the target a little and aim within the assist cone */
        var d = SR.dist(k.x, k.z, lock.x, lock.z), tt = d / v;
        var want = Math.atan2(lock.x + lock.vx * tt - k.x, lock.z + lock.vz * tt - k.z);
        h = k.heading + SR.clamp(SR.angleDiff(k.heading, want), -B.assistAngle * 1.3, B.assistAngle * 1.3);
      }
      var fx = Math.sin(h), fz = Math.cos(h), front = k.R + 1.4;
      var e = SR.sim.spawnEntity(race, 'berryShot', {
        x: k.x + Math.sin(k.heading) * front, z: k.z + Math.cos(k.heading) * front, y: B.y + k.y,
        vx: fx * v, vz: fz * v, heading: h, owner: k.idx, item: 'berry'
      });
      SR.sim.emit(race, 'itemsFire', { kart: k, item: 'berry', entity: e, target: lock });
    },
    hitWord: 'Splat!', icon: ICONS.berry
  });

  SR.items.register('melon', {
    name: 'Melon Mortar', short: 'Melon', desc: 'Lob a melon at the racer ahead!',
    uses: 1, cooldown: 0.3, aiHint: 'lob-ahead', model: 'melon', color: [0.18, 0.62, 0.27],
    table: [0, 1, 2, 3, 4, 5, 6, 6],
    target: function (race, k) { return racerAhead(race, k); },
    use: function (race, k) {
      var M = TUNE.melon, t = racerAhead(race, k), tx, tz, flight;
      var y0 = k.y + 1.8;
      if (t) {
        var dist = SR.dist(k.x, k.z, t.x, t.z);
        flight = SR.clamp(M.minFlight + dist * M.perMetre, M.minFlight, M.maxFlight);
        tx = t.x + t.vx * flight; tz = t.z + t.vz * flight;
      } else {
        flight = M.minFlight + M.noTargetAhead * M.perMetre;
        var p = race.track.pointAt(SR.mod(k.d + M.noTargetAhead, race.track.length), k.lat * 0.5, tmpP);
        tx = p.x; tz = p.z;
      }
      var g = M.gravity, vy = g * flight / 2 - y0 / flight;
      var e = SR.sim.spawnEntity(race, 'melonLob', {
        x: k.x, y: y0, z: k.z, vx: (tx - k.x) / flight, vz: (tz - k.z) / flight, vy: vy,
        heading: k.heading, owner: k.idx, item: 'melon', target: t ? t.idx : -1, flight: flight, landX: tx, landZ: tz
      });
      e.data.mark = SR.sim.spawnEntity(race, 'melonMark', { x: tx, y: 0, z: tz, owner: k.idx, item: 'melon', ttl: flight + 2 });
      SR.sim.emit(race, 'itemsFire', { kart: k, item: 'melon', entity: e, target: t });
    },
    hitWord: 'Squish!', icon: ICONS.melon
  });

  SR.items.register('puddle', {
    name: 'Juice Puddle', short: 'Puddle', desc: 'Drop a slippery puddle behind you!',
    uses: 1, cooldown: 0.3, aiHint: 'drop-behind', model: 'puddle', color: [1, 0.57, 0.17],
    table: [6, 5, 4, 3, 2, 1, 1, 0],
    use: function (race, k) { dropTrap(race, k, 'juicePuddle', 'puddle'); },
    hitWord: 'Whoa!', useWord: 'Plop!', icon: ICONS.puddle
  });

  SR.items.register('whoopee', {
    name: 'Whoopee Cushion', short: 'Toot', desc: 'Whoever sits on it goes flying!',
    uses: 1, cooldown: 0.3, aiHint: 'drop-behind', model: 'whoopee', color: [0.97, 0.51, 0.67],
    table: [7, 6, 5, 4, 3, 2, 1, 1],
    use: function (race, k) { dropTrap(race, k, 'whoopeeCushion', 'whoopee'); },
    hitWord: 'Toot!', icon: ICONS.whoopee
  });

  SR.items.register('soda', {
    name: 'Fizzy Soda', short: 'Soda', desc: 'Foamy rocket boost!',
    uses: 1, cooldown: 0.3, aiHint: 'boost', model: null, color: [0.88, 0.19, 0.19],
    table: [0, 1, 2, 4, 5, 7, 8, 9],
    use: function (race, k) {
      SR.sim.giveBoost(race, k, TUNE.soda.time, { power: TUNE.soda.power, source: 'soda', ram: true, ignoreGrass: true, onRam: sodaRam });
    },
    useWord: 'Fizz!', icon: ICONS.soda
  });

  SR.items.register('bubble', {
    name: 'Bubble Shield', short: 'Bubble', desc: 'Blocks one hit!',
    uses: 1, cooldown: 0.3, aiHint: 'defend', model: 'bubble', color: [0.55, 0.78, 1],
    table: [7, 6, 5, 4, 3, 2, 2, 1],
    use: function (race, k) { SR.sim.giveShield(race, k, TUNE.bubble.time); },
    useWord: 'Bloop!', icon: ICONS.bubble
  });

  SR.items.register('bees', {
    name: 'Bee Buddies', short: 'Bees', desc: 'Bees chase the leader!',
    uses: 1, cooldown: 0.3, aiHint: 'target-leader', model: 'bee', color: [1, 0.83, 0.23],
    table: [0, 0, 1, 1, 2, 3, 4, 4],
    target: function (race, k) { return leaderOfOthers(race, k); },
    use: function (race, k) {
      var t = leaderOfOthers(race, k);
      if (!t) return false;                                      /* nobody left to pester: keep it */
      var e = SR.sim.spawnEntity(race, 'beeSwarm', {
        x: k.x, y: TUNE.bees.y, z: k.z, heading: k.heading, owner: k.idx, item: 'bees', target: t.idx, rd: k.raceDist
      });
      SR.sim.emit(race, 'itemsFire', { kart: k, item: 'bees', entity: e, target: t });
    },
    hitWord: 'Bzzz!', useWord: 'Go bees!', icon: ICONS.bees
  });

  SR.items.register('honker', {
    name: 'Giant Honker', short: 'HONK', desc: 'A giant HONK pushes everyone away!',
    uses: 1, cooldown: 0.3, aiHint: 'burst-near', model: 'honk-ring', color: [0.99, 0.77, 0.1],
    table: [1, 2, 3, 3, 3, 3, 3, 3],
    target: function (race, k) {
      var near = SR.sim.kartsNear(race, k.x, k.z, TUNE.honker.spin, k), best = null, bd = Infinity;
      near.forEach(function (o) { var d = SR.dist2(k.x, k.z, o.x, o.z); if (d < bd) { bd = d; best = o; } });
      return best;
    },
    use: function (race, k) { honk(race, k); },
    hitWord: 'Eek!', useWord: 'HONK!', icon: ICONS.honker
  });

  SR.ITEM_IDS.forEach(function (id) {
    var def = SR.items.get(id);
    if (!def || !def.table) return;
    def.odds = function (race, kart, pos) {
      var w = def.table[SR.clamp(pos | 0, 0, 7)] || 0, cm = race && race.cls && CLASS_ODDS[race.cls.id];
      return cm && cm[id] != null ? w * cm[id] : w;
    };
  });

  /* ---------------------------------------------------------------------
   * Default look for the melon landing marker: a pulsing red ring on the
   * ground (sprites only, no mesh). Registered only if nobody else has;
   * models.js loads later and may replace it with SR.models.register. */
  if (!SR.models.has('melon-target')) {
    SR.models.register('melon-target', {
      shadow: false, outline: false, flat: true,
      draw: function (G, e, pose, parts, ctx) {
        var u = (e.data && e.data.u) || 0, r = (e.data && e.data.radius) || 5;
        var pulse = 0.5 + 0.5 * Math.sin(((ctx && ctx.time) || 0) * 12);
        G.sprite({ x: pose.x, y: 0.08, z: pose.z, size: r * 2, tex: 'ring', ground: true, color: [1, 0.25, 0.3], alpha: 0.55 + 0.35 * pulse });
        G.sprite({ x: pose.x, y: 0.07, z: pose.z, size: r * 2 * (1 - 0.75 * u), tex: 'circle', ground: true, color: [1, 0.4, 0.35], alpha: 0.25 + 0.25 * u });
        return true;
      }
    });
  }
})();
