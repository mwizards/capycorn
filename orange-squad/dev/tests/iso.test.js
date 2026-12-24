/* Orange Squad: iso.js (drawing engine) checks that need no DOM.
   Runs under the orange-squad dev runner (module.exports = function (T) {...}) or alone: node orange-squad/dev/tests/iso.test.js */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ISO = path.resolve(__dirname, '../../iso.js');
function freshIso() {
  globalThis.SQ = globalThis.SQ || {};
  delete globalThis.SQ.iso;
  globalThis.SQ.artQueue = [];
  vm.runInThisContext(fs.readFileSync(ISO, 'utf8'), { filename: ISO });
  return globalThis.SQ.iso;
}
module.exports = function (T) {
  var ok = T.ok || function (c, m) { if (!c) throw new Error(m || 'not ok'); };
  var near = T.near || function (a, b, e, m) { if (!(Math.abs(a - b) <= e)) throw new Error((m || 'near') + ': ' + a + ' vs ' + b); };

  T.test('iso: projection matches the bible and inverts exactly', function () {
    var iso = freshIso();
    var p = iso.project(3, 1, 0.5); near(p.x, 80, 1e-9, 'sx'); near(p.y, 60, 1e-9, 'sy');
    iso.camSnap(7.3, 11.9, 0.83);
    for (var q = 0; q < 200; q++) {
      var x = (q * 7.31) % 30, y = (q * 3.77) % 30, s = iso.toScreen(x, y, 0), w = iso.toWorld(s.x, s.y);
      near(w.x, x, 1e-9, 'x round trip'); near(w.y, y, 1e-9, 'y round trip');
    }
    iso.camSnap(10, 10, 1); var c = iso.toScreen(10, 10, 0);
    near(c.x, iso.W / 2, 0.01, 'centre x'); near(c.y, iso.H / 2, 0.01, 'centre y');
    var up = iso.toScreen(10, 10, 1); near(c.y - up.y, 40, 1e-9, 'one tile of height = 40 px');
  });

  T.test('iso: camFrame zooms out as two points spread and never past the base zoom', function () {
    var iso = freshIso();
    iso.camFrame([{ x: 10, y: 10 }, { x: 11, y: 10 }]); near(iso.cam.tzoom, 1, 1e-9, 'close together = base zoom');
    iso.camFrame([{ x: 5, y: 5 }, { x: 25, y: 5 }]); ok(iso.cam.tzoom < 1 && iso.cam.tzoom >= iso.cam.minZoom, 'spread = zoom out, clamped: ' + iso.cam.tzoom);
    iso.camFrame([[2, 2]], { zoom: 1.2 }); near(iso.cam.tzoom, 1.2, 1e-9, 'one point uses the base zoom');
    var e = iso.edgePoint(100, -100, 0, 30); ok(!e.inside && e.x >= 29 && e.x <= iso.W - 29 && e.y >= 29 && e.y <= iso.H - 29, 'edge point clamped on screen');
  });

  T.test('iso: setTerrain accepts rows+legend, tiles+names and get(); cliffs and shores precompute', function () {
    var iso = freshIso();
    var rows = ['gww', 'pcg', 'gbg'], legend = { g: 'grass', w: 'water', p: 'path', c: 'cliff', b: 'bridge' };
    iso.setTerrain({ rows: rows, legend: legend });
    var a = []; for (var j = 0; j < 3; j++) for (var i = 0; i < 3; i++) a.push(iso.terrainKindAt(i + 0.5, j + 0.5));
    iso.setTerrain({ w: 3, h: 3, get: function (i, j) { return legend[rows[j][i]]; } });
    var b = []; for (j = 0; j < 3; j++) for (i = 0; i < 3; i++) b.push(iso.terrainKindAt(i + 0.5, j + 0.5));
    var names = ['grass', 'water', 'path', 'cliff', 'bridge'];
    iso.setTerrain({ w: 3, h: 3, names: names, tiles: a.map(function (n) { return names.indexOf(n); }) });
    var c = []; for (j = 0; j < 3; j++) for (i = 0; i < 3; i++) c.push(iso.terrainKindAt(i + 0.5, j + 0.5));
    ok(a.join() === b.join() && b.join() === c.join(), 'same kinds: ' + a.join());
    ok(a[1] === 'water' && a[4] === 'cliff' && a[7] === 'bridge', 'kinds in place');
    ok(iso.terrainElevAt(1.5, 1.5) === 1 && iso.terrainElevAt(0.5, 0.5) === 0, 'cliff kind is elevation 1');
    ok(iso.terrain.cliffTiles.length === 1, 'one cliff occluder tile');
    ok(iso.terrain.shore.length > 0, 'shore blobs found next to water');
    ok(iso.terrainKindAt(-5, 1) === iso.terrainKindAt(0, 1), 'outside the map extends the edge tile');
    iso.setTerrain({ rows: rows, legend: legend }, { grass: { base: '#123456' } });
    ok(iso.terrain.styles.grass.base === '#123456' && iso.terrain.styles.grass.deco.length > 0, 'style override merges per field');
  });

  T.test('iso: art queue resolves by priority, late entries, failed loads fall back, anim fallback', function () {
    var iso = freshIso();
    var fake = function (w, h) { return { width: w, height: h }; };
    SQ.artQueue.push({ id: 'test.thing', canvas: fake(64, 64), cell: [64, 64], priority: 1, anims: { run: { frames: [0] } } });
    iso.beginFrame(0);
    ok(iso.art.get('test.thing').priority === 1, 'queued entry registered');
    SQ.artQueue.push({ id: 'test.thing', canvas: fake(128, 64), cell: [64, 64], priority: 9, anims: { run: { frames: [0, 1] }, dizzy: { frames: [1] } } });
    iso.beginFrame(0);
    ok(iso.art.get('test.thing').priority === 9, 'late higher-priority entry wins');
    SQ.artQueue.push({ id: 'test.thing', canvas: function () { throw new Error('boom'); }, cell: [64, 64], priority: 20 });
    var warn = console.warn; console.warn = function () {};
    iso.beginFrame(0);
    var got = iso.art.get('test.thing'); console.warn = warn;
    ok(got.priority === 9, 'a failed entry falls back to the next one');
    ok(iso.art.animFor('test.thing', 'charge') === 'run', 'charge falls back to run');
    ok(iso.art.animFor('test.thing', 'hurt') === 'dizzy', 'hurt falls back to dizzy');
    ok(iso.art.animFor('test.thing', 'dizzy') === 'dizzy', 'present anim plays');
    ['hero.capy', 'hero.sparkle', 'enemy.cub', 'enemy.king', 'building.palace', 'building.portal', 'tower.mortar', 'friend.coincat'].forEach(function (id) {
      ok(iso.art.entries[id] && iso.art.entries[id].some(function (e) { return e.builtin && e.priority === 0; }), 'built-in priority-0 entry for ' + id);
    });
    ok(iso.art.entries['prop.hideout'] && iso.art.entries['item.sheet'][0].anims.magnet, 'procedural stand-ins registered (hideout, item.sheet frames by name)');
  });

  T.test('iso: particles, decals and text age out', function () {
    var iso = freshIso();
    iso.burst('juice', 5, 5, 0.5, 30);
    iso.decal('splat', 5, 5, { life: 0.5 });
    iso.floatText('+1', 5, 5, 1, { life: 0.3 });
    iso.beginFrame(0.016);
    ok(iso.particles.alive === 30, 'alive after one frame: ' + iso.particles.alive);
    for (var q = 0; q < 120; q++) iso.beginFrame(0.05);
    ok(iso.particles.alive === 0, 'all juice landed and faded');
    ok(iso.decals.list.length === 0, 'decal faded');
    var maxZ = 0; iso.burst('confetti', 1, 1, 0, 5); iso.beginFrame(0.016);
    iso.particles.list.forEach(function (p) { if (p.alive && p.z > maxZ) maxZ = p.z; });
    ok(maxZ > 0, 'confetti flies up');
  });
};

if (require.main === module) {
  var tests = [], failed = 0;
  module.exports({ test: function (n, f) { tests.push([n, f]); } });
  tests.forEach(function (t) { try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + '\n     ' + e.message); } });
  console.log(failed ? failed + ' failed' : 'all ' + tests.length + ' passed');
  process.exit(failed ? 1 : 0);
}
