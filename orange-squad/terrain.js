/* ORANGE SQUAD — terrain.js (LOOK LANE owns this file; with fx.js). Loaded after iso.js, before render.js.
   How each mission's ground looks, and the decoration that dresses it. DOM-free at load time (runs in Node).

   API (render.js calls these once per mission start; nothing else needs to):
     SQ.terrain.kinds          sim terrain id -> iso style name (themes may remap, e.g. the arena paves sand as cobbles)
     SQ.terrain.styles         style fields shared by every theme (merged over SQ.iso.terrainStyles)
     SQ.terrain.themes         theme id -> { styles, kinds, background, night, nightColor, frame, dress, reeds }
                               ids: meadow, grove, river, canyon, night, arena (+ aliases below)
     SQ.terrain.theme(map)     the theme object used for a map (map.theme, aliases, map id, night)
     SQ.terrain.themeId(map)   its id
     SQ.terrain.grid(map)      grid for SQ.iso.setTerrain; grass next to orange trees gets fallen oranges and leaves,
                               grass on a shoreline gets reeds (same colours, so the variants blend seamlessly)
     SQ.terrain.stylesFor(map) merged style overrides for the map's theme (+ those variants)
     SQ.terrain.scatter(map)   [{sprite,x,y,scale,flip}] the decorative frame OUTSIDE the map (forest, rocks, banners).
                               Deterministic; never on the playfield.
     SQ.terrain.propOpts(prop) iso.sprite opts for a map prop (organic props get a deterministic flip and size jitter)
     SQ.terrain.dress(map, structures) -> [{sprite,frame,x,y,scale,flip,kind}] decoration INSIDE the map (flower clumps,
                               grass tufts, reeds and cattails on shores, mushrooms, pebbles, lily pads, a fairy ring of
                               mushrooms round each secret). It never sits on paths, water crossings, blockers, objects,
                               starts, spawns or pads. Drawn by this file's 'renderWorld' hook (culled to the view).
   Procedural sticker art (house outline, priority 0 so a real sheet with the same id would replace it):
     deco.reeds, deco.flowers (frames 0 pink, 1 yellow, 2 lilac, 3 pale/night), deco.mushrooms (0 red, 1 brown),
     deco.stones (0 grey, 1 sand), deco.tuft (0 green, 1 dry gold). Small ground flora only; every character and every
     important object is the illustrated art from assets/orange-squad/.
   Hooks used: SQ.hooks 'renderWorld' (in-map dressing + lily pads), SQ.render.drawStructure.fence (picks fenceA/fenceB
   from the neighbouring fence tiles so runs join), SQ.render.drawStructure.orangeTree (flip/size jitter, shake sway).
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var T = SQ.terrain = SQ.terrain || {};
  var TAU = Math.PI * 2;

  function hash(i, j, k) {
    var h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul((k | 0) + 1, 2246822519)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  T.hash = hash;
  function assign(a) { for (var q = 1; q < arguments.length; q++) { var b = arguments[q]; if (b) for (var k in b) a[k] = b[k]; } return a; }

  // ------------------------------------------------------------------ kinds + shared styles
  T.kinds = { grass: 'grass', flowers: 'meadow', path: 'path', sand: 'sand', shallow: 'water', deep: 'deep',
    rock: 'rock', cliff: 'cliff', bridge: 'bridge', 'void': 'forest' };

  // '#' rock: a mossy stone outcrop (raised block). '^' cliff: a grassy earth ledge.
  T.styles = {
    rock: { prio: 5, elev: 1, base: '#86c95a', light: '#9fd96c', dark: '#6db349', top: '#b8b2a6', topLight: '#d8d3c8',
      side: '#a39b90', sideDark: '#857c71', strata: '#6b6259', edge: '#4a3f38', height: 20, mini: '#a9a397',
      deco: [{ t: 'pebble', d: 0.9, c: ['#9c958c', '#cfc9be', '#8d867c'] }, { t: 'tuft', d: 0.9, c: ['#6db349', '#8fcf5e'] },
        { t: 'clover', d: 0.5, c: ['#7cc35d'] }, { t: 'crack', d: 0.5, c: ['#7d756b'] }] },
    cliff: { height: 30 },
    path: { rim: null, lip: 'rgba(120,80,40,0.16)',
      deco: [{ t: 'pebble', d: 0.8, c: ['#c49a6a', '#d8b585', '#b48b5c'] }, { t: 'dots', d: 0.6, c: ['#c9a06b', '#f4dcae'] }, { t: 'crack', d: 0.12, c: ['#c4996a'] }] },
    water: { foam: '#ffffff' }
  };

  // ------------------------------------------------------------------ themes
  T.themes = {
    meadow: {
      background: '#79b957',
      frame: { back: { 'prop.pine': 8, 'prop.orangeTree': 2 }, front: { 'prop.bush': 7, 'prop.boulder': 2, 'deco.tuft': 2 } },
      dress: { flowers: 0.07, tuft: 0.06, bush: 0.014, mushrooms: 0.012, stones: 0.02 }, reeds: 0.7, flowerFrames: [0, 1, 2]
    },
    grove: {
      background: '#6aa84e',
      styles: {
        grass: { base: '#82c653', light: '#9ad668', dark: '#68ad41',
          deco: [{ t: 'tuft', d: 1.1, c: ['#5aa03e', '#a9dc74'] }, { t: 'clover', d: 0.35, c: ['#6fb84d', '#7cc35d'] },
            { t: 'leaf', d: 0.22, c: ['#e0a63a', '#5fa443', '#c98d2e'] }, { t: 'flower', d: 0.08, c: ['#ffffff', '#fff3c4'] }] },
        meadow: { base: '#93cf5d', light: '#acdc76', dark: '#79bb48',
          deco: [{ t: 'tuft', d: 0.7, c: ['#6fb24a', '#c4ea88'] }, { t: 'flower', d: 1.2, c: ['#ffffff', '#fff3c4', '#ffb347', '#ff9f1a'] }] },
        path: { base: '#e3b97c', light: '#f0d09a', dark: '#c99c62' }
      },
      frame: { back: { 'prop.orangeTree': 6, 'prop.pine': 4 }, front: { 'prop.bush': 6, 'prop.hay': 2, 'deco.tuft': 2 } },
      dress: { flowers: 0.06, tuft: 0.07, bush: 0.018, mushrooms: 0.02, stones: 0.01 }, reeds: 0.6, flowerFrames: [1, 0, 1]
    },
    river: {
      background: '#74b556',
      styles: {
        water: { base: '#4fbce8', light: '#94e3f6', deep: '#3aa6dc' },
        deep: { base: '#2f92d2', light: '#4fb4e6' },
        sand: { base: '#efd99a', light: '#f8e9bd', dark: '#dcc382' }
      },
      frame: { back: { 'prop.pine': 7, 'prop.orangeTree': 3 }, front: { 'prop.bush': 6, 'prop.boulder': 3, 'deco.tuft': 2 } },
      dress: { flowers: 0.06, tuft: 0.07, bush: 0.012, mushrooms: 0.01, stones: 0.02, lily: 0.16 }, reeds: 0.85, flowerFrames: [0, 2, 1]
    },
    canyon: {
      background: '#c9a46a',
      styles: {
        grass: { base: '#cdbd72', light: '#dccd8a', dark: '#b6a45c', lip: 'rgba(110,70,30,0.22)',
          deco: [{ t: 'tuft', d: 0.6, c: ['#a8984f', '#e3d48f', '#9aa04c'] }, { t: 'pebble', d: 0.35, c: ['#c4ab86', '#a98f6c'] }, { t: 'dots', d: 0.5, c: ['#b8a160'] }] },
        meadow: { base: '#c7c477', light: '#d8d58f', dark: '#aeb05f',
          deco: [{ t: 'tuft', d: 0.6, c: ['#9aa04c', '#e3d48f'] }, { t: 'flower', d: 0.6, c: ['#ffd23f', '#ff9f1a', '#ffffff'] }] },
        path: { base: '#d99d68', light: '#e8b787', dark: '#c4844f',
          deco: [{ t: 'pebble', d: 0.8, c: ['#b77a4a', '#c98d5c', '#a3683c'] }, { t: 'crack', d: 0.3, c: ['#a96c3e'] }, { t: 'dots', d: 0.5, c: ['#b97c4c'] }] },
        sand: { base: '#efcf94', light: '#f8e2b6', dark: '#dbb676' },
        rock: { top: '#e3ab6c', topLight: '#f2c890', side: '#d17d47', sideDark: '#b26136', strata: '#8e4726', edge: '#5b2e16', height: 46,
          base: '#cdbd72', light: '#dccd8a', dark: '#b6a45c', mini: '#d9965c',
          deco: [{ t: 'pebble', d: 0.7, c: ['#c98d5c', '#f0c890'] }, { t: 'tuft', d: 0.4, c: ['#a8984f', '#d3c47c'] }, { t: 'crack', d: 0.6, c: ['#b5733f'] }] },
        cliff: { top: '#d9b071', topLight: '#ecc78e', side: '#c9824e', sideDark: '#a8653a', strata: '#87482a', edge: '#5b2e16', height: 34,
          base: '#cdbd72', mini: '#d6a467', deco: [{ t: 'tuft', d: 0.6, c: ['#a8984f', '#e3d48f'] }, { t: 'pebble', d: 0.3, c: ['#c4ab86'] }] },
        water: { base: '#5ec0cf', light: '#9fe3e6', deep: '#44a6bd' },
        forest: { base: '#b9a466', light: '#c9b67c', dark: '#a38f55',
          deco: [{ t: 'tuft', d: 0.9, c: ['#9aa04c', '#c9bb72'] }, { t: 'pebble', d: 0.4, c: ['#b89a74'] }] }
      },
      frame: { back: { 'prop.boulder': 5, 'prop.pine': 3, 'deco.tuft': 2 }, front: { 'prop.boulder': 5, 'deco.stones': 3, 'deco.tuft': 3 } },
      dress: { flowers: 0.015, tuft: 0.08, bush: 0.006, mushrooms: 0, stones: 0.05 }, reeds: 0.35, flowerFrames: [1, 1, 0], dry: true, rockPile: false
    },
    night: {
      background: '#1f3528', night: 0.52, nightColor: '#0d1a44',
      styles: {
        grass: { base: '#67a865', light: '#7cbb78', dark: '#528f55',
          deco: [{ t: 'tuft', d: 1.0, c: ['#4d8a52', '#93cf8a'] }, { t: 'flower', d: 0.12, c: ['#ffffff', '#cfe3ff', '#e6d4ff'] }, { t: 'clover', d: 0.2, c: ['#5c9d5e'] }] },
        meadow: { base: '#72b06d', light: '#87c180', dark: '#5c9a5c',
          deco: [{ t: 'tuft', d: 0.6, c: ['#5c9d5e', '#a3d99a'] }, { t: 'flower', d: 1.1, c: ['#ffffff', '#cfe3ff', '#e6d4ff', '#fff3a8'] }] },
        path: { base: '#c9b08a', light: '#dac49f', dark: '#ae9570' },
        sand: { base: '#d8c79c', light: '#e6d8b4', dark: '#c0ae84' },
        water: { base: '#3f98c8', light: '#7cc6e6', deep: '#2f80b4', glint: '#fffbe0' },
        deep: { base: '#2b74ae', light: '#3f8fc4' },
        rock: { top: '#a9adb8', topLight: '#c9ccd5', side: '#8d909b', sideDark: '#70737e', strata: '#5b5e69', edge: '#3a3b44', mini: '#9a9ea8' },
        forest: { base: '#4f9450', light: '#62a862', dark: '#3f7e44' }
      },
      frame: { back: { 'prop.pine': 9, 'prop.orangeTree': 1 }, front: { 'prop.bush': 7, 'prop.boulder': 2, 'deco.mushrooms': 2 } },
      dress: { flowers: 0.05, tuft: 0.05, bush: 0.012, mushrooms: 0.035, stones: 0.015 }, reeds: 0.6, flowerFrames: [3, 3, 2]
    },
    arena: {
      background: '#5f9849',
      kinds: { sand: 'stone' },
      styles: {
        grass: { base: '#7dbd52', light: '#94cd66', dark: '#64a442',
          deco: [{ t: 'tuft', d: 1.0, c: ['#579a3c', '#a5d871'] }, { t: 'flower', d: 0.1, c: ['#ff5a7a', '#b98cff', '#ffffff'] }, { t: 'clover', d: 0.2, c: ['#6db349'] }] },
        meadow: { base: '#8bc95c', light: '#a2d672', dark: '#72b148',
          deco: [{ t: 'tuft', d: 0.6, c: ['#6fb24a', '#c4ea88'] }, { t: 'flower', d: 1.1, c: ['#ff5a7a', '#b98cff', '#ffd23f', '#ffffff'] }] },
        stone: { base: '#dccfb6', light: '#ece3d1', dark: '#c3b497', rim: '#a8987c', noise: 0.6,
          deco: [{ t: 'cobble', d: 1, c: ['#b3a385', '#f3ecde'] }] },
        rock: { top: '#a69fb3', topLight: '#c6c0d1', side: '#8a8298', sideDark: '#6e667c', strata: '#574f66', edge: '#3d3349', height: 40, mini: '#9b94a8' },
        path: { base: '#dcb886', light: '#ead0a5', dark: '#c49c69' }
      },
      frame: { back: { 'prop.pine': 5, 'prop.orangeTree': 2, 'prop.banner': 2, 'prop.boulder': 1 }, front: { 'prop.bush': 6, 'prop.boulder': 3, 'deco.flowers': 2 } },
      dress: { flowers: 0.05, tuft: 0.05, bush: 0.008, mushrooms: 0.01, stones: 0.02 }, reeds: 0.6, flowerFrames: [0, 2, 0], rockPile: false
    }
  };
  var ALIAS = { forest: 'grove', orchard: 'grove', orangeGrove: 'grove', bridges: 'river', lake: 'river', water: 'river',
    desert: 'canyon', rocky: 'canyon', rocks: 'canyon', moon: 'night', moonlight: 'night', dark: 'night',
    king: 'arena', boss: 'arena', portal: 'arena', castle: 'arena' };
  // when a map keeps the default theme, its mission's setting still shows
  var BY_MAP = { bridges: 'river', canyon: 'canyon', grove: 'grove', moonlight: 'night', king: 'arena' };
  T.themeAlias = ALIAS; T.themeByMap = BY_MAP;

  function missionNight(map) {
    var st = SQ.render && SQ.render.state;
    if (!st || st.map !== map || !st.mission) return false;
    var md = SQ.missions && SQ.missions.get(st.mission.id);
    return !!(md && md.night);
  }
  T.themeId = function (map) {
    var id = (map && map.theme) || 'meadow';
    id = ALIAS[id] || id;
    if (!T.themes[id]) id = 'meadow';
    if (map && BY_MAP[map.id] && (id === 'meadow' || map.id === 'king')) id = BY_MAP[map.id]; // the boss fight always gets the arena
    if (map && (map.night || missionNight(map))) id = 'night';
    return id;
  };
  T.theme = function (map) { return T.themes[T.themeId(map)] || T.themes.meadow; };

  // ------------------------------------------------------------------ grid with seamless variants
  var VARIANT_BASES = ['grass', 'meadow'];
  function isWaterKind(k) { return k === 'shallow' || k === 'deep'; }
  function treeSpots(map) {
    var out = [], st = SQ.render && SQ.render.state, i, j;
    if (st && st.map === map) st.structures.forEach(function (s) { if (s.type === 'orangeTree') out.push(s.x, s.y); });
    else {
      var def = SQ.maps && SQ.maps.get(map.id);
      if (def && def.rows) for (j = 0; j < def.rows.length; j++) for (i = 0; i < def.rows[j].length; i++) if (def.rows[j][i] === 'T') out.push(i + 0.5, j + 0.5);
      if (def && def.objects) def.objects.forEach(function (o) { if (o.type === 'orangeTree') out.push(o.x, o.y); });
    }
    map.props.forEach(function (p) { if (p.sprite === 'prop.orangeTree') out.push(p.x, p.y); });
    return out;
  }
  T.grid = function (map) {
    var th = T.theme(map), kinds = assign({}, T.kinds, th.kinds || {});
    var names = map.kinds.map(function (k) { return kinds[k] || 'grass'; });
    var W = map.w, H = map.h, n = W * H, tiles = new Array(n), i, j, q;
    for (q = 0; q < n; q++) tiles[q] = names[map.terrain[q]];
    function simKind(a, b) { if (a < 0 || b < 0 || a >= W || b >= H) return null; return map.kinds[map.terrain[b * W + a]]; }
    // fallen oranges and leaves under orange trees
    var tr = treeSpots(map);
    for (q = 0; q < tr.length; q += 2) {
      var tx = tr[q], ty = tr[q + 1];
      for (j = Math.floor(ty - 2); j <= Math.floor(ty + 2); j++) for (i = Math.floor(tx - 2); i <= Math.floor(tx + 2); i++) {
        if (i < 0 || j < 0 || i >= W || j >= H) continue;
        var d = Math.sqrt((i + 0.5 - tx) * (i + 0.5 - tx) + (j + 0.5 - ty) * (j + 0.5 - ty));
        if (d > 1.75) continue;
        var nm = tiles[j * W + i];
        if (VARIANT_BASES.indexOf(nm) >= 0) tiles[j * W + i] = nm + '~orch';
      }
    }
    // reeds along the shore
    var reeds = th.reeds == null ? 0.7 : th.reeds;
    for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
      var nm2 = tiles[j * W + i];
      if (VARIANT_BASES.indexOf(nm2) < 0) continue;
      var wet = false;
      for (var dj = -1; dj <= 1 && !wet; dj++) for (var di = -1; di <= 1; di++) if ((di || dj) && isWaterKind(simKind(i + di, j + dj))) { wet = true; break; }
      if (wet && hash(i, j, 901) < reeds) tiles[j * W + i] = nm2 + '~reed';
    }
    return { w: W, h: H, get: function (a, b) { return tiles[b * W + a]; } };
  };

  T.stylesFor = function (map) {
    var out = {}, k, f, th = T.theme(map);
    for (k in T.styles) out[k] = assign({}, T.styles[k]);
    if (th.styles) for (k in th.styles) { out[k] = out[k] || {}; for (f in th.styles[k]) out[k][f] = th.styles[k][f]; }
    var base = (SQ.iso && SQ.iso.terrainStyles) || {};
    VARIANT_BASES.forEach(function (b) {
      var full = assign({}, base[b] || base.grass || {}, out[b] || {}), deco = (full.deco || []).slice();
      var orch = th.dry ? ['#e08a2a', '#f0a040', '#c97520'] : ['#ff9f1a', '#ffb53d', '#ee8a14'];
      out[b + '~orch'] = assign({}, full, { deco: deco.filter(function (dc) { return dc.t !== 'flower'; }).concat([
        { t: 'pebble', d: 0.55, c: orch }, { t: 'leaf', d: 0.7, c: ['#5fa443', '#8bbf4a', '#4f9a3e', '#d8b54a'] }]) });
      var reedC = th.dry ? ['#a8984f', '#c9bb72', '#8f8a42'] : ['#4b9638', '#3d7f2e', '#6fb84d'];
      out[b + '~reed'] = assign({}, full, { deco: [{ t: 'tuft', d: 2.4, c: reedC }, { t: 'clover', d: 0.4, c: [reedC[0]] }].concat(
        deco.filter(function (dc) { return dc.t === 'flower'; }).map(function (dc) { return { t: 'flower', d: dc.d * 0.5, c: dc.c }; })) });
    });
    return out;
  };

  // ------------------------------------------------------------------ props: natural variety
  var ORGANIC = { 'prop.pine': [0.92, 0.2], 'prop.orangeTree': [0.94, 0.14], 'prop.bush': [0.88, 0.24], 'prop.boulder': [0.9, 0.22],
    'prop.hay': [0.95, 0.1], 'prop.picnic': [1, 0], 'deco.tuft': [0.85, 0.3], 'deco.flowers': [0.85, 0.3], 'deco.stones': [0.85, 0.3], 'deco.mushrooms': [0.85, 0.3] };
  T.propOpts = function (p) {
    var o = { scale: p.scale || 1, flip: !!p.flip }, g = ORGANIC[p.sprite];
    if (g) {
      var hx = Math.floor(p.x * 7), hy = Math.floor(p.y * 7);
      o.scale *= g[0] + g[1] * hash(hx, hy, 31);
      if (hash(hx, hy, 32) < 0.5) o.flip = !o.flip;
    }
    return o;
  };

  // ------------------------------------------------------------------ decorative frame outside the map
  function pickW(table, r) {
    var tot = 0, k; for (k in table) tot += table[k];
    r *= tot; for (k in table) { r -= table[k]; if (r < 0) return k; }
    return k;
  }
  var FRAME_SCALE = { 'prop.pine': [0.85, 0.4], 'prop.orangeTree': [0.85, 0.3], 'prop.boulder': [0.8, 0.5], 'prop.bush': [0.85, 0.4],
    'prop.hay': [0.85, 0.2], 'prop.banner': [0.9, 0.2], 'deco.tuft': [1.1, 0.5], 'deco.stones': [1.2, 0.6], 'deco.flowers': [1.1, 0.4], 'deco.mushrooms': [1.1, 0.4] };
  T.scatter = function (map) {
    var out = [], i, j, k, W = map.w, H = map.h, th = T.theme(map), fr = th.frame || T.themes.meadow.frame;
    function put(table, x, y, k2, h1) {
      var sp = pickW(table, hash(Math.floor(x * 5), Math.floor(y * 5), k2)), sc = FRAME_SCALE[sp] || [1, 0];
      if (sp === 'prop.banner' && h1 > 0) sp = 'prop.pine'; // banners only on the first row
      var o = { sprite: sp, x: x, y: y, scale: sc[0] + sc[1] * hash(Math.floor(x * 3), Math.floor(y * 3), k2 + 50), flip: hash(Math.floor(x * 3), Math.floor(y * 3), k2) < 0.5 };
      if (/^deco\.(flowers|stones|mushrooms|tuft)$/.test(sp)) o.frame = sp === 'deco.flowers' ? (th.flowerFrames || [0])[Math.floor(hash(Math.floor(x * 9), Math.floor(y * 9), 3) * 3) % 3] : sp === 'deco.stones' || sp === 'deco.tuft' ? (th.dry ? 1 : 0) : 0;
      out.push(o);
    }
    // back rows (beyond the top-right and top-left edges: behind everything)
    for (k = 0; k < 3; k++) {
      var d = 0.7 + k * 1.15;
      for (i = -3; i < W + 3; i += 1.25) put(fr.back, i + (hash(i * 4, k, 1) - 0.5) * 0.8, -d - hash(i * 4, k, 2) * 0.5, 4, k);
      for (j = -3; j < H + 3; j += 1.25) put(fr.back, -d - hash(k, j * 4, 2) * 0.5, j + (hash(k, j * 4, 1) - 0.5) * 0.8, 5, k);
    }
    // front rows (beyond the bottom edges: low things, so they never hide a hero for long)
    for (k = 0; k < 2; k++) {
      var e = 0.6 + k * 1.1;
      for (i = 0; i < W + 2; i += 1.1) put(fr.front, i + (hash(i * 7, k, 1) - 0.5) * 0.6, H + e, 6, 9);
      for (j = 0; j < H + 2; j += 1.1) put(fr.front, W + e, j + (hash(k, j * 7, 1) - 0.5) * 0.6, 7, 9);
    }
    // keep the playfield clear (a jittered point may never land inside)
    return out.filter(function (p) { return p.x < -0.05 || p.y < -0.05 || p.x > W + 0.05 || p.y > H + 0.05; });
  };

  // ------------------------------------------------------------------ in-map dressing
  T.dress = function (map, structures) {
    var th = T.theme(map), D = th.dress || T.themes.meadow.dress, W = map.w, H = map.h, out = [], i, j, q;
    var avoid = []; // [x, y, r]
    (structures || []).forEach(function (s) {
      var r = s.type === 'palace' ? 2.6 : s.type === 'portal' ? 2.2 : s.type === 'pad' ? 1.8 : s.type === 'hideout' ? 1.7 : s.type === 'cage' ? 1.6 : s.type === 'tent' ? 2 : (s.r || 0.5) + 0.8;
      avoid.push(s.x, s.y, r);
    });
    map.props.forEach(function (p) { avoid.push(p.x, p.y, (p.r || 0.4) + 0.75); });
    map.starts.forEach(function (p) { avoid.push(p.x, p.y, 2.2); });
    for (var sn in map.spawns) avoid.push(map.spawns[sn].x, map.spawns[sn].y, 1.5);
    var def = SQ.maps && SQ.maps.get(map.id);
    if (def && def.objects) def.objects.forEach(function (o) {
      if (o.type === 'pickup') avoid.push(o.x, o.y, 1.1);
      else if (o.type === 'pad' || o.type === 'heroStart') avoid.push(o.x, o.y, 2);
    });
    function clear(x, y) {
      for (var a = 0; a < avoid.length; a += 3) { var dx = x - avoid[a], dy = y - avoid[a + 1]; if (dx * dx + dy * dy < avoid[a + 2] * avoid[a + 2]) return false; }
      return true;
    }
    function kindAt(a, b) { if (a < 0 || b < 0 || a >= W || b >= H) return null; return map.kinds[map.terrain[b * W + a]]; }
    function free(a, b) { return a >= 0 && b >= 0 && a < W && b < H && !map.sblock[b * W + a] && !map.dblock[b * W + a]; }
    function nearKind(a, b, k, r) { for (var dj = -r; dj <= r; dj++) for (var di = -r; di <= r; di++) if (kindAt(a + di, b + dj) === k) return true; return false; }
    function nearWater(a, b) { return nearKind(a, b, 'shallow', 1) || nearKind(a, b, 'deep', 1); }
    var flowerFrames = th.flowerFrames || [0, 1, 2], dry = th.dry ? 1 : 0, sty = T.stylesFor(map);
    var rockZ = ((sty.rock && sty.rock.height) || 30) / 40, cliffZ = ((sty.cliff && sty.cliff.height) || 26) / 40;
    for (j = 0; j < H; j++) for (i = 0; i < W; i++) {
      var k = kindAt(i, j), x, y, h0 = hash(i, j, 700);
      if (k === 'rock' || k === 'cliff') {
        // rocky outcrops read as piles of the illustrated boulders; ledges get a little grass on top
        x = i + 0.5 + (hash(i, j, 730) - 0.5) * 0.3; y = j + 0.5 + (hash(i, j, 731) - 0.5) * 0.3;
        var flipR = hash(i, j, 732) < 0.5;
        if (k === 'rock' && th.rockPile !== false && h0 < 0.9) out.push({ sprite: 'prop.boulder', x: x, y: y, z: rockZ, scale: 0.7 + hash(i, j, 733) * 0.3, flip: flipR, kind: 'pile', shadow: false, depthBias: 0.08 });
        else if (h0 < (k === 'rock' ? 0.35 : 0.3)) out.push({ sprite: hash(i, j, 734) < 0.5 ? 'deco.tuft' : (dry ? 'deco.stones' : 'deco.flowers'), frame: dry ? 1 : flowerFrames[0], x: x, y: y, z: k === 'rock' ? rockZ : cliffZ, scale: 0.9, flip: flipR, kind: 'top', shadow: false, depthBias: 0.08 });
        continue;
      }
      if (k === 'shallow' || k === 'deep') {
        // lily pads on calm water near a shore (drawn flat by the dressing hook)
        var lil = D.lily != null ? D.lily : 0.06;
        if (h0 < lil * (k === 'deep' ? 0.4 : 1)) {
          x = i + 0.25 + hash(i, j, 701) * 0.5; y = j + 0.25 + hash(i, j, 702) * 0.5;
          if (!nearKind(i, j, 'bridge', 1)) out.push({ kind: 'lily', x: x, y: y, scale: 0.7 + hash(i, j, 703) * 0.5, rot: hash(i, j, 704) * TAU, flower: hash(i, j, 705) < 0.3 });
        }
        continue;
      }
      if (!(k === 'grass' || k === 'flowers' || (k === 'sand' && dry))) continue;
      if (!free(i, j) || nearKind(i, j, 'path', 0) || nearKind(i, j, 'bridge', 1)) continue;
      x = i + 0.2 + hash(i, j, 710) * 0.6; y = j + 0.2 + hash(i, j, 711) * 0.6;
      if (!clear(x, y)) continue;
      var onPathEdge = nearKind(i, j, 'path', 1);
      var flip = hash(i, j, 712) < 0.5, sc = 0.85 + hash(i, j, 713) * 0.3;
      if (nearWater(i, j)) {
        var rd = th.reeds == null ? 0.7 : th.reeds;
        if (h0 < rd * 0.55) out.push({ sprite: 'deco.reeds', x: x, y: y, scale: sc, flip: flip, kind: 'reeds' });
        continue;
      }
      var r = h0, acc = 0;
      if (r < (acc += (k === 'flowers' ? 2 : 1) * D.flowers)) out.push({ sprite: 'deco.flowers', frame: flowerFrames[Math.floor(hash(i, j, 714) * flowerFrames.length) % flowerFrames.length], x: x, y: y, scale: sc, flip: flip, kind: 'flowers' });
      else if (r < (acc += D.tuft)) out.push({ sprite: 'deco.tuft', frame: dry, x: x, y: y, scale: sc, flip: flip, kind: 'tuft' });
      else if (!onPathEdge && r < (acc += D.bush)) out.push({ sprite: 'prop.bush', x: x, y: y, scale: 0.7 + hash(i, j, 715) * 0.2, flip: flip, kind: 'bush' });
      else if (r < (acc += D.mushrooms)) out.push({ sprite: 'deco.mushrooms', frame: hash(i, j, 716) < 0.65 ? 0 : 1, x: x, y: y, scale: sc, flip: flip, kind: 'mushrooms' });
      else if (r < (acc += D.stones)) out.push({ sprite: 'deco.stones', frame: dry, x: x, y: y, scale: sc, flip: flip, kind: 'stones' });
    }
    // a fairy ring of little mushrooms round each secret spot: a landmark that makes a child curious
    (map.secrets || []).forEach(function (s, si) {
      var rr = Math.max(0.9, Math.min(1.5, (s.r || 1.2) * 0.8)), n = 7;
      for (q = 0; q < n; q++) {
        var a = q / n * TAU + hash(si, q, 720) * 0.4, x2 = s.x + Math.cos(a) * rr, y2 = s.y + Math.sin(a) * rr;
        var ti = Math.floor(x2), tj = Math.floor(y2), kk = kindAt(ti, tj);
        if (!free(ti, tj) || kk === 'path' || kk === 'shallow' || kk === 'deep' || kk === 'bridge') continue;
        out.push({ sprite: 'deco.mushrooms', frame: q % 3 === 0 ? 1 : 0, x: x2, y: y2, scale: 0.55 + hash(si, q, 721) * 0.2, flip: q % 2 === 0, kind: 'fairy', secret: si });
      }
    });
    return out;
  };

  // ------------------------------------------------------------------ procedural sticker art for small ground flora
  var OUT = '#4a2c1a';
  function sheet(cw, ch, n, ol, draw) {
    return function () {
      var I = SQ.iso, cv = I.newCanvas(cw * n, ch), c = cv.getContext('2d');
      for (var f = 0; f < n; f++) {
        var st = I.sticker(cw - ol * 2, ch - ol * 2, function (g) { draw(g, f, cw - ol * 2, ch - ol * 2); }, { outline: ol, color: OUT });
        c.drawImage(st, f * cw, 0);
      }
      return cv;
    };
  }
  function blade(c, x, y, h, lean, w, col) {
    c.fillStyle = col; c.beginPath();
    c.moveTo(x - w, y); c.quadraticCurveTo(x - w * 0.6 + lean * 0.3, y - h * 0.6, x + lean, y - h);
    c.quadraticCurveTo(x + w * 0.6 + lean * 0.3, y - h * 0.55, x + w, y); c.closePath(); c.fill();
  }
  function ell(c, x, y, rx, ry, col) { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); }
  var FLOWER_SETS = [['#ff8fb8', '#ffffff', '#ff5a7a'], ['#ffd23f', '#fff3a8', '#ffb347'], ['#b99cff', '#e6d4ff', '#9c7cf0'], ['#ffffff', '#cfe3ff', '#fff6c8']];
  T.artEntries = [
    { id: 'deco.reeds', cell: [120, 150], anchor: [60, 144], drawHeight: 75, priority: 0, puppet: 'static', anims: { idle: { frames: [0], fps: 1 } },
      canvas: sheet(120, 150, 1, 4, function (c, f, w, h) {
        var b = h - 3, cols = ['#4b9638', '#5fae45', '#3d7f2e', '#6fbf50', '#4b9638', '#5fae45', '#7cc95a'];
        var xs = [30, 40, 50, 58, 66, 76, 86], hs = [70, 104, 86, 124, 96, 110, 66], ln = [-22, -10, -4, 4, 8, 14, 24];
        for (var q = 0; q < xs.length; q++) blade(c, xs[q], b, hs[q], ln[q], 6, cols[q]);
        // cattails
        [[46, 118, -6], [70, 132, 6], [58, 96, 0]].forEach(function (t) {
          c.strokeStyle = '#6b8f3a'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(t[0], b); c.quadraticCurveTo(t[0], b - t[1] * 0.6, t[0] + t[2], b - t[1]); c.stroke();
          c.save(); c.translate(t[0] + t[2] * 0.95, b - t[1] + 12); c.rotate(t[2] * 0.02);
          ell(c, 0, 0, 7, 16, '#8a5530'); ell(c, -2.5, -5, 2.2, 7, '#b77a4a');
          c.strokeStyle = '#6b8f3a'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(0, -16); c.lineTo(0, -26); c.stroke(); c.restore();
        });
        for (q = 0; q < xs.length; q += 2) blade(c, xs[q] + 6, b, hs[q] * 0.55, -ln[q] * 0.6, 5, '#7cc95a');
      }) },
    { id: 'deco.flowers', cell: [72, 64], anchor: [36, 58], drawHeight: 32, priority: 0, puppet: 'static',
      anims: { idle: { frames: [0], fps: 1 }, pink: { frames: [0] }, yellow: { frames: [1] }, lilac: { frames: [2] }, pale: { frames: [3] } },
      canvas: sheet(72, 64, 4, 3, function (c, f, w, h) {
        var b = h - 3, set = FLOWER_SETS[f];
        blade(c, 18, b, 22, -8, 5, '#5fae45'); blade(c, 48, b, 24, 8, 5, '#4b9638'); blade(c, 33, b, 16, 2, 4, '#7cc95a');
        [[16, 26, 8, 0], [34, 18, 9, 1], [50, 28, 8, 2], [28, 34, 6, 1]].forEach(function (p) {
          c.strokeStyle = '#4b9638'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(p[0], b); c.lineTo(p[0], p[1]); c.stroke();
          var col = set[p[3] % 3 === 1 ? 1 : 0];
          for (var q = 0; q < 5; q++) { var a = q / 5 * TAU; ell(c, p[0] + Math.cos(a) * p[2] * 0.6, p[1] + Math.sin(a) * p[2] * 0.6, p[2] * 0.48, p[2] * 0.48, p[3] === 2 ? set[2] : col); }
          ell(c, p[0], p[1], p[2] * 0.32, p[2] * 0.32, f === 1 ? '#e0752d' : '#ffd23f');
        });
      }) },
    { id: 'deco.mushrooms', cell: [64, 60], anchor: [32, 54], drawHeight: 30, priority: 0, puppet: 'static',
      anims: { idle: { frames: [0], fps: 1 }, red: { frames: [0] }, brown: { frames: [1] } },
      canvas: sheet(64, 60, 2, 3, function (c, f, w, h) {
        var b = h - 3, cap = f ? '#c98d54' : '#ff5a4a', capD = f ? '#a86a3a' : '#d9392e';
        [[22, 30, 12, 1], [42, 22, 9, 0.8]].forEach(function (m) {
          c.fillStyle = '#fff3dc'; c.beginPath(); c.moveTo(m[0] - 5 * m[3], b); c.lineTo(m[0] - 4 * m[3], m[1]); c.lineTo(m[0] + 4 * m[3], m[1]); c.lineTo(m[0] + 5 * m[3], b); c.closePath(); c.fill();
          c.fillStyle = capD; c.beginPath(); c.ellipse(m[0], m[1] + 2, m[2], m[2] * 0.75, 0, Math.PI, 0); c.fill();
          c.fillStyle = cap; c.beginPath(); c.ellipse(m[0], m[1], m[2], m[2] * 0.72, 0, Math.PI, 0); c.fill();
          if (!f) { ell(c, m[0] - m[2] * 0.4, m[1] - m[2] * 0.35, 2.4 * m[3], 2 * m[3], '#ffffff'); ell(c, m[0] + m[2] * 0.35, m[1] - m[2] * 0.25, 2 * m[3], 1.7 * m[3], '#ffffff'); }
          else ell(c, m[0] - m[2] * 0.3, m[1] - m[2] * 0.4, 3 * m[3], 1.6 * m[3], '#e2ab6e');
        });
        blade(c, 10, b, 12, -4, 4, '#5fae45'); blade(c, 54, b, 10, 4, 4, '#5fae45');
      }) },
    { id: 'deco.stones', cell: [70, 46], anchor: [35, 40], drawHeight: 23, priority: 0, puppet: 'static',
      anims: { idle: { frames: [0], fps: 1 }, grey: { frames: [0] }, sand: { frames: [1] } },
      canvas: sheet(70, 46, 2, 3, function (c, f, w, h) {
        var b = h - 3, a = f ? ['#d9b98a', '#f0d8ad', '#b8956a'] : ['#a8a196', '#d2cdc3', '#8a8378'];
        [[22, b - 9, 14, 10], [44, b - 7, 11, 8], [33, b - 4, 8, 5]].forEach(function (s) {
          ell(c, s[0], s[1], s[2], s[3], a[0]); ell(c, s[0] - s[2] * 0.3, s[1] - s[3] * 0.35, s[2] * 0.45, s[3] * 0.35, a[1]);
          c.fillStyle = a[2]; c.beginPath(); c.ellipse(s[0], s[1] + s[3] * 0.3, s[2] * 0.95, s[3] * 0.6, 0, 0.2, Math.PI - 0.2); c.fill();
        });
      }) },
    { id: 'deco.tuft', cell: [64, 58], anchor: [32, 52], drawHeight: 29, priority: 0, puppet: 'static',
      anims: { idle: { frames: [0], fps: 1 }, green: { frames: [0] }, dry: { frames: [1] } },
      canvas: sheet(64, 58, 2, 3, function (c, f, w, h) {
        var b = h - 3, cols = f ? ['#c9b464', '#e3d48f', '#a8984f'] : ['#5fae45', '#7cc95a', '#4b9638'];
        [[12, 26, -10], [20, 38, -6], [28, 46, -1], [34, 40, 4], [42, 34, 8], [50, 24, 12], [26, 22, -4], [38, 26, 6]].forEach(function (p, q) { blade(c, p[0], b, p[1], p[2], 4.2, cols[q % 3]); });
      }) }
  ];
  SQ.artQueue = SQ.artQueue || [];
  T.artEntries.forEach(function (e) { SQ.artQueue.push(e); });

  // ------------------------------------------------------------------ drawing the dressing (renderWorld hook)
  var dressList = null, dressMap = null, dressTheme = null;
  T.dressFor = function (state) {
    var tid = T.themeId(state.map);
    if (dressMap !== state.map || dressTheme !== tid || !dressList) { dressMap = state.map; dressTheme = tid; dressList = T.dress(state.map, state.structures); }
    return dressList;
  };
  function drawLily(c, p, d) {
    var k = p.k, rx = 15 * k * d.scale, ry = rx * 0.5, a0 = d.rot, bob = Math.sin(p.t * 1.3 + d.rot * 3) * 1.2 * k;
    c.translate(p.x, p.y + bob);
    c.fillStyle = 'rgba(20,70,90,0.18)'; c.beginPath(); c.ellipse(1.5 * k, 2 * k, rx, ry, 0, 0, TAU); c.fill();
    c.fillStyle = '#4fa84a'; c.strokeStyle = '#2f6b31'; c.lineWidth = 1.6 * k;
    c.beginPath(); c.moveTo(0, 0);
    var nA = a0, gap = 0.5;
    c.ellipse(0, 0, rx, ry, 0, nA + gap / 2, nA - gap / 2 + TAU); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(200,240,160,0.55)'; c.lineWidth = 1 * k; c.beginPath();
    for (var q = 1; q < 5; q++) { var a = nA + q / 5 * TAU; c.moveTo(0, 0); c.lineTo(Math.cos(a) * rx * 0.7, Math.sin(a) * ry * 0.7); }
    c.stroke();
    if (d.flower) {
      for (q = 0; q < 6; q++) { var b = q / 6 * TAU; c.fillStyle = q % 2 ? '#ffd0e4' : '#ff9ec4'; c.beginPath(); c.ellipse(Math.cos(b) * 3.5 * k, -3 * k + Math.sin(b) * 1.8 * k, 3.4 * k, 2.2 * k, b, 0, TAU); c.fill(); }
      c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(0, -3 * k, 1.8 * k, 0, TAU); c.fill();
    }
  }
  function dressHook(state) {
    var I = SQ.iso; if (!I || !state || !state.map) return;
    var bg = T.theme(state.map).background;
    if (bg && I.setBackground && I.getBackground() !== bg) I.setBackground(bg);
    var list = T.dressFor(state), vb = I.viewBounds(90), q, d;
    for (q = 0; q < list.length; q++) {
      d = list[q];
      if (d.x < vb.x0 - 1 || d.x > vb.x1 + 1 || d.y < vb.y0 - 1 || d.y > vb.y1 + 1) continue;
      if (!I.onScreen(d.x, d.y, 0, 90)) continue;
      if (d.kind === 'lily') { (function (dd) { I.addGround(dd.x, dd.y, function (c, p) { drawLily(c, p, dd); }); })(d); continue; }
      if (!d.o) d.o = { frame: d.frame, scale: d.scale, flip: d.flip, shadow: d.shadow != null ? d.shadow : d.sprite === 'prop.bush' ? 0.28 : false, depthBias: d.depthBias != null ? d.depthBias : -0.3 };
      I.sprite(d.sprite, d.x, d.y, d.z || 0, d.o);
    }
  }
  if (SQ.hooks && SQ.hooks.add) SQ.hooks.add('renderWorld', dressHook, -20);

  // ------------------------------------------------------------------ structure restyles (chained, never replacing a lane's hook)
  SQ.render = SQ.render || {};
  var DS = SQ.render.drawStructure = SQ.render.drawStructure || {};
  function chain(table, key, fn) {
    var prev = table[key];
    table[key] = function (a, b, c, d) { if (prev && prev(a, b, c, d) === true) return true; return fn(a, b, c, d); };
  }
  // fences: fenceA runs along world x, fenceB along world y; pick by the neighbouring fence tiles so runs join
  chain(DS, 'fence', function (state, s, R) {
    if (s.dead) return true;
    var I = SQ.iso, i = Math.floor(s.x), j = Math.floor(s.y), alongX = false, alongY = false, L = state.structures;
    for (var q = 0; q < L.length; q++) {
      var o = L[q]; if (o === s || o.type !== 'fence' || o.dead) continue;
      var oi = Math.floor(o.x), oj = Math.floor(o.y);
      if (oj === j && Math.abs(oi - i) === 1) alongX = true;
      if (oi === i && Math.abs(oj - j) === 1) alongY = true;
    }
    var id = alongY && !alongX ? 'prop.fenceB' : 'prop.fenceA';
    var shake = s.hitT > 0 ? Math.sin(I.time * 70) * 3 * s.hitT / 0.12 : 0;
    I.sprite(id, s.x, s.y, 0, { ox: shake, shadow: false, flash: s.hitT > 0 ? 0.5 : 0 });
    return true;
  });
  // orange trees: each one a little different, and they sway when shaken
  /* T.treeLook(s) -> {scale, flip}: how an orange-tree structure is drawn (fx.js uses it to mask hero silhouettes) */
  T.treeLook = function (s) { var hx = Math.floor(s.x * 7), hy = Math.floor(s.y * 7); return { scale: 0.94 + 0.14 * hash(hx, hy, 31), flip: hash(hx, hy, 32) < 0.5 }; };
  chain(DS, 'orangeTree', function (state, s, R) {
    var I = SQ.iso, hx = Math.floor(s.x * 7), lk = T.treeLook(s);
    var c = T._treeShake[s.id], age = c != null ? I.time - c : 9;
    var sway = age < 0.8 ? Math.sin(age * 22) * 0.06 * (1 - age / 0.8) : Math.sin(I.time * 1.1 + hx) * 0.008;
    I.sprite(s.sprite || 'prop.orangeTree', s.x, s.y, 0, { scale: lk.scale, flip: lk.flip, rot: sway, ox: s.hitT > 0 ? Math.sin(I.time * 70) * 2 : 0 });
    return true;
  });
  T._treeShake = {}; // tree id -> iso.time of the last shake (set by fx.js on the live 'treeShake' event)
})();
