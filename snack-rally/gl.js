/*
 * Snack Rally - gl.js : a small WebGL1 engine (SR.gl)
 * =====================================================================
 * Low-poly, vertex-coloured, sticker-outlined 3D. No libraries, classic
 * script, everything lives on SR.gl. Safe to load in Node (it touches no
 * DOM until SR.gl.init is called), but it only does real work in a browser.
 *
 * Conventions: metres, radians, right-handed, Y up. A heading h faces
 * (sin h, 0, cos h). Colours are [r,g,b] floats 0..1. Matrices are
 * column-major Float32Array(16).
 *
 * USAGE
 * ---------------------------------------------------------------------
 *   var G = SR.gl;
 *   if (!G.init(canvas, { dprCap: 2 })) return;          // shows a kid-friendly message on failure
 *
 *   // 1. Build meshes once (every shape takes at/rot/scale/color/flat/outline).
 *   var b = G.builder();
 *   b.roundBox({ size: [1.6, 0.5, 2.4], r: 0.18, at: [0, 0.55, 0], color: [0.9, 0.2, 0.2] });
 *   b.torus({ R: 0.32, r: 0.14, at: [0.85, 0.32, 0.8], rot: [0, 0, Math.PI / 2], color: [0.15, 0.15, 0.2] });
 *   var kart = b.build({ name: 'kart' });                 // ONE draw call (+1 for its outline)
 *
 *   var grassTex = G.makeTexture(256, 256, function (ctx, w, h) { ... }, { repeat: true });
 *   var g = G.builder(); g.quad({ size: [400, 400], uv: [40, 40] });
 *   var ground = g.build({ outline: false });
 *
 *   G.setSky({ top: [0.35, 0.62, 0.95], horizon: [0.8, 0.9, 1.0], sun: { dir: [0.4, 0.5, 0.6] }, clouds: { count: 6 } });
 *   G.setFog([0.8, 0.9, 1.0], 120, 420);
 *   var cam = G.camera({ fov: 1.0 });
 *
 *   // 2. Every frame:
 *   G.beginFrame(timeSeconds);                            // resizes canvas, clears lists + stats
 *   G.draw(ground, null, { tex: grassTex });
 *   G.draw(kart, G.m4.fromYaw(scratch, [x, 0, z], heading), { flash: hit ? 1 : 0 });
 *   G.shadow(x, 0, z, 1.4, 0.4);                         // blob shadow (ground sprite)
 *   G.sprite({ x: x, y: 2, z: z, size: 0.6, tex: 'star', color: [1, 0.85, 0.2] });
 *   G.text('HONK!', x, 3, z, 1.2, { color: '#ffd23f' });
 *   cam.lookAt([x - 6, 3, z - 6], [x, 1, z]);
 *   G.render(cam);                                         // full canvas
 *   // split screen: G.render(camA, {x:0,y:0,w:0.5,h:1}, 0); G.render(camB, {x:0.5,y:0,w:0.5,h:1}, 1);
 *   G.endFrame();
 *   console.log(G.stats.drawCalls, G.stats.triangles);
 *
 * Draw-call budget: each outlined mesh costs 2 draws; sprites batch per texture;
 * the sky is 1. Merge static scenery into one builder (b.push/b.pop or b.add).
 *
 * API REFERENCE
 * ---------------------------------------------------------------------
 * Setup      init(canvas, {dprCap:2, antialias:true, onFail}) -> bool;  ok, gl, canvas, lost
 *            resize(cap?) (beginFrame calls it);  setDprCap(n);  width/height (device px), cssWidth/cssHeight, dpr
 * Math       m4.create/identity/copy/mul(o,a,b)/invert/perspective/lookAt(o,eye,target,up)
 *            m4.fromTRS(o, pos, [pitchX, yawY, rollZ] (applied Ry*Rx*Rz), scale num|[sx,sy,sz])
 *            m4.fromYaw(o, pos, heading, scale?)  m4.transformPoint/transformDir(o,m,p)  m4.normalMat3(o9,m)
 *            v3.create/set/copy/add/sub/scale/addScaled/dot/cross/len/dist/normalize/lerp;  rng(seed) -> () => [0,1)
 * Builder    b = builder(); b.color(c); b.push({at,rot,scale}|mat4); b.pop()
 *   shapes (all take the common options at, rot, scale, mat, color, colorFn(localPos, localNormal) -> rgb,
 *           flat:true (faceted normals), outline:false (no hull for this part)):
 *            box{size:[w,h,d]}  roundBox{size, r, seg}  sphere{r, seg, rings}  ellipsoid{radii:[x,y,z]}
 *            dome{r, h, rz} (open half-ellipsoid)  cylinder{r | rBottom,rTop, h, seg, caps}  cone{r, h}
 *            capsule{r, h (total)}  torus{R, r, seg, tube} (ring in XZ)  wedge{size} (base y=0, rises to +Z)
 *            prism{shape:[[x,z]...], h} (star-shaped outline extruded along Y)  disc{r, seg}  quad{size:[w,d], uv:[ru,rv], seg}
 *            lathe{profile:[[r,y]...] bottom->top, repeat a point for a crease, seg}
 *            ribbon{path:[[x,y,z]...], closed, from, to (lateral offsets toward the driver's right; number|array|fn(i)),
 *                   y, across, vScale (m per texture repeat), uRepeat, colorFn(seg, acrossIdx)}  (no outline by default)
 *            extrude{path, closed, shape:[[lateral, up]...] closed profile, caps, vScale, colorFn(seg, edge)}
 *            b.add(otherBuilder, {at,rot,scale,mat})  b.recolor(fn(pos,nrm,col))  b.triCount  b.vertexCount
 *            b.build({name, outline:true, dynamic}) -> mesh {id, name, count, tris, outline, bounds{min,max,center,radius}}
 *            updateMesh(mesh, builder); freeMesh(mesh)
 * Textures   makeTexture(w, h, draw(ctx,w,h), opts) / canvasTexture(canvas, opts) -> tex {id, tex, canvas, w, h, aspect}
 *            opts {repeat, mipmap, nearest, premultiply}; repeat or mipmap rescales to power of two.
 *            textTexture(str, {px:72, color:'#fff', stroke:'#2b1d14', strokeWidth, font, weight}) (cached)
 *            speckleTexture(size, base, [colours], count, seed);  updateTexture(tex) after redrawing its canvas; freeTexture(tex)
 * Look       setLight({dir (toward the light), color, sky, ground});  setFog(color, near, far)
 *            setSky({top, horizon, bottom, sun:{dir,color,size}|false, clouds:{count<=8, seed, speed, color, shade, edge,
 *                    minEl, maxEl, size}|false, enabled, fogMatches:true});  setOutline({enabled, thickness, minPx, maxPx, color})
 *            buildHills({radius, count, rows, minH, maxH, style:'hills'|'mesas', colors, seed, center}) -> mesh (draw with {fog:0.3})
 * Frame      beginFrame(timeSec) -> draw / sprite / shadow / text ... -> render(cam, rect?, viewId?) per viewport -> endFrame()
 *            draw(mesh, model|null, {tint, flash, alpha, outline: bool|metres, outlineColor, tex, uvOffset, uvScale,
 *                 unlit, fog (0..1 multiplier), cull:false (double sided), blend:'add', depthWrite, offset (decal
 *                 polygon offset), transparent, order (transparent sort bias), view (only in render(..., viewId))})
 *            sprite({x,y,z | pos, size (height m), w, h, rot, color, alpha, tex: name|texture, blend:'add',
 *                    ground:true (flat on XZ, rot = yaw), view})   names: SPRITES = dot star ring splat puff spark
 *                    heart circle bubble drop swirl shadow square smoke streak burst (white, tint with color)
 *            shadow(x, y, z, radius, alpha);  text(str, x, y, z, heightMetres, {color, stroke, px, alpha, rot, view, tint})
 * Camera     cam = camera({fov, near, far, pos, target}); cam.lookAt(eye, target, up?); cam.view/proj/viewProj;
 *            cam.project(worldPos) -> {x, y (CSS px on the canvas), depth, visible} using its last render rect
 * Stats      stats {drawCalls, triangles, sprites, meshes, renders} for the current frame;  glError()
 */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var G = SR.gl = SR.gl || {};

  var PI = Math.PI, TAU = Math.PI * 2;

  // =====================================================================
  // MATH: vec3 (plain arrays) and mat4 (column-major Float32Array)
  // =====================================================================
  var v3 = {
    create: function (x, y, z) { return [x || 0, y || 0, z || 0]; },
    set: function (o, x, y, z) { o[0] = x; o[1] = y; o[2] = z; return o; },
    copy: function (o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; },
    add: function (o, a, b) { o[0] = a[0] + b[0]; o[1] = a[1] + b[1]; o[2] = a[2] + b[2]; return o; },
    sub: function (o, a, b) { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; },
    scale: function (o, a, s) { o[0] = a[0] * s; o[1] = a[1] * s; o[2] = a[2] * s; return o; },
    addScaled: function (o, a, b, s) { o[0] = a[0] + b[0] * s; o[1] = a[1] + b[1] * s; o[2] = a[2] + b[2] * s; return o; },
    dot: function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
    cross: function (o, a, b) {
      var x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
      o[0] = x; o[1] = y; o[2] = z; return o;
    },
    len: function (a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); },
    dist: function (a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); },
    normalize: function (o, a) {
      var l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
      if (l > 1e-12) { o[0] = a[0] / l; o[1] = a[1] / l; o[2] = a[2] / l; } else { o[0] = 0; o[1] = 0; o[2] = 0; }
      return o;
    },
    lerp: function (o, a, b, t) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; }
  };

  var m4 = {
    create: function () { var o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    identity: function (o) { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    copy: function (o, a) { o.set(a); return o; },
    // o = a * b
    mul: function (o, a, b) {
      var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
        a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for (var i = 0; i < 4; i++) {
        var b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
        o[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
        o[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
        o[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
        o[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
      }
      return o;
    },
    perspective: function (o, fovy, aspect, near, far) {
      var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      o.fill(0);
      o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
      return o;
    },
    // view matrix looking from eye to target
    lookAt: function (o, eye, target, up) {
      up = up || [0, 1, 0];
      var zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
      var l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
      var xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
      l = Math.hypot(xx, xy, xz);
      if (l < 1e-6) { xx = 1; xy = 0; xz = 0; } else { xx /= l; xy /= l; xz /= l; }
      var yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0;
      o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
      o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
      o[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
      o[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
      o[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
      o[15] = 1;
      return o;
    },
    invert: function (o, a) {
      var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
        a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10,
        b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
        b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30,
        b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!det) return null;
      det = 1 / det;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
      o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
      o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
      o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
      o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
      return o;
    },
    // Translate, rotate (rot = [pitchX, yawY, rollZ], applied as Ry*Rx*Rz), scale (number or [sx,sy,sz]).
    fromTRS: function (o, pos, rot, scale) {
      var rx = rot ? rot[0] : 0, ry = rot ? rot[1] : 0, rz = rot ? rot[2] : 0;
      var sx = 1, sy = 1, sz = 1;
      if (scale != null) { if (typeof scale === 'number') sx = sy = sz = scale; else { sx = scale[0]; sy = scale[1]; sz = scale[2]; } }
      var cx = Math.cos(rx), sxx = Math.sin(rx), cy = Math.cos(ry), syy = Math.sin(ry), cz = Math.cos(rz), szz = Math.sin(rz);
      o[0] = (cy * cz + syy * sxx * szz) * sx; o[1] = (cx * szz) * sx; o[2] = (-syy * cz + cy * sxx * szz) * sx; o[3] = 0;
      o[4] = (-cy * szz + syy * sxx * cz) * sy; o[5] = (cx * cz) * sy; o[6] = (syy * szz + cy * sxx * cz) * sy; o[7] = 0;
      o[8] = (syy * cx) * sz; o[9] = (-sxx) * sz; o[10] = (cy * cx) * sz; o[11] = 0;
      o[12] = pos ? pos[0] : 0; o[13] = pos ? pos[1] : 0; o[14] = pos ? pos[2] : 0; o[15] = 1;
      return o;
    },
    // Common kart/prop transform: position + heading (yaw about Y) + optional uniform scale.
    fromYaw: function (o, pos, yaw, scale) {
      var c = Math.cos(yaw), s = Math.sin(yaw), k = scale == null ? 1 : scale;
      o[0] = c * k; o[1] = 0; o[2] = -s * k; o[3] = 0;
      o[4] = 0; o[5] = k; o[6] = 0; o[7] = 0;
      o[8] = s * k; o[9] = 0; o[10] = c * k; o[11] = 0;
      o[12] = pos[0]; o[13] = pos[1]; o[14] = pos[2]; o[15] = 1;
      return o;
    },
    translate: function (o, a, v) { var t = m4.fromTRS(_tmpA, v, null, null); return m4.mul(o, a, t); },
    rotateX: function (o, a, r) { return m4.mul(o, a, m4.fromTRS(_tmpA, null, [r, 0, 0], null)); },
    rotateY: function (o, a, r) { return m4.mul(o, a, m4.fromTRS(_tmpA, null, [0, r, 0], null)); },
    rotateZ: function (o, a, r) { return m4.mul(o, a, m4.fromTRS(_tmpA, null, [0, 0, r], null)); },
    scale: function (o, a, s) { return m4.mul(o, a, m4.fromTRS(_tmpA, null, null, s)); },
    transformPoint: function (o, m, p) {
      var x = p[0], y = p[1], z = p[2];
      o[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
      o[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      o[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      return o;
    },
    transformDir: function (o, m, p) {
      var x = p[0], y = p[1], z = p[2];
      o[0] = m[0] * x + m[4] * y + m[8] * z; o[1] = m[1] * x + m[5] * y + m[9] * z; o[2] = m[2] * x + m[6] * y + m[10] * z;
      return o;
    },
    // Inverse-transpose of the upper 3x3, written to a Float32Array(9) (column-major mat3). Returns determinant sign in .det
    normalMat3: function (o, m) {
      var a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
      var b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
      var det = a00 * b01 + a01 * b11 + a02 * b21;
      var id = det ? 1 / det : 0;
      o[0] = b01 * id; o[1] = b11 * id; o[2] = b21 * id;
      o[3] = (-a22 * a01 + a02 * a21) * id; o[4] = (a22 * a00 - a02 * a20) * id; o[5] = (-a21 * a00 + a01 * a20) * id;
      o[6] = (a12 * a01 - a02 * a11) * id; o[7] = (-a12 * a00 + a02 * a10) * id; o[8] = (a11 * a00 - a01 * a10) * id;
      return det;
    }
  };
  var _tmpA = m4.create();

  // Tiny seeded RNG for scenery helpers (render side only, never the sim).
  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // =====================================================================
  // MESH BUILDER
  // Vertex layout (14 floats): pos3, normal3, colour3, outlineNormal3, uv2.
  // Geometry is stored as plain (non-indexed) triangles; outline normals are
  // the welded, averaged normals of each shape so the inverted hull is closed
  // even on hard-edged boxes.
  // =====================================================================
  var STRIDE = 14;

  function Builder() {
    this.data = [];          // flat numbers, STRIDE per vertex
    this._color = [1, 1, 1];
    this._mat = m4.create();
    this._stack = [];
  }
  var BP = Builder.prototype;

  BP.color = function (c) { this._color = c; return this; };
  // push a transform onto the builder stack (xf = {at, rot, scale, mat} or a mat4)
  BP.push = function (xf) {
    this._stack.push(new Float32Array(this._mat));
    var local = (xf && xf.length === 16) ? xf : xfMatrix(xf || {}, m4.create());
    m4.mul(this._mat, this._mat, local);
    return this;
  };
  BP.pop = function () { if (this._stack.length) this._mat = this._stack.pop(); return this; };
  Object.defineProperty(BP, 'vertexCount', { get: function () { return this.data.length / STRIDE; } });
  Object.defineProperty(BP, 'triCount', { get: function () { return this.data.length / STRIDE / 3; } });

  function xfMatrix(o, out) {
    m4.fromTRS(out, o.at, o.rot, o.scale);
    if (o.mat) m4.mul(out, o.mat, out);
    return out;
  }

  var _M = m4.create(), _L = m4.create(), _N9 = new Float32Array(9);
  var _p = [0, 0, 0], _n = [0, 0, 0], _lp = [0, 0, 0], _ln = [0, 0, 0];

  // Core: push local triangles through the shape transform.
  // g = { p:[], n:[], uv:[]|null, c:[]|null (per-vertex colour) }, defaultFlat: shape is faceted by nature
  BP._emit = function (g, o, preScale) {
    o = o || {};
    xfMatrix(o, _L);
    if (preScale) m4.mul(_L, _L, m4.fromTRS(_tmpB, null, null, preScale));
    m4.mul(_M, this._mat, _L);
    var det = m4.normalMat3(_N9, _M);
    var flip = det < 0;
    var col = o.color || this._color, cfn = o.colorFn || null;
    var flat = !!o.flat, noOutline = o.outline === false;
    var P = g.p, Nn = g.n, UV = g.uv, C = g.c;
    var nv = P.length / 3;
    var start = this.data.length;
    var D = this.data;
    var i, k;
    for (i = 0; i < nv; i++) {
      // swap 2nd and 3rd vertex of each triangle when the transform mirrors
      var src = i;
      if (flip) { var r = i % 3; if (r === 1) src = i + 1; else if (r === 2) src = i - 1; }
      _lp[0] = P[src * 3]; _lp[1] = P[src * 3 + 1]; _lp[2] = P[src * 3 + 2];
      _ln[0] = Nn[src * 3]; _ln[1] = Nn[src * 3 + 1]; _ln[2] = Nn[src * 3 + 2];
      m4.transformPoint(_p, _M, _lp);
      var nx = _N9[0] * _ln[0] + _N9[3] * _ln[1] + _N9[6] * _ln[2];
      var ny = _N9[1] * _ln[0] + _N9[4] * _ln[1] + _N9[7] * _ln[2];
      var nz = _N9[2] * _ln[0] + _N9[5] * _ln[1] + _N9[8] * _ln[2];
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      var c = C ? [C[src * 3], C[src * 3 + 1], C[src * 3 + 2]] : (cfn ? cfn(_lp, _ln, src) : col);
      D.push(_p[0], _p[1], _p[2], nx / nl, ny / nl, nz / nl, c[0], c[1], c[2], 0, 0, 0,
        UV ? UV[src * 2] : 0, UV ? UV[src * 2 + 1] : 0);
    }
    // flat shading: one normal per triangle
    if (flat) {
      for (i = start; i < D.length; i += STRIDE * 3) faceNormalInto(D, i, true);
    }
    // outline normals: weld by position, average the distinct normals of the faces meeting there
    if (!noOutline) {
      var map = new Map();
      for (i = start; i < D.length; i += STRIDE * 3) {
        faceNormalInto(D, i, false);
        var fx = _fn[0], fy = _fn[1], fz = _fn[2];
        if (fx === 0 && fy === 0 && fz === 0) continue;
        for (k = 0; k < 3; k++) {
          var vi = i + k * STRIDE;
          var key = Math.round(D[vi] * 2000) + ',' + Math.round(D[vi + 1] * 2000) + ',' + Math.round(D[vi + 2] * 2000);
          var list = map.get(key);
          if (!list) { list = []; map.set(key, list); }
          var dup = false;
          for (var q = 0; q < list.length; q += 3) {
            if (list[q] * fx + list[q + 1] * fy + list[q + 2] * fz > 0.995) { dup = true; break; }
          }
          if (!dup) list.push(fx, fy, fz);
        }
      }
      for (i = start; i < D.length; i += STRIDE) {
        var key2 = Math.round(D[i] * 2000) + ',' + Math.round(D[i + 1] * 2000) + ',' + Math.round(D[i + 2] * 2000);
        var l2 = map.get(key2);
        var sx = 0, sy = 0, sz = 0;
        if (l2) for (var q2 = 0; q2 < l2.length; q2 += 3) { sx += l2[q2]; sy += l2[q2 + 1]; sz += l2[q2 + 2]; }
        var sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (sl > 1e-6) {
          sx /= sl; sy /= sl; sz /= sl;
          // lengthen so every face meeting here moves out by the full thickness (box corner: x1.73), capped
          var minDot = 1;
          for (var q3 = 0; q3 < l2.length; q3 += 3) minDot = Math.min(minDot, sx * l2[q3] + sy * l2[q3 + 1] + sz * l2[q3 + 2]);
          var m = Math.min(1.8, 1 / Math.max(0.55, minDot));
          D[i + 9] = sx * m; D[i + 10] = sy * m; D[i + 11] = sz * m;
        }
      }
    }
    return this;
  };
  var _tmpB = m4.create();
  var _fn = [0, 0, 0];
  function faceNormalInto(D, i, write) {
    var ax = D[i], ay = D[i + 1], az = D[i + 2];
    var bx = D[i + STRIDE] - ax, by = D[i + STRIDE + 1] - ay, bz = D[i + STRIDE + 2] - az;
    var cx = D[i + 2 * STRIDE] - ax, cy = D[i + 2 * STRIDE + 1] - ay, cz = D[i + 2 * STRIDE + 2] - az;
    var nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
    var l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) { _fn[0] = _fn[1] = _fn[2] = 0; return; }
    nx /= l; ny /= l; nz /= l;
    _fn[0] = nx; _fn[1] = ny; _fn[2] = nz;
    if (write) for (var k = 0; k < 3; k++) { var j = i + k * STRIDE; D[j + 3] = nx; D[j + 4] = ny; D[j + 5] = nz; }
  }

  // --- local geometry helpers -------------------------------------------------
  function geo() { return { p: [], n: [], uv: [], c: null }; }
  function pushV(g, p, n, u, v) { g.p.push(p[0], p[1], p[2]); g.n.push(n[0], n[1], n[2]); g.uv.push(u || 0, v || 0); }
  // polygon face (convex, given in any order around); flips winding so the face points along n
  function pushFace(g, pts, n, uvs) {
    var a = pts[0];
    for (var i = 1; i < pts.length - 1; i++) {
      var b = pts[i], c = pts[i + 1];
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      var fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
      var ok = fx * n[0] + fy * n[1] + fz * n[2] >= 0;
      var ua = uvs ? uvs[0] : [0, 0], ub = uvs ? uvs[i] : [0, 0], uc = uvs ? uvs[i + 1] : [0, 0];
      if (ok) { pushV(g, a, n, ua[0], ua[1]); pushV(g, b, n, ub[0], ub[1]); pushV(g, c, n, uc[0], uc[1]); }
      else { pushV(g, a, n, ua[0], ua[1]); pushV(g, c, n, uc[0], uc[1]); pushV(g, b, n, ub[0], ub[1]); }
    }
  }
  // triangle with per-vertex normals; orientation fixed to match the average normal
  function pushTri(g, a, b, c, na, nb, nc, ua, ub, uc) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    var fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    if (fx * fx + fy * fy + fz * fz < 1e-14) return; // degenerate
    var sn = (na[0] + nb[0] + nc[0]) * fx + (na[1] + nb[1] + nc[1]) * fy + (na[2] + nb[2] + nc[2]) * fz;
    ua = ua || [0, 0]; ub = ub || [0, 0]; uc = uc || [0, 0];
    if (sn >= 0) { pushV(g, a, na, ua[0], ua[1]); pushV(g, b, nb, ub[0], ub[1]); pushV(g, c, nc, uc[0], uc[1]); }
    else { pushV(g, a, na, ua[0], ua[1]); pushV(g, c, nc, uc[0], uc[1]); pushV(g, b, nb, ub[0], ub[1]); }
  }
  function pushQuad(g, a, b, c, d, na, nb, nc, nd, ua, ub, uc, ud) {
    pushTri(g, a, b, c, na, nb, nc, ua, ub, uc);
    pushTri(g, a, c, d, na, nc, nd, ua, uc, ud);
  }

  var FACES = [ // normal, u axis, v axis
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]
  ];
  function absDot(a, b) { return Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]); }

  // box({size:[w,h,d]}) centred on the origin
  BP.box = function (o) {
    o = o || {};
    var s = o.size || [1, 1, 1], hs = [s[0] / 2, s[1] / 2, s[2] / 2];
    var g = geo();
    for (var f = 0; f < 6; f++) {
      var n = FACES[f][0], u = FACES[f][1], v = FACES[f][2];
      var hn = absDot(n, hs), hu = absDot(u, hs), hv = absDot(v, hs);
      var pts = [], uvs = [[0, 1], [1, 1], [1, 0], [0, 0]], sg = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (var k = 0; k < 4; k++) {
        var a = sg[k][0] * hu, b = sg[k][1] * hv;
        pts.push([n[0] * hn + u[0] * a + v[0] * b, n[1] * hn + u[1] * a + v[1] * b, n[2] * hn + u[2] * a + v[2] * b]);
      }
      pushFace(g, pts, n, uvs);
    }
    return this._emit(g, o);
  };

  // roundBox({size:[w,h,d], r:0.15, seg:2}) - box with rounded edges and corners (smooth)
  BP.roundBox = function (o) {
    o = o || {};
    var s = o.size || [1, 1, 1], hs = [s[0] / 2, s[1] / 2, s[2] / 2];
    var r = Math.min(o.r == null ? 0.15 : o.r, hs[0], hs[1], hs[2]) * 0.999;
    var seg = Math.max(1, o.seg || 2);
    var inner = [hs[0] - r, hs[1] - r, hs[2] - r];
    var g = geo();
    function coords(h, inn) { // coordinates along one face axis, from -h to h
      var pos = [];
      for (var k = 0; k <= seg; k++) pos.push(inn + r * Math.tan(k / seg * PI / 4));
      var out = [];
      for (var i = pos.length - 1; i >= 0; i--) out.push(-pos[i]);
      if (inn > 1e-6) out.push.apply(out, pos); else out.push.apply(out, pos.slice(1));
      return out;
    }
    function mapPt(q) { // push face point onto the rounded surface
      var ix = Math.max(-inner[0], Math.min(inner[0], q[0])), iy = Math.max(-inner[1], Math.min(inner[1], q[1])), iz = Math.max(-inner[2], Math.min(inner[2], q[2]));
      var dx = q[0] - ix, dy = q[1] - iy, dz = q[2] - iz, l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      var n = [dx / l, dy / l, dz / l];
      return { p: [ix + n[0] * r, iy + n[1] * r, iz + n[2] * r], n: n };
    }
    for (var f = 0; f < 6; f++) {
      var n = FACES[f][0], u = FACES[f][1], v = FACES[f][2];
      var hn = absDot(n, hs), hu = absDot(u, hs), hv = absDot(v, hs);
      var iu = absDot(u, inner), iv = absDot(v, inner);
      var cu = coords(hu, iu), cv = coords(hv, iv);
      var grid = [];
      for (var j = 0; j < cv.length; j++) {
        var row = [];
        for (var i = 0; i < cu.length; i++) {
          var a = cu[i], b = cv[j];
          row.push(mapPt([n[0] * hn + u[0] * a + v[0] * b, n[1] * hn + u[1] * a + v[1] * b, n[2] * hn + u[2] * a + v[2] * b]));
        }
        grid.push(row);
      }
      for (j = 0; j < cv.length - 1; j++) for (i = 0; i < cu.length - 1; i++) {
        var A = grid[j][i], B = grid[j][i + 1], C = grid[j + 1][i + 1], Dd = grid[j + 1][i];
        pushQuad(g, A.p, B.p, C.p, Dd.p, A.n, B.n, C.n, Dd.n);
      }
    }
    return this._emit(g, o);
  };

  // lathe({profile:[[r,y],...], seg:12}) - revolve a profile (bottom to top) around Y.
  // A repeated point in the profile makes a sharp crease there.
  BP.lathe = function (o) {
    var prof = o.profile, seg = Math.max(3, o.seg || 12);
    var g = latheGeo(prof, seg, o.phase || 0);
    return this._emit(g, o);
  };
  function latheGeo(prof, seg, phase) {
    var g = geo();
    var n = prof.length, k, j;
    var sn = []; // per-segment 2D outward normal (null if degenerate)
    var total = 0, lens = [0];
    for (k = 0; k < n - 1; k++) {
      var dr = prof[k + 1][0] - prof[k][0], dy = prof[k + 1][1] - prof[k][1], l = Math.hypot(dr, dy);
      sn.push(l < 1e-9 ? null : [dy / l, -dr / l]);
      total += l; lens.push(total);
    }
    function vn(k, end) {
      var own = sn[k], nb = end ? sn[k + 1] : sn[k - 1];
      // a pole of a round profile (radius 0, steep segment normal) points straight up/down
      if (!nb && prof[end ? k + 1 : k][0] === 0 && Math.abs(own[1]) > 0.7) return [0, own[1] > 0 ? 1 : -1];
      if (!nb) return own;
      var x = own[0] + nb[0], y = own[1] + nb[1], l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    }
    for (k = 0; k < n - 1; k++) {
      if (!sn[k]) continue;
      var a = prof[k], b = prof[k + 1], na = vn(k, false), nb = vn(k, true);
      var va = lens[k] / (total || 1), vb = lens[k + 1] / (total || 1);
      for (j = 0; j < seg; j++) {
        var t0 = phase + j / seg * TAU, t1 = phase + (j + 1) / seg * TAU;
        var s0 = Math.sin(t0), c0 = Math.cos(t0), s1 = Math.sin(t1), c1 = Math.cos(t1);
        var A0 = [a[0] * s0, a[1], a[0] * c0], A1 = [a[0] * s1, a[1], a[0] * c1];
        var B0 = [b[0] * s0, b[1], b[0] * c0], B1 = [b[0] * s1, b[1], b[0] * c1];
        var nA0 = [na[0] * s0, na[1], na[0] * c0], nA1 = [na[0] * s1, na[1], na[0] * c1];
        var nB0 = [nb[0] * s0, nb[1], nb[0] * c0], nB1 = [nb[0] * s1, nb[1], nb[0] * c1];
        var u0 = j / seg, u1 = (j + 1) / seg;
        pushTri(g, A0, A1, B1, nA0, nA1, nB1, [u0, va], [u1, va], [u1, vb]);
        pushTri(g, A0, B1, B0, nA0, nB1, nB0, [u0, va], [u1, vb], [u0, vb]);
      }
    }
    return g;
  }

  function spherePts(r, rings, from, to, yOff) {
    var out = [];
    for (var i = 0; i <= rings; i++) {
      var a = from + (to - from) * i / rings;
      out.push([Math.cos(a) * r, Math.sin(a) * r + (yOff || 0)]);
    }
    out[0][0] = Math.abs(out[0][0]) < 1e-9 ? 0 : out[0][0];
    return out;
  }
  // sphere({r:0.5, seg:12, rings:8})
  BP.sphere = function (o) {
    o = o || {};
    var r = o.r == null ? 0.5 : o.r;
    var prof = spherePts(r, o.rings || 8, -PI / 2, PI / 2);
    prof[0][0] = 0; prof[prof.length - 1][0] = 0;
    return this._emit(latheGeo(prof, o.seg || 12, 0), o);
  };
  // ellipsoid({radii:[rx,ry,rz], seg, rings})
  BP.ellipsoid = function (o) {
    var rr = o.radii || [0.5, 0.5, 0.5];
    var prof = spherePts(1, o.rings || 8, -PI / 2, PI / 2);
    prof[0][0] = 0; prof[prof.length - 1][0] = 0;
    return this._emit(latheGeo(prof, o.seg || 12, 0), o, rr);
  };
  // dome({r, h, seg, rings}) - upper half of an ellipsoid, open at the bottom (hills, helmets)
  BP.dome = function (o) {
    var prof = spherePts(1, o.rings || 5, 0, PI / 2);
    prof[prof.length - 1][0] = 0;
    var r = o.r == null ? 0.5 : o.r, h = o.h == null ? r : o.h;
    return this._emit(latheGeo(prof, o.seg || 12, 0), o, [r, h, o.rz == null ? r : o.rz]);
  };
  // cylinder({r | rBottom,rTop, h, seg:12, caps:true}) centred, axis Y
  BP.cylinder = function (o) {
    o = o || {};
    var rb = o.rBottom != null ? o.rBottom : (o.r != null ? o.r : 0.5), rt = o.rTop != null ? o.rTop : (o.r != null ? o.r : 0.5);
    var h = o.h == null ? 1 : o.h, y0 = -h / 2, y1 = h / 2, caps = o.caps !== false;
    var prof = [];
    if (caps) prof.push([0, y0], [rb, y0]);
    prof.push([rb, y0], [rt, y1]);
    if (caps && rt > 0) prof.push([rt, y1], [0, y1]);
    return this._emit(latheGeo(prof, o.seg || 12, o.phase || 0), o);
  };
  // cone({r, h, seg}) centred, tip at +h/2
  BP.cone = function (o) {
    o = o || {};
    return this.cylinder({ rBottom: o.r == null ? 0.5 : o.r, rTop: 0, h: o.h, seg: o.seg, caps: o.caps, at: o.at, rot: o.rot, scale: o.scale, mat: o.mat, color: o.color, colorFn: o.colorFn, flat: o.flat, outline: o.outline, phase: o.phase });
  };
  // capsule({r, h (total height), seg, rings}) axis Y, centred
  BP.capsule = function (o) {
    o = o || {};
    var r = o.r == null ? 0.3 : o.r, h = Math.max(o.h == null ? 1 : o.h, 2 * r), mid = (h - 2 * r) / 2;
    var rings = o.rings || 4;
    var lo = spherePts(r, rings, -PI / 2, 0, -mid), hi = spherePts(r, rings, 0, PI / 2, mid);
    lo[0][0] = 0; hi[hi.length - 1][0] = 0;
    if (mid <= 1e-9) hi.shift(); // no straight part: avoid a crease at the equator
    return this._emit(latheGeo(lo.concat(hi), o.seg || 12, 0), o);
  };
  // torus({R:0.5, r:0.15, seg:16, tube:8}) ring in the XZ plane around Y
  BP.torus = function (o) {
    o = o || {};
    var R = o.R == null ? 0.5 : o.R, r = o.r == null ? 0.15 : o.r, seg = o.seg || 16, tube = o.tube || 8;
    var g = geo();
    function P(i, j) {
      var t = i / seg * TAU, f = j / tube * TAU;
      var cr = R + r * Math.cos(f);
      return { p: [cr * Math.sin(t), r * Math.sin(f), cr * Math.cos(t)], n: [Math.cos(f) * Math.sin(t), Math.sin(f), Math.cos(f) * Math.cos(t)] };
    }
    for (var i = 0; i < seg; i++) for (var j = 0; j < tube; j++) {
      var A = P(i, j), B = P(i + 1, j), C = P(i + 1, j + 1), Dd = P(i, j + 1);
      pushQuad(g, A.p, B.p, C.p, Dd.p, A.n, B.n, C.n, Dd.n);
    }
    return this._emit(g, o);
  };
  // wedge({size:[w,h,d]}) ramp: base on y=0, centred in X/Z, rising from 0 at -Z to h at +Z
  BP.wedge = function (o) {
    o = o || {};
    var s = o.size || [1, 0.5, 1], x = s[0] / 2, h = s[1], z = s[2] / 2;
    var g = geo();
    var sl = Math.hypot(s[2], h);
    pushFace(g, [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]], [0, -1, 0]);
    pushFace(g, [[-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z]], [0, 0, 1]);
    pushFace(g, [[-x, 0, -z], [x, 0, -z], [x, h, z], [-x, h, z]], [0, s[2] / sl, -h / sl], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    pushFace(g, [[x, 0, -z], [x, 0, z], [x, h, z]], [1, 0, 0]);
    pushFace(g, [[-x, 0, -z], [-x, 0, z], [-x, h, z]], [-1, 0, 0]);
    return this._emit(g, o);
  };
  // prism({shape:[[x,z],...], h}) - extrude a star-shaped 2D outline (in XZ) up the Y axis, centred
  BP.prism = function (o) {
    var sh = o.shape, h = o.h == null ? 0.3 : o.h, y0 = -h / 2, y1 = h / 2, n = sh.length;
    var g = geo(), cx = 0, cz = 0, i;
    for (i = 0; i < n; i++) { cx += sh[i][0]; cz += sh[i][1]; }
    cx /= n; cz /= n;
    for (i = 0; i < n; i++) {
      var a = sh[i], b = sh[(i + 1) % n];
      pushFace(g, [[cx, y1, cz], [a[0], y1, a[1]], [b[0], y1, b[1]]], [0, 1, 0]);
      pushFace(g, [[cx, y0, cz], [a[0], y0, a[1]], [b[0], y0, b[1]]], [0, -1, 0]);
      // side normal: perpendicular to edge, pointing away from the centroid
      var ex = b[0] - a[0], ez = b[1] - a[1], nx = ez, nz = -ex, l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      var mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
      if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
      pushFace(g, [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [nx, 0, nz]);
    }
    return this._emit(g, o);
  };
  // disc({r, seg}) flat circle facing +Y at y=0
  BP.disc = function (o) {
    o = o || {};
    var r = o.r == null ? 0.5 : o.r, seg = o.seg || 16, g = geo(), up = [0, 1, 0];
    for (var i = 0; i < seg; i++) {
      var t0 = i / seg * TAU, t1 = (i + 1) / seg * TAU;
      pushTri(g, [0, 0, 0], [Math.sin(t0) * r, 0, Math.cos(t0) * r], [Math.sin(t1) * r, 0, Math.cos(t1) * r], up, up, up,
        [0.5, 0.5], [0.5 + Math.sin(t0) / 2, 0.5 - Math.cos(t0) / 2], [0.5 + Math.sin(t1) / 2, 0.5 - Math.cos(t1) / 2]);
    }
    return this._emit(g, o);
  };
  // quad({size:[w,d], uv:[repeatU, repeatV], seg}) flat rectangle facing +Y at y=0
  BP.quad = function (o) {
    o = o || {};
    var s = o.size || [1, 1], uv = o.uv || [1, 1], n = Math.max(1, o.seg || 1), g = geo(), up = [0, 1, 0];
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
      var x0 = -s[0] / 2 + s[0] * i / n, x1 = -s[0] / 2 + s[0] * (i + 1) / n;
      var z0 = -s[1] / 2 + s[1] * j / n, z1 = -s[1] / 2 + s[1] * (j + 1) / n;
      var u0 = uv[0] * i / n, u1 = uv[0] * (i + 1) / n, v0 = uv[1] * j / n, v1 = uv[1] * (j + 1) / n;
      pushQuad(g, [x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], up, up, up, up, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
    }
    return this._emit(g, o);
  };

  // --- path helpers (ribbon / extrude) ------------------------------------
  function val(x, i, dflt) { if (x == null) return dflt; if (typeof x === 'function') return x(i); if (typeof x === 'number') return x; return x[i]; }
  // per path point: side vector (driver's right = cross(forward, up)) scaled for mitre, and cumulative distance
  function pathFrames(path, closed) {
    var n = path.length, out = [], dist = [0], i;
    for (i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][2] - path[i - 1][2]));
    var total = dist[n - 1] + (closed ? Math.hypot(path[0][0] - path[n - 1][0], path[0][2] - path[n - 1][2]) : 0);
    function segSide(a, b) {
      var fx = b[0] - a[0], fz = b[2] - a[2], l = Math.hypot(fx, fz) || 1;
      fx /= l; fz /= l;
      return [-fz, fx]; // cross((fx,0,fz),(0,1,0)) = (-fz, 0, fx)
    }
    for (i = 0; i < n; i++) {
      var prev = i > 0 ? path[i - 1] : (closed ? path[n - 1] : null);
      var next = i < n - 1 ? path[i + 1] : (closed ? path[0] : null);
      var s1 = prev ? segSide(prev, path[i]) : null, s2 = next ? segSide(path[i], next) : null;
      var s;
      if (s1 && s2) {
        var x = s1[0] + s2[0], z = s1[1] + s2[1], l = Math.hypot(x, z);
        if (l < 1e-6) s = s2; else {
          s = [x / l, z / l];
          var k = 1 / Math.max(0.35, s[0] * s2[0] + s[1] * s2[1]);
          s = [s[0] * k, s[1] * k];
        }
      } else s = s1 || s2 || [1, 0];
      var fx = (next || path[i])[0] - (prev || path[i])[0], fz = (next || path[i])[2] - (prev || path[i])[2], fl = Math.hypot(fx, fz) || 1;
      out.push({ side: s, fwd: [fx / fl, 0, fz / fl] });
    }
    return { frames: out, dist: dist, total: total };
  }

  // ribbon({path:[[x,y,z],...], closed, from:-8, to:8, y:0, across:1, vScale:8, uRepeat:1, colorFn(seg, acrossIdx)})
  // A flat strip facing up, for roads, shoulders and stripes. Offsets are measured toward the driver's right.
  // UV: u runs 0..uRepeat across, v = distance / vScale along (for closed paths vScale is nudged so the texture loops seamlessly).
  BP.ribbon = function (o) {
    var path = o.path, closed = !!o.closed, n = path.length, across = Math.max(1, o.across || 1);
    var F = pathFrames(path, closed), g = geo(), up = [0, 1, 0];
    var vScale = o.vScale || 8;
    if (closed) vScale = F.total / Math.max(1, Math.round(F.total / vScale));
    var uRep = o.uRepeat == null ? 1 : o.uRepeat, yOff = o.y || 0;
    var cols = o.colorFn ? [] : null;
    var segs = closed ? n : n - 1;
    function P(i, t) {
      var ii = i % n, fr = F.frames[ii], a = val(o.from, ii, -1), b = val(o.to, ii, 1), off = a + (b - a) * t, p = path[ii];
      return [p[0] + fr.side[0] * off, p[1] + yOff, p[2] + fr.side[1] * off];
    }
    for (var i = 0; i < segs; i++) {
      var v0 = F.dist[i] / vScale, v1 = (i + 1 < n ? F.dist[i + 1] : F.total) / vScale;
      for (var k = 0; k < across; k++) {
        var t0 = k / across, t1 = (k + 1) / across;
        var A = P(i, t0), B = P(i, t1), C = P(i + 1, t1), Dd = P(i + 1, t0);
        var before = g.p.length;
        pushQuad(g, A, B, C, Dd, up, up, up, up, [t0 * uRep, v0], [t1 * uRep, v0], [t1 * uRep, v1], [t0 * uRep, v1]);
        if (cols) { var c = o.colorFn(i, k), added = (g.p.length - before) / 3; for (var q = 0; q < added; q++) cols.push(c[0], c[1], c[2]); }
      }
    }
    if (cols) g.c = cols;
    return this._emit(g, Object.assign({}, o, { outline: o.outline === true ? true : false }));
  };

  // extrude({path, closed, shape:[[lateral, up],...] (a closed 2D profile), caps:true, vScale, colorFn(seg, edge)})
  // Sweeps a cross-section along a path: curbs, barriers, rails, logs. Faceted across, smooth along.
  BP.extrude = function (o) {
    var path = o.path, closed = !!o.closed, n = path.length, sh = o.shape.slice(), m = sh.length;
    var area = 0, k;
    for (k = 0; k < m; k++) { var a = sh[k], b = sh[(k + 1) % m]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) sh.reverse(); // make it counter-clockwise in (lateral, up)
    var F = pathFrames(path, closed), g = geo(), vScale = o.vScale || 4;
    var cols = o.colorFn ? [] : null;
    var segs = closed ? n : n - 1;
    function P(i, q) {
      var ii = i % n, fr = F.frames[ii], p = path[ii];
      return [p[0] + fr.side[0] * q[0], p[1] + q[1], p[2] + fr.side[1] * q[0]];
    }
    function N(i, e) { // outward normal of profile edge e at path point i
      var ii = i % n, fr = F.frames[ii], a = sh[e], b = sh[(e + 1) % m];
      var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      var nl = dy / l, nu = -dx / l, sl = Math.hypot(fr.side[0], fr.side[1]) || 1;
      var x = fr.side[0] / sl * nl, z = fr.side[1] / sl * nl;
      return [x, nu, z];
    }
    for (var i = 0; i < segs; i++) {
      var v0 = F.dist[i] / vScale, v1 = (i + 1 < n ? F.dist[i + 1] : F.total) / vScale;
      for (var e = 0; e < m; e++) {
        var q0 = sh[e], q1 = sh[(e + 1) % m];
        var A = P(i, q0), B = P(i, q1), C = P(i + 1, q1), Dd = P(i + 1, q0);
        var n0 = N(i, e), n1 = N(i + 1, e);
        var before = g.p.length;
        pushQuad(g, A, Dd, C, B, n0, n1, n1, n0, [e / m, v0], [e / m, v1], [(e + 1) / m, v1], [(e + 1) / m, v0]);
        if (cols) { var c = o.colorFn(i, e), added = (g.p.length - before) / 3; for (var q = 0; q < added; q++) cols.push(c[0], c[1], c[2]); }
      }
    }
    if (!closed && o.caps !== false) {
      [[0, -1], [n - 1, 1]].forEach(function (end) {
        var fr = F.frames[end[0]], fw = [fr.fwd[0] * end[1], 0, fr.fwd[2] * end[1]];
        var pts = sh.map(function (q) { return P(end[0], q); });
        var before = g.p.length;
        pushFace(g, pts, fw);
        if (cols) { var c = o.colorFn(end[0] === 0 ? 0 : segs - 1, -1), added = (g.p.length - before) / 3; for (var q = 0; q < added; q++) cols.push(c[0], c[1], c[2]); }
      });
    }
    if (cols) g.c = cols;
    return this._emit(g, o);
  };

  // add(otherBuilder, xf) - merge another builder's triangles, transformed by xf {at, rot, scale, mat}
  BP.add = function (other, xf) {
    xfMatrix(xf || {}, _L);
    m4.mul(_M, this._mat, _L);
    var det = m4.normalMat3(_N9, _M);
    var S = other.data, D = this.data, i, k;
    var nv = S.length / STRIDE, flip = det < 0;
    for (i = 0; i < nv; i++) {
      var src = i;
      if (flip) { var r = i % 3; if (r === 1) src = i + 1; else if (r === 2) src = i - 1; }
      var b = src * STRIDE;
      _lp[0] = S[b]; _lp[1] = S[b + 1]; _lp[2] = S[b + 2];
      m4.transformPoint(_p, _M, _lp);
      D.push(_p[0], _p[1], _p[2]);
      for (k = 0; k < 2; k++) { // normal and outline normal through the normal matrix
        var o2 = b + (k === 0 ? 3 : 9);
        var x = S[o2], y = S[o2 + 1], z = S[o2 + 2];
        var nx = _N9[0] * x + _N9[3] * y + _N9[6] * z, ny = _N9[1] * x + _N9[4] * y + _N9[7] * z, nz = _N9[2] * x + _N9[5] * y + _N9[8] * z;
        var ol = Math.hypot(x, y, z), nl = Math.hypot(nx, ny, nz);
        var sc = nl > 1e-9 ? ol / nl : 0;
        if (k === 0) D.push(nx * sc, ny * sc, nz * sc, S[b + 6], S[b + 7], S[b + 8]);
        else D.push(nx * sc, ny * sc, nz * sc, S[b + 12], S[b + 13]);
      }
    }
    return this;
  };

  // recolor every vertex in this builder: fn(pos, normal, colour) -> [r,g,b]
  BP.recolor = function (fn) {
    var D = this.data;
    for (var i = 0; i < D.length; i += STRIDE) {
      var c = fn([D[i], D[i + 1], D[i + 2]], [D[i + 3], D[i + 4], D[i + 5]], [D[i + 6], D[i + 7], D[i + 8]]);
      D[i + 6] = c[0]; D[i + 7] = c[1]; D[i + 8] = c[2];
    }
    return this;
  };

  // build({name, outline:true, dynamic:false}) -> mesh (uploaded to the GPU if a context exists)
  BP.build = function (opts) {
    opts = opts || {};
    var arr = new Float32Array(this.data);
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (var i = 0; i < arr.length; i += STRIDE) for (var k = 0; k < 3; k++) {
      if (arr[i + k] < mn[k]) mn[k] = arr[i + k];
      if (arr[i + k] > mx[k]) mx[k] = arr[i + k];
    }
    if (!arr.length) { mn = [0, 0, 0]; mx = [0, 0, 0]; }
    var c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    var mesh = {
      id: ++meshSeq, name: opts.name || 'mesh', data: arr, count: arr.length / STRIDE, tris: arr.length / STRIDE / 3,
      outline: opts.outline !== false, dynamic: !!opts.dynamic, buffer: null,
      bounds: { min: mn, max: mx, center: c, radius: v3.dist(mn, mx) / 2 }
    };
    uploadMesh(mesh);
    meshes.set(mesh.id, mesh);
    return mesh;
  };
  var meshSeq = 0, meshes = new Map();

  // =====================================================================
  // CONTEXT, SHADERS, TEXTURES
  // =====================================================================
  var gl = null, canvas = null;
  var progLit, progOutline, progSprite, progSky;
  var whiteTex = null, atlasTex = null;
  var textures = new Map(), texSeq = 0;
  var spriteVBO = null, spriteIBO = null, skyVBO = null;
  var MAX_SPRITES = 4096;

  var HEADER = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n';

  var VS_LIT = [
    'attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol; attribute vec2 aUV;',
    'uniform mat4 uModel; uniform mat4 uViewProj; uniform mat3 uNrmMat; uniform vec4 uUVXf;',
    'varying vec3 vN; varying vec3 vCol; varying vec2 vUV; varying vec3 vW;',
    'void main(){ vec4 w = uModel*vec4(aPos,1.0); vW = w.xyz; vN = uNrmMat*aNrm; vCol = aCol;',
    ' vUV = aUV*uUVXf.zw + uUVXf.xy; gl_Position = uViewProj*w; }'
  ].join('\n');
  var FS_LIT = HEADER + [
    'uniform vec3 uLightDir; uniform vec3 uLightCol; uniform vec3 uSkyAmb; uniform vec3 uGroundAmb;',
    'uniform vec3 uEye; uniform vec3 uFogCol; uniform vec4 uFog; uniform vec3 uTint;',
    'uniform float uFlash; uniform float uAlpha; uniform float uTexAmt; uniform float uUnlit; uniform sampler2D uTex;',
    'varying vec3 vN; varying vec3 vCol; varying vec2 vUV; varying vec3 vW;',
    'void main(){',
    ' vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;',
    ' vec4 t = texture2D(uTex, vUV);',
    ' vec3 base = vCol*uTint*mix(vec3(1.0), t.rgb, uTexAmt);',
    ' float d = dot(n, uLightDir)*0.5 + 0.5; d = d*d;',            // half-lambert, squared for a little shape
    ' vec3 amb = mix(uGroundAmb, uSkyAmb, n.y*0.5 + 0.5);',
    ' vec3 V = normalize(uEye - vW); float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0)*0.22;',
    ' vec3 c = base*(amb + uLightCol*d) + rim*uSkyAmb*0.6;',
    ' c = mix(c, base, uUnlit);',
    ' c = mix(c, vec3(1.0), uFlash);',
    ' float f = clamp((length(uEye - vW) - uFog.x)/(uFog.y - uFog.x), 0.0, 1.0); f = f*f*(3.0 - 2.0*f)*uFog.z;',
    ' c = mix(c, uFogCol, f);',
    ' gl_FragColor = vec4(c, uAlpha*mix(1.0, t.a, uTexAmt));',
    '}'
  ].join('\n');

  // Inverted hull: push vertices out along the welded normal (view space), clamp thickness in pixels.
  var VS_OUT = [
    'attribute vec3 aPos; attribute vec3 aOut;',
    'uniform mat4 uModel; uniform mat4 uView; uniform mat4 uProj; uniform mat3 uNrmMat; uniform vec3 uOutline;',
    'varying float vDist;',
    'void main(){',
    ' vec4 w = uModel*vec4(aPos,1.0); vec4 v = uView*w;',
    ' vec3 nw = uNrmMat*aOut; float L = length(aOut);',
    ' vec3 n = (uView*vec4(nw, 0.0)).xyz; float nl = length(n);',
    ' if (nl > 1e-5) n = n/nl*L;',
    ' float z = max(-v.z, 0.05);',
    ' float t = clamp(uOutline.x, uOutline.y*z, uOutline.z*z);',
    ' v.xyz += n*t;',
    ' vDist = length(v.xyz); gl_Position = uProj*v; }'
  ].join('\n');
  var FS_OUT = HEADER + [
    'uniform vec3 uOutCol; uniform vec3 uFogCol; uniform vec4 uFog; uniform float uAlpha;',
    'varying float vDist;',
    'void main(){ float f = clamp((vDist - uFog.x)/(uFog.y - uFog.x), 0.0, 1.0); f = f*f*(3.0 - 2.0*f)*uFog.z;',
    ' gl_FragColor = vec4(mix(uOutCol, uFogCol, f), uAlpha); }'
  ].join('\n');

  // Sprites: premultiplied alpha, fogged; additive sprites fade to nothing in fog.
  var VS_SPR = [
    'attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aUV;',
    'uniform mat4 uViewProj; uniform vec3 uEye;',
    'varying vec2 vUV; varying vec4 vCol; varying float vDist;',
    'void main(){ vUV = aUV; vCol = aCol; vDist = length(aPos - uEye); gl_Position = uViewProj*vec4(aPos,1.0); }'
  ].join('\n');
  var FS_SPR = HEADER + [
    'uniform sampler2D uTex; uniform vec3 uFogCol; uniform vec4 uFog; uniform float uAdd;',
    'varying vec2 vUV; varying vec4 vCol; varying float vDist;',
    'void main(){ vec4 t = texture2D(uTex, vUV); vec4 c = t*vec4(vCol.rgb*vCol.a, vCol.a);',
    ' if (c.a < 0.003 && uAdd < 0.5) discard;',
    ' float f = clamp((vDist - uFog.x)/(uFog.y - uFog.x), 0.0, 1.0)*uFog.z;',
    ' if (uAdd > 0.5) c *= (1.0 - f); else c.rgb = mix(c.rgb, uFogCol*c.a, f);',
    ' gl_FragColor = c; }'
  ].join('\n');

  // Sky: full-screen triangle, gradient, sun disc + glow, cartoon clouds with a soft rim.
  var VS_SKY = [
    'attribute vec3 aPos; uniform mat4 uInvVP; uniform vec3 uEye; varying vec3 vDir;',
    'void main(){ vec4 p = uInvVP*vec4(aPos.xy, 1.0, 1.0); vDir = p.xyz/p.w - uEye; gl_Position = vec4(aPos.xy, 0.9999, 1.0); }'
  ].join('\n');
  var FS_SKY = HEADER + [
    'uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec2 uSun;',
    'uniform vec4 uClouds[8]; uniform vec3 uCloudCol; uniform vec3 uCloudShade; uniform vec3 uCloudEdge;',
    'varying vec3 vDir;',
    'float blob(vec2 q){',
    ' float s = min(min(length(q - vec2(-0.95, -0.05)) - 0.5, length(q - vec2(-0.3, 0.28)) - 0.72),',
    '              min(length(q - vec2(0.45, 0.18)) - 0.62, length(q - vec2(1.05, -0.02)) - 0.45));',
    ' return max(s, -(q.y + 0.38)); }',
    'void main(){',
    ' vec3 d = normalize(vDir); float y = d.y;',
    ' vec3 c = y > 0.0 ? mix(uHorizon, uTop, pow(clamp(y*1.15, 0.0, 1.0), 0.55)) : mix(uHorizon, uBottom, clamp(-y*5.0, 0.0, 1.0));',
    ' float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));',
    ' c += uSunCol*exp(-ang/(uSun.x*2.5))*0.35*uSun.y;',
    ' float disc = 1.0 - smoothstep(uSun.x*0.9, uSun.x, ang);',
    ' c = mix(c, mix(uSunCol, vec3(1.0), 0.45), disc*uSun.y);',
    ' float az = atan(d.x, d.z); float el = asin(clamp(y, -1.0, 1.0));',
    ' for (int i = 0; i < 8; i++) {',
    '  vec4 cl = uClouds[i]; if (cl.z <= 0.0) continue;',
    '  float dx = mod(az - cl.x + 3.14159265, 6.2831853) - 3.14159265;',
    '  vec2 q = vec2(dx*cos(el), el - cl.y)/cl.z;',
    '  float s = blob(q);',
    '  if (s > 0.05) continue;',
    '  float a = 1.0 - smoothstep(-0.015, 0.02, s);',
    '  vec3 cc = mix(uCloudShade, uCloudCol, smoothstep(-0.4, 0.45, q.y));',
    '  cc = mix(uCloudEdge, cc, smoothstep(-0.11, -0.06, s));',
    '  c = mix(c, cc, a*cl.w);',
    ' }',
    ' gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  function compile(vs, fs, name) {
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('SR.gl shader ' + name + ': ' + gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNrm'); gl.bindAttribLocation(p, 2, 'aCol');
    gl.bindAttribLocation(p, 3, 'aOut'); gl.bindAttribLocation(p, 4, 'aUV');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('SR.gl link ' + name + ': ' + gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var info = gl.getActiveUniform(p, i), nm = info.name.replace(/\[0\]$/, '');
      u[nm] = gl.getUniformLocation(p, nm);
    }
    return { p: p, u: u, name: name };
  }

  function uploadMesh(mesh) {
    if (!gl) return;
    if (!mesh.buffer) mesh.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, mesh.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    boundBuffer = null;
  }

  function isPOT(n) { return (n & (n - 1)) === 0; }
  function nextPOT(n) { var p = 1; while (p < n) p *= 2; return p; }
  function makeCanvas(w, h) {
    if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') return new OffscreenCanvas(w, h);
    var c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }

  // canvasTexture(canvas, {repeat:false, mipmap:true, nearest:false, premultiply:false}) -> texture
  // repeat/mipmap need power-of-two sizes: other sizes are rescaled to the next power of two.
  function canvasTexture(cv, o) {
    o = o || {};
    var t = { id: ++texSeq, tex: null, canvas: cv, w: cv.width, h: cv.height, aspect: cv.width / cv.height, opts: o };
    uploadTexture(t);
    textures.set(t.id, t);
    return t;
  }
  function uploadTexture(t) {
    if (!gl) return;
    var o = t.opts, src = t.canvas;
    // mipmaps: forced by mipmap:true or repeat:true, default on for power-of-two canvases, off when mipmap:false
    var wantMip = o.mipmap === false ? false : (o.mipmap === true || !!o.repeat || (isPOT(src.width) && isPOT(src.height)));
    if ((o.repeat || wantMip) && !(isPOT(src.width) && isPOT(src.height))) {
      var c2 = makeCanvas(nextPOT(src.width), nextPOT(src.height));
      c2.getContext('2d').drawImage(src, 0, 0, c2.width, c2.height);
      src = c2;
    }
    if (!t.tex) t.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!o.premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    var wrap = o.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, o.nearest ? gl.NEAREST : gl.LINEAR);
    if (wantMip) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.nearest ? gl.NEAREST_MIPMAP_LINEAR : gl.LINEAR_MIPMAP_LINEAR);
      if (anisoExt && o.repeat) gl.texParameterf(gl.TEXTURE_2D, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, anisoMax));
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, o.nearest ? gl.NEAREST : gl.LINEAR);
    }
    boundTex = null;
  }
  var anisoExt = null, anisoMax = 1;

  // makeTexture(w, h, drawFn(ctx, w, h), opts) -> texture. Draw anything with the 2D canvas API.
  function makeTexture(w, h, draw, o) {
    var cv = makeCanvas(w, h);
    draw(cv.getContext('2d'), w, h);
    return canvasTexture(cv, o);
  }

  // Comic text rendered to a texture (white fill, thick dark outline by default); cached by content.
  var textCache = new Map();
  var FONT = 'ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  function textTexture(str, o) {
    o = o || {};
    var px = o.px || 72, fill = o.color || '#ffffff', stroke = o.stroke || '#2b1d14', sw = o.strokeWidth == null ? Math.round(px * 0.16) : o.strokeWidth;
    var key = str + '|' + px + '|' + fill + '|' + stroke + '|' + sw + '|' + (o.font || '');
    var hit = textCache.get(key);
    if (hit) return hit;
    var font = (o.weight || '900') + ' ' + px + 'px ' + (o.font || FONT);
    var m = makeCanvas(4, 4).getContext('2d');
    m.font = font;
    var w = Math.ceil(m.measureText(str).width + sw * 2 + 8), h = Math.ceil(px * 1.3 + sw * 2);
    var tex = makeTexture(w, h, function (ctx) {
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round'; ctx.miterLimit = 2;
      if (sw > 0) { ctx.lineWidth = sw * 2; ctx.strokeStyle = stroke; ctx.strokeText(str, w / 2, h / 2 + px * 0.04); }
      ctx.fillStyle = fill; ctx.fillText(str, w / 2, h / 2 + px * 0.04);
    }, { premultiply: true, mipmap: false });
    tex.text = str;
    textCache.set(key, tex);
    if (textCache.size > 256) { // keep memory bounded when strings change every frame (timers, scores)
      var oldest = textCache.keys().next().value;
      freeTexture(textCache.get(oldest)); textCache.delete(oldest);
    }
    return tex;
  }

  // --- built-in sprite atlas (512x512, 4x4 cells) ---------------------------
  var SPRITES = ['dot', 'star', 'ring', 'splat', 'puff', 'spark', 'heart', 'circle',
    'bubble', 'drop', 'swirl', 'shadow', 'square', 'smoke', 'streak', 'burst'];
  var FRAMES = {};
  SPRITES.forEach(function (nm, i) {
    var cx = i % 4, cy = (i / 4) | 0, pad = 1 / 512;
    FRAMES[nm] = [cx / 4 + pad, cy / 4 + pad, (cx + 1) / 4 - pad, (cy + 1) / 4 - pad];
  });
  var INK = '#2b1d14';
  function drawAtlas(ctx) {
    var S = 128;
    var rnd = mulberry(42);
    function cell(i, fn) { ctx.save(); ctx.translate((i % 4) * S + S / 2, ((i / 4) | 0) * S + S / 2); fn(); ctx.restore(); }
    function starPath(r1, r2, pts) {
      ctx.beginPath();
      for (var k = 0; k < pts * 2; k++) { var a = k / (pts * 2) * TAU - PI / 2, r = k % 2 ? r2 : r1; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      ctx.closePath();
    }
    ctx.clearRect(0, 0, 512, 512);
    ctx.lineJoin = 'round';
    cell(0, function () { var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 60); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128); });
    cell(1, function () { starPath(54, 24, 5); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke(); ctx.beginPath(); ctx.ellipse(-10, -12, 8, 5, -0.6, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill(); });
    cell(2, function () { ctx.beginPath(); ctx.arc(0, 0, 50, 0, TAU); ctx.lineWidth = 10; ctx.strokeStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 6; ctx.stroke(); });
    cell(3, function () {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, 30, 0, TAU); ctx.fill();
      for (var k = 0; k < 9; k++) { var a = k / 9 * TAU + rnd() * 0.4, d = 30 + rnd() * 22, r = 6 + rnd() * 9; ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.25) * d * 0.8, Math.sin(a - 0.25) * d * 0.8); ctx.lineTo(Math.cos(a + 0.25) * d * 0.8, Math.sin(a + 0.25) * d * 0.8); ctx.fill(); }
    });
    cell(4, function () { ctx.fillStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 10; [[-20, 8, 26], [8, -10, 30], [26, 12, 22], [-2, 18, 24]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0], c[1], c[2], 0, TAU); ctx.fill(); }); });
    cell(5, function () { var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.fillRect(-64, -64, 128, 128); ctx.fillStyle = '#fff'; starPath(58, 7, 4); ctx.fill(); });
    cell(6, function () { ctx.beginPath(); ctx.moveTo(0, 46); ctx.bezierCurveTo(-60, 4, -40, -48, 0, -20); ctx.bezierCurveTo(40, -48, 60, 4, 0, 46); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke(); });
    cell(7, function () { ctx.beginPath(); ctx.arc(0, 0, 50, 0, TAU); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke(); });
    cell(8, function () { ctx.beginPath(); ctx.arc(0, 0, 54, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke(); ctx.beginPath(); ctx.ellipse(-20, -24, 14, 8, -0.7, 0, TAU); ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.fill(); });
    cell(9, function () { ctx.beginPath(); ctx.moveTo(0, -54); ctx.bezierCurveTo(10, -26, 36, 0, 36, 20); ctx.arc(0, 20, 36, 0, PI); ctx.bezierCurveTo(-36, 0, -10, -26, 0, -54); ctx.fillStyle = '#fff'; ctx.fill(); });
    cell(10, function () { ctx.beginPath(); for (var k = 0; k < 60; k++) { var a = k / 60 * TAU * 2.2, r = 4 + k * 0.85; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.strokeStyle = '#fff'; ctx.stroke(); });
    cell(11, function () { var g = ctx.createRadialGradient(0, 0, 0, 0, 0, 62); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 62, 0, TAU); ctx.fill(); });
    cell(12, function () { ctx.fillStyle = '#fff'; ctx.fillRect(-60, -60, 120, 120); });
    cell(13, function () { for (var k = 0; k < 7; k++) { var x = (rnd() - 0.5) * 50, y = (rnd() - 0.5) * 50, r = 18 + rnd() * 16; var g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); } });
    cell(14, function () { var g = ctx.createLinearGradient(-62, 0, 62, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 62, 7, 0, 0, TAU); ctx.fill(); });
    cell(15, function () { starPath(58, 34, 11); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke(); });
  }

  // =====================================================================
  // INIT / RESIZE / CONTEXT LOSS
  // =====================================================================
  var dprCap = 2, cssW = 1, cssH = 1;
  G.ok = false;

  function init(cv, o) {
    o = o || {};
    canvas = cv;
    dprCap = o.dprCap || 2;
    var attrs = { antialias: o.antialias !== false, alpha: false, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: !!o.preserveDrawingBuffer, powerPreference: 'high-performance' };
    try { gl = cv.getContext('webgl', attrs) || cv.getContext('experimental-webgl', attrs); } catch (e) { gl = null; }
    if (!gl) { G.ok = false; failMessage(cv, o); return false; }
    G.gl = gl; G.canvas = cv;
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); G.lost = true; }, false);
    cv.addEventListener('webglcontextrestored', function () { G.lost = false; setupGL(); }, false);
    setupGL();
    G.ok = true;
    resize();
    return true;
  }
  function setupGL() {
    anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    if (anisoExt) anisoMax = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
    progLit = compile(VS_LIT, FS_LIT, 'lit');
    progOutline = compile(VS_OUT, FS_OUT, 'outline');
    progSprite = compile(VS_SPR, FS_SPR, 'sprite');
    progSky = compile(VS_SKY, FS_SKY, 'sky');
    curProg = null; boundBuffer = null; boundTex = null; attrMode = -1;
    // white 1x1 for untextured draws
    whiteTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, whiteTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    // sprite buffers: dynamic vertices, static quad indices
    spriteVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteVBO);
    gl.bufferData(gl.ARRAY_BUFFER, spriteVerts.byteLength, gl.DYNAMIC_DRAW);
    spriteIBO = gl.createBuffer();
    var idx = new Uint16Array(MAX_SPRITES * 6);
    for (var i = 0; i < MAX_SPRITES; i++) { idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6); }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, spriteIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    skyVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, skyVBO);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), gl.STATIC_DRAW);
    // re-upload everything that already exists (context restore)
    meshes.forEach(function (m) { m.buffer = null; uploadMesh(m); });
    textures.forEach(function (t) { t.tex = null; uploadTexture(t); });
    if (!atlasTex) { var cv = makeCanvas(512, 512); drawAtlas(cv.getContext('2d')); atlasTex = canvasTexture(cv, { premultiply: true, mipmap: true }); atlasTex.atlas = true; }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); cullState = 1;
  }
  function failMessage(cv, o) {
    if (o.onFail) { o.onFail(); return; }
    if (typeof document === 'undefined' || !cv.parentNode) return;
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:12px;background:#ffe9b8;color:#2b1d14;font:800 26px ui-rounded,"Trebuchet MS",sans-serif;text-align:center;padding:24px;z-index:50';
    d.innerHTML = '<div style="font-size:64px">&#128663;&#128168;</div><div>Oops! This browser can\'t draw the race track.</div><div style="font-size:18px;font-weight:600">Try a newer browser, or ask a grown-up to turn on hardware acceleration.</div>';
    cv.parentNode.appendChild(d);
  }
  // Resize the drawing buffer to the canvas' CSS size times min(devicePixelRatio, cap). Returns true if it changed.
  function resize(cap) {
    if (!canvas) return false;
    if (cap) dprCap = cap;
    var dpr = Math.min((typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1) || 1, dprCap);
    cssW = canvas.clientWidth || canvas.width || 1; cssH = canvas.clientHeight || canvas.height || 1;
    var w = Math.max(1, Math.round(cssW * dpr)), h = Math.max(1, Math.round(cssH * dpr));
    G.dpr = dpr; G.cssWidth = cssW; G.cssHeight = cssH;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; G.width = w; G.height = h; return true; }
    G.width = w; G.height = h;
    return false;
  }

  // =====================================================================
  // CAMERA
  // =====================================================================
  function Camera(o) {
    o = o || {};
    this.pos = o.pos || [0, 5, -10]; this.target = o.target || [0, 0, 0]; this.up = o.up || [0, 1, 0];
    this.fov = o.fov || 1.05; this.near = o.near || 0.3; this.far = o.far || 900; this.aspect = 1;
    this.view = m4.create(); this.proj = m4.create(); this.viewProj = m4.create(); this.invViewProj = m4.create();
    this.rect = { x: 0, y: 0, w: 1, h: 1 }; this.px = { x: 0, y: 0, w: 1, h: 1 };
  }
  Camera.prototype.lookAt = function (eye, target, up) {
    v3.copy(this.pos, eye); v3.copy(this.target, target); if (up) v3.copy(this.up, up); return this;
  };
  Camera.prototype.update = function (aspect) {
    if (aspect) this.aspect = aspect;
    m4.lookAt(this.view, this.pos, this.target, this.up);
    m4.perspective(this.proj, this.fov, this.aspect, this.near, this.far);
    m4.mul(this.viewProj, this.proj, this.view);
    m4.invert(this.invViewProj, this.viewProj);
    return this;
  };
  // world point -> CSS pixels relative to the canvas (uses the rect of this camera's last render)
  Camera.prototype.project = function (p, out) {
    out = out || {};
    var m = this.viewProj, x = p[0], y = p[1], z = p[2];
    var cx = m[0] * x + m[4] * y + m[8] * z + m[12], cy = m[1] * x + m[5] * y + m[9] * z + m[13], cw = m[3] * x + m[7] * y + m[11] * z + m[15];
    out.visible = cw > 0.01;
    var nx = cx / (cw || 1e-6), ny = cy / (cw || 1e-6);
    out.x = (this.rect.x + (nx * 0.5 + 0.5) * this.rect.w) * cssW;
    out.y = (this.rect.y + (0.5 - ny * 0.5) * this.rect.h) * cssH;
    out.depth = cw;
    out.visible = out.visible && nx > -1.2 && nx < 1.2 && ny > -1.2 && ny < 1.2;
    return out;
  };

  // =====================================================================
  // LIGHTING, FOG, SKY STATE
  // =====================================================================
  // balanced so a fully lit white face is ~1.15 and a face turned away ~0.5 (colours stay rich, not pastel)
  var light = { dir: v3.normalize([0, 0, 0], [0.45, 0.8, 0.35]), color: [0.78, 0.74, 0.66], sky: [0.44, 0.48, 0.56], ground: [0.32, 0.29, 0.27] };
  var fog = { color: [0.78, 0.88, 0.98], near: 120, far: 460 };
  var sky = {
    enabled: true, top: [0.32, 0.6, 0.95], horizon: [0.8, 0.9, 1.0], bottom: [0.72, 0.8, 0.7],
    sunDir: v3.normalize([0, 0, 0], [0.45, 0.35, 0.6]), sunColor: [1.0, 0.92, 0.6], sunSize: 0.06, sunOn: 1,
    clouds: new Float32Array(32), cloudBase: [], cloudSpeed: 0.004,
    cloudColor: [1, 1, 1], cloudShade: [0.84, 0.9, 1.0], cloudEdge: [0.55, 0.68, 0.86]
  };
  var outlineCfg = { enabled: true, thickness: 0.05, minPx: 1.1, maxPx: 3.5, color: [0.12, 0.08, 0.07] };

  // setLight({dir:[x,y,z] (toward the light), color, sky (ambient from above), ground (ambient from below)})
  function setLight(o) {
    if (o.dir) v3.normalize(light.dir, o.dir);
    if (o.color) light.color = o.color.slice();
    if (o.sky) light.sky = o.sky.slice();
    if (o.ground) light.ground = o.ground.slice();
  }
  function setFog(color, near, far) {
    if (color) fog.color = color.slice();
    if (near != null) fog.near = near;
    if (far != null) fog.far = Math.max(far, (near || fog.near) + 1);
  }
  // setSky({top, horizon, bottom, sun:{dir, color, size} | false, clouds:{count, seed, speed, color, shade, edge, minEl, maxEl, size} | false,
  //         enabled, fogMatches:true})
  function setSky(o) {
    o = o || {};
    if (o.enabled != null) sky.enabled = o.enabled;
    if (o.top) sky.top = o.top.slice();
    if (o.horizon) sky.horizon = o.horizon.slice();
    if (o.bottom) sky.bottom = o.bottom.slice();
    if (o.sun === false) sky.sunOn = 0;
    else if (o.sun) {
      sky.sunOn = 1;
      if (o.sun.dir) v3.normalize(sky.sunDir, o.sun.dir);
      if (o.sun.color) sky.sunColor = o.sun.color.slice();
      if (o.sun.size) sky.sunSize = o.sun.size;
    }
    if (o.clouds === false) sky.cloudBase = [];
    else if (o.clouds) {
      var c = o.clouds, rnd = mulberry(c.seed || 3), n = Math.min(8, c.count == null ? 5 : c.count);
      sky.cloudBase = [];
      for (var i = 0; i < n; i++) {
        sky.cloudBase.push([(i + rnd() * 0.7) / n * TAU, (c.minEl || 0.1) + rnd() * ((c.maxEl || 0.34) - (c.minEl || 0.1)), (c.size || 0.075) * (0.7 + rnd() * 0.6), 1]);
      }
      if (c.speed != null) sky.cloudSpeed = c.speed;
      if (c.color) sky.cloudColor = c.color.slice();
      if (c.shade) sky.cloudShade = c.shade.slice();
      if (c.edge) sky.cloudEdge = c.edge.slice();
    }
    if (o.fogMatches !== false && o.horizon) fog.color = o.horizon.slice();
  }
  // setOutline({enabled, thickness (metres), minPx, maxPx, color})
  function setOutline(o) { for (var k in o) if (o[k] != null) outlineCfg[k] = Array.isArray(o[k]) ? o[k].slice() : o[k]; }

  // =====================================================================
  // DRAW LIST
  // =====================================================================
  var drawPool = [], drawCount = 0;
  var sprCount = 0, SPR_STRIDE = 14;
  var sprData = new Float32Array(MAX_SPRITES * 4 * SPR_STRIDE);  // submitted sprites (grows)
  var sprTex = [];                                                 // texture object per sprite
  var spriteVerts = new Float32Array(MAX_SPRITES * 4 * 9);        // GPU staging: pos3 col4 uv2
  var frameTime = 0;
  var stats = { drawCalls: 0, triangles: 0, sprites: 0, meshes: 0, renders: 0, culled: 0 };

  function beginFrame(t) {
    if (t != null) frameTime = t;
    drawCount = 0; sprCount = 0; sprTex.length = 0;
    stats.drawCalls = 0; stats.triangles = 0; stats.sprites = 0; stats.meshes = 0; stats.renders = 0; stats.culled = 0;
    if (!gl) return;
    resize();
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(fog.color[0], fog.color[1], fog.color[2], 1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
  function endFrame() { /* lists are reset by the next beginFrame so stats stay readable */ }

  // draw(mesh, model|null, opts) - queue a mesh. The model matrix is copied, so a scratch matrix may be reused.
  // opts: tint [r,g,b], flash 0..1, alpha 0..1, outline bool|thickness(m), outlineColor, tex (texture),
  //       uvOffset [u,v], uvScale [u,v], unlit bool, fog 0..1 (multiplier), cull bool (false = double sided),
  //       blend 'normal'|'add', depthWrite bool, offset (polygon offset units, decals), view (only in render(..., viewId)), order (transparent sort bias)
  function draw(mesh, model, o) {
    if (!mesh || !mesh.count) return;
    var r = drawPool[drawCount];
    if (!r) { r = drawPool[drawCount] = { m: m4.create(), nm: new Float32Array(9), tint: [1, 1, 1], uv: [0, 0, 1, 1], oc: [0, 0, 0] }; }
    drawCount++;
    o = o || EMPTY;
    r.mesh = mesh;
    if (model) r.m.set(model); else m4.identity(r.m);
    m4.normalMat3(r.nm, r.m);
    var t = o.tint; if (t) { r.tint[0] = t[0]; r.tint[1] = t[1]; r.tint[2] = t[2]; } else { r.tint[0] = r.tint[1] = r.tint[2] = 1; }
    r.flash = o.flash || 0;
    r.alpha = o.alpha == null ? 1 : o.alpha;
    var ol = o.outline == null ? mesh.outline : o.outline;
    r.outline = ol === true ? outlineCfg.thickness : (ol ? +ol : 0);
    var oc = o.outlineColor || outlineCfg.color; r.oc[0] = oc[0]; r.oc[1] = oc[1]; r.oc[2] = oc[2];
    r.tex = o.tex || null;
    r.uv[0] = o.uvOffset ? o.uvOffset[0] : 0; r.uv[1] = o.uvOffset ? o.uvOffset[1] : 0;
    r.uv[2] = o.uvScale ? o.uvScale[0] : 1; r.uv[3] = o.uvScale ? o.uvScale[1] : 1;
    r.unlit = o.unlit ? 1 : 0;
    r.fog = o.fog == null ? 1 : o.fog;
    r.cull = o.cull !== false;
    r.add = o.blend === 'add';
    r.transparent = r.alpha < 0.999 || r.add || !!o.transparent;
    r.depthWrite = o.depthWrite == null ? !r.transparent : !!o.depthWrite;
    r.offset = o.offset || 0;
    r.view = o.view == null ? -1 : o.view;
    r.order = o.order || 0;
    stats.meshes++;
  }
  var EMPTY = {};

  // sprite({x,y,z | pos, size (height in m), w (width, default size*aspect), rot, color, alpha, tex ('star' or a texture),
  //         blend 'normal'|'add', ground bool (lies flat on XZ, rot = yaw), view})
  function sprite(o) {
    if (sprCount >= MAX_SPRITES * 4) return;
    var tex = o.tex == null ? 'dot' : o.tex, frame = -1, tobj;
    if (typeof tex === 'string') { tobj = atlasTex; frame = SPRITES.indexOf(tex); if (frame < 0) frame = 0; }
    else tobj = tex;
    if (!tobj) return;
    var i = sprCount * SPR_STRIDE;
    if (i + SPR_STRIDE > sprData.length) { var nd = new Float32Array(sprData.length * 2); nd.set(sprData); sprData = nd; }
    var p = o.pos, size = o.size == null ? 1 : o.size;
    var aspect = frame >= 0 ? 1 : (tobj.aspect || 1);
    var c = o.color || WHITE;
    sprData[i] = p ? p[0] : o.x || 0; sprData[i + 1] = p ? p[1] : o.y || 0; sprData[i + 2] = p ? p[2] : o.z || 0;
    sprData[i + 3] = o.w == null ? size * aspect : o.w; sprData[i + 4] = o.h == null ? size : o.h;
    sprData[i + 5] = o.rot || 0;
    sprData[i + 6] = c[0]; sprData[i + 7] = c[1]; sprData[i + 8] = c[2]; sprData[i + 9] = o.alpha == null ? 1 : o.alpha;
    sprData[i + 10] = frame;
    sprData[i + 11] = (o.blend === 'add' ? 1 : 0) + (o.ground ? 2 : 0);
    sprData[i + 12] = o.view == null ? -1 : o.view;
    sprData[i + 13] = 0;
    sprTex[sprCount] = tobj;
    sprCount++;
    stats.sprites++;
  }
  var WHITE = [1, 1, 1], SHADOW_COL = [0.1, 0.08, 0.12];
  // blob shadow on the ground (radius in m)
  function shadow(x, y, z, radius, alpha) {
    sprite({ x: x, y: (y || 0) + 0.03, z: z, size: radius * 2, tex: 'shadow', color: SHADOW_COL, alpha: alpha == null ? 0.35 : alpha, ground: true });
  }
  // comic text sprite: text('HONK!', x, y, z, heightMetres, {color:'#ffd23f', stroke, px, alpha, rot, view})
  function text(str, x, y, z, size, o) {
    o = o || {};
    var t = textTexture(str, o);
    sprite({ x: x, y: y, z: z, size: size || 1, tex: t, alpha: o.alpha, rot: o.rot, view: o.view, color: o.tint });
  }

  // =====================================================================
  // RENDER (one call per camera / viewport)
  // =====================================================================
  var curProg = null, boundBuffer = null, boundTex = null, attrMode = -1, cullState = 1;
  function useProg(p) { if (curProg !== p) { gl.useProgram(p.p); curProg = p; } }
  function setAttrMode(mode) { // 0 mesh (all 5), 1 sprite (0,2,4), 2 sky (0)
    if (attrMode === mode) return;
    var on = mode === 0 ? [1, 1, 1, 1, 1] : mode === 1 ? [1, 0, 1, 0, 1] : [1, 0, 0, 0, 0];
    for (var i = 0; i < 5; i++) { if (on[i]) gl.enableVertexAttribArray(i); else gl.disableVertexAttribArray(i); }
    attrMode = mode;
  }
  function bindMesh(mesh) {
    setAttrMode(0);
    if (boundBuffer === mesh.buffer) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    var S = STRIDE * 4;
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, S, 24);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, S, 36);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, S, 48);
    boundBuffer = mesh.buffer;
  }
  function bindTex(t) { if (boundTex !== t) { gl.bindTexture(gl.TEXTURE_2D, t); boundTex = t; } }
  function setCull(mode) { // 0 none, 1 back, 2 front
    if (cullState === mode) return;
    if (mode === 0) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(mode === 1 ? gl.BACK : gl.FRONT); }
    cullState = mode;
  }

  var _sortList = [], _transList = [], _eye = [0, 0, 0];
  var _fogVec = new Float32Array(4);

  // render(camera, rect = {x,y,w,h} as fractions of the canvas with origin top-left, viewId)
  function render(cam, rect, viewId) {
    if (!gl || G.lost) return;
    rect = rect || FULL;
    viewId = viewId == null ? -1 : viewId;
    var W = canvas.width, H = canvas.height;
    var px = Math.round(rect.x * W), pw = Math.round((rect.x + rect.w) * W) - px;
    var py = H - Math.round((rect.y + rect.h) * H), ph = H - Math.round(rect.y * H) - py;
    cam.rect.x = rect.x; cam.rect.y = rect.y; cam.rect.w = rect.w; cam.rect.h = rect.h;
    cam.px.x = px; cam.px.y = py; cam.px.w = pw; cam.px.h = ph;
    cam.update(pw / Math.max(1, ph));
    gl.viewport(px, py, pw, ph);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(px, py, pw, ph);
    gl.depthMask(true);
    gl.clearColor(fog.color[0], fog.color[1], fog.color[2], 1);
    gl.clear(gl.DEPTH_BUFFER_BIT | (sky.enabled ? 0 : gl.COLOR_BUFFER_BIT));
    stats.renders++;
    v3.copy(_eye, cam.pos);
    _fogVec[0] = fog.near; _fogVec[1] = fog.far;

    if (sky.enabled) drawSky(cam);

    // split the list (meshes whose bounding sphere is outside this camera's view are skipped:
    // karts behind the chase camera, scenery on the far side of the loop, the other player's half)
    _sortList.length = 0; _transList.length = 0;
    var i, r;
    cullSetup(cam);
    for (i = 0; i < drawCount; i++) {
      r = drawPool[i];
      if (r.view !== -1 && r.view !== viewId) continue;
      if (culled(r)) { stats.culled++; continue; }
      if (r.transparent) {
        var dx = r.m[12] + r.mesh.bounds.center[0] - _eye[0], dy = r.m[13] + r.mesh.bounds.center[1] - _eye[1], dz = r.m[14] + r.mesh.bounds.center[2] - _eye[2];
        r.dist = dx * dx + dy * dy + dz * dz - r.order * 1e6;
        _transList.push(r);
      } else _sortList.push(r);
    }
    _sortList.sort(byState);
    _transList.sort(byDistDesc);

    gl.disable(gl.BLEND); gl.depthMask(true);
    // 1. opaque fills
    useLit(cam);
    for (i = 0; i < _sortList.length; i++) drawLit(_sortList[i]);
    // 2. outlines (inverted hull, front faces culled)
    if (outlineCfg.enabled) {
      var started = false;
      for (i = 0; i < _sortList.length; i++) {
        r = _sortList[i];
        if (!r.outline) continue;
        if (!started) { useOutline(cam, ph); started = true; }
        drawOutline(r);
      }
    }
    // 3. ground sprites (shadows, puddles, rings)
    drawSprites(cam, viewId, true);
    // 4. transparent meshes, back to front
    if (_transList.length) {
      useLit(cam);
      gl.enable(gl.BLEND);
      for (i = 0; i < _transList.length; i++) {
        r = _transList[i];
        if (r.add) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(r.depthWrite);
        drawLit(r);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    // 5. billboards (normal blend sorted back to front, then additive)
    drawSprites(cam, viewId, false);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    setCull(1);
  }
  var FULL = { x: 0, y: 0, w: 1, h: 1 };
  var _cV = null, _cTX = 1, _cTY = 1, _cNX = 1, _cNY = 1;
  function cullSetup(cam) {
    _cV = cam.view;
    _cTY = Math.tan((cam.fov || 1) / 2); _cTX = _cTY * (cam.aspect || 1);
    _cNX = 1 / Math.sqrt(1 + _cTX * _cTX); _cNY = 1 / Math.sqrt(1 + _cTY * _cTY);
  }
  function culled(r) {
    var b = r.mesh.bounds, m = r.m, V = _cV;
    if (!b || !V || !(b.radius < 1e5)) return false;
    var c = b.center;
    var x = m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12], y = m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13], z = m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14];
    var s2 = Math.max(m[0] * m[0] + m[1] * m[1] + m[2] * m[2], m[4] * m[4] + m[5] * m[5] + m[6] * m[6], m[8] * m[8] + m[9] * m[9] + m[10] * m[10]);
    var rad = b.radius * Math.sqrt(s2) + 0.6;                                   /* + room for the outline hull */
    var vx = V[0] * x + V[4] * y + V[8] * z + V[12], vy = V[1] * x + V[5] * y + V[9] * z + V[13];
    var d = -(V[2] * x + V[6] * y + V[10] * z + V[14]);
    if (d < -rad) return true;                                                  /* wholly behind the camera */
    if ((Math.abs(vx) - d * _cTX) * _cNX > rad) return true;                    /* left / right of the view */
    if ((Math.abs(vy) - d * _cTY) * _cNY > rad) return true;                    /* above / below */
    return false;
  }
  function byState(a, b) {
    var ta = a.tex ? a.tex.id : 0, tb = b.tex ? b.tex.id : 0;
    if (ta !== tb) return ta - tb;
    return a.mesh.id - b.mesh.id;
  }
  function byDistDesc(a, b) { return b.dist - a.dist; }

  function useLit(cam) {
    useProg(progLit);
    var u = progLit.u;
    gl.uniformMatrix4fv(u.uViewProj, false, cam.viewProj);
    gl.uniform3fv(u.uLightDir, light.dir); gl.uniform3fv(u.uLightCol, light.color);
    gl.uniform3fv(u.uSkyAmb, light.sky); gl.uniform3fv(u.uGroundAmb, light.ground);
    gl.uniform3fv(u.uEye, _eye); gl.uniform3fv(u.uFogCol, fog.color);
    gl.uniform1i(u.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);
  }
  function drawLit(r) {
    var u = progLit.u;
    bindMesh(r.mesh);
    gl.uniformMatrix4fv(u.uModel, false, r.m);
    gl.uniformMatrix3fv(u.uNrmMat, false, r.nm);
    gl.uniform3fv(u.uTint, r.tint);
    gl.uniform4fv(u.uUVXf, r.uv);
    gl.uniform1f(u.uFlash, r.flash); gl.uniform1f(u.uAlpha, r.alpha); gl.uniform1f(u.uUnlit, r.unlit);
    _fogVec[2] = r.fog; gl.uniform4fv(u.uFog, _fogVec);
    if (r.tex) { bindTex(r.tex.tex); gl.uniform1f(u.uTexAmt, 1); } else { bindTex(whiteTex); gl.uniform1f(u.uTexAmt, 0); }
    setCull(r.cull ? 1 : 0);
    if (r.offset) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-r.offset, -r.offset); }
    gl.drawArrays(gl.TRIANGLES, 0, r.mesh.count);
    if (r.offset) gl.disable(gl.POLYGON_OFFSET_FILL);
    stats.drawCalls++; stats.triangles += r.mesh.tris;
  }
  var _outVec = new Float32Array(3);
  function useOutline(cam, ph) {
    useProg(progOutline);
    var u = progOutline.u;
    gl.uniformMatrix4fv(u.uView, false, cam.view);
    gl.uniformMatrix4fv(u.uProj, false, cam.proj);
    gl.uniform3fv(u.uFogCol, fog.color);
    // metres per pixel at distance 1
    var pxScale = 2 * Math.tan(cam.fov / 2) / Math.max(1, ph);
    var d = G.dpr || 1;
    _outVec[1] = outlineCfg.minPx * d * pxScale; _outVec[2] = outlineCfg.maxPx * d * pxScale;
    setCull(2);
  }
  function drawOutline(r) {
    var u = progOutline.u;
    bindMesh(r.mesh);
    gl.uniformMatrix4fv(u.uModel, false, r.m);
    gl.uniformMatrix3fv(u.uNrmMat, false, r.nm);
    _outVec[0] = r.outline; gl.uniform3fv(u.uOutline, _outVec);
    gl.uniform3fv(u.uOutCol, r.oc);
    gl.uniform1f(u.uAlpha, 1);
    _fogVec[2] = r.fog; gl.uniform4fv(u.uFog, _fogVec);
    gl.drawArrays(gl.TRIANGLES, 0, r.mesh.count);
    stats.drawCalls++; stats.triangles += r.mesh.tris;
  }

  var _cloudArr = new Float32Array(32), _sunVec = new Float32Array(2);
  function drawSky(cam) {
    useProg(progSky);
    var u = progSky.u;
    setAttrMode(2);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyVBO); boundBuffer = skyVBO;
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    // sky direction must not include camera translation drift: pass the full inverse and the eye
    gl.uniformMatrix4fv(u.uInvVP, false, cam.invViewProj);
    gl.uniform3fv(u.uEye, cam.pos);
    gl.uniform3fv(u.uTop, sky.top); gl.uniform3fv(u.uHorizon, sky.horizon); gl.uniform3fv(u.uBottom, sky.bottom);
    gl.uniform3fv(u.uSunDir, sky.sunDir); gl.uniform3fv(u.uSunCol, sky.sunColor);
    _sunVec[0] = sky.sunSize; _sunVec[1] = sky.sunOn; gl.uniform2fv(u.uSun, _sunVec);
    _cloudArr.fill(0);
    for (var i = 0; i < sky.cloudBase.length; i++) {
      var c = sky.cloudBase[i];
      _cloudArr[i * 4] = c[0] + frameTime * sky.cloudSpeed * (0.7 + (i % 3) * 0.2); _cloudArr[i * 4 + 1] = c[1]; _cloudArr[i * 4 + 2] = c[2]; _cloudArr[i * 4 + 3] = c[3];
    }
    gl.uniform4fv(u.uClouds, _cloudArr);
    gl.uniform3fv(u.uCloudCol, sky.cloudColor); gl.uniform3fv(u.uCloudShade, sky.cloudShade); gl.uniform3fv(u.uCloudEdge, sky.cloudEdge);
    gl.depthMask(false); gl.disable(gl.DEPTH_TEST); setCull(0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    stats.drawCalls++; stats.triangles += 1;
  }

  // --- sprite batching -----------------------------------------------------
  var _sprIdx = [], _sprDepth = new Float32Array(MAX_SPRITES * 4);
  function drawSprites(cam, viewId, groundPass) {
    if (!sprCount) return;
    var V = cam.view, i, f;
    _sprIdx.length = 0;
    for (i = 0; i < sprCount; i++) {
      var b = i * SPR_STRIDE;
      f = sprData[b + 11];
      var isGround = (f & 2) !== 0;
      if (isGround !== groundPass) continue;
      var vw = sprData[b + 12];
      if (vw !== -1 && vw !== viewId) continue;
      // view-space depth (positive = in front)
      _sprDepth[i] = -(V[2] * sprData[b] + V[6] * sprData[b + 1] + V[10] * sprData[b + 2] + V[14]);
      if (!isGround && _sprDepth[i] < cam.near) continue;
      _sprIdx.push(i);
    }
    if (!_sprIdx.length) return;
    if (!groundPass) _sprIdx.sort(function (a, b) {
      var fa = sprData[a * SPR_STRIDE + 11] & 1, fb = sprData[b * SPR_STRIDE + 11] & 1;
      if (fa !== fb) return fa - fb;              // normal first, additive last
      if (fa) return sprTex[a].id - sprTex[b].id; // additive: group by texture
      return _sprDepth[b] - _sprDepth[a];         // normal: back to front
    });
    useProg(progSprite);
    var u = progSprite.u;
    gl.uniformMatrix4fv(u.uViewProj, false, cam.viewProj);
    gl.uniform3fv(u.uEye, _eye); gl.uniform3fv(u.uFogCol, fog.color);
    _fogVec[2] = 1; gl.uniform4fv(u.uFog, _fogVec);
    gl.uniform1i(u.uTex, 0);
    setAttrMode(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, spriteVBO); boundBuffer = spriteVBO;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, spriteIBO);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 36, 28);
    gl.enable(gl.BLEND); gl.depthMask(false); setCull(0);
    if (groundPass) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -4); }
    // camera right / up from the view matrix rows
    var rx = V[0], ry = V[4], rz = V[8], ux = V[1], uy = V[5], uz = V[9];
    var n = 0, curT = null, curAdd = -1;
    function flush() {
      if (!n) return;
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, spriteVerts.subarray(0, n * 36));
      bindTex(curT.tex);
      gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_SHORT, 0);
      stats.drawCalls++; stats.triangles += n * 2;
      n = 0;
    }
    for (var k = 0; k < _sprIdx.length; k++) {
      var s = _sprIdx[k], b2 = s * SPR_STRIDE, t = sprTex[s], add = sprData[b2 + 11] & 1;
      if (t !== curT || add !== curAdd || n >= MAX_SPRITES) {
        flush();
        if (add !== curAdd) {
          if (add) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          gl.uniform1f(u.uAdd, add);
          curAdd = add;
        }
        curT = t;
      }
      var x = sprData[b2], y = sprData[b2 + 1], z = sprData[b2 + 2], hw = sprData[b2 + 3] / 2, hh = sprData[b2 + 4] / 2, rot = sprData[b2 + 5];
      var c = Math.cos(rot), sn = Math.sin(rot);
      var fr = sprData[b2 + 10], u0 = 0, v0 = 0, u1 = 1, v1 = 1;
      if (fr >= 0) { var F = FRAMES[SPRITES[fr]]; u0 = F[0]; v0 = F[1]; u1 = F[2]; v1 = F[3]; }
      var ax, ay, az, bx, by, bz; // half-axes
      if (groundPass) {
        // lies on XZ; rot is a yaw. right = (cos, 0, -sin), forward = (sin, 0, cos)
        ax = c * hw; ay = 0; az = -sn * hw; bx = sn * hh; by = 0; bz = c * hh;
      } else {
        ax = (rx * c + ux * sn) * hw; ay = (ry * c + uy * sn) * hw; az = (rz * c + uz * sn) * hw;
        bx = (ux * c - rx * sn) * hh; by = (uy * c - ry * sn) * hh; bz = (uz * c - rz * sn) * hh;
      }
      var o = n * 36, cr = sprData[b2 + 6], cg = sprData[b2 + 7], cb = sprData[b2 + 8], ca = sprData[b2 + 9];
      // a big sprite right in front of the lens (steam, dust, a puff on the chase-camera kart) fades out instead of whiting out the view
      if (!groundPass) { var nf = (_sprDepth[s] - 0.8) / (Math.max(hw, hh) * 2.5 + 1); if (nf < 1) ca *= nf > 0 ? nf * nf : 0; }
      // corners: (-a,+b) top-left, (+a,+b), (+a,-b), (-a,-b)
      writeV(o, x - ax + bx, y - ay + by, z - az + bz, cr, cg, cb, ca, u0, v0);
      writeV(o + 9, x + ax + bx, y + ay + by, z + az + bz, cr, cg, cb, ca, u1, v0);
      writeV(o + 18, x + ax - bx, y + ay - by, z + az - bz, cr, cg, cb, ca, u1, v1);
      writeV(o + 27, x - ax - bx, y - ay - by, z - az - bz, cr, cg, cb, ca, u0, v1);
      n++;
    }
    flush();
    if (groundPass) gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  function writeV(o, x, y, z, r, g, b, a, u, v) {
    var S = spriteVerts;
    S[o] = x; S[o + 1] = y; S[o + 2] = z; S[o + 3] = r; S[o + 4] = g; S[o + 5] = b; S[o + 6] = a; S[o + 7] = u; S[o + 8] = v;
  }

  // =====================================================================
  // SCENERY HELPERS
  // =====================================================================
  // buildHills({radius:330, count:26, rows:2, minH:22, maxH:60, style:'hills'|'mesas', colors:[[r,g,b],...], seed}) -> mesh
  // A far ring of rounded hills or striped mesas around the origin. Draw it with { fog: 0.3 } so it reads through the haze.
  function buildHills(o) {
    o = o || {};
    var b = new Builder(), rnd = mulberry(o.seed || 11);
    var R0 = o.radius || 330, count = o.count || 26, rows = o.rows || 2, minH = o.minH || 14, maxH = o.maxH || 40;
    var mesas = o.style === 'mesas';
    var cols = o.colors || (mesas ? [[0.85, 0.45, 0.3], [0.78, 0.38, 0.28], [0.92, 0.6, 0.38]] : [[0.38, 0.66, 0.34], [0.3, 0.56, 0.33], [0.47, 0.72, 0.36]]);
    var cx = o.center ? o.center[0] : 0, cz = o.center ? o.center[2] : 0;
    for (var row = rows - 1; row >= 0; row--) {
      var R = R0 * (1 + row * 0.16);
      for (var i = 0; i < count; i++) {
        var a = (i + rnd() * 0.8 + row * 0.5) / count * TAU;
        var h = (minH + rnd() * (maxH - minH)) * (1 + row * 0.35);
        var col = cols[(i + row) % cols.length], shade = row ? 0.9 : 1;
        var x = cx + Math.sin(a) * R, z = cz + Math.cos(a) * R;
        if (!mesas) {
          var w = h * (1.4 + rnd() * 0.9);
          b.dome({ r: w, h: h, rz: w * 0.75, seg: 12, rings: 4, at: [x, -1, z], rot: [0, a, 0],
            colorFn: (function (c, s) { return function (p) { var k = (0.82 + 0.25 * p[1]) * s; return [c[0] * k, c[1] * k, c[2] * k]; }; })(col, shade) });
        } else {
          var rr = h * (0.6 + rnd() * 0.7), seg = 6 + ((rnd() * 3) | 0), band = cols[(i + row + 1) % cols.length];
          b.cylinder({ rBottom: rr * 1.25, rTop: rr, h: h * 0.7, seg: seg, flat: true, at: [x, h * 0.35 - 1, z], rot: [0, rnd() * TAU, 0], color: [col[0] * shade, col[1] * shade, col[2] * shade] });
          b.cylinder({ rBottom: rr, rTop: rr * 0.9, h: h * 0.3, seg: seg, flat: true, at: [x, h * 0.85 - 1, z], rot: [0, rnd() * TAU, 0], color: [band[0] * shade, band[1] * shade, band[2] * shade] });
        }
      }
    }
    return b.build({ name: 'hills', outline: true });
  }

  // speckleTexture(size, base '#rrggbb', speckles ['#..',...], count, seed, {repeat:true}) - quick noisy ground textures
  function speckleTexture(size, base, specks, count, seed, o) {
    var rnd = mulberry(seed || 1);
    return makeTexture(size, size, function (ctx, w, h) {
      ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
      for (var i = 0; i < count; i++) {
        var x = rnd() * w, y = rnd() * h, r = 1 + rnd() * size / 64;
        ctx.fillStyle = specks[i % specks.length];
        for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) { // wrap for seamless tiling
          ctx.beginPath(); ctx.arc(x + dx * w, y + dy * h, r, 0, TAU); ctx.fill();
        }
      }
    }, Object.assign({ repeat: true }, o || {}));
  }

  function freeMesh(m) { if (boundBuffer === m.buffer) boundBuffer = null; if (gl && m.buffer) gl.deleteBuffer(m.buffer); m.buffer = null; meshes.delete(m.id); }
  function updateMesh(m, builder) {
    m.data = new Float32Array(builder.data); m.count = m.data.length / STRIDE; m.tris = m.count / 3;
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], d = m.data;
    for (var i = 0; i < d.length; i += STRIDE) for (var k = 0; k < 3; k++) { if (d[i + k] < mn[k]) mn[k] = d[i + k]; if (d[i + k] > mx[k]) mx[k] = d[i + k]; }
    if (!d.length) { mn = [0, 0, 0]; mx = [0, 0, 0]; }
    m.bounds = { min: mn, max: mx, center: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2], radius: v3.dist(mn, mx) / 2 };
    uploadMesh(m);
  }
  function freeTexture(t) { if (boundTex === t.tex) boundTex = null; if (gl && t.tex) gl.deleteTexture(t.tex); t.tex = null; textures.delete(t.id); }
  function updateTexture(t) { uploadTexture(t); }

  // =====================================================================
  // PUBLIC API
  // =====================================================================
  G.v3 = v3; G.m4 = m4; G.rng = mulberry;
  G.init = init;                 // init(canvas, {dprCap:2, antialias:true, preserveDrawingBuffer:false, onFail}) -> bool
  G.resize = resize;             // resize(newDprCap?) -> bool changed; G.width/G.height (device px), G.cssWidth/G.cssHeight, G.dpr
  G.setDprCap = function (c) { dprCap = c; resize(); };
  G.builder = function () { return new Builder(); };
  G.Builder = Builder;
  G.STRIDE = STRIDE;
  G.camera = function (o) { return new Camera(o); };
  G.Camera = Camera;
  G.canvasTexture = canvasTexture;
  G.makeTexture = makeTexture;
  G.textTexture = textTexture;
  G.speckleTexture = speckleTexture;
  G.updateTexture = updateTexture;
  G.freeTexture = freeTexture;
  G.updateMesh = updateMesh;
  G.freeMesh = freeMesh;
  G.SPRITES = SPRITES;
  G.makeCanvas = makeCanvas;
  G.setLight = setLight; G.setFog = setFog; G.setSky = setSky; G.setOutline = setOutline;
  G.light = light; G.fog = fog; G.sky = sky; G.outline = outlineCfg;
  G.beginFrame = beginFrame; G.draw = draw; G.sprite = sprite; G.shadow = shadow; G.text = text;
  G.render = render; G.endFrame = endFrame;
  G.buildHills = buildHills;
  G.stats = stats;
  G.lost = false;
  G.glError = function () { return gl ? gl.getError() : 0; };
})();
