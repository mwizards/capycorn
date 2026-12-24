/* SR.gl (gl.js) headless checks: math, and that every mesh-builder shape has outward,
 * consistent winding and a closed outline hull. No WebGL context is needed. */
module.exports = function (T) {
  function G() { if (!T.SR.gl || !T.SR.gl.builder) T.load('gl.js'); return T.SR.gl; }

  // per shape: count triangles whose winding disagrees with their vertex normals, signed volume, zero outline normals
  function inspect(b) {
    var S = G().STRIDE, D = b.data, bad = 0, vol = 0, zeroOut = 0;
    for (var i = 0; i < D.length; i += S * 3) {
      var ax = D[i], ay = D[i + 1], az = D[i + 2];
      var bx = D[i + S], by = D[i + S + 1], bz = D[i + S + 2];
      var cx = D[i + 2 * S], cy = D[i + 2 * S + 1], cz = D[i + 2 * S + 2];
      var ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      var fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      var nx = D[i + 3] + D[i + S + 3] + D[i + 2 * S + 3], ny = D[i + 4] + D[i + S + 4] + D[i + 2 * S + 4], nz = D[i + 5] + D[i + S + 5] + D[i + 2 * S + 5];
      if (fx * nx + fy * ny + fz * nz < 0) bad++;
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    }
    for (var j = 0; j < D.length; j += S) if (!D[j + 9] && !D[j + 10] && !D[j + 11]) zeroOut++;
    return { tris: D.length / S / 3, bad: bad, vol: vol, zeroOut: zeroOut };
  }

  T.test('gl.js loads in Node without touching the DOM', function () {
    var g = G();
    T.ok(typeof g.init === 'function' && typeof g.builder === 'function' && typeof g.render === 'function', 'SR.gl API present');
    T.eq(g.ok, false, 'no context yet');
  });

  T.test('mat4: fromYaw follows the heading convention, invert and lookAt are consistent', function () {
    var m4 = G().m4, M = m4.create(), p = [0, 0, 0];
    m4.fromYaw(M, [10, 0, 5], Math.PI / 2);
    m4.transformPoint(p, M, [0, 0, 1]);        // local forward
    T.near(p[0], 11, 1e-5, 'heading pi/2 faces +X'); T.near(p[2], 5, 1e-5, 'z unchanged');
    var R = m4.fromTRS(m4.create(), [0, 0, 0], [0, 0.7, 0], 1), Y = m4.fromYaw(m4.create(), [0, 0, 0], 0.7);
    for (var i = 0; i < 16; i++) T.near(R[i], Y[i], 1e-6, 'fromTRS yaw == fromYaw [' + i + ']');
    var A = m4.fromTRS(m4.create(), [1, 2, 3], [0.3, 1.1, -0.4], [2, 1, 0.5]), I = m4.invert(m4.create(), A), P = m4.mul(m4.create(), A, I);
    for (i = 0; i < 16; i++) T.near(P[i], (i % 5 === 0) ? 1 : 0, 1e-5, 'A * inv(A) = I');
    var V = m4.lookAt(m4.create(), [3, 4, 5], [0, 1, 0]);
    m4.transformPoint(p, V, [0, 1, 0]);
    T.near(p[0], 0, 1e-5); T.near(p[1], 0, 1e-5); T.ok(p[2] < 0, 'target is in front (-Z in view space)');
  });

  T.test('every builder shape is outward-facing with a closed outline hull', function () {
    var g = G(), sh = [];
    for (var k = 0; k < 10; k++) { var a = k / 10 * Math.PI * 2, r = k % 2 ? 0.4 : 1; sh.push([Math.sin(a) * r, Math.cos(a) * r]); }
    var path = [];
    for (k = 0; k < 40; k++) { var t = k / 40 * Math.PI * 2; path.push([Math.sin(t) * 30, 0, Math.cos(t) * 20]); }
    var shapes = {
      box: function (b) { b.box({ size: [1, 2, 3] }); },
      boxMirrored: function (b) { b.box({ size: [1, 2, 3], scale: [-1, 1, 1] }); },
      roundBox: function (b) { b.roundBox({ size: [1.6, 0.5, 2.4], r: 0.2 }); },
      sphere: function (b) { b.sphere({ r: 1 }); },
      ellipsoid: function (b) { b.ellipsoid({ radii: [1, 0.5, 2], rot: [0.3, 0.2, 0.1] }); },
      cylinder: function (b) { b.cylinder({ r: 1, h: 2 }); },
      cone: function (b) { b.cone({ r: 1, h: 2 }); },
      capsule: function (b) { b.capsule({ r: 0.5, h: 2 }); },
      torus: function (b) { b.torus({ R: 1, r: 0.3, rot: [0, 0, Math.PI / 2] }); },
      wedge: function (b) { b.wedge({ size: [2, 1, 3] }); },
      prism: function (b) { b.prism({ shape: sh, h: 0.3 }); },
      lathe: function (b) { b.lathe({ profile: [[0, 0], [0.5, 0], [0.5, 0], [0.7, 0.5], [0.3, 1], [0.3, 1], [0, 1]] }); },
      extrudeLoop: function (b) { b.extrude({ path: path, closed: true, shape: [[7, 0], [8, 0], [8, 0.3], [7, 0.3]] }); },
      extrudeOpen: function (b) { b.extrude({ path: path.slice(0, 10), shape: [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] }); },
      merged: function (b) { var k2 = g.builder(); k2.box({ size: [1, 1, 1] }); k2.sphere({ r: 0.4, at: [0, 0.8, 0] }); b.add(k2, { at: [2, 0, 0], rot: [0, 1, 0], scale: [-1.5, 1, 1] }); }
    };
    Object.keys(shapes).forEach(function (name) {
      var b = g.builder(); shapes[name](b);
      var r = inspect(b);
      T.ok(r.tris > 0, name + ' has triangles');
      T.eq(r.bad, 0, name + ' triangles wound against their normals');
      T.ok(r.vol > 0, name + ' encloses positive volume (faces point outward), got ' + r.vol);
      T.eq(r.zeroOut, 0, name + ' vertices without outline normal');
    });
    var box = inspect((function () { var b = g.builder(); b.box({ size: [1, 2, 3] }); return b; })());
    T.near(box.vol, 6, 1e-6, 'box volume');
  });

  T.test('box outline hull is the box grown evenly (welded corner normals)', function () {
    var g = G(), b = g.builder(), S = g.STRIDE;
    b.box({ size: [2, 2, 2] });
    for (var i = 0; i < b.data.length; i += S) {
      for (var k = 0; k < 3; k++) T.near(Math.abs(b.data[i + 9 + k]), 1, 1e-4, 'corner outline normal component');
    }
  });

  T.test('ribbon: flat, upward, offsets to the driver\'s right, seamless v on closed loops', function () {
    var g = G(), b = g.builder(), S = g.STRIDE;
    b.ribbon({ path: [[0, 0, 0], [0, 0, 10], [0, 0, 20]], from: 0, to: 4, vScale: 5 });
    var r = inspect(b);
    T.eq(r.bad, 0, 'winding');
    var minX = Infinity;
    for (var i = 0; i < b.data.length; i += S) { T.near(b.data[i + 4], 1, 1e-6, 'normal up'); minX = Math.min(minX, b.data[i]); }
    T.near(minX, -4, 1e-6, 'heading +Z: right side is -X');
    var loop = [];
    for (var k = 0; k < 50; k++) { var a = k / 50 * Math.PI * 2; loop.push([Math.sin(a) * 37, 0, Math.cos(a) * 23]); }
    var b2 = g.builder(); b2.ribbon({ path: loop, closed: true, from: -7, to: 7, vScale: 8 });
    var maxV = 0;
    for (i = 0; i < b2.data.length; i += S) maxV = Math.max(maxV, b2.data[i + 13]);
    T.near(maxV, Math.round(maxV), 1e-3, 'closed loop ends on a whole texture repeat');
  });

  T.test('build() gives bounds and counts without a GL context', function () {
    var g = G(), b = g.builder();
    b.box({ size: [2, 1, 4], at: [1, 0.5, 0] });
    var m = b.build({ name: 'test' });
    T.eq(m.count, 36); T.eq(m.tris, 12); T.eq(m.buffer, null, 'no GPU buffer without a context');
    T.near(m.bounds.min[0], 0, 1e-6); T.near(m.bounds.max[1], 1, 1e-6); T.near(m.bounds.max[2], 2, 1e-6);
  });
};
