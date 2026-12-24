// buddies.js: 36 jelly friends drawn from their two numbers. Each number is a body part you can COUNT.
(function () {
  const GU = globalThis.GU, B = GU.buddies = {}, T = Math.PI * 2, INK = '#4a1a33';
  B.COLOR = { 2: '#ff9dbd', 3: '#ffb65c', 4: '#ffe067', 5: '#a6e36a', 6: '#6fdcc0', 7: '#7cc4ff', 8: '#a79bff', 9: '#e79bf2' };
  const dark = (h, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
  // g canvas, (x,y) middle of the feet, s height in px, f 'axb' with a<=b, o {t seconds, stage 0-4, gulp 0-1}
  B.draw = (g, x, y, s, f, o) => {
    const [a, b] = f.split('x').map(Number), t = o.t || 0, st = o.stage === undefined ? 4 : o.stage, has = n => a === n || b === n, body = B.COLOR[b], trim = a === b ? '#ffd84d' : B.COLOR[a];
    const grow = [.72, .72, .82, .92, 1][st], wob = Math.sin(t * 3 + a + b * 2) * .03, u = s / 100;
    g.save(); g.translate(x, y); g.scale(u * grow * (1 + wob), u * grow * (1 - wob)); g.lineJoin = g.lineCap = 'round'; g.lineWidth = 4; g.strokeStyle = INK;
    const blob = (cx, cy, rx, ry, fill) => { g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, T); g.fillStyle = fill; g.fill(); g.stroke(); };
    if (st === 0) g.globalAlpha = .28;                             // not met yet: a faint shape
    if (has(9)) for (let i = 0; i < 9; i++) { const q = -Math.PI / 2 + i * T / 9; g.save(); g.translate(Math.cos(q) * 36, -46 + Math.sin(q) * 34); g.rotate(q); blob(0, 0, 13, 9, b === 9 && a !== 9 ? dark(body, .82) : trim); g.restore(); }           // 9 petals
    if (has(8)) for (let i = 0; i < 8; i++) { const x0 = -28 + i * 8, x1 = -57 + i * 16.3, sw = Math.sin(t * 4 + i) * 2.5, y1 = -4 - Math.abs(i - 3.5) * 3.2 + sw; for (const [w, c] of [[13, INK], [7, b === 8 ? dark(body, .85) : trim]]) { g.beginPath(); g.moveTo(x0, -20); g.quadraticCurveTo(x1 * .95, -16, x1, y1); g.lineWidth = w; g.strokeStyle = c; g.stroke(); } g.lineWidth = 4; g.strokeStyle = INK; }   // 8 tentacles
    if (has(4)) for (let i = 0; i < 4; i++) blob(-24 + i * 16, -5, 7, 7, dark(b === 4 ? body : trim, .92));                                                      // 4 feet
    if (has(2)) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * 9, -76); g.quadraticCurveTo(d * 12, -92, d * 21, -94 + Math.sin(t * 5 + d) * 2); g.stroke(); blob(d * 22, -95, 6, 6, trim); }                                              // 2 antennae
    g.beginPath(); g.moveTo(-34, -24); g.bezierCurveTo(-42, -66, -26, -82, 0, -82); g.bezierCurveTo(26, -82, 42, -66, 34, -24); g.bezierCurveTo(32, -6, -32, -6, -34, -24); g.closePath(); g.fillStyle = body; g.fill();
    g.save(); g.clip();
    if (has(7)) ['#ff6b6b', '#ff9f43', '#ffd93d', '#6bcb77', '#4dabf7', '#7c6cf0', '#e06bd8'].forEach((c, i) => { g.fillStyle = c; g.fillRect(-45, -82 + i * 5.2, 90, 5.2); });          // 7 rainbow stripes (hair)
    g.fillStyle = '#ffffff55'; g.beginPath(); g.ellipse(-18, -62, 9, 6, -.6, 0, T); g.fill(); g.restore();
    if (has(6)) for (let i = 0; i < 6; i++) { g.beginPath(); g.arc((i < 3 ? -1 : 1) * [26, 30, 26][i % 3], -40 + (i % 3) * 9, 3.6, 0, T); g.fillStyle = dark(b === 6 ? body : trim, .62); g.fill(); }                                                  // 6 freckles
    g.beginPath(); g.moveTo(-34, -24); g.bezierCurveTo(-42, -66, -26, -82, 0, -82); g.bezierCurveTo(26, -82, 42, -66, 34, -24); g.bezierCurveTo(32, -6, -32, -6, -34, -24); g.closePath(); g.stroke();
    const eye = (ex, r) => { g.beginPath(); g.arc(ex, -38, r, 0, T); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 3; g.stroke(); const bl = (t + a * .7 + b) % 4 < .12; g.beginPath(); if (bl) { g.moveTo(ex - r, -38); g.lineTo(ex + r, -38); g.stroke(); } else { g.arc(ex + 1, -37, r * .55, 0, T); g.fillStyle = INK; g.fill(); g.beginPath(); g.arc(ex + 3, -40, r * .2, 0, T); g.fillStyle = '#fff'; g.fill(); } g.lineWidth = 4; };
    if (has(3)) { eye(-17, 7.5); eye(0, 7.5); eye(17, 7.5); } else { eye(-12, 8.5); eye(12, 8.5); }                                                              // 3 eyes
    g.beginPath(); g.ellipse(0, -25, 5 + 8 * (o.gulp || 0), 3 + 9 * (o.gulp || 0), 0, 0, T); g.fillStyle = '#7a1f3c'; g.fill(); g.lineWidth = 3; g.stroke(); g.lineWidth = 4;
    if (has(5)) { g.beginPath(); for (let i = 0; i < 10; i++) { const q = -Math.PI / 2 + i * T / 10, r = i % 2 ? 5 : 11.5, m = i ? 'lineTo' : 'moveTo'; g[m](Math.cos(q) * r, -66 + Math.sin(q) * r + (has(7) ? 0 : 2)); } g.closePath(); g.fillStyle = '#ffd84d'; g.fill(); g.lineWidth = 3; g.stroke(); g.lineWidth = 4; }   // 5-point star
    if (a === b) { g.beginPath(); g.moveTo(-14, -82); g.lineTo(-17, -99); g.lineTo(-7, -90); g.lineTo(0, -103); g.lineTo(7, -90); g.lineTo(17, -99); g.lineTo(14, -82); g.closePath(); g.fillStyle = '#ffd84d'; g.fill(); g.lineWidth = 3.5; g.stroke(); }          // a square number wears a crown
    g.restore();
  };
})();
