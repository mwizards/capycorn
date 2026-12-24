// show.js: turns the event lists from GU.rules into timed calls (section 6.4). Holds no rules and changes no state.
//   play(events, X, L, more) -> ms until the next course may slide in (0 when the table is not finished)
//        more = { grew: [{fact, stage}], cloth: next cloth or -1, look: 'clear'|'edge'|'cloudy' for the next Roll guest, slow: ms per strip for a hint count }
//   begin(X)            a new table: remember where every piece lies.  note(X): the same, just before a change
//   at(ms, fn, o)       call fn later. o.must = run it early rather than lose it when the child is faster than the show; o.bg = does not count as "something is moving"
//   flush()  clear()  step(dt)  busy()  scale (slow motion for jelly, guests and scene)  now
(function () {
  const GU = globalThis.GU, S = GU.show = { now: 0, scale: 1 }, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  let list = [], gen = 0, turn = 0, geo = new Map();                   // turn: which guest of the Roll is up. A mouthful of the one before may not write on his plate
  const eating = new Map();                                            // guest -> mouthfuls still going in: his plate and face belong to the feed
  const snd = (n, o) => GU.audio.play(n, o);
  const run = fn => { try { fn(); } catch (e) { console.error(e); } };

  S.at = (ms, fn, o) => { const t = { due: S.now + Math.max(0, ms), fn, must: !!(o && o.must), bg: !!(o && o.bg) }; list.push(t); return t; };
  S.off = t => { const i = list.indexOf(t); if (i >= 0) list.splice(i, 1); };
  S.clear = () => { list = []; gen++; turn++; S.scale = 1; eating.clear(); };
  S.flush = () => { for (let i = 0; i < list.length;) if (list[i].must) run(list.splice(i, 1)[0].fn); else i++; };
  S.busy = () => list.some(t => !t.bg);
  S.step = dt => {
    const end = S.now + dt;
    for (let guard = 0; guard < 500; guard++) {
      let b = null; for (const t of list) if (t.due <= end && (!b || t.due < b.due)) b = t;
      if (!b) break; list.splice(list.indexOf(b), 1); S.now = Math.max(S.now, b.due); run(b.fn);
    }
    S.now = end;
  };
  const calm = () => !!GU.reduced;                                     // reduced motion: no slow motion, no shaking
  const shake = px => { if (!calm()) GU.scene.shake(px); };

  // ---- where pieces lie. An eaten piece has already left the state, so the show keeps its own map
  const keep = p => geo.set(p.id, { x: p.x, y: p.y, w: p.w, h: p.h, d: p.d, gx: p.gx, gy: p.gy, dir: p.dir });
  S.note = X => (X.pieces || []).forEach(keep);                       // game.js calls this just before every change
  S.begin = X => { geo = new Map(); eating.clear(); S.note(X); };
  function cutGeo(e) {
    const p = geo.get(e.piece); if (!p) return; const v = e.axis === 'v', o = [1, .6][p.d] || .4, k = e.k;
    const half = (id, x, y, w, h, s) => geo.set(id, { x, y, w, h, d: p.d + 1, gx: p.gx + (v ? s * o : 0), gy: p.gy + (v ? 0 : s * o), dir: e.axis });
    half(e.a, p.x, p.y, v ? k : p.w, v ? p.h : k, -1); half(e.b, p.x + (v ? k : 0), p.y + (v ? 0 : k), v ? p.w - k : p.w, v ? p.h : p.h - k, 1); geo.delete(e.piece);
  }
  const mid = (L, id) => { const p = geo.get(id); if (!p) return null; const r = L.rect(p); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };

  // ---- plates and faces at rest, read from the state
  const text = (X, g) => g.fed ? String(g.n) : g.same && !g.bites && !X.guests.some(q => q.same && q.fed) ? '=' : String(g.want);
  const rest = g => g.fed ? 'full' : 'idle';
  S.plates = X => { if (X.kind === 'roll') return; X.guests.forEach((g, i) => { if (!eating.get(i)) GU.guests.plate(i, text(X, g), !g.fed && g.bites > 0); }); };
  S.faces = X => { if (X.kind === 'roll') return; X.guests.forEach((g, i) => { if (!eating.get(i)) { GU.guests.face(i, rest(g)); GU.guests.open(i, 0); } }); };
  const fly = () => GU.jelly.FLY || 190;                               // how long one strip is in the air
  const per = n => clamp(420 / n, 55, 90);

  // one mouthful. o: {t0 tongue leaves, ms per strip, part, base: what the plate has already counted, big}
  function feed(X, L, e, o) {
    const i = e.guest, my = gen, go = o.t0 + (o.held ? 0 : 60), end = go + fly() + (e.strips - 1) * o.ms + 160, live = () => my === gen, c = mid(L, e.piece), G = GU.guests, axis = (geo.get(e.piece) || {}).dir || 'v';
    eating.set(i, (eating.get(i) || 0) + 1);
    S.at(Math.min(40, o.t0), () => { G.face(i, 'lick'); G.open(i, .7); });
    S.at(o.t0, () => { G.open(i, 1); if (c && !o.held) { G.tongue(i, c.x, c.y); snd('thwip'); } });
    S.at(go, () => {
      const m = G.mouth(i);
      GU.jelly.eat(e.piece, { strips: e.strips, axis, x: m.x, y: m.y, ms: o.ms, guest: i, onStrip: k => { if (!live()) return; G.plate(i, String(o.base + k * e.len), false); snd('strip', { i: k, part: o.part || 0 }); }, onEnd: () => {} });
    }, { must: true });
    S.at(end - 160, () => { G.tongue(i, null); G.eat(i); snd('gulp', { who: o.who, size: o.big ? 2 : 1 }); });
    S.at(end - 40, () => { G.open(i, 0); }); S.at(end, () => { if (live()) eating.set(i, eating.get(i) - 1); });
    return end;
  }

  // ---- the end of a table: burp, hats, tablecloth
  function burp(at, e, who, more) {
    const G = GU.guests, n = e.burp;
    S.at(at, () => {
      const sing = who.filter((w, i) => !e.hum.includes(i)), hum = who.filter((w, i) => e.hum.includes(i)), heads = more.heads || who.length;
      for (let i = 0; i < heads; i++) { G.face(i, 'full'); if (e.hum.includes(i)) G.hum(i); else { G.open(i, n > 1 ? 1 : .8); G.burp(i, n); } }
      if (sing.length) snd('burp', { who: sing, size: n }); if (hum.length) snd('hum', { who: hum });
      if (n > 1) { G.hats('fly'); shake(n > 2 ? 14 : 8); } if (n > 2 && more.cloth >= 0) S.at(calm() ? 0 : 190, () => { GU.scene.cloth(more.cloth, calm() ? 'fade' : 'fly'); snd('whoosh'); }, { must: true });   // first the burp, then the wind it makes
    });
    S.at(at + [420, 600, 780][n - 1], () => { const heads = more.heads || who.length; for (let i = 0; i < heads; i++) G.open(i, 0); });
    S.at(at + [800, 1100, 1600][n - 1], () => {}, { bg: true });
    return at + [700, 900, 1000][n - 1];
  }

  const P = {};
  P.cut = (ev, X, L, more) => {
    const G = GU.guests, cut = ev[0], eats = ev.filter(e => e.t === 'eat'), dbl = ev.some(e => e.t === 'double'), miss = ev.find(e => e.t === 'miss' || e.t === 'setup'), done = ev.find(e => e.t === 'done');
    cutGeo(cut); GU.jelly.cut(cut, dbl); snd('slice'); let end = 0; const ends = {};
    if (dbl) {                                                           // the trick everybody chases: at least three times bigger than one feed
      eats.forEach(e => GU.jelly.flash(e.piece));                        // the halves spring apart with their totals on them, everything stands still for a moment, then it goes off
      if (!calm()) { let hold = true; S.at(130, () => { if (hold) S.scale = .02; }); S.at(300, () => { hold = false; S.scale = 1; }, { must: true }); }
      S.at(290, () => { GU.scene.word('DOUBLE!'); G.hats('jump'); shake(14); });
      const span = Math.max(...eats.map(e => (e.strips - 1) * per(e.strips)));
      eats.forEach((e, j) => { ends[e.guest] = end = feed(X, L, e, { t0: 340, ms: e.strips > 1 ? span / (e.strips - 1) : 0, part: j, base: X.guests[e.guest].n - e.total, who: X.guests[e.guest].who }); });
      S.at(end - 160, () => { snd('double'); shake(8); });
    } else eats.forEach(e => { ends[e.guest] = end = feed(X, L, e, { t0: 120, ms: per(e.strips), base: X.guests[e.guest].n - e.total, who: X.guests[e.guest].who }); });
    if (eats.length) settle(end, X); else if (miss) end = shown(X, L, miss, cut.axis);
    grown(ends, eats, X, L, more); if (done) return burp(end, done, X.guests.map(g => g.who), more); return 0;
  };
  // plates and faces back to what the state says. '=' plates turn to their number here
  function settle(t, X) { const my = gen; S.at(t, () => { if (my === gen) { S.plates(X); S.faces(X); } }); }
  // both pieces count themselves and show their true totals. Every mouth stays shut: only a set-up, a slice that feeds nobody and is right, gets an 'ooh!'
  function shown(X, L, e, axis) {
    const G = GU.guests, my = gen, up = X.guests.map((g, i) => i).filter(i => !X.guests[i].fed), n = e.pieces.map(id => { const g = geo.get(id); return axis === 'v' ? g.w : g.h; }), long = n[0] >= n[1] ? 0 : 1, end = 160 + 60 * Math.max(...n);
    const c = e.pieces.map(id => mid(L, id)).filter(Boolean), good = e.t === 'setup', look = i => { G.open(i, 0); G.face(i, 'look'); };
    if (c.length) G.gaze(c.reduce((s, q) => s + q.x, 0) / c.length, c.reduce((s, q) => s + q.y, 0) / c.length); S.at(90, () => up.forEach(look));
    S.at(160, () => e.pieces.forEach((id, j) => { if (geo.has(id) && X.pieces.some(p => p.id === id)) GU.jelly.count(id, axis, 60, k => { if (my === gen && j === long) snd('strip', { i: k }); }); }));
    const say = good ? 400 : end + 60;
    S.at(say, () => { if (my !== gen) return; snd(good ? 'ooh' : 'rumble'); up.forEach(i => { if (X.guests[i].fed) return; if (good) { G.open(i, .55); G.face(i, 'ooh'); } else { look(i); G.rumble(i); } }); });   // 6 and 6: not my number, says his tummy, and his plate hops so you look at it again
    S.at(Math.max(end, say) + (good ? 700 : 1150), () => up.forEach(i => { if (my === gen && !X.guests[i].fed) { G.face(i, 'idle'); G.open(i, 0); } }), { bg: true });
    S.at(end, () => {}); return end;
  }
  // a friend grew: he hops off that guest's plate into the corner once the last strip is down
  function grown(ends, eats, X, L, more) {
    (more.grew || []).slice(0, 2).forEach((q, j) => { const e = eats.find(z => z.fact === q.fact) || eats[0]; if (!e) return; const i = e.guest || 0, p = L.plates[i] || L.plates[0]; S.at(Math.max(300, (ends[i] || 300) - 120) + j * 140, () => { GU.scene.hop(q.fact, q.stage, p.x, p.y); snd('hatch', { stage: q.stage }); S.at(600, () => { if (GU.ui.bump) GU.ui.bump(q.fact, q.stage); }, { bg: true }); }, { bg: true }); });
  }

  P.nibble = (ev, X, L, more) => {
    const G = GU.guests, e = ev[0], eat = ev.find(z => z.t === 'eat'), done = ev.find(z => z.t === 'done'), g = X.guests[e.guest], ends = {}, my = gen;
    let end = ends[e.guest] = feed(X, L, e, { t0: more.held ? 0 : 120, held: more.held, ms: per(e.strips), base: 0, who: g.who });
    S.at(end, () => { if (my !== gen) return; G.plate(e.guest, String(e.left), true); G.chip(e.guest, e.total, e.left); });
    if (eat) end = ends[e.guest] = feed(X, L, eat, { t0: end + 260, ms: per(eat.strips), base: g.n - eat.total, who: g.who });
    settle(end + 10, X); grown(ends, eat ? [e, eat] : [e], X, L, more); return done ? burp(end + 10, done, X.guests.map(q => q.who), more) : 0;
  };
  P.refuse = (ev, X, L, more) => {
    const G = GU.guests, e = ev[0], g = X.guests[e.guest], my = gen, c = mid(L, e.piece), secret = text(X, g) === '=', back = () => { G.tongue(e.guest, null); G.open(e.guest, 0); GU.jelly.lean(e.piece, 0, 0, 0); snd('twang'); };
    if (e.why === 'big') {                                               // he tugs, it stretches, the cubes too many glow
      const m = G.mouth(e.guest); if (c && !more.held) G.tongue(e.guest, c.x, c.y); G.open(e.guest, 1); G.face(e.guest, 'no'); GU.jelly.lean(e.piece, m.x, m.y, .18); if (!secret) { GU.jelly.glow(e.piece, e.extra); G.chip(e.guest, g.want, e.extra); } snd('jiggle');   // a guest who only says '=' keeps his number to himself
      S.at(260, back, { must: true });
    } else { back(); G.face(e.guest, 'no'); G.plate(e.guest, text(X, g), true); snd('jiggle', { delay: 80 }); }
    S.at(900, () => { if (my === gen) G.face(e.guest, rest(g)); }, { bg: true }); return 0;
  };
  P.undo = (ev, X, L) => {                                               // whatever was still going on is off: the last slice heals
    list = list.filter(t => t.bg && !t.must); gen++; S.scale = 1; eating.clear(); const G = GU.guests, hic = ev[0].hic, my = gen; S.begin(X);
    X.guests.forEach((g, i) => { G.tongue(i, null); G.open(i, 0); if (!hic.includes(i)) G.face(i, rest(g)); }); GU.scene.pip('bounce');
    S.at(240, () => { snd('thump'); shake(6); GU.jelly.sync(X); snd('heal', { delay: 20 }); S.plates(X); }, { must: true });
    hic.forEach((i, j) => S.at(250 + j * 90, () => { G.face(i, 'hic'); G.open(i, .5); snd('hic', { who: X.guests[i].who }); }));
    S.at(480 + (hic.length > 1 ? 90 : 0), () => { if (my === gen) S.faces(X); }); return 0;
  };
  P.bounce = () => { GU.scene.pip('bounce'); S.at(240, () => { snd('thump'); shake(3); }); return 0; };
  P.count = (ev, X, L, more) => {
    const e = ev[0], my = gen, ms = more.slow || 150, tok = S.counting = {};
    GU.jelly.count(e.piece === undefined ? 0 : e.piece, e.axis, ms, k => { if (my === gen && S.counting === tok) snd('strip', { i: k }); });
    S.at(ms * e.strips + 200, () => {}); return 0;
  };

  // ---- the Roll. Guest 0 is up, guest 1 waits
  P.chop = (ev, X, L, more) => {
    const G = GU.guests, J = GU.jelly, e = ev[0], a = X.asks[e.ask], feast = ev.find(z => z.t === 'feast'), done = ev.find(z => z.t === 'done'), ms = clamp(420 / e.strips, 45, 80), my = ++gen, mine = turn, live = () => my === gen && mine === turn, m = G.mouth(0), full = e.res !== 'short';
    const base = a.n - (e.res === 'long' ? e.total - e.extra * e.len : e.total) - e.left, end = 60 + fly() + ms * (e.strips - 1) + 160, over = e.extra || 0;
    J.cut(e); snd('slice'); G.face(0, 'lick'); G.open(0, 1);
    S.at(60, () => J.eat(0, { strips: e.strips, axis: 'v', x: m.x, y: m.y, ms, guest: 0, onStrip: k => { if (!live()) return; G.plate(0, String(base + k * e.len), false); snd('strip', { i: k }); }, onEnd: () => {} }), { must: true });
    S.at(200, () => { J.roll(e.strips, 0); }, { must: true });
    S.at(end - 160, () => { if (!live()) return; G.eat(0); snd('gulp', { who: a.who }); });
    if (over) S.at(end - 60, () => { J.roll(0, over); snd('twang'); }, { must: true });
    S.at(end, () => {
      if (!live()) return; G.face(0, full ? 'full' : 'idle'); G.open(0, full ? 0 : .8);
      if (e.res === 'short') { G.plate(0, String(e.left), true); G.chip(0, a.n - e.left, e.left); } else { G.plate(0, String(a.n), false); if (over) G.chip(0, a.n, over * e.len); }
    });
    grown({ 0: end }, [{ guest: 0, fact: e.fact }], X, L, more); if (!full) return 0;
    const nxt = X.asks[X.i], after = X.asks[X.i + 1] || null, wait = end + (over ? 420 : 60);
    if (nxt) { S.at(wait, () => { turn++; G.next(nxt, after); if (more.look) J.look(more.look); snd('pop', { i: 0 }); }, { must: true }); S.at(wait + 220, () => {}); return 0; }
    // everyone is fed: the Boss swallows the last ten strips by himself and the whole table is sung
    const t = wait + 320, big = { who: 'boss', k: 10, n: feast.total }, who = [...new Set(X.asks.map(q => q.who))].slice(0, 4).concat('boss');
    S.at(wait, () => { G.next(big, null); snd('pop', { i: 2 }); shake(6); });
    S.at(t, () => { G.face(0, 'lick'); G.open(0, 1); const b = G.mouth(0); snd('thwip'); J.cut({ t: 'chop', strips: 10 }); J.eat(0, { strips: 10, axis: 'v', x: b.x, y: b.y, ms: 75, guest: 0, onStrip: k => { if (!live()) return; G.plate(0, String(k * feast.len), false); snd('strip', { i: k }); }, onEnd: () => {} }); });
    S.at(t + fly() + 675 + 160, () => { G.eat(0); G.open(0, 0); G.plate(0, String(feast.total), false); snd('gulp', { who: 'boss', size: 2 }); shake(10); });
    return burp(t + fly() + 675 + 420, done, who, Object.assign({}, more, { heads: 1 }));
  };

  S.play = (ev, X, L, more) => { if (!ev.length) return 0; if (ev[0].t !== 'bounce') S.flush(); const f = P[ev[0].t]; return f ? f(ev, X, L, more || {}) : 0; };
})();
