/* =====================================================================
 * SNACK FORT - render.js : the scene, the camera and the juice (SF.render)
 * =====================================================================
 * Needs SR.gl, SF core/grid, SF.mesh (M) and SF.models (X). Never changes
 * game state: it reads S, B and the fort and listens to SF.events.
 *
 * CONTRACT (core.js)
 *   R.init(canvas, hud2d) -> bool    starts SR.gl, M.init and X.init and subscribes to SF.events. hud2d = 2D context or canvas.
 *   R.setFort(f) R.changed(changes)  hand the fort to the mesh. Self-healing: R.frame also compares f.version, so a push, a
 *                                    restore or an undo nobody reported still reaches the mesh; when S.fort is another
 *                                    fort than the one shown (night clone) it switches by itself.
 *   R.setNight(k, seconds)           0 day .. 1 night, through a sunset; seconds 0 = now
 *   R.cam {yaw,pitch,dist,x,y,z,follow}  the GOAL; the real camera eases to it. follow: truthy = follow hero 0 (always on at night)
 *   R.orbit(dyaw,dpitch) R.zoom(f)   f > 1 = further away. Zooming in drifts towards the last picked spot, zooming out drifts home.
 *   R.turn(+-1) R.focus(x,y,z) R.setCut(y|null)
 *   R.pick(px,py) R.pickRaider(px,py,S) (generous; HUD face badges count too) R.project(x,y,z)
 *   R.burst(kind,x,y,z,opts)         kinds: dust poof stars sparkle confetti splash bubbles toot honey hearts zzz bonk feathers
 *                                    crumbs leaves dirt chime paint. opts {n, color, dx, dz, scale}
 *   R.shake(k) R.frame(info) R.photo() -> canvas (a framed picture without ghosts, ribbons or HUD)
 *   R.stats {draws, tris, ms, quality, dt}
 * EXTRAS
 *   info.replay   {x,y,z} or {focus:[x,y,z]} or {uid} (follow that raider in S); optional dist, pitch, path [[x,y,z],...] (where he will be). The camera picks a side
 *                 from which the spot can be seen and circles slowly. info.hat: Capy's hat ('crown'...). info.fort: the day fort.
 *   R.setQuality(0..2 | 'auto')  2 = dpr cap 1.5 touch / 2 desktop, 1 = 1.25, 0 = 1 and fewer particles. Auto only steps down.
 *   SEE-THROUGH  By day the whole fort shows and R.setCut(y) turns the levels above y into a faint ghost. At night no level is
 *                 cut: the roofed places that hold Capy, the stand or a cheetah are open from their floor up, and whatever else
 *                 stands between the camera and somebody turns to ghost for a second. R.ghosted(x,y,z) tells.
 *   R.cut  the level cut in force (null = none; only the player's own)   R.camera  the SR.gl camera   R.badges [{uid,x,y,r}] face badges on screen
 *   R.reset()  forget particles, bodies, moments (called by itself when S changes)
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var R = SF.render = {}, G, M, X, m4;
  var PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, abs = Math.abs, floor = Math.floor;
  var clamp = SF.clamp, lerp = SF.lerp, damp = SF.damp, wrap = SF.wrapAngle;
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function backOut(t) { t = clamp(t, 0, 1) - 1; return 1 + t * t * (2.7 * t + 1.7); }
  function mix3(a, b, c, k) { var u = k < 0.5 ? a : b, v = k < 0.5 ? b : c, t = k < 0.5 ? k * 2 : k * 2 - 1; return [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]; }

  /* ---------------- state ---------------- */
  var camera, hud = null, hudCv = null, hudDirty = false, ready = false, calm = false, touch = false;
  var fort = null, seenVersion = -1, shId = null, shRot = null, shCol = null;   /* shadow copy, to find unreported changes */
  var time = 0, dt = 0, rnd = null, last = null, lastS = null, lastState = null, clean = false;
  var NK = 0, nightFrom = 0, nightTo = 0, nightT = 1, nightLen = 0, nightShown = -1, waterTint = [1, 1, 1], WHITE = [1, 1, 1];
  var mat = null, P3 = [0, 0, 0], E3 = [0, 0, 0], S3 = [1, 1, 1];
  var cam = R.cam = { yaw: 0.62, pitch: 0.907, dist: 17, x: 12, y: 0.6, z: 12, follow: null };
  var cur = { yaw: 0.62, pitch: 0.907, dist: 17, x: 12, y: 0.6, z: 12, lift: 0, sx: 0, sz: 0 };
  var PITCH0 = 25 * PI / 180, PITCH1 = 75 * PI / 180, DIST0 = 7, DIST1 = 30;
  var shakeK = 0, dayCam = null, moment = { x: 0, y: 0, z: 0, w: 0, t: 0 }, momentK = 0, anchor = { x: 12, z: 12, t: -99 };
  var cutManual = null, cutShown;
  R.stats = { draws: 0, tris: 0, ms: 0, quality: 2, dt: 16 }; R.badges = []; R.cut = null;

  /* ---------------- small shared meshes ---------------- */
  var mesh = {}, tex = {}, pieceMesh = {};
  function shore(off) {                             /* outline of the island pushed out by off. mesh.js draws the lawn: the square [0,24] grown by 3 */
    var a = [], q = 3 + off, i, k, C4 = [[24, 24], [0, 24], [0, 0], [24, 0]];
    for (i = 0; i < 4; i++) {
      var c = C4[i], d = C4[(i + 1) % 4], t1 = (i + 1) * PI / 2; for (k = 0; k <= 8; k++) { var t = (i + k / 8) * PI / 2; a.push([c[0] + cos(t) * q, c[1] + sin(t) * q]); }
      for (k = 1; k < 8; k++) a.push([lerp(c[0], d[0], k / 8) + cos(t1) * q, lerp(c[1], d[1], k / 8) + sin(t1) * q]);
    }
    return a;
  }
  function band(out, A, yA, cA, B, yB, cB, uv) {    /* ring of quads between two outlines of equal length, facing up; uv = texture length along it */
    var L = [0], n = A.length, i, k, tot; for (i = 0; i < n; i++) L.push(L[i] + Math.hypot(B[(i + 1) % n][0] - B[i][0], B[(i + 1) % n][1] - B[i][1])); tot = uv ? Math.round(L[n] / uv) / L[n] : 0;
    for (i = 0; i < n; i++) for (k = 0; k < 6; k++) {
      var c = QUAD[k], j = (i + (c & 1)) % n, o = c >> 1, p = (o ? B : A)[j], col = o ? cB : cA;
      out.push(p[0], o ? yB : yA, p[1], 0, 1, 0, col[0], col[1], col[2], 0, 0, 0, uv ? L[i + (c & 1)] * tot : p[0] / 7, uv ? 0.03 + o * 0.94 : p[1] / 7);
    }
  }
  var QUAD = [0, 1, 3, 0, 3, 2];
  function flat(name, data) { var m = G.builder().build({ name: name, outline: false, dynamic: true }); G.updateMesh(m, { data: new Float32Array(data) }); return m; }
  var SEA = -0.62, BEACH = 3.1;                     /* water level; how far from the lawn the water starts */

  function buildWorld() {
    var b, r = G.rng(11), d = [], prev = shore(2.7), pc = [0.78, 1.0, 0.92];
    /* sea: rings from turquoise shallows to blue */
    [[4.6, [0.60, 0.95, 0.90]], [8.5, [0.44, 0.85, 0.92]], [17, [0.34, 0.74, 0.92]], [34, [0.31, 0.68, 0.92]], [240, [0.31, 0.66, 0.92]]].forEach(function (s) {
      var o = s[0] > 30 ? prev.map(function (p) { var dx = p[0] - 12, dz = p[1] - 12, l = Math.hypot(dx, dz); return [12 + dx / l * (20 + s[0]), 12 + dz / l * (20 + s[0])]; }) : shore(s[0]); band(d, prev, SEA, pc, o, SEA, s[1]); prev = o; pc = s[1]; });
    mesh.sea = flat('sea', d);
    /* grass lip, a step of soil, sand sliding into the water */
    d = []; [[0.06, 0.004, [0.50, 0.77, 0.38]], [0.15, -0.05, [0.42, 0.69, 0.33]], [0.16, -0.17, [0.70, 0.52, 0.34]], [0.45, -0.20, [1.0, 0.93, 0.74]], [2.1, -0.34, [1.0, 0.92, 0.72]], [2.9, -0.52, [0.98, 0.89, 0.68]], [3.7, -0.95, [0.86, 0.84, 0.62]]].reduce(function (a, b) { band(d, a[0], a[1], a[2], shore(b[0]), b[1], b[2]); return [shore(b[0]), b[1], b[2]]; }, [shore(-0.12), -0.004, [0.52, 0.78, 0.395]]);
    mesh.beach = flat('beach', d);
    d = []; band(d, shore(BEACH - 0.15), SEA + 0.05, WHITE, shore(BEACH + 0.75), SEA + 0.02, WHITE, 3.6); mesh.foam = flat('foam', d);
    tex.sea = G.makeTexture(256, 256, seaTexture, { repeat: true });
    tex.foam = G.makeTexture(256, 64, function (c, w, h) {
      c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,0.02)'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, 0);
      for (var x = 0; x <= w; x += 4) c.lineTo(x, h * (0.40 + 0.13 * sin(x / w * TAU * 2) + 0.07 * sin(x / w * TAU * 5)));
      c.lineTo(w, 0); c.fill(); c.globalAlpha = 0.45; c.lineWidth = 5; c.strokeStyle = '#fff'; c.beginPath();
      for (x = 0; x <= w; x += 4) c.lineTo(x, h * (0.76 + 0.15 * sin(x / w * TAU * 2 + 0.7))); c.stroke();
    }, { repeat: true });
    decor(); farIslands(r); clouds(r); toys();
    /* the smell ribbon */
    tex.ribbon = G.makeTexture(256, 64, ribbonTexture, { repeat: true });
    tex.dots = G.makeTexture(256, 64, function (c, w, h) { c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(255,255,255,0.01)'; c.fillRect(0, 0, w, h); for (var k = 0; k < 8; k++) { c.fillStyle = '#e23c97'; c.beginPath(); c.ellipse(16 + k * 32, 32, 8, 15, 0, 0, TAU); c.fill(); c.fillStyle = '#ffd3ea'; c.beginPath(); c.ellipse(16 + k * 32, 32, 4.5, 9, 0, 0, TAU); c.fill(); } }, { repeat: true });
    mesh.ribbon = flat('ribbon', rib.data); mesh.ribbon.data = rib.data; mesh.ribbon.count = 0;
    mesh.ribbon.bounds = { min: [0, 0, 0], max: [24, 12, 24], center: [12, 4, 12], radius: 60 };
    /* cage = the glowing outline of a piece that is away */
    b = G.builder(); cage(b, 0, 0, 0); mesh.cage = b.build({ name: 'cage', outline: false });
    b = G.builder(); mesh.away = b.build({ name: 'away', outline: false, dynamic: true });
    b = G.builder(); mesh.ghost = b.build({ name: 'ghost', dynamic: true });
    b = G.builder(); b.roundBox({ size: [1.02, 1.02, 1.02], r: 0.13, seg: 1, at: [0, 0.5, 0], color: WHITE }); mesh.soft = b.build({ name: 'soft', outline: false });
  }
  function seaTexture(c, w, h) {
    c.fillStyle = '#e9f3f8'; c.fillRect(0, 0, w, h); var r = G.rng(5), i, k; c.lineCap = 'round';
    for (i = 0; i < 26; i++) {                      /* short cartoon ripples, drawn 9 times so they tile */
      var x = r() * w, y = r() * h, l = 12 + r() * 26, a = 4 + r() * 5, s = r() < 0.62 ? '#ffffff' : '#d3e6f1';
      for (k = 0; k < 9; k++) { var ox = x + (k % 3 - 1) * w, oy = y + (floor(k / 3) - 1) * h; c.strokeStyle = s; c.lineWidth = 3.5; c.beginPath(); c.moveTo(ox - l, oy); c.quadraticCurveTo(ox - l / 2, oy - a, ox, oy); c.quadraticCurveTo(ox + l / 2, oy + a, ox + l, oy); c.stroke(); }
    }
  }
  function ribbonTexture(c, w, h) {                 /* candy pink band, deep pink rims, white curls that carry the flow */
    c.clearRect(0, 0, w, h); c.fillStyle = 'rgba(240,90,170,0.02)'; c.fillRect(0, 0, w, h); var x, k, q, a;
    function stripe(col, half, wob) { c.fillStyle = col; c.beginPath(); for (x = 0; x <= w; x += 4) c.lineTo(x, h / 2 - half - wob * sin(x / w * TAU * 2)); for (x = w; x >= 0; x -= 4) c.lineTo(x, h / 2 + half + wob * sin(x / w * TAU * 2 + 1)); c.fill(); }
    stripe('#e23c97', 27, 2.5); stripe('#ff8cc8', 21, 2.5); stripe('#ffb3dc', 12, 2);
    c.strokeStyle = '#fff'; c.lineWidth = 6.5; c.lineCap = 'round';
    for (k = 0; k < 2; k++) for (q = -1; q < 2; q++) { x = 40 + k * 128 + q * w; var f = k ? 1 : -1; c.beginPath(); for (a = 0; a <= 26; a++) { var t = a / 26, th = -t * 5.2 + PI * 0.9, r = 2 + (1 - t) * 13; c.lineTo(x + 22 + cos(th) * r, h / 2 + sin(th) * r * 0.9 * f); } c.stroke(); c.beginPath(); c.moveTo(x - 46, h / 2 + 5 * f); c.quadraticCurveTo(x - 20, h / 2 - 14 * f, x + 6, h / 2 + 6 * f); c.stroke(); }
  }
  /* THE MAP IS CALM: nothing stands on the lawn but the four bushes, so the fort is the only busy thing on the island.
   * Three landmarks live on the sand, each on its own side, and they tell a turned camera where it is. */
  function decor() {
    var b = G.builder(), i, k, WOOD = [0.72, 0.52, 0.34], LEAF = [0.36, 0.72, 0.42], LEAF2 = [0.45, 0.80, 0.46];
    function palm(x, z, h, lean, yaw) {             /* a bent trunk of five pieces and six fat leaves */
      var px = x, py = -0.35, pz = z, n = 5, l = h / n, a, dx = cos(yaw), dz = sin(yaw);
      for (i = 0; i < n; i++) { a = lean * (i + 0.5) / n; b.cylinder({ rBottom: 0.15 - i * 0.012, rTop: 0.13 - i * 0.012, h: l * 1.12, seg: 7, at: [px + dx * sin(a) * l / 2, py + cos(a) * l / 2, pz + dz * sin(a) * l / 2], rot: [dz * a, 0, -dx * a], color: i & 1 ? WOOD : [0.78, 0.58, 0.39] }); px += dx * sin(a) * l; pz += dz * sin(a) * l; py += cos(a) * l; }
      for (k = 0; k < 6; k++) { a = k / 6 * TAU + yaw; b.push({ at: [px, py, pz], rot: [0, -a, 0] }); b.ellipsoid({ radii: [0.46, 0.07, 0.2], seg: 8, rings: 4, at: [0.40, 0.06, 0], rot: [0, 0, 0.12], color: k & 1 ? LEAF : LEAF2 }); b.ellipsoid({ radii: [0.40, 0.06, 0.16], seg: 8, rings: 4, at: [0.98, -0.14, 0], rot: [0, 0, -0.62], color: k & 1 ? LEAF : LEAF2 }); b.pop(); }
      b.sphere({ r: 0.13, seg: 7, rings: 5, at: [px + 0.12, py - 0.12, pz + 0.08], color: [0.55, 0.36, 0.24] }); b.sphere({ r: 0.12, seg: 7, rings: 5, at: [px - 0.1, py - 0.13, pz - 0.08], color: [0.60, 0.40, 0.27] });
    }
    palm(-3.6, -3.2, 2.5, 0.50, 3.9); palm(-2.4, -4.3, 1.9, 0.42, 4.9); palm(-4.6, -1.9, 1.6, 0.40, 3.2);                    /* north-west: the palms */
    /* south-west: a parasol and a towel */
    b.cylinder({ r: 0.06, h: 2.0, seg: 6, at: [-4.3, 0.5, 20.2], rot: [0, 0, 0.14], color: [1, 0.97, 0.9] });
    b.cone({ r: 1.35, h: 0.62, seg: 16, at: [-4.45, 1.6, 20.2], rot: [0, 0, 0.14], colorFn: function (p) { return (floor((Math.atan2(p[0], p[2]) / TAU + 1) * 8 + 0.01) & 1) ? [1, 0.98, 0.92] : [0.98, 0.50, 0.55]; } });
    b.roundBox({ size: [1.0, 0.06, 1.8], r: 0.03, seg: 1, at: [-4.15, -0.23, 22.1], rot: [0, 0.12, 0.08], color: [0.45, 0.76, 0.93] }); b.roundBox({ size: [0.8, 0.12, 0.36], r: 0.05, seg: 1, at: [-4.23, -0.16, 21.45], rot: [0, 0.12, 0.08], color: [1, 0.98, 0.92] });
    /* east: a jetty with a rowing boat */
    for (i = 0; i < 9; i++) b.roundBox({ size: [0.46, 0.1, 1.5], r: 0.04, seg: 1, at: [29.2 + i * 0.52, -0.16, 18.5], color: i & 1 ? [0.76, 0.55, 0.36] : [0.83, 0.62, 0.42] });
    [[30.6, 17.8], [30.6, 19.2], [33.2, 17.8], [33.2, 19.2]].forEach(function (p) { b.cylinder({ r: 0.1, h: 1.1, seg: 7, at: [p[0], -0.4, p[1]], color: [0.62, 0.43, 0.29] }); });
    b.ellipsoid({ radii: [1.15, 0.42, 0.55], seg: 12, rings: 6, at: [32.0, -0.58, 20.5], color: [0.96, 0.46, 0.44] }); b.ellipsoid({ radii: [0.95, 0.12, 0.40], seg: 12, rings: 4, at: [32.0, -0.22, 20.5], color: [0.62, 0.43, 0.29] });
    [-0.35, 0.4].forEach(function (x) { b.roundBox({ size: [0.24, 0.07, 0.86], r: 0.03, seg: 1, at: [32.0 + x, -0.12, 20.5], color: [1, 0.96, 0.88] }); });
    mesh.decor = b.build({ name: 'decor', outline: false });
  }
  function farIslands(r) {
    var b = G.builder(), i;
    for (i = 0; i < 8; i++) {
      var a = i / 8 * TAU + r() * 0.5, d = 46 + r() * 34, s = 2.2 + r() * 2.6, x = 12 + cos(a) * d, z = 12 + sin(a) * d;
      b.dome({ r: s * 1.35, h: s * 0.16, seg: 12, rings: 2, at: [x, SEA, z], color: [0.97, 0.89, 0.68] });
      b.dome({ r: s * 1.05, h: s * (0.3 + 0.35 * r()), seg: 12, rings: 4, at: [x, SEA + 0.12, z], color: i & 1 ? [0.52, 0.78, 0.42] : [0.46, 0.73, 0.45] });
      for (var k = 0; k < 3; k++) { var q = r() * TAU, e = s * 0.45, px = x + cos(q) * e, pz = z + sin(q) * e; b.cylinder({ r: 0.14, h: 1.2, seg: 5, at: [px, SEA + s * 0.4 + 0.4, pz], color: [0.60, 0.42, 0.28] }); b.sphere({ r: 0.7 + r() * 0.35, seg: 8, rings: 5, at: [px, SEA + s * 0.4 + 1.4, pz], color: k ? [0.42, 0.72, 0.42] : [0.98, 0.68, 0.78] }); }
      if (i === 2) { b.cylinder({ rBottom: 0.9, rTop: 0.6, h: 5, seg: 10, at: [x, SEA + 3.2, z], colorFn: function (p) { return (floor(p[1] * 1.0 + 10) & 1) ? [1, 1, 1] : [0.96, 0.46, 0.44]; } }); b.cylinder({ r: 0.5, h: 0.8, seg: 8, at: [x, SEA + 6.1, z], color: [1, 0.92, 0.55] }); b.cone({ r: 0.8, h: 0.7, seg: 10, at: [x, SEA + 6.8, z], color: [0.96, 0.46, 0.44] }); }
    }
    mesh.far = b.build({ name: 'far' });
  }
  function clouds(r) {
    var b = G.builder(), i, k;
    for (i = 0; i < 7; i++) { var a = i / 7 * TAU + r() * 0.4, d = 40 + r() * 16, y = 5 + r() * 6, s = 1.6 + r() * 1.3; b.push({ at: [cos(a) * d, y, sin(a) * d], rot: [0, -a + PI / 2, 0] });
      for (k = 0; k < 5; k++) b.ellipsoid({ radii: [s * [0.8, 1.1, 1.25, 1.0, 0.7][k], s * [0.5, 0.8, 0.95, 0.72, 0.45][k], s * 0.75], seg: 9, rings: 6, at: [(k - 2) * s * 0.95, 0, (k & 1) * 0.4], colorFn: function (p, n) { var t = smooth(n[1] * 0.7 + 0.6); return [0.76 + 0.24 * t, 0.84 + 0.16 * t, 0.98 + 0.02 * t]; } }); b.pop(); }
    mesh.clouds = b.build({ name: 'clouds' });
  }
  function toys() {                                 /* a rubber duck sails round the island */
    var b = G.builder(), Y = [1, 0.84, 0.28];
    b.ellipsoid({ radii: [0.42, 0.32, 0.55], seg: 10, rings: 6, at: [0, 0.18, 0], color: Y }); b.sphere({ r: 0.3, seg: 10, rings: 6, at: [0, 0.66, 0.26], color: Y }); b.cone({ r: 0.13, h: 0.3, seg: 6, at: [0, 0.4, -0.55], rot: [-0.9, 0, 0], color: Y });
    b.ellipsoid({ radii: [0.14, 0.06, 0.16], seg: 7, rings: 4, at: [0, 0.62, 0.58], color: [1, 0.55, 0.24] }); [-0.13, 0.13].forEach(function (x) { b.sphere({ r: 0.05, seg: 5, rings: 3, at: [x, 0.74, 0.5], color: [0.2, 0.12, 0.1], outline: false }); });
    mesh.duck = b.build({ name: 'duck' });
  }
  function cage(b, x, y, z) {
    for (var i = 0; i < 4; i++) { var u = (i & 1) - 0.5, v = (i >> 1) - 0.5, t = 0.07;
      b.box({ size: [1 + t, t, t], at: [x, y + 0.5 + u, z + v], color: WHITE }); b.box({ size: [t, 1 + t, t], at: [x + u, y + 0.5, z + v], color: WHITE }); b.box({ size: [t, t, 1 + t], at: [x + u, y + 0.5 + v, z], color: WHITE }); }
  }

  /* ---------------- pieces as loose meshes (ghost, pops, flying pieces) ---------------- */
  var shape = null;
  function colorOf(def, col, x, y, z) {
    if (!def.colorable) return WHITE;
    if (col === 17) return SF.COLORS[((x || 0) + (y || 0) + (z || 0)) % 8]; return SF.COLORS[col] || SF.COLORS[0];
  }
  function addPiece(b, id, rot, col, at) {
    b.push({ at: at, rot: [0, -(rot || 0) * PI / 2, 0] });
    if (id === 'block') b.roundBox({ size: [1, 1, 1], r: 0.13, seg: 1, at: [0, 0.5, 0], color: col });
    else if (id === 'roof') { b.roundBox({ size: [1.04, 0.3, 1.04], r: 0.1, seg: 1, at: [0, 0.17, 0], color: col }); b.dome({ r: 0.5, h: 0.42, seg: 8, rings: 3, at: [0, 0.3, 0], color: col }); }
    else if (id === 'rug') b.roundBox({ size: [1, 0.08, 1], r: 0.03, seg: 1, at: [0, 0.05, 0], color: col });
    else if (X.piece) X.piece(b, id, { col: col });
    b.pop();
  }
  function meshOf(id, col) {
    var k = id + col; if (pieceMesh[k]) return pieceMesh[k];
    var b = G.builder(); addPiece(b, id, 0, colorOf(SF.P[id], col, 0, 0, 0), [0, 0, 0]); return (pieceMesh[k] = b.build({ name: 'p-' + k }));
  }
  function axisRot(id, x, y, z, rot) { if ((id === 'door' || id === 'window') && fort && SF.grid && SF.grid.doorAxis) { var a = SF.grid.doorAxis(fort, x, y, z); return a === 1 ? 0 : 1; } return rot || 0; }   /* the door model is walked through along x */

  /* ---------------- particles ---------------- */
  var PMAX = 700, parts = [], pHead = 0, pScale = 1, spr = { x: 0, y: 0, z: 0, size: 1, w: null, h: null, rot: 0, color: [1, 1, 1], alpha: 1, tex: 'dot', blend: null, ground: false };
  for (var pi = 0; pi < PMAX; pi++) parts.push({ life: 0, t: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0, s0: 1, s1: 1, c: WHITE, a: 1, tex: 'dot', rot: 0, spin: 0, add: false, ground: false, flip: 0, wob: 0, floor: -99, delay: 0 });
  function sp(tex, x, y, z, size, color, alpha, add, ground, rot, w) {
    spr.tex = tex; spr.x = x; spr.y = y; spr.z = z; spr.size = size; spr.w = w == null ? null : w; spr.h = null; spr.color = color; spr.alpha = alpha; spr.blend = add ? 'add' : null; spr.ground = !!ground; spr.rot = rot || 0; G.sprite(spr);
  }
  function part(tex, x, y, z, vx, vy, vz, life, s0, s1, c, a, g) {
    var p = parts[pHead]; pHead = (pHead + 1) % PMAX;
    p.tex = tex; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.life = life; p.t = 0; p.s0 = s0; p.s1 = s1; p.c = c; p.a = a == null ? 1 : a; p.g = g || 0;
    p.drag = 0; p.rot = 0; p.spin = 0; p.add = p.ground = false; p.flip = p.wob = p.delay = 0; p.floor = -99; return p;
  }
  function rr(a, b) { return a + (b - a) * rnd(); }
  var C = { dust: [1, 0.97, 0.90], gold: [1, 0.84, 0.24], pink: [1, 0.56, 0.76], blue: [0.55, 0.82, 1], honey: [1, 0.70, 0.16], toot: [0.80, 0.93, 0.45], leaf: [0.44, 0.74, 0.36], soil: [0.62, 0.43, 0.28], lilac: [0.76, 0.66, 1], cream: [1, 0.93, 0.78], glow: [1, 0.80, 0.42], ink: [0.30, 0.24, 0.42] };
  var PARTY = [[1, 0.45, 0.55], [1, 0.82, 0.28], [0.45, 0.82, 0.60], [0.42, 0.72, 0.98], [0.76, 0.62, 0.98], [1, 0.62, 0.30]];
  var KINDS = {
    dust: function (x, y, z, o, n) { for (var i = 0; i < (n || 7); i++) { var a = i / (n || 7) * TAU + rnd(), s = rr(0.9, 1.7), p = part('puff', x + cos(a) * 0.42, y + 0.08, z + sin(a) * 0.42, cos(a) * s, rr(0.2, 0.7), sin(a) * s, rr(0.28, 0.5), 0.16, 0.42, o.color || C.dust, 0.75, 0); p.drag = 5; p.rot = rnd() * 6; } },
    poof: function (x, y, z, o, n) { for (var i = 0; i < (n || 12); i++) { var a = rnd() * TAU, e = rr(-0.4, 1), s = rr(0.6, 2.2), p = part('puff', x, y + 0.45, z, cos(a) * s, e * 1.8, sin(a) * s, rr(0.4, 0.75), 0.35, 0.8, o.color || WHITE, 0.92, -0.6); p.drag = 4; p.rot = rnd() * 6; } },
    stars: function (x, y, z, o, n) { for (var i = 0; i < (n || 6); i++) { var a = i / (n || 6) * TAU + rnd() * 0.6, s = rr(1.4, 2.6), p = part('star', x, y, z, cos(a) * s, rr(1.6, 3.4), sin(a) * s, rr(0.6, 0.95), 0.34, 0.16, o.color || C.gold, 1, 8); p.spin = rr(-7, 7); } },
    sparkle: function (x, y, z, o, n) { for (var i = 0; i < (n || 9); i++) { var a = rnd() * TAU, s = rr(0.2, 0.9), p = part('spark', x + rr(-0.4, 0.4), y + rr(0, 0.6), z + rr(-0.4, 0.4), cos(a) * s, rr(0.4, 1.5), sin(a) * s, rr(0.45, 0.95), 0.1, 0.34, o.color || C.glow, 1, 0); p.add = !o.solid; p.spin = rr(-2, 2); p.delay = rnd() * 0.18; } },
    chime: function (x, y, z, o, n) { for (var i = 0; i < (n || 3); i++) { var p = part(i ? 'spark' : 'star', x + rr(-0.35, 0.35), y + 0.1, z + rr(-0.35, 0.35), 0, rr(0.8, 1.9), 0, rr(0.7, 1.2), 0.2, 0.3, PARTY[floor(rnd() * 6)], 1, -0.3); p.spin = rr(-3, 3); p.wob = 0.5; p.delay = (o.delay || 0) + rnd() * 0.15; } },
    confetti: function (x, y, z, o, n) { for (var i = 0; i < (n || 26); i++) { var a = rnd() * TAU, s = rr(0.8, 3), p = part('square', x, y, z, cos(a) * s, rr(2.5, 5.5), sin(a) * s, rr(1.4, 2.4), 0.17, 0.17, PARTY[i % 6], 1, 5); p.drag = 1.3; p.flip = rr(7, 14); p.spin = rr(-5, 5); p.wob = 0.8; } },
    splash: function (x, y, z, o, n) { for (var i = 0; i < (n || 14); i++) { var a = rnd() * TAU, s = rr(0.8, 2.2), p = part('drop', x, y + 0.4, z, cos(a) * s, rr(2, 4.2), sin(a) * s, rr(0.5, 0.8), 0.24, 0.12, i % 3 ? C.blue : WHITE, 0.95, 10); p.rot = rr(-0.5, 0.5); } ring(x, y + 0.1, z, 0.4, 2.2, 0.5, C.blue); },
    bubbles: function (x, y, z, o, n) { for (var i = 0; i < (n || 6); i++) { var p = part('bubble', x + rr(-0.3, 0.3), y + rr(0.1, 0.5), z + rr(-0.3, 0.3), rr(-0.4, 0.4), rr(0.5, 1.3), rr(-0.4, 0.4), rr(0.7, 1.3), 0.12, rr(0.2, 0.36), WHITE, 0.95, -0.2); p.wob = 0.8; } },
    toot: function (x, y, z, o, n) { for (var i = 0; i < (n || 9); i++) { var a = rnd() * TAU, s = rr(0.6, 1.8), p = part(i % 4 === 3 ? 'swirl' : 'puff', x, y + 0.2, z, cos(a) * s, rr(0.4, 1.8), sin(a) * s, rr(0.6, 1.1), 0.25, i % 4 === 3 ? 0.5 : 0.85, i % 4 === 3 ? [0.55, 0.72, 0.25] : C.toot, 0.85, -0.5); p.drag = 3; p.rot = rnd() * 6; p.spin = rr(-2, 2); } ring(x, y + 0.1, z, 0.3, 4, 0.45, C.toot); },
    honey: function (x, y, z, o, n) { for (var i = 0; i < (n || 8); i++) { var a = rnd() * TAU, s = rr(0.3, 1.1), p = part('drop', x, y + 0.15, z, cos(a) * s, rr(1.2, 2.6), sin(a) * s, rr(0.45, 0.75), 0.26, 0.16, C.honey, 0.95, 9); p.rot = rr(-0.4, 0.4); } var q = part('splat', x, y + 0.12, z, 0, 0, 0, 0.7, 0.5, 1.25, C.honey, 0.7, 0); q.ground = true; },
    hearts: function (x, y, z, o, n) { for (var i = 0; i < (n || 4); i++) { var p = part('heart', x + rr(-0.35, 0.35), y + rr(0, 0.3), z + rr(-0.35, 0.35), 0, rr(0.7, 1.4), 0, rr(0.8, 1.4), 0.14, 0.34, o.color || C.pink, 1, 0); p.wob = 0.7; p.delay = i * 0.09; p.rot = rr(-0.3, 0.3); } },
    zzz: function (x, y, z) { var p = part('Z', x + 0.15, y + 0.2, z, 0.28, 0.55, 0, 1.9, 0.2, 0.5, WHITE, 1, 0); p.wob = 0.5; p.rot = 0.2; },
    bonk: function (x, y, z, o, n) { var p = part('burst', x, y + 0.5, z, 0, 0, 0, 0.24, 0.5, 1.25, [1, 0.94, 0.45], 1, 0); p.rot = rnd() * 6; KINDS.stars(x, y + 0.6, z, o, n || 5); },
    feathers: function (x, y, z, o, n) { for (var i = 0; i < (n || 9); i++) { var a = rnd() * TAU, s = rr(0.8, 2.4), p = part('drop', x, y + 0.5, z, cos(a) * s, rr(0.8, 2.4), sin(a) * s, rr(0.8, 1.5), 0.2, 0.2, i & 1 ? WHITE : [1, 0.9, 0.95], 1, 1.4); p.drag = 2.4; p.spin = rr(-4, 4); p.rot = rnd() * 6; p.wob = 1; } },
    crumbs: function (x, y, z, o, n) { for (var i = 0; i < (n || 5); i++) { var a = rnd() * TAU, s = rr(0.3, 1.1), p = part('circle', x, y + 0.45, z, cos(a) * s, rr(0.8, 2), sin(a) * s, rr(0.45, 0.7), 0.11, 0.07, i & 1 ? [0.93, 0.70, 0.42] : C.pink, 1, 8); p.floor = y + 0.06; } },
    leaves: function (x, y, z, o, n) { for (var i = 0; i < (n || 10); i++) { var a = rnd() * TAU, s = rr(0.6, 2), p = part('drop', x, y + 0.6, z, cos(a) * s, rr(1.4, 3.2), sin(a) * s, rr(0.6, 1.1), 0.24, 0.2, i & 1 ? C.leaf : [0.58, 0.84, 0.42], 1, 4); p.drag = 1.5; p.spin = rr(-6, 6); p.rot = rnd() * 6; } },
    dirt: function (x, y, z, o, n) { for (var i = 0; i < (n || 5); i++) { var a = rnd() * TAU, s = rr(0.4, 1.3), p = part('circle', x, y + 0.1, z, cos(a) * s, rr(1.2, 2.6), sin(a) * s, rr(0.4, 0.7), 0.17, 0.1, C.soil, 1, 9); p.floor = y + 0.05; } },
    paint: function (x, y, z, o, n) { for (var i = 0; i < (n || 6); i++) { var a = rnd() * TAU, s = rr(0.8, 1.8); part('drop', x, y + 0.5, z, cos(a) * s, rr(0.8, 2.2), sin(a) * s, rr(0.35, 0.6), 0.22, 0.1, o.color || C.pink, 1, 7); } }
  };
  function ring(x, y, z, s0, s1, life, c, delay) { var p = part('ring', x, y, z, 0, 0, 0, life, s0, s1, c, 0.9, 0); p.ground = true; p.delay = delay || 0; return p; }
  R.burst = function (kind, x, y, z, o) { o = o || {}; var k = KINDS[kind]; if (k && ready) k(x, y, z, o, o.n ? max(1, Math.round(o.n * pScale)) : 0); };
  function stepParts() {
    for (var i = 0; i < PMAX; i++) {
      var p = parts[i]; if (p.t >= p.life) continue;
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.t += dt; if (p.t >= p.life) continue;
      p.vy -= p.g * dt; if (p.drag) { var k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (p.y < p.floor) { p.y = p.floor; p.vy = abs(p.vy) * 0.35; p.vx *= 0.5; p.vz *= 0.5; }
      var u = p.t / p.life, s = (p.s0 + (p.s1 - p.s0) * (1 - (1 - u) * (1 - u))) * min(1, 0.4 + p.t * 12), a = p.a * (u > 0.65 ? (1 - u) / 0.35 : 1);
      var wx = p.wob ? sin(p.t * 5 + i) * p.wob * 0.16 : 0;
      if (p.tex === 'Z') { G.text('Z', p.x + wx, p.y, p.z, s, { color: '#ffffff', stroke: '#6a5acd', px: 48, strokeWidth: 9, alpha: a, rot: p.rot + wx }); continue; }
      sp(p.tex, p.x + wx, p.y, p.z, s, p.c, a, p.add, p.ground, p.rot, p.flip ? s * max(0.15, abs(cos(p.t * p.flip))) : null);
    }
  }

  /* ---------------- loose pieces: pop on placing, shrink on removing, fly out when pushed ---------------- */
  var tc = [1, 1, 1], loose = [], lopt = { tint: null, alpha: 1, outline: true, flash: 0 };
  function addLoose(o) { if (loose.length >= 14) loose.shift(); o.t = 0; loose.push(o); }
  function drawLoose() {
    for (var i = loose.length - 1; i >= 0; i--) {
      var o = loose[i]; o.t += dt; var u = o.t / o.life; if (u >= 1) { loose.splice(i, 1); continue; }
      var sx = 1, sy = 1; P3[0] = o.x + 0.5; P3[1] = o.y; P3[2] = o.z + 0.5; E3[0] = E3[2] = 0; E3[1] = -(o.rot || 0) * PI / 2; lopt.alpha = 1; lopt.flash = 0;
      if (o.mode === 'pop') { var w = Math.exp(-u * 4) * cos(u * 9); sx = 1.012 + 0.20 * max(0, w); sy = 1.012 + 0.16 * abs(sin(u * PI * 1.5)) * (1 - u); lopt.flash = 0.35 * (1 - u) * (1 - u); }
      else if (o.mode === 'shrink') { sx = sy = (1 - u) * (1 + 0.5 * sin(u * PI)); P3[1] += u * 0.7 + (1 - sy) * 0.4; E3[1] += u * 2.4; }
      else { P3[0] += o.dx * u * 1.6; P3[2] += o.dz * u * 1.6; P3[1] += sin(u * PI) * 0.9; E3[0] = o.dz * u * 4; E3[2] = -o.dx * u * 4; sx = sy = u > 0.6 ? 1 - (u - 0.6) / 0.4 : 1; }
      S3[0] = S3[2] = max(0.01, sx); S3[1] = max(0.01, sy);
      lopt.tint = M.tint ? M.tint(o.x + 0.5, o.y + 0.5, o.z + 0.5, tc) : WHITE; lopt.outline = i < 5; G.draw(meshOf(o.id, o.col), m4.fromTRS(mat, P3, E3, S3), lopt);
    }
  }
  var CT = [1, 1, 1]; function cakeTint() { CT[0] = lerp(1.35, 2.3, NK); CT[1] = lerp(1.25, 1.62, NK); CT[2] = lerp(1.15, 1.15, NK); return CT; }   /* cupcakes keep their candy colours in the moonlight */
  var arcs = [];                                    /* stars and cupcakes that fly along an arc to their place */
  function drawArcs() {
    for (var i = arcs.length - 1; i >= 0; i--) {
      var a = arcs[i]; a.t += dt; var u = a.t / a.life;
      if (a.uid != null) { var v = vis[a.uid]; if (v) { var sk = a.slot == null ? 0 : slotOff(a.slot, max(v.r.need || 0, v.r.stars ? v.r.stars.length : 0)); a.tx = v.x + camera.view[0] * sk; a.ty = v.top; a.tz = v.z + camera.view[8] * sk; } }
      if (u >= 1) { arcs.splice(i, 1); if (a.done) a.done(a); continue; }
      if (a.hold > 0) { a.t = 0; a.hold -= dt; sp('star', a.x, a.y + 0.05 * sin(time * 12), a.z, 0.95 * backOut((0.35 - a.hold) * 6), C.gold, 1, false, false, 0.25 * sin(time * 9)); continue; }
      var e = smooth(u), x = lerp(a.x, a.tx, e), y = lerp(a.y, a.ty, e) + sin(u * PI) * a.h, z = lerp(a.z, a.tz, e);
      if (a.cake) { X.cake(G, x, y, z, time, cakeTint(), 1.3); if (rnd() < dt * 40) KINDS.sparkle(x, y, z, {}, 1); }
      else sp('star', x, y, z, lerp(0.95, 0.42, e) * min(1, 0.3 + u * 6), C.gold, 1, false, false, (1 - e) * 5);
    }
  }

  /* ---------------- day and night ---------------- */
  R.setNight = function (k, seconds) { nightFrom = NK; nightTo = clamp(k, 0, 1); nightLen = seconds || 0; nightT = 0; if (!nightLen) { NK = nightTo; nightT = 1; nightShown = -1; if (ready) applyNight(); } };
  function applyNight() {
    var k = NK; if (abs(k - nightShown) < 0.002) return; nightShown = k;
    var hz = mix3([0.80, 0.91, 1.0], [1.0, 0.72, 0.62], [0.24, 0.25, 0.46], k);
    G.setLight({ dir: mix3([0.5, 0.74, 0.45], [0.2, 0.72, 0.5], [-0.35, 0.8, 0.45], k), color: mix3([0.80, 0.75, 0.64], [0.80, 0.56, 0.44], [0.30, 0.36, 0.56], k), sky: mix3([0.46, 0.50, 0.58], [0.44, 0.40, 0.54], [0.30, 0.35, 0.58], k), ground: mix3([0.33, 0.30, 0.28], [0.30, 0.25, 0.30], [0.20, 0.20, 0.34], k) });
    G.setSky({ top: mix3([0.34, 0.63, 0.96], [0.50, 0.42, 0.78], [0.07, 0.09, 0.25], k), horizon: hz, bottom: mix3([0.45, 0.74, 0.86], [0.85, 0.55, 0.62], [0.13, 0.16, 0.33], k),
      sun: { dir: mix3([0.5, 0.5, -0.6], [0.2, 0.10, -0.8], [-0.55, 0.42, -0.75], k), color: mix3([1, 0.92, 0.6], [1, 0.70, 0.42], [0.86, 0.90, 1.0], k), size: 0.055 },
      clouds: { count: 5, color: mix3([1, 1, 1], [1, 0.86, 0.84], [0.36, 0.38, 0.62], k), shade: mix3([0.84, 0.9, 1], [0.92, 0.66, 0.78], [0.26, 0.28, 0.50], k), edge: mix3([0.55, 0.68, 0.86], [0.70, 0.46, 0.66], [0.18, 0.19, 0.38], k) } });
    G.setFog(hz, 45, 140); G.setOutline({ color: mix3([0.20, 0.12, 0.09], [0.18, 0.09, 0.14], [0.07, 0.06, 0.16], k), thickness: 0.035, minPx: 0.9, maxPx: 3 });
    waterTint = mix3([1, 1, 1], [1.0, 0.76, 0.80], [0.46, 0.55, 0.82], k);
  }
  function stepNight() {
    if (nightT < 1) { nightT = min(1, nightT + dt / nightLen); NK = lerp(nightFrom, nightTo, smooth(nightT)); applyNight(); if (M.setNight) M.setNight(NK, 1); return; }
    applyNight(); if (M.setNight) M.setNight(NK, calm || NK < 0.05 ? 1 : 1 + 0.045 * sin(time * 7.3) + 0.03 * sin(time * 12.1 + 1));   /* lanterns breathe a little */
  }

  /* ---------------- camera ---------------- */
  function wantPitch(d) { cam.pitch = clamp(d, PITCH0, PITCH1); }
  R.orbit = function (dy, dp) { cam.yaw += dy || 0; wantPitch(cam.pitch + (dp || 0)); };
  R.zoom = function (f) {
    var d = clamp(cam.dist * (f || 1), DIST0, DIST1), k = 1 - d / cam.dist; cam.dist = d; if (isFollowing()) return;
    if (k > 0 && time - anchor.t < 4) { cam.x += (anchor.x - cam.x) * min(1, k * 1.4); cam.z += (anchor.z - cam.z) * min(1, k * 1.4); }
    else if (k < 0) { cam.x += (12 - cam.x) * min(1, -k * 1.2); cam.z += (12 - cam.z) * min(1, -k * 1.2); }
    cam.x = clamp(cam.x, 2, 22); cam.z = clamp(cam.z, 2, 22);
  };
  R.turn = function (d) { cam.yaw += (d > 0 ? 1 : -1) * PI / 4; };
  R.focus = function (x, y, z) { cam.x = clamp(x, 1, 23); cam.y = clamp(y, 0.4, 7); cam.z = clamp(z, 1, 23); };
  R.shake = function (k) { if (!calm) shakeK = min(1, shakeK + (k || 0.4)); };
  R.setCut = function (y) { cutManual = y == null || y >= SF.MAXY ? null : max(0, y); };
  function isFollowing() { return !!cam.follow || lastState === 'night'; }
  function look(x, y, z, w, len) { if (calm) return; if (w >= moment.w * (moment.t > 0 ? 1 : 0)) { moment.x = x; moment.y = y; moment.z = z; moment.w = w; moment.t = len || 1.2; } }
  function solidAt(x, y, z) { if (!isSolid(x, y, z)) return false; return !(M.ghostly && M.ghostly(SF.I(x, y, z))); }
  function isSolid(x, y, z) { if (!fort || y < 0 || !SF.inside(x, y, z)) return false; var p = SF.PIECES[fort.id[SF.I(x, y, z)]]; return !!(p && (p.solid || p.door)); }
  R.ghosted = function (x, y, z) { return !!(M.ghostly && SF.inside(x, y, z) && M.ghostly(SF.I(x, y, z))); };
  /* DISTANCES come from the screen: a cell should be px pixels big, but at least w cells must fit across and h down */
  function distFor(px, w, h) { var H = G.cssHeight || 720, W = G.cssWidth || 1280, k = 2 * Math.tan(camera.fov / 2); return max(H / (px * k), h / k, w * H / (k * W)); }
  function nightDist() { return clamp(min(distFor(85, 0, 0), 10.2), distFor(1e9, 7, 5), 24); }
  function dayDist() { var t = SF.game && SF.game.fs ? SF.game.fs.tut : 9, first = t != null && t < 5; return clamp(min(distFor(first ? 66 : 53, 0, 0), first ? 13.5 : 17), distFor(1e9, first ? 9.5 : 11, first ? 7.5 : 8.5), 27); }
  /* the part of the screen the tray leaves free: px the middle of it lies above the middle of the screen */
  var trayT = 0, trayPx = 0;
  function trayShift(st) {
    if (st !== 'day') return 0; if ((trayT -= dt) > 0) return trayPx; trayT = 0.5; trayPx = 0;
    var d = typeof document !== 'undefined' && document.querySelector ? document.querySelector('.sf-dock') : null, H = G.cssHeight, b = d && d.getBoundingClientRect ? d.getBoundingClientRect() : null;
    if (b && b.height > 0 && b.top > H * 0.4 && b.top < H) trayPx = clamp((H - b.top - min(56, H * 0.08)) / 2, 0, H * 0.18); return trayPx;
  }
  function eyeBlocked(p) { for (var i = 0; i < 9; i++) { var o = i === 8 ? 0 : 0.55; if (solidAt(floor(p[0] + (i & 1 ? o : -o)), floor(p[1] + (i & 2 ? o : -o)), floor(p[2] + (i & 4 ? o : -o)))) return true; } return false; }
  var EYE = [0, 0, 0], TGT = [0, 0, 0], ray = { o: [0, 0, 0], d: [0, 0, 0] };
  function eyeAt(pitch, dist, out) { out[0] = cur.x + cur.sx + sin(cur.yaw) * cos(pitch) * dist; out[1] = cur.y + sin(pitch) * dist; out[2] = cur.z + cur.sz + cos(cur.yaw) * cos(pitch) * dist; return out; }
  /* can the eye see this point? thin and flat pieces and windows do not count as walls */
  function sees(o, x, y, z) {
    if (!M.pick) return true; var dx = x - o[0], dy = y - o[1], dz = z - o[2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    ray.o[0] = o[0]; ray.o[1] = o[1]; ray.o[2] = o[2]; ray.d[0] = dx / l; ray.d[1] = dy / l; ray.d[2] = dz / l;
    var h = M.pick(ray, l - 0.45); if (!h || h.y < 0 || h.t > l - 0.45) return true;
    var p = fort && SF.PIECES[fort.id[SF.I(h.x, h.y, h.z)]]; return !p || !!p.flat || p.id === 'window' || p.id === 'fence';
  }
  var replayYaw = null, autoD = 0, act = null, actT = 0, lean = { x: 0, y: 0, z: 0, k: 1 };
  /* what is worth watching besides Capy: a toy about to go off, a cupcake on the run, or simply the nearest cheetah */
  function toyNear(r) {
    if (!fort || r.act === 'sleep' || r.act === 'bathe' || r.act === 'fly' || r.going === 'gone' || r.going === 'home') return null; var x = floor(r.x), y = floor(r.y + 0.3), z = floor(r.z), hx = sin(r.heading || 0), hz = cos(r.heading || 0), S = last && last.S;
    for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) { if (!SF.inside(x + a, y, z + b) || a * hx + b * hz < -0.1) continue; var i = SF.I(x + a, y, z + b), p = SF.PIECES[fort.id[i]]; if (p && p.toy && !(r.used && r.used[i]) && !(S && S.toys && S.toys[i] && S.toys[i].readyAt > S.t)) return p.id; }
    return null;
  }
  function pickAction(S, h) {
    var best = null, bs = 1e9, i, L = S.raiders || [];
    for (i = 0; i < L.length; i++) { var r = L[i]; if (r.going === 'gone' || (r.act === 'sleep' && r.actT > 2)) continue; var d = Math.hypot(r.x - h.x, r.z - h.z), s = d + abs(r.y - h.y) - (r.cake ? 6 : 0) - (r === act ? 2 : 0) - (toyNear(r) ? 6 : 0) + (r.going === 'home' ? 3 : 0); if (d < 15 && s < bs) { bs = s; best = r; } }
    return best;
  }
  function stepCamera(info) {
    var S = info.S, st = info.state, hero = S && S.heroes && S.heroes[0], rep = info.replay, follow = !rep && (st === 'night' || st === 'dusk' || cam.follow) && hero, gx = cam.x, gy = cam.y, gz = cam.z, gd, gp, gyaw, kPos = 7, auto = st === 'night' || st === 'dusk' ? nightDist() : st === 'dawn' ? clamp(distFor(43, 13, 11), 12, 27) : dayDist();
    if (st !== lastState) {
      if (st === 'night' || (st === 'dusk' && !dayCam)) { if (!dayCam) dayCam = { dist: abs(cam.dist - autoD) < 0.01 ? 0 : cam.dist, pitch: cam.pitch, yaw: cam.yaw, x: cam.x, y: cam.y, z: cam.z }; cam.dist = autoD = auto; wantPitch(min(cam.pitch, 0.84)); }
      if (st === 'dawn') { cam.dist = autoD = auto; cam.x = cam.z = 12; cam.y = 1; }
      if (st === 'day' && dayCam) { autoD = auto; cam.dist = dayCam.dist || auto; cam.pitch = dayCam.pitch; cam.yaw = cur.yaw + wrap(dayCam.yaw - cur.yaw); cam.x = dayCam.x; cam.y = dayCam.y; cam.z = dayCam.z; dayCam = null; }
      lastState = st; trayT = 0;
    }
    if (abs(cam.dist - autoD) < 0.01 && !rep) cam.dist = autoD = auto;                 /* nobody zoomed: keep up with a turned phone or a new window */
    if (st === 'dawn' && !rep && !calm) cam.yaw += dt * 0.16;
    gd = cam.dist; gp = cam.pitch; gyaw = cam.yaw;
    if (follow) {
      gx = lerp(hero.ox, hero.x, info.alpha); gy = lerp(hero.oy, hero.y, info.alpha) + 0.5; gz = lerp(hero.oz, hero.z, info.alpha); kPos = 4;
      if (st !== 'day') { cam.x = gx; cam.z = gz; }
    }
    /* by day: lean a little towards a funny moment */
    moment.t -= dt; var near = moment.t > 0 && !rep && (!follow || Math.hypot(moment.x - gx, moment.z - gz) < 13);
    momentK += ((near ? moment.w : 0) - momentK) * damp(near ? 3 : 2, dt);
    if (follow && st === 'night') {                 /* Capy and the nearest action share the picture; the camera glides, it never jumps */
      if ((actT -= dt) < 0) { actT = 0.25; act = S ? pickAction(S, hero) : null; }
      var tx = 0, ty = 0, tz = 0, zoom = 1; if (act && act.going === 'gone') act = null;
      if (act || near) {
        var gag = near && moment.w > 0.5, ax = gag ? moment.x : act ? act.x : gx, ay = gag ? moment.y : act ? act.y : gy, az = gag ? moment.z : act ? act.z : gz, dx = ax - gx, dz = az - gz, sep = Math.hypot(dx, dz), hot = gag || (act && (act.cake || toyNear(act))), room = cam.dist * (hot ? 0.42 : 0.27), w = sep > 0.01 ? min(0.5, room / sep) : 0;
        tx = dx * w; tz = dz * w; ty = clamp(ay - gy + 0.5, -2, 3) * w; zoom = 1 + clamp((sep - 4.5) * 0.05, 0, hot ? 0.38 : 0.12); if (gag && sep < 4) zoom = 1 - 0.08 * momentK;
      }
      if (calm) zoom = 1; var kl = damp(hotLean(near) ? 3.2 : 1.6, dt); lean.x += (tx - lean.x) * kl; lean.y += (ty - lean.y) * kl; lean.z += (tz - lean.z) * kl; lean.k += (zoom - lean.k) * kl;
      gx += lean.x; gy += lean.y; gz += lean.z; gd *= lean.k; kPos = 5;
    } else { lean.x = lean.y = lean.z = 0; lean.k = 1; act = null; if (follow || st === 'day') { var mk = momentK * (follow ? 0.30 : 0.12); gx += (moment.x - gx) * mk; gy += (moment.y - gy) * mk * 0.6; gz += (moment.z - gz) * mk; gd *= 1 - 0.05 * momentK; } }
    if (rep) {
      var f = rep.focus, o = starOf(info); if (o === rep) o = null;
      gx = o ? lerp(o.ox == null ? o.x : o.ox, o.x, info.alpha || 0) : f ? f[0] : rep.x == null ? gx : rep.x; gy = (o ? o.y : f ? f[1] : rep.y == null ? gy : rep.y) + 0.5; gz = o ? lerp(o.oz == null ? o.z : o.oz, o.z, info.alpha || 0) : f ? f[2] : rep.z == null ? gz : rep.z;
      gd = clamp(distFor(98, 6, 4.4), 5, rep.dist || 9.5); gp = rep.pitch || 0.72; kPos = 5;
      if (replayYaw == null) { replayYaw = openYaw(gx, gy, gz, gp, gd, rep.path); if (Math.hypot(gx - cur.x, gz - cur.z) > 5) { cur.x = gx; cur.y = gy; cur.z = gz; cur.yaw = replayYaw - 0.25; cur.dist = gd * 1.4; cur.pitch = gp; } } replayYaw += calm ? 0 : dt * 0.10; gyaw = cur.yaw + wrap(replayYaw - cur.yaw);
    } else if (replayYaw != null) { replayYaw = null; cam.yaw = cur.yaw + wrap(cam.yaw - cur.yaw); }
    cur.x += (gx - cur.x) * damp(kPos, dt); cur.y += (gy - cur.y) * damp(kPos, dt); cur.z += (gz - cur.z) * damp(kPos, dt);
    cur.yaw += (gyaw - cur.yaw) * damp(rep ? 5 : 13, dt); cur.pitch += (gp - cur.pitch) * damp(13, dt); cur.dist *= Math.pow(gd / cur.dist, damp(rep || st === 'dawn' ? 3 : 8, dt));
    var up = trayShift(st) * (2 * Math.tan(camera.fov / 2) * cur.dist / (G.cssHeight || 720)) / sin(cur.pitch), ks = damp(6, dt); cur.sx += (sin(cur.yaw) * up - cur.sx) * ks; cur.sz += (cos(cur.yaw) * up - cur.sz) * ks;     /* the tray covers the bottom: aim lower, so the yard sits in what is left */
    /* the eye never sits inside a piece: rise over it, and pull in if even that fails */
    var pit = cur.pitch, lift = 0, d = cur.dist; while (lift < 0.8 && pit + lift < PITCH1 + 0.1 && eyeBlocked(eyeAt(pit + lift, d, EYE))) lift += 0.05;
    cur.lift += (lift - cur.lift) * damp(lift > cur.lift ? 14 : 3, dt); pit += cur.lift; eyeAt(pit, d, EYE);
    for (var g = 0; g < 14 && eyeBlocked(EYE); g++) { d *= 0.92; eyeAt(pit, d, EYE); }
    for (g = 0; g < 40 && eyeBlocked(EYE); g++) EYE[1] += 0.3;           /* walled in on that side: over the top */
    shakeK *= Math.exp(-6 * dt); var sh = shakeK * shakeK * 0.16;
    TGT[0] = cur.x + cur.sx + sin(time * 47) * sh; TGT[1] = cur.y + sin(time * 53 + 1) * sh; TGT[2] = cur.z + cur.sz + sin(time * 41 + 2) * sh;
    camera.lookAt(EYE, TGT); camera.eyeDist = d;
  }
  function hotLean(near) { return (near && moment.w > 0.5) || (act && (act.cake || toyNear(act))); }
  /* the side from which most of the clip can be seen. path: where he will be */
  function openYaw(x, y, z, p, d, path) {
    var best = cur.yaw, bs = -9, P = path && path.length ? path : [[x, y - 0.5, z]], step = max(1, floor(P.length / 8)), i, k;
    for (i = 0; i < 12; i++) {
      var a = cur.yaw + i / 12 * TAU, s = -abs(wrap(a - cur.yaw)) * 0.08, n = 0, ok = 0; EYE[0] = x + sin(a) * cos(p) * d; EYE[1] = y + sin(p) * d; EYE[2] = z + cos(a) * cos(p) * d; if (eyeBlocked(EYE)) s -= 1;
      for (k = 0; k < P.length; k += step) { n++; if (sees(EYE, P[k][0], P[k][1] + 0.5, P[k][2])) ok++; if (sees(EYE, P[k][0], P[k][1] + 1.6, P[k][2])) ok += 0.3; } s += 1.2 * ok / n; if (s > bs) { bs = s; best = a; }
    }
    return best;
  }
  /* who the replay is about: a raider by uid, or the spot itself */
  function starOf(info) { var p = info.replay, S = info.S, i; if (p.uid != null && S && S.raiders) for (i = 0; i < S.raiders.length; i++) if (S.raiders[i].uid === p.uid) return S.raiders[i]; return p.x != null ? p : null; }
  /* ---------------- see-through: open what the action is in, look through what stands in the way ---------------- */
  var mask = new Uint8Array(SF.N), maskOn = false, maskT = 0, comp = new Int16Array(SF.N), comps = [], compV = -1, compF = null, regs = new Map(), losT = new Float32Array(SF.W * SF.D), losY = new Int8Array(SF.W * SF.D), LAY = SF.W * SF.D, limit = new Int8Array(SF.W * SF.D), HOLD = 1.1, STAY = 2.4;
  /* covered places: cells with something solid above, joined through doors, one list per storey. Smaller than 4 cells is no place */
  function covers() {
    if (compF === fort && compV === fort.version) return; compF = fort; compV = fort.version; comp.fill(-1); comps = []; var x, z, y, i, k, q, top = new Int8Array(LAY).fill(-1), solid = function (i) { var p = SF.PIECES[fort.id[i]]; return p && p.solid; };
    for (i = 0; i < (SF.MAXY + 1) * LAY; i++) if (solid(i)) top[i % LAY] = floor(i / LAY);
    for (y = 0; y < SF.MAXY; y++) for (z = 0; z < SF.D; z++) for (x = 0; x < SF.W; x++) {
      i = SF.I(x, y, z); if (comp[i] >= 0 || solid(i) || top[i % LAY] <= y) continue; var L = [i], n = comps.length; comp[i] = n;
      for (k = 0; k < L.length; k++) for (q = 0; q < 4; q++) { var cx = L[k] % SF.W + SF.DIRS[q][0], cz = floor(L[k] / SF.W) % SF.D + SF.DIRS[q][1]; if (cx < 0 || cz < 0 || cx >= SF.W || cz >= SF.D) continue; var j = SF.I(cx, y, cz); if (comp[j] < 0 && !solid(j) && top[j % LAY] > y) { comp[j] = n; L.push(j); } }
      comps.push({ y: y, cells: L });
    }
    var old = regs; regs = new Map(); old.forEach(function (t, c) { var n = comp[c]; if (n >= 0 && t > time) { var k = comps[n].cells[0]; regs.set(k, max(t, regs.get(k) || 0)); } });
  }
  function openPlace(n, hold) { if (n < 0 || comps[n].cells.length < 4) return false; var k = comps[n].cells[0]; regs.set(k, max(regs.get(k) || 0, time + hold)); return true; }
  function placeAt(x, y, z) { x = floor(x); y = floor(y + 0.3); z = floor(z); return SF.inside(x, y, z) ? comp[SF.I(x, y, z)] : -1; }
  R._openKey = function () { return Array.from(regs.keys()).sort().join(); };
  function maskable(p) { return p && !p.toy && p.id !== 'stand'; }
  /* everything between the camera and this point becomes ghost */
  function clearView(x, y, z) {
    var e = camera.pos, dx = e[0] - x, dy = e[1] - y, dz = e[2] - z, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, was = SF.inside(floor(x), floor(y), floor(z)) ? SF.I(floor(x), floor(y), floor(z)) : -1, low = floor(y); dx /= l;       /* the doorway he stands in does not count */ dy /= l; dz /= l;
    for (var t = 0.42; t < l; t += 0.14) {
      var py = y + dy * t; if (py >= SF.MAXY + 1.01) break; var cx = floor(x + dx * t), cy = floor(py), cz = floor(z + dz * t); if (!SF.inside(cx, cy, cz)) continue; var i = SF.I(cx, cy, cz), p = SF.PIECES[fort.id[i]]; if (i === was || !p || !(p.solid || p.door) || !maskable(p) || (p.id === 'fence' && py - cy > 0.55)) continue; was = i;
      var hit = false, yy, k; for (yy = cy - 1; yy >= 0 && !hit; yy--) for (k = 0; k < 9 && !hit; k++) { var qx = cx + [0, 1, -1, 0, 0, 1, 1, -1, -1][k], qz = cz + [0, 0, 0, 1, -1, 1, -1, 1, -1][k]; if (SF.inside(qx, yy, qz)) hit = openPlace(comp[SF.I(qx, yy, qz)], STAY); }
      var wide = cy > low ? 1 : 0;                  /* a wall on his own floor opens one block wide, more would look like a hole */
      if (!hit) for (var a = -wide; a <= wide; a++) for (var b = -wide; b <= wide; b++) { if (!SF.inside(cx + a, 0, cz + b)) continue; k = cx + a + SF.W * (cz + b); if (losT[k] < time || cy < losY[k]) losY[k] = cy; losT[k] = time + HOLD; }
    }
  }
  function inView(b) { var p = R.project(b.x, b.y + 0.5, b.z); return p.visible && p.x > -40 && p.y > -40 && p.x < G.cssWidth + 40 && p.y < G.cssHeight + 40; }
  function stepOpen(info) {
    if (cutManual !== cutShown) { cutShown = R.cut = clean ? null : cutManual; if (M.setCut) M.setCut(cutShown); }
    if (!M.setOpen) return; var S = info.S, on = fort && S && !clean && (info.state === 'night' || info.replay || cam.follow), i, k;
    if (!on) { if (maskOn) { maskOn = false; regs.clear(); losT.fill(0); M.setOpen(null); } return; }
    if ((maskT -= dt) > 0) return; maskT = 0.12; maskOn = true; covers();
    (S.heroes || []).forEach(function (h) { openPlace(placeAt(h.x, h.y, h.z), STAY); clearView(h.x, max(0, h.y) + 0.62, h.z); });
    if (fort.stand >= 0 && info.state !== 'day') { var c = SF.XYZ(fort.stand), n = -1; for (k = 0; k < 4 && n < 0; k++) n = placeAt(c[0] + SF.DIRS[k][0], c[1], c[2] + SF.DIRS[k][1]); openPlace(n, STAY); if (inView({ x: c[0] + 0.5, y: c[1], z: c[2] + 0.5 })) clearView(c[0] + 0.5, c[1] + 0.7, c[2] + 0.5); }
    (S.raiders || []).forEach(function (r) { if (r.going === 'gone' || (r.act === 'sleep' && r.actT > 4)) return; openPlace(placeAt(r.x, max(0, r.y), r.z), STAY); if (inView(r)) clearView(r.x, max(0, r.y) + 0.62, r.z); });
    if (S.cakes && S.cakes.loose) S.cakes.loose.forEach(function (q) { openPlace(placeAt(q.x, q.y, q.z), HOLD); if (inView(q)) clearView(q.x, q.y + 0.3, q.z); });
    /* the mask: per column, everything above the lowest open floor. Walls round the place come down with it, and its eaves */
    mask.fill(0); limit.fill(99);
    regs.forEach(function (t, c) {
      if (t < time) { regs.delete(c); return; } var P = comps[comp[c]]; if (!P) return;
      P.cells.forEach(function (i) { var x = i % SF.W, z = floor(i / SF.W) % SF.D; for (var a = -1; a <= 1; a++) for (var b = -1; b <= 1; b++) if (x + a >= 0 && z + b >= 0 && x + a < SF.W && z + b < SF.D) { var q = x + a + SF.W * (z + b); if (P.y < limit[q]) limit[q] = P.y; } });
    });
    var ROOF = SF.P.roof.n, W = SF.W, n0;
    for (k = 0; k < LAY; k++) if (limit[k] < 99) for (i = k + LAY * (limit[k] + 1); i < SF.N; i += LAY) if (fort.id[i] && maskable(SF.PIECES[fort.id[i]])) mask[i] = 1;
    for (n0 = 0; n0 < 2; n0++) for (i = LAY; i < SF.N; i++) if (fort.id[i] === ROOF && !mask[i]) { var x = i % W, z = floor(i / W) % SF.D; if ((x && mask[i - 1] === 1 + n0 * 2 && fort.id[i - 1] === ROOF) || (x < W - 1 && mask[i + 1] === 1 + n0 * 2 && fort.id[i + 1] === ROOF) || (z && mask[i - W] === 1 + n0 * 2 && fort.id[i - W] === ROOF) || (z < SF.D - 1 && mask[i + W] === 1 + n0 * 2 && fort.id[i + W] === ROOF)) mask[i] = 3 + n0 * 2; }
    for (i = 0; i < SF.N; i++) if (mask[i] > 2) mask[i] = 1;
    for (k = 0; k < LAY; k++) if (losT[k] > time) for (i = k + LAY * losY[k]; i < SF.N; i += LAY) if (!mask[i] && fort.id[i] && maskable(SF.PIECES[fort.id[i]])) mask[i] = 2;
    M.setOpen(mask);
  }

  /* ---------------- fort hand-over ---------------- */
  R.setFort = function (f) {
    fort = f; if (!f) return; seenVersion = f.version; shId = new Uint8Array(f.id); shRot = new Uint8Array(f.rot); shCol = new Uint8Array(f.col); awaySig = ''; hideSig = '';
    if (ready && M.setFort) M.setFort(f);
  };
  R.changed = function (ch) {
    if (!fort || !ch || !ch.length) return; for (var k = 0; k < ch.length; k++) { var i = ch[k].i; shId[i] = fort.id[i]; shRot[i] = fort.rot[i]; shCol[i] = fort.col[i]; }
    if (ready) M.touch(ch);
  };
  function syncFort(info) {
    var S = info.S, f = (S && S.fort) || info.fort || (info.B && info.B.fort) || fort; if (!f) return;
    if (f !== fort) R.setFort(f);
    if (f.version !== seenVersion) {
      seenVersion = f.version; var ch = null;
      for (var i = 0; i < SF.N; i++) if (f.id[i] !== shId[i] || f.rot[i] !== shRot[i] || f.col[i] !== shCol[i]) (ch || (ch = [])).push({ i: i, a: [shId[i], shRot[i], shCol[i]], b: [f.id[i], f.rot[i], f.col[i]] });
      if (ch) R.changed(ch);
    }
  }

  /* ---------------- the smell ribbon ---------------- */
  var ribFade = 1, ribDim = -9, RN = 128, RMAX = 4, rib = { data: new Float32Array(RMAX * (RN - 1) * 6 * 14), list: [], n: 0 };
  var HUES = [[1, 1, 1], [1, 0.90, 0.80], [0.92, 0.88, 1.0], [1, 0.82, 0.92]];
  for (var ri = 0; ri < RMAX; ri++) rib.list.push({ P: new Float32Array(RN * 3), T: new Float32Array(RN * 3), len: 0, tlen: 0, w: 0, on: false, sig: 0, grow: 0, kick: 0, walls: [] });
  function ribbonPath(r, cells) {
    var pts = [], i, k, c0 = cells[0], g = SF.GATES.filter(function (q) { return abs(q.cell[0] - c0[0]) + abs(q.cell[2] - c0[2]) < 2; })[0], hov = 0.09;
    if (g) { pts.push([g.bush[0], 0.7, g.bush[1]]); pts.push([(g.bush[0] + g.cell[0] + 0.5) / 2, 0.45, (g.bush[1] + g.cell[2] + 0.5) / 2]); }
    r.walls.length = 0;
    for (i = 0; i < cells.length; i++) { var c = cells[i], p = SF.inside(c[0], c[1], c[2]) && fort && SF.PIECES[fort.id[SF.I(c[0], c[1], c[2])]]; hov = p && p.toy && p.flat ? (p.id === 'bath' || p.id === 'bed' || p.id === 'tramp' ? 0.78 : 0.5) : 0.09; pts.push([c[0] + 0.5, c[1] + hov, c[2] + 0.5]); if (p && p.solid && p.id !== 'stand' && p.id !== 'ramp') r.walls.push(SF.I(c[0], c[1], c[2])); }
    if (fort && fort.stand >= 0) { /* a curl round the cupcakes */
      var s = SF.XYZ(fort.stand), l = pts[pts.length - 1], a = Math.atan2(l[2] - s[2] - 0.5, l[0] - s[0] - 0.5);
      for (i = 1; i < 12; i++) { k = i / 11; pts.push([s[0] + 0.5 + cos(a + k * 5.4) * (0.92 - k * 0.6), s[1] + 0.45 + k * 1.15, s[2] + 0.5 + sin(a + k * 5.4) * (0.92 - k * 0.6)]); }
    }
    for (k = 0; k < 2; k++) { var q = [pts[0]]; for (i = 0; i < pts.length - 1; i++) { var A = pts[i], B = pts[i + 1]; q.push([A[0] * 0.75 + B[0] * 0.25, A[1] * 0.75 + B[1] * 0.25, A[2] * 0.75 + B[2] * 0.25], [A[0] * 0.25 + B[0] * 0.75, A[1] * 0.25 + B[1] * 0.75, A[2] * 0.25 + B[2] * 0.75]); } q.push(pts[pts.length - 1]); pts = q; }
    var L = [0]; for (i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
    r.tlen = L[L.length - 1]; for (i = 0, k = 0; i < RN; i++) { var d = i / (RN - 1) * r.tlen; while (k < L.length - 2 && L[k + 1] < d) k++; var u = (d - L[k]) / ((L[k + 1] - L[k]) || 1); for (var e = 0; e < 3; e++) r.T[i * 3 + e] = pts[k][e] + (pts[k + 1][e] - pts[k][e]) * u; }
  }
  function sigOf(cells) { var s = cells.length * 7919 + (fort ? fort.stand : 0); for (var i = 0; i < cells.length; i++) s = (Math.imul(s, 31) + SF.I(cells[i][0], cells[i][1], cells[i][2])) | 0; return s || 1; }
  function stepRibbons(list) {
    var D = rib.data, n = 0, ex = camera.pos[0], ey = camera.pos[1], ez = camera.pos[2], g, i, k;
    for (g = 0; g < RMAX; g++) {
      var r = rib.list[g], cells = !clean && list && list[g], on = !!(cells && cells.length);
      if (on) { var sig = sigOf(cells); if (sig !== r.sig || !r.on) { r.sig = sig; ribbonPath(r, cells); if (r.w < 0.03) { r.P.set(r.T); r.len = r.tlen; r.grow = 0; } else r.kick = 1; } }
      r.on = on; r.w += ((on ? 1 : 0) - r.w) * damp(on ? 6 : 5, dt); if (!on && r.w < 0.02) { r.w = 0; continue; }
      r.grow = min(1.15, r.grow + dt * 1.15); r.kick *= Math.exp(-3.2 * dt);
      var P = r.P, T = r.T, kk = damp(6.5, dt); for (i = 0; i < RN * 3; i++) P[i] += (T[i] - P[i]) * kk; r.len += (r.tlen - r.len) * kk;
      var hue = HUES[g], lit = 1 + r.kick * 0.25, plx, ply, plz, prx, pry, prz, pu, sx = 1, sy = 0, sz = 0, amp = (0.055 + r.kick * 0.10) * r.w;
      for (i = 0; i < RN; i++) {
        var i0 = max(0, i - 1) * 3, i1 = min(RN - 1, i + 1) * 3, j = i * 3, tx = P[i1] - P[i0], ty = P[i1 + 1] - P[i0 + 1], tz = P[i1 + 2] - P[i0 + 2], s = i / (RN - 1) * r.len;
        var x = P[j], y = max(P[j + 1], 0.06) + (0.5 + 0.5 * sin(s * 1.7 - time * 2.6)) * amp * 0.6, z = P[j + 2], vx = ex - x, vy = ey - y, vz = ez - z;
        var tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1, st = clamp(abs(ty) / tl * 2 - 0.9, 0, 1); vx *= st; vz *= st; vy = vy * st + (1 - st) * 12;        /* flat on the ground, turned to the eye only where it climbs */
        var cx = ty * vz - tz * vy, cy = tz * vx - tx * vz, cz = tx * vy - ty * vx, l = Math.sqrt(cx * cx + cy * cy + cz * cz);
        if (l > 1e-5) { sx = cx / l; sy = cy / l; sz = cz / l; }
        var q = i / (RN - 1), ends = min(1, q * 14 + 0.25) * min(1, (1 - q) * 11), show = clamp((r.grow - q) * 9, 0, 1), wave = sin(s * 1.7 - time * 2.6 + 0.8) * amp * 1.3;
        var hw = 0.21 * r.w * ends * show * clamp((r.len - s) / 4.2, 0.30, 1) * (1 + 0.24 * sin(s * 1.15 - time * 3.4)) * (1 + r.kick * 0.35); x += sx * wave; z += sz * wave;
        var lx = x - sx * hw, ly = y - sy * hw, lz = z - sz * hw, rx = x + sx * hw, ry = y + sy * hw, rz = z + sz * hw, u = s / 2.3;
        if (i) for (k = 0; k < 6; k++) { var lft = k === 0 || k === 1 || k === 3, prv = k === 0 || k === 2 || k === 4;   /* two triangles: Lp Ln Rp, Ln Rp Rn */
          D[n] = lft ? (prv ? plx : lx) : (prv ? prx : rx); D[n + 1] = lft ? (prv ? ply : ly) : (prv ? pry : ry); D[n + 2] = lft ? (prv ? plz : lz) : (prv ? prz : rz);
          D[n + 3] = 0; D[n + 4] = 1; D[n + 5] = 0; D[n + 6] = hue[0] * lit; D[n + 7] = hue[1] * lit; D[n + 8] = hue[2] * lit; D[n + 12] = prv ? pu : u; D[n + 13] = lft ? 0 : 1; n += 14; }
        plx = lx; ply = ly; plz = lz; prx = rx; pry = ry; prz = rz; pu = u;
      }
      /* little hearts and stars ride along, always towards the stand */
      var cnt = max(2, floor(r.len / 3.2)); for (i = 0; i < cnt; i++) { var f = ((i / cnt) + time * 1.5 / max(4, r.len)) % 1; if (f > r.grow) continue; var a = f * (RN - 1), m = floor(a), b = min(RN - 1, m + 1), t = a - m, up = 0.26 + 0.08 * sin(time * 4 + i * 2), sz2 = 0.19 * clamp(camera.eyeDist / 17, 0.8, 1.5) * r.w * min(1, f * 12) * min(1, (1 - f) * 9);
        sp(i % 3 === 2 ? 'star' : 'heart', P[m * 3] + (P[b * 3] - P[m * 3]) * t, P[m * 3 + 1] + (P[b * 3 + 1] - P[m * 3 + 1]) * t + up, P[m * 3 + 2] + (P[b * 3 + 2] - P[m * 3 + 2]) * t, sz2 * 1.7, i % 3 === 2 ? C.gold : C.pink, 1, false, false, 0.25 * sin(time * 3 + i)); }
    }
    var ms = mesh.ribbon; ms.count = n / 14; ms.tris = ms.count / 3; if (!n) return;
    var gl = G.gl; gl.bindBuffer(gl.ARRAY_BUFFER, ms.buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, D.subarray(0, n));
    ropt.uvOffset[0] = -time * 0.62 % 1; ribFade += ((time < ribDim ? 0.35 : 1) - ribFade) * damp(6, dt); ropt.offset = 0; ropt.alpha = 0.95 * ribFade; ropt.order = 0; G.draw(ms, null, ropt);
    xopt.uvOffset[0] = ropt.uvOffset[0]; xopt.alpha = 0.8 * ribFade * ribFade; G.draw(ms, null, xopt);       /* only its dots show through the walls */
    /* it goes through a piece here: that is the one they will push out */
    var beat = 0.5 + 0.5 * sin(time * 4); for (g = 0; g < RMAX; g++) { r = rib.list[g]; if (r.on) for (i = 0; i < r.walls.length && i < 3; i++) { var c = SF.XYZ(r.walls[i]); P3[0] = c[0] + 0.5; P3[1] = c[1] - 0.02; P3[2] = c[2] + 0.5; copt.tint = C.pink; copt.alpha = (0.60 + 0.35 * beat) * r.w; m4.fromTRS(mat, P3, null, 1.03 + 0.03 * beat); G.draw(mesh.cage, mat, copt); copt.alpha = (0.14 + 0.16 * beat) * r.w; G.draw(mesh.soft, mat, copt); } }
  }
  var ropt = { tex: null, uvOffset: [0, 0], unlit: true, alpha: 0.95, transparent: true, cull: false, offset: 0, order: 0, fog: 0 }, xopt = { tex: null, uvOffset: [0, 0], unlit: true, alpha: 0.42, transparent: true, cull: false, offset: 4e6, order: -1, fog: 0 };
  var copt = { unlit: true, alpha: 1, tint: null, transparent: true, offset: 4e6, fog: 0 };

  /* ---------------- the ghost of the piece in hand ---------------- */
  var NO = [1, 0.20, 0.30], gh = { key: '', pop: 1, no: 0, a: 0, n: 0, cx: 0, cz: 0, x: 0, y: 0, z: 0 }, gopt = { alpha: 0.7, tint: null, outline: false, depthWrite: true, flash: 0 };
  function drawGhost(B) {
    var g = !clean && B && B.ghost, i, c; if (!g || !g.cells || !g.cells.length || !SF.P[g.id]) { gh.key = ''; gh.a = 0; return; }
    var def = SF.P[g.id], f = g.cells[0], key = g.id + g.rot + (g.ok ? '+' : '-') + g.col + '|' + g.cells.length + '|' + f + '|' + g.cells[g.cells.length - 1];
    if (key !== gh.key) {
      gh.key = key; gh.pop = 0; gh.n = g.cells.length; var b = G.builder(), n = min(150, gh.n);
      if (g.id === 'roof' && gh.n > 1) hipGhost(b, g.cells, f, g.ok ? colorOf(def, g.col, f[0], f[1], f[2]) : NO); else for (i = 0; i < n; i++) { c = g.cells[i]; addPiece(b, g.id, axisRot(g.id, c[0], c[1], c[2], g.rot), g.ok ? colorOf(def, g.col, c[0], c[1], c[2]) : NO, [c[0] - f[0], c[1] - f[1], c[2] - f[2]]); } G.updateMesh(mesh.ghost, b);
    }
    if (g.ok) gh.no = 0; else if (gh.no === 0) gh.no = 0.001; if (gh.no > 0) gh.no += dt;
    gh.pop = min(1, gh.pop + dt * 6); var s = gh.n === 1 ? 0.72 + 0.28 * backOut(gh.pop) : 1, bob = 0.03 + 0.03 * sin(time * 4.2), shakeX = gh.no > 0 && gh.no < 0.7 ? sin(gh.no * 34) * 0.13 * (1 - gh.no / 0.7) : 0;
    var rx = camera.view[0], rz = camera.view[8]; P3[0] = f[0] + 0.5 + rx * shakeX; P3[1] = f[1] + (gh.n === 1 ? bob : 0.02) + (1 - s) * 0.5; P3[2] = f[2] + 0.5 + rz * shakeX;
    gopt.tint = g.ok ? WHITE : def.colorable ? WHITE : NO; gopt.alpha = g.ok ? (gh.n > 1 ? 0.74 : 0.64) + 0.10 * sin(time * 4.2) : 0.8; gopt.flash = g.ok ? 0.22 : 0.08;
    G.draw(mesh.ghost, m4.fromTRS(mat, P3, null, s), gopt);
    for (i = 0; i < min(g.id === 'roof' && gh.n > 1 ? 0 : 150, gh.n); i++) {           /* glow on the faces it will rest on */
      c = g.cells[i]; var col = g.ok ? C.glow : [1, 0.4, 0.4], yy = c[1] + 0.035;
      if (gh.n > 1) { sp('square', c[0] + 0.5, yy, c[2] + 0.5, 0.98, col, 0.35, g.ok, true); continue; }
      sp('square', c[0] + 0.5, yy, c[2] + 0.5, 1.1, col, 0.55, g.ok, true); sp('ring', c[0] + 0.5, yy, c[2] + 0.5, 1.35 + 0.12 * sin(time * 5), col, 0.7, g.ok, true);
      if (c[1] > 0 && fort) { var y = c[1] - 1; while (y >= 0 && !solidAt(c[0], y, c[2])) y--; if (y < c[1] - 1) { G.shadow(c[0] + 0.5, y + 1, c[2] + 0.5, 0.5, 0.42); for (var q = y + 1.15; q < c[1]; q += 0.27) sp('circle', c[0] + 0.5, q, c[2] + 0.5, 0.10, WHITE, 0.9); } }
    }
    if (g.path && g.path.length > 1) dots(g.path, g.ok);
  }
  /* a filled roof is one soft hip shape, like the real thing: every corner rises with its distance from the edge */
  function hipGhost(b, cells, f, col) {
    var S = new Set(), i, k, c, HC = {}; function key(x, z) { return x * 64 + z; } for (i = 0; i < cells.length; i++) S.add(key(cells[i][0], cells[i][2]));
    function rise(x, z) { var q = key(x, z), r, a, e; if (HC[q] !== undefined) return HC[q]; for (r = 0; r < 4; r++) for (a = x - r - 1; a <= x + r; a++) for (e = z - r - 1; e <= z + r; e++) if (!S.has(key(a, e))) return (HC[q] = 0.2 + r * 0.6); return (HC[q] = 0.2 + 4 * 0.6); }
    var d = []; function tri(A, B, D) { var u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [D[0] - A[0], D[1] - A[1], D[2] - A[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]) || 1; [A, B, D].forEach(function (p) { d.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, col[0], col[1], col[2], 0, 0, 0, 0, 0); }); }
    for (i = 0; i < cells.length; i++) { c = cells[i]; var x = c[0], z = c[2], ox = x - f[0] - 0.5, oy = c[1] - f[1], oz = z - f[2] - 0.5, P = [[ox, oy + rise(x, z), oz], [ox, oy + rise(x, z + 1), oz + 1], [ox + 1, oy + rise(x + 1, z + 1), oz + 1], [ox + 1, oy + rise(x + 1, z), oz]];
      if (abs(P[0][1] - P[2][1]) >= abs(P[1][1] - P[3][1])) { tri(P[0], P[1], P[2]); tri(P[0], P[2], P[3]); } else { tri(P[0], P[1], P[3]); tri(P[1], P[2], P[3]); }
      for (k = 0; k < 4; k++) { var D = SF.DIRS[k]; if (S.has(key(x + D[0], z + D[1]))) continue; var A = P[D[0] < 0 ? 0 : D[0] > 0 ? 2 : D[1] < 0 ? 3 : 1], B = P[D[0] < 0 ? 1 : D[0] > 0 ? 3 : D[1] < 0 ? 0 : 2], a0 = [A[0], oy, A[2]], b0 = [B[0], oy, B[2]]; tri(a0, b0, B); tri(a0, B, A); }
    }
    b.add({ data: new Float32Array(d) }, {});
  }
  function dots(path, ok) {
    var L = 0, i, seg = [], step = 0.36; for (i = 1; i < path.length; i++) { var a = path[i - 1], b = path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); seg.push(l); L += l; }
    if (L < 0.2) return; var off = (time * 1.5) % step, n = 0;
    for (var d = off; d < L && n < 90; d += step, n++) { var k = 0, e = d; while (k < seg.length - 1 && e > seg[k]) { e -= seg[k]; k++; } var u = e / (seg[k] || 1), A = path[k], B = path[k + 1]; sp('circle', lerp(A[0], B[0], u), lerp(A[1], B[1], u), lerp(A[2], B[2], u), 0.17 + 0.05 * sin(d * 3 - time * 6), ok ? C.gold : [1, 0.6, 0.6], 1); }
    var z = path[path.length - 1], zy = floorUnder(z[0], z[1], z[2]); sp('ring', z[0], zy + 0.05, z[2], 0.95 + 0.15 * sin(time * 6), C.gold, 1, false, true); sp('star', z[0], zy + 0.55 + 0.08 * sin(time * 6), z[2], 0.42, C.gold, 1, false, false, 0.2 * sin(time * 3));
  }

  /* ---------------- bodies ---------------- */
  var vis = {}, bodies = [], tooSoon = 0;
  function visOf(id, r) { var v = vis[id]; if (!v) { v = vis[id] = { id: id, h: r.heading || 0, pop: [], dizzy: 0, em: 0, seen: 0, hidT: 0, badge: 0, x: r.x, y: r.y, z: r.z, top: r.y + 1.3, ph: rnd() * 6, want: 0, size: 1, act: null, gag: null, gagT: 0, tint: [1, 1, 1], bang: 0, pop3: 0, pose: { x: 0, y: 0, z: 0, heading: 0, time: 0, dt: 0, scale: 1, tint: WHITE, alpha: 1, hat: null }, r: r, hero: false, hidden: false, slots: 0 }; } v.r = r; v.seen = time; return v; }
  function glow(t) { t[0] *= 1 + 0.42 * NK; t[1] *= 1 + 0.30 * NK; t[2] *= 1 + 0.02 * NK; return t; }   /* whoever is awake at night stands out from the lawn */
  function floorUnder(x, y, z) {                    /* top of what is below him; ramps and fences are lower than a whole cell */
    var cx = floor(x), cz = floor(z), cy = floor(y + 0.15); if (isSolid(cx, cy, cz)) cy++; while (cy > 0 && !isSolid(cx, cy - 1, cz)) cy--;
    return max(0, SF.sim && SF.sim.surf && fort && SF.inside(cx, 0, cz) ? SF.sim.surf(fort, cx, cy, cz, x, z) : cy);
  }
  function every(v, per) { v.em -= dt; if (v.em > 0) return false; v.em = per; return true; }
  /* people are drawn a good fifth larger than the grid says, and shrink back where that would show: doorways, beds, baths, pipes */
  var SNUG = { sleep: 1, bathe: 1, pipe: 1, squeeze: 1, nap: 1, door: 1, dig: 1 };
  function sizeOf(v, r) {
    var x = floor(v.x), y = floor(v.y + 0.2), z = floor(v.z), big = r.kind === 'boss' ? 1.12 : 1.22, snug = SNUG[r.act] === 1 && !(r.act === 'nap' && r.toy == null), a;
    if (!snug && fort) for (a = 0; a < 5 && !snug; a++) { var nx = x + [0, 1, -1, 0, 0][a], nz = z + [0, 0, 0, 1, -1][a]; if (SF.inside(nx, y, nz) && fort.id[SF.I(nx, y, nz)] === SF.P.door.n && Math.hypot(nx + 0.5 - v.x, nz + 0.5 - v.z) < 0.85) snug = true; }
    v.size += ((snug ? 1 : big) - v.size) * damp(11, dt); return v.size;
  }
  function placeBody(v, r, alpha) {
    var jump = abs(r.x - r.ox) + abs(r.z - r.oz) > 1.2 || r.ox == null, a = jump ? 1 : alpha;
    v.x = a === 1 ? r.x : lerp(r.ox, r.x, a); v.y = a === 1 ? r.y : lerp(r.oy, r.y, a); v.z = a === 1 ? r.z : lerp(r.oz, r.z, a); if (v.y < 0) v.y = 0;       /* a digger is moved under the lawn; his pose already lowers him */
    if (v.act !== r.act) { if (v.act === 'dig' && !clean) { KINDS.dirt(v.x, 0, v.z, {}, 16); KINDS.dust(v.x, 0, v.z, { color: [0.80, 0.66, 0.50] }, 9); ring(v.x, 0.05, v.z, 0.5, 2, 0.4, [0.80, 0.62, 0.40]); v.pop3 = 0.45; } v.act = r.act; }
    v.h += wrap((r.heading || 0) - v.h) * damp(16, dt); var p = v.pose; p.x = v.x; p.y = v.y; p.z = v.z; p.heading = v.h; p.time = time; p.dt = dt;
    p.tint = M.tint ? glow(M.tint(v.x, v.y + 0.45, v.z, v.tint)) : WHITE; p.scale = sizeOf(v, r); if (v.pop3 > 0) { v.pop3 -= dt; p.scale *= 1 + 0.3 * sin(max(0, v.pop3) / 0.45 * PI); } p.alpha = cutShown != null && v.y > cutShown + 0.9 ? 0.4 : 1;
    var fy = floorUnder(v.x, v.y, v.z), air = v.y - fy, big = r.kind === 'boss' ? 1.25 : 1;
    if (r.act !== 'dig' && r.act !== 'sink' && r.act !== 'pipe') G.shadow(v.x, fy + 0.01, v.z, (0.42 - min(0.16, air * 0.05)) * big * v.size, 0.42 - min(0.2, air * 0.05));
    if (r.act === 'fly' || r.act === 'float') { if (r.act === 'fly' && every(v, 0.045)) { var q = part('puff', v.x, v.y + 0.35, v.z, 0, 0, 0, 0.4, 0.3, 0.08, WHITE, 0.6, 0); q.rot = rnd() * 6; } }
    v.dizzy = max(0, v.dizzy - dt); return p;
  }
  function drawRaiders(S, info) {
    var i, k, list = S.raiders, party = S.night === 15;
    for (i = 0; i < list.length; i++) {
      var r = list[i]; if (r.going === 'gone') continue; var v = visOf(r.uid, r), p = placeBody(v, r, info.alpha), H = SF.RAIDERS[r.kind].h; p.hat = r.windup ? null : party ? 'party' : null;
      v.top = v.y + (X.top ? X.top(r.kind, r.act) : H + 0.2) * v.size + 0.28 + (r.cake ? 0.3 : 0); X.raider(G, r, p); if (clean) continue;
      var act = r.act;
      if (act === 'stuck') { honeyStrings(v); }
      else if (act === 'bathe') { if (every(v, 0.16)) { KINDS.bubbles(v.x, v.y + 0.5, v.z, {}, 1); if (rnd() < 0.4) KINDS.splash(v.x, v.y + 0.2, v.z, {}, 2); } }
      else if (act === 'sleep') { if (every(v, 1.0)) KINDS.zzz(v.x, v.y + 0.6, v.z); }
      else if (act === 'slide') { if (every(v, 0.05)) KINDS.bubbles(v.x, v.y, v.z, {}, 1); }
      else if (act === 'giggle' || r.going === 'home') { if (every(v, 0.28)) KINDS.hearts(v.x, v.y + H, v.z, { color: rnd() < 0.5 ? C.gold : C.pink }, 1); }
      else if (act === 'dig') { if (every(v, 0.09)) KINDS.dirt(v.x, 0, v.z, {}, 2); }
      else if (act === 'push') { if (every(v, 0.14)) KINDS.dust(v.x + sin(v.h) * 0.6, v.y + 0.3, v.z + cos(v.h) * 0.6, {}, 2); }
      else if (r.cake) { if (every(v, 0.2)) { KINDS.crumbs(v.x, v.y, v.z, {}, 1); KINDS.sparkle(v.x, v.y + 0.9, v.z, { color: C.pink, solid: 1 }, 1); } }
      if (r.cake) { var kb = (time * 1.5) % 1; sp('ring', v.x, floorUnder(v.x, v.y, v.z) + 0.05, v.z, 1.0 + 1.1 * kb, C.pink, 0.95 * (1 - kb), false, true); sp('dot', v.x, v.top - 0.35, v.z, 1.5 + 0.15 * sin(time * 8), C.pink, 0.45, true); }
      if (v.bang > 0) { v.bang -= dt; G.text('!', v.x, v.top + 0.75, v.z, 1.05 * backOut((1 - v.bang) * 6), { color: '#ffffff', stroke: '#e0317c', px: 72, strokeWidth: 14, alpha: min(1, v.bang * 4), rot: 0.12 * sin(time * 30) }); }
      if (v.dizzy > 0) for (k = 0; k < 3; k++) { var a = time * 7 + k * TAU / 3; sp('star', v.x + cos(a) * 0.4, v.y + H + 0.12 + 0.05 * sin(a * 2), v.z + sin(a) * 0.4, 0.2, C.gold, min(1, v.dizzy * 3)); }
      if (r.windup) continue; starRow(v, r);
      v.want += ((r.wants != null && act !== 'bathe' && act !== 'sleep' ? 1 : 0) - v.want) * damp(9, dt); if (v.want > 0.05) bubble(v, r);
    }
  }
  var REDSTAR = [1, 0.86, 0.22], EMPTY = [0.86, 0.86, 1.0];
  function slotOff(i, n) { return (i - (n - 1) / 2) * 0.34 * clamp(camera.eyeDist / 15, 0.8, 1.5); }
  function starRow(v, r) {                          /* how many surprises he still needs: always over his head */
    var n = max(r.need, r.stars.length), have = r.stars.length, k = clamp(camera.eyeDist / 15, 0.8, 1.5), w = 0.34 * k, rx = camera.view[0], rz = camera.view[8], flying = 0;
    for (var j = 0; j < arcs.length; j++) if (arcs[j].uid === r.uid && !arcs[j].cake) flying++;
    for (var i = 0; i < n; i++) {
      var full = i < have - flying, off = (i - (n - 1) / 2) * w, pop = v.pop[i] || 0; if (full && v.pop[i] === undefined) pop = v.pop[i] = v.slots ? 0.5 : 0; if (pop > 0) v.pop[i] = max(0, pop - dt);
      var s = (0.36 + (pop > 0 ? 0.34 * sin(pop / 0.5 * PI) : 0)) * k, y = v.top + 0.03 * sin(time * 3 + v.ph + i * 0.7) + (r.going === 'home' ? 0.05 * abs(sin(time * 9 + i)) : 0);
      sp('star', v.x + rx * off, y, v.z + rz * off, s, full ? REDSTAR : EMPTY, full ? 1 : 0.8, false, false, full && r.going === 'home' ? 0.2 * sin(time * 9 + i) : 0);
    } v.slots = n;
  }
  function bubble(v, r) {                           /* thought bubble: heart eyes for that bath or bed */
    var id = fort && r.wants != null ? (SF.PIECES[fort.id[r.wants]] || {}).id : v.wid; if (id) v.wid = id; if (!v.wid) return;
    var rx = camera.view[0], rz = camera.view[8], k = v.want, y = v.top + 0.05;
    sp('circle', v.x + rx * 0.42, y - 0.18, v.z + rz * 0.42, 0.13 * k, WHITE, 1); sp('circle', v.x + rx * 0.58, y + 0.02, v.z + rz * 0.58, 0.2 * k, WHITE, 1);
    spr.w = null; sp(wantTex(v.wid), v.x + rx * 1.12, y + 0.55 + 0.04 * sin(time * 3), v.z + rz * 1.12, 1.05 * k * (1 + 0.04 * sin(time * 7)), WHITE, 1);
  }
  function wantTex(id) {
    if (tex['w' + id]) return tex['w' + id];
    return (tex['w' + id] = G.makeTexture(128, 128, function (c) {
      c.fillStyle = '#fff'; c.strokeStyle = '#2b1d14'; c.lineWidth = 7; c.lineJoin = 'round';
      function blob() { c.beginPath(); [[64, 60, 44], [32, 66, 26], [96, 66, 26], [46, 38, 26], [84, 38, 26], [64, 86, 30]].forEach(function (q) { c.moveTo(q[0] + q[2], q[1]); c.arc(q[0], q[1], q[2], 0, TAU); }); } blob(); c.stroke(); blob(); c.fill();
      var ic = X.icon && X.icon(id, 96); if (ic) c.drawImage(ic, 26, 26, 76, 76);
      c.fillStyle = '#ff5c93'; [[28, 40, 0.8], [100, 36, 1]].forEach(function (h) { c.save(); c.translate(h[0], h[1]); c.scale(h[2] * 0.36, h[2] * 0.36); c.beginPath(); c.moveTo(0, 30); c.bezierCurveTo(-50, -5, -30, -45, 0, -18); c.bezierCurveTo(30, -45, 50, -5, 0, 30); c.fill(); c.restore(); });
    }, { premultiply: true, mipmap: true }));
  }
  function honeyStrings(v) {
    for (var k = 0; k < 5; k++) { var a = k / 5 * TAU + v.ph, d = 0.3, up = 0.24 + 0.10 * sin(time * 6 + k * 1.7); sp('streak', v.x + cos(a) * d, v.y + 0.05 + up / 2, v.z + sin(a) * d, 0.55, C.honey, 0.95, false, false, PI / 2 + cos(a) * 0.25, up * 1.9); }
    sp('splat', v.x, v.y + 0.12, v.z, 0.95 + 0.05 * sin(time * 6), C.honey, 0.75, false, true); if (every(v, 0.3)) KINDS.honey(v.x, v.y, v.z, {}, 1);
  }
  function drawHeroes(S, info) {
    for (var i = 0; i < S.heroes.length; i++) {
      var h = S.heroes[i], v = visOf(h.who, h), p = placeBody(v, h, info.alpha); v.hero = true; v.top = v.y + (X.top ? X.top(h.who, h.act) : 1.1) * v.size + 0.25; p.hat = i ? null : info.hat || (SF.game && SF.game.hatOn) || null; X.hero(G, h, p); if (clean) continue;
      if (h.act === 'nap') { if (every(v, 0.9)) KINDS.zzz(v.x, v.y + 0.6, v.z); }
      else if (h.act === 'stuck') honeyStrings(v);
      else if (h.act === 'bathe') { if (every(v, 0.14)) KINDS.bubbles(v.x, v.y + 0.4, v.z, {}, 1); }
      else if (h.act === 'slide') { if (every(v, 0.05)) KINDS.bubbles(v.x, v.y, v.z, {}, 1); }
      if (h.act !== 'bubble' && info.state === 'night') sp('ring', v.x, floorUnder(v.x, v.y, v.z) + 0.03, v.z, 1.0 + 0.05 * sin(time * 4), i ? C.lilac : C.glow, 0.55, true, true);
      if (h.path && h.path.length) { var c = h.path[h.path.length - 1]; if (c) sp('ring', c[0] + 0.5, c[1] + 0.05, c[2] + 0.5, 0.55 + 0.25 * ((time * 1.6) % 1), WHITE, 0.9 * (1 - (time * 1.6) % 1) + 0.1, false, true); }
    }
  }

  /* ---------------- things of the fort that move ---------------- */
  var hidden = new Set(), hideSig = '', awaySig = '', ropeTop = [0, 0, 0], doorK = {}, toyO = { col: null };
  /* where a toy is in its little film, 0..1. Bath and bed last as long as somebody is in them */
  function toyK(id, t, now) { if (id === 'bath' || id === 'bed') return clamp(min((now - t.usedAt) * 0.25, (t.readyAt - now) * 0.25, 0.5), 0.004, 0.5); return clamp((now - t.usedAt) / max(0.05, t.readyAt - t.usedAt), 0, 1); }
  var heldK = 0, heldEm = { em: 0 };
  function drawThings(info) {
    var S = info.S, f = fort, i, k, c, tint; if (!f) return;
    /* toys that just fired are drawn here, moving; the mesh hides its resting copy */
    var sig = '', n = 0, T = S && S.toys, O = S && S.doors, DN = SF.P.door.n, now = S ? S.t + info.alpha * SF.DT : 0;
    if (T) for (k in T) { var t = T[k]; if (t.readyAt > S.t && S.t >= t.usedAt && f.id[k] && n < 8) { sig += k + ','; n++; } }
    if (O) for (k in O) if (doorK[k] === undefined && f.id[k] === DN) doorK[k] = 0.01;
    for (k in doorK) {                              /* swing open, stay, clack shut */
      if (f.id[k] !== DN) { delete doorK[k]; continue; }
      if (O && O[k] !== undefined) doorK[k] = doorK[k] > 0.55 ? 0.12 : min(0.5, doorK[k] + dt * 0.8); else if ((doorK[k] = max(0.5, doorK[k] + dt * 0.7)) >= 1) { delete doorK[k]; continue; }
      if (n < 12) { sig += k + ','; n++; }
    }
    if (sig !== hideSig) { hideSig = sig; hidden.clear(); sig.split(',').forEach(function (s) { if (s) hidden.add(+s); }); if (M.setHidden) M.setHidden(hidden); }
    hidden.forEach(function (i) {
      var t = T && T[i], c = SF.XYZ(i), d = SF.PIECES[f.id[i]], K = doorK[i]; if ((!t && K === undefined) || !d || (cutShown != null && c[1] > cutShown)) return;
      toyO.col = d.colorable ? colorOf(d, f.col[i], c[0], c[1], c[2]) : null;
      X.toy(G, d.id, c[0] + 0.5, c[1], c[2] + 0.5, axisRot(d.id, c[0], c[1], c[2], f.rot[i]), K !== undefined ? K : toyK(d.id, t, now), time, M.tint ? M.tint(c[0] + 0.5, c[1] + 0.4, c[2] + 0.5) : WHITE, d.colorable ? toyO : null);
    });
    /* the stand */
    if (f.stand >= 0 && X.stand && f.id[f.stand] === 1) { c = SF.XYZ(f.stand); if (cutShown == null || c[1] <= cutShown) {
      tint = M.tint ? M.tint(c[0] + 0.5, c[1] + 0.6, c[2] + 0.5, tc) : WHITE; for (k = 0; k < 3; k++) tint[k] = lerp(tint[k], [1.95, 1.5, 1.12][k], NK);
      var held = info.B && info.B.held && info.state === 'day'; heldK += ((held ? 1 : 0) - heldK) * damp(held ? 9 : 12, dt); if (heldK < 0.01) heldK = 0;
      if (heldK > 0) { sp('ring', c[0] + 0.5, c[1] + 0.05, c[2] + 0.5, 1.5 + 0.2 * sin(time * 6), C.gold, heldK, false, true); G.shadow(c[0] + 0.5, c[1] + 0.02, c[2] + 0.5, 0.42, 0.4 * heldK); if (every(heldEm, 0.12)) KINDS.sparkle(c[0] + 0.5, c[1] + 0.5, c[2] + 0.5, {}, 1); }      /* in your hand: up, bobbing, a ring where it stood */
      X.stand(G, c[0] + 0.5, c[1] + (info.intro ? info.intro.y : 0) + heldK * (0.58 + 0.07 * sin(time * 5)), c[2] + 0.5, S && S.cakes ? S.cakes.stand : SF.CAKES, time, tint);
      if (NK > 0.05 && !clean) { sp('dot', c[0] + 0.5, c[1] + 0.06, c[2] + 0.5, 4.2, [1, 0.62, 0.42], 0.55 * NK, true, true); sp('dot', c[0] + 0.5, c[1] + 0.55, c[2] + 0.5, 2.1, [1, 0.55, 0.62], 0.26 * NK, true); } } }
    if (S && S.cakes && S.cakes.loose) S.cakes.loose.forEach(function (q, j) { X.cake(G, q.x, q.y, q.z, time, cakeTint(), 1.15); G.shadow(q.x, q.y + 0.01, q.z, 0.22, 0.35); sp('ring', q.x, q.y + 0.05, q.z, 0.9 + 0.25 * sin(time * 5), C.pink, 0.8, false, true); if (floor(time * 1.4 + j * 0.3) !== floor((time - dt) * 1.4 + j * 0.3)) KINDS.hearts(q.x, q.y + 0.4, q.z, { color: C.pink }, 1); });
    if (f.balloons && X.balloon) f.balloons.forEach(function (b) { var a = b.at; if (cutShown == null || a[1] <= cutShown + 1) { if (b.rope && b.rope.length) { var q = SF.XYZ(b.rope[0]); ropeTop[0] = q[0] + 0.5; ropeTop[1] = q[1] + 1; ropeTop[2] = q[2] + 0.5; } X.balloon(G, a[0], a[1], a[2], ropeTop, b.rope ? b.rope.length : 0, time, M.tint ? M.tint(a[0], a[1] + 1, a[2]) : WHITE); } });
    if (X.bush) { tint = outTint(); for (i = 0; i < 4; i++) { bushShake[i] = max(0, bushShake[i] - dt * 1.4); X.bush(G, i, bushShake[i], tint, time); } }
    /* lantern halos */
    if (NK > 0.1 && f.lamps) for (i = 0; i < f.lamps.length && i < 60; i++) { c = SF.XYZ(f.lamps[i]); if (!M.ghostly(f.lamps[i])) sp('dot', c[0] + 0.5, c[1] + 0.62, c[2] + 0.5, 1.2 + 0.05 * sin(time * 7 + i * 2), [1, 0.72, 0.3], 0.42 * NK, true); }
    /* glowing outline where a piece was pushed out */
    var P = S && S.pushed, as = ''; if (P && P.length) { for (i = 0; i < P.length; i++) as += P[i].i + ','; if (as !== awaySig) { var b = G.builder(); for (i = 0; i < P.length; i++) { c = SF.XYZ(P[i].i); cage(b, c[0] + 0.5, c[1], c[2] + 0.5); } G.updateMesh(mesh.away, b); } copt.tint = C.glow; copt.alpha = 0.72 + 0.22 * sin(time * 4); if (!clean) { G.draw(mesh.away, null, copt); for (i = 0; i < P.length; i++) { c = SF.XYZ(P[i].i); sp('dot', c[0] + 0.5, c[1] + 0.5, c[2] + 0.5, 1.5, C.glow, 0.22 + 0.08 * sin(time * 4 + i), true); } } } awaySig = as;
  }
  var bushShake = [0, 0, 0, 0], OT = [1, 1, 1];
  function outTint() { return M.tint ? M.tint(-1, 0.5, -1, OT) : OT; }

  /* ---------------- sea, sky life ---------------- */
  var sopt = { tex: null, uvOffset: [0, 0], tint: null }, fopt = { tex: null, uvOffset: [0, 0], alpha: 0.9, unlit: true, transparent: true, cull: false, tint: null }, wopt = { tint: null }, nopt = { tint: null, unlit: true, outlineColor: [0.62, 0.72, 0.88], fog: 0.55 }, YAW = [0, 0, 0];
  function drawWorld(info) {
    var i, a, k; sopt.tex = tex.sea; sopt.tint = waterTint; sopt.uvOffset[0] = time * 0.012; sopt.uvOffset[1] = sin(time * 0.35) * 0.03 + time * 0.006; G.draw(mesh.sea, null, sopt);
    fopt.tex = tex.foam; fopt.tint = mix3(WHITE, [1, 0.86, 0.84], [0.62, 0.70, 0.95], NK);
    for (i = 0; i < 2; i++) { k = (time * 0.16 + i * 0.5) % 1; fopt.alpha = 0.85 * sin(k * PI); fopt.uvOffset[0] = i * 0.31 + time * 0.01; var s = 0.985 + k * 0.05; P3[0] = 12 - 12 * s; P3[1] = 0; P3[2] = 12 - 12 * s; S3[0] = S3[2] = s; S3[1] = 1; G.draw(mesh.foam, m4.fromTRS(mat, P3, null, S3), fopt); }
    wopt.tint = outTint(); G.draw(mesh.beach, null, wopt); G.draw(mesh.decor, null, wopt);
    var dip = cur.pitch - camera.fov / 2, tall = cur.y + sin(cur.pitch) * cur.dist;                      /* how far below the horizon the top of the picture looks */
    if (dip < 0.04 || tall / Math.tan(dip) > 36) G.draw(mesh.far, null);
    nopt.tint = mix3(WHITE, [1.0, 0.84, 0.84], [0.40, 0.43, 0.68], NK); nopt.outlineColor = mix3([0.62, 0.72, 0.88], [0.72, 0.48, 0.62], [0.20, 0.21, 0.42], NK); P3[0] = 12; P3[1] = 0; P3[2] = 12; YAW[1] = time * 0.006; if (dip < 0.12) G.draw(mesh.clouds, m4.fromTRS(mat, P3, YAW), nopt);
    a = time * 0.045 + 0.9; var dr = 21.4 + 0.6 * sin(time * 0.3), sq = max(abs(cos(a)), abs(sin(a))), rad = dr / Math.pow(sq, 0.55); P3[0] = 12 + cos(a) * rad; P3[1] = SEA + 0.05 + 0.05 * sin(time * 2); P3[2] = 12 + sin(a) * rad; YAW[1] = -a; YAW[2] = 0.08 * sin(time * 1.7); G.draw(mesh.duck, m4.fromTRS(mat, P3, YAW)); YAW[2] = 0;
    sp('ring', P3[0], SEA + 0.06, P3[2], 1.3 + 0.3 * ((time * 0.8) % 1), WHITE, 0.6 * (1 - (time * 0.8) % 1), false, true);
    var day = 1 - smooth(NK * 1.6), ng = smooth(NK * 1.6 - 0.5);
    if (day > 0.02) {
      for (i = 0; i < 2; i++) butterfly(i, day);
      for (i = 0; i < 16; i++) { k = (time * 0.35 + i * 0.377) % 1; a = i * 2.399 + floor(time * 0.35 + i * 0.377) * 1.7; rad = 24.5 + (i * 5.3) % 17; sp('spark', 12 + cos(a) * rad, SEA + 0.12, 12 + sin(a) * rad, 0.7 * sin(k * PI), WHITE, 0.9 * day, true); }
    }
    if (ng > 0.02) {
      for (i = 0; i < 12; i++) { a = i * 1.7; var fx = 12 + sin(time * 0.21 + a) * (6 + i % 7 * 1.5) + cos(time * 0.13 + a * 3) * 3, fz = 12 + cos(time * 0.17 + a * 2) * (6 + i % 5 * 2) + sin(time * 0.11 + a) * 3, fy = 0.7 + (i % 6) * 0.45 + 0.4 * sin(time * 0.8 + a), bl = smooth(0.5 + 0.75 * sin(time * 1.3 + i * 2.1)); sp('dot', fx, fy, fz, 0.52, [0.75, 0.95, 0.35], 0.42 * bl * ng, true); sp('dot', fx, fy, fz, 0.13, [1, 1, 0.75], bl * ng, true); }
      for (i = 0; i < 44; i++) { a = i * 2.399; rad = 24 + (i * 3.77) % 26; k = 0.55 + 0.45 * sin(time * (0.9 + i % 4 * 0.35) + i * 1.9); sp(i % 5 ? 'dot' : 'spark', 12 + cos(a) * rad, SEA + 0.1, 12 + sin(a) * rad, i % 5 ? 0.26 : 0.75, i % 3 ? [0.85, 0.90, 1] : [1, 0.92, 0.75], 0.85 * k * ng, true); }
      moon(ng);
    }
  }
  function moon(k) {                                /* the moon and its broken path on the water, on the far side of the island */
    var a = cur.yaw + PI + 0.34, r = 12 / max(abs(sin(a)), abs(cos(a))) + 3 + BEACH + 5.4, x = 12 + sin(a) * r, z = 12 + cos(a) * r;
    sp('dot', x, SEA + 0.05, z, 11, [0.45, 0.52, 0.95], 0.34 * k, true, true); sp('dot', x, SEA + 0.05, z, 4.6, [0.95, 0.93, 0.80], 0.5 * k, true, true); sp(tex.moon || (tex.moon = G.makeTexture(64, 64, function (c) { var g = c.createRadialGradient(32, 32, 0, 32, 32, 31); g.addColorStop(0, '#fff'); g.addColorStop(0.72, 'rgba(255,255,255,0.96)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }, { premultiply: true, mipmap: true })), x + 0.05 * sin(time), SEA + 0.06, z, 2.9 + 0.08 * sin(time * 1.3), [1, 0.97, 0.84], 0.95 * k, false, true);
    for (var i = 0; i < 6; i++) { var d = 1.7 + i * 0.55, w = (2.3 - i * 0.24) * (0.8 + 0.25 * sin(time * 1.6 + i * 1.3)); spr.h = null; sp('streak', x - sin(a) * d + cos(a) * 0.2 * sin(time * 1.1 + i), SEA + 0.08, z - cos(a) * d, 2.4, [1, 0.96, 0.82], (0.7 - i * 0.09) * k, false, true, a, w); }
  }
  function butterfly(i, k) {
    var s = i * 2.1, x = 12 + sin(time * 0.19 + s) * (9 + i % 3 * 2.5) + sin(time * 0.7 + s * 3) * 1.2, z = 12 + cos(time * 0.16 + s * 1.7) * (9 + i % 2 * 3) + cos(time * 0.8 + s) * 1.2, y = 1.3 + 0.6 * sin(time * 1.1 + s) + (i & 1) * 0.8, fl = 0.35 + 0.65 * abs(sin(time * 9 + s)), rx = camera.view[0], rz = camera.view[8], c = PARTY[(i * 2 + 1) % 6], w = 0.36, off = 0.15 * fl;
    if (fort && solidAt(floor(x), floor(y), floor(z))) y += 2;
    sp('heart', x - rx * off, y, z - rz * off, w, c, k, false, false, 1.35, null); sp('heart', x + rx * off, y, z + rz * off, w * (0.6 + 0.4 * fl), c, k, false, false, -1.35, null); sp('circle', x, y, z, 0.10, C.ink, k);
  }
  /* ---------------- HUD: faces of those behind walls, arrows to those off screen ---------------- */
  var scan = 0, pr = {};
  function drawHud(info) {
    R.badges.length = 0; if (!hud) return; var W = G.cssWidth, H = G.cssHeight, d = min(G.dpr, 1.5), cw = Math.round(W * d), ch = Math.round(H * d), S = info.S, i, id, v, any = false;
    if (hudCv.width !== cw || hudCv.height !== ch) { hudCv.width = cw; hudCv.height = ch; }
    if (hudDirty) { hud.setTransform(1, 0, 0, 1, 0, 0); hud.clearRect(0, 0, cw, ch); hudDirty = false; } if (!S || clean) return;
    hud.setTransform(d, 0, 0, d, 0, 0); bodies.length = 0; for (id in vis) if (vis[id].seen === time) bodies.push(vis[id]);
    for (i = 0; i < 3 && bodies.length; i++) { v = bodies[scan++ % bodies.length]; var hh = v.hero ? 0.6 : 0.55; v.hidden = !sees(camera.pos, v.x, v.y + hh, v.z) && !sees(camera.pos, v.x, v.y + hh + 0.35, v.z); }
    var night = info.state === 'night';
    for (i = 0; i < bodies.length; i++) {
      v = bodies[i]; P3[0] = v.x; P3[1] = v.y + 0.6; P3[2] = v.z; camera.project(P3, pr); var m = 52, off = night && !info.replay && (pr.depth < 0.5 || pr.x < 8 || pr.x > W - 8 || pr.y < 8 || pr.y > H - 8), sleepy = v.r.act === 'sleep', want = (off && !sleepy) || (!off && v.hidden) ? 1 : 0;
      v.badge += (want - v.badge) * damp(want ? 12 : 16, dt); if (v.badge < 0.04) continue; any = true;
      var x = pr.x, y = pr.y, ang = null; if (off) { var dx = pr.x - W / 2, dy = pr.y - H / 2; if (pr.depth < 0.01) { dx = -dx; dy = -dy; } var k = min((W / 2 - m) / max(1, abs(dx)), (H / 2 - m - 26) / max(1, abs(dy))); ang = Math.atan2(dy, dx); if (k < 1 || pr.depth < 0.01) { x = W / 2 + dx * k; y = H / 2 + dy * k; } x = clamp(x, m, W - m); y = clamp(y, m + 26, H - m - 26); }
      if (v.gagT > 0) v.gagT -= dt; else if (off && !v.hero) { v.gag = toyNear(v.r); if (v.gag) v.gagT = 1.2; } badge(v, x, y, 25 * backOut(v.badge) * (v.hero ? 1.1 : off && v.gagT > 0 ? (G.cssWidth < 600 ? 1.1 : 1.45) : 1), ang); if (!v.hero) R.badges.push({ uid: v.id, x: x, y: y, r: 34 });
    }
    hudDirty = any;
  }
  var RIM = { capy: '#ffb84d', sparkle: '#c79bff', tiptoe: '#ffd45e', springs: '#7ed0ff', climber: '#8ee08a', digger: '#ffab5e', boss: '#ff7d8f' };
  function badge(v, x, y, r, ang) {
    var c = hud, kind = v.hero ? v.id : v.r.kind, s; if (r < 2) return; c.save(); c.translate(x, y); c.lineJoin = 'round'; c.globalAlpha = min(1, v.badge * 1.4);
    if (ang != null) { c.save(); c.rotate(ang); c.beginPath(); c.moveTo(r * 1.62, 0); c.lineTo(r * 0.95, -r * 0.55); c.lineTo(r * 0.95, r * 0.55); c.closePath(); c.fillStyle = RIM[kind] || '#fff'; c.strokeStyle = '#2b1d14'; c.lineWidth = 5; c.stroke(); c.fill(); c.restore(); }
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.lineWidth = 8; c.strokeStyle = '#2b1d14'; c.stroke(); c.lineWidth = 5; c.strokeStyle = RIM[kind] || '#fff'; c.stroke(); c.fillStyle = '#fff8ea'; c.fill();
    var mood = v.r.act === 'sleep' || v.r.act === 'nap' ? 'sleep' : v.dizzy > 0 ? 'dizzy' : v.r.act === 'bathe' ? 'bath' : v.r.going === 'home' ? 'giggle' : v.r.wants != null && !v.hero ? 'heart' : null, f = X.face && X.face(kind, 160, mood); if (f) c.drawImage(f, -r * 0.92, -r * 0.92, r * 1.84, r * 1.84);
    if (!v.hero && !v.r.windup) for (var i = 0, n = max(v.r.need, v.r.stars.length); i < n; i++) { s = r * 0.24; star2(c, (i - (n - 1) / 2) * s * 2.1, r * 1.12, s, i < v.r.stars.length); }
    if (ang != null && v.gagT > 0 && v.gag && X.icon) { var gx = x > G.cssWidth / 2 ? -1 : 1, ic = X.icon(v.gag, 96); c.beginPath(); c.arc(gx * r * 1.55, 0, r * 0.8, 0, TAU); c.fillStyle = '#fff'; c.strokeStyle = '#2b1d14'; c.lineWidth = 4; c.stroke(); c.fill(); if (ic) c.drawImage(ic, gx * r * 1.55 - r * 0.66, -r * 0.66, r * 1.32, r * 1.32); }
    if (v.r.cake) { c.beginPath(); c.arc(r * 0.78, -r * 0.72, r * 0.34, 0, TAU); c.fillStyle = '#ff8fbd'; c.strokeStyle = '#2b1d14'; c.lineWidth = 3; c.stroke(); c.fill(); c.beginPath(); c.arc(r * 0.78, -r * 0.92, r * 0.13, 0, TAU); c.fillStyle = '#f0394f'; c.fill(); }
    c.restore();
  }
  function star2(c, x, y, r, full) { c.beginPath(); for (var k = 0; k < 10; k++) { var a = k / 10 * TAU - PI / 2, q = k & 1 ? r * 0.48 : r; c.lineTo(x + cos(a) * q, y + sin(a) * q); } c.closePath(); c.lineWidth = 3.5; c.strokeStyle = '#2b1d14'; c.stroke(); c.fillStyle = full ? '#ffd637' : '#a9a9cc'; c.fill(); }

  /* ---------------- events ---------------- */
  function who(e) { return e.r || e.h || null; }
  function at(e, dy) { var b = who(e); return [e.x != null ? e.x : b ? b.x : e.i != null ? SF.XYZ(e.i)[0] + 0.5 : 12, (e.y != null ? e.y : b ? b.y : e.i != null ? SF.XYZ(e.i)[1] : 0) + (dy || 0), e.z != null ? e.z : b ? b.z : e.i != null ? SF.XYZ(e.i)[2] + 0.5 : 12]; }
  function go(kind, p, o) { R.burst(kind, p[0], p[1], p[2], o); }
  function visFor(b) { return b ? visOf(b.uid != null ? b.uid : b.who, b) : null; }
  var TOYFX = {
    tramp: function (p) { ring(p[0], p[1] + 0.32, p[2], 0.5, 1.9, 0.35, C.gold); ring(p[0], p[1] + 0.32, p[2], 0.3, 1.4, 0.4, WHITE, 0.07); go('stars', p, { n: 4 }); }, bath: function (p) { go('splash', p); go('bubbles', p, { n: 8 }); },
    whoopee: function (p) { go('toot', p); }, honey: function (p) { go('honey', p); }, glove: function (p) { go('bonk', p); R.shake(0.45); }, soap: function (p) { go('bubbles', p, { n: 9 }); }, bed: function (p) { go('hearts', p, { n: 3 }); go('zzz', p); },
    trapdoor: function (p) { go('dust', p, { n: 9 }); }, pipe: function (p) { go('poof', p, { n: 7 }); ring(p[0], p[1] + 0.1, p[2], 0.4, 1.7, 0.4, [0.6, 0.95, 0.7]); } };
  var ON = {
    raider: function (e) { var p = at(e), g = 0, best = 1e9; SF.GATES.forEach(function (q, i) { var d = Math.hypot(q.cell[0] + 0.5 - p[0], q.cell[2] + 0.5 - p[2]); if (d < best) { best = d; g = i; } }); bushShake[g] = 1; var b = SF.GATES[g].bush; R.burst('leaves', b[0], 0, b[1], { n: 12 }); look(p[0], p[1], p[2], 0.35, 1.2); },
    toy: function (e) { var p = at(e); (TOYFX[e.id] || function () {})(p); if (e.r) { var gv = visFor(e.r); gv.gag = e.id; gv.gagT = 1.6; } if (e.r) look(p[0], p[1], p[2], 0.8, 1.6); },
    star: function (e) { var p = at(e, 0.5); if (!e.r) return; var sv = visFor(e.r), top = max(sv.top, p[1] + 0.9) + 0.75; arcs.push({ x: p[0], y: top, z: p[2], tx: p[0], ty: p[1] + 1, tz: p[2], h: 0.45, t: 0, hold: 0.35, life: 0.45, slot: e.r.stars.length - 1, uid: e.r.uid, done: function (a) { var v = vis[a.uid]; if (v) { v.pop[max(0, e.r.stars.length - 1)] = 0.5; KINDS.sparkle(v.x, v.top, v.z, {}, 6); } } }); go('stars', p, { n: 5 }); },
    chain: function (e) { var p = at(e, 1.6); ring(p[0], p[1] - 1.5, p[2], 0.6, 3.2, 0.6, C.pink); ring(p[0], p[1] - 1.5, p[2], 0.4, 2.6, 0.6, C.gold, 0.1); go('confetti', p, { n: 14 }); combo.n = e.n || 2; combo.t = 1.1; combo.uid = e.r && e.r.uid; look(p[0], p[1] - 1.5, p[2], 1, 1.8); },
    refuse: function (e) { var p = at(e, 1.1); for (var i = 0; i < 3; i++) { var q = part('swirl', p[0], p[1], p[2], 0, 0.5, 0, 0.7, 0.15, 0.4, C.lilac, 1, 0); q.spin = 6; q.delay = i * 0.12; q.wob = 1; } },
    push: function (e) { if (e.i == null) return; var c = SF.XYZ(e.i), d = e.r ? e.r.heading : 0; addLoose({ mode: 'fly', id: e.id, col: pushCol(e), x: c[0], y: c[1], z: c[2], dx: sin(d), dz: cos(d), life: 0.6 }); R.burst('dust', c[0] + 0.5, c[1], c[2] + 0.5, { n: 9 }); R.shake(0.25); look(c[0] + 0.5, c[1], c[2] + 0.5, 0.4, 0.9); },
    squeeze: function (e) { go('hearts', at(e, 0.8), { n: 2, color: C.gold }); }, jam: function (e) { var c = SF.XYZ(e.i); R.burst('dust', c[0] + 0.5, c[1] + 0.3, c[2] + 0.5, { n: 5 }); R.shake(0.3); }, door: function (e) { var c = SF.XYZ(e.i); if (e.open) R.burst('dust', c[0] + 0.5, c[1], c[2] + 0.5, { n: 4 }); },
    restore: function (e) { var c = SF.XYZ(e.i); if (SF.P[e.id]) addLoose({ mode: 'pop', id: e.id, col: fort ? fort.col[e.i] : 0, rot: fort ? fort.rot[e.i] : 0, x: c[0], y: c[1], z: c[2], life: 0.34 }); R.burst('sparkle', c[0] + 0.5, c[1] + 0.2, c[2] + 0.5, { n: 14 }); ring(c[0] + 0.5, c[1] + 0.06, c[2] + 0.5, 0.8, 2.1, 0.45, C.glow); },
    fly: function (e) { go('dust', at(e), { n: 5 }); var b = who(e); if (e.r) look(b.x, b.y + 0.5, b.z, 0.7, 1.4); }, land: function (e) { var p = at(e), v = visFor(who(e)); go('dust', p, { n: e.fell >= 2 ? 11 : 6 }); if (e.fell >= 3) R.shake(0.35); if (v && e.r) v.dizzy = 1.1; },
    bigfall: function (e) { var p = at(e); go('bonk', p); go('poof', p, { n: 8 }); ring(p[0], p[1] + 0.05, p[2], 0.5, 3, 0.5, WHITE); R.shake(0.6); var v = visFor(who(e)); if (v) v.dizzy = 1.6; look(p[0], p[1], p[2], 0.9, 1.4); },
    bonk: function (e) { go('bonk', at(e)); R.shake(0.4); var v = visFor(who(e)); if (v) v.dizzy = 1.5; }, swing: function (e) { var p = at(e); ring(p[0], p[1] + 0.35, p[2], 0.8, SF.HERO.swingR * 2.1, 0.26, WHITE); ring(p[0], p[1] + 0.5, p[2], 0.5, SF.HERO.swingR * 1.8, 0.26, C.pink, 0.04); go('feathers', p, { n: 4 }); },
    pillow: function (e) { var p = at({ r: e.r }); go('feathers', p, { n: 14 }); go('bonk', p, { n: 3 }); R.shake(0.3); look(p[0], p[1], p[2], 0.8, 1.2); },
    grab: function (e) { var p = at(e), v = visFor(who(e)); go('crumbs', p, { n: 10 }); ring(p[0], p[1] + 0.06, p[2], 0.5, 2.8, 0.5, C.pink); R.shake(0.2); if (v && e.r) v.bang = 1; look(p[0], p[1], p[2], 0.6, 1.2); }, dropcake: function (e) { go('crumbs', at(e), { n: 9 }); },
    rescue: function (e) { var p = at(e, 0.5), s = fort && fort.stand >= 0 ? SF.XYZ(fort.stand) : [12, 0, 12]; go('sparkle', p, { n: 10 }); go('hearts', p, { n: 3 }); arcs.push({ x: p[0], y: p[1], z: p[2], tx: s[0] + 0.5, ty: s[1] + 1, tz: s[2] + 0.5, h: 2.4, t: 0, life: 0.8, cake: true, done: function (a) { R.burst('sparkle', a.tx, a.ty, a.tz, { n: 12 }); ring(a.tx, a.ty - 0.9, a.tz, 0.6, 2.2, 0.45, C.pink); } }); },
    stolen: function (e) { go('crumbs', at(e), { n: 6 }); }, sleep: function (e) { go('hearts', at(e, 0.6), { n: 4 }); }, full: function (e) { var p = at(e, 0.6); go('confetti', p, { n: 16 }); go('hearts', p, { n: 5 }); look(p[0], p[1], p[2], 0.6, 1.3); },
    gone: function (e) { var p = at(e); if (e.how !== 'slept') { go('poof', p, { n: e.how === 'puff' ? 16 : 9 }); if (e.how !== 'stole') go('stars', [p[0], p[1] + 0.5, p[2]], { n: 4 }); } }, windupEnd: function (e) { go('hearts', at(e, 0.7), { n: 4 }); go('poof', at(e), { n: 8 }); }, bubble: function (e) { go('bubbles', at(e), { n: 7 }); },
    step: function (e) { var p = at(e); if (e.r && e.r.kind === 'boss') { go('dust', p, { n: 3 }); if (rnd() < 0.5) R.shake(0.1); } },
    placed: function (e) { var cs = e.cells || [], n = cs.length, i, c, d = SF.P[e.id]; if (!d) return; ribDim = time + 2; busyT = time + 1.5; if (d.door && fort && n < 4) for (i = 0; i < n; i++) { c = Array.isArray(cs[i]) ? cs[i] : SF.XYZ(cs[i]); if (fort.id[SF.I(c[0], c[1], c[2])] === d.n) doorK[SF.I(c[0], c[1], c[2])] = 0.01; } for (i = 0; i < n && i < 10; i++) { c = Array.isArray(cs[i]) ? cs[i] : SF.XYZ(cs[i]); R.burst('dust', c[0] + 0.5, c[1], c[2] + 0.5, { n: n > 3 ? 3 : 7 }); var q = fort ? SF.I(c[0], c[1], c[2]) : 0; if (e.id !== 'fence' && e.id !== 'rug' && e.id !== 'stand' && (!fort || fort.id[q] === d.n)) addLoose({ mode: 'pop', id: e.id, col: fort ? fort.col[q] : 0, rot: axisRot(e.id, c[0], c[1], c[2], fort ? fort.rot[q] : 0), x: c[0], y: c[1], z: c[2], life: 0.30 }); if (d.toy || e.id === 'stand') R.burst('sparkle', c[0] + 0.5, c[1] + 0.2, c[2] + 0.5, { n: 8 }); } },
    removed: function (e) { var cs = e.cells || [], i, c; for (i = 0; i < cs.length && i < 8; i++) { c = Array.isArray(cs[i]) ? cs[i] : SF.XYZ(cs[i]); if (SF.P[e.id]) addLoose({ mode: 'shrink', id: e.id, col: e.col || 0, x: c[0], y: c[1], z: c[2], life: 0.24 }); R.burst('dust', c[0] + 0.5, c[1] + 0.3, c[2] + 0.5, { n: 6 }); } },
    drop: function (e) { var c = Array.isArray(e.to) ? e.to : e.to != null ? SF.XYZ(e.to) : null; if (c) { R.burst('dust', c[0] + 0.5, c[1], c[2] + 0.5, { n: 8 }); ring(c[0] + 0.5, c[1] + 0.05, c[2] + 0.5, 0.5, 1.5, 0.35, WHITE); } },
    room: function (e) { var r = e.room; if (!r || !r.cells) return; var o = SF.XYZ(r.doors && r.doors.length ? r.doors[0] : r.cells[0]), far = 0; r.cells.forEach(function (i) { var c = SF.XYZ(i), d = Math.hypot(c[0] - o[0], c[2] - o[2]) * 0.07; far = max(far, d); var p = part('square', c[0] + 0.5, c[1] + 0.05, c[2] + 0.5, 0, 0, 0, 1.0, 0.7, 1.0, C.glow, 0.75, 0); p.ground = p.add = true; p.delay = d; KINDS.chime(c[0] + 0.5, c[1], c[2] + 0.5, { delay: d }, r.cells.length > 20 ? 1 : 3); }); (r.doors || []).forEach(function (i) { var c = SF.XYZ(i); ring(c[0] + 0.5, c[1] + 0.06, c[2] + 0.5, 0.6, 2.6, 0.7, C.gold); R.burst('hearts', c[0] + 0.5, c[1] + 0.8, c[2] + 0.5, { n: 4 }); }); },
    balloon: function (e) { if (fort && e.on) fort.balloons.forEach(function (b) { R.burst('sparkle', b.at[0], b.at[1] + 1, b.at[2], { n: 10 }); }); }, nope: function () { gh.no = 0.001; }, undo: function () { },
    paint: function (e) { var g = last && last.B && last.B.ghost, c = e.cells && e.cells[0] || (g && g.cells && g.cells[0]); if (!c) return; if (!Array.isArray(c)) c = SF.XYZ(c); R.burst('paint', c[0] + 0.5, c[1], c[2] + 0.5, { color: SF.COLORS[e.col != null ? e.col : last && last.B ? last.B.col : 0] }); },
    sticker: function () { R.burst('confetti', cur.x, cur.y + 2, cur.z, { n: 20 }); }, state: function (e) { if (e.state === 'dawn') { party = 2.6; } if (e.state === 'night') { R.burst('sparkle', cur.x, cur.y + 1, cur.z, { n: 14 }); } }, present: function () { party = max(party, 1.2); }
  };
  var combo = { t: 0, n: 2, uid: null }, party = 0;
  function pushCol(e) { if (last && last.S && last.S.pushed) { var P = last.S.pushed; for (var k = P.length - 1; k >= 0; k--) if (P[k].i === e.i) return P[k].col; } return shCol ? shCol[e.i] : 0; }
  function stepEvents() {
    if (combo.t > 0) { combo.t -= dt; var v = vis[combo.uid], u = 1.1 - combo.t; if (v) G.text('x' + combo.n, v.x, v.top + 0.55 + u * 0.4, v.z, 0.75 * backOut(u * 5), { color: '#ffd637', stroke: '#c2347f', px: 72, strokeWidth: 12, alpha: min(1, combo.t * 3) }); }
    if (party > 0) { party -= dt; if (!clean) for (var i = 0; i < 3; i++) if (rnd() < dt * 26 * pScale) { var p = part('square', cur.x + rr(-9, 9), cur.y + rr(5, 7), cur.z + rr(-9, 9), rr(-0.6, 0.6), rr(-1.6, -0.6), rr(-0.6, 0.6), rr(3, 4.5), 0.2, 0.2, PARTY[floor(rnd() * 6)], 1, 0.4); p.drag = 0.4; p.flip = rr(6, 12); p.spin = rr(-4, 4); p.wob = 1.5; } }
  }

  /* ---------------- quality ---------------- */
  var auto = true, slow = 0, lastNow = 0, avg = 16;
  R.setQuality = function (q) { if (q === 'auto' || q == null) { auto = true; q = 2; } else auto = false; applyQ(clamp(q | 0, 0, 2)); };
  function applyQ(q) { R.stats.quality = q; pScale = q ? 1 : 0.5; if (M.setGhost) M.setGhost(q > 0); if (ready) G.setDprCap(q === 2 ? (touch ? 1.5 : 2) : q === 1 ? 1.25 : 1); }
  /* frames over 250 ms count as 250; only the first frames after a pause are skipped. A step down that does not help (a screen or a
   * battery saver that shows 30 pictures a second whatever we draw) is taken back for good. After 20 good seconds one step up again, twice at most */
  var skip = 4, good = 0, ups = 0, judge = 0, before = 0, stuck30 = false;
  function watch() {
    var now = performance.now(), g = now - lastNow, q = R.stats.quality; lastNow = now; if (g <= 0) return; if (g > 1000 || (typeof document !== 'undefined' && document.hidden)) { skip = 4; return; } if (skip > 0) { skip--; return; } g = min(g, 250);
    avg += (g - avg) * 0.05; R.stats.dt = avg; if (!auto || stuck30) return; slow = avg > 20.5 ? slow + g : max(0, slow - g * 2); good = avg < 18 ? good + g : 0;
    if (judge > 0 && (judge -= g) <= 0 && avg > before * 0.9 && avg > 30 && avg < 37) { stuck30 = true; applyQ(min(2, q + 1)); return; }
    if (slow > 2000 && q > 0) { slow = -1500; before = avg; judge = 2500; good = 0; applyQ(q - 1); } else if (good > 20000 && q < 2 && ups < 2) { ups++; good = 0; avg = 16; applyQ(q + 1); }
  }
  R.watch = { step: function (g) { lastNow = performance.now() - g; watch(); }, reset: function () { skip = 0; good = slow = judge = ups = 0; avg = 16; stuck30 = false; auto = true; applyQ(2); } };        /* for tests */

  /* ---------------- pictures drawn ahead, one at a time, while nothing happens: the first face costs 50 ms and more ---------------- */
  var warmKey = '', warmL = [], warmT = 0, busyT = 0;
  function warm(info) {
    if (typeof document === 'undefined' || !X.face || !(info.state === 'day' || info.state === 'choose' || info.state === 'dusk') || (info.B && info.B.stroke)) return;
    var L = SF.game && SF.game.tonight && SF.game.tonight.list, key = L ? L.join() : ''; if (key !== warmKey) { warmKey = key; warmL = [['bath'], ['bed']]; var K = {}; (L || []).forEach(function (k) { K[k] = 1; }); K.capy = 1; ['', 'giggle', 'dizzy', 'heart', 'bath', 'sleep'].forEach(function (m) { Object.keys(K).forEach(function (k) { warmL.push([k, m || null]); }); }); ['tramp', 'honey', 'glove', 'soap', 'whoopee', 'trapdoor', 'pipe', 'bath', 'bed'].forEach(function (t) { warmL.push([t, 0]); }); }
    if (!warmL.length || time < busyT || (warmT -= dt) > 0) return; warmT = info.state === 'dusk' ? 0.05 : 0.6; var j = warmL.shift(); if (j.length === 1) wantTex(j[0]); else if (j[1] === 0) X.icon(j[0], 96); else X.face(j[0], 160, j[1]);
  }

  /* ---------------- public ---------------- */
  R.init = function (canvas, hud2d) {
    G = SR.gl; m4 = G.m4; M = SF.mesh || {}; X = SF.models || {}; rnd = G.rng(77); mat = m4.create();
    touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches; calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!G.init(canvas, { dprCap: touch ? 1.5 : 2 })) return false;
    hud = hud2d && hud2d.getContext ? hud2d.getContext('2d') : hud2d || null; hudCv = hud && hud.canvas;
    camera = R.camera = G.camera({ fov: 0.8, near: 0.4, far: 300 }); camera.eyeDist = 17; ready = true;
    if (M.init) M.init(G); if (X.init) X.init(G); buildWorld(); ropt.tex = tex.ribbon; xopt.tex = tex.dots; applyQ(R.stats.quality); nightShown = -1; applyNight(); if (M.setNight) M.setNight(NK, 1); if (fort) R.setFort(fort);
    Object.keys(ON).forEach(function (t) { SF.events.on(t, function (e) { if (ready) ON[t](e || {}); }); });
    cam.dist = cur.dist = autoD = dayDist();
    camera.lookAt(eyeAt(cur.pitch, cur.dist, EYE), [cur.x, cur.y, cur.z]); camera.update(G.cssWidth / max(1, G.cssHeight)); return true;
  };
  R.reset = function () { for (var i = 0; i < PMAX; i++) parts[i].t = parts[i].life = 0; vis = {}; loose.length = arcs.length = 0; combo.t = moment.t = 0; regs.clear(); losT.fill(0); act = null; };
  R.snap = function () { cur.yaw = cam.yaw; cur.pitch = cam.pitch; cur.dist = cam.dist; cur.x = cam.x; cur.y = cam.y; cur.z = cam.z; };
  R.pick = function (px, py) { if (!ready || !M.pick) return null; var h = M.pick(M.ray(camera, px, py), 200); if (h) { anchor.x = clamp(h.px + 0.5, 0, 24); anchor.z = clamp(h.pz + 0.5, 0, 24); anchor.t = time; } return h; };
  R.pickRaider = function (px, py, S) {
    var best = null, bd = 1e9, i; for (i = 0; i < R.badges.length; i++) { var b = R.badges[i], d = Math.hypot(b.x - px, b.y - py); if (d < b.r && d < bd) { bd = d; best = b.uid; } } if (best != null) return best;
    if (S) S.raiders.forEach(function (r) { if (r.going === 'gone' || r.going === 'home' || r.act === 'sleep') return; var a = R.project(r.x, r.y + 0.5, r.z), k = G.cssHeight / (2 * Math.tan(camera.fov / 2) * max(1, a.depth)), d = Math.hypot(a.x - px, a.y - py); if (a.visible && d < max(38, k * 0.75) && d < bd) { bd = d; best = r.uid; } }); return best;
  };
  R.project = function (x, y, z) { return camera.project([x, y, z], {}); };
  function render(info) {
    G.beginFrame(time); drawWorld(info); if (M.draw) M.draw(G, dt); if (!clean) stepRibbons(info.ribbons); drawThings(info);
    if (info.S) { drawRaiders(info.S, info); drawHeroes(info.S, info); } drawLoose(); drawArcs(); if (!info.replay && info.state !== 'night') drawGhost(info.B); stepEvents(); stepParts(); G.render(camera); G.endFrame();
  }
  R.frame = function (info) {
    if (!ready || G.lost) return; var t0 = performance.now(); watch(); dt = clamp(info.dt == null ? 1 / 60 : info.dt, 0, 0.1); time = info.time == null ? time + dt : info.time; if (info.alpha == null) info.alpha = 1; last = info;
    if (info.S !== lastS) { lastS = info.S; vis = {}; arcs.length = 0; }
    syncFort(info); stepNight(); stepCamera(info); stepOpen(info); if (M.flush) M.flush(4); render(info); drawHud(info); warm(info);
    R.stats.draws = G.stats.drawCalls; R.stats.tris = G.stats.triangles; R.stats.ms = performance.now() - t0;
  };
  function fitFort() {                              /* a whole-fort portrait from the side the player is looking from */
    var f = fort, a = 99, b = -1, c = 99, d = -1, h = 0, i, x, z; if (!f) return;
    for (i = 0; i < SF.N; i++) if (f.id[i]) { x = i % SF.W; z = floor(i / SF.W) % SF.D; if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; h = floor(i / (SF.W * SF.D)); } if (b < 0) return;
    var s = max(b - a + 1, d - c + 1, h + 3), m = [(a + b + 1) / 2, h * 0.42, (c + d + 1) / 2], e = eyeAt(0.66, clamp(s * 1.28 + 4.5, 11, 38), []); for (i = 0; i < 3; i++) e[i] += m[i] - (i === 0 ? cur.x : i === 1 ? cur.y : cur.z); camera.lookAt(e, m); camera.update(G.width / max(1, G.height));
  }
  R.photo = function () {
    var out = document.createElement('canvas'), W = 1200, H = 900, pad = 44, foot = 120, c = out.getContext('2d'), d0 = dt; out.width = W + pad * 2; out.height = H + pad + foot; if (!ready || !last) return out;
    clean = true; dt = 0; var cap = R.stats.quality === 2 ? (touch ? 1.5 : 2) : R.stats.quality ? 1.25 : 1; G.setDprCap(max(2, cap)); camera.update(G.width / max(1, G.height)); if (last.state !== 'night' && !last.replay && cur.dist > 12) fitFort(); var had = cutShown; if (had != null && M.setCut) M.setCut(null); if (maskOn) M.setOpen(null); if (M.flush) M.flush(1000); render(last); clean = false; dt = d0;
    c.fillStyle = '#fffaf0'; c.beginPath(); if (c.roundRect) c.roundRect(0, 0, out.width, out.height, 34); else c.rect(0, 0, out.width, out.height); c.fill();
    var s = max(W / G.width, H / G.height), sw = W / s, sh = H / s; c.save(); c.beginPath(); if (c.roundRect) c.roundRect(pad, pad, W, H, 20); else c.rect(pad, pad, W, H); c.clip(); c.drawImage(G.canvas, (G.width - sw) / 2, (G.height - sh) / 2, sw, sh, pad, pad, W, H); c.restore();
    var fy = H + pad + foot / 2; for (var i = 0; i < 5; i++) star2(c, out.width / 2 + (i - 2) * 92 + (i === 2 ? 0 : 0), fy + 2, i === 2 ? 0.1 : 20, true); var f = X.face && X.face('capy', 192, 'happy'); if (f) c.drawImage(f, out.width / 2 - 52, fy - 56, 104, 104);
    G.setDprCap(cap); if (had != null && M.setCut) M.setCut(had); return out;
  };
})();
