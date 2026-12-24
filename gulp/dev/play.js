// play.js: a scripted finger plays the real page (section 10.2 of DESIGN.md).
//   GULP_BROWSER=/path/to/browser.js node gulp/dev/play.js            everything, three browsers at a time
//   GULP_BROWSER=... node gulp/dev/play.js party-phone turn           only these
//   ENGINE=webkit   run them in WebKit (mouse instead of touch).   GULP_URL   where the site is served
// The helper exports URL and open({w, h, touch, scale, engine, reduced}) -> {page, ctx, errors, close}.
const helper = process.env.GULP_BROWSER; if (!helper) { console.error('set GULP_BROWSER to the browser helper'); process.exit(2); }
const { open, URL: HOME } = require(require('path').resolve(helper)), BASE = process.env.GULP_URL || HOME, ENGINE = process.env.ENGINE || 'chromium';
const must = (x, m) => { if (!x) throw new Error(m); }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function game(o, qs) {
  const chrome = ENGINE === 'chromium', b = await open({ ...o, engine: ENGINE, touch: o.touch && chrome }), p = b.page; let cdp = null;
  b.wait = ms => p.waitForTimeout(ms);
  b.go = async q => { await p.goto(BASE + 'gulp.html?' + q); await b.ready(); };
  b.ready = () => p.waitForFunction(() => window.GU && GU.game && GU.game.X && !GU.game.X.done && GU.input.ready(), null, { timeout: 15000 });
  b.state = () => p.evaluate(() => { const X = GU.game.X, s = GU.game.sv; return { kind: X.kind, id: X.id, done: X.done, w: X.w, h: X.h, party: s.party, course: s.course, i: X.i, left: X.kind === 'roll' && X.asks[X.i] ? X.asks[X.i].left : 0, hint: X.kind === 'table' ? GU.rules.hint(X) : null, pieces: X.pieces || [], guests: X.guests || [], undos: X.undos }; });
  const finger = async (t, x, y) => {
    if (o.touch && chrome) { cdp = cdp || await b.ctx.newCDPSession(p); return cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[t], touchPoints: t === 'up' ? [] : [{ x, y }] }); }
    if (t === 'down') { await p.mouse.move(x, y); return p.mouse.down(); } return t === 'move' ? p.mouse.move(x, y) : p.mouse.up();
  };
  b.swipe = async (q, n = 6, ms = 6) => { const [x0, y0, x1, y1] = q; await finger('down', x0, y0); for (let i = 1; i <= n; i++) { await finger('move', x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n); await b.wait(ms); } await finger('up', x1, y1); };
  b.tap = async (x, y) => { await finger('down', x, y); await b.wait(30); await finger('up', x, y); };
  // from outside the jelly, along one groove, out at the other side
  b.path = (id, axis, k) => p.evaluate(([id, axis, k]) => { const X = GU.game.X, L = GU.game.L, r = X.kind === 'roll' ? { x: L.jelly.x, y: L.jelly.y, w: 10 * L.cell, h: X.S * L.cell } : L.rect(X.pieces.find(q => q.id === id)); return axis === 'v' ? [r.x + k * L.cell, r.y - 14, r.x + k * L.cell, r.y + r.h + 8] : [r.x - 14, r.y + k * L.cell, r.x + r.w + 8, r.y + k * L.cell]; }, [id, axis, k]);
  b.cut = async (id, axis, k, n, ms) => b.swipe(await b.path(id, axis, k), n, ms);
  b.pip = async () => b.tap(...await p.evaluate(() => { const q = GU.game.L.pip; return [q.x + q.s * .4, q.y - q.s * .5]; }));
  // guest i pulls his tongue to a piece
  b.lick = async (i, id) => { const q = await p.evaluate(([i, id, lift]) => { const L = GU.game.L, r = L.rect(GU.game.X.pieces.find(z => z.id === id)), h = L.heads[i]; return [h.x, h.y - h.s * .2, r.x + r.w / 2, r.y + r.h / 2 + lift]; }, [i, id, o.touch && chrome ? 44 : 0]); await b.swipe(q, 8, 12); };
  // does the picture agree with the state? Ask only when everything is still
  b.agree = async () => { const bad = await p.evaluate(() => { const X = GU.game.X, out = []; if (X.kind !== 'table' || X.done) return out; const a = GU.jelly._.slabs.map(s => s.id).sort().join(), c = X.pieces.map(s => s.id).sort().join(); if (a !== c) out.push('drawn ' + a + ' state ' + c); X.guests.forEach((g, i) => { const q = GU.guests.look(i); if ((q.base === 'full') !== g.fed) out.push('face ' + i); if (q.text !== '=' && q.text !== String(g.fed ? g.n : g.want)) out.push('plate ' + i + ' ' + q.text); }); return out; }); must(!bad.length, 'picture and state differ: ' + bad); };
  b.onScreen = async () => { const off = await p.evaluate(() => { const X = GU.game.X, L = GU.game.L; return (X.pieces || []).filter(z => { const r = L.rect(z); return r.x < 0 || r.y < 0 || r.x + r.w > innerWidth || r.y + r.h > innerHeight; }).map(z => z.id); }); must(!off.length, 'off screen: ' + off); };
  if (qs !== undefined) try { await b.go(qs); } catch (e) { await b.close(); throw e; } return b;
}

