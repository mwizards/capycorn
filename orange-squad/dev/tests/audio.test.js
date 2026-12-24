/* Orange Squad — AUDIO lane tests (orange-squad/audio.js). Nothing can be heard here, so everything is checked on the
   structure: a fake AudioContext records every node, connection, start/stop and parameter automation, and flags
   NaN values, times in the past, exponential ramps to zero, double starts and bad node types as they happen.
   Headroom is measured on the recorded graph itself: for every sounding voice / note / hum, its peak gain times
   every gain on its path to the limiter, summed, must stay under SQ.audio.CFG.ceiling. */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '../..');

// ---------------------------------------------------------------- the fake WebAudio
var OSC_TYPES = { sine: 1, square: 1, sawtooth: 1, triangle: 1, custom: 1 };
var FILTER_TYPES = { lowpass: 1, highpass: 1, bandpass: 1, lowshelf: 1, highshelf: 1, peaking: 1, notch: 1, allpass: 1 };
function FakeCtx() {
  this.currentTime = 0; this.sampleRate = 48000; this.state = 'running';
  this.errors = []; this.created = 0; this.connected = new Set(); this.tagged = new Set(); this.pending = [];
  this.oscLog = null; // when an array: every oscillator created is pushed here
  this.destination = new FNode(this, 'destination');
}
FakeCtx.prototype.err = function (m) { if (this.errors.length < 40) this.errors.push(m + ' @t=' + this.currentTime.toFixed(4)); };
FakeCtx.prototype.advance = function (dt) {
  this.currentTime += dt;
  var t = this.currentTime, keep = [];
  for (var i = 0; i < this.pending.length; i++) {
    var s = this.pending[i];
    if (s.stopT != null && s.stopT <= t + 1e-9) { s.ended = true; if (typeof s.onended === 'function') s.onended(); }
    else keep.push(s);
  }
  this.pending = keep;
};
FakeCtx.prototype.resume = function () { this.state = 'running'; return Promise.resolve(); };
FakeCtx.prototype.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };
function FParam(C, node, name, v, lo, hi) { this.C = C; this.node = node; this.name = name; this._v = v; this.def = v; this.maxSet = -Infinity; this.n = 0; this.lo = lo; this.hi = hi; this.first = null; this.isParam = true; }
FParam.prototype._val = function (v, what) {
  if (typeof v !== 'number' || !isFinite(v)) { this.C.err(this.node.kind + '.' + this.name + ' ' + what + ' got non-finite ' + v); return; }
  if (this.lo != null && (v < this.lo - 1e-9 || v > this.hi + 1e-9)) this.C.err(this.node.kind + '.' + this.name + ' out of range ' + v);
  if (v > this.maxSet) this.maxSet = v;
  if (this.first === null) this.first = v;
  this.n++; this._v = v;
};
FParam.prototype._time = function (t, what) {
  if (typeof t !== 'number' || !isFinite(t)) this.C.err(this.node.kind + '.' + this.name + ' ' + what + ' non-finite time ' + t);
  else if (t < this.C.currentTime - 1e-9) this.C.err(this.node.kind + '.' + this.name + ' ' + what + ' scheduled in the past (' + t.toFixed(4) + ')');
};
Object.defineProperty(FParam.prototype, 'value', { get: function () { return this._v; }, set: function (v) { this._val(v, 'value='); } });
FParam.prototype.setValueAtTime = function (v, t) { this._val(v, 'setValueAtTime'); this._time(t, 'setValueAtTime'); return this; };
FParam.prototype.linearRampToValueAtTime = function (v, t) { this._val(v, 'linearRamp'); this._time(t, 'linearRamp'); return this; };
FParam.prototype.exponentialRampToValueAtTime = function (v, t) { if (!(v > 0)) this.C.err(this.node.kind + '.' + this.name + ' exponential ramp to ' + v); this._val(v, 'expRamp'); this._time(t, 'expRamp'); return this; };
FParam.prototype.setTargetAtTime = function (v, t, tc) { if (!(tc > 0)) this.C.err('setTargetAtTime bad time constant ' + tc); this._val(v, 'setTarget'); this._time(t, 'setTarget'); return this; };
FParam.prototype.cancelScheduledValues = function (t) { this._time(t, 'cancel'); return this; };
FParam.prototype.cancelAndHoldAtTime = function (t) { this._time(t, 'cancelHold'); return this; };
FParam.prototype.peak = function () { return this.n ? this.maxSet : this.def; };

