/* ORANGE SQUAD — maps.js (Missions lane). DOM-free.
   The seven mission maps. Each is painted at load time with a tiny deterministic tile painter (Grid below), so the
   layouts read as designs (a river, a road, a ring of pines) instead of 3,000 hand-typed characters. The result is a
   plain map def in the format at the top of map.js: {name, theme, night, rows:[...], objects:[...]}.

   Painter (SQ.mapPaint, also used by the missions tests):
     var g = SQ.mapPaint.grid(w, h, '.');
     g.rect(i0,j0,i1,j1,ch,only)  g.disc(cx,cy,r,ch,only)  g.ell(cx,cy,rx,ry,ch,only,wobble,seed)
     g.ring(cx,cy,r0,r1,ch,only)  g.line([[x,y],...], width, ch, only)  g.dots(i0,j0,i1,j1,ch,density,seed,only)
     g.put(i,j,ch,only)  g.stamp(i,j,['ab','cd'])  g.rows()
     `only` is a string of the characters that may be overwritten (null = anything). Coordinates are world tiles:
     a tile (i,j) is painted when its centre (i+0.5, j+0.5) is inside the shape.
   Map objects used here: palace, portal {id, hp}, heroStart, pad {tower, cost?}, hideout, cage {friend}, tent,
   cannon, fence {hp:0, tag:'gate'} (an unbreakable gate a mission opens), spawn, zone, secret, pickup, prop.
   Ids picnic, grove, bridges, canyon, moonlight, king, endless are fixed by the design bible.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};

  // ---------------------------------------------------------------- the painter
  function hash(i, j, k) {
    var h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul((k | 0) + 7, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function Grid(w, h, fill) {
    this.w = w; this.h = h; this.c = [];
    for (var j = 0; j < h; j++) { var r = []; for (var i = 0; i < w; i++) r.push(fill || '.'); this.c.push(r); }
  }
  Grid.prototype.ok = function (i, j) { return i >= 0 && j >= 0 && i < this.w && j < this.h; };
  Grid.prototype.get = function (i, j) { return this.ok(i, j) ? this.c[j][i] : ' '; };
  Grid.prototype.put = function (i, j, ch, only) {
    if (!this.ok(i, j)) return;
    if (only && only.indexOf(this.c[j][i]) < 0) return;
    this.c[j][i] = ch;
  };
  Grid.prototype.each = function (i0, j0, i1, j1, fn) {
    for (var j = Math.max(0, Math.floor(j0)); j <= Math.min(this.h - 1, Math.ceil(j1)); j++)
      for (var i = Math.max(0, Math.floor(i0)); i <= Math.min(this.w - 1, Math.ceil(i1)); i++) fn(i, j, i + 0.5, j + 0.5);
  };
  Grid.prototype.rect = function (i0, j0, i1, j1, ch, only) {
    var g = this; this.each(i0, j0, i1, j1, function (i, j) { g.put(i, j, ch, only); }); return this;
  };
  Grid.prototype.disc = function (cx, cy, r, ch, only) { return this.ell(cx, cy, r, r, ch, only, 0, 0); };
  Grid.prototype.ell = function (cx, cy, rx, ry, ch, only, wob, seed) {
    var g = this;
    this.each(cx - rx - 2, cy - ry - 2, cx + rx + 2, cy + ry + 2, function (i, j, x, y) {
      var d = ((x - cx) / rx) * ((x - cx) / rx) + ((y - cy) / ry) * ((y - cy) / ry);
      if (d <= 1 + (wob ? (hash(i, j, seed) - 0.5) * wob : 0)) g.put(i, j, ch, only);
    });
    return this;
  };
  Grid.prototype.ring = function (cx, cy, r0, r1, ch, only) {
    var g = this;
    this.each(cx - r1 - 1, cy - r1 - 1, cx + r1 + 1, cy + r1 + 1, function (i, j, x, y) {
      var d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      if (d >= r0 && d <= r1) g.put(i, j, ch, only);
    });
    return this;
  };
  function segDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    var qx = ax + dx * t - px, qy = ay + dy * t - py;
    return Math.sqrt(qx * qx + qy * qy);
  }
  Grid.prototype.line = function (pts, width, ch, only) {
    var g = this, hw = width / 2;
    for (var k = 0; k + 1 < pts.length; k++) {
      var a = pts[k], b = pts[k + 1];
      this.each(Math.min(a[0], b[0]) - hw - 1, Math.min(a[1], b[1]) - hw - 1, Math.max(a[0], b[0]) + hw + 1, Math.max(a[1], b[1]) + hw + 1,
        function (i, j, x, y) { if (segDist(x, y, a[0], a[1], b[0], b[1]) <= hw) g.put(i, j, ch, only); });
    }
    return this;
  };
  Grid.prototype.dots = function (i0, j0, i1, j1, ch, density, seed, only) {
    var g = this; this.each(i0, j0, i1, j1, function (i, j) { if (hash(i, j, seed) < density) g.put(i, j, ch, only); }); return this;
  };
  // a row of things every `step` tiles along a polyline (trees along a road, posts along a fence)
  Grid.prototype.along = function (pts, step, ch, only, offset) {
    var acc = offset || 0;
    for (var k = 0; k + 1 < pts.length; k++) {
      var a = pts[k], b = pts[k + 1], l = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
      for (; acc <= l; acc += step) this.put(Math.floor(a[0] + (b[0] - a[0]) * acc / l), Math.floor(a[1] + (b[1] - a[1]) * acc / l), ch, only);
      acc -= l;
    }
    return this;
  };
  Grid.prototype.stamp = function (i0, j0, lines) {
    for (var j = 0; j < lines.length; j++) for (var i = 0; i < lines[j].length; i++) { var ch = lines[j][i]; if (ch !== ' ') this.put(i0 + i, j0 + j, ch); }
    return this;
  };
  Grid.prototype.rows = function () { return this.c.map(function (r) { return r.join(''); }); };

  var GROUND = '.,Pbo', PROPS = 'TPobyLkncfhC';
  // keep every structure object's footprint free of props (trees, pines, rocks drawn by the painter)
  function clearUnder(g, objects) {
    var R = { palace: 2.3, portal: 1.8, pad: 1.4, hideout: 1.6, cage: 1.3, tent: 1.7, cannon: 1.2, heroStart: 1.2, pickup: 0.7, fence: 0.4 };
    objects.forEach(function (o) {
      var r = R[o.type]; if (!r) return;
      g.each(o.x - r, o.y - r, o.x + r, o.y + r, function (i, j, x, y) {
        if ((x - o.x) * (x - o.x) + (y - o.y) * (y - o.y) <= r * r) g.put(i, j, '.', r >= 1.2 ? PROPS + '#' : PROPS);
      });
    });
  }
  // a road: clear the tall props beside it, then lay it (over grass, flowers and scattered props)
  function road(g, pts, width, ch) {
    g.line(pts, width + 2.6, '.', 'Pbo');
    g.line(pts, width, ch || '=', GROUND);
  }
  function ringPickups(item, cx, cy, rx, ry, n, a0) {
    var out = [];
    for (var k = 0; k < n; k++) { var a = (a0 || 0) + k / n * Math.PI * 2; out.push({ type: 'pickup', item: item, x: +(cx + Math.cos(a) * rx).toFixed(2), y: +(cy + Math.sin(a) * ry).toFixed(2) }); }
    return out;
  }
  function trail(item, pts) { return pts.map(function (p) { return { type: 'pickup', item: item, x: p[0], y: p[1] }; }); }
  // a pine ring around a hidden clearing with one gap toward (gx, gy)
  function hiddenGrove(g, cx, cy, r, gx, gy) {
    g.disc(cx, cy, r + 1.3, '.', GROUND);
    g.ring(cx, cy, r, r + 1.15, 'P', GROUND);
    var dx = gx - cx, dy = gy - cy, l = Math.sqrt(dx * dx + dy * dy);
    g.line([[cx + dx / l * (r - 0.6), cy + dy / l * (r - 0.6)], [cx + dx / l * (r + 2.2), cy + dy / l * (r + 2.2)]], 1.7, '.', 'Pbo');
  }
  // a rock pocket with crates on one side (the shortcut) and a gap on the other (the long way round)
  function crateNook(g, i0, j0, i1, j1, crates, door) {
    g.rect(i0, j0, i1, j1, '.', null);
    g.rect(i0, j0, i1, j0, '#').rect(i0, j1, i1, j1, '#').rect(i0, j0, i0, j1, '#').rect(i1, j0, i1, j1, '#');
    crates.forEach(function (c) { g.put(c[0], c[1], 'c'); });
    door.forEach(function (c) { g.put(c[0], c[1], '.'); });
  }
  // fill walkable tiles nobody can walk to (a gap between a boulder and a cliff, say) with the wall beside them,
  // so an invader shoved or leaping in there can never be stuck. Crates and fences count as open (they break).
  var WALL = '#^w PoyLT';
  function sealPockets(g, objects) {
    var st = objects.filter(function (o) { return o.type === 'heroStart'; })[0];
    if (!st) return;
    var seen = {}, q = [[Math.floor(st.x), Math.floor(st.y)]], n = 0;
    function open(i, j) { return g.ok(i, j) && WALL.indexOf(g.get(i, j)) < 0; }
    seen[q[0][1] * g.w + q[0][0]] = 1;
    while (q.length) {
      var p = q.pop(), i = p[0], j = p[1];
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        var ni = i + di, nj = j + dj, k = nj * g.w + ni;
        if ((!di && !dj) || seen[k] || !open(ni, nj)) continue;
        if (di && dj && (!open(i + di, j) || !open(i, j + dj))) continue;
        seen[k] = 1; q.push([ni, nj]);
      }
    }
    for (var j = 0; j < g.h; j++) for (var i = 0; i < g.w; i++) {
      if (seen[j * g.w + i] || !open(i, j)) continue;
      var wall = '#';
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) { var c = g.get(i + d[0], j + d[1]); if (c === '^') wall = '^'; });
      g.put(i, j, wall); n++;
    }
    return n;
  }
  function finish(id, def, g, objects) {
    clearUnder(g, objects);
    sealPockets(g, objects);
    def.rows = g.rows();
    def.objects = objects;
    SQ.maps.register(id, def);
    return def;
  }
  SQ.mapPaint = { grid: function (w, h, fill) { return new Grid(w, h, fill); }, hash: hash, ring: ringPickups, trail: trail, Grid: Grid };

  // =====================================================================================================
  // PICNIC — Picnic Panic (36x34). One portal at the top of the screen, the Snack Palace in the middle on
  // picnic blankets, one road between them. Side trips: a pond ringed with oranges (right), a hidden orange
  // grove inside a ring of pines (left), a rocky nook behind crates (bottom).
  // =====================================================================================================
  (function () {
    var g = new Grid(36, 34, '.');
    g.dots(1, 1, 34, 32, 'P', 0.02, 11, '.'); g.dots(0, 0, 35, 33, 'b', 0.025, 12, '.'); g.dots(1, 1, 34, 32, 'o', 0.01, 13, '.');
    g.ell(9, 19, 4.5, 3, ',', '.', 0.7, 1).ell(27, 25, 3.5, 2.5, ',', '.', 0.7, 2).ell(16, 6, 3.5, 2, ',', '.', 0.6, 3).ell(31, 17, 2.5, 3, ',', '.', 0.6, 4);
    g.disc(19.5, 19.5, 4.5, ',', GROUND);
    road(g, [[7.5, 8.5], [9, 11.5], [12.5, 12.8], [15, 15], [17.5, 18]], 2.1);
    road(g, [[21.5, 18], [24, 15.5], [25.5, 12.5]], 1.2);                    // to the pond
    road(g, [[17.5, 21.5], [14.5, 24.5], [11.5, 26.5], [10.2, 27.5]], 1.2);  // to the hidden grove
    road(g, [[21.5, 21.5], [24.5, 25.5], [26.5, 27.5]], 1.2);                // to the rocky nook
    g.ell(29.5, 8.5, 3.7, 3.1, '~', null, 0.35, 5).ell(29.5, 8.5, 2.3, 1.8, 'w', null, 0.25, 6);
    hiddenGrove(g, 6.5, 27.5, 3.1, 11, 27.5);
    g.stamp(5, 26, ['T.T', '...', 'T.T']);
    crateNook(g, 28, 27, 33, 31, [[28, 28], [28, 29], [28, 30]], [[33, 29]]);
    g.stamp(13, 22, ['T..T']); g.stamp(24, 15, ['T']); g.stamp(25, 20, ['T']); g.stamp(11, 14, ['T.T']); g.stamp(20, 6, ['T..T..T']);
    g.stamp(16, 22, ['k']); g.stamp(22, 16, ['k']);
    var objects = [
      { type: 'palace', x: 19.5, y: 19.5 },
      { type: 'portal', id: 'p1', x: 7.5, y: 7.5 },
      { type: 'heroStart', x: 22.5, y: 21.5 }, { type: 'heroStart', x: 21.5, y: 22.5 },
      { type: 'pad', x: 15.2, y: 18.4, tower: 'snacker', cost: 8 },
      { type: 'hideout', x: 24.5, y: 24.2 }, { type: 'hideout', x: 11.5, y: 20.8 }, { type: 'hideout', x: 24.8, y: 10.5 }, { type: 'hideout', x: 16.5, y: 29.5 },
      { type: 'spawn', name: 'n', x: 1.5, y: 1.5 }, { type: 'spawn', name: 'e', x: 34.5, y: 1.5 }, { type: 'spawn', name: 's', x: 34.5, y: 32.5 }, { type: 'spawn', name: 'w', x: 1.5, y: 32.5 },
      { type: 'secret', name: 'hidden grove', x: 6.5, y: 27.5, r: 2.2 },
      { type: 'secret', name: 'orange pond', x: 29.5, y: 8.5, r: 4.6 },
      { type: 'secret', name: 'rocky nook', x: 30.5, y: 29.5, r: 1.8 },
      { type: 'pickup', item: 'power', x: 6.5, y: 27.5 },
      { type: 'pickup', item: 'shield', x: 30.5, y: 29.5 }, { type: 'pickup', item: 'heart', x: 31.5, y: 28.5 },
      { type: 'pickup', item: 'magnet', x: 29.5, y: 4.2 }
    ].concat(ringPickups('orange', 29.5, 8.5, 4.6, 4.1, 10, 0.3))
      .concat(trail('orange', [[16, 23.2], [13.5, 25.2], [11.6, 26.4]]))
      .concat(trail('orange', [[22.6, 17.2], [23.9, 15.6]]));
    finish('picnic', { name: 'Sunny Meadow', theme: 'meadow' }, g, objects);
  })();

  // =====================================================================================================
  // GROVE — Grove Push (56x40). March from the left corner of the screen to the portal at the right corner
  // along an orchard road: camp 1, the stream and its bridge, camp 2, the portal clearing. Off the road:
  // Momo's cage in a flower dell (below), a hidden grove (top), an island in the stream, a rock den behind crates.
  // =====================================================================================================
  (function () {
    var g = new Grid(56, 40, '.');
    g.dots(1, 1, 54, 38, 'P', 0.022, 31, '.'); g.dots(0, 0, 55, 39, 'b', 0.03, 32, '.'); g.dots(1, 1, 54, 38, 'o', 0.01, 33, '.');
    g.ell(10, 13, 5, 3, ',', '.', 0.6, 1).ell(46, 22, 3, 3, ',', '.', 0.6, 3);
    function orchard(i0, j0, i1, j1, seed) { for (var j = j0; j <= j1; j += 2) for (var i = i0 + ((j / 2) & 1); i <= i1; i += 3) if (hash(i, j, seed) > 0.12) g.put(i, j, 'T', GROUND); }
    orchard(4, 18, 14, 25, 21); orchard(24, 5, 35, 13, 22); orchard(37, 22, 44, 30, 23); orchard(13, 31, 19, 37, 24);
    var stream = [[11, -1], [17.5, 7.5], [23, 15], [28.5, 21], [33, 26.5], [36.5, 30], [41, 35], [45, 41]];
    g.line(stream, 5, '.', 'PboT').line(stream, 4.2, '~', null).line(stream, 2.4, 'w', null);
    g.ell(36.5, 30, 4.6, 3.4, '~', null, 0.3, 4).ell(36.5, 30, 3.6, 2.6, 'w', null, 0.2, 5).ell(36.6, 30, 1.5, 1.2, ':', null);
    g.line([[33, 31.5], [35.6, 30.4]], 1.3, '~', 'w'); g.line([[37.6, 29.6], [40.2, 28.2]], 1.3, '~', 'w');  // the hidden ford to the island
    var main = [[2.5, 37.5], [7, 34], [12, 31], [16.5, 27.5], [21, 25], [26, 23], [31, 20.5], [35.5, 16.5], [39.5, 13], [44.5, 10], [48.5, 7.5], [51, 5.5]];
    g.line(main, 4.6, '.', 'PboT');
    road(g, main, 2.2);
    g.line([[26.5, 22.6], [31, 20.5]], 2.4, 'H', 'w~');
    hiddenGrove(g, 7, 8, 3.2, 10.5, 11.5);
    g.stamp(6, 7, ['T.T', '...', 'T.T']);
    road(g, [[10.2, 11.2], [13, 14], [15, 18], [16, 22]], 1.1);
    // camp 1 (left of the stream) and camp 2 (right): a fence around a tent, hay and a banner, a gate to the road
    g.disc(18.5, 21.5, 4.2, '.', 'PboT'); g.ring(18.5, 21.5, 3.3, 3.9, 'f', GROUND); g.line([[18.5, 21.5], [21.5, 25.5]], 2.2, '.', 'f');
    g.disc(41.5, 8.5, 4.2, '.', 'PboT'); g.ring(41.5, 8.5, 3.3, 3.9, 'f', GROUND); g.line([[41.5, 8.5], [43.5, 11.5]], 2.2, '.', 'f'); g.line([[41.5, 8.5], [38.2, 10.2]], 1.8, '.', 'f');
    g.stamp(16, 19, ['y']); g.stamp(20, 20, ['n']); g.stamp(43, 6, ['y']); g.stamp(39, 7, ['n']);
    g.ell(51, 5.5, 4.2, 3.4, ':', GROUND + 'T=', 0.4, 7);
    crateNook(g, 46, 29, 52, 34, [[46, 31], [46, 32]], [[52, 31], [52, 32]]);
    road(g, [[41.5, 32], [45.5, 32]], 1);
    g.ell(24.5, 33.5, 3, 2.4, ',', null, 0.3, 9);
    road(g, [[21.8, 26.5], [23.5, 31.5]], 1.2);
    var objects = [
      { type: 'heroStart', x: 4.5, y: 35.5 }, { type: 'heroStart', x: 5.8, y: 34.2 },
      { type: 'portal', id: 'p1', x: 51.5, y: 5.5, hp: 120, guards: 4, guardType: 'cub:3,sprinter:1' },
      { type: 'tent', tag: 'camp1', x: 18.5, y: 21.5, hp: 30, guards: 3, reserve: 3 }, { type: 'tent', tag: 'camp2', x: 41.5, y: 8.5, hp: 34, guards: 4, reserve: 3, guardType: 'cub:3,sprinter:1' },
      { type: 'cage', friend: 'momo', x: 24.5, y: 33.5 },
      { type: 'hideout', x: 8.5, y: 31.5 }, { type: 'hideout', x: 13.5, y: 23.5 }, { type: 'hideout', x: 31.5, y: 15.5 }, { type: 'hideout', x: 47.5, y: 12.5 }, { type: 'hideout', x: 28.5, y: 28.5 },
      { type: 'zone', name: 'camp1', x: 18.5, y: 21.5, r: 6 },
      { type: 'zone', name: 'bridge', x: 29, y: 21.5, r: 3.5 },
      { type: 'zone', name: 'camp2', x: 41.5, y: 8.5, r: 6.5 },
      { type: 'zone', name: 'portal', x: 51.5, y: 5.5, r: 7 },
      { type: 'spawn', name: 'ne', x: 54.5, y: 1.5 }, { type: 'spawn', name: 'n', x: 1.5, y: 1.5 },
      { type: 'secret', name: 'hidden grove', x: 7, y: 8, r: 2.2 },
      { type: 'secret', name: 'island', x: 36.6, y: 30, r: 1.6 },
      { type: 'secret', name: 'rock den', x: 49, y: 31.5, r: 2 },
      { type: 'pickup', item: 'power', x: 7, y: 8 },
      { type: 'pickup', item: 'shield', x: 36.6, y: 30 },
      { type: 'pickup', item: 'zoom', x: 48.5, y: 31.5 }, { type: 'pickup', item: 'heart', x: 50, y: 32.5 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'triple', x: 11.5, y: 30.5 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'rapid', x: 27.5, y: 21.6 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'bouncer', x: 45.5, y: 9.2 },
      { type: 'pickup', item: 'heart', x: 34.5, y: 17.5 }
    ].concat(trail('orange', [[6.5, 34.6], [9, 32.8], [14.2, 29.2], [33.5, 18.5], [37.5, 14.7]]))
      .concat(trail('orange', [[22.3, 28.6], [23, 30.4]]));
    finish('grove', { name: 'Orange Grove', theme: 'grove' }, g, objects);
  })();

  // =====================================================================================================
  // BRIDGES — Bridge Brawl (46x42). A river across the middle of the screen. Two portals on the far bank,
  // each lined up with a bridge; the Snack Palace at the bottom on the near bank. Pads at both bridge heads and
  // by the palace. Side trips: a slow ford at the right end, a pine grove on the far bank, a crate nook.
  // =====================================================================================================
  (function () {
    var g = new Grid(46, 42, '.');
    g.dots(1, 1, 44, 40, 'P', 0.022, 41, '.'); g.dots(0, 0, 45, 41, 'b', 0.03, 42, '.'); g.dots(1, 1, 44, 40, 'o', 0.01, 43, '.');
    g.ell(10, 33, 4, 3, ',', '.', 0.6, 1).ell(37, 22, 3, 4, ',', '.', 0.6, 2).ell(14, 12, 3, 3, ',', '.', 0.6, 3);
    var river = [[-1, 40.5], [6, 34], [12, 28.6], [17, 23.5], [21, 19.2], [26, 14.5], [31, 9.6], [36, 5], [41.5, -1]];
    g.line(river, 6.4, '.', 'Pbo').line(river, 5.4, '~', null).line(river, 3.4, 'w', null);
    var roadA = [[7.5, 18.5], [11, 22], [14.2, 25.4], [18, 29.4], [23, 32], [29.5, 32.5]];
    var roadB = [[18.5, 7.5], [22, 11], [25.4, 14.2], [29.4, 18], [32, 23], [32.5, 29.5]];
    road(g, roadA, 2.1); road(g, roadB, 2.1);
    g.line([[12.6, 23.8], [16.4, 27.6]], 2.6, 'H', 'w~');
    g.line([[23.8, 12.6], [27.6, 16.4]], 2.6, 'H', 'w~');
    g.line([[33.5, 4.5], [37.6, 8.6]], 2.2, '~', 'w');                       // the slow ford
    hiddenGrove(g, 5.5, 5.5, 3, 9, 9);
    g.stamp(4, 4, ['T.T', '...', 'T.T']);
    crateNook(g, 39, 33, 44, 38, [[39, 34], [39, 35], [39, 36]], [[44, 37]]);
    road(g, [[35, 35.5], [38.5, 35.5]], 1);
    g.disc(32.5, 32.5, 3.6, ',', GROUND);
    g.stamp(35, 29, ['T']); g.stamp(26, 37, ['T..T']); g.stamp(38, 27, ['T']); g.stamp(22, 26, ['T']); g.stamp(27, 22, ['T']);
    g.stamp(3, 25, ['T.T']); g.stamp(25, 3, ['T.T']); g.stamp(13, 15, ['T']); g.stamp(15, 13, ['T']);
    var objects = [
      { type: 'palace', x: 32.5, y: 32.5 },
      { type: 'portal', id: 'west', x: 7.5, y: 18.5 }, { type: 'portal', id: 'east', x: 18.5, y: 7.5 },
      { type: 'heroStart', x: 34.5, y: 29.5 }, { type: 'heroStart', x: 29.5, y: 34.5 },
      { type: 'pad', x: 19.6, y: 27.2, tower: 'snacker' }, { type: 'pad', x: 27.2, y: 19.6, tower: 'snacker' },
      { type: 'pad', x: 28.8, y: 28.8, tower: 'chill' }, { type: 'pad', x: 36.2, y: 32.4, tower: 'snacker' },
      { type: 'hideout', x: 37.5, y: 29.5 }, { type: 'hideout', x: 23.5, y: 35.5 }, { type: 'hideout', x: 35.5, y: 18.5 },
      { type: 'hideout', x: 12.5, y: 14.5 }, { type: 'hideout', x: 16.5, y: 34.5 },
      { type: 'spawn', name: 'nw', x: 1.5, y: 10.5 }, { type: 'spawn', name: 'ne', x: 10.5, y: 1.5 },
      { type: 'secret', name: 'slow ford', x: 35.5, y: 6.5, r: 2.2 },
      { type: 'secret', name: 'pine grove', x: 5.5, y: 5.5, r: 2.2 },
      { type: 'secret', name: 'crate nook', x: 41.5, y: 35.5, r: 1.8 },
      { type: 'pickup', item: 'power', x: 5.5, y: 5.5 },
      { type: 'pickup', item: 'zoom', x: 41.5, y: 35.5 }, { type: 'pickup', item: 'heart', x: 42.5, y: 34.5 },
      { type: 'pickup', item: 'magnet', x: 31.5, y: 2.5 }
    ].concat(ringPickups('orange', 35.5, 6.5, 3.2, 3.2, 8, 0.4))
      .concat(trail('orange', [[25.5, 33], [21, 31], [17.5, 29], [33, 26], [31, 21.5]]));
    finish('bridges', { name: 'Two Bridges', theme: 'meadow' }, g, objects);
  })();

  // =====================================================================================================
  // CANYON — Canyon Raid (72x44). Cliffs everywhere; a dry canyon floor winds from the left corner of the
  // screen to the right corner. After the first bend the floor loops up around a rock mass to the middle bowl
  // (portal 1); a narrow pass blocked by crates cuts straight through it. Then on to the far bowl (portal 2).
  // Cannons sit on the ledges. Side canyons: Pip's cage (down), Coincat's cage (up), an oasis (up), a lookout.
  // =====================================================================================================
  (function () {
    var g = new Grid(72, 44, '^');
    var floor = [[3, 40.5], [9, 36], [14, 33.5], [18.5, 30.5], [18.5, 25], [20, 20], [25, 17.5], [30.5, 19], [34, 21.5],
      [38, 20], [41.5, 17], [44.5, 13.5], [48, 11.5], [53.5, 10], [59, 8.5], [64, 6.5], [68.5, 3.5]];
    g.line(floor, 7.4, ':', '^');
    g.ell(5, 39, 5, 4.5, ':', '^', 0.4, 1);            // start bowl
    g.ell(34.5, 21.5, 6.5, 5.5, ':', '^', 0.5, 2);     // middle bowl (portal 1)
    g.ell(64.5, 6.5, 6, 5.5, ':', '^', 0.5, 3);        // end bowl (portal 2)
    g.ell(18.5, 30.5, 4.5, 4, ':', '^', 0.5, 4);       // first bend
    g.ell(48, 11.5, 4.5, 4, ':', '^', 0.5, 5);         // second bend
    // side canyons
    g.line([[16.5, 32], [17.5, 38.5]], 4, ':', '^'); g.ell(18, 39.5, 3.4, 2.6, ':', '^', 0.3, 6);       // Pip (down)
    g.line([[43, 15], [41.5, 7.5]], 4, ':', '^'); g.ell(41, 6, 3.4, 2.8, ':', '^', 0.3, 7);             // Coincat (up)
    g.line([[19.5, 21], [16, 12.5]], 3.6, ':', '^'); g.ell(15, 10.5, 4.2, 3.6, ':', '^', 0.3, 8);       // oasis (up)
    g.line([[52, 12], [56.5, 18]], 3.6, ':', '^'); g.ell(57.5, 19.5, 3.2, 2.6, ':', '^', 0.3, 10);      // lookout (down)
    // grass tufts, a trail down the middle, low rocks and boulders for cover (never on the trail)
    g.dots(0, 0, 71, 43, '.', 0.25, 51, ':'); g.dots(0, 0, 71, 43, ',', 0.04, 52, ':');
    g.dots(0, 0, 71, 43, 'o', 0.03, 53, ':.,'); g.dots(0, 0, 71, 43, '#', 0.01, 54, ':.,');
    g.line(floor, 1.4, '=', ':.,o#');
    g.ell(15, 10.5, 2.4, 2, '~', ':.,o#', 0.3, 9).ell(15, 10.5, 1.2, 1, 'w', '~');
    // the narrow pass: straight from the first bend to the middle bowl, crates at the bend end (the bowl end is
    // open, so the pass is a dead end for invaders, never a sealed pocket an invader could be trapped in)
    g.line([[21, 28.5], [29, 24]], 1.5, ':', '^.,o#');
    g.put(23, 27, 'c'); g.put(22, 27, 'c');
    g.stamp(33, 18, ['#']); g.stamp(37, 25, ['#']); g.stamp(61, 9, ['#']); g.stamp(67, 9, ['o']);
    var objects = [
      { type: 'heroStart', x: 4.5, y: 39.5 }, { type: 'heroStart', x: 5.8, y: 38.2 },
      { type: 'portal', id: 'middle', x: 35.5, y: 21.5, hp: 110, guards: 4, guardType: 'cub:4,sprinter:1' },
      { type: 'portal', id: 'end', x: 66.5, y: 5.5, hp: 150, guards: 4, guardType: 'cub:3,bruiser:1' },
      { type: 'cannon', x: 12.5, y: 31.6 }, { type: 'cannon', x: 22.5, y: 15.6 }, { type: 'cannon', x: 52.5, y: 7.6 }, { type: 'cannon', x: 60.5, y: 11.4 },
      { type: 'tent', tag: 'bend2', x: 47.2, y: 9.6, hp: 30, guards: 4, reserve: 3 },
      { type: 'cage', friend: 'pip', x: 18.5, y: 39.5 }, { type: 'cage', friend: 'coincat', x: 41, y: 5.8 },
      { type: 'pad', x: 30.5, y: 23.5, tower: 'mortar' }, { type: 'pad', x: 58.5, y: 9.5, tower: 'snacker' },
      { type: 'hideout', x: 8.5, y: 38.5 }, { type: 'hideout', x: 15.5, y: 27.5 }, { type: 'hideout', x: 38.5, y: 24.6 },
      { type: 'hideout', x: 45.5, y: 12.5 }, { type: 'hideout', x: 62.5, y: 3.8 }, { type: 'hideout', x: 57.5, y: 19.5 }, { type: 'hideout', x: 25.5, y: 20.5 },
      { type: 'zone', name: 'bend', x: 18.5, y: 30.5, r: 5 },
      { type: 'zone', name: 'middle', x: 34.5, y: 21.5, r: 6.5 },
      { type: 'zone', name: 'bend2', x: 48, y: 11.5, r: 5 },
      { type: 'zone', name: 'end', x: 64.5, y: 6.5, r: 7 },
      { type: 'secret', name: 'oasis', x: 15, y: 10.5, r: 3.4 },
      { type: 'secret', name: 'lookout', x: 57.5, y: 19.5, r: 2.2 },
      { type: 'secret', name: 'narrow pass', x: 25, y: 26.2, r: 1.2 },
      { type: 'pickup', item: 'power', x: 12.6, y: 10 }, { type: 'pickup', item: 'heart', x: 17.4, y: 11 },
      { type: 'pickup', item: 'shield', x: 58.4, y: 20.2 }, { type: 'pickup', item: 'power', x: 56.8, y: 19 },
      { type: 'pickup', item: 'bomb', x: 25, y: 26.2 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'lobber', x: 15.5, y: 34.2 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'bouncer', x: 41.5, y: 17.5 },
      { type: 'pickup', item: 'heart', x: 33.5, y: 25.8 }, { type: 'pickup', item: 'bomb', x: 52.5, y: 9.4 }
    ].concat(ringPickups('orange', 15, 10.5, 3.3, 2.8, 8, 0.2))
      .concat(trail('orange', [[9.5, 36.2], [13.8, 33.6], [18.6, 25.5], [21.5, 19.2], [44, 14.2], [53.5, 10.2]]));
    finish('canyon', { name: 'Red Rock Canyon', theme: 'canyon' }, g, objects);
  })();

  // =====================================================================================================
  // MOONLIGHT — Moonlight Siege (46x46, night). The palace in the middle of a lantern-lit clearing behind a
  // low rock wall; three portals at the top, left and right of the screen, each with a lantern road. Four pads.
  // Side trips: a firefly pond (bottom right), an old orange grove (bottom left), a crate nook (top).
  // =====================================================================================================
  (function () {
    var g = new Grid(46, 46, '.');
    g.dots(1, 1, 44, 44, 'P', 0.024, 61, '.'); g.dots(0, 0, 45, 45, 'b', 0.025, 62, '.'); g.dots(1, 1, 44, 44, 'o', 0.01, 63, '.');
    g.disc(23, 23, 11, '.', GROUND);
    g.ell(23, 23, 7, 7, ',', '.', 0.8, 1).ell(36, 36, 3, 3, ',', '.', 0.6, 2).ell(8, 26, 2.5, 3, ',', '.', 0.6, 3);
    var rN = [[7.5, 7.5], [11, 11], [15, 14.5], [19.5, 19.5]];
    var rE = [[39.5, 7.5], [35, 11], [30, 15.5], [25.5, 20]];
    var rW = [[7.5, 39.5], [11, 35], [15.5, 30], [20, 25.5]];
    var rS = [[25.5, 25.5], [29.5, 29.5], [33, 33]];
    road(g, rN, 2.1); road(g, rE, 2.1); road(g, rW, 2.1); road(g, rS, 1.4);
    function lanterns(pts, side, step) {
      for (var k = 0; k + 1 < pts.length; k++) {
        var a = pts[k], b = pts[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dx * dx + dy * dy), nx = -dy / l * side * 1.9, ny = dx / l * side * 1.9;
        for (var t = 1.5; t < l; t += step) g.put(Math.floor(a[0] + dx * t / l + nx), Math.floor(a[1] + dy * t / l + ny), 'L', GROUND);
      }
    }
    // a low rock wall ring around the palace clearing with gaps for the roads
    g.ring(23, 23, 9.2, 10.2, '#', GROUND);
    g.line(rN, 3.4, '=', '#').line(rE, 3.4, '=', '#').line(rW, 3.4, '=', '#').line([[25.5, 25.5], [33, 33]], 3.4, '=', '#');
    g.line([[23, 23], [23, 36]], 2.6, '.', '#'); g.line([[23, 23], [36, 23]], 2.6, '.', '#');
    lanterns(rN, 1, 4.5); lanterns(rE, -1, 4.5); lanterns(rW, 1, 4.5); lanterns(rS, 1, 3.5);
    // no lantern posts right at a portal's mouth (invaders pour out there and would bump into them)
    [[7.5, 7.5], [39.5, 7.5], [7.5, 39.5]].forEach(function (p) { g.disc(p[0], p[1], 4.2, '.', 'L'); });
    g.stamp(18, 26, ['L']); g.stamp(26, 18, ['L']); g.stamp(27, 27, ['L']);
    g.ell(37.5, 37.5, 3.6, 3, '~', null, 0.3, 5).ell(37.5, 37.5, 2.2, 1.7, 'w', null, 0.2, 6);
    hiddenGrove(g, 9.5, 34.5, 3.2, 13, 31);
    g.stamp(8, 33, ['T.T', '...', 'T.T']);
    crateNook(g, 21, 3, 26, 7, [[26, 4], [26, 5], [26, 6]], [[21, 5]]);
    g.stamp(15, 22, ['T']); g.stamp(31, 23, ['T']); g.stamp(22, 15, ['T']); g.stamp(29, 33, ['T']); g.stamp(33, 29, ['T']);
    g.stamp(41, 20, ['T.T']); g.stamp(20, 41, ['T.T']);
    var objects = [
      { type: 'palace', x: 23, y: 23 },
      { type: 'portal', id: 'north', x: 7.5, y: 7.5 }, { type: 'portal', id: 'east', x: 39.5, y: 7.5 }, { type: 'portal', id: 'west', x: 7.5, y: 39.5 },
      { type: 'heroStart', x: 26, y: 27.5 }, { type: 'heroStart', x: 27.5, y: 26 },
      { type: 'pad', x: 18.5, y: 20.5, tower: 'snacker' }, { type: 'pad', x: 26.5, y: 19.5, tower: 'chill' },
      { type: 'pad', x: 19.5, y: 26.5, tower: 'mortar' }, { type: 'pad', x: 28.8, y: 24.5, tower: 'snacker' },
      { type: 'hideout', x: 29.5, y: 31.5 }, { type: 'hideout', x: 15.5, y: 15.5 }, { type: 'hideout', x: 35.6, y: 14.6 },
      { type: 'hideout', x: 14.6, y: 35.6 }, { type: 'hideout', x: 38.5, y: 28.5 },
      { type: 'spawn', name: 's', x: 44.5, y: 44.5 },
      { type: 'secret', name: 'firefly pond', x: 37.5, y: 37.5, r: 4.6 },
      { type: 'secret', name: 'old grove', x: 9.5, y: 34.5, r: 2.2 },
      { type: 'secret', name: 'crate nook', x: 23.5, y: 5, r: 1.8 },
      { type: 'pickup', item: 'power', x: 9.5, y: 34.5 },
      { type: 'pickup', item: 'shield', x: 23.5, y: 5 }, { type: 'pickup', item: 'bomb', x: 24.5, y: 5.8 },
      { type: 'pickup', item: 'magnet', x: 42.2, y: 37.5 }
    ].concat(ringPickups('orange', 37.5, 37.5, 4.6, 4.1, 10, 0.2));
    finish('moonlight', { name: 'Moonlit Glade', theme: 'night', night: true }, g, objects);
  })();

  // =====================================================================================================
  // KING — King's Portal (64x46). From the left corner of the screen past two portals (a meadow on a side road
  // up, a fenced camp on a side road down), then to a gate in a cliff ring and into the arena at the right,
  // where the Cheetah King waits by his portal. The gate opens when both outer portals are closed.
  // Side trips: a hidden spring, a crate den, a caged friend in a flower dell.
  // =====================================================================================================
  (function () {
    var g = new Grid(64, 46, '.');
    g.dots(1, 1, 62, 44, 'P', 0.022, 71, '.'); g.dots(0, 0, 63, 45, 'b', 0.03, 72, '.'); g.dots(1, 1, 62, 44, 'o', 0.01, 73, '.');
    g.ell(14, 31, 5, 4, ',', '.', 0.7, 1).ell(26, 10, 4, 3, ',', '.', 0.6, 3);
    // the arena: a cliff ring, sand floor, one gate passage straight down from the ring (along world y)
    var AX = 50.5, AY = 12.5;
    g.disc(AX, AY, 13.4, '.', 'Pbo');
    g.disc(AX, AY, 12.1, '^', null);
    g.disc(AX, AY, 9.2, ':', null);
    g.ell(AX, AY, 4.5, 4.5, ',', ':', 0.6, 4);
    g.rect(49, 20, 51, 25, ':', null);
    var main = [[3, 43], [8, 39], [13, 36], [18.5, 33], [23, 29], [28.5, 27.5], [34, 27], [40, 27.5], [45.5, 27.5], [50.5, 27], [50.5, 23.5]];
    road(g, main, 2.2);
    g.line([[50.5, 26], [50.5, 18]], 1.4, '=', ':');
    g.stamp(46, 9, ['#']); g.stamp(54, 15, ['#']); g.stamp(46, 15, ['o']); g.stamp(55, 9, ['o']);
    // portal 1: the meadow up a side road; portal 2: the fenced camp down a side road
    road(g, [[23, 29], [22.5, 22], [21, 17]], 1.6);
    g.ell(20.5, 15.5, 4.2, 3.6, ',', '.', 0.5, 5);
    road(g, [[34, 27], [35, 32], [36.5, 35]], 1.6);
    g.disc(37.5, 37.5, 4.5, '.', GROUND); g.ring(37.5, 37.5, 3.6, 4.2, 'f', GROUND); g.line([[37.5, 37.5], [35.5, 33]], 2.2, '.', 'f');
    g.stamp(40, 35, ['y']); g.stamp(35, 40, ['n']);
    // the hidden spring (top left), the crate den (bottom right), the flower dell with a cage (bottom left)
    hiddenGrove(g, 7.5, 8.5, 3.9, 12, 13);
    g.ell(7.5, 8.5, 2.6, 2.2, '~', null, 0.3, 6).disc(7.5, 8.5, 1.1, 'w');
    road(g, [[11, 12], [17, 15.5]], 1.1);
    crateNook(g, 49, 35, 55, 40, [[49, 37], [49, 38]], [[55, 37], [55, 38]]);
    road(g, [[42, 37.5], [48.5, 37.5]], 1.1);
    g.ell(14.5, 40.5, 3, 2.4, ',', GROUND, 0.3, 8);
    road(g, [[13, 36], [14, 39]], 1.2);
    g.stamp(9, 33, ['T.T']); g.stamp(26, 31, ['T..T']); g.stamp(29, 21, ['T.T']); g.stamp(16, 21, ['T']); g.stamp(42, 30, ['T.T']); g.stamp(44, 22, ['T']);
    var objects = [
      { type: 'heroStart', x: 5, y: 40.5 }, { type: 'heroStart', x: 6.3, y: 39.2 },
      { type: 'portal', id: 'meadow', x: 20.5, y: 15.5, hp: 110, guards: 3 }, { type: 'portal', id: 'camp', x: 38.5, y: 38.5, hp: 120, guards: 4, guardType: 'cub:3,slinger:1' },
      { type: 'portal', id: 'king', x: 55.5, y: 6.5, hp: 0 },
      { type: 'tent', tag: 'camp', x: 35.8, y: 37.2, hp: 28, guards: 3, reserve: 2 }, { type: 'cannon', x: 30.5, y: 23.5 },
      { type: 'cage', friend: 'coincat', x: 14.5, y: 40.5 },
      // the gate: unbreakable fence pieces across the passage (fenceA runs along world x), opened by the mission
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 49.5, y: 22.5 },
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 50.5, y: 22.5 },
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 51.5, y: 22.5 },
      // a second row, so a leaping cub cannot hop the gate into the arena before it opens
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 49.5, y: 23.5 },
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 50.5, y: 23.5 },
      { type: 'fence', tag: 'gate', hp: 0, sprite: 'prop.fenceA', x: 51.5, y: 23.5 },
      { type: 'hideout', x: 8.5, y: 36.5 }, { type: 'hideout', x: 25.5, y: 24.5 }, { type: 'hideout', x: 31.5, y: 31.5 },
      { type: 'hideout', x: 44.5, y: 31.5 }, { type: 'hideout', x: 44.5, y: 8.5 }, { type: 'hideout', x: 56.5, y: 16.5 },
      { type: 'pad', x: 46.5, y: 25.5, tower: 'mortar' },
      { type: 'zone', name: 'arena', x: AX, y: AY, r: 6.5 },
      { type: 'zone', name: 'gate', x: 50.5, y: 26, r: 3.5 },
      { type: 'zone', name: 'camp', x: 37.5, y: 37.5, r: 7 },
      { type: 'zone', name: 'meadow', x: 20.5, y: 15.5, r: 7 },
      { type: 'spawn', name: 'n', x: 1.5, y: 1.5 },
      { type: 'secret', name: 'hidden spring', x: 7.5, y: 8.5, r: 3 },
      { type: 'secret', name: 'crate den', x: 52, y: 37.5, r: 2 },
      { type: 'secret', name: 'flower dell', x: 14.5, y: 40.5, r: 2.4 },
      { type: 'pickup', item: 'power', x: 9.9, y: 8.6 }, { type: 'pickup', item: 'magnet', x: 5.1, y: 8.4 },
      { type: 'pickup', item: 'power', x: 52, y: 37.5 }, { type: 'pickup', item: 'heart', x: 53, y: 38.5 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'triple', x: 18.5, y: 33.2 },
      { type: 'pickup', item: 'weaponCrate', weapon: 'lobber', x: 47.5, y: 27.5 },
      { type: 'pickup', item: 'shield', x: 47.5, y: 12.5 }, { type: 'pickup', item: 'heart', x: 53.5, y: 12.5 },
      { type: 'pickup', item: 'bomb', x: 50.5, y: 17.2 }
    ].concat(trail('orange', [[10.5, 37.3], [15.5, 34.1], [21, 30.8], [24.5, 27.9], [31, 27.2], [37, 27.2], [43, 27.5]]))
      .concat(ringPickups('orange', 7.5, 8.5, 3.2, 3, 6, 0.6));
    finish('king', { name: "The King's Arena", theme: 'grove' }, g, objects);
  })();

  // =====================================================================================================
  // ENDLESS — Invasion (34x34). A compact hill: the palace on flowers in the middle, two portals at the top of
  // the screen, four pads, rocks for cover, invaders from every side.
  // =====================================================================================================
  (function () {
    var g = new Grid(34, 34, '.');
    g.dots(1, 1, 32, 32, 'P', 0.02, 81, '.'); g.dots(0, 0, 33, 33, 'b', 0.03, 82, '.');
    g.disc(17, 17, 8, '.', GROUND);
    g.ell(17, 17, 5, 5, ',', '.', 0.8, 1);
    road(g, [[6.5, 6.5], [15.5, 15.5]], 2); road(g, [[27.5, 6.5], [18.5, 15.5]], 2);
    road(g, [[18.5, 18.5], [27, 27]], 1.4); road(g, [[15.5, 18.5], [7, 27]], 1.4);
    g.stamp(10, 16, ['#']); g.stamp(23, 17, ['#']); g.stamp(16, 23, ['o']); g.stamp(17, 10, ['o']);
    g.stamp(11, 22, ['#']); g.stamp(22, 11, ['#']); g.stamp(23, 23, ['o']); g.stamp(11, 11, ['o']);
    g.stamp(5, 17, ['T.T']); g.stamp(26, 16, ['T.T']); g.stamp(16, 27, ['T']); g.stamp(16, 5, ['T']);
    g.ell(29, 29, 2.2, 2, '~', null, 0.3, 2).disc(29, 29, 0.9, 'w');
    var objects = [
      { type: 'palace', x: 17, y: 17 },
      { type: 'portal', id: 'a', x: 6.5, y: 6.5 }, { type: 'portal', id: 'b', x: 27.5, y: 6.5 },
      { type: 'heroStart', x: 19.5, y: 20 }, { type: 'heroStart', x: 20, y: 19.5 },
      { type: 'pad', x: 13.5, y: 14.5, tower: 'snacker' }, { type: 'pad', x: 20.5, y: 14.5, tower: 'chill' },
      { type: 'pad', x: 14.5, y: 20.5, tower: 'mortar' }, { type: 'pad', x: 22, y: 21.5, tower: 'snacker' },
      { type: 'hideout', x: 22.5, y: 25.5 }, { type: 'hideout', x: 8.5, y: 22.5 }, { type: 'hideout', x: 25.5, y: 11.5 }, { type: 'hideout', x: 11.5, y: 6.5 },
      { type: 'spawn', name: 's', x: 32.5, y: 32.5 },
      { type: 'secret', name: 'pond', x: 29, y: 29, r: 3.2 },
      { type: 'secret', name: 'far corner', x: 2.5, y: 31, r: 2 },
      { type: 'pickup', item: 'power', x: 2.5, y: 31 }, { type: 'pickup', item: 'shield', x: 31.4, y: 29.2 }
    ].concat(ringPickups('orange', 29, 29, 3.2, 3, 6, 0.3));
    finish('endless', { name: 'Snack Hill', theme: 'meadow' }, g, objects);
  })();
})();
