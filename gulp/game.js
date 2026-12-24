// game.js: the loop, and the only file that changes the state, the save and what the child knows.
//   GU.game.sv  X (the table or roll now)  L (positions)  friendsOpen  start()  act(intent)
// Test hooks in the address: ?fresh=1 never reads or writes the save.  ?party=N&course=N jump there (both count from 0, like the save; also never saves).
//   &known=S every fact of the open places at strength S.  &seed=N same tables every time.  ?mute=1   ?speed=N
(function () {
  const GU = globalThis.GU, G = GU.game = { sv: null, X: null, L: null, friendsOpen: false }, R = GU.rules, S = GU.show;
  const q = typeof location === 'undefined' ? new URLSearchParams('') : new URLSearchParams(location.search), num = k => q.has(k) && isFinite(+q.get(k)) ? +q.get(k) : null;
  const dry = !!num('fresh') || q.has('party') || q.has('course'), speed = Math.max(.1, Math.min(20, num('speed') || 1)), quiet = !!num('mute');
  const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);

  // ---- the save --------------------------------------------------------------
  const whole = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, plain = x => !!x && typeof x === 'object' && !Array.isArray(x);
  // a save with a damaged corner: put that corner right and keep the rest. Without a place in the campaign it is no save at all
  function sound(sv) {
    if (!sv || !whole(sv.party, 0, 1e6) || !whole(sv.n, 0, 1e6)) return null; const f = GU.fresh(1);
    for (const [k, hi] of [['course', 9], ['extra', 3], ['ease', 2], ['run', 9], ['lastS', 9]]) if (!whole(sv[k], 0, hi)) sv[k] = f[k];
    if (!whole(sv.seed, 0, 4294967295)) sv.seed = 1; if (!whole(sv.cloth, 0, 5)) delete sv.cloth; if (!plain(sv.taught)) sv.taught = {}; sv.mute = !!sv.mute; sv.asked = Array.isArray(sv.asked) ? sv.asked.filter(q => GU.learn.ALL.includes(q)) : [];
    for (const q in sv.facts) { const r = sv.facts[q]; if (!GU.learn.ALL.includes(q) || !plain(r) || !whole(r.s, 0, 4) || !whole(r.top, 0, 4) || !['due', 'up', 'd'].every(k => Number.isInteger(r[k]))) delete sv.facts[q]; }
    if (!sameDeal(sv)) delete sv.deal; return sv;
  }
  // the course on the table is kept word for word: the facts it was chosen from change with every slice, and leaving must bring back the same jelly
  const spot = sv => [sv.party, sv.course, sv.extra, sv.n].join();
  function sameDeal(sv) {
    const d = sv.deal, c = d && d.c, s = c && c.spec, who = s && s.who; if (!c || d.at !== spot(sv) || !Array.isArray(who) || !who.length || !who.every(w => GU.WHO.includes(w))) return null;
    if (c.kind === 'roll') return whole(s.S, 2, 9) && Array.isArray(s.ks) && s.ks.length > 1 && s.ks.every(k => whole(k, 2, 9)) ? c : null;
    return c.kind === 'table' && whole(s.w, 2, 10) && whole(s.h, 2, 10) && Array.isArray(s.g) && s.g.length === who.length && GU.solve.can(s.w, s.h, s.g) && ['clear', 'edge', 'cloudy'].includes(c.look) ? c : null;
  }
  function load() {
    let sv = null;
    if (!dry) try { const txt = localStorage.getItem(GU.SAVE); sv = txt ? sound(GU.load(txt)) : null; if (txt && !sv) localStorage.setItem(GU.SAVE + '.bak', txt); } catch (e) { /* private mode: play on without saving */ }
    if (!sv) sv = GU.fresh(num('seed') || Date.now());
    if (q.has('party')) { sv.party = Math.max(0, num('party') | 0); sv.n = sv.party; } if (q.has('course')) sv.course = Math.max(0, num('course') | 0);
    if (q.has('known')) for (const f of GU.learn.open(sv.party)) sv.facts[f] = { s: num('known'), top: num('known'), due: 99, up: -1, d: 0 };
    if (sv.party > 0 || sv.course > 0) sv.taught.swipe = 1;
    try { GU.nextCourse(sv); } catch (e) { sv.course = 0; }               // a course number that does not exist
    return sv;
  }
  function save() { if (!dry) try { localStorage.setItem(GU.SAVE, JSON.stringify(G.sv)); } catch (e) { /* full or private: play on */ } }

  // ---- the screen ------------------------------------------------------------
  let cv = null, g = null, dpr = 1, rawW = 0, rawH = 0;                 // raw: what the page really measures, before the smallest size we lay out for
  const pad = () => { const s = getComputedStyle(document.getElementById('gu-safe')), n = k => parseFloat(s['padding' + k]) || 0; return { t: n('Top'), r: n('Right'), b: n('Bottom'), l: n('Left') }; };
  const shape = X => X.kind === 'roll' ? { kind: 'roll', S: X.S } : { kind: 'table', w: X.w, h: X.h, n: X.guests.length };
  function measure(X) {
    rawW = cv.clientWidth; rawH = cv.clientHeight; const W = Math.max(240, rawW), H = Math.max(200, rawH); dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const safe = pad(); G.L = GU.layout(W, H, safe, X ? shape(X) : { kind: 'table', w: 2, h: 2, n: 2 }); G.L.safe = safe; GU.ui.place(G.L); GU.scene.corner = GU.ui.spot ? GU.ui.spot() : null;
  }
  const cast = X => X.kind === 'roll' ? [X.asks[X.i], X.asks[X.i + 1]].filter(Boolean).map(a => ({ who: a.who, n: a.n, same: false })) : X.guests.map(p => ({ who: p.who, n: p.n, same: p.same }));
  // the screen changed: same pieces, new places. Everything that was flying lands at once
  function relayout() {
    const X = G.X; stopHand(); wake(); if (!X) { measure(null); return; }
    const late = flow; flow = null; S.flush(); S.clear(); measure(X); S.begin(X);
    GU.guests.layout(G.L); GU.guests.tongue(0, null); if (X.kind === 'roll') GU.guests.open(0, 0); else X.guests.forEach((p, i) => GU.guests.tongue(i, null));
    GU.jelly.set(X, G.L, X.look); S.plates(X); S.faces(X); GU.input.use(X, G.L); if (clock) clock = S.at(4000, clearAgain, { bg: true });
    if (late) later(200, late.fn); if (healing) selfHeal(600);
  }
  let flow = null;                                                       // the one timer that carries the game on; it must survive a turn of the screen
  const later = (ms, fn) => { const f = flow = { fn }; S.at(ms, () => { if (flow === f) flow = null; fn(); }, { must: false }); };

  // ---- courses ---------------------------------------------------------------
  let next = null, last = null, replay = false, grown = [], band = 0, cleans = 0, clock = null, lastChop = -1e9, lastFed = [], cloth = 0, astray = 0, healing = false;   // astray: slices in a row that left a spoiled plate spoiled
  const PLACE_CLOTH = [0, 2, 4];
  function course() { const c = next || GU.nextCourse(G.sv); next = null; G.sv.deal = { at: spot(G.sv), c }; lay(c, false); save(); }
  function lay(c, again) {
    const sv = G.sv, tall = GU.tall(cv.clientWidth, cv.clientHeight), burp = last && last.burp; flow = null; S.clear(); stopHand(); dancing = false; replay = again;
    const X = G.X = c.kind === 'roll' ? R.newRoll(c.spec.S, c.spec.ks, c.spec.who) : R.newTable(c.spec, tall, c.spec.who);
    X.look = X.kind === 'roll' ? GU.learn.rollLook(sv, X.asks[0].k, X.S) : c.look; X.course = c; cleans = 0; lastFed = []; astray = 0; healing = false;
    measure(X); place(); S.begin(X); GU.input.use(null, G.L);
    GU.guests.set(cast(X), G.L); GU.guests.hats('on'); S.plates(X); GU.jelly.set(X, G.L, X.look); GU.audio.play('slide'); cast(X).forEach((p, i) => GU.audio.play('pop', { i, delay: 180 + 80 * i })); 
    S.at(350, () => GU.input.use(X, G.L));
    wake(true); clearAgain(); if (burp && burp < 3 && last.c) { GU.ui.again(true); clock = S.at(8000, clearAgain, { bg: true }); }
  }
  function clearAgain() { if (clock) S.off(clock); clock = null; GU.ui.again(false); }
  let seen = -1;
  function place() {
    const sv = G.sv, p = GU.learn.place(sv.party); if (p === seen) return;
    if (seen >= 0 || !(sv.cloth >= 0)) sv.cloth = PLACE_CLOTH[p]; GU.scene.place(p, seen < 0 ? 0 : 1200); GU.jelly.place(p, seen < 0 ? 0 : 1200); cloth = sv.cloth; GU.scene.cloth(cloth, seen < 0 ? null : 'fade'); seen = p;
  }
  let dancing = false, danceAt = 0;
  function party() {                                                     // the friends that grew dance along the table edge; a tap skips
    const list = grown; grown = []; band = 0; if (!list.length) { GU.audio.band(0); return course(); }
    GU.input.use(null, G.L); dancing = true; danceAt = S.now; GU.scene.dance(list.map(x => x.fact)); GU.scene.pip('dance'); GU.audio.play('dance'); later(2500, endDance);
  }
  function endDance() { dancing = false; GU.scene.dance(null); GU.scene.pip('idle'); GU.audio.band(0); course(); }
  function play(n) { band = Math.max(0, Math.min(4, n)); GU.audio.band(band); }

  // ---- after every change ----------------------------------------------------
  function after(ev, more) {
    const X = G.X, sv = G.sv; more = more || {}; if (!ev.length) return;
    const has = t => ev.find(e => e.t === t), done = has('done'), fed = has('eat') || has('nibble') || (has('chop') && ev[0].res !== 'short');
    const grew = replay ? [] : GU.learn.apply(sv, ev, today()); more.grew = grew;
    for (const x of grew) { grown = grown.filter(y => y.fact !== x.fact); grown.push(x); }
    for (const e of ev) if (e.t === 'eat' || e.t === 'nibble') { lastFed = lastFed.filter(i => i !== e.guest); lastFed.push(e.guest); }
    if (done && done.burp === 3) { more.cloth = cloth = (cloth + 1) % 6; if (!replay) sv.cloth = cloth; }
    if (X.kind === 'roll' && !done && X.i !== ev[0].ask) more.look = X.look = GU.learn.rollLook(sv, X.asks[X.i].k, X.S);
    if (X.kind === 'roll' && ev[0].res === 'clean' && ++cleans % 2 === 0) S.at(500, () => play(band + 1), { bg: true });
    if (ev[0].t !== 'count' && ev[0].t !== 'refuse') hint.offer = -1; if (fed) hint.level = 0; if (ev[0].t === 'cut' || ev[0].t === 'nibble' || ev[0].t === 'chop') clearAgain();
    const free = S.play(ev, X, G.L, more);
    if (done) finish(done.burp, free);
    if (!replay && (done || grew.length || has('proof') || has('slip'))) save();   // a replay leaves the save alone, down to the colour of the cloth
  }
  function finish(burp, free) {
    const X = G.X, sv = G.sv, roll = X.kind === 'roll'; if (roll) last = null; else last = { c: X.course, burp };
    if (burp > 1) S.at(Math.max(0, free - 600), () => play(band + 1), { bg: true });
    if (!replay) delete sv.deal; const end = replay ? false : GU.courseDone(sv, X, burp);
    if (!replay) S.at(Math.max(0, free - 500), () => { next = next || GU.nextCourse(sv); warm(next); }, { bg: true });   // building a table takes a moment: do it under the burp
    later(free, end ? party : course);
  }
  // the next guests' pictures, already at the size they will have: one at a time, or their first frame is a slow one
  const warm = c => {
    const X = c.spec, w = (Array.isArray(X.who) ? X.who : []).concat(c.kind === 'roll' ? 'boss' : []), L = G.L && GU.layout(G.L.W, G.L.H, G.L.safe, c.kind === 'roll' ? { kind: 'roll', S: X.S } : { kind: 'table', w: X.w, h: X.h, n: X.g.length }); GU.guests.ready(w);
    if (L) w.forEach((n, i) => { S.at(30 + i * 90, () => GU.guests.warm(n, L.heads[0].s * dpr), { bg: true }); S.at(75 + i * 90, () => GU.guests.warm(n), { bg: true }); });
  };

  // ---- help when a child is stuck (3.9) and the ghost-hand lessons (2) --------
  const hint = { still: 0, level: 0, fidget: false, lesson: 0, hand: null, pip: null, offer: -1, pull: -1 };
  function wake(fresh) { hint.still = 0; if (hint.fidget) { hint.fidget = false; GU.scene.pip('idle'); } if (hint.pip) { S.off(hint.pip); hint.pip = null; } if (fresh) { hint.offer = -1; hint.level = 0; hint.lesson = 0; } }
  function stopHand() { if (hint.hand) { hint.hand.forEach(S.off); hint.hand = null; GU.scene.hand(null); letGo(); } }
  function hand(what) { stopHand(); GU.scene.hand(what); hint.hand = [S.at(1900, () => { hint.hand = null; GU.scene.hand(null); }, { bg: true })]; hint.still = 0; }
  const pipAt = () => { const p = G.L.pip; return [p.x + p.s * .4, p.y - p.s * .55]; };
  function swipe(r, axis, k) {                                          // the path of a finger along one groove
    const c = G.L.cell, a = 34; return axis === 'v' ? [[r.x + k * c, r.y - a], [r.x + k * c, r.y + r.h + 26]] : [[r.x - a, r.y + k * c], [r.x + r.w + 26, r.y + k * c]];
  }
  function showCut(h) { const X = G.X, p = X.pieces.find(z => z.id === h.piece); if (p) hand({ path: swipe(G.L.rect(p), h.axis, h.k) }); }
  function showLick(h) { const X = G.X, p = X.pieces.find(z => z.id === h.piece), r = G.L.rect(p), m = GU.guests.mouth(h.guest); const to = [r.x + r.w / 2, r.y + r.h / 2], GG = GU.guests, i = h.guest;
    hand({ path: [[m.x, m.y], to] }); hint.pull = i;                    // his tongue really follows the ghost hand, then snaps back
    for (let k = 0; k <= 10; k++) { const u = k / 10, e = u * u * (3 - 2 * u); hint.hand.push(S.at(360 + u * 850, () => { if (!k) { GG.open(i, 1); GG.face(i, 'lick'); GU.audio.play('thwip'); } GG.tongue(i, m.x + (to[0] - m.x) * e, m.y + (to[1] - m.y) * e); }, { bg: true })); }
    hint.hand.push(S.at(1450, () => letGo(), { bg: true }));
  }
  function letGo() { const i = hint.pull; hint.pull = -1; if (i >= 0 && G.X && G.X.guests && G.X.guests[i]) { GU.guests.tongue(i, null); GU.guests.open(i, 0); GU.guests.face(i, G.X.guests[i].fed ? 'full' : 'idle'); } }
  function showChop() { const X = G.X, L = G.L; hand({ path: swipe({ x: L.jelly.x, y: L.jelly.y, w: 10 * L.cell, h: X.S * L.cell }, 'v', X.asks[X.i].left) }); }
  function lesson() {
    const X = G.X, t = G.sv.taught; if (replay) return null;
    if (X.kind === 'roll') return t.chop ? null : { first: 3500, go: () => { X.dirty = true; showChop(); } };
    if (X.demo && !X.hist.length) return { first: 1200, go: () => showLick(R.hint(X)) };
    return t.swipe ? null : { first: 2500, go: () => { const h = R.hint(X); if (h && h.do === 'cut') showCut(h); } };
  }
  function help(level) {
    const X = G.X; X.dirty = true; hint.still = 0; hint.level = level;
    if (X.kind === 'roll') { if (level < 2) { S.note(X); after(R.countRoll(X), { slow: 230 }); } else showChop(); return; }
    const h = R.hint(X); if (!h) return;
    if (level < 2) { if (h.do === 'undo') return fidget(); if (h.do === 'cut') { const p = X.pieces.find(z => z.id === h.piece); p.dir = h.axis; S.note(X); after(R.count(X, h.piece), { slow: 230 }); } return; }
    if (h.do === 'undo') hand({ tap: pipAt() }); else if (h.do === 'cut') showCut(h); else showLick(h);
  }
  const lastEater = () => { const X = G.X; for (let i = lastFed.length - 1; i >= 0; i--) { const p = X.guests[lastFed[i]]; if (p && (p.fed || p.bites)) return lastFed[i]; } return -1; };
  function fidget() {
    hint.fidget = true; GU.scene.pip('fidget'); const i = hint.offer = lastEater(); if (i < 0) return;
    GU.guests.face(i, 'hic'); GU.audio.play('hic', { who: G.X.guests[i].who }); S.at(520, () => { if (G.X.guests && G.X.guests[i]) GU.guests.face(i, G.X.guests[i].fed ? 'full' : 'idle'); }, { bg: true });
  }
  let deadFor = null, dead = false;                                      // R.dead walks the whole table: ask once per position
  function isDead() { const X = G.X, key = X.kind === 'table' ? X.pieces.map(p => p.id).join() + '|' + X.hist.length : ''; if (deadFor !== key) { deadFor = key; dead = X.kind === 'table' && R.dead(X); } return dead; }
  function think(dt) {
    const X = G.X; if (!X || X.done || dancing || S.busy() || GU.input.held() || hint.hand) return; hint.still += dt; const t = hint.still, les = lesson();
    if (les) { if (t > (hint.lesson ? 3100 : les.first)) { hint.lesson++; les.go(); } return; }   // 1.9 s of hand and 3.1 s of peace: every 5 s
    const slips = X.kind === 'roll' ? (X.asks[X.i].bites >= 2 ? 2 : 0) : X.missRun;
    if (isDead() && !hint.fidget && t > 4000 && hint.level < 1) { fidget(); }
    if (hint.level < 1) { if (t > 10000 || slips >= 2 && t > 500) help(1); }
    else if (hint.level < 2) { if (t > 12000 || slips >= 4 && t > 900) help(2); }
    else if (t > (isDead() ? 4000 : 9000)) help(2);
  }

  // ---- what the child does ----------------------------------------------------
  let wireKey = '', pulled = -1, bringing = -1;
  const A = {
    touch: i => { stopHand(); wake(); if (dancing && S.now - danceAt > 400) endDance(); },
    aim: i => {
      const w = i.wire, X = G.X; if (!X) return; GU.jelly.wire(w); if (i.dx || i.dy) GU.jelly.poke(i.x, i.y, i.dx, i.dy);
      const k = w ? w.piece + w.axis + w.k : ''; if (k !== wireKey) { wireKey = k; if (w) GU.audio.play('tick', { i: w.k }); }
    },
    offer: i => {                                                        // a piece is dragged onto a hungry guest: the wire goes away, he opens wide and it stretches towards him
      const X = G.X, was = bringing; bringing = i.guest; if (!X || !X.guests) return; GU.jelly.wire(null); wireKey = '';
      if (i.guest >= 0) { const m = GU.guests.mouth(i.guest); GU.guests.face(i.guest, 'lick'); GU.guests.open(i.guest, 1); GU.jelly.lean(i.piece, m.x, m.y, .12); GU.audio.play('thwip'); }
      else if (was >= 0) { GU.guests.open(was, 0); GU.guests.face(was, X.guests[was].fed ? 'full' : 'idle'); X.pieces.forEach(p => GU.jelly.lean(p.id, 0, 0, 0)); }
    },
    shiver: i => { GU.jelly.shiver(i.piece); GU.audio.play('jiggle'); },
    select: i => GU.jelly.select(i.piece),
    cut: i => {
      const X = G.X; if (!X || X.done) return; G.sv.taught.swipe = 1; GU.jelly.wire(null); wireKey = '';
      if (X.kind === 'roll') { if (S.now - lastChop < 250) return; lastChop = S.now; G.sv.taught.chop = 1; S.note(X); return after(R.chop(X, i.k)); }
      S.note(X); const first = !G.sv.taught.pip, was = isDead(), ev = R.cut(X, i.piece, i.axis, i.k); after(ev);
      if (ev.length) { astray = !isDead() ? 0 : was ? astray + 1 : 1; if (astray > 1 && ev.some(e => e.t === 'miss')) return selfHeal(1700); }
      if (first && ev.some(e => e.t === 'miss')) hint.pip = S.at(1600, () => { hint.pip = null; G.sv.taught.pip = 1; save(); hand({ tap: pipAt() }); }, { bg: true });
    },
    tap: i => { const X = G.X; if (!X || X.done) return; S.note(X); after(X.kind === 'roll' ? R.countRoll(X) : R.count(X, i.piece)); },
    tongue: i => { const X = G.X; if (!X || X.kind === 'roll') return; if (pulled !== i.guest) { pulled = i.guest; GU.guests.face(i.guest, 'lick'); GU.guests.open(i.guest, 1); GU.audio.play('thwip'); } GU.guests.tongue(i.guest, i.x, i.y); },
    lick: i => {
      const X = G.X; pulled = -1; bringing = -1; if (!X || X.kind === 'roll') return; const p = X.guests[i.guest]; if (!p || p.fed) return; const held = !i.key && !i.brought;
      S.note(X); const ev = i.piece === null || X.done ? [] : R.lick(X, i.guest, i.piece);
      if (!ev.length) { GU.guests.tongue(i.guest, null); GU.guests.open(i.guest, 0); GU.guests.face(i.guest, 'idle'); if (i.piece !== null) GU.jelly.lean(i.piece, 0, 0, 0); GU.audio.play('twang'); return; }
      if (ev[0].t === 'nibble') G.sv.taught.lick = 1; after(ev, { held });
    },
    guest: i => {
      const X = G.X; if (!X) return; const GG = GU.guests;
      if (X.kind === 'roll') { const a = X.asks[X.i + i.guest]; if (!a || X.done) return; GG.shout(i.guest); GU.audio.play('shout', { who: a.who }); return; }
      const p = X.guests[i.guest]; if (!p) return;
      if (hint.offer === i.guest && !X.done) { let guard = 0, ev = null; const hic = new Set(); while (guard++ < 40 && (p2(i.guest).fed || p2(i.guest).bites) && X.hist.length) { S.note(X); ev = R.undo(X); ev[0].hic.forEach(h => hic.add(h)); } if (ev) { ev[0].hic = [...hic]; wake(); after(ev); } return; }
      if (p.fed) { GG.face(i.guest, 'full'); GG.burp(i.guest, .4); GU.audio.play('burp', { who: p.who, size: 1 }); return; }
      GG.shout(i.guest); GU.audio.play('shout', { who: p.who });
    },
    pip: () => { const X = G.X; if (!X) return GU.scene.pip('bounce'); S.note(X); const ev = X.kind === 'table' ? heal(X) : [{ t: 'bounce' }]; if (ev[0].t === 'undo') { G.sv.taught.pip = 1; lastFed = lastFed.filter(i => X.guests[i].fed || X.guests[i].bites); } after(ev); },
    again: () => { if (!last || !last.c || !clock || dancing) return; const c = last.c; next = null; lay(c, true); },
    friends: i => { if (!!i.open === G.friendsOpen) return; G.friendsOpen = !!i.open; GU.input.drop(); stopHand(); GU.ui.friends(G.friendsOpen ? G.sv : null); wake(); },
    mute: () => { G.sv.mute = !G.sv.mute; hush(); save(); },
    home: () => { save(); location.href = 'index.html'; }
  };
  const p2 = i => G.X.guests[i];
  // one tap on Pip takes back the last slice. On a spoiled plate he goes on until it can be finished again, so nobody ever has to dig a jelly out slice by slice
  function heal(X) {
    const ev = R.undo(X), hic = new Set(ev[0].hic); if (ev[0].t !== 'undo') return ev;
    for (let n = 0; n < 200 && X.hist.length && R.dead(X); n++) R.undo(X)[0].hic.forEach(i => hic.add(i));
    ev[0].hic = [...hic].filter(i => !X.guests[i].fed && !X.guests[i].bites); astray = 0; healing = false; return ev;
  }
  // two slices astray in a row: Pip jumps up and heals it himself. He waits until the totals have been seen and the finger is up
  function selfHeal(ms) {
    if (healing && ms > 1000) return; healing = true; const X = G.X;
    S.at(ms, () => { if (!healing || G.X !== X || X.done) return; if (GU.input.held()) return void selfHeal(150); healing = false; if (isDead() && X.hist.length) { stopHand(); wake(); A.pip(); } });
  }
  function hush() { GU.audio.mute(G.sv.mute || quiet || document.hidden); GU.ui.mute(G.sv.mute || quiet); }
  G.act = i => { const f = A[i.t]; if (!f) return; if (i.t !== 'aim' && i.t !== 'touch') wake(); f(i); };

  // ---- the loop ----------------------------------------------------------------
  let raf = 0, t0 = 0, skip = false; const told = {};
  const part = (name, fn) => { try { fn(); } catch (e) { if (!told[name]) { told[name] = 1; console.error(name + ': ' + (e && e.stack || e)); } } };   // one broken drawing must not stop the dinner
  function advance(dt) {
    part('show', () => S.step(dt)); const s = dt * S.scale;
    part('jelly.step', () => GU.jelly.step(s)); part('guests.step', () => GU.guests.step(s)); part('scene.step', () => GU.scene.step(dt)); part('think', () => think(dt));
  }
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    part('back', () => GU.scene.back(g)); part('heads', () => GU.guests.drawHeads(g)); part('table', () => GU.scene.table(g)); part('jelly', () => GU.jelly.draw(g));
    part('plates', () => GU.guests.drawPlates(g)); part('tongues', () => GU.guests.drawTongues(g)); part('fly', () => GU.jelly.drawFly(g)); part('front', () => GU.scene.front(g));
  }
  function frame(now) {
    raf = requestAnimationFrame(frame); const real = Math.min(50, Math.max(0, now - t0)); if (!real) return;
    if (G.friendsOpen) { t0 = now; return; }                             // the friends screen covers the table: time stands still
    if (!S.busy() && !GU.input.held() && !hint.hand && hint.still > 2500 && !dancing) { skip = !skip; if (skip) return; }   // nobody is doing anything: half the frames, half the battery
    t0 = now; if (cv.clientWidth !== rawW || cv.clientHeight !== rawH || turned && JSON.stringify(pad()) !== JSON.stringify(G.L.safe)) { if (cv.clientWidth >= 240 && cv.clientHeight >= 200) relayout(); } turned = false;   // a second look that finds nothing new must not knock the knife out of a hand
    let dt = real * speed; while (dt > 0) { advance(Math.min(dt, 34)); dt -= 34; } draw();
  }
  let turned = false;
  const run = on => { cancelAnimationFrame(raf); raf = 0; if (on) { t0 = performance.now(); raf = requestAnimationFrame(frame); } };

  G.start = () => {
    cv = document.getElementById('gu-canvas'); g = cv.getContext('2d'); const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null; GU.reduced = !!(mq && mq.matches); if (mq && mq.addEventListener) mq.addEventListener('change', () => { GU.reduced = mq.matches; });
    G.sv = load(); next = sameDeal(G.sv) || GU.nextCourse(G.sv); measure(null); warm(next); place(); GU.ui.start(document.getElementById('gu-ui'), G.act); GU.input.start(cv, G.act); GU.input.use(null, G.L); hush();
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { GU.input.drop(); save(); } hush(); run(!document.hidden); });
    window.addEventListener('orientationchange', () => setTimeout(() => { turned = true; }, 350));   // Safari tells the new size late
    GU.scene.word('Gulp!'); later(1000, course); run(!document.hidden);
  };
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', G.start); else G.start(); }
})();
