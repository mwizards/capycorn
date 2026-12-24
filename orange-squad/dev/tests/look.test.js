/* Orange Squad: the look lane (terrain.js + fx.js) without a browser.
   Runs in its own VM context (fresh SQ) so loading terrain/fx here never doubles the hooks the skeleton test loads.
   Drawing goes to a recording stub of SQ.iso: these tests prove every effect runs on real sim events, stays inside its
   pools and never throws, and that the dressing keeps off paths and objectives. How it looks: orange-squad/dev/shot.sh. */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '../..');
var FILES = ['core.js', 'map.js', 'sim.js', 'heroes.js', 'enemies.js', 'allies.js', 'maps.js', 'missions.js', 'bot.js'];

var box = null;
function sandbox() {
  if (box) return box;
  var ctx = vm.createContext({ console: console, setTimeout: setTimeout, clearTimeout: clearTimeout });
  function load(rel) { var f = path.join(ROOT, rel); vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }); }
  FILES.forEach(function (f) { if (fs.existsSync(path.join(ROOT, f))) load(f); });
  fs.readdirSync(path.join(ROOT, 'art')).filter(function (f) { return /\.js$/.test(f); }).sort().forEach(function (f) { try { load('art/' + f); } catch (e) { /* art is optional here */ } });
  load('iso.js'); load('terrain.js'); load('fx.js');
  box = { ctx: ctx, SQ: ctx.SQ, real: ctx.SQ.iso };
  return box;
}

// a stub iso that counts what the effects ask for (and answers the few questions they ask)
function stubIso(SQ) {
  var queue = SQ.artQueue || [], art = {};
  queue.forEach(function (e) { if (e && e.id && e.cell && e.anchor) art[e.id] = { id: e.id, status: 'ok', cell: e.cell, anchor: e.anchor, drawHeight: e.drawHeight || e.cell[1], names: e.names, anims: e.anims || {}, priority: e.priority || 0 }; });
  var calls = {}, real = box.real;
  function count(k) { calls[k] = (calls[k] || 0) + 1; }
  var I = {
    time: 0, dt: 1 / 60, W: 960, H: 540, pixelScale: 1, font: 'sans-serif', cam: { x: 10, y: 10, zoom: 1 },
    calls: calls, fns: [],
    onScreen: function () { return true; },
    viewBounds: function () { return { x0: -5, y0: -5, x1: 60, y1: 60 }; },
    edgePoint: function () { return { x: 480, y: 540, angle: 1.5, inside: false }; },
    toScreen: function (x, y, z, out) { out = out || {}; out.x = (x - y) * 40; out.y = (x + y) * 20 - (z || 0) * 40; return out; },
    art: { get: function (id) { return art[id] || null; } },
    util: { rgba: real && real.util ? real.util.rgba : function () { return 'rgba(0,0,0,0)'; } },
    newCanvas: null
  };
  ['emit', 'burst', 'decal', 'floatText', 'say', 'bubble', 'sprite', 'shadow', 'camShake', 'light', 'ring', 'groundCircle', 'groundLine', 'roundRect', 'setBackground'].forEach(function (k) { I[k] = function () { count(k); }; });
  ['add', 'addGround', 'addOverlay'].forEach(function (k) { I[k] = function (x, y, z, fn) { count(k); I.fns.push(typeof z === 'function' ? z : fn); }; });
  I.getBackground = function () { return '#000'; };
  I.sticker = function () { return {}; };
  return I;
}
// a 2D context that accepts every call
function fakeCtx() {
  var store = {};
  var stub = new Proxy(function () {}, {
    get: function (t, k) {
      if (k in store) return store[k];
      if (k === 'measureText') return function (s) { return { width: String(s).length * 7 }; };
      if (k === Symbol.toPrimitive) return function () { return 0; };
      return stub;
    },
    set: function (t, k, v) { store[k] = v; return true; },
    apply: function () { return stub; }
  });
  return stub;
}

