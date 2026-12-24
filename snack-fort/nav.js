/* =====================================================================
 * SNACK FORT - nav.js : SF.nav, the way in, the way out and the ribbon
 * =====================================================================
 * Cheapest route over cells (Dijkstra, 4 directions, 3D). Numbers come from
 * SF.NAV and SF.RAIDERS[kind].nav, read on every call, so tuning them live
 * works. DOM-free, deterministic. Reads only f.id .rot .stand .rope .roomOf
 * .pipes .version; never changes a fort.
 *
 *   route(f, from, kind, goal, opts)  -> {cost, time, steps:[STEP]} | null
 *   next(f, from, kind, goal, opts)   -> first STEP | null (null also when
 *                                        he is already there: use atGoal)
 *   atGoal(f, cell, goal) -> bool     (extra)
 *   atStand(f, x, y, z)   -> bool: beside the stand on its level, or on top
 *   ribbon(f, gate)       -> [[x,y,z]...] cached until f.version changes, do
 *                            not edit it. A drop adds the cell over the edge
 *                            first, so a drawn line goes over it, not through
 *   comfy(f, x, y, z, wants) -> {i, steps: number of walking steps} | null
 *   walk(f, from, to)     -> [cells] AFTER the start, last = target; [] when
 *                            already there; null when he cannot walk there
 *
 * RULES   s = standing on something. Every cost and time is per STEP.
 *   walk    to a neighbour cell that has a floor (also from a wall top edge)
 *   door    the same into a door cell; time includes the knock
 *   ramp    s, ramp in front with rot = the way he goes: he ends in the cell
 *           ABOVE the ramp (that is "standing on the ramp", feet y+1, and
 *           mid-ramp is halfway up). Down again: from that cell against rot
 *           to the cell in front of the ramp's foot
 *   drop    s, off an edge, 1-2 levels; float 3 or more. `to` = where he lands
 *           (also straight down when he hangs or starts in the air)
 *   jump    springs only: s, a solid in front, free above both cells. Everybody
 *           hops onto a trapdoor (it looks like a step): with the drop behind it
 *           that is no longer than walking on, so the way goes over it
 *   push    a solid in front: STEP.push = that piece, `to` = its cell, time =
 *           the pushing alone (piece hp); never the piece right under the stand,
 *           because the stand would drop into that cell. Overhead while holding on to a wall
 *           or rope: move 'clamber' WITH push set, time = push + clamber
 *   clamber one level up or down along a face or a rope, or over the top edge
 *           of a wall down onto its face
 *   dig     digger: s at y 0, under 1..max solids in a row, up in the first
 *           cell behind them, only if that is bare lawn (no rug, toy, door)
 *   Doors are thin air to a falling body, but raiders can hold on to a door
 *   frame: it counts as a face to clamber on, and a door cell with nothing
 *   under it can be entered and stood in (otherwise a stack of doors, or a
 *   door on a floating fort's rope side, would make the cakes unreachable).
 *   Nobody plans around toys, nothing pushes the stand. He may start inside a
 *   solid cell (wind-up squeezing through). Equal routes: fewest turns.
 *   STEP.dir is always 0..3 (vertical moves: the way he faces the wall).
 *   Extra opts.dir = the way he is heading now: keeps him from switching
 *   between equal routes when the sim asks again halfway.
 *   Goal and wants functions must not call SF.nav themselves.
 *   hazard(f, x, y, z)    -> would a toy get Capy in this cell?
 * HERO walk: floor, doors, ramps, hop up 1 or 2, any drop. Cells where a toy
 *   would get him (hazard: on it, on a trapdoor, in front of a glove or a
 *   linked pipe) cost 4 more unless that cell is the target: he goes round, or
 *   hops over his own toy when round is much longer (sim.js does the hop). A
 *   target in the air = the floor under it.
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var W = SF.W, D = SF.D, H = SF.H, N = SF.N, L = W * D, NAV = SF.NAV, P = SF.P;
  var ST = [1, W, -1, -W], MOVES = ['walk', 'door', 'ramp', 'jump', 'drop', 'float', 'push', 'clamber', 'dig'];
  var WALK = 0, DOOR = 1, RAMP = 2, JUMP = 3, DROP = 4, FLOAT = 5, PUSH = 6, CLAMBER = 7, DIG = 8;
  /* what a piece number means here: 0 empty, 1 flat, 2 door, 3 solid, 4 solid that cannot be pushed */
  var KIND = new Uint8Array(256), HP = new Float64Array(256), FLATTOY = new Uint8Array(256), COMFY = new Uint8Array(256);
  SF.PIECES.forEach(function (p, n) {
    if (!p) return;
    KIND[n] = p.solid ? (p.hp > 0 ? 3 : 4) : p.door ? 2 : 1; HP[n] = p.hp; FLATTOY[n] = p.toy && !p.solid ? 1 : 0; COMFY[n] = p.comfy ? 1 : 0;
  });
  var nRamp = P.ramp.n, nGlove = P.glove.n, nPipe = P.pipe.n, nTrap = P.trapdoor.n, nStand = P.stand.n;
  var EXITS = SF.GATES.map(function (g) { return SF.I(g.cell[0], g.cell[1], g.cell[2]); });

  /* ---------- search state, reused by every call ---------- */
  var dist = new Float64Array(N), par = new Int16Array(N), mv = new Uint8Array(N), dr = new Uint8Array(N), pu = new Int16Array(N), tm = new Float64Array(N), turns = new Uint16Array(N);
  var heap = new Int16Array(N + 1), pos = new Int16Array(N), hn = 0;       /* binary heap of cells by dist, pos = place in it or -1 */
  var seen = new Uint16Array(N), stamp = 0, queue = new Int16Array(N), far = new Uint8Array(N);
  var id, rot, rope, fort;
  /* the mover's numbers, set by raider() or hero() */
  var cWalk, tWalk, cDoor, tDoor, cDrop, tDrop, cFloat, cFloatPer, tFloatPer, canPush, cPush, tPush, canClamber, cClamber, tClamber, canJump, cJump, tJump,
    digMax, cDig, cDigPer, tDig, tDigPer, isHero, target;
  /* the cell being expanded */
  var curI, curC, curDir, curTurns;

  function pick(o, base, key, or) { return o && o[key] != null ? o[key] : base && base[key] != null ? base[key] : or; }
  function raider(kind, opts) {
    var r = SF.RAIDERS[kind] || SF.RAIDERS.tiptoe, n = r.nav || {}, one = 1 / (r.speed * (opts && opts.speedMul || 1));
    cWalk = pick(n.walk, NAV.walk, 'cost', 1); tWalk = pick(n.walk, NAV.walk, 'time', one);
    cDoor = pick(n.door, NAV.door, 'cost', 3); tDoor = one + pick(n.door, NAV.door, 'extra', 1);
    cDrop = pick(n.drop, NAV.drop, 'cost', 1); tDrop = one + pick(n.drop, NAV.drop, 'extra', 0.3);
    cFloat = pick(n.float, NAV.float, 'cost', 1); cFloatPer = pick(n.float, NAV.float, 'perLevel', 0.5); tFloatPer = pick(n.float, NAV.float, 'timePer', 1 / 3);
    canPush = !(opts && opts.noPush); cPush = pick(n.push, NAV.push, 'cost', 24); tPush = pick(n.push, NAV.push, 'time', -1);
    canClamber = true; cClamber = pick(n.clamber, NAV.clamber, 'cost', 26); tClamber = pick(n.clamber, NAV.clamber, 'time', 2);
    canJump = !!n.jump; if (canJump) { cJump = n.jump.cost; tJump = n.jump.time; }
    digMax = n.dig ? n.dig.max : 0; if (digMax) { cDig = n.dig.cost; cDigPer = n.dig.costPer; tDig = n.dig.time; tDigPer = n.dig.timePer; }
    isHero = false; target = -1;
  }
  function hero(to) {
    cWalk = cDoor = cDrop = cFloat = 1; tWalk = tDoor = tDrop = tJump = 1; cFloatPer = 0.1; tFloatPer = 0; canPush = canClamber = false; canJump = true; cJump = 1.2; digMax = 0;
    isHero = true; target = to;
  }
  /* would a toy get the hero in cell j? */
  function hazard(j) {
    if (FLATTOY[id[j]] || (j >= L && id[j - L] === nTrap)) return true;
    var x = j % W, z = ((j / W) | 0) % D;
    for (var d = 0; d < 4; d++) {
      if (d === 0 ? x === 0 : d === 1 ? z === 0 : d === 2 ? x === W - 1 : z === D - 1) continue;
      var k = j - ST[d], n = id[k];
      if ((n === nGlove || n === nPipe) && rot[k] === d && (n === nGlove || linked(k))) return true;
    }
    return false;
  }
  function linked(k) { var p = fort.pipes || []; for (var a = 0; a < p.length; a++) if (p[a][0] === k || p[a][1] === k) return true; return false; }

  /* ---------- heap ---------- */
  function up(a) {
    var i = heap[a], k = dist[i];
    while (a > 0) { var b = (a - 1) >> 1, j = heap[b]; if (dist[j] <= k) break; heap[a] = j; pos[j] = a; a = b; }
    heap[a] = i; pos[i] = a;
  }
  function pop() {
    var top = heap[0], i = heap[--hn], k = dist[i], a = 0; pos[top] = -1;
    if (hn > 0) {
      for (;;) {
        var c = 2 * a + 1; if (c >= hn) break;
        if (c + 1 < hn && dist[heap[c + 1]] < dist[heap[c]]) c++;
        if (k <= dist[heap[c]]) break;
        heap[a] = heap[c]; pos[heap[a]] = a; a = c;
      }
      heap[a] = i; pos[i] = a;
    }
    return top;
  }
  var clear = false;
  function relax(j, cost, time, move, dir, push) {
    var n = curC + cost, was = dist[j];
    if (n > was) return;
    var t = curTurns + (curDir === 255 || dir === curDir ? 0 : 1);
    if (n === was && t >= turns[j]) return;
    if (isHero && !clear && j !== target && hazard(j)) { clear = true; relax(j, cost + 4, time, move, dir, push); clear = false; return; }
    dist[j] = n; turns[j] = t; par[j] = curI; mv[j] = move; dr[j] = dir; pu[j] = push; tm[j] = time;
    if (n < was) { if (pos[j] < 0) { pos[j] = hn; heap[hn++] = j; } up(pos[j]); }
  }

  /* every step out of cell i */
  function expand(i) {
    var y = (i / L) | 0, r = i - y * L, z = (r / W) | 0, x = r - z * W, floor = y === 0 || KIND[id[i - L]] >= 3, s = floor || KIND[id[i]] === 2, top = y === H - 1;
    var freeUp = !top && KIND[id[i + L]] < 3, face = -1, d, j, k, n, q;
    for (d = 0; d < 4; d++) {
      if (d === 0 ? x === W - 1 : d === 1 ? z === D - 1 : d === 2 ? x === 0 : z === 0) continue;
      j = i + ST[d]; k = KIND[id[j]];
      if (k >= 3) {
        if (face < 0 || d === curDir || KIND[id[i + ST[face]]] === 2) face = d;
        if (s && !top && KIND[id[j + L]] < 3) {
          if (id[j] === nRamp && rot[j] === d) relax(j + L, cWalk, tWalk, RAMP, d, -1);
          if (canJump && freeUp && k === 3) relax(j + L, cJump, tJump, JUMP, d, -1);
          if (id[j] === nTrap && !isHero && freeUp) relax(j + L, cWalk, 0.6, JUMP, d, -1);
        } else if (isHero && s && k === 3 && freeUp && y < H - 2 && KIND[id[j + L]] === 3 && KIND[id[j + 2 * L]] < 3 && KIND[id[i + 2 * L]] < 3) relax(j + 2 * L, 2.5, 1, JUMP, d, -1);
        if (k === 4) continue;
        if (canPush && (top || id[j + L] !== nStand)) relax(j, cPush, tPush >= 0 ? tPush : HP[id[j]], PUSH, d, j);
        if (digMax && s && y === 0) {
          var a = d === 0 ? W - 1 - x : d === 1 ? D - 1 - z : d === 2 ? x : z;      /* cells left before the edge */
          for (n = 1; n <= digMax && n < a; n++) {                                 /* n solids so far; look at the cell behind them */
            q = i + ST[d] * (n + 1); k = KIND[id[q]];
            if (k === 3) continue;
            if (id[q] === 0) relax(q, cDig + n * cDigPer, tDig + n * tDigPer, DIG, d, -1);
            break;
          }
        }
        continue;
      }
      if (k === 2 && (canClamber || y === 0 || KIND[id[j - L]] >= 3)) { if (face < 0) face = d; relax(j, cDoor, tDoor, DOOR, d, -1); continue; }
      if (y === 0 || KIND[id[j - L]] >= 3) { relax(j, cWalk, tWalk, WALK, d, -1); continue; }
      if (!s) continue;
      q = j - L; n = 1; while (q >= L && KIND[id[q - L]] < 3) { q -= L; n++; }
      if (n > 2) relax(q, cFloat + n * cFloatPer, tWalk + n * tFloatPer, FLOAT, d, -1);
      else if (n === 1 && id[i - L] === nRamp && rot[i - L] === ((d + 2) & 3)) relax(q, cWalk, tWalk, RAMP, d, -1);
      else relax(q, cDrop, tDrop, DROP, d, -1);
      if (canClamber) relax(j - L, cClamber + 1, tClamber + 0.5, CLAMBER, (d + 2) & 3, -1);
    }
    var keep = curDir === 255 ? 0 : curDir;
    if (canClamber && !top && (face >= 0 || rope[i])) {
      d = face >= 0 ? face : 0;
      if (freeUp) relax(i + L, cClamber, tClamber, CLAMBER, d, -1);
      else if (canPush && KIND[id[i + L]] === 3) relax(i + L, cPush + cClamber, (tPush >= 0 ? tPush : HP[id[i + L]]) + tClamber, CLAMBER, d, i + L);
    }
    if (!floor) {
      q = i - L; n = 1; while (q >= L && KIND[id[q - L]] < 3) { q -= L; n++; }
      relax(q, cFloat + n * cFloatPer, n * tFloatPer, n > 2 ? FLOAT : DROP, keep, -1);
      if (canClamber) for (d = 0; d < 4; d++) {
        if (d === 0 ? x === W - 1 : d === 1 ? z === D - 1 : d === 2 ? x === 0 : z === 0) continue;
        if (KIND[id[i - L + ST[d]]] >= 2) { relax(i - L, cClamber, tClamber, CLAMBER, d, -1); break; }
      }
    }
  }

  /* goal: 0 stand, 1 exit, 2 cell gi, 3 function gf */
  var gm, gi, gf;
  function setGoal(f, goal) {
    if (goal === 'stand') { gm = 0; gi = f.stand; return gi >= 0; }
    if (goal === 'exit') { gm = 1; return true; }
    if (typeof goal === 'function') { gm = 3; gf = goal; return true; }
    gm = 2; if (!goal || !SF.inside(goal[0], goal[1], goal[2])) return false; gi = SF.I(goal[0], goal[1], goal[2]); return true;
  }
  function beside(i, s) {
    if (i === s + L) return true;
    if (i === s + W || i === s - W) return ((i / L) | 0) === ((s / L) | 0);
    return (i === s + 1 || i === s - 1) && ((i / W) | 0) === ((s / W) | 0);
  }
  function reached(i) {
    if (gm === 2) return i === gi;
    if (gm === 0) return beside(i, gi);
    if (gm === 1) return i === EXITS[0] || i === EXITS[1] || i === EXITS[2] || i === EXITS[3];
    var y = (i / L) | 0, r = i - y * L, z = (r / W) | 0; return !!gf(r - z * W, y, z);
  }
  /* returns the goal cell reached, or -1 */
  function search(f, start, maxCost, dir) {
    fort = f; id = f.id; rot = f.rot; rope = f.rope;
    dist.fill(Infinity); pos.fill(-1); hn = 0;
    dist[start] = 0; par[start] = -1; turns[start] = 0; dr[start] = dir; heap[0] = start; pos[start] = 0; hn = 1;
    while (hn > 0) {
      var i = pop(); curC = dist[i];
      if (curC > maxCost) return -1;
      if (reached(i)) return i;
      curI = i; curDir = dr[i]; curTurns = turns[i];
      expand(i);
    }
    return -1;
  }
  function cellOf(p) {
    var x = Math.floor(p[0]), y = Math.floor(p[1]), z = Math.floor(p[2]);
    return SF.I(SF.clamp(x, 0, W - 1), SF.clamp(y, 0, H - 1), SF.clamp(z, 0, D - 1));
  }
  function step(i) { return { to: SF.XYZ(i), move: MOVES[mv[i]], time: tm[i], push: pu[i] < 0 ? null : pu[i], dir: dr[i] }; }

  function plan(f, from, kind, goal, opts) {
    if (!setGoal(f, goal)) return -1;
    raider(kind, opts);
    return search(f, cellOf(from), opts && opts.maxCost != null ? opts.maxCost : Infinity, opts && opts.dir >= 0 ? opts.dir : 255);
  }
  function route(f, from, kind, goal, opts) {
    var e = plan(f, from, kind, goal, opts); if (e < 0) return null;
    var n = 0, i, time = 0; for (i = e; par[i] >= 0; i = par[i]) n++;
    var steps = new Array(n); for (i = e; par[i] >= 0; i = par[i]) { steps[--n] = step(i); time += tm[i]; }
    return { cost: dist[e], time: time, steps: steps };
  }
  function next(f, from, kind, goal, opts) {
    var i = plan(f, from, kind, goal, opts); if (i < 0 || par[i] < 0) return null;
    while (par[par[i]] >= 0) i = par[i];
    return step(i);
  }
  function atStand(f, x, y, z) { return f.stand >= 0 && SF.inside(x, y, z) && beside(SF.I(x, y, z), f.stand); }
  function atGoal(f, c, goal) { return setGoal(f, goal) && SF.inside(c[0], c[1], c[2]) && reached(SF.I(c[0], c[1], c[2])); }

  var ribbons = new WeakMap();
  function ribbon(f, gate) {
    var c = ribbons.get(f); if (!c || c.v !== f.version) ribbons.set(f, c = { v: f.version, r: [] });
    if (c.r[gate]) return c.r[gate];
    var p = SF.GATES[gate].cell.slice(), out = [p], R = route(f, p, 'tiptoe', 'stand', { dir: SF.GATES[gate].dir });
    if (R) R.steps.forEach(function (s) {
      if (s.to[1] < p[1] && s.move !== 'ramp' && (s.to[0] !== p[0] || s.to[2] !== p[2])) out.push([s.to[0], p[1], s.to[2]]);
      out.push(p = s.to);
    });
    return (c.r[gate] = out);
  }

  /* breadth first over plain walking: floor, doors, ramps */
  function comfy(f, x, y, z, wants) {
    if (!SF.inside(x, y, z)) return null;
    var a = 0, b = 1, reach = Math.max(NAV.PULL, NAV.PULL_ROOM), start = SF.I(x, y, z);
    id = f.id; rot = f.rot; if (++stamp > 65535) { seen.fill(0); stamp = 1; }
    queue[0] = start; far[start] = 0; seen[start] = stamp;
    while (a < b) {
      var i = queue[a++], n = far[i];
      if (COMFY[id[i]] && (n <= NAV.PULL || (n <= NAV.PULL_ROOM && f.roomOf[i] >= 0)) && wants(i)) return { i: i, steps: n };
      if (n >= reach) continue;
      var cy = (i / L) | 0, r = i - cy * L, cz = (r / W) | 0, cx = r - cz * W, s = cy === 0 || KIND[id[i - L]] >= 3;
      if (!s) continue;
      for (var d = 0; d < 4; d++) {
        if (d === 0 ? cx === W - 1 : d === 1 ? cz === D - 1 : d === 2 ? cx === 0 : cz === 0) continue;
        var j = i + ST[d], k = KIND[id[j]];
        if (k >= 3) { if (id[j] !== nRamp || rot[j] !== d || cy === H - 1 || KIND[id[j + L]] >= 3) continue; j += L; }
        else if (cy > 0 && KIND[id[j - L]] < 3) {
          if (id[i - L] !== nRamp || rot[i - L] !== ((d + 2) & 3) || (cy > 1 && KIND[id[j - 2 * L]] < 3)) continue; j -= L;
        }
        if (seen[j] === stamp) continue;
        seen[j] = stamp; far[j] = n + 1; queue[b++] = j;
      }
    }
    return null;
  }

  function danger(f, x, y, z) { if (!SF.inside(x, y, z)) return false; fort = f; id = f.id; rot = f.rot; return hazard(SF.I(x, y, z)); }

  function walk(f, from, to) {
    if (!to || !SF.inside(to[0], to[1], to[2])) return null;
    var t = SF.I(to[0], to[1], to[2]); if (KIND[f.id[t]] >= 3) return null;
    while (t >= L && KIND[f.id[t - L]] < 3) t -= L;
    hero(t); gm = 2; gi = t;
    var e = search(f, cellOf(from), Infinity, 255); if (e < 0) return null;
    var out = []; for (; par[e] >= 0; e = par[e]) out.push(SF.XYZ(e));
    return out.reverse();
  }

  SF.nav = { route: route, next: next, atGoal: atGoal, atStand: atStand, ribbon: ribbon, comfy: comfy, walk: walk, hazard: danger };
})();
