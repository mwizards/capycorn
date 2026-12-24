// node gulp/dev/test.js
for (const f of ['core', 'solve', 'rules', 'learn', 'levels', 'layout', 'knife']) require('../' + f + '.js');
const R = GU.rules, L = GU.learn, S = GU.solve, K = GU.knife; let n = 0;
const ok = (x, m) => { n++; if (!x) { console.error('FAIL ' + m); process.exit(1); } }, eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' got ' + JSON.stringify(a));
const tables = GU.PARTIES.flat().filter(c => typeof c === 'object'), types = e => e.map(x => x.t).join(' ');

// 1. every hand-made table: right cast, solvable, one bite each, ends in a Double; no dead ends before Moonlight
ok(GU.PARTIES.length === 12 && tables.length === 50, 'campaign size ' + tables.length);
for (const c of tables) {
  const who = c.who.split(' '), s = S.study(c.w, c.h, c.g); ok(who.length === c.g.length && new Set(who).size === who.length && who.every(w => GU.WHO.includes(w)), 'cast ' + c.id);
  if (c.pre) continue; ok(s.ok, 'solvable ' + c.id); if (parseInt(c.id) < 9) ok(S.fair([{ w: c.w, h: c.h }], c.g), 'fair ' + c.id);
  for (const tall of [true, false]) { const T = R.newTable(c, tall, who); let e = []; while (!T.done) { const h = R.hint(T); ok(h && h.do === 'cut', 'hint ' + c.id); e = R.cut(T, h.piece, h.axis, h.k); } ok(e.some(x => x.t === 'double') && e[e.length - 1].burp === 3, 'double ' + c.id); }
}
for (const b of GU.BIGS) ok(S.can(...b), 'big ' + b);
// 2. a made-to-measure, trap-free table exists for all 36 facts
ok(L.ALL.length === 36 && new Set(L.ALL).size === 36, '36 facts');
for (const f of L.ALL) for (const g of [2, 3, 4]) { const t = S.make(f, g, 100, GU.rng(g)), s = t && S.study(t.w, t.h, t.g); ok(t && S.fair([{ w: t.w, h: t.h }], t.g) && s.asks.length === 1 && s.asks[0] === f, 'make ' + f); }
// 3. worked examples
{ const T = R.newTable({ w: 8, h: 9, g: [27, 15, 30] }, true, ['a', 'b', 'c']); eq(types(R.cut(T, 0, 'v', 3)), 'cut eat proof', '27 = 3 x 9'); eq(types(R.cut(T, T.pieces[0].id, 'h', 3)), 'cut eat eat double proof done', '15 | 30'); }
{ const T = R.newTable({ w: 7, h: 8, g: [42, 14] }, true, ['a', 'b']); let e = R.cut(T, 0, 'h', 5); eq(types(e), 'cut miss', '35 | 21 feeds nobody'); e = R.lick(T, 0, T.pieces[0].id); eq([types(e), e[0].left], ['nibble', 7], '42 = 35 + 7'); eq(types(R.lick(T, 0, T.pieces[0].id)), 'refuse', '21 is too big for 7'); e = R.cut(T, T.pieces[0].id, 'h', 1); ok(e[e.length - 1].burp === 1 && e.some(x => x.t === 'double'), '7 | 14'); }
{ const T = R.newTable({ w: 6, h: 8, g: [12, 16, 20] }, true, ['a', 'b', 'c']); eq(types(R.cut(T, 0, 'h', 2)), 'cut eat proof', '12 is tempting, and true'); ok(R.dead(T) && R.hint(T).do === 'undo', 'dead end is seen'); eq(R.undo(T)[0].hic, [0], 'hiccup'); eq(types(R.cut(T, 0, 'v', 2)), 'cut eat', '16 first (no proof after an undo)'); eq(types(R.cut(T, T.pieces[0].id, 'h', 3)).slice(0, 18), 'cut eat eat double', '12 | 20'); }
{ const T = R.newTable({ w: 7, h: 8, g: [9, 12, 15, 20] }, true, ['a', 'b', 'c', 'd']); eq(types(R.cut(T, 0, 'v', 3)), 'cut setup', '24 | 32 is a set-up'); ok(R.cut(T, 1, 'h', 3).some(x => x.t === 'double'), '9 | 15'); ok(R.cut(T, 2, 'h', 3).some(x => x.t === 'double') && T.done, '12 | 20'); }
{ const c = GU.PARTIES[1][0], T = R.newTable(c, true, ['waddles']); eq([T.pieces.map(R.area), R.hint(T).do], [[25, 5], 'lick'], 'the tongue lesson'); eq(types(R.lick(T, 0, T.pieces[0].id)), 'nibble eat done', '30 = 25 + 5'); }
{ const r = R.newRoll(8, [7, 3], ['a', 'b']); let e = R.chop(r, 6); eq([e[0].res, e[0].total, e[0].left, types(e)], ['short', 48, 8, 'chop slip'], '56 = 48 + 8'); eq(R.chop(r, 1)[0].res, 'finish', 'one more 8'); eq(R.chop(r, 4)[0].res, 'long', '32 for 24'); eq(r.asks.map(a => a.k), [7, 3, 7, 3], 'both come back'); }
{ const T = R.newTable({ w: 9, h: 10, g: [4, 5, 81] }, true, ['a', 'b', 'c']); eq(types(R.lick(T, 2, 0)), 'refuse', '90 is too big for 81'); eq(types(R.cut(T, 0, 'h', 1)), 'cut eat', 'the glow was help: no proof'); eq(types(R.cut(T, T.pieces[0].id, 'v', 4)), 'cut eat eat double done', '4 | 5'); }
// 4. fuzz: the numbers always add up and undo is exact
{ const r = GU.rng(5); for (let g = 0; g < 3000; g++) {
  const sv = GU.fresh(g); sv.party = Math.floor(r() * 30); sv.ease = g % 3; sv.course = [0, 1, 3, 4, 5][g % 5]; const c = GU.nextCourse(sv); if (c.kind !== 'table') continue; const T = R.newTable(c.spec, r() < .5, c.spec.who);
  for (let m = 0; m < 50 && !T.done; m++) { const was = JSON.stringify([T.pieces, T.guests]), p = GU.pick(T.pieces, r), x = r(); let e;
    if (x < .7) { const a = r() < .5 ? 'v' : 'h', q = a === 'v' ? p.w : p.h; e = R.cut(T, p.id, a, 1 + Math.floor(r() * (q - 1))); } else e = x < .85 ? R.lick(T, Math.floor(r() * T.guests.length), p.id) : R.undo(T);
    ok(T.pieces.reduce((s, q) => s + R.area(q), 0) === R.wants(T).reduce((a, b) => a + b, 0), 'area = wants'); ok(T.done === !T.pieces.length && (!T.done || T.guests.every(q => q.fed)), 'done'); ok(!T.guests.some(q => !q.fed && T.pieces.some(z => R.area(z) === q.want)), 'exact pieces are always eaten');
    if (!T.done && ['cut', 'nibble'].includes((e[0] || {}).t)) ok(T.hist[T.hist.length - 1] === was, 'undo'); } } }
