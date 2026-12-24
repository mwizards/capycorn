// solve.js: what a table allows. No DOM.
(function () {
  const GU = globalThis.GU, S = GU.solve = {}, memo = new Map();
  const sum = o => o.reduce((s, x) => s + x, 0);
  const without = (o, x) => { const i = o.indexOf(x); return i < 0 ? null : o.slice(0, i).concat(o.slice(i + 1)); };
  // every way to take some wants that add up to t: [[taken, left], ...]
  function picks(o, t) {
    const out = [], seen = new Set();
    for (let m = 1; m < (1 << o.length); m++) {
      const L = [], R = []; o.forEach((x, i) => ((m >> i) & 1 ? L : R).push(x));
      if (sum(L) !== t) continue;
      const k = [...L].sort((x, y) => x - y).join(); if (!seen.has(k)) { seen.add(k); out.push([L, R]); }
    }
    return out;
  }
  // can one w x h piece be sliced into exactly one piece per want?
  S.can = (w, h, o) => {
    if (sum(o) !== w * h) return false; if (o.length === 1) return true;
    const a = Math.min(w, h), b = Math.max(w, h), key = a + 'x' + b + ':' + [...o].sort((x, y) => x - y);
    if (memo.has(key)) return memo.get(key);
    let r = false;
    for (const [n, l] of [[a, b], [b, a]]) for (let i = 1; i < n && !r; i++) for (const [L, R] of picks(o, i * l))
      if (R.length && S.can(i, l, L) && S.can(n - i, l, R)) { r = true; break; }
    memo.set(key, r); return r;
  };
  // can the pieces on the plate still feed every want in one bite each?
  S.ok = (ps, o) => !ps.length ? !o.length : picks(o, ps[0].w * ps[0].h).some(([L, R]) => S.can(ps[0].w, ps[0].h, L) && S.ok(ps.slice(1), R));
  // every possible cut: {id, axis, k, n, len, fed:[[strips,len]], good, rest, left}. good = the plate can still be finished
  S.cuts = (ps, o) => {
    const out = [];
    for (const p of ps) for (const axis of ['v', 'h']) {
      const n = axis === 'v' ? p.w : p.h, len = axis === 'v' ? p.h : p.w;
      for (let k = 1; k < n; k++) {
        let left = o, rest = ps.filter(q => q !== p); const fed = [];
        for (const s of [k, n - k]) { const q = without(left, s * len); if (q) { left = q; fed.push([s, len]); } else rest = rest.concat(axis === 'v' ? { w: s, h: len } : { w: len, h: s }); }
        out.push({ id: p.id, axis, k, n, len, fed, good: S.ok(rest, left), rest, left });
      }
    }
    return out;
  };
  // the cut a good player makes next, or null when the plate is a dead end
  S.best = (ps, o) => S.cuts(ps, o).filter(c => c.good).sort((x, y) => y.fed.length - x.fed.length || Math.min(x.k, x.n - x.k) - Math.min(y.k, y.n - y.k))[0] || null;
  // fair: whatever order the child feeds people in, it never ends in a dead end
  S.fair = (ps, o) => S.cuts(ps, o).every(c => !c.fed.length || (c.good && S.fair(c.rest, c.left)));
  // the fact a feeding cut proves is its SMALLER half; the other half may be a free leftover
  S.proves = fed => { if (!fed.length) return null; const f = [...fed].sort((x, y) => x[0] - y[0])[0]; return GU.fact(f[0], f[1]); };
  S.study = (w, h, o) => {
    const c = S.cuts([{ id: 0, w, h }], o), feed = c.filter(x => x.fed.length), good = feed.filter(x => x.good);
    return { ok: S.can(w, h, o), cuts: c.length, good: c.filter(x => x.good).length, feeds: feed.length, traps: feed.length - good.length, asks: [...new Set(good.map(x => S.proves(x.fed)))] };
  };
  // all fair tables whose ONLY way in is fact a x b
  S.tables = (a, b, guests, cap) => {
    const out = [], seen = new Set(), f = GU.fact(a, b);
    for (const [p, q] of [[a, b], [b, a]]) for (let N = p + 1; N <= 10; N++) {
      if (N * q > cap) break;
      const rest = (N - p) * q, sets = [];
      if (guests === 2) sets.push([rest]);
      if (guests === 3) for (let x = 4; x <= rest / 2; x++) sets.push([x, rest - x]);
      if (guests === 4) for (let x = 4; x <= rest / 3; x++) for (let y = x; y <= (rest - x) / 2; y++) sets.push([x, y, rest - x - y]);
      for (const s of sets) {
        const o = [p * q, ...s].sort((x, y) => x - y), key = Math.min(N, q) + 'x' + Math.max(N, q) + ':' + o;
        if (o[0] < 4 || seen.has(key)) continue; seen.add(key);
        if (!S.can(N, q, o)) continue;
        const t = S.study(N, q, o); if (t.traps === 0 && t.asks.length === 1 && t.asks[0] === f && S.fair([{ w: N, h: q }], o)) out.push({ w: Math.min(N, q), h: Math.max(N, q), g: o });
      }
    }
    return out;
  };
  S.make = (f, guests, cap, rng) => {
    const [a, b] = f.split('x').map(Number);
    for (const c of [cap, 100]) for (const n of [guests, 3, 2]) { const t = S.tables(a, b, n, c); if (t.length) return Object.assign({ id: 'a-' + f, star: f }, GU.pick(t, rng)); }
    return null;
  };
})();
