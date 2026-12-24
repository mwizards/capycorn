/* =====================================================================
 * SNACK FORT - models.js : every shape in the game except blocks, roofs,
 * rugs and ground.  OWNER: models lane.  Global: SF.models (X).
 * =====================================================================
 * Geometry only, no game logic. Needs core.js and ../snack-rally/gl.js
 * (SR.gl). Safe to load in Node (tests bake the same meshes there).
 *
 * HOW IT WORKS  Every character and every moving toy is a RIG: a handful of
 *   rigid clay parts on bones. Each frame a pose function moves the bones
 *   (rubber-hose arms and legs reach for hand and foot targets, squash and
 *   stretch about the feet), the parts are transformed on the CPU and go to
 *   the GPU as ONE mesh. So a raider costs 1 mesh = 2 GL draws (fill +
 *   outline) no matter how much he flails, and hats, hearts, parasols and
 *   shower caps cost nothing until they show. No garbage per frame.
 *   With more than CROWD characters on screen, each refreshes his pose every
 *   other frame (positions still move every frame).
 *
 * CHARACTERS  face +z at heading 0, origin = between the feet.
 *   X.raider(G, r, pose)   r needs kind, act, actT, actLen; reads if present
 *     uid windup cake wants going
 *   X.hero(G, h, pose)     h needs who, act, actT, actLen; reads swingT
 *     (a swing shows over ANY act for SWING s) speed
 *   pose {x,y,z, heading, time, dt, tint, alpha, hat}, extras (optional):
 *     outlineColor, outline (metres), flash, phase (fixed walk phase, rad),
 *     snap (true = no blending from the last pose), key (when there is no uid)
 *     hat: 'crown' 'wizard' 'pirate' 'party' for heroes (replaces Capy's
 *     orange); 'party' for raiders
 *   sleep / nap: raiders lie along the bed (head on its pillow, at -x). A hero
 *     does too when h.toy is a cell; otherwise he curls up on the lawn.
 *     pose.bed true/false forces it. pose.lawn, h.lawn: never a bed
 *   X.top(kind, act) -> height of the top of the head (put stars above it)
 *   Shadows are NOT drawn here (render.js knows the floor).
 *
 * PIECES  origin = centre of the cell floor, rot 0 = +x, all inside the cell
 *   X.piece(b, id, o)      o {col, variant}. variant:
 *     fence  join mask, bit d set = rail towards SF.DIRS[d] (none = along x)
 *     flag   symbol 0..4: star heart moon paw cupcake
 *     window 1 = lit (glows)   door 1 = open   pipe, flowers: colour set
 *     Door: you walk through it along x (rot 0). Window: same on all sides.
 *     block, roof and rug have simple stand-ins here (used by the icons).
 *   X.toy(G, id, x,y,z, rot, k, time, tint, o)   the animated version. k = 0
 *     looks exactly like X.piece. k runs 0..1 from "it fired" to "it is ready
 *     again"; bath and bed: any k > 0 means somebody is in it (k eases in over
 *     the first and out over the last 10 %). Also takes door, flag, flowers,
 *     lantern. Optional o {col, variant, alpha, outlineColor}.
 *   X.stand(G, x,y,z, cakes, time, tint)    X.cake(G, x,y,z, time)
 *   X.balloon(G, x,y,z, top, ropeLen, time, tint)  x,y,z = top centre of the
 *     floating cluster (fort.balloons[].at): the balloon bobs above it. The
 *     climbing rope hangs from top: [x,y,z], or a number = its y at the same
 *     x,z; ropeLen cells long (0 = no rope).
 *   X.bush(G, gate, shake, tint, time)      gate = index or id in SF.GATES,
 *     shake 0..1: the bush shakes and two eyes peek out
 *   X.shadowR {kind: blob shadow radius}
 *
 * PICTURES (no WebGL; software-rendered from the same meshes, cached)
 *   X.icon(id, size) -> canvas, size in canvas pixels (pass css px * dpr)
 *   X.face(kind, size, mood) -> canvas. kind a raider or 'capy' 'sparkle'.
 *     mood: null 'happy' 'wide' 'heart' 'dizzy' 'sleep' 'bath' 'giggle' 'grumpy'
 *   Also icon ids 'cake', 'moonnap' (Capy asleep), 'pillow'.
 *   Other moods (sneak, cheeky ...) give the everyday face.
 * DEV  X.rig(name) the parts;  X.bake(kind|toy id, o) -> {data, count, tris}; X.pixels(...) raw RGBA
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var X = SF.models = SF.models || {};
  var GL = function () { return globalThis.SR && globalThis.SR.gl; };
  var PI = Math.PI, TAU = PI * 2, ST = 14;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min;
  var CROWD = 5;
  X.SWING = 0.42;

  /* ================================================================ helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sat(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function ease(v) { v = sat(v); return v * v * (3 - 2 * v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function hex(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }
  function shade(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
  function mix(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }
  function norm(v) { var l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  /* 0 -> 1 -> 0 over the first and last f of k */
  function hold(k, f) { return k <= 0 || k >= 1 ? 0 : ease(k / f) * ease((1 - k) / f); }
  /* a spring that starts at 1 and rings down to 0 */
  function ring(t, freq, decay) { return t < 0 ? 0 : cos(t * freq) * Math.exp(-t * decay); }

  var INK = hex('#2b1d14'), WHITE = [1, 1, 1], CREAM = hex('#fff2d2'), GOLD = hex('#f9c93c'), GOLD2 = hex('#ffe583');
  var BLUSH = hex('#ff8f9f'), HEART = hex('#ff3d6e'), RED = hex('#ea3f3c'), PINK = hex('#ff8fbd'), WOOD = hex('#b87b48'), WOOD2 = hex('#96602f');
  var SPOT = hex('#5b3315'), SKY = hex('#55b7f2'), MINT = hex('#6fdcae'), LILAC = hex('#b99af2'), AMBER = hex('#f7a81b'), STEEL = hex('#c4cbd8');
  var RAINBOW = ['#ff5d63', '#ffa63d', '#ffe14d', '#62d873', '#4fb0ff', '#a973ff'].map(hex);

  /* ---------------------------------------------------------------- shape helpers (all add to an SR.gl builder)
   * A SURFACE is an ellipsoid {c, r}; painted details are little polygons laid on it. */
  function E(c, r, pw) { return { c: c, r: r, pw: pw || 2 }; }       /* pw 2 = ellipsoid, 3 = a soft loaf */
  function along(S, u, lift) {                         /* the surface point in the (unit-space) direction u */
    var w = S.pw, a = [0, 0, 0], l = Math.pow(Math.pow(abs(u[0]), w) + Math.pow(abs(u[1]), w) + Math.pow(abs(u[2]), w), 1 / w) || 1, q, i;
    for (i = 0; i < 3; i++) { q = u[i] = u[i] / l; a[i] = (q < 0 ? -1 : 1) * Math.pow(abs(q), w - 1) / S.r[i]; }
    var n = norm(a); return { p: [S.c[0] + u[0] * S.r[0] + n[0] * lift, S.c[1] + u[1] * S.r[1] + n[1] * lift, S.c[2] + u[2] * S.r[2] + n[2] * lift], n: n };
  }
  function onto(S, x, y, z, lift) { return along(S, [(x - S.c[0]) / S.r[0], (y - S.c[1]) / S.r[1], (z - S.c[2]) / S.r[2]], lift); }
  function frame(S, dir) {
    var q = along(S, norm(dir), 0), t1 = abs(q.n[1]) > 0.95 ? [1, 0, 0] : norm(cross([0, 1, 0], q.n));
    return { p: q.p, n: q.n, a: t1, b: cross(q.n, t1) };
  }
  /* the surface itself as a solid; colour may be a function of the point */
  function blob(b, S, seg, rings, color) {
    var g = { p: [], n: [] }, prev = null, i, j; for (j = 0; j <= rings; j++) { var row = [], a = j / rings * PI, y = cos(a), q = sin(a); for (i = 0; i <= seg; i++) { var h = i / seg * TAU; row.push(along(S, [sin(h) * q, y, cos(h) * q], 0)); } if (prev) for (i = 0; i < seg; i++) { tri(g, prev[i], row[i], row[i + 1]); tri(g, prev[i], row[i + 1], prev[i + 1]); } prev = row; }
    b._emit(g, typeof color === 'function' ? { colorFn: color } : { color: color });
  }
  function pt(S, f, u, v, lift) { return onto(S, f.p[0] + f.a[0] * u + f.b[0] * v, f.p[1] + f.a[1] * u + f.b[1] * v, f.p[2] + f.a[2] * u + f.b[2] * v, lift); }
  function tri(g, A, B, C) {
    var a = A.p, b = B.p, c = C.p, nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (nx * nx + ny * ny + nz * nz < 1e-16) return;
    if (nx * (A.n[0] + B.n[0] + C.n[0]) + ny * (A.n[1] + B.n[1] + C.n[1]) + nz * (A.n[2] + B.n[2] + C.n[2]) < 0) { var t = B; B = C; C = t; }
    [A, B, C].forEach(function (q) { g.p.push(q.p[0], q.p[1], q.p[2]); g.n.push(q.n[0], q.n[1], q.n[2]); });
  }
  /* a painted polygon: pts in metres around the point where dir meets the surface (u = to its left as you look at it from outside... +x at the front) */
  function patch(b, S, dir, pts, color, lift) {
    var f = frame(S, dir), g = { p: [], n: [] }, cu = 0, cv = 0, L = lift == null ? 0.004 : lift;
    pts.forEach(function (q) { cu += q[0]; cv += q[1]; }); cu /= pts.length; cv /= pts.length;
    var m = pt(S, f, cu, cv, L), v = pts.map(function (q) { return pt(S, f, q[0], q[1], L); });
    if (v.length <= 6 && !pts.star) { for (var k = 2; k < v.length; k++) tri(g, v[0], v[k - 1], v[k]); b._emit(g, { color: color, outline: false }); return; }   /* small round spots: no centre point */
    for (var i = 0; i < v.length; i++) tri(g, m, v[i], v[(i + 1) % v.length]);
    b._emit(g, { color: color, outline: false });
  }
  function stroke(b, S, dir, pts, w, color, lift) {
    var f = frame(S, dir), g = { p: [], n: [] }, L = lift == null ? 0.006 : lift, prev = null;
    pts.forEach(function (q, i) {
      var a = pts[max(0, i - 1)], c = pts[min(pts.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = sqrt(dx * dx + dy * dy) || 1;
      var k = (i === 0 || i === pts.length - 1 ? 0.55 : 1) * w / 2, nx = -dy / l * k, ny = dx / l * k;
      var cur = [pt(S, f, q[0] + nx, q[1] + ny, L), pt(S, f, q[0] - nx, q[1] - ny, L)];
      if (prev) { tri(g, prev[0], prev[1], cur[1]); tri(g, prev[0], cur[1], cur[0]); }
      prev = cur;
    });
    b._emit(g, { color: color, outline: false });
  }
  /* a big soft patch (tummies): rings that follow the surface */
  function tummy(b, S, dir, rx, ry, seg, rings, color) {
    var f = frame(S, dir), g = { p: [], n: [] }, prev = null, m = pt(S, f, 0, 0, 0.006), i, j;
    for (j = 1; j <= rings; j++) { var ring = [], k = j / rings; for (i = 0; i < seg; i++) { var a = i / seg * TAU; ring.push(pt(S, f, cos(a) * rx * k, sin(a) * ry * k, 0.006)); } for (i = 0; i < seg; i++) { var n = (i + 1) % seg; if (!prev) tri(g, m, ring[i], ring[n]); else { tri(g, prev[i], ring[i], ring[n]); tri(g, prev[i], ring[n], prev[n]); } } prev = ring; }
    b._emit(g, { color: color, outline: false });
  }
  function oval(rx, ry, n, x, y, turn) { var o = [], c = cos(turn || 0), s = sin(turn || 0); for (var i = 0; i < n; i++) { var a = i / n * TAU, u = cos(a) * rx, v = sin(a) * ry; o.push([(x || 0) + u * c - v * s, (y || 0) + u * s + v * c]); } return o; }
  function heartPts(s, x, y) { return [[0, -1], [0.62, -0.42], [0.98, 0.12], [0.92, 0.55], [0.55, 0.8], [0.18, 0.68], [0, 0.42], [-0.18, 0.68], [-0.55, 0.8], [-0.92, 0.55], [-0.98, 0.12], [-0.62, -0.42]].map(function (q) { return [q[0] * s + (x || 0), q[1] * s + (y || 0)]; }); }
  function starPts(s, n, x, y) { var o = []; for (var i = 0; i < n * 2; i++) { var a = PI / 2 + i / n * PI, r = i % 2 ? s * 0.48 : s; o.push([cos(a) * r + (x || 0), sin(a) * r + (y || 0)]); } return o; }

  function ell(b, c, r, color, seg, rings, o) { b.ellipsoid(Object.assign({ at: c, radii: r, seg: seg || 10, rings: rings || 6, color: color }, o || {})); }
  function rbox(b, c, s, r, color, o) { b.roundBox(Object.assign({ at: c, size: s, r: r, seg: 1, color: color }, o || {})); }
  /* a round rod between two points */
  function rod(b, p, q, r, color, seg, o) {
    var d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1e-6, y = [d[0] / l, d[1] / l, d[2] / l];
    var x = norm(cross(abs(y[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1], y)), z = cross(x, y), m = new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, 1]);
    b.cylinder(Object.assign({ r: r, h: l, seg: seg || 6, mat: m, color: color }, o || {}));
  }
  /* rounded polygon (xy) from corner points; sharp corners get r */
  function roundPoly(pts, r, seg) {
    var out = [], n = pts.length;
    for (var i = 0; i < n; i++) {
      var p = pts[i], a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], rr = p[2] != null ? p[2] : r;
      if (!rr) { out.push([p[0], p[1]]); continue; }
      var la = Math.hypot(a[0] - p[0], a[1] - p[1]), lc = Math.hypot(c[0] - p[0], c[1] - p[1]), k = min(rr, la / 2, lc / 2);
      var A = [p[0] + (a[0] - p[0]) / la * k, p[1] + (a[1] - p[1]) / la * k], C = [p[0] + (c[0] - p[0]) / lc * k, p[1] + (c[1] - p[1]) / lc * k];
      for (var j = 0; j <= seg; j++) { var t = j / seg, u = 1 - t; out.push([u * u * A[0] + 2 * u * t * p[0] + t * t * C[0], u * u * A[1] + 2 * u * t * p[1] + t * t * C[1]]); }
    }
    return out;
  }
  /* a clay slab: convex outline in xy, thick along z, with soft bevelled edges */
  function slab(b, pts, thick, bev, color, o) {
    var n = pts.length, g = { p: [], n: [] }, area = 0, i, h = thick / 2;
    for (i = 0; i < n; i++) { var q = pts[(i + 1) % n]; area += pts[i][0] * q[1] - q[0] * pts[i][1]; }
    var sg = area > 0 ? 1 : -1, nr = [], cx = 0, cy = 0;
    for (i = 0; i < n; i++) {
      var a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], p = pts[i];
      var e1 = norm([p[1] - a[1], a[0] - p[0], 0]), e2 = norm([c[1] - p[1], p[0] - c[0], 0]), m = norm([e1[0] + e2[0], e1[1] + e2[1], 0]), k = 1 / max(0.5, m[0] * e2[0] + m[1] * e2[1]);
      nr.push({ x: m[0] * sg, y: m[1] * sg, k: k }); cx += p[0] / n; cy += p[1] / n;
    }
    function V(i, inset, z, nz) { i = i % n; var f = 1 - abs(nz); return { p: [pts[i][0] - nr[i].x * nr[i].k * inset, pts[i][1] - nr[i].y * nr[i].k * inset, z], n: norm([nr[i].x * f, nr[i].y * f, nz]) }; }
    [1, -1].forEach(function (s) {
      var mid = { p: [cx, cy, h * s], n: [0, 0, s] };
      for (var i = 0; i < n; i++) {
        tri(g, mid, V(i, bev, h * s, s), V(i + 1, bev, h * s, s));
        tri(g, V(i, bev, h * s, s), V(i, 0, (h - bev) * s, 0), V(i + 1, 0, (h - bev) * s, 0)); tri(g, V(i, bev, h * s, s), V(i + 1, 0, (h - bev) * s, 0), V(i + 1, bev, h * s, s));
      }
    });
    for (i = 0; i < n; i++) { tri(g, V(i, 0, h - bev, 0), V(i, 0, bev - h, 0), V(i + 1, 0, bev - h, 0)); tri(g, V(i, 0, h - bev, 0), V(i + 1, 0, bev - h, 0), V(i + 1, 0, h - bev, 0)); }
    b._emit(g, Object.assign({ color: color }, o || {}));
  }
  /* a soft closed sheet: fn(u,v) -> centre point (u,v 0..1), th(u,v) -> half thickness, colour fn(u,v,side) */
  function sheet(b, nu, nv, fn, th, col, o) {
    var P = [], g = { p: [], n: [] }, C = [], i, j;
    function at(u, v) { u = sat(u); v = sat(v); return fn(u, v); }
    for (j = 0; j <= nv; j++) for (i = 0; i <= nu; i++) {
      var u = i / nu, v = j / nv, e = 0.02, p = at(u, v), a = at(u + e, v), a0 = at(u - e, v), c = at(u, v + e), c0 = at(u, v - e);
      var n = norm(cross([a[0] - a0[0], a[1] - a0[1], a[2] - a0[2]], [c[0] - c0[0], c[1] - c0[1], c[2] - c0[2]])), t = th(u, v);
      var tu = (th(sat(u + e), v) - th(sat(u - e), v)) / 0.04, tv = (th(u, sat(v + e)) - th(u, sat(v - e))) / 0.04;
      var du = [0, 1, 2].map(function (q) { return a[q] - a0[q]; }), dv = [0, 1, 2].map(function (q) { return c[q] - c0[q]; }), gu = clamp(tu * 0.04 / (du[0] * du[0] + du[1] * du[1] + du[2] * du[2] || 1), -30, 30), gv = clamp(tv * 0.04 / (dv[0] * dv[0] + dv[1] * dv[1] + dv[2] * dv[2] || 1), -30, 30);
      P.push([1, -1].map(function (s) { return { p: [p[0] + n[0] * t * s, p[1] + n[1] * t * s, p[2] + n[2] * t * s], n: norm([n[0] * s - du[0] * gu - dv[0] * gv, n[1] * s - du[1] * gu - dv[1] * gv, n[2] * s - du[2] * gu - dv[2] * gv]), s: s, u: u, v: v }; }));
    }
    function T(A, B, D, cc) { var k = g.p.length; tri(g, A, B, D); if (g.p.length > k) for (var z = 0; z < 3; z++) C.push(cc[0], cc[1], cc[2]); }
    var W = nu + 1;
    for (j = 0; j < nv; j++) for (i = 0; i < nu; i++) [0, 1].forEach(function (s) {
      var A = P[j * W + i][s], B = P[j * W + i + 1][s], D = P[(j + 1) * W + i + 1][s], F = P[(j + 1) * W + i][s], cc = col((i + 0.5) / nu, (j + 0.5) / nv, s);
      T(A, B, D, cc); T(A, D, F, cc);
    });
    function rim(a, c, ox, oy) { var A = P[a], D = P[c], m = [(ox), (oy), 0], q = function (V) { return { p: V.p, n: norm(m) }; }; var cc = col(A[0].u, A[0].v, 2); if (Math.hypot(A[0].p[0] - A[1].p[0], A[0].p[1] - A[1].p[1], A[0].p[2] - A[1].p[2]) < 1e-3) return; T(q(A[0]), q(A[1]), q(D[1]), cc); T(q(A[0]), q(D[1]), q(D[0]), cc); }
    for (i = 0; i < nu; i++) { rim(i, i + 1, 0, 1); rim(nv * W + i, nv * W + i + 1, 0, -1); }
    for (j = 0; j < nv; j++) { rim(j * W, (j + 1) * W, -1, 0); rim(j * W + nu, (j + 1) * W + nu, 1, 0); }
    g.c = C; b._emit(g, o || {});
  }
  /* soft clay shading baked in: a little darker low down and underneath */
  function clay(b, y0, y1, dark) {
    var k = dark == null ? 0.16 : dark;
    b.recolor(function (p, n, c) { var t = ease((p[1] - y0) / (y1 - y0 || 1)), s = 1 - k * (1 - t) - (n[1] < 0 ? 0.08 * -n[1] : 0); return [c[0] * s, c[1] * s * (1 - 0.02 * (1 - t)), c[2] * s]; });
    return b;
  }

  /* fine outline for small things: everything fn adds gets k of the normal outline width */
  function fine(b, k, fn) { var a = b.data.length, D = b.data; fn(b); for (var i = a; i < D.length; i += ST) { D[i + 9] *= k; D[i + 10] *= k; D[i + 11] *= k; } }

  /* ================================================================ rigs
   * rig = {parts:[{bone, bit, n, uq, pos, nrm, out, idx, col}], bones, cap}
   * bit 0 = always there; otherwise the part shows while (mask & bit). */
  function part(rig, bone, bit, fn) {
    var b = GL().builder(); fn(b);
    var D = b.data, nv = D.length / ST, map = new Map(), U = [], idx = new Uint16Array(nv), col = new Float32Array(nv * 3);
    for (var i = 0; i < nv; i++) {
      var o = i * ST, key = '';
      for (var k = 0; k < 12; k++) if (k < 6 || k > 8) key += Math.round(D[o + k] * 5000) + ',';
      var j = map.get(key);
      if (j == null) { j = U.length / 9; map.set(key, j); U.push(D[o], D[o + 1], D[o + 2], D[o + 3], D[o + 4], D[o + 5], D[o + 9], D[o + 10], D[o + 11]); }
      idx[i] = j; col[i * 3] = D[o + 6]; col[i * 3 + 1] = D[o + 7]; col[i * 3 + 2] = D[o + 8];
    }
    rig.parts.push({ bone: bone, bit: bit || 0, n: nv, uq: U.length / 9, u: new Float32Array(U), idx: idx, col: col });
    if (bone >= rig.bones) rig.bones = bone + 1;
    return rig;
  }
  function newRig(name) { return { name: name, parts: [], bones: 0 }; }
  var TMP = new Float32Array(9 * 2048), N9 = new Float32Array(9);

  /* one drawable instance of a rig */
  function Inst(G, rig) {
    var cap = 0, i; for (i = 0; i < rig.parts.length; i++) cap += rig.parts[i].n;
    this.rig = rig; this.cap = cap; this.mask = -1; this.used = 0; this.key = null;
    this.B = []; for (i = 0; i < rig.bones; i++) { var m = new Float32Array(12); m[0] = m[4] = m[8] = 1; this.B.push(m); }
    var bb = G.builder(); bb.box({ size: [0.1, 0.1, 0.1] });
    this.mesh = bb.build({ name: rig.name, dynamic: true });
    this.mesh.data = new Float32Array(cap * ST); this.mesh.count = 0;
    this.mesh.bounds = { min: [-1, 0, -1], max: [1, 1.4, 1], center: [0, 0.6, 0], radius: 1.7 };
    this.views = {}; this.p = null; this.fresh = true; this.ph = 0; this.lx = 0; this.lz = 0; this.ly = 0; this.act = '';
  }
  Inst.prototype.skin = function (G, mask) {
    var R = this.rig.parts, D = this.mesh.data, w = 0, recol = mask !== this.mask, i, j, o;
    for (var q = 0; q < R.length; q++) {
      var P = R[q]; if (P.bit && !(mask & P.bit)) continue;
      var m = this.B[P.bone], U = P.u, n9 = P.uq * 9, m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8], tx = m[9], ty = m[10], tz = m[11];
      /* cofactors: right for normals under any squash */
      var c0 = m4 * m8 - m5 * m7, c1 = m5 * m6 - m3 * m8, c2 = m3 * m7 - m4 * m6, c3 = m2 * m7 - m1 * m8, c4 = m0 * m8 - m2 * m6, c5 = m1 * m6 - m0 * m7, c6 = m1 * m5 - m2 * m4, c7 = m2 * m3 - m0 * m5, c8 = m0 * m4 - m1 * m3;
      for (j = 0; j < n9; j += 9) {
        var x = U[j], y = U[j + 1], z = U[j + 2];
        TMP[j] = m0 * x + m3 * y + m6 * z + tx; TMP[j + 1] = m1 * x + m4 * y + m7 * z + ty; TMP[j + 2] = m2 * x + m5 * y + m8 * z + tz;
        x = U[j + 3]; y = U[j + 4]; z = U[j + 5];
        var a = c0 * x + c3 * y + c6 * z, b = c1 * x + c4 * y + c7 * z, c = c2 * x + c5 * y + c8 * z, l = 1 / (sqrt(a * a + b * b + c * c) || 1);
        TMP[j + 3] = a * l; TMP[j + 4] = b * l; TMP[j + 5] = c * l;
        x = U[j + 6]; y = U[j + 7]; z = U[j + 8];
        var L = sqrt(x * x + y * y + z * z);
        if (L > 0) { a = c0 * x + c3 * y + c6 * z; b = c1 * x + c4 * y + c7 * z; c = c2 * x + c5 * y + c8 * z; l = L / (sqrt(a * a + b * b + c * c) || 1); TMP[j + 6] = a * l; TMP[j + 7] = b * l; TMP[j + 8] = c * l; } else { TMP[j + 6] = TMP[j + 7] = TMP[j + 8] = 0; }
      }
      var id = P.idx, n = P.n, C = P.col;
      for (i = 0, o = w * ST; i < n; i++, o += ST) {
        j = id[i] * 9;
        D[o] = TMP[j]; D[o + 1] = TMP[j + 1]; D[o + 2] = TMP[j + 2]; D[o + 3] = TMP[j + 3]; D[o + 4] = TMP[j + 4]; D[o + 5] = TMP[j + 5];
        D[o + 9] = TMP[j + 6]; D[o + 10] = TMP[j + 7]; D[o + 11] = TMP[j + 8];
        if (recol) { D[o + 6] = C[i * 3]; D[o + 7] = C[i * 3 + 1]; D[o + 8] = C[i * 3 + 2]; }
      }
      w += n;
    }
    this.mask = mask; this.mesh.count = w; this.mesh.tris = w / 3;
    var gl = G.gl;
    if (gl && this.mesh.buffer) {                      /* same buffer, fresh storage; the engine keeps its own attribute pointers valid */
      var v = this.views[w] || (this.views[w] = D.subarray(0, w * ST));
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh.buffer); gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
    }
  };

  /* bones: Float32Array(12) = 3x3 columns + translation. put(M, parent|null, t, r (Ry*Rx*Rz), s) */
  function put(M, A, tx, ty, tz, rx, ry, rz, sx, sy, sz) {
    var a = cos(rx), b = sin(rx), c = cos(ry), d = sin(ry), e = cos(rz), f = sin(rz);
    var m0 = (c * e + d * b * f) * sx, m1 = a * f * sx, m2 = (-d * e + c * b * f) * sx, m3 = (-c * f + d * b * e) * sy, m4 = a * e * sy, m5 = (d * f + c * b * e) * sy, m6 = d * a * sz, m7 = -b * sz, m8 = c * a * sz;
    if (!A) { M[0] = m0; M[1] = m1; M[2] = m2; M[3] = m3; M[4] = m4; M[5] = m5; M[6] = m6; M[7] = m7; M[8] = m8; M[9] = tx; M[10] = ty; M[11] = tz; return M; }
    var A0 = A[0], A1 = A[1], A2 = A[2], A3 = A[3], A4 = A[4], A5 = A[5], A6 = A[6], A7 = A[7], A8 = A[8];
    M[9] = A0 * tx + A3 * ty + A6 * tz + A[9]; M[10] = A1 * tx + A4 * ty + A7 * tz + A[10]; M[11] = A2 * tx + A5 * ty + A8 * tz + A[11];
    M[0] = A0 * m0 + A3 * m1 + A6 * m2; M[1] = A1 * m0 + A4 * m1 + A7 * m2; M[2] = A2 * m0 + A5 * m1 + A8 * m2;
    M[3] = A0 * m3 + A3 * m4 + A6 * m5; M[4] = A1 * m3 + A4 * m4 + A7 * m5; M[5] = A2 * m3 + A5 * m4 + A8 * m5;
    M[6] = A0 * m6 + A3 * m7 + A6 * m8; M[7] = A1 * m6 + A4 * m7 + A7 * m8; M[8] = A2 * m6 + A5 * m7 + A8 * m8;
    return M;
  }
  var va = [0, 0, 0], vb = [0, 0, 0], vc = [0, 0, 0];
  function xp(o, M, x, y, z) { o[0] = M[0] * x + M[3] * y + M[6] * z + M[9]; o[1] = M[1] * x + M[4] * y + M[7] * z + M[10]; o[2] = M[2] * x + M[5] * y + M[8] * z + M[11]; return o; }
  /* rubber hose from a to b: +y runs along it and is 1 long; keeps its volume when stretched. Z = also place the hand/foot there */
  function hose(M, a, b, rest) {
    var x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = sqrt(x * x + y * y + z * z) || 1e-4, t = clamp(sqrt(rest / l), 0.6, 1.25);
    var yx = x / l, yy = y / l, yz = z / l, rx, ry, rz;
    if (abs(yy) > 0.98) { rx = 1; ry = 0; rz = 0; } else { rx = yz; ry = 0; rz = -yx; }
    var d = rx * yx + ry * yy + rz * yz; rx -= yx * d; ry -= yy * d; rz -= yz * d; d = 1 / (sqrt(rx * rx + ry * ry + rz * rz) || 1); rx *= d; ry *= d; rz *= d;
    M[0] = rx * t; M[1] = ry * t; M[2] = rz * t; M[3] = x; M[4] = y; M[5] = z;
    M[6] = (ry * yz - rz * yy) * t; M[7] = (rz * yx - rx * yz) * t; M[8] = (rx * yy - ry * yx) * t;
    M[9] = a[0]; M[10] = a[1]; M[11] = a[2];
  }
  function hand(M, A, b, s) { var l = 1 / (sqrt(A[3] * A[3] + A[4] * A[4] + A[5] * A[5]) || 1), t = 1 / (sqrt(A[0] * A[0] + A[1] * A[1] + A[2] * A[2]) || 1) * s; l *= s; M[0] = A[0] * t; M[1] = A[1] * t; M[2] = A[2] * t; M[3] = A[3] * l; M[4] = A[4] * l; M[5] = A[5] * l; M[6] = A[6] * t; M[7] = A[7] * t; M[8] = A[8] * t; M[9] = b[0]; M[10] = b[1]; M[11] = b[2]; }

  /* ================================================================ characters: what shows (mask bits) and which bone it rides */
  var V = { OPEN: 1, HAPPY: 2, CLOSED: 4, HEART: 8, DIZZY: 16, WIDE: 32, SMILE: 64, OH: 128, LAUGH: 256, TEETH: 512, HAT: 1024, CAP: 2048, NIGHT: 4096, SHADE: 8192, CAKE: 16384,
    KEY: 1 << 15, GOO: 1 << 16, MOUND: 1 << 17, PARTY: 1 << 18, CROWN: 1 << 19, WIZARD: 1 << 20, PIRATE: 1 << 21, BODY: 1 << 22, PILLOW: 1 << 23, BRUSH: 1 << 24, BROW: 1 << 25, FEET: 1 << 26, HEADP: 1 << 27, CAPE: 1 << 28, EARS: 1 << 29 };
  var EYES = V.OPEN | V.HAPPY | V.CLOSED | V.HEART | V.DIZZY | V.WIDE, MOUTHS = V.SMILE | V.OH | V.LAUGH | V.TEETH;
  var B_BODY = 0, B_HEAD = 1, B_AL = 2, B_AR = 3, B_HL = 4, B_HR = 5, B_LL = 6, B_LR = 7, B_FL = 8, B_FR = 9, B_T1 = 10, B_T2 = 11, B_EL = 12, B_ER = 13, B_PROP = 14, B_GROUND = 15, B_KEY = 16, B_CAPE = 17, B_CL = 18, B_CR = 19, B_PIL = 20, B_HATT = 21;

  /* ---------------------------------------------------------------- hats and props shared by everybody (origin = top of the head) */
  function showerCap(b, r) {
    var pk = hex('#ff9ccb');
    ell(b, [0, r * 0.18, 0], [r * 1.12, r * 0.72, r * 1.08], pk, 10, 4);
    b.torus({ R: r * 1.0, r: r * 0.13, seg: 10, tube: 3, at: [0, -r * 0.08, 0], color: WHITE });
    var S = E([0, r * 0.18, 0], [r * 1.12, r * 0.72, r * 1.08]);
    [[0.6, 0.7, 0.6], [-0.6, 0.7, 0.6], [0, 0.5, 1], [0.9, 0.5, -0.3], [-0.9, 0.5, -0.3], [0, 1, -0.1], [0, 0.6, -1]].forEach(function (d) { patch(b, S, d, oval(r * 0.15, r * 0.15, 6), WHITE); });
  }
  function nightCap(b, r) {
    var bl = hex('#6d8df0'), dk = hex('#4c69cf');
    b.lathe({ profile: [[r * 0.92, 0], [r * 0.8, r * 0.4], [r * 0.5, r * 0.85], [r * 0.3, r * 1.1]], seg: 9, color: bl });
    b.lathe({ profile: [[r * 0.34, 0], [r * 0.24, r * 0.4], [0, r * 0.75]], seg: 7, at: [0, r * 1.02, 0], rot: [-0.5, 0, 1.5], color: dk });
    b.torus({ R: r * 0.86, r: r * 0.14, seg: 10, tube: 3, at: [0, 0, 0], color: WHITE });
    ell(b, [-r * 0.78, r * 0.98, -r * 0.05], [r * 0.2, r * 0.2, r * 0.2], WHITE, 6, 3);
    var S = E([0, 0, 0], [r * 0.9, r * 1.15, r * 0.9]);
    [[0.5, 0.45, 0.8], [-0.7, 0.45, 0.5], [0.1, 0.45, -1]].forEach(function (d) { patch(b, S, d, starPts(r * 0.17, 5), GOLD2, 0.012); });
  }
  function partyHat(b, r) {
    var cols = [hex('#ff5fa2'), hex('#ffe14d'), hex('#4fb0ff')];
    b.cone({ r: r * 0.55, h: r * 1.3, seg: 9, at: [0, r * 0.6, 0], colorFn: function (p, n, i) { return cols[Math.floor(i / 6) % 3]; } });
    ell(b, [0, r * 1.3, 0], [r * 0.2, r * 0.2, r * 0.2], WHITE, 6, 4);
  }
  function crownHat(b, r, vel) {
    ell(b, [0, r * 0.32, 0], [r * 0.7, r * 0.5, r * 0.7], vel || hex('#c8282e'), 8, 3, { outline: false });
    b.lathe({ profile: [[r * 0.72, 0], [r * 0.78, r * 0.42]], seg: 10, color: GOLD });
    b.lathe({ profile: [[r * 0.62, r * 0.42], [r * 0.6, 0]], seg: 10, color: shade(GOLD, 0.7), outline: false });
    for (var i = 0; i < 5; i++) {
      var a = i / 5 * TAU, x = sin(a) * r * 0.74, z = cos(a) * r * 0.74;
      b.cone({ r: r * 0.25, h: r * 0.56, seg: 4, at: [x, r * 0.64, z], rot: [cos(a) * 0.12, 0, -sin(a) * 0.12], color: GOLD, caps: false });
      b.sphere({ r: r * 0.13, seg: 5, rings: 2, at: [x * 1.05, r * 0.97, z * 1.05], color: GOLD2 });
      var q = a + PI / 5; patch(b, E([0, r * 0.2, 0], [r * 0.78, r * 4, r * 0.78]), [sin(q), 0, cos(q)], oval(r * 0.11, r * 0.13, 5), i % 2 ? SKY : HEART, 0.006);
    }
  }
  function wizardHat(b, r) {
    var c = hex('#5a49c8'), S = E([0, 0, 0], [r * 0.8, r * 1.9, r * 0.8]);
    b.lathe({ profile: [[0, 0], [r * 1.35, 0], [r * 1.35, r * 0.07], [r * 0.78, r * 0.14], [r * 0.6, r * 0.7], [r * 0.34, r * 1.3]], seg: 12, color: c });
    b.cone({ r: r * 0.35, h: r * 0.9, seg: 9, at: [-r * 0.12, r * 1.62, -r * 0.06], rot: [-0.15, 0, 0.42], color: c, caps: false });
    b.cylinder({ rBottom: r * 0.8, rTop: r * 0.74, h: r * 0.2, seg: 12, at: [0, r * 0.24, 0], color: GOLD, caps: false });
    [[0.4, 0.55, 1], [-0.8, 0.5, 0.6], [0.9, 0.45, -0.3], [-0.2, 0.5, -1], [0.05, 1, 0.75]].forEach(function (d) { patch(b, S, d, starPts(r * 0.2, 5), GOLD2, 0.01); });
  }
  function pirateHat(b, r) {
    var k = hex('#32303f');
    slab(b, roundPoly([[-r * 1.3, r * 0.05], [r * 1.3, r * 0.05], [r * 0.85, r * 0.62], [r * 0.3, r * 1.12], [-r * 0.3, r * 1.12], [-r * 0.85, r * 0.62]], r * 0.25, 2), r * 0.42, r * 0.09, k, { at: [0, 0, r * 0.35], rot: [-0.18, 0, 0] });
    ell(b, [0, r * 0.2, -r * 0.1], [r * 0.95, r * 0.55, r * 0.85], k, 10, 4);
    b.torus({ R: r * 1.0, r: r * 0.08, seg: 10, tube: 3, at: [0, r * 0.04, 0], color: GOLD });
    var S = E([0, r * 0.5, 0], [r * 6, r * 6, r * 0.575]);
    b.push({ at: [0, 0, 0], rot: [-0.18, 0, 0] });
    patch(b, S, [0, 0.0, 1], heartPts(r * 0.3), WHITE, 0.01);
    b.pop();
  }
  function parasol(b, c1, c2) {                       /* origin = where the hand holds the stick */
    rod(b, [0, -0.07, 0], [0, 0.42, 0], 0.014, WOOD, 5);
    b.lathe({ profile: [[0, 0.02], [0.35, -0.02], [0.35, 0.0], [0.26, 0.1], [0.13, 0.16], [0, 0.18]], seg: 8, at: [0, 0.36, 0], colorFn: function (p) { return Math.floor((Math.atan2(p[0], p[2]) / TAU + 1) * 8 + 0.01) % 2 ? c1 : c2; } });
    ell(b, [0, 0.56, 0], [0.03, 0.03, 0.03], c1, 5, 3);
  }
  /* the one cupcake shape in the whole game: origin = bottom, about 0.2 tall */
  var FROST = ['#ff9cc6', '#8fe3c4', '#ffe07a', '#9fd0ff', '#cfaaff', '#ffb38a', '#ff9cc6', '#fff4e4'].map(hex);
  function cupcake(b, at, s, frost, lite) {
    b.push({ at: at, scale: s }); var from = b.data.length;
    var wr = hex('#f0a35c'), wr2 = hex('#ffcf8f'), seg = lite ? 7 : 8;
    b.lathe({ profile: [[0, 0], [0.068, 0], [0.068, 0], [0.095, 0.085]], seg: seg, colorFn: function (p, n, i) { return Math.floor(i / 3) % 2 ? wr : wr2; } });
    b.lathe({ profile: lite ? [[0.095, 0.08], [0.122, 0.105], [0.085, 0.15], [0.05, 0.185], [0, 0.215]] : [[0.095, 0.08], [0.124, 0.1], [0.115, 0.13], [0.088, 0.138], [0.092, 0.162], [0.058, 0.18], [0.05, 0.2], [0, 0.222]], seg: seg, color: frost });
    b.sphere({ r: 0.036, seg: 6, rings: 4, at: [0, 0.232, 0], color: RED }); if (lite) for (var i = from; i < b.data.length; i += ST) { b.data[i + 9] *= 0.6; b.data[i + 10] *= 0.6; b.data[i + 11] *= 0.6; }
    b.pop();
  }

  /* ---------------------------------------------------------------- faces: painted on the head ellipsoid H, eyes at (±ex, ey) as directions */
  function eyesOn(rig, H, o) {
    var ex = o.ex, ey = o.ey, r = o.r, ez = 1, each = function (fn) { return function (b) { [1, -1].forEach(function (s) { fn(b, s, [s * ex, ey, ez]); }); }; };
    var ink = o.ink || INK, L = o.lift || 0.005;
    part(rig, B_HEAD, V.OPEN, each(function (b, s, d) {
      if (o.white) patch(b, H, d, oval(r * 1.32, r * 1.45, 10), WHITE, L);
      patch(b, H, d, oval(r * (o.white ? 0.86 : 1), r * (o.white ? 1.0 : 1.18), 9, -s * r * (o.look || 0), 0), ink, L + 0.002);
      patch(b, H, d, oval(r * 0.36, r * 0.4, 6, r * 0.3 - s * r * (o.look || 0), r * (o.gy || 0.45)), WHITE, L + 0.004); if (!o.gy)
      patch(b, H, d, oval(r * 0.17, r * 0.18, 5, -r * 0.3 - s * r * (o.look || 0), -r * 0.45), WHITE, L + 0.004);
      if (o.lid) { var q = o.lid * r, tl = (o.tilt || 0) * r, top = o.gy ? 1.28 : 1.75, sd = o.gy ? 1.15 : 1.6; patch(b, H, d, [[-r * sd * 0.8, r * top], [-r * sd, r * 1.6 - q - tl * s * sd / 1.6], [0, r * 1.62 - q], [r * sd, r * 1.6 - q + tl * s * sd / 1.6], [r * sd * 0.8, r * top]], o.lidCol, L + (o.gy ? 0.011 : 0.006));
        stroke(b, H, d, [[-r * 1.5, r * 1.6 - q - tl * s], [0, r * 1.62 - q], [r * 1.5, r * 1.6 - q + tl * s]], r * (o.lidW || 0.34), ink, L + (o.gy ? 0.0125 : 0.007)); }
    }));
    part(rig, B_HEAD, V.HAPPY, each(function (b, s, d) { stroke(b, H, d, [[-r * 1.3, -r * 0.5], [-r * 0.75, r * 0.45], [0, r * 0.8], [r * 0.75, r * 0.45], [r * 1.3, -r * 0.5]], r * 0.62, ink, L + 0.002); }));
    part(rig, B_HEAD, V.CLOSED, each(function (b, s, d) { stroke(b, H, d, [[-r * 1.3, r * 0.35], [-r * 0.7, -r * 0.35], [0, -r * 0.55], [r * 0.7, -r * 0.35], [r * 1.3, r * 0.35]], r * 0.5, ink, L + 0.002); }));
    part(rig, B_HEAD, V.HEART, each(function (b, s, d) { patch(b, H, d, heartPts(r * 1.9), WHITE, L); patch(b, H, d, heartPts(r * 1.55), HEART, L + 0.003); patch(b, H, d, oval(r * 0.32, r * 0.25, 5, r * 0.65, r * 0.55, 0.6), WHITE, L + 0.005); }));
    part(rig, B_HEAD, V.DIZZY, each(function (b, s, d) {
      patch(b, H, d, oval(r * 1.5, r * 1.6, 10), WHITE, L); var sp = []; for (var i = 0; i < 12; i++) { var a = i * 0.95 * s, q = r * (0.12 + i * 0.105); sp.push([cos(a) * q, sin(a) * q]); }
      stroke(b, H, d, sp, r * 0.3, ink, L + 0.003);
    }));
    part(rig, B_HEAD, V.WIDE, each(function (b, s, d) { patch(b, H, d, oval(r * 1.85, r * 2.05, 11), ink, L); patch(b, H, d, oval(r * 1.6, r * 1.8, 11), WHITE, L + 0.002); patch(b, H, d, oval(r * 0.55, r * 0.62, 7, -s * r * 0.15, 0), ink, L + 0.004); }));
  }
  /* mouth painted on the muzzle ellipsoid M */
  function mouthOn(rig, M, w, y, o) {
    var d = [0, y, 1], tongue = hex('#ff7d8e'), dark = hex('#7a2436');
    part(rig, B_HEAD, V.SMILE, function (b) { if (o && o.plain) { stroke(b, M, d, [[-w * 1.1, w * 0.3], [-w * 0.75, -w * 0.12], [-w * 0.3, -w * 0.34], [w * 0.3, -w * 0.34], [w * 0.75, -w * 0.12], [w * 1.1, w * 0.3]], w * 0.26, INK); return; } [1, -1].forEach(function (s) { stroke(b, M, d, [[s * w * 1.12, w * 0.3], [s * w * 0.95, -w * 0.05], [s * w * 0.6, -w * 0.2], [s * w * 0.22, -w * 0.05], [0, w * 0.34]], w * 0.27, INK); }); });
    part(rig, B_HEAD, V.OH, function (b) { patch(b, M, d, oval(w * 0.72, w * 0.95, 9, 0, -w * 0.3), INK, 0.005); patch(b, M, d, oval(w * 0.5, w * 0.7, 8, 0, -w * 0.38), dark, 0.007); });
    part(rig, B_HEAD, V.LAUGH, function (b) { patch(b, M, d, [[-w * 1.35, w * 0.45], [-w * 0.95, -w * 0.75], [-w * 0.4, -w * 1.25], [w * 0.4, -w * 1.25], [w * 0.95, -w * 0.75], [w * 1.35, w * 0.45], [0, w * 0.3]], dark, 0.005); patch(b, M, d, oval(w * 0.62, w * 0.36, 7, 0, -w * 0.82), tongue, 0.008); patch(b, M, d, [[-w * 1.0, w * 0.36], [-w * 0.85, w * 0.02], [w * 0.85, w * 0.02], [w * 1.0, w * 0.36]], WHITE, 0.008); });
    part(rig, B_HEAD, V.TEETH, function (b) { patch(b, M, d, oval(w * 1.25, w * 0.62, 10, 0, -w * 0.1), INK, 0.005); patch(b, M, d, [[-w * 0.95, w * 0.2], [-w * 0.95, -w * 0.4], [w * 0.95, -w * 0.4], [w * 0.95, w * 0.2]], WHITE, 0.007); [-0.45, 0, 0.45].forEach(function (x) { stroke(b, M, d, [[x * w, w * 0.2], [x * w, -w * 0.4]], w * 0.14, INK, 0.009); }); });
  }
  function hoseGeo(b, r0, r1, col, seg) { b.lathe({ profile: seg ? [[r0 * 0.9, 0], [r0, 0.3], [(r0 + r1) / 2, 0.65], [r1, 1]] : [[r0 * 0.95, 0], [(r0 + r1) / 2, 0.5], [r1, 1]], seg: seg || 6, color: col }); }

  /* ================================================================ the five cheetahs
   * K = proportions. hip = height of the hips, body pivots there; neck/sh/tail are measured from the hip. */
  var CAST = {
    tiptoe: { fur: hex('#ffc547'), body: [0.15, 0.17, 0.13], hip: 0.165, head: [0.235, 0.205, 0.21], arm: 0.2, armR: 0.042, hnd: 0.056, leg: 0.036, legX: 0.075, foot: [0.055, 0.04, 0.085], ey: 0.12 },
    springs: { fur: hex('#ffd75e'), body: [0.15, 0.155, 0.13], hip: 0.29, head: [0.23, 0.2, 0.205], arm: 0.19, armR: 0.042, hnd: 0.056, leg: 0.038, legX: 0.095, foot: [0.078, 0.05, 0.1], footY: 0.2, ey: 0.14 },
    climber: { fur: hex('#f9a43d'), body: [0.145, 0.165, 0.125], hip: 0.15, head: [0.225, 0.2, 0.205], arm: 0.33, armR: 0.04, hnd: 0.09, leg: 0.036, legX: 0.075, foot: [0.055, 0.04, 0.08], ey: 0.14 },
    digger: { fur: hex('#dfa55e'), body: [0.2, 0.165, 0.165], hip: 0.1, head: [0.235, 0.19, 0.21], arm: 0.17, armR: 0.052, hnd: 0.075, leg: 0.05, legX: 0.1, foot: [0.075, 0.045, 0.095], ey: 0.02 },
    boss: { fur: hex('#f6b335'), body: [0.285, 0.255, 0.25], hip: 0.13, head: [0.245, 0.2, 0.215], arm: 0.23, armR: 0.06, hnd: 0.078, leg: 0.06, legX: 0.13, foot: [0.085, 0.05, 0.11], ey: 0.1 }
  };
  function finish(K) { K.footY = K.footY || K.foot[1] * 0.9; K.neck = K.body[1] * 1.72; K.shX = K.body[0] * 0.86; K.shY = K.body[1] * 1.42; K.top = K.hip + K.neck + K.head[1] * 1.72; K.tailY = K.body[1] * 0.5; K.tailZ = K.body[2] * 0.85; return K; }
  CAST.digger.cakeY = 0.47; CAST.boss.cakeY = 0.4;
  Object.keys(CAST).forEach(function (k) { finish(CAST[k]); });

  function cheetah(kind, wind) {
    var K = CAST[kind], rig = newRig(kind + (wind ? '-windup' : '')), fur = K.fur, HR = K.head, H = E([0, HR[1] * 0.86, 0], HR), BR = K.body, BD = E([0, BR[1], 0], BR), i;
    rig.K = K;
    var mz = E([0, H.c[1] - HR[1] * 0.3, HR[2] * 0.74], [HR[0] * 0.5, HR[1] * 0.38, HR[2] * 0.42]);
    /* ---- body: a soft bean, cream tummy, spots on the back and flanks */
    part(rig, B_BODY, V.BODY, function (b) {
      ell(b, BD.c, BR, fur, 12, kind === 'boss' ? 7 : 6);
      if (kind !== 'digger') tummy(b, BD, [0, -0.16, 1], BR[0] * 0.66, BR[1] * 0.72, 12, 2, CREAM);
      var dirs = kind === 'boss' ? [[0.95, 0.4, 0.2], [-0.95, 0.4, 0.2], [0.98, -0.2, 0.1], [-0.98, -0.2, 0.1]] : [[0.95, 0.35, -0.1], [-0.95, 0.35, -0.1], [0.95, -0.35, 0.05], [-0.95, -0.35, 0.05], [0.4, 0.3, -1], [-0.45, 0.05, -1], [0.2, -0.45, -1]];
      dirs.forEach(function (d, i) { patch(b, BD, d, oval(0.032 + (i % 2) * 0.008, 0.036, 6), SPOT); });
      if (kind === 'digger') {                         /* orange work vest with bright stripes */
        b.lathe({ profile: [[BR[0] * 1.03, BR[1] * 0.75], [BR[0] * 1.06, BR[1] * 1.05], [BR[0] * 0.93, BR[1] * 1.5], [BR[0] * 0.6, BR[1] * 1.86]], seg: 12, scale: [1, 1, BR[2] / BR[0]], color: hex('#ff7a2e') });
        [0.55, -0.55].forEach(function (x) { stroke(b, E(BD.c, [BR[0] * 1.09, BR[1] * 1.04, BR[2] * 1.09]), [x, 0.2, 1], [[0, 0.1], [0, -0.05]], 0.034, GOLD2, 0.002); stroke(b, E(BD.c, [BR[0] * 1.09, BR[1] * 1.04, BR[2] * 1.09]), [x, 0.2, -1], [[0, 0.1], [0, -0.05]], 0.034, GOLD2, 0.002); });
      }
      if (kind === 'boss') { stroke(b, BD, [0, -0.2, 1], [[0, 0.02], [0, -0.02]], 0.022, hex('#d9a86a'), 0.01); b.torus({ R: 0.15, r: 0.055, seg: 8, tube: 3, at: [0, BR[1] * 1.76, 0], color: WHITE }); b.sphere({ r: 0.045, seg: 6, rings: 4, at: [0, BR[1] * 1.7, 0.19], color: GOLD }); }
      if (kind === 'climber') { b.lathe({ profile: [[BR[0] * 0.92, BR[1] * 0.44], [BR[0] * 1.15, BR[1] * 0.6], [BR[0] * 1.0, BR[1] * 0.8]], seg: 11, scale: [1, 1, 0.9], color: hex('#36b7a4') }); }
      clay(b, 0, BR[1] * 1.3);
    });
    /* ---- head: big, round, face looking a little up at the camera */
    part(rig, B_HEAD, V.HEADP, function (b) {
      ell(b, H.c, HR, fur, kind === 'boss' ? 12 : 14, 7);
      ell(b, mz.c, mz.r, CREAM, 9, 4);
      ell(b, [0, mz.c[1] + mz.r[1] * 0.62, mz.c[2] + mz.r[2] * 0.72], [0.034, 0.025, 0.024], INK, 6, 3, { outline: false });
      var sp = [[0.2, 0.9, -0.1], [-0.35, 0.8, -0.35], [0.8, 0.45, -0.5], [-0.8, 0.45, -0.5], [0.5, 0.35, -1], [-0.45, 0.1, -1], [0.05, 0.6, -1], [0.95, -0.1, -0.25], [-0.95, -0.1, -0.25]];
      if (kind === 'digger') sp = sp.slice(4);
      if (kind !== 'digger' && kind !== 'boss') sp.push([0, 0.92, 0.5]); if (kind === 'climber') sp.push([0.45, 0.72, 0.62], [-0.5, 0.75, 0.5]); if (kind === 'tiptoe') sp.push([0.42, 0.86, 0.42], [-0.45, 0.84, 0.36]); if (kind === 'springs') sp.push([0.4, 0.95, 0.2]); sp.push([0.86, 0.12, 0.42], [-0.86, 0.12, 0.42]);
      sp.forEach(function (d, i) { patch(b, H, d, oval((i > sp.length - 3 ? 0.026 : 0.034) + (i % 3) * 0.006, i > sp.length - 3 ? 0.03 : 0.04, 6, 0, 0, i), SPOT); });
      [1, -1].forEach(function (s) {
        if (kind !== 'tiptoe') stroke(b, H, [s * 0.34, -0.12, 1], [[-s * 0.005, 0.03], [s * 0.018, -0.02], [s * 0.05, -0.065]], 0.022, SPOT, 0.004);   /* the cheetah tear line */
        patch(b, H, [s * 0.74, -0.22, 0.78], oval(0.036, 0.024, 7), BLUSH, 0.005);
        [0.02, -0.02].forEach(function (y, i) { patch(b, mz, [s * 0.75, 0.05 + y * 6, 0.8], oval(0.006, 0.006, 4), SPOT, 0.003); });
      });
      clay(b, 0, HR[1] * 1.1, 0.12);
    });
    /* ears are their own bones: they flop */
    [[B_EL, 1], [B_ER, -1]].forEach(function (q) {
      part(rig, q[0], V.EARS, function (b) {
        ell(b, [0, 0.035, 0], [0.068, 0.068, 0.034], fur, 8, 4); patch(b, E([0, 0.035, 0], [0.068, 0.068, 0.034]), [0, 0.0, 1], oval(0.042, 0.042, 8), hex('#ffb7a0'), 0.006); patch(b, E([0, 0.035, 0], [0.068, 0.068, 0.034]), [0, 0.2, -1], oval(0.045, 0.045, 7), SPOT);
      });
    });
    /* ---- faces */
    var F = { tiptoe: { ex: 0.42, ey: 0.16, r: 0.036, white: 1, lid: 0.75, tilt: 0.3, look: 0.18, lidCol: hex('#54428f'), lift: 0.012 }, springs: { ex: 0.42, ey: 0.2, r: 0.042, white: 0 }, climber: { ex: 0.36, ey: 0.24, r: 0.046, white: 1, look: 0.35 }, digger: { ex: 0.4, ey: 0.06, r: 0.036, white: 0 }, boss: { ex: 0.4, ey: 0.1, r: 0.042, white: 1, lid: 0.9, tilt: 0.4, look: 0.1, lidCol: fur } }[kind];
    if (kind === 'tiptoe') part(rig, B_HEAD, V.HEADP, function (b) {     /* the burglar mask: a band right round the head and two tails of the knot */
      var m = hex('#54428f'), mr = 1.02, y0 = H.c[1] - HR[1] * 0.12, y1 = H.c[1] + HR[1] * 0.42, prof = [];
      for (var i = 0; i <= 2; i++) { var y = lerp(y0, y1, i / 2), q = sqrt(1 - Math.pow((y - H.c[1]) / HR[1], 2)); prof.push([HR[0] * mr * q + 0.004, y]); }
      b.lathe({ profile: prof, seg: 14, scale: [1, 1, HR[2] / HR[0]], color: m, outline: false });
      sheet(b, 1, 2, function (u, v) { return [0.05 + u * 0.075 + v * 0.1, H.c[1] + 0.05 - v * 0.05 - u * 0.01, -HR[2] - 0.0 - v * 0.13]; }, function () { return 0.01; }, function () { return m; });
      sheet(b, 1, 2, function (u, v) { return [-0.05 - u * 0.075 - v * 0.06, H.c[1] + 0.02 - v * 0.12 + u * 0.01, -HR[2] - 0.0 - v * 0.1]; }, function () { return 0.01; }, function () { return shade(m, 0.85); });
      ell(b, [0, H.c[1] + 0.03, -HR[2] - 0.01], [0.045, 0.04, 0.035], m, 6, 3);
    });
    eyesOn(rig, H, F); mouthOn(rig, mz, kind === 'boss' ? 0.05 : 0.042, -0.42);
    if (kind === 'boss') part(rig, B_HEAD, V.BROW, function (b) { [1, -1].forEach(function (s) { stroke(b, H, [s * 0.4, 0.5, 1], [[-s * 0.055, -0.012], [0, 0.012], [s * 0.06, 0.02]], 0.03, SPOT, 0.008); }); });
    if (kind === 'digger') part(rig, B_HEAD, V.HEADP, function (b) { patch(b, mz, [0, -0.42, 1], [[-0.021, 0.012], [-0.019, -0.026], [0, -0.03], [0.019, -0.026], [0.021, 0.012]], [1.15, 1.12, 1.05], 0.012); stroke(b, mz, [0, -0.42, 1], [[0, 0.01], [0, -0.028]], 0.005, INK, 0.014); });
    /* ---- arms, hands, legs, feet, tail */
    [[B_AL, B_HL, 1], [B_AR, B_HR, -1]].forEach(function (q) {
      part(rig, q[0], V.BODY, function (b) { hoseGeo(b, K.armR, K.armR * 0.92, kind === 'digger' ? shade(fur, 1) : fur); });
      part(rig, q[1], V.BODY, function (b) {
        if (kind === 'climber') {                      /* big sucker gloves */
          var pk = hex('#ff5fa0'); ell(b, [0, 0.02, 0], [0.088, 0.075, 0.062], pk, 8, 4); ell(b, [0.075 * q[2] * -1, -0.01, 0.02], [0.034, 0.045, 0.032], pk, 4, 3);
          b.lathe({ profile: [[0.055, -0.066], [0.07, -0.045], [0.058, -0.022]], seg: 8, color: WHITE });
          var S = E([0, 0.02, 0], [0.088, 0.075, 0.062]); [[0, 0.35, 1], [0, 0.35, -1]].forEach(function (d) { patch(b, S, d, oval(0.04, 0.04, 8), hex('#ffc1dc')); patch(b, S, d, oval(0.02, 0.02, 6), hex('#e23c80'), 0.007); });
        } else if (kind === 'digger') { ell(b, [0, 0.01, 0], [K.hnd, K.hnd * 0.95, K.hnd * 0.8], hex('#8a5a34'), 7, 4); b.lathe({ profile: [[0.052, -0.07], [0.066, -0.055], [0.056, -0.03]], seg: 7, color: hex('#6d4424') }); }
        else ell(b, [0, 0.01, 0], [K.hnd, K.hnd, K.hnd * 0.9], kind === 'boss' ? CREAM : mix(fur, CREAM, 0.55), 7, 4);
      });
    });
    [[B_LL, B_FL, B_CL], [B_LR, B_FR, B_CR]].forEach(function (q) {
      part(rig, q[0], V.FEET, function (b) { hoseGeo(b, K.leg * 1.15, K.leg, shade(fur, 0.95)); });
      part(rig, q[1], V.FEET, function (b) {
        var f = K.foot;
        if (kind === 'springs') { ell(b, [0, 0.005, 0.02], f, RED, 7, 4); patch(b, E([0, 0.005, 0.02], f), [0, 0.15, 1], oval(0.042, 0.026, 8), WHITE, 0.006); b.lathe({ profile: [[0.076, -0.052], [0.078, -0.03]], seg: 7, at: [0, 0, 0.01], color: WHITE }); stroke(b, E([0, 0.005, 0.02], f), [0, 1, 0.3], [[-0.03, 0.01], [0.03, 0.01]], 0.012, WHITE); }
        else ell(b, [0, 0, f[2] * 0.3], f, kind === 'digger' ? hex('#7b4f2c') : mix(fur, CREAM, 0.45), 8, 4);
      });
      if (kind === 'springs') part(rig, q[2], V.FEET, function (b) {     /* the coil hangs from the shoe: y 0 .. -1 */
        var c1 = hex('#eef3fa'), c2 = hex('#6fb6ee'), prof = [[0.05, 0]]; for (var i = 0; i < 2; i++) prof.push([0.08, -0.2 - i * 0.38], [0.042, -0.4 - i * 0.38]);
        b.lathe({ profile: prof.reverse(), seg: 7, colorFn: function (p, n) { return n[1] > 0 ? c1 : c2; } }); b.lathe({ profile: [[0, -1], [0.082, -1], [0.076, -0.76]], seg: 7, color: hex('#4a5a78') });
      });
    });
    part(rig, B_T1, V.BODY, function (b) { hoseGeo(b, 0.036, 0.034, fur); });
    part(rig, B_T2, V.BODY, function (b) { hoseGeo(b, 0.034, 0.03, fur); b.lathe({ profile: [[0.036, 0.35], [0.036, 0.55]], seg: 6, color: SPOT, outline: false }); ell(b, [0, 1.0, 0], [0.043, 0.3, 0.043], SPOT, 6, 3); });
    /* ---- what makes each one himself */
    if (kind === 'climber') part(rig, B_HATT, V.HAT, function (b) {      /* a sink plunger stuck on his head */
      var rb = hex('#e8483f'); b.lathe({ profile: [[0, 0.02], [0.115, -0.015], [0.1, 0.04], [0.022, 0.085]], seg: 8, color: rb }); b.lathe({ profile: [[0.018, 0.07], [0.018, 0.2], [0.026, 0.225], [0, 0.25]], seg: 6, color: hex('#ffd9a0') });
    });
    if (kind === 'springs') part(rig, B_HEAD, V.HAT, function (b) {      /* sweatband with a bolt on it */
      var y0 = H.c[1] + HR[1] * 0.46, y1 = H.c[1] + HR[1] * 0.68, q0 = sqrt(1 - 0.46 * 0.46), q1 = sqrt(1 - 0.68 * 0.68), sb = hex('#2fb9d9');
      b.lathe({ profile: [[HR[0] * q0 * 0.98, y0], [HR[0] * (q0 + q1) / 2 + 0.018, (y0 + y1) / 2], [HR[0] * q1 * 0.98, y1]], seg: 14, scale: [1, 1, HR[2] / HR[0]], color: sb });
      patch(b, E(H.c, [HR[0] + 0.012, HR[1] + 0.012, HR[2] + 0.012]), [0, 0.68, 0.76], [[0.012, 0.034], [-0.024, -0.004], [-0.004, -0.004], [-0.014, -0.034], [0.024, 0.006], [0.004, 0.006]], GOLD2, 0.008);
    });
    if (kind === 'digger') {
      part(rig, B_HATT, V.HAT, function (b) {          /* the yellow hard hat with a lamp */
        var y = hex('#ffd91c'), r = 0.212;
        b.lathe({ profile: [[0, -0.04], [r * 1.27, -0.045], [r * 1.27, -0.018], [r * 1.02, -0.008], [r * 0.94, 0.07], [r * 0.6, 0.15], [0, 0.176]], seg: 12, color: y });
        b.dome({ r: 0.036, h: 0.2, rz: r * 1.03, seg: 8, rings: 3, at: [0, -0.012, 0], color: y }); ell(b, [0, -0.032, r * 1.12], [0.14, 0.014, 0.1], y, 7, 3);
        b.push({ at: [0, 0.058, r * 0.98], rot: [PI / 2 - 0.2, 0, 0] }); b.lathe({ profile: [[0.052, -0.02], [0.05, 0.026], [0.036, 0.03]], seg: 8, color: hex('#5c6478') }); b.lathe({ profile: [[0.038, 0.028], [0, 0.044]], seg: 8, color: [1.15, 1.12, 0.9], outline: false }); b.pop();
        clay(b, -0.05, 0.1, 0.1);
      });
      part(rig, B_CAPE, V.CAPE, function (b) {         /* a little spade on his back */
        rod(b, [0.1, -0.2, 0], [-0.07, 0.14, 0], 0.017, WOOD, 5); b.box({ size: [0.1, 0.035, 0.035], at: [-0.09, 0.17, 0], rot: [0, 0, 0.46], color: RED });
        slab(b, [[-0.062, 0.05], [-0.05, 0.062], [0.05, 0.062], [0.062, 0.05], [0.062, -0.05], [0, -0.1], [-0.062, -0.05]].reverse(), 0.026, 0.008, STEEL, { at: [0.135, -0.27, 0], rot: [0, 0, 0.46] });
      });
    }
    if (kind === 'boss') {
      part(rig, B_HATT, V.HAT, function (b) { crownHat(b, 0.205); });
      part(rig, B_CAPE, V.CAPE, function (b) {         /* royal cape: from the collar, wide at the hem, white trim */
        var rd = hex('#d8323a');
        sheet(b, 5, 3, function (u, v) { var a = (u - 0.5) * lerp(2.3, 2.75, v), r = lerp(0.16, 0.35, Math.pow(v, 0.8)); return [sin(a) * r * 1.06, -v * 0.42 + 0.02, -cos(a) * r * lerp(0.9, 1, v) + 0.02]; }, function () { return 0.012; }, function (u, v, s) { return v > 0.7 || u < 0.001 || u > 0.999 ? WHITE : s === 1 ? rd : shade(rd, 0.8); });
      });
    }
    part(rig, B_HATT, V.CAP, function (b) { showerCap(b, HR[0] * 0.8); });
    part(rig, B_HATT, V.NIGHT, function (b) { nightCap(b, HR[0] * 0.72); });
    part(rig, B_HATT, V.PARTY, function (b) { b.push(kind === 'digger' ? { at: [0, 0.16, 0] } : kind === 'boss' ? { at: [0, 0.07, 0] } : { at: [0.03, -0.012, 0], rot: [0, 0, -0.18] }); partyHat(b, 0.15); b.pop(); });
    var PC = { tiptoe: [hex('#7a63d6'), WHITE], springs: [hex('#2fb9d9'), WHITE], climber: [hex('#ff5fa0'), WHITE], digger: [hex('#ff7a2e'), GOLD2], boss: [hex('#d8323a'), GOLD] }[kind];
    part(rig, B_PROP, V.SHADE, function (b) { parasol(b, PC[0], PC[1]); });
    part(rig, B_PROP, V.CAKE, function (b) { cupcake(b, [0, 0, 0], 1.12, FROST[0], true); });
    part(rig, B_PROP, V.BRUSH, function (b) { rod(b, [0, -0.06, 0], [0, 0.1, 0], 0.015, WOOD, 5); b.box({ size: [0.055, 0.12, 0.035], at: [0, 0.15, 0], color: WOOD }); b.box({ size: [0.045, 0.1, 0.035], at: [0, 0.15, 0.034], color: WHITE }); });
    part(rig, B_GROUND, V.GOO, function (b) { gooBoots(b, K); });
    if (kind === 'digger') part(rig, B_GROUND, V.MOUND, moundGeo);
    if (wind) { part(rig, B_KEY, V.KEY, function (b) { windKey(b); }); tin(rig); }
    return rig;
  }
  function gooBoots(b, K) {
    var h = hex('#ffb01f'), x = K.legX + 0.02;
    [x, -x].forEach(function (q) { b.lathe({ profile: [[0.12, 0.0], [0.075, 0.05], [0.045, 0.12]], seg: 7, at: [q, 0, 0.01], color: h }); });
  }
  function moundGeo(b) {
    var d1 = hex('#8a5a35'), d2 = hex('#a8723f');
    b.lathe({ profile: [[0.4, 0], [0.34, 0.05], [0.24, 0.13], [0.2, 0.15], [0.12, 0.1]], seg: 11, color: d1 });
    [[0.3, 0.06, 0.1, 0.07], [-0.26, 0.07, 0.16, 0.06], [0.1, 0.06, -0.32, 0.075], [-0.2, 0.05, -0.26, 0.055], [0.03, 0.05, 0.36, 0.06], [-0.37, 0.03, -0.05, 0.05], [0.35, 0.03, -0.17, 0.045]].forEach(function (q, i) { b.sphere({ r: q[3] * 1.1, seg: 5, rings: 2, at: [q[0], q[1], q[2]], rot: [i, i, 0], color: i % 2 ? d2 : d1, flat: true }); });
    [[0.3, 0.2], [-0.27, 0.27], [0.02, -0.36]].forEach(function (q, i) { b.cone({ r: 0.02, h: 0.09, seg: 3, at: [q[0], 0.045, q[1] * 0.8], rot: [0.2, 0, 0.3 - i * 0.3], color: hex('#6cbf4b') }); });
  }
  function windKey(b) {                                /* axis = -z, spins round it */
    var g = hex('#dfe6f2'); b.lathe({ profile: [[0.024, -0.02], [0.024, 0.13]], seg: 5, rot: [-PI / 2, 0, 0], color: STEEL });
    [1, -1].forEach(function (s) { b.torus({ R: 0.066, r: 0.025, seg: 7, tube: 3, at: [s * 0.082, 0, -0.14], rot: [PI / 2, 0, 0], color: g }); });
  }
  /* the wind-up toy: painted tin. A hard highlight, cleaner brighter colours */
  function tin(rig) {
    var L = norm([0.45, 0.8, 0.5]);
    rig.parts.forEach(function (P) {
      if (P.bit & (EYES | MOUTHS)) return;
      for (var i = 0; i < P.n; i++) {
        var u = P.idx[i] * 9, d = max(0, P.u[u + 3] * L[0] + P.u[u + 4] * L[1] + P.u[u + 5] * L[2]), h = Math.pow(d, 14) * 0.75, c = i * 3;
        for (var k = 0; k < 3; k++) P.col[c + k] = min(1.25, P.col[c + k] * (0.94 + 0.12 * d) + h * (1.1 - P.col[c + k] * 0.3));
      }
    });
  }

  /* ================================================================ Capy and Sparkle */
  CAST.capy = finish({ body: [0.2, 0.205, 0.185], hip: 0.085, head: [0.225, 0.17, 0.21], arm: 0.17, armR: 0.052, hnd: 0.062, leg: 0.055, legX: 0.1, foot: [0.075, 0.045, 0.1] });
  CAST.sparkle = finish({ body: [0.175, 0.19, 0.16], hip: 0.11, head: [0.215, 0.195, 0.2], arm: 0.18, armR: 0.047, hnd: 0.06, leg: 0.052, legX: 0.085, foot: [0.068, 0.05, 0.08] });
  CAST.capy.neck = 0.31; CAST.capy.top = 0.86;

  function pillowGeo(b, c1, c2, star) {
    sheet(b, 7, 6, function (u, v) { var x = u * 2 - 1, y = v * 2 - 1; return [x * 0.178 * (1 - 0.13 * y * y * x * x), y * 0.142 * (1 - 0.16 * x * x * y * y), 0]; },
      function (u, v) { var x = u * 2 - 1, y = v * 2 - 1; return 0.012 + 0.068 * Math.pow(max(0, (1 - x * x) * (1 - y * y)), 0.45); }, function (u) { return Math.floor(u * 7) % 2 ? c1 : c2; });
    var S = E([0, 0, 0], [0.24, 0.2, 0.08]); [[0, 0, 1], [0, 0, -1]].forEach(function (d) { patch(b, S, d, star ? starPts(0.07, 5) : heartPts(0.052), star ? GOLD : HEART, 0.008); });
  }
  function capy() {
    var K = CAST.capy, rig = newRig('capy'), fur = hex('#c98a4e'), dk = hex('#8d5a32'), lt = hex('#e0a867'), nose = hex('#6b432b'), BR = K.body, BD = E([0, BR[1], 0], BR);
    rig.K = K;
    part(rig, B_BODY, V.BODY, function (b) {           /* a loaf standing on its end: wide, soft, flat-bottomed */
      var S = E([0, 0.165, 0], [0.212, 0.245, 0.192]), pr = [[0, 0]], i; for (i = 0; i <= 8; i++) { var y = i / 8 * 0.4; pr.push([0.212 * sqrt(1 - Math.pow((y - 0.165) / 0.245, 2)), y]); } pr.push([0, 0.41]); b.lathe({ profile: pr, seg: 18, scale: [1, 1, 0.192 / 0.212], color: fur });
      tummy(b, S, [0, -0.12, 1], 0.135, 0.13, 14, 3, lt);
      ell(b, [0, 0.1, -BR[2] * 0.98], [0.035, 0.03, 0.03], dk, 7, 4);
      clay(b, 0, 0.3);
    });
    part(rig, B_BODY, V.BODY, function (b) {           /* the red polka-dot scarf */
      var rd = hex('#e8403e'); b.torus({ R: 0.15, r: 0.052, seg: 14, tube: 5, at: [0, 0.315, 0.005], scale: [1.08, 1, 1], color: rd });
      for (var i = 0; i < 9; i++) { var a = i / 9 * TAU + 0.35, S = E([sin(a) * 0.16, 0.315, 0.005 + cos(a) * 0.15], [0.053, 0.053, 0.053]); patch(b, S, [sin(a), i % 2 ? 0.5 : -0.15, cos(a)], oval(0.017, 0.017, 6), WHITE); }
      ell(b, [0.1, 0.3, 0.165], [0.045, 0.04, 0.035], rd, 7, 5);
      slab(b, roundPoly([[-0.03, 0], [0.03, 0], [0.062, -0.13], [-0.04, -0.13]], 0.02, 1), 0.024, 0.008, rd, { at: [0.115, 0.295, 0.185], rot: [-0.12, 0.35, 0.2] });
    });
    /* the head: a long blunt loaf, very big soft muzzle */
    var H = E([0, 0.155, -0.03], [0.215, 0.165, 0.2], 2.8), M = E([0, 0.108, 0.15], [0.185, 0.122, 0.175], 2.7);
    part(rig, B_HEAD, V.HEADP, function (b) {
      blob(b, H, 18, 12, fur); blob(b, M, 16, 10, function (p) { return mix(fur, lt, 0.8 * ease((p[2] + 0.02) / 0.2)); });
      patch(b, M, [0, 0.62, 1], oval(0.088, 0.046, 14), nose, 0.004); patch(b, M, [0, 0.8, 0.86], oval(0.05, 0.012, 8), mix(nose, WHITE, 0.25), 0.007);
      [1, -1].forEach(function (s) { patch(b, M, [s * 0.24, 0.56, 1], oval(0.017, 0.013, 8, 0, 0, s * 0.5), INK, 0.008); patch(b, M, [s * 0.98, -0.1, 0.42], oval(0.036, 0.026, 9), BLUSH, 0.005); });
      clay(b, -0.02, 0.2, 0.12);
    });
    [[B_EL, 1], [B_ER, -1]].forEach(function (q) { part(rig, q[0], V.EARS, function (b) { ell(b, [0, 0.014, 0], [0.043, 0.04, 0.03], fur, 9, 5); ell(b, [0, 0.014, 0.014], [0.026, 0.024, 0.019], dk, 7, 4, { outline: false }); }); });
    /* eyes sit high on the front of the loaf; Capy's normal look is half asleep */
    eyesOn(rig, H, { ex: 0.5, ey: 0.5, r: 0.047, lid: 1.25, tilt: -0.3, lidW: 0.3, gy: -0.25, lidCol: fur, lift: 0.004 });
    mouthOn(rig, M, 0.05, -0.3, { plain: 1 });
    /* the orange */
    part(rig, B_HATT, V.HAT, function (b) {
      var S = E([0, 0.075, 0], [0.088, 0.08, 0.088]); ell(b, S.c, S.r, hex('#ff9a24'), 12, 8); patch(b, S, [0.45, 0.6, 0.6], oval(0.022, 0.016, 6, 0, 0, 0.6), hex('#ffd08a')); rod(b, [0, 0.145, 0], [0.008, 0.18, 0], 0.01, WOOD2, 5);
      ell(b, [0.045, 0.172, 0.01], [0.048, 0.01, 0.024], hex('#5fc155'), 8, 4, { rot: [0.2, 0.3, 0.35] });
    });
    limbs(rig, K, fur, dk, dk);
    heroHats(rig, 0.17, true);
    part(rig, B_PIL, V.PILLOW, function (b) { pillowGeo(b, hex('#7fc4ff'), WHITE, false); });
    return rig;
  }
  function limbs(rig, K, fur, hnd, foot) {
    [[B_AL, B_HL], [B_AR, B_HR]].forEach(function (q) { part(rig, q[0], V.BODY, function (b) { hoseGeo(b, K.armR, K.armR * 0.95, fur, 8); }); part(rig, q[1], V.BODY, function (b) { ell(b, [0, 0.008, 0], [K.hnd, K.hnd * 0.95, K.hnd * 0.9], hnd, 9, 6); }); });
    [[B_LL, B_FL], [B_LR, B_FR]].forEach(function (q) { part(rig, q[0], V.FEET, function (b) { hoseGeo(b, K.leg * 1.1, K.leg, shade(fur, 0.95), 8); }); part(rig, q[1], V.FEET, function (b) { ell(b, [0, 0, K.foot[2] * 0.3], K.foot, foot, 9, 6); }); });
    part(rig, B_GROUND, V.GOO, function (b) { gooBoots(b, K); });
  }
  function heroHats(rig, r, flat) {
    var up = flat ? 0.012 : 0;
    part(rig, B_HATT, V.CROWN, function (b) { b.push({ at: [0, up, 0] }); crownHat(b, r * 0.95, hex('#7a4fd0')); b.pop(); });
    part(rig, B_HATT, V.WIZARD, function (b) { b.push({ at: [0, up, 0] }); wizardHat(b, r * 0.9); b.pop(); });
    part(rig, B_HATT, V.PIRATE, function (b) { b.push({ at: [0, up, 0] }); pirateHat(b, r * 0.95); b.pop(); });
    part(rig, B_HATT, V.PARTY, function (b) { b.push({ at: [0, up, 0] }); partyHat(b, r); b.pop(); });
    part(rig, B_HATT, V.NIGHT, function (b) { nightCap(b, r * 0.95); });
    part(rig, B_HATT, V.CAP, function (b) { showerCap(b, r * 1.02); });
  }
  function sparkle() {
    var K = CAST.sparkle, rig = newRig('sparkle'), wh = hex('#fffaff'), pk = hex('#ffd3e6'), hoof = hex('#c9a8f5'), BR = K.body, BD = E([0, BR[1], 0], BR), HR = K.head, H = E([0, HR[1] * 0.88, 0], HR), i;
    rig.K = K;
    part(rig, B_BODY, V.BODY, function (b) {
      ell(b, BD.c, BR, wh, 14, 9); patch(b, BD, [0, -0.02, 1], starPts(0.06, 5), GOLD, 0.006);
      b.torus({ R: 0.105, r: 0.032, seg: 12, tube: 4, at: [0, BR[1] * 1.78, 0], color: hex('#ff7ac0') }); ell(b, [0, BR[1] * 1.72, 0.13], [0.032, 0.032, 0.026], GOLD, 7, 5);
      b.recolor(function (p, n, c) { var t = ease(p[1] / 0.25); return [c[0] * lerp(0.86, 1, t), c[1] * lerp(0.82, 1, t), c[2] * lerp(0.96, 1, t)]; });
    });
    var mz = E([0, H.c[1] - 0.062, HR[2] * 0.72], [0.125, 0.092, 0.115]);
    part(rig, B_HEAD, V.HEADP, function (b) {
      ell(b, H.c, HR, wh, 16, 10); ell(b, mz.c, mz.r, pk, 12, 7);
      [1, -1].forEach(function (s) { patch(b, mz, [s * 0.36, 0.35, 0.9], oval(0.011, 0.015, 6), hex('#c26f9c'), 0.004); patch(b, H, [s * 0.78, -0.16, 0.7], oval(0.036, 0.024, 8), BLUSH, 0.005); });
      /* the gold spiral horn */
      var prof = [[0.05, 0]], n = 7; for (var i = 1; i <= n; i++) prof.push([0.05 * (1 - i / (n + 0.8)) * (i % 2 ? 1.12 : 0.86), i / n * 0.2]); prof.push([0, 0.225]);
      b.lathe({ profile: prof, seg: 9, at: [0, H.c[1] + HR[1] * 0.86, 0.075], rot: [0.32, 0, 0], colorFn: function (p) { return Math.floor(p[1] / 0.0286 + 0.02) % 2 ? GOLD2 : GOLD; } });
    });
    part(rig, B_HEAD, V.HEADP, function (b) {          /* fat rainbow mane: over the top and down the back, two locks at the side */
      for (var i = 0; i < 6; i++) { var a = 0.02 + i * 0.46, y = cos(a), z = -sin(a); ell(b, [(i % 2 ? -1 : 1) * 0.022, H.c[1] + y * HR[1] * 0.96, z * HR[2] * 0.98 - 0.012], [0.095 - i * 0.004, 0.066, 0.082], RAINBOW[i], 8, 5, { rot: [-a, 0, 0] }); }
      ell(b, [0.105, H.c[1] + 0.165, 0.092], [0.05, 0.036, 0.075], RAINBOW[0], 8, 5, { rot: [0.5, 0.5, -0.5] }); ell(b, [-0.2, H.c[1] + 0.02, -0.07], [0.045, 0.11, 0.055], RAINBOW[2], 8, 5, { rot: [0.25, 0, -0.12] }); ell(b, [-0.185, H.c[1] - 0.09, -0.09], [0.042, 0.095, 0.05], RAINBOW[4], 8, 5, { rot: [0.35, 0, 0.1] });
    });
    [[B_EL, 1], [B_ER, -1]].forEach(function (q) { part(rig, q[0], V.EARS, function (b) { b.cone({ r: 0.05, h: 0.13, seg: 8, at: [0, 0.055, 0], scale: [1, 1, 0.7], color: wh }); b.cone({ r: 0.028, h: 0.08, seg: 6, at: [0, 0.045, 0.018], scale: [1, 1, 0.6], color: hex('#ff9dc4'), outline: false }); }); });
    eyesOn(rig, H, { ex: 0.44, ey: 0.14, r: 0.043, ink: hex('#3a2457') });
    part(rig, B_HEAD, V.OPEN, function (b) { [1, -1].forEach(function (s) { stroke(b, H, [s * 0.44, 0.14, 1], [[s * 0.04, 0.03], [s * 0.066, 0.052]], 0.014, hex('#3a2457'), 0.007); stroke(b, H, [s * 0.44, 0.14, 1], [[s * 0.043, 0.012], [s * 0.074, 0.02]], 0.013, hex('#3a2457'), 0.007); }); });
    mouthOn(rig, mz, 0.034, -0.4);
    limbs(rig, K, wh, hoof, hoof);
    part(rig, B_T1, V.BODY, function (b) { [[0, 0.05, RAINBOW[0]], [0.052, 0, RAINBOW[2]], [-0.052, 0, RAINBOW[4]]].forEach(function (q) { b.lathe({ profile: [[0.02, 0], [0.045, 0.35], [0.05, 0.7], [0.036, 1], [0, 1.02]], seg: 7, at: [q[0] * 0.5, 0, q[1] * 0.4], rot: [0, 0, -q[0] * 2.2], color: q[2] }); }); });
    heroHats(rig, 0.15, false);
    part(rig, B_PIL, V.PILLOW, function (b) { pillowGeo(b, hex('#ffb3da'), WHITE, true); });
    return rig;
  }

  /* ================================================================ poses
   * P = numbers the bones are built from; an act writes a target pose, the instance chases it (rate p.k), so acts blend by themselves. */
  var DEF = { x: 0, y: 0, z: 0, rp: 0, rw: 0, rr: 0, rc: 0.38, sq: 1, wd: 1, zd: 1, by: 0, bz: 0, bp: 0, bw: 0, br: 0, bs: 1, hp: -0.1, hw: 0, hr: 0, hu: 0, hs: 1,
    la: 0.25, lo: 0.42, ll: 1, ra: 0.25, ro: 0.42, rl: 1, lx: 0, ly: 0, lz: 0, lp: 0, rx: 0, ry: 0, rz: 0, rt: 0, t1: -1.0, t2: 0.75, tw: 0, tl: 1, er: 0, cp: 0.12, co: 1, gy: 1,
    px: 0, py: 0, pz: 0, pp: 0, pw: 0, pr: 0 };
  var KEYS = Object.keys(DEF), NK = KEYS.length;
  var p = {};                                          /* the target being written */
  function reset() { for (var i = 0; i < NK; i++) p[KEYS[i]] = DEF[KEYS[i]]; p.k = 18; }
  var mask = 0;
  function face(eyes, mouth) { mask = (mask & ~(EYES | MOUTHS)) | eyes | mouth; }
  function arms(a, o, l) { p.la = p.ra = a; p.lo = p.ro = o; p.ll = p.rl = l == null ? 1 : l; }
  function feet(x, y, z, tilt) { p.lx = p.rx = x; p.ly = p.ry = y; p.lz = p.rz = z; p.lp = p.rt = tilt || 0; }
  /* a plain walk: phase f, stride s, lift h */
  function stride(f, s, h) { var c = cos(f), q = sin(f); p.lz = q * s; p.rz = -q * s; p.ly = max(0, c) * h; p.ry = max(0, -c) * h; p.lp = -c * 0.35 * (c > 0 ? 1 : 0.4); p.rt = c * 0.35 * (c < 0 ? 1 : 0.4); }
  function bump(t, a, b) { return t <= a || t >= b ? 0 : sin((t - a) / (b - a) * PI); }

  var MOVES = {
    wait: function (c) {
      var t = c.t;
      p.sq = 1 + 0.018 * sin(t * 2.6); p.hw = 0.5 * sin(t * 0.9) * (sin(t * 0.37) > -0.3 ? 1 : 0.2); p.tw = 0.35 * sin(t * 2.1);
      if (c.kind === 'springs') { var h = abs(sin(t * 4.2)); p.y = h * 0.05; p.co = 0.72 + h * 0.5; p.sq = 0.97 + h * 0.05; arms(0.5, 0.7); }
      else if (c.kind === 'climber') { var q = t % 3.2; if (q < 1.7) { p.ra = 2.05; p.ro = -0.32; p.rl = 0.6; p.hw = -0.25; p.hr = 0.2 + 0.12 * sin(t * 9); p.hp = 0.1; face(V.HAPPY, V.LAUGH); } else arms(0.1, 0.5); }   /* licks his glove */
      else if (c.kind === 'boss') drum(t * 7.5);
      else if (c.kind === 'tiptoe') { arms(1.55, 0.12, 0.72); p.bp = 0.14; }
    },
    walk: function (c) {
      var f = c.ph, s = sin(f), k = c.kind, t = c.t;
      if (k === 'tiptoe') {                            /* sneak: high knees, held steps, up on the toes, paws curled, looking about */
        var g = f + 0.55 * sin(2 * f); stride(g, 0.105, 0.115); p.lp = max(p.lp, 0) + 0.75; p.rt = max(p.rt, 0) + 0.75; p.ly += 0.045; p.ry += 0.045;
        p.by = 0.055 + 0.035 * abs(cos(g)); p.bp = 0.26; p.hp = -0.34; p.hw = 0.55 * sin(f * 0.5); arms(1.75, 0.1, 0.72); p.la += 0.25 * sin(g); p.ra -= 0.25 * sin(g); p.br = 0.08 * sin(g); p.t1 = -0.75; p.t2 = 0.9; p.tw = 0.3 * sin(f * 0.5);
      } else if (k === 'springs') {                    /* boing, boing: both feet together */
        var h = abs(sin(f * 0.5)), d = 1 - h; p.y = 0.17 * h; p.co = 0.42 + 0.95 * h; p.sq = 0.9 + 0.2 * h; arms(0.35 + 0.9 * h, 0.55 + 0.6 * h); p.bp = 0.1; p.hp = -0.18 + 0.15 * d; feet(0, 0, 0.02 * h, 0.15 * h); p.er = 0.5 * d; p.t1 = -1.2 + 0.7 * h; p.k = 26;
      } else if (k === 'climber') {                    /* a loose lope, long arms swinging */
        stride(f, 0.1, 0.06); p.la = 0.1 - s * 0.95; p.ra = 0.1 + s * 0.95; p.lo = p.ro = 0.3; p.br = 0.1 * s; p.bw = 0.25 * s; p.bp = 0.2; p.hp = -0.26; p.hw = -0.2 * s; p.by = 0.02 * abs(cos(f));
      } else if (k === 'digger') {                     /* a busy waddle */
        stride(f, 0.075, 0.05); p.br = 0.17 * cos(f); p.hr = -0.12 * cos(f); p.by = 0.02 * abs(s); arms(0.7, 0.55, 0.9); p.la += 0.5 * s; p.ra -= 0.5 * s; p.hp = -0.12;
      } else if (k === 'boss') {                       /* stomp, stomp, drumming on his belly */
        stride(f, 0.09, 0.075); p.br = 0.11 * cos(f); p.bp = -0.1; p.hp = -0.05; p.hr = -0.07 * cos(f); p.sq = 1 - 0.045 * Math.pow(abs(s), 6); drum(f * 2); p.cp = 0.3 + 0.12 * s;
      } else heroWalk(c);
      if (c.love) love(c); else if (c.cake) carry(c);
    },
    door: function (c) {                               /* knock knock; the Boss kicks */
      var t = c.a, q = (t * 2.1) % 1;
      if (c.kind === 'boss') { var w = q < 0.55 ? ease(q / 0.55) : 1 - ease((q - 0.55) / 0.12), hit = q > 0.55 ? 1 - ease((q - 0.62) / 0.3) : 0; p.bp = -0.16 - 0.14 * hit; p.rz = -0.12 * w * (q < 0.55 ? 1 : 0) + 0.26 * hit; p.ry = 0.1 * w + 0.17 * hit; p.rt = -0.7 * hit; arms(0.4, 0.9); p.br = -0.12; face(V.OPEN, V.TEETH); p.k = 34; p.cp = 0.5; }
      else { p.ra = 1.75 + 0.45 * max(0, sin(t * 19)) * (t % 1 < 0.62 ? 1 : 0); p.ro = -0.05; p.rl = 0.95; p.la = 0.15; p.hw = 0.35; p.hr = 0.22; p.bz = 0.03; p.bp = 0.12; p.k = 40; face(V.OPEN, V.SMILE); }
    },
    push: function (c) {                               /* shoving with everything he has, feet slipping */
      var f = c.a * 17, j = 0.012 * sin(c.a * 31); p.bp = 0.62; p.bz = -0.02; p.hp = -0.45 + j * 3; arms(1.05, 0.12, 1.05); p.lz = -0.13 + 0.09 * sin(f); p.rz = -0.13 - 0.09 * sin(f); p.ly = max(0, cos(f)) * 0.045; p.ry = max(0, -cos(f)) * 0.045; p.lp = p.rt = 0.5; p.x = j; p.sq = 0.95 + 0.04 * sin(c.a * 9); p.t1 = -1.7; p.t2 = 0.2; face(c.a % 0.9 < 0.6 ? V.CLOSED : V.WIDE, V.TEETH); p.k = 30;
    },
    squeeze: function (c) { var w = sin(c.a * 13); p.wd = 0.62; p.zd = 1.1; p.sq = 1.17 + 0.04 * w; p.br = 0.12 * w; p.hr = -0.2 * w; arms(2.7 + 0.2 * w, 0.05); stride(c.a * 13, 0.05, 0.04); face(V.CLOSED, V.TEETH); p.er = 0.6; },
    clamber: function (c) {                            /* spread on the wall, hand over hand */
      var f = c.a * (c.kind === 'climber' ? 13 : 9), s = sin(f), q = max(0, s), r = max(0, -s);
      p.z = 0.02; p.bp = 0.1; p.hp = -0.5; p.la = 2.45 + 0.42 * s; p.ra = 2.45 - 0.42 * s; p.lo = p.ro = 0.42; p.ll = 0.95 + 0.2 * q; p.rl = 0.95 + 0.2 * r; p.br = 0.13 * s; p.lx = p.rx = 0.05; p.lz = p.rz = 0.05; p.ly = 0.03 + 0.12 * r; p.ry = 0.03 + 0.12 * q; p.lp = p.rt = -0.7; p.t1 = -1.9; p.t2 = 0.4; p.tw = 0.4 * s;
      face(c.kind === 'climber' ? V.HAPPY : V.OPEN, c.kind === 'climber' ? V.SMILE : V.TEETH); p.k = 28;
    },
    drop: function (c) { p.sq = 1.1; arms(2.6 + 0.15 * sin(c.a * 30), 0.5); feet(0.03, 0.05, 0.03, 0.4); p.hp = 0.1; p.er = -0.7; p.t1 = 0.2; p.t2 = 0.1; p.co = 1.3; face(V.WIDE, V.OH); p.k = 30; },
    float: function (c) {                              /* parasol: delighted with himself */
      var w = sin(c.t * 2.4); mask |= V.SHADE; p.ra = 3.0; p.ro = 0.12; p.rl = 1.0; p.rr = 0.13 * w; p.la = 0.6; p.lo = 0.9 + 0.15 * w; feet(0.0, 0.03, 0.04, 0.55); p.lz = 0.07 * w; p.rz = -0.07 * w; p.hr = -0.13 * w; p.hp = -0.16; p.t1 = -1.2; p.tw = 0.4 * w; p.co = 1.12; face(V.HAPPY, V.SMILE);
    },
    jump: function (c) {
      var u = c.u; if (u < 0.22) { var q = ease(u / 0.22); p.co = lerp(1, 0.3, q); p.y = -0.02 * q; p.sq = lerp(1, 0.82, q); arms(-0.7, 0.5); face(V.OPEN, V.TEETH); } else { p.co = 1.45; p.sq = 1.14; arms(2.7, 0.45); feet(0.0, 0, 0.03, 0.3); p.er = -0.5; face(V.HAPPY, V.LAUGH); }
      p.hp = -0.3; p.k = 34;
    },
    dig: function (c) {                                /* dives in, tunnels as a hat on a mound, pops out */
      var a = c.a, L = c.L, out = L - a;
      if (a < 0.4) { var q = ease(a / 0.4); p.rp = 1.35 * ease(a / 0.18) * (1 - ease((a - 0.24) / 0.16)); p.y = 0.12 * bump(a, 0, 0.2) - 0.52 * ease((a - 0.1) / 0.3); arms(2.7, 0.2); p.k = 45; face(V.CLOSED, V.TEETH); if (q > 0.4) mask |= V.MOUND; }
      else if (out < 0.24) { var o = ease(1 - out / 0.24); p.y = -0.52 * (1 - o) + 0.1 * bump(o, 0.4, 1); arms(2.8, 0.5); p.sq = 1 + 0.2 * (1 - o); mask |= V.MOUND; face(V.HAPPY, V.LAUGH); p.k = 45; }
      else { p.y = -0.47 + 0.02 * sin(a * 24); p.hr = 0.14 * sin(a * 17); p.hw = 0.12 * sin(a * 11); p.x = 0.018 * sin(a * 37); mask = (mask | V.MOUND) & ~(V.BODY | V.FEET); p.gy = 1 + 0.12 * sin(a * 24); p.k = 40; face(V.OPEN, V.SMILE); }
      if (c.kind !== 'digger') mask &= ~V.MOUND;
    },
    fly: function (c) {                                /* arms like windmills, legs running in the air, one big somersault on long flights */
      var a = c.a, f = a * 21; if (c.L > 0.6) p.rp = TAU * ease(c.u * 1.08) * 0.96; else p.rp = -0.35 * sin(c.u * PI);
      p.la = 1.6 + 1.5 * sin(f); p.ra = 1.6 + 1.5 * cos(f); p.lo = 0.6 + 0.4 * cos(f * 0.9); p.ro = 0.6 + 0.4 * sin(f * 0.9); p.ll = p.rl = 1.15; p.lz = 0.13 * sin(f); p.rz = -0.13 * sin(f); p.ly = 0.06 + 0.05 * cos(f); p.ry = 0.06 - 0.05 * cos(f); p.lp = 0.5; p.rt = 0.5; p.lx = p.rx = 0.04; p.sq = 1.05; p.hr = 0.16 * sin(f * 0.7); p.er = 0.6 * sin(f); p.t1 = -0.8 + 0.6 * sin(f); p.tw = 0.8 * cos(f); p.co = 1.35; p.cp = 0.9;
      p.k = 60; face(V.WIDE, V.OH);
    },
    land: function (c) {                               /* splat, wobble, stars in his eyes */
      var a = c.a, r = ring(a, 26, 7); p.sq = 1 - 0.42 * r; p.wd = p.zd = 1; feet(0.05, 0, 0, 0); arms(0.7 + r, 1.25); p.hr = 0.2 * sin(a * 15) * Math.exp(-a * 2); p.hu = -0.02 * r; p.er = 0.8 * r; p.co = 1 - 0.55 * r; p.t1 = -1.5; p.k = 60; face(V.DIZZY, a < 0.25 ? V.OH : V.SMILE);
    },
    stuck: function (c) {                              /* pull... pull... STREEETCH... snap */
      var T = 0.85, q = (c.a % T) / T, e = q < 0.72 ? ease(q / 0.72) : 0, r = q >= 0.72 ? ring((q - 0.72) * T, 30, 9) : 0; mask |= V.GOO;
      p.sq = 1 + 0.42 * e * e + (r ? -0.2 * r : 0); arms(2.75 - 0.2 * (1 - e), 0.28 + 0.1 * sin(c.a * 26) * e, 1.0 + 0.15 * e); p.hp = -0.3 * e; p.br = 0.09 * sin(c.a * 11) * e; p.hr = -0.1 * sin(c.a * 11); p.er = 0.6 * e; p.lp = p.rt = 0.5 * e; p.ly = p.ry = 0.045 * e; p.t1 = -1.4 + 0.8 * e; p.k = 40;
      face(q < 0.72 ? V.CLOSED : V.WIDE, q < 0.72 ? V.TEETH : V.OH);
    },
    bathe: function (c) {                              /* shower cap, eyes shut, scrubbing his back and singing */
      var t = c.t, w = sin(t * 3.1); mask = (mask & ~(V.FEET | V.HAT)) | V.CAP | V.BRUSH; if (c.kind === 'boss') p.sq = 0.95; p.y = -c.K.hip + 0.14; p.ra = 2.3 + 0.35 * sin(t * 10); p.ro = 0.25; p.rl = 0.95; p.la = 0.95; p.lo = 0.95 + 0.1 * w; p.hr = 0.16 * w; p.br = 0.05 * w; p.hp = -0.2; p.t1 = -0.3; p.t2 = 0.3; p.k = 24; p.cp = 0; mask &= ~V.EARS;
      face(V.CLOSED, t % 1.6 < 0.9 ? V.LAUGH : V.OH);
    },
    hop: function (c) {                                /* TOOT: hands clapped on his bottom */
      p.sq = 1.12; arms(-0.62, 0.12, 0.9); p.bp = 0.12; p.hp = -0.22; p.hw = 0.5 * sin(c.a * 9); feet(0.0, 0.03, 0.02, 0.6); p.lz = 0.06; p.rz = -0.06; p.t1 = 0.0; p.t2 = 0.2; p.er = -0.8; p.k = 40; p.co = 1.3; face(V.WIDE, V.OH);
    },
    slide: function (c) {                              /* soap: leaning back, one leg up, arms rowing */
      var f = c.a * 14; p.bp = -0.38; p.rr = 0.1 * sin(f * 0.6); p.lz = 0.16; p.ly = 0.1 + 0.03 * sin(f); p.lp = -0.7; p.rz = 0.1; p.rt = -0.15; p.la = 1.6 + 1.0 * sin(f); p.ra = 1.6 + 1.0 * cos(f); p.lo = p.ro = 0.9; p.hp = 0.12; p.t1 = -0.5 + 0.4 * sin(f); p.k = 40; p.cp = -0.1; face(V.WIDE, V.LAUGH);
    },
    sink: function (c) {                               /* the floor has gone: runs on air, looks down, then whoop */
      var a = c.a; if (a < 0.3) { stride(a * 45, 0.1, 0.06); p.hp = 0.4; arms(1.0, 1.0); p.la += 0.4 * sin(a * 40); p.ra -= 0.4 * sin(a * 40); face(V.WIDE, V.SMILE); } else { p.sq = 1.24; p.wd = p.zd = 0.94; arms(3.0, 0.16, 1.15); feet(-0.03, 0, 0, 0.6); p.hp = -0.2; p.er = -0.9; p.t1 = 0.4; p.t2 = 0; face(V.WIDE, V.OH); }
      p.k = 40;
    },
    pipe: function (c) {                               /* slurped in head first */
      var u = ease(c.u), s = 1 - 0.9 * ease((u - 0.25) / 0.7); p.rp = 1.35 * ease(u * 3); p.sq = (1 + 0.55 * bump(u, 0, 0.8)) * lerp(1, s, 0.6); p.wd = p.zd = s; p.z = 0.3 * u; p.y = 0.12 * ease(u * 3); arms(2.9, 0.08, 1.1); p.k = 60; face(V.WIDE, V.OH);
    },
    grab: function (c) {                               /* on tiptoe, paws paddling at the cake */
      var f = c.a * 15, e = ease(c.a * 4); p.by = 0.05 * e; feet(0, 0.04 * e, 0, 0.8 * e); p.bp = 0.2; p.hp = -0.35; p.la = 2.05 + 0.4 * sin(f); p.ra = 2.05 - 0.4 * sin(f); p.lo = p.ro = 0.12; p.ll = p.rl = 1.15; p.sq = 1.05 + 0.03 * sin(f); p.tw = 0.8 * sin(c.a * 16); p.k = 30; face(V.HEART, V.LAUGH);
    },
    sleep: function (c) { lie(c); },
    giggle: function (c) {                             /* paws on his mouth, shoulders shaking */
      var f = c.a * 26, w = sin(c.a * 6); p.sq = 1 + 0.045 * sin(f); p.by = 0.012 * sin(f); arms(2.05, -0.16, 0.86); p.lo = p.ro = -0.2; p.hr = 0.15 * w; p.hp = 0.06; p.bp = 0.12 + 0.05 * w; p.br = 0.07 * w; p.t1 = -0.8; p.tw = 0.8 * w; p.k = 40; face(V.HAPPY, c.kind === 'boss' ? V.LAUGH : V.LAUGH);
    },
    run: function (c) {                                /* home! legs a blur, arms streaming behind */
      var f = c.ph; stride(f, 0.15, 0.1); p.by = 0.03 * abs(sin(f)); p.bp = 0.34; p.hp = -0.42; arms(-1.15, 0.5, 1.05); p.la += 0.22 * sin(f * 2); p.ra -= 0.22 * sin(f * 2); p.lo = p.ro = 0.55; p.t1 = -1.8 + 0.25 * sin(f * 2); p.t2 = 0.1; p.er = 0.8; p.cp = 1.1; p.k = 32; p.co = 0.85 + 0.35 * abs(cos(f)); face(V.HAPPY, V.LAUGH); if (c.cake) carry(c);
    },
    trip: function (c) {                               /* over his own tail, flat on his face, sits up seeing stars */
      var u = c.u; p.k = 40;
      if (u < 0.22) { p.rp = 0.9 * u / 0.22; arms(1.6 + 1.4 * sin(c.a * 24), 0.8); p.ra = 1.6 + 1.4 * cos(c.a * 24); p.lz = -0.16; p.ly = 0.08; p.tw = 0.3; p.t1 = 0.9; p.t2 = 1.2; p.tl = 1.3; face(V.WIDE, V.OH); }
      else if (u < 0.62) { var e = ease((u - 0.22) / 0.1), r = ring((u - 0.3) * c.L, 24, 8); p.rp = lerp(0.9, 1.5, e); p.rc = 0.14; p.y = 0.03; p.sq = 1; p.zd = 1 - 0.2 * max(0, r); arms(2.7, 0.8); p.lz = p.rz = -0.02; p.lp = p.rt = 1.0; p.lx = p.rx = 0.03; p.rz = -0.08 * abs(sin(c.a * 12)); p.t1 = -0.4 + 0.5 * sin(c.a * 9); face(V.CLOSED, V.OH); }
      else { p.y = -c.K.hip + 0.07; p.lz = p.rz = 0.2; p.ly = p.ry = 0.03; p.lx = p.rx = 0.05; p.lp = p.rt = -1.0; arms(0.3, 0.6); p.hr = 0.26 * sin(c.a * 6); p.hw = 0.2 * cos(c.a * 6); p.ra = 2.6; p.ro = 0.1; p.rl = 0.9; face(V.DIZZY, V.SMILE); }
    },
    refuse: function (c) {                             /* taps his nose, wags a finger: "not this time" */
      var a = c.a; p.ra = 2.0; p.ro = -0.34 + 0.06 * sin(a * 20); p.rl = 0.82; p.la = 0.9; p.lo = 1.1; p.ll = 0.6; p.hr = 0.18; p.hw = 0.25 * sin(a * 7); p.hp = -0.15; p.bp = -0.1; p.tw = 0.6 * sin(a * 6); p.k = 26; if (c.u > 0.62) { p.y = 0.04; feet(0.02, 0.05, 0.08, 0.3); p.lz = 0.1; p.rz = -0.06; } face(c.a % 0.8 < 0.55 ? V.HAPPY : V.OPEN, V.SMILE);
    },
    /* ---- heroes only */
    idle: function (c) { var t = c.t, b = sin(t * 1.7); p.sq = 1 + 0.02 * b; p.hr = 0.05 * sin(t * 0.8); p.hw = 0.22 * sin(t * 0.5); p.er = 0.7 * Math.pow(max(0, sin(t * 1.1)), 24); p.la = 0.35; p.lo = 0.3; tuck(c, 0.004 * b); p.hp = -0.04 + 0.02 * b; },
    fall: function (c) { p.sq = 1.08; arms(2.4 + 0.3 * sin(c.a * 22), 0.7); feet(0.02, 0.04, 0.02, 0.4); p.er = -0.7; carryPillow(c, 0.3); p.k = 26; face(c.kind === 'capy' ? V.OPEN : V.HAPPY, V.SMILE); },
    nap: function (c) { lie(c); },
    bubble: function (c) {                             /* sits in a soap bubble, perfectly calm */
      var w = sin(c.t * 2); p.y = 0.12 + 0.02 * w; p.lz = p.rz = 0.13; p.lx = p.rx = 0.0; p.ly = p.ry = 0.06; p.lp = p.rt = -0.5; p.by = -0.015; p.rr = 0.07 * w; hug(c); p.hp = -0.12; face(V.CLOSED, V.SMILE);
    },
    swing: function (c) { heroWalk(c); }
  };
  function drum(f) { p.la = 0.95 + 0.42 * max(0, sin(f)); p.ra = 0.95 + 0.42 * max(0, -sin(f)); p.lo = p.ro = 0.22; p.ll = p.rl = 1.05; p.bs = 1 + 0.03 * abs(cos(f)); }
  function love(c) { var w = sin(c.t * 9); arms(1.65, 0.12, 1.05); p.la += 0.12 * w; p.ra -= 0.12 * w; p.hr = 0.16 * sin(c.t * 5); p.hw = 0; p.hp = -0.3; p.by += 0.02 * abs(w); p.tw = 0.7 * w; face(V.HEART, V.LAUGH); }
  function carry(c) { mask |= V.CAKE; if (c.kind === 'climber') mask &= ~V.HAT; arms(2.85, 0.42, c.kind === 'climber' ? 0.95 : 1.4); p.hp = -0.12; p.hw *= 0.4; face(V.HAPPY, V.LAUGH); }
  function hug(c) { p.la = 0.95; p.lo = -0.12; p.ll = 0.95; p.ra = 0.95; p.ro = -0.12; p.rl = 0.95; p.px = 0; p.py = 0.08; p.pz = c.K.body[2] + 0.07; p.pp = -0.12; p.pw = 0; p.pr = 0.1; }
  /* tucked under the right arm */
  function tuck(c, w) { p.ra = 0.7; p.ro = 0.5; p.rl = 1.0; p.px = -c.K.body[0] - 0.055; p.py = 0.1 + (w || 0); p.pz = 0.09; p.pp = -0.1; p.pw = -0.62; p.pr = 0.16; }
  /* pillow held out in the right hand */
  function carryPillow(c, up) { p.px = -0.3; p.py = 0.22 + up * 0.5; p.pz = 0.06; p.pp = 0; p.pw = -0.35; p.pr = 0.5 + up; }
  function heroWalk(c) {
    var f = c.ph, s = sin(f); stride(f, 0.095, 0.06); p.br = 0.09 * cos(f); p.hr = -0.07 * cos(f); p.by = 0.022 * abs(s); p.bp = 0.1; p.hp = -0.1 + 0.03 * cos(2 * f); p.er = 0.25 * abs(s); p.la = 0.25 - 0.7 * s; p.lo = 0.4; tuck(c, 0.014 * cos(2 * f)); p.pr += 0.08 * s; p.t1 = -1.3 + 0.2 * s; p.tw = 0.3 * s;
  }
  /* asleep. On a bed: on his back, head on the pillow. On the lawn: curled up like a loaf */
  function lie(c) {
    var t = c.t, b = sin(t * 1.9); mask = (mask & ~V.HAT) | V.NIGHT; if (mask & (V.CROWN | V.WIZARD | V.PIRATE | V.PARTY)) mask &= ~V.NIGHT;
    face(V.CLOSED, t % 3.3 < 1.5 ? V.OH : V.SMILE);
    if (c.bed) {
      p.rp = -PI / 2; p.rc = 0; p.y = c.K.body[2] * 0.55 + 0.3; p.z = 0.34; p.hp = 0.16; p.hr = 0.05 * b; p.zd = 1 + 0.03 * b; arms(0.55, 0.32, 0.95); feet(0.01, 0, 0, -0.3); p.cp = -0.05; p.t1 = -2.6; p.t2 = 0; p.tl = 0.3; mask &= ~(V.PILLOW | V.FEET); p.k = 14;
    } else { p.y = -c.K.hip + 0.04; p.bp = 0.5; p.sq = 0.92 + 0.025 * b; p.lz = p.rz = 0.13; p.lx = p.rx = 0.04; p.ly = p.ry = 0.02; p.hp = 0.18; p.hr = 0.16; arms(1.0, 0.1, 0.9); p.px = 0.0; p.py = 0.08; p.pz = c.K.body[2] + 0.1; p.pp = -0.75; p.pr = 0; }
  }

  /* ---------------------------------------------------------------- bones from numbers */
  var ROOT = new Float32Array(12), BODY = new Float32Array(12), C = {};
  function build(I, K, q) {
    var B = I.B, sq = q.sq, w = q.wd / sqrt(sq), d = q.zd / sqrt(sq);
    put(ROOT, null, q.x, q.y + q.rc, q.z, q.rp, q.rw, q.rr, 1, 1, 1);
    /* shift the pivot down and squash about the feet */
    xp(va, ROOT, 0, -q.rc, 0); for (var i = 0; i < 3; i++) { ROOT[i] *= w; ROOT[3 + i] *= sq; ROOT[6 + i] *= d; ROOT[9 + i] = va[i]; }
    put(BODY, ROOT, 0, K.hip + q.by, q.bz, q.bp, q.bw, q.br, 1, 1, 1);
    put(B[B_BODY], BODY, 0, 0, 0, 0, 0, 0, q.bs, 1, q.bs);
    var H = put(B[B_HEAD], BODY, 0, K.neck - K.head[1] * 0.12 + q.hu, K.neckZ || 0.012, q.hp, q.hw, q.hr, q.hs, q.hs, q.hs);
    /* heads keep most of their shape when the body squashes */
    var hx = K.head[0], hy = K.head[1], ear = K === CAST.capy;
    put(B[B_EL], H, ear ? 0.16 : hx * 0.66, ear ? 0.275 : hy * 1.48, ear ? -0.12 : -0.035, -q.er * 0.5, 0.25, -0.42 - q.er * 0.55, 1, 1, 1);
    put(B[B_ER], H, ear ? -0.16 : -hx * 0.66, ear ? 0.275 : hy * 1.48, ear ? -0.12 : -0.035, -q.er * 0.5, -0.25, 0.42 + q.er * 0.55, 1, 1, 1);
    if (B[B_HATT]) put(B[B_HATT], H, 0, ear ? 0.3 : hy * 1.72, ear ? -0.03 : -0.02, ear ? 0 : K === CAST.digger ? -0.2 : -0.1, 0, 0, 1, 1, 1);
    arm(B[B_AL], B[B_HL], K, 1, q.la, q.lo, q.ll, vb); arm(B[B_AR], B[B_HR], K, -1, q.ra, q.ro, q.rl, vc);
    leg(B, K, 1, q.lx, q.ly, q.lz, q.lp, B_LL, B_FL, B_CL, q.co); leg(B, K, -1, q.rx, q.ry, q.rz, q.rt, B_LR, B_FR, B_CR, q.co);
    if (B[B_T1]) { var T = put(B[B_T1], BODY, 0, K.tailY, -K.tailZ, q.t1, q.tw, 0, 1, 0.17 * q.tl, 1); if (I.rig.hasT2) put(B[B_T2], T, 0, 0.96, 0, 0, 0, 0, 1, 1, 1), bend(B[B_T2], T, q.t2, q.tw * 0.6, 0.17 * q.tl); }
    if (B[B_PROP]) { if (mask & V.CAKE) put(B[B_PROP], H, 0, K.cakeY || hy * 1.8, K === CAST.boss ? 0.0 : 0.02, 0.08, 0, 0, 1.5, 1.5, 1.5); else put(B[B_PROP], null, vc[0], vc[1], vc[2], mask & V.BRUSH ? -2.2 : 0, 0, q.rr * 0.5 + (mask & V.BRUSH ? 0.3 : 0), 1, 1, 1); }
    if (B[B_GROUND]) put(B[B_GROUND], null, mask & V.MOUND ? q.x : 0, 0, 0, 0, 0, 0, 1, q.gy, 1);
    if (B[B_KEY]) put(B[B_KEY], BODY, 0, K.body[1] * 1.38, -K.body[2] * (K === CAST.boss ? 1.15 : 0.9), 0, 0, C.t * 5, 1.15, 1.15, 1.15);
    if (B[B_CAPE]) { if (K === CAST.digger) put(B[B_CAPE], BODY, 0, K.body[1] * 1.15, -K.body[2] * 1.12, 0.12, PI, 0, 1, 1, 1); else put(B[B_CAPE], BODY, 0, K.body[1] * 1.78, 0, -q.cp * -0.35, 0, 0, 1, 1, 1); }
    if (B[B_PIL]) put(B[B_PIL], BODY, q.px, q.py, q.pz, q.pp, q.pw, q.pr, 1.05, 1.05, 1.05);
  }
  function bend(M, T, a, yaw, len) { /* second tail piece: from the end of the first, turned by a */
    var l = sqrt(T[3] * T[3] + T[4] * T[4] + T[5] * T[5]) || 1, ux = T[3] / l, uy = T[4] / l, uz = T[5] / l, x = M[9], y = M[10], z = M[11], c = cos(a), s = sin(a);
    var n0 = T[0], n1 = T[1], n2 = T[2], nl = sqrt(n0 * n0 + n1 * n1 + n2 * n2) || 1; n0 /= nl; n1 /= nl; n2 /= nl;
    /* rotate u about n (the sideways axis) */
    var k0 = n1 * uz - n2 * uy, k1 = n2 * ux - n0 * uz, k2 = n0 * uy - n1 * ux, vx = ux * c + k0 * s + n0 * yaw * 0.5, vy = uy * c + k1 * s + n1 * yaw * 0.5, vz = uz * c + k2 * s + n2 * yaw * 0.5; l = sqrt(vx * vx + vy * vy + vz * vz) || 1;
    va[0] = x; va[1] = y; va[2] = z; TV[0] = x + vx / l * len; TV[1] = y + vy / l * len; TV[2] = z + vz / l * len; hose(M, va, TV, len);
  }
  var TV = [0, 0, 0], HV = [0, 0, 0];
  function arm(A, Hd, K, s, a, o, l, out) {
    xp(va, BODY, s * K.shX * 0.92, K.shY, 0); var L = K.arm * l, co = cos(o);
    xp(out, BODY, s * (K.shX * 0.92 + sin(o) * L), K.shY - cos(a) * co * L, sin(a) * co * L);
    hose(A, va, out, K.arm); hand(Hd, A, out, 1);
  }
  function leg(B, K, s, x, y, z, tilt, bl, bf, bc, co) {
    var spring = !!B[bc] && K === CAST.springs, fy = spring ? K.footY * co : K.footY;
    xp(va, BODY, s * K.legX * 0.85, 0.05, 0); xp(HV, ROOT, s * (K.legX + x), fy + y, z); hose(B[bl], va, HV, K.hip);
    var F = put(B[bf], ROOT, s * (K.legX + x), fy + y, z, tilt, s * 0.12, 0, 1, 1, 1);
    if (spring) put(B[bc], F, 0, -0.045, 0.01, -tilt * 0.6, 0, 0, 1, max(0.02, fy - 0.045 + (co > 1 ? 0.02 : 0)), 1);
  }

  /* ---------------------------------------------------------------- instances */
  var RIGS = {}, slots = new Map(), pool = [], seq = 0, clock = 0, crowd = 0, crowdNow = 0, crowdT = -1, flip = 0;
  function rigOf(name) {
    if (!RIGS[name]) {
      var w = /-windup$/.test(name), k = name.replace('-windup', '');
      RIGS[name] = k === 'capy' ? capy() : k === 'sparkle' ? sparkle() : CAST[k] ? cheetah(k, w) : toyRig(name);
      RIGS[name].hasT2 = RIGS[name].parts.some(function (P) { return P.bone === B_T2; });
    }
    return RIGS[name];
  }
  function inst(G, key, name) {
    var I = slots.get(key);
    if (I && I.rig.name === name) { I.used = ++seq; return I; }
    if (I) { slots.delete(key); pool.push(I); I = null; }
    if (slots.size > 40) { var old = null, ok = null; slots.forEach(function (v, k) { if (!old || v.used < old.used) { old = v; ok = k; } }); slots.delete(ok); pool.push(old); }
    for (var i = 0; i < pool.length; i++) if (pool[i].rig.name === name) { I = pool.splice(i, 1)[0]; break; }
    if (!I) { if (pool.length > 24) { var d = pool.shift(); if (G.freeMesh) G.freeMesh(d.mesh); } I = new Inst(G, rigOf(name)); }
    I.fresh = true; I.used = ++seq; I.key = key; slots.set(key, I);
    return I;
  }
  var OPT = { tint: null, alpha: 1, outline: true, outlineColor: null, flash: 0 }, MM = new Float32Array(16);
  function place(x, y, z, yaw, s) { var c = cos(yaw), d = sin(yaw), M = MM; M[0] = c * s; M[1] = 0; M[2] = -d * s; M[3] = 0; M[4] = 0; M[5] = s; M[6] = 0; M[7] = 0; M[8] = d * s; M[9] = 0; M[10] = c * s; M[11] = 0; M[12] = x; M[13] = y; M[14] = z; M[15] = 1; return M; }
  function opt(tint, o) { OPT.tint = tint || null; OPT.alpha = o && o.alpha != null ? o.alpha : 1; OPT.outline = o && o.outline != null ? o.outline : true; OPT.outlineColor = o && o.outlineColor || null; OPT.flash = o && o.flash || 0; return OPT; }
  function setClock(t) { if (t == null) return; if (t !== clock) { crowd = crowdNow; crowdNow = 0; flip ^= 1; } clock = t; }

  function actor(G, name, kind, who, pose, hero) {
    var K = CAST[kind], key = hero ? (kind === 'capy' ? 'H0' : 'H1') : who.uid != null ? who.uid : pose.key != null ? pose.key : 'r0';
    if (pose.key != null) key = pose.key;
    var I = inst(G, key, name), t = pose.time || 0, dt = pose.dt == null ? 1 / 60 : pose.dt; setClock(t); crowdNow++;
    var act = who.act || (hero ? 'idle' : 'wait'), dx = pose.x - I.lx, dz = pose.z - I.lz, far = dx * dx + dz * dz > 4 || abs(pose.y - I.ly) > 5;
    if (!I.p) { I.p = {}; I.fresh = true; }
    if (far) I.fresh = true;
    /* walking feet follow the ground really covered; if nothing moves (a picture) they use the normal speed */
    var sp = SF.RAIDERS && SF.RAIDERS[kind] ? SF.RAIDERS[kind].speed : 3.2, v = dt > 0 && !I.fresh ? sqrt(dx * dx + dz * dz) / dt : 0; if (v < 0.15) v = who.still ? 0 : sp; v = min(v, 5);
    var step = { tiptoe: 5.6, springs: 4.6, climber: 6, digger: 8.5, boss: 6.8, capy: 5.2, sparkle: 5.2 }[kind];
    I.ph += v * dt * (act === 'run' ? step * 0.95 : step); if (pose.phase != null) I.ph = pose.phase;
    I.lx = pose.x; I.lz = pose.z; I.ly = pose.y;
    reset();
    C.kind = kind; C.K = K; C.t = t + (typeof key === 'number' ? (key * 1.7) % 9 : 0); C.a = who.actT || 0; C.L = who.actLen || 1; C.u = sat(C.a / C.L); C.ph = I.ph; C.love = who.wants != null && !who.cake && who.going !== 'home'; C.cake = !!who.cake; C.hero = hero; C.bed = pose.bed != null ? pose.bed : lieOn(who, pose);
    mask = V.BODY | V.FEET | V.HEADP | V.EARS | V.OPEN | V.SMILE | V.BROW | V.HAT | (hero ? V.PILLOW : 0);
    var hat = pose.hat; if (hat === 'party') mask |= V.PARTY; else if (hero && hat === 'crown') mask |= V.CROWN; else if (hero && hat === 'wizard') mask |= V.WIZARD; else if (hero && hat === 'pirate') mask |= V.PIRATE;
    if (hero && hat && hat !== 'none' && (mask & (V.PARTY | V.CROWN | V.WIZARD | V.PIRATE))) mask &= ~V.HAT;
    if (kind === 'climber' && hat === 'party') mask &= ~V.HAT;
    if (kind === 'tiptoe') p.tw = 0;
    if (hero && (act === 'walk' || act === 'swing')) heroWalk(C); else (MOVES[act] || MOVES.wait)(C);
    if (hero) heroExtras(C, who, act);
    if (hero && act === 'bathe' && kind === 'capy' && !hat) mask = (mask & ~V.CAP) | V.HAT | V.EARS;    /* an orange on your head IS a shower cap */
    if (!hero && act === 'bathe') mask &= ~V.PARTY; if (act === 'sleep') mask &= ~V.PARTY;
    /* blink */
    if ((mask & V.OPEN) && ((C.t * 0.31 + (kind.length * 0.13)) % 1) < 0.035) mask = (mask & ~V.OPEN) | V.CLOSED;
    if (!(mask & V.OPEN)) mask &= ~V.BROW;
    if (mask & (V.CAP | V.NIGHT)) mask &= ~V.HAT; if (mask & V.SHADE) mask &= kind === 'climber' ? ~(V.PARTY | V.HAT) : ~V.PARTY;             /* the parasol covers it */
    if ((mask & V.BODY) && !(mask & (V.SHADE | V.MOUND | V.GOO))) mask |= V.KEY; if ((mask & V.BODY) && !C.bed) mask |= V.CAPE;                             /* budget: no key under a parasol, in a mound or in honey */
    if (mask & (V.MOUND | V.CAKE)) mask &= ~V.PARTY;
    if (kind === 'digger' && (mask & V.HAT)) mask &= ~V.EARS;                                        /* tucked under the hard hat */
    /* chase the target */
    var q = I.p, k = I.fresh || pose.snap ? 1 : 1 - Math.exp(-p.k * min(dt, 0.1)), i, kk;
    if (act !== I.act && (act === 'fly' || I.act === 'fly' || I.act === 'pipe')) q.rp = SF.wrapAngle ? SF.wrapAngle(q.rp || 0) : 0;
    for (i = 0; i < NK; i++) { kk = KEYS[i]; q[kk] = k === 1 || q[kk] == null ? p[kk] : q[kk] + (p[kk] - q[kk]) * k; }
    var same = I.act === act && I.mask === mask && !I.fresh; I.act = act;
    var skip = same && crowd > CROWD && !hero && ((typeof key === 'number' ? key : 0) & 1) === flip && pose.phase == null;
    if (!skip) { build(I, K, q); I.skin(G, mask); }
    I.fresh = false;
    var yaw = C.bed && (act === 'sleep' || act === 'nap') ? PI / 2 : pose.heading || 0;
    G.draw(I.mesh, place(pose.x, pose.y, pose.z, yaw, pose.scale || 1), opt(pose.tint, pose));
    if (hero && act === 'bubble') bubble(G, pose, t);
    return I;
  }
  /* is there a bed under him? The sim gives raiders .toy; a hero naps on a bed whenever the sim says nap for heroTime (short) */
  function lieOn(who, pose) { return who.act === 'sleep' ? true : who.act === 'nap' ? !(who.lawn || pose.lawn || who.idle) && (who.toy != null || (who.actLen > 0 && who.actLen < 60)) : false; }
  function heroExtras(c, h, act) {
    var s = h.swingT, sw = act === 'swing' ? c.a : s != null && s >= 0 && s < X.SWING ? s : -1;
    if (sw >= 0 && act !== 'nap' && act !== 'bathe' && act !== 'bubble') {              /* pillow spin: all the way round, pillow stretched out, a wobble to finish */
      var u = sat(sw / X.SWING), e = u < 0.12 ? -0.25 * ease(u / 0.12) : -0.25 + (TAU + 0.25) * ease((u - 0.12) / 0.75), o = bump(u, 0.0, 1);
      p.rw = u >= 0.9 ? 0 : e; p.bp = 0.05; p.ra = 1.5; p.ro = 0.95; p.rl = 1.35; p.la = 1.1; p.lo = 1.2; p.px = -0.44; p.py = 0.26; p.pz = 0.02; p.pw = 0; p.pr = PI / 2; p.pp = 0.15; p.sq = 1 - 0.1 * o; p.by = 0.04 * o; p.er = 0.8; p.t1 = -1.6; p.k = 200;
      face(V.HAPPY, V.LAUGH);
    } else if (act === 'fly' || act === 'drop' || act === 'hop' || act === 'slide' || act === 'sink' || act === 'stuck' || act === 'jump' || act === 'land' || act === 'pipe') carryPillow(c, act === 'hop' ? 0.1 : 0.35);
    if (act === 'hop') { p.sq = 1.1; arms(1.4, 0.8); carryPillow(c, 0.2); face(V.HAPPY, V.SMILE); feet(0.02, 0.05, 0.04, 0.4); p.er = -0.6; p.bp = 0; p.hw = 0; }
    if (act === 'bathe') { mask &= ~(V.PILLOW); p.ra = 0.9; p.ro = 0.85; p.la = 0.9; p.lo = 0.85; p.y = -c.K.hip + 0.12; face(V.CLOSED, V.SMILE); p.hp = -0.18; }
    if (act === 'nap' && c.bed) mask &= ~V.PILLOW;
    if (c.kind === 'capy' && act === 'fly') face(V.HAPPY, V.LAUGH);
  }
  X.raider = function (G, r, pose) { return actor(G, r.windup ? r.kind + '-windup' : r.kind, r.kind, r, pose, false); };
  X.hero = function (G, h, pose) { var k = h.who === 'sparkle' ? 'sparkle' : 'capy'; return actor(G, k, k, h, pose, true); };
  X.top = function (kind, act) { var K = CAST[kind] || CAST.tiptoe, t = K.top + (kind === 'climber' ? 0.22 : kind === 'digger' ? 0.16 : kind === 'boss' ? 0.2 : 0.08); return act === 'dig' ? 0.35 : act === 'float' ? 1.45 : act === 'sleep' ? 0.75 : act === 'bathe' ? t : t; };
  X.shadowR = { tiptoe: 0.27, springs: 0.28, climber: 0.27, digger: 0.31, boss: 0.38, capy: 0.33, sparkle: 0.3 };

  /* ================================================================ pieces and toys
   * A toy = list of [bone, bit, geometry(b, col, variant)] and an anim(B, k, time) that moves the bones. */
  var ORANGE = hex('#ff9440'), GREEN = hex('#58c96d'), NAVY = hex('#3f4a7d'), TEAL = hex('#35c0b0');
  function id12(M) { M.fill(0); M[0] = M[4] = M[8] = 1; return M; }
  function tileCol(o, d) { return o && o.col || d; }
  function petals(b, c, r, col, eye2) { for (var i = 0; i < 5; i++) { var a = i / 5 * TAU; b.sphere({ r: r * 0.66, seg: 7, rings: 3, at: [c[0] + sin(a) * r * 0.78, c[1], c[2] + cos(a) * r * 0.78], scale: [1, 0.6, 1], color: col }); } b.sphere({ r: r * 0.56, seg: 7, rings: 4, at: [c[0], c[1] + r * 0.2, c[2]], color: eye2, outline: false }); }
  function matDome(b, R, seg, rings, col) { var pr = []; for (var i = rings; i >= 0; i--) { var r = R * i / rings; pr.push([r, 1 - (r * r) / (R * R)]); } b.lathe({ profile: pr, seg: seg, color: col, outline: false }); }
  var SYMBOL = [function (s) { return starPts(s, 5); }, function (s) { return heartPts(s * 0.85); }, function (s) { var o = []; for (var i = 0; i <= 6; i++) { var a = -1.9 + i / 6 * 3.8; o.push([-cos(a) * s, sin(a) * s]); } for (i = 5; i >= 1; i--) { a = -1.9 + i / 6 * 3.8; o.push([-cos(a) * s * 0.62 + s * 0.42, sin(a) * s * 0.82]); } return o; }];

  var TOYS = {
    /* ---- plain building parts */
    block: { col: SF.COLORS ? SF.COLORS[2] : RED, parts: function (c) { return [[0, 0, function (b) { b.roundBox({ size: [1, 1, 1], r: 0.14, seg: 2, at: [0, 0.5, 0], color: c }); clay(b, 0, 0.8, 0.1); }]]; } },
    roof: { col: SF.COLORS ? SF.COLORS[4] : GREEN, parts: function (c) { return [[0, 0, function (b) {
      rbox(b, [0, 0.14, 0], [1, 0.28, 1], 0.1, hex('#f6ead2')); for (var i = 0; i < 4; i++) for (var j = 0; j < 4 - (i % 2); j++) { var s = 1.06 - i * 0.2; rbox(b, [(j - (3 - (i % 2)) / 2) * s / 4 * 1.0, 0.34 + i * 0.17, 0], [s / 4 + 0.03, 0.2, s], 0.07, i % 2 ? shade(c, 0.9) : c); }
    }]]; } },
    rug: { col: SF.COLORS ? SF.COLORS[7] : PINK, parts: function (c) { return [[0, 0, function (b) {
      slab(b, roundPoly([[-0.47, -0.34], [0.47, -0.34], [0.47, 0.34], [-0.47, 0.34]], 0.1, 2), 0.07, 0.02, c, { rot: [-PI / 2, 0, 0], at: [0, 0.035, 0] });
      [[-0.3, WHITE], [0.3, WHITE]].forEach(function (q) { b.box({ size: [0.08, 0.004, 0.64], at: [q[0], 0.073, 0], color: q[1], outline: false }); }); b.prism({ shape: heartPts(0.16).map(function (q) { return [q[1], q[0]]; }), h: 0.006, at: [0, 0.073, 0], color: WHITE, outline: false });
      for (var i = 0; i < 6; i++) [1, -1].forEach(function (s) { rbox(b, [s * 0.485, 0.03, (i - 2.5) * 0.115], [0.09, 0.045, 0.05], 0.02, WHITE); });
    }]]; } },
    ramp: { col: SF.COLORS ? SF.COLORS[1] : ORANGE, parts: function (c) { return [[0, 0, function (b) {
      slab(b, roundPoly([[-0.495, 0.0, 0], [0.495, 0.0, 0.05], [0.495, 0.995, 0.1], [0.4, 0.995, 0.1], [-0.495, 0.11, 0.04]], 0.05, 2), 0.985, 0.045, c);
      var a = Math.atan2(0.895, 0.895), dk = shade(c, 0.82); for (var i = 0; i < 4; i++) { var t = 0.14 + i * 0.235, x = lerp(-0.495, 0.4, t), y = lerp(0.1, 0.995, t); rbox(b, [x - 0.01, y + 0.008, 0], [0.09, 0.05, 0.74], 0.022, dk, { rot: [0, 0, a] }); }
      clay(b, 0, 0.6, 0.1);
    }]]; } },
    fence: { col: SF.COLORS ? SF.COLORS[0] : CREAM, parts: function (c, v) { return [[0, 0, function (b) {
      var m = v || 5, dk = shade(c, 0.86);
      function picket(x, z, h) { b.lathe({ profile: [[0, 0], [0.062, 0], [0.062, 0], [0.066, h - 0.07], [0.04, h - 0.02], [0, h]], seg: 6, at: [x, 0, z], color: c }); }
      picket(0, 0, 0.5);
      for (var d = 0; d < 4; d++) if (m & (1 << d)) { var q = SF.DIRS[d]; picket(q[0] * 0.3, q[1] * 0.3, 0.44); [0.15, 0.31].forEach(function (y) { rbox(b, [q[0] * 0.25, y, q[1] * 0.25], [q[0] ? 0.51 : 0.055, 0.065, q[1] ? 0.51 : 0.055], 0.022, dk); }); }
      clay(b, 0, 0.35, 0.12);
    }]]; } },
    window: { col: SF.COLORS ? SF.COLORS[0] : CREAM, parts: function (c, v) { return [[0, 0, function (b) {
      var fr = shade(c, 0.97), lit = [1.3, 1.08, 0.58], bar = v ? hex('#a8703c') : hex('#fffdf4');
      rbox(b, [0, 0.12, 0], [0.99, 0.24, 0.99], 0.09, fr); rbox(b, [0, 0.89, 0], [0.99, 0.22, 0.99], 0.09, fr);
      [1, -1].forEach(function (x) { [1, -1].forEach(function (z) { rbox(b, [x * 0.405, 0.5, z * 0.405], [0.17, 0.8, 0.17], 0.06, fr); }); });
      if (v) b.box({ size: [0.62, 0.56, 0.62], at: [0, 0.5, 0], color: lit, outline: false });
      for (var d = 0; d < 4; d++) { var q = SF.DIRS[d], w = d % 2; b.box({ size: [w ? 0.05 : 0.045, 0.56, w ? 0.045 : 0.05], at: [q[0] * 0.43, 0.51, q[1] * 0.43], color: bar, outline: false }); b.box({ size: [w ? 0.66 : 0.045, 0.05, w ? 0.045 : 0.66], at: [q[0] * 0.43, 0.51, q[1] * 0.43], color: bar, outline: false }); rbox(b, [q[0] * 0.47, 0.235, q[1] * 0.47], [w ? 0.74 : 0.07, 0.055, w ? 0.07 : 0.74], 0.022, bar); }
      if (!v) { b.lathe({ profile: [[0, 0.24], [0.07, 0.24], [0.1, 0.38], [0.1, 0.38], [0, 0.37]], seg: 8, color: hex('#ea7a4a') }); [[0, 0.5, 0, RED], [0.09, 0.45, 0.05, GOLD], [-0.08, 0.46, -0.04, PINK]].forEach(function (f) { ell(b, [f[0], f[1], f[2]], [0.06, 0.055, 0.06], f[3], 7, 4); }); ell(b, [0, 0.4, 0], [0.12, 0.05, 0.12], GREEN, 7, 4, { outline: false }); }
      clay(b, 0, 0.6, 0.08);
    }]]; } },
    door: { col: SF.COLORS ? SF.COLORS[5] : SKY, parts: function (c) { var leaf = hex('#c98548'); return [[0, 0, function (b) {
      rbox(b, [0, 0.445, 0.425], [0.6, 0.89, 0.15], 0.055, c); rbox(b, [0, 0.445, -0.425], [0.6, 0.89, 0.15], 0.055, c); rbox(b, [0, 0.915, 0], [0.62, 0.17, 1.0], 0.07, c); rbox(b, [0, 0.015, 0], [0.56, 0.03, 0.74], 0.01, shade(c, 0.8), { outline: false });
      /* what says "door" from above: a striped awning past the wall on both sides, and a mat on the lawn */
      var bold = max(c[0], c[1], c[2]) - min(c[0], c[1], c[2]) > 0.3 ? c : hex('#ef5f63');
      [1, -1].forEach(function (s) { for (var i = 0; i < 5; i++) b.box({ size: [0.4, 0.055, 0.2], at: [s * 0.5, 0.925, (i - 2) * 0.196], rot: [0, 0, -s * 0.42], color: i & 1 ? WHITE : bold }); b.box({ size: [0.34, 0.03, 0.62], at: [s * 0.7, 0.018, 0], color: bold, outline: false }); b.box({ size: [0.22, 0.034, 0.48], at: [s * 0.7, 0.02, 0], color: hex('#ffe9a8'), outline: false }); });
      clay(b, 0, 0.7, 0.1);
    }], [1, 0, function (b) {                          /* the leaf hangs on its hinge at z 0 and reaches to z 0.68 */
      slab(b, roundPoly([[0.0, 0.0, 0.03], [0.685, 0.0, 0.03], [0.685, 0.8, 0.16], [0, 0.8, 0.16]], 0.05, 3), 0.1, 0.028, leaf, { rot: [0, -PI / 2, 0], at: [0, 0.025, 0] });
      [1, -1].forEach(function (s) { b.prism({ shape: heartPts(0.115).map(function (q) { return [q[0], q[1]]; }), h: 0.02, at: [s * 0.05, 0.56, 0.343], rot: [0, 0, -PI / 2], color: hex('#ffe9a8'), outline: false, mat: null }); [0.2, 0.485].forEach(function (z) { b.box({ size: [0.012, 0.26, 0.018], at: [s * 0.05, 0.2, z], color: shade(leaf, 0.72), outline: false }); }); b.sphere({ r: 0.075, seg: 8, rings: 6, at: [s * 0.1, 0.38, 0.56], color: GOLD }); });
      clay(b, 0, 0.6, 0.1);
    }]]; }, anim: function (B, k) { var a = k <= 0 || k >= 1 ? 0 : k < 0.12 ? ease(k / 0.12) : k < 0.55 ? 1 + 0.08 * ring((k - 0.12) * 3, 16, 5) : 1 - ease((k - 0.55) / 0.2) + 0.16 * ring((k - 0.75) * 5 - 0.3, 14, 5) * (k > 0.75 ? sin((k - 0.75) * 60) : 0); put(B[1], null, 0, 0, -0.343, 0, 1.75 * a, 0, 1, 1, 1); } },
    /* ---- decor */
    flowers: { col: SF.COLORS ? SF.COLORS[2] : RED, parts: function (c, v) { var st = hex('#4fb053'), set = [c, mix(c, WHITE, 0.45), WHITE]; return [[0, 0, function (b) {
      for (var i = 0; i < 7; i++) { var a = i / 7 * TAU; ell(b, [sin(a) * 0.17, 0.035, cos(a) * 0.17], [0.05, 0.03, 0.13], i % 2 ? st : hex('#69c95f'), 6, 4, { rot: [-0.35, a, 0] }); }
    }]].concat([[-0.17, 0.31, 0.12, 0.125, 0], [0.19, 0.27, 0.02, 0.115, 1], [-0.04, 0.24, -0.22, 0.1, 2], [0.07, 0.15, 0.27, 0.085, 1]].map(function (f, i) { return [i + 1, 0, function (b) { fine(b, 0.6, function () { rod(b, [0, 0, 0], [0, f[1] - 0.02, 0], 0.02, st, 5); petals(b, [0, f[1], 0], f[3], set[f[4]], f[4] === 2 ? hex('#ffb52e') : GOLD2); }); }]; })); },
      anim: function (B, k, t) { for (var i = 0; i < 4; i++) put(B[i + 1], null, [-0.17, 0.19, -0.04, 0.07][i], 0, [0.12, 0.02, -0.22, 0.27][i], 0.1 * sin(t * 1.9 + i * 1.7) + [0.15, 0, -0.2, 0.3][i], 0, 0.12 * sin(t * 1.6 + i * 2.1) - [-0.2, 0.2, 0, 0.1][i], 1, 1, 1); } },
    lantern: { parts: function (c) { return [[0, 0, function (b) {
      b.lathe({ profile: [[0, 0], [0.15, 0], [0.15, 0.03], [0.09, 0.07], [0.04, 0.09], [0.035, 0.36], [0.1, 0.38], [0.1, 0.42], [0, 0.43]], seg: 8, color: hex('#8d5a3a') });
      b.lathe({ profile: [[0, 0.4], [0.11, 0.41], [0.19, 0.5], [0.195, 0.58], [0.13, 0.68], [0, 0.69]], seg: 12, color: [1.32, 1.08, 0.55] });
      b.lathe({ profile: [[0, 0.665], [0.145, 0.665], [0.145, 0.685], [0.09, 0.745], [0.03, 0.775], [0, 0.78]], seg: 8, color: RED }); b.sphere({ r: 0.03, seg: 6, rings: 4, at: [0, 0.8, 0], color: GOLD });
    }]]; }, anim: function (B, k, t) { put(B[0], null, 0, 0, 0, 0.02 * sin(t * 1.3), 0, 0.02 * sin(t * 1.7), 1, 1, 1); } },
    flag: { col: SF.COLORS ? SF.COLORS[2] : RED, parts: function (c, v) { var L = [[0, 0, function (b) {
      b.lathe({ profile: [[0, 0], [0.13, 0], [0.13, 0.03], [0.05, 0.075], [0.026, 0.09], [0.024, 0.95]], seg: 7, color: hex('#f5ead8') }); b.sphere({ r: 0.045, seg: 7, rings: 5, at: [0, 0.955, 0], color: GOLD });
    }]]; for (var i = 0; i < 4; i++) (function (i) { L.push([i + 1, 0, function (b) {
      var w = 0.115; b.box({ size: [w + 0.006, 0.36, 0.022], at: [w / 2, 0, 0], color: i % 2 ? mix(c, WHITE, 0.1) : c });
      if (i === 1 || i === 2) [1, -1].forEach(function (s) { var g = { p: [], n: [] }, full = v === 3 ? null : SYMBOL[(v || 0) % 3](0.105), x0 = (i === 1 ? w : 0), shp = v === 3 ? [oval(0.055, 0.045, 8, 0, -0.03), oval(0.02, 0.026, 6, -0.055, 0.035), oval(0.02, 0.028, 6, 0, 0.058), oval(0.02, 0.026, 6, 0.055, 0.035)] : v === 4 ? [[[-0.045, -0.09], [0.045, -0.09], [0.065, 0], [-0.065, 0]], oval(0.08, 0.05, 10, 0, 0.025), oval(0.028, 0.028, 6, 0, 0.085)] : [full];
        shp.forEach(function (poly) { var q = poly.map(function (e) { return [i === 1 ? min(e[0], 0) : max(e[0], 0), e[1]]; }), cx = 0, cy = 0; q.forEach(function (e) { cx += e[0] / q.length; cy += e[1] / q.length; }); for (var j = 0; j < q.length; j++) { var n = [0, 0, s], P = function (e) { return { p: [x0 + e[0], e[1], s * 0.0125], n: n }; }; tri(g, P([cx, cy]), P(q[j]), P(q[(j + 1) % q.length])); } }); b._emit(g, { color: WHITE, outline: false }); });
    }]); })(i); return L; }, anim: function (B, k, t) { var x = 0.02, z = 0; for (var i = 0; i < 4; i++) { var a = (0.2 + i * 0.12) * sin(t * 3.4 - i * 1.0 + 0.6); put(B[i + 1], null, x, 0.735, z, 0, a, 0, 1, 1, 1); x += cos(a) * 0.115; z -= sin(a) * 0.115; } } },
    /* ---- toys */
    tramp: { parts: function () { var fr = hex('#3fa9f5'); return [[0, 0, function (b) {
      b.torus({ R: 0.405, r: 0.062, seg: 16, tube: 6, at: [0, 0.2, 0], color: fr });
      for (var i = 0; i < 4; i++) { var a = i / 4 * TAU + PI / 4; rod(b, [sin(a) * 0.4, 0.2, cos(a) * 0.4], [sin(a) * 0.43, 0.02, cos(a) * 0.43], 0.034, WHITE, 6); ell(b, [sin(a) * 0.43, 0.022, cos(a) * 0.43], [0.05, 0.025, 0.05], NAVY, 6, 4); }
      for (i = 0; i < 8; i++) { var q = i / 8 * TAU; patch(b, E([sin(q) * 0.405, 0.2, cos(q) * 0.405], [0.062, 0.062, 0.062]), [0, 1, 0.001], oval(0.032, 0.032, 6), WHITE); }
    }], [1, 0, function (b) { matDome(b, 0.36, 16, 4, NAVY); }], [2, 0, function (b) {            /* big arrow: this way you fly */
      b.prism({ shape: [[-0.2, -0.075], [0.03, -0.075], [0.03, -0.18], [0.25, 0], [0.03, 0.18], [0.03, 0.075], [-0.2, 0.075]], h: 0.02, color: GOLD });
    }]]; }, anim: function (B, k) { var d = 0; if (k > 0 && k < 1) d = k < 0.1 ? -0.17 * ease(k / 0.1) : 0.22 * ring((k - 0.1) * 1.6 - 0.06, 30, 4.5); put(B[1], null, 0, 0.2, 0, 0, 0, 0, 1, abs(d) < 0.004 ? 0.004 : d, 1); put(B[2], null, 0, 0.218 + d * 0.86, 0, 0, 0, 0, 1 - abs(d) * 0.5, 1, 1 - abs(d) * 0.5); } },
    bath: { parts: function () { var tub = hex('#fdfbff'), out = hex('#ff9fc8'); return [[0, 0, function (b) {
      b.lathe({ profile: [[0, 0.07], [0.24, 0.07], [0.37, 0.16], [0.415, 0.3], [0.42, 0.4]], seg: 16, scale: [1.06, 1, 0.94], color: out });
      b.lathe({ profile: [[0.4, 0.4], [0.33, 0.24], [0, 0.22]], seg: 16, scale: [1.06, 1, 0.94], color: tub, outline: false });
      b.torus({ R: 0.415, r: 0.04, seg: 16, tube: 5, at: [0, 0.42, 0], scale: [1.06, 1, 0.94], color: tub });
      [0.6, 2.2, 3.75, 5.35].forEach(function (a) { ell(b, [sin(a) * 0.29, 0.045, cos(a) * 0.27], [0.055, 0.05, 0.055], GOLD, 7, 4); });
      rod(b, [-0.43, 0.42, 0], [-0.43, 0.6, 0], 0.028, STEEL, 7); rod(b, [-0.43, 0.6, 0], [-0.3, 0.6, 0], 0.028, STEEL, 7); b.sphere({ r: 0.034, seg: 7, rings: 5, at: [-0.43, 0.6, 0], color: STEEL }); [0.09, -0.09].forEach(function (z, i) { b.sphere({ r: 0.036, seg: 7, rings: 4, at: [-0.43, 0.5, z], color: i ? SKY : RED }); });
    }], [1, 0, function (b) { b.lathe({ profile: [[0.39, 0], [0, 0.012]], seg: 14, scale: [1.06, 1, 0.94], color: hex('#7fd4ff'), outline: false }); [[0.24, 0.02, 0.2, 0.1], [0.05, 0.02, 0.29, 0.085], [-0.17, 0.02, 0.24, 0.1], [0.32, 0.015, -0.02, 0.08], [0.2, 0.02, -0.23, 0.095], [-0.03, 0.02, -0.28, 0.09], [-0.22, 0.015, -0.18, 0.075]].forEach(function (q) { fine(b, 0.45, function () { b.sphere({ r: q[3] * 1.12, seg: 8, rings: 5, at: [q[0], q[1], q[2]], color: WHITE }); }); }); }],
      [2, 0, function (b) { ell(b, [0, 0.045, 0], [0.085, 0.055, 0.065], hex('#ffd92e'), 9, 6); b.sphere({ r: 0.05, seg: 8, rings: 6, at: [0.045, 0.125, 0], color: hex('#ffd92e') }); ell(b, [0.1, 0.12, 0], [0.028, 0.013, 0.024], hex('#ff8a1f'), 6, 4); [0.026, -0.026].forEach(function (z) { b.sphere({ r: 0.01, seg: 5, rings: 3, at: [0.078, 0.142, z], color: INK, outline: false }); }); b.cone({ r: 0.03, h: 0.06, seg: 5, at: [-0.08, 0.075, 0], rot: [0, 0, 0.9], color: hex('#ffd92e') }); }]]
      .concat([0, 1, 2, 3, 4].map(function (i) { return [3 + i, 1, function (b) { b.sphere({ r: 1, seg: 7, rings: 5, color: hex('#dff4ff') }); b.sphere({ r: 0.3, seg: 5, rings: 3, at: [0.4, 0.6, 0.5], color: WHITE, outline: false }); }]; })); },
      anim: function (B, k, t) { var on = hold(k, 0.1), w = on * sin(t * 6); put(B[1], null, 0, 0.385 + 0.035 * on + 0.012 * w, 0, 0.03 * w, 0, 0.03 * on * cos(t * 5), 1, 1 + 0.35 * on, 1); put(B[2], null, 0.24 + 0.05 * on * sin(t * 1.4), 0.4 + 0.06 * on + 0.02 * sin(t * (on ? 6 : 0)) * on, on * 0.12 * cos(t * 1.4), 0.15 * w, on * (0.7 * sin(t)), 0.12 * w, 1, 1, 1);
        for (var i = 0; i < 5; i++) { var u = (t * 0.55 + i * 0.37) % 1, a = i * 2.4 + 0.5, r = (0.03 + 0.012 * i) * on * sin(min(1, u * 5) * PI / 2) * (u > 0.93 ? 0 : 1) + 1e-4; put(B[3 + i], null, sin(a) * (0.34 + 0.04 * sin(t * 2 + i)), 0.46 + u * 0.62, cos(a) * (0.3 + 0.04 * cos(t * 2 + i)), 0, 0, 0, r, r, r); } return on > 0 ? 1 : 0; } },
    whoopee: { parts: function () { var c = hex('#ff5c86'); return [[0, 0, function (b) {
      b.lathe({ profile: [[0, 0], [0.2, 0.0], [0.32, 0.045], [0.345, 0.09], [0.3, 0.145], [0.17, 0.19], [0, 0.205]], seg: 14, at: [-0.07, 0, 0], color: c }); b.torus({ R: 0.345, r: 0.017, seg: 14, tube: 3, at: [-0.07, 0.09, 0], color: hex('#d93a67') });
      patch(b, E([-0.07, 0.09, 0], [0.345, 0.115, 0.345]), [0, 1, 0.001], heartPts(0.1).map(function (q) { return [q[1], q[0]]; }), hex('#ffd0dd'), 0.008);
    }], [1, 0, function (b) { rod(b, [0, 0, 0], [0.1, 0.012, 0], 0.058, c, 8); b.cylinder({ rBottom: 0.05, rTop: 0.092, h: 0.09, seg: 9, at: [0.13, 0.016, 0], rot: [0, 0, -PI / 2], color: hex('#d93a67') }); }]].concat([0, 1, 2].map(function (i) { return [2 + i, 1, function (b) { b.sphere({ r: 1, seg: 7, rings: 5, color: i % 2 ? hex('#eaffc9') : hex('#d6f5a5') }); b.sphere({ r: 0.7, seg: 6, rings: 4, at: [0.6, 0.35, 0.3], color: hex('#eaffc9') }); }]; })); },
      anim: function (B, k, t) { var s = 1; if (k > 0 && k < 1) s = k < 0.12 ? lerp(1, 0.28, ease(k / 0.12)) : k < 0.4 ? 0.28 + 0.04 * sin(k * 190) : 0.28 + 0.72 * ease((k - 0.4) / 0.45) + 0.12 * sin((k - 0.4) * 26) * (1 - k); put(B[0], null, 0, 0, 0, 0, 0, 0, 1 + (1 - s) * 0.16, s, 1 + (1 - s) * 0.16); var fl = k > 0.05 && k < 0.4 ? sin(k * 210) : 0; put(B[1], null, 0.24, 0.075 * (0.4 + 0.6 * s), 0, 0.25 * fl, 0, 0.18 * fl, 1, 1 + 0.25 * fl, 1);
        var on = k > 0.04 && k < 0.7; for (var i = 0; i < 3; i++) { var u = sat((k - 0.04 - i * 0.07) / 0.5), r = on ? (0.05 + 0.1 * u) * sin(u * PI) + 1e-4 : 1e-4; put(B[2 + i], null, 0.42 + u * (0.34 + i * 0.1), 0.1 + u * (0.1 + 0.13 * i), (i - 1) * 0.16 * u, 0, 0, 0, r, r, r); } return on ? 1 : 0; } },
    honey: { parts: function () { var h = hex('#ffb01f'), h2 = hex('#ffcf57'), pot = hex('#e8743f'); return [[0, 0, function (b) {
      var out = [], i, n = 14; for (i = 0; i < n; i++) { var a = i / n * TAU, r = 0.39 + 0.055 * sin(a * 3 + 0.6) + 0.03 * sin(a * 5); out.push([cos(a) * r, sin(a) * r * 0.96]); }
      slab(b, out, 0.075, 0.032, h, { rot: [-PI / 2, 0, 0], at: [0.02, 0.0375, 0] });
      [[0.16, 0.16, 0.085, 0.05, 0.5], [-0.05, -0.26, 0.06, 0.03, 0.2], [0.27, -0.12, 0.045, 0.03, -0.4]].forEach(function (q) { b.disc({ r: 1, seg: 8, at: [q[0], 0.078, q[1]], rot: [0, q[4], 0], scale: [q[2], 1, q[3]], color: h2, outline: false }); });
      b.push({ at: [-0.27, 0.0, -0.17], rot: [0, 0.5, 0] });                         /* the honey pot, with a heart, dripping */
      b.lathe({ profile: [[0, 0.02], [0.1, 0.02], [0.155, 0.1], [0.15, 0.2], [0.11, 0.26]], seg: 10, color: pot }); b.torus({ R: 0.112, r: 0.024, seg: 10, tube: 4, at: [0, 0.27, 0], color: hex('#ffe6bf') }); ell(b, [0, 0.275, 0], [0.1, 0.03, 0.1], h, 8, 4, { outline: false });
      ell(b, [0.09, 0.215, 0.085], [0.034, 0.075, 0.03], h, 7, 5); b.sphere({ r: 0.028, seg: 6, rings: 4, at: [0.1, 0.15, 0.1], color: h2 });
      rod(b, [0.02, 0.27, -0.02], [0.1, 0.44, -0.08], 0.014, WOOD, 5); b.pop();
    }], [1, 1, function (b) { b.lathe({ profile: [[0.26, 0], [0.15, 0.16], [0.085, 0.45], [0.07, 0.75], [0.1, 1]], seg: 9, color: h2 }); }], [2, 1, function (b) { [[0.17, 0.1], [-0.12, 0.17], [0.02, -0.19]].forEach(function (q) { b.lathe({ profile: [[0.05, 0], [0.018, 0.4], [0.022, 1]], seg: 5, at: [q[0], 0, q[1]], color: h }); }); }]]; },
      anim: function (B, k, t) { var on = hold(k, 0.08), q = (t % 0.85) / 0.85, e = q < 0.72 ? ease(q / 0.72) : 0.2 * ring((q - 0.72) * 0.85, 30, 9); put(B[0], null, 0, 0, 0, 0, 0, 0, 1, 1 + 0.25 * on * e, 1); put(B[1], null, 0.0, 0.05, 0.0, 0, 0, 0, 1, on * (0.03 + 0.11 * abs(e)) + 1e-4, 1); put(B[2], null, 0, 0.05, 0, 0, 0, 0, 1, on * (0.05 + 0.25 * abs(e)) + 1e-4, 1); return on > 0 ? 1 : 0; } },
    glove: { parts: function () { var bx = hex('#7b62dd'), g = hex('#f0403f'); return [[0, 0, function (b) {
      rbox(b, [-0.16, 0.46, 0], [0.66, 0.92, 0.94], 0.12, bx, { seg: 2 }); rbox(b, [-0.16, 0.93, 0], [0.7, 0.13, 0.98], 0.055, GOLD);
      b.cylinder({ r: 0.325, h: 0.05, seg: 14, at: [0.17, 0.46, 0], rot: [0, 0, -PI / 2], color: GOLD }); b.cylinder({ r: 0.26, h: 0.02, seg: 14, at: [0.197, 0.46, 0], rot: [0, 0, -PI / 2], color: hex('#33265e'), outline: false });
      [1, -1].forEach(function (s) { b.push({ at: [-0.16, 0.46, s * 0.472], rot: [s * PI / 2, 0, 0] }); b.prism({ shape: starPts(0.2, 5).map(function (q) { return [q[0], -q[1] * s]; }), h: 0.012, color: GOLD2, outline: false }); b.pop(); });
      clay(b, 0, 0.7, 0.1);
    }], [1, 0, function (b) { for (var i = 0; i < 5; i++) b.torus({ R: 0.12, r: 0.024, seg: 10, tube: 4, at: [0.1 + i * 0.2, 0, 0], rot: [0, i % 2 ? 0.22 : -0.22, PI / 2], color: STEEL }); }], [2, 0, function (b) {
      b.cylinder({ r: 0.13, h: 0.09, seg: 10, at: [0.03, 0, 0], rot: [0, 0, -PI / 2], color: WHITE }); ell(b, [0.17, 0.02, 0], [0.155, 0.2, 0.205], g, 12, 8); ell(b, [0.14, 0.12, 0.13], [0.1, 0.065, 0.085], shade(g, 0.92), 8, 6, { rot: [0.3, 0.3, 0.2] }); ell(b, [0.23, 0.13, -0.07], [0.03, 0.03, 0.045], hex('#ffb3a8'), 6, 4, { outline: false });
    }]]; }, anim: function (B, k) { var x = 0; if (k > 0 && k < 1) x = k < 0.05 ? -0.05 * ease(k / 0.05) : k < 0.12 ? lerp(-0.05, 1.02, ease((k - 0.05) / 0.07)) : k < 0.4 ? 1.02 - 0.12 * (1 - ring((k - 0.12) * 2, 40, 5)) : lerp(0.9, 0, ease((k - 0.4) / 0.5)); var wob = k > 0.12 && k < 0.7 ? 0.05 * sin(k * 90) * (1 - k) : 0; put(B[2], null, 0.16 + x, 0.46 + wob, 0, 0, 0, wob * 1.4, 1, 1, 1); var l = max(0.06, 0.16 + x); put(B[1], null, 0.02, 0.46, 0, 0, 0, wob * 0.7, l, 1, 1); } },
    soap: { parts: function () { var c = hex('#7be0c2'); return [[0, 0, function (b) {
      var out = [], n = 12; for (var i = 0; i < n; i++) { var a = i / n * TAU, r = 0.4 + 0.035 * sin(a * 3 + 1) + 0.03 * cos(a * 4); out.push([cos(a) * r, sin(a) * r * 0.9]); } slab(b, out, 0.03, 0.012, hex('#a9e6ff'), { rot: [-PI / 2, 0, 0], at: [0, 0.015, 0], outline: false });
      [[0.3, 0.05, 0.2, 0.06], [0.36, 0.04, 0.08, 0.04], [-0.33, 0.05, -0.16, 0.055], [-0.25, 0.04, -0.27, 0.038], [-0.3, 0.035, 0.23, 0.035], [0.22, 0.04, -0.27, 0.045]].forEach(function (q) { fine(b, 0.45, function () { b.sphere({ r: q[3] * 1.15, seg: 8, rings: 5, at: [q[0], q[1], q[2]], color: hex('#f2fbff') }); }); });
    }], [1, 0, function (b) { b.roundBox({ size: [0.6, 0.2, 0.41], r: 0.09, seg: 2, at: [0, 0.105, 0], color: c }); b.roundBox({ size: [0.44, 0.03, 0.26], r: 0.014, seg: 1, at: [0, 0.203, 0], color: shade(c, 0.84), outline: false }); b.prism({ shape: starPts(0.1, 5), h: 0.01, at: [0, 0.222, 0], color: WHITE, outline: false }); fine(b, 0.45, function () { ell(b, [0.2, 0.2, 0.13], [0.06, 0.05, 0.06], WHITE, 7, 4); ell(b, [0.25, 0.18, 0.07], [0.04, 0.036, 0.04], WHITE, 6, 4); }); }]]; },
      anim: function (B, k) { var a = k > 0 && k < 1 ? ring(k * 2, 14, 2.6) * sin(k * PI) : 0, s = k > 0 && k < 1 ? sin(sat(k * 1.15) * PI) : 0; put(B[1], null, -0.12 * s, 0.012 + 0.06 * s * abs(sin(k * 20)), 0.05 * a, 0.16 * a, 0.35 + 1.1 * a, 0.22 * a, 1, 1, 1); } },
    bed: { parts: function () { var w = hex('#c98a52'), bl = hex('#6fa8f5'); return [[0, 0, function (b) {
      slab(b, roundPoly([[-0.46, 0], [0.46, 0], [0.46, 0.4, 0.2], [0.2, 0.52, 0.2], [-0.2, 0.52, 0.2], [-0.46, 0.4, 0.2]], 0.05, 2), 0.09, 0.03, w, { rot: [0, PI / 2, 0], at: [-0.445, 0.02, 0] });
      slab(b, roundPoly([[-0.46, 0], [0.46, 0], [0.46, 0.3, 0.12], [-0.46, 0.3, 0.12]], 0.05, 2), 0.08, 0.026, w, { rot: [0, PI / 2, 0], at: [0.45, 0.02, 0] });
      rbox(b, [0, 0.13, 0], [0.86, 0.14, 0.84], 0.04, shade(w, 0.85)); rbox(b, [0, 0.235, 0], [0.84, 0.13, 0.82], 0.055, hex('#fff8ea'));
      b.prism({ shape: heartPts(0.09), h: 0.02, at: [-0.396, 0.34, 0], rot: [0, 0, -PI / 2], color: hex('#ffd9a8'), outline: false });
    }], [1, 0, function (b) { b.roundBox({ size: [0.24, 0.13, 0.56], r: 0.06, seg: 2, at: [-0.27, 0.345, 0], color: WHITE }); }], [2, 0, function (b) {   /* the blanket: a soft hump, patchwork, white fold at the top */
      sheet(b, 7, 8, function (u, v) { var z = (v - 0.5) * 2, x = lerp(-0.1, 0.42, u), h = Math.pow(max(0, 1 - Math.pow(abs(z), 3.2)), 0.6); return [x, 0.0 + h * (1 - 0.35 * Math.pow(u, 5)) - 0.3 * Math.pow(abs(z), 6), z * 0.45]; }, function () { return 0.012; }, function (u, v) { return u < 0.15 ? WHITE : (Math.floor(u * 7) + Math.floor(v * 8)) % 2 ? bl : hex('#93c3ff'); });
    }]]; }, anim: function (B, k, t) { var on = hold(k, 0.1), b = sin(t * 1.9) * on; put(B[1], null, 0, -0.02 * on, 0, 0, 0, 0, 1, 1 - 0.25 * on, 1); put(B[2], null, 0, 0.285, 0, 0, 0, 0, 1, 0.055 + on * (0.2 + 0.03 * b), 1); } },
    trapdoor: { parts: function () { var w = hex('#d99a55'), dk = hex('#9c6434'); return [[0, 0, function (b) {
      [[0.45, 0, 0.1, 0.99], [-0.45, 0, 0.1, 0.99], [0, 0.45, 0.8, 0.1], [0, -0.45, 0.8, 0.1]].forEach(function (q) { rbox(b, [q[0], 0.46, q[1]], [q[2], 0.92, q[3]], 0.045, w); });
      b.box({ size: [0.8, 0.02, 0.8], at: [0, 0.02, 0], color: hex('#3a2a2a'), outline: false });
      for (var d = 0; d < 4; d++) { var q = SF.DIRS[d], a = -d * PI / 2; b.push({ rot: [0, a, 0] }); [0.74, 0.18].forEach(function (y) { b.box({ size: [0.018, 0.13, 0.86], at: [0.5, y, 0], color: dk, outline: false }); }); b.push({ at: [0.506, 0.46, 0], rot: [0, 0, -PI / 2] }); b.prism({ shape: [[-0.0, 0.15], [0.13, 0], [0.0, -0.15], [-0.075, -0.15], [0.05, 0], [-0.075, 0.15]].map(function (e) { return [e[0], e[1]]; }), h: 0.012, color: hex('#fff0c9'), outline: false }); b.pop(); b.pop(); }
      clay(b, 0, 0.7, 0.12);
    }], [1, 0, function (b) { rbox(b, [0.245, 0, 0], [0.485, 0.09, 0.98], 0.035, w); [-0.3, 0, 0.3].forEach(function (z) { b.box({ size: [0.4, 0.004, 0.018], at: [0.245, 0.046, z], color: dk, outline: false }); }); b.torus({ R: 0.045, r: 0.014, seg: 8, tube: 3, at: [0.38, 0.05, 0.15], color: STEEL }); }],
      [2, 0, function (b) { rbox(b, [-0.245, 0, 0], [0.485, 0.09, 0.98], 0.035, shade(w, 0.96)); [-0.3, 0, 0.3].forEach(function (z) { b.box({ size: [0.4, 0.004, 0.018], at: [-0.245, 0.046, z], color: dk, outline: false }); }); b.torus({ R: 0.045, r: 0.014, seg: 8, tube: 3, at: [-0.38, 0.05, -0.15], color: STEEL }); }]]; },
      anim: function (B, k) { var a = k <= 0 || k >= 1 ? 0 : k < 0.1 ? ease(k / 0.1) : k < 0.62 ? 1 + 0.1 * ring((k - 0.1) * 2.4, 22, 5) : 1 - ease((k - 0.62) / 0.16); a += k > 0.78 && k < 1 ? 0.07 * abs(sin((k - 0.78) * 28)) * (1 - k) * 4 : 0; put(B[1], null, -0.49, 0.945, 0, 0, 0, -1.45 * a, 1, 1, 1); put(B[2], null, 0.49, 0.945, 0, 0, 0, 1.45 * a, 1, 1, 1); } },
    pipe: { col: hex('#4fcf6c'), parts: function (c) { var dk = shade(c, 0.78); return [[0, 0, function (b) {
      rbox(b, [-0.06, 0.055, 0], [0.76, 0.11, 0.8], 0.04, shade(c, 0.88));
      ell(b, [-0.12, 0.47, 0], [0.365, 0.425, 0.425], c, 16, 10);                         /* the round elbow at the back, going down into the ground */
      b.cylinder({ rBottom: 0.36, rTop: 0.385, h: 0.4, seg: 14, at: [-0.11, 0.25, 0], color: c, caps: false });
    }], [1, 0, function (b) {                          /* the barrel */
      b.lathe({ profile: [[0.4, -0.02], [0.405, 0.2], [0.4, 0.42]], seg: 16, rot: [0, 0, -PI / 2], color: c }); b.torus({ R: 0.4, r: 0.018, seg: 16, tube: 3, at: [0.12, 0, 0], rot: [0, 0, PI / 2], color: dk });
    }], [2, 0, function (b) {                          /* the lip, dark inside */
      b.lathe({ profile: [[0.38, 0], [0.44, 0], [0.475, 0.05], [0.475, 0.15], [0.44, 0.19], [0.335, 0.19]], seg: 16, rot: [0, 0, -PI / 2], color: mix(c, WHITE, 0.18) }); b.lathe({ profile: [[0.34, 0.188], [0.29, 0.06]], seg: 16, rot: [0, 0, -PI / 2], color: shade(c, 0.5), outline: false }); b.lathe({ profile: [[0.29, 0.06], [0, 0.04]], seg: 16, rot: [0, 0, -PI / 2], color: shade(c, 0.22), outline: false });
    }]]; }, anim: function (B, k) { var on = k > 0 && k < 1, g1 = on ? bump(k, 0, 0.3) : 0, g2 = on ? bump(k, 0.15, 0.5) : 0, g3 = on ? bump(k, 0.35, 0.75) : 0, w = on ? 0.05 * ring(max(0, k - 0.5) * 3, 24, 5) * (k > 0.5 ? 1 : 0) : 0; put(B[2], null, 0.305 - 0.06 * g1, 0.475, 0, 0, 0, 0, 1 - 0.25 * g1, 1 + 0.03 * g1 + w * 0.4, 1 + 0.03 * g1 + w * 0.4); put(B[1], null, -0.1, 0.47, 0, 0, 0, 0, 1, 1 + 0.17 * g2, 1 + 0.17 * g2); put(B[0], null, 0, 0, 0, 0, 0, 0, 1 + 0.08 * g3, 1 - 0.07 * g2 + 0.12 * g3, 1 + 0.09 * g3); } }
  };
  function toyRig(name) {                              /* name = id | id:variant | id:variant:r,g,b */
    var a = name.split(':'), T = TOYS[a[0]], col = a[2] ? a[2].split(',').map(function (v) { return v / 255; }) : T.col, rig = newRig(name);
    T.parts(col, +(a[1] || 0)).forEach(function (q) { part(rig, q[0], q[1], q[2]); }); rig.toy = T;
    return rig;
  }
  function toyName(id, o) { if (!o || (!o.variant && !o.col)) return id; var c = o.col; return id + ':' + (id === 'door' ? 0 : o.variant || 0) + (c ? ':' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) : ''); }
  /* pose a toy's bones. Returns the visibility mask (bit 1 = the parts that only show while it is working) */
  function toyPose(I, k, t) { var B = I.B, i, T = I.rig.toy; for (i = 0; i < B.length; i++) id12(B[i]); return T.anim ? T.anim(B, k, t) || 0 : 0; }

  X.piece = function (b, id, o) {
    if (id === 'stand') { standGeo(b, 8); return b; }
    var T = TOYS[id]; if (!T) return b;
    var D = bakeToy(id, id === 'door' && o && o.variant ? 0.3 : 0, 0, o); b.add({ data: D.data }, {});
    return b;
  };
  function headless() { return { builder: GL().builder, gl: null, draw: function () {} }; }
  function bakeToy(id, k, t, o) { var I = new Inst(headless(), rigOf(toyName(id, o))); I.skin(headless(), toyPose(I, k, t)); if (GL().freeMesh) GL().freeMesh(I.mesh); return { data: I.mesh.data.subarray(0, I.mesh.count * ST), count: I.mesh.count, tris: I.mesh.count / 3 }; }
  X.toy = function (G, id, x, y, z, rot, k, time, tint, o) {
    setClock(time); if (id === 'stand') { X.stand(G, x, y, z, 8, time, tint); return; }
    if (!TOYS[id]) return;
    var key = 't' + id + Math.floor(x) + '_' + Math.floor(y + 0.01) + '_' + Math.floor(z), I = inst(G, key, toyName(id, o)), m = toyPose(I, clamp(k || 0, 0, 1), time || 0);
    I.mesh.bounds.radius = 2.4; I.skin(G, m);
    G.draw(I.mesh, place(x, y, z, -(rot || 0) * PI / 2, 1), opt(tint, o));
    return I;
  };

  /* ---------------------------------------------------------------- the cupcake stand, loose cupcake, balloon, bush: still meshes, moved as a whole */
  var SPOTS = []; (function () { for (var i = 0; i < 5; i++) { var a = i / 5 * TAU + 0.3; SPOTS.push([sin(a) * 0.3, 0.36, cos(a) * 0.3]); } for (i = 0; i < 3; i++) { a = i / 3 * TAU + 0.75; SPOTS.push([sin(a) * 0.135, 0.71, cos(a) * 0.135]); } })();
  function standGeo(b, n) {
    var pk = hex('#ff93bf'), wh = hex('#fff7fb'), i;
    b.lathe({ profile: [[0, 0], [0.3, 0], [0.31, 0.03], [0.2, 0.075], [0.085, 0.12], [0.06, 0.2], [0.085, 0.3], [0.1, 0.31]], seg: 12, color: pk });
    b.lathe({ profile: [[0.09, 0.3], [0.44, 0.315], [0.465, 0.34], [0.45, 0.365], [0, 0.36]], seg: 16, color: wh });
    for (i = 0; i < 12; i++) { var a = i / 12 * TAU; ell(b, [sin(a) * 0.445, 0.325, cos(a) * 0.445], [0.062, 0.045, 0.062], i % 2 ? pk : wh, 6, 4); }
    b.lathe({ profile: [[0.055, 0.35], [0.042, 0.5], [0.065, 0.66]], seg: 8, color: pk });
    b.lathe({ profile: [[0.05, 0.655], [0.225, 0.665], [0.25, 0.69], [0.235, 0.715], [0, 0.71]], seg: 14, color: wh });
    for (i = 0; i < 8; i++) { a = i / 8 * TAU; ell(b, [sin(a) * 0.23, 0.675, cos(a) * 0.23], [0.052, 0.036, 0.052], i % 2 ? wh : pk, 6, 4); }
    for (i = 0; i < n; i++) cupcake(b, SPOTS[i], i < 5 ? 1.06 : 1.0, FROST[i], true);
    if (n < 6) { ell(b, [0, 0.745, 0], [0.045, 0.045, 0.045], GOLD, 7, 5); }
    clay(b, 0, 0.5, 0.08);
  }
  var still = {};
  function mesh(G, name, fn, o) { var m = still[name]; if (!m || m.G !== G) { var b = G.builder(); fn(b); m = still[name] = b.build(Object.assign({ name: name }, o || {})); m.G = G; } return m; }
  function M3(x, y, z, yaw, sx, sy, sz) { var M = place(x, y, z, yaw, 1); M[0] *= sx; M[2] *= sx; M[5] *= sy; M[8] *= sz; M[10] *= sz; return M; }
  var lastCakes = -1, cakesT = -9;
  X.stand = function (G, x, y, z, cakes, time, tint) {
    setClock(time); var n = clamp(cakes == null ? 8 : cakes | 0, 0, 8);
    if (n !== lastCakes) { if (lastCakes >= 0) cakesT = time || 0; lastCakes = n; }
    var r = 0.11 * ring((time || 0) - cakesT, 22, 6) * ((time || 0) >= cakesT ? 1 : 0), s = 1 - r;       /* a wobble when one is taken or comes back */
    G.draw(mesh(G, 'stand' + n, function (b) { standGeo(b, n); }), M3(x, y, z, 0, 1 / sqrt(s), s, 1 / sqrt(s)), opt(tint));
  };
  X.cake = function (G, x, y, z, time, tint, big) {
    setClock(time); var t = time || 0, b = sin(t * 3 + x * 3), h = 0.1 + 0.05 * b;
    G.draw(mesh(G, 'cake', function (b) { cupcake(b, [0, 0, 0], 1.75, FROST[0], false); }), M3(x, y + h, z, t * 1.4, big || 1, big || 1, big || 1), opt(tint || [1.75, 1.6, 1.4]));
  };
  X.balloon = function (G, x, y, z, top, ropeLen, time, tint) {
    setClock(time); var t = time || 0, w = sin(t * 1.3 + x), v = cos(t * 1.05 + z);
    var m = mesh(G, 'balloon', function (b) {          /* origin = the knot on top of the cluster */
      var c = [hex('#ff6b81'), hex('#ffd34d'), hex('#5cb8ff')];
      [[0, 0.95, 0, 0.3, 0], [0.27, 0.74, 0.1, 0.235, 1], [-0.25, 0.7, -0.06, 0.235, 2]].forEach(function (q) {
        var S = E([q[0], q[1], q[2]], [q[3], q[3] * 1.16, q[3]]); b.lathe({ profile: [[0, -1.16], [0.42, -0.98], [0.82, -0.5], [1, 0.12], [0.86, 0.66], [0.5, 1.02], [0, 1.16]].map(function (e) { return [e[0] * q[3], e[1] * q[3]]; }), seg: 12, at: S.c, color: c[q[4]] });
        b.cone({ r: q[3] * 0.17, h: q[3] * 0.2, seg: 6, at: [q[0], q[1] - q[3] * 1.24, q[2]], color: shade(c[q[4]], 0.8) }); patch(b, S, [0.5, 0.65, 0.75], oval(q[3] * 0.13, q[3] * 0.22, 7, 0, 0, 0.5), WHITE, 0.006);
        rod(b, [0, 0.02, 0], [q[0], q[1] - q[3] * 1.3, q[2]], 0.012, hex('#fff4dd'), 4);
      });
      ell(b, [0, 0.03, 0], [0.08, 0.05, 0.08], hex('#e9cf9c'), 8, 4);
    });
    var M = place(x, y, z, 0.3 * w, 1); M[4] = 0.06 * w; M[6] = 0.06 * v; G.draw(m, M, opt(tint));
    var L = Math.round(ropeLen || 0); if (L > 0) { var q = top && top.length ? top : [x, top == null ? y : top, z], R = mesh(G, 'rope' + L, function (b) { ropeGeo(b, L); }); M = place(q[0], q[1], q[2], 0, 1); M[4] = -0.02 * w; M[6] = -0.02 * v; G.draw(R, M, opt(tint)); }
  };
  function ropeGeo(b, L) {                             /* hangs down from y 0 */
    var c = hex('#e9cf9c'), dk = hex('#c49a5e'); b.lathe({ profile: [[0.034, -L + 0.06], [0.034, 0]], seg: 6, color: c });
    for (var i = 0; i < L * 2; i++) ell(b, [0, -0.25 - i * 0.5, 0], [0.066, 0.052, 0.066], dk, 7, 4); ell(b, [0, -L + 0.07, 0], [0.085, 0.07, 0.085], RED, 7, 5);
  }
  X.bush = function (G, gate, shake, tint, time) {
    var g = SF.GATES, i, q = typeof gate === 'object' ? gate : null; if (!q) for (i = 0; i < g.length; i++) if (i === gate || g[i].id === gate) q = g[i]; if (!q) return;
    if (time != null) setClock(time); var t = clock, s = clamp(shake || 0, 0, 1), w = s * 0.07 * sin(t * 34), x = q.bush[0], z = q.bush[1], yaw = SF.dirHeading(q.dir);
    var m = mesh(G, 'bush', function (b) {
      var a = hex('#4fae4c'), c = hex('#68c95a'), d = hex('#3f9a48');
      [[0, 0.42, 0, 0.5, a], [-0.5, 0.3, 0.06, 0.38, d], [0.52, 0.3, -0.02, 0.4, c], [0.2, 0.74, -0.08, 0.36, c], [-0.24, 0.68, -0.05, 0.33, a], [0.12, 0.24, 0.36, 0.3, c], [-0.3, 0.2, 0.34, 0.28, a], [0, 0.32, -0.36, 0.4, d]].forEach(function (e) { ell(b, [e[0], e[1], e[2]], [e[3], e[3] * 0.92, e[3]], e[4], 10, 6); });
      [[-0.55, 0.55, 0.28], [0.5, 0.62, 0.3], [0.02, 0.98, 0.18], [-0.35, 0.32, 0.6], [0.72, 0.28, 0.28]].forEach(function (e, i) { ell(b, e, [0.055, 0.05, 0.055], i % 2 ? RED : PINK, 6, 4); });
      clay(b, 0, 0.8, 0.25);
    }, { outline: false });
    var sq = 1 + s * 0.05 * sin(t * 27), M = M3(x, 0, z, yaw, 1 / sq, sq, 1 / sq); M[4] = w; M[6] = w * 0.5; G.draw(m, M, opt(tint));
    var peek = ease(s * 2.2) * (0.75 + 0.25 * sin(t * 2.1)), blink = (t * 0.6) % 1 < 0.05 ? 0.12 : 1;
    if (peek > 0.03) {
      var e = mesh(G, 'peek', function (b) { [0.11, -0.11].forEach(function (x) { b.sphere({ r: 0.085, seg: 9, rings: 6, at: [x, 0, 0], color: [1.1, 1.08, 1.0] }); b.sphere({ r: 0.045, seg: 7, rings: 5, at: [x * 0.9, 0.0, 0.055], color: INK, outline: false }); b.sphere({ r: 0.016, seg: 5, rings: 3, at: [x * 0.9 + 0.018, 0.022, 0.094], color: WHITE, outline: false }); }); [0.21, -0.21].forEach(function (x) { ell(b, [x, 0.17, -0.06], [0.07, 0.07, 0.035], hex('#ffc547'), 8, 5); ell(b, [x, 0.168, -0.035], [0.042, 0.042, 0.02], hex('#ffb7a0'), 6, 4, { outline: false }); }); });
      var f = 0.38, cy = 0.62 + 0.14 * peek, look = 0.12 * sin(t * 1.3); M = M3(x + sin(yaw) * f + cos(yaw) * look, cy, z + cos(yaw) * f - sin(yaw) * look, yaw, 1, blink, 1); G.draw(e, M, opt(null));
    }
  };
  function bubble(G, pose, t) {
    var w = 0.02 * sin(t * 5), m = mesh(G, 'bubble', function (b) { b.sphere({ r: 0.62, seg: 18, rings: 12, color: hex('#bfe9ff'), outline: false }); }, { outline: false }), h = mesh(G, 'bubbleHi', function (b) { var S = E([0, 0, 0], [0.62, 0.62, 0.62]); patch(b, S, [0.55, 0.65, 0.55], oval(0.13, 0.06, 9, 0, 0, 0.7), WHITE, 0.005); patch(b, S, [0.78, 0.3, 0.55], oval(0.035, 0.03, 7), WHITE, 0.005); patch(b, S, [-0.6, 0.65, 0.45], oval(0.1, 0.05, 9, 0, 0, -0.7), WHITE, 0.005); }, { outline: false });
    var M = M3(pose.x, pose.y + 0.52, pose.z, 0, 1 + w, 1 - w, 1 + w); opt(null); OPT.alpha = 0.3 * (pose.alpha == null ? 1 : pose.alpha); OPT.outline = false; G.draw(m, M, OPT); OPT.alpha = 0.85; G.draw(h, M, OPT);
  }

  /* ================================================================ pictures: a small z-buffer renderer with the game's light and outline */
  /* o {yaw, pitch, extent (half size in metres), center, thick (outline in metres)} -> Uint8ClampedArray size*size*4 */
  X.pixels = function (D, count, size, o) {
    var ss = size <= 100 ? 4 : size <= 200 ? 3 : 2, N = size * ss, Z = new Float32Array(N * N).fill(-1e9), Cc = new Float32Array(N * N * 3), A = new Uint8Array(N * N);
    var cy = cos(o.yaw), sy = sin(o.yaw), cp = cos(o.pitch), sp = sin(o.pitch), sc = N / (2 * o.extent), cc = o.center, L = norm([-0.42, 0.78, 0.55]), P = new Float32Array(9), Nn = new Float32Array(9), q, i;
    function V3(x, y, z, k, off) { var x1 = x * cy - z * sy, z1 = x * sy + z * cy; P[k] = x1; P[k + 1] = y * cp - z1 * sp; P[k + 2] = y * sp + z1 * cp; if (off) { P[k] = N / 2 + P[k] * sc; P[k + 1] = N / 2 - P[k + 1] * sc; } }
    for (var pass = 0; pass < 2; pass++) for (var v = 0; v < count; v += 3) {
      var hull = pass === 0, base = v * ST; if (hull && abs(D[base + 9]) + abs(D[base + 10]) + abs(D[base + 11]) < 1e-6) continue;
      for (i = 0; i < 3; i++) { q = base + i * ST; var h = hull ? o.thick : 0; V3(D[q] + D[q + 9] * h - cc[0], D[q + 1] + D[q + 10] * h - cc[1], D[q + 2] + D[q + 11] * h - cc[2], i * 3, true); }
      var ax = P[0], ay = P[1], bx = P[3], by = P[4], dx = P[6], dy = P[7], ar = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax); if (hull ? ar <= 0 : ar >= 0) continue;
      var x0 = max(0, Math.floor(min(ax, bx, dx))), x1 = min(N - 1, Math.ceil(max(ax, bx, dx))), y0 = max(0, Math.floor(min(ay, by, dy))), y1 = min(N - 1, Math.ceil(max(ay, by, dy))), az = P[2], bz = P[5], dz = P[8];
      if (!hull) for (i = 0; i < 3; i++) { q = base + i * ST; var nx = D[q + 3], ny = D[q + 4], nz = D[q + 5], n1 = nx * cy - nz * sy, n3 = nx * sy + nz * cy; Nn[i * 3] = n1; Nn[i * 3 + 1] = ny * cp - n3 * sp; Nn[i * 3 + 2] = ny * sp + n3 * cp; }
      var r0 = D[base + 6], g0 = D[base + 7], b0 = D[base + 8], qb = base + ST, qd = base + 2 * ST;
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
        var px = x + 0.5, py = y + 0.5, w1 = ((px - ax) * (dy - ay) - (py - ay) * (dx - ax)) / ar, w2 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / ar, w0 = 1 - w1 - w2; if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        var z = az * w0 + bz * w1 + dz * w2, k = y * N + x; if (z <= Z[k]) continue; Z[k] = z; A[k] = 1; var k3 = k * 3;
        if (hull) { Cc[k3] = 0.17; Cc[k3 + 1] = 0.105; Cc[k3 + 2] = 0.08; continue; }
        var X1 = Nn[0] * w0 + Nn[3] * w1 + Nn[6] * w2, Y1 = Nn[1] * w0 + Nn[4] * w1 + Nn[7] * w2, Z1 = Nn[2] * w0 + Nn[5] * w1 + Nn[8] * w2, l = sqrt(X1 * X1 + Y1 * Y1 + Z1 * Z1) || 1; X1 /= l; Y1 /= l; Z1 /= l;
        var d = (X1 * L[0] + Y1 * L[1] + Z1 * L[2]) * 0.5 + 0.5, up = Y1 * 0.5 + 0.5, rim = Math.pow(1 - max(Z1, 0), 3) * 0.1; d *= d;
        Cc[k3] = (r0 * w0 + D[qb + 6] * w1 + D[qd + 6] * w2) * (lerp(0.42, 0.52, up) + 0.72 * d) + rim; Cc[k3 + 1] = (g0 * w0 + D[qb + 7] * w1 + D[qd + 7] * w2) * (lerp(0.4, 0.54, up) + 0.69 * d) + rim; Cc[k3 + 2] = (b0 * w0 + D[qb + 8] * w1 + D[qd + 8] * w2) * (lerp(0.42, 0.6, up) + 0.62 * d) + rim;
      }
    }
    var out = new Uint8ClampedArray(size * size * 4), inv = 1 / (ss * ss);
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) {
      var R = 0, Gg = 0, Bb = 0, n = 0; for (var j = 0; j < ss; j++) for (i = 0; i < ss; i++) { k = (y * ss + j) * N + x * ss + i; if (A[k]) { n++; R += min(1, Cc[k * 3]); Gg += min(1, Cc[k * 3 + 1]); Bb += min(1, Cc[k * 3 + 2]); } }
      if (n) { k = (y * size + x) * 4; out[k] = R / n * 255; out[k + 1] = Gg / n * 255; out[k + 2] = Bb / n * 255; out[k + 3] = n * inv * 255; }
    }
    return out;
  };
  /* fit the view round the model */
  function frameUp(D, count, yaw, pitch, pad) {
    var cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch), a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9];
    for (var i = 0; i < count; i++) { var q = i * ST, x = D[q], y = D[q + 1], z = D[q + 2], x1 = x * cy - z * sy, z1 = x * sy + z * cy, u = [x1, y * cp - z1 * sp, y * sp + z1 * cp]; for (var k = 0; k < 3; k++) { a[k] = min(a[k], u[k]); b[k] = max(b[k], u[k]); } }
    var c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], y2 = c[1] * cp + c[2] * sp, z2 = -c[1] * sp + c[2] * cp;
    return { center: [c[0] * cy + z2 * sy, y2, -c[0] * sy + z2 * cy], extent: max(b[0] - a[0], b[1] - a[1]) / 2 * (pad || 1.06) };
  }
  var pics = {};
  function picture(key, size, make) {
    if (pics[key]) return pics[key]; if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas'), m = make(); c.width = c.height = size; var ctx = c.getContext('2d'), im = ctx.createImageData(size, size);
    var f = m.frame || frameUp(m.data, m.count, m.yaw, m.pitch, m.pad); im.data.set(X.pixels(m.data, m.count, size, { yaw: m.yaw, pitch: m.pitch, extent: f.extent, center: f.center, thick: f.extent * (size < 80 ? 0.058 : 0.046) })); ctx.putImageData(im, 0, 0);
    return pics[key] = c;
  }
  function geoData(fn) { var b = GL().builder(); fn(b); return { data: b.data, count: b.data.length / ST }; }
  /* a character's triangles in a given act (for pictures, tests and tools) */
  X.bake = function (name, o) {
    o = o || {}; if (TOYS[name]) return bakeToy(name, o.k || 0, o.time || 0, o);
    var out = null, G = { builder: GL().builder, gl: null, freeMesh: GL().freeMesh, draw: function (m) { if (!out) out = { data: m.data.slice(0, m.count * ST), count: m.count, tris: m.count / 3 }; }, sprite: null };
    if (name === 'stand') return geoDataT(function (b) { standGeo(b, o.cakes == null ? 8 : o.cakes); });
    if (name === 'cake') return geoDataT(function (b) { cupcake(b, [0, 0, 0], 1, FROST[0], false); });
    var hero = name === 'capy' || name === 'sparkle', w = Object.assign({ kind: name, who: name, act: hero ? 'idle' : 'wait', actT: 0.3, actLen: 1, uid: 'bake' }, o), ps = { x: 0, y: 0, z: 0, heading: 0, time: o.time || 1, dt: 0.016, snap: true, key: 'bake' + name, hat: o.hat, phase: o.phase == null ? 0.7 : o.phase, bed: o.bed };
    var keep = [clock, crowd, crowdNow, flip], I = hero ? X.hero(G, w, ps) : X.raider(G, w, ps); clock = keep[0]; crowd = keep[1]; crowdNow = keep[2]; flip = keep[3];
    out.bones = I.B; slots.delete('bake' + name); if (GL().freeMesh) GL().freeMesh(I.mesh);
    return out;
  };
  function geoDataT(fn) { var g = geoData(fn); g.tris = g.count / 3; return g; }
  /* how each picture is taken: [yaw, pitch, animation phase, time, options] */
  var SHOT = { tramp: [0.5, 0.72, 0, 0], bath: [0.45, 0.42, 0.5, 1.3], whoopee: [0.55, 0.6, 0, 0], honey: [0.5, 0.62, 0, 0], glove: [0.75, 0.25, 0.8, 0], soap: [0.45, 0.62, 0, 0], bed: [0.62, 0.55, 0.5, 0], trapdoor: [0.55, 0.62, 0.3, 0], pipe: [0.95, 0.22, 0, 0], ramp: [0.42, 0.4, 0, 0], door: [0.98, 0.28, 0.034, 0], window: [0.55, 0.3, 0, 0], fence: [0.35, 0.3, 0, 0], flowers: [0.3, 0.5, 0, 0], lantern: [0.4, 0.3, 0, 0], flag: [0.25, 0.12, 0, 0.35], rug: [0.45, 0.8, 0, 0], roof: [0.6, 0.35, 0, 0], block: [0.6, 0.48, 0, 0] };
  X.icon = function (id, size) {
    size = max(16, Math.round(size || 72));
    return picture(id + '|' + size, size, function () {
      var s = SHOT[id], m;
      if (id === 'pillow') { m = geoData(function (b) { pillowGeo(b, hex('#7fc4ff'), WHITE, false); }); m.yaw = 0.35; m.pitch = 0.2; return m; }
      if (id === 'moonnap') { m = X.bake('capy', { act: 'nap', actT: 1, actLen: 99, bed: false, time: 2.4 }); m.yaw = 0.5; m.pitch = 0.3; return m; }
      if (id === 'stand' || id === 'cake') { m = X.bake(id); m.yaw = 0.5; m.pitch = 0.32; return m; }
      if (!s) { m = CAST[id] ? X.bake(id) : TOYS[id] ? X.bake(id) : X.bake('block'); m.yaw = 0.5; m.pitch = 0.3; return m; }
      m = bakeToy(id, s[2], s[3], null); m.yaw = s[0]; m.pitch = s[1]; return m;
    });
  };
  X.face = function (kind, size, mood) {
    size = max(16, Math.round(size || 72)); if (size <= 160) size = 160;          /* badge and buttons share one picture: drawing it costs a few frames */
    return picture('face|' + kind + '|' + size + '|' + (mood || ''), size, function () {
      var keep = V.HEADP | V.EARS | V.HAT, m, K = CAST[kind];
      /* only the head: pose him, then keep what rides on the head bones */
      var rig = rigOf(kind), I = new Inst(headless(), rig), eyes = { wide: V.WIDE | V.OH, heart: V.HEART | V.LAUGH, dizzy: V.DIZZY | V.SMILE, sleep: V.CLOSED | V.SMILE | V.NIGHT, bath: V.CLOSED | V.LAUGH | V.CAP, grumpy: V.CLOSED | V.TEETH, happy: V.HAPPY | V.LAUGH, giggle: V.HAPPY | V.LAUGH, cake: V.HAPPY | V.LAUGH }[mood] || (V.OPEN | V.SMILE | V.BROW);
      if (eyes & (V.NIGHT | V.CAP)) keep &= ~V.HAT; if (eyes & V.CAP) keep &= ~V.EARS;
      for (var i = 0; i < KEYS.length; i++) p[KEYS[i]] = DEF[KEYS[i]]; p.hp = 0; C.t = 0; mask = keep | eyes; I.p = p; build(I, K, p); I.skin(headless(), keep | eyes); GL().freeMesh(I.mesh);
      m = { data: I.mesh.data, count: I.mesh.count, yaw: 0.34, pitch: 0.12, pad: 1.07 }; return m;
    });
  };

  /* build the common rigs early so nothing hitches on the first night */
  X.init = function (G) { still = {}; slots.clear(); pool.length = 0; lastCakes = -1; if (!G) return; rigOf('capy'); rigOf('tiptoe'); };
  X.warm = function (kind) { rigOf(kind); };
  X.CAST = CAST; X.rig = rigOf;
})();
