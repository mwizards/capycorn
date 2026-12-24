/* =====================================================================
 * SNACK FORT - grid.js : THE FORT and SF.grid (shape and names: core.js)
 * =====================================================================
 * DOM-free, deterministic. Every edit goes through one journal, so a RES
 * holds each changed cell once (a before, b after) and the derived data is
 * worked out once per edit, however many cells it touched (about 0.05 ms).
 *
 * PIECE IDS  arguments take 'block' or its number. Numbers in RES.changes
 *   and saved pieces; names in RES.returned. col of an uncoloured piece = 0.
 * VERSION  unique in the whole page, not only per fort: equal versions mean
 *   equal content, also between a fort and its clone.
 * WHY  yard height taken support ring, plus: full (SF.CAP pieces), stand
 *   (it can only be moved), hard (cannot be pushed), empty, same (paint
 *   that changes nothing), id.
 * SUPPORT  solids and doors need a face on ground, a solid or a door (not
 *   on a flat piece). Flat pieces and the stand need a solid or ground
 *   right below. A door does not carry flat pieces or bodies.
 * DROPS  a flat piece without support falls to the first supported cell; if
 *   that is taken, a toy is 'returned' and free decor just goes. The stand
 *   lands on top of whatever is there.
 * PIPES  a pipe's col is its PAIR number (0..7), chosen here: the same col =
 *   the two ends of one pair. f.pipes is derived from it, so undo, saves and
 *   dawn need nothing special, and a pair can be drawn in one colour. Taking
 *   away one end leaves a lone end, which the next pipe (or another lone
 *   end) joins. A pushed pipe keeps its number and pairs up when restored.
 * ROOMS  as in core.js, and at least half of the cells must have a floor (a
 *   door on a door would otherwise make a room in mid-air). roofed: a solid
 *   anywhere straight above each cell. newRooms: rooms that are not just an
 *   old room with another shape (a room cut in two gives one new room).
 * BALLOONS  at = top centre of a real piece of the top level, the one nearest
 *   the middle. rope = cells from the lowest piece's level down. Sorted.
 * count = pieces without the stand.  pipes = [[i,j]] with i < j.
 *
 * EXTRA  edit(f, fn(t)) -> RES  many changes, one refresh. t.can(n,x,y,z)
 *          t.place(..) t.take(x,y,z) t.set(i,n,rot,col) t.stand(x,y,z)
 *          t.move(x,y,z, x2,y2,z2, rot) (keeps colour and pipe pair), each
 *          -> '' or a why; return false from fn = put everything back
 *   doorAxis(f,x,y,z) -> 0: the wall runs along x, bodies pass along z;
 *                        1: the wall runs along z, bodies pass along x
 *   roofLevel(f, room) -> level where a roof on that room's walls goes
 *   storeys(f) -> levels worth looking into, highest first: floors with something
 *                 solid above them. Nooks under 4 cells do not count, unless a toy or
 *                 the stand is in there or there is nothing else
 *   same(f, g) -> bool, everything but version (also derived data)
 *   empty RES: SF.grid.res(ok, why)
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var W = SF.W, D = SF.D, N = SF.N, L = W * D, MAXY = SF.MAXY, TOP = L * (MAXY + 1);
  var PIECES = SF.PIECES, P = SF.P, STAND = P.stand.n, DOOR = P.door.n, PIPE = P.pipe.n, LANTERN = P.lantern.n;
  var ROOM_MAX = 48, version = 0;
  /* by piece number: solid; holds the building together (solid or door); thin and lying on something */
  var SOLID = new Uint8Array(256), WALL = new Uint8Array(256), FLAT = new Uint8Array(256);
  PIECES.forEach(function (p, n) { if (p) { SOLID[n] = p.solid ? 1 : 0; WALL[n] = p.solid || p.door ? 1 : 0; FLAT[n] = p.flat ? 1 : 0; } });
  var RING = new Uint8Array(L);
  for (var r = 0; r < L; r++) { var rx = r % W, rz = (r / W) | 0; RING[r] = rx === 0 || rz === 0 || rx === W - 1 || rz === D - 1 ? 1 : 0; }
  var STEP = [1, W, -1, -W];
  function byNumber(a, b) { return a - b; }
  function num(id) { return typeof id === 'string' ? (P.hasOwnProperty(id) ? P[id].n : 0) : PIECES[id] ? id : 0; }
  function whole(x, y, z) { return (x | 0) === x && (y | 0) === y && (z | 0) === z; }

  /* ---------------- making forts ---------------- */
  function blank() {
    return { id: new Uint8Array(N), rot: new Uint8Array(N), col: new Uint8Array(N), stand: -1, yard: 0, pipes: [], version: ++version, count: 0,
      roomOf: new Int16Array(N).fill(-1), rooms: [], rope: new Uint8Array(N), balloons: [], lamps: [] };
  }
  function create() { var f = blank(); f.id[SF.I(SF.STAND0[0], SF.STAND0[1], SF.STAND0[2])] = STAND; refresh(f); return f; }
  /* derived lists are always replaced, never edited, so copies may share them */
  function copy(a, b) {
    b.id.set(a.id); b.rot.set(a.rot); b.col.set(a.col); b.roomOf.set(a.roomOf); b.rope.set(a.rope);
    b.stand = a.stand; b.yard = a.yard; b.pipes = a.pipes; b.version = a.version; b.count = a.count; b.rooms = a.rooms; b.balloons = a.balloons; b.lamps = a.lamps;
    return b;
  }
  function clone(f) { return copy(f, blank()); }

  /* ---------------- questions ---------------- */
  function def(f, x, y, z) { return SF.inside(x, y, z) ? PIECES[f.id[x + W * (z + D * y)]] || null : null; }
  function solid(f, x, y, z) { return y < 0 ? 1 : SF.inside(x, y, z) ? SOLID[f.id[x + W * (z + D * y)]] : 0; }
  function open(f, x, y, z) { return SF.inside(x, y, z) && !SOLID[f.id[x + W * (z + D * y)]]; }
  function support(f, x, y, z) { return solid(f, x, y - 1, z); }
  function drop(f, x, y, z) { y = Math.min(y, SF.H); while (y > 0 && !solid(f, x, y - 1, z)) y--; return y < 0 ? 0 : y; }
  function wallAt(f, x, y, z) { return SF.inside(x, y, z) ? WALL[f.id[x + W * (z + D * y)]] : 0; }
  function doorAxis(f, x, y, z) { return wallAt(f, x + 1, y, z) + wallAt(f, x - 1, y, z) >= wallAt(f, x, y, z + 1) + wallAt(f, x, y, z - 1) ? 0 : 1; }
  /* '' or why. own: the stand may "land" on its own cell */
  function why(f, n, x, y, z) {
    if (!n) return 'id';
    if (!whole(x, y, z) || y < 0 || y > MAXY) return 'height';
    if (x <= 0 || z <= 0 || x >= W - 1 || z >= D - 1) return 'ring';
    if (!SF.inYard(f.yard, x, z)) return 'yard';
    var i = x + W * (z + D * y), id = f.id;
    if (id[i] && !(n === STAND && id[i] === STAND)) return 'taken';
    if (FLAT[n] || n === STAND) { if (y > 0 && (!SOLID[id[i - L]] || (n === STAND && id[i - L] === STAND))) return 'support'; }
    else if (y > 0 && !WALL[id[i - L]] && !WALL[id[i + 1]] && !WALL[id[i - 1]] && !WALL[id[i + W]] && !WALL[id[i - W]] && !WALL[id[i + L]]) return 'support';
    if (n !== STAND && f.count >= SF.CAP) return 'full';
    return '';
  }
  function canPlace(f, id, x, y, z) { var w = why(f, num(id), x, y, z); return { ok: !w, why: w || null }; }

  /* ---------------- the journal: one edit at a time ---------------- */
  var jf = null, jn = 0, jstamp = 0, jmark = new Int32Array(N), jcell = new Int16Array(N), jid = new Uint8Array(N), jrot = new Uint8Array(N), jcol = new Uint8Array(N), jres = null;
  function put(f, i, n, rot, col) {
    if (jmark[i] !== jstamp) { jmark[i] = jstamp; jcell[jn] = i; jid[jn] = f.id[i]; jrot[jn] = f.rot[i]; jcol[jn] = f.col[i]; jn++; }
    if (f.id[i] && f.id[i] !== STAND) f.count--;
    if (n && n !== STAND) f.count++;
    if (n === STAND) f.stand = i; else if (f.stand === i) f.stand = -1;
    f.id[i] = n; f.rot[i] = n ? rot & 3 : 0; f.col[i] = n && (PIECES[n].colorable || n === PIPE) ? col | 0 : 0;
  }
  function res(ok, w) { return { ok: ok, why: w || null, changes: [], returned: [], dropped: [], newRooms: [] }; }
  function rollback(f) { while (jn > 0) { jn--; var i = jcell[jn]; f.id[i] = jid[jn]; f.rot[i] = jrot[jn]; f.col[i] = jcol[jn]; } tally(f); }
  function tally(f) { f.count = 0; f.stand = -1; for (var i = 0; i < TOP; i++) if (f.id[i] === STAND) f.stand = i; else if (f.id[i]) f.count++; }
  function begin(f) { if (jf) throw new Error('SF.grid: edit inside an edit'); jf = f; jn = 0; jstamp++; return jres = res(true); }
  function commit(f, w) {
    var out = jres; jf = null; jres = null;
    if (w) { rollback(f); return res(false, w); }
    for (var k = 0; k < jn; k++) {
      var i = jcell[k];
      if (f.id[i] !== jid[k] || f.rot[i] !== jrot[k] || f.col[i] !== jcol[k]) out.changes.push({ i: i, a: [jid[k], jrot[k], jcol[k]], b: [f.id[i], f.rot[i], f.col[i]] });
    }
    if (out.changes.length) out.newRooms = refresh(f);
    return out;
  }

  /* everything thin above level y in this column, and the stand, falls if nothing holds it */
  function settle(f, x, y, z) {
    var c = x + W * z, id = f.id;
    for (var i = c + L * Math.max(y, 1); i < TOP; i += L) {
      var n = id[i], j = i;
      if (!n) continue;
      if (n === STAND) { while (j >= L && !id[j - L]) j -= L; if (j === i) continue; }
      else if (FLAT[n]) { if (SOLID[id[i - L]]) continue; while (j >= L && !SOLID[id[j - L]]) j -= L; }
      else continue;
      var rot = f.rot[i], col = f.col[i];
      put(f, i, 0, 0, 0);
      if (id[j]) { if (PIECES[n].toy) jres.returned.push(PIECES[n].id); }
      else { put(f, j, n, rot, col); jres.dropped.push({ from: i, to: j, id: PIECES[n].id }); }
    }
  }
  /* a pair number for a new pipe: the first lone end's, else the first free one */
  var ends = new Uint8Array(256);
  function countEnds(f) { ends.fill(0); for (var i = 0; i < TOP; i++) if (f.id[i] === PIPE) ends[f.col[i]]++; }
  function pairFor(f) { countEnds(f); var c = 0; for (; c < 255; c++) if (ends[c] === 1) return c; for (c = 0; ends[c]; c++); return c; }
  /* two lone ends become a pair */
  function joinLone(f) {
    countEnds(f); var first = -1;
    for (var i = 0; i < TOP; i++) if (f.id[i] === PIPE && ends[f.col[i]] === 1) { if (first < 0) first = i; else { put(f, i, PIPE, f.rot[i], f.col[first]); first = -1; } }
  }

  /* the changes themselves, inside an edit. '' or why */
  function doPlace(f, n, x, y, z, rot, col) {
    if (n === STAND) return doStand(f, x, y, z);
    var w = why(f, n, x, y, z); if (w) return w;
    put(f, x + W * (z + D * y), n, rot, n === PIPE ? pairFor(f) : SF.COLORS[col] ? col : 0); return '';
  }
  function doTake(f, x, y, z, pushing) {
    var p = whole(x, y, z) ? def(f, x, y, z) : null; if (!p) return 'empty';
    if (p.n === STAND) return 'stand';
    put(f, x + W * (z + D * y), 0, 0, 0); settle(f, x, y + 1, z);
    if (p.n === PIPE && !pushing) joinLone(f);
    return '';
  }
  function doStand(f, x, y, z) {
    var w = why(f, STAND, x, y, z), s = f.stand; if (w) return w;
    if (s === x + W * (z + D * y)) return '';
    if (s >= 0) { var c = s % L; put(f, s, 0, 0, 0); settle(f, c % W, ((s / L) | 0) + 1, (c / W) | 0); }
    w = why(f, STAND, x, y, z); if (!w) put(f, x + W * (z + D * y), STAND, 0, 0); return w;
  }

  function doMove(f, x, y, z, x2, y2, z2, rot) {
    var i = x + W * (z + D * y), n = f.id[i], col = f.col[i], w; if (n === STAND) return doStand(f, x2, y2, z2);
    put(f, i, 0, 0, 0); settle(f, x, y + 1, z);
    w = why(f, n, x2, y2, z2); if (!w) put(f, x2 + W * (z2 + D * y2), n, rot, col); return w;
  }

  /* ---------------- edits ---------------- */
  function place(f, id, x, y, z, rot, col) { var n = num(id); begin(f); return commit(f, doPlace(f, n, x, y, z, rot, col)); }
  function remove(f, x, y, z) { begin(f); return commit(f, doTake(f, x, y, z)); }
  function push(f, x, y, z) {
    var p = whole(x, y, z) ? def(f, x, y, z) : null;
    if (!p || !p.solid || !(p.hp > 0)) return res(false, p ? p.n === STAND ? 'stand' : 'hard' : 'empty');
    begin(f); return commit(f, doTake(f, x, y, z, true));
  }
  function restore(f, s) {
    var n = s ? num(s.id) : 0; if (!n || n === STAND) return res(false, 'id');
    if (!(s.i >= 0 && s.i < TOP) || (s.i | 0) !== s.i) return res(false, 'height');
    if (f.id[s.i]) return res(false, 'taken');
    if (FLAT[n] && s.i >= L && !SOLID[f.id[s.i - L]]) return res(false, 'support');
    begin(f); put(f, s.i, n, s.rot, s.col); return commit(f, '');
  }
  function paint(f, x, y, z, col) {
    var p = whole(x, y, z) ? def(f, x, y, z) : null;
    if (!p) return res(false, 'empty'); if (!p.colorable || !SF.COLORS[col]) return res(false, 'id');
    var i = x + W * (z + D * y); if (f.col[i] === col) return res(false, 'same');
    begin(f); put(f, i, p.n, f.rot[i], col); return commit(f, '');
  }
  function moveStand(f, x, y, z) { begin(f); return commit(f, doStand(f, x, y, z)); }
  function edit(f, fn) {
    begin(f);
    var t = { f: f, can: function (n, x, y, z) { return why(f, num(n), x, y, z); }, place: function (n, x, y, z, rot, col) { return doPlace(f, num(n), x, y, z, rot, col); },
      take: function (x, y, z) { return doTake(f, x, y, z); }, set: function (i, n, rot, col) { put(f, i, num(n), rot, col); return ''; }, stand: function (x, y, z) { return doStand(f, x, y, z); },
      move: function (x, y, z, x2, y2, z2, rot) { return doMove(f, x, y, z, x2, y2, z2, rot); } };
    var keep; try { keep = fn(t); } catch (e) { commit(f, 'error'); throw e; }
    return commit(f, keep === false ? 'back' : '');
  }
  function applyChanges(f, changes, back) {
    begin(f);
    for (var k = 0; k < changes.length; k++) { var c = changes[k], v = back ? c.a : c.b; put(f, c.i, v[0], v[1], v[2]); }
    /* the stand may have been written before its old cell was cleared */
    if (f.stand < 0 || f.id[f.stand] !== STAND) tally(f);
    return commit(f, '');
  }

  /* ---------------- derived data ---------------- */
  var walls = new Int16Array(N), doors = new Int16Array(N), stack = new Int16Array(N), mark = new Uint8Array(N), was = new Int16Array(N);
  /* flood of touching walls from the cells already in stack[0..n), marking them m; returns how many */
  function flood(id, n, m) {
    for (var a = 0; a < n; a++) {
      var i = stack[a], r = i % L;   /* walls never stand on the ring, so i +-1 and +-W stay on the level, except in odd saves */
      if (i >= L && WALL[id[i - L]] && !mark[i - L]) { mark[i - L] = m; stack[n++] = i - L; }
      if (i + L < N && WALL[id[i + L]] && !mark[i + L]) { mark[i + L] = m; stack[n++] = i + L; }
      if (RING[r]) continue;
      for (var d = 0; d < 4; d++) { var j = i + STEP[d]; if (WALL[id[j]] && !mark[j]) { mark[j] = m; stack[n++] = j; } }
    }
    return n;
  }
  function refresh(f) {
    var id = f.id, i, k, n = 0, nd = 0, lamps = [], pipes = [], pipeAt = [];
    f.count = 0; f.stand = -1;
    for (i = 0; i < TOP; i++) {
      var p = id[i]; if (!p) continue;
      if (p === STAND) f.stand = i; else f.count++;
      if (WALL[p]) { walls[n++] = i; if (p === DOOR) doors[nd++] = i; else if (p === PIPE) pipeAt.push(i); }
      else if (p === LANTERN) lamps.push(i);
    }
    f.lamps = lamps;
    for (i = 0; i < pipeAt.length; i++) if (pipeAt[i] >= 0) for (k = i + 1; k < pipeAt.length; k++)
      if (pipeAt[k] >= 0 && f.col[pipeAt[k]] === f.col[pipeAt[i]]) { pipes.push([pipeAt[i], pipeAt[k]]); pipeAt[k] = -1; break; }
    f.pipes = pipes;
    balloons(f, n);
    var fresh = rooms(f, nd);
    f.version = ++version;
    return fresh;
  }

  function balloons(f, n) {
    var id = f.id, k, i, m = 0, list = [], s = f.stand;
    mark.fill(0); f.rope.fill(0);
    for (k = 0; k < n && walls[k] < L; k++) { mark[walls[k]] = 1; stack[m++] = walls[k]; }
    flood(id, m, 1);
    /* a stand that landed on a rug or a bath stands on the ground through it */
    if (s >= L && !mark[s] && FLAT[id[s - L]] && (s < 2 * L || mark[s - 2 * L])) { mark[s] = 1; stack[0] = s; flood(id, 1, 1); }
    for (k = 0; k < n; k++) {
      if (mark[walls[k]]) continue;
      i = walls[k]; mark[i] = 1; stack[0] = i; m = flood(id, 1, 1);
      var cells = Array.prototype.slice.call(stack, 0, m).sort(byNumber), low = cells[0], y0 = (low / L) | 0, yt = (cells[m - 1] / L) | 0, a, c, sx = 0, sz = 0, nt = 0;
      for (a = 1; a < m && ((cells[a] / L) | 0) === y0; a++) if (cells[a] % W < low % W) low = cells[a];
      for (a = 0; a < m; a++) if (((cells[a] / L) | 0) === yt) { c = cells[a] % L; sx += c % W; sz += (c / W) | 0; nt++; }
      sx /= nt; sz /= nt; var best = 1e9, bx = 0, bz = 0;
      for (a = m - nt; a < m; a++) { c = cells[a] % L; var dx = c % W - sx, dz = ((c / W) | 0) - sz, q = dx * dx + dz * dz; if (q < best - 1e-9) { best = q; bx = c % W; bz = (c / W) | 0; } }
      var rope = [];
      if (low % W > 0) for (a = low - 1; a >= 0 && !SOLID[id[a]]; a -= L) { f.rope[a] = 1; rope.push(a); }
      list.push({ cells: cells, at: [bx + 0.5, yt + 1, bz + 0.5], rope: rope });
    }
    f.balloons = list;
  }

  function rooms(f, nd) {
    var id = f.id, list = [], old = f.rooms, k, d, a, i, j;
    was.set(f.roomOf); f.roomOf.fill(-1); if (nd) mark.fill(0);
    for (k = 0; k < nd; k++) {
      if (RING[doors[k] % L]) continue;
      for (d = 0; d < 4; d++) {
        i = doors[k] + STEP[d]; if (WALL[id[i]] || mark[i]) continue;
        var n = 1, ok = true, floor = 0; stack[0] = i; mark[i] = 1;
        for (a = 0; a < n && ok; a++) {
          j = stack[a]; if (RING[j % L]) { ok = false; break; }
          if (j < L || SOLID[id[j - L]]) floor++;
          for (var e = 0; e < 4; e++) {
            var q = j + STEP[e]; if (WALL[id[q]]) continue;
            if (mark[q] === 2) { ok = false; break; }
            if (!mark[q]) { if (n >= ROOM_MAX) { ok = false; break; } mark[q] = 1; stack[n++] = q; }
          }
        }
        /* 2 = known to be outside, or too big: a later flood that meets it can stop */
        if (!ok) { for (a = 0; a < n; a++) mark[stack[a]] = 2; continue; }
        if (floor * 2 < n) continue;
        list.push(room(f, Array.prototype.slice.call(stack, 0, n).sort(byNumber)));
      }
    }
    list.sort(function (p, q) { return p.cells[0] - q.cells[0]; });
    for (k = 0; k < list.length; k++) for (a = 0; a < list[k].cells.length; a++) f.roomOf[list[k].cells[a]] = k;
    f.rooms = list;
    /* each old room lives on in the new one that shares most cells with it; the rest are new */
    var fresh = [], heir = {}, share = {};
    for (k = 0; k < old.length; k++) {
      var top = -1, most = 0; share = {};
      for (a = 0; a < old[k].cells.length; a++) { j = f.roomOf[old[k].cells[a]]; if (j >= 0) { share[j] = (share[j] || 0) + 1; if (share[j] > most) { most = share[j]; top = j; } } }
      if (top >= 0) heir[top] = 1;
    }
    for (k = 0; k < list.length; k++) if (!heir[k]) fresh.push(list[k]);
    return fresh;
  }
  function room(f, cells) {
    var id = f.id, ds = [], roofed = true;
    for (var a = 0; a < cells.length; a++) {
      var i = cells[a], u = i + L;
      for (var d = 0; d < 4; d++) { var j = i + STEP[d]; if (id[j] === DOOR && ds.indexOf(j) < 0) ds.push(j); }
      while (u < TOP && !SOLID[id[u]]) u += L;
      if (u >= TOP) roofed = false;
    }
    return { y: (cells[0] / L) | 0, cells: cells, doors: ds.sort(byNumber), roofed: roofed };
  }
  /* a wall keeps going up while the middle is open and at least half of the pieces around the room are there */
  function roofLevel(f, rm) {
    var id = f.id, y = rm.y + 1, cells = rm.cells;
    for (; y <= MAXY; y++) {
      var up = (y - rm.y) * L, shut = 0, all = 0, have = 0;
      for (var a = 0; a < cells.length; a++) {
        if (SOLID[id[cells[a] + up]]) shut++;
        for (var d = 0; d < 4; d++) { var j = cells[a] + STEP[d]; if (f.roomOf[j] === f.roomOf[cells[0]]) continue; all++; if (WALL[id[j + up]]) have++; }
      }
      if (shut * 2 >= cells.length || have * 2 < all) break;
    }
    return y;
  }

  /* ---------------- saves ----------------
   * cells = base64 of: 1 (format), then runs over i = 0..N-1. First byte: number | (length - 1) << 5 for
   * lengths 1..7, or number | 7 << 5 and then length - 8 as 7-bit groups, low first. Pieces add rot | col << 2. */
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', UNB = {};
  for (var u = 0; u < 64; u++) UNB[B64.charCodeAt(u)] = u;
  function toText(b) {
    var s = '';
    for (var i = 0; i < b.length; i += 3) {
      var v = b[i] << 16 | (b[i + 1] || 0) << 8 | (b[i + 2] || 0);
      s += B64[v >> 18] + B64[v >> 12 & 63] + (i + 1 < b.length ? B64[v >> 6 & 63] : '=') + (i + 2 < b.length ? B64[v & 63] : '=');
    }
    return s;
  }
  function toBytes(s) {
    if (typeof s !== 'string' || !s.length || s.length % 4 || s.length > 65536) return null;
    var pad = s[s.length - 1] === '=' ? s[s.length - 2] === '=' ? 2 : 1 : 0, out = [];
    for (var i = 0; i < s.length; i += 4) {
      var v = 0;
      for (var k = 0; k < 4; k++) { var c = UNB[s.charCodeAt(i + k)]; if (c === undefined) { if (i + 4 < s.length || k < 4 - pad) return null; c = 0; } v = v << 6 | c; }
      out.push(v >> 16, v >> 8 & 255, v & 255);
    }
    out.length -= pad; return out;
  }
  function encode(f) {
    var b = [1], i = 0;
    while (i < N) {
      var n = f.id[i], v = f.rot[i] | f.col[i] << 2, j = i + 1;
      while (j < N && f.id[j] === n && (!n || (f.rot[j] | f.col[j] << 2) === v)) j++;
      var len = j - i; i = j;
      if (len < 8) b.push(n | (len - 1) << 5); else { b.push(n | 7 << 5); len -= 8; do { b.push(len & 127 | (len > 127 ? 128 : 0)); len >>= 7; } while (len); }
      if (n) b.push(v);
    }
    return { yard: f.yard, cells: toText(b), pipes: f.pipes.map(function (p) { return p.slice(); }) };
  }
  function decode(o) {
    try {
      var b = o && toBytes(o.cells); if (!b || b[0] !== 1) return null;
      var yard = o.yard == null ? 0 : o.yard; if (yard !== 0 && yard !== 1 && yard !== 2) return null;
      var f = blank(), i = 0, k = 1, stands = 0, count = 0; f.yard = yard;
      while (k < b.length) {
        var n = b[k] & 31, len = (b[k] >> 5) + 1, v = 0, sh = 0, g; k++;
        if (len === 8) { len = 0; do { if (k >= b.length || sh > 14) return null; g = b[k++]; len |= (g & 127) << sh; sh += 7; } while (g & 128); len += 8; }
        if (n) {
          var p = PIECES[n]; if (!p || k >= b.length) return null; v = b[k++];
          if (v >> 2 && !(p.colorable && SF.COLORS[v >> 2]) && n !== PIPE) return null;
          if (n === STAND) stands += len; else count += len;
        }
        if (i + len > N || (n && i + len > TOP)) return null;
        for (var e = i + len; i < e; i++) if (n) { if (RING[i % L]) return null; f.id[i] = n; f.rot[i] = v & 3; f.col[i] = v >> 2; }
      }
      if (i !== N || stands !== 1 || count > SF.CAP) return null;
      /* a save from another version may hold something thin in the air: let it fall. More toys than their limit is not our business */
      begin(f); tally(f); for (var c = 0; c < L; c++) settle(f, c % W, 1, (c / W) | 0); commit(f, '');
      refresh(f); return f;
    } catch (err) { jf = null; return null; }
  }

  var HARD = new Uint8Array(256); PIECES.forEach(function (p, n) { if (p) HARD[n] = WALL[n] && n !== STAND && p.id !== 'fence' && p.id !== 'ramp' ? 1 : 0; });
  function storeys(f) {
    var id = f.id, n = new Array(MAXY + 1).fill(0), all = [], big, c, y, i;
    for (c = 0; c < L; c++) { var over = false; for (y = MAXY; y >= 0; y--) { i = c + L * y; if (HARD[id[i]]) over = true; else if (over && (!y || HARD[id[i - L]])) n[y] += id[i] === STAND || (PIECES[id[i]] && PIECES[id[i]].toy) ? 100 : 1; } }
    for (y = MAXY; y >= 0; y--) if (n[y]) all.push(y);
    big = all.filter(function (y) { return n[y] >= 4; }); return big.length ? big : all;
  }

  function sameList(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function same(a, b) {
    for (var i = 0; i < N; i++) if (a.id[i] !== b.id[i] || a.rot[i] !== b.rot[i] || a.col[i] !== b.col[i] || a.roomOf[i] !== b.roomOf[i] || a.rope[i] !== b.rope[i]) return false;
    return a.stand === b.stand && a.yard === b.yard && a.count === b.count && sameList(a.pipes, b.pipes) && sameList(a.rooms, b.rooms) && sameList(a.balloons, b.balloons) && sameList(a.lamps, b.lamps);
  }

  SF.grid = { create: create, clone: clone, copy: copy, def: def, solid: solid, open: open, support: support, drop: drop, canPlace: canPlace, place: place, remove: remove,
    push: push, restore: restore, paint: paint, moveStand: moveStand, applyChanges: applyChanges, refresh: refresh, encode: encode, decode: decode,
    edit: edit, doorAxis: doorAxis, roofLevel: roofLevel, storeys: storeys, same: same, res: res };
})();
