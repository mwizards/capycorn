/* SNACK FORT - audio.test.js. Nobody can listen here, so a fake AudioContext
 * records every node, connection and automation, and flags NaN, negative
 * gains, bad frequencies and anything scheduled in the past. Loudness was
 * measured separately in an OfflineAudioContext (see audio.js header). */
module.exports = function (T) {
  var fs = require('fs'), path = require('path');
  T.load('audio.js');
  var SF = T.SF, A = SF.audio, CUR = null;

  /* ------------------------------------------------------------ the fake */
  function Param(node, name, v, min, max) { this.node = node; this.name = name; this._v = v; this.min = min; this.max = max; this.ev = []; }
  Param.prototype = {
    get value() { return this.at(this.node.ctx.currentTime); },
    set value(v) { this.chk(v); this._v = v; this.ev = []; },
    chk: function (v, t) {
      var c = this.node.ctx, tag = this.node.kind + '.' + this.name;
      if (typeof v !== 'number' || !isFinite(v) || v < this.min || v > this.max) c.flag(tag + ' = ' + v);
      if (t !== undefined && !(t >= c.currentTime - 1e-9)) c.flag(tag + ' in the past: ' + t);
    },
    push: function (k, v, t) { this.chk(v, t); if (k === 'exp' && !(v > 0)) this.node.ctx.flag('exp ramp to ' + v); this.ev.push({ k: k, v: v, t: t }); return this; },
    setValueAtTime: function (v, t) { return this.push('set', v, t); },
    linearRampToValueAtTime: function (v, t) { return this.push('lin', v, t); },
    exponentialRampToValueAtTime: function (v, t) { return this.push('exp', v, t); },
    cancelScheduledValues: function (t) { var v = this.at(t); this.ev = this.ev.filter(function (e) { return e.t < t; }); if (!this.ev.length) this._v = v; },
    at: function (t) {
      var v = this._v, pt = 0;
      for (var i = 0; i < this.ev.length; i++) {
        var e = this.ev[i]; if (e.t <= t) { v = e.v; pt = e.t; continue; }
        if (e.k === 'set') break;
        var u = (t - pt) / (e.t - pt); return e.k === 'lin' ? v + (e.v - v) * u : v > 0 ? v * Math.pow(e.v / v, u) : v;
      }
      return v;
    } };
  function Node(ctx, kind) { this.ctx = ctx; this.kind = kind; this.outs = []; this.ins = []; if (kind !== 'destination') ctx.nodes.push(this); }
  Node.prototype.connect = function (d) { if (!d) this.ctx.flag('connect(undefined)'); else { this.outs.push(d); if (d.ins) { d.ins.push(this); if (this.gain && this.gain._v > 5) this.ctx.flag('gain ' + this.gain._v); } } return d; };   /* large only for LFO depths */
  Node.prototype.disconnect = function () { var me = this; this.outs.forEach(function (d) { if (d.ins) d.ins.splice(d.ins.indexOf(me), 1); }); this.outs = []; };
  Node.prototype.start = function (t) { if (this.t0 != null) this.ctx.flag('started twice'); if (!(t >= this.ctx.currentTime - 1e-9)) this.ctx.flag('start in the past ' + t); this.t0 = t; this.ctx.sources.push(this); };
  Node.prototype.stop = function (t) { if (!(t >= this.t0)) this.ctx.flag('stop before start'); this.t1 = t; };
  function Fake() { this.currentTime = 0; this.sampleRate = 48000; this.state = 'suspended'; this.nodes = []; this.sources = []; this.bad = []; this.destination = new Node(this, 'destination'); }
  function mk(kind, params) { return function () { var n = new Node(this, kind); for (var k in params) n[k] = new Param(n, k, params[k][0], params[k][1], params[k][2]); return n; }; }
  Fake.prototype = {
    flag: function (m) { if (this.bad.length < 40) this.bad.push(m + ' @' + this.currentTime.toFixed(2)); },
    resume: function () { this.state = 'running'; return Promise.resolve(); }, suspend: function () { this.state = 'suspended'; return Promise.resolve(); },
    live: function () { var n = 0; for (var i = 0; i < this.nodes.length; i++) if (this.nodes[i].outs.length) n++; return n; },
    createGain: mk('gain', { gain: [1, 0, 3000] }), createOscillator: mk('osc', { frequency: [440, 0.01, 24000], detune: [0, -100, 100] }),
    createBufferSource: mk('buffer', { playbackRate: [1, 0.01, 8] }), createBiquadFilter: mk('biquad', { frequency: [350, 10, 24000], Q: [1, 0, 40] }),
    createStereoPanner: mk('pan', { pan: [0, -1, 1] }), createWaveShaper: mk('shaper', {}), createDelay: mk('delay', { delayTime: [0, 0, 1] }),
    createDynamicsCompressor: mk('comp', { threshold: [0, -100, 0], knee: [0, 0, 40], ratio: [1, 1, 20], attack: [0, 0, 1], release: [0, 0, 1] }),
    createBuffer: function (c, n, sr) { if (!(n > 0)) this.flag('bad buffer'); var d = new Float32Array(n); return { length: n, sampleRate: sr, getChannelData: function () { return d; } }; } };

  function fresh(game) { A._debug.detach(); SF.render = undefined; SF.game = game; A.ContextClass = function () { return (CUR = new Fake()); }; T.ok(A.unlock(), 'unlock'); return CUR; }
  function clean(c, what) { T.ok(!c.bad.length, (what || '') + ' bad audio calls: ' + c.bad.slice(0, 5).join(' | ')); T.eq(A.errors.join('; '), '', 'errors'); }
  function run(c, sec, g, each) { for (var i = 0, n = Math.round(sec * 60); i < n; i++) { c.currentTime += 1 / 60; A.frame(1 / 60, g); if (each) each(i); } }
  function raider(uid, kind, extra) { var r = { uid: uid, kind: kind || 'tiptoe', x: 11.5, y: 0, z: 12.5, act: 'walk', going: 'in', stars: [] }; for (var k in extra) r[k] = extra[k]; return r; }
  function names() { return A.played.map(function (p) { return p.name; }); }
  function mkGame(state) { return { state: state, paused: false, fort: { count: 0, rooms: [] }, S: null }; }

  /* ------------------------------------------------------------ tests */
  T.test('audio: silent and harmless without an AudioContext', function () {
    A._debug.detach(); A.ContextClass = null; SF.game = undefined;
    T.eq(A.unlock(), false); A.sfx('tap'); A.music('day'); A.setMuted(true); A.setMuted(false); A.frame(1 / 60, mkGame('day')); SF.events.emit('undo', {});
    T.eq(A.played.length, 0); T.eq(A.songWanted, 'day', 'the wanted tune waits for the first tap');
    A.ContextClass = function () { return (CUR = new Fake()); }; T.ok(A.unlock()); T.eq(A.songId, 'day', 'and starts with it'); T.eq(CUR.state, 'running');
  });

  T.test('audio: everything passes the limiter; output stays under the ceiling', function () {
    var c = fresh(), m = A.mix, k;
    T.eq(c.destination.ins.length, 1); T.ok(c.destination.ins[0] === m.out && m.out.ins.length === 1 && m.out.ins[0] === m.clip && m.clip.ins[0] === m.pre && m.pre.ins[0] === m.comp && m.comp.ins[0] === m.master, 'master > comp > pre > clip > out');
    for (k in A.BUS) T.ok(m.bus[k].outs.length === 1 && m.bus[k].outs[0] === m.master, k + ' bus');
    var cv = m.clip.curve, mx = 0; for (k = 0; k < cv.length; k++) mx = Math.max(mx, Math.abs(cv[k]));
    T.ok(mx < A.CEILING + 1e-6 && m.out.gain.value === 1, 'ceiling ' + mx);
    function shape(x) { return cv[Math.round((Math.max(-1, Math.min(1, x * m.pre.gain.value)) + 1) / 2 * (cv.length - 1))]; }
    [0.3, 1, 4, 100].forEach(function (x) { T.ok(Math.abs(shape(x)) <= A.CEILING + 1e-6, 'in ' + x + ' out ' + shape(x)); }); T.near(shape(0.2), 0.2, 0.01, 'quiet sound passes unchanged');
    clean(c);
  });

  T.test('audio: every event of the contract is heard, or is on the silent list', function () {
    var g = mkGame('night'), c = fresh(g), r = raider(1), h = { who: 'capy', x: 12, y: 0, z: 13, act: 'walk' }, seen = {};
    g.S = { mode: 'night', raiders: [r], heroes: [h] };
    function fire(type, ev, want) {
      c.currentTime += 3; A.frame(0, g); if (type === 'state') g.state = ev.state;
      var n = A.played.length; A.played.length = 0; n = 0; seen[type] = 1; SF.events.emit(type, ev);
      var got = names(); want.forEach(function (w) { T.ok(got.indexOf(w) >= n, type + ' ' + JSON.stringify(ev.id || ev.how || '') + ': want ' + w + ', got [' + got + ']'); });
      if (!want.length) T.eq(got.length, 0, type + ' should be silent, got ' + got);
    }
    var at = { x: 11, y: 0, z: 12 };
    function E(o) { for (var k in at) o[k] = at[k]; return o; }
    fire('raider', { r: r }, ['bush', 'say:eek']); fire('raider', { r: raider(9, 'tiptoe', { windup: true }) }, ['wind']);
    SF.TOYS.forEach(function (id) { fire('toy', E({ id: id, i: 5, r: r, first: true }), ['toy:' + id]); fire('toy', E({ id: id, i: 5, h: h, first: false }), ['toy:' + id, 'say:capy']); });
    fire('star', E({ r: r, id: 'tramp', n: 1 }), ['star']); fire('refuse', { r: r, id: 'tramp', i: 5 }, ['refuse']); fire('chain', { r: r, a: 'tramp', b: 'bath', n: 2 }, ['chain']);
    fire('push', { r: r, i: 5, id: 'block' }, ['push']); fire('squeeze', { r: r, i: 5, id: 'block' }, ['squeeze']); fire('restore', { i: 5, id: 'block', h: h }, ['restore']);
    fire('door', { r: r, i: 5, open: true }, ['creak']); fire('door', { h: h, i: 5, open: false }, ['shut']); fire('jam', { r: r, i: 5 }, ['jam']);
    fire('fly', { r: r, id: 'tramp' }, ['whoosh']); fire('fly', { r: r, id: 'pillow' }, []); fire('land', E({ r: r, fell: 2 }), ['land']); fire('bonk', E({ h: h }), ['bonk']);
    fire('bigfall', { r: r }, ['bigfall']); fire('swing', { h: h }, ['swing']); fire('pillow', { h: h, r: r }, ['pillow', 'say:eek']); fire('grab', { r: r }, ['grab', 'say:hee']); fire('dropcake', { r: r, uid: 3 }, ['dropcake']);
    fire('rescue', { h: h, uid: 3 }, ['rescue', 'say:capy']); fire('stolen', { r: r }, ['stolen']); fire('sleep', { r: r, i: 5 }, ['toy:bed', 'say:yawn']); fire('full', { r: r }, ['full', 'say:giggle']);
    fire('gone', { r: r, how: 'home' }, ['scamper']); fire('gone', { r: r, how: 'puff' }, ['poof']); fire('gone', { r: r, how: 'trip' }, ['trip']); fire('gone', { r: r, how: 'stole' }, []); fire('gone', { r: r, how: 'slept' }, []);
    fire('windupEnd', { r: r }, ['unwind']); fire('bubble', { h: h, on: true }, ['bubbleOn']); fire('bubble', { h: h, on: false }, ['bubbleOff']); fire('step', { h: h }, ['step']); fire('step', { r: r }, ['step']);
    fire('nightOver', { result: { kept: 8 } }, []);        /* the dawn card counts them aloud */
    fire('placed', { id: 'block', cells: [[10, 0, 10]] }, ['plop']); fire('placed', { id: 'roof', cells: [[10, 1, 10], [11, 1, 10]], special: 'roof' }, ['plop', 'roof']); fire('placed', { id: 'tramp', cells: [[10, 0, 10]], special: 'turn' }, ['turn']);
    fire('placed', { id: 'stand', cells: [[10, 0, 10]], special: 'stand' }, ['piece:stand']);
    Object.keys(A.MINI).forEach(function (id) { if (id !== 'stand') { T.ok(SF.P[id], id); fire('placed', { id: id, cells: [[10, 0, 10]] }, ['plop', 'piece:' + id]); } });
    fire('removed', { id: 'block', cells: [[10, 0, 10]] }, ['pluck']); fire('drop', { from: 700, to: 100, id: 'bath' }, ['drop']); fire('drop', { from: [1, 2, 3], to: [1, 0, 3], id: 'bath' }, ['drop']);
    fire('room', { room: {} }, ['room']); fire('balloon', { on: true }, ['balloonUp']); fire('balloon', { on: false }, ['balloonOff']); fire('undo', {}, ['undo']); fire('nope', { why: 'yard' }, ['nope']);
    fire('select', { id: 'bath' }, ['select']); fire('paint', {}, ['paint']); fire('present', { items: [] }, ['present', 'tada']); fire('unlock', { ids: ['bath'] }, []); fire('sticker', { pair: 'tramp>bath' }, ['sticker']);
    fire('ui', { what: 'tap' }, ['tap']); fire('ui', { what: 'open' }, ['open']); fire('ui', { what: 'close' }, ['close']);
    g.state = 'day'; fire('state', { state: 'choose', prev: 'day' }, ['moon']); fire('state', { state: 'dusk', prev: 'choose' }, ['sting:dusk']); fire('state', { state: 'dawn', prev: 'night' }, ['sting:dawn']); fire('state', { state: 'replay', prev: 'dawn' }, ['rewind']);
    fire('state', { state: 'day', prev: 'present' }, []);
    /* the names come from the contract text itself */
    var src = fs.readFileSync(path.join(__dirname, '../../core.js'), 'utf8'), blk = src.slice(src.indexOf('* EVENTS'), src.indexOf('* MESH')), list = (blk.match(/\b[a-zA-Z]+ \{/g) || []).map(function (s) { return s.slice(0, -2); }).filter(function (s) { return s !== 'pushes'; });
    T.ok(list.length >= 40, 'read ' + list.length + ' events'); list.forEach(function (t) { T.ok(seen[t], 'contract event ' + t + ' is tested here'); });
    clean(c);
  });

  T.test('audio: each toy and each kind of cheetah has its own sound', function () {
    var c = fresh(), sig = {};
    function print(fn) { c.currentTime += 4; A._debug.voices().length = 0; var n = c.nodes.length; fn(); return c.nodes.slice(n).filter(function (x) { return x.frequency; }).map(function (x) { return Math.round(x.frequency.ev.length ? x.frequency.ev[0].v : x.frequency._v); }).join(); }
    function add(k, s) { T.ok(s, k + ' makes nodes'); T.ok(!sig[s], k + ' sounds like ' + sig[s]); sig[s] = k; }
    SF.TOYS.forEach(function (id) { add('toy ' + id, print(function () { A.sfx('toy', { id: id }); })); });
    SF.RAIDER_IDS.forEach(function (k) { T.ok(A.KIND[k], k + ' voice'); add('voice ' + k, print(function () { A.sfx('nothing'); SF.events.emit('pillow', { h: {}, r: raider(k, k) }); })); });
    T.ok(A.KIND.boss.f < A.KIND.digger.f && A.KIND.digger.f < A.KIND.tiptoe.f, 'big ones are deeper'); clean(c);
  });

  T.test('audio: a 30-per-second drag plops up and down the scale, thinned and softer', function () {
    var g = mkGame('day'), c = fresh(g), got = [], n = 0;
    var plop = A.SFX.plop; A.SFX.plop = function (t, o) { got.push({ t: t, i: o.i, vol: o.vol }); plop(t, o); };
    run(c, 3, g, function (i) { if (i % 2 === 0) { n++; SF.events.emit('placed', { id: 'block', cells: [[5 + n % 14, 0, 8]] }); } });
    A.SFX.plop = plop;
    T.eq(n, 90); T.ok(got.length > 40 && got.length <= 3.4 / 0.055, 'plops: ' + got.length + ' for 90 blocks');
    for (var i = 1; i < got.length; i++) { T.ok(got[i].t - got[i - 1].t > 0.05, 'spaced'); T.eq(Math.abs(got[i].i - got[i - 1].i), 1, 'one scale step at a time'); }
    T.ok(got[1].i > got[0].i, 'starts upward'); T.ok(Math.max.apply(null, got.map(function (p) { return p.i; })) <= 10, 'never shrill'); T.ok(got[30].vol < got[0].vol * 0.7, 'a long run gets softer');
    c.currentTime += 1; A.frame(0, g); var before = got.length; A.SFX.plop = function (t, o) { got.push({ i: o.i }); }; SF.events.emit('placed', { id: 'block', cells: [[5, 0, 8]] }); A.SFX.plop = plop; T.eq(got[before].i, 1, 'the next stroke starts low again');
    clean(c);
  });

  T.test('audio: songs are well formed, in key; the night tune is the day tune in minor', function () {
    var MAJ = [5, 7, 9, 10, 0, 2, 4], MIN = [5, 7, 8, 10, 0, 1, 3, 4];                       /* harmonic minor; D natural only in the tune over C (checked below) */
    ['day', 'night', 'lullaby'].forEach(function (id) {
      var d = A.SONGS[id], key = id === 'night' ? MIN : MAJ, bars = 0;
      d.form.forEach(function (f) { f.split(' ').forEach(function (s) { T.ok(d.sections[s], id + ' section ' + s); bars += A.compile(d, s).bars; }); });
      T.ok(bars >= (id === 'day' ? 120 : id === 'night' ? 90 : 8), id + ' form is ' + bars + ' bars');
      for (var s in d.sections) {
        var c = A.compile(d, s); T.eq(c.n, c.bars * d.per);
        ['lead', 'bass', 'second'].forEach(function (p) { c[p].forEach(function (n, i) { if (n) { T.ok(key.indexOf(n.midi % 12) >= 0 || (id === 'night' && p === 'lead' && n.midi % 12 === 2 && c.chords[i].name === 'C'), id + ' ' + s + ' ' + p + ' ' + n.midi + ' out of key'); T.ok(p === 'bass' ? n.midi >= 41 && n.midi <= 70 : n.midi >= 57 && n.midi <= 84, id + ' ' + s + ' ' + p + ' range ' + n.midi); } }); });
        c.chords.forEach(function (ch) { ch.midis.forEach(function (m) { T.ok(key.indexOf(m % 12) >= 0, id + ' chord ' + ch.name); }); });
        d.voices[s].forEach(function (v) { T.ok(A.INSTRUMENTS[v], v); });
      }
      for (var l in d.drums) for (var k in d.drums[l]) { T.eq(d.drums[l][k].length, 16, l); T.ok(A.DRUMS[k], k); }
    });
    ['A', 'A2', 'B', 'C', 'E'].forEach(function (s) {
      var a = A.compile(A.SONGS.day, s), b = A.compile(A.SONGS.night, s), low = 0;
      a.lead.forEach(function (n, i) { T.eq(!!n, !!b.lead[i], 'same rhythm'); if (n) { var df = n.midi - b.lead[i].midi; T.ok(df === 0 || df === 1, 'same contour'); low += df; } }); T.ok(low > 0, s + ' turned minor');
    });
    /* time before the day form with its rotating instruments comes round again */
    var d = A.SONGS.day, tot = 0; for (var p = 0; p < 6; p++) d.form[p % 2].split(' ').forEach(function (s) { tot += A.compile(d, s).bars; });
    T.log('day tune: exact form + instrument cycle ' + (tot * 4 * 60 / d.bpm / 60).toFixed(1) + ' min'); T.ok(tot * 4 / d.bpm > 18);
  });

  T.test('audio: the night tune is cosy: no diminished chords, no creepy leaps; the hum stays under the tune', function () {
    ['day', 'night', 'lullaby'].forEach(function (id) {
      var d = A.SONGS[id];
      for (var s in d.sections) {
        var c = A.compile(d, s), prev = null, pi = 0; c.chords.forEach(function (ch) { T.ok(!/dim/.test(ch.name), id + ' ' + s + ' ' + ch.name); });
        c.lead.forEach(function (n, i) {
          if (!n) return;
          if (prev && i - pi <= prev.len) { var a = prev.midi % 12, b = n.midi % 12, up = Math.abs(n.midi - prev.midi); T.ok(up <= 12, id + ' ' + s + ' leap ' + up); T.ok(!(up === 3 && (a === 1 && b === 4 || a === 4 && b === 1)), id + ' ' + s + ': Db-E'); }
          prev = n; pi = i;
        });
        c.second.forEach(function (h, i) { if (h) for (var e = i; e < i + h.len; e++) if (c.lead[e]) T.ok(c.lead[e].midi >= h.midi && c.lead[e].midi - h.midi !== 1, id + ' ' + s + ' hum ' + h.midi + ' against ' + c.lead[e].midi); });
      }
    });
  });

  T.test('audio: each new day and night opens with another form, and a returning section changes instrument', function () {
    var g = mkGame('day'), c = fresh(g), day = [], night = [], i; g.S = { mode: 'night', raiders: [], heroes: [] };
    for (i = 0; i < 4; i++) { g.state = 'day'; run(c, 5, g); T.eq(A.songId, 'day'); day.push(A._debug.seq().pass); g.state = 'dusk'; run(c, 5, g); T.eq(A.songId, 'night'); night.push(A._debug.seq().pass); }
    T.eq(day.join(), '0,1,2,3'); T.eq(night.join(), '0,1,2,3');
    var g2 = mkGame('day'), c2 = fresh(g2), hands = {}; for (i = 0; i < 180 * 20; i++) { c2.currentTime += 0.05; A.frame(0.05, g2); var q = A._debug.seq(); if (q.pass === 0 && q.name === 'A2') hands[q.lead] = 1; }
    T.eq(Object.keys(hands).length, 3, 'A2 comes three times in the first form'); clean(c2);
  });

  T.test('audio: one gesture, one sound, whoever asks for it (ui.js, an event, or both)', function () {
    var g = mkGame('day'), c = fresh(g); run(c, 1, g);
    function heard(fn) { c.currentTime += 3; A.frame(0, g); A.played.length = 0; A._debug.voices().length = 0; fn(); return A._debug.voices().filter(function (v) { return v.bus !== 'music' && !v.stolen; }).map(function (v) { return v.name; }).join(); }
    function ui(w) { SF.events.emit('ui', { what: w }); }
    T.eq(heard(function () { ui('tap'); ui('tap'); A.sfx('tap'); }), 'tap'); T.eq(heard(function () { ui('tap'); ui('open'); }), 'open', 'a card opening beats the tap');
    T.eq(heard(function () { ui('open'); g.state = 'choose'; SF.events.emit('state', { state: 'choose', prev: 'day' }); }), 'moon', 'the moon button'); g.state = 'day';
    T.eq(heard(function () { A.sfx('nope'); SF.events.emit('select', { id: 'bath' }); }), 'nope', 'an empty tile'); T.eq(heard(function () { ui('tap'); SF.events.emit('undo', {}); }), 'undo');
    T.eq(heard(function () { ui('tap'); c.currentTime += 0.2; ui('open'); }), 'tap,open', 'two presses stay two sounds');
    /* the morning toy: chime on the pick, then the card closes, the tile lights and the toy goes into the hand */
    T.eq(heard(function () { A.sfx('unlock', { n: 2 }); c.currentTime += 0.76; SF.events.emit('unlock', { ids: ['bed'] }); SF.events.emit('select', { id: 'glove' }); }), 'unlock');
    T.eq(heard(function () { SF.events.emit('select', { id: 'glove' }); }), 'select', 'and later the tray speaks again');
    /* the box: ta-daa when the lid flies, on time or tapped early, whatever ui.js plays for it */
    function box(at, what) { return heard(function () { SF.events.emit('present', { items: [] }); c.currentTime += at; what.forEach(function (w) { A.sfx(w); c.currentTime += 0.33; }); }); }
    T.eq(box(1.1, []), 'present,tada'); T.eq(box(1.1, ['drop']), 'present,tada'); T.eq(box(1.1, ['drop', 'unlock']), 'present,tada'); T.eq(box(0.5, ['drop']), 'tada', 'tapped early: the roll stops, ta-daa now');
    T.eq(box(2.4, ['unlock']), 'present,tada,unlock', 'the pick still chimes');
    g.paused = true; g.screen = 'pause'; A.frame(0, g); T.eq(heard(function () { g.screen = 'book'; A.frame(0, g); }), 'open', 'book from the pause card'); T.eq(heard(function () { g.screen = 'pause'; A.frame(0, g); }), 'close'); clean(c);
  });

  T.test('audio: a toy, its star, a chain and a new sticker ring one after the other', function () {
    var g = mkGame('night'), c = fresh(g), r = raider(1), at = {}; c.currentTime += 2; A.played.length = 0;
    SF.events.emit('chain', { r: r, a: 'tramp', b: 'bath', n: 2 }); SF.events.emit('sticker', { pair: 'tramp>bath' }); SF.events.emit('star', { r: r, id: 'bath', n: 2 }); SF.events.emit('toy', { r: r, id: 'bath', i: 5, first: true });
    A.played.forEach(function (p) { at[p.name] = p.t; }); T.ok(at['toy:bath'] + 0.15 < at.star && at.star + 0.15 < at.chain && at.chain + 0.3 < at.sticker, JSON.stringify(at)); T.ok(at.sticker - at['toy:bath'] <= 1); clean(c);
  });

  T.test('audio: small speakers: every knock, step and bass note has something above 340 Hz; nothing tonal above 5 kHz', function () {
    var c = fresh(); c.currentTime = 1;
    function top(fn) { c.currentTime += 4; var n = c.nodes.length; fn(); return Math.max.apply(null, c.nodes.slice(n).filter(function (x) { return x.kind === 'osc'; }).map(function (x) { return x.frequency.ev.length ? x.frequency.ev[0].v : 0; })); }
    ['land', 'bigfall', 'pillow', 'jam', 'shut', 'dig', 'nope', 'plop'].forEach(function (k) { T.ok(top(function () { A.sfx(k, {}); }) >= 340, k); });
    ['', 'boss', 'digger'].forEach(function (k) { T.ok(top(function () { A.sfx('step', { kind: k, id: 'k' + k }); }) >= 299, 'step ' + k); });
    function voice() { return { nodes: [], end: 0, pitch: 1, out: c.createGain() }; }
    ['round', 'pizzbass'].forEach(function (k) { T.ok(top(function () { A.INSTRUMENTS[k](voice(), c.currentTime, 87.3, 0.3); }) >= 340, k); }); T.ok(top(function () { A.DRUMS.be(voice(), c.currentTime, 1); }) >= 340, 'belly drum');
    Object.keys(A.SFX).forEach(function (k) { var f = top(function () { A.sfx(k, { id: 'bath', n: 7 }); }); T.ok(!(f > 5000), k + ' ' + f); });
  });

  T.test('audio: layers join with the fort by day and with the raiders by night, on bar lines', function () {
    function L(id, count, rooms, n, boss) { var g = { fort: { count: count, rooms: new Array(rooms) }, S: { mode: 'night', raiders: [] } }; for (var i = 0; i < n; i++) g.S.raiders.push(raider(i)); var l = A.layersFor(id, g, boss, {}), k = 0; for (var x in l) if (l[x]) k++; return k; }
    T.eq(L('day', 0, 0, 0), 0); T.ok(L('day', 10, 0, 0) < L('day', 40, 0, 0) && L('day', 40, 0, 0) < L('day', 40, 1, 0) && L('day', 40, 1, 0) < L('day', 120, 3, 0), 'day layers grow');
    T.eq(L('night', 200, 5, 0), 0, 'an empty night is just the tiptoe'); T.ok(L('night', 0, 0, 1) < L('night', 0, 0, 2) && L('night', 0, 0, 2) < L('night', 0, 0, 4) && L('night', 0, 0, 4) <= L('night', 0, 0, 7), 'night layers grow');
    var g = mkGame('day'), c = fresh(g); run(c, 4, g); T.eq(A.drumCount.sh || 0, 0, 'empty island: no shaker'); T.ok(!A.noteLog.some(function (n) { return n.part === 'second'; }));
    g.fort.count = 90; g.fort.rooms = [{}]; run(c, 14, g); T.ok(A.drumCount.sh > 8 && A.drumCount.k > 1, 'shaker and beat'); T.ok(A.noteLog.some(function (n) { return n.part === 'second'; }), 'a room is hummed');
    var bar = 4 * 60 / 88, t0 = A._debug.seq().t0, first = A.noteLog.filter(function (n) { return n.part === 'second'; })[0]; T.near(((first.t - t0) / bar) % 1, 0, 0.001, 'joined on a bar line');
    clean(c);
  });

  T.test('audio: 22 minutes of day music: varied, on time, no leak', function () {
    var g = mkGame('day'), c = fresh(g), max = 0, secs = {}, notes = 0, lead = 0; g.fort.count = 300; g.fort.rooms = [{}, {}, {}];
    for (var i = 0; i < 22 * 60 * 20; i++) {
      c.currentTime += 0.05; A.frame(0.05, g); A.noteLog.forEach(function (n) { notes++; if (n.part === 'lead') lead++; T.ok(n.t >= c.currentTime && n.t < c.currentTime + 0.8, 'on time: ' + n.part + ' ' + (n.t - c.currentTime)); }); A.noteLog.length = 0;
      var s = A._debug.seq(); secs[s.pass + s.name + s.si + s.lead] = 1;
      if (i % 200 === 0) { max = Math.max(max, c.live()); c.nodes = c.nodes.filter(function (x) { return x.outs.length; }); c.sources = []; }
    }
    T.log('live nodes max ' + max + ', music voices ' + A._debug.busCount('music') + ', notes ' + notes + ' (' + lead + ' melody), sections heard ' + Object.keys(secs).length); T.ok(max < 420, 'live nodes ' + max); T.ok(lead > 1500 && notes > 5000, 'it really played'); T.ok(Object.keys(secs).length > 50); clean(c);
  });

  T.test('audio: day > dusk > night > boss > dawn: beat-synced, stings between, no gap, no click', function () {
    var g = mkGame('day'), c = fresh(g); run(c, 7.3, g); T.eq(A.songId, 'day'); var day = A._debug.seq();
    g.state = 'dusk'; g.S = { mode: 'night', raiders: [], heroes: [] }; run(c, 1 / 60, g); var night = A._debug.seq(), beat = 60 / 88, T1 = day.end;
    T.near(((T1 - day.t0) / beat) % 1 % 0.9999, 0, 0.002, 'day leaves on a beat'); T.near(night.t0 - T1, A.STINGS.dusk.len, 1e-6, 'night starts as the sting ends'); T.ok(T1 - c.currentTime < 0.75, 'without a long wait');
    T.near(day.gain.gain.at(T1), A.SONGS.day.vol, 1e-6); T.eq(day.gain.gain.at(T1 + 0.36), 0, 'faded'); T.ok(day.gain.gain.at(T1 + 0.1) > A.SONGS.day.vol * 0.5, 'smoothly');
    g.state = 'night'; A.music('night'); T.ok(A._debug.seq() === night, 'asking again changes nothing'); run(c, 6, g); T.eq(A.songId, 'night'); T.eq(A.drumCount.be || 0, 0);
    g.S.raiders.push(raider(1, 'boss')); run(c, 6, g); T.eq(A.songId, 'boss'); T.ok(A._debug.seq() === night, 'the boss drums join the same tune'); T.ok(A.drumCount.be > 4, 'belly drums');
    g.S.raiders[0].going = 'gone'; run(c, 1, g); T.eq(A.songId, 'night');
    SF.game = g; SF.events.emit('nightOver', { result: { kept: 5 } }); SF.events.emit('state', { state: 'dawn', prev: 'night' }); g.state = 'dawn'; run(c, 5, g); T.eq(A.songId, 'day'); T.ok(names().indexOf('sting:dawn') >= 0);
    T.eq(names().filter(function (n) { return n === 'sting:dawn'; }).length, 1, 'one rooster'); run(c, 3, g); T.eq(A._debug.outgoing().length, 0, 'old tunes released');
    /* every envelope of every sound starts and ends at zero */
    c.nodes.forEach(function (n) { if (n.kind === 'gain' && n.gain.ev.length === 4 || n.kind === 'gain' && n.gain.ev.length === 5) { var e = n.gain.ev; if (e[0].k === 'set' && e[1].k === 'lin') { T.eq(e[0].v, 0); T.eq(e[e.length - 1].v, 0); T.ok(e[1].t - e[0].t >= 0.0019, 'attack of ' + (e[1].t - e[0].t)); } } });
    clean(c);
  });

  T.test('audio: quiet night gets the lullaby, then the rooster', function () {
    var g = mkGame('day'), c = fresh(g); run(c, 2, g); g.state = 'dusk'; run(c, 1, g); T.eq(A.songId, 'night'); g.S = { mode: 'night', quiet: true, raiders: [], heroes: [] }; g.state = 'night'; run(c, 5, g); T.eq(A.songId, 'lullaby');
    T.ok(A.noteLog.some(function (n) { return n.song === 'lullaby'; })); g.state = 'dawn'; g.S = null; run(c, 5, g); T.eq(A.songId, 'day'); clean(c);
  });

  T.test('audio: long actions keep sounding: bath humming, snores, sucker gloves', function () {
    var g = mkGame('night'), c = fresh(g), b = raider(1, 'tiptoe', { act: 'bathe' }), s = raider(2, 'boss', { act: 'sleep' }), cl = raider(3, 'climber', { act: 'clamber' }); g.S = { mode: 'night', raiders: [b, s, cl], heroes: [{ who: 'capy', x: 12, y: 0, z: 12, act: 'idle' }] };
    run(c, 5, g); var n = names(); function k(x) { return n.filter(function (y) { return y === x; }).length; }
    T.ok(k('say:hum') >= 2, 'hums ' + k('say:hum')); T.eq(k('snore'), 2, 'snores'); T.ok(k('sucker') > 8, 'suckers'); g.paused = true; run(c, 0.1, g); var m = A.played.length; run(c, 3, g); T.eq(A.played.length, m, 'paused: quiet'); T.near(A.mix.bus.music.gain.value, A.BUS.music * 0.4, 1e-6, 'music ducked');
    g.paused = false; b.going = 'gone'; run(c, 1, g); T.near(A.mix.bus.music.gain.value, A.BUS.music, 1e-6); clean(c);
  });

  T.test('audio: world sounds are panned and fade with distance; interface sounds are not', function () {
    var c = fresh(); SF.render = { cam: { x: 12, y: 0, z: 12, yaw: 0, dist: 17 } };
    var r = A.place(20, 0, 12), l = A.place(4, 0, 12), f = A.place(12, 0, -8), n = A.place(12, 0, 12); T.ok(r.pan > 0.2 && l.pan < -0.2 && Math.abs(n.pan) < 0.01, 'left and right'); T.ok(f.vol < n.vol * 0.5 && f.vol >= 0.1, 'far is quieter, still there');
    SF.render.cam.yaw = Math.PI; T.ok(A.place(20, 0, 12).pan < -0.2, 'turns with the camera'); SF.render.cam.dist = 9; T.ok(A.place(12, 0, 12).vol > n.vol, 'closer camera, louder');
    A.sfx('bonk', { x: 20, y: 0, z: 12 }); var p = c.nodes.filter(function (x) { return x.kind === 'pan'; }); T.eq(p.length, 1); A.sfx('tap'); T.eq(c.nodes.filter(function (x) { return x.kind === 'pan'; }).length, 1); SF.render = undefined; clean(c);
  });

  T.test('audio: stress: 60 mixed events a frame for 20 s stay capped and leak nothing', function () {
    var g = mkGame('night'), c = fresh(g), kinds = SF.RAIDER_IDS, rs = [], i, maxS = 0, maxV = 0, maxM = 0, maxN = 0, rng = new SF.RNG(3);
    for (i = 0; i < 8; i++) rs.push(raider(i, kinds[i % 5], { act: ['bathe', 'sleep', 'giggle', 'clamber', 'dig', 'stuck', 'push', 'run'][i] })); g.S = { mode: 'night', raiders: rs, heroes: [] }; g.fort.count = 1000;
    var types = Object.keys(A.reactions).filter(function (t) { return t !== 'state'; });
    run(c, 20, g, function () {
      for (var j = 0; j < 60; j++) { var r = rs[rng.int(0, 7)]; r.x = rng.range(0, 24); SF.events.emit(rng.pick(types), { r: r, id: rng.pick(SF.TOYS), i: rng.int(0, 500), n: rng.int(1, 5), cells: [[1, 0, 1], [2, 0, 1]], how: 'home', x: r.x, y: 0, z: 3, fell: 3, what: 'tap', on: true }); }
      maxS = Math.max(maxS, A._debug.busCount('sfx')); maxV = Math.max(maxV, A._debug.busCount('voice')); maxM = Math.max(maxM, A._debug.busCount('music')); maxN = Math.max(maxN, c.live());
    });
    T.log('peak voices: sfx ' + maxS + ', voice ' + maxV + ', music ' + maxM + '; live nodes ' + maxN); T.ok(maxS <= A.MAX_SFX && maxV <= A.MAX_VOICE && maxM <= A.MAX_MUSIC, 'caps'); T.ok(maxN < 1100, 'nodes ' + maxN);
    g.S = null; A.music(null); run(c, 8, null); T.eq(A.songId, null); T.eq(A._debug.voices().length, 0, 'all voices released'); T.eq(c.sources.filter(function (s) { return s.t1 == null; }).length, 0, 'every source has a stop time'); T.ok(c.live() < 20, 'only the mixer is left: ' + c.live()); clean(c);
  });

  T.test('audio: a whole real raid from sim.js: heard, capped, clean', function () {
    if (!SF.sim || !SF.grid) { T.log('sim.js not there yet: skipped'); return; }
    var g = mkGame('night'), c = fresh(g), f = SF.grid.create(), x, z, heard = {}, max = 0, types = {}, sec = 0;
    for (x = 9; x < 16; x++) for (z = 9; z < 16; z++) if (x === 9 || x === 15 || z === 9 || z === 15) SF.grid.place(f, x === 9 && z === 12 ? 'door' : 'block', x, 0, z, 0, 0);
    SF.grid.place(f, 'tramp', 7, 0, 12, 2, 0); SF.grid.place(f, 'bath', 11, 0, 11, 0, 0); SF.grid.place(f, 'honey', 10, 0, 12, 0, 0); SF.grid.place(f, 'whoopee', 5, 0, 12, 0, 0);
    g.fort = f; g.S = SF.sim.create({ mode: 'night', fort: f, night: 10, seed: 5, help: 0, players: 1, list: ['tiptoe', 'springs', 'boss', 'climber', 'digger'] });
    while (!g.S.over && sec < 100) { sec += 1 / 60; c.currentTime += 1 / 60; SF.sim.step(g.S, [null]); g.S.events.forEach(function (e) { types[e.type] = (types[e.type] || 0) + 1; SF.events.emit(e.type, e); }); A.frame(1 / 60, g); A.played.forEach(function (p) { heard[p.name] = (heard[p.name] || 0) + 1; }); A.played.length = 0; if (c.nodes.length > 4000) { max = Math.max(max, c.live()); c.nodes = c.nodes.filter(function (n) { return n.outs.length; }); } }
    T.log(sec.toFixed(0) + ' s, live nodes max ' + max + ', events ' + JSON.stringify(types)); T.log('heard ' + JSON.stringify(heard));
    T.ok(heard.bush >= 5 && heard.step > 50 && A.drumCount.be > 0, 'raid sounds'); for (var k in types) T.ok(A.reactions[k], 'event ' + k + ' has a reaction'); T.ok(max < 700, 'nodes ' + max); clean(c);
  });

  T.test('audio: mute makes nothing new; bad input is harmless; warping is silent', function () {
    var g = mkGame('day'), c = fresh(g); run(c, 2, g); A.setMuted(true); run(c, 0.2, g); T.eq(A.mix.master.gain.value, 0); var n = c.nodes.length; A.sfx('tap'); SF.events.emit('room', {}); run(c, 2, g); T.eq(c.nodes.length, n, 'no nodes while muted');
    A.setMuted(false); run(c, 1, g); T.eq(A.mix.master.gain.value, 1); T.ok(c.nodes.length > n, 'music goes on');
    A.sfx('no such sound'); A.sfx('star', { x: NaN, z: 2, vol: NaN, n: 'a' }); A.music('no such tune'); T.eq(A.songId, 'day'); for (var t in A.reactions) if (t !== 'state') SF.events.emit(t, {}); T.eq(A.errors.join(), '', 'empty events do not throw');
    g.warping = true; n = A.played.length; SF.events.emit('undo', {}); T.eq(A.played.length, n, 'warp'); g.warping = false; clean(c); SF.game = undefined; A._debug.detach();
  });
};
