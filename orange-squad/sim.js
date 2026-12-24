/* =============================================================================
 ORANGE SQUAD — sim.js : the deterministic game simulation. DOM-free.
 ------------------------------------------------------------------------------
 SQ.sim.create(config) -> state            SQ.sim.step(state, inputs) (exactly 1/60 s)
 SQ.sim.setView(state, w, h)               logical view size (edge spawns + leash)
 SQ.sim.hash(state) -> uint32              SQ.sim.snapshot(state) / restore(state, snap)
 SQ.sim.checkpoint(state)                  SQ.sim.retryCheckpoint(state, reason)
 SQ.sim.selfTest({mission, seconds, seed}) -> summary object (used by ?selftest=1)
 ENTITIES
   spawnEnemy(state, type, x, y, opts{wave, party, raid, hunt, from, spawnT}) -> enemy
   spawnProjectile(state, p{team, owner, weapon, sprite, mode, x,y,z, angle, speed,
       range|life, dmg, r, splash, splashDmg, bounces, pierce, knock, tx,ty (lob),
       flight (lob seconds), mark, scale}) -> projectile
   spawnPickup(state, type, x, y, opts{pop, life, weapon, value}) -> pickup
   addStructure(state, type, fields) -> structure     removeStructure(state, s)
   addFriend(state, type, x, y, leaderIdx) -> friend
   telegraph(state, {shape, x,y,r | x,y,x2,y2,w, t, team, owner, tag, raw}) -> tg
     (t is multiplied by the difficulty's telegraph factor unless raw:true)
   shockwave(state, {x,y,r0,r1,speed,w,dmg,team,owner,knock,tag}) -> ring telegraph that hits once per target
   find(state, id) -> any entity    palace(state) -> palace structure | null
 COMBAT
   damage(state, target, amount, src{team, owner, x,y, dirX,dirY, knock, kind})
   splash(state, x, y, radius, dmg, src)
   fire(state, shooter, weaponId|stats, angle, aimPoint, team) -> uses weapon defs
   weaponStats(state, hero, weaponId) -> merged stats with blaster level applied
   findTarget(state, hero, range, stickyId) -> entity | null   (smart aim)
 MISSION
   startWave(state, idx)  raid(state, group, waveIdx) (edge raid with warning)
   scheduleGroup(state, group, waveIdx)   banner(state, text, kind)
   win(state)  fail(state, reason)   stars(state)
   pickEdgePoint(state, side) -> {x,y,side,angle} | null
 MISC  say(state, ent, text, cooldown)  emit(state, type, payload)  inView(state,x,y,marginPx)
 SQ.ai (helpers for enemy behaviours, all take (state, e, ...)):
   perceive(state,e)  basic(state,e,dt)  chase(state,e,hero,speedMul)  loseTarget(state,e,hero)
   moveTo(state,e,x,y,speedMul) -> remaining tiles   moveField(state,e,field,speedMul)
   melee(state,e,hero,{reach, windup, cd, lunge})  steal(state,e)  flee(state,e,speedMul)
   wander(state,e,speedMul)  nearestHero(state,x,y,maxD,visibleOnly)
   heroVisible(state,e,hero)  exitPoint(state,e)  keepDistance(state,e,hero,min,max,speedMul)
   shootAt(state,e,angle,{speed,dmg,sprite,range})  lobAt(state,e,x,y,{flight,splash,sprite})
 WRITING CONTENT — see the examples in heroes.js, enemies.js, allies.js, maps.js,
 missions.js and the API contract in core.js.
============================================================================= */
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m, MASK = SQ.MASK, MAP = SQ.map, T = SQ.tune, DT = SQ.DT;
  var sim = SQ.sim = SQ.sim || {};
  var ai = SQ.ai = SQ.ai || {};
  var TMP = { x: 0, y: 0 }, NEAR = [];

  // ---------------------------------------------------------------- events & small helpers
  function emit(state, type, payload) {
    payload = payload || {};
    var ev = {};
    for (var k in payload) ev[k] = payload[k];
    ev.type = type; // the event name always wins (a payload must never carry its own 'type' field)
    if (state.events.length < 2000) state.events.push(ev);
    SQ.events.emit(type, payload, state);
  }
  sim.emit = emit;
  sim.say = function (state, ent, text, cooldown) {
    if (!ent || (ent.sayT || 0) > state.t) return false;
    ent.sayT = state.t + (cooldown == null ? 2.5 : cooldown);
    emit(state, 'say', { id: ent.id, ent: ent, text: text, x: ent.x, y: ent.y });
    return true;
  };
  sim.banner = function (state, text, kind, icon) {
    state.mission.banner = { text: text, kind: kind || 'info', t: state.t, icon: icon || null };
    emit(state, 'banner', { text: text, kind: kind || 'info', icon: icon || null });
  };
  function nid(state) { return state.nextId++; }
  sim.find = function (state, id) {
    if (!id) return null;
    var lists = [state.enemies, state.structures, state.heroes, state.friends, state.pickups, state.projectiles];
    for (var l = 0; l < lists.length; l++) for (var i = 0; i < lists[l].length; i++) if (lists[l][i].id === id) return lists[l][i];
    return null;
  };
  sim.palace = function (state) {
    if (!state.palaceId) return null;
    var c = state._palace;
    if (c && c.id === state.palaceId && state.structures.indexOf(c) >= 0) return c;
    for (var i = 0; i < state.structures.length; i++) if (state.structures[i].id === state.palaceId) return (state._palace = state.structures[i]);
    return null;
  };
  sim.setView = function (state, w, h) { state.cam.w = w; state.cam.h = h; };
  sim.inView = function (state, x, y, margin) {
    var c = state.cam, z = c.zoom, sx = ((x - y) - (c.x - c.y)) * 40 * z, sy = ((x + y) - (c.x + c.y)) * 20 * z;
    margin = margin || 0;
    return Math.abs(sx) <= c.w / 2 + margin && Math.abs(sy) <= c.h / 2 + margin;
  };
  function heroDef(h) { return SQ.heroes.get(h.type) || {}; }

  // ---------------------------------------------------------------- base structure types (lanes may extend/replace)
  function baseStruct(id, d) { if (!SQ.structures.has(id)) SQ.structures.register(id, d); }
  baseStruct('palace', { name: 'Snack Palace', sprite: 'building.palace', team: 'hero', hp: 0, r: 1.45, solid: MASK.WALK | MASK.ESHOT });
  baseStruct('portal', { name: 'Portal', sprite: 'building.portal', team: 'enemy', hp: 0, r: 0.95, solid: MASK.HERO | MASK.HSHOT,
    init: function (state, s) { s.open = true; s.closable = s.hp > 0; } });
  baseStruct('pad', { name: 'Build pad', sprite: null, team: 'hero', hp: 0, r: 1.0, solid: 0,
    init: function (state, s) { s.progress = 0; s.built = 0; s.level = 0; s.armed = true; s.warned = false; } });
  baseStruct('tower', { name: 'Tower', team: 'hero', hp: 0, r: 0.42, solid: MASK.WALK,
    init: function (state, s) { s.level = s.level || 1; s.cd = 0.5; s.sprite = 'tower.' + s.tower; } });
  baseStruct('hideout', { name: 'Hideout', sprite: 'prop.hideout', team: 'hero', hp: 0, r: 0.95, solid: MASK.ENEMY | MASK.ESHOT,
    init: function (state, s) { s.den = 'ready'; s.left = T.hideout.shelter; s.regrowT = 0; s.occupants = 0; } });
  baseStruct('orangeTree', { name: 'Orange tree', sprite: 'prop.orangeTree', team: 'neutral', hp: 0, r: 0.42, solid: MASK.ALL,
    init: function (state, s) { s.fruit = s.fruit == null ? 3 : s.fruit; s.maxFruit = s.maxFruit || 3; s.growT = 0; } });
  baseStruct('crate', { name: 'Crate', sprite: 'prop.crate', team: 'neutral', hp: 3, r: 0.45, tile: MASK.ALL, loot: { orange: 2 } });
  baseStruct('fence', { name: 'Fence', sprite: 'prop.fenceA', team: 'neutral', hp: 2, r: 0.45, tile: MASK.ALL });
  baseStruct('cage', { name: 'Cage', sprite: 'prop.cage', team: 'neutral', hp: 0, r: 0.5, solid: MASK.WALK,
    init: function (state, s) { s.friend = s.friend || 'momo'; s.progress = 0; s.open = false; } });

  // ---------------------------------------------------------------- create
  sim.create = function (config) {
    config = Object.assign({ mission: 'picnic', players: 1, heroes: ['capy', 'sparkle'], buddy: false,
      difficulty: 'chill', seed: 1, viewW: 960, viewH: 540, autoFire: [false, false] }, config || {});
    var mdef = SQ.missions.get(config.mission);
    if (!mdef) throw new Error('Orange Squad: unknown mission ' + config.mission);
    var mapDef = typeof mdef.map === 'object' ? mdef.map : SQ.maps.get(mdef.map || config.mission);
    if (!mapDef) throw new Error('Orange Squad: unknown map ' + mdef.map);
    var built = MAP.build(mapDef);
    var diff = SQ.difficulty[config.difficulty] || SQ.difficulty.chill;
    var state = {
      seed: config.seed >>> 0, rng: SQ.rng(SQ.hashSeed('sq:' + config.seed + ':' + config.mission)),
      t: 0, frame: 0, config: config, diff: diff, map: built.map,
      heroes: [], enemies: [], projectiles: [], pickups: [], structures: [], friends: [], telegraphs: [],
      raids: [], spawnQueue: [], palaceId: 0,
      snacks: { stock: 0, max: 0, carried: 0, dropped: 0, lost: 0 },
      oranges: mdef.startOranges == null ? 6 : mdef.startOranges,
      mission: null, cam: { x: 0, y: 0, zoom: 1, w: config.viewW, h: config.viewH },
      explored: new Uint8Array(built.map.w * built.map.h), exploredCount: 0, exploreTotal: 0, exploreVersion: 0, exploreT: 0,
      secrets: { list: built.map.secrets.map(function (s) { return { name: s.name, x: s.x, y: s.y, r: s.r, found: false }; }), found: 0, total: built.map.secrets.length },
      stats: { splats: 0, hits: 0, dizzies: 0, shots: 0, orangesTaken: 0, points: 0, bySplat: {}, revives: 0, hidden: 0 },
      result: null, events: [], nextId: 1, fieldT: 0, lastSide: ''
    };
    for (var t = 0; t < state.explored.length; t++) if (state.map.kinds[state.map.terrain[t]] !== 'void') state.exploreTotal++;
    // structures and pickups from the map
    built.objects.forEach(function (o) {
      if (o.type === 'pickup') { sim.spawnPickup(state, o.item || 'orange', o.x, o.y, { life: null, weapon: o.weapon }); return; }
      if (!SQ.structures.has(o.type)) return;
      var f = {}; for (var k in o) if (k !== 'type' && k !== 'fromLegend') f[k === 'id' ? 'pid' : k] = o[k];
      var s = sim.addStructure(state, o.type, f);
      if (o.type === 'palace') state.palaceId = s.id;
    });
    var mtype = mdef.type || 'defence';
    var snacks = mdef.snacks == null ? (state.palaceId ? 10 : 0) : mdef.snacks;
    state.snacks.stock = state.snacks.max = snacks;
    state.mission = {
      id: mdef.id, type: mtype, phase: 'intro', t: 0, waveIdx: -1, waveState: 'break', breakT: 0,
      waves: mtype === 'endless' ? Infinity : (mdef.waves ? mdef.waves.length : 0), objectives: [], trig: [], vars: {},
      retries: 0, raidN: 0, nextRaidT: mdef.raids ? (mdef.raids.first || 15) : Infinity, endlessN: 0, banner: null,
      portalRR: 0, hpMul: 1, spdMul: 1, bossDefeated: false
    };
    var objs = mdef.objectives || (mtype === 'assault' ? [{ type: 'destroyAll', of: 'portal' }] : [{ type: 'protect' }, { type: 'surviveWaves' }]);
    objs.forEach(function (o, k) {
      var r = { type: o.type, k: k, done: false };
      for (var key in o) if (typeof o[key] !== 'function') r[key] = o[key];
      r.done = false;
      state.mission.objectives.push(r);
    });
    // heroes
    var n = Math.max(1, Math.min(2, config.players | 0)) + (config.buddy && config.players < 2 ? 1 : 0);
    var pal = sim.palace(state);
    for (var i = 0; i < n; i++) {
      var st = state.map.starts[i] || state.map.starts[0] || (pal ? { x: pal.x + 2.5, y: pal.y + 2.5 } : { x: state.map.w / 2, y: state.map.h / 2 });
      var type = (config.heroes && config.heroes[i]) || (i === 0 ? 'capy' : 'sparkle');
      if (i === 1 && type === state.heroes[0].type) type = type === 'capy' ? 'sparkle' : 'capy';
      var h = sim.spawnHero(state, type, st.x, st.y, i);
      if (i >= config.players) h.ai = true;
      if (config.demo) h.ai = true;
    }
    updateCamera(state, true);
    if (config.give && SQ.weapons.has(config.give)) state.heroes.forEach(function (h) { h.weapon = config.give; h.weaponT = 9999; });
    if (mdef.init) mdef.init(state);
    if (config.spawn) {
      String(config.spawn).split(',').forEach(function (part) {
        var bits = part.split(':'), tp = bits[0], cnt = parseInt(bits[1] || '1', 10) || 1;
        if (!SQ.enemies.has(tp)) return;
        sim.raid(state, { from: 'edge', enemies: [[tp, cnt]] }, -1);
      });
    }
    updateFields(state, true);
    updateExplore(state, true);
    SQ.hooks.run('stateCreated', state);
    emit(state, 'missionStart', { mission: mdef.id, name: mdef.name, missionType: mtype });
    return state;
  };

  sim.spawnHero = function (state, type, x, y, idx) {
    var d = SQ.heroes.get(type) || SQ.heroes.get('capy') || {};
    var hearts = d.hearts || 3;
    var h = {
      id: nid(state), kind: 'hero', idx: idx, type: type, x: x, y: y, z: 0, vx: 0, vy: 0, r: d.radius || T.hero.radius,
      face: 1, aim: Math.PI / 4, aimScreen: 0, aimTarget: 0, aimManual: false, moveAngle: Math.PI / 4,
      hearts: hearts, maxHearts: hearts, hurtT: 0, stunT: 0, rollT: 0, rollInv: 0, rollCd: 0, rollDX: 0, rollDY: 0,
      dizzy: false, dizzyT: 0, reviveT: 0, weapon: d.weapon || 'orange', weaponT: 0, level: 1,
      specials: d.specials == null ? 2 : d.specials, special: d.special || 'melonbomb', fireCd: 0, kick: 0,
      status: { shield: 0, zoom: 0, magnet: 0 }, hidden: 0, hideBlock: false, healT: 0, ai: false, anim: 'idle',
      color: d.color || (idx === 0 ? '#ff8a1f' : '#b45cff'), trail: [], trailT: 0, prevFire: false, prevSpecial: false,
      prevRoll: false, firing: false, bot: {}, sayT: 0, speedNow: 0
    };
    state.heroes.push(h);
    return h;
  };

  // ---------------------------------------------------------------- structures
  sim.addStructure = function (state, type, f) {
    var d = SQ.structures.get(type) || {};
    var s = { id: nid(state), kind: 'structure', type: type, team: d.team || 'neutral', x: 0, y: 0, r: d.r == null ? 0.5 : d.r,
      hp: d.hp || 0, maxHp: 0, sprite: d.sprite || null, solid: d.solid || 0, tile: d.tile || 0, active: true, dead: false,
      vars: {}, hitT: 0, name: d.name || type };
    if (f) for (var k in f) s[k] = f[k];
    s.maxHp = s.hp;
    if (d.init) d.init(state, s);
    if (s.solid) { var c = MAP.addCircle(state.map, { x: s.x, y: s.y, r: s.r, mask: s.solid, owner: s.id }); s.circle = c.id; }
    if (s.tile) MAP.setTileBlock(state.map, Math.floor(s.x), Math.floor(s.y), s.tile, s.id);
    state.structures.push(s);
    emit(state, 'structureAdd', { s: s });
    return s;
  };
  function circleOf(state, s) {
    if (!s.circle) return null;
    var cs = state.map.circles;
    for (var i = 0; i < cs.length; i++) if (cs[i].id === s.circle) return cs[i];
    return null;
  }
  sim.circleOf = circleOf;
  sim.removeStructure = function (state, s) {
    if (s.dead) return;
    s.dead = true; s.active = false;
    var c = circleOf(state, s); if (c) MAP.setCircleOn(state.map, c, false);
    if (s.tile) MAP.clearTileBlock(state.map, Math.floor(s.x), Math.floor(s.y));
  };

  // ---------------------------------------------------------------- enemies
  sim.spawnEnemy = function (state, type, x, y, o) {
    o = o || {};
    var d = SQ.enemies.get(type);
    if (!d) { type = 'cub'; d = SQ.enemies.get('cub') || { hp: 3, speed: 2.5 }; }
    var df = state.diff, M = state.mission;
    var hp = Math.max(1, Math.round((d.hp || 3) * df.enemyHp * (M ? M.hpMul : 1)));
    var e = {
      id: nid(state), kind: 'enemy', type: type, x: x, y: y, z: 0, vx: 0, vy: 0, kx: 0, ky: 0, r: d.radius || 0.36,
      hp: hp, maxHp: hp, speed: (d.speed || 2.5) * df.enemySpeed * (M ? M.spdMul : 1), face: 1, mode: 'run', modeT: 0,
      anim: 'run', hitT: 0, stunT: 0, slowT: 0, slowMul: 1, dizzy: false, dizzyT: 0, sucked: false,
      spawnT: o.spawnT == null ? 0 : o.spawnT, tgt: null, lost: null, carry: 0, token: true,
      wave: o.wave == null ? -1 : o.wave, party: o.party || 0, raid: !!o.raid, hunt: !!(o.hunt || d.hunt),
      home: { x: x, y: y }, boss: !!d.boss, phase: 0, vars: {}, t: 0, atkCd: 0.6, perT: (state.nextId % 12) / 60,
      sight: d.sight || 9, from: o.from || '', hits: 0, firstHitT: -1, mass: d.mass || 1, sayT: 0, exitTo: null
    };
    if (d.init) d.init(state, e);
    state.enemies.push(e);
    SQ.hooks.run('enemySpawn', state, e);
    emit(state, 'enemySpawn', { enemy: e, from: e.from });
    return e;
  };

  // ---------------------------------------------------------------- projectiles
  sim.spawnProjectile = function (state, p) {
    var mode = p.mode || 'straight', speed = p.speed || 10, a = p.angle || 0;
    var pr = {
      id: nid(state), kind: 'proj', team: p.team || 'hero', owner: p.owner || 0, ownerKind: p.ownerKind || '',
      heroIdx: p.heroIdx == null ? -1 : p.heroIdx, weapon: p.weapon || 'orange', sprite: p.sprite || p.weapon || 'orange',
      mode: mode, x: p.x, y: p.y, z: p.z == null ? 0.55 : p.z, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, vz: 0,
      r: p.r || 0.16, dmg: p.dmg == null ? 1 : p.dmg, life: 1, age: 0, bounces: p.bounces || 0, splash: p.splash || 0,
      splashDmg: p.splashDmg == null ? (p.dmg == null ? 1 : p.dmg) : p.splashDmg, knock: p.knock == null ? 1.5 : p.knock,
      tx: 0, ty: 0, mark: !!p.mark, pierce: p.pierce || 0, hit: [], scale: p.scale || 1, dead: false, spin: 0,
      big: !!p.big, level: p.level || 1,
      behave: p.behave || '', art: p.art || '', anim: p.anim || '', vars: p.vars || {}
    };
    if (mode === 'lob') {
      var tx = p.tx, ty = p.ty, dx = tx - p.x, dy = ty - p.y, dist = Math.sqrt(dx * dx + dy * dy);
      var flight = p.flight || Math.max(0.45, dist / speed);
      var g = p.gravity || 22;
      pr.tx = tx; pr.ty = ty; pr.vx = dx / flight; pr.vy = dy / flight;
      pr.vz = (g * flight * flight / 2 - pr.z) / flight; pr.g = g; pr.life = flight + 0.5; pr.flight = flight;
      pr.x0 = p.x; pr.y0 = p.y; pr.z0 = pr.z; pr.vz0 = pr.vz;
    } else {
      pr.life = p.life || ((p.range || 7) / speed);
    }
    state.projectiles.push(pr);
    return pr;
  };

  // ---------------------------------------------------------------- pickups
  sim.spawnPickup = function (state, type, x, y, o) {
    o = o || {};
    var d = SQ.pickups.get(type) || {};
    var p = { id: nid(state), kind: 'pickup', type: type, x: x, y: y, z: 0, vx: 0, vy: 0, vz: 0, r: 0.22,
      life: o.life === undefined ? (d.life === undefined ? null : d.life) : o.life, age: 0, weapon: o.weapon || null,
      value: o.value || d.value || 1, attract: -1, dead: false, home: !!o.home };
    if (o.pop) {
      var a = state.rng.angle(), sp = state.rng.range(1, 2.6);
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.vz = state.rng.range(3.5, 5.5); p.z = 0.3;
    }
    if (p.weapon == null && (d.kind === 'weapon')) {
      var temps = SQ.weapons.all().filter(function (w) { return w.temp; });
      if (temps.length) p.weapon = state.rng.pick(temps).id;
    }
    state.pickups.push(p);
    return p;
  };

  sim.addFriend = function (state, type, x, y, leader) {
    var d = SQ.friends.get(type) || {};
    var f = { id: nid(state), kind: 'friend', type: type, x: x, y: y, z: 0, vx: 0, vy: 0, r: d.radius || 0.28,
      leader: leader || 0, slot: 0, fireCd: 0.5, hop: 0, face: 1, stuckT: 0, sayT: 0, anim: 'idle' };
    state.friends.push(f);
    emit(state, 'friendJoin', { friend: f, leader: leader });
    return f;
  };

  sim.telegraph = function (state, o) {
    var tt = (o.t || 1) * (o.raw ? 1 : state.diff.telegraph);
    var tg = { id: nid(state), kind: 'telegraph', shape: o.shape || 'circle', x: o.x, y: o.y, r: o.r || 1, x2: o.x2 || 0, y2: o.y2 || 0,
      w: o.w || 1, t: tt, total: tt, team: o.team || 'enemy', owner: o.owner || 0, tag: o.tag || '' };
    state.telegraphs.push(tg);
    emit(state, 'telegraph', { tg: tg });
    return tg;
  };
  // an expanding shockwave ring (boss stomp, bruiser slam...). It is a telegraph of shape 'ring' whose radius grows
  // from r0 to r1 at `speed` tiles/s; every hero (team 'enemy') or invader (team 'hero') that the band of width w
  // crosses is hit once. Rolling through it or hiding in a den dodges it. Returns the telegraph.
  sim.shockwave = function (state, o) {
    var speed = o.speed || 5, r0 = o.r0 == null ? 0.4 : o.r0, r1 = o.r1 || 5;
    var tg = sim.telegraph(state, { shape: 'ring', x: o.x, y: o.y, r: r0, w: o.w || o.width || 0.7, t: Math.max(0.05, (r1 - r0) / speed), raw: true,
      team: o.team || 'enemy', owner: o.owner || 0, tag: o.tag || 'shockwave' });
    tg.r0 = r0; tg.r1 = r1; tg.grow = speed; tg.dmg = o.dmg == null ? 1 : o.dmg; tg.knock = o.knock == null ? 4 : o.knock; tg.hitIds = [];
    emit(state, 'shockwave', { tg: tg, x: tg.x, y: tg.y, r1: r1 });
    return tg;
  };

  // ================================================================= STEP
  sim.step = function (state, inputs) {
    state.events.length = 0;
    state.t += DT; state.frame++;
    inputs = inputs || [];
    SQ.hooks.run('preStep', state);
    if (!state.result) updateMission(state);
    updateFields(state, false);
    buildHash(state);
    assignTokens(state);
    for (var i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i], inp = inputs[i];
      if (h.ai || (!inp && state.config.demo)) inp = SQ.bot && SQ.bot.think ? SQ.bot.think(state, i) : null;
      updateHero(state, h, inp || ZERO_INPUT);
    }
    separateHeroes(state);
    updateDens(state);
    updateFriends(state);
    updateSpawnQueue(state);
    updateRaids(state);
    updateEnemies(state);
    updateStructures(state);
    updateProjectiles(state);
    updatePickups(state);
    updateTelegraphs(state);
    updateCamera(state, false);
    updateExplore(state, false);
    if (!state.result) checkObjectives(state);
    cleanup(state);
    SQ.hooks.run('postStep', state);
  };
  var ZERO_INPUT = { mx: 0, my: 0, fire: false, special: false, roll: false };

  // ---------------------------------------------------------------- spatial hash & fields
  function buildHash(state) {
    var hsh = state._hash;
    if (!hsh) hsh = state._hash = new MAP.Hash(state.map.w, state.map.h, 2);
    hsh.clear();
    for (var i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (!e.dead) hsh.add(e); }
  }
  sim.enemiesNear = function (state, x, y, r, out) {
    out = out || [];
    if (!state._hash) buildHash(state);
    state._hash.query(x, y, r, out);
    var w = 0;
    for (var i = 0; i < out.length; i++) { var e = out[i]; if (!e.dead && (e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) <= r * r) out[w++] = e; }
    out.length = w;
    return out;
  };
  // hero fields are rebuilt from state.fieldSrc (positions sampled on a slow timer), so a restored
  // snapshot recomputes exactly the same fields and stays deterministic
  function updateFields(state, force) {
    state.fieldT -= DT;
    if (state.fieldT <= 0 || !state.fieldSrc) {
      state.fieldT = T.flow.heroEvery;
      state.fieldSrc = state.heroes.map(function (h) { return [h.x, h.y, h.dizzy || h.hidden ? 1 : 0]; });
    } else if (!force) return;
    applyFields(state);
  }
  function applyFields(state) {
    var map = state.map, srcAll = [], fs = state.fieldSrc, i;
    for (i = 0; i < fs.length; i++) {
      MAP.field(map, 'hero' + i, [{ x: fs[i][0], y: fs[i][1], r: 0 }], MASK.ENEMY);
      if (!fs[i][2]) srcAll.push({ x: fs[i][0], y: fs[i][1], r: 0 });
    }
    if (!srcAll.length) for (i = 0; i < fs.length; i++) srcAll.push({ x: fs[i][0], y: fs[i][1], r: 0 });
    MAP.field(map, 'heroes', srcAll, MASK.ENEMY);
    var pal = sim.palace(state);
    if (pal) MAP.field(map, 'palace', [{ x: pal.x, y: pal.y, r: pal.r }], MASK.ENEMY);
  }
  sim.field = function (state, key) {
    if (!state.fieldSrc) updateFields(state, true); // asked before the first step (config.spawn / init raids in create)
    var f = state.map._fields && state.map._fields[key];
    if (!f || f.ver !== state.map.version) { applyFields(state); f = state.map._fields[key]; }
    return f;
  };
  sim.portalField = function (state, s) {
    return MAP.field(state.map, 'portal' + s.id, [{ x: s.x, y: s.y, r: s.r + 0.4 }], MASK.ENEMY);
  };

  // engagement tokens: at most diff.maxAttackers enemies close in on one hero
  function assignTokens(state) {
    var max = state.diff.maxAttackers, i, k;
    if (max >= 50) { for (i = 0; i < state.enemies.length; i++) state.enemies[i].token = true; return; }
    for (var hi = 0; hi < state.heroes.length; hi++) {
      var h = state.heroes[hi], close = [];
      for (i = 0; i < state.enemies.length; i++) {
        var e = state.enemies[i];
        if (!e.tgt || e.tgt.k !== 'hero' || e.tgt.i !== hi) continue;
        var d = m.dist2(e.x, e.y, h.x, h.y);
        if (d < 3.4 * 3.4 || e.mode === 'windup') close.push([d - (e.mode === 'windup' || e.token ? 4 : 0), e]); else e.token = true;
      }
      close.sort(function (a, b) { return a[0] - b[0] || a[1].id - b[1].id; });
      for (k = 0; k < close.length; k++) close[k][1].token = k < max;
    }
  }

  // ---------------------------------------------------------------- heroes
  function updateHero(state, h, inp) {
    var d = heroDef(h), dt = DT;
    inp = SQ.hooks.has('heroInput') ? (function () { var c = Object.assign({}, inp); SQ.hooks.run('heroInput', state, h, c); return c; })() : inp;
    h.kick = Math.max(0, h.kick - dt * 6);
    h.hurtT = Math.max(0, h.hurtT - dt); h.stunT = Math.max(0, h.stunT - dt); h.rollCd = Math.max(0, h.rollCd - dt);
    h.rollInv = Math.max(0, h.rollInv - dt); h.fireCd -= dt;
    for (var sk in h.status) if (h.status[sk] > 0) { h.status[sk] -= dt; if (h.status[sk] <= 0) { h.status[sk] = 0; emit(state, 'powerEnd', { hero: h, power: sk }); } }
    if (h.weapon !== (d.weapon || 'orange') && h.weaponT > 0) {
      h.weaponT -= dt;
      if (h.weaponT <= 0) { h.weaponT = 0; var old = h.weapon; h.weapon = d.weapon || 'orange'; emit(state, 'weaponEnd', { hero: h, weapon: old }); }
    }
    var fire = !!inp.fire, special = !!inp.special, roll = !!inp.roll;
    var pressSpecial = special && !h.prevSpecial, pressRoll = roll && !h.prevRoll;
    h.prevSpecial = special; h.prevRoll = roll; h.prevFire = fire;
    if (state.result && state.result.win) { h.anim = 'cheer'; h.vx *= 0.8; h.vy *= 0.8; h.firing = false; return; }

    if (h.dizzy) { updateDizzy(state, h, dt); h.vx = 0; h.vy = 0; h.anim = 'dizzy'; h.firing = false; return; }

    // --- movement
    var mx = inp.mx || 0, my = inp.my || 0, mag = Math.min(1, Math.sqrt(mx * mx + my * my));
    var dir = mag > 0.08 ? m.screenToWorldDir(mx, my) : { x: 0, y: 0 };
    if (mag > 0.08) h.moveAngle = Math.atan2(dir.y, dir.x);
    var speed = (d.speed || 4) * (h.status.zoom > 0 ? T.power.zoomSpeed : 1) * MAP.speedAt(state.map, h.x, h.y);
    var tvx = dir.x * speed * mag, tvy = dir.y * speed * mag;
    if (pressRoll && h.rollCd <= 0 && h.stunT <= 0) {
      var ra = mag > 0.08 ? h.moveAngle : h.aim;
      h.rollT = d.rollTime || T.hero.rollTime; h.rollInv = T.hero.rollInvuln; h.rollCd = T.hero.rollCd;
      h.rollDX = Math.cos(ra); h.rollDY = Math.sin(ra);
      emit(state, 'heroRoll', { hero: h });
    }
    if (h.rollT > 0) {
      h.rollT -= dt;
      var rs = (d.rollSpeed || T.hero.rollSpeed) * (h.status.zoom > 0 ? 1.15 : 1);
      h.vx = h.rollDX * rs; h.vy = h.rollDY * rs;
    } else if (h.stunT > 0) {
      h.vx *= 0.88; h.vy *= 0.88;
    } else {
      var k = Math.min(1, (d.accel || T.hero.accel) * dt);
      h.vx += (tvx - h.vx) * k; h.vy += (tvy - h.vy) * k;
    }
    leash(state, h);
    MAP.move(state.map, h, h.vx * dt, h.vy * dt, MASK.HERO);
    h.speedNow = Math.sqrt(h.vx * h.vx + h.vy * h.vy);
    // trail for followers
    h.trailT -= dt;
    if (h.trailT <= 0) {
      h.trailT = T.hero.trailEvery;
      var last = h.trail[h.trail.length - 1];
      if (!last || m.dist2(last.x, last.y, h.x, h.y) > 0.04) { h.trail.push({ x: h.x, y: h.y }); if (h.trail.length > T.hero.trailLen) h.trail.shift(); }
    }

    // --- aim
    var st = sim.weaponStats(state, h, h.weapon);
    var manual = false, aimX = 0, aimY = 0;
    if (inp.aimX != null && inp.aimY != null) { manual = true; aimX = inp.aimX; aimY = inp.aimY; h.aim = Math.atan2(aimY - h.y, aimX - h.x); }
    else if (inp.aimSX != null && (inp.aimSX * inp.aimSX + inp.aimSY * inp.aimSY) > 0.04) {
      manual = true; var wd = m.screenToWorldDir(inp.aimSX, inp.aimSY); h.aim = Math.atan2(wd.y, wd.x);
      aimX = h.x + wd.x * st.range * 0.7; aimY = h.y + wd.y * st.range * 0.7;
    }
    h.aimManual = manual;
    var auto = inp.autoFire != null ? !!inp.autoFire : !!(state.config.autoFire && state.config.autoFire[h.idx]);
    var target = null;
    if (!manual && (fire || auto)) {
      target = sim.findTarget(state, h, st.range, h.aimTarget);
      h.aimTarget = target ? target.id : 0;
      if (target) {
        var lead = st.kind === 'lob' ? 0.6 : T.aim.lead, tt = m.dist(h.x, h.y, target.x, target.y) / Math.max(1, st.speed);
        aimX = target.x + (target.vx || 0) * tt * lead; aimY = target.y + (target.vy || 0) * tt * lead;
        h.aim = Math.atan2(aimY - h.y, aimX - h.x);
      } else if (mag > 0.08) h.aim = h.moveAngle;
    } else if (!manual) { h.aimTarget = 0; if (mag > 0.08) h.aim = h.moveAngle; }
    if (!manual && !target) { aimX = h.x + Math.cos(h.aim) * st.range * 0.75; aimY = h.y + Math.sin(h.aim) * st.range * 0.75; }
    h.aimScreen = m.screenAngle(h.aim);
    // auto-fire never breaks a den's cover: only a real press of fire does (owner's rule: firing from inside ends the
    // hiding; with auto-fire on by default for touch and shared keyboards, the den would otherwise never hold)
    var autoOk = auto && !!target && !fire;
    if (autoOk && (h.hidden || (!h.hideBlock && (function (d) { return d && d.den !== 'bare'; })(insideDen(state, h))))) autoOk = false;
    var wantFire = fire || autoOk;
    h.firing = wantFire;
    var faceA = wantFire || manual ? h.aim : (mag > 0.08 ? h.moveAngle : null);
    if (faceA != null) { var fx = Math.cos(faceA) - Math.sin(faceA); if (Math.abs(fx) > 0.05) h.face = fx > 0 ? 1 : -1; }

    // --- fire
    if (wantFire && h.fireCd <= 0 && h.rollT <= 0 && h.stunT <= 0) {
      if (h.hidden) revealHero(state, h, 'fire');
      if (h.hideBlock === false && insideDen(state, h)) h.hideBlock = true;
      sim.fire(state, h, st, h.aim, { x: aimX, y: aimY }, 'hero');
      h.fireCd = 1 / Math.max(0.1, st.rate);
      h.kick = 1;
      state.stats.shots++;
    }
    if (pressSpecial && h.specials > 0 && h.stunT <= 0) {
      var sp = SQ.weapons.get(h.special) || SQ.weapons.get('melonbomb');
      if (sp) {
        if (h.hidden) revealHero(state, h, 'fire');
        var tgt = target || sim.findTarget(state, h, sp.range || 6, 0);
        var rr = sp.range || 6, px, py;
        if (manual) { var dd = Math.min(rr, m.dist(h.x, h.y, aimX, aimY)); px = h.x + Math.cos(h.aim) * dd; py = h.y + Math.sin(h.aim) * dd; }
        else if (tgt && m.dist(h.x, h.y, tgt.x, tgt.y) <= rr) { px = tgt.x; py = tgt.y; }
        else { px = h.x + Math.cos(h.aim) * rr * 0.7; py = h.y + Math.sin(h.aim) * rr * 0.7; }
        h.specials--;
        sim.fire(state, h, specialStats(sp), Math.atan2(py - h.y, px - h.x), { x: px, y: py }, 'hero');
        emit(state, 'special', { hero: h, x: px, y: py, weapon: sp.id });
      }
    }
    // --- anim
    if (h.rollT > 0) h.anim = 'roll';
    else if (h.stunT > 0 || h.hurtT > T.hero.hurtInvuln - 0.3) h.anim = 'hurt';
    else if (h.speedNow > 0.6) h.anim = 'run';
    else h.anim = 'idle';
  }

  // two heroes never stand inside each other (a child must always tell them apart): a soft push, so they can
  // still share a den (radius 0.95) and hug to revive
  function separateHeroes(state) {
    var hs = state.heroes;
    for (var i = 0; i < hs.length; i++) for (var k = i + 1; k < hs.length; k++) {
      var a = hs[i], b = hs[k];
      if (a.dizzy || b.dizzy) continue;
      var dx = b.x - a.x, dy = b.y - a.y, rr = (a.r + b.r) * 0.9, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      var d = Math.sqrt(d2);
      if (d < 1e-4) { dx = 0.7071; dy = -0.7071; d = 1; } else { dx /= d; dy /= d; }
      var push = Math.min(0.06, (rr - Math.min(d, rr)) * 0.25);
      MAP.move(state.map, a, -dx * push, -dy * push, MASK.HERO);
      MAP.move(state.map, b, dx * push, dy * push, MASK.HERO);
    }
  }

  function updateDizzy(state, h, dt) {
    var df = state.diff;
    h.dizzyT += dt;
    var partner = null, anyUp = false;
    for (var i = 0; i < state.heroes.length; i++) {
      var o = state.heroes[i];
      if (o === h || o.dizzy) continue;
      anyUp = true;
      if (m.dist(o.x, o.y, h.x, h.y) <= T.revive.range + o.r) partner = o;
    }
    if (partner) h.reviveT += dt; else h.reviveT = Math.max(0, h.reviveT - dt * 0.5);
    if (partner && h.reviveT >= df.reviveTime) return revive(state, h, partner);
    if (!anyUp && h.dizzyT >= df.soloRevive) return revive(state, h, null);
    if (df.selfRevive > 0 && h.dizzyT >= df.selfRevive) return revive(state, h, null);
  }
  function revive(state, h, by) {
    h.dizzy = false; h.dizzyT = 0; h.reviveT = 0;
    h.hearts = Math.min(h.maxHearts, T.revive.hearts + (state.diff.id === 'chill' ? 1 : 0));
    h.hurtT = T.revive.invuln;
    state.stats.revives++;
    emit(state, 'heroRevive', { hero: h, by: by ? by.idx : -1, hug: !!by });
    if (by) sim.say(state, by, 'Up you get!', 2);
  }
  sim.revive = revive;

  // shared-camera leash: zero the screen-space velocity component that would pull heroes apart too far
  function leash(state, h) {
    if (state.heroes.length < 2) return;
    var c = state.cam, z = T.camera.minZoom;
    var LX = c.w / z - 2 * T.camera.marginX, LY = c.h / z - T.camera.marginTop - T.camera.marginBottom;
    for (var i = 0; i < state.heroes.length; i++) {
      var o = state.heroes[i];
      if (o === h) continue;
      var sx = ((h.x - h.y) - (o.x - o.y)) * 40, sy = ((h.x + h.y) - (o.x + o.y)) * 20;
      var svx = (h.vx - h.vy) * 40, svy = (h.vx + h.vy) * 20, changed = false;
      var nx = sx + svx * DT, ny = sy + svy * DT;
      if (Math.abs(nx) > LX && nx * svx > 0) { svx = 0; changed = true; }
      if (Math.abs(ny) > LY && ny * svy > 0) { svy = 0; changed = true; }
      if (changed) { h.vx = (svx / 40 + svy / 20) / 2; h.vy = (svy / 20 - svx / 40) / 2; }
    }
  }

  // ---------------------------------------------------------------- weapons & firing
  sim.weaponStats = function (state, h, wid) {
    var w = SQ.weapons.get(wid) || SQ.weapons.get('orange') || {};
    var hd = h ? heroDef(h) : {}, lvl = h ? h.level : 1, L = T.levels[lvl] || T.levels[1];
    var st = {
      id: w.id, kind: w.kind || 'straight', rate: (w.rate || 4) * L.rate * (hd.fireRate || 1), speed: (w.speed || 11) * L.speed,
      range: w.range || 7.5, dmg: (w.damage == null ? 1 : w.damage) * L.dmg * (hd.damage || 1), r: (w.radius || 0.16) * L.size * (hd.shotScale || 1),
      count: w.count || 1, fan: w.fan || 0, spread: w.spread || 0, splash: (w.splash || 0) * (lvl > 1 ? 1 + (lvl - 1) * 0.15 : 1),
      splashDmg: (w.splashDamage == null ? (w.damage == null ? 1 : w.damage) : w.splashDamage) * L.dmg * (hd.damage || 1),
      bounces: w.bounces || 0, pierce: w.pierce || 0, knock: w.knock == null ? 1.5 : w.knock, sprite: w.sprite || w.id,
      flight: w.flight || 0, gravity: w.gravity || 0, twin: false, scale: L.size * (hd.shotScale || 1), level: lvl, fire: w.fire || null, big: !!w.big,
      behave: w.behave || '', art: w.art || '', anim: w.anim || ''
    };
    if (w.levels && w.levels[lvl]) Object.assign(st, w.levels[lvl]);
    else if (L.twin) { if (st.count > 1) st.count += 2; else st.twin = true; }
    if (w.stats) w.stats(st, h, state);
    return st;
  };
  function specialStats(w) {
    return { id: w.id, kind: w.kind || 'lob', rate: 1, speed: w.speed || 9, range: w.range || 6, dmg: w.damage || 4, r: w.radius || 0.35,
      count: 1, fan: 0, spread: 0, splash: w.splash || 2.2, splashDmg: w.splashDamage || w.damage || 4, bounces: 0, pierce: 0,
      knock: w.knock == null ? 5 : w.knock, sprite: w.sprite || w.id, flight: w.flight || 0.7, gravity: w.gravity || 0, twin: false,
      scale: 1, level: 1, fire: w.fire || null, big: true };
  }
  sim.fire = function (state, shooter, st, angle, aimPoint, team) {
    if (typeof st === 'string') st = shooter.kind === 'hero' ? sim.weaponStats(state, shooter, st) : sim.weaponStats(state, null, st);
    if (st.fire) return st.fire(state, shooter, st, angle, aimPoint, team);
    var n = st.count || 1, hx = shooter.x, hy = shooter.y, lanes = st.twin ? [-0.17, 0.17] : [0];
    var muzzle = T.hero.muzzle;
    for (var k = 0; k < n; k++) {
      var a = angle + (k - (n - 1) / 2) * (st.fan || 0) + (st.spread ? state.rng.range(-st.spread, st.spread) : 0);
      var ca = Math.cos(a), sa = Math.sin(a);
      for (var l = 0; l < lanes.length; l++) {
        var ox = hx - sa * lanes[l], oy = hy + ca * lanes[l];
        var mxp = ox + ca * muzzle, myp = oy + sa * muzzle;
        var hit = MAP.raycast(state.map, hx, hy, mxp, myp, team === 'hero' ? MASK.HSHOT : MASK.ESHOT);
        if (hit) { mxp = hx + (hit.x - hx) * 0.9; myp = hy + (hit.y - hy) * 0.9; }
        var p = { team: team, owner: shooter.id, ownerKind: shooter.kind, heroIdx: shooter.kind === 'hero' ? shooter.idx : -1,
          weapon: st.id, sprite: st.sprite, mode: st.kind, x: mxp, y: myp, z: T.hero.muzzleZ * (shooter.kind === 'hero' ? 1 : 0.8), angle: a,
          speed: st.speed, range: st.range, dmg: st.dmg, r: st.r, splash: st.splash, splashDmg: st.splashDmg, bounces: st.bounces,
          pierce: st.pierce, knock: st.knock, scale: st.scale, big: st.big, level: st.level, mark: team === 'enemy',
          behave: st.behave || '', art: st.art || '', anim: st.anim || '' };
        if (st.kind === 'lob') {
          var ax = aimPoint ? aimPoint.x : hx + ca * st.range * 0.7, ay = aimPoint ? aimPoint.y : hy + sa * st.range * 0.7;
          var dd = Math.min(st.range, Math.max(1.2, m.dist(hx, hy, ax, ay)));
          p.tx = hx + ca * dd; p.ty = hy + sa * dd; if (st.flight) p.flight = st.flight; if (st.gravity) p.gravity = st.gravity;
        }
        sim.spawnProjectile(state, p);
      }
    }
    emit(state, 'shoot', { shooter: shooter, team: team, weapon: st.id, x: hx, y: hy, angle: angle, level: st.level || 1, count: n * lanes.length });
  };

  // smart aim: nearest visible invader or hostile structure in range, sticky
  var CAND = [];
  sim.findTarget = function (state, h, range, stickyId) {
    var cands = CAND; cands.length = 0;
    var near = sim.enemiesNear(state, h.x, h.y, range + 0.5, NEAR);
    for (var i = 0; i < near.length; i++) {
      var e = near[i];
      if (e.dizzy || e.spawnT > 0.3) continue;
      var d = m.dist(h.x, h.y, e.x, e.y);
      if (d > range + e.r) continue;
      var sc = d;
      if (e.id === stickyId) sc = sc / T.aim.stick - T.aim.stickAdd;
      cands.push([sc, e]);
    }
    for (i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.dead || s.team !== 'enemy' || !(s.hp > 0) || s.untargetable) continue;
      if (s.type === 'portal' && (!s.open || !s.closable)) continue;
      d = m.dist(h.x, h.y, s.x, s.y) - s.r;
      if (d > range) continue;
      sc = d + T.aim.structurePenalty;
      if (s.id === stickyId) sc = sc / T.aim.stick - T.aim.stickAdd;
      cands.push([sc, s]);
    }
    if (!cands.length) return null;
    cands.sort(function (a, b) { return a[0] - b[0] || a[1].id - b[1].id; });
    for (i = 0; i < cands.length && i < 6; i++) {
      var c = cands[i][1];
      if (MAP.los(state.map, h.x, h.y, c.x, c.y, MASK.HSHOT)) return c;
    }
    return null;
  };

  // ---------------------------------------------------------------- damage
  sim.damage = function (state, tgt, amount, src) {
    src = src || {};
    if (!tgt || tgt.dead) return false;
    amount = SQ.hooks.reduce('damage', amount, state, tgt, src);
    if (!(amount > 0)) return false;
    if (tgt.kind === 'hero') return damageHero(state, tgt, amount, src);
    if (tgt.kind === 'enemy') return damageEnemy(state, tgt, amount, src);
    if (tgt.kind === 'structure') return damageStructure(state, tgt, amount, src);
    return false;
  };
  function damageHero(state, h, amount, src) {
    if (h.dizzy || h.hurtT > 0 || h.rollInv > 0 || h.hidden || state.config.god || (state.result && state.result.win)) return false;
    if (h.status.shield > 0) { h.hurtT = 0.35; emit(state, 'shieldBlock', { hero: h, x: h.x, y: h.y }); return false; }
    h.hearts -= 1;
    h.hurtT = T.hero.hurtInvuln; h.stunT = T.hero.hurtStun;
    var dx = h.x - (src.x == null ? h.x - 1 : src.x), dy = h.y - (src.y == null ? h.y : src.y), l = Math.sqrt(dx * dx + dy * dy) || 1;
    if (src.dirX != null) { dx = src.dirX; dy = src.dirY; l = Math.sqrt(dx * dx + dy * dy) || 1; }
    h.vx = dx / l * T.hero.knock; h.vy = dy / l * T.hero.knock; h.rollT = 0;
    state.stats.hits++;
    emit(state, 'heroHurt', { hero: h, src: src, hearts: h.hearts });
    sim.say(state, h, state.rng.pick(['Oops!', 'Hey!', 'Ouch!']), 1.5);
    if (h.hearts <= 0) {
      h.hearts = 0; h.dizzy = true; h.dizzyT = 0; h.reviveT = 0; h.vx = 0; h.vy = 0;
      if (h.hidden) h.hidden = 0;
      state.stats.dizzies++;
      emit(state, 'heroDizzy', { hero: h });
      if (h.level > 1) { h.level--; emit(state, 'levelDown', { hero: h, level: h.level }); }
    }
    return true;
  }
  function damageEnemy(state, e, amount, src) {
    if (e.dizzy || e.spawnT > 0.25) return false;
    var d = SQ.enemies.get(e.type) || {};
    if (d.onHit) { var r = d.onHit(state, e, src, amount); if (r !== undefined) amount = r; }
    if (!(amount > 0)) return false;
    e.hp -= amount; e.hitT = 0.12; e.hits++;
    if (e.firstHitT < 0) e.firstHitT = state.t;
    var kb = (src.knock == null ? 1.5 : src.knock) / (e.mass || 1);
    if (src.dirX != null) { var l = Math.sqrt(src.dirX * src.dirX + src.dirY * src.dirY) || 1; e.kx += src.dirX / l * kb; e.ky += src.dirY / l * kb; }
    else if (src.x != null) { var dx = e.x - src.x, dy = e.y - src.y, l2 = Math.sqrt(dx * dx + dy * dy) || 1; e.kx += dx / l2 * kb; e.ky += dy / l2 * kb; }
    if (e.carry > 0) dropSnack(state, e);
    emit(state, 'enemyHit', { enemy: e, dmg: amount, src: src });
    if (e.hp <= 0) defeatEnemy(state, e, src);
    return true;
  }
  function dropSnack(state, e) {
    e.carry = 0; state.snacks.carried--; state.snacks.dropped++;
    sim.spawnPickup(state, 'snack', e.x, e.y, { pop: true, life: null });
    emit(state, 'snackDropped', { enemy: e, x: e.x, y: e.y });
    e.tgt = null; e.perT = 0;
  }
  function defeatEnemy(state, e, src) {
    var d = SQ.enemies.get(e.type) || {};
    e.hp = 0; e.dizzy = true; e.dizzyT = d.dizzyTime || 1.0; e.mode = 'dizzy'; e.anim = 'dizzy'; e.vx = 0; e.vy = 0;
    e.exitTo = nearestPortal(state, e.x, e.y) || { x: e.home.x, y: e.home.y };
    state.stats.splats++;
    state.stats.points += (d.points || 10) * (e.boss ? 10 : 1);
    var bs = state.stats.bySplat[e.type] || (state.stats.bySplat[e.type] = { n: 0, hits: 0, underFire: 0, life: 0 });
    bs.n++; bs.hits += e.hits; bs.underFire += state.t - (e.firstHitT < 0 ? state.t : e.firstHitT); bs.life += e.t;
    // drops
    if (!(state.result && state.result.win)) {
      var worth = (d.worth == null ? 1 : d.worth) * state.diff.dropMul, n = Math.floor(worth) + (state.rng.chance(worth % 1) ? 1 : 0);
      for (var k = 0; k < n; k++) sim.spawnPickup(state, 'orange', e.x, e.y, { pop: true, life: T.drops.orangeLife });
      var hurt = state.heroes.some(function (h) { return h.hearts < h.maxHearts; });
      if (hurt && state.rng.chance(state.diff.heartDrop * (d.heartMul || 1))) sim.spawnPickup(state, 'heart', e.x, e.y, { pop: true, life: 20 });
      if (d.powerDrop && state.rng.chance(d.powerDrop)) {
        var types = {}; for (var pt in T.drops.powerTypes) if (SQ.pickups.has(pt)) types[pt] = T.drops.powerTypes[pt];
        var tp = state.rng.weighted(types);
        if (tp) sim.spawnPickup(state, tp, e.x, e.y, { pop: true, life: 25 });
      }
      if (d.drops) for (var q = 0; q < d.drops.length; q++) { var dr = d.drops[q]; if (state.rng.chance(dr.chance == null ? 1 : dr.chance)) sim.spawnPickup(state, dr.type, e.x, e.y, { pop: true, life: dr.life === undefined ? 25 : dr.life }); }
    }
    if (d.onDefeat) d.onDefeat(state, e, src);
    if (e.boss) { state.mission.bossDefeated = true; emit(state, 'bossDefeated', { enemy: e }); }
    SQ.hooks.run('enemyDefeat', state, e);
    emit(state, 'enemySplat', { enemy: e, by: src.owner || 0, heroIdx: src.heroIdx == null ? -1 : src.heroIdx, x: e.x, y: e.y });
    if (src.ownerKind === 'hero') { var hh = state.heroes[src.heroIdx]; if (hh && state.rng.chance(0.25)) sim.say(state, hh, 'Splat!', 3); }
  }
  sim.defeat = defeatEnemy;
  function damageStructure(state, s, amount, src) {
    if (!(s.hp > 0) || s.dead) return false;
    if (s.team === 'hero') return false;
    if (src.team === 'enemy') return false;
    var d = SQ.structures.get(s.type) || {};
    if (d.onHit) { var r = d.onHit(state, s, src, amount); if (r !== undefined) amount = r; }
    if (!(amount > 0)) return false;
    s.hp -= amount; s.hitT = 0.12;
    emit(state, 'structureHit', { s: s, dmg: amount });
    if (s.hp <= 0) {
      s.hp = 0;
      if (d.onDestroy) d.onDestroy(state, s, src);
      if (s.type === 'portal') closePortal(state, s);
      else {
        if (d.loot) for (var lt in d.loot) for (var k = 0; k < d.loot[lt]; k++) sim.spawnPickup(state, lt, s.x, s.y, { pop: true, life: T.drops.orangeLife });
        if (s.loot) sim.spawnPickup(state, s.loot, s.x, s.y, { pop: true, life: null });
        sim.removeStructure(state, s);
      }
      emit(state, 'structureDestroyed', { s: s });
      if (s.type === 'crate' || s.type === 'fence') emit(state, 'crateBreak', { s: s, x: s.x, y: s.y });
    }
    return true;
  }
  function closePortal(state, s) {
    s.open = false; s.hp = 0;
    var c = circleOf(state, s); if (c) MAP.setCircleOn(state.map, c, false);
    for (var i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (!e.dizzy && m.dist(e.x, e.y, s.x, s.y) < 3.5) defeatEnemy(state, e, { team: 'hero', x: s.x, y: s.y });
    }
    emit(state, 'portalClosed', { s: s, x: s.x, y: s.y });
    sim.checkpoint(state);
  }
  function nearestPortal(state, x, y) {
    var best = null, bd = Infinity;
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type !== 'portal' || !s.open || s.dead) continue;
      var d = m.dist2(x, y, s.x, s.y);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  sim.nearestPortal = nearestPortal;

  sim.splash = function (state, x, y, radius, dmg, src) {
    src = Object.assign({}, src, { x: x, y: y, dirX: undefined, dirY: undefined });
    var i;
    if (src.team === 'enemy') {
      for (i = 0; i < state.heroes.length; i++) {
        var h = state.heroes[i];
        if (m.dist(h.x, h.y, x, y) <= radius + h.r) damageHero(state, h, 1, src);
      }
    } else {
      var near = sim.enemiesNear(state, x, y, radius + 0.6, []);
      for (i = 0; i < near.length; i++) {
        var e = near[i];
        if (m.dist(e.x, e.y, x, y) <= radius + e.r) sim.damage(state, e, dmg, src);
      }
      for (i = 0; i < state.structures.length; i++) {
        var s = state.structures[i];
        if (s.dead || !(s.hp > 0) || s.team === 'hero') continue;
        if (m.dist(s.x, s.y, x, y) <= radius + s.r) sim.damage(state, s, dmg, src);
      }
    }
    emit(state, 'splash', { x: x, y: y, r: radius, team: src.team, weapon: src.weapon || '', big: radius >= 1.8 });
    if (radius >= 1.8) emit(state, 'shake', { amount: Math.min(1, radius / 3), time: 0.35 });
  };

  // ---------------------------------------------------------------- hideouts (dens)
  function insideDen(state, h) {
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type === 'hideout' && !s.dead && m.dist(h.x, h.y, s.x, s.y) <= T.hideout.radius) return s;
    }
    return null;
  }
  sim.insideDen = insideDen;
  function revealHero(state, h, reason) {
    var den = h.hidden; h.hidden = 0; h.healT = 0;
    if (reason === 'fire') h.hideBlock = true;
    emit(state, 'heroReveal', { hero: h, den: den, reason: reason });
  }
  function updateDens(state) {
    var H = T.hideout, i, k;
    for (i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type !== 'hideout' || s.dead) continue;
      var occ = 0;
      for (k = 0; k < state.heroes.length; k++) {
        var h = state.heroes[k];
        if (!h.dizzy && !h.hideBlock && m.dist(h.x, h.y, s.x, s.y) <= H.radius) occ++;
      }
      s.occupants = occ;
      if (s.den === 'ready') { if (occ) { s.den = 'shelter'; emit(state, 'denShelter', { den: s }); } }
      else if (s.den === 'shelter') {
        if (occ) s.left -= DT;
        else { s.left = Math.min(H.shelter, s.left + H.refill * DT); if (s.left >= H.shelter) s.den = 'ready'; }
        if (s.left <= 0) {
          s.left = 0; s.den = 'bare'; s.regrowT = H.regrow;
          MAP.setCircleMask(state.map, circleOf(state, s), MASK.ENEMY);
          emit(state, 'denBare', { den: s });
        }
      } else if (s.den === 'bare') {
        s.regrowT -= DT;
        if (s.regrowT <= 0) { s.den = 'ready'; s.left = H.shelter; MAP.setCircleMask(state.map, circleOf(state, s), MASK.ENEMY | MASK.ESHOT); emit(state, 'denRegrow', { den: s }); }
      }
    }
    for (k = 0; k < state.heroes.length; k++) {
      h = state.heroes[k];
      var den = h.dizzy ? null : insideDen(state, h);
      if (!den) { if (h.hidden) revealHero(state, h, 'left'); h.hideBlock = false; continue; }
      var ok = den.den === 'shelter' && !h.hideBlock;
      if (ok && h.hidden !== den.id) { h.hidden = den.id; h.healT = 0; state.stats.hidden++; emit(state, 'heroHide', { hero: h, den: den }); }
      else if (!ok && h.hidden) revealHero(state, h, den.den === 'bare' ? 'leaves' : 'blocked');
      if (h.hidden) {
        h.healT += DT;
        if (h.healT >= H.healEvery) { h.healT = 0; if (h.hearts < h.maxHearts) { h.hearts++; emit(state, 'heroHeal', { hero: h }); } }
      }
    }
  }

  // ---------------------------------------------------------------- friends
  function updateFriends(state) {
    for (var i = 0, slots = [0, 0]; i < state.friends.length; i++) {
      var f = state.friends[i], d = SQ.friends.get(f.type) || {};
      if (!state.heroes[f.leader]) f.leader = 0;
      var h = state.heroes[f.leader];
      f.slot = slots[f.leader] = (slots[f.leader] || 0) + 1;
      if (d.update && d.update(state, f, DT) === true) continue;
      // follow the trail
      var want = f.slot * 0.85, acc = 0, tx = h.x, ty = h.y, px = h.x, py = h.y;
      for (var k = h.trail.length - 1; k >= 0; k--) {
        var p = h.trail[k], seg = m.dist(px, py, p.x, p.y);
        if (acc + seg >= want) { var t = (want - acc) / (seg || 1); tx = px + (p.x - px) * t; ty = py + (p.y - py) * t; acc = want; break; }
        acc += seg; px = p.x; py = p.y; tx = px; ty = py;
      }
      var dx = tx - f.x, dy = ty - f.y, dl = Math.sqrt(dx * dx + dy * dy);
      var sp = Math.max((d.speed || 4.6), h.speedNow * 1.15);
      if (m.dist(f.x, f.y, h.x, h.y) > 7 + f.slot * 0.85 || f.stuckT > 1.5) { // never lost: hop to the leader
        var nw = MAP.nearestWalkable(state.map, h.x - Math.cos(h.moveAngle) * 0.8, h.y - Math.sin(h.moveAngle) * 0.8, MASK.HERO, 3) || h;
        f.x = nw.x; f.y = nw.y; f.stuckT = 0; f.hop = 1; emit(state, 'friendHop', { friend: f });
      } else if (dl > 0.15) {
        var v = Math.min(sp, dl * 6);
        f.vx = dx / dl * v; f.vy = dy / dl * v;
        var ox = f.x, oy = f.y;
        MAP.move(state.map, f, f.vx * DT, f.vy * DT, MASK.HERO);
        if (m.dist2(ox, oy, f.x, f.y) < (v * DT * 0.3) * (v * DT * 0.3) && dl > 1.5) f.stuckT += DT; else f.stuckT = Math.max(0, f.stuckT - DT);
        var fx = f.vx - f.vy; if (Math.abs(fx) > 0.1) f.face = fx > 0 ? 1 : -1;
        f.anim = 'run';
      } else { f.vx = f.vy = 0; f.anim = 'idle'; }
      f.hop = Math.max(0, f.hop - DT * 3);
      // throw oranges
      f.fireCd -= DT;
      if (f.fireCd <= 0) {
        var range = d.range || 5, near = sim.enemiesNear(state, f.x, f.y, range, NEAR), best = null, bd = Infinity;
        for (k = 0; k < near.length; k++) {
          var e = near[k]; if (e.dizzy || e.spawnT > 0.3) continue;
          var dd = m.dist2(f.x, f.y, e.x, e.y);
          if (dd < bd && MAP.los(state.map, f.x, f.y, e.x, e.y, MASK.HSHOT)) { bd = dd; best = e; }
        }
        if (best) {
          var a = Math.atan2(best.y - f.y, best.x - f.x);
          sim.spawnProjectile(state, { team: 'hero', owner: f.id, ownerKind: 'friend', weapon: d.weapon || 'orange', sprite: d.sprite || 'orange',
            x: f.x, y: f.y, z: 0.4, angle: a, speed: d.shotSpeed || 9, range: range + 0.5, dmg: d.damage || 1, r: 0.14, knock: 1, scale: 0.8 });
          f.fireCd = 1 / (d.rate || 0.9);
          var fxs = Math.cos(a) - Math.sin(a); if (Math.abs(fxs) > 0.05) f.face = fxs > 0 ? 1 : -1;
          emit(state, 'shoot', { shooter: f, team: 'hero', weapon: 'orange', x: f.x, y: f.y, angle: a, level: 1, count: 1 });
        } else f.fireCd = 0.2;
      }
    }
  }

  // ---------------------------------------------------------------- enemies
  function updateEnemies(state) {
    var dt = DT, i, e, d;
    for (i = 0; i < state.enemies.length; i++) {
      e = state.enemies[i];
      if (e.dead) continue;
      e.t += dt;
      e.hitT = Math.max(0, e.hitT - dt); e.atkCd -= dt; e.modeT -= dt;
      if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowMul = 1; }
      if (e.dizzy) {
        e.dizzyT -= dt;
        if (!e.sucked && e.dizzyT <= 0) { e.sucked = true; e.modeT = 0.45; e.mode = 'sucked'; emit(state, 'enemySucked', { enemy: e, to: e.exitTo }); }
        if (e.sucked && e.modeT <= 0) { e.dead = true; emit(state, 'enemyGone', { enemy: e, x: e.x, y: e.y, to: e.exitTo }); continue; }
        e.kx *= 0.85; e.ky *= 0.85;
        MAP.move(state.map, e, e.kx * dt, e.ky * dt, MASK.ENEMY);
        continue;
      }
      d = SQ.enemies.get(e.type) || {};
      if (e.spawnT > 0) {
        e.spawnT -= dt;
        MAP.move(state.map, e, e.vx * dt, e.vy * dt, MASK.ENEMY);
        continue;
      }
      if (e.stunT > 0) { e.stunT -= dt; e.vx = 0; e.vy = 0; if (e.anim !== 'dizzy') e.anim = d.stunAnim || 'dizzy'; }
      else {
        e.perT -= dt;
        if (e.perT <= 0) { e.perT = 0.2; if (d.perceive) d.perceive(state, e); else ai.perceive(state, e); }
        // hideout rule, enforced for every invader type: a hidden hero is never a target
        if (e.tgt && e.tgt.k === 'hero') { var th = state.heroes[e.tgt.i]; if (!th || th.hidden) { if (th) ai.loseTarget(state, e, th); else e.tgt = null; } }
        if (d.update) d.update(state, e, dt); else ai.basic(state, e, dt);
        unwedge(state, e);
      }
      var sm = e.slowT > 0 ? e.slowMul : 1;
      var spm = MAP.speedAt(state.map, e.x, e.y);
      MAP.move(state.map, e, (e.vx * sm * spm + e.kx) * dt, (e.vy * sm * spm + e.ky) * dt, MASK.ENEMY);
      var kd = Math.exp(-9 * dt); e.kx *= kd; e.ky *= kd;
      var fx = e.vx - e.vy; if (Math.abs(fx) > 0.08 && !e.lockFace) e.face = fx > 0 ? 1 : -1;
    }
    separate(state);
  }
  // anti-wedge, for every walker: one that wants to walk but has gone nowhere for 1.5 s (squeezed between a prop
  // and a cliff, its zigzag pushing it into the wall) follows the plain flow field to its target for 1 s
  var WG = { x: 0, y: 0 };
  function unwedge(state, e) {
    var v = e.vars, t = e.tgt;
    if (!t || e.boss || (e.mode && e.mode !== 'run') || e.token === false || e.vx * e.vx + e.vy * e.vy < 0.5) { v.wgT = -1; return; }
    if (!(v.wgT >= 0) || m.dist2(e.x, e.y, v.wgX, v.wgY) > 0.36) { v.wgX = e.x; v.wgY = e.y; v.wgT = e.t; v.wgN = 0; }
    else if (e.t - v.wgT > 1.5) { v.wgU = e.t + 1; v.wgT = e.t; v.wgN = (v.wgN || 0) + 1; }
    if (!(v.wgU > e.t)) return;
    var f = null;
    if (t.k === 'hero') f = sim.field(state, 'hero' + t.i);
    else if (t.k === 'palace') f = sim.field(state, 'palace');
    else if (t.x != null) f = MAP.fieldTo(state.map, t.x, t.y, MASK.ENEMY);
    if (!f) return;
    if (v.wgN >= 4) {
      // still boxed in after 6 s (a closed pocket between a den and a cliff): hop out to the nearest tile the
      // field reaches, like a friend hopping back to the line
      var bi = -1, bj = -1, bs = Infinity, ci = Math.floor(e.x), cj = Math.floor(e.y);
      for (var j = cj - 4; j <= cj + 4; j++) for (var i = ci - 4; i <= ci + 4; i++) {
        if (!MAP.inBounds(state.map, i, j) || !(MAP.fieldDist(state.map, f, i + 0.5, j + 0.5) < Infinity)) continue;
        if (!MAP.freeCircle(state.map, i + 0.5, j + 0.5, e.r + 0.05, MASK.ENEMY)) continue;
        var sc = (i + 0.5 - e.x) * (i + 0.5 - e.x) + (j + 0.5 - e.y) * (j + 0.5 - e.y);
        if (sc < bs) { bs = sc; bi = i; bj = j; }
      }
      if (bi >= 0) { e.x = bi + 0.5; e.y = bj + 0.5; v.wgN = 0; v.wgU = -1; v.wgX = e.x; v.wgY = e.y; v.wgT = e.t; sim.say(state, e, 'Hup!', 3); return; }
    }
    if (MAP.flow(state.map, f, e.x, e.y, WG) < 0 || (!WG.x && !WG.y)) return;
    var sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    e.vx = WG.x * sp; e.vy = WG.y * sp;
  }
  function separate(state) {
    var near = [], i, k;
    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (e.dead || e.dizzy) continue;
      state._hash.query(e.x, e.y, 1.6, near);
      var px = 0, py = 0;
      for (k = 0; k < near.length; k++) {
        var o = near[k];
        if (o === e || o.dead || o.dizzy) continue;
        var dx = e.x - o.x, dy = e.y - o.y, rr = e.r + o.r, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        var dl = Math.sqrt(d2);
        if (dl < 1e-4) { dx = (e.id % 7) - 3 + 0.5; dy = (e.id % 5) - 2 + 0.5; dl = Math.sqrt(dx * dx + dy * dy); }
        var push = (rr - dl) * 0.5 * (o.mass || 1) / ((e.mass || 1) + (o.mass || 1)) * 2;
        px += dx / dl * push; py += dy / dl * push;
      }
      for (k = 0; k < state.heroes.length; k++) {
        var h = state.heroes[k];
        if (h.dizzy) continue;
        dx = e.x - h.x; dy = e.y - h.y; rr = e.r + h.r; d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        dl = Math.sqrt(d2) || 1e-3;
        px += dx / dl * (rr - dl); py += dy / dl * (rr - dl);
      }
      if (px || py) {
        var pl = Math.sqrt(px * px + py * py), mx = 0.2;
        if (pl > mx) { px = px / pl * mx; py = py / pl * mx; }
        MAP.move(state.map, e, px, py, MASK.ENEMY);
      }
    }
  }

  // ---------------------------------------------------------------- AI helpers
  ai.heroVisible = function (state, e, h, sightMul) {
    if (!h || h.dizzy || h.hidden) return false;
    if (e.hunt) return true;
    var s = e.sight * (sightMul || 1) * (e.raid ? 1.4 : 1);
    return m.dist2(e.x, e.y, h.x, h.y) <= s * s;
  };
  // nearest hero that is up and NOT hidden (a hidden hero is never anyone's target). includeHidden = true only for
  // non-hostile uses (e.g. a friend looking for its leader).
  ai.nearestHero = function (state, x, y, maxD, visibleOnly, includeHidden) {
    var best = null, bd = (maxD || Infinity) * (maxD || Infinity);
    for (var i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      if (h.dizzy || (h.hidden && !includeHidden)) continue;
      var d = m.dist2(x, y, h.x, h.y);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  };
  ai.exitPoint = function (state, e) {
    var p = nearestPortal(state, e.x, e.y);
    if (p) return { x: p.x, y: p.y };
    var best = null, bd = Infinity, sp = state.map.spawns;
    for (var k in sp) { var d = m.dist2(e.x, e.y, sp[k].x, sp[k].y); if (d < bd) { bd = d; best = sp[k]; } }
    return best ? { x: best.x, y: best.y } : { x: e.home.x, y: e.home.y };
  };
  // a hero this invader was after has hidden in a den: drop it, show '?', search the last seen spot for a while.
  // The core calls this for EVERY invader type every step (after perceive, before update), so custom behaviours
  // can never keep chasing a hidden hero; they react through def.onLost(state, e, hero) and e.lost {x,y,t,i}.
  ai.loseTarget = function (state, e, hero) {
    e.lost = { x: hero.x, y: hero.y, t: 2.5, i: hero.idx };
    e.tgt = null;
    if ((e.mode === 'windup' || e.mode === 'lunge') && (e.vars.atk || 0) === hero.idx) { e.mode = 'run'; e.vars.hitDone = false; }
    emit(state, 'enemyLost', { enemy: e, hero: hero });
    var d0 = SQ.enemies.get(e.type); if (d0 && d0.onLost) d0.onLost(state, e, hero);
  };
  // default perception: who am I after?
  ai.perceive = function (state, e) {
    var M = state.mission, pal = sim.palace(state);
    if (e.carry > 0) { if (!e.tgt || e.tgt.k !== 'exit') { var ex = ai.exitPoint(state, e); e.tgt = { k: 'exit', x: ex.x, y: ex.y }; } return; }
    var cur = e.tgt && e.tgt.k === 'hero' ? state.heroes[e.tgt.i] : null;
    if (cur && cur.hidden) { ai.loseTarget(state, e, cur); return; }
    if (cur && cur.dizzy) { e.tgt = null; cur = null; }
    var best = null, bd = Infinity;
    for (var i = 0; i < state.heroes.length; i++) {
      var h = state.heroes[i];
      if (!ai.heroVisible(state, e, h, e.lost ? 0.6 : (h === cur ? 1.5 : 1))) continue;
      var dd = m.dist(e.x, e.y, h.x, h.y) * (h === cur ? 0.7 : 1);
      if (dd < bd) { bd = dd; best = h; }
    }
    if (best) {
      if (e.lost) { e.lost = null; emit(state, 'enemyFound', { enemy: e, hero: best }); }
      e.tgt = { k: 'hero', i: best.idx };
      return;
    }
    if (e.lost) {
      e.lost.t -= 0.2;
      if (e.lost.t > 0) return;
      e.lost = null;
      emit(state, 'enemyGiveUp', { enemy: e });
    }
    if (M.type !== 'assault' && pal && state.snacks.stock > 0 && (SQ.enemies.get(e.type) || {}).steals !== false) { e.tgt = { k: 'palace' }; return; }
    if (e.raid || e.hunt) {
      var nh = ai.nearestHero(state, e.x, e.y, Infinity, true);
      if (nh) { e.tgt = { k: 'hero', i: nh.idx }; return; }
    }
    if (m.dist2(e.x, e.y, e.home.x, e.home.y) > 9) e.tgt = { k: 'pt', x: e.home.x, y: e.home.y };
    else e.tgt = null;
  };
  // default behaviour: chase heroes and pounce, raid the palace, carry snacks home, search when lost
  ai.basic = function (state, e, dt) {
    if (e.carry > 0) { ai.flee(state, e, 1); e.anim = 'run'; return; }
    if (e.mode === 'windup' || e.mode === 'lunge') { var th = state.heroes[e.vars.atk || 0]; ai.melee(state, e, th, e.vars.meleeOpts); return; }
    var t = e.tgt;
    if (e.lost) { var r = ai.moveTo(state, e, e.lost.x, e.lost.y, 0.6); if (r < 0.6) ai.wander(state, e, 0.4); e.anim = 'run'; return; }
    if (!t) { ai.wander(state, e, 0.35); return; }
    if (t.k === 'hero') {
      var h = state.heroes[t.i];
      ai.chase(state, e, h, 1);
      ai.melee(state, e, h, null);
    } else if (t.k === 'palace') {
      var pal = sim.palace(state);
      if (!pal) { e.tgt = null; return; }
      if (m.dist(e.x, e.y, pal.x, pal.y) < pal.r + 2.2) ai.moveTo(state, e, pal.x, pal.y, 1);
      else ai.moveField(state, e, sim.field(state, 'palace'), 1);
      ai.steal(state, e);
    } else if (t.k === 'pt' || t.k === 'exit') {
      if (ai.moveTo(state, e, t.x, t.y, 1) < 0.6) e.tgt = null;
    }
    e.anim = e.mode === 'windup' ? 'attack' : 'run';
  };
  ai.moveField = function (state, e, f, speedMul) {
    var d = MAP.flow(state.map, f, e.x, e.y, TMP);
    var s = e.speed * (speedMul == null ? 1 : speedMul);
    e.vx = TMP.x * s; e.vy = TMP.y * s;
    return d;
  };
  ai.moveTo = function (state, e, x, y, speedMul) {
    var dx = x - e.x, dy = y - e.y, d = Math.sqrt(dx * dx + dy * dy), s = e.speed * (speedMul == null ? 1 : speedMul);
    if (d < 0.15) { e.vx = e.vy = 0; return d; }
    if (d < 1.6 || (e.vars.directT || 0) > state.t) { e.vx = dx / d * s; e.vy = dy / d * s; return d; }
    var f = MAP.fieldTo(state.map, x, y, MASK.ENEMY);
    var fd = MAP.flow(state.map, f, e.x, e.y, TMP);
    if (fd < 0) { e.vx = dx / d * s; e.vy = dy / d * s; return d; }
    e.vx = TMP.x * s; e.vy = TMP.y * s;
    return d;
  };
  ai.chase = function (state, e, h, speedMul) {
    if (!h) return;
    var dx = h.x - e.x, dy = h.y - e.y, d = Math.sqrt(dx * dx + dy * dy), s = e.speed * (speedMul == null ? 1 : speedMul);
    var stop = e.r + h.r + 0.12;
    if (!e.token && d < 3.3) { // wait your turn: circle at a polite distance
      var side = (e.id % 2) ? 1 : -1, want = 3.0;
      var tx = -dy / (d || 1) * side, ty = dx / (d || 1) * side, rad = (d - want) * 1.5;
      e.vx = (tx * 0.45 + dx / (d || 1) * rad * 0.5) * s * 0.6; e.vy = (ty * 0.45 + dy / (d || 1) * rad * 0.5) * s * 0.6;
      return;
    }
    if (d <= stop) { e.vx = e.vy = 0; return; }
    if (d < 2.2) { e.vx = dx / d * s; e.vy = dy / d * s; return; }
    var f = sim.field(state, 'hero' + h.idx);
    var fd = MAP.flow(state.map, f, e.x, e.y, TMP);
    if (fd < 0 || (TMP.x === 0 && TMP.y === 0)) { e.vx = dx / d * s; e.vy = dy / d * s; return; }
    e.vx = TMP.x * s; e.vy = TMP.y * s;
  };
  ai.keepDistance = function (state, e, h, min, max, speedMul) {
    if (!h) return;
    var dx = h.x - e.x, dy = h.y - e.y, d = Math.sqrt(dx * dx + dy * dy) || 1, s = e.speed * (speedMul == null ? 1 : speedMul);
    if (d > max) return ai.chase(state, e, h, speedMul);
    if (d < min) {
      e.vx = -dx / d * s; e.vy = -dy / d * s;
      var tx = e.x + e.vx * 0.3, ty = e.y + e.vy * 0.3;
      if (!MAP.walkable(state.map, tx, ty, MASK.ENEMY)) { e.vx = -dy / d * s * 0.7; e.vy = dx / d * s * 0.7; }
      return;
    }
    var side = (e.id % 2) ? 1 : -1;
    e.vx = -dy / d * s * 0.35 * side; e.vy = dx / d * s * 0.35 * side;
  };
  ai.wander = function (state, e, speedMul) {
    var v = e.vars;
    if (!v.wT || v.wT < state.t) { v.wT = state.t + state.rng.range(0.8, 2); v.wA = state.rng.angle(); v.wGo = state.rng.chance(0.7); }
    var s = e.speed * (speedMul == null ? 0.4 : speedMul) * (v.wGo ? 1 : 0);
    e.vx = Math.cos(v.wA) * s; e.vy = Math.sin(v.wA) * s;
    if (e.hitWall) v.wA += Math.PI * 0.7;
  };
  // melee pounce with a visible wind-up. opts {reach, windup, cd, lunge, dmg}
  ai.melee = function (state, e, h, opts) {
    opts = opts || {};
    if (!h) { e.mode = 'run'; return false; }
    var reach = e.r + h.r + (opts.reach == null ? 0.35 : opts.reach);
    var d = m.dist(e.x, e.y, h.x, h.y);
    if (e.mode === 'windup') {
      e.vx = e.vy = 0; e.anim = 'attack';
      if (e.modeT <= 0) {
        e.mode = 'lunge'; e.modeT = 0.14;
        var dl = d || 1; e.kx += (h.x - e.x) / dl * (opts.lunge || 5); e.ky += (h.y - e.y) / dl * (opts.lunge || 5);
        emit(state, 'pounce', { enemy: e, hero: h });
      }
      return true;
    }
    if (e.mode === 'lunge') {
      e.vx = e.vy = 0;
      if (d <= reach + 0.3 && !e.vars.hitDone) { e.vars.hitDone = true; sim.damage(state, h, opts.dmg || 1, { team: 'enemy', owner: e.id, x: e.x, y: e.y, kind: 'melee' }); }
      if (e.modeT <= 0) { e.mode = 'run'; e.atkCd = (opts.cd || 1.1) * (state.diff.id === 'chill' ? 1.4 : 1); e.vars.hitDone = false; }
      return true;
    }
    if (e.token && d <= reach + 0.25 && e.atkCd <= 0 && !h.hidden && !h.dizzy) {
      e.mode = 'windup'; e.modeT = (opts.windup || 0.42) * state.diff.telegraph; e.vars.atk = h.idx; e.vars.meleeOpts = opts;
      e.vx = e.vy = 0;
      emit(state, 'pounceWarn', { enemy: e, hero: h, t: e.modeT });
      return true;
    }
    return false;
  };
  ai.steal = function (state, e) {
    var pal = sim.palace(state);
    if (!pal || e.carry > 0) return false;
    if (m.dist(e.x, e.y, pal.x, pal.y) > pal.r + e.r + 0.45) return false;
    if (state.snacks.stock <= 0) { e.tgt = null; return false; }
    state.snacks.stock--; state.snacks.carried++; e.carry = 1;
    var ex = ai.exitPoint(state, e); e.tgt = { k: 'exit', x: ex.x, y: ex.y };
    emit(state, 'snackStolen', { enemy: e, stock: state.snacks.stock });
    sim.say(state, e, 'Yum!', 3);
    return true;
  };
  ai.flee = function (state, e, speedMul) {
    if (!e.tgt || e.tgt.k !== 'exit') { var ex = ai.exitPoint(state, e); e.tgt = { k: 'exit', x: ex.x, y: ex.y }; }
    var d = ai.moveTo(state, e, e.tgt.x, e.tgt.y, (speedMul || 1) * 0.9);
    if (d < 0.9) {
      e.dead = true; state.snacks.carried--; state.snacks.lost++; e.carry = 0;
      emit(state, 'snackLost', { enemy: e, x: e.x, y: e.y });
      emit(state, 'enemyEscape', { enemy: e });
    }
  };
  ai.shootAt = function (state, e, angle, o) {
    o = o || {};
    return sim.spawnProjectile(state, { team: 'enemy', owner: e.id, ownerKind: 'enemy', weapon: o.weapon || 'acorn', sprite: o.sprite || 'acorn',
      mode: 'straight', x: e.x + Math.cos(angle) * 0.4, y: e.y + Math.sin(angle) * 0.4, z: 0.5, angle: angle, speed: o.speed || 5.5,
      range: o.range || 8, dmg: 1, r: o.r || 0.18, knock: 0, mark: false });
  };
  ai.lobAt = function (state, e, x, y, o) {
    o = o || {};
    return sim.spawnProjectile(state, { team: 'enemy', owner: e.id, ownerKind: 'enemy', weapon: o.weapon || 'acorn', sprite: o.sprite || 'acorn',
      mode: 'lob', x: e.x, y: e.y, z: 0.6, tx: x, ty: y, flight: (o.flight || 1.1) * Math.max(1, state.diff.telegraph * 0.8),
      speed: 6, dmg: 1, r: 0.2, splash: o.splash || 0.75, splashDmg: 1, mark: true });
  };

  // ---------------------------------------------------------------- structures update
  function updateStructures(state) {
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.dead) continue;
      s.hitT = Math.max(0, s.hitT - DT);
      var d = SQ.structures.get(s.type) || {};
      if (d.update && d.update(state, s, DT) === true) continue;
      switch (s.type) {
        case 'pad': updatePad(state, s); break;
        case 'tower': updateTower(state, s); break;
        case 'orangeTree': updateTree(state, s); break;
        case 'cage': updateCage(state, s); break;
      }
    }
  }
  function updatePad(state, s) {
    var occ = null;
    for (var k = 0; k < state.heroes.length; k++) {
      var h = state.heroes[k];
      if (!h.dizzy && h.rollT <= 0 && m.dist(h.x, h.y, s.x, s.y) <= (s.r || 1)) { occ = h; break; }
    }
    if (!occ) { s.progress = Math.max(0, s.progress - DT * 2); s.armed = true; s.warned = false; return; }
    if (!s.armed) return;
    var td = SQ.towers.get(s.tower) || {}, cost;
    if (!s.built) cost = s.cost == null ? (td.cost || 10) : s.cost;
    else if (s.level < (td.maxLevel || 2)) cost = s.upCost == null ? (td.upCost || 15) : s.upCost;
    else return;
    s.need = cost;
    if (state.oranges >= cost) {
      s.progress += DT / (s.buildTime || 1);
      if (s.progress >= 1) {
        state.oranges -= cost; s.progress = 0; s.armed = false;
        if (!s.built) {
          var tw = sim.addStructure(state, 'tower', { x: s.x, y: s.y, tower: s.tower, level: 1, pad: s.id });
          s.built = tw.id; s.level = 1;
          emit(state, 'towerBuilt', { tower: tw, pad: s, hero: occ });
          sim.say(state, occ, 'Boing!', 2);
        } else {
          var t2 = sim.find(state, s.built);
          if (t2) { t2.level++; s.level = t2.level; emit(state, 'towerUpgraded', { tower: t2, pad: s, hero: occ }); }
        }
      }
    } else if (!s.warned) { s.warned = true; emit(state, 'padNeedOranges', { pad: s, hero: occ, cost: cost, have: state.oranges }); }
  }
  sim.towerStats = function (s) {
    var td = SQ.towers.get(s.tower) || {}, st = {};
    for (var k in td) if (k !== 'levels' && typeof td[k] !== 'function') st[k] = td[k];
    if (td.levels && td.levels[s.level]) Object.assign(st, td.levels[s.level]);
    return st;
  };
  function updateTower(state, s) {
    var td = SQ.towers.get(s.tower) || {};
    s.kick = Math.max(0, (s.kick || 0) - DT * 6);
    if (td.update && td.update(state, s, DT) === true) return;
    var st = sim.towerStats(s), i, near;
    if (st.aura) {
      near = sim.enemiesNear(state, s.x, s.y, st.aura, NEAR);
      for (i = 0; i < near.length; i++) { var e = near[i]; e.slowT = 0.25; e.slowMul = Math.min(e.slowT > 0 && e.slowMul < 1 ? e.slowMul : 1, st.slow || 0.5); }
    }
    if (!st.rate) return;
    s.cd -= DT;
    if (s.cd > 0) return;
    var range = st.range || 5;
    near = sim.enemiesNear(state, s.x, s.y, range, NEAR);
    var best = null, bd = Infinity;
    for (i = 0; i < near.length; i++) {
      var en = near[i]; if (en.dizzy || en.spawnT > 0.3) continue;
      var dd = m.dist2(s.x, s.y, en.x, en.y);
      if (dd < bd && (st.lob || MAP.los(state.map, s.x, s.y, en.x, en.y, MASK.HSHOT))) { bd = dd; best = en; }
    }
    if (!best) { s.cd = 0.15; return; }
    var a = Math.atan2(best.y - s.y, best.x - s.x);
    s.aim = a;
    var w = SQ.weapons.get(st.weapon || 'orange') || {};
    sim.spawnProjectile(state, { team: 'hero', owner: s.id, ownerKind: 'tower', weapon: w.id, sprite: st.sprite || w.sprite || w.id,
      mode: st.lob ? 'lob' : (w.kind === 'lob' ? 'lob' : 'straight'), x: s.x, y: s.y, z: 0.9, angle: a, speed: st.speed || w.speed || 10,
      range: range + 0.5, dmg: st.damage || w.damage || 1, r: w.radius || 0.16, splash: st.splash || 0, splashDmg: st.damage || 1,
      tx: best.x + (best.vx || 0) * 0.5, ty: best.y + (best.vy || 0) * 0.5, flight: st.flight || 0, knock: 1.2 });
    s.cd = 1 / st.rate;
    s.kick = 1;
    emit(state, 'shoot', { shooter: s, team: 'hero', weapon: w.id, x: s.x, y: s.y, angle: a, level: s.level, count: 1 });
  }
  function updateTree(state, s) {
    if (s.fruit < s.maxFruit) { s.growT += DT; if (s.growT >= (s.regrow || 10)) { s.growT = 0; s.fruit++; emit(state, 'treeGrow', { tree: s }); } }
    if (s.fruit <= 0) return;
    for (var k = 0; k < state.heroes.length; k++) {
      var h = state.heroes[k];
      if (h.dizzy || m.dist(h.x, h.y, s.x, s.y) > s.r + h.r + 0.45) continue;
      for (var q = 0; q < s.fruit; q++) {
        var a = state.rng.angle();
        var p = sim.spawnPickup(state, 'orange', s.x + Math.cos(a) * 0.5, s.y + Math.sin(a) * 0.5, { pop: true, life: T.drops.orangeLife });
        p.z = 1.2;
      }
      s.fruit = 0; s.growT = 0;
      emit(state, 'treeShake', { tree: s, hero: h });
      break;
    }
  }
  function updateCage(state, s) {
    if (s.open) return;
    var near = false;
    for (var k = 0; k < state.heroes.length; k++) {
      var h = state.heroes[k];
      if (!h.dizzy && m.dist(h.x, h.y, s.x, s.y) <= s.r + h.r + 0.5) { near = h; break; }
    }
    if (near) s.progress += DT / 0.6; else s.progress = Math.max(0, s.progress - DT);
    if (s.progress >= 1) sim.openCage(state, s, near);
  }
  sim.openCage = function (state, s, hero) {
    if (s.open) return;
    s.open = true;
    var c = circleOf(state, s); if (c) MAP.setCircleOn(state.map, c, false);
    var leader = hero ? hero.idx : 0;
    var f = sim.addFriend(state, s.friend, s.x, s.y, leader);
    f.hop = 1;
    emit(state, 'cageOpen', { s: s, friend: f });
    emit(state, 'friendFreed', { friend: f, hero: hero || null });
    sim.say(state, f, 'Thank you!', 3);
  };

  // ---------------------------------------------------------------- projectiles
  function updateProjectiles(state) {
    var map = state.map, dt = DT, list = state.projectiles, near = NEAR;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.dead) continue;
      p.age += dt; p.spin += dt * 10;
      var pb = p.behave ? SQ.projectiles.get(p.behave) : null;
      if (pb && pb.update && pb.update(state, p, dt) === true) continue; // custom motion owns this step
      if (p.dead) continue;
      if (p.mode === 'lob') { // exact ballistic arc: lands on (tx,ty) after exactly p.flight seconds
        var at = Math.min(p.age, p.flight);
        p.x = p.x0 + p.vx * at; p.y = p.y0 + p.vy * at;
        p.z = Math.max(0, p.z0 + p.vz0 * at - p.g * at * at / 2); p.vz = p.vz0 - p.g * at;
        if (p.age >= p.flight - 1e-9) { p.x = p.tx; p.y = p.ty; p.z = 0; landLob(state, p); }
        continue;
      }
      if (p.age >= p.life) { p.dead = true; emit(state, 'projEnd', { p: p, x: p.x, y: p.y, team: p.team, sprite: p.sprite }); continue; }
      var nx = p.x + p.vx * dt, ny = p.y + p.vy * dt;
      var mask = p.team === 'hero' ? MASK.HSHOT : MASK.ESHOT;
      var hit = MAP.raycast(map, p.x, p.y, nx, ny, mask, false);
      var hitT = hit ? hit.t : 1, hx = hit ? hit.x : nx, hy = hit ? hit.y : ny;
      var hnx = hit ? hit.nx : 0, hny = hit ? hit.ny : 0, howner = hit ? hit.owner : 0;
      // actors along the segment (up to the wall)
      var victim = null, vt = 2;
      if (p.team === 'hero') {
        state._hash.query((p.x + hx) / 2, (p.y + hy) / 2, 1.4 + m.dist(p.x, p.y, hx, hy) / 2, near);
        for (var k = 0; k < near.length; k++) {
          var e = near[k];
          if (e.dead || e.dizzy || e.spawnT > 0.25 || p.hit.indexOf(e.id) >= 0) continue;
          if (m.segCircle(p.x, p.y, hx, hy, e.x, e.y, e.r + p.r)) {
            var tt = projT(p.x, p.y, hx, hy, e.x, e.y);
            if (tt < vt) { vt = tt; victim = e; }
          }
        }
      } else {
        for (k = 0; k < state.heroes.length; k++) {
          var h = state.heroes[k];
          if (h.dizzy || h.hidden || h.rollInv > 0 || p.hit.indexOf(h.id) >= 0) continue;
          if (m.segCircle(p.x, p.y, hx, hy, h.x, h.y, h.r + p.r)) { tt = projT(p.x, p.y, hx, hy, h.x, h.y); if (tt < vt) { vt = tt; victim = h; } }
        }
      }
      if (victim) {
        var dirX = p.vx, dirY = p.vy;
        p.x = p.x + (hx - p.x) * vt; p.y = p.y + (hy - p.y) * vt;
        p.hit.push(victim.id);
        if (pb && pb.onHit && pb.onHit(state, p, victim) === true) { if (!p.dead) { p.x += p.vx * dt * (1 - vt); p.y += p.vy * dt * (1 - vt); } emit(state, 'projHit', { p: p, x: p.x, y: p.y, z: p.z, team: p.team, sprite: p.sprite, target: victim.id, on: victim.kind }); continue; }
        if (p.splash > 0) { sim.splash(state, p.x, p.y, p.splash, p.splashDmg, projSrc(p)); }
        else sim.damage(state, victim, p.dmg, projSrc(p, dirX, dirY));
        emit(state, 'projHit', { p: p, x: p.x, y: p.y, z: p.z, team: p.team, sprite: p.sprite, target: victim.id, on: victim.kind });
        if (p.mode === 'bounce' && p.bounces > 0) { p.bounces--; bounceToNext(state, p, victim); }
        else if (p.pierce > 0) { p.pierce--; p.x += p.vx * dt * 0.2; p.y += p.vy * dt * 0.2; }
        else p.dead = true;
        continue;
      }
      if (hit && pb && pb.onWall && pb.onWall(state, p, hit) === true) { if (!p.dead) { p.x = hx + hnx * 0.02; p.y = hy + hny * 0.02; } continue; }
      if (hit) {
        // structure or crate hit?
        if (howner) { var s = sim.find(state, howner); if (s && s.kind === 'structure') sim.damage(state, s, p.dmg, projSrc(p, p.vx, p.vy)); }
        if (p.mode === 'bounce' && p.bounces > 0) {
          p.bounces--;
          p.x = hx + hnx * 0.02; p.y = hy + hny * 0.02;
          var dot = p.vx * hnx + p.vy * hny;
          p.vx -= 2 * dot * hnx; p.vy -= 2 * dot * hny;
          p.hit.length = 0;
          emit(state, 'projBounce', { p: p, x: p.x, y: p.y });
        } else {
          p.x = hx; p.y = hy; p.dead = true;
          if (p.splash > 0) sim.splash(state, hx, hy, p.splash, p.splashDmg, projSrc(p));
          emit(state, 'projHit', { p: p, x: hx, y: hy, z: p.z, team: p.team, sprite: p.sprite, target: howner, on: 'wall' });
        }
        continue;
      }
      p.x = nx; p.y = ny;
    }
  }
  function projT(ax, ay, bx, by, cx, cy) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    return l2 > 0 ? m.clamp(((cx - ax) * dx + (cy - ay) * dy) / l2, 0, 1) : 0;
  }
  function projSrc(p, dx, dy) {
    return { team: p.team, owner: p.owner, ownerKind: p.ownerKind, heroIdx: p.heroIdx, x: p.x, y: p.y, dirX: dx, dirY: dy, knock: p.knock, kind: p.mode, weapon: p.weapon };
  }
  function bounceToNext(state, p, from) {
    var near = sim.enemiesNear(state, p.x, p.y, 5, []), best = null, bd = Infinity;
    for (var k = 0; k < near.length; k++) {
      var e = near[k];
      if (e === from || e.dizzy || p.hit.indexOf(e.id) >= 0) continue;
      var d = m.dist2(p.x, p.y, e.x, e.y);
      if (d < bd && MAP.los(state.map, p.x, p.y, e.x, e.y, MASK.HSHOT)) { bd = d; best = e; }
    }
    var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (best) { var a = Math.atan2(best.y - p.y, best.x - p.x); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; }
    else { p.vx = -p.vx; p.vy = -p.vy; }
    p.age = Math.min(p.age, p.life * 0.4);
    emit(state, 'projBounce', { p: p, x: p.x, y: p.y });
  }
  function landLob(state, p) {
    p.dead = true;
    var src = projSrc(p);
    if (p.splash > 0) sim.splash(state, p.x, p.y, p.splash, p.splashDmg, src);
    else {
      if (p.team === 'hero') {
        var near = sim.enemiesNear(state, p.x, p.y, 1.2, []);
        for (var k = 0; k < near.length; k++) if (m.dist(near[k].x, near[k].y, p.x, p.y) <= near[k].r + p.r + 0.2) { sim.damage(state, near[k], p.dmg, src); break; }
      } else {
        for (k = 0; k < state.heroes.length; k++) { var h = state.heroes[k]; if (m.dist(h.x, h.y, p.x, p.y) <= h.r + p.r + 0.2) sim.damage(state, h, 1, src); }
      }
    }
    emit(state, 'projLand', { p: p, x: p.x, y: p.y, team: p.team, sprite: p.sprite, splash: p.splash, big: p.big });
  }

  // ---------------------------------------------------------------- pickups
  function updatePickups(state) {
    var dt = DT;
    for (var i = 0; i < state.pickups.length; i++) {
      var p = state.pickups[i];
      if (p.dead) continue;
      p.age += dt;
      if (p.life != null && p.age >= p.life) { p.dead = true; emit(state, 'pickupExpire', { pickup: p }); continue; }
      if (p.z > 0 || p.vz > 0) {
        p.vz -= 18 * dt; p.z += p.vz * dt;
        if (p.z <= 0) { p.z = 0; p.vz = p.vz < -3 ? -p.vz * 0.3 : 0; p.vx *= 0.5; p.vy *= 0.5; }
      }
      if (p.type === 'snack' && p.age > (state.diff.id === 'chill' ? 6 : 10)) { // snacks hop home by themselves
        var pal = sim.palace(state);
        if (pal) {
          var dx = pal.x - p.x, dy = pal.y - p.y, dl = Math.sqrt(dx * dx + dy * dy);
          if (dl < pal.r + 0.4) { p.dead = true; returnSnack(state, p, null); continue; }
          p.vx = dx / dl * 3; p.vy = dy / dl * 3; p.x += p.vx * dt; p.y += p.vy * dt;
          continue;
        }
      }
      // attraction
      var best = null, bd = Infinity;
      for (var k = 0; k < state.heroes.length; k++) {
        var h = state.heroes[k];
        if (h.dizzy) continue;
        var range = h.status.magnet > 0 ? T.power.magnetRange : T.power.pickupRange;
        var d = m.dist(h.x, h.y, p.x, p.y);
        if (d <= range && d < bd) { bd = d; best = h; }
      }
      if (best && p.z <= 0.05) {
        var pd = SQ.pickups.get(p.type) || {};
        if (bd <= best.r + 0.4) {
          if (applyPickup(state, best, p, pd)) { p.dead = true; continue; }
        } else if (!(pd.noAttract) && canUse(state, best, p, pd)) {
          var sp = best.status.magnet > 0 ? 11 : 6;
          p.x += (best.x - p.x) / bd * sp * dt; p.y += (best.y - p.y) / bd * sp * dt; p.attract = best.idx;
          continue;
        }
      }
      p.attract = -1;
      if (p.vx || p.vy) {
        MAP.move(state.map, p, p.vx * dt, p.vy * dt, MASK.WALK);
        p.vx *= 0.92; p.vy *= 0.92;
        if (Math.abs(p.vx) + Math.abs(p.vy) < 0.05) p.vx = p.vy = 0;
      }
    }
  }
  function canUse(state, h, p, d) {
    if (d.canUse) return d.canUse(state, h, p);
    if (d.kind === 'heart') return h.hearts < h.maxHearts;
    return true;
  }
  function returnSnack(state, p, h) {
    state.snacks.dropped--; state.snacks.stock++;
    emit(state, 'snackSaved', { hero: h, x: p.x, y: p.y, stock: state.snacks.stock });
  }
  function applyPickup(state, h, p, d) {
    if (!canUse(state, h, p, d)) return false;
    var ok = true;
    if (d.apply) ok = d.apply(state, h, p) !== false;
    else switch (d.kind || p.type) {
      case 'orange': state.oranges += p.value || 1; state.stats.orangesTaken += p.value || 1; break;
      case 'heart': h.hearts = Math.min(h.maxHearts, h.hearts + 1); break;
      case 'bomb': h.specials = Math.min(9, h.specials + 1); break;
      case 'weapon':
        var w = SQ.weapons.get(p.weapon) || SQ.weapons.get('triple');
        if (!w) { ok = false; break; }
        h.weapon = w.id; h.weaponT = w.duration || 12;
        emit(state, 'weaponGet', { hero: h, weapon: w.id });
        sim.say(state, h, 'Wow!', 2);
        break;
      case 'power':
        if (h.level < 3) { h.level++; emit(state, 'levelUp', { hero: h, level: h.level }); }
        else state.oranges += 3;
        emit(state, 'powerUp', { hero: h, power: 'power', level: h.level });
        break;
      case 'status':
        var key = d.status || p.type;
        h.status[key] = (T.power[key] || 8);
        emit(state, 'powerUp', { hero: h, power: key, t: h.status[key] });
        break;
      case 'snack': returnSnack(state, p, h); break;
      default: break;
    }
    if (!ok) return false;
    SQ.hooks.run('pickup', state, h, p);
    emit(state, 'pickup', { hero: h, pickup: p, item: p.type, x: p.x, y: p.y });
    return true;
  }
  sim.applyPickup = function (state, h, p) { return applyPickup(state, h, p, SQ.pickups.get(p.type) || {}); };

  function ringStep(state, tg) {
    tg.r = Math.min(tg.r1, tg.r + tg.grow * DT);
    if (!(tg.dmg > 0)) return;
    var list = tg.team === 'enemy' ? state.heroes : sim.enemiesNear(state, tg.x, tg.y, tg.r + tg.w + 1, []);
    for (var k = 0; k < list.length; k++) {
      var a = list[k];
      if (a.dead || a.dizzy || tg.hitIds.indexOf(a.id) >= 0) continue;
      var d = m.dist(a.x, a.y, tg.x, tg.y);
      if (Math.abs(d - tg.r) > tg.w / 2 + a.r) continue;
      tg.hitIds.push(a.id);
      sim.damage(state, a, tg.dmg, { team: tg.team, owner: tg.owner, x: tg.x, y: tg.y, knock: tg.knock, kind: 'shockwave' });
    }
  }
  function updateTelegraphs(state) {
    for (var i = 0; i < state.telegraphs.length; i++) {
      var tg = state.telegraphs[i];
      tg.t -= DT;
      if (tg.grow && !tg.dead) ringStep(state, tg);
      if (tg.t <= 0 && !tg.dead) { if (tg.grow) tg.r = tg.r1; tg.dead = true; emit(state, 'telegraphEnd', { tg: tg }); }
    }
  }

  // ---------------------------------------------------------------- spawning: queue, raids from the screen edges
  function updateSpawnQueue(state) {
    var q = state.spawnQueue;
    for (var i = 0; i < q.length; i++) {
      var s = q[i];
      s.delay -= DT;
      if (s.delay > 0) continue;
      s.done = true;
      var x = s.x, y = s.y, spawnT = 0, vx = 0, vy = 0;
      if (s.portal) {
        var p = sim.find(state, s.portal);
        if (!p || !p.open) { p = nearestPortal(state, x, y); }
        if (!p) { sim.raid(state, { from: 'edge', enemies: [[s.type, 1]], hunt: s.hunt }, s.wave); continue; }
        var a = state.rng.angle();
        x = p.x + Math.cos(a) * 0.3; y = p.y + Math.sin(a) * 0.3; spawnT = 0.5;
        // walk out of the portal toward open ground
        var out = MAP.nearestWalkable(state.map, p.x + Math.cos(a) * (p.r + 0.9), p.y + Math.sin(a) * (p.r + 0.9), MASK.ENEMY, 3) || { x: x, y: y };
        vx = (out.x - x) / 0.5; vy = (out.y - y) / 0.5;
        if (!MAP.walkable(state.map, x, y, MASK.ENEMY)) { x = out.x; y = out.y; vx = vy = 0; }
      }
      var e = sim.spawnEnemy(state, s.type, x, y, { wave: s.wave, party: s.party, raid: s.raid, hunt: s.hunt, from: s.from, spawnT: spawnT });
      e.vx = vx; e.vy = vy;
      if (!s.portal) MAP.resolve(state.map, e, MASK.ENEMY);
    }
    if (q.length) state.spawnQueue = q.filter(function (s) { return !s.done; });
  }
  function updateRaids(state) {
    for (var i = 0; i < state.raids.length; i++) {
      var r = state.raids[i];
      r.t -= DT;
      if (r.t > 0) continue;
      r.done = true;
      // a hero walked onto the entry point during the warning: enter from the same side, away from the heroes
      var hd = Infinity;
      for (var q = 0; q < state.heroes.length; q++) hd = Math.min(hd, m.dist(r.x, r.y, state.heroes[q].x, state.heroes[q].y));
      if (hd < T.raid.minHeroDist * 0.75) {
        var np = sim.pickEdgePoint(state, r.side);
        if (np) { r.x = np.x; r.y = np.y; r.angle = np.angle; r.outside = np.outside; r.moved = true; }
      }
      var k = 0;
      for (var g = 0; g < r.list.length; g++) for (var c = 0; c < r.list[g][1]; c++) {
        var a = state.rng.angle(), rad = state.rng.range(0, T.raid.spread);
        var p = MAP.nearestWalkable(state.map, r.x + Math.cos(a) * rad, r.y + Math.sin(a) * rad, MASK.ENEMY, 3) || { x: r.x, y: r.y };
        if (!MAP.passableTile(state.map, Math.floor(p.x), Math.floor(p.y), MASK.ENEMY)) p = { x: r.x, y: r.y };
        state.spawnQueue.push({ type: r.list[g][0], x: p.x + state.rng.range(-0.25, 0.25), y: p.y + state.rng.range(-0.25, 0.25), delay: k * T.raid.interval,
          wave: r.wave, party: r.id, raid: true, hunt: r.hunt, from: 'edge' });
        k++;
      }
      emit(state, 'raidArrive', { raid: r, x: r.x, y: r.y, count: r.count });
    }
    if (state.raids.length) state.raids = state.raids.filter(function (r) { return !r.done; });
  }
  var SIDES = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0], topLeft: [-1, -1], topRight: [1, -1], bottomLeft: [-1, 1], bottomRight: [1, 1] };
  var SIDE_NAMES = Object.keys(SIDES), CORNERS = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
  sim.SIDES = SIDES;
  sim.pickEdgePoint = function (state, side) {
    if (!side || side === 'any' || side === 'edge' || side === 'random') {
      var opts = SIDE_NAMES.filter(function (s) { return s !== state.lastSide; });
      side = state.rng.pick(opts);
    } else if (side === 'corner') side = state.rng.pick(CORNERS);
    var dir = SIDES[side] || SIDES.top;
    state.lastSide = side;
    var c = state.cam, z = c.zoom, halfW = c.w / 2 / z, halfH = c.h / 2 / z;
    var csx = (c.x - c.y) * 40, csy = (c.x + c.y) * 20;
    var wantX = csx + dir[0] * (halfW + 70), wantY = csy + dir[1] * (halfH + 50);
    var map = state.map, f = sim.field(state, 'heroes'), minD = T.raid.minHeroDist;
    var best = null, bs = Infinity, fallback = null, fs = Infinity;
    for (var j = 0; j < map.h; j++) for (var i = 0; i < map.w; i++) {
      var t = j * map.w + i;
      if (f.dist[t] >= MAP.INF) continue;
      var x = i + 0.5, y = j + 0.5, hd = Infinity;
      for (var k = 0; k < state.heroes.length; k++) hd = Math.min(hd, m.dist(x, y, state.heroes[k].x, state.heroes[k].y));
      if (hd < minD) continue;
      var sx = (x - y) * 40, sy = (x + y) * 20;
      var out = Math.abs(sx - csx) > halfW + 30 || Math.abs(sy - csy) > halfH + 30;
      var score = Math.sqrt((sx - wantX) * (sx - wantX) + (sy - wantY) * (sy - wantY));
      if (out) { if (score < bs) { bs = score; best = { x: x, y: y }; } }
      else {
        // inside the view: prefer the far edge in the wanted direction
        var fsc = score - hd * 20;
        if (fsc < fs) { fs = fsc; fallback = { x: x, y: y }; }
      }
    }
    var pt = best || fallback;
    if (!pt) return null;
    var ssx = (pt.x - pt.y) * 40 - csx, ssy = (pt.x + pt.y) * 20 - csy;
    return { x: pt.x, y: pt.y, side: side, angle: Math.atan2(ssy, ssx), outside: !!best };
  };
  function groupList(enemies, mul) {
    var list = [];
    if (Array.isArray(enemies)) enemies.forEach(function (p) { list.push([p[0], p[1]]); });
    else for (var k in enemies) list.push([k, enemies[k]]);
    return list.map(function (p) { return [p[0], Math.max(1, Math.round(p[1] * mul))]; }).filter(function (p) { return SQ.enemies.has(p[0]) || p[0] === 'cub'; });
  }
  sim.raid = function (state, group, waveIdx) {
    var mul = group.raw ? 1 : state.diff.countMul;
    var list = groupList(group.enemies || { cub: 3 }, mul);
    if (!list.length) return null;
    var side = (group.from || 'edge').split(':')[1] || 'any';
    var pt = sim.pickEdgePoint(state, side);
    if (!pt) return null;
    var count = 0, types = [];
    list.forEach(function (p) { count += p[1]; if (types.indexOf(p[0]) < 0) types.push(p[0]); });
    var warn = group.warn || state.diff.warn || T.raid.warn;
    var r = { id: nid(state), x: pt.x, y: pt.y, side: pt.side, angle: pt.angle, t: warn + (group.delay || 0), total: warn, count: count,
      types: types, list: list, wave: waveIdx == null ? -1 : waveIdx, hunt: !!group.hunt, outside: pt.outside };
    state.raids.push(r);
    emit(state, 'raidWarning', { raid: r, x: r.x, y: r.y, side: r.side, angle: r.angle, t: r.t, count: count, types: types });
    return r;
  };
  sim.scheduleGroup = function (state, group, waveIdx) {
    var from = group.from || 'portal';
    if (from.indexOf('edge') === 0) return sim.raid(state, group, waveIdx);
    var mul = group.raw ? 1 : state.diff.countMul;
    var list = groupList(group.enemies || { cub: 3 }, mul), k = 0, interval = group.interval || 0.7;
    var portals = state.structures.filter(function (s) { return s.type === 'portal' && s.open && !s.dead; });
    list.forEach(function (p) {
      for (var c = 0; c < p[1]; c++) {
        var e = { type: p[0], x: 0, y: 0, delay: (group.delay || 0) + k * interval, wave: waveIdx, party: 0, raid: false, hunt: !!group.hunt, from: from };
        if (from.indexOf('spawn:') === 0) {
          var sp = state.map.spawns[from.slice(6)] || { x: state.map.w / 2, y: 1.5 };
          e.x = sp.x; e.y = sp.y;
        } else {
          var pid = from.indexOf('portal:') === 0 ? from.slice(7) : null, por = null;
          if (pid) por = portals.filter(function (s) { return String(s.pid) === pid || s.tag === pid; })[0];
          if (!por && portals.length) { por = portals[state.mission.portalRR % portals.length]; state.mission.portalRR++; }
          if (!por) { sim.raid(state, { from: 'edge', enemies: [[p[0], 1]], hunt: group.hunt, raw: true }, waveIdx); k++; continue; }
          e.portal = por.id; e.x = por.x; e.y = por.y;
        }
        state.spawnQueue.push(e);
        k++;
      }
    });
  };

  // ---------------------------------------------------------------- mission flow
  function mdef(state) { return SQ.missions.get(state.mission.id) || {}; }
  sim.missionDef = mdef;
  function waveDef(state, idx) {
    var d = mdef(state);
    if (state.mission.type === 'endless') return (d.makeWave || defaultEndlessWave)(state, idx + 1);
    return d.waves && d.waves[idx];
  }
  function defaultEndlessWave(state, n) {
    var M = state.mission;
    M.hpMul = 1 + 0.07 * (n - 1); M.spdMul = Math.min(1.35, 1 + 0.02 * (n - 1));
    var pool = [['cub', 5]];
    if (n >= 3 && SQ.enemies.has('sprinter')) pool.push(['sprinter', 2]);
    if (n >= 5 && SQ.enemies.has('slinger')) pool.push(['slinger', 1.5]);
    if (n >= 7 && SQ.enemies.has('bruiser')) pool.push(['bruiser', 1]);
    var total = Math.round(3 + n * 1.4), groups = [], sides = 1 + Math.floor(n / 3);
    for (var g = 0; g <= sides; g++) {
      var e = {}, cnt = Math.max(1, Math.round(total / (sides + 1)));
      for (var k = 0; k < cnt; k++) { var tp = state.rng.weighted(pool); e[tp] = (e[tp] || 0) + 1; }
      groups.push({ from: g === 0 ? 'portal' : 'edge', enemies: e, delay: g * 2.5, interval: 0.5 });
    }
    return { banner: 'Wave ' + n, groups: groups, delay: 5 };
  }
  sim.startWave = function (state, idx) {
    var M = state.mission, w = waveDef(state, idx);
    if (!w) return false;
    M.waveIdx = idx; M.waveState = 'active'; M.waveT = 0;
    if (M.type === 'endless') M.endlessN = idx + 1;
    var total = M.type === 'endless' ? 0 : M.waves;
    sim.banner(state, w.banner || ('Wave ' + (idx + 1) + (total ? ' of ' + total : '')), 'wave');
    (w.groups || []).forEach(function (g) { sim.scheduleGroup(state, g, idx); });
    var d = mdef(state);
    if (d.onWaveStart) d.onWaveStart(state, idx, w);
    SQ.hooks.run('waveStart', state, idx, w);
    emit(state, 'waveStart', { index: idx, total: total, wave: w, banner: w.banner || '' });
    return true;
  };
  function waveAlive(state, idx) {
    var i;
    for (i = 0; i < state.spawnQueue.length; i++) if (state.spawnQueue[i].wave === idx) return true;
    for (i = 0; i < state.raids.length; i++) if (state.raids[i].wave === idx) return true;
    for (i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (e.wave === idx && !e.dizzy && !e.dead) return true; }
    return false;
  }
  sim.waveAlive = waveAlive;
  function updateMission(state) {
    var M = state.mission, d = mdef(state), dt = DT;
    M.t += dt;
    if (M.phase === 'intro') {
      if (M.t >= (d.intro == null ? 2 : d.intro)) {
        M.phase = 'play';
        sim.banner(state, d.startBanner || (M.type === 'assault' ? 'Close the portals!' : 'Guard the snacks!'), 'info');
        if (M.waves > 0) { M.waveState = 'break'; M.breakT = firstDelay(state, 0); }
        else M.waveState = 'done';
        sim.checkpoint(state);
      }
      return;
    }
    if (M.phase !== 'play') return;
    if (d.update) d.update(state, dt);
    // waves
    if (M.waves > 0) {
      if (M.waveState === 'break') {
        M.breakT -= dt;
        if (M.breakT <= 0) sim.startWave(state, M.waveIdx + 1);
      } else if (M.waveState === 'active') {
        M.waveT += dt;
        var w = waveDef(state, M.waveIdx) || {};
        if (!waveAlive(state, M.waveIdx)) {
          emit(state, 'waveClear', { index: M.waveIdx });
          SQ.hooks.run('waveClear', state, M.waveIdx);
          if (d.onWaveClear) d.onWaveClear(state, M.waveIdx);
          if (w.reward && w.reward.oranges) state.oranges += w.reward.oranges;
          state.stats.points += 100;
          if (M.waveIdx + 1 >= M.waves) { M.waveState = 'done'; sim.banner(state, 'All waves done!', 'win'); }
          else {
            M.waveState = 'break'; M.breakT = firstDelay(state, M.waveIdx + 1);
            sim.banner(state, 'Wave cleared!', 'info');
            sim.checkpoint(state);
          }
        }
      }
    }
    // raid parties on a timer (assault missions and any mission that sets raids)
    if (d.raids && M.t >= M.nextRaidT) {
      var R = d.raids, alive = 0;
      for (var i = 0; i < state.enemies.length; i++) if (!state.enemies[i].dizzy) alive++;
      if (alive < (R.cap || 24)) {
        var size = Math.round(state.rng.range((R.size || [2, 3])[0], (R.size || [2, 3])[1]) + M.raidN * (R.grow || 0));
        size = Math.min(R.max || 10, Math.max(1, size));
        var e = {};
        for (var k = 0; k < size; k++) { var tp = state.rng.weighted(R.types || { cub: 1 }); e[tp] = (e[tp] || 0) + 1; }
        sim.raid(state, { from: R.from || 'edge', enemies: e, hunt: R.hunt !== false }, -1);
        M.raidN++;
      }
      var ev = R.every || [24, 32];
      M.nextRaidT = M.t + state.rng.range(ev[0], ev[1]) * (state.diff.id === 'chill' ? 1.25 : 1);
    }
    // triggers
    var trs = d.triggers || [];
    for (var ti = 0; ti < trs.length; ti++) {
      var tr = trs[ti];
      if (M.trig[ti] && tr.once !== false) continue;
      var go = false;
      if (tr.zone) { var z = state.map.zones[tr.zone]; for (var hk = 0; hk < state.heroes.length; hk++) if (!state.heroes[hk].dizzy && MAP.inZone(z, state.heroes[hk].x, state.heroes[hk].y)) go = true; }
      else if (tr.at != null) go = M.t >= tr.at;
      if (tr.when) go = (tr.zone || tr.at != null ? go : true) && !!tr.when(state);
      if (!go) continue;
      if (tr.once === false && M.trig[ti] && M.t - M.trig[ti] < (tr.every || 10)) continue;
      M.trig[ti] = M.t;
      if (tr.banner) sim.banner(state, tr.banner, 'info');
      (tr.groups || []).forEach(function (g) { sim.scheduleGroup(state, g, -1); });
      if (tr.run) tr.run(state, tr);
      if (tr.checkpoint) sim.checkpoint(state);
      emit(state, 'trigger', { index: ti, name: tr.name || tr.zone || '' });
    }
  }
  function firstDelay(state, idx) {
    var w = waveDef(state, idx);
    var dl = w && w.delay != null ? w.delay : (idx === 0 ? 3 : 8);
    return dl;
  }
  function checkObjectives(state) {
    var M = state.mission;
    if (M.phase !== 'play') return;
    var d = mdef(state), all = true, s = state.snacks;
    for (var i = 0; i < M.objectives.length; i++) {
      var o = M.objectives[i], od = (d.objectives || [])[o.k] || {};
      if (o.type === 'protect') {
        if (s.stock + s.carried + s.dropped <= 0 && s.max > 0) { sim.fail(state, 'snacks'); return; }
        continue;
      }
      if (!o.done) {
        switch (o.type) {
          case 'surviveWaves': o.done = M.waveState === 'done'; break;
          case 'destroyAll':
            var left = 0;
            for (var k = 0; k < state.structures.length; k++) {
              var st = state.structures[k];
              if (st.type !== (o.of || 'portal')) continue;
              if (st.type === 'portal' ? st.open : !st.dead) left++;
            }
            o.left = left; o.done = left === 0;
            break;
          case 'reach': var z = state.map.zones[o.zone]; for (k = 0; k < state.heroes.length; k++) if (MAP.inZone(z, state.heroes[k].x, state.heroes[k].y)) o.done = true; break;
          case 'defeatBoss': o.done = !!M.bossDefeated; break;
          case 'freeFriends': o.done = !state.structures.some(function (c) { return c.type === 'cage' && !c.open; }); break;
          case 'custom': o.done = !!(od.check && od.check(state)); break;
        }
        if (o.done) emit(state, 'objectiveDone', { objective: o });
      }
      if (!o.done && !o.optional) all = false;
    }
    if (M.type === 'endless') return;
    if (all && M.objectives.length) sim.win(state);
  }
  sim.win = function (state) {
    var M = state.mission;
    if (state.result) return;
    M.phase = 'won';
    state.spawnQueue.length = 0; state.raids.length = 0;
    for (var i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (!e.dizzy && !e.dead) { e.dizzy = true; e.dizzyT = 0.6 + i * 0.03; e.anim = 'dizzy'; e.mode = 'dizzy'; e.exitTo = nearestPortal(state, e.x, e.y) || e.home; if (e.carry) { e.carry = 0; state.snacks.carried--; state.snacks.stock++; } } }
    state.result = { win: true, stars: 0, time: M.t, splats: state.stats.splats, secretsFound: state.secrets.found, secretsTotal: state.secrets.total,
      snacks: state.snacks.stock, maxSnacks: state.snacks.max, hits: state.stats.hits, dizzies: state.stats.dizzies, retries: M.retries,
      oranges: state.oranges, points: state.stats.points, explored: state.exploreTotal ? state.exploredCount / state.exploreTotal : 0 };
    state.result.stars = sim.stars(state);
    sim.banner(state, 'You did it!', 'win');
    SQ.hooks.run('win', state);
    emit(state, 'win', { result: state.result });
  };
  sim.stars = function (state) {
    var d = mdef(state), M = state.mission, s = state.snacks;
    if (d.stars) return m.clamp(d.stars(state) | 0, 1, 3);
    var st = 1;
    if (M.type === 'assault') {
      if (state.stats.dizzies <= 2) st++;
      if (state.secrets.found >= 1 || state.secrets.total === 0) st++;
    } else {
      if (s.max === 0 || s.stock >= s.max * 0.5) st++;
      if (s.max === 0 || (s.stock >= s.max * 0.9 && M.retries === 0)) st++;
    }
    return st;
  };
  sim.fail = function (state, reason) {
    var M = state.mission;
    if (state.result) return;
    if (state.diff.softFail && M.type !== 'endless' && state._cp) { sim.retryCheckpoint(state, reason); return; }
    M.phase = 'lost';
    state.result = { win: false, reason: reason, stars: 0, time: M.t, splats: state.stats.splats, wave: M.waveIdx + 1,
      points: state.stats.points, secretsFound: state.secrets.found, secretsTotal: state.secrets.total, retries: M.retries };
    SQ.hooks.run('fail', state);
    emit(state, 'fail', { reason: reason, result: state.result });
  };
  sim.checkpoint = function (state) {
    state._cp = sim.snapshot(state);
    emit(state, 'checkpoint', { t: state.t });
  };
  sim.snapshot = function (state) {
    var events = state.events; state.events = [];
    var s = SQ.clone(state);
    state.events = events;
    return s;
  };
  sim.restore = function (state, snap) {
    var keep = { events: state.events, config: state.config, _cp: state._cp };
    for (var k in state) if (k.charCodeAt(0) === 95) delete state[k];
    var c = SQ.clone(snap);
    for (k in c) state[k] = c[k];
    state.events = keep.events; state.config = keep.config; state._cp = keep._cp;
    state.diff = SQ.difficulty[state.config.difficulty] || state.diff;
    MAP.rebuild(state.map);
    applyFields(state);
  };
  sim.retryCheckpoint = function (state, reason) {
    if (!state._cp) return false;
    var retries = state.mission.retries + 1, stats = SQ.clone(state.stats), t = state.t, frame = state.frame, nextId = state.nextId;
    // nothing is lost for good: explored tiles and found secrets survive a retry
    var explored = state.explored.slice(), exploredCount = state.exploredCount, exploreVersion = state.exploreVersion, secrets = SQ.clone(state.secrets);
    sim.restore(state, state._cp);
    state.mission.retries = retries;
    state.stats = stats; state.t = t; state.frame = frame; state.nextId = Math.max(state.nextId, nextId);
    state.explored = explored; state.exploredCount = exploredCount; state.exploreVersion = exploreVersion + 1; state.secrets = secrets;
    state.rng.s = (state.rng.s ^ Math.imul(retries, 0x9E3779B1)) >>> 0;
    state.result = null; state.mission.phase = 'play';
    var s = state.snacks; s.stock = Math.min(s.max, Math.max(s.stock, 1) + (state.diff.retrySnacks || 0));
    state.heroes.forEach(function (h) { h.dizzy = false; h.hearts = h.maxHearts; h.hurtT = 2; h.dizzyT = 0; h.reviveT = 0; });
    if (state.mission.waveState === 'break') state.mission.breakT = Math.max(state.mission.breakT, 4);
    sim.banner(state, 'Try again!', 'retry');
    emit(state, 'retry', { reason: reason, retries: retries });
    return true;
  };

  // ---------------------------------------------------------------- camera, exploration, secrets
  function updateCamera(state, snap) {
    var c = state.cam, hs = state.heroes, n = hs.length;
    if (!n) return;
    var sx = 0, sy = 0, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < n; i++) {
      var h = hs[i]; sx += h.x; sy += h.y;
      var px = (h.x - h.y) * 40, py = (h.x + h.y) * 20;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    var tx = sx / n, ty = sy / n;
    // a standing boss near the heroes joins the framing (if everyone still fits at the widest zoom), so the
    // King is never hidden under a HUD corner while the heroes fight him
    var LXc = c.w / T.camera.minZoom - 2 * T.camera.marginX, LYc = c.h / T.camera.minZoom - T.camera.marginTop - T.camera.marginBottom;
    for (var b = 0; b < state.enemies.length; b++) {
      var e = state.enemies[b];
      if (!e.boss || e.dead || e.sucked || m.dist(e.x, e.y, tx, ty) > 10) continue;
      var bx = (e.x - e.y) * 40, by = (e.x + e.y) * 20 - 90;
      var nminX = Math.min(minX, bx), nmaxX = Math.max(maxX, bx), nminY = Math.min(minY, by), nmaxY = Math.max(maxY, by);
      if (nmaxX - nminX > LXc || nmaxY - nminY > LYc) continue;
      minX = nminX; maxX = nmaxX; minY = nminY; maxY = nmaxY;
      var mx2 = (minX + maxX) / 2, my2 = (minY + maxY) / 2;
      tx = (mx2 / 40 + my2 / 20) / 2; ty = (my2 / 20 - mx2 / 40) / 2;
    }
    var spanX = maxX - minX, spanY = maxY - minY;
    var tz = Math.min(1, (c.w - 2 * T.camera.marginX) / Math.max(1, spanX), (c.h - T.camera.marginTop - T.camera.marginBottom) / Math.max(1, spanY));
    tz = m.clamp(tz, T.camera.minZoom, 1);
    if (snap) { c.x = tx; c.y = ty; c.zoom = tz; return; }
    var k = 1 - Math.exp(-T.camera.follow * DT);
    c.x += (tx - c.x) * k; c.y += (ty - c.y) * k; c.zoom += (tz - c.zoom) * k;
  }
  sim.updateCamera = updateCamera;
  function updateExplore(state, force) {
    state.exploreT -= DT;
    if (state.exploreT > 0 && !force) return;
    state.exploreT = T.explore.every;
    var map = state.map, R = T.explore.radius, R2 = R * R, changed = false;
    for (var k = 0; k < state.heroes.length; k++) {
      var h = state.heroes[k], ci = Math.floor(h.x), cj = Math.floor(h.y);
      for (var j = Math.max(0, cj - R); j <= Math.min(map.h - 1, cj + R); j++) for (var i = Math.max(0, ci - R); i <= Math.min(map.w - 1, ci + R); i++) {
        var t = j * map.w + i;
        if (state.explored[t]) continue;
        if ((i - ci) * (i - ci) + (j - cj) * (j - cj) > R2) continue;
        state.explored[t] = 1; changed = true;
        if (map.kinds[map.terrain[t]] !== 'void') state.exploredCount++;
      }
    }
    if (changed) state.exploreVersion++;
    // secrets
    var S = state.secrets;
    for (var q = 0; q < S.list.length; q++) {
      var s = S.list[q];
      if (s.found) continue;
      for (k = 0; k < state.heroes.length; k++) {
        h = state.heroes[k];
        if (!h.dizzy && m.dist(h.x, h.y, s.x, s.y) <= s.r) {
          s.found = true; S.found++;
          emit(state, 'secretFound', { secret: s, hero: h, found: S.found, total: S.total });
          sim.say(state, h, 'Ooh, a secret!', 2);
          break;
        }
      }
    }
  }

  function cleanup(state) {
    var i, w;
    var lists = ['enemies', 'projectiles', 'pickups', 'telegraphs'];
    for (var l = 0; l < lists.length; l++) {
      var arr = state[lists[l]];
      for (i = 0, w = 0; i < arr.length; i++) if (!arr[i].dead) arr[w++] = arr[i];
      arr.length = w;
    }
    // structures stay in the list (renderers may draw rubble) unless flagged 'remove'
    var st = state.structures;
    for (i = 0, w = 0; i < st.length; i++) if (!(st[i].dead && st[i].remove !== false && st[i].type !== 'portal')) st[w++] = st[i];
    st.length = w;
  }

  // ---------------------------------------------------------------- hashing & self test
  sim.hash = function (state) {
    var s = JSON.stringify([state.t, state.rng.s, state.heroes, state.enemies, state.projectiles, state.pickups, state.structures,
      state.friends, state.snacks, state.oranges, state.mission, state.raids, state.spawnQueue], function (k, v) {
      if (k && k.charCodeAt(0) === 95) return undefined;
      if (typeof v === 'number' && !isFinite(v)) return String(v);
      return v;
    });
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  sim.selfTest = function (o) {
    o = o || {};
    var out = { ok: true, errors: [], missions: {} };
    var ids = o.mission ? [o.mission] : SQ.missions.ids();
    ids.forEach(function (id) {
      try {
        var st = sim.create({ mission: id, players: 2, difficulty: o.difficulty || 'chill', seed: o.seed || 7, demo: true });
        var steps = Math.round((o.seconds || 30) * 60), t0 = Date.now();
        for (var i = 0; i < steps && !st.result; i++) sim.step(st, []);
        var bad = st.heroes.concat(st.enemies).filter(function (e) { return !isFinite(e.x) || !isFinite(e.y) || !MAP.walkable(st.map, e.x, e.y, MASK.HERO | MASK.ENEMY); }).length;
        out.missions[id] = { t: +st.t.toFixed(2), ms: Date.now() - t0, enemies: st.enemies.length, splats: st.stats.splats, result: st.result, bad: bad };
        if (bad) { out.ok = false; out.errors.push(id + ': ' + bad + ' actors in walls or NaN'); }
      } catch (err) { out.ok = false; out.errors.push(id + ': ' + (err && err.stack || err)); }
    });
    return out;
  };
})();
