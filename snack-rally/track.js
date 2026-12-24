/* =====================================================================
 * SNACK RALLY - track.js : build a track from a definition + queries.
 * =====================================================================
 * TRACK DEFINITION (register with SR.tracks.register(id, def)):
 * {
 *   name: 'Orange Grove Loop', difficulty: 1..3,
 *   points: [[x, z, halfWidth?, shoulder?], ...]  closed loop, driving order.
 *        THE FIRST POINT IS THE START/FINISH LINE. Lap distance d = 0 there
 *        and grows in driving direction. Must not cross itself.
 *   width: 8        default road half-width (m) for points without one
 *   shoulder: 8     default grass shoulder width beyond the road edge
 *   spacing: 2      sample spacing (m)
 *   laps: 3         optional default lap count
 *   gravity: 1      optional; < 1 makes ramp jumps and gag pops floaty
 *   features: [ ...see below... ]   all placed by d (metres from the
 *        start line along the lap) and lat (metres right of centre).
 *   map: {top, bottom, road}   optional menu map colours (else the palette's)
 *   palette, sky, fog, music, ...    free-form, read by renderer/audio
 *   init(race), update(race, dt)     optional track scripts, run by sim
 * }
 * FEATURES (each is a plain object with `type`):
 *   {type:'lunchboxes', d, lats:[-4,0,4]}     or  {type:'lunchboxes', d, count:4}
 *        a row of gadget boxes (count spreads them across 70% of the road)
 *   {type:'boost', d, len:10, lat:0, width:4, boost?, boostPower?}  boost strip
 *        (boost = seconds of boost while touching, default 1; boostPower 1.3)
 *   {type:'ramp',  d, len:6,  lat:0, width:8, launch?}           jump ramp
 *   {type:'zone', kind:'mud'|'water'|'shallow'|'slick'|'deep'|'pave'|'grass'|<any
 *        SR.zones id>, d, len, lat, width, ...per-zone overrides}
 *   {type:'hazard', entity:'<SR.entities type>', d, lat, ...params}
 *        spawned as an entity (owner -1, hazard:true, ttl Infinity) at race
 *        start; params are available to the behaviour as e.feature / opts.
 *   {type:'scenery', model:'<SR.models id>', d, lat, scale, rot, ...}
 *        render-only; lat may be outside the walls.
 *   any other type is kept untouched in track.features for render/scenery.
 *   After build every feature also has x, z, heading (world placement of
 *   its d/lat; heading = driving direction there; zones span len along d).
 *
 * ZONE KINDS live in SR.zones; a zone def is a set of properties merged
 * under the feature's own overrides:
 *   speedMul   multiplies top speed while inside (mud 0.6)
 *   gripMul    multiplies grip (slick 0.25)
 *   steerMul   multiplies steering
 *   road       true = counts as road even past the road edge (no grass slow)
 *   boost      seconds of boost given while touching (boost strip)
 *   boostPower boost strength (top speed multiplier, default 1.3)
 *   launch     vertical launch speed m/s for ramps
 *   rescue     true = touching it triggers the soap-bubble rescue
 *   ignoreWhenBoosting  true = no effect while the kart is boosting
 *   effect     free tag for render/audio ('splash', 'dust', ...)
 *
 * BUILT TRACK OBJECT (SR.track.build(def) or SR.track.get(id), cached):
 *   id, def, name, length L, n (samples), spacing, shoulder,
 *   samples[i] = {i, x, z, tx, tz (unit tangent), nx, nz (unit normal,
 *                 driver's right), hw, sh, d, curv (signed, + = bends
 *                 right), heading, zones (array|null)}
 *   gates G, gateLen  (lap gates: gate k at d = k*gateLen)
 *   features (resolved), zones [{kind, d0, len, latMin, latMax, ...props}],
 *   boxRows [{d, lats}], hazards [feature], scenery [feature],
 *   start {x, z, heading}, bounds {minX, maxX, minZ, maxZ}
 * METHODS
 *   wrap(d) -> d in [0,L)
 *   project(x, z, hint, out?) -> out {i, t, d, lat, hw, sh, wall, cx, cz,
 *        tx, tz, nx, nz}. hint = last sample index (-1 = global search).
 *        Windowed search around the hint keeps lookups fast and stable.
 *   nearest(x, z, hint) -> sample index
 *   pointAt(d, lat, out?) -> {x, z, heading, hw, sh, i}
 *   sampleAt(d) -> sample      headingAt(d) -> heading
 *   gateOf(d) -> gate index    progress(d) -> 0..1
 *   surface(proj, out?) -> {kind:'road'|'shoulder'|'wall', zone|null}
 *   curvAhead(d, dist) -> max |curv| over [d, d+dist]
 *   clampToWalls(x, z, proj, radius) -> {x, z, hit, nx, nz} (pushes inside)
 *   SR.track.validate(track) -> {ok, errors[], warnings[], minRadius}
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};

  /* ---- zone kinds (Tracks lane may register more or override) ---- */
  SR.zones.register('mud', { speedMul: 0.6, gripMul: 0.85, effect: 'mud' });
  SR.zones.register('water', { speedMul: 0.55, ignoreWhenBoosting: true, road: true, effect: 'splash' });
  SR.zones.register('shallow', { speedMul: 0.6, ignoreWhenBoosting: true, road: true, effect: 'splash' });
  SR.zones.register('slick', { gripMul: 0.25, steerMul: 0.8, effect: 'slick' });
  SR.zones.register('deep', { rescue: true, effect: 'splash' });
  SR.zones.register('pave', { road: true });
  SR.zones.register('grass', { speedMul: 0.55, gripMul: 0.8, effect: 'grass' });   /* grass patch inside a wide road */
  SR.zones.register('boost', { boost: 1.0, boostPower: 1.3, road: true, effect: 'boost' });
  SR.zones.register('ramp', { launch: 9, road: true, effect: 'ramp' });

  /* ---- centripetal Catmull-Rom ---- */
  function knot(t, a, b) {
    var dx = b[0] - a[0], dz = b[1] - a[1];
    return t + Math.max(1e-4, Math.pow(dx * dx + dz * dz, 0.25));
  }
  function crPoint(p0, p1, p2, p3, u, out) {
    var t0 = 0, t1 = knot(t0, p0, p1), t2 = knot(t1, p1, p2), t3 = knot(t2, p2, p3);
    var t = t1 + (t2 - t1) * u;
    for (var c = 0; c < 2; c++) {
      var A1 = (t1 - t) / (t1 - t0) * p0[c] + (t - t0) / (t1 - t0) * p1[c];
      var A2 = (t2 - t) / (t2 - t1) * p1[c] + (t - t1) / (t2 - t1) * p2[c];
      var A3 = (t3 - t) / (t3 - t2) * p2[c] + (t - t2) / (t3 - t2) * p3[c];
      var B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2;
      var B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
      out[c] = (t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2;
    }
    return out;
  }

  function normPoints(def) {
    var hw = def.width || 8, sh = def.shoulder != null ? def.shoulder : 8;
    return def.points.map(function (p) {
      if (Array.isArray(p)) return [p[0], p[1], p[2] != null ? p[2] : hw, p[3] != null ? p[3] : sh];
      return [p.x, p.z, p.w != null ? p.w : (p.hw != null ? p.hw : hw), p.sh != null ? p.sh : sh];
    });
  }

  function build(def) {
    if (!def || !def.points || def.points.length < 4) throw new Error('track needs >= 4 points');
    var P = normPoints(def), m = P.length;
    var spacing = def.spacing || 2;
    /* dense polyline */
    var dense = [], tmp = [0, 0];
    for (var k = 0; k < m; k++) {
      var p0 = P[(k - 1 + m) % m], p1 = P[k], p2 = P[(k + 1) % m], p3 = P[(k + 2) % m];
      var chord = Math.sqrt(SR.dist2(p1[0], p1[1], p2[0], p2[1]));
      var steps = Math.max(8, Math.ceil(chord / 0.4));
      for (var s = 0; s < steps; s++) {
        var u = s / steps;
        crPoint(p0, p1, p2, p3, u, tmp);
        var w = SR.smoothstep(0, 1, u);
        dense.push([tmp[0], tmp[1], SR.lerp(p1[2], p2[2], w), SR.lerp(p1[3], p2[3], w)]);
      }
    }
    /* cumulative length */
    var nd = dense.length, cum = new Float64Array(nd + 1);
    for (var i = 0; i < nd; i++) {
      var a = dense[i], b = dense[(i + 1) % nd];
      cum[i + 1] = cum[i] + Math.sqrt(SR.dist2(a[0], a[1], b[0], b[1]));
    }
    var L = cum[nd];
    var n = Math.max(16, Math.round(L / spacing));
    spacing = L / n;
    var samples = new Array(n), j = 0;
    for (i = 0; i < n; i++) {
      var target = i * spacing;
      while (j < nd - 1 && cum[j + 1] < target) j++;
      var segLen = cum[j + 1] - cum[j];
      var f = segLen > 0 ? (target - cum[j]) / segLen : 0;
      var A = dense[j], B = dense[(j + 1) % nd];
      samples[i] = {
        i: i, x: SR.lerp(A[0], B[0], f), z: SR.lerp(A[1], B[1], f),
        hw: SR.lerp(A[2], B[2], f), sh: SR.lerp(A[3], B[3], f),
        d: target, tx: 0, tz: 1, nx: -1, nz: 0, curv: 0, heading: 0, zones: null
      };
    }
    for (i = 0; i < n; i++) {
      var pv = samples[(i - 1 + n) % n], nx = samples[(i + 1) % n], sm = samples[i];
      var dx = nx.x - pv.x, dz = nx.z - pv.z, l = Math.sqrt(dx * dx + dz * dz) || 1;
      sm.tx = dx / l; sm.tz = dz / l;
      sm.nx = -sm.tz; sm.nz = sm.tx;              /* right of driving dir */
      sm.heading = Math.atan2(sm.tx, sm.tz);
    }
    var rawC = new Float64Array(n);
    for (i = 0; i < n; i++) {
      var hA = samples[(i - 1 + n) % n].heading, hB = samples[(i + 1) % n].heading;
      rawC[i] = -SR.wrapAngle(hB - hA) / (2 * spacing);   /* + = bends right */
    }
    for (i = 0; i < n; i++) {
      var acc = 0;
      for (var q = -2; q <= 2; q++) acc += rawC[(i + q + n) % n];
      samples[i].curv = acc / 5;
    }

    var tr = Object.create(TrackProto);
    tr.def = def; tr.id = def.id; tr.name = def.name || def.id;
    tr.length = L; tr.n = n; tr.spacing = spacing; tr.samples = samples;
    tr.shoulder = def.shoulder != null ? def.shoulder : 8;
    tr.G = SR.clamp(Math.floor(L / 50), 6, 48); tr.gateLen = L / tr.G;
    var bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    samples.forEach(function (sp) {
      var r = sp.hw + sp.sh;
      bx0 = Math.min(bx0, sp.x - r); bx1 = Math.max(bx1, sp.x + r);
      bz0 = Math.min(bz0, sp.z - r); bz1 = Math.max(bz1, sp.z + r);
    });
    tr.bounds = { minX: bx0, maxX: bx1, minZ: bz0, maxZ: bz1 };
    tr.start = tr.pointAt(0, 0);
    resolveFeatures(tr, def.features || []);
    return tr;
  }

  function resolveFeatures(tr, feats) {
    tr.features = []; tr.zones = []; tr.boxRows = []; tr.hazards = []; tr.scenery = [];
    var L = tr.length;
    feats.forEach(function (src) {
      var f = {}; for (var k in src) f[k] = src[k];
      f.d = SR.mod(f.d || 0, L);
      f.lat = f.lat || 0;
      var pt = tr.pointAt(f.d, f.lat);
      f.x = pt.x; f.z = pt.z; f.heading = pt.heading;
      tr.features.push(f);
      var kind = null;
      if (f.type === 'boost') kind = 'boost';
      else if (f.type === 'ramp') kind = 'ramp';
      else if (f.type === 'zone') kind = f.kind;
      if (kind) {
        var base = SR.zones.get(kind) || {};
        var z = { kind: kind, feature: f };
        for (k in base) if (k !== 'id') z[k] = base[k];
        for (k in f) if (['type', 'kind', 'd', 'len', 'lat', 'width', 'x', 'z', 'heading'].indexOf(k) < 0) z[k] = f[k];
        var len = f.len != null ? f.len : (kind === 'boost' ? 10 : kind === 'ramp' ? 6 : 20);
        var width = f.width != null ? f.width : (kind === 'boost' ? 4 : kind === 'ramp' ? 8 : 2 * pt.hw);
        z.d0 = f.d; z.len = len; z.latMin = f.lat - width / 2; z.latMax = f.lat + width / 2;
        f.len = len; f.width = width;
        tr.zones.push(z);
      } else if (f.type === 'lunchboxes') {
        var lats = f.lats;
        if (!lats) {
          var c = f.count || 4; lats = [];
          for (var q = 0; q < c; q++) lats.push(c === 1 ? 0 : SR.lerp(-0.7, 0.7, q / (c - 1)) * pt.hw);
          f.lats = lats;
        }
        tr.boxRows.push({ d: f.d, lats: lats.slice(), feature: f });
      } else if (f.type === 'hazard') tr.hazards.push(f);
      else if (f.type === 'scenery') tr.scenery.push(f);
    });
    /* per-sample zone lists */
    var n = tr.n, sp = tr.spacing;
    tr.zones.forEach(function (z) {
      var i0 = Math.floor((z.d0 - sp) / sp), i1 = Math.ceil((z.d0 + z.len + sp) / sp);
      for (var i = i0; i <= i1; i++) {
        var s = tr.samples[SR.mod(i, n)];
        if (!s.zones) s.zones = [];
        if (s.zones.indexOf(z) < 0) s.zones.push(z);
      }
    });
  }

  var TrackProto = {
    wrap: function (d) { return SR.mod(d, this.length); },
    progress: function (d) { return SR.mod(d, this.length) / this.length; },
    gateOf: function (d) { return Math.floor(SR.mod(d, this.length) / this.gateLen) % this.G; },
    sampleAt: function (d) { return this.samples[Math.floor(SR.mod(d, this.length) / this.spacing) % this.n]; },
    headingAt: function (d) { return this.pointAt(d, 0).heading; },

    nearest: function (x, z, hint) {
      var S = this.samples, n = this.n, best = -1, bd = Infinity, i, k, s, d2;
      if (hint != null && hint >= 0) {
        for (k = -9; k <= 9; k++) {
          s = S[(hint + k + n) % n];
          d2 = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
          if (d2 < bd) { bd = d2; best = s.i; }
        }
        s = S[best];
        var lim = s.hw + s.sh + 14;
        if (bd <= lim * lim) return best;
      }
      best = -1; bd = Infinity;
      for (i = 0; i < n; i++) {
        s = S[i];
        d2 = (s.x - x) * (s.x - x) + (s.z - z) * (s.z - z);
        if (d2 < bd) { bd = d2; best = i; }
      }
      return best;
    },

    project: function (x, z, hint, out) {
      out = out || {};
      var S = this.samples, n = this.n;
      var b = this.nearest(x, z, hint);
      var s0 = S[b], s1 = S[(b + 1) % n], sp = S[(b - 1 + n) % n];
      var ex = s1.x - s0.x, ez = s1.z - s0.z, el2 = ex * ex + ez * ez || 1;
      var t = ((x - s0.x) * ex + (z - s0.z) * ez) / el2;
      if (t < 0) {
        s1 = s0; s0 = sp; ex = s1.x - s0.x; ez = s1.z - s0.z; el2 = ex * ex + ez * ez || 1;
        t = ((x - s0.x) * ex + (z - s0.z) * ez) / el2;
      }
      t = SR.clamp(t, 0, 1);
      var el = Math.sqrt(el2);
      var cx = s0.x + ex * t, cz = s0.z + ez * t;
      var tx = ex / el, tz = ez / el;
      out.i = s0.i; out.t = t;
      out.d = SR.mod(s0.d + t * this.spacing, this.length);
      out.cx = cx; out.cz = cz; out.tx = tx; out.tz = tz; out.nx = -tz; out.nz = tx;
      out.lat = (x - cx) * out.nx + (z - cz) * out.nz;
      out.hw = SR.lerp(s0.hw, s1.hw, t); out.sh = SR.lerp(s0.sh, s1.sh, t);
      out.wall = out.hw + out.sh;
      return out;
    },

    pointAt: function (d, lat, out) {
      out = out || {};
      var n = this.n, S = this.samples;
      d = SR.mod(d, this.length);
      var f = d / this.spacing, i = Math.floor(f) % n, t = f - Math.floor(f);
      var a = S[i], b = S[(i + 1) % n];
      var tx = SR.lerp(a.tx, b.tx, t), tz = SR.lerp(a.tz, b.tz, t), l = Math.sqrt(tx * tx + tz * tz) || 1;
      tx /= l; tz /= l;
      lat = lat || 0;
      out.x = SR.lerp(a.x, b.x, t) - tz * lat;
      out.z = SR.lerp(a.z, b.z, t) + tx * lat;
      out.heading = Math.atan2(tx, tz);
      out.hw = SR.lerp(a.hw, b.hw, t); out.sh = SR.lerp(a.sh, b.sh, t);
      out.i = i; out.d = d;
      return out;
    },

    surface: function (proj, out) {
      out = out || {};
      var al = Math.abs(proj.lat);
      out.kind = al <= proj.hw ? 'road' : al <= proj.wall ? 'shoulder' : 'wall';
      out.zone = null;
      var zs = this.samples[proj.i].zones;
      if (zs) {
        for (var k = 0; k < zs.length; k++) {
          var zn = zs[k];
          if (SR.mod(proj.d - zn.d0, this.length) <= zn.len && proj.lat >= zn.latMin && proj.lat <= zn.latMax) {
            out.zone = zn; break;
          }
        }
      }
      return out;
    },

    curvAhead: function (d, dist) {
      var S = this.samples, n = this.n, i0 = Math.floor(SR.mod(d, this.length) / this.spacing);
      var cnt = Math.max(1, Math.ceil(dist / this.spacing)), mx = 0;
      for (var k = 0; k <= cnt; k++) { var c = Math.abs(S[(i0 + k) % n].curv); if (c > mx) mx = c; }
      return mx;
    },

    clampToWalls: function (x, z, proj, radius, out) {
      out = out || {};
      var lim = proj.wall - (radius || 0);
      out.x = x; out.z = z; out.hit = 0; out.nx = 0; out.nz = 0;
      if (proj.lat > lim) {
        var pen = proj.lat - lim;
        out.x = x - proj.nx * pen; out.z = z - proj.nz * pen; out.hit = pen;
        out.nx = -proj.nx; out.nz = -proj.nz;       /* inward normal */
      } else if (proj.lat < -lim) {
        pen = -lim - proj.lat;
        out.x = x + proj.nx * pen; out.z = z + proj.nz * pen; out.hit = pen;
        out.nx = proj.nx; out.nz = proj.nz;
      }
      return out;
    }
  };

  function segInter(ax, az, bx, bz, cx, cz, dx, dz) {
    var d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    var d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
    var d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx);
    var d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
    return (d1 * d2 < 0) && (d3 * d4 < 0);
  }

  function validate(tr) {
    var S = tr.samples, n = tr.n, errors = [], warnings = [], i, j;
    for (i = 0; i < n; i++) {
      var a = S[i], b = S[(i + 1) % n];
      for (j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        var c = S[j], d = S[(j + 1) % n];
        if (segInter(a.x, a.z, b.x, b.z, c.x, c.z, d.x, d.z)) {
          errors.push('centre line crosses itself near d=' + a.d.toFixed(0) + ' and d=' + c.d.toFixed(0));
          if (errors.length > 5) break;
        }
      }
      if (errors.length > 5) break;
    }
    var overlap = 0;
    for (i = 0; i < n; i += 2) {
      for (j = i + 2; j < n; j += 2) {
        var along = Math.min(j - i, n - (j - i)) * tr.spacing;
        var ri = S[i].hw + S[i].sh, rj = S[j].hw + S[j].sh;
        if (along < (ri + rj) * 2) continue;
        if (SR.dist2(S[i].x, S[i].z, S[j].x, S[j].z) < (ri + rj) * (ri + rj)) {
          if (overlap++ < 3) warnings.push('corridors overlap near d=' + S[i].d.toFixed(0) + ' and d=' + S[j].d.toFixed(0));
        }
      }
    }
    var minR = Infinity, foldAt = -1;
    for (i = 0; i < n; i++) {
      var r = 1 / Math.max(1e-6, Math.abs(S[i].curv));
      if (r < minR) { minR = r; foldAt = i; }
    }
    var fs = S[foldAt];
    if (minR < fs.hw + fs.sh) warnings.push('corner radius ' + minR.toFixed(1) + ' m at d=' + fs.d.toFixed(0) + ' is tighter than road+shoulder (' + (fs.hw + fs.sh).toFixed(1) + ' m): inner shoulder folds');
    return { ok: errors.length === 0, errors: errors, warnings: warnings, minRadius: minR, length: tr.length };
  }

  var cache = Object.create(null);
  SR.track = {
    build: build,
    validate: validate,
    /* build (and cache) a registered track by id */
    get: function (id) {
      var def = SR.tracks.get(id);
      if (!def) throw new Error('unknown track ' + id);
      if (!cache[id] || cache[id].def !== def) cache[id] = build(def);
      return cache[id];
    },
    clearCache: function () { cache = Object.create(null); },
    Proto: TrackProto
  };
})();
