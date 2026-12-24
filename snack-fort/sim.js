/* =====================================================================
 * SNACK FORT - sim.js : bodies, toys, raid director. DOM-free, seeded.
 * =====================================================================
 * API (contract in core.js)
 *   S = SF.sim.create({mode, fort, night, seed, help, quiet, players, list, len, dare, start})
 *   SF.sim.step(S, inputs)            exactly SF.DT; S.events = this step
 *   SF.sim.windup(S, kind, gate) -> raider     SF.sim.addHero(S, 'sparkle') -> hero
 *   SF.sim.preview(f, id, x,y,z, rot) -> [[wx,wy,wz]..]|null  (points are at
 *     belly height; soap needs the tiptoe ribbon to cross the cell, because a
 *     slide goes "onward"; a pipe needs its partner)
 *   SF.sim.fly(f, cell, d, profile) -> {cells, end, fell, bonk, top}
 *     cells = cells travelled, WITHOUT the take-off cell
 *   Extra, for other lanes and tests:
 *   SF.sim.surf(f, cx,cy,cz, wx,wz) -> y of the floor inside a cell (a ramp or
 *     a fence below makes it lower than cy)    SF.sim.run(S, seconds, fn(S)->inputs)
 *   SF.sim.nightList(night, help, rng, dare)  used only if progress.js is absent
 *
 * HOW IT BEHAVES (all beyond the contract)
 *   - Every act starts from the body's real position, so nothing jumps. Only a
 *     pipe teleports (ox,oy,oz jump along, b.tele = true for that step).
 *   - Flights: b.hold seconds of squash on the spot first (act already 'fly',
 *     'hop', 'slide' or 'sink'), then the launch ('fly' event), then 'land' act.
 *   - A flight under a ceiling stays under it (never through a roof).
 *   - Raider: r.d last direction 0..3, r.out true while outside the grid (gate
 *     to bush), r.cling true while hanging on a face, r.gate, r.born. A raider
 *     marked going 'gone' leaves S.raiders at the start of the next step.
 *   - Door: S.doors {cell: time it may shut}. 'door' events open and shut it.
 *   - A cupcake counts as stolen the moment he steps out of the gate. On night
 *     1 he trips there instead, so the first night can never lose one.
 *   - A pushed piece can be restored 2.5 s after the push, when no body and no
 *     raider's next cell is in the way.
 *   - Trapdoor with nothing open below: he drops into the box and pops back up.
 *   - Sliding from one soap to the next is one slide (one use).
 *   - Day cheetah: lives 60 s at most, never steals, never full; a bed wakes
 *     him after 4 s and he goes on, so the child sees every toy work.
 *   - Things that happen between two steps (windup, start) are told in the
 *     events of the next step (S.later).
 *   - Pacing (SF.PACE): the first cheetah at 1 s, pairs from night 3, the next
 *     ones early when nobody is left to play with; quick over bare lawn.
 *   - The cheeky one (night 3 on, one a night): plays each toy once and is not
 *     full before he has held a cupcake. Pillow him and he goes home happy.
 *   - Whoever lost his cupcake and has nothing new to see (or lost it three
 *     times) trips and goes home.
 *   - A toy he knows: one 'refuse' for each kind, then he just steps over it.
 *   - Night 1: no star for the pillow while a toy still waits on his way.
 *   - The Boss gets sleepy only after TOY.bed.boss stars.
 *   - Capy sent somewhere hops over his own toys and up walls two high; after
 *     a cheetah he runs (HERO.rush), and his bubble follows the cheetah.
 *   - result also has {raiders, trip}; home counts only cheetahs who left happy
 *     (full stars, or the trip of night 1). A quiet night lasts 8 s.
 *   - No cupcake left on the stand: he looks, and leaves empty-handed ('puff').
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var DT = SF.DT, W = SF.W, D = SF.D, DIRS = SF.DIRS, PC = SF.PIECES, TOY = SF.TOY, HERO = SF.HERO, I = SF.I, G = 24;
  var HOLD = { tramp: 0.12, glove: 0.1, whoopee: 0.12, soap: 0.1, pipe: 0, pillow: 0.05, hop: 0.05 };
  var STAY = { wait: 1, stuck: 1, bathe: 1, sleep: 1, nap: 1, grab: 1, giggle: 1, trip: 1, refuse: 1, land: 1, push: 1 };
  var BUSY = { fly: 1, hop: 1, sink: 1, pipe: 1, sleep: 1, dig: 1, giggle: 1, trip: 1, run: 1 };   /* acts nothing can interrupt */
  var grid = function () { return SF.grid; };

  /* ---------------- small helpers ---------------- */
  function emit(S, type, e) { e.type = type; S.events.push(e); return e; }
  function who(b, e) { if (b.kind) e.r = b; else e.h = b; return e; }
  function at(b, e) { e.x = b.x; e.y = b.y; e.z = b.z; return who(b, e); }
  function open(f, x, y, z) { return SF.inside(x, y, z) && !!SF.grid.open(f, x, y, z); }
  function solid(f, x, y, z) { return y < 0 || (SF.inside(x, y, z) && !!SF.grid.solid(f, x, y, z)); }
  function held(f, c) { return solid(f, c[0], c[1] - 1, c[2]); }
  function pid(f, x, y, z) { if (!SF.inside(x, y, z)) return ''; var p = PC[f.id[I(x, y, z)]]; return p ? p.id : ''; }
  function drop(f, x, y, z) { while (y > 0 && !solid(f, x, y - 1, z)) y--; return y; }
  function same(a, b) { return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; }
  function dirOf(dx, dz, or) { if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return or || 0; return Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3); }
  function smooth(u) { u = SF.clamp(u, 0, 1); return u * u * (3 - 2 * u); }
  function face(b, h, k) { b.heading = SF.wrapAngle(b.heading + SF.wrapAngle(h - b.heading) * SF.damp(k || 14, DT)); }
  function surf(f, cx, cy, cz, wx, wz) {
    if (cy < 1 || !SF.inside(cx, cy - 1, cz)) return cy;
    var i = I(cx, cy - 1, cz), n = f.id[i];
    if (n === SF.P.fence.n) return cy - 0.5;
    if (n !== SF.P.ramp.n) return cy;
    var r = f.rot[i] & 3, u = r === 0 ? wx - cx : r === 1 ? wz - cz : r === 2 ? 1 - wx + cx : 1 - wz + cz;
    return cy - 1 + SF.clamp(u, 0, 1);
  }
  function mid(f, c) { return surf(f, c[0], c[1], c[2], c[0] + 0.5, c[2] + 0.5); }
  function begin(b, act, len, over) { b.act = act; b.actT = over || 0; b.actLen = len; b.sx = b.x; b.sy = b.y; b.sz = b.z; b.f1 = b.f2 = false; b.hold = 0; }
  function settle(S, b) {                       /* stand still, gliding to the cell centre */
    var u = Math.min(1, b.actT / 0.15), c = b.cell;
    b.x = SF.lerp(b.sx, c[0] + 0.5 + b.hx, u); b.z = SF.lerp(b.sz, c[2] + 0.5 + b.hz, u);
    b.y = SF.lerp(b.sy, held(S.fort, c) ? mid(S.fort, c) : c[1], u);
  }
  function toyState(S, i) { return S.toys[i] || (S.toys[i] = { readyAt: 0, usedAt: -99, by: null, n: S.fort.id[i] }); }
  function release(S, b) {                      /* leaves the toy he sits in */
    if (b.toy === null) return;
    var st = S.toys[b.toy]; if (st) { st.by = null; st.readyAt = Math.min(st.readyAt, S.t + (st.arm || 1)); }
    b.toy = null; b.lastT = S.t;
  }
  function setCell(b, c) { if (!same(b.cell, c)) b.sat.length = 0; b.cell = [c[0], c[1], c[2]]; }
  function openDoor(S, b, i) { if (S.doors[i] === undefined) emit(S, 'door', who(b, { i: i, open: true })); S.doors[i] = S.t + 0.5; }

  /* ---------------- the one flight function ---------------- */
  function fly(f, c, d, prof) {
    var dx = DIRS[d][0], dz = DIRS[d][1], x = c[0], y = c[1], z = c[2], lid = 99, cells = [], bonk = false, top = y, n, k, ok, ny;
    for (n = 0; n < prof.length; n++) {
      var want = c[1] + prof[n];
      while (y < want && y < lid) { if (open(f, x, y + 1, z)) y++; else lid = y; }
      if (!cells.length) top = y;
      ny = Math.min(want, y); ok = true;
      for (k = y; k >= ny; k--) if (!open(f, x + dx, k, z + dz)) { ok = false; break; }
      if (!ok) { bonk = true; break; }
      x += dx; z += dz; y = ny; cells.push([x, y, z]);
    }
    var end = [x, drop(f, x, y, z), z];
    return { cells: cells, end: end, fell: c[1] - end[1], bonk: bonk, top: top };
  }
  /* turns a flight into a path in time: squash, travel, (bonk), fall */
  function path(f, x, y, z, c, d, F, cellTime, hold, lift) {
    var T = { px: [x], py: [y], pz: [z], dt: cellTime, hold: hold, lift: lift || 0, d: d, bonk: F.bonk, end: F.end, fell: F.fell };
    if (F.cells.length) F.cells.forEach(function (q) { T.px.push(q[0] + 0.5); T.py.push(q[1]); T.pz.push(q[2] + 0.5); });
    else { T.px.push(c[0] + 0.5); T.py.push(F.top); T.pz.push(c[2] + 0.5); }
    return finishPath(f, T);
  }
  function finishPath(f, T) {
    var n = T.n = T.px.length - 1, yn = T.py[n]; T.endY = mid(f, T.end);
    T.v0 = T.bonk || n < 1 || T.dt <= 0 ? 0 : Math.max(0, (T.py[n - 1] - yn) / T.dt);
    var h = Math.max(0, yn - T.endY); T.hang = T.hang || (T.v0 === 0 && h >= 2 ? 0.12 : 0);
    T.fallT = h > 0 ? T.hang + (Math.sqrt(T.v0 * T.v0 + 2 * G * h) - T.v0) / G : T.bonk ? 0.2 : 0;
    T.len = T.hold + n * T.dt + T.fallT; return T;
  }
  var P = [0, 0, 0];
  function along(T, t) {                         /* position at time t of the path -> P */
    t -= T.hold; var n = T.n, k, u, a, b, c, d;
    if (t <= 0) { P[0] = T.px[0]; P[1] = T.py[0]; P[2] = T.pz[0]; return; }
    if (t < n * T.dt) {
      k = Math.min(n - 1, Math.floor(t / T.dt)); u = t / T.dt - k; b = T.py[k]; c = T.py[k + 1];
      a = k ? T.py[k - 1] : 2 * b - c; d = k + 2 <= n ? T.py[k + 2] : (T.bonk ? c : 2 * c - b);
      P[0] = SF.lerp(T.px[k], T.px[k + 1], u); P[2] = SF.lerp(T.pz[k], T.pz[k + 1], u);
      P[1] = b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a))) + T.lift * Math.sin(Math.PI * t / (n * T.dt));
      return;
    }
    t -= n * T.dt; P[0] = T.px[n]; P[2] = T.pz[n];
    if (T.bonk && t < 0.2) { u = 0.2 * Math.sin(Math.PI * t / 0.2); P[0] += DIRS[T.d][0] * u; P[2] += DIRS[T.d][1] * u; }
    t = Math.max(0, t - T.hang); P[1] = T.py[n] - T.v0 * t - G / 2 * t * t; if (P[1] < T.endY || t + T.hang >= T.fallT) P[1] = T.endY;
  }
  function launch(S, b, c, d, id, prof, time, act, lift) {
    var F = fly(S.fort, c, d, prof), T = path(S.fort, b.x, b.y, b.z, c, d, F, time / prof.length, HOLD[id] || 0, lift);
    go(S, b, T, act || 'fly', id, c[1]);
  }
  function go(S, b, T, act, id, takeY) { begin(b, act, T.len); b.tr = T; b.hold = T.hold; b.flyId = id; b.takeY = takeY; b.d = T.d; b.from = b.cell; b.to = T.end; b.cling = false; }
  function plunge(S, b, act, wait) {             /* straight down from where he is */
    var c = b.cell, T = { px: [b.x], py: [b.y], pz: [b.z], dt: 0.12, hold: 0, lift: 0, d: b.d, bonk: false, end: [c[0], drop(S.fort, c[0], c[1], c[2]), c[2]], hang: wait || 0 };
    T.px.push(c[0] + 0.5); T.py.push(b.y); T.pz.push(c[2] + 0.5); T.fell = c[1] - T.end[1];
    go(S, b, finishPath(S.fort, T), act, null, c[1]);
  }
  function stepFlight(S, b) {
    var T = b.tr;
    if (!b.f1 && b.actT >= T.hold) { b.f1 = true; if (b.flyId) emit(S, 'fly', at(b, { id: b.flyId })); }
    along(T, b.actT); b.x = P[0]; b.y = P[1]; b.z = P[2];
    if (T.bonk && !b.f2 && b.actT >= T.hold + T.n * T.dt) { b.f2 = true; emit(S, 'bonk', at(b, {})); }
    if (b.actT < b.actLen) return false;
    var c = T.end, f = S.fort;                    /* the fort may have changed under the flight */
    while (!open(f, c[0], c[1], c[2]) && c[1] < SF.H - 1) c = [c[0], c[1] + 1, c[2]];
    var take = b.takeY; setCell(b, c); b.from = b.to = b.cell;
    if (!held(f, c)) { plunge(S, b, b.act === 'sink' ? 'sink' : 'fly'); b.takeY = take; return false; }
    b.fell = Math.max(0, take - c[1]); emit(S, 'land', at(b, { fell: b.fell })); b.lastT = S.t; return true;
  }

  /* ---------------- toys ---------------- */
  function partner(f, i) { for (var k = 0; k < f.pipes.length; k++) { var p = f.pipes[k]; if (p[0] === i) return p[1]; if (p[1] === i) return p[0]; } return -1; }
  function pipeOut(f, i) { var j = partner(f, i); if (j < 0) return -1; var c = SF.XYZ(j), d = DIRS[f.rot[j] & 3]; return open(f, c[0] + d[0], c[1], c[2] + d[1]) ? j : -1; }
  var hitI = 0, hitNo = false;                    /* result of toyAt: the toy cell, and "he knows this one" */
  function usable(S, b, i, id) {
    if (b.sat.indexOf(i) >= 0) return false;
    var st = S.toys[i]; if (st && (st.by !== null || st.readyAt > S.t)) return false;
    if (id === 'bed' && b.kind && !sleepy(b)) return false;
    if (id === 'pipe' && pipeOut(S.fort, i) < 0) return false;
    var no = !!b.kind && (b.uses[id] || 0) >= tries(b); if (no && b.refused[id]) return false;   /* he has shown that he knows it: from now on he just steps over */
    hitI = i; hitNo = no; return true;
  }
  function tries(r) { return r.cheeky && !r.had ? 1 : TOY.USES; }                                       /* the cheeky one learns faster: he is on his way to the cupcakes */
  /* a bed is for someone who had some fun already; the Boss needs more of it, the cheeky one wants a cupcake first */
  function sleepy(r) { return r.stars.length >= (r.kind === 'boss' ? TOY.bed.boss : 1) && !(r.cheeky && !r.had); }
  function toyAt(S, b) {                          /* which toy acts on a body standing in its cell -> id | '' */
    var f = S.fort, c = b.cell, x = c[0], y = c[1], z = c[2], p, d, i, id;
    if (!open(f, x, y, z)) return '';
    i = I(x, y, z); p = PC[f.id[i]]; if (p && p.toy && usable(S, b, i, p.id)) return p.id;
    for (d = 0; d < 4; d++) {
      id = pid(f, x - DIRS[d][0], y, z - DIRS[d][1]); if (id !== 'glove' && id !== 'pipe') continue;
      i = I(x - DIRS[d][0], y, z - DIRS[d][1]); if ((f.rot[i] & 3) === d && usable(S, b, i, id)) return id;
    }
    if (y > 0 && pid(f, x, y - 1, z) === 'trapdoor' && usable(S, b, I(x, y - 1, z), 'trapdoor')) return 'trapdoor';
    return '';
  }
  function star(S, r, id) { if (r.stars.indexOf(id) >= 0) return; r.stars.push(id); S.stars++; if (r.cheeky && !r.had) r.need = Math.max(r.need, r.stars.length + 1); emit(S, 'star', at(r, { id: id, n: r.stars.length })); }
  function dropCake(S, r) {
    if (!r.cake) return;
    r.cake = false; r.caught++; if (r.going === 'out') r.going = 'in'; r.rt = null; if (r.cheeky) r.need = Math.min(r.need, Math.max(r.need0, r.stars.length));
    var c = spot(S, r), k = { uid: ++S.uid, x: c[0] + 0.5, y: 0, z: c[2] + 0.5, t: S.t }; k.y = cakeY(S.fort, c[0], c[1], c[2]);
    S.cakes.loose.push(k); emit(S, 'dropcake', { r: r, uid: k.uid, x: k.x, y: k.y, z: k.z });
  }
  function cakeY(f, x, y, z) { while (y < SF.H - 1 && !open(f, x, y, z)) y++; return mid(f, [x, drop(f, x, y, z), z]); }
  function touched(S, r, id) {                    /* a toy got him: use, star, chain, cupcake */
    var n = r.uses[id] = (r.uses[id] || 0) + 1;
    if (r.lastToy && r.lastToy !== id && S.t - r.lastT <= TOY.CHAIN) {
      r.chainN++; var p = r.lastToy + '>' + id; if (S.pairs.indexOf(p) < 0) S.pairs.push(p);
      emit(S, 'chain', at(r, { a: r.lastToy, b: id, n: r.chainN }));
    } else if (r.lastToy !== id || S.t - r.lastT > TOY.CHAIN) r.chainN = 1;
    r.lastToy = id; r.lastT = S.t; r.wants = null; r.rt = null; dropCake(S, r);
    if (id !== 'bed' && n === 1) star(S, r, id);
    return n === 1;
  }
  function sit(S, b, i, act, len, arm) { var st = toyState(S, i); st.by = b.kind ? b.uid : b.who; st.readyAt = S.t + len + arm; st.arm = arm; b.toy = i; begin(b, act, len); }
  function fire(S, b, id) {
    var f = S.fort, i = hitI, raider = !!b.kind, c = b.cell, st = toyState(S, i), T = TOY[id], first, k, d;
    if (hitNo) { b.sat.push(i); b.refused[id] = 1; emit(S, 'refuse', { r: b, id: id, i: i }); begin(b, 'refuse', 0.6); return; }
    b.sat.push(i); st.usedAt = S.t; st.readyAt = S.t + (T.rearm || 1);
    first = raider ? touched(S, b, id) : false;
    var p = SF.XYZ(i); emit(S, 'toy', who(b, { id: id, i: i, x: p[0] + 0.5, y: p[1], z: p[2] + 0.5, first: first }));
    if (id === 'tramp' || id === 'glove') { st.readyAt += HOLD[id]; launch(S, b, c, f.rot[i] & 3, id, T.profile, T.time, 'fly', id === 'glove' ? 0.14 : 0); }
    else if (id === 'whoopee') {
      launch(S, b, c, (b.d + 2) & 3, id, T.profile, T.time);
      for (k = 0; k < S.raiders.length; k++) {
        var o = S.raiders[k]; if (o === b || !hittable(o)) continue;
        var ex = o.x - c[0] - 0.5, ez = o.z - c[2] - 0.5;
        if (ex * ex + ez * ez > T.radius * T.radius + 0.01 || Math.abs(o.y - c[1]) > 1.1 || (o.uses.whoopee || 0) >= TOY.USES) continue;
        touched(S, o, id); if (o.act === 'stuck' || o.act === 'bathe') continue;
        d = dirOf(ex, ez, (b.d + 2) & 3); var oc = spot(S, o);
        setCell(o, oc); launch(S, o, oc, d, 'hop', [0], 0.35, 'hop', open(f, oc[0], oc[1] + 1, oc[2]) ? 0.45 : 0.15);
      }
    } else if (id === 'soap') { begin(b, 'slide', HOLD.soap + T.max / T.speed); b.hold = HOLD.soap; b.left = T.max; b.next = null; }
    else if (id === 'honey') sit(S, b, i, 'stuck', raider ? T.time : T.heroTime, T.rearm);
    else if (id === 'bath') sit(S, b, i, 'bathe', raider ? T.time : T.heroTime, T.rearm);
    else if (id === 'bed') {
      if (!raider) sit(S, b, i, 'nap', T.heroTime, 1);
      else { sit(S, b, i, 'sleep', b.windup ? 4 : 1e6, 1); emit(S, 'sleep', at(b, { i: i })); }
    } else if (id === 'trapdoor') {
      st.readyAt = S.t + T.delay + T.shut + T.rearm; var y = c[1] - 1; while (pid(f, c[0], y - 1, c[2]) === 'trapdoor') y--;
      if (open(f, c[0], y - 1, c[2])) { plunge(S, b, 'sink', T.delay); var tr = b.tr; tr.end = [c[0], drop(f, c[0], y - 1, c[2]), c[2]]; tr.fell = c[1] - tr.end[1]; tr.hang = T.delay - tr.dt; finishPath(f, tr); b.actLen = tr.len; b.to = tr.end; }
      else { begin(b, 'sink', T.delay + T.shut + 0.35); b.tr = null; b.depth = c[1] - y - 0.05; }
    } else if (id === 'pipe') { begin(b, 'pipe', T.time); b.pipeI = i; toyState(S, pipeOut(f, i)).readyAt = st.readyAt = S.t + T.time + T.flyTime + T.rearm; }
  }
  function stepSlide(S, b) {                      /* cell by cell, so live edits and toys on the way count */
    var f = S.fort, T = TOY.soap, c, n, u; if (b.actT < b.hold) return;
    if (!b.next) {
      if (!b.f1) { b.f1 = true; b.nT = 0; }
      c = b.cell; n = [c[0] + DIRS[b.d][0], c[1], c[2] + DIRS[b.d][1]];
      if (b.left <= 0 || !open(f, n[0], n[1], n[2])) { if (b.left > 0) emit(S, 'bonk', at(b, {})); return true; }
      if (!held(f, n)) { var h = HOLD.soap; HOLD.soap = 0; launch(S, b, c, b.d, 'soap', [0], 1 / T.speed); HOLD.soap = h; return; }
      if (pid(f, n[0], n[1], n[2]) === 'door') openDoor(S, b, I(n[0], n[1], n[2]));
      b.next = n; b.sx = b.x; b.sz = b.z; b.sy = b.y; b.left--; b.from = c; b.to = n;
    }
    b.nT += DT * T.speed; u = Math.min(1, b.nT); n = b.next; b.x = SF.lerp(b.sx, n[0] + 0.5, u); b.z = SF.lerp(b.sz, n[2] + 0.5, u); b.y = SF.lerp(b.sy, mid(f, n), u);
    if (u < 1) return;
    b.nT -= 1; setCell(b, n); b.next = null; b.lastT = S.t;
    var id = toyAt(S, b); if (!id) return;
    if (id === 'soap') { b.sat.push(hitI); var st = toyState(S, hitI); st.usedAt = S.t; st.readyAt = S.t + T.rearm; b.left = T.max; b.actT = b.hold; emit(S, 'toy', at(b, { id: id, i: hitI, first: false })); return; }
    if (!hitNo) fire(S, b, id);
  }
  function stepSink(S, b) {                       /* the pocket version: in, wait, pop out again */
    if (b.tr) return stepFlight(S, b);
    var t = b.actT, a = TOY.trapdoor.delay, e = b.actLen - 0.35, top = mid(S.fort, b.cell); settle(S, b);
    if (t >= a) { var k = t < e ? Math.min(1, (t - a) * (t - a) * G / 2 / b.depth) : 1 - (t - e) / 0.35; b.y = top - b.depth * k + (t > e ? 0.5 * Math.sin(Math.PI * Math.min(1, (t - e) / 0.35)) : 0); }
    if (t < b.actLen) return false;
    b.y = top; b.fell = 0; b.lastT = S.t; emit(S, 'land', at(b, { fell: 0 })); return true;
  }
  function stepPipe(S, b) {
    var f = S.fort, T = TOY.pipe, c = SF.XYZ(b.pipeI), u = smooth(b.actT / b.actLen);
    b.x = SF.lerp(b.sx, c[0] + 0.5, u); b.z = SF.lerp(b.sz, c[2] + 0.5, u); b.y = SF.lerp(b.sy, c[1], u);
    if (b.actT < b.actLen) return;
    var j = pid(f, c[0], c[1], c[2]) === 'pipe' ? pipeOut(f, b.pipeI) : -1;
    if (j < 0) { if (!open(f, b.cell[0], b.cell[1], b.cell[2])) j = -1; plunge(S, b, 'fly'); return; }   /* partner went away: back out */
    c = SF.XYZ(j); b.x = b.ox = c[0] + 0.5; b.y = b.oy = c[1]; b.z = b.oz = c[2] + 0.5; b.tele = true;
    setCell(b, c); launch(S, b, c, f.rot[j] & 3, 'pipe', T.profile, T.flyTime); b.heading = SF.dirHeading(b.d);
    b.sat.push(b.pipeI, j);
  }

  /* ---------------- raiders ---------------- */
  function hittable(r) { return !r.out && r.going !== 'home' && r.going !== 'gone' && !BUSY[r.act]; }
  function spot(S, r) {                           /* the open cell a body is in right now, also halfway through a move */
    var f = S.fort, a = r.from, b = r.to, c = r.cell, x = Math.floor(r.x), z = Math.floor(r.z);
    if (a && b && !same(a, b) && !STAY[r.act]) {
      if (r.act === 'drop' || r.act === 'float') c = b[0] === x && b[2] === z ? [x, SF.clamp(Math.floor(r.y + 0.3), b[1], a[1]), z] : a;
      else if (a[0] === b[0] && a[2] === b[2]) c = Math.abs(r.y - a[1]) < 0.5 ? a : b;
      else c = b[0] === x && b[2] === z ? b : a;
    }
    return open(f, c[0], c[1], c[2]) || !open(f, r.cell[0], r.cell[1], r.cell[2]) ? c : r.cell;
  }
  function makeRaider(S, kind, gate, windup) {
    var g = SF.GATES[gate], y = 0;
    var r = { uid: ++S.uid, kind: kind, windup: !!windup, gate: gate, x: g.bush[0], y: y, z: g.bush[1], ox: g.bush[0], oy: y, oz: g.bush[1], heading: SF.dirHeading(g.dir), cell: g.cell.slice(),
      act: 'wait', actT: 0, actLen: windup ? 0.4 : 0.8, stars: [], need: SF.needFor(kind, S.night, S.dare), need0: 0, cheeky: false, had: false, caught: 0, dash: false, refused: {}, uses: {}, cake: false, going: 'in', from: g.cell.slice(), to: g.cell.slice(), wants: null, toy: null,
      d: g.dir, out: true, cling: false, born: S.t, hx: 0, hz: 0, sx: 0, sy: 0, sz: 0, hold: 0, f1: false, f2: false, sat: [], lastToy: null, lastT: -99, chainN: 0, hitT: -99, rt: null, how: 'home', homeT: 0, fails: 0, moved: S.t, used: {}, tr: null, flyId: null, takeY: 0, fell: 0, tele: false, left: 0, next: null, nT: 0, step: null };
    r.need0 = r.need; begin(r, 'wait', r.actLen); S.raiders.push(r); emit(S, 'raider', at(r, {})); return r;
  }
  function speed(r) { return r.going === 'home' ? 3.5 : SF.RAIDERS[r.kind].speed * (r.cake ? SF.NAV.CAKE_SPEED : r.dash ? SF.PACE.scamper : 1); }
  function eager(S, r) { return S.mode === 'night' && r.going === 'in' && r.kind !== 'boss' && r.wants === null; }   /* scampers over bare lawn, tiptoes near the fort */
  function gone(S, r, how) {
    if (r.going === 'gone') return;
    release(S, r); if (r.cake) dropCake(S, r); r.going0 = r.going; r.going = 'gone'; r.how = how;
    if (r.windup) { emit(S, 'windupEnd', at(r, {})); return; }
    if (how === 'trip') S.tripN++; if (r.going0 === 'home') S.homeN++;
    emit(S, 'gone', at(r, { how: how }));
  }
  function stepRaider(S, r) {
    r.ox = r.x; r.oy = r.y; r.oz = r.z; r.tele = false; r.actT += DT; var f = S.fort, done = false;
    if (r.toy !== null && r.act !== 'fly') { var st = S.toys[r.toy]; if (!st || st.by !== r.uid) { r.toy = null; if (r.act === 'sleep' || r.act === 'bathe' || r.act === 'stuck') { begin(r, 'wait', 0.2); } } }
    hug(S, r);
    if (r.act === 'fly' || r.act === 'hop') { if (stepFlight(S, r)) landed(S, r); }
    else if (r.act === 'sink') { if (stepSink(S, r)) landed(S, r); }
    else if (r.act === 'slide') { if (stepSlide(S, r)) begin(r, 'land', 0.25); }
    else if (r.act === 'pipe') stepPipe(S, r);
    else if (r.out) done = stepOutside(S, r);
    else if (STAY[r.act]) { settle(S, r); if (r.act === 'grab') face(r, Math.atan2(f.stand % W + 0.5 - r.x, Math.floor(f.stand / W) % D + 0.5 - r.z)); done = r.actT >= r.actLen; }
    else done = stepMove(S, r);
    if (r.act === 'slide' || r.act === 'walk' || r.act === 'run' || r.act === 'jump' || r.act === 'door' || r.act === 'squeeze' || r.act === 'dig' || r.act === 'drop' || (r.act === 'push' && r.step && r.step.dir !== null)) face(r, SF.dirHeading(r.d));
    if (done) finish(S, r);
    if (r.going === 'home' && S.t - r.homeT > 8 && r.going !== 'gone' && !r.out) gone(S, r, r.how === 'trip' ? 'trip' : 'puff');
    if (r.act !== 'sleep' && S.t - r.moved > 20) gone(S, r, 'puff');           /* safety net: nobody is ever stuck */
    if (r.windup && S.t - r.born > 60) gone(S, r, 'home');
  }
  function hug(S, r) {                            /* lean on the wall he clings to */
    var tx = 0, tz = 0;
    if (r.act === 'clamber' || r.cling) { if (r.wall >= 0) { tx = DIRS[r.wall][0] * 0.16; tz = DIRS[r.wall][1] * 0.16; } }
    var k = SF.damp(8, DT); r.hx += (tx - r.hx) * k; r.hz += (tz - r.hz) * k;
  }
  function grip(f, x, y, z) { return solid(f, x, y, z) || pid(f, x, y, z) === 'door'; }
  function wallAt(f, c, or) { for (var k = 0; k < 4; k++) { var d = (or + k) & 3; if (grip(f, c[0] + DIRS[d][0], c[1], c[2] + DIRS[d][1]) || grip(f, c[0] + DIRS[d][0], c[1] - 1, c[2] + DIRS[d][1])) return d; } return -1; }
  function hangs(f, r) { var c = r.cell; return pid(f, c[0], c[1], c[2]) === 'door' || (r.cling && (wallAt(f, c, r.d) >= 0 || !!f.rope[I(c[0], c[1], c[2])])); }
  function landed(S, r) {
    r.moved = S.t; if (r.fell >= 3) { emit(S, 'bigfall', at(r, {})); dropCake(S, r); star(S, r, 'bigfall'); }
    var id = toyAt(S, r); if (id && !hitNo) { fire(S, r, id); return; }
    begin(r, 'land', r.fell >= 3 ? 0.6 : r.flyId === 'glove' ? 0.55 : 0.25);                          /* flat on his back for a moment after the glove */
  }
  function arrive(S, r) { if (!same(r.cell, r.to)) { r.moved = S.t; } setCell(r, r.to); r.from = r.to = r.cell; }
  function finish(S, r) {
    var over = r.actT - r.actLen, f = S.fort, a = r.act, i;
    if (a === 'sleep' && !r.windup) { gone(S, r, 'slept'); return; }
    if (a === 'stuck' || a === 'bathe' || a === 'sleep') release(S, r);
    else if (a === 'grab') { grab(S, r); if (r.going === 'gone') return; }
    else if (a === 'giggle') { r.going = 'home'; r.homeT = S.t; r.rt = null; }
    else if (a === 'trip') { r.going = 'home'; r.how = 'trip'; r.homeT = S.t; r.rt = null; }
    else if (a === 'push') { shove(S, r); }
    else if (!STAY[a]) { arrive(S, r); r.cling = (a === 'clamber') && !held(f, r.cell); }
    think(S, r, Math.min(over, DT));
  }
  function shove(S, r) {
    var i = r.step.push, f = S.fort, c = SF.XYZ(i), p = PC[f.id[i]]; r.rt = null;
    if (!p || !p.solid || !p.hp) return;
    var saved = { i: i, id: p.id, rot: f.rot[i], col: f.col[i], t: S.t }, res = SF.grid.push(f, c[0], c[1], c[2]);
    if (!res || !res.ok) { r.fails++; return; }
    r.moved = S.t; S.pushed.push(saved); (res.dropped || []).forEach(function (m) { if (S.toys[m.from]) { S.toys[m.to] = S.toys[m.from]; S.toys[m.to].by = null; delete S.toys[m.from]; } });
    emit(S, 'push', { r: r, i: i, id: p.id, x: c[0] + 0.5, y: c[1], z: c[2] + 0.5 }); sync(S);
  }
  function grab(S, r) {
    if (r.windup) { r.going = 'in'; r.hugged = true; return; }
    if (!SF.nav.atStand(S.fort, r.cell[0], r.cell[1], r.cell[2])) return;
    r.rt = null; r.going = 'out';
    if (S.cakes.stand > 0) { S.cakes.stand--; r.cake = r.had = true; emit(S, 'grab', at(r, {})); }
  }
  function giggle(S, r) { emit(S, 'full', at(r, {})); r.wants = null; begin(r, 'giggle', 0.9); r.going = 'home'; r.homeT = S.t; r.how = 'home'; r.rt = null; }
  function think(S, r, over) {                    /* standing in a cell: what now? */
    var f = S.fort, c = r.cell, id, m;
    if (r.hugged) { gone(S, r, 'home'); return; }
    if (open(f, c[0], c[1], c[2]) && !held(f, c) && !hangs(f, r)) { plunge(S, r, 'fly'); return; }
    if (held(f, c)) r.cling = false;
    if (r.going !== 'home') {
      id = toyAt(S, r); if (id) { fire(S, r, id); return; }
      if (r.stars.length >= r.need && !r.windup) { giggle(S, r); return; }
      if (r.caught && !r.cake && r.stars.length > 1 && (r.caught > 2 || knowsAll(S, r))) { trip(S, r); return; }
      if (S.night === 1 && !r.windup && S.t - r.born > 25) { trip(S, r); return; }
      if (r.going === 'in') {
        if (r.wants === null && (id = comfy(S, r)) >= 0) { r.wants = id; r.wantT = S.t; r.rt = null; begin(r, 'wait', 0.35); return; }
        if (r.wants !== null && (!wanted(S, r, r.wants) || S.t - r.wantT > 12)) { r.used[r.wants] = 1; r.wants = null; r.rt = null; }
        if (r.wants === null && SF.nav.atStand(f, c[0], c[1], c[2])) { begin(r, 'grab', 1); return; }
      }
    }
    m = nextStep(S, r);
    if (m === 'there') { if (r.going === 'in') { if (r.wants !== null) { r.used[r.wants] = 1; r.wants = null; } begin(r, 'wait', 0.2); } else leave(S, r); return; }
    if (!m) { if (r.going === 'home') { begin(r, 'giggle', 0.5); if (S.t - r.homeT > 2.5) gone(S, r, r.how === 'trip' ? 'trip' : 'puff'); return; } r.rt = null; if (++r.fails > 6) gone(S, r, 'puff'); else begin(r, 'wait', 0.4); return; }
    move(S, r, m, over);
  }
  /* he lost his cupcake and there is nothing new for him here (or he lost it three times): he trips over his tail and goes home (a bare lawn teaches nobody anything) */
  function knowsAll(S, r) { if (r.stars.indexOf('pillow') < 0) return false; for (var k = 0; k < S.kinds.length; k++) if (!r.uses[S.kinds[k]]) return false; return true; }
  /* is there a toy he has not met on his way in? (night 1: then Capy's pillow is only a laugh, the toy gets the star) */
  function toyAhead(S, r) {
    var f = S.fort, c = spot(S, r), R = SF.nav.route(f, c, r.kind, 'stand', { dir: r.d }), st = R ? [{ to: c }].concat(R.steps) : [], k, d, q, id;
    for (k = 0; k < st.length; k++) {
      q = st[k].to; id = pid(f, q[0], q[1], q[2]); if (SF.P[id] && SF.P[id].toy && id !== 'bed' && !r.uses[id]) return true;
      for (d = 0; d < 4; d++) { id = pid(f, q[0] - DIRS[d][0], q[1], q[2] - DIRS[d][1]); if (id === 'glove' && !r.uses.glove && (f.rot[I(q[0] - DIRS[d][0], q[1], q[2] - DIRS[d][1])] & 3) === d) return true; }
      if (q[1] > 0 && !r.uses.trapdoor && pid(f, q[0], q[1] - 1, q[2]) === 'trapdoor') return true;
    }
    return false;
  }
  function trip(S, r) { r.dash = false; dropCake(S, r); r.wants = null; begin(r, 'trip', 1.5); }
  function leave(S, r) {
    r.dash = false;
    if (r.cake && S.night === 1 && !r.windup) { trip(S, r); return; }
    if (r.cake) { r.cake = false; r.stole = true; S.cakes.lost++; emit(S, 'stolen', at(r, {})); }
    else if (r.going === 'out') r.empty = true;
    var c = r.cell, e = [c[0], W - 1 - c[0], c[2], D - 1 - c[2]], k = e.indexOf(Math.min(e[0], e[1], e[2], e[3])); r.d = [2, 0, 3, 1][k]; r.out = true; begin(r, r.going === 'home' ? 'run' : 'walk', 3 / speed(r)); r.gx = r.x + DIRS[r.d][0] * 3; r.gz = r.z + DIRS[r.d][1] * 3;
    r.leaving = true;
  }
  function stepOutside(S, r) {                    /* between the bush and the gate cell, both ways */
    var u, c = r.cell;
    if (r.leaving) {
      u = Math.min(1, r.actT / r.actLen); r.x = SF.lerp(r.sx, r.gx, u); r.z = SF.lerp(r.sz, r.gz, u); r.y = SF.lerp(r.sy, 0, Math.min(1, u * 6)); foot(S, r, u * 3); r.moved = S.t;
      if (u >= 1) gone(S, r, r.stole ? 'stole' : r.empty ? 'puff' : r.how); return false;
    }
    if (r.act === 'wait') { if (r.actT >= r.actLen) { r.dash = eager(S, r); begin(r, 'walk', 3 / speed(r)); } return false; }
    u = Math.min(1, r.actT / r.actLen); r.x = SF.lerp(r.sx, c[0] + 0.5, u); r.z = SF.lerp(r.sz, c[2] + 0.5, u); r.y = 0; foot(S, r, u * 3);
    if (u < 1) return false;
    r.out = false; r.moved = S.t; r.from = r.to = r.cell; return true;
  }
  function foot(S, r, dist) { var k = Math.floor(dist * 2); if (k !== r.footK) { r.footK = k; emit(S, 'step', { r: r }); } }
  function wanted(S, r, i) {                      /* a free bath he has not used, or a free bed once he has a star */
    var n = S.fort.id[i], st = S.toys[i]; if (r.used[i] || (st && (st.by !== null || st.readyAt > S.t))) return false;
    return n === SF.P.bath.n ? (r.uses.bath || 0) < tries(r) : n === SF.P.bed.n && sleepy(r) && !(r.windup && r.uses.bed);
  }
  function comfy(S, r) {
    var any = false, k; for (k = 0; k < S.cosy.length && !any; k++) any = wanted(S, r, S.cosy[k]);
    if (!any) return -1;
    var q = SF.nav.comfy(S.fort, r.cell[0], r.cell[1], r.cell[2], function (i) { return wanted(S, r, i); });
    return q && q.i !== I(r.cell[0], r.cell[1], r.cell[2]) ? q.i : -1;
  }
  function nextStep(S, r) {                       /* follows his route, replans when the fort or his place changed */
    var f = S.fort, R = r.rt, goal = r.going === 'in' ? (r.wants !== null ? SF.XYZ(r.wants) : 'stand') : 'exit', here = I(r.cell[0], r.cell[1], r.cell[2]);
    if (!R || R.v !== f.version || R.at !== here || R.g !== r.going || R.w !== r.wants) {
      var q = SF.nav.route(f, r.cell, r.kind, goal, { speedMul: speed(r) / SF.RAIDERS[r.kind].speed, noPush: r.going === 'home', dir: r.d });
      if (!q) { r.rt = null; return null; }
      R = r.rt = { v: f.version, at: here, g: r.going, w: r.wants, s: q.steps, k: 0 };
    }
    if (R.k >= R.s.length) return 'there';
    var m = R.s[R.k++]; R.at = I(m.to[0], m.to[1], m.to[2]); return m;
  }
  function navTime(r, m, or) { var n = SF.RAIDERS[r.kind].nav[m.move]; return n && n.time && m.move !== 'dig' ? n.time : m.time > 0 && isFinite(m.time) ? m.time : or; }
  function move(S, r, m, over) {
    var f = S.fort, a = r.cell, b = m.to; r.dash = m.move === 'walk' && a[1] === 0 && b[1] === 0 && eager(S, r) && !S.near[a[0] + W * a[2]] && !S.near[b[0] + W * b[2]];
    var one = 1 / speed(r), home = r.going === 'home', i, p, dd; r.step = m; r.from = a; r.to = b; r.fails = 0;
    if (a[0] !== b[0] || a[2] !== b[2]) r.d = dirOf(b[0] - a[0], b[2] - a[2], r.d);
    i = m.push; if (i === undefined || i === null) i = m.move === 'push' ? I(b[0], b[1], b[2]) : -1;
    if (i >= 0 && (p = PC[f.id[i]]) && p.solid) {
      var K = SF.RAIDERS[r.kind].nav.push, t = K ? K.time : p.hp || 2;
      if (S.mode === 'day') { begin(r, 'squeeze', t + one); emit(S, 'squeeze', { r: r, i: i, id: p.id, x: b[0] + 0.5, y: b[1], z: b[2] + 0.5 }); return; }
      m.push = i; begin(r, 'push', t); r.to = r.cell; if (a[0] === b[0] && a[2] === b[2]) m.dir = null; return;
    }
    if (S.mode === 'day' && !open(f, b[0], b[1], b[2])) { begin(r, 'squeeze', 1 + one); return; }
    dd = a[1] - b[1];
    if (m.move === 'door' || pid(f, b[0], b[1], b[2]) === 'door') {
      i = I(b[0], b[1], b[2]); r.knock = home || S.doors[i] !== undefined ? 0 : SF.NAV.door.extra; r.jam = false;
      if (r.kind === 'boss' && r.knock && (r.uses.door || 0) < TOY.USES) { r.jam = true; r.knock = SF.RAIDERS.boss.jam; r.uses.door = (r.uses.door || 0) + 1; emit(S, 'jam', at(r, { i: i })); }
      begin(r, home ? 'run' : 'door', r.knock + one); return;
    }
    if (m.move === 'clamber') { r.wall = m.dir >= 0 && (grip(f, a[0] + DIRS[m.dir][0], a[1], a[2] + DIRS[m.dir][1]) || grip(f, b[0] + DIRS[m.dir][0], b[1], b[2] + DIRS[m.dir][1])) ? m.dir : -1; begin(r, 'clamber', home ? 0.35 : navTime(r, m, 2)); }
    else if (m.move === 'jump') { begin(r, 'jump', home ? 0.45 : navTime(r, m, 0.6)); r.hold = 0.1; }
    else if (m.move === 'dig') begin(r, 'dig', navTime(r, m, 2));
    else if (m.move === 'float' && !home) begin(r, 'float', (a[0] !== b[0] || a[2] !== b[2] ? one : 0) + Math.max(1, dd) * SF.NAV.float.timePer);
    else if (m.move === 'drop' || m.move === 'float') begin(r, 'drop', (a[0] !== b[0] || a[2] !== b[2] ? one : 0) + (home ? Math.sqrt(2 * Math.max(1, dd) / G) : SF.NAV.drop.extra));
    else begin(r, home ? 'run' : 'walk', one, over);
  }
  function stepMove(S, r) {                       /* one planned move from r.from to r.to -> done? */
    var f = S.fort, a = r.from, b = r.to, L = r.actLen, t = Math.min(r.actT, L), u = t / L, bx = b[0] + 0.5 + r.hx, bz = b[2] + 0.5 + r.hz, act = r.act, w = u, one = 1 / speed(r), far = a[0] !== b[0] || a[2] !== b[2], h, k;
    if (act === 'clamber') {
      r.x = SF.lerp(r.sx, bx, u); r.z = SF.lerp(r.sz, bz, u); r.y = SF.lerp(r.sy, held(f, b) ? mid(f, b) : b[1], u - Math.sin(4 * Math.PI * u) / (4 * Math.PI) * 0.8);
      if (r.wall >= 0) face(r, SF.dirHeading(r.wall));
    } else if (act === 'jump') {
      u = SF.clamp((t - r.hold) / (L - r.hold), 0, 1); r.x = SF.lerp(r.sx, bx, u); r.z = SF.lerp(r.sz, bz, u); r.y = SF.lerp(r.sy, mid(f, b), smooth(u * 1.25)) + 0.4 * Math.sin(Math.PI * u);
    } else if (act === 'dig') {
      u = smooth((t - 0.2) / (L - 0.45)); r.x = SF.lerp(r.sx, bx, u); r.z = SF.lerp(r.sz, bz, u);
      r.y = t > L - 0.25 ? 0.3 * Math.sin(Math.PI * (t - L + 0.25) / 0.25) : 0;                        /* the mound moves along the lawn; the model hides the rest of him */
    } else if (act === 'drop' || act === 'float') {
      w = far ? Math.min(1, t / one) : 1; h = far ? 0.5 * one : 0; r.x = SF.lerp(r.sx, bx, far ? w : Math.min(1, t / 0.15)); r.z = SF.lerp(r.sz, bz, far ? w : Math.min(1, t / 0.15));
      k = act === 'float' ? SF.clamp((t - h) / (L - h), 0, 1) : SF.clamp((t - h) / Math.min(L - h, Math.sqrt(2 * Math.max(0.5, a[1] - b[1]) / G)), 0, 1);
      r.y = SF.lerp(r.sy, mid(f, b), act === 'float' ? k : k * k); if (k >= 1 && !r.f1) { r.f1 = true; emit(S, 'land', at(r, { fell: a[1] - b[1] })); }
      if (act === 'float') { r.x += 0.1 * Math.sin(k * 9) * Math.sin(Math.PI * k); }
    } else {                                      /* walk, run, door, squeeze: over the floor */
      if (act === 'door' || (act === 'run' && r.actLen > one + 0.01)) {
        k = r.knock; w = t < k ? 0.14 * Math.min(1, t / 0.2) : (k ? 0.14 : 0) + (k ? 0.86 : 1) * Math.min(1, (t - k) / one);
        if (t >= k && !r.f1) { r.f1 = true; if (r.jam) star(S, r, 'door'); }
      }
      if (pid(f, b[0], b[1], b[2]) === 'door' && (act !== 'door' || t >= r.knock)) openDoor(S, r, I(b[0], b[1], b[2]));
      r.x = SF.lerp(r.sx, bx, w); r.z = SF.lerp(r.sz, bz, w); r.y = floorY(f, a, b, r, w);
      if (act === 'walk' || act === 'run') foot(S, r, r.x + r.z + 100);
    }
    return r.actT >= L;
  }
  function floorY(f, a, b, r, w) {                /* follows ramps; smooths a half step between two floors */
    var sa = surf(f, a[0], a[1], a[2], r.x, r.z), sb = surf(f, b[0], b[1], b[2], r.x, r.z), y0 = surf(f, a[0], a[1], a[2], r.sx, r.sz);
    var ex = (a[0] + b[0] + 1) / 2, ez = (a[2] + b[2] + 1) / 2, gap = surf(f, b[0], b[1], b[2], ex, ez) - surf(f, a[0], a[1], a[2], ex, ez);
    var past = a[0] === b[0] && a[2] === b[2] ? w >= 0.5 : Math.floor(r.x) === b[0] && Math.floor(r.z) === b[2];
    return (past ? sb - gap : sa) + gap * smooth((w - 0.2) / 0.6) + (r.sy - y0) * (1 - w) * (1 - w);
  }

  /* ---------------- heroes ---------------- */
  function heroSpot(S, n) {
    var f = S.fort, s = SF.XYZ(f.stand), k, d, y, ring;
    for (ring = 1; ring < 4; ring++) for (k = 0; k < 4; k++) { d = DIRS[(k + 1 + n * 2) & 3]; for (y = s[1]; y >= 0; y--) if (open(f, s[0] + d[0] * ring, y, s[2] + d[1] * ring) && held(f, [s[0] + d[0] * ring, y, s[2] + d[1] * ring]) && !(PC[f.id[I(s[0] + d[0] * ring, y, s[2] + d[1] * ring)]] || {}).toy) return [s[0] + d[0] * ring, y, s[2] + d[1] * ring]; }
    y = s[1] + 1; while (y < SF.H - 1 && !open(f, s[0], y, s[2])) y++; return [s[0], y, s[2]];
  }
  function addHero(S, name) {
    var k; for (k = 0; k < S.heroes.length; k++) if (S.heroes[k].who === name) return S.heroes[k];
    var c = heroSpot(S, S.heroes.length), y = mid(S.fort, c), d = 1;
    var h = { who: name, x: c[0] + 0.5, y: y, z: c[2] + 0.5, ox: c[0] + 0.5, oy: y, oz: c[2] + 0.5, heading: SF.dirHeading(1), act: 'idle', actT: 0, actLen: 0, swingT: 99, cell: c, path: null, speed: 0,
      vx: 0, vy: 0, vz: 0, d: d, goal: null, hunt: null, hx: 0, hz: 0, sx: 0, sy: 0, sz: 0, hold: 0, f1: false, f2: false, sat: [], toy: null, lastT: 0, tr: null, flyId: null, takeY: 0, fell: 0, from: c, to: c, cling: false, tele: false, left: 0, next: null, nT: 0,
      arc: 0.15, lag: 0, blockT: 0, blockD: -1, wpT: 0, tries: 0, ver: S.fort.version, huntT: 0, walked: 0, bub: null, swingHit: false };
    S.heroes.push(h); return h;
  }
  /* the night begins where the evening left him: a few steps, or his bubble, bring him to the cakes. b = a body {x,y,z,heading} or a cell */
  function enter(S, h, b) {
    var f = S.fort, home = h.cell, arr = Array.isArray(b), c = arr ? b : [b.x, b.y + 0.01, b.z], w; c = [Math.floor(c[0]), Math.floor(c[1]), Math.floor(c[2])];
    if (!open(f, c[0], c[1], c[2]) || !held(f, c)) return;
    h.cell = h.from = h.to = c; h.x = h.ox = arr ? c[0] + 0.5 : b.x; h.z = h.oz = arr ? c[2] + 0.5 : b.z; h.y = h.oy = surf(f, c[0], c[1], c[2], h.x, h.z); if (!arr && isFinite(b.heading)) h.heading = b.heading;
    if (SF.nav.atStand(f, c[0], c[1], c[2])) return;
    var s = SF.XYZ(f.stand), k, q, L = 1e9; for (k = 0; k < 4; k++) { q = [s[0] + DIRS[k][0], s[1], s[2] + DIRS[k][1]]; w = Math.abs(q[0] - c[0]) + Math.abs(q[2] - c[2]); if (w < L && open(f, q[0], q[1], q[2]) && held(f, q) && !SF.nav.hazard(f, q[0], q[1], q[2])) { L = w; home = q; } }
    w = SF.nav.walk(f, c, home); if (w && w.length <= 6) setGoal(S, h, home); else between(S, function () { bubble(S, h, home); });
  }
  function free(h) { return h.act === 'idle' || h.act === 'walk' || h.act === 'swing' || h.act === 'fall'; }
  function pass(f, h, x, y, z, d) {               /* may his edge enter this cell moving in direction d? 2 = up a ramp */
    if (open(f, x, y, z)) return 1;
    return SF.inside(x, y, z) && f.id[I(x, y, z)] === SF.P.ramp.n && (f.rot[I(x, y, z)] & 3) === d && open(f, x, y + 1, z) ? 2 : 0;
  }
  function moveAxis(S, h, ax, dv) {
    if (!dv) return;
    var f = S.fort, s = dv > 0 ? 1 : -1, d = ax ? (s > 0 ? 1 : 3) : (s > 0 ? 0 : 2), p = ax ? h.z : h.x, q = ax ? h.x : h.z, c = h.cell, y = c[1], cur = c[ax ? 2 : 0], row = c[ax ? 0 : 2], n = p + dv, lead = Math.floor(n + s * HERO.r), k, side;
    if (lead !== cur) {
      var ok = ax ? pass(f, h, row, y, lead, d) : pass(f, h, lead, y, row, d), lim = s > 0 ? lead - HERO.r : lead + 1 + HERO.r;
      if (!ok) { h.blockD = d; h.blocked = true; n = s > 0 ? Math.max(p, Math.min(n, lim)) : Math.min(p, Math.max(n, lim)); }
      else for (k = -1; k <= 1; k += 2) {           /* a corner in the way: slip round it */
        side = Math.floor(q + k * 0.24); if (side === row || (ax ? pass(f, h, side, y, lead, d) : pass(f, h, lead, y, side, d))) continue;
        n = s > 0 ? Math.max(p, Math.min(n, lim)) : Math.min(p, Math.max(n, lim)); if (ax) h.x -= k * Math.abs(dv) * 0.8; else h.z -= k * Math.abs(dv) * 0.8;
      }
    }
    n = SF.clamp(n, HERO.r, (ax ? D : W) - HERO.r); if (ax) h.z = n; else h.x = n;
    var nc = Math.floor(n); if (nc === cur) return;
    var to = ax ? [row, y, nc] : [nc, y, row], below = y > 0 ? f.id[I(c[0], y - 1, c[2])] : 0, was = f.rot[I(c[0], Math.max(0, y - 1), c[2])] & 3;
    if (!open(f, to[0], y, to[2])) to[1] = y + 1;                                                     /* onto a ramp */
    else if (below === SF.P.ramp.n && h.act !== 'fall' && was === ((d + 2) & 3) && open(f, to[0], y - 1, to[2])) to[1] = y - 1;   /* off its low end */
    setCell(h, to);
  }
  function unpin(S, h) {                          /* ease out of a wall he overlaps (after a fall along an edge) */
    var f = S.fort, c = h.cell, k, d, o, m = 3 * DT;
    for (k = 0; k < 4; k++) {
      d = DIRS[k]; if (pass(f, h, c[0] + d[0], c[1], c[2] + d[1], k)) continue;
      o = d[0] > 0 ? h.x + HERO.r - c[0] - 1 : d[0] < 0 ? c[0] - h.x + HERO.r : d[1] > 0 ? h.z + HERO.r - c[2] - 1 : c[2] - h.z + HERO.r;
      if (o > 1e-4) { o = Math.min(o, m); h.x -= d[0] * o; h.z -= d[1] * o; }
    }
  }
  function bubble(S, h, c) {
    var L = Math.sqrt(Math.pow(c[0] + 0.5 - h.x, 2) + Math.pow(c[1] - h.y, 2) + Math.pow(c[2] + 0.5 - h.z, 2));
    var was = h.act === 'bubble'; release(S, h); begin(h, 'bubble', Math.max(was ? 0.1 : 0.3, L / HERO.bubble)); h.bub = c; h.gy = mid(S.fort, c); h.vx = h.vz = h.vy = 0; h.path = null; h.blockT = 0; if (!was) emit(S, 'bubble', at(h, { on: true }));
  }
  function escape(S, h) {                         /* something was built on top of him: float to the nearest free cell */
    var f = S.fort, c = h.cell, best = null, bd = 1e9, x, y, z, v;
    for (y = 0; y < SF.H; y++) for (z = Math.max(0, c[2] - 3); z <= Math.min(D - 1, c[2] + 3); z++) for (x = Math.max(0, c[0] - 3); x <= Math.min(W - 1, c[0] + 3); x++) {
      v = Math.abs(x - c[0]) + Math.abs(z - c[2]) + Math.abs(y - c[1]) * 1.5; if (v < bd && open(f, x, y, z) && held(f, [x, y, z])) { bd = v; best = [x, y, z]; }
    }
    if (best) bubble(S, h, best);
  }
  function setGoal(S, h, c) {
    if (!c) return; var f = S.fort, x = SF.clamp(Math.floor(c[0]), 0, W - 1), y = SF.clamp(Math.floor(c[1]), 0, SF.H - 1), z = SF.clamp(Math.floor(c[2]), 0, D - 1);
    if (!(x >= 0 && y >= 0 && z >= 0)) return;     /* NaN */
    while (y < SF.H - 1 && !open(f, x, y, z)) y++;
    c = [x, drop(f, x, y, z), z]; if (h.goal && same(h.goal, c)) return;
    h.goal = c; h.path = null; h.tries = 0; h.wpT = 0;
  }
  /* one bound: over his own toys, or up a wall two high. h.path[0] is where he lands -> true when he took off */
  function leap(S, h) {
    var f = S.fort, c = h.cell, p = h.path, a = p[0], dx = a[0] - c[0], dz = a[2] - c[2], hz = SF.nav.hazard, top = 0, n = 0, up = a[1] - c[1], b;
    if (Math.abs(dx) + Math.abs(dz) !== 1 || !held(f, c)) return false;
    while (n < p.length - 1 && n < 3 && hz(f, p[n][0], p[n][1], p[n][2])) { b = p[n + 1]; if (b[0] - p[n][0] !== dx || b[2] - p[n][2] !== dz || Math.abs(b[1] - c[1]) > 1 || p[n][1] - c[1] > 1) break; top = Math.max(top, p[n][1] - c[1]); n++; }
    if (!n && up !== 2 && !hz(f, c[0], c[1], c[2]) && !(p.length > 1 && hz(f, a[0], a[1], a[2]))) return false;
    if (!n && (up < -1 || (up > 0 && !open(f, c[0], c[1] + up, c[2])))) return false;
    p.splice(0, n); b = p[0]; begin(h, 'hop', up === 2 ? 0.4 : 0.26 + 0.14 * n); h.to = b; h.d = dirOf(dx, dz, h.d); h.wpT = 0; h.lag = up > 0 && !n ? 0.35 : 0;
    h.arc = top + (open(f, c[0], c[1] + top + 1, c[2]) ? n ? 0.6 : 0.25 : 0.3); h.gx = b[0] + 0.5; h.gz = b[2] + 0.5; h.gy = mid(f, b); h.vx = h.vz = 0;
    if (pid(f, b[0], b[1], b[2]) === 'door') openDoor(S, h, I(b[0], b[1], b[2]));
    return true;
  }
  function steer(S, h, m) {                       /* tap-to-walk: aim at the next cell of the path -> m[0], m[1] */
    var g = h.goal, c = h.cell, w, dx, dz, L; m[0] = m[1] = 0;
    if (h.path && h.ver !== S.fort.version) h.path = null;
    if (!h.path) {
      if (h.tries > 3) { h.goal = null; if (!same(c, g)) bubble(S, h, g); return; }
      if (h.act === 'fall') return;
      h.path = same(c, g) ? [g] : SF.nav.walk(S.fort, c, g); h.ver = S.fort.version; h.wpT = 0; h.tries++;
      if (!h.path || !h.path.length) { h.path = null; h.goal = null; bubble(S, h, g); return; }
      h.path = h.path.slice(); if (h.path.length > 1 && same(h.path[0], c)) h.path.shift();
    }
    for (;;) {
      w = h.path[0]; dx = w[0] + 0.5 - h.x; dz = w[2] + 0.5 - h.z; L = Math.sqrt(dx * dx + dz * dz);
      if (L > (h.path.length > 1 ? 0.12 : 0.06) || h.act === 'fall') break;
      h.path.shift(); h.wpT = 0; if (!h.path.length) { h.path = null; h.goal = null; h.tries = 0; return; }
    }
    if (h.act !== 'fall' && leap(S, h)) return;
    if ((h.wpT += DT) > 1.5) { h.path = null; return; }
    if (L > 0) { var k = h.path.length > 1 ? 1 : Math.min(1, L / 0.3 + 0.1); m[0] = dx / L * k; m[1] = dz / L * k; }
  }
  function hunt(S, h) {
    var r = null, k; for (k = 0; k < S.raiders.length; k++) if (S.raiders[k].uid === h.hunt) r = S.raiders[k];
    if (!r || r.going === 'gone' || r.going === 'home' || r.act === 'sleep') { h.hunt = null; h.goal = h.path = null; return; }
    var dx = r.x - h.x, dz = r.z - h.z, L = Math.sqrt(dx * dx + dz * dz);
    if (L < 1.25 && Math.abs(r.y - h.y) < 1.2) { if (h.swingT >= HERO.swingCd && hittable(r) && S.t - r.hitT >= HERO.again) { swing(S, h); h.hunt = null; } h.goal = h.path = null; return; }
    if (S.t < h.huntT) return;
    h.huntT = S.t + 0.35; var c = r.out ? r.cell : r.act === 'fly' ? r.to : spot(S, r), f = S.fort;
    c = [c[0], drop(f, c[0], c[1], c[2]), c[2]]; if (!open(f, c[0], c[1], c[2]) || (h.goal && same(h.goal, c)) || same(h.cell, c)) return;
    setGoal(S, h, c);
  }
  function chase(S, h) {                          /* the bubble follows the one he is after and pops right beside him */
    var r = null, k, f = S.fort, c, q; for (k = 0; k < S.raiders.length; k++) if (S.raiders[k].uid === h.hunt) r = S.raiders[k];
    if (!r || r.out || r.going === 'gone' || r.going === 'home') return;
    k = [Math.floor(h.x), Math.floor(h.y + 0.2), Math.floor(h.z)];
    if (Math.abs(r.x - h.x) + Math.abs(r.z - h.z) < 1.2 && Math.abs(r.y - h.y) < 0.6 && open(f, k[0], k[1], k[2]) && held(f, k) && !SF.nav.hazard(f, k[0], k[1], k[2])) { emit(S, 'bubble', at(h, { on: false })); setCell(h, k); idle(h); h.huntT = 0; return; }
    if (S.t < h.huntT || r.act === 'fly') return;
    h.huntT = S.t + 0.35; q = spot(S, r); c = [q[0], drop(f, q[0], q[1], q[2]), q[2]]; if (open(f, c[0], c[1], c[2]) && !same(c, h.bub)) bubble(S, h, c);
  }
  function swing(S, h) { h.swingT = 0; if (h.act === 'idle' || h.act === 'walk') begin(h, 'swing', 0.35); emit(S, 'swing', at(h, {})); }
  function pillows(S, h) {
    for (var k = 0; k < S.raiders.length; k++) {
      var r = S.raiders[k], dx = r.x - h.x, dz = r.z - h.z; if (dx * dx + dz * dz > HERO.swingR * HERO.swingR || Math.abs(r.y - h.y) > 1.4 || S.t - r.hitT < HERO.again || !hittable(r)) continue;
      var c = spot(S, r), d = dirOf(dx, dz, dirOf(Math.sin(h.heading), Math.cos(h.heading)));
      r.hitT = S.t; emit(S, 'pillow', { h: h, r: r, x: r.x, y: r.y, z: r.z }); release(S, r); r.wants = null; r.rt = null; r.moved = S.t; dropCake(S, r); if (!(S.night === 1 && !r.windup && toyAhead(S, r))) star(S, r, 'pillow');
      setCell(r, c); launch(S, r, c, d, 'pillow', HERO.pillow.profile, HERO.pillow.time);
    }
  }
  var M = [0, 0];
  function stepHero(S, h, inp) {
    h.ox = h.x; h.oy = h.y; h.oz = h.z; h.tele = false; h.actT += DT; h.swingT += DT; var f = S.fort, a = h.act, u, c = h.cell, mx = 0, mz = 0, L;
    if (inp) {
      mx = +inp.mx || 0; mz = +inp.mz || 0; L = Math.sqrt(mx * mx + mz * mz); if (!isFinite(L)) mx = mz = L = 0; if (L > 1) { mx /= L; mz /= L; }
      if (inp.go) { h.hunt = null; setGoal(S, h, inp.go); }
      if (inp.hunt !== null && inp.hunt !== undefined) { if (h.hunt !== inp.hunt) { h.huntT = 0; h.goal = h.path = null; } h.hunt = inp.hunt; }
      if (L > 0.15) { h.goal = h.path = null; h.hunt = null; }
      if (inp.swing && h.swingT >= HERO.swingCd && a !== 'bubble' && a !== 'stuck' && a !== 'bathe' && a !== 'nap' && a !== 'pipe' && a !== 'sink') swing(S, h);
    }
    if (h.swingT < 0.2 && h.act !== 'bubble') pillows(S, h);
    a = h.act;
    if (a === 'fly') { if (stepFlight(S, h)) heroLand(S, h); }
    else if (a === 'sink') { if (stepSink(S, h)) heroLand(S, h); }
    else if (a === 'slide') { if (stepSlide(S, h)) idle(h); if (h.act === 'slide') face(h, SF.dirHeading(h.d)); }
    else if (a === 'pipe') stepPipe(S, h);
    else if (a === 'stuck' || a === 'bathe' || a === 'nap') { settle(S, h); if (h.actT >= h.actLen || !S.toys[h.toy] || S.toys[h.toy].by !== h.who) { release(S, h); idle(h); } }
    else if (a === 'bubble') {
      u = Math.min(1, h.actT / h.actLen); c = h.bub; h.x = SF.lerp(h.sx, c[0] + 0.5, u); h.z = SF.lerp(h.sz, c[2] + 0.5, u); h.y = SF.lerp(h.sy, h.gy, u) + 0.3 * Math.sin(Math.PI * u); face(h, Math.atan2(c[0] + 0.5 - h.sx, c[2] + 0.5 - h.sz));
      if (u >= 1) { emit(S, 'bubble', at(h, { on: false })); setCell(h, c); idle(h); if (h.hunt !== null) h.huntT = 0; }
      else if (h.hunt !== null) chase(S, h);
    } else if (a === 'hop') {
      u = Math.min(1, h.actT / h.actLen); c = h.to; L = Math.max(0, (u - h.lag) / (1 - h.lag)); h.x = SF.lerp(h.sx, h.gx, L); h.z = SF.lerp(h.sz, h.gz, L);
      h.y = SF.lerp(h.sy, h.gy, 1 - (1 - u) * (1 - u)) + h.arc * Math.sin(Math.PI * u); face(h, SF.dirHeading(h.d));
      if (u >= 1) { L = h.path; setCell(h, c); idle(h); h.path = L; emit(S, 'step', { h: h }); if (!L || L.length < 2) feel(S, h); }                 /* on his way over his own toys nothing gets him */
    } else {
      if (h.hunt !== null) hunt(S, h);
      if (h.goal && free(h) && mx * mx + mz * mz < 0.02) { steer(S, h, M); mx = M[0]; mz = M[1]; }
      if (free(h)) walkFree(S, h, mx, mz);
    }
    h.speed = h.act === 'walk' || h.act === 'swing' ? Math.sqrt(h.vx * h.vx + h.vz * h.vz) : 0;
    if (h.act !== 'bubble') { c = h.cell; if (pid(f, c[0], c[1], c[2]) === 'door') openDoor(S, h, I(c[0], c[1], c[2])); }
    touchCakes(S, h); fixWalls(S, h);
  }
  function idle(h) { begin(h, 'idle', 0); h.vy = 0; h.path = null; }
  function heroLand(S, h) { h.vx = h.vz = 0; idle(h); feel(S, h); }
  function feel(S, h) {                           /* toys act on him when he is well inside the cell */
    var c = h.cell; if (Math.abs(h.x - c[0] - 0.5) > 0.4 || Math.abs(h.z - c[2] - 0.5) > 0.4 || !held(S.fort, c)) return false;
    var id = toyAt(S, h); if (!id) return false;
    h.from = h.to = c; fire(S, h, id); h.vx = h.vz = 0; h.path = null; return true;
  }
  function walkFree(S, h, mx, mz) {
    var f = S.fort, c = h.cell, V = HERO.speed * (h.hunt !== null && h.goal ? HERO.rush : 1), m = V * DT / HERO.accel, falling = h.act === 'fall', want = mx * mx + mz * mz > 0.0004, dx, dz, L, d, y;
    if (!open(f, c[0], c[1], c[2])) { escape(S, h); return; }
    dx = mx * V - h.vx; dz = mz * V - h.vz; L = Math.sqrt(dx * dx + dz * dz); if (L > m) { dx *= m / L; dz *= m / L; } h.vx += dx; h.vz += dz;
    h.blocked = false; moveAxis(S, h, 0, h.vx * DT); moveAxis(S, h, 1, h.vz * DT); unpin(S, h); c = h.cell;
    if (want) { d = h.d = dirOf(mx, mz, h.d); face(h, Math.atan2(mx, mz), 16); }
    if (falling) {
      h.vy -= G * DT; h.y += h.vy * DT; y = Math.max(0, Math.floor(h.y + 0.001)); if (y < c[1] && open(f, c[0], y, c[2])) { c = h.cell = [c[0], y, c[2]]; h.sat.length = 0; }
      if (held(f, c)) { y = surf(f, c[0], c[1], c[2], h.x, h.z); if (h.y <= y) { h.y = y; emit(S, 'land', at(h, { fell: Math.max(0, h.takeY - c[1]) })); h.vy = 0; begin(h, 'idle', 0); feel(S, h); } }
      return;
    }
    if (!held(f, c)) { if (h.act !== 'fall') { begin(h, 'fall', 0); h.vy = 0; h.takeY = c[1]; } return; }
    y = surf(f, c[0], c[1], c[2], h.x, h.z); h.y += SF.clamp(y - h.y, -8 * DT, 8 * DT);
    if (feel(S, h)) return;
    L = Math.sqrt(h.vx * h.vx + h.vz * h.vz);
    if (h.act === 'swing') { if (h.actT >= h.actLen) begin(h, L > 0.3 ? 'walk' : 'idle', 0); } else if (L > 0.3 !== (h.act === 'walk')) begin(h, L > 0.3 ? 'walk' : 'idle', 0);
    h.walked += L * DT; if (h.walked > 0.8) { h.walked = 0; emit(S, 'step', { h: h }); }
    if (!h.blocked || !want || (d & 1 ? Math.abs(mz) : Math.abs(mx)) < 0.8 * Math.sqrt(mx * mx + mz * mz) || h.blockD !== d) { h.blockT = 0; return; }
    h.blockT += DT; dx = c[0] + DIRS[d][0]; dz = c[2] + DIRS[d][1];
    if (h.blockT > 0.03 && SF.inside(dx, c[1], dz) && pid(f, dx, c[1], dz) !== 'stand' && open(f, dx, c[1] + 1, dz) && open(f, c[0], c[1] + 1, c[2])) {   /* hop up one level */
      begin(h, 'hop', HERO.hop); h.arc = 0.15; h.lag = 0; h.to = [dx, c[1] + 1, dz]; h.blockT = 0; L = 0.35;
      h.gx = DIRS[d][0] ? (d === 0 ? dx + L : dx + 1 - L) : SF.clamp(h.x, dx + 0.3, dx + 0.7); h.gz = DIRS[d][1] ? (d === 1 ? dz + L : dz + 1 - L) : SF.clamp(h.z, dz + 0.3, dz + 0.7); h.gy = surf(f, dx, c[1] + 1, dz, h.gx, h.gz); return;
    }
    if (h.blockT > HERO.pushHold) for (; SF.inside(dx, c[1], dz); dx += DIRS[d][0], dz += DIRS[d][1]) if (open(f, dx, c[1], dz)) { bubble(S, h, [dx, c[1], dz]); return; }
  }
  function touchCakes(S, h) {
    var A = S.cakes.loose, k, c; for (k = A.length - 1; k >= 0; k--) {
      c = A[k]; if (S.t - c.t < 0.35 || Math.abs(c.y - h.y) > 1.1 || (c.x - h.x) * (c.x - h.x) + (c.z - h.z) * (c.z - h.z) > HERO.grabR * HERO.grabR) continue;
      A.splice(k, 1); S.cakes.stand++; emit(S, 'rescue', { h: h, uid: c.uid, x: c.x, y: c.y, z: c.z });
    }
  }
  function busyCell(S, i) {
    var k, b, c, x = i % W, z = Math.floor(i / W) % D, y = Math.floor(i / (W * D));
    function near(b) { return Math.abs(b.x - x - 0.5) < 0.82 && Math.abs(b.z - z - 0.5) < 0.82 && b.y > y - 0.9 && b.y < y + 0.95; }
    for (k = 0; k < S.raiders.length; k++) { b = S.raiders[k]; if (b.out || b.going === 'gone') continue; c = b.to; if (near(b) || I(c[0], c[1], c[2]) === i || I(b.cell[0], b.cell[1], b.cell[2]) === i || (b.step && b.step.push === i && b.act === 'push')) return true; }
    for (k = 0; k < S.heroes.length; k++) { b = S.heroes[k]; if (near(b) || I(b.cell[0], b.cell[1], b.cell[2]) === i || (b.act !== 'idle' && b.act !== 'walk' && b.to && I(b.to[0], b.to[1], b.to[2]) === i) || (b.act === 'bubble' && I(b.bub[0], b.bub[1], b.bub[2]) === i)) return true; }
    return false;
  }
  function fixWalls(S, h) {                       /* pushed pieces near Capy pop back, one at a time */
    if (S.t < S.fixT) return;
    for (var k = 0; k < S.pushed.length; k++) {
      var p = S.pushed[k], c; if (S.t - p.t < 2.5) continue;
      c = SF.XYZ(p.i); if (Math.abs(h.x - c[0] - 0.5) > 0.5 + HERO.restoreR || Math.abs(h.z - c[2] - 0.5) > 0.5 + HERO.restoreR || Math.abs(h.y - c[1]) > 1.2 || busyCell(S, p.i)) continue;
      var res = SF.grid.restore(S.fort, p); if (!res || !res.ok) continue;
      S.pushed.splice(k, 1); S.fixT = S.t + 0.12; emit(S, 'restore', { i: p.i, id: p.id, h: h, x: c[0] + 0.5, y: c[1], z: c[2] + 0.5 }); sync(S); return;
    }
  }

  /* ---------------- the night: who comes, when, and the end ---------------- */
  function nightList(night, help, rng, dare) {           /* the same rules, in the same order, as progress.js */
    var n = [0, 0, 0, 0, 0], total = 0, price = [1, 2, 2, 3, 6], k, i, out = [];
    if (night < SF.NIGHTS.length) SF.NIGHTS[night].forEach(function (c, i) { n[i] = c; total += c; });
    else {
      var B = Math.min(34, 20 + Math.floor((night - 15) / 2)), focus = [1, 2, 3, 0][(night - 16) % 4], stop;
      var buy = function (k) { if (total >= 14 || price[k] > B) return false; n[k]++; total++; B -= price[k]; return true; };
      if (night % 5 === 0) buy(4);
      stop = B - Math.floor(B / 2); while (B - price[focus] >= stop && buy(focus)) { /* half goes to the focus type */ }
      while (total < 14 && B > 0 && buy(rng.pick([0, 1, 2, 3].filter(function (k) { return price[k] <= B; })))) { /* the rest is an even pick */ }
    }
    for (help = Math.min(help || 0, 3); help > 0 && total > 1; help--) { k = 0; for (i = 1; i < 4; i++) if (n[i] && n[i] >= n[k]) k = i; if (!n[k]) break; n[k]--; total--; }
    SF.dareMore(night, dare, total).forEach(function (k) { n[SF.RAIDER_IDS.indexOf(k)]++; total++; });
    for (k = 0; k < 4; k++) for (i = 0; i < n[k]; i++) out.push(SF.RAIDER_IDS[k]);
    rng.shuffle(out); i = out.indexOf('tiptoe'); if (i > 0) { out[i] = out[0]; out[0] = 'tiptoe'; }
    if (n[4]) out.splice(Math.ceil(out.length / 2), 0, 'boss');
    return out;
  }
  function create(o) {
    o = o || {}; var night = o.night || 1, day = o.mode === 'day', f = o.fort || SF.grid.create();
    var S = { mode: day ? 'day' : 'night', t: 0, len: o.len || (o.quiet ? 8 : SF.nightLen(night)), over: false, rng: new SF.RNG(o.seed === undefined ? 1 : o.seed), fort: day ? f : SF.grid.clone(f), night: night, quiet: !!o.quiet, dare: day ? 0 : o.dare || 0, later: [],
      raiders: [], heroes: [], toys: {}, pushed: [], cakes: { stand: SF.CAKES, lost: 0, loose: [] }, left: 0, events: [], result: null,
      queue: [], uid: 0, doors: {}, pairs: [], stars: 0, homeN: 0, tripN: 0, slept: 0, cosy: [], kinds: [], near: new Uint8Array(W * D), rest: 0, ver: -1, calm: 0, fixT: 0, total: 0 };
    if (!day && !o.quiet) {
      var list = o.list || (SF.progress && SF.progress.nightList ? SF.progress.nightList(night, o.help || 0, S.rng, S.dare) : nightList(night, o.help || 0, S.rng, S.dare)), n = list.length, gates = SF.nightGates(night), A = SF.PACE, two = night >= A.pairs ? 2 : 1, last = Math.ceil(n / two) - 1, span = Math.max(0, S.len * A.span - A.first);
      S.queue = list.map(function (kind, i) { var g = Math.floor(i / two); return { kind: kind, gate: i % gates, t: A.first + (last ? g * span / last : 0) + (i % two) * A.gap, second: i % two === 1 }; });
      if (night >= A.cheeky && n > 2) S.queue[list[1] === 'boss' ? 2 : 1].cheeky = true;                /* early, so that there is time for the chase */
    }
    S.total = S.left = S.queue.length; sync(S);
    addHero(S, 'capy'); if (o.start) enter(S, S.heroes[0], o.start); if (o.players === 2) addHero(S, 'sparkle');
    return S;
  }
  function sync(S) {                              /* the fort changed (push, restore, or the child's hands by day) */
    var f = S.fort, k, st, b; if (S.ver === f.version) return; S.ver = f.version; S.cosy.length = 0;
    var bath = SF.P.bath.n, bed = SF.P.bed.n; for (k = 0; k < f.id.length; k++) if (f.id[k] === bath || f.id[k] === bed) S.cosy.push(k);
    S.kinds.length = 0; S.near.fill(0);                                                                  /* toy kinds in the fort; lawn close to anything that is not decoration */
    for (k = 0; k < f.id.length; k++) {
      st = PC[f.id[k]]; if (!st || st.decor) continue; if (st.toy && st.id !== 'bed' && S.kinds.indexOf(st.id) < 0) S.kinds.push(st.id);
      if (k < W * D) { var x = k % W, z = (k - x) / W, n = SF.PACE.near, a, c; for (c = Math.max(0, z - n); c <= Math.min(D - 1, z + n); c++) for (a = Math.max(0, x - n); a <= Math.min(W - 1, x + n); a++) S.near[a + W * c] = 1; }
    }
    for (k in S.toys) if (f.id[k] !== S.toys[k].n) delete S.toys[k];
    for (k in S.doors) if (f.id[k] !== SF.P.door.n) delete S.doors[k];
    S.cakes.loose.forEach(function (c) { c.y = cakeY(f, Math.floor(c.x), Math.max(0, Math.floor(c.y + 0.6)), Math.floor(c.z)); });
  }
  function shutDoors(S) {
    for (var k in S.doors) {
      if (S.t < S.doors[k]) continue; var i = +k, c, n, b, inIt = false;
      for (n = 0; n < S.raiders.length && !inIt; n++) { b = S.raiders[n]; c = b.cell; inIt = I(c[0], c[1], c[2]) === i && !b.out; }
      if (inIt) { S.doors[k] = S.t + 0.3; continue; }
      delete S.doors[k]; emit(S, 'door', { i: i, open: false });
    }
  }
  function finishNight(S) {
    var k, r; for (k = 0; k < S.raiders.length; k++) { r = S.raiders[k]; if (r.going === 'gone') continue; if (r.act === 'sleep') { S.slept++; emit(S, 'gone', at(r, { how: 'slept' })); } else if (r.leaving && r.stole) gone(S, r, 'stole'); else gone(S, r, 'puff'); }
    S.over = true; S.left = 0; S.queue.length = 0;
    S.result = { kept: SF.CAKES - S.cakes.lost, lost: S.cakes.lost, home: S.homeN, slept: S.slept, stars: S.stars, pairs: S.pairs.slice(), night: S.night, raiders: S.total, trip: S.tripN };
    emit(S, 'nightOver', { result: S.result });
  }
  function step(S, inputs) {
    S.t += DT; S.events.length = 0; if (S.later.length) { S.events = S.later; S.later = []; } sync(S); var k, r, q, out = 0, awake = 0, busy = 0, R = S.raiders;
    for (k = R.length - 1; k >= 0; k--) if (R[k].going === 'gone') R.splice(k, 1);
    for (k = 0; k < S.heroes.length; k++) stepHero(S, S.heroes[k], inputs ? inputs[k] : null);
    for (k = 0; k < R.length; k++) if (R[k].going !== 'gone') { stepRaider(S, R[k]); if (R[k].going !== 'gone') { out++; if (R[k].act !== 'sleep') { awake++; if (R[k].going !== 'home' && !R[k].leaving) busy++; } } }
    shutDoors(S);
    if (S.mode === 'day' || S.over) return S;
    S.rest = busy ? 0 : S.rest + DT;
    if (S.queue.length && awake < SF.MAX_OUT && (S.t >= S.queue[0].t || (S.uid && S.rest >= SF.PACE.rest))) {   /* on time, or early when nobody is left to play with */
      q = S.queue.shift(); S.left = S.queue.length; r = makeRaider(S, q.kind, q.gate); r.cheeky = !!q.cheeky; awake++; S.rest = 0;
      if (S.queue.length && S.queue[0].second) S.queue[0].t = Math.min(S.queue[0].t, S.t + SF.PACE.gap);
    }
    S.calm = S.quiet || S.queue.length || awake ? 0 : S.calm + DT;
    if (S.t >= S.len || S.calm > 1.2) finishNight(S);
    return S;
  }
  /* what happens between two steps is told in the next one (step() starts with an empty S.events) */
  function between(S, fn) { var now = S.events, q; S.events = S.later; q = fn(); S.events = now; return q; }
  function windup(S, kind, gate) {
    return between(S, function () {
      S.raiders.forEach(function (r) { if (r.windup) gone(S, r, 'home'); }); S.raiders = S.raiders.filter(function (r) { return r.going !== 'gone'; });
      return makeRaider(S, SF.RAIDERS[kind] ? kind : 'tiptoe', SF.GATES[gate] ? gate : 0, true);
    });
  }

  /* ---------------- dotted previews for the build tools ---------------- */
  function preview(f, id, x, y, z, rot) {
    var c = [x, y, z], d = (rot || 0) & 3, F, T, out = [], t, prof, base = c; if (!SF.inside(x, y, z)) return null;
    function sample(T, from) { for (t = from; t < T.len; t += 0.045) { along(T, t); out.push([P[0], P[1] + 0.4, P[2]]); } along(T, T.len); out.push([P[0], P[1] + 0.4, P[2]]); }
    if (id === 'tramp' || id === 'glove') {
      if (id === 'glove') { base = [x + DIRS[d][0], y, z + DIRS[d][1]]; if (!open(f, base[0], base[1], base[2])) return null; }
      prof = TOY[id].profile; F = fly(f, base, d, prof); sample(path(f, base[0] + 0.5, base[1], base[2] + 0.5, base, d, F, TOY[id].time / prof.length, 0, id === 'glove' ? 0.14 : 0), 0); return out;
    }
    if (id === 'soap') {
      d = -1; for (var g = 0; g < 4 && d < 0; g++) { var R = SF.nav && SF.nav.ribbon ? SF.nav.ribbon(f, g) : null; if (R) for (t = 0; t < R.length; t++) if (same(R[t], c)) { var q = R[t - 1] || SF.GATES[g].cell, n = R[t + 1]; d = t ? dirOf(x - q[0], z - q[2], -1) : n ? dirOf(n[0] - x, n[2] - z, -1) : SF.GATES[g].dir; if (q[0] === x && q[2] === z && t) d = -1; break; } }
      if (d < 0) return null; out.push([x + 0.5, y + 0.4, z + 0.5]);
      for (t = 0; t < TOY.soap.max; t++) {
        n = [c[0] + DIRS[d][0], c[1], c[2] + DIRS[d][1]]; if (!open(f, n[0], n[1], n[2])) break;
        if (!held(f, n)) { sample(path(f, c[0] + 0.5, mid(f, c), c[2] + 0.5, c, d, fly(f, c, d, [0]), 1 / TOY.soap.speed, 0, 0), 0.045); break; }
        out.push([(c[0] + n[0] + 1) / 2, (mid(f, c) + mid(f, n)) / 2 + 0.4, (c[2] + n[2] + 1) / 2], [n[0] + 0.5, mid(f, n) + 0.4, n[2] + 0.5]); c = n; if ((PC[f.id[I(n[0], n[1], n[2])]] || {}).toy) break;
      }
      return out.length > 1 ? out : null;
    }
    if (id === 'pipe') {
      var i = I(x, y, z), j = pid(f, x, y, z) === 'pipe' ? partner(f, i) : -1, k;
      if (j < 0) for (k = 0; k < f.id.length && j < 0; k++) if (k !== i && f.id[k] === SF.P.pipe.n && partner(f, k) < 0) j = k;
      if (j < 0) return null; var o = SF.XYZ(j), e = f.rot[j] & 3; if (!open(f, o[0] + DIRS[e][0], o[1], o[2] + DIRS[e][1])) return null;
      out.push([x + DIRS[d][0] + 0.5, y + 0.4, z + DIRS[d][1] + 0.5], [x + 0.5, y + 0.4, z + 0.5]);
      sample(path(f, o[0] + 0.5, o[1], o[2] + 0.5, o, e, fly(f, o, e, TOY.pipe.profile), TOY.pipe.flyTime / 2, 0, 0), 0); return out;
    }
    return null;
  }
  function run(S, seconds, fn) { for (var n = Math.round(seconds / DT); n > 0 && !S.over; n--) step(S, fn ? fn(S) : null); return S; }

  SF.sim = { create: create, step: step, run: run, windup: windup, addHero: addHero, preview: preview, fly: fly, surf: surf, nightList: nightList };
})();
