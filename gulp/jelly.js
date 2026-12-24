// jelly.js: the wobbling jelly. It only draws and moves: it reads the state, it never changes it.
//
// All times in ms (step(dt) too), all positions in CSS px.
//   set(state, L, look)            new jelly slides in from the right. The SAME state object again = only a new layout (device turned), no slide
//   sync(state)                    after an undo: halves weld, eaten pieces pop out of the mouth that ate them
//   cut(ev)                        a 'cut' event splits a slab; a 'chop' event splits the bite off the Roll
//   eat(id, o)                     o = {strips, axis, x, y, ms, guest, onStrip(i), onEnd}. The first strip leaves at once and lands J.FLY ms later, the
//                                  others follow every `ms`. onStrip(i) runs when strip i LANDS, onEnd right after the last one. guest: his mouth is followed live, x and y are the fallback.
//                                  The end nearest the mouth goes first; on the Roll always the left end
//                                  On the Roll id is 0 and the bite is split off here when cut(ev) did not do it already
//   count(id, axis, ms, onStrip)   ms = time per strip. The total pops when the last one is lit
//   roll(advance, giveBack)        the rest moves `advance` strips up out of its box; giveBack strips fly out of the mouth and push in at the left end
//   cut(ev, true)                  the slice of a DOUBLE: the halves jump further apart.  flash(id)  writes that piece's total big on it until it is eaten
//   lean(id, x, y, amount)         amount = how much longer it gets, .18 = 18%. 0 lets go
//   extras: place(0|1|2, ms) colours   drawFly(g) strips in the air (call it after the plates; if never called, draw() does it)
//           busy() false = nothing moves except the idle breathing   relayout(L)
(function () {
  const GU = globalThis.GU = globalThis.GU || {}, J = GU.jelly = {}, TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
  const inOut = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) * (2 - 2 * t) / 2, back = t => 1 + 2.9 * Math.pow(t - 1, 3) + 1.9 * Math.pow(t - 1, 2);
  const FONT = 'px ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  const PALS = [['#ff9cc0', '#ff5f96', '#c93a70', '#5a1f3a'], ['#d3f58a', '#8fd444', '#4f9a2c', '#24511b'], ['#aebfff', '#6d7df0', '#4350b8', '#2b2560']]
    .map(p => p.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))));
  const STEP = 1 / 120, HOME = 105, LINK = 260, KEEP = .968, LAG = .37, PULL = 220, DAMP = 18, MAX = .35;   // the wobble, 6.4
  const FLY = J.FLY = 180, HEAL = 210, RW = 12;                        // RW: the Roll keeps two strips more than you see, so its box is never empty
  const still = globalThis.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  J.calm = null;                                                       // true / false forces reduced motion, null asks the device
  const calm = () => J.calm === null ? !!GU.reduced || still.matches : J.calm;

  let S = null, L = null, LOOK = 'clear', T = 0, acc = 0, split = false;
  let slabs = [], loose = [], jobs = [], fly = [], drops = [], flashes = [], log = [];   // loose = no longer in the state: being eaten or sliding away
  let wire = null, wireAge = 0, chosen = null, bite = null, belt = null, off = 0, box = null, sides = 0;
  let pal = null, palA = 0, palB = 0, palT = 1, palMs = 1, placed = false;

  // ---- colours
  const rgb = (c, a) => a === undefined ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  function mixPal() {
    const k = palT, [top, bot, rim, ink] = PALS[palB].map((c, i) => c.map((v, j) => lerp(PALS[palA][i][j], v, k)));
    const lite = top.map(v => lerp(v, 255, .45)), deep = bot.map((v, i) => lerp(v, rim[i], .45));
    pal = { lit: lerp([.42, .42, .72][palA], [.42, .42, .72][palB], k), mid: rgb(top.map((v, i) => (v + bot[i]) / 2)), top: rgb(top), bot: rgb(bot), rim: rgb(rim), ink: rgb(ink), lite: rgb(lite), deep: rgb(deep), dent: rgb(ink, .24), hole: rgb(rim, .75), hole2: rgb(rim, .4), hole0: rgb(rim, 0), shade: rgb(ink, .2), rimLite: rgb(rim.map((v, i) => lerp(v, top[i], .45))) };
  }
  J.place = (i, ms) => { placed = true; if (i === palB) return; palA = palB; palB = i; palMs = ms || 1; palT = ms ? 0 : 1; mixPal(); };
  mixPal();

  // ---- one orange, drawn once per size
  const art = new Map();
  function orange(c) {
    if (art.has(c)) return art.get(c);
    const r = c * .22, k = 3, d = Math.ceil(r * 2 + 6), cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = cv.height = d * k; g.scale(k, k); g.translate(d / 2, d / 2);
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = '#ff9d2e'; g.fill(); g.save(); g.clip();
    g.beginPath(); g.arc(-r * .25, -r * .3, r * 1.05, 0, TAU); g.rect(r * 3, -r * 3, -r * 6, r * 6); g.fillStyle = '#ee7c14'; g.fill('evenodd'); g.restore();
    g.beginPath(); g.ellipse(-r * .34, -r * .4, r * .36, r * .24, -.7, 0, TAU); g.fillStyle = '#ffd28a'; g.fill();
    g.beginPath(); g.arc(0, 0, r, 0, TAU); g.strokeStyle = '#a5480f'; g.lineWidth = Math.max(1.4, c * .035); g.stroke();
    if (c >= 38) { g.beginPath(); g.ellipse(r * .32, -r * .88, r * .36, r * .17, -.5, 0, TAU); g.fillStyle = '#7cc64b'; g.fill(); g.strokeStyle = '#3d7a26'; g.lineWidth = 1.1; g.stroke(); }
    const o = { cv, d }; if (art.size > 6) art.clear(); art.set(c, o); return o;
  }

  const known = new Map();                                             // where every piece of this table was cut, by id
  // ---- a slab: a grid of points that remember how far they are from home
  function slab(o) {
    const n = (o.w + 1) * (o.h + 1), F = () => new Float32Array(n), lv = level(LOOK);
    const s = { id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, dir: o.dir, d: o.d || 0, gx: o.gx || 0, gy: o.gy || 0, c: L.cell, st: o.w + 1,
      ox: F(), oy: F(), vx: F(), vy: F(), rx: F(), ry: F(), X: F(), Y: F(), px: 0, py: 0, pvx: 0, pvy: 0, tx: 0, ty: 0,
      i0: 0, i1: o.w, j0: 0, j1: o.h, cubes: lv[0], inner: lv[1], edge: lv[2], veil: lv[3], bare: false, age: 0, from: null, cr: [1, 1, 1, 1],
      sq: 0, sqv: 0, lx: 0, ly: 0, la: 0, lv: 0, lg: 0, glow: 0, glowT: 0, shiv: 0, lit: null, dim: null, seen: false, tot: 0, totAt: -1, flash: 0, tags: [], lab: 0, parts: null, wait: 0, leave: false };
    if (s.id >= 0) known.set(s.id, { id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, dir: s.dir, d: s.d, gx: s.gx, gy: s.gy }); aim(s); s.px = s.tx; s.py = s.ty; return s;
  }
  function aim(s) { const r = L.rect(s); s.tx = r.x; s.ty = r.y; if (s.roll) { const left = off || (belt ? belt.n - belt.out : 0); s.tx = L.jelly.x + left * L.cell + (left ? 9 : 0); s.ty = L.jelly.y; } }
  const level = n => n === 'cloudy' ? [0, 0, 0, 1] : n === 'edge' ? [1, 0, 1, 0] : [1, 1, 1, 0];
  const find = id => slabs.find(s => s.id === id) || null, piece = id => S && S.pieces ? S.pieces.find(p => p.id === id) : null;
  // points of a take their place from the points of b that sit (di, dj) further in
  function inherit(a, b, di, dj) {
    for (let j = 0; j <= a.h; j++) for (let i = 0; i <= a.w; i++) { const q = i + di, z = j + dj; if (q < 0 || z < 0 || q > b.w || z > b.h) continue; const m = j * a.st + i, n = z * b.st + q; a.ox[m] = b.ox[n]; a.oy[m] = b.oy[n]; a.vx[m] = b.vx[n]; a.vy[m] = b.vy[n]; }
    for (const k of ['cubes', 'inner', 'edge', 'veil', 'bare', 'sq', 'sqv']) a[k] = b[k]; a.dim = b.dim && Object.assign({}, b.dim, { u: b.dim.u - di, v: b.dim.v - dj }); if (a.dim && (a.dim.u < 0 || a.dim.v < 0 || a.dim.u > a.w || a.dim.v > a.h)) a.dim = null;
  }

  J.set = (state, layout, look) => {
    if (state === S && slabs.length) { if (look) J.look(look); J.relayout(layout); if (S.pieces && S.pieces.map(p => p.id).sort().join() !== slabs.map(s => s.id).sort().join()) { J.sync(); slabs.forEach(s => landParts(s)); } return; }
    const old = slabs.concat(loose.filter(s => s.leave)); S = state; L = layout; LOOK = look || state.look || 'clear'; off = 0; bite = null; wire = null; whole0 = null; chosen = null; jobs = []; belt = null; fly = []; log = []; loose = []; known.clear();
    if (!placed && GU.game && GU.game.sv && GU.learn) { palA = palB = GU.learn.place(GU.game.sv.party); palT = 1; mixPal(); }
    for (const s of old) if (!s.roll) { s.leave = true; s.lit = null; loose.push(s); }                                  // a jelly that was still there slides out to the left
    sides = 0;
    if (S.kind === 'roll') {
      const s = slab({ id: 0, x: 0, y: 0, w: RW, h: S.S, dir: 'v' }); s.roll = true; aim(s); s.py = s.ty; s.px = s.tx + 10.4 * L.cell; s.wait = calm() ? 0 : 230; slabs = [s];
      const b = boxAt(); box = Object.assign(b, { dx: Math.max(40, L.W - b.x + 40), dv: 0, goal: 0, turn: 0, jolt: 0 }); return;
    }
    if (box) box.goal = Math.max(40, L.W - box.x + 60);
    slabs = S.pieces.map(p => { const s = slab(p); s.seen = !!p.seen; s.totAt = p.d ? 700 : -1; s.px = s.tx + (calm() ? 30 : L.W - L.jelly.x + 60); s.pvx = calm() ? 0 : -500; return s; });
  };
  J.relayout = layout => {
    const k = layout.cell / L.cell; L = layout; if (S.kind === 'roll' && box) Object.assign(box, boxAt());
    for (const s of slabs.concat(loose)) { if (s.leave) continue; s.c = L.cell; for (const a of [s.ox, s.oy, s.vx, s.vy]) for (let i = 0; i < a.length; i++) a[i] *= k; aim(s); s.px = s.tx; s.py = s.ty; s.pvx = s.pvy = 0; s.wait = 0; }
    if (wire) J.wire(wire);
  };
  J.look = name => { LOOK = name; };

  // ---- the slice
  const drift = d => [1, .6][d] || .4;                                 // the same numbers as in rules.js
  function halve(s, axis, k, a, b, wide) {
    const v = axis === 'v', o = drift(s.d), W = v ? k : s.w, H = v ? s.h : k;
    const pa = piece(a), pb = piece(b);
    const A = slab(pa || { id: a, x: s.x, y: s.y, w: W, h: H, dir: axis, d: s.d + 1, gx: s.gx - (v ? o : 0), gy: s.gy - (v ? 0 : o) });
    const B = slab(pb || { id: b, x: s.x + (v ? k : 0), y: s.y + (v ? 0 : k), w: v ? s.w - k : s.w, h: v ? s.h : s.h - k, dir: axis, d: s.d + 1, gx: s.gx + (v ? o : 0), gy: s.gy + (v ? 0 : o) });
    for (const [q, di, dj] of [[A, 0, 0], [B, v ? k : 0, v ? 0 : k]]) {
      inherit(q, s, di, dj); q.dir = axis; q.px = s.px + di * s.c; q.py = s.py + dj * s.c; q.pvx = s.pvx; q.pvy = s.pvy; q.wait = s.wait; q.from = [di, dj];
      q.cr = s.cr.slice(); q.sq = 0; if (q === A) { q.cr[v ? 1 : 3] = 0; q.cr[2] = 0; } else { q.cr[0] = 0; q.cr[v ? 3 : 1] = 0; }       // new corners grow round, they do not jump
    }
    spring(A, B, axis, wide ? 1.7 : 1); splash(s, axis, k); return [A, B];
  }
  // the fresh edges jump apart, the first and last point a little more, so the slice opens like a mouth
  function spring(A, B, axis, power) {
    const v = axis === 'v', n = v ? A.h : A.w;
    for (let q = 0; q <= n; q++) for (let z = 0; z < 3; z++) {
      const push = 210 * power * [1, .6, .25][z] * (.45 + .75 * Math.sin(q / n * Math.PI) + .2 * Math.cos(q * 1.9)), side = Math.sin(q * 2.1) * 70 * power * [1, .5, .2][z];
      for (const [s, sign] of [[A, -1], [B, 1]]) { if (!s || z > (v ? s.w : s.h)) continue; const e = sign < 0 ? (v ? s.w : s.h) - z : z, m = v ? q * s.st + e : e * s.st + q; if (v) { s.vx[m] += sign * push; s.vy[m] += side; } else { s.vy[m] += sign * push; s.vx[m] += side; } }
    }
    for (const [s, sign] of [[A, -1], [B, 1]]) if (s) { if (v) s.pvx += sign * 150 * power; else s.pvy += sign * 150 * power; s.sqv += 1.5 * power; }
  }
  function splash(s, axis, k) {
    pose(s); const v = axis === 'v', n = v ? s.h : s.w, p0 = v ? at(s, k, 0) : at(s, 0, k), p1 = v ? at(s, k, n) : at(s, n, k); flashes.push({ x0: p0[0], y0: p0[1], x1: p1[0], y1: p1[1], t: 0 });
    if (calm()) return;
    for (let i = 0, m = 5 + n; i < m; i++) { const f = (i + Math.random()) / m, d = i % 2 ? 1 : -1, sp = 90 + Math.random() * 230; drops.push({ x: lerp(p0[0], p1[0], f), y: lerp(p0[1], p1[1], f), vx: v ? d * sp : (Math.random() - .5) * 220, vy: (v ? -60 : d * sp * .5) - Math.random() * 190, r: s.c * (.055 + Math.random() * .1), t: 0, life: 260 + Math.random() * 180 }); }
  }
  J.flash = id => { const s = find(id); if (s) s.flash = 1; };
  J.cut = (ev, wide) => {
    if (ev.t === 'chop') { if (S.kind === 'roll') { settleRoll(); chop(ev.strips); } return; }
    const s = find(ev.piece) || late(ev.piece); if (!s) return; if (wire && wire.piece === s.id) J.wire(null); landParts(s);
    const two = halve(s, ev.axis, ev.k, ev.a, ev.b, wide); slabs.splice(slabs.indexOf(s), 1, ...two); if (chosen === s.id) chosen = null;
    for (const q of two) q.totAt = 520;
  };

  // ---- eating: strips are sucked in like noodles
  J.eat = (id, o) => {
    let s;
    if (S && S.kind === 'roll' && !id) { settleRoll(!!bite); s = bite || chop(o.strips); bite = null; }
    else { s = find(id) || late(id); if (!s) { if (o.onEnd) o.onEnd(); return; } slabs.splice(slabs.indexOf(s), 1); loose.push(s); landParts(s); }
    if (!s) { if (o.onEnd) o.onEnd(); return; }
    if (wire && wire.piece === id && S.kind !== 'roll') J.wire(null); s.lit = null; s.lab = -1; s.glow = 0; s.flash = 0;
    const axis = o.axis || s.dir, v = axis === 'v', n = v ? s.w : s.h; let end = false;
    if (!s.bite) { const [mx, my] = mouthOf(o); end = v ? mx > s.px + s.w * s.c / 2 : my > s.py + s.h * s.c / 2; }
    s.lx = o.x; s.ly = o.y; s.lg = .06;
    if (!s.bite) log.push({ x: s.x, y: s.y, w: s.w, h: s.h, mx: o.x, my: o.y, guest: o.guest }); else log.push({ bite: true, mx: o.x, my: o.y, guest: o.guest });
    jobs.push({ s, axis, n, end, ms: o.ms || 70, t: 0, out: 0, home: 0, o }); if (s.bite) belt = null;
  };
  const mouthOf = o => { const G = GU.guests; if (typeof o.guest === 'number' && G && G.mouth) try { const m = G.mouth(o.guest); if (m) return [m.x, m.y]; } catch (e) {} return o.mx !== undefined ? [o.mx, o.my] : [o.x, o.y]; };
  function launch(job) {
    const s = job.s, v = job.axis === 'v', len = v ? s.h : s.w, k = job.end ? (v ? s.i1 : s.j1) - 1 : (v ? s.i0 : s.j0), P = new Float32Array((len + 1) * 4), [mx, my] = mouthOf(job.o); pose(s);
    for (let q = 0; q <= len; q++) for (let z = 0; z < 2; z++) { const m = v ? q * s.st + k + z : (k + z) * s.st + q; P[q * 4 + z * 2] = s.X[m]; P[q * 4 + z * 2 + 1] = s.Y[m]; }
    const d0 = Math.hypot(P[0] - mx, P[1] - my), d1 = Math.hypot(P[len * 4] - mx, P[len * 4 + 1] - my);
    fly.push({ P, len, head: d0 <= d1 ? 0 : 1, t: 0, dur: FLY, job, i: ++job.out, o: s.inner, e: s.edge, first: s.edge > .5 && k === 0, q: s.cubes, c: s.c });
    if (v) { if (job.end) s.i1--; else s.i0++; } else { if (job.end) s.j1--; else s.j0++; }
    if (job === belt) { s.tx -= s.c; aim(slabs[0]); }
    const e = v ? (job.end ? s.i1 : s.i0) : (job.end ? s.j1 : s.j0), L1 = Math.max(1, Math.hypot(mx - s.px, my - s.py)), ux = (mx - s.px) / L1, uy = (my - s.py) / L1;   // the edge it leaves behind is tugged along, then twangs back
    for (let q = 0; q <= len; q++) { const m = v ? q * s.st + e : e * s.st + q; s.vx[m] += ux * 130 + (job.end ? -1 : 1) * (v ? 90 : 0); s.vy[m] += uy * 130 + (job.end ? -1 : 1) * (v ? 0 : 90); }
  }

  // ---- count, wire and small gestures
  J.count = (id, axis, ms, onStrip) => {
    const s = find(id); if (!s) return; s.bare = true; s.dir = axis; s.tot = 0; s.totAt = -1; s.seen = false;
    s.lit = { axis, n: s.roll ? 10 : axis === 'v' ? s.w : s.h, len: axis === 'v' ? s.h : s.w, ms: ms || 90, t: 0, k: 0, cb: onStrip, end: 0 };
  };
  function light(s, k) {                                               // strip k hops
    const v = s.lit.axis === 'v', n = v ? s.h : s.w;
    for (let q = 0; q <= n; q++) for (let z = 0; z < 2; z++) { const m = v ? q * s.st + k + z : (k + z) * s.st + q; if (v) { s.vy[m] -= 105; s.vx[m] += (z ? 1 : -1) * 48; } else { s.vx[m] -= 85; s.vy[m] += (z ? 1 : -1) * 48; } }
  }
  J.wire = w => {
    const was = wire; if (was) { const s = find(was.piece); if (s) { s.rx.fill(0); s.ry.fill(0); } } wire = null; if (!w) return;
    const s = find(w.piece); if (!s || off) return; landParts(s); wire = w; if (!was || was.piece !== w.piece || was.axis !== w.axis) wireAge = 0;
    const v = w.axis === 'v', n = v ? s.h : s.w, across = v ? s.w : s.h, c = s.c, deep = w.armed ? 1 : .62, fresh = !was || was.k !== w.k || was.piece !== w.piece || was.axis !== w.axis || was.armed !== w.armed;
    for (let q = 0; q <= n; q++) for (let z = -2; z <= 2; z++) {
      const e = w.k + z; if (e < 0 || e > across) continue; const m = v ? q * s.st + e : e * s.st + q, near = [1, .42, .12][Math.abs(z)];
      const inward = (q === 0 ? 1 : q === n ? -1 : q === 1 ? .3 : q === n - 1 ? -.3 : 0) * .4 * deep * near * c, apart = Math.sign(z) * [0, .1, .05][Math.abs(z)] * deep * c;
      if (v) { s.ry[m] = inward; s.rx[m] = apart; } else { s.rx[m] = inward; s.ry[m] = apart; }
      if (fresh) { if (v) s.vx[m] += Math.sign(z) * 34; else s.vy[m] += Math.sign(z) * 34; }
    }
    if (fresh && w.armed && was && !was.armed) s.sqv += 1.1;
  };
  J.lean = (id, x, y, amount) => { const s = find(id); if (s) { if (amount) { s.lx = x; s.ly = y; } s.lg = amount || 0; } };
  J.glow = (id, cubes) => { const s = find(id); if (s) { s.glow = cubes || 0; s.glowT = 0; } };
  J.shiver = id => { const s = find(id); if (s) { s.shiv = 1; for (let i = 0; i < s.vx.length; i++) s.vx[i] += (i % 2 ? 1 : -1) * 60; } };
  J.select = id => { chosen = id; };
  // (fx, fy) = which way the finger moves; 0, 0 = a poke straight down, which dimples the jelly
  J.poke = (x, y, fx, fy) => {
    const f = Math.hypot(fx || 0, fy || 0), power = f ? Math.min(1, .3 + f / 9) : 1, ux = f ? fx / f : 0, uy = f ? fy / f : 0;
    for (const s of slabs) {
      const c = s.c; if (x < s.px - c || y < s.py - c || x > s.px + s.w * c + c || y > s.py + s.h * c + c) continue; let hit = 0;
      for (let j = 0, m = 0; j <= s.h; j++) for (let i = 0; i <= s.w; i++, m++) {
        const dx = s.px + i * c + s.ox[m] - x, dy = s.py + j * c + s.oy[m] - y, d = Math.hypot(dx, dy) / c, w = Math.exp(-d * d / 1.3) * power; if (w < .02) continue; hit = Math.max(hit, w);
        if (f) { s.vx[m] += ux * 240 * w; s.vy[m] += uy * 240 * w; } else { const q = Math.max(.25, d); s.vx[m] += dx / c / q * 560 * w; s.vy[m] += dy / c / q * 560 * w; }
      }
      if (!f) { s.sqv += hit * 2.2; if (x > s.px && y > s.py && x < s.px + s.w * c && y < s.py + s.h * c) s.dim = { u: (x - s.px) / c, v: (y - s.py) / c, t: 0 }; }
    }
  };

  // ---- the Roll
  const boxAt = () => { const c = L.cell, x = L.jelly.x + 10 * c, room = L.W - x; return { x, y: L.jelly.y - c * .42, w: room > c * 3.2 ? Math.min(room - (L.big ? 94 : 24), c * 3.6) : room + 30, h: S.S * c + c * .84 + L.rim, c }; };
  function chop(n) {
    const r = slabs[0]; if (!r) return null; J.wire(null); landParts(r); r.lit = null; r.tot = 0; r.totAt = -1; r.bare = false; r.dir = 'v';
    const A = slab({ id: -1, x: 0, y: 0, w: n, h: r.h, dir: 'v', d: 1 }); inherit(A, r, 0, 0); A.bite = true; A.lab = -1; A.px = r.px; A.py = r.py; A.tx = r.px - 10; A.ty = r.ty; A.cr = [1, 0, 0, 1]; A.pvx = r.pvx;
    splash(r, 'v', n); shift(r, n); off += n; aim(r); r.cr[0] = r.cr[3] = 0; spring(A, r, 'v', 1); loose.push(A); bite = A; return A;
  }
  function shift(r, n) {                                               // the Roll's points move n strips to the left inside the same grid
    const q = slab(r); inherit(q, r, n, 0); for (const k of ['ox', 'oy', 'vx', 'vy']) r[k].set(q[k]); r.px += n * r.c;
  }
  function settleRoll(keep) { if (off && !keep) { J.roll(off, 0); slabs[0].pvx = 0; const r = slabs[0]; r.px = r.tx; r.pvx = 0; landParts(r); } }   // the child was faster than the show
  J.roll = (advance, giveBack) => {
    const r = slabs[0]; if (!r || !r.roll) return; const g = giveBack || 0; landParts(r);
    if (off < advance) { shift(r, advance - off); off = advance; }
    if (bite) { loose = loose.filter(s => s !== bite); bite = null; }
    off = Math.max(0, off - advance - g); r.lit = null; r.tot = 0; r.bare = false; r.seen = false; if (box) box.jolt = advance ? 1 : .4; if (advance) r.pvx -= 260;
    if (g) {                                                           // too many: they come back out of his mouth and stick on again
      const e = log[log.length - 1], [mx, my] = e ? mouthOf(e) : mouth0(); shift(r, -g);
      r.parts = [{ i0: 0, i1: g, j0: 0, j1: r.h, mx, my }, { i0: g, i1: r.w, j0: 0, j1: r.h, dx: 0, dy: 0 }]; r.partT = 0; r.partMs = HEAL + 60;
    }
    belt = g ? null : jobs.find(j => j.s.bite) || null; if (belt) belt.s.tx -= belt.out * r.c; aim(r);
  };
  const mouth0 = () => mouthOf({ guest: 0, x: L.W / 2, y: (L.edge || L.H * .3) - 60 });

  // ---- undo: everything goes back to where it came from
  J.sync = state => {
    if (state) S = state; J.wire(null); if (S.kind === 'roll') return; const next = [];
    for (const p of S.pieces) {
      const had = find(p.id); if (had) { next.push(had); had.gx = p.gx; had.gy = p.gy; aim(had); if (p.seen && !had.lit) had.seen = true; continue; }
      next.push(weld(p, q => !S.pieces.some(z => z.id === q.id)));
    }
    slabs = next; if (chosen !== null && !find(chosen)) chosen = null;
  };
  const over = (q, p) => q.x < p.x + p.w && p.x < q.x + q.w && q.y < p.y + p.h && p.y < q.y + q.h;
  // build piece p out of the slabs that lie on it (use(q) says which may be taken) and, where nothing lies, out of the mouth that ate it
  function weld(p, use) {
    const s = slab(p), own = new Uint8Array(p.w * p.h), parts = [];
    const cover = (q, f) => {
      const a = Math.max(p.x, q.x) - p.x, b = Math.min(p.x + p.w, q.x + q.w) - p.x, c = Math.max(p.y, q.y) - p.y, d = Math.min(p.y + p.h, q.y + q.h) - p.y; if (a >= b || c >= d) return null;
      for (let y = c; y < d; y++) for (let x = a; x < b; x++) if (own[y * p.w + x]) return null; for (let y = c; y < d; y++) for (let x = a; x < b; x++) own[y * p.w + x] = 1;
      const t = Object.assign({ i0: a, i1: b, j0: c, j1: d }, f); parts.push(t); return t;
    };
    for (const q of slabs) if (use(q)) {
      const di = q.x - p.x, dj = q.y - p.y, t = cover(q, { dx: q.px - s.px - di * s.c, dy: q.py - s.py - dj * s.c }); if (!t) continue;
      for (let j = t.j0; j <= t.j1; j++) for (let i = t.i0; i <= t.i1; i++) { const a = j * s.st + i, b = (j - dj) * q.st + i - di; s.ox[a] = q.ox[b]; s.oy[a] = q.oy[b]; s.vx[a] = q.vx[b]; s.vy[a] = q.vy[b]; }
      for (const k of ['cubes', 'inner', 'edge', 'veil']) s[k] = q[k]; s.bare = s.bare || q.bare;
    }
    for (let i = log.length - 1; i >= 0; i--) if (!log[i].bite) { const [mx, my] = mouthOf(log[i]); if (cover(log[i], { mx, my })) log.splice(i, 1); }
    if (own.includes(0)) { const [mx, my] = mouth0(); let a = p.w, b = 0, c = p.h, d = 0; own.forEach((v, i) => { if (!v) { const x = i % p.w, y = (i / p.w) | 0; a = Math.min(a, x); b = Math.max(b, x + 1); c = Math.min(c, y); d = Math.max(d, y + 1); } }); parts.push({ i0: a, i1: b, j0: c, j1: d, mx, my }); }
    s.seen = !!p.seen; s.bare = s.bare && s.seen; s.parts = parts; s.partT = 0; s.partMs = HEAL; s.totAt = p.d ? 500 : -1; s.age = 400;
    jobs = jobs.filter(o => { const q = o.s, hit = over(q, p); if (hit) { loose = loose.filter(z => z !== q); fly = fly.filter(f => f.job !== o); } return !hit; });   // still being chewed: spat out, and nobody hears about it any more
    return s;
  }
  // the child sliced before the heal was drawn, so sync only saw the state after that slice: make the piece it was about after all
  function late(id) { const p = known.get(id); if (!p) return null; const s = weld(p, q => over(q, p)); slabs = slabs.filter(q => !over(q, p)); slabs.push(s); landParts(s); return s; }
  function landParts(s, ring) {                                        // the parts are one again: a wave runs out from every seam
    if (!s.parts) return; const ps = s.parts; s.parts = null; if (!ring) return;
    for (const p of ps) for (let j = p.j0; j <= p.j1; j++) for (let i = p.i0; i <= p.i1; i++) {
      const m = j * s.st + i, x = i === p.i0 && i > 0 ? 1 : i === p.i1 && i < s.w ? -1 : 0, y = j === p.j0 && j > 0 ? 1 : j === p.j1 && j < s.h ? -1 : 0;
      s.vx[m] += (i / s.w - .5) * 210 - x * 40; s.vy[m] += (j / s.h - .5) * 210 - y * 40 + Math.sin(i * 1.7 + j) * 40;
    }
    s.sqv += 2.6;
  }

  // ---- time
  J.step = dt => {
    if (!L) return; dt = Math.min(dt, 100); T += dt; wireAge += dt;
    if (palT < 1) { palT = Math.min(1, palT + dt / palMs); mixPal(); }
    acc += dt / 1000; while (acc >= STEP) { acc -= STEP; for (const s of slabs) wobble(s); for (const s of loose) wobble(s); if (box) boxStep(); }
    const f = Math.min(1, dt / 85), whole = S.kind !== 'roll' && S.pieces.length === 1 && slabs.length === 1 && !slabs[0].d && !slabs[0].parts;
    if (whole) whole0 = slabs[0]; else if (whole0 && !slabs.includes(whole0) && sides <= 0) whole0 = null;
    sides = clamp(sides + (S.kind === 'roll' || whole ? dt : -dt * 2) / 200, 0, 1);
    for (const s of slabs.concat(loose)) {
      const lv = level(s.bare ? 'clear' : LOOK); s.cubes += (lv[0] - s.cubes) * f; s.inner += (lv[1] - s.inner) * f; s.edge += (lv[2] - s.edge) * f; s.veil += (lv[3] - s.veil) * f; s.age += dt; for (let i = 0; i < 4; i++) s.cr[i] = Math.min(1, s.cr[i] + dt / 130);
      if (s.flash) s.flash += dt; if (s.wait > 0) s.wait -= dt; if (s.glow) { s.glowT += dt; if (s.glowT > 950) s.glow = 0; } if (s.dim && (s.dim.t += dt) > 420) s.dim = null; if (s.shiv) s.shiv = Math.max(0, s.shiv - dt / 340);
      if (s.parts) { s.partT += dt; if (s.partT >= s.partMs) landParts(s, true); }
      if (s.lab >= 0) { const live = S.kind !== 'roll' && !!piece(s.id); s.lab = clamp(s.lab + (live && s.age > 110 ? dt : -dt * 2) / 160, 0, 1); }
      const p = piece(s.id);                                           // the total: after its count, or by itself when nobody counts
      if (s.totAt > 0 && !s.lit) { s.totAt -= dt; if (s.totAt <= 0) { s.totAt = -1; if ((p && p.seen) || s.seen || (s.inner > .5 && LOOK === 'clear')) s.seen = true; } }
      s.tot = clamp(s.tot + (s.seen && !s.lit ? dt : s.lit && s.lit.end ? dt : -dt) / 260, 0, 1);
      const c = s.lit; if (c) {
        c.t += dt; while (s.lit === c && c.k < c.n && c.t >= c.k * c.ms) { light(s, c.k); c.k++; if (c.cb) c.cb(c.k); }
        if (s.lit === c && c.k === c.n) { if (!c.end && c.t >= c.n * c.ms + 60) { c.end = c.t; s.seen = true; s.sqv += 1.6; } if (c.end && c.t > c.end + (s.roll ? 1500 : 650)) { s.lit = null; if (s.roll) s.seen = false; } }
      }
    }
    for (const j of jobs.slice()) { j.t += dt; while (j.out < j.n && j.t >= j.out * j.ms && jobs.includes(j)) launch(j); if (j.out >= j.n) loose = loose.filter(s => s !== j.s); }
    for (const q of fly.slice()) { if (!fly.includes(q)) continue; q.t += dt; if (q.t >= q.dur) { fly.splice(fly.indexOf(q), 1); const j = q.job; j.home++; if (j.o.onStrip) j.o.onStrip(q.i); if (j.home >= j.n) { jobs = jobs.filter(z => z !== j); if (belt === j) belt = null; if (j.o.onEnd) j.o.onEnd(); } } }
    loose = loose.filter(s => !s.leave || s.px + s.w * s.c > -60);
    for (const d of drops) { d.t += dt; d.vy += 1.05 * dt; d.x += d.vx * dt / 1000; d.y += d.vy * dt / 1000; } drops = drops.filter(d => d.t < d.life);
    for (const d of flashes) d.t += dt; flashes = flashes.filter(d => d.t < 170);
  };
  function wobble(s) {
    if (s.wait > 0) return; const { w, h, st, ox, oy, vx, vy, rx, ry, c } = s, max = c * MAX, i0 = s.i0, i1 = s.i1, j0 = s.j0, j1 = s.j1;
    if (s.leave) { s.pvx -= 60; s.px += s.pvx * STEP; } else { s.pvx += (PULL * (s.tx - s.px) - DAMP * s.pvx) * STEP; s.pvy += (PULL * (s.ty - s.py) - DAMP * s.pvy) * STEP; s.px += s.pvx * STEP; s.py += s.pvy * STEP; }
    s.sqv += (-260 * s.sq - 9 * s.sqv) * STEP; s.sq = clamp(s.sq + s.sqv * STEP, -.16, .16); s.lv += (900 * (s.lg - s.la) - 30 * s.lv) * STEP; s.la += s.lv * STEP;
    // the far side of a moving slab lags more than the front, so it leans and stretches instead of only shifting
    const kx = HOME * LAG * c * Math.tanh(s.pvx / 420), ky = HOME * LAG * c * Math.tanh(s.pvy / 420);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const m = j * st + i, x = ox[m], y = oy[m]; let ax = 0, ay = 0;
      if (i > i0) { ax += ox[m - 1] - x; ay += oy[m - 1] - y; } if (i < i1) { ax += ox[m + 1] - x; ay += oy[m + 1] - y; } if (j > j0) { ax += ox[m - st] - x; ay += oy[m - st] - y; } if (j < j1) { ax += ox[m + st] - x; ay += oy[m + st] - y; }
      const held = rx[m] || ry[m] ? 430 : HOME, lag = 1.35 * (1 - j / h) - .45, sag = 1.3 * Math.sin(i / w * Math.PI) - .4;   // the top lags, the bottom sticks; the middle sags
      vx[m] = (vx[m] + (ax * LINK - held * (x - rx[m]) - lag * kx) * STEP) * KEEP; vy[m] = (vy[m] + (ay * LINK - held * (y - ry[m]) - sag * ky) * STEP) * KEEP;
    }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const m = j * st + i; let x = ox[m] + vx[m] * STEP, y = oy[m] + vy[m] * STEP; const d = Math.hypot(x, y); if (d > max) { x *= max / d; y *= max / d; vx[m] *= .6; vy[m] *= .6; } ox[m] = x; oy[m] = y; }
  }
  function boxStep() { const r = slabs[0]; box.dv += (200 * (box.goal - box.dx) - 22 * box.dv) * STEP; box.dx += box.dv * STEP; if (r && r.roll) box.turn -= r.pvx * STEP / (box.c * 1.1); box.jolt = Math.max(0, box.jolt - STEP * 3); if (box.goal && Math.abs(box.goal - box.dx) < 3) box = null; }
  let whole0 = null;                                                   // the last whole jelly: its side numbers fade where they stood
  J.busy = () => {
    if (jobs.length || fly.length || drops.length || flashes.length || wire || palT < 1 || (box && (box.jolt || Math.abs(box.dv) > 2)) || loose.length) return true;
    return slabs.some(s => s.lit || s.parts || s.glow || s.shiv || s.wait > 0 || s.age < 700 || (s.seen && s.tot < 1) || Math.abs(s.pvx) + Math.abs(s.pvy) > 2 || Math.abs(s.sqv) > .02 || Math.abs(s.lv) > .01 || s.vx.some(v => Math.abs(v) > 3) || s.vy.some(v => Math.abs(v) > 3));
  };

  // ---- where every point is on the screen right now
  function pose(s) {
    const { w, h, st, c, ox, oy, X, Y } = s, amp = calm() ? .4 : 1, br = calm() ? 0 : c * .016, cx = s.px + w * c / 2, by = s.py + h * c, sq = s.sq * amp, sh = s.shiv ? Math.sin(s.shiv * 26) * s.shiv * 5 * amp : 0;
    for (let j = 0, m = 0; j <= h; j++) for (let i = 0; i <= w; i++, m++) {
      const u = s.x + i, v = s.y + j, x = s.px + i * c + ox[m] * amp + br * Math.sin(T * .0021 + u * .8 + v * .5), y = s.py + j * c + oy[m] * amp + br * Math.sin(T * .0026 + u * .6 - v * .7);
      X[m] = s.roll ? x : cx + (x - cx) * (1 + sq * .5) + sh; Y[m] = by + (y - by) * (1 - sq);
    }
    if (Math.abs(s.la) > .0008) {                                       // pulled towards a mouth: the near side goes, the far side stays, the middle gets thinner
      const my = s.py + h * c / 2, dx = s.lx - cx, dy = s.ly - my, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, R = Math.abs(ux) * w * c / 2 + Math.abs(uy) * h * c / 2, go = s.la * 2 * R;
      for (let m = 0; m < X.length; m++) { const a = (X[m] - cx) * ux + (Y[m] - my) * uy, b = -(X[m] - cx) * uy + (Y[m] - my) * ux, k = clamp((a + R) / (2 * R), 0, 1), q = a + go * k * k, z = b * (1 - 1.7 * s.la * k); X[m] = cx + q * ux - z * uy; Y[m] = my + q * uy + z * ux; }
    }
  }
  const pt = [0, 0];
  function at(s, u, v, X, Y) {                                         // cell position -> screen, riding the wobble
    X = X || s.X; Y = Y || s.Y; const i = clamp(Math.floor(u), 0, s.w - 1), j = clamp(Math.floor(v), 0, s.h - 1), a = u - i, b = v - j, m = j * s.st + i, n = m + s.st;
    const f = Z => (Z[m] * (1 - a) + Z[m + 1] * a) * (1 - b) + (Z[n] * (1 - a) + Z[n + 1] * a) * b; return [f(X), f(Y)];
  }

  function on(s, u, v, X, Y) {                                         // a place on the whole table: also right outside the slab, so patterns run on across a cut
    u -= s.x; v -= s.y; const a = clamp(u, s.i0, s.i1), b = clamp(v, s.j0, s.j1), p = at(s, a, b, X, Y); return [p[0] + (u - a) * s.c, p[1] + (v - b) * s.c];
  }

  // ---- drawing
  // the rounded outline of cells i0..i1, j0..j1. drop pushes the lower edge down: that is the thick side of the jelly
  function outline(X, Y, st, i0, i1, j0, j1, rad, drop, cr) {
    const P = new Path2D(), side = [[], [], [], []];
    for (let i = i0; i <= i1; i++) { side[0].push(X[j0 * st + i], Y[j0 * st + i]); side[2].unshift(X[j1 * st + i], Y[j1 * st + i] + drop); }
    for (let j = j0; j <= j1; j++) { side[1].push(X[j * st + i1], Y[j * st + i1] + (j === j1 ? drop : 0)); side[3].unshift(X[j * st + i0], Y[j * st + i0] + (j === j1 ? drop : 0)); }
    const toward = (ax, ay, bx, by, r) => { const d = Math.hypot(bx - ax, by - ay) || 1, k = Math.min(.5, r / d); return [ax + (bx - ax) * k, ay + (by - ay) * k]; };
    for (let q = 0; q < 4; q++) {
      const a = side[q], n = a.length, s = toward(a[0], a[1], a[2], a[3], rad * cr[q] + .01), e = toward(a[n - 2], a[n - 1], a[n - 4], a[n - 3], rad * cr[(q + 1) % 4] + .01);
      if (!q) P.moveTo(s[0], s[1]); else P.quadraticCurveTo(a[0], a[1], s[0], s[1]);
      for (let i = 2; i < n - 2; i += 2) P.quadraticCurveTo(a[i], a[i + 1], i + 2 === n - 2 ? e[0] : (a[i] + a[i + 2]) / 2, i + 2 === n - 2 ? e[1] : (a[i + 1] + a[i + 3]) / 2);
      if (n === 4) P.lineTo(e[0], e[1]);
    }
    const a = side[0], s = toward(a[0], a[1], a[2], a[3], rad * cr[0] + .01); P.quadraticCurveTo(a[0], a[1], s[0], s[1]); P.closePath(); return P;
  }
  const sides0 = [1, 1, 1, 1];
  function body(g, s, X, Y, i0, i1, j0, j1, cr) {
    const c = s.c, st = s.st, rim = L.rim, rad = Math.min(16, c * .38), hull = outline(X, Y, st, i0, i1, j0, j1, rad, rim, cr), face = outline(X, Y, st, i0, i1, j0, j1, rad, 0, cr);
    const [x0, y0] = [X[j0 * st + i0], Y[j0 * st + i0]], y1 = Y[j1 * st + i1], q = clamp(c / 40, .8, 1.5); g.lineJoin = g.lineCap = 'round';
    g.save(); g.translate(0, rim * .55 + 4); g.fillStyle = pal.shade; g.fill(hull); g.restore();                         // shadow on the cloth
    g.lineWidth = 6 * Math.min(q, 1.25); g.strokeStyle = pal.ink; g.stroke(hull); g.fillStyle = pal.rim; g.fill(hull);
    g.save(); g.clip(hull); g.lineWidth = rim * .5; g.strokeStyle = pal.rimLite; g.globalAlpha = .6; g.translate(0, -rim * .06); g.stroke(hull); g.restore();   // light caught in the lower edge
    const gr = g.createLinearGradient(x0, y0, x0 + c * .8, Math.max(y1, y0 + 1)); gr.addColorStop(0, pal.top); gr.addColorStop(1, pal.bot); g.fillStyle = gr; g.fill(face);
    g.save(); g.clip(face);
    const TW = s.bite || s.roll ? 10 : S.w, TH = s.roll || s.bite ? s.h : S.h; g.fillStyle = 'rgba(255,255,255,.15)';   // a broad shine across the whole jelly
    for (const [a, b] of [[.16, .4], [.48, .56]]) { g.beginPath(); for (const [u, v] of [[a, -.1], [b, -.1], [b - .55, 1.1], [a - .55, 1.1]]) { const q = on(s, u * (TW + TH) * .62, v * TH, X, Y); g.lineTo(q[0], q[1]); } g.closePath(); g.fill(); }
    if (s.cubes > .02) {
      g.globalAlpha = s.cubes; const z = .8, five = (i, j) => i > 4 || j > 4;                        // five is a colour, not a line: a line would say 'cut here'
      for (const far of s.w > 5 || s.h > 5 ? [false, true] : [false]) {
      g.beginPath(); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        if (five(i, j) !== far) continue;
        const m = j * st + i, n = m + st, mx = (X[m] + X[m + 1] + X[n] + X[n + 1]) / 4, my = (Y[m] + Y[m + 1] + Y[n] + Y[n + 1]) / 4;
        const ax = mx + (X[m] - mx) * z, ay = my + (Y[m] - my) * z, bx = mx + (X[m + 1] - mx) * z, by = my + (Y[m + 1] - my) * z, dx = mx + (X[n + 1] - mx) * z, dy = my + (Y[n + 1] - my) * z, ex = mx + (X[n] - mx) * z, ey = my + (Y[n] - my) * z;
        g.moveTo(ax + (bx - ax) * .3, ay + (by - ay) * .3); g.lineTo(ax + (bx - ax) * .7, ay + (by - ay) * .7); g.quadraticCurveTo(bx, by, bx + (dx - bx) * .3, by + (dy - by) * .3); g.lineTo(bx + (dx - bx) * .7, by + (dy - by) * .7);
        g.quadraticCurveTo(dx, dy, dx + (ex - dx) * .3, dy + (ey - dy) * .3); g.lineTo(dx + (ex - dx) * .7, dy + (ey - dy) * .7); g.quadraticCurveTo(ex, ey, ex + (ax - ex) * .3, ey + (ay - ey) * .3); g.lineTo(ex + (ax - ex) * .7, ey + (ay - ey) * .7); g.quadraticCurveTo(ax, ay, ax + (bx - ax) * .3, ay + (by - ay) * .3);
      }
      g.fillStyle = far ? 'rgba(255,255,255,.52)' : 'rgba(255,255,255,.2)'; g.fill(); g.lineWidth = Math.max(1, c * .03); g.strokeStyle = 'rgba(255,255,255,.3)'; g.stroke();
      }
      g.globalAlpha = 1;
    }
    marks(g, s, X, Y, i0, i1, j0, j1); if (s.dim) dimple(g, s, X, Y);
    if (s.edge > .02) {
      const o = orange(c), k = o.d, grow = clamp(s.age / 240, 0, 1), M = g.getTransform(), veils = s.tags.filter(q => q.a > .05 && q.grow > .05).map(q => [q.x, q.y, width(g, q.t, q.size) / 2 + c * .2, q.size * .42 + c * .2, q.a * Math.min(1, q.grow)]);
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const rim0 = !i || !j; let a = rim0 ? s.edge : s.inner; if (rim0 && s.from && grow < 1 && i + s.from[0] && j + s.from[1]) a = Math.max(s.inner, s.edge * grow); if (a < .02) continue;
        const m = j * st + i, n = m + st; let mx = (X[m] + X[m + 1] + X[n] + X[n + 1]) / 4, my = (Y[m] + Y[m + 1] + Y[n] + Y[n + 1]) / 4;
        for (const q of veils) if (Math.abs(mx - q[0]) < q[2] && Math.abs(my - q[1]) < q[3]) a = Math.min(a, a * (1 - .65 * q[4]));   // an orange behind a number steps back
        g.globalAlpha = a; g.setTransform(M); g.transform((X[m + 1] + X[n + 1] - X[m] - X[n]) / 2 / c, (Y[m + 1] + Y[n + 1] - Y[m] - Y[n]) / 2 / c, (X[n] + X[n + 1] - X[m] - X[m + 1]) / 2 / c, (Y[n] + Y[n + 1] - Y[m] - Y[m + 1]) / 2 / c, mx, my); g.drawImage(o.cv, -k / 2, -k / 2, k, k);
      }
      g.setTransform(M); g.globalAlpha = 1;
    }
    if (s.veil > .02) {                                                // cloudy: milk and a few slow swirls
      g.globalAlpha = s.veil; g.fillStyle = 'rgba(255,255,255,.33)'; g.fill(face); g.lineWidth = c * .24; g.strokeStyle = 'rgba(255,255,255,.36)';
      for (let i = 0, n = Math.max(2, Math.round(TW * TH / 9)); i < n; i++) {
        const u = TW * ((i * .7549 + .24) % 1), v = TH * ((i * .5698 + .3) % 1), r = .55 + (i % 3) * .22; if (u < s.x + i0 - 1 || u > s.x + i1 + 1 || v < s.y + j0 - 1 || v > s.y + j1 + 1) continue; const sp = T * .00022 * (i % 2 ? 1 : -1) + i * 2;
        g.beginPath(); for (let a = 0; a <= 10; a++) { const q = a * .6, z = r * (1 - a / 14), p = on(s, u + Math.cos(q + sp) * z, v + Math.sin(q + sp) * z * .8, X, Y); g[a ? 'lineTo' : 'moveTo'](p[0], p[1]); } g.stroke();
      }
      g.globalAlpha = 1;
    }
    g.lineWidth = c * .13; g.strokeStyle = 'rgba(255,255,255,.34)'; g.stroke(face); g.restore();                        // light along the edge
    const a = at(s, i0 + .17, Math.min(j0 + .95, (j0 + j1) / 2), X, Y), b = at(s, i0 + .17, j0 + .17, X, Y), d = at(s, i0 + Math.min(.62, (i1 - i0) * .5), j0 + .17, X, Y); g.lineWidth = Math.max(3.5, c * .11); g.strokeStyle = 'rgba(255,255,255,.92)';
    g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(b[0], b[1], d[0], d[1]); g.stroke(); if (i1 - i0 > 1) { const e = at(s, i0 + .98, j0 + .17, X, Y); g.beginPath(); g.moveTo(e[0], e[1]); g.lineTo(e[0] + c * .04, e[1]); g.stroke(); }
    if (chosen === s.id && s === find(s.id)) { g.lineWidth = 5; g.strokeStyle = '#fff'; g.setLineDash([12, 9]); g.lineDashOffset = -T * .02; g.stroke(hull); g.setLineDash([]); }
  }
  function strip(g, s, X, Y, v, k, len) { const st = s.st; g.beginPath(); for (let q = 0; q <= len; q++) { const m = v ? q * st + k : k * st + q; g[q ? 'lineTo' : 'moveTo'](X[m], Y[m]); } for (let q = len; q >= 0; q--) { const m = v ? q * st + k + 1 : (k + 1) * st + q; g.lineTo(X[m], Y[m]); } g.closePath(); }
  function dimple(g, s, X, Y) {                                         // where the finger went in: a hollow, then a ring that runs out
    const d = s.dim, [x, y] = at(s, d.u, d.v, X, Y), c = s.c, a = Math.exp(-d.t / 120), k = d.t / 420, r = c * (.95 + .25 * Math.sin(d.t / 40) * a), q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, pal.hole); q.addColorStop(.5, pal.hole2); q.addColorStop(1, pal.hole0); g.globalAlpha = a; g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.lineWidth = c * .1; g.strokeStyle = '#fff'; g.globalAlpha = a * .8; g.beginPath(); g.arc(x, y, r * .82, .25, Math.PI - .5); g.stroke(); g.globalAlpha = (1 - k) * .3; g.lineWidth = c * .3 * (1 - k); g.beginPath(); g.arc(x, y, c * (.8 + 3.6 * k), 0, TAU); g.stroke(); g.globalAlpha = 1;
  }
  function marks(g, s, X, Y, i0, i1, j0, j1) {                         // lit strips, glowing cubes, the dent under the wire
    const c = s.lit; if (c) { const fade = c.end ? 1 - clamp((c.t - c.end - 150) / 420, 0, 1) : 1; for (let k = 0; k < c.k; k++) { const age = c.t - k * c.ms, a = (pal.lit + .45 * Math.exp(-age / 130) + (c.end ? .3 * Math.exp(-(c.t - c.end) / 160) : 0)) * fade; strip(g, s, X, Y, c.axis === 'v', k, c.len); g.fillStyle = `rgba(255,246,150,${a})`; g.fill(); } }
    if (s.glow) {
      const v = s.dir === 'v', n = s.w * s.h, a = Math.sin(clamp(s.glowT / 950, 0, 1) * Math.PI), z = .5 + .5 * Math.sin(s.glowT * .02); g.beginPath();
      for (let q = Math.max(0, n - s.glow); q < n; q++) { const i = v ? (q / s.h) | 0 : q % s.w, j = v ? q % s.h : (q / s.w) | 0, m = j * s.st + i, e = m + s.st; g.moveTo(X[m], Y[m]); g.lineTo(X[m + 1], Y[m + 1]); g.lineTo(X[e + 1], Y[e + 1]); g.lineTo(X[e], Y[e]); g.closePath(); }
      g.fillStyle = `rgba(255,240,90,${a * (.45 + .3 * z)})`; g.fill(); g.lineWidth = 4; g.strokeStyle = `rgba(255,255,255,${a})`; g.stroke();
    }
    if (wire && wire.piece === s.id) {
      const v = wire.axis === 'v', n = v ? s.h : s.w, a = Math.min(1, wireAge / 90); g.globalAlpha = a; g.lineCap = 'butt';
      for (const [w, col, o] of [[s.c * (wire.armed ? .5 : .34), pal.dent, 0], [s.c * .16, pal.dent, 0], [s.c * .06, 'rgba(255,255,255,.55)', s.c * (wire.armed ? .27 : .19)]]) { g.beginPath(); for (let q = 0; q <= n; q++) { const m = v ? q * s.st + wire.k : wire.k * s.st + q; g[q ? 'lineTo' : 'moveTo'](X[m] + (v ? o : 0), Y[m] + (v ? 0 : o)); } g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
      g.lineCap = 'round'; g.globalAlpha = 1;
    }
  }
  const PX = new Float32Array(200), PY = new Float32Array(200);
  function paint(g, s) {
    s.tags = []; if (s.i1 <= s.i0 || s.j1 <= s.j0) return; pose(s); s.tags = tags(g, s); if (!s.parts) return body(g, s, s.X, s.Y, s.i0, s.i1, s.j0, s.j1, s.cr);
    const t = clamp(s.partT / s.partMs, 0, 1), k = t * t * (2.2 - 1.2 * t), c = s.c;
    for (const p of s.parts.slice().sort((a, b) => (a.mx === undefined ? 0 : 1) - (b.mx === undefined ? 0 : 1) || a.j0 - b.j0)) {
      const x0 = s.px + p.i0 * c, y0 = s.py + p.j0 * c, w = (p.i1 - p.i0) * c, h = (p.j1 - p.j0) * c, born = p.mx !== undefined, z = born ? lerp(.12, 1, inOut(t)) : 1, e = inOut(t);
      const mx = born ? lerp(p.mx, x0 + w / 2, e) : 0, my = born ? lerp(p.my, y0 + h / 2, e) - Math.sin(t * Math.PI) * 36 : 0;
      for (let j = p.j0; j <= p.j1; j++) for (let i = p.i0; i <= p.i1; i++) { const m = j * s.st + i; if (born) { PX[m] = mx + (s.X[m] - x0 - w / 2) * z; PY[m] = my + (s.Y[m] - y0 - h / 2) * z; } else { PX[m] = s.X[m] + p.dx * (1 - k); PY[m] = s.Y[m] + p.dy * (1 - k); } }
      body(g, s, PX, PY, p.i0, p.i1, p.j0, p.j1, sides0);
    }
  }

  // ---- numbers
  function say(g, t, x, y, size, grow, a, fill) {
    if (a <= .01 || grow <= .01) return; g.save(); g.translate(x, y); g.scale(grow, grow); g.globalAlpha = a; g.font = '900 ' + size + FONT; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; g.lineWidth = size * .27; g.strokeStyle = pal.ink; const b = size * .355;
    g.strokeText(t, 0, b + size * .05); g.strokeText(t, 0, b); g.fillStyle = fill || '#fff'; g.fillText(t, 0, b); g.restore();
  }
  const wide = new Map(), width = (g, t, size) => { const k = t.length + t; let w = wide.get(k); if (!w) { g.save(); g.font = '900 100' + FONT; w = g.measureText(t).width / 100; g.restore(); if (wide.size > 400) wide.clear(); wide.set(k, w); } return w * size; };
  const ab = (a, b) => a + ' × ' + b;
  function half(g, s, u0, u1, v0, v1, n, len, inner) {                 // one side of the wire. inner = which way the wire is: 1 right, -1 left, 2 below, -2 above
    const t = len > 1 ? ab(n, len) : String(n), w = (u1 - u0) * s.c, h = (v1 - v0) * s.c, size = Math.min(L.big ? 44 : 34, h * .72, Math.max(20, (w + 10) / (width(g, t, 1) + .3))), tw = width(g, t, size) + size * .3; let [x, y] = at(s, (u0 + u1) / 2, (v0 + v1) / 2);
    if (inner === 1) x = Math.min(x, at(s, u1, (v0 + v1) / 2)[0] - 6 - tw / 2); if (inner === -1) x = Math.max(x, at(s, u0, (v0 + v1) / 2)[0] + 6 + tw / 2);
    return { t, x, y, size, grow: back(clamp(wireAge / 170, 0, 1)), a: 1 };
  }
  // what is written on this slab right now: [{t, x, y, size, grow, a, fill}]. No label is ever wider than its piece, so neighbours never run into each other
  function tags(g, s) {
    if (s.parts) return []; const big = L.big, sum = String(s.w * s.h), W = s.w * s.c, H = s.h * s.c, tot = s.tot > 0 ? back(s.tot) : 0;
    if (s.flash) { const [x, y] = at(s, s.w / 2, s.h / 2); return [{ t: sum, x, y, size: Math.min(big ? 84 : 60, H * .8, (W - 4) / (width(g, sum, 1) + .1)), grow: back(clamp(s.flash / 95, 0, 1)), a: 1, fill: '#fff27a' }]; }   // the totals of a DOUBLE, just before the tongues come
    if (wire && wire.piece === s.id) { const k = wire.k; if (s.roll) return [half(g, s, 0, k, 0, s.h, k, s.h, 1)]; return wire.axis === 'v' ? [half(g, s, 0, k, 0, s.h, k, s.h, 1), half(g, s, k, s.w, 0, s.h, s.w - k, s.h, -1)] : [half(g, s, 0, s.w, 0, k, k, s.w, 2), half(g, s, 0, s.w, k, s.h, s.h - k, s.w, -2)]; }
    if (s.lab < 0) return []; if (s.roll) { const [x, y] = at(s, 5, s.h / 2); return [{ t: String(10 * s.h), x, y, size: big ? 60 : 44, grow: tot, a: 1, fill: '#fff27a' }]; }
    const a = s.lab, [x, y] = at(s, s.w / 2, s.h / 2), c = s.lit, hush = c && !c.end ? 0 : 1; if (!s.d) return [{ t: sum, x, y, size: big ? 60 : 44, grow: tot, a }];   // uncut: the sides are written outside
    if (s.w * s.h === 1) return s.edge > .5 ? [] : [{ t: '1', x, y, size: s.c * .6, grow: 1, a }];                   // one cube: its orange is the 1
    if (s.w === 1 || s.h === 1) return [{ t: sum, x, y, size: Math.min(big ? 56 : 40, s.c * .74, (W - 6) / (width(g, sum, 1) + .2)), grow: 1 + .25 * Math.sin(clamp(s.tot, 0, 1) * Math.PI), a: a * hush }];   // one strip: how long it is IS the total
    const t = s.dir === 'v' ? ab(s.w, s.h) : ab(s.h, s.w), o = s.tot; let n = big ? 44 : 34, m = big ? 60 : 44;
    if (H < 64) { const full = t + ' = ' + sum, z = Math.min(24, H * .62, 24 * (W - 6) / width(g, full, 24)), w1 = width(g, t, z), w2 = width(g, full, z); return [{ t, x: x - (w2 - w1) / 2 * o, y, size: z, grow: 1, a: a * hush }].concat(tot ? { t: '= ' + sum, x: x + w1 / 2, y, size: z, grow: tot, a } : []); }
    const fit = Math.min(1, (W - 6) / (width(g, t, n) + n * .25), H / (n + m * 1.15)); n *= fit; m *= fit; return [{ t, x, y: y - m * .6 * o, size: n, grow: 1, a: a * hush }].concat(tot ? { t: sum, x, y: y + n * .58, size: m, grow: tot, a } : []);
  }
  function labels(g, s) {
    const c = s.lit; if (s.parts) return;
    if (c) {                                                           // the running total walks along the strips: 9, 18, 27
      const v = c.axis === 'v', fade = c.end ? 1 - clamp((c.t - c.end) / 260, 0, 1) : 1, slim = clamp(s.c * (v ? .5 : .56), 15, 30);
      for (let k = 0; k < c.k; k++) { const age = c.t - k * c.ms, last = k === c.k - 1 && !c.end, [x, y] = v ? at(s, k + .5, Math.min(.55, s.h / 2)) : at(s, Math.min(.65, s.w / 2), k + .5), t = String((k + 1) * c.len); say(g, t, x, y, Math.min(slim, (v ? s.c * 1.02 : 99) / Math.max(.5, width(g, t, 1))), last ? 1 + .45 * Math.min(1, age / 60) : 1 + .45 * Math.exp(-Math.max(0, age - c.ms) / 60), fade, last ? '#fff27a' : '#fff'); }
    }
    for (const q of s.tags || []) say(g, q.t, q.x, q.y, q.size, q.grow, q.a, q.fill);
  }
  function wireLine(g) {
    const s = wire && find(wire.piece); if (!s) return; const v = wire.axis === 'v', c = s.c, out = clamp(c * .42, 14, 24), k = wire.k, n = v ? s.h : s.w, bx = v ? s.px + k * c : 0, by = v ? 0 : s.py + k * c, shake = wire.armed && !calm() ? Math.sin(T * .05) * .9 : 0;
    const x0 = v ? bx + shake : s.px - out, y0 = v ? Math.max(12, s.py - out) : by + shake, x1 = v ? bx + shake : s.px + n * c + (s.roll ? 0 : out), y1 = v ? Math.min(L.H - 13, s.py + n * c + L.rim * .5 + out) : by + shake, q = L.big ? 1.35 : 1; g.lineCap = 'round';
    const line = () => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    if (wire.armed) { g.lineWidth = 9 * q; g.strokeStyle = pal.ink; line(); g.lineWidth = 4 * q; g.strokeStyle = '#fff'; line(); }
    else { g.setLineDash([.1, 12 * q]); g.lineWidth = 9 * q; g.strokeStyle = pal.ink; line(); g.lineWidth = 5 * q; g.strokeStyle = '#fff'; line(); g.setLineDash([]); }
    const r = (wire.armed ? 8.5 : 6) * q; for (const [x, y] of [[x0, y0], [x1, y1]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fillStyle = '#ffc94d'; g.fill(); g.lineWidth = 3; g.strokeStyle = pal.ink; g.stroke(); g.beginPath(); g.arc(x - r * .3, y - r * .3, r * .28, 0, TAU); g.fillStyle = '#fff'; g.fill(); }
  }
  function drawBox(g) {
    const b = box, c = b.c, x = b.x + b.dx, j = calm() ? 0 : Math.sin(b.jolt * 14) * b.jolt * 3, r = Math.min(18, c * .35), lip = clamp(c * .34, 12, 22), INK = '#5a3a22'; g.save(); g.translate(x + j, b.y);
    g.fillStyle = 'rgba(70,40,20,.2)'; rr(g, 2, 8, b.w, b.h, r); g.fill(); rr(g, 0, 0, b.w, b.h, r); g.lineWidth = 6; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke(); const gr = g.createLinearGradient(0, 0, 0, b.h); gr.addColorStop(0, '#e9b06c'); gr.addColorStop(1, '#c98343'); g.fillStyle = gr; g.fill();
    g.save(); g.clip(); const n = Math.max(3, Math.round(b.h / 62)); for (let i = 1; i < n; i++) { const y = b.h * i / n; g.lineWidth = 3; g.strokeStyle = '#8a5a2e'; g.beginPath(); g.moveTo(0, y); g.lineTo(b.w, y); g.stroke(); g.strokeStyle = 'rgba(255,235,200,.45)'; g.beginPath(); g.moveTo(0, y + 3); g.lineTo(b.w, y + 3); g.stroke(); }
    g.lineWidth = 2; g.strokeStyle = 'rgba(138,90,46,.5)'; for (let i = 0; i < n; i++) { const y = b.h * (i + .5) / n, q = lip + 14 + (i * 53) % Math.max(20, b.w - lip - 60); g.beginPath(); g.moveTo(q, y); g.quadraticCurveTo(q + 16, y - 5, q + 34, y + 1); g.stroke(); }
    g.fillStyle = 'rgba(255,240,210,.5)'; g.fillRect(0, 0, b.w, 5); g.fillStyle = '#7a4c26'; g.fillRect(0, 0, lip, b.h); g.fillStyle = '#a56a35'; g.fillRect(0, 0, lip * .62, b.h); g.fillStyle = 'rgba(255,235,200,.55)'; g.fillRect(2, 0, 3, b.h); g.restore();
    if (b.w > c * 2) {                                                 // a wheel that turns while the jelly comes out
      const cx = lip + (b.w - lip) / 2, cy = b.h / 2, R = Math.min(c * .95, (b.w - lip) * .36); g.translate(cx, cy); g.beginPath(); g.arc(0, 4, R + 4, 0, TAU); g.fillStyle = 'rgba(70,40,20,.3)'; g.fill(); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fillStyle = '#ff9d2e'; g.fill(); g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
      g.beginPath(); g.arc(0, 0, R * .8, 0, TAU); g.fillStyle = '#fff3d6'; g.fill(); g.rotate(b.turn); for (let i = 0; i < 8; i++) { g.rotate(TAU / 8); g.beginPath(); g.moveTo(R * .14, -R * .06); g.quadraticCurveTo(R * .3, -R * .27, R * .7, -R * .2); g.quadraticCurveTo(R * .78, 0, R * .7, R * .2); g.quadraticCurveTo(R * .3, R * .27, R * .14, R * .06); g.closePath(); g.fillStyle = '#ffb04a'; g.fill(); }
      g.beginPath(); g.arc(R * .52, 0, R * .17, 0, TAU); g.fillStyle = '#e8453c'; g.fill(); g.lineWidth = 3; g.stroke(); g.beginPath(); g.arc(0, 0, R * .13, 0, TAU); g.fillStyle = INK; g.fill();
    }
    g.restore();
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const NX = new Float32Array(24), NY = new Float32Array(24);
  function noodles(g) {                                                // one strip on its way in: its nearest end arrives first, the tail whips after it
    g.lineJoin = 'round';
    for (const f of fly) {
      const [mx, my] = mouthOf(f.job.o), n = f.len, A = [], B = [], t = f.t / f.dur, tail = .42, U = [];
      for (let q = 0; q <= n; q++) { const lag = (f.head ? 1 - q / n : q / n) * tail, u = clamp((t - lag) / (1 - tail), 0, 1), e = u * u * (1.6 - .6 * u); U.push(e); for (const [z, out] of [[0, A], [2, B]]) { const x = f.P[q * 4 + z], y = f.P[q * 4 + z + 1], cx = lerp(x, mx, .25), cy = Math.min(y, my) - 10 + (y - Math.min(y, my)) * .55, a = (1 - e) * (1 - e), b = 2 * e * (1 - e), d = e * e; out.push(a * x + b * cx + d * mx, a * y + b * cy + d * my); } }
      for (let q = 0; q <= n; q++) { NX[q * 2] = A[q * 2]; NY[q * 2] = A[q * 2 + 1]; NX[q * 2 + 1] = B[q * 2]; NY[q * 2 + 1] = B[q * 2 + 1]; }
      const rad = f.c * .32 * (1 - t), face = outline(NX, NY, 2, 0, 1, 0, n, rad, 0, sides0), thick = L.rim * (1 - t) * .8;
      g.save(); g.translate(0, thick); g.lineWidth = 6; g.strokeStyle = pal.ink; g.stroke(face); g.fillStyle = pal.rim; g.fill(face); g.restore();
      g.lineWidth = 6; g.strokeStyle = pal.ink; g.stroke(face); g.fillStyle = pal.rim; g.save(); g.translate(0, thick * .5); g.fill(face); g.restore(); g.fillStyle = pal.mid; g.fill(face); g.save(); g.clip(face); g.lineWidth = f.c * .13; g.strokeStyle = pal.lite; g.stroke(face); g.restore();
      if (f.q > .05) { g.globalAlpha = f.q * .34; g.fillStyle = '#fff'; g.beginPath(); for (let q = 0; q < n; q++) { const c = (a, b, P, Q) => { const k = q + a; return [lerp(P[k * 2], Q[k * 2], b), lerp(P[k * 2 + 1], Q[k * 2 + 1], b)]; }, [ax, ay] = c(0, .24, A, B), [bx, by] = c(0, .76, A, B), [dx, dy] = c(1, .76, A, B), [ex, ey] = c(1, .24, A, B), t = (a, b) => lerp(a, b, .18); g.moveTo(t(ax, ex), t(ay, ey)); g.lineTo(t(bx, dx), t(by, dy)); g.lineTo(t(dx, bx), t(dy, by)); g.lineTo(t(ex, ax), t(ey, ay)); g.closePath(); } g.fill(); g.globalAlpha = 1; }
      const o = orange(f.c); for (let q = 0; q < n; q++) { const a = f.first || !q ? f.e : f.o, z = o.d * (1 - (U[q] + U[q + 1]) / 2); if (a < .05 || z < 3) continue; g.globalAlpha = a; g.drawImage(o.cv, (A[q * 2] + A[q * 2 + 2] + B[q * 2] + B[q * 2 + 2]) / 4 - z / 2, (A[q * 2 + 1] + A[q * 2 + 3] + B[q * 2 + 1] + B[q * 2 + 3]) / 4 - z / 2, z, z); } g.globalAlpha = 1;
    }
  }
  let quiet = 0;                                                       // quiet: while there is a wire both halves already say 2 × 8, so the numbers outside go away
  J.drawFly = g => { split = true; if (!L) return; g.save(); noodles(g); g.restore(); };
  J.draw = g => {
    if (!L) return; g.save();
    const all = slabs.concat(loose).sort((a, b) => (a.py + a.h * a.c) - (b.py + b.h * b.c) || a.px - b.px);
    if (box) { g.save(); g.beginPath(); g.rect(-50, -50, box.x + box.dx + 14 + 50, L.H + 100); g.clip(); }                  // nothing of the Roll shows behind its box
    for (const s of all) paint(g, s); wireLine(g);
    if (box) { g.restore(); drawBox(g); }
    for (const f of flashes) { const k = 1 - f.t / 170; g.globalAlpha = k; g.lineCap = 'round'; g.lineWidth = 14 * k; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(f.x0, f.y0); g.lineTo(f.x1, f.y1); g.stroke(); }
    g.globalAlpha = 1; for (const d of drops) { const k = 1 - d.t / d.life; g.beginPath(); g.arc(d.x, d.y, Math.max(.5, d.r * Math.min(1, k * 2.5)), 0, TAU); g.lineWidth = 2.5; g.strokeStyle = pal.rim; g.stroke(); g.fillStyle = pal.top; g.fill(); }
    for (const s of all) labels(g, s);
    if (sides > 0 && S.kind !== 'secret') {                            // the two sides, outside the uncut jelly
      const s = S.kind === 'roll' ? slabs[0] : whole0, n = L.big ? 44 : 34, z = back(sides);
      if (s) {
        const cx = s.px + s.w * s.c / 2, cy = s.py + s.h * s.c / 2; quiet += (((wire && wire.piece === s.id) || (s.roll && (off || s.lit)) ? 1 : 0) - quiet) * .3; if (quiet > .97) quiet = 1; const a = sides * (1 - quiet);
        if (!s.roll) say(g, String(s.w), cx, s.py - (L.big ? 21 : 19), L.big ? 36 : 32, z * (1 - quiet * .4), a);
        say(g, String(s.h), s.roll ? Math.max(L.side ? 0 : n * (s.h > 9 ? .62 : .33) + 6, L.jelly.x - (L.big ? 30 : 22)) : s.px - (L.big ? 32 : 23), cy, n, z * (1 - quiet * .4), a);
      }
    }
    if (!split) noodles(g); g.restore();
  };
  J._ = { get slabs() { return slabs; }, get loose() { return loose; }, get fly() { return fly; }, get jobs() { return jobs; }, pose };   // for dev/stage.html and tests
})();
