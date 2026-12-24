/* =====================================================================
 * SNACK RALLY - audio.js : synthesised sound effects, voices and music.
 * OWNER: Audio lane. WebAudio synthesis only: no files, no network.
 * =====================================================================
 * API (game.js and other lanes call these; keep the names)
 *   SR.audio.unlock()            first user gesture (game.js calls it on the
 *                                first pointerdown/keydown/touchstart):
 *                                creates/resumes the AudioContext. Safe to
 *                                call again (it just resumes).
 *   SR.audio.sfx(name, opts)     one-shot. opts {kart, x, z, pan, vol, pitch,
 *                                ...}. name is a key of SR.audio.SFX, or
 *                                'horn' / 'voice' (needs opts.kart; voice
 *                                takes opts.mood 'happy'|'ouch'|'hey').
 *                                Unknown names are silent.
 *   SR.audio.music(id, opts)     looping tune: a track id (SR.TRACK_IDS), 'menu', 'results', 'podium';
 *                                null stops. opts {race}: while that race is
 *                                in its countdown the tune waits for GO.
 *                                Unknown ids fall back to a track tune.
 *   SR.audio.setMuted(bool)      mutes (master fade) and saves 'muted'.
 *   SR.audio.muted, SR.audio.ctx (null until unlock)
 *   SR.audio.frame(dt, game)     every rendered frame: purges finished
 *                                voices, runs the music scheduler, engine
 *                                hums, rival passes, bees, drift screech,
 *                                and follows game.state / game.paused
 *                                (menu tune, results sting, pause duck).
 *   SR.audio.registerSong(id, def)  add/replace a tune (shape: SONGS below)
 *   SR.audio.ContextClass        tests set a fake AudioContext class here.
 *
 * MIXER   voices -> bus (music .42 | sfx .62 | engine .5 | voice .6)
 *   -> master (mute) -> DynamicsCompressor -> pre-gain .25 -> WaveShaper
 *   soft clipper (curve = CEILING*tanh(4x/CEILING), so |out| < CEILING
 *   whatever goes in) -> out -> destination. Nothing else touches the
 *   destination. Voice caps: MAX_SFX one-shots (oldest stolen with a fast
 *   fade), MAX_MUSIC notes. Finished voices are disconnected in frame().
 *
 * EVENTS  one '*' listener on SR.events, registered at load. Ignores events
 *   while SR.game.warping and sim events whose ev.race !== SR.game.race.
 *   Sounds of a kart far from every human are quieter, panned, or skipped.
 *   Silent on purpose: raceStart, raceEnd (the results sting comes from the
 *   'results' state), entitySpawn, entityDespawn, statusEnd other than
 *   squash, drift release/cancel (the boost event carries the release).
 *   Voices: each racer has a synthesised voice (capy/momo squeak-wheek,
 *   sparkle neigh+sparkle, coincat meow, dash/boss rawr, doodle woo, squeak
 *   eek, biscuit whinny, waddles quack) used on 'say' bubbles, hits, overtakes and the finish, plus a horn.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var A = SR.audio = SR.audio || {};

  var CEILING = 0.89;                       /* limiter output ceiling, linear */
  var BUS = { music: 0.42, sfx: 0.62, engine: 0.5, voice: 0.6 };
  var MAX_SFX = 18, MAX_MUSIC = 56, MAX_VOICE = 5;
  var LOOKAHEAD = 0.28;                     /* music scheduled this far ahead (s) */
  var FAR = 70;                             /* metres: beyond this a kart is not heard */

  A.CEILING = CEILING; A.BUS = BUS; A.MAX_SFX = MAX_SFX; A.MAX_MUSIC = MAX_MUSIC; A.MAX_VOICE = MAX_VOICE;
  A.muted = !!A.muted; A.ctx = null; A.ContextClass = A.ContextClass || null;
  A.played = [];                            /* last ~200 sounds: {name, t} (debug/tests) */
  A.errors = [];
  A.songId = null; A.songWanted = null;

  var ctx = null, mix = null, noiseBuf = null, crackleBuf = null, panOK = false;
  var voices = [];                          /* {name, bus, nodes, out, t0, end, peak, vol} */
  var lastAt = {};                          /* rate limits: key -> ctx time */
  var seq = null, pending = null, explicitAt = -1, wantOpts = null;
  var engines = {}, rivals = null, bees = null, engRace = null, engUpdT = 0;
  var lastState = null, lastPaused = false, duckOn = false;

  /* ------------------------------------------------------------ small helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function now() { return ctx.currentTime; }
  function hz(f) { return clamp(num(f, 440), 20, ctx.sampleRate * 0.45); }
  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  A.midiHz = midiHz;
  function report(msg) {
    msg = String(msg);
    if (A.errors.indexOf(msg) >= 0) return;
    A.errors.push(msg); if (A.errors.length > 30) A.errors.shift();
    if (SR.game && SR.game.reportError) SR.game.reportError('audio: ' + msg);
  }
  function note(name) { A.played.push({ name: name, t: ctx ? now() : 0 }); if (A.played.length > 200) A.played.shift(); }

  /* AudioParam writes that are never NaN, never in the past */
  function setAt(p, v, t) { p.setValueAtTime(num(v, 0), Math.max(num(t, 0), now())); }
  function linTo(p, v, t) { p.linearRampToValueAtTime(num(v, 0), Math.max(num(t, 0), now())); }
  function expTo(p, v, t) { p.exponentialRampToValueAtTime(Math.max(1e-4, num(v, 1e-4)), Math.max(num(t, 0), now())); }
  function toward(p, v, tc) { p.setTargetAtTime(num(v, 0), now(), Math.max(0.005, tc || 0.05)); }

  /* ------------------------------------------------------------ the mixer */
  function clipCurve() {
    var n = 2048, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = (i / (n - 1)) * 2 - 1; c[i] = CEILING * Math.tanh(4 * x / CEILING); }
    return c;
  }
  function buildMixer() {
    var m = { bus: {} };
    m.master = ctx.createGain(); m.master.gain.value = A.muted ? 0 : 1;
    m.comp = ctx.createDynamicsCompressor();
    try {
      m.comp.threshold.value = -12; m.comp.knee.value = 8; m.comp.ratio.value = 6;
      m.comp.attack.value = 0.004; m.comp.release.value = 0.22;
    } catch (e) { /* older engines */ }
    m.pre = ctx.createGain(); m.pre.gain.value = 0.25;
    m.clip = ctx.createWaveShaper(); m.clip.curve = clipCurve(); m.clip.oversample = '2x';
    m.out = ctx.createGain(); m.out.gain.value = 1;
    for (var k in BUS) { var g = ctx.createGain(); g.gain.value = BUS[k]; g.connect(m.master); m.bus[k] = g; }
    m.master.connect(m.comp); m.comp.connect(m.pre); m.pre.connect(m.clip); m.clip.connect(m.out);
    m.out.connect(ctx.destination);
    return m;
  }
  function makeBuffers() {
    var sr = ctx.sampleRate, n = Math.floor(sr * 2);
    noiseBuf = ctx.createBuffer(1, n, sr);
    var d = noiseBuf.getChannelData(0), i;
    for (i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    crackleBuf = ctx.createBuffer(1, n, sr);           /* sparse pops: soda fizz */
    var c = crackleBuf.getChannelData(0);
    for (i = 0; i < n; i++) c[i] = Math.random() < 0.012 ? (Math.random() * 2 - 1) : (Math.random() * 2 - 1) * 0.08;
  }

  A.unlock = function () {
    try {
      if (!ctx) {
        var C = A.ContextClass || globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!C) return false;
        ctx = A.ctx = new C();
        panOK = typeof ctx.createStereoPanner === 'function';
        mix = A.mix = buildMixer();
        makeBuffers();
        /* iOS: a silent buffer played inside the gesture opens the output */
        var s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 32, ctx.sampleRate);
        s.connect(mix.bus.sfx); s.start(now()); s.stop(now() + 0.01);
        voices.push({ name: 'unlock', bus: 'x', nodes: [s], out: null, t0: now(), end: now() + 0.05, peak: 0, vol: 0 });
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('visibilitychange', function () {
            if (!ctx) return;
            try { if (document.hidden) ctx.suspend(); else ctx.resume(); } catch (e) { /* ignore */ }
          });
        }
        if (typeof window !== 'undefined' && window.addEventListener) {   /* iOS 'interrupted' (calls, lock screen): any later tap resumes */
          ['pointerdown', 'touchend', 'keydown'].forEach(function (n) {
            window.addEventListener(n, function () {
              if (ctx && ctx.state !== 'running' && !(typeof document !== 'undefined' && document.hidden)) { try { var q = ctx.resume(); if (q && q.catch) q.catch(function () {}); } catch (e) { /* ignore */ } }
            }, true);
          });
        }
        lastState = null;                                    /* re-evaluate menu/results music */
        if (A.songWanted) A.music(A.songWanted, wantOpts || {});
      }
      if (ctx.state !== 'running' && ctx.resume) { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); }
      return true;
    } catch (e) { report('unlock: ' + e.message); return false; }
  };

  A.setMuted = function (m) {
    A.muted = !!m;
    if (ctx && mix) {
      var g = mix.master.gain;
      g.cancelScheduledValues(now()); setAt(g, g.value, now()); linTo(g, A.muted ? 0 : 1, now() + 0.08);
      if (A.muted) silenceVoices();
    }
    if (SR.game && SR.game.save) SR.game.save('muted', A.muted);
  };

  /* ------------------------------------------------------------ voices */
  function busCount(bus) { var n = 0; for (var i = 0; i < voices.length; i++) if (voices[i].bus === bus && !voices[i].stolen) n++; return n; }
  function kill(v) { for (var j = 0; j < v.nodes.length; j++) { try { v.nodes[j].disconnect(); } catch (e) { /* already */ } } }
  function purge(all) {
    if (!ctx) return;
    var t = now();
    for (var i = voices.length - 1; i >= 0; i--) {
      if (all || voices[i].end <= t) { kill(voices[i]); voices.splice(i, 1); }
    }
  }
  function fadeVoice(v, sec) {
    if (!v.out) { v.end = Math.min(v.end, now() + sec); return; }
    var g = v.out.gain, t = now();
    g.cancelScheduledValues(t); setAt(g, g.value, t); linTo(g, 0, t + sec);
    v.stolen = true; v.end = Math.min(v.end, t + sec + 0.02);
  }
  function steal(bus, max) {
    while (busCount(bus) >= max) {
      var old = null;
      for (var i = 0; i < voices.length; i++) { var v = voices[i]; if (v.bus === bus && !v.stolen && (!old || v.t0 < old.t0)) old = v; }
      if (!old) break;
      fadeVoice(old, 0.03);
    }
  }
  function silenceVoices() { for (var i = 0; i < voices.length; i++) if (voices[i].bus !== 'music') fadeVoice(voices[i], 0.05); }

  /* newVoice(name, bus, t0, o{vol, pan, dest}) -> voice | null */
  function newVoice(name, bus, t0, o) {
    if (!ctx || !mix) return null;
    o = o || {};
    if (A.muted) return null;                     /* muted: schedule nothing (the sequencer keeps its place) */
    var vol = clamp(num(o.vol, 1), 0, 1);
    purge(false);
    if (bus === 'sfx' || bus === 'voice') {                /* busy moment: each new one-shot a bit quieter */
      var busy = 0, tn = now();
      for (var i = 0; i < voices.length; i++) { var w = voices[i]; if ((w.bus === 'sfx' || w.bus === 'voice') && !w.stolen && w.t0 <= tn && w.end - 0.15 > tn) busy++; }
      vol *= 1 / (1 + 0.15 * busy);
    }
    if (vol < 0.004) return null;
    steal(bus, bus === 'music' ? MAX_MUSIC : bus === 'voice' ? MAX_VOICE : MAX_SFX);
    var out = ctx.createGain(); out.gain.value = vol;
    var v = { name: name, bus: bus, nodes: [out], out: out, t0: Math.max(t0, now()), end: Math.max(t0, now()) + 0.1, peak: vol, vol: vol };
    var last = out, pan = num(o.pan, 0);
    if (panOK && Math.abs(pan) > 0.01) { var p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); out.connect(p); v.nodes.push(p); last = p; }
    last.connect(o.dest || mix.bus[bus] || mix.bus.sfx);
    voices.push(v);
    if (bus !== 'music') note(name);
    return v;
  }
  function track(v, n, end) { v.nodes.push(n); if (end + 0.05 > v.end) v.end = end + 0.05; return n; }

  function envelope(g, t0, a, pk, hold, d) {
    g.value = 0;
    setAt(g, 0, t0); linTo(g, pk, t0 + a);
    if (hold > 0) setAt(g, pk, t0 + a + hold);
    expTo(g, 1e-4, t0 + a + hold + d); setAt(g, 0, t0 + a + hold + d + 0.005);
  }
  function filterNode(v, f, t0, end) {
    var b = ctx.createBiquadFilter(); b.type = f.type || 'lowpass';
    setAt(b.frequency, hz(f.hz), t0); b.Q.value = clamp(num(f.q, 1), 0.0001, 30);
    if (f.glide) for (var i = 0; i < f.glide.length; i++) expTo(b.frequency, hz(f.glide[i][1]), t0 + f.glide[i][0]);
    return track(v, b, end);
  }
  function lfo(v, rate, depth, param, t0, end, type) {
    var o = ctx.createOscillator(); o.type = type || 'sine'; setAt(o.frequency, clamp(num(rate, 5), 0.05, 200), t0);
    var g = ctx.createGain(); g.gain.value = num(depth, 0);
    o.connect(g); g.connect(param); o.start(t0); o.stop(end + 0.02);
    track(v, o, end); track(v, g, end);
    return o;
  }
  /* tone(v, {t, type, hz, glide:[[dt,hz]], detune, a, hold, d, peak,
   *          filter:{type,hz,q,glide}, vib:{rate,depth(Hz)}, am:{rate,depth 0..1}, to})
   * src:'noise'|'crackle' makes it a noise burst (hz = playbackRate). */
  function tone(v, o) {
    if (!v) return 0;
    var t0 = Math.max(num(o.t, now()), now()), a = num(o.a, 0.005), hold = num(o.hold, 0), d = num(o.d, 0.2);
    var pk = clamp(num(o.peak, 0.5), 0.0001, 1), end = t0 + a + hold + d + 0.01, s;
    if (o.src) {
      s = ctx.createBufferSource(); s.buffer = o.src === 'crackle' ? crackleBuf : noiseBuf; s.loop = true;
      setAt(s.playbackRate, clamp(num(o.rate, 1), 0.1, 4), t0);
    } else {
      s = ctx.createOscillator(); s.type = o.type || 'sine';
      setAt(s.frequency, hz(o.hz), t0);
      if (o.glide) for (var i = 0; i < o.glide.length; i++) expTo(s.frequency, hz(o.glide[i][1]), t0 + o.glide[i][0]);
      if (o.detune) setAt(s.detune, o.detune, t0);
      if (o.vib) lfo(v, o.vib.rate, o.vib.depth, s.frequency, t0, end);
    }
    track(v, s, end);
    var head = s;
    if (o.filter) { var f = filterNode(v, o.filter, t0, end); head.connect(f); head = f; }
    var g = track(v, ctx.createGain(), end);
    envelope(g.gain, t0, a, pk, hold, d);
    head.connect(g); head = g;
    if (o.am) {
      var dep = clamp(num(o.am.depth, 0.5), 0, 1), ag = track(v, ctx.createGain(), end);
      ag.gain.value = 1 - dep / 2; head.connect(ag); head = ag;
      lfo(v, o.am.rate, dep / 2, ag.gain, t0, end, o.am.type);
    }
    head.connect(o.to || v.out);
    if (o.src) s.start(t0, Math.random() * 1.5); else s.start(t0);
    s.stop(end + 0.02);
    return end;
  }

  /* ------------------------------------------------------------ where is the listener */
  function listeners() {
    var g = SR.game;
    if (!g || !g.race) return [];
    var out = [], vs = g.views || [];
    for (var i = 0; i < vs.length; i++) if (vs[i] && vs[i].kart) out.push(vs[i].kart);
    if (!out.length && g.race.humans) out = g.race.humans.slice(0, 2);
    return out;
  }
  function isListener(k) { var L = listeners(); return !!k && L.indexOf(k) >= 0; }
  /* -> {vol, pan} or null when too far to hear */
  function place(x, z, kart) {
    var L = listeners();
    if (!L.length) return { vol: 1, pan: 0 };
    var two = L.length > 1;
    for (var i = 0; i < L.length; i++) if (kart && L[i] === kart) return { vol: 1, pan: two ? (i === 0 ? -0.45 : 0.45) : 0 };
    if (!isFinite(x) || !isFinite(z)) return { vol: 0.5, pan: 0 };
    var best = null, bd = 1e9, bi = 0;
    for (i = 0; i < L.length; i++) { var dd = SR.dist(L[i].x, L[i].z, x, z); if (dd < bd) { bd = dd; best = L[i]; bi = i; } }
    if (bd > FAR) return null;
    var vol = 1 / (1 + (bd / 14) * (bd / 14));
    var rx = -Math.cos(best.heading), rz = Math.sin(best.heading);
    var side = bd > 0.5 ? ((x - best.x) * rx + (z - best.z) * rz) / bd : 0;
    var pan = two ? (bi === 0 ? -0.45 : 0.45) + side * 0.3 : side * 0.75;
    return { vol: vol, pan: clamp(pan, -0.9, 0.9) };
  }
  function placeKart(k) { return k ? place(k.x, k.z, k) : { vol: 1, pan: 0 }; }
  function gap(key, sec) { var t = now(); if (lastAt[key] != null && t - lastAt[key] < sec) return false; lastAt[key] = t; return true; }

  /* ------------------------------------------------------------ sound recipes */
  /* each recipe: function (t, o) where o = {vol, pan, ...}; plays on 'sfx' unless noted */
  var S = A.SFX = {};
  function V(name, t, o, bus) { return newVoice(name, bus || 'sfx', t, o); }

  /* --- race flow --- */
  S.countdown = function (t, o) {           /* toy wood-block tock + bell for Ready / Set */
    var v = V('countdown', t, o), f = o.n === 1 ? 784 : 659;
    tone(v, { t: t, type: 'triangle', hz: f, a: 0.003, d: 0.35, peak: 0.55 });
    tone(v, { t: t, type: 'sine', hz: f * 2, a: 0.002, d: 0.18, peak: 0.25 });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 2400, q: 4 }, a: 0.001, d: 0.04, peak: 0.4 });
  };
  S.go = function (t, o) {                  /* bright chord + slide whistle up */
    var v = V('go', t, o);
    [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
      tone(v, { t: t, type: i ? 'square' : 'triangle', hz: f, a: 0.01, hold: 0.25, d: 0.45, peak: i ? 0.09 : 0.35, filter: { hz: 3200, q: 0.7 } });
    });
    tone(v, { t: t, type: 'sine', hz: 500, glide: [[0.3, 1600]], a: 0.02, hold: 0.1, d: 0.25, peak: 0.3, vib: { rate: 7, depth: 25 } });
  };
  S.zoomy = function (t, o) {
    var v = V('zoomy', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 500, q: 1.5, glide: [[0.5, 3000]] }, a: 0.05, d: 0.5, peak: 0.5 });
    tone(v, { t: t, type: 'sawtooth', hz: 180, glide: [[0.45, 520]], a: 0.02, d: 0.45, peak: 0.18, filter: { hz: 1500 } });
  };
  function bell(v, t, f, pk, d) {
    tone(v, { t: t, type: 'sine', hz: f, a: 0.002, d: d, peak: pk });
    tone(v, { t: t, type: 'sine', hz: f * 2.76, a: 0.002, d: d * 0.4, peak: pk * 0.3 });
    tone(v, { t: t, type: 'sine', hz: f * 5.4, a: 0.001, d: d * 0.2, peak: pk * 0.12 });
  }
  S.lap = function (t, o) {                 /* three rising bells */
    var v = V('lap', t, o);
    [1046.5, 1318.5, 1568].forEach(function (f, i) { bell(v, t + i * 0.09, f, 0.35, 0.7); });
  };
  S.finalLap = function (t, o) {            /* short brassy call: up-up-UP, hold */
    var v = V('finalLap', t, o), ns = [[0, 60, 0.1], [0.12, 64, 0.1], [0.24, 67, 0.1], [0.4, 72, 0.55]];
    ns.forEach(function (n) {
      [-7, 7].forEach(function (dt) {
        tone(v, { t: t + n[0], type: 'sawtooth', hz: midiHz(n[1]), detune: dt, a: 0.02, hold: n[2], d: 0.18, peak: 0.16, filter: { hz: 900, q: 1, glide: [[0.06, 2800]] } });
      });
    });
    tone(v, { t: t + 0.4, src: 'noise', filter: { type: 'highpass', hz: 6000 }, a: 0.005, d: 0.4, peak: 0.12 });
  };
  S.finish = function (t, o) {              /* jingle: arpeggio up two octaves + chord, trill for a win */
    var v = V('finish', t, o), arp = [60, 64, 67, 72, 76, 79, 84];
    arp.forEach(function (m, i) { tone(v, { t: t + i * 0.07, type: 'square', hz: midiHz(m), a: 0.004, d: 0.22, peak: 0.13, filter: { hz: 3000 } }); });
    [72, 76, 79].forEach(function (m) { tone(v, { t: t + 0.55, type: 'triangle', hz: midiHz(m), a: 0.01, hold: 0.35, d: 0.6, peak: 0.2 }); });
    if (o.rank === 1) for (var i = 0; i < 6; i++) bell(v, t + 0.6 + i * 0.06, midiHz(i % 2 ? 91 : 88), 0.12, 0.2);
    tone(v, { t: t + 0.55, src: 'noise', filter: { type: 'highpass', hz: 7000 }, a: 0.01, d: 0.8, peak: 0.1 });
  };
  S.overtake = function (t, o) {
    var v = V('overtake', t, o);
    tone(v, { t: t, type: 'sine', hz: 700, glide: [[0.12, 1500]], a: 0.005, d: 0.14, peak: 0.25 });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 1500, q: 2, glide: [[0.2, 4000]] }, a: 0.02, d: 0.2, peak: 0.2 });
  };
  S.wrongWay = function (t, o) {            /* "uh-oh" */
    var v = V('wrongWay', t, o);
    tone(v, { t: t, type: 'triangle', hz: 784, a: 0.01, hold: 0.12, d: 0.1, peak: 0.4, vib: { rate: 6, depth: 8 } });
    tone(v, { t: t + 0.24, type: 'triangle', hz: 784, glide: [[0.2, 523]], a: 0.01, hold: 0.15, d: 0.2, peak: 0.4 });
  };

  /* --- lunchboxes --- */
  S.pickup = function (t, o) {              /* latch clack + pop */
    var v = V('pickup', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 3000, q: 3 }, a: 0.001, d: 0.03, peak: 0.5 });
    tone(v, { t: t + 0.02, type: 'sine', hz: 600, glide: [[0.1, 1400]], a: 0.004, d: 0.12, peak: 0.4 });
    tone(v, { t: t + 0.09, type: 'triangle', hz: 1760, a: 0.003, d: 0.15, peak: 0.15 });
  };
  S.pickupFull = function (t, o) { var v = V('pickupFull', t, o); tone(v, { t: t, type: 'sine', hz: 500, glide: [[0.08, 350]], a: 0.004, d: 0.1, peak: 0.3 }); };
  S.roulette = function (t, o) {            /* ticks that speed up then slow down over the roll */
    var dur = clamp(num(o.dur, 1.3), 0.3, 3), v = V('roulette', t, o), tt = 0, i = 0;
    while (tt < dur - 0.05 && i < 30) {
      var u = tt / dur, gapS = 0.05 + 0.13 * u * u;
      tone(v, { t: t + tt, type: 'square', hz: i % 2 ? 1500 : 1200, a: 0.001, d: 0.03, peak: 0.12, filter: { hz: 2500 } });
      tt += gapS; i++;
    }
  };
  S.rouletteDone = function (t, o) {        /* ta-da, pitched a little by gadget */
    var v = V('rouletteDone', t, o), b = 1 + (num(o.idx, 0) % 4) * 0.06;
    tone(v, { t: t, type: 'triangle', hz: 784 * b, a: 0.004, d: 0.12, peak: 0.35 });
    tone(v, { t: t + 0.08, type: 'triangle', hz: 1175 * b, a: 0.004, d: 0.3, peak: 0.35 });
    bell(v, t + 0.08, 2350 * b, 0.1, 0.3);
  };
  S.boxRespawn = function (t, o) { var v = V('boxRespawn', t, o); bell(v, t, 2093, 0.12, 0.25); bell(v, t + 0.05, 2637, 0.1, 0.25); };

  /* --- gadget launches --- */
  S.berryShot = function (t, o) {           /* pew-plop */
    var v = V('berryShot', t, o);
    tone(v, { t: t, type: 'square', hz: 1100, glide: [[0.09, 330]], a: 0.002, d: 0.1, peak: 0.22, filter: { hz: 2600 } });
    tone(v, { t: t + 0.01, type: 'sine', hz: 300, glide: [[0.06, 160]], a: 0.002, d: 0.08, peak: 0.35 });
  };
  S.melonLob = function (t, o) {            /* fwoomp + rising lob whistle */
    var v = V('melonLob', t, o);
    tone(v, { t: t, type: 'sine', hz: 140, glide: [[0.12, 55]], a: 0.003, d: 0.2, peak: 0.7 });
    tone(v, { t: t, src: 'noise', filter: { hz: 900, q: 1 }, a: 0.003, d: 0.15, peak: 0.35 });
    tone(v, { t: t + 0.05, type: 'sine', hz: 500, glide: [[0.55, 1300], [0.9, 900]], a: 0.05, hold: 0.3, d: 0.4, peak: 0.16 });
  };
  S.puddleDrop = function (t, o) {          /* glug glug glug */
    var v = V('puddleDrop', t, o);
    for (var i = 0; i < 3; i++) tone(v, { t: t + i * 0.09, type: 'sine', hz: 520 - i * 70, glide: [[0.06, 240 - i * 30]], a: 0.004, d: 0.08, peak: 0.4 });
  };
  S.cushionDrop = function (t, o) {         /* rubbery squeak + plop */
    var v = V('cushionDrop', t, o);
    tone(v, { t: t, type: 'square', hz: 700, glide: [[0.05, 950], [0.1, 760]], a: 0.004, d: 0.1, peak: 0.12, filter: { hz: 1800, q: 4 } });
    tone(v, { t: t + 0.1, type: 'sine', hz: 220, glide: [[0.06, 110]], a: 0.003, d: 0.1, peak: 0.4 });
  };
  S.sodaOpen = function (t, o) {            /* pssssht + fizz */
    var v = V('sodaOpen', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'highpass', hz: 3500 }, a: 0.003, hold: 0.05, d: 0.35, peak: 0.5 });
    tone(v, { t: t + 0.05, src: 'crackle', filter: { type: 'highpass', hz: 2500 }, a: 0.05, hold: 0.3, d: 0.4, peak: 0.6 });
  };
  S.sodaRocket = function (t, o) {          /* foamy rocket: fizz crackle under a whoosh */
    var dur = clamp(num(o.duration, 2), 0.4, 4), v = V('sodaRocket', t, o);
    tone(v, { t: t, src: 'crackle', filter: { type: 'highpass', hz: 1800 }, a: 0.05, hold: dur - 0.3, d: 0.3, peak: 0.55 });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 400, q: 1.2, glide: [[0.35, 2400], [dur, 1200]] }, a: 0.08, hold: dur - 0.5, d: 0.4, peak: 0.4 });
    tone(v, { t: t, type: 'sawtooth', hz: 160, glide: [[0.4, 420]], a: 0.05, hold: dur - 0.6, d: 0.3, peak: 0.08, filter: { hz: 900 } });
  };
  S.bubbleUp = function (t, o) {            /* bloop + shimmer */
    var v = V('bubbleUp', t, o);
    tone(v, { t: t, type: 'sine', hz: 280, glide: [[0.25, 950]], a: 0.01, d: 0.28, peak: 0.45 });
    [1568, 2093, 2637].forEach(function (f, i) { bell(v, t + 0.12 + i * 0.06, f, 0.08, 0.3); });
  };
  S.beesGo = function (t, o) {              /* a swarm takes off */
    var v = V('beesGo', t, o);
    [205, 219, 233].forEach(function (f, i) {
      tone(v, { t: t, type: 'sawtooth', hz: f, glide: [[0.6, f * 1.5]], a: 0.05, hold: 0.3, d: 0.35, peak: 0.12, am: { rate: 38 + i * 3, depth: 0.6 }, filter: { type: 'bandpass', hz: 1100, q: 1.5 } });
    });
  };
  S.honk = function (t, o) {                /* the GIANT HONK: fat detuned horn stack + sub + shove whoosh */
    var v = V('honk', t, o);
    [110, 138.6, 164.8, 220].forEach(function (f, i) {
      [-9, 9].forEach(function (dt) {
        tone(v, { t: t, type: 'sawtooth', hz: f * 0.97, glide: [[0.08, f]], detune: dt, a: 0.03, hold: 0.55, d: 0.25, peak: 0.1, filter: { hz: 500, q: 2, glide: [[0.1, 2600], [0.8, 1200]] } });
      });
      if (!i) tone(v, { t: t, type: 'sine', hz: 55, a: 0.02, hold: 0.5, d: 0.3, peak: 0.45 });
    });
    tone(v, { t: t + 0.05, src: 'noise', filter: { type: 'bandpass', hz: 300, q: 0.8, glide: [[0.6, 1800]] }, a: 0.05, hold: 0.2, d: 0.5, peak: 0.35 });
  };
  S.useGeneric = function (t, o) { var v = V('useGeneric', t, o); tone(v, { t: t, type: 'sine', hz: 400, glide: [[0.1, 800]], a: 0.004, d: 0.12, peak: 0.35 }); };

  /* --- hits --- */
  S.splat = function (t, o) {               /* berry: wet splorch */
    var v = V('splat', t, o);
    tone(v, { t: t, src: 'noise', filter: { hz: 3000, q: 2, glide: [[0.18, 280]] }, a: 0.002, d: 0.25, peak: 0.7 });
    tone(v, { t: t, type: 'sine', hz: 380, glide: [[0.15, 70]], a: 0.002, d: 0.2, peak: 0.5 });
    tone(v, { t: t + 0.06, src: 'noise', filter: { type: 'bandpass', hz: 1400, q: 6 }, a: 0.01, d: 0.12, peak: 0.25 });
  };
  S.melonThud = function (t, o) {           /* melon: big low thud + squelch */
    var v = V('melonThud', t, o);
    tone(v, { t: t, type: 'sine', hz: 110, glide: [[0.25, 38]], a: 0.002, d: 0.35, peak: 0.9 });
    tone(v, { t: t, src: 'noise', filter: { hz: 500, q: 1 }, a: 0.002, d: 0.2, peak: 0.55 });
    tone(v, { t: t + 0.05, src: 'noise', filter: { type: 'bandpass', hz: 900, q: 5, glide: [[0.2, 400]] }, a: 0.01, d: 0.22, peak: 0.35 });
  };
  S.boing = function (t, o) {               /* squash pop-back: springy boing */
    var v = V('boing', t, o);
    tone(v, { t: t, type: 'sine', hz: 180, glide: [[0.06, 520], [0.5, 420]], a: 0.004, d: 0.55, peak: 0.55, vib: { rate: 16, depth: 70 } });
    tone(v, { t: t, type: 'triangle', hz: 360, glide: [[0.06, 1040]], a: 0.004, d: 0.25, peak: 0.12 });
  };
  S.slip = function (t, o) {                /* juice puddle: slide whistle up-down */
    var v = V('slip', t, o);
    tone(v, { t: t, type: 'sine', hz: 500, glide: [[0.25, 1500], [0.7, 450]], a: 0.02, hold: 0.3, d: 0.4, peak: 0.4, vib: { rate: 6, depth: 30 } });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 1200, q: 3 }, a: 0.01, d: 0.25, peak: 0.2 });
  };
  S.toot = function (t, o) {                /* whoopee: a long rubbery raspberry that sags down and flaps */
    var v = V('toot', t, o), len = 1.05;
    tone(v, { t: t, type: 'sawtooth', hz: 155, glide: [[0.12, 175], [len, 68]], a: 0.015, hold: len - 0.25, d: 0.22, peak: 0.6,
      filter: { hz: 1100, q: 5, glide: [[0.25, 700], [len, 300]] }, am: { rate: 27, depth: 0.85, type: 'square' }, vib: { rate: 13, depth: 14 } });
    tone(v, { t: t, type: 'square', hz: 78, glide: [[len, 40]], a: 0.02, hold: len - 0.3, d: 0.2, peak: 0.25, filter: { hz: 400, q: 3 }, am: { rate: 19, depth: 0.7 } });
    tone(v, { t: t + len - 0.1, src: 'noise', filter: { type: 'bandpass', hz: 700, q: 2 }, a: 0.01, d: 0.18, peak: 0.25 });  /* pfft */
    tone(v, { t: t + len + 0.08, type: 'sine', hz: 900, glide: [[0.06, 1400]], a: 0.003, d: 0.07, peak: 0.18 });          /* pip! */
  };
  S.spinWarble = function (t, o) {          /* dizzy spin-out: wee-oo wobble going down */
    var v = V('spinWarble', t, o);
    tone(v, { t: t, type: 'triangle', hz: 900, glide: [[0.9, 380]], a: 0.01, hold: 0.5, d: 0.4, peak: 0.3, vib: { rate: 9, depth: 160 } });
  };
  S.launchBoing = function (t, o) {         /* catapult spring up */
    var v = V('launchBoing', t, o);
    tone(v, { t: t, type: 'sine', hz: 160, glide: [[0.35, 900]], a: 0.004, d: 0.45, peak: 0.45, vib: { rate: 22, depth: 60 } });
  };
  S.squish = function (t, o) {
    var v = V('squish', t, o);
    tone(v, { t: t, type: 'sine', hz: 140, glide: [[0.15, 50]], a: 0.002, d: 0.2, peak: 0.7 });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 800, q: 4 }, a: 0.005, d: 0.18, peak: 0.35 });
  };
  S.beeSting = function (t, o) {            /* bees arrive: angry bzzz */
    var v = V('beeSting', t, o);
    [228, 241, 255].forEach(function (f, i) {
      tone(v, { t: t, type: 'sawtooth', hz: f, a: 0.04, hold: 0.6, d: 0.3, peak: 0.13, am: { rate: 45 + i * 4, depth: 0.7 }, vib: { rate: 11 + i, depth: 18 }, filter: { type: 'bandpass', hz: 1200, q: 1.6 } });
    });
  };
  S.ramBonk = function (t, o) { S.bonk(t, { vol: o.vol, pan: o.pan, speed: 12, mass: 1 }); };
  S.immune = function (t, o) { var v = V('immune', t, o); tone(v, { t: t, type: 'sine', hz: 2400, a: 0.002, d: 0.12, peak: 0.2 }); };
  S.shieldBlock = function (t, o) {
    var v = V('shieldBlock', t, o);
    tone(v, { t: t, type: 'sine', hz: 600, glide: [[0.3, 700]], a: 0.003, d: 0.35, peak: 0.4, vib: { rate: 18, depth: 50 } });
    bell(v, t, 1760, 0.2, 0.4);
  };
  S.bubblePop = function (t, o) {
    var v = V('bubblePop', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'highpass', hz: 2500 }, a: 0.001, d: 0.03, peak: 0.6 });
    tone(v, { t: t, type: 'sine', hz: 1200, glide: [[0.05, 2200]], a: 0.001, d: 0.06, peak: 0.35 });
  };

  /* --- movement --- */
  S.land = function (t, o) {
    var air = clamp(num(o.airTime, 0.4), 0, 3), v = V('land', t, { vol: o.vol * clamp(0.35 + air * 0.4, 0.3, 1), pan: o.pan });
    tone(v, { t: t, type: 'sine', hz: 120, glide: [[0.12, 48]], a: 0.002, d: 0.16, peak: 0.7 });
    tone(v, { t: t, src: 'noise', filter: { hz: 600 }, a: 0.002, d: 0.12, peak: 0.4 });
  };
  S.birdies = function (t, o) {             /* dizzy: little birds tweeting */
    var v = V('birdies', t, o);
    for (var i = 0; i < 4; i++) tone(v, { t: t + 0.1 + i * 0.16, type: 'sine', hz: i % 2 ? 2300 : 2700, glide: [[0.06, i % 2 ? 2700 : 3200]], a: 0.004, d: 0.08, peak: 0.16 });
  };
  S.ramp = function (t, o) {
    var v = V('ramp', t, o);
    tone(v, { t: t, type: 'sine', hz: 200, glide: [[0.3, 700]], a: 0.004, d: 0.35, peak: 0.4, vib: { rate: 18, depth: 40 } });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 800, q: 1, glide: [[0.3, 2500]] }, a: 0.02, d: 0.3, peak: 0.25 });
  };
  S.hop = function (t, o) { var v = V('hop', t, o); tone(v, { t: t, type: 'sine', hz: 380, glide: [[0.05, 620]], a: 0.002, d: 0.06, peak: 0.2 }); };
  S.bonk = function (t, o) {                /* comic wooden bonk; heavier = lower */
    var m = clamp(num(o.mass, 1.15), 0.7, 1.6), sp = clamp(num(o.speed, 6) / 10, 0.3, 1);
    var v = V('bonk', t, { vol: o.vol * sp, pan: o.pan }), f = 620 / m;
    tone(v, { t: t, type: 'sine', hz: f, glide: [[0.1, f * 0.5]], a: 0.001, d: 0.14, peak: 0.6 });
    tone(v, { t: t, type: 'triangle', hz: f * 2.3, a: 0.001, d: 0.04, peak: 0.25 });
  };
  S.wall = function (t, o) {                /* soft barrier thump */
    var sp = clamp(num(o.speed, 6) / 14, 0.25, 1), v = V('wall', t, { vol: o.vol * sp, pan: o.pan });
    tone(v, { t: t, type: 'sine', hz: 90, glide: [[0.12, 45]], a: 0.002, d: 0.16, peak: 0.7 });
    tone(v, { t: t, src: 'noise', filter: { hz: 350, q: 1.5 }, a: 0.003, d: 0.14, peak: 0.6 });
  };
  S.boostPad = function (t, o) {            /* boost strip: zing */
    var v = V('boostPad', t, o);
    tone(v, { t: t, type: 'square', hz: 600, glide: [[0.2, 1500]], a: 0.004, d: 0.25, peak: 0.12, filter: { hz: 3000 } });
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 700, q: 1.3, glide: [[0.4, 3200]] }, a: 0.03, d: 0.4, peak: 0.4 });
  };
  S.driftBoost = function (t, o) {          /* drift release: whoosh, brighter for stage 2 */
    var st = clamp(num(o.stage, 1), 1, 2), v = V('driftBoost', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 600, q: 1.4, glide: [[0.35, 2200 + st * 800]] }, a: 0.02, d: 0.4, peak: 0.45 });
    tone(v, { t: t, type: 'triangle', hz: 500 * st, glide: [[0.2, 1200 * st]], a: 0.004, d: 0.2, peak: 0.18 });
  };
  S.driftStart = function (t, o) { var v = V('driftStart', t, o); tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 2600, q: 8 }, a: 0.01, d: 0.15, peak: 0.35 }); };
  S.driftStage = function (t, o) {          /* charge sparkle: blue (1) then pink (2) */
    var st = clamp(num(o.stage, 1), 1, 2), v = V('driftStage', t, o);
    bell(v, t, st === 2 ? 1568 : 1175, 0.2, 0.25); bell(v, t + 0.05, st === 2 ? 2093 : 1568, 0.16, 0.25);
  };
  S.rescueStart = function (t, o) {         /* blowing a soap bubble */
    var v = V('rescueStart', t, o);
    for (var i = 0; i < 6; i++) tone(v, { t: t + i * 0.08, type: 'sine', hz: 300 + i * 90, glide: [[0.07, 700 + i * 160]], a: 0.004, d: 0.07, peak: 0.25 });
    tone(v, { t: t, type: 'sine', hz: 220, glide: [[0.6, 660]], a: 0.05, hold: 0.2, d: 0.3, peak: 0.2, vib: { rate: 5, depth: 15 } });
  };
  S.rescueEnd = function (t, o) { S.bubblePop(t, o); var v = V('rescueEnd', t + 0.05, o); bell(v, t + 0.05, 1318.5, 0.2, 0.4); bell(v, t + 0.13, 1975.5, 0.16, 0.4); };
  S.geyser = function (t, o) {              /* steam hiss + whoomp */
    var v = V('geyser', t, o);
    tone(v, { t: t, src: 'noise', filter: { type: 'highpass', hz: 1800 }, a: 0.03, hold: 0.3, d: 0.5, peak: 0.45 });
    tone(v, { t: t, type: 'sine', hz: 90, glide: [[0.2, 260]], a: 0.004, d: 0.25, peak: 0.45 });
  };
  S.hazard = function (t, o) { var v = V('hazard', t, o); tone(v, { t: t, type: 'sine', hz: 260, glide: [[0.12, 120]], a: 0.002, d: 0.15, peak: 0.5 }); tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 1500, q: 1 }, a: 0.003, d: 0.12, peak: 0.3 }); };

  /* --- menu / UI --- */
  S.click = function (t, o) { var v = V('click', t, o); tone(v, { t: t, type: 'triangle', hz: 1250, a: 0.001, d: 0.035, peak: 0.35 }); };
  S.confirm = function (t, o) { var v = V('confirm', t, o); tone(v, { t: t, type: 'triangle', hz: 880, a: 0.003, d: 0.08, peak: 0.35 }); tone(v, { t: t + 0.07, type: 'triangle', hz: 1318.5, a: 0.003, d: 0.15, peak: 0.35 }); };
  S.back = function (t, o) { var v = V('back', t, o); tone(v, { t: t, type: 'triangle', hz: 660, glide: [[0.12, 440]], a: 0.003, d: 0.14, peak: 0.35 }); };
  /* names the UI lane calls (ui.js sfx()) */
  S.menuMove = function (t, o) { S.click(t, { vol: o.vol * 0.8, pan: o.pan }); };
  S.menuOk = function (t, o) { S.confirm(t, o); };
  S.menuBack = function (t, o) { S.back(t, o); };
  S.cheer = function (t, o) {               /* a little crowd of kids going "yaaay" + clapping + a party blower */
    var v = V('cheer', t, o);
    for (var i = 0; i < 6; i++) {
      var f = 260 + i * 47 + Math.random() * 40, tt = t + Math.random() * 0.15;
      tone(v, { t: tt, type: 'sawtooth', hz: f, glide: [[0.2, f * 1.25], [0.9, f * 1.05]], a: 0.05, hold: 0.5, d: 0.4, peak: 0.09, vib: { rate: 5 + i, depth: f * 0.02 },
        filter: { type: 'bandpass', hz: 800, q: 2, glide: [[0.25, 1900]] } });
    }
    tone(v, { t: t, src: 'crackle', rate: 0.6, filter: { type: 'bandpass', hz: 2200, q: 0.8 }, a: 0.05, hold: 0.6, d: 0.9, peak: 0.6 });
    tone(v, { t: t + 0.3, type: 'square', hz: 520, glide: [[0.08, 640]], a: 0.01, hold: 0.25, d: 0.1, peak: 0.1, filter: { hz: 2000 }, am: { rate: 22, depth: 0.5 } });
  };
  S.results = function (t, o) { S.cheer(t + 0.35, o); };
  S.podium = function (t, o) {
    S.cheer(t, o);
    var v = V('podium', t, o);
    [67, 72, 76, 79, 84].forEach(function (m, i) { bell(v, t + 0.1 + i * 0.08, midiHz(m + 12), 0.15, 0.5); });
    if (seq ? seq.req !== 'podium' : true) A.music('podium', { delay: 1.2 });
  };
  S.pauseOn = function (t, o) { var v = V('pauseOn', t, o); tone(v, { t: t, type: 'sine', hz: 880, a: 0.003, d: 0.08, peak: 0.3 }); tone(v, { t: t + 0.08, type: 'sine', hz: 587, a: 0.003, d: 0.14, peak: 0.3 }); };
  S.pauseOff = function (t, o) { var v = V('pauseOff', t, o); tone(v, { t: t, type: 'sine', hz: 587, a: 0.003, d: 0.08, peak: 0.3 }); tone(v, { t: t + 0.08, type: 'sine', hz: 880, a: 0.003, d: 0.14, peak: 0.3 }); };

  /* ------------------------------------------------------------ racer voices and horns */
  /* contour per mood: frequency multipliers start -> peak -> end */
  var MOOD = { happy: [1, 1.5, 1.3], ouch: [1.35, 1.1, 0.72], hey: [1, 1.3, 0.95] };
  var KITS = A.KITS = {
    capy: { kind: 'wheek', f: 760 }, momo: { kind: 'wheek', f: 520, chub: true },
    sparkle: { kind: 'neigh', f: 640 }, coincat: { kind: 'meow', f: 560 },
    dash: { kind: 'rawr', f: 330 }, boss: { kind: 'rawr', f: 140, big: true },
    doodle: { kind: 'woo', f: 420 }, squeak: { kind: 'eek', f: 2100 },
    biscuit: { kind: 'whinny', f: 460 }, waddles: { kind: 'quack', f: 560 }
  };
  function kitOf(racerId) {
    if (KITS[racerId]) return KITS[racerId];
    var r = SR.racers && SR.racers.get(racerId), p = r && r.voice ? num(r.voice.pitch, 1) : 1;
    return { kind: 'wheek', f: 620 * p };
  }
  var VOICE = {
    wheek: function (v, t, f, c, k, syl) {       /* guinea-pig style wheek for the capybaras */
      for (var i = 0; i < syl; i++) {
        var tt = t + i * 0.2, ff = f * (1 + i * 0.06);
        tone(v, { t: tt, type: 'sine', hz: ff * c[0], glide: [[0.06, ff * c[1]], [0.16, ff * c[2]]], a: 0.01, hold: 0.06, d: 0.1, peak: 0.5, vib: { rate: 17, depth: ff * 0.03 } });
        tone(v, { t: tt, type: 'triangle', hz: ff * c[0] * 2, glide: [[0.06, ff * c[1] * 2]], a: 0.01, hold: 0.04, d: 0.08, peak: k.chub ? 0.06 : 0.1 });
        if (k.chub) tone(v, { t: tt, type: 'sine', hz: ff * 0.5, a: 0.01, hold: 0.05, d: 0.1, peak: 0.2 });
      }
    },
    neigh: function (v, t, f, c) {              /* sparkle-neigh: shaky whinny, then twinkles */
      tone(v, { t: t, type: 'sawtooth', hz: f * 1.45 * c[0], glide: [[0.12, f * 1.6 * c[1]], [0.55, f * 0.75 * c[2]]], a: 0.02, hold: 0.25, d: 0.25, peak: 0.45,
        vib: { rate: 13, depth: f * 0.13 }, filter: { type: 'bandpass', hz: 1400, q: 1.6 } });
      [2093, 2637, 3136].forEach(function (p, i) { bell(v, t + 0.25 + i * 0.07, p, 0.09, 0.3); });
    },
    meow: function (v, t, f, c) {               /* mi-aow: pitch and two formants glide */
      var g = [[0.12, f * c[1]], [0.38, f * c[2]]];
      tone(v, { t: t, type: 'sawtooth', hz: f * c[0], glide: g, a: 0.03, hold: 0.18, d: 0.2, peak: 0.45, filter: { type: 'bandpass', hz: 550, q: 3, glide: [[0.15, 1100], [0.38, 650]] } });
      tone(v, { t: t, type: 'sawtooth', hz: f * c[0], glide: g, a: 0.03, hold: 0.18, d: 0.2, peak: 0.25, filter: { type: 'bandpass', hz: 1500, q: 4, glide: [[0.15, 2200], [0.38, 1300]] } });
    },
    rawr: function (v, t, f, c, k) {            /* cheetah rawr: growly, AM-rumbled */
      var g = [[0.12, f * c[1]], [0.4, f * c[2]]], lp = k.big ? 900 : 1700;
      tone(v, { t: t, type: 'sawtooth', hz: f * c[0], glide: g, a: 0.03, hold: 0.2, d: 0.2, peak: 0.45, am: { rate: k.big ? 24 : 32, depth: 0.7 }, filter: { hz: lp, q: 2.5 } });
      tone(v, { t: t, type: 'square', hz: f * c[0] * 0.5, glide: [[0.12, f * c[1] * 0.5]], a: 0.03, hold: 0.2, d: 0.2, peak: k.big ? 0.3 : 0.12, filter: { hz: lp * 0.6 } });
      tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: k.big ? 500 : 1000, q: 1.5 }, a: 0.03, hold: 0.15, d: 0.2, peak: 0.18 });
    },
    woo: function (v, t, f, c) {                /* ghostly woo with an echo */
      [0, 0.22].forEach(function (dt, i) {
        tone(v, { t: t + dt, type: 'sine', hz: f * c[0], glide: [[0.25, f * 1.6 * c[1] / 1.5], [0.6, f * 0.8 * c[2]]], a: 0.08, hold: 0.3, d: 0.3, peak: i ? 0.16 : 0.45, vib: { rate: 5.5, depth: f * 0.05 } });
      });
      tone(v, { t: t, type: 'triangle', hz: f * 2 * c[0], glide: [[0.25, f * 3.2 * c[1] / 1.5]], a: 0.1, hold: 0.2, d: 0.2, peak: 0.06 });
    },
    whinny: function (v, t, f, c, k, syl) {     /* pony: a short bright whinny (fast trill falling away), a soft snort */
      tone(v, { t: t, type: 'sawtooth', hz: f * 1.3 * c[0], glide: [[0.08, f * 1.75 * c[1]], [0.42, f * 0.9 * c[2]]], a: 0.015, hold: 0.2, d: 0.2, peak: 0.42,
        vib: { rate: 22, depth: f * 0.09 }, filter: { type: 'bandpass', hz: 1100, q: 1.8, glide: [[0.3, 750]] } });
      tone(v, { t: t, type: 'triangle', hz: f * 2.6 * c[0], glide: [[0.08, f * 3.4 * c[1]], [0.3, f * 2 * c[2]]], a: 0.015, hold: 0.12, d: 0.12, peak: 0.08, vib: { rate: 22, depth: f * 0.15 } });
      if (syl > 1 || c === MOOD.happy) tone(v, { t: t + 0.44, src: 'noise', filter: { type: 'bandpass', hz: 650, q: 2.2 }, a: 0.01, hold: 0.03, d: 0.1, peak: 0.3 });
    },
    quack: function (v, t, f, c, k, syl) {      /* duckling: nasal reedy quacks, one per syllable */
      var n = Math.max(1, Math.min(3, syl + (c === MOOD.happy ? 1 : 0)));
      for (var i = 0; i < n; i++) {
        var tt = t + i * 0.17, ff = f * (1 - i * 0.05);
        tone(v, { t: tt, type: 'sawtooth', hz: ff * c[0], glide: [[0.035, ff * 1.12 * c[1]], [0.13, ff * 0.78 * c[2]]], a: 0.006, hold: 0.06, d: 0.07, peak: 0.42,
          filter: { type: 'bandpass', hz: 1250, q: 4, glide: [[0.05, 1650], [0.13, 1000]] } });
        tone(v, { t: tt, type: 'square', hz: ff * 0.5 * c[0], glide: [[0.13, ff * 0.4 * c[2]]], a: 0.006, hold: 0.05, d: 0.06, peak: 0.1, filter: { hz: 900 } });
      }
    },
    eek: function (v, t, f, c, k, syl) {        /* mouse squeaks */
      var n = Math.max(1, Math.min(3, syl + (c === MOOD.happy ? 1 : 0)));
      for (var i = 0; i < n; i++) tone(v, { t: t + i * 0.1, type: 'sine', hz: f * c[0], glide: [[0.04, f * c[1]], [0.08, f * c[2]]], a: 0.004, hold: 0.02, d: 0.06, peak: 0.35 });
    }
  };
  function playVoice(kart, mood, o, syl) {
    var k = kitOf(kart.racerId), c = MOOD[mood] || MOOD.hey;
    var v = newVoice('voice:' + kart.racerId + ':' + (MOOD[mood] ? mood : 'hey'), 'voice', now(), o);
    if (!v) return;
    var r = kart.racer && kart.racer.voice, jitter = 1 + (Math.random() - 0.5) * 0.08 * (1 + num(r && r.wobble, 0.2));
    VOICE[k.kind](v, now(), k.f * jitter, c, k, clamp(syl || 1, 1, 3));
  }
  /* horns: one per racer, matching render.hornWords (Toot Ting Mew Honk Beep HONK Boo Eek Neigh Quack) */
  var HORN = A.HORNS = {
    capy: function (v, t) { for (var i = 0; i < 2; i++) [523.25, 659.25].forEach(function (f) { tone(v, { t: t + i * 0.2, type: 'square', hz: f, a: 0.01, hold: 0.1, d: 0.06, peak: 0.16, filter: { hz: 2000 } }); }); },
    sparkle: function (v, t) { [1568, 1976, 2349, 3136].forEach(function (f, i) { bell(v, t + i * 0.05, f, 0.18, 0.5); }); },
    coincat: function (v, t) { for (var i = 0; i < 2; i++) tone(v, { t: t + i * 0.22, type: 'square', hz: 620, glide: [[0.07, 930], [0.18, 700]], a: 0.01, hold: 0.08, d: 0.08, peak: 0.2, filter: { type: 'bandpass', hz: 1400, q: 2 } }); },
    momo: function (v, t) { [220, 277.2].forEach(function (f) { tone(v, { t: t, type: 'sawtooth', hz: f * 0.96, glide: [[0.05, f]], a: 0.02, hold: 0.28, d: 0.1, peak: 0.25, filter: { hz: 1100, q: 3 } }); }); },
    dash: function (v, t) { for (var i = 0; i < 2; i++) tone(v, { t: t + i * 0.14, type: 'square', hz: 988, a: 0.003, hold: 0.07, d: 0.03, peak: 0.16, filter: { hz: 3000 } }); },
    boss: function (v, t) { [146.8, 185, 220].forEach(function (f, i) { tone(v, { t: t, type: 'sawtooth', hz: f, detune: i * 4, a: 0.05, hold: 0.55, d: 0.15, peak: 0.22, filter: { hz: 1700, q: 1.5 } }); }); },
    doodle: function (v, t) { tone(v, { t: t, type: 'sine', hz: 300, glide: [[0.25, 520], [0.6, 260]], a: 0.05, hold: 0.35, d: 0.25, peak: 0.45, vib: { rate: 6, depth: 18 } }); },
    squeak: function (v, t) { tone(v, { t: t, type: 'sine', hz: 1700, glide: [[0.06, 2600], [0.16, 1900]], a: 0.004, hold: 0.08, d: 0.08, peak: 0.35, vib: { rate: 30, depth: 60 } }); },
    /* clip-clop, clip-clop (hollow wood-block hooves), then a little whinny */
    biscuit: function (v, t) {
      [0, 0.13, 0.3, 0.43].forEach(function (dt, i) {
        var f = i % 2 ? 640 : 860;
        tone(v, { t: t + dt, type: 'sine', hz: f, glide: [[0.03, f * 0.82]], a: 0.001, d: 0.06, peak: 0.42 });
        tone(v, { t: t + dt, src: 'noise', filter: { type: 'bandpass', hz: f * 2.2, q: 6 }, a: 0.001, d: 0.025, peak: 0.3 });
      });
      tone(v, { t: t + 0.6, type: 'sawtooth', hz: 640, glide: [[0.08, 860], [0.4, 420]], a: 0.015, hold: 0.18, d: 0.18, peak: 0.32,
        vib: { rate: 22, depth: 45 }, filter: { type: 'bandpass', hz: 1150, q: 1.8 } });
    },
    /* a rubber-duck toy squeezed twice: squeaky, rubbery double quack */
    waddles: function (v, t) {
      for (var i = 0; i < 2; i++) {
        var tt = t + i * 0.2, f = i ? 700 : 760;
        tone(v, { t: tt, type: 'square', hz: f, glide: [[0.03, f * 1.45], [0.14, f * 0.85]], a: 0.004, hold: 0.07, d: 0.06, peak: 0.24,
          vib: { rate: 38, depth: 30 }, filter: { type: 'bandpass', hz: 1500, q: 3.5 } });
        tone(v, { t: tt, type: 'sine', hz: f * 2, glide: [[0.03, f * 2.9], [0.14, f * 1.7]], a: 0.004, hold: 0.06, d: 0.05, peak: 0.12 });
      }
    }
  };
  function playHorn(kart, o) {
    var id = kart && HORN[kart.racerId] ? kart.racerId : 'capy';
    var v = newVoice('horn:' + id, 'sfx', now(), o);
    if (v) HORN[id](v, now());
  }

  /* public one-shot */
  A.sfx = function (name, opts) {
    if (!ctx || A.muted) return;
    opts = opts || {};
    try {
      var p = opts.kart || opts.x != null ? (opts.kart ? placeKart(opts.kart) : place(opts.x, opts.z, null)) : { vol: 1, pan: 0 };
      if (!p) return;
      var o = {}; for (var k in opts) o[k] = opts[k];
      o.vol = clamp(num(opts.vol, 1) * p.vol, 0, 1); o.pan = opts.pan != null ? opts.pan : p.pan;
      if (name === 'horn') return playHorn(opts.kart, o);
      if (name === 'voice') { if (opts.kart) playVoice(opts.kart, opts.mood || 'hey', o, opts.syl || 1); return; }
      var f = S[name];
      if (f) f(Math.max(num(opts.t, now()), now()), o);
    } catch (e) { report('sfx ' + name + ': ' + e.message); }
  };
  function kfx(name, kart, extra, volMul) {
    var o = extra || {}; o.kart = kart; o.vol = num(volMul, 1) * num(o.vol, 1);
    A.sfx(name, o);
  }
  var lastVoiceT = {};
  function voiceFor(kart, mood, syl, volMul) {
    if (!kart || !ctx || A.muted) return;
    var t = now(), id = kart.idx;
    if (lastVoiceT[id] != null && t - lastVoiceT[id] < 0.4) return;
    var p = placeKart(kart);
    if (!p || p.vol < 0.05) return;
    if (!isListener(kart) && !gap('voiceAll', 0.18)) return;     /* rivals take turns, no chorus */
    lastVoiceT[id] = t;
    try { playVoice(kart, mood, { vol: p.vol * num(volMul, 1), pan: p.pan }, syl); } catch (e) { report('voice: ' + e.message); }
  }

  /* ------------------------------------------------------------ event reactions */
  var ITEM_USE = { berry: 'berryShot', melon: 'melonLob', puddle: 'puddleDrop', whoopee: 'cushionDrop', soda: 'sodaOpen', bubble: 'bubbleUp', bees: 'beesGo', honker: 'honk' };
  var ITEM_HIT = { berry: 'splat', melon: 'melonThud', puddle: 'slip', whoopee: 'toot', bees: 'beeSting', soda: 'ramBonk', honker: 'spinWarble' };
  var KIND_HIT = { spin: 'spinWarble', launch: 'launchBoing', squash: 'squish', wobble: 'beeSting' };
  A.ITEM_USE = ITEM_USE; A.ITEM_HIT = ITEM_HIT; A.KIND_HIT = KIND_HIT;
  function moodOf(text) {
    text = String(text || '');
    if (/oof|ouch|splat|squish|uh-?oh|bzz|ow\b|hey|nooo|eek/i.test(text)) return /hey/i.test(text) ? 'hey' : 'ouch';
    if (/yay|whee|zoom|ha\b|haha|boing|woo|yes/i.test(text)) return 'happy';
    return 'hey';
  }
  A.moodOf = moodOf;
  var hornAt = {};

  var H = A.reactions = {
    countdown: function (ev) { A.sfx('countdown', { n: ev.n }); },
    go: function () { A.sfx('go'); },
    zoomyStart: function (ev) { if (isListener(ev.kart)) { kfx('zoomy', ev.kart, { power: ev.power }, ev.power === 2 ? 1 : 0.7); voiceFor(ev.kart, 'happy', 1); } },
    lap: function (ev) { if (isListener(ev.kart)) kfx('lap', ev.kart); },
    finalLap: function (ev) { if (isListener(ev.kart)) kfx('finalLap', ev.kart); },
    finish: function (ev) {
      if (isListener(ev.kart)) kfx('finish', ev.kart, { rank: ev.rank });
      voiceFor(ev.kart, 'happy', 2);
    },
    rank: function (ev) {
      var r = ev.race;
      if (!r || r.phase !== 'racing' || !isListener(ev.kart) || !(ev.to < ev.from)) return;
      if (!gap('overtake' + ev.kart.idx, 2.5)) return;
      kfx('overtake', ev.kart, null, 0.7);
      voiceFor(ev.kart, 'happy', 1, 0.8);
    },
    pickup: function (ev) {
      var k = ev.kart;
      if (!gap('pickup' + k.idx, 0.1) || (!isListener(k) && !gap('pickupAll', 0.06))) return;
      kfx(ev.got ? 'pickup' : 'pickupFull', k);
      if (ev.got && isListener(k)) kfx('roulette', k, { dur: k.roulette ? k.roulette.dur : 1.3 }, 0.8);
    },
    boxRespawn: function (ev) { var b = ev.box; if (b && gap('box', 0.15)) A.sfx('boxRespawn', { x: b.x, z: b.z, vol: 0.5 }); },
    roulette: function (ev) {
      if (!isListener(ev.kart)) return;
      var ids = SR.ITEM_IDS || [], i = ids.indexOf(ev.item);
      kfx('rouletteDone', ev.kart, { idx: i < 0 ? 0 : i });
    },
    itemUse: function (ev) {
      var k = ev.kart, name = ITEM_USE[ev.item] || 'useGeneric';
      if (name === 'bubbleUp' && !gap('bubble' + k.idx, 0.3)) return;
      kfx(name, k);
    },
    hit: function (ev) {
      var k = ev.kart, a = ITEM_HIT[ev.item], b = KIND_HIT[ev.kind] || 'spinWarble';
      /* one splash catching several karts at once (a melon on a bunch): one full
       * thud, the others softer, so the same sound never stacks up three times */
      var again = a && !gap('hit:' + a, 0.05) ? 0.35 : 1;
      if (a) kfx(a, k, null, again);
      if (b !== a && b !== 'beeSting' || !a) kfx(b, k, null, (a ? 0.55 : 1) * again);
      voiceFor(k, 'ouch', 1);
    },
    hitImmune: function (ev) { if (gap('imm' + ev.kart.idx, 0.3)) kfx('immune', ev.kart); },
    shieldUp: function (ev) { if (gap('bubble' + ev.kart.idx, 0.3)) kfx('bubbleUp', ev.kart); },
    shieldBlock: function (ev) { kfx('shieldBlock', ev.kart); },
    shieldPop: function (ev) { kfx('bubblePop', ev.kart); },
    statusEnd: function (ev) { if (ev.kind === 'squash') kfx('boing', ev.kart); },
    land: function (ev) {
      if (!gap('land' + ev.kart.idx, 0.12) || (!isListener(ev.kart) && !gap('landAll', 0.08))) return;
      kfx('land', ev.kart, { airTime: ev.airTime });
      if (ev.dizzy) kfx('birdies', ev.kart);
    },
    ramp: function (ev) { kfx('ramp', ev.kart); },
    hop: function (ev) { if (isListener(ev.kart) && gap('hop' + ev.kart.idx, 0.2)) kfx('hop', ev.kart, null, 0.6); },
    bonk: function (ev) {
      var a = ev.a, b = ev.b; if (!a || !b) return;
      var key = 'bonk' + Math.min(a.idx, b.idx) + '-' + Math.max(a.idx, b.idx);
      var mine = isListener(a) || isListener(b);               /* rival-on-rival bonks: quieter and sparser */
      if (!(num(ev.speed, 5) >= 3)) return;                     /* gentle nudges in the pack are silent */
      if (!gap(key, mine ? 0.35 : 0.5) || !gap(mine ? 'bonkMine' : 'bonkAll', mine ? 0.15 : 0.3)) return;
      var pa = placeKart(a), pb = placeKart(b), near = (!pb || (pa && pa.vol >= pb.vol)) ? a : b;
      kfx('bonk', near, { speed: ev.speed, mass: Math.max(num(a.mass, 1), num(b.mass, 1)) }, mine ? 1 : 0.5);
    },
    wall: function (ev) { if (gap('wall' + ev.kart.idx, 0.25) && gap('wallAll', 0.06)) kfx('wall', ev.kart, { speed: ev.speed }); },
    boost: function (ev) {
      var k = ev.kart, s = ev.source;
      if (s === 'zoomy') return;                                   /* zoomyStart has it */
      if (s === 'soda') kfx('sodaRocket', k, { duration: ev.duration });
      else if (s === 'drift') kfx('driftBoost', k, { stage: k.drift ? k.drift.stage : 1 }, 0.9);
      else kfx('boostPad', k);
    },
    drift: function (ev) {
      if (!isListener(ev.kart)) return;
      if (ev.phase === 'start') kfx('driftStart', ev.kart, null, 0.6);
      else if (ev.phase === 'stage') kfx('driftStage', ev.kart, { stage: ev.stage });
    },
    rescue: function (ev) { kfx(ev.phase === 'start' ? 'rescueStart' : 'rescueEnd', ev.kart); },
    wrongWay: function (ev) { if (ev.on && isListener(ev.kart) && gap('ww' + ev.kart.idx, 3)) kfx('wrongWay', ev.kart); },
    horn: function (ev) {
      var k = ev.kart; if (!k || !gap('horn' + k.idx, 0.15)) return;
      hornAt[k.idx] = now();
      var p = placeKart(k); if (!p) return;
      playHorn(k, { vol: p.vol, pan: p.pan });
    },
    hazard: function (ev) {
      var k = ev.kart, kind = ev.kind || (ev.entity && ev.entity.type) || '';
      if (/geyser/i.test(kind)) { if (gap('gey' + (k ? k.idx : 'x'), 0.4)) kfx('geyser', k); }
      else if (POPS[kind]) { if (gap('gey' + (k ? k.idx : 'x'), 0.4)) kfx(POPS[kind], k); }
      else if (gap('haz' + (k ? k.idx : 'x'), 0.3)) kfx('hazard', k, null, 0.7);
    },
    say: function (ev) {
      var k = ev.kart; if (!k) return;
      if (hornAt[k.idx] != null && now() - hornAt[k.idx] < 0.3) return;   /* the horn already spoke */
      var evs = ev.race && ev.race.events;                                /* render may bubble before our horn handler runs */
      if (evs) for (var i = 0; i < evs.length; i++) if (evs[i].type === 'horn' && evs[i].kart === k) return;
      var txt = String(ev.text || '');
      voiceFor(k, moodOf(txt), txt.replace(/[^a-z]/gi, '').length > 5 ? 2 : 1, 0.9);
    },
    /* keys emit 'menu' even while racing (arrows = up/down/...), so only mute
     * clicks here; the UI plays menuMove / menuOk / menuBack itself */
    menu: function (ev) { if (ev.action === 'mute' && !A.muted) A.sfx('click'); }
  };
  var POPS = { bubbles: 'bubbleUp', boing: 'boing', ufo: 'rescueStart' };      /* harmless gag pops -> sound */
  var GAME_EVENTS = { menu: 1, state: 1, pause: 1, raceSetup: 1, raceTeardown: 1 };
  SR.events.on('*', function (ev, type) {
    if (!ctx || !ev) return;
    var g = SR.game;
    if (g && g.warping) return;
    if (!GAME_EVENTS[type] && g && ev.race !== g.race) return;
    var f = H[type];
    if (!f) return;
    try { f(ev); } catch (e) { report(type + ': ' + (e && e.message)); }
  });

  /* ------------------------------------------------------------ music: tunes */
  /* A song: {name, key, scale, bpm, swing8 (0..0.7 delay of off-eighths, in
   * 16ths), lead/bass/pad instrument ids, bassPattern (8 tokens per bar,
   * '|' separates per-bar variants cycled: R root, 3 third, 5 fifth, 8 octave,
   * - tie, . rest), padStyle sustain|stab|chick, drums {k s h o blk drop sh
   * cl tom: 16-char strings, x hit, X accent}, fill (drums for the last bar of
   * every 8), extra (final-lap percussion layer), sections {name: {lead:
   * '8 eighth tokens per bar, bars split by |', chords: '1 or 2 chords per
   * bar, bars split by |'}}, order [section names]}.
   * Lead tokens: note names (C5, F#4, Bb5), '-' hold, '.' rest. All of it
   * composed for Snack Rally. */
  var FILL = { k: 'x.......x.x.....', s: '....x...x.x.xxxx', h: 'x.x.x.x.........' };
  var SONGS = A.SONGS = {
    grove: {
      name: 'Orange Grove Breeze', key: 'G', scale: 'major', bpm: 116, swing8: 0.22,
      lead: 'pluck', bass: 'round', pad: 'soft', padStyle: 'sustain',
      bassPattern: 'R . 5 . R . 5 3|R . 5 . 8 . 5 .',
      drums: { k: 'x......x..x.....', s: '....x.......x...', h: '..x...x...x...x.' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', cl: '....x.......x...', tom: '.............x.x' },
      sections: {
        A: { chords: 'G|Bm|C|D', lead: 'D5 . B4 D5 G5 - F#5 G5|A5 - F#5 - D5 - . .|E5 . C5 E5 G5 - F#5 E5|D5 - - - . . A4 B4' },
        A2: { chords: 'G|Bm|Am D|G', lead: 'D5 . B4 D5 G5 - A5 B5|A5 - F#5 - D5 - E5 F#5|E5 - C5 A4 D5 - F#5 E5|G5 - - - D5 . B4 .' },
        B: { chords: 'Em|C|G|D', lead: 'B5 - - A5 G5 - E5 -|G5 - - F#5 E5 - C5 -|D5 - G5 - B5 - A5 G5|A5 - - - F#5 - D5 .' },
        B2: { chords: 'Em|C|Am|D', lead: 'B5 - - A5 G5 - B5 -|C6 - B5 - A5 - G5 -|A5 - E5 - C5 - E5 F#5|D5 - - - . . . .' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    lagoon: {
      name: 'Hot Spring Hop', key: 'F', scale: 'major', bpm: 124, swing8: 0,
      lead: 'bloop', bass: 'bouncy', pad: 'stab', padStyle: 'stab',
      bassPattern: 'R . 8 R . R 8 .|R . 8 R . 5 3 .',
      drums: { k: 'x.....x...x.....', s: '....x.......x...', h: '..x...x...x...x.', drop: '.......x.......x' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', tom: 'x..x..x.x..x..x.' },
      sections: {
        A: { chords: 'F|Dm|Bb|C', lead: 'F5 . F5 G5 . A5 . F5|D5 . . F5 . E5 D5 .|Bb4 . D5 F5 . G5 . F5|E5 - - . C5 . . .' },
        A2: { chords: 'F|Am|Bb C|F', lead: 'F5 . F5 G5 . A5 . C6|A5 . G5 . E5 . C5 .|D5 . F5 . E5 . G5 .|F5 - - . . . . .' },
        B: { chords: 'Dm|Bb|F|C', lead: 'A5 . A5 . D6 . A5 .|Bb5 . A5 . G5 . F5 .|A5 . G5 . F5 . C5 .|G5 - - - E5 . C5 .' },
        B2: { chords: 'Gm|C|Am Dm|Gm C', lead: 'Bb5 . A5 Bb5 . G5 . D5|E5 . G5 . C6 - . .|C6 . A5 . F5 . D5 .|G5 . Bb5 . E5 - - .' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    canyon: {
      name: 'Mesa Shuffle', key: 'D', scale: 'mixolydian', bpm: 136, swing8: 0.6,
      lead: 'twang', bass: 'twangbass', pad: 'chick', padStyle: 'chick',
      bassPattern: 'R . . . 5 . . .|R . . . 5 . 3 .',
      drums: { k: 'x.......x.......', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.', blk: 'x.....x.....x...' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', cl: '....x.......x...' },
      sections: {
        A: { chords: 'D|C|G|D', lead: 'A4 - D5 - F#5 - E5 D5|C5 - E5 - G5 - E5 C5|D5 - B4 - G4 - B4 D5|A4 - - - . . D5 E5' },
        A2: { chords: 'D|C|Am|D', lead: 'F#5 - A5 - F#5 - E5 D5|E5 - G5 - E5 - C5 D5|E5 - C5 - A4 - C5 E5|D5 - - - . . . .' },
        B: { chords: 'G|G|D|D', lead: 'B5 - - A5 G5 - D5 -|B4 D5 G5 - A5 G5 F#5 -|A5 - - G5 F#5 - D5 -|E5 F#5 E5 D5 C5 - A4 -' },
        B2: { chords: 'C|G|Em|Am', lead: 'G5 - - E5 C5 - E5 G5|D6 - - B5 G5 - B5 D6|E5 - G5 - B5 - G5 E5|A5 - - - C5 - E5 G5' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    tank: {
      name: 'Bubble Lullaby', key: 'Eb', scale: 'major', bpm: 108, swing8: 0.3,
      lead: 'glass', bass: 'round', pad: 'soft', padStyle: 'sustain',
      bassPattern: 'R . . 5 . . 8 .|R . . 5 . 3 5 .',
      drums: { k: 'x.........x.....', s: '....x.......x...', h: '..x...x...x...x.', drop: '...x......x....x' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', drop: 'x..x..x.x..x..x.' },
      sections: {
        A: { chords: 'Eb|Cm|Ab|Bb', lead: 'G5 - Bb5 - Eb6 - D6 Bb5|C6 - G5 - Eb5 - . G5|Ab5 - C6 - Bb5 - Ab5 G5|F5 - - - . . Eb5 F5' },
        A2: { chords: 'Eb|Gm|Ab Bb|Eb', lead: 'G5 - Bb5 - Eb6 - F6 G6|F6 - D6 - Bb5 - . .|C6 - Ab5 - D6 - Bb5 -|Eb6 - - - . . . .' },
        B: { chords: 'Cm|Ab|Fm|Bb', lead: 'Eb5 G5 C6 - Bb5 - G5 -|Ab5 - - G5 F5 - Eb5 -|F5 Ab5 C6 - Ab5 - F5 -|D5 - F5 - Bb5 - - .' },
        B2: { chords: 'Ab|Bb|Gm Cm|Fm Bb', lead: 'C6 - Ab5 - Eb5 - Ab5 C6|D6 - Bb5 - F5 - Bb5 D6|D6 - Bb5 - C6 - G5 -|Ab5 - F5 - D5 - F5 -' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    jungle: {
      name: 'Monkey Marimba', key: 'A', scale: 'minor', bpm: 130, swing8: 0.12,
      lead: 'marimba', bass: 'bouncy', pad: 'chick', padStyle: 'chick',
      bassPattern: 'R . R 5 . 5 8 .|R . R 5 . 3 5 .',
      drums: { k: 'x..x....x..x....', tom: '..x...x...x.x.x.', blk: 'x.x..x.x..x.x..x', s: '............x...' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', cl: '....x.......x...' },
      sections: {
        A: { chords: 'Am|Am|F|G', lead: 'A4 . C5 E5 . E5 D5 C5|A4 . C5 E5 . G5 E5 .|F5 . E5 C5 . A4 C5 F5|G5 . D5 . B4 . D5 .' },
        A2: { chords: 'Am|C|F G|Am', lead: 'A4 . C5 E5 . A5 G5 E5|G5 . E5 G5 . C6 G5 .|A5 . F5 . B5 . G5 .|A5 - - . A4 . . .' },
        B: { chords: 'C|G|Dm|Am', lead: 'E5 . G5 . C6 . B5 G5|B5 . G5 . D5 . G5 .|F5 . A5 . D6 . C6 A5|C6 . A5 . E5 . . .' },
        B2: { chords: 'F|C|Dm|Em', lead: 'A5 . C6 A5 . F5 . C5|G5 . C6 G5 . E5 . C5|F5 . A5 F5 . D5 . F5|E5 . G5 . B5 . G5 E5' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    moon: {
      name: 'Gouda Gravity', key: 'E', scale: 'dorian', bpm: 118, swing8: 0,
      lead: 'theremin', bass: 'round', pad: 'soft', padStyle: 'sustain',
      bassPattern: 'R . R . 5 . 8 .|R . R . 8 5 3 .',
      drums: { k: 'x...x...x...x...', s: '....x.......x...', o: '..x...x...x...x.', blk: '......x.......x.' }, fill: FILL,
      extra: { sh: 'xxxxxxxxxxxxxxxx', cl: '....x.......x...' },
      sections: {
        A: { chords: 'Em|A|Em|D', lead: 'E5 - - - B5 - A5 -|C#6 - - - A5 - - -|B5 - - - G5 - E5 -|F#5 - - - D5 - . .' },
        A2: { chords: 'Em|A|G D|Em', lead: 'E5 - - - B5 - D6 -|E6 - - - C#6 - A5 -|B5 - G5 - A5 - F#5 -|E5 - - - . . . .' },
        B: { chords: 'G|D|A|Bm', lead: 'G5 - B5 - D6 - - B5|A5 - F#5 - D5 - - .|C#6 - E6 - C#6 - A5 -|B5 - - - F#5 - D5 -' },
        B2: { chords: 'G|A|Bm|F#m', lead: 'D6 - - B5 G5 - B5 -|C#6 - - A5 E5 - A5 -|D6 - C#6 - B5 - F#5 -|A5 - - - F#5 - - .' }
      },
      order: ['A', 'A2', 'B', 'B2', 'A', 'A2']
    },
    menu: {
      name: 'Lunchbox Lounge', key: 'C', scale: 'major', bpm: 100, swing8: 0.18,
      lead: 'toy', bass: 'round', pad: 'soft', padStyle: 'sustain',
      bassPattern: 'R . . 5 R . . .|R . . 5 8 . 5 .',
      drums: { k: 'x.........x.....', s: '....x.......x...', h: '..x...x...x...x.' }, fill: FILL,
      sections: {
        A: { chords: 'C|Am|F|G', lead: 'E5 . G5 . C6 - B5 A5|A5 - E5 - C5 - . .|F5 . A5 . C6 - A5 G5|G5 - - - D5 . . .' },
        A2: { chords: 'C|Em|F G|C', lead: 'E5 . G5 . C6 - D6 E6|D6 - B5 - G5 - E5 .|F5 . A5 . B5 . D6 .|C6 - - - . . . .' },
        B: { chords: 'F|G|Em Am|Dm G', lead: 'A5 - G5 - F5 - C5 -|B4 - D5 - G5 - - .|G5 - E5 - A5 - E5 -|F5 - D5 - G5 - B5 -' }
      },
      order: ['A', 'A2', 'B', 'A2']
    },
    results: {
      name: 'Everybody Gets a Cheer', key: 'Bb', scale: 'major', bpm: 120, swing8: 0.1,
      lead: 'brass', bass: 'round', pad: 'soft', padStyle: 'sustain',
      bassPattern: 'R . 5 . R . 5 .',
      drums: { k: 'x...x...x...x...', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' }, fill: FILL,
      sections: {
        A: { chords: 'Bb|Eb|F|Bb', lead: 'F5 . D5 F5 Bb5 - - .|G5 . Eb5 G5 Bb5 - - .|A5 . F5 A5 C6 - Bb5 A5|Bb5 - - - . . . .' },
        A2: { chords: 'Gm|Eb|F|Bb', lead: 'G5 . Bb5 . D6 - C6 Bb5|C6 - Bb5 - G5 - Eb5 .|F5 - A5 - C6 - A5 -|Bb5 - - - D6 - - .' }
      },
      order: ['A', 'A2', 'A', 'A2']
    }
  };
  SONGS.podium = (function () { var p = {}, k; for (k in SONGS.results) p[k] = SONGS.results[k]; p.name = 'Podium Wiggle'; p.bpm = 128; p.lead = 'pluck'; return p; })();
  /* the results sting (played once, then the results loop) */
  A.STING = { key: 'Bb', scale: 'major', notes: [[0, 'Bb4', 0.1], [0.1, 'D5', 0.1], [0.2, 'F5', 0.1], [0.3, 'Bb5', 0.5]], chord: ['Bb4', 'D5', 'F5'], chordAt: 0.3 };

  var SCALES = A.SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };
  var PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function pcOf(name) { var m = /^([A-G])([#b]?)/.exec(name); if (!m) return NaN; return (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12; }
  function noteToMidi(tok) {
    var m = /^([A-G])([#b]?)(-?\d)$/.exec(tok);
    if (!m) return NaN;
    return (parseInt(m[3], 10) + 1) * 12 + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }
  var QUAL = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus2: [0, 2, 7], sus4: [0, 5, 7], '6': [0, 4, 7, 9] };
  function parseChord(tok) {
    var m = /^([A-G][#b]?)(.*)$/.exec(tok);
    if (!m || !QUAL[m[2]]) throw new Error('bad chord ' + tok);
    var root = pcOf(m[1]);
    return { name: tok, root: root, iv: QUAL[m[2]], pcs: QUAL[m[2]].map(function (i) { return (root + i) % 12; }) };
  }
  function scalePcs(key, scale) { var r = pcOf(key); return SCALES[scale].map(function (i) { return (r + i) % 12; }); }
  A.noteToMidi = noteToMidi; A.parseChord = parseChord; A.scalePcs = scalePcs; A.pcOf = pcOf;

  /* compileSong(def) -> {def, bars, eighths, lead[e] {midi,len}|null, bass[e], pad[], chords[e], drums...} */
  function compileSong(def) {
    var leadT = [], chordT = [], bars = 0, secBars = [];
    def.order.forEach(function (sn) {
      var sec = def.sections[sn];
      if (!sec) throw new Error('missing section ' + sn);
      var lb = sec.lead.split('|'), cb = sec.chords.split('|');
      if (lb.length !== cb.length) throw new Error(sn + ': lead and chords bar counts differ');
      for (var b = 0; b < lb.length; b++) {
        var toks = lb[b].trim().split(/\s+/), ch = cb[b].trim().split(/\s+/);
        if (toks.length !== 8) throw new Error(sn + ' bar ' + (b + 1) + ': ' + toks.length + ' eighths, want 8');
        if (ch.length < 1 || ch.length > 2) throw new Error(sn + ' bar ' + (b + 1) + ': 1 or 2 chords');
        for (var e = 0; e < 8; e++) { leadT.push(toks[e]); chordT.push(parseChord(ch.length === 1 ? ch[0] : ch[e < 4 ? 0 : 1])); }
        secBars.push(sn); bars++;
      }
    });
    var n = leadT.length, lead = new Array(n), bass = new Array(n), pad = new Array(n), i, len;
    for (i = 0; i < n; i++) {
      lead[i] = null;
      var tk = leadT[i];
      if (tk !== '-' && tk !== '.') {
        var mm = noteToMidi(tk); if (!isFinite(mm)) throw new Error('bad note ' + tk);
        len = 1; while (i + len < n && leadT[i + len] === '-') len++;
        lead[i] = { midi: mm, len: len };
      }
    }
    var pats = def.bassPattern.split('|').map(function (p) { var t = p.trim().split(/\s+/); if (t.length !== 8) throw new Error('bass pattern needs 8 tokens'); return t; });
    for (i = 0; i < n; i++) {
      bass[i] = null;
      var pt = pats[Math.floor(i / 8) % pats.length], tok = pt[i % 8], c = chordT[i];
      if (tok === '-' || tok === '.') continue;
      var root = 36 + c.root; if (root < 40) root += 12;
      var m2 = tok === 'R' ? root : tok === '5' ? root + 7 : tok === '3' ? root + c.iv[1] : tok === '8' ? root + 12 : NaN;
      if (!isFinite(m2)) throw new Error('bad bass token ' + tok);
      len = 1; while (len < 4 && pt[(i + len) % 8] === '-' && (i + len) % 8 !== 0) len++;
      bass[i] = { midi: m2, len: len };
    }
    /* pad: chord segments (a new segment where the chord changes or a bar starts) */
    for (i = 0; i < n; i++) {
      pad[i] = null;
      if (i % 8 === 0 || chordT[i].name !== chordT[i - 1].name) {
        len = 1; while (i + len < n && (i + len) % 8 !== 0 && chordT[i + len].name === chordT[i].name) len++;
        pad[i] = { chord: chordT[i], len: len, midis: voicing(chordT[i]) };
      }
    }
    return { def: def, bars: bars, eighths: n, lead: lead, bass: bass, pad: pad, chords: chordT, secBars: secBars };
  }
  /* close voicing of the first three chord tones inside G3..F#4 (midi 55..66) */
  function voicing(c) { return c.pcs.slice(0, 3).map(function (pc) { return 55 + (pc - 7 + 12) % 12; }).sort(function (a, b) { return a - b; }); }
  A.compileSong = compileSong;
  var compiled = {};
  function getSong(id) {
    if (!SONGS[id]) id = songFallback(id);
    if (!compiled[id]) compiled[id] = compileSong(SONGS[id]);
    return { id: id, c: compiled[id] };
  }
  function songFallback(id) {
    var tr = SR.TRACK_IDS || ['grove'];
    if (!id) return 'menu';
    return tr[SR.hashString ? SR.hashString(String(id)) % tr.length : 0];
  }
  A.registerSong = function (id, def) { SONGS[id] = def; delete compiled[id]; return def; };

  /* ------------------------------------------------------------ music: instruments */
  var INST = {
    pluck: function (v, t, f, d) {
      tone(v, { t: t, type: 'triangle', hz: f, a: 0.004, d: d + 0.15, peak: 0.32, filter: { hz: 3200 } });
      tone(v, { t: t, type: 'square', hz: f, a: 0.003, d: Math.min(0.12, d), peak: 0.06, filter: { hz: 2400 } });
    },
    bloop: function (v, t, f, d) {          /* watery: pitch drops into the note, gentle wobble */
      tone(v, { t: t, type: 'sine', hz: f * 1.4, glide: [[0.035, f]], a: 0.006, hold: d * 0.3, d: d * 0.6 + 0.1, peak: 0.36, vib: { rate: 6, depth: f * 0.006 } });
      tone(v, { t: t, type: 'triangle', hz: f * 2, a: 0.004, d: 0.08, peak: 0.07 });
    },
    twang: function (v, t, f, d) {          /* twangy: slides up a tone into the note, bright pluck */
      tone(v, { t: t, type: 'sawtooth', hz: f * 0.891, glide: [[0.05, f]], a: 0.003, hold: d * 0.2, d: d * 0.7 + 0.1, peak: 0.2, filter: { hz: 2600, q: 3, glide: [[d + 0.1, 900]] } });
      tone(v, { t: t, type: 'square', hz: f, a: 0.003, d: 0.06, peak: 0.05, filter: { hz: 3000 } });
    },
    glass: function (v, t, f, d) {          /* glass harp under water: soft bells with a slow shimmer */
      tone(v, { t: t, type: 'sine', hz: f, a: 0.012, hold: d * 0.3, d: d * 0.7 + 0.35, peak: 0.3, vib: { rate: 4.5, depth: f * 0.004 } });
      tone(v, { t: t, type: 'sine', hz: f * 3, a: 0.003, d: 0.22, peak: 0.07 });
    },
    marimba: function (v, t, f, d) {        /* wooden bar: a knock and a short round note */
      tone(v, { t: t, type: 'sine', hz: f, a: 0.002, d: 0.28, peak: 0.42 });
      tone(v, { t: t, type: 'sine', hz: f * 4, a: 0.001, d: 0.05, peak: 0.16 });
      tone(v, { t: t, type: 'triangle', hz: f * 0.5, a: 0.002, d: 0.12, peak: 0.1 });
    },
    theremin: function (v, t, f, d) {       /* wobbly science-fiction whistle, slides into every note */
      tone(v, { t: t, type: 'sine', hz: f * 0.94, glide: [[0.09, f]], a: 0.04, hold: d * 0.7, d: d * 0.3 + 0.12, peak: 0.3, vib: { rate: 6, depth: f * 0.014 } });
      tone(v, { t: t, type: 'triangle', hz: f * 0.94, glide: [[0.09, f]], a: 0.05, hold: d * 0.6, d: d * 0.3, peak: 0.06 });
    },
    toy: function (v, t, f, d) {            /* music-box toy piano */
      tone(v, { t: t, type: 'square', hz: f, a: 0.003, d: d * 0.8 + 0.1, peak: 0.12, filter: { hz: 1800 } });
      tone(v, { t: t, type: 'sine', hz: f * 2, a: 0.002, d: d * 0.6 + 0.1, peak: 0.16 });
    },
    brass: function (v, t, f, d) {
      [-6, 6].forEach(function (dt) { tone(v, { t: t, type: 'sawtooth', hz: f, detune: dt, a: 0.03, hold: d * 0.7, d: 0.15, peak: 0.13, filter: { hz: 700, q: 1, glide: [[0.05, 2600]] } }); });
    },
    round: function (v, t, f, d) { tone(v, { t: t, type: 'triangle', hz: f, a: 0.006, hold: d * 0.5, d: d * 0.5 + 0.06, peak: 0.5, filter: { hz: 700 } }); },
    bouncy: function (v, t, f, d) { tone(v, { t: t, type: 'sine', hz: f, glide: [[0.02, f]], a: 0.004, d: Math.min(d, 0.3) + 0.05, peak: 0.55 }); tone(v, { t: t, type: 'triangle', hz: f * 2, a: 0.003, d: 0.06, peak: 0.12 }); },
    twangbass: function (v, t, f, d) { tone(v, { t: t, type: 'sawtooth', hz: f, a: 0.004, d: d * 0.8 + 0.08, peak: 0.32, filter: { hz: 900, q: 4, glide: [[0.15, 300]] } }); },
    soft: function (v, t, f, d) { [-7, 7].forEach(function (dt) { tone(v, { t: t, type: 'triangle', hz: f, detune: dt, a: 0.12, hold: Math.max(0, d - 0.25), d: 0.3, peak: 0.07 }); }); },
    stab: function (v, t, f) { tone(v, { t: t, type: 'square', hz: f, a: 0.004, d: 0.12, peak: 0.06, filter: { hz: 1500 } }); },
    chick: function (v, t, f) { tone(v, { t: t, type: 'triangle', hz: f * 2, a: 0.003, d: 0.09, peak: 0.1 }); }
  };
  var DRUM = {
    k: function (v, t, a) { tone(v, { t: t, type: 'sine', hz: 150, glide: [[0.12, 45]], a: 0.002, d: 0.2, peak: 0.75 * a }); },
    s: function (v, t, a) { tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 1900, q: 0.8 }, a: 0.002, d: 0.13, peak: 0.4 * a }); tone(v, { t: t, type: 'triangle', hz: 190, glide: [[0.06, 150]], a: 0.002, d: 0.07, peak: 0.3 * a }); },
    h: function (v, t, a) { tone(v, { t: t, src: 'noise', filter: { type: 'highpass', hz: 7500 }, a: 0.001, d: 0.035, peak: 0.16 * a }); },
    o: function (v, t, a) { tone(v, { t: t, src: 'noise', filter: { type: 'highpass', hz: 6500 }, a: 0.002, d: 0.18, peak: 0.14 * a }); },
    blk: function (v, t, a) { tone(v, { t: t, type: 'sine', hz: 1050, a: 0.001, d: 0.05, peak: 0.25 * a }); tone(v, { t: t, type: 'triangle', hz: 1680, a: 0.001, d: 0.02, peak: 0.1 * a }); },
    drop: function (v, t, a) { tone(v, { t: t, type: 'sine', hz: 700, glide: [[0.06, 1600]], a: 0.002, d: 0.08, peak: 0.25 * a }); },
    sh: function (v, t, a) { tone(v, { t: t, src: 'noise', filter: { type: 'bandpass', hz: 6000, q: 1.5 }, a: 0.004, d: 0.045, peak: 0.1 * a }); },
    cl: function (v, t, a) { for (var i = 0; i < 3; i++) tone(v, { t: t + i * 0.011, src: 'noise', filter: { type: 'bandpass', hz: 1300, q: 1.2 }, a: 0.001, d: i === 2 ? 0.1 : 0.012, peak: 0.28 * a }); },
    tom: function (v, t, a) { tone(v, { t: t, type: 'sine', hz: 210, glide: [[0.15, 120]], a: 0.002, d: 0.18, peak: 0.35 * a }); }
  };
  A.INSTRUMENTS = INST; A.DRUMS = DRUM; A.drumCount = {};
  A.noteLog = [];                                   /* last melody/bass/pad notes {part, midi, t} (tests) */
  function logNote(part, midi, t, song) { A.noteLog.push({ part: part, midi: midi, t: t, song: song }); if (A.noteLog.length > 4000) A.noteLog.shift(); }
  function playNote(inst, part, midi, t, dur, dest, songId) {
    var v = newVoice('music:' + part, 'music', t, { dest: dest });
    if (!v) return;
    INST[inst](v, t, midiHz(midi), dur);
    logNote(part, midi, t, songId);
  }

  /* ------------------------------------------------------------ music: sequencer */
  function startSong(id, opts) {
    opts = opts || {};
    var s = getSong(id);
    stopSong(0.35);
    var g = ctx.createGain(); g.gain.value = 1; g.connect(mix.bus.music);
    seq = { id: s.id, req: id, song: s.c, gain: g, step: 0, next: now() + num(opts.delay, 0.08), final: false };
    A.songId = s.id;
  }
  function stopSong(fade) {
    if (!seq) return;
    var g = seq.gain, t = now();
    g.gain.cancelScheduledValues(t); setAt(g.gain, g.gain.value, t); linTo(g.gain, 0, t + fade);
    voices.push({ name: 'songfade', bus: 'x', nodes: [g], out: null, t0: t, end: t + fade + LOOKAHEAD + 3, peak: 0, vol: 0 });
    seq = null; A.songId = null;
  }
  A.music = function (id, opts) {
    opts = opts || {};
    A.songWanted = id || null; wantOpts = opts;
    if (!ctx) return;
    explicitAt = now();
    try {
      pending = null;
      if (!id) { stopSong(0.5); return; }
      var r = opts.race;
      if (r && r.phase === 'countdown' && !opts.now) { stopSong(0.6); pending = { id: id, race: r, opts: opts }; return; }
      if (seq && seq.req === id && !opts.restart && !r) return;           /* already playing */
      startSong(id, opts);
    } catch (e) { report('music: ' + e.message); }
  };
  function stepTime(s, d) {
    var bpm = d.bpm * (s.final ? 1.05 : 1), st = 60 / bpm / 4;
    return st;
  }
  function scheduleStep(s, t) {
    var c = s.song, d = c.def, step = s.step, st = stepTime(s, d);
    var inBar = step % 16, bar = Math.floor(step / 16) % c.bars, e = Math.floor(step / 2) % c.eighths;
    var sw = (inBar % 4 === 2) ? num(d.swing8, 0) * st : 0, tt = t + sw, ed = st * 2;
    if (step % 2 === 0) {
      var ln = c.lead[e]; if (ln) playNote(d.lead, 'lead', ln.midi, tt, ln.len * ed * 0.92, s.gain, s.id);
      var bn = c.bass[e]; if (bn) playNote(d.bass, 'bass', bn.midi, tt, bn.len * ed * 0.9, s.gain, s.id);
      var pn = c.pad[e];
      if (pn) {
        var style = d.padStyle || 'sustain';
        if (style === 'sustain') pn.midis.forEach(function (m) { playNote(d.pad, 'pad', m, tt, pn.len * ed, s.gain, s.id); });
      }
    }
    /* stab / chick pads hit inside the current chord segment */
    var seg = null;
    for (var b = e; b >= 0 && !seg; b--) seg = c.pad[b];
    if (seg && d.padStyle === 'stab' && inBar % 4 === 2) seg.midis.forEach(function (m) { playNote(d.pad, 'pad', m, tt, 0.1, s.gain, s.id); });
    if (seg && d.padStyle === 'chick' && (inBar === 4 || inBar === 12)) seg.midis.forEach(function (m) { playNote(d.pad, 'pad', m, tt, 0.1, s.gain, s.id); });
    var dr = (bar % 8 === 7 && d.fill) ? d.fill : d.drums, k;
    for (k in dr) hitDrum(k, dr[k], inBar, tt, s);
    if (s.final && d.extra) for (k in d.extra) hitDrum(k, d.extra[k], inBar, tt, s);
  }
  function hitDrum(k, pat, inBar, t, s) {
    var ch = pat.charAt(inBar);
    if (ch !== 'x' && ch !== 'X') return;
    var v = newVoice('music:drum', 'music', t, { dest: s.gain });
    if (v && DRUM[k]) { DRUM[k](v, t, ch === 'X' ? 1 : 0.85); A.drumCount[k] = (A.drumCount[k] || 0) + 1; }
  }
  function runSeq() {
    if (!seq) return;
    var t = now();
    if (seq.next < t) seq.next = t + 0.02;              /* stalled (tab hidden / slow frame): never schedule in the past */
    var guard = 0;
    while (seq.next < t + LOOKAHEAD && guard++ < 64) {
      scheduleStep(seq, seq.next);
      seq.next += stepTime(seq, seq.song.def);
      seq.step = (seq.step + 1) % (seq.song.bars * 16);
    }
  }
  function playSting() {
    var st = A.STING, t = now() + 0.05, g = mix.bus.music;
    st.notes.forEach(function (n) { playNote('brass', 'sting', noteToMidi(n[1]), t + n[0], n[2], g, 'sting'); });
    st.chord.forEach(function (n) { playNote('soft', 'sting', noteToMidi(n), t + st.chordAt, 1.1, g, 'sting'); });
    note('sting');
  }

  /* ------------------------------------------------------------ engines, rivals, bees */
  function noiseSrc(nodes) { var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; nodes.push(s); s.start(now(), Math.random() * 1.5); return s; }
  function oscSrc(nodes, type, f) { var o = ctx.createOscillator(); o.type = type; o.frequency.value = f; nodes.push(o); o.start(now()); return o; }
  function gainN(nodes, v) { var g = ctx.createGain(); g.gain.value = v; nodes.push(g); return g; }
  function filt(nodes, type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; nodes.push(b); return b; }
  function outChain(nodes) {
    var out = gainN(nodes, 0), pan = null;
    if (panOK) { pan = ctx.createStereoPanner(); nodes.push(pan); out.connect(pan); pan.connect(mix.bus.engine); } else out.connect(mix.bus.engine);
    return { out: out, pan: pan };
  }
  function makeEngine(kart) {
    var n = [], e = { kart: kart, nodes: n };
    var oc = outChain(n); e.out = oc.out; e.pan = oc.pan;
    e.a = oscSrc(n, 'sawtooth', 80); e.b = oscSrc(n, 'square', 40);
    var ma = gainN(n, 0.5), mb = gainN(n, 0.3);
    e.lp = filt(n, 'lowpass', 700, 2);
    e.putt = gainN(n, 0.75);
    e.lfo = oscSrc(n, 'sine', 8); var lg = gainN(n, 0.25); e.lfo.connect(lg); lg.connect(e.putt.gain);
    e.a.connect(ma); e.b.connect(mb); ma.connect(e.lp); mb.connect(e.lp); e.lp.connect(e.putt); e.putt.connect(e.out);
    var ns = noiseSrc(n);
    e.gritF = filt(n, 'bandpass', 1500, 1); e.grit = gainN(n, 0); ns.connect(e.gritF); e.gritF.connect(e.grit); e.grit.connect(e.out);
    e.rustF = filt(n, 'lowpass', 800, 0.7); e.rust = gainN(n, 0); ns.connect(e.rustF); e.rustF.connect(e.rust); e.rust.connect(e.out);
    e.splF = filt(n, 'bandpass', 550, 1.5); e.spl = gainN(n, 0); ns.connect(e.splF); e.splF.connect(e.spl); e.spl.connect(e.out);
    e.scrF = filt(n, 'bandpass', 2600, 9); e.scr = gainN(n, 0); ns.connect(e.scrF); e.scrF.connect(e.scr); e.scr.connect(e.out);
    var r = kart.racer && kart.racer.voice;
    e.pitch = Math.pow(clamp(num(r && r.pitch, 1), 0.4, 2.5), 0.3);
    return e;
  }
  function makeRival() {
    var n = [], e = { nodes: n, kart: null };
    var oc = outChain(n); e.out = oc.out; e.pan = oc.pan;
    e.a = oscSrc(n, 'sawtooth', 90); e.b = oscSrc(n, 'triangle', 180);
    e.lp = filt(n, 'lowpass', 900, 1.5); var ga = gainN(n, 0.5), gb = gainN(n, 0.4);
    e.a.connect(ga); e.b.connect(gb); ga.connect(e.lp); gb.connect(e.lp); e.lp.connect(e.out);
    return e;
  }
  function makeBees() {
    var n = [], e = { nodes: n };
    var oc = outChain(n); e.out = oc.out; e.pan = oc.pan;
    e.bp = filt(n, 'bandpass', 1000, 1.4);
    e.oscs = [212, 224, 237].map(function (f, i) {
      var o = oscSrc(n, 'sawtooth', f), l = oscSrc(n, 'sine', 9 + i * 2.3), lg = gainN(n, 14 + i * 3);
      l.connect(lg); lg.connect(o.frequency);
      var g = gainN(n, 0.3); o.connect(g); g.connect(e.bp); return o;
    });
    e.bp.connect(e.out);
    return e;
  }
  function dropPersistent(e, fade) {
    if (!e) return;
    var t = now();
    try { toward(e.out.gain, 0, fade / 3); } catch (x) { /* ignore */ }
    for (var i = 0; i < e.nodes.length; i++) { var nd = e.nodes[i]; if (nd.stop) { try { nd.stop(t + fade + 0.05); } catch (x) { /* ignore */ } } }
    voices.push({ name: 'drop', bus: 'x', nodes: e.nodes, out: null, t0: t, end: t + fade + 0.1, peak: 0, vol: 0 });
  }
  function teardownEngines() {
    for (var k in engines) dropPersistent(engines[k], 0.25);
    engines = {};
    if (rivals) rivals.forEach(function (r) { dropPersistent(r, 0.25); });
    rivals = null;
    dropPersistent(bees, 0.25); bees = null;
  }
  A._teardown = teardownEngines;

  function updateEngines(g) {
    var race = g.race, L = listeners(), t = now(), i, k;
    var quiet = g.paused || A.muted || !race;
    var stateMul = g.state === 'results' ? 0.55 : 1;
    var two = L.length > 1;
    /* human motors */
    var seen = {};
    for (i = 0; i < L.length; i++) {
      k = L[i]; seen[k.idx] = true;
      var e = engines[k.idx] || (engines[k.idx] = makeEngine(k));
      var top = Math.max(1, num(k.top, 20)), r = clamp(num(k.speed, 0) / top, 0, 1.5);
      var gas = k.input && k.input.gas ? clamp(+k.input.gas, 0, 1) : 0;
      var fx = k.fx || {}, boost = fx.boost > 0, air = k.grounded === false;
      var f = (62 + 120 * r + 14 * gas) * e.pitch * (boost ? 1.18 : 1) * (air ? 1.12 : 1);
      if (fx.spin > 0) f *= 1 + 0.1 * Math.sin(t * 25);
      if (fx.squash > 0) f *= 0.8;
      var lvl = quiet ? 0 : (0.1 + 0.06 * gas + 0.05 * Math.min(r, 1)) * (k.finished ? 0.6 : 1) * stateMul;
      toward(e.a.frequency, hz(f), 0.04); toward(e.b.frequency, hz(f * 0.5), 0.04);
      toward(e.lp.frequency, hz(500 + 2600 * Math.min(r, 1.2) + (boost ? 1200 : 0)), 0.06);
      toward(e.lfo.frequency, clamp(5 + f / 9, 1, 60), 0.1);
      toward(e.out.gain, lvl, 0.06);
      if (e.pan) toward(e.pan.pan, two ? (i === 0 ? -0.4 : 0.4) : 0, 0.1);
      var drifting = k.drift && k.drift.active && num(k.speed, 0) > 5;
      toward(e.grit.gain, quiet ? 0 : clamp(0.02 + 0.07 * gas * Math.min(r, 1) + (drifting ? 0.05 : 0) + (boost ? 0.06 : 0), 0, 0.2), 0.08);
      toward(e.gritF.frequency, hz(900 + 60 * num(k.speed, 0)), 0.08);
      var zk = k.zone && k.zone.kind, wet = zk === 'water' || zk === 'shallow' || zk === 'deep';
      var sp01 = clamp(num(k.speed, 0) / 10, 0, 1);
      toward(e.rust.gain, quiet ? 0 : (k.surface === 'shoulder' || zk === 'grass' || zk === 'mud') && k.grounded !== false ? 0.35 * sp01 : 0, 0.08);
      toward(e.spl.gain, quiet ? 0 : wet ? 0.3 * sp01 * (0.6 + 0.4 * Math.abs(Math.sin(t * 9))) : 0, 0.04);
      var st = drifting ? num(k.drift.stage, 0) : 0;
      toward(e.scr.gain, quiet ? 0 : drifting ? 0.12 + 0.04 * st : 0, 0.05);
      toward(e.scrF.frequency, 2300 + 380 * st + 120 * Math.sin(t * 13), 0.05);
    }
    for (var key in engines) if (!seen[key]) { dropPersistent(engines[key], 0.25); delete engines[key]; }
    if (!race) return;
    /* rival passes: the 3 nearest AI karts within 35 m of a human */
    if (!rivals) rivals = [makeRival(), makeRival(), makeRival()];
    var cand = [];
    if (race && !quiet) {
      for (i = 0; i < race.karts.length; i++) {
        k = race.karts[i]; if (L.indexOf(k) >= 0) continue;
        var bd = 1e9, bl = null;
        for (var j = 0; j < L.length; j++) { var dd = SR.dist(L[j].x, L[j].z, k.x, k.z); if (dd < bd) { bd = dd; bl = L[j]; } }
        if (bd < 35) cand.push({ k: k, d: bd, l: bl });
      }
      cand.sort(function (a, b) { return a.d - b.d; });
    }
    for (i = 0; i < rivals.length; i++) {
      var rv = rivals[i], c = cand[i];
      if (!c) { toward(rv.out.gain, 0, 0.1); rv.kart = null; continue; }
      k = c.k;
      var p = place(k.x, k.z, null) || { vol: 0, pan: 0 };
      var dx = k.x - c.l.x, dz = k.z - c.l.z, dl = Math.max(0.5, c.d);
      var closing = -(((num(k.vx, 0) - num(c.l.vx, 0)) * dx + (num(k.vz, 0) - num(c.l.vz, 0)) * dz) / dl);  /* m/s toward the listener */
      var dop = 1 + clamp(closing / 60, -0.22, 0.22);
      var rr = clamp(num(k.speed, 0) / Math.max(1, num(k.top, 20)), 0, 1.4), rp = kitOf(k.racerId).f / 600;
      var fr = (60 + 110 * rr) * Math.pow(clamp(rp, 0.3, 4), 0.2) * dop;
      var snap = rv.kart !== k;                               /* new kart: jump pitch, fade from quiet */
      rv.kart = k;
      toward(rv.a.frequency, hz(fr), snap ? 0.01 : 0.05); toward(rv.b.frequency, hz(fr * 2), snap ? 0.01 : 0.05);
      toward(rv.lp.frequency, hz(500 + 1400 * Math.min(rr, 1)), 0.08);
      toward(rv.out.gain, 0.16 * p.vol * stateMul, snap ? 0.12 : 0.06);
      if (rv.pan) toward(rv.pan.pan, p.pan, 0.06);
    }
    /* bees: around any kart with wobble, or the flying 'bee' swarm entity */
    var bv = 0, bpan = 0;
    if (race && !quiet) {
      var spots = [];
      for (i = 0; i < race.karts.length; i++) { k = race.karts[i]; if (k.fx && k.fx.wobble > 0) spots.push([k.x, k.z, k]); }
      var ents = race.entities || [];
      for (i = 0; i < ents.length; i++) { var en = ents[i]; if (en.alive !== false && (en.model === 'bee' || en.type === 'bee' || en.type === 'bees')) spots.push([en.x, en.z, null]); }
      for (i = 0; i < spots.length; i++) {
        var pp = spots[i][2] ? placeKart(spots[i][2]) : place(spots[i][0], spots[i][1], null);
        if (pp && pp.vol > bv) { bv = pp.vol; bpan = pp.pan; }
      }
    }
    if (bv > 0 && !bees) bees = makeBees();
    if (bees) {
      toward(bees.out.gain, 0.22 * bv * stateMul, 0.08);
      if (bees.pan) toward(bees.pan.pan, bpan, 0.08);
      toward(bees.bp.frequency, 900 + 250 * Math.sin(t * 3.1), 0.1);
    }
  }

  /* ------------------------------------------------------------ per frame */
  function pollGame(g) {
    if (g.race !== engRace) { teardownEngines(); engRace = g.race; }
    if (g.state !== lastState) {
      var prev = lastState; lastState = g.state;
      if (g.state === 'menu' && !(seq && seq.req === 'podium' && now() - explicitAt < 0.5)) A.music('menu');
      else if (g.state === 'results' && prev !== 'results' && !(seq && seq.req === 'podium')) {
        playSting(); A.music('results', { delay: 1.5 });
      } else if ((g.state === 'countdown' || g.state === 'race') && !seq && !pending && g.race) {
        A.music(g.race.track && (g.race.track.def.music || g.race.track.id), { race: g.race });
      }
    }
    if (!!g.paused !== lastPaused) {
      lastPaused = !!g.paused;
      A.sfx(lastPaused ? 'pauseOn' : 'pauseOff');
    }
    var wantDuck = !!g.paused;
    if (wantDuck !== duckOn) {
      duckOn = wantDuck;
      var mg = mix.bus.music.gain; mg.cancelScheduledValues(now()); setAt(mg, mg.value, now()); linTo(mg, BUS.music * (duckOn ? 0.3 : 1), now() + 0.25);
    }
    if (pending) {
      if (pending.race !== g.race) pending = null;
      else if (pending.race.phase !== 'countdown') { var pd = pending; pending = null; startSong(pd.id, pd.opts); }
    }
    /* final-lap layer: a human on the last lap of a multi-lap race */
    if (seq && g.race && seq.req === (g.race.track && (g.race.track.def.music || g.race.track.id))) {
      var L = listeners(), fin = false;
      for (var i = 0; i < L.length; i++) if (g.race.laps > 1 && L[i].lap >= g.race.laps && !L[i].finished) fin = true;
      if (fin) seq.final = true;
    }
  }

  A.frame = function (dt, game) {
    if (!ctx || !mix) return;
    var g = game || SR.game;
    try {
      purge(false);
      if (g) pollGame(g);
      runSeq();
      if (g && now() - engUpdT >= 1 / 40) { engUpdT = now(); updateEngines(g); }
    } catch (e) { report('frame: ' + (e && e.message)); }
  };

  /* debug / tests */
  A._debug = {
    voices: function () { return voices; }, seq: function () { return seq; }, engines: function () { return engines; },
    rivals: function () { return rivals; }, bees: function () { return bees; }, getSong: getSong, purge: purge,
    reset: function () { purge(true); teardownEngines(); if (seq) stopSong(0.01); purge(true); },
    /* drop the context entirely so the next unlock() builds a fresh one (tests) */
    detach: function () {
      if (ctx) { purge(true); teardownEngines(); if (seq) stopSong(0.01); purge(true); }
      voices.length = 0; seq = null; pending = null; ctx = null; mix = null; A.ctx = null; A.mix = null;
      engines = {}; rivals = null; bees = null; engRace = null; engUpdT = 0; lastState = null; lastPaused = false; duckOn = false;
      lastAt = {}; lastVoiceT = {}; hornAt = {}; A.songId = null; A.songWanted = null; wantOpts = null; explicitAt = -1;
      A.played.length = 0; A.noteLog.length = 0; A.drumCount = {}; A.errors.length = 0;
    }
  };
})();
