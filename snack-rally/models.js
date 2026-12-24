/* =====================================================================
 * SNACK RALLY - models.js : 3D models for karts, drivers and gadgets.
 * OWNER: Models lane (also owns fx.js).
 * =====================================================================
 * SR.models is a registry (core.js). render.js looks models up by id:
 *
 *   KARTS   'kart:<racerId>' first, then 'kart' (generic, coloured from the
 *           racer def), then render.js's own built-in box kart.
 *   ENTITY  entity.model (berry melon puddle whoopee bee honk-ring bubble)
 *   BOXES   'lunchbox'
 *   SCENERY any id used by a {type:'scenery', model} track feature
 *   Missing ids fall back to a coloured ball (render.js) and are listed in
 *   SR.render.warnings.
 *
 * MODEL DEF  SR.models.register(id, {
 *   add(b, opts)          put geometry into builder b at the model origin
 *                         (ground centre, facing +Z, metres). Needed for
 *                         scenery (render merges every scenery feature into
 *                         one mesh) and used by the default build.
 *   build(G, opts)        -> mesh (G = SR.gl). Default: builder + add + build.
 *                         KART models return a PARTS object instead:
 *                         { body: mesh,            chassis + driver (one draw)
 *                           wheel: mesh|null,      one wheel, axle along X,
 *                                                  radius WHEEL_R (0.38 m)
 *                           wheels: [[x, y, z, r, isFront], ...]   hub centres
 *                           head: mesh|null,       optional separate head
 *                           headAt: [x, y, z],     head centre (stars, bees,
 *                                                  speech bubbles sit above it)
 *                           exhaust: [[x, y, z], ...]  boost flame spots
 *                           size: metres (length), shadow: radius }
 *                         opts for karts = {racer, racerId}; for every
 *                         other model {id} (the mesh is built once and
 *                         shared by all entities / boxes using that id).
 *   pose(obj, pose, ctx)  optional: change the pose render computed before
 *                         drawing (see SR.render header for the POSE shape).
 *   draw(G, obj, pose, parts, ctx) optional: draw it yourself; return true to
 *                         skip render's default drawing. ctx = {time, dt,
 *                         alpha, race, R (SR.render), m4 scratch helpers}.
 *   For entities/boxes also: scale, yOffset, spinY (rad/s visual spin),
 *   bob (m), alpha (<1 = see-through), unlit, outline (bool), shadow (radius
 *   or false), flat (true = draw lying on the ground, e.g. a puddle).
 * })
 * Built parts are cached per id (and per racer for karts); call
 * SR.render.invalidateModels() after re-registering a model at runtime.
 *
 * WHAT THIS FILE ADDS (Models lane)
 *   Karts: 'kart:<racerId>' for all ten racers (+ the generic 'kart').
 *     PARTS also carry  bodyCheer (the same driver with both arms up) and
 *     a separate head mesh, drawn by our own draw() hook so the head turns
 *     into corners, wobbles when dizzy, bounces on landing and wiggles at
 *     the finish. pose() adds to the POSE: hy hp hr (head yaw/pitch/roll,
 *     rad), hb (head bounce, m), cheer (bool: arms up), fl fs (flap lift /
 *     sway, rad).
 *     PARTS also carry  flap (mesh|null) + flapAt [x, y, z]: the racer's
 *     streaming back piece (scarf tails, tail, cape, sheet hem) drawn at
 *     flapAt rotated by fl about X and fs about Y; it lifts with speed and
 *     flutters, so each racer reads from the chase camera.
 *     A cast entry may also set headAt (a racer with a neck: biscuit) and
 *     flapWings (waddles: pose.cheer flickers on boosts and hits, so the
 *     two body meshes read as flapping wings; no extra draw call).
 *   Gadgets / world: lunchbox berry melon (+ ground target marker) puddle
 *     whoopee bubble bee (a swarm) bee-one (a single bee, used by fx.js)
 *     honk-ring (scale grows; fades by age/ttl) rescue-bubble.
 *   Portraits (menus/HUD, no WebGL needed; software-rendered from the same
 *   meshes, with the sticker outline):
 *     SR.models.portrait(racerId, size=256, {bg:null|css, yaw:0.42,
 *        pitch:0.1, cheer:false, kart:false}) -> <canvas> (cached) | null
 *     SR.models.portraitURL(racerId, size, opts) -> 'data:image/png...' | null
 *   Dev: SR.models.drawRacer(G, racerId, M, look) draws one kart+driver
 *     with a given model matrix (dev/models.html line-up page);
 *     SR.models.driverStats() -> {racerId: {chassis, body, cheer, head, flap,
 *     wheel}} triangles.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var PI = Math.PI, TAU = PI * 2;
  var WHEEL_R = 0.38;
  SR.models.WHEEL_R = WHEEL_R;
  var M4 = SR.gl && SR.gl.m4;

  /* ------------------------------------------------------------ colour + vector helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function shade(c, k) { return [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1)]; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function hex(h) { return [parseInt(h.substr(1, 2), 16) / 255, parseInt(h.substr(3, 2), 16) / 255, parseInt(h.substr(5, 2), 16) / 255]; }
  function norm(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function add3(a, b, s) { return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]; }

  var INK = hex('#2b1d14'), DARK = hex('#2a2630'), METAL = hex('#b8bcc8'), WHITE = [1, 1, 1];
  var EYE = hex('#1d1420'), BLUSH = hex('#ff8fa6'), GOLD = hex('#f7c843'), GOLD2 = hex('#ffe27a');
  var PINK_IN = hex('#ff9fb6');

  /* a right-handed basis whose Y axis is n (twisted by t around n), placed at p */
  function basis(n, t, p) {
    n = norm(n);
    var up = Math.abs(n[1]) < 0.92 ? [0, 1, 0] : [0, 0, 1];
    var x0 = norm(cross(up, n)), z0 = cross(x0, n);
    var c = Math.cos(t || 0), s = Math.sin(t || 0);
    var x = [x0[0] * c + z0[0] * s, x0[1] * c + z0[1] * s, x0[2] * c + z0[2] * s];
    var z = cross(x, n);
    var m = new Float32Array(16);
    m[0] = x[0]; m[1] = x[1]; m[2] = x[2];
    m[4] = n[0]; m[5] = n[1]; m[6] = n[2];
    m[8] = z[0]; m[9] = z[1]; m[10] = z[2];
    m[12] = p[0]; m[13] = p[1]; m[14] = p[2]; m[15] = 1;
    return m;
  }
  /* capsule from p0 to p1 (a limb, a tail piece, a strap) */
  function limb(b, p0, p1, r, color, o) {
    var d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    var len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
    var mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    b.capsule({ r: r, h: len + 2 * r, seg: (o && o.seg) || 6, rings: 2, mat: basis(d, 0, mid), color: color, outline: o && o.outline });
  }
  /* point + normal on an ellipsoid surface (centre c, radii r) along direction dir */
  function surf(c, r, dir) {
    var u = norm(dir);
    return { p: [c[0] + u[0] * r[0], c[1] + u[1] * r[1], c[2] + u[2] * r[2]], n: norm([u[0] / r[0], u[1] / r[1], u[2] / r[2]]) };
  }
  /* flat painted patch (spots, stripes, blush, dots) lying on a surface */
  function decal(b, s, w, l, color, twist, lift) {
    var p = add3(s.p, s.n, lift == null ? 0.012 : lift);
    b.disc({ r: 1, seg: 7, mat: basis(s.n, twist || 0, p), scale: [w, 1, l], color: color, outline: false });
  }
  /* a round bump sitting on a surface (eyes, buttons, nostrils) */
  function bump(b, s, r, color, sink, o) {
    var p = add3(s.p, s.n, -r * (sink == null ? 0.35 : sink));
    b.sphere({ r: r, seg: (o && o.seg) || 8, rings: (o && o.rings) || 6, at: p, color: color, outline: o && o.outline });
  }
  /* a cartoon eye: dark glossy ball + white highlight (+ optional iris colour and lid) */
  function eye(b, s, r, o) {
    o = o || {};
    var col = o.color || EYE;
    if (o.iris) {
      bump(b, s, r, o.iris, 0.4, { seg: 8, rings: 6 });
      var ps = { p: add3(s.p, s.n, r * 0.42), n: s.n };
      bump(b, ps, r * 0.5, col, 0.55, { outline: false, seg: 8, rings: 5 });
    } else bump(b, s, r, col, 0.4, { seg: 8, rings: 6 });
    var hl = add3(add3(s.p, s.n, r * 0.52), [0, 1, 0], r * 0.32);
    b.sphere({ r: r * 0.3, seg: 6, rings: 4, at: [hl[0] + (s.p[0] > 0 ? -1 : 1) * r * 0.12, hl[1], hl[2]], color: WHITE, outline: false });
    if (o.lid) {   /* a sleepy/grumpy upper lid in fur colour */
      var lp = add3(s.p, s.n, -r * 0.15);
      b.ellipsoid({ radii: [r * 1.12, r * 0.62, r * 1.12], seg: 8, rings: 4, mat: basis(s.n, 0, add3(lp, [0, 1, 0], r * 0.55)), color: o.lid, outline: false });
    }
  }
  /* ------------------------------------------------------------ the toy kart chassis */
  var KART_STYLE = {
    capy: { trim: hex('#e23b3b'), seat: hex('#5a3a28'), emblem: hex('#e23b3b') },
    sparkle: { trim: hex('#ff7ac8'), seat: hex('#fbf7ff'), emblem: hex('#f7c843'), lights: hex('#fff3a8') },
    coincat: { trim: hex('#f6c945'), seat: hex('#d8342f'), emblem: hex('#f6c945') },
    momo: { trim: hex('#3d6db5'), seat: hex('#6b4a2a'), emblem: hex('#3d6db5') },
    dash: { trim: hex('#ffffff'), seat: hex('#2a2630'), emblem: hex('#d62f2f'), stripe: hex('#ffffff') },
    boss: { trim: hex('#f7c843'), seat: hex('#c0262c'), emblem: hex('#f7c843'), stripe: hex('#f7c843') },
    doodle: { trim: hex('#ff6fa8'), seat: hex('#ffffff'), emblem: hex('#ff6fa8') },
    squeak: { trim: hex('#7a3fc2'), seat: hex('#3a2a4a'), emblem: hex('#7a3fc2') },
    biscuit: { trim: hex('#f3e2bf'), seat: hex('#7a4a2a'), emblem: hex('#f2cf6e') },
    waddles: { trim: hex('#ff9a1f'), seat: hex('#2d5fc4'), emblem: hex('#ffd23a'), stripe: hex('#ffffff') }
  };
  function chassis(b, racer) {
    var c = racer.colors, st = KART_STYLE[racer.id] || {};
    var paint = c.kart, dark = shade(paint, 0.72), trim = st.trim || c.accent, seat = st.seat || shade(c.second, 0.8);
    /* floor pan + side skirts */
    b.roundBox({ size: [1.36, 0.3, 2.5], r: 0.13, seg: 1, at: [0, 0.4, -0.02], color: paint });
    /* nose cowl, rounded, leaning forward */
    b.roundBox({ size: [1.22, 0.46, 1.02], r: 0.22, seg: 1, at: [0, 0.6, 0.9], rot: [0.12, 0, 0], color: paint });
    if (st.stripe) b.box({ size: [0.26, 0.04, 1.0], at: [0, 0.84, 0.88], rot: [0.12, 0, 0], color: st.stripe, outline: false });
    /* dashboard hump in front of the driver */
    b.ellipsoid({ radii: [0.5, 0.2, 0.22], seg: 8, rings: 5, at: [0, 0.8, 0.4], color: dark });
    /* bumpers */
    b.capsule({ r: 0.15, h: 1.92, seg: 6, rings: 2, at: [0, 0.38, 1.5], rot: [0, 0, PI / 2], color: trim });
    b.capsule({ r: 0.14, h: 1.8, seg: 6, rings: 2, at: [0, 0.4, -1.36], rot: [0, 0, PI / 2], color: trim });
    /* side pods */
    b.capsule({ r: 0.18, h: 1.2, seg: 6, rings: 2, at: [0.74, 0.5, -0.06], rot: [PI / 2, 0, 0], color: trim });
    b.capsule({ r: 0.18, h: 1.2, seg: 6, rings: 2, at: [-0.74, 0.5, -0.06], rot: [PI / 2, 0, 0], color: trim });
    /* big friendly headlight eyes on the nose */
    var lc = st.lights || hex('#fffbe0');
    b.sphere({ r: 0.16, seg: 8, rings: 4, at: [0.36, 0.68, 1.36], color: lc });
    b.sphere({ r: 0.16, seg: 8, rings: 4, at: [-0.36, 0.68, 1.36], color: lc });
    b.sphere({ r: 0.07, seg: 6, rings: 3, at: [0.37, 0.7, 1.5], color: EYE, outline: false });
    b.sphere({ r: 0.07, seg: 6, rings: 3, at: [-0.35, 0.7, 1.5], color: EYE, outline: false });
    /* emblem sticker on the nose */
    b.cylinder({ r: 0.2, h: 0.06, seg: 10, at: [0, 0.86, 1.02], rot: [0.12, 0, 0], color: WHITE });
    b.disc({ r: 0.12, seg: 8, at: [0, 0.897, 1.025], rot: [0.12, 0, 0], color: st.emblem || c.accent, outline: false });
    /* seat: cushion + a LOW, narrow back, so the chase camera sees the driver's back and shoulders */
    b.box({ size: [0.92, 0.2, 0.74], at: [0, 0.66, -0.36], color: seat });
    b.roundBox({ size: [0.8, 0.4, 0.18], r: 0.08, seg: 1, at: [0, 0.86, -0.84], rot: [-0.15, 0, 0], color: seat });
    /* steering wheel */
    b.cylinder({ r: 0.05, h: 0.38, seg: 6, at: [0, 0.96, 0.46], rot: [-0.9, 0, 0], color: DARK, outline: false });
    b.torus({ R: 0.22, r: 0.055, seg: 10, tube: 4, at: [0, 1.06, 0.3], rot: [-1.05, 0, 0], color: DARK });
    /* engine + exhausts with flared tips */
    b.box({ size: [0.86, 0.44, 0.5], at: [0, 0.74, -1.14], color: hex('#8a8f9e') });
    b.box({ size: [0.7, 0.08, 0.36], at: [0, 0.99, -1.14], color: hex('#5f6472'), outline: false });
    [0.28, -0.28].forEach(function (x) {
      b.cylinder({ r: 0.1, h: 0.42, seg: 6, at: [x, 0.84, -1.48], rot: [PI / 2, 0, 0], color: METAL, caps: false });
      b.cylinder({ rBottom: 0.1, rTop: 0.15, h: 0.12, seg: 6, at: [x, 0.84, -1.72], rot: [-PI / 2, 0, 0], color: METAL });
    });
    if (st.spoiler) {
      /* a low spoiler: it sits under the driver's shoulders in the chase view, not across them */
      b.box({ size: [0.08, 0.2, 0.12], at: [0.42, 1.02, -1.38], color: DARK });
      b.box({ size: [0.08, 0.2, 0.12], at: [-0.42, 1.02, -1.38], color: DARK });
      b.box({ size: [1.5, 0.08, 0.36], at: [0, 1.12, -1.42], rot: [0.12, 0, 0], color: paint });
    }
  }
  function wheelMesh(G, racer) { return wheelBuilder(G, racer).build({ name: 'wheel-' + (racer ? racer.id : 'x') }); }
  function wheelBuilder(G, racer) {
    var b = G.builder(), st = (racer && KART_STYLE[racer.id]) || {};
    var hub = (racer && (st.trim || racer.colors.accent)) || GOLD;
    /* fat rounded tyre: a lathe around Y turned onto the X axle */
    b.lathe({ profile: [[0.2, -0.22], [0.31, -0.22], [0.38, -0.15], [0.38, 0.15], [0.31, 0.22], [0.2, 0.22]], seg: 14, rot: [0, 0, PI / 2], color: DARK });
    b.cylinder({ r: 0.21, h: 0.4, seg: 10, rot: [0, 0, PI / 2], color: hub });
    b.cylinder({ r: 0.08, h: 0.46, seg: 8, rot: [0, 0, PI / 2], color: WHITE, outline: false });
    b.box({ size: [0.44, 0.07, 0.3], color: shade(hub, 0.7), outline: false });   /* spoke: shows the spin */
    return b;
  }

  /* ------------------------------------------------------------ the seated driver (body mesh) */
  var TORSO = [0, 1.12, -0.32];
  var HEAD_AT = [0, 1.98, -0.26];
  /* torso + two arms. o = {cloth, fur (hands), w (width), h, cheer, sleeve, hand, belly} */
  function seated(b, o) {
    var w = o.w || 1, tr = [0.42 * w, 0.42 * (o.h || 1), 0.34 * w];
    b.ellipsoid({ radii: tr, seg: 10, rings: 7, at: TORSO, color: o.cloth });
    if (o.belly) b.ellipsoid({ radii: [tr[0] * 0.66, tr[1] * 0.7, 0.12], seg: 8, rings: 5, at: [0, TORSO[1] - 0.04, TORSO[2] + tr[2] - 0.06], color: o.belly, outline: false });
    var sl = o.sleeve || o.cloth, hand = o.hand || o.fur;
    [1, -1].forEach(function (s) {
      var sh = [s * 0.36 * w, 1.34, -0.3];
      var hd = o.cheer ? [s * 0.66, 2.62, -0.22] : [s * 0.22, 1.08, 0.24];
      var el = o.cheer ? [s * 0.6, 1.9, -0.28] : [s * 0.42, 1.12, -0.02];
      limb(b, sh, el, 0.12 * (o.arm || 1), sl);
      limb(b, el, hd, 0.11 * (o.arm || 1), sl);
      b.sphere({ r: 0.13 * (o.arm || 1), seg: 8, rings: 6, at: hd, color: hand });
    });
  }

  /* ------------------------------------------------------------ the cast
   * Every racer is designed to be told apart FROM BEHIND (the chase camera
   * shows your own racer's back for the whole race) and from three-quarters
   * behind, as well as from the front (portraits). Each cast entry has
   *   body(b, racer, cheer)  torso, arms, neck wear (merged with the chassis)
   *   head(b, racer)         built around the head centre, +Z = the face
   *   flap (optional)        one loose part that flutters with speed (scarf
   *                          tails, cape, ghost hem, tail): {at: pivot on the
   *                          kart, lift0 (rest), liftK (more at top speed),
   *                          amp, freq (flutter), sway, add(b, racer)} built
   *                          around the pivot, hanging toward -Z / -Y; +lift
   *                          blows it back and up.                          */
  var CAST = {};

  /* polka dots (or spots) on the top side (+Y) of a rotated, flattened ellipsoid */
  function dotsOnTop(b, cc, rot, rad, pts, color, size) {
    var M = M4.fromTRS(M4.create(), cc, rot, 1);
    pts.forEach(function (q) {
      var x = q[0], z = q[1], u = 1 - (x * x) / (rad[0] * rad[0]) - (z * z) / (rad[2] * rad[2]);
      if (u <= 0.02) return;
      var lp = [x, rad[1] * Math.sqrt(u), z], ln = norm([x / (rad[0] * rad[0]), lp[1] / (rad[1] * rad[1]), z / (rad[2] * rad[2])]);
      var wp = M4.transformPoint([0, 0, 0], M, lp), wn = M4.transformDir([0, 0, 0], M, ln);
      decal(b, { p: wp, n: norm(wn) }, size, size, color, 0, 0.004);
    });
  }
  /* a flattened cloth strip: segments [centre, rot, radii] with dots on top */
  function cloth(b, segs, color, dots, dotColor, dotSize) {
    segs.forEach(function (s) {
      b.ellipsoid({ radii: s[2], seg: 8, rings: 5, mat: M4.fromTRS(M4.create(), s[0], s[1], 1), color: color });
      if (dots) {
        dotsOnTop(b, s[0], s[1], s[2], dots(s[2]), dotColor, dotSize);
        /* and the underside (a fluttering ribbon shows both faces) */
        dotsOnTop(b, s[0], [s[1][0], s[1][1], s[1][2] + PI], s[2], dots(s[2]).map(function (q) { return [-q[0], q[1] + 0.07]; }), dotColor, dotSize);
      }
    });
  }
  /* ============================== CAPY: capybara, aviator goggles, red polka-dot scarf, blue track jacket
   * BACK VIEW: a flat-topped brown LOAF of a head (not a ball), tiny round ears
   * set wide on the back corners, the brass goggles poking up on the forehead,
   * the leather goggle strap round the back of the head with a gold buckle,
   * a red polka-dot scarf knot and two long tails streaming behind. */
  var CAPY_FUR = hex('#d29452'), CAPY_DK = hex('#a86c38');
  CAST.capy = {
    body: function (b, r, cheer) {
      var blue = hex('#2f6fd1'), red = hex('#e23b3b');
      seated(b, { cloth: blue, fur: CAPY_FUR, cheer: cheer, w: 1.05 });
      /* white track-jacket stripes: down the front and over each shoulder/back */
      var TR = [0.44, 0.42, 0.36];
      decal(b, surf(TORSO, TR, [0.0, 0.1, 1]), 0.04, 0.3, WHITE, 0, 0.01);
      [1, -1].forEach(function (s) {
        decal(b, surf(TORSO, TR, [s * 0.45, 0.0, 1]), 0.035, 0.26, WHITE, 0, 0.01);
        /* two white stripes running down the back on each side, like the jacket in the art */
        decal(b, surf(TORSO, TR, [s * 0.55, 0.25, -0.8]), 0.05, 0.3, WHITE, 0, 0.012);
        decal(b, surf(TORSO, TR, [s * 0.38, 0.25, -0.92]), 0.035, 0.3, WHITE, 0, 0.012);
      });
      /* red scarf round the neck with white polka dots */
      var C = [0, 1.5, -0.3], RR = 0.33, rr = 0.13;
      b.torus({ R: RR, r: rr, seg: 12, tube: 5, at: C, color: red });
      for (var i = 0; i < 10; i++) {
        var th = i / 10 * TAU + 0.3, ph = (i % 2 ? 0.7 : -0.2);
        var n = [Math.cos(ph) * Math.sin(th), Math.sin(ph), Math.cos(ph) * Math.cos(th)];
        var p = [C[0] + (RR + rr * Math.cos(ph)) * Math.sin(th), C[1] + rr * Math.sin(ph), C[2] + (RR + rr * Math.cos(ph)) * Math.cos(th)];
        decal(b, { p: p, n: n }, 0.045, 0.045, WHITE, 0, 0.004);
      }
      /* the big knot at the back of the neck */
      b.sphere({ r: 0.15, seg: 8, rings: 6, at: [-0.14, 1.5, -0.64], color: red });
      decal(b, surf([-0.14, 1.5, -0.64], [0.15, 0.15, 0.15], [-0.2, 0.5, -1]), 0.045, 0.045, WHITE, 0, 0.004);
    },
    head: function (b) {
      var fur = CAPY_FUR, nose = hex('#6e4226');
      /* the loaf: a long, blunt, flat-topped block of a head */
      b.roundBox({ size: [0.96, 0.66, 0.9], r: 0.27, seg: 2, at: [0, 0.0, -0.12], color: fur });
      /* the big blunt snout, a little narrower and lower: the head is a long loaf in profile */
      b.roundBox({ size: [0.74, 0.6, 0.74], r: 0.27, seg: 2, at: [0, -0.07, 0.4], color: fur });
      decal(b, { p: [0, 0.0, 0.772], n: [0, 0, 1] }, 0.24, 0.15, CAPY_DK, 0, 0.004);
      bump(b, { p: [0.09, 0.01, 0.77], n: [0, 0, 1] }, 0.045, INK, 0.5, { outline: false });
      bump(b, { p: [-0.09, 0.01, 0.77], n: [0, 0, 1] }, 0.045, INK, 0.5, { outline: false });
      b.box({ size: [0.16, 0.03, 0.03], at: [0, -0.2, 0.77], color: nose, outline: false });
      /* eyes on the sides near the top of the loaf, blush on the snout */
      [1, -1].forEach(function (s) {
        eye(b, { p: [s * 0.41, 0.15, 0.18], n: norm([s * 1, 0.25, 0.5]) }, 0.08);
        decal(b, { p: [s * 0.36, -0.18, 0.5], n: norm([s * 1, -0.1, 0.4]) }, 0.08, 0.055, BLUSH, 0, 0.006);
        /* tiny round ears, low on the back corners of the loaf, facing sideways */
        var ec = [s * 0.42, 0.27, -0.44];
        b.ellipsoid({ radii: [0.09, 0.1, 0.06], seg: 8, rings: 5, at: ec, rot: [0, s * 1.0, -s * 0.2], color: fur });
        decal(b, { p: [ec[0] + s * 0.05, ec[1], ec[2] + 0.03], n: norm([s * 1, 0.1, 0.7]) }, 0.065, 0.07, CAPY_DK, 0, 0.004);
      });
      /* aviator goggles pushed up on the forehead: two brass rims that poke up over the flat top */
      var strap = hex('#4f321f'), rim = hex('#d8a04a'), lens = hex('#5a7392');
      [0.2, -0.2].forEach(function (x) {
        var n = norm([x * 1.5, 1, 0.3]), p = [x, 0.38, 0.02];
        b.cylinder({ r: 0.16, h: 0.13, seg: 10, mat: basis(n, 0, p), color: rim });
        b.disc({ r: 0.12, seg: 10, mat: basis(n, 0, add3(p, n, 0.066)), color: lens, outline: false });
        b.sphere({ r: 0.04, seg: 6, rings: 4, at: add3(add3(p, n, 0.075), [x > 0 ? -1 : 1, 0, 0.6], 0.04), color: WHITE, outline: false });
      });
      b.box({ size: [0.12, 0.06, 0.06], at: [0, 0.43, 0.05], color: rim });
      /* the leather strap runs round the back of the head, low at the back, with a gold buckle */
      b.torus({ R: 0.5, r: 0.045, seg: 14, tube: 4, at: [0, 0.24, -0.1], rot: [-0.16, 0, 0], scale: [0.95, 1, 1.0], color: strap });
      b.roundBox({ size: [0.18, 0.13, 0.06], r: 0.02, seg: 1, at: [0, 0.11, -0.6], rot: [-0.22, 0, 0], color: GOLD });
      b.box({ size: [0.09, 0.05, 0.03], at: [0, 0.11, -0.63], rot: [-0.22, 0, 0], color: strap, outline: false });
    },
    /* two long red polka-dot scarf tails streaming back from the knot */
    flap: { at: [-0.16, 1.52, -0.68], lift0: 0.12, liftK: 0.3, amp: 0.2, freq: 10, sway: 0.22,
      add: function (b) {
        var red = hex('#e23b3b');
        var dots = function (rad) { return [[0, -rad[2] * 0.55], [rad[0] * 0.3, 0], [-rad[0] * 0.3, rad[2] * 0.5], [0, rad[2] * 0.05 - 0.02]]; };
        cloth(b, [
          [[-0.14, 0.04, -0.22], [-0.1, -0.75, -0.7], [0.17, 0.05, 0.3]],
          [[-0.52, 0.1, -0.5], [-0.25, -0.9, -0.95], [0.16, 0.045, 0.27]],
          [[-0.08, -0.12, -0.26], [0.15, -0.5, -0.55], [0.16, 0.05, 0.28]],
          [[-0.36, -0.2, -0.64], [0.3, -0.62, -0.8], [0.15, 0.045, 0.24]]
        ], red, dots, WHITE, 0.055);
      } }
  };

  /* ============================== SPARKLE: white unicorn, tall gold spiral horn, thick rainbow mane
   * BACK VIEW: the horn clears the top of the head by a mile; a fat rainbow
   * mane runs from the forehead over the top and down the back of the head
   * (red at the top, purple at the nape), with locks swept to one side;
   * a rainbow tail flicks behind the seat. */
  CAST.sparkle = {
    body: function (b, r, cheer) {
      var white = hex('#fdfaff'), pink = hex('#ff7ac8');
      seated(b, { cloth: pink, fur: white, hand: hex('#c9b2f0'), cheer: cheer, w: 0.95 });
      decal(b, surf(TORSO, [0.4, 0.42, 0.33], [0, 0.15, 1]), 0.1, 0.1, GOLD, 0, 0.01);   /* star badge */
      /* white neck; the mane carries on down the back of the neck in purple and blue */
      b.ellipsoid({ radii: [0.22, 0.26, 0.22], seg: 8, rings: 5, at: [0, 1.52, -0.28], color: white });
      var mane = r.mane || [hex('#ff5a5a'), hex('#ffa53a'), hex('#ffe04a'), hex('#5ad66b'), hex('#4aa8ff'), hex('#a46bff')];
      b.ellipsoid({ radii: [0.2, 0.13, 0.22], seg: 8, rings: 5, mat: basis([0, 0.3, -1], 0, [-0.03, 1.58, -0.5]), color: mane[5] });
      b.ellipsoid({ radii: [0.17, 0.12, 0.2], seg: 8, rings: 5, mat: basis([0, 0.1, -1], 0, [0.04, 1.4, -0.56]), color: mane[4] });
    },
    head: function (b, r) {
      var white = hex('#fdfaff'), muz = hex('#fbe0ec'), C = [0, 0, 0], HR = [0.46, 0.45, 0.47];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: white });
      b.ellipsoid({ radii: [0.32, 0.27, 0.32], seg: 10, rings: 7, at: [0, -0.15, 0.34], color: muz });
      bump(b, { p: [0.11, -0.1, 0.64], n: [0, 0, 1] }, 0.04, hex('#c98bb0'), 0.5, { outline: false });
      bump(b, { p: [-0.11, -0.1, 0.64], n: [0, 0, 1] }, 0.04, hex('#c98bb0'), 0.5, { outline: false });
      eye(b, surf(C, HR, [0.45, 0.12, 0.88]), 0.1, { color: hex('#3a2150') });
      eye(b, surf(C, HR, [-0.45, 0.12, 0.88]), 0.1, { color: hex('#3a2150') });
      [1, -1].forEach(function (s) {
        var e = surf(C, HR, [s * 0.7, 0.32, 0.65]);
        b.box({ size: [0.03, 0.1, 0.03], at: add3(e.p, e.n, 0.03), rot: [0, 0, -s * 0.6], color: INK, outline: false });
        decal(b, surf(C, HR, [s * 0.66, -0.2, 0.72]), 0.08, 0.05, BLUSH, 0, 0.006);
        /* pointy ears, standing up either side of the horn */
        b.cone({ r: 0.12, h: 0.34, seg: 8, at: [s * 0.27, 0.47, -0.1], rot: [-0.1, 0, -s * 0.35], scale: [1, 1, 0.7], color: white });
        b.cone({ r: 0.065, h: 0.2, seg: 6, at: [s * 0.27, 0.45, -0.05], rot: [-0.1, 0, -s * 0.35], color: PINK_IN, outline: false });
      });
      /* the tall golden spiral horn: it clears the head even from straight behind */
      var prof = [[0, 0]], k;
      for (k = 0; k <= 10; k++) { var y = k / 10 * 0.69, rad = 0.13 * (1 - k / 10.6); prof.push([rad * (k % 2 ? 0.8 : 1), y]); }
      prof.push([0, 0.73]);
      b.lathe({ profile: prof, seg: 8, at: [0, 0.33, 0.17], rot: [0.26, 0, 0],
        colorFn: function (p) { return Math.floor(p[1] / 0.069) % 2 ? GOLD2 : GOLD; } });
      /* the rainbow mane: fat locks along the middle from the forehead down to the nape */
      var mane = r.mane;
      for (var i = 0; i < 6; i++) {
        var th = -0.25 + i * 0.47, n = [0, Math.cos(th), -Math.sin(th)];
        var x = (i % 2 ? -1 : 1) * 0.03 - 0.03;
        b.ellipsoid({ radii: [0.24, 0.14, 0.27], seg: 8, rings: 5, mat: basis(n, 0, [x, n[1] * 0.45, n[2] * 0.45 - 0.02]), color: mane[i] });
      }
      /* forelock by the horn + two long locks swept down the left side, like the art */
      b.ellipsoid({ radii: [0.15, 0.1, 0.24], seg: 8, rings: 5, mat: basis([0.5, 0.75, 0.4], 0.6, [0.17, 0.36, 0.2]), color: mane[0] });
      b.ellipsoid({ radii: [0.12, 0.3, 0.14], seg: 8, rings: 5, at: [-0.39, -0.02, -0.2], rot: [0.3, 0, 0.25], color: mane[1] });
      b.ellipsoid({ radii: [0.11, 0.26, 0.13], seg: 8, rings: 5, at: [-0.36, -0.12, -0.38], rot: [0.5, 0, 0.2], color: mane[3] });
    },
    /* the rainbow tail flicking up behind the seat */
    flap: { at: [0.26, 0.98, -0.95], lift0: 0.1, liftK: 0.25, amp: 0.15, freq: 7, sway: 0.3,
      add: function (b, r) {
        var mane = r.mane;
        for (var j = 0; j < 3; j++) {
          var ta = -0.55 + j * 0.5;
          b.ellipsoid({ radii: [0.12, 0.36, 0.12], seg: 8, rings: 5, at: [Math.sin(ta) * 0.22, 0.26 + Math.cos(ta) * 0.1, -0.14], rot: [-0.45, 0, -ta * 0.9], color: mane[j * 2] });
        }
      } }
  };

  /* ============================== COIN CAT: orange tabby, green eyes, red collar with a gold heart tag
   * BACK VIEW: two tall pointed ears, bold tabby stripes across the back of
   * the head, cheek tufts, the red collar, a striped tail swaying up behind. */
  CAST.coincat = {
    body: function (b, r, cheer) {
      var orange = hex('#f59a38'), cream = hex('#fde2b0'), red = hex('#d8342f'), dk = hex('#c25e17');
      seated(b, { cloth: orange, fur: orange, hand: cream, belly: cream, cheer: cheer, w: 0.95 });
      /* tabby stripes across the back */
      for (var i = 0; i < 4; i++) decal(b, surf(TORSO, [0.4, 0.42, 0.33], [0, 0.55 - i * 0.28, -1]), 0.3, 0.06, dk, 0, 0.012);
      [1, -1].forEach(function (s) { decal(b, surf(TORSO, [0.4, 0.42, 0.33], [s * 0.8, 0.2, -0.6]), 0.05, 0.2, dk, 0, 0.012); });
      /* red collar + gold heart tag */
      b.torus({ R: 0.29, r: 0.075, seg: 12, tube: 4, at: [0, 1.49, -0.3], color: red });
      var hc = [0, 1.36, 0.0];
      b.sphere({ r: 0.065, seg: 8, rings: 5, at: [0.05, hc[1] + 0.03, hc[2]], color: GOLD });
      b.sphere({ r: 0.065, seg: 8, rings: 5, at: [-0.05, hc[1] + 0.03, hc[2]], color: GOLD });
      b.cone({ r: 0.09, h: 0.12, seg: 8, at: [0, hc[1] - 0.05, hc[2]], rot: [PI, 0, 0], color: GOLD });
    },
    head: function (b) {
      var orange = hex('#f59a38'), cream = hex('#fde2b0'), dk = hex('#c25e17'), C = [0, 0, 0], HR = [0.5, 0.45, 0.47];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: orange });
      /* cheek puffs, chin, pink nose */
      b.ellipsoid({ radii: [0.17, 0.13, 0.14], seg: 8, rings: 5, at: [0.11, -0.17, 0.38], color: cream });
      b.ellipsoid({ radii: [0.17, 0.13, 0.14], seg: 8, rings: 5, at: [-0.11, -0.17, 0.38], color: cream });
      b.ellipsoid({ radii: [0.12, 0.08, 0.1], seg: 8, rings: 5, at: [0, -0.27, 0.34], color: cream });
      b.ellipsoid({ radii: [0.07, 0.05, 0.05], seg: 8, rings: 5, at: [0, -0.08, 0.5], color: hex('#ff7f9a') });
      eye(b, surf(C, HR, [0.42, 0.14, 0.9]), 0.11, { iris: hex('#4cc25a') });
      eye(b, surf(C, HR, [-0.42, 0.14, 0.9]), 0.11, { iris: hex('#4cc25a') });
      /* forehead 'M' */
      [-0.18, 0, 0.18].forEach(function (x) { decal(b, surf(C, HR, [x, 0.75, 0.62]), 0.035, 0.12, dk, 0, 0.006); });
      /* bold tabby stripes across the top and back of the head */
      [[0.95, 0.05], [0.55, -0.55], [0.15, -0.95], [-0.25, -1]].forEach(function (e, j) {
        [-0.5, 0, 0.5].forEach(function (a) {
          var d = [Math.sin(a) * 0.9, e[0], e[1] * Math.cos(a) - 0.05], s = surf(C, HR, d);
          decal(b, s, j === 0 ? 0.06 : 0.17, j === 0 ? 0.15 : 0.055, dk, a * 0.5, 0.007);
        });
      });
      [1, -1].forEach(function (s) {
        decal(b, surf(C, HR, [s, 0.15, 0.1]), 0.04, 0.14, dk, 0.3, 0.006);
        /* tall pointed ears with pink insides */
        b.cone({ r: 0.2, h: 0.44, seg: 8, at: [s * 0.28, 0.47, -0.06], rot: [-0.08, 0, -s * 0.34], scale: [1, 1, 0.55], color: orange });
        b.cone({ r: 0.11, h: 0.26, seg: 6, at: [s * 0.28, 0.44, 0.01], rot: [-0.08, 0, -s * 0.34], scale: [1, 1, 0.4], color: PINK_IN, outline: false });
        /* cheek tufts sticking out sideways: the cat outline from behind */
        b.cone({ r: 0.09, h: 0.22, seg: 6, at: [s * 0.5, -0.16, 0.02], rot: [0, 0, s * 1.9], scale: [1, 1, 0.6], color: orange });
        for (var w = 0; w < 2; w++) b.box({ size: [0.3, 0.018, 0.018], at: [s * 0.36, -0.14 - w * 0.06, 0.4], rot: [0, -s * 0.3, s * (0.12 - w * 0.2)], color: WHITE, outline: false });
      });
    },
    /* the striped tail curling up behind the seat, swaying */
    flap: { at: [0.18, 0.84, -0.94], lift0: 0, liftK: 0.12, amp: 0.08, freq: 5, sway: 0.4,
      add: function (b) {
        var orange = hex('#f59a38'), cream = hex('#fde2b0'), dk = hex('#c25e17');
        var pts = [[0, 0, 0], [0.12, 0.24, -0.16], [0.18, 0.52, -0.24], [0.16, 0.8, -0.2], [0.06, 0.98, -0.1], [-0.08, 1.02, -0.02]];
        for (var j = 0; j < pts.length - 1; j++) limb(b, pts[j], pts[j + 1], 0.1, j % 2 ? dk : orange, { seg: 8 });
        b.sphere({ r: 0.12, seg: 8, rings: 6, at: pts[pts.length - 1], color: cream });
      } }
  };

  /* ============================== MOMO: a paler, ROUNDER capybara in blue denim overalls
   * BACK VIEW: a big round pale head (round, where Capy is a loaf), and the
   * denim back of the overalls: crossed straps and a big stitched back pocket. */
  CAST.momo = {
    body: function (b, r, cheer) {
      var sand = hex('#ecc993'), denim = hex('#3d6db5'), dden = hex('#2c548f'), lden = hex('#5b8ad0'), stitch = hex('#ffcf4a');
      seated(b, { cloth: sand, fur: sand, sleeve: sand, cheer: cheer, w: 1.18, h: 1.04 });
      /* overalls: the denim comes up the back to the shoulder blades */
      var OV = [0, 1.06, -0.32], OR = [0.535, 0.42, 0.43];
      b.ellipsoid({ radii: OR, seg: 12, rings: 7, at: OV, color: denim });
      b.roundBox({ size: [0.48, 0.34, 0.12], r: 0.05, seg: 1, at: [0, 1.22, 0.04], rot: [-0.15, 0, 0], color: denim });
      b.box({ size: [0.22, 0.14, 0.02], at: [0, 1.2, 0.11], rot: [-0.15, 0, 0], color: dden, outline: false });
      /* the big back pocket, lighter denim, yellow stitches */
      var ps = surf(OV, OR, [0, 0.42, -1]), pc = add3(ps.p, ps.n, 0.015);
      b.roundBox({ size: [0.36, 0.05, 0.3], r: 0.024, seg: 1, mat: basis([0, 0, -1], 0, pc), color: lden });
      b.box({ size: [0.36, 0.025, 0.02], at: add3(pc, [0, 1, 0], 0.1), color: stitch, outline: false });
      b.box({ size: [0.025, 0.24, 0.02], at: add3(add3(pc, [1, 0, 0], 0.15), [0, 0, -1], 0.03), color: stitch, outline: false });
      b.box({ size: [0.025, 0.24, 0.02], at: add3(add3(pc, [1, 0, 0], -0.15), [0, 0, -1], 0.03), color: stitch, outline: false });
      b.box({ size: [0.3, 0.025, 0.02], at: add3(add3(pc, [0, 1, 0], -0.13), [0, 0, -1], 0.03), color: stitch, outline: false });
      /* crossed straps on the back, over the shoulders, to the bib's gold buttons */
      var TRs = [0.42 * 1.18 + 0.03, 0.42 * 1.04 + 0.03, 0.34 * 1.18 + 0.03];
      [1, -1].forEach(function (s) {
        var a = surf(TORSO, TRs, [s * 0.55, 0.62, -1]).p, m = surf(TORSO, TRs, [0, 0.85, -1]).p, c = surf(TORSO, TRs, [-s * 0.5, 1.3, -0.55]).p;
        limb(b, a, m, 0.055, dden, { outline: false });
        limb(b, m, c, 0.055, dden, { outline: false });
        limb(b, c, [-s * 0.2, 1.4, 0.02], 0.055, dden, { outline: false });
        b.sphere({ r: 0.055, seg: 8, rings: 5, at: [s * 0.18, 1.36, 0.06], color: GOLD });
      });
    },
    head: function (b) {
      var sand = hex('#ecc993'), muz = hex('#d8a96c'), C = [0, 0.04, -0.04], HR = [0.58, 0.53, 0.53];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: sand });
      /* broad chubby snout */
      b.roundBox({ size: [0.62, 0.44, 0.6], r: 0.21, seg: 2, at: [0, -0.14, 0.4], color: muz });
      bump(b, { p: [0.09, -0.05, 0.7], n: [0, 0, 1] }, 0.04, INK, 0.5, { outline: false });
      bump(b, { p: [-0.09, -0.05, 0.7], n: [0, 0, 1] }, 0.04, INK, 0.5, { outline: false });
      b.torus({ R: 0.07, r: 0.016, seg: 10, tube: 4, at: [0, -0.2, 0.7], rot: [PI / 2 - 0.25, 0, 0], scale: [1, 1, 0.55], color: INK, outline: false });
      /* closed happy eyes (^ ^), big rosy cheeks, little round ears on top */
      [1, -1].forEach(function (s) {
        var e = surf(C, HR, [s * 0.42, 0.22, 0.88]), p = add3(e.p, e.n, 0.01);
        limb(b, add3(p, [1, 0, 0], -0.075), add3(p, [0, 1, 0], 0.045), 0.022, INK, { outline: false, seg: 5 });
        limb(b, add3(p, [0, 1, 0], 0.045), add3(p, [1, 0, 0], 0.075), 0.022, INK, { outline: false, seg: 5 });
        decal(b, surf(C, HR, [s * 0.64, -0.12, 0.76]), 0.11, 0.08, BLUSH, 0, 0.006);
        b.ellipsoid({ radii: [0.11, 0.11, 0.07], seg: 8, rings: 5, at: [s * 0.42, 0.42, -0.14], rot: [0, 0, -s * 0.4], color: sand });
        b.ellipsoid({ radii: [0.06, 0.06, 0.045], seg: 8, rings: 5, at: [s * 0.42, 0.42, -0.1], rot: [0, 0, -s * 0.4], color: muz, outline: false });
      });
    }
  };

  /* cheetah helpers shared by Dash and Boss */
  var CHEETAH = hex('#f2b640'), SPOT = hex('#4a2a12'), CCREAM = hex('#fff0cf');
  function spotsOn(b, C, HR, dirs, size) {
    dirs.forEach(function (d, i) { decal(b, surf(C, HR, d), size * (0.8 + (i % 3) * 0.2), size * (0.9 + (i % 2) * 0.25), SPOT, i, 0.006); });
  }
  function cheetahHead(b, o) {
    var C = [0, 0, 0], k = o.k || 1, HR = [0.47 * k, 0.42 * k, 0.45 * k], amber = hex('#e8a317');
    b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: CHEETAH });
    [1, -1].forEach(function (s) {
      b.ellipsoid({ radii: [0.15 * k, 0.12 * k, 0.13 * k], seg: 8, rings: 4, at: [s * 0.1 * k, -0.15 * k, 0.36 * k], color: CCREAM });
      decal(b, surf([s * 0.1 * k, -0.15 * k, 0.36 * k], [0.15 * k, 0.12 * k, 0.13 * k], [s * 0.6, 0.2, 0.8]), 0.016, 0.016, SPOT, 0, 0.004);
      decal(b, surf([s * 0.1 * k, -0.15 * k, 0.36 * k], [0.15 * k, 0.12 * k, 0.13 * k], [s * 0.8, -0.1, 0.6]), 0.016, 0.016, SPOT, 0, 0.004);
    });
    b.ellipsoid({ radii: [0.1 * k, 0.07 * k, 0.08 * k], seg: 8, rings: 5, at: [0, -0.25 * k, 0.33 * k], color: CCREAM });
    b.ellipsoid({ radii: [0.085 * k, 0.055 * k, 0.05 * k], seg: 8, rings: 5, at: [0, -0.07 * k, 0.47 * k], color: INK, outline: false });
    eye(b, surf(C, HR, [0.42, 0.18, 0.88]), 0.1 * k, o.lid ? { lid: CHEETAH, iris: amber } : { iris: amber });
    eye(b, surf(C, HR, [-0.42, 0.18, 0.88]), 0.1 * k, o.lid ? { lid: CHEETAH, iris: amber } : { iris: amber });
    [1, -1].forEach(function (s) {
      limb(b, [s * 0.15 * k, 0.06 * k, 0.43 * k], [s * 0.25 * k, -0.15 * k, 0.4 * k], 0.026 * k, INK, { outline: false, seg: 5 });
      var bs = surf(C, HR, [s * 0.4, 0.5, 0.78]);
      b.box({ size: [0.2 * k, 0.055, 0.05], at: add3(bs.p, bs.n, 0.02), rot: [-0.4, s * 0.35, -s * (o.brow || 0.35)], color: SPOT, outline: false });
      /* small round ears set wide; black backs with a white dot (seen from behind) */
      var ec = [s * 0.34 * k, 0.33 * k, -0.12 * k];
      b.ellipsoid({ radii: [0.12 * k, 0.12 * k, 0.05 * k], seg: 8, rings: 4, at: ec, rot: [0, s * 0.3, -s * 0.45], color: CHEETAH });
      b.ellipsoid({ radii: [0.07 * k, 0.07 * k, 0.03 * k], seg: 6, rings: 3, at: [ec[0] - s * 0.005, ec[1] - 0.005, ec[2] + 0.04 * k], rot: [0, s * 0.3, -s * 0.45], color: CCREAM, outline: false });
      var bk = { p: [ec[0] - s * 0.015 * k, ec[1], ec[2] - 0.05 * k], n: norm([-s * 0.3, 0, -1]) };
      decal(b, bk, 0.1 * k, 0.1 * k, INK, 0, 0.004);
      decal(b, bk, 0.035 * k, 0.035 * k, WHITE, 0, 0.008);
    });
    /* lots of bold spots, most of them on the top and back (that is what the chase camera sees) */
    /* o.crowned: the crown covers the crown-of-head spots, so they are left out */
    var dirs = (o.crowned ? [] : [[0.2, 0.9, 0.25], [-0.3, 0.85, -0.05], [0.05, 0.95, 0.55]]).concat([[0.85, 0.35, 0.1], [-0.85, 0.35, 0.05], [0.9, -0.1, -0.1], [-0.9, -0.1, -0.1]]);
    for (var i = 0; i < 14; i++) {
      var a = PI + (i % 5 - 2) * 0.42 + (i >= 5 && i < 10 ? 0.21 : 0), el = i < 5 ? 0.62 : i < 10 ? 0.12 : -0.38;
      dirs.push([Math.sin(a), el, Math.cos(a)]);
    }
    spotsOn(b, C, HR, dirs, (o.spot || 0.085) * k);
  }
  function cheetahTail(b, x) {
    var pts = [[x, 0.78, -0.95], [x + 0.14, 1.02, -1.16], [x + 0.2, 1.3, -1.24], [x + 0.14, 1.56, -1.2], [x, 1.72, -1.08]];
    for (var j = 0; j < pts.length - 1; j++) limb(b, pts[j], pts[j + 1], 0.1, j >= 2 && j % 2 === 0 ? SPOT : CHEETAH, { seg: 8 });
    b.sphere({ r: 0.11, seg: 8, rings: 6, at: pts[pts.length - 1], color: SPOT });
  }
  function spottedTorso(b, w) {
    var TR = [0.42 * w, 0.42, 0.34 * w], dirs = [];
    for (var i = 0; i < 12; i++) { var a = PI * 0.62 + i * 0.27; dirs.push([Math.sin(a), 0.55 - (i % 3) * 0.35, Math.cos(a)]); }
    dirs.push([0.95, 0.4, 0.1], [-0.95, 0.4, 0.1], [0.9, -0.2, 0.3], [-0.9, -0.2, 0.3]);
    spotsOn(b, TORSO, TR, dirs, 0.06);
  }

  /* ============================== DASH: cheetah cub, spots, red bandana
   * BACK VIEW: spots all over the back of the head, black ear backs, the red
   * bandana knot with two tails flapping, a spotted tail behind the seat. */
  CAST.dash = {
    body: function (b, r, cheer) {
      var red = hex('#e0302f');
      seated(b, { cloth: CHEETAH, fur: CHEETAH, hand: CCREAM, belly: CCREAM, cheer: cheer, w: 0.95 });
      spottedTorso(b, 0.95);
      b.torus({ R: 0.27, r: 0.08, seg: 12, tube: 4, at: [0, 1.48, -0.3], color: red });
      b.cone({ r: 0.2, h: 0.32, seg: 3, at: [0, 1.3, -0.02], rot: [PI - 0.25, 0, 0], scale: [1, 1, 0.35], color: red });
      b.sphere({ r: 0.12, seg: 8, rings: 5, at: [0, 1.5, -0.6], color: red });
      cheetahTail(b, 0.3);
    },
    head: function (b) { cheetahHead(b, { k: 1, brow: 0.35, spot: 0.09 }); },
    /* the two bandana tails */
    flap: { at: [0, 1.5, -0.66], lift0: 0.05, liftK: 0.35, amp: 0.22, freq: 11, sway: 0.25,
      add: function (b) {
        var red = hex('#e0302f');
        cloth(b, [
          [[0.14, 0.03, -0.28], [0.15, 0.5, 0.6], [0.13, 0.05, 0.34]],
          [[-0.14, -0.05, -0.26], [0.4, -0.5, -0.6], [0.13, 0.05, 0.31]]
        ], red);
      } }
  };

  /* ============================== BOSS: the big boss cheetah, gold crown, red royal cape
   * BACK VIEW: a big gold crown with gems all round, and a red cape with a
   * gold hem draped over the seat back, billowing out at speed. */
  CAST.boss = {
    body: function (b, r, cheer) {
      var red = hex('#c8282e');
      seated(b, { cloth: CHEETAH, fur: CHEETAH, hand: CCREAM, belly: CCREAM, cheer: cheer, w: 1.15, h: 1.06, arm: 1.15 });
      spottedTorso(b, 1.15);
      /* the high royal collar and its gold clasp */
      b.torus({ R: 0.31, r: 0.11, seg: 12, tube: 4, at: [0, 1.52, -0.32], color: red });
      b.ellipsoid({ radii: [0.42, 0.2, 0.08], seg: 10, rings: 5, at: [0, 1.66, -0.6], rot: [-0.5, 0, 0], color: red });
      b.sphere({ r: 0.09, seg: 8, rings: 5, at: [0, 1.44, 0.0], color: GOLD });
      cheetahTail(b, -0.36);
    },
    head: function (b) {
      cheetahHead(b, { k: 1.08, lid: true, brow: 0.5, spot: 0.085, crowned: true });
      /* a big gold crown: red velvet cap, band with gems all round, five points with pearls */
      b.ellipsoid({ radii: [0.3, 0.2, 0.3], seg: 8, rings: 3, at: [0, 0.5, -0.02], color: hex('#c8282e') });
      b.cylinder({ r: 0.34, h: 0.22, seg: 12, at: [0, 0.48, -0.02], color: GOLD, caps: false });
      for (var i = 0; i < 5; i++) {
        var a = i / 5 * TAU;
        var p = [Math.sin(a) * 0.3, 0.7, -0.02 + Math.cos(a) * 0.3];
        b.cone({ r: 0.1, h: 0.28, seg: 5, at: p, color: GOLD });
        b.sphere({ r: 0.055, seg: 4, rings: 3, at: [p[0], p[1] + 0.16, p[2]], color: GOLD2 });
        var g = a + TAU / 10, gn = [Math.sin(g), 0, Math.cos(g)];
        b.disc({ r: 0.06, seg: 6, mat: basis(gn, 0, [gn[0] * 0.345, 0.48, -0.02 + gn[2] * 0.345]), color: i % 2 ? hex('#3d7bff') : hex('#e0213b'), outline: false });
      }
      b.ellipsoid({ radii: [0.075, 0.075, 0.04], seg: 6, rings: 3, at: [0, 0.48, 0.33], color: hex('#e0213b') });
    },
    /* the royal cape: hangs from the shoulders down over the seat back, gold hem */
    flap: { at: [0, 1.55, -0.64], lift0: 0.38, liftK: 0.45, amp: 0.1, freq: 8, sway: 0.12,
      add: function (b) {
        var red = hex('#c8282e'), dred = hex('#97192a');
        b.cylinder({ rTop: 0.4, rBottom: 0.66, h: 0.9, seg: 12, at: [0, -0.45, -0.04], scale: [1, 1, 0.14], color: red });
        b.cylinder({ rTop: 0.66, rBottom: 0.68, h: 0.08, seg: 12, at: [0, -0.92, -0.04], scale: [1, 1, 0.16], color: GOLD });
        [-0.3, 0, 0.3].forEach(function (x) { b.box({ size: [0.04, 0.7, 0.02], at: [x, -0.5, -0.135], rot: [0, 0, -x * 0.35], color: dred, outline: false }); });
      } }
  };

  /* ============================== DOODLE: a friendly white paper ghost with a crayon face
   * BACK VIEW: one smooth white sheet from the top of the head down to a
   * big wavy hem, a sheet tail fluttering behind, a pink crayon heart on the back. */
  CAST.doodle = {
    body: function (b, r, cheer) {
      var paper = hex('#fdfdf6');
      /* the sheet flares from the head down to the seat: no neck, one smooth ghost */
      b.lathe({ profile: [[0, 0.66], [0.62, 0.66], [0.62, 0.66], [0.6, 0.9], [0.56, 1.25], [0.52, 1.55], [0.47, 1.8]], seg: 14, at: [0, 0, -0.3], color: paper });
      /* the wavy hem: scallops all round the seat */
      for (var i = 0; i < 12; i++) {
        var a = i / 12 * TAU;
        if (Math.cos(a) < -0.8) continue;                   /* the back one is the flapping tail */
        b.ellipsoid({ radii: [0.17, 0.14, 0.12], seg: 8, rings: 5, at: [Math.sin(a) * 0.6, 0.68, -0.3 + Math.cos(a) * 0.6], rot: [0, a, 0], color: paper });
      }
      /* stubby sheet arms */
      [1, -1].forEach(function (s) {
        var sh = [s * 0.4, 1.32, -0.28], hd = cheer ? [s * 0.62, 2.55, -0.22] : [s * 0.22, 1.08, 0.24];
        limb(b, sh, hd, 0.14, paper);
        b.sphere({ r: 0.16, seg: 8, rings: 5, at: hd, color: paper });
      });
    },
    head: function (b) {
      var paper = hex('#fdfdf6'), ink = hex('#2b2b3a'), pink = hex('#ff6fa8'), C = [0, 0, 0], HR = [0.56, 0.58, 0.54];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: paper });
      [1, -1].forEach(function (s) {
        var e = surf(C, HR, [s * 0.34, 0.14, 0.93]);
        b.ellipsoid({ radii: [0.08, 0.13, 0.04], seg: 8, rings: 6, mat: basis(e.n, 0, add3(e.p, e.n, -0.008)), color: ink, outline: false });
        b.sphere({ r: 0.028, seg: 6, rings: 4, at: add3(add3(e.p, e.n, 0.03), [0, 1, 0], 0.05), color: WHITE, outline: false });
        decal(b, surf(C, HR, [s * 0.62, -0.16, 0.76]), 0.1, 0.07, hex('#ff9cc5'), 0, 0.006);
      });
      var m = surf(C, HR, [0, -0.3, 0.95]);
      b.ellipsoid({ radii: [0.13, 0.03, 0.1], seg: 10, rings: 5, mat: basis(m.n, 0, add3(m.p, m.n, -0.012)), color: ink, outline: false });
      b.ellipsoid({ radii: [0.065, 0.02, 0.04], seg: 8, rings: 4, mat: basis(m.n, 0, add3(add3(m.p, m.n, 0.006), [0, -1, 0], 0.04)), color: pink, outline: false });
      /* a big pink crayon heart doodled on the back of the head */
      var hs = surf(C, HR, [0, 0.1, -1]), B = basis(hs.n, 0, add3(hs.p, hs.n, 0.006));
      var lp = function (x, z) { return M4.transformPoint([0, 0, 0], B, [x, 0, z]); };
      /* basis: local x = the viewer's right seen from behind, local z = down */
      [-1, 1].forEach(function (s) { b.disc({ r: 0.1, seg: 10, mat: basis(hs.n, 0, lp(s * 0.085, -0.05)), color: pink, outline: false }); });
      b.disc({ r: 0.17, seg: 3, mat: basis(hs.n, PI / 2, lp(0, 0.03)), scale: [1, 1, 0.8], color: pink, outline: false });
      /* a crayon swirl above it */
      decal(b, surf(C, HR, [0.15, 0.55, -0.8]), 0.05, 0.05, hex('#5ab0ff'), 0, 0.006);
      decal(b, surf(C, HR, [-0.2, 0.5, -0.82]), 0.04, 0.04, hex('#ffd23f'), 0, 0.006);
    },
    /* the back of the sheet: drapes over the seat back and ends in a big wavy hem that flutters */
    flap: { at: [0, 1.52, -0.64], lift0: 0.45, liftK: 0.45, amp: 0.18, freq: 7, sway: 0.1,
      add: function (b) {
        var paper = hex('#fdfdf6');
        b.cylinder({ rTop: 0.42, rBottom: 0.6, h: 0.42, seg: 12, at: [0, -0.21, -0.02], scale: [1, 1, 0.16], color: paper });
        for (var i = 0; i < 4; i++) {
          var x = -0.45 + i * 0.3;
          b.ellipsoid({ radii: [0.16, 0.14, 0.09], seg: 8, rings: 5, at: [x, -0.44 + (i % 2) * 0.05, -0.02], color: paper });
        }
      } }
  };

  /* ============================== SQUEAK: grumpy grey mouse in a purple cape
   * BACK VIEW: two HUGE round ears, a tall purple stand-up collar fanning out
   * behind the head, the purple cape over the seat, a long pink tail. */
  CAST.squeak = {
    body: function (b, r, cheer) {
      var grey = hex('#a2a2ae'), purple = hex('#7a3fc2'), lilac = hex('#b58ae6'), pink = hex('#ffb3c6');
      seated(b, { cloth: grey, fur: grey, hand: hex('#c9c9d2'), belly: hex('#c9c9d2'), cheer: cheer, w: 0.86, h: 0.95 });
      /* the tall stand-up collar: a purple fan behind the head */
      b.box({ size: [0.78, 0.46, 0.07], at: [0, 1.7, -0.6], rot: [-0.42, 0, 0], color: purple });
      b.box({ size: [0.66, 0.38, 0.04], at: [0, 1.7, -0.56], rot: [-0.42, 0, 0], color: lilac, outline: false });
      [1, -1].forEach(function (s) {
        b.box({ size: [0.34, 0.42, 0.06], at: [s * 0.48, 1.68, -0.46], rot: [-0.42, s * 0.95, 0], color: purple });
      });
      b.torus({ R: 0.24, r: 0.06, seg: 12, tube: 5, at: [0, 1.46, -0.3], color: purple });
      b.sphere({ r: 0.08, seg: 8, rings: 5, at: [0, 1.4, -0.02], color: GOLD });
      /* long pink tail curling up behind, off to the side of the cape */
      var pts = [[0.3, 0.75, -0.95], [0.5, 0.95, -1.12], [0.56, 1.25, -1.2], [0.48, 1.52, -1.14], [0.32, 1.6, -1.02], [0.24, 1.5, -0.94]];
      for (var j = 0; j < pts.length - 1; j++) limb(b, pts[j], pts[j + 1], 0.05, pink, { seg: 6 });
    },
    head: function (b) {
      var grey = hex('#a2a2ae'), lgrey = hex('#cbcbd5'), pink = hex('#ffb3c6'), C = [0, 0, 0], HR = [0.43, 0.41, 0.44];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: grey });
      b.ellipsoid({ radii: [0.22, 0.19, 0.29], seg: 10, rings: 6, at: [0, -0.1, 0.31], color: lgrey });
      b.sphere({ r: 0.075, seg: 8, rings: 6, at: [0, -0.05, 0.6], color: hex('#ff6f8f') });
      b.box({ size: [0.11, 0.09, 0.03], at: [0, -0.24, 0.56], rot: [0.2, 0, 0], color: WHITE });
      b.box({ size: [0.01, 0.09, 0.035], at: [0, -0.24, 0.56], rot: [0.2, 0, 0], color: hex('#c4c4cf'), outline: false });
      eye(b, surf(C, HR, [0.4, 0.16, 0.9]), 0.085, { color: hex('#4a2380'), lid: grey });
      eye(b, surf(C, HR, [-0.4, 0.16, 0.9]), 0.085, { color: hex('#4a2380'), lid: grey });
      [1, -1].forEach(function (s) {
        var bs = surf(C, HR, [s * 0.36, 0.5, 0.8]);
        b.box({ size: [0.22, 0.06, 0.05], at: add3(bs.p, bs.n, 0.02), rot: [-0.4, s * 0.35, -s * 0.5], color: INK, outline: false });
        /* HUGE round ears: the mouse outline from any side */
        var ec = [s * 0.43, 0.39, -0.08];
        b.ellipsoid({ radii: [0.345, 0.345, 0.075], seg: 14, rings: 6, at: ec, rot: [0, -s * 0.3, -s * 0.2], color: grey });
        b.ellipsoid({ radii: [0.25, 0.25, 0.04], seg: 12, rings: 4, at: [ec[0] - s * 0.01, ec[1], ec[2] + 0.045], rot: [0, -s * 0.3, -s * 0.2], color: pink, outline: false });
        decal(b, { p: [ec[0] + s * 0.02, ec[1], ec[2] - 0.08], n: norm([s * 0.3, 0, -1]) }, 0.225, 0.225, hex('#8c8c99'), 0, 0.006);
        for (var w = 0; w < 2; w++) b.box({ size: [0.28, 0.016, 0.016], at: [s * 0.29, -0.1 - w * 0.05, 0.47], rot: [0, -s * 0.25, s * (0.1 - w * 0.18)], color: INK, outline: false });
      });
    },
    /* the purple cape, hanging from the collar over the seat back */
    flap: { at: [0, 1.5, -0.66], lift0: 0.32, liftK: 0.4, amp: 0.1, freq: 8, sway: 0.12,
      add: function (b) {
        var purple = hex('#7a3fc2'), dp = hex('#4a2380');
        b.cylinder({ rTop: 0.34, rBottom: 0.56, h: 0.82, seg: 12, at: [0, -0.41, -0.04], scale: [1, 1, 0.14], color: purple });
        [-0.22, 0.22].forEach(function (x) { b.box({ size: [0.035, 0.62, 0.02], at: [x, -0.45, -0.12], rot: [0, 0, -x * 0.4], color: dp, outline: false }); });
      } }
  };

  /* ============================== BISCUIT: chestnut pony, cream blaze, black mane, straw hat, green checked neckerchief
   * BACK VIEW: a tall neck rising out of the shoulders (no other racer has a
   * neck) with a short black upright mane down its back, the long head on top
   * (its muzzle juts forward past the head in the three-quarter view), two tall
   * ears poking up through a straw hat with a green ribbon, the neckerchief knot
   * and its two tails at the nape, and a long black tail streaming behind. */
  var PONY = hex('#a5582c'), PONY_DK = hex('#87451f'), PONY_CREAM = hex('#f3e2bf'), MANE_BLK = hex('#26201f'), HOOF = hex('#4a3428');
  var KERCHIEF = hex('#3f9e45'), STRAW = hex('#f2cf6e'), STRAW_DK = hex('#d9ae47');
  /* green-and-white checks, one colour per quad (builder vertices are unwelded, src = vertex index) */
  function checks(a, b2, per) { return function (p, n, src) { return Math.floor(src / (per || 6)) % 2 ? a : b2; }; }
  var NECK_C = [0, 1.6, -0.24], NECK_R = [0.22, 0.38, 0.24], NECK_TILT = 0.3;
  CAST.biscuit = {
    headAt: [0, 2.16, -0.1],
    body: function (b, r, cheer) {
      seated(b, { cloth: PONY, fur: PONY, hand: HOOF, belly: PONY_CREAM, cheer: cheer, w: 0.98 });
      /* the long neck, leaning a little forward, up to the head */
      b.ellipsoid({ radii: NECK_R, seg: 10, rings: 6, at: NECK_C, rot: [NECK_TILT, 0, 0], color: PONY });
      /* the short black upright mane: a brush of tufts along the back of the neck */
      for (var i = 0; i < 6; i++) {
        var u = -0.8 + i * 0.26, ly = u * NECK_R[1];          /* along the neck, local */
        var lz = -Math.sqrt(Math.max(0.02, 1 - u * u)) * NECK_R[2] - 0.02;
        var c = Math.cos(NECK_TILT), s = Math.sin(NECK_TILT);
        var p = [0, NECK_C[1] + ly * c - lz * s, NECK_C[2] + ly * s + lz * c];
        b.ellipsoid({ radii: [0.075, 0.1, 0.13], seg: 6, rings: 4, at: p, rot: [NECK_TILT + 0.5, 0, 0], color: MANE_BLK });
      }
      /* the green-and-white checked neckerchief: a band, a triangle on the chest, a knot + two tails at the nape */
      b.torus({ R: 0.27, r: 0.075, seg: 12, tube: 5, at: [0, 1.44, -0.27], rot: [0.12, 0, 0], color: KERCHIEF, colorFn: checks(KERCHIEF, WHITE) });
      b.cone({ r: 0.24, h: 0.36, seg: 3, at: [0, 1.26, 0.0], rot: [PI - 0.3, 0, 0], scale: [1, 1, 0.3], color: KERCHIEF, colorFn: checks(KERCHIEF, WHITE, 3) });
      b.sphere({ r: 0.1, seg: 8, rings: 5, at: [0, 1.44, -0.56], color: KERCHIEF });
      [1, -1].forEach(function (sd) {
        b.ellipsoid({ radii: [0.1, 0.035, 0.2], seg: 6, rings: 4, at: [sd * 0.12, 1.36, -0.72], rot: [-0.75, sd * 0.45, 0], color: KERCHIEF, colorFn: checks(KERCHIEF, WHITE) });
      });
    },
    head: function (b) {
      /* the skull, set on the neck; the long muzzle juts forward and down */
      var C = [0, 0.04, -0.06], HR = [0.34, 0.36, 0.4];
      b.ellipsoid({ radii: HR, seg: 12, rings: 8, at: C, color: PONY });
      b.ellipsoid({ radii: [0.26, 0.26, 0.38], seg: 10, rings: 6, at: [0, -0.12, 0.34], rot: [0.32, 0, 0], color: PONY });
      /* cream muzzle, nostrils, smile */
      var MC = [0, -0.27, 0.64], MR = [0.25, 0.21, 0.2];
      b.ellipsoid({ radii: MR, seg: 10, rings: 6, at: MC, color: PONY_CREAM });
      [1, -1].forEach(function (sd) { bump(b, surf(MC, MR, [sd * 0.42, 0.35, 0.83]), 0.04, hex('#6b4636'), 0.5, { outline: false }); });
      b.torus({ R: 0.09, r: 0.016, seg: 10, tube: 4, at: [0, -0.37, 0.8], rot: [PI / 2 - 0.5, 0, 0], scale: [1, 1, 0.5], color: INK, outline: false });
      /* the cream blaze down the nose */
      [[0, 0.3, 0.92], [0, 0.0, 1], [0, -0.3, 0.95]].forEach(function (d, i) {
        decal(b, surf(C, HR, d), 0.07, 0.11, PONY_CREAM, 0, 0.006);
        void i;
      });
      /* ...and on along the nose bridge (the muzzle ellipsoid is tilted: place the decals in its own frame) */
      var NM = M4.fromTRS(M4.create(), [0, -0.12, 0.34], [0.32, 0, 0], 1);
      [[0, 1, -0.35], [0, 1, 0.05], [0, 0.9, 0.45]].forEach(function (d) {
        var ls = surf([0, 0, 0], [0.26, 0.26, 0.38], d);
        decal(b, { p: M4.transformPoint([0, 0, 0], NM, ls.p), n: norm(M4.transformDir([0, 0, 0], NM, ls.n)) }, 0.085, 0.14, PONY_CREAM, 0, 0.006);
      });
      /* big friendly eyes on the sides of the face, rosy cheeks */
      [1, -1].forEach(function (sd) {
        eye(b, surf(C, HR, [sd * 0.62, 0.16, 0.78]), 0.095, { color: hex('#2a1810') });
        decal(b, surf([0, -0.12, 0.34], [0.26, 0.26, 0.38], [sd * 0.9, -0.1, 0.3]), 0.07, 0.05, BLUSH, 0, 0.006);
        /* tall pointed ears, poking up through the hat brim */
        b.cone({ r: 0.11, h: 0.5, seg: 8, at: [sd * 0.3, 0.44, -0.12], rot: [-0.12, 0, -sd * 0.3], scale: [1, 1, 0.62], color: PONY });
        b.cone({ r: 0.06, h: 0.32, seg: 6, at: [sd * 0.305, 0.45, -0.085], rot: [-0.12, 0, -sd * 0.3], color: PINK_IN, outline: false });
      });
      /* the black forelock under the brim, and the mane down the back of the head to the neck */
      b.ellipsoid({ radii: [0.12, 0.07, 0.1], seg: 6, rings: 4, at: [0.02, 0.3, 0.24], rot: [0.5, 0, 0.3], color: MANE_BLK });
      b.ellipsoid({ radii: [0.08, 0.16, 0.11], seg: 6, rings: 4, at: [0, 0.18, -0.4], rot: [0.5, 0, 0], color: MANE_BLK });
      b.ellipsoid({ radii: [0.08, 0.13, 0.11], seg: 6, rings: 4, at: [0, -0.06, -0.46], rot: [0.2, 0, 0], color: MANE_BLK });
      /* the straw hat: a wide brim, a round crown, a green ribbon with a bow at the back */
      var hm = M4.fromTRS(M4.create(), [0, 0.36, -0.06], [-0.12, 0, 0.06], 1);
      b.push(hm);
      b.cylinder({ r: 0.46, h: 0.05, seg: 14, at: [0, 0, 0], color: STRAW });
      b.cylinder({ rBottom: 0.2, rTop: 0.18, h: 0.2, seg: 12, at: [0, 0.12, 0], color: STRAW });
      b.ellipsoid({ radii: [0.18, 0.06, 0.18], seg: 10, rings: 3, at: [0, 0.22, 0], color: STRAW_DK });
      b.cylinder({ r: 0.205, h: 0.07, seg: 12, at: [0, 0.06, 0], color: KERCHIEF, caps: false });
      b.ellipsoid({ radii: [0.07, 0.05, 0.04], seg: 6, rings: 4, at: [0.07, 0.07, -0.21], rot: [0, 0, 0.5], color: KERCHIEF });
      b.ellipsoid({ radii: [0.07, 0.05, 0.04], seg: 6, rings: 4, at: [-0.07, 0.07, -0.21], rot: [0, 0, -0.5], color: KERCHIEF });
      b.pop();
    },
    /* the long black tail streaming out behind the seat */
    flap: { at: [0, 0.98, -0.98], lift0: 0.15, liftK: 0.55, amp: 0.16, freq: 8, sway: 0.3,
      add: function (b) {
        var pts = [[0, 0.06, 0.02], [0, 0.0, -0.3], [0, -0.2, -0.56], [0, -0.48, -0.74]];
        [[0, 0.11], [0.09, 0.08], [-0.09, 0.08]].forEach(function (st, j) {
          for (var i = 0; i < pts.length - 1; i++) {
            var a = pts[i], c = pts[i + 1], w = 1 - i * 0.14;
            limb(b, [a[0] + st[0] * i * 0.5, a[1], a[2]], [c[0] + st[0] * (i + 1) * 0.5, c[1] - j * 0.02, c[2]], st[1] * w, MANE_BLK, { seg: 6 });
          }
        });
      } }
  };

  /* ============================== WADDLES: round yellow duckling, wide orange bill, feather tuft, blue sailor collar
   * BACK VIEW: a big round yellow head with a three-feather tuft on top, the
   * wide orange bill showing past both sides of the head, the square navy
   * sailor-collar flap with its white stripe fluttering down the back, a little
   * upturned tail behind the seat. Tiny wings in place of arms: they flap
   * (pose.cheer flickers between the two body meshes) on boosts and hits. */
  var DUCK = hex('#ffd23a'), DUCK_LT = hex('#fff0a0'), DUCK_DK = hex('#f2b21c'), BILL = hex('#ff9a1f'), BILL_DK = hex('#e2701a');
  var NAVY = hex('#2d5fc4');
  CAST.waddles = {
    flapWings: true,
    body: function (b, r, cheer) {
      /* a round fluffy body */
      b.ellipsoid({ radii: [0.47, 0.46, 0.4], seg: 12, rings: 8, at: [0, 1.1, -0.3], color: DUCK });
      b.ellipsoid({ radii: [0.32, 0.32, 0.12], seg: 8, rings: 5, at: [0, 1.05, 0.0], color: DUCK_LT, outline: false });
      /* tiny wings instead of arms: to the wheel, or flung up and out */
      [1, -1].forEach(function (s) {
        var sh = [s * 0.4, 1.3, -0.28], tip = cheer ? [s * 0.82, 2.24, -0.34] : [s * 0.24, 1.1, 0.24];
        var d = [tip[0] - sh[0], tip[1] - sh[1], tip[2] - sh[2]], len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
        var mid = [(sh[0] + tip[0]) / 2, (sh[1] + tip[1]) / 2, (sh[2] + tip[2]) / 2];
        b.ellipsoid({ radii: [0.15, len / 2 + 0.06, 0.07], seg: 8, rings: 5, mat: basis(d, cheer ? 0 : s * 1.2, mid), color: DUCK });
        /* three little feather tips at the end */
        for (var f = -1; f <= 1; f++) {
          var fp = add3(tip, norm(d), 0.04);
          b.ellipsoid({ radii: [0.05, 0.1, 0.04], seg: 6, rings: 4, mat: basis(norm(add3(d, cheer ? [s, 0, 0] : [0, 1, 0], f * 0.6)), 0, add3(fp, cheer ? [s, 0, 0] : [0, 1, 0], f * 0.06)), color: DUCK_DK });
        }
      });
      /* the sailor collar: navy round the neck, a V on the chest with white stripes */
      b.torus({ R: 0.3, r: 0.06, seg: 12, tube: 4, at: [0, 1.5, -0.3], color: NAVY });
      [1, -1].forEach(function (s) {
        b.box({ size: [0.24, 0.3, 0.05], at: [s * 0.15, 1.36, 0.03], rot: [-0.35, 0, s * 0.55], color: NAVY });
        b.box({ size: [0.035, 0.28, 0.02], at: [s * 0.2, 1.37, 0.065], rot: [-0.35, 0, s * 0.55], color: WHITE, outline: false });
      });
      b.sphere({ r: 0.06, seg: 6, rings: 4, at: [0, 1.25, 0.08], color: hex('#e23b3b') });
      /* the little upturned duck tail behind the seat */
      b.cone({ r: 0.16, h: 0.3, seg: 7, at: [0, 0.96, -0.82], rot: [-2.2, 0, 0], scale: [1, 1, 0.5], color: DUCK });
    },
    head: function (b) {
      var C = [0, 0, 0], HR = [0.45, 0.48, 0.46];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: DUCK });
      /* the big flat bill: wider than the head, so it shows past its sides from behind */
      b.ellipsoid({ radii: [0.66, 0.08, 0.36], seg: 12, rings: 5, at: [0, -0.05, 0.42], rot: [0.06, 0, 0], color: BILL });
      b.ellipsoid({ radii: [0.52, 0.06, 0.28], seg: 10, rings: 4, at: [0, -0.17, 0.4], rot: [0.16, 0, 0], color: BILL_DK });
      bump(b, { p: [0.1, 0.0, 0.7], n: [0, 1, 0.2] }, 0.025, hex('#9a4a10'), 0.5, { outline: false });
      bump(b, { p: [-0.1, 0.0, 0.7], n: [0, 1, 0.2] }, 0.025, hex('#9a4a10'), 0.5, { outline: false });
      /* big shiny eyes, rosy cheeks */
      [1, -1].forEach(function (s) {
        eye(b, surf(C, HR, [s * 0.4, 0.28, 0.87]), 0.11);
        decal(b, surf(C, HR, [s * 0.75, -0.05, 0.62]), 0.1, 0.07, BLUSH, 0, 0.006);
      });
      /* the tuft: three feathers fanning up from the top of the head */
      [-1, 0, 1].forEach(function (f) {
        var dir = norm([f * 0.45, 1, -0.15 - Math.abs(f) * 0.1]);
        var base = [f * 0.06, 0.44, -0.02];
        b.ellipsoid({ radii: [0.07, f ? 0.17 : 0.21, 0.05], seg: 6, rings: 4, mat: basis(dir, 0, add3(base, dir, f ? 0.13 : 0.16)), color: DUCK_DK });
      });
    },
    /* the square back flap of the sailor collar, white stripe round its edge */
    flap: { at: [0, 1.52, -0.6], lift0: 0.3, liftK: 0.45, amp: 0.16, freq: 10, sway: 0.12,
      add: function (b) {
        b.roundBox({ size: [0.64, 0.5, 0.04], r: 0.015, seg: 1, at: [0, -0.25, -0.02], color: NAVY });
        b.box({ size: [0.54, 0.035, 0.02], at: [0, -0.44, -0.045], color: WHITE, outline: false });
        b.box({ size: [0.035, 0.38, 0.02], at: [0.25, -0.27, -0.045], color: WHITE, outline: false });
        b.box({ size: [0.035, 0.38, 0.02], at: [-0.25, -0.27, -0.045], color: WHITE, outline: false });
      } }
  };

  /* the generic driver, for any racer this file does not know */
  CAST._generic = {
    body: function (b, r, cheer) {
      var c = r.colors;
      seated(b, { cloth: c.second, fur: c.main, cheer: cheer });
      b.torus({ R: 0.3, r: 0.09, seg: 12, tube: 5, at: [0, 1.48, -0.3], color: c.accent });
    },
    head: function (b, r) {
      var fur = r.colors.main, C = [0, 0, 0], HR = [0.5, 0.48, 0.5];
      b.ellipsoid({ radii: HR, seg: 14, rings: 9, at: C, color: fur });
      b.ellipsoid({ radii: [0.27, 0.21, 0.23], seg: 8, rings: 5, at: [0, -0.12, 0.36], color: shade(fur, 1.12) });
      b.sphere({ r: 0.07, seg: 8, rings: 5, at: [0, -0.06, 0.58], color: INK, outline: false });
      eye(b, surf(C, HR, [0.42, 0.12, 0.9]), 0.085);
      eye(b, surf(C, HR, [-0.42, 0.12, 0.9]), 0.085);
      b.sphere({ r: 0.13, seg: 8, rings: 5, at: [0.32, 0.4, -0.08], color: fur });
      b.sphere({ r: 0.13, seg: 8, rings: 5, at: [-0.32, 0.4, -0.08], color: fur });
    }
  };
  SR.models.cast = CAST;

  /* ------------------------------------------------------------ kart parts */
  function castOf(racer) { return CAST[racer.id] || CAST._generic; }
  function buildBody(G, racer, cheer) {
    var b = G.builder();
    chassis(b, racer);
    castOf(racer).body(b, racer, !!cheer);
    return b;
  }
  function buildHead(G, racer) {
    var b = G.builder();
    castOf(racer).head(b, racer);
    return b;
  }
  function buildFlap(G, racer) {
    var f = castOf(racer).flap;
    if (!f) return null;
    var b = G.builder();
    f.add(b, racer);
    return b;
  }
  function headAtOf(racer) {
    var own = CAST[racer.id] && CAST[racer.id].headAt;
    if (own) return own.slice();                 /* a racer with a neck (biscuit) sets its own */
    var headAt = HEAD_AT.slice();
    if (racer.id === 'boss') headAt[1] += 0.06;
    if (racer.id === 'momo') headAt[1] += 0.03;
    if (racer.id === 'squeak') headAt[1] -= 0.04;
    return headAt;
  }
  var WHEELS = [[0.95, 0.36, 0.92, 0.36, true], [-0.95, 0.36, 0.92, 0.36, true],
                [0.95, 0.42, -0.86, 0.42, false], [-0.95, 0.42, -0.86, 0.42, false]];
  function kartParts(G, opts) {
    var racer = opts.racer || SR.racers.get(opts.racerId) || SR.racers.list()[0];
    var wheel = wheelMesh(G, racer);
    var headAt = headAtOf(racer), fl = castOf(racer).flap, fb = buildFlap(G, racer);
    return {
      body: buildBody(G, racer, false).build({ name: 'kart-' + racer.id }),
      bodyCheer: buildBody(G, racer, true).build({ name: 'kart-cheer-' + racer.id }),
      head: buildHead(G, racer).build({ name: 'head-' + racer.id }),
      headLocal: true,                 /* head mesh is centred on headAt (our draw() places it) */
      flap: fb ? fb.build({ name: 'flap-' + racer.id }) : null,   /* scarf tails / cape / hem / tail */
      flapAt: fl ? fl.at.slice() : null,
      wheel: wheel,
      wheels: WHEELS.map(function (w) { return w.slice(); }),
      headAt: headAt, exhaust: [[0.28, 0.84, -1.8], [-0.28, 0.84, -1.8]],
      size: 2.9, shadow: 1.75
    };
  }

  /* ------------------------------------------------------------ pose: head turn, bounce, cheer, wiggle */
  var anim = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function A(k) {
    var a = anim && anim.get(k);
    if (!a) { a = { hy: 0, hp: 0, hr: 0, hb: 0, hbv: 0, air: false, finT: -1, hornT: -9, lastRace: null }; if (anim) anim.set(k, a); }
    return a;
  }
  function damp(rate, dt) { return 1 - Math.exp(-rate * dt); }
  function kartPose(k, pose, ctx) {
    var a = A(k), dt = ctx.dt || 0, t = ctx.time || 0, race = ctx.race;
    if (race && a.lastRace !== race) { a.lastRace = race; a.finT = -1; a.hb = 0; a.hbv = 0; }
    var fx = k.fx || {}, steer = k.steer || 0;
    /* the head turns well into corners and drifts, so the face shows in profile from the chase camera */
    var ty = -steer * 0.72 - (pose.drift || 0) * 0.4, tp = 0, tr = steer * 0.16, cheer = false;
    if (fx.spin > 0) { ty += Math.sin(t * 22) * 0.55; tr += Math.sin(t * 13) * 0.2; }
    if (fx.dizzy > 0) { tr += Math.sin(t * 7) * 0.3; tp += Math.cos(t * 7) * 0.16; ty += Math.sin(t * 3.5) * 0.2; }
    if (fx.wobble > 0) { ty += Math.sin(t * 27) * 0.38; tp -= 0.1; }
    if (fx.squash > 0) { tp += 0.2; }
    if (fx.launch > 0) { cheer = true; tp -= 0.25; }
    /* little wings (waddles) flap on boosts and hits: flicker between the two body meshes */
    var castK = CAST[k.racerId] || CAST._generic;
    if (castK.flapWings && !k.finished && !(fx.launch > 0)) {
      var hitAge = k.lastHit && race ? race.t - k.lastHit.t : 9;
      if (fx.boost > 0 || fx.spin > 0 || fx.wobble > 0 || fx.squash > 0 || hitAge < 0.8) cheer = Math.sin(t * 34 + (k.idx || 0)) > 0;
    }
    if (k.rescue) { tr += Math.sin(t * 2.5) * 0.25; }
    if (k.finished) {
      if (a.finT < 0) a.finT = t;
      var since = t - a.finT;
      cheer = since < 6 || Math.sin(t * 1.3 + k.idx) > 0.55;
      var wig = since < 4 ? 1 : 0.4;
      tr += Math.sin(t * 9 + k.idx) * 0.32 * wig;
      ty += Math.sin(t * 4.5 + k.idx) * 0.3 * wig;
      pose.roll += Math.sin(t * 9 + k.idx + 0.6) * 0.07 * wig;
      pose.y += Math.abs(Math.sin(t * 9 + k.idx)) * 0.08 * wig;
    }
    if (t - a.hornT < 0.35) tp += Math.sin((t - a.hornT) / 0.35 * PI) * 0.35;
    if (dt > 0) {
      var f = damp(fx.spin > 0 || fx.wobble > 0 || fx.dizzy > 0 ? 30 : 9, dt);
      a.hy += (ty - a.hy) * f; a.hp += (tp - a.hp) * f; a.hr += (tr - a.hr) * f;
      /* landing: the head keeps falling a bit, then springs back up */
      var inAir = !k.grounded;
      if (a.air && !inAir) a.hbv -= Math.min(4, 1.2 + (k.airT || 0) * 2);
      a.air = inAir;
      var sdt = Math.min(dt, 1 / 30);
      a.hbv += (-a.hb * 260 - a.hbv * 11) * sdt;
      a.hb += a.hbv * sdt;
      a.hb = clamp(a.hb, -0.35, 0.3);
    } else { a.hy = ty; a.hp = tp; a.hr = tr; }
    pose.hy = a.hy; pose.hp = a.hp; pose.hr = a.hr; pose.hb = a.hb;
    pose.cheer = cheer;
    /* the loose part (scarf tails, cape, hem, tail) blows back with speed and flutters */
    var fl = castK.flap;
    if (fl) {
      var spd = clamp((k.speed || 0) / (k.top || 20), 0, 1.2), ph = t * fl.freq * (0.55 + 0.6 * spd) + (k.idx || 0) * 1.7;
      if (k.finished) spd = Math.max(spd, 0.6);
      pose.fl = fl.lift0 + fl.liftK * spd + Math.sin(ph) * fl.amp * (0.35 + 0.65 * spd) - (fx.launch > 0 ? 0.3 : 0);
      pose.fs = Math.sin(ph * 0.53 + 1.1) * fl.sway * (0.4 + 0.6 * spd) + steer * fl.sway * 0.9 + (pose.drift || 0) * fl.sway * 0.6;
    } else { pose.fl = 0; pose.fs = 0; }
  }
  /* a flap pose for still pictures (portraits, line-ups): blown back a little, mid-flutter */
  function restFlap(racer, t) {
    var fl = castOf(racer).flap;
    if (!fl) return [0, 0];
    return [fl.lift0 + fl.liftK * 0.7 + Math.sin((t || 0) * fl.freq) * fl.amp * 0.8, Math.sin((t || 0) * fl.freq * 0.53 + 1.1) * fl.sway * 0.8];
  }
  if (SR.events && SR.events.on) {
    SR.events.on('horn', function (ev) {
      if (!ev || !ev.kart || (SR.game && SR.game.warping)) return;
      A(ev.kart).hornT = SR.game ? SR.game.time : 0;
    });
  }

  /* ------------------------------------------------------------ draw: body (or cheer body), head, wheels */
  var _HL = M4 ? M4.create() : null, _HM = M4 ? M4.create() : null, _WL = M4 ? M4.create() : null, _WW = M4 ? M4.create() : null;
  var KOPT = { flash: 0, tint: null, alpha: 1, view: undefined }, WOPT = { flash: 0, alpha: 1, outline: undefined, view: undefined };
  var _hp = [0, 0, 0], _FL = M4 ? M4.create() : null, _FM = M4 ? M4.create() : null;
  function drawSet(G, parts, pose, M, alpha, view, wheelOutline) {
    KOPT.flash = pose.flash || 0; KOPT.tint = pose.tint || null; KOPT.alpha = alpha; KOPT.view = view;
    G.draw(pose.cheer && parts.bodyCheer ? parts.bodyCheer : parts.body, M, KOPT);
    if (parts.head) {
      var ha = parts.headAt;
      _hp[0] = ha[0]; _hp[1] = ha[1] + (pose.hb || 0); _hp[2] = ha[2];
      M4.fromTRS(_HL, _hp, [pose.hp || 0, pose.hy || 0, pose.hr || 0], 1);
      M4.mul(_HM, M, _HL);
      G.draw(parts.head, _HM, KOPT);
    }
    if (parts.flap) {
      M4.fromTRS(_FL, parts.flapAt, [pose.fl || 0, pose.fs || 0, 0], 1);
      M4.mul(_FM, M, _FL);
      G.draw(parts.flap, _FM, KOPT);
    }
    if (!parts.wheel) return;
    WOPT.flash = pose.flash || 0; WOPT.alpha = alpha; WOPT.view = view; WOPT.outline = wheelOutline ? undefined : false;
    for (var i = 0; i < parts.wheels.length; i++) {
      var w = parts.wheels[i], wr = w[3] || WHEEL_R;
      M4.fromTRS(_WL, w, [(pose.wheelSpin || 0) * (WHEEL_R / wr), w[4] ? (pose.steer || 0) : 0, 0], wr / WHEEL_R);
      M4.mul(_WW, M, _WL);
      G.draw(parts.wheel, _WW, WOPT);
    }
  }
  var _fade = [1, 1, 1, 1];
  function kartDraw(G, k, pose, parts, ctx) {
    if (!pose.visible) return true;
    var R = ctx.R || SR.render || {}, M = pose.matrix;
    var Q = R.quality, wo = Q && Q.levels ? Q.levels[Q.level].wheelOutline : true;
    /* a rival right under a camera is hidden (quick fade, never a big see-through smear): render.js kartFade */
    var views = R._views, nv = views ? views.length : 0, fadeAny = false, vi, allGone = nv > 0;
    for (vi = 0; vi < nv; vi++) {
      var fa = R.kartFade ? R.kartFade(k, pose, vi, ctx.dt || 0) : 1;
      _fade[vi] = fa;
      if (fa < 1) fadeAny = true;
      if (fa > 0.01) allGone = false;
    }
    if (allGone) return true;
    if (!fadeAny) drawSet(G, parts, pose, M, pose.alpha == null ? 1 : pose.alpha, undefined, wo);
    else for (vi = 0; vi < nv; vi++) if (_fade[vi] > 0.01) drawSet(G, parts, pose, M, (pose.alpha == null ? 1 : pose.alpha) * _fade[vi], nv > 1 ? vi : undefined, wo);
    return true;
  }

  function registerKart(id) {
    SR.models.register(id, { kind: 'kart', build: function (G, opts) { return kartParts(G, opts); }, pose: kartPose, draw: kartDraw });
  }
  registerKart('kart');
  (SR.RACER_IDS || ['capy', 'sparkle', 'coincat', 'momo', 'dash', 'boss', 'doodle', 'squeak', 'biscuit', 'waddles']).forEach(function (id) { registerKart('kart:' + id); });

  /* dev helper: draw one racer with a model matrix (dev/models.html) */
  var devParts = {};
  SR.models.drawRacer = function (G, racerId, M, look) {
    look = look || {};
    var parts = devParts[racerId] || (devParts[racerId] = kartParts(G, { racerId: racerId, racer: SR.racers.get(racerId) }));
    var rf = restFlap(SR.racers.get(racerId) || {}, look.time || 0);
    var pose = { cheer: !!look.cheer, hy: look.hy || 0, hp: look.hp || 0, hr: look.hr || 0, hb: 0, steer: look.steer || 0,
      wheelSpin: look.wheelSpin || 0, flash: 0, tint: null, fl: look.fl == null ? rf[0] : look.fl, fs: look.fs == null ? rf[1] : look.fs };
    drawSet(G, parts, pose, M, 1, look.view, true);
    return parts;
  };
  SR.models.driverStats = function () {
    var G = SR.gl, out = {};
    SR.racers.ids().forEach(function (id) {
      var r = SR.racers.get(id);
      var cb = G.builder(); chassis(cb, r);
      out[id] = { chassis: cb.triCount, body: buildBody(G, r, false).triCount, cheer: buildBody(G, r, true).triCount, head: buildHead(G, r).triCount,
        flap: (buildFlap(G, r) || { triCount: 0 }).triCount, wheel: wheelBuilder(G, r).triCount };
    });
    return out;
  };

  /* ------------------------------------------------------------ gadgets, lunchbox and the bits they leave around */
  function reg(id, def) { SR.models.register(id, def); }

  /* striped lunchbox with a lid, a handle and an apple sticker: the gadget pickup */
  reg('lunchbox', {
    spinY: 1.4, bob: 0.2, shadow: 0.95,
    add: function (b) {
      var A1 = hex('#ff5d6c'), B1 = hex('#fff4e0'), LID = hex('#3fa7f5'), LID2 = hex('#2a83cf');
      b.roundBox({ size: [1.4, 0.74, 0.92], r: 0.14, seg: 2, at: [0, 0.4, 0],
        colorFn: function (p) { return Math.floor((p[0] + p[1] * 0.8 + 3) * 3.4) % 2 ? A1 : B1; } });
      b.roundBox({ size: [1.48, 0.3, 1.0], r: 0.13, seg: 1, at: [0, 0.86, 0], color: LID });
      b.box({ size: [1.5, 0.06, 1.02], at: [0, 0.73, 0], color: LID2, outline: false });
      b.torus({ R: 0.3, r: 0.075, seg: 12, tube: 5, rot: [PI / 2, 0, 0], at: [0, 1.08, 0], scale: [1, 1, 0.7], color: hex('#ffd43b') });
      [0.5, -0.5].forEach(function (z) {
        b.box({ size: [0.22, 0.2, 0.08], at: [0, 0.74, z * 1.02], color: GOLD });
        /* apple sticker */
        var s = z > 0 ? 1 : -1;
        b.cylinder({ r: 0.2, h: 0.04, seg: 12, at: [0, 0.36, s * 0.47], rot: [PI / 2, 0, 0], color: WHITE, outline: false });
        b.sphere({ r: 0.12, seg: 8, rings: 6, at: [0, 0.35, s * 0.5], scale: [1.1, 1, 0.4], color: hex('#e8313f'), outline: false });
        b.box({ size: [0.1, 0.05, 0.02], at: [0.05, 0.49, s * 0.5], rot: [0, 0, 0.5], color: hex('#3fbf6a'), outline: false });
      });
    }
  });

  /* berry: plump purple blackberry-ish ball with a leafy cap and a shine */
  reg('berry', {
    shadow: 0.5,
    pose: function (e, pose) { pose.pitch = (e.age || 0) * 16; },
    add: function (b) {
      var P1 = hex('#7b2fd0'), P2 = hex('#9b4ff0');
      b.sphere({ r: 0.5, seg: 12, rings: 9, at: [0, 0, 0], colorFn: function (p) { return (Math.floor(p[0] * 9 + 9) + Math.floor(p[1] * 9 + 9) + Math.floor(p[2] * 9 + 9)) % 2 ? P1 : P2; } });
      for (var i = 0; i < 5; i++) {
        var a = i / 5 * TAU;
        b.ellipsoid({ radii: [0.09, 0.03, 0.2], seg: 6, rings: 4, at: [Math.sin(a) * 0.14, 0.5, Math.cos(a) * 0.14], rot: [0.5, a, 0], color: hex('#3fbf6a') });
      }
      b.sphere({ r: 0.12, seg: 6, rings: 4, at: [0.2, 0.22, 0.3], color: hex('#e8d4ff'), outline: false });
    }
  });

  /* watermelon (lobbed), with a red target ring on the ground where it will land */
  reg('melon', {
    shadow: 1.2,
    pose: function (e, pose) { pose.pitch = (e.age || 0) * 5; pose.roll = (e.age || 0) * 2; },
    add: function (b) {
      var G1 = hex('#2b8a3e'), G2 = hex('#8ce99a');
      b.ellipsoid({ radii: [0.95, 0.85, 1.1], seg: 16, rings: 10, at: [0, 0, 0],
        colorFn: function (p) { var a = Math.atan2(p[0], p[1]) + Math.sin(p[2] * 6) * 0.12; return Math.floor((a + PI) / (PI / 6)) % 2 ? G1 : G2; } });
      b.cylinder({ r: 0.07, h: 0.25, seg: 6, at: [0, 0.02, 1.15], rot: [PI / 2, 0, 0.3], color: hex('#6b4a2a') });
    },
    draw: function (G, e, pose, parts, ctx) {
      var g = e.gravity || 0, mark = e.data && e.data.mark;
      if (mark && mark.alive) return false;                    /* items.js spawns a 'melon-target' entity */
      if (g > 0 && e.y > 0.2) {
        var vy = e.vy || 0, tl = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * e.y))) / g;
        var tx = e.x + (e.vx || 0) * tl, tz = e.z + (e.vz || 0) * tl;
        var t = ctx.time || 0, pulse = 1 + Math.sin(t * 14) * 0.08;
        G.sprite({ x: tx, y: 0.06, z: tz, size: 9.5 * pulse, tex: 'ring', color: [1, 0.25, 0.3], alpha: 0.95, ground: true });
        G.sprite({ x: tx, y: 0.06, z: tz, size: 5.5 * pulse, tex: 'ring', color: [1, 1, 1], alpha: 0.9, ground: true });
        G.sprite({ x: tx, y: 0.07, z: tz, size: 1.6, tex: 'circle', color: [1, 0.25, 0.3], alpha: 0.9, ground: true });
      }
      return false;
    }
  });

  /* where the melon will land (items.js melonMark: data.radius = splash radius, data.u = flight 0..1) */
  reg('melon-target', {
    flat: true, shadow: false,
    add: function (b) { b.disc({ r: 0.5, seg: 8, at: [0, 0.05, 0], color: hex('#ff4d5e'), outline: false }); },
    draw: function (G, e, pose, parts, ctx) {
      var d = e.data || {}, r = d.radius || 5, u = clamp(d.u || 0, 0, 1), t = ctx.time || 0;
      var pulse = 1 + Math.sin(t * (10 + u * 14)) * 0.06, x = pose.x, z = pose.z;
      G.sprite({ x: x, y: 0.06, z: z, size: r * 2 * pulse, tex: 'circle', color: [1, 0.3, 0.35], alpha: 0.18 + u * 0.2, ground: true });
      G.sprite({ x: x, y: 0.07, z: z, size: r * 2 * pulse, tex: 'ring', color: [1, 0.25, 0.3], alpha: 0.95, ground: true });
      G.sprite({ x: x, y: 0.07, z: z, size: r * 2 * (1 - u) + 1.2, tex: 'ring', color: [1, 1, 1], alpha: 0.9, ground: true });
      G.sprite({ x: x, y: 0.08, z: z, size: 1.4, tex: 'circle', color: [1, 0.25, 0.3], alpha: 0.95, ground: true });
      return true;
    }
  });

  /* glistening orange-juice puddle with a tipped-over juice box */
  reg('puddle', {
    flat: true, shadow: false,
    add: function (b) {
      var J = hex('#ff9f1c'), J2 = hex('#ffc35c'), J3 = hex('#ffe08a');
      var blobs = [[0, 0, 1.7], [0.9, 0.5, 0.9], [-0.9, 0.6, 0.95], [0.4, -1.0, 0.85], [-0.7, -0.8, 0.8], [1.3, -0.3, 0.6]];
      blobs.forEach(function (c, i) { b.disc({ r: c[2], seg: 14, at: [c[0], 0.04 + i * 0.002, c[1]], color: J, outline: false }); });
      b.disc({ r: 1.0, seg: 12, at: [0.2, 0.06, 0.2], color: J2, outline: false });
      b.disc({ r: 0.3, seg: 8, at: [0.5, 0.07, 0.5], scale: [1.6, 1, 0.6], color: J3, outline: false });
      b.disc({ r: 0.16, seg: 8, at: [-0.5, 0.07, -0.2], color: J3, outline: false });
      /* the juice box, lying on its side, with its straw */
      b.roundBox({ size: [0.55, 0.4, 0.75], r: 0.06, seg: 1, at: [-1.2, 0.22, 0.9], rot: [0, 0.6, PI / 2 - 0.1], color: hex('#ff7a1a') });
      b.box({ size: [0.42, 0.02, 0.5], at: [-1.0, 0.45, 0.82], rot: [0, 0.6, 0], color: hex('#fff3d6'), outline: false });
      b.cylinder({ r: 0.035, h: 0.6, seg: 6, at: [-1.55, 0.3, 1.3], rot: [PI / 2, 0.6, 0.3], color: hex('#ff4f93') });
    },
    draw: function (G, e, pose, parts, ctx) {
      var t = ctx.time || 0;
      for (var i = 0; i < 3; i++) {
        var ph = (t * 0.9 + i * 0.37 + (e.id || 0) * 0.13) % 1, a = Math.sin(ph * PI);
        G.sprite({ x: pose.x + Math.sin(i * 2.1 + (e.id || 0)) * 1.1, y: 0.25, z: pose.z + Math.cos(i * 2.1 + (e.id || 0)) * 0.9, size: 0.7 * a + 0.1, tex: 'spark', color: [1, 1, 0.85], alpha: a, blend: 'add' });
      }
      return false;
    }
  });

  /* pink whoopee cushion with its little blow nozzle */
  reg('whoopee', {
    shadow: 0.95,
    pose: function (e, pose, ctx) { var s = 1 + Math.sin((ctx.time || 0) * 5 + (e.id || 0)) * 0.05; pose.scale *= s; },
    add: function (b) {
      var P = hex('#ff7eb3'), P2 = hex('#e64980');
      b.ellipsoid({ radii: [0.95, 0.32, 0.9], seg: 16, rings: 8, at: [0, 0.32, 0.05], color: P });
      b.torus({ R: 0.9, r: 0.06, seg: 20, tube: 5, at: [0, 0.32, 0.05], scale: [1.04, 1, 1], color: P2 });
      b.cylinder({ rBottom: 0.24, rTop: 0.15, h: 0.4, seg: 10, at: [0, 0.26, -0.98], rot: [-PI / 2, 0, 0], color: P2 });
      b.torus({ R: 0.15, r: 0.05, seg: 10, tube: 5, at: [0, 0.26, -1.18], rot: [PI / 2, 0, 0], color: P2 });
      b.ellipsoid({ radii: [0.35, 0.05, 0.2], seg: 8, rings: 4, at: [0.3, 0.6, 0.3], rot: [0, 0.5, 0], color: hex('#ffc2dc'), outline: false });
    }
  });

  /* soap bubble (shield) - also used by fx.js for the shield and the rescue bubble */
  function bubbleAdd(b, r) {
    b.sphere({ r: r, seg: 18, rings: 12, at: [0, 0, 0], outline: false, colorFn: function (p) {
      var l = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]) || 1, nx = p[0] / l, ny = p[1] / l, nz = p[2] / l;
      var t = (nx * 0.7 + ny * 1.3 + nz * 0.4) * 2.2;
      return [0.78 + 0.22 * Math.sin(t), 0.86 + 0.14 * Math.sin(t + 2.1), 0.95 + 0.05 * Math.sin(t + 4.2)];
    } });
  }
  reg('bubble', { alpha: 0.38, shadow: false, outline: false, yOffset: 1.2, add: function (b) { bubbleAdd(b, 1.7); } });
  reg('rescue-bubble', { alpha: 0.42, shadow: false, outline: false, add: function (b) { bubbleAdd(b, 1); } });

  /* one bee (fx.js draws these around a pestered racer's head) */
  function beeAdd(b) {
    var Y = hex('#ffd43b'), K = hex('#2b1d14');
    b.ellipsoid({ radii: [0.2, 0.19, 0.27], seg: 10, rings: 7, at: [0, 0, 0], colorFn: function (p) { return Math.floor((p[2] + 1.2) * 3.2) % 2 ? Y : K; } });
    b.sphere({ r: 0.04, seg: 6, rings: 4, at: [0.08, 0.06, 0.24], color: K, outline: false });
    b.sphere({ r: 0.04, seg: 6, rings: 4, at: [-0.08, 0.06, 0.24], color: K, outline: false });
    b.cone({ r: 0.05, h: 0.12, seg: 5, at: [0, 0, -0.3], rot: [-PI / 2, 0, 0], color: K, outline: false });
    b.ellipsoid({ radii: [0.19, 0.03, 0.12], seg: 8, rings: 4, at: [0.17, 0.2, -0.02], rot: [0, 0, 0.5], color: [0.92, 0.97, 1], outline: false });
    b.ellipsoid({ radii: [0.19, 0.03, 0.12], seg: 8, rings: 4, at: [-0.17, 0.2, -0.02], rot: [0, 0, -0.5], color: [0.92, 0.97, 1], outline: false });
  }
  reg('bee-one', { shadow: false, add: beeAdd });
  /* the swarm entity: five bees zooming around the entity position */
  var _BM = M4 ? M4.create() : null, BOPT = {};
  reg('bee', {
    shadow: 0.6, add: beeAdd,
    draw: function (G, e, pose, parts, ctx) {
      var mesh = ctx.R && ctx.R.modelMesh ? ctx.R.modelMesh('bee-one') : null;
      if (!mesh) return false;
      var t = ctx.time || 0, id = e.id || 0;
      for (var i = 0; i < 5; i++) {
        var a = t * (6 + i * 0.7) + i * 1.26 + id, r = 0.8 + 0.35 * Math.sin(t * 2.3 + i);
        var x = pose.x + Math.sin(a) * r, z = pose.z + Math.cos(a) * r, y = pose.y + Math.sin(t * 11 + i * 2) * 0.3 + (i - 2) * 0.12;
        M4.fromTRS(_BM, [x, y, z], [0, a + PI / 2, Math.sin(t * 40 + i) * 0.3], 1.2);
        G.draw(mesh, _BM, BOPT);
      }
      return true;
    }
  });

  /* honk shockwave ring: render scales it with entity.scale; it fades with age */
  reg('honk-ring', {
    flat: true, shadow: false, unlit: true, outline: false,
    pose: function (e, pose) {
      var life = isFinite(e.ttl) && e.ttl > 0 ? e.ttl : 0.6;
      pose.alpha = clamp(1 - (e.age || 0) / life, 0, 1) * 0.9;
    },
    add: function (b) {
      /* radius 3.5 at scale 1: items.js sets entity.scale = shockwave radius / 3.5 */
      b.torus({ R: 3.5, r: 0.3, seg: 36, tube: 6, at: [0, 0.5, 0], scale: [1, 0.6, 1], color: hex('#ffd43b'), outline: false });
      b.torus({ R: 3.0, r: 0.12, seg: 32, tube: 5, at: [0, 0.6, 0], color: WHITE, outline: false });
      b.torus({ R: 3.95, r: 0.1, seg: 36, tube: 5, at: [0, 0.4, 0], color: hex('#ff922b'), outline: false });
    }
  });

  /* ------------------------------------------------------------ portraits (software renderer, no WebGL) */
  var pCache = {};
  function portraitCanvas(size) {
    if (typeof document === 'undefined') return null;
    var c = document.createElement('canvas'); c.width = size; c.height = size; return c;
  }
  SR.models.portrait = function (racerId, size, o) {
    o = o || {};
    size = Math.max(16, Math.round(size || 256));
    var racer = SR.racers.get(racerId);
    if (!racer || !SR.gl) return null;
    var key = racerId + '|' + size + '|' + JSON.stringify(o);
    if (pCache[key]) return pCache[key];
    var cv = portraitCanvas(size);
    if (!cv) return null;
    var G = SR.gl;
    /* driver + head, optionally the front of the kart */
    var b = G.builder();
    if (o.kart) chassis(b, racer);
    castOf(racer).body(b, racer, !!o.cheer);
    var hb = buildHead(G, racer), ha = headAtOf(racer), fb = buildFlap(G, racer);
    b.add(hb, { at: ha, rot: [0, (o.headYaw || 0), 0] });
    /* the loose part at rest (scarf tails, cape, hem, tail), hanging close to the body */
    if (fb) { var fl = castOf(racer).flap; b.add(fb, { at: fl.at, rot: [fl.lift0, 0, 0] }); }
    /* frame the head's real top (horns, crowns, ears) so nothing is clipped */
    var hTop = 0; for (var vi = 1; vi < hb.data.length; vi += 14) if (hb.data[vi] > hTop) hTop = hb.data[vi];
    var top = ha[1] + hTop + 0.06, bot = ha[1] - (o.kart ? 2.2 : 1.44);
    var ext = Math.max(o.kart ? 1.65 : 1.12, (top - bot) / 2);
    rasterize(cv.getContext('2d'), b.data, size, {
      yaw: o.yaw == null ? 0.42 : o.yaw, pitch: o.pitch == null ? 0.1 : o.pitch,
      center: o.center || [0, Math.max((top + bot) / 2, ha[1] - (o.kart ? 0.55 : 0.32)), ha[2]], extent: o.extent || ext, bg: o.bg || null,
      outline: o.outline == null ? 0.035 : o.outline
    });
    pCache[key] = cv;
    return cv;
  };
  SR.models.portraitURL = function (racerId, size, o) {
    var c = SR.models.portrait(racerId, size, o);
    try { return c ? c.toDataURL('image/png') : null; } catch (e) { return null; }
  };
  /* painter's-algorithm rasteriser for builder data (14 floats per vertex: pos nrm col out uv) */
  function rasterize(ctx, D, size, o) {
    var S = 14, nv = D.length / S, cy = Math.cos(o.yaw), sy = Math.sin(o.yaw), cp = Math.cos(o.pitch), sp = Math.sin(o.pitch);
    var C = o.center, sc = size / (2 * o.extent), half = size / 2;
    var L = norm([0.45, 0.75, 0.6]), tris = [], i, k;
    function view(x, y, z, out) {
      x -= C[0]; y -= C[1]; z -= C[2];
      var x1 = x * cy + z * sy, z1 = -x * sy + z * cy;           /* yaw: turn the model toward the viewer's left */
      var y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;           /* pitch: look slightly down on it */
      out[0] = half + x1 * sc; out[1] = half - y2 * sc; out[2] = z2; return out;
    }
    var a = [0, 0, 0], bq = [0, 0, 0], c = [0, 0, 0];
    function pushTri(hull) {
      for (var t = 0; t < nv; t += 3) {
        var base = t * S, th = o.outline;
        if (hull) {
          var ol = Math.abs(D[base + 9]) + Math.abs(D[base + 10]) + Math.abs(D[base + 11]);
          if (ol < 1e-6) continue;
        }
        var P = [];
        for (k = 0; k < 3; k++) {
          var q = base + k * S, x = D[q], y = D[q + 1], z = D[q + 2];
          if (hull) { x += D[q + 9] * th; y += D[q + 10] * th; z += D[q + 11] * th; }
          P.push(view(x, y, z, [0, 0, 0]));
        }
        /* screen-space winding (y down) decides facing: GL front faces turn clockwise here */
        var cr = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
        var front = cr < 0;
        if (hull ? front : !front) continue;
        var col;
        if (hull) col = 'rgb(43,29,20)';
        else {
          var nx = (D[base + 3] + D[base + S + 3] + D[base + 2 * S + 3]) / 3, ny = (D[base + 4] + D[base + S + 4] + D[base + 2 * S + 4]) / 3, nz = (D[base + 5] + D[base + S + 5] + D[base + 2 * S + 5]) / 3;
          var vx = nx * cy + nz * sy, vz = -nx * sy + nz * cy, vy = ny * cp - vz * sp, vz2 = ny * sp + vz * cp;
          var nl = Math.sqrt(vx * vx + vy * vy + vz2 * vz2) || 1; vx /= nl; vy /= nl; vz2 /= nl;
          var d = (vx * L[0] + vy * L[1] + vz2 * L[2]) * 0.5 + 0.5; d = d * d;
          var rim = Math.pow(1 - Math.max(0, vz2), 3) * 0.18;
          var lit = 0.52 + 0.62 * d;
          var r0 = (D[base + 6] + D[base + S + 6] + D[base + 2 * S + 6]) / 3, g0 = (D[base + 7] + D[base + S + 7] + D[base + 2 * S + 7]) / 3, b0 = (D[base + 8] + D[base + S + 8] + D[base + 2 * S + 8]) / 3;
          col = 'rgb(' + Math.round(clamp(r0 * lit + rim, 0, 1) * 255) + ',' + Math.round(clamp(g0 * lit + rim, 0, 1) * 255) + ',' + Math.round(clamp(b0 * lit + rim, 0, 1) * 255) + ')';
        }
        tris.push({ p: P, z: (P[0][2] + P[1][2] + P[2][2]) / 3 - (hull ? th * 0.5 : 0), col: col });
      }
    }
    pushTri(true); pushTri(false);
    tris.sort(function (p, q) { return p.z - q.z; });
    ctx.clearRect(0, 0, size, size);
    if (o.bg) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, size, size); }
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(0.6, size / 400);
    for (i = 0; i < tris.length; i++) {
      var T = tris[i];
      ctx.beginPath(); ctx.moveTo(T.p[0][0], T.p[0][1]); ctx.lineTo(T.p[1][0], T.p[1][1]); ctx.lineTo(T.p[2][0], T.p[2][1]); ctx.closePath();
      ctx.fillStyle = T.col; ctx.strokeStyle = T.col; ctx.fill(); ctx.stroke();
    }
    void a; void bq; void c;
  }
  void mix;
})();
