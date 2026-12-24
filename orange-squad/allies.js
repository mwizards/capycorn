/* ORANGE SQUAD — allies.js (Allies lane: helper towers, build pads, rescued friends; with bot.js). DOM-free.

   TOWER DEF  SQ.towers.register(id, {name, sprite, cost, upCost, maxLevel, range, rate (shots/s, 0 = none),
              weapon (SQ.weapons id, for sounds), shot (item.sheet frame), damage, speed, count, splash, lob (true =
              arc, ignores walls), flight, minRange, aura (radius), slow (speed multiplier inside the aura),
              levels: {2:{...overrides}}, update(state, s, dt) -> true to replace the default targeting})
              A tower is a structure {type:'tower', tower:<id>, level, cd, aim, kick, pad, vars{tgt, pop, lvl,
              chilled, shots}}. Build pads are map objects {type:'pad', x,y, tower:<id>, cost?, upCost?}: a hero
              standing on one for buildTime (1 s) with enough oranges builds it; leaving and coming back upgrades
              it once (the pad logic itself lives in sim.js: it charges once per build, never twice).
   THE THREE TOWERS (one upgrade each, clearly stronger AND visibly different: bigger, gold glow, star badge)
     snacker  8 / up 10   steady orange thrower. Picks thieves first, then whoever is closest to the palace.
                          Level 2: two oranges side by side, faster, further.
     chill    10 / up 12  no shots: invaders inside its frosty ring move at half speed (the boss less so).
                          Level 2: a much wider ring and a deeper chill.
     mortar   14 / up 16  slow melon lobs with a splash, aimed at the biggest bunch of invaders; cannot hit
                          anything closer than 1.6 tiles. Level 2: two melons per volley, bigger splash.
   FRIEND DEF SQ.friends.register(id, {name, sprite, speed, range, rate, damage, shotSpeed, shot (item.sheet frame),
              shotScale, radius, fetch (fetches loose oranges), update(state, f, dt) -> true to replace the default})
              Friends come out of cages (map object {type:'cage', friend:'momo'}), cheer (hop for joy) when freed,
              then follow a hero's trail in a line and throw oranges. They can never be lost: a friend that falls
              behind or gets stuck hops straight back to its leader. In a game with a human player, friends always
              follow a HUMAN hero (a friend freed by the AI buddy joins the child's line); with two humans the
              lines are kept balanced.
     momo     throws fast (small tangerines, short range)
     pip      throws far (big oranges, long range, slow)
     coincat  every so often, when it is calm, scampers off to fetch a loose orange and drops it at your feet
   Friend memory lives in f.vars {cheerT, fetchId, carry, fetchCd, fetchT, tgt}.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m, MAP = SQ.map, MASK = SQ.MASK, DT = SQ.DT;
  var NEAR = [];

  // ================================================================= towers
  function palaceOf(state) { return SQ.sim.palace(state); }

  // pick what a tower shoots at. Straight throwers: thieves first, then invaders winding up on a hero, then the
  // one closest to the palace (or simply the closest). Lobbers: the biggest bunch.
  function towerTarget(state, s, st, exclude) {
    var range = st.range || 5, near = SQ.sim.enemiesNear(state, s.x, s.y, range + 0.4, NEAR), pal = palaceOf(state);
    var best = null, bs = Infinity, V = s.vars, minR = st.minRange || 0;
    for (var i = 0; i < near.length; i++) {
      var e = near[i];
      if (e.dizzy || e.dead || e.spawnT > 0.3 || e === exclude) continue;
      var d = m.dist(s.x, s.y, e.x, e.y);
      if (d > range + e.r || d < minR) continue;
      if (!st.lob && !MAP.los(state.map, s.x, s.y, e.x, e.y, MASK.HSHOT)) continue;
      var sc = d;
      if (pal) sc = d * 0.4 + m.dist(pal.x, pal.y, e.x, e.y) * 0.6;
      if (e.carry > 0) sc -= 100;
      if (e.mode === 'windup') sc -= 3;
      if (st.lob) {
        var bunch = 0, sp = (st.splash || 1) + 0.3;
        for (var k = 0; k < near.length; k++) { var o = near[k]; if (o !== e && !o.dizzy && m.dist2(o.x, o.y, e.x, e.y) <= sp * sp) bunch++; }
        sc -= bunch * 2.5;
        if (exclude && m.dist(exclude.x, exclude.y, e.x, e.y) < sp) sc += 6; // a second melon goes somewhere else
      }
      if (e.id === V.tgt) sc -= 1.2;
      if (sc < bs) { bs = sc; best = e; }
    }
    return best;
  }

  function towerUpdate(state, s, dt) {
    var st = SQ.sim.towerStats(s), V = s.vars, i;
    if (V.lvl !== s.level) { V.lvl = s.level; V.pop = state.t; } // drives the boing when built / upgraded
    if (st.aura) {
      var near = SQ.sim.enemiesNear(state, s.x, s.y, st.aura, NEAR);
      for (i = 0; i < near.length; i++) {
        var e = near[i];
        if (e.dizzy || e.dead) continue;
        var want = e.boss ? Math.max(st.slow || 0.5, 0.72) : (st.slow || 0.5);
        e.slowMul = e.slowT > 0 ? Math.min(e.slowMul, want) : want;
        e.slowT = Math.max(e.slowT, 0.3);
        V.chilled = (V.chilled || 0) + dt;
      }
    }
    if (!st.rate) return true;
    s.cd -= dt;
    if (s.cd > 0) return true;
    var tgt = towerTarget(state, s, st, null);
    if (!tgt) { s.cd = 0.15; V.tgt = 0; return true; }
    V.tgt = tgt.id;
    var count = st.count || 1, w = SQ.weapons.get(st.weapon || 'orange') || {}, scale = st.scale || 1;
    var a = Math.atan2(tgt.y - s.y, tgt.x - s.x);
    s.aim = a;
    var second = count > 1 && st.lob ? towerTarget(state, s, st, tgt) : null;
    for (var k = 0; k < count; k++) {
      var t = k === 1 && second ? second : tgt;
      var d = m.dist(s.x, s.y, t.x, t.y);
      if (st.lob) {
        var fl = st.flight || 1, ox = 0, oy = 0;
        if (k === 1 && !second) { ox = Math.cos(a + Math.PI / 2) * 0.7; oy = Math.sin(a + Math.PI / 2) * 0.7; }
        SQ.sim.spawnProjectile(state, { team: 'hero', owner: s.id, ownerKind: 'tower', weapon: w.id || st.weapon, sprite: st.shot || 'melon',
          mode: 'lob', x: s.x, y: s.y, z: 1.0, angle: a, speed: st.speed || 8, dmg: st.damage || 2, r: 0.26 * scale,
          splash: st.splash || 1.2, splashDmg: st.damage || 2, tx: t.x + (t.vx || 0) * fl * 0.6 + ox, ty: t.y + (t.vy || 0) * fl * 0.6 + oy,
          flight: fl, knock: 2, scale: scale, level: s.level });
      } else {
        var sp = st.speed || 10, tt = d / sp, ax = t.x + (t.vx || 0) * tt * 0.5, ay = t.y + (t.vy || 0) * tt * 0.5;
        var aa = Math.atan2(ay - s.y, ax - s.x), lane = count > 1 ? (k - (count - 1) / 2) * 0.32 : 0;
        SQ.sim.spawnProjectile(state, { team: 'hero', owner: s.id, ownerKind: 'tower', weapon: w.id || st.weapon, sprite: st.shot || 'orange',
          mode: 'straight', x: s.x - Math.sin(aa) * lane + Math.cos(aa) * 0.3, y: s.y + Math.cos(aa) * lane + Math.sin(aa) * 0.3, z: 0.9,
          angle: aa, speed: sp, range: (st.range || 5) + 0.8, dmg: st.damage || 1, r: 0.16 * scale, knock: 1.2, scale: scale, level: s.level });
      }
    }
    V.shots = (V.shots || 0) + count;
    s.cd = 1 / st.rate;
    s.kick = 1;
    SQ.sim.emit(state, 'shoot', { shooter: s, team: 'hero', weapon: w.id || st.weapon || 'orange', x: s.x, y: s.y, angle: a, level: s.level, count: count });
    return true;
  }

  SQ.towers.register('snacker', {
    name: 'Snacker', sprite: 'tower.snacker', cost: 8, upCost: 10, maxLevel: 2,
    range: 5.6, rate: 1.5, weapon: 'orange', shot: 'orange', damage: 1, speed: 10, count: 1, scale: 1,
    levels: { 2: { range: 6.6, rate: 2.0, damage: 1.25, count: 2, scale: 1.2 } },
    update: towerUpdate
  });
  SQ.towers.register('chill', {
    name: 'Chill Capy', sprite: 'tower.chill', cost: 10, upCost: 12, maxLevel: 2,
    range: 0, rate: 0, aura: 3, slow: 0.5,
    levels: { 2: { aura: 4.3, slow: 0.33 } },
    update: towerUpdate
  });
  SQ.towers.register('mortar', {
    name: 'Melon Mortar', sprite: 'tower.mortar', cost: 14, upCost: 16, maxLevel: 2,
    range: 7.5, minRange: 1.6, rate: 0.5, weapon: 'lobber', shot: 'melon', damage: 2, splash: 1.3, lob: true, flight: 1.0, speed: 8, count: 1, scale: 1,
    levels: { 2: { range: 8.5, rate: 0.62, damage: 2.6, splash: 1.75, count: 2, scale: 1.15 } },
    update: towerUpdate
  });

  // ================================================================= friends
  function humans(state) {
    var out = [];
    if (state.config.demo) return out;
    for (var i = 0; i < state.heroes.length; i++) if (!state.heroes[i].ai) out.push(i);
    return out;
  }
  // a freed friend follows a human hero; with two humans the lines stay balanced (never more than one apart)
  function pickLeader(state, f) {
    var pool = humans(state), i;
    if (!pool.length) { if (!state.heroes[f.leader]) f.leader = 0; return; }
    var count = {};
    for (i = 0; i < state.friends.length; i++) { var o = state.friends[i]; count[o.leader] = (count[o.leader] || 0) + 1; }
    var cur = f.leader, inPool = pool.indexOf(cur) >= 0, best = pool[0];
    for (i = 1; i < pool.length; i++) if ((count[pool[i]] || 0) < (count[best] || 0)) best = pool[i];
    var lead = cur;
    if (!inPool) lead = best;
    else if ((count[cur] || 0) - (count[best] || 0) >= 2) lead = best;
    if (lead !== cur) {
      f.leader = lead;
      SQ.sim.emit(state, 'friendJoin', { friend: f, leader: lead });
    }
  }

  function moveFriend(state, f, tx, ty, sp, dt) {
    var dx = tx - f.x, dy = ty - f.y, dl = Math.sqrt(dx * dx + dy * dy);
    if (dl <= 0.15) { f.vx = f.vy = 0; f.anim = 'idle'; return dl; }
    var v = Math.min(sp, dl * 6), dirx = dx / dl, diry = dy / dl;
    // around a corner: follow the flow field when the straight line is blocked
    if (dl > 1.2 && !MAP.walkClear(state.map, f.x, f.y, tx, ty, f.r, MASK.HERO)) {
      var fld = MAP.fieldTo(state.map, tx, ty, MASK.HERO, 0.4), o = { x: 0, y: 0 };
      if (MAP.flow(state.map, fld, f.x, f.y, o) >= 0 && (o.x || o.y)) { dirx = o.x; diry = o.y; }
    }
    f.vx = dirx * v; f.vy = diry * v;
    var ox = f.x, oy = f.y;
    MAP.move(state.map, f, f.vx * dt, f.vy * dt, MASK.HERO);
    if (m.dist2(ox, oy, f.x, f.y) < (v * dt * 0.3) * (v * dt * 0.3) && dl > 1.2) f.stuckT += dt; else f.stuckT = Math.max(0, f.stuckT - dt);
    var fx = f.vx - f.vy; if (Math.abs(fx) > 0.1) f.face = fx > 0 ? 1 : -1;
    f.anim = 'run';
    return dl;
  }
  function hopTo(state, f, h) {
    var nw = MAP.nearestWalkable(state.map, h.x - Math.cos(h.moveAngle) * 0.8, h.y - Math.sin(h.moveAngle) * 0.8, MASK.HERO, 3) || { x: h.x, y: h.y };
    f.x = nw.x; f.y = nw.y; f.stuckT = 0; f.hop = 1;
    SQ.sim.emit(state, 'friendHop', { friend: f });
  }
  // the spot in the leader's line: walk back along the trail by slot * spacing
  function trailSpot(h, slot, out) {
    var want = slot * 0.85, acc = 0, px = h.x, py = h.y;
    out.x = h.x; out.y = h.y;
    for (var k = h.trail.length - 1; k >= 0; k--) {
      var p = h.trail[k], seg = m.dist(px, py, p.x, p.y);
      if (acc + seg >= want) { var t = (want - acc) / (seg || 1); out.x = px + (p.x - px) * t; out.y = py + (p.y - py) * t; return out; }
      acc += seg; px = p.x; py = p.y; out.x = px; out.y = py;
    }
    return out;
  }
  var SPOT = { x: 0, y: 0 };

  function friendThrow(state, f, d, h, dt) {
    f.fireCd -= dt;
    if (f.fireCd > 0) return;
    var range = d.range || 5, near = SQ.sim.enemiesNear(state, f.x, f.y, range + 0.3, NEAR), best = null, bs = Infinity, V = f.vars;
    for (var k = 0; k < near.length; k++) {
      var e = near[k];
      if (e.dizzy || e.spawnT > 0.3) continue;
      var dd = m.dist(f.x, f.y, e.x, e.y);
      if (dd > range + e.r) continue;
      var sc = dd;
      if (e.tgt && e.tgt.k === 'hero' && e.tgt.i === f.leader) sc -= 2;   // protect my leader first
      if (e.carry > 0) sc -= 4;
      if (e.id === V.tgt) sc -= 0.8;
      if (sc < bs && MAP.los(state.map, f.x, f.y, e.x, e.y, MASK.HSHOT)) { bs = sc; best = e; }
    }
    if (!best) { f.fireCd = 0.2; V.tgt = 0; return; }
    V.tgt = best.id;
    var sp = d.shotSpeed || 9, tt = m.dist(f.x, f.y, best.x, best.y) / sp;
    var a = Math.atan2(best.y + (best.vy || 0) * tt * 0.5 - f.y, best.x + (best.vx || 0) * tt * 0.5 - f.x);
    SQ.sim.spawnProjectile(state, { team: 'hero', owner: f.id, ownerKind: 'friend', weapon: 'orange', sprite: d.shot || 'orange',
      x: f.x, y: f.y, z: 0.4, angle: a, speed: sp, range: range + 0.5, dmg: d.damage || 1, r: 0.14 * (d.shotScale || 1), knock: 1, scale: 0.8 * (d.shotScale || 1) });
    f.fireCd = 1 / (d.rate || 0.9);
    V.shots = (V.shots || 0) + 1;
    var fxs = Math.cos(a) - Math.sin(a); if (Math.abs(fxs) > 0.05) f.face = fxs > 0 ? 1 : -1;
    SQ.sim.emit(state, 'shoot', { shooter: f, team: 'hero', weapon: 'orange', x: f.x, y: f.y, angle: a, level: 1, count: 1 });
  }

  function calmAround(state, h, r) {
    var near = SQ.sim.enemiesNear(state, h.x, h.y, r, NEAR);
    for (var i = 0; i < near.length; i++) if (!near[i].dizzy) return false;
    return true;
  }
  function findPickup(state, id) {
    for (var i = 0; i < state.pickups.length; i++) if (state.pickups[i].id === id) return state.pickups[i];
    return null;
  }
  // coincat: fetch a loose orange and drop it at the leader's feet. Returns true while it is busy fetching.
  function fetchUpdate(state, f, d, h, dt) {
    var V = f.vars, sp = (d.speed || 4.8) * 1.3;
    if (V.carry > 0) {
      var dl = moveFriend(state, f, h.x, h.y, sp, dt);
      if (dl < 1.0 || state.t - V.fetchT > 9) {
        var p = SQ.sim.spawnPickup(state, 'orange', f.x, f.y, { life: SQ.tune.drops.orangeLife, value: V.carry });
        p.z = 0.5; p.vz = 2;
        V.carry = 0; V.fetchCd = state.t + 3; V.fetched = (V.fetched || 0) + 1;
        SQ.sim.say(state, f, 'Got one!', 4);
        return false;
      }
      if (f.stuckT > 1.5 || m.dist(f.x, f.y, h.x, h.y) > 12) hopTo(state, f, h);
      return true;
    }
    if (V.fetchId) {
      var pk = findPickup(state, V.fetchId);
      if (!pk || pk.dead || pk.attract >= 0 || state.t - V.fetchT > 5 || f.stuckT > 1.2 || !calmAround(state, h, 5)) { V.fetchId = 0; V.fetchCd = state.t + 2; return false; }
      if (moveFriend(state, f, pk.x, pk.y, sp, dt) < 0.4) {
        pk.dead = true; V.carry = pk.value || 1; V.fetchId = 0; V.fetchT = state.t; f.hop = 1;
      }
      return true;
    }
    if ((V.fetchCd || 0) > state.t || h.dizzy || h.hidden || !calmAround(state, h, 6)) return false;
    V.fetchCd = state.t + 0.5;
    var best = null, bd = Infinity;
    for (var i = 0; i < state.pickups.length; i++) {
      var q = state.pickups[i];
      if (q.dead || q.type !== 'orange' || q.z > 0.05 || q.attract >= 0) continue;
      var dh = m.dist(h.x, h.y, q.x, q.y);
      if (dh < 2.2 || dh > 8) continue;
      if (!MAP.walkClear(state.map, f.x, f.y, q.x, q.y, f.r, MASK.HERO)) continue;
      var df = m.dist(f.x, f.y, q.x, q.y);
      if (df < bd) { bd = df; best = q; }
    }
    if (best) { V.fetchId = best.id; V.fetchT = state.t; SQ.sim.say(state, f, 'Mine!', 5); return true; }
    return false;
  }

  function friendUpdate(state, f, dt) {
    var d = SQ.friends.get(f.type) || {}, V = f.vars || (f.vars = {});
    if (V.cheerT == null) V.cheerT = 1.4;   // just freed: hop for joy
    if ((V.leadT || 0) <= state.t) { V.leadT = state.t + 0.5; pickLeader(state, f); }
    var h = state.heroes[f.leader] || state.heroes[0];
    f.hop = Math.max(0, f.hop - dt * 3);
    var won = state.result && state.result.win;
    if (V.cheerT > 0 || won) {
      V.cheerT -= dt; f.vx = f.vy = 0; f.anim = 'cheer';
      if (f.hop <= 0.02) f.hop = 1;
      return true;
    }
    if (d.fetch && fetchUpdate(state, f, d, h, dt)) { friendThrow(state, f, d, h, dt); return true; }
    var sp = Math.max(d.speed || 4.6, h.speedNow * 1.15), tx, ty;
    if (h.dizzy || h.hidden) {
      // gather round a dizzy or hiding leader (a little ring, outside any den)
      var a = f.slot * 2.1 + 0.6;
      tx = h.x + Math.cos(a) * 1.5; ty = h.y + Math.sin(a) * 1.5;
    } else { trailSpot(h, f.slot, SPOT); tx = SPOT.x; ty = SPOT.y; }
    if (m.dist(f.x, f.y, h.x, h.y) > 7 + f.slot * 0.85 || f.stuckT > 1.5) hopTo(state, f, h);   // never lost
    else moveFriend(state, f, tx, ty, sp, dt);
    friendThrow(state, f, d, h, dt);
    return true;
  }

  SQ.friends.register('momo', { name: 'Momo', sprite: 'friend.momo', speed: 4.8, range: 4.6, rate: 2.0, damage: 0.55,
    shotSpeed: 10, shot: 'tangerine', shotScale: 0.8, update: friendUpdate });
  SQ.friends.register('pip', { name: 'Pip', sprite: 'friend.pip', speed: 4.6, range: 8, rate: 0.75, damage: 1.4,
    shotSpeed: 12.5, shot: 'orange', shotScale: 1.15, update: friendUpdate });
  SQ.friends.register('coincat', { name: 'Coin Cat', sprite: 'friend.coincat', speed: 5.2, range: 5.5, rate: 0.9, damage: 0.9,
    shotSpeed: 9.5, shot: 'orange', fetch: true, update: friendUpdate });

  SQ.allies = { towerUpdate: towerUpdate, towerTarget: towerTarget, friendUpdate: friendUpdate, pickLeader: pickLeader };

  // ================================================================= drawing (browser only: SQ.iso is touched inside the bodies)
  var R = SQ.render = SQ.render || {};
  (R.drawStructure = R.drawStructure || {}).tower = function (state, s, Rr) {
    var I = SQ.iso, st = SQ.sim.towerStats(s), lvl = s.level || 1, V = s.vars || {};
    var age = state.t - (V.pop == null ? -9 : V.pop);
    var pop = age < 0.7 ? 1 + Math.sin(age * 15) * 0.38 * (1 - age / 0.7) : 1;
    var kick = s.kick || 0, big = lvl >= 2 ? 1.16 : 1;
    if (st.aura) {
      I.groundCircle(s.x, s.y, st.aura, { color: lvl >= 2 ? '#8fe8ff' : '#b8f0ff', alpha: 0.75, fill: lvl >= 2 ? 0.16 : 0.1, width: lvl >= 2 ? 4 : 3, dash: true });
    }
    var aimS = s.aim != null ? m.screenAngle(s.aim) : 0;
    I.sprite(s.sprite || ('tower.' + s.tower), s.x, s.y, 0, { anim: 'idle', scale: big, sx: (1 + kick * 0.07) / Math.sqrt(pop), sy: pop * (1 - kick * 0.08),
      flip: st.aura ? false : Math.cos(aimS) < 0, glow: lvl >= 2 ? '#ffd84a' : null, move: 0 });
    if (lvl >= 2) {
      var top = (Rr && Rr.top ? Rr.top(s.sprite || ('tower.' + s.tower)) : 90) * big;
      I.sprite('item.sheet', s.x, s.y, 0, { anim: 'star', layer: 'overlay', oy: -top - 6, scale: 0.55 + Math.sin(I.time * 4) * 0.04, shadow: false });
    }
    return true;
  };
  (R.drawFriend = R.drawFriend || {}).coincat = function (state, f, Rr, o) {
    if (f.vars && f.vars.carry > 0) SQ.iso.sprite('item.sheet', f.x, f.y, (f.z || 0) + 0.95, { anim: 'orange', scale: 0.6, depthBias: 0.01, shadow: false });
  };
})();
