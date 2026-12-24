/* =============================================================================
 ORANGE SQUAD — map.js : grid, terrain, collision, line of sight, flow fields,
 spatial hash. DOM-free.
 ------------------------------------------------------------------------------
 MAP DEF (SQ.maps.register(id, def)):
   { name, theme:'meadow', night:false,
     rows: ['##########', '#..=..T..#', ...],   // all rows equal length; rows[j][i]
     legend: { 'X': { t:'sand', o:{type:'prop', sprite:'prop.hay', r:0.45, solid:true} } }, // optional extra chars
     objects: [ {type:'heroStart', x,y}, {type:'palace', x,y}, {type:'portal', id:'p1', x,y, hp:30},
                {type:'pad', x,y, tower:'snacker', cost:10}, {type:'hideout', x,y},
                {type:'spawn', name:'north', x,y}, {type:'zone', name:'camp', x,y,w,h} | {.., x,y,r},
                {type:'secret', name:'pond', x,y,r}, {type:'pickup', item:'power', x,y},
                {type:'prop', sprite:'prop.boulder', x,y, r:0.5, solid:true, shots:true},
                {type:<any SQ.structures id>, x,y, ...fields copied onto the structure} ] }
   Positions are world tile coordinates (tile centre = i+0.5). Map objects of a
   structure type become structures in the sim (all their fields are copied onto
   the structure; the object's own `id` becomes `pid`); 'prop' objects are static
   (map.props, drawn by the renderer; solid ones also get a collision circle).
   addCircle/setTileBlock/clearTileBlock rebuild the caches and bump map.version.
 DEFAULT LEGEND
   '.' grass  ',' flowers  '=' path  ':' sand  '~' shallow water (walk, slow)
   'w' deep water (blocks walkers, not shots)  '#' rock  '^' cliff (block all)
   'H' bridge  ' ' void (blocks walkers)
   On grass: 'T' orange tree (structure orangeTree)  'P' pine  'o' boulder
   'b' bush (not solid)  'y' hay  'L' lantern  'k' picnic blanket (not solid)
   'n' banner (not solid)  'c' crate (breakable tile)  'f' fence (breakable tile)
   'h' hideout  'C' cage (friend set by object or mission)
 MASKS  SQ.MASK.HERO=1 (hero/friend walk) ENEMY=2 (enemy walk) HSHOT=4 (hero-team
   shots) ESHOT=8 (enemy shots) WALK=3 SHOT=12 ALL=15. A blocker blocks the bits set.
 RUNTIME MAP (state.map): {id, name, theme, night, w, h, terrain (Uint8Array of
   indices into map.kinds), kinds [terrain ids], sblock (static mask per tile),
   dblock (dynamic mask per tile), downer (Int32Array: structure id owning the
   dynamic block), circles [{id,x,y,r,mask,owner,on}], props [{sprite,x,y,r,
   solid,shots,scale,flip}], spawns {name:{x,y}}, zones {name:{x,y,w,h}|{x,y,r}},
   starts [{x,y}], secrets [...], version (bumps when blockers change)}
 API (SQ.map.*)
   build(def) -> {map, objects}          rebuild(map) (after restore or edits)
   idx(map,i,j)  inBounds(map,i,j)  terrainAt(map,x,y)->terrain def  speedAt(map,x,y)
   blocked(map,i,j,mask)  walkable(map,x,y,mask)  freeCircle(map,x,y,r,mask)
   addCircle(map,{x,y,r,mask,owner}) -> circle   setCircleOn(map,c,on)
   setTileBlock(map,i,j,mask,ownerId)  clearTileBlock(map,i,j)
   move(map, ent, dx, dy, mask) -> hit bits (1 tile, 2 circle); sets ent.hitWall
   resolve(map, ent, mask)
   los(map, ax,ay, bx,by, mask) -> true when clear (circles containing either
       end point are ignored, so a target's own body never blocks)
   raycast(map, ax,ay, bx,by, mask) -> null | {t,x,y,nx,ny,i,j,circle,owner}
   walkClear(map, ax,ay, bx,by, r, mask) -> straight walk is free
   field(map, key, sources[{x,y,r}], mask) -> field (recomputed when map.version
       or the source tiles change; cached on map._fields)
   fieldTo(map, x,y, mask, r) -> cached field to a point (key by tile)
   flow(map, field, x,y, out{x,y}) -> remaining distance in tiles (-1 = no path);
       out = unit direction to walk
   fieldDist(map, field, x,y) -> tiles (Infinity = unreachable)
   nearestWalkable(map, x,y, mask, maxR) -> {x,y} tile centre | null
   Hash(w,h,cell): .clear() .add(obj) .query(x,y,r,out) -> out (candidates by cell)
============================================================================= */
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var MASK = SQ.MASK = { HERO: 1, ENEMY: 2, HSHOT: 4, ESHOT: 8, WALK: 3, SHOT: 12, ALL: 15 };
  var INF = 0x3fffffff;

  // ---------------------------------------------------------------- terrain kinds
  function terr(id, d) { if (!SQ.terrains.has(id)) SQ.terrains.register(id, d); }
  terr('grass', { walk: true, shot: true, speed: 1, color: '#8fd16a' });
  terr('flowers', { walk: true, shot: true, speed: 1, color: '#97d672' });
  terr('path', { walk: true, shot: true, speed: 1.05, color: '#e6c98e' });
  terr('sand', { walk: true, shot: true, speed: 0.95, color: '#f0dca0' });
  terr('shallow', { walk: true, shot: true, speed: 0.6, wet: true, color: '#7fd3e6' });
  terr('deep', { walk: false, shot: true, wet: true, color: '#3fa3d6' });
  terr('rock', { walk: false, shot: false, tall: true, color: '#9a8f86' });
  terr('cliff', { walk: false, shot: false, tall: true, color: '#b58a5c' });
  terr('bridge', { walk: true, shot: true, speed: 1, color: '#c08a52' });
  terr('void', { walk: false, shot: true, color: '#2a6a3a' });

  var LEGEND = {
    '.': { t: 'grass' }, ',': { t: 'flowers' }, '=': { t: 'path' }, ':': { t: 'sand' }, '~': { t: 'shallow' },
    'w': { t: 'deep' }, '#': { t: 'rock' }, '^': { t: 'cliff' }, 'H': { t: 'bridge' }, ' ': { t: 'void' },
    'T': { t: 'grass', o: { type: 'orangeTree' } },
    'P': { t: 'grass', o: { type: 'prop', sprite: 'prop.pine', r: 0.42, solid: true, shots: true } },
    'o': { t: 'grass', o: { type: 'prop', sprite: 'prop.boulder', r: 0.45, solid: true, shots: true } },
    'b': { t: 'grass', o: { type: 'prop', sprite: 'prop.bush', r: 0.4, solid: false } },
    'y': { t: 'grass', o: { type: 'prop', sprite: 'prop.hay', r: 0.42, solid: true, shots: false } },
    'L': { t: 'grass', o: { type: 'prop', sprite: 'prop.lantern', r: 0.2, solid: true, shots: false } },
    'k': { t: 'grass', o: { type: 'prop', sprite: 'prop.picnic', r: 0.5, solid: false } },
    'n': { t: 'grass', o: { type: 'prop', sprite: 'prop.banner', r: 0.2, solid: false } },
    'c': { t: 'grass', o: { type: 'crate' } },
    'f': { t: 'grass', o: { type: 'fence' } },
    'h': { t: 'grass', o: { type: 'hideout' } },
    'C': { t: 'grass', o: { type: 'cage' } }
  };

  var API = SQ.map = {};
  API.LEGEND = LEGEND;
  API.INF = INF;

  function idx(map, i, j) { return j * map.w + i; }
  API.idx = idx;
  API.inBounds = function (map, i, j) { return i >= 0 && j >= 0 && i < map.w && j < map.h; };

  // ---------------------------------------------------------------- build
  API.build = function (def) {
    var rows = def.rows, h = rows.length, w = 0, i, j;
    for (j = 0; j < h; j++) w = Math.max(w, rows[j].length);
    var legend = Object.assign({}, LEGEND, def.legend || {});
    var map = {
      id: def.id, name: def.name || def.id, theme: def.theme || 'meadow', night: !!def.night,
      w: w, h: h, terrain: new Uint8Array(w * h), kinds: [], sblock: new Uint8Array(w * h),
      dblock: new Uint8Array(w * h), downer: new Int32Array(w * h),
      circles: [], props: [], spawns: {}, zones: {}, starts: [], secrets: [], version: 1, nextCircle: 1
    };
    var kindIndex = {};
    var objects = [];
    for (j = 0; j < h; j++) {
      var row = rows[j];
      for (i = 0; i < w; i++) {
        var ch = i < row.length ? row[i] : ' ';
        var L = legend[ch] || legend['.'];
        var tid = L.t || 'grass';
        if (!(tid in kindIndex)) { kindIndex[tid] = map.kinds.length; map.kinds.push(tid); }
        map.terrain[j * w + i] = kindIndex[tid];
        var td = SQ.terrains.get(tid) || {};
        var b = 0;
        if (!td.walk) b |= MASK.WALK;
        if (td.shot === false) b |= MASK.SHOT;
        map.sblock[j * w + i] = b;
        if (L.o) {
          var o = Object.assign({}, L.o, { x: i + 0.5, y: j + 0.5, fromLegend: ch });
          objects.push(o);
        }
      }
    }
    (def.objects || []).forEach(function (o) { objects.push(Object.assign({}, o)); });
    // static things handled here; everything else is returned for the sim
    var rest = [];
    objects.forEach(function (o) {
      switch (o.type) {
        case 'prop':
          var p = { sprite: o.sprite, x: o.x, y: o.y, r: o.r == null ? 0.4 : o.r, solid: !!o.solid, shots: !!o.shots,
            scale: o.scale || 1, flip: !!o.flip };
          map.props.push(p);
          if (p.solid) API.addCircle(map, { x: p.x, y: p.y, r: p.r, mask: MASK.WALK | (p.shots ? MASK.SHOT : 0), owner: 0 });
          break;
        case 'heroStart': map.starts.push({ x: o.x, y: o.y }); break;
        case 'spawn': map.spawns[o.name] = { x: o.x, y: o.y }; break;
        case 'zone': map.zones[o.name] = o.r != null ? { name: o.name, x: o.x, y: o.y, r: o.r } : { name: o.name, x: o.x, y: o.y, w: o.w, h: o.h }; break;
        case 'secret': map.secrets.push({ name: o.name || ('secret' + map.secrets.length), x: o.x, y: o.y, r: o.r || 1.5 }); break;
        default: rest.push(o);
      }
    });
    API.rebuild(map);
    return { map: map, objects: rest };
  };

  // recompute caches: circle cells, path-block bits, invalidate fields
  API.rebuild = function (map) {
    var n = map.w * map.h, cells = map._cells;
    if (!cells || cells.length !== n) { cells = map._cells = new Array(n); for (var k = 0; k < n; k++) cells[k] = []; }
    else for (k = 0; k < n; k++) cells[k].length = 0;
    var pb = map._pblock = new Uint8Array(n);
    for (k = 0; k < n; k++) pb[k] = map.sblock[k] | map.dblock[k];
    for (var c = 0; c < map.circles.length; c++) {
      var ci = map.circles[c];
      if (!ci.on) continue;
      var i0 = Math.max(0, Math.floor(ci.x - ci.r)), i1 = Math.min(map.w - 1, Math.floor(ci.x + ci.r));
      var j0 = Math.max(0, Math.floor(ci.y - ci.r)), j1 = Math.min(map.h - 1, Math.floor(ci.y + ci.r));
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
        cells[j * map.w + i].push(ci);
        var dx = i + 0.5 - ci.x, dy = j + 0.5 - ci.y;
        if (ci.r >= 0.3 && dx * dx + dy * dy < (ci.r + 0.12) * (ci.r + 0.12)) pb[j * map.w + i] |= (ci.mask & MASK.WALK);
      }
    }
    map._fields = map._fields || {};
    map.version = (map.version || 0) + 1;
  };

  API.addCircle = function (map, c) {
    var circ = { id: map.nextCircle++, x: c.x, y: c.y, r: c.r, mask: c.mask == null ? MASK.ALL : c.mask, owner: c.owner || 0, on: c.on !== false };
    map.circles.push(circ);
    if (map._cells) API.rebuild(map);
    return circ;
  };
  API.setCircleOn = function (map, circ, on) {
    if (!circ || circ.on === on) return;
    circ.on = on; API.rebuild(map);
  };
  API.setCircleMask = function (map, circ, mask) {
    if (!circ || circ.mask === mask) return;
    circ.mask = mask; API.rebuild(map);
  };
  API.findCircle = function (map, owner) {
    for (var i = 0; i < map.circles.length; i++) if (map.circles[i].owner === owner) return map.circles[i];
    return null;
  };
  API.setTileBlock = function (map, i, j, mask, owner) {
    if (!API.inBounds(map, i, j)) return;
    var t = idx(map, i, j); map.dblock[t] = mask; map.downer[t] = owner || 0; API.rebuild(map);
  };
  API.clearTileBlock = function (map, i, j) {
    if (!API.inBounds(map, i, j)) return;
    var t = idx(map, i, j); map.dblock[t] = 0; map.downer[t] = 0; API.rebuild(map);
  };

  API.terrainAt = function (map, x, y) {
    var i = Math.floor(x), j = Math.floor(y);
    if (i < 0 || j < 0 || i >= map.w || j >= map.h) return SQ.terrains.get('void');
    return SQ.terrains.get(map.kinds[map.terrain[j * map.w + i]]);
  };
  API.speedAt = function (map, x, y) { var t = API.terrainAt(map, x, y); return t && t.speed ? t.speed : 1; };
  function blocked(map, i, j, mask) {
    if (i < 0 || j < 0 || i >= map.w || j >= map.h) return true;
    var t = j * map.w + i;
    return ((map.sblock[t] | map.dblock[t]) & mask) !== 0;
  }
  API.blocked = blocked;
  API.walkable = function (map, x, y, mask) { return !blocked(map, Math.floor(x), Math.floor(y), mask || MASK.WALK); };
  // is a circle at (x,y) free of tiles and solid circles?
  API.freeCircle = function (map, x, y, r, mask) {
    var i0 = Math.floor(x - r), i1 = Math.floor(x + r), j0 = Math.floor(y - r), j1 = Math.floor(y + r), i, j;
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      if (!blocked(map, i, j, mask)) continue;
      var px = x < i ? i : x > i + 1 ? i + 1 : x, py = y < j ? j : y > j + 1 ? j + 1 : y;
      if ((x - px) * (x - px) + (y - py) * (y - py) < r * r) return false;
    }
    var cells = map._cells;
    for (j = Math.max(0, j0); j <= Math.min(map.h - 1, j1); j++) for (i = Math.max(0, i0); i <= Math.min(map.w - 1, i1); i++) {
      var list = cells[j * map.w + i];
      for (var k = 0; k < list.length; k++) {
        var c = list[k];
        if (!(c.mask & mask)) continue;
        if ((x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) < (r + c.r) * (r + c.r)) return false;
      }
    }
    return true;
  };

  // ---------------------------------------------------------------- collision
  var stamp = 1;
  // push a circle out of solid circles, then out of blocked tiles (tiles always win: an actor squeezed
  // between a wall and a circle ends up overlapping the circle, never the wall)
  function resolve(map, e, mask) {
    var hit = 0, r = e.r, it, i, j, i0, i1, j0, j1;
    for (it = 0; it < 3; it++) {
      var h0 = hit;
      var cells = map._cells; stamp++;
      i0 = Math.max(0, Math.floor(e.x - r)); i1 = Math.min(map.w - 1, Math.floor(e.x + r));
      j0 = Math.max(0, Math.floor(e.y - r)); j1 = Math.min(map.h - 1, Math.floor(e.y + r));
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        var list = cells[j * map.w + i];
        for (var k = 0; k < list.length; k++) {
          var c = list[k];
          if (c._s === stamp || !(c.mask & mask)) continue;
          c._s = stamp;
          var cx = e.x - c.x, cy = e.y - c.y, rr2 = r + c.r, dd = cx * cx + cy * cy;
          if (dd >= rr2 * rr2) continue;
          hit |= 2;
          var dl = Math.sqrt(dd);
          if (dl < 1e-6) { cx = 1; cy = 0; dl = 1; }
          var pp = rr2 - dl + 1e-6;
          e.x += cx / dl * pp; e.y += cy / dl * pp;
        }
      }
      var tileHit = false;
      i0 = Math.floor(e.x - r); i1 = Math.floor(e.x + r); j0 = Math.floor(e.y - r); j1 = Math.floor(e.y + r);
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        if (!blocked(map, i, j, mask)) continue;
        var x = e.x, y = e.y;
        var px = x < i ? i : x > i + 1 ? i + 1 : x, py = y < j ? j : y > j + 1 ? j + 1 : y;
        var dx = x - px, dy = y - py, d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        hit |= 1; tileHit = true;
        if (d2 > 1e-12) {
          var d = Math.sqrt(d2), push = (r - d) + 1e-6;
          e.x += dx / d * push; e.y += dy / d * push;
        } else { // centre inside the tile: leave by the shortest side
          var l = x - i, rr = i + 1 - x, t = y - j, b = j + 1 - y, mn = Math.min(l, rr, t, b);
          if (mn === l) e.x = i - r - 1e-6; else if (mn === rr) e.x = i + 1 + r + 1e-6;
          else if (mn === t) e.y = j - r - 1e-6; else e.y = j + 1 + r + 1e-6;
        }
      }
      if (!tileHit && hit === h0) break;
      if (!tileHit && it > 0) break;
    }
    return hit;
  }
  API.resolve = resolve;
  API.move = function (map, e, dx, dy, mask) {
    var maxStep = Math.max(0.04, Math.min(0.25, e.r * 0.7));
    var dist = Math.max(Math.abs(dx), Math.abs(dy));
    var n = dist > maxStep ? Math.ceil(dist / maxStep) : 1, hit = 0;
    var sx = dx / n, sy = dy / n;
    for (var k = 0; k < n; k++) { e.x += sx; e.y += sy; hit |= resolve(map, e, mask); }
    e.hitWall = hit;
    return hit;
  };

  // ---------------------------------------------------------------- rays
  // segment-circle entry parameter in [0,1] or -1
  function segCircleT(ax, ay, dx, dy, cx, cy, r) {
    var fx = ax - cx, fy = ay - cy;
    var a = dx * dx + dy * dy, b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r;
    if (c <= 0) return -2; // start inside
    if (a < 1e-12) return -1;
    var disc = b * b - 4 * a * c;
    if (disc < 0) return -1;
    var t = (-b - Math.sqrt(disc)) / (2 * a);
    return t >= 0 && t <= 1 ? t : -1;
  }
  var RES = { t: 0, x: 0, y: 0, nx: 0, ny: 0, i: 0, j: 0, circle: null, owner: 0 };
  // returns the shared result object (copy it if you keep it) or null
  API.raycast = function (map, ax, ay, bx, by, mask, ignoreEnd) {
    var dx = bx - ax, dy = by - ay;
    var i = Math.floor(ax), j = Math.floor(ay), ei = Math.floor(bx), ej = Math.floor(by);
    var stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0, stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    var tDX = stepX ? Math.abs(1 / dx) : Infinity, tDY = stepY ? Math.abs(1 / dy) : Infinity;
    var tMX = stepX > 0 ? (i + 1 - ax) / dx : stepX < 0 ? (ax - i) / -dx : Infinity;
    var tMY = stepY > 0 ? (j + 1 - ay) / dy : stepY < 0 ? (ay - j) / -dy : Infinity;
    var tEnter = 0, nx = 0, ny = 0, bestC = null, bestT = 2, cells = map._cells, guard = 0;
    stamp++;
    for (;;) {
      if (tEnter > bestT) break;
      if (blocked(map, i, j, mask) && tEnter > 0) {
        RES.t = tEnter; RES.x = ax + dx * tEnter; RES.y = ay + dy * tEnter; RES.nx = nx; RES.ny = ny;
        RES.i = i; RES.j = j; RES.circle = null;
        RES.owner = API.inBounds(map, i, j) ? map.downer[j * map.w + i] : 0;
        return RES;
      }
      if (i >= 0 && j >= 0 && i < map.w && j < map.h) {
        var list = cells[j * map.w + i];
        for (var k = 0; k < list.length; k++) {
          var c = list[k];
          if (c._s === stamp || !(c.mask & mask)) continue;
          c._s = stamp;
          if (ignoreEnd && (bx - c.x) * (bx - c.x) + (by - c.y) * (by - c.y) <= c.r * c.r) continue;
          var t = segCircleT(ax, ay, dx, dy, c.x, c.y, c.r);
          if (t >= 0 && t < bestT) { bestT = t; bestC = c; }
        }
      }
      if (i === ei && j === ej) break;
      if (++guard > 4096) break;
      if (tMX < tMY) { if (tMX > 1) break; tEnter = tMX; tMX += tDX; i += stepX; nx = -stepX; ny = 0; }
      else { if (tMY > 1) break; tEnter = tMY; tMY += tDY; j += stepY; nx = 0; ny = -stepY; }
    }
    if (bestC) {
      var hx = ax + dx * bestT, hy = ay + dy * bestT, l = Math.sqrt((hx - bestC.x) * (hx - bestC.x) + (hy - bestC.y) * (hy - bestC.y)) || 1;
      RES.t = bestT; RES.x = hx; RES.y = hy; RES.nx = (hx - bestC.x) / l; RES.ny = (hy - bestC.y) / l;
      RES.i = Math.floor(hx); RES.j = Math.floor(hy); RES.circle = bestC; RES.owner = bestC.owner;
      return RES;
    }
    return null;
  };
  API.los = function (map, ax, ay, bx, by, mask) {
    return !API.raycast(map, ax, ay, bx, by, mask == null ? MASK.HSHOT : mask, true);
  };
  API.walkClear = function (map, ax, ay, bx, by, r, mask) {
    mask = mask || MASK.ENEMY;
    if (API.raycast(map, ax, ay, bx, by, mask, true)) return false;
    var dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy);
    if (l < 1e-6) return true;
    var px = -dy / l * r * 0.85, py = dx / l * r * 0.85;
    if (API.raycast(map, ax + px, ay + py, bx + px, by + py, mask, true)) return false;
    if (API.raycast(map, ax - px, ay - py, bx - px, by - py, mask, true)) return false;
    return true;
  };

  // ---------------------------------------------------------------- flow fields (Dijkstra, 10/14 costs, no corner cutting)
  var heap = null, heapN = 0;
  function hpush(dist, node) {
    var k = heapN++;
    heap[k] = node;
    while (k > 0) {
      var p = (k - 1) >> 1;
      if (dist[heap[p]] <= dist[node]) break;
      heap[k] = heap[p]; heap[p] = node; k = p;
    }
  }
  function hpop(dist) {
    var top = heap[0]; heapN--;
    if (heapN > 0) {
      var node = heap[heapN], k = 0;
      heap[0] = node;
      for (;;) {
        var l = 2 * k + 1, r = l + 1, s = k;
        if (l < heapN && dist[heap[l]] < dist[heap[s]]) s = l;
        if (r < heapN && dist[heap[r]] < dist[heap[s]]) s = r;
        if (s === k) break;
        heap[k] = heap[s]; heap[s] = node; k = s;
      }
    }
    return top;
  }
  function passable(map, t, mask) { return (map._pblock[t] & mask) === 0; }
  API.passableTile = function (map, i, j, mask) { return API.inBounds(map, i, j) && passable(map, idx(map, i, j), mask || MASK.ENEMY); };

  function sourceTiles(map, sources, mask) {
    var out = [], seen = {};
    for (var s = 0; s < sources.length; s++) {
      var src = sources[s], r = src.r || 0;
      var i0 = Math.floor(src.x - r - 0.5), i1 = Math.floor(src.x + r + 0.5), j0 = Math.floor(src.y - r - 0.5), j1 = Math.floor(src.y + r + 0.5);
      var found = false;
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
        if (!API.inBounds(map, i, j)) continue;
        var t = j * map.w + i;
        if (!passable(map, t, mask)) continue;
        var dx = i + 0.5 - src.x, dy = j + 0.5 - src.y;
        if (dx * dx + dy * dy <= (r + 0.75) * (r + 0.75)) { if (!seen[t]) { seen[t] = 1; out.push(t); } found = true; }
      }
      if (!found) {
        var nw = API.nearestWalkable(map, src.x, src.y, mask, 6);
        if (nw) { t = Math.floor(nw.y) * map.w + Math.floor(nw.x); if (!seen[t]) { seen[t] = 1; out.push(t); } }
      }
    }
    out.sort(function (a, b) { return a - b; });
    return out;
  }
  function computeField(map, f) {
    var n = map.w * map.h, w = map.w, mask = f.mask, dist = f.dist;
    if (!dist || dist.length !== n) dist = f.dist = new Int32Array(n);
    dist.fill(INF);
    if (!heap || heap.length < n * 8) heap = new Int32Array(n * 8);
    heapN = 0;
    for (var s = 0; s < f.src.length; s++) { dist[f.src[s]] = 0; hpush(dist, f.src[s]); }
    var done = new Uint8Array(n);
    while (heapN > 0) {
      var t = hpop(dist);
      if (done[t]) continue;
      done[t] = 1;
      var i = t % w, j = (t - i) / w, d = dist[t];
      var L = i > 0 && passable(map, t - 1, mask), R = i < w - 1 && passable(map, t + 1, mask);
      var U = j > 0 && passable(map, t - w, mask), D = j < map.h - 1 && passable(map, t + w, mask);
      if (L && d + 10 < dist[t - 1]) { dist[t - 1] = d + 10; hpush(dist, t - 1); }
      if (R && d + 10 < dist[t + 1]) { dist[t + 1] = d + 10; hpush(dist, t + 1); }
      if (U && d + 10 < dist[t - w]) { dist[t - w] = d + 10; hpush(dist, t - w); }
      if (D && d + 10 < dist[t + w]) { dist[t + w] = d + 10; hpush(dist, t + w); }
      if (L && U && passable(map, t - w - 1, mask) && d + 14 < dist[t - w - 1]) { dist[t - w - 1] = d + 14; hpush(dist, t - w - 1); }
      if (R && U && passable(map, t - w + 1, mask) && d + 14 < dist[t - w + 1]) { dist[t - w + 1] = d + 14; hpush(dist, t - w + 1); }
      if (L && D && passable(map, t + w - 1, mask) && d + 14 < dist[t + w - 1]) { dist[t + w - 1] = d + 14; hpush(dist, t + w - 1); }
      if (R && D && passable(map, t + w + 1, mask) && d + 14 < dist[t + w + 1]) { dist[t + w + 1] = d + 14; hpush(dist, t + w + 1); }
    }
    f.ver = map.version;
    API.stats.fields++;
  }
  API.stats = { fields: 0 };
  API.field = function (map, key, sources, mask) {
    mask = mask || MASK.ENEMY;
    var fields = map._fields || (map._fields = {});
    var f = fields[key];
    if (!f) f = fields[key] = { key: key, mask: mask, src: [], srcKey: '', ver: -1, dist: null, used: 0 };
    f.mask = mask;
    if (sources) {
      var st = sourceTiles(map, sources, mask), sk = st.join(',');
      if (sk !== f.srcKey) { f.src = st; f.srcKey = sk; f.ver = -1; }
    }
    if (f.ver !== map.version) {
      if (sources == null && f.src.length) { // re-derive sources after map change is not possible without points: keep tiles that are still passable
        f.src = f.src.filter(function (t) { return passable(map, t, mask); });
      }
      computeField(map, f);
    }
    f.used = (API._useCounter = (API._useCounter || 0) + 1);
    return f;
  };
  API.fieldTo = function (map, x, y, mask, r) {
    mask = mask || MASK.ENEMY;
    var i = Math.floor(x), j = Math.floor(y), key = 'p' + mask + ':' + i + ',' + j + ':' + (r || 0);
    var fields = map._fields || (map._fields = {});
    if (!fields[key]) {
      // keep the point-field cache bounded
      var keys = Object.keys(fields).filter(function (k) { return k.charAt(0) === 'p'; });
      if (keys.length >= 40) {
        keys.sort(function (a, b) { return fields[a].used - fields[b].used; });
        for (var q = 0; q < 10; q++) delete fields[keys[q]];
      }
    }
    return API.field(map, key, [{ x: i + 0.5, y: j + 0.5, r: r || 0 }], mask);
  };
  var DIRS = [[-1, 0, 10], [1, 0, 10], [0, -1, 10], [0, 1, 10], [-1, -1, 14], [1, -1, 14], [-1, 1, 14], [1, 1, 14]];
  API.flow = function (map, f, x, y, out) {
    var i = Math.floor(x), j = Math.floor(y), w = map.w;
    out.x = 0; out.y = 0;
    if (!API.inBounds(map, i, j)) return -1;
    var t = j * w + i, d = f.dist[t];
    var best = d, bi = -1, bj = -1;
    for (var k = 0; k < 8; k++) {
      var ni = i + DIRS[k][0], nj = j + DIRS[k][1];
      if (ni < 0 || nj < 0 || ni >= w || nj >= map.h) continue;
      var nd = f.dist[nj * w + ni];
      if (nd >= INF) continue;
      if (k >= 4 && (f.dist[j * w + ni] >= INF || f.dist[nj * w + i] >= INF)) continue;
      if (nd < best) { best = nd; bi = ni; bj = nj; }
    }
    if (bi < 0 && d >= INF) {
      // standing in a pocket the field never reached (squeezed between a solid prop and a wall): head for the
      // closest tile within 3 that the field does reach, instead of walking straight into the wall
      var bs = Infinity;
      for (var rj = j - 3; rj <= j + 3; rj++) for (var ri = i - 3; ri <= i + 3; ri++) {
        if (ri < 0 || rj < 0 || ri >= w || rj >= map.h) continue;
        var rd = f.dist[rj * w + ri]; if (rd >= INF) continue;
        var sc = rd + 10 * Math.sqrt((ri - i) * (ri - i) + (rj - j) * (rj - j)), clear = true;
        for (var q = 1; q < 12 && clear; q++) { // no wall tile on the straight way there
          var qx = x + (ri + 0.5 - x) * q / 12, qy = y + (rj + 0.5 - y) * q / 12, qt = Math.floor(qy) * w + Math.floor(qx);
          if ((map.sblock[qt] | map.dblock[qt]) & f.mask) clear = false;
        }
        if (!clear) continue;
        if (sc < bs) { bs = sc; bi = ri; bj = rj; best = rd; }
      }
    }
    if (bi < 0) return d >= INF ? -1 : d / 10;
    var dx = bi + 0.5 - x, dy = bj + 0.5 - y, l = Math.sqrt(dx * dx + dy * dy) || 1;
    out.x = dx / l; out.y = dy / l;
    return d >= INF ? best / 10 + 1 : d / 10;
  };
  API.fieldDist = function (map, f, x, y) {
    var i = Math.floor(x), j = Math.floor(y);
    if (!API.inBounds(map, i, j)) return Infinity;
    var d = f.dist[j * map.w + i];
    return d >= INF ? Infinity : d / 10;
  };
  API.nearestWalkable = function (map, x, y, mask, maxR) {
    mask = mask || MASK.WALK;
    var ci = Math.floor(x), cj = Math.floor(y), best = null, bd = Infinity;
    for (var rad = 0; rad <= (maxR || 8); rad++) {
      for (var j = cj - rad; j <= cj + rad; j++) for (var i = ci - rad; i <= ci + rad; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== rad) continue;
        if (!API.inBounds(map, i, j) || !passable(map, j * map.w + i, mask)) continue;
        var d = (i + 0.5 - x) * (i + 0.5 - x) + (j + 0.5 - y) * (j + 0.5 - y);
        if (d < bd) { bd = d; best = { x: i + 0.5, y: j + 0.5 }; }
      }
      if (best) return best;
    }
    return null;
  };
  API.inZone = function (z, x, y) {
    if (!z) return false;
    if (z.r != null) return (x - z.x) * (x - z.x) + (y - z.y) * (y - z.y) <= z.r * z.r;
    return x >= z.x && y >= z.y && x <= z.x + z.w && y <= z.y + z.h;
  };
  API.zoneCenter = function (z) { return z.r != null ? { x: z.x, y: z.y } : { x: z.x + z.w / 2, y: z.y + z.h / 2 }; };

  // ---------------------------------------------------------------- spatial hash
  function Hash(w, h, cell) {
    this.cell = cell || 2;
    this.cw = Math.ceil(w / this.cell) + 2; this.ch = Math.ceil(h / this.cell) + 2;
    this.b = new Array(this.cw * this.ch);
    for (var k = 0; k < this.b.length; k++) this.b[k] = [];
    this.used = [];
  }
  Hash.prototype.clear = function () { for (var k = 0; k < this.used.length; k++) this.b[this.used[k]].length = 0; this.used.length = 0; };
  Hash.prototype.cellOf = function (x, y) {
    var ci = Math.floor(x / this.cell) + 1, cj = Math.floor(y / this.cell) + 1;
    ci = ci < 0 ? 0 : ci >= this.cw ? this.cw - 1 : ci; cj = cj < 0 ? 0 : cj >= this.ch ? this.ch - 1 : cj;
    return cj * this.cw + ci;
  };
  Hash.prototype.add = function (o) {
    var c = this.cellOf(o.x, o.y), b = this.b[c];
    if (b.length === 0) this.used.push(c);
    b.push(o);
  };
  Hash.prototype.query = function (x, y, r, out) {
    out.length = 0;
    var i0 = Math.floor((x - r) / this.cell) + 1, i1 = Math.floor((x + r) / this.cell) + 1;
    var j0 = Math.floor((y - r) / this.cell) + 1, j1 = Math.floor((y + r) / this.cell) + 1;
    i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(this.cw - 1, i1); j1 = Math.min(this.ch - 1, j1);
    for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
      var b = this.b[j * this.cw + i];
      for (var k = 0; k < b.length; k++) out.push(b[k]);
    }
    return out;
  };
  API.Hash = Hash;
})();