const party = (w, h, touch) => async () => {                           // one miss, one Pip, one refusal on the way; then the tongue lesson
  const b = await game({ w, h, touch }, 'mute=1&speed=1.6'); let missed = false, refused = false, acts = 0;
  try {
    for (const t0 = Date.now(); Date.now() - t0 < 55000;) {
      await b.ready(); const s = await b.state(); if (s.party === 1 && s.course === 1) return acts + ' strokes, save ' + await b.page.evaluate(() => localStorage['gulp.v1'].length) + ' bytes'; acts++;
      if (s.kind === 'roll') { await b.cut(0, 'v', s.left); await b.wait(180); continue; }
      if (s.id === '1b' && !missed) { missed = true; await b.cut(0, w < h ? 'h' : 'v', 2); let q = await b.state(); must(q.pieces.length === 2 && !q.guests.some(g => g.fed), 'a miss leaves two pieces'); await b.wait(700); await b.agree(); await b.pip(); q = await b.state(); must(q.pieces.length === 1, 'Pip heals it'); await b.wait(500); await b.agree(); continue; }
      if (s.id === '1c' && !refused) { refused = true; await b.lick(0, 0); must(same((await b.state()).pieces, s.pieces), 'too big is refused'); await b.wait(500); await b.agree(); continue; }
      if (s.hint.do === 'lick') { await b.lick(0, s.hint.piece); must((await b.state()).done, '30 = 25 + 5'); continue; }
      await b.cut(s.hint.piece, s.hint.axis, s.hint.k); const q = await b.state(); must(q.id !== s.id || !same(q.pieces, s.pieces), 'no cut on ' + s.id + ' ' + JSON.stringify(s.hint));
    }
    throw new Error('stuck: ' + JSON.stringify(await b.state()));
  } finally { b.over = b.errors.slice(); await b.close(); must(!b.over.length, b.over.join('; ')); }
};
const run = (o, qs, fn) => async () => { const b = await game(o, qs); let out; try { out = await fn(b, b.page); must(!b.errors.length, b.errors.join('; ')); } finally { await b.close(); } return out; };

