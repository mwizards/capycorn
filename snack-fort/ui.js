/* SNACK FORT - ui.js : every button and card over the 3D view. Look in ui.css. OWNER: UI lane.
 * =====================================================================
 * SF.ui.init(root)          root = #sf-ui (default). Safe to call twice.
 * SF.ui.frame(game, dt)     once per frame. Reads game.state, screen, paused, B (sel tool col stock), S (cakes raiders heroes t len), fs, P, fort and
 *                           follows them by itself: HUDs, 'choose', 'present', 'dawn', 'replay', 'pause' and 'book' open and close with the game.
 * SF.ui.show(name, data)    opens a card now, with its data (null closes it):
 *     'present' GIFT from SF.progress.dawn() or starter()   'dawn' result {kept 0..8, lost, stars}   'photo' canvas from SF.render.photo()
 *     'choose' | 'pause' | 'book'. Without data 'present' uses game.gift, 'dawn' game.result (null = quiet night), 'photo' game.photo.
 * SF.ui.hand(h)             the ghost hand; frame() already follows game.hint, this is for anyone else. h = {kind:'tap'|'drag', from, to} | null. A point is [x,y] or {x,y} in CSS pixels, or the name of a button
 *                           (see spot): then the button wiggles too and the hand follows it when the layout changes. Cheap to call every frame.
 * SF.ui.spot(name)          {x, y, el} | null: centre of 'moon' 'undo' 'broom' 'paint' 'turnL' 'turnR' 'up' 'down' 'pause' 'swing' 'tray:door' 'face:tiptoe' 'color:3'
 * SF.ui.glow(b|null)        force the moon to glow (true) or not (false); null = by itself: 5 pieces placed or 90 s of this day. Hidden while !game.moonReady
 * SF.ui.back()              Esc: closes the photo, the book or the choice; true when it did
 * SF.ui.modal               name of the card that covers the game ('choose' 'present' 'pause' 'book' 'photo') or null; input.js is quiet then
 * SF.ui.tray                piece ids in the tray now (keys 1-9)
 * Commands sent: select tool color undo turn level windup moon choose present hat pause mute slot book photo home swing join skip.
 *     choose(null) = changed my mind, back to the day.   present(null) = present closed when there was nothing to choose.
 * Pieces can also be dragged out of the tray onto the island (a quick way that children try first): select, hover, then begin + end.
 * Events listened to: unlock sticker nope placed state ui:photo.  Emitted: ui {what:'tap'} for buttons that game.js does not already make a sound for.
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var U = SF.ui = { modal: null, tray: null };
  var root = null, E = {}, L = {}, game = null, clock = 0, late = [], lateT = 0, fresh = {}, card = null, hand = null, forced = null;
  var placedToday = 0, dayT = 0, tonightKey = '', wigging = null;
  var calm = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var coarse = typeof matchMedia !== 'undefined' ? matchMedia('(pointer: coarse)') : { matches: false };
  function $(tag, cls, parent, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; }
  function cmd() { if (SF.game && SF.game.cmd) SF.game.cmd.apply(SF.game, arguments); }
  function sfx(n, o) { try { if (SF.audio && SF.audio.sfx) SF.audio.sfx(n, o); } catch (e) { } }
  function say() { SF.events.emit('ui', { what: 'tap' }); }
  function set(key, v) { if (L[key] === v) return false; L[key] = v; return true; }
  function cls(e, c, on) { on = !!on; if (e.classList.contains(c) !== on) e.classList.toggle(c, on); }
  function css(rgb, k) { k = k || 1; return 'rgb(' + rgb.map(function (c) { return Math.round(SF.clamp(c * k, 0, 1) * 255); }).join() + ')'; }

  /* ---------------- drawn pictures: one ink line, flat clay fills, one soft highlight ---------------- */
  var INK = '#4b2b1c', K = ' stroke="' + INK + '" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"';
  function svg(body, box) { return '<svg viewBox="' + (box || '0 0 64 64') + '" aria-hidden="true" focusable="false">' + body + '</svg>'; }
  function p(d, fill, more) { return '<path d="' + d + '" fill="' + (fill || 'none') + '"' + K + (more || '') + '/>'; }
  function shine(d, w) { return '<path d="' + d + '" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="' + (w || 3) + '" stroke-linecap="round"/>'; }
  function arrow(d, fill) { return '<path d="' + d + '" fill="none" stroke="' + INK + '" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/><path d="' + d + '" fill="none" stroke="' + fill + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>'; }
  /* one clay cube seen from the corner: x, y = centre of its top */
  function cube(x, y, s, c, e) {
    var a = s, b = s * 0.52, h = s * 0.95;
    return p('M' + x + ' ' + (y - b) + 'l' + a + ' ' + b + 'l' + -a + ' ' + b + 'l' + -a + ' ' + -b + 'z', c[0], e) + p('M' + (x - a) + ' ' + y + 'l' + a + ' ' + b + 'v' + h + 'l' + -a + ' ' + -b + 'z', c[1], e) + p('M' + (x + a) + ' ' + y + 'l' + -a + ' ' + b + 'v' + h + 'l' + a + ' ' + -b + 'z', c[2], e);
  }
  var CORAL = ['#ff9d80', '#f0745a', '#d95a45'], BUTTER = ['#ffe28a', '#fcc850', '#e8a833'], SKY = ['#a5dcff', '#6cb9f2', '#4a98d6'];
  var STAR = 'M32 6l7.6 16.2 17.7 2.2-13 12.2 3.4 17.6L32 45.6 16.3 54.2l3.4-17.6-13-12.2 17.7-2.2z';
  var CAKE = p('M14 34h36l-5 22q-1 4-5 4H24q-4 0-5-4z', '#ffcf6b') + '<path d="M24 36l2.5 22M32 36v22M40 36l-2.5 22" stroke="#e79a3c" stroke-width="3.4" stroke-linecap="round" fill="none"/>' +
    p('M11 35q-5-9 5-12 0-9 10-9 3-6 11-3 6 1 6 6 8 1 7 8 6 3 3 10-3 4-9 2-5 5-12 1-6 4-12 0-6 2-9-3z', '#ff9fc4') + shine('M20 25q2-5 7-5') + '<circle cx="33" cy="10" r="5.6" fill="#ef4f55"' + K + '/>';
  var HOUSE = p('M12 34v20q0 4 4 4h32q4 0 4-4V34z', '#fff0cf') + p('M26 58V46q0-6 6-6t6 6v12z', '#d98d4f');
  var ICON = {
    pause: svg(p('M17 12h7q4 0 4 4v32q0 4-4 4h-7q-4 0-4-4V16q0-4 4-4z', '#fff8e6') + p('M40 12h7q4 0 4 4v32q0 4-4 4h-7q-4 0-4-4V16q0-4 4-4z', '#fff8e6')),
    play: svg(p('M18 11q0-5 5-3l30 20q5 4 0 8L23 56q-5 2-5-3z', '#fff8e6')),
    home: svg(HOUSE + p('M6 34L29 11q3-3 6 0l23 23q2 4-3 4H9q-5 0-3-4z', '#f0745a') + shine('M19 29l11-11')),
    broom: svg(p('M52 6q5 3 2 8L38 37l-7-5L47 8q2-3 5-2z', '#c98a4e') + p('M27 28l15 10q3 3 0 6L27 60Q14 58 5 44l16-14q3-4 6-2z', '#fcc850') + '<path d="M15 46l8-7M22 53l8-8" stroke="#d1902c" stroke-width="3.4" stroke-linecap="round"/>' + p('M25 27l19 13-4 6-20-13z', '#f0745a')),
    paint: svg(p('M9 25h36l-3 28q-.600 5-6 5H18q-5.4 0-6-5z', '#fff3d6') + '<path d="M7 25q0-7 20-7t20 7q0 5-6 5-1 0-1 4 0 6-4 6t-4-6q0-4-3-4-2 0-2 5v8q0 5-4 5t-4-5v-9q0-4-4-4Q7 30 7 25z" style="fill:var(--sf-pot,#f0745a)"' + K + '/>' + p('M58 5q4 3 1 7L42 33l-6-5L52 6q3-3 6-1z', '#c98a4e') + shine('M15 24q3-3 9-3')),
    undo: svg(arrow('M20 12L9 24l12 11M11 24h25q17 0 17 14T36 52H22', '#7fd0a0')),
    turnL: svg(cube(35, 17, 18, BUTTER) + arrow('M59 40q-3 17-27 17-19-1-23-14M2 50l7-10 11 5', '#8fd0ff')),
    turnR: svg(cube(29, 17, 18, BUTTER) + arrow('M5 40q3 17 27 17 19-1 23-14M62 50l-7-10-11 5', '#8fd0ff')),
    down: svg(p('M10 34v20q0 4 4 4h36q4 0 4-4V34z', '#fff0cf') + p('M10 34h44v7H10z', '#7a4a35') + p('M22 58V48q0-5 5-5t5 5v10z', '#d98d4f') + '<circle cx="43" cy="49" r="4" fill="#ffd25e"' + K + '/><g transform="rotate(-14 32 20)">' + p('M10 24l17-15q5-4 10 0l17 15q2 4-3 4H13q-5 0-3-4z', '#f0745a') + '</g>'),
    up: svg(HOUSE + p('M6 35l22-15q4-3 8 0l22 15q2 4-3 4H9q-5 0-3-4z', '#f0745a') + arrow('M32 14V4M25 9l7-6 7 6', '#8fd0ff').replace(/"15"/, '"10"').replace(/"8"/, '"4.5"')),
    moon: svg('<path d="M43 6A27 27 0 1 0 60 43 23 23 0 0 1 43 6z" fill="#ffe28a"' + K + '/><path d="M21 34q3 3 6 0M33 42q3 3 6 0" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M23 44q3 4 8 3" stroke="' + INK + '" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="18" cy="41" r="3.4" fill="#ffb27a"/>' + shine('M15 24q4-9 13-13', 3.6)),
    sun: svg('<g fill="#ffb43d"' + K + '>' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) { return '<path transform="rotate(' + a + ' 32 32)" d="M27 13l5-10 5 10z"/>'; }).join('') + '</g><circle cx="32" cy="32" r="18" fill="#ffd95c"' + K + '/><path d="M25 30v2M39 30v2M25 38q7 6 14 0" stroke="' + INK + '" stroke-width="3.4" fill="none" stroke-linecap="round"/>'),
    camera: svg(p('M22 16l3-6q1-2 3-2h8q2 0 3 2l3 6z', '#fff0cf') + p('M10 16h44q5 0 5 5v29q0 5-5 5H10q-5 0-5-5V21q0-5 5-5z', '#ff9fc4') + '<circle cx="32" cy="35" r="13" fill="#fff8e6"' + K + '/><circle cx="32" cy="35" r="7" fill="#6cb9f2"' + K + '/>' + shine('M27 32q1-3 4-4', 2.6)),
    book: svg(p('M12 8h36q6 0 6 6v42H18q-8 0-8-7V11q0-3 2-3z', '#ad94eb') + p('M18 47h36v9H18q-6 0-6-4.5T18 47z', '#fff8e6') + '<path transform="translate(15.5 9) scale(.560)" d="' + STAR + '" fill="#ffd95c" stroke="' + INK + '" stroke-width="6" stroke-linejoin="round"/>'),
    sound: svg(p('M8 24h11L34 11q3-2 3 2v38q0 4-3 2L19 40H8q-3 0-3-3V27q0-3 3-3z', '#7fd0a0') + '<path d="M45 23q6 9 0 18M52 15q12 17 0 34" stroke="' + INK + '" stroke-width="5" fill="none" stroke-linecap="round"/>'),
    mute: svg(p('M8 24h11L34 11q3-2 3 2v38q0 4-3 2L19 40H8q-3 0-3-3V27q0-3 3-3z', '#d8c8b4') + '<path d="M45 25l13 14M58 25L45 39" stroke="' + INK + '" stroke-width="6" fill="none" stroke-linecap="round"/>'),
    bin: svg(p('M14 22h36l-4 32q-1 5-6 5H24q-5 0-6-5z', '#fff3dc') + p('M10 14h44q3 0 3 4t-3 4H10q-3 0-3-4t3-4z', '#fff3dc') + p('M25 14V9q0-3 3-3h8q3 0 3 3v5z', '#fff3dc') + '<path d="M26 30l1 20M38 30l-1 20" stroke="#4b2b1c" stroke-width="3.6" stroke-linecap="round"/>'),
    check: svg(arrow('M12 34l14 14 27-31', '#fff8e6')), close: svg(arrow('M17 17l30 30M47 17L17 47', '#fff8e6')), plus: svg(arrow('M32 13v38M13 32h38', '#fff8e6')), next: svg(arrow('M24 12l20 20-20 20', '#fff8e6')),
    save: svg(arrow('M32 8v26M20 24l12 12 12-12', '#fff8e6') + p('M8 42v9q0 6 6 6h36q6 0 6-6v-9h-9v6H17v-6z', '#fff0cf')),
    star: svg(p(STAR, '#ffd95c') + shine('M20 26l7-1')), cake: svg(CAKE),
    wrap: svg(p('M14 34h36l-5 22q-1 4-5 4H24q-4 0-5-4z', '#e6d2b0') + '<path d="M24 36l2.5 22M32 36v22M40 36l-2.5 22" stroke="#c7a878" stroke-width="3.4" stroke-linecap="round"/><g fill="#ff9fc4"' + K.replace('3.6', '2.4') + '><circle cx="22" cy="29" r="3.4"/><circle cx="37" cy="27" r="2.6"/><circle cx="45" cy="31" r="2"/></g>'),
    pillow: svg(p('M10 14q6-6 13 0 9 3 18 0 7-6 13 0 5 6 0 12-3 7 0 14 5 6 0 11-6 6-13 1-9-3-18 0-7 5-13-1-5-6 0-12 3-7 0-13-5-6 0-12z', '#ff9fc4') + p('M32 20l3.6 7.7 8.4 1-6.2 5.8 1.6 8.3-7.4-4-7.4 4 1.6-8.3-6.2-5.8 8.4-1z', '#fff8e6') + shine('M17 19q4-2 7 0')),
    enter: svg(p('M8 14h48q5 0 5 5v26q0 5-5 5H8q-5 0-5-5V19q0-5 5-5z', '#fff8e6') + '<path d="M46 23v10H20M27 26l-8 7 8 7" stroke="' + INK + '" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'),
    skip: svg(p('M10 14q0-5 5-3l19 17q4 4 0 8L15 53q-5 2-5-3z', '#fff8e6') + p('M33 14q0-5 5-3l19 17q4 4 0 8L38 53q-5 2-5-3z', '#fff8e6')),
    paw: svg('<g fill="#ffcf8f"' + K + '><path d="M32 32q10 0 13 11t-6 13q-4 0-7-1-3 1-7 1-9-2-6-13t13-11z"/><ellipse cx="13" cy="29" rx="6" ry="8"/><ellipse cx="25" cy="16" rx="6" ry="8.5"/><ellipse cx="39" cy="16" rx="6" ry="8.5"/><ellipse cx="51" cy="29" rx="6" ry="8"/></g>'),
    key: svg('<g transform="rotate(-20 32 32)">' + p('M28 30h8v26h-8z', '#e8a833') + '<circle cx="22" cy="20" r="11" fill="#ffd95c"' + K + '/><circle cx="42" cy="20" r="11" fill="#ffd95c"' + K + '/></g>'),
    crown: svg(p('M8 20l12 10L32 10l12 20 12-10-5 32q-.500 3-4 3H17q-3.5 0-4-3z', '#ffd95c') + '<g' + K.replace('3.6', '2.6') + '><circle cx="32" cy="43" r="4.5" fill="#ef4f55"/><circle cx="20" cy="44" r="3.5" fill="#6cb9f2"/><circle cx="44" cy="44" r="3.5" fill="#6cb9f2"/></g>'),
    wizard: svg(p('M14 48L34 7q3-5 8 0l5 7-8 3 11 31z', '#8a72dc') + p('M6 50q0-7 26-7t26 7-26 8-26-8z', '#ad94eb') + '<path transform="translate(23 22) scale(.300)" d="' + STAR + '" fill="#ffd95c"/>'),
    pirate: svg(p('M5 42q4-6 10-6Q14 11 32 10q18 1 17 26 6 0 10 6-3 10-12 8-7-3-15-3t-15 3Q8 52 5 42z', '#4c4358') + '<g fill="#fff8e6"><circle cx="32" cy="25" r="7"/><rect x="28" y="29" width="8" height="6" rx="2"/></g><g fill="#4c4358"><circle cx="29.5" cy="25" r="2"/><circle cx="34.5" cy="25" r="2"/></g>'),
    party: svg(p('M14 54L30 13q2-4 4 0l16 41q-18 6-36 0z', '#ff9fc4') + '<g' + K.replace('3.6', '2.6') + '><circle cx="32" cy="10" r="6" fill="#ffd95c"/><circle cx="30" cy="32" r="3.5" fill="#8fd0ff"/><circle cx="37" cy="44" r="4" fill="#ffd95c"/><circle cx="24" cy="47" r="3.5" fill="#7fd0a0"/></g>'),
    nohat: svg('<circle cx="32" cy="32" r="20" fill="none" stroke="' + INK + '" stroke-width="6"/><path d="M18 46l28-28" stroke="' + INK + '" stroke-width="6" stroke-linecap="round"/>'),
    zzz: svg('<g fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="M8 38h16L8 56h16M28 22h14L28 38h14M46 8h10L46 20h10" stroke="' + INK + '" stroke-width="10"/><path d="M8 38h16L8 56h16M28 22h14L28 38h14M46 8h10L46 20h10" stroke="#c9e4ff" stroke-width="4.5"/></g>'),
    hand: '<svg viewBox="0 0 80 96" aria-hidden="true"><path d="M27 44V14q0-8 7.5-8T42 14v24q1-5 7-5 6 .500 6 7 2-4 7-3 6 1 6 8 2-2 5-1 5 1 5 8v14q0 25-26 25-17 0-25-14L12 56q-4-8 2-11t11 4z" fill="#fff8e6" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/><path d="M42 38v12M55 41v10M67 46v8" stroke="' + INK + '" stroke-width="4" stroke-linecap="round"/><path d="M33 15q0-3 2-3" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M29 84h40v4q0 6-6 6H35q-6 0-6-6z" fill="#f0745a" stroke="' + INK + '" stroke-width="5" stroke-linejoin="round"/></svg>'
  };

  /* ---------------- pictures from models.js, copied so one cached canvas can appear in many places ---------------- */
  function pic(kind, id, parent, mood) {
    var c = $('canvas', 'sf-pic', parent); c.width = c.height = 160; c.setAttribute('aria-hidden', 'true');
    c.art = [kind, id, mood]; if (!made[kind + id + (mood || '')] || !draw(c)) late.push(c); return c;
  }
  var made = {};                                                    /* the first drawing of a picture takes 5-40 ms: frame() does a few at a time */
  function draw(c) {
    var X = SF.models, a = c.art, src = null;
    try { src = X && (a[0] === 'face' ? X.face && X.face(a[1], 160, a[2]) : X.icon && X.icon(a[1], 160)); } catch (e) { src = null; }
    if (!src || !src.width) return false;
    var g = c.getContext('2d'); g.clearRect(0, 0, 160, 160); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, 160, 160); made[a[0] + a[1] + (a[2] || '')] = 1; if (c.tint != null) dye(g, a[1], c.tint); return true;
  }
  /* repaint the clay parts of a piece's picture in the colour that is chosen now (BASE = its colour in models.js pictures) */
  var BASE = { block: 2, door: 5, roof: 4, ramp: 1, window: 0, fence: 0, flag: 2, rug: 7, flowers: 2 };
  function dye(g, id, col) {
    if (BASE[id] == null || BASE[id] === col) return;
    var im = g.getImageData(0, 0, 160, 160), d = im.data, b = SF.COLORS[BASE[id]], bm = Math.max(b[0], b[1], b[2]), i, m, w, n, k, c = SF.COLORS[col], q;
    for (i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue; m = Math.max(d[i], d[i + 1], d[i + 2]); if (m < 40) continue;
      w = Math.abs(d[i] / m - b[0] / bm) + Math.abs(d[i + 1] / m - b[1] / bm) + Math.abs(d[i + 2] / m - b[2] / bm);
      w = SF.clamp((0.62 - w) / 0.2, 0, 1) * SF.clamp((m - 40) / 40, 0, 1); if (!w) continue;
      if (col === 17) { n = i / 4; c = SF.COLORS[2 + Math.floor((n % 160 + Math.floor(n / 160)) / 54) % 6]; }
      for (k = 0; k < 3; k++) { q = d[i + k] * c[k] / b[k]; d[i + k] += (q - d[i + k]) * w; }
    }
    g.putImageData(im, 0, 0);
  }
  function tint(id, col) { var c = E.items[id] && E.items[id].querySelector('.sf-pic'); if (!c || c.tint === col) return; c.tint = col; if (late.indexOf(c) < 0 && !draw(c)) late.push(c); }

  /* ---------------- buttons ---------------- */
  function btn(parent, c, icon, label, fn) {
    var b = $('button', 'sf-btn ' + c, parent, icon ? '<i class="sf-ico">' + icon + '</i>' : ''); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label;
    b.addEventListener('click', function (e) {
      if (SF.audio && SF.audio.unlock) SF.audio.unlock();
      fn(e, b); if (e.detail) b.blur();                 /* after a finger or mouse, Space and Enter belong to the game again */
    });
    return b;
  }
  function pop(e, c) { c = c || 'sf-pop'; e.classList.remove(c); void e.offsetWidth; e.classList.add(c); }
  function name(id) { return ({ stand: 'Cupcakes', tramp: 'Trampoline', whoopee: 'Toot cushion', glove: 'Boxing glove', trapdoor: 'Trapdoor' })[id] || id.charAt(0).toUpperCase() + id.slice(1); }

  /* ---------------- the page ---------------- */
  U.init = function (r) {
    if (root) return; root = r || document.getElementById('sf-ui'); if (!root) return;
    root.classList.add('sf-ui');
    var day = E.day = $('div', 'sf-hud sf-day', root), nite = E.night = $('div', 'sf-hud sf-night', root);
    /* day: corners */
    var tl = $('div', 'sf-tl', day);
    E.pause = btn(tl, 'sf-sky', ICON.pause, 'Pause', function () { cmd('pause', true); });
    E.photo = btn(tl, 'sf-wide sf-later', ICON.camera, 'Photo', function () { cmd('photo'); });
    E.book = btn(tl, 'sf-wide sf-later', ICON.book, 'Boing Book', function () { cmd('book'); });
    E.jar = $('div', 'sf-jar', tl, '<svg viewBox="0 0 64 76"><path d="M12 18h40q6 4 6 12v34q0 8-8 8H14q-8 0-8-8V30q0-8 6-12z" fill="#e6f6ff" fill-opacity=".9"' + K + '/><path class="sf-jarfill" d="M9 32h46v32q0 5-5 5H14q-5 0-5-5z" fill="#fcc850"/><path d="M12 8h40v11H12z" fill="#f0745a"' + K + '/></svg>');
    var tr = $('div', 'sf-tr', day);
    E.faces = $('div', 'sf-faces', tr);
    E.moon = btn(tr, 'sf-moon', ICON.moon, 'Night time', function () { cmd('moon'); });
    /* day: tools */
    var left = E.left = $('div', 'sf-side sf-left', day), right = $('div', 'sf-side sf-right', day);
    E.undo = btn(left, '', ICON.undo, 'Undo', function (e, b) { pop(b.firstChild, 'sf-spin'); cmd('undo'); });
    E.broom = btn(left, '', ICON.broom, 'Broom', function () { cmd('tool', game && game.B && game.B.tool === 'broom' ? 'place' : 'broom'); });
    E.sweep = btn(left, 'sf-sweep sf-coral', ICON.bin, 'Clear all', function () { cmd('clear'); }); $('b', '', E.sweep).textContent = 'Clear all';
    E.paint = btn(left, '', ICON.paint, 'Paint', function () { cmd('tool', game && game.B && game.B.tool === 'paint' ? 'place' : 'paint'); });
    E.turnL = btn(right, '', ICON.turnL, 'Turn left', function () { cmd('turn', -1); });
    E.turnR = btn(right, '', ICON.turnR, 'Turn right', function () { cmd('turn', 1); });
    E.down = btn(right, '', ICON.down, 'Look inside', function () { cmd('level', -1); });
    E.up = btn(right, '', ICON.up, 'Roof back on', function () { cmd('level', 1); });
    E.pots = $('div', 'sf-pots', day); E.pots.setAttribute('role', 'group'); E.pots.setAttribute('aria-label', 'Colours');
    /* day: tray */
    var dock = E.dock = $('div', 'sf-dock', day), tray = E.tray = $('div', 'sf-tray', dock); tray.setAttribute('role', 'toolbar'); tray.setAttribute('aria-label', 'Pieces');
    E.less = btn(dock, 'sf-more sf-less', ICON.next, 'More pieces, left', function () { slide(-1); }); E.more = btn(dock, 'sf-more', ICON.next, 'More pieces, right', function () { slide(1); });
    E.less.tabIndex = E.more.tabIndex = -1;
    tray.addEventListener('scroll', edges, { passive: true });
    [tray, E.pots].forEach(function (t) {
      t.addEventListener('wheel', function (e) { var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; t.scrollLeft += d * (e.deltaMode === 1 ? 24 : 1); e.preventDefault(); }, { passive: false });
      t.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, all, i; if (!d) return;
        all = [].slice.call(t.querySelectorAll('button')); i = all.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); i = SF.clamp(i + d, 0, all.length - 1); all[i].focus(); all[i].scrollIntoView({ block: 'nearest', inline: 'center' });
      });
      grabScroll(t);
    });
    window.addEventListener('resize', function () { edges(); });
    /* night */
    var nl = $('div', 'sf-tl', nite); btn(nl, 'sf-sky', ICON.pause, 'Pause', function () { cmd('pause', true); });
    var bar = $('div', 'sf-nightbar', nite);
    E.cakes = $('div', 'sf-cakes', bar); E.cakes.setAttribute('role', 'img'); E.slots = [];
    for (var i = 0; i < SF.CAKES; i++) { var s = $('span', 'sf-cake', E.cakes, '<b>' + ICON.cake + '</b><u>' + ICON.wrap + '</u>'); s.state = 'home'; E.slots.push(s); }
    E.arc = $('div', 'sf-arc', bar, '<svg viewBox="0 0 200 84" aria-hidden="true"><path d="M22 66Q100 -26 178 66" fill="none" stroke="#1d1747" stroke-width="20" stroke-linecap="round"/><path d="M22 66Q100 -26 178 66" fill="none" stroke="#6d66cc" stroke-width="12" stroke-linecap="round"/><path class="sf-arcline" pathLength="100" d="M22 66Q100 -26 178 66" fill="none" stroke="#ffd95c" stroke-width="12" stroke-linecap="round"/></svg><i class="sf-ico sf-arcsun">' + ICON.sun + '</i><i class="sf-ico sf-arcmoon">' + ICON.moon + '</i>');
    E.arcline = E.arc.querySelector('.sf-arcline'); E.arcmoon = E.arc.querySelector('.sf-arcmoon');
    E.swing = btn(nite, 'sf-swing', ICON.pillow, 'Pillow swing', function (e, b) { pop(b.firstChild, 'sf-spin'); cmd('swing', 0); });
    E.join = btn(nite, 'sf-join', '', 'Player two: press Enter', function () { cmd('join'); }); pic('face', 'sparkle', E.join); $('i', 'sf-ico', E.join, ICON.enter);
    E.skip = btn(nite, 'sf-corner sf-sky sf-skip', ICON.skip, 'Skip', function () { say(); cmd('skip'); });
    /* floating */
    E.walk = $('div', 'sf-walk', root, ICON.paw); E.toast = $('div', 'sf-toasts', root); E.toast.setAttribute('aria-live', 'polite');
    E.held = $('div', 'sf-held', day); pic('icon', 'stand', E.held);
    E.cards = $('div', 'sf-cards', root);
    E.hand = $('div', 'sf-hand', root, ICON.hand); E.dots = $('div', 'sf-dots', root); for (i = 0; i < 7; i++) $('i', '', E.dots);
    /* news */
    SF.events.on('unlock', function (e) { (e.ids || []).forEach(function (id) { fresh[id] = 1; }); L.tray = null; });
    SF.events.on('sticker', function (e) { sticker(e.pair, e.b); });
    SF.events.on('nope', function (e) { if (e.why === 'undo') pop(E.undo, 'sf-no'); else if (e.why === 'stock') { var b = game && game.B && E.items && E.items[game.B.sel]; if (b) pop(b, 'sf-no'); } });
    SF.events.on('ui', function (e) { if (e.what === 'photo' && SF.game && SF.game.photo) { sfx('photo'); U.show('photo', SF.game.photo); } });
    SF.events.on('placed', function (e) { placedToday += (e.cells && e.cells.length) || 1; });
    SF.events.on('state', function (e) { if (e.state === 'day' && e.prev !== 'day') { placedToday = 0; dayT = 0; tonightKey = ''; } });
  };

  /* drag the strip with a mouse, like a finger would */
  function grabScroll(t) {
    var x = 0, s = 0, on = false, moved = false;
    t.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse' || e.button) return; on = true; moved = false; x = e.clientX; s = t.scrollLeft; });
    window.addEventListener('pointermove', function (e) { if (!on || t.querySelector('.sf-out-hand')) return; if (!(e.buttons & 1)) { on = false; return; } if (Math.abs(e.clientX - x) > 7) moved = true; if (moved) t.scrollLeft = s + x - e.clientX; });
    window.addEventListener('pointerup', function () { on = false; });
    t.addEventListener('click', function (e) { if (moved || swallow) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
  }
  /* pull a piece up out of the tray and drop it on the island */
  function pullOut(b, id, def) {
    var pid = null, x = 0, y = 0, out = false, ghost = null;
    function at(e, name) { var r = root.getBoundingClientRect(); cmd(name, e.clientX - r.left, e.clientY - r.top, false); }
    function over(e) { var r = E.dock.getBoundingClientRect(); return e.clientY < r.top; }
    function end(e, drop) { if (e.pointerId !== pid) return; pid = null; if (!out) return; out = false; if (ghost) ghost.remove(); ghost = null; b.classList.remove('sf-out-hand'); if (drop && over(e)) { at(e, 'begin'); cmd('end'); } cmd('hover', null); swallow = true; setTimeout(function () { swallow = false; }, 60); }
    b.addEventListener('pointerdown', function (e) { if (e.button || pid != null) return; pid = e.pointerId; x = e.clientX; y = e.clientY; });
    /* the release can happen anywhere, also before the piece was pulled out: never leave a finger behind */
    window.addEventListener('pointerup', function (e) { if (b.isConnected) end(e, true); }); window.addEventListener('pointercancel', function (e) { if (b.isConnected) end(e, false); });
    b.addEventListener('pointermove', function (e) {
      if (e.pointerId !== pid) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) { end(e, false); return; }
      if (!out) {
        if (y - e.clientY < 22 || y - e.clientY < Math.abs(e.clientX - x)) return;
        if (def.toy && !stockOf(id)) { pid = null; pop(b, 'sf-no'); return; }
        out = true; try { b.setPointerCapture(pid); } catch (err) { } cmd('select', id); b.classList.add('sf-out-hand'); ghost = $('div', 'sf-carry', root); pic('icon', id, ghost);
      }
      ghost.style.transform = 'translate(' + (e.clientX - root.getBoundingClientRect().left) + 'px,' + (e.clientY - root.getBoundingClientRect().top) + 'px)'; cls(ghost, 'sf-over', over(e)); if (over(e)) at(e, 'hover'); else cmd('hover', null);
    });
  }
  var swallow = false;
  function slide(d) { E.tray.scrollBy({ left: d * E.tray.clientWidth * 0.7, behavior: calm.matches ? 'auto' : 'smooth' }); }
  function edges() { if (!E.tray) return; var t = E.tray, m = t.scrollWidth - t.clientWidth; cls(E.dock, 'sf-canl', t.scrollLeft > 6); cls(E.dock, 'sf-canr', t.scrollLeft < m - 6); }

  /* ---------------- day ---------------- */
  function buildTray(ids) {
    var t = E.tray, group = null, last = ''; t.textContent = ''; E.items = {}; U.tray = ids;
    ids.forEach(function (id) {
      var def = SF.P[id], kind = def.toy ? 'toy' : def.decor ? 'decor' : 'build';
      if (kind !== last) { group = $('div', 'sf-group sf-' + kind, t); last = kind; }
      var b = btn(group, 'sf-piece', '', name(id), function () {
        if (def.toy && stockOf(id) === 0) { pop(b, 'sf-no'); sfx('nope'); }
        if (fresh[id]) { delete fresh[id]; cls(b, 'sf-new', false); }
        cmd('select', id);
      });
      pic('icon', id, b); if (def.colorable) $('em', 'sf-drop', b);
      if (def.toy) $('span', 'sf-badge', b);
      if (fresh[id]) { b.classList.add('sf-new'); $('span', 'sf-shine', b); }
      E.items[id] = b; pullOut(b, id, def);
    });
    requestAnimationFrame(function () { edges(); for (var i = 0; i < ids.length; i++) if (fresh[ids[i]]) { E.items[ids[i]].scrollIntoView({ block: 'nearest', inline: 'center' }); break; } });
  }
  function stockOf(id) { var s = (game.B && game.B.stock) || (game.fs && game.fs.stock) || {}; return s[id] || 0; }
  function buildPots(n) {
    E.pots.textContent = ''; E.pot = [];
    for (var i = 0; i < n; i++) (function (c) {
      var b = btn(E.pots, 'sf-pot' + (c === 16 ? ' sf-glowpot' : c === 17 ? ' sf-rainbow' : ''), '', 'Colour ' + (c + 1), function () { cmd('color', c); });
      b.style.setProperty('--c', css(SF.COLORS[c])); b.style.setProperty('--d', css(SF.COLORS[c], 0.78)); $('s', '', b); E.pot.push(b);
    })(i);
  }
  function faces(list) {
    E.faces.textContent = ''; E.face = {};
    list.forEach(function (f) {
      var k = f.kind, b = E.face[k] = btn(E.faces, 'sf-face', '', 'Try the ' + k + ' cheetah', function () { cmd('windup', k); });
      pic('face', k, b); if (f.n > 1) $('span', 'sf-badge', b).textContent = f.n; $('i', 'sf-ico sf-key', b, ICON.key);
    });
  }
  function v0(c) { return c || 0; }
  function dayFrame(dt) {
    var fs = game.fs, B = game.B, ids, k, id, n, v;
    if (!fs || !B) return;
    dayT += dt;
    ids = SF.progress ? SF.progress.unlocked(fs) : SF.TRAY; if (set('tray', ids.join())) { buildTray(ids); L.sel = L.stock = null; }
    if (set('sel', B.sel + '|' + B.tool)) {
      for (id in E.items) { v = B.tool === 'place' && id === B.sel; cls(E.items[id], 'sf-on', v); E.items[id].setAttribute('aria-pressed', v); if (v && L.sel) E.items[id].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' }); }
      cls(E.broom, 'sf-on', B.tool === 'broom'); cls(E.day, 'sf-sweeping', B.tool === 'broom'); cls(E.paint, 'sf-on', B.tool === 'paint'); E.broom.setAttribute('aria-pressed', B.tool === 'broom'); E.paint.setAttribute('aria-pressed', B.tool === 'paint'); cls(E.day, 'sf-painting', B.tool === 'paint');
    }
    v = ''; for (k = 0; k < SF.TOYS.length; k++) v += stockOf(SF.TOYS[k]) + ',';
    if (set('stock', v)) SF.TOYS.forEach(function (id) { var b = E.items[id]; if (!b) return; n = stockOf(id); var g = b.querySelector('.sf-badge'); if (g.textContent !== String(n)) { if (g.textContent) pop(g); g.textContent = n; } cls(b, 'sf-out', !n); b.setAttribute('aria-label', name(id) + ', ' + n + ' left'); });
    n = SF.progress && SF.progress.colors ? SF.progress.colors(fs) : 8; if (set('pots', n)) { buildPots(n); L.col = null; }
    if (set('col', (B.col || 0) + '|' + B.own)) { v = B.col || 0; E.day.style.setProperty('--sf-pot', v === 17 ? '#ff8fb8' : css(SF.COLORS[v])); cls(E.day, 'sf-ownpot', B.own); E.pot.forEach(function (b, i) { cls(b, 'sf-on', i === v); b.setAttribute('aria-pressed', i === v); }); if (E.pot[v]) E.pots.scrollLeft = E.pot[v].offsetLeft - E.pots.clientWidth / 2 + 28; }
    /* a tile shows the colour its piece will have: its own until a pot was tapped, then that one */
    if (set('tint', v0(B.col) + '|' + B.own + '|' + L.tray)) for (id in E.items) if (BASE[id] != null) tint(id, B.own ? (B.OWN && B.OWN[id]) || 0 : v0(B.col));
    /* who comes tonight */
    k = fs.seed + ':' + (game.tonight ? game.tonight.list.join() : ''); if (k !== tonightKey) { tonightKey = k; faces((game.tonight && game.tonight.faces) || []); L.wind = null; }
    v = ''; if (game.S && game.S.raiders) game.S.raiders.forEach(function (r) { if (r.windup && r.going !== 'gone') v = r.kind; }); if (set('wind', v)) for (k in E.face) cls(E.face[k], 'sf-on', k === v);
    /* fewer buttons for the very first minutes */
    v = game.moonReady !== false; cls(E.day, 'sf-notonight', !v && !forced); cls(E.moon, 'sf-ready', forced == null ? v && (placedToday >= 5 || dayT > 90) : forced);
    cls(E.day, 'sf-firstday', !fs.dawns); cls(E.held, 'sf-show', !!B.held);
    cls(E.day, 'sf-notools', fs.tut === 0 && !((game.fort && game.fort.count > 1) || placedToday)); cls(E.undo, 'sf-dim', B.steps === 0); cls(E.sweep, 'sf-gone', !game.fort || !game.fort.count); cls(E.up, 'sf-dim', game.cut == null); cls(E.down, 'sf-on', game.cut != null);
    n = game.fort ? game.fort.count || 0 : 0; if (set('jar', n < SF.CAP - 200 ? 0 : Math.round((n - SF.CAP + 200) / 10))) { cls(E.jar, 'sf-show', n >= SF.CAP - 200); E.jar.style.setProperty('--fill', SF.clamp((n - SF.CAP + 200) / 200, 0.05, 1)); }
  }

  /* ---------------- night ---------------- */
  function nightFrame() {
    var S = game.S; if (!S || !S.cakes) return;
    var home = S.cakes.stand, lost = S.cakes.lost, i, s, b, k = home + '|' + lost;
    if (set('cakes', k)) {
      for (i = 0; i < SF.CAKES; i++) {
        s = i < home ? 'home' : i >= SF.CAKES - lost ? 'lost' : 'away'; b = E.slots[i]; if (b.state === s) continue;
        pop(b, s === 'home' ? 'sf-back' : s === 'lost' ? 'sf-gone' : 'sf-pop'); b.classList.remove('sf-is-' + b.state); b.classList.add('sf-is-' + s); b.state = s;
      }
      E.cakes.setAttribute('aria-label', home + ' of ' + SF.CAKES + ' cupcakes safe');
    }
    cls(E.night, 'sf-quietly', game.quiet);
    k = SF.clamp((S.t || 0) / (S.len || 60), 0, 1);
    if (set('arc', Math.round(k * 250))) { var q = 1 - k; E.arcline.style.strokeDasharray = (k * 100).toFixed(1) + ' 200'; E.arcmoon.style.left = ((q * q * 22 + 2 * k * q * 100 + k * k * 178) / 2).toFixed(2) + '%'; E.arcmoon.style.top = ((q * q * 66 - 2 * k * q * 26 + k * k * 66) / 0.84).toFixed(2) + '%'; }
    var h = S.heroes && S.heroes[0], two = S.heroes && S.heroes.length > 1, touch = coarse.matches || (SF.input && SF.input.touch);
    cls(E.swing, 'sf-show', touch && !game.quiet); if (h) cls(E.swing, 'sf-wait', h.swingT != null && h.swingT < SF.HERO.swingCd);
    cls(E.join, 'sf-show', !two && !touch && !game.quiet);
  }

  /* ---------------- cards ---------------- */
  var CARDS = {}, MODAL = { clear: 1, choose: 1, present: 1, pause: 1, book: 1, photo: 1 };
  function open(n, data) {
    if (card && card.name === n && data == null) return;
    shut(true);
    var c = { name: n, el: $('div', 'sf-card sf-c-' + n, E.cards), data: data, timers: [], undo: [] };
    c.after = function (ms, fn) { c.timers.push(setTimeout(fn, ms)); };
    card = c; U.modal = MODAL[n] ? n : null; if (U.modal) { c.el.setAttribute('role', 'dialog'); c.el.setAttribute('aria-modal', 'true'); c.el.setAttribute('aria-label', n); if (SF.input && SF.input.reset) SF.input.reset(); }
    E.day.inert = E.night.inert = !!U.modal;
    CARDS[n](c, data); if (U.modal) { var f = c.el.querySelector('.sf-first') || c.el.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  }
  function shut(now) {
    if (!card) return; var c = card; card = null; U.modal = null; c.timers.forEach(clearTimeout); E.day.inert = E.night.inert = false;
    if (now || calm.matches) c.el.remove(); else { c.el.classList.add('sf-bye'); c.el.inert = true; setTimeout(function () { c.el.remove(); }, 240); }
  }
  function title(c, icon, label) { return $('div', 'sf-title', c, '<i class="sf-ico">' + icon + '</i><span>' + label + '</span>'); }
  function confetti(el, n) { if (calm.matches) return; var h = $('div', 'sf-confetti', el), i, b, a, d; for (i = 0; i < n; i++) { b = $('b', i % 3 ? '' : 'sf-round', h); a = i * 2.4; d = 24 + (i * 37 % 60); b.style.cssText = '--x:' + (Math.cos(a) * d).toFixed(1) + 'vmin;--y:' + (Math.sin(a) * d * 0.7 - 14).toFixed(1) + 'vmin;--r:' + (i * 73 % 720 - 360) + 'deg;--w:' + (i % 5 * 30) + 'ms;background:' + css(SF.COLORS[1 + i % 7]); } }

  /* the moon asks: cheeky night or sleepy night? */
  CARDS.choose = function (c) {
    var sky = function (a, b) { return '<defs><linearGradient id="g' + a.slice(1) + '" x2="0" y2="1"><stop stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs><rect width="240" height="240" fill="url(#g' + a.slice(1) + ')"/>'; };
    var stars = '<g fill="#fff3b8"><circle cx="30" cy="40" r="3"/><circle cx="84" cy="22" r="2.5"/><circle cx="130" cy="56" r="3"/><circle cx="206" cy="96" r="2.5"/><circle cx="24" cy="96" r="2.5"/><circle cx="110" cy="96" r="2"/></g>';
    var row = $('div', 'sf-two', c.el);
    var a = btn(row, 'sf-scene sf-raid', '', 'Cheeky cheetah night', function () { pick(a, 'raid'); }), b = btn(row, 'sf-scene sf-quiet', '', 'Sleepy night', function () { pick(b, 'quiet'); });
    a.classList.add('sf-first');
    $('div', 'sf-paint', a, '<svg viewBox="0 0 240 240" preserveAspectRatio="xMidYMid slice">' + sky('#3b3b9c', '#8a62c9') + stars + '<g transform="translate(168 14)">' + ICON.moon.replace('<svg', '<svg width="58" height="58"') + '</g><path d="M0 178q60-34 120-16t120-12v90H0z" fill="#4b9a63"/></svg>');
    pic('face', 'tiptoe', a, 'cheeky').classList.add('sf-big');
    $('div', 'sf-paint sf-front', a, '<svg viewBox="0 0 240 240" preserveAspectRatio="xMidYMax slice"><path d="M-10 250v-42q6-22 28-18 8-22 32-14 16-16 36-2 20-14 38 0 22-14 40 4 26-8 34 14 24-2 26 20 20 0 26 38z" fill="#6cc47e"' + K.replace('3.6', '6') + '/><g transform="translate(150 158)">' + ICON.cake.replace('<svg', '<svg width="66" height="66"') + '</g></svg>');
    $('div', 'sf-paint', b, '<svg viewBox="0 0 240 240" preserveAspectRatio="xMidYMid slice">' + sky('#27306f', '#5a7fc4') + stars + '<path d="M0 190h240v50H0z" fill="#a56a45"/><g' + K.replace('3.6', '6') + '><rect x="22" y="104" width="196" height="96" rx="26" fill="#d99a63"/><rect x="34" y="118" width="172" height="58" rx="24" fill="#fff6e3"/></g></svg>');
    pic('face', 'capy', b, 'sleep').classList.add('sf-big');
    $('div', 'sf-paint sf-front', b, '<svg viewBox="0 0 240 240" preserveAspectRatio="xMidYMax slice"><g' + K.replace('3.6', '6') + '><path d="M14 236v-42q0-20 22-18 40 12 84 0 44 12 84 0 22-2 22 18v42z" fill="#8fb6f2"/></g><g fill="#fff3b8"><circle cx="50" cy="206" r="7"/><circle cx="98" cy="214" r="7"/><circle cx="146" cy="206" r="7"/><circle cx="194" cy="214" r="7"/></g></svg>');
    $('i', 'sf-ico sf-zzz', b, ICON.zzz);
    [['Cheeky night', a], ['Sleepy night', b]].forEach(function (l) { $('span', 'sf-tag', l[1]).textContent = l[0]; });
    btn(c.el, 'sf-corner sf-coral', ICON.close, 'Back to building', function () { say(); cmd('choose', null); });
    function pick(el, what) { if (c.done) return; c.done = 1; say(); pop(el, 'sf-yes'); el.parentNode.classList.add('sf-picked'); el.classList.add('sf-mine'); c.after(calm.matches ? 60 : 420, function () { cmd('choose', what); }); }
  };

  /* a wrapped box, then what was in it, then one of three toys */
  CARDS.present = function (c, g) {
    g = g || game.gift || (game.fs && game.fs.gift) || {}; c.gift = g;
    var stage = $('div', 'sf-stage', c.el); $('div', 'sf-rays', stage);
    var box = btn(stage, 'sf-box sf-first', '', 'Open the present', burst);
    $('span', 'sf-boxart', box, svg('<ellipse cx="100" cy="186" rx="82" ry="11" fill="#4b2b1c" fill-opacity=".22"/><g class="sf-base">' + p('M28 84h144v82q0 14-14 14H42q-14 0-14-14z', '#6cb9f2') + p('M84 84h32v96H84z', '#ffd95c') + shine('M42 100v52', 6) + '</g><g class="sf-lid">' + p('M22 56h156q8 0 8 8v18q0 8-8 8H22q-8 0-8-8V64q0-8 8-8z', '#8fd0ff') + p('M82 56h36v34H82z', '#ffe28a') +
      p('M100 54Q58 56 52 34q0-20 20-16 20 6 28 36zM100 54q42 2 48-20 0-20-20-16-20 6-28 36z', '#f0745a') + p('M90 42h20q5 0 5 6v6q0 6-5 6H90q-5 0-5-6v-6q0-6 5-6z', '#ff9d80') + '</g>', '0 0 200 200'));
    c.after(1100, burst);                                           /* audio.js rings the unlock bells 1.1 s after the present lands */
    /* a child taps what he wants to have: any card, or anywhere once he has seen it, is a yes */
    c.el.addEventListener('click', function (e) { if (c.yes && !e.defaultPrevented && !(e.target.closest && e.target.closest('.sf-ok')) && performance.now() - c.newsAt > (e.target.closest && e.target.closest('.sf-gift') ? 250 : 1000)) c.yes(e.target.closest && e.target.closest('.sf-gift')); });
    function burst() {
      if (c.open) return; c.open = 1; box.classList.add('sf-burst'); sfx('drop'); confetti(stage, 28);
      c.after(calm.matches ? 50 : 330, function () { box.remove(); news(); });
    }
    function news() {
      var unlock = g.unlock || [], any = unlock.length || g.yard || g.colors || g.hat; if (!any) return toys();
      var row = $('div', 'sf-news', stage), i = 0;
      function add(k, label) { var d = $('div', 'sf-gift ' + k, row); d.style.setProperty('--i', i++); d.setAttribute('role', 'img'); d.setAttribute('aria-label', label); return d; }
      unlock.forEach(function (id) { var d = add('', name(id)); d.piece = id; var n = g.start && g.start[id]; pic('icon', id, d); if (n) copies($('div', 'sf-copies', d), n, id); });
      if (g.yard) $('div', 'sf-yard', add('sf-wide2', 'Bigger yard'), svg('<g>' + p('M100 24l84 46-84 46-84-46z', '#7fd08a') + p('M16 70l84 46v22L16 92zM184 70l-84 46v22l84-46z', '#d9a066') + '<path d="M100 44l48 26-48 26-48-26z" fill="#a8e6a0" stroke="#fff8e6" stroke-width="4" stroke-dasharray="7 7"/></g>' + arrow('M44 40L18 26M156 40l26-14M44 104l-26 14M156 104l26 14', '#ffd95c').replace(/"15"/, '"13"'), '0 0 200 150'));
      if (g.colors) { var d = add('sf-wide2', 'New colours'), w = $('div', 'sf-blobs', d), from = g.colors > 16 ? g.colors - 1 : 8; for (var k = from; k < g.colors; k++) $('b', k === 17 ? 'sf-rainbow' : '', w).style.background = k === 17 ? '' : css(SF.COLORS[k]); }
      if (g.hat) { d = add('', g.hat + ' hat'); pic('face', 'capy', d, 'happy'); $('i', 'sf-ico sf-onhead', d, ICON[g.hat] || ICON.crown); }
      c.newsAt = performance.now();
      c.yes = function (d) { c.yes = null; say(); if (d) { c.took = d.piece || null; pop(d); } if ((g.choices || []).length) { c.after(d && !calm.matches ? 260 : 0, function () { row.remove(); ok.remove(); toys(); }); } else c.after(d && !calm.matches ? 260 : 0, function () { finish(null); }); };
      var ok = btn(stage, 'sf-ok sf-mint', (g.choices || []).length ? ICON.next : ICON.check, 'Next', function () { if (c.yes) c.yes(null); }); ok.focus({ preventScroll: true });
    }
    function toys() {
      var list = g.choices || []; if (!list.length) return finish(null);
      var row = $('div', 'sf-choices', stage), first = null;
      list.forEach(function (id, i) {
        var b = btn(row, 'sf-toy', '', name(id) + ', ' + (g.copies || 1), function () { if (c.done) return; c.done = 1; b.classList.add('sf-mine'); row.classList.add('sf-picked'); sfx('unlock', { n: g.copies }); confetti(b, 14); c.after(calm.matches ? 80 : 760, function () { finish(id); }); });
        b.style.setProperty('--i', i); pic('icon', id, b); copies($('div', 'sf-copies', b), g.copies || 1, id); first = first || b;
      });
      first.focus({ preventScroll: true });
    }
    function copies(el, n, id) { for (var i = 0; i < n; i++) pic('icon', id, el); }
    function finish(id) { cmd('present', id); if (c.took && !id) cmd('select', c.took); if (card === c && !(game && game.state === 'present')) shut(); }
  };

  /* morning: the cupcakes are counted */
  CARDS.dawn = function (c, r) {
    r = r || game.result; $('i', 'sf-ico sf-sunup', c.el, ICON.sun); if (!r) return; var kept = r.kept == null ? SF.CAKES : r.kept, plate = $('div', 'sf-count', c.el);
    plate.setAttribute('role', 'img'); plate.setAttribute('aria-label', kept + ' of ' + SF.CAKES + ' cupcakes safe');
    for (var i = 0; i < SF.CAKES; i++) (function (i) {
      var s = $('span', 'sf-cake', plate, '<b>' + ICON.cake + '</b><u>' + ICON.wrap + '</u>');
      s.classList.add('sf-hid'); c.after(350 + i * 170, function () { s.classList.remove('sf-hid'); s.classList.add(i < kept ? 'sf-is-home' : 'sf-is-lost', i < kept ? 'sf-back' : 'sf-gone'); if (i < kept) sfx('plop', { n: i }); });
    })(i);
    c.after(350 + SF.CAKES * 170 + 120, function () { if (kept === SF.CAKES) { plate.classList.add('sf-all'); confetti(c.el, 30); sfx('room'); } });
  };
  CARDS.replay = function (c) { $('div', 'sf-bars', c.el); btn(c.el, 'sf-corner sf-sky', ICON.skip, 'Skip', function () { say(); cmd('skip'); }); };

  /* the Boing Book */
  function pairs() { if (SF.progress && SF.progress.pairs) return SF.progress.pairs; var a = []; SF.TOYS.forEach(function (x, i) { SF.TOYS.slice(i + 1).forEach(function (y) { a.push(x + '>' + y); }); }); return a; }
  function duo(parent, pair) { var t = pair.split('>'); pic('icon', t[0], parent); pic('icon', t[1], parent); }
  function has(book, k) { var t = k.split('>'); return book.indexOf(k) >= 0 || book.indexOf(t[1] + '>' + t[0]) >= 0; }
  CARDS.book = function (c) {
    var book = (game.fs && game.fs.book) || [], all = pairs(), pg = $('div', 'sf-page', c.el), t = title(pg, ICON.book, 'Boing Book'), n = 0;
    var grid = $('div', 'sf-stickers', pg); grid.tabIndex = 0; grid.setAttribute('role', 'list');
    all.forEach(function (k, i) { var got = has(book, k), s = $('div', 'sf-sticker' + (got ? ' sf-got' : ''), grid); n += got; s.style.setProperty('--i', i % 5); s.setAttribute('role', 'listitem'); s.setAttribute('aria-label', got ? k.split('>').map(name).join(' and ') : 'Not found yet'); duo(s, k); });
    $('div', 'sf-meter', t, '<i style="width:' + (n / all.length * 100) + '%"></i><b>' + n + ' / ' + all.length + '</b>');
    btn(c.el, 'sf-corner sf-coral sf-first', ICON.close, 'Close', function () { cmd('book'); });
  };
  function sticker(pair, gain) {
    if (!pair || !root) return; var t = $('div', 'sf-toast' + (game && game.state === 'day' ? '' : ' sf-small'), E.toast); t.setAttribute('role', 'img'); t.setAttribute('aria-label', 'New sticker: ' + pair.split('>').map(name).join(' and '));
    $('div', 'sf-rays', t); var s = $('div', 'sf-sticker sf-got', t); duo(s, pair); var pl = $('div', 'sf-plus', t, '<b>+1</b>'); pic('icon', gain || pair.split('>')[1], pl); L.stock = null;
    while (E.toast.children.length > 2) E.toast.firstChild.remove();
    setTimeout(function () { t.classList.add('sf-bye'); setTimeout(function () { t.remove(); }, 300); }, 2600);
  }

  /* pause: three forts and the big buttons */
  CARDS.pause = function (c) {
    var P = game.P || {}, slot = P.slot || 0, forts = P.forts || [], pg = $('div', 'sf-pausebox', c.el), row = $('div', 'sf-slots', pg);
    for (var i = 0; i < 3; i++) (function (i) {
      var mine = i === slot, fs = mine ? game.fs || forts[i] : forts[i];
      var b = btn(row, 'sf-slot' + (mine ? ' sf-on' : ''), '', fs ? 'Fort ' + (i + 1) : 'New fort', function () { if (mine) cmd('pause', false); else cmd('slot', i); });
      b.appendChild(thumb(fs, mine)); if (!fs) $('i', 'sf-ico sf-plusbig', b, ICON.plus); else { var d = $('span', 'sf-nights', b, '<i class="sf-ico">' + ICON.sun + '</i>'); $('b', '', d).textContent = fs.dawns || 0; }
    })(i);
    var bar = $('div', 'sf-bar', pg);
    btn(bar, 'sf-lilac', ICON.book, 'Boing Book', function () { cmd('book'); });
    btn(bar, 'sf-pink', ICON.camera, 'Photo', function () { cmd('photo'); });
    btn(bar, 'sf-play sf-mint sf-first', ICON.play, 'Play', function () { cmd('pause', false); });
    var m = btn(bar, 'sf-butter', '', 'Sound', function () { cmd('mute'); paintMute(); say(); }); m.innerHTML = '<i class="sf-ico"></i>';
    function muted() { return SF.audio && SF.audio.muted != null ? !!SF.audio.muted : !!P.muted; }
    function paintMute() { m.firstChild.innerHTML = muted() ? ICON.mute : ICON.sound; m.setAttribute('aria-pressed', muted()); L.muted = muted(); }
    c.tick = function () { if (muted() !== L.muted) paintMute(); }; paintMute();
    if (game.state === 'day' && game.fort && game.fort.count) btn(bar, 'sf-coral', ICON.bin, 'Clear all', function () { cmd('clear'); });
    btn(bar, '', ICON.home, 'Home', function () { cmd('home'); });
    var hats = SF.progress && SF.progress.hats && game.fs ? SF.progress.hats(game.fs) : [];
    if (hats.length) { var hr = $('div', 'sf-hats', pg), all = [null].concat(hats), els = all.map(function (h) { return btn(hr, 'sf-hat', ICON[h || 'nohat'], h ? h + ' hat' : 'No hat', function () { if ((game.fs.hat || null) !== h) cmd('hat', h); mark(game.fs.hat || null); }); }); mark(game.fs.hat || null); }
    function mark(h) { els.forEach(function (e, i) { cls(e, 'sf-on', all[i] === h); }); }
  };
  /* clear everything? Two pictures: the fort as it is, and the empty island */
  CARDS.clear = function (c) {
    $('div', 'sf-ask', c.el).textContent = 'Clear the whole island?';
    var row = $('div', 'sf-slots', c.el), keep = btn(row, 'sf-slot sf-first', '', 'Keep my fort', function () { say(); cmd('clear', false); }), go = btn(row, 'sf-slot', '', 'Clear it all', function () { say(); cmd('clear', true); });
    keep.appendChild(thumb(game.fs, true)); go.appendChild(thumb({}, false));
    [[keep, 'Keep it', ICON.check, 'sf-yesbig'], [go, 'Clear it', ICON.bin, 'sf-binbig']].forEach(function (k) { $('span', 'sf-tag', k[0]).textContent = k[1]; $('i', 'sf-ico ' + k[3], k[0], k[2]); });
  };
  /* a little corner view of a saved fort, drawn cube by cube and framed on what is built */
  function thumb(fs, mine) {
    var c = $('canvas', 'sf-thumb'), g = c.getContext('2d'), W = 400, H = 300, f = null, u = 13, x, y, z, s, k, id, r, h, up, X0 = 0, Y0 = 0, b = [99, 99, 99, 0, 0, 0]; c.width = W; c.height = H; c.setAttribute('aria-hidden', 'true');
    try { f = mine && game.fort ? game.fort : fs && fs.cells && SF.grid ? SF.grid.decode(fs) : null; } catch (e) { f = null; }
    var gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#8fd2f7'); gr.addColorStop(1, '#d8f1ff'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    function at(n) { return n && SF.PIECES[f.id[n]]; }
    if (f) for (k = 0; k < SF.N; k++) if (f.id[k]) { r = SF.XYZ(k); for (s = 0; s < 3; s++) { b[s] = Math.min(b[s], r[s]); b[s + 3] = Math.max(b[s + 3], r[s] + 1); } }
    if (b[0] > 90) b = [1, 0, 1, 23, 1, 23];
    var A = b[3] - b[0], B = b[5] - b[2], C = b[4]; u = SF.clamp(Math.min(W * 0.8 / ((A + B) * 0.87), H * 0.72 / ((A + B) * 0.5 + C)), 5, 14);
    X0 = W / 2 - ((b[0] + b[3]) - (b[2] + b[5])) / 2 * u * 0.87; Y0 = H * 0.52 - ((b[0] + b[3] + b[2] + b[5]) / 2 * 0.5 - C / 2) * u;
    function px(a, d) { return X0 + (a - d) * u * 0.87; } function py(a, e, d) { return Y0 + (a + d) * u * 0.5 - e * u; }
    function quad(col, line, a, e, d, a1, e1, d1, a2, e2, d2, a3, e3, d3) { g.beginPath(); g.moveTo(px(a, d), py(a, e, d)); g.lineTo(px(a1, d1), py(a1, e1, d1)); g.lineTo(px(a2, d2), py(a2, e2, d2)); g.lineTo(px(a3, d3), py(a3, e3, d3)); g.closePath(); g.fillStyle = col; g.fill(); g.strokeStyle = line || col; g.lineWidth = line ? 1.3 : 0.8; g.stroke(); }
    quad('#d9a066', INK, -3, -2, 27, 27, -2, 27, 27, 0, 27, -3, 0, 27); quad('#c48a52', INK, 27, -2, -3, 27, -2, 27, 27, 0, 27, 27, 0, -3); quad(fs ? '#8fd77f' : '#bfe0b2', INK, -3, 0, -3, 27, 0, -3, 27, 0, 27, -3, 0, 27);
    if (!f) return c;
    g.lineJoin = 'round';
    for (s = 0; s <= 46; s++) for (y = 0; y < SF.H; y++) for (x = Math.max(0, s - 23); x <= Math.min(23, s); x++) {
      z = s - x; k = SF.I(x, y, z); id = SF.PIECES[f.id[k]]; if (!id) continue;
      if (id.flat) {                                                /* flat things: a little round blob */
        r = id.toy ? { tramp: [0.3, 0.62, 0.95], bath: [1, 0.72, 0.86], whoopee: [1, 0.4, 0.6], honey: [1, 0.76, 0.2], soap: [0.6, 0.92, 0.86], bed: [0.56, 0.74, 1] }[id.id] || [1, 0.5, 0.4] : id.id === 'lantern' ? [1, 0.88, 0.4] : SF.COLORS[Math.min(16, f.col[k])];
        g.beginPath(); g.ellipse(px(x + 0.5, z + 0.5), py(x + 0.5, 0.18 + y, z + 0.5), u * 0.56, u * 0.36, 0, 0, 7); g.fillStyle = css(r); g.fill(); g.strokeStyle = INK; g.lineWidth = 1.3; g.stroke(); continue;
      }
      h = id.h || 1; up = at(y < 11 ? SF.I(x, y + 1, z) : 0);
      r = id.id === 'stand' ? [1, 0.62, 0.8] : id.id === 'door' ? [0.72, 0.46, 0.28] : id.id === 'window' ? [0.78, 0.92, 1] : id.id === 'glove' ? [0.5, 0.36, 0.8] : id.id === 'pipe' ? [0.35, 0.8, 0.45] : id.id === 'trapdoor' ? [0.7, 0.47, 0.28] : SF.COLORS[f.col[k]] || SF.COLORS[0];
      if (id.colorable && f.col[k] === 17) r = SF.COLORS[2 + (x + y + z) % 6];
      quad(css(r, 0.84), 'rgba(75,43,28,.5)', x, y, z + 1, x + 1, y, z + 1, x + 1, y + h, z + 1, x, y + h, z + 1); quad(css(r, 0.68), 'rgba(75,43,28,.5)', x + 1, y, z, x + 1, y, z + 1, x + 1, y + h, z + 1, x + 1, y + h, z);
      if (!(up && up.solid)) quad(css(r, 1.06), 'rgba(75,43,28,.5)', x, y + h, z, x + 1, y + h, z, x + 1, y + h, z + 1, x, y + h, z + 1);
    }
    return c;
  }

  /* a photo to keep */
  CARDS.photo = function (c, src) {
    src = src || game.photo; var fr = $('div', 'sf-polaroid', c.el), img = $('img', '', fr), url = ''; img.alt = 'Photo of your fort'; img.draggable = false;
    try { url = typeof src === 'string' ? src : src.toDataURL('image/png'); } catch (e) { url = ''; } if (url) img.src = url;
    $('div', 'sf-flash', c.el);
    var bar = $('div', 'sf-bar', c.el), b = btn(bar, 'sf-play sf-mint sf-first', ICON.save, 'Save the photo', function () {
      var a = document.createElement('a'); a.href = url; a.download = 'snack-fort.png'; document.body.appendChild(a); a.click(); a.remove(); b.firstChild.innerHTML = ICON.check; pop(b);
    });
    btn(bar, 'sf-coral', ICON.close, 'Close', function () { say(); closePhoto(); });
  };
  function closePhoto() { shut(); }

  /* ---------------- what is on screen ---------------- */
  U.show = function (n, data) {
    if (!root) U.init(); game = SF.game || game; if (!root || !game) return;
    if (!n || !CARDS[n]) { shut(); return; }
    if (n === 'present' && card && card.name === 'present' && card.gift === data) return;
    open(n, data);
  };
  U.back = function () { if (!card) return false; if (card.name === 'photo') { closePhoto(); return true; } if (card.name === 'book') { cmd('book'); return true; } if (card.name === 'choose') { cmd('choose', null); return true; } if (card.name === 'clear') { cmd('clear', false); return true; } return card.name === 'present'; };
  U.glow = function (b) { forced = b; };
  function wanted() { if (game.screen && CARDS[game.screen]) return game.screen; if (game.paused) return 'pause'; return { choose: 1, present: 1, dawn: 1, replay: 1 }[game.state] ? game.state : null; }

  function paintLate(dt) {
    if (!late.length || (lateT -= dt) > 0) return; var t = performance.now(), c, miss = 0;
    while (late.length && performance.now() - t < 7) { c = late.shift(); if (c.isConnected && !draw(c)) { late.push(c); if (++miss >= late.length) { lateT = 0.4; break; } } }
  }
  U.frame = function (g, dt) {
    if (!root) U.init(); game = g || SF.game; if (!root || !game) return; dt = dt || 0; clock += dt;
    paintLate(dt);
    var st = game.state, w = wanted();
    if (set('state', st)) root.setAttribute('data-state', st);
    cls(E.day, 'sf-show', st === 'day' && !game.intro && !w && !(card && card.name === 'photo')); cls(E.night, 'sf-show', st === 'night' && !w && !(card && card.name === 'photo'));
    if (st !== 'night' && L.cakes) { L.cakes = null; E.slots.forEach(function (s) { s.className = 'sf-cake'; s.state = 'home'; }); }
    if (!(card && card.name === 'photo')) { if (w && (!card || card.name !== w)) open(w); else if (!w && card) shut(); }
    if (st === 'day') dayFrame(dt); else if (st === 'night') nightFrame();
    if (card && card.tick) card.tick();
    cls(E.walk, 'sf-show', st === 'day' && game.walking);
    wiggle(st === 'day' ? game.wiggle : null); if (!byHand) hint(U.modal ? null : game.hint); moveHand(dt);
  };

  /* ---------------- the ghost hand ---------------- */
  var byHand = false, ha = [0, 0], hb = [0, 0], hh = { kind: 'tap', from: null, to: null };
  function wiggle(id) { var n = !id ? null : id === 'moon' ? E.moon : E.items && E.items[id]; if (n === wigging) return; if (wigging) wigging.classList.remove('sf-nudge'); wigging = n || null; if (n) n.classList.add('sf-nudge'); }
  /* where on the screen a finger has to go to mean this cell: a spot of it that is not hidden behind a wall, looked for twice a second */
  var aims = {}, SPOTS = [[0.5, 0.5], [0.5, 0.2], [0.2, 0.5], [0.8, 0.5], [0.5, 0.8], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]];
  function cell(c, out, face) {
    var R = SF.render, k = c && c.join(), a = aims[k], p, h, i, q, best = null; if (!c || !R || !R.project) return null;
    if (!a || clock - a.t > 0.5) {
      if (face && R.cam) { q = Math.sin(R.cam.yaw) * face[0] + Math.cos(R.cam.yaw) * face[1] < 0 ? -0.5 : 0.5; best = [0.5 + face[0] * q, 0.5, 0.5 + face[1] * q]; }       /* the side of a wall that looks at us */
      else if (R.pick) for (i = 0; i < SPOTS.length && !best; i++) { p = R.project(c[0] + SPOTS[i][0], c[1] + 0.02, c[2] + SPOTS[i][1]); h = p && R.pick(p.x, p.y); if (h && h.px === c[0] && h.py === c[1] && h.pz === c[2]) best = [SPOTS[i][0], 0.02, SPOTS[i][1]]; }
      if (!a) { if (Object.keys(aims).length > 40) aims = {}; } a = aims[k] = { t: clock, at: best || (a && a.at) || [0.5, 0.15, 0.5] };
    }
    q = R.project(c[0] + a.at[0], c[1] + a.at[1], c[2] + a.at[2]); if (!q) return null; out[0] = q.x; out[1] = q.y; return out;
  }
  U.aim = function (c, face) { return cell(c, [0, 0], face); };
  function hint(h) {
    if (!h) { if (hand) grip(null); return; }
    var c = h.cells || [], r; hh.kind = 'tap'; hh.to = null; hh.from = null;
    if (h.kind === 'drag') { hh.kind = 'drag'; hh.from = cell(c[0], ha); hh.to = cell(c[c.length - 1], hb); }
    else if (h.kind === 'tray') { hh.from = 'tray:' + h.id; if (c.length && (hh.to = cell(c[0], hb, h.face))) hh.kind = 'drag'; }
    else if (h.kind === 'place') hh.from = cell(c[0], ha, h.face);
    else if (h.kind === 'moon') hh.from = 'moon';
    else if (h.kind === 'raider' && game.S) { r = game.S.raiders.filter(function (x) { return x.uid === h.uid; })[0]; if (r && SF.render && SF.render.project) { r = SF.render.project(r.x, r.y + 0.5, r.z); if (r) { ha[0] = r.x; ha[1] = r.y; hh.from = ha; } } }
    grip(hh.from ? hh : null);
  }
  U.spot = function (n) {
    var t = String(n).split(':'), e = t[0] === 'tray' ? E.items && E.items[t[1]] : t[0] === 'face' ? E.face && E.face[t[1]] : t[0] === 'color' ? E.pot && E.pot[t[1]] : E[n]; if (!e || !e.getBoundingClientRect) return null;
    var r = e.getBoundingClientRect(), b = root.getBoundingClientRect(); return r.width ? { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, el: e } : null;
  };
  /* css px at the bottom that the tray covers by day */
  U.floor = function () { var r = E.dock && root ? E.dock.getBoundingClientRect() : null; return r && r.height ? Math.max(0, root.getBoundingClientRect().bottom - r.top) : 0; };
  U.hand = function (h) { byHand = !!h; grip(h); };
  function grip(h) {
    if (!root) return; var key = h ? h.kind + '|' + (typeof h.from === 'string' ? h.from : '') : '';
    if (!hand || !h || hand.key !== key) { if (hand && hand.wig) hand.wig.classList.remove('sf-wiggle'); var t = hand && h ? hand.t : 0; hand = h ? { t: t, key: key } : null; }
    if (h) { hand.kind = h.kind; hand.from = h.from; hand.to = h.to; }
    cls(E.hand, 'sf-show', !!h); cls(E.dots, 'sf-show', !!h && h.kind === 'drag');
  }
  function point(v) { if (!v) return null; if (typeof v === 'string') return U.spot(v); return v.length ? { x: v[0], y: v[1] } : v; }
  function moveHand(dt) {
    if (!hand) return; var a = point(hand.from), b = point(hand.to) || a, t, x, y, press = 0, op = 1, i; if (!a) { E.hand.style.opacity = 0; return; }
    if (a.el !== hand.wig) { if (hand.wig) hand.wig.classList.remove('sf-wiggle'); hand.wig = a.el; if (a.el) a.el.classList.add('sf-wiggle'); }
    hand.t += dt; x = a.x; y = a.y;
    if (calm.matches) { x = b.x; y = b.y; }
    else if (hand.kind === 'drag') {
      t = hand.t % 2.6; op = SF.clamp(Math.min(t / 0.25, (2.5 - t) / 0.25), 0, 1); press = SF.clamp((t - 0.3) / 0.15, 0, 1) * SF.clamp((2.1 - t) / 0.15, 0, 1);
      var k = SF.clamp((t - 0.5) / 1.4, 0, 1); k = k * k * (3 - 2 * k); x = SF.lerp(a.x, b.x, k); y = SF.lerp(a.y, b.y, k);
    } else { t = hand.t % 1.3; press = t < 0.45 ? 0 : t < 0.6 ? (t - 0.45) / 0.15 : t < 0.8 ? 1 : t < 0.95 ? 1 - (t - 0.8) / 0.15 : 0; }
    E.hand.style.opacity = op; E.hand.style.transform = 'translate(' + x.toFixed(1) + 'px,' + (y + (1 - press) * 14).toFixed(1) + 'px) scale(' + (1.06 - press * 0.14).toFixed(3) + ')'; cls(E.hand, 'sf-press', press > 0.9);
    if (hand.kind === 'drag') for (i = 0; i < 7; i++) E.dots.children[i].style.transform = 'translate(' + SF.lerp(a.x, b.x, i / 6).toFixed(1) + 'px,' + SF.lerp(a.y, b.y, i / 6).toFixed(1) + 'px)';
  }
  U.ICON = ICON;
})();
