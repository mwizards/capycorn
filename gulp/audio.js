// audio.js: every sound in Gulp!, made on the spot with WebAudio. No files, no network. OWNER: sound lane.
//
//   GU.audio.unlock()             open the sound inside a touch. The file also does this itself on every touch, click and key.
//   GU.audio.mute(bool)           fades; while muted no node is made. Saving the setting is game.js's job.
//   GU.audio.play(name, o)        o.delay in ms works for all of them. An unknown name is silent (and listed in GU.audio.missing).
//   GU.audio.band(0..4)           players in the band: bass, pluck, shaker, tune. A new one joins on the next bar. 0 fades out.
//   GU.audio.hush()               stop everything that is ringing or waiting (leaving a table half way)
//   GU.audio.muted  .level
//
//   name     o                     what
//   tick     i                     knife crosses a groove; i = groove, one scale step each
//   slice                          shlup
//   strip    i (from 1), part      one strip eaten or counted. part 1 is the second voice, a third higher (for a DOUBLE)
//   gulp     who, size             swallowed. size 2 is the end of a Roll
//   double   strips, ms            the big C major hit. With strips: first both strip tunes, one note every ms (70), then the hit
//   rumble / ooh                   empty tummies / they lean in
//   thwip hic thump   who (hic)    tongue out / hiccup / Pip lands
//   burp     who, size 1-3         who may be a list: the whole choir, a chord
//   hum      who                   the ones who needed two bites; who may be a list
//   Extra: tap (button)  pop i (somebody pops up)  shout who (says his number)  twang (tongue snaps back, plate bounces)
//   jiggle (nothing happened, wobble)  heal (pieces melt together)  slide (jelly comes in)  whoosh (cloth blown off)
//   hatch stage (a friend grew)  chirp fact, soft (a friend says hello)  dance (2.4 s, end of a party)
(function () {
  const GU = globalThis.GU = globalThis.GU || {}, A = GU.audio = {}, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const CAP = A.CAP = { sfx: 26, music: 26 };                         // voices at once; the oldest small one fades out for a new one
  const NOTE = A.NOTE = { capy: 131, waddles: 262, doodle: 523, coincat: 392, sparkle: 659, squeak: 65.4, biscuit: 196, momo: 165, dash: 330, boss: 98 };
  const hz = m => 440 * Math.pow(2, (m - 69) / 12), num = (x, d) => typeof x === 'number' && isFinite(x) ? x : d;
  const PENTA = [0, 2, 4, 7, 9], penta = (base, i) => base + PENTA[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5);
  const THIRD = { 0: 4, 2: 3, 4: 3, 7: 4, 9: 3 };                     // the third above, inside C major
  const BIG = { double: 9, burp: 8, hatch: 6, dance: 7, hum: 4, gulp: 4, shout: 4, slice: 3, thump: 3 };        // who may stay when it is busy
  // measured, not guessed: set so that a tick whispers, a strip sings, a DOUBLE is about 10 dB over one feed
  const LEVEL = A.LEVEL = { tick: 1.5, slice: 1.35, strip: 1.6, gulp: 1.5, double: 1, rumble: .45, ooh: .3, thwip: 2.2, hic: .7, thump: 1.25, burp: 1, hum: .38, tap: 2, pop: 1.9, shout: .6, twang: .85, jiggle: .3, heal: .8, slide: .4, whoosh: .7, hatch: .5, chirp: .33, dance: .6, band: .42 };

  // ---------------------------------------------------------------- the engine: works on a live or an offline context
  A.engine = ctx => {
    const E = { ctx, voices: [], made: 0 }, SR = ctx.sampleRate, now = () => ctx.currentTime, F = f => clamp(f, 20, SR * .45);
    const gain = v => { const n = ctx.createGain(); n.gain.value = v; return n; };
    // sfx + music -> master .8 -> compressor -> soft ceiling (nothing ever goes above .89) -> out
    const sfx = gain(1), music = gain(.8), master = E.master = gain(.8), comp = ctx.createDynamicsCompressor(), pre = gain(.25), clip = ctx.createWaveShaper(), curve = new Float32Array(2049);
    for (let i = 0; i <= 2048; i++) curve[i] = .89 * Math.tanh(4 * (i / 1024 - 1) / .89);
    clip.curve = curve; comp.threshold.value = -13; comp.knee.value = 9; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .2;
    sfx.connect(master); music.connect(master); master.connect(comp); comp.connect(pre); pre.connect(clip); clip.connect(ctx.destination);
    // one small room for bells and tunes
    const room = gain(.2), dl = ctx.createDelay(.5), damp = ctx.createBiquadFilter(), fb = gain(.28);
    dl.delayTime.value = .19; damp.type = 'lowpass'; damp.frequency.value = 2400; room.connect(dl); dl.connect(damp); damp.connect(master); damp.connect(fb); fb.connect(dl);
    const noise = ctx.createBuffer(1, SR, SR), nd = noise.getChannelData(0); let q = 7; for (let i = 0; i < nd.length; i++) { q = (q * 16807) % 2147483647; nd[i] = q / 1073741824 - 1; }

    // a voice = everything one sound needs, behind one gain. When its last source ends, all of it is let go.
    const free = v => { if (v.dead) return; v.dead = true; v.nodes.forEach(n => { n.onended = null; try { n.disconnect(); } catch (e) {} }); const i = E.voices.indexOf(v); if (i >= 0) E.voices.splice(i, 1); };
    const fade = (v, sec) => { if (v.dead || v.going) return; v.going = true; const t = now(), g = v.out.gain; g.cancelScheduledValues(t); g.setValueAtTime(v.level, t); g.linearRampToValueAtTime(0, t + sec); v.srcs.forEach(s => { try { s.stop(Math.max(t, v.t0) + sec + .01); } catch (e) {} }); v.end = t + sec + .02; if (v.t0 > t + sec) free(v); };
    const voice = (name, bus, t, level) => {
      for (const v of E.voices.slice()) if (v.end + .3 < now()) free(v);                                // in case an 'ended' got lost
      const mine = E.voices.filter(v => v.bus === bus && !v.going);
      if (mine.length >= CAP[bus]) fade(mine.reduce((a, b) => ((BIG[b.name] || 1) - (BIG[a.name] || 1) || b.t0 - a.t0) < 0 ? b : a), .02);
      const v = { name, bus, t0: t, end: t, level, out: gain(level), nodes: [], srcs: [], open: 0 };
      v.out.connect(bus === 'music' ? music : sfx); v.nodes.push(v.out); E.voices.push(v); return v;
    };
    const keep = (v, n) => { v.nodes.push(n); return n; };
    const source = (v, s, t, d) => { keep(v, s); v.srcs.push(s); v.open++; v.end = Math.max(v.end, t + d + .02); E.made++; s.onended = () => { if (--v.open <= 0) free(v); }; s.start(t); s.stop(t + d + .02); return s; };
    const path = (p, f, t) => { f = typeof f === 'number' ? [[0, f]] : f; f.forEach(([dt, x], i) => i ? p.exponentialRampToValueAtTime(F(x), t + dt) : p.setValueAtTime(F(x), t + dt)); };
    // envelope that always starts and ends at exactly zero. hold: stays up until the last r seconds; else it dies away like a struck thing
    const env = (p, t, d, g, a, r, hold) => {
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(g, t + a);
      if (hold) { p.setValueAtTime(g, Math.max(t + a, t + d - r)); p.linearRampToValueAtTime(0, t + d); }
      else { p.exponentialRampToValueAtTime(g * .004, t + d - .008); p.linearRampToValueAtTime(0, t + d); }
    };
    const filt = (v, type, f, Q, t, to) => { const n = keep(v, ctx.createBiquadFilter()); n.type = type; n.Q.value = Q; path(n.frequency, f, t); n.connect(to); return n; };
    const amp = (v, t, o, to) => { const g = keep(v, gain(0)); env(g.gain, t, o.d, o.g, o.a || .004, o.r || .06, o.hold); g.connect(to || v.out); if (o.room) { const s = keep(v, gain(o.room)); g.connect(s); s.connect(room); } return g; };
    // o: f number or [[sec, hz], ...], d seconds, g loudness, a attack, r release, hold, wave, lp lowpass, vib [hz, depth, delay], room
    const tone = (v, t, o) => {
      let to = amp(v, t, o, o.to); if (o.lp) to = filt(v, 'lowpass', o.lp, o.q || .6, t, to);
      const s = ctx.createOscillator(); if (typeof o.wave === 'object') s.setPeriodicWave(o.wave); else s.type = o.wave || 'sine';
      path(s.frequency, o.f, t); s.connect(to); if (o.detune) s.detune.value = o.detune; source(v, s, t, o.d); if (o.vib) lfo(v, t, o.d, o.vib[0], o.vib[1], s.detune, o.vib[2]); return s;
    };
    const lfo = (v, t, d, rate, depth, param, late) => { const s = ctx.createOscillator(), g = keep(v, gain(0)); path(s.frequency, rate, t); g.gain.setValueAtTime(late ? 0 : depth, t); if (late) g.gain.linearRampToValueAtTime(depth, t + late); s.connect(g); g.connect(param); source(v, s, t, d); };
    const hiss = (v, t, o) => { let to = amp(v, t, o); to = filt(v, o.type || 'bandpass', o.f, o.q === undefined ? 1 : o.q, t, to); const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.loopStart = 0; s.connect(to); source(v, s, t, o.d); };
    const wave = h => ctx.createPeriodicWave(new Float32Array(h.length + 1), new Float32Array([0, ...h]));
    const MM = wave([1, .5, .22, .1, .05]), MMLOW = wave([.5, .7, .9, 1, .8, .55, .35, .2, .1]), BELL = wave([1, .12, .3, 0, .1]);
    const bell = (v, t, f, g, d, r) => { tone(v, t, { f, d, g, a: .002, wave: BELL, room: r === undefined ? .5 : r }); tone(v, t, { f: f * 2.76, d: d * .3, g: g * .22, a: .001 }); };
    const drum = (v, t, g, lo) => { tone(v, t, { f: [[0, lo * 4], [.05, lo * 1.5], [.2, lo]], d: .3, g, a: .002, wave: 'triangle' }); hiss(v, t, { f: 700, q: .7, d: .05, g: g * .5, a: .001 }); };
    // duck the band under big sounds
    let ducked = 0; const duck = (t, sec) => { if (t + sec <= ducked) return; ducked = t + sec; const g = music.gain; g.cancelScheduledValues(t); g.setTargetAtTime(.3, t, .03); g.setTargetAtTime(.8, t + sec, .25); };

    // a mouth: a buzz through two round openings. shape = how the mouth opens over time
    const mouth = (v, t, f, d, g, o) => {
      const c = o.c, end = amp(v, t, { d, g, a: o.a, r: o.r, hold: true }), round = filt(v, 'lowpass', o.lp, .5, t, end), trem = keep(v, gain(1 - o.shake)); trem.connect(round);
      if (o.shake) lfo(v, t, d, o.rate, o.shake, trem.gain);
      const m1 = filt(v, 'bandpass', o.open.map(([k, x]) => [k * d, c * x]), 1.5, t, trem), g2 = keep(v, gain(.4)), m2 = filt(v, 'bandpass', o.open.map(([k, x]) => [k * d, c * x * 2.1]), 3, t, g2); g2.connect(trem);
      if (o.wob) lfo(v, t, d, 9, c * o.wob, m1.frequency);
      const buzz = ctx.createOscillator(); buzz.type = 'sawtooth'; path(buzz.frequency, o.bend.map(([k, x]) => [k * d, f * x]), t); buzz.connect(m1); buzz.connect(m2); source(v, buzz, t, d);
      const body = ctx.createOscillator(), bg = keep(v, gain(.3)); body.type = 'triangle'; path(body.frequency, o.bend.map(([k, x]) => [k * d, f * x]), t); body.connect(bg); bg.connect(trem); source(v, body, t, d);
    };
    const each = (who, fn) => (Array.isArray(who) ? who : [who]).slice(0, 5).forEach(fn), note = who => NOTE[who] || 196;
    // the same two notes for every friend, always: the big number is the height, the small one the jump
    const friend = f => { const [a, b] = String(f || '2x2').split('x').map(Number); return [hz(penta(67, (b || 2) - 2)), hz(penta(67, (b || 2) - 2 + ((a || 2) % 4) + 1))]; };

    const R = {
      tick(v, t, o) { const f = hz(penta(84, clamp(num(o.i, 1), 0, 10) - 1)); hiss(v, t, { f: 3200, q: .8, d: .012, g: .5, a: .001 }); tone(v, t, { f, d: .045, g: .3, a: .002 }); },
      slice(v, t) {                                                   // sh - lup, with a drop falling off the knife
        hiss(v, t, { f: [[0, 3000], [.09, 500]], q: 1.3, d: .12, g: .9, a: .004 }); tone(v, t, { f: [[0, 320], [.14, 140]], d: .17, g: .75, a: .006, wave: 'triangle' });
        tone(v, t + .1, { f: [[0, 260], [.07, 760]], d: .085, g: .5, a: .008, room: .3 }); tone(v, t + .17, { f: [[0, 520], [.045, 1150]], d: .055, g: .22, a: .005, room: .4 });
      },
      strip(v, t, o) {
        const i = Math.max(1, Math.round(num(o.i, 1))), step = Math.min(i, 13) - 1; let m = penta(60, step); if (o.part) m += THIRD[PENTA[step % 5]];
        tone(v, t, { f: hz(m), d: .26, g: .55, a: .004, wave: 'triangle', room: .25 }); tone(v, t, { f: hz(m + 12), d: .16, g: .24, a: .002 }); tone(v, t, { f: hz(m + 24), d: .05, g: .1, a: .001 });
        if (i % 5 === 0) bell(v, t, hz(m - 12), .32, .8);
      },
      gulp(v, t, o) {                                                 // "glup": down the throat, then a bubble comes back up
        const k = clamp(num(o.size, 1), 1, 2), low = (o.who === 'boss' ? .8 : clamp(Math.pow(note(o.who) / 262, .16), .85, 1.2)) / (k > 1 ? 1.15 : 1);
        hiss(v, t, { f: 1400, q: 1.4, d: .014, g: .5, a: .001 });
        tone(v, t, { f: [[0, 220 * low], [.12, 90 * low]], d: .15 * k, g: .8, a: .004, wave: 'triangle' }); tone(v, t, { f: [[0, 620 * low], [.09, 240 * low]], d: .11, g: .55, a: .005 });
        tone(v, t + .12 * k, { f: [[0, 210 * low], [.055, 560 * low]], d: .07, g: .42, a: .008 }); if (k > 1) drum(v, t + .03, .7, 60);
      },
      double(v, t, o) {
        const n = clamp(Math.round(num(o.strips, 0)), 0, 10), ms = clamp(num(o.ms, 70), 30, 200) / 1000;
        for (let i = 0; i < n; i++) for (const p of [0, 1]) tone(v, t + i * ms, { f: hz(penta(60, i) + (p ? THIRD[PENTA[i % 5]] : 0)), d: .22, g: .22, a: .004, wave: 'triangle' });
        t += n * ms; duck(t, 1.1); drum(v, t, 1.1, 55); hiss(v, t, { f: [[0, 7000], [.9, 3500]], q: .5, d: 1, g: .3, a: .003 });
        [48, 55, 60, 64, 67, 72].forEach((m, i) => tone(v, t + i * .006, { f: hz(m), d: 1.15, g: .25, a: .006, wave: 'sawtooth', lp: [[0, 600], [.03, 3600], [.5, 900], [1.1, 400]], detune: i % 2 ? 7 : -7, vib: [5.5, 9, .4] }));
        [72, 76, 79, 84, 88, 91].forEach((m, i) => bell(v, t + .05 + i * .055, hz(m), .3, .7, .7));
        drum(v, t + .3, .5, 70); drum(v, t + .45, .7, 60);
      },
      rumble(v, t) { mouth(v, t, 70, .42, 1, { c: 330, lp: 700, a: .05, r: .16, shake: .45, rate: [[0, 13], [.4, 8]], open: [[0, .7], [.3, 1.2], [.7, .8], [1, 1.1]], bend: [[0, .95], [.35, 1.25], [.7, .85], [1, 1.1]] }); },
      ooh(v, t) { [[330, 440, 0], [415, 554, .03]].forEach(([a, b, w]) => tone(v, t + w, { f: [[0, a], [.1, a], [.34, b], [.5, b]], d: .5, g: .42, a: .05, r: .16, hold: true, wave: MM, vib: [6, 14, .35], room: .3 })); },
      thwip(v, t) { tone(v, t, { f: [[0, 200], [.08, 900]], d: .1, g: .5, a: .005, wave: 'sawtooth', lp: 2200 }); hiss(v, t, { f: [[0, 900], [.08, 3200]], q: 1.2, d: .09, g: .35, a: .01 }); },
      hic(v, t, o) { const k = clamp(Math.pow(note(o.who || 'waddles') / 262, .35), .7, 1.4); tone(v, t, { f: [[0, 400 * k], [.06, 700 * k], [.075, 640 * k]], d: .085, g: .8, a: .004, r: .012, hold: true, wave: MM }); tone(v, t + .1, { f: [[0, 330 * k], [.05, 250 * k]], d: .07, g: .24, a: .006, wave: MM }); },
      thump(v, t) { drum(v, t, 1, 60); tone(v, t + .012, { f: [[0, 520], [.07, 190]], d: .12, g: .6, a: .003, wave: 'triangle' }); },
      burp(v, t, o) {                                                 // "b-roooaap": the mouth opens, flutters, and shuts with a pop
        const s = clamp(Math.round(num(o.size, 2)), 1, 3), many = Array.isArray(o.who) ? o.who.length : 1; duck(t, .6 + s * .25);
        each(o.who, (who, i) => {
          const f = note(who), d = [.5, .72, 1.05][s - 1] * (who === 'boss' ? 1.2 : 1), at = t + i * .045, c = Math.max(470, f * 1.35), g = [.4, .75, 1.05][s - 1] / Math.pow(many, .55) * (f > 300 ? .62 : 1);
          mouth(v, at, f, d, g, { c, lp: Math.max(1500, f * 3.2), a: .022, r: .07, wob: .17, shake: .3, rate: [[0, 27], [d, 14]], open: [[0, .55], [.16, 1.25], [.5, 1.05], [.85, .8], [1, .5]], bend: [[0, .86], [.1, 1.05], [.3, 1], [.86, .85], [1, .93]] });
          tone(v, at + d - .03, { f: [[0, c * .55], [.045, c * 1.15]], d: .06, g: g * .35, a: .006 });
        });
      },
      hum(v, t, o) { const many = Array.isArray(o.who) ? o.who.length : 1; each(o.who, (who, i) => { const f = note(who); tone(v, t + i * .05, { f: [[0, f * .97], [.09, f], [.8, f]], d: .8, g: .5 / Math.pow(many, .5), a: .09, r: .28, hold: true, wave: f < 200 ? MMLOW : MM, lp: Math.max(900, f * 2.5), vib: [5, 16, .4], room: .2 }); }); },
      tap(v, t) { tone(v, t, { f: [[0, 520], [.05, 330]], d: .08, g: .7, a: .002, wave: 'triangle' }); hiss(v, t, { f: 1700, q: 1, d: .012, g: .4, a: .001 }); },
      pop(v, t, o) { const k = Math.pow(2, PENTA[Math.abs(Math.round(num(o.i, 0))) % 5] / 12); tone(v, t, { f: [[0, 290 * k], [.05, 720 * k]], d: .075, g: .7, a: .004 }); tone(v, t + .05, { f: 720 * k, d: .1, g: .15, a: .003, room: .5 }); },
      shout(v, t, o) { const f = Math.max(110, note(o.who) * (note(o.who) > 500 ? .75 : 1)), c = clamp(f * 2.2, 560, 1100); [[0, .11, 1], [.13, .2, 1.26]].forEach(([w, d, k]) => mouth(v, t + w, f * k, d, .8, { c, lp: 3000, a: .012, r: .06, shake: 0, open: [[0, .6], [.3, 1.2], [1, .9]], bend: [[0, .9], [.25, 1.04], [1, .97]] })); },
      twang(v, t) { tone(v, t, { f: [[0, 210], [.03, 330], [.5, 190]], d: .52, g: .7, a: .003, wave: 'sawtooth', lp: [[0, 2600], [.4, 500]], vib: [13, 260] }); },
      jiggle(v, t) { tone(v, t, { f: 235, d: .3, g: .6, a: .02, r: .12, hold: true, wave: 'triangle', vib: [11, 330] }); },
      heal(v, t) { hiss(v, t, { f: [[0, 500], [.16, 2300]], q: 1.4, d: .18, g: .5, a: .06 }); tone(v, t, { f: [[0, 140], [.17, 420]], d: .2, g: .7, a: .02, wave: 'triangle' }); bell(v, t + .17, hz(76), .22, .4); bell(v, t + .23, hz(79), .2, .4); },
      slide(v, t) { hiss(v, t, { f: [[0, 380], [.2, 1000], [.38, 420]], q: 1, d: .42, g: .6, a: .15, r: .2, hold: true }); tone(v, t + .36, { f: 190, d: .26, g: .55, a: .01, r: .16, hold: true, wave: 'triangle', vib: [10, 260] }); },
      whoosh(v, t) { hiss(v, t, { f: [[0, 260], [.28, 2300], [.75, 420]], q: .9, d: .8, g: 1, a: .22, r: .42, hold: true }); [0, .09, .17, .24, .3].forEach((w, i) => hiss(v, t + .16 + w, { f: 420 - i * 30, q: 1.6, d: .06, g: .5 - i * .07, a: .012 })); },
      hatch(v, t, o) { const n = clamp(num(o.stage, 2), 1, 4); tone(v, t, { f: [[0, 260], [.06, 900]], d: .09, g: .6, a: .004 }); [0, 1, 2, 3, 5, 6, 7].slice(0, 3 + n).forEach((s, i) => bell(v, t + .06 + i * .06, hz(penta(72, s)), .34, .6, .6)); },
      chirp(v, t, o) { const [a, b] = friend(o.fact), g = o.soft ? .5 : .7; tone(v, t, { f: [[0, a * .8], [.04, a], [.09, a * .94]], d: .1, g, a: .008, r: .03, hold: true, wave: MM }); if (!o.soft) tone(v, t + .11, { f: [[0, b * .8], [.05, b], [.16, b * .97]], d: .18, g, a: .008, r: .09, hold: true, wave: MM, vib: [9, 30], room: .4 }); },
      dance(v, t) {                                                   // the friends march past: 2.4 s, four beats
        duck(t, 2.2); [[0, 72], [.15, 76], [.3, 79], [.6, 76], [.75, 79], [.9, 84], [1.2, 81], [1.35, 79], [1.5, 76], [1.65, 74], [1.8, 84]].forEach(([w, m]) => bell(v, t + w, hz(m), .36, w === 1.8 ? .9 : .4, .4));
        [[0, 48], [.6, 48], [1.2, 53], [1.5, 55], [1.8, 48]].forEach(([w, m]) => { drum(v, t + w, .45, 60); tone(v, t + w, { f: hz(m), d: .3, g: .5, wave: 'triangle' }); tone(v, t + w, { f: hz(m), d: .25, g: .22, wave: 'sawtooth', lp: 900 }); });
        [.3, .9, 1.35, 1.65, 1.95].forEach(w => hiss(v, t + w, { f: 1500, q: .9, d: .09, g: .45, a: .002 })); [60, 64, 67].forEach(m => tone(v, t + 1.8, { f: hz(m), d: .6, g: .2, wave: 'sawtooth', lp: [[0, 2600], [.5, 500]] }));
      },
    };
    E.names = Object.keys(R);
    let last = {};
    E.play = (name, o) => {
      o = o || {}; if (!Object.prototype.hasOwnProperty.call(R, name)) return null;
      const t = now() + .004 + Math.max(0, num(o.delay, 0)) / 1000, key = name + '|' + (o.i || '') + (o.part || '') + (o.who || '') + (o.fact || '');
      if (last[key] !== undefined && Math.abs(last[key] - t) < .012) return null; last[key] = t;       // the same sound twice at once is only louder
      const v = voice(name, 'sfx', t, LEVEL[name]); R[name](v, t, o); return v;
    };

    // ---------------------------------------------------------------- the band: 100 beats a minute, two bars at a time, four turns so it does not nag
    const S8 = .3, SWING = .045, LOOP = 16 * S8;
    const CH = { C: [48, 55, [64, 67, 72]], A: [45, 52, [64, 69, 72]], F: [41, 48, [65, 69, 72]], G: [43, 50, [62, 67, 71]] };
    const TURN = [                                                    // chords per half bar; tune = [eighth, midi, eighths long]
      ['CCFG', [[0, 67, 1], [1, 69, 1], [2, 72, 2], [4, 76, 1.5], [6, 74, 1], [7, 72, 1], [8, 69, 2], [10, 72, 1], [11, 69, 1], [12, 67, 3]]],
      ['CAFG', [[0, 67, 1], [1, 69, 1], [2, 72, 2], [4, 76, 1], [5, 79, 2], [7, 76, 1], [8, 74, 1], [9, 76, 1], [10, 74, 1], [11, 72, 1], [12, 74, 3]]],
      ['CAFC', [[0, 76, 2], [2, 76, 1], [3, 74, 1], [4, 72, 2], [6, 69, 1], [7, 67, 1], [8, 69, 1], [9, 72, 1], [10, 69, 2], [12, 67, 1], [14, 67, 1]]],
      ['CCGC', [[4, 76, 1], [5, 74, 1], [6, 72, 2], [10, 74, 1], [11, 71, 1], [12, 67, 1], [13, 72, 2]]]];
    const B = { want: 0, level: 0, step: 0, next: 0, on: false };
    const mv = t => voice('band', 'music', t, LEVEL.band);
    const eighth = (n, t, lv) => {                                    // n counts eighths from the start of the band
      const s = n % 16, [chords, tune] = TURN[(n >> 4) % 4], ch = CH[chords[s >> 2]], half = s % 4;
      if (half === 0 || (half === 2 && s !== 14) || s === 15) { const m = half === 0 ? ch[0] : s === 15 ? 47 : ch[1], v = mv(t); tone(v, t, { f: hz(m + 12 * (m < 43)), d: .3, g: .55, a: .006, wave: 'triangle' }); tone(v, t, { f: hz(m + 12 * (m < 43)), d: .24, g: .42, a: .004, wave: 'sawtooth', lp: [[0, 2200], [.15, 900]] }); tone(v, t, { f: hz(m + 12 * (m < 43) + 24), d: .15, g: .2, a: .003, wave: 'triangle' }); }
      if (lv > 1 && (s % 2 === 1 || s === 14)) { const v = mv(t); ch[2].forEach((m, i) => tone(v, t + i * .009, { f: hz(m), d: .2, g: .2, a: .003, wave: 'triangle', room: .15 })); }
      if (lv > 2) for (const [w, g] of [[0, s % 4 === 2 ? .5 : .2], [S8 / 2 + .02, .12]]) hiss(mv(t + w), t + w, { type: 'highpass', f: 5200, q: .6, d: .06, g, a: .012 });
      if (lv > 3) for (const [w, m, l] of tune) if (w === s) { const v = mv(t), d = l * S8 * .92; tone(v, t, { f: [[0, hz(m) * .97], [.035, hz(m)]], d, g: .15, a: .02, r: .07, hold: true, wave: MM, vib: [5.5, 13, .3], room: .35 }); }
    };
    E.band = n => { B.want = clamp(Math.round(num(n, 0)), 0, 4); if (B.want && !B.on) { B.on = true; B.step = 0; B.next = now() + .08; B.level = B.want; } if (!B.want && B.on) { B.on = false; B.level = 0; E.voices.filter(v => v.bus === 'music').forEach(v => fade(v, .5)); } };
    E.pump = ahead => {                                               // keep `ahead` seconds of music ready
      if (!B.on) return; const t = now(); while (B.next < t - .02) { B.next += S8; B.step++; }
      while (B.next < t + ahead) { if (B.step % 8 === 0) B.level = B.want; eighth(B.step, B.next + (B.step % 2 ? SWING : 0), B.level); B.step++; B.next += S8; }
    };
    E.hush = () => E.voices.slice().forEach(v => { if (v.bus === 'sfx') fade(v, .05); });
    E.LOOP = LOOP; return E;
  };

  // ---------------------------------------------------------------- the live one
  let E = null, timer = 0, asked = -1e9; A.muted = false; A.level = 0; A.missing = [];
  const hidden = () => typeof document !== 'undefined' && document.hidden, clock = () => performance.now();
  const wake = () => { if (!E || hidden() || E.ctx.state === 'running') return; const u = navigator.userActivation; if (!u || u.isActive) asked = clock(); try { const p = E.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {} };
  // before the sound is really open, everything asked for would pile up and go off at once: let only the touch that opens it through
  const ready = () => E && !A.muted && !hidden() && (E.ctx.state === 'running' || clock() - asked < 350);
  const pump = () => { if (E && E.ctx.state === 'running' && !A.muted) E.pump(.35); };
  const drive = () => { const on = E && A.level > 0; if (on && !timer) timer = setInterval(pump, 90); if (!on && timer) { clearInterval(timer); timer = 0; } if (on) pump(); };
  A.unlock = () => {
    try {
      if (!E) {
        const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return false;
        E = A.live = A.engine(new C({ latencyHint: 'interactive' })); E.master.gain.value = A.muted ? 0 : .8;
        const s = E.ctx.createBufferSource(); s.buffer = E.ctx.createBuffer(1, 32, E.ctx.sampleRate); s.connect(E.ctx.destination); s.start(0); s.onended = () => s.disconnect();        // iOS opens its speaker for a sound started inside a touch
        E.band(A.level); drive();
      }
      wake(); return true;
    } catch (e) { return false; }
  };
  A.mute = b => { A.muted = !!b; if (!E) return; const g = E.master.gain, t = E.ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(b ? 0 : .8, t + .06); if (b) E.hush(); else wake(); };
  A.play = (name, o) => { try { if (E && !E.names.includes(name) && !A.missing.includes(name)) A.missing.push(name); return !!(ready() && E.play(name, o)); } catch (e) { return false; } };
  A.band = n => { A.level = clamp(Math.round(num(n, 0)), 0, 4); if (E) E.band(A.level); drive(); };
  A.hush = () => { if (E) E.hush(); };
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    // a finger going DOWN may not open sound on iOS, a finger going up may
    for (const n of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(n, e => { if (n === 'pointerdown' && e.pointerType !== 'mouse') return; if (!E || E.ctx.state !== 'running') A.unlock(); }, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { if (!E) return; if (document.hidden) { E.hush(); try { const p = E.ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) {} } else wake(); });
    window.addEventListener('pageshow', wake);
  }
})();