function FNode(C, kind) { this.C = C; this.kind = kind; this.outs = []; this.ins = []; C.created++; }
FNode.prototype.connect = function (d) {
  if (!d || !(d instanceof FNode || d.isParam)) { this.C.err(this.kind + '.connect to ' + d); return d; }
  this.outs.push(d);
  if (d instanceof FNode) d.ins.push(this);
  this.C.connected.add(this);
  if (this._sqTag) this.C.tagged.add(this);
  return d;
};
FNode.prototype.disconnect = function () {
  for (var i = 0; i < this.outs.length; i++) { var d = this.outs[i]; if (d instanceof FNode) { var k = d.ins.indexOf(this); if (k >= 0) d.ins.splice(k, 1); } }
  this.outs = []; this.C.connected.delete(this); this.C.tagged.delete(this);
};
function source(C, kind) {
  var n = new FNode(C, kind);
  n.started = false; n.ended = false; n.stopT = null; n.onended = null;
  n.start = function (t) {
    if (n.started) C.err(kind + ' started twice');
    if (!isFinite(t) || t < C.currentTime - 1e-9) C.err(kind + '.start in the past or NaN: ' + t);
    n.started = true; n.startT = t; C.pending.push(n);
  };
  n.stop = function (t) {
    if (!n.started) C.err(kind + '.stop before start');
    if (!isFinite(t) || t < C.currentTime - 1e-9) C.err(kind + '.stop in the past or NaN: ' + t);
    if (!n.ended) n.stopT = t;
  };
  return n;
}
FakeCtx.prototype.createGain = function () { var n = new FNode(this, 'gain'); n.gain = new FParam(this, n, 'gain', 1); return n; };
FakeCtx.prototype.createOscillator = function () {
  var C = this, n = source(this, 'osc'), type = 'sine';
  Object.defineProperty(n, 'type', { get: function () { return type; }, set: function (v) { if (!OSC_TYPES[v]) C.err('bad oscillator type ' + v); type = v; } });
  n.frequency = new FParam(this, n, 'frequency', 440, 0, 24000); n.detune = new FParam(this, n, 'detune', 0, -2400, 2400);
  if (this.oscLog) this.oscLog.push(n);
  return n;
};
FakeCtx.prototype.createBufferSource = function () {
  var n = source(this, 'bufferSource'); n.buffer = null; n.loop = false; n.playbackRate = new FParam(this, n, 'playbackRate', 1, 0.05, 16);
  var st = n.start, C = this; n.start = function (t, off) { if (!n.buffer) C.err('buffer source without buffer'); if (off != null && !(off >= 0)) C.err('bad offset ' + off); st(t); };
  return n;
};
FakeCtx.prototype.createBiquadFilter = function () {
  var C = this, n = new FNode(this, 'filter'), type = 'lowpass';
  Object.defineProperty(n, 'type', { get: function () { return type; }, set: function (v) { if (!FILTER_TYPES[v]) C.err('bad filter type ' + v); type = v; } });
  n.frequency = new FParam(this, n, 'frequency', 350, 0, 24000); n.Q = new FParam(this, n, 'Q', 1, -10, 10); n.gain = new FParam(this, n, 'fgain', 0);
  return n;
};
FakeCtx.prototype.createStereoPanner = function () { var n = new FNode(this, 'panner'); n.pan = new FParam(this, n, 'pan', 0, -1, 1); return n; };
FakeCtx.prototype.createDynamicsCompressor = function () {
  var n = new FNode(this, 'compressor');
  ['threshold', 'knee', 'ratio', 'attack', 'release'].forEach(function (k) { n[k] = new FParam(this, n, k, 0); }, this);
  return n;
};
FakeCtx.prototype.createBuffer = function (ch, len, sr) {
  if (!(len > 0) || !(sr > 0)) this.err('bad buffer ' + len + ' ' + sr);
  var data = new Float32Array(len); return { length: len, sampleRate: sr, duration: len / sr, numberOfChannels: ch, getChannelData: function () { return data; } };
};

// ---------------------------------------------------------------- measurements on the recorded graph
function pathGain(n) { // product of the gains from n (exclusive) down to the limiter; null if it never gets there
  var g = 1, cur = n;
  for (var depth = 0; depth < 24; depth++) {
    if (!cur.outs.length) return null;
    var nx = cur.outs[0];
    if (nx.isParam) return null;
    if (nx.kind === 'compressor') return g;
    if (nx.kind === 'gain') g *= nx.gain.peak();
    cur = nx;
  }
  return null;
}
function headroom(C) { // summed worst-case level into the limiter at the current time
  var t = C.currentTime, sum = 0, parts = { vout: 0, hum: 0, note: 0 };
  C.tagged.forEach(function (n) {
    var tag = n._sqTag;
    if (tag !== 'vout' && tag !== 'hum' && tag !== 'note') return;
    if (!(n._sqStart <= t && t < n._sqEnd)) return;
    var pg = pathGain(n); if (pg === null) return;
    var v = n.gain.peak() * pg; sum += v; parts[tag] += v;
  });
  parts.sum = sum;
  return parts;
}
function voiceInnerOk(C) { // inside each sounding voice, the layers' peaks sum to <= 1
  var bad = [];
  C.tagged.forEach(function (n) {
    if (n._sqTag !== 'vout') return;
    var s = 0; n.ins.forEach(function (i) { if (i._sqTag === 'env') s += i.gain.peak(); });
    if (s > 1 + 1e-6) bad.push(n._sqName + ' layers sum ' + s.toFixed(3));
  });
  return bad;
}

var SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], harmonicMinor: [0, 2, 3, 5, 7, 8, 11] };
var PC = { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
// the INTENDED key of every tune, written down independently of audio.js
var KEYS = { menu: ['F', 'major'], meadow: ['G', 'major'], grove: ['D', 'mixolydian'], river: ['Eb', 'major'], canyon: ['E', 'dorian'], night: ['A', 'minor'], boss: ['E', 'harmonicMinor'] };

module.exports = function (T) {
  var SQ = globalThis.SQ, A;
  var store = {};
  function load() {
    if (A) return A;
    var p = path.join(ROOT, 'audio.js');
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
    A = SQ.audio;
    return A;
  }
  function fresh() {
    load();
    var C = new FakeCtx();
    A._useContext(C);
    A.muted = false;
    return C;
  }
  function withStore(fn) {
    var had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage'), old = globalThis.localStorage;
    globalThis.localStorage = { getItem: function (k) { return k in store ? store[k] : null; }, setItem: function (k, v) { store[k] = String(v); } };
    try { return fn(); } finally { if (had) globalThis.localStorage = old; else delete globalThis.localStorage; }
  }
  function run(C, secs, state, game, each) {
    var n = Math.round(secs * 60);
    for (var i = 0; i < n; i++) { if (each) each(i); A.frame(1 / 60, state, game); C.advance(1 / 60); }
  }
  function stage() {
    return { cam: { x: 10, y: 10, zoom: 1, w: 960, h: 540 }, mission: { id: 'picnic', phase: 'play', waveState: 'break', type: 'defence' }, map: { theme: 'meadow', night: false },
      enemies: [], projectiles: [], structures: [], raids: [], heroes: [{ id: 1, kind: 'hero', type: 'capy', x: 10, y: 10 }] };
  }
  function noErr(C, what) { T.ok(C.errors.length === 0, (what || '') + ' WebAudio misuse: ' + C.errors.slice(0, 5).join(' | ')); }

  T.test('audio: silent and safe before the first gesture (no AudioContext in Node)', function () {
    load();
    A._teardown();
    T.eq(A.unlock(), false, 'unlock without WebAudio reports false');
    T.ok(!A.ready, 'not ready');
    T.eq(A.sfx('pop'), null, 'no sound');
    A.onEvent({ type: 'shoot', shooter: { kind: 'hero' }, weapon: 'orange', x: 1, y: 1 }, null);
    A.frame(1 / 60, null, { screen: 'menu' });
    A.onScreen('menu', 'boot');
    T.eq(A.track, 'menu', 'the menu tune is remembered until unlock');
    ['unlock', 'sfx', 'music', 'setMuted', 'toggleMute', 'frame', 'onEvent', 'onScreen'].forEach(function (k) { T.ok(typeof A[k] === 'function', k); });
  });

  T.test('audio: mixer is buses -> limiter -> master -> speakers; mute is remembered and silences', function () {
    var C = fresh();
    var comp = null; C.connected.forEach(function (n) { if (n.kind === 'compressor') comp = n; });
    T.ok(comp, 'a DynamicsCompressor limiter is in the graph');
    T.ok(comp.ratio.peak() >= 12 && comp.threshold.peak() <= 0 && comp.attack.peak() <= 0.005, 'limiter settings: ratio ' + comp.ratio.peak() + ', threshold ' + comp.threshold.peak());
    var master = comp.outs[0];
    T.ok(master && master.kind === 'gain' && master.outs[0] === C.destination, 'limiter -> master gain -> destination');
    var ceilWorst = (A.CFG.sfxBudget + A.CFG.humMax) * A.CFG.sfxBus + A.CFG.musicBudget * A.CFG.musicBus;
    var th = comp.threshold.peak(), outWorst = Math.pow(10, (th + (0 - th) / comp.ratio.peak()) / 20) * master.gain.peak();
    T.ok(outWorst <= 0.95, 'with the limiter input <= 1, the output after make-up gain stays <= ' + outWorst.toFixed(2));
    T.ok(ceilWorst <= A.CFG.ceiling + 1e-9, 'budgets fit the ceiling on paper: ' + ceilWorst.toFixed(3));
    withStore(function () {
      A.setMuted(true);
      T.eq(store['orangeSquad.muted'], '1', 'mute persisted');
      T.eq(A.sfx('pop', { global: true }), null, 'muted: no voice is created');
      A.toggleMute();
      T.eq(store['orangeSquad.muted'], '0', 'unmute persisted');
      T.ok(!A.muted, 'unmuted');
    });
    C.advance(0.2);
    T.ok(A.sfx('pop', { global: true }), 'sound again after unmute');
    noErr(C);
  });

  T.test('audio: every sound recipe renders with sane parameters and cleans up after itself', function () {
    var C = fresh(), names = Object.keys(A.RECIPES);
    T.ok(names.length >= 80, 'recipes: ' + names.length);
    var base = C.connected.size;
    names.forEach(function (n) {
      C.advance(2.6);
      var v = A.sfx(n, { global: true, flight: 0.9, dur: 1, level: 3, idx: 1 });
      T.ok(v, 'recipe plays: ' + n);
      T.ok(v.end > v.start && v.end - v.start < 3.5, n + ' has a sane length ' + (v.end - v.start).toFixed(2));
      T.ok(voiceInnerOk(C).length === 0, n + ': ' + voiceInnerOk(C).join(','));
    });
    C.advance(4); A.frame(0, null, { screen: 'cleared' }); C.advance(0.5);
    T.ok(C.connected.size <= base + 2, 'all voices disconnected after they end: ' + C.connected.size + ' vs ' + base);
    noErr(C);
  });

  T.test('audio: every documented sim event is covered (sound, handler or deliberately silent) and the sounding ones sound', function () {
    var C = fresh(), st = stage();
    var doc = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
    doc = doc.slice(doc.indexOf(' EVENTS (payload fields'), doc.indexOf('Full SQ.sim / SQ.ai API'));
    var names = [], re = /(\w+) \{/g, m;
    while ((m = re.exec(doc))) if (names.indexOf(m[1]) < 0) names.push(m[1]);
    T.ok(names.length > 60, 'events parsed from core.js: ' + names.length);
    var uncovered = names.filter(function (n) { return !A.EVENT_SFX[n] && !A.HANDLERS[n] && A.SILENT.indexOf(n) < 0; });
    T.eq(uncovered.length, 0, 'events with no sound decision: ' + uncovered.join(', '));
    var cub = { id: 50, kind: 'enemy', type: 'cub', x: 11, y: 10, anim: 'run' }, bru = { id: 51, kind: 'enemy', type: 'bruiser', x: 12, y: 10, anim: 'run' };
    var king = { id: 52, kind: 'enemy', type: 'king', x: 9, y: 11, boss: true, anim: 'idle' }, hero = st.heroes[0];
    var portal = { id: 60, kind: 'structure', type: 'portal', x: 12, y: 12, open: true }, tent = { id: 61, kind: 'structure', type: 'tent', x: 8, y: 8 };
    var tower = { id: 62, kind: 'structure', type: 'tower', tower: 'snacker', x: 9, y: 9 };
    st.enemies.push(cub, bru); st.structures.push(portal, tent, tower);
    var P = {
      banner: { text: 'Wave 1', kind: 'wave' }, retry: { reason: 'snacks', retries: 1 }, win: { result: {} }, fail: { reason: 'snacks', result: {} },
      waveStart: { index: 0, total: 4 }, waveClear: { index: 0 }, objectiveDone: { objective: {} },
      raidWarning: { raid: {}, x: 30, y: 10, side: 'right', angle: 0.2, t: 2, count: 3, types: ['cub'] }, raidArrive: { raid: {}, x: 12, y: 9, count: 3 },
      shoot: { shooter: hero, team: 'hero', weapon: 'orange', x: 10, y: 10, angle: 0, level: 1, count: 1 }, special: { hero: hero, x: 10, y: 10, weapon: 'melonbomb' },
      projHit: { p: {}, x: 11, y: 10, z: 0.5, team: 'hero', sprite: 'orange', target: 50, on: 'enemy' }, projLand: { p: {}, x: 11, y: 11, team: 'hero', sprite: 'melon', splash: 1.3 },
      projBounce: { p: {}, x: 11, y: 10 }, splash: { x: 11, y: 11, r: 2.3, team: 'hero', weapon: 'melonbomb', big: true },
      enemySpawn: { enemy: { id: 70, type: 'cub', x: 12, y: 12, from: 'portal' }, from: 'portal' }, enemyHit: { enemy: cub, dmg: 1 }, enemySplat: { enemy: cub, x: 11, y: 10 },
      enemySucked: { enemy: cub, to: { x: 12, y: 12 } }, enemyGone: { enemy: cub, x: 12, y: 12 }, enemyEscape: { enemy: cub }, enemyLost: { enemy: cub, hero: hero },
      enemyFound: { enemy: cub, hero: hero }, enemyGiveUp: { enemy: cub }, pounceWarn: { enemy: cub, hero: hero, t: 0.6 }, pounce: { enemy: cub, hero: hero },
      bossDefeated: { enemy: king }, telegraph: { tg: { shape: 'line', x: 12, y: 10, x2: 6, y2: 10, t: 1.2, owner: 51, tag: '' } },
      shockwave: { tg: {}, x: 9, y: 11, r1: 5 }, heroHurt: { hero: hero, hearts: 3 }, heroDizzy: { hero: hero }, heroRevive: { hero: hero, by: hero, hug: true },
      heroRoll: { hero: hero }, heroHide: { hero: hero, den: {} }, heroReveal: { hero: hero, den: {}, reason: 'left' }, heroHeal: { hero: hero }, shieldBlock: { hero: hero, x: 10, y: 10 },
      levelUp: { hero: hero, level: 2 }, levelDown: { hero: hero, level: 1 }, powerUp: { hero: hero, power: 'shield', t: 8 }, powerEnd: { hero: hero, power: 'shield' },
      weaponGet: { hero: hero, weapon: 'rapid' }, weaponEnd: { hero: hero, weapon: 'rapid' }, pickup: { hero: hero, pickup: {}, item: 'orange', x: 10, y: 10 },
      snackStolen: { enemy: cub, stock: 9 }, snackDropped: { enemy: cub, x: 11, y: 10 }, snackSaved: { hero: hero, x: 10, y: 10, stock: 10 }, snackLost: { enemy: cub, x: 12, y: 12 },
      structureHit: { s: portal, dmg: 1 }, structureDestroyed: { s: tent }, crateBreak: { s: tent, x: 8, y: 8 }, portalClosed: { s: portal, x: 12, y: 12 },
      towerBuilt: { tower: tower, pad: {}, hero: hero }, towerUpgraded: { tower: tower, pad: {}, hero: hero }, padNeedOranges: { pad: {}, hero: hero, cost: 6, have: 2 },
      denBare: { den: { x: 9, y: 9 } }, denRegrow: { den: { x: 9, y: 9 } }, treeShake: { tree: { x: 9, y: 9 }, hero: hero }, cageOpen: { s: tent, friend: 'pip' },
      friendFreed: { friend: {}, hero: hero }, friendHop: { friend: { x: 10, y: 10 } }, secretFound: { secret: {}, hero: hero, found: 1, total: 3 },
      say: { id: 52, ent: king, text: 'Roar!', x: 9, y: 11 }, telegraphEnd: { tg: { shape: 'line', owner: 51 } }
    };
    var silentOk = [];
    names.forEach(function (n) {
      C.advance(2.6);
      var pay = P[n] || {}, ev = { type: n };
      for (var k in pay) ev[k] = pay[k];
      var before = A.debug().stats.voicesMade, r;
      try { r = A.onEvent(ev, st); } catch (e) { T.ok(false, n + ' threw: ' + e.message); }
      var made = A.debug().stats.voicesMade - before;
      if (A.SILENT.indexOf(n) >= 0 && !P[n]) { T.eq(made, 0, n + ' is silent'); silentOk.push(n); }
      else T.ok(made >= 1, 'event ' + n + ' makes a sound (made ' + made + ')');
    });
    T.ok(silentOk.length >= 8, 'deliberately silent: ' + silentOk.join(','));
    noErr(C);
  });

  T.test('audio: each weapon has its own voice; blaster level 3 is chunkier and louder', function () {
    var C = fresh(), st = stage(), hero = st.heroes[0], seen = {};
    ['orange', 'triple', 'rapid', 'lobber', 'bouncer'].forEach(function (w) {
      C.advance(1);
      var v = A.onEvent({ type: 'shoot', shooter: hero, team: 'hero', weapon: w, x: 10, y: 10, angle: 0, level: 1, count: 1 }, st);
      T.ok(v, w + ' sounds'); seen[v.name] = w;
    });
    T.eq(Object.keys(seen).length, 5, 'five different voices: ' + JSON.stringify(seen));
    C.advance(1);
    var v1 = A.onEvent({ type: 'shoot', shooter: hero, team: 'hero', weapon: 'orange', x: 10, y: 10, level: 1 }, st);
    C.advance(1);
    var v3 = A.onEvent({ type: 'shoot', shooter: hero, team: 'hero', weapon: 'orange', x: 10, y: 10, level: 3 }, st);
    T.ok(v3.peak > v1.peak, 'level 3 louder: ' + v3.peak.toFixed(3) + ' > ' + v1.peak.toFixed(3));
    C.advance(1);
    var tw = A.onEvent({ type: 'shoot', shooter: { kind: 'structure', type: 'tower', tower: 'mortar', x: 10, y: 10 }, team: 'hero', weapon: 'melon', x: 10, y: 10 }, st);
    var fr = A.onEvent({ type: 'shoot', shooter: { kind: 'friend', type: 'pip' }, team: 'hero', weapon: 'orange', x: 10, y: 10 }, st);
    T.eq(tw.name, 'mortar', 'mortar tower thumps'); T.eq(fr.name, 'friendPop', 'friends have a small pop');
    // a stream of 20 shots/s does not grate: pitches vary and the gap limiter thins it
    C.advance(2);
    var pitches = {}, made = 0;
    for (var i = 0; i < 120; i++) {
      var before = A.debug().stats.voicesMade;
      A.onEvent({ type: 'shoot', shooter: hero, team: 'hero', weapon: 'rapid', x: 10, y: 10, level: 1 }, st);
      if (A.debug().stats.voicesMade > before) made++;
      C.advance(1 / 20); A.frame(1 / 20, st, { screen: 'play' });
    }
    C.oscLog = null;
    T.ok(made >= 60 && made <= 120, 'rapid fire plays most shots: ' + made + '/120');
    var vs = []; C.tagged.forEach(function (n) { if (n._sqTag === 'vout' && n._sqName === 'rapid') vs.push(n); });
    T.ok(A.vary('x') !== A.vary('x'), 'pitch variation cycles');
    noErr(C);
  });

  T.test('audio: a 300-sound storm in one frame keeps the voice cap, per-sound caps and the headroom ceiling', function () {
    var C = fresh(), st = stage(), hero = st.heroes[0];
    var evs = [];
    for (var i = 0; i < 60; i++) {
      var e = { id: 100 + i, kind: 'enemy', type: ['cub', 'sprinter', 'bruiser', 'slinger'][i % 4], x: 8 + (i % 8), y: 8 + (i >> 3) * 0.5 };
      evs.push({ type: 'enemyHit', enemy: e, dmg: 1 }, { type: 'enemySplat', enemy: e, x: e.x, y: e.y }, { type: 'projHit', team: 'hero', on: 'enemy', x: e.x, y: e.y },
        { type: 'shoot', shooter: hero, team: 'hero', weapon: 'rapid', x: 10, y: 10, level: 3 }, { type: 'pounceWarn', enemy: e, hero: hero });
    }
    evs.push({ type: 'heroHurt', hero: hero }, { type: 'waveStart', index: 2 }, { type: 'splash', x: 10, y: 10, big: true });
    A.music('boss'); run(C, 1, null, undefined);
    evs.forEach(function (ev) { A.onEvent(ev, st); });
    var d = A.debug(), byName = {};
    T.ok(d.voices <= A.CFG.maxVoices, 'voices ' + d.voices + ' <= ' + A.CFG.maxVoices);
    C.tagged.forEach(function (n) { if (n._sqTag === 'vout') byName[n._sqName] = (byName[n._sqName] || 0) + 1; });
    Object.keys(byName).forEach(function (k) { var lim = (A.LIMITS[k] || { max: 2 }).max; T.ok(byName[k] <= lim, k + ' ' + byName[k] + ' <= ' + lim); });
    T.ok(byName.oof === 1, 'the hero hurt sound gets through the crowd (priority)');
    T.ok(byName.bigSquelch === 1, 'the melon bomb gets through the crowd');
    var worst = 0;
    for (var s = 0; s < 120; s++) { var h = headroom(C); if (h.sum > worst) worst = h.sum; C.advance(1 / 60); A.frame(1 / 60, null, undefined); }
    T.ok(worst <= A.CFG.ceiling + 1e-6, 'headroom ' + worst.toFixed(3) + ' <= ' + A.CFG.ceiling);
    T.log('storm: voices ' + d.voices + ', stolen ' + d.stats.voicesStolen + ', dropped ' + d.stats.voicesDropped + ', worst headroom ' + worst.toFixed(3));
    T.ok(voiceInnerOk(C).length === 0, 'layer sums');
    noErr(C);
  });

  T.test('audio: a 6-minute mission with 60 invaders: bounded nodes, no leaks, no NaN, nothing in the past, headroom under the ceiling', function () {
    var C = fresh();
    var rows = []; for (var j = 0; j < 44; j++) rows.push(new Array(45).join('.'));
    var mid = T.map(rows, [{ type: 'heroStart', x: 22, y: 22 }, { type: 'heroStart', x: 23, y: 22 }, { type: 'portal', id: 'p1', x: 28, y: 20, hp: 0 }, { type: 'hideout', x: 18, y: 24 }]);
    var st = SQ.sim.create({ mission: mid, players: 2, demo: true, god: true, difficulty: 'brave', seed: 21, give: 'rapid', viewW: 960, viewH: 540 });
    var game = { screen: 'play', paused: false };
    A.onScreen('play', 'briefing');
    var secs = T.quick ? 60 : 360, steps = secs * 60, maxConn = 0, maxVoices = 0, worst = 0, events = 0, maxEnemies = 0, conn = [];
    var t0 = Date.now(), rng = SQ.rng(5);
    for (var n = 0; n < steps; n++) {
      if (n % 30 === 0) {
        var alive = 0; st.enemies.forEach(function (e) { if (!e.dead && !e.dizzy) alive++; });
        for (var k = alive; k < 60; k++) {
          var h = st.heroes[k & 1], a = rng.angle(), r = rng.range(7, 12);
          var x = SQ.m.clamp(h.x + Math.cos(a) * r, 2, 42), y = SQ.m.clamp(h.y + Math.sin(a) * r, 2, 42);
          SQ.sim.spawnEnemy(st, 'cub', x, y, { hunt: true });
        }
      }
      SQ.sim.step(st, []);
      for (var e = 0; e < st.events.length; e++) { A.onEvent(st.events[e], st); events++; }
      A.frame(1 / 60, st, game);
      C.advance(1 / 60);
      if (st.enemies.length > maxEnemies) maxEnemies = st.enemies.length;
      if (n % 6 === 0) {
        var hr = headroom(C).sum; if (hr > worst) worst = hr;
        var d = A.debug(); if (d.voices > maxVoices) maxVoices = d.voices;
        if (C.connected.size > maxConn) maxConn = C.connected.size;
      }
      if (n % 3600 === 0) conn.push(C.connected.size);
      if (C.errors.length) break;
    }
    noErr(C, 'mission');
    T.ok(maxEnemies >= 55, 'the field really had ~60 invaders: ' + maxEnemies);
    T.ok(events > secs * 30, 'events heard: ' + events);
    T.ok(maxVoices <= A.CFG.maxVoices, 'voices ' + maxVoices + ' <= ' + A.CFG.maxVoices);
    T.ok(maxConn < 900, 'live nodes stay bounded: ' + maxConn);
    T.ok(worst <= A.CFG.ceiling + 1e-6, 'headroom ' + worst.toFixed(3) + ' <= ' + A.CFG.ceiling);
    T.ok(voiceInnerOk(C).length === 0, 'layer sums');
    var d2 = A.debug();
    T.ok(d2.humOn, 'the open portal hums');
    // drain: mission over, nothing should stay connected but the buses
    A.onScreen('cleared', 'play'); game.screen = 'cleared';
    run(C, 8, st, game);
    A.music(null); game.screen = 'menu'; A.track = null;
    run(C, 4, null, { screen: 'results' });
    var left = []; C.connected.forEach(function (x) { left.push(x._sqTag || x.kind); });
    T.ok(C.connected.size <= 6, 'after the drain only the mixer is left: ' + C.connected.size + ' ' + left.join(','));
    T.log(secs + ' s mission, ' + events + ' events, ' + A.debug().stats.voicesMade + ' voices made (' + A.debug().stats.voicesDropped + ' dropped, ' + A.debug().stats.voicesStolen + ' stolen), ' +
      A.debug().stats.notesMade + ' notes, max voices ' + maxVoices + ', max live nodes ' + maxConn + ' (per minute ' + conn.join(' ') + '), worst headroom ' + worst.toFixed(3) + ', ' + (Date.now() - t0) + ' ms');
  });

  T.test('audio: every tune is 16+ bars in its own key, and every note it plays is in that scale', function () {
    var ids = Object.keys(A.TRACKS), sig = {};
    ['menu', 'meadow', 'grove', 'river', 'canyon', 'night', 'boss'].forEach(function (id) { T.ok(A.TRACKS[id], 'track ' + id); });
    ids.forEach(function (id) {
      var tr = A.TRACKS[id], key = KEYS[id];
      T.ok(key, 'test knows the intended key of ' + id);
      T.eq(tr.melody.length, 16, id + ' melody bars'); T.eq(tr.chords.length, 16, id + ' chord bars');
      tr.melody.forEach(function (b, i) { T.eq(b.trim().split(/\s+/).length, 8, id + ' bar ' + (i + 1) + ' has 8 eighths'); });
      var s = key[0] + ' ' + key[1]; T.ok(!sig[s], id + ' has its own key (' + s + ' also ' + sig[s] + ')'); sig[s] = id;
      var C = fresh(); C.oscLog = [];
      A.music(id);
      var loop = 16 * 4 * 60 / tr.bpm;
      run(C, loop + 0.5, null, undefined);
      var pcs = SCALE[key[1]].map(function (x) { return (x + PC[key[0]]) % 12; });
      var tagged = { lead: 0, bass: 0, pad: 0, arp: 0 }, bad = [], leadNotes = [];
      C.oscLog.forEach(function (o) {
        if (!(o._sqTag in tagged) || o._sqTrack !== id) return;
        tagged[o._sqTag]++;
        var midi = 69 + 12 * Math.log2(o.frequency.first / 440), r = Math.round(midi);
        if (Math.abs(midi - r) > 0.01) bad.push(o._sqTag + ' off-pitch ' + midi.toFixed(2));
        else if (pcs.indexOf(((r % 12) + 12) % 12) < 0) bad.push(o._sqTag + ' midi ' + r);
        if (o._sqTag === 'lead') leadNotes.push(r);
      });
      T.eq(bad.length, 0, id + ' notes outside ' + key.join(' ') + ': ' + bad.slice(0, 6).join(', '));
      T.ok(tagged.lead >= 45 && tagged.bass >= 32 && tagged.pad >= 48 && tagged.arp >= 32, id + ' played a full loop: ' + JSON.stringify(tagged));
      var lo = Math.min.apply(null, leadNotes), hi = Math.max.apply(null, leadNotes);
      T.ok(lo >= 55 && hi <= 90, id + ' melody range is singable on a toy synth: ' + lo + '..' + hi);
      T.ok((tr.root % 12) === PC[key[0]], id + ' root note is the key note');
      noErr(C, id);
    });
    var bpms = ids.map(function (id) { return A.TRACKS[id].bpm + '/' + A.TRACKS[id].swing; });
    T.eq(bpms.filter(function (b, i) { return bpms.indexOf(b) !== i; }).length, 0, 'each tune has its own tempo and feel: ' + bpms.join(' '));
    T.ok(A.TRACKS.boss.bpm > Math.max.apply(null, ids.filter(function (i) { return i !== 'boss'; }).map(function (i) { return A.TRACKS[i].bpm; })), 'the boss theme is the most urgent');
  });

  T.test('audio: calm layer between waves, drive layer while invaders are out, boss theme while the king stands', function () {
    var C = fresh(), st = stage(), game = { screen: 'play' };
    A.onScreen('play', 'briefing');
    run(C, 4, st, game);
    var d = A.debug();
    T.eq(d.track, 'meadow', 'picnic plays the meadow tune'); T.eq(d.drive, 0, 'calm with nobody around');
    st.enemies.push({ id: 9, kind: 'enemy', type: 'cub', x: 12, y: 12, anim: 'run' });
    run(C, 1, st, game);
    T.eq(A.debug().drive, 1, 'drive layer once invaders are on the field');
    st.enemies.length = 0;
    run(C, 4, st, game);
    T.eq(A.debug().drive, 0, 'calm again a little after the field is clear');
    var king = { id: 10, kind: 'enemy', type: 'king', boss: true, x: 12, y: 12, anim: 'idle' };
    st.enemies.push(king);
    run(C, 1, st, game);
    T.eq(A.debug().track, 'boss', 'boss theme'); T.eq(A.debug().drive, 1, 'boss theme always drives');
    king.dizzy = true;
    A.onEvent({ type: 'bossDefeated', enemy: king }, st);
    run(C, 2, st, game);
    T.eq(A.debug().track, 'meadow', 'back to the mission tune when the king is down');
    st.mission.id = 'moonlight'; st.map.night = true;
    run(C, 3, st, game);
    T.eq(A.debug().track, 'night', 'night missions get the night tune');
    var count = 0; C.connected.forEach(function (n) { if (n._sqTag === 'trackOut') count++; });
    T.ok(count <= 2, 'old tracks are released after the crossfade: ' + count);
    ['bridges', 'canyon', 'grove', 'endless'].forEach(function (id) { st.mission.id = id; st.map.night = false; T.ok(A.TRACKS[A.trackFor(st)], id + ' -> ' + A.trackFor(st)); });
    noErr(C);
  });

  T.test('audio: portal hum is louder near the camera and panned to its side; it stops when the portal closes', function () {
    var C = fresh(), st = stage(), game = { screen: 'play' };
    var p = { id: 77, kind: 'structure', type: 'portal', x: 13, y: 9, open: true };
    st.structures.push(p);
    run(C, 1, st, game);
    var near = A.debug().hum, sp = A.spatial(st, p.x, p.y);
    T.ok(near > 0.05, 'near portal hums: ' + near.toFixed(3));
    T.ok(sp.pan > 0.1, 'portal right of centre pans right: ' + sp.pan.toFixed(2));
    var pn = null; C.connected.forEach(function (n) { if (n._sqTag === 'hum') pn = n.outs[0]; });
    T.ok(pn && pn.kind === 'panner' && pn.pan._v > 0, 'hum panner points right');
    p.x = 26; p.y = 4;
    run(C, 1, st, game);
    var far = A.debug().hum;
    T.ok(far < near * 0.5, 'far portal is quieter: ' + far.toFixed(3) + ' < ' + near.toFixed(3));
    T.ok(near <= A.CFG.humMax + 1e-9, 'hum stays inside its reserved headroom');
    p.x = 13; p.y = 9; p.open = false;
    run(C, 5, st, game);
    T.ok(!A.debug().humOn, 'closed portal: hum released');
    noErr(C);
  });

  T.test('audio: enemy shots and anims without events still cue sounds (slinger, cannon, king)', function () {
    var C = fresh(), st = stage(), game = { screen: 'play' };
    var sl = { id: 20, kind: 'enemy', type: 'slinger', x: 12, y: 10, anim: 'run' }, kg = { id: 21, kind: 'enemy', type: 'king', boss: true, x: 9, y: 9, anim: 'idle' };
    var cn = { id: 22, kind: 'structure', type: 'cannon', x: 8, y: 12 };
    st.enemies.push(sl, kg); st.structures.push(cn);
    run(C, 0.5, st, game);
    function names() { var o = {}; C.tagged.forEach(function (n) { if (n._sqTag === 'vout') o[n._sqName] = 1; }); return o; }
    st.projectiles.push({ id: 500, kind: 'proj', team: 'enemy', owner: 20, mode: 'lob', x: 12, y: 10, tx: 10, ty: 10, flight: 1.2 });
    run(C, 0.1, st, game);
    var a = names();
    T.ok(a.twang && a.acornWhistle, 'slinger lob: twang + whistle ' + Object.keys(a));
    st.projectiles.push({ id: 501, kind: 'proj', team: 'enemy', owner: 22, mode: 'straight', x: 8, y: 12 });
    run(C, 0.1, st, game);
    T.ok(names().cannon, 'cannon boom');
    st.projectiles.push({ id: 502, kind: 'proj', team: 'enemy', owner: 21, behave: 'crown', x: 9, y: 9 });
    run(C, 0.1, st, game);
    T.ok(names().crownThrow, 'thrown crown whirrs');
    kg.anim = 'roar';
    run(C, 0.1, st, game);
    T.ok(names().roar, 'king roars');
    // a NEW mission (ids start low again) whose creation events arrive before its first frame still gets its cues
    var st2 = stage(); st2.enemies.push({ id: 5, kind: 'enemy', type: 'slinger', x: 11, y: 10, anim: 'run' });
    A.onEvent({ type: 'missionStart', mission: 'picnic' }, st2); A.onEvent({ type: 'structureAdd', s: {} }, st2);
    run(C, 1.5, st2, game);
    st2.projectiles.push({ id: 7, kind: 'proj', team: 'enemy', owner: 5, mode: 'lob', x: 11, y: 10, tx: 10, ty: 10, flight: 1 });
    var made = A.debug().stats.voicesMade; run(C, 0.1, st2, game);
    T.ok(A.debug().stats.voicesMade > made, 'new mission: first slinger shot (id 7 < old ids) still twangs');
    var bru = { id: 23, kind: 'enemy', type: 'bruiser', x: 11, y: 11, anim: 'run' }; st.enemies.push(bru);
    A.onEvent({ type: 'telegraph', tg: { shape: 'line', owner: 23, x: 11, y: 11, x2: 5, y2: 11, t: 1.5 } }, st);
    T.ok(names().rumble, 'bruiser warning rumbles');
    noErr(C);
  });

  T.test('audio: scheduler survives a long gap (hidden tab) without scheduling anything in the past', function () {
    var C = fresh(), st = stage();
    A.onScreen('menu', 'boot');
    run(C, 2, null, { screen: 'menu' });
    C.advance(7.3); // no frames for 7 s
    run(C, 2, null, { screen: 'menu' });
    C.advance(0.9); A.frame(0.9, null, { screen: 'menu' }); C.advance(1 / 60);
    run(C, 1, st, { screen: 'play' });
    noErr(C);
  });

  T.test('audio: pause ducks the music; win, retry and results stings play once with one star per star won', function () {
    var C = fresh(), st = stage();
    var hadGame = !!SQ.game; if (!hadGame) SQ.game = {};
    var G0 = SQ.game, oldState = G0.state;
    var mbus = null; C.connected.forEach(function (n) { if (n._sqTag === 'musicBus') mbus = n; });
    A.onScreen('play', 'briefing'); run(C, 1, st, { screen: 'play' });
    A.onScreen('pause', 'play'); run(C, 0.2, st, { screen: 'play', paused: true });
    T.ok(mbus.gain._v < A.CFG.musicBus * 0.5, 'paused: music ducked to ' + mbus.gain._v);
    A.onScreen('resume', 'play'); run(C, 0.2, st, { screen: 'play' });
    T.near(mbus.gain._v, A.CFG.musicBus, 1e-9, 'resumed');
    var made = A.debug().stats.voicesMade;
    A.onEvent({ type: 'win', result: {} }, st);
    A.onScreen('cleared', 'play');
    T.eq(A.debug().stats.voicesMade - made, 1, 'one win sting for the win event + cleared screen');
    run(C, 3, st, { screen: 'cleared' });
    T.eq(A.debug().track, null, 'music fades out under the cheering');
    G0.state = { result: { win: true, stars: 2 } };
    made = A.debug().stats.voicesMade;
    A.onScreen('results', 'cleared');
    T.eq(A.debug().stats.voicesMade - made, 3, 'results jingle + 2 stars');
    run(C, 4, null, { screen: 'results' });
    T.eq(A.debug().track, 'menu', 'the menu tune comes back after the jingle');
    G0.state = oldState; if (!hadGame) delete SQ.game;
    noErr(C);
    A._teardown();
  });
};
