#!/usr/bin/env node
/* SNACK RALLY - dependency-free Node test runner.
 *   node snack-rally/dev/test.js            run every tests/*.test.js
 *   node snack-rally/dev/test.js items      only files or tests matching "items"
 * Each test file exports  module.exports = function (T) { T.test('name', fn) }.
 * The DOM-free game files are loaded fresh (new SR) before each test FILE.
 * T: test(name, fn), ok(cond, msg), eq(a, b, msg), near(a, b, eps, msg),
 *    fail(msg), log(...), SR (current namespace), load('snack-rally/x.js'
 *    or 'x.js') to load one more DOM-free file, race(config) -> new race,
 *    runRace(race, {maxSeconds, inputs(race), each(race)}) -> race,
 *    follower(race, kart, lat) -> input that steers along the track with gas,
 *    kid(race, kart, seed, opts) -> fn() giving a 7-year-old's input each step,
 *    finite(kart) -> true if no NaN in kart state, time(fn, n) -> ms/call. */
'use strict';
var fs = require('fs');
var path = require('path');
var vm = require('vm');

var ROOT = path.resolve(__dirname, '..');            /* snack-rally/ */
var SIM_FILES = ['core.js', 'racers.js', 'track.js', 'sim.js', 'tracks.js', 'items.js', 'ai.js'];
var filter = process.argv[2] || '';

