// knife.js: turns a finger path into "this piece, this groove". Pure, so Node can test it.
(function () {
  const GU = globalThis.GU, K = GU.knife = {}, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const inside = (r, x, y, m) => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;
  // slabs = [{id, r:{x,y,w,h}, w, h}] in pixels and cells; only='v' on the Roll
  K.start = (slabs, x, y, t, cell, only) => { const p = slabs.find(q => inside(q.r, x, y, 0)); return { slabs, cell, only: only || null, x0: x, y0: y, x, y, t0: t, p: p || null, from: p ? 'in' : 'out', axis: null, wire: null, moved: 0 }; };
  K.move = (k, x, y, t) => {
    if (!k.p) {                                                    // still on the cloth: which piece does this step enter first?
      const d = Math.hypot(x - k.x, y - k.y), n = Math.max(1, Math.ceil(d / 5));
      for (let i = 1; i <= n && !k.p; i++) {
        const px = k.x + (x - k.x) * i / n, py = k.y + (y - k.y) * i / n, s = k.slabs.find(q => inside(q.r, px, py, 0));
        if (s) { k.p = s; const r = s.r, gx = Math.min(Math.abs(px - r.x), Math.abs(px - r.x - r.w)), gy = Math.min(Math.abs(py - r.y), Math.abs(py - r.y - r.h)); lock(k, k.only || (gy <= gx ? 'v' : 'h'), px, py, t); }
      }
    }
    k.moved = Math.max(k.moved, Math.hypot(x - k.x0, y - k.y0)); k.x = x; k.y = y;
    if (k.p && !k.axis && k.moved >= 12) lock(k, k.only || (Math.abs(x - k.x0) > Math.abs(y - k.y0) ? 'h' : 'v'), k.x0, k.y0, t);
    if (k.axis) track(k, x, y, t); return k.wire;
  };
  function lock(k, axis, x, y, t) { const v = axis === 'v', r = k.p.r; k.axis = axis; k.n = v ? k.p.w : k.p.h; k.len = v ? r.h : r.w; k.a0 = v ? r.y : r.x; k.b0 = v ? r.x : r.y; k.s0 = clamp((v ? y : x), k.a0, k.a0 + k.len); k.uIn = k.u = v ? x : y; k.t1 = t; }
  function track(k, x, y, t) {
    const v = k.axis === 'v', s = v ? y : x, u = v ? x : y; if (s >= k.a0 - 10 && s <= k.a0 + k.len + 10) k.u = u;
    const go = Math.abs(clamp(s, k.a0, k.a0 + k.len) - k.s0), need = Math.max(28, k.len * (k.only ? .25 : .35));
    const swift = t - k.t1 < 220 && go > k.len * .8, at = swift ? (k.uIn + k.u) / 2 : k.u;
    k.wire = k.n < 2 && !k.only ? null : { piece: k.p.id, axis: k.axis, k: clamp(Math.round((at - k.b0) / k.cell), 1, k.only ? 9 : k.n - 1), n: k.n, armed: go >= need };
  }
  // lift: null = nothing happened (a tap when moved < 12 and the piece is known)
  K.end = k => k.wire && k.wire.armed ? { t: 'cut', piece: k.wire.piece, axis: k.wire.axis, k: k.wire.k } : k.moved < 12 && k.p ? { t: 'tap', piece: k.p.id } : null;
})();
