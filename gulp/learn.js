// learn.js: what this child knows, and what to bring back. No DOM.
(function () {
  const GU = globalThis.GU, L = GU.learn = {};
  L.PLACES = [
    ['2x2', '2x5', '5x5', '2x3', '2x4', '3x5', '4x5', '2x6', '5x6', '2x7', '5x7', '2x8', '5x8', '2x9', '5x9', '3x3', '3x4', '4x4'],
    ['3x6', '4x6', '3x7', '4x7', '3x8', '4x8', '3x9', '4x9', '6x6'],
    ['6x7', '6x8', '7x7', '6x9', '7x8', '7x9', '8x8', '8x9', '9x9']];
  L.ALL = [].concat(...L.PLACES);                                    // also the order of the friends on the shelf
  L.place = party => party < 12 ? party >> 2 : party % 3;            // which backdrop
  const upTo = party => Math.min(2, party >> 2);
  L.open = party => [].concat(...L.PLACES.slice(0, upTo(party) + 1)); // facts in play
  // s strength 0-4 | top = best ever, which is how big the friend is drawn | due = party when it should come back | up = party of its last change | d = day it reached 3
  L.get = (sv, f) => sv.facts[f] || { s: 0, top: 0, due: 0, up: -1, d: -1 };
  // how much of the jelly you can count: 'clear' every orange, 'edge' only the first row and column, 'cloudy' none
  L.look = (sv, s) => sv.party < 2 || s < 2 ? 'clear' : s === 2 || sv.party < 4 ? 'edge' : 'cloudy';
  L.rollLook = (sv, k, S) => { const f = GU.fact(k, S); return f ? L.look(sv, L.get(sv, f).s) : 'clear'; };
  const put = (sv, f, s, today) => {
    const r = Object.assign({}, L.get(sv, f)); if (s === 3 && r.s < 3) r.d = today;
    r.s = s; r.top = Math.max(r.top, s); r.up = sv.n; r.due = sv.n + [1, 1, 2, 4, 10][s]; sv.facts[f] = r;
  };
  // feed it the events of every cut, lick or chop; it returns the friends that GREW: [{fact, stage}]. Going down is never shown
  L.apply = (sv, evs, today) => {
    const out = [], note = f => { if (!sv.asked.includes(f)) sv.asked.push(f); }, set = (f, to) => { const top = L.get(sv, f).top; put(sv, f, to, today); if (to > top) out.push({ fact: f, stage: to }); };
    for (const e of evs) {
      if (e.t === 'proof') {                                         // found it unaided, first try
        note(e.fact); const r = L.get(sv, e.fact); if (r.up === sv.n && r.s) continue;               // one step per party
        const top = e.roll ? 4 : 3;                                  // tables lift to 3; only a clean chop, on a later day, lifts to 4
        if (r.s === 4 ? e.roll : r.s < top && !(r.s === 3 && r.d === today)) set(e.fact, r.s === 0 ? 2 : Math.min(4, r.s + 1));
      } else if (e.t === 'slip') { note(e.fact); const r = L.get(sv, e.fact); set(e.fact, Math.max(1, r.s - 1)); sv.facts[e.fact].due = sv.n; }
    }
    for (const e of evs) if ((e.t === 'eat' || e.t === 'nibble' || (e.t === 'chop' && e.res !== 'short')) && e.fact && L.get(sv, e.fact).s === 0) { set(e.fact, 1); sv.facts[e.fact].up = -1; }
    return out;
  };
  L.need = (sv, f) => { const r = L.get(sv, f); return (4 - r.s) + (r.s > 0 && r.due <= sv.n ? 3 : 0); };
  // one times table per roll: hardest facts in the middle, easy ones first and last
  L.roll = (sv, rng) => {
    if (sv.party === 0) return { S: 5, ks: [2, 4, 3, 5, 6] };
    const open = new Set(L.open(sv.party)), pool = sv.party < 4 ? [2, 5, 3, 4] : sv.party < 8 ? [3, 4, 6] : sv.party < 12 ? [6, 7, 8, 9] : [2, 3, 4, 5, 6, 7, 8, 9];
    let top = null;
    for (const S of pool) {
      const ks = [2, 3, 4, 5, 6, 7, 8, 9].filter(k => open.has(GU.fact(k, S))).map(k => [k, L.need(sv, GU.fact(k, S)) + rng() * .5]).sort((a, b) => b[1] - a[1]);
      const n = ks.slice(0, 4).reduce((a, k) => a + k[1], 0) - (S === sv.lastS ? 6 : 0);
      if (!top || n > top.n) top = { S, n, ks: ks.map(k => k[0]) };
    }
    const k = top.ks, z = k.length, order = z >= 8 ? [7, 0, 4, 1, 2, 5, 3, 6] : [z - 1, 0, 2, 1, 3 % z, 0, z - 1];
    return { S: top.S, ks: order.map(i => k[i]).filter((x, i, a) => i === 0 || x !== a[i - 1]) };
  };
  // the fact the next made-to-measure table should ask for
  L.want = (sv, rng) => { const all = L.open(sv.party), left = all.filter(f => !sv.asked.includes(f)); return (left.length ? left : all).map(f => [f, L.need(sv, f) - (L.get(sv, f).s > 2 ? 2.5 : 0) + rng()]).sort((a, b) => b[1] - a[1])[0][0]; };
  // how much of a table's jelly is see-through: decided by the weakest fact on its best path
  L.tableLook = (sv, spec) => {
    let ps = [{ id: 0, w: spec.w, h: spec.h }], o = [...spec.g], low = 9; if (spec.pre || spec.secret) return 'clear';
    while (ps.length) {
      const c = GU.solve.best(ps, o); if (!c) break; const p = ps.find(q => q.id === c.id), f = GU.solve.proves(c.fed); if (f) low = Math.min(low, L.get(sv, f).s);
      ps = ps.filter(q => q !== p);
      for (const s of [c.k, c.n - c.k]) { const i = o.indexOf(s * c.len); if (i >= 0) o.splice(i, 1); else ps.push(c.axis === 'v' ? { id: p.id * 2 + 1 + ps.length, w: s, h: c.len } : { id: p.id * 2 + 1 + ps.length, w: c.len, h: s }); }
    }
    return L.look(sv, low === 9 ? 0 : low);
  };
  // more guests after two big burps in a row, fewer after a messy table
  L.after = (sv, burp, misses) => {
    if (misses >= 3) { sv.ease = Math.max(0, sv.ease - 1); sv.run = 0; } else if (burp === 3) { if (++sv.run >= 2) { sv.ease = Math.min(2, sv.ease + 1); sv.run = 0; } } else sv.run = 0;
  };
  L.ready = sv => { const p = L.PLACES[upTo(sv.party)]; return p.filter(f => L.get(sv, f).s >= 2).length >= p.length * .6; };
})();
