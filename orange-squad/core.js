/* =============================================================================
 ORANGE SQUAD — core.js  (THE CONTRACT; keep this comment accurate)
 ------------------------------------------------------------------------------
 LOAD ORDER   core.js, map.js, sim.js, then feature files in any order (heroes,
   enemies, allies, maps, missions, bot, art/*, terrain, fx...), then iso.js,
   render.js, ui.js, input.js, audio.js, game.js. Feature files only REGISTER at
   load time; they call SQ.sim / SQ.ai / SQ.map helpers inside their functions.
 NAMESPACE  var SQ = globalThis.SQ = globalThis.SQ || {}; every file is an IIFE.
 DOM-FREE   core, map, sim, heroes, enemies, allies, maps, missions, bot and art
   files never touch window/document/canvas/audio: they run in Node
   (node orange-squad/dev/test.js). Simulation randomness only from state.rng.

 CONVENTIONS  World units are tiles and seconds. x -> screen down-right,
   y -> screen down-left, z = height in tiles. Tile (i,j) covers [i,i+1)x[j,j+1);
   rows[j][i]. Projection at zoom 1: sx = (x-y)*40, sy = (x+y)*20 - z*40.
   Ground draw order = x+y. SQ.DT = 1/60. Angles in radians (world angles unless
   named *Screen). Colours are CSS strings. Movement input is SCREEN-relative.

 HELPERS  SQ.m.clamp lerp len dist dist2 angle angDiff approach wrap segCircle
   toScreen(x,y,z)->{x,y}  fromScreen(sx,sy)->{x,y}  screenAngle(worldAngle)
   screenToWorldDir(mx,my)->unit world dir   worldToScreenDir(wx,wy)->unit screen dir
 RNG  SQ.rng(seed) -> Rng {s}: next() [0,1), range(a,b), int(a,b) inclusive,
   chance(p), pick(arr), weighted([[v,w],..] or {v:w}), sign(), angle(), shuffle(a)
 EVENTS  SQ.events.on(name, fn(payload, state)) / off / once / emit; name '*' gets
   fn(name, payload, state). Each step the sim also fills state.events with
   {type, ...payload} (cleared at the start of the next step). A payload never
   has its own 'type' field (it would clash with the event name in state.events).
   Listeners are GLOBAL (every state, warp steps, Node tests): filter on the state
   argument. Presentation lanes should use game.js's live dispatch (onEvent)
   instead, which only carries the live game's events.
 REGISTRIES  SQ.heroes SQ.weapons SQ.pickups SQ.enemies SQ.structures SQ.towers
   SQ.friends SQ.missions SQ.maps SQ.fx SQ.terrains SQ.projectiles: .register(id,
   def) (replaces, sets def.id), .extend(id, partial), .get(id), .has(id), .all(),
   .ids(). Def formats: heroes/weapons/pickups -> heroes.js; enemies/structures ->
   enemies.js; towers/friends -> allies.js; maps -> map.js + maps.js;
   missions -> below; terrains -> map.js. SQ.fx is free for the Look lane.
   SQ.projectiles: custom projectile behaviours (boomerang crown, homing...):
     SQ.projectiles.register('crown', { update(state, p, dt) -> true = I moved it
       this step (skip the default motion/collision; set p.dead to end it),
       onHit(state, p, target) -> true = handled (no default damage, it flies on),
       onWall(state, p, hit) -> true = handled });
     spawn with sim.spawnProjectile(state, {..., behave:'crown', art:'<art id>',
     anim:'<anim>', vars:{}}) or a weapon def {behave, art, anim}. p.vars is the
     projectile's memory; p.art draws that art id instead of an item.sheet frame.
   Functions are never stored on state (snapshots drop them): reference defs by id.
 HOOKS  SQ.hooks.add(name, fn, order) / remove / run / reduce:
   stateCreated(state)  preStep(state)  postStep(state)
   heroInput(state, hero, input)        (mutate the copy of the input)
   damage: reduce(amount, state, target, src) -> new amount (0 cancels)
   enemySpawn(state,e)  enemyDefeat(state,e)  waveStart(state,i,wave)
   waveClear(state,i)  pickup(state,hero,p)  win(state)  fail(state)
   (game.js adds 'liveEvent'(ev, state); render.js adds 'renderWorld'(state, R)
   and 'renderScreen'(state, ctx, R))
 HIDEOUT RULE (enforced by the core for EVERY invader type): each step, after
   perceive and before update, an invader whose e.tgt is a hidden hero gets
   SQ.ai.loseTarget(state, e, hero): e.tgt = null, e.lost = {x,y,t:2.5,i},
   a wind-up on that hero is cancelled, 'enemyLost' + def.onLost(state,e,hero).
   SQ.ai.nearestHero never returns a hidden hero. Hidden heroes take no damage
   (melee, shots, splash, shockwaves); the den blocks enemy shots (not lobs).
   While lost, the default perceive searches ~2.5 s, then (defence) raids the
   palace or (raid/hunt parties) picks the nearest visible hero.
 SHOCKWAVES  SQ.sim.shockwave(state, {x,y, r0:0.4, r1:5, speed:5 (tiles/s),
   w:0.7 (band), dmg:1, team:'enemy', owner, knock, tag}) -> telegraph
   {shape:'ring', r (current), r0, r1, grow, hitIds}: hits each target once
   as the band passes; a roll or a den dodges it. Drawn by render.js.
 TUNING  SQ.tune.{hero, aim, levels, power, hideout, revive, raid, camera,
   explore, drops, flow} and SQ.difficulty.{chill,brave,wild}: plain numbers that
   feature files may assign into (see the tables at the bottom of this file).

 STATE  SQ.sim.create(config) -> state ; SQ.sim.step(state, inputs) = 1/60 s
   config {mission, players 1|2, heroes ['capy','sparkle'], buddy (1P AI buddy),
     difficulty, seed, god, demo (bots drive every hero), autoFire [b,b],
     give (weapon id), spawn ('cub:5,sprinter:2' as an edge raid), viewW, viewH,
     botSkill ('kid' = sloppy test bot)}
   state {seed, rng, t, frame, config, diff, map, heroes[], enemies[],
     projectiles[], pickups[], structures[], friends[], telegraphs[], raids[],
     spawnQueue[], palaceId, snacks {stock,max,carried,dropped,lost}, oranges
     (shared purse), mission, cam {x,y,zoom,w,h} (world centre the sim frames;
     renderer may smooth further), explored (Uint8Array w*h, 1 = seen),
     exploredCount, exploreTotal, exploreVersion (bumps on change), secrets
     {list[{name,x,y,r,found}], found, total}, stats {splats, hits, dizzies,
     shots, orangesTaken, points, revives, hidden, bySplat{type:{n,hits,
     underFire,life}}}, result null|{win, stars, reason, time, splats, points,
     secretsFound, secretsTotal, snacks, maxSnacks, hits, dizzies, retries,
     explored}, events[], nextId}
   Keys starting with '_' are caches: never hashed or snapshotted. Store
   behaviour memory in e.vars / s.vars WITHOUT a leading underscore.
 INPUT inputs[heroIndex] = {mx,my (screen axes -1..1, +my = down the screen),
   fire, special, roll (held booleans; the sim detects presses), autoFire,
   aimX,aimY (manual world point, e.g. the mouse) or aimSX,aimSY (manual screen
   direction, e.g. a right stick)}. A hero with hero.ai (buddy) or config.demo
   and no input is driven by SQ.bot.think(state, i).
 HERO {id, kind:'hero', idx, type, x,y,z, vx,vy, r, face (+1 right/-1 left),
   aim (world angle), aimScreen, aimTarget (entity id for the target marker),
   aimManual, firing, moveAngle, speedNow, hearts, maxHearts, hurtT (invulnerable,
   blink), stunT, rollT, rollInv, rollCd, dizzy, dizzyT, reviveT (0..diff
   .reviveTime: hug progress), weapon, weaponT (s left on a temp weapon), level
   1..3, specials, special, fireCd, kick (1 at a shot, decays to 0), status
   {shield,zoom,magnet} (s left; full = SQ.tune.power.*), hidden (den id|0),
   hideBlock, healT, ai, anim ('idle'|'run'|'roll'|'hurt'|'dizzy'|'cheer'),
   color, trail [{x,y}], bot {} (bot memory)}
 ENEMY {id, kind:'enemy', type, x,y,z, vx,vy (desired velocity, set by the
   behaviour), kx,ky (knockback), r, hp, maxHp, speed, mass, face, mode, modeT,
   anim ('run'|'attack'|'charge'|'roar'|'dizzy'|...), hitT (flash), stunT, slowT,
   slowMul, dizzy, dizzyT, sucked (flying home), exitTo {x,y}, spawnT
   (emerging), tgt ({k:'hero',i}|{k:'palace'}|{k:'exit',x,y}|{k:'pt',x,y}|null),
   lost ({x,y,t,i}: searching with a question mark), carry (snacks), token
   (allowed to engage), wave, party, raid, hunt, home, boss, phase, sight, from,
   atkCd, hits, vars {}}
 PROJECTILE {id, kind:'proj', team, owner, ownerKind ('hero'|'friend'|'tower'|
   'enemy'), heroIdx, weapon, sprite (item.sheet frame), mode ('straight'|'lob'|
   'bounce'), x,y,z, vx,vy,vz, r, dmg, life, age, bounces, splash, splashDmg,
   knock, pierce, hit[], scale, big, level, tx,ty,flight (lob: lands exactly on
   tx,ty after flight s), mark (draw the landing marker), spin, dead}
 STRUCTURE {id, kind:'structure', type, team ('hero'|'enemy'|'neutral'), x,y,
   r, hp, maxHp (0 = can't be hurt), solid (MASK bits of its circle), tile (MASK
   bits: blocks its whole tile), circle (circle id), sprite, name, pid (the map
   object's id), hitT, dead, vars {}, + by type: portal {open, closable};
   pad {tower, cost, upCost, progress 0..1, built (tower id), level, need};
   tower {tower, level, cd, aim, kick, pad}; hideout {den 'ready'|'shelter'|
   'bare', left (s of shelter), regrowT, occupants}; orangeTree {fruit,
   maxFruit, growT}; cage {friend, progress, open}}
 PICKUP {id, kind:'pickup', type, x,y,z,vx,vy,vz, life (null = stays), age,
   weapon, value, attract (hero idx pulling it | -1)}
 FRIEND {id, kind:'friend', type, x,y,z, vx,vy, r, leader (hero idx), slot,
   fireCd, hop (1 after a hop, decays), face, anim}
 TELEGRAPH {id, kind:'telegraph', shape 'circle'|'line', x,y,r | x,y,x2,y2,w,
   t (s left), total, team, owner, tag, dead}
 RAID WARNING (state.raids) {id, x,y (where the party will enter), side, angle
   (screen angle from the camera centre), t (s until arrival), total, count,
   types[], wave, outside (true = beyond the view edge)}
 MISSION RUNTIME state.mission {id, type 'defence'|'assault'|'endless', phase
   'intro'|'play'|'won'|'lost', t, waveIdx, waveState 'break'|'active'|'done',
   breakT (s to the next wave), waves (count), waveT, objectives [{type, k,
   done, left, ...}], trig [], vars {}, retries, raidN, nextRaidT, endlessN,
   hpMul, spdMul, bossDefeated, banner {text, kind, t, icon}}

 MISSION DEF  SQ.missions.register(id, {
   name, type: 'defence'|'assault'|'endless', map: '<map id>' (or a map def),
   snacks: 10, startOranges: 8, intro: 2 (s), startBanner, night: true (or
   map def night:true; render.js lights lanterns, heroes, palace, portals),
   waves: [{ delay: 8 (s of calm before it), banner, reward: {oranges: 5},
     groups: [{ from, enemies: {cub: 4} | [['cub',4],['sprinter',1]],
                interval: 0.6, delay: 0, hunt: false, warn (s), raw (skip the
                difficulty count multiplier) }] }],
   raids: { first: 15, every: [22, 30], size: [2, 3], types: {cub: 3, sprinter: 1},
            grow: 0.2, max: 8, cap: 24, from: 'edge', hunt: true },
   triggers: [{ zone: 'camp' | at: 30 | when(state), once: true, every, banner,
                groups: [...], checkpoint: true, run(state, trig) }],
   objectives: [{type:'protect'} | {type:'surviveWaves'} | {type:'destroyAll',
     of:'portal'|'tent'|...} | {type:'reach', zone} | {type:'defeatBoss'} |
     {type:'freeFriends'} | {type:'custom', check(state)}; optional: true],
     (defaults: defence = protect + surviveWaves; assault = destroyAll portal)
   stars(state) -> 1..3 (default: defence by snacks kept, assault by dizzies and
     secrets), init(state), update(state, dt), onWaveStart(state, i, wave),
   onWaveClear(state, i), makeWave(state, n) (endless; default ramps up) })
   group.from: 'portal' (round robin over open portals), 'portal:<pid>',
   'spawn:<name>', 'edge' (random side), 'edge:top|bottom|left|right|topLeft|
   topRight|bottomLeft|bottomRight|corner'. Edge groups are announced with a
   raidWarning diff.warn seconds ahead and enter just outside the camera view,
   >= 6 tiles from every hero, on ground with a path to the heroes.
   Win when every non-optional objective is done; 'protect' fails when no snack
   is left anywhere and is never 'done' by itself (a mission whose ONLY
   objective is protect is won on the first step: pair it with surviveWaves).
   An edge party whose entry point a hero walked onto during the warning
   re-picks a point on the same side when it arrives (raidArrive has the real
   x,y; the raid object gets moved:true). Fail on chill -> automatic retry from the last checkpoint
   (mission start, every cleared wave, closed portals, checkpoint triggers);
   on brave/wild -> state.result {win:false}; game may call
   SQ.sim.retryCheckpoint(state). Endless never soft-retries.

 EVENTS (payload fields; entities are live objects)
   missionStart {mission,name,missionType}  banner {text,kind,icon}  checkpoint {t}
   retry {reason,retries}  win {result}  fail {reason,result}  trigger {index,name}
   waveStart {index,total,wave,banner}  waveClear {index}  objectiveDone {objective}
   raidWarning {raid,x,y,side,angle,t,count,types}  raidArrive {raid,x,y,count}
   shoot {shooter,team,weapon,x,y,angle,level,count}  special {hero,x,y,weapon}
   projHit {p,x,y,z,team,sprite,target,on ('enemy'|'hero'|'wall')}
   projEnd {p,x,y,team,sprite}  projLand {p,x,y,team,sprite,splash,big}
   projBounce {p,x,y}  splash {x,y,r,team,weapon,big}  shake {amount,time}
   enemySpawn {enemy,from}  enemyHit {enemy,dmg,src}  enemySplat {enemy,by,
   heroIdx,x,y}  enemySucked {enemy,to}  enemyGone {enemy,x,y,to}
   enemyEscape {enemy}  enemyLost {enemy,hero}  enemyFound {enemy,hero}
   enemyGiveUp {enemy}  pounceWarn {enemy,hero,t}  pounce {enemy,hero}
   bossDefeated {enemy}  telegraph {tg}  telegraphEnd {tg}  shockwave {tg,x,y,r1}
   heroHurt {hero,src,hearts}  heroDizzy {hero}  heroRevive {hero,by,hug}
   heroRoll {hero}  heroHide {hero,den}  heroReveal {hero,den,reason
   ('fire'|'left'|'leaves'|'blocked')}  heroHeal {hero}  shieldBlock {hero,x,y} (an orange bouncing off a
   shielded camp sends s,x,y,structure:true instead)  shieldDown {s,x,y} (a camp's shield pops)
   levelUp {hero,level}  levelDown {hero,level}  powerUp {hero,power,level|t}
   powerEnd {hero,power}  weaponGet {hero,weapon}  weaponEnd {hero,weapon}
   pickup {hero,pickup,item (pickup type),x,y}  pickupExpire {pickup}
   snackStolen {enemy,stock}  snackDropped {enemy,x,y}  snackSaved {hero,x,y,
   stock}  snackLost {enemy,x,y}
   structureAdd {s}  structureHit {s,dmg}  structureDestroyed {s}
   crateBreak {s,x,y}  portalClosed {s,x,y}  towerBuilt {tower,pad,hero}
   towerUpgraded {tower,pad,hero}  padNeedOranges {pad,hero,cost,have}
   denShelter {den}  denBare {den}  denRegrow {den}  treeShake {tree,hero}
   treeGrow {tree}  cageOpen {s,friend}  friendFreed {friend,hero}
   friendJoin {friend,leader}  friendHop {friend}
   secretFound {secret,hero,found,total}  say {id,ent,text,x,y}
 Full SQ.sim / SQ.ai API: top of sim.js. SQ.map API and map format: top of map.js.
============================================================================= */
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};

  SQ.VERSION = 1;
  SQ.DT = 1 / 60;
  SQ.TILE_W = 80; SQ.TILE_H = 40; SQ.Z_PX = 40;
  SQ.isNode = typeof window === 'undefined' && typeof process !== 'undefined';

  // ---------------------------------------------------------------- math
  var m = SQ.m = {};
  m.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  m.lerp = function (a, b, t) { return a + (b - a) * t; };
  m.len = function (x, y) { return Math.sqrt(x * x + y * y); };
  m.dist = function (ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return Math.sqrt(dx * dx + dy * dy); };
  m.dist2 = function (ax, ay, bx, by) { var dx = bx - ax, dy = by - ay; return dx * dx + dy * dy; };
  m.angle = function (x, y) { return Math.atan2(y, x); };
  m.wrap = function (a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
  m.angDiff = function (a, b) { return m.wrap(b - a); };
  m.approach = function (v, target, step) { return v < target ? Math.min(target, v + step) : Math.max(target, v - step); };
  m.toScreen = function (x, y, z) { return { x: (x - y) * 40, y: (x + y) * 20 - (z || 0) * 40 }; };
  m.fromScreen = function (sx, sy) { var a = sx / 40, b = sy / 20; return { x: (a + b) / 2, y: (b - a) / 2 }; };
  // screen direction (mx right, my down) -> unit world direction
  m.screenToWorldDir = function (mx, my) {
    var x = mx + 2 * my, y = 2 * my - mx, l = Math.sqrt(x * x + y * y);
    return l < 1e-9 ? { x: 0, y: 0 } : { x: x / l, y: y / l };
  };
  // world direction -> unit screen direction
  m.worldToScreenDir = function (wx, wy) {
    var x = wx - wy, y = (wx + wy) * 0.5, l = Math.sqrt(x * x + y * y);
    return l < 1e-9 ? { x: 0, y: 0 } : { x: x / l, y: y / l };
  };
  m.screenAngle = function (a) { var c = Math.cos(a), s = Math.sin(a); return Math.atan2((c + s) * 0.5, c - s); };
  m.segCircle = function (ax, ay, bx, by, cx, cy, r) {
    var dx = bx - ax, dy = by - ay, fx = ax - cx, fy = ay - cy;
    var l2 = dx * dx + dy * dy, t = l2 > 0 ? -(fx * dx + fy * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var px = fx + dx * t, py = fy + dy * t;
    return px * px + py * py <= r * r;
  };

  // ---------------------------------------------------------------- RNG (mulberry32, state is one uint32)
  function Rng(seed) { this.s = (seed >>> 0) || 0x9e3779b9; }
  Rng.prototype.next = function () {
    var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Rng.prototype.range = function (a, b) { return a + (b - a) * this.next(); };
  Rng.prototype.int = function (a, b) { return a + Math.floor((b - a + 1) * this.next()); };
  Rng.prototype.chance = function (p) { return this.next() < p; };
  Rng.prototype.sign = function () { return this.next() < 0.5 ? -1 : 1; };
  Rng.prototype.angle = function () { return this.next() * Math.PI * 2; };
  Rng.prototype.pick = function (arr) { return arr.length ? arr[Math.floor(this.next() * arr.length)] : undefined; };
  Rng.prototype.weighted = function (items) {
    var list = items, i, tot = 0;
    if (!Array.isArray(items)) { list = []; for (var k in items) list.push([k, items[k]]); }
    for (i = 0; i < list.length; i++) tot += Math.max(0, list[i][1]);
    if (tot <= 0) return list.length ? list[0][0] : undefined;
    var r = this.next() * tot;
    for (i = 0; i < list.length; i++) { r -= Math.max(0, list[i][1]); if (r < 0) return list[i][0]; }
    return list[list.length - 1][0];
  };
  Rng.prototype.shuffle = function (arr) {
    for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(this.next() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    return arr;
  };
  SQ.Rng = Rng;
  SQ.rng = function (seed) { return new Rng(seed); };
  SQ.hashSeed = function (v) {
    var s = String(v), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };

  // ---------------------------------------------------------------- events
  var listeners = Object.create(null);
  SQ.events = {
    on: function (name, fn) { (listeners[name] = listeners[name] || []).push(fn); return fn; },
    off: function (name, fn) {
      var l = listeners[name]; if (!l) return;
      var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1);
    },
    once: function (name, fn) {
      var w = function (a, b, c) { SQ.events.off(name, w); fn(a, b, c); };
      return SQ.events.on(name, w);
    },
    emit: function (name, payload, state) {
      var l = listeners[name], i;
      if (l) for (i = 0; i < l.length; i++) l[i](payload, state);
      var w = listeners['*'];
      if (w) for (i = 0; i < w.length; i++) w[i](name, payload, state);
    },
    clear: function () { listeners = Object.create(null); }
  };

  // ---------------------------------------------------------------- registries
  function Registry(name) { this.name = name; this.map = Object.create(null); this.order = []; }
  Registry.prototype.register = function (id, def) {
    def = def || {};
    def.id = id;
    if (!(id in this.map)) this.order.push(id);
    this.map[id] = def;
    return def;
  };
  Registry.prototype.extend = function (id, partial) {
    var d = this.map[id];
    if (!d) return this.register(id, partial);
    for (var k in partial) d[k] = partial[k];
    return d;
  };
  Registry.prototype.get = function (id) { return this.map[id]; };
  Registry.prototype.has = function (id) { return id in this.map; };
  Registry.prototype.ids = function () { return this.order.slice(); };
  Registry.prototype.all = function () { var o = [], i; for (i = 0; i < this.order.length; i++) o.push(this.map[this.order[i]]); return o; };
  SQ.Registry = Registry;
  ['heroes', 'weapons', 'pickups', 'enemies', 'structures', 'towers', 'friends', 'missions', 'maps', 'fx', 'terrains', 'projectiles']
    .forEach(function (n) { if (!(SQ[n] instanceof Registry)) SQ[n] = new Registry(n); });

  // ---------------------------------------------------------------- hooks
  var hooks = Object.create(null);
  SQ.hooks = {
    add: function (name, fn, order) {
      var l = hooks[name] = hooks[name] || [];
      fn._order = order || 0;
      l.push(fn);
      l.sort(function (a, b) { return a._order - b._order; });
      return fn;
    },
    remove: function (name, fn) { var l = hooks[name]; if (l) { var i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    has: function (name) { return !!(hooks[name] && hooks[name].length); },
    run: function (name, a, b, c, d) {
      var l = hooks[name]; if (!l) return;
      for (var i = 0; i < l.length; i++) l[i](a, b, c, d);
    },
    reduce: function (name, value, a, b, c, d) {
      var l = hooks[name]; if (!l) return value;
      for (var i = 0; i < l.length; i++) { var r = l[i](value, a, b, c, d); if (r !== undefined) value = r; }
      return value;
    }
  };

  // ---------------------------------------------------------------- tuning (feature lanes may assign into these)
  SQ.tune = {
    hero: { accel: 22, rollSpeed: 10.5, rollTime: 0.26, rollInvuln: 0.36, rollCd: 0.55, hurtInvuln: 1.3,
      hurtStun: 0.16, knock: 6, radius: 0.36, muzzle: 0.45, muzzleZ: 0.75, trailEvery: 0.08, trailLen: 48 },
    aim: { stick: 1.3, stickAdd: 0.6, structurePenalty: 2.0, lead: 0.5 },
    levels: { // blaster levels: multipliers; level 3 also doubles shots (twin or +2 fan) unless the weapon defines levels[3]
      1: { dmg: 1, rate: 1, speed: 1, size: 1 },
      2: { dmg: 1.3, rate: 1.2, speed: 1.12, size: 1.25 },
      3: { dmg: 1.5, rate: 1.35, speed: 1.22, size: 1.45, twin: true }
    },
    power: { shield: 8, zoom: 8, zoomSpeed: 1.45, magnet: 12, magnetRange: 9, pickupRange: 1.7 },
    hideout: { radius: 0.95, shelter: 6, regrow: 12, healEvery: 3, refill: 0.25 },
    revive: { time: 1.5, range: 1.25, hearts: 2, invuln: 2.2, solo: 4 },
    raid: { warn: 2, minHeroDist: 6, spread: 1.3, interval: 0.35 },
    camera: { minZoom: 0.72, marginX: 70, marginTop: 110, marginBottom: 40, follow: 6 },
    explore: { radius: 6, every: 0.25 },
    drops: { orangeLife: 30, powerTypes: { power: 3, shield: 2, zoom: 2, magnet: 2 } },
    flow: { heroEvery: 0.25 }
  };

  SQ.difficulty = {
    chill: { id: 'chill', enemyHp: 0.75, enemySpeed: 0.82, countMul: 0.7, telegraph: 1.6, warn: 3.5, maxAttackers: 2,
      softFail: true, selfRevive: 5, soloRevive: 3.5, reviveTime: 1.0, enemyFire: 1.6, dropMul: 1.3, retrySnacks: 3, heartDrop: 0.14 },
    brave: { id: 'brave', enemyHp: 1, enemySpeed: 1, countMul: 1, telegraph: 1, warn: 2.2, maxAttackers: 4,
      softFail: false, selfRevive: 0, soloRevive: 4.5, reviveTime: 1.5, enemyFire: 1, dropMul: 1, retrySnacks: 2, heartDrop: 0.08 },
    wild: { id: 'wild', enemyHp: 1.3, enemySpeed: 1.1, countMul: 1.35, telegraph: 0.8, warn: 1.8, maxAttackers: 99,
      softFail: false, selfRevive: 0, soloRevive: 5.5, reviveTime: 1.5, enemyFire: 0.8, dropMul: 0.85, retrySnacks: 1, heartDrop: 0.05 }
  };

  // ---------------------------------------------------------------- deep clone (snapshots). Skips functions and '_' keys.
  SQ.clone = function clone(v) {
    if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (v instanceof Rng) return new Rng(v.s);
    if (ArrayBuffer.isView(v)) return v.slice();
    if (Array.isArray(v)) { var a = new Array(v.length); for (var i = 0; i < v.length; i++) a[i] = clone(v[i]); return a; }
    var o = {};
    for (var k in v) {
      if (k.charCodeAt(0) === 95) continue; // '_'
      var x = v[k];
      if (typeof x === 'function') continue;
      o[k] = clone(x);
    }
    return o;
  };
})();