module.exports = function (T) {
  T.test('look: every mission map gets a theme, a full terrain grid, styles for every tile and an off-field frame', function () {
    var B = sandbox(), SQ = B.SQ, TR = SQ.terrain;
    var ids = SQ.missions.all().map(function (m) { return m.id; });
    T.ok(ids.length >= 2, 'missions registered: ' + ids);
    var themes = {};
    ids.forEach(function (id) {
      var st = SQ.sim.create({ mission: id, seed: 1 }), map = st.map, th = TR.themeId(map);
      T.ok(TR.themes[th], id + ' theme ' + th);
      themes[th] = 1;
      var g = TR.grid(map), sty = TR.stylesFor(map);
      T.eq(g.w, map.w); T.eq(g.h, map.h);
      for (var j = 0; j < g.h; j++) for (var i = 0; i < g.w; i++) {
        var k = g.get(i, j);
        var sk = typeof k === 'string' && (sty[k] || B.real.terrainStyles[k]);
        T.ok(sk && (sk.base || (B.real.terrainStyles[k] || {}).base), id + ' tile ' + i + ',' + j + ' has a style: ' + k);
      }
      var a = TR.scatter(map), b = TR.scatter(map);
      T.ok(a.length > 10, id + ' frame decor: ' + a.length);
      T.eq(JSON.stringify(a), JSON.stringify(b), id + ' frame is deterministic');
      a.forEach(function (p) { T.ok(p.x < 0 || p.y < 0 || p.x > map.w || p.y > map.h, id + ' frame decor stays off the playfield'); });
    });
    if (SQ.missions.has('king')) T.eq(TR.themeId(SQ.sim.create({ mission: 'king', seed: 1 }).map), 'arena', 'the boss fight is in the arena');
    if (SQ.missions.has('moonlight')) T.eq(TR.themeId(SQ.sim.create({ mission: 'moonlight', seed: 1 }).map), 'night', 'moonlight is a night map');
    T.log('themes in use: ' + Object.keys(themes).join(', '));
  });

  T.test('look: dressing is deterministic and never sits on paths, bridges, walls, objectives or starts', function () {
    var B = sandbox(), SQ = B.SQ, TR = SQ.terrain;
    SQ.missions.all().forEach(function (m) {
      var st = SQ.sim.create({ mission: m.id, seed: 1 }), map = st.map, W = map.w;
      var d = TR.dress(map, st.structures), d2 = TR.dress(map, st.structures);
      T.eq(JSON.stringify(d), JSON.stringify(d2), m.id + ' deterministic');
      T.ok(d.length > 20, m.id + ' dressing items: ' + d.length);
      var counts = {};
      d.forEach(function (it) {
        counts[it.kind] = (counts[it.kind] || 0) + 1;
        var i = Math.floor(it.x), j = Math.floor(it.y), k = map.kinds[map.terrain[j * W + i]];
        T.ok(i >= 0 && j >= 0 && i < map.w && j < map.h, m.id + ' inside the map');
        if (it.kind === 'pile' || it.kind === 'top') { T.ok(k === 'rock' || k === 'cliff', m.id + ' piles sit on rock'); return; }
        if (it.kind === 'lily') { T.ok(k === 'shallow' || k === 'deep', m.id + ' lilies float on water'); return; }
        T.ok(k !== 'path' && k !== 'bridge' && k !== 'shallow' && k !== 'deep', m.id + ' ' + it.kind + ' not on ' + k + ' at ' + it.x.toFixed(1) + ',' + it.y.toFixed(1));
        T.ok(!map.sblock[j * W + i], m.id + ' ' + it.kind + ' not on a wall');
        st.structures.forEach(function (s) {
          if (s.type === 'fence' || s.type === 'crate' || s.type === 'orangeTree') return;
          T.ok(Math.hypot(it.x - s.x, it.y - s.y) > 1.2, m.id + ' ' + it.kind + ' clear of ' + s.type + ' at ' + s.x + ',' + s.y);
        });
        map.starts.forEach(function (p) { T.ok(Math.hypot(it.x - p.x, it.y - p.y) > 2, m.id + ' clear of the hero start'); });
      });
      T.log(m.id + ' ' + TR.themeId(map) + ': ' + JSON.stringify(counts));
    });
  });

  T.test('look: fx has an effect for every visible event in the contract (and the speech bubbles)', function () {
    var SQ = sandbox().SQ, on = {};
    SQ.fx.all().forEach(function (d) { (Array.isArray(d.on) ? d.on : [d.on]).forEach(function (n) { on[n] = 1; }); });
    T.ok(SQ.fx.ids().length >= 40, 'effect kinds: ' + SQ.fx.ids().length);
    T.ok(SQ.fx.get('speech'), 'speech kind');
    ['say', 'shoot', 'special', 'projHit', 'projEnd', 'projBounce', 'projLand', 'splash', 'shake', 'enemySpawn', 'raidArrive', 'enemySplat', 'enemySucked',
      'enemyGone', 'enemyEscape', 'pounceWarn', 'pounce', 'enemyLost', 'enemyFound', 'enemyGiveUp', 'telegraph', 'shockwave', 'bossDefeated',
      'heroHurt', 'heroDizzy', 'heroRevive', 'heroRoll', 'heroHide', 'heroReveal', 'denShelter', 'denBare', 'denRegrow', 'heroHeal', 'shieldBlock',
      'levelUp', 'levelDown', 'powerUp', 'powerEnd', 'weaponGet', 'pickup', 'pickupExpire', 'snackStolen', 'snackSaved', 'snackDropped', 'snackLost',
      'structureHit', 'structureDestroyed', 'crateBreak', 'portalClosed', 'towerBuilt', 'towerUpgraded', 'padNeedOranges', 'treeShake', 'treeGrow',
      'cageOpen', 'friendFreed', 'friendJoin', 'friendHop', 'secretFound', 'missionStart', 'retry', 'waveClear', 'objectiveDone', 'win'
    ].forEach(function (n) { T.ok(on[n], 'an effect listens to ' + n); });
  });

  T.test('look: every effect runs on real sim events and on hand-made ones, stays in its pools and never throws', function () {
    var B = sandbox(), SQ = B.SQ, FX = SQ.fx, I = stubIso(SQ), ran = 0, seen = {};
    SQ.iso = I;
    try {
      FX.clear();
      var by = {};
      FX.all().forEach(function (d) { (Array.isArray(d.on) ? d.on : [d.on]).forEach(function (n) { (by[n] = by[n] || []).push(d); }); });
      function run(ev, st) {
        (by[ev.type] || []).forEach(function (d) { d.run(ev, st, I); ran++; });
        seen[ev.type] = 1;
      }
      ['picnic', 'grove', 'canyon', 'king'].forEach(function (id) {
        if (!SQ.missions.has(id)) return;
        var st = SQ.sim.create({ mission: id, seed: 3, players: 2, demo: true, spawn: 'cub:6,sprinter:2,bruiser:1,slinger:1', give: 'lobber' });
        for (var n = 0; n < 60 * 25; n++) {
          SQ.sim.step(st, []);
          for (var e = 0; e < st.events.length; e++) run(st.events[e], st);
          if (n % 3 === 0) { I.time += 3 / 60; I.dt = 3 / 60; FX.frame(st, SQ.render || {}); }
        }
        // hand-made events for what a short demo may not reach
        var h = st.heroes[0], e0 = { id: 9001, kind: 'enemy', type: 'king', boss: true, x: h.x + 3, y: h.y, vx: 0, vy: 0, face: 1 };
        var s0 = st.structures[0];
        [{ type: 'bossDefeated', enemy: e0, x: e0.x, y: e0.y }, { type: 'portalClosed', s: s0, x: h.x + 2, y: h.y + 2 },
          { type: 'towerBuilt', tower: { x: h.x, y: h.y + 2 }, pad: {}, hero: h }, { type: 'heroRevive', hero: h, by: st.heroes[1], hug: true },
          { type: 'splash', x: h.x, y: h.y, r: 2.2, team: 'hero', weapon: 'melonbomb', big: true }, { type: 'splash', x: h.x, y: h.y, r: 1, team: 'enemy', weapon: 'acorn' },
          { type: 'secretFound', secret: { x: h.x, y: h.y }, hero: h, found: 1, total: 3 }, { type: 'treeShake', tree: { id: 77, x: 3, y: 3 } },
          { type: 'denBare', den: { x: 4, y: 4 } }, { type: 'denRegrow', den: { x: 4, y: 4 } }, { type: 'heroHide', hero: h, den: { x: 4, y: 4 } },
          { type: 'powerUp', hero: h, power: 'magnet' }, { type: 'powerUp', hero: h, power: 'shield' }, { type: 'weaponGet', hero: h, weapon: 'bouncer' },
          { type: 'padNeedOranges', pad: { id: 5, x: 2, y: 2 }, cost: 10, have: 3 }, { type: 'shockwave', x: 5, y: 5 }, { type: 'win' },
          { type: 'say', ent: h, text: 'Hey!' }, { type: 'enemyLost', enemy: e0 }, { type: 'enemyFound', enemy: e0 }, { type: 'enemyGiveUp', enemy: e0 },
          { type: 'cageOpen', s: { x: 6, y: 6 } }, { type: 'snackStolen', enemy: e0, x: 1, y: 1 }, { type: 'snackSaved', hero: h, x: 1, y: 1 }
        ].forEach(function (ev) { run(ev, st); });
        for (n = 0; n < 240; n++) { I.time += 1 / 60; I.dt = 1 / 60; FX.frame(st, SQ.render || {}); }
        T.eq(SQ.terrain._treeShake[77] != null, true, 'treeShake tells terrain when the tree was shaken');
      });
      // a storm: pools stay capped
      var st2 = SQ.sim.create({ mission: 'picnic', seed: 1 });
      for (var q = 0; q < 600; q++) run({ type: 'projHit', p: { weapon: 'lobber', vx: 1, vy: 0 }, x: 5, y: 5, z: 0.5, team: 'hero', on: 'enemy' }, st2);
      for (q = 0; q < 300; q++) run({ type: 'enemySplat', enemy: { boss: q % 50 === 0 }, x: 5, y: 5 }, st2);
      T.ok(FX.chunks.length <= 90, 'flying chunks pooled: ' + FX.chunks.length);
      T.ok(FX.anims.length <= 140, 'short effects capped: ' + FX.anims.length);
      // the queued draw callbacks run against a do-nothing context
      var c = fakeCtx(), drawn = 0;
      I.fns.slice(-4000).forEach(function (fn) { if (typeof fn === 'function') { fn(c, { x: 100, y: 100, k: 1, t: 1, item: null }); drawn++; } });
      T.ok(ran > 500, 'effects ran: ' + ran);
      T.ok(drawn > 100, 'draw callbacks ran: ' + drawn);
      T.log('events seen: ' + Object.keys(seen).length + ', effect runs: ' + ran + ', draws: ' + drawn + ', particles asked: ' + ((I.calls.emit || 0) + (I.calls.burst || 0)));
    } finally { SQ.iso = B.real; }
  });

  T.test('look: a hero behind a tall tree gets a silhouette in her own colour; in the open she does not', function () {
    var B = sandbox(), SQ = B.SQ, I = stubIso(SQ);
    SQ.iso = I;
    try {
      var st = SQ.sim.create({ mission: 'picnic', seed: 1 }), h = st.heroes[0], hen = I.art.get('hero.capy');
      T.ok(hen, 'hero art data');
      st.map.props.push({ sprite: 'prop.pine', x: h.x + 0.7, y: h.y + 0.7, r: 0.4, solid: true });
      T.ok(SQ.fx.occluders(st, h, hen, []).length >= 1, 'a pine right in front of the hero hides her');
      st.map.props.pop();
      st.map.props.push({ sprite: 'prop.pine', x: h.x - 1.5, y: h.y - 1.5, r: 0.4, solid: true });
      var occ = SQ.fx.occluders(st, h, hen, []).filter(function (o) { return o[1] === h.x - 1.5; });
      T.eq(occ.length, 0, 'a pine behind the hero does not');
      st.map.props.pop();
      var o = { anim: 'idle', t: 0, xray: true };
      st.map.props.push({ sprite: 'prop.pine', x: h.x + 0.7, y: h.y + 0.7, r: 0.4, solid: true });
      I.newCanvas = function () { return { width: 1, height: 1, getContext: function () { return fakeCtx(); } }; };
      var before = I.calls.addOverlay || 0;
      SQ.render.drawHero(st, h, SQ.render, o);
      T.eq(o.xray, false, 'no see-through ghost copy');
      T.ok((I.calls.addOverlay || 0) > before, 'a silhouette overlay was queued');
      st.map.props.pop();
    } finally { SQ.iso = B.real; }
  });
};
