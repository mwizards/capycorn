// rules.js: tables and rolls. No DOM, no time, no pixels. Every function changes the state and returns events.
(function () {
  const GU = globalThis.GU, R = GU.rules = {}, area = p => p.w * p.h;
  R.area = area;
  R.strips = p => p.dir === 'v' ? [p.w, p.h] : [p.h, p.w];            // [how many strips, how long each one is]
  R.wants = T => T.guests.filter(g => !g.fed).map(g => g.want);
  R.dead = T => T.pieces.length > 0 && !GU.solve.ok(T.pieces, R.wants(T));
  // tall=true stands the long side up (phones held upright, 4:3 portrait)
  R.newTable = (spec, tall, who) => {
    const flip = tall ? spec.w > spec.h : spec.w < spec.h, w = flip ? spec.h : spec.w, h = flip ? spec.w : spec.h;
    const T = { kind: 'table', id: spec.id, demo: !!spec.demo, secret: !!spec.secret, w, h, nid: 1, pieces: [{ id: 0, x: 0, y: 0, w, h, dir: 'h', seen: false, d: 0, gx: 0, gy: 0 }],
      guests: spec.g.map((n, i) => ({ id: i, who: who[i], n, want: n, bites: 0, fed: false, same: !!spec.same })),
      hist: [], dirty: false, missRun: 0, misses: 0, undos: 0, done: false };
    for (const [i, axis, k] of spec.pre || []) split(T, T.pieces[i], flip ? (axis === 'v' ? 'h' : 'v') : axis, k);
    return T;
  };
  function split(T, p, axis, k) {
    const v = axis === 'v', o = [1, .6][p.d] || .4;                   // o: how far the halves drift apart, in gap units (drawing only)
    const half = (x, y, w, h, s) => ({ id: T.nid++, x, y, w, h, dir: axis, seen: false, d: p.d + 1, gx: p.gx + (v ? s * o : 0), gy: p.gy + (v ? 0 : s * o) });
    const A = half(p.x, p.y, v ? k : p.w, v ? p.h : k, -1), B = half(p.x + (v ? k : 0), p.y + (v ? 0 : k), v ? p.w - k : p.w, v ? p.h : p.h - k, 1);
    T.pieces.splice(T.pieces.indexOf(p), 1, A, B); return [A, B];
  }
  const remember = T => T.hist.push(JSON.stringify([T.pieces, T.guests]));
  function swallow(T, g, p, ev) {
    const [strips, len] = R.strips(p); T.pieces.splice(T.pieces.indexOf(p), 1); g.fed = true; g.want = 0;
    ev.push({ t: 'eat', guest: g.id, piece: p.id, strips, len, total: area(p), fact: GU.fact(strips, len) }); return [strips, len];
  }
  function finish(T, ev) {
    if (T.pieces.length) return; T.done = true; const hum = T.guests.filter(g => g.bites).map(g => g.id);
    ev.push({ t: 'done', burp: T.demo ? 3 : hum.length ? 1 : T.undos ? 2 : 3, hum: T.demo ? [] : hum });
  }
  R.cut = (T, id, axis, k) => {
    const p = T.pieces.find(q => q.id === id), n = p && (axis === 'v' ? p.w : p.h); if (T.done || !p || !(k >= 1 && k < n)) return [];
    remember(T); const two = split(T, p, axis, k), ev = [{ t: 'cut', piece: id, axis, k, a: two[0].id, b: two[1].id }], fed = [], who = [];
    for (const q of [...two].sort((x, y) => area(x) - area(y))) { const g = T.guests.find(z => !z.fed && z.want === area(q)); if (g) { fed.push(swallow(T, g, q, ev)); who.push(g.id); } }
    if (fed.length) {
      if (fed.length === 2) ev.push({ t: 'double', guests: who });
      const f = GU.solve.proves(fed); if (f && !T.dirty && !T.secret) ev.push({ t: 'proof', fact: f, roll: false });
      T.dirty = false; T.missRun = 0;
    } else {
      two.forEach(q => { q.seen = true; });                            // a slice that feeds nobody always shows its totals
      if (R.dead(T)) { T.dirty = true; T.missRun++; T.misses++; ev.push({ t: 'miss', pieces: two.map(q => q.id) }); } else ev.push({ t: 'setup', pieces: two.map(q => q.id) });
    }
    finish(T, ev); return ev;
  };
  // the guest pulls a piece in with his tongue. One bite each, then he waits for exactly the rest
  R.lick = (T, gid, pid) => {
    const g = T.guests[gid], p = T.pieces.find(q => q.id === pid); if (T.done || !g || !p || g.fed) return []; const a = area(p);
    if (a > g.want) { T.dirty = true; return [{ t: 'refuse', why: 'big', guest: gid, piece: pid, extra: a - g.want }]; }                  // the extra cubes glow: that is free help, like a count
    if (g.bites) return [{ t: 'refuse', why: 'waits', guest: gid, piece: pid, extra: 0 }];
    remember(T); const [strips, len] = R.strips(p); g.bites = 1; g.want -= a; T.pieces.splice(T.pieces.indexOf(p), 1);
    const ev = [{ t: 'nibble', guest: gid, piece: pid, strips, len, total: a, left: g.want, fact: GU.fact(strips, len) }];
    const q = T.pieces.find(z => area(z) === g.want); if (q) swallow(T, g, q, ev);
    T.dirty = false; T.missRun = 0; finish(T, ev); return ev;
  };
  R.undo = T => {
    if (T.done || !T.hist.length) return [{ t: 'bounce' }];
    const was = new Set(T.guests.filter(g => g.fed || g.bites).map(g => g.id)); [T.pieces, T.guests] = JSON.parse(T.hist.pop()); T.undos++; T.dirty = true;
    return [{ t: 'undo', hic: [...was].filter(i => !(T.guests[i].fed || T.guests[i].bites)) }];
  };
  // tap a piece: it counts itself up, strip by strip. The next tap counts the other way
  R.count = (T, id) => {
    const p = T.pieces.find(q => q.id === id); if (!p) return []; const [strips, len] = R.strips(p);
    p.seen = true; T.dirty = true; p.dir = p.dir === 'v' ? 'h' : 'v'; return [{ t: 'count', piece: id, strips, len, total: strips * len, axis: p.dir === 'v' ? 'h' : 'v' }];
  };
  R.hint = T => {
    if (T.done) return null; if (T.demo && !T.hist.length) return { do: 'lick', guest: 0, piece: T.pieces[0].id };
    if (R.dead(T)) return { do: 'undo' };
    const c = GU.solve.best(T.pieces, R.wants(T)); return c && { do: 'cut', piece: c.id, axis: c.axis, k: c.k, len: c.len, total: c.fed.length ? c.fed[0][0] * c.fed[0][1] : 0 };
  };
  // ---- the Secret Jelly: slice freely (4 pieces at most), then serve it to a friend. Pip undoes here too
  R.newSecret = (w, h) => ({ kind: 'secret', w, h, nid: 1, pieces: [{ id: 0, x: 0, y: 0, w, h, dir: 'h', seen: true, d: 0, gx: 0, gy: 0 }], guests: [], hist: [], undos: 0, done: false });
  R.carve = (M, id, axis, k) => {
    const p = M.pieces.find(q => q.id === id), n = p && (axis === 'v' ? p.w : p.h); if (!p || M.pieces.length > 3 || !(k >= 1 && k < n)) return [];
    remember(M); const two = split(M, p, axis, k); two.forEach(q => { q.seen = true; }); return [{ t: 'cut', piece: id, axis, k, a: two[0].id, b: two[1].id }];
  };
  R.serve = (M, rng) => M.pieces.length < 2 ? null : { id: 'secret', secret: true, w: M.w, h: M.h, g: M.pieces.map(area).map(v => [rng(), v]).sort((a, b) => a[0] - b[0]).map(x => x[1]) };
  // ---- the Roll: a long jelly S cells high, 10 strips in view, one guest at a time, one chop each (1-9).
  // When everyone is fed the Boss swallows the last 10 strips by himself: 'feast'
  R.newRoll = (S, ks, who) => ({ kind: 'roll', S, first: ks.length, asks: ks.map((k, i) => ({ who: who[i % who.length], k, n: k * S, left: k, bites: 0, missed: false, again: false })), i: 0, clean: 0, dirty: false, done: false });
  R.chop = (r, c) => {
    const a = r.asks[r.i]; if (r.done || !a || !(c >= 1 && c <= 9)) return []; const S = r.S, need = a.left, f = GU.fact(a.k, S), ev = [];
    const res = c === need ? (a.bites ? 'finish' : 'clean') : c < need ? 'short' : 'long';
    ev.push({ t: 'chop', ask: r.i, strips: c, len: S, total: c * S, res, left: c < need ? (need - c) * S : 0, extra: c > need ? c - need : 0, fact: f });
    if (res === 'clean' && !r.dirty) { r.clean++; if (f) ev.push({ t: 'proof', fact: f, roll: true }); }
    if ((res === 'short' || res === 'long') && !a.missed && !r.dirty) {
      a.missed = true; if (f) ev.push({ t: 'slip', fact: f });
      if (!a.again && r.asks.length < r.first + 2) r.asks.splice(Math.min(r.i + 3, r.asks.length), 0, { who: a.who, k: a.k, n: a.n, left: a.k, bites: 0, missed: false, again: true });
    }
    if (c < need) { a.left -= c; a.bites++; return ev; }
    r.dirty = false; r.i++;
    if (r.i === r.asks.length) { r.done = true; ev.push({ t: 'feast', strips: 10, len: S, total: 10 * S }, { t: 'done', burp: r.clean >= r.first ? 3 : r.clean * 2 >= r.first ? 2 : 1, hum: [] }); }
    return ev;
  };
  R.countRoll = r => { r.dirty = true; return [{ t: 'count', strips: 10, len: r.S, total: 10 * r.S, axis: 'v' }]; };
})();