// 5. learning
{ const sv = GU.fresh(1), up = (roll, day) => L.apply(sv, [{ t: 'proof', fact: '7x8', roll }], day); up(false, 0); ok(L.get(sv, '7x8').s === 2, 'known at first sight = 2'); up(false, 0); ok(L.get(sv, '7x8').s === 2, 'one step per party'); sv.n++; up(false, 0); ok(L.get(sv, '7x8').s === 3, '3'); sv.n++; up(true, 0); ok(L.get(sv, '7x8').s === 3, 'not 4 on the same day'); sv.n++; up(false, 1); ok(L.get(sv, '7x8').s === 3, 'a table never gives 4'); sv.n++; up(true, 1); ok(L.get(sv, '7x8').s === 4, '4'); L.apply(sv, [{ t: 'slip', fact: '7x8' }], 1); ok(L.get(sv, '7x8').s === 3 && L.get(sv, '7x8').top === 4 && L.need(sv, '7x8') === 4, 'a slip brings it back, the friend stays big'); }
{ const sv = GU.fresh(1), k = GU.PARTIES[4][1], at = s => { sv.facts['3x6'] = { s, top: s, due: 0, up: -1, d: -1 }; return L.tableLook(sv, k); }; sv.party = 4; eq([at(1), at(2), at(3)], ['clear', 'edge', 'cloudy'], 'the jelly clouds as the fact gets strong'); sv.party = 0; eq(at(4), 'clear', 'never in the first two parties'); }
for (let p = 0; p < 40; p++) { const sv = GU.fresh(p); sv.party = sv.n = p; const r = L.roll(sv, GU.rng(p)); ok(r.ks.length >= 5 && r.ks.every((k, i) => k >= 2 && k <= 9 && k !== r.ks[i - 1]), 'roll ' + p); }
{ const sv = GU.fresh(3), txt = JSON.stringify(sv); eq(GU.load(txt), sv, 'save round trip'); for (const bad of ['', '{', 'null', '{"v":2}', '{"v":1}', '{"v":1,"party":-1,"course":0,"n":0,"facts":{}}']) ok(GU.load(bad) === null, 'bad save ' + bad); }
// a secret jelly can always be finished, because somebody just cut it
{ const r = GU.rng(8); for (let i = 0; i < 400; i++) { const M = R.newSecret(2 + Math.floor(r() * 8), 2 + Math.floor(r() * 9)); for (let c = 0; c < 3; c++) { const p = GU.pick(M.pieces, r), a = p.w > 1 && (p.h < 2 || r() < .5) ? 'v' : 'h', q = a === 'v' ? p.w : p.h; if (q > 1) R.carve(M, p.id, a, 1 + Math.floor(r() * (q - 1))); if (r() < .2) R.undo(M); } const sp = R.serve(M, r); if (sp) ok(S.can(sp.w, sp.h, sp.g), 'secret'); } }
// 6. screens: every table fits, clear of the plates, with cubes big enough to aim at
const L1 = (Y, a) => Y.pip.x + Y.pip.s * .77 <= a.x || Y.pip.y - Y.pip.s >= a.y + a.h;                 // Pip never covers jelly
const SCREENS = [[390, 844, 47, 34, 0], [390, 664, 0, 0, 0], [375, 553, 0, 0, 0], [320, 568, 20, 0, 0], [414, 896, 48, 34, 0], [844, 390, 0, 21, 47], [852, 393, 0, 21, 59], [750, 331, 0, 21, 47], [667, 375, 0, 0, 0], [667, 331, 0, 0, 0], [568, 320, 0, 0, 0], [568, 232, 0, 0, 0], [1180, 820, 24, 20, 0], [820, 1180, 24, 20, 0], [768, 954, 20, 0, 0], [810, 1080, 24, 20, 0], [744, 1133, 24, 20, 0], [1024, 768, 20, 0, 0], [1024, 690, 0, 0, 0], [1440, 800, 0, 0, 0]];
const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, grow = (a, x, t, b) => ({ x: a.x - x, y: a.y - t, w: a.w + 2 * x, h: a.h + t + b });
for (const [W, H, t, b, s] of SCREENS) { const safe = { t, b, l: s, r: s }, tiny = H < 300, at = `${W}x${H}`;                    // tiny: the smallest iPhone on its side, small cubes but it plays
  const buttons = (Y, a, id) => { const B = Object.entries(Y.btn); for (const [k, q] of B) { ok(!meet(q, grow(a, 0, 20, Y.rim)), `${k} button on the jelly ${at} ${id}`); ok(q.x >= s && q.y >= t && q.x + q.w <= W - s && q.y + q.h <= H - b, `${k} button in the safe area ${at}`); if (!tiny) ok(!Y.plates.some(p => meet(q, { x: p.x - p.rx, y: p.y - p.ry, w: 2 * p.rx, h: 2 * p.ry })), `${k} button on a plate ${at} ${id}`); ok(!meet(q, { x: Y.pip.x, y: Y.pip.y - Y.pip.s, w: Y.pip.s * .77, h: Y.pip.s }), `${k} button on Pip ${at} ${id}`); B.forEach(([z, r]) => z === k || ok(!meet(q, r), `${k} on ${z} ${at} ${id}`)); } };
  for (const c of tables) { const T = R.newTable(c, GU.tall(W, H), c.who.split(' ')), Y = GU.layout(W, H, safe, { kind: 'table', w: T.w, h: T.h, n: c.g.length }), a = Y.rect({ x: 0, y: 0, w: T.w, h: T.h });
    ok(Y.cell >= (tiny ? 17 : W < 600 && Y.side ? 22 : 25), `cell ${Y.cell} ${at} ${c.id}`); ok(a.x >= 40 && a.x + a.w <= W - 40 && a.y >= 34 && a.y + a.h <= H - 8, `fits ${at} ${c.id}`); if (!Y.side) ok(Y.plates.every(q => q.y + q.ry + 30 <= a.y), `plates ${at} ${c.id}`); ok(L1(Y, a), `pip ${at} ${c.id}`); buttons(Y, a, c.id);
    // after two slices across, the lowest piece slid down twice: still on the screen, and clear of Pip where the cubes are not tiny
    if (T.h > 2) { const low = Y.rect({ x: 0, y: T.h - 1, w: T.w, h: 1, gy: 1.6 }); low.h += Y.rim; ok(low.y + low.h <= H, `low piece on screen ${at} ${c.id} ${low.y + low.h}`); if (!Y.side && Y.cell > 40) ok(L1(Y, low), `low piece on Pip ${at} ${c.id}`); } }
  for (let S1 = 2; S1 <= 9; S1++) { const Y = GU.layout(W, H, safe, { kind: 'roll', S: S1 }), a = { x: Y.jelly.x, y: Y.jelly.y, w: 10 * Y.cell, h: S1 * Y.cell }; ok(Y.cell >= (tiny ? 17 : W < 360 ? 26 : 28) && Y.jelly.x + 9 * Y.cell <= W - 24 && Y.jelly.y + S1 * Y.cell <= H - 8, `roll ${at} ${S1} ${Y.cell}`); if (!Y.side) ok(L1(Y, a), `pip on the roll ${at} ${S1}`); buttons(Y, a, 'roll' + S1); } }
