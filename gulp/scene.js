// scene.js: backdrop, table and cloth, Pip, words, ghost hand, sparkles, friends, shaking. Canvas 2D.
// Extras beyond the contract: layout(L), sparkle(x, y, n), confetti(x, y, n), corner {x, y} (where friends hop to), dancing() -> ms left, dance(null) stops.
// Shaking is applied by back() and taken off again by front(): everything drawn between them shakes along.
(function () {
  const GU = globalThis.GU = globalThis.GU || {}, S = GU.scene = {}, TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a), ease = t => t * t * (3 - 2 * t), back = t => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);
  const INK = '#4a1f2e', LINE = '#5a3a22', FONT = 'ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  const calmQ = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)'), calm = () => !!GU.reduced || !!(calmQ && calmQ.matches);
  S.CHECKS = ['#f6c9c9', '#ffd9a0', '#bfe3c8', '#b9dcf5', '#d9c8f5', '#ffc7dd'];
  const PALE = ['#fff7e6', '#f3fbe4', '#efe9ff'], BOLD = ['#ef8f8f', '#ffae3f', '#7cc98f', '#7dbdec', '#ae92ea', '#ff8fbb'];
  const SKY = [['#8fd6f2', '#d9f3e0'], ['#9fe3ee', '#e6f7d8'], ['#2b2560', '#6a5bb8']];
  const FILES = { tree: 'assets/orange-squad/prop-orange-tree.png', lantern: 'assets/orange-squad/prop-lantern.png', palace: 'assets/landmarks/snack-palace.png', pip: 'assets/moving-day/pip.png' }, pics = {};
  if (typeof Image !== 'undefined') for (const k in FILES) { const im = pics[k] = new Image(); im.decoding = 'async'; im.src = FILES[k]; }
  const ok = im => im && im.complete && im.naturalWidth;
  const ell = (g, x, y, a, b, r) => { g.beginPath(); g.ellipse(x, y, Math.max(.1, a), Math.max(.1, b), r || 0, 0, TAU); };

  let L = null, own = null, t = 0, dt0 = 16, pl = { a: 0, b: 0, u: 1, ms: 1 }, check = 0, fade = null, fly = null, sh = { v: 0, y: 0, x: 0, p: 0 }, off = [0, 0], words = [], ghost = null, bits = [], hops = [], waiting = [], party = null, pip = { mood: 'idle', t: 0, y: 0, vy: 0, sq: 0, sqV: 0, r: 0 }, rate = 1, rateT = 0;
  S.corner = null;
  S.layout = l => { own = l; };
  const cur = () => { L = own && !(GU.guests && GU.guests.L) ? own : (GU.game && GU.game.L) || (GU.guests && GU.guests.L) || own; return L; };
  const dprOf = g => clamp(g.getTransform ? Math.abs(g.getTransform().a) || 1 : 1, 1, 2);

  // ---------- commands
  S.place = (i, ms) => { i = clamp(i | 0, 0, 2); if (i === pl.b) return; pl = ms ? { a: pl.b, b: i, u: 0, ms } : { a: i, b: i, u: 1, ms: 1 }; };
  S.cloth = (i, how) => {
    i = ((i | 0) % 6 + 6) % 6; const was = check; if (i === was && !how) return; check = i; if (!how) { fade = fly = null; return; }
    if (how === 'fly' && !calm()) { fly = { c: was, t: 0, ms: 1150 }; for (let k = 0; k < 26; k++) if (cur()) dust(rnd(0, L.W), rnd((L.edge || 0) + 40, L.H), 1); } else fade = { c: was, t: 0, ms: 450 };
  };
  S.pip = mood => { if (mood === 'bounce') { pip.vy = -(L && L.big ? 620 : 520); pip.sqV = -4; pip.hop = 1; if (pip.mood !== 'dance') pip.mood = 'idle'; } else if (mood !== pip.mood) { pip.mood = mood; pip.t = 0; } };
  S.hitPip = (x, y) => { if (!cur()) return false; const p = L.pip, m = p.s < 60 ? 6 : 8; return x > p.x - m - 6 && x < p.x + p.s * .77 + m && y > p.y - p.s - m && y < p.y + m + 6; };
  S.word = text => { words = words.filter(w => w.t > 200); const big = /DOUBLE/i.test(text); words.push({ s: text, t: 0, big, ms: big ? 1080 : 1050 }); if (big && cur()) { const c = wordAt(); S.confetti(c.x, c.y, calm() ? 14 : 58); } };
  S.hand = h => { if (!h) { if (ghost && !ghost.out) ghost.out = 1; return; } ghost = { tap: h.tap || null, path: h.path || null, t: 0, out: 0 }; };
  S.shake = px => { if (calm()) return; sh.v = Math.min(18, Math.max(sh.v, px)); sh.p = 0; };
  S.slow = (f, ms) => { if (GU.show && GU.show.slow) return GU.show.slow(f, ms); if (!calm()) { rate = f; rateT = ms; } };
  S.rate = () => rate;
  S.hop = (fact, stage, x, y) => { const h = { f: fact, st: stage, x0: x, y0: y, t: 0 }; if (hops.length < 2) hops.push(h); else waiting.push(h); };
  S.dance = (facts, ms) => {
    if (!facts || !facts.length) { if (party && facts === null) { party.t = Math.max(party.t, party.ms); } return; } const u = facts.slice(0, 12); if (!cur()) return;
    party = { f: u, t: 0, ms: ms || 2500 }; pip.mood = 'dance'; pip.t = 0;
  };
  S.dancing = () => party ? Math.max(0, party.ms - party.t) : 0;
  S.dome = () => {};                                                 // no Secret Jelly in version one
  S.sparkle = (x, y, n, col) => { n = calm() ? Math.min(n || 6, 4) : n || 8; for (let k = 0; k < n; k++) { const a = rnd(0, TAU), v = rnd(40, 190); bits.push({ k: 'star', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, r: rnd(5, 11), a: rnd(0, 3), va: rnd(-4, 4), c: col || GU.pick(['#ffe067', '#fff', '#ffb3cf', '#ffd28a'], Math.random), t: 0, ms: rnd(420, 800) }); } };
  S.confetti = (x, y, n) => { for (let k = 0; k < (n || 40); k++) { const a = rnd(0, TAU), v = rnd(180, 720); bits.push({ k: k % 4 === 0 ? 'orange' : k % 7 === 1 ? 'star' : 'paper', x: x + Math.cos(a) * 30, y: y + Math.sin(a) * 14, vx: Math.cos(a) * v, vy: Math.sin(a) * v * .8 - 230, r: rnd(6, 12), a: rnd(0, 6), va: rnd(-11, 11), g: 900, c: GU.pick(['#ff5f96', '#ffe067', '#7cc4ff', '#8fd444', '#a79bff', '#ff9d2e'], Math.random), t: 0, ms: rnd(900, 1500) }); } };
  const dust = (x, y, n) => { for (let k = 0; k < n; k++) bits.push({ k: 'dust', x, y, vx: rnd(-60, 60), vy: rnd(-40, -5), r: rnd(5, 10), a: 0, va: 0, c: '#fff', t: 0, ms: rnd(300, 520) }); };
  const corner = () => S.corner || (q => ({ x: q.x + q.w / 2, y: q.y + q.h / 2 }))(L.btn.pals);

  S.step = dt => {
    dt = Math.min(dt, 60); dt0 = dt; t += dt; const h = dt / 1000; cur(); if (rateT > 0 && (rateT -= dt) <= 0) rate = 1;
    if (pl.u < 1) pl.u = Math.min(1, pl.u + dt / pl.ms); if (fade && (fade.t += dt) >= fade.ms) fade = null; if (fly && (fly.t += dt) >= fly.ms) fly = null;
    if (sh.v > .2) { sh.p += dt; const a = sh.v * Math.exp(-sh.p / 130); sh.y = -a * Math.cos(sh.p * .042); sh.x = a * .35 * Math.sin(sh.p * .055); if (a < .25) sh.v = sh.x = sh.y = 0; } else sh.x = sh.y = 0;
    for (const w of words) w.t += dt; words = words.filter(w => w.t < w.ms);
    if (ghost) { ghost.t += dt; if (ghost.out && (ghost.out += dt) > 220) ghost = null; else if (ghost.t > (ghost.tap ? 1350 : 1650)) ghost = null; }
    // Pip
    pip.t += dt; const n = Math.max(1, Math.ceil(dt / 9)); for (let k = 0; k < n; k++) { const e = h / n; pip.sqV += (-pip.sq * 420 - pip.sqV * 13) * e; pip.sq += pip.sqV * e; pip.sq = clamp(pip.sq, -.3, .3); if (pip.vy || pip.y < 0) { pip.vy += 3900 * e; pip.y += pip.vy * e; if (pip.y >= 0) { pip.y = 0; const hard = pip.vy > 200; pip.sqV += Math.min(5.5, pip.vy * .011); pip.vy = 0; if (hard && pip.hop && L) { pip.hop = 0; dust(L.pip.x + 4, L.pip.y - 2, 3); dust(L.pip.x + L.pip.s * .74, L.pip.y - 2, 3); } } } }
    if (pip.mood === 'dance' && !pip.y && !pip.vy && pip.t % 600 < dt) { pip.vy = -330; }
    if (pip.mood === 'fidget' && !pip.y && !pip.vy && pip.t % 1300 < dt) { pip.vy = -260; }
    if (party) { party.t += dt; if (party.t >= party.ms) { danceSpots().forEach((p, i) => hopsPush({ f: party.f[i], st: stageOf(party.f[i]), x0: p.x, y0: p.y, t: -i * 55, s0: p.s, all: 1 })); party = null; if (pip.mood === 'dance') pip.mood = 'idle'; } }
    for (const q of hops) { q.t += dt; if (q.t > 0 && !calm() && Math.random() < .35 && L) { const p = hopAt(q); bits.push({ k: 'star', x: p.x, y: p.y - 20, vx: rnd(-20, 20), vy: rnd(-10, 40), r: rnd(3, 7), a: 0, va: 3, c: '#ffe067', t: 0, ms: 380 }); } if (q.t >= 600 && L) { const c = corner(); S.sparkle(c.x, c.y, q.all ? 4 : 9); S.landed = t; } }
    hops = hops.filter(q => q.t < 600); while (waiting.length && hops.length < 2) hops.push(waiting.shift());
    for (const b of bits) { b.t += dt; b.vy += (b.g || 0) * h; b.vx *= 1 - 1.5 * h; if (!b.g) b.vy *= 1 - 1.5 * h; b.x += b.vx * h; b.y += b.vy * h; b.a += b.va * h; } bits = bits.filter(b => b.t < b.ms); if (bits.length > 170) bits = bits.slice(-170);
  };
  const hopsPush = q => hops.push(q), stageOf = f => { const sv = GU.game && GU.game.sv; return sv && GU.learn ? Math.max(1, GU.learn.get(sv, f).top) : 4; };

  // ---------- places. The still part is painted once; clouds, water, leaves and lights move on top
  const stills = {};
  function horizon() { return L.edge === null ? L.H : L.edge; }
  function still(i, dpr) {
    const W = L.W, H = horizon() + 16, key = i + ':' + W + ':' + H + ':' + dpr, had = stills[i]; if (had && had.key === key) return had.c;
    const c = document.createElement('canvas'), M = 20; c.width = Math.ceil((W + 2 * M) * dpr); c.height = Math.ceil((H + M) * dpr); const g = c.getContext('2d'); g.scale(dpr, dpr); g.translate(M, M); paintStill(g, i, W, H); stills[i] = { key, c }; return c;
  }
  function hill(g, W, H, y, amp, f, ph, col, line) { const p = () => { g.beginPath(); g.moveTo(-30, H + 5); for (let x = -30; x <= W + 30; x += 12) g.lineTo(x, y + Math.sin(x * f + ph) * amp + Math.sin(x * f * 2.3 + ph * 2) * amp * .3); g.lineTo(W + 30, H + 5); g.closePath(); }; p(); g.fillStyle = col; g.fill(); if (line) { g.lineWidth = 3; g.strokeStyle = line; g.stroke(); } }
  function paintStill(g, i, W, H) {
    const s = g.createLinearGradient(0, -20, 0, H); s.addColorStop(0, SKY[i][0]); s.addColorStop(1, SKY[i][1]); g.fillStyle = s; g.fillRect(-20, -20, W + 40, H + 40); const u = Math.min(H, 220);
    if (i === 0) {
      const q = g.createRadialGradient(W * .5, H - u * .5, 8, W * .5, H - u * .5, u * .95); q.addColorStop(0, 'rgba(255,250,214,.95)'); q.addColorStop(.35, 'rgba(255,246,205,.55)'); q.addColorStop(1, 'rgba(255,246,205,0)'); g.fillStyle = q; g.fillRect(-20, -20, W + 40, H + 40);
      const top = x => H - u * .40 + Math.sin(x * 6 / W + 1) * u * .07; hill(g, W, H, H - u * .40, u * .07, 6 / W, 1, '#b4e596', '#86c56a');
      for (let k = 0, n = Math.max(7, Math.round(W / 58)); k < n; k++) { const x = (k + .5 + .3 * Math.sin(k * 5)) * W / n, z = u * (.052 + .014 * Math.sin(k * 3)), y = top(x) + u * .06 + (k % 3) * u * .035; g.fillStyle = '#9a6a3c'; g.fillRect(x - 1.8, y, 3.6, z * 1.5); g.fillStyle = '#6cb650'; for (const [a, b, r] of [[-.55, .1, .72], [.55, .1, .72], [0, -.5, .85]]) { ell(g, x + a * z, y - z * .3 + b * z, r * z, r * z); g.fill(); } g.fillStyle = '#ff9d2e'; for (const [a, b] of [[-.5, 0], [.35, -.6], [.55, .25]]) { ell(g, x + a * z, y - z * .3 + b * z, z * .2, z * .2); g.fill(); } }
      hill(g, W, H, H - u * .17, u * .05, 9 / W, 3.4, '#86cf5f', '#5da63e');
    } else if (i === 1) {
      hill(g, W, H, H - u * .50, u * .06, 7 / W, .4, '#b8e6a0', '#86c274');
      if (ok(pics.palace)) { const z = clamp(u * .62, 70, 130), x = W * .5; g.globalAlpha = .92; g.drawImage(pics.palace, x - z / 2, H - u * .43 - z * .82, z, z); g.globalAlpha = 1; }
      const w = g.createLinearGradient(0, H - u * .42, 0, H); w.addColorStop(0, '#7fd3e6'); w.addColorStop(1, '#4db7d8'); g.fillStyle = w; g.fillRect(-20, H - u * .42, W + 40, u * .5); g.fillStyle = '#7ec46b'; g.fillRect(-20, H - u * .45, W + 40, 6); g.fillStyle = '#5da04e'; g.fillRect(-20, H - u * .45 + 6, W + 40, 2.5);
    } else {
      const m = [W * .5, H - u * .72, clamp(u * .15, 18, 34)]; for (const [k, a] of [[2.3, .10], [1.6, .16]]) { ell(g, m[0], m[1], m[2] * k, m[2] * k); g.fillStyle = `rgba(255,240,190,${a})`; g.fill(); } ell(g, m[0], m[1], m[2], m[2]); g.fillStyle = '#fff3c9'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#e8cf8a'; g.stroke(); g.fillStyle = 'rgba(226,197,120,.45)'; for (const [a, b, r] of [[-.35, -.2, .2], [.3, .25, .26], [.1, -.5, .13]]) { ell(g, m[0] + a * m[2], m[1] + b * m[2], r * m[2], r * m[2]); g.fill(); }
      hill(g, W, H, H - u * .33, u * .07, 6 / W, 2, '#51479e', '#3d3580'); hill(g, W, H, H - u * .15, u * .05, 9 / W, .8, '#3f3786', '#2f2868');
    }
  }
  const cloud = (g, x, y, z, a) => { g.globalAlpha = a; g.fillStyle = '#fff'; for (const [p, q, r] of [[-1.1, .15, .55], [-.35, -.2, .8], [.5, -.1, .7], [1.15, .2, .5]]) { ell(g, x + p * z, y + q * z, r * z, r * z * .8); g.fill(); } g.fillRect(x - 1.1 * z, y + .1 * z, 2.3 * z, .48 * z); g.globalAlpha = 1; };
  function live(g, i) {
    const W = L.W, H = horizon(), u = Math.min(H, 220), s = t / 1000, m = calm() ? .25 : 1;
    if (i < 2) for (let k = 0; k < Math.max(2, W / 420); k++) { const z = 15 + (k * 7) % 11, x = ((k * 293 + s * (5 + k % 3 * 2) * m) % (W + 160)) - 80, y = Math.max(16, H - u * (.86 - (k * 31 % 20) / 100)); cloud(g, x, y, z, .82); }
    if (i === 0 && ok(pics.tree)) {
      const z = clamp(u * .92, 100, 200), im = pics.tree, xs = W > 700 ? [[W * .055, 1.08], [W * .945, 1.0]] : [[-z * .02, .95], [W + z * .02, .9]];
      xs.forEach(([x, k], n) => { const w = z * k * .944, h = z * k; g.save(); g.translate(x, H + 8); g.rotate(Math.sin(s * .9 + n * 2) * .016 * m); g.scale(1 + Math.sin(s * 1.3 + n) * .008 * m, 1 - Math.sin(s * 1.3 + n) * .008 * m); g.drawImage(im, -w / 2, -h, w, h); g.restore(); });
      for (let k = 0; k < 3; k++) { const p = (s * .055 * m + k * .37) % 1, x = (k % 2 ? W * .93 : W * .06) + Math.sin(p * 14 + k) * 16 + p * 26 * (k % 2 ? -1 : 1), y = H - u * .75 + p * u * .85; g.save(); g.translate(x, y); g.rotate(Math.sin(p * 18 + k) * 1.1); ell(g, 0, 0, 5.5, 2.8); g.fillStyle = '#7cc043'; g.fill(); g.lineWidth = 1.4; g.strokeStyle = '#3f7a24'; g.stroke(); g.restore(); }
    } else if (i === 1) {
      const y0 = H - u * .39; g.lineCap = 'round'; for (let k = 0; k < Math.max(9, W / 70); k++) { const y = y0 + 4 + (k * 17 % Math.round(u * .34)), w = 9 + (k * 11 % 16), x = ((k * 131 + Math.sin(s * .8 + k) * 14 * m) % (W + 40)); g.strokeStyle = `rgba(255,255,255,${.38 + .28 * Math.sin(s * 1.6 + k * 1.7)})`; g.lineWidth = 2.6; g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y - 3, x + w, y); g.stroke(); }
      const lily = (x, y, z, fl) => { const b = Math.sin(s * 1.1 + x) * 1.2 * m; ell(g, x, y + b, z, z * .36); g.fillStyle = '#6cc25a'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#2f7a35'; g.stroke(); if (fl) for (const [c, r] of [['#ff9cc0', 6], ['#ffd84d', 2.5]]) { g.fillStyle = c; for (let a = 0; a < 5; a++) { ell(g, x + Math.cos(a * TAU / 5) * r * .62 * (r > 3 ? 1 : 0), y + b - z * .22 + Math.sin(a * TAU / 5) * r * .4 * (r > 3 ? 1 : 0), r * .55, r * .5); g.fill(); } } }; lily(W * .30, H - u * .22, 14, true); lily(W * .69, H - u * .30, 11, false);
      for (const [bx, d, n] of [[W * .0, 1, 6], [W * 1.0, -1, 6]]) for (let k = 0; k < n; k++) { const x = bx + d * (4 + k * 10), h = u * (.60 - (k * 13 % 7) * .035 - k * .03), sw = Math.sin(s * 1.2 + k * .8 + bx) * 5 * m; g.lineCap = 'round'; for (const [w, c] of [[6.5, '#2c6a34'], [3.2, k % 2 ? '#6cbf57' : '#4fa648']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); g.moveTo(x, H + 6); g.quadraticCurveTo(x, H - h * .5, x + sw, H - h); g.stroke(); } if (k % 2 === 0) { g.save(); g.translate(x + sw, H - h); g.rotate(sw * .02); g.lineWidth = 2.5; g.strokeStyle = '#4a2412'; g.beginPath(); g.moveTo(0, -18); g.lineTo(0, -9); g.stroke(); ell(g, 0, 0, 5, 12); g.fillStyle = '#a5632d'; g.fill(); g.stroke(); g.restore(); } }
    } else if (i === 2) {
      for (let k = 0; k < Math.max(16, W / 26); k++) { const x = (k * 137.5 + 31) % W, y = 8 + (k * 53.7) % Math.max(30, H - u * .45), a = .45 + .5 * Math.sin(s * (1 + k % 5 * .35) * m + k * 2), r = 1.2 + (k % 4) * .55; g.globalAlpha = clamp(a, .12, 1); g.fillStyle = k % 6 ? '#fff' : '#ffe9a8'; if (k % 5 === 0) star4(g, x, y, r * 3, 0); else ell(g, x, y, r, r); g.fill(); } g.globalAlpha = 1;
      if (ok(pics.lantern)) { const z = clamp(u * .78, 90, 170), im = pics.lantern, w = z * .74; [[W > 700 ? W * .035 : -z * .20, 1], [W > 700 ? W * .965 : W + z * .20, -1]].forEach(([x, d], n) => { const gx = x + d * w * .68, gy = H - z * .42, p = .8 + .12 * Math.sin(s * 2.1 + n * 2); const q = g.createRadialGradient(gx, gy, 4, gx, gy, z * .85); q.addColorStop(0, `rgba(255,196,96,${.55 * p})`); q.addColorStop(1, 'rgba(255,170,80,0)'); g.fillStyle = q; g.fillRect(gx - z, gy - z, 2 * z, 2 * z); g.save(); g.translate(x, H + 6); g.scale(d, 1); g.drawImage(im, 0, -z, w, z); g.restore(); }); }
      for (let k = 0; k < 7; k++) { const x = W * ((k * .163 + .08) % 1) + Math.sin(s * .5 * m + k * 2) * 24, y = H - u * (.16 + (k * .11 % .4)) + Math.cos(s * .7 * m + k) * 10, a = Math.max(0, Math.sin(s * 1.5 + k * 1.9)); g.globalAlpha = a * .35; ell(g, x, y, 7, 7); g.fillStyle = '#fff2a0'; g.fill(); g.globalAlpha = a; ell(g, x, y, 2.4, 2.4); g.fillStyle = '#fffbd0'; g.fill(); } g.globalAlpha = 1;
    }
  }
  S.back = g => {
    if (!cur()) return; off = [Math.round(sh.x), Math.round(sh.y * 2) / 2]; g.translate(off[0], off[1]); const d = dprOf(g), M = 20, H = horizon() + 16, one = (i, a) => { g.save(); g.globalAlpha = a; g.drawImage(still(i, d), -M, -M, L.W + 2 * M, H + M); if (a > .5) live(g, i); g.restore(); };
    if (pl.u < 1) { one(pl.a, 1); g.save(); one(pl.b, ease(pl.u)); g.restore(); } else one(pl.b, 1);
  };
  const star4 = (g, x, y, r, a) => { g.beginPath(); for (let k = 0; k < 8; k++) { const q = a + k * Math.PI / 4, z = k % 2 ? r * .34 : r; g[k ? 'lineTo' : 'moveTo'](x + Math.cos(q) * z, y + Math.sin(q) * z); } g.closePath(); };

  // ---------- the table
  function outline(g) {                                              // the shape of the cloth: a wide table, or a table with little balconies on a phone on its side
    g.beginPath(); if (L.edge !== null) { g.rect(-30, L.edge, L.W + 60, L.H - L.edge + 40); return; }
    const x0 = L.zone.x0 - 54, x1 = (L.zone.x1 >= L.W - 2 ? L.W + 40 : L.zone.x1 + 54), r = 16; g.roundRect ? g.roundRect(x0, 22, x1 - x0, L.H + 40, [22, 22, 0, 0]) : g.rect(x0, 22, x1 - x0, L.H + 40);
    for (const h of L.heads) { const l = h.x < L.W / 2, a = l ? h.x - 62 : x1 - 20, b = l ? x0 + 20 : h.x + 62; g.roundRect ? g.roundRect(a, h.y, b - a, 46, r) : g.rect(a, h.y, b - a, 46); }
  }
  const mix = (a, b, k) => '#' + [1, 3, 5].map(i => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), k)).toString(16).padStart(2, '0')).join('');
  function checks(g, pale, col, x0, y0, W, H) {
    const z = L.big ? 56 : 44; g.fillStyle = pale; g.fillRect(x0, y0, W, H); g.fillStyle = S.CHECKS[col]; g.globalAlpha *= .42; const a0 = Math.floor((x0 - (L.W / 2 - z / 2)) / z), b0 = 0;
    for (let k = a0; k * z + L.W / 2 - z / 2 < x0 + W; k++) if (k & 1) g.fillRect(k * z + L.W / 2 - z / 2, y0, z, H); for (let k = b0; y0 + k * z < y0 + H; k++) if (k & 1) g.fillRect(x0, y0 + k * z, W, z); g.globalAlpha /= .42;
  }
  const paleNow = () => pl.u < 1 ? mix(PALE[pl.a], PALE[pl.b], ease(pl.u)) : PALE[pl.b];
  function hem(g, x, y, w, col, up) {                                  // the band along the far edge: solid colour, stitches, a thick line
    const h = L.big ? 13 : 10; g.fillStyle = BOLD[col]; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(x, y, w, h * .32); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = 2; g.setLineDash([7, 6]); g.beginPath(); g.moveTo(x, y + h * .62); g.lineTo(x + w, y + h * .62); g.stroke(); g.setLineDash([]); g.fillStyle = 'rgba(90,40,50,.14)'; g.fillRect(x, y + h, w, 4);
  }
  S.table = g => {
    if (!L && !cur()) return; g.save(); const y = L.edge === null ? 0 : L.edge;
    if (L.edge === null) { g.save(); g.translate(0, 5); outline(g); g.fillStyle = 'rgba(50,20,50,.28)'; g.fill(); g.restore(); outline(g); g.lineWidth = 7; g.strokeStyle = LINE; g.stroke(); }
    g.save(); outline(g); g.clip(); const paint = c => { checks(g, paleNow(), c, -30, y, L.W + 60, L.H - y + 40); if (L.edge !== null) hem(g, -30, y, L.W + 60, c); }; paint(check); if (fade) { g.globalAlpha = 1 - ease(fade.t / fade.ms); paint(fade.c); g.globalAlpha = 1; }
    if (L.edge !== null) { const s = g.createLinearGradient(0, L.H - 90, 0, L.H); s.addColorStop(0, 'rgba(120,60,80,0)'); s.addColorStop(1, 'rgba(120,60,80,.13)'); g.fillStyle = s; g.fillRect(-30, L.H - 90, L.W + 60, 130); }
    else for (const h of L.heads) { const l = h.x < L.W / 2, a = l ? h.x - 70 : L.zone.x1 + 54, b = l ? L.zone.x0 - 54 : h.x + 70; g.fillStyle = BOLD[check]; g.fillRect(a, h.y, b - a, 8); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(a, h.y + 1, b - a, 2.5); }
    g.restore(); if (L.edge !== null) { g.fillStyle = LINE; g.fillRect(-30, y - 2.5, L.W + 60, 4); }
    g.restore();
  };
  let sheet = null;                                                    // the old cloth as a picture, cut into slices that ripple away
  function flying(g) {
    const u = fly.t / fly.ms, N = 56, x0 = -Math.round(L.W * .3), w = Math.ceil(L.W * 1.5 / N), W = w * N, y0 = L.edge === null ? 0 : L.edge, H = L.H - y0, key = [fly.c, W, H, pl.b].join();
    if (!sheet || sheet.key !== key) { const c = document.createElement('canvas'), k = Math.min(1.5, 1400 / Math.max(W, H)); c.width = Math.ceil(W * k); c.height = Math.ceil(H * k); const q = c.getContext('2d'); q.scale(k, k); q.translate(-x0, -y0); checks(q, PALE[pl.b], fly.c, x0, y0, W, H); hem(q, x0, y0, W, fly.c); q.fillStyle = BOLD[fly.c]; q.fillRect(x0, y0 + H - 16, W, 16); sheet = { key, c }; }
    const rise = u < .14 ? 0 : Math.pow((u - .14) / .86, 1.75) * (L.H * 1.35 + 60), amp = Math.min(1, u * 5) * (16 + 56 * u), squash = 1 - .42 * ease(clamp(u * 1.3, 0, 1)), top = [], bot = [], drift = Math.round(u * u * L.W * .2);
    for (let k = 0; k <= N; k++) { const f = k / N, a = f * 10 - fly.t * .0135, side = Math.pow(Math.abs(f - .4), 1.3) * 190 * u, x = x0 + k * w + drift; top.push([x, y0 - rise + Math.sin(a) * amp + side]); bot.push([x, y0 - rise + H * squash + Math.sin(a + .55) * amp * 1.35 + side * 1.3]); }
    const shape = (dx, dy) => { g.beginPath(); top.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](p[0] + dx, p[1] + dy)); for (let k = N; k >= 0; k--) g.lineTo(bot[k][0] + dx, bot[k][1] + dy); g.closePath(); };
    g.save(); g.globalAlpha = .16 * (1 - u); g.fillStyle = '#4a1f2e'; shape(10, 46 + 60 * u); g.fill(); g.restore(); g.save(); shape(0, 0); g.clip();
    for (const shade of [0, 1]) for (let k = 0; k < N; k++) { const a = (top[k][1] + top[k + 1][1]) / 2, b = (bot[k][1] + bot[k + 1][1]) / 2, st = (top[k + 1][1] - top[k][1]) / w, sl = (st + (bot[k + 1][1] - bot[k][1]) / w) / 2, x = top[k][0]; if (x > L.W + 40 || x + w < -40) continue; g.save(); g.transform(1, sl, 0, 1, 0, -sl * (x + w / 2)); if (!shade) g.drawImage(sheet.c, k * sheet.c.width / N, 0, sheet.c.width / N, sheet.c.height, x - .4, a - 5, w + .9, b - a + 10); else { g.fillStyle = sl > 0 ? `rgba(70,20,60,${clamp(sl * .24, 0, .32)})` : `rgba(255,255,255,${clamp(-sl * .32, 0, .45)})`; g.fillRect(x, a - 20, w, b - a + 40); } g.restore(); }
    g.restore(); g.save(); shape(0, 0); g.lineWidth = 5; g.lineJoin = 'round'; g.strokeStyle = LINE; g.stroke(); g.restore();
    if (u > .1 && u < .8) { g.save(); g.lineCap = 'round'; for (let k = 0; k < 9; k++) { const x = (k * 173 + 40) % W, yy = L.H * 1.1 - ((fly.t * 1.5 + k * 211) % (L.H * 1.3)); g.globalAlpha = .55 * Math.sin((u - .1) / .7 * Math.PI); g.lineWidth = 5; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(x, yy); g.quadraticCurveTo(x + 10, yy - 34, x - 4, yy - 74); g.stroke(); } g.restore(); }
  }

  // ---------- Pip
  function drawPip(g) {
    const p = L.pip, im = pics.pip, H = p.s, W = H * .773, cx = p.x + W / 2, s = t / 1000, m = calm() ? .4 : 1; let r = 0, kx = 1, ky = 1, dx = 0; const b = Math.sin(s * 2.1) * .016 * m; ky += b; kx -= b * .7; kx += pip.sq * .55; ky -= pip.sq * .55;
    if (pip.y < 0) { ky += .06; kx -= .05; }
    if (pip.mood === 'fidget') { r = Math.sin(pip.t * .021) * .085 * (Math.sin(pip.t * .0048) > -.35 ? 1 : .1) * m; dx = Math.sin(pip.t * .021) * 2 * m; }
    if (pip.mood === 'dance') { r = Math.sin(pip.t / 600 * Math.PI) * .16 * m; ky += Math.abs(Math.sin(pip.t / 300 * Math.PI)) * .05 * m; }
    g.save(); ell(g, cx, p.y - H * .035, W * .46 * (1 + pip.y / 260), H * .06); g.fillStyle = 'rgba(80,30,50,.24)'; g.fill(); g.translate(cx + dx, p.y + pip.y); g.rotate(r); g.scale(kx, ky);
    if (ok(im)) { g.imageSmoothingQuality = 'high'; g.drawImage(im, -W / 2, -H, W, H); } else { ell(g, 0, -H * .42, W * .46, H * .42); g.fillStyle = '#f2c886'; g.fill(); g.lineWidth = 4; g.strokeStyle = LINE; g.stroke(); }
    g.restore();
    if (pip.mood === 'fidget') { g.save(); g.lineJoin = g.lineCap = 'round'; const u = (pip.t % 900) / 900; for (const d of [-1, 1]) { const x = cx + d * W * (.46 + u * .16), y = p.y - H * (.86 + u * .12), z = H * .05; g.globalAlpha = 1 - u; g.beginPath(); g.moveTo(x, y - z * 1.6); g.quadraticCurveTo(x + z * 1.3, y + z * .2, x, y + z); g.quadraticCurveTo(x - z * 1.3, y + z * .2, x, y - z * 1.6); g.fillStyle = '#7fd0f5'; g.fill(); g.lineWidth = 2.4; g.strokeStyle = '#2b6f96'; g.stroke(); }
      const k = 1 + .1 * Math.sin(pip.t * .012), z = H * .24, bx = cx + W * .50, by = p.y - H * 1.10; g.globalAlpha = Math.min(1, pip.t / 180); g.translate(bx, by); g.scale(k, k); ell(g, 0, 0, z * .82, z * .74); g.fillStyle = '#fffdf4'; g.fill(); g.lineWidth = 3; g.strokeStyle = LINE; g.stroke(); ell(g, -z * .62, z * .86, z * .16, z * .15); g.fill(); g.stroke(); g.beginPath(); g.arc(0, z * .03, z * .36, -Math.PI * .1, Math.PI * 1.32, false); g.lineWidth = z * .2; g.strokeStyle = '#ef5a86'; g.stroke(); g.save(); g.rotate(-Math.PI * .1); g.translate(z * .36, 0); g.beginPath(); g.moveTo(-z * .27, z * .04); g.lineTo(z * .27, z * .04); g.lineTo(0, -z * .32); g.closePath(); g.fillStyle = '#ef5a86'; g.fill(); g.restore(); g.restore(); }
  }

  // ---------- friends
  function hopAt(q) { const c = corner(), u = clamp(q.t / 600, 0, 1), e = u * u * (3 - 2 * u), up = Math.min(170, 80 + Math.abs(c.y - q.y0) * .25); return { x: lerp(q.x0, c.x, e), y: lerp(q.y0, c.y + 14, e) - Math.sin(u * Math.PI) * up, u }; }
  function drawHop(g, q) { if (!GU.buddies) return; const p = hopAt(q), s0 = q.s0 || (L.big ? 118 : 84), grow = q.s0 ? 1 : back(clamp(q.t / 180, 0, 1)), s = lerp(s0, L.big ? 58 : 44, p.u * p.u) * Math.max(.05, grow); g.save(); g.translate(p.x, p.y); g.rotate(Math.sin(p.u * Math.PI * 2) * .22); GU.buddies.draw(g, 0, s * .4, s, q.f, { t: t / 1000, stage: Math.max(1, q.st || 1), gulp: .8 }); g.restore(); }
  function danceSpots() {                                              // one row, or two when it gets tight
    const n = party.f.length, z = L.zone, W = L.side ? z.x1 - z.x0 : L.W - 24, big = L.big ? 150 : L.side ? 84 : 104, rows = Math.ceil(n / Math.max(3, Math.min(n, Math.floor(W / (big * .85))))), per = Math.ceil(n / rows), s = Math.min(big, (z.y1 - z.y0) / rows * .8), out = [], cx = L.side ? (z.x0 + Math.min(z.x1, L.W - 20)) / 2 : L.W / 2, cy = L.side ? L.H * .5 : lerp(z.y0, z.y1, .42);
    for (let i = 0; i < n; i++) { const r = Math.floor(i / per), inRow = r === rows - 1 ? n - r * per : per, k = i - r * per; out.push({ x: cx + (k - (inRow - 1) / 2) * Math.min(W / per, s * .95), y: cy + (r - (rows - 1) / 2) * s * 1.02 + s * .5, s }); } return out;
  }
  function drawDance(g) {
    if (!GU.buddies) return; const m = calm() ? .3 : 1; danceSpots().forEach((p, i) => {
      const w = party.t - i * 70; if (w < 0) return; const k = back(clamp(w / 260, 0, 1)), b = party.t / 600 * Math.PI + (i % 2) * Math.PI / 2, hop = Math.abs(Math.sin(b)) * p.s * .24 * m, side = Math.sin(party.t / 1200 * Math.PI + i * .5) * p.s * .07 * m, sq = Math.max(0, 1 - Math.abs(Math.sin(b)) * 3) * .11 * m;
      ell(g, p.x + side, p.y, p.s * .32 * (1 - hop / p.s), p.s * .06); g.fillStyle = 'rgba(80,30,50,.2)'; g.fill(); g.save(); g.translate(p.x + side, p.y - hop); g.rotate(Math.sin(b) * .13 * m); g.scale(k * (1 + sq), Math.max(.01, k) * (1 - sq)); GU.buddies.draw(g, 0, 0, p.s, party.f[i], { t: party.t / 1000 + i, stage: stageOf(party.f[i]), gulp: Math.max(0, Math.sin(b * 2)) * .8 }); g.restore();
      if (Math.random() < dt0 / 900) S.sparkle(p.x + rnd(-.4, .4) * p.s, p.y - p.s * rnd(.3, 1), 1);
    });
  }

  // ---------- words
  function wordAt() { const z = L.zone; return { x: L.side ? (z.x0 + Math.min(z.x1, L.W)) / 2 : L.W / 2, y: L.side ? L.H * .5 : lerp(L.edge, L.H, .42) }; }
  function drawWord(g, w) {
    const c = wordAt(), n = w.s.length, small = w.big && !L.big && !L.side, end = small ? L.btn.pals.x - 6 : L.W, room = L.side ? Math.min(L.W * .56, 460) : small ? end - 14 : Math.min(L.W * (w.big ? .82 : .93), 940), out = clamp((w.ms - w.t) / 170, 0, 1);
    // DOUBLE! is as big as the free cloth below the jelly allows; on a phone it also stops before the friends button
    const low = L.foot, free = L.H - ((L.safe && L.safe.b) || 0) - low; let f = w.big ? Math.min(L.big ? 150 : 76, Math.max(L.big ? 78 : 54, free * .54)) : (L.big ? 150 : 96); g.save(); g.font = '900 ' + f + 'px ' + FONT; let ws = [...w.s].map(ch => g.measureText(ch).width * .96), sum = ws.reduce((a, b) => a + b, 0); if (sum > room - f * .2) { const k = (room - f * .2) / sum; f *= k; ws = ws.map(x => x * k); sum *= k; g.font = '900 ' + f + 'px ' + FONT; }
    const late = w.big ? ease(clamp((w.t - 230) / 190, 0, 1)) : 0, less = 1 - (1 - (L.big ? Math.min(1, Math.max(.6, 84 / f)) : .7)) * late; if (late) { f *= less; ws = ws.map(x => x * less); sum *= less; g.font = '900 ' + f + 'px ' + FONT; }   // the blast, then the word steps down and lets you watch the strips go
    if (w.big) { const y = L.side ? L.H - 46 : L.big ? L.pip.y - 62 : L.pip.y - L.pip.s * .4; const top = L.side ? y : Math.min(L.H - f * .62, Math.max(y - f * .12, low + f * .98)); g.translate(small ? end / 2 + 4 : c.x, lerp(top, Math.max(y, Math.min(top, y + 30)), late)); } else g.translate(c.x, c.y);   // DOUBLE! goes off below the jelly, between Pip and the friends: never over the two halves that made it
    if (out < 1) g.scale(1 + (1 - out) * .25, Math.max(.01, out));
    if (w.big) {                                                       // sun rays and a splat behind the DOUBLE
      const k = back(clamp(w.t / 200, 0, 1)), R = f * 3.1 * k, a = calm() ? 0 : w.t * .0011; g.globalAlpha = .6 * out * (1 - late); for (let i = 0; i < 14; i++) { const q = a + i * TAU / 14, z = i % 2 ? .82 : 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(q - .13) * R * z, Math.sin(q - .13) * R * z * .74); g.lineTo(Math.cos(q + .13) * R * z, Math.sin(q + .13) * R * z * .74); g.closePath(); g.fillStyle = i % 2 ? 'rgba(255,255,255,.75)' : 'rgba(255,214,79,.85)'; g.fill(); }
      const blob = j => { g.beginPath(); for (let i = 0; i <= 26; i++) { const q = i / 26 * TAU, z = 1 + (i % 2 ? -.07 : .07) + .015 * Math.sin(w.t * .02 + i); g[i ? 'lineTo' : 'moveTo'](Math.cos(q) * (sum * .57 + f * .30) * k * z * j, Math.sin(q) * f * .92 * k * z * j); } g.closePath(); }; g.lineJoin = 'round'; if (late < 1) { const pop = 1 + late * .25; blob(pop); g.lineWidth = f * .1; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#ff5f96'; g.fill(); blob(.9 * pop); g.fillStyle = '#ff86b0'; g.fill(); } g.globalAlpha = 1;
    }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; let x = -sum / 2; const L2 = [];
    [...w.s].forEach((ch, i) => { const u = clamp((w.t - i * (w.big ? 15 : 26)) / (w.big ? 180 : 230), 0, 1), k = u <= 0 ? 0 : back(u), m = x + ws[i] / 2, d = n > 1 ? (i - (n - 1) / 2) / ((n - 1) / 2) : 0; x += ws[i]; const y = d * d * f * .13 - f * .03 + (calm() ? 0 : Math.sin(w.t * .014 - i * .7) * f * .045); if (k > 0) L2.push([ch, m, y, d * .09, k]); });
    const pass = fn => { for (const [ch, m, y, r, k] of L2) { g.save(); g.translate(m, y); g.rotate(r); g.scale(k, k * (1 + (1 - Math.min(1, k)) * .5)); fn(ch); g.restore(); } }; const o = f * .235, by = f * .355;
    pass(ch => { g.lineWidth = o; g.strokeStyle = INK; g.strokeText(ch, 0, by + f * .07); g.strokeText(ch, 0, by); }); pass(ch => { g.lineWidth = f * .07; g.strokeStyle = '#fff'; g.strokeText(ch, 0, by); g.fillStyle = '#ffe067'; g.fillText(ch, 0, by); });
    pass(ch => { g.save(); g.beginPath(); g.rect(-f, by - f * .27, f * 2, f * .5); g.clip(); g.fillStyle = '#ffb92e'; g.fillText(ch, 0, by); g.restore(); }); g.restore();
  }

  // ---------- the ghost hand: a white glove with one finger out. It plays once
  function glove(g, x, y, z, press, a) {
    g.save(); g.globalAlpha = a; g.translate(x, y); g.scale(z * (1 - press * .1), z * (1 - press * .1)); g.rotate(-.22); g.lineJoin = g.lineCap = 'round';
    const p = () => { g.beginPath(); g.moveTo(-7, 4); g.bezierCurveTo(-7, -5, 7, -5, 7, 4); g.lineTo(8, 27); g.bezierCurveTo(10, 21, 20, 22, 20, 30); g.bezierCurveTo(22, 25, 31, 27, 31, 34); g.bezierCurveTo(34, 31, 41, 33, 41, 40); g.bezierCurveTo(43, 58, 38, 66, 34, 76); g.lineTo(2, 76); g.bezierCurveTo(-2, 66, -12, 58, -20, 47); g.bezierCurveTo(-26, 38, -15, 33, -7, 42); g.closePath(); };
    g.save(); g.translate(3, 6); p(); g.fillStyle = 'rgba(60,20,50,.28)'; g.fill(); g.restore(); p(); g.lineWidth = 8; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2.6; g.strokeStyle = '#b9a3b2'; for (const [a1, b1, a2, b2] of [[20, 33, 20, 45], [31, 37, 31, 47], [8, 29, 8, 42]]) { g.beginPath(); g.moveTo(a1, b1); g.lineTo(a2, b2); g.stroke(); }
    g.beginPath(); g.moveTo(-1, 73); g.lineTo(37, 73); g.lineTo(38, 86); g.lineTo(-3, 86); g.closePath(); g.fillStyle = '#ff7da8'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.restore();
  }
  function drawHand(g) {
    const h = ghost, z = (L.big ? 1.25 : .95), o = h.out ? 1 - h.out / 220 : 1;
    if (h.tap) { const [x, y] = h.tap, u = h.t, a = clamp(u / 200, 0, 1) * clamp((1350 - u) / 250, 0, 1) * o, near = u < 420 ? 1 - ease(u / 420) : u < 760 ? 0 : ease(clamp((u - 760) / 400, 0, 1)) * .8, pr = u > 420 && u < 760 ? Math.sin((u - 420) / 340 * Math.PI) : 0; for (const d of [470, 620]) if (u > d) { const q = (u - d) / 480; if (q < 1) { ell(g, x, y, 12 + q * 38 * z, 12 + q * 38 * z); g.globalAlpha = (1 - q) * o; g.lineWidth = 8 * (1 - q) + 2; g.strokeStyle = '#fff'; g.stroke(); g.lineWidth = 3 * (1 - q) + 1; g.strokeStyle = '#ff5f96'; g.stroke(); g.globalAlpha = 1; } } glove(g, x + near * 26 * z, y + near * 34 * z, z, pr, a * .96); return; }
    const p = h.path, len = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0), at = u => { let d = clamp(u, 0, 1) * len; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (d <= l || i === p.length - 1) { const k = l ? Math.min(1, d / l) : 1; return [lerp(p[i - 1][0], p[i][0], k), lerp(p[i - 1][1], p[i][1], k)]; } d -= l; } return p[0]; };
    const u = ease(clamp((h.t - 360) / 850, 0, 1)), a = clamp(h.t / 200, 0, 1) * clamp((1650 - h.t) / 280, 0, 1) * o, [x, y] = at(u), pr = h.t > 260 && h.t < 1280 ? 1 : 0, near = h.t < 300 ? (1 - ease(h.t / 300)) : 0;
    if (u > 0) { g.save(); g.lineCap = g.lineJoin = 'round'; for (const [w, c] of [[13, 'rgba(255,95,150,.55)'], [7, '#fff']]) { g.globalAlpha = a * .9; g.lineWidth = w * z; g.strokeStyle = c; g.beginPath(); for (let k = 0; k <= 14; k++) { const q = at(lerp(Math.max(0, u - .75), u, k / 14)); g[k ? 'lineTo' : 'moveTo'](q[0], q[1]); } g.stroke(); } g.restore(); }
    glove(g, x + near * 20, y + near * 28, z, pr, a * .96);
  }
  function drawBit(g, b) {
    const u = b.t / b.ms; g.save(); g.globalAlpha = clamp((1 - u) * 2.2, 0, 1); g.translate(b.x, b.y); g.rotate(b.a); g.lineJoin = 'round';
    if (b.k === 'star') { const r = b.r * Math.sin(Math.min(1, u * 3 + .2) * Math.PI / 2) * (1 - u * .4); star4(g, 0, 0, r * 1.5, 0); g.lineWidth = 4; g.strokeStyle = 'rgba(90,50,40,.55)'; g.stroke(); g.fillStyle = b.c; g.fill(); }
    else if (b.k === 'paper') { g.scale(1, Math.cos(b.a * 1.7) * .8 + .15); g.fillStyle = b.c; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.rect(-b.r * .8, -b.r * .55, b.r * 1.6, b.r * 1.1); g.fill(); g.stroke(); }
    else if (b.k === 'orange') { const r = b.r * 1.15; ell(g, 0, 0, r, r); g.fillStyle = '#ff9d2e'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = INK; g.stroke(); ell(g, 0, 0, r * .74, r * .74); g.fillStyle = '#ffd28a'; g.fill(); g.lineWidth = 1.8; g.strokeStyle = '#ff9d2e'; g.beginPath(); for (let k = 0; k < 3; k++) { const q = k * Math.PI / 3; g.moveTo(-Math.cos(q) * r * .7, -Math.sin(q) * r * .7); g.lineTo(Math.cos(q) * r * .7, Math.sin(q) * r * .7); } g.stroke(); }
    else { g.globalAlpha *= .75; ell(g, 0, 0, b.r * (.5 + u), b.r * (.5 + u) * .8); g.fillStyle = '#fff'; g.fill(); }
    g.restore();
  }
  S.front = g => {
    if (!L && !cur()) return; if (GU.guests && GU.guests.drawNumbers) GU.guests.drawNumbers(g); if (party) drawDance(g); drawPip(g); if (fly) flying(g); for (const q of hops) if (q.t > 0 || q.all) drawHop(g, q.t < 0 ? Object.assign({}, q, { t: 0 }) : q);
    for (const b of bits) drawBit(g, b); for (const w of words) drawWord(g, w);
    if (ghost) drawHand(g); g.translate(-off[0], -off[1]);
  };
  S.busy = () => !!(words.length || ghost || bits.length || hops.length || party || fly || fade || pl.u < 1 || sh.v || pip.y);
  S.get = () => ({ check, place: pl.b, pip: pip.mood });
})();
