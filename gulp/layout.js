// layout.js: where everything goes, in CSS pixels. Pure numbers, no DOM.
(function () {
  const GU = globalThis.GU, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // o = {kind:'table'|'roll', w, h, n, S}; safe = {t,r,b,l}. heads: x = middle of the face, y = the line the table hides, s = image size.
  // pip: x = left, y = bottom, s = height (width is .77 of it). btn: the round and square buttons {x, y, w, h}; ui.js puts them there
  GU.layout = (W, H, safe, o) => {
    const side = W > H && H < 480, big = Math.min(W, H) >= 700, roll = o.kind === 'roll', n = roll ? 2 : o.n, L = { W, H, side, big, heads: [], plates: [] };
    const cols = roll ? 10 : o.w, rows = roll ? o.S : o.h, long = Math.max(cols, rows);
    let x0, x1, y0, y1;
    if (side) {                                                   // phone on its side: guests left and right
      const s = clamp(H * .36, 96, 132), cx = [safe.l + 70, W - safe.r - 70];
      for (let i = 0; i < n; i++) { const col = roll ? 0 : i % 2, row = roll ? i : i >> 1, y = (!roll && n <= 2) ? H * .52 : H * (row ? .84 : .40); L.heads.push({ x: cx[col], y, s }); L.plates.push({ x: cx[col], y: y + 16, rx: 40, ry: 19 }); }
      L.edge = null; x0 = safe.l + 165; x1 = W - (roll ? 0 : safe.r + 165); y0 = 40; y1 = H - Math.max(10, safe.b);
      L.pip = { x: x0 - 41, y: H - 8 - Math.max(0, safe.b - 8), s: 48 };
    } else {                                                      // guests along the far edge of the table. On a tablet they grow when there is room: upright, or with a small jelly
      const s = roll ? clamp(H * .2, 110, big ? 200 : 170) : clamp(Math.min(W / n * 1.06, H * (big && long <= 5 ? .235 : .2)), 88, big ? (H > W ? 250 : 200) : 170);
      L.edge = Math.round(safe.t + 46 + (n > 2 && !big ? clamp((H - safe.t - safe.b - 580) * .22, 0, 20) : 0) + .53 * s);   // three or four heads reach into the corners: on a phone with room they sit a little lower, clear of the buttons
      const xs = roll ? [W * .36, W * .78] : [...Array(n)].map((_, i) => big ? W / 2 + (i - (n - 1) / 2) * Math.min(W / n, s * 1.35) : W * (i + .5) / n);
      xs.forEach((x, i) => { const q = roll && i ? s * .62 : s; L.heads.push({ x, y: L.edge, s: q }); L.plates.push({ x, y: L.edge + 24, rx: clamp(q * .3, 32, 54), ry: big ? 27 : 22 }); });
      const pip = big ? 120 : 84; L.pip = { x: 14 + safe.l, y: H - safe.b - 12, s: pip };
      x0 = roll ? 44 : big ? 150 : 44; x1 = roll ? W : W - (big ? 150 : 44); y0 = L.edge + 24 + (big ? 27 : 22) + 36; y1 = H - safe.b - (big ? 40 : pip + 18);
    }
    const cap = roll ? (big ? 76 : 60) : big ? (long <= 4 ? 136 : long === 5 ? 106 : 76) : long <= 2 ? 90 : long <= 4 ? 72 : 60;   // a small jelly may have big cubes, or the first tables look lost
    const rim = c => Math.max(6, Math.round(c * .2)), gapY = c => side ? 5 + rim(c) / 3 : 7 + rim(c) / 2, spare = c => rim(c) + 1.6 * gapY(c);   // spare: how far the lowest piece slides down after two slices across, and its thick lower edge
    L.cell = Math.floor(Math.min((x1 - x0) / (cols + (roll ? .3 : 0)), (y1 - y0) / rows, cap));
    if (!roll && !big) for (const least = Math.min(L.cell, side ? (H < 300 ? 17 : 27) : 40); L.cell > least && rows * L.cell + spare(L.cell) > y1 - y0;) L.cell--;   // on phones keep that room free, so no piece lands on Pip or leaves the screen
    if (roll && !side && big) {                                   // tablets: Pip sits beside the low corner of a high Roll, so the Roll starts right of him; when there is room, Roll and box stand in the middle
      const beside = L.pip.x + L.pip.s * .77 + 22, fit = a => Math.floor(Math.min((x1 - a) / 10.3, (y1 - y0) / rows, 76)), foot = (y0 + y1 + rows * L.cell) / 2 + L.cell * .2;
      if (foot > L.pip.y - L.pip.s - 6) { x0 = beside; L.cell = fit(x0); } x0 = Math.max(x0, Math.round((W - 13.4 * L.cell) / 2));
    }
    const c = L.cell, mid = (y0 + y1 - rows * c) / 2;
    L.jelly = { x: Math.round(roll ? x0 : (x0 + x1 - cols * c) / 2), y: Math.round(Math.max(y0, Math.min(mid, roll ? (big ? H - safe.b - 102 - rows * c - rim(c) : mid) : big ? mid : y1 - rows * c - spare(c)))) };
    L.rim = rim(c); L.zone = { x0, x1, y0, y1 }; L.foot = L.jelly.y + rows * c + L.rim;                     // foot: where the whole jelly ends
    // the buttons. On a phone on its side home, sound and friends share the left corner: the right one belongs to the Roll
    const sq = (x, y, s) => ({ x, y, w: s, h: s }), e = big ? 14 : 10, f = side ? 44 : big ? 72 : 56, a = side ? 48 : big ? 76 : 64, top = safe.t + (W < 700 && H >= W ? 3 : e), left = safe.l + e, right = W - safe.r - e, low = H - safe.b - e;
    const B = L.btn = { home: sq(left, top, 44), sound: side ? sq(left + 54, top, 44) : sq(right - 44, top, 44), pals: side ? sq(left + 108, top, f) : sq(right - f, low - 4 - f, f) };
    const spots = side ? [sq(left + 104, top + 50, a)] : big || W > H ? [sq(right - a, B.pals.y - 16 - a, a), sq(B.pals.x - 18 - a, low - 6 - a, a)] : [sq((W - a) / 2, low - 6 - a, a)], j = L.jelly;
    B.again = spots.find(q => q.x >= j.x + cols * c + 6 || q.x + a <= j.x - 6 || q.y >= j.y + rows * c + L.rim + 4) || spots[spots.length - 1];   // the round arrow never lies on the new jelly
    // where a piece sits: drawing and finger use the same box
    const gy = gapY(c); L.rect = p => ({ x: j.x + p.x * c + (p.gx || 0) * 7, y: j.y + p.y * c + (p.gy || 0) * gy, w: p.w * c, h: p.h * c }); return L;
  };
  GU.tall = (W, H) => !(W > H);                                    // stand the long side up unless the screen is wide
})();
