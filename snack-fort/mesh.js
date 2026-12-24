/* =====================================================================
 * SNACK FORT - mesh.js : SF.mesh. The fort, its lawn, baked light, picking.
 * =====================================================================
 * 9 chunk meshes (8x8 columns, every level) + 9 ground patches (the lawn from
 * -3 to 27 with round corners), all drawn through one 32x32 light table:
 * uv = (lantern light 0..1, sun 0..1). Day, dusk, night and lantern flicker
 * never touch a vertex. mesh.js draws every resting piece EXCEPT the stand
 * (X.stand is animated). Sky, sun colours, fog, beach, sea, lantern halos and
 * balloons belong to render.js; the table is tuned to its applyNight().
 *
 * M = SF.mesh (contract names first)
 *   M.init(G)            G = SR.gl. Works without WebGL too (Node tests).
 *   M.setFort(f, force)  show another fort. Only what differs is rebuilt, all
 *                        of it before returning (first call or force: all).
 *   M.touch(changes)     the fort was edited. The argument is only a hint: the
 *                        fort is compared with a snapshot, so M.touch() after
 *                        any number of edits is always right (rooms included).
 *   M.flush(ms)          once per frame. Everything an edit made visible is
 *                        rebuilt now; light-only work one mesh per call, and
 *                        more while under ms (default 0). -> meshes still waiting
 *   M.setCut(y|null)     levels above y turn into a faint ghost (blocks, roofs and
 *                        windows only; the rest is hidden); walls get pale closed tops.
 *   M.setOpen(mask|null) the same for single cells: Uint8Array(SF.N), 1 = see
 *                        through and let the light in, 2 = see through only. Copied.
 *                        Rays (M.pick) go through both kinds of ghost.
 *   M.setGhost(bool)     false = no ghost layer at all (weak machines)
 *   M.setHidden(set|null) Set (or array) of cells not drawn (animated toys).
 *                        They still cast light and can still be picked.
 *   M.setNight(k, flicker) k 0 day..1 night; flicker = lantern power around 1
 *                        (0.5..1.2, missing = 1). Cheap: no vertex is touched.
 *   M.draw(G, dt)        queues ground, chunks, ghosts and the setPushed outlines
 *                        (flushes urgent work if flush was skipped)
 *   M.setPushed(list)    [{i, id, ...}] pushed-out pieces: glowing outlines
 *   M.ray(cam, px, py, out) CSS px -> {o, d}. Uses the camera's last render.
 *   M.pick(ray, maxT)    -> {x,y,z,f,px,py,pz,t}|null. Thin pieces have their
 *                        own fat-finger boxes (M.shape), the rest are cells.
 *                        A flat piece always answers with its own cell and face
 *                        2 (top). Lawn: y -1, f 2. Off the 24x24 grid: null.
 *   M.light(x,y,z,out)   [lamp, sun] at a world point (smooth)
 *   M.tint(x,y,z,out)    [r,g,b] tint for a character, sampled at that point
 *   M.idle()             true when nothing waits. M.stats {tris, chunk:[9],
 *                        ground, builds, ms}.
 * PIECE MODELS  X.piece(b, id, {col, variant}) is baked once per look and then
 *   copied. While baking, G.builder is swapped for a thrifty one (fewer sides)
 *   and hidden faces are dropped: 2000 triangles become 100..400. A colour channel above 1.02 in a model means "this part glows".
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {}, M = SF.mesh = {};
  var W = SF.W, D = SF.D, H = SF.H, N = SF.N, P = SF.P, CH = 8, R = 0.13;
  var G = null, F = null;

  /* ---------------- padded grid: one cell of margin all round, y -1 = ground ---------------- */
  var SX = 1, SZ = W + 2, SY = (W + 2) * (D + 2), PN = SY * (H + 2);
  function PI(x, y, z) { return x + 1 + SZ * (z + 1) + SY * (y + 1); }
  var OFF = [SX, -SX, SY, -SY, SZ, -SZ];
  var AXN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  var cube = new Uint8Array(PN), opq = new Uint8Array(PN), kao = new Uint8Array(PN), gid = new Uint8Array(PN), room = new Uint8Array(PN), gho = new Uint8Array(PN);
  var sun = new Float32Array(PN), lamp = new Float32Array(PN), dist = new Uint8Array(PN), lampWas = new Float32Array(PN);
  var key = new Int32Array(N).fill(-1);          /* what is shown now: id, rot, col, room, hidden, capped */
  var PAD = new Int32Array(N);
  (function () { for (var i = 0, y = 0; y < H; y++) for (var z = 0; z < D; z++) for (var x = 0; x < W; x++) PAD[i++] = PI(x, y, z); })();
  function clearPad() {
    cube.fill(0); opq.fill(0); kao.fill(0); gid.fill(0); room.fill(0); gho.fill(0); sun.fill(1); lamp.fill(0);
    for (var p = 0; p < SY; p++) { cube[p] = opq[p] = kao[p] = 1; sun[p] = 0; }
  }
  clearPad();
  var GHOSTLY = {}, OPAQUE = {}, DARK = {}, JOIN = {};           /* stops light; darkens corners; its look depends on neighbours */
  ['block', 'ramp', 'door', 'roof', 'glove', 'trapdoor', 'pipe'].forEach(function (k) { OPAQUE[P[k].n] = 1; });
  ['block', 'ramp', 'roof', 'window', 'glove', 'trapdoor', 'pipe'].forEach(function (k) { DARK[P[k].n] = 1; });
  ['block', 'roof', 'window', 'ramp'].forEach(function (k) { GHOSTLY[P[k].n] = 1; });
  ['roof', 'rug', 'fence'].forEach(function (k) { JOIN[P[k].n] = 1; });
  var BLOCK = P.block.n, ROOF = P.roof.n, RUG = P.rug.n, FENCE = P.fence.n, DOOR = P.door.n, WINDOW = P.window.n, LANTERN = P.lantern.n, STAND = P.stand.n, RAMP = P.ramp.n;
  var GLOW = 16, RAINBOW = 17;

  /* ---------------- vertex writer (SR.gl layout, 14 floats) ---------------- */
  var buf = new Float32Array(14 * 3 * 9000), n = 0;
  function space(k) { if (n + k > buf.length) { var b = new Float32Array(Math.max(buf.length * 2, n + k)); b.set(buf); buf = b; } }
  function vtx(x, y, z, nx, ny, nz, c, a, u, v) {
    buf[n] = x; buf[n + 1] = y; buf[n + 2] = z; buf[n + 3] = nx; buf[n + 4] = ny; buf[n + 5] = nz;
    buf[n + 6] = c[0] * a; buf[n + 7] = c[1] * a; buf[n + 8] = c[2] * a; buf[n + 9] = nx; buf[n + 10] = ny; buf[n + 11] = nz;
    buf[n + 12] = u; buf[n + 13] = v; n += 14;
  }

  /* ---------------- colours ---------------- */
  function hsv(h, s, v) { var o = [0, 0, 0]; for (var k = 0; k < 3; k++) { var t = Math.abs(((h * 6 + [0, 4, 2][k]) % 6) - 3) - 1; o[k] = v * (1 - s + s * SF.clamp(t, 0, 1)); } return o; }
  var RAIN = []; for (var h0 = 0; h0 < 12; h0++) RAIN.push(hsv(h0 / 12, 0.52, 1.0));
  function hash3(x, y, z) { return (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0) % 1000 / 1000; }
  function baseCol(c, x, y, z) { return c === RAINBOW ? RAIN[(x + y + z) % 12] : SF.COLORS[c] || SF.COLORS[0]; }
  function mixTo(o, c, d, k) { o[0] = c[0] + (d[0] - c[0]) * k; o[1] = c[1] + (d[1] - c[1]) * k; o[2] = c[2] + (d[2] - c[2]) * k; return o; }
  var WARM = [1.0, 0.72, 0.34], CREAM = [1.0, 0.97, 0.90];

  /* =====================================================================
   * LIGHT: sun by marching fixed offset tables, lanterns by one flood
   * ===================================================================== */
  var SUN = [0.50, 0.74, 0.45], SL = Math.hypot(SUN[0], SUN[1], SUN[2]), SD = [SUN[0] / SL, SUN[1] / SL, SUN[2] / SL];
  /* cells a sun ray passes, starting at (fx,fy,fz) inside a cell; the first cell is left out */
  function rayTable(fx, fy, fz) {
    var out = [], last = '0,0,0';
    for (var s = 0.05; s < 19; s += 0.12) {
      var x = Math.floor(fx + SD[0] * s), y = Math.floor(fy + SD[1] * s), z = Math.floor(fz + SD[2] * s), k = x + ',' + y + ',' + z;
      if (y >= H) break; if (k !== last) { out.push(x, y, z, x + SZ * z + SY * y); last = k; }
    }
    return new Int32Array(out);
  }
  var SUNRAYS = [[0.28, 0.35, 0.72], [0.72, 0.35, 0.28], [0.28, 0.75, 0.28], [0.72, 0.65, 0.72]].map(function (a) { return rayTable(a[0], a[1], a[2]); });
  function sunHit(T, x, y, z, p) {
    for (var k = 0, L = T.length; k < L; k += 4) {
      var X = x + T[k], Z = z + T[k + 2]; if (X >= W || Z >= D || y + T[k + 1] >= H) return 0;
      if (X >= 0 && Z >= 0 && opq[p + T[k + 3]]) return 1;
    }
    return 0;
  }
  function bakeSun(x0, x1, z0, z1, y1) {
    x0 = Math.max(0, x0); z0 = Math.max(0, z0); x1 = Math.min(W - 1, x1); z1 = Math.min(D - 1, z1); y1 = Math.min(H - 1, y1);
    for (var y = 0; y <= y1; y++) for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) {
      var p = PI(x, y, z), s = 0;
      if (!cube[p]) for (var q = 0; q < 4; q++) s += 0.25 * (1 - sunHit(SUNRAYS[q], x, y, z, p));
      if (Math.abs(s - sun[p]) > 0.01) { sun[p] = s; litCell(x, y, z, p); }
    }
  }
  /* lantern flood: chamfer distance (3 straight, 4, 5 diagonal) through open cells, so light walks round corners
   * and never makes a hard edge. The cost does not grow with the number of lanterns. */
  var RANGE = 17, NB = [], buckets = [], lamps = [];
  (function () {
    for (var b = 0; b <= RANGE; b++) buckets.push([]);
    for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) for (var dx = -1; dx <= 1; dx++) {
      var c = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); if (!c) continue;
      NB.push(dx + SZ * dz + SY * dy, c + 2, c > 1 ? dx : 0, c > 1 ? SZ * dz : 0, c > 1 ? SY * dy : 0);
    }
  })();
  var FALL = new Float32Array(256); (function () { for (var d = 0; d <= RANGE; d++) { var v = 1 - d / RANGE; FALL[d] = v * v * (3 - 2 * v); } })();
  var EDGE_CELL = new Uint8Array(PN).fill(1); (function () { for (var i = 0; i < N; i++) EDGE_CELL[PAD[i]] = 0; })();
  function seed(p, d) { if (d < dist[p]) { dist[p] = d; buckets[d].push(p); } }
  function bakeLamps() {
    var i, p, d, k, a, b, x, y, z; lamps.length = 0; dist.fill(255);
    for (i = 0; i < N; i++) {
      var K = key[i], id = K & 255; if (!id) continue;
      if (id === LANTERN) { lamps.push(i); seed(PAD[i], 0); }
      else if ((K >> 12 & 31) === GLOW && P[SF.PIECES[id].id].colorable) { p = PAD[i]; if (opq[p]) { for (k = 0; k < 6; k++) if (!opq[p + OFF[k]] && !EDGE_CELL[p + OFF[k]]) seed(p + OFF[k], 9); } else seed(p, 9); }
    }
    for (d = 0; d < RANGE; d++) {
      var Q = buckets[d];
      for (k = 0; k < Q.length; k++) {
        p = Q[k]; if (dist[p] !== d || EDGE_CELL[p]) continue;
        for (a = 0; a < NB.length; a += 5) {
          b = p + NB[a]; var nd = d + NB[a + 1]; if (nd >= RANGE || nd >= dist[b] || opq[b]) continue;
          if (NB[a + 1] > 3) { var open = 0, need = 0, o; for (var m = 2; m < 5; m++) if ((o = NB[a + m])) { need++; if (!opq[p + o]) open++; } if (open < need - 1) continue; }
          dist[b] = nd; buckets[nd].push(b);
        }
      }
      Q.length = 0;
    }
    lampWas.set(lamp);
    for (p = SY; p < PN; p++) { var v = FALL[dist[p]]; if (room[p]) v = 1 - (1 - v) * 0.66; lamp[p] = v; }
    /* doors, ramps, roofs: take what their sides get */
    for (i = 0; i < N; i++) { p = PAD[i]; if (opq[p] && !cube[p]) { a = Math.max(lamp[p + SX], lamp[p - SX], lamp[p + SZ], lamp[p - SZ], lamp[p + SY]); lamp[p] = a * 0.85; } else if (cube[p]) lamp[p] = 0; }
    for (i = 0, y = 0; y < H; y++) for (z = 0; z < D; z++) for (x = 0; x < W; x++, i++) { p = PAD[i]; if (Math.abs(lamp[p] - lampWas[p]) > 0.012) litCell(x, y, z, p); }
  }
  /* the light of a cell changed: which meshes can show it? */
  var NEAR = []; (function () { for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) for (var dx = -1; dx <= 1; dx++) NEAR.push([dx, dz, dx + SZ * dz + SY * dy]); })();
  function litCell(x, y, z, p) {
    for (var k = 0; k < 27; k++) { var q = p + NEAR[k][2]; if (q >= SY && q < PN && gid[q]) mark(chunkP, x + NEAR[k][0], z + NEAR[k][1], 1); }
    if (y === 0) for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) mark(groundP, x + a, z + b, 1);
  }

  /* corner light of face f of cell p at side (ob, oc): LA ambient occlusion, LU lamp, LV sun */
  var LA = 1, LU = 0, LV = 1, AO = [1, 0.88, 0.75, 0.62];
  function corner(a, ob, oc) {                       /* a = the cell in front of the face */
    var p1 = a + ob, p2 = a + oc, p3 = p1 + oc, k1 = kao[p1], k2 = kao[p2], u = 0, v = 0, k = 0;
    LA = AO[k1 && k2 ? 3 : k1 + k2 + kao[p3]];
    if (!opq[a]) { u = lamp[a]; v = sun[a]; k = 1; }
    if (!opq[p1]) { u += lamp[p1]; v += sun[p1]; k++; }
    if (!opq[p2]) { u += lamp[p2]; v += sun[p2]; k++; }
    if (!opq[p3] && !(opq[p1] && opq[p2])) { u += lamp[p3]; v += sun[p3]; k++; }
    if (k) { LU = u / k; LV = v / k; } else { LU = lamp[a]; LV = sun[a]; }
  }

  /* smooth light at a world point -> LU, LV */
  function sample(px, py, pz) {
    var gx = px - 0.5, gy = Math.max(0, Math.min(H - 1.001, py - 0.5)), gz = pz - 0.5, x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz), fx = gx - x0, fy = gy - y0, fz = gz - z0, wS = 0, s = 0, l = 0;
    for (var k = 0; k < 8; k++) {
      var x = x0 + (k & 1), y = y0 + (k >> 1 & 1), z = z0 + (k >> 2), w = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy) * (k & 4 ? fz : 1 - fz);
      if (w <= 0) continue;
      if (x < -1 || z < -1 || x > W || z > D) { wS += w; s += w; continue; }
      var p = PI(x, y, z); if (opq[p]) continue;
      wS += w; s += w * sun[p]; l += w * lamp[p];
    }
    if (wS > 0.02) { LU = l / wS; LV = s / wS; }
    else { x = Math.floor(px); z = Math.floor(pz); y = SF.clamp(Math.floor(py), 0, H - 1); p = x < 0 || z < 0 || x >= W || z >= D ? -1 : PI(x, y, z); LU = p < 0 ? 0 : lamp[p]; LV = p < 0 ? 1 : sun[p]; }
  }

  /* =====================================================================
   * BLOCKS: a chamfered cube, 44 triangles, minus everything nobody can see
   * ===================================================================== */
  /* canonical vertices: face f, corner k (bit 0 = side of axis b, bit 1 = side of axis c), b = a+1, c = a+2 */
  function ci(axis, ax1, s1, s2) { return ax1 === (axis + 1) % 3 ? s1 + 2 * s2 : s2 + 2 * s1; }
  function canon(v) { var f = v >> 2, k = v & 3, a = f >> 1, q = [0, 0, 0]; q[a] = f & 1 ? -0.5 : 0.5; q[(a + 1) % 3] = (k & 1 ? 1 : -1) * (0.5 - R); q[(a + 2) % 3] = (k & 2 ? 1 : -1) * (0.5 - R); return q; }
  function wind(i, j, k, ref) {
    var A = canon(i), B = canon(j), C = canon(k), ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], wx = C[0] - A[0], wy = C[1] - A[1], wz = C[2] - A[2];
    return (uy * wz - uz * wy) * ref[0] + (uz * wx - ux * wz) * ref[1] + (ux * wy - uy * wx) * ref[2] >= 0 ? [i, j, k] : [i, k, j];
  }
  var FA = [], FB = [], RINGS = [], EDGES = [], CORNERS = [];
  (function () {
    for (var f = 0; f < 6; f++) {
      var o = f * 4, N0 = AXN[f];
      FA.push(wind(o, o + 1, o + 3, N0).concat(wind(o, o + 3, o + 2, N0))); FB.push(wind(o, o + 1, o + 2, N0).concat(wind(o + 1, o + 3, o + 2, N0)));
      RINGS.push(f & 1 ? [o, o + 2, o + 3, o + 1] : [o, o + 1, o + 3, o + 2]);
      for (var g = (f | 1) + 1; g < 6; g++) {
        var af = f >> 1, ag = g >> 1, e = 3 - af - ag, sf = f & 1 ? 0 : 1, sg = g & 1 ? 0 : 1, ref = [N0[0] + AXN[g][0], N0[1] + AXN[g][1], N0[2] + AXN[g][2]];
        var f0 = o + ci(af, ag, sg, 0), f1 = o + ci(af, ag, sg, 1), g0 = g * 4 + ci(ag, af, sf, 0), g1 = g * 4 + ci(ag, af, sf, 1);
        EDGES.push({ f: f, g: g, off: OFF[f] + OFF[g], t: wind(f0, f1, g1, ref).concat(wind(f0, g1, g0, ref)), pair: [f0, g0, f1, g1], axis: e });
      }
    }
    for (var k = 0; k < 8; k++) {
      var x = k & 1 ? 0 : 1, y = k & 2 ? 2 : 3, z = k & 4 ? 4 : 5, vx = x * 4 + ci(0, 1, y === 2 ? 1 : 0, z === 4 ? 1 : 0), vy = y * 4 + ci(1, 2, z === 4 ? 1 : 0, x === 0 ? 1 : 0), vz = z * 4 + ci(2, 0, x === 0 ? 1 : 0, y === 2 ? 1 : 0);
      CORNERS.push({ f: [x, y, z], v: [vx, vy, vz], t: wind(vx, vy, vz, [AXN[x][0], AXN[y][1], AXN[z][2]]) });
    }
  })();
  var VP = new Float32Array(72), VA = new Float32Array(24), VU = new Float32Array(24), VV = new Float32Array(24), col = [0, 0, 0], topCol = [0, 0, 0], c0 = [0, 0, 0], c1 = [0, 0, 0], c2 = [0, 0, 0];
  function putV(i, c) { var N0 = AXN[i >> 2]; vtx(VP[i * 3], VP[i * 3 + 1], VP[i * 3 + 2], N0[0], N0[1], N0[2], c, VA[i], VU[i], VV[i]); }
  function putT(t, k, c) { putV(t[k], c); putV(t[k + 1], c); putV(t[k + 2], c); }
  function openLight(p, a, b, c) {                   /* light at the bottom of a groove: any open cell that looks into it */
    var q = p + a + b; if (cube[q]) { q = p + a + c; if (cube[q]) { q = p + b + c; if (cube[q]) q = p + a + b + c; } }
    if (cube[q]) { LU = 0; LV = 0.5; } else { LU = lamp[q]; LV = sun[q]; }
  }
  function block(p, x, y, z, K) {
    var cov = 0, f, k, i, a, b, c, glow = (K >> 12 & 31) === GLOW;
    for (f = 0; f < 6; f++) if (cube[p + OFF[f]]) cov |= 1 << f;
    if (cov === 63) { for (k = 0; k < 12 && cube[p + EDGES[k].off]; k++); if (k === 12) { for (k = 0; k < 8 && cube[p + OFF[CORNERS[k].f[0]] + OFF[CORNERS[k].f[1]] + OFF[CORNERS[k].f[2]]]; k++); if (k === 8) return; } }
    space(14 * 3 * 80);
    var fused = y === 0 ? 8 : 0, j = glow ? 1.04 : 0.955 + 0.09 * hash3(x, y, z), C = baseCol(K >> 12 & 31, x, y, z);
    col[0] = C[0] * j; col[1] = C[1] * j; col[2] = C[2] * j;
    mixTo(topCol, col, col, 0);
    if (K >> 20 & 1) mixTo(topCol, col, CREAM, 0.42); else if (room[p + SY]) mixTo(topCol, col, WARM, 0.42);
    var ctr0 = x + 0.5, ctr1 = y + 0.5, ctr2 = z + 0.5;
    for (f = 0; f < 6; f++) {
      if (fused >> f & 1) continue;
      a = f >> 1; b = (a + 1) % 3; c = (a + 2) % 3; var open = !(cov >> f & 1), s = f & 1 ? -0.5 : 0.5;
      for (k = 0; k < 4; k++) {
        i = f * 4 + k; var sb = k & 1 ? 1 : -1, sc = k & 2 ? 1 : -1, v = i * 3;
        VP[v + a] = s; VP[v + b] = sb * (0.5 - (sb < 0 && b === 1 && fused ? 0 : R)); VP[v + c] = sc * (0.5 - (sc < 0 && c === 1 && fused ? 0 : R));
        VP[v] += ctr0; VP[v + 1] += ctr1; VP[v + 2] += ctr2;
        if (open) { corner(p + OFF[f], sb * (b === 0 ? SX : b === 1 ? SY : SZ), sc * (c === 0 ? SX : c === 1 ? SY : SZ)); VA[i] = LA; VU[i] = LU; VV[i] = LV; if (glow) { VA[i] = 1; VU[i] = VV[i] = 1; } }
      }
    }
    for (f = 0; f < 6; f++) if (!(cov >> f & 1)) {
      var o = f * 4, cc = f === 2 ? topCol : col, l0 = VA[o] * (VV[o] + VU[o]), l1 = VA[o + 1] * (VV[o + 1] + VU[o + 1]), l2 = VA[o + 2] * (VV[o + 2] + VU[o + 2]), l3 = VA[o + 3] * (VV[o + 3] + VU[o + 3]), warp = l0 + l3 - l1 - l2;
      if (warp > 0.16 || warp < -0.16) {               /* uneven light: a middle vertex hides the diagonal */
        var r = RINGS[f], N0 = AXN[f], mx = (VP[o * 3] + VP[o * 3 + 9]) / 2, my = (VP[o * 3 + 1] + VP[o * 3 + 10]) / 2, mz = (VP[o * 3 + 2] + VP[o * 3 + 11]) / 2;
        var ma = (VA[o] + VA[o + 1] + VA[o + 2] + VA[o + 3]) / 4, mu = (VU[o] + VU[o + 1] + VU[o + 2] + VU[o + 3]) / 4, mv = (VV[o] + VV[o + 1] + VV[o + 2] + VV[o + 3]) / 4;
        for (k = 0; k < 4; k++) { putV(r[k], cc); putV(r[(k + 1) & 3], cc); vtx(mx, my, mz, N0[0], N0[1], N0[2], cc, ma, mu, mv); }
      } else { var t = warp >= 0 ? FA[f] : FB[f]; putT(t, 0, cc); putT(t, 3, cc); }
    }
    /* where four blocks of a wall meet, the two grooves are mitred into the grid corner: no corner pieces needed */
    var mitre = 0;
    for (k = 0; k < 8; k++) {
      var Cm = CORNERS[k].f, open1 = -1, nCov = 0; for (i = 0; i < 3; i++) if (cov >> Cm[i] & 1) nCov++; else open1 = i;
      if (nCov !== 2 || (fused >> Cm[1] & 1)) continue; var a2 = (open1 + 1) % 3, b2 = (open1 + 2) % 3; if (!cube[p + OFF[Cm[a2]] + OFF[Cm[b2]]]) continue;
      mitre |= 1 << k; VP[CORNERS[k].v[a2] * 3 + b2] += AXN[Cm[b2]][b2] * R; VP[CORNERS[k].v[b2] * 3 + a2] += AXN[Cm[a2]][a2] * R;
    }
    for (k = 0; k < 12; k++) {
      var E = EDGES[k], cf = cov >> E.f & 1, cg = cov >> E.g & 1; if ((fused >> E.f & 1) || (fused >> E.g & 1)) continue;
      if (cf && cg) { var q = p + E.off; if (cube[q]) continue; for (i = 0; i < 4; i++) { var w = E.pair[i]; VA[w] = glow ? 1 : 0.62; VU[w] = glow ? 1 : lamp[q]; VV[w] = glow ? 1 : sun[q]; } }
      else if (cf || cg) for (i = 0; i < 4; i += 2) { var to = E.pair[cf ? i : i + 1], fr = E.pair[cf ? i + 1 : i]; VA[to] = glow ? 0.92 : VA[fr] * 0.7; VU[to] = VU[fr]; VV[to] = VV[fr]; }
      putT(E.t, 0, E.f === 2 || E.g === 2 ? (cov >> 2 & 1 ? col : topCol) : col); putT(E.t, 3, E.f === 2 || E.g === 2 ? (cov >> 2 & 1 ? col : topCol) : col);
    }
    for (k = 0; k < 8; k++) {
      var CR = CORNERS[k], fx = CR.f[0], fy = CR.f[1], fz = CR.f[2]; if ((fused >> fy & 1) || (mitre >> k & 1)) continue;
      var x1 = cov >> fx & 1, y1 = cov >> fy & 1, z1 = cov >> fz & 1, ox = OFF[fx], oy = OFF[fy], oz = OFF[fz];
      if (x1 && y1 && z1) { if (cube[p + ox + oy] && cube[p + ox + oz] && cube[p + oy + oz] && cube[p + ox + oy + oz]) continue; openLight(p, ox, oy, oz); }
      else if (!x1) { LU = VU[CR.v[0]]; LV = VV[CR.v[0]]; } else if (!y1) { LU = VU[CR.v[1]]; LV = VV[CR.v[1]]; } else { LU = VU[CR.v[2]]; LV = VV[CR.v[2]]; }
      if (glow) LU = LV = 1;
      if (x1) { VA[CR.v[0]] = 0.66; VU[CR.v[0]] = LU; VV[CR.v[0]] = LV; } if (y1) { VA[CR.v[1]] = 0.66; VU[CR.v[1]] = LU; VV[CR.v[1]] = LV; } if (z1) { VA[CR.v[2]] = 0.66; VU[CR.v[2]] = LU; VV[CR.v[2]] = LV; }
      putT(CR.t, 0, fy === 2 && !y1 ? topCol : col);
      /* where four blocks meet: my quarter of the little dimple's floor (a missing fourth block leaves an open groove instead) */
      for (i = 0; i < 3; i++) {
        var fo = CR.f[i], s2 = CR.f[(i + 1) % 3], t2 = CR.f[(i + 2) % 3]; if (!(cov >> s2 & 1) || !(cov >> t2 & 1) || !cube[p + OFF[s2] + OFF[t2]]) continue;
        c0[0] = x + (fx ? 0 : 1); c0[1] = y + (fy === 2 ? 1 : 0); c0[2] = z + (fz === 4 ? 1 : 0); c0[fo >> 1] -= AXN[fo][fo >> 1] * R;
        c1[0] = c2[0] = c0[0]; c1[1] = c2[1] = c0[1]; c1[2] = c2[2] = c0[2]; c1[t2 >> 1] -= AXN[t2][t2 >> 1] * R; c2[s2 >> 1] -= AXN[s2][s2 >> 1] * R;
        /* s2, t2 follow fo cyclically, so the handedness is the product of the three signs */
        var sg = ((fo ^ s2 ^ t2) & 1) ? 1 : -1, A = sg > 0 ? c1 : c2, B = sg > 0 ? c2 : c1, Nn = AXN[fo], al = glow ? 0.9 : 0.64;
        vtx(c0[0], c0[1], c0[2], Nn[0], Nn[1], Nn[2], col, al, LU, LV); vtx(A[0], A[1], A[2], Nn[0], Nn[1], Nn[2], col, al, LU, LV); vtx(B[0], B[1], B[2], Nn[0], Nn[1], Nn[2], col, al, LU, LV);
      }
    }
  }

  /* =====================================================================
   * ROOF: one cell of a pillowy tiled roof. Slopes down to every open side
   * with a small overhang, runs level into other roofs and walls.
   * ===================================================================== */
  var OVER = 0.15, PROF = [0.30, 0.48, 0.78, 0.91, 0.97, 1.0], PD = [-OVER, 0, 0.25, 0.5, 0.75, 1.0];
  var DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1], DO = [SX, SZ, -SX, -SZ];
  function profile(d) { for (var k = 1; k < 6; k++) if (d <= PD[k]) return PROF[k - 1] + (PROF[k] - PROF[k - 1]) * (d - PD[k - 1]) / (PD[k] - PD[k - 1]); return 1; }
  function slope(d) { return d < 0.25 ? 1.2 : d < 0.5 ? 0.62 : d < 0.75 ? 0.3 : d < 1 ? 0.14 : 0.05; }   /* one value per tile row, or the two halves of a tile differ */
  var st = [0, 0, 0, 0], di = [0, 0, 0, 0], GP = new Float32Array(75), LT = new Float32Array(12), rc = [0, 0, 0], tn = [0, 0, 0], bn = [0, 0, 0];
  function roofState(p) { return gid[p] === ROOF ? 1 : kao[p] ? 2 : 0; }
  function sideDist(d, x, z) { return d === 0 ? 0.5 - x : d === 1 ? 0.5 - z : d === 2 ? x + 0.5 : z + 0.5; }
  function roofH(x, z) {                             /* sets rs = the side the tiles run down to */
    var h = 1, k, d; rs = -1; rd = 9;
    for (k = 0; k < 4; k++) if (!st[k]) { d = sideDist(k, x, z); if (d < rd) { rd = d; rs = k; } }
    for (k = 0; k < 4; k++) if (di[k]) { var a = sideDist(k, x, z), b = sideDist((k + 1) & 3, x, z); d = Math.max(a, b); if (d < rd - 1e-6) { rd = d; rs = a > b ? k : (k + 1) & 3; } }
    if (rs >= 0) h = profile(rd); return h;
  }
  var rs = -1, rd = 9;
  function lightAt(x, z) { var a = SF.clamp(x + 0.5, 0, 1), b = SF.clamp(z + 0.5, 0, 1); for (var k = 0; k < 3; k++) { var u = LT[k] * (1 - a) + LT[3 + k] * a, v = LT[6 + k] * (1 - a) + LT[9 + k] * a, w = u * (1 - b) + v * b; if (k === 0) LA = w; else if (k === 1) LU = w; else LV = w; } }
  function floorLight(p) { for (var k = 0; k < 4; k++) { corner(p, k & 1 ? SX : -SX, k & 2 ? SZ : -SZ); LT[k * 3] = LA; LT[k * 3 + 1] = LU; LT[k * 3 + 2] = LV; } }
  function roof(p, x, y, z, K) {
    var k, i, j, q, C = baseCol(K >> 12 & 31, x, y, z), glow = (K >> 12 & 31) === GLOW; space(14 * 3 * 100);
    for (k = 0; k < 4; k++) st[k] = roofState(p + DO[k]);
    for (k = 0; k < 4; k++) di[k] = st[k] === 1 && st[(k + 1) & 3] === 1 && !roofState(p + DO[k] + DO[(k + 1) & 3]);
    if (cube[p + SY]) { for (k = 0; k < 12; k++) LT[k] = k % 3 ? (k % 3 === 1 ? lamp[p] : sun[p]) : 0.8; } else floorLight(p + SY);
    if (glow) LT.fill(1);
    /* something stands on it and no side shows: nobody sees the tiles */
    var buried = cube[p + SY] && st[0] && st[1] && st[2] && st[3] && !(di[0] || di[1] || di[2] || di[3]);
    if (!buried) for (j = 0; j < 5; j++) for (i = 0; i < 5; i++) {
      var gx = i / 4 - 0.5, gz = j / 4 - 0.5; q = (j * 5 + i) * 3;
      if (i === 4 && !st[0]) gx += OVER; if (i === 0 && !st[2]) gx -= OVER; if (j === 4 && !st[1]) gz += OVER; if (j === 0 && !st[3]) gz -= OVER;
      GP[q] = gx; GP[q + 1] = roofH(gx, gz); GP[q + 2] = gz;
    }
    if (!buried) for (j = 0; j < 4; j++) for (i = 0; i < 4; i++) {
      var A = j * 5 + i, B = A + 1, E = A + 5, X = A + 6, flip = (i < 2) === (j < 2);          /* diagonals point at the middle: clean hips */
      if (flip) { tile(A, E, X, x, y, z, C); tile(A, X, B, x, y, z, C); } else { tile(A, E, B, x, y, z, C); tile(B, E, X, x, y, z, C); }
    }
    mixTo(rc, C, [0.36, 0.22, 0.20], 0.28);
    for (k = 0; k < 4; k++) {
      if (st[k] === 1) continue;
      var nx = DX[k], nz = DZ[k], tx = -nz, tz = nx, sp = p + DO[k], dk = opq[sp], u = glow ? 1 : dk ? lamp[p] : lamp[sp], v = glow ? 1 : dk ? sun[p] : sun[sp], cx = x + 0.5, cz = z + 0.5;
      var e0 = 0.5 + (st[(k + 3) & 3] ? 0 : OVER), e1 = 0.5 + (st[(k + 1) & 3] ? 0 : OVER);    /* t runs towards side k+1 */
      if (st[k] === 2) { wall(cx, y, cz, nx, nz, tx, tz, 0.5, 0, 0.5, 1, 0.5, 0.5, nx, 0, nz, C, 0.8, u, v); continue; }
      var o = 0.5 + OVER, top = PROF[0], bot = top - 0.13;
      wall(cx, y, cz, nx, nz, tx, tz, o, bot, o, top, e0, e1, nx, 0.15, nz, C, 1.05, u, v);               /* rounded lip */
      wall(cx, y, cz, nx, nz, tx, tz, 0.5, bot + 0.02, o, bot, e0, e1, nx * 0.2, -1, nz * 0.2, rc, 0.8, u, v); /* soffit */
      wall(cx, y, cz, nx, nz, tx, tz, 0.5, 0, 0.5, bot + 0.02, 0.5, 0.5, nx, 0, nz, rc, 0.85, u, v);
      for (j = 0; j < 2; j++) {                       /* close the end of the eave where it does not go on */
        var s = j ? 1 : -1, side = (k + (j ? 1 : 3)) & 3; if (!st[side] || (st[side] === 1 && !roofState(p + DO[side] + DO[k]))) continue;
        var ex = cx + tx * s * 0.5, ez = cz + tz * s * 0.5, P4 = [[0.5, bot + 0.02], [o, bot], [o, top], [0.5, PROF[1] - 0.04]];
        for (i = 1; i < 3; i++) { var a1 = P4[s > 0 ? i + 1 : i], b1 = P4[s > 0 ? i : i + 1]; [P4[0], a1, b1].forEach(function (m) { vtx(ex + nx * m[0], y + m[1], ez + nz * m[0], tx * s, 0, tz * s, C, 0.85, u, v); }); }
      }
    }
    if (!cube[p - SY]) {                              /* ceiling */
      q = p - SY; u = glow ? 1 : opq[q] ? 0 : lamp[q]; v = glow ? 1 : opq[q] ? 0.4 : sun[q]; mixTo(rc, C, CREAM, 0.45);
      var X0 = x, X1 = x + 1, Z0 = z, Z1 = z + 1, L = [[X0, Z0], [X1, Z0], [X1, Z1], [X0, Z0], [X1, Z1], [X0, Z1]]; for (k = 0; k < 6; k++) vtx(L[k][0], y + 0.001, L[k][1], 0, -1, 0, rc, 0.86, u, v);
    }
  }
  /* a strip from (a,ya) to (b,yb) out along n, wide along t; faces (qx,qy,qz) */
  function wall(cx, y, cz, nx, nz, tx, tz, a, ya, b, yb, e0, e1, qx, qy, qz, C, sh, u, v) {
    var l = Math.hypot(qx, qy, qz), x0 = cx + nx * a - tx * e0, z0 = cz + nz * a - tz * e0, x1 = cx + nx * a + tx * e1, z1 = cz + nz * a + tz * e1, x2 = cx + nx * b + tx * e1, z2 = cz + nz * b + tz * e1, x3 = cx + nx * b - tx * e0, z3 = cz + nz * b - tz * e0;
    qx /= l; qy /= l; qz /= l; ya += y; yb += y;
    /* winding: t x up = n here, so (0,1,2) faces n when b is above a; the soffit runs the other way */
    var ux = x1 - x0, uz = z1 - z0, wx = x2 - x0, wy = yb - ya, wz = z2 - z0, d = -uz * wy * qx + (uz * wx - ux * wz) * qy + ux * wy * qz;
    if (d >= 0) { vtx(x0, ya, z0, qx, qy, qz, C, sh, u, v); vtx(x1, ya, z1, qx, qy, qz, C, sh, u, v); vtx(x2, yb, z2, qx, qy, qz, C, sh, u, v); vtx(x0, ya, z0, qx, qy, qz, C, sh, u, v); vtx(x2, yb, z2, qx, qy, qz, C, sh, u, v); vtx(x3, yb, z3, qx, qy, qz, C, sh, u, v); }
    else { vtx(x0, ya, z0, qx, qy, qz, C, sh, u, v); vtx(x2, yb, z2, qx, qy, qz, C, sh, u, v); vtx(x1, ya, z1, qx, qy, qz, C, sh, u, v); vtx(x0, ya, z0, qx, qy, qz, C, sh, u, v); vtx(x3, yb, z3, qx, qy, qz, C, sh, u, v); vtx(x2, yb, z2, qx, qy, qz, C, sh, u, v); }
  }
  var TV = [0, 0, 0];
  function tile(A, B, E, x, y, z, C) {
    TV[0] = A; TV[1] = B; TV[2] = E;
    var mx = (GP[A * 3] + GP[B * 3] + GP[E * 3]) / 3, mz = (GP[A * 3 + 2] + GP[B * 3 + 2] + GP[E * 3 + 2]) / 3; roofH(mx, mz);
    var s = rs < 0 || rd > 1 ? 1 : rs, along = rs < 0 ? 0.5 - mz : rd, flat = rs < 0, row = Math.max(0, Math.min(3, Math.floor(SF.clamp(along, 0, 0.999) * 4)));
    var tang = s & 1 ? mx : mz, tg = Math.floor(((s & 1 ? x : z) + SF.clamp(tang + 0.5, 0, 0.999)) * 4), colI = Math.floor((tg + (row & 1)) / 2), tone = 0.95 + 0.11 * hash3(colI, row + 7 * y, (s & 1 ? z : x) + 31 * s);
    var sl = flat ? 0.05 : slope(rd), nx = DX[s] * sl, nz = DZ[s] * sl, l = Math.hypot(nx, 1, nz);
    for (var k = 0; k < 3; k++) {
      var q = TV[k] * 3, px = GP[q], pz = GP[q + 2], d = flat ? 0.5 - pz : sideDist(s, px, pz), tq = Math.round(((s & 1 ? x + px : z + pz) + 0.5) * 4) + (row & 1);
      var g = d * 4 - row; g = d < 0 ? 0 : SF.clamp(g, 0, 1);                                       /* 0 at the lip of a tile row, 1 where the next row covers it */
      lightAt(px, pz); vtx(x + 0.5 + px, y + GP[q + 1], z + 0.5 + pz, nx / l, 1 / l, nz / l, C, tone * (1.10 - 0.22 * g) * (tq & 1 ? 1.05 : 0.88) * LA, LU, LV);
    }
  }

  /* =====================================================================
   * RUG: a thin joined carpet with a border and a diamond in every cell
   * ===================================================================== */
  var RG = [-0.5, -0.33, 0.33, 0.5], rb = [0, 0, 0], RX = [0, 0, 0, 0], RZ = [0, 0, 0, 0];
  function rug(p, x, y, z, K) {
    var C = baseCol(K >> 12 & 31, x, y, z), k, i, j, h = y + 0.045, jn = 0, glow = (K >> 12 & 31) === GLOW; space(14 * 3 * 40); floorLight(p); if (glow) LT.fill(1);
    for (k = 0; k < 4; k++) if (gid[p + DO[k]] === RUG) jn |= 1 << k;
    mixTo(rb, C, CREAM, 0.62); mixTo(rc, C, [0.30, 0.16, 0.22], 0.12);
    for (i = 0; i < 4; i++) { RX[i] = RG[i]; RZ[i] = RG[i]; }
    if (!(jn & 1)) RX[3] = 0.45; if (!(jn & 4)) RX[0] = -0.45; if (!(jn & 2)) RZ[3] = 0.45; if (!(jn & 8)) RZ[0] = -0.45;
    for (j = 0; j < 3; j++) for (i = 0; i < 3; i++) {
      var bx = i === 0 ? !(jn & 4) : i === 2 ? !(jn & 1) : false, bz = j === 0 ? !(jn & 8) : j === 2 ? !(jn & 2) : false, edge = bx || bz;
      if (!edge && i !== 1 && j !== 1) edge = gid[p + (i ? SX : -SX) + (j ? SZ : -SZ)] !== RUG;     /* inner corner of an L */
      flatQuad(x + 0.5 + RX[i], z + 0.5 + RZ[j], x + 0.5 + RX[i + 1], z + 0.5 + RZ[j + 1], h, edge ? rb : C, x, z);
    }
    var M4 = [[0.2, 0], [0, -0.2], [-0.2, 0], [0, 0.2]]; lightAt(0, 0);
    for (k = 0; k < 2; k++) [M4[0], M4[k + 1], M4[k + 2]].forEach(function (m) { vtx(x + 0.5 + m[0], h + 0.006, z + 0.5 + m[1], 0, 1, 0, rb, LA, LU, LV); });
    for (k = 0; k < 4; k++) if (!(jn >> k & 1)) wall(x + 0.5, y, z + 0.5, DX[k], DZ[k], -DZ[k], DX[k], 0.45, 0, 0.45, 0.045, jn >> ((k + 3) & 3) & 1 ? 0.5 : 0.45, jn >> ((k + 1) & 3) & 1 ? 0.5 : 0.45, DX[k], 0.5, DZ[k], rb, 0.8 * LA, LU, LV);
  }
  function flatQuad(x0, z0, x1, z1, y, C, cx, cz) {
    var a = [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]];
    for (var k = 0; k < 6; k++) { lightAt(a[k][0] - cx - 0.5, a[k][1] - cz - 0.5); vtx(a[k][0], y, a[k][1], 0, 1, 0, C, LA, LU, LV); }
  }

  /* =====================================================================
   * MODEL PIECES: baked once per (id, variant, colour, rotation), then copied.
   * The models are made for close-ups (up to 2000 triangles) and a resting piece
   * is a cell among a thousand. So here they are built with fewer sides, faces
   * nobody can see are dropped, and edges go as long as the shape stays the same.
   * ===================================================================== */
  var SLACK = 6e-6, LOOSE = { window: 20, flowers: 20, lantern: 12, door: 8 }, slack = SLACK;                                 /* how much shape an edge may cost */
  /* which triangles show from the sides and above: 17 little id-buffers. Neighbours of a visible one stay too */
  function visible(T, nt, V, nv) {
    var S = 72, zb = new Float32Array(S * S), ib = new Int32Array(S * S), seen = new Uint8Array(nt), vs = new Uint8Array(nv), sx = new Float32Array(nv), sy = new Float32Array(nv), sz = new Float32Array(nv), i, k;
    for (var w = 0; w < 17; w++) {
      var el = w === 16 ? 1.57 : [0.08, 0.65][w >> 3], az = (w & 7) * Math.PI / 4 + (w >> 3) * 0.39, ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az); zb.fill(-9); ib.fill(-1);
      for (i = 0; i < nv; i++) { var x = V[i * 3], y = V[i * 3 + 1] - 0.5, z = V[i * 3 + 2], f = x * sa + z * ca; sx[i] = (x * ca - z * sa) * S * 0.56 + S / 2; sy[i] = (y * ce - f * se) * S * 0.56 + S / 2; sz[i] = f * ce + y * se; }
      for (i = 0; i < nt; i++) {
        var a = T[i * 3], b = T[i * 3 + 1], c = T[i * 3 + 2], ax = sx[a], ay = sy[a], bx = sx[b] - ax, by = sy[b] - ay, cx = sx[c] - ax, cy = sy[c] - ay, ar = bx * cy - by * cx; if (ar < 1e-7) continue;
        var x0 = Math.max(0, Math.ceil(Math.min(0, bx, cx) + ax - 0.5)), x1 = Math.min(S - 1, Math.floor(Math.max(0, bx, cx) + ax - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(0, by, cy) + ay - 0.5)), y1 = Math.min(S - 1, Math.floor(Math.max(0, by, cy) + ay - 0.5));
        for (y = y0; y <= y1; y++) for (x = x0; x <= x1; x++) { var px = x + 0.5 - ax, py = y + 0.5 - ay, v = (px * cy - py * cx) / ar, u = (bx * py - by * px) / ar; if (u < 0 || v < 0 || u + v > 1) continue; var d = sz[a] + (sz[b] - sz[a]) * v + (sz[c] - sz[a]) * u, q = y * S + x; if (d > zb[q]) { zb[q] = d; ib[q] = i; } }
      }
      for (k = 0; k < S * S; k++) if (ib[k] >= 0) seen[ib[k]] = 1;
    }
    for (i = 0; i < nt; i++) if (seen[i]) vs[T[i * 3]] = vs[T[i * 3 + 1]] = vs[T[i * 3 + 2]] = 1;
    for (i = 0; i < nt; i++) if (!seen[i] && vs[T[i * 3]] + vs[T[i * 3 + 1]] + vs[T[i * 3 + 2]] > 2) {
      a = T[i * 3] * 3; b = T[i * 3 + 1] * 3; c = T[i * 3 + 2] * 3; var ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], wx = V[c] - V[a], wy = V[c + 1] - V[a + 1], wz = V[c + 2] - V[a + 2], X = uy * wz - uz * wy, Y = uz * wx - ux * wz, Z = ux * wy - uy * wx;
      if (Y > -0.35 * Math.sqrt(X * X + Y * Y + Z * Z)) seen[i] = 1;
    }
    return seen;
  }
  /* data (14 floats a vertex) -> {pos, src: source vertex of every corner (its colour)} */
  function slim(A) {
    var nc = A.length / 14, map = new Map(), V = [], T = new Int32Array(nc), src = new Int32Array(nc), i, k, t, a, b;
    for (i = 0; i < nc; i++) { var o = i * 14, id = Math.round(A[o] * 4000) + ',' + Math.round(A[o + 1] * 4000) + ',' + Math.round(A[o + 2] * 4000), q = map.get(id); if (q == null) { q = V.length / 3; map.set(id, q); V.push(A[o], A[o + 1], A[o + 2]); } T[i] = q; src[i] = i; }
    var nv = V.length / 3, nt = nc / 3, live = visible(T, nt, V, nv), up = new Int32Array(nv), area = new Float32Array(nv), wt = new Float32Array(nt), count = 0, Q = new Float64Array(nv * 10), at = [], ver = new Int32Array(nv), gone = new Uint8Array(nv), lock = new Uint8Array(nv), heap = [], edges = new Map();
    for (i = 0; i < nv; i++) at.push([]);
    function plane(v, nx, ny, nz, d, w) { var m = v * 10; Q[m] += w * nx * nx; Q[m + 1] += w * nx * ny; Q[m + 2] += w * nx * nz; Q[m + 3] += w * nx * d; Q[m + 4] += w * ny * ny; Q[m + 5] += w * ny * nz; Q[m + 6] += w * ny * d; Q[m + 7] += w * nz * nz; Q[m + 8] += w * nz * d; Q[m + 9] += w * d * d; }
    var NN = [0, 0, 0, 0];
    function normal(p, q, r) { var ux = V[q * 3] - V[p * 3], uy = V[q * 3 + 1] - V[p * 3 + 1], uz = V[q * 3 + 2] - V[p * 3 + 2], wx = V[r * 3] - V[p * 3], wy = V[r * 3 + 1] - V[p * 3 + 1], wz = V[r * 3 + 2] - V[p * 3 + 2], x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.sqrt(x * x + y * y + z * z); NN[3] = l / 2; if (l > 0) { x /= l; y /= l; z /= l; } NN[0] = x; NN[1] = y; NN[2] = z; }
    function hue(t) { var o = src[t * 3] * 14; return A[o + 6] * 3 + A[o + 7] * 5 + A[o + 8] * 7; }
    function root(v) { while (up[v] !== v) v = up[v] = up[up[v]]; return v; }
    for (i = 0; i < nv; i++) up[i] = i;
    for (t = 0; t < nt; t++) { a = root(T[t * 3]); up[root(T[t * 3 + 1])] = a; up[root(T[t * 3 + 2])] = a; }
    /* small parts (petals, knobs, stars) count for more than their size, or they would melt first */
    var face = {}; for (t = 0; t < nt; t++) if (live[t]) { normal(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]); wt[t] = NN[3]; a = root(T[t * 3]); if (!face[a] || face[a][3] < NN[3]) face[a] = NN.slice(); }
    for (t = 0; t < nt; t++) if (live[t]) {
      normal(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]); o = t * 42; var fr = face[root(T[t * 3])];
      if (Math.abs(fr[0] * NN[0] + fr[1] * NN[1] + fr[2] * NN[2]) < 0.3 && !A[o + 9] && !A[o + 10] && !A[o + 11]) {     /* stickers: keep the face, drop the paper-thin sides */
        for (k = 0, a = 0; k < 3; k++) { b = T[t * 3 + k]; i = T[t * 3 + (k + 1) % 3]; a = Math.max(a, Math.hypot(V[b * 3] - V[i * 3], V[b * 3 + 1] - V[i * 3 + 1], V[b * 3 + 2] - V[i * 3 + 2])); }
        if (2 * NN[3] < a * 0.0165) { live[t] = 0; continue; }
      }
    }
    for (t = 0; t < nt; t++) if (live[t]) area[root(T[t * 3])] += wt[t];
    for (t = 0; t < nt; t++) if (live[t]) wt[t] = Math.pow(area[root(T[t * 3])] + 0.002, -0.75);
    for (t = 0; t < nt; t++) {
      if (!live[t]) continue; var p = T[t * 3], q1 = T[t * 3 + 1], r = T[t * 3 + 2]; if (p === q1 || q1 === r || p === r) { live[t] = 0; continue; }
      count++; normal(p, q1, r); var d0 = -(NN[0] * V[p * 3] + NN[1] * V[p * 3 + 1] + NN[2] * V[p * 3 + 2]);
      for (k = 0; k < 3; k++) { a = T[t * 3 + k]; b = T[t * 3 + (k + 1) % 3]; at[a].push(t); plane(a, NN[0], NN[1], NN[2], d0, (NN[3] + 1e-5) * wt[t]); var ek = a < b ? a * nv + b : b * nv + a, E = edges.get(ek); if (!E) edges.set(ek, [a, b, t, -1]); else { E[3] = t; if (E[0] === a) lock[a] = lock[b] = 1; } }   /* a folded fan: hands off */
    }
    edges.forEach(function (E) {                      /* open rims, sharp corners and colour borders hold their line */
      var sharp = false; if (E[3] >= 0) { normal(T[E[3] * 3], T[E[3] * 3 + 1], T[E[3] * 3 + 2]); var s0 = NN[0], s1 = NN[1], s2 = NN[2]; }
      normal(T[E[2] * 3], T[E[2] * 3 + 1], T[E[2] * 3 + 2]); if (E[3] >= 0) sharp = s0 * NN[0] + s1 * NN[1] + s2 * NN[2] < 0.3; if (E[3] >= 0 && !sharp && Math.abs(hue(E[2]) - hue(E[3])) < 0.02) return; var ex = V[E[1] * 3] - V[E[0] * 3], ey = V[E[1] * 3 + 1] - V[E[0] * 3 + 1], ez = V[E[1] * 3 + 2] - V[E[0] * 3 + 2], x = ey * NN[2] - ez * NN[1], y = ez * NN[0] - ex * NN[2], z = ex * NN[1] - ey * NN[0], l = Math.sqrt(x * x + y * y + z * z); if (l < 1e-9) return;
      x /= l; y /= l; z /= l; var d = -(x * V[E[0] * 3] + y * V[E[0] * 3 + 1] + z * V[E[0] * 3 + 2]), w = l * l * 6 * wt[E[2]]; plane(E[0], x, y, z, d, w); plane(E[1], x, y, z, d, w);
    });
    function err(a, b, x, y, z) { var s = 0; for (var h = 0; h < 2; h++) { var m = (h ? b : a) * 10; s += Q[m] * x * x + 2 * Q[m + 1] * x * y + 2 * Q[m + 2] * x * z + 2 * Q[m + 3] * x + Q[m + 4] * y * y + 2 * Q[m + 5] * y * z + 2 * Q[m + 6] * y + Q[m + 7] * z * z + 2 * Q[m + 8] * z + Q[m + 9]; } return s; }
    function push(a, b) {
      if (lock[a] || lock[b]) return;
      var ax = V[a * 3], ay = V[a * 3 + 1], az = V[a * 3 + 2], bx = V[b * 3], by = V[b * 3 + 1], bz = V[b * 3 + 2], l = (ax - bx) * (ax - bx) + (ay - by) * (ay - by) + (az - bz) * (az - bz), e0 = err(a, b, ax, ay, az), e1 = err(a, b, bx, by, bz), e2 = err(a, b, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), m = e2 <= e0 && e2 <= e1 ? 0.5 : e0 <= e1 ? 0 : 1, N1 = [Math.min(e0, e1, e2) + l * 2e-6, a, b, ver[a], ver[b], m], c = heap.length; heap.push(N1);
      while (c > 0) { var u = (c - 1) >> 1; if (heap[u][0] <= N1[0]) break; heap[c] = heap[u]; c = u; } heap[c] = N1;
    }
    function pop() { var top = heap[0], x = heap.pop(), c = 0, L = heap.length; if (L) { for (;;) { var m = c * 2 + 1; if (m >= L) break; if (m + 1 < L && heap[m + 1][0] < heap[m][0]) m++; if (heap[m][0] >= x[0]) break; heap[c] = heap[m]; c = m; } heap[c] = x; } return top; }
    edges.forEach(function (E) { push(E[0], E[1]); });
    function flips(v, w, x, y, z) { for (var h = 0; h < at[v].length; h++) { var t = at[v][h]; if (!live[t]) continue; var p = T[t * 3], q = T[t * 3 + 1], r = T[t * 3 + 2]; if (p === w || q === w || r === w) continue; normal(p, q, r); var nx = NN[0], ny = NN[1], nz = NN[2], o = v * 3, X = V[o], Y = V[o + 1], Z = V[o + 2]; V[o] = x; V[o + 1] = y; V[o + 2] = z; normal(p, q, r); V[o] = X; V[o + 1] = Y; V[o + 2] = Z; if (nx * NN[0] + ny * NN[1] + nz * NN[2] < 0.35) return true; } return false; }
    while (heap.length) {
      var e = pop(); if (e[0] > slack) break; a = e[1]; b = e[2]; if (gone[a] || gone[b] || ver[a] !== e[3] || ver[b] !== e[4]) continue;
      var x = V[a * 3] + (V[b * 3] - V[a * 3]) * e[5], y = V[a * 3 + 1] + (V[b * 3 + 1] - V[a * 3 + 1]) * e[5], z = V[a * 3 + 2] + (V[b * 3 + 2] - V[a * 3 + 2]) * e[5];
      if (flips(a, b, x, y, z) || flips(b, a, x, y, z)) continue;
      V[a * 3] = x; V[a * 3 + 1] = y; V[a * 3 + 2] = z; gone[b] = 1; ver[a]++; for (k = 0; k < 10; k++) Q[a * 10 + k] += Q[b * 10 + k];
      at[b].forEach(function (t) { if (!live[t]) return; for (var h = 0; h < 3; h++) if (T[t * 3 + h] === b) T[t * 3 + h] = a; if (T[t * 3] === T[t * 3 + 1] || T[t * 3 + 1] === T[t * 3 + 2] || T[t * 3] === T[t * 3 + 2]) { live[t] = 0; count--; } else at[a].push(t); });
      at[a] = at[a].filter(function (t) { return live[t]; }); var ring = new Set(); at[a].forEach(function (t) { for (var h = 0; h < 3; h++) if (T[t * 3 + h] !== a) ring.add(T[t * 3 + h]); }); ring.forEach(function (v) { push(a, v); });
    }
    /* new normals: smooth across soft bends, creased across sharp ones; outline normals always smooth */
    var out = [], from = [], comp = [], fn = new Float32Array(nt * 4); for (t = 0; t < nt; t++) if (live[t]) { normal(T[t * 3], T[t * 3 + 1], T[t * 3 + 2]); fn[t * 4] = NN[0]; fn[t * 4 + 1] = NN[1]; fn[t * 4 + 2] = NN[2]; fn[t * 4 + 3] = NN[3] + 1e-7; }
    for (t = 0; t < nt; t++) if (live[t]) for (k = 0; k < 3; k++) {
      if (!k) comp.push(root(T[t * 3])); var v = T[t * 3 + k], s = [0, 0, 0], u = [0, 0, 0], h, m;
      for (h = 0; h < at[v].length; h++) { m = at[v][h]; if (!live[m]) continue; var c = fn[m * 4] * fn[t * 4] + fn[m * 4 + 1] * fn[t * 4 + 1] + fn[m * 4 + 2] * fn[t * 4 + 2]; for (i = 0; i < 3; i++) { u[i] += fn[m * 4 + i]; if (c > 0.55) s[i] += fn[m * 4 + i] * fn[m * 4 + 3]; } }
      var ls = Math.hypot(s[0], s[1], s[2]) || 1, lu = Math.hypot(u[0], u[1], u[2]), hull = A[src[t * 3 + k] * 14 + 9] || A[src[t * 3 + k] * 14 + 10] || A[src[t * 3 + k] * 14 + 11] ? 1.15 : 0; if (lu < 1e-6) hull = 0; else hull /= lu;
      out.push(V[v * 3], V[v * 3 + 1], V[v * 3 + 2], s[0] / ls, s[1] / ls, s[2] / ls, 0, 0, 0, u[0] * hull, u[1] * hull, u[2] * hull, 0, 0); from.push(src[t * 3 + k]);
    }
    return { data: out, from: from, comp: comp, total: nc };
  }
  var TPL = {}, SHAPE = {}, warned = {};
  /* a builder with a thrifty hand: fewer sides on small round things, real bevels only on big boxes */
  var fine = null;
  var plain = 1;                                    /* 1, or less for pieces people plant by the dozen */
  function thrifty() {
    var b = fine(), P = {}; ['sphere', 'ellipsoid', 'dome', 'lathe', 'cylinder', 'torus', 'roundBox', 'disc'].forEach(function (k) { P[k] = b[k]; });
    function sides(r) { r *= plain; return r < 0.035 ? 4 : r < 0.09 ? 5 : r < 0.13 ? 6 : r < 0.21 ? 8 : r < 0.3 ? 10 : 12; }
    function rings(r) { return r < 0.09 ? 2 : r < 0.13 ? 3 : r < 0.21 ? 4 : 6; }
    function less(o, r, ring) { var q = Object.assign({}, o); q.seg = Math.min(o.seg || 12, sides(r)); if (ring) q.rings = Math.min(o.rings || 8, rings(r)); return q; }
    b.sphere = function (o) { return P.sphere.call(b, less(o, o.r * (o.scale ? Math.max(o.scale[0], o.scale[1], o.scale[2]) : 1), 1)); };
    b.ellipsoid = function (o) { return P.ellipsoid.call(b, less(o, o.radii.slice().sort()[1], 1)); };
    b.lathe = function (o) { return P.lathe.call(b, less(o, o.profile.reduce(function (m, q) { return Math.max(m, q[0]); }, 0))); };
    b.cylinder = function (o) { return P.cylinder.call(b, less(o, Math.max(o.r || 0, o.rBottom || 0, o.rTop || 0))); };
    b.disc = function (o) { return P.disc.call(b, less(o, 0.1)); };
    b.torus = function (o) { var q = less(o, o.R); q.tube = Math.min(o.tube || 8, o.r < 0.03 ? 3 : 4); return P.torus.call(b, q); };
    b.roundBox = function (o) {
      var s = o.size; if (Math.min(s[0], s[1], s[2]) < 0.085) return b.box(o);
      var g = { p: [], n: [] }, e = Math.min(o.r, s[0] / 2.02, s[1] / 2.02, s[2] / 2.02), V = [], f, k;
      for (f = 0; f < 6; f++) for (k = 0; k < 4; k++) { var a = f >> 1, q = [0, 0, 0]; q[a] = (f & 1 ? -1 : 1) * s[a] / 2; q[(a + 1) % 3] = (k & 1 ? 1 : -1) * (s[(a + 1) % 3] / 2 - e); q[(a + 2) % 3] = (k & 2 ? 1 : -1) * (s[(a + 2) % 3] / 2 - e); V.push(q); }
      function tri(t, o) { for (var i = 0; i < 3; i++) { var v = V[t[o + i]], n = AXN[t[o + i] >> 2]; g.p.push(v[0], v[1], v[2]); g.n.push(n[0], n[1], n[2]); } }
      for (f = 0; f < 6; f++) { tri(FA[f], 0); tri(FA[f], 3); } EDGES.forEach(function (E) { tri(E.t, 0); tri(E.t, 3); }); CORNERS.forEach(function (C) { tri(C.t, 0); });
      return b._emit(g, o);
    };
    return b;
  }
  /* SF.models builds its parts with SR.gl.builder(), so for the length of this call that is the thrifty one. It also
     remembers shapes by colour: a colour one step off keeps ours apart from the fine ones X.toy animates. */
  function model(name, col, variant) {
    fine = G.builder; plain = name === 'lantern' || name === 'flowers' ? 0.7 : 1; var b = thrifty(), cl = [col[0], col[1], col[2] + (col[2] > 0.5 ? -1 : 1) / 255];
    try { G.builder = thrifty; if (SF.models && SF.models.piece) SF.models.piece(b, name, { col: cl, variant: variant }); }
    catch (e) { b.data.length = 0; if (!warned[name]) console.warn('SF.mesh: model ' + name + ' failed', e); warned[name] = 1; }
    finally { G.builder = fine; }
    if (!b.data.length) { var h = Math.max(0.08, SF.P[name].h * 0.9); b.roundBox({ size: [0.8, h, 0.8], r: Math.min(0.12, h * 0.4), seg: 1, at: [0, h / 2, 0], color: col }); }
    return b.data;
  }
  /* for every triangle: bit f = nobody sees it when a block stands on side f (a face against it, or a thin bar along it) */
  function against(T, comp) {
    var m = new Uint8Array(T.length / 42), lo = {}, hi = {}, t, k, a;
    for (t = 0; t < m.length; t++) { var c = comp[t]; if (!lo[c]) { lo[c] = [9, 9, 9]; hi[c] = [-9, -9, -9]; } for (k = 0; k < 3; k++) for (a = 0; a < 3; a++) { var v = T[t * 42 + k * 14 + a]; if (v < lo[c][a]) lo[c][a] = v; if (v > hi[c][a]) hi[c][a] = v; } }
    for (t = 0; t < m.length; t++) for (a = 0; a < 3; a++) for (k = 0; k < 2; k++) {
      var s = k ? -1 : 1, mid = a === 1 ? 0.5 : 0, e0 = (T[t * 42 + a] - mid) * s, e1 = (T[t * 42 + 14 + a] - mid) * s, e2 = (T[t * 42 + 28 + a] - mid) * s, near = Math.min(e0, e1, e2), l = lo[comp[t]][a] - mid, h = hi[comp[t]][a] - mid;
      var q = t * 42, b1 = (a + 1) % 3, c1 = (a + 2) % 3, out = ((T[q + 14 + b1] - T[q + b1]) * (T[q + 28 + c1] - T[q + c1]) - (T[q + 14 + c1] - T[q + c1]) * (T[q + 28 + b1] - T[q + b1])) * s > 0;
      if ((out && near > 0.47 && Math.max(e0, e1, e2) - near < 0.002) || (a !== 1 && (k ? -h : l) > 0.38 && h - l < 0.1)) m[t] |= 1 << (a * 2 + k);
    }
    return m;
  }
  function template(id, variant, c, r, rgb) {
    var k = id + 32 * (r + 4 * (c + 44 * variant)), T = TPL[k], i, o; if (T) return T;
    if (r) {                                        /* rotation r turns +x into DIRS[r] */
      var A = template(id, variant, c, 0, rgb); T = new Float32Array(A);
      for (i = 0; i < T.length; i += 14) for (o = 0; o < 12; o += o === 3 ? 6 : 3) { var x = T[i + o], z = T[i + o + 2]; T[i + o] = r === 1 ? -z : r === 2 ? -x : z; T[i + o + 2] = r === 1 ? x : r === 2 ? -z : -x; }
      T.hide = against(T, A.comp); T.comp = A.comp; return TPL[k] = T;
    }
    /* the shape is slimmed once per variant; another colour only fetches its colours */
    var name = SF.PIECES[id].id, D0 = model(name, rgb, variant), sk = id + 32 * variant, S = SHAPE[sk];
    if (!S || S.total !== D0.length / 14) { slack = SLACK * (LOOSE[name] || 1); S = SHAPE[sk] = slim(D0); }
    T = new Float32Array(S.data); for (i = 0; i < S.from.length; i++) for (o = 6; o < 9; o++) T[i * 14 + o] = D0[S.from[i] * 14 + o];
    T.comp = S.comp; T.hide = against(T, S.comp); return TPL[k] = T;
  }
  var CL = new Float32Array(24);
  function cellLight(p) {                            /* light at the 8 corners of a cell, never through a wall */
    for (var k = 0; k < 8; k++) {
      var a = k & 1 ? SX : -SX, b = k & 2 ? SY : -SY, c = k & 4 ? SZ : -SZ, u = 0, v = 0, w = 0, oa = !opq[p + a], ob = !opq[p + b] && p + b < PN, oc = !opq[p + c], q;
      if (!opq[p]) { u = 2 * lamp[p]; v = 2 * sun[p]; w = 2; }
      if (oa) { q = p + a; u += lamp[q]; v += sun[q]; w++; } if (ob) { q = p + b; u += lamp[q]; v += sun[q]; w++; } if (oc) { q = p + c; u += lamp[q]; v += sun[q]; w++; }
      if (oa || oc) { q = p + a + c; if (!opq[q]) { u += lamp[q]; v += sun[q]; w++; } }
      CL[k * 3] = w ? u / w : lamp[p]; CL[k * 3 + 1] = w ? v / w : sun[p];
    }
  }
  function doorTurn(x, y, z) { var a = SF.grid && SF.grid.doorAxis ? SF.grid.doorAxis(F, x, y, z) : 0; return a === 1 || a === 'z' ? 1 : 0; }
  function stamp(p, x, y, z, K) {
    var id = K & 255, def = SF.PIECES[id], c = def.colorable ? K >> 12 & 31 : 0, rgb = SF.COLORS[0], variant = 0, r = def.turns ? K >> 8 & 3 : 0, k, d;
    if (id === STAND) return;
    if (def.colorable) { rgb = baseCol(c, x, y, z); if (c === RAINBOW) c = 32 + (x + y + z) % 12; }   /* template keys 32-43: 0-31 are real colours */
    if (id === DOOR) r = doorTurn(x, y, z) ? 0 : 1;                       /* the model is walked through along x */
    else if (id === WINDOW) variant = room[p + SX] || room[p - SX] || room[p + SZ] || room[p - SZ] ? 1 : 0;
    else if (id === FENCE) { for (d = 0; d < 4; d++) { k = p + DO[d]; if (gid[k] === FENCE || kao[k] || gid[k] === DOOR) variant |= 1 << d; } }
    else if (def.decor) variant = K >> 8 & 3;
    var T = template(id, variant, c, r, rgb), L = T.length, at = n, o, lit = c === GLOW && def.colorable ? 1 : 0, sides = 0; space(L);
    for (d = 0; d < 6; d++) if (cube[p + OFF[d]]) sides |= 1 << d;
    if (!sides) { buf.set(T, n); n += L; } else for (k = 0; k < L; k += 42) if (!(T.hide[k / 42] & sides)) { for (d = 0; d < 42; d++) buf[n + d] = T[k + d]; n += 42; }
    cellLight(p); var ground = kao[p - SY] ? 1 : 0;
    for (o = at; o < n; o += 14) {
      var X = buf[o], Y = buf[o + 1], Z = buf[o + 2], fx = SF.clamp(X + 0.5 + buf[o + 3] * 0.3, 0, 1), fy = SF.clamp(Y + buf[o + 4] * 0.3, 0, 1), fz = SF.clamp(Z + 0.5 + buf[o + 5] * 0.3, 0, 1);
      buf[o] = X + x + 0.5; buf[o + 1] = Y + y; buf[o + 2] = Z + z + 0.5;
      if (buf[o + 6] > 1.02 || buf[o + 7] > 1.02 || buf[o + 8] > 1.02) { buf[o + 12] = buf[o + 13] = 1; continue; }
      if (ground && Y < 0.3) { var a = 0.74 + 0.26 * Math.max(0, Y) / 0.3; buf[o + 6] *= a; buf[o + 7] *= a; buf[o + 8] *= a; }
      for (k = 0; k < 2; k++) {
        var i0 = CL[k] * (1 - fx) + CL[3 + k] * fx, i1 = CL[6 + k] * (1 - fx) + CL[9 + k] * fx, i2 = CL[12 + k] * (1 - fx) + CL[15 + k] * fx, i3 = CL[18 + k] * (1 - fx) + CL[21 + k] * fx;
        i0 += (i1 - i0) * fy; i2 += (i3 - i2) * fy; buf[o + 12 + k] = i0 + (i2 - i0) * fz;
      }
      if (lit > buf[o + 12]) buf[o + 12] = lit;
    }
  }

  /* =====================================================================
   * GROUND: 9 patches of lawn with half-cell vertices (beach, sea and decor are render.js's)
   * ===================================================================== */
  var LAWN = 3, LN = 2 * (CH + LAWN) + 1, GV = new Float32Array(LN * LN * 3), RT = [], patches = [];
  var YA = [0.575, 0.835, 0.425], YB = [0.61, 0.865, 0.455], MEAD = [0.475, 0.755, 0.385], MEAD2 = [0.49, 0.77, 0.39], RIM = [0.52, 0.78, 0.395], COSY = [1.0, 0.80, 0.42], COSY2 = [1.0, 0.86, 0.52];
  (function () { for (var k = 0; k < 16; k++) { var ox = (k & 1 ? 0.5 : 0) + (k & 4 ? 0.2 : -0.2), oz = (k & 2 ? 0.5 : 0) + (k & 8 ? 0.2 : -0.2); RT.push(rayTable(ox - Math.floor(ox), 0.05, oz - Math.floor(oz))); } })();
  function groundVert(px, pz, o) {
    var su = 0, oc = 0, ns = 0, half = (px !== Math.floor(px) ? 1 : 0) | (pz !== Math.floor(pz) ? 2 : 0);
    for (var q = 0; q < 4; q++) {
      var x = Math.floor(px + (q & 1 ? 0.2 : -0.2)), z = Math.floor(pz + (q & 2 ? 0.2 : -0.2)), inn = x >= -1 && z >= -1 && x <= W && z <= D, p = inn ? PI(x, 0, z) : -1;
      if (inn) { if (kao[p]) oc += 1; else if (gid[p] && gid[p] !== RUG) oc += 0.4; if (cube[p]) continue; }
      ns++; su += 1 - (p < 0 ? farSun(RT[half | q << 2], x, z) : sunHit(RT[half | q << 2], x, 0, z, p));
    }
    sample(px, 0.5, pz); var away = Math.max(0, -px, -pz, px - W, pz - D);
    GV[o] = 1 - 0.115 * oc; GV[o + 1] = away > 0 ? edgeLamp(px, pz) * Math.max(0, 1 - away / LAWN) : LU; GV[o + 2] = ns ? su / ns : LV;
  }
  function edgeLamp(px, pz) { sample(SF.clamp(px, 0.5, W - 0.5), 0.5, SF.clamp(pz, 0.5, D - 0.5)); return LU; }
  function farSun(T, x, z) { for (var k = 0; k < T.length; k += 4) { var X = x + T[k], Z = z + T[k + 2]; if (X >= W || Z >= D) return 0; if (X >= 0 && Z >= 0 && opq[PI(X, T[k + 1], Z)]) return 1; } return 0; }
  function buildGround(id) {
    var cx = id % 3, cz = (id / 3) | 0, x0 = cx ? cx * CH : -LAWN, x1 = cx < 2 ? cx * CH + CH : W + LAWN, z0 = cz ? cz * CH : -LAWN, z1 = cz < 2 ? cz * CH + CH : D + LAWN, nx = (x1 - x0) * 2 + 1, i, j, k, x, z, yd = SF.YARDS[F && F.yard || 0], c = [0, 0, 0];
    n = 0; for (j = 0, z = z0; z <= z1; z += 0.5, j++) for (i = 0, x = x0; x <= x1; x += 0.5, i++) groundVert(x, z, (j * nx + i) * 3);
    for (z = z0; z < z1; z++) for (x = x0; x < x1; x++) {
      var inn = x >= 0 && z >= 0 && x < W && z < D, p = inn ? PI(x, 0, z) : -1, yard = x >= yd[0] && z >= yd[0] && x <= yd[1] && z <= yd[1];
      if (yard) mixTo(c, (x + z) & 1 ? YA : YB, YB, 0); var cosy = inn && (room[p] || (gid[p] && !cube[p] && (room[p + SX] || room[p - SX] || room[p + SZ] || room[p - SZ]))); wild = !yard && !cosy;
      if (cosy) mixTo(c, (x + z) & 1 ? COSY : COSY2, COSY, 0);
      var A = ((z - z0) * 2 * nx + (x - x0) * 2) * 3, S = nx * 3, corner3 = (x < 0 || x >= W) && (z < 0 || z >= D);
      space(14 * 24);
      if (inn && cube[p]) { gq(x, z, 1, A, 6, S * 2, c, 0); continue; }
      var lo = 9, hi = -9; for (k = 0; k < 9; k++) { var o = A + (k % 3) * 3 + ((k / 3) | 0) * S, e = GV[o] * (GV[o + 2] + GV[o + 1] * 1.7); if (e < lo) lo = e; if (e > hi) hi = e; }
      if (hi - lo < 0.012 && !corner3) { gq(x, z, 1, A, 6, S * 2, c, 0); continue; }
      gq(x, z, 0.5, A, 3, S, c, corner3); gq(x + 0.5, z, 0.5, A + 3, 3, S, c, corner3); gq(x, z + 0.5, 0.5, A + S, 3, S, c, corner3); gq(x + 0.5, z + 0.5, 0.5, A + S + 3, 3, S, c, corner3);
    }
    stats.ground += n / 42 - (patches[id] ? patches[id].src || 0 : 0); patches[id] = upload(patches[id], 'ground' + id, false); patches[id].src = n / 42; return n / 42;
  }
  function gq(x, z, s, o, dx, dz, c, round) {
    var a = o, b = o + dx, e = o + dz, d = e + dx, wa = GV[a] * (GV[a + 2] + GV[a + 1]), wb = GV[b] * (GV[b + 2] + GV[b + 1]), we = GV[e] * (GV[e + 2] + GV[e + 1]), wd = GV[d] * (GV[d + 2] + GV[d + 1]);
    if (wa + wd >= wb + we) { gv(x, z, a, c, round); gv(x, z + s, e, c, round); gv(x + s, z + s, d, c, round); gv(x, z, a, c, round); gv(x + s, z + s, d, c, round); gv(x + s, z, b, c, round); }
    else { gv(x, z, a, c, round); gv(x, z + s, e, c, round); gv(x + s, z, b, c, round); gv(x + s, z, b, c, round); gv(x, z + s, e, c, round); gv(x + s, z + s, d, c, round); }
  }
  var wild = false, mc = [0, 0, 0];
  function gv(x, z, o, c, round) {
    if (wild) {                                    /* meadow: one quiet green with barely a wave in it, melting into render.js's shore */
      mixTo(mc, MEAD, MEAD2, 0.5 + 0.5 * Math.sin(x * 0.55 + z * 0.3) * Math.sin(z * 0.6 - x * 0.2)); c = mc;
      var rim = Math.max(-x, x - W, -z, z - D) - 0.5; if (rim > 0) mixTo(mc, mc, RIM, rim / (LAWN - 0.5));
    }
    if (round) {                                   /* bend the square corner of the lawn into a quarter disc */
      var ox = x <= 0 ? 0 : W, oz = z <= 0 ? 0 : D, u = x - ox, v = z - oz, l = Math.hypot(u, v), m = Math.max(Math.abs(u), Math.abs(v)); if (l > 0) { x = ox + u * m / l; z = oz + v * m / l; }
    }
    vtx(x, 0, z, 0, 1, 0, c, GV[o], GV[o + 1], GV[o + 2]);
  }
  /* =====================================================================
   * WORK LIST
   * ===================================================================== */
  var chunks = [], chunkP = new Uint8Array(9), groundP = new Uint8Array(9), stats = M.stats = { tris: 0, chunk: [0, 0, 0, 0, 0, 0, 0, 0, 0], ground: 0, builds: 0, ms: 0 };
  var cut = null, open = null, openNew = new Uint8Array(N), closing = 0, shut = new Uint8Array(9), ghosts = [], ghostA = new Float32Array(9), ghostOn = true, hidden = null, sunBox = null, lampDirty = false, flushed = true;
  function mark(L, x, z, pri) { if (L === groundP) { x = SF.clamp(x, 0, W - 1); z = SF.clamp(z, 0, D - 1); } if (x < 0 || z < 0 || x >= W || z >= D) return; var k = (x >> 3) + 3 * (z >> 3); if (L[k] < pri) L[k] = pri; }
  function upload(m, name, outline) {
    if (!m) m = G.builder().build({ name: name, outline: outline, dynamic: true });
    G.updateMesh(m, { data: buf.subarray(0, n) }); return m;
  }
  function buildChunk(id) {
    var x0 = id % 3 * CH, z0 = ((id / 3) | 0) * CH; n = 0;
    for (var y = 0; y < H; y++) for (var z = z0; z < z0 + CH; z++) for (var i = SF.I(x0, y, z), x = x0; x < x0 + CH; x++, i++) {
      var K = key[i], k = K & 255; if (!k || (K >> 19 & 1)) continue;
      if (k === BLOCK) block(PAD[i], x, y, z, K); else if (k === ROOF) roof(PAD[i], x, y, z, K); else if (k === RUG) rug(PAD[i], x, y, z, K); else stamp(PAD[i], x, y, z, K);
    }
    chunks[id] = upload(chunks[id], 'chunk' + id, true); stats.tris += n / 42 - stats.chunk[id]; stats.chunk[id] = n / 42;
    n = 0; for (i = x0 + W * z0, y = 0; y < H; y++) for (z = z0; z < z0 + CH; z++) for (i = SF.I(x0, y, z), x = x0; x < x0 + CH; x++, i++) if (key[i] >> 21 & 1) ghostCell(PAD[i], x, y, z, key[i]);
    var had = ghosts[id] && ghosts[id].count; if (n || had) { ghosts[id] = upload(ghosts[id], 'ghost' + id, false); if (!had) ghostA[id] = 0.8; }
  }
  /* GHOST of a piece above the cut: only the outer skin, so that seen from above there is one layer of it. Sides that look
   * into a covered room are left out, and so is everything underneath. */
  function shell(p) { return p >= PN ? 0 : cube[p] || gho[p]; }
  function indoors(p) { for (var q = p + SY; q < PN; q += SY) if (shell(q)) return true; return false; }
  var gc = [0, 0, 0], GL = 0.3;
  function ghostCell(p, x, y, z, K) {
    var C = baseCol(K >> 12 & 31, x, y, z), roofy = (K >> 22 & 63) === ROOF, k, q; space(14 * 30); mixTo(gc, C, CREAM, 0.35);
    if (roofy) for (k = 0; k < 4; k++) { var a = p + (k & 1 ? SX : -SX), b = p + (k & 2 ? SZ : -SZ), c = a + b - p; GP[k] = y + (shell(a) && shell(b) && shell(c) ? 1 : 0.4); } else GP[0] = GP[1] = GP[2] = GP[3] = y + 1;
    if (!shell(p + SY)) {
      var nx = (GP[0] + GP[2] - GP[1] - GP[3]) / 2, nz = (GP[0] + GP[1] - GP[2] - GP[3]) / 2, l = Math.hypot(nx, 1, nz), T = Math.abs(GP[0] - GP[3]) > Math.abs(GP[1] - GP[2]) ? [0, 2, 1, 1, 2, 3] : [0, 2, 3, 0, 3, 1];
      for (k = 0; k < 6; k++) { q = T[k]; vtx(x + (q & 1), GP[q], z + (q >> 1), nx / l, 1 / l, nz / l, gc, 1, GL, 1); }
    }
    for (k = 0; k < 4; k++) {
      q = p + DO[k]; if (shell(q) || indoors(q)) continue; var ax = DX[k], az = DZ[k], i0 = ax > 0 ? 3 : ax < 0 ? 0 : az > 0 ? 2 : 1, i1 = ax > 0 ? 1 : ax < 0 ? 2 : az > 0 ? 3 : 0, X0 = x + (i0 & 1), Z0 = z + (i0 >> 1), X1 = x + (i1 & 1), Z1 = z + (i1 >> 1);
      vtx(X0, y, Z0, ax, 0, az, gc, 0.8, GL, 0.8); vtx(X1, y, Z1, ax, 0, az, gc, 0.8, GL, 0.8); vtx(X1, GP[i1], Z1, ax, 0, az, gc, 0.8, GL, 0.8);
      vtx(X0, y, Z0, ax, 0, az, gc, 0.8, GL, 0.8); vtx(X1, GP[i1], Z1, ax, 0, az, gc, 0.8, GL, 0.8); vtx(X0, GP[i0], Z0, ax, 0, az, gc, 0.8, GL, 0.8);
    }
  }
  /* compare the fort with what is on screen; note what has to change */
  function sync(pri) {
    if (!F) return; var i = 0, top = cut == null ? H : cut;
    for (var y = 0; y < H; y++) for (var z = 0; z < D; z++) for (var x = 0; x < W; x++, i++) {
      var away = y > top || (open && open[i] ? open[i] : 0), id = away ? 0 : F.id[i], K = 0, rm = F.roomOf && !away && F.roomOf[i] >= 0 ? 1 : 0;
      if (id) K = id | (F.rot[i] & 15) << 8 | (F.col[i] & 31) << 12 | (hidden && hidden.has(i) ? 1 << 19 : 0) | (y < H - 1 && F.id[i + W * D] && (y === top || (open && open[i + W * D])) ? 1 << 20 : 0);
      else if (away && GHOSTLY[F.id[i]]) K = 1 << 21 | F.id[i] << 22 | (F.col[i] & 31) << 12 | (away === 2 && y <= top ? 1 << 28 : 0);
      if (rm) K |= 1 << 17;
      if (K !== key[i]) change(i, x, y, z, key[i] < 0 ? 0 : key[i], K, pri);
    }
  }
  function change(i, x, y, z, was, K, pri) {
    var p = PAD[i], id = K & 255, g = K >> 19 & 1 ? 0 : id, old = was & 255, c = g === BLOCK ? 1 : 0, o = OPAQUE[id] && !(id === BLOCK && !g) ? 1 : 0, k = DARK[g] || (DARK[id] && id !== BLOCK) ? 1 : 0, rm = K >> 17 & 1, gh = K >> 21 & 1, wide = gho[p] !== gh || cube[p] !== c || kao[p] !== k || opq[p] !== o || JOIN[id] || JOIN[old] || room[p] !== rm || id === DOOR || old === DOOR;
    key[i] = K; gho[p] = gh; if (K >> 28 & 1) o = OPAQUE[K >> 22 & 63] ? 1 : 0;       /* a hole only to look through: the light stays as it was */
    if (opq[p] !== o || cube[p] !== c) { if (!sunBox) sunBox = [99, -99, 99, -99, 0]; var r = Math.ceil((y + 1) * 0.68) + 1; sunBox[0] = Math.min(sunBox[0], x - r); sunBox[1] = Math.max(sunBox[1], x + 1); sunBox[2] = Math.min(sunBox[2], z - r); sunBox[3] = Math.max(sunBox[3], z + 1); sunBox[4] = Math.max(sunBox[4], y + 1); lampDirty = true; }
    if (id === LANTERN || old === LANTERN || room[p] !== rm || ((K >> 12 & 31) === GLOW) !== ((was >> 12 & 31) === GLOW)) lampDirty = true;
    if (y === 0 && (gid[p] !== g || room[p] !== rm)) for (var a = -1; a <= 1; a += 2) for (var b = -1; b <= 1; b += 2) mark(groundP, x + a, z + b, pri);
    cube[p] = c; opq[p] = o; kao[p] = k; gid[p] = g; room[p] = rm;
    if (id || old || y > 0) mark(chunkP, x, z, id || old ? pri : 2);
    if (wide) { for (a = -1; a <= 1; a += 2) for (b = -1; b <= 1; b += 2) mark(chunkP, x + a, z + b, id || old ? pri : 2); }
  }
  function relight() {
    if (sunBox) {
      bakeSun(sunBox[0], sunBox[1], sunBox[2], sunBox[3], sunBox[4]);
      var a = Math.max(0, sunBox[0]) >> 3, b = Math.min(W - 1, sunBox[1]) >> 3, c = Math.max(0, sunBox[2]) >> 3, d = Math.min(D - 1, sunBox[3]) >> 3;
      for (var j = c; j <= d; j++) for (var i = a; i <= b; i++) if (!groundP[i + 3 * j]) groundP[i + 3 * j] = 1;
      sunBox = null;
    }
    if (lampDirty) { bakeLamps(); lampDirty = false; }
  }
  var now = typeof performance !== 'undefined' ? function () { return performance.now(); } : function () { return 0; };
  function run(ms, minLazy) {
    if (!G || !F) return 0; var t0 = now(), k, left = 0, lazy = 0; relight();
    for (k = 0; k < 9; k++) { if (chunkP[k] === 3) { chunkP[k] = 0; buildChunk(k); stats.builds++; } if (groundP[k] === 3) { groundP[k] = 0; buildGround(k); stats.builds++; } }
    for (;;) {
      var best = 0, at = -1; left = 0;
      for (k = 0; k < 18; k++) { var v = k < 9 ? groundP[k] : chunkP[k - 9]; if (v) left++; if (v > best) { best = v; at = k; } }
      if (at < 0 || (lazy >= minLazy && now() - t0 >= ms)) break;
      if (at < 9) { groundP[at] = 0; buildGround(at); } else { chunkP[at - 9] = 0; buildChunk(at - 9); }
      stats.builds++; lazy++; left--;
    }
    stats.ms = now() - t0; return left;
  }

  /* ---------------- API: fort ---------------- */
  M.init = function (g) { G = g; chunks = []; patches = []; ghosts = []; open = null; closing = 0; lut = null; boxMesh = null; TPL = {}; SHAPE = {}; warmed = 0; key.fill(-1); clearPad(); stats.chunk.fill(0); stats.tris = stats.ground = 0; if (typeof document !== 'undefined') lutInit(); curK = -1; M.setNight(0, 1); return M; };
  M.setFort = function (f, force) {
    if (force || !F) { key.fill(-1); clearPad(); }
    var yard = F && F.yard; F = f; yardWas = f.yard;
    sync(3); if (force || yard !== f.yard || !patches[8]) groundP.fill(3); if (force || !chunks[8]) chunkP.fill(3);
    if (force || !patches[8]) { sunBox = [0, W, 0, D, H]; lampDirty = true; }
    run(1e9, 99); flushed = true;
  };
  var yardWas = -1;
  M.touch = function () { if (!F) return; if (F.yard !== yardWas) { yardWas = F.yard; groundP.fill(2); } sync(3); flushed = false; };
  M.flush = function (ms) {
    flushed = true; var left = run(ms || 0, 1);
    if (!left && F && ms > 0 && warmed < SF.PIECES.length) { var d = SF.PIECES[warmed++]; if (d && [BLOCK, ROOF, RUG, STAND].indexOf(d.n || SF.PIECES.indexOf(d)) < 0) template(SF.PIECES.indexOf(d), 0, 0, 0, baseCol(0, 0, 0, 0)); }   /* idle: bake the next model before it is needed */
    return left;
  };
  var warmed = 0;
  M.setCut = function (y) { if (y != null && y >= SF.MAXY + 1) y = null; if (y === undefined) y = null; if (y === cut) return; cut = y; sync(2); };
  M.setOpen = function (m) {
    var more = false, less = false, i, a; if (!m && !open) return;
    for (i = 0; i < N; i++) { a = m ? m[i] : 0; openNew[i] = a; var b = open ? open[i] : 0; if (a !== b) { if (a && !b) more = true; else less = true; } }
    if (more) takeOpen(); else if (less) {                                 /* shutting only: ghosts that go for good grow solid first */
      if (!closing) closing = 0.15; shut.fill(1); for (i = 0; i < N; i++) if (openNew[i]) shut[(i % W >> 3) + 3 * ((((i / W) | 0) % D) >> 3)] = 0;
    } else closing = 0;
  };
  function takeOpen() { closing = 0; if (!open) open = new Uint8Array(N); open.set(openNew); sync(2); flushed = false; }
  M.setGhost = function (on) { ghostOn = !!on; };
  M.ghostly = function (i) { return !!(open && open[i]) || (cut != null && i >= (cut + 1) * W * D); };
  M.setHidden = function (s) { if (!s && !hidden) return; hidden = s ? (s.has ? s : new Set(s)) : null; if (hidden && !hidden.size) hidden = null; sync(3); flushed = false; };
  M.idle = function () { for (var k = 0; k < 9; k++) if (chunkP[k] || groundP[k]) return false; return !sunBox && !lampDirty; };
  M.cut = function () { return cut; };

  /* =====================================================================
   * LOOK: the light table and the colours it was tuned with
   * ===================================================================== */
  var lut = null, lutCtx = null, lutImg = null, curK = -1, power = 1, TINT = [1, 1, 1], WHITE = [1, 1, 1];
  function lutInit() { var cv = G.makeCanvas(32, 32); lutCtx = cv.getContext('2d'); lutImg = lutCtx.createImageData(32, 32); lut = G.canvasTexture(cv, { mipmap: false }); }
  function mix3(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  var LAMP = [1.36, 0.76, 0.24], SHADE_D = [0.66, 0.71, 0.90], SHADE_N = [0.74, 0.77, 0.90];
  function lampCurve(u) { return 1.02 * (1 - Math.exp(-2.1 * Math.pow(u, 1.35))); }                 /* soft shoulder: no burnt-out patch round a lantern */
  M.setNight = function (k, flicker) {
    k = SF.clamp(k || 0, 0, 1); power = SF.clamp(flicker || 1, 0.5, 1.2);
    if (Math.abs(k - curK) < 0.004 && !(k !== curK && (k === 0 || k === 1))) return; curK = k;
    TINT = mix3([1.02, 1.02, 1.02], [2.4, 1.9, 1.32], k); if (!lut) return;
    var sh = mix3(SHADE_D, SHADE_N, k), im = lutImg.data;
    for (var y = 0; y < 32; y++) for (var x = 0; x < 32; x++) {
      var u = lampCurve(SF.clamp((x + 0.5) / 31.5, 0, 1)) * k, v = SF.clamp((y - 0.5) / 30.5, 0, 1), i = (x + y * 32) * 4;
      for (var c = 0; c < 3; c++) im[i + c] = SF.clamp(255 * (sh[c] + (1 - sh[c]) * v + LAMP[c] * u) / TINT[c], 0, 255); im[i + 3] = 255;
    }
    lutCtx.putImageData(lutImg, 0, 0); G.updateTexture(lut);
  };
  M.light = function (x, y, z, out) { out = out || [0, 0]; sample(x, y, z); out[0] = LU; out[1] = LV; return out; };
  M.tint = function (x, y, z, out) {
    out = out || [0, 0, 0]; sample(x, y, z); var k = Math.max(0, curK), u = lampCurve(Math.min(1, LU * power)) * k, v = LV;
    for (var c = 0; c < 3; c++) { var s = 0.86 + (SHADE_D[c] - 0.86) * 0.6 * (1 - k); out[c] = s + (1 - s) * v + LAMP[c] * u * 0.85 + (c === 2 ? 0.12 : 0.24) * k; }
    return out;
  };

  /* =====================================================================
   * DRAW
   * ===================================================================== */
  var GHOST = 0.13, hOpt = { tex: null, tint: null, outline: false, uvScale: [1, 1], alpha: 0.13, transparent: true, depthWrite: false }, gOpt = { tex: null, tint: null, outline: false, uvScale: [1, 1] }, cOpt = { tex: null, tint: null, uvScale: gOpt.uvScale }, pushed = [], boxMesh = null, mat = null, at3 = [0, 0, 0], sc3 = [1, 1, 1], glowCol = [1, 0.8, 0.35];
  var boxOpt = { unlit: true, outline: false, blend: 'add', alpha: 1, tint: glowCol }, fillOpt = { unlit: true, outline: false, blend: 'add', alpha: 0.12, tint: glowCol };
  M.setPushed = function (list) { pushed = list || []; };
  function outlineBox() {
    var b = G.builder(), t = 0.075, e = 0.46; b.color([1, 1, 1]);
    [-e, e].forEach(function (u) { [-e, e].forEach(function (v) { b.roundBox({ size: [2 * e + t, t, t], r: t * 0.4, seg: 1, at: [0, 0.5 + u, v] }); b.roundBox({ size: [t, 2 * e + t, t], r: t * 0.4, seg: 1, at: [u, 0.5, v] }); b.roundBox({ size: [t, t, 2 * e + t], r: t * 0.4, seg: 1, at: [u, 0.5 + v, 0] }); }); });
    boxMesh = b.build({ name: 'pushed', outline: false }); b = G.builder(); b.box({ size: [0.9, 0.9, 0.9], at: [0, 0.5, 0] }); boxMesh.fill = b.build({ name: 'pushedFill', outline: false });
  }
  M.draw = function (g, dt) {
    g = g || G; if (!F) return; if (!flushed) run(0, 0); flushed = false;
    gOpt.tex = cOpt.tex = lut; gOpt.tint = cOpt.tint = TINT; gOpt.uvScale[0] = power;
    var k, i, a; dt = dt == null ? 1 / 60 : dt; hOpt.tex = lut; hOpt.tint = TINT; hOpt.uvScale[0] = power;
    if (closing > 0 && (closing -= dt) <= 0) takeOpen();
    for (k = 0; k < 9; k++) {
      g.draw(patches[k], null, gOpt); g.draw(chunks[k], null, cOpt); a = closing > 0 && shut[k] ? 0.6 : GHOST; ghostA[k] += (a - ghostA[k]) * Math.min(1, dt * 14);
      if (ghostOn && ghosts[k] && ghosts[k].count) { hOpt.alpha = ghostA[k]; g.draw(ghosts[k], null, hOpt); }
    }
    if (pushed.length) {
      if (!boxMesh) outlineBox(); mat = mat || g.m4.create(); a = 0.5 + 0.5 * Math.sin(now() * 0.006); boxOpt.alpha = 0.75 + 0.25 * a; fillOpt.alpha = 0.10 + 0.10 * a;
      for (k = 0; k < pushed.length; k++) { i = pushed[k].i; if (M.ghostly(i)) continue; at3[0] = i % W + 0.5; at3[1] = Math.floor(i / (W * D)); at3[2] = Math.floor(i / W) % D + 0.5; sc3[1] = SF.PIECES[pushed[k].id] ? Math.max(0.5, SF.PIECES[pushed[k].id].h) : 1; g.m4.fromTRS(mat, at3, null, sc3); g.draw(boxMesh, mat, boxOpt); g.draw(boxMesh.fill, mat, fillOpt); }
    }
  };

  /* =====================================================================
   * PICKING
   * ===================================================================== */
  M.ray = function (cam, px, py, out) {
    var r = cam.rect, V = cam.view, Pm = cam.proj, nx = ((px / G.cssWidth - r.x) / r.w) * 2 - 1, ny = 1 - ((py / G.cssHeight - r.y) / r.h) * 2, a = nx / Pm[0], b = ny / Pm[5];
    var dx = V[0] * a + V[1] * b - V[2], dy = V[4] * a + V[5] * b - V[6], dz = V[8] * a + V[9] * b - V[10], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    out = out || {}; out.o = [cam.pos[0], cam.pos[1], cam.pos[2]]; out.d = [dx / l, dy / l, dz / l]; return out;
  };
  /* finger-friendly box of a piece inside its cell [x0,x1,y1,z0,z1] (y from 0) */
  var FULL = [0, 1, 1, 0, 1], box = [0, 1, 1, 0, 1], FLAT_H = { rug: 0.07, honey: 0.2, soap: 0.26, whoopee: 0.36, tramp: 0.4, bath: 0.6, bed: 0.55, flowers: 0.5 };
  M.shape = function (f, x, y, z) {
    var def = SF.PIECES[f.id[SF.I(x, y, z)]], m; if (!def) return null;
    if (def.id === 'fence') { box[0] = box[3] = 0; box[1] = box[4] = 1; box[2] = 0.62; return box; }
    if (def.door) { var a = SF.grid && SF.grid.doorAxis ? doorTurnOf(f, x, y, z) : 0; box[0] = a ? 0.26 : 0; box[1] = 1 - box[0]; box[3] = a ? 0 : 0.26; box[4] = 1 - box[3]; box[2] = 1; return box; }
    if (def.flat) { m = def.id === 'rug' ? 0 : def.decor ? 0.17 : 0.06; box[0] = box[3] = m; box[1] = box[4] = 1 - m; box[2] = FLAT_H[def.id] || Math.max(0.3, def.h); return box; }
    return FULL;
  };
  function doorTurnOf(f, x, y, z) { var s = F; F = f; var a = doorTurn(x, y, z); F = s; return a; }
  var slabF = 0, slabT = 0;
  function slab(o, d, x, y, z, B) {                   /* ray against a box; sets slabT, slabF */
    var t0 = 1e-6, t1 = 1e9, f = -1;
    for (var k = 0; k < 3; k++) {
      var lo = k === 0 ? x + B[0] : k === 1 ? y : z + B[3], hi = k === 0 ? x + B[1] : k === 1 ? y + B[2] : z + B[4];
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) return false; continue; }
      var a = (lo - o[k]) / d[k], b = (hi - o[k]) / d[k], g = k * 2 + (d[k] > 0 ? 1 : 0); if (a > b) { var t = a; a = b; b = t; }
      if (a > t0) { t0 = a; f = g; } if (b < t1) t1 = b; if (t0 > t1) return false;
    }
    slabT = t0; slabF = f; slabOut = t1; return f >= 0;
  }
  var slabOut = 0;
  /* a ramp is its cell below the slope: rises along DIRS[r] */
  function rampHit(o, d, x, y, z, r) {
    var ax = SF.DIRS[r][0], az = SF.DIRS[r][1], inside = slab(o, d, x, y, z, FULL); if (!inside) return false;
    function over(t) { return (o[1] + d[1] * t - y) - ((o[0] + d[0] * t - x - 0.5) * ax + (o[2] + d[2] * t - z - 0.5) * az + 0.5); }
    var a = over(slabT); if (a <= 1e-6) return true; var b = over(slabOut); if (b >= 0) return false;
    slabT += (slabOut - slabT) * a / (a - b); slabF = 2; return true;
  }
  var pc = [0, 0, 0], ps = [0, 0, 0], pm = [0, 0, 0], pd = [0, 0, 0], PH = [W, H, D];
  M.pick = function (ray, maxT) {
    if (!F) return null; var o = ray.o, d = ray.d, i, t0 = 0, top = cut == null ? H - 1 : cut, ax = -1; maxT = maxT || 1e9;
    for (i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-9) { if (o[i] < 0 || o[i] >= PH[i]) return null; continue; } var a = (0 - o[i]) / d[i], b = (PH[i] - o[i]) / d[i], lo = Math.min(a, b); if (Math.max(a, b) < 0) return null; if (lo > t0) { t0 = lo; ax = i; } }
    for (i = 0; i < 3; i++) {
      var c = Math.floor(o[i] + d[i] * (t0 + 1e-7)); if (i === ax) c = d[i] > 0 ? 0 : PH[i] - 1; if (c < 0 || c >= PH[i]) return null;
      pc[i] = c; ps[i] = d[i] > 0 ? 1 : -1; pd[i] = Math.abs(1 / d[i]); pm[i] = Math.abs(d[i]) < 1e-9 ? Infinity : ((d[i] > 0 ? c + 1 : c) - o[i]) / d[i];
    }
    for (var k = 0; k < 90; k++) {
      var x = pc[0], y = pc[1], z = pc[2], n0 = y <= top && !(open && open[SF.I(x, y, z)]) ? F.id[SF.I(x, y, z)] : 0;
      if (n0) {
        var def = SF.PIECES[n0], hit = n0 === RAMP ? rampHit(o, d, x, y, z, F.rot[SF.I(x, y, z)] & 3) : slab(o, d, x, y, z, M.shape(F, x, y, z));
        if (hit) { if (slabT > maxT) return null; var f = def.flat ? 2 : slabF, Nf = AXN[f]; return { x: x, y: y, z: z, f: f, px: x + Nf[0], py: y + Nf[1], pz: z + Nf[2], t: slabT }; }
      }
      i = pm[0] < pm[1] ? (pm[0] < pm[2] ? 0 : 2) : pm[1] < pm[2] ? 1 : 2; var t = pm[i]; if (t > maxT) return null;
      pm[i] += pd[i]; pc[i] += ps[i];
      if (i === 1 && pc[1] < 0) return { x: pc[0], y: -1, z: pc[2], f: 2, px: pc[0], py: 0, pz: pc[2], t: t };
      if (pc[i] < 0 || pc[i] >= PH[i]) return null;
    }
    return null;
  };
  /* for tests */
  M._ = { build: buildChunk, chunks: function () { return chunks; }, patches: function () { return patches; }, ghosts: function () { return ghosts; }, sample: sample, PI: PI, sun: sun, lamp: lamp, lamps: lamps, queue: function () { return [Array.from(chunkP), Array.from(groundP)]; } };
})();
