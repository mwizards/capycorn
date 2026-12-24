var SQ = globalThis.SQ = globalThis.SQ || {};
/* =============================================================================
 ORANGE SQUAD — iso.js : the isometric drawing engine (2D canvas, no libraries)
 ------------------------------------------------------------------------------
 Projection (zoom 1): sx = (x - y) * 40, sy = (x + y) * 20 - z * 40. Tile (i,j)
 covers [i,i+1) x [j,j+1). Ground draw order = x + y. Logical screen 540 high.

 USAGE
   var iso = SQ.iso;
   iso.init(canvas);                       // fits the window, DPR capped at 2
   iso.setTerrain({ w: 30, h: 30, rows: ['ggpp..', ...], legend: { g: 'grass', p: 'path' } });
   iso.camSnap(15, 15, 1);                 // centre on a world point
   SQ.artQueue.push({ id: 'enemy.cub', src: 'assets/..png', cell: [256,256], anchor: [128,236],
                      drawHeight: 96, priority: 10, anims: { run: { frames: [0,1,2,3], fps: 12, loop: true } } });
   function frame(dt) {
     iso.camFrame([hero1, hero2]);         // or iso.camTarget(x, y, zoom)
     iso.beginFrame(dt);                   // camera, particles, decals, art queue
     iso.sprite('hero.capy', h.x, h.y, h.z, { anim: 'run', t: h.animT, flip: h.faceLeft, move: 1, glow: '#ff9f1a' });
     iso.sprite('prop.orangeTree', 10.5, 7.5, 0);
     iso.add(x, y, z, function (ctx, p) { ctx.fillRect(p.x - 4, p.y - 4, 8, 8); });  // code-drawn, depth-sorted
     iso.groundCircle(x, y, 1.5, { color: '#ff5a3c', pulse: true });                // telegraph
     iso.bar(x, y, z, 0.6, { oy: 100 });   // world-anchored health bar
     iso.flush();                          // terrain, ground layer, sorted objects, night, overlays
   }
   iso.burst('juice', x, y, 0.5, 12);  iso.decal('splat', x, y, { color: '#ff9f1a' });
   iso.say('Splat!', x, y, 1.6, { follow: enemy });  iso.floatText('+5', x, y, 1);
   iso.setNight(0.6); iso.light(x, y, 0.8, 4);   // per frame while night > 0
   var mm = iso.renderMinimap({ width: 180, explored: state.explored });  // mm.canvas, mm.toMini(x, y)
 The full API reference is the comment block above each section below.
============================================================================= */
(function () {
  'use strict';
  var iso = SQ.iso = SQ.iso || {};
  var HW = 40, HH = 20, ZH = 40, SQ2 = Math.SQRT2;
  var TAU = Math.PI * 2;
  iso.TW = 80; iso.TH = 40; iso.ZH = ZH; iso.version = 1;
  var hasDOM = typeof document !== 'undefined';

  // ---------------------------------------------------------------- utilities
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hash(i, j, k) {
    var h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul((k | 0) + 1, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function vnoise(x, y, k) {
    var i = Math.floor(x), j = Math.floor(y), fx = smooth(x - i), fy = smooth(y - j);
    var a = hash(i, j, k), b = hash(i + 1, j, k), c = hash(i, j + 1, k), d = hash(i + 1, j + 1, k);
    return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
  }
  function parseColor(c) {
    if (typeof c !== 'string') return [255, 255, 255];
    if (c[0] === '#') {
      var s = c.slice(1);
      if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
      var n = parseInt(s.slice(0, 6), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    var m = c.match(/[\d.]+/g);
    return m ? [+m[0], +m[1], +m[2]] : [255, 255, 255];
  }
  function mix(c1, c2, t) {
    var a = parseColor(c1), b = parseColor(c2);
    return 'rgb(' + Math.round(a[0] + (b[0] - a[0]) * t) + ',' + Math.round(a[1] + (b[1] - a[1]) * t) + ',' + Math.round(a[2] + (b[2] - a[2]) * t) + ')';
  }
  function rgba(c, a) { var p = parseColor(c); return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + a + ')'; }
  iso.util = { clamp: clamp, hash: hash, vnoise: vnoise, mix: mix, rgba: rgba, parseColor: parseColor };
  function newCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  iso.newCanvas = newCanvas;
  var now = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { return Date.now(); };

  // ---------------------------------------------------------------- screen + setup
  /* iso.init(canvas, opts) -> iso
       opts.height 540 (logical screen height)   opts.minAspect 4/3   opts.maxAspect 21/9
       opts.dprCap 2   opts.fit 'window' (default) | 'parent' | false (you call iso.resize(cssW, cssH))
       opts.layout true: canvas is absolutely positioned and centred (letterboxed outside the aspect clamp)
       opts.background '#7fbf5a' fill outside the painted ground
     After init: iso.W, iso.H (logical px), iso.pixelScale (device px per logical px), iso.ctx, iso.canvas.
     iso.onResize = fn(W, H) is called after every resize. */
  iso.W = 960; iso.H = 540; iso.pixelScale = 1; iso.time = 0; iso.frame = 0;
  var opt = { height: 540, minAspect: 4 / 3, maxAspect: 21 / 9, dprCap: 2, fit: 'window', layout: true, background: '#79b957' };
  var ctx = null, canvas = null;
  iso.init = function (cv, o) {
    canvas = iso.canvas = cv;
    for (var k in o) if (o.hasOwnProperty(k)) opt[k] = o[k];
    ctx = iso.ctx = cv.getContext('2d', { alpha: false });
    if (opt.fit && typeof window !== 'undefined') {
      window.addEventListener('resize', function () { iso.resize(); });
      if (window.visualViewport) window.visualViewport.addEventListener('resize', function () { iso.resize(); });
    }
    iso.resize();
    processArtQueue();
    return iso;
  };
  iso.resize = function (cssW, cssH) {
    if (!canvas) return;
    if (cssW == null) {
      if (opt.fit === 'parent' && canvas.parentElement) { cssW = canvas.parentElement.clientWidth; cssH = canvas.parentElement.clientHeight; }
      else { cssW = window.innerWidth; cssH = window.innerHeight; }
    }
    var aspect = clamp(cssW / cssH, opt.minAspect, opt.maxAspect);
    var w = cssW, h = cssH;
    if (cssW / cssH > aspect) w = cssH * aspect; else h = cssW / aspect;
    var dpr = Math.min(opt.dprCap, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (opt.layout) {
      canvas.style.position = 'absolute';
      canvas.style.left = Math.round((cssW - w) / 2) + 'px'; canvas.style.top = Math.round((cssH - h) / 2) + 'px';
    }
    iso.cssW = w; iso.cssH = h; iso.cssLeft = (cssW - w) / 2; iso.cssTop = (cssH - h) / 2;
    iso.H = opt.height; iso.W = Math.round(opt.height * (w / h));
    var ps = bh / opt.height;
    if (Math.abs(ps - iso.pixelScale) > 1e-6) { iso.pixelScale = ps; invalidateCaches(); }
    if (iso.onResize) iso.onResize(iso.W, iso.H);
  };
  /* iso.setBackground(css) / iso.getBackground(): the fill outside the painted ground (terrain themes set it). */
  iso.setBackground = function (c) { if (c) opt.background = c; };
  iso.getBackground = function () { return opt.background; };
  /* iso.clientToLogical(clientX, clientY) -> {x, y} logical screen px (for pointer input). */
  iso.clientToLogical = function (cx, cy, out) {
    out = out || {};
    var r = canvas.getBoundingClientRect();
    out.x = (cx - r.left) / r.width * iso.W; out.y = (cy - r.top) / r.height * iso.H;
    return out;
  };

  // ---------------------------------------------------------------- camera + projection
  /* iso.cam = { x, y (world point at the screen centre), zoom, tx, ty, tzoom (targets),
                 smooth 6 (1/s), zoomSmooth 2.5, minZoom 0.55, maxZoom 1.3, bounds null | {x0,y0,x1,y1} }
     iso.camSnap(x, y, zoom)              jump at once
     iso.camTarget(x, y, zoom)            glide there (smoothed in beginFrame)
     iso.camFrame(points, opts)           frame one or two points ({x,y} or [x,y]); zooms out gently as
                                          they spread. opts { zoom: 1 (base), minZoom, marginX 150, marginY 120, lead: {x,y} }
     iso.camShake(amount 0..1)            adds trauma; shake decays in ~0.7 s; max 16 logical px
     iso.project(x,y,z,out)               world -> world-pixel (zoom 1, no camera)
     iso.toScreen(x,y,z,out)              world -> logical screen px
     iso.toWorld(sx,sy,out)               logical screen px -> world point on the ground (z = 0)
     iso.viewBounds(marginPx) -> {x0,y0,x1,y1} world AABB of what is on screen
     iso.onScreen(x,y,z,marginPx) -> bool
     iso.edgePoint(x,y,z,marginPx) -> {x,y,angle,inside} the point clamped to the screen edge (for arrows) */
  var cam = iso.cam = { x: 0, y: 0, zoom: 1, tx: 0, ty: 0, tzoom: 1, smooth: 6, zoomSmooth: 2.5, minZoom: 0.55, maxZoom: 1.3, bounds: null, trauma: 0, shakeX: 0, shakeY: 0 };
  var camOX = 0, camOY = 0, K = 1; // logical screen = worldpx * K + camO
  function updateCamOffsets() {
    K = cam.zoom;
    var cx = (cam.x - cam.y) * HW, cy = (cam.x + cam.y) * HH;
    var P = iso.pixelScale;
    camOX = Math.round((iso.W / 2 - cx * K + cam.shakeX) * P) / P;
    camOY = Math.round((iso.H / 2 - cy * K + cam.shakeY) * P) / P;
  }
  function clampCam(o) {
    var b = cam.bounds; if (!b) return;
    o.x = clamp(o.x, b.x0, b.x1); o.y = clamp(o.y, b.y0, b.y1);
  }
  iso.camSnap = function (x, y, z) {
    cam.x = cam.tx = x; cam.y = cam.ty = y; if (z != null) cam.zoom = cam.tzoom = z;
    var o = { x: cam.x, y: cam.y }; clampCam(o); cam.x = cam.tx = o.x; cam.y = cam.ty = o.y;
    updateCamOffsets();
  };
  iso.camTarget = function (x, y, z) { cam.tx = x; cam.ty = y; if (z != null) cam.tzoom = z; };
  iso.camFrame = function (pts, o) {
    o = o || {};
    var base = o.zoom || 1, mx = o.marginX != null ? o.marginX : 150, my = o.marginY != null ? o.marginY : 120;
    var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, n = 0;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i]; if (!p) continue;
      var px = p.x != null ? p.x : p[0], py = p.y != null ? p.y : p[1];
      var sx = (px - py) * HW, sy = (px + py) * HH;
      if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy; n++;
    }
    if (!n) return;
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 - 20;
    var zx = (iso.W - 2 * mx) / Math.max(1, x1 - x0), zy = (iso.H - 2 * my) / Math.max(1, y1 - y0);
    var z = clamp(Math.min(base, zx, zy), o.minZoom || cam.minZoom, base);
    cam.tx = (cx / HW + cy / HH) / 2; cam.ty = (cy / HH - cx / HW) / 2; cam.tzoom = z;
    if (o.lead) { cam.tx += o.lead.x || 0; cam.ty += o.lead.y || 0; }
  };
  iso.camShake = function (a) { cam.trauma = Math.min(1, cam.trauma + (a == null ? 0.4 : a)); };
  function camUpdate(dt) {
    var t = { x: cam.tx, y: cam.ty }; clampCam(t);
    var a = 1 - Math.exp(-dt * cam.smooth), b = 1 - Math.exp(-dt * cam.zoomSmooth);
    if (dt <= 0) a = b = 0;
    cam.x += (t.x - cam.x) * a; cam.y += (t.y - cam.y) * a;
    cam.zoom += (clamp(cam.tzoom, 0.1, 4) - cam.zoom) * b;
    cam.trauma = Math.max(0, cam.trauma - dt * 1.4);
    var s = cam.trauma * cam.trauma * 16, tt = iso.time;
    cam.shakeX = s * (vnoise(tt * 18, 0.5, 7) * 2 - 1);
    cam.shakeY = s * (vnoise(0.5, tt * 18, 9) * 2 - 1);
    updateCamOffsets();
  }
  iso.project = function (x, y, z, out) { out = out || {}; out.x = (x - y) * HW; out.y = (x + y) * HH - (z || 0) * ZH; return out; };
  iso.toScreen = function (x, y, z, out) {
    out = out || {};
    out.x = (x - y) * HW * K + camOX; out.y = ((x + y) * HH - (z || 0) * ZH) * K + camOY;
    return out;
  };
  iso.toWorld = function (sx, sy, out) {
    out = out || {};
    var px = (sx - camOX) / K, py = (sy - camOY) / K;
    out.x = (px / HW + py / HH) / 2; out.y = (py / HH - px / HW) / 2;
    return out;
  };
  iso.viewBounds = function (m) {
    m = m || 0;
    var a = iso.toWorld(-m, -m), b = iso.toWorld(iso.W + m, -m), c = iso.toWorld(-m, iso.H + m), d = iso.toWorld(iso.W + m, iso.H + m);
    return { x0: Math.min(a.x, b.x, c.x, d.x), x1: Math.max(a.x, b.x, c.x, d.x), y0: Math.min(a.y, b.y, c.y, d.y), y1: Math.max(a.y, b.y, c.y, d.y) };
  };
  iso.onScreen = function (x, y, z, m) {
    var p = iso.toScreen(x, y, z, tmpP); m = m || 0;
    return p.x >= -m && p.x <= iso.W + m && p.y >= -m && p.y <= iso.H + m;
  };
  iso.edgePoint = function (x, y, z, m) {
    m = m == null ? 36 : m;
    var p = iso.toScreen(x, y, z, {}), cx = iso.W / 2, cy = iso.H / 2, dx = p.x - cx, dy = p.y - cy;
    var inside = p.x >= m && p.x <= iso.W - m && p.y >= m && p.y <= iso.H - m;
    var ang = Math.atan2(dy, dx);
    if (!inside) {
      var sx = (iso.W / 2 - m) / Math.max(1e-6, Math.abs(dx)), sy = (iso.H / 2 - m) / Math.max(1e-6, Math.abs(dy)), s = Math.min(sx, sy);
      p.x = cx + dx * s; p.y = cy + dy * s;
    }
    return { x: p.x, y: p.y, angle: ang, inside: inside };
  };
  var tmpP = {};

  // =========================================================================
  // TERRAIN
  // =========================================================================
  /* iso.setTerrain(grid, styles)
       grid forms (all equivalent):
         { w, h, rows: ['ggp..', ...], legend: { g: 'grass', p: 'path', ... }, elev?: [...] }   rows[j][i]
         { w, h, tiles: [...w*h names or numbers], names?: [numbers -> names], elev?: [...w*h] }
         { w, h, get: function (i, j) -> name, elevAt?: function (i, j) -> 0..3 }
       elevation: from grid.elev / elevAt, otherwise from the style's `elev` (the 'cliff' kind is elev 1).
       styles: merged over iso.terrainStyles (per kind, per field). Unknown kinds fall back to 'grass'.
     iso.terrainStyles[kind] fields (all optional except base):
       base, light, dark       ground colours (light/dark drive the painted noise)
       prio                    blend order: a higher kind spills soft blobs over a lower neighbour
       lip                     shadow colour drawn under its blobs (a raised lip over lower ground)
       rim                     outline colour drawn round its blobs
       noise 1                 strength of painted value noise
       deco: [{ t: 'tuft'|'flower'|'pebble'|'dots'|'cobble'|'leaf'|'clover'|'crack', d: per-tile density, c: [colours] }]
       water: true             animated water (holes in the ground layer); deep, light, foam, glint colours
       bridge: true            plank bridge over water: plank, plankLight, plankDark, rail
       elev: n                 raised cliff block of n levels: top, topLight, side, sideDark, strata, edge colours;
                               height per level = style.height (default 26 px)
       mini                    minimap colour (defaults to base, or top for cliffs)
     iso.terrainOptions = { chunk: 256 (logical px), maxChunks: 40, pad: 10 (tiles painted beyond the map edge),
                            outsideDim: 0.22, buildBudget: 3 (prefetched chunks per frame), maxRes: 2.5 (chunk px per logical px),
                            lowResBelow: 0.45 (zoom under which chunks are cached at half resolution, e.g. the whole-map view) }
     iso.invalidateTerrain()  drop every cached chunk (after editing styles or the grid in place). */
  iso.terrainStyles = {
    deep:   { water: true, prio: -3, base: '#2f8fd0', light: '#4fb0e4', deep: '#2a7fc0', glint: '#d8f6ff', mini: '#3592cf' },
    water:  { water: true, prio: -2, base: '#4cb8e6', light: '#8fe0f5', deep: '#3aa2da', foam: '#ffffff', glint: '#ecfcff', mini: '#5cc0ea' },
    sand:   { prio: 1, base: '#f0d896', light: '#f9e8b8', dark: '#dcbf7c', lip: 'rgba(120,90,40,0.22)', noise: 0.8,
              deco: [{ t: 'dots', d: 0.9, c: ['#d9b874', '#fff1cc'] }, { t: 'pebble', d: 0.15, c: ['#cdb08a', '#b89870'] }] },
    path:   { prio: 2, base: '#e2bd84', light: '#efd29f', dark: '#c99e68', noise: 0.9,
              deco: [{ t: 'pebble', d: 0.7, c: ['#c49a6a', '#d8b585', '#b48b5c'] }, { t: 'dots', d: 0.5, c: ['#c9a06b'] }] },
    stone:  { prio: 3, base: '#d8ccb6', light: '#ebe2d0', dark: '#bcae95', rim: '#a89a80', noise: 0.5,
              deco: [{ t: 'cobble', d: 1, c: ['#b5a68c', '#efe7d8'] }] },
    forest: { prio: 4, base: '#5ea84a', light: '#73bb58', dark: '#4a9140', lip: 'rgba(40,70,20,0.3)', noise: 1.1,
              deco: [{ t: 'tuft', d: 1.4, c: ['#3f8436', '#7cc35d'] }, { t: 'leaf', d: 0.35, c: ['#8bbf4a', '#c9a443', '#4f9a3e'] }] },
    grass:  { prio: 5, base: '#86c95a', light: '#9fd96c', dark: '#6db349', lip: 'rgba(70,60,20,0.28)', noise: 1,
              deco: [{ t: 'tuft', d: 1.0, c: ['#5fa443', '#b2e27c'] }, { t: 'flower', d: 0.14, c: ['#ffffff', '#ffe066', '#ff9ec4'] }, { t: 'clover', d: 0.2, c: ['#74bd52'] }] },
    meadow: { prio: 6, base: '#9dd462', light: '#b7e27c', dark: '#84c04e', lip: 'rgba(70,60,20,0.22)', noise: 1,
              deco: [{ t: 'tuft', d: 0.7, c: ['#6fb24a', '#c4ea88'] }, { t: 'flower', d: 1.1, c: ['#ffffff', '#ffd23f', '#ff8fb8', '#b99cff', '#ff7a5c'] }] },
    cliff:  { prio: 5, elev: 1, base: '#86c95a', light: '#9fd96c', dark: '#6db349', top: '#94d063', topLight: '#b4e386',
              side: '#c99a66', sideDark: '#a87a4c', strata: '#8c6240', edge: '#5b3b22', height: 26, mini: '#a9cf7a',
              deco: [{ t: 'tuft', d: 0.6, c: ['#6db349', '#b2e27c'] }] },
    bridge: { bridge: true, prio: 9, base: '#c98d54', plank: '#c98d54', plankLight: '#e2ab6e', plankDark: '#9b6437', rail: '#77492a', mini: '#c08a55' }
  };
  iso.terrainOptions = { chunk: 256, maxChunks: 40, pad: 10, outsideDim: 0.22, buildBudget: 3, maxRes: 2.5, lowResBelow: 0.45 };

  var T = iso.terrain = { w: 0, h: 0, ready: false, styles: null, list: [], kind: null, elev: null, chunks: new Map(), cliffTiles: [], cliffCache: new Map(), shore: [], version: 0 };
  function normStyle(name, s) {
    var o = {}; for (var k in s) o[k] = s[k];
    o.name = name;
    o.light = o.light || mix(o.base, '#ffffff', 0.18); o.dark = o.dark || mix(o.base, '#000000', 0.15);
    if (o.prio == null) o.prio = 5;
    if (o.noise == null) o.noise = 1;
    o.deco = o.deco || [];
    o.hole = !!(o.water || o.bridge);
    o.eprio = o.hole ? -10 : o.prio; // priority used for blob spilling (bridges count as water)
    return o;
  }
  iso.setTerrain = function (grid, styles) {
    var st = {}, k;
    for (k in iso.terrainStyles) st[k] = iso.terrainStyles[k];
    if (styles) for (k in styles) {
      var m = {}, base = st[k] || {}, add = styles[k], f;
      for (f in base) m[f] = base[f];
      for (f in add) m[f] = add[f];
      st[k] = m;
    }
    T.styles = {}; T.list = [];
    for (k in st) { T.styles[k] = normStyle(k, st[k]); T.styles[k].idx = T.list.length; T.list.push(T.styles[k]); }
    var w = grid.w || (grid.rows && grid.rows[0].length), h = grid.h || (grid.rows && grid.rows.length);
    T.w = w; T.h = h;
    T.kind = new Int16Array(w * h); T.elev = new Uint8Array(w * h);
    var grassIdx = T.styles.grass ? T.styles.grass.idx : 0;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var name;
      if (grid.get) name = grid.get(i, j);
      else if (grid.rows) { var ch = grid.rows[j][i]; name = grid.legend ? grid.legend[ch] : ch; }
      else { name = grid.tiles[j * w + i]; if (typeof name === 'number' && grid.names) name = grid.names[name]; }
      var s = T.styles[name];
      var idx = s ? s.idx : grassIdx;
      T.kind[j * w + i] = idx;
      var e = grid.elevAt ? grid.elevAt(i, j) : grid.elev ? grid.elev[j * w + i] : (T.list[idx].elev || 0);
      T.elev[j * w + i] = e | 0;
    }
    T.version++;
    precomputeTerrain();
    iso.invalidateTerrain();
    T.ready = true;
  };
  function kindAt(i, j) { // style object, clamped outside the map
    i = i < 0 ? 0 : i >= T.w ? T.w - 1 : i; j = j < 0 ? 0 : j >= T.h ? T.h - 1 : j;
    return T.list[T.kind[j * T.w + i]];
  }
  function elevAt(i, j) { if (i < 0 || j < 0 || i >= T.w || j >= T.h) return 0; return T.elev[j * T.w + i]; }
  iso.terrainKindAt = function (i, j) { return kindAt(Math.floor(i), Math.floor(j)).name; };
  iso.terrainElevAt = function (i, j) { return elevAt(Math.floor(i), Math.floor(j)); };

  // blobs of a tile: [wx, wy, r] x 3 (deterministic)
  function tileBlobs(i, j, out) {
    var cx = i + 0.5 + (hash(i, j, 2) - 0.5) * 0.22, cy = j + 0.5 + (hash(i, j, 3) - 0.5) * 0.22;
    out[0] = cx; out[1] = cy; out[2] = 0.64 + 0.16 * hash(i, j, 1);
    var a = hash(i, j, 4) * TAU, d = 0.34 + 0.16 * hash(i, j, 5);
    out[3] = i + 0.5 + Math.cos(a) * d; out[4] = j + 0.5 + Math.sin(a) * d; out[5] = 0.2 + 0.12 * hash(i, j, 6);
    a += 2.1 + hash(i, j, 7);
    out[6] = i + 0.5 + Math.cos(a) * d; out[7] = j + 0.5 + Math.sin(a) * d; out[8] = 0.18 + 0.12 * hash(i, j, 8);
    return out;
  }
  var blobTmp = new Array(9);
  function isEdge(i, j, p) {
    for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      if (kindAt(i + di, j + dj).eprio < p) return true;
    }
    return false;
  }
  function isWaterish(i, j) { return kindAt(i, j).hole; }
  function precomputeTerrain() {
    var pad = iso.terrainOptions.pad;
    T.cliffTiles = []; T.shore = [];
    for (var j = -pad; j < T.h + pad; j++) for (var i = -pad; i < T.w + pad; i++) {
      var s = kindAt(i, j);
      if (!s.hole) {
        var nearWater = false;
        for (var dj = -1; dj <= 1 && !nearWater; dj++) for (var di = -1; di <= 1; di++) if ((di || dj) && isWaterish(i + di, j + dj)) { nearWater = true; break; }
        if (nearWater) { var b = tileBlobs(i, j, new Array(9)); T.shore.push({ i: i, j: j, b: b }); }
      }
      var e = elevAt(i, j);
      if (e > 0) {
        if (elevAt(i + 1, j) < e || elevAt(i, j + 1) < e || elevAt(i - 1, j) < e || elevAt(i, j - 1) < e || elevAt(i + 1, j + 1) < e)
          T.cliffTiles.push({ i: i, j: j, e: e });
      }
    }
  }
  function invalidateCaches() {
    if (!T) return;
    T.chunks.clear(); T.cliffCache.clear();
    for (var id in ART) { var list = ART[id]; for (var q = 0; q < list.length; q++) list[q].mips = null; }
  }
  iso.invalidateTerrain = function () { T.chunks.clear(); T.cliffCache.clear(); };

  // -- painting helpers (world-pixel coordinates: px = (x-y)*40, py = (x+y)*20)
  function wpx(x, y) { return (x - y) * HW; }
  function wpy(x, y) { return (x + y) * HH; }
  function ellW(c, x, y, r) { c.moveTo(wpx(x, y) + r * HW * SQ2, wpy(x, y)); c.ellipse(wpx(x, y), wpy(x, y), r * HW * SQ2, r * HH * SQ2, 0, 0, TAU); }
  function diamond(c, i, j, grow, lift) {
    var g = grow || 0, l = lift || 0;
    c.moveTo(wpx(i, j), wpy(i, j) - g - l);
    c.lineTo(wpx(i + 1, j) + g * 2, wpy(i + 1, j) - l);
    c.lineTo(wpx(i + 1, j + 1), wpy(i + 1, j + 1) + g - l);
    c.lineTo(wpx(i, j + 1) - g * 2, wpy(i, j + 1) - l);
    c.closePath();
  }

  function paintGround(c, i0, j0, i1, j1, holes) {
    // 1) per kind in priority order: lip shadow, rim, fills, blobs
    var kinds = T.list.slice().filter(function (s) { return !s.hole; }).sort(function (a, b) { return a.prio - b.prio || (a.name < b.name ? -1 : 1); });
    var i, j, s, kk;
    var edgeTiles = [], interior = [];
    for (kk = 0; kk < kinds.length; kk++) {
      s = kinds[kk]; edgeTiles.length = 0; interior.length = 0;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        if (kindAt(i, j) !== s) continue;
        if (isEdge(i, j, s.eprio)) edgeTiles.push(i, j); else interior.push(i, j);
      }
      if (!edgeTiles.length && !interior.length) continue;
      var q;
      if (s.lip && edgeTiles.length) {
        c.fillStyle = s.lip; c.beginPath();
        for (q = 0; q < edgeTiles.length; q += 2) { tileBlobs(edgeTiles[q], edgeTiles[q + 1], blobTmp); for (var b = 0; b < 9; b += 3) ellW(c, blobTmp[b] + 0.05, blobTmp[b + 1] + 0.05, blobTmp[b + 2] + 0.02); }
        c.fill();
      }
      if (s.rim && edgeTiles.length) {
        c.fillStyle = s.rim; c.beginPath();
        for (q = 0; q < edgeTiles.length; q += 2) { tileBlobs(edgeTiles[q], edgeTiles[q + 1], blobTmp); for (b = 0; b < 9; b += 3) ellW(c, blobTmp[b], blobTmp[b + 1], blobTmp[b + 2] + 0.06); }
        c.fill();
      }
      c.fillStyle = s.base; c.beginPath();
      for (q = 0; q < interior.length; q += 2) diamond(c, interior[q], interior[q + 1], 0.8);
      for (q = 0; q < edgeTiles.length; q += 2) {
        tileBlobs(edgeTiles[q], edgeTiles[q + 1], blobTmp);
        for (b = 0; b < 9; b += 3) ellW(c, blobTmp[b], blobTmp[b + 1], blobTmp[b + 2]);
        diamond(c, edgeTiles[q], edgeTiles[q + 1], -1.5);
      }
      c.fill();
    }
    // 2) painted noise + decorations, only on painted ground
    c.globalCompositeOperation = 'source-atop';
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      s = kindAt(i, j); if (s.hole) continue;
      paintNoise(c, i, j, s);
    }
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      s = kindAt(i, j); if (s.hole || !s.deco.length || elevAt(i, j) > 0) continue;
      paintDeco(c, i, j, s, 0);
    }
    c.globalCompositeOperation = 'source-over';
    // 3) bridges
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) { s = kindAt(i, j); if (s.bridge) paintBridge(c, i, j, s); }
    // 4) soft contact shadow at cliff bases, then cliff blocks back to front
    var cl = [];
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) if (elevAt(i, j) > 0) cl.push(i, j);
    if (cl.length) {
      c.fillStyle = 'rgba(40,30,10,0.16)'; c.beginPath();
      for (var q2 = 0; q2 < cl.length; q2 += 2) ellW(c, cl[q2] + 0.62, cl[q2 + 1] + 0.62, 0.7);
      c.fill();
      var order = []; for (q2 = 0; q2 < cl.length; q2 += 2) order.push([cl[q2], cl[q2 + 1]]);
      order.sort(function (a, b) { return (a[0] + a[1]) - (b[0] + b[1]) || elevAt(a[0], a[1]) - elevAt(b[0], b[1]); });
      for (q2 = 0; q2 < order.length; q2++) paintCliff(c, order[q2][0], order[q2][1]);
    }
    // 5) dim outside the playable map
    var dim = iso.terrainOptions.outsideDim;
    if (dim > 0) {
      c.fillStyle = 'rgba(30,50,40,' + (dim * 0.55) + ')'; c.beginPath();
      var any = false;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        if (i >= 0 && j >= 0 && i < T.w && j < T.h) continue;
        var dd = Math.max(i < 0 ? -i : i >= T.w ? i - T.w + 1 : 0, j < 0 ? -j : j >= T.h ? j - T.h + 1 : 0);
        ellW(c, i + 0.5 + (hash(i, j, 40) - 0.5) * 0.3, j + 0.5 + (hash(i, j, 41) - 0.5) * 0.3, dd <= 1 ? 0.55 : 0.85); any = true;
      }
      if (any) c.fill();
    }
  }
  function paintNoise(c, i, j, s) {
    var amt = s.noise; if (!amt) return;
    var n = vnoise(i * 0.23, j * 0.23, 11);
    var cx = i + 0.5, cy = j + 0.5;
    c.globalAlpha = 0.16 * amt * Math.abs(n - 0.5) * 2;
    c.fillStyle = n > 0.5 ? s.light : s.dark;
    c.beginPath(); ellW(c, cx + (hash(i, j, 12) - 0.5) * 0.4, cy + (hash(i, j, 13) - 0.5) * 0.4, 0.75); c.fill();
    for (var k = 0; k < 3; k++) {
      var h1 = hash(i, j, 20 + k);
      c.globalAlpha = (0.05 + 0.07 * hash(i, j, 30 + k)) * amt;
      c.fillStyle = h1 > 0.5 ? s.light : s.dark;
      c.beginPath(); ellW(c, i + hash(i, j, 50 + k), j + hash(i, j, 60 + k), 0.12 + 0.22 * hash(i, j, 70 + k)); c.fill();
    }
    c.globalAlpha = 1;
  }
  function paintDeco(c, i, j, s, lift) {
    for (var d = 0; d < s.deco.length; d++) {
      var dc = s.deco[d], dens = dc.d || 0.5, cols = dc.c || ['#ffffff'];
      var n = Math.floor(dens) + (hash(i, j, 100 + d) < dens % 1 ? 1 : 0);
      if (dc.t === 'cobble') { paintCobble(c, i, j, cols, lift); continue; }
      for (var k = 0; k < n; k++) {
        var u = hash(i, j, 200 + d * 16 + k), v = hash(i, j, 300 + d * 16 + k), w = hash(i, j, 400 + d * 16 + k);
        var x = wpx(i + 0.12 + u * 0.76, j + 0.12 + v * 0.76), y = wpy(i + 0.12 + u * 0.76, j + 0.12 + v * 0.76) - lift;
        var col = cols[Math.floor(w * cols.length) % cols.length];
        switch (dc.t) {
          case 'tuft':
            c.strokeStyle = col; c.lineWidth = 1.6; c.lineCap = 'round'; c.beginPath();
            var sc = 0.8 + w * 0.6;
            c.moveTo(x - 3 * sc, y - 4 * sc); c.quadraticCurveTo(x - 1, y - 1, x, y);
            c.moveTo(x, y - 6 * sc); c.lineTo(x + 0.3, y);
            c.moveTo(x + 3.5 * sc, y - 4.5 * sc); c.quadraticCurveTo(x + 1, y - 1, x + 0.6, y);
            c.stroke();
            break;
          case 'flower':
            c.fillStyle = col;
            for (var p = 0; p < 5; p++) { var a = p / 5 * TAU + w; c.beginPath(); c.ellipse(x + Math.cos(a) * 2, y + Math.sin(a) * 1.3, 1.6, 1.2, 0, 0, TAU); c.fill(); }
            c.fillStyle = col === '#ffe066' || col === '#ffd23f' ? '#e0752d' : '#ffd23f';
            c.beginPath(); c.arc(x, y, 1.1, 0, TAU); c.fill();
            break;
          case 'pebble':
            var r = 1.6 + w * 2.2;
            c.fillStyle = 'rgba(70,50,30,0.25)'; c.beginPath(); c.ellipse(x + 0.6, y + 0.8, r, r * 0.6, 0, 0, TAU); c.fill();
            c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r, r * 0.62, 0, 0, TAU); c.fill();
            c.fillStyle = 'rgba(255,255,255,0.35)'; c.beginPath(); c.ellipse(x - r * 0.3, y - r * 0.22, r * 0.4, r * 0.22, 0, 0, TAU); c.fill();
            break;
          case 'dots':
            c.fillStyle = col; c.globalAlpha = 0.7;
            c.beginPath(); c.arc(x, y, 0.9 + w * 0.8, 0, TAU); c.arc(x + 5, y + 1.5, 0.7, 0, TAU); c.fill(); c.globalAlpha = 1;
            break;
          case 'leaf':
            c.fillStyle = col; c.save(); c.translate(x, y); c.rotate(w * TAU); c.scale(1, 0.55);
            c.beginPath(); c.ellipse(0, 0, 3.4, 1.7, 0, 0, TAU); c.fill(); c.restore();
            break;
          case 'clover':
            c.fillStyle = col;
            c.beginPath(); c.arc(x - 1.4, y, 1.5, 0, TAU); c.arc(x + 1.4, y, 1.5, 0, TAU); c.arc(x, y - 1.3, 1.5, 0, TAU); c.fill();
            break;
          case 'crack':
            c.strokeStyle = col; c.lineWidth = 1; c.beginPath(); c.moveTo(x - 5, y - 1); c.lineTo(x - 1, y + 1); c.lineTo(x + 2, y - 1); c.lineTo(x + 6, y + 1); c.stroke();
            break;
        }
      }
    }
  }
  function paintCobble(c, i, j, cols, lift) {
    c.lineWidth = 1.2; c.lineJoin = 'round';
    for (var a = 0; a < 2; a++) for (var b = 0; b < 2; b++) {
      var x0 = i + a * 0.5 + 0.04, y0 = j + b * 0.5 + 0.04, s = 0.42;
      var jx = (hash(i * 2 + a, j * 2 + b, 90) - 0.5) * 0.05;
      c.beginPath();
      c.moveTo(wpx(x0 + jx, y0), wpy(x0 + jx, y0) - lift);
      c.lineTo(wpx(x0 + s, y0), wpy(x0 + s, y0) - lift);
      c.lineTo(wpx(x0 + s, y0 + s + jx), wpy(x0 + s, y0 + s + jx) - lift);
      c.lineTo(wpx(x0, y0 + s), wpy(x0, y0 + s) - lift);
      c.closePath();
      c.strokeStyle = cols[0]; c.stroke();
      c.fillStyle = rgba(cols[1] || '#ffffff', 0.18 + 0.15 * hash(i * 2 + a, j * 2 + b, 91)); c.fill();
    }
  }
  function paintBridge(c, i, j, s) {
    var alongX = !isWaterish(i - 1, j) || kindAt(i - 1, j).bridge || !isWaterish(i + 1, j) || kindAt(i + 1, j).bridge;
    var alongY = !isWaterish(i, j - 1) || kindAt(i, j - 1).bridge || !isWaterish(i, j + 1) || kindAt(i, j + 1).bridge;
    if (alongX && alongY) alongX = kindAt(i - 1, j).bridge || kindAt(i + 1, j).bridge || !(kindAt(i, j - 1).bridge || kindAt(i, j + 1).bridge);
    function P(u, v) { return alongX ? [wpx(i + u, j + v), wpy(i + u, j + v)] : [wpx(i + v, j + u), wpy(i + v, j + u)]; }
    function quad(u0, v0, u1, v1) { var a = P(u0, v0), b = P(u1, v0), cc = P(u1, v1), d = P(u0, v1); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(cc[0], cc[1]); c.lineTo(d[0], d[1]); c.closePath(); }
    var v0 = 0.14, v1 = 0.86, n = 6;
    c.fillStyle = s.plankDark; c.beginPath(); quad(-0.02, v0 - 0.02, 1.02, v1 + 0.05); c.fill();
    for (var k = 0; k < n; k++) {
      var u0 = k / n + 0.008, u1 = (k + 1) / n - 0.008, jit = (hash(i * 7 + k, j, 77) - 0.5) * 0.04;
      c.fillStyle = hash(i * 7 + k, j, 78) > 0.5 ? s.plank : mix(s.plank, s.plankLight, 0.45);
      c.beginPath(); quad(u0, v0 + jit, u1, v1 + jit); c.fill();
      c.fillStyle = 'rgba(255,240,210,0.25)'; c.beginPath(); quad(u0, v0 + jit, u1, v0 + jit + 0.06); c.fill();
    }
    // rails and posts
    c.strokeStyle = s.rail; c.lineWidth = 3; c.lineCap = 'round';
    for (var side = 0; side < 2; side++) {
      var v = side ? v1 + 0.02 : v0 - 0.01;
      var a = P(0, v), b = P(1, v);
      c.beginPath(); c.moveTo(a[0], a[1] - 9); c.lineTo(b[0], b[1] - 9); c.stroke();
      for (var pp = 0; pp < 2; pp++) {
        var q = P(pp ? 0.82 : 0.18, v);
        c.fillStyle = s.rail; c.fillRect(q[0] - 2, q[1] - 11, 4, 12);
        c.fillStyle = s.plankLight; c.fillRect(q[0] - 2, q[1] - 12, 4, 2);
      }
    }
  }
  function cliffH(i, j) { var s = kindAt(i, j); return (s.height || 26); }
  function paintCliff(c, i, j) {
    var e = elevAt(i, j); if (e <= 0) return;
    var s = kindAt(i, j), H = cliffH(i, j), lift = e * H;
    var top = s.top || s.base, topL = s.topLight || mix(top, '#ffffff', 0.25), side = s.side || '#c99a66', sideD = s.sideDark || '#a87a4c', edge = s.edge || '#5b3b22';
    // faces toward lower front neighbours: +y face (lower-left), +x face (lower-right)
    var eL = elevAt(i, j + 1), eR = elevAt(i + 1, j);
    if (eL < e) {
      var dh = (e - eL) * H;
      var ax = wpx(i, j + 1), ay = wpy(i, j + 1) - lift, bx = wpx(i + 1, j + 1), by = wpy(i + 1, j + 1) - lift;
      c.fillStyle = side; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.lineTo(bx, by + dh); c.lineTo(ax, ay + dh); c.closePath(); c.fill();
      c.strokeStyle = s.strata || edge; c.globalAlpha = 0.35; c.lineWidth = 1.2;
      for (var k = 1; k < 3; k++) { var f = k / 3 + (hash(i, j, 500 + k) - 0.5) * 0.12; c.beginPath(); c.moveTo(ax + 3, ay + dh * f); c.lineTo(bx - 3, by + dh * f + (hash(i, j, 510 + k) - 0.5) * 4); c.stroke(); }
      c.globalAlpha = 0.2; c.fillStyle = '#3b2614'; c.beginPath(); c.moveTo(ax, ay + dh * 0.62); c.lineTo(bx, by + dh * 0.62); c.lineTo(bx, by + dh); c.lineTo(ax, ay + dh); c.closePath(); c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = edge; c.lineWidth = 2; c.beginPath(); c.moveTo(ax, ay + dh); c.lineTo(bx, by + dh); c.stroke();
    }
    if (eR < e) {
      var dh2 = (e - eR) * H;
      var cx = wpx(i + 1, j), cy = wpy(i + 1, j) - lift, dx = wpx(i + 1, j + 1), dy = wpy(i + 1, j + 1) - lift;
      c.fillStyle = sideD; c.beginPath(); c.moveTo(cx, cy); c.lineTo(dx, dy); c.lineTo(dx, dy + dh2); c.lineTo(cx, cy + dh2); c.closePath(); c.fill();
      c.strokeStyle = s.strata || edge; c.globalAlpha = 0.35; c.lineWidth = 1.2;
      for (k = 1; k < 3; k++) { f = k / 3 + (hash(i, j, 520 + k) - 0.5) * 0.12; c.beginPath(); c.moveTo(cx + 3, cy + dh2 * f); c.lineTo(dx - 3, dy + dh2 * f + (hash(i, j, 530 + k) - 0.5) * 4); c.stroke(); }
      c.globalAlpha = 0.25; c.fillStyle = '#2e1d0f'; c.beginPath(); c.moveTo(cx, cy + dh2 * 0.62); c.lineTo(dx, dy + dh2 * 0.62); c.lineTo(dx, dy + dh2); c.lineTo(cx, cy + dh2); c.closePath(); c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = edge; c.lineWidth = 2; c.beginPath(); c.moveTo(cx, cy + dh2); c.lineTo(dx, dy + dh2); c.stroke();
    }
    if (eL < e && eR < e) { c.strokeStyle = 'rgba(60,35,15,0.5)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(wpx(i + 1, j + 1), wpy(i + 1, j + 1) - lift); c.lineTo(wpx(i + 1, j + 1), wpy(i + 1, j + 1) - lift + Math.min(e - eL, e - eR) * H); c.stroke(); }
    // lit top
    c.fillStyle = top; c.beginPath(); diamond(c, i, j, 0.6, lift); c.fill();
    var n = vnoise(i * 0.3, j * 0.3, 12);
    c.save(); c.beginPath(); diamond(c, i, j, 0.6, lift); c.clip();
    c.globalAlpha = 0.18; c.fillStyle = n > 0.5 ? topL : mix(top, '#000000', 0.12);
    c.beginPath(); c.ellipse(wpx(i + 0.5, j + 0.5), wpy(i + 0.5, j + 0.5) - lift, 30, 15, 0, 0, TAU); c.fill();
    c.globalAlpha = 1;
    paintDeco(c, i, j, s, lift);
    c.restore();
    // rim: soft highlight on back edges; dark outline on front edges with grass lumps overhanging it
    var eB1 = elevAt(i - 1, j), eB2 = elevAt(i, j - 1);
    c.strokeStyle = topL; c.lineWidth = 4; c.lineCap = 'round'; c.globalAlpha = 0.45;
    if (eB1 < e) { c.beginPath(); c.moveTo(wpx(i, j + 1), wpy(i, j + 1) - lift + 2.5); c.lineTo(wpx(i, j), wpy(i, j) - lift + 2.5); c.stroke(); }
    if (eB2 < e) { c.beginPath(); c.moveTo(wpx(i, j), wpy(i, j) - lift + 2.5); c.lineTo(wpx(i + 1, j), wpy(i + 1, j) - lift + 2.5); c.stroke(); }
    c.globalAlpha = 1;
    c.strokeStyle = edge; c.lineWidth = 2.2; c.lineJoin = 'round';
    c.beginPath();
    if (eL < e) { c.moveTo(wpx(i, j + 1), wpy(i, j + 1) - lift); c.lineTo(wpx(i + 1, j + 1), wpy(i + 1, j + 1) - lift); }
    if (eR < e) { c.moveTo(wpx(i + 1, j + 1), wpy(i + 1, j + 1) - lift); c.lineTo(wpx(i + 1, j), wpy(i + 1, j) - lift); }
    c.stroke();
    for (var fs = 0; fs < 2; fs++) {
      if (fs === 0 && !(eL < e)) continue; if (fs === 1 && !(eR < e)) continue;
      var nb = 1 + (hash(i, j, 620 + fs) < 0.6 ? 1 : 0);
      for (var b = 0; b < nb; b++) {
        if (hash(i, j, 630 + fs * 4 + b) < 0.25) continue;
        var u = (b + 0.5) / nb + (hash(i, j, 600 + fs * 4 + b) - 0.5) * 0.3;
        var wx = fs === 0 ? i + u : i + 1, wy = fs === 0 ? j + 1 : j + u;
        var lx = wpx(wx, wy), ly = wpy(wx, wy) - lift, rx = 9 + hash(i, j, 610 + fs * 4 + b) * 8, ry = 3 + hash(i, j, 640 + b) * 2.5;
        c.fillStyle = top; c.beginPath(); c.ellipse(lx, ly - 1, rx, ry + 1, fs ? -0.46 : 0.46, 0, TAU); c.fill();
        c.strokeStyle = edge; c.lineWidth = 2; c.beginPath(); c.ellipse(lx, ly - 1, rx, ry + 1, fs ? -0.46 : 0.46, 0.15, Math.PI - 0.15); c.stroke();
      }
    }
  }

  function paintWater(c, i0, j0, i1, j1) {
    var i, j, s, any = false;
    // base fills, deep first, shallow water spilling over deep with blobs
    var ws = T.list.filter(function (s) { return s.water; }).sort(function (a, b) { return a.prio - b.prio; });
    var bridgeUnder = T.styles.water || ws[0];
    for (var w = 0; w < ws.length; w++) {
      s = ws[w]; c.fillStyle = s.base; c.beginPath();
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        var k = kindAt(i, j);
        if (k === s || (k.bridge && s === bridgeUnder)) {
          diamond(c, i, j, 1); any = true;
          var lowerNb = false;
          for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) { var nk = kindAt(i + di, j + dj); if (nk.water && nk.prio < s.prio) lowerNb = true; }
          if (lowerNb) { tileBlobs(i, j, blobTmp); for (var b = 0; b < 9; b += 3) ellW(c, blobTmp[b], blobTmp[b + 1], blobTmp[b + 2]); }
        }
      }
      c.fill();
    }
    if (!any) return false;
    // depth tint + soft swirls
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      s = kindAt(i, j); if (!s.water && !s.bridge) continue;
      if (s.bridge) s = bridgeUnder;
      var n = vnoise(i * 0.3, j * 0.3, 14);
      c.globalAlpha = 0.18; c.fillStyle = n > 0.5 ? (s.light || '#9fe3f7') : (s.deep || s.base);
      c.beginPath(); ellW(c, i + 0.5, j + 0.5, 0.6); c.fill();
    }
    c.globalAlpha = 1;
    // shallow band hugging the shore
    var sw = T.styles.water || ws[0];
    var x0 = i0 - 1, x1 = i1 + 1, y0 = j0 - 1, y1 = j1 + 1;
    var bands = [[0.42, 0.22], [0.26, 0.35]];
    for (var bd = 0; bd < bands.length; bd++) {
      c.globalAlpha = bands[bd][1]; c.fillStyle = sw.light || '#9fe3f7'; c.beginPath();
      for (var q = 0; q < T.shore.length; q++) {
        var sh = T.shore[q]; if (sh.i < x0 || sh.i > x1 || sh.j < y0 || sh.j > y1) continue;
        for (b = 0; b < 9; b += 3) ellW(c, sh.b[b], sh.b[b + 1], sh.b[b + 2] + bands[bd][0]);
      }
      c.fill();
    }
    c.globalAlpha = 1;
    // bridge shadows on the water
    c.fillStyle = 'rgba(10,40,70,0.25)'; c.beginPath();
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) if (kindAt(i, j).bridge) diamond(c, i + 0.08, j + 0.08, -2);
    c.fill();
    return true;
  }

  // -- chunks
  function chunkTileRange(px0, py0, S, out) {
    // world coords of the rect corners
    var xs = [], ys = [];
    var cs = [[px0, py0], [px0 + S, py0], [px0, py0 + S], [px0 + S, py0 + S]];
    for (var q = 0; q < 4; q++) { var sx = cs[q][0], sy = cs[q][1]; xs.push((sx / HW + sy / HH) / 2); ys.push((sy / HH - sx / HW) / 2); }
    var m = 2, mDown = 4, pad = iso.terrainOptions.pad;
    out.i0 = Math.max(-pad, Math.floor(Math.min.apply(null, xs)) - m);
    out.i1 = Math.min(T.w + pad - 1, Math.ceil(Math.max.apply(null, xs)) + mDown);
    out.j0 = Math.max(-pad, Math.floor(Math.min.apply(null, ys)) - m);
    out.j1 = Math.min(T.h + pad - 1, Math.ceil(Math.max.apply(null, ys)) + mDown);
    return out.i0 <= out.i1 && out.j0 <= out.j1;
  }
  function buildChunk(cx, cy, res) {
    var S = iso.terrainOptions.chunk, px0 = cx * S, py0 = cy * S;
    var r = {}, ch = { cx: cx, cy: cy, res: res, ground: null, water: null, empty: false, used: 0 }, t0 = now();
    if (!chunkTileRange(px0, py0, S, r)) { ch.empty = true; return ch; }
    var size = Math.ceil(S * res);
    var g = newCanvas(size, size), gc = g.getContext('2d');
    gc.setTransform(res, 0, 0, res, -px0 * res, -py0 * res);
    var wv = newCanvas(size, size), wc = wv.getContext('2d');
    wc.setTransform(res, 0, 0, res, -px0 * res, -py0 * res);
    var hasWater = paintWater(wc, r.i0, r.j0, r.i1, r.j1);
    paintGround(gc, r.i0, r.j0, r.i1, r.j1);
    ch.ground = g; ch.water = hasWater ? wv : null;
    iso.stats.chunksBuilt++; iso.stats.buildMs += now() - t0;
    return ch;
  }
  function cliffSprite(i, j, res) {
    var key = i + ',' + j + ',' + res;
    var cs = T.cliffCache.get(key); if (cs) return cs;
    var e = elevAt(i, j), H = cliffH(i, j);
    var x0 = wpx(i, j + 1) - 14, x1 = wpx(i + 1, j) + 14, y0 = wpy(i, j) - e * H - 8, y1 = wpy(i + 1, j + 1) + 6;
    var cv = newCanvas((x1 - x0) * res, (y1 - y0) * res), c = cv.getContext('2d');
    c.setTransform(res, 0, 0, res, -x0 * res, -y0 * res);
    paintCliff(c, i, j);
    cs = { cv: cv, x0: x0, y0: y0, w: x1 - x0, h: y1 - y0 };
    T.cliffCache.set(key, cs);
    return cs;
  }

  function drawTerrain() {
    if (!T.ready) return;
    var S = iso.terrainOptions.chunk, P = iso.pixelScale;
    var TO = iso.terrainOptions;
    var tier = K < TO.lowResBelow ? 0.5 : 1, res = Math.min(P, TO.maxRes) * tier * (K > 1.15 ? Math.min(1.5, K) : 1);
    // visible chunk range in world-pixel coordinates
    var wx0 = (0 - camOX) / K, wy0 = (0 - camOY) / K, wx1 = (iso.W - camOX) / K, wy1 = (iso.H - camOY) / K;
    var c0 = Math.floor(wx0 / S), c1 = Math.floor(wx1 / S), r0 = Math.floor(wy0 / S), r1 = Math.floor(wy1 / S);
    var vis = [], cx, cy, key, ch, built = 0;
    iso.frameSerial = (iso.frameSerial || 0) + 1;
    for (cy = r0; cy <= r1; cy++) for (cx = c0; cx <= c1; cx++) {
      key = cx + ',' + cy + ',' + res;
      ch = T.chunks.get(key);
      if (!ch) { ch = buildChunk(cx, cy, res); T.chunks.set(key, ch); built++; }
      ch.used = iso.frameSerial;
      vis.push(ch);
    }
    // prefetch one ring around the view within the budget
    var budget = iso.terrainOptions.buildBudget - built;
    for (cy = r0 - 1; cy <= r1 + 1 && budget > 0; cy++) for (cx = c0 - 1; cx <= c1 + 1 && budget > 0; cx++) {
      key = cx + ',' + cy + ',' + res;
      if (!T.chunks.has(key)) { ch = buildChunk(cx, cy, res); ch.used = iso.frameSerial; T.chunks.set(key, ch); budget--; }
    }
    // evict least recently used
    var cap = Math.max(iso.terrainOptions.maxChunks, vis.length + 12);
    if (T.chunks.size > cap) {
      var arr = []; T.chunks.forEach(function (v, k) { arr.push([v.used, k]); });
      arr.sort(function (a, b) { return a[0] - b[0]; });
      for (var q = 0; q < arr.length - cap; q++) T.chunks.delete(arr[q][1]);
    }
    iso.stats.chunks = T.chunks.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    function blit(cv, ch) {
      var dx0 = Math.round((ch.cx * S * K + camOX) * P), dy0 = Math.round((ch.cy * S * K + camOY) * P);
      var dx1 = Math.round(((ch.cx + 1) * S * K + camOX) * P), dy1 = Math.round(((ch.cy + 1) * S * K + camOY) * P);
      var sw = Math.min(cv.width, S * ch.res), sh = Math.min(cv.height, S * ch.res);
      ctx.drawImage(cv, 0, 0, sw, sh, dx0, dy0, dx1 - dx0, dy1 - dy0);
    }
    for (q = 0; q < vis.length; q++) if (vis[q].water) blit(vis[q].water, vis[q]);
    drawWaterAnim();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (q = 0; q < vis.length; q++) if (vis[q].ground) blit(vis[q].ground, vis[q]);
    // cliff occluders join the depth-sorted list
    var vb = iso.viewBounds(80);
    for (q = 0; q < T.cliffTiles.length; q++) {
      var ct = T.cliffTiles[q];
      if (ct.i < vb.x0 - 2 || ct.i > vb.x1 + 1 || ct.j < vb.y0 - 2 || ct.j > vb.y1 + 1) continue;
      var it = pushItem(1, ct.i + ct.j + 1, ct.i + 0.5, ct.j + 0.5, 0);
      it.type = T_CLIFF; it.ci = ct.i; it.cj = ct.j; it.res = res;
    }
  }
  function drawCliffItem(it) {
    var cs = cliffSprite(it.ci, it.cj, it.res), P = iso.pixelScale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var dx0 = Math.round((cs.x0 * K + camOX) * P), dy0 = Math.round((cs.y0 * K + camOY) * P);
    ctx.drawImage(cs.cv, dx0, dy0, cs.w * K * P, cs.h * K * P);
  }
  function drawWaterAnim() {
    var vb = iso.viewBounds(60), t = iso.time, P = iso.pixelScale;
    ctx.setTransform(P * K, 0, 0, P * K, camOX * P, camOY * P);
    var i0 = Math.floor(vb.x0) - 1, i1 = Math.ceil(vb.x1) + 1, j0 = Math.floor(vb.y0) - 1, j1 = Math.ceil(vb.y1) + 1;
    var pad = iso.terrainOptions.pad;
    i0 = Math.max(i0, -pad); j0 = Math.max(j0, -pad); i1 = Math.min(i1, T.w + pad - 1); j1 = Math.min(j1, T.h + pad - 1);
    // glints
    var sw = T.styles.water || T.list[0];
    ctx.strokeStyle = sw.glint || '#ffffff'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      ctx.globalAlpha = pass ? 0.75 : 0.35; ctx.beginPath();
      for (var j = j0; j <= j1; j++) for (var i = i0; i <= i1; i++) {
        var s = kindAt(i, j); if (!s.water) continue;
        for (var k = 0; k < 2; k++) {
          var ph = hash(i, j, 700 + k) * TAU, sp = 0.6 + hash(i, j, 710 + k) * 0.6;
          var a = Math.sin(t * sp + ph); if ((pass && a < 0.55) || (!pass && (a < 0 || a >= 0.55))) continue;
          var u = hash(i, j, 720 + k), v = hash(i, j, 730 + k);
          var wx = i + 0.15 + u * 0.7 + Math.sin(t * 0.4 + ph) * 0.08, wy = j + 0.15 + v * 0.7;
          var x = wpx(wx, wy), y = wpy(wx, wy), L = 4 + 5 * a;
          ctx.moveTo(x - L, y); ctx.quadraticCurveTo(x, y - 2.2, x + L, y);
        }
      }
      ctx.stroke();
    }
    // foam rings around the shore blobs, breathing in and out
    var foam = sw.foam || '#ffffff';
    var rings = [[0.07, 0.05, 0.85, 1.6], [0.2, 0.06, 0.3, 1.1]];
    for (var rr = 0; rr < rings.length; rr++) {
      ctx.fillStyle = foam; ctx.globalAlpha = rings[rr][2]; ctx.beginPath();
      for (var q = 0; q < T.shore.length; q++) {
        var sh = T.shore[q]; if (sh.i < i0 || sh.i > i1 || sh.j < j0 || sh.j > j1) continue;
        var bb = sh.b, phase = hash(sh.i, sh.j, 740) * TAU;
        var grow = rings[rr][0] + rings[rr][1] * Math.sin(t * rings[rr][3] + phase);
        for (var b = 0; b < 9; b += 3) ellW(ctx, bb[b], bb[b + 1], bb[b + 2] + grow);
      }
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // =========================================================================
  // ART
  // =========================================================================
  /* The art contract (see the bible): any script may push entries onto SQ.artQueue at any time:
       { id, src, cell: [w, h], anchor: [x, y], drawHeight, faces: 'right'|'left', priority,
         anims: { name: { frames: [cell indexes], fps, loop } } }
     Extensions this engine also understands (all optional):
       offset: [x, y]     where the cell grid starts inside the image (default 0,0)
       cols: n            cells per row (default: as many as fit the image width)
       rects: [[sx, sy, w, h], ...]  explicit frame rectangles (anchor is then relative to each rect's top-left)
       canvas: a canvas, or a function () -> canvas, used instead of src (procedural art)
       shadow: r          contact-shadow radius in tiles for static art (props, buildings); footprint * 0.5 is used if absent
       puppet: 'creature' | 'static'   single images: bounce like a cut-out puppet, or stay still
                                       (default: creature for hero./enemy./friend./tower., static otherwise)
     iso.art.base            prefix for relative src paths (a page in a subfolder sets '../../')
     iso.art.register(entry) same as pushing onto SQ.artQueue
     iso.art.get(id) -> the entry in use (highest priority that has not failed to load) or null
     iso.art.info(id) -> { id, src, drawHeight, width, cell, anchor, anims: [names], loaded, priority, frames, entry }
                            (entry is the raw queued object, so extra fields such as shoulder, muzzle, footprint stay reachable)
     iso.art.animFor(id, name) -> the animation name that will actually play (after the fallback rules)
     iso.art.preload([ids]) starts loading now (otherwise images load on first draw)
     iso.art.ready(ids) -> true when all listed ids are loaded (or failed over to a fallback) */
  var ART = {}; // id -> [entries sorted by priority desc]
  var artQueueRef = null, artQueueSeen = 0;
  var art = iso.art = { base: '', entries: ART };
  function puppetDefault(id) { return /^(hero|enemy|friend|tower)\./.test(id) ? 'creature' : 'static'; }
  art.register = function (e) {
    if (!e || !e.id) return;
    var en = {};
    for (var k in e) en[k] = e[k];
    en.priority = en.priority || 0;
    en.cell = en.cell || [256, 256];
    en.anchor = en.anchor || [en.cell[0] / 2, en.cell[1]];
    en.drawHeight = en.drawHeight || en.cell[1];
    en.anims = en.anims || { idle: { frames: [0], fps: 1 } };
    var maxF = 0, a;
    for (a in en.anims) { var fr = en.anims[a].frames || [0]; en.anims[a].frames = fr; for (var q = 0; q < fr.length; q++) if (fr[q] > maxF) maxF = fr[q]; }
    if (en.rects) maxF = Math.max(maxF, en.rects.length - 1);
    en.frameCount = maxF + 1;
    en.single = en.frameCount === 1;
    en.puppet = en.puppet || puppetDefault(en.id);
    en.status = 'idle'; en.img = null; en.mips = null;
    var list = ART[en.id] || (ART[en.id] = []);
    for (q = 0; q < list.length; q++) if (list[q].priority === en.priority && list[q].src === en.src && !en.canvas) return; // duplicate
    list.push(en);
    list.sort(function (x, y) { return y.priority - x.priority; });
  };
  function processArtQueue() {
    var qq = SQ.artQueue;
    if (!qq) { SQ.artQueue = qq = []; }
    if (qq !== artQueueRef) { artQueueRef = qq; artQueueSeen = 0; }
    while (artQueueSeen < qq.length) art.register(qq[artQueueSeen++]);
  }
  art.process = processArtQueue;
  function loadEntry(en) {
    if (en.status !== 'idle') return;
    if (en.canvas) {
      try { en.img = typeof en.canvas === 'function' ? en.canvas() : en.canvas; en.status = 'ok'; en.iw = en.img.width; en.ih = en.img.height; }
      catch (err) { en.status = 'error'; if (typeof console !== 'undefined') console.warn('[iso] procedural art failed', en.id, err); }
      return;
    }
    if (!hasDOM || !en.src) { en.status = 'error'; return; }
    en.status = 'loading';
    var img = new Image();
    img.onload = function () { en.status = 'ok'; en.iw = img.naturalWidth; en.ih = img.naturalHeight; en.mips = null; };
    img.onerror = function () { en.status = 'error'; if (typeof console !== 'undefined') console.warn('[iso] art failed to load, using fallback:', en.id, en.src); };
    var src = en.src;
    if (art.base && !/^(\/|[a-z]+:)/i.test(src)) src = art.base + src;
    img.src = src;
    en.img = img;
  }
  art.get = function (id) {
    var list = ART[id]; if (!list) return null;
    for (var q = 0; q < list.length; q++) {
      var en = list[q];
      if (en.status === 'idle') loadEntry(en);
      if (en.status !== 'error') return en;
    }
    return null;
  };
  art.info = function (id) {
    var en = art.get(id); if (!en) return null;
    return { id: id, src: en.src, priority: en.priority, drawHeight: en.drawHeight, width: en.drawHeight * en.cell[0] / en.cell[1], cell: en.cell, anchor: en.anchor,
             anims: Object.keys(en.anims), loaded: en.status === 'ok', frames: en.frameCount, puppet: en.single ? en.puppet : null, entry: en };
  };
  art.animFor = function (id, name) { var en = art.get(id); return en ? pickAnim(en, name) : null; };
  art.preload = function (ids) { processArtQueue(); (ids || Object.keys(ART)).forEach(function (id) { art.get(id); }); };
  art.ready = function (ids) {
    processArtQueue();
    return (ids || Object.keys(ART)).every(function (id) { var e = art.get(id); return !e || e.status === 'ok'; });
  };
  var ANIM_NEAR = { charge: ['run'], roar: ['attack', 'idle'], cheer: ['idle'], hurt: ['dizzy', 'idle'], attack: ['run'], dizzy: ['hurt', 'idle'],
                    windup: ['attack', 'idle'], carry: ['run'], idle: ['run'], run: ['idle'] };
  function pickAnim(en, name) {
    var an = en.anims;
    if (name && an[name]) return name;
    var near = name && ANIM_NEAR[name];
    if (near) for (var q = 0; q < near.length; q++) if (an[near[q]]) return near[q];
    if (an.run) return 'run'; if (an.idle) return 'idle';
    for (var k in an) return k;
    return null;
  }
  function frameRect(en, f, out) {
    if (en.rects) { var r = en.rects[f] || en.rects[0]; out[0] = r[0]; out[1] = r[1]; out[2] = r[2]; out[3] = r[3]; return out; }
    var off = en.offset || [0, 0], cw = en.cell[0], chh = en.cell[1];
    var cols = en.cols || Math.max(1, Math.floor((en.iw - off[0]) / cw + 0.01));
    out[0] = off[0] + (f % cols) * cw; out[1] = off[1] + Math.floor(f / cols) * chh; out[2] = cw; out[3] = chh;
    return out;
  }
  function getMip(en, level) {
    if (level <= 0 || !hasDOM) return en.img;
    if (!en.mips) en.mips = [en.img];
    for (var l = en.mips.length; l <= level; l++) {
      var prev = en.mips[l - 1], w = Math.max(1, Math.round(en.iw / Math.pow(2, l))), h = Math.max(1, Math.round(en.ih / Math.pow(2, l)));
      var c = newCanvas(w, h), cx = c.getContext('2d');
      cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
      cx.drawImage(prev, 0, 0, w, h);
      en.mips.push(c);
    }
    return en.mips[level];
  }

  // procedural sticker helper (also used by the built-in placeholder art)
  /* iso.sticker(w, h, draw(ctx), opts) -> canvas. Draws your shapes, then adds the house-style thick
     dark-brown outline round the silhouette. opts { outline: 5, color: '#4a2c1a' } */
  iso.sticker = function (w, h, draw, o) {
    o = o || {};
    var ol = o.outline != null ? o.outline : 5, col = o.color || '#4a2c1a';
    var A = newCanvas(w + ol * 2, h + ol * 2), a = A.getContext('2d');
    a.translate(ol, ol); draw(a);
    var S = newCanvas(A.width, A.height), s = S.getContext('2d');
    s.drawImage(A, 0, 0); s.globalCompositeOperation = 'source-in'; s.fillStyle = col; s.fillRect(0, 0, S.width, S.height);
    var O = newCanvas(A.width, A.height), oc = O.getContext('2d');
    for (var k = 0; k < 16; k++) { var an = k / 16 * TAU; oc.drawImage(S, Math.cos(an) * ol, Math.sin(an) * ol); }
    oc.drawImage(S, 0, 0);
    oc.drawImage(A, 0, 0);
    return O;
  };

  // =========================================================================
  // DRAW LIST
  // =========================================================================
  /* Every submission is collected and drawn in iso.flush():
       ground layer  (under everything): decals, ground items in submit order, then shadows
       object layer  sorted by depth (x + y, or opts.depth) then submit order
       night         lighting tint over terrain + objects (if iso.setNight(> 0))
       overlay layer bars, rings, bubbles, floating text, overlay callbacks (never darkened)

     iso.sprite(id, x, y, z, opts)          draw an art id standing at a world point (feet on the anchor)
       opts: anim 'run' | any name   t  seconds into that anim (per instance)   frame  force a frame index
             flip  (face left)   flipY   scale 1   sx, sy  extra squash/stretch   rot  radians (about the feet/pivot)
             alpha 1   flash 0..1 (white)   tint '#f00', tintAmt 0..1   glow '#ffa500' (soft outline glow)
             shadow true | false | radius-in-tiles (default: creatures always; static art uses its entry's `shadow`
                    (tiles) or `footprint` * 0.5 when the entry has one; otherwise only when z > 0)
             move 0..1 (puppets: how fast it is moving; drives the hop)   seed (puppet phase offset)
             ox, oy  screen offset in logical px at zoom 1 (e.g. a blaster at the shoulder)
             depth (override sort key)   depthBias (added to x + y)   layer 'object' | 'overlay'
             xray true: a faint copy is drawn again above props, so a hero behind a tree stays visible
       The opts object is read during flush(), so do not mutate it before then.
     iso.add(x, y, z, fn(ctx, p), opts)     code-drawn object, depth sorted. p = {x, y (logical screen px of the point),
                                            k (zoom), t (time), item}. ctx has a logical-px transform. opts { depth, depthBias }
     iso.addGround(x, y, fn(ctx, p))        code-drawn ground item (under all objects)
     iso.addOverlay(x, y, z, fn(ctx, p))    code-drawn overlay (above everything, not darkened at night)
     iso.shadow(x, y, z, radiusTiles, alpha)  blob shadow (sprites add their own) */
  var T_SPRITE = 1, T_FN = 2, T_CLIFF = 3, T_PART = 4;
  var pool = [], nPool = 0, seq = 0;
  var objList = [], groundList = [], overList = [], shadowList = [], xrayList = [];
  function pushItem(layer, depth, x, y, z) {
    var it = pool[nPool] || (pool[nPool] = {});
    nPool++;
    it.layer = layer; it.d = depth; it.s = seq++; it.x = x; it.y = y; it.z = z || 0; it.fn = null; it.o = null; it.id = null; it.p = null;
    if (layer === 1) objList.push(it); else if (layer === 0) groundList.push(it); else overList.push(it);
    return it;
  }
  iso.sprite = function (id, x, y, z, o) {
    o = o || EMPTY;
    var layer = o.layer === 'overlay' ? 2 : o.layer === 'ground' ? 0 : 1;
    var it = pushItem(layer, o.depth != null ? o.depth : x + y + (o.depthBias || 0), x, y, z);
    it.type = T_SPRITE; it.id = id; it.o = o;
    if (o.xray) xrayList.push(it);
  };
  var EMPTY = {};
  iso.add = function (x, y, z, fn, o) {
    o = o || EMPTY;
    var it = pushItem(1, o.depth != null ? o.depth : x + y + (o.depthBias || 0), x, y, z);
    it.type = T_FN; it.fn = fn; it.o = o;
  };
  iso.addGround = function (x, y, fn) { var it = pushItem(0, 0, x, y, 0); it.type = T_FN; it.fn = fn; };
  iso.addOverlay = function (x, y, z, fn) { var it = pushItem(2, 0, x, y, z); it.type = T_FN; it.fn = fn; };
  iso.shadow = function (x, y, z, r, a) { shadowList.push(x, y, z || 0, r || 0.4, a == null ? 0.28 : a); };

  // ---------------------------------------------------------------- sprite drawing
  var rectTmp = [0, 0, 0, 0];
  var scratch = null, scratchCtx = null;
  var pupOut = { lift: 0, rot: 0, sx: 1, sy: 1, dx: 0 };
  function puppet(name, t, move, seed, out) {
    out.lift = 0; out.rot = 0; out.sx = 1; out.sy = 1; out.dx = 0;
    t += seed * 0.37;
    switch (name) {
      case 'run': case 'charge': case 'carry': {
        var rate = name === 'charge' ? 4.2 : 2.8, ph = t * Math.PI * rate, h = Math.abs(Math.sin(ph)), m = move == null ? 1 : move;
        out.lift = h * 7 * m; out.rot = (Math.sin(ph) * 0.06 + 0.05) * m;
        var sq = Math.pow(1 - h, 4) * 0.12 * m; out.sx = 1 + sq; out.sy = 1 - sq;
        if (name === 'charge') out.rot += 0.08;
        break;
      }
      case 'attack': case 'windup': {
        var p = Math.min(1, (t % 0.6) / 0.6);
        out.dx = Math.sin(p * Math.PI) * 8; out.rot = Math.sin(p * Math.PI) * 0.14; out.sx = 1 + Math.sin(p * Math.PI) * 0.06; out.sy = 1 - Math.sin(p * Math.PI) * 0.05;
        if (name === 'windup') { out.dx = -3 + Math.sin(t * 40) * 1.2; out.rot = -0.05; out.sy = 0.93; out.sx = 1.05; }
        break;
      }
      case 'hurt': { var d = Math.max(0, 1 - t / 0.45); out.dx = Math.sin(t * 55) * 4 * d; out.rot = -0.12 * d; out.sx = 1 + 0.08 * d; out.sy = 1 - 0.1 * d; break; }
      case 'dizzy': out.rot = Math.sin(t * 5.5) * 0.16; out.lift = Math.abs(Math.sin(t * 5.5)) * 2; out.sy = 0.94; out.sx = 1.04; break;
      case 'roar': { var r = 0.5 + 0.5 * Math.sin(t * 12); out.sy = 1.04 + 0.05 * r; out.sx = 0.98; out.rot = -0.08 - 0.03 * r; break; }
      case 'cheer': { var hh = Math.abs(Math.sin(t * 7)); out.lift = hh * 14; var s2 = Math.pow(1 - hh, 4) * 0.16; out.sx = 1 + s2; out.sy = 1 - s2 + hh * 0.05; break; }
      default: { // idle breathe
        var b = Math.sin(t * 2.4); out.sy = 1 + 0.025 * b; out.sx = 1 - 0.012 * b; break;
      }
    }
    return out;
  }
  function spriteShadow(x, y, z, r, a) { shadowList.push(x, y, z, r, a); }
  function drawSpriteItem(it, alphaMul) {
    var o = it.o, en = art.get(it.id), P = iso.pixelScale;
    var p = iso.toScreen(it.x, it.y, it.z, tmpP), px = p.x, py = p.y;
    var sc = (o.scale || 1);
    if (!en || en.status !== 'ok') { drawPlaceholder(en, it, px, py, sc); return; }
    var animName = o.anim || null, used = pickAnim(en, animName), A = used ? en.anims[used] : null;
    var t = o.t || 0, f;
    if (o.frame != null) f = o.frame;
    else if (A) {
      var n = A.frames.length, idx = Math.floor(t * (A.fps || 8));
      idx = A.loop === false || (A.loop == null && !(used === 'run' || used === 'idle' || used === 'charge' || used === 'carry')) ? Math.min(idx, n - 1) : ((idx % n) + n) % n;
      f = A.frames[idx];
    } else f = 0;
    var s = en.drawHeight / en.cell[1] * sc;
    var lift = 0, rot = o.rot || 0, sx = o.sx || 1, sy = o.sy || 1, dx = 0;
    if (en.puppet === 'creature' && (en.single || (animName && used !== animName))) {
      puppet(animName || 'idle', t, o.move, o.seed || 0, pupOut);
      lift = pupOut.lift; rot += pupOut.rot; sx *= pupOut.sx; sy *= pupOut.sy; dx = pupOut.dx;
    }
    var flip = !!o.flip; if (en.faces === 'left') flip = !flip;
    var fx = flip ? -1 : 1, fy = o.flipY ? -1 : 1;
    var kk = K;
    var tx = px + ((o.ox || 0) + dx * fx) * kk, ty = py + ((o.oy || 0) - lift) * kk;
    var effScale = s * kk * P * Math.max(Math.abs(sx), Math.abs(sy));
    var level = effScale >= 1 ? 0 : Math.min(5, Math.floor(Math.log2(1 / effScale)));
    var src = getMip(en, level), m = level ? src.width / en.iw : 1;
    frameRect(en, f, rectTmp);
    var cr = Math.cos(rot * fx), sr = Math.sin(rot * fx);
    var ax = s * kk * sx * fx, ay = s * kk * sy * fy;
    ctx.setTransform(P * cr * ax, P * sr * ax, -P * sr * ay, P * cr * ay, P * tx, P * ty);
    var anc = en.anchor, ox0 = en.rects ? 0 : 0;
    var alpha = (o.alpha == null ? 1 : o.alpha) * (alphaMul || 1);
    ctx.globalAlpha = alpha;
    var flash = o.flash || 0, tintAmt = o.tint ? (o.tintAmt == null ? 0.5 : o.tintAmt) : 0;
    var srcImg = src, sxr = rectTmp[0] * m, syr = rectTmp[1] * m, swr = rectTmp[2] * m, shr = rectTmp[3] * m;
    if ((flash > 0.01 || tintAmt > 0.01) && hasDOM) {
      var w = Math.max(1, Math.ceil(swr)), h = Math.max(1, Math.ceil(shr));
      if (!scratch) { scratch = newCanvas(w, h); scratchCtx = scratch.getContext('2d'); }
      if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(scratch.width, w); scratch.height = Math.max(scratch.height, h); }
      var sc2 = scratchCtx;
      sc2.globalCompositeOperation = 'source-over'; sc2.globalAlpha = 1;
      sc2.clearRect(0, 0, w + 1, h + 1);
      sc2.drawImage(src, sxr, syr, swr, shr, 0, 0, w, h);
      sc2.globalCompositeOperation = 'source-atop';
      if (tintAmt > 0.01) { sc2.globalAlpha = tintAmt; sc2.fillStyle = o.tint; sc2.fillRect(0, 0, w, h); }
      if (flash > 0.01) { sc2.globalAlpha = Math.min(1, flash); sc2.fillStyle = '#ffffff'; sc2.fillRect(0, 0, w, h); }
      sc2.globalCompositeOperation = 'source-over'; sc2.globalAlpha = 1;
      srcImg = scratch; sxr = 0; syr = 0; swr = w; shr = h;
    }
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = Math.max(4, 12 * kk * P); }
    ctx.drawImage(srcImg, sxr, syr, swr, shr, -anc[0], -anc[1], rectTmp[2], rectTmp[3]);
    if (o.glow) { ctx.shadowBlur = 0; ctx.shadowColor = 'rgba(0,0,0,0)'; }
    ctx.globalAlpha = 1;
    iso.stats.sprites++;
  }
  function drawPlaceholder(en, it, px, py, sc) {
    var P = iso.pixelScale, o = it.o;
    var h = (en ? en.drawHeight : 60) * sc * 0.8, w = en ? h * en.cell[0] / en.cell[1] * 0.75 : h * 0.8;
    var bob = Math.abs(Math.sin(iso.time * 6 + (o.seed || 0))) * 3 * (o.move || 0);
    ctx.setTransform(P * K, 0, 0, P * K, P * px, P * (py - bob * K));
    ctx.globalAlpha = 0.85 * (o.alpha == null ? 1 : o.alpha);
    ctx.fillStyle = '#ffe9c7'; ctx.strokeStyle = '#4a2c1a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, -h / 2, w / 2, h / 2, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4a2c1a';
    ctx.beginPath(); ctx.arc(-w * 0.12, -h * 0.62, 3, 0, TAU); ctx.arc(w * 0.12, -h * 0.62, 3, 0, TAU); ctx.fill();
    ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(en && en.status === 'error' ? '!' : '...', 0, -h * 0.3);
    ctx.globalAlpha = 1;
    iso.stats.placeholders++;
  }

  // =========================================================================
  // PARTICLES, DECALS, TEXT, BUBBLES, BARS, RINGS, TELEGRAPHS
  // =========================================================================
  /* Particles (world space, with height and gravity; drawn depth-sorted with objects)
     iso.emit(kind, x, y, z, opts) -> particle      one particle
     iso.burst(kind, x, y, z, count, opts)          a spray
       kinds: 'juice' (drops) 'puff' 'sparkle' 'star' 'leaf' 'confetti' 'dust' 'bubble'
       opts: color | colors [], speed (tiles/s), up (initial z speed), life (s), size (px), gravity (tiles/s^2),
             spread (radians around dir), dir (world angle), drag, bounce, grow
     iso.particles.max = 700
     Decals (flat on the ground, fade out)
     iso.decal(kind, x, y, opts)    kind 'splat' | 'ring' | 'star' | 'paw' | 'puddle' ; opts { color, size (tiles), life 10, fade 2, rot, alpha }
     iso.decals.max = 160
     Text
     iso.floatText(text, x, y, z, opts)   rises and fades. opts { color '#fff', size 22, life 1, rise 40, follow: obj }
     iso.say(text, x, y, z, opts)         timed speech bubble. opts { life 1.3, follow: obj with x,y,z, oy 0, color, size }
     iso.bubble(text, x, y, z, opts)      one-frame speech bubble (submit every frame). opts { oy, age (for the pop-in), color, size }
     Bars and rings (overlay; size does not shrink below 80% when zoomed out)
     iso.bar(x, y, z, frac, opts)         opts { w 46, h 7, oy 0 (logical px above the point), color '#6be36b', back, segs, frame '#3b2414' }
     iso.ring(x, y, z, frac, opts)        progress ring. opts { r 16, width 5, color, back, oy, icon (text) }
     Ground marks (ground layer)
     iso.groundCircle(x, y, r, opts)      telegraph circle. opts { color '#ff5a3c', alpha 0.85, fill 0.18, width 3 (px), dash, pulse, progress 0..1 (fills inward) }
     iso.groundLine(x0, y0, x1, y1, opts) charge lane. opts { width 0.8 (tiles), color, alpha, progress 0..1 }
     iso.targetMarker(x, y, opts)         rotating brackets on the ground. opts { color, r 0.55, z }
     iso.ringUnder(x, y, opts)            soft coloured ring under a hero's feet. opts { color, r 0.42 } */
  var parts = iso.particles = { list: [], max: 700, alive: 0 };
  var PRESET = {
    juice: { colors: ['#ff9f1a', '#ffb53d', '#ffd36b'], speed: 2.2, up: 3.2, life: 0.8, size: 4, gravity: 12, drag: 0.6, bounce: 0.2 },
    puff: { colors: ['#ffffff', '#f4efe6'], speed: 0.7, up: 0.5, life: 0.6, size: 9, gravity: -0.4, drag: 2.5, grow: 1.6 },
    sparkle: { colors: ['#ffffff', '#fff3a8', '#ffd84a'], speed: 1, up: 1.2, life: 0.7, size: 6, gravity: 0.5, drag: 1.5 },
    star: { colors: ['#ffd84a', '#ffe98a'], speed: 1.8, up: 3, life: 0.9, size: 8, gravity: 7, drag: 0.5, bounce: 0.3 },
    leaf: { colors: ['#6fbf4a', '#9bd65b', '#d8b54a'], speed: 0.9, up: 1.4, life: 1.6, size: 6, gravity: 1.4, drag: 1.2 },
    confetti: { colors: ['#ff5a7a', '#ffd84a', '#5ad1ff', '#7ee36b', '#b98cff', '#ff9f1a'], speed: 2, up: 4.2, life: 1.8, size: 6, gravity: 5, drag: 1.1 },
    dust: { colors: ['#e9d3ae', '#d8bf94'], speed: 0.6, up: 0.4, life: 0.45, size: 6, gravity: -0.2, drag: 3, grow: 1.2 },
    bubble: { colors: ['#bdf3ff', '#ffffff'], speed: 0.5, up: 1.2, life: 1.0, size: 5, gravity: -0.8, drag: 1 }
  };
  iso.particlePresets = PRESET;
  iso.emit = function (kind, x, y, z, o) {
    o = o || EMPTY;
    var pr = PRESET[kind] || PRESET.puff, L = parts.list, p = null;
    for (var q = 0; q < L.length; q++) if (!L[q].alive) { p = L[q]; break; }
    if (!p) { if (L.length >= parts.max) { p = L[(iso.frame * 7 + L.length) % L.length]; } else { p = {}; L.push(p); } }
    var cols = o.colors || (o.color ? [o.color] : pr.colors);
    var sp = (o.speed != null ? o.speed : pr.speed) * (0.45 + Math.random() * 0.75);
    var ang = o.dir != null ? o.dir + (Math.random() - 0.5) * (o.spread != null ? o.spread : 1.2) : Math.random() * TAU;
    p.alive = true; p.kind = kind; p.x = x; p.y = y; p.z = z || 0;
    p.vx = Math.cos(ang) * sp; p.vy = Math.sin(ang) * sp; p.vz = (o.up != null ? o.up : pr.up) * (0.6 + Math.random() * 0.6);
    p.g = o.gravity != null ? o.gravity : pr.gravity; p.drag = o.drag != null ? o.drag : pr.drag; p.bounce = o.bounce != null ? o.bounce : (pr.bounce || 0);
    p.life = (o.life || pr.life) * (0.75 + Math.random() * 0.5); p.age = 0;
    p.size = (o.size || pr.size) * (0.7 + Math.random() * 0.6); p.grow = o.grow != null ? o.grow : (pr.grow || 0);
    p.color = cols[Math.floor(Math.random() * cols.length)]; p.rot = Math.random() * TAU; p.vr = (Math.random() - 0.5) * 10; p.ph = Math.random() * TAU;
    return p;
  };
  iso.burst = function (kind, x, y, z, n, o) { for (var q = 0; q < (n || 10); q++) iso.emit(kind, x, y, z, o); };
  function updateParticles(dt) {
    var L = parts.list, alive = 0;
    for (var q = 0; q < L.length; q++) {
      var p = L[q]; if (!p.alive) continue;
      p.age += dt; if (p.age >= p.life) { p.alive = false; continue; }
      var dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vy *= dr; p.vz -= p.g * dt;
      if (p.kind === 'leaf' || p.kind === 'confetti') { if (p.vz < -1.2) p.vz = -1.2; p.vx += Math.sin(p.age * 5 + p.ph) * dt * 1.5; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
      if (p.z < 0) {
        if (p.bounce > 0 && p.vz < -1) { p.z = 0; p.vz = -p.vz * p.bounce; p.vx *= 0.6; p.vy *= 0.6; }
        else { p.z = 0; p.vz = 0; p.vx *= 0.85; p.vy *= 0.85; }
      }
      alive++;
    }
    parts.alive = alive;
  }
  function submitParticles() {
    var L = parts.list;
    for (var q = 0; q < L.length; q++) {
      var p = L[q]; if (!p.alive) continue;
      var it = pushItem(1, p.x + p.y + 0.02, p.x, p.y, p.z);
      it.type = T_PART; it.p = p;
    }
  }
  function star(c, x, y, r, n, inner) {
    c.beginPath();
    for (var q = 0; q < n * 2; q++) { var a = q / (n * 2) * TAU - Math.PI / 2, rr = q % 2 ? r * inner : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    c.closePath();
  }
  function drawParticle(it) {
    var p = it.p, P = iso.pixelScale, s = iso.toScreen(p.x, p.y, p.z, tmpP);
    var life = p.age / p.life, a = life > 0.7 ? 1 - (life - 0.7) / 0.3 : 1, sz = p.size * K * (1 + p.grow * life);
    ctx.setTransform(P, 0, 0, P, 0, 0);
    ctx.globalAlpha = a;
    var x = s.x, y = s.y;
    switch (p.kind) {
      case 'juice':
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, sz * 0.5, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(x - sz * 0.15, y - sz * 0.18, sz * 0.16, 0, TAU); ctx.fill();
        break;
      case 'puff': case 'dust':
        ctx.globalAlpha = a * (p.kind === 'dust' ? 0.6 : 0.85);
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, sz * 0.5, 0, TAU); ctx.arc(x + sz * 0.35, y + sz * 0.1, sz * 0.36, 0, TAU); ctx.arc(x - sz * 0.32, y + sz * 0.12, sz * 0.32, 0, TAU); ctx.fill();
        break;
      case 'sparkle': {
        var tw = 0.6 + 0.4 * Math.sin(p.age * 25 + p.ph);
        ctx.fillStyle = p.color; ctx.translate(x, y); ctx.rotate(p.rot * 0.2);
        ctx.beginPath(); var r = sz * 0.7 * tw;
        ctx.moveTo(0, -r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.quadraticCurveTo(0, 0, 0, r); ctx.quadraticCurveTo(0, 0, -r, 0); ctx.quadraticCurveTo(0, 0, 0, -r); ctx.fill();
        break;
      }
      case 'star':
        ctx.translate(x, y); ctx.rotate(p.rot * 0.3);
        star(ctx, 0, 0, sz * 0.7, 5, 0.48); ctx.fillStyle = p.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#8a5a12'; ctx.stroke();
        break;
      case 'leaf':
        ctx.translate(x, y); ctx.rotate(p.rot); ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.ellipse(0, 0, sz * 0.7, sz * 0.34, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(40,70,20,0.5)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(-sz * 0.6, 0); ctx.lineTo(sz * 0.6, 0); ctx.stroke();
        break;
      case 'confetti':
        ctx.translate(x, y); ctx.rotate(p.rot); ctx.scale(Math.cos(p.age * 9 + p.ph), 1);
        ctx.fillStyle = p.color; ctx.fillRect(-sz * 0.5, -sz * 0.3, sz, sz * 0.6);
        break;
      case 'bubble':
        ctx.strokeStyle = p.color; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(x, y, sz * 0.5, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(x - sz * 0.18, y - sz * 0.18, sz * 0.12, 0, TAU); ctx.fill();
        break;
      default:
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, sz * 0.5, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // decals
  var decals = iso.decals = { list: [], max: 160 };
  iso.decal = function (kind, x, y, o) {
    o = o || EMPTY;
    var d = { kind: kind, x: x, y: y, color: o.color || (kind === 'splat' ? '#ff9f1a' : '#ffffff'), size: o.size || (kind === 'splat' ? 0.45 : 0.6),
              life: o.life || 10, fade: o.fade || 2, age: 0, rot: o.rot != null ? o.rot : Math.random() * TAU, alpha: o.alpha == null ? 0.85 : o.alpha, path: null };
    if (hasDOM && typeof Path2D !== 'undefined') d.path = decalPath(kind);
    decals.list.push(d);
    if (decals.list.length > decals.max) decals.list.shift();
    return d;
  };
  function decalPath(kind) {
    var p = new Path2D(), q, n;
    if (kind === 'splat' || kind === 'puddle') {
      n = 11; var pts = [];
      for (q = 0; q < n; q++) { var a = q / n * TAU, r = kind === 'puddle' ? 0.85 + Math.random() * 0.2 : 0.65 + Math.random() * 0.4; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
      p.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2);
      for (q = 0; q < n; q++) { var b = pts[(q + 1) % n]; p.quadraticCurveTo(pts[q][0], pts[q][1], (pts[q][0] + b[0]) / 2, (pts[q][1] + b[1]) / 2); }
      p.closePath();
      if (kind === 'splat') for (q = 0; q < 6; q++) { var a2 = Math.random() * TAU, d = 1.15 + Math.random() * 0.6, rr = 0.08 + Math.random() * 0.14; p.moveTo(Math.cos(a2) * d + rr, Math.sin(a2) * d); p.arc(Math.cos(a2) * d, Math.sin(a2) * d, rr, 0, TAU); }
    } else if (kind === 'star') {
      for (q = 0; q < 16; q++) { var a3 = q / 16 * TAU, r3 = q % 2 ? 0.45 : 1; if (q) p.lineTo(Math.cos(a3) * r3, Math.sin(a3) * r3); else p.moveTo(r3, 0); }
      p.closePath();
    } else if (kind === 'paw') {
      p.ellipse(0, 0.2, 0.42, 0.34, 0, 0, TAU);
      for (q = 0; q < 4; q++) { var a4 = -Math.PI / 2 + (q - 1.5) * 0.55; p.moveTo(Math.cos(a4) * 0.62 + 0.16, Math.sin(a4) * 0.62 - 0.05); p.arc(Math.cos(a4) * 0.62, Math.sin(a4) * 0.62 - 0.05, 0.16, 0, TAU); }
    } else { // ring
      p.arc(0, 0, 1, 0, TAU); p.arc(0, 0, 0.78, 0, TAU, true);
    }
    return p;
  }
  function updateDecals(dt) {
    var L = decals.list;
    for (var q = L.length - 1; q >= 0; q--) { L[q].age += dt; if (L[q].age > L[q].life) L.splice(q, 1); }
  }
  function drawDecals() {
    var L = decals.list, P = iso.pixelScale;
    for (var q = 0; q < L.length; q++) {
      var d = L[q]; if (!d.path) continue;
      var s = iso.toScreen(d.x, d.y, 0, tmpP);
      var R = d.size * HW * SQ2 * K;
      if (s.x < -R * 2 || s.x > iso.W + R * 2 || s.y < -R || s.y > iso.H + R) continue;
      var a = d.alpha * Math.min(1, (d.life - d.age) / d.fade) * Math.min(1, d.age * 12 + 0.3);
      var grow = d.kind === 'ring' ? 0.6 + 0.6 * Math.min(1, d.age * 3) : Math.min(1, 0.5 + d.age * 8);
      // iso-squashed: x scale R, y scale R/2, rotated in the ground plane
      var c = Math.cos(d.rot), sn = Math.sin(d.rot), r = R * grow;
      ctx.setTransform(P * c * r, P * sn * r * 0.5, -P * sn * r, P * c * r * 0.5, P * s.x, P * s.y);
      ctx.globalAlpha = a;
      ctx.fillStyle = d.color; ctx.fill(d.path, 'nonzero');
      if (d.kind === 'splat' || d.kind === 'puddle') {
        ctx.globalAlpha = a * 0.35; ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.ellipse(-0.22, -0.22, 0.3, 0.2, 0.4, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // floating text + timed bubbles
  var texts = [], says = [];
  iso.floatText = function (text, x, y, z, o) { texts.push({ text: String(text), x: x, y: y, z: z || 0, o: o || EMPTY, age: 0, life: (o && o.life) || 1 }); };
  iso.say = function (text, x, y, z, o) { says.push({ text: String(text), x: x, y: y, z: z || 0, o: o || EMPTY, age: 0, life: (o && o.life) || 1.3 }); };
  function updateTexts(dt) {
    for (var q = texts.length - 1; q >= 0; q--) { texts[q].age += dt; if (texts[q].age > texts[q].life) texts.splice(q, 1); }
    for (q = says.length - 1; q >= 0; q--) { says[q].age += dt; if (says[q].age > says[q].life) says.splice(q, 1); }
  }
  var FONT = '"Baloo 2", "Fredoka", "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';
  iso.font = FONT;
  function ovScale() { return Math.max(0.8, Math.min(1.15, K)); }
  function drawFloatText(ft) {
    var o = ft.o, P = iso.pixelScale, src = o.follow || ft;
    var s = iso.toScreen(src.x, src.y, src.z || 0, tmpP), k = ovScale();
    var life = ft.age / ft.life, pop = Math.min(1, ft.age * 10), a = life > 0.65 ? 1 - (life - 0.65) / 0.35 : 1;
    var size = (o.size || 22) * k * (0.6 + 0.4 * pop + (pop < 1 ? 0 : 0.08 * Math.max(0, 1 - ft.age * 5)));
    ctx.setTransform(P, 0, 0, P, 0, 0);
    ctx.globalAlpha = a;
    ctx.font = '900 ' + size.toFixed(1) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    var y = s.y - (o.oy || 0) * k - (o.rise != null ? o.rise : 40) * k * smooth(Math.min(1, life * 1.4));
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, size * 0.22); ctx.strokeStyle = o.stroke || '#3b2414';
    ctx.strokeText(ft.text, s.x, y); ctx.fillStyle = o.color || '#ffffff'; ctx.fillText(ft.text, s.x, y);
    ctx.globalAlpha = 1;
  }
  function drawBubble(text, x, y, z, o, age, life) {
    var P = iso.pixelScale, s = iso.toScreen(x, y, z, tmpP), k = ovScale();
    var pop = age == null ? 1 : Math.min(1, age * 7), bounce = pop < 1 ? pop * (1.15 - 0.15 * pop) : 1;
    var a = life ? Math.min(1, (life - age) / 0.25) : 1;
    var size = (o.size || 17) * k;
    ctx.setTransform(P, 0, 0, P, 0, 0);
    ctx.font = '900 ' + size.toFixed(1) + 'px ' + FONT;
    var w = ctx.measureText(text).width + size * 1.1, h = size * 1.65;
    var bx = s.x, by = s.y - (o.oy || 0) * k - 8 * k;
    ctx.translate(bx, by); ctx.scale(bounce, bounce);
    ctx.globalAlpha = a;
    ctx.beginPath();
    var r = h / 2, x0 = -w / 2, y0 = -h - 9;
    ctx.moveTo(x0 + r, y0); ctx.lineTo(x0 + w - r, y0); ctx.arc(x0 + w - r, y0 + r, r, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(6, y0 + h); ctx.lineTo(-2, 0); ctx.lineTo(-8, y0 + h); ctx.lineTo(x0 + r, y0 + h); ctx.arc(x0 + r, y0 + r, r, Math.PI / 2, Math.PI * 1.5);
    ctx.closePath();
    ctx.fillStyle = o.fill || '#ffffff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#3b2414'; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = o.color || '#3b2414'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, y0 + h / 2 + 1);
    ctx.globalAlpha = 1;
  }
  iso.bubble = function (text, x, y, z, o) {
    o = o || EMPTY;
    iso.addOverlay(x, y, z, function () { drawBubble(text, x, y, z, o, o.age, null); });
  };
  iso.bar = function (x, y, z, frac, o) {
    o = o || EMPTY;
    iso.addOverlay(x, y, z, function (c, p) {
      var k = ovScale(), w = (o.w || 46) * k, h = (o.h || 7) * k, bx = p.x - w / 2, by = p.y - (o.oy || 0) * k - h / 2;
      c.fillStyle = o.frame || '#3b2414'; roundRect(c, bx - 2, by - 2, w + 4, h + 4, (h + 4) / 2); c.fill();
      c.fillStyle = o.back || '#f3e6cf'; roundRect(c, bx, by, w, h, h / 2); c.fill();
      var f = clamp(frac, 0, 1);
      if (f > 0) { c.fillStyle = o.color || (f > 0.5 ? '#6be36b' : f > 0.25 ? '#ffd84a' : '#ff6b4a'); roundRect(c, bx, by, Math.max(h, w * f), h, h / 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.4)'; roundRect(c, bx + 2, by + 1, Math.max(0, w * f - 4), h * 0.35, h * 0.2); c.fill(); }
      if (o.segs > 1) { c.strokeStyle = 'rgba(59,36,20,0.55)'; c.lineWidth = 1.5; c.beginPath(); for (var q = 1; q < o.segs; q++) { c.moveTo(bx + w * q / o.segs, by); c.lineTo(bx + w * q / o.segs, by + h); } c.stroke(); }
    });
  };
  iso.ring = function (x, y, z, frac, o) {
    o = o || EMPTY;
    iso.addOverlay(x, y, z, function (c, p) {
      var k = ovScale(), r = (o.r || 16) * k, cy = p.y - (o.oy || 0) * k, lw = (o.width || 5) * k;
      c.lineCap = 'round';
      c.lineWidth = lw + 4; c.strokeStyle = '#3b2414'; c.beginPath(); c.arc(p.x, cy, r, 0, TAU); c.stroke();
      c.lineWidth = lw; c.strokeStyle = o.back || 'rgba(255,255,255,0.85)'; c.beginPath(); c.arc(p.x, cy, r, 0, TAU); c.stroke();
      var f = clamp(frac, 0, 1);
      if (f > 0) { c.strokeStyle = o.color || '#ff9f1a'; c.beginPath(); c.arc(p.x, cy, r, -Math.PI / 2, -Math.PI / 2 + f * TAU); c.stroke(); }
      if (o.icon) { c.font = '900 ' + (r * 1.1).toFixed(1) + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#3b2414'; c.fillText(o.icon, p.x, cy + 1); }
    });
  };
  function roundRect(c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  iso.roundRect = roundRect;
  function groundEllipsePath(c, p, rT) { c.ellipse(p.x, p.y, rT * HW * SQ2 * K, rT * HH * SQ2 * K, 0, 0, TAU); }
  iso.groundCircle = function (x, y, r, o) {
    o = o || EMPTY;
    iso.addGround(x, y, function (c, p) {
      var col = o.color || '#ff5a3c', pulse = o.pulse ? 0.75 + 0.25 * Math.sin(iso.time * 10) : 1;
      c.globalAlpha = (o.alpha == null ? 0.85 : o.alpha) * pulse;
      if (o.fill !== 0) { c.fillStyle = rgba(col, o.fill == null ? 0.18 : o.fill); c.beginPath(); groundEllipsePath(c, p, r); c.fill(); }
      if (o.progress != null) { c.fillStyle = rgba(col, 0.35); c.beginPath(); groundEllipsePath(c, p, r * clamp(o.progress, 0, 1)); c.fill(); }
      c.lineWidth = (o.width || 3) * K; c.strokeStyle = col;
      if (o.dash) c.setLineDash([10 * K, 7 * K]);
      if (o.dash) c.lineDashOffset = -iso.time * 30;
      c.beginPath(); groundEllipsePath(c, p, r); c.stroke();
      c.setLineDash([]); c.globalAlpha = 1;
    });
  };
  iso.groundLine = function (x0, y0, x1, y1, o) {
    o = o || EMPTY;
    iso.addGround(x0, y0, function (c) {
      var w = (o.width || 0.8) / 2, dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L * w, ny = dx / L * w;
      var col = o.color || '#ff5a3c', pulse = o.pulse === false ? 1 : 0.8 + 0.2 * Math.sin(iso.time * 12);
      function quad(f) {
        var ex = x0 + dx * f, ey = y0 + dy * f, a = iso.toScreen(x0 + nx, y0 + ny, 0, {}), b = iso.toScreen(ex + nx, ey + ny, 0, {}), cc = iso.toScreen(ex - nx, ey - ny, 0, {}), d = iso.toScreen(x0 - nx, y0 - ny, 0, {});
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(cc.x, cc.y); c.lineTo(d.x, d.y); c.closePath();
      }
      c.globalAlpha = (o.alpha == null ? 0.8 : o.alpha) * pulse;
      quad(1); c.fillStyle = rgba(col, 0.2); c.fill(); c.lineWidth = 2.5 * K; c.strokeStyle = col; c.setLineDash([9 * K, 6 * K]); c.stroke(); c.setLineDash([]);
      if (o.progress != null) { quad(clamp(o.progress, 0, 1)); c.fillStyle = rgba(col, 0.4); c.fill(); }
      c.globalAlpha = 1;
    });
  };
  iso.targetMarker = function (x, y, o) {
    o = o || EMPTY;
    iso.addGround(x, y, function (c, p) {
      var r = (o.r || 0.55), rx = r * HW * SQ2 * K, ry = r * HH * SQ2 * K, rot = iso.time * 2.2, pul = 1 + 0.08 * Math.sin(iso.time * 9);
      c.lineWidth = 4 * K; c.lineCap = 'round'; c.strokeStyle = '#3b2414';
      for (var pass = 0; pass < 2; pass++) {
        if (pass) { c.lineWidth = 2.4 * K; c.strokeStyle = o.color || '#ff9f1a'; }
        c.beginPath();
        for (var q = 0; q < 4; q++) { var a = rot + q * Math.PI / 2; c.ellipse(p.x, p.y, rx * pul, ry * pul, 0, a - 0.42, a + 0.42); c.moveTo(p.x + Math.cos(a + Math.PI / 2 - 0.42) * rx * pul, p.y + Math.sin(a + Math.PI / 2 - 0.42) * ry * pul); }
        c.stroke();
      }
    });
  };
  iso.ringUnder = function (x, y, o) {
    o = o || EMPTY;
    iso.addGround(x, y, function (c, p) {
      var r = o.r || 0.42;
      c.globalAlpha = 0.55; c.lineWidth = 3 * K; c.strokeStyle = o.color || '#ff9f1a';
      c.beginPath(); groundEllipsePath(c, p, r); c.stroke();
      c.globalAlpha = 0.16; c.fillStyle = o.color || '#ff9f1a'; c.fill(); c.globalAlpha = 1;
    });
  };

  // =========================================================================
  // NIGHT LIGHTING
  // =========================================================================
  /* iso.setNight(darkness 0..1, colour '#0c1838')   0 turns the pass off
     iso.light(x, y, z, radiusTiles, opts)           submit each frame; opts { color '#ffd27a', intensity 1, flicker 0.08 }
     The pass darkens terrain and objects (not overlays) and cuts soft light holes; warm glow is added on top. */
  var night = { dark: 0, color: '#0c1838' }, lights = [], lightCv = null;
  iso.setNight = function (d, col) { night.dark = d || 0; if (col) night.color = col; };
  iso.light = function (x, y, z, r, o) { lights.push({ x: x, y: y, z: z || 0, r: r || 3, o: o || EMPTY }); };
  function drawNight() {
    if (night.dark <= 0 || !hasDOM) return;
    var lw = Math.ceil(iso.W / 2), lh = Math.ceil(iso.H / 2);
    if (!lightCv) lightCv = newCanvas(lw, lh);
    if (lightCv.width !== lw || lightCv.height !== lh) { lightCv.width = lw; lightCv.height = lh; }
    var c = lightCv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, lw, lh);
    c.fillStyle = rgba(night.color, night.dark); c.fillRect(0, 0, lw, lh);
    c.globalCompositeOperation = 'destination-out';
    var q, L, s, r, fl;
    for (q = 0; q < lights.length; q++) {
      L = lights[q]; s = iso.toScreen(L.x, L.y, L.z, {});
      fl = 1 + (L.o.flicker == null ? 0.06 : L.o.flicker) * Math.sin(iso.time * 13 + q * 1.7) * Math.sin(iso.time * 7.3 + q);
      r = L.r * HW * SQ2 * K * fl / 2;
      c.save(); c.translate(s.x / 2, s.y / 2); c.scale(1, 0.62);
      var g = c.createRadialGradient(0, 0, 0, 0, 0, r);
      var inten = clamp(L.o.intensity == null ? 1 : L.o.intensity, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,' + inten + ')'); g.addColorStop(0.5, 'rgba(0,0,0,' + (inten * 0.75) + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.restore();
    }
    var P = iso.pixelScale;
    ctx.setTransform(P, 0, 0, P, 0, 0); ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lightCv, 0, 0, lw, lh, 0, 0, iso.W, iso.H);
    ctx.globalCompositeOperation = 'lighter';
    for (q = 0; q < lights.length; q++) {
      L = lights[q]; s = iso.toScreen(L.x, L.y, L.z, {});
      r = L.r * HW * SQ2 * K * 0.6;
      ctx.save(); ctx.translate(s.x, s.y); ctx.scale(1, 0.7);
      var g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g2.addColorStop(0, rgba(L.o.color || '#ffd27a', 0.28 * (L.o.intensity == null ? 1 : L.o.intensity) * night.dark)); g2.addColorStop(1, rgba(L.o.color || '#ffd27a', 0));
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // =========================================================================
  // FRAME
  // =========================================================================
  /* iso.beginFrame(dt)  dt = real seconds since the last frame (0 while paused). Processes SQ.artQueue,
                         moves the camera, ages particles/decals/text, clears the frame lists.
     iso.flush()         draws the whole frame (see DRAW LIST).
     iso.stats           { sprites, placeholders, items, particles, decals, chunks (cached), chunksBuilt and buildMs (this frame),
                           ms (CPU time of beginFrame..flush, includes chunk builds) } for the last frame */
  iso.stats = { sprites: 0, placeholders: 0, items: 0, particles: 0, decals: 0, chunks: 0, chunksBuilt: 0, buildMs: 0, ms: 0 };
  iso.beginFrame = function (dt) {
    dt = Math.min(dt || 0, 0.1);
    iso.dt = dt; iso.time += dt; iso.frame++;
    processArtQueue();
    camUpdate(dt);
    updateParticles(dt); updateDecals(dt); updateTexts(dt);
    nPool = 0; seq = 0; objList.length = 0; groundList.length = 0; overList.length = 0; shadowList.length = 0; xrayList.length = 0; lights.length = 0;
    var st = iso.stats; st.sprites = 0; st.placeholders = 0; st.chunksBuilt = 0; st.buildMs = 0;
    frameStart = now();
  };
  var frameStart = 0;
  function cmp(a, b) { return a.d - b.d || a.s - b.s; }
  function callFn(it) {
    var P = iso.pixelScale, s = iso.toScreen(it.x, it.y, it.z, {});
    ctx.setTransform(P, 0, 0, P, 0, 0);
    ctx.globalAlpha = 1;
    fnArg.x = s.x; fnArg.y = s.y; fnArg.k = K; fnArg.t = iso.time; fnArg.item = it;
    ctx.save(); it.fn(ctx, fnArg); ctx.restore();
  }
  var fnArg = { x: 0, y: 0, k: 1, t: 0, item: null };
  iso.flush = function () {
    if (!ctx) return;
    var P = iso.pixelScale, q, it;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = opt.background; ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawTerrain();
    // sprite shadows (auto) are gathered before the ground layer is drawn
    for (q = 0; q < objList.length; q++) {
      it = objList[q];
      if (it.type !== T_SPRITE) continue;
      var o = it.o, en = art.get(it.id);
      var sh = o.shadow, r, alpha = 0.3;
      if (sh === false) continue;
      if (typeof sh === 'number') r = sh;
      else if (en && en.puppet === 'creature') r = Math.min(1.2, en.drawHeight * en.cell[0] / en.cell[1] / 150);
      else if (en && (en.shadow != null || en.footprint != null)) { r = en.shadow != null ? en.shadow : en.footprint * 0.5; alpha = 0.24; }
      else if (sh || it.z > 0.02) r = en ? Math.min(1.2, en.drawHeight * en.cell[0] / en.cell[1] / 150) : 0.4;
      else continue;
      if (!(r > 0)) continue;
      if (typeof sh !== 'number') r *= (o.scale || 1);
      spriteShadow(it.x, it.y, it.z, r, alpha);
    }
    ctx.setTransform(P, 0, 0, P, 0, 0);
    drawDecals();
    for (q = 0; q < groundList.length; q++) callFn(groundList[q]);
    // shadows in one path
    if (shadowList.length) {
      ctx.setTransform(P, 0, 0, P, 0, 0);
      ctx.fillStyle = 'rgba(45,35,15,1)';
      for (q = 0; q < shadowList.length; q += 5) {
        var sx = shadowList[q], sy = shadowList[q + 1], sz = shadowList[q + 2], sr = shadowList[q + 3], sa = shadowList[q + 4];
        var f = 1 / (1 + sz * 0.8), s = iso.toScreen(sx, sy, 0, tmpP);
        ctx.globalAlpha = sa * f;
        ctx.beginPath(); ctx.ellipse(s.x, s.y, sr * HW * SQ2 * K * f, sr * HH * SQ2 * K * f, 0, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // objects
    submitParticles();
    objList.sort(cmp);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    for (q = 0; q < objList.length; q++) {
      it = objList[q];
      if (it.type === T_SPRITE) drawSpriteItem(it);
      else if (it.type === T_FN) callFn(it);
      else if (it.type === T_CLIFF) drawCliffItem(it);
      else if (it.type === T_PART) drawParticle(it);
    }
    for (q = 0; q < xrayList.length; q++) drawSpriteItem(xrayList[q], 0.38);
    drawNight();
    // overlays
    for (q = 0; q < overList.length; q++) { it = overList[q]; if (it.type === T_SPRITE) drawSpriteItem(it); else callFn(it); }
    for (q = 0; q < says.length; q++) { var sy2 = says[q], src = sy2.o.follow || sy2; drawBubble(sy2.text, src.x, src.y, src.z || 0, sy2.o, sy2.age, sy2.life); }
    for (q = 0; q < texts.length; q++) drawFloatText(texts[q]);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    var st = iso.stats;
    st.items = nPool; st.particles = parts.alive; st.decals = decals.list.length; st.ms = Math.round((now() - frameStart) * 100) / 100;
  };

  // =========================================================================
  // MINIMAP
  // =========================================================================
  /* iso.renderMinimap(opts) -> { canvas, w, h, scale, toMini(x, y) -> {x, y} (logical minimap px) }
       opts { width 180 (logical px; height = width / 2), scale iso.pixelScale (device px per logical px),
              explored: Uint8Array | Array (w*h, truthy = seen) | function (i, j) -> bool,
              dim 0.55 (how far unexplored tiles fade toward dimColor), dimColor '#a7b4b0', canvas (reuse) }
     The minimap is the same diamond the player sees, one colour per tile, soft edges. Redraw when
     exploration changes (cheap: one putImageData + one drawImage). */
  var miniSrc = null;
  iso.renderMinimap = function (o) {
    o = o || {};
    if (!T.ready || !hasDOM) return null;
    var w = T.w, h = T.h, W = o.width || 180, S = o.scale || iso.pixelScale;
    var cv = o.canvas || newCanvas(W * S, W / 2 * S);
    if (cv.width !== Math.ceil(W * S) || cv.height !== Math.ceil(W / 2 * S)) { cv.width = Math.ceil(W * S); cv.height = Math.ceil(W / 2 * S); }
    if (!miniSrc || miniSrc.width !== w || miniSrc.height !== h) miniSrc = newCanvas(w, h);
    var mc = miniSrc.getContext('2d'), img = mc.createImageData(w, h), d = img.data;
    var cols = T.list.map(function (s) { return parseColor(s.mini || (s.elev ? (s.top || s.base) : s.base)); });
    var dimC = parseColor(o.dimColor || '#a7b4b0'), dim = o.dim == null ? 0.55 : o.dim, ex = o.explored;
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) {
      var idx = j * w + i, c = cols[T.kind[idx]], r = c[0], g = c[1], b = c[2];
      if (T.elev[idx] > 0) { r = Math.min(255, r + 18); g = Math.min(255, g + 18); b = Math.min(255, b + 10); }
      var seen = !ex || (typeof ex === 'function' ? ex(i, j) : ex[idx]);
      if (!seen) { r = r + (dimC[0] - r) * dim; g = g + (dimC[1] - g) * dim; b = b + (dimC[2] - b) * dim; }
      var n = (hash(i, j, 900) - 0.5) * 10;
      d[idx * 4] = r + n; d[idx * 4 + 1] = g + n; d[idx * 4 + 2] = b + n; d[idx * 4 + 3] = 255;
    }
    mc.putImageData(img, 0, 0);
    var c2 = cv.getContext('2d'), m = W / ((w + h) * HW) * S;
    c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cv.width, cv.height);
    c2.imageSmoothingEnabled = o.smooth !== false;
    c2.setTransform(HW * m, HH * m, -HW * m, HH * m, h * HW * m, 0);
    c2.drawImage(miniSrc, 0, 0);
    c2.setTransform(1, 0, 0, 1, 0, 0);
    var mm = W / ((w + h) * HW);
    return { canvas: cv, w: W, h: W / 2, scale: S,
             toMini: function (x, y) { return { x: (x - y) * HW * mm + h * HW * mm, y: (x + y) * HH * mm }; } };
  };

  // =========================================================================
  // BUILT-IN ART (priority 0) — the owner's existing images, plus code-drawn sticker stand-ins
  // =========================================================================
  var BUILTIN = [
    { id: 'hero.capy', src: 'assets/capy-driver-sprite.png', cell: [640, 573], anchor: [318, 566], drawHeight: 90 },
    { id: 'hero.sparkle', src: 'assets/snack-rally/racers/sparkle.png', offset: [56, 15], cell: [400, 482], anchor: [200, 474], drawHeight: 94 },
    { id: 'enemy.cub', src: 'assets/cheetahs/normal.png', offset: [36, 149], cell: [560, 340], anchor: [290, 334], drawHeight: 76 },
    { id: 'enemy.sprinter', src: 'assets/cheetahs/swift.png', offset: [42, 203], cell: [540, 234], anchor: [280, 228], drawHeight: 60 },
    { id: 'enemy.bruiser', src: 'assets/cheetahs/tanky.png', offset: [50, 144], cell: [532, 333], anchor: [270, 328], drawHeight: 90 },
    { id: 'enemy.slinger', src: 'assets/cheetahs/normal.png', offset: [36, 149], cell: [560, 340], anchor: [290, 334], drawHeight: 72 },
    { id: 'enemy.king', src: 'assets/cheetahs/boss.png', offset: [42, 57], cell: [542, 496], anchor: [280, 490], drawHeight: 190 },
    { id: 'building.palace', shadow: 1.35, src: 'assets/landmarks/snack-palace.png', offset: [46, 46], cell: [422, 414], anchor: [211, 398], drawHeight: 230, puppet: 'static' },
    { id: 'building.portal', shadow: 0.7, src: 'assets/landmarks/cheetah-portal.png', offset: [38, 19], cell: [332, 459], anchor: [166, 452], drawHeight: 170, puppet: 'static' },
    { id: 'tower.snacker', src: 'assets/capy-reference/berry-slinger.png', offset: [102, 117], cell: [436, 406], anchor: [218, 398], drawHeight: 92 },
    { id: 'tower.chill', src: 'assets/capy-reference/chill-capy.png', offset: [140, 96], cell: [410, 453], anchor: [205, 445], drawHeight: 96 },
    { id: 'tower.mortar', src: 'assets/capy-reference/melon-mortar.png', offset: [60, 102], cell: [520, 483], anchor: [260, 475], drawHeight: 98 },
    { id: 'friend.momo', src: 'assets/moving-day/momo.png', offset: [14, 9], cell: [172, 242], anchor: [86, 238], drawHeight: 64 },
    { id: 'friend.pip', src: 'assets/moving-day/pip.png', offset: [12, 9], cell: [180, 243], anchor: [90, 239], drawHeight: 64 },
    { id: 'friend.coincat', src: 'assets/coin-cat-sprites-v3.png', offset: [104, 66], cell: [332, 480], anchor: [166, 474], drawHeight: 66 },
    { id: 'prop.bush', shadow: 0.42, src: 'assets/coin-cat-sprites-v3.png', offset: [76, 1073], cell: [436, 336], anchor: [218, 318], drawHeight: 58 },
    { id: 'prop.crate', shadow: 0.4, src: 'assets/coin-cat-sprites-v3.png', offset: [556, 630], cell: [362, 378], anchor: [181, 338], drawHeight: 56 }
  ];
  // code-drawn sticker stand-ins (replaced by the world art agent's sheets at a higher priority)
  function cel(c, path, base, dark, light, dx, dy) {
    dx = dx == null ? 7 : dx; dy = dy == null ? 8 : dy;
    c.save(); path(); c.clip();
    c.fillStyle = dark; c.fillRect(-2000, -2000, 5000, 5000);
    c.translate(-dx, -dy); c.fillStyle = base; path(); c.fill();
    c.restore();
  }
  function blobs(c, arr) { c.beginPath(); for (var q = 0; q < arr.length; q++) { c.moveTo(arr[q][0] + arr[q][2], arr[q][1]); c.arc(arr[q][0], arr[q][1], arr[q][2], 0, TAU); } }
  function shine(c, x, y, rx, ry, a) { c.fillStyle = 'rgba(255,255,255,' + (a || 0.55) + ')'; c.beginPath(); c.ellipse(x, y, rx, ry, -0.5, 0, TAU); c.fill(); }
  var PROC = {};
  PROC['prop.orangeTree'] = { shadow: 0.55, w: 200, h: 250, anchor: [100, 236], dh: 132, draw: function (c) {
    c.fillStyle = '#9b6437'; c.beginPath(); c.moveTo(84, 236); c.quadraticCurveTo(92, 180, 88, 140); c.lineTo(112, 140); c.quadraticCurveTo(108, 180, 118, 236); c.closePath(); c.fill();
    c.fillStyle = '#7a4c2a'; c.fillRect(104, 150, 8, 84);
    var can = [[100, 92, 70], [52, 118, 44], [148, 118, 44], [70, 62, 44], [132, 62, 44], [100, 140, 46]];
    cel(c, function () { blobs(c, can); }, '#5fb04a', '#3f8a3a', null, 10, 12);
    c.fillStyle = 'rgba(190,240,140,0.6)'; blobs(c, [[74, 52, 18], [108, 40, 14], [40, 104, 12]]); c.fill();
    var or = [[60, 96], [130, 84], [100, 128], [150, 128], [84, 64], [118, 112], [44, 132]];
    for (var q = 0; q < or.length; q++) { c.fillStyle = '#ff9f1a'; c.beginPath(); c.arc(or[q][0], or[q][1], 9, 0, TAU); c.fill(); c.fillStyle = '#e07a10'; c.beginPath(); c.arc(or[q][0] + 2, or[q][1] + 2, 6, 0, TAU); c.fill(); shine(c, or[q][0] - 3, or[q][1] - 3, 3, 2, 0.8); }
  } };
  PROC['prop.pine'] = { shadow: 0.5, w: 170, h: 250, anchor: [85, 238], dh: 140, draw: function (c) {
    c.fillStyle = '#8a5a32'; c.fillRect(74, 196, 22, 42);
    var tiers = [[85, 20, 50, 90], [85, 60, 66, 140], [85, 105, 80, 200]];
    for (var q = 0; q < 3; q++) {
      var t = tiers[q];
      (function (t) {
        var path = function () { c.beginPath(); c.moveTo(t[0], t[1]); c.quadraticCurveTo(t[0] + t[2] * 0.5, t[3] - 40, t[0] + t[2], t[3]); c.quadraticCurveTo(t[0], t[3] + 12, t[0] - t[2], t[3]); c.quadraticCurveTo(t[0] - t[2] * 0.5, t[3] - 40, t[0], t[1]); c.closePath(); };
        c.fillStyle = '#2f7d4a'; path(); c.fill();
        c.save(); path(); c.clip(); c.fillStyle = '#46a05c'; c.beginPath(); c.moveTo(t[0] - 4, t[1]); c.lineTo(t[0] - t[2] - 10, t[3]); c.lineTo(t[0] - 6, t[3]); c.closePath(); c.fill(); c.restore();
      })(t);
    }
  } };
  PROC['prop.boulder'] = { shadow: 0.45, w: 130, h: 96, anchor: [65, 86], dh: 54, draw: function (c) {
    var path = function () { c.beginPath(); c.moveTo(12, 84); c.quadraticCurveTo(4, 40, 40, 22); c.quadraticCurveTo(70, 4, 100, 24); c.quadraticCurveTo(128, 48, 118, 84); c.closePath(); };
    cel(c, path, '#b9b4ad', '#8f8a84', null, 10, 10);
    shine(c, 46, 36, 16, 8, 0.45);
    c.strokeStyle = 'rgba(80,70,60,0.5)'; c.lineWidth = 3; c.beginPath(); c.moveTo(70, 30); c.lineTo(78, 52); c.lineTo(72, 66); c.stroke();
  } };
  PROC['prop.hay'] = { shadow: 0.45, w: 130, h: 100, anchor: [65, 90], dh: 56, draw: function (c) {
    var path = function () { c.beginPath(); iso.roundRect(c, 8, 18, 114, 72, 26); };
    cel(c, path, '#f2c94c', '#d9a52e', null, 8, 8);
    c.strokeStyle = '#b07d1c'; c.lineWidth = 3;
    for (var q = 0; q < 6; q++) { c.beginPath(); c.moveTo(18 + q * 18, 26); c.quadraticCurveTo(22 + q * 18, 54, 16 + q * 18, 84); c.stroke(); }
    c.strokeStyle = '#9a4b2a'; c.lineWidth = 5; c.beginPath(); c.moveTo(40, 20); c.lineTo(40, 88); c.moveTo(90, 20); c.lineTo(90, 88); c.stroke();
  } };
  function fence(c, mirror) {
    c.save(); if (mirror) { c.translate(160, 0); c.scale(-1, 1); }
    c.strokeStyle = '#b77a45'; c.lineWidth = 10; c.lineCap = 'round';
    c.beginPath(); c.moveTo(14, 40); c.lineTo(146, 106); c.moveTo(14, 66); c.lineTo(146, 132); c.stroke();
    c.fillStyle = '#9a6437';
    var posts = [[14, 26], [80, 59], [146, 92]];
    for (var q = 0; q < 3; q++) { iso.roundRect(c, posts[q][0] - 8, posts[q][1], 16, 60, 6); c.fill(); }
    c.fillStyle = '#d39a62'; for (q = 0; q < 3; q++) { c.beginPath(); c.ellipse(posts[q][0], posts[q][1] + 2, 8, 4, 0, 0, TAU); c.fill(); }
    c.restore();
  }
  PROC['prop.fenceA'] = { shadow: 0.3, w: 160, h: 160, anchor: [80, 128], dh: 80, draw: function (c) { fence(c, false); } };
  PROC['prop.fenceB'] = { shadow: 0.3, w: 160, h: 160, anchor: [80, 128], dh: 80, draw: function (c) { fence(c, true); } };
  PROC['prop.tent'] = { shadow: 0.8, w: 190, h: 160, anchor: [95, 150], dh: 100, draw: function (c) {
    var path = function () { c.beginPath(); c.moveTo(95, 10); c.quadraticCurveTo(150, 80, 184, 148); c.lineTo(6, 148); c.quadraticCurveTo(40, 80, 95, 10); c.closePath(); };
    c.fillStyle = '#f6efe2'; path(); c.fill();
    c.save(); path(); c.clip(); c.fillStyle = '#e8553e';
    for (var q = -4; q < 6; q++) { c.beginPath(); c.moveTo(95, 10); c.lineTo(95 + q * 36, 160); c.lineTo(95 + q * 36 + 18, 160); c.closePath(); c.fill(); }
    c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(95, 0, 100, 160); c.restore();
    c.fillStyle = '#4a2c1a'; c.beginPath(); c.moveTo(95, 64); c.quadraticCurveTo(118, 110, 120, 148); c.lineTo(70, 148); c.quadraticCurveTo(72, 110, 95, 64); c.fill();
    c.fillStyle = '#ffd84a'; c.beginPath(); c.moveTo(95, 2); c.lineTo(122, 12); c.lineTo(95, 22); c.closePath(); c.fill();
  } };
  PROC['prop.cannon'] = { shadow: 0.55, w: 170, h: 130, anchor: [80, 118], dh: 70, draw: function (c) {
    c.fillStyle = '#9a6437'; iso.roundRect(c, 20, 66, 110, 34, 10); c.fill();
    var path = function () { c.beginPath(); c.moveTo(30, 52); c.lineTo(150, 30); c.quadraticCurveTo(166, 46, 154, 66); c.lineTo(40, 82); c.quadraticCurveTo(18, 70, 30, 52); c.closePath(); };
    cel(c, path, '#6b6f7a', '#4b4e57', null, 6, 8);
    c.fillStyle = '#2c2e34'; c.beginPath(); c.ellipse(156, 48, 8, 16, -0.2, 0, TAU); c.fill();
    shine(c, 80, 50, 26, 5, 0.35);
    for (var q = 0; q < 2; q++) { c.fillStyle = '#7a4c2a'; c.beginPath(); c.arc(42 + q * 72, 102, 20, 0, TAU); c.fill(); c.fillStyle = '#c98d54'; c.beginPath(); c.arc(42 + q * 72, 102, 9, 0, TAU); c.fill(); }
  } };
  PROC['prop.banner'] = { shadow: 0.15, w: 120, h: 220, anchor: [30, 210], dh: 120, draw: function (c) {
    c.fillStyle = '#7a4c2a'; c.fillRect(24, 14, 12, 196);
    c.fillStyle = '#ffd84a'; c.beginPath(); c.arc(30, 12, 9, 0, TAU); c.fill();
    var path = function () { c.beginPath(); c.moveTo(36, 26); c.quadraticCurveTo(80, 18, 112, 34); c.quadraticCurveTo(96, 60, 112, 88); c.quadraticCurveTo(80, 74, 36, 86); c.closePath(); };
    cel(c, path, '#ff9f1a', '#e07a10', null, 0, 8);
    c.fillStyle = '#fff3d6'; c.beginPath(); c.arc(68, 56, 13, 0, TAU); c.fill(); c.fillStyle = '#ff9f1a'; c.beginPath(); c.arc(68, 56, 8, 0, TAU); c.fill();
  } };
  PROC['prop.cage'] = { shadow: 0.6, w: 140, h: 160, anchor: [70, 148], dh: 92, draw: function (c) {
    c.fillStyle = 'rgba(255,240,210,0.25)'; iso.roundRect(c, 14, 30, 112, 116, 14); c.fill();
    c.fillStyle = '#9a6437'; iso.roundRect(c, 8, 132, 124, 18, 8); c.fill(); iso.roundRect(c, 8, 20, 124, 18, 8); c.fill();
    c.fillStyle = '#7a4c2a'; for (var q = 0; q < 6; q++) c.fillRect(18 + q * 20, 36, 8, 98);
    c.fillStyle = '#c98d54'; c.beginPath(); c.ellipse(70, 16, 16, 10, 0, 0, TAU); c.fill();
  } };
  PROC['prop.lantern'] = { shadow: 0.18, w: 80, h: 200, anchor: [40, 192], dh: 104, draw: function (c) {
    c.fillStyle = '#5b3b22'; c.fillRect(34, 60, 12, 132); c.fillRect(20, 182, 40, 10);
    c.fillStyle = '#3e2a1a'; iso.roundRect(c, 18, 14, 44, 10, 4); c.fill(); iso.roundRect(c, 20, 60, 40, 8, 3); c.fill();
    c.fillStyle = '#ffd36b'; iso.roundRect(c, 22, 22, 36, 40, 8); c.fill();
    c.fillStyle = '#fff4c2'; c.beginPath(); c.ellipse(40, 42, 9, 13, 0, 0, TAU); c.fill();
  } };
  PROC['prop.picnic'] = { w: 200, h: 120, anchor: [100, 72], dh: 66, draw: function (c) {
    c.save(); c.translate(100, 66); c.scale(1, 0.5); c.rotate(Math.PI / 4);
    c.fillStyle = '#fff6ea'; c.fillRect(-62, -62, 124, 124);
    c.fillStyle = '#e8553e'; for (var a = 0; a < 6; a++) for (var b = 0; b < 6; b++) if ((a + b) % 2 === 0) c.fillRect(-62 + a * 20.6, -62 + b * 20.6, 20.6, 20.6);
    c.restore();
    c.fillStyle = '#c98d54'; iso.roundRect(c, 112, 34, 46, 32, 8); c.fill();
    c.strokeStyle = '#9a6437'; c.lineWidth = 5; c.beginPath(); c.arc(135, 36, 16, Math.PI, 0); c.stroke();
    c.fillStyle = '#ff9f1a'; c.beginPath(); c.arc(64, 60, 9, 0, TAU); c.arc(80, 68, 8, 0, TAU); c.fill();
  } };
  PROC['prop.hideout'] = { shadow: 0.85, w: 220, h: 170, anchor: [110, 154], dh: 104, draw: function (c) {
    var dome = [[110, 86, 70], [52, 112, 42], [168, 112, 42], [76, 60, 40], [144, 60, 40], [110, 44, 40], [34, 136, 26], [186, 136, 26]];
    cel(c, function () { blobs(c, dome); c.rect(30, 110, 160, 44); }, '#5aa84a', '#3d8a3c', null, 8, 10);
    c.fillStyle = 'rgba(180,235,130,0.7)';
    for (var q = 0; q < 12; q++) { var a = q * 0.9, x = 110 + Math.cos(a) * (30 + q * 3), y = 70 + Math.sin(a) * (22 + q); c.beginPath(); c.ellipse(x, y, 9, 5, a, 0, TAU); c.fill(); }
    c.fillStyle = '#2b1a10'; c.beginPath(); c.moveTo(80, 154); c.quadraticCurveTo(80, 96, 110, 94); c.quadraticCurveTo(140, 96, 140, 154); c.closePath(); c.fill();
    c.fillStyle = '#ff8fb8'; [[60, 80], [160, 92], [120, 46], [44, 128]].forEach(function (f) { c.beginPath(); c.arc(f[0], f[1], 5, 0, TAU); c.fill(); });
    c.fillStyle = '#ffd23f'; [[60, 80], [160, 92], [120, 46], [44, 128]].forEach(function (f) { c.beginPath(); c.arc(f[0], f[1], 2, 0, TAU); c.fill(); });
  } };
  function blaster(c, col) {
    c.fillStyle = '#5b6170'; iso.roundRect(c, 4, 22, 18, 30, 6); c.fill();
    var path = function () { c.beginPath(); iso.roundRect(c, 10, 8, 92, 24, 11); };
    cel(c, path, col, mix(col, '#000000', 0.25), null, 0, 6);
    c.fillStyle = '#ff9f1a'; c.beginPath(); c.arc(40, 6, 13, 0, TAU); c.fill(); shine(c, 36, 2, 4, 3, 0.8);
    c.fillStyle = '#3b2414'; c.beginPath(); c.ellipse(102, 20, 5, 11, 0, 0, TAU); c.fill();
  }
  PROC['blaster.capy'] = { w: 112, h: 56, anchor: [14, 40], dh: 30, draw: function (c) { blaster(c, '#4a7fd6'); } };
  PROC['blaster.sparkle'] = { w: 112, h: 56, anchor: [14, 40], dh: 30, draw: function (c) { blaster(c, '#c77dff'); } };
  var ITEMS = ['orange', 'tangerine', 'melon', 'lemon', 'star', 'acorn', 'heart', 'bomb', 'weaponCrate', 'power', 'shield', 'zoom', 'magnet'];
  function drawItem(c, name) {
    switch (name) {
      case 'orange': case 'tangerine': {
        var r = name === 'orange' ? 40 : 32, col = name === 'orange' ? '#ff9f1a' : '#ff7a1a';
        cel(c, function () { c.beginPath(); c.arc(64, 70, r, 0, TAU); }, col, mix(col, '#a04000', 0.35), null, 6, 8);
        shine(c, 50, 54, 10, 6, 0.7);
        c.fillStyle = '#4fa63c'; c.beginPath(); c.ellipse(76, 70 - r, 14, 7, -0.5, 0, TAU); c.fill();
        c.fillStyle = '#7a4c2a'; c.fillRect(62, 70 - r - 8, 5, 10);
        break;
      }
      case 'melon':
        cel(c, function () { c.beginPath(); c.arc(64, 66, 44, 0, TAU); }, '#6cc24a', '#3f8a3a', null, 6, 8);
        c.strokeStyle = '#2f6e2f'; c.lineWidth = 6; for (var q = -2; q <= 2; q++) { c.beginPath(); c.ellipse(64, 66, Math.abs(q) * 14 + 4, 44, 0, -1.4, 1.4); c.stroke(); }
        shine(c, 46, 44, 10, 6, 0.6);
        break;
      case 'lemon':
        cel(c, function () { c.beginPath(); c.ellipse(64, 66, 46, 32, -0.3, 0, TAU); }, '#ffe14a', '#e0b52a', null, 5, 7);
        shine(c, 48, 52, 12, 6, 0.7);
        break;
      case 'star': case 'power':
        star(c, 64, 66, 48, 5, 0.5); c.fillStyle = name === 'power' ? '#ff8a1a' : '#ffd84a'; c.fill();
        star(c, 60, 62, 30, 5, 0.5); c.fillStyle = name === 'power' ? '#ffc04a' : '#fff0a0'; c.fill();
        if (name === 'power') { c.fillStyle = '#ffffff'; c.beginPath(); c.arc(56, 56, 7, 0, TAU); c.fill(); }
        break;
      case 'acorn':
        cel(c, function () { c.beginPath(); c.ellipse(64, 78, 30, 36, 0, 0, TAU); }, '#c98d54', '#9a6437', null, 5, 6);
        c.fillStyle = '#7a4c2a'; c.beginPath(); c.ellipse(64, 50, 38, 20, 0, Math.PI, 0); c.lineTo(102, 54); c.quadraticCurveTo(64, 66, 26, 54); c.fill();
        c.fillRect(60, 22, 8, 16);
        break;
      case 'heart':
        var hp = function () { c.beginPath(); c.moveTo(64, 108); c.bezierCurveTo(10, 70, 14, 20, 64, 40); c.bezierCurveTo(114, 20, 118, 70, 64, 108); c.closePath(); };
        cel(c, hp, '#ff4a6a', '#d02a4a', null, 6, 8); shine(c, 44, 46, 10, 7, 0.7);
        break;
      case 'bomb':
        cel(c, function () { c.beginPath(); c.arc(64, 72, 42, 0, TAU); }, '#3f9a3a', '#2a6e2a', null, 6, 8);
        c.strokeStyle = '#a6e07a'; c.lineWidth = 5; for (q = -1; q <= 1; q++) { c.beginPath(); c.ellipse(64, 72, Math.abs(q) * 18 + 6, 42, 0, -1.2, 1.2); c.stroke(); }
        c.strokeStyle = '#7a4c2a'; c.lineWidth = 6; c.beginPath(); c.moveTo(64, 30); c.quadraticCurveTo(74, 12, 92, 14); c.stroke();
        star(c, 96, 12, 12, 5, 0.45); c.fillStyle = '#ffd84a'; c.fill();
        break;
      case 'weaponCrate':
        cel(c, function () { c.beginPath(); iso.roundRect(c, 18, 24, 92, 84, 12); }, '#c98d54', '#9a6437', null, 6, 8);
        c.strokeStyle = '#7a4c2a'; c.lineWidth = 6; c.strokeRect(26, 32, 76, 68);
        c.fillStyle = '#ff9f1a'; c.beginPath(); c.arc(64, 66, 20, 0, TAU); c.fill();
        c.fillStyle = '#fff3d6'; c.font = '900 30px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', 64, 68);
        break;
      case 'shield':
        c.fillStyle = 'rgba(160,230,255,0.55)'; c.beginPath(); c.arc(64, 66, 46, 0, TAU); c.fill();
        c.strokeStyle = '#7fd6ff'; c.lineWidth = 5; c.stroke();
        shine(c, 46, 46, 14, 8, 0.85); c.fillStyle = 'rgba(255,170,240,0.35)'; c.beginPath(); c.arc(80, 82, 16, 0, TAU); c.fill();
        break;
      case 'zoom':
        c.fillStyle = '#5ad1ff'; c.beginPath(); c.moveTo(72, 12); c.lineTo(32, 72); c.lineTo(60, 72); c.lineTo(50, 118); c.lineTo(96, 52); c.lineTo(68, 52); c.closePath(); c.fill();
        c.fillStyle = '#c8f2ff'; c.beginPath(); c.moveTo(68, 22); c.lineTo(42, 64); c.lineTo(56, 64); c.closePath(); c.fill();
        break;
      case 'magnet':
        c.lineCap = 'butt'; c.strokeStyle = '#ff4a4a'; c.lineWidth = 26; c.beginPath(); c.arc(64, 56, 32, Math.PI, 0); c.lineTo(96, 96); c.moveTo(32, 56); c.lineTo(32, 96); c.stroke();
        c.fillStyle = '#e6eef5'; c.fillRect(19, 92, 26, 18); c.fillRect(83, 92, 26, 18);
        break;
    }
  }
  PROC['item.sheet'] = { cell: [128, 128], anchor: [64, 116], dh: 40, cols: ITEMS.length, make: function () {
    var cv = newCanvas(128 * ITEMS.length, 128), c = cv.getContext('2d');
    for (var q = 0; q < ITEMS.length; q++) {
      var one = iso.sticker(118, 118, function (cc) { cc.translate(-5, -5); drawItem(cc, ITEMS[q]); }, { outline: 5 });
      c.drawImage(one, q * 128 + (128 - one.width) / 2, (128 - one.height) / 2);
    }
    return cv;
  }, anims: (function () { var a = {}; ITEMS.forEach(function (n, q) { a[n] = { frames: [q], fps: 1 }; }); return a; })() };
  PROC['ui.logo'] = { w: 520, h: 150, anchor: [260, 150], dh: 120, draw: function (c) {
    c.font = '900 76px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round'; c.lineWidth = 18; c.strokeStyle = '#ffffff'; c.strokeText('Orange Squad', 260, 78);
    var g = c.createLinearGradient(0, 40, 0, 110); g.addColorStop(0, '#ffc04a'); g.addColorStop(1, '#ff7a1a');
    c.fillStyle = g; c.fillText('Orange Squad', 260, 78);
  } };
  PROC['ui.card'] = { w: 400, h: 300, anchor: [200, 300], dh: 300, draw: function (c) {
    var g = c.createLinearGradient(0, 0, 0, 300); g.addColorStop(0, '#9fdcff'); g.addColorStop(1, '#86c95a');
    c.fillStyle = g; iso.roundRect(c, 0, 0, 400, 300, 30); c.fill();
    c.font = '900 52px ' + FONT; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = 12; c.strokeStyle = '#fff'; c.strokeText('Orange Squad', 200, 160);
    c.fillStyle = '#ff8a1a'; c.fillText('Orange Squad', 200, 160);
  } };
  function registerBuiltins() {
    var q;
    for (q = 0; q < BUILTIN.length; q++) { var b = BUILTIN[q], e = {}; for (var k in b) e[k] = b[k]; e.priority = 0; e.faces = 'right'; e.anims = { idle: { frames: [0], fps: 1 } }; e.builtin = true; art.register(e); }
    Object.keys(PROC).forEach(function (id) {
      var p = PROC[id];
      var e = { id: id, priority: 0, builtin: true, faces: 'right', puppet: 'static', shadow: p.shadow };
      if (p.make) { e.canvas = p.make; e.cell = p.cell; e.anchor = p.anchor; e.drawHeight = p.dh; e.cols = p.cols; e.anims = p.anims; }
      else {
        var ol = 6;
        e.canvas = function () { return iso.sticker(p.w, p.h, p.draw, { outline: ol }); };
        e.cell = [p.w + ol * 2, p.h + ol * 2]; e.anchor = [p.anchor[0] + ol, p.anchor[1] + ol]; e.drawHeight = p.dh * (p.h + ol * 2) / p.h;
        e.anims = { idle: { frames: [0], fps: 1 } };
      }
      art.register(e);
    });
  }
  registerBuiltins();
  processArtQueue();
})();