// 7. fingers: 7 across, 9 down, 37 px cubes at (50, 200)
{ const c = 37, sl = [{ id: 0, w: 7, h: 9, r: { x: 50, y: 200, w: 7 * c, h: 9 * c } }], go = (p, only) => { const k = K.start(sl, p[0][0], p[0][1], 0, c, only); p.slice(1).forEach((q, i) => K.move(k, q[0], q[1], (i + 1) * 100)); return K.end(k); };
  const cut = (axis, k) => ({ t: 'cut', piece: 0, axis, k });
  eq(go([[235, 170], [235, 240], [235, 400], [167, 420]]), cut('v', 3), 'slow aim: down at 5, slide to 3'); eq(go([[20, 274], [110, 279], [250, 270]]), cut('h', 2), 'from the side'); eq(go([[130, 250], [132, 320], [126, 460]]), cut('v', 2), 'starts on the jelly'); eq(go([[170, 348], [450, 351]]), cut('h', 4), 'one flick out of the side');
  eq(go([[130, 170], [130, 400], [130, 180]]), null, 'backing out cancels'); eq(go([[130, 250], [130, 280]]), null, 'too short'); eq(go([[130, 250], [133, 252]]), { t: 'tap', piece: 0 }, 'tap'); eq(go([[10, 10], [12, 12]]), null, 'tap on cloth'); }
console.log('gulp: ' + n + ' checks passed');