const T = {
  'party-phone': party(390, 844, true),
  'party-tablet': party(1180, 820, false),

  aim: run({ w: 390, h: 844, touch: true }, 'mute=1&party=11&course=1&seed=3', async (b, p) => {   // 50 slow aims and 50 flicks on table 12b
    await p.evaluate(() => { window.cuts = []; GU.rules.cut = (T, id, a, k) => { cuts.push(a + k); return []; }; }); const bad = [];
    for (let i = 0; i < 100; i++) {
      const flick = i % 2, v = i % 4 < 2, k = 1 + (i * 7) % (v ? 7 : 8), q = await b.path(0, v ? 'v' : 'h', k), off = Math.sin(i * 7.7), j = off * (flick ? 7 : 3), from = flick ? j : 14 * Math.sign(off); await p.evaluate(() => { cuts.length = 0; });
      await b.swipe(v ? [q[0] + from, q[1], q[2] + (flick ? -j : j), q[3]] : [q[0], q[1] + from, q[2], q[3] + (flick ? -j : j)], flick ? 4 : 7, flick ? 2 : 6);
      const got = await p.evaluate(() => cuts.join()); if (got !== (v ? 'v' : 'h') + k) bad.push((flick ? 'flick ' : 'slow ') + (v ? 'v' : 'h') + k + ' got ' + got);
    }
    must(!bad.length, bad.join(', ')); return '100 of 100 on the groove';
  }),

  fast: run({ w: 1180, h: 820 }, 'mute=1&party=11&course=1&seed=3', async b => {   // the child is faster than the show
    await b.cut(0, 'h', 3, 4, 2); let s = await b.state(); must(s.guests.filter(g => g.fed).length === 1 && s.pieces.length === 1, '27 is eaten at once');
    await b.pip(); await b.wait(60); s = await b.state(); must(s.pieces.length === 1 && !s.guests.some(g => g.fed), 'undone in the middle of the bite');
    await b.cut(0, 'h', 3, 4, 2); s = await b.state(); await b.cut(s.pieces[0].id, 'v', 3, 4, 2); must((await b.state()).done, 'a slice while he is still eating'); await b.wait(2600); await b.ready(); must((await b.state()).kind === 'roll', 'and the Roll comes');
    await b.go('mute=1&party=10&course=5&seed=3'); for (let i = 0; i < 4; i++) { s = await b.state(); const p = s.pieces.find(q => q.w > 1); if (p) await b.cut(p.id, 'v', 1, 3, 1); } for (let i = 0; i < 7; i++) { await b.pip(); await b.wait(40); }
    await b.wait(900); s = await b.state(); must(s.pieces.length === 1, 'Pip makes it whole'); await b.agree(); return 'state and picture agree';
  }),

  turn: run({ w: 390, h: 844, touch: true }, 'mute=1&party=11&course=1&seed=3', async (b, p) => {
    await b.cut(0, 'v', 3); await b.wait(1100); const a = await b.state();
    for (const [w, h] of [[844, 390], [1180, 820], [568, 232], [390, 664]]) { await p.setViewportSize({ width: w, height: h }); await b.wait(400); must(same((await b.state()).pieces, a.pieces), 'same pieces at ' + w); await b.onScreen(); await b.agree(); }
    await p.setViewportSize({ width: 844, height: 390 }); await b.wait(300); await b.cut(a.pieces[0].id, 'h', 3); await b.wait(60); must((await b.state()).done, 'the last slice, sideways'); await p.setViewportSize({ width: 390, height: 844 });
    await b.wait(2600); await b.ready(); must((await b.state()).kind === 'roll', 'turned in the middle of the burp, and the Roll still comes'); await p.setViewportSize({ width: 844, height: 390 }); await b.wait(400); const s = await b.state(); await b.cut(0, 'v', s.left); must((await b.state()).i === 1, 'a chop after a turn'); return 'phone, sideways, tablet';
  }),

  save: run({ w: 820, h: 1180 }, 'mute=1&speed=3', async (b, p) => {
    await b.cut(0, 'v', 1); await b.wait(900); await b.ready(); await b.cut(0, 'h', 2); let s = await b.state(); must(s.id === '1b' && s.pieces.length === 2, 'in the middle of 1b'); await b.go('mute=1&speed=3'); s = await b.state(); must(s.id === '1b' && s.pieces.length === 1, 'the same jelly, whole');
    await p.evaluate(() => { GU.game.sv.party = 5; GU.game.sv.course = 4; GU.game.sv.n = 6; }); await b.go('mute=1'); s = await b.state(); await b.go('mute=1'); must(same((await b.state()).guests, s.guests) && s.id[0] === 'a', 'a made-to-measure table comes back too');
    await b.go('mute=1&party=3'); await p.evaluate(() => 0); await b.go('mute=1'); must((await b.state()).party === 5, 'jumping about never saves');
    await p.evaluate(() => { localStorage['gulp.v1'] = '{"v":1,broken'; }); await b.go('mute=1&fresh=1'); await p.evaluate(() => { localStorage['gulp.v1'] = '{"v":1,broken'; }); await p.addInitScript(() => { if (!sessionStorage.x) { sessionStorage.x = 1; localStorage['gulp.v1'] = '{"v":1,broken'; } }); await b.go('mute=1'); must(await p.evaluate(() => localStorage['gulp.v1.bak'] === '{"v":1,broken' && GU.game.sv.party === 0), 'a broken save is kept aside');
    await p.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new Error('no'); } })); await b.go('mute=1&speed=3'); await b.cut(0, 'v', 1); must((await b.state()).done, 'plays without storage'); return 'reload, made table, broken save, no storage';
  }),

  leave: run({ w: 820, h: 1180 }, 'mute=1&fresh=1', async (b, p) => {   // leaving in the middle of a course brings the same one back, whatever was learned since
    let fed = 0; const plan = () => p.evaluate(() => JSON.stringify(GU.game.X.course)), jump = async (party, course) => { await b.go('mute=1&fresh=1'); return p.evaluate(([party, course]) => { const s = GU.fresh(9); s.party = party; s.n = party + (party > 4); s.course = course; s.taught = { swipe: 1, pip: 1, chop: 1, lick: 1 }; GU.learn.ALL.forEach((q, i) => { s.facts[q] = { s: i % 4, due: -1, top: 3, up: 0, d: 0 }; }); localStorage['gulp.v1'] = JSON.stringify(s); }, [party, course]); };   // from a fresh=1 page: a normal one saves over it on the way out
    for (const [party, course] of [[6, 4], [12, 5], [9, 2]]) {
      await jump(party, course); await b.go('mute=1'); const was = await plan(); let s = await b.state(), n = 0;
      if (s.kind === 'table') { const way = await p.evaluate(() => {                              // one or two slices that feed somebody but not everybody
        const go = (X, path) => { for (const q of X.pieces) for (const [a, m] of [['v', q.w], ['h', q.h]]) for (let k = 1; k < m; k++) { const Y = JSON.parse(JSON.stringify(X)); GU.rules.cut(Y, q.id, a, k); const way = path.concat([[q.id, a, k]]); if (!Y.done && Y.guests.some(g => g.fed)) return way; if (!Y.done && way.length < 2) { const r = go(Y, way); if (r) return r; } } return null; }; return go(GU.game.X, []); });
        for (const c of way || []) { await b.cut(...c); await b.wait(900); } s = await b.state(); must(!s.done, 'left too late'); fed += s.guests.some(g => g.fed); } else for (; n < 2; n++) { await b.cut(0, 'v', (await b.state()).left); await b.wait(400); }
      await b.wait(300); await b.go('mute=1'); must(was === await plan(), 'another course after coming back to ' + party + ',' + course);
    }
    must(fed, 'nobody was fed before leaving'); for (const spoil of ["s.taught = null", "s.asked = null", "s.facts = { x: 1, '7x8': null }", "s.deal = { at: 7, c: {} }", "s.party = '3'"]) { await b.go('mute=1&fresh=1'); await p.evaluate(f => { const s = GU.fresh(9); Function('s', f)(s); localStorage['gulp.v1'] = JSON.stringify(s); }, spoil); await b.go('mute=1&speed=3'); const s = await b.state(); await b.cut(s.hint.piece, s.hint.axis, s.hint.k); must((await b.state()).guests.some(g => g.fed), 'no slice with ' + spoil); }
    return 'two tables, Roll, five damaged saves';
  }),

  hands: run({ w: 820, h: 1180 }, 'fresh=1&mute=1&party=0&course=1', async (b, p) => {   // a piece dragged to a guest is a feed, never a slice. Two slices astray and Pip helps himself
    const drag = async (id, i) => { const q = await p.evaluate(([id, i]) => { const L = GU.game.L, r = L.rect(GU.game.X.pieces.find(z => z.id === id)), h = L.heads[i]; return [r.x + r.w / 2, r.y + r.h / 2, h.x, h.y - h.s * .25]; }, [id, i]); await b.swipe(q, 14, 30); };
    await b.cut(0, 'h', 2); await b.wait(900); let s = await b.state(), was = s.pieces; await drag(was[0].id, 1); await b.wait(300); s = await b.state(); must(same(s.pieces.map(q => q.id), was.slice(1).map(q => q.id)), 'the drag cut the jelly: ' + JSON.stringify(s.pieces)); must(s.guests[1].want === 8 - was[0].w * was[0].h, 'he eats what is brought');
    await b.go('fresh=1&mute=1&party=0&course=1'); await b.cut(0, 'h', 2); await b.wait(1200); s = await b.state(); await b.cut(s.pieces[0].id, 'h', 1); must((await b.state()).pieces.length === 3, 'two slices astray'); await b.wait(3600); s = await b.state(); must(s.pieces.length === 1 && s.undos > 0, 'Pip did not help himself: ' + JSON.stringify(s.pieces)); await b.agree(); return 'brought, healed';
  }),

  roll: run({ w: 390, h: 844, touch: true }, 'mute=1&speed=1.5&party=9&course=2&known=3&seed=7', async b => {   // clean, short, long, count, the Boss
    let s = await b.state(), n = 0; const at = async () => { await b.wait(230); return b.state(); }; await b.cut(0, 'v', s.left); s = await at(); must(s.i === 1, 'clean'); await b.cut(0, 'v', s.left - 1); let q = await at(); must(q.i === 1 && q.left === 1, 'one short: he waits for one more'); await b.cut(0, 'v', 1); q = await at(); must(q.i === 2, 'finished');
    await b.cut(0, 'v', Math.min(9, q.left + 1)); s = await at(); must(s.i === 3, 'one too many is still full'); await b.wait(700); const r = await b.path(0, 'v', 5); await b.tap(r[0] + 6, (r[1] + r[3]) / 2); await b.wait(200); must(await b.page.evaluate(() => GU.game.X.dirty), 'a tap counts it');
    while (!(s = await b.state()).done && n++ < 14) { await b.cut(0, 'v', s.left); await b.wait(230); } must(s.done && s.i === 10, 'both slips came back once: ' + s.i); await b.wait(3600); await b.ready(); must((await b.state()).kind === 'table', 'then the next table'); return '10 guests and the Boss';
  }),

  mouthful: run({ w: 390, h: 844, touch: true }, 'mute=1&party=9&course=2&known=3&seed=7', async (b, p) => {   // a tap in the middle of a mouthful: the next plate must still say the next number
    for (const gap of [60, 250, 400]) for (const who of ['pip', 'roll']) { await b.go('mute=1&party=9&course=2&known=3&seed=7'); await b.cut(0, 'v', (await b.state()).left); await b.wait(gap); if (who === 'pip') await b.pip(); else { const r = await b.path(0, 'v', 5); await b.tap(r[0] + 6, (r[1] + r[3]) / 2); }
      await b.wait(1300); const [plate, want] = await p.evaluate(() => [GU.guests.look(0).text, String(GU.game.X.asks[GU.game.X.i].n)]); must(plate === want, who + ' after ' + gap + ' ms: plate ' + plate + ', state ' + want); }
    return '6 taps';
  }),

  friends: run({ w: 390, h: 844, touch: true }, 'mute=1&party=9&known=3&seed=7', async (b, p) => {   // friends screen, sound button, the round arrow
    const mid = c => p.evaluate(c => { const r = document.querySelector(c).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, c); await b.tap(...await mid('.gu-pals')); await b.wait(800); must(await p.evaluate(() => GU.game.friendsOpen && GU.ui.isOpen), 'opens'); await b.tap(200, 200); await b.wait(500); await p.keyboard.press('Escape'); await b.wait(300); must(!await p.evaluate(() => GU.game.friendsOpen || GU.ui.isOpen), 'closes');
    const m = await p.evaluate(() => GU.game.sv.mute); await b.tap(...await mid('.gu-sound')); must(m !== await p.evaluate(() => GU.game.sv.mute), 'sound button');
    await b.go('mute=1&party=1&course=1&seed=2&speed=2'); await b.cut(0, 'h', 1); await b.wait(500); let s = await b.state(); const small = s.pieces.slice().sort((x, y) => x.w * x.h - y.w * y.h)[0]; await b.lick(0, small.id); await b.wait(500);
    for (let n = 0; n < 8 && !(s = await b.state()).done; n++) { if (s.hint.do === 'cut') await b.cut(s.hint.piece, s.hint.axis, s.hint.k); else await b.pip(); await b.wait(400); }
    const facts = () => p.evaluate(() => JSON.stringify([GU.game.sv.facts, GU.game.sv.course, GU.game.sv.cloth])); must(s.done, 'done with a lick'); await b.wait(900); await b.ready(); const f = await facts(); await b.tap(...await mid('.gu-again')); await b.wait(400); await b.ready(); s = await b.state(); must(s.id === '2b', 'the arrow brings it back'); await b.cut(0, s.hint.axis, s.hint.k); await b.wait(1400); await b.ready(); must(f === await facts() && (await b.state()).kind === 'roll', 'a replay moves nothing'); return 'friends, sound, again';
  }),

  keys: run({ w: 1180, h: 820, reduced: true }, 'mute=1&speed=2', async (b, p) => {   // all of party 1 without a finger, reduced motion on
    await p.evaluate(() => { window.slow = 1; window.moved = 0; const f = GU.scene.back; GU.scene.back = g => { const a = g.getTransform(); f(g); const c = g.getTransform(); moved = Math.max(moved, Math.abs(a.e - c.e) + Math.abs(a.f - c.f)); slow = Math.min(slow, GU.show.scale); }; }); const k = p.keyboard;
    for (let n = 0; n < 60; n++) {
      await b.ready(); const s = await b.state(); if (s.party === 1 && s.course === 1) { must(await p.evaluate(() => slow === 1 && !moved), 'reduced motion: no shake, no slow motion'); await k.press('f'); await b.wait(300); must(await p.evaluate(() => GU.game.friendsOpen), 'F'); await k.press('Escape'); await b.wait(100); await k.press('m'); must(await p.evaluate(() => GU.game.sv.mute), 'M'); await k.press('h'); await p.waitForURL('**/index.html'); return n + ' moves, still picture'; }
      if (s.kind === 'roll') { await k.press(String(s.left)); await k.press('Space'); await b.wait(160); continue; } if (s.hint.do === 'lick') { await k.press('1'); await b.wait(100); continue; }
      for (let i = 0; i < 14 && !await p.evaluate(id => GU.jelly._.chosen === id, s.hint.piece); i++) await k.press('Tab'); for (let i = 0; i < s.hint.k; i++) await k.press(s.hint.axis === 'v' ? 'ArrowRight' : 'ArrowDown'); await k.press('Enter'); await b.wait(60);
    } throw new Error('stuck ' + JSON.stringify(await b.state()));
  }),

  monkey: run({ w: 820, h: 900 }, 'fresh=1&mute=1&speed=5&seed=4&party=10', async (b, p) => {   // a restless child for 15 seconds
    let r = 4242, n = 0; const R = () => (r = r * 16807 % 2147483647) / 2147483647; await p.evaluate(() => { window.courses = 0; const f = GU.courseDone; GU.courseDone = (...a) => { courses++; return f(...a); }; });
    for (const t0 = Date.now(); Date.now() - t0 < 15000; n++) {
      const s = await b.state(), x = R(); if (s.done) { await b.wait(50); continue; }
      if (x < .3) { await p.mouse.move(R() * 820, R() * 900); await p.mouse.down(); for (let i = 0; i < 3; i++) await p.mouse.move(60 + R() * 700, 60 + R() * 760); await p.mouse.up(); if (await p.evaluate(() => GU.game.friendsOpen)) await p.keyboard.press('Escape'); if (!p.url().includes('gulp.html')) throw new Error('left the page'); }
      else if (x < .78) { if (s.kind === 'roll') await b.cut(0, 'v', R() < .7 ? s.left : 1 + Math.floor(R() * 9), 4, 1); else if (s.hint && s.hint.do === 'cut') await b.cut(s.hint.piece, s.hint.axis, s.hint.k, 4, 1).catch(() => {}); else await p.keyboard.press('z'); }
      else if (x < .95) await p.keyboard.press(['1', '2', '3', '4', 'r', 'Tab', 'c', 'ArrowLeft', 'ArrowUp', 'Space', 'Escape'][Math.floor(R() * 11)]); else await p.setViewportSize({ width: R() < .5 ? 820 : 1100, height: R() < .5 ? 900 : 700 });
      if (n % 15 === 14) { await b.wait(450); await b.agree(); }
    }
    const c = await p.evaluate(() => courses); must(c >= 6, 'only ' + c + ' courses'); return n + ' actions, ' + c + ' courses';
  }),

  offline: run({ w: 390, h: 844 }, 'mute=1', async (b, p) => {         // needs gulp in sw.js, which is another job
    const sw = await p.evaluate(() => fetch('sw.js').then(r => r.text())); if (!/gulp\/game\.js/.test(sw)) return 'SKIPPED: sw.js does not list gulp yet';
    await p.goto(BASE + 'index.html'); await p.evaluate(() => navigator.serviceWorker.ready); await b.go('mute=1'); await b.go('mute=1'); await b.ctx.setOffline(true); await p.goto(BASE + 'gulp.html'); await b.wait(1500); must(await p.evaluate(() => !!(GU.game.X && GU.game.L)), 'a jelly is on the table'); must(await p.evaluate(() => Promise.all(GU.WHO.map(w => new Promise(r => { const i = new Image(); i.onload = () => r(1); i.onerror = () => r(0); i.src = 'assets/snack-rally/racers/' + w + '.png'; }))).then(a => a.every(Boolean))), 'all heads show'); b.errors.length = 0; return 'opens, all heads';
  }),

  speed: run({ w: 820, h: 1180, touch: true, scale: 2 }, 'mute=1&party=11&course=0&known=4&seed=3', async (b, p) => {   // a 9 x 10 cloudy jelly, processor slowed 4 times
    if (ENGINE !== 'chromium') return 'SKIPPED: only Chromium can slow the processor'; await b.wait(800); const c = await b.ctx.newCDPSession(p); await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await p.evaluate(() => { window.ft = []; const r = window.requestAnimationFrame; window.requestAnimationFrame = f => r(t => { const a = performance.now(); f(t); ft.push(performance.now() - a); }); }); await b.wait(150); await p.evaluate(() => { ft.length = 0; });
    must(await p.evaluate(() => GU.game.X.look === 'cloudy'), 'cloudy'); await b.cut(0, 'h', 3, 30, 16); await b.wait(700); const q = await p.evaluate(() => { const s = ft.slice().sort((a, b) => a - b); return [.5, .9, .999].map(u => +s[Math.floor(s.length * u)].toFixed(1)).concat(s.length); }); must(q[0] < 4, 'middle frame ' + q[0] + ' ms'); return `${q[3]} frames: middle ${q[0]} ms, 90% under ${q[1]} ms, worst ${q[2]} ms`;
  })
};

(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(T), solo = names.filter(n => n === 'speed'), rest = names.filter(n => n !== 'speed'); let bad = 0; const t0 = Date.now();
  const one = async n => { const t = Date.now(); try { must(T[n], 'no such check'); const r = await T[n](); console.log('ok    ' + n.padEnd(13) + ((Date.now() - t) / 1000).toFixed(0).padStart(3) + ' s  ' + (r || '')); } catch (e) { bad++; console.log('FAIL  ' + n.padEnd(13) + ((Date.now() - t) / 1000).toFixed(0).padStart(3) + ' s  ' + e.message.split('\n')[0]); } };
  await Promise.all([0, 1, 2].map(async () => { while (rest.length) await one(rest.shift()); })); for (const n of solo) await one(n);
  console.log(bad ? bad + ' failed' : 'gulp plays: all good, ' + ((Date.now() - t0) / 1000).toFixed(0) + ' s'); process.exit(bad ? 1 : 0);
})();
