/* =====================================================================
 * SNACK RALLY - scenery.js : props and decoration around the tracks.
 * OWNER: Tracks lane (also owns tracks.js). Browser side (render only),
 * but it touches no DOM, so Node tests can build it with SR.gl builders.
 * =====================================================================
 * SR.scenery.build(track, G, R) -> {meshes:[mesh | {mesh, opts}], props,
 *    frame(G, race, ctx)}  is called once per track by render.js (cached).
 *    props = [{kind, x, z, r}] every placed prop (tests check none of them
 *    sits on the racing surface). frame() animates steam and the like;
 *    race is null in the menu backdrop. own = extra meshes frame() draws and
 *    tex = a texture: render.js frees both when the track changes.
 *    One builder per track for all outlined props + one decal builder
 *    (sand islands, lily pads, boardwalk planks, water) = 3 draw calls.
 * MODELS registered here (SR.models): orange (rolling gag), geyser (steam
 *    vent gag, draws its own steam sprites while e.active), tumbleweed (gag),
 *    and the props orange-tree, crate, picnic, barn, bamboo, palm, pool,
 *    cactus, hoodoo, sleepy-rock, boulder, bandana-flag, grandstand;
 *    tank: puffer, bubbler (gags), coral, brain-coral, kelp, shell, castle,
 *    treasure, fish, jelly, kitty; jungle: monkey, shroom (gags),
 *    jungle-tree, fern, big-flower, frog, temple, parrot; moon: cheese, ufo
 *    (gags), cheese-wedge, moon-mouse, rocket, cracker, donut, earth.
 *    Each has add(b, opts) so it can also be used as a {type:'scenery'}
 *    track feature.
 * ZONE LOOKS: SR.render.zoneStyles.sand (the lagoon Bay's sandy outside);
 *    boardwalk planks are drawn here (zone kind 'boardwalk').
 * SPEECH: a gag pop says "Wheee!", "Boing!"... over the kart ('hazard' events,
 *    ignored while warping or for other races).
 * Placement rules: every prop is at least its radius clear of the barrier
 *    (R.util.clearOfTrack); tall props are kept away from the inside of
 *    bends (they would hide the road ahead from the chase camera) and from
 *    the start straight (the grandstand and bunting live there).
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var S = SR.scenery = SR.scenery || {};
  var PI = Math.PI, TAU = PI * 2;

  function shade(c, k) { return [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)]; }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function hash(x, y, z) { var s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); }

  var MM = new Float32Array(16);           /* scratch matrix for frame() and model draw hooks */

  var C = {
    trunk: [0.55, 0.36, 0.22], leaf: [0.24, 0.6, 0.27], leaf2: [0.32, 0.68, 0.3], orange: [1, 0.58, 0.1],
    wood: [0.72, 0.5, 0.3], woodD: [0.55, 0.36, 0.2], plank: [0.82, 0.62, 0.4], plank2: [0.74, 0.54, 0.33],
    red: [0.9, 0.24, 0.22], white: [0.98, 0.97, 0.93], stone: [0.62, 0.6, 0.58], stoneD: [0.45, 0.43, 0.42],
    sand: [0.97, 0.88, 0.64], water: [0.3, 0.78, 0.85], hot: [0.55, 0.92, 0.95], bamboo: [0.5, 0.75, 0.3],
    bambooJ: [0.38, 0.6, 0.22], cactus: [0.35, 0.62, 0.32], cactusD: [0.27, 0.5, 0.27], rock: [0.78, 0.46, 0.32],
    rockD: [0.62, 0.36, 0.26], ink: [0.15, 0.1, 0.1], straw: [0.8, 0.64, 0.38]
  };
  var CROWD = [[0.93, 0.3, 0.3], [0.3, 0.55, 0.95], [1, 0.8, 0.25], [0.45, 0.8, 0.4], [0.8, 0.45, 0.9], [1, 0.55, 0.2], [0.95, 0.95, 0.95]];
  var FLAGS = [[0.95, 0.27, 0.25], [1, 0.82, 0.2], [0.25, 0.6, 0.95], [0.35, 0.8, 0.4], [1, 0.55, 0.15], [0.85, 0.45, 0.9]];

  /* ================================================================ models */
  function reg(id, def) { SR.models.register(id, def); }

  /* ---- gag: the giant rolling orange (rolls about the road direction) */
  reg('orange', {
    yOffset: 1.5, shadow: 1.5,
    add: function (b) {
      b.sphere({ r: 1.5, seg: 12, rings: 9, color: C.orange,
        colorFn: function (p) { var k = 0.92 + 0.12 * hash(Math.round(p[0] * 4), Math.round(p[1] * 4), Math.round(p[2] * 4)); return shade(C.orange, k * (0.9 + 0.1 * p[1] / 1.5)); } });
      b.cylinder({ r: 0.09, h: 0.4, seg: 5, at: [0, 1.6, 0], color: C.woodD });
      b.ellipsoid({ radii: [0.55, 0.1, 0.28], seg: 7, rings: 3, at: [0.38, 1.62, 0], rot: [0, 0.3, -0.35], color: C.leaf2 });
    },
    pose: function (e, pose) { pose.roll = (e.data && e.data.roll) || 0; }
  });

  /* ---- gag: the steam geyser. The vent is a mesh; the steam is sprites. */
  reg('geyser', {
    shadow: false,
    add: function (b) {
      for (var i = 0; i < 9; i++) {
        var a = i / 9 * TAU;
        b.ellipsoid({ radii: [0.62, 0.38, 0.5], seg: 6, rings: 3, flat: true, at: [Math.sin(a) * 1.75, 0.12, Math.cos(a) * 1.75], rot: [0, a, 0],
          color: i % 2 ? [0.86, 0.74, 0.6] : [0.72, 0.6, 0.48] });
      }
      b.disc({ r: 1.5, seg: 12, at: [0, 0.06, 0], color: [0.22, 0.55, 0.62], outline: false });
      b.disc({ r: 0.8, seg: 10, at: [0, 0.08, 0], color: [0.12, 0.3, 0.38], outline: false });
    },
    draw: function (G, e, pose, parts, ctx) {
      var D = e.data || {}, t = ctx.time;
      if (e.active) {
        var age = D.t || 0, grow = Math.min(1, age / 0.25), fade = Math.min(1, ((D.on || 1.1) - age) / 0.3 + 0.3);
        for (var i = 0; i < 10; i++) {
          var h = (i / 9) * 9 * grow, wob = Math.sin(t * 9 + i * 1.7) * 0.35 * (i / 9);
          G.sprite({ x: pose.x + wob, y: 0.8 + h, z: pose.z + Math.cos(t * 7 + i) * 0.3 * (i / 9), size: 2.2 + i * 0.4,
            tex: 'puff', color: [1, 1, 1], alpha: 0.95 * fade * (1 - i / 14) });
        }
        G.sprite({ x: pose.x, y: 0.25, z: pose.z, size: 3.6, tex: 'splat', ground: true, rot: t * 2, color: [0.85, 1, 1], alpha: 0.7 * fade });
      } else if (D.warn) {
        for (var k = 0; k < 4; k++) {
          var ph = (t * 1.6 + k * 0.25) % 1;
          G.sprite({ x: pose.x + Math.sin(k * 2.1) * 0.7, y: 0.2 + ph * 1.2, z: pose.z + Math.cos(k * 2.1) * 0.7, size: 0.35 + ph * 0.3,
            tex: 'bubble', color: [0.9, 1, 1], alpha: 0.9 * (1 - ph) });
        }
        G.sprite({ x: pose.x, y: 0.8 + Math.sin(t * 5) * 0.1, z: pose.z, size: 1.4, tex: 'puff', color: [1, 1, 1], alpha: 0.5 });
        /* a pulsing ring on the road: it is about to blow */
        G.sprite({ x: pose.x, y: 0.12, z: pose.z, size: 4.2 + Math.sin(t * 14) * 0.5, tex: 'ring', ground: true, color: [1, 1, 1], alpha: 0.75 });
      } else {
        G.sprite({ x: pose.x, y: 0.9 + (t * 0.8 % 1) * 1.2, z: pose.z, size: 0.9, tex: 'puff', color: [1, 1, 1], alpha: 0.25 });
      }
      return false;           /* render still draws the vent mesh */
    }
  });

  /* ---- gag: tumbleweed (a loose ball of twiggy rings) */
  reg('tumbleweed', {
    yOffset: 0.85, shadow: 0.9,
    add: function (b) {
      var rots = [[0, 0, 0], [PI / 2, 0, 0], [0, 0, PI / 2], [PI / 4, PI / 4, 0], [-PI / 4, 0, PI / 3], [PI / 3, -PI / 5, PI / 5]];
      rots.forEach(function (r, i) {
        b.torus({ R: 0.78 - (i % 3) * 0.08, r: 0.07, seg: 10, tube: 3, rot: r, color: i % 2 ? C.straw : shade(C.straw, 0.82) });
      });
      b.sphere({ r: 0.35, seg: 5, rings: 3, flat: true, color: shade(C.straw, 0.75) });
    },
    pose: function (e, pose) { pose.roll = (e.data && -e.data.roll) || 0; pose.pitch = (e.data && e.data.roll * 0.3) || 0; }
  });

  /* ---- props ---- */
  reg('orange-tree', {
    add: function (b, o) {
      var v = (o && o.v) || 0;
      b.cylinder({ rBottom: 0.32, rTop: 0.22, h: 1.8, seg: 5, at: [0, 0.9, 0], color: C.trunk });
      b.sphere({ r: 1.9, seg: 6, rings: 4, at: [0, 2.9, 0], scale: [1, 0.85, 1], color: v > 0.5 ? C.leaf : C.leaf2 });
      for (var k = 0; k < 3; k++) {
        var a = k / 3 * TAU + v * 3;
        b.sphere({ r: 0.28, seg: 4, rings: 2, at: [Math.sin(a) * 1.75, 2.5 + (k % 2) * 0.8, Math.cos(a) * 1.75], color: C.orange, outline: false });
      }
    }
  });
  reg('crate', {
    add: function (b, o) {
      b.box({ size: [1.4, 0.9, 1.0], at: [0, 0.45, 0], color: C.wood,
        colorFn: function (p) { return Math.abs(p[1] - 0.45) > 0.3 || Math.abs(p[0]) > 0.6 ? C.woodD : C.wood; } });
      if (!o || o.fruit !== false) for (var k = 0; k < 3; k++) b.sphere({ r: 0.27, seg: 5, rings: 3, at: [-0.4 + k * 0.4, 1.05, (k % 2) * 0.2 - 0.1], color: C.orange, outline: false });
    }
  });
  reg('picnic', {
    add: function (b) {
      b.box({ size: [2.2, 0.12, 1.1], at: [0, 0.8, 0], color: C.white,
        colorFn: function (p) { return (Math.floor((p[0] + 2) * 2.5) + Math.floor((p[2] + 2) * 2.5)) % 2 ? C.red : C.white; } });
      [-0.85, 0.85].forEach(function (x) { b.box({ size: [0.14, 0.8, 0.9], at: [x, 0.4, 0], color: C.woodD }); });
      [-1, 1].forEach(function (s) { b.box({ size: [2.2, 0.1, 0.35], at: [0, 0.45, s * 0.85], color: C.wood }); });
    }
  });
  reg('barn', {
    add: function (b) {
      b.box({ size: [9, 5, 7], at: [0, 2.5, 0], color: C.red });
      b.prism({ shape: [[-4.9, 0], [4.9, 0], [0, 3.2]], h: 7.6, at: [0, 5, 0], rot: [-PI / 2, 0, 0], scale: [1, 1, 1], color: [0.55, 0.28, 0.22], flat: true });
      b.box({ size: [3, 3.4, 0.2], at: [0, 1.7, 3.55], color: C.white });
      b.box({ size: [2.6, 3, 0.25], at: [0, 1.6, 3.6], color: shade(C.red, 0.8) });
      b.box({ size: [1.4, 1.4, 0.2], at: [0, 6.2, 3.55], color: C.white });
    }
  });
  reg('bamboo', {
    add: function (b, o) {
      var n = 6, v = (o && o.v) || 0.3;
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU + v * 5, rr = 0.35 + (i % 2) * 0.35, h = 4.2 + ((i * 7 + v * 10) % 3);
        var x = Math.sin(a) * rr, z = Math.cos(a) * rr;
        b.cylinder({ r: 0.12, h: h, seg: 5, at: [x, h / 2, z], rot: [Math.sin(a) * 0.06, 0, Math.cos(a) * 0.06],
          colorFn: function (p) { return (p[1] + 10) % 1.1 < 0.12 ? C.bambooJ : C.bamboo; } });
        b.ellipsoid({ radii: [0.7, 0.12, 0.25], seg: 5, rings: 2, at: [x + 0.4, h - 0.3, z], rot: [0, a, -0.4], color: C.leaf2, outline: false });
      }
    }
  });
  reg('palm', {
    add: function (b, o) {
      var lean = ((o && o.v) || 0.5) * 0.5 - 0.25, x = 0, y = 0;
      for (var i = 0; i < 5; i++) {
        b.cylinder({ rBottom: 0.3 - i * 0.03, rTop: 0.27 - i * 0.03, h: 1.3, seg: 6, at: [x, y + 0.65, 0], rot: [0, 0, -lean * (0.5 + i * 0.25)],
          color: i % 2 ? C.trunk : shade(C.trunk, 1.15) });
        x += Math.sin(lean * (0.5 + i * 0.25)) * 1.3; y += 1.25;
      }
      for (var k = 0; k < 6; k++) {
        var a = k / 6 * TAU;
        b.ellipsoid({ radii: [1.9, 0.12, 0.45], seg: 6, rings: 2, at: [x + Math.sin(a) * 1.4, y - 0.2, Math.cos(a) * 1.4], rot: [0, a + PI / 2, 0.35], color: k % 2 ? C.leaf : C.leaf2 });
      }
      b.sphere({ r: 0.35, seg: 5, rings: 3, at: [x, y - 0.2, 0], color: C.woodD, outline: false });
    }
  });
  reg('pool', {
    add: function (b, o) {
      var r = (o && o.r) || 3;
      var n = Math.max(8, Math.round(r * 3));
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU;
        b.ellipsoid({ radii: [0.55, 0.35, 0.45], seg: 5, rings: 2, flat: true, at: [Math.sin(a) * r, 0.1, Math.cos(a) * r], rot: [0, a, 0], color: i % 3 ? C.stone : C.stoneD });
      }
    }
  });
  reg('cactus', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, h = 3.2 + v * 2.2;
      b.capsule({ r: 0.42, h: h, seg: 6, rings: 2, at: [0, h / 2, 0], color: C.cactus,
        colorFn: function (p, n) { return Math.abs(Math.atan2(n[0], n[2]) * 7 / PI % 1) < 0.25 ? C.cactusD : C.cactus; } });
      var arms = v > 0.3 ? 2 : 1;
      for (var k = 0; k < arms; k++) {
        var s = k ? -1 : 1, ay = h * (0.38 + 0.15 * k);
        b.capsule({ r: 0.28, h: 1.1, seg: 5, rings: 1, at: [s * 0.75, ay, 0], rot: [0, 0, PI / 2], color: C.cactus });
        b.capsule({ r: 0.28, h: 1.5 + v, seg: 5, rings: 2, at: [s * 1.15, ay + 0.6 + v * 0.5, 0], color: C.cactus });
      }
    }
  });
  reg('hoodoo', {
    add: function (b, o) {
      var h = (o && o.h) || 10, v = (o && o.v) || 0.4, y = 0, r = 2.4 + v * 1.6;
      var bands = [C.rock, C.rockD, mix(C.rock, [1, 0.8, 0.6], 0.3)];
      for (var i = 0; i < 4; i++) {
        var hh = h / 4 * (i === 3 ? 0.8 : 1.05);
        b.cylinder({ rBottom: r, rTop: r * 0.88, h: hh, seg: 6, flat: true, at: [0, y + hh / 2, 0], rot: [0, i * 0.7 + v, 0], color: bands[i % 3] });
        y += hh; r *= 0.85;
      }
      b.cylinder({ rBottom: r * 1.5, rTop: r * 1.3, h: 1.2, seg: 6, flat: true, at: [0, y + 0.6, 0], color: C.rockD });
    }
  });
  reg('boulder', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5;
      b.ellipsoid({ radii: [1.4 + v, 0.9 + v * 0.5, 1.1 + v * 0.6], seg: 6, rings: 4, flat: true, at: [0, 0.5, 0], rot: [0, v * 5, 0], color: shade(C.rock, 0.9 + v * 0.2) });
      if (v > 0.4) b.ellipsoid({ radii: [0.7, 0.5, 0.6], seg: 5, rings: 3, flat: true, at: [1.6, 0.3, 0.6], color: C.rockD });
    }
  });
  reg('sleepy-rock', {
    add: function (b) {
      b.ellipsoid({ radii: [2.2, 1.6, 1.8], seg: 8, rings: 5, flat: true, at: [0, 1.1, 0], color: [0.72, 0.5, 0.4] });
      /* closed sleepy eyes and a little smile, facing +Z (toward the road) */
      [-0.6, 0.6].forEach(function (x) {
        b.box({ size: [0.55, 0.09, 0.1], at: [x, 1.55, 1.72], rot: [0, 0, x > 0 ? -0.15 : 0.15], color: C.ink, outline: false });
      });
      b.box({ size: [0.5, 0.08, 0.1], at: [0, 1.0, 1.78], color: C.ink, outline: false });
      b.ellipsoid({ radii: [0.25, 0.14, 0.1], seg: 5, rings: 2, at: [-1.0, 1.25, 1.62], color: [0.95, 0.6, 0.55], outline: false });
      b.ellipsoid({ radii: [0.25, 0.14, 0.1], seg: 5, rings: 2, at: [1.0, 1.25, 1.62], color: [0.95, 0.6, 0.55], outline: false });
    }
  });
  reg('bandana-flag', {
    add: function (b) {
      b.cylinder({ r: 0.09, h: 4.2, seg: 5, at: [0, 2.1, 0], color: C.woodD });
      b.sphere({ r: 0.16, seg: 5, rings: 3, at: [0, 4.25, 0], color: [1, 0.82, 0.25] });
      /* a red bandana triangle with white dots, flapping toward +X */
      b.prism({ shape: [[0, 0], [1.7, 0.45], [0, 1.2]], h: 0.06, at: [0.05, 3.5, 0], rot: [PI / 2, 0, 0],
        colorFn: function (p) { return hash(Math.round(p[0] * 3), Math.round(p[2] * 3), 1) > 0.78 ? C.white : C.red; } });
    }
  });
  reg('grandstand', {
    /* 22 m long, faces +Z; seats in three tiers with a cheering crowd */
    add: function (b, o) {
      var L = (o && o.len) || 22, rnd = mul(o && o.seed || 3);
      for (var t = 0; t < 3; t++) {
        b.box({ size: [L, 0.9, 1.6], at: [0, 0.45 + t * 0.9, -t * 1.6], color: t % 2 ? [0.9, 0.9, 0.95] : [0.75, 0.8, 0.92] });
        if (t) b.box({ size: [L, 0.9 * t, 1.6], at: [0, 0.45 * t, -t * 1.6], color: [0.6, 0.62, 0.72] });
        for (var i = 0; i < L / 1.3 - 1; i++) {
          if (rnd() < 0.18) continue;
          var x = -L / 2 + 1 + i * 1.3 + (rnd() - 0.5) * 0.3, y = 0.9 + t * 0.9, z = -t * 1.6 - 0.2, col = CROWD[Math.floor(rnd() * CROWD.length)];
          b.box({ size: [0.6, 0.7, 0.4], at: [x, y + 0.35, z], color: col });
          b.sphere({ r: 0.27, seg: 5, rings: 3, at: [x, y + 0.95, z], color: [0.98, 0.84, 0.66] });
          if (rnd() < 0.3) b.box({ size: [0.14, 0.6, 0.14], at: [x + 0.3, y + 1.1, z], rot: [0, 0, -0.5], color: col, outline: false });
        }
      }
      [-L / 2, L / 2].forEach(function (x) { b.box({ size: [0.3, 5.6, 0.3], at: [x, 2.8, -4.4], color: C.white }); b.box({ size: [0.3, 4.2, 0.3], at: [x, 2.1, 0.5], color: C.white }); });
      b.box({ size: [L + 1, 0.25, 6], at: [0, 5.2, -2], rot: [-0.18, 0, 0],
        colorFn: function (p) { return Math.floor((p[0] + 40) / 1.6) % 2 ? C.red : C.white; } });
    }
  });

  /* ================================================================ models: Big Fish Tank */
  var CORALS = [[1, 0.42, 0.5], [1, 0.62, 0.25], [0.78, 0.42, 0.95], [1, 0.8, 0.3], [0.3, 0.82, 0.72]];
  function eyeAt(b, x, y, z, r, side) {       /* a big cartoon eye looking sideways (side = +-1) or ahead (0) */
    var ox = side * r * 0.55, oz = side ? r * 0.15 : r * 0.55;
    b.sphere({ r: r, seg: 7, rings: 5, at: [x, y, z], color: C.white, outline: false });
    b.sphere({ r: r * 0.6, seg: 6, rings: 4, at: [x + ox, y, z + oz], color: C.ink, outline: false });
  }

  /* ---- gag: the pufferfish (faces the way it swims; e.radius swells) */
  reg('puffer', {
    yOffset: 1.75, shadow: 1.2,
    add: function (b) {
      var Y = [1, 0.8, 0.25], B = [1, 0.97, 0.86];
      b.sphere({ r: 1.5, seg: 12, rings: 9, color: Y, colorFn: function (p) {
        if (p[1] < -0.25) return B;
        return hash(Math.round(p[0] * 2.2), Math.round(p[1] * 2.2), Math.round(p[2] * 2.2)) > 0.74 ? [0.9, 0.55, 0.15] : Y; } });
      for (var i = 0; i < 26; i++) {           /* spikes, spread evenly (golden angle) */
        var y = 1 - (i + 0.5) / 13, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996;
        var d = [Math.sin(a) * r, y, Math.cos(a) * r];
        if (d[2] > 0.62) continue;             /* not on the face */
        b.cone({ r: 0.15, h: 0.5, seg: 4, at: [d[0] * 1.66, d[1] * 1.66, d[2] * 1.66], rot: [Math.acos(d[1]), Math.atan2(d[0], d[2]), 0], color: [0.95, 0.6, 0.2], outline: false });
      }
      [-1, 1].forEach(function (s) {
        eyeAt(b, s * 0.62, 0.45, 1.2, 0.36, 0);
        b.ellipsoid({ radii: [0.6, 0.42, 0.1], seg: 6, rings: 3, at: [s * 1.75, -0.1, 0], rot: [0, s * 0.5, s * 0.3], color: [1, 0.62, 0.2] });
      });
      b.torus({ R: 0.2, r: 0.1, seg: 8, tube: 4, at: [0, -0.12, 1.5], rot: [PI / 2, 0, 0], color: [1, 0.5, 0.5], outline: false });
      b.ellipsoid({ radii: [0.1, 0.6, 0.45], seg: 5, rings: 3, at: [0, 0.1, -1.8], color: [1, 0.62, 0.2] });
    },
    pose: function (e, pose) {
      var D = e.data || {}, v = Math.max(-1, Math.min(1, (D.vlat || 0) / 1.2));
      pose.yaw -= v * PI / 2;                  /* + lat is the driver's right */
      pose.scale *= (e.radius || 1.7) / 1.7;
      pose.y += Math.sin((D.phase || 0) * 9 + (D.roll || 0) * 1.5) * 0.15;
      pose.roll = Math.sin((D.roll || 0) * 5) * 0.08;
    }
  });

  /* ---- gag: the air stone. Flat on the road; the bubbles are sprites. */
  reg('bubbler', {
    shadow: false,
    add: function (b) {
      b.cylinder({ rBottom: 1.95, rTop: 1.7, h: 0.22, seg: 14, at: [0, 0.11, 0], color: [0.3, 0.55, 0.95] });
      for (var i = 0; i < 7; i++) {
        var a = i / 6 * TAU, r = i === 6 ? 0 : 1.05;
        b.disc({ r: 0.26, seg: 7, at: [Math.sin(a) * r, 0.24, Math.cos(a) * r], color: [0.1, 0.22, 0.5], outline: false });
      }
    },
    draw: function (G, e, pose, parts, ctx) {
      var D = e.data || {}, t = ctx.time, n = e.active ? 16 : D.warn ? 7 : 2, top = e.active ? 9 : D.warn ? 2 : 3.2;
      for (var i = 0; i < n; i++) {
        var u = (t * (e.active ? 1.1 : 0.7) + i * 0.618) % 1, w = 0.35 + u * (e.active ? 1.3 : 0.5);
        G.sprite({ x: pose.x + Math.sin(i * 2.4 + t * 2) * w, y: 0.3 + u * top, z: pose.z + Math.cos(i * 2.4 + t * 1.7) * w,
          size: (e.active ? 0.7 : 0.4) + (i % 4) * 0.22, tex: 'bubble', color: [0.88, 1, 1], alpha: 0.95 * (1 - u * u) });
      }
      if (e.active || D.warn) G.sprite({ x: pose.x, y: 0.12, z: pose.z, size: 4.4 + Math.sin(t * 14) * 0.5, tex: 'ring', ground: true, color: [1, 1, 1], alpha: e.active ? 0.9 : 0.65 });
      return false;
    }
  });

  reg('coral', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, col = CORALS[Math.floor(v * 4.99)], n = 5;
      b.ellipsoid({ radii: [0.9, 0.35, 0.9], seg: 6, rings: 2, at: [0, 0.12, 0], color: shade(col, 0.7) });
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU + v * 7, lean = i ? 0.5 : 0, h = 1.7 + ((i * 5 + v * 9) % 2.2);
        var tx = Math.sin(a) * Math.sin(lean), tz = Math.cos(a) * Math.sin(lean), ty = Math.cos(lean);
        b.capsule({ r: 0.24, h: h, seg: 5, rings: 1, at: [tx * h * 0.55, ty * h * 0.5, tz * h * 0.55], rot: [lean, a, 0], color: col });
        b.sphere({ r: 0.33, seg: 4, rings: 2, at: [tx * h * 1.05, ty * h, tz * h * 1.05], color: mix(col, C.white, 0.35), outline: false });
      }
    }
  });
  reg('brain-coral', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, col = CORALS[Math.floor(((v * 7) % 1) * 4.99)];
      b.dome({ r: 1.5, h: 1.25, rz: 1.35, seg: 9, rings: 4, color: col, colorFn: function (p) {
        return Math.sin(p[0] * 7 + Math.sin(p[2] * 6) * 1.6) > 0 ? col : shade(col, 0.74); } });
    }
  });
  reg('kelp', {
    add: function (b, o) {
      var v = (o && o.v) || 0.4;
      for (var i = 0; i < 3; i++) {
        var a = i / 3 * TAU + v * 6, H = 5 + ((i * 3 + v * 11) % 5), x = Math.sin(a) * 0.7, z = Math.cos(a) * 0.7, n = 4;
        for (var j = 0; j < n; j++) {          /* a wavy ribbon of leaf blades */
          var u = j / n, y = (u + 0.5 / n) * H, bend = Math.sin(u * 5 + i + v * 4) * 0.5;
          b.ellipsoid({ radii: [0.42 * (1.1 - u * 0.7), H / n * 0.62, 0.1], seg: 4, rings: 2, at: [x + bend, y, z], rot: [0, a, Math.cos(u * 5 + i + v * 4) * 0.35],
            color: j % 2 ? [0.2, 0.62, 0.36] : [0.3, 0.72, 0.4] });
        }
      }
    }
  });
  reg('shell', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, col = v > 0.5 ? [1, 0.75, 0.8] : [0.98, 0.9, 0.75];
      if (v > 0.35) {                          /* a scallop standing in the sand */
        for (var i = -2; i <= 2; i++) b.capsule({ r: 0.3, h: 1.5 - Math.abs(i) * 0.12, seg: 4, rings: 1, at: [Math.sin(i * 0.42) * 0.75, Math.cos(i * 0.42) * 0.75, 0], rot: [0.25, 0, -i * 0.42], color: i % 2 ? col : shade(col, 0.86) });
      } else {                                 /* a starfish */
        for (var k = 0; k < 5; k++) { var a = k / 5 * TAU; b.capsule({ r: 0.26, h: 1.3, seg: 4, rings: 1, at: [Math.sin(a) * 0.55, 0.2, Math.cos(a) * 0.55], rot: [PI / 2, a, 0], color: [1, 0.5, 0.3] }); }
      }
    }
  });
  reg('castle', {                              /* the plastic castle every fish tank has */
    add: function (b) {
      var W = [0.86, 0.78, 0.92], D = [0.7, 0.6, 0.82], roof = [0.95, 0.42, 0.55];
      b.box({ size: [13, 7, 9], at: [0, 3.5, 0], color: W });
      for (var i = -3; i <= 3; i++) b.box({ size: [1.1, 1.2, 9.4], at: [i * 1.95, 7.5, 0], color: D });
      [[-7, 4.6], [7, 4.6], [-7, -4.6], [7, -4.6]].forEach(function (q, i2) {
        var h = 11 + (i2 % 2) * 3;
        b.cylinder({ rBottom: 2.3, rTop: 2, h: h, seg: 9, at: [q[0], h / 2, q[1]], color: i2 % 2 ? W : D });
        b.cone({ r: 2.8, h: 4.2, seg: 9, at: [q[0], h + 2.1, q[1]], color: roof });
      });
      b.cylinder({ rBottom: 2.8, rTop: 2.4, h: 17, seg: 9, at: [0, 8.5, -1], color: W });
      b.cone({ r: 3.4, h: 5.5, seg: 9, at: [0, 19.7, -1], color: roof });
      [4.6, -4.6].forEach(function (z) {
        b.box({ size: [3.4, 4.4, 0.3], at: [0, 2.2, z], color: [0.3, 0.2, 0.4], outline: false });
        [-4, 4].forEach(function (x) { b.box({ size: [1.1, 1.8, 0.3], at: [x, 4.2, z], color: [0.3, 0.2, 0.4], outline: false }); });
      });
    }
  });
  reg('treasure', {
    add: function (b) {
      b.box({ size: [2.4, 1.1, 1.5], at: [0, 0.55, 0], color: C.wood, colorFn: function (p) { return Math.abs(Math.abs(p[0]) - 0.8) < 0.15 ? [1, 0.8, 0.25] : C.wood; } });
      b.box({ size: [2.4, 0.9, 1.4], at: [0, 1.65, -0.85], rot: [-1.0, 0, 0], color: C.woodD });
      for (var i = 0; i < 9; i++) b.sphere({ r: 0.26, seg: 4, rings: 2, at: [-0.85 + (i % 5) * 0.42, 1.15 + (i > 4 ? 0.2 : 0), -0.2 + (i % 3) * 0.25], color: i % 4 === 3 ? [1, 0.4, 0.5] : [1, 0.84, 0.25], outline: false });
    }
  });
  reg('fish', {                                /* 2 m long, faces +Z; o.c = [body, stripe] */
    add: function (b, o) {
      var c = (o && o.c) || [[1, 0.52, 0.15], C.white];
      b.ellipsoid({ radii: [0.34, 0.62, 1], seg: 6, rings: 5, color: c[0], colorFn: function (p) { return Math.abs(p[2] - 0.3) < 0.16 || Math.abs(p[2] + 0.45) < 0.14 ? c[1] : c[0]; } });
      b.prism({ shape: [[0, 0.1], [0.62, -0.75], [0, -0.5], [-0.62, -0.75]], h: 0.12, at: [0, 0, -0.95], rot: [0, 0, PI / 2], color: c[0] });
      b.ellipsoid({ radii: [0.06, 0.32, 0.45], seg: 4, rings: 2, at: [0, 0.68, -0.05], rot: [-0.4, 0, 0], color: shade(c[0], 0.85) });
      [-1, 1].forEach(function (s) { b.sphere({ r: 0.13, seg: 4, rings: 2, at: [s * 0.27, 0.16, 0.62], color: C.ink, outline: false }); });
    }
  });
  reg('jelly', {
    add: function (b) {
      b.dome({ r: 1.5, h: 1.4, rz: 1.5, seg: 12, rings: 5, color: [1, 0.68, 0.9], colorFn: function (p) { return p[1] < 0.3 ? [1, 0.5, 0.82] : [1, 0.74, 0.93]; } });
      b.disc({ r: 1.45, seg: 12, at: [0, 0.02, 0], rot: [PI, 0, 0], color: [0.85, 0.35, 0.7], outline: false });
      for (var i = 0; i < 6; i++) for (var j = 0; j < 3; j++) {
        var a = i / 6 * TAU;
        b.capsule({ r: 0.12, h: 1, seg: 4, rings: 1, at: [Math.sin(a) * (0.9 + Math.sin(j * 2 + i) * 0.16), -0.4 - j * 0.85, Math.cos(a) * 0.9], color: [1, 0.62, 0.88], outline: false });
      }
      [-0.45, 0.45].forEach(function (x) { b.sphere({ r: 0.16, seg: 5, rings: 4, at: [x, 0.55, 1.3], color: C.ink, outline: false }); });
    }
  });
  /* the giant kitty behind the glass: faces +Z, about 90 m tall. Pupils are a separate mesh. */
  var KIT = { eyeX: 18, eyeY: 50, eyeZ: 27, eyeR: 11 };
  reg('kitty', {
    add: function (b) {
      var F = [0.98, 0.66, 0.36], S = [0.86, 0.48, 0.22], W = [1, 0.95, 0.88], P = [1, 0.6, 0.66];
      b.ellipsoid({ radii: [48, 38, 30], seg: 20, rings: 14, at: [0, 44, 0], color: F });
      [-13, 0, 13].forEach(function (x) { b.ellipsoid({ radii: [3, 11, 4], seg: 7, rings: 5, at: [x, 73 - Math.abs(x) * 0.25, 18 - Math.abs(x) * 0.2], rot: [-0.75, 0, -x * 0.02], color: S, outline: false }); });
      [-1, 1].forEach(function (q) { [0, 1].forEach(function (i) { b.ellipsoid({ radii: [9, 2.4, 3], seg: 7, rings: 5, at: [q * 41, 34 + i * 10, 13], rot: [0, q * 0.9, q * 0.15], color: S, outline: false }); }); });
      b.ellipsoid({ radii: [62, 40, 34], seg: 14, rings: 8, at: [0, -14, -26], color: F });
      [-1, 1].forEach(function (s) {
        b.cone({ r: 15, h: 30, seg: 4, at: [s * 31, 84, -2], rot: [0, PI / 4, -s * 0.32], color: F });
        b.cone({ r: 9, h: 20, seg: 4, at: [s * 30.5, 82, 5], rot: [0, PI / 4, -s * 0.32], color: P, outline: false });
        b.sphere({ r: KIT.eyeR, seg: 14, rings: 10, at: [s * KIT.eyeX, KIT.eyeY, 20], color: [0.75, 0.96, 0.6] });
        b.ellipsoid({ radii: [11, 8.5, 8], seg: 10, rings: 7, at: [s * 8.5, 30, 28], color: W });
        for (var w = -1; w <= 1; w++) b.cylinder({ r: 0.5, h: 34, seg: 4, at: [s * 32, 31 + w * 5, 30], rot: [0, 0, PI / 2 + s * w * 0.16], color: W, outline: false });
        /* paws on the glass, pads toward us */
        b.ellipsoid({ radii: [14, 15, 8], seg: 11, rings: 8, at: [s * 58, 24, 30], color: W });
        b.ellipsoid({ radii: [6, 5, 3], seg: 8, rings: 5, at: [s * 58, 20, 37], color: P, outline: false });
        for (var t = -1; t <= 1; t++) b.sphere({ r: 2.6, seg: 7, rings: 5, at: [s * 58 + t * 6.4, 30 - Math.abs(t) * 2, 36], color: P, outline: false });
      });
      b.ellipsoid({ radii: [5, 3.4, 3], seg: 8, rings: 5, at: [0, 37, 35], color: P });
      b.ellipsoid({ radii: [6, 4, 4], seg: 8, rings: 5, at: [0, 23, 31], color: [0.75, 0.25, 0.32] });
    }
  });
  reg('kitty-pupils', {
    add: function (b) { [-1, 1].forEach(function (s) {
      b.ellipsoid({ radii: [5, 8, 3], seg: 10, rings: 7, at: [s * KIT.eyeX, KIT.eyeY, 29.5], color: C.ink, outline: false });
      b.sphere({ r: 2, seg: 6, rings: 4, at: [s * KIT.eyeX - 2, KIT.eyeY + 3.5, 32], color: C.white, outline: false });
    }); }
  });

  /* ================================================================ models: Rumble Rainforest */
  /* ---- gag: the monkey on a vine (origin = the monkey; the vine goes up to the pivot) */
  reg('monkey', {
    shadow: 1.0,
    add: function (b) {
      var F = [0.5, 0.3, 0.18], K = [0.95, 0.76, 0.55], L = (SR.tracks.VINE || { rope: 9.2 }).rope;
      b.cylinder({ r: 0.1, h: L, seg: 5, at: [0, L / 2, 0], color: [0.3, 0.55, 0.22] });
      for (var i = 1; i < 6; i++) b.ellipsoid({ radii: [0.4, 0.08, 0.2], seg: 5, rings: 2, at: [(i % 2 ? 0.3 : -0.3), i * L / 6, 0], rot: [0, 0, i % 2 ? 0.5 : -0.5], color: C.leaf2, outline: false });
      b.ellipsoid({ radii: [0.55, 0.68, 0.48], seg: 9, rings: 6, at: [0, 0, 0], color: F });
      b.ellipsoid({ radii: [0.38, 0.48, 0.2], seg: 8, rings: 5, at: [0, -0.05, 0.36], color: K, outline: false });
      b.sphere({ r: 0.58, seg: 10, rings: 7, at: [0, 0.98, 0.08], color: F });
      b.ellipsoid({ radii: [0.42, 0.38, 0.2], seg: 8, rings: 5, at: [0, 0.94, 0.52], color: K, outline: false });
      [-1, 1].forEach(function (s) {
        b.sphere({ r: 0.24, seg: 7, rings: 5, at: [s * 0.62, 1.05, 0.05], color: K });
        eyeAt(b, s * 0.2, 1.12, 0.62, 0.15, 0);
        b.capsule({ r: 0.15, h: 1.5, seg: 5, rings: 2, at: [s * 0.36, 1.35, 0.05], rot: [0, 0, s * 0.45], color: F });      /* arms up on the vine */
        b.capsule({ r: 0.17, h: 0.95, seg: 5, rings: 2, at: [s * 0.45, -0.75, 0.3], rot: [-0.7, 0, s * 0.35], color: F });
        b.sphere({ r: 0.22, seg: 6, rings: 4, at: [s * 0.6, -1.08, 0.62], color: K });
      });
      b.ellipsoid({ radii: [0.17, 0.08, 0.06], seg: 6, rings: 3, at: [0, 0.78, 0.72], color: [0.75, 0.25, 0.25], outline: false });
      for (var t = 0; t < 5; t++) b.sphere({ r: 0.12, seg: 5, rings: 3, at: [Math.sin(t * 0.7) * 0.5, -0.5 + t * 0.12, -0.45 - t * 0.14], color: F });
    },
    pose: function (e, pose) { pose.yaw += PI; pose.roll = (e.data && e.data.th) || 0; }     /* it looks at the karts */
  });

  /* ---- gag: the bouncy mushroom (squishes when a kart jumps on it) */
  reg('shroom', {
    shadow: 1.7,
    add: function (b) {
      b.cylinder({ rBottom: 0.75, rTop: 0.6, h: 0.9, seg: 9, at: [0, 0.45, 0], color: [1, 0.94, 0.82] });
      b.dome({ r: 1.7, h: 1.05, rz: 1.7, seg: 13, rings: 6, at: [0, 0.75, 0], color: [0.95, 0.25, 0.3] });
      b.disc({ r: 1.65, seg: 13, at: [0, 0.76, 0], rot: [PI, 0, 0], color: [1, 0.85, 0.75], outline: false });
      [[0, 1.82, 0, 0.42], [1, 1.5, 0.3, 0.34], [-0.85, 1.55, 0.6, 0.3], [0.1, 1.5, -1.05, 0.34], [-0.7, 1.52, -0.75, 0.26], [0.45, 1.48, 1.1, 0.26]].forEach(function (q) {
        b.ellipsoid({ radii: [q[3], q[3] * 0.4, q[3]], seg: 7, rings: 3, at: [q[0], q[1], q[2]], color: C.white, outline: false }); });
    },
    draw: function (G, e, pose, parts, ctx) {
      var race = ctx.race, u = race ? race.t - ((e.data && e.data.hitT) || -9) : 9, s = u < 0.7 ? 1 - 0.5 * Math.exp(-u * 6) * Math.cos(u * 22) : 1 + Math.sin(ctx.time * 3 + e.x) * 0.03;
      G.draw(ctx.R.modelMesh('shroom'), G.m4.fromTRS(MM, [pose.x, 0, pose.z], [0, pose.yaw, 0], [2 - s, s, 2 - s]), {});
      G.shadow(pose.x, 0, pose.z, 1.8, 0.35);
      return true;
    }
  });

  var BARK = [0.45, 0.32, 0.22], JL = [[0.16, 0.5, 0.24], [0.22, 0.58, 0.26], [0.12, 0.43, 0.26], [0.34, 0.64, 0.26]];
  reg('jungle-tree', {                         /* the canopy starts 11 m up: the camera looks under it */
    add: function (b, o) {
      var v = (o && o.v) || 0.5, H = (o && o.h) || 13 + v * 5, i, a;
      b.cylinder({ rBottom: 1.1, rTop: 0.65, h: H, seg: 7, at: [0, H / 2, 0], color: v > 0.5 ? BARK : shade(BARK, 1.2) });
      for (i = 0; i < 3; i++) { a = i / 3 * TAU + v * 4; b.cone({ r: 0.75, h: 3.2, seg: 4, at: [Math.sin(a) * 1.05, 1.3, Math.cos(a) * 1.05], rot: [-0.35, a, 0], color: shade(BARK, 0.9) }); }
      for (i = 0; i < 4; i++) {
        a = i / 3 * TAU + v * 9; var rr = i ? 2.9 : 0;
        b.ellipsoid({ radii: [3.7, 1.8, 3.7], seg: 7, rings: 3, at: [Math.sin(a) * rr, H + (i ? 0 : 1.8), Math.cos(a) * rr], color: JL[(i + Math.floor(v * 4)) % 4] });
      }
      for (i = 0; i < 3; i++) { a = i / 3 * TAU + v * 5; var L = 3 + ((v * 17 + i * 2.3) % 4); b.cylinder({ r: 0.07, h: L, seg: 3, caps: false, at: [Math.sin(a) * 3.4, H - 1 - L / 2, Math.cos(a) * 3.4], color: C.leaf2, outline: false }); }
    }
  });
  reg('fern', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, n = 6;
      for (var i = 0; i < n; i++) {
        var a = i / n * TAU + v * 3;
        b.ellipsoid({ radii: [0.34, 0.09, 1.25], seg: 4, rings: 2, at: [Math.sin(a) * 0.95, 0.85, Math.cos(a) * 0.95], rot: [-0.55, a, 0], outline: false, color: JL[(i + Math.floor(v * 7)) % 4] });
      }
    }
  });
  reg('big-flower', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, col = [[1, 0.3, 0.35], [1, 0.55, 0.85], [1, 0.72, 0.2], [0.75, 0.5, 1]][Math.floor(v * 3.99)];
      b.cylinder({ r: 0.13, h: 1.8, seg: 4, caps: false, at: [0, 0.9, 0], color: C.leaf });
      for (var i = 0; i < 5; i++) { var a = i / 5 * TAU; b.ellipsoid({ radii: [0.42, 0.12, 0.75], seg: 5, rings: 2, at: [Math.sin(a) * 0.72, 2, Math.cos(a) * 0.72], rot: [-0.35, a, 0], color: col }); }
      b.sphere({ r: 0.36, seg: 6, rings: 3, at: [0, 2.02, 0], color: [1, 0.87, 0.35] });
      [-1, 1].forEach(function (s) { b.ellipsoid({ radii: [0.7, 0.08, 0.3], seg: 5, rings: 2, at: [s * 0.65, 0.5, 0], rot: [0, 0, s * 0.45], color: C.leaf2 }); });
    }
  });
  reg('frog', {
    add: function (b) {
      var F = [0.42, 0.8, 0.28], Y = [0.95, 0.95, 0.6];
      b.ellipsoid({ radii: [1.15, 0.85, 1.05], seg: 9, rings: 5, at: [0, 0.8, 0], color: F, colorFn: function (p, n) { return n[1] < -0.1 && p[2] > 0 ? Y : F; } });
      [-1, 1].forEach(function (s) {
        b.sphere({ r: 0.4, seg: 6, rings: 4, at: [s * 0.55, 1.6, 0.45], color: F });
        b.sphere({ r: 0.26, seg: 6, rings: 3, at: [s * 0.56, 1.66, 0.68], color: C.white, outline: false });
        b.sphere({ r: 0.15, seg: 5, rings: 3, at: [s * 0.56, 1.66, 0.84], color: C.ink, outline: false });
        b.ellipsoid({ radii: [0.45, 0.4, 0.85], seg: 6, rings: 3, at: [s * 1.1, 0.45, -0.2], color: shade(F, 0.88) });
        b.ellipsoid({ radii: [0.35, 0.12, 0.45], seg: 5, rings: 2, at: [s * 0.75, 0.1, 1], color: shade(F, 0.88) });
      });
      b.box({ size: [1.1, 0.07, 0.1], at: [0, 0.95, 1.03], color: C.ink, outline: false });
    }
  });
  reg('temple', {                              /* a mossy step pyramid with a big stone capybara on top */
    add: function (b) {
      var S = [0.66, 0.66, 0.55], M = [0.42, 0.6, 0.34];
      for (var i = 0; i < 5; i++) {
        var w = 34 - i * 5.6;
        b.box({ size: [w, 3.4, w], at: [0, 1.7 + i * 3.4, 0], color: i % 2 ? S : shade(S, 0.88), colorFn: function (p, n) { return n[1] > 0.5 ? M : i % 2 ? S : shade(S, 0.88); } });
      }
      for (var q = 0; q < 4; q++) { var a = q * PI / 2;
        b.push({ at: [0, 0, 0], rot: [0, a, 0] });
        for (var st = 0; st < 5; st++) b.box({ size: [6, 3.4, 2.4], at: [0, 1.5 + st * 3.4, 17.6 - st * 2.8], color: st % 2 ? shade(S, 1.12) : S, outline: false });
        b.pop(); }
      var T = 17, K = [0.74, 0.68, 0.54];
      b.roundBox({ size: [9, 7.5, 8], r: 2.2, seg: 2, at: [0, T + 3.7, 0], color: K });
      b.roundBox({ size: [7, 5, 6], r: 1.8, seg: 2, at: [0, T + 3, 5], color: shade(K, 1.08) });
      [-1, 1].forEach(function (s) {
        b.sphere({ r: 1.2, seg: 7, rings: 5, at: [s * 3.4, T + 7.8, -1], color: K });
        b.box({ size: [1.9, 0.4, 0.3], at: [s * 2.6, T + 5.5, 4.15], color: C.ink, outline: false });      /* sleepy eyes */
        b.sphere({ r: 0.45, seg: 5, rings: 3, at: [s * 1.3, T + 4.2, 8], color: C.ink, outline: false });
      });
      b.sphere({ r: 1.3, seg: 9, rings: 6, at: [0, T + 8.6, 0], color: C.orange });                          /* an orange on its head */
    }
  });
  reg('parrot', {
    add: function (b, o) {
      var c = (o && o.c) || [0.95, 0.25, 0.25];
      b.ellipsoid({ radii: [0.32, 0.36, 0.8], seg: 7, rings: 5, color: c });
      b.sphere({ r: 0.34, seg: 7, rings: 5, at: [0, 0.22, 0.75], color: c });
      b.cone({ r: 0.16, h: 0.4, seg: 5, at: [0, 0.12, 1.15], rot: [PI / 2 + 0.5, 0, 0], color: [1, 0.85, 0.35] });
      b.ellipsoid({ radii: [0.18, 0.06, 0.8], seg: 5, rings: 3, at: [0, 0, -1.3], color: [0.2, 0.5, 0.95] });
      [-1, 1].forEach(function (s) { eyeAt(b, s * 0.24, 0.32, 0.9, 0.1, s); });
    }
  });
  reg('parrot-wing', { add: function (b) { b.ellipsoid({ radii: [0.85, 0.07, 0.4], seg: 6, rings: 3, at: [0.9, 0, 0], color: [1, 0.82, 0.25], colorFn: function (p) { return p[0] > 0.2 ? [0.2, 0.5, 0.95] : [1, 0.82, 0.25]; } }); } });

  /* ================================================================ models: Cheese Moon */
  var CH = [1, 0.8, 0.28], CHD = [0.87, 0.6, 0.18];
  /* ---- gag: the rolling cheese wheel (a red-waxed wheel lying across the road, axle along the lane) */
  reg('cheese', {
    yOffset: 1.5, shadow: 1.5,
    add: function (b) {
      b.cylinder({ r: 1.5, h: 1.5, seg: 16, rot: [PI / 2, 0, 0], color: CH, colorFn: function (p, n) { return Math.abs(n[1]) > 0.5 ? CH : [0.92, 0.3, 0.25]; } });
      [-1, 1].forEach(function (s) {
        [[0.55, 0.5, 0.3], [-0.6, 0.35, 0.24], [0.1, -0.65, 0.34], [-0.45, -0.5, 0.18], [0.85, -0.3, 0.18], [0, 0.95, 0.18]].forEach(function (q) {
          b.sphere({ r: q[2], seg: 7, rings: 4, scale: [1, 1, 0.2], at: [q[0], q[1], s * 0.75], color: CHD, outline: false }); });
      });
    },
    pose: function (e, pose) { pose.roll = (e.data && e.data.roll) || 0; }
  });

  /* ---- gag: the flying saucer. Hovers 6 m up; the beam is an additive cone. */
  reg('ufo', {
    shadow: 1.6,
    add: function (b) {
      b.lathe({ profile: [[0, -0.5], [1.2, -0.45], [2.7, 0], [2.7, 0.12], [1.3, 0.55], [0, 0.6]], seg: 16, color: [0.72, 0.76, 0.9] });
      b.dome({ r: 1.25, h: 1.15, rz: 1.25, seg: 10, rings: 5, at: [0, 0.5, 0], color: [0.5, 0.95, 0.85] });
      for (var i = 0; i < 8; i++) { var a = i / 8 * TAU; b.sphere({ r: 0.24, seg: 5, rings: 4, at: [Math.sin(a) * 2.2, 0.32, Math.cos(a) * 2.2], color: i % 2 ? [1, 0.45, 0.6] : [1, 0.88, 0.3], outline: false }); }
      /* a green mouse pilot waves from the dome */
      b.sphere({ r: 0.55, seg: 8, rings: 6, at: [0, 1.75, 0], color: [0.6, 0.9, 0.4] });
      [-1, 1].forEach(function (s) { b.sphere({ r: 0.32, seg: 7, rings: 5, at: [s * 0.5, 2.2, 0], color: [0.6, 0.9, 0.4] }); eyeAt(b, s * 0.2, 1.85, -0.45, 0.16, 0); eyeAt(b, s * 0.2, 1.85, 0.45, 0.16, 0); });
    },
    draw: function (G, e, pose, parts, ctx) {
      var D = e.data || {}, t = ctx.time, y = 6 + Math.sin(t * 2.1) * 0.35;
      G.draw(ctx.R.modelMesh('ufo'), G.m4.fromTRS(MM, [pose.x, y, pose.z], [0, t * 1.2, Math.sin(t * 1.4) * 0.1], 1), {});
      G.shadow(pose.x, 0, pose.z, 2, 0.3);
      if (e.active || D.warn) {
        var k = e.active ? 0.5 + Math.sin(t * 20) * 0.06 : 0.16 + (Math.floor(t * 8) % 2) * 0.12;
        G.draw(ctx.R.modelMesh('ufo-beam'), G.m4.fromTRS(MM, [pose.x, 0, pose.z], [0, t, 0], [1, y / 6, 1]),
          { alpha: k, unlit: true, blend: 'add', cull: false, depthWrite: false, outline: false, fog: 0 });
        G.sprite({ x: pose.x, y: 0.12, z: pose.z, size: 5 + Math.sin(t * 12) * 0.4, tex: 'ring', ground: true, color: [0.6, 1, 0.75], alpha: e.active ? 1 : 0.6 });
        if (e.active) for (var i = 0; i < 5; i++) { var u = (t * 0.9 + i / 5) % 1; G.sprite({ x: pose.x + Math.sin(i * 2.5 + t * 3) * 1.4 * (1 - u), y: u * 5.5, z: pose.z + Math.cos(i * 2.5 + t * 3) * 1.4 * (1 - u), size: 0.5, tex: 'star', color: [1, 1, 0.6], alpha: 1 - u }); }
      }
      return true;
    }
  });
  reg('ufo-beam', { outline: false, add: function (b) { b.cylinder({ rBottom: 2.5, rTop: 0.8, h: 5.7, seg: 14, caps: false, at: [0, 2.85, 0], color: [0.45, 1, 0.6], outline: false }); } });

  reg('cheese-wedge', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, H = 1.6 + v * 1.4;
      b.prism({ shape: [[-1.5, -1.9], [1.5, -1.9], [0, 2.4]], h: H, at: [0, H / 2, 0], color: CH, colorFn: function (p, n) { return n[1] > 0.5 ? shade(CH, 1.08) : n[2] < -0.6 ? [0.95, 0.55, 0.2] : CH; }, flat: true });
      [-1, 1].forEach(function (s) { for (var i = 0; i < 3; i++) {
        var u = 0.2 + i * 0.27, r = 0.2 + ((i * 7 + v * 13) % 3) * 0.09;
        b.sphere({ r: r, seg: 5, rings: 2, at: [s * (1.5 - 1.5 * u), H * (0.3 + ((i * 5 + v * 9) % 4) * 0.13), -1.9 + 4.3 * u], color: CHD, outline: false }); } });
    }
  });
  reg('moon-mouse', {                          /* waves from beside the road, faces +Z */
    add: function (b, o) {
      var F = ((o && o.v) || 0) > 0.5 ? [0.75, 0.75, 0.82] : [0.98, 0.9, 0.82], S = [0.96, 0.96, 1], P = [1, 0.65, 0.7];
      b.ellipsoid({ radii: [0.75, 0.9, 0.6], seg: 7, rings: 4, at: [0, 1, 0], color: S });
      b.box({ size: [0.7, 0.45, 0.2], at: [0, 1.05, 0.55], color: [0.35, 0.7, 0.95], outline: false });
      b.torus({ R: 0.62, r: 0.14, seg: 8, tube: 3, at: [0, 1.82, 0], color: [1, 0.55, 0.2] });
      b.sphere({ r: 0.68, seg: 8, rings: 5, at: [0, 2.4, 0], color: F });
      [-1, 1].forEach(function (s) {
        b.ellipsoid({ radii: [0.5, 0.5, 0.14], seg: 7, rings: 2, at: [s * 0.65, 3.05, -0.05], color: F });
        b.ellipsoid({ radii: [0.32, 0.32, 0.1], seg: 6, rings: 2, at: [s * 0.65, 3.05, 0.07], color: P, outline: false });
        b.sphere({ r: 0.13, seg: 5, rings: 3, at: [s * 0.26, 2.5, 0.62], color: C.ink, outline: false });
        b.capsule({ r: 0.18, h: 1, seg: 4, rings: 1, at: [s * 0.85, s > 0 ? 1.75 : 1, 0], rot: [0, 0, s > 0 ? -0.5 : -0.4], color: S });
        b.capsule({ r: 0.22, h: 0.6, seg: 4, rings: 1, at: [s * 0.32, 0.25, 0], color: S });
      });
      b.sphere({ r: 0.13, seg: 4, rings: 2, at: [0, 2.32, 0.72], color: P, outline: false });
    }
  });
  reg('rocket', {
    add: function (b) {
      b.lathe({ profile: [[1.6, 2], [2.5, 5], [2.6, 9], [1.9, 13], [0, 17]], seg: 12, color: C.white, colorFn: function (p) { return p[1] > 13 ? C.red : Math.abs(p[1] - 5) < 0.8 ? [0.3, 0.7, 0.95] : C.white; } });
      b.cylinder({ rBottom: 1.8, rTop: 1.4, h: 1, seg: 10, at: [0, 1.6, 0], color: C.stoneD });
      for (var i = 0; i < 3; i++) { var a = i / 3 * TAU; b.push({ rot: [0, a, 0] });
        b.box({ size: [0.4, 5, 2.4], at: [0, 2.6, 2.9], rot: [-0.35, 0, 0], color: C.red }); b.pop(); }
      b.torus({ R: 1, r: 0.25, seg: 10, tube: 5, at: [0, 9.6, 2.35], rot: [PI / 2, 0, 0], color: [1, 0.8, 0.3] });
      b.sphere({ r: 0.95, seg: 8, rings: 5, scale: [1, 1, 0.3], at: [0, 9.6, 2.4], color: [0.4, 0.8, 0.95], outline: false });
    }
  });
  reg('cracker', {
    add: function (b, o) {
      var v = (o && o.v) || 0.5, n = 2 + Math.floor(v * 3);
      for (var i = 0; i < n; i++) {
        b.box({ size: [2.4, 0.35, 2.4], at: [(i % 2) * 0.2, 0.2 + i * 0.62, 0], rot: [0, i * 0.35, 0], color: [0.93, 0.7, 0.4] });
        if (i < n - 1) b.box({ size: [2.1, 0.24, 2.1], at: [0, 0.5 + i * 0.62, 0], rot: [0, i * 0.35 + 0.5, 0], color: CH, outline: false });
      }
    }
  });
  reg('donut', {                               /* a giant glazed donut planet */
    add: function (b) {
      b.torus({ R: 26, r: 12, seg: 28, tube: 12, color: [0.86, 0.6, 0.36], colorFn: function (p, n) { return n[1] > -0.1 + 0.25 * Math.sin(Math.atan2(p[0], p[2]) * 7) ? [1, 0.55, 0.75] : [0.86, 0.6, 0.36]; } });
      for (var i = 0; i < 46; i++) { var a = i * 2.4, r = 26 + Math.sin(i * 5.1) * 6;
        b.capsule({ r: 0.8, h: 4, seg: 4, rings: 1, at: [Math.sin(a) * r, 12 - Math.abs(r - 26) * 0.3, Math.cos(a) * r], rot: [PI / 2, i * 1.3, 0], color: FLAGS[i % FLAGS.length], outline: false }); }
    }
  });
  reg('earth', {
    add: function (b) {
      b.sphere({ r: 30, seg: 24, rings: 16, color: [0.25, 0.6, 0.95], colorFn: function (p) {
        var q = Math.sin(p[0] * 0.13 + 1) + Math.sin(p[1] * 0.17 + p[0] * 0.05) + Math.sin(p[2] * 0.15 + 2);
        return Math.abs(p[1]) > 25 ? C.white : q > 0.75 ? [0.4, 0.8, 0.4] : [0.25, 0.6, 0.95]; } });
    }
  });

  function mul(seed) { var s = (seed >>> 0) || 1; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  /* ================================================================ placement */
  function Placer(track, R, seed) {
    this.tr = track; this.R = R; this.rnd = R.util.rng(seed); this.props = [];
    var sum = 0; track.samples.forEach(function (s) { sum += s.curv; });
    this.inside = sum > 0 ? 1 : -1;          /* the loop's interior is on this side (lat sign) */
    this.pr = {};
  }
  /* distance beyond the barrier (negative = inside the corridor) and the
   * projection */
  Placer.prototype.beyond = function (x, z) {
    var p = this.tr.project(x, z, -1, this.pr);
    return Math.abs(p.lat) - p.wall;
  };
  Placer.prototype.hidesView = function (x, z) {
    var tr = this.tr, p = tr.project(x, z, -1, this.pr), out = Math.abs(p.lat) - p.wall;
    if (out > 30) return false;
    var n = tr.n, i0 = p.i, worst = 0;
    for (var k = -18; k <= 18; k++) {
      var c = tr.samples[(i0 + k + n) % n].curv;
      if (Math.abs(c) > Math.abs(worst)) worst = c;
    }
    if (Math.abs(worst) > 1 / 95 && SR.sign(worst) === SR.sign(p.lat)) return true;   /* inside of a bend */
    var dStart = SR.mod(p.d + 70, tr.length);
    if (dStart < 115 && out < 14) return true;                                         /* start straight */
    return false;
  };
  Placer.prototype.free = function (x, z, r) {
    if (!this.R.util.clearOfTrack(this.tr, x, z, r)) return false;
    for (var i = this.props.length - 1; i >= 0; i--) {
      var q = this.props[i], rr = q.r + r + 0.4;
      if ((q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) < rr * rr) return false;
    }
    return true;
  };
  /* place model `kind` at x,z if it fits; returns true when placed */
  Placer.prototype.put = function (b, kind, x, z, r, o) {
    o = o || {};
    if (!o.force && !this.free(x, z, r)) return false;
    if (o.tall && !o.force && this.hidesView(x, z)) return false;
    this.props.push({ kind: kind, x: x, z: z, r: r });
    if (b) {
      b.push({ at: [x, o.y || 0, z], rot: [0, o.rot != null ? o.rot : this.rnd() * TAU, 0], scale: o.scale || 1 });
      SR.models.get(kind).add(b, o);
      b.pop();
    }
    return true;
  };
  /* random point `extra` metres past the barrier at lap distance d */
  Placer.prototype.edge = function (d, side, extra) { return this.R.util.edgePoint(this.tr, d, side, extra); };
  /* scatter n tries of a prop in a band [e0, e1] m past the barrier */
  Placer.prototype.scatter = function (b, kind, tries, e0, e1, r, opts) {
    var placed = 0, L = this.tr.length;
    for (var i = 0; i < tries && !(opts && opts.max && placed >= opts.max); i++) {
      var side = opts && opts.side ? opts.side : (this.rnd() < 0.5 ? -1 : 1);
      var p = this.edge(this.rnd() * L, side, e0 + this.rnd() * (e1 - e0));
      var o = {}; if (opts) for (var k in opts) o[k] = opts[k];
      o.v = this.rnd();
      if (opts && opts.scaleRange) o.scale = opts.scaleRange[0] + this.rnd() * (opts.scaleRange[1] - opts.scaleRange[0]);
      if (this.put(b, kind, p.x, p.z, r * (o.scale || 1), o)) placed++;
    }
    return placed;
  };
  Placer.prototype.facing = function (x, z) {          /* yaw that makes +Z face the nearest road */
    var p = this.tr.project(x, z, -1, this.pr);
    return Math.atan2(p.cx - x, p.cz - z);
  };

  /* ---- shared: grandstand + bunting along the start straight */
  function startArea(P, b, look) {
    var tr = P.tr, out = -P.inside;
    var g = P.edge(-18, out, 3.5);
    P.put(b, 'grandstand', g.x, g.z, 6, { force: true, rot: P.facing(g.x, g.z), seed: 5 });
    P.props[P.props.length - 1].r = 2.2;   /* its footprint lies behind its centre, away from the road */
    /* bunting: poles both sides, ropes between, pennants on the ropes */
    [-1, 1].forEach(function (side) {
      var prev = null;
      for (var d = -60; d <= 50; d += 11) {
        if (side === out && d > -34 && d < -2) { prev = null; continue; }   /* the grandstand is there */
        var p = P.edge(d, side, 1.6);
        b.cylinder({ r: 0.1, h: 4, seg: 5, at: [p.x, 2, p.z], color: C.white });
        b.sphere({ r: 0.18, seg: 5, rings: 3, at: [p.x, 4.05, p.z], color: FLAGS[(d / 11 + 6) % FLAGS.length | 0] });
        P.props.push({ kind: 'pole', x: p.x, z: p.z, r: 0.2 });
        if (prev) {
          var dx = p.x - prev.x, dz = p.z - prev.z, L = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
          b.cylinder({ r: 0.035, h: L, seg: 3, at: [(p.x + prev.x) / 2, 3.75, (p.z + prev.z) / 2], rot: [PI / 2, yaw, 0], color: C.white, outline: false });
          for (var k = 1; k < L / 0.9; k++) {
            var u = k * 0.9 / L, sag = Math.sin(u * PI) * 0.35;
            b.cone({ r: 0.28, h: 0.62, seg: 3, at: [prev.x + dx * u, 3.4 - sag, prev.z + dz * u], rot: [PI, yaw, 0], color: FLAGS[k % FLAGS.length], outline: false });
          }
        }
        prev = p;
      }
    });
  }

  /* ---- shared: wooden planks over the road in a 'boardwalk' zone */
  function planks(tr, R, z, dec) {
    var sp = R.util.subPath(tr, z.d0, z.len, 0.55);
    dec.ribbon({ path: sp.path, from: function (i) { return -sp.hw[i] - 0.4; }, to: function (i) { return sp.hw[i] + 0.4; }, y: 0.06,
      colorFn: function (i) { return i % 2 ? C.plank : (hash(i, 3, 1) > 0.85 ? shade(C.plank2, 0.85) : C.plank2); } });
    return sp;
  }

  /* ---- shared: decal helpers (flat things on the ground, no outline) */
  function islandDisc(d, x, z, r, col, y) {
    d.disc({ r: r, seg: Math.max(9, Math.round(r * 2.2)), at: [x, y || 0.02, z], color: col, outline: false });
  }

  /* ================================================================ per track */
  var builders = {};

  builders.grove = function (tr, G, R) {
    var P = new Placer(tr, R, 101), b = G.builder(), dec = G.builder();
    var parts = tr.def.parts || {};
    startArea(P, b);
    /* a red barn in the middle of the orchard: the grove's landmark */
    var bd = tr.bounds, best = null;
    for (var gx = bd.minX; gx < bd.maxX; gx += 6) for (var gz = bd.minZ; gz < bd.maxZ; gz += 6) {
      var pr = tr.project(gx, gz, -1, {});
      if (SR.sign(pr.lat) !== P.inside) continue;
      var dd = Math.abs(pr.lat) - pr.wall;
      if (!best || dd > best.dd) best = { x: gx, z: gz, dd: dd };
    }
    if (best && best.dd > 12) {
      P.put(b, 'barn', best.x, best.z, 7, { rot: P.facing(best.x, best.z) + PI, force: true });
      for (var k = 0; k < 5; k++) P.put(b, 'crate', best.x + 7 + k * 1.6, best.z - 5 + (k % 2), 1, { rot: 0.1 * k });
    }
    /* orchard rows: neat rows inside the loop, looser outside */
    var trees = 0, maxTrees = 128, cand = [[], []];
    for (var x = bd.minX - 60; x < bd.maxX + 60; x += 11) {
      for (var z = bd.minZ - 60; z < bd.maxZ + 60; z += 9.5) {
        var jx = x + (P.rnd() - 0.5) * 1.6, jz = z + (P.rnd() - 0.5) * 1.6;
        var pr2 = tr.project(jx, jz, -1, {}), dd2 = Math.abs(pr2.lat) - pr2.wall, inside = SR.sign(pr2.lat) === P.inside;
        if (dd2 < 3 || dd2 > (inside ? 70 : 34)) continue;
        if (P.rnd() > (inside ? 0.8 : 0.5)) continue;
        cand[inside ? 0 : 1].push([jx, jz]);
      }
    }
    /* the orchard inside the loop first (it is what the camera sees most), then the outside rows */
    [[cand[0], 62], [cand[1], maxTrees]].forEach(function (cc) {
      cc[0].forEach(function (q) {
        if (trees >= cc[1]) return;
        if (P.put(b, 'orange-tree', q[0], q[1], 2.3, { tall: true, v: P.rnd(), scale: 0.9 + P.rnd() * 0.35 })) trees++;
      });
    });
    /* low stuff where trees may not stand (inside of bends, near the road) */
    P.scatter(b, 'crate', 30, 2, 10, 1.0, {});
    P.scatter(b, 'picnic', 10, 4, 16, 1.4, {});
    /* where the oranges come from: a pile of crates beside the Orange Alley */
    if (parts.alley) {
      for (var s = -1; s <= 1; s += 2) {
        var dA = parts.alley.d0 + parts.alley.len * 0.6;
        for (var c = 0; c < 5; c++) {
          var e = P.edge(dA - 3 + c * 1.6, s, 2.6 + (c % 2) * 1.3);
          P.put(b, 'crate', e.x, e.z, 0.9, { rot: P.facing(e.x, e.z) + (c % 3) * 0.2 });
        }
        var eo = P.edge(dA + 6, s, 4.5);
        if (P.put(null, 'big-orange', eo.x, eo.z, 1.4)) b.sphere({ r: 1.4, seg: 9, rings: 6, at: [eo.x, 1.4, eo.z], color: C.orange });
      }
    }
    return { meshes: [b.build({ name: 'grove-props' })], props: P.props };
  };

  builders.lagoon = function (tr, G, R) {
    var P = new Placer(tr, R, 202), b = G.builder(), dec = G.builder(), steam = [];
    startArea(P, b);
    /* boardwalks: planks over the road, water under the shoulders */
    tr.zones.forEach(function (z) {
      if (z.kind !== 'boardwalk') return;
      var sp = planks(tr, R, z, dec);
      [-1, 1].forEach(function (side) {
        var shF = function (i) { var p = tr.pointAt(z.d0 + z.len * i / (sp.path.length - 1), 0); return side * (p.hw + 0.4); };
        var shT = function (i) { var p = tr.pointAt(z.d0 + z.len * i / (sp.path.length - 1), 0); return side * (p.hw + p.sh + 0.6); };
        dec.ribbon({ path: sp.path, from: side < 0 ? shT : shF, to: side < 0 ? shF : shT, y: 0.045, color: C.water });
        /* pilings along the deck edge, just past the barrier */
        for (var dd = 0; dd < z.len; dd += 6) {
          var e = P.edge(z.d0 + dd, side, 0.9);
          b.cylinder({ r: 0.22, h: 1.5, seg: 6, at: [e.x, 0.6, e.z], color: C.woodD });
        }
      });
    });
    /* sand islands with bamboo, palms and steaming hot pools */
    var islands = 0;
    for (var i = 0; i < 160 && islands < 34; i++) {
      var side = P.rnd() < 0.55 ? P.inside : -P.inside, r = 4 + P.rnd() * 7;
      var p = P.edge(P.rnd() * tr.length, side, r + 2 + P.rnd() * 28);
      if (!P.free(p.x, p.z, r)) continue;
      var what = P.rnd(), tall = what < 0.62;
      if (tall && P.hidesView(p.x, p.z)) what = 0.9;
      islandDisc(dec, p.x, p.z, r, C.sand, 0.02);
      islandDisc(dec, p.x, p.z, r + 0.9, mix(C.sand, C.water, 0.5), 0.012);
      P.props.push({ kind: 'island', x: p.x, z: p.z, r: r });
      islands++;
      if (what < 0.32) { b.push({ at: [p.x, 0, p.z], rot: [0, P.rnd() * TAU, 0] }); SR.models.get('bamboo').add(b, { v: P.rnd() }); b.pop(); }
      else if (what < 0.62) { b.push({ at: [p.x, 0, p.z], rot: [0, P.rnd() * TAU, 0], scale: 0.9 + P.rnd() * 0.3 }); SR.models.get('palm').add(b, { v: P.rnd() }); b.pop(); }
      else {
        var pr = Math.min(r - 1.2, 3.2);
        b.push({ at: [p.x, 0, p.z] }); SR.models.get('pool').add(b, { r: pr }); b.pop();
        islandDisc(dec, p.x, p.z, pr - 0.2, C.hot, 0.05);
        steam.push([p.x, p.z, pr]);
      }
    }
    /* lily pads on the water */
    for (var l = 0; l < 220; l++) {
      var lp = P.edge(P.rnd() * tr.length, P.rnd() < 0.5 ? -1 : 1, 1.5 + P.rnd() * 30), lr = 0.7 + P.rnd() * 0.9;
      if (!P.free(lp.x, lp.z, lr)) continue;
      dec.disc({ r: lr, seg: 8, at: [lp.x, 0.03, lp.z], color: P.rnd() < 0.5 ? [0.3, 0.68, 0.3] : [0.38, 0.74, 0.32], outline: false });
      if (P.rnd() < 0.25) b.sphere({ r: 0.22, seg: 5, rings: 3, at: [lp.x, 0.2, lp.z], color: [1, 0.6, 0.8], outline: false });
      P.props.push({ kind: 'lily', x: lp.x, z: lp.z, r: lr });
    }
    /* a steamy pool in the middle of the Bay */
    var parts = tr.def.parts || {};
    if (parts.bay) {
      /* the bend's centre: offset toward the inside by the turning radius */
      var s0 = tr.sampleAt(parts.bay.d0 + parts.bay.len / 2), rad = 1 / Math.max(1e-3, Math.abs(s0.curv)), sg = SR.sign(s0.curv);
      var bx = s0.x + s0.nx * sg * rad, bz = s0.z + s0.nz * sg * rad;
      if (P.free(bx, bz, 2.5)) {
        islandDisc(dec, bx, bz, 3.4, C.sand, 0.02);
        b.push({ at: [bx, 0, bz] }); SR.models.get('pool').add(b, { r: 2.4 }); b.pop();
        islandDisc(dec, bx, bz, 2.2, C.hot, 0.05);
        steam.push([bx, bz, 2.4]);
        P.props.push({ kind: 'pool', x: bx, z: bz, r: 2.6 });
      }
    }
    return {
      meshes: [b.build({ name: 'lagoon-props' }), { mesh: dec.build({ name: 'lagoon-decals', outline: false }), opts: { offset: 3 } }],
      props: P.props,
      frame: function (G2, race, ctx) {
        var t = ctx.time;
        for (var q = 0; q < steam.length; q++) {
          var st = steam[q];
          for (var j = 0; j < 3; j++) {
            var ph = (t * 0.35 + j / 3 + q * 0.37) % 1;
            G2.sprite({ x: st[0] + Math.sin(q + j * 2) * st[2] * 0.4, y: 0.5 + ph * 4, z: st[1] + Math.cos(q * 3 + j) * st[2] * 0.4,
              size: 1.4 + ph * 2.2, tex: 'puff', color: [1, 1, 1], alpha: 0.45 * Math.sin(ph * PI) });
          }
        }
      }
    };
  };

  builders.canyon = function (tr, G, R) {
    var P = new Placer(tr, R, 303), b = G.builder();
    startArea(P, b);
    /* big hoodoo rock towers further out: the canyon skyline */
    P.scatter(b, 'hoodoo', 80, 22, 90, 3.5, { tall: true, h: 12, max: 26 });
    P.props.forEach(function (q) { if (q.kind === 'hoodoo') q.r = 3.5; });
    /* sleepy rocks watching the race from beside the road */
    var parts = tr.def.parts || {}, names = ['top', 'west', 'floor', 'back', 'drop'];
    names.forEach(function (n, i) {
      var pt = parts[n]; if (!pt) return;
      var side = i % 2 ? -1 : 1, e = P.edge(pt.d0 + pt.len * 0.5, side, 4.2);
      P.put(b, 'sleepy-rock', e.x, e.z, 2.3, { rot: P.facing(e.x, e.z) });
    });
    /* bandana flags along the straights, just past the rocks */
    ['top', 'floor', 'west', 'home', 'start'].forEach(function (n) {
      var pt = parts[n]; if (!pt) return;
      for (var d = 8; d < pt.len - 5; d += 22) {
        var side = (Math.floor(d / 22) % 2) ? 1 : -1, e = P.edge(pt.d0 + d, side, 2.0);
        P.put(b, 'bandana-flag', e.x, e.z, 0.6, { rot: tr.pointAt(pt.d0 + d, 0).heading + PI / 2 });
      }
    });
    P.scatter(b, 'cactus', 160, 3, 45, 1.3, { tall: true, scaleRange: [0.85, 1.25], max: 42 });
    P.scatter(b, 'boulder', 60, 2, 30, 2.2, { max: 34 });
    return { meshes: [b.build({ name: 'canyon-props' })], props: P.props };
  };


  /* ---- shared by the wild worlds */
  function partD(tr, name, f) { var p = (tr.def.parts || {})[name]; return p ? p.d0 + p.len * f : 0; }
  /* centre of the circle a named bend turns around */
  function bendCentre(tr, name) {
    var s = tr.sampleAt(partD(tr, name, 0.5)), rad = 1 / Math.max(1e-3, Math.abs(s.curv)), g = SR.sign(s.curv);
    return { x: s.x + s.nx * g * rad, z: s.z + s.nz * g * rad, r: rad };
  }
  /* n drifting specks in a box around every live camera: fn(i, x, y, z, h1, h2). They wrap round, so the air is
   * always full wherever the karts go. o = {n, w (m across), h (m tall), vx, vy, vz (m/s)} */
  function motes(R, t, o, fn) {
    var cams = R.cams || [], live = Math.max(1, R._views ? R._views.length : 1);
    for (var c = 0; c < cams.length && c < live; c++) {
      if (!cams[c]) continue;
      var e = cams[c].eye, w = o.w, h = o.h;
      for (var i = 0; i < o.n; i++) {
        var a = hash(i, 1, 3), b = hash(i, 5, 7), d = hash(i, 9, 2);
        var x = e[0] + SR.mod(a * w + (o.vx || 0) * t - e[0], w) - w / 2, z = e[2] + SR.mod(b * w + (o.vz || 0) * t - e[2], w) - w / 2;
        fn(i, x, SR.mod(d * h + (o.vy || 0) * t * (0.7 + a * 0.6), h), z, a, b);
      }
    }
  }
  /* slanted additive light shafts scattered over the map */
  function lightShafts(G, tr, rnd, n, h, col) {
    var b = G.builder(), bd = tr.bounds;
    for (var i = 0; i < n; i++) {
      var x = bd.minX + rnd() * (bd.maxX - bd.minX), z = bd.minZ + rnd() * (bd.maxZ - bd.minZ), w = 5 + rnd() * 8, yaw = rnd() * PI;
      b.quad({ size: [w, h], at: [x, h * 0.48, z], rot: [PI / 2 - 0.22, yaw, 0], outline: false,
        colorFn: function (p) { return p[2] < 0 ? col : [0, 0, 0]; } });       /* bright at the top, gone at the ground */
    }
    return { mesh: b.build({ name: 'light-shafts', outline: false }), opts: { alpha: 0.13, unlit: true, blend: 'add', cull: false, depthWrite: false, fog: 0, outline: false } };
  }
  /* something that flies or swims in a circle: {mesh, x, z, r, y, w (rad/s), a0, s} */
  function drawCircler(G, m, t, opts) {
    var a = m.a0 + t * m.w, dir = m.w > 0 ? 1 : -1;
    G.draw(m.mesh, G.m4.fromTRS(MM, [m.x + Math.sin(a) * m.r, m.y + Math.sin(t * 0.8 + m.a0 * 5) * 0.8, m.z + Math.cos(a) * m.r],
      [0, a + dir * PI / 2 + Math.sin(t * 6 + m.a0) * 0.06, -dir * 0.12], m.s || 1), opts);
    return a;
  }

  builders.tank = function (tr, G, R) {
    var P = new Placer(tr, R, 404), b = G.builder(), bd = tr.bounds, i, k;
    startArea(P, b);
    /* the toy castle in the fish's belly, treasure and shells around it */
    var c = bendCentre(tr, 'nose');
    P.put(b, 'castle', c.x - 34, c.z, 13, { rot: P.rnd() * 0.4 + PI / 2, scale: 1.35, force: true });
    P.put(b, 'treasure', c.x - 4, c.z + 22, 2, { scale: 1.6 });
    P.put(b, 'treasure', c.x + 6, c.z - 26, 2, { scale: 1.6 });
    ['back', 'belly', 'neckTop', 'neckBot', 'finTop'].forEach(function (n, j) {
      var e = P.edge(partD(tr, n, 0.5), j % 2 ? P.inside : -P.inside, 4);
      P.put(b, 'treasure', e.x, e.z, 1.8, { rot: P.facing(e.x, e.z), scale: 1.2 });
    });
    /* rainbow hoops over the road along the back */
    for (i = 0; i < 4; i++) {
      var p = tr.pointAt(partD(tr, 'back', 0.25 + i * 0.13), 0), Rr = p.hw + p.sh + 2.6;
      b.torus({ R: Rr, r: 0.75, seg: 22, tube: 5, at: [p.x, 0, p.z], rot: [PI / 2, p.heading, 0], scale: [1, 1, 0.62], color: FLAGS[i],
        colorFn: (function (q) { return function (v) { return Math.floor((Math.atan2(v[0], v[2]) + PI) * 5) % 2 ? FLAGS[q] : C.white; }; })(i) });
    }
    P.scatter(b, 'kelp', 150, 2.5, 34, 1.4, { tall: true, max: 34 });
    P.scatter(b, 'coral', 150, 2, 40, 1.9, { scaleRange: [0.8, 1.7], max: 36 });
    P.scatter(b, 'brain-coral', 80, 2, 30, 1.7, { scaleRange: [0.7, 1.6], max: 22 });
    P.scatter(b, 'shell', 90, 1.6, 14, 1.0, { max: 24 });
    /* the tank itself: a black frame, corner posts, light streaks on the glass */
    var f = G.builder(), gl = G.builder(), M = 62, x0 = bd.minX - M, x1 = bd.maxX + M, z0 = bd.minZ - M, z1 = bd.maxZ + M, H = 84, F = [0.13, 0.12, 0.2];
    [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]].forEach(function (w) {
      var dx = w[2] - w[0], dz = w[3] - w[1], L = Math.hypot(dx, dz), mx = (w[0] + w[2]) / 2, mz = (w[1] + w[3]) / 2, yaw = Math.atan2(dx, dz);
      f.box({ size: [4, 9, L + 4], at: [mx, 4, mz], rot: [0, yaw, 0], color: F });
      f.box({ size: [5, 6, L + 5], at: [mx, H, mz], rot: [0, yaw, 0], color: F });
      f.box({ size: [5, H, 5], at: [w[0], H / 2, w[1]], color: F });
      for (var q = 0; q < 5; q++) {
        var u = (q + 0.5) / 5 - 0.5;
        gl.quad({ size: [L * 0.03 * (1 + q % 3), H * 0.8], at: [mx + dx * u, H * 0.5, mz + dz * u], rot: [PI / 2, yaw + PI / 2, 0.42], color: [0.7, 0.95, 1], outline: false });
      }
    });
    /* swimmers: little schools, and jellyfish that hang over the road */
    var cols = [[[1, 0.52, 0.15], C.white], [[0.3, 0.55, 1], [1, 0.9, 0.3]], [[1, 0.85, 0.25], [0.2, 0.2, 0.3]], [[1, 0.5, 0.75], [0.6, 0.35, 0.9]]];
    var swim = [];
    cols.forEach(function (cc, ci) {
      var sb = G.builder();
      for (var q = 0; q < 6; q++) { sb.push({ at: [(q % 3 - 1) * 2.4 + (q > 2 ? 1.1 : 0), (q * 1.7) % 2.6, -Math.floor(q / 3) * 3 - (q % 3) * 0.9], scale: 0.8 + (q % 2) * 0.35 }); SR.models.get('fish').add(sb, { c: cc }); sb.pop(); }
      var mesh = sb.build({ name: 'school' + ci });
      for (var j = 0; j < 2; j++) {
        var d = (ci * 2 + j + 0.5) / 8 * tr.length, q0 = tr.pointAt(d, 0);
        swim.push({ mesh: mesh, x: q0.x, z: q0.z, r: 17 + ci * 4, y: 5.5 + (ci + j) % 3 * 2, w: (j ? -1 : 1) * (0.16 + ci * 0.03), a0: ci * 1.9 + j * 3, s: 1.15 });
      }
    });
    var jb = G.builder(); SR.models.get('jelly').add(jb);
    var jelly = jb.build({ name: 'jelly' }), jellies = [];
    ['finTop', 'neckTop', 'nose', 'neckBot', 'finBot', 'belly'].forEach(function (n, j) { var q = tr.pointAt(partD(tr, n, 0.4), (j % 2 ? 1 : -1) * 6); jellies.push([q.x, 9 + j % 3, q.z, q.heading + PI]); });
    var kb = G.builder(); SR.models.get('kitty').add(kb); var kitty = kb.build({ name: 'kitty' });
    kb = G.builder(); SR.models.get('kitty-pupils').add(kb); var pupils = kb.build({ name: 'kitty-pupils', outline: false });
    /* dancing light on the sand and the road */
    var cb = G.builder(), path = [], lo = [], hi = [];
    tr.samples.forEach(function (q) { path.push([q.x, 0, q.z]); hi.push(q.hw + q.sh + 9); lo.push(-(q.hw + q.sh + 9)); });
    cb.ribbon({ path: path, closed: true, from: lo, to: hi, y: 0.09, vScale: 17, uRepeat: 3 });
    var caust = null;
    if (R.ready) caust = G.makeTexture(256, 256, function (ctx, w, h) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
      var r = G.rng(12); ctx.lineCap = 'round';
      for (var n = 0; n < 34; n++) {
        var cx = r() * w, cy = r() * h, rad = 20 + r() * 26, ph = r() * TAU, wd = 2 + r() * 3.5;
        for (var ox = -1; ox <= 1; ox++) for (var oy = -1; oy <= 1; oy++) {
          ctx.beginPath();
          for (var q = 0; q <= 22; q++) { var a = q / 22 * TAU, rr = rad * (1 + 0.24 * Math.sin(a * 3 + ph) + 0.12 * Math.sin(a * 5 + ph * 2)); ctx.lineTo(cx + ox * w + Math.cos(a) * rr, cy + oy * h + Math.sin(a) * rr); }
          ctx.strokeStyle = 'rgba(190,250,255,0.13)'; ctx.lineWidth = wd * 3; ctx.stroke();
          ctx.strokeStyle = 'rgba(225,255,255,0.4)'; ctx.lineWidth = wd; ctx.stroke();
        }
      }
    }, { repeat: true });
    var cOpt = { tex: caust, alpha: 0.34, unlit: true, blend: 'add', depthWrite: false, offset: 5, uvOffset: [0, 0], outline: false };
    var meshes = [b.build({ name: 'tank-props' }), { mesh: f.build({ name: 'tank-frame' }), opts: { fog: 0.5 } },
      { mesh: gl.build({ name: 'tank-glass', outline: false }), opts: { alpha: 0.16, unlit: true, blend: 'add', cull: false, depthWrite: false, fog: 0, outline: false } },
      lightShafts(G, tr, P.rnd, 22, 70, [0.75, 1, 1])];
    if (caust) meshes.push({ mesh: cb.build({ name: 'caustics', outline: false }), opts: cOpt });
    /* the kitty strolls around the tank, always just ahead of the kart it is watching */
    var K = { a: null }, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2 + 62, hz = (z1 - z0) / 2 + 62;
    return {
      meshes: meshes, props: P.props, own: [kitty, pupils, jelly].concat(swim.map(function (m) { return m.mesh; })), tex: caust,
      frame: function (G2, race, ctx) {
        var t = ctx.time, q, m;
        cOpt.uvOffset[0] = (Math.sin(t * 0.31) * 0.12 + t * 0.012) % 1; cOpt.uvOffset[1] = (t * 0.035) % 1;
        for (q = 0; q < swim.length; q++) drawCircler(G2, swim[q], t);
        for (q = 0; q < jellies.length; q++) {
          m = jellies[q]; var pu = Math.sin(t * 2.2 + q * 1.3);
          G2.draw(jelly, G2.m4.fromTRS(MM, [m[0], m[1] + Math.sin(t * 0.9 + q) * 1.1, m[2]], [0, m[3], Math.sin(t + q) * 0.12], [1 + pu * 0.09, 1 - pu * 0.12, 1 + pu * 0.09]), { alpha: 0.88, transparent: true });
        }
        var kart = race && (race.humans && race.humans[0] || race.karts[0]), want = K.a == null ? 0.4 : K.a, lx = 0, ly = 0;
        if (kart) want = Math.atan2((kart.x + Math.sin(kart.heading) * 190 - cx) / hx, (kart.z + Math.cos(kart.heading) * 190 - cz) / hz);
        if (K.a == null) K.a = want;
        K.a += SR.angleDiff(K.a, want) * (1 - Math.exp(-0.7 * Math.min(0.1, ctx.dt || 0)));
        /* on the rim of the box, not an ellipse, so the glass is always in front of it */
        var sx = Math.sin(K.a), cs = Math.cos(K.a), sc = 1 / Math.max(Math.abs(sx), Math.abs(cs));
        var kx = cx + sx * sc * hx, kz = cz + cs * sc * hz, yaw = Math.atan2(cx - kx, cz - kz);
        if (kart) { var rel = SR.angleDiff(yaw, Math.atan2(kart.x - kx, kart.z - kz)); lx = SR.clamp(rel * 5, -4, 4); ly = -2.5; }
        var ky = -8 + Math.sin(t * 0.8) * 2, blink = t % 4.6 < 0.16 ? 0.12 : 1;
        G2.draw(kitty, G2.m4.fromTRS(MM, [kx, ky, kz], [0, yaw, Math.sin(t * 0.5) * 0.06], 1), { fog: 0.42 });
        G2.draw(pupils, G2.m4.fromTRS(MM, [kx + Math.cos(yaw) * lx, ky + ly + KIT.eyeY * (1 - blink), kz - Math.sin(yaw) * lx], [0, yaw, Math.sin(t * 0.5) * 0.06], [1, blink, 1]), { fog: 0.42, outline: false });
        motes(R, t, { n: 46, w: 44, h: 15, vy: 1.3 }, function (i2, x, y, z, a, b2) {
          G2.sprite({ x: x + Math.sin(t * 1.4 + i2) * 0.4, y: y, z: z, size: 0.14 + a * 0.34, tex: i2 % 4 ? 'bubble' : 'dot', color: [0.9, 1, 1], alpha: (i2 % 4 ? 0.7 : 0.35) * Math.min(1, (15 - y) / 3) });
        });
      }
    };
  };

  builders.jungle = function (tr, G, R) {
    var P = new Placer(tr, R, 505), b = G.builder(), dec = G.builder(), wat = G.builder(), i;
    startArea(P, b);
    /* vine gates: two trees with a branch across the road, wherever a monkey swings */
    var V = SR.tracks.VINE;
    tr.hazards.forEach(function (h) {
      if (h.entity !== 'monkey') return;
      var a = P.edge(h.d, -1, 2.6), c = P.edge(h.d, 1, 2.6);
      [a, c].forEach(function (q, j) { P.put(b, 'jungle-tree', q.x, q.z, 1.2, { force: true, v: 0.3 + j * 0.4, h: 13.5 }); });
      var dx = c.x - a.x, dz = c.z - a.z;
      b.cylinder({ r: 0.42, h: Math.hypot(dx, dz), seg: 6, at: [(a.x + c.x) / 2, V.pivot + 0.3, (a.z + c.z) / 2], rot: [PI / 2, Math.atan2(dx, dz), 0], color: BARK });
      for (var q = 1; q < 6; q++) b.ellipsoid({ radii: [0.9, 0.3, 0.7], seg: 6, rings: 3, at: [a.x + dx * q / 6, V.pivot + 0.7, a.z + dz * q / 6], color: JL[q % 4] });
    });
    /* a giant hollow log to drive through */
    var lg = R.util.subPath(tr, partD(tr, 'mid1', 0) - 4, 20, 2.5), W = 0, shape = [], n = 9;
    lg.hw.forEach(function (v) { W = Math.max(W, v); });
    W += tr.def.shoulder + 1.5;
    for (i = 0; i <= n; i++) { var a1 = i / n * PI; shape.push([-Math.cos(a1) * (W + 1.4), Math.sin(a1) * 11.2]); }
    for (i = n; i >= 0; i--) { a1 = i / n * PI; shape.push([-Math.cos(a1) * W, Math.sin(a1) * 9.8]); }
    b.extrude({ path: lg.path, closed: false, caps: false, shape: shape, flat: true, colorFn: function (sg, e) {   /* (a cap would wall up the tunnel) */
      return e >= 2 && e <= 6 ? (sg + e) % 3 ? [0.36, 0.56, 0.26] : [0.28, 0.48, 0.24] : e > n ? [0.36, 0.25, 0.17] : (e + sg) % 2 ? BARK : shade(BARK, 0.85); } });
    [0, 20].forEach(function (d) {                 /* pale sawn rims at both ends */
      var q = tr.pointAt(partD(tr, 'mid1', 0) - 4 + d, 0);
      b.torus({ R: W + 0.7, r: 1.0, seg: 22, tube: 4, at: [q.x, 0, q.z], rot: [PI / 2, q.heading, 0], scale: [1, 1, 10.5 / (W + 0.7)], color: [0.82, 0.62, 0.4] });
    });
    /* the river: water on both sides of the road, a waterfall at one end, planks over the bridge strand */
    var zr = null, fall = null;
    tr.zones.forEach(function (z) { if (z.river) zr = z; });
    if (zr) {
      var o = tr.pointAt(zr.d0 + zr.len / 2, 0), br = tr.pointAt(partD(tr, 'bridge', 0) + 42, 0), wall = o.hw + o.sh + 0.2, rx = SR.sign(o.x - br.x);
      var xs = [[o.x + rx * wall, o.x + rx * 52], [o.x - rx * wall, br.x + rx * wall], [br.x - rx * wall, br.x - rx * 72]];
      xs.forEach(function (q) {
        var L = Math.abs(q[1] - q[0]), mx = (q[0] + q[1]) / 2;
        dec.quad({ size: [L, 16], at: [mx, 0.02, o.z], color: [0.55, 0.42, 0.28], outline: false });
        wat.quad({ size: [L, 12], uv: [L / 9, 12 / 9], at: [mx, 0.05, o.z], color: [0.8, 0.95, 0.95], outline: false });
        for (var u = 3; u < L; u += 5.5) for (var sd = -1; sd <= 1; sd += 2) {
          var bx = Math.min(q[0], q[1]) + u, bz = o.z + sd * 7.4;
          if (P.free(bx, bz, 0.8)) b.ellipsoid({ radii: [0.9, 0.55, 0.7], seg: 5, rings: 2, flat: true, at: [bx, 0.2, bz], color: u % 2 < 1 ? C.stone : C.stoneD });
        }
      });
      islandDisc(dec, o.x + rx * 52, o.z, 11, [0.55, 0.42, 0.28], 0.02);          /* it ends in a pond */
      wat.disc({ r: 9, seg: 18, at: [o.x + rx * 52, 0.055, o.z], color: [0.8, 0.95, 0.95], outline: false });
      P.props.push({ kind: 'pond', x: o.x + rx * 52, z: o.z, r: 11 });
      [[o.x + rx * wall, rx, 34], [br.x - rx * wall, -rx, 56]].forEach(function (q) {
        for (var u2 = 6.5; u2 < q[2]; u2 += 6) P.props.push({ kind: 'river', x: q[0] + q[1] * u2, z: o.z, r: 5 });
      });
      /* cliff and falling water */
      rx = -rx; fall = { x: br.x + rx * 72, z: o.z, y: 26, dir: rx };
      for (i = 0; i < 9; i++) {
        var cw = 9 + (i * 5) % 6;
        b.cylinder({ rBottom: cw, rTop: cw * 0.8, h: 24 + (i * 7) % 9, seg: 7, flat: true, at: [fall.x + rx * (9 + (i % 2) * 5), 12, fall.z + (i - 4) * 10], rot: [0, i, 0], color: i % 2 ? [0.42, 0.45, 0.38] : [0.36, 0.4, 0.34] });
        b.ellipsoid({ radii: [cw * 0.95, 2.6, cw * 0.95], seg: 8, rings: 4, at: [fall.x + rx * (9 + (i % 2) * 5), 24.5 + (i * 7) % 9 / 2, fall.z + (i - 4) * 10], color: JL[i % 4] });
      }
      P.props.push({ kind: 'cliff', x: fall.x + rx * 10, z: fall.z, r: 22 });
    }
    var fb = G.builder();
    if (fall) fb.quad({ size: [13, 27], uv: [1.5, 3], at: [fall.x - fall.dir * 1.5, 13, fall.z], rot: [PI / 2, -fall.dir * PI / 2, 0], color: C.white, outline: false });
    tr.zones.forEach(function (z) { if (z.kind === 'boardwalk') planks(tr, R, z, dec); });
    /* the lost capybara temple, dead ahead of the start line */
    var t0 = tr.pointAt(0, 0), tc = { x: t0.x + Math.sin(t0.heading) * 158, z: t0.z + Math.cos(t0.heading) * 158 };
    P.put(b, 'temple', tc.x, tc.z, 25, { rot: t0.heading + PI });
    /* frogs watch from the roadside */
    ['bend1', 'river', 'head', 'bridge', 'tail'].forEach(function (nm, j) {
      var e = P.edge(partD(tr, nm, 0.35), j % 2 ? -1 : 1, 2.6);
      P.put(b, 'frog', e.x, e.z, 1.4, { rot: P.facing(e.x, e.z) });
    });
    P.scatter(b, 'jungle-tree', 260, 3.5, 60, 2.2, { tall: true, scaleRange: [0.9, 1.35], max: 32 });
    P.scatter(b, 'big-flower', 120, 2, 16, 1.1, { max: 16, scaleRange: [0.8, 1.3] });
    var lv = G.builder(), leaves = 0;                /* leaves without ink outlines: half the triangles */
    P.scatter(lv, 'fern', 260, 1.8, 26, 1.4, { max: 54, scaleRange: [0.8, 1.6] });
    /* the wall of leaves behind it all: cheap blobs, no outlines */
    for (i = 0; i < 900 && leaves < 150; i++) {
      var le = P.edge(P.rnd() * tr.length, P.rnd() < 0.5 ? -1 : 1, 9 + P.rnd() * 48), lr = 3 + P.rnd() * 3.6;
      if (!P.free(le.x, le.z, lr) || P.hidesView(le.x, le.z) && P.beyond(le.x, le.z) < 16) continue;
      var lh = 2.6 + P.rnd() * 5, lc = JL[i % 4], lk = 0.8 + P.rnd() * 0.45;
      lv.dome({ r: lr, h: lh, rz: lr * 0.85, seg: 7, rings: 2, flat: true, at: [le.x, -0.2, le.z], rot: [0, i, 0], colorFn: (function (c, q) { return function (p) { return shade(c, q * (0.62 + 0.5 * p[1])); }; })(lc, lk) });
      P.props.push({ kind: 'bush', x: le.x, z: le.z, r: lr * 0.8 });
      leaves++;
    }
    /* parrots */
    var birds = [[0.95, 0.25, 0.25], [0.2, 0.7, 0.4], [0.25, 0.5, 0.98]].map(function (col, j) {
      var pb = G.builder(); SR.models.get('parrot').add(pb, { c: col });
      var q = tr.pointAt((j + 0.6) / 3.2 * tr.length, 0);
      return { mesh: pb.build({ name: 'parrot' + j }), x: q.x, z: q.z, r: 16 + j * 5, y: 7.5 + j, w: j % 2 ? -0.5 : 0.45, a0: j * 2, s: 1.5 };
    });
    var wb = G.builder(); SR.models.get('parrot-wing').add(wb); var wing = wb.build({ name: 'parrot-wing' });
    var look = R.ready ? R.look(tr.def) : null, wtex = R.ready ? R.util.zoneTex('water', look) : null;
    var wOpt = { tex: wtex, offset: 3, uvOffset: [0, 0] }, fOpt = { tex: wtex, unlit: true, uvOffset: [0, 0], cull: false };
    return {
      meshes: [b.build({ name: 'jungle-props' }), lv.build({ name: 'jungle-leaves', outline: false }), { mesh: dec.build({ name: 'jungle-decals', outline: false }), opts: { offset: 3 } },
        { mesh: wat.build({ name: 'jungle-river', outline: false }), opts: wOpt }, { mesh: fb.build({ name: 'waterfall', outline: false }), opts: fOpt },
        lightShafts(G, tr, P.rnd, 18, 42, [1, 0.95, 0.6])],
      props: P.props, own: birds.map(function (m) { return m.mesh; }).concat([wing]),
      frame: function (G2, race, ctx) {
        var t = ctx.time, q;
        wOpt.uvOffset[0] = (t * 0.12) % 1; fOpt.uvOffset[1] = (t * 0.75) % 1;
        for (q = 0; q < birds.length; q++) {
          var m = birds[q], a = drawCircler(G2, m, t), dir = m.w > 0 ? 1 : -1, y = m.y + Math.sin(t * 0.8 + m.a0 * 5) * 0.8, fl = Math.sin(t * 11 + q) * 0.7;
          for (var s = -1; s <= 1; s += 2) G2.draw(wing, G2.m4.fromTRS(MM, [m.x + Math.sin(a) * m.r, y + 0.25, m.z + Math.cos(a) * m.r], [0, a + dir * PI / 2 + (s < 0 ? PI : 0), fl], m.s));
        }
        if (fall) for (q = 0; q < 9; q++) {
          var ph = (t * 0.6 + q / 9) % 1;
          G2.sprite({ x: fall.x - fall.dir * (2.5 + ph * 4), y: 0.8 + ph * 3.5, z: fall.z + Math.sin(q * 2.3) * 6, size: 3 + ph * 3.5, tex: 'puff', color: [1, 1, 1], alpha: 0.6 * Math.sin(ph * PI) });
        }
        /* fireflies all the time; a warm shower comes and goes */
        motes(R, t, { n: 22, w: 46, h: 7, vx: 0.4, vy: 0.12 }, function (i2, x, y, z, a) {
          G2.sprite({ x: x + Math.sin(t * 1.1 + i2 * 2) * 1.2, y: 0.8 + y, z: z + Math.cos(t * 0.9 + i2) * 1.2, size: 0.5 + a * 0.4, tex: 'dot', color: [1, 0.95, 0.4], alpha: 0.35 + 0.55 * Math.max(0, Math.sin(t * 2.4 + i2 * 1.9)), blend: 'add' });
        });
        var wet = SR.clamp(Math.sin(t * 0.16 - 0.4) * 3, 0, 1);
        if (wet > 0.02) motes(R, t, { n: 120, w: 34, h: 14, vy: -21, vx: 1.5 }, function (i2, x, y, z) {
          G2.sprite({ x: x, y: y, z: z, w: 1.3, h: 0.32, rot: PI / 2, tex: 'streak', color: [0.85, 0.96, 1], alpha: 0.5 * wet });
        });
      }
    };
  };

  builders.moon = function (tr, G, R) {
    var P = new Placer(tr, R, 606), b = G.builder(), dec = G.builder(), sky = G.builder(), i, bd = tr.bounds;
    var cx = (bd.minX + bd.maxX) / 2, cz = (bd.minZ + bd.maxZ) / 2;
    startArea(P, b);
    /* a rocket waits in the crook of the crescent */
    var dc = bendCentre(tr, 'dip');
    P.put(b, 'rocket', dc.x, dc.z, 6, { scale: 1.6, force: true, rot: P.facing(dc.x, dc.z) });
    /* cheese craters: a rim with a dark hole */
    for (i = 0; i < 170; i++) {
      var side = P.rnd() < 0.5 ? 1 : -1, r = 1.6 + P.rnd() * P.rnd() * 6, e = P.edge(P.rnd() * tr.length, side, r + 1.5 + P.rnd() * 45);
      if (!P.free(e.x, e.z, r + 0.6)) continue;
      b.torus({ R: r, r: 0.3 + r * 0.09, seg: Math.round(8 + r * 0.8), tube: 3, at: [e.x, 0.02, e.z], scale: [1, 0.75, 1], color: [1, 0.86, 0.46] });
      islandDisc(dec, e.x, e.z, r, [0.72, 0.48, 0.16], 0.03);
      islandDisc(dec, e.x + r * 0.12, e.z - r * 0.12, r * 0.72, [0.58, 0.37, 0.13], 0.045);
      P.props.push({ kind: 'crater', x: e.x, z: e.z, r: r });
      if (P.props.length > 95) break;
    }
    /* mice in space suits cheer from the roadside */
    for (var d = 40; d < tr.length - 60; d += 46) {
      var sd = Math.floor(d / 46) % 2 ? 1 : -1, q = P.edge(d, sd, 2.4);
      P.put(b, 'moon-mouse', q.x, q.z, 0.9, { rot: P.facing(q.x, q.z), v: (d * 0.37) % 1, scale: 1.25 });
    }
    P.scatter(b, 'cheese-wedge', 150, 3, 48, 2.4, { scaleRange: [0.8, 2.6], max: 42 });
    P.scatter(b, 'cracker', 70, 2.5, 26, 1.7, { max: 16 });
    /* the sky: stars, Earth, a donut planet */
    var rnd = P.rnd;
    for (i = 0; i < 330; i++) {
      var az = rnd() * TAU, el = 0.06 + rnd() * rnd() * 1.3, D = 640, sz = 1.3 + rnd() * rnd() * 3.4;
      sky.push({ at: [cx + Math.sin(az) * Math.cos(el) * D, Math.sin(el) * D, cz + Math.cos(az) * Math.cos(el) * D], rot: [-el, az + PI, 0] });
      sky.disc({ r: sz, seg: 4, rot: [PI / 2, 0, 0], color: i % 5 === 0 ? [1, 0.85, 0.6] : i % 7 === 0 ? [0.7, 0.85, 1] : C.white, outline: false });
      sky.pop();
    }
    var eb = G.builder(); SR.models.get('earth').add(eb); var earth = eb.build({ name: 'earth' });
    eb = G.builder(); SR.models.get('donut').add(eb); var donut = eb.build({ name: 'donut' });
    /* cheese asteroids tumble overhead */
    var ab = G.builder(); SR.models.get('cheese-wedge').add(ab, { v: 0.6 }); var chunk = ab.build({ name: 'cheese-asteroid' }), chunks = [];
    for (i = 0; i < 7; i++) { var pc = tr.pointAt((i + 0.4) / 7 * tr.length, 0); chunks.push({ mesh: chunk, x: pc.x, z: pc.z, r: 24 + i * 3, y: 17 + (i % 3) * 7, w: (i % 2 ? -1 : 1) * 0.07, a0: i, s: 1.6 + (i % 3) }); }
    return {
      meshes: [b.build({ name: 'moon-props' }), { mesh: dec.build({ name: 'moon-decals', outline: false }), opts: { offset: 3 } },
        { mesh: sky.build({ name: 'stars', outline: false }), opts: { unlit: true, fog: 0, cull: false } }],
      props: P.props, own: [earth, donut, chunk],
      frame: function (G2, race, ctx) {
        var t = ctx.time;
        G2.draw(earth, G2.m4.fromTRS(MM, [cx + 150, 150, cz + 480], [0.3, t * 0.03, 0.3], 1.35), { fog: 0 });
        G2.draw(donut, G2.m4.fromTRS(MM, [cx - 330, 140, cz - 380], [1.0, t * 0.05, 0.35], 1.15), { fog: 0 });
        for (var q = 0; q < chunks.length; q++) {
          var m = chunks[q], a = m.a0 + t * m.w;
          G2.draw(m.mesh, G2.m4.fromTRS(MM, [m.x + Math.sin(a) * m.r, m.y + Math.sin(t * 0.5 + q) * 2, m.z + Math.cos(a) * m.r], [t * 0.3 + q, t * 0.2, q], m.s), { fog: 0.5 });
        }
        var u = (t / 5) % 1, sh = Math.floor(t / 5);        /* a shooting star every 5 s */
        if (u < 0.2) { var sa = hash(sh, 2, 4) * TAU, sp = u / 0.2;
          for (var j = 0; j < 7; j++) G2.sprite({ x: cx + Math.sin(sa + (sp - j * 0.03) * 0.5) * 520, y: 260 - (sp - j * 0.03) * 90, z: cz + Math.cos(sa + (sp - j * 0.03) * 0.5) * 520, size: 9 - j, tex: 'dot', color: [1, 1, 0.85], alpha: (1 - j / 7) * Math.sin(sp * PI), blend: 'add' }); }
        motes(R, t, { n: 26, w: 46, h: 9, vy: 0.15 }, function (i2, x, y, z, a2) {
          G2.sprite({ x: x, y: y, z: z, size: 0.16 + a2 * 0.2, tex: 'spark', color: [1, 0.95, 0.7], alpha: 0.3 + 0.5 * Math.max(0, Math.sin(t * 2 + i2 * 2.1)), blend: 'add' });
        });
      }
    };
  };

  /* any other track (tests, prototypes): a few trees and the start area */
  builders.generic = function (tr, G, R) {
    var P = new Placer(tr, R, 7 + Math.floor(tr.length)), b = G.builder();
    startArea(P, b);
    P.scatter(b, 'orange-tree', 80, 4, 30, 2.3, { tall: true });
    return { meshes: [b.build({ name: 'scenery' })], props: P.props };
  };

  S.builders = builders;
  S.build = function (track, G, R) {
    var key = (track.def && track.def.scenery) || track.id;
    var fn = builders[key] || builders.generic;
    return fn(track, G, R);
  };

  /* ================================================================ looks + reactions */
  if (SR.render && SR.render.zoneStyles) {
    SR.render.zoneStyles.sand = { tex: null, color: C.sand };
  }
  var WORDS = { geyser: ['Wheee!', 'Whoosh!', 'Steamy!', 'Wheee!'], bubbles: ['Bloop!', 'Blub blub!', 'Wheee!'],
    boing: ['Boing!', 'Boing!', 'Wheee!'], ufo: ['Whoa!', 'Beam me up!', 'Wheee!'] };
  var POPS = { geyser: 'splash', bubbles: 'bubbles', boing: 'dust', ufo: 'stars' };      /* particle burst per pop */
  if (SR.events && SR.events.on) {
    SR.events.on('hazard', function (ev) {
      if (!ev || !WORDS[ev.kind]) return;
      var g = SR.game, R = SR.render;
      if (!g || g.warping || !R || !R.race || ev.race !== R.race || typeof R.say !== 'function') return;
      var k = ev.kart, e = ev.entity;
      try {
        var w = WORDS[ev.kind];
        R.say(k, w[(k.idx + Math.floor(ev.t || 0)) % w.length]);
        if (R.burst && e) R.burst(POPS[ev.kind], e.x, 0.5, e.z, { count: 0.8 });
      } catch (er) { /* presentation only */ }
    });
  }
})();
