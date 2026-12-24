/* ORANGE SQUAD — heroes.js (Heroes lane: heroes, weapons, specials, pickups, aim feel, co-op bonus). DOM-free.

   HERO DEF   SQ.heroes.register(id, {name, sprite, blaster, color, hearts, speed (tiles/s), accel, radius,
              fireRate (x), damage (x), shotScale (x), rollTime, rollSpeed, weapon, special, specials,
              + heroes-lane extras: rollInvuln (s), rollCd (s), signature ('bigSplash'|'rainbow': the melon-bomb
              flavour), trail (projectile look hint), feel (one line for menus/briefings)})
   WEAPON DEF SQ.weapons.register(id, {name, kind:'straight'|'lob'|'bounce', rate (shots/s), speed (tiles/s),
              range (tiles), damage, radius, count, fan (rad between pellets), spread (rad jitter),
              splash (radius), splashDamage, bounces, pierce, knock, sprite (item.sheet frame),
              temp (true = from crates), duration (s on brave; see SQ.tune.heroLane.crateTime), special,
              flight (lob seconds), levels: {2:{...absolute overrides}, 3:{...}},
              stats(st, hero, state) optional final tweak, fire(state, shooter, st, angle, aimPoint, team) optional,
              + heroes-lane look hints: trail ('juice'|'sparkle'|'rainbow'|'zest'|'melon'), icon (item.sheet frame
              for the HUD), color (CSS, for the HUD timer ring and effects), blurb (2-3 words)})
   PICKUP DEF SQ.pickups.register(id, {kind:'orange'|'heart'|'bomb'|'weapon'|'power'|'status'|'snack',
              frame (item.sheet frame), status ('shield'|'zoom'|'magnet'), value, life,
              canUse(state, hero, p), apply(state, hero, p) -> false keeps it on the ground})

   WHAT THIS LANE ADDS ON TOP OF THE CORE (all deterministic, all in the sim)
   - Homing 'seek' (projectile behaviour 'hero.shot'): a smart-aimed straight or bouncing shot curves gently toward
     its target (SQ.tune.heroLane.seekTurn per difficulty, rad/s) while the target stays inside a forward cone. Manual
     aim (mouse / right stick) is never bent: what you point at is what you get. The same behaviour applies a weapon's
     bounceFalloff (bouncer: each bounce keeps 75% of the damage).
   - Signature specials on the shared 'melonbomb' id: capy's bomb is wider and juicier (bigSplash); sparkle's flies
     faster on a rainbow streak and bursts into six star shards where it lands (rainbow, behaviour 'hero.rainbowBomb').
   - Weapon crates last longer on chill (SQ.tune.heroLane.crateTime); picking up the weapon you already hold adds
     time. hero.weaponMax holds the full time of the current crate weapon (for the HUD timer ring).
   - Team bonus: when BOTH heroes hit the same invader within 2 s, hits on it do +20% and its splat drops a bonus
     orange with a 'Team!' bubble. Keys on e.vars: hlHit0, hlHit1, hlTeam.
   - Drop table (SQ.tune.heroLane.drops): weapon crates and melon bombs from splats, generous on chill, with a
     'pity' counter so a crate always turns up after N splats without one; a heart when a hero is low.
     Memory on state.heroLane {crateDry, bombDry, heartDry, crates, bombs, hearts}.
   - Per-hero roll: invulnerability window and cooldown from the hero def (capy rolls heavier, sparkle snappier).
   - Look hints (presentation only, via the 'renderWorld' hook): projectiles carry p.vars.trail; sparkle leaves a
     glittering trail when she runs; zoom leaves little dust puffs.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m, T = SQ.tune;

  // ================================================================= tuning
  // Hero handling (shared defaults; each hero def overrides rollTime/rollSpeed/rollInvuln/rollCd)
  T.hero.rollInvuln = 0.38;   // a roll protects a touch longer than it moves (0.26 s), so a late roll still saves you
  T.hero.rollCd = 0.6;
  T.hero.hurtInvuln = 1.3;
  // Smart aim. lead: how much of the target's motion we aim ahead (1 = perfect intercept for a straight runner).
  // Measured against invaders strafing round the hero at 3.5 tiles/s (heroes.test.js 'aim feel'): without homing the
  // best lead is ~0.7 (75% of shots land); with the gentle homing below, lead 0.5 lands 99% on chill and brave and
  // 66-89% on wild (lead 1.0 overshoots: 81-95%).
  T.aim.lead = 0.5;
  T.aim.stick = 1.35;          // the current target wins unless another one is clearly nearer
  T.aim.stickAdd = 0.7;
  // Blaster levels: every level is visibly bigger and faster; level 3 fires two at a time (core). Kept modest so a
  // level-3 hero is a thrill (about 2.9x the damage per second) without flattening a wave on its own.
  var LV = T.levels;
  LV[1].dmg = 1; LV[1].rate = 1; LV[1].speed = 1; LV[1].size = 1;
  LV[2].dmg = 1.15; LV[2].rate = 1.12; LV[2].speed = 1.1; LV[2].size = 1.28;
  LV[3].dmg = 1.2; LV[3].rate = 1.2; LV[3].speed = 1.2; LV[3].size = 1.5; LV[3].twin = true;
  // Power-ups (durations are what the HUD rings use as "full")
  T.power.shield = 8; T.power.zoom = 8; T.power.zoomSpeed = 1.45; T.power.magnet = 12; T.power.magnetRange = 9; T.power.pickupRange = 1.7;
  // Revive: a hug from a little further away counts (kids rarely stand exactly on top of each other)
  T.revive.range = 1.4;

  var HL = T.heroLane = {
    // homing turn rate for smart-aimed shots (rad/s) and the cone it works in (rad either side of the flight line)
    seekTurn: { chill: 3.2, brave: 1.8, wild: 0.9 },
    seekCone: 1.0,
    // crate weapons last duration x this (brave = the def's duration)
    crateTime: { chill: 1.5, brave: 1, wild: 0.85 },
    crateStack: 1.75,          // picking up the same weapon again adds time, up to duration x this
    bombCap: 5,                // a hero carries at most this many melon bombs; extra bombs stay for the partner
    team: { window: 2.0, dmgMul: 1.2, oranges: 1 },
    drops: {
      // chance per splat (any invader that was hit at least once), then a guaranteed one after 'every' dry splats
      crate: { chill: 0.06, brave: 0.035, wild: 0.025 },
      crateEvery: { chill: 16, brave: 26, wild: 38 },
      bomb: { chill: 0.04, brave: 0.025, wild: 0.015 },
      bombEvery: { chill: 22, brave: 36, wild: 55 },   // only while some hero has fewer than 2 bombs
      heartEvery: { chill: 7, brave: 12, wild: 20 },   // only while some hero is at 1 heart and no heart is lying around
      life: 25
    }
  };

  // ================================================================= heroes
  SQ.heroes.register('capy', {
    name: 'Capy', sprite: 'hero.capy', blaster: 'blaster.capy', color: '#ff7a1a',
    hearts: 4, speed: 3.9, accel: 17, radius: 0.38,
    fireRate: 1, damage: 1.25, shotScale: 1.25,
    rollTime: 0.28, rollSpeed: 9.6, rollInvuln: 0.44, rollCd: 0.68,
    weapon: 'orange', special: 'melonbomb', specials: 2,
    signature: 'bigSplash', trail: 'juice', feel: 'Sturdy and splashy'
  });
  SQ.heroes.register('sparkle', {
    name: 'Sparkle', sprite: 'hero.sparkle', blaster: 'blaster.sparkle', color: '#c46bff',
    hearts: 3, speed: 4.7, accel: 30, radius: 0.34,
    fireRate: 1.32, damage: 0.95, shotScale: 0.95,
    rollTime: 0.24, rollSpeed: 11.8, rollInvuln: 0.36, rollCd: 0.5,
    weapon: 'orange', special: 'melonbomb', specials: 2,
    signature: 'rainbow', trail: 'sparkle', feel: 'Quick and sparkly'
  });

  // ================================================================= weapons
  // Every hero shot goes through heroFire: the default core firing, then this lane's tags (homing, look hints).
  function heroFire(state, shooter, st, angle, aimPoint, team) {
    var s2 = {}; for (var k in st) s2[k] = st[k];
    s2.fire = null;
    var n0 = state.projectiles.length;
    SQ.sim.fire(state, shooter, s2, angle, aimPoint, team);
    tagShots(state, shooter, st, n0);
  }
  function tagShots(state, shooter, st, n0) {
    var w = SQ.weapons.get(st.id) || {};
    var isHero = shooter && shooter.kind === 'hero';
    var hd = isHero ? (SQ.heroes.get(shooter.type) || {}) : {};
    var seekId = isHero && !shooter.aimManual && shooter.aimTarget ? shooter.aimTarget : 0;
    var batch = [];
    for (var i = n0; i < state.projectiles.length; i++) if (state.projectiles[i].owner === (shooter && shooter.id)) batch.push(state.projectiles[i]);
    // a fan keeps its spread: only the middle pellet(s) home in; twin lanes and single shots all home in
    var n = batch.length, fan = (st.count || 1) > 1, lo = fan ? Math.floor((n - 1) / 2) : 0, hi = fan ? Math.ceil((n - 1) / 2) : n - 1;
    for (i = 0; i < n; i++) {
      var p = batch[i];
      p.vars.trail = p.vars.trail || (hd.trail === 'sparkle' ? 'sparkle' : (w.trail || ''));
      var seek = seekId && i >= lo && i <= hi ? seekId : 0;
      if ((p.mode === 'straight' || p.mode === 'bounce') && !p.behave && (seek || (p.mode === 'bounce' && w.bounceFalloff))) {
        p.behave = 'hero.shot'; p.vars.tgt = seek; p.vars.b0 = p.bounces; p.vars.lb = p.bounces;
        if (p.mode === 'bounce' && w.bounceFalloff) p.vars.fall = w.bounceFalloff;
      }
    }
  }
  SQ.heroLane = { fire: heroFire, tag: tagShots };

  // orange: the trusty blaster. Steady rhythm, decent reach, unlimited.
  SQ.weapons.register('orange', {
    name: 'Orange', kind: 'straight', rate: 3.4, speed: 11.5, range: 6.6, damage: 1, radius: 0.17, knock: 1.6,
    sprite: 'orange', trail: 'juice', icon: 'orange', color: '#ff9f1a', blurb: 'Splat!', fire: heroFire
  });
  // triple: a close-range fan. Slower rhythm, three oranges a shot: wipes a crowd in your face.
  SQ.weapons.register('triple', {
    name: 'Triple', kind: 'straight', temp: true, duration: 12, rate: 2.8, speed: 11, range: 6.3, damage: 0.95, radius: 0.17,
    count: 3, fan: 0.18, knock: 1.4, sprite: 'orange', trail: 'juice', icon: 'orange', color: '#ffb53d', blurb: 'Three at once', fire: heroFire
  });
  // rapid: a hose of small tangerines. The best single-target melter; a little spray.
  SQ.weapons.register('rapid', {
    name: 'Rapid', kind: 'straight', temp: true, duration: 12, rate: 9, speed: 14, range: 7, damage: 0.55, radius: 0.13,
    spread: 0.06, knock: 0.55, sprite: 'tangerine', trail: 'zest', icon: 'tangerine', color: '#ff7a1a', blurb: 'Super fast', fire: heroFire
  });
  // lobber: slow heavy melons in an arc. Flies over walls, splashes groups, longest reach.
  SQ.weapons.register('lobber', {
    name: 'Lobber', kind: 'lob', temp: true, duration: 12, rate: 1.5, speed: 9, range: 7.6, damage: 2.6, radius: 0.26,
    splash: 1.35, splashDamage: 2.6, knock: 3, sprite: 'melon', trail: 'melon', icon: 'melon', color: '#5fcf4a', blurb: 'Over walls', fire: heroFire
  });
  // bouncer: lemons that ricochet off walls and hop on to the next invader in sight (3 bounces = up to 4 hits).
  // Each bounce keeps 75% of the punch (bounceFalloff), so a lemon is worth about 2.7 hits in a crowd, 1 on a loner.
  SQ.weapons.register('bouncer', {
    name: 'Bouncer', kind: 'bounce', temp: true, duration: 12, rate: 2.7, speed: 11, range: 8, damage: 1.15, radius: 0.18,
    bounces: 3, bounceFalloff: 0.75, knock: 1.2, sprite: 'lemon', trail: 'zest', icon: 'lemon', color: '#ffe14a', blurb: 'Boing boing', fire: heroFire
  });

  // melonbomb: the special. Shared id; each hero gives it a signature.
  SQ.weapons.register('melonbomb', {
    name: 'Melon bomb', kind: 'lob', special: true, damage: 5, splash: 2.3, splashDamage: 5, range: 6.5, flight: 0.72,
    radius: 0.35, sprite: 'melon', knock: 5, trail: 'melon', icon: 'bomb', color: '#5fcf4a', blurb: 'Big splash',
    fire: function (state, shooter, st, angle, aimPoint, team) {
      var s2 = {}; for (var k in st) s2[k] = st[k];
      s2.fire = null;
      var hd = shooter && shooter.kind === 'hero' ? (SQ.heroes.get(shooter.type) || {}) : {};
      var sig = hd.signature || '';
      if (sig === 'bigSplash') { s2.splash *= 1.25; s2.splashDmg *= 1.1; s2.knock = 6.5; }
      else if (sig === 'rainbow') { s2.flight = 0.5; s2.splash *= 0.95; }
      var n0 = state.projectiles.length;
      SQ.sim.fire(state, shooter, s2, angle, aimPoint, team);
      for (var i = n0; i < state.projectiles.length; i++) {
        var p = state.projectiles[i];
        if (p.owner !== shooter.id) continue;
        p.vars.sig = sig;
        p.vars.trail = sig === 'rainbow' ? 'rainbow' : 'juice';
        if (sig === 'rainbow') { p.behave = 'hero.rainbowBomb'; p.vars.shards = 6; }
      }
    }
  });

  // ---------------------------------------------------------------- projectile behaviours
  function findTargetById(state, id) {
    var L = state.enemies, i;
    for (i = 0; i < L.length; i++) if (L[i].id === id) return L[i];
    L = state.structures;
    for (i = 0; i < L.length; i++) if (L[i].id === id) return L[i];
    return null;
  }
  // every hero straight/bouncing shot that needs it: gentle homing for smart-aimed shots, damage falloff per bounce
  SQ.projectiles.register('hero.shot', {
    update: function (state, p, dt) {
      var v = p.vars;
      if (v.fall && p.bounces !== v.lb) { p.dmg *= Math.pow(v.fall, v.lb - p.bounces); v.lb = p.bounces; }
      if (!v.tgt) return false;
      if (p.bounces !== v.b0 || p.hit.length) { v.tgt = 0; return false; } // after the first hit or bounce it flies free
      var e = findTargetById(state, v.tgt);
      if (!e || e.dead || e.dizzy || e.sucked || (e.kind === 'structure' && !(e.hp > 0))) { v.tgt = 0; return false; }
      var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      if (sp < 1e-6) return false;
      var cur = Math.atan2(p.vy, p.vx), want = Math.atan2(e.y - p.y, e.x - p.x), d = m.angDiff(cur, want);
      if (Math.abs(d) > HL.seekCone) { v.tgt = 0; return false; }   // passed it: let it fly on
      var rate = HL.seekTurn[state.diff.id];
      if (rate == null) rate = 2;
      if (!(rate > 0)) { v.tgt = 0; return false; }
      var turn = rate * dt;
      var na = cur + Math.max(-turn, Math.min(turn, d));
      p.vx = Math.cos(na) * sp; p.vy = Math.sin(na) * sp;
      return false;
    }
  });
  // sparkle's rainbow melon: lands like any melon bomb and bursts into star shards
  SQ.projectiles.register('hero.rainbowBomb', {
    update: function (state, p, dt) {
      var v = p.vars;
      if (v.burst || p.mode !== 'lob' || p.age < p.flight - 1e-9) return false;
      v.burst = 1;
      var n = v.shards || 6, a0 = (p.id % 7) * 0.37;
      // the shards fly past the splash: invaders the splash is about to hit are already 'hit' for them, and each shard
      // picks one of the nearest stragglers just outside it (left-over shards fan out evenly)
      var splashR = p.splash || 0, skip = [], cands = [], near = SQ.sim.enemiesNear(state, p.tx, p.ty, splashR + 3.4, []), q;
      for (q = 0; q < near.length; q++) {
        var en = near[q], dd = m.dist(en.x, en.y, p.tx, p.ty);
        if (dd <= splashR + en.r) skip.push(en.id);
        else if (!en.dizzy && en.spawnT <= 0.25 && dd <= splashR + 3.0) cands.push([dd, en]);
      }
      cands.sort(function (a, b) { return a[0] - b[0] || a[1].id - b[1].id; });
      for (var k = 0; k < n; k++) {
        var ang = a0 + k * Math.PI * 2 / n;
        if (k < cands.length) ang = Math.atan2(cands[k][1].y - p.ty, cands[k][1].x - p.tx);
        var s = SQ.sim.spawnProjectile(state, { team: p.team, owner: p.owner, ownerKind: p.ownerKind, heroIdx: p.heroIdx,
          weapon: 'melonbomb', sprite: 'star', mode: 'straight', x: p.tx, y: p.ty, z: 0.45, angle: ang,
          speed: 8.5, range: splashR + 3.2, dmg: Math.max(1, p.splashDmg * 0.3), r: 0.2, knock: 2, scale: 1.1, level: 1 });
        s.vars.trail = 'rainbow';
        for (q = 0; q < skip.length; q++) s.hit.push(skip[q]);
      }
      return false;   // the core lands it and splashes
    }
  });

  // ================================================================= pickups
  SQ.pickups.register('orange', { kind: 'orange', frame: 'orange', value: 1 });
  SQ.pickups.register('heart', { kind: 'heart', frame: 'heart' });
  SQ.pickups.register('bomb', { kind: 'bomb', frame: 'bomb',
    canUse: function (state, h) { return h.specials < HL.bombCap; },
    apply: function (state, h) { h.specials = Math.min(HL.bombCap, h.specials + 1); }
  });
  SQ.pickups.register('weaponCrate', { kind: 'weapon', frame: 'weaponCrate',
    apply: function (state, h, p) {
      var w = SQ.weapons.get(p.weapon) || SQ.weapons.get('triple');
      if (!w) return false;
      var dur = (w.duration || 12) * (HL.crateTime[state.diff.id] || 1);
      if (h.weapon === w.id && h.weaponT > 0) h.weaponT = Math.min(h.weaponT + dur, dur * HL.crateStack);
      else { h.weapon = w.id; h.weaponT = dur; }
      h.weaponMax = Math.max(dur, h.weaponT);
      SQ.sim.emit(state, 'weaponGet', { hero: h, weapon: w.id });
      SQ.sim.say(state, h, 'Wow!', 2);
    }
  });
  SQ.pickups.register('power', { kind: 'power', frame: 'power' });
  SQ.pickups.register('shield', { kind: 'status', status: 'shield', frame: 'shield' });
  SQ.pickups.register('zoom', { kind: 'status', status: 'zoom', frame: 'zoom' });
  SQ.pickups.register('magnet', { kind: 'status', status: 'magnet', frame: 'magnet' });
  SQ.pickups.register('snack', { kind: 'snack', frame: 'star', noAttract: false });

  // ================================================================= hooks (sim side, deterministic)
  SQ.hooks.add('stateCreated', function (state) {
    state.heroLane = { crateDry: 0, bombDry: 0, heartDry: 0, crates: 0, bombs: 0, hearts: 0, team: 0 };
  });

  // per-hero roll window and cooldown
  SQ.events.on('heroRoll', function (pl) {
    var h = pl && pl.hero; if (!h) return;
    var d = SQ.heroes.get(h.type) || {};
    if (d.rollInvuln != null) h.rollInv = d.rollInvuln;
    if (d.rollCd != null) h.rollCd = d.rollCd;
  });

  // team bonus: both heroes hit the same invader within the window
  SQ.hooks.add('damage', function (amount, state, tgt, src) {
    if (!tgt || tgt.kind !== 'enemy' || tgt.dizzy || !src || src.ownerKind !== 'hero' || !(src.heroIdx >= 0) || state.heroes.length < 2) return amount;
    var v = tgt.vars || (tgt.vars = {}), me = src.heroIdx, other = v['hlHit' + (me === 0 ? 1 : 0)];
    v['hlHit' + me] = state.t;
    if (other != null && state.t - other <= HL.team.window) { v.hlTeam = 1; return amount * HL.team.dmgMul; }
    return amount;
  });

  function pickWeapon(state) {
    var ids = [];
    SQ.weapons.all().forEach(function (w) { if (w.temp) ids.push(w.id); });
    return ids.length ? state.rng.pick(ids) : null;
  }
  // drop table on every splat
  SQ.hooks.add('enemyDefeat', function (state, e) {
    if (state.result && state.result.win) return;
    var L = state.heroLane || (state.heroLane = { crateDry: 0, bombDry: 0, heartDry: 0, crates: 0, bombs: 0, hearts: 0, team: 0 });
    var D = HL.drops, id = state.diff.id, i;
    if (e.vars && e.vars.hlTeam) {
      for (i = 0; i < HL.team.oranges; i++) SQ.sim.spawnPickup(state, 'orange', e.x, e.y, { pop: true, life: T.drops.orangeLife });
      L.team++;
      var who = state.heroes[(e.vars.hlHit0 || 0) >= (e.vars.hlHit1 || 0) ? 0 : 1] || state.heroes[0];
      SQ.sim.say(state, who, 'Team!', 5);
    }
    if (!(e.hits > 0)) return;   // only invaders the squad actually splatted
    // weapon crates
    L.crateDry++;
    if (state.rng.chance(D.crate[id] || 0.03) || L.crateDry >= (D.crateEvery[id] || 30)) {
      var w = pickWeapon(state);
      if (w) { SQ.sim.spawnPickup(state, 'weaponCrate', e.x, e.y, { pop: true, life: D.life, weapon: w }); L.crateDry = 0; L.crates++; }
    }
    // melon bombs
    var lowBombs = false, low = false, hs = state.heroes;
    for (i = 0; i < hs.length; i++) { if (hs[i].specials < 2) lowBombs = true; if (!hs[i].dizzy && hs[i].hearts <= 1) low = true; }
    L.bombDry++;
    if (state.rng.chance(D.bomb[id] || 0.02) || (lowBombs && L.bombDry >= (D.bombEvery[id] || 40))) {
      SQ.sim.spawnPickup(state, 'bomb', e.x, e.y, { pop: true, life: D.life }); L.bombDry = 0; L.bombs++;
    }
    // a heart for a hero hanging on by one heart
    L.heartDry++;
    if (low && L.heartDry >= (D.heartEvery[id] || 15)) {
      var lying = false;
      for (i = 0; i < state.pickups.length; i++) if (state.pickups[i].type === 'heart' && !state.pickups[i].dead) lying = true;
      if (!lying) { SQ.sim.spawnPickup(state, 'heart', e.x, e.y, { pop: true, life: 20 }); L.heartDry = 0; L.hearts++; }
    }
  });
  SQ.events.on('pickup', function (pl, state) { if (pl && pl.item === 'heart' && state && state.heroLane) state.heroLane.heartDry = 0; });

  // ================================================================= look hints (presentation only; runs in the browser)
  var TRAIL = {
    juice: ['#ff9f1a', '#ffd36b'], zest: ['#fff3a8', '#ffe14a'], melon: ['#7ee36b', '#ff5a7a'],
    sparkle: ['#ffffff', '#fff3a8', '#f2c6ff'], rainbow: ['#ff5a7a', '#ffd84a', '#7ee36b', '#5ad1ff', '#b98cff']
  };
  var lookFrame = 0, lastSimFrame = -1, lastState = null;
  SQ.hooks.add('renderWorld', function (state) {
    var I = SQ.iso;
    if (!I || !I.emit || !state) return;
    if (state === lastState && state.frame === lastSimFrame) return;   // paused (or no sim step since): emit nothing
    lastState = state; lastSimFrame = state.frame;
    lookFrame++;
    var i, p;
    for (i = 0; i < state.projectiles.length; i++) {
      p = state.projectiles[i];
      if (p.dead || p.team !== 'hero' || !p.vars || !p.vars.trail) continue;
      var tr = p.vars.trail, cols = TRAIL[tr];
      if (!cols) continue;
      var big = p.big || tr === 'rainbow';
      if (!big && (lookFrame + p.id) % 3) continue;          // small shots: a light trail
      I.emit(tr === 'juice' || tr === 'melon' ? 'juice' : 'sparkle', p.x, p.y, p.z, { colors: cols, speed: 0.25, up: 0.3, life: big ? 0.45 : 0.25, size: big ? 6 : 3.5, gravity: tr === 'juice' ? 6 : 0.4 });
    }
    for (i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      if (h.dizzy || h.hidden) continue;
      var d = SQ.heroes.get(h.type) || {};
      if (d.trail === 'sparkle' && h.speedNow > 1.5 && lookFrame % 3 === 0)
        I.emit('sparkle', h.x, h.y, 0.25, { colors: TRAIL.rainbow, speed: 0.3, up: 0.6, life: 0.5, size: 5 });
      if (h.status && h.status.zoom > 0 && h.speedNow > 1.5 && lookFrame % 4 === 0)
        I.emit('dust', h.x, h.y, 0.05, { speed: 0.4, life: 0.35 });
    }
  });
})();
