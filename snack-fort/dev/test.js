#!/usr/bin/env node
/* SNACK FORT - dependency-free Node test runner.  node snack-fort/dev/test.js [filter]
 * filter matches a test file name (all its tests run) or part of a test name.
 * tests/<name>.test.js:  module.exports = function (T) { T.test('name', function () {...}) }
 * The DOM-free files are loaded fresh (new SF) before each test FILE. Missing files are skipped (lanes land separately).
 * T: test ok eq near fail log SF load(rel) */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '..'), FILES = ['core.js', 'grid.js', 'nav.js', 'build.js', 'sim.js', 'progress.js', 'dev/forts.js'];
var filter = process.argv[2] || '', pass = 0, bad = [];
function load(rel) { var p = path.resolve(ROOT, rel); vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p }); }
fs.readdirSync(path.join(__dirname, 'tests')).filter(function (f) { return /\.test\.js$/.test(f); }).sort().forEach(function (f) {
  delete globalThis.SF; delete globalThis.SR;
  var tests = [], whole = !filter || f.indexOf(filter) >= 0;
  function die(m) { throw new Error(m); }
  var T = { get SF() { return globalThis.SF; }, test: function (n, fn) { tests.push([n, fn]); }, load: load, fail: die, log: function () { console.log('      ' + [].slice.call(arguments).join(' ')); },
    ok: function (c, m) { if (!c) die(m || 'expected truthy'); }, eq: function (a, b, m) { if (a !== b) die((m || 'not equal') + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b)); },
    near: function (a, b, e, m) { if (!(Math.abs(a - b) <= e)) die((m || 'not near') + ': got ' + a + ', want ' + b + ' +-' + e); } };
  try { FILES.forEach(function (x) { if (fs.existsSync(path.join(ROOT, x))) load(x); }); require(path.join(__dirname, 'tests', f))(T); } catch (e) { bad.push(f + ' (load): ' + e.stack); console.log(f + '\n  FAIL to load: ' + e.stack); return; }
  tests = tests.filter(function (t) { return whole || t[0].indexOf(filter) >= 0; }); if (!tests.length) return;
  console.log(f);
  tests.forEach(function (t) { var t0 = Date.now(); try { t[1](); pass++; console.log('  ok   ' + t[0] + '  (' + (Date.now() - t0) + ' ms)'); } catch (e) { bad.push(f + ': ' + t[0]); console.log('  FAIL ' + t[0] + '\n       ' + e.message + '\n' + String(e.stack).split('\n').slice(1, 4).join('\n')); } });
});
console.log('\n' + pass + ' passed, ' + bad.length + ' failed'); process.exit(bad.length ? 1 : 0);
