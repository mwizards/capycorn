/* ORANGE SQUAD — audio.js (AUDIO LANE owns this file). Loaded after render.js, before game.js.
   Every sound and every note is synthesised here with WebAudio: no audio files, no network, no borrowed melodies.
   All music below was composed for this game.

   API (game.js and ui.js call these; names are fixed):
     SQ.audio.unlock()               first pointer/key/touch gesture: create or resume the AudioContext
     SQ.audio.sfx(name, opts)        play one sound. opts {x, y (world tiles, for pan + distance), vol, pitch, when (s from now),
                                     global (no distance/pan), pan, state}. Names: Object.keys(SQ.audio.RECIPES)
     SQ.audio.music(trackId|null)    'menu','meadow','grove','river','canyon','night','boss' or a mission id ('picnic'...),
                                     'results' (= the menu tune), null = fade out. While a mission is on screen the track
                                     follows the mission (and switches to 'boss' while a boss is standing).
     SQ.audio.setMuted(bool) / toggleMute() -> bool / muted   remembered in localStorage 'orangeSquad.muted'
     SQ.audio.frame(dt, state, game) once per rendered frame: music scheduler, layers, portal hum, projectile/anim cues
     SQ.audio.onEvent(ev, state)     every LIVE sim event (game.js dispatch). EVENT_SFX maps simple events to sounds,
                                     HANDLERS hold the ones that look at the payload, SILENT lists the events that make
                                     no sound on purpose.
     SQ.audio.onScreen(screen, prev) screen changes + 'pause'/'resume'
     SQ.audio.debug()                counters for tests and the self-test
   MIXER  voices -> sfx bus ┐
          notes  -> layer -> track -> music bus ┴-> mix -> limiter (DynamicsCompressor) -> master (mute) -> speakers
     Headroom rule (checked by dev/tests/audio.test.js): the sum of every sounding voice's peak x sfx bus, plus the sum
     of every sounding note's peak x music bus, stays under CFG.ceiling before the limiter. The voice allocator and the
     note allocator enforce it (they steal or scale), and CFG.maxVoices caps the number of simultaneous effects.
   CUES WITHOUT AN EVENT  Enemy projectiles have no spawn event, so frame() watches state.projectiles for new ids:
     a slinger's lob = twang + falling whistle, a cannon's shot = boom, a 'crown' projectile = spinning whirr. It also
     watches invader anims: the king going 'roar' roars, anything going 'charge' charges.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var A = SQ.audio = SQ.audio || {};
  if (typeof A._teardown === 'function') { try { A._teardown(); } catch (e) { /* reload in tests */ } }
  var KEY = 'orangeSquad.muted';

  // ------------------------------------------------------------------ mixer constants
  // ceiling check: (sfxBudget + humMax) * sfxBus + musicBudget * musicBus = (1.46+0.14)*0.42 + 1.1*0.28 = 0.98 <= 1
  // So the limiter's INPUT never passes 1.0. The limiter (threshold -10 dB, ratio 16) then holds its output near
  // -9.4 dB (0.34) at most, and master is the make-up gain after it: 0.34 * 2.2 = 0.75 at the very worst.
  // (Measured with an OfflineAudioContext in Chrome: tunes peak 0.5-0.85 (limiter attack transients), a 300-sound storm ~0.7.)
  var CFG = A.CFG = {
    master: 2.2, ceiling: 1.0, sfxBus: 0.42, musicBus: 0.28, sfxBudget: 1.46, humMax: 0.14, musicBudget: 1.1,
    limThreshold: -10, limKnee: 3, limRatio: 16, sfxGain: 1.25,
    maxVoices: 22, lookahead: 0.3, cull: 0.04, duckPause: 0.35, duckSting: 0.45
  };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mf(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  function fin(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }

  // ------------------------------------------------------------------ runtime
  var ctx = null, bus = null, noiseBuf = null;
  var voices = [], notes = [], insts = [], cur = null;
  var lastPlay = {}, varyN = {}, rngS = 0x2545F491;
  var scan = { state: null, projId: 0, anim: null }, evState = null;
  var hum = null, humT = -1, humOffT = 0, humLevel = 0;
  var music = { drive: 0, driveTarget: -1, lastHot: -99, pauseDuck: 1, stingUntil: 0, pendingMenuAt: 0, applied: undefined };
  var coin = { t: -9, n: 0 };
  var stats = { voicesMade: 0, voicesDropped: 0, voicesStolen: 0, notesMade: 0, notesTrimmed: 0, maxVoices: 0 };
  function rnd() { rngS = (Math.imul(rngS, 1664525) + 1013904223) >>> 0; return rngS / 4294967296; }

  A.muted = false;
  try { A.muted = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1'; } catch (e) { A.muted = false; }
  A.ready = false;
  A.track = null;

  // ------------------------------------------------------------------ context + graph
  function install(c) {
    ctx = c;
    var g = function (v, tag) { var n = ctx.createGain(); n.gain.value = v; if (tag) n._sqTag = tag; return n; };
    bus = { sfx: g(CFG.sfxBus, 'sfxBus'), music: g(CFG.musicBus, 'musicBus'), mix: g(1, 'mix'), master: g(A.muted ? 0 : CFG.master, 'master') };
    var comp = ctx.createDynamicsCompressor();
    comp._sqTag = 'limiter';
    comp.threshold.value = CFG.limThreshold; comp.knee.value = CFG.limKnee; comp.ratio.value = CFG.limRatio; comp.attack.value = 0.002; comp.release.value = 0.15;
    bus.comp = comp;
    bus.sfx.connect(bus.mix); bus.music.connect(bus.mix); bus.mix.connect(comp); comp.connect(bus.master); bus.master.connect(ctx.destination);
    // one shared buffer of white noise (deterministic LCG; never Math.random so tests repeat)
    var sr = ctx.sampleRate || 44100, len = Math.floor(sr * 1.5);
    noiseBuf = ctx.createBuffer(1, len, sr);
    var d = noiseBuf.getChannelData(0), s = 22222;
    for (var i = 0; i < len; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; d[i] = (s / 2147483648) - 1; }
    A.ready = true;
    music.applied = undefined;
  }
  A.unlock = function () {
    if (ctx) { if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) { /* ignore */ } } return true; }
    var W = typeof window !== 'undefined' ? window : null;
    var AC = W && (W.AudioContext || W.webkitAudioContext);
    if (!AC) return false;
    var c = null;
    try { c = new AC({ latencyHint: 'interactive' }); } catch (e) { try { c = new AC(); } catch (e2) { c = null; } }
    if (!c) return false;
    install(c);
    try { // iOS wants a sound started inside the gesture
      var b = ctx.createBuffer(1, 1, ctx.sampleRate || 44100), src = ctx.createBufferSource();
      src.buffer = b; src.connect(ctx.destination); src.onended = function () { try { src.disconnect(); } catch (e) { /* ok */ } };
      src.start(ctx.currentTime);
    } catch (e) { /* ignore */ }
    if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) { /* ignore */ } }
    applyMusic(currentState(), SQ.game);
    return true;
  };
  // TEST HOOK: run on a given (fake) AudioContext
  A._useContext = function (c) { A._teardown(); install(c); return A; };
  A._teardown = function () {
    voices.forEach(function (v) { cleanVoice(v); }); voices = [];
    notes.forEach(function (n) { cleanNote(n); }); notes = [];
    insts.forEach(function (i) { killInst(i); }); insts = []; cur = null;
    if (hum) killHum();
    if (bus) ['sfx', 'music', 'mix', 'comp', 'master'].forEach(function (k) { try { bus[k].disconnect(); } catch (e) { /* ok */ } });
    ctx = null; bus = null; noiseBuf = null; A.ready = false;
    lastPlay = {}; varyN = {}; scan = { state: null, projId: 0, anim: null }; evState = null;
    humT = -1; humOffT = 0; humLevel = 0; coin = { t: -9, n: 0 };
    music = { drive: 0, driveTarget: -1, lastHot: -99, pauseDuck: 1, stingUntil: 0, pendingMenuAt: 0, applied: undefined };
    for (var k in stats) stats[k] = 0;
  };
  A.context = function () { return ctx; };

  A.setMuted = function (b) {
    A.muted = !!b;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, A.muted ? '1' : '0'); } catch (e) { /* private mode */ }
    if (ctx && bus) {
      var t = ctx.currentTime;
      bus.master.gain.cancelScheduledValues(t);
      bus.master.gain.setTargetAtTime(A.muted ? 0 : CFG.master, t, 0.03);
      if (A.muted) { voices.slice().forEach(function (v) { stealVoice(v, t); }); }
    }
    if (!A.muted) A.sfx('click', { global: true });
    return A.muted;
  };
  A.toggleMute = function () { return A.setMuted(!A.muted); };

  // ------------------------------------------------------------------ space: pan + distance from the camera centre
  function currentState() { return SQ.game && SQ.game.state || null; }
  function spatial(st, x, y) {
    if (!st || !st.cam || typeof x !== 'number' || typeof y !== 'number' || !isFinite(x) || !isFinite(y)) return { g: 1, pan: 0, d: 0 };
    var c = st.cam, z = fin(c.zoom, 1) || 1;
    var dx = ((x - y) - (fin(c.x, 0) - fin(c.y, 0))) * 40 * z, dy = ((x + y) - (fin(c.x, 0) + fin(c.y, 0))) * 20 * z;
    var hw = Math.max(100, fin(c.w, 960) / 2), hh = Math.max(80, fin(c.h, 540) / 2);
    var nx = dx / hw, ny = dy / hh, d = Math.sqrt(nx * nx + ny * ny);
    var g = d <= 0.85 ? 1 : Math.max(0, 1 - (d - 0.85) / 1.6);
    return { g: g, pan: clamp(nx * 0.7, -0.85, 0.85), d: d };
  }
  A.spatial = spatial;

  // ------------------------------------------------------------------ sound recipes
  // layer {w: osc type | 'noise', f0, f1 (glide target), d (s), p (peak, the layers of one sound sum to <= 1), t (offset),
  //        a (attack), h (hold), c:'lin' glide, ft/ff/ff1/q (filter on a tone; noise uses f0/f1 as its filter), lfo:[rate, depth]}
  function T(w, f0, f1, d, p, x) { var L = { w: w, f0: f0, f1: f1 || 0, d: d, p: p, t: 0 }; if (x) for (var k in x) L[k] = x[k]; return L; }
  function Nz(f0, f1, d, p, x) { return T('noise', f0, f1, d, p, x); }
  function seqL(w, midis, gap, d, p, x, k) {
    var out = [];
    for (var i = 0; i < midis.length; i++) { var o = { t: i * gap }; if (x) for (var q in x) o[q] = q === 't' ? x.t + i * gap : x[q]; out.push(T(w, mf(midis[i]) * (k || 1), 0, d, p, o)); }
    return out;
  }
  function S(layers, v, p) { return { L: layers, v: v, p: p }; }
  var LP = function (ff, ff1) { return { ft: 'lowpass', ff: ff, ff1: ff1 }; };
  function lp(x, ff, ff1) { x = x || {}; x.ft = 'lowpass'; x.ff = ff; if (ff1) x.ff1 = ff1; return x; }

  var R = A.RECIPES = {
    // interface
    click: function (k) { return S([T('square', 1800 * k, 900 * k, 0.03, 0.5, LP(4000)), T('sine', 900 * k, 0, 0.05, 0.4)], 0.3, 9); },
    // hero weapons: each has its own voice
    pop: function (k) { return S([T('square', 560 * k, 170 * k, 0.075, 0.5, lp({ a: 0.002 }, 2800, 700)), Nz(2400 * k, 900 * k, 0.035, 0.35, { q: 1.1 }), T('sine', 140 * k, 70 * k, 0.06, 0.15)], 0.3, 3); },
    triple: function (k) { return S([T('square', 620 * k, 200 * k, 0.06, 0.3, LP(3000)), T('square', 760 * k, 240 * k, 0.05, 0.22, lp({ t: 0.02 }, 3000)), T('square', 900 * k, 280 * k, 0.05, 0.18, lp({ t: 0.04 }, 3000)), Nz(2600 * k, 1000 * k, 0.03, 0.25)], 0.32, 3); },
    rapid: function (k) { return S([T('triangle', 1100 * k, 500 * k, 0.045, 0.6), Nz(5000 * k, 2500 * k, 0.02, 0.4, { ft: 'highpass' })], 0.24, 2); },
    lob: function (k) { return S([T('sine', 180 * k, 90 * k, 0.12, 0.5), T('triangle', 300 * k, 620 * k, 0.18, 0.3, { t: 0.02 }), Nz(800 * k, 300 * k, 0.06, 0.2)], 0.4, 3); },
    bouncer: function (k) { return S([T('square', 330 * k, 990 * k, 0.09, 0.35, lp({ lfo: [28, 60] }, 2500)), T('sine', 660 * k, 1320 * k, 0.08, 0.3)], 0.28, 3); },
    towerPop: function (k) { return S([T('square', 380 * k, 130 * k, 0.08, 0.5, LP(1800)), Nz(1600 * k, 600 * k, 0.04, 0.3)], 0.22, 2); },
    mortar: function (k) { return S([T('sine', 120 * k, 50 * k, 0.22, 0.6), Nz(500 * k, 200 * k, 0.12, 0.4, { ft: 'lowpass' })], 0.36, 2); },
    friendPop: function (k) { return S([T('triangle', 900 * k, 400 * k, 0.05, 0.6), Nz(3000 * k, 1500 * k, 0.02, 0.3)], 0.2, 1); },
    // the melon bomb: a falling whistle while it flies, then the big squelch on 'splash'
    bombThrow: function (k, o) { var d = clamp(fin(o.flight, 0.75), 0.3, 2); return S([Nz(1500, 600, 0.12, 0.3), T('sine', 1700 * k, 500 * k, d, 0.45, { a: 0.05 }), T('triangle', 850 * k, 250 * k, d, 0.2, { a: 0.05 })], 0.3, 6); },
    // hits and splats
    splat: function (k) { return S([Nz(1100 * k, 300 * k, 0.09, 0.55, { q: 0.8 }), T('sine', 260 * k, 90 * k, 0.08, 0.35)], 0.28, 2); },
    bigSplat: function (k) { return S([Nz(900 * k, 200 * k, 0.2, 0.45, { q: 0.7 }), T('sine', 220 * k, 60 * k, 0.16, 0.3), T('triangle', 520 * k, 180 * k, 0.1, 0.2, { t: 0.02 })], 0.4, 4); },
    dizzy: function (k) { return S([T('triangle', 900 * k, 500 * k, 0.55, 0.45, { t: 0.02, a: 0.02, lfo: [11, 90] }), T('sine', 1800 * k, 1000 * k, 0.5, 0.2, { t: 0.04, lfo: [11, 160] })], 0.16, 2); },
    squelch: function (k) { return S([Nz(700 * k, 180 * k, 0.25, 0.5, { q: 0.6 }), T('sine', 180 * k, 55 * k, 0.2, 0.4)], 0.4, 4); },
    bigSquelch: function (k) { return S([T('sine', 110 * k, 32 * k, 0.55, 0.45, { a: 0.003 }), Nz(1200 * k, 120 * k, 0.7, 0.35, { q: 0.5 }), Nz(3000 * k, 400 * k, 0.35, 0.2, { t: 0.03 })], 0.75, 8); },
    plop: function (k) { return S([T('sine', 420 * k, 140 * k, 0.1, 0.6), Nz(1400 * k, 500 * k, 0.05, 0.3)], 0.2, 2); },
    thud: function (k) { return S([T('sine', 160 * k, 70 * k, 0.07, 0.6), Nz(600 * k, 300 * k, 0.04, 0.3, { ft: 'lowpass' })], 0.2, 1); },
    knock: function (k) { return S([T('square', 240 * k, 140 * k, 0.06, 0.4, LP(1200)), Nz(1800 * k, 900 * k, 0.04, 0.4, { q: 1.4 })], 0.24, 2); },
    boingSmall: function (k) { return S([T('triangle', 500 * k, 1500 * k, 0.12, 0.7, { lfo: [30, 80] })], 0.24, 1); },
    // invaders
    yelp: function (k) { return S([T('sawtooth', 700 * k, 1100 * k, 0.05, 0.3, LP(2400)), T('sawtooth', 1100 * k, 600 * k, 0.09, 0.3, lp({ t: 0.045 }, 2400))], 0.14, 1); },
    suck: function (k) { return S([Nz(300 * k, 3000 * k, 0.42, 0.5, { a: 0.25, q: 1.2 }), T('sine', 200 * k, 900 * k, 0.4, 0.3, { a: 0.3 })], 0.24, 2); },
    gone: function (k) { return S([T('sine', 700 * k, 1400 * k, 0.06, 0.6), Nz(4000 * k, 2000 * k, 0.03, 0.3)], 0.24, 2); },
    escape: function (k) { return S([T('triangle', 700 * k, 300 * k, 0.3, 0.5, { a: 0.02 })], 0.2, 3); },
    huh: function (k) { return S([T('triangle', mf(76) * k, 0, 0.09, 0.5), T('triangle', mf(81) * k, mf(83) * k, 0.14, 0.5, { t: 0.1 })], 0.14, 1); },
    found: function (k) { return S([T('square', mf(84) * k, 0, 0.07, 0.5, LP(3000)), T('square', mf(88) * k, 0, 0.06, 0.4, lp({ t: 0.06 }, 3000))], 0.12, 2); },
    giveUp: function (k) { return S([T('triangle', mf(79) * k, mf(72) * k, 0.25, 0.6, { a: 0.02 })], 0.11, 1); },
    growl: function (k) { return S([T('sawtooth', 95 * k, 80 * k, 0.4, 0.5, lp({ lfo: [22, 15], a: 0.05 }, 600)), Nz(400 * k, 300 * k, 0.35, 0.3, { ft: 'lowpass', a: 0.05 })], 0.28, 5); },
    pounce: function (k) { return S([Nz(1200 * k, 4000 * k, 0.14, 0.6, { q: 0.8 }), T('sawtooth', 300 * k, 140 * k, 0.12, 0.3, LP(1500))], 0.3, 4); },
    rumble: function (k, o) { var d = clamp(fin(o.dur, 1), 0.4, 2.5); return S([T('sawtooth', 55 * k, 70 * k, d, 0.45, lp({ a: d * 0.6, lfo: [14, 6] }, 300)), Nz(180 * k, 260 * k, d, 0.4, { ft: 'lowpass', a: d * 0.6 })], 0.45, 7); },
    charge: function (k) { return S([Nz(400 * k, 1800 * k, 0.5, 0.45, { a: 0.04 }), T('sawtooth', 80 * k, 130 * k, 0.45, 0.35, LP(700)), T('sine', 60 * k, 40 * k, 0.3, 0.2, { t: 0.05 })], 0.45, 6); },
    twang: function (k) { return S([T('triangle', 380 * k, 300 * k, 0.25, 0.55, { a: 0.002, lfo: [35, 25] }), Nz(2500 * k, 1500 * k, 0.04, 0.3)], 0.28, 3); },
    acornWhistle: function (k, o) { var d = clamp(fin(o.flight, 1.1), 0.4, 2.5); return S([T('sine', 1500 * k, 700 * k, d, 0.7, { a: 0.1 })], 0.11, 3); },
    acornThud: function (k) { return S([T('sine', 230 * k, 90 * k, 0.12, 0.55), Nz(900 * k, 400 * k, 0.08, 0.45, { ft: 'lowpass' })], 0.28, 3); },
    cannon: function (k) { return S([T('sine', 90 * k, 35 * k, 0.45, 0.45), Nz(1500 * k, 150 * k, 0.5, 0.4, { q: 0.6 }), T('square', 160 * k, 60 * k, 0.12, 0.15, LP(600))], 0.55, 6); },
    cannonAim: function (k) { return S([0, 0.12, 0.24, 0.36].map(function (t, i) { return T('square', (1100 + i * 120) * k, 0, 0.025, 0.2, lp({ t: t }, 3500)); }), 0.16, 6); },
    portalPuff: function (k) { return S([Nz(600 * k, 2400 * k, 0.3, 0.5, { a: 0.08 }), T('sine', mf(84) * k, mf(91) * k, 0.25, 0.25, { a: 0.05 })], 0.13, 1); },
    portalHit: function (k) { return S([T('sawtooth', 1400 * k, 500 * k, 0.08, 0.4, LP(3000)), T('sine', 2200 * k, 2800 * k, 0.07, 0.3)], 0.22, 2); },
    portalClose: function () {
      return S([Nz(3000, 200, 0.6, 0.35, { a: 0.4, q: 0.9 }), T('sine', 600, 80, 0.6, 0.25, { a: 0.4 }),
        T('triangle', mf(84), 0, 0.6, 0.12, { t: 0.62 }), T('triangle', mf(88), 0, 0.6, 0.1, { t: 0.66 }), T('triangle', mf(91), 0, 0.7, 0.1, { t: 0.7 }), T('sine', mf(96), 0, 0.8, 0.08, { t: 0.74 })], 0.6, 8);
    },
    shockwave: function () { return S([T('sine', 70, 30, 0.7, 0.5), Nz(800, 100, 0.7, 0.4, { ft: 'lowpass' })], 0.6, 7); },
    // the Cheetah King
    roar: function (k) { return S([T('sawtooth', 150 * k, 90 * k, 1.1, 0.35, lp({ lfo: [18, 12], a: 0.08 }, 900, 400)), T('sawtooth', 75 * k, 50 * k, 1.1, 0.3, lp({ a: 0.1 }, 500)), Nz(700 * k, 300 * k, 1.0, 0.3, { a: 0.1 })], 0.6, 8); },
    crownThrow: function (k) { return S([T('triangle', 1300 * k, 0, 0.8, 0.4, { lfo: [16, 400], a: 0.05 }), Nz(3000 * k, 0, 0.8, 0.2, { lfo: [16, 1500] })], 0.13, 4); },
    crownFall: function () { return S([T('sine', mf(96), 0, 1.0, 0.3, { a: 0.002 }), T('sine', mf(103), 0, 0.7, 0.15), T('triangle', mf(91), 0, 0.12, 0.2, { t: 0.25 }), T('triangle', mf(94), 0, 0.12, 0.15, { t: 0.38 }), T('triangle', mf(89), 0, 0.15, 0.15, { t: 0.5 })], 0.35, 9); },
    bossDown: function () { return S([T('sawtooth', 300, 90, 1.3, 0.45, lp({ lfo: [6, 14], a: 0.05 }, 900, 300)), Nz(500, 150, 0.9, 0.3, { t: 0.2 })], 0.42, 9); },
    // pickups and power-ups
    coin: function (k) { return S([T('square', mf(84) * k, 0, 0.05, 0.3, LP(5000)), T('square', mf(91) * k, 0, 0.12, 0.3, lp({ t: 0.05 }, 5000))], 0.13, 3); },
    heart: function (k) { return S(seqL('sine', [72, 76, 79, 84], 0.06, 0.22, 0.22, null, k), 0.26, 5); },
    bombPick: function (k) { return S([T('sine', 300 * k, 600 * k, 0.1, 0.5), T('triangle', mf(79) * k, 0, 0.15, 0.4, { t: 0.08 })], 0.24, 4); },
    pickup: function (k) { return S([T('triangle', mf(81) * k, mf(88) * k, 0.1, 0.6)], 0.17, 3); },
    weaponGet: function () { return S([Nz(1500, 600, 0.06, 0.3), T('square', 220, 110, 0.07, 0.2, LP(900))].concat(seqL('triangle', [72, 79, 84], 0.07, 0.25, 0.16, { t: 0.08 })), 0.32, 6); },
    weaponEnd: function () { return S([T('triangle', mf(79), mf(72), 0.2, 0.8)], 0.22, 3); },
    powerStar: function () { return S(seqL('sine', [72, 76, 79, 84, 88], 0.045, 0.2, 0.16).concat([Nz(7000, 9000, 0.3, 0.12, { ft: 'highpass', t: 0.1 })]), 0.32, 7); },
    bubble: function () { return S([T('sine', 300, 900, 0.25, 0.45, { lfo: [18, 40] }), T('sine', 900, 1800, 0.15, 0.25, { t: 0.12 })], 0.3, 7); },
    zoomUp: function () { return S([T('sawtooth', 200, 1200, 0.35, 0.35, LP(1200, 4000)), Nz(1000, 6000, 0.35, 0.3)], 0.24, 7); },
    magnet: function () { return S([T('sine', 220, 0, 0.6, 0.3, { lfo: [7, 30], a: 0.05 }), T('triangle', 440, 0, 0.6, 0.2, { lfo: [7, 60], a: 0.05 })].concat(seqL('sine', [84, 91], 0.15, 0.2, 0.15, { t: 0.3 })), 0.26, 7); },
    powerEnd: function () { return S([T('triangle', mf(84), mf(72), 0.3, 0.5, { a: 0.01 })], 0.13, 4); },
    levelUp: function (k, o) { var lv = clamp(fin(o.level, 2), 1, 3); var ns = lv >= 3 ? [72, 76, 79, 84, 88] : [72, 76, 79, 84]; return S(seqL('square', ns, 0.06, 0.16, 0.16, LP(3200)), 0.3, 7); },
    levelDown: function () { return S([T('square', mf(76), mf(69), 0.18, 0.4, LP(2000)), T('square', mf(72), mf(64), 0.25, 0.4, lp({ t: 0.16 }, 2000))], 0.22, 6); },
    shieldBlock: function (k) { return S([T('sine', 500 * k, 1100 * k, 0.14, 0.5, { lfo: [25, 60] }), Nz(4000, 3000, 0.05, 0.2)], 0.27, 6); },
    // heroes
    oof: function (k) { return S([T('square', 420 * k, 200 * k, 0.16, 0.4, LP(1600)), T('sine', 180 * k, 80 * k, 0.15, 0.3), Nz(1200 * k, 600 * k, 0.06, 0.2)], 0.38, 7); },
    heroDizzy: function (k) { return S([T('triangle', 700 * k, 250 * k, 0.6, 0.45, { lfo: [9, 60] }), T('sine', mf(96), 0, 0.12, 0.12, { t: 0.4 }), T('sine', mf(100), 0, 0.12, 0.12, { t: 0.55 }), T('sine', mf(96), 0, 0.12, 0.12, { t: 0.7 })], 0.3, 7); },
    hug: function () { return S(seqL('triangle', [67, 71, 74, 79], 0.08, 0.35, 0.18).concat([T('sine', mf(83), 0, 0.6, 0.15, { t: 0.34 })]), 0.32, 8); },
    heal: function () { return S([T('sine', mf(88), mf(93), 0.12, 0.5), T('sine', mf(93), 0, 0.15, 0.3, { t: 0.08 })], 0.09, 2); },
    whoosh: function (k) { return S([Nz(600 * k, 2200 * k, 0.2, 0.7, { a: 0.05, q: 0.7 })], 0.2, 3); },
    rustleIn: function () { return S([Nz(3000, 1500, 0.35, 0.5, { a: 0.05, lfo: [14, 600] }), T('sine', mf(72), mf(76), 0.25, 0.2, { t: 0.1, a: 0.05 })], 0.25, 5); },
    rustleOut: function () { return S([Nz(2000, 3500, 0.3, 0.5, { a: 0.03, lfo: [16, 500] }), T('sine', mf(76), mf(72), 0.2, 0.15, { t: 0.05 })], 0.22, 5); },
    leavesFall: function () { return S([Nz(3500, 900, 0.9, 0.5, { a: 0.1, lfo: [9, 700] }), T('triangle', mf(84), mf(72), 0.7, 0.15, { a: 0.05 })], 0.21, 4); },
    leavesGrow: function () { return S([Nz(900, 3500, 0.7, 0.45, { a: 0.3, lfo: [10, 600] })].concat(seqL('sine', [79, 84], 0.2, 0.3, 0.15, { t: 0.4 })), 0.2, 4); },
    rustle: function () { return S([Nz(2500, 2000, 0.25, 0.7, { a: 0.02, lfo: [18, 700] })], 0.17, 2); },
    // the Snack Palace
    steal: function () { return S(seqL('square', [76, 74, 72, 71], 0.06, 0.09, 0.15, LP(2200)).concat([T('square', mf(88), 0, 0.08, 0.15, lp({ t: 0.3 }, 3000)), T('square', mf(88), 0, 0.08, 0.15, lp({ t: 0.42 }, 3000))]), 0.3, 7); },
    drop: function () { return S([T('sine', mf(84), mf(79), 0.1, 0.6)], 0.2, 3); },
    snackSave: function () { return S(seqL('triangle', [72, 76, 79], 0.06, 0.18, 0.22).concat([T('sine', mf(84), 0, 0.3, 0.2, { t: 0.18 })]), 0.3, 6); },
    snackLost: function () { return S([T('triangle', mf(72), mf(65), 0.4, 0.5, { a: 0.02 })], 0.24, 6); },
    // building and breaking
    boing: function (k) { return S([T('triangle', 180 * k, 520 * k, 0.32, 0.5, { lfo: [12, 50], a: 0.005 }), T('sine', 90 * k, 260 * k, 0.3, 0.3), Nz(800, 400, 0.05, 0.2)], 0.45, 7); },
    boingUp: function () { return S([T('triangle', 240, 700, 0.32, 0.45, { lfo: [12, 60], a: 0.005 }), T('sine', 120, 350, 0.3, 0.25)].concat(seqL('sine', [84, 88, 91], 0.06, 0.2, 0.1, { t: 0.2 })), 0.45, 7); },
    nope: function () { return S([T('square', mf(60), 0, 0.09, 0.4, LP(900)), T('square', mf(56), 0, 0.12, 0.4, lp({ t: 0.11 }, 900))], 0.2, 4); },
    crack: function () { return S([Nz(2500, 700, 0.15, 0.55, { q: 0.9 }), T('square', 200, 90, 0.1, 0.3, LP(800)), Nz(1200, 400, 0.1, 0.15, { t: 0.06 })], 0.36, 4); },
    tentDown: function () { return S([Nz(800, 200, 0.5, 0.5), T('triangle', 300, 120, 0.4, 0.3)], 0.4, 5); },
    cageOpen: function () { return S([T('square', 900, 700, 0.08, 0.25, { ft: 'bandpass', ff: 2000 }), T('sine', 2400, 2300, 0.4, 0.2), Nz(5000, 4000, 0.06, 0.2), T('triangle', 700, 1100, 0.3, 0.2, { t: 0.12 })], 0.34, 6); },
    yay: function () { return S(seqL('square', [72, 76, 79, 84, 79, 84], 0.07, 0.12, 0.12, LP(3000)).concat([Nz(3000, 3200, 0.6, 0.2, { a: 0.1 })]), 0.4, 7); },
    hop: function (k) { return S([T('sine', 400 * k, 800 * k, 0.07, 0.8)], 0.14, 1); },
    secret: function () { return S(seqL('sine', [79, 83, 86, 91, 95], 0.07, 0.35, 0.15).concat([Nz(8000, 9000, 0.5, 0.15, { ft: 'highpass', t: 0.1 })]), 0.35, 8); },
    // waves, raids, objectives
    banner: function () { return S([T('triangle', mf(79), 0, 0.12, 0.35), T('triangle', mf(84), 0, 0.25, 0.35, { t: 0.1 }), Nz(5000, 6000, 0.2, 0.1)], 0.3, 7); },
    waveHorn: function () { return S([T('sawtooth', mf(67), 0, 0.25, 0.3, lp({ a: 0.03 }, 1400)), T('sawtooth', mf(74), 0, 0.5, 0.3, lp({ t: 0.26, a: 0.03 }, 1400)), T('square', mf(55), 0, 0.75, 0.2, lp({ a: 0.03 }, 700))], 0.36, 8); },
    waveClear: function () { return S(seqL('square', [72, 76, 79, 84], 0.09, 0.2, 0.15, LP(3000)).concat(seqL('triangle', [84, 88, 91], 0, 0.6, 0.12, { t: 0.36 })), 0.4, 8); },
    objective: function () { return S([T('sine', mf(84), 0, 0.15, 0.4), T('sine', mf(91), 0, 0.3, 0.4, { t: 0.1 })], 0.27, 7); },
    raidWarn: function () { return S([T('square', mf(69), 0, 0.1, 0.3, LP(1800)), T('square', mf(76), 0, 0.18, 0.3, lp({ t: 0.13 }, 1800)), T('sine', 110, 0, 0.3, 0.25)], 0.34, 8); },
    raidGo: function () { return S([Nz(400, 1500, 0.4, 0.5, { a: 0.1 }), T('sawtooth', 70, 90, 0.35, 0.3, lp({ a: 0.05 }, 300))], 0.3, 6); },
    // stings (music-like, play over a ducked track)
    win: function () {
      return S(seqL('square', [72, 76, 79], 0.12, 0.14, 0.1, LP(3500)).concat([T('square', mf(84), 0, 0.25, 0.12, lp({ t: 0.36 }, 3500))],
        seqL('triangle', [76, 79, 84], 0, 1.1, 0.12, { t: 0.62, a: 0.02 }), [T('sine', mf(60), 0, 1.1, 0.12, { t: 0.62 })]), 0.5, 10);
    },
    retry: function () { return S([T('triangle', mf(72), 0, 0.18, 0.25), T('triangle', mf(67), 0, 0.18, 0.25, { t: 0.2 }), T('triangle', mf(64), 0, 0.18, 0.2, { t: 0.4 }), T('square', mf(67), 0, 0.12, 0.15, lp({ t: 0.75 }, 3000)), T('square', mf(72), 0, 0.25, 0.15, lp({ t: 0.87 }, 3000))], 0.35, 10); },
    fail: function () { return S([T('triangle', mf(67), mf(66), 0.3, 0.3), T('triangle', mf(65), mf(64), 0.3, 0.3, { t: 0.32 }), T('triangle', mf(63), mf(58), 0.7, 0.35, { t: 0.64, lfo: [6, 8] })], 0.35, 10); },
    results: function () { return S(seqL('square', [72, 74, 76, 79, 81, 84], 0.08, 0.12, 0.1, LP(3500)).concat(seqL('triangle', [72, 76, 79], 0, 0.8, 0.12, { t: 0.5 })), 0.42, 10); },
    star: function (k, o) { var f = mf(84 + [0, 4, 7, 12][clamp(fin(o.idx, 0) | 0, 0, 3)]); return S([T('sine', f, 0, 0.5, 0.45), T('sine', f * 2, 0, 0.3, 0.2), Nz(7000, 7000, 0.1, 0.1, { ft: 'highpass' })], 0.35, 10); }
  };

  // per-sound limits: max at once, min gap between starts (s), priority (higher steals lower)
  var LIM = A.LIMITS = {
    pop: { max: 4, gap: 0.045 }, triple: { max: 3, gap: 0.06 }, rapid: { max: 4, gap: 0.05 }, lob: { max: 3, gap: 0.08 }, bouncer: { max: 3, gap: 0.06 },
    towerPop: { max: 2, gap: 0.12 }, mortar: { max: 2, gap: 0.2 }, friendPop: { max: 2, gap: 0.15 },
    splat: { max: 3, gap: 0.05 }, bigSplat: { max: 3, gap: 0.08 }, dizzy: { max: 2, gap: 0.2 }, yelp: { max: 3, gap: 0.09 },
    squelch: { max: 2, gap: 0.1 }, plop: { max: 2, gap: 0.08 }, thud: { max: 2, gap: 0.08 }, knock: { max: 2, gap: 0.1 }, boingSmall: { max: 2, gap: 0.08 },
    suck: { max: 2, gap: 0.15 }, gone: { max: 2, gap: 0.12 }, huh: { max: 2, gap: 0.25 }, found: { max: 2, gap: 0.25 }, giveUp: { max: 1, gap: 0.4 },
    growl: { max: 2, gap: 0.25 }, pounce: { max: 2, gap: 0.12 }, rumble: { max: 2, gap: 0.3 }, charge: { max: 2, gap: 0.2 }, twang: { max: 2, gap: 0.12 },
    acornWhistle: { max: 3, gap: 0.12 }, acornThud: { max: 2, gap: 0.1 }, cannon: { max: 2, gap: 0.2 }, cannonAim: { max: 2, gap: 0.3 },
    portalPuff: { max: 2, gap: 0.3 }, portalHit: { max: 2, gap: 0.1 }, coin: { max: 3, gap: 0.04 }, rustle: { max: 1, gap: 0.3 },
    hop: { max: 1, gap: 0.2 }, heal: { max: 1, gap: 0.5 }, nope: { max: 1, gap: 1.0 }, roar: { max: 1, gap: 1.5 }, crownThrow: { max: 1, gap: 0.5 },
    whoosh: { max: 2, gap: 0.1 }, escape: { max: 2, gap: 0.3 }, crack: { max: 2, gap: 0.1 }, raidWarn: { max: 2, gap: 0.35 }, raidGo: { max: 2, gap: 0.3 },
    banner: { max: 1, gap: 0.5 }, waveHorn: { max: 1, gap: 1 }, waveClear: { max: 1, gap: 1 }, shockwave: { max: 2, gap: 0.2 }, star: { max: 4, gap: 0 },
    win: { max: 1, gap: 2 }, retry: { max: 1, gap: 2 }, fail: { max: 1, gap: 2 }, results: { max: 1, gap: 2 }
  };
  var LIM_DEFAULT = { max: 2, gap: 0.06 };

  // ------------------------------------------------------------------ voices
  function freqAuto(param, f0, f1, t, fd, curve) {
    f0 = clamp(fin(f0, 440), 20, 20000);
    param.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) {
      f1 = clamp(fin(f1, f0), 20, 20000);
      if (curve === 'lin') param.linearRampToValueAtTime(f1, t + fd); else param.exponentialRampToValueAtTime(f1, t + fd);
    }
  }
  function envelope(param, t, a, h, d, p) {
    a = clamp(a, 0.001, d * 0.6); h = clamp(h || 0, 0, Math.max(0, d - a - 0.01));
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(Math.max(0.0002, p), t + a);
    if (h > 0) param.setValueAtTime(Math.max(0.0002, p), t + a + h);
    param.exponentialRampToValueAtTime(0.0001, t + d);
  }
  function layerEnd(L) { return (L.t || 0) + Math.max(0.02, L.d); }
  // the most that is ever sounding at once during [t0, end): the load only rises at a start, so it is enough to look
  // at t0 and at every start inside the window
  var OV = [];
  function peakLoad(list, t0, end) {
    OV.length = 0;
    for (var i = 0; i < list.length; i++) { var v = list[i]; if (!v.done && v.end > v.start && v.start < end && v.end > t0) OV.push(v); }
    var best = 0, bestN = 0;
    for (var k = -1; k < OV.length; k++) {
      var t = k < 0 ? t0 : OV[k].start;
      if (k >= 0 && t <= t0) continue;
      var s = 0, n = 0;
      for (var j = 0; j < OV.length; j++) { var w = OV[j]; if (w.start <= t && w.end > t) { s += w.peak; n++; } }
      if (s > best) best = s;
      if (n > bestN) bestN = n;
    }
    return { s: best, n: bestN };
  }
  function loadAt(t0, end) { return peakLoad(voices, t0, end); }
  function prune(now) {
    var keep = [];
    for (var i = 0; i < voices.length; i++) {
      var v = voices[i];
      if (v.done) continue;
      if (v.end < now - 0.3) { cleanVoice(v); continue; }
      keep.push(v);
    }
    voices = keep;
    var kn = [];
    for (i = 0; i < notes.length; i++) { var n = notes[i]; if (n.done) continue; if (n.end < now - 0.3) { cleanNote(n); continue; } kn.push(n); }
    notes = kn;
  }
  function cleanVoice(v) {
    if (v.done) return; v.done = true;
    for (var i = 0; i < v.nodes.length; i++) { try { v.nodes[i].disconnect(); } catch (e) { /* ok */ } }
    v.nodes.length = 0; v.srcs.length = 0;
  }
  function stealVoice(v, at) {
    if (v.done || v.stolen) return;
    v.stolen = true;
    stats.voicesStolen++;
    if (v.start >= at) { // not started yet: cancel outright
      v.srcs.forEach(function (s) { try { s.stop(v.start); } catch (e) { /* ok */ } });
      v.end = v.start; v.peak = 0; v.out._sqEnd = v.start; return;
    }
    var g = v.out.gain, stopT = at + 0.03;
    g.cancelScheduledValues(at); g.setValueAtTime(v.peak, at); g.linearRampToValueAtTime(0, at + 0.025);
    v.srcs.forEach(function (s) { try { s.stop(stopT); } catch (e) { /* ok */ } });
    v.end = Math.min(v.end, stopT); v.out._sqEnd = v.end;
  }
  function vary(name) {
    var c = varyN[name] = ((varyN[name] || 0) + 1) % 6;
    return [1, 1.06, 0.95, 1.11, 0.98, 1.03][c] * (0.985 + rnd() * 0.03);
  }
  A.vary = vary;

  function play(name, o) {
    o = o || {};
    if (!ctx || !bus || A.muted) return null;
    var rec = R[name]; if (!rec) return null;
    var now = ctx.currentTime, when = fin(o.when, 0);
    var t0 = now + 0.006 + Math.max(0, when);
    var lim = LIM[name] || LIM_DEFAULT;
    if (lastPlay[name] != null && Math.abs(t0 - lastPlay[name]) < lim.gap) { stats.voicesDropped++; return null; }
    prune(now);
    var sp = o.global ? { g: 1, pan: clamp(fin(o.pan, 0), -1, 1) } : spatial(o.state || evState || scan.state || currentState(), o.x, o.y);
    if (sp.g < CFG.cull) { stats.voicesDropped++; return null; }
    var same = 0, oldestSame = null;
    for (var i = 0; i < voices.length; i++) { var v0 = voices[i]; if (!v0.done && !v0.stolen && v0.name === name && v0.end > t0) { same++; if (!oldestSame || v0.start < oldestSame.start) oldestSame = v0; } }
    var spec = rec(clamp(fin(o.pitch, 1), 0.25, 4), o);
    var layers = spec.L, prio = spec.p || 3, sum = 0, dur = 0;
    for (i = 0; i < layers.length; i++) { sum += Math.max(0, layers[i].p); dur = Math.max(dur, layerEnd(layers[i])); }
    var norm = sum > 1 ? 1 / sum : 1;
    var vol = Math.max(0, fin(spec.v, 0.3) * CFG.sfxGain * fin(o.vol == null ? 1 : o.vol, 1) * sp.g);
    if (same >= lim.max) { if (lim.max >= 3 && oldestSame) stealVoice(oldestSame, now); else { stats.voicesDropped++; return null; } t0 = Math.max(t0, now + 0.032); }
    var end = t0 + dur; // every layer's envelope is at 0.0001 by now; sources stop 0.02 s later
    // capacity: voice count and the headroom budget (steal lower-priority voices; the new one starts as they finish)
    for (var tries = 0; tries < CFG.maxVoices + 4; tries++) {
      var ld = loadAt(t0, end);
      if (ld.n < CFG.maxVoices && ld.s + vol <= CFG.sfxBudget + 1e-9) break;
      var victim = null;
      for (i = 0; i < voices.length; i++) {
        var w = voices[i];
        if (w.done || w.stolen || !(w.end > w.start && w.start < end && w.end > t0) || w.prio >= prio) continue;
        if (!victim || w.prio < victim.prio || (w.prio === victim.prio && w.start < victim.start)) victim = w;
      }
      if (victim) { stealVoice(victim, now); t0 = Math.max(t0, now + 0.032); end = t0 + dur; continue; }
      if (ld.n >= CFG.maxVoices) { stats.voicesDropped++; return null; }
      var room = CFG.sfxBudget - ld.s;
      if (room < vol * (prio >= 6 ? 0.15 : 0.4) || room < 0.01) { stats.voicesDropped++; return null; }
      vol = room; break;
    }
    var ldf = loadAt(t0, end);
    if (ldf.n >= CFG.maxVoices || ldf.s + vol > CFG.sfxBudget + 1e-9) { stats.voicesDropped++; return null; }
    // build
    var vo = { name: name, start: t0, end: end, peak: vol, prio: prio, nodes: [], srcs: [], live: 0, done: false, out: null };
    var out = ctx.createGain(); out._sqTag = 'vout'; out._sqStart = t0; out._sqEnd = end; out._sqName = name;
    out.gain.value = vol;
    vo.out = out; vo.nodes.push(out);
    var tail = out;
    if (!o.global || sp.pan) {
      if (ctx.createStereoPanner) { var pn = ctx.createStereoPanner(); pn.pan.value = sp.pan; out.connect(pn); pn.connect(bus.sfx); vo.nodes.push(pn); tail = null; }
    }
    if (tail) out.connect(bus.sfx);
    for (i = 0; i < layers.length; i++) buildLayer(vo, layers[i], t0, out, norm);
    voices.push(vo);
    lastPlay[name] = t0;
    stats.voicesMade++;
    var nv = 0; for (i = 0; i < voices.length; i++) if (!voices[i].done && voices[i].end > now) nv++;
    if (nv > stats.maxVoices) stats.maxVoices = nv;
    return vo;
  }
  function buildLayer(vo, L, t0, out, norm) {
    var t = t0 + Math.max(0, L.t || 0), d = Math.max(0.02, L.d), endT = t + d, src, head, flt = null;
    if (L.w === 'noise') {
      src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      flt = ctx.createBiquadFilter(); flt.type = L.ft || 'bandpass';
      freqAuto(flt.frequency, L.f0, L.f1, t, L.fd || d, 'exp');
      flt.Q.setValueAtTime(flt.type === 'bandpass' ? clamp(fin(L.q, 0.9), 0.3, 1.5) : 0, t);
      src.connect(flt); head = flt;
    } else {
      src = ctx.createOscillator(); src.type = L.w;
      freqAuto(src.frequency, L.f0, L.f1, t, L.fd || d, L.c);
      head = src;
      if (L.ft) {
        flt = ctx.createBiquadFilter(); flt.type = L.ft;
        freqAuto(flt.frequency, L.ff || 2000, L.ff1 || 0, t, d, 'exp');
        flt.Q.setValueAtTime(flt.type === 'bandpass' ? clamp(fin(L.q, 0.9), 0.3, 1.5) : 0, t);
        src.connect(flt); head = flt;
      }
    }
    src._sqTag = 'sfxSrc';
    var g = ctx.createGain(); g._sqTag = 'env';
    envelope(g.gain, t, fin(L.a, 0.004), L.h, d, Math.max(0, L.p) * norm);
    head.connect(g); g.connect(out);
    vo.nodes.push(src, g); if (flt) vo.nodes.push(flt);
    if (L.lfo) {
      var lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.type = 'sine'; lfo.frequency.setValueAtTime(clamp(fin(L.lfo[0], 6), 0.1, 80), t);
      lg.gain.value = fin(L.lfo[1], 10); lg._sqTag = 'lfo'; lfo._sqTag = 'lfoSrc';
      lfo.connect(lg); lg.connect(flt && L.w === 'noise' ? flt.frequency : src.frequency);
      lfo.start(t); lfo.stop(endT + 0.02);
      track(vo, lfo); vo.nodes.push(lfo, lg);
    }
    if (L.w === 'noise') src.start(t, rnd() * 1.2); else src.start(t);
    src.stop(endT + 0.02);
    track(vo, src);
  }
  function track(vo, src) {
    vo.srcs.push(src); vo.live++;
    src.onended = function () { if (--vo.live <= 0) cleanVoice(vo); };
  }
  // names the UI lane asks for: clicks on buttons already sound through the document listener, so uiTap/uiBack stay
  // silent (no double click); the others borrow a matching recipe
  var UI_ALIAS = { uiJoin: 'yay', uiStar: 'star', uiUnlock: 'secret' };
  A.sfx = function (name, opts) { return play(UI_ALIAS[name] || name, opts); };

  // ------------------------------------------------------------------ events
  var EVENT_SFX = A.EVENT_SFX = {
    enemySucked: 'suck', enemyGone: 'gone', enemyEscape: 'escape', enemyLost: 'huh', enemyFound: 'found', enemyGiveUp: 'giveUp',
    pounce: 'pounce', shockwave: 'shockwave', heroRoll: 'whoosh', heroHide: 'rustleIn', heroReveal: 'rustleOut', heroHeal: 'heal',
    heroRevive: 'hug', shieldBlock: 'shieldBlock', levelDown: 'levelDown', powerEnd: 'powerEnd', weaponGet: 'weaponGet', weaponEnd: 'weaponEnd',
    snackStolen: 'steal', snackDropped: 'drop', snackSaved: 'snackSave', snackLost: 'snackLost', crateBreak: 'crack', portalClosed: 'portalClose',
    towerBuilt: 'boing', towerUpgraded: 'boingUp', padNeedOranges: 'nope', denBare: 'leavesFall', denRegrow: 'leavesGrow', treeShake: 'rustle',
    cageOpen: 'cageOpen', friendFreed: 'yay', friendHop: 'hop', secretFound: 'secret', banner: 'banner', waveClear: 'waveClear',
    objectiveDone: 'objective', raidArrive: 'raidGo', projBounce: 'boingSmall', shieldDown: 'portalHit'
  };
  // events that make no sound on purpose (another event or frame() already covers them)
  A.SILENT = ['structureAdd', 'projEnd', 'pickupExpire', 'shake', 'checkpoint', 'trigger', 'missionStart', 'denShelter', 'treeGrow', 'friendJoin', 'telegraphEnd'];
  var GLOBAL_EVENTS = { banner: 1, waveClear: 1, objectiveDone: 1, secretFound: 1, friendFreed: 1, padNeedOranges: 1, snackStolen: 1, snackLost: 1 };
  var WEAPON_SFX = A.WEAPON_SFX = { orange: 'pop', triple: 'triple', rapid: 'rapid', lobber: 'lob', bouncer: 'bouncer' };
  var TOWER_SFX = { snacker: 'towerPop', mortar: 'mortar', chill: 'towerPop' };
  var TYPE_PITCH = A.TYPE_PITCH = { cub: 1, sprinter: 1.18, bruiser: 0.62, slinger: 1.06, king: 0.45 };
  var HERO_PITCH = { capy: 0.86, sparkle: 1.22 };
  function typePitch(e) { return (e && TYPE_PITCH[e.type]) || 1; }
  function heroPitch(h) { return (h && HERO_PITCH[h.type]) || 1; }
  function at(ev, st, extra) { var o = { x: ev.x, y: ev.y, state: st }; if (extra) for (var k in extra) o[k] = extra[k]; return o; }
  function ent(e) { return e && typeof e.x === 'number' ? e : null; }
  function posOf(ev) { var e = ev.enemy || ev.hero || ev.s || ev.tower || ev.den || ev.friend || ev.pad || ev.tree; e = ent(e); return e ? { x: e.x, y: e.y } : { x: ev.x, y: ev.y }; }
  function findOwner(st, id) {
    if (!st || !id) return null;
    var i, L = st.enemies || [];
    for (i = 0; i < L.length; i++) if (L[i].id === id) return L[i];
    L = st.structures || [];
    for (i = 0; i < L.length; i++) if (L[i].id === id) return L[i];
    return null;
  }
  function sting(name, opts) {
    var v = play(name, opts || { global: true });
    if (v && ctx) { music.stingUntil = Math.max(music.stingUntil, v.end); updateDuck(); }
    return v;
  }
  function recent(name, secs) { return ctx && lastPlay[name] != null && ctx.currentTime - lastPlay[name] < secs; }

  var H = A.HANDLERS = {
    shoot: function (ev, st) {
      var s = ev.shooter || {}, lv = clamp(fin(ev.level, 1), 1, 3);
      if (s.kind === 'hero') { var n = WEAPON_SFX[ev.weapon] || 'pop'; return play(n, at(ev, st, { pitch: vary(n) * (1 - 0.06 * (lv - 1)), vol: 1 + 0.12 * (lv - 1), level: lv })); }
      if (s.kind === 'structure') { var tn = TOWER_SFX[s.tower] || 'towerPop'; return play(tn, at(ev, st, { pitch: vary(tn) })); }
      if (s.kind === 'friend') return play('friendPop', at(ev, st, { pitch: vary('friendPop') * 1.1 }));
      return play('twang', at(ev, st));
    },
    special: function (ev, st) { var w = SQ.weapons && SQ.weapons.get && SQ.weapons.get(ev.weapon) || {}; return play('bombThrow', at(ev, st, { flight: w.flight || 0.75 })); },
    projHit: function (ev, st) {
      if (ev.team === 'enemy') return null; // the hero's own hurt sound covers it
      if (ev.on === 'enemy') return play('splat', at(ev, st, { pitch: vary('splat') }));
      if (ev.on === 'structure') return play('knock', at(ev, st, { pitch: vary('knock') }));
      if (ev.on === 'wall') return play('thud', at(ev, st, { pitch: vary('thud') }));
      return null;
    },
    projLand: function (ev, st) {
      if (ev.team === 'enemy') return play('acornThud', at(ev, st, { pitch: vary('acornThud') }));
      return play('plop', at(ev, st, { pitch: vary('plop') }));
    },
    splash: function (ev, st) {
      if (ev.big || ev.weapon === 'melonbomb') return play('bigSquelch', at(ev, st, { pitch: 0.95 + rnd() * 0.1 }));
      return play('squelch', at(ev, st, { pitch: vary('squelch') }));
    },
    enemySpawn: function (ev, st) {
      var e = ev.enemy || {}, p = posOf(ev);
      if (e.boss) return play('roar', { x: p.x, y: p.y, state: st, pitch: 0.9, vol: 1.1 });
      var from = String(ev.from || e.from || '');
      if (/^(portal|guard)/.test(from)) return play('portalPuff', { x: p.x, y: p.y, state: st, pitch: vary('portalPuff') });
      return null;
    },
    enemyHit: function (ev, st) { var e = ev.enemy || {}, p = posOf(ev); return play('yelp', { x: p.x, y: p.y, state: st, pitch: typePitch(e) * vary('yelp') }); },
    enemySplat: function (ev, st) {
      var e = ev.enemy || {}, p = { x: fin(ev.x, e.x), y: fin(ev.y, e.y) };
      var v = play('bigSplat', { x: p.x, y: p.y, state: st, pitch: vary('bigSplat') });
      play('dizzy', { x: p.x, y: p.y, state: st, pitch: typePitch(e), when: 0.08 });
      return v;
    },
    pounceWarn: function (ev, st) { var e = ev.enemy || {}, p = posOf(ev); return play('growl', { x: p.x, y: p.y, state: st, pitch: typePitch(e) * 1.4 }); },
    telegraph: function (ev, st) {
      var tg = ev.tg || {}; if (tg.shape === 'ring') return null;
      var o = findOwner(st, tg.owner), type = o ? o.type : '', tag = String(tg.tag || '');
      if (type === 'bruiser' || /charge/i.test(tag)) return play('rumble', { x: tg.x, y: tg.y, state: st, dur: tg.t, pitch: type === 'king' ? 0.8 : 1 });
      if (type === 'cannon' || /cannon/i.test(tag)) return play('cannonAim', { x: tg.x, y: tg.y, state: st });
      if (type === 'king' || (o && o.boss)) return play('growl', { x: tg.x, y: tg.y, state: st, pitch: 0.7, vol: 1.3 });
      return null;
    },
    telegraphEnd: function (ev, st) {
      var tg = ev.tg || {}, o = findOwner(st, tg.owner);
      if (tg.shape === 'line' && o && o.type === 'bruiser') return play('charge', { x: o.x, y: o.y, state: st });
      return null;
    },
    say: function (ev, st) { if (/roar|grr/i.test(String(ev.text || ''))) return play('roar', at(ev, st)); return null; },
    bossDefeated: function (ev, st) { var p = posOf(ev); play('bossDown', { x: p.x, y: p.y, state: st }); return play('crownFall', { x: p.x, y: p.y, state: st, when: 0.25 }); },
    heroHurt: function (ev, st) { var h = ev.hero || {}; return play('oof', { x: h.x, y: h.y, state: st, pitch: heroPitch(h) * (0.97 + rnd() * 0.06) }); },
    heroDizzy: function (ev, st) { var h = ev.hero || {}; return play('heroDizzy', { x: h.x, y: h.y, state: st, pitch: heroPitch(h) }); },
    levelUp: function (ev, st) { var h = ev.hero || {}; return play('levelUp', { x: h.x, y: h.y, state: st, level: ev.level }); },
    powerUp: function (ev, st) {
      var h = ev.hero || {}, n = { power: 'powerStar', shield: 'bubble', zoom: 'zoomUp', magnet: 'magnet' }[ev.power] || 'powerStar';
      return play(n, { x: h.x, y: h.y, state: st });
    },
    pickup: function (ev, st) {
      var it = ev.item, o = at(ev, st);
      if (it === 'orange') {
        var now = ctx ? ctx.currentTime : 0;
        coin.n = now - coin.t < 0.7 ? Math.min(coin.n + 1, 9) : 0; coin.t = now;
        o.pitch = Math.pow(2, [0, 2, 4, 5, 7, 9, 11, 12, 14, 16][coin.n] / 12);
        return play('coin', o);
      }
      if (it === 'heart') return play('heart', o);
      if (it === 'bomb') return play('bombPick', o);
      if (it === 'snack' || it === 'weaponCrate' || it === 'power' || it === 'shield' || it === 'zoom' || it === 'magnet') return null; // snackSaved / weaponGet / powerUp / levelUp sound instead
      return play('pickup', o);
    },
    structureHit: function (ev, st) { var s = ev.s || {}; if (s.type === 'portal') return play('portalHit', { x: s.x, y: s.y, state: st, pitch: vary('portalHit') }); return play('knock', { x: s.x, y: s.y, state: st, pitch: vary('knock') * 0.9 }); },
    structureDestroyed: function (ev, st) { var s = ev.s || {}; if (s.type === 'portal') return null; if (s.type === 'tent') return play('tentDown', { x: s.x, y: s.y, state: st }); return play('crack', { x: s.x, y: s.y, state: st }); },
    raidWarning: function (ev, st) {
      var a = fin(ev.angle, NaN), pan = isFinite(a) ? clamp(Math.cos(a) * 0.8, -0.8, 0.8) : spatial(st, ev.x, ev.y).pan;
      return play('raidWarn', { global: true, pan: pan, vol: 0.9 });
    },
    waveStart: function (ev, st) { return play('waveHorn', { global: true, when: 0.12 }); },
    retry: function () { return sting('retry'); },
    win: function () { return sting('win'); },
    fail: function () { return sting('fail'); }
  };
  A.onEvent = function (ev, state) {
    if (!ctx || !ev || A.muted) return null;
    if (state) evState = state; // (never scan.state: frame() must still see a new mission as new)
    var h = H[ev.type];
    if (h) return h(ev, state);
    var n = EVENT_SFX[ev.type];
    if (!n) return null;
    if (GLOBAL_EVENTS[ev.type]) return play(n, { global: true });
    var p = posOf(ev);
    return play(n, { x: p.x, y: p.y, state: state });
  };

  // ------------------------------------------------------------------ cues found by watching the state each frame
  function resetScan(st) {
    scan.state = st; scan.anim = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
    var mx = 0, P = st && st.projectiles || [];
    for (var i = 0; i < P.length; i++) if (P[i].id > mx) mx = P[i].id;
    scan.projId = mx;
    if (scan.anim && st) (st.enemies || []).forEach(function (e) { scan.anim.set(e, e.anim); });
  }
  function scanProjectiles(st) {
    var P = st.projectiles || [], hi = scan.projId, mx = hi;
    for (var i = 0; i < P.length; i++) {
      var p = P[i];
      if (!(p.id > hi)) continue;
      if (p.id > mx) mx = p.id;
      if (p.behave === 'crown') { play('crownThrow', { x: p.x, y: p.y, state: st }); continue; }
      if (p.team !== 'enemy') continue;
      var o = findOwner(st, p.owner), type = o ? o.type : '';
      if (type === 'cannon') { play('cannon', { x: p.x, y: p.y, state: st, pitch: 0.95 + rnd() * 0.1 }); continue; }
      play('twang', { x: p.x, y: p.y, state: st, pitch: type === 'king' ? 0.7 : vary('twang') });
      if (p.mode === 'lob') play('acornWhistle', { x: p.tx != null ? p.tx : p.x, y: p.ty != null ? p.ty : p.y, state: st, flight: p.flight, when: 0.05 });
    }
    scan.projId = mx;
  }
  function scanEnemies(st) {
    if (!scan.anim) return;
    var E = st.enemies || [];
    for (var i = 0; i < E.length; i++) {
      var e = E[i], last = scan.anim.get(e);
      if (last === e.anim) continue;
      scan.anim.set(e, e.anim);
      if (last === undefined) continue;
      if (e.anim === 'roar') play('roar', { x: e.x, y: e.y, state: st, pitch: e.boss ? 1 : 1.5 });
      else if (e.anim === 'charge' && e.type !== 'bruiser') play('charge', { x: e.x, y: e.y, state: st, pitch: e.boss ? 0.7 : 1 });
      else if (e.anim === 'charge') play('charge', { x: e.x, y: e.y, state: st });
    }
  }

  // ------------------------------------------------------------------ portal hum (one persistent voice, spatialised)
  function makeHum() {
    var o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), g1 = ctx.createGain(), g2 = ctx.createGain(), mixg = ctx.createGain();
    var lfo = ctx.createOscillator(), lg = ctx.createGain(), out = ctx.createGain(), t = ctx.currentTime;
    o1.type = 'sine'; o1.frequency.setValueAtTime(62, t); o2.type = 'triangle'; o2.frequency.setValueAtTime(124.6, t);
    g1.gain.value = 0.5; g2.gain.value = 0.4; mixg.gain.value = 0.5; // tremolo 0.5 +- 0.2 -> peak (0.5+0.4) * 0.7 = 0.63 < 1
    lfo.type = 'sine'; lfo.frequency.setValueAtTime(0.8, t); lg.gain.value = 0.2;
    out.gain.value = 0.0001; out._sqTag = 'hum'; out._sqStart = t; out._sqEnd = Infinity;
    o1._sqTag = o2._sqTag = 'humSrc'; lfo._sqTag = 'lfoSrc';
    o1.connect(g1); o2.connect(g2); g1.connect(mixg); g2.connect(mixg); lfo.connect(lg); lg.connect(mixg.gain); mixg.connect(out);
    var tail = out, pn = null;
    if (ctx.createStereoPanner) { pn = ctx.createStereoPanner(); pn.pan.value = 0; out.connect(pn); tail = pn; }
    tail.connect(bus.sfx);
    o1.start(t); o2.start(t); lfo.start(t);
    hum = { nodes: [o1, o2, g1, g2, mixg, lfo, lg, out].concat(pn ? [pn] : []), srcs: [o1, o2, lfo], out: out, pan: pn, level: 0 };
  }
  function killHum() {
    if (!hum) return;
    var t = ctx ? ctx.currentTime : 0;
    hum.srcs.forEach(function (s) { try { s.stop(t); } catch (e) { /* ok */ } });
    hum.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* ok */ } });
    hum = null; humLevel = 0;
  }
  function updateHum(st, game, now) {
    if (humT >= 0 && now - humT < 0.1 && now >= humT) return;
    humT = now;
    var target = 0, pan = 0, wsum = 0;
    var live = st && !A.muted && (!game || ((game.screen === 'play' || game.screen === 'briefing') && !game.paused));
    if (live) {
      var S0 = st.structures || [];
      for (var i = 0; i < S0.length; i++) {
        var s = S0[i];
        if (s.type !== 'portal' || s.dead || s.open === false) continue;
        var sp = spatial(st, s.x, s.y), g = sp.g * sp.g;
        target += g; pan += sp.pan * g; wsum += g;
      }
    }
    target = Math.min(1, target * 0.8) * CFG.humMax;
    pan = wsum > 0 ? clamp(pan / wsum, -0.8, 0.8) : 0;
    if (target > 0.002 && !hum) makeHum();
    if (!hum) return;
    if (Math.abs(target - hum.level) > 0.002 || target === 0) {
      hum.out.gain.setTargetAtTime(target < 0.002 ? 0 : target, now, 0.25);
      hum.level = target;
    }
    if (hum.pan) hum.pan.pan.setTargetAtTime(pan, now, 0.2);
    humLevel = target;
    if (target < 0.002) { if (!humOffT) humOffT = now; else if (now - humOffT > 3) killHum(); }
    else humOffT = 0;
  }

  // ------------------------------------------------------------------ MUSIC: original tunes on a tiny step sequencer
  // Melody tokens are scale degrees on eighth notes (0 = the key note, 7 = an octave up, -1 = the note below),
  // '-' holds, '.' rests; 8 tokens per bar, 16 bars. Bass tokens: R root, 3 third, 5 fifth, O octave of the bar's chord.
  // Drums are 16 sixteenths per bar. Arp tokens pick chord tones (0 root, 1 third, 2 fifth, 3 octave).
  var SCALES = A.SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    mixolydian: [0, 2, 4, 5, 7, 9, 10], harmonicMinor: [0, 2, 3, 5, 7, 8, 11] };
  var TRACKS = A.TRACKS = {
    menu: { name: 'Squad Up (F major)', root: 65, scale: 'major', bpm: 112, swing: 0.1, lead: 'square', leadCut: 2600, bassWave: 'triangle',
      chords: [0, 5, 3, 4, 0, 5, 3, 4, 3, 4, 2, 5, 1, 4, 0, 0],
      melody: ['4 - 2 0 2 4 7 -', '5 - 4 2 5 - . .', '3 - 5 3 1 - 3 5', '4 - - - . 4 6 -', '7 - 4 2 0 2 4 -', '5 - 7 5 4 - . .', '3 5 7 5 3 - 1 -', '4 - - - - . . .',
        '5 - 5 6 7 - 5 -', '6 - 4 - 1 - 4 -', '2 4 6 4 2 - . 4', '5 - - 4 5 7 9 -', '8 - 7 5 3 - 1 3', '4 - 6 - 8 - 6 -', '7 - 4 - 2 4 7 9', '7 - - - . . . .'],
      bass: 'R - 5 - O - 5 -', bassFill: 'R . 5 . 3 . 5 .',
      kick: 'x.......x.......', snare: '....x.......x...', hat: '..x...x...x...x.', shaker: '..x...x...x...x.', arp: '0.1.2.1.0.1.2.3.' },
    meadow: { name: 'Picnic Parade (G major)', root: 67, scale: 'major', bpm: 120, swing: 0.14, lead: 'square', leadCut: 2400, bassWave: 'triangle',
      chords: [0, 3, 0, 4, 0, 3, 4, 0, 5, 3, 0, 4, 5, 3, 4, 0],
      melody: ['0 2 4 - 4 2 4 7', '5 - 3 - 5 - . .', '4 2 4 - 2 0 2 4', '1 - - - . . -1 -', '0 2 4 - 4 2 4 7', '8 - 7 - 5 - 3 -', '4 - 6 - 8 - 6 4', '7 - - - . . . .',
        '5 - 5 4 5 - 7 -', '3 - 3 2 3 - 5 -', '4 - 4 2 4 - 7 -', '6 - - 4 1 - . .', '5 - 5 4 5 7 9 -', '10 - 9 - 7 - 5 -', '4 - 6 - 8 - 11 -', '7 - - - . . . .'],
      bass: 'R . 5 . R . 5 3', bassFill: 'R . 3 . 5 . O .',
      kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', shaker: '..x...x...x...x.', arp: '0.2.1.2.0.2.1.3.' },
    grove: { name: 'Orange Grove Jig (D mixolydian)', root: 62, scale: 'mixolydian', bpm: 126, swing: 0.2, lead: 'square', leadCut: 1800, bassWave: 'triangle',
      chords: [0, 6, 3, 0, 0, 6, 4, 0, 3, 0, 3, 6, 3, 6, 4, 0],
      melody: ['0 - 4 - 6 - 4 2', '6 - 5 4 2 - 1 -', '3 - 5 - 7 - 5 3', '4 - - - 2 - 0 -', '0 - 4 - 6 - 4 2', '6 - 8 - 10 - 8 6', '4 - 5 6 7 - 6 4', '7 - - - . . . .',
        '3 3 5 3 7 - 5 -', '4 4 2 0 4 - 2 -', '3 3 5 3 7 - 8 -', '10 - 8 - 6 - 5 -', '7 - 7 5 3 - 5 7', '8 - 6 - 4 - 6 8', '7 - 6 - 4 - 1 -', '0 - - - . . . .'],
      bass: 'R - O - 5 - O -', bassFill: 'R 3 5 O 5 3 R .',
      kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.xx.xx.x.xx.xx.', shaker: 'x..x..x.x..x..x.', arp: '0..1..2.3..2..1.' },
    river: { name: 'Two Bridges Waltz-Trot (E-flat major)', root: 63, scale: 'major', bpm: 132, swing: 0.18, lead: 'triangle', leadCut: 3200, bassWave: 'triangle',
      chords: [0, 2, 3, 4, 0, 2, 3, 4, 5, 3, 0, 4, 5, 3, 4, 0],
      melody: ['4 - 4 5 4 2 0 2', '4 - - - 2 - 4 -', '5 - 5 7 5 3 1 3', '4 - - - . . . .', '4 - 4 5 4 2 0 2', '4 - 6 - 8 - 6 -', '7 - 5 - 3 5 7 9', '8 - - - . . . .',
        '7 - 5 - 7 - 9 -', '8 - 7 - 5 - 3 -', '4 - 2 - 4 - 7 -', '6 - - 5 4 - . .', '9 - 7 - 5 7 9 -', '10 - 9 - 7 - 5 -', '6 - 8 - 11 - 8 6', '7 - - - . . . .'],
      bass: 'R - - 5 O - 5 -', bassFill: 'R - 3 - 5 - O -',
      kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.xx', shaker: '..x...x...x...x.', arp: '0123210.0123210.' },
    canyon: { name: 'Canyon Trot (E dorian)', root: 64, scale: 'dorian', bpm: 104, swing: 0.22, lead: 'square', leadCut: 2000, bassWave: 'square',
      chords: [0, 3, 0, 3, 0, 3, 6, 0, 2, 6, 3, 0, 2, 6, 3, 3],
      melody: ['0 - . 0 2 - 4 -', '5 - 4 - 3 - . .', '0 - . 0 2 - 4 -', '5 - 7 - 5 - . .', '7 - 6 - 4 - 2 -', '3 - 4 - 5 - 7 -', '6 - 5 - 4 - 1 -', '0 - - - . . . .',
        '2 - 4 - 6 - 4 2', '1 - 3 - 4 - 3 1', '5 - 7 - 8 - 7 5', '4 - - - 0 - . .', '9 - 8 - 6 - 4 -', '8 - 6 - 4 - 6 8', '7 - 5 - 3 - 5 -', '4 - - - . . . .'],
      bass: 'R . R 5 . R 5 .', bassFill: 'R . 3 . 5 . O 5',
      kick: 'x..x..x.x..x..x.', snare: '....x.......x...', hat: '..x...x...x...x.', shaker: 'x..x..x.x..x..x.', arp: '0.0.2.0.1.0.2.0.' },
    night: { name: 'Lantern Lullaby (A minor)', root: 69, scale: 'minor', bpm: 96, swing: 0.12, lead: 'triangle', leadCut: 2800, bassWave: 'triangle',
      chords: [0, 5, 2, 6, 0, 5, 3, 4, 5, 6, 2, 0, 5, 6, 4, 0],
      melody: ['4 - - 2 0 - - -', '2 - 3 2 0 - . .', '4 - - 6 7 - 6 4', '6 - - - . . . .', '4 - - 2 0 - - -', '2 - 3 2 0 - -1 -', '3 - 5 - 7 - 5 3', '4 - - - . . . .',
        '5 - 7 - 9 - 7 5', '6 - 8 - 6 - 4 -', '7 - 6 - 4 - 2 -', '4 - - - . . . .', '9 - 8 - 7 - 5 -', '8 - 6 - 4 - 6 -', '7 - 6 - 4 - 1 -', '0 - - - . . . .'],
      bass: 'R - - - 5 - - -', bassFill: 'R - - - 3 - 5 -',
      kick: 'x.........x.....', snare: '........x.......', hat: 'x...x...x...x...', shaker: '....x.......x...', arp: '0...1...2...3...' },
    boss: { name: 'Crown of Spots (E harmonic minor)', root: 64, scale: 'harmonicMinor', bpm: 150, swing: 0, lead: 'sawtooth', leadCut: 2200, bassWave: 'square', alwaysDrive: true,
      chords: [0, 0, 5, 4, 0, 0, 3, 4, 5, 5, 3, 4, 0, 3, 4, 4],
      melody: ['0 0 2 0 4 - 2 0', '-1 - 0 - 1 - 2 -', '5 - 4 - 2 - 0 -', '-1 - 1 - 4 - 6 -', '0 0 2 0 4 - 2 0', '7 - 6 - 4 - 2 -', '3 - 5 - 7 - 5 3', '4 - - - 6 - - -',
        '7 7 5 4 7 - 5 -', '9 - 7 - 5 - 4 -', '3 3 5 3 7 - 5 -', '6 - 4 - 1 - -1 -', '7 - 4 - 2 - 0 -', '3 - 5 - 7 - 5 -', '6 - 4 - 6 - 8 -', '11 - - - 10 - 8 -'],
      bass: 'R R O R R O R 5', bassFill: 'R R O R 5 5 3 3',
      kick: 'x...x...x...x.x.', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx', shaker: 'x.x.x.x.x.x.x.x.', arp: '0123012301230123' }
  };
  var MISSION_TRACK = A.MISSION_TRACK = { picnic: 'meadow', grove: 'grove', bridges: 'river', canyon: 'canyon', moonlight: 'night', king: 'canyon', endless: 'river' };
  var THEME_TRACK = { meadow: 'meadow', grove: 'grove', canyon: 'canyon', night: 'night', river: 'river' };
  A.trackFor = function (st) {
    if (!st || !st.mission) return 'menu';
    var mid = st.mission.id, def = SQ.missions && SQ.missions.get && SQ.missions.get(mid) || {};
    if (def.music && TRACKS[def.music]) return def.music;
    if (st.map && st.map.night) return 'night';
    if (MISSION_TRACK[mid]) return MISSION_TRACK[mid];
    return THEME_TRACK[st.map && st.map.theme] || 'meadow';
  };
  function resolveTrack(id) {
    if (!id) return null;
    if (TRACKS[id]) return id;
    if (id === 'results') return 'menu';
    if (MISSION_TRACK[id]) return MISSION_TRACK[id];
    return null;
  }

  function degMidi(tr, d) { var o = Math.floor(d / 7), i = d - o * 7; return tr.root + 12 * o + SCALES[tr.scale][i]; }
  A.degMidi = degMidi;
  function compile(tr) {
    if (tr._c) return tr._c;
    var N = 256, lead = new Array(N), bass = new Array(N), i, b;
    for (b = 0; b < 16; b++) {
      var toks = tr.melody[b].trim().split(/\s+/);
      for (i = 0; i < 8; i++) {
        var tk = toks[i]; if (tk === '-' || tk === '.' || tk == null) continue;
        var len = 1; while (i + len < 8 && toks[i + len] === '-') len++;
        lead[b * 16 + i * 2] = { d: parseInt(tk, 10), len: len * 2 };
      }
      var bt = ((b & 3) === 3 ? tr.bassFill : tr.bass).trim().split(/\s+/);
      for (i = 0; i < 8; i++) {
        var bk = bt[i]; if (bk === '-' || bk === '.' || bk == null) continue;
        var bl = 1; while (i + bl < 8 && bt[i + bl] === '-') bl++;
        bass[b * 16 + i * 2] = { tok: bk, len: bl * 2 };
      }
    }
    tr._c = { lead: lead, bass: bass, steps: N };
    return tr._c;
  }
  A.compileTrack = compile;

  function newInst(id) {
    var tr = TRACKS[id], c = compile(tr), t = ctx.currentTime;
    var g = function (v, tag) { var n = ctx.createGain(); n.gain.value = v; n._sqTag = tag; return n; };
    var f = function (type, fr) { var n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = fr; n.Q.value = type === 'bandpass' ? 0.8 : 0; return n; };
    var I = { id: id, tr: tr, c: c, step: 0, nextT: t + 0.08, stopping: false, killAt: 0, stepDur: 60 / tr.bpm / 4,
      out: g(0.0001, 'trackOut'), base: g(1, 'layer'), calm: g(1, 'layer'), drive: g(0, 'layer'),
      leadF: f('lowpass', tr.leadCut || 2600), bassF: f('lowpass', 900), padF: f('lowpass', 1400),
      snareF: f('bandpass', 1800), hatF: f('highpass', 7000), shakerF: f('bandpass', 6000), driveLevel: 0, driveOffT: 0 };
    I.leadF.connect(I.base); I.bassF.connect(I.base); I.padF.connect(I.calm); I.shakerF.connect(I.calm);
    I.snareF.connect(I.drive); I.hatF.connect(I.drive);
    I.base.connect(I.out); I.calm.connect(I.out); I.drive.connect(I.out); I.out.connect(bus.music);
    I.out.gain.setValueAtTime(0.0001, t); I.out.gain.linearRampToValueAtTime(1, t + 0.7);
    I.nodes = [I.out, I.base, I.calm, I.drive, I.leadF, I.bassF, I.padF, I.snareF, I.hatF, I.shakerF];
    insts.push(I);
    return I;
  }
  function fadeInst(I) {
    if (I.stopping) return;
    var t = ctx.currentTime;
    I.stopping = true; I.killAt = t + 1.4 + CFG.lookahead + 0.5;
    I.out.gain.cancelScheduledValues(t); I.out.gain.setValueAtTime(Math.min(1, Math.max(0.0001, I.out.gain.value)), t); I.out.gain.linearRampToValueAtTime(0, t + 1.2);
  }
  function killInst(I) { I.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* ok */ } }); I.dead = true; }
  function startTrack(id) {
    if (cur && !cur.stopping && cur.id === id) return;
    if (cur) fadeInst(cur);
    cur = id && TRACKS[id] && ctx ? newInst(id) : null;
  }
  A.music = function (track) {
    A.track = track || null;
    music.pendingMenuAt = 0;
    if (ctx) applyMusic(currentState(), SQ.game);
  };

  function noteLoad(t0, end) { return peakLoad(notes, t0, end).s; }
  function cleanNote(n) { if (n.done) return; n.done = true; for (var i = 0; i < n.nodes.length; i++) { try { n.nodes[i].disconnect(); } catch (e) { /* ok */ } } n.nodes.length = 0; }
  // one music note: osc (or noise) -> env -> layer node. kind: 'lead','bass','pad','arp','kick','snare','hat','shaker'
  function mnote(I, dest, wave, freq, t, dur, peak, tag, atk) {
    var end = t + dur; // the envelope reaches 0.0001 here; the source stops a little later

    var room = CFG.musicBudget - noteLoad(t, end);
    if (room < peak) { stats.notesTrimmed++; peak = room; if (peak < 0.01) return null; }
    var src;
    if (wave === 'noise') { src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true; }
    else {
      src = ctx.createOscillator(); src.type = wave;
      if (tag === 'kick') { src.frequency.setValueAtTime(150, t); src.frequency.exponentialRampToValueAtTime(46, t + 0.11); }
      else if (tag === 'snareTone') { src.frequency.setValueAtTime(190, t); src.frequency.exponentialRampToValueAtTime(140, t + 0.07); }
      else src.frequency.setValueAtTime(clamp(freq, 20, 20000), t);
    }
    src._sqTag = tag; src._sqTrack = I.id;
    var g = ctx.createGain(); g._sqTag = 'note'; g._sqStart = t; g._sqEnd = end;
    envelope(g.gain, t, atk || 0.008, tag === 'pad' ? dur * 0.4 : (tag === 'lead' || tag === 'bass') ? dur * 0.35 : 0, dur, peak);
    src.connect(g); g.connect(dest);
    if (wave === 'noise') src.start(t, rnd() * 1.2); else src.start(t);
    src.stop(end + 0.04);
    var n = { start: t, end: end, peak: peak, nodes: [src, g], done: false };
    src.onended = function () { cleanNote(n); };
    notes.push(n);
    stats.notesMade++;
    return n;
  }
  function bassMidi(tr, chord, tok) {
    var base = chord >= 4 ? chord - 7 : chord, off = { R: 0, '3': 2, '5': 4, O: 7 }[tok] || 0;
    return degMidi(tr, base + off) - 24;
  }
  function scheduleStep(I, s, t) {
    var tr = I.tr, bar = s >> 4, pos = s & 15, chord = tr.chords[bar], sd = I.stepDur;
    if (A.muted) return;
    var ln = I.c.lead[s];
    if (ln) mnote(I, I.leadF, tr.lead, mf(degMidi(tr, ln.d)), t, ln.len * sd * 0.92, tr.lead === 'triangle' ? 0.32 : 0.24, 'lead', 0.01);
    var bn = I.c.bass[s];
    if (bn) mnote(I, I.bassF, tr.bassWave, mf(bassMidi(tr, chord, bn.tok)), t, bn.len * sd * 0.85, tr.bassWave === 'square' ? 0.08 : 0.13, 'bass', 0.006);
    if (pos === 0) {
      var pc = chord >= 5 ? chord - 7 : chord;
      for (var k = 0; k < 3; k++) mnote(I, I.padF, 'sawtooth', mf(degMidi(tr, pc + k * 2) - 12), t, 16 * sd * 0.98, 0.04, 'pad', 0.3);
    }
    if (tr.shaker.charAt(pos) === 'x') mnote(I, I.shakerF, 'noise', 0, t, 0.05, 0.025, 'shaker', 0.004);
    if (I.driveLevel > 0.01 || I.driveTarget > 0) {
      if (tr.kick.charAt(pos) === 'x') mnote(I, I.drive, 'sine', 0, t, 0.2, 0.22, 'kick', 0.003);
      if (tr.snare.charAt(pos) === 'x') { mnote(I, I.snareF, 'noise', 0, t, 0.14, 0.12, 'snare', 0.002); mnote(I, I.drive, 'triangle', 0, t, 0.08, 0.05, 'snareTone', 0.002); }
      if (tr.hat.charAt(pos) === 'x') mnote(I, I.hatF, 'noise', 0, t, 0.04, (pos & 3) === 0 ? 0.035 : 0.025, 'hat', 0.002);
      var ac = tr.arp.charAt(pos);
      if (ac >= '0' && ac <= '3') {
        var deg = chord + [0, 2, 4, 7][ac.charCodeAt(0) - 48];
        mnote(I, I.drive, 'triangle', mf(degMidi(tr, deg) + (tr.root < 64 ? 12 : 0)), t, sd * 0.9, 0.06, 'arp', 0.004);
      }
    }
  }
  function stepLen(I, s) { var sw = I.tr.swing || 0; return I.stepDur * ((s & 2) ? (1 - sw) : (1 + sw)); }
  function tickMusic(now) {
    for (var i = 0; i < insts.length; i++) {
      var I = insts[i];
      if (I.dead) continue;
      if (I.stopping) { if (now > I.killAt) killInst(I); continue; }
      if (I.nextT < now + 0.02) I.nextT = now + 0.03; // came back from a gap (hidden tab, slow frame): never schedule in the past
      var guard = 0;
      while (I.nextT < now + CFG.lookahead && guard++ < 64) {
        scheduleStep(I, I.step, I.nextT);
        I.nextT += stepLen(I, I.step);
        I.step = (I.step + 1) % I.c.steps;
      }
    }
    insts = insts.filter(function (x) { return !x.dead; });
  }
  function setDrive(I, target, now) {
    if (I.driveTarget === target) return;
    I.driveTarget = target;
    I.drive.gain.setTargetAtTime(target, now, target > I.driveLevel ? 0.35 : 0.9);
    I.calm.gain.setTargetAtTime(target > 0.5 ? 0.65 : 1, now, 0.6);
  }
  function updateDuck() {
    if (!ctx || !bus) return;
    var now = ctx.currentTime, f = music.pauseDuck * (now < music.stingUntil ? CFG.duckSting : 1);
    if (music.duckF === f) return;
    music.duckF = f;
    bus.music.gain.setTargetAtTime(CFG.musicBus * f, now, 0.08);
  }
  function bossAlive(st) {
    var E = st && st.enemies || [];
    for (var i = 0; i < E.length; i++) { var e = E[i]; if (e.boss && !e.dead && !e.dizzy && !e.sucked) return true; }
    return false;
  }
  function hot(st) {
    if (!st) return false;
    if (st.raids && st.raids.length) return true;
    var E = st.enemies || [];
    for (var i = 0; i < E.length; i++) { var e = E[i]; if (!e.dead && !e.dizzy && !e.sucked) return true; }
    return !!(st.mission && st.mission.waveState === 'active' && st.mission.phase === 'play');
  }
  function wantedTrack(st, game) {
    var scr = game && game.screen;
    if (scr === 'cleared') return null;
    if (st && (scr === 'play' || scr === 'briefing' || scr === 'retry' || (!scr && st.mission))) return bossAlive(st) ? 'boss' : A.trackFor(st);
    return resolveTrack(A.track);
  }
  function applyMusic(st, game) {
    if (!ctx) return;
    var w = wantedTrack(st, game);
    startTrack(w);
  }

  // ------------------------------------------------------------------ frame + screens
  A.frame = function (dt, state, game) {
    if (!ctx || !bus) return;
    var now = ctx.currentTime;
    if (state !== scan.state || (state && !scan.anim)) resetScan(state);
    if (state && dt > 0 && !A.muted) { scanProjectiles(state); scanEnemies(state); }
    else if (state) { var P = state.projectiles || []; for (var i = 0; i < P.length; i++) if (P[i].id > scan.projId) scan.projId = P[i].id; }
    if (music.pendingMenuAt && now >= music.pendingMenuAt) { music.pendingMenuAt = 0; A.track = 'menu'; }
    applyMusic(state, game);
    if (cur) {
      var scr = game && game.screen, tgt;
      if (cur.tr.alwaysDrive) tgt = 1;
      else if (scr === 'menu' || scr === 'boot' || (!state && !scr)) tgt = 1;
      else if (scr === 'results' || scr === 'retry' || scr === 'briefing') tgt = 0;
      else { if (hot(state)) music.lastHot = now; tgt = now - music.lastHot < 2.5 ? 1 : 0; }
      setDrive(cur, tgt, now);
      cur.driveLevel += (tgt - cur.driveLevel) * Math.min(1, (dt || 1 / 60) * 1.5);
    }
    music.drive = cur ? cur.driveTarget : 0;
    tickMusic(now);
    updateHum(state, game, now);
    updateDuck();
    prune(now);
  };
  A.onScreen = function (screen, prev) {
    var G0 = SQ.game, st = G0 && G0.state;
    if (screen === 'pause' || screen === 'resume') { music.pauseDuck = screen === 'pause' ? CFG.duckPause : 1; updateDuck(); return; }
    music.pauseDuck = 1;
    if (screen === 'menu' || screen === 'boot') A.track = 'menu';
    else if (screen === 'briefing' || screen === 'play') A.track = A.trackFor(st);
    else if (screen === 'cleared') { if (!recent('win', 4)) sting('win'); A.track = null; }
    else if (screen === 'retry') { if (!recent('fail', 4) && !recent('retry', 4)) sting('fail'); A.track = A.trackFor(st); }
    else if (screen === 'results') {
      sting('results');
      var r = st && st.result, n = r && r.win ? clamp(r.stars | 0, 0, 3) : 0;
      for (var i = 0; i < n; i++) play('star', { global: true, when: 0.75 + i * 0.35, idx: i });
      A.track = null; music.pendingMenuAt = ctx ? ctx.currentTime + 3.2 : 0;
    }
    updateDuck();
    if (ctx) applyMusic(st, { screen: screen, paused: false });
  };

  A.debug = function () {
    var now = ctx ? ctx.currentTime : 0, nv = 0, peak = 0, np = 0;
    voices.forEach(function (v) { if (!v.done && v.end > now) { nv++; if (v.start <= now) peak += v.peak; } });
    notes.forEach(function (n) { if (!n.done && n.start <= now && n.end > now) np += n.peak; });
    return { ready: A.ready, muted: A.muted, voices: nv, voiceList: voices.length, notes: notes.length, insts: insts.length,
      track: cur ? cur.id : null, drive: music.drive, hum: humLevel, humOn: !!hum, sfxPeak: peak, musicPeak: np,
      headroom: (peak + humLevel) * CFG.sfxBus + np * CFG.musicBus, stats: JSON.parse(JSON.stringify(stats)) };
  };

  // ------------------------------------------------------------------ browser glue (menu clicks, hidden tab)
  if (!A._hooked) {
    A._hooked = true;
    if (SQ.events && SQ.events.on) SQ.events.on('menuAction', function (p) { if (p && p.action !== 'mute' && p.action !== 'pause') A.sfx('click', { global: true }); });
    if (typeof document !== 'undefined' && document.addEventListener) {
      // iOS Safari only lets audio start on touchend/click, so unlock there too (game.js unlocks on pointerdown/keydown)
      document.addEventListener('touchend', function () { A.unlock(); }, { passive: true });
      document.addEventListener('click', function (e) {
        A.unlock();
        var t = e.target;
        if (t && t.closest && t.closest('button, .sq-btn, [data-sfx], [role="button"]')) A.sfx('click', { global: true, pitch: t.closest('[data-sfx="back"]') ? 0.8 : 1 });
      }, true);
      document.addEventListener('visibilitychange', function () {
        var c = A.context && A.context();
        if (!c) return;
        try { if (document.hidden) { if (c.suspend) c.suspend(); } else if (c.resume) c.resume(); } catch (e) { /* ignore */ }
      });
    }
  }
})();
