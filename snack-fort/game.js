/* =====================================================================
 * SNACK FORT - game.js : SF.game, the main loop and the states.
 * =====================================================================
 * Everything in core.js "GAME" plus what the presentation lanes may read:
 *   stateT, stateLen   seconds spent in this state / its planned length (0 = open end)
 *   intro              {t, len, i, y} while the cupcake stand falls onto a new island, else null
 *   hint               the ghost hand, or null (set after 4 s without play, gone at the first touch).
 *                        {kind:'drag', cells:[[x,y,z]...]}      drag along these cells
 *                        {kind:'tray', id, cells:[[x,y,z]]|[]}  take this piece from the tray (then put it there)
 *                        {kind:'place', id, cells:[[x,y,z]]}    tap this cell
 *                        {kind:'moon'}   {kind:'raider', uid}   tap it
 *   wiggle             null | piece id | 'moon'  this button wants to be pressed (tutorial)
 *   moonReady          false only in the first minutes, until the first present is open and there is a room or a toy
 *   builtAt            G.time of the last placed piece (input.js: a tap on Capy is a tap on the cell for a moment)
 *   sparkAt            G.time of player two's last key (input.js gives the arrow keys back to Capy after 10 s)
 *   tonight            {night, list:[raiderId...], faces:[{kind, n}], gates: how many bushes}
 *   gift, present      the present being opened (SF.progress GIFT) ; choices may be empty: cmd('present') closes it
 *   result             last night's S.result | null (quiet)   quiet   true during a Quiet Night
 *   replay             {uid, t, len (sim seconds), k 0..1, x,y,z (his place), path [[x,y,z]...] of the whole clip, speed} | null
 *   photo              last cmd('photo') canvas | null (ui.js draws the slot pictures from the saves itself)
 *   cut                highest level shown | null      players 1|2      walking (the next tap walks; input.js says so with cmd('tapCapy', bool))
 *   hatOn              Capy's hat id | null
 *   store              {get(key), set(key, text)}  (localStorage; tests bring their own)
 *   boot({search, store})  tick(dt)  report(owner, error)  save()  openSlot(n)
 * Events: ui {what:'tap'|'open'|'close'|'photo'} for the commands tool color turnPiece turn level moon pause hat photo; placed {id, cells:[[x,y,z]], special, n (how many so far in this stroke)}, removed {id, cells, n}, paint {cells, col, n};
 *   drop also comes for the intro ({id:'stand', intro:true, from, to}); events of the replay carry replay:true.
 * While a raid runs the mesh shows S.fort (the clone); at dawn its pieces pop back one by one, then G.fort is shown again.
 * A lane that throws is reported once (G.errors) and the game goes on without it.
 * Hooks with fort=, all=1, night= or state= never write the save (as fresh=1).
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var DT = SF.DT, MAX_STEPS = 6, KEY = 'snackFort.v1', HINT_AFTER = 4, DUSK = 2, DAWN = 3, QUIET = 8;
  var SEEN = 0.8, REC_EVERY = 3, CLIP = 4, SLOW = 0.5, MAXB = 18, STRIDE = 14, MAX_SAMPLES = 2600;
  var G = SF.game = {
    state: 'boot', paused: false, screen: null, fort: null, B: null, S: null, P: null, fs: null, time: 0, stateT: 0, stateLen: 0, alpha: 1, frames: 0,
    intro: null, hint: null, wiggle: null, moonReady: true, tonight: null, gift: null, present: null, result: null, quiet: false, replay: null, photo: null,
    cut: null, players: 1, walking: false, hatOn: null, builtAt: -99, sparkAt: -99, errors: [], params: {}, store: null, booted: false, warping: false };
  var ctl = [newCtl(), newCtl()], inputs = [ctl[0], ctl[1]], acc = 0, saveAt = 0, noSave = false, rng = null;
  var idle = 0, stroke = null, shown = null, shadow = null, shadowV = -1;
  var brain = { wait: 2, seen: null, last: '', at: null, hug: 0 }, tut = null, hintKey = '', evening = null, lastPut = null, edge = null, lostT = 0, dawnJob = null, rec = null, simErr = 0, gateTurn = 0, bot = 0, unsaved = false;

  function newCtl() { return { mx: 0, mz: 0, swing: false, go: null, hunt: null }; }
  function T() { return SF.progress.TUT; }
  function lane(n) { return SF[n] || null; }

  /* ---------------- errors: once in the console, always in G.errors, never fatal ---------------- */
  var seen = {};
  function report(owner, e) {
    var msg = owner + ': ' + (e && e.message || e), key = msg.slice(0, 160);
    if (seen[key]) { seen[key]++; return; }
    seen[key] = 1; G.errors.push(msg); if (G.errors.length > 60) G.errors.shift();
    if (typeof console !== 'undefined') console.error('[snack-fort] ' + msg + (e && e.stack ? '\n' + String(e.stack).split('\n').slice(1, 4).join('\n') : ''));
  }
  G.report = report;
  /* call a presentation lane if it is there */
  function call(name, fn, a, b, c, d) {
    var o = SF[name]; if (!o || typeof o[fn] !== 'function') return undefined;
    try { return o[fn](a, b, c, d); } catch (e) { report(name + '.' + fn, e); return undefined; }
  }
  function emit(type, ev) { ev = ev || {}; if (!ev.type) ev.type = type; try { SF.events.emit(type, ev); } catch (e) { report('event ' + type, e); } }

  /* ---------------- states ---------------- */
  function setState(s, len) {
    var prev = G.state; G.state = s; G.stateT = 0; G.stateLen = len || 0; idle = 0; G.hint = null; hintKey = '';
    if (stroke) endStroke();
    emit('state', { state: s, prev: prev });
  }
  function dayish() { return G.state === 'day' || G.state === 'choose' || G.state === 'present'; }

  /* ---------------- what the mesh shows: a diff against a shadow copy finds every change, whoever made it ---------------- */
  function show(f) {
    shown = f; if (!shadow) shadow = { id: new Uint8Array(SF.N), rot: new Uint8Array(SF.N), col: new Uint8Array(SF.N) };
    shadow.id.set(f.id); shadow.rot.set(f.rot); shadow.col.set(f.col); shadowV = f.version;
    call('render', 'setFort', f);
  }
  function sync() {
    var f = shown, s = shadow; if (!f || f.version === shadowV) return null;
    shadowV = f.version;
    var out = null;
    for (var i = 0; i < SF.N; i++) if (f.id[i] !== s.id[i] || f.rot[i] !== s.rot[i] || f.col[i] !== s.col[i]) {
      (out || (out = [])).push({ i: i, a: [s.id[i], s.rot[i], s.col[i]], b: [f.id[i], f.rot[i], f.col[i]] });
      s.id[i] = f.id[i]; s.rot[i] = f.rot[i]; s.col[i] = f.col[i];
    }
    if (out) call('render', 'changed', out);
    return out;
  }

  /* ---------------- saving ---------------- */
  function write(key, text) { if (noSave || !G.store) return; try { G.store.set(key, text); } catch (e) { /* full or private: play on */ } }
  function save() {
    saveAt = 0; if (!G.fs || !G.fort) return;
    try {
      var e = SF.grid.encode(G.fort); for (var k in e) if (k !== 'yard') G.fs[k] = e[k];
      G.P.forts[G.P.slot] = G.fs; write(KEY, G.P.json()); unsaved = false;
    } catch (err) { report('save', err); }
  }
  G.save = save;
  function mayS() { return dayish() || G.state === 'dawn' || G.state === 'replay'; }          /* never mid-raid */
  function saveSoon() { saveAt = G.time + 1; unsaved = true; }

  /* ---------------- a fort opens ---------------- */
  function devFort(name) {
    try { var f = SF.dev && SF.dev.build ? SF.dev.build(name) : null; if (!f) report('fort', 'no dev fort called ' + name); return f; } catch (e) { report('dev.build', e); return null; }
  }
  function openSlot(n) {
    var P = G.P, p = G.params, fs, fresh, f = null;
    P.slot = SF.clamp(n | 0, 0, 2); fresh = !P.forts[P.slot];
    fs = G.fs = P.forts[P.slot] || SF.progress.newFort(p.seed != null ? p.seed : Math.floor(rng.next() * 4294967296), p.tut === 0);
    P.forts[P.slot] = fs;
    if (p.tut === 0 && fs.tut !== T().DONE) { fs.tut = T().DONE; SF.progress.starter(fs); fs.tut = T().DONE; }
    if (p.all) { fs.dawns = Math.max(fs.dawns, 15); fs.tut = T().DONE; fs.yard = 2; SF.TOYS.forEach(function (id) { fs.own[id] = fs.stock[id] = 8; }); }
    if (p.fort) f = devFort(p.fort) || null;
    if (!f && fs.cells) { f = SF.grid.decode(fs); if (!f) { report('save', 'fort ' + P.slot + ' could not be read'); keepOld(); } }
    G.fort = f || SF.grid.create(); G.fort.yard = Math.max(fs.yard, p.fort ? 2 : 0);
    SF.progress.reconcile(fs, G.fort);
    if (p.all) SF.TOYS.forEach(function (id) { fs.own[id] = fs.stock[id] = 8; });
    G.hatOn = fs.hat; G.cut = null; G.gift = G.present = null; G.result = null; G.replay = null; G.quiet = false; G.walking = false; endIntro();
    stroke = null; dawnJob = null; rec = null; brain.seen = null; brain.wait = 2; brain.at = null; evening = null; lastPut = null; G.builtAt = -99;
    tut = { t: 0, roomT: 0, toyT: 0, windT: 0, show: false, trying: null, tried: {} };
    newBuild(); show(G.fort); call('render', 'setCut', null); newDay(null); plan();
    call('render', 'setNight', 0, 0); music('day');
    if (fresh && !p.fort && fs.tut === T().DRAW && !G.fort.count) startIntro();
    if (fs.gift) openGift(fs.gift); else setState('day');
  }
  G.openSlot = openSlot;
  function keepOld() { if (G.store && !noSave) { try { var t = G.store.get(KEY); if (t) G.store.set(KEY + '.bak', t); } catch (e) { /* no room */ } } }
  function newBuild() { if (G.B && G.B.fort === G.fort && G.B.stock === G.fs.stock) { build('setTool', 'place'); return; } G.B = SF.build ? SF.build.create(G.fort, G.fs.stock) : null; if (G.B && G.B.stock && G.B.stock !== G.fs.stock) G.fs.stock = G.B.stock; }
  function plan() {
    var l = SF.progress.tonight(G.fs), n = {}, faces = [];
    l.forEach(function (k) { n[k] = (n[k] || 0) + 1; }); SF.RAIDER_IDS.forEach(function (k) { if (n[k]) faces.push({ kind: k, n: n[k] }); });
    G.tonight = { night: G.fs.raidNight, list: l, faces: faces, gates: SF.nightGates(G.fs.raidNight) };
  }
  /* a day body again; `from` = the raid sim whose Capy walks on from where he stood */
  function newDay(from) {
    var h = from && from.heroes && from.heroes[0];
    G.S = null; acc = 0; ctl[0] = inputs[0] = newCtl(); ctl[1] = inputs[1] = newCtl(); simErr = 0;
    if (!SF.sim) return;
    try {
      G.S = SF.sim.create({ mode: 'day', fort: G.fort, night: G.fs.raidNight, seed: (G.fs.seed ^ (G.fs.dawns * 7919)) >>> 0, players: 1 });
      var c = h && [Math.floor(h.x), Math.floor(h.y + 0.01), Math.floor(h.z)], n = G.S.heroes[0];
      if (n && c && SF.inside(c[0], c[1], c[2]) && SF.grid.open(G.fort, c[0], c[1], c[2]) && SF.grid.support(G.fort, c[0], c[1], c[2])) {
        n.x = n.ox = c[0] + 0.5; n.y = n.oy = c[1]; n.z = n.oz = c[2] + 0.5; n.heading = h.heading; if (n.cell) n.cell = c;
      }
    } catch (e) { report('sim.create', e); }
  }
  function music(id) { call('audio', 'music', id); }

  /* ---------------- the first picture: the cupcake stand thumps onto the lawn ---------------- */
  function startIntro() {
    var c = SF.XYZ(G.fort.stand), X = lane('models'), n = G.intro = { t: 0, len: 0.75, i: G.fort.stand, y: 9, cell: c, undo: null };
    /* render.js draws the stand where the fort says it is; for these 0.75 s it is drawn higher */
    if (X && typeof X.stand === 'function') { var draw = X.stand; X.stand = function (g, x, y, z, cakes, time, tint) { return draw.call(X, g, x, y + n.y, z, cakes, time, tint); }; n.undo = function () { X.stand = draw; }; }
  }
  function endIntro() { var n = G.intro; G.intro = null; if (n && n.undo) n.undo(); }
  function stepIntro(dt) {
    var n = G.intro; if (!n) return; n.t += dt;
    var k = Math.min(1, n.t / n.len); n.y = 9 * (1 - k * k);
    if (k >= 1) {
      endIntro();
      emit('drop', { id: 'stand', intro: true, from: [n.cell[0], 9, n.cell[2]], to: n.cell });
      call('render', 'burst', 'dust', n.cell[0] + 0.5, n.cell[1], n.cell[2] + 0.5); call('render', 'shake', 0.5); call('audio', 'sfx', 'land', { x: n.cell[0] + 0.5, y: 0, z: n.cell[2] + 0.5, vol: 1.6 });
      brain.seen = 'stand'; brain.wait = 0.25;
    }
  }

  /* ---------------- Capy by himself: he potters about the island ---------------- */
  function heroCell(h) { return h.cell || [Math.floor(h.x), Math.floor(h.y + 0.01), Math.floor(h.z)]; }
  function reach(h, c, far) { var w; if (!c || !SF.nav) return null; w = SF.nav.walk(G.fort, heroCell(h), c); return w && w.length && w.length <= (far || 26) ? c : null; }
  function stood(x, y, z) { return SF.inside(x, y, z) && SF.grid.open(G.fort, x, y, z) && SF.grid.support(G.fort, x, y, z); }
  function near(c, r) {
    for (var k = 0; k < 8; k++) { var x = c[0] + rng.int(-r, r), z = c[2] + rng.int(-r, r), y = SF.inside(x, 0, z) ? SF.grid.drop(G.fort, x, Math.min(SF.H - 1, c[1] + 1), z) : -1;
      if (y >= 0 && (x !== c[0] || z !== c[2]) && stood(x, y, z) && !SF.grid.def(G.fort, x, y, z) && away2([x, y, z])) return [x, y, z]; }
    return null;
  }
  function away2(c) { return !lastPut || G.time - G.builtAt > 6 || Math.max(Math.abs(c[0] - lastPut[0]), Math.abs(c[2] - lastPut[2])) >= 2; }
  function standSpot(h) {
    var s = SF.XYZ(G.fort.stand), best = null, d = 1e9;
    SF.DIRS.forEach(function (v) { var x = s[0] + v[0], z = s[2] + v[1], c = heroCell(h), q; if (!stood(x, s[1], z)) return; q = Math.abs(x - c[0]) + Math.abs(z - c[2]); if (q < d) { d = q; best = [x, s[1], z]; } });
    return best;
  }
  function some(flag) { var a = [], f = G.fort, p; for (var i = 0; i < SF.N; i++) if (f.id[i] && (p = SF.PIECES[f.id[i]]) && (p.id === flag || p[flag]) && !p.solid) a.push(i); return a.length ? SF.XYZ(rng.pick(a)) : null; }
  var IDEAS = {
    stroll: [3, function (h) { return near(heroCell(h), 5); }], cakes: [2, standSpot],
    look: [4, function () { return brain.seen && brain.seen !== 'stand' ? near(brain.seen, 2) : null; }],
    toy: [2.5, function () { var c = some('toy'); return c; }], cosy: [1.5, function () { return some('comfy'); }], flowers: [1.5, function () { return some('flowers'); }],
    room: [2.5, function () { var r = G.fort.rooms; return r && r.length ? SF.XYZ(rng.pick(rng.pick(r).cells)) : null; }],
    friend: [3, function () { var r = G.S.raiders && G.S.raiders[0]; return r ? near([Math.floor(r.x), Math.floor(r.y), Math.floor(r.z)], 2) : null; }] };
  /* he turns to what he came to see; beside the cupcakes his heart goes out to them */
  function adore() { var s = SF.XYZ(G.fort.stand); brain.at = [s[0] + 0.5, s[2] + 0.5]; brain.hug = 1; }
  function lookAt(h, dt) {
    var dx = brain.at[0] - h.x, dz = brain.at[1] - h.z, turn = SF.wrapAngle(Math.atan2(dx, dz) - h.heading), near1 = dx * dx + dz * dz < 1.7;
    if (Math.abs(turn) > 0.02) h.heading = SF.wrapAngle(h.heading + turn * SF.damp(9, dt)); else if (!brain.hug) brain.at = null;
    if (brain.hug && near1 && Math.abs(turn) < 0.3) { brain.hug = 0; call('render', 'burst', 'hearts', h.x, h.y + 0.9, h.z, { n: 3 }); }
  }
  function potter(dt) {
    var S = G.S, h = S && S.heroes && S.heroes[0]; if (!h || !SF.nav) return;
    if (ctl[0].mx || ctl[0].mz) { brain.wait = 7; brain.at = null; return; }
    if (h.act !== 'idle' || (h.path && h.path.length)) { brain.wait = Math.max(brain.wait, 0.8); return; }
    if (brain.at) lookAt(h, dt);
    if (h && lastPut && G.time - G.builtAt < 6) { brain.wait = Math.max(brain.wait, 0.5); if (away2(heroCell(h))) return; ctl[0].go = reach(h, near(lastPut, 4)) || ctl[0].go; brain.at = null; return; }       /* not under the building hand */
    if (tut.trying && G.fs.tut === T().TOY) { var r0 = S.raiders[0]; if (r0) { brain.at = [r0.x, r0.z]; brain.hug = 0; } brain.wait = 1.5; return; }       /* the show belongs to the wind-up cheetah: Capy keeps off the toys and watches */
    if ((brain.wait -= dt) > 0 || stroke) return;
    if (brain.seen === 'stand') { brain.seen = null; ctl[0].go = reach(h, standSpot(h)); adore(); brain.wait = 5; return; }       /* first of all: hug the cupcakes */
    for (var tries = 0; tries < 3; tries++) {
      var sum = 0, k, r; for (k in IDEAS) sum += k === brain.last ? 0 : IDEAS[k][0]; r = rng.next() * sum;
      for (k in IDEAS) { if (k === brain.last) continue; r -= IDEAS[k][0]; if (r <= 0) break; }
      var c = reach(h, IDEAS[k][1](h)); if (!c) continue;
      brain.at = null; if (k === 'cakes') adore(); else if (k === 'look') { brain.at = [brain.seen[0] + 0.5, brain.seen[2] + 0.5]; brain.hug = 0; brain.seen = null; }
      brain.last = k; ctl[0].go = c; brain.wait = rng.range(1.5, 4.5); return;
    }
    brain.wait = 1;
  }

  /* ---------------- the simulation ---------------- */
  function step() {
    var S = G.S; if (!S) return;
    try { SF.sim.step(S, inputs); simErr = 0; } catch (e) {
      report('sim.step', e); inputs[0].go = inputs[0].hunt = null; inputs[1].go = inputs[1].hunt = null;
      if (++simErr > 90) { if (G.state === 'night') endNight(); else newDay(null); }
      return;
    }
    for (var p = 0; p < 2; p++) { inputs[p].swing = false; inputs[p].go = null; inputs[p].hunt = null; }
    var ev = S.events; for (var i = 0; ev && i < ev.length; i++) onSim(S, ev[i]);
    if (S.mode === 'night' && rec) record(S);
  }
  function onSim(S, e) {
    var fresh = e.type === 'chain' && stickerFor(e);
    if (e.type === 'push' || e.type === 'restore' || e.type === 'squeeze') { var ch = sync(); if (ch && rec) rec.fort.push({ t: S.t, ch: ch }); }
    if (rec) note(S, e, fresh);
    emit(e.type, e);
  }
  function stickerFor(e) {
    var pair = e.a + '>' + e.b, k = SF.progress.pairKey(pair);
    if (k && SF.progress.sticker(G.fs, pair)) { emit('sticker', { pair: k, a: e.a, b: e.b, r: e.r }); if (mayS()) saveSoon(); else unsaved = true; return true; }
    return false;
  }
  function run(dt) {
    acc += dt; var n = 0, S = G.S;
    while (acc >= DT && n < MAX_STEPS) { step(); acc -= DT; n++; if (G.S !== S) { acc = 0; break; } }
    if (acc >= DT) acc = 0;                                    /* too far behind: drop the time, never spiral */
    G.alpha = SF.clamp(acc / DT, 0, 1);
  }

  /* ---------------- a stroke of the building hand ---------------- */
  function pick(px, py) { return typeof px === 'number' ? call('render', 'pick', px, py) || null : null; }
  function ray(px, py) { var M = lane('mesh'), R = lane('render'); return M && M.ray && R && R.camera && typeof px === 'number' ? call('mesh', 'ray', R.camera, px, py) || null : null; }
  function build(fn, a, b, c) { if (!G.B) return null; try { return G.B[fn](a, b, c); } catch (e) { report('build.' + fn, e); return null; } }
  function lastCol(ch, c) { var i = SF.I(c[0], c[1], c[2]); for (var k = 0; k < ch.length; k++) if (ch[k].i === i) return ch[k].a[2]; return 0; }
  function group(ch, test) { var by = {}; ch.forEach(function (c) { var id = test(c); if (id) (by[id] || (by[id] = [])).push(SF.XYZ(c.i)); }); return by; }
  function edited(res, quietly) {
    var ch = sync(), balloons = (G.fort.balloons || []).length, k;
    if (!ch) { if (res && !res.ok && res.why && stroke && !stroke.nope && !stroke.n) { stroke.nope = true; emit('nope', { why: res.why }); } return; }
    if (!quietly) {
      var moved = {}; (res && res.dropped || []).forEach(function (d) { [d.from, d.to].forEach(function (c) { moved[typeof c === 'number' ? c : SF.I(c[0], c[1], c[2])] = 1; }); });
      var put = group(ch, function (c) { return c.b[0] && c.b[0] !== c.a[0] && !moved[c.i] ? SF.PIECES[c.b[0]].id : null; }), turned = group(ch, function (c) { return c.b[0] && c.b[0] === c.a[0] && c.b[1] !== c.a[1] ? SF.PIECES[c.b[0]].id : null; });
      var gone = group(ch, function (c) { return c.a[0] && c.b[0] !== c.a[0] && !moved[c.i] ? SF.PIECES[c.a[0]].id : null; }), dyed = ch.filter(function (c) { return c.b[0] && c.b[0] === c.a[0] && c.b[1] === c.a[1]; });
      var n = stroke ? stroke : { n: 0 };
      for (k in gone) if (!(k === 'stand' && put.stand)) { n.n += gone[k].length; emit('removed', { id: k, cells: gone[k], col: lastCol(ch, gone[k][0]), n: n.n }); }
      for (k in put) { n.n += put[k].length; emit('placed', { id: k, cells: put[k], special: res && res.special || (k === 'stand' ? 'stand' : null), n: n.n }); brain.seen = lastPut = put[k][put[k].length - 1]; G.builtAt = G.time; reveal(put[k]); }
      for (k in turned) { n.n++; emit('placed', { id: k, cells: turned[k], special: 'turn', n: n.n }); }
      if (dyed.length) { n.n += dyed.length; emit('paint', { cells: dyed.map(function (c) { return SF.XYZ(c.i); }), col: dyed[0].b[2], n: n.n }); }
    }
    (res && res.dropped || []).forEach(function (d) { var to = typeof d.to === 'number' ? d.to : SF.I(d.to[0], d.to[1], d.to[2]), p = SF.PIECES[G.fort.id[to]]; emit('drop', { from: d.from, to: d.to, id: p ? p.id : null }); });
    (res && res.newRooms || []).forEach(function (r) { emit('room', { room: r }); });
    if (balloons !== G.balloons) { if (G.balloons != null) emit('balloon', { on: balloons > G.balloons }); G.balloons = balloons; }
    saveSoon();
  }
  /* whatever the hand builds is never hidden above the cut */
  function topLevel() { for (var i = SF.N - 1; i >= 0; i--) if (G.fort.id[i]) return SF.XYZ(i)[1]; return 0; }
  function reveal(cells) {
    if (G.cut == null) return; var y = -1; cells.forEach(function (c) { y = Math.max(y, c[1]); }); if (y <= G.cut) return;
    G.cut = y >= topLevel() ? null : y; call('render', 'setCut', G.cut);
  }
  function endStroke() { if (!stroke) return; var r = build('end'); edited(r); stroke = null; }

  /* ---------------- moon, night, dawn ---------------- */
  function ring() {
    if (G.fs.tut < T().TOY && G.fs.dawns === 0) { firstGift(); return; }                /* nobody goes to bed before the first present */
    if (G.fs.tut !== T().DONE && G.fs.dawns === 0) nightfall(false); else setState('choose');
  }
  function firstGift() { var g = SF.progress.starter(G.fs); if (SF.progress.empty(g)) return; openGift(g); saveSoon(); }
  function nightfall(quiet) {
    if (!SF.sim) return;
    if (stroke) endStroke();
    G.quiet = !!quiet; G.result = null; G.wiggle = null; G.walking = false;
    if (G.fs.tut !== T().DONE) { if (G.fs.tut < T().MOON) G.fs.todo = G.fort.rooms.length ? T().TOY : T().DOOR; G.fs.tut = T().MOON; }             /* closing the page now comes back to this evening */
    save(); try { evening = JSON.stringify(G.fs); } catch (e) { evening = null; }
    G.cut = null; call('render', 'setCut', null); build('hover', null);
    var h = G.S && G.S.heroes[0]; if (h) ctl[0].go = reach(h, standSpot(h), 60);
    call('render', 'setNight', 1, DUSK); music(quiet ? 'lullaby' : G.tonight.list.indexOf('boss') >= 0 ? 'boss' : 'night');
    setState('dusk', DUSK);
  }
  function startNight() {
    var q = G.quiet, n = G.fs.raidNight, was = G.S && G.S.heroes && G.S.heroes[0], S;
    if (G.fs.tut !== T().DONE) G.fs.tut = T().NIGHT;
    try {
      S = SF.sim.create({ mode: 'night', fort: G.fort, night: n, seed: SF.hash(G.fs.seed + ':raid:' + n), help: G.fs.help, dare: G.fs.dare, start: was ? { x: was.x, y: was.y, z: was.z, heading: was.heading } : undefined, quiet: q, players: G.players, list: q ? [] : G.tonight.list, len: q ? QUIET : SF.nightLen(n) });
    } catch (e) { report('sim.create', e); G.fs.tut = T().DONE; setState('day'); call('render', 'setNight', 0, 1); music('day'); return; }
    ctl[0] = inputs[0] = newCtl(); ctl[1] = inputs[1] = newCtl(); acc = 0; simErr = 0; bot = 0;
    rec = q ? null : { n: 0, tick: 0, buf: recBuf || (recBuf = new Float32Array(MAX_SAMPLES * MAXB * STRIDE)), time: recTime || (recTime = new Float32Array(MAX_SAMPLES)), cakes: [], pushed: [], fort: [], toys: [], notes: [], who: {}, night: n };
    G.sparkAt = G.time; G.sparkled = false; G.S = S; show(S.fort || G.fort); if (q) bedtime();
    setState('night', S.len || (q ? QUIET : SF.nightLen(n)));
  }
  /* a Quiet Night: Capy goes to bed if there is one near enough (by bubble if he must), and sleeps till morning; else he dozes by the cupcakes */
  function bedtime() {
    var h = G.S.heroes[0], f = G.fort, best = null, d = 22, i, w, c; if (!h) return;
    for (i = 0; i < SF.N; i++) if (f.id[i] === SF.P.bed.n) { c = SF.XYZ(i); w = SF.nav ? SF.nav.walk(f, heroCell(h), c) : null; w = w ? w.length : 6 + Math.abs(c[0] + 0.5 - h.x) + Math.abs(c[2] + 0.5 - h.z); if (w < d) { d = w; best = c; } }
    ctl[0].go = best; G.bed = !!best; doze = 0.8;
  }
  var doze = 0;
  function sleepy(dt) {
    var h = G.S && G.S.heroes[0]; if (!h) return;
    if (h.act === 'nap') h.actLen = 99; else if (!G.bed && h.act === 'idle' && (doze -= dt) <= 0) { doze = 1.1; call('render', 'burst', 'zzz', h.x, h.y + 0.8, h.z); }
  }
  function endNight() {
    if (G.state !== 'night') return;
    var S = G.S, q = G.quiet, r = null, c = S && S.cakes;
    if (!q) {
      r = S && S.result; if (!r) { var kept = c ? SF.clamp(c.stand + (c.loose ? c.loose.length : 0), 0, SF.CAKES) : SF.CAKES; r = { kept: kept, lost: SF.CAKES - kept, home: 0, slept: 0, stars: 0, pairs: [], night: G.fs.raidNight }; }
      if (S) { S.over = true; if (!S.result) S.result = r; }
    }
    G.result = r; G.replay = null; if (!q && !G.sparkled) G.players = 1;                 /* nobody moved Sparkle: she stays at home tomorrow */
    var clip = rec ? bestClip() : null, last = (S && S.pushed || []).slice();
    G.gift = SF.progress.dawn(G.fs, r); G.fort.yard = G.fs.yard;
    dawnJob = { clip: clip, back: last, n: last.length, done: 0, from: S };
    if (rec && !clip) rec = null;
    plan(); save();
    call('render', 'setNight', 0, DAWN); music('day'); setState('dawn', DAWN);
  }
  function stepDawn() {
    var j = dawnJob, f = G.S && G.S.fort, t = G.stateT;
    if (j && j.n) while (j.done < j.n && t >= 0.5 + 1.6 * j.done / j.n) {
      var s = j.back[j.done++]; try { SF.grid.restore(f, s); } catch (e) { report('grid.restore', e); }
      sync(); emit('restore', { i: s.i, id: typeof s.id === 'number' ? (SF.PIECES[s.id] || {}).id : s.id, h: null, dawn: true });
    }
    if (t < DAWN) return;
    if (j && j.clip) startReplay(j.clip); else morning();
  }
  function morning() {
    var from = dawnJob && dawnJob.from; dawnJob = null; rec = null; G.replay = null; G.quiet = false;
    show(G.fort); call('render', 'setNight', 0, 0.6); newBuild(); newDay(from);
    if (SF.progress.empty(G.gift)) { G.gift = null; setState('day'); } else openGift(G.gift);          /* an empty box is never opened */
  }
  function openGift(g) {
    G.gift = G.present = g; setState('present');
    var items = g.unlock.slice(); if (g.yard) items.push('yard'); if (g.colors) items.push('colors'); if (g.hat) items.push(g.hat);
    emit('present', { items: items, gift: g });
  }
  function closeGift() {
    var first = G.fs.tut === T().TOY, ids = G.gift.unlock; if (G.gift.hat) G.hatOn = G.fs.hat; G.gift = G.present = null; G.fs.gift = null; save(); setState('day');
    if (ids.length) emit('unlock', { ids: ids });               /* the new tiles light up in the tray */
    if (first && G.B) { choose(has('tramp') ? 'bath' : 'tramp'); tut.toyT = 0; }
  }
  function choose(id) { if (SF.progress.unlocked(G.fs).indexOf(id) < 0) return; build('select', id); emit('select', { id: id }); }

  /* ---------------- instant replay: bodies at 20 Hz, plus every event ---------------- */
  var GOING = ['in', 'out', 'home', 'gone'], recBuf = null, recTime = null, ACTS = [], ACTN = {};
  var FUN = { chain: 3, star: 0.5, bonk: 1, bigfall: 5, jam: 2, dropcake: 1, refuse: 1, sleep: 1.5, push: 0.5, full: 1, pillow: 0.5 };
  var FUNTOY = { tramp: 4, glove: 4, trapdoor: 4, pipe: 4, soap: 3, whoopee: 3, honey: 1.5, bath: 1.5, bed: 0 }, JOKE = { toy: 1, chain: 1, bigfall: 1, jam: 1, sleep: 1, gone: 1 };
  function actN(a) { if (ACTN[a] == null) { ACTN[a] = ACTS.length; ACTS.push(a); } return ACTN[a]; }
  function idx(v) { return typeof v === 'number' ? v : -1; }
  function record(S) {
    var r = rec; if (r.tick++ % REC_EVERY || r.n >= MAX_SAMPLES) return;
    var b = r.buf, o = r.n * MAXB * STRIDE, k = 0, i, x, all = S.raiders;
    r.time[r.n] = S.t;
    for (i = 0; i < MAXB; i++) b[o + i * STRIDE] = 0;
    for (i = 0; i < S.heroes.length && k < 2; i++, k++) { x = S.heroes[i]; body(b, o + k * STRIDE, 1 + i, x, 0, 0, x.swingT == null ? 9 : Math.min(9, x.swingT)); }
    for (k = 2, i = 0; i < all.length && k < MAXB; i++) { x = all[i]; if (x.going === 'gone') continue; body(b, o + k * STRIDE, 10 + x.uid, x, x.stars ? x.stars.length : 0, x.cake ? 1 : 0, idx(x.wants)); r.who[x.uid] = x; k++; }
    var c = S.cakes, p = r.cakes[r.cakes.length - 1], q = r.pushed[r.pushed.length - 1];
    if (!p || p.stand !== c.stand || p.lost !== c.lost || p.loose.length !== c.loose.length) r.cakes.push({ n: r.n, stand: c.stand, lost: c.lost, loose: c.loose.map(function (l) { return { uid: l.uid, x: l.x, y: l.y, z: l.z, t: l.t }; }) });
    if (!q || q.list.length !== S.pushed.length) r.pushed.push({ n: r.n, list: S.pushed.slice() });
    r.n++;
  }
  function body(b, o, tag, x, stars, cake, extra) {
    b[o] = tag; b[o + 1] = x.x; b[o + 2] = x.y; b[o + 3] = x.z; b[o + 4] = x.heading; b[o + 5] = actN(x.act); b[o + 6] = x.actT || 0; b[o + 7] = x.actLen || 0;
    b[o + 8] = stars; b[o + 9] = cake; b[o + 10] = extra; b[o + 11] = idx(x.toy); b[o + 12] = GOING.indexOf(x.going);
  }
  function note(S, e, fresh) {
    if (e.type === 'toy' && S.toys && S.toys[e.i]) { var y = S.toys[e.i]; rec.toys.push({ t: S.t, i: e.i, s: { readyAt: y.readyAt, usedAt: y.usedAt, by: y.by } }); }
    var w = e.type === 'gone' ? (e.how === 'trip' ? 5 : 0) : (e.type === 'toy' ? FUNTOY[e.id] || 0 : FUN[e.type] || 0) * (e.type === 'chain' ? (e.n || 2) - 1 : 1);
    if (fresh) w += 4;                                         /* two surprises that never met before: that is the one to show */
    if (e.type !== 'step' && rec.notes.length < 4000) rec.notes.push({ t: S.t, w: w, uid: e.r ? e.r.uid : 0, e: e });
  }
  /* the CLIP seconds in which one cheetah has the best time (his friends' troubles and a rescued cupcake count a little). Toys come first: a clip of
   * nothing but pillows is only for a night with nothing else. It ends shortly after he has landed, and it must be possible to see it */
  function bestClip() {
    var a = rec.notes.filter(function (n) { return n.w > 0 && n.uid; }), saved = rec.notes.filter(function (n) { return n.e.type === 'rescue'; }), all = [], best = null, end1 = rec.n ? rec.time[rec.n - 1] : 0;
    /* a chain is told from the end of the first surprise, everything else from just before it happens */
    a.forEach(function (s) { [0.9, 2.2].forEach(function (lead) {
      if (lead > 1 && s.e.type !== 'chain') return;
      var t0 = Math.max(0, s.t - lead), sum = 0, end = s.t, joke = false, land = 0;
      a.forEach(function (n) { if (n.t >= t0 + 0.3 && n.t <= t0 + CLIP - 0.7) { sum += n.uid === s.uid ? n.w : n.w * 0.3; if (n.uid === s.uid) { end = Math.max(end, n.t); if (JOKE[n.e.type]) joke = true; } } });
      saved.forEach(function (n) { if (n.t >= t0 + 0.3 && n.t <= t0 + CLIP - 0.7) sum += 0.8; });
      rec.notes.forEach(function (n) { if (n.uid === s.uid && (n.e.type === 'land' || n.e.type === 'bonk') && n.t >= end - 0.05 && n.t < end + 2 && !land) land = n.t; });
      if (!joke) sum *= 0.05;
      var t1 = Math.min(land ? land + 0.7 : end + 1.5, t0 + CLIP, end1); if (sum > 0.05 && t1 - t0 > 1) all.push({ sum: sum, uid: s.uid, t0: Math.max(0, Math.min(t0, t1 - 2)), t1: t1 });
    }); });
    all.sort(function (p, q) { return q.sum - p.sum || q.t0 - p.t0; });                 /* equally good: the later one, it is fresher in the mind */
    all.slice(0, 16).some(function (c) { c.path = track(c); c.seen = visible(c.path); if (!best || c.seen > best.seen + 0.05) best = c; return c.seen >= SEEN && !!(best = c); });
    return best && best.seen >= 0.4 ? best : null;
  }
  /* where he was in the clip */
  function track(c) {
    var b = rec.buf, p = [], i, k, o; for (i = 0; i < rec.n; i += 4) { if (rec.time[i] < c.t0 || rec.time[i] > c.t1) continue; for (k = 2; k < MAXB; k++) { o = (i * MAXB + k) * STRIDE; if (b[o] === 10 + c.uid) p.push([b[o + 1], b[o + 2], b[o + 3]]); } }
    return p;
  }
  /* the part of the way that can be seen from the best of eight sides. Walls of his own level count; what lies above him is a ghost anyway */
  function visible(path) {
    var f = G.S && G.S.fort, best = 0, pit = 0.72, i; if (!f || !path.length) return 0;
    for (var s = 0; s < 8; s++) {
      var n = 0, dx = Math.sin(s * Math.PI / 4) * Math.cos(pit), dy = Math.sin(pit), dz = Math.cos(s * Math.PI / 4) * Math.cos(pit);
      for (i = 0; i < path.length; i++) { var p = path[i], lev = Math.floor(p[1] + 0.3), ok = true; for (var t = 0.6; t < 9 && ok; t += 0.25) { var y = Math.floor(p[1] + 0.6 + dy * t); if (y > lev) break; var x = Math.floor(p[0] + dx * t), z = Math.floor(p[2] + dz * t); if (SF.inside(x, y, z) && SF.grid.solid(f, x, y, z)) ok = false; } if (ok) n++; }
      best = Math.max(best, n / path.length);
    }
    return best;
  }
  function startReplay(c) {
    var f = SF.grid.clone(G.fort), S = { mode: 'replay', night: rec.night, t: c.t0, len: c.t1, over: false, fort: f, raiders: [], heroes: [], toys: {}, pushed: [], cakes: { stand: 8, lost: 0, loose: [] }, left: 0, events: [], rng: null };
    G.replay = { uid: c.uid, t: 0, len: c.t1 - c.t0, k: 0, x: 12, y: 0, z: 12, path: c.path, speed: SLOW, S: S, t0: c.t0, ch: 0, toy: 0, ev: 0, ca: 0, pu: 0, row: 0, pool: {} };
    var r = G.replay; while (r.ev < rec.notes.length && rec.notes[r.ev].t < c.t0) r.ev++;
    forts(r, c.t0); G.S = S; show(f); pose(r);
    call('render', 'setNight', 0.6, 0.15); setState('replay', r.len / SLOW);
  }
  function forts(r, t) { while (r.ch < rec.fort.length && rec.fort[r.ch].t <= t) { try { SF.grid.applyChanges(r.S.fort, rec.fort[r.ch].ch, false); } catch (e) { report('grid.applyChanges', e); } r.ch++; } }
  function stepReplay(dt) {
    var r = G.replay, S = r.S; r.t = Math.min(r.len, r.t + dt * SLOW); r.k = r.t / r.len; S.t = r.t0 + r.t;
    forts(r, S.t); sync(); pose(r);
    for (; r.ev < rec.notes.length && rec.notes[r.ev].t <= S.t; r.ev++) {
      var e = rec.notes[r.ev].e, o = {}, k; if (e.type === 'nightOver') continue;
      for (k in e) o[k] = e[k]; o.replay = true; if (o.r) o.r = r.pool[10 + o.r.uid] || o.r; if (o.h) o.h = r.pool[o.h.who === 'sparkle' ? 2 : 1] || o.h;
      emit(o.type, o);
    }
    if (r.t >= r.len && G.stateT > r.len / SLOW + 0.4) morning();
  }
  function pose(r) {
    var S = r.S, b = rec.buf, n = rec.n, i, j; while (r.row < n - 2 && rec.time[r.row + 1] <= S.t) r.row++;
    var o0 = r.row * MAXB * STRIDE, o1 = Math.min(n - 1, r.row + 1) * MAXB * STRIDE, ta = rec.time[r.row], tb = rec.time[Math.min(n - 1, r.row + 1)], k = tb > ta ? SF.clamp((S.t - ta) / (tb - ta), 0, 1) : 0;
    S.raiders.length = 0; S.heroes.length = 0;
    for (i = 0; i < MAXB; i++) {
      var p = o0 + i * STRIDE, tag = b[p], q = -1; if (!tag) continue;
      for (j = 0; j < MAXB; j++) if (b[o1 + j * STRIDE] === tag) { q = o1 + j * STRIDE; break; }
      if (q < 0) q = p;
      var m = r.pool[tag]; if (!m) { m = r.pool[tag] = tag < 10 ? { who: tag === 1 ? 'capy' : 'sparkle', path: null, speed: 0, cell: [0, 0, 0] } : ghost(rec.who[tag - 10]); }
      m.x = SF.lerp(b[p + 1], b[q + 1], k); m.y = SF.lerp(b[p + 2], b[q + 2], k); m.z = SF.lerp(b[p + 3], b[q + 3], k);
      j = tb > ta ? DT / (tb - ta) : 0; m.ox = m.x - (b[q + 1] - b[p + 1]) * j; m.oy = m.y - (b[q + 2] - b[p + 2]) * j; m.oz = m.z - (b[q + 3] - b[p + 3]) * j;     /* so the drawing sees his speed */
      m.heading = b[p + 4] + SF.wrapAngle(b[q + 4] - b[p + 4]) * k; m.act = ACTS[b[p + 5]]; m.actLen = b[p + 7]; m.actT = b[p + 6] + (S.t - ta);
      m.cell[0] = Math.floor(m.x); m.cell[1] = Math.floor(m.y + 0.01); m.cell[2] = Math.floor(m.z);
      if (tag < 10) { m.swingT = b[p + 10] + (S.t - ta); m.speed = Math.sqrt(Math.pow(b[q + 1] - b[p + 1], 2) + Math.pow(b[q + 3] - b[p + 3], 2)) / Math.max(0.01, tb - ta); S.heroes.push(m); }
      else {
        m.stars.length = 0; for (j = 0; j < b[p + 8]; j++) m.stars.push(m.all[j]);
        m.cake = !!b[p + 9]; m.going = GOING[b[p + 12]] || 'in'; m.wants = b[p + 10] < 0 ? null : b[p + 10]; m.toy = b[p + 11] < 0 ? null : b[p + 11]; S.raiders.push(m);
        if (m.uid === r.uid) { r.x = m.x; r.y = m.y; r.z = m.z; }
      }
    }
    while (r.ca < rec.cakes.length && rec.cakes[r.ca].n <= r.row) S.cakes = rec.cakes[r.ca++];
    while (r.pu < rec.pushed.length && rec.pushed[r.pu].n <= r.row) S.pushed = rec.pushed[r.pu++].list;
    while (r.toy < rec.toys.length && rec.toys[r.toy].t <= S.t) { S.toys[rec.toys[r.toy].i] = rec.toys[r.toy].s; r.toy++; }
    G.alpha = 1;
  }
  function ghost(x) { var m = {}; for (var k in x) m[k] = x[k]; m.all = (x.stars || []).slice(); m.stars = []; m.cell = [0, 0, 0]; m.windup = false; return m; }

  /* ---------------- the first three minutes, and the ghost hand ---------------- */
  function free(x, y, z, id) { return !G.fort.id[SF.I(x, y, z)] && SF.grid.canPlace(G.fort, id || 'block', x, y, z).ok; }
  /* the little house the hand draws round the cupcakes: four walls, one gap for the door */
  function house() {
    var s = SF.XYZ(G.fort.stand), x0 = s[0] - 4, x1 = s[0] + 2, z0 = s[2] - 2, z1 = s[2] + 2, door = [s[0] - 1, s[1], z1], w = [[], [], [], [], []], i, filled = 0, next = null, out = 0;
    if (s[1] !== 0 || !SF.inYard(G.fort.yard, x0, z0) || !SF.inYard(G.fort.yard, x1, z1)) return null;
    for (i = z0; i <= z1; i++) w[0].push([x0, 0, i]); for (i = x0 + 1; i <= x1; i++) w[1].push([i, 0, z0]); for (i = z0 + 1; i <= z1; i++) w[2].push([x1, 0, i]); for (i = x1 - 1; i > x0; i--) if (i !== door[0]) w[i > door[0] ? 3 : 4].push([i, 0, z1]);
    w.forEach(function (side) { var miss = side.filter(function (c) { if (G.fort.id[SF.I(c[0], c[1], c[2])]) { filled++; return false; } return true; }); if (miss.length && !next) next = miss; });
    for (i = 0; i < SF.W * SF.D; i++) { var p = SF.PIECES[G.fort.id[i]]; if (p && p.id !== 'stand' && (p.solid || p.door)) out++; }
    if (SF.grid.def(G.fort, door[0], 0, door[2])) filled++;
    return { next: next, filled: filled, door: door, stray: out - filled };
  }
  /* the bath belongs in the glowing room; everything else goes where the ribbon runs over the lawn */
  function toySpot(id) {
    var f = G.fort, path = null, i, k, c, r; try { path = SF.nav && SF.nav.ribbon(f, 0); } catch (e) { report('nav.ribbon', e); }
    if (id === 'bath') for (k = 0; k < f.rooms.length; k++) for (r = f.rooms[k].cells, i = 0; i < r.length; i++) { c = SF.XYZ(r[(i + (r.length >> 1)) % r.length]); if (free(c[0], c[1], c[2], id) && SF.grid.support(f, c[0], c[1], c[2]) && !(SF.nav && SF.nav.atStand && SF.nav.atStand(f, c[0], c[1], c[2]))) return c; }
    if (path) for (i = path.length - 4; i > 1; i--) if (free(path[i][0], path[i][1], path[i][2], id) && f.roomOf[SF.I(path[i][0], path[i][1], path[i][2])] < 0) return path[i];
    return null;
  }
  function has(id) { var n = SF.P[id].n, f = G.fort.id; for (var i = 0; i < SF.N; i++) if (f[i] === n) return true; return false; }

  /* ---------------- what the child has really built (ground level), so the hand helps with that and not with a house of its own ----------------
   * survey() -> {door: a wall that closes but has no way in: {cell, face} where the door goes | null,
   *              gaps: [[x,0,z]] the fewest cells that would close the wall round the cupcakes (or behind a door) | null} */
  var sur = null, surV = -1, surF = null, LW = SF.W * SF.D;
  function survey() {
    var f = G.fort; if (surF === f && surV === f.version) return sur;
    surF = f; surV = f.version; sur = { door: null, gaps: null };
    var wall = new Uint8Array(LW), side = new Int8Array(LW), i, d, q, k, p, any = 0;
    for (i = 0; i < LW; i++) { p = SF.PIECES[f.id[i]]; if (p && p.id !== 'stand' && (p.solid || p.door)) { wall[i] = p.door ? 2 : 1; any++; } }
    if (!any) return sur;
    function next(c, d) { var x = c % SF.W + SF.DIRS[d][0], z = Math.floor(c / SF.W) + SF.DIRS[d][1]; return x < 0 || z < 0 || x >= SF.W || z >= SF.D ? -1 : x + SF.W * z; }
    function flood(from, mark) { var l = [from], n = 0; side[from] = mark; while (n < l.length) for (d = 0, q = l[n++]; d < 4; d++) { k = next(q, d); if (k >= 0 && !wall[k] && !side[k]) { side[k] = mark; l.push(k); } } return l; }
    flood(0, 1);
    var best = null; for (i = 0; i < LW; i++) if (!wall[i] && !side[i]) { var l = flood(i, 2), in1 = l.some(function (c) { for (d = 0; d < 4; d++) if (wall[next(c, d)] === 2) return true; return false; }); if (!in1 && l.length > 1 && (!best || l.length > best.length)) best = l; }
    if (best) sur.door = doorway(best); else if (!f.rooms.length) sur.gaps = gaps();
    return sur;
    /* the middle of the straight piece of wall that the ribbon meets */
    function doorway(inside) {
      var isIn = {}, runs = [], path = [], can = {}; inside.forEach(function (c) { isIn[c] = 1; }); try { path = SF.nav.ribbon(f, 0) || []; } catch (e) { report('nav.ribbon', e); }
      for (d = 0; d < 4; d++) { can = {};
        for (i = 0; i < LW; i++) { var a = next(i, d), b = next(i, (d + 2) & 3), up = SF.PIECES[f.id[i + LW]], id = wall[i] === 1 && SF.PIECES[f.id[i]].id; if (id && (id === 'block' || id === 'window' || id === 'fence') && isIn[b] && a >= 0 && side[a] === 1 && !wall[a] && !(up && (up.flat || up.id === 'stand'))) can[i] = 1; }
        for (i in can) { i = +i; var t = (d + 1) & 1 ? 1 : 0; if (can[next(i, t)]) continue; var run = [i]; while (can[k = next(run[run.length - 1], t + 2)]) run.push(k); runs.push({ d: d, cells: run }); }
      }
      runs.forEach(function (r) { r.far = 99; r.cells.forEach(function (c) { path.forEach(function (w) { r.far = Math.min(r.far, Math.abs(w[0] - c % SF.W) + Math.abs(w[2] - Math.floor(c / SF.W))); }); }); });
      runs.sort(function (a, b) { return a.far - b.far || b.cells.length - a.cells.length; }); if (!runs.length) return null;
      return { cell: SF.XYZ(runs[0].cells[runs[0].cells.length >> 1]), face: SF.DIRS[runs[0].d] };
    }
    /* the fewest lawn cells that cut a place off from the sea: a minimum cut, as far out as possible, so the room is as big as the child meant it */
    function gaps() {
      var s = SF.XYZ(f.stand), near = [], best = null, x, z; for (x = -1; x < 2; x++) for (z = -1; z < 2; z++) if (SF.inside(s[0] + x, 0, s[2] + z) && !wall[s[0] + x + SF.W * (s[2] + z)]) near.push(s[0] + x + SF.W * (s[2] + z));
      if (s[1] === 0) best = cut(near, 10);
      for (i = 0; i < LW; i++) if (wall[i] === 2) for (var e = 0; e < 4; e++) { k = next(i, e); if (k < 0 || wall[k]) continue; var c = cut([k], 2); if (c && c.size > 2 && (!best || c.length < best.length)) best = c; }
      return best && best.length ? best.map(function (c) { return SF.XYZ(c); }) : null;
    }
    function cut(from, most) {
      /* a cell costs 16, a little more outside the box of what stands there already: of two equal ways the straight one wins */
      var cap = new Int32Array(LW), f1 = new Int32Array(LW), fe = new Int32Array(LW * 4), n, c, u, v, was, l, end, flow = 0, MUCH = 99999, B = [99, 99, -1, -1], least;
      for (c = 0; c < LW; c++) if (wall[c]) { u = c % SF.W; v = Math.floor(c / SF.W); B = [Math.min(B[0], u), Math.min(B[1], v), Math.max(B[2], u), Math.max(B[3], v)]; }
      for (c = 0; c < LW; c++) { u = c % SF.W; v = Math.floor(c / SF.W); cap[c] = SF.grid.canPlace(f, 'block', u, 0, v).ok ? 16 + Math.min(3, Math.max(0, B[0] - u, u - B[2], B[1] - v, v - B[3])) : MUCH; } from.forEach(function (c) { cap[c] = MUCH; });
      function edge(c) { var x = c % SF.W, z = Math.floor(c / SF.W); return !x || !z || x === SF.W - 1 || z === SF.D - 1; }
      while (true) {                                          /* node 2c = the way into cell c, 2c+1 = the way out of it */
        was = new Int32Array(LW * 2).fill(-1); l = from.map(function (c) { was[2 * c + 1] = -2; return 2 * c + 1; }); end = -1;
        for (n = 0; n < l.length && end < 0; n++) { u = l[n]; c = u >> 1;
          if (u & 1) { for (d = 0; d < 4; d++) { v = next(c, d); if (v >= 0 && !wall[v] && was[2 * v] === -1) { was[2 * v] = u; l.push(2 * v); if (edge(v)) { end = 2 * v; break; } } } if (f1[c] && was[2 * c] === -1) { was[2 * c] = u; l.push(2 * c); } }
          else { if (f1[c] < cap[c] && was[u + 1] === -1) { was[u + 1] = u; l.push(u + 1); } for (d = 0; d < 4; d++) { v = next(c, d); if (v >= 0 && fe[v * 4 + ((d + 2) & 3)] && was[2 * v + 1] === -1) { was[2 * v + 1] = u; l.push(2 * v + 1); } } } }
        if (end < 0) break;
        for (least = MUCH, u = end; was[u] !== -2; u = v) { v = was[u]; c = u >> 1; if (v >> 1 === c) least = Math.min(least, u & 1 ? cap[c] - f1[c] : f1[c]); else if (u & 1) for (d = 0; d < 4; d++) if (next(c, d) === v >> 1) least = Math.min(least, fe[c * 4 + d]); }
        if ((flow += least) > most * 19) return null;
        for (u = end; was[u] !== -2; u = v) { v = was[u]; if (v >> 1 === u >> 1) f1[u >> 1] += u & 1 ? least : -least; else for (d = 0; d < 4; d++) { if (v & 1 && next(v >> 1, d) === u >> 1) fe[(v >> 1) * 4 + d] += least; if (u & 1 && next(u >> 1, d) === v >> 1) fe[(u >> 1) * 4 + d] -= least; } }
      }
      var T1 = new Uint8Array(LW * 2); l = []; for (c = 0; c < LW; c++) if (edge(c)) { T1[2 * c] = 1; l.push(2 * c); }
      function add(u) { if (!T1[u]) { T1[u] = 1; l.push(u); } }
      for (n = 0; n < l.length; n++) { u = l[n]; c = u >> 1;
        if (u & 1) { if (f1[c] < cap[c]) add(2 * c); for (d = 0; d < 4; d++) { v = next(c, d); if (v >= 0 && fe[c * 4 + d]) add(2 * v); } }
        else { for (d = 0; d < 4; d++) { v = next(c, d); if (v >= 0 && !wall[v]) add(2 * v + 1); } if (f1[c]) add(2 * c + 1); } }
      var out = []; out.size = 0; for (c = 0; c < LW; c++) { if (T1[2 * c + 1] && !T1[2 * c] && !wall[c]) out.push(c); else if (!wall[c] && !T1[2 * c + 1]) out.size++; }
      return out.length > most ? null : out;
    }
  }
  /* the longest straight run in a list of cells */
  function straight(list) {
    var on = {}, best = []; list.forEach(function (c) { on[c[0] + ',' + c[2]] = c; });
    list.forEach(function (c) { [[1, 0], [0, 1]].forEach(function (v) { if (on[(c[0] - v[0]) + ',' + (c[2] - v[1])]) return; var r = [], q = c; while (q) { r.push(q); q = on[(q[0] + v[0]) + ',' + (q[2] + v[1])]; } if (r.length > best.length) best = r; }); });
    return best;
  }
  function inHand(id) { return !!G.B && G.B.tool === 'place' && G.B.sel === id; }
  /* never points at the tray for what is in the hand already */
  function give(id, cells, face) {
    if (!inHand(id)) return { kind: 'tray', id: id, cells: cells.slice(0, 1), face: face };
    return !cells.length ? null : cells.length > 1 ? { kind: 'drag', cells: cells } : { kind: 'place', id: id, cells: cells, face: face };
  }
  function tutorial(dt) {
    var fs = G.fs, U = T(), f = G.fort, n = f.count, t = tut;
    if (fs.tut === U.DONE) { G.moonReady = true; G.wiggle = null; return; }
    t.t += dt;
    if (fs.tut === U.DRAW && !stroke && n >= 3) { fs.tut = U.DOOR; saveSoon(); }
    if (fs.tut <= U.DOOR && !stroke) {
      if (f.rooms && f.rooms.length) { t.roomT += dt; if (t.roomT > 2.4) fs.tut = U.PRESENT; }
      else if ((t.t > 60 && idle > 2.5) || t.t > 90) fs.tut = U.PRESENT;
    }
    if (fs.tut === U.PRESENT && !stroke) { firstGift(); if (G.state !== 'day') return; }
    var todo = ['tramp', 'bath'].filter(function (id) { return !t.tried[id]; }), want = null;
    if (fs.tut === U.TOY) {
      /* two beats: the trampoline and a wind-up cheetah, then the bath in the glowing room and another one */
      if (t.trying) {
        t.windT += dt; if (!t.trying.length) t.toyT += dt;
        if (t.windT > 30 || (t.windT > 1 && !G.S.raiders.some(function (r) { return r.windup && r.going !== 'gone'; }))) { t.trying.forEach(function (id) { t.tried[id] = 1; }); t.trying = null; }
      } else {
        t.toyT += dt; var there = todo.filter(has);
        if (!todo.length || t.toyT > 45) { fs.tut = U.MOON; saveSoon(); }
        else if (there.length) { if (!stroke && idle > SEEN) { t.trying = there; t.windT = 0; t.toyT = 0; wind('tiptoe', 0); } }
        else if (!t.show && t.toyT > 20) { t.show = true; t.trying = []; t.windT = 0; wind('tiptoe', 0); }
      }
      if (fs.tut === U.TOY && !t.trying) { todo = todo.filter(function (id) { return !t.tried[id]; }); want = todo.filter(function (id) { return !has(id); })[0] || null;
      }
    }
    G.moonReady = fs.dawns > 0 || fs.tut >= U.MOON || (fs.tut === U.TOY && (f.rooms.length > 0 || has('tramp') || has('bath') || t.t >= 90));
    if (fs.tut === U.DOOR && !f.rooms.length) { var s = survey(); if (s.door || (!has('door') && s.gaps && s.gaps.length === 1)) want = 'door'; }
    G.wiggle = want ? (inHand(want) ? null : want) : fs.tut >= U.MOON ? 'moon' : null;
  }
  /* nobody needs to help while the night is being funny: only when he has had his gag, or carries a cupcake, or has nothing left to meet on his way */
  function needsHelp(S, r) {
    if (r.cake || r.stars.length) return true; if (r.wants != null) return false;
    var path = null, k, d = 1e9, at = 0, f = S.fort, p; try { path = SF.nav.ribbon(f, 0); } catch (e) { report('nav.ribbon', e); }
    if (!path) return true;
    path.forEach(function (c, i) { var q = Math.abs(c[0] + 0.5 - r.x) + Math.abs(c[2] + 0.5 - r.z) + Math.abs(c[1] - r.y); if (q < d) { d = q; at = i; } });
    for (k = at; k < path.length; k++) { p = SF.grid.def(f, path[k][0], path[k][1], path[k][2]); if (p && p.toy && !r.uses[p.id]) return false; }
    for (k = 0; k < SF.N; k++) if ((f.id[k] === SF.P.bath.n && !r.uses.bath) && f.roomOf[k] >= 0) return false;
    return true;
  }
  function hintNow() {
    var fs = G.fs, U = T(), h, S = G.S, s, r, id, c;
    if (fs.tut === U.DONE) return null;
    if (G.state === 'night') {
      var p = S && S.heroes[0]; r = S && S.raiders.filter(function (x) { return x.going !== 'gone' && x.going !== 'home' && (x.act === 'walk' || x.act === 'grab'); })[0];
      return r && p && Math.abs(r.x - p.x) + Math.abs(r.z - p.z) < 7 && needsHelp(S, r) ? { kind: 'raider', uid: r.uid } : null;
    }
    if (G.state !== 'day') return null;
    if (fs.tut === U.DRAW) { h = house(); return h && h.next ? give('block', h.next) : null; }
    if (fs.tut === U.DOOR) {
      if (G.fort.rooms.length) return null;
      s = survey(); h = house();
      if (s.door) return give('door', [s.door.cell], s.door.face);
      if (h && h.filled >= 3 && h.stray < 2 && (h.next || !has('door'))) return h.next ? give('block', h.next) : give('door', [h.door]);     /* he follows the hand */
      if (!s.gaps) return null;
      return s.gaps.length === 1 && !has('door') ? give('door', s.gaps) : give('block', straight(s.gaps));
    }
    if (fs.tut === U.TOY && !tut.trying) {
      id = ['tramp', 'bath'].filter(function (q) { return !tut.tried[q] && !has(q); })[0]; if (!id) return null;
      c = toySpot(id); return give(id, c ? [c] : []);
    }
    return fs.tut === U.MOON ? { kind: 'moon' } : null;
  }
  function wind(kind, gate) {
    if (!G.S || !SF.sim.windup || !SF.RAIDERS[kind]) return;
    if (gate == null) { gate = gateTurn % G.tonight.gates; gateTurn++; }
    try { SF.sim.windup(G.S, kind, gate); } catch (e) { report('sim.windup', e); }
  }

  /* a simple player for demo=1 and the smoke test: chases thieves, then anyone near the cupcakes; picks up cupcakes */
  function demo(dt) {
    if ((bot -= dt) > 0) return; bot = 0.3;
    var S = G.S, h = S.heroes[0], best = null, d = 1e9; if (!h) return;
    S.cakes.loose.forEach(function (c) { var q = Math.abs(c.x - h.x) + Math.abs(c.z - h.z) + 2 * Math.abs(c.y - h.y); if (q < 5 && q < d) { d = q; best = [Math.floor(c.x), Math.floor(c.y), Math.floor(c.z)]; } });
    if (best) { ctl[0].go = best; return; }
    S.raiders.forEach(function (r) { if (r.going === 'gone' || r.going === 'home' || r.act === 'sleep' || r.act === 'giggle' || (r.stars && r.stars.indexOf('pillow') >= 0 && !r.cake)) return;
      var q = Math.abs(r.x - h.x) + Math.abs(r.z - h.z) + 2 * Math.abs(r.y - h.y) - (r.cake ? 8 : 0); if (q < d) { d = q; best = r.uid; } });
    if (best != null) ctl[0].hunt = best;
  }

  /* ---------------- commands ---------------- */
  function groundCell(f, hit) {
    if (!hit) return null;
    var c = hit.y >= 0 && SF.grid.open(f, hit.x, hit.y, hit.z) ? [hit.x, hit.y, hit.z] : [hit.px, hit.py, hit.pz];
    if (!SF.inside(c[0], c[1], c[2])) return null;
    var y = SF.grid.drop(f, c[0], c[1], c[2]); return [c[0], y == null || y < 0 ? 0 : y, c[2]];
  }
  function spark() { G.sparkAt = G.time; G.sparkled = true; }
  function canPause() { return G.state !== 'boot'; }
  function setPaused(b) { if (b === G.paused) return; G.paused = b; for (var p = 0; p < 2; p++) { ctl[p].mx = ctl[p].mz = 0; } if (b && stroke) endStroke(); emit('ui', { what: b ? 'open' : 'close' }); }
  var ANY = { clear: 1, pause: 1, mute: 1, slot: 1, book: 1, photo: 1, home: 1, hat: 1, tapCapy: 1 };
  var C = {
    select: function (id) { if (G.state === 'day') choose(id); },
    tool: function (t) { if (G.state === 'day') { build('setTool', t); emit('ui', { what: 'tap' }); } },
    color: function (c) { if (G.state === 'day' && c >= 0 && c < SF.progress.colors(G.fs)) { build('setColor', c); emit('ui', { what: 'tap' }); } },
    turnPiece: function () { if (G.state === 'day') { build('turn'); emit('ui', { what: 'tap' }); } },
    undo: function () { if (G.state !== 'day') return; endStroke(); var r = build('undo'); if (r) { edited(r, true); emit('undo', {}); } else emit('nope', { why: 'undo' }); },
    hover: function (px, py) { if (G.state !== 'day' || stroke) return; build('hover', pick(px, py), ray(px, py)); },
    begin: function (px, py, erase) {
      if (G.state !== 'day') return; endStroke();
      var h = pick(px, py); if (!h) return; stroke = { n: 0, nope: false }; edited(build('begin', h, !!erase, ray(px, py)));
    },
    drag: function (px, py) { if (!stroke) return; edge = [px, py, edge ? edge[2] : 0]; var h = pick(px, py), r = ray(px, py); if (h || r) edited(build('drag', h, r)); },
    end: function () { endStroke(); },
    cancel: function () { if (!stroke) return; edited(build('cancel'), true); stroke = null; },
    orbit: function (a, b) { call('render', 'orbit', a, b); }, zoom: function (f) { call('render', 'zoom', f); }, turn: function (d) { call('render', 'turn', d); emit('ui', { what: 'tap' }); },
    level: function (d) {
      /* down: straight into the highest rooms, then a storey lower each time, and after the ground floor the roof is back. up: roof back on.
       * Only a thing without any inside is taken apart level by level. */
      if (G.state !== 'day') return; var at = G.cut == null ? 99 : G.cut, rooms = SF.grid.storeys(G.fort), next = rooms.filter(function (y) { return y < at; });
      if (d > 0 || at === 0) G.cut = null; else if (rooms.length) G.cut = next.length ? next[0] : null; else { var top = topLevel(); G.cut = top ? Math.min(at, top) - 1 : null; }
      call('render', 'setCut', G.cut); emit('ui', { what: 'tap' });
    },
    moon: function () { if (G.state === 'day') { if (stroke) endStroke(); emit('ui', { what: 'open' }); ring(); } else if (G.state === 'choose') { setState('day'); } },
    choose: function (w) { if (G.state !== 'choose') return; if (w === 'raid') nightfall(false); else if (w === 'quiet') nightfall(true); else setState('day'); },
    windup: function (kind) { if (G.state === 'day' && G.tonight.faces.some(function (f) { return f.kind === kind; })) wind(kind); },
    tapNight: function (px, py) {
      if (G.state !== 'night' || !G.S || G.quiet) return;
      var u = call('render', 'pickRaider', px, py, G.S), best = null, d = 46; if (u != null) { ctl[0].hunt = u; return; }
      G.S.cakes.loose.forEach(function (c) { var p = call('render', 'project', c.x, c.y + 0.3, c.z); if (!p) return; var q = Math.sqrt((p.x - px) * (p.x - px) + (p.y - py) * (p.y - py)); if (q < d) { d = q; best = c; } });
      if (best) { ctl[0].go = [Math.floor(best.x), Math.floor(best.y + 0.01), Math.floor(best.z)]; return; }
      var c = groundCell(G.S.fort, pick(px, py)); if (c) ctl[0].go = c;
    },
    move: function (p, x, z) { p = p === 1 ? 1 : 0; if (G.state !== 'day' && G.state !== 'night' && (x || z)) return; ctl[p].mx = +x || 0; ctl[p].mz = +z || 0; if (p && (x || z)) spark(); },
    swing: function (p) { if (G.state === 'night') { ctl[p === 1 ? 1 : 0].swing = true; if (p === 1) spark(); } },
    join: function () { if (G.state !== 'night' || !SF.sim.addHero) return; G.sparkAt = G.time; if (G.S.heroes.length > 1) return; SF.sim.addHero(G.S, 'sparkle'); G.players = 2; },
    tapCapy: function (b) { b = b == null ? !G.walking : !!b; if (b && G.state !== 'day') return; G.walking = b; if (b) brain.wait = 6; },       /* input.js always says which */
    walkTo: function (px, py) { G.walking = false; if (G.state !== 'day') return; var c = groundCell(G.fort, pick(px, py)); if (c) { ctl[0].go = c; brain.wait = 8; brain.at = null; } },
    skip: function () {
      if (G.state === 'replay') morning(); else if (G.state === 'night' && G.quiet && G.stateT > 1) endNight(); else if (G.state === 'present' && !G.gift.choices.length) closeGift();
    },
    present: function (id) {
      if (G.state !== 'present') return; var g = G.gift;
      if (g.choices.length) { if (g.choices.indexOf(id) < 0) return; SF.progress.choose(G.fs, id, g.copies); }
      closeGift(); if (id && g.choices.length) choose(id);
    },
    hat: function (id) { var ok = SF.progress.hats(G.fs).indexOf(id) >= 0; G.hatOn = G.fs.hat = ok ? id : null; if (mayS()) saveSoon(); emit('ui', { what: 'tap' }); },
    pause: function (b) { if (!canPause()) return; b = b == null ? !G.paused : !!b; G.screen = b ? 'pause' : null; setPaused(b); if (b && mayS() && unsaved) save(); },
    book: function () { if (G.screen === 'book') { G.screen = G.bookFrom || null; setPaused(!!G.screen); } else { G.bookFrom = G.screen; G.screen = 'book'; setPaused(true); } },
    mute: function () { G.P.muted = !G.P.muted; call('audio', 'setMuted', G.P.muted); if (mayS()) saveSoon(); },
    /* no argument: ask first. false: keep it. true: the island is empty again (Undo brings it back). Nights, pieces and stickers stay */
    clear: function (yes) {
      if (yes == null) { if (G.state !== 'day' || !G.fort.count) return; if (stroke) endStroke(); G.screen = 'clear'; setPaused(true); return; }
      if (G.screen !== 'clear') return; G.screen = null; setPaused(false); if (!yes || G.state !== 'day') return;
      G.cut = null; call('render', 'setCut', null); edited(build('clear')); build('setTool', 'place'); G.walking = false; ctl[0].go = null;
    },
    slot: function (n) {
      n = SF.clamp(n | 0, 0, 2); if (n !== G.P.slot) { if (mayS()) { endStroke(); save(); } else G.P.forts[G.P.slot] = lastSaved(); G.players = 1; openSlot(n); save(); }
      G.screen = null; setPaused(false);
    },
    photo: function () { var c = call('render', 'photo'); if (c) { G.photo = c; emit('ui', { what: 'photo' }); } },
    home: function () { if (mayS()) save(); if (typeof location !== 'undefined') location.href = 'index.html'; }
  };
  /* leaving in the middle of a raid: that fort goes back to the evening before it */
  function lastSaved() {
    if (evening) try { var e = SF.progress.load({ v: SF.VERSION, forts: [JSON.parse(evening)] }).forts[0]; if (e) return e; } catch (err) { /* then from the store */ }
    try { var t = G.store && G.store.get(KEY); if (t && !noSave) return SF.progress.load(t).forts[G.P.slot]; } catch (e) { /* keep what we have */ } return G.fs;
  }
  G.cmd = function (name, a, b, c, d) {
    var f = C[name]; if (!f || !G.booted || (G.paused && !ANY[name])) return;
    if (name !== 'hover' && !(name === 'tapCapy' && a === false)) { idle = 0; G.hint = null; hintKey = ''; }
    try { f(a, b, c, d); } catch (e) { report('cmd ' + name, e); }
  };

  /* ---------------- the frame ---------------- */
  var ctx = { S: null, B: null, state: '', dt: 0, time: 0, alpha: 1, ribbons: [], replay: null }, ribV = [-1, -1, -1, -1], ribF = null, ribA = [], NONE = [];
  function ribbons() {
    if (!SF.nav || !(dayish() || G.state === 'dusk') || !G.fort) return NONE;
    var n = G.tonight.gates, i, a = ribA; if (ribF !== G.fort) { ribF = G.fort; ribV = [-1, -1, -1, -1]; a.length = 0; } a.length = Math.min(a.length, n);
    for (i = 0; i < n; i++) if (ribV[i] !== G.fort.version) {                 /* at most one route per frame */
      ribV[i] = G.fort.version; try { a[i] = SF.nav.ribbon(G.fort, i) || []; } catch (e) { report('nav.ribbon', e); a[i] = []; } break;
    }
    for (i = 0; i < a.length; i++) if (!a[i]) a[i] = [];
    return a;
  }
  /* a hint stands until the fort, the step or the hand changes: then the next one is worked out */
  function help(on) {
    var B = G.B, k = on ? G.fs.tut + '|' + G.fort.version + '|' + (B ? B.sel + B.tool : '') + '|' + (tut.trying ? 1 : 0) + JSON.stringify(tut.tried) : '';
    if (k !== hintKey) { hintKey = k; G.hint = on ? hintNow() : null; }
  }
  /* a stroke that reaches the rim of the picture (or the tray) takes the view along */
  function glide(dt) {
    var cv = typeof document !== 'undefined' && document.getElementById && document.getElementById('sf-gl'), R = lane('render'); if (!stroke || !edge || !cv || !R || !R.cam) { if (!stroke) edge = null; return; }
    var w = cv.clientWidth, h = cv.clientHeight - (SF.ui && SF.ui.floor ? SF.ui.floor() : 0), m = 30, r = SF.clamp((edge[0] - w + m) / m, 0, 1) - SF.clamp((m - edge[0]) / m, 0, 1), u = SF.clamp((m - edge[1]) / m, 0, 1) - SF.clamp((edge[1] - h + m) / m, 0, 1);
    if (Math.abs(r) + Math.abs(u) < 0.05) { edge[2] = 0; return; } if ((edge[2] += dt) < 0.35) return; var c = R.cam, s = Math.sin(c.yaw), k = Math.cos(c.yaw), v = 5 * dt;
    call('render', 'focus', SF.clamp(c.x + (r * k - u * s) * v, 4, 20), c.y, SF.clamp(c.z + (-r * s - u * k) * v, 4, 20)); C.drag(edge[0], edge[1]);
  }
  /* what the ghost hand points at is on the screen and not under the tray: the view slides there by itself */
  function frameHint(dt) {
    var h = G.hint, R = lane('render'), cv = typeof document !== 'undefined' && document.getElementById && document.getElementById('sf-gl'); if (!h || !h.cells || !h.cells.length || !cv || !R || !R.project || !R.cam) return;
    var w = cv.clientWidth, b = cv.clientHeight - (SF.ui && SF.ui.floor ? SF.ui.floor() : 0) - 26, side = Math.min(90, w * 0.12), r = 0, l = 0, u = 0, d = 0;
    [h.cells[0], h.cells[h.cells.length - 1]].forEach(function (c) { var p = call('render', 'project', c[0] + 0.5, c[1] + 0.3, c[2] + 0.5); if (!p) return; if (p.x > w - side) r = 1; if (p.x < side) l = 1; if (p.y > b) d = 1; if (p.y < 60) u = 1; });
    if (!(r || l || u || d)) return; if ((r && l) || (u && d)) { call('render', 'zoom', 1 + 0.5 * dt); if (r && l) r = l = 0; if (u && d) u = d = 0; }
    var c = R.cam, s = Math.sin(c.yaw), k = Math.cos(c.yaw), v = 3 * dt; r -= l; u -= d; call('render', 'focus', SF.clamp(c.x + (r * k - u * s) * v, 4, 20), c.y, SF.clamp(c.z + (-r * s - u * k) * v, 4, 20));
  }
  /* the stand in the hand: put down again when nothing happens */
  var heldT = 0;
  function holding(dt) { if (!G.B || !G.B.held || stroke) { heldT = 0; return; } if ((heldT += dt) > 5) build('setTool', G.B.tool); }
  function update(dt) {
    G.stateT += dt; idle += dt;
    if (G.intro) stepIntro(dt);
    var s = G.state;
    if (s === 'day' || s === 'choose' || s === 'present') {
      if (!G.intro) potter(dt); run(dt);
      if (s === 'day') { if (stroke) glide(dt); holding(dt); tutorial(dt); help(G.state === 'day' && idle >= HINT_AFTER && !stroke && !G.intro); frameHint(dt); }
    } else if (s === 'dusk') { run(dt); if (G.stateT >= DUSK) startNight(); }
    else if (s === 'night') {
      if (G.quiet) sleepy(dt); else if (G.params.demo) demo(dt);
      run(dt); var S = G.S;
      if (G.state !== 'night') return;
      if (!S || S.over || (G.quiet && G.stateT >= QUIET) || S.t > (S.len || 90) + 20) endNight();
      else if (G.fs.tut !== T().DONE) G.hint = idle >= HINT_AFTER ? hintNow() : null;
      if (ctl[1].mx || ctl[1].mz) G.sparkAt = G.time;
    } else if (s === 'dawn') { run(dt); stepDawn(); }
    else if (s === 'replay') stepReplay(dt);
  }
  /* the phone took the picture away: everything waits, and the page starts again from the save */
  function lost(dt) {
    var g = globalThis.SR && globalThis.SR.gl; if (!g || (!g.lost && !lostT)) return false;
    if (!lostT) { if (stroke) endStroke(); if (mayS()) save(); }
    lostT += dt; if ((g.lost && lostT < 5) || lostT > 1e5) return true;
    lostT = 1e6; if (typeof location === 'undefined') return true;
    try { var k = 'snackFort.lost', t = Date.now(); if (t - (+sessionStorage.getItem(k) || 0) < 20000) return true; sessionStorage.setItem(k, t); } catch (e) { /* then just once more */ }
    location.reload(); return true;
  }
  G.tick = function (dt) {
    if (lost(dt)) return;
    G.time += dt; G.frames++;
    if (!G.paused && G.S !== undefined && G.state !== 'boot') { try { update(dt); } catch (e) { report('game', e); } }
    if (saveAt && G.time >= saveAt && mayS() && !stroke) save();
    if (lane('render')) {
      ctx.S = G.S; ctx.B = G.B; ctx.state = G.state; ctx.dt = G.paused ? 0 : dt; ctx.time = G.time; ctx.alpha = G.alpha; ctx.ribbons = ribbons(); ctx.replay = G.replay; ctx.hat = G.hatOn; ctx.fort = G.fort;
      call('render', 'frame', ctx);
    }
    call('ui', 'frame', G, dt); call('audio', 'frame', dt, G);
  };
  var lastNow = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    var dt = lastNow ? SF.clamp((now - lastNow) / 1000, 0, 0.1) : DT; lastNow = now; G.tick(dt);
  }
  G.warp = function (s) { G.warping = true; for (var n = Math.round(s / DT); n > 0; n--) { G.time += DT; try { update(DT); } catch (e) { report('game', e); break; } } G.warping = false; };

  /* ---------------- start ---------------- */
  function parse(search) {
    var q = {}, p = {}; String(search || '').replace(/^\?/, '').split('&').forEach(function (kv) { if (!kv) return; var i = kv.indexOf('='); try { q[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = i < 0 ? '1' : decodeURIComponent(kv.slice(i + 1)); } catch (e) { /* bad escape */ } });
    function num(k) { var v = parseFloat(q[k]); return isFinite(v) ? v : null; }
    ['seed', 'night', 'warp', 'hour', 'tut', 'quality'].forEach(function (k) { p[k] = num(k); });
    ['all', 'mute', 'fresh', 'demo'].forEach(function (k) { p[k] = q[k] != null && q[k] !== '0'; });
    p.fort = q.fort || null; p.state = q.state || null; p.cam = q.cam ? q.cam.split(',').map(Number) : null; p.raw = q; return p;
  }
  function local() {
    try { var s = globalThis.localStorage; if (!s) return null; return { get: function (k) { return s.getItem(k); }, set: function (k, v) { s.setItem(k, v); } }; } catch (e) { return null; }
  }
  G.boot = function (o) {
    if (G.booted) return; G.booted = true; o = o || {};
    var web = typeof document !== 'undefined' && !!document.getElementById, p = G.params = parse(o.search != null ? o.search : web ? location.search : ''), text = null;
    rng = new SF.RNG(p.seed != null ? p.seed : web ? (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0 : 1);
    G.store = o.store || local(); noSave = !!(p.fresh || p.fort || p.all || p.night || p.state);
    if (web) {
      window.addEventListener('error', function (e) { report('page', e && (e.error || e.message) || 'error'); });
      window.addEventListener('unhandledrejection', function (e) { report('promise', e && e.reason || 'rejected'); });
      var hud = document.getElementById('sf-hud'); call('render', 'init', document.getElementById('sf-gl'), hud && hud.getContext('2d'));
      if (p.quality != null) call('render', 'setQuality', p.quality);
    }
    if (!p.fresh && !p.fort && !p.all) { try { text = G.store && G.store.get(KEY); } catch (e) { text = null; } }
    G.P = SF.progress.load(text); if (G.P.bad) keepOld();
    call('audio', 'setMuted', G.P.muted || p.mute);
    if (p.tut == null && (p.night || p.fort || p.all || (p.state && p.state !== 'day'))) p.tut = 0;     /* test pages are not a first visit */
    if (p.tut === 1) G.P.forts[G.P.slot] = null;
    openSlot(G.P.slot);
    if (web) {
      call('ui', 'init', document.getElementById('sf-ui'));
      if (SF.input && SF.input.init) call('input', 'init', document.getElementById('sf-gl'));
      ['pointerdown', 'keydown', 'touchend'].forEach(function (n) { window.addEventListener(n, function () { call('audio', 'unlock'); }, { once: true, capture: true }); });
      window.addEventListener('pagehide', function () { if (mayS()) { endStroke(); if (unsaved) save(); } });
      document.addEventListener('visibilitychange', function () {
        lastNow = 0; if (!document.hidden) return;
        if (mayS() && unsaved) { endStroke(); save(); }
        if (!dayish() && G.state !== 'boot') G.cmd('pause', true);
      });
    }
    hooks(p);
    if (web) requestAnimationFrame(loop);
  };
  function hooks(p) {
    if (p.cam && p.cam.length >= 2 && lane('render') && SF.render.cam) { var c = SF.render.cam; c.yaw = p.cam[0]; c.pitch = p.cam[1]; if (p.cam[2]) c.dist = p.cam[2]; }
    if (p.night) { G.fs.raidNight = Math.max(1, Math.floor(p.night)); G.fs.dawns = Math.max(G.fs.dawns, G.fs.raidNight - 1); G.fs.help = 0; plan(); }
    if (p.night || p.state === 'night') { call('render', 'setNight', 1, 0); music(G.tonight.list.indexOf('boss') >= 0 ? 'boss' : 'night'); G.quiet = false; startNight(); }
    else if (p.state === 'present') { if (G.fs.dawns < 3) G.fs.dawns = 3; openGift(SF.progress.dawn(G.fs, { kept: 8 })); }
    else if (p.state === 'choose') setState('choose');
    else if (p.state === 'pause') G.cmd('pause', true);
    else if (p.state === 'book') { ['tramp>bath', 'honey>whoopee', 'tramp>honey', 'glove>soap'].forEach(function (k) { if (!G.fs.book.length || p.fresh) SF.progress.sticker(G.fs, k); }); G.cmd('book'); }
    if (p.hour != null) call('render', 'setNight', SF.clamp(p.hour, 0, 1), 0);
    if (p.warp) G.warp(p.warp);
  }
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('sf-stage')) G.boot();
})();
