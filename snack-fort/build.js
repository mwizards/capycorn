/* =====================================================================
 * SNACK FORT - build.js : SF.build, the day's hands (contract: core.js)
 * =====================================================================
 * DOM-free. B = SF.build.create(fort, stock) edits fort and stock (the same
 * objects, live). Stock always follows the pieces: toys placed + toys in the
 * tray never changes, whatever happens (drops, swaps, undo, cancel).
 *
 * RAY  hover, begin and drag take an optional LAST argument ray {o,d} (from
 *   SF.mesh.ray): B.hover(hit, ray)  B.begin(hit, erase, ray)
 *   B.drag(hit, ray). PLEASE PASS IT: with it a drag follows the finger on
 *   the plane where it began, also over water and behind new blocks (hit may
 *   then be null). Without it everything works from the hit cells alone.
 * RES  every call returns one, also when nothing changed (changes []). It has
 *   what grid.js gives plus placed:[{i,id}], removed:[{i,id}] (id = name;
 *   pieces that only dropped are not in them), special, and held (the stand
 *   is in the hand). FORWARD THE CHANGES OF ALL OF THEM: begin, every drag,
 *   end, cancel, undo. ok:false = shake the head; only begin says so.
 * EXTRA  B.clear() -> RES takes everything away in one stroke (one undo).  B.cancel() -> RES puts the running stroke back (a second finger came
 *   down). B.held, B.stroke (bool: finger down), B.steps (undos left).
 *   GHOST also has special ('roof' 'rug' 'turn' 'stand' 'broom' 'paint' or
 *   null) and room = the SF.grid room it fills | null. No ghost in a stroke.
 *   why, besides grid.js: 'stock' (none left), 'air' (nothing there).
 *
 * WHAT A TAP DOES (tool 'place')
 *   the stand           picks it up (held); the next tap puts it down there,
 *                       a tap on the stand itself just lets go
 *   the same toy, ramp or flag   turns it (special 'turn'; a flag's rot is
 *                       its symbol)
 *   roof on a room      from inside, outside or on a wall top, if it still
 *                       has gaps: lid over the room and its walls ('roof')
 *   rug in a room       covers the free floor ('rug'). Another colour
 *                       repaints the old roof or rug
 *   door or window on the broad side of a wall   goes INTO the wall, instead
 *                       of the block there; on a wall's end it goes next to it
 *   on flowers, rug, flag, lantern   takes their place. A toy tapped on
 *                       another flat toy swaps with it (that one returns)
 *   a flat piece on the side of a wall   lands on the floor below
 * WHAT A DRAG DOES
 *   ramps       dragged along, they climb: a stair, with blocks under it
 *   building pieces and decor   a line on that level, or up and along that
 *                       wall face; one axis until the finger strays 0.75
 *                       cell, then free. No gaps; what is in the way stays
 *   a toy or the stand  goes along with the finger, one per stroke, new or
 *                       old, so a wobbly tap never spends two
 *   broom               stays in the layer where it began, never digs deeper
 *   paint               single pieces; without a drag end() paints the whole
 *                       room's walls (not its doors), or the whole roof / rug
 * COLOUR  until a pot was tapped (B.own) every piece has the colour of its
 *   picture: a blue door, a green roof (B.OWN). After that all of them take B.col.
 * TURNING  toys that care point away from the stand (glove and pipe: at a
 *   free cell, a pipe on a wall sticks out of it); a ramp leads up to the wall
 *   it was put against, or carries on a stair. B.turn() overrules until
 *   another piece is selected.
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var W = SF.W, D = SF.D, L = W * D, MAXY = SF.MAXY, G = SF.grid, P = SF.P, PIECES = SF.PIECES, DIRS = SF.DIRS;
  var UNDO = 50, STRAY = 0.75, SNAP = 0.4, STICKY = 0.15;
  var EIGHT = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];
  var NORMAL = [0, 2, -1, -1, 1, 3];                 /* hit face -> DIRS index, -1 for up and down */
  var AX = [0, 0, 1, 1, 2, 2], UV = [[2, 1], [0, 2], [0, 1]];   /* face -> its axis; the two axes along each plane */
  function dup(h) { return h ? { x: h.x, y: h.y, z: h.z, f: h.f, px: h.px, py: h.py, pz: h.pz, t: h.t } : null; }
  var OWN = { door: 5, roof: 4, ramp: 1, flag: 2, rug: 7, flowers: 2 };
  function wall(p) { return !!p && !!(p.solid || p.door); }

  SF.build = { create: function (fort, stock) {
    var B = { fort: fort, stock: stock || {}, sel: 'block', tool: 'place', col: 0, own: true, OWN: OWN, rot: 0, ghost: null, held: false, stroke: false, steps: 0 };
    var turned = false, S = null, history = [], lastHit = null, lastRay = null, key = '', snapped = false;

    function colOf(p) { return B.own ? OWN[p.id] || 0 : B.col; }

    /* ---------------- keeping the books ---------------- */
    function book(changes) {
      for (var k = 0; k < changes.length; k++) {
        var a = PIECES[changes[k].a[0]], b = PIECES[changes[k].b[0]]; if (a === b) continue;
        if (a && a.toy) B.stock[a.id] = (B.stock[a.id] | 0) + 1;
        if (b && b.toy) B.stock[b.id] = (B.stock[b.id] | 0) - 1;
      }
    }
    function out(r, special) {
      var moved = {}, k, c; r.placed = []; r.removed = []; r.special = special || null; r.held = B.held;
      for (k = 0; k < r.dropped.length; k++) moved[r.dropped[k].from] = moved[r.dropped[k].to] = 1;
      for (k = 0; k < r.changes.length; k++) {
        c = r.changes[k]; if (c.a[0] === c.b[0]) continue;
        if (c.a[0] > 1 && !moved[c.i]) r.removed.push({ i: c.i, id: PIECES[c.a[0]].id });
        if (c.b[0] > 1 && !moved[c.i]) r.placed.push({ i: c.i, id: PIECES[c.b[0]].id });
      }
      return r;
    }
    function none(ok, why) { return out(G.res(ok, why)); }
    /* one edit inside the stroke */
    function act(fn, special) {
      var r = G.edit(fort, fn); book(r.changes);
      for (var k = 0; k < r.changes.length; k++) {
        var c = r.changes[k], o = S.net.get(c.i); if (!o) S.net.set(c.i, { i: c.i, a: c.a, b: c.b });
        else if (o.a[0] === c.b[0] && o.a[1] === c.b[1] && o.a[2] === c.b[2]) S.net.delete(c.i); else o.b = c.b;
      }
      return out(r, special);
    }
    function finish() {
      if (!S) return;
      if (S.net.size) { history.push(Array.from(S.net.values())); if (history.length > UNDO) history.shift(); }
      S = null; B.stroke = false; B.steps = history.length;
    }
    function back(changes) { var r = G.applyChanges(fort, changes, true); book(r.changes); return out(r); }

    /* ---------------- looking ---------------- */
    function piece(h) { return h && h.y >= 0 ? G.def(fort, h.x, h.y, h.z) : null; }
    function left(p) { return !p.toy || (B.stock[p.id] | 0) > 0; }
    /* may p go in this cell, counting what it may replace? '' or why. free: a tap, which may swap more than a drag */
    function fits(p, x, y, z, free) {
      var q = G.def(fort, x, y, z);
      if (q && q.flat && !(p === P.stand && !q.decor)) {
        if (q === p) return q.colorable && fort.col[SF.I(x, y, z)] !== colOf(p) ? '' : 'taken';
        if (q.decor && (!p.decor || free)) return '';
        if (free && p.toy && p.flat) return '';
      }
      return G.canPlace(fort, p.id, x, y, z).why || '';
    }
    /* the cell a tap means: [x,y,z,why] */
    function target(p, h, ray, free) {
      var q = piece(h), w;
      if (q && q.flat && q !== P.stand && !(w = fits(p, h.x, h.y, h.z, free))) return [h.x, h.y, h.z, ''];
      var x = h.px, y = h.py, z = h.pz; w = fits(p, x, y, z, free); if (!w) return [x, y, z, ''];
      if ((p.flat || p === P.stand) && y > 0 && w !== 'ring') { var d = G.drop(fort, x, y, z); if (d < y && !fits(p, x, d, z, free)) return [x, d, z, '']; }
      if (ray && h.t > 0) {                          /* just beside a cell where it could go */
        var X = ray.o[0] + ray.d[0] * h.t, Y = ray.o[1] + ray.d[1] * h.t, Z = ray.o[2] + ray.d[2] * h.t, best = SNAP, at = null;
        for (var k = 0; k < 10; k++) {
          var a = x + (k < 8 ? EIGHT[k][0] : 0), b = y + (k < 8 ? 0 : k === 8 ? -1 : 1), c = z + (k < 8 ? EIGHT[k][1] : 0);
          var dx = Math.max(a - X, 0, X - a - 1), dy = Math.max(b - Y, 0, Y - b - 1), dz = Math.max(c - Z, 0, Z - c - 1), dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dist < best && !fits(p, a, b, c, false)) { best = dist; at = [a, b, c, '']; }
        }
        if (at) { snapped = true; return at; }
      }
      return [x, y, z, w];
    }
    function away(x, z) {
      var s = SF.XYZ(fort.stand < 0 ? SF.I(12, 0, 12) : fort.stand), dx = x - s[0], dz = z - s[2];
      return !dx && !dz ? B.rot : Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3;
    }
    function aim(p, x, y, z, h) {
      var d, k, face = h && piece(h) && wall(piece(h)) && h.px === x && h.py === y && h.pz === z ? NORMAL[h.f] : -1;
      if (turned) return B.rot;
      if (p === P.tramp) return away(x, z);
      if (p === P.glove || p === P.pipe) {
        var a = away(x, z), s = SF.XYZ(Math.max(fort.stand, 0)), side = a & 1 ? (x >= s[0] ? 0 : 2) : z >= s[2] ? 1 : 3, list = [a, side, (side + 2) & 3, (a + 2) & 3];
        if (p === P.pipe && face >= 0) list.unshift(face);
        for (k = 0; k < list.length; k++) { d = DIRS[list[k]]; if (SF.inside(x + d[0], y, z + d[1]) && !wall(G.def(fort, x + d[0], y, z + d[1]))) return list[k]; }
        return list[0];
      }
      if (p === P.ramp) {
        var q;
        if (face >= 0 && piece(h) !== P.ramp) return (face + 2) & 3;
        for (d = 0; d < 4; d++) { q = G.def(fort, x - DIRS[d][0], y - 1, z - DIRS[d][1]); if (q === P.ramp && fort.rot[SF.I(x - DIRS[d][0], y - 1, z - DIRS[d][1])] === d) return d; }
        for (d = 0; d < 4; d++) { q = G.def(fort, x + DIRS[d][0], y, z + DIRS[d][1]); if (q === P.ramp && ((fort.rot[SF.I(x + DIRS[d][0], y, z + DIRS[d][1])] ^ d) & 1)) return fort.rot[SF.I(x + DIRS[d][0], y, z + DIRS[d][1])]; }
        for (d = 0; d < 4; d++) { q = G.def(fort, x + DIRS[d][0], y, z + DIRS[d][1]); if (q && q.solid && q !== P.ramp && q !== P.stand && !G.solid(fort, x + DIRS[d][0], y + 1, z + DIRS[d][1])) return d; }
        return B.rot;
      }
      return p.toy ? 0 : p === P.flag ? B.rot : 0;
    }
    function turns(p) { return p.toy || p === P.ramp || p === P.flag; }

    /* the room a tap means: the one it is in, or (outside) the one whose wall it hit */
    function roomAt(h, outside) {
      var x = h.px, y = h.py, z = h.pz, k, j, r;
      if (SF.inside(h.x, h.y, h.z) && (r = fort.roomOf[SF.I(h.x, h.y, h.z)]) >= 0) return fort.rooms[r];
      if (SF.inside(x, y, z)) for (; y >= 0 && !G.solid(fort, x, y, z); y--) if ((r = fort.roomOf[SF.I(x, y, z)]) >= 0) return fort.rooms[r];
      if (!outside || !wall(piece(h))) return null;
      for (k = 0; k < 8; k++) {
        x = h.x + EIGHT[k][0]; z = h.z + EIGHT[k][1]; if (!SF.inside(x, h.y, z)) continue;
        for (y = h.y; y >= 0; y--) { j = SF.I(x, y, z); if (fort.roomOf[j] >= 0) { r = fort.rooms[fort.roomOf[j]]; if (G.roofLevel(fort, r) > h.y) return r; break; } if (G.solid(fort, x, y, z)) break; }
      }
      return null;
    }
    /* room cells plus everything that touches them plus holes (the stand, pillars): columns x + W*z */
    function under(rm) {
      var inn = new Uint8Array(L), list = [], q = [], k, a, c;
      rm.cells.forEach(function (i) { c = i % L; for (k = -1; k < 8; k++) { a = k < 0 ? c : c + EIGHT[k][0] + W * EIGHT[k][1]; inn[a] = 1; } });
      q.push(0); inn[0] = 2;                          /* the ring is always outside */
      while (q.length) { c = q.pop(); for (k = 0; k < 4; k++) { var x = c % W + EIGHT[k][0], z = ((c / W) | 0) + EIGHT[k][1]; if (x < 0 || z < 0 || x >= W || z >= D) continue; a = x + W * z; if (!inn[a]) { inn[a] = 2; q.push(a); } } }
      for (c = 0; c < L; c++) if (inn[c] !== 2) list.push(c);
      return list;
    }
    /* cells a roof or a rug would still fill in this room */
    function gaps(p, rm) {
      var y = p === P.roof ? G.roofLevel(fort, rm) : rm.y, list = [];
      if (y > MAXY) return list;
      (p === P.roof ? under(rm) : rm.cells).forEach(function (c) {
        var i = c % L + L * y, x = c % W, z = ((c % L) / W) | 0, q = PIECES[fort.id[i]];
        if (q ? q === p && fort.col[i] !== colOf(p) : SF.inYard(fort.yard, x, z) && (p !== P.rug || G.support(fort, x, y, z))) list.push([x, y, z]);
      });
      return list;
    }
    function fillFor(p, h) { if (p !== P.roof && p !== P.rug) return null; var rm = roomAt(h, p === P.roof), c = rm ? gaps(p, rm) : []; return c.length ? { room: rm, cells: c } : null; }
    /* a door or window going into the wall it was tapped on */
    function intoWall(p, h) {
      var q = piece(h), d = NORMAL[h.f]; if (d < 0 ? !onTop(p, h) : !swaps(p, h.x, h.y, h.z)) return false;
      if (d < 0) return true;
      return wall(q) && (wall(G.def(fort, h.x + DIRS[d][1], h.y, h.z + DIRS[d][0])) || wall(G.def(fort, h.x - DIRS[d][1], h.y, h.z - DIRS[d][0])));
    }
    /* a door tapped on top of a one-high wall on the ground is meant for the wall, not for its top */
    function onTop(p, h) {
      if (p !== P.door || h.f !== 2 || h.y !== 0 || !swaps(p, h.x, h.y, h.z) || G.def(fort, h.x, 1, h.z)) return false;
      for (var a = 0; a < 2; a++) { var n = [1, -1].filter(function (s) { var x = h.x + (a ? 0 : s), z = h.z + (a ? s : 0); return wall(G.def(fort, x, 0, z)) && !G.def(fort, x, 1, z); }); if (n.length === 2) return true; }
      return false;
    }
    function swaps(p, x, y, z) {
      var q = G.def(fort, x, y, z), up = G.def(fort, x, y + 1, z);
      if (p === P.door) return (q === P.block || q === P.window || q === P.fence) && !(up && (up.flat || up === P.stand));
      return p === P.window && (q === P.block || q === P.door);
    }
    /* what a tap with the paint pot covers: [[x,y,z]] */
    function paintArea(h) {
      var p = piece(h), list = [], seen = {}, y, rm;
      if (p && p.fill) {                              /* the whole roof or rug */
        var q = [SF.I(h.x, h.y, h.z)]; seen[q[0]] = 1;
        for (var a = 0; a < q.length; a++) { var c = SF.XYZ(q[a]); list.push(c); for (var d = 0; d < 4; d++) { var x = c[0] + DIRS[d][0], z = c[2] + DIRS[d][1], i = SF.I(x, h.y, z); if (G.def(fort, x, h.y, z) === p && !seen[i]) { seen[i] = 1; q.push(i); } } }
        return { room: null, cells: list };
      }
      if (p && !p.colorable) return null;
      if (p && (!wall(p) || p.door)) return { room: null, cells: [[h.x, h.y, h.z]] };
      rm = roomAt(h, true);
      if (rm) {
        var top = G.roofLevel(fort, rm);
        rm.cells.forEach(function (i) {
          for (var k = 0; k < 8; k++) for (y = rm.y; y < top; y++) {
            var j = i + EIGHT[k][0] + W * EIGHT[k][1] + L * (y - rm.y), q = PIECES[fort.id[j]];
            if (!seen[j]) { seen[j] = 1; if (q && q.solid && q.colorable && q !== P.roof) list.push(SF.XYZ(j)); }
          }
        });
      }
      if (p && !seen[SF.I(h.x, h.y, h.z)]) list.push([h.x, h.y, h.z]);
      return list.length ? { room: rm, cells: list } : null;
    }

    /* ---------------- one piece into one cell, inside an edit ---------------- */
    function lay(t, p, x, y, z, rot, free) {
      var w = left(p) ? fits(p, x, y, z, free) : 'stock'; if (w) return w;
      var i = SF.I(x, y, z); if (fort.id[i] && p !== P.stand) t.set(i, 0, 0, 0);
      if (p === P.stand) { if (fort.id[i] && fort.id[i] !== p.n) t.set(i, 0, 0, 0); return t.stand(x, y, z); }
      return t.place(p.id, x, y, z, rot, colOf(p));
    }
    function one(p, c, rot, special) {
      var w = c[3]; if (w) return none(false, w);
      var r = act(function (t) { w = lay(t, p, c[0], c[1], c[2], rot, true); return !w; }, special);
      return w ? none(false, w) : r;
    }

    /* ---------------- drags: planes, axis lock, paths ---------------- */
    /* a plane of cells: ax = its axis, c = the cells' coordinate on it, q = where the finger slides */
    function level(y, q) { return { ax: 1, c: y, q: q == null ? y : q, f: 2 }; }
    function side(h, c) { var a = AX[h.f]; return { ax: a, c: c, q: (a ? h.z : h.x) + (h.f & 1 ? 0 : 1), f: h.f }; }
    function onPlane(pl, ray) {
      if (!ray || Math.abs(ray.d[pl.ax]) < 0.04) return null;
      var t = (pl.q - ray.o[pl.ax]) / ray.d[pl.ax]; if (!(t > 0) || t > 400) return null;
      var u = UV[pl.ax][0], v = UV[pl.ax][1]; return [ray.o[u] + ray.d[u] * t, ray.o[v] + ray.d[v] * t];
    }
    function mid(pl, x, y, z) { var c = [x, y, z]; return [c[UV[pl.ax][0]] + 0.5, c[UV[pl.ax][1]] + 0.5]; }
    function lim(pl, k, v) { var a = UV[pl.ax][k]; return SF.clamp(Math.floor(v), 0, a === 1 ? MAXY : 23); }
    function cell(pl, u, v) { var c = [0, 0, 0]; c[pl.ax] = pl.c; c[UV[pl.ax][0]] = u; c[UV[pl.ax][1]] = v; return c; }
    /* where the finger is on the building plane, as [u, v] floats, or null */
    function finger(pl, h, ray) {
      var q = piece(h), H = h && [h.x, h.y, h.z], Pc = h && [h.px, h.py, h.pz];
      /* something older stands in front: stop at it, do not build unseen behind it */
      if (pl.ax === 1 && wall(q) && h.y >= pl.c && !S.net.has(SF.I(h.x, h.y, h.z))) return h.py === pl.c ? mid(pl, h.px, 0, h.pz) : mid(pl, h.x, 0, h.z);
      var p = onPlane(pl, ray);
      /* over a block of this very stroke: the lawn behind it, but no further than the next cell (there may be a wall) */
      if (p && pl.ax === 1 && wall(q) && h.y === pl.c) p = [SF.clamp(p[0], h.x - 0.99, h.x + 1.99), SF.clamp(p[1], h.z - 0.99, h.z + 1.99)];
      if (p || ray || !h) return p;
      if (Pc[pl.ax] === pl.c) return mid(pl, Pc[0], Pc[1], Pc[2]);
      return h.y >= 0 && H[pl.ax] === pl.c ? mid(pl, H[0], H[1], H[2]) : null;
    }
    /* cells from S.cu,S.cv to u,v, one step at a time, longest way first; the first cell is not in it */
    function path(pl, u, v) {
      var list = [], a = S.cu, b = S.cv;
      while (a !== u || b !== v) {
        var du = Math.abs(u - a), dv = Math.abs(v - b);
        if (du > dv || (du === dv && S.axis !== 1)) { a += u > a ? 1 : -1; S.axis = 0; } else { b += v > b ? 1 : -1; S.axis = 1; }
        list.push(cell(pl, a, b));
      }
      S.cu = u; S.cv = v; return list;
    }
    function start(pl, x, y, z, ray) { var m = mid(pl, x, y, z); S.plane = pl; S.cu = S.su = Math.floor(m[0]); S.cv = S.sv = Math.floor(m[1]); S.p0 = onPlane(pl, ray); if (!S.p0 || Math.abs(S.p0[0] - m[0]) > 0.75 || Math.abs(S.p0[1] - m[1]) > 0.75) S.p0 = m; S.locked = true; S.axis = -1; }
    /* the new cells the finger has reached, or null */
    function follow(p) {
      var pl = S.plane, u = lim(pl, 0, p[0]), v = lim(pl, 1, p[1]);
      if (S.locked) {
        var du = Math.abs(p[0] - S.p0[0]), dv = Math.abs(p[1] - S.p0[1]);
        if (S.axis < 0) { if (u === S.su && v === S.sv) return null; S.axis = du >= dv ? 0 : 1; }
        if (S.axis === 0 ? dv > STRAY && v !== S.sv : du > STRAY && u !== S.su) S.locked = false; else if (S.axis === 0) v = S.sv; else u = S.su;
      } else if (Math.abs(u - S.cu) + Math.abs(v - S.cv) === 1) {       /* on the line between two cells: wait, or it makes stairs */
        var into = u !== S.cu ? (u > S.cu ? p[0] - u : u + 1 - p[0]) : v > S.cv ? p[1] - v : v + 1 - p[1]; if (into < STICKY) return null;
      }
      if (u === S.cu && v === S.cv) return null;
      S.moved = true; return path(pl, u, v);
    }

    /* ---------------- strokes ---------------- */
    function open(kind) {   /* hits and rays are copied where they are kept: the caller may reuse them */
      S = { kind: kind, net: new Map(), moved: false, plane: null, locked: false, axis: -1 }; B.stroke = true; B.ghost = null; key = ''; }
    B.begin = function (h, erase, ray) {
      finish(); lastHit = null; open('none'); h = dup(h);
      if (B.held) {
        if (erase || !h || piece(h) === P.stand) { B.held = !h && !erase; return h ? none(true) : none(false, 'air'); }
        var spot = target(P.stand, h, ray, true), r = one(P.stand, spot, 0, 'stand'); if (r.ok) B.held = r.held = false; return r;
      }
      if (!h) return none(false, 'air');
      if (erase || B.tool === 'broom') { S.kind = 'erase'; return sweepFrom(h); }
      if (B.tool === 'paint') { S.kind = 'paint'; S.hit = h; S.prev = h; S.area = paintArea(h); return S.area ? piece(h) ? tint([[h.x, h.y, h.z]]) : none(true) : none(false, piece(h) ? 'id' : 'empty'); }
      return placeFrom(P[B.sel], h, ray);
    };
    function placeFrom(p, h, ray) {
      var q = piece(h), c, r, rot;
      if (q === P.stand) { B.held = true; S.kind = 'carry'; S.p = q; S.from = S.at = [h.x, h.y, h.z]; return out(G.res(true), 'stand'); }
      if (q === p && turns(p)) {
        var i = SF.I(h.x, h.y, h.z), old = fort.rot[i];
        if (p.toy) { S.kind = 'carry'; S.p = p; S.from = S.at = [h.x, h.y, h.z]; S.rot = old; }
        return act(function (t) { t.set(i, p.n, old + 1, fort.col[i]); }, 'turn');
      }
      var fill = fillFor(p, h);
      if (fill) return act(function (t) {
        var todo = fill.cells, n = -1;
        while (todo.length && todo.length !== n) { n = todo.length; todo = todo.filter(function (c) { return fort.id[SF.I(c[0], c[1], c[2])] === p.n ? t.set(SF.I(c[0], c[1], c[2]), p.n, 0, colOf(p)) : lay(t, p, c[0], c[1], c[2], 0, false); }); }
      }, p.id);
      if (intoWall(p, h)) { S.kind = 'swap'; S.p = p; start(NORMAL[h.f] < 0 ? level(h.y, h.y + 1) : side(h, AX[h.f] ? h.z : h.x), h.x, h.y, h.z, ray); return swap(p, [[h.x, h.y, h.z]]); }
      c = target(p, h, ray, true); rot = S.rot = B.rot = aim(p, c[0], c[1], c[2], h);
      if (!left(p)) return none(false, 'stock');
      r = one(p, c, rot);
      if (p.toy) { if (r.ok) { S.kind = 'carry'; S.p = p; S.from = null; S.at = c; } return r; }
      S.kind = 'line'; S.p = p; start(level(c[1]), c[0], c[1], c[2], ray);
      /* begun on the side of a wall: the first cell the finger reaches tells whether to climb the wall or go along the ground */
      if (!p.flat && NORMAL[h.f] >= 0 && c[0] === h.px && c[1] === h.py && c[2] === h.pz && wall(q)) { S.face = side(h, AX[h.f] ? h.pz : h.px); S.f = h; }
      return r;
    }
    function swap(p, cells) { return act(function (t) { cells.forEach(function (c) { if (swaps(p, c[0], c[1], c[2])) t.set(SF.I(c[0], c[1], c[2]), p.n, 0, colOf(p)); }); }); }
    function tint(cells) { return act(function (t) { cells.forEach(function (c) { var i = SF.I(c[0], c[1], c[2]), p = PIECES[fort.id[i]]; if (p && p.colorable) t.set(i, p.n, fort.rot[i], B.col); }); }); }
    function sweepFrom(h) {
      var q = piece(h); if (!q) return none(false, 'empty');
      start(h.f === 2 || h.f === 3 || q.flat ? level(h.y, h.y + q.h) : side(h, AX[h.f] ? h.z : h.x), h.x, h.y, h.z, null); S.locked = false;
      return q === P.stand ? none(false, 'stand') : sweep([[h.x, h.y, h.z]]);
    }
    function sweep(cells) { return act(function (t) { cells.forEach(function (c) { t.take(c[0], c[1], c[2]); }); }); }

    B.drag = function (h, ray) {
      if (!S) return none(true);
      var pl = S.plane, p, cells;
      if (S.kind === 'carry') return carry(h, ray);
      if (S.kind === 'erase') {
        if (!pl) { if (!piece(h)) return none(true); var r = sweepFrom(h); r.ok = true; return r; }
        var H = h && [h.x, h.y, h.z];
        p = h && h.y >= 0 && H[pl.ax] === pl.c && (h.f === pl.f || !ray) ? mid(pl, h.x, h.y, h.z) : onPlane(pl, ray);
        cells = p && follow(p); return cells ? sweep(cells) : none(true);
      }
      if (S.kind === 'paint') {
        if (!h || (h.x === S.prev.x && h.y === S.prev.y && h.z === S.prev.z)) return none(true);
        var a = AX[h.f], was = S.prev, k = [h.x, h.y, h.z], o = [was.x, was.y, was.z], first = !S.moved; S.moved = true; S.prev = dup(h); cells = [k];
        if (h.f === was.f && k[a] === o[a] && h.y >= 0 && was.y >= 0) { pl = a === 1 ? level(h.y) : side(h, k[a]); p = mid(pl, o[0], o[1], o[2]); S.cu = Math.floor(p[0]); S.cv = Math.floor(p[1]); p = mid(pl, h.x, h.y, h.z); cells = path(pl, Math.floor(p[0]), Math.floor(p[1])); }
        return h.y < 0 ? none(true) : tint(first && !piece(S.hit) ? [k] : cells);
      }
      if (S.kind === 'line') {
        if (S.face) {
          if (!h || (h.y >= 0 && S.net.has(SF.I(h.x, h.y, h.z)))) return none(true);
          var F = S.face, f = S.f, up = h.y >= 0 && (F.ax ? h.z === f.z : h.x === f.x) || h.py !== S.plane.c;
          if (up) start(F, f.px, f.py, f.pz, null);
          S.face = null; pl = S.plane;
        }
        p = finger(pl, h, ray); cells = p && follow(p); if (!cells) return none(true);
        if (S.p === P.ramp && pl.ax === 1 && S.stair !== false) return stairs(cells);
        return act(function (t) { cells.forEach(function (c) { lay(t, S.p, c[0], c[1], c[2], S.rot, false); }); });
      }
      if (S.kind === 'swap') { p = finger(pl, h, ray); cells = p && follow(p); return cells ? swap(S.p, cells) : none(true); }
      return none(true);
    };
    /* ramps climb the way the finger goes. A ramp that already leans on a wall behind the finger stays a plain row */
    function stairs(cells) {
      var pl = S.plane, y0 = pl.c, flat = function () { S.stair = false; return act(function (t) { cells.forEach(function (c) { lay(t, S.p, c[0], c[1], c[2], S.rot, false); }); }); };
      if (S.stair == null) {
        var o = cell(pl, S.su, S.sv), c0 = cells[0], dx = c0[0] - o[0], dz = c0[2] - o[2], d = dx > 0 ? 0 : dx < 0 ? 2 : dz > 0 ? 1 : 3, b = G.def(fort, o[0] - DIRS[d][0], y0, o[2] - DIRS[d][1]);
        if (S.rot === ((d + 2) & 3) && b && b.solid) return flat();
        S.stair = { o: o, d: d, n: 0 };
      }
      var s = S.stair, v = DIRS[s.d];
      return act(function (t) {
        var i0 = SF.I(s.o[0], y0, s.o[2]); if (fort.id[i0] === P.ramp.n && fort.rot[i0] !== s.d) t.set(i0, P.ramp.n, s.d, fort.col[i0]);
        cells.forEach(function (c) {
          var n = (c[0] - s.o[0]) * v[0] + (c[2] - s.o[2]) * v[1], y = y0 + n; if (n !== s.n + 1 || y > MAXY || s.o[0] + n * v[0] !== c[0] || s.o[2] + n * v[1] !== c[2]) return;
          for (var k = y0; k < y; k++) if (!G.solid(fort, c[0], k, c[2]) && lay(t, P.block, c[0], k, c[2], 0, false)) return;
          if (!lay(t, P.ramp, c[0], y, c[2], s.d, false)) s.n = n;
        });
      });
    }
    /* a toy or the stand in the hand: take the stroke back, then do it again at the new cell, all in one edit */
    function carry(h, ray) {
      if (!h || (h.x === S.at[0] && h.y === S.at[1] && h.z === S.at[2])) return none(true);
      var p = S.p, c = target(p, h, ray, false), w; if (c[3] || (c[0] === S.at[0] && c[1] === S.at[1] && c[2] === S.at[2])) return none(true);
      var net = Array.from(S.net.values()), r = act(function (t) {
        net.forEach(function (n) { t.set(n.i, n.a[0], n.a[1], n.a[2]); });
        var i = SF.I(c[0], c[1], c[2]), q = PIECES[fort.id[i]];
        if (S.from && c[0] === S.from[0] && c[1] === S.from[1] && c[2] === S.from[2]) return true;
        if (q) { if (!q.decor) return false; t.set(i, 0, 0, 0); }
        if (S.from) w = t.move(S.from[0], S.from[1], S.from[2], c[0], c[1], c[2], S.rot);
        else w = t.place(p.id, c[0], c[1], c[2], aim(p, c[0], c[1], c[2], h), colOf(p));
        return !w;
      }, p === P.stand ? 'stand' : null);
      if (!r.ok) return none(true);
      S.at = c; S.moved = true; if (p === P.stand) B.held = r.held = false; return r;
    }
    B.end = function () {
      if (!S) return none(true);
      var r = S.kind === 'paint' && !S.moved && S.area ? tint(S.area.cells) : none(true);
      finish(); return r;
    };
    B.cancel = function () {
      if (!S) return none(true);
      var net = Array.from(S.net.values()); if (S.kind === 'carry' && S.p === P.stand) B.held = false;
      S.net.clear(); finish(); var r = back(net); return r;
    };
    /* the whole island at once: toys to the tray, the stand back to the middle. One undo brings all of it back */
    B.clear = function () {
      finish(); B.held = false; B.ghost = null; key = ''; S = { net: new Map() };
      var r = act(function (t) { for (var i = 0; i < SF.N; i++) if (fort.id[i] && fort.id[i] !== P.stand.n) t.set(i, 0, 0, 0); return !t.stand(SF.STAND0[0], SF.STAND0[1], SF.STAND0[2]); });
      finish(); return r;
    };
    B.undo = function () {
      finish(); B.held = false; B.ghost = null; key = '';
      if (!history.length) return null;
      var r = back(history.pop()); B.steps = history.length; return r;
    };

    /* ---------------- the ghost ---------------- */
    function ghost(id, cells, rot, why, special, room) {
      var p = P[id], g = { id: id, rot: rot, col: p.colorable ? colOf(p) : 0, cells: cells, ok: !why, why: why || null, path: null, room: room || null, special: special || null };
      if (p.toy && cells.length && special !== 'broom' && special !== 'paint' && SF.sim && SF.sim.preview) try { g.path = SF.sim.preview(fort, id, cells[0][0], cells[0][1], cells[0][2], rot) || null; } catch (e) { g.path = null; }
      return g;
    }
    function look(h, ray) {
      var q = piece(h), here = [[h.x, h.y, h.z]], p = P[B.sel], c, i = q ? SF.I(h.x, h.y, h.z) : 0;
      if (B.held) { if (q === P.stand) return ghost('stand', here, 0, '', 'stand'); c = target(P.stand, h, ray, true); return ghost('stand', [c.slice(0, 3)], 0, c[3], 'stand'); }
      if (B.tool === 'broom') return q ? ghost(q.id, here, fort.rot[i], q === P.stand ? 'stand' : '', 'broom') : null;
      if (B.tool === 'paint') { var a = paintArea(h); return a ? ghost(q ? q.id : 'block', a.cells, 0, '', 'paint', a.room) : q ? ghost(q.id, here, fort.rot[i], 'id', 'paint') : null; }
      if (q === P.stand) return ghost('stand', here, 0, '', 'stand');
      if (q === p && turns(p)) return ghost(p.id, here, (fort.rot[i] + 1) & 3, '', 'turn');
      var fill = fillFor(p, h); if (fill) return ghost(p.id, fill.cells, 0, '', p.id, fill.room);
      if (intoWall(p, h)) return ghost(p.id, here, 0, '');
      c = target(p, h, ray, true); var rot = aim(p, c[0], c[1], c[2], h); B.rot = rot;
      return ghost(p.id, [c.slice(0, 3)], rot, left(p) ? c[3] : 'stock');
    }
    B.hover = function (h, ray) {
      if (S) return B.ghost;
      lastHit = dup(h); lastRay = ray ? { o: ray.o.slice(), d: ray.d.slice() } : null; if (!h) { key = ''; return B.ghost = null; }
      /* the snap beside a cell depends on the exact spot, so those and the bad ghosts are worked out again every time */
      var k = h.x + ',' + h.y + ',' + h.z + ',' + h.f + ',' + fort.version + ',' + fort.yard + ',' + B.sel + ',' + B.tool + ',' + B.col + B.own + ',' + turned + ',' + (turned ? B.rot : '') + ',' + B.held + ',' + (B.stock[B.sel] | 0);
      if (k === key && B.ghost && !snapped && (B.ghost.ok || !ray)) return B.ghost;
      key = k; snapped = false; return B.ghost = look(h, ray);
    };
    function again() { key = ''; if (S) return null; return lastHit ? B.hover(lastHit, lastRay) : (B.ghost = null); }

    /* ---------------- tools ---------------- */
    B.select = function (id) { if (!P.hasOwnProperty(id) || id === 'stand') return false; if (id !== B.sel) turned = false; B.sel = id; B.tool = 'place'; B.held = false; again(); return true; };
    B.setTool = function (t) { if (t !== 'place' && t !== 'broom' && t !== 'paint') return false; B.tool = t; B.held = false; again(); return true; };
    B.setColor = function (c) { if (!SF.COLORS[c]) return false; B.col = c; B.own = false; again(); return true; };
    B.turn = function () { B.rot = (B.rot + 1) & 3; turned = true; again(); return B.ghost; };
    return B;
  } };
})();
