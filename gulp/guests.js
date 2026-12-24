// guests.js: heads, mouths, plates, tongues, hats, chips. Canvas 2D. Reads nothing but what it is given.
// Extras beyond the contract: layout(L) after a turn, burp(i, size), hum(i), shout(i), ready(names), warm(who, size) makes his picture ahead of time, warm(who) the patch for his shut mouth.
// 'look' is the puzzled face after a slice that feeds nobody: shut mouth, one big eye and one small one on gaze(x, y). rumble(i) is his empty tummy.
(function () {
  const GU = globalThis.GU = globalThis.GU || {}, G = GU.guests = {}, TAU = Math.PI * 2;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, rnd = (a, b) => a + Math.random() * (b - a);
  const INK = '#4a1710', LINE = '#5a3a22', CREAM = '#fffdf4', THROAT = '#6b1730', TONGUE = '#ff7d8f', T_INK = '#7a1838', T_LIGHT = '#ffb3bd', T_DARK = '#e8566e';
  G.FONT = 'ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');

  // Everything is a fraction of the 512 px racer picture.
  // cx middle of the face | cut the line that sits on the table | z size | hat x, y, tilt
  // m  painted mouth: left, top, right, bottom | w how much wider it gets | gap how far the jaw drops | r tilt | teeth
  // e  eyes: x, y, rx, ry, colour of the skin around it, tilt | rub kart parts to rub out | c plate colour | f face colour
  const CAST = {
    capy: { cx: .60, cut: .53, z: 1, hat: [.575, .062, .02], m: [.622, .345, .748, .452], w: 1.22, gap: .125, r: -.06, teeth: 'flat', c: '#f29a3e', f: '#f3a556',
      e: [[.545, .288, .038, .045, '#f3a556', 0], [.762, .238, .021, .034, '#efa35a', .1]], rub: [] },
    waddles: { cx: .48, cut: .5, z: 1.04, hat: [.475, .10, 0], m: [.512, .378, .642, .462], w: 1.1, gap: .13, r: -.03, teeth: '', c: '#ffcf1a', f: '#fed718',
      e: [[.452, .298, .073, .07, '#fed718', 0], [.652, .272, .044, .06, '#fed71a', 0]], rub: [[.18, .452, .325, .455, .345, .468, .30, .505, .30, .56, .18, .56]] },
    doodle: { cx: .48, cut: .417, z: 1.17, hat: [.47, .045, -.05], m: [.445, .315, .60, .385], w: 1.05, gap: .12, r: -.08, teeth: '', c: '#5fd6ec', f: '#fbeee4', chalk: true, paint: ['#fbeee4', [.43, .32, .5, .385, .61, .285], .034],
      e: [[.447, .239, .038, .064, '#fbeee4', 0], [.593, .203, .036, .064, '#fbeee4', 0]], rub: [] },
    coincat: { cx: .50, cut: .515, z: 1.08, hat: [.492, .135, 0], m: [.478, .402, .612, .462], w: 1.12, gap: .125, r: 0, teeth: 'fangs', c: '#46b85c', f: '#fca407',
      e: [[.430, .326, .070, .062, '#fb9c03', 0], [.610, .304, .062, .060, '#fc9f04', 0]], rub: [] },
    sparkle: { cx: .55, cut: .55, z: 1, hat: [.462, .150, -.22], m: [.556, .42, .688, .536], w: 1.18, gap: .115, r: -.03, teeth: 'flat', c: '#c07bff', f: '#fdf4e8',
      e: [[.505, .37, .078, .068, '#fdf4e8', 0], [.694, .338, .053, .066, '#fdf4e7', 0]], rub: [] },
    squeak: { cx: .47, cut: .55, z: 1, hat: [.51, .175, .05], m: [.395, .432, .552, .515], w: 1.08, gap: .115, r: -.2, teeth: 'buck', c: '#b14fc4', f: '#a08a88',
      e: [[.366, .345, .046, .044, '#a08a88', .12], [.53, .355, .068, .042, '#a08a88', 0]], rub: [] },
    biscuit: { cx: .55, cut: .53, z: 1, hat: [.53, .075, .06], m: [.575, .385, .702, .484], w: 1.2, gap: .125, r: -.03, teeth: 'flat', c: '#7ec740', f: '#e1691f',
      e: [[.50, .298, .043, .050, '#e1691f', 0], [.665, .276, .029, .044, '#e2701f', 0]], rub: [] },
    momo: { cx: .49, cut: .49, z: 1.04, hat: [.505, .098, 0], m: [.386, .325, .518, .414], w: 1.3, gap: .13, r: 0, teeth: 'flat', c: '#3f7be0', f: '#fdca78',
      e: [], rub: [[.735, .485, .755, .40, .95, .38, .95, .60, .735, .60]] },
    dash: { cx: .52, cut: .475, z: 1.06, hat: [.49, .072, -.02], m: [.542, .335, .666, .414], w: 1.18, gap: .125, r: -.12, teeth: 'fangs', c: '#34a9f0', f: '#fdb737',
      e: [[.508, .276, .060, .047, '#fdb737', .1], [.675, .25, .025, .046, '#fdb737', 0]], rub: [[.1, .45, .30, .455, .292, .48, .285, .60, .1, .60]] },
    boss: { cx: .56, cut: .47, z: 1.27, hat: null, m: [.548, .328, .664, .372], w: 1.35, gap: .135, r: .04, teeth: 'fangs', c: '#8f45d8', f: '#fcb62f',
      e: [[.545, .242, .040, .029, '#f9b52f', .1], [.665, .25, .021, .029, '#f2c25f', 0]], rub: [[.1, .50, .26, .50, .24, .62, .1, .62]] }
  };
  G.CAST = CAST;
  // the shut mouth: ell = the patch over the painted smile (middle x, y, radius x, y, tilt), at = where the little flat line goes (x, y, half width, tilt), eyes only where the painted ones are no use
  const SHUT = {
    capy: { ell: [.688, .402, .084, .070, -.25], at: [.676, .402, .036, -.08] }, waddles: { ell: [.583, .425, .078, .056, -.2], at: [.585, .400, .052, -.16], beak: 1 }, doodle: { ell: [.52, .345, .112, .075, -.12], at: [.522, .345, .042, -.06] },
    coincat: { ell: [.545, .436, .080, .044, 0], at: [.545, .432, .030, -.06] }, sparkle: { ell: [.622, .478, .082, .072, -.05], at: [.620, .468, .036, -.06] }, squeak: { ell: [.474, .475, .100, .056, -.22], at: [.462, .474, .038, -.2] },
    biscuit: { ell: [.638, .436, .082, .066, -.1], at: [.638, .430, .036, -.06] }, momo: { ell: [.452, .370, .080, .062, 0], at: [.452, .362, .030, -.04], eyes: [[.327, .243, .056, .040, '#fdca78', 0], [.622, .272, .056, .040, '#fdca78', 0]] },
    dash: { ell: [.604, .372, .084, .058, -.12], at: [.604, .374, .034, -.12] }, boss: { ell: [.606, .352, .078, .034, .04], at: [.606, .350, .030, .02] }
  };

  // ---------- pictures: one sprite per guest, kart rubbed out, sized for this screen
  const pics = {}, sprites = {};
  function pic(who) { if (!pics[who] && typeof Image !== 'undefined') { const im = pics[who] = new Image(); im.decoding = 'async'; im.src = 'assets/snack-rally/racers/' + who + '.png'; } return pics[who]; }
  G.base = ''; // dev pages in another folder use <base href>
  G.ready = names => Promise.all((names || GU.WHO).map(n => { const p = pic(n); return p.complete ? 0 : new Promise(r => { p.addEventListener('load', r); p.addEventListener('error', r); }); }));
  function sprite(who, px) {
    const im = pic(who); if (!im || !im.complete || !im.naturalWidth) return null;
    const n = Math.min(512, Math.ceil(px / 48) * 48), s = sprites[who]; if (s && s.width >= n) return s;
    const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, n, n);
    const pa = CAST[who].paint; if (pa) { g.lineCap = 'round'; g.lineWidth = pa[2] * n; g.strokeStyle = pa[0]; g.beginPath(); g.moveTo(pa[1][0] * n, pa[1][1] * n); g.bezierCurveTo(pa[1][0] * n + .025 * n, .40 * n, .585 * n, .40 * n, pa[1][4] * n, pa[1][5] * n); g.stroke(); }
    g.globalCompositeOperation = 'destination-out'; for (const q of CAST[who].rub) { g.beginPath(); for (let i = 0; i < q.length; i += 2) g[i ? 'lineTo' : 'moveTo'](q[i] * n, q[i + 1] * n); g.fill(); }
    return (sprites[who] = c);
  }

  // a patch of skin that lies over the painted mouth: every point takes its colour from the skin around it. Smooth colour, so a few pixels are enough, and making one costs next to nothing
  const mended = {};
  function mend(who) {
    if (mended[who]) return mended[who]; const im = pic(who); if (!im || !im.complete || !im.naturalWidth) return null; const n = 256, [ex, ey, a, b, r] = SHUT[who].ell, R = Math.max(a, b) + .01, x0 = Math.floor((ex - R) * n), y0 = Math.floor((ey - R) * n), w = Math.ceil(2 * R * n), z = im.naturalWidth / n, c = document.createElement('canvas'); c.width = c.height = w;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, x0 * z, y0 * z, w * z, w * z, 0, 0, w, w); mended[who] = { c, x: x0 / n, y: y0 / n, w: w / n };
    try {
      const D = g.getImageData(0, 0, w, w), P = D.data, C = Math.cos(r), Z = Math.sin(r), rim = [];
      for (let k = 0; k < 56; k++) { const q = k / 56 * TAU, u = Math.cos(q) * a, v = Math.sin(q) * b, x = Math.round((ex + u * C - v * Z) * n) - x0, y = Math.round((ey + u * Z + v * C) * n) - y0, m = (y * w + x) * 4; if (P[m + 3] > 250 && P[m] + P[m + 1] + P[m + 2] > 330) rim.push([x, y, P[m], P[m + 1], P[m + 2]]); }
      if (rim.length > 7) for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
        const dx = (x + x0) / n - ex, dy = (y + y0) / n - ey, u = (dx * C + dy * Z) / a, v = (dy * C - dx * Z) / b, d = u * u + v * v; if (d >= 1) { P[(y * w + x) * 4 + 3] = 0; continue; } let s = 0, p = 0, q = 0, o = 0;
        for (const e of rim) { const z = (e[0] - x) * (e[0] - x) + (e[1] - y) * (e[1] - y) + 1, f = 1 / (z * Math.sqrt(z)); s += f; p += f * e[2]; q += f * e[3]; o += f * e[4]; } const m = (y * w + x) * 4, k = Math.min(1, (1 - d) * 9); P[m] = p / s; P[m + 1] = q / s; P[m + 2] = o / s; P[m + 3] = 255 * k;
      }
      if (rim.length > 7) g.putImageData(D, 0, 0); else g.clearRect(0, 0, w, w);
    } catch (e) { g.clearRect(0, 0, w, w); /* no reading of pixels here: he keeps his smile under the line */ }
    return mended[who];
  }
  G.warm = (who, size) => { const c = CAST[who], im = c && pic(who); if (im && im.complete) { if (size) sprite(who, size * c.z); else mend(who); } };

  // ---------- state
  let L = null, list = [], gone = [], bits = [], lastArr = null, hatsOn = true, clock = 0;
  const spring = (o, k, to, stiff, damp, dt) => { o[k + 'V'] = (o[k + 'V'] || 0) + ((to - o[k]) * stiff - (o[k + 'V'] || 0) * damp) * dt; o[k] += o[k + 'V'] * dt; };
  function slot(i) { const h = L.heads[i] || L.heads[L.heads.length - 1], p = L.plates[i] || L.plates[L.plates.length - 1]; return { x: h.x, y: h.y, s: h.s, px: p.x, py: p.y, rx: p.rx, ry: p.ry }; }
  function make(who, n, same, i, wait) {
    return Object.assign({ who, c: CAST[who] || CAST.capy, n, text: same ? '=' : String(n), i, wait, up: 0, upV: 0, plateUp: 0, plateUpV: 0, open: 0, openV: 0, want: 0, sq: 0, sqV: 0, jump: 0, jumpV: 0, tilt: 0, tiltV: 0, dx: 0,
      base: 'idle', mood: 'idle', moodT: 0, moodFor: 0, blink: rnd(600, 3500), bump: 0, bumpV: 0, pj: 0, bitten: false, bite: 0, fed: false, hat: hatsOn && !!(CAST[who] || {}).hat ? 1 : 0, hatY: 0, hatV: 0, hatR: 0, hatRV: 0,
      tg: null, tip: 0, hmm: 0, rumT: 0, burpT: 0, humT: 0, shoutT: 0, shoutFor: 1, ph: rnd(0, 6), leave: 0, puff: 0, chew: 0 }, slot(i));
  }
  // a new table. The same guest on the same chair stays seated and gets a new number
  G.set = (arr, l) => {
    if (arr === lastArr && list.length === arr.length) return G.layout(l);
    L = G.L = l; lastArr = arr; hatsOn = true; const old = list; bits = [];
    gone = gone.concat(old.filter((o, i) => !arr[i] || arr[i].who !== o.who)); gone.forEach(o => { o.leave = o.leave || 1; o.tg = null; o.want = 0; });
    list = arr.map((a, i) => {
      const o = old[i], keep = o && o.who === a.who, q = make(a.who, a.n, a.same && !a.fed, i, keep ? 0 : 80 * i + (old.length ? 180 : 0));
      if (keep) { q.up = o.up; q.plateUp = .55; q.open = o.open; q.jumpV = 260; q.x = o.x; q.y = o.y; q.s = o.s; q.hat = o.hat; if (!o.hat && q.c.hat) { q.hat = 1; q.hatY = 50; } }
      if (a.fed) { q.base = q.mood = 'full'; q.fed = true; } else if (a.bites) { q.text = String(a.want); q.bitten = true; q.bite = 1; } return q;
    });
    GU.WHO && setTimeout(() => GU.WHO.forEach(pic), 900);
  };
  G.layout = l => { L = G.L = l; list.forEach((q, i) => Object.assign(q, slot(i))); gone = []; };
  // the Roll: the waiting guest steps up, the next one appears behind
  G.next = (ask, after) => {
    if (!L) return; const old = list[0], w = list[1]; if (old) { old.leave = 1; old.tg = null; old.want = 0; gone.push(old); }
    const out = []; if (ask) { let q = w && w.who === ask.who ? w : null; if (!q) { if (w) { w.leave = 1; gone.push(w); } q = make(ask.who, ask.n, false, 0, 0); } else { q.jumpV = 420; q.move = 1; } q.i = 0; q.text = String(ask.left && ask.S ? ask.left * ask.S : ask.n); q.bitten = false; q.bite = 0; out.push(q); }
    if (after && ask) { const q = make(after.who, after.n, false, 1, 160); out.push(q); } list = out; lastArr = null;
  };
  G.plate = (i, text, bitten) => { const q = list[i]; if (!q) return; const t = text === null || text === undefined ? '' : String(text); if (t !== q.text) { q.bumpV = 7; if (q.want > .3) q.chew = 1; } q.text = t; if (bitten && !q.bitten) { q.bite = 0; q.pj = 1; crumbs(q.px + q.rx * .72, q.py - q.ry * .5, 7, CREAM); } q.bitten = !!bitten; };
  G.chip = (i, a, b) => { const q = list[i]; if (q) q.chip = { a: String(a), b: String(b), t: 0 }; };
  G.open = (i, v) => { const q = list[i]; if (q) { q.want = clamp(+v || 0, 0, 1.25); if (v > .2 && q.mood === 'look') q.mood = q.base; if (q.base === 'full' && q.burpT <= 0) { if (v >= .7) G.burp(i, v >= 1 ? 2 : 1); else if (v > 0 && v <= .2) G.hum(i); } } };   // a full guest who opens wide is burping
  G.eat = i => { const q = list[i]; if (!q) return; q.want = 0; q.openV = -14; q.sq = 0; q.sqV = 5.5; q.puff = 1; q.pj = Math.max(q.pj, .7); const m = G.mouth(i); crumbs(m.x, m.y, 9); };
  G.gaze = (x, y) => { eyeOn = [x, y]; };
  G.rumble = i => { const q = list[i]; if (!q) return; q.rumT = 900; q.bumpV = 10; q.pj = 1; };
  let eyeOn = null;
  const LAST = { look: 4000, ooh: 1100, no: 760, hic: 520 };
  G.face = (i, name) => {
    const q = list[i]; if (!q) return; if (name === 'idle' || name === 'full') { if (name === 'full' && q.base !== 'full') q.lick = 900; q.base = name; q.fed = name === 'full'; if (q.mood === 'full' || q.mood === 'idle' || q.mood === 'lick' || q.moodT <= 0) q.mood = name; if (name === 'idle' && q.mood !== 'hic') q.mood = 'idle'; return; }
    q.mood = name; q.moodT = q.moodFor = LAST[name] || 0;
    if (name === 'hic') { q.base = 'idle'; q.fed = false; q.jumpV = 330; q.sqV = -4; q.openV = 9; const m = G.mouth(i); puffs(m.x, m.y, 2, .7); }
    if (name === 'ooh') { q.jumpV = 240; q.sqV = -3; }
    if (name === 'no') q.pj = 1;
  };
  G.shout = i => { const q = list[i]; if (!q) return; q.jumpV = 400; q.sqV = -3.5; q.openV = 13; q.bumpV = 11; q.pj = .8; q.shoutT = 620; };
  G.burp = (i, size) => { const q = list[i]; if (!q) return; const z = size === undefined ? 1 : size; q.burpT = q.burpFor = 620 + 160 * z; q.sqV = -5; const m = G.mouth(i); puffs(m.x, m.y, 3 + Math.round(z * 2), .75 + z * .25); };
  G.hum = i => { const q = list[i]; if (q) q.humT = 850; };
  G.tongue = (i, x, y) => {
    const q = list[i]; if (!q) return; if (x === null || x === undefined) { if (q.tg) { q.tg.back = true; q.tg.t = 0; } return; }
    if (!q.tg || q.tg.back) { const m = G.mouth(i); q.tg = q.tg || { x: m.x, y: m.y, bx: m.x, by: m.y, bvx: 0, bvy: 0, t: 0 }; q.tg.back = false; q.tg.t = 0; } q.tg.tx = x; q.tg.ty = y;
  };
  G.hats = how => {
    hatsOn = how !== 'fly';
    list.forEach((q, i) => {
      if (!q.c.hat) return;
      if (how === 'on') { if (!q.hat) { q.hat = 1; q.hatY = 60; q.hatV = 0; } }
      else if (how === 'jump') { if (q.hat) { q.hatV = 330 + Math.random() * 60; q.hatRV = rnd(-7, 7); } }
      else if (q.hat) { const h = hatAt(q); q.hat = 0; if (!calm.matches) bits.push({ k: 'hat', x: h.x, y: h.y, r: h.r, s: h.s, vx: rnd(-60, 60) + (h.x - L.W / 2) * .5, vy: rnd(-760, -560), vr: rnd(5, 11) * (i % 2 ? 1 : -1), t: 0, life: 2600 }); }
    });
  };

  // ---------- where things are
  const gap = q => q.c.gap * Math.max(0, q.open);
  function pose(q) {                                                 // the whole head: offset, turn, squash
    const S = q.s * q.c.z, t = clock / 1000, m = calm.matches ? .4 : 1, full = q.base === 'full'; let ox = q.dx, oy = 0, r = q.tilt, kx = 1, ky = 1;
    const br = Math.sin(t * (full ? 1.7 : 2.3) + q.ph); ky += br * .013 * m; kx -= br * .008 * m; r += Math.sin(t * .9 + q.ph * 2) * .018 * m;
    if (full) { kx += .035; ky -= .015; }
    kx += q.sq * .5; ky -= q.sq * .5;
    if (q.mood === 'no') { const u = 1 - q.moodT / q.moodFor; ox += Math.sin(u * TAU * 2.6) * S * .055 * (1 - u) * 1.6; r += Math.sin(u * TAU * 2.6 + .5) * .08 * (1 - u); }
    if (q.mood === 'lick') { r += Math.sin(t * 9) * .02; ky += .03; }
    if (q.burpT > 0) { const u = q.burpT / q.burpFor; ox += Math.sin(clock * .09) * S * .013 * u; kx += Math.sin(clock * .057) * .03 * u; ky += .05 * u; }
    if (q.humT > 0) r += Math.sin(clock * .012) * .07;
    if (q.rumT > 0) { const u = Math.sin(Math.min(1, q.rumT / 900) * Math.PI), z = Math.sin(clock * .05) * u * m; kx += z * .045; ky -= z * .03; ox += Math.sin(clock * .034) * S * .012 * u * m; }
    ky += .1 * clamp(q.open, 0, 1.2) * .5;                            // the other half of the 10% comes from the dropped jaw
    const up = Math.min(q.jump, S * .05), more = (q.jump - up) / S; ky += more * 1.05; kx -= more * .4; oy = -up + (1 - q.up) * S * .62;   // a high hop stretches him: his cut-off end must never show
    return { S, ox, oy, r, kx, ky };
  }
  function at(q, u, v) { const p = pose(q), c = q.c, d = gap(q) * clamp((c.m[3] - v) / (c.m[3] - c.m[1]), 0, 1), X = (u - c.cx) * p.S * p.kx, Y = (v - c.cut - d) * p.S * p.ky, C = Math.cos(p.r), Z = Math.sin(p.r); return { x: q.x + p.ox + X * C - Y * Z, y: q.y + p.oy + X * Z + Y * C, r: p.r, S: p.S }; }
  function hatAt(q) { const h = q.c.hat, p = at(q, h[0], h[1]); return { x: p.x + Math.sin(p.r) * q.hatY, y: p.y - q.hatY, r: p.r + h[2] + q.hatR, s: q.s * .2 }; }
  function mouth(q) { const m = q.c.m, a = at(q, (m[0] + m[2]) / 2, m[1]), b = at(q, (m[0] + m[2]) / 2, m[3]); return { x: (a.x + b.x) / 2, y: lerp(a.y, b.y, .55) }; }
  G.mouth = i => { const q = list[i]; if (!q) return { x: 0, y: 0 }; return mouth(q); };
  G.at = (x, y) => { for (let i = 0; i < list.length; i++) { const q = list[i], S = q.s * q.c.z; if (q.up < .5) continue; if (Math.abs(x - q.x) < Math.min(S * .36, L.side ? 99 : q.move ? 99 : L.W / Math.max(1, list.length) / 2) && y > q.y - S * .52 && y < q.y) return i; } return -1; };
  G.plateAt = (x, y) => { for (let i = 0; i < list.length; i++) { const q = list[i], a = (x - q.px) / (q.rx + 6), b = (y - q.py) / (q.ry + 6); if (a * a + b * b < 1) return i; } return -1; };

  // ---------- small flying things
  function crumbs(x, y, n, col) { if (calm.matches) n = Math.min(n, 3); for (let k = 0; k < n; k++) bits.push({ k: 'crumb', x, y, vx: rnd(-150, 150), vy: rnd(-260, -60), r: rnd(2.2, 5), c: col || GU.pick(['#ff9cc0', '#ff9d2e', '#ffd28a', '#ff5f96'], Math.random), t: 0, life: rnd(420, 700) }); }
  function puffs(x, y, n, z) { const u = L ? clamp(L.heads[0].s / 150, .7, 1.35) : 1; for (let k = 0; k < n; k++) bits.push({ k: 'puff', x: x + rnd(-3, 3), y, vx: (k % 2 ? 1 : -1) * rnd(60, 190) * u, vy: rnd(-180, -90) * u, r: rnd(5, 12) * z * u, t: -k * 80, life: rnd(560, 760) }); }

  G.step = dt => {
    dt = Math.min(dt, 50); clock += dt; const h = dt / 1000;
    const sub = Math.max(1, Math.ceil(dt / 9));
    for (const q of list.concat(gone)) {
      if (q.wait > 0) { q.wait -= dt; continue; }
      for (let k = 0; k < sub; k++) {
        const e = h / sub, mo = q.leave ? 0 : 1; spring(q, 'up', mo, 260, 19, e); spring(q, 'plateUp', mo, 340, 20, e);
        let want = q.want; if (q.tg && !q.tg.back) want = Math.max(want, .75); if (q.mood === 'ooh') want = Math.max(want, .32); if (q.mood === 'lick') want = Math.max(want, .55); if (q.burpT > 0) want = Math.max(want, .5 + .12 * Math.sin(clock * .055)); if (q.shoutT > 0) want = Math.max(want, .8 * Math.abs(Math.sin(q.shoutT / 620 * Math.PI * 1.5)));
        if (q.chew > 0) { want *= 1 - .75 * Math.sin(Math.min(1, q.chew) * Math.PI); q.chew -= e * 11; }
        spring(q, 'open', want, 620, 27, e); q.open = clamp(q.open, -.12, 1.4); spring(q, 'sq', 0, 420, 13, e); q.sq = clamp(q.sq, -.28, .3); spring(q, 'bump', 0, 520, 15, e);
        const lean = q.mood === 'look' ? (L.side ? (q.x < L.W / 2 ? .13 : -.13) : clamp((L.W / 2 - q.x) / L.W, -.5, .5) * .22 + (q.i % 2 ? -.075 : .075)) : 0; spring(q, 'tilt', lean, 130, 14, e);
        q.jumpV -= 1900 * e; q.jump += q.jumpV * e; if (q.jump < 0) { q.jump = 0; if (q.jumpV < -120) q.sqV += Math.min(3.2, -q.jumpV * .009); q.jumpV = 0; }
        if (q.hatY > 0 || q.hatV > 0) { q.hatV -= 1500 * e; q.hatY += q.hatV * e; if (q.hatY <= 0) { q.hatY = 0; q.hatV = q.hatV < -160 ? -q.hatV * .32 : 0; } } spring(q, 'hatR', 0, 160, 7, e); if (q.hatY > 0) q.hatR += (q.hatRV || 0) * e * .3;
        if (!q.leave) { const s = slot(q.i), k2 = 1 - Math.exp(-e * 15); for (const z in s) q[z] += (s[z] - q[z]) * k2; }
        if (q.tg) tongueStep(q, e);
      }
      if (q.move && Math.abs(q.s - slot(q.i).s) < 2) q.move = 0;
      if (q.moodT > 0) { q.moodT -= dt; if (q.moodT <= 0 && q.moodFor) { q.mood = q.base; q.moodFor = 0; } }
      q.blink -= dt; if (q.blink < -130) q.blink = Math.random() < .2 ? 160 : rnd(1500, 4800);
      q.hmm = clamp(q.hmm + (q.mood === 'look' && q.want < .1 ? dt : -dt) / 110, 0, 1); for (const k of ['burpT', 'humT', 'shoutT', 'rumT']) if (q[k] > 0) q[k] -= dt; if (q.lick > 0) q.lick -= dt;
      q.loud = clamp((q.loud || 0) + (q.want > .9 && q.base !== 'full' ? 1 : -1) * dt / 110, 0, 1); q.pj = Math.max(0, q.pj - h * 2.2); q.puff = Math.max(0, q.puff - h * 3); q.bite = q.bitten ? Math.min(1, q.bite + h * 6) : 0;
      if (q.chip) { q.chip.t += dt; if (q.chip.t > 1250) q.chip = null; }
      if (q.humT > 0 && Math.random() < dt / 260) { const m = mouth(q); bits.push({ k: 'note', x: m.x, y: m.y - 14, vx: rnd(-30, 30), vy: -70, r: rnd(12, 17), c: q.c.c, t: 0, life: 900 }); }
    }
    gone = gone.filter(q => q.up > .02 || q.tg);
    for (const b of bits) { b.t += dt; if (b.t < 0) continue; if (b.k === 'hat') { b.vy += 1150 * h; b.r += b.vr * h; } else if (b.k === 'crumb') b.vy += 900 * h; else { b.vx *= 1 - 2 * h; b.vy *= 1 - 1.4 * h; } b.x += b.vx * h; b.y += b.vy * h; }
    bits = bits.filter(b => b.t < b.life);
  };
  function tongueStep(q, e) {
    const T = q.tg, m = mouth(q); T.t += e * 1000;
    if (T.back) { const k = Math.min(1, T.t / 150), z = k * k; T.x += (m.x - T.x) * Math.min(1, e * (8 + 60 * z)); T.y += (m.y - T.y) * Math.min(1, e * (8 + 60 * z)); if (T.t > 170 || Math.hypot(T.x - m.x, T.y - m.y) < 10) { q.tg = null; q.sqV += 2.6; q.openV -= 5; q.lick = 380; return; } }
    else { const k = 1 - Math.exp(-e * (T.t < 140 ? 24 : 46)); T.x += (T.tx - T.x) * k; T.y += (T.ty - T.y) * k; }
    const mx = (m.x + T.x) / 2, len = Math.hypot(T.x - m.x, T.y - m.y), my = (m.y + T.y) / 2 + Math.min(26, len * .06);        // the middle hangs and lags: rubber
    if (T.back) { const k = 1 - Math.exp(-e * 60); T.bx += (mx - T.bx) * k; T.by += (my - T.by) * k; T.bvx = T.bvy = 0; return; }
    T.bvx += ((mx - T.bx) * 420 - T.bvx * 15) * e; T.bvy += ((my - T.by) * 420 - T.bvy * 15) * e; T.bx += T.bvx * e; T.by += T.bvy * e;
  }

  // ---------- drawing
  const ell = (g, x, y, a, b, r) => { g.beginPath(); g.ellipse(x, y, Math.max(.1, a), Math.max(.1, b), r || 0, 0, TAU); };
  G.drawHeads = g => { if (!L) return; for (const q of gone) head(g, q); for (let i = list.length - 1; i >= 0; i--) head(g, list[i]); };
  function head(g, q) {
    if (q.up < .02 && q.wait > 0) return; const c = q.c, p = pose(q), S = p.S, o = q.open, lw = Math.max(2.2, S * .0165), d = gap(q);
    g.save(); g.beginPath(); g.rect(q.x - 2000, q.y - 3000, 4000, 3002); g.clip();
    g.translate(q.x + p.ox, q.y + p.oy); g.rotate(p.r); g.scale(p.kx, p.ky); g.lineJoin = g.lineCap = 'round';
    const X = u => (u - c.cx) * S, Y = v => (v - c.cut) * S, dpr = Math.min(3, Math.abs(g.getTransform ? g.getTransform().a : 2) || 2); const im = sprite(q.who, S * Math.min(2, Math.max(1, dpr))); const hmm = im && o <= .035 ? q.hmm : 0;
    if (!im) plain(g, q, S);
    else {
      const n = im.width, a = c.m[1], b = c.m[3], end = Math.min(1, c.cut + .06), hS = S;
      if (d > .002) {                                                 // jaw drop: everything above the mouth rises, the band beside the mouth is stretched to fill in
        g.drawImage(im, 0, 0, n, a * n, X(0), Y(-d), hS, a * S + .6);
        g.drawImage(im, 0, b * n, n, (end - b) * n, X(0), Y(b), hS, (end - b) * S);
        g.drawImage(im, 0, a * n, n, (b - a) * n, X(0), Y(a - d), hS, (b - a + d) * S + .6);
      } else g.drawImage(im, 0, 0, n, end * n, X(0), Y(0), hS, end * S);
      const skin = hmm > .3 && mend(q.who); if (skin) g.drawImage(skin.c, X(skin.x), Y(skin.y), skin.w * S, skin.w * S);
      if (hmm > .3) puzzled(g, q, S, lw, X, Y, hmm); else eyes(g, q, S, d, lw, X, Y);
    }
    if (c.chalk && im && o <= .035 && hmm <= .3) { g.lineWidth = lw * 2.1; g.strokeStyle = '#2a1510'; g.beginPath(); g.moveTo(X(.432), Y(.318)); g.bezierCurveTo(X(.455), Y(.398), X(.578), Y(.392), X(.608), Y(.288)); g.stroke(); }
    if (o > .035) jaw(g, q, S, d, lw, X, Y);
    else if (q.lick > 0) lips(g, q, S, lw, X, Y);
    g.restore();
    if (c.hat && q.hat) { const h = hatAt(q); g.save(); g.beginPath(); g.rect(q.x - 2000, q.y - 3000, 4000, 3002); g.clip(); hat(g, h.x, h.y, h.r, h.s * (q.hatY > 0 ? 1 + Math.min(.06, q.hatV * .0002) : 1)); g.restore(); }
    if (q.rumT > 0) { const u = 1 - q.rumT / 900, a = Math.sin(u * Math.PI); g.save(); g.globalAlpha = a; g.lineCap = g.lineJoin = 'round'; for (const s of [-1, 1]) for (const [w, col] of [[8.5, '#fffdf4'], [4, INK]]) { const x = q.x + s * S * (.30 + u * .05), y = q.y - S * .13; g.lineWidth = w * clamp(S / 170, .7, 1.3); g.strokeStyle = col; g.beginPath(); for (let k = 0; k <= 12; k++) { const z = k / 12; g[k ? 'lineTo' : 'moveTo'](x + s * (Math.sin(z * TAU * 1.5 + clock * .02) * S * .018), y + (z - .5) * S * .15); } g.stroke(); } g.restore(); }   // his tummy rumbles
    if (q.mood === 'ooh' && q.moodT > 0) { const z = 1 - q.moodT / q.moodFor, y0 = q.y - (c.cut + d) * S - 4, a = clamp(1 - z * 1.2, 0, 1); g.save(); g.globalAlpha = a; g.lineCap = 'round'; for (const s of [-1, 1]) for (let k = 0; k < 1; k++) { const an = -Math.PI / 2 + s * .62, r0 = S * (.40 + z * .08), r1 = r0 + S * .09, cy = q.y - S * .26; for (const [w, col] of [[9, INK], [5, '#ffe067']]) { g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(q.x + Math.cos(an) * r0, cy + Math.sin(an) * r0); g.lineTo(q.x + Math.cos(an) * r1, cy + Math.sin(an) * r1); g.stroke(); } } g.restore(); }
  }
  function eyes(g, q, S, d, lw, X, Y) {
    const busy = q.want > .3 || q.tg, happy = (q.base === 'full' && q.mood === 'full') || q.puff > .05 || q.humT > 0, shut = q.burpT > 0 || (q.mood === 'no'), bl = q.blink < 0 && !busy; if (!(happy || shut || bl)) return;
    for (const [u, v, a, b, col, r] of q.c.e) {
      g.save(); g.translate(X(u), Y(v - d)); g.rotate(r || 0); ell(g, 0, 0, a * S, b * S); g.fillStyle = col; g.fill();
      g.lineWidth = q.c.chalk ? lw * 1.9 : lw * 1.55; g.strokeStyle = q.c.chalk ? '#2a1510' : INK; const w = Math.max(.024, Math.min(a * .74, .046)) * S, k = happy ? -1 : 1; g.beginPath(); g.moveTo(-w, k * -.012 * S); g.quadraticCurveTo(0, k * .038 * S, w, k * -.012 * S); g.stroke(); g.restore();
    }
  }
  // 'not my number': a small crooked line for a mouth, one eye wide and one narrow, both on the piece
  function puzzled(g, q, S, lw, X, Y, k) {
    const c = q.c, h = SHUT[q.who], ink = c.chalk ? '#2a1510' : INK, [mx, my, mw, mr] = h.at, wave = Math.sin(clock * .011 + q.ph) * .004; g.save(); g.translate(X(mx), Y(my)); g.rotate(mr); g.scale(k, 1); g.lineCap = 'round'; g.beginPath(); g.moveTo(-mw * 1.2 * S, .010 * S);
    g.bezierCurveTo(-mw * .5 * S, (-.020 + wave) * S, mw * .3 * S, (.012 - wave) * S, mw * 1.2 * S, -.010 * S); g.lineWidth = lw * (c.chalk ? 1.9 : 1.35); g.strokeStyle = ink; g.stroke(); g.restore();
    const blink = q.blink < 0; (h.eyes || c.e).forEach(([u, v, a, b, col, r], i) => {
      g.save(); g.translate(X(u), Y(v)); g.rotate(r || 0); ell(g, 0, 0, a * S * 1.04, b * S * 1.04); g.fillStyle = col; g.fill(); const w = clamp(a * .82, .026, .054) * S, t = clamp(b * (i ? .72 : .95), i ? .028 : .036, i ? .044 : .064) * S; let gx = 0, gy = .5; if (eyeOn) { const dx = eyeOn[0] - q.x, dy = eyeOn[1] - q.y, l = Math.hypot(dx, dy) || 1; gx = dx / l; gy = dy / l; }
      g.lineCap = 'round'; g.strokeStyle = ink; if (blink) { g.beginPath(); g.moveTo(-w, 0); g.lineTo(w, 0); g.lineWidth = lw * 1.5; g.stroke(); g.restore(); return; }
      if (c.chalk) { ell(g, gx * w * .4, gy * w * .35, w * .62, t * 1.05); g.fillStyle = ink; g.fill(); g.restore(); return; }
      ell(g, 0, 0, w, t); g.fillStyle = '#fff'; g.fill(); g.save(); g.clip(); const p = Math.min(w, .040 * S) * .62; g.beginPath(); g.arc(gx * w * .42, gy * t * .42, p, 0, TAU); g.fillStyle = '#2a120c'; g.fill(); g.beginPath(); g.arc(gx * w * .42 - p * .3, gy * t * .42 - p * .4, p * .32, 0, TAU); g.fillStyle = '#fff'; g.fill(); g.restore();
      ell(g, 0, 0, w, t); g.lineWidth = lw * 1.1; g.stroke(); if (i) { g.beginPath(); g.moveTo(-w * 1.05, -t * .34); g.lineTo(w * 1.05, -t * .46); g.lineTo(w * .7, -t * .98); g.lineTo(-w * .7, -t * .98); g.closePath(); g.fillStyle = col; g.fill(); g.beginPath(); g.moveTo(-w * 1.12, -t * .34); g.lineTo(w * 1.12, -t * .46); g.lineWidth = lw * 1.25; g.stroke(); } g.restore();
    });
  }
  // the mouth: grows out of the painted one, a flat smile on top and a round bowl below
  function shape(g, w, h, flat) { const a = w / 2, t = -h / 2, b = h / 2; g.beginPath(); g.moveTo(-a, t + h * .26 * flat); g.bezierCurveTo(-a * .82, t - h * .06, a * .82, t - h * .06, a, t + h * .26 * flat); g.bezierCurveTo(a * 1.12, t + h * .66, a * .66, b, 0, b); g.bezierCurveTo(-a * .66, b, -a * 1.12, t + h * .66, -a, t + h * .26 * flat); g.closePath(); }
  function jaw(g, q, S, d, lw, X, Y) {
    const c = q.c, m = c.m, o = clamp(q.open, 0, 1.4), w = (m[2] - m[0]) * S * lerp(1.04, c.w, Math.min(1, o)) + lw, top = Y(m[1] - d) - lw * .5, bot = Y(m[3]) + lw * .5, h = bot - top, r = (c.r || 0) * (1 - .5 * Math.min(1, o)), x = X((m[0] + m[2]) / 2);
    g.save(); g.globalAlpha = clamp((o - .035) * 14, 0, 1); g.translate(x, (top + bot) / 2); g.rotate(r); const flat = lerp(1, .85, Math.min(1, o));
    shape(g, w, h, flat); g.fillStyle = THROAT; g.fill(); g.save(); g.clip();
    ell(g, 0, h * .02, w * .33, h * .30); g.fillStyle = '#3f0a1d'; g.fill();
    const wag = Math.sin(clock * .012 + q.ph) * h * .02;
    ell(g, 0, h * .5 + wag, w * .40, h * .36); g.fillStyle = TONGUE; g.fill(); g.lineWidth = lw * .7; g.strokeStyle = '#d2405c'; g.stroke();
    g.beginPath(); g.moveTo(0, h * .22 + wag); g.lineTo(0, h * .42 + wag); g.lineWidth = lw * .7; g.strokeStyle = '#e05a72'; g.stroke();
    g.fillStyle = '#fffaf0'; g.strokeStyle = INK; g.lineWidth = lw * .6; const y0 = -h / 2;
    if (c.teeth === 'flat') { g.beginPath(); g.moveTo(-w * .42, y0 - 4); g.quadraticCurveTo(-w * .36, y0 + h * .17, 0, y0 + h * .17); g.quadraticCurveTo(w * .36, y0 + h * .17, w * .42, y0 - 4); g.closePath(); g.fill(); g.stroke(); }
    if (c.teeth === 'fangs') for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * w * .39, y0 + h * .02); g.lineTo(s * w * .29, y0 + h * .3); g.lineTo(s * w * .17, y0 - h * .02); g.closePath(); g.fill(); g.stroke(); }
    if (c.teeth === 'buck') for (const s of [-1, 1]) { const x1 = -w * .12 + s * w * .085, tw = w * .078, th = h * .25; g.beginPath(); g.moveTo(x1 - tw, y0 - 3); g.lineTo(x1 - tw, y0 + th * .7); g.quadraticCurveTo(x1 - tw, y0 + th, x1, y0 + th); g.quadraticCurveTo(x1 + tw, y0 + th, x1 + tw, y0 + th * .7); g.lineTo(x1 + tw, y0 - 3); g.closePath(); g.fill(); g.stroke(); }
    g.restore(); shape(g, w, h, flat); g.lineWidth = lw * (c.chalk ? 1.9 : 1.5); g.strokeStyle = c.chalk ? '#2a1510' : INK; g.stroke(); g.restore();
  }
  function lips(g, q, S, lw, X, Y) {                                  // a quick lick along the lip after a good bite
    const m = q.c.m, t = clamp(q.lick / 900, 0, 1), a = Math.sin(t * Math.PI * 3) * .8, x = X((m[0] + m[2]) / 2) + a * (m[2] - m[0]) * S * .5, y = Y(m[3]) - Math.abs(a) * S * .035; g.save(); g.globalAlpha = Math.min(1, q.lick / 120); ell(g, x, y, S * .032, S * .026, a * .5); g.fillStyle = TONGUE; g.fill(); g.lineWidth = lw; g.strokeStyle = T_INK; g.stroke(); g.restore();
  }
  function plain(g, q, S) {                                           // picture not here yet
    const c = q.c, y = -(c.cut - .27) * S - gap(q) * S * .5; ell(g, 0, y, S * .25, S * .24 + gap(q) * S * .5); g.fillStyle = c.f; g.fill(); g.lineWidth = Math.max(3, S * .02); g.strokeStyle = INK; g.stroke();
    for (const s of [-1, 1]) { ell(g, s * S * .085, y - S * .06 - gap(q) * S * .4, S * .026, S * .034); g.fillStyle = INK; g.fill(); }
    if (q.open <= .035) { g.beginPath(); g.moveTo(-S * .06, y + S * .05); g.quadraticCurveTo(0, y + S * .11, S * .06, y + S * .05); g.stroke(); }
  }
  function hat(g, x, y, r, s) {
    g.save(); g.translate(x, y); g.rotate(r); g.lineJoin = g.lineCap = 'round'; const w = s * .5, h = s * 1.12, ln = Math.max(2.2, s * .085);
    const cone = () => { g.beginPath(); g.moveTo(-w, s * .04); g.quadraticCurveTo(0, s * .3, w, s * .04); g.lineTo(s * .05, -h); g.quadraticCurveTo(0, -h - s * .05, -s * .05, -h); g.closePath(); };
    cone(); g.fillStyle = '#7c6cf0'; g.fill(); g.save(); g.clip(); g.strokeStyle = '#ffd84d'; g.lineWidth = s * .12; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-w, -h * (.02 + k * .33) + s * .22); g.lineTo(w, -h * (.24 + k * .33) + s * .1); g.stroke(); }
    g.fillStyle = 'rgba(40,20,110,.28)'; g.beginPath(); g.moveTo(w * .25, s * .4); g.lineTo(0, -h * 1.1); g.lineTo(w * 1.4, s * .4); g.fill(); g.restore(); cone(); g.lineWidth = ln; g.strokeStyle = INK; g.stroke();
    ell(g, 0, -h - s * .03, s * .155, s * .155); g.fillStyle = '#ffe067'; g.fill(); g.stroke(); ell(g, -s * .05, -h - s * .08, s * .04, s * .035); g.fillStyle = '#fff'; g.fill(); g.restore();
  }

  // ---------- plates
  G.drawPlates = g => { if (!L) return; for (const q of gone) if (!q.leave || q.plateUp > .03) plate(g, q); for (const q of list) if (q.wait <= 0) plate(g, q); };
  function dish(g, q, a, b, bite) {                                   // an ellipse with bites out of its right edge, as rays from the middle
    g.beginPath(); const N = 64; for (let k = 0; k <= N; k++) {
      const an = k / N * TAU, cx = Math.cos(an), sy = Math.sin(an); let r = 1; if (bite > 0) for (const ba of [-.95, -.5, -.05]) { const bx = Math.cos(ba) * 1.04, by = Math.sin(ba) * 1.04, br = .27 * bite, dt = cx * bx + sy * by, cc = bx * bx + by * by - br * br, D = dt * dt - cc; if (D > 0) { const hit = dt - Math.sqrt(D); if (hit > 0 && hit < r) r = hit; } }
      g[k ? 'lineTo' : 'moveTo'](cx * r * a, sy * r * b);
    } g.closePath();
  }
  function plate(g, q) {
    const u = q.plateUp; if (u < .12) return; const t = clock / 1000, jig = q.pj > 0 ? Math.sin(clock * .045) * q.pj : 0, x = q.px + jig * 3, y = q.py - (1 - Math.min(1.2, u)) * 16 * (q.leave ? -1 : 1), k = Math.max(.05, u) * (1 + q.bump * .12), full = q.base === 'full', ln = L.big ? 3.5 : 3;
    g.save(); g.translate(x, y); g.rotate(jig * .05); g.scale(k, k); g.lineJoin = 'round';
    ell(g, 0, q.ry * .34, q.rx * 1.03, q.ry * .95); g.fillStyle = 'rgba(70,30,50,.22)'; g.fill();
    g.save(); g.translate(0, ln * 1.35); dish(g, q, q.rx, q.ry, q.bite); g.fillStyle = '#d9c5a4'; g.fill(); g.lineWidth = ln; g.strokeStyle = LINE; g.stroke(); g.restore();
    dish(g, q, q.rx, q.ry, q.bite); g.fillStyle = CREAM; g.fill(); g.lineWidth = ln; g.strokeStyle = LINE; g.stroke();
    g.save(); g.scale(.895, .87); dish(g, q, q.rx, q.ry, q.bite * 1.12); g.lineWidth = ln * 1.25; g.strokeStyle = q.c.c; g.stroke(); g.restore();
    ell(g, 0, q.ry * .06, q.rx * .76, q.ry * .7); g.fillStyle = full ? '#fff1c4' : '#ffffff'; g.fill();
    if (full) { g.fillStyle = '#ff9d2e'; for (const [a, b, r] of [[-.6, .32, 2.6], [.55, -.3, 2.2], [.62, .3, 3], [-.52, -.35, 1.8]]) { ell(g, a * q.rx, b * q.ry, r, r * .8); g.fill(); } }
    g.restore(); q.nx = x; q.ny = y; q.nk = k; if (!loud(q)) number(g, q, x, y, k);
  }
  // while somebody eats, his number is the running count: bigger, outlined, and painted over tongue and flying strips (scene.front calls this)
  const loud = q => !q.leave && (!!q.tg || q.loud > .02);
  G.drawNumbers = g => { if (!L) return; for (const q of list) if (q.wait <= 0 && q.plateUp > .15 && loud(q) && q.nk) number(g, q, q.nx, q.ny, q.nk * (1 + .22 * q.loud)); };
  function number(g, q, x, y, k) {
    if (!q.text) return; const s = q.text, full = q.base === 'full', bx = q.bitten ? -q.rx * .1 : 0; g.save(); g.translate(x, y); g.scale(k * (1 + q.bump * .3), k * (1 + q.bump * .3)); g.lineJoin = g.lineCap = 'round';
    if (s === '=') { const w = q.ry * .62; for (const [lw, col] of (loud(q) ? [[q.ry * .56, CREAM], [q.ry * .3, LINE]] : [[q.ry * .3, LINE]])) { g.lineWidth = lw; g.strokeStyle = col; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(-w, d * q.ry * .27); g.lineTo(w, d * q.ry * .27); g.stroke(); } } g.restore(); return; }
    let f = q.ry * 1.72; g.font = '900 ' + f + 'px ' + G.FONT; const w = g.measureText(s).width, room = q.rx * 1.5; if (w > room) { f *= room / w; g.font = '900 ' + f + 'px ' + G.FONT; }
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const by = f * .355; if (loud(q)) { g.lineWidth = f * .26; g.strokeStyle = CREAM; g.strokeText(s, bx, by); } g.fillStyle = full ? '#b98a4e' : '#3d1d10'; g.fillText(s, bx, by); g.restore();
  }

  // ---------- tongues, chips, flying hats: the top layer
  G.drawTongues = g => {
    if (!L) return; for (const q of gone) if (q.tg) tongue(g, q); for (const q of list) if (q.tg) tongue(g, q);
    for (const b of bits) if (b.t >= 0) bit(g, b);
    for (const q of list) if (q.chip) chip(g, q);
  };
  function tongue(g, q) {
    const T = q.tg, m = mouth(q), S = q.s * q.c.z, len = Math.hypot(T.x - m.x, T.y - m.y); if (len < 3) return; const w0 = clamp(S * .072, 7.5, 16), thin = clamp(1 - len / 1500, .6, 1), tipR = w0 * 1.28, N = 18, L1 = [], R1 = [];
    const cx = 2 * T.bx - (m.x + T.x) / 2, cy = 2 * T.by - (m.y + T.y) / 2, P = t => { const a = 1 - t; return [a * a * m.x + 2 * a * t * cx + t * t * T.x, a * a * m.y + 2 * a * t * cy + t * t * T.y]; };
    const mid = []; for (let k = 0; k <= N; k++) { const t = k / N, p = P(t), n = P(Math.min(1, t + .01)), o = P(Math.max(0, t - .01)), dx = n[0] - o[0], dy = n[1] - o[1], l = Math.hypot(dx, dy) || 1, w = w0 * lerp(.62, lerp(thin, 1, t * t * t), Math.min(1, t * 7)) * (1 + .05 * Math.sin(t * 9 - clock * .03)); L1.push([p[0] - dy / l * w, p[1] + dx / l * w]); R1.push([p[0] + dy / l * w, p[1] - dx / l * w]); mid.push(p); }
    const e = P(.97), an = Math.atan2(T.y - e[1], T.x - e[0]), ink = Math.max(3, S * .02);
    const body = () => { g.beginPath(); L1.forEach((p, k) => g[k ? 'lineTo' : 'moveTo'](p[0], p[1])); for (let k = N; k >= 0; k--) g.lineTo(R1[k][0], R1[k][1]); g.closePath(); }, tip = () => { ell(g, T.x, T.y, tipR * 1.12, tipR, an); };
    g.save(); g.lineJoin = g.lineCap = 'round'; g.lineWidth = ink * 2; g.strokeStyle = T_INK; body(); g.stroke(); tip(); g.stroke();   // outline first, colour on top: one clean shape
    const gr = g.createLinearGradient(m.x, m.y, m.x + (T.x - m.x) * .3, m.y + (T.y - m.y) * .3); gr.addColorStop(0, '#c93a58'); gr.addColorStop(.5, TONGUE); gr.addColorStop(1, TONGUE); g.fillStyle = gr; body(); g.fill(); tip(); g.fill();
    g.beginPath(); mid.forEach((p, k) => { if (k > 0) g[k > 1 ? 'lineTo' : 'moveTo'](p[0], p[1]); }); g.lineWidth = w0 * .24; g.strokeStyle = T_DARK; g.stroke();
    g.beginPath(); for (let k = 2; k < N - 1; k++) { const p = [lerp(mid[k][0], R1[k][0], .55), lerp(mid[k][1], R1[k][1], .55)]; g[k > 2 ? 'lineTo' : 'moveTo'](p[0], p[1]); } g.lineWidth = w0 * .24; g.strokeStyle = T_LIGHT; g.stroke();
    ell(g, T.x - tipR * .35, T.y - tipR * .4, tipR * .32, tipR * .2, -.5); g.fillStyle = '#ffd9de'; g.fill(); g.restore();
  }
  function chip(g, q) {
    const c = q.chip, t = c.t, k = t < 200 ? 1 + 2.2 * Math.pow(t / 200 - 1, 3) + 1.2 * Math.pow(t / 200 - 1, 2) : t > 1080 ? Math.max(0, 1 - (t - 1080) / 170) : 1 + .02 * Math.sin(t * .012), f = L.big ? 38 : 27; if (k <= 0) return;
    g.save(); g.font = '900 ' + f + 'px ' + G.FONT; const a = g.measureText(c.a).width, p = f * .95, b = g.measureText(c.b).width, w = a + p + b + f * 1.05, h = f * 1.5, x = clamp(q.px, w / 2 + 8, L.W - w / 2 - 8), y = q.py + q.ry + h * .5 + 9 - Math.min(1, t / 900) * 5;
    g.translate(x, y); g.scale(k, k); g.lineJoin = g.lineCap = 'round'; const bx = clamp(q.px - x, -w / 2 + h * .5, w / 2 - h * .5);
    const box = () => { const r = h / 2, l = -w / 2, tt = -h / 2; g.beginPath(); g.moveTo(l + r, tt); g.lineTo(bx - 9, tt); g.lineTo(bx, tt - 10); g.lineTo(bx + 9, tt); g.lineTo(-l - r, tt); g.arc(-l - r, 0, r, -Math.PI / 2, Math.PI / 2); g.lineTo(l + r, -tt); g.arc(l + r, 0, r, Math.PI / 2, Math.PI * 1.5); g.closePath(); };
    g.save(); g.translate(0, 4); box(); g.fillStyle = 'rgba(70,30,50,.28)'; g.fill(); g.restore(); box(); g.fillStyle = '#fffdf4'; g.fill(); g.lineWidth = L.big ? 4.5 : 3.5; g.strokeStyle = LINE; g.stroke();
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; const y0 = f * .355, x0 = -(a + p + b) / 2; g.fillStyle = '#e8447a'; g.fillText(c.a, x0, y0); g.fillStyle = '#f08a12'; g.fillText(c.b, x0 + a + p, y0);
    const cx = x0 + a + p / 2, r = f * .2; g.lineWidth = f * .15; g.strokeStyle = LINE; g.beginPath(); g.moveTo(cx - r, 0); g.lineTo(cx + r, 0); g.moveTo(cx, -r); g.lineTo(cx, r); g.stroke(); g.restore();
  }
  function bit(g, b) {
    const u = b.t / b.life; g.save();
    if (b.k === 'hat') hat(g, b.x, b.y, b.r, b.s);
    else if (b.k === 'crumb') { g.globalAlpha = u > .7 ? (1 - u) / .3 : 1; ell(g, b.x, b.y, b.r, b.r); g.fillStyle = b.c; g.fill(); g.lineWidth = 1.6; g.strokeStyle = LINE; g.stroke(); }
    else if (b.k === 'puff') {                                        // a burp is a string of bubbles that pop
      const r = b.r * Math.min(1, .35 + u * 1.6), pop = clamp((u - .84) / .16, 0, 1);
      if (pop > 0) { g.globalAlpha = 1 - pop; g.lineCap = 'round'; for (const [w, c] of [[5, '#4f8a4a'], [2.4, '#fff']]) { g.lineWidth = w; g.strokeStyle = c; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + b.r, d = r * (1 + pop * .35); g.moveTo(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d); g.lineTo(b.x + Math.cos(a) * d * 1.3, b.y + Math.sin(a) * d * 1.3); } g.stroke(); } }
      else { const wob = Math.sin(b.t * .02 + b.r) * .08; ell(g, b.x, b.y, r * (1 + wob), r * (1 - wob)); g.fillStyle = 'rgba(214,247,190,.72)'; g.fill(); g.lineWidth = Math.max(2, r * .16); g.strokeStyle = '#4f8a4a'; g.stroke(); ell(g, b.x - r * .35, b.y - r * .4, r * .24, r * .16, -.6); g.fillStyle = '#fff'; g.fill(); }
    }
    else if (b.k === 'note') { g.globalAlpha = clamp((1 - u) * 2, 0, 1); g.translate(b.x + Math.sin(b.t * .008) * 6, b.y); g.rotate(-.15); const r = b.r; g.lineJoin = g.lineCap = 'round'; const nt = () => { g.beginPath(); g.ellipse(-r * .25, r * .5, r * .34, r * .26, -.3, 0, TAU); g.moveTo(r * .06, r * .45); g.lineTo(r * .06, -r * .6); g.quadraticCurveTo(r * .3, -r * .3, r * .5, -r * .25); }; nt(); g.lineWidth = r * .55; g.strokeStyle = '#fff'; g.stroke(); nt(); g.lineWidth = r * .2; g.strokeStyle = g.fillStyle = b.c; g.stroke(); ell(g, -r * .25, r * .5, r * .34, r * .26, -.3); g.fill(); }
    g.restore();
  }
  G.look = i => list[i];                                             // for tests and the dev page
})();
