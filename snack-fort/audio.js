/* =====================================================================
 * SNACK FORT - audio.js : synthesised sounds, tiny voices and music.
 * WebAudio only: no files, no network. Lean sibling of snack-rally/audio.js.
 * =====================================================================
 * API
 *   SF.audio.unlock()          create/resume the AudioContext. audio.js also
 *                              does this itself on the first tap/click/key.
 *   SF.audio.sfx(name, opts)   one-shot; name = a key of SF.audio.SFX (others
 *                              are silent). opts {x,y,z | r | h (world sound:
 *                              distance and pan from SF.render.cam), vol, pan,
 *                              pitch, ...}. Handy for UI: tap open close
 *                              select moon photo rewind present unlock sticker
 *                              undo nope room plop ({n}: the morning count, a
 *                              bell higher for every cupcake). One gesture gives
 *                              one sound: see RANK. drop or unlock while a present
 *                              is landing means 'the lid flies off' (ta-daa).
 *   SF.audio.music(id)         'day' | 'night' | 'boss' | 'lullaby' | null.
 *                              Same id again = no-op. Changes happen on the
 *                              next beat. day->night plays the dusk sting
 *                              first, night->day the dawn sting (rooster).
 *                              'boss' is the night tune plus belly drums: it
 *                              joins on the next bar, nothing restarts. While a
 *                              night runs, frame() turns the drums on and off as
 *                              the Boss enters and leaves, whichever id was asked.
 *   SF.audio.setMuted(b), .muted     fades; while muted nothing is created.
 *                              Saving the setting is game.js's job.
 *   SF.audio.frame(dt, game)   every rendered frame, also when paused. Follows
 *                              game.state, .paused, .fort.count, .fort.rooms,
 *                              .S.raiders, .S.quiet; game.js need not call
 *                              music() at all, but may.
 *   SF.audio.ctx, .songId, .ContextClass (tests), .played/.noteLog/.errors
 *
 * MIXER  buses (BUS) -> master (mute) -> compressor -> pre .25 -> soft clipper
 *   (|out| < CEILING whatever goes in) -> speakers. One short echo for bells
 *   and melodies. Caps: MAX_SFX, MAX_VOICE, MAX_MUSIC (oldest fades out);
 *   'low' sounds (steps, plops) are dropped first when it is busy.
 *
 * MUSIC  One tune, "Snack Fort", in F. SONGS.day is written once; night is the
 *   same melody moved to F minor by nightOf(), pizzicato. The form is long:
 *   the forms and rotating lead instruments repeat exactly only after about
 *   19 minutes, and every new day or night starts with the next form (turns),
 *   so short days do not always open alike. Layers join at bar lines (see layersFor):
 *     day    6 pieces shaker, 25 ukulele, 1 room a hummed second voice, 80
 *            pieces soft beat, 3 rooms or 200 pieces glockenspiel.
 *     night  raiders on the island: 1 finger snaps, 2 brushes, 4 bongos,
 *            6 ukulele and busy brushes. boss: belly drums and tuba.
 *   Block plops, stars and chimes use the scale of the tune that is playing,
 *   so building plays along.
 *
 * EVENTS  one '*' listener on SF.events. Silent on purpose: SILENT below.
 *   Longer actions (bath humming, snoring, honey straining, clambering,
 *   digging, giggling...) are repeated from raider.act in frame(). A toy, its
 *   star, a chain and a sticker come in one tick and are rung one by one.
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var A = SF.audio = SF.audio || {};

  var CEILING = 0.89;
  var BUS = { music: 0.42, sfx: 0.6, voice: 0.6 };
  var MAX_SFX = 16, MAX_VOICE = 5, MAX_MUSIC = 40, LOW_ROOM = 5;
  var LOOKAHEAD = 0.32;                      /* music is scheduled this far ahead (s) */
  A.CEILING = CEILING; A.BUS = BUS; A.MAX_SFX = MAX_SFX; A.MAX_VOICE = MAX_VOICE; A.MAX_MUSIC = MAX_MUSIC;
  A.muted = !!A.muted; A.ctx = null; A.ContextClass = null; A.songId = null; A.songWanted = null;
  A.played = []; A.noteLog = []; A.drumCount = {}; A.errors = [];
  /* nothing to hear on purpose ('event' or 'event:detail') */
  A.SILENT = ['unlock' /* the box and the pick have rung already; this event only lights the tray */, 'nightOver' /* the rooster sings and the card counts the cupcakes aloud */, 'gone:stole' /* 'stolen' has the trombone */, 'gone:slept', 'state:boot', 'state:day', 'state:present' /* 'present' event */, 'fly:pillow' /* 'pillow' whumps */];

  var ctx = null, mix = null, noiseBuf = null, panOK = false, rng = null;
  var voices = [], lastAt = {}, bodies = {}, stamp = 0;
  var seq = null, outgoing = [], lastState = null, ducked = false, bossAsked = false;
  var walk = { i: 0, dir: 1, run: 0, last: -9, next: 0 };
  var turns = {};                            /* song id -> how often it has started: each day and each night opens with another form */
  var ui1 = { rank: 0, t: -9, name: '' }, giftT = -9, pickT = -9, screen1 = null;

  /* ------------------------------------------------------------ helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function now() { return ctx.currentTime; }
  function rnd() { return rng ? rng.next() : 0.5; }
  function hz(f) { return clamp(num(f, 440), 20, ctx.sampleRate * 0.45); }
  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function report(m) { m = String(m); if (A.errors.indexOf(m) < 0) { A.errors.push(m); if (A.errors.length > 30) A.errors.shift(); } }
  function gap(key, sec) { var t = now(); if (lastAt[key] != null && t - lastAt[key] < sec) return false; lastAt[key] = t; return true; }
  A.midiHz = midiHz;
  function setAt(p, v, t) { p.setValueAtTime(num(v, 0), Math.max(num(t, 0), now())); }
  function linTo(p, v, t) { p.linearRampToValueAtTime(num(v, 0), Math.max(num(t, 0), now())); }
  function expTo(p, v, t) { p.exponentialRampToValueAtTime(Math.max(1e-4, num(v, 1e-4)), Math.max(num(t, 0), now())); }
  function rampFromNow(p, v, sec) { var t = now(), x = p.value; p.cancelScheduledValues(t); setAt(p, x, t); linTo(p, v, t + sec); }

  /* ------------------------------------------------------------ mixer */
  function clipCurve() {
    var n = 2048, c = new Float32Array(n);
    for (var i = 0; i < n; i++) c[i] = CEILING * Math.tanh(4 * ((i / (n - 1)) * 2 - 1) / CEILING);
    return c;
  }
  function gainNode(v) { var g = ctx.createGain(); g.gain.value = v; return g; }
  function buildMixer() {
    var m = { bus: {} };
    m.master = gainNode(A.muted ? 0 : 1);
    m.comp = ctx.createDynamicsCompressor();
    m.comp.threshold.value = -12; m.comp.knee.value = 8; m.comp.ratio.value = 6; m.comp.attack.value = 0.004; m.comp.release.value = 0.22;
    m.pre = gainNode(0.25);
    m.clip = ctx.createWaveShaper(); m.clip.curve = clipCurve(); m.clip.oversample = '2x';
    m.out = gainNode(1);
    for (var k in BUS) { m.bus[k] = gainNode(BUS[k]); m.bus[k].connect(m.master); }
    m.master.connect(m.comp); m.comp.connect(m.pre); m.pre.connect(m.clip); m.clip.connect(m.out); m.out.connect(ctx.destination);
    /* echo: in -> delay -> lowpass -> out, with a little feedback */
    m.echo = gainNode(0.22);
    var d = ctx.createDelay(1), lp = ctx.createBiquadFilter(), fb = gainNode(0.3);
    d.delayTime.value = 0.29; lp.type = 'lowpass'; lp.frequency.value = 2100; lp.Q.value = 0.5;
    m.echo.connect(d); d.connect(lp); lp.connect(m.master); lp.connect(fb); fb.connect(d);
    return m;
  }
  function resume() {
    if (!ctx || !ctx.resume || ctx.state === 'running' || (typeof document !== 'undefined' && document.hidden)) return;
    try { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* not allowed yet: the next tap tries again */ }
  }
  A.unlock = function () {
    try {
      if (!ctx) {
        var C = A.ContextClass || globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!C) return false;
        ctx = A.ctx = new C(); rng = new SF.RNG(11);
        panOK = typeof ctx.createStereoPanner === 'function';
        mix = A.mix = buildMixer();
        var n = Math.floor(ctx.sampleRate * 1.5), i;
        noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
        var d = noiseBuf.getChannelData(0); for (i = 0; i < n; i++) d[i] = rng.next() * 2 - 1;
        /* iOS: a silent buffer started inside the gesture opens the output */
        var s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 32, ctx.sampleRate); s.connect(mix.bus.sfx); s.start(now()); s.stop(now() + 0.01);
        voices.push({ name: 'unlock', bus: 'x', nodes: [s], out: null, t0: now(), end: now() + 0.05 });
        lastState = null;
        var w = A.songWanted; if (w) { A.songWanted = null; A.music(w); }
      }
      resume();
      return true;
    } catch (e) { report('unlock: ' + e.message); return false; }
  };
  if (typeof window !== 'undefined' && window.addEventListener) {
    ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (n) {
      window.addEventListener(n, function () { if (!ctx || ctx.state !== 'running') A.unlock(); }, true);
    });
    var hide = function () { if (ctx && ctx.suspend) try { var p = ctx.suspend(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* closed */ } };
    document.addEventListener('visibilitychange', function () { if (document.hidden) hide(); else resume(); });
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
  }
  A.setMuted = function (b) {
    A.muted = !!b;
    if (!ctx) return;
    rampFromNow(mix.master.gain, A.muted ? 0 : 1, 0.08);
    if (A.muted) for (var i = 0; i < voices.length; i++) if (voices[i].bus !== 'music') fadeVoice(voices[i], 0.06);
  };

  /* level trims, set by offline render (K-weighted, loudest 100 ms; mean of full range and of a tablet speaker that has nothing below
   * 350 Hz): ta-daa, room, grab -15; toys, voices, bells -16 to -19; other raid sounds -20 to -25; building and buttons -24 to -27;
   * footsteps -37. The tune runs at about -24. */
  var TRIM = A.TRIM = {
    pluck: 2.1, paint: 1.4, turn: 2.6, roof: 1.4, room: 0.76, balloonUp: 1.4, balloonOff: 0.59, undo: 1.8, nope: 0.52, bigfall: 2.3, whoosh: 3.7, spring: 1.5,
    parasol: 0.69, bush: 2.9, wind: 2, unwind: 2.1, star: 0.7, full: 0.72, chain: 1.3, refuse: 1.2, push: 1.1, squeeze: 0.65, creak: 2.1, jam: 1.2, sucker: 2.1,
    scrabble: 3.2, dig: 2.1, grab: 0.54, dropcake: 1.6, rescue: 0.83, stolen: 0.87, poof: 1.9, scamper: 1.8, trip: 0.56, swing: 4.3, bubbleOn: 0.38, bubbleOff: 2.3,
    tap: 4, open: 1.2, close: 1.2, moon: 0.82, photo: 1.4, rewind: 0.63, present: 1.7, 'toy:tramp': 0.93, 'toy:bath': 2.1, 'toy:whoopee': 0.66, 'toy:soap': 0.54,
    'toy:bed': 4.4, 'toy:trapdoor': 0.58, 'toy:pipe': 1.6, 'piece:door': 1.1, 'piece:fence': 4.8, 'piece:ramp': 2.2, 'piece:flowers': 1.3, 'piece:flag': 2.4,
    'piece:rug': 3, 'piece:bath': 0.95, 'piece:whoopee': 0.87, 'piece:honey': 3, 'piece:glove': 1.7, 'piece:soap': 2.6, 'piece:bed': 3.4, 'piece:trapdoor': 1.7,
    'piece:pipe': 1.3, 'say:eek': 1.3, 'say:ooh': 0.32, 'say:hmf': 0.48, 'say:oho': 0.63, 'say:aww': 0.47, 'say:oof': 0.57, 'say:yawn': 0.56, 'say:hee': 1.1,
    'say:hum': 0.28, 'toy:honey': 2.7, 'toy:glove': 1.7, sticker: 0.83, 'say:mrrp': 0.66, 'say:whee': 0.63, 'say:strain': 0.76, 'say:giggle': 0.63, bonk: 2.1,
    pillow: 3.5, tada: 0.82, plop: 1.7, select: 2.1, land: 2, restore: 0.94, shut: 2.3, step: 1.4, 'piece:window': 1.1, 'piece:lantern': 0.76, 'piece:tramp': 1.4,
    'piece:stand': 1.1, 'm:sh': 1.8, 'm:sn': 2.6, 'm:br': 1.6, 'm:bo': 1.8, 'm:tk': 2 };

  /* ------------------------------------------------------------ voices (one voice = one sound, a few nodes) */
  function busCount(bus) { var n = 0; for (var i = 0; i < voices.length; i++) if (voices[i].bus === bus && !voices[i].stolen) n++; return n; }
  function purge(all) {
    var t = now();
    for (var i = voices.length - 1; i >= 0; i--) if (all || voices[i].end <= t) {
      var ns = voices[i].nodes; for (var j = 0; j < ns.length; j++) ns[j].disconnect();
      voices[i] = voices[voices.length - 1]; voices.pop();
    }
  }
  function fadeVoice(v, sec) {
    if (!v.out || v.stolen) return;
    rampFromNow(v.out.gain, 0, sec); v.stolen = true; v.end = Math.min(v.end, now() + sec + 0.02);
  }
  function newVoice(name, bus, t0, o) {
    if (!ctx || A.muted) return null;
    var vol = clamp(num(o.vol, 1), 0, 1) * (TRIM[name] || 1), max = bus === 'music' ? MAX_MUSIC : bus === 'voice' ? MAX_VOICE : MAX_SFX, i;
    if (bus !== 'music') {
      var n = busCount(bus);
      if (o.low && n >= max - LOW_ROOM) return null;
      vol /= 1 + 0.07 * n;                                  /* a busy moment: each new sound a little softer */
    }
    if (vol < 0.01) return null;
    while (busCount(bus) >= max) {
      var old = null;
      for (i = 0; i < voices.length; i++) if (voices[i].bus === bus && !voices[i].stolen && (!old || voices[i].t0 < old.t0)) old = voices[i];
      if (!old) break;
      fadeVoice(old, 0.03);
    }
    t0 = Math.max(t0, now());
    var out = gainNode(vol), last = out, pan = clamp(num(o.pan, 0), -1, 1);
    var v = { name: name, bus: bus, nodes: [out], out: out, t0: t0, end: t0 + 0.1, pitch: clamp(num(o.pitch, 1), 0.25, 4), stolen: false };
    if (panOK && Math.abs(pan) > 0.02) { last = ctx.createStereoPanner(); last.pan.value = pan; out.connect(last); v.nodes.push(last); }
    last.connect(o.dest || mix.bus[bus]);
    if (o.wet) last.connect(mix.echo);
    voices.push(v);
    if (bus !== 'music') { A.played.push({ name: name, t: t0 }); if (A.played.length > 300) A.played.shift(); }
    return v;
  }
  function track(v, n, end) { v.nodes.push(n); if (end + 0.05 > v.end) v.end = end + 0.05; return n; }
  function glideTo(p, k, t0, list) { for (var i = 0; i < list.length; i++) expTo(p, hz(list[i][1] * k), t0 + list[i][0]); }
  function lfo(v, rate, depth, param, t0, end, type) {
    var o = track(v, ctx.createOscillator(), end), g = track(v, gainNode(depth), end);
    o.type = type || 'sine'; setAt(o.frequency, clamp(rate, 0.05, 200), t0); o.connect(g); g.connect(param); o.start(t0); o.stop(end + 0.02);
  }
  function filt(v, type, f, q, t0, end, glide, k) {
    var b = track(v, ctx.createBiquadFilter(), end); b.type = type; setAt(b.frequency, hz(f * k), t0); b.Q.value = clamp(num(q, 0.8), 0.001, 30);
    if (glide) glideTo(b.frequency, k, t0, glide);
    return b;
  }
  /* every envelope starts and ends at 0, so nothing clicks */
  function envelope(p, t0, a, pk, hold, d) {
    p.value = 0; setAt(p, 0, t0); linTo(p, pk, t0 + a); if (hold > 0) setAt(p, pk, t0 + a + hold);
    expTo(p, pk * 0.002, t0 + a + hold + d); linTo(p, 0, t0 + a + hold + d + 0.008);
  }
  /* tone(v, t, {type|noise:1, hz, glide:[[dt,hz]], a, hold, d, peak, lp|hp|bp:hz, q, sweep:[[dt,hz]], vib:[rate,depthHz], am:[rate,depth,type], detune}) */
  function tone(v, t, o) {
    if (!v) return;
    t = Math.max(t, now());
    var a = num(o.a, 0.004), hold = num(o.hold, 0), d = num(o.d, 0.2), end = t + a + hold + d + 0.01, k = v.pitch, s;
    if (o.noise) { s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; setAt(s.playbackRate, clamp(num(o.rate, 1), 0.1, 4), t); }
    else {
      s = ctx.createOscillator(); s.type = o.type || 'sine'; setAt(s.frequency, hz(o.hz * k), t);
      if (o.glide) glideTo(s.frequency, k, t, o.glide);
      if (o.detune) setAt(s.detune, o.detune, t);
      if (o.vib) lfo(v, o.vib[0], o.vib[1] * k, s.frequency, t, end);
    }
    track(v, s, end);
    var head = s, f = o.lp || o.hp || o.bp;
    if (f) { var b = filt(v, o.lp ? 'lowpass' : o.hp ? 'highpass' : 'bandpass', f, o.q, t, end, o.sweep, k); head.connect(b); head = b; }
    var g = track(v, ctx.createGain(), end); envelope(g.gain, t, a, clamp(num(o.peak, 0.4), 0.0005, 1), hold, d); head.connect(g); head = g;
    if (o.am) { var ag = track(v, gainNode(1 - o.am[1] / 2), end); head.connect(ag); head = ag; lfo(v, o.am[0], o.am[1] / 2, ag.gain, t, end, o.am[2]); }
    head.connect(v.out);
    if (o.noise) s.start(t, rnd()); else s.start(t);
    s.stop(end + 0.02);
  }

  /* ------------------------------------------------------------ where things are heard from */
  /* eye = focus + dist*(sin yaw, ., cos yaw), so screen right = (cos yaw, -sin yaw) on x,z */
  function place(x, y, z, o) {
    var c = SF.render && SF.render.cam;
    if (!c || !isFinite(x) || !isFinite(z)) { o.pvol = 1; o.ppan = 0; return; }
    var dx = x - num(c.x, 12), dz = z - num(c.z, 12), dy = num(y, 0) - num(c.y, 0), dist = clamp(num(c.dist, 17), 4, 60), yaw = num(c.yaw, 0);
    var r2 = dx * dx + dz * dz + dy * dy * 0.5;
    o.pvol = Math.max(0.16, clamp(Math.sqrt(17 / dist), 0.7, 1.15) / (1 + r2 / 200));
    o.ppan = clamp((dx * Math.cos(yaw) - dz * Math.sin(yaw)) / (dist * 0.8), -1, 1) * 0.7;
  }
  A.place = function (x, y, z) { var o = {}; place(x, y, z, o); return { vol: o.pvol, pan: o.ppan }; };

  /* ------------------------------------------------------------ scale of the tune playing: F major / F minor pentatonic */
  var PENTA = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] };
  function minorNow() { return !!(seq && seq.def.minor); }
  function penta(i, base) { var p = minorNow() ? PENTA.minor : PENTA.major; return midiHz(num(base, 65) + 12 * Math.floor(i / 5) + p[((i % 5) + 5) % 5]); }
  A.penta = penta;

  /* ------------------------------------------------------------ tiny voices: a buzz through two mouth filters */
  var VOW = { i: [330, 2400], e: [540, 1950], a: [820, 1350], o: [480, 860], u: [350, 720], m: [270, 700] };
  var KIND = A.KIND = {
    tiptoe: { f: 430, form: 1.3, hey: 'eek' }, springs: { f: 560, form: 1.45, hey: 'ooh' }, climber: { f: 490, form: 1.4, hey: 'mrrp' },
    digger: { f: 300, form: 1.05, hey: 'hmf' }, boss: { f: 150, form: 0.8, hey: 'oho' } };
  function kindOf(r) { return KIND[r && r.kind] || KIND.tiptoe; }
  /* syl(v, t, kind, {f:mult, to:[[dt,mult]], w:'ie' (vowel from, to), len, a, d, peak, rough, vib}) */
  function syl(v, t, k, o) {
    if (!v) return;
    var len = o.len, a = num(o.a, 0.015), d = num(o.d, 0.05), end = t + a + len + d + 0.01, f = k.f, w0 = VOW[o.w[0]], w1 = VOW[o.w[o.w.length - 1]], P = v.pitch, i;
    var s = track(v, ctx.createOscillator(), end); s.type = 'sawtooth'; setAt(s.frequency, hz(f * num(o.f, 1) * P), t);
    if (o.to) for (i = 0; i < o.to.length; i++) expTo(s.frequency, hz(f * o.to[i][1] * P), t + o.to[i][0]);
    if (o.vib) lfo(v, o.vib[0], o.vib[1] * f, s.frequency, t, end);
    var g = track(v, ctx.createGain(), end), out = g; envelope(g.gain, t, a, clamp(num(o.peak, 0.9), 0.001, 1), len, d);
    for (i = 0; i < 2; i++) {
      var b = filt(v, 'bandpass', w0[i] * k.form, i ? 5 : 2.2, t, end, w1 !== w0 ? [[a + len, w1[i] * k.form]] : null, 1), m = track(v, gainNode(i ? 0.6 : 1), end);
      s.connect(b); b.connect(m); m.connect(g);
    }
    if (o.rough) { out = track(v, gainNode(1 - o.rough / 2), end); g.connect(out); lfo(v, 29, o.rough / 2, out.gain, t, end); }
    out.connect(v.out); s.start(t); s.stop(end + 0.02);
  }
  var SAY = A.SAY = {
    eek: function (v, t, k) { syl(v, t, k, { f: 1.4, to: [[0.05, 2.1], [0.16, 1.75]], w: 'i', len: 0.1 }); },
    ooh: function (v, t, k) { syl(v, t, k, { f: 0.95, to: [[0.13, 1.4], [0.32, 0.95]], w: 'uo', len: 0.24, vib: [7, 0.03] }); },
    mrrp: function (v, t, k) { syl(v, t, k, { f: 0.8, to: [[0.1, 0.95], [0.22, 1.6]], w: 'mi', len: 0.17, rough: 0.8 }); },
    hmf: function (v, t, k) { syl(v, t, k, { f: 1.15, to: [[0.1, 0.9]], w: 'm', len: 0.08 }); syl(v, t + 0.17, k, { f: 1.35, to: [[0.12, 1]], w: 'am', len: 0.1 }); },
    oho: function (v, t, k) { syl(v, t, k, { f: 1, to: [[0.12, 1.15]], w: 'o', len: 0.12 }); syl(v, t + 0.21, k, { f: 1.5, to: [[0.3, 0.95]], w: 'ou', len: 0.24, vib: [6, 0.04] }); },
    whee: function (v, t, k) { syl(v, t, k, { f: 1.1, to: [[0.3, 2.1], [0.65, 1.5]], w: 'ui', len: 0.5, d: 0.12, peak: 0.75, vib: [8, 0.05] }); },
    aww: function (v, t, k) { syl(v, t, k, { f: 1.35, to: [[0.12, 1.45], [0.5, 0.8]], w: 'ao', len: 0.36, d: 0.12, vib: [5, 0.03] }); },
    oof: function (v, t, k) { syl(v, t, k, { f: 1.2, to: [[0.13, 0.75]], w: 'ou', len: 0.07, d: 0.06 }); },
    yawn: function (v, t, k) { syl(v, t, k, { f: 0.9, to: [[0.35, 1.5], [0.95, 0.7]], w: 'ao', len: 0.75, a: 0.15, d: 0.2, peak: 0.7 }); },
    strain: function (v, t, k) { syl(v, t, k, { f: 0.95, to: [[0.35, 1.45]], w: 'mu', len: 0.3, rough: 0.6, peak: 0.7 }); syl(v, t + 0.42, k, { f: 1.5, to: [[0.08, 1.1]], w: 'a', len: 0.04, peak: 0.6 }); },
    giggle: function (v, t, k) {
      for (var i = 0; i < 5; i++) { var m = [1.6, 1.45, 1.5, 1.3, 1.75][i]; syl(v, t + i * 0.115, k, { f: m, to: [[0.05, m * 0.88]], w: 'ei', len: 0.035, d: 0.035, a: 0.008, peak: 0.9 - i * 0.06 }); }
    },
    hee: function (v, t, k) { for (var i = 0; i < 2; i++) syl(v, t + i * 0.12, k, { f: 1.4 + i * 0.3, to: [[0.06, 1.3 + i * 0.3]], w: 'i', len: 0.05, d: 0.04, peak: 0.8 }); },
    /* hums the game's own tune in the bath: phrases of the A section, in the key playing */
    hum: function (v, t, k, n) {
      var ph = [[72, 69, 72, 74, 72], [69, 65, 67, 69], [70, 74, 70, 69, 67], [69, 67, 65]][n % 4];
      ph.forEach(function (m, i) {
        if (minorNow()) m = nightNote(m, 'F');
        var f = midiHz(m); while (f > k.f * 1.5) f /= 2; while (f < k.f * 0.74) f *= 2;
        syl(v, t + i * 0.27, k, { f: f / k.f, w: 'm', len: i === ph.length - 1 ? 0.34 : 0.17, a: 0.03, d: 0.07, peak: 1, vib: [5.5, 0.012] });
      });
    }
  };
  /* Capy wheeks, Sparkle whinnies with twinkles */
  function heroSay(v, t, h, happy) {
    if (h && h.who === 'sparkle') {
      tone(v, t, { type: 'sawtooth', hz: 900, glide: [[0.1, 1050], [0.42, 560]], a: 0.02, hold: 0.18, d: 0.2, peak: 0.35, vib: [13, 70], bp: 1400, q: 1.6 });
      bell(v, t + 0.2, penta(8), 0.08, 0.3); bell(v, t + 0.27, penta(10), 0.07, 0.3); return;
    }
    for (var i = 0; i < (happy ? 2 : 1); i++) tone(v, t + i * 0.17, { hz: 640 + i * 60, glide: [[0.06, 1020 + i * 90], [0.15, happy ? 900 : 620]], a: 0.012, hold: 0.05, d: 0.09, peak: 0.34, vib: [17, 20] });
  }

  /* ------------------------------------------------------------ sound recipes: S.name(t, o) */
  var S = A.SFX = {};
  function V(name, t, o, bus) { return newVoice(name, bus || 'sfx', t, o); }
  function bell(v, t, f, pk, d) { tone(v, t, { hz: f, a: 0.003, d: d, peak: pk }); tone(v, t, { hz: f * 2.76, a: 0.002, d: d * 0.35, peak: pk * 0.22 }); }
  /* body plus a short knock above it: tablet speakers play next to nothing below 300 Hz */
  function thump(v, t, f, pk, d) { tone(v, t, { hz: f, glide: [[d * 0.6, f * 0.45]], a: 0.003, d: d, peak: pk * 0.85 }); var k = Math.max(f * 2.6, 380); tone(v, t, { type: 'triangle', hz: k, glide: [[d * 0.5, k * 0.6]], a: 0.003, d: d * 0.6, peak: pk * 0.42 }); }
  function puff(v, t, f, pk, d, f2) { tone(v, t, { noise: 1, bp: f, q: 0.9, sweep: f2 ? [[d, f2]] : null, a: 0.012, d: d, peak: pk }); }
  function boing(v, t, f, pk, d) { tone(v, t, { hz: f, glide: [[0.06, f * 2.6], [d, f * 2]], d: d, peak: pk, vib: [15, f * 0.36] }); tone(v, t, { type: 'triangle', hz: f * 2, glide: [[0.06, f * 5]], d: d * 0.4, peak: pk * 0.22 }); }
  function say(word, r, t, o, arg) { var v = V('say:' + word, t, o, 'voice'); if (v) SAY[word](v, v.t0, kindOf(r), arg); }

  /* --- building: soft clay plops that walk up and down the scale --- */
  S.plop = function (t, o) {
    var f = penta(num(o.i, num(o.n, 2)), 60), v = V('plop', t, o);
    tone(v, t, { hz: f * 0.62, glide: [[0.035, f]], a: 0.004, d: 0.13, peak: 0.42 });
    tone(v, t, { type: 'triangle', hz: f * 1.25, glide: [[0.035, f * 2]], a: 0.005, d: 0.08, peak: 0.2, lp: 2200 });
    if (o.n != null && o.i == null) bell(v, t + 0.02, midiHz(65 + 12 * Math.floor(o.n / 5) + PENTA.major[o.n % 5]), 0.2, o.n >= 7 ? 0.8 : 0.3);   /* the morning count: one bell higher for every cupcake */
  };
  S.pluck = function (t, o) {                 /* taking away: the same plop, inside out */
    var f = penta(num(o.i, 2), 60), v = V('pluck', t, o);
    tone(v, t, { hz: f, glide: [[0.07, f * 0.55]], a: 0.004, d: 0.09, peak: 0.36 }); tone(v, t, { type: 'triangle', hz: f * 2, glide: [[0.07, f * 1.1]], a: 0.004, d: 0.07, peak: 0.16 }); tone(v, t, { noise: 1, bp: 900, q: 1.5, a: 0.004, d: 0.03, peak: 0.12 });
  };
  S.paint = function (t, o) {                 /* a wet brush */
    var f = penta(num(o.i, 4), 65), v = V('paint', t, o);
    tone(v, t, { noise: 1, bp: 900, q: 1.2, sweep: [[0.12, 2000]], a: 0.03, d: 0.1, peak: 0.2 }); tone(v, t + 0.03, { hz: f, glide: [[0.05, f * 1.12]], a: 0.008, d: 0.09, peak: 0.22 });
  };
  var MINI = {                                /* what a fresh piece says about itself, after its plop */
    door: function (v, t) { tone(v, t, { type: 'triangle', hz: 330, a: 0.002, d: 0.07, peak: 0.3 }); tone(v, t + 0.09, { type: 'triangle', hz: 440, a: 0.002, d: 0.09, peak: 0.3 }); },
    window: function (v, t) { bell(v, t, 1397, 0.13, 0.25); bell(v, t + 0.06, 1760, 0.1, 0.25); },
    fence: function (v, t) { tone(v, t, { type: 'triangle', hz: 520, a: 0.002, d: 0.05, peak: 0.28 }); },
    ramp: function (v, t) { tone(v, t, { hz: 300, glide: [[0.13, 620]], a: 0.01, d: 0.14, peak: 0.24 }); },
    flowers: function (v, t) { for (var i = 0; i < 3; i++) tone(v, t + i * 0.05, { hz: penta(6 + i * 2, 65), glide: [[0.03, penta(7 + i * 2, 65)]], d: 0.07, peak: 0.13 }); },
    lantern: function (v, t) { puff(v, t, 1800, 0.16, 0.12, 700); bell(v, t + 0.05, penta(5), 0.16, 0.5); },
    flag: function (v, t) { for (var i = 0; i < 3; i++) puff(v, t + i * 0.06, 800 + i * 250, 0.24, 0.05); },
    rug: function (v, t) { puff(v, t, 350, 0.8, 0.18, 900); },
    stand: function (v, t) { thump(v, t, 150, 0.6, 0.16); for (var i = 0; i < 3; i++) bell(v, t + 0.06 + i * 0.05, penta(5 + i * 2), 0.11, 0.3); },
    tramp: function (v, t) { boing(v, t, 190, 0.26, 0.28); },
    bath: function (v, t) { for (var i = 0; i < 3; i++) tone(v, t + i * 0.07, { hz: 420 + i * 130, glide: [[0.05, 800 + i * 160]], d: 0.06, peak: 0.2 }); },
    whoopee: function (v, t) { tone(v, t, { type: 'sawtooth', hz: 150, glide: [[0.16, 95]], a: 0.01, hold: 0.07, d: 0.07, peak: 0.36, lp: 700, q: 3, am: [27, 0.8, 'square'] }); },
    honey: function (v, t) { tone(v, t, { noise: 1, bp: 500, q: 3.5, sweep: [[0.18, 1100]], a: 0.03, d: 0.16, peak: 1 }); },
    glove: function (v, t) { boing(v, t, 130, 0.22, 0.16); thump(v, t + 0.1, 220, 0.3, 0.07); },
    soap: function (v, t) { tone(v, t, { hz: 900, glide: [[0.1, 1500], [0.16, 1250]], a: 0.015, d: 0.13, peak: 0.14 }); },
    bed: function (v, t) { puff(v, t, 420, 0.4, 0.16, 250); puff(v, t + 0.12, 500, 0.26, 0.14, 300); },
    trapdoor: function (v, t) { tone(v, t, { type: 'triangle', hz: 520, a: 0.002, d: 0.04, peak: 0.16 }); tone(v, t + 0.07, { type: 'triangle', hz: 400, a: 0.002, d: 0.06, peak: 0.16 }); tone(v, t, { type: 'triangle', hz: 260, a: 0.002, d: 0.05, peak: 0.36 }); tone(v, t + 0.07, { type: 'triangle', hz: 200, a: 0.002, d: 0.08, peak: 0.36 }); },
    pipe: function (v, t) { tone(v, t, { hz: 200, glide: [[0.02, 230]], a: 0.004, d: 0.25, peak: 0.36 }); tone(v, t, { hz: 610, d: 0.14, peak: 0.24 }); } };
  A.MINI = MINI;
  S.piece = function (t, o) { var v = MINI[o.id] && V('piece:' + o.id, t, o); if (v) MINI[o.id](v, t); };
  S.turn = function (t, o) { var v = V('turn', t, o); for (var i = 0; i < 3; i++) tone(v, t + i * 0.03, { type: 'triangle', hz: 700 + i * 130, a: 0.002, d: 0.025, peak: 0.2 }); };
  S.roof = function (t, o) { var v = V('roof', t, o); for (var i = 0; i < 5; i++) tone(v, t + i * 0.05, { type: 'triangle', hz: penta(i + 3, 60), d: 0.12, peak: 0.16 }); };
  S.drop = function (t, o) { var v = V('drop', t, o); tone(v, t, { hz: 900, glide: [[0.2, 380]], a: 0.02, hold: 0.08, d: 0.1, peak: 0.14 }); thump(v, t + 0.2, 190, 0.42, 0.11); };
  S.room = function (t, o) {                  /* a home! warm chord, then four bells up */
    o.wet = 1; var v = V('room', t, o), ns = minorNow() ? [65, 68, 72, 77] : [65, 69, 72, 77];
    ns.forEach(function (m, i) { bell(v, t + 0.02 + i * 0.1, midiHz(m), 0.26, 0.9); });
    bell(v, t + 0.46, midiHz(84), 0.12, 0.9);
    [53, 60].forEach(function (m) { tone(v, t, { type: 'triangle', hz: midiHz(m), a: 0.08, hold: 0.4, d: 0.7, peak: 0.12, lp: 900 }); });
  };
  S.balloonUp = function (t, o) {             /* three breaths and a squeaky knot */
    var v = V('balloonUp', t, o);
    for (var i = 0; i < 3; i++) { puff(v, t + i * 0.16, 900 + i * 250, 0.24, 0.12); tone(v, t + i * 0.16, { hz: 260 + i * 70, glide: [[0.12, 330 + i * 90]], a: 0.03, d: 0.1, peak: 0.16 }); }
    tone(v, t + 0.5, { hz: 1100, glide: [[0.05, 1600], [0.1, 1300]], a: 0.01, d: 0.08, peak: 0.12 });
  };
  S.balloonOff = function (t, o) { var v = V('balloonOff', t, o); tone(v, t, { type: 'triangle', hz: 700, glide: [[0.4, 210]], a: 0.01, hold: 0.2, d: 0.18, peak: 0.24, vib: [24, 60], lp: 1600 }); puff(v, t, 1500, 0.16, 0.35, 500); };
  S.undo = function (t, o) { var v = V('undo', t, o); tone(v, t, { hz: 820, glide: [[0.09, 420], [0.15, 560]], a: 0.008, d: 0.15, peak: 0.28 }); tone(v, t + 0.1, { type: 'triangle', hz: 560, d: 0.06, peak: 0.12 }); };
  S.nope = function (t, o) {                  /* a small head-shake: mm-mm */
    var v = V('nope', t, o);
    [392, 311].forEach(function (f, i) { tone(v, t + i * 0.13, { type: 'triangle', hz: f * 1.08, glide: [[0.08, f]], a: 0.012, hold: 0.03, d: 0.07, peak: 0.42, lp: 1200 }); });
  };

  /* --- toys --- */
  var TOY = A.TOY = {
    tramp: function (v, t) { boing(v, t, 170, 0.55, 0.6); },
    bath: function (v, t) {
      tone(v, t, { noise: 1, lp: 3200, q: 0.8, sweep: [[0.35, 500]], a: 0.006, d: 0.42, peak: 0.55 });
      for (var i = 0; i < 6; i++) { var f = 380 + 700 * rnd(); tone(v, t + 0.08 + i * 0.07, { hz: f, glide: [[0.05, f * 1.7]], d: 0.06, peak: 0.2 }); }
    },
    whoopee: function (v, t) {                 /* one long, sagging, flapping toot; a tiny pip at the end */
      tone(v, t, { type: 'sawtooth', hz: 165, glide: [[0.1, 185], [0.75, 80]], a: 0.012, hold: 0.55, d: 0.18, peak: 0.62, lp: 1000, q: 4, sweep: [[0.25, 700], [0.75, 320]], am: [27, 0.8, 'square'], vib: [12, 14] });
      tone(v, t, { type: 'triangle', hz: 330, glide: [[0.1, 370], [0.75, 160]], a: 0.02, hold: 0.45, d: 0.2, peak: 0.14, am: [27, 0.8] });
      tone(v, t + 0.86, { hz: 700, glide: [[0.05, 1050]], d: 0.06, peak: 0.16 });
    },
    honey: function (v, t) {
      tone(v, t, { noise: 1, bp: 420, q: 5, sweep: [[0.12, 900], [0.3, 350]], a: 0.015, hold: 0.1, d: 0.2, peak: 0.75 });
      tone(v, t, { hz: 260, glide: [[0.2, 90]], a: 0.01, d: 0.24, peak: 0.42 }); tone(v, t + 0.22, { hz: 180, glide: [[0.06, 330]], d: 0.07, peak: 0.24 });
    },
    glove: function (v, t) {                   /* tick, sproing, BAP */
      tone(v, t, { type: 'triangle', hz: 900, a: 0.002, d: 0.025, peak: 0.2 });
      tone(v, t + 0.02, { hz: 240, glide: [[0.1, 760]], d: 0.12, peak: 0.28, vib: [32, 70] });
      thump(v, t + 0.09, 230, 0.75, 0.16); tone(v, t + 0.09, { noise: 1, lp: 1300, a: 0.003, d: 0.07, peak: 0.45 });
    },
    soap: function (v, t) { tone(v, t, { hz: 520, glide: [[0.32, 1450], [0.5, 1250]], a: 0.02, hold: 0.25, d: 0.22, peak: 0.26, vib: [9, 26] }); tone(v, t, { noise: 1, bp: 1300, q: 2.5, sweep: [[0.4, 3000]], a: 0.04, d: 0.4, peak: 0.22 }); },
    bed: function (v, t) { puff(v, t, 380, 0.65, 0.22, 200); thump(v, t, 130, 0.36, 0.14); [0.16, 0.26].forEach(function (d) { tone(v, t + d, { hz: 620, glide: [[0.05, 820]], a: 0.01, d: 0.06, peak: 0.08 }); }); },
    trapdoor: function (v, t) {                /* creeeak... clack, and the long whistle down */
      tone(v, t, { type: 'sawtooth', hz: 190, glide: [[0.14, 260], [0.27, 215]], a: 0.03, hold: 0.15, d: 0.08, peak: 0.3, bp: 900, q: 4, am: [38, 0.7] });
      tone(v, t + 0.29, { type: 'triangle', hz: 240, glide: [[0.05, 160]], a: 0.002, d: 0.07, peak: 0.5 });
      tone(v, t + 0.33, { hz: 1350, glide: [[0.55, 420]], a: 0.03, hold: 0.32, d: 0.2, peak: 0.24, vib: [7, 22] });
    },
    pipe: function (v, t) {                    /* gulp gulp ... POP */
      [0, 0.12, 0.24].forEach(function (d, i) { tone(v, t + d, { hz: 330 - i * 50, glide: [[0.07, 140 - i * 12]], a: 0.006, d: 0.09, peak: 0.42 }); });
      tone(v, t + 0.42, { hz: 300, glide: [[0.045, 1050]], a: 0.003, d: 0.07, peak: 0.55 }); tone(v, t + 0.42, { noise: 1, bp: 1600, q: 1, a: 0.002, d: 0.03, peak: 0.24 });
    } };
  S.toy = function (t, o) { var v = TOY[o.id] && V('toy:' + o.id, t, o); if (v) TOY[o.id](v, t); };
  S.bonk = function (t, o) { var v = V('bonk', t, o); tone(v, t, { hz: 560, glide: [[0.1, 280]], a: 0.002, d: 0.15, peak: 0.55 }); tone(v, t, { type: 'triangle', hz: 1280, a: 0.002, d: 0.04, peak: 0.16 }); [0.2, 0.3].forEach(function (d, i) { tone(v, t + d, { hz: 2100 + i * 250, glide: [[0.05, 2450 + i * 250]], a: 0.006, d: 0.06, peak: 0.05 }); }); };
  S.land = function (t, o) { var v = V('land', t, o); thump(v, t, 170, 0.55, 0.13); puff(v, t, 500, 0.2, 0.09); };
  S.bigfall = function (t, o) { var v = V('bigfall', t, o); thump(v, t, 120, 0.85, 0.3); puff(v, t, 600, 0.4, 0.3, 200); for (var i = 0; i < 4; i++) tone(v, t + 0.3 + i * 0.13, { hz: i % 2 ? 1700 : 2000, glide: [[0.05, i % 2 ? 2000 : 2300]], a: 0.008, d: 0.07, peak: 0.08 }); };
  S.whoosh = function (t, o) { var v = V('whoosh', t, o); puff(v, t, 500, 0.3, 0.3, 1500); };
  S.spring = function (t, o) { var v = V('spring', t, o); boing(v, t, 260, 0.22, 0.24); };
  S.parasol = function (t, o) { var v = V('parasol', t, o); puff(v, t, 700, 0.3, 0.08); tone(v, t + 0.08, { hz: 980, glide: [[0.7, 620]], a: 0.06, hold: 0.35, d: 0.3, peak: 0.12, vib: [6, 30] }); };

  /* --- raiders --- */
  S.bush = function (t, o) { var v = V('bush', t, o); for (var i = 0; i < 4; i++) tone(v, t + i * 0.09, { noise: 1, bp: 1150 + 500 * (i % 2), q: 1.6, a: 0.02, d: 0.06, peak: 0.3 }); };
  S.wind = function (t, o) { var v = V('wind', t, o); for (var i = 0; i < 7; i++) tone(v, t + i * 0.065, { type: 'triangle', hz: 420 + i * 45, a: 0.002, d: 0.03, peak: 0.24 }); };
  S.unwind = function (t, o) { var v = V('unwind', t, o), tt = t; for (var i = 0; i < 7; i++) { tone(v, tt, { type: 'triangle', hz: 640 - i * 55, a: 0.002, d: 0.035, peak: 0.22 }); tt += 0.05 + i * 0.022; } };
  S.star = function (t, o) {                  /* higher for every star he has */
    o.wet = 1; var n = clamp(num(o.n, 1), 1, 8), v = V('star', t, o);
    bell(v, t, penta(n + 3), 0.34, 0.6); bell(v, t + 0.07, penta(n + 5), 0.26, 0.7);
  };
  S.full = function (t, o) { o.wet = 1; var v = V('full', t, o); [5, 7, 8, 10].forEach(function (i, j) { bell(v, t + j * 0.075, penta(i), 0.26, j === 3 ? 0.9 : 0.35); }); };
  S.chain = function (t, o) {
    o.wet = 1; var n = clamp(num(o.n, 2), 2, 6), v = V('chain', t, o);
    for (var i = 0; i < n + 2; i++) tone(v, t + i * 0.06, { type: 'triangle', hz: penta(i + n), a: 0.004, d: 0.16, peak: 0.24, lp: 3000 });
    tone(v, t, { hz: 400, glide: [[0.06 * (n + 2), 1100]], a: 0.03, d: 0.16, peak: 0.09 });
  };
  S.refuse = function (t, o) { var v = V('refuse', t, o); for (var i = 0; i < 2; i++) tone(v, t + i * 0.12, { noise: 1, bp: 2300, q: 4, a: 0.003, d: 0.03, peak: 0.4 }); tone(v, t + 0.27, { hz: 520, glide: [[0.04, 700]], d: 0.07, peak: 0.28 }); };
  S.push = function (t, o) { var v = V('push', t, o); tone(v, t, { noise: 1, bp: 480, q: 1.6, sweep: [[0.25, 760]], a: 0.04, hold: 0.1, d: 0.14, peak: 0.6, am: [21, 0.6] }); tone(v, t + 0.27, { hz: 210, glide: [[0.05, 560]], d: 0.1, peak: 0.5 }); };
  S.squeeze = function (t, o) { var v = V('squeeze', t, o); tone(v, t, { hz: 480, glide: [[0.18, 760], [0.3, 640]], a: 0.03, hold: 0.12, d: 0.12, peak: 0.16, vib: [22, 55] }); tone(v, t + 0.3, { hz: 300, glide: [[0.04, 700]], d: 0.06, peak: 0.36 }); };
  S.restore = function (t, o) { var v = V('restore', t, o); tone(v, t, { hz: 420, glide: [[0.06, 200]], d: 0.09, peak: 0.45 }); bell(v, t + 0.07, penta(6), 0.16, 0.35); };
  S.creak = function (t, o) { var v = V('creak', t, o); tone(v, t, { type: 'sawtooth', hz: 230, glide: [[0.12, 330], [0.24, 290]], a: 0.03, hold: 0.12, d: 0.08, peak: 0.24, bp: 1000, q: 4, am: [44, 0.7] }); };
  S.shut = function (t, o) { var v = V('shut', t, o); thump(v, t, 210, 0.42, 0.09); tone(v, t, { type: 'triangle', hz: 620, a: 0.002, d: 0.03, peak: 0.14 }); };
  S.knock = function (t, o) { var v = V('knock', t, o); [0, 0.14, 0.28].forEach(function (d) { tone(v, t + d, { hz: 330, glide: [[0.05, 240]], a: 0.002, d: 0.07, peak: 0.42 }); }); };
  S.jam = function (t, o) { var v = V('jam', t, o); [0, 0.22, 0.4].forEach(function (d, i) { thump(v, t + d, 150, 0.6, 0.12); tone(v, t + d + 0.02, { type: 'triangle', hz: 480 + i * 60, a: 0.002, d: 0.05, peak: 0.2, am: [40, 0.6] }); }); };
  S.sucker = function (t, o) { var v = V('sucker', t, o), f = 420 + 120 * rnd(); tone(v, t, { hz: f, glide: [[0.05, f * 2]], d: 0.05, peak: 0.24 }); };
  S.scrabble = function (t, o) { var v = V('scrabble', t, o); for (var i = 0; i < 3; i++) tone(v, t + i * 0.07, { noise: 1, bp: 1100 + 250 * i, q: 2, a: 0.006, d: 0.035, peak: 0.24 }); };
  S.dig = function (t, o) { var v = V('dig', t, o); tone(v, t, { noise: 1, lp: 700, a: 0.02, d: 0.1, peak: 0.5 }); thump(v, t, 120, 0.2, 0.08); };
  S.snore = function (t, o) {                 /* zzz-honk ... pshhh */
    var v = V('snore', t, o), b = o.r && o.r.kind === 'boss' ? 0.7 : 1;
    tone(v, t, { type: 'sawtooth', hz: 105 * b, glide: [[0.7, 150 * b]], a: 0.2, hold: 0.35, d: 0.2, peak: 0.34, bp: 420, q: 1.6, am: [23, 0.8] });
    tone(v, t + 1.05, { hz: 760, glide: [[0.5, 480]], a: 0.12, hold: 0.15, d: 0.35, peak: 0.07 }); tone(v, t + 1.05, { noise: 1, bp: 1100, q: 1, a: 0.12, hold: 0.1, d: 0.35, peak: 0.08 });
  };
  S.grab = function (t, o) {                  /* a gasp, then uh-OH: trouble, not a treat */
    var v = V('grab', t, o), m = minorNow() ? [75, 68] : [76, 69];
    tone(v, t, { noise: 1, bp: 900, q: 1.6, sweep: [[0.15, 2100]], a: 0.11, d: 0.05, peak: 0.42 });
    tone(v, t + 0.19, { type: 'triangle', hz: midiHz(m[0]), a: 0.006, hold: 0.04, d: 0.08, peak: 0.42 });
    tone(v, t + 0.34, { type: 'triangle', hz: midiHz(m[1]) * 1.04, glide: [[0.07, midiHz(m[1])]], a: 0.008, hold: 0.12, d: 0.18, peak: 0.46, vib: [7, 9] });
  };
  S.dropcake = function (t, o) { var v = V('dropcake', t, o), tt = t; for (var i = 0; i < 3; i++) { tone(v, tt, { hz: 520 - i * 40, glide: [[0.05, 300 - i * 20]], d: 0.08, peak: 0.4 - i * 0.12 }); tt += 0.16 - i * 0.04; } };
  S.rescue = function (t, o) { o.wet = 1; var v = V('rescue', t, o); tone(v, t, { hz: 500, glide: [[0.2, 1500]], a: 0.02, hold: 0.06, d: 0.14, peak: 0.2 }); [5, 7, 10].forEach(function (i, j) { bell(v, t + 0.12 + j * 0.07, penta(i), 0.24, 0.45); }); };
  S.stolen = function (t, o) {                /* wah, wah, wah, waaaaah (short form when they come in a row) */
    var v = V('stolen', t, o), ns = o.short ? [58, 53] : [60, 59, 58, 57], tt = t;
    ns.forEach(function (m, i) {
      var last = i === ns.length - 1, len = last ? 0.62 : 0.2, f = midiHz(m);
      tone(v, tt, { type: 'sawtooth', hz: f, glide: last ? [[0.3, f], [0.85, f * 0.84]] : null, a: 0.025, hold: len * 0.7, d: len * 0.4, peak: 0.34, lp: 420, q: 2.5,
        sweep: last ? [[0.12, 1350], [0.8, 380]] : [[0.08, 1350], [len, 420]], vib: last ? [5.5, 7] : null });
      tt += len + 0.09;
    });
    if (!o.short) tone(v, tt + 0.12, { hz: 620, glide: [[0.05, 880]], d: 0.05, peak: 0.12 });
  };
  S.poof = function (t, o) { var v = V('poof', t, o); puff(v, t, 900, 0.5, 0.28, 300); for (var i = 0; i < 3; i++) bell(v, t + 0.08 + i * 0.06, penta(8 + i), 0.07, 0.25); };
  S.scamper = function (t, o) { var v = V('scamper', t, o); for (var i = 0; i < 8; i++) tone(v, t + i * 0.055, { hz: i % 2 ? 620 : 500, glide: [[0.02, i % 2 ? 560 : 450]], a: 0.002, d: 0.03, peak: 0.26 * (1 - i / 10) }); };
  S.trip = function (t, o) { var v = V('trip', t, o); tone(v, t, { hz: 500, glide: [[0.16, 1150], [0.42, 420]], a: 0.02, hold: 0.22, d: 0.16, peak: 0.26 }); thump(v, t + 0.42, 170, 0.6, 0.16); };

  /* --- Capy and Sparkle --- */
  S.swing = function (t, o) { var v = V('swing', t, o); puff(v, t, 450, 0.45, 0.2, 1400); };
  S.pillow = function (t, o) { var v = V('pillow', t, o); thump(v, t, 190, 0.7, 0.15); tone(v, t, { noise: 1, lp: 1500, sweep: [[0.16, 350]], a: 0.004, d: 0.2, peak: 0.65 }); puff(v, t + 0.1, 2400, 0.08, 0.3); };
  S.bubbleOn = function (t, o) { var v = V('bubbleOn', t, o); tone(v, t, { hz: 230, glide: [[0.3, 700]], a: 0.03, hold: 0.12, d: 0.18, peak: 0.36, vib: [9, 22] }); };
  S.bubbleOff = function (t, o) { var v = V('bubbleOff', t, o); tone(v, t, { hz: 700, glide: [[0.04, 1500]], a: 0.002, d: 0.055, peak: 0.36 }); tone(v, t, { noise: 1, hp: 2200, a: 0.002, d: 0.025, peak: 0.2 }); };
  S.step = function (t, o) {
    o.low = 1; var v = V('step', t, o), k = o.kind, up = o.foot ? 1.12 : 1;
    if (k === 'boss') { thump(v, t, 95, 0.75, 0.16); tone(v, t + 0.04, { type: 'triangle', hz: 300, a: 0.02, d: 0.1, peak: 0.12, vib: [18, 26] }); }
    else if (k === 'springs') tone(v, t, { hz: 300 * up, glide: [[0.07, 560 * up]], d: 0.08, peak: 0.24 });
    else if (k === 'digger') { tone(v, t, { hz: 210 * up, glide: [[0.05, 130]], d: 0.06, peak: 0.36 }); tone(v, t, { type: 'triangle', hz: 480 * up, glide: [[0.05, 300]], d: 0.05, peak: 0.13 }); }
    else if (k) { tone(v, t, { hz: 880 * up, glide: [[0.03, 1080 * up]], a: 0.004, d: 0.035, peak: 0.16 }); }
    else { tone(v, t, { hz: 175 * up, glide: [[0.04, 105]], a: 0.004, d: 0.05, peak: 0.36 }); tone(v, t, { type: 'triangle', hz: 430 * up, glide: [[0.04, 300]], a: 0.004, d: 0.04, peak: 0.12 }); tone(v, t, { noise: 1, bp: 1000, q: 1, a: 0.004, d: 0.02, peak: 0.1 }); }
  };

  /* --- interface, presents --- */
  S.tap = function (t, o) { var v = V('tap', t, o); tone(v, t, { type: 'triangle', hz: 620, glide: [[0.03, 780]], a: 0.003, d: 0.045, peak: 0.3 }); };
  S.open = function (t, o) { var v = V('open', t, o); tone(v, t, { type: 'triangle', hz: penta(2), a: 0.004, d: 0.08, peak: 0.26 }); tone(v, t + 0.07, { type: 'triangle', hz: penta(5), a: 0.004, d: 0.13, peak: 0.26 }); };
  S.close = function (t, o) { var v = V('close', t, o); tone(v, t, { type: 'triangle', hz: penta(5), a: 0.004, d: 0.08, peak: 0.24 }); tone(v, t + 0.07, { type: 'triangle', hz: penta(2), a: 0.004, d: 0.13, peak: 0.24 }); };
  S.select = function (t, o) { var i = SF.TRAY ? SF.TRAY.indexOf(o.id) : 0, f = penta(2 + (Math.max(0, i) % 9)), v = V('select', t, o); tone(v, t, { hz: f, a: 0.004, d: 0.11, peak: 0.26 }); tone(v, t, { hz: f * 3, a: 0.003, d: 0.03, peak: 0.05 }); };
  S.moon = function (t, o) { o.wet = 1; var v = V('moon', t, o); bell(v, t, midiHz(77), 0.22, 1); bell(v, t + 0.14, midiHz(84), 0.18, 1.1); };
  S.photo = function (t, o) { var v = V('photo', t, o); [0, 0.09].forEach(function (d, i) { tone(v, t + d, { noise: 1, bp: 1900 - i * 600, q: 1.5, a: 0.003, d: 0.035, peak: 0.45 }); }); bell(v, t + 0.16, penta(7), 0.12, 0.3); };
  S.rewind = function (t, o) { var v = V('rewind', t, o); tone(v, t, { hz: 1100, glide: [[0.42, 330]], a: 0.03, hold: 0.2, d: 0.22, peak: 0.14, vib: [17, 90] }); puff(v, t, 1700, 0.12, 0.4, 500); };
  S.present = function (t, o) {               /* paper and a drum roll while the box lands */
    var v = V('present', t, o), i;
    for (i = 0; i < 3; i++) tone(v, t + i * 0.1, { noise: 1, bp: 2300 - i * 300, q: 1, a: 0.015, d: 0.05, peak: 0.16 });
    for (i = 0; i < 11; i++) tone(v, t + 0.42 + i * 0.055, { type: 'triangle', hz: 330, glide: [[0.03, 262]], a: 0.002, d: 0.04, peak: 0.12 + i * 0.02 });
  };
  S.tada = function (t, o) {                  /* the lid flies off */
    o.wet = 1; var v = V('tada', t, o), i;
    thump(v, t, 200, 0.5, 0.12); puff(v, t, 900, 0.3, 0.2, 2000);
    [65, 69, 72].forEach(function (m) { tone(v, t, { type: 'triangle', hz: midiHz(m), a: 0.008, d: 0.12, peak: 0.16 }); });
    [65, 69, 72, 77].forEach(function (m) { tone(v, t + 0.18, { type: 'triangle', hz: midiHz(m), a: 0.01, hold: 0.25, d: 0.6, peak: 0.16 }); });
    for (i = 0; i < 4; i++) bell(v, t + 0.24 + i * 0.07, midiHz([77, 81, 84, 89][i]), 0.12, 0.5);
  };
  S.unlock = function (t, o) { o.wet = 1; var n = clamp(num(o.n, 1), 1, 5), v = V('unlock', t, o); for (var i = 0; i < n + 2; i++) bell(v, t + i * 0.09, penta(4 + i), 0.2, 0.5); };
  S.sticker = function (t, o) { o.wet = 1; var v = V('sticker', t, o); tone(v, t, { noise: 1, bp: 1500, q: 1, a: 0.05, d: 0.03, peak: 0.24 }); thump(v, t + 0.1, 240, 0.6, 0.08); [5, 8, 10].forEach(function (i, j) { bell(v, t + 0.18 + j * 0.06, penta(i), 0.2, 0.45); }); };

  /* ------------------------------------------------------------ playing them */
  /* opts of a world sound: r (raider), h (hero) or x,y,z */
  function makeOpts(src) {
    var o = {}, k; if (src) for (k in src) o[k] = src[k];
    var b = src && (src.x != null ? src : src.r || src.h);
    if (b && b.x != null) { place(b.x, b.y, b.z, o); o.vol = num(o.vol, 1) * o.pvol; if (o.pan == null) o.pan = o.ppan; }
    return o;
  }
  /* ONE GESTURE, ONE SOUND. ui.js calls sfx() for some moments that game.js also announces as events, and one press can
   * be a tap, a card opening and a state change at once. Whoever speaks first, only the most telling one is heard. */
  var RANK = { tap: 1, open: 2, close: 2, select: 3, nope: 4, undo: 4, moon: 4, photo: 4, unlock: 4 }, BOX = 1.1;
  function quiet(name) { for (var i = 0; i < voices.length; i++) if (voices[i].name === name) { if (voices[i].t0 > now()) voices[i].t0 = now(); fadeVoice(voices[i], 0.02); } }
  function already(name, o) {
    var t = now(), k = RANK[name], dt = t - giftT;
    if (o && (o.x != null || o.r || o.h || o.i != null)) return false;             /* a sound out in the world */
    if ((name === 'drop' || name === 'unlock') && dt < BOX + 0.6) {                /* the box bursts: ta-daa is booked for 1.1 s; a tap can open it sooner */
      if (dt < BOX - 0.06) { quiet('present'); quiet('tada'); giftT = t - BOX; S.tada(t, {}); }
      return true;
    }
    if (name === 'select' && t - pickT < 1.2) return true;                         /* the picked toy goes into the hand: its chime is still ringing */
    if (name === 'unlock') pickT = t;
    if (!k) return false;
    if (t - ui1.t < 0.06) { if (k <= ui1.rank) return true; quiet(ui1.name); }
    ui1.rank = k; ui1.t = t; ui1.name = name; return false;
  }
  A.sfx = function (name, opts) {
    if (!ctx || A.muted || !S[name]) return;
    try { if (!already(name, opts) && gap('s:' + name + (opts && opts.id || ''), 0.035)) S[name](Math.max(num(opts && opts.t, 0), now()), makeOpts(opts)); } catch (e) { report('sfx ' + name + ': ' + e.message); }
  };
  function mouth(word, r, ev, vol, delay, arg) {      /* one raider talks at most every 0.35 s */
    if (!r || !gap('m:' + r.uid, 0.35)) return;
    var o = makeOpts({ x: num(r.x, num(ev && ev.x, NaN)), y: r.y, z: num(r.z, num(ev && ev.z, NaN)), vol: num(vol, 1), pitch: 0.96 + 0.08 * rnd() });
    say(word, r, now() + num(delay, 0), o, arg);
  }
  function heroMouth(h, happy, delay) { if (h && gap('hm', 0.5)) { var o = makeOpts({ h: h, vol: 0.8 }), v = V('say:' + (h.who || 'capy'), now() + num(delay, 0), o, 'voice'); if (v) heroSay(v, v.t0, h, happy); } }
  function hey(r) { return kindOf(r).hey; }

  /* plops: at most ~18 a second come out however fast they are asked for; the
   * note climbs the scale, turns at the top and comes back, a run gets softer */
  function run(name, n, cells, down) {
    var t = now(), w = walk;
    if (t - w.last > 0.6) { w.i = down ? 9 : 1; w.dir = down ? -1 : 1; w.run = 0; w.next = t; }
    w.last = t; if (w.next < t) w.next = t;
    for (var i = 0; i < Math.min(n, 9) && w.next - t < 0.3; i++) {
      var c = cells && cells[i], p = c == null ? null : typeof c === 'number' ? SF.XYZ(c) : c, o = { i: w.i, low: 1, vol: Math.max(0.65, 1 - w.run * 0.03) };
      if (p) { o.x = p[0] + 0.5; o.y = p[1]; o.z = p[2] + 0.5; }
      S[name](w.next, makeOpts(o)); w.next += 0.055; w.run++;
      if (w.i + w.dir > 10 || w.i + w.dir < 0) w.dir = -w.dir;
      w.i += w.dir;
    }
  }
  function count(ev) { return ev.cells ? ev.cells.length : num(ev.n, 1); }
  function at(ev, extra) { extra = extra || {}; if (ev.replay) extra.pitch = 0.8; extra.r = ev.r; extra.h = ev.h; if (ev.x != null) { extra.x = ev.x; extra.y = ev.y; extra.z = ev.z; } else if (ev.i != null && !ev.r && !ev.h) { var p = SF.XYZ(ev.i); extra.x = p[0] + 0.5; extra.y = p[1]; extra.z = p[2] + 0.5; } return extra; }

  var R = A.reactions = {
    raider: function (ev) { A.sfx(ev.r && ev.r.windup ? 'wind' : 'bush', at(ev)); mouth(hey(ev.r), ev.r, ev, 0.7, 0.35); },
    toy: function (ev) {
      if (!gap('toy' + ev.id + (ev.i || 0), 0.12)) return;
      A.sfx('toy', at(ev, { id: ev.id, vol: ev.first === false ? 0.75 : 1 }));
      if (ev.h) heroMouth(ev.h, true, 0.18);
      else if (ev.id === 'honey') mouth('oof', ev.r, ev, 0.8, 0.25);
      else if (ev.id !== 'bath' && ev.id !== 'bed') mouth(ev.id === 'tramp' || ev.id === 'soap' ? 'whee' : hey(ev.r), ev.r, ev, 0.85, ev.id === 'trapdoor' ? 0.3 : 0.14);
    },
    /* toy, star, chain and sticker come in one tick: first the joke, then the bells, one after the other */
    star: function (ev) { A.sfx('star', at(ev, { n: ev.n, t: now() + 0.2 })); },
    refuse: function (ev) { A.sfx('refuse', at(ev)); mouth('hee', ev.r, ev, 0.6, 0.35); },
    chain: function (ev) { A.sfx('chain', { n: ev.n, t: now() + 0.42 }); },
    push: function (ev) { A.sfx('push', at(ev)); },
    squeeze: function (ev) { A.sfx('squeeze', at(ev)); },
    restore: function (ev) { if (gap('restore', 0.07)) A.sfx('restore', at(ev, { pitch: ev.dawn ? 1 + 0.06 * (walk.back = ((walk.back || 0) + 1) % 8) : 1, vol: ev.dawn ? 0.6 : 1 })); },
    door: function (ev) { A.sfx(ev.open === false ? 'shut' : 'creak', at(ev, { vol: ev.h ? 0.5 : 0.8 })); },
    jam: function (ev) { A.sfx('jam', at(ev)); mouth('strain', ev.r, ev, 0.9, 0.5); },
    fly: function (ev) { if (ev.id !== 'pillow') A.sfx('whoosh', at(ev, { vol: 0.7 })); },
    land: function (ev) { A.sfx('land', at(ev, { vol: 0.45 + 0.12 * clamp(num(ev.fell, 0), 0, 4) })); },
    bonk: function (ev) { A.sfx('bonk', at(ev)); mouth('oof', ev.r, ev, 0.8, 0.08); },
    bigfall: function (ev) { A.sfx('bigfall', at(ev)); },
    swing: function (ev) { A.sfx('swing', at(ev, { vol: 0.8 })); },
    pillow: function (ev) { A.sfx('pillow', at({ r: ev.r || ev.h })); mouth(hey(ev.r), ev.r, ev, 1, 0.07); },
    grab: function (ev) { A.sfx('grab', at(ev)); mouth('hee', ev.r, ev, 0.8, 0.62); },
    dropcake: function (ev) { A.sfx('dropcake', at(ev)); mouth('aww', ev.r, ev, 0.7, 0.2); },
    rescue: function (ev) { A.sfx('rescue', at(ev)); heroMouth(ev.h, true, 0.2); },
    stolen: function () { var again = !gap('stolenLong', 2.4); if (gap('stolen', 0.5)) A.sfx('stolen', { short: again, vol: again ? 0.7 : 0.9 }); },
    sleep: function (ev) { A.sfx('toy', at(ev, { id: 'bed', vol: 0.7 })); mouth('yawn', ev.r, ev, 0.8, 0.1); },
    full: function (ev) { A.sfx('full', at(ev)); mouth('giggle', ev.r, ev, 1, 0.12); },
    gone: function (ev) {
      if (ev.how === 'home') A.sfx('scamper', at(ev)); else if (ev.how === 'puff') A.sfx('poof', at(ev));
      else if (ev.how === 'trip') { A.sfx('trip', at(ev)); mouth('giggle', ev.r, ev, 0.9, 0.6); }
    },
    windupEnd: function (ev) { A.sfx('unwind', at(ev)); },
    bubble: function (ev) { A.sfx(ev.on === false ? 'bubbleOff' : 'bubbleOn', at(ev, { vol: 0.8 })); },
    step: function (ev) {
      var b = ev.r || ev.h; if (!b || !gap('st' + (ev.r ? b.uid : b.who), 0.09) || !gap('stAll', 0.03)) return;
      var key = ev.r ? 'r' + b.uid : b.who; feet[key] = !feet[key];
      A.sfx('step', at(ev, { kind: ev.r ? b.kind || 'tiptoe' : '', foot: feet[key], vol: ev.r ? 0.55 : 0.4, id: key }));
    },
    nightOver: function () { /* SILENT */ },
    placed: function (ev) {
      var c = ev.cells || [], o = { id: ev.id }, p = c[0], sp = ev.special;
      if (p != null) { p = typeof p === 'number' ? SF.XYZ(p) : p; o.x = p[0] + 0.5; o.y = p[1]; o.z = p[2] + 0.5; }
      if (sp === 'turn') { A.sfx('turn', o); return; }
      run('plop', count(ev), c, false);
      if (sp === 'roof') A.sfx('roof', o);
      else if (MINI[sp === 'stand' ? 'stand' : ev.id] && gap('mini' + ev.id, 0.16)) { if (sp === 'stand') o.id = 'stand'; o.t = now() + 0.05; o.vol = 0.8; A.sfx('piece', o); }
    },
    removed: function (ev) { run('pluck', count(ev), ev.cells, true); },
    drop: function (ev) { if (ev.intro) A.sfx('piece', { id: 'stand' }); else if (gap('drop', 0.1)) A.sfx('drop', at({ i: typeof ev.to === 'number' ? ev.to : null, x: ev.to && ev.to.length ? ev.to[0] + 0.5 : null, y: ev.to && ev.to[1], z: ev.to && ev.to[2] + 0.5 })); },
    room: function () { if (gap('room', 0.4)) A.sfx('room'); },
    balloon: function (ev) { A.sfx(ev.on === false ? 'balloonOff' : 'balloonUp'); },
    undo: function () { A.sfx('undo'); },
    nope: function () { if (gap('nope', 0.3)) A.sfx('nope'); },
    select: function (ev) { A.sfx('select', { id: ev.id }); },
    paint: function (ev) { run('paint', count(ev), ev.cells, false); },
    present: function () { if (gap('present', 1)) { A.sfx('present'); giftT = now(); S.tada(giftT + BOX, {}); } },
    unlock: function () { /* SILENT */ },
    sticker: function () { A.sfx('sticker', { t: now() + 0.95 }); },
    ui: function (ev) { if (ev.what !== 'photo') A.sfx(ev.what === 'open' ? 'open' : ev.what === 'close' ? 'close' : 'tap'); },
    state: function (ev) { onState(ev.state, SF.game); }
  };
  var feet = {};
  if (SF.events) SF.events.on('*', function (ev, type) {
    if (!ctx || !R[type] || (SF.game && SF.game.warping)) return;
    try { R[type](ev || {}); } catch (e) { report(type + ': ' + e.message); }
  });

  /* what a body keeps doing: act -> [sound, first after s, then every s] */
  var LOOPS = A.LOOPS = {
    bathe: ['hum', 0.75, 1.75], sleep: ['snore', 1.1, 3.1], nap: ['snore', 0.3, 3.1], stuck: ['strain', 0.6, 1.05], giggle: ['giggle', 0.8, 0.9], run: ['giggle', 0.7, 2.1],
    clamber: ['climb', 0, 0.34], dig: ['dig', 0, 0.24], push: ['strain', 0.15, 0.8], door: ['knock', 0, 9], float: ['parasol', 0, 9], jump: ['spring', 0, 9] };
  function chatter(key, b, isHero, t) {
    var m = bodies[key] || (bodies[key] = { act: null, next: 0, n: 0, seen: 0 }), L = LOOPS[b.act];
    m.seen = stamp;
    if (b.act !== m.act) { m.act = b.act; m.n = 0; m.next = t + (L ? L[1] : 0); }
    if (!L || t < m.next) return;
    m.next = t + L[2]; var n = m.n++, w = L[0];
    if (isHero) { if (w === 'snore') A.sfx('snore', { h: b, vol: 0.35, pitch: 1.5, id: key }); return; }
    if (SAY[w]) mouth(w, b, null, w === 'hum' ? 0.85 : w === 'giggle' ? 0.8 : 0.6, 0, n + (b.uid | 0));
    else if (w === 'climb') A.sfx(b.kind === 'climber' ? 'sucker' : 'scrabble', { r: b, vol: 0.6, low: 1 });
    else A.sfx(w, { r: b, vol: w === 'snore' ? 0.5 : 0.7, low: 1 });
  }

  /* ------------------------------------------------------------ the tune */
  /* One bar = def.per eighth tokens: a note, '-' hold, '.' rest. chords: 1 or 2
   * per bar. form: section names, one string per pass, cycled. voices: lead
   * instruments per section, rotated every pass. bass tokens R 3 5 8 = chord
   * tones. drums: layer -> {drum: 16 steps, x hit, o soft}. Composed for this game. */
  var DAY = {
    name: 'Snack Fort', vol: 0.5, per: 8, bpm: 88, swing: 0.24, bass: 'round', bassPattern: 'R - - . 5 - - .|R - - 5 8 - 5 .', stac: 0.95,
    sections: {
      I: { chords: 'F|Bb|F|C', lead: '. . . . . . . .|. . . . . . . .|. . . . . . . .|. . . . . . A4 Bb4' },
      A: { chords: 'F|Dm|Bb|C|F|Dm|Gm C|F', lead: 'C5 - A4 C5 D5 - C5 -|A4 - F4 G4 A4 - - .|Bb4 - D5 Bb4 A4 - G4 -|G4 A4 Bb4 G4 C5 - - .|C5 - A4 C5 D5 - C5 -|F5 - D5 C5 A4 - - .|Bb4 A4 G4 - A4 G4 E4 -|F4 - - - . . . .' },
      A2: { chords: 'F|Dm|Bb|C|F|Dm|Gm C|F', lead: 'C5 - A4 C5 D5 - C5 -|A4 - F4 G4 A4 - . .|Bb4 - D5 Bb4 F5 - D5 -|C5 - Bb4 G4 C5 - - .|C5 - A4 C5 D5 - F5 -|A5 - F5 D5 C5 - - .|D5 - Bb4 - C5 Bb4 G4 E4|F4 - A4 C5 F5 - - .' },
      B: { chords: 'Bb|F|Gm|Dm|Bb|F|Gm|C', lead: 'D5 - - C5 D5 - F5 -|C5 - - A4 C5 - - .|Bb4 - - A4 Bb4 - D5 -|A4 - - - . . . .|D5 - - C5 D5 - F5 -|C5 D5 C5 A4 F4 - - .|G4 A4 Bb4 C5 D5 - Bb4 -|C5 - - - - - . .' },
      C: { chords: 'Dm|Am|Bb|F|Gm|Dm|Gm|C', lead: 'F5 - - - E5 - D5 -|E5 - - - C5 - - .|D5 - - - C5 - Bb4 -|C5 - - - A4 - - .|Bb4 - D5 - G5 - F5 -|F5 - D5 - A4 - - .|Bb4 - A4 - G4 - Bb4 -|C5 - - - . . . .' },
      D: { chords: 'F|Bb|F|C|F|Bb|Gm C|F', lead: '. . . . . . . .|. . . . F5 - D5 .|. . . . . . . .|. . . . E5 - G5 .|. . . . . . . .|. . . . D5 - F5 .|. . Bb4 - . . G4 -|F4 - - - . . . .' },
      E: { chords: 'F|C|Dm|Bb|F|C|Bb|C F', lead: 'F4 A4 C5 . A4 C5 F5 .|E5 - C5 . G4 - C5 .|D5 F5 D5 . A4 - D5 .|D5 C5 Bb4 . F4 - - .|F4 A4 C5 . A4 C5 F5 .|E5 - C5 D5 E5 - G5 .|F5 - D5 - C5 - Bb4 -|G4 A4 Bb4 G4 F4 - - .' } },
    form: ['I A A2 D B A2 C E A2', 'D A B C A2 E D B A2'],
    voices: { I: ['kalimba'], A: ['kalimba', 'box', 'uke'], A2: ['flute', 'kalimba', 'box'], B: ['uke', 'flute', 'kalimba'], C: ['hum', 'flute', 'hum'], D: ['box', 'kalimba', 'flute'], E: ['marimba', 'uke', 'marimba'] },
    drums: { shaker: { sh: 'o.x.o.x.o.x.o.xo' }, beat: { k: 'x.......o.x.....', br: '....x.......x...' } },
    fill: { bo: '........o.x.o.x.' } };
  var NIGHT_CHORD = { F: 'Fm', Dm: 'Db', Bb: 'Bbm', C: 'C', Gm: 'Eb', Am: 'Ab' };           /* Eb, not G dim: with the tune on top it is a warm Eb7; the tritone bass was creepy */
  function nightNote(m, chord) { var pc = m % 12; return pc === 9 || ((pc === 2 || pc === 4) && chord !== 'C') ? m - 1 : m; }       /* D and E stay bright over C */
  /* same tune, F minor, on tiptoe */
  function nightOf(d) {
    var n = { name: 'Tiptoe Fort', vol: 0.95, per: 8, bpm: 104, swing: 0.34, minor: true, bass: 'pizzbass', bassPattern: 'R . 5 . R . 5 .|R . 5 . 8 . 5 3', stac: 0.4, tip: true, sections: {}, form: ['N A A2 D B A2 E', 'D A B C A2 E', 'N E A C A2 B'],
      voices: { N: ['pizz'], A: ['pizz'], A2: ['pizz', 'marimba'], B: ['marimba', 'pizz'], C: ['pizz'], D: ['pizz'], E: ['pizz', 'marimba'] },
      drums: { snap: { sn: '....x.......x...' }, brush: { sh: '..o...o...o...oo' }, bongo: { bo: 'x..o..x.o..o..x.' }, busy: { sh: 'oxoxoxoxoxoxoxox', tk: '..x...x...x...x.' }, belly: { be: 'X..x..X.x..x..X.', k: 'x.......x.......' } }, fill: { tk: '........x.x.xxxx' } };
    n.sections.N = { lead: '. . . . . . . .|. . . . . . A4 Bb4', chords: 'F|C', night: true };
    for (var k in d.sections) if (k !== 'I') n.sections[k] = { lead: d.sections[k].lead, chords: d.sections[k].chords, night: true };
    return n;
  }
  var SONGS = A.SONGS = {
    day: DAY, night: nightOf(DAY),
    lullaby: { name: 'Quiet Night', vol: 0.45, per: 6, bpm: 84, swing: 0, bass: 'round', bassPattern: 'R - - - - -', stac: 1, sections: {
      L: { chords: 'F|Bb|C|F', lead: 'C5 - - A4 C5 -|D5 - - C5 Bb4 -|G4 - A4 - Bb4 -|A4 - - - - -' },
      M: { chords: 'F|Bb|C|F', lead: 'C5 - - A4 C5 -|F5 - - D5 C5 -|Bb4 - G4 - E4 -|F4 - - - - -' } }, form: ['L M'], voices: { L: ['box'], M: ['box'] }, drums: {} } };

  var PCS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function noteToMidi(s) { var m = /^([A-G])([#b]?)(\d)$/.exec(s); return m ? 12 * (+m[3] + 1) + PCS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) : NaN; }
  function parseChord(s) {
    var m = /^([A-G])([#b]?)(m|dim)?$/.exec(s); if (!m) throw new Error('bad chord ' + s);
    var root = (PCS[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12, iv = m[3] === 'm' ? [0, 3, 7] : m[3] === 'dim' ? [0, 3, 6] : [0, 4, 7];
    return { name: s, root: root, iv: iv, midis: iv.map(function (i) { return 55 + (root + i - 7 + 12) % 12; }).sort(function (a, b) { return a - b; }) };
  }
  A.noteToMidi = noteToMidi;
  /* -> {bars, n (eighths), lead[], bass[], pad[], second[] : {midi|midis, len} or null per eighth, chords[]} */
  function compile(def, name) {
    var sec = def.sections[name], per = def.per, lb = sec.lead.split('|'), cb = sec.chords.split('|'), n = lb.length * per, tok = [], ch = [], i, b, len;
    if (lb.length !== cb.length) throw new Error(name + ': lead and chord bars differ');
    for (b = 0; b < lb.length; b++) {
      var tk = lb[b].trim().split(/\s+/), cs = cb[b].trim().split(/\s+/);
      if (tk.length !== per) throw new Error(name + ' bar ' + (b + 1) + ': ' + tk.length + ' tokens');
      for (i = 0; i < per; i++) { tok.push(tk[i]); var c = cs[cs.length > 1 && i >= per / 2 ? 1 : 0]; ch.push(parseChord(sec.night ? NIGHT_CHORD[c] : c)); }
    }
    var out = { bars: lb.length, n: n, chords: ch, lead: [], bass: [], pad: [], second: [] }, pats = def.bassPattern.split('|').map(function (p) { return p.trim().split(/\s+/); }), prev = 62;
    for (i = 0; i < n; i++) {
      var o = null, bs = null, p = null, s2 = null;
      if (tok[i] !== '-' && tok[i] !== '.') {
        var m = noteToMidi(tok[i]); if (!isFinite(m)) throw new Error(name + ': bad note ' + tok[i]);
        for (len = 1; i + len < n && tok[i + len] === '-';) len++;
        o = { midi: sec.night ? nightNote(m, ch[i].name) : m, len: len };
      }
      var pt = pats[Math.floor(i / per) % pats.length], x = pt[i % per];
      if (x !== '-' && x !== '.') {
        var root = 36 + ch[i].root; if (root < 41) root += 12;
        for (len = 1; i % per + len < per && pt[i % per + len] === '-';) len++;
        bs = { midi: root + (x === '8' ? 12 : ch[i].iv[x === '3' ? 1 : x === '5' ? 2 : 0]), len: len };
      }
      if (i % per === 0 || ch[i].name !== ch[i - 1].name) {
        for (len = 1; (i + len) % per !== 0 && ch[i + len] && ch[i + len].name === ch[i].name;) len++;
        p = { midis: ch[i].midis, len: len };
        s2 = { midi: 0, len: len };
      }
      out.lead.push(o); out.bass.push(bs); out.pad.push(p); out.second.push(s2);
    }
    /* hummed second voice: the nearest chord tone that stays under the tune and does not rub against it */
    out.second.forEach(function (s2, i) {
      if (!s2) return; var best = 0, low = 1e9;
      ch[i].iv.forEach(function (iv, j) {
        for (var q = 48 + ch[i].root + iv; q < 73; q += 12) {
          if (q < 57) continue; var cost = Math.abs(q - prev) + (j ? 0 : 1.5), e;
          for (e = i; e < i + s2.len; e++) if (out.lead[e]) { var df = out.lead[e].midi - q; if (df < 0) cost += 3; else if (df === 1 || df === 2) cost += 2 * Math.min(2, out.lead[e].len); }
          if (cost < low) { low = cost; best = q; }
        }
      });
      s2.midi = best; prev = best;
    });
    return out;
  }
  A.compile = compile;
  var compiled = {};
  function section(id, name) { var k = id + '/' + name; return compiled[k] || (compiled[k] = compile(SONGS[id], name)); }

  /* ------------------------------------------------------------ instruments (v, t, hz, seconds) */
  /* the string's overtones: small speakers cannot play a bass note itself, the ear fills it in from these */
  function over(v, t, f, pk, d) { pk *= clamp((190 - f) / 90, 0, 1); if (pk < 0.02) return; tone(v, t, { hz: f * 4, a: 0.004, d: d, peak: pk }); tone(v, t, { hz: f * 3, a: 0.005, d: d * 1.2, peak: pk * 0.7 }); }
  var INST = A.INSTRUMENTS = {
    kalimba: function (v, t, f, d) { tone(v, t, { hz: f, a: 0.004, d: 0.35 + d * 0.5, peak: 0.42 }); tone(v, t, { hz: f * 2.98, a: 0.002, d: 0.09, peak: 0.07 }); tone(v, t, { type: 'triangle', hz: f * 0.5, a: 0.004, d: 0.08, peak: 0.08 }); },
    box: function (v, t, f, d) { tone(v, t, { hz: f * 2, a: 0.003, d: 0.45 + d * 0.5, peak: 0.26 }); tone(v, t, { type: 'triangle', hz: f, a: 0.004, d: 0.3 + d * 0.3, peak: 0.24 }); },
    uke: function (v, t, f, d) { tone(v, t, { type: 'triangle', hz: f, a: 0.004, d: 0.18 + d * 0.6, peak: 0.55, lp: f * 5, sweep: [[0.2, f * 1.6]] }); tone(v, t, { noise: 1, bp: 1500, q: 1.5, a: 0.002, d: 0.015, peak: 0.05 }); },
    marimba: function (v, t, f) { tone(v, t, { hz: f, a: 0.003, d: 0.26, peak: 0.55 }); tone(v, t, { hz: f * 3.9, a: 0.002, d: 0.045, peak: 0.1 }); },
    flute: function (v, t, f, d) { tone(v, t, { hz: f * 0.985, glide: [[0.05, f]], a: 0.045, hold: d * 0.6, d: d * 0.4 + 0.1, peak: 0.2, vib: [4.8, f * 0.006] }); tone(v, t, { type: 'triangle', hz: f, a: 0.05, hold: d * 0.5, d: d * 0.4 + 0.05, peak: 0.05 }); },
    hum: function (v, t, f, d) { tone(v, t, { type: 'triangle', hz: f * 0.98, glide: [[0.07, f]], a: 0.07, hold: d * 0.65, d: d * 0.35 + 0.12, peak: 0.25, lp: 850, q: 1.2, vib: [5, f * 0.007] }); },
    pizz: function (v, t, f) { tone(v, t, { type: 'triangle', hz: f, a: 0.003, d: 0.2, peak: 0.5, lp: f * 5, sweep: [[0.12, f * 1.4]] }); tone(v, t, { hz: f * 2, a: 0.002, d: 0.05, peak: 0.1 }); },
    round: function (v, t, f, d) { tone(v, t, { type: 'triangle', hz: f, a: 0.012, hold: d * 0.5, d: d * 0.5 + 0.08, peak: 0.42, lp: 620 }); over(v, t, f, 0.24, 0.12 + d * 0.4); },
    pizzbass: function (v, t, f) { tone(v, t, { type: 'triangle', hz: f, a: 0.004, d: 0.26, peak: 0.55, lp: 900, sweep: [[0.15, 260]] }); over(v, t, f, 0.28, 0.14); },
    tuba: function (v, t, f, d) { tone(v, t, { type: 'sawtooth', hz: f * 0.95, glide: [[0.04, f]], a: 0.03, hold: d * 0.4, d: 0.14, peak: 0.32, lp: 640, q: 1.5 }); },
    reed: function (v, t, f, d) { tone(v, t, { type: 'square', hz: f * 0.92, glide: [[0.05, f]], a: 0.02, hold: d * 0.7, d: d * 0.3 + 0.06, peak: 0.17, lp: 1700, vib: [6.5, f * 0.014] }); }
  };
  function chordVoice(v, t, ms, d, style) {
    for (var i = 0; i < ms.length; i++) {
      if (style === 'pad') tone(v, t, { type: 'triangle', hz: midiHz(ms[i]), detune: i * 5 - 5, a: 0.18, hold: Math.max(0, d - 0.3), d: 0.4, peak: 0.12, lp: 1100 });
      else tone(v, t + i * 0.012, { type: 'triangle', hz: midiHz(ms[i] + 12), a: 0.003, d: 0.12, peak: 0.15, lp: 2200 });
    }
  }
  var DRUM = A.DRUMS = {
    sh: function (v, t, a) { tone(v, t, { noise: 1, bp: 3800, q: 1.4, a: 0.012, d: 0.045, peak: 0.24 * a }); },
    br: function (v, t, a) { tone(v, t, { noise: 1, bp: 1700, q: 0.7, a: 0.008, d: 0.11, peak: 0.36 * a }); },
    k: function (v, t, a) { tone(v, t, { hz: 120, glide: [[0.1, 52]], a: 0.004, d: 0.17, peak: 0.55 * a }); tone(v, t, { type: 'triangle', hz: 460, glide: [[0.04, 240]], a: 0.002, d: 0.05, peak: 0.26 * a }); },
    sn: function (v, t, a) { tone(v, t, { noise: 1, bp: 1900, q: 3, a: 0.002, d: 0.045, peak: 0.6 * a }); },
    bo: function (v, t, a) { tone(v, t, { hz: 330, glide: [[0.06, 235]], a: 0.003, d: 0.1, peak: 0.3 * a }); },
    tk: function (v, t, a) { tone(v, t, { hz: 1250, a: 0.002, d: 0.03, peak: 0.16 * a }); },
    be: function (v, t, a) { tone(v, t, { hz: 155, glide: [[0.05, 98], [0.22, 74]], a: 0.004, d: 0.26, peak: 0.6 * a, vib: [17, 7] }); tone(v, t, { type: 'triangle', hz: 470, glide: [[0.06, 300]], a: 0.003, d: 0.13, peak: 0.45 * a }); }
  };

  /* ------------------------------------------------------------ sequencer */
  var MVOL = { lead: 1, bass: 0.68, pad: 0.4, second: 0.55, chick: 0.8, glock: 0.45, tuba: 0.7, sting: 0.45 };
  A.MVOL = MVOL;
  function logNote(part, midi, t, id) { A.noteLog.push({ part: part, midi: midi, t: t, song: id }); if (A.noteLog.length > 3000) A.noteLog.shift(); }
  function mNote(s, inst, part, midi, t, dur, vol) {
    var v = newVoice('m:' + part, 'music', t, { dest: part === 'lead' || part === 'glock' ? s.wet : s.gain, vol: MVOL[part] * vol });
    if (v) { INST[inst](v, t, midiHz(midi), dur); logNote(part, midi, t, s.id); }
  }
  function activeRaiders(g) { var S1 = g && g.S, n = 0; if (S1 && S1.mode !== 'day' && S1.raiders) for (var i = 0; i < S1.raiders.length; i++) if (S1.raiders[i].going !== 'gone') n++; return n; }
  function bossHere(g) { var S1 = g && g.S; if (S1 && S1.mode !== 'day' && S1.raiders) for (var i = 0; i < S1.raiders.length; i++) if (S1.raiders[i].kind === 'boss' && S1.raiders[i].going !== 'gone') return true; return false; }
  function layersFor(id, g, boss, L) {
    var f = g && g.fort, c = f ? num(f.count, 0) : 0, r = f && f.rooms ? f.rooms.length : 0, n = activeRaiders(g), night = id === 'night', day = id === 'day';
    L.shaker = day && c >= 6; L.chick = (day && c >= 25) || (night && n >= 6); L.second = day && r >= 1; L.beat = day && c >= 80; L.glock = day && (r >= 3 || c >= 200);
    L.snap = night && (n >= 1 || boss); L.brush = night && n >= 2 && n < 6; L.bongo = night && n >= 4 && !boss; L.busy = night && n >= 6; L.belly = L.tuba = night && boss;
    return L;
  }
  A.layersFor = layersFor;
  function startSong(id, t0, boss) {
    var def = SONGS[id], g = gainNode(def.vol), w = gainNode(def.vol);                 /* w: melodies, also into the echo */
    g.connect(mix.bus.music); w.connect(mix.bus.music); w.connect(mix.echo);
    seq = { id: id, def: def, gain: g, wet: w, t0: t0, next: t0, step: 0, pass: turns[id] = (turns[id] == null ? -1 : turns[id]) + 1, si: 0, sec: null, end: Infinity, boss: !!boss, L: layersFor(id, SF.game, boss, {}), lead: null, rng: new SF.RNG(5) };
    enterSection(seq); A.songId = id === 'night' && boss ? 'boss' : id;
  }
  function enterSection(s) {
    var names = s.def.form[s.pass % s.def.form.length].split(' ');
    if (s.si >= names.length) { s.si = 0; s.pass++; names = s.def.form[s.pass % s.def.form.length].split(' '); }
    var nm = names[s.si], vs = s.def.voices[nm];
    for (var again = 0, i = 0; i < s.si; i++) if (names[i] === nm) again++;
    s.name = nm; s.sec = section(s.id, nm); s.lead = vs[(s.pass + again) % vs.length]; s.step = 0;                    /* a section that comes back in the same pass changes hands */
  }
  function stepLen(s) { return 60 / s.def.bpm / 4; }
  /* the first beat of s that is at least 60 ms away */
  function nextBeat(s) {
    var st = stepLen(s) * 4, t = s.next - (s.step % 4) * stepLen(s), m = now() + 0.06;
    if (s.t0 > m) return m;
    t -= Math.floor((t - m) / st) * st;
    return t < m ? t + st : t;
  }
  /* let the old tune run to T, then fade it */
  function leave(s, T, fade) {
    s.end = T; [s.gain, s.wet].forEach(function (g) { g.gain.cancelScheduledValues(now()); setAt(g.gain, s.def.vol, T); linTo(g.gain, 0, T + fade); });
    outgoing.push(s);
  }
  A.music = function (id) {
    if (id && !SONGS[id] && id !== 'boss') return;
    if (id === 'night' && SF.game && (SF.game.quiet || (SF.game.S && SF.game.S.quiet))) id = 'lullaby';
    A.songWanted = id || null; bossAsked = id === 'boss';
    if (!ctx) return;
    try {
      var song = id === 'boss' ? 'night' : id;
      if (seq && seq.id === song) { seq.boss = bossAsked; A.songId = id; return; }              /* the layer joins at the next bar */
      if (!seq && !id) return;
      var from = seq, T = from ? nextBeat(from) : now() + 0.08;
      if (from) { leave(from, T, id ? 0.35 : 0.6); seq = null; A.songId = null; }
      if (!id) return;
      if (from) {
        if (from.id === 'day' && song !== 'day') T += sting('dusk', T);
        else if (from.id !== 'day' && song === 'day') T += sting('dawn', T);
      }
      startSong(song, T, bossAsked);
    } catch (e) { report('music: ' + e.message); }
  };
  function scheduleStep(s, t) {
    var d = s.def, per = d.per * 2, st = stepLen(s), inBar = s.step % per, bar = Math.floor(s.step / per), e = s.step >> 1, L = s.L, c = s.sec, ed = st * 2, k, tt;
    if (inBar === 0) layersFor(s.id, SF.game, s.boss, L);
    tt = t + (inBar % 4 === 2 ? d.swing * st : 0);
    var breath = s.name === 'D' || s.name === 'I' || s.name === 'N';
    if (s.step % 2 === 0) {
      var n = c.lead[e], b = c.bass[e], p = c.pad[e], q = c.second[e], x = s.rng.next(), y = s.rng.next();       /* same number of draws every step */
      if (n) {
        var vol = (inBar % 8 === 0 ? 1 : 0.86) * (0.94 + 0.12 * y);
        mNote(s, s.lead, 'lead', n.midi, tt, n.len * ed * d.stac, vol);
        if (d.tip && n.len >= 3) mNote(s, 'pizz', 'lead', n.midi - 12, tt + 2 * ed, ed * 0.4, 0.45);              /* tip ... toe */
        else if (!d.tip && s.pass > 0 && n.len >= 2 && x < 0.14 && s.lead !== 'hum') mNote(s, s.lead, 'lead', n.midi + 12, tt + ed, ed * 0.6, 0.3);   /* now and then an echo above */
        if (L.glock && (s.name === 'A2' || s.name === 'E')) mNote(s, 'box', 'glock', n.midi, tt, ed, vol);          /* the box itself sounds an octave up */
      }
      if (b) { mNote(s, d.bass, 'bass', b.midi, tt, b.len * ed * 0.92, inBar ? 0.85 : 1); if (L.tuba && inBar % 8 === 0) mNote(s, 'tuba', 'tuba', b.midi - (b.midi > 46 ? 12 : 0), tt, ed * 2, 1); }
      if (p && !d.tip) { var v = newVoice('m:pad', 'music', tt, { dest: s.gain, vol: MVOL.pad }); if (v) { chordVoice(v, tt, p.midis, p.len * ed, 'pad'); logNote('pad', p.midis[0], tt, s.id); } }
      if (q && L.second && s.lead !== 'hum') mNote(s, 'hum', 'second', q.midi, tt, q.len * ed * 0.95, breath ? 1.2 : 1);
      if (L.chick && !breath && (inBar === 4 || inBar === 12 || (inBar === 14 && bar % 2))) { var w = newVoice('m:chick', 'music', tt, { dest: s.gain, vol: MVOL.chick }); if (w) { chordVoice(w, tt, c.chords[e].midis, 0.1, 'chick'); logNote('chick', c.chords[e].midis[0], tt, s.id); } }
    }
    for (k in d.drums) if (L[k] && !(breath && k === 'beat')) hits(s, d.drums[k], inBar, tt);
    if (d.fill && bar === c.bars - 1 && (L.beat || L.bongo || L.belly)) hits(s, d.fill, inBar, tt);
  }
  function hits(s, pats, inBar, t) {
    for (var k in pats) {
      var ch = pats[k].charAt(inBar); if (ch === '.' || !ch) continue;
      var v = newVoice('m:' + k, 'music', t, { dest: s.gain, vol: 1 });
      if (v) { DRUM[k](v, t, ch === 'X' ? 1 : ch === 'x' ? 0.8 : 0.45); A.drumCount[k] = (A.drumCount[k] || 0) + 1; }
    }
  }
  function advance(s, t) {
    if (s.next < t - 0.02) { var lag = Math.ceil((t + 0.02 - s.next) / stepLen(s)); s.next += lag * stepLen(s); }      /* a stall: rejoin on the grid, never in the past */
    var guard = 0;
    while (s.next < t + LOOKAHEAD && s.next < s.end - 0.01 && guard++ < 40) {
      scheduleStep(s, s.next); s.next += stepLen(s);
      if (++s.step >= s.sec.n * 2) { s.si++; enterSection(s); }
    }
  }
  function runSeq() {
    var t = now();
    if (seq) advance(seq, t);
    for (var i = outgoing.length - 1; i >= 0; i--) {
      var s = outgoing[i];
      if (t < s.end) advance(s, t);
      else if (t > s.end + 2.5) { s.gain.disconnect(); s.wet.disconnect(); outgoing.splice(i, 1); }
    }
  }

  /* ------------------------------------------------------------ dusk and dawn stings: [at s, instrument, midi, seconds, vol] */
  var STINGS = A.STINGS = {
    dusk: { len: 1.8, notes: [[0, 'box', 84, 0.3, 0.9], [0.12, 'box', 80, 0.3, 0.85], [0.24, 'box', 77, 0.3, 0.8], [0.36, 'box', 72, 0.3, 0.8], [0.48, 'box', 68, 0.3, 0.75], [0.6, 'box', 65, 0.6, 0.8],
      [0, 'hum', 53, 1.3, 0.8], [0.6, 'hum', 60, 0.8, 0.5]] },
    /* cock-a-doodle-DOOO on a toy reed, over a warm F */
    dawn: { len: 2.6, notes: [[0, 'reed', 72, 0.11, 0.9], [0.16, 'reed', 72, 0.09, 0.8], [0.3, 'reed', 77, 0.14, 0.9], [0.5, 'reed', 81, 0.75, 1], [1.28, 'reed', 77, 0.3, 0.7],
      [0.5, 'box', 77, 0.6, 0.7], [0.62, 'box', 81, 0.6, 0.65], [0.74, 'box', 84, 0.8, 0.6], [1.3, 'kalimba', 72, 0.4, 0.7], [1.62, 'kalimba', 69, 0.4, 0.7], [1.94, 'kalimba', 67, 0.3, 0.65], [2.26, 'kalimba', 70, 0.3, 0.7],
      [0, 'hum', 53, 1.8, 0.8], [0.1, 'hum', 57, 1.7, 0.5], [0.2, 'hum', 60, 1.6, 0.5]] } };
  function sting(name, t) {
    var st = STINGS[name];
    st.notes.forEach(function (n) { var v = newVoice('m:sting', 'music', t + n[0], { vol: n[4] * MVOL.sting, wet: n[1] !== 'hum' }); if (v) { INST[n[1]](v, t + n[0], midiHz(n[2]), n[3]); logNote('sting', n[2], t + n[0], name); } });
    if (name === 'dusk') { var o = V('owl', t + 0.95, { vol: 0.5, wet: 1, pan: 0.3 }); [0, 0.3, 0.44].forEach(function (d, i) { tone(o, t + 0.95 + d, { hz: 350, glide: [[0.05, 390], [i ? 0.22 : 0.12, 340]], a: 0.03, hold: i === 2 ? 0.14 : 0.05, d: 0.09, peak: 0.36 }); }); }
    if (name === 'dawn') { var b = V('birds', t + 1.5, { vol: 0.5, pan: -0.35 }); for (var i = 0; i < 5; i++) tone(b, t + 1.5 + i * 0.11, { hz: 2100 + (i % 3) * 260, glide: [[0.05, 2600 + (i % 2) * 200]], a: 0.008, d: 0.05, peak: 0.12 }); }
    A.played.push({ name: 'sting:' + name, t: t });
    return st.len;
  }

  /* ------------------------------------------------------------ following the game */
  function onState(st, g) {
    if (!st || st === lastState) return;
    var prev = lastState; lastState = st;
    if (st === 'dusk' || st === 'night') { if (!(seq && (seq.id === 'night' || seq.id === 'lullaby'))) A.music('night'); }
    else if (st !== 'boot') A.music('day');
    if (prev == null) return;
    if (st === 'choose') A.sfx('moon'); else if (st === 'replay') A.sfx('rewind');
  }
  A.frame = function (dt, game) {
    if (!ctx) return;
    var g = game || SF.game, t = now(), i, k;
    try {
      purge(false);
      if (g) {
        if (g.state) onState(g.state, g);
        var S1 = g.S, pause = !!g.paused || !!g.screen;
        if (g.screen && screen1 && g.screen !== screen1) A.sfx(g.screen === 'book' ? 'open' : 'close');             /* pause <-> book: the game stays paused and says nothing */
        screen1 = g.screen || null;
        if (pause !== ducked) { ducked = pause; rampFromNow(mix.bus.music.gain, BUS.music * (pause ? 0.4 : 1), 0.3); }
        if (seq && seq.id === 'night' && S1) {
          if (S1.quiet || g.quiet) A.music('lullaby');                                  /* becomes the lullaby */
          else { var boss = S1.mode === 'night' && S1.raiders ? bossHere(g) : bossAsked; if (boss !== seq.boss) { seq.boss = boss; A.songId = boss ? 'boss' : 'night'; } }
        }
        if (S1 && !pause && !S1.over && !g.warping) {
          stamp++;
          if (S1.raiders) for (i = 0; i < S1.raiders.length; i++) if (S1.raiders[i].going !== 'gone') chatter('r' + S1.raiders[i].uid, S1.raiders[i], false, t);
          if (S1.heroes) for (i = 0; i < S1.heroes.length; i++) chatter('h' + i, S1.heroes[i], true, t);
          for (k in bodies) if (bodies[k].seen !== stamp) delete bodies[k];
        }
      }
      runSeq();
    } catch (e) { report('frame: ' + e.message); }
  };

  A._debug = {
    voices: function () { return voices; }, seq: function () { return seq; }, outgoing: function () { return outgoing; }, busCount: busCount,
    detach: function () {
      if (ctx) purge(true);
      voices.length = 0; outgoing.length = 0; seq = null; ctx = mix = null; A.ctx = A.mix = null; lastAt = {}; bodies = {}; feet = {}; lastState = null; ducked = false; bossAsked = false;
      walk = { i: 0, dir: 1, run: 0, last: -9, next: 0 }; turns = {}; ui1 = { rank: 0, t: -9, name: '' }; giftT = pickT = -9; screen1 = null; A.songId = A.songWanted = null; A.muted = false; A.played.length = A.noteLog.length = A.errors.length = 0; A.drumCount = {};
    } };
})();
