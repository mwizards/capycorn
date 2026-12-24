// ui.js: the clay buttons over the table and the friends screen (3.14). Reads the save, never writes it. OWNER: screens lane.
//   GU.ui.start(root, onIntent)   root = #gu-ui. Sends {t:'home'} {t:'mute'} {t:'again'} {t:'friends', open}
//   friends(sv | null)            open or refresh, or close
//   again(bool)  mute(bool)       show the round arrow; which picture the sound button wears
//   maker()                       not in version one: does nothing
//   place(L)                      puts the four buttons where the layout wants them (L.btn)
//   Extra: bump(fact, stage)      a friend has hopped into the friends button: it jumps and wears that friend
//          spot() -> {x, y}       middle of the friends button, where friends hop to
//          isOpen                 the friends screen is up
(function () {
  const GU = globalThis.GU = globalThis.GU || {}, U = GU.ui = { isOpen: false }, T = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), INK = '#4b2b1c', FONT = 'px ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  let root = null, send = null, E = {}, sv = null, face = '2x2', faceStage = 1;
  const calm = () => !!GU.reduced || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const snd = (n, o) => { try { if (GU.audio && GU.audio.play) GU.audio.play(n, o); } catch (e) {} };
  const emit = i => { if (send) send(i); };
  const stageOf = f => { const r = sv && sv.facts && sv.facts[f]; return r ? clamp(r.top || r.s || 0, 0, 4) : 0; };
  const all = () => (GU.learn && GU.learn.ALL) || [];

  // ---------------------------------------------------------------- drawn pictures
  const K = ` stroke="${INK}" stroke-width="4.4" stroke-linejoin="round" stroke-linecap="round"`, svg = b => `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">${b}</svg>`, p = (d, fill) => `<path d="${d}" fill="${fill || 'none'}"${K}/>`;
  const line = (d, w, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`, two = (d, c) => line(d, 17, INK) + line(d, 9, c);
  const HORN = 'M8 24h11L34 11q3-2 3 2v38q0 4-3 2L19 40H8q-3 0-3-3V27q0-3 3-3z';
  const ICON = {
    home: svg(p('M12 33v21q0 5 5 5h30q5 0 5-5V33z', '#fff8e6') + p('M26 59V47q0-6 6-6t6 6v12z', '#d98d4f') + p('M6 34L29 11q3-3 6 0l23 23q2 4-3 4H9q-5 0-3-4z', '#f0745a') + line('M19 28l10-10', 3.4, '#ffffffa6')),
    sound: svg(p(HORN, '#5cc487') + line('M46 23q6 9 0 18M53 15q12 17 0 34', 5.6, INK) + line('M11 29h7', 3.4, '#ffffff99')), mute: svg(p(HORN, '#c9b8a2') + line('M46 25l13 14M59 25L46 39', 6.4, INK)),
    again: svg(two('M48.500 41A17.500 17.500 0 1 1 41 19', '#fff8e6') + p('M36 30.500q-2.500-.500-1-3L48 9q2-2.500 3 .500l4 20q.500 3-2.500 2.700z', '#fff8e6') + line('M40 23.500l1.600 1.200', 7.500, '#fff8e6')), close: svg(two('M18 18l28 28M46 18L18 46', '#fff8e6'))
  };
  const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };
  // fires on the finger's lift, not on 'click': the page swallows touch defaults and a swallowed touch never clicks on an iPhone
  function button(parent, cls, icon, label, fn) {
    const b = el('button', 'gu-btn ' + cls, parent, icon); b.type = 'button'; b.setAttribute('aria-label', label); let id = null;
    const inside = e => { const r = b.getBoundingClientRect(); return e.clientX > r.left - 14 && e.clientX < r.right + 14 && e.clientY > r.top - 14 && e.clientY < r.bottom + 14; };
    const up = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('gu-down'); if (e.type === 'pointerup' && inside(e)) fn(); };
    b.addEventListener('pointerdown', e => { e.stopPropagation(); if (e.button > 0 || id !== null && !e.isPrimary) return; if (e.cancelable) e.preventDefault(); id = e.pointerId; try { b.setPointerCapture(id); } catch (x) {} b.classList.add('gu-down'); snd('tap'); });
    b.addEventListener('pointermove', e => { if (e.pointerId === id) b.classList.toggle('gu-down', inside(e)); }); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('contextmenu', e => e.preventDefault());
    for (const t of ['touchstart', 'touchmove', 'touchend']) b.addEventListener(t, e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
    b.addEventListener('click', e => { e.stopPropagation(); if (e.detail === 0) { snd('tap'); fn(); } });          // screen readers and keys
    return b;
  }

  U.start = (r, onIntent) => {
    root = r; send = onIntent; root.classList.add('gu-ui'); root.textContent = '';
    E.home = button(root, 'gu-home', ICON.home, 'Home', () => emit({ t: 'home' })); E.sound = button(root, 'gu-sound', ICON.sound, 'Sound', () => emit({ t: 'mute' }));
    E.pals = button(root, 'gu-pals', '', 'Jelly friends', () => emit({ t: 'friends', open: true })); E.face = el('canvas', '', E.pals); E.face.width = E.face.height = 144;
    E.pals.addEventListener('animationend', () => E.pals.classList.remove('gu-bump'));
    E.again = button(root, 'gu-again', ICON.again, 'Again', () => emit({ t: 'again' })); E.probe = el('div', 'gu-probe', root);
    E.friends = el('div', 'gu-friends', root); E.friends.setAttribute('role', 'dialog'); E.friends.setAttribute('aria-modal', 'true'); E.friends.setAttribute('aria-label', 'Jelly friends'); E.friends.setAttribute('aria-hidden', 'true');
    E.cv = el('canvas', '', E.friends); E.close = button(E.friends, 'gu-close', ICON.close, 'Back to the table', shut); E.say = el('div', 'gu-say', E.friends); E.say.setAttribute('aria-live', 'polite');
    E.cv.addEventListener('pointerdown', down); E.cv.addEventListener('pointermove', drag); E.cv.addEventListener('pointerup', lift); E.cv.addEventListener('pointercancel', () => { hand = null; });
    for (const t of ['touchstart', 'touchmove']) E.friends.addEventListener(t, e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', keys, true); window.addEventListener('resize', fit); window.addEventListener('orientationchange', () => setTimeout(fit, 250));
    const s = GU.game && GU.game.sv; if (s) U.wear(s); else drawFace();
  };
  // the button wears the friend that grew last
  U.wear = s => { const got = all().filter(f => s.facts && s.facts[f] && s.facts[f].top > 0); if (got.length) { face = got.sort((a, b) => s.facts[b].up - s.facts[a].up)[0]; faceStage = s.facts[face].top; } drawFace(); };
  function drawFace() {
    const g = E.face && E.face.getContext('2d'); if (!g) return; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 144, 144);
    if (GU.buddies) GU.buddies.draw(g, 72, 124, 96, face, { t: 1, stage: 4 });
    else { g.fillStyle = '#ff7dab'; g.strokeStyle = INK; g.lineWidth = 7; g.beginPath(); g.ellipse(72, 78, 44, 40, 0, 0, T); g.fill(); g.stroke(); g.fillStyle = INK; for (const x of [58, 86]) { g.beginPath(); g.arc(x, 72, 6, 0, T); g.fill(); } }
  }
  U.bump = (f, stage) => { if (!E.pals) return; if (f) { face = f; faceStage = stage || 1; drawFace(); } E.pals.classList.remove('gu-bump'); void E.pals.offsetWidth; E.pals.classList.add('gu-bump'); };
  U.spot = () => { if (!E.pals) return null; const a = E.pals.getBoundingClientRect(), b = root.getBoundingClientRect(); return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height / 2 }; };
  U.place = L => { for (const k in L.btn) { const e = E[k], q = L.btn[k], v = [q.x, q.y, q.w].join(); if (!e || e.dataset.at === v) continue; e.dataset.at = v; e.style.left = q.x + 'px'; e.style.top = q.y + 'px'; e.style.width = e.style.height = q.w + 'px'; } };
  U.again = on => { if (E.again) E.again.classList.toggle('gu-show', !!on); };
  U.mute = on => { if (!E.sound) return; E.sound.classList.toggle('gu-off', !!on); E.sound.innerHTML = on ? ICON.mute : ICON.sound; E.sound.setAttribute('aria-pressed', String(!on)); };   // pressed = the sound is on
  // while the friends are up, everything they cover is out of reach for keys and screen readers. The sound button stays in sight, so it stays usable
  const cover = on => { for (const e of [E.home, E.pals, E.again, document.getElementById('gu-canvas')]) if (e) { e.inert = on; if (on) e.setAttribute('aria-hidden', 'true'); else e.removeAttribute('aria-hidden'); } };
  let from = null;
  U.maker = () => {};

  // ---------------------------------------------------------------- the friends screen
  // a sweet shop: a striped awning, 36 little rooms in the order the facts open, and a table below where one friend's jelly counts itself
  const PLACE = [
    { sky: ['#8fd6f2', '#e2f6df'], hill: '#9ad977', hill2: '#7cc45d', jelly: ['#ff9cc0', '#ff5f96', '#c93a70', '#5a1f3a'] },
    { sky: ['#9fe3ee', '#e6f7d8'], hill: '#5fc3d8', hill2: '#3fa7c4', jelly: ['#d3f58a', '#8fd444', '#4f9a2c', '#24511b'] },
    { sky: ['#4a3f96', '#8d7bd6'], hill: '#6f5fc0', hill2: '#57489f', jelly: ['#aebfff', '#6d7df0', '#4350b8', '#2b2560'] }];
  const placeOf = f => { const P = GU.learn && GU.learn.PLACES; return P ? Math.max(0, P.findIndex(l => l.includes(f))) : 0; };
  let F = null, raf = 0, last = 0, clock = 0, back = null, hand = null, known = null, cursor = null;
  const show = {};                                                    // what is on the table: {f, met, turn, n, len, k, next, done, t}
  const st = new Map();                                               // each friend's body: {h height, v speed, sq squash, sv, wait, in, gulp, off, spark}
  const bits = [];                                                    // confetti

  function safe() { const c = getComputedStyle(E.probe), n = k => parseFloat(c[k]) || 0; return { t: n('paddingTop'), r: n('paddingRight'), b: n('paddingBottom'), l: n('paddingLeft') }; }
  function plan(W, H, s) {
    const side = W > H && H < 480, wide = W > H, big = Math.min(W, H) >= 700, cols = wide ? 9 : 6, rows = 36 / cols, P = { W, H, side, wide, big, cols, rows, s };
    const edge = big ? 14 : 10, top = s.t + (side ? 50 : big ? 66 : 60), m = big ? 26 : side ? 12 : 9;
    let x0 = s.l + m, x1 = W - s.r - m, y0 = top + (side ? 10 : 12), y1;
    if (side) { const w = clamp(W * .29, 180, 260); P.panel = { x: W - s.r - w, y: 0, w: w + s.r, h: H, iw: w }; x1 = P.panel.x - m; y1 = H - Math.max(8, s.b); }
    else {
      let h = (big ? wide ? 200 : 300 : H < 720 ? 188 : 214) + s.b * .7; const foot = big ? 20 : 14;
      h += clamp(H - h - foot - y0 - rows * Math.min((x1 - x0) / cols, big ? 150 : 96) * 1.3, 0, big ? 150 : 90);           // room left over goes to the table
      P.panel = { x: 0, y: H - h, w: W, h, iw: W }; y1 = H - h - foot;
    }
    const gap = P.gap = big ? 8 : 4, cw = Math.min((x1 - x0) / cols, big ? 150 : 96), ch = Math.min((y1 - y0) / rows, cw * 1.3);
    P.cw = cw; P.ch = ch; P.x = (x0 + x1) / 2 - cols * cw / 2; P.y = y0 + Math.max(0, (y1 - y0 - rows * ch) / 2); P.top = top; P.edge = edge;
    P.size = Math.min((cw - gap - 5) / 1.24, (ch - gap - 10) / 1.12); P.foot = Math.max(6, ch * .11);
    const q = P.panel;                                                // the table: friend, jelly, words
    if (side) { P.pal = { x: q.x + q.iw / 2, y: Math.max(140, H * .4), s: clamp(H * .22, 66, 96) }; P.jelly = { x: q.x + q.iw / 2, y: H * .625, w: q.iw - 40, h: H * .36 }; P.words = { x: q.x + q.iw / 2, y: H - Math.max(30, s.b + 20), s: Math.min(34, q.iw / 6) }; }
    else if (wide) { P.pal = { x: W * .17, y: q.y + q.h - 34 - s.b * .7, s: 128 }; P.jelly = { x: W * .4, y: q.y + (q.h - s.b * .7) * .53, w: W * .25, h: q.h - s.b * .7 - 52 }; P.words = { x: W * .74, y: q.y + (q.h - s.b * .7) * .54, s: Math.min(72, W * .062) }; }
    else { const h = q.h - s.b * .7, k = big ? 1.5 : 1; P.pal = { x: W * .2, y: q.y + h * .66, s: Math.min(W * .24, h * .48) }; P.jelly = { x: W * .64, y: q.y + h * .4, w: W * .54, h: h * .54 }; P.words = { x: W * .6, y: q.y + h - 34 * k, s: Math.min(W * .115, 40 * k) }; }
    return P;
  }
  const cell = i => ({ x: F.x + (i % F.cols) * F.cw, y: F.y + Math.floor(i / F.cols) * F.ch });
  const feet = i => { const c = cell(i); return { x: c.x + F.cw / 2, y: c.y + F.ch - F.gap / 2 - F.foot }; };
  const at = (x, y) => { const c = Math.floor((x - F.x) / F.cw), r = Math.floor((y - F.y) / F.ch); return c < 0 || r < 0 || c >= F.cols || r >= F.rows ? -1 : r * F.cols + c; };
  const rr = (g, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

  function fit() {
    if (!U.isOpen || !E.cv) return; const W = root.clientWidth || innerWidth, H = root.clientHeight || innerHeight, d = Math.min(devicePixelRatio || 1, 2);
    F = plan(W, H, safe()); F.d = d; E.cv.width = Math.round(W * d); E.cv.height = Math.round(H * d); back = document.createElement('canvas'); back.width = E.cv.width; back.height = E.cv.height; paint();
  }
  // everything that does not move, painted once: wall, shop, rooms, faint shapes, awning, table
  function paint() {
    const g = back.getContext('2d'), { W, H } = F, q = F.panel; g.setTransform(F.d, 0, 0, F.d, 0, 0); g.lineJoin = g.lineCap = 'round';
    let c = g.createLinearGradient(0, 0, 0, H); c.addColorStop(0, '#ffe3c2'); c.addColorStop(1, '#ffc9a3'); g.fillStyle = c; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff2e'; for (let x = 0; x < W; x += 56) g.fillRect(x, 0, 28, H);
    const m = F.big ? 16 : 7, bx = F.x - m, by = F.top - 20, bw = F.cols * F.cw + m * 2, bh = F.y + F.rows * F.ch + m - by;
    rr(g, bx, by + 5, bw, bh, 22); g.fillStyle = '#7a452a40'; g.fill();
    rr(g, bx, by, bw, bh, 22); c = g.createLinearGradient(0, by, 0, by + bh); c.addColorStop(0, '#e59a62'); c.addColorStop(1, '#cf7d49'); g.fillStyle = c; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
    all().forEach((f, i) => room(g, f, i));
    // awning
    const n = Math.max(8, Math.round(W / (F.big ? 84 : 46)) | 1), sw = W / n, ah = F.top - 14, lip = Math.min(sw * .5, 26);
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { g.beginPath(); g.moveTo(i * sw, -4); g.lineTo((i + 1) * sw, -4); g.lineTo((i + 1) * sw, ah - lip * .6); g.arc((i + .5) * sw, ah - lip * .6, sw / 2, 0, Math.PI); g.closePath(); if (!k) { g.save(); g.translate(0, 6); g.fillStyle = '#7a452a38'; g.fill(); g.restore(); } else { g.fillStyle = i % 2 ? '#fff6e6' : '#ff8fb3'; g.fill(); g.lineWidth = 3.5; g.stroke(); } }
    c = g.createLinearGradient(0, 0, 0, ah); c.addColorStop(0, '#ffffff50'); c.addColorStop(.55, '#ffffff00'); c.addColorStop(1, '#a0405020'); g.fillStyle = c; g.fillRect(0, 0, W, ah - lip * .6);
    // table
    g.save(); const lipY = 12; if (F.side) { rr(g, q.x, -30, q.w + 40, H + 60, 26); } else { g.beginPath(); g.moveTo(-6, H + 6); g.lineTo(-6, q.y + 8); g.quadraticCurveTo(W / 2, q.y - 8, W + 6, q.y + 8); g.lineTo(W + 6, H + 6); g.closePath(); }
    g.save(); g.translate(F.side ? -5 : 0, F.side ? 0 : -6); g.fillStyle = '#7a452a33'; g.fill(); g.restore(); g.fillStyle = '#fff7e6'; g.fill(); g.save(); g.clip(); g.fillStyle = '#f6c9c96b'; const ck = F.big ? 56 : 44; for (let x = 0; x * ck < q.w + ck; x += 2) g.fillRect(q.x + x * ck, q.y - 20, ck, q.h + 40); for (let y = 0; y * ck < q.h + ck; y += 2) g.fillRect(q.x - 10, q.y - 6 + y * ck, q.w + 20, ck);
    c = F.side ? g.createLinearGradient(q.x, 0, q.x + 26, 0) : g.createLinearGradient(0, q.y, 0, q.y + 26); c.addColorStop(0, '#ffffffc0'); c.addColorStop(1, '#ffffff00'); g.fillStyle = c; g.fillRect(q.x, q.y - lipY, q.w, q.h + 20); g.restore(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.restore();
    // plate under the friend
    const a = F.pal; g.beginPath(); g.ellipse(a.x, a.y + 1, a.s * .72, a.s * .19, 0, 0, T); g.fillStyle = '#7a452a30'; g.save(); g.translate(0, 5); g.fill(); g.restore(); g.fillStyle = '#fffdf4'; g.fill(); g.lineWidth = 3.5; g.strokeStyle = '#5a3a22'; g.stroke(); g.beginPath(); g.ellipse(a.x, a.y - 1, a.s * .52, a.s * .115, 0, 0, T); g.lineWidth = 2; g.strokeStyle = '#5a3a2238'; g.stroke();
  }
  function room(g, f, i) {
    const c = cell(i), k = F.gap / 2, x = c.x + k, y = c.y + k, w = F.cw - F.gap, h = F.ch - F.gap, P = PLACE[placeOf(f)], met = stageOf(f) > 0, r = Math.min(16, w * .2), fl = h - F.foot - 1;
    g.save(); rr(g, x, y, w, h, r); g.fillStyle = '#fff'; g.fill(); g.save(); g.clip();
    let s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, P.sky[0]); s.addColorStop(1, P.sky[1]); g.fillStyle = s; g.fillRect(x, y, w, h);
    const rnd = GU.rng ? GU.rng(i * 77 + 5) : () => .5;
    if (placeOf(f) === 2) { g.fillStyle = '#fff6c9'; for (let j = 0; j < 7; j++) { g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h * .6, 1 + rnd() * 1.1, 0, T); g.fill(); } }
    else { g.fillStyle = '#ffffff90'; const cx = x + w * (.2 + rnd() * .6), cy = y + h * (.16 + rnd() * .12), z = w * .1; for (const [dx, dy, q] of [[-1, 0, .8], [0, -.4, 1.1], [1, 0, .8]]) { g.beginPath(); g.arc(cx + dx * z, cy + dy * z, z * q, 0, T); g.fill(); } }
    g.fillStyle = P.hill2; g.beginPath(); g.ellipse(x + w * (.25 + rnd() * .5), y + fl + h * .04, w * .5, h * .2, 0, 0, T); g.fill(); g.fillStyle = P.hill; g.beginPath(); g.ellipse(x + w / 2, y + h + h * .2, w * .95, h * .2 + F.foot + 5, 0, 0, T); g.fill();
    if (!met) { g.fillStyle = placeOf(f) === 2 ? '#2b256066' : '#f3e3d270'; g.fillRect(x, y, w, h); }                       // nobody home yet: the light is off
    g.fillStyle = '#5a2a1830'; g.fillRect(x, y, w, 5); g.fillRect(x, y, 3, h); g.restore();
    if (!met && GU.buddies) { const q = feet(i); GU.buddies.draw(g, q.x, q.y + F.size * sit(f, 0), F.size, f, { t: 1.4, stage: 0 }); }
    rr(g, x, y, w, h, r); g.lineWidth = 3; g.strokeStyle = INK; g.stroke(); g.restore();
  }

  // ---------------------------------------------------------------- opening and closing
  U.friends = s => {
    if (!E.friends) return; if (!s) return close(); sv = s; const first = !U.isOpen; U.isOpen = true; if (!first) { fit(); return; }
    const c = U.spot(); if (c) { E.friends.style.setProperty('--cx', c.x + 'px'); E.friends.style.setProperty('--cy', c.y + 'px'); }
    fit(); clock = 0; bits.length = 0; hand = null; cursor = null; st.clear();
    const list = all(), fresh = known ? list.filter(f => stageOf(f) > (known[f] || 0)) : [], still = calm(); let pops = 0;
    list.forEach((f, i) => {
      const b = { h: 0, v: 0, q: 0, qv: 0, wait: 0, in: still ? 1 : 0, gulp: 0, off: i * .83, spark: 0, next: 2.5 + ((i * 7) % 13) * .7 }; st.set(f, b);
      if (still || !stageOf(f)) { b.in = 1; return; } const k = i % F.cols + Math.floor(i / F.cols), late = fresh.indexOf(f); b.wait = late < 0 ? .16 + k * .045 : .95 + Math.min(late, 7) * .24;
      if (late >= 0) { b.late = true; if (late < 8) snd('hatch', { stage: stageOf(f), delay: b.wait * 1000 }); } else if (pops < 5 && i % 3 === 0) snd('pop', { i: pops++, delay: b.wait * 1000 });
    });
    known = {}; list.forEach(f => { known[f] = stageOf(f); });
    const met = list.filter(f => stageOf(f)); put(fresh[fresh.length - 1] || met.sort((a, b) => ((sv.facts[b] || {}).up || 0) - ((sv.facts[a] || {}).up || 0))[0] || list[0], false);
    from = document.activeElement; E.friends.classList.add('gu-show'); E.friends.setAttribute('aria-hidden', 'false'); cover(true); E.close.focus({ preventScroll: true }); E.say.textContent = ''; last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(tick);
  };
  function shut() { emit({ t: 'friends', open: false }); close(); }
  function close() {
    if (!U.isOpen) return; U.isOpen = false; hand = null; E.friends.classList.remove('gu-show'); E.friends.setAttribute('aria-hidden', 'true'); if (sv) U.wear(sv); cover(false); if (from && from !== document.body && from.focus) from.focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur(); from = null;
    setTimeout(() => { if (U.isOpen) return; cancelAnimationFrame(raf); raf = 0; back = null; E.cv.width = E.cv.height = 1; }, 420);                // give the pixels back
  }

  // ---------------------------------------------------------------- touching friends
  const jump = (f, v) => { const b = st.get(f); if (!b || b.in < 1) return; if (calm()) { b.qv -= 2; return; } b.v = Math.max(b.v, 0) + v; b.qv += v * .012; };
  function poke(f, soft) { const met = stageOf(f) > 0, b = st.get(f); if (met) { jump(f, soft ? 190 : 260); snd('chirp', { fact: f }); } else { if (b) b.shy = .5; snd('jiggle'); } }
  function put(f, go) { Object.assign(show, { f, met: stageOf(f) > 0, turn: 0, k: 0, t: 0, go: false, done: false, say: false, pop: 0 }); show.big = { h: 0, v: 0, q: 0, qv: go ? 5 : 0, in: go ? 0 : 1, wait: 0, gulp: 0, off: 0 }; if (go) start(0); }
  function start(turn) {                                              // turn 0: a strips of b. turn 1: the same jelly the other way, b strips of a
    const [a, b] = show.f.split('x').map(Number); show.turn = turn; show.n = turn ? b : a; show.len = turn ? a : b; show.k = 0; show.t = 0; show.done = false; show.go = true; show.next = .3; show.pop = 0; show.say = !show.met; if (!show.met) show.go = false;
    E.say.textContent = show.n + ' × ' + show.len;
  }
  function choose(i) {
    const f = all()[i]; if (!f) return; cursor = cursor === null ? null : i; poke(f);
    if (show.f === f && (show.go || show.done || show.say)) start(1 - show.turn); else put(f, true);
    const c = i % F.cols, r = Math.floor(i / F.cols); all().forEach((o, j) => { const d = Math.max(Math.abs(j % F.cols - c), Math.abs(Math.floor(j / F.cols) - r)); if (d === 1 && stageOf(o)) { const b = st.get(o); if (b) b.nod = .09; } });
  }
  const spotOf = e => { const r = E.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function down(e) {
    if (e.cancelable) e.preventDefault(); if (hand && !e.isPrimary || e.button > 0 || !F) return; try { E.cv.setPointerCapture(e.pointerId); } catch (x) {} cursor = null;
    const [x, y] = spotOf(e), i = at(x, y); hand = { id: e.pointerId, i, moved: false };
    if (i < 0) { const q = F.panel; if (x > q.x && y > q.y && show.f) { poke(show.f); if (show.big && show.met) { show.big.v = 240; } start(show.go || show.done || show.say ? 1 - show.turn : 0); } } else { const b = st.get(all()[i]); if (b) b.qv -= 5; }
  }
  function drag(e) {                                                  // run a finger along the shelves and they sing like a toy piano
    if (!hand || e.pointerId !== hand.id) return; const [x, y] = spotOf(e), i = at(x, y); if (i < 0 || i === hand.i) return;
    if (!hand.moved && hand.i >= 0) poke(all()[hand.i], true); hand.moved = true; hand.i = i; poke(all()[i], true);
  }
  function lift(e) { if (!hand || e.pointerId !== hand.id) return; const h = hand; hand = null; if (h.i >= 0 && !h.moved) choose(h.i); }
  function keys(e) {
    if (!U.isOpen || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key, mine = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((k === 'Escape' || k === 'f' || k === 'F') && !e.repeat) { mine(); return shut(); }
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -F.cols, ArrowDown: F.cols }[k];
    if (by) { mine(); cursor = cursor === null ? all().indexOf(show.f) : (cursor + by + 36) % 36; const b = st.get(all()[cursor]); if (b) b.qv -= 4; snd('tick', { i: cursor % F.cols }); }
    else if (k === ' ' || k === 'Enter') { if (cursor === null && document.activeElement && document.activeElement.tagName === 'BUTTON') return; mine(); if (!e.repeat) { cursor = cursor === null ? Math.max(0, all().indexOf(show.f)) : cursor; choose(cursor); } } else if (k === 'Tab') { mine(); cursor = null; (document.activeElement === E.close ? E.sound : E.close).focus(); }
  }

  // ---------------------------------------------------------------- every frame
  function burst(x, y, n, z) { if (calm()) n = Math.min(n, 5); for (let i = 0; i < n && bits.length < 90; i++) { const a = Math.random() * T, v = (60 + Math.random() * 150) * z; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90 * z, t: 0, d: .6 + Math.random() * .5, r: (2.5 + Math.random() * 3) * z, c: ['#ffe067', '#ff8fb3', '#7cc4ff', '#a6e36a', '#fff'][i % 5], s: i % 2 }); } }
  function body(b, dt, size) {                                        // hop and squash, one spring for everything
    if (b.wait > 0) { b.wait -= dt; if (b.wait <= 0) { b.qv = 7; b.pop = true; } return; } if (b.in < 1) b.in = Math.min(1, b.in + dt * 4.5);
    const g = 1250; if (b.v || b.h) { b.h += b.v * dt; b.v -= g * dt; if (b.h <= 0) { if (b.v < -60) b.qv -= Math.min(9, -b.v * .026); b.h = 0; b.v = 0; } }
    b.qv += (-260 * b.q - 13 * b.qv) * dt; b.q = clamp(b.q + b.qv * dt, -.32, .32); b.gulp = Math.max(0, b.gulp - dt * 3);
  }
  // a friend without feet, tentacles or petals is drawn a little above its own feet line: set it down
  const sit = (f, z) => /[489]/.test(f) ? 0 : .095 * [.72, .72, .82, .92, 1][z];
  function pal(g, x, y, s, f, b, stage) {
    if (b.wait > 0 || !GU.buddies) return; const e = b.in < 1 ? 1 - Math.pow(1 - b.in, 3) : 1, air = b.h * s / 64; g.save();
    g.fillStyle = '#2a163038'; g.beginPath(); g.ellipse(x, y + 1, s * .36 * e * (1 - Math.min(.5, air / s * .5)), s * .07, 0, 0, T); g.fill();
    g.translate(x + (b.shy > 0 ? Math.sin(b.shy * 40) * 2.5 * b.shy * 2 : 0), y - air); const st = clamp(b.q + (b.h > 0 ? Math.min(.12, Math.abs(b.v) * .0004) : 0), -.32, .32); g.scale((1 - st * .8) * e, (1 + st) * e); GU.buddies.draw(g, 0, s * sit(f, stage), s, f, { t: clock + b.off, stage, gulp: b.gulp }); g.restore();
  }
  const star = (g, x, y, r, a) => { g.beginPath(); for (let i = 0; i < 8; i++) { const q = a + i * T / 8, z = i % 2 ? r * .36 : r; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(q) * z, y + Math.sin(q) * z); } g.closePath(); };
  function twinkle(g, x, y, s, n) { for (let j = 0; j < 3; j++) { const w = (clock * .55 + j / 3 + n * .137) % 1, z = Math.sin(w * Math.PI); star(g, x + [-.46, .47, .3][j] * s, y - [.78, .62, 1.02][j] * s, Math.max(3.5, s * .1) * z, w * 1.5); g.fillStyle = '#fff8c9'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#c98a1a'; g.stroke(); } }
  function tick(now) {
    if (!U.isOpen && E.cv.width < 2 || !back) { raf = 0; return; } raf = requestAnimationFrame(tick); const dt = last ? Math.min(.05, (now - last) / 1000) : .016; last = now; clock += dt;
    const g = E.cv.getContext('2d'), list = all(), still = calm(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(back, 0, 0); g.setTransform(F.d, 0, 0, F.d, 0, 0); g.lineJoin = g.lineCap = 'round';
    list.forEach((f, i) => {
      const b = st.get(f), z = stageOf(f), q = feet(i); if (!b) return; body(b, dt); if (b.shy > 0) b.shy -= dt; if (b.nod > 0 && (b.nod -= dt) <= 0) jump(f, 120);
      if (b.pop) { b.pop = false; if (b.late) { burst(q.x, q.y - F.size * .4, 14, F.size / 60); b.glow = 1.6; } }
      if (z && !still && (b.next -= dt) < 0) { b.next = 4 + Math.random() * 9; jump(f, 90 + Math.random() * 70); }
      if (show.f === f || cursor === i) { const c = cell(i), k = F.gap / 2 + 1.5, pulse = cursor === i ? 5 : 4 + Math.sin(clock * 5); rr(g, c.x + k, c.y + k, F.cw - 2 * k, F.ch - 2 * k, 14); g.lineWidth = pulse; g.strokeStyle = cursor === i ? '#fff' : '#ffd84d'; g.stroke(); }
      if (b.glow > 0) { b.glow -= dt; const y = q.y - F.size * .4, z = F.size * .95, c = g.createRadialGradient(q.x, y, 0, q.x, y, z), o = clamp(b.glow, 0, 1); c.addColorStop(0, `rgba(255,238,130,${o})`); c.addColorStop(.5, `rgba(255,226,110,${o * .55})`); c.addColorStop(1, 'rgba(255,226,110,0)'); g.fillStyle = c; g.beginPath(); g.arc(q.x, y, z, 0, T); g.fill(); }
      if (z) { pal(g, q.x, q.y, F.size, f, b, z); if (z === 4 && b.in >= 1 && !(b.wait > 0)) twinkle(g, q.x, q.y - b.h * F.size / 64, F.size * .9, i); } else if (b.shy > 0) pal(g, q.x, q.y, F.size, f, b, 0);
    });
    table(g, dt);
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.t += dt; if (b.t > b.d) { bits.splice(i, 1); continue; } b.x += b.vx * dt; b.y += b.vy * dt; b.vy += 420 * dt; const z = b.r * (1 - b.t / b.d * .6); if (b.s) star(g, b.x, b.y, z * 1.9, b.t * 5); else { g.beginPath(); g.arc(b.x, b.y, z, 0, T); } g.fillStyle = b.c; g.fill(); g.lineWidth = 1.5; g.strokeStyle = '#4b2b1c90'; g.stroke(); }
  }
  // the table below: the friend, its jelly, and the numbers once it has counted
  function table(g, dt) {
    if (!show.f) return; const [a, b] = show.f.split('x').map(Number), B = show.big, met = show.met, J = F.jelly, c = Math.floor(Math.min(J.w / b, J.h / a, F.big ? 40 : 32)), w = b * c, h = a * c, x = J.x - w / 2, y = J.y - h / 2, C = PLACE[placeOf(show.f)].jelly;
    body(B, dt); if (met) { pal(g, F.pal.x, F.pal.y, F.pal.s, show.f, B, stageOf(show.f)); if (stageOf(show.f) === 4) twinkle(g, F.pal.x, F.pal.y - B.h * F.pal.s / 64, F.pal.s, 3); } else pal(g, F.pal.x, F.pal.y, F.pal.s, show.f, B, 0);
    if (show.go) {
      show.t += dt; show.next -= dt;
      if (show.next <= 0) {
        if (show.k < show.n) { show.k++; show.t = 0; show.pop = 1; show.next = clamp(1.05 / show.n, .13, .2); B.gulp = 1; snd('strip', { i: show.k }); if (show.k === show.n) show.next = .34; }
        else { show.go = false; show.done = true; show.pop = 1.3; B.v = 250; B.gulp = 1; jump(show.f, 230); snd('gulp', { who: 'waddles' }); snd('chirp', { fact: show.f, delay: 130 }); burst(F.words.x, F.words.y - F.words.s * .3, 16, F.big ? 1.5 : 1); E.say.textContent = `${show.n} × ${show.len} = ${a * b}`; }
      }
    } else show.t += dt;
    show.pop = Math.max(0, show.pop - dt * 4.5);
    // jelly: rows are strips of b (turn 0), columns are strips of a (turn 1); the strip just counted bounces
    const rim = Math.max(4, c * .2), r = Math.min(14, c * .38), counting = show.go || show.done, wob = Math.sin(clock * 3.2) * .012; g.save(); g.translate(J.x, y + h + rim); g.scale(1 + wob, 1 - wob); g.translate(-J.x, -(y + h + rim)); if (!met) g.globalAlpha = .5;
    g.fillStyle = '#7a452a2e'; rr(g, x - 2, y + 5, w + 4, h + rim + 3, r); g.fill(); rr(g, x, y, w, h + rim, r); g.fillStyle = C[2]; g.fill(); g.lineWidth = 3; g.strokeStyle = C[3]; g.stroke();
    g.save(); rr(g, x, y, w, h, r); const s = g.createLinearGradient(0, y, 0, y + h); s.addColorStop(0, C[0]); s.addColorStop(1, C[1]); g.fillStyle = s; g.fill(); g.clip();
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
      const n = show.turn ? j : i, lit = counting && n < show.k, hot = lit && n === show.k - 1 ? Math.max(0, 1 - show.t * 4) : 0, cx = x + (j + .5) * c, cy = y + (i + .5) * c;
      g.fillStyle = lit ? `rgba(255,250,200,${.42 + hot * .45})` : '#ffffff2e'; rr(g, cx - c * .43, cy - c * .43, c * .86, c * .86, c * .22); g.fill();
      if (met) { g.fillStyle = lit ? '#ff9d2e' : counting ? '#ff9d2e85' : '#ff9d2ecc'; g.beginPath(); g.arc(cx, cy, c * (.22 + hot * .11), 0, T); g.fill(); g.fillStyle = '#ffd28a'; g.beginPath(); g.arc(cx - c * .07, cy - c * .07, c * .07, 0, T); g.fill(); }
    }
    if (counting && show.k < show.n + 1) { g.strokeStyle = C[3] + '70'; g.lineWidth = 2; g.beginPath(); for (let n = 1; n < (show.turn ? b : a); n++) if (show.turn) { g.moveTo(x + n * c, y); g.lineTo(x + n * c, y + h); } else { g.moveTo(x, y + n * c); g.lineTo(x + w, y + n * c); } g.stroke(); }
    g.restore(); rr(g, x, y, w, h, r); g.lineWidth = 3; g.strokeStyle = C[3]; g.stroke(); g.strokeStyle = '#ffffffb0'; g.lineWidth = Math.max(2.5, c * .13); g.beginPath(); g.moveTo(x + r * .8, y + c * .17 + 1); g.lineTo(x + Math.min(w * .4, c * 1.8), y + c * .17 + 1); g.stroke(); g.restore();
    // words: only after a tap. A friend nobody has met keeps the answer to itself
    const text = show.done ? `${show.n} × ${show.len} = ${a * b}` : show.go && show.k ? String(show.k * show.len) : show.say ? `${show.n} × ${show.len}` : ''; if (!text) return;
    const Q = F.words, z = (1 + show.pop * .22) * (show.go ? 1.12 : 1); g.save(); g.translate(Q.x, Q.y); g.scale(z, z); g.font = '900 ' + Q.s + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = Q.s * .26; g.strokeStyle = C[3]; g.strokeText(text, 0, 0); g.fillStyle = '#fff'; g.fillText(text, 0, 0);
    if (show.done) { const l = `${show.n} × ${show.len} = `, full = g.measureText(text).width, o = g.measureText(l).width; g.textAlign = 'left'; g.fillStyle = '#ffe067'; g.fillText(String(a * b), -full / 2 + o, 0); } g.restore();
  }
})();