function loadFile(rel) {
  var p = path.isAbsolute(rel) ? rel : path.resolve(ROOT, rel.replace(/^snack-rally\//, ''));
  vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
}
function freshSR() {
  delete globalThis.SR;
  SIM_FILES.forEach(function (f) { if (fs.existsSync(path.join(ROOT, f))) loadFile(f); });
  return globalThis.SR;
}

function AssertError(msg) { this.message = msg; this.stack = (new Error(msg)).stack; }
AssertError.prototype = Object.create(Error.prototype);

function makeT(file, results) {
  var tests = [];
  var T = {
    get SR() { return globalThis.SR; },
    test: function (name, fn) { tests.push({ name: name, fn: fn }); },
    ok: function (c, msg) { if (!c) throw new AssertError(msg || 'expected truthy'); },
    eq: function (a, b, msg) {
      if (a !== b) throw new AssertError((msg || 'not equal') + ': got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b));
    },
    near: function (a, b, eps, msg) {
      if (!(Math.abs(a - b) <= eps)) throw new AssertError((msg || 'not near') + ': got ' + a + ', want ' + b + ' +-' + eps);
    },
    fail: function (msg) { throw new AssertError(msg); },
    log: function () { console.log('      ' + Array.prototype.slice.call(arguments).join(' ')); },
    load: loadFile,
    race: function (cfg) { return globalThis.SR.sim.createRace(cfg); },
    runRace: function (race, o) {
      o = o || {};
      var max = Math.round((o.maxSeconds || 600) / globalThis.SR.DT);
      for (var i = 0; i < max; i++) {
        globalThis.SR.sim.step(race, o.inputs ? o.inputs(race) : null);
        if (o.each) o.each(race);
        if (race.phase === 'done' && !o.keepGoing) break;
        if (o.until && o.until(race)) break;
      }
      return race;
    },
    follower: function (race, kart, lat) {
      var p = race.track.pointAt(kart.d + 7 + Math.max(0, kart.vf) * 0.5, lat || 0);
      var want = Math.atan2(p.x - kart.x, p.z - kart.z);
      var diff = globalThis.SR.angleDiff(kart.heading, want);
      return { steer: Math.max(-1, Math.min(1, -diff * 2.5)), gas: 1 };
    },
    /* kid(race, kart, seed, {delay 0.2 s, lapse 0.003/step, gasLapse 0.002/step,
     * useRate 0.01/step}) -> fn() returning one input per call (call it once per
     * step). A reproducible stand-in for a 7-year-old on a keyboard: digital
     * steering (-1/0/1) with a reaction delay, wandering line choice, the odd
     * lapse of steering the wrong way, letting go of the gas now and then, and
     * mashing the gadget button. Uses its own RNG, never race.rng. */
    kid: function (race, kart, seed, o) {
      o = o || {};
      var SR = globalThis.SR, rng = new SR.RNG((seed || 1) * 7919 + 13), q = [];
      var lapse = 0, lapseS = 0, gasOff = 0, lat = 0, delay = Math.round((o.delay != null ? o.delay : 0.2) / SR.DT);
      return function () {
        if (rng.chance(0.004)) lat = rng.range(-0.5, 0.5) * (kart.proj.hw || 7);
        var p = race.track.pointAt(kart.d + 8 + Math.max(0, kart.vf) * 0.6, lat);
        var err = SR.angleDiff(kart.heading, Math.atan2(p.x - kart.x, p.z - kart.z));
        var st = Math.abs(err) < 0.08 ? 0 : (err > 0 ? -1 : 1);
        if (lapse <= 0 && rng.chance(o.lapse != null ? o.lapse : 0.003)) { lapse = rng.range(0.3, 0.8); lapseS = rng.chance(0.5) ? 1 : -1; }
        if (lapse > 0) { lapse -= SR.DT; st = lapseS; }
        if (rng.chance(o.gasLapse != null ? o.gasLapse : 0.002)) gasOff = rng.range(0.3, 1.0);
        if (gasOff > 0) gasOff -= SR.DT;
        q.push({ steer: st, gas: gasOff > 0 ? 0 : 1, use: rng.chance(o.useRate != null ? o.useRate : 0.01) });
        return q.length > delay ? q.shift() : { steer: 0, gas: 1 };
      };
    },
    finite: function (k) {
      return isFinite(k.x) && isFinite(k.y) && isFinite(k.z) && isFinite(k.vx) && isFinite(k.vz) &&
        isFinite(k.vy) && isFinite(k.heading) && isFinite(k.raceDist);
    },
    time: function (fn, n) {
      var t0 = process.hrtime.bigint();
      for (var i = 0; i < n; i++) fn(i);
      return Number(process.hrtime.bigint() - t0) / 1e6 / n;
    }
  };
  return { T: T, tests: tests };
}

var dir = path.join(__dirname, 'tests');
var files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(function (f) { return /\.test\.js$/.test(f); }).sort() : [];
var pass = 0, failN = 0, failures = [];
var t0 = Date.now();
files.forEach(function (f) {
  var full = path.join(dir, f);
  var fileMatches = !filter || f.indexOf(filter) >= 0;
  try { freshSR(); } catch (e) {
    failN++; failures.push(f + ' (loading game files): ' + (e.stack || e)); console.log('FAIL load ' + f + '\n' + e.stack); return;
  }
  var ctx = makeT(f, null);
  try {
    delete require.cache[require.resolve(full)];
    var mod = require(full);
    if (typeof mod === 'function') mod(ctx.T);
  } catch (e) {
    failN++; failures.push(f + ': ' + (e.stack || e)); console.log('FAIL ' + f + ' (module error)\n' + e.stack); return;
  }
  var chosen = ctx.tests.filter(function (t) { return fileMatches || t.name.indexOf(filter) >= 0; });
  if (!chosen.length) return;
  console.log(f);
  chosen.forEach(function (t) {
    var s = Date.now();
    try {
      t.fn(ctx.T);
      pass++;
      console.log('  ok   ' + t.name + '  (' + (Date.now() - s) + ' ms)');
    } catch (e) {
      failN++;
      failures.push(f + ' > ' + t.name + ': ' + e.message);
      console.log('  FAIL ' + t.name + '\n       ' + (e instanceof AssertError ? e.message : e.stack));
    }
  });
});
console.log('\n' + pass + ' passed, ' + failN + ' failed  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
if (failures.length) { console.log('\nFailures:\n  ' + failures.join('\n  ')); process.exit(1); }
if (!pass) { console.log('no tests ran'); process.exit(1); }
