/* =====================================================================
 * SNACK FORT - core.js : THE CONTRACT. Every lane reads this first.
 * Constants, tables, RNG, events, and the interfaces between files.
 * =====================================================================
 * The game: build a clay house by day, ring the moon, slapstick cheetahs
 * tiptoe in for your cupcakes at night. YOUR FORT IS THE PATH. Full rules:
 * snack-fort/DESIGN.md (this file wins where the two differ).
 * SIX RULES: 1 your fort is the path (smell ribbon, live). 2 no fort is
 * closed (blocked cheetahs push a piece out or clamber, slowly). 3 every
 * DIFFERENT surprise gives a cheetah one star; full stars = he goes home.
 * 4 cheetahs can't resist a cosy room. 5 what a toy does to them it does
 * to you. 6 dawn puts every piece back.
 * NEVER ADD: coins, prices, upgrades, health bars, ranges, shooting,
 * scary or violent stuff, long text. Players are about 7; icons, not words.
 *
 * FILES / LOAD ORDER (classic scripts, each an IIFE starting with
 *   var SF = globalThis.SF = globalThis.SF || {};   the only global is SF)
 *   DOM-free (Node tests load these, in this order; no window, document,
 *   canvas, Date or Math.random):
 *     core.js grid.js nav.js build.js sim.js progress.js
 *   Browser: ../snack-rally/gl.js (global SR.gl, reused UNMODIFIED)
 *     mesh.js models.js render.js audio.js input.js ui.js game.js
 *   Tests: node snack-fort/dev/test.js [filter]. Screenshots:
 *     snack-rally/dev/shot.sh "snack-fort.html?..." out.png 1280 720 1500
 *
 * SPACE  1 unit = 1 cell. Grid W 24 (x) * D 24 (z) * H 12 (y up). Cell
 *   (x,y,z) covers [x,x+1) etc; index i = x + 24*(z + 24*y) = SF.I(x,y,z).
 *   y 0 is the first level above the lawn; build levels 0..MAXY (7), 8..11
 *   are air for flights. Everything below y 0 is ground (solid support).
 *   A body standing in cell c is at world (x+.5, y, z+.5): y = feet.
 *   DIRS d 0..3 = +x, +z, -x, -z. heading h faces (sin h, 0, cos h);
 *   SF.dirHeading(d). Rotation of a piece = a DIRS index: ramp = uphill,
 *   trampoline = fling, glove = punch, pipe = mouth direction. Doors take
 *   their axis from their neighbours (SF.grid.doorAxis), fences auto-join.
 *   Sim step exactly SF.DT = 1/60 s.
 *
 * FORT (grid.js)  plain object, all queries through SF.grid
 *   { id:Uint8Array(N) piece number (0 = empty; SF.PIECES[n]), rot, col,
 *     stand: cell index, yard: 0|1|2, pipes: [[i,j]], version (++ on every
 *     change), count,                       and DERIVED, refreshed by every
 *     edit:  roomOf:Int16Array(N) (-1 none), rooms:[{y, cells:[i], doors:[i],
 *     roofed:bool}], rope:Uint8Array(N) (1 = climbable rope cell),
 *     balloons:[{cells:[i], at:[x,y,z] top centre, rope:[i]}], lamps:[i] }
 *   SF.grid.create() (island with just the stand at STAND0)  clone(f)
 *   copy(from, into)   def(f,x,y,z) -> piece def|null (outside -> null)
 *   solid(f,x,y,z)  1 for tags.solid and for y<0; 0 outside the grid
 *   open(f,x,y,z)   inside the grid and a body can be there: empty, flat,
 *                   door. support(f,x,y,z) = solid just below
 *   drop(f,x,y,z) -> y of the first supported cell at or below
 *   canPlace(f,id,x,y,z) -> {ok, why}      why: 'yard' 'height' 'taken'
 *                   'support' 'ring' (short codes, never shown as text)
 *   place(f,id,x,y,z,rot,col) -> RES       remove(f,x,y,z) -> RES
 *   push(f,x,y,z) -> RES  (raid: like remove, for solids that can be pushed)
 *   restore(f, saved) -> RES (put a pushed piece back if its cell is free)
 *   paint(f,x,y,z,col) -> RES   moveStand(f,x,y,z) -> RES
 *   RES = {ok, why, changes:[{i, a:[id,rot,col], b:[id,rot,col]}]  (a before,
 *     b after; includes pieces that dropped), returned:[pieceId] (toys that
 *     could not drop and go back to the tray), dropped:[{from,to}],
 *     newRooms:[room]}      applyChanges(f, changes, back:bool) for undo
 *   refresh(f) recompute derived. encode(f) -> object, decode(o) -> fort
 *   (save shape below; garbage in -> null, never throws).
 *   One piece per cell. PIPES: placed one end at a time; the two ends of a
 *   pair are linked in f.pipes; a lone end does nothing but block.
 *
 * NAV (nav.js)  cheapest route over cells, 4 directions, 3D
 *   SF.nav.route(f, from:[x,y,z], kind:raiderId, goal, opts) -> null |
 *     {cost, time, steps:[STEP]}   goal: 'stand' | 'exit' | [x,y,z] (cell) |
 *     fn(x,y,z)->bool. opts {speedMul, maxCost, noPush}
 *   STEP {to:[x,y,z], move:'walk'|'door'|'ramp'|'jump'|'drop'|'float'|
 *     'push'|'clamber'|'dig', time, push: cell index|null (piece pushed
 *     first), dir}. Table of costs and times: SF.NAV below.
 *   SF.nav.next(f, from, kind, goal, opts) -> first STEP|null
 *   SF.nav.atStand(f,x,y,z) -> may grab from here (side or top)
 *   SF.nav.ribbon(f, gate) -> [[x,y,z]...] cells of a tiptoe's route from
 *     GATES[gate] to the stand (cached by f.version)
 *   SF.nav.comfy(f, x,y,z, wants:fn(i)->bool) -> {i, steps}|null: nearest
 *     wanted bath/bed by plain walking steps within PULL (or PULL_ROOM if
 *     the toy is in a room). SF.nav.walk(f, from, to) -> [cells]|null for
 *     the hero (walk, ramps, hop up 1 or 2, any drop, doors; goes round toys,
 *     or hops over them when round is far). SF.nav.hazard(f, x,y,z) -> would
 *     a toy get Capy there?
 *
 * BUILD (build.js)  the day's hands: tools, ghosts, drags, undo, stock
 *   B = SF.build.create(fort, stock)  stock {id: copies left} for toys
 *   B.sel piece id, B.tool 'place'|'broom'|'paint', B.col, B.rot
 *   B.select(id) B.setTool(t) B.setColor(c) B.turn() (rot+1)
 *   HIT = SF.mesh.pick result or null: {x,y,z cell hit (y -1 = lawn),
 *     f face 0..5 (+x -x +y -y +z -z), px,py,pz cell in front, t}
 *   B.hover(hit) -> GHOST|null (also kept in B.ghost)
 *   B.begin(hit, erase) B.drag(hit) B.end() one stroke (a tap = begin+end)
 *     each returns RES-like {ok, why, changes, returned, newRooms, placed,
 *     removed, special:'roof'|'rug'|'turn'|'stand'|null}
 *   B.undo() -> RES|null (50 strokes; stock follows)
 *   GHOST {id, rot, col, cells:[[x,y,z]], ok, why, path:[[x,y,z]...]|null
 *     (dotted flight/slide preview from SF.sim.preview if present), room}
 *   Drag rules, roof/rug room fill, turn-by-tapping, stand pick-up: DESIGN
 *   "Controls". The stand is moved by tapping it, then tapping a new spot.
 *
 * SIM (sim.js)  deterministic; day and night use the same bodies and toys
 *   S = SF.sim.create({mode:'night'|'day', fort, night, seed, help, dare,
 *     quiet:bool, players:1|2, list:[raiderId] (override), len,
 *     start: Capy's body {x,y,z,heading} (or a cell [x,y,z]) from dusk})
 *     start: he walks on from there; if that is not beside the stand he
 *     floats over in his bubble. Without it he stands by the cakes at once.
 *     night: S.fort is a CLONE (pushes are real, dawn throws it away).
 *     day: S.fort IS the live fort, never changed by the sim; a wind-up
 *     cheetah squeezes THROUGH a piece instead of pushing it ('squeeze').
 *   SF.sim.step(S, inputs)   inputs[p] = {mx, mz (world direction, length
 *     <= 1), swing:bool, go:[x,y,z]|null (new tap-to-walk target cell),
 *     hunt: raider uid|null (run there and swing)} or null
 *   SF.sim.windup(S, kind, gate) starts the day's test cheetah (replaces
 *     one already there); full stars do not send him home: he tries every
 *     toy, hugs the stand and runs down. His 'raider' event comes out of the
 *     next step (S.events), so nobody has to forward it; SF.sim.addHero(S, 'sparkle') joins player two
 *   SF.sim.preview(f, id, x,y,z, rot) -> [[wx,wy,wz]...] world points of
 *     what a toy would do to a body (trampoline, glove, soap, pipe) | null
 *   SF.sim.fly(f, cell, d, profile) -> {cells:[[x,y,z]], end:[x,y,z],
 *     fell: levels, bonk:bool}
 *   S {mode, t, len, over:bool, rng, fort, night, raiders[], heroes[],
 *     toys:{cellIndex: {readyAt, usedAt, by}}, pushed:[{i,id,rot,col,t}],
 *     cakes:{stand:n, lost:n, loose:[{uid,x,y,z,t}]}, left (raiders still
 *     to come), events:[] (this step), result (at the end: {kept 0..8, lost,
 *     home, slept, stars, pairs:['tramp>honey'...], night})}
 *   RAIDER {uid, kind, windup:bool, x,y,z, ox,oy,oz (last step, for
 *     interpolation), heading, cell:[x,y,z], act, actT, actLen, stars:[ids],
 *     need (stars that fill him, SF.needFor; can grow for a cheeky one),
 *     cheeky:bool (one a night from night 3: not full before he has held a
 *     cupcake), uses:{toy:count}, cake:bool, going:'in'|'out'|'home'|'gone',
 *     from,to (cells of the current move), wants: cell index|null (heart
 *     eyes: comfy toy he is heading for), toy: cell index|null}
 *     act: wait walk door push squeeze clamber drop float jump dig fly land
 *          stuck bathe hop slide sink pipe grab sleep giggle run trip refuse
 *   HERO {who:'capy'|'sparkle', x,y,z,ox,oy,oz, heading, act: idle walk hop
 *     fall fly stuck bathe slide sink pipe nap bubble swing, actT, actLen,
 *     swingT (s since the last swing), cell, path:[cells]|null, speed}
 *
 * EVENTS  the sim pushes {type, ...} to S.events; game.js forwards each to
 *   SF.events.emit(type, ev). Coordinates x,y,z are world floats, i a cell.
 *     raider {r}            one enters the island     (r = raider object)
 *     toy {id, i, r|h, x,y,z, first:bool}   a toy fired on a body
 *     star {r, id, n, x,y,z}                id = star source (STARS)
 *     refuse {r, id, i}     third time: taps his nose, hops over
 *     chain {r, a, b, n}    b hit within 3 s of leaving a (n in a row)
 *     push {r, i, id} / squeeze {r, i, id} / restore {i, id, h}
 *     door {r|h, i, open}   jam {r, i}
 *     fly {r|h, id} land {r|h, x,y,z, fell} bonk {r|h, x,y,z}
 *     bigfall {r} swing {h} pillow {h, r} grab {r} dropcake {r, uid}
 *     rescue {h, uid} stolen {r} sleep {r, i} full {r} (all stars: giggle)
 *     gone {r, how:'home'|'puff'|'stole'|'slept'|'trip'}  windupEnd {r}
 *     bubble {h, on}  step {h|r} (footfall, for sound)  nightOver {result}
 *   Emitted by game.js / build strokes:
 *     placed {id, cells, special} removed {id, cells} drop {from,to,id}
 *     room {room} balloon {on} undo {} nope {why} select {id} paint {}
 *     state {state, prev}  present {items}  unlock {ids}  sticker {pair}
 *     ui {what:'tap'|'open'|'close'}
 *
 * MESH (mesh.js)  M = SF.mesh  chunked fort, ground, light, picking
 *   M.init(G) M.setFort(f) (full rebuild) M.touch(changes) M.flush(ms)
 *   M.setCut(y|null) hide levels above y   M.setHidden(Set of cells) toys
 *   being animated elsewhere   M.setNight(k 0..1, flicker)  M.draw(G)
 *   M.pick(ray, maxT) -> HIT|null   M.ray(cam, px, py) -> {o,d}
 *   M.light(x,y,z) -> [lamp 0..1, sun 0..1]  M.tint(x,y,z) -> [r,g,b] for a
 *   character standing there
 * MODELS (models.js)  X = SF.models   geometry only, no game logic
 *   X.piece(b, id, o)  add piece id to SR.gl builder b, origin = centre of
 *     the cell floor, unrotated (rot 0 = +x), o {col:[r,g,b], variant}
 *     block/roof/rug come from mesh.js; X supplies every other piece.
 *   X.init(G)  X.raider(G, r, pose)  X.hero(G, h, pose)  X.toy(G, id,
 *     x,y,z, rot, k 0..1 animation phase, time, tint)  X.stand(G, x,y,z,
 *     cakes, time, tint)  X.cake(G, x,y,z, time)  X.balloon(G, x,y,z, top,
 *     ropeLen, time, tint)  X.bush(G, gate, shake, tint)
 *     pose {x,y,z (interpolated), heading, time, dt, tint, alpha, hat}
 *   X.icon(id, size) -> canvas (cached) picture of a piece, X.face(kind,
 *     size, mood) -> canvas of a raider/hero face ('capy','sparkle' too)
 * RENDER (render.js)  R = SF.render
 *   R.init(canvas, hud2d) R.setFort(f) R.changed(changes)
 *   R.setNight(k, seconds)  R.cam {yaw,pitch,dist,x,y,z,follow}
 *   R.orbit(dyaw,dpitch) R.zoom(f) R.turn(+-1) R.focus(x,y,z) R.setCut(y)
 *   R.pick(px,py) -> HIT|null  R.pickRaider(px,py,S) -> uid|null
 *   R.project(x,y,z) -> {x,y,visible}   R.burst(kind,x,y,z,opts)
 *   R.shake(k)  R.frame({S, B, state, dt, time, alpha, ribbons:[[cells]],
 *     replay}) draws everything incl. the ghost B.ghost and HUD badges.
 *   R.photo() -> canvas    R.stats {draws, tris, ms, quality}
 * AUDIO (audio.js)  SF.audio unlock() sfx(name,opts) music('day'|'night'|
 *   'boss'|null) setMuted(b) muted frame(dt, game); listens to SF.events
 * INPUT (input.js)  turns pointer/keys/touch into SF.game.cmd(name, ...args)
 * UI (ui.js, ui.css)  SF.ui init(root) frame(game, dt) show(name, data);
 *   reads game, calls SF.game.cmd. Everything 56px+ and picture-first.
 *
 * PROGRESS (progress.js)  DOM-free: what a save knows
 *   P = SF.progress.create() | load(json) ; P.json(); fields: slot, muted,
 *   forts:[FORTSAVE]; SF.progress.unlocked(fs) -> [pieceIds in tray order]
 *   colors(fs) -> count; dawn(fs, result|null for quiet) -> {unlock:[ids],
 *   yard, colors, hat, choices:[3 toy ids], copies:n, help}  (mutates fs)
 *   choose(fs, id, copies); sticker(fs, 'tramp>honey') -> bool new;
 *   nightList(night, help, rng, dare) -> [raiderId] in spawn order: table or
 *     budget, minus help, plus SF.dareMore(night, dare, total)
 *   FORTSAVE {seed, dawns, raidNight (next raid, from 1), help, perfect,
 *     dare (0..8, the mirror of help: SF.nextDare after every raid),
 *     yard, stock:{id:n}, book:[pairs], hat, cells, pipes, best, tut}
 *   localStorage 'snackFort.v1' = {v:1, slot, muted, forts:[3 or null]}
 *
 * GAME (game.js)  SF.game: main loop and states
 *   state 'boot' 'day' 'choose' 'dusk' 'night' 'dawn' 'replay' 'present'
 *   (+ paused, + screen 'pause'|'book'|null)   fort, B, S, P, fs, time
 *   cmd(name, ...): select id | tool t | color c | turnPiece | undo |
 *     hover px py | begin px py erase | drag px py | end | cancel |
 *     orbit dyaw dpitch | zoom f | turn d | level d | moon | choose
 *     'raid'|'quiet' | windup kind | tapNight px py | move p mx mz |
 *     swing p | join | tapCapy | walkTo px py | skip | present id | hat id |
 *     pause b | mute | slot n | book | photo | home
 *   URL hooks: seed, night=<n> (start that raid at once), fort=<name of a
 *     SF.dev fort>, warp=<s>, state=<day|night|present|book|pause|choose>,
 *     all=1 (everything unlocked, 8 of each toy), hour=<0..1 night look>,
 *     cam=yaw,pitch,dist, tut=0|1, mute=1, fresh=1 (ignore the save and do
 *     not write it), quality=0..2, demo=1 (a simple bot plays Capy)
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  SF.VERSION = 1;
  SF.DT = 1 / 60;
  var W = SF.W = 24, D = SF.D = 24, H = SF.H = 12;
  SF.N = W * D * H; SF.MAXY = 7; SF.CAP = 1200;
  SF.I = function (x, y, z) { return x + W * (z + D * y); };
  SF.XYZ = function (i) { var y = Math.floor(i / (W * D)), r = i - y * W * D, z = Math.floor(r / W); return [r - z * W, y, z]; };
  SF.inside = function (x, y, z) { return x >= 0 && z >= 0 && y >= 0 && x < W && z < D && y < H; };
  SF.DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  SF.dirHeading = function (d) { return Math.atan2(SF.DIRS[d][0], SF.DIRS[d][1]); };
  SF.STAND0 = [12, 0, 12];
  /* buildable yard by level: inclusive min..max on x and z; the outer ring (0 and 23) never */
  SF.YARDS = [[5, 18], [3, 20], [1, 22]];
  SF.inYard = function (yard, x, z) { var a = SF.YARDS[yard]; return x >= a[0] && z >= a[0] && x <= a[1] && z <= a[1]; };
  /* gates in the order they open; bush = where raiders hide, 3 cells outside */
  SF.GATES = [
    { id: 'W', cell: [0, 0, 12], dir: 0, bush: [-2.5, 12.5] }, { id: 'E', cell: [23, 0, 11], dir: 2, bush: [26.5, 11.5] },
    { id: 'N', cell: [12, 0, 0], dir: 1, bush: [12.5, -2.5] }, { id: 'S', cell: [11, 0, 23], dir: 3, bush: [11.5, 26.5] }];

  /* ---------------- pieces: the array index is the number in saves; never reorder ----------------
   * solid: blocks bodies, supports others. flat: thin, on a floor, bodies pass. free: unlimited.
   * hp: seconds a normal cheetah needs to push it out (0 = cannot be pushed). start: copies at unlock.
   * turns: rotation matters. dawn: unlock at that dawn (0 = from the start). colorable */
  SF.PIECES = [null,
    { id: 'stand', solid: 1, h: 1, hp: 0, dawn: 0, unique: 1 },
    { id: 'block', solid: 1, h: 1, hp: 2, dawn: 0, free: 1, colorable: 1 },
    { id: 'ramp', solid: 1, h: 1, hp: 2, dawn: 0, free: 1, colorable: 1, turns: 1 },
    { id: 'door', door: 1, wall: 1, h: 1, hp: 0, dawn: 0, free: 1, colorable: 1 },
    { id: 'roof', solid: 1, h: 1, hp: 2, dawn: 0, free: 1, colorable: 1, fill: 1 },
    { id: 'flowers', flat: 1, decor: 1, h: 0.4, hp: 0, dawn: 0, free: 1, colorable: 1 },
    { id: 'lantern', flat: 1, decor: 1, h: 0.8, hp: 0, dawn: 1, free: 1 },
    { id: 'window', solid: 1, h: 1, hp: 2, dawn: 2, free: 1, colorable: 1 },
    { id: 'fence', solid: 1, h: 0.5, hp: 1, dawn: 3, free: 1, colorable: 1 },
    { id: 'flag', flat: 1, decor: 1, h: 1, hp: 0, dawn: 4, free: 1, colorable: 1 },
    { id: 'rug', flat: 1, decor: 1, h: 0.05, hp: 0, dawn: 6, free: 1, colorable: 1, fill: 1 },
    { id: 'tramp', flat: 1, toy: 1, h: 0.3, hp: 0, dawn: 0, start: 2, turns: 1 },
    { id: 'bath', flat: 1, toy: 1, comfy: 1, h: 0.5, hp: 0, dawn: 0, start: 1 },
    { id: 'whoopee', flat: 1, toy: 1, h: 0.2, hp: 0, dawn: 1, start: 2 },
    { id: 'honey', flat: 1, toy: 1, h: 0.1, hp: 0, dawn: 2, start: 2 },
    { id: 'glove', solid: 1, toy: 1, h: 1, hp: 2, dawn: 3, start: 2, turns: 1 },
    { id: 'soap', flat: 1, toy: 1, h: 0.1, hp: 0, dawn: 4, start: 3 },
    { id: 'bed', flat: 1, toy: 1, comfy: 1, h: 0.4, hp: 0, dawn: 5, start: 1, max: 4 },
    { id: 'trapdoor', solid: 1, toy: 1, h: 1, hp: 2, dawn: 7, start: 2 },
    { id: 'pipe', solid: 1, toy: 1, h: 1, hp: 2, dawn: 9, start: 2, turns: 1 }];
  SF.P = {};                                  /* SF.P.block.n = number, etc. */
  SF.PIECES.forEach(function (p, n) { if (p) { p.n = n; if (p.toy && !p.max) p.max = 8; SF.P[p.id] = p; } });
  SF.TRAY = ['block', 'door', 'roof', 'ramp', 'window', 'fence', 'tramp', 'bath', 'whoopee', 'honey', 'glove', 'soap', 'bed', 'trapdoor', 'pipe',
    'flowers', 'lantern', 'flag', 'rug'];
  SF.TOYS = ['tramp', 'bath', 'whoopee', 'honey', 'glove', 'soap', 'bed', 'trapdoor', 'pipe'];
  /* a star each, once per raider and source; the Boss also gets 'door' (jam) */
  SF.STARS = ['tramp', 'bath', 'whoopee', 'honey', 'glove', 'soap', 'trapdoor', 'pipe', 'bigfall', 'pillow', 'door'];

  /* toy numbers. profile = height above take-off for each cell travelled (see SIM fly) */
  SF.TOY = {
    tramp: { profile: [2, 3, 2, 0], time: 0.9, rearm: 1 }, bath: { time: 4, rearm: 2, heroTime: 1.2 },
    whoopee: { profile: [1, 0], time: 0.45, rearm: 1, radius: 2 }, honey: { time: 3, rearm: 1, heroTime: 1 },
    glove: { profile: [0, 0, 0, 0], time: 0.9, rearm: 1 }, soap: { speed: 5, max: 6, rearm: 1 },
    bed: { heroTime: 1.5, boss: 3 /* stars before the Boss gets sleepy */ }, trapdoor: { delay: 0.3, shut: 1, rearm: 1 }, pipe: { time: 0.4, profile: [1, 0], flyTime: 0.4, rearm: 1 },
    USES: 2 /* each kind works twice per raider; the 2nd gives no star */, CHAIN: 3 };

  /* nav table. time null = 1/speed. Raider overrides in SF.RAIDERS[kind].nav */
  SF.NAV = { walk: { cost: 1 }, door: { cost: 3, extra: 1 }, drop: { cost: 1, extra: 0.3 } /* 1-2 levels */,
    float: { cost: 1, perLevel: 0.5, timePer: 1 / 3 } /* 3+ levels, by choice, parasol */,
    push: { cost: 24, time: null /* piece hp */ }, clamber: { cost: 26, time: 2 }, PULL: 3, PULL_ROOM: 10, CAKE_SPEED: 0.75 };
  SF.RAIDERS = {
    tiptoe: { speed: 1.6, from: 1, h: 0.8, nav: {} },
    springs: { speed: 1.8, from: 3, h: 0.8, nav: { jump: { cost: 2, time: 0.6 } } },
    climber: { speed: 1.5, from: 5, h: 0.8, nav: { clamber: { cost: 1, time: 0.7 } } },
    digger: { speed: 1.4, from: 8, h: 0.8, nav: { dig: { max: 4, cost: 3, costPer: 1, time: 0.5, timePer: 1 / 1.5 } } },
    boss: { speed: 1.1, from: 10, h: 0.95, jam: 3, nav: { push: { cost: 3, time: 0.5 } } } };
  SF.RAIDER_IDS = ['tiptoe', 'springs', 'climber', 'digger', 'boss'];
  /* stars that fill a cheetah: [from this night, stars]. The HUD reads r.need, never this table */
  var N3 = [[1, 1], [3, 2], [8, 3]];
  SF.NEED = { tiptoe: N3, springs: N3, climber: N3, digger: [[1, 3], [12, 4]], boss: [[1, 5]] };
  /* DARE, the mirror of quiet help: a raid with every cupcake kept makes the next ones a little bigger, a bad one takes it back.
   * +1 cheetah per dare (at most `more`), +1 star per `star` dare (at most starMax), nothing before raid night `from` */
  SF.DARE = { max: 8, more: 6, star: 3, starMax: 2, from: 3, list: 16 };
  SF.needFor = function (kind, night, dare) {
    var t = SF.NEED[kind] || SF.NEED.tiptoe, n = t[0][1], k; for (k = 1; k < t.length; k++) if (night >= t[k][0]) n = t[k][1];
    return n + (night >= SF.DARE.from ? Math.min(SF.DARE.starMax, Math.floor((dare || 0) / SF.DARE.star)) : 0);
  };
  SF.nextDare = function (dare, night, lost) {  /* night = the raid just played */
    dare = dare || 0; if (lost === 0) dare += night >= SF.DARE.from ? 1 : 0; else if (lost >= 5) dare -= 3; else if (lost >= 3) dare -= 1;
    return Math.max(0, Math.min(SF.DARE.max, dare));
  };
  SF.dareMore = function (night, dare, total) { /* the extra cheetahs, only kinds he has already met */
    var out = [], kinds = SF.RAIDER_IDS.slice(0, 4).filter(function (k) { return night >= SF.RAIDERS[k].from; }), n = night >= SF.DARE.from ? Math.min(SF.DARE.more, dare || 0) : 0;
    for (var k = 0; k < n && total + k < SF.DARE.list; k++) out.push(kinds[(night + k) % kinds.length]);
    return out;
  };

  /* nights 1..15 [tiptoe, springs, climber, digger, boss] */
  SF.NIGHTS = [null, [1], [2], [2, 1], [2, 2], [3, 0, 1], [2, 2, 1], [3, 2, 1], [4, 0, 0, 1], [3, 2, 1, 1], [3, 1, 1, 0, 1], [3, 3, 2], [3, 2, 2, 2],
    [2, 4, 3, 1], [3, 2, 2, 3], [4, 2, 2, 2, 1]];
  SF.nightLen = function (n) { return n <= 2 ? 60 : n <= 8 ? 75 : 90; };
  SF.nightGates = function (n) { return n <= 3 ? 1 : n <= 8 ? 2 : n <= 11 ? 3 : 4; };
  SF.CAKES = 8; SF.MAX_OUT = 8;
  /* the director: first cheetah at `first` s; from night `pairs` they come two by two, `gap` s apart; nobody left to play with for `rest` s
   * -> the next ones come early; at the latest they are spread over `span` of the night. On bare lawn, `near` cells from anything built, they scamper */
  SF.PACE = { first: 1, pairs: 3, gap: 1.6, rest: 1.5, span: 0.55, scamper: 2.2, near: 3, cheeky: 3 };
  SF.HERO = { speed: 3.2, rush: 1.35 /* after a cheetah he was sent to */, accel: 0.12, hop: 0.25, r: 0.3, swingR: 1.5, swingCd: 0.8, again: 1.5, bubble: 5.5, pushHold: 0.4, restoreR: 1, grabR: 0.7,
    pillow: { profile: [1, 0], time: 0.4 } };

  /* presents: what each dawn brings (pieces also carry their own .dawn) */
  SF.DAWNS = { 5: { yard: 1 }, 8: { colors: 8 }, 10: { yard: 2 }, 11: { colors: 1 }, 12: { hat: 'crown' }, 13: { hat: 'wizard' }, 14: { hat: 'pirate' }, 15: { colors: 1 } };
  /* block colours: 0-7 from the start, 8-15 pastels (dawn 8), 16 glow-star (dawn 11), 17 rainbow (dawn 15; by x+y+z) */
  SF.COLORS = [[0.95, 0.90, 0.80], [0.93, 0.70, 0.43], [0.93, 0.44, 0.36], [0.98, 0.79, 0.31], [0.48, 0.80, 0.58], [0.40, 0.70, 0.94], [0.68, 0.58, 0.92], [0.98, 0.62, 0.76],
    [1.0, 0.86, 0.80], [1.0, 0.94, 0.74], [0.82, 0.95, 0.78], [0.76, 0.93, 0.94], [0.80, 0.84, 1.0], [0.92, 0.80, 0.98], [0.55, 0.42, 0.36], [0.36, 0.38, 0.52],
    [1.0, 0.95, 0.60], [1, 1, 1]];

  /* ---------------- helpers ---------------- */
  SF.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  SF.lerp = function (a, b, t) { return a + (b - a) * t; };
  SF.damp = function (k, dt) { return 1 - Math.exp(-k * dt); };
  SF.wrapAngle = function (a) { a = (a + Math.PI) % (2 * Math.PI); if (a <= 0) a += 2 * Math.PI; return a - Math.PI; };
  SF.hash = function (s) { s = String(s); var h = 2166136261 >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; };
  function RNG(seed) { this.s = (typeof seed === 'string' ? SF.hash(seed) : seed >>> 0) || 0x9e3779b9; }
  RNG.prototype = {
    next: function () { var t = (this.s = (this.s + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; },
    range: function (a, b) { return a + (b - a) * this.next(); }, int: function (a, b) { return a + Math.floor(this.next() * (b - a + 1)); },
    chance: function (p) { return this.next() < p; }, pick: function (a) { return a[Math.floor(this.next() * a.length)]; },
    shuffle: function (a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(this.next() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; } };
  SF.RNG = RNG;
  var L = {};
  SF.events = {
    on: function (t, fn) { (L[t] || (L[t] = [])).push(fn); return function () { SF.events.off(t, fn); }; },
    off: function (t, fn) { var a = L[t], i = a ? a.indexOf(fn) : -1; if (i >= 0) a.splice(i, 1); },
    emit: function (t, ev) { [L[t], L['*']].forEach(function (a) { if (a) a.slice().forEach(function (fn) { fn(ev || {}, t); }); }); },
    clear: function () { L = {}; } };

  /* ---------------- dev forts: SF.dev.forts[name](F) builds a named test fort through F.put(id,x,y,z,rot,col), F.box(id,x0,y0,z0,x1,y1,z1,col), F.stand(x,y,z) ---------------- */
  SF.dev = { forts: {} };
})();
