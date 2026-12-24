/* SNACK RALLY - audio.test.js (Audio lane). We cannot listen, so we check the
 * structure: a fake AudioContext records every node, connection, start/stop
 * and AudioParam automation, and flags NaN, negative gains, bad frequencies
 * and anything scheduled in the past. */
module.exports = function (T) {
  var BROWSER = ['gl.js', 'models.js', 'fx.js', 'render.js', 'audio.js', 'input.js', 'ui.js', 'modes.js', 'scenery.js', 'game.js'];
  var loaded = false, A_preLimiter = null;
  function SRX() { if (!loaded) { BROWSER.forEach(function (f) { T.load(f); }); loaded = true; } return T.SR; }

  /* ------------------------------------------------------------ the fake */
  function FakeCtx() {
    var ctx = this;
    ctx.currentTime = 0; ctx.sampleRate = 48000; ctx.state = 'running';
    ctx.nodes = []; ctx.violations = []; ctx.started = [];
    ctx.destination = new Node(ctx, 'destination');
  }
  FakeCtx.prototype.flag = function (msg) { if (this.violations.length < 50) this.violations.push(msg + ' @' + this.currentTime.toFixed(3)); };
  FakeCtx.prototype.resume = function () { this.state = 'running'; return Promise.resolve(); };
  FakeCtx.prototype.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };
  FakeCtx.prototype.advance = function (dt) { this.currentTime += dt; };
  FakeCtx.prototype.live = function () { return this.nodes.filter(function (n) { return n.outs.length > 0; }).length; };
  FakeCtx.prototype.playing = function () {         /* started sources whose stop is unscheduled or in the future */
    var t = this.currentTime;
    return this.started.filter(function (n) { return n.stopT == null || n.stopT > t; });
  };

  function Param(ctx, node, name, v, rule) {
    this.ctx = ctx; this.node = node; this.name = name; this._v = v; this.rule = rule; this.n = 0; this.last = v; this.max = v; this.mods = 0;
    this.ev = [];                                   /* automation timeline (capped), for valueAt() */
  }
  Param.prototype.rec = function (e) { if (this.ev.length < 24) this.ev.push(e); };
  /* the scheduled value at time T (setValue / linear / exponential / setTarget) */
  Param.prototype.valueAt = function (T) {
    var cur = this._v, pv = this._v, pt = -1, i, e;
    var ev = this.ev.slice().sort(function (a, b) { return a.t - b.t; });
    for (i = 0; i < ev.length; i++) {
      e = ev[i];
      if (e.k === 'set') { if (e.t <= T) { cur = e.v; pv = e.v; pt = e.t; } else break; }
      else if (e.k === 'lin' || e.k === 'exp') {
        if (T >= e.t) { cur = e.v; pv = e.v; pt = e.t; continue; }
        var u = (T - pt) / Math.max(1e-9, e.t - pt);
        if (u <= 0) break;
        cur = e.k === 'lin' ? pv + (e.v - pv) * u : (pv > 0 && e.v > 0 ? pv * Math.pow(e.v / pv, u) : pv);
        break;
      } else if (e.k === 'target') { if (e.t <= T) { cur = e.v + (cur - e.v) * Math.exp(-(T - e.t) / e.tc); pv = cur; pt = T; } else break; }
    }
    return cur;
  };
  Param.prototype.check = function (v, what) {
    var c = this.ctx, r = this.rule, tag = this.node.kind + '.' + this.name + ' ' + what;
    if (typeof v !== 'number' || !isFinite(v)) { c.flag(tag + ' not finite: ' + v); return; }
    if (r === 'gain' && v < 0) c.flag(tag + ' negative gain ' + v);
    if (r === 'freq' && !(v > 0 && v <= c.sampleRate / 2)) c.flag(tag + ' bad frequency ' + v);
    if (r === 'q' && !(v > 0)) c.flag(tag + ' bad Q ' + v);
    if (r === 'rate' && !(v > 0)) c.flag(tag + ' bad playbackRate ' + v);
    if (r === 'pan' && !(v >= -1 && v <= 1)) c.flag(tag + ' bad pan ' + v);
    this.last = v; if (v > this.max) this.max = v; this.n++;
  };
  Param.prototype.checkT = function (t, what) {
    if (typeof t !== 'number' || !isFinite(t)) { this.ctx.flag(this.node.kind + '.' + this.name + ' ' + what + ' time not finite'); return; }
    if (t < this.ctx.currentTime - 1e-9) this.ctx.flag(this.node.kind + '.' + this.name + ' ' + what + ' scheduled in the past: ' + t);
  };
  Object.defineProperty(Param.prototype, 'value', {
    get: function () { return this._v; },
    set: function (v) { this.check(v, 'value='); this._v = v; this.ev.length = 0; }
  });
  Param.prototype.setValueAtTime = function (v, t) { this.check(v, 'setValueAtTime'); this.checkT(t, 'setValueAtTime'); this.rec({ k: 'set', v: v, t: t }); return this; };
  Param.prototype.linearRampToValueAtTime = function (v, t) { this.check(v, 'linearRamp'); this.checkT(t, 'linearRamp'); this.rec({ k: 'lin', v: v, t: t }); return this; };
  Param.prototype.exponentialRampToValueAtTime = function (v, t) {
    this.check(v, 'expRamp'); this.checkT(t, 'expRamp');
    if (!(v > 0)) this.ctx.flag(this.node.kind + '.' + this.name + ' expRamp to non-positive ' + v);
    this.rec({ k: 'exp', v: v, t: t });
    return this;
  };
  Param.prototype.setTargetAtTime = function (v, t, tc) {
    this.check(v, 'setTarget'); this.checkT(t, 'setTarget');
    if (!(tc > 0)) this.ctx.flag(this.node.kind + '.' + this.name + ' setTarget bad timeConstant ' + tc);
    if (this.ev.length >= 24) this.ev.splice(0, 12);   /* engines retarget every frame: keep the recent tail */
    this.rec({ k: 'target', v: v, t: t, tc: tc });
    return this;
  };
  Param.prototype.cancelScheduledValues = function (t) {
    this.checkT(t, 'cancel'); var v0 = this.valueAt(t);
    this.ev = this.ev.filter(function (e) { return e.t < t; }); this._v = this.ev.length ? this._v : v0;
    return this;
  };

  function Node(ctx, kind) { this.ctx = ctx; this.kind = kind; this.outs = []; this.ins = []; if (kind !== 'destination') ctx.nodes.push(this); }
  Node.prototype.connect = function (d) {
    if (!d) { this.ctx.flag(this.kind + '.connect(undefined)'); return d; }
    if (d instanceof Param) { d.mods++; this.outs.push(d); return d; }
    this.outs.push(d); d.ins.push(this); return d;
  };
  Node.prototype.disconnect = function () {
    var self = this;
    this.outs.forEach(function (d) { if (d.ins) { var i = d.ins.indexOf(self); if (i >= 0) d.ins.splice(i, 1); } });
    this.outs = [];
  };
  function source(ctx, kind) {
    var n = new Node(ctx, kind);
    n.start = function (t) {
      if (n.startT != null) ctx.flag(kind + ' started twice');
      if (!(t >= ctx.currentTime - 1e-9)) ctx.flag(kind + ' start in the past/NaN ' + t);
      n.startT = t; ctx.started.push(n);
    };
    n.stop = function (t) {
      if (!(isFinite(t))) ctx.flag(kind + ' stop NaN');
      else if (n.startT != null && t < n.startT) ctx.flag(kind + ' stops before it starts');
      if (t < ctx.currentTime - 1e-9) ctx.flag(kind + ' stop in the past ' + t);
      n.stopT = t;
    };
    return n;
  }
  FakeCtx.prototype.createGain = function () { var n = new Node(this, 'gain'); n.gain = new Param(this, n, 'gain', 1, 'gain'); return n; };
  FakeCtx.prototype.createOscillator = function () {
    var n = source(this, 'osc'); n.type = 'sine';
    n.frequency = new Param(this, n, 'frequency', 440, 'freq'); n.detune = new Param(this, n, 'detune', 0, 'any'); return n;
  };
  FakeCtx.prototype.createBufferSource = function () {
    var n = source(this, 'buffer'); n.buffer = null; n.loop = false; n.playbackRate = new Param(this, n, 'playbackRate', 1, 'rate'); return n;
  };
  FakeCtx.prototype.createBiquadFilter = function () {
    var n = new Node(this, 'biquad'); n.type = 'lowpass';
    n.frequency = new Param(this, n, 'frequency', 350, 'freq'); n.Q = new Param(this, n, 'Q', 1, 'q'); n.gain = new Param(this, n, 'gain', 0, 'any'); return n;
  };
  FakeCtx.prototype.createDynamicsCompressor = function () {
    var n = new Node(this, 'compressor');
    ['threshold', 'knee', 'ratio', 'attack', 'release'].forEach(function (k) { n[k] = new Param(this, n, k, 0, 'any'); }, this);
    return n;
  };
  FakeCtx.prototype.createWaveShaper = function () { var n = new Node(this, 'shaper'); n.curve = null; n.oversample = 'none'; return n; };
  FakeCtx.prototype.createStereoPanner = function () { var n = new Node(this, 'panner'); n.pan = new Param(this, n, 'pan', 0, 'pan'); return n; };
  FakeCtx.prototype.createBuffer = function (ch, len, sr) {
    if (!(len > 0) || !(sr > 0)) this.flag('bad buffer');
    var data = []; for (var i = 0; i < ch; i++) data.push(new Float32Array(len));
    return { numberOfChannels: ch, length: len, sampleRate: sr, getChannelData: function (i) { return data[i]; } };
  };

  /* fresh context per test */
  var CUR = null;
  function fresh() {
    var SR = SRX(), A = SR.audio;
    A._debug.detach();
    if (SR.game.race) SR.game.quit();
    A.ContextClass = function () { return (CUR = new FakeCtx()); };
    A.setMuted(false);
    T.ok(A.unlock(), 'unlock with the fake context');
    T.ok(A.ctx === CUR, 'SR.audio.ctx is the fake');
    return { SR: SR, A: A, ctx: CUR };
  }
  function noViolations(ctx, what) { T.ok(ctx.violations.length === 0, (what || '') + ' violations: ' + ctx.violations.slice(0, 6).join(' | ')); }
  function names(A) { return A.played.map(function (p) { return p.name; }); }
  function tick(SR, ctx, sec) {                     /* run the real game loop and the audio clock together */
    var n = Math.round(sec * 60);
    for (var i = 0; i < n; i++) { ctx.advance(1 / 60); SR.game.tick(1 / 60); }
  }

  /* ------------------------------------------------------------ tests */
  T.test('audio: loads without an AudioContext; API and events are silent no-ops', function () {
    var SR = SRX(), A = SR.audio;
    A._debug.detach(); A.ContextClass = null;
    T.ok(A.unlock() === false, 'no AudioContext in Node -> unlock returns false');
    A.sfx('go'); A.music('grove'); A.setMuted(true); A.setMuted(false); A.frame(1 / 60, SR.game);
    var race = SR.game.start({ track: 'grove', demo: true, laps: 1, countdown: 0, seed: 2, players: 1 });
    T.ok(race, 'race starts with audio but no context');
    SR.sim.run(race, 3, null);
    T.eq(A.played.length, 0, 'nothing played without a context');
    T.eq(A.songWanted, 'grove', 'the wanted tune is remembered for unlock');
    SR.game.quit();
  });

  T.test('audio: mixer ends in a soft clipper; nothing else reaches the speakers', function () {
    var f = fresh(), A = f.A, ctx = f.ctx, m = A.mix;
    T.eq(ctx.destination.ins.length, 1, 'one node feeds the destination');
    T.ok(ctx.destination.ins[0] === m.out, 'it is the output gain');
    T.ok(m.out.ins.length === 1 && m.out.ins[0] === m.clip, 'the output gain is fed only by the clipper');
    T.ok(m.clip.ins.length === 1 && m.clip.ins[0] === m.pre && m.pre.ins[0] === m.comp && m.comp.ins[0] === m.master, 'master -> compressor -> pre -> clipper');
    var c = m.clip.curve, mx = 0;
    for (var i = 0; i < c.length; i++) mx = Math.max(mx, Math.abs(c[i]));
    T.ok(mx <= A.CEILING, 'clipper curve never exceeds the ceiling: ' + mx);
    T.ok(m.out.gain.max <= 1 && m.pre.gain.value <= 1, 'no gain after the clipper');
    /* WaveShaper clamps its input to [-1,1]: any input (even 1000) maps to <= ceiling */
    function shape(x) { var u = Math.max(-1, Math.min(1, x * m.pre.gain.value)); var idx = (u + 1) / 2 * (c.length - 1); return c[Math.round(idx)]; }
    [0.1, 0.5, 1, 2, 4, 10, 1000].forEach(function (x) { T.ok(Math.abs(shape(x)) <= A.CEILING, 'input ' + x + ' -> ' + shape(x)); });
    T.near(shape(0.2), 0.2, 0.02, 'small signals pass nearly unchanged');
    for (var k in A.BUS) T.ok(m.bus[k].outs[0] === m.master && A.BUS[k] <= 1, 'bus ' + k + ' -> master');
    noViolations(ctx);
  });

  T.test('audio: every contract event makes its sound (and the silent ones stay silent)', function () {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx, g = SR.game;
    var race = g.start({ track: 'grove', laps: 3, countdown: 0, seed: 4, players: 1, racer: 'capy' });
    SR.sim.run(race, 1, null);
    T.eq(race.phase, 'racing');
    var h = race.humans[0], o = race.karts.filter(function (k) { return k !== h; })[0];
    o.x = h.x + 3; o.z = h.z + 2;                          /* a rival right next to us */
    function fire(type, fields, expect, msg) {
      ctx.advance(1.0); A.frame(0, g);
      var before = A.played.length, ev = { type: type, t: race.t, race: race };
      for (var k in fields) ev[k] = fields[k];
      SR.events.emit(type, ev);
      var got = A.played.slice(before).map(function (p) { return p.name; });
      expect.forEach(function (e) { T.ok(got.indexOf(e) >= 0, (msg || type) + ': expected ' + e + ', got [' + got.join(',') + ']'); });
      if (!expect.length) T.eq(got.length, 0, (msg || type) + ' is silent, got [' + got.join(',') + ']');
      return got;
    }
    var box = { x: h.x + 2, y: 1, z: h.z, d: 0, lat: 0 };
    var covered = {};
    function C(type) { covered[type] = true; }
    C('countdown'); fire('countdown', { n: 2, word: 'Ready' }, ['countdown']);
    fire('countdown', { n: 1, word: 'Set' }, ['countdown']);
    C('go'); fire('go', {}, ['go']);
    C('zoomyStart'); fire('zoomyStart', { kart: h, power: 2 }, ['zoomy', 'voice:capy:happy']);
    C('lap'); fire('lap', { kart: h, lap: 2, lapTime: 50 }, ['lap']);
    C('finalLap'); fire('finalLap', { kart: h }, ['finalLap']);
    C('rank'); fire('rank', { kart: h, from: 4, to: 3 }, ['overtake']);
    C('pickup'); fire('pickup', { kart: h, box: box, got: true }, ['pickup', 'roulette']);
    fire('pickup', { kart: h, box: box, got: false }, ['pickupFull']);
    C('boxRespawn'); fire('boxRespawn', { box: box }, ['boxRespawn']);
    C('roulette'); fire('roulette', { kart: h, item: 'melon' }, ['rouletteDone']);
    C('itemUse');
    var uses = { berry: 'berryShot', melon: 'melonLob', puddle: 'puddleDrop', whoopee: 'cushionDrop', soda: 'sodaOpen', bubble: 'bubbleUp', bees: 'beesGo', honker: 'honk' };
    SR.ITEM_IDS.forEach(function (id) { T.ok(uses[id], 'gadget ' + id + ' has a launch sound'); fire('itemUse', { kart: h, item: id, usesLeft: 0 }, [uses[id]], 'itemUse ' + id); });
    fire('itemUse', { kart: h, item: 'mystery', usesLeft: 0 }, ['useGeneric'], 'unknown gadget');
    C('hit');
    var hits = { berry: ['spin', 'splat'], melon: ['squash', 'melonThud'], puddle: ['spin', 'slip'], whoopee: ['launch', 'toot'], soda: ['spin', 'bonk'], bees: ['wobble', 'beeSting'], honker: ['spin', 'spinWarble'] };
    Object.keys(hits).forEach(function (id) { fire('hit', { kart: h, kind: hits[id][0], source: o, item: id, entity: null }, [hits[id][1]], 'hit by ' + id); });
    var kinds = { spin: 'spinWarble', launch: 'launchBoing', squash: 'squish', wobble: 'beeSting' };
    Object.keys(kinds).forEach(function (k) { fire('hit', { kart: o, kind: k, source: null, item: 'orange', entity: null }, [kinds[k]], 'hazard hit ' + k); });
    C('hitImmune'); fire('hitImmune', { kart: h, kind: 'spin', item: 'berry' }, ['immune']);
    C('shieldUp'); fire('shieldUp', { kart: h }, ['bubbleUp']);
    C('shieldBlock'); fire('shieldBlock', { kart: h, kind: 'spin', source: o, item: 'berry' }, ['shieldBlock']);
    C('shieldPop'); fire('shieldPop', { kart: h, reason: 'block' }, ['bubblePop']);
    C('statusEnd'); fire('statusEnd', { kart: h, kind: 'squash' }, ['boing']);
    fire('statusEnd', { kart: h, kind: 'spin' }, [], 'statusEnd spin');
    C('land'); fire('land', { kart: h, airTime: 1.8, dizzy: true }, ['land', 'birdies']);
    C('ramp'); fire('ramp', { kart: h, vy: 9 }, ['ramp']);
    C('hop'); fire('hop', { kart: h }, ['hop']);
    C('bonk'); fire('bonk', { a: h, b: o, speed: 8 }, ['bonk']);
    C('wall'); fire('wall', { kart: h, speed: 12 }, ['wall']);
    C('boost'); fire('boost', { kart: h, source: 'strip', duration: 1 }, ['boostPad']);
    fire('boost', { kart: h, source: 'soda', duration: 2 }, ['sodaRocket']);
    fire('boost', { kart: h, source: 'drift', duration: 0.8 }, ['driftBoost']);
    C('drift'); fire('drift', { kart: h, phase: 'start', stage: 0 }, ['driftStart']);
    fire('drift', { kart: h, phase: 'stage', stage: 2 }, ['driftStage']);
    fire('drift', { kart: h, phase: 'cancel', stage: 0 }, [], 'drift cancel');
    C('rescue'); fire('rescue', { kart: h, phase: 'start', reason: 'lost' }, ['rescueStart']);
    fire('rescue', { kart: h, phase: 'end', reason: 'lost' }, ['rescueEnd']);
    C('wrongWay'); fire('wrongWay', { kart: h, on: true }, ['wrongWay']);
    fire('wrongWay', { kart: h, on: false }, [], 'wrongWay off');
    C('horn'); fire('horn', { kart: h }, ['horn:capy']);
    C('hazard'); fire('hazard', { kart: h, entity: null, kind: 'geyser' }, ['geyser']);
    fire('hazard', { kart: h, entity: null, kind: 'orange' }, ['hazard']);
    C('finish'); fire('finish', { kart: h, rank: 1, time: 150 }, ['finish', 'voice:capy:happy']);
    ['raceStart', 'raceEnd', 'entitySpawn', 'entityDespawn'].forEach(function (t) { C(t); fire(t, { results: [], entity: { x: h.x, z: h.z }, reason: 'hit' }, [], t + ' (silent on purpose)'); });
    fire('say', { kart: h, text: 'Splat!' }, ['voice:capy:ouch']);
    fire('say', { kart: o, text: 'Wheee!' }, ['voice:' + o.racerId + ':happy']);
    fire('menu', { action: 'mute' }, ['click']);
    fire('menu', { action: 'left' }, [], 'menu arrows (also sent while steering)');
    /* the names ui.js passes to SR.audio.sfx */
    var src0 = require('fs').readFileSync(require('path').resolve(__dirname, '../../ui.js'), 'utf8');
    var uiNames = {}; (src0.match(/sfx\('([A-Za-z]+)'/g) || []).forEach(function (m) { uiNames[m.slice(5, -1)] = 1; });
    Object.keys(uiNames).forEach(function (n) {
      ctx.advance(1); A.frame(0, g); var b0 = A.played.length;
      A.sfx(n, {});
      T.ok(A.played.length > b0, 'ui.js sfx(\'' + n + '\') makes a sound');
    });
    /* every SIM EVENT named in the core.js contract is covered above */
    var src = require('fs').readFileSync(require('path').resolve(__dirname, '../../core.js'), 'utf8');
    var block = src.slice(src.indexOf('SIM EVENTS (sim.js emits'), src.indexOf('END SIM EVENTS'));
    var listed = (block.match(/^\s*\*\s{3,}([a-zA-Z]+) \{/gm) || []).map(function (l) { return l.replace(/^\s*\*\s+/, '').split(' ')[0]; });
    T.ok(listed.length >= 25, 'read the contract list (' + listed.length + ')');
    listed.forEach(function (t) { T.ok(covered[t], 'contract event ' + t + ' is covered by this test'); });
    /* events from another race, or during a warp, are ignored */
    ctx.advance(1); var before = A.played.length;
    SR.events.emit('go', { type: 'go', t: 0, race: { other: true } });
    g.warping = true; SR.events.emit('go', { type: 'go', t: 0, race: race }); g.warping = false;
    T.eq(A.played.length, before, 'other races and warps are silent');
    noViolations(ctx);
    T.eq(A.errors.length, 0, 'no audio errors: ' + A.errors.join('; '));
    g.quit();
  });

  T.test('audio: ten distinct racer voices and horns', function () {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx;
    T.ok(!SR.game.race, 'menu: no race');
    var hornSig = {}, voiceSig = {};
    function sig(from) { return ctx.nodes.slice(from).filter(function (n) { return n.kind === 'osc' || n.kind === 'biquad'; }).map(function (n) { return (n.type || n.kind) + Math.round(n.frequency.last); }).join(','); }
    SR.RACER_IDS.forEach(function (id, i) {
      var kart = { idx: i, racerId: id, racer: SR.racers.get(id) };
      ctx.advance(2); A.frame(0, SR.game);
      var n0 = ctx.nodes.length; A.sfx('horn', { kart: kart });
      T.ok(ctx.nodes.length > n0, id + ' horn makes nodes');
      T.ok(names(A).indexOf('horn:' + id) >= 0, id + ' horn played');
      hornSig[id] = sig(n0);
      ['happy', 'ouch', 'hey'].forEach(function (mood) {
        ctx.advance(1); A.frame(0, SR.game);
        var n1 = ctx.nodes.length; A.sfx('voice', { kart: kart, mood: mood });
        T.ok(ctx.nodes.length > n1, id + ' ' + mood + ' voice makes nodes');
        if (mood === 'hey') voiceSig[id] = sig(n1);
      });
    });
    var hs = SR.RACER_IDS.map(function (id) { return hornSig[id]; });
    T.eq(SR.RACER_IDS.length, 10, 'ten racers');
    T.eq(hs.filter(function (s, i) { return hs.indexOf(s) === i; }).length, 10, 'ten different horns');
    var vs = SR.RACER_IDS.map(function (id) { return voiceSig[id]; });
    T.ok(vs.indexOf(voiceSig.biscuit) === SR.RACER_IDS.indexOf('biscuit') && vs.indexOf(voiceSig.waddles) === SR.RACER_IDS.indexOf('waddles'), 'the new racers sound like nobody else');
    var kinds = {}; SR.RACER_IDS.forEach(function (id) { kinds[A.KITS[id].kind] = (kinds[A.KITS[id].kind] || 0) + 1; });
    T.ok(Object.keys(kinds).length >= 6, 'at least six voice kinds: ' + JSON.stringify(kinds));
    T.eq(kinds.wheek, 2, 'the two capybaras squeak (capy, momo)');
    T.ok(A.KITS.sparkle.kind === 'neigh' && A.KITS.coincat.kind === 'meow' && A.KITS.doodle.kind === 'woo' && A.KITS.squeak.kind === 'eek' && A.KITS.dash.kind === 'rawr' && A.KITS.boss.kind === 'rawr', 'neigh, meow, woo, eek, rawr');
    T.ok(A.KITS.boss.f < A.KITS.dash.f && A.KITS.momo.f < A.KITS.capy.f, 'big racers sound lower');
    T.ok(A.KITS.biscuit.kind === 'whinny' && A.KITS.waddles.kind === 'quack', 'Biscuit whinnies, Waddles quacks');
    T.ok(A.HORNS && typeof A.HORNS.biscuit === 'function' && typeof A.HORNS.waddles === 'function', 'their own horn gags (clip-clop-neigh, double quack)');
    T.eq(A.moodOf('Splat!'), 'ouch'); T.eq(A.moodOf('Wheee!'), 'happy'); T.eq(A.moodOf('Hey!'), 'hey');
    noViolations(ctx);
  });

  T.test('audio: the tunes are 16+ bars, in key, and each track has its own key and feel', function () {
    var SR = SRX(), A = SR.audio, seen = {};
    SR.TRACK_IDS.concat(['menu', 'results', 'podium']).forEach(function (id) {
      var def = A.SONGS[id], c = A.compileSong(def), sc = A.scalePcs(def.key, def.scale);
      T.ok(c.bars >= 16, id + ' has ' + c.bars + ' bars');
      var lead = c.lead.filter(Boolean), bass = c.bass.filter(Boolean);
      T.ok(lead.length > c.bars * 2, id + ' lead is a real melody (' + lead.length + ' notes)');
      lead.forEach(function (n) { T.ok(sc.indexOf(n.midi % 12) >= 0, id + ' lead note ' + n.midi + ' outside ' + def.key + ' ' + def.scale); T.ok(n.midi >= 55 && n.midi <= 96, id + ' lead range'); });
      bass.forEach(function (n) { T.ok(sc.indexOf(n.midi % 12) >= 0, id + ' bass note ' + n.midi + ' outside the scale'); });
      c.chords.forEach(function (ch) { ch.pcs.forEach(function (pc) { T.ok(sc.indexOf(pc) >= 0, id + ' chord ' + ch.name + ' leaves the scale'); }); });
      c.pad.filter(Boolean).forEach(function (p) { p.midis.forEach(function (m) { T.ok(sc.indexOf(m % 12) >= 0, id + ' pad note'); }); });
      var secs = {}; Object.keys(def.sections).forEach(function (k) { secs[def.sections[k].lead] = 1; });
      T.ok(Object.keys(secs).length >= (id === 'results' || id === 'podium' ? 2 : 3), id + ' has enough different sections');
      for (var k in def.drums) T.eq(def.drums[k].length, 16, id + ' drum ' + k + ' is 16 steps');
      if (SR.TRACK_IDS.indexOf(id) >= 0) {
        T.ok(def.extra && Object.keys(def.extra).length >= 2, id + ' has a final-lap percussion layer');
        var key = def.key + ' ' + def.scale; T.ok(!seen[key], id + ' key ' + key + ' is not shared'); seen[key] = id;
      }
    });
    var t = A.SONGS;
    var leads = {}; SR.TRACK_IDS.forEach(function (id) { T.ok(!leads[t[id].lead], id + ' has its own lead sound'); leads[t[id].lead] = 1; T.ok(A.INSTRUMENTS[t[id].lead], id + ' lead exists'); });
    T.ok(t.canyon.swing8 > 0.4 && t.lagoon.padStyle === 'stab' && t.canyon.padStyle === 'chick', 'canyon shuffles, lagoon bounces');
    var sc2 = A.scalePcs(A.STING.key, A.STING.scale);
    A.STING.notes.concat(A.STING.chord.map(function (n) { return [0, n]; })).forEach(function (n) { T.ok(sc2.indexOf(A.noteToMidi(n[1]) % 12) >= 0, 'sting note in key'); });
  });

  T.test('audio: the sequencer plays every bar in key, ahead of time, then loops', function () {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx;
    SR.TRACK_IDS.concat(['menu']).forEach(function (id) {
      A.frame(1 / 60, SR.game);                    /* let the menu-state follow happen first */
      A.noteLog.length = 0; A.drumCount = {};
      A.music(id);
      T.eq(A.songId, id, id + ' playing');
      var def = A.SONGS[id], c = A.compileSong(def), loopSec = c.bars * 4 * 60 / def.bpm;
      var n = Math.ceil((loopSec + 4) * 60), maxLive = 0;
      for (var i = 0; i < n; i++) { ctx.advance(1 / 60); A.frame(1 / 60, SR.game); if (i % 30 === 0) maxLive = Math.max(maxLive, ctx.live()); }
      var sc = A.scalePcs(def.key, def.scale), mine = A.noteLog.filter(function (e) { return e.song === id; });
      var leads = mine.filter(function (e) { return e.part === 'lead'; });
      T.ok(leads.length >= c.lead.filter(Boolean).length, id + ': whole melody played (' + leads.length + ')');
      mine.forEach(function (e) { T.ok(sc.indexOf(e.midi % 12) >= 0, id + ' ' + e.part + ' note ' + e.midi + ' in key'); });
      T.ok(mine.every(function (e) { return e.t <= ctx.currentTime + 0.3; }), 'scheduled at most ~0.3 s ahead');
      T.ok((A.drumCount.k || 0) > c.bars, id + ' drums play');
      T.ok(maxLive < 700, id + ' live nodes stay bounded: ' + maxLive);
    });
    A.music(null); T.eq(A.songId, null, 'music(null) stops');
    noViolations(ctx);
  });

  /* summed amplitude reaching the master bus at time t: for every voice,
   * out gain x the sum of its envelope gains' scheduled values x bus gain;
   * plus the engine/rival/bee levels and the music song gain. Filters are
   * counted as 1 and oscillators/noise as amplitude 1. */
  function preLimiter(A, t) {
    var sum = 0;
    A._debug.voices().forEach(function (v) {
      if (!v.out || !A.BUS[v.bus] || v.t0 > t || v.end <= t) return;
      var og = v.out.gain.valueAt(t), inner = 0;
      v.nodes.forEach(function (n) { if (n !== v.out && n.kind === 'gain' && n.gain.ev.length >= 3 && n.outs.length && !(n.outs[0] instanceof Param)) inner += n.gain.valueAt(t); });
      sum += og * Math.min(inner, 4) * A.BUS[v.bus];
    });
    var en = A._debug.engines(); for (var k in en) sum += en[k].out.gain.valueAt(t) * 1.6 * A.BUS.engine;
    (A._debug.rivals() || []).forEach(function (r) { sum += r.out.gain.valueAt(t) * 0.9 * A.BUS.engine; });
    var b = A._debug.bees(); if (b) sum += b.out.gain.valueAt(t) * 0.9 * A.BUS.engine;
    return sum;
  }
  A_preLimiter = preLimiter;

  function raceRun(players, laps, track) {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx, g = SR.game;
    var race = g.start({ track: track || 'grove', cls: 'chill', laps: laps, demo: true, players: players, seed: 7, countdown: 3, racer: 'capy', racer2: 'boss' });
    var stats = { live: [], pre: 0, pres: [], songAtCountdown: null, songAfterGo: null, finalSeen: false, extraHits: 0, sec: 0, engines: 0, rivals: 0 };
    var startTime = 0, resultsAt = null;
    for (var i = 0; i < 60 * 300; i++) {
      ctx.advance(1 / 60); g.tick(1 / 60);
      if (i === 60) stats.songAtCountdown = A.songId;
      if (i === 60 * 5) stats.songAfterGo = A.songId;
      var sq = A._debug.seq(); if (sq && sq.final) stats.finalSeen = true;
      if (i % 7 === 0) { var pl = preLimiter(A, ctx.currentTime + 0.004); stats.pres.push(pl); stats.pre = Math.max(stats.pre, pl); }
      if (i % 60 === 0) {
        stats.live.push(ctx.live());
        /* pre-limiter estimate: sum of active voice peaks x bus gains + engine levels */
        var en = A._debug.engines();
        stats.engines = Math.max(stats.engines, Object.keys(en).length);
        var rv = A._debug.rivals(); if (rv) stats.rivals = Math.max(stats.rivals, rv.filter(function (r) { return r.out.gain.last > 0.001; }).length);
      }
      if (g.state === 'results' && resultsAt == null) resultsAt = i;
      if (resultsAt != null && i - resultsAt > 60 * 4) break;
    }
    stats.sec = ctx.currentTime;
    return { SR: SR, A: A, ctx: ctx, g: g, race: race, stats: stats, resultsAt: resultsAt };
  }

  T.test('audio: a whole 3-lap race (about 3 minutes): sounds, music flow, no leaks, no NaN', function () {
    var r = raceRun(1, 3), A = r.A, ctx = r.ctx, s = r.stats, nm = names(A);
    T.ok(r.resultsAt != null, 'race reached results');
    T.ok(s.sec > 120, 'ran ' + s.sec.toFixed(0) + ' s of audio time');
    T.eq(s.songAtCountdown, null, 'silence during the countdown');
    T.eq(s.songAfterGo, 'grove', 'track tune starts at GO');
    T.ok(s.finalSeen, 'final-lap percussion layer switched on');
    T.ok((A.drumCount.sh || 0) > 0, 'final-lap shaker played');
    T.ok(nm.indexOf('sting') >= 0, 'results sting');
    T.eq(A.songId, 'results', 'results tune after the race');
    T.eq(s.engines, 1, 'one engine hum for one player');
    T.ok(s.rivals >= 1, 'rivals were heard passing (' + s.rivals + ')');
    var counts = {}; A.played.forEach(function (p) { counts[p.name] = (counts[p.name] || 0) + 1; });
    T.log('sounds in the last 200: ' + JSON.stringify(counts));
    var early = Math.max.apply(null, s.live.slice(5, 60)), late = Math.max.apply(null, s.live.slice(-60));
    T.log('live nodes: first minute max ' + early + ', last minute max ' + late + ', overall max ' + Math.max.apply(null, s.live) + '; pre-limiter peak sum ' + s.pre.toFixed(2));
    T.ok(Math.max.apply(null, s.live) < 900, 'live nodes bounded');
    T.ok(late <= early * 1.5 + 80, 'no growth over the race (leak check)');
    var sorted = s.pres.slice().sort(function (a, b) { return a - b; }), p99 = sorted[Math.floor(sorted.length * 0.99)], p50 = sorted[Math.floor(sorted.length * 0.5)];
    T.log('pre-limiter amplitude (sum of scheduled envelopes x buses): median ' + p50.toFixed(2) + ', p99 ' + p99.toFixed(2) + ', max ' + s.pre.toFixed(2) + ' over ' + sorted.length + ' samples');
    T.ok(p99 < 1.6 && s.pre < 2.6, 'pre-limiter sum stays moderate (the clipper still caps the output at ' + A.CEILING + ')');
    T.ok(A._debug.voices().filter(function (v) { return v.bus === 'sfx' && !v.stolen; }).length <= A.MAX_SFX, 'sfx voice cap');
    noViolations(ctx, 'race');
    T.eq(A.errors.length, 0, 'no audio errors: ' + A.errors.join('; '));
    /* quit: menu tune, engines released, every persistent source has a stop time */
    r.g.quit();
    ctx.advance(1 / 60); A.frame(1 / 60, r.g);
    T.eq(A.songId, 'menu', 'menu tune after quitting');
    for (var i = 0; i < 120; i++) { ctx.advance(1 / 60); A.frame(1 / 60, r.g); }
    var playing = ctx.playing().filter(function (n) { return n.stopT == null; });
    T.eq(playing.length, 0, 'no source left running without a stop time');
    T.ok(ctx.live() < 400, 'nodes released after the race: ' + ctx.live());
    noViolations(ctx, 'after quit');
  });

  T.test('audio: two players get two engines, panned apart', function () {
    var r = raceRun(2, 1, 'grove'), A = r.A, ctx = r.ctx;
    T.eq(r.stats.engines, 2, 'two engine hums');
    r.g.start({ track: 'grove', laps: 1, demo: true, players: 2, seed: 3, countdown: 0, racer: 'capy', racer2: 'boss' });
    for (var i = 0; i < 120; i++) { ctx.advance(1 / 60); r.g.tick(1 / 60); }
    var en = A._debug.engines(), ks = Object.keys(en);
    T.eq(ks.length, 2, 'two engines live');
    if (en[ks[0]].pan) T.ok(en[ks[0]].pan.pan.last * en[ks[1]].pan.pan.last < 0, 'panned to opposite sides');
    T.ok(Math.abs(en[ks[0]].a.frequency.last - en[ks[1]].a.frequency.last) > 0.5, 'different racers, different motor pitch');
    noViolations(ctx);
    r.g.quit();
  });

  T.test('audio: warp is silent but the results tune still follows; pause ducks; mute schedules nothing', function () {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx, g = SR.game;
    g.start({ track: 'canyon', laps: 1, demo: true, players: 1, seed: 9, countdown: 3 });
    var before = A.played.length;
    g.warp(400);
    T.eq(g.state, 'results', 'warped to results');
    T.eq(A.played.length, before, 'nothing played during the warp');
    ctx.advance(1 / 60); g.tick(1 / 60);
    T.ok(names(A).indexOf('sting') >= 0 && A.songId === 'results', 'results sting and tune after the warp');
    /* pause */
    g.start({ track: 'lagoon', laps: 2, demo: true, players: 1, seed: 9, countdown: 0 });
    for (var i = 0; i < 180; i++) { ctx.advance(1 / 60); g.tick(1 / 60); }
    T.eq(A.songId, 'lagoon', 'lagoon tune');
    g.pause(true); ctx.advance(1 / 60); g.tick(1 / 60); ctx.advance(0.05); g.tick(0.05);
    T.near(A.mix.bus.music.gain.last, A.BUS.music * 0.3, 1e-6, 'music ducked while paused');
    var en = A._debug.engines(), k0 = Object.keys(en)[0];
    T.eq(en[k0].out.gain.last, 0, 'engine silent while paused');
    T.ok(names(A).indexOf('pauseOn') >= 0, 'pause blip');
    g.pause(false); ctx.advance(0.05); g.tick(0.05);
    T.near(A.mix.bus.music.gain.last, A.BUS.music, 1e-6, 'music back up');
    /* mute */
    A.setMuted(true);
    T.eq(A.mix.master.gain.last, 0, 'master fades to 0');
    var n0 = ctx.nodes.length;
    A.sfx('go'); A.sfx('honk'); SR.events.emit('horn', { type: 'horn', t: 0, race: g.race, kart: g.race.humans[0] });
    for (i = 0; i < 60; i++) { ctx.advance(1 / 60); g.tick(1 / 60); }
    T.eq(ctx.nodes.length, n0, 'muted: no new nodes at all (music and sfx)');
    A.setMuted(false);
    T.eq(A.mix.master.gain.last, 1, 'unmuted');
    for (i = 0; i < 60; i++) { ctx.advance(1 / 60); g.tick(1 / 60); }
    T.ok(ctx.nodes.length > n0, 'music resumes after unmute');
    noViolations(ctx);
    g.quit();
  });

  T.test('audio: unlock before or after the first race both end up with the right tune', function () {
    var SR = SRX(), A = SR.audio, g = SR.game;
    A._debug.detach(); if (g.race) g.quit();
    A.ContextClass = function () { return (CUR = new FakeCtx()); };
    g.start({ track: 'lagoon', laps: 1, demo: true, players: 1, seed: 1, countdown: 3 });
    T.eq(A.songWanted, 'lagoon');
    T.ok(A.unlock(), 'unlock mid-countdown');
    var ctx = CUR;
    for (var i = 0; i < 60 * 5; i++) { ctx.advance(1 / 60); g.tick(1 / 60); }
    T.eq(A.songId, 'lagoon', 'tune starts at GO after a late unlock');
    g.quit(); ctx.advance(1 / 60); g.tick(1 / 60);
    T.eq(A.songId, 'menu', 'menu tune');
    noViolations(ctx);
  });

  T.test('audio: a stress burst of 300 events in one second stays capped', function () {
    var f = fresh(), SR = f.SR, A = f.A, ctx = f.ctx, g = SR.game;
    var race = g.start({ track: 'grove', laps: 1, demo: true, players: 1, seed: 5, countdown: 0 });
    SR.sim.run(race, 1, null);
    var h = race.humans[0], types = ['hit', 'bonk', 'itemUse', 'land', 'boost', 'horn', 'say', 'pickup'];
    var maxSfx = 0;
    for (var i = 0; i < 300; i++) {
      var k = race.karts[i % 8], o = race.karts[(i + 1) % 8], ty = types[i % types.length];
      k.x = h.x + (i % 5); k.z = h.z + (i % 3);
      SR.events.emit(ty, { type: ty, t: race.t, race: race, kart: k, a: k, b: o, kind: 'spin', item: SR.ITEM_IDS[i % 8], speed: 9, airTime: 1, source: 'strip', duration: 1, text: 'Oof!', box: { x: k.x, z: k.z }, got: true });
      if (i % 5 === 0) { ctx.advance(1 / 60); A.frame(1 / 60, g); }
      maxSfx = Math.max(maxSfx, A._debug.voices().filter(function (v) { return v.bus === 'sfx' && !v.stolen; }).length);
    }
    T.ok(maxSfx <= A.MAX_SFX, 'sfx voices capped at ' + A.MAX_SFX + ' (saw ' + maxSfx + ')');
    T.ok(A._debug.voices().filter(function (v) { return v.bus === 'voice' && !v.stolen; }).length <= A.MAX_VOICE, 'voice cap');
    T.ok(ctx.live() < 900, 'live nodes bounded under a burst: ' + ctx.live());
    noViolations(ctx);
    T.eq(A.errors.length, 0, 'no audio errors: ' + A.errors.join('; '));
    g.quit();
  });
};
