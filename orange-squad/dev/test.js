#!/usr/bin/env node
/* ORANGE SQUAD — dependency-free Node test runner.
   Usage:  node orange-squad/dev/test.js [nameFilter] [--quick] [--file=<part of test file name>]
   Loads the DOM-free game files into this Node context (classic scripts, shared globalThis.SQ),
   then every orange-squad/dev/tests/*.test.js. Exits non-zero on any failure.

   Test files are loaded with require(): either plain code that calls SQ.dev.test at load time,
     var t = SQ.dev;
     t.test('name', function () { t.ok(cond, 'msg'); t.eq(a, b, 'msg'); t.near(a, b, eps, 'msg'); });
   or module.exports = function (T) { T.test(...) } (T is SQ.dev).
   Helpers on SQ.dev:
     load(relPath)                       load another game file (relative to orange-squad/)
     quick                               true with --quick (use fewer seeds)
     log(...)                            print an indented line (timings, tuning numbers)
     map(rows, objects, extra)           register a throw-away map + mission; returns the mission id
     play({mission, players, difficulty, seed, maxSeconds, buddy, check}) -> {state, won, seconds, ms, steps, bad}
                                         runs a whole mission with bots driving every hero
     checkState(state) -> array of problems (NaN, actors inside blocked tiles)
     steps(state, n, inputsFn)           step n times; inputsFn(state) -> inputs array
   Fixture missions 'core.picnic' / 'core.grove' (dev/fixtures.js) are frozen copies of the skeleton stubs: engine
   tests use them so a lane rewriting the real missions never breaks another lane's tests.
   TRAPS: registries are global and shared by every test file. Never register over a real id (cub, orange, picnic...)
   in a test; use t.map() or your own unique ids. SQ.events listeners are global too: filter on the state argument
   and remove them (SQ.events.off) when the test ends.
*/
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '..');
var CORE_FILES = ['core.js', 'map.js', 'sim.js', 'heroes.js', 'enemies.js', 'allies.js', 'maps.js', 'missions.js', 'bot.js'];

var args = process.argv.slice(2);
var quick = args.indexOf('--quick') >= 0;
var fileFilter = (args.filter(function (a) { return a.indexOf('--file=') === 0; })[0] || '').slice(7);
var nameFilter = args.filter(function (a) { return a.charAt(0) !== '-'; })[0] || '';

function load(rel) {
  var file = path.join(ROOT, rel);
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
CORE_FILES.forEach(function (f) { if (fs.existsSync(path.join(ROOT, f))) load(f); });
// frozen copies of the skeleton's stub missions ('core.picnic', 'core.grove') for the engine tests
load('dev/fixtures.js');
// pure-data art files are DOM-free too
var artDir = path.join(ROOT, 'art');
if (fs.existsSync(artDir)) fs.readdirSync(artDir).filter(function (f) { return /\.js$/.test(f); }).sort().forEach(function (f) { try { load('art/' + f); } catch (e) { console.log('  (art file ' + f + ' failed to load: ' + e.message + ')'); } });

var SQ = globalThis.SQ;
var tests = [];
var dev = SQ.dev = {
  quick: quick,
  load: load,
  test: function (name, fn) { tests.push({ name: name, fn: fn, file: dev._file }); },
  ok: function (c, msg) { if (!c) throw new Error('assert failed: ' + (msg || '')); },
  eq: function (a, b, msg) { if (a !== b) throw new Error('expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a) + ' : ' + (msg || '')); },
  near: function (a, b, eps, msg) { if (!(Math.abs(a - b) <= eps)) throw new Error('expected ~' + b + ' got ' + a + ' : ' + (msg || '')); },
  log: function () { console.log('      ' + Array.prototype.slice.call(arguments).join(' ')); },
  _n: 0,
  map: function (rows, objects, extra) {
    var id = 't' + (++dev._n);
    SQ.maps.register(id, { name: id, rows: rows, objects: objects || [] });
    SQ.missions.register(id, Object.assign({ name: id, type: 'assault', map: id, intro: 0, snacks: 0, objectives: [{ type: 'custom', check: function () { return false; } }] }, extra || {}));
    return id;
  },
  checkState: function (st) {
    var bad = [], MAP = SQ.map, MASK = SQ.MASK;
    function chk(e, mask, what) {
      if (!isFinite(e.x) || !isFinite(e.y)) { bad.push(what + ' NaN'); return; }
      var i = Math.floor(e.x), j = Math.floor(e.y);
      if (MAP.blocked(st.map, i, j, mask)) bad.push(what + ' ' + e.type + ' inside blocked tile ' + i + ',' + j + ' at ' + e.x.toFixed(3) + ',' + e.y.toFixed(3));
    }
    st.heroes.forEach(function (h) { chk(h, MASK.HERO, 'hero'); });
    st.enemies.forEach(function (e) { if (!e.dead) chk(e, MASK.ENEMY, 'enemy'); });
    st.friends.forEach(function (f) { chk(f, MASK.HERO, 'friend'); });
    st.projectiles.forEach(function (p) { if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.z)) bad.push('projectile NaN'); });
    if (!isFinite(st.oranges)) bad.push('oranges NaN');
    return bad;
  },
  steps: function (st, n, inputsFn) {
    for (var i = 0; i < n; i++) SQ.sim.step(st, inputsFn ? inputsFn(st) : []);
  },
  play: function (o) {
    var st = SQ.sim.create({ mission: o.mission, players: o.players || 1, difficulty: o.difficulty || 'chill', seed: o.seed || 1, demo: true, buddy: !!o.buddy });
    var max = Math.round((o.maxSeconds || 600) * 60), bad = [], t0 = Date.now(), n = 0, maxEnemies = 0;
    for (n = 0; n < max && !st.result; n++) {
      SQ.sim.step(st, []);
      if (st.enemies.length > maxEnemies) maxEnemies = st.enemies.length;
      if (o.check !== false && n % 30 === 0) { var b = dev.checkState(st); if (b.length) { bad = bad.concat(b); if (bad.length > 5) break; } }
    }
    return { state: st, won: !!(st.result && st.result.win), seconds: st.t, ms: Date.now() - t0, steps: n, bad: bad, maxEnemies: maxEnemies };
  }
};

var testDir = path.join(__dirname, 'tests');
var files = fs.existsSync(testDir) ? fs.readdirSync(testDir).filter(function (f) { return /\.test\.js$/.test(f); }).sort() : [];
files.forEach(function (f) {
  if (fileFilter && f.indexOf(fileFilter) < 0) return;
  dev._file = f;
  try {
    // test files are CommonJS-capable scripts: either call SQ.dev.test(...) at load, or export function (T) {...}
    var ex = require(path.join(testDir, f));
    if (typeof ex === 'function') ex(dev);
  } catch (e) { tests.push({ name: 'load ' + f, file: f, fn: function () { throw e; } }); }
});

var pass = 0, fail = 0, t0 = Date.now(), lastFile = '';
tests.forEach(function (t) {
  if (nameFilter && t.name.indexOf(nameFilter) < 0) return;
  if (t.file !== lastFile) { console.log('\n' + t.file); lastFile = t.file; }
  var s = Date.now();
  try { t.fn(); pass++; console.log('  ok   ' + t.name + '  (' + (Date.now() - s) + ' ms)'); }
  catch (e) { fail++; console.log('  FAIL ' + t.name + '\n       ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n       ')); }
});
console.log('\n' + pass + ' passed, ' + fail + ' failed, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s' + (quick ? ' (quick)' : ''));
process.exit(fail ? 1 : 0);
