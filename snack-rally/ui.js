/* =====================================================================
 * SNACK RALLY - ui.js : menus, HUD, pause, results, podium, help cards.
 * OWNER: UI lane (also owns ui.css, modes.js, input.js).
 * =====================================================================
 * GAME -> UI (game.js calls these)
 *   SR.ui.init(game)              once at boot (DOM ready, canvases exist)
 *   SR.ui.frame(ctx2d, game, dt)  every frame: the HUD on the 2D canvas,
 *                                 per game.views[i] inside view.px (CSS px),
 *                                 (on top of SR.fx.drawOverlay(ctx, view.px, kart,
 *                                 game.time) per player; also steps the menu
 *                                 attract race and polls gamepads.
 *   SR.ui.show(screen, params)    open a screen (the ?screen= hook):
 *        title players racers tracks speed help pause results podium
 *        (aliases: racer, track, class, cls, controls). pause / results /
 *        podium start a demo race (or a whole demo cup) to have something
 *        to show. help takes ?kind=keys1|keys2|touch|pad.
 * MENU FLOW (no reading needed: pictures, big buttons)
 *   title (giant Play) -> players (1 or 2) -> racers (P1, then P2) ->
 *   tracks (a row per cup: 3 tracks + its trophy) -> speed (3 faces) ->
 *   help card (only the first time per control kind) -> race.
 *   Mouse, touch, keyboard ('menu' events: arrows, Enter/Space, Esc) and
 *   gamepads (SR.input.pollPads -> the same 'menu' events) all drive it.
 * MENU BACKDROP  a live attract race (AI only, never on the bus for audio:
 *   ev.race !== SR.game.race) drawn through game.backdrop = {race, views,
 *   alpha} (game.js renders it while game.race is null).
 * SAVE  one localStorage key: SR.game.save('profile', {...}) ->
 *   'snackRally.profile' = {racer, racer2, track, cls, players, autoGas,
 *   trophies {cls or 'wild-'+cls: best cup place 1..3}, seen {helpKind: true}}.
 *   (game.js itself keeps 'snackRally.muted' for the M key; the pause
 *   menu's mute button uses the same SR.audio.setMuted + game.save.)
 * GADGET ICONS  SR.ui.icons[id](ctx, cx, cy, r) for every gadget id (r =
 *   radius). A gadget def may bring its own: def.icon(ctx, cx, cy, size,
 *   time) (size = box edge, items.js contract) wins.
 *   SR.ui.drawIcon(ctx, id, cx, cy, r) draws whichever exists.
 * PORTRAITS  assets/snack-rally/racers/<id>.png when it loads; otherwise a
 *   3D portrait function if a lane provides one (SR.models.portrait or
 *   SR.render.portrait: fn(racerId, sizePx) -> canvas | dataURL string);
 *   otherwise a drawn 2D face in the racer's colours (SR.ui.drawFace).
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var U = SR.ui = SR.ui || {};
  var game = null;
  var HAS_DOM = typeof document !== 'undefined';
  var FONT = 'ui-rounded, "Trebuchet MS", system-ui, sans-serif';
  var INK = '#2b1d14', CREAM = '#fff7de', NIGHT = '#2d1955';
  var P_COL = ['#ff5fa8', '#3fd7ff'];
  var CHEERS = ['Champion!', 'Super!', 'Great!', 'Awesome!', 'Nice one!', 'Cool!', 'Yay!', 'Big cheer!'];

  U.frames = 0;
  U.screen = null;          /* current menu screen name */
  U.overlay = null;         /* 'pause' | 'results' | 'podium' | null */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function css(c, a) {
    if (!c) return '#888';
    var s = Math.round(clamp(c[0], 0, 1) * 255) + ',' + Math.round(clamp(c[1], 0, 1) * 255) + ',' + Math.round(clamp(c[2], 0, 1) * 255);
    return a == null ? 'rgb(' + s + ')' : 'rgba(' + s + ',' + a + ')';
  }
  function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function ord(n) { return n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'); }
  function suffix(n) { return ord(n).slice(String(n).length); }
  function fmtTime(t) {
    if (!(t >= 0) || !isFinite(t)) return '';
    var m = Math.floor(t / 60), s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  U.ord = ord; U.fmtTime = fmtTime;

  /* ================================================================ PROFILE */
  var prof = null;
  var PDEF = { racer: 'capy', racer2: 'sparkle', track: 'grove', cls: 'chill', players: 1, autoGas: 'auto', trophies: {}, seen: {} };
  function profile() {
    if (prof) return prof;
    var p = (game && game.load) ? game.load('profile', null) : null;
    prof = {};
    for (var k in PDEF) prof[k] = (p && p[k] != null) ? p[k] : (typeof PDEF[k] === 'object' ? {} : PDEF[k]);
    if (!SR.racers.has(prof.racer)) prof.racer = 'capy';
    if (!SR.racers.has(prof.racer2) || prof.racer2 === prof.racer) prof.racer2 = SR.racers.ids().filter(function (id) { return id !== prof.racer; })[0];
    if (SR.tracks.ids().length && !SR.tracks.has(prof.track)) prof.track = SR.tracks.ids()[0];
    if (!SR.classes.has(prof.cls)) prof.cls = 'chill';
    return prof;
  }
  function saveProfile() { if (game && game.save) game.save('profile', prof); }
  U.profile = profile;
  /* profile.trophies key: the Snack Cup keeps the plain class id (old saves stay valid), other cups 'wild-chill' */
  function trophyKey(cupId, cls) { return !cupId || cupId === SR.CUPS[0].id ? cls : cupId + '-' + cls; }

  /* ================================================================ GADGET ICONS (2D canvas) */
  function circ(ctx, x, y, r, fill, lw) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw) { ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke(); }
  }
  function shine(ctx, x, y, r) { ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, -0.6, 0, Math.PI * 2); ctx.fill(); }
  U.icons = {
    berry: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1), b = r * 0.42;
      [[-0.42, 0.28], [0.42, 0.28], [0, -0.22]].forEach(function (o) { circ(ctx, x + o[0] * r, y + o[1] * r, b, '#8e3bd8', lw); shine(ctx, x + o[0] * r - b * 0.35, y + o[1] * r - b * 0.35, b * 0.25); });
      ctx.fillStyle = '#4cc25a'; ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.8;
      ctx.beginPath(); ctx.ellipse(x - r * 0.18, y - r * 0.72, r * 0.26, r * 0.12, -0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + r * 0.2, y - r * 0.74, r * 0.26, r * 0.12, 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    },
    melon: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1);
      circ(ctx, x, y, r * 0.82, '#3fae4a');
      ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * 0.82, 0, Math.PI * 2); ctx.clip();
      ctx.strokeStyle = '#1d6b2c'; ctx.lineWidth = r * 0.14;
      for (var i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(x + i * r * 0.36, y, r * 0.12, r * 0.95, 0, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
      circ(ctx, x, y, r * 0.82, null, lw);
      shine(ctx, x - r * 0.35, y - r * 0.38, r * 0.18);
    },
    puddle: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1);
      ctx.beginPath();
      for (var i = 0; i <= 24; i++) {
        var a = i / 24 * Math.PI * 2, rr = r * (0.78 + 0.12 * Math.sin(a * 5) + 0.06 * Math.cos(a * 3));
        var px = x + Math.cos(a) * rr, py = y + 0.15 * r + Math.sin(a) * rr * 0.62;
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath(); ctx.fillStyle = '#ff9a2e'; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = '#ffd07a'; ctx.beginPath(); ctx.ellipse(x - r * 0.25, y, r * 0.3, r * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      circ(ctx, x + r * 0.42, y - r * 0.55, r * 0.13, '#ff9a2e', lw * 0.7);
    },
    whoopee: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1);
      ctx.fillStyle = '#ff6fa8'; ctx.strokeStyle = INK; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(x + r * 0.5, y + r * 0.05); ctx.lineTo(x + r * 0.95, y - r * 0.22); ctx.lineTo(x + r * 0.95, y + r * 0.32); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x - r * 0.08, y + r * 0.08, r * 0.7, r * 0.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffd1e4'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.12, r * 0.25, r * 0.12, -0.3, 0, Math.PI * 2); ctx.fill();
    },
    soda: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1), w = r * 0.62, h = r * 1.25;
      ctx.lineWidth = lw; ctx.strokeStyle = INK;
      roundRect(ctx, x - w / 2, y - h / 2 + r * 0.25, w, h, w * 0.3); ctx.fillStyle = '#2fc2a5'; ctx.fill(); ctx.stroke();
      roundRect(ctx, x - w * 0.28, y - h / 2 - r * 0.05, w * 0.56, r * 0.32, r * 0.08); ctx.fillStyle = '#ff5a4e'; ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff7de'; roundRect(ctx, x - w / 2 + lw, y + r * 0.05, w - lw * 2, r * 0.3, 2); ctx.fill();
      circ(ctx, x + r * 0.55, y - r * 0.55, r * 0.12, '#bff6ff', lw * 0.5); circ(ctx, x + r * 0.7, y - r * 0.15, r * 0.08, '#bff6ff', lw * 0.5);
      circ(ctx, x - r * 0.6, y - r * 0.4, r * 0.1, '#bff6ff', lw * 0.5);
    },
    bubble: function (ctx, x, y, r) {
      var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r * 0.85);
      g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.55, 'rgba(160,230,255,0.55)'); g.addColorStop(0.85, 'rgba(255,160,230,0.6)'); g.addColorStop(1, 'rgba(255,240,140,0.8)');
      circ(ctx, x, y, r * 0.82, g, Math.max(2, r * 0.1));
      shine(ctx, x - r * 0.35, y - r * 0.38, r * 0.2);
    },
    bees: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.09);
      function bee(bx, by, s) {
        ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.strokeStyle = INK; ctx.lineWidth = lw * s;
        ctx.beginPath(); ctx.ellipse(bx - r * 0.12 * s, by - r * 0.34 * s, r * 0.2 * s, r * 0.14 * s, -0.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(bx + r * 0.14 * s, by - r * 0.34 * s, r * 0.2 * s, r * 0.14 * s, 0.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.save(); ctx.beginPath(); ctx.ellipse(bx, by, r * 0.42 * s, r * 0.3 * s, 0, 0, Math.PI * 2); ctx.fillStyle = '#ffd23f'; ctx.fill(); ctx.clip();
        ctx.fillStyle = INK; ctx.fillRect(bx - r * 0.12 * s, by - r * s, r * 0.12 * s, 2 * r * s); ctx.fillRect(bx + r * 0.12 * s, by - r * s, r * 0.1 * s, 2 * r * s);
        ctx.restore();
        ctx.beginPath(); ctx.ellipse(bx, by, r * 0.42 * s, r * 0.3 * s, 0, 0, Math.PI * 2); ctx.stroke();
        circ(ctx, bx - r * 0.25 * s, by - r * 0.05 * s, r * 0.05 * s, INK);
      }
      bee(x - r * 0.3, y + r * 0.25, 0.8); bee(x + r * 0.28, y - r * 0.1, 1);
    },
    honker: function (ctx, x, y, r) {
      var lw = Math.max(2, r * 0.1);
      ctx.lineWidth = lw; ctx.strokeStyle = INK;
      ctx.fillStyle = '#ffc93c';
      ctx.beginPath(); ctx.moveTo(x - r * 0.35, y - r * 0.12); ctx.lineTo(x + r * 0.55, y - r * 0.62); ctx.lineTo(x + r * 0.55, y + r * 0.62); ctx.lineTo(x - r * 0.35, y + r * 0.12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x + r * 0.55, y, r * 0.16, r * 0.62, 0, 0, Math.PI * 2); ctx.fillStyle = '#ffe58a'; ctx.fill(); ctx.stroke();
      circ(ctx, x - r * 0.58, y, r * 0.32, '#ff5a4e', lw);
      ctx.strokeStyle = '#fff7de'; ctx.lineWidth = lw * 0.8; ctx.lineCap = 'round';
      [0.85, 1.05].forEach(function (k) { ctx.beginPath(); ctx.arc(x + r * 0.5, y, r * k, -0.5, 0.5); ctx.stroke(); });
    }
  };
  var fitCache = {};
  function iconFit(id, def) {
    if (fitCache[id]) return fitCache[id];
    var f = { k: 1, dx: 0, dy: 0 };
    try {
      if (HAS_DOM) {
        var c = document.createElement('canvas'); c.width = c.height = 300;
        var x2 = c.getContext('2d');
        def.icon(x2, 150, 150, 100, 0);
        var d = x2.getImageData(0, 0, 300, 300).data, x0 = 300, y0 = 300, x1 = -1, y1 = -1;
        for (var yy = 0; yy < 300; yy += 2) for (var xx = 0; xx < 300; xx += 2) {
          if (d[(yy * 300 + xx) * 4 + 3] > 24) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
        }
        if (x1 > x0 && y1 > y0) {
          var ext = Math.max(x1 - x0, y1 - y0) + 2;
          f.k = clamp(100 / ext, 0.3, 3);
          f.dx = ((x0 + x1) / 2 - 150) * f.k; f.dy = ((y0 + y1) / 2 - 150) * f.k;
        }
      }
    } catch (e) { /* keep 1:1 */ }
    return (fitCache[id] = f);
  }
  U.drawIcon = function (ctx, id, x, y, r) {
    var def = id && SR.items.get(id);
    ctx.save();
    try {
      if (def && typeof def.icon === 'function') {
        /* items.js contract: icon(ctx, x, y, size, time) fills a size x size box. The
         * drawing is measured once so it fits the 2r box whatever its real extent. */
        var f = iconFit(id, def), B = r * 2 * f.k;
        def.icon(ctx, x - f.dx * B / 100, y - f.dy * B / 100, B, U.time || 0);
      }
      else if (U.icons[id]) U.icons[id](ctx, x, y, r);
      else if (id) {
        circ(ctx, x, y, r * 0.8, '#ffd15c', Math.max(2, r * 0.1));
        ctx.fillStyle = INK; ctx.font = '900 ' + Math.round(r * 0.9) + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(((def && def.name) || id).charAt(0).toUpperCase(), x, y + 1);
      }
    } catch (e) { /* a broken icon never breaks the HUD */ }
    ctx.restore();
  };
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  U.roundRect = roundRect;

  /* ================================================================ FACES (2D portrait fallback) */
  U.drawFace = function (ctx, id, S) {
    var rc = SR.racers.get(id); if (!rc) return;
    var c = rc.colors, main = css(c.main), dark = css(mixc(c.main, [0, 0, 0], 0.3)), lw = Math.max(2, S * 0.028);
    var cx = S / 2, cy = S * 0.54, R = S * 0.3;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    function stroke() { ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke(); }
    function ell(x, y, rx, ry, rot, fill) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); stroke(); }
    /* backdrop disc */
    ctx.beginPath(); ctx.arc(cx, S / 2, S * 0.47, 0, Math.PI * 2); ctx.fillStyle = css(mixc(c.kart, [1, 1, 1], 0.45)); ctx.fill();
    /* body / clothes at the bottom */
    var bodyCol = id === 'doodle' ? '#ffffff' : css(id === 'sparkle' || id === 'biscuit' || id === 'waddles' ? c.main : c.second);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, S / 2, S * 0.47, 0, Math.PI * 2); ctx.clip();
    ctx.beginPath(); ctx.ellipse(cx, S * 1.02, S * 0.36, S * 0.3, 0, 0, Math.PI * 2); ctx.fillStyle = bodyCol; ctx.fill(); stroke();
    ctx.restore();
    if (id === 'biscuit' || id === 'waddles') { FACE2[id](ctx, rc, S, cx, cy, R, ell, stroke, lw); return; }
    /* ears / horn / mane behind the head */
    if (id === 'capy' || id === 'momo') { ell(cx - R * 0.72, cy - R * 0.78, R * 0.2, R * 0.17, 0, dark); ell(cx + R * 0.72, cy - R * 0.78, R * 0.2, R * 0.17, 0, dark); }
    else if (id === 'dash' || id === 'boss') { ell(cx - R * 0.75, cy - R * 0.75, R * 0.24, R * 0.24, 0, main); ell(cx + R * 0.75, cy - R * 0.75, R * 0.24, R * 0.24, 0, main); }
    else if (id === 'coincat') {
      [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.moveTo(cx + sd * R * 0.25, cy - R * 0.85); ctx.lineTo(cx + sd * R * 0.9, cy - R * 1.25); ctx.lineTo(cx + sd * R * 0.92, cy - R * 0.4); ctx.closePath(); ctx.fillStyle = main; ctx.fill(); stroke(); });
    } else if (id === 'squeak') { ell(cx - R * 0.85, cy - R * 0.85, R * 0.48, R * 0.48, 0, main); ell(cx + R * 0.85, cy - R * 0.85, R * 0.48, R * 0.48, 0, main); ell(cx - R * 0.85, cy - R * 0.85, R * 0.28, R * 0.28, 0, css(c.accent)); ell(cx + R * 0.85, cy - R * 0.85, R * 0.28, R * 0.28, 0, css(c.accent)); }
    else if (id === 'sparkle') {
      var mane = rc.mane || [c.second];
      for (var i = mane.length - 1; i >= 0; i--) ell(cx - R * 0.55 - i * R * 0.07, cy - R * 0.25 + i * R * 0.2, R * 0.42, R * 0.5, -0.4, css(mane[i]));
      ell(cx - R * 0.45, cy - R * 0.95, R * 0.16, R * 0.26, -0.3, main); ell(cx + R * 0.45, cy - R * 0.95, R * 0.16, R * 0.26, 0.3, main);
    }
    /* head */
    if (id === 'doodle') {
      ctx.beginPath(); ctx.moveTo(cx - R, cy + R * 0.8); ctx.lineTo(cx - R, cy - R * 0.1); ctx.arc(cx, cy - R * 0.1, R, Math.PI, 0); ctx.lineTo(cx + R, cy + R * 0.8);
      for (var w = 0; w < 4; w++) { var x0 = cx + R - w * R / 2; ctx.quadraticCurveTo(x0 - R * 0.125, cy + R * 1.05, x0 - R * 0.25, cy + R * 0.8); ctx.quadraticCurveTo(x0 - R * 0.375, cy + R * 0.55, x0 - R * 0.5, cy + R * 0.8); }
      ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill(); stroke();
    } else {
      var hr = id === 'boss' ? R * 1.08 : id === 'momo' ? R * 1.05 : R;
      ell(cx, cy, hr, hr * (id === 'capy' || id === 'momo' ? 0.9 : 0.95), 0, main);
    }
    /* spots */
    if (id === 'dash' || id === 'boss') {
      ctx.fillStyle = css(c.accent.length ? (id === 'dash' ? c.accent : c.second) : [0, 0, 0]);
      [[-0.55, -0.45], [0.5, -0.5], [-0.15, -0.72], [0.7, 0.05], [-0.72, 0.05]].forEach(function (o) { ctx.beginPath(); ctx.arc(cx + o[0] * R, cy + o[1] * R, R * 0.08, 0, Math.PI * 2); ctx.fill(); });
    }
    if (id === 'sparkle') {
      ctx.beginPath(); ctx.moveTo(cx - R * 0.15, cy - R * 0.85); ctx.lineTo(cx + R * 0.05, cy - R * 1.55); ctx.lineTo(cx + R * 0.22, cy - R * 0.82); ctx.closePath(); ctx.fillStyle = css(c.accent); ctx.fill(); stroke();
    }
    if (id === 'coincat') { ctx.strokeStyle = dark; ctx.lineWidth = lw * 1.2; [-0.25, 0, 0.25].forEach(function (o) { ctx.beginPath(); ctx.moveTo(cx + o * R, cy - R * 0.92); ctx.lineTo(cx + o * R * 0.8, cy - R * 0.6); ctx.stroke(); }); }
    /* snout */
    if (id === 'capy' || id === 'momo') ell(cx, cy + R * 0.32, R * 0.52, R * 0.36, 0, css(mixc(c.main, [0, 0, 0], 0.12)));
    if (id === 'sparkle') ell(cx, cy + R * 0.38, R * 0.45, R * 0.32, 0, '#ffe3f2');
    /* eyes */
    var eyeY = cy - R * 0.12, eyeX = R * 0.36, er = R * 0.15;
    var eyeCol = id === 'coincat' && rc.eyes ? css(rc.eyes) : INK;
    if (id === 'doodle') { ctx.fillStyle = INK; ell(cx - eyeX, eyeY, er * 0.8, er * 1.3, 0.1, INK); ell(cx + eyeX, eyeY, er * 0.8, er * 1.3, -0.1, INK); }
    else {
      ell(cx - eyeX, eyeY, er, er * 1.15, 0, id === 'coincat' ? eyeCol : INK);
      ell(cx + eyeX, eyeY, er, er * 1.15, 0, id === 'coincat' ? eyeCol : INK);
      if (id === 'coincat') { ctx.fillStyle = INK; ctx.fillRect(cx - eyeX - er * 0.18, eyeY - er * 0.9, er * 0.36, er * 1.8); ctx.fillRect(cx + eyeX - er * 0.18, eyeY - er * 0.9, er * 0.36, er * 1.8); }
    }
    ctx.fillStyle = '#fff'; [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * eyeX - er * 0.35, eyeY - er * 0.4, er * 0.32, 0, Math.PI * 2); ctx.fill(); });
    /* grumpy / boss brows */
    if (id === 'squeak' || id === 'boss') { ctx.strokeStyle = INK; ctx.lineWidth = lw * 1.3; [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.moveTo(cx + sd * eyeX * 1.6, eyeY - er * 1.9); ctx.lineTo(cx + sd * eyeX * 0.4, eyeY - er * 1.3); ctx.stroke(); }); }
    /* goggles on capy's forehead */
    if (id === 'capy') { ctx.strokeStyle = INK; ctx.lineWidth = lw * 2.2; ctx.beginPath(); ctx.moveTo(cx - R * 0.95, cy - R * 0.55); ctx.lineTo(cx + R * 0.95, cy - R * 0.55); ctx.stroke(); ell(cx - R * 0.3, cy - R * 0.58, R * 0.22, R * 0.18, 0, '#9fe3ff'); ell(cx + R * 0.3, cy - R * 0.58, R * 0.22, R * 0.18, 0, '#9fe3ff'); }
    /* nose + mouth */
    if (id === 'capy' || id === 'momo') { ell(cx, cy + R * 0.2, R * 0.2, R * 0.1, 0, INK); }
    else if (id !== 'doodle') { ctx.beginPath(); ctx.moveTo(cx - R * 0.1, cy + R * 0.12); ctx.lineTo(cx + R * 0.1, cy + R * 0.12); ctx.lineTo(cx, cy + R * 0.24); ctx.closePath(); ctx.fillStyle = id === 'sparkle' || id === 'squeak' ? '#ff7ab8' : INK; ctx.fill(); }
    ctx.strokeStyle = id === 'doodle' ? '#ff6fa8' : INK; ctx.lineWidth = lw * (id === 'doodle' ? 1.6 : 1);
    ctx.beginPath();
    if (id === 'squeak' || id === 'boss') ctx.arc(cx, cy + R * 0.62, R * 0.2, Math.PI * 1.2, Math.PI * 1.8);
    else ctx.arc(cx, cy + R * 0.3, R * 0.22, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
    /* accent: scarf / collar / bandana / cape clasp */
    if (id === 'capy' || id === 'dash') { ell(cx, cy + R * 0.98, R * 0.75, R * 0.2, 0, css(c.accent && id === 'capy' ? c.accent : c.second)); }
    if (id === 'coincat') { ell(cx, cy + R * 0.92, R * 0.6, R * 0.12, 0, css(c.second)); ell(cx, cy + R * 1.1, R * 0.13, R * 0.13, 0, css(c.accent)); }
    if (id === 'momo') { ctx.fillStyle = css(c.second); ctx.fillRect(cx - R * 0.6, cy + R * 0.95, R * 0.18, R * 0.4); ctx.fillRect(cx + R * 0.42, cy + R * 0.95, R * 0.18, R * 0.4); }
    if (id === 'squeak') ell(cx, cy + R * 1.02, R * 0.16, R * 0.16, 0, '#ffd15c');
    if (id === 'sparkle' || id === 'coincat' || id === 'doodle') { ctx.fillStyle = 'rgba(255,110,170,0.45)'; [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.ellipse(cx + sd * R * 0.6, cy + R * 0.15, R * 0.13, R * 0.08, 0, 0, Math.PI * 2); ctx.fill(); }); }
  };

  /* the two newer racers draw their whole face themselves (called by drawFace after the
   * backdrop disc and the body): ell(x, y, rx, ry, rot, fill) fills + inks an ellipse */
  var FACE2 = {
    /* Biscuit: a LONG pony head (taller than wide), tall ears, a straw hat with a green
     * ribbon, cream blaze + muzzle, black forelock, green checked neckerchief */
    biscuit: function (ctx, rc, S, cx, cy, R, ell, stroke, lw) {
      var c = rc.colors, main = css(c.main), cream = css(c.accent), green = css(c.second), hat = css(rc.hat || [0.95, 0.81, 0.43]);
      cy -= R * 0.05;
      /* neckerchief: a checked triangle under the chin */
      ctx.save();
      ctx.beginPath(); ctx.moveTo(cx - R * 0.78, cy + R * 0.95); ctx.lineTo(cx + R * 0.78, cy + R * 0.95); ctx.lineTo(cx, cy + R * 1.5); ctx.closePath();
      ctx.fillStyle = green; ctx.fill(); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      for (var gx = -4; gx <= 4; gx++) for (var gy = 0; gy < 3; gy++) if ((gx + gy) % 2 === 0) ctx.fillRect(cx + gx * R * 0.18, cy + R * 0.95 + gy * R * 0.18, R * 0.18, R * 0.18);
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(cx - R * 0.78, cy + R * 0.95); ctx.lineTo(cx + R * 0.78, cy + R * 0.95); ctx.lineTo(cx, cy + R * 1.5); ctx.closePath(); stroke();
      /* tall pointed ears */
      [-1, 1].forEach(function (sd) {
        ctx.beginPath(); ctx.moveTo(cx + sd * R * 0.22, cy - R * 0.72); ctx.lineTo(cx + sd * R * 0.58, cy - R * 1.42); ctx.lineTo(cx + sd * R * 0.7, cy - R * 0.55); ctx.closePath();
        ctx.fillStyle = main; ctx.fill(); stroke();
        ctx.beginPath(); ctx.moveTo(cx + sd * R * 0.36, cy - R * 0.76); ctx.lineTo(cx + sd * R * 0.57, cy - R * 1.22); ctx.lineTo(cx + sd * R * 0.6, cy - R * 0.7); ctx.closePath();
        ctx.fillStyle = '#e9a08c'; ctx.fill();
      });
      /* the long head: narrow at the brow, longer to the muzzle */
      ell(cx, cy, R * 0.74, R * 1.0, 0, main);
      /* cream blaze down the nose, cream muzzle with nostrils */
      ctx.beginPath(); ctx.moveTo(cx - R * 0.1, cy - R * 0.62); ctx.lineTo(cx + R * 0.1, cy - R * 0.62); ctx.lineTo(cx + R * 0.2, cy + R * 0.35); ctx.lineTo(cx - R * 0.2, cy + R * 0.35); ctx.closePath(); ctx.fillStyle = cream; ctx.fill();
      ell(cx, cy + R * 0.58, R * 0.5, R * 0.36, 0, cream);
      ell(cx - R * 0.17, cy + R * 0.55, R * 0.06, R * 0.09, 0.3, '#5a3a2a'); ell(cx + R * 0.17, cy + R * 0.55, R * 0.06, R * 0.09, -0.3, '#5a3a2a');
      ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy + R * 0.62, R * 0.2, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
      /* big friendly eyes */
      [-1, 1].forEach(function (sd) {
        ell(cx + sd * R * 0.38, cy - R * 0.18, R * 0.14, R * 0.17, 0, INK);
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + sd * R * 0.38 - R * 0.05, cy - R * 0.24, R * 0.05, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,110,140,0.4)'; ctx.beginPath(); ctx.ellipse(cx + sd * R * 0.5, cy + R * 0.12, R * 0.11, R * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      });
      /* black forelock spiking up under the hat */
      ctx.fillStyle = '#26201f';
      ctx.beginPath(); ctx.moveTo(cx - R * 0.3, cy - R * 0.72); ctx.lineTo(cx - R * 0.12, cy - R * 0.98); ctx.lineTo(cx, cy - R * 0.7); ctx.lineTo(cx + R * 0.14, cy - R * 0.96); ctx.lineTo(cx + R * 0.3, cy - R * 0.72); ctx.closePath(); ctx.fill(); stroke();
      /* straw hat: brim, crown, green ribbon */
      ell(cx, cy - R * 0.9, R * 0.78, R * 0.17, 0, hat);
      ctx.beginPath(); ctx.moveTo(cx - R * 0.42, cy - R * 0.92); ctx.lineTo(cx - R * 0.36, cy - R * 1.32); ctx.quadraticCurveTo(cx, cy - R * 1.44, cx + R * 0.36, cy - R * 1.32); ctx.lineTo(cx + R * 0.42, cy - R * 0.92); ctx.closePath();
      ctx.fillStyle = hat; ctx.fill(); stroke();
      ctx.fillStyle = green; ctx.fillRect(cx - R * 0.41, cy - R * 1.08, R * 0.82, R * 0.14);
      ctx.strokeStyle = INK; ctx.lineWidth = lw * 0.7; ctx.strokeRect(cx - R * 0.41, cy - R * 1.08, R * 0.82, R * 0.14);
    },
    /* Waddles: a round yellow head, a three-feather tuft, a big flat orange bill wider than
     * a beak, blue sailor collar with a white stripe */
    waddles: function (ctx, rc, S, cx, cy, R, ell, stroke, lw) {
      var c = rc.colors, main = css(c.main), blue = css(c.second), bill = css(c.accent);
      /* sailor collar */
      ctx.beginPath(); ctx.moveTo(cx - R * 0.95, cy + R * 0.82); ctx.lineTo(cx + R * 0.95, cy + R * 0.82); ctx.lineTo(cx + R * 0.5, cy + R * 1.4); ctx.lineTo(cx, cy + R * 1.05); ctx.lineTo(cx - R * 0.5, cy + R * 1.4); ctx.closePath();
      ctx.fillStyle = blue; ctx.fill(); stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = lw * 1.1;
      ctx.beginPath(); ctx.moveTo(cx - R * 0.8, cy + R * 0.9); ctx.lineTo(cx - R * 0.46, cy + R * 1.28); ctx.moveTo(cx + R * 0.8, cy + R * 0.9); ctx.lineTo(cx + R * 0.46, cy + R * 1.28); ctx.stroke();
      /* the feather tuft: three little feathers */
      [-0.35, 0, 0.35].forEach(function (a, i) {
        ctx.save(); ctx.translate(cx + a * R * 0.4, cy - R * 0.92); ctx.rotate(a);
        ell(0, -R * 0.2, R * 0.09, R * (i === 1 ? 0.26 : 0.2), 0, main);
        ctx.restore();
      });
      /* round head */
      ell(cx, cy, R * 1.0, R * 0.95, 0, main);
      /* eyes, blush */
      [-1, 1].forEach(function (sd) {
        ell(cx + sd * R * 0.36, cy - R * 0.2, R * 0.13, R * 0.16, 0, INK);
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + sd * R * 0.36 - R * 0.045, cy - R * 0.26, R * 0.05, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,110,120,0.45)'; ctx.beginPath(); ctx.ellipse(cx + sd * R * 0.66, cy + R * 0.12, R * 0.13, R * 0.08, 0, 0, Math.PI * 2); ctx.fill();
      });
      /* the big flat bill: wide, poking out past the cheeks */
      ell(cx, cy + R * 0.26, R * 0.62, R * 0.2, 0, bill);
      ell(cx, cy + R * 0.4, R * 0.46, R * 0.13, 0, css(mixc(c.accent, [0.6, 0.2, 0], 0.25)));
      ctx.fillStyle = '#9a4a10'; [-1, 1].forEach(function (sd) { ctx.beginPath(); ctx.arc(cx + sd * R * 0.12, cy + R * 0.2, R * 0.03, 0, Math.PI * 2); ctx.fill(); });
    }
  };

  var artState = {};       /* path -> 'ok' | 'fail' */
  function portraitFn() {
    var f = (SR.models && typeof SR.models.portrait === 'function' && SR.models.portrait) || (SR.render && typeof SR.render.portrait === 'function' && SR.render.portrait);
    return f || null;
  }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  U.portrait = function (id, px) {
    px = px || 256;
    var rc = SR.racers.get(id) || {};
    var wrap = el('div', 'sr-portrait');
    wrap.style.setProperty('--pc', css(rc.colors ? rc.colors.kart : [0.6, 0.6, 0.6]));
    /* fallback first (always present underneath) */
    var fb = null, f = portraitFn();
    if (f) {
      try {
        var out = f(id, px);
        if (out && out.getContext) { fb = el('canvas', 'sr-pfb'); fb.width = out.width; fb.height = out.height; fb.getContext('2d').drawImage(out, 0, 0); }
        else if (typeof out === 'string') { fb = el('img', 'sr-pfb'); fb.src = out; fb.alt = ''; }
      } catch (e) { fb = null; }
    }
    if (!fb) { fb = el('canvas', 'sr-pfb'); fb.width = fb.height = 192; U.drawFace(fb.getContext('2d'), id, 192); }
    wrap.appendChild(fb);
    var path = 'assets/snack-rally/racers/' + id + '.png';
    if (artState[path] !== 'fail') {
      var img = el('img', 'sr-pimg'); img.alt = rc.name || id; img.draggable = false;
      img.onload = function () { artState[path] = 'ok'; wrap.classList.add('has-img'); };
      img.onerror = function () { artState[path] = 'fail'; if (img.parentNode) img.parentNode.removeChild(img); };
      img.src = path;
      if (artState[path] === 'ok') wrap.classList.add('has-img');
      wrap.appendChild(img);
    }
    return wrap;
  };

  /* ================================================================ TRACK MAPS */
  var mapCache = {};
  function trackPts(id) {
    if (mapCache[id]) return mapCache[id];
    var tr = null;
    try { tr = SR.track.get(id); } catch (e) { tr = null; }
    if (!tr) return null;
    var pts = [], step = Math.max(1, Math.floor(tr.n / 160));
    for (var i = 0; i < tr.n; i += step) pts.push([tr.samples[i].x, tr.samples[i].z, tr.samples[i].hw]);
    var b = tr.bounds;
    return (mapCache[id] = { pts: pts, b: b, tr: tr });
  }
  function trackLook(id) {
    var def = SR.tracks.get(id) || {};
    try { if (SR.render && SR.render.look) return SR.render.look(def); } catch (e) { /* fall through */ }
    return { palette: { road: [0.56, 0.55, 0.62], grass: [0.48, 0.77, 0.34], roadLine: [1, 1, 1] } };
  }
  /* draw a track outline into the box (x, y, w, h); returns the transform fn */
  function drawTrackLine(ctx, id, x, y, w, h, o) {
    o = o || {};
    var m = trackPts(id); if (!m) return null;
    var b = m.b, pad = o.pad != null ? o.pad : 0.08;
    var bw = b.maxX - b.minX, bh = b.maxZ - b.minZ;
    var sc = Math.min(w * (1 - 2 * pad) / bw, h * (1 - 2 * pad) / bh);
    var oy = y + h / 2;
    /* world +X is drawn to the LEFT so the map matches the chase view (screen right = kart right) */
    function T(px, pz) { return [x + w / 2 - (px - (b.minX + bw / 2)) * sc, oy - (pz - (b.minZ + bh / 2)) * sc]; }
    var lw = o.lineWidth || Math.max(3, 14 * sc);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    m.pts.forEach(function (p, i) { var q = T(p[0], p[1]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
    ctx.closePath();
    ctx.strokeStyle = o.outline || INK; ctx.lineWidth = lw + Math.max(3, lw * 0.5); ctx.stroke();
    ctx.strokeStyle = o.road || CREAM; ctx.lineWidth = lw; ctx.stroke();
    if (o.start !== false) {
      var s0 = m.tr.samples[0], a = T(s0.x + s0.nx * s0.hw, s0.z + s0.nz * s0.hw), c = T(s0.x - s0.nx * s0.hw, s0.z - s0.nz * s0.hw);
      ctx.strokeStyle = INK; ctx.lineWidth = Math.max(3, lw * 0.6); ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.setLineDash([Math.max(2, lw * 0.25), Math.max(2, lw * 0.25)]); ctx.lineWidth = Math.max(2, lw * 0.4);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke(); ctx.setLineDash([]); ctx.lineCap = 'round';
    }
    return T;
  }
  U.trackMap = function (canvas, id) {
    var ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height, look = trackLook(id), P = look.palette || {}, M = (SR.tracks.get(id) || {}).map;
    if (M) P = { grass: M.top, grass2: M.bottom, road: M.road };       /* a track may bring its own menu map colours */
    ctx.clearRect(0, 0, W, H);
    roundRect(ctx, 2, 2, W - 4, H - 4, Math.min(W, H) * 0.12);
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, css(P.grass || [0.48, 0.77, 0.34])); g.addColorStop(1, css(P.grass2 || P.grass || [0.4, 0.69, 0.3]));
    ctx.fillStyle = g; ctx.fill();
    drawTrackLine(ctx, id, 0, 0, W, H, { road: css(P.road || [0.56, 0.55, 0.62]), lineWidth: Math.max(5, Math.min(W, H) * 0.075), pad: 0.12 });
  };

  /* ================================================================ SVG ICONS (menus) */
  var SVG = {
    play: '<svg viewBox="0 0 100 100"><path d="M30 18 L82 50 L30 82 Z" fill="currentColor" stroke="#2b1d14" stroke-width="7" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 100 100"><path d="M58 20 L26 50 L58 80 M28 50 H80" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 100 100"><path d="M42 20 L74 50 L42 80 M72 50 H20" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    again: '<svg viewBox="0 0 100 100"><path d="M76 50 A26 26 0 1 1 64 28" fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round"/><path d="M52 12 L74 26 L54 42 Z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/></svg>',
    home: '<svg viewBox="0 0 100 100"><path d="M16 50 L50 20 L84 50 M28 42 V80 H72 V42" fill="none" stroke="currentColor" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><rect x="43" y="58" width="14" height="22" fill="currentColor"/></svg>',
    soundOn: '<svg viewBox="0 0 100 100"><path d="M18 40 H34 L54 22 V78 L34 60 H18 Z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/><path d="M66 36 Q76 50 66 64 M74 26 Q92 50 74 74" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/></svg>',
    soundOff: '<svg viewBox="0 0 100 100"><path d="M18 40 H34 L54 22 V78 L34 60 H18 Z" fill="currentColor" stroke="currentColor" stroke-width="6" stroke-linejoin="round"/><path d="M66 36 L88 64 M88 36 L66 64" fill="none" stroke="#ff5a4e" stroke-width="10" stroke-linecap="round"/></svg>',
    gas: '<svg viewBox="0 0 100 100"><rect x="30" y="14" width="40" height="66" rx="12" fill="currentColor"/><path d="M36 30 H64 M36 44 H64 M36 58 H64" stroke="#2b1d14" stroke-width="6" stroke-linecap="round"/><rect x="24" y="80" width="52" height="10" rx="5" fill="currentColor"/></svg>',
    help: '<svg viewBox="0 0 100 100"><rect x="10" y="30" width="80" height="44" rx="10" fill="none" stroke="currentColor" stroke-width="8"/><path d="M24 44 H30 M40 44 H46 M56 44 H62 M72 44 H76 M30 60 H70" stroke="currentColor" stroke-width="8" stroke-linecap="round"/></svg>',
    trophy: '<svg viewBox="0 0 100 100"><path d="M30 14 H70 V40 A20 20 0 0 1 30 40 Z" fill="#ffd15c" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/><path d="M30 22 H16 Q16 44 34 48 M70 22 H84 Q84 44 66 48" fill="none" stroke="#2b1d14" stroke-width="6"/><path d="M44 58 H56 V72 H44 Z M32 72 H68 V86 H32 Z" fill="#ffb13c" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/><path d="M40 22 V36" stroke="#fff7de" stroke-width="6" stroke-linecap="round"/></svg>',
    flag: '<svg viewBox="0 0 100 100"><path d="M20 12 V92" stroke="#2b1d14" stroke-width="8" stroke-linecap="round"/><path d="M24 16 H84 V60 H24 Z" fill="#fff" stroke="#2b1d14" stroke-width="6"/><path d="M24 16h15v11h-15zM54 16h15v11h-15zM39 27h15v11h-15zM69 27h15v11h-15zM24 38h15v11h-15zM54 38h15v11h-15zM39 49h15v11h-15zM69 49h15v11h-15z" fill="#2b1d14"/></svg>',
    wheel: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="36" fill="none" stroke="currentColor" stroke-width="12"/><circle cx="50" cy="50" r="9" fill="currentColor"/><path d="M50 59 V84 M41 50 H16 M59 50 H84" stroke="currentColor" stroke-width="10"/></svg>',
    star: '<svg viewBox="0 0 100 100"><path d="M50 8 L62 38 L94 38 L68 58 L78 90 L50 70 L22 90 L32 58 L6 38 L38 38 Z" fill="#ffd15c" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/></svg>',
    heart: '<svg viewBox="0 0 100 100"><path d="M50 86 C10 58 8 30 28 20 C40 14 50 24 50 32 C50 24 60 14 72 20 C92 30 90 58 50 86 Z" fill="#ff6fa8" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/></svg>',
    /* stat pictures */
    speed: '<svg viewBox="0 0 100 100"><path d="M14 22 L46 50 L14 78 M48 22 L80 50 L48 78" fill="none" stroke="currentColor" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    accel: '<svg viewBox="0 0 100 100"><path d="M50 8 C70 24 72 50 64 70 H36 C28 50 30 24 50 8 Z" fill="currentColor"/><circle cx="50" cy="38" r="8" fill="#2b1d14"/><path d="M40 76 L50 96 L60 76 Z" fill="#ff8a3d"/></svg>',
    handling: '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width="12"/><circle cx="50" cy="50" r="8" fill="currentColor"/><path d="M50 58 V82 M42 50 H18 M58 50 H82" stroke="currentColor" stroke-width="10"/></svg>',
    weight: '<svg viewBox="0 0 100 100"><path d="M36 34 A14 14 0 1 1 64 34" fill="none" stroke="currentColor" stroke-width="10"/><path d="M24 34 H76 L88 88 H12 Z" fill="currentColor" stroke-linejoin="round"/></svg>'
  };
  U.svg = SVG;
  function face(kind) {
    /* the speed-class faces: sleepy, happy, zooming */
    if (kind === 'chill') return '<svg viewBox="0 0 120 100"><circle cx="58" cy="54" r="40" fill="#8ee0c9" stroke="#2b1d14" stroke-width="6"/>' +
      '<path d="M36 52 Q44 58 52 52 M64 52 Q72 58 80 52" fill="none" stroke="#2b1d14" stroke-width="6" stroke-linecap="round"/><ellipse cx="58" cy="74" rx="7" ry="5" fill="#2b1d14"/>' +
      '<text x="94" y="30" font-size="22" font-weight="900" fill="#fff7de" stroke="#2b1d14" stroke-width="4" paint-order="stroke" font-family="Trebuchet MS, sans-serif">z</text><text x="104" y="16" font-size="16" font-weight="900" fill="#fff7de" stroke="#2b1d14" stroke-width="4" paint-order="stroke" font-family="Trebuchet MS, sans-serif">z</text></svg>';
    if (kind === 'zippy') return '<svg viewBox="0 0 120 100"><circle cx="60" cy="54" r="40" fill="#ffd15c" stroke="#2b1d14" stroke-width="6"/>' +
      '<ellipse cx="45" cy="46" rx="6" ry="8" fill="#2b1d14"/><ellipse cx="75" cy="46" rx="6" ry="8" fill="#2b1d14"/><circle cx="43" cy="43" r="2.5" fill="#fff"/><circle cx="73" cy="43" r="2.5" fill="#fff"/>' +
      '<path d="M40 64 Q60 84 80 64" fill="#fff" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/><ellipse cx="34" cy="62" rx="6" ry="4" fill="#ff8a8a" opacity=".7"/><ellipse cx="86" cy="62" rx="6" ry="4" fill="#ff8a8a" opacity=".7"/></svg>';
    return '<svg viewBox="0 0 120 100"><path d="M4 36 H22 M0 54 H18 M6 72 H24" stroke="#fff7de" stroke-width="7" stroke-linecap="round"/><circle cx="66" cy="54" r="40" fill="#ff7a55" stroke="#2b1d14" stroke-width="6"/>' +
      '<circle cx="52" cy="44" r="11" fill="#fff" stroke="#2b1d14" stroke-width="5"/><circle cx="82" cy="44" r="11" fill="#fff" stroke="#2b1d14" stroke-width="5"/><circle cx="55" cy="44" r="5" fill="#2b1d14"/><circle cx="85" cy="44" r="5" fill="#2b1d14"/>' +
      '<path d="M44 64 Q66 92 90 64 Z" fill="#fff" stroke="#2b1d14" stroke-width="6" stroke-linejoin="round"/><path d="M30 26 L40 32 M100 26 L92 32" stroke="#2b1d14" stroke-width="5" stroke-linecap="round"/></svg>';
  }
  function playersPic(n) {
    var one = function (x, col) { return '<g transform="translate(' + x + ',0)"><circle cx="0" cy="30" r="16" fill="' + col + '" stroke="#2b1d14" stroke-width="5"/>' +
      '<path d="M-24 82 Q-24 52 0 52 Q24 52 24 82 Z" fill="' + col + '" stroke="#2b1d14" stroke-width="5" stroke-linejoin="round"/>' +
      '<circle cx="0" cy="74" r="14" fill="none" stroke="#2b1d14" stroke-width="6"/></g>'; };
    return '<svg viewBox="0 0 120 100">' + (n === 1 ? one(60, P_COL[0]) : one(36, P_COL[0]) + one(84, P_COL[1])) + '</svg>';
  }

  /* ================================================================ SOUND + SETTINGS helpers */
  function muted() { return !!(SR.audio && SR.audio.muted); }
  function setMuted(b) { if (SR.audio && SR.audio.setMuted) SR.audio.setMuted(!!b); if (game) game.save('muted', !!b); }
  function sfx(name) { try { if (SR.audio && SR.audio.sfx) SR.audio.sfx(name, {}); } catch (e) { /* optional */ } }
  function autoGasOn() {
    var ag = SR.input ? SR.input.settings.autoGas : false;
    return ag === true || (ag === 'auto' && SR.input && SR.input.lastKind[0] === 'touch');
  }
  function setAutoGas(v) { if (SR.input) SR.input.settings.autoGas = v; profile().autoGas = v; saveProfile(); }

  /* ================================================================ SCREENS (DOM) */
  var root = null, cur = null;       /* cur = {name, node, items[], focus, back(), onFocus} */
  var draft = { step: 0 };            /* the menu choices being made */
  var acceptAt = 0;                   /* results/podium: ignore key/pad 'ok' until this real time */
  var POINTER_GUARD = 0.3;            /* ...but a deliberate click/tap on the button only waits this long */

  function button(cls, icon, label, act) {
    var b = el('button', 'sr-btn ' + (cls || ''));
    b.type = 'button'; b.tabIndex = -1;
    b.innerHTML = (icon ? '<span class="sr-ico">' + icon + '</span>' : '') + (label ? '<span class="sr-lbl">' + label + '</span>' : '');
    b.setAttribute('data-nav', '1');
    if (label) b.setAttribute('aria-label', label.replace(/<[^>]+>/g, ''));
    b._act = act;
    return b;
  }
  function screenNode(name, extraCls) {
    var n = el('div', 'sr-screen sr-s-' + name + (extraCls ? ' ' + extraCls : ''));
    n.setAttribute('data-screen', name);
    return n;
  }
  function topBar(node, backFn, titleHtml, chip) {
    var bar = el('div', 'sr-top');
    node.classList.add('sr-has-top');
    if (backFn) { var b = button('sr-back', SVG.back, '', backFn); b.setAttribute('aria-label', 'Back'); bar.appendChild(b); }
    var t = el('div', 'sr-heading', titleHtml || '');
    if (chip) t.insertBefore(chip, t.firstChild);
    bar.appendChild(t);
    node.appendChild(bar);
    return bar;
  }
  function mount(name, node, opts) {
    opts = opts || {};
    clearScreen();
    root.appendChild(node);
    cur = { name: name, node: node, items: [], focus: -1, back: opts.back || null, onFocus: opts.onFocus || null };
    collect(opts.focus);
    node.addEventListener('click', onClick);
    node.addEventListener('pointerover', onHover);
    U.screen = name;
    setBodyFlags();
    return cur;
  }
  function collect(focusEl) {
    cur.items = Array.prototype.slice.call(cur.node.querySelectorAll('[data-nav]')).filter(function (e) { return !e.disabled; });
    var i = focusEl ? cur.items.indexOf(focusEl) : -1;
    if (i < 0) for (var j = 0; j < cur.items.length; j++) if (!cur.items[j].classList.contains('sr-back')) { i = j; break; }
    setFocus(i >= 0 ? i : 0, true);
  }
  function clearScreen() {
    if (cur && cur.node && cur.node.parentNode) cur.node.parentNode.removeChild(cur.node);
    cur = null; U.screen = null;
  }
  function setFocus(i, silent) {
    if (!cur || !cur.items.length) return;
    i = clamp(i, 0, cur.items.length - 1);
    if (cur.focus === i && !silent) return;
    if (cur.items[cur.focus]) cur.items[cur.focus].classList.remove('sr-focus');
    cur.focus = i;
    cur.items[i].classList.add('sr-focus');
    if (cur.onFocus) cur.onFocus(cur.items[i]);
    if (!silent) sfx('menuMove');
  }
  function onHover(e) {
    if (e.pointerType === 'touch') return;
    var t = e.target.closest ? e.target.closest('[data-nav]') : null;
    if (t && cur) { var i = cur.items.indexOf(t); if (i >= 0 && i !== cur.focus) setFocus(i, true); if (cur.onFocus) cur.onFocus(t); }
  }
  function onClick(e) {
    var t = e.target.closest ? e.target.closest('[data-nav]') : null;
    if (!t || !cur) return;
    var i = cur.items.indexOf(t);
    if (i >= 0) setFocus(i, true);
    activate(t, true);
    if (t.blur) t.blur();
  }
  function activate(t, byPointer) {
    if (!t || t.disabled) return;
    /* a gadget-mashing finish never skips the cheer (keys / pads); a click or tap ON the button is
     * deliberate, so it only waits out the first moment of the pop-in instead of being swallowed */
    if ((U.overlay === 'results' || U.overlay === 'podium') && game && game.time < acceptAt - (byPointer ? 1.2 - POINTER_GUARD : 0)) return;
    sfx('menuOk');
    t.classList.add('sr-press');
    setTimeout(function () { t.classList.remove('sr-press'); }, 160);
    if (typeof t._act === 'function') t._act(t);
  }
  /* spatial navigation between [data-nav] items */
  function move(dir) {
    if (!cur || !cur.items.length) return;
    var a = cur.items[cur.focus]; if (!a) { setFocus(0); return; }
    var ra = a.getBoundingClientRect(), ax = ra.left + ra.width / 2, ay = ra.top + ra.height / 2;
    var best = -1, bs = Infinity;
    cur.items.forEach(function (b, i) {
      if (i === cur.focus) return;
      var rb = b.getBoundingClientRect(), bx = rb.left + rb.width / 2, by = rb.top + rb.height / 2;
      var dx = bx - ax, dy = by - ay, main, side;
      if (dir === 'left') { main = -dx; side = Math.abs(dy); } else if (dir === 'right') { main = dx; side = Math.abs(dy); }
      else if (dir === 'up') { main = -dy; side = Math.abs(dx); } else { main = dy; side = Math.abs(dx); }
      if (main <= 4) return;
      var sc = main + side * 2.2;
      if (sc < bs) { bs = sc; best = i; }
    });
    if (best >= 0) setFocus(best);
  }

  /* ---------------------------------------------------------------- title */
  function showTitle() {
    var p = profile();
    var n = screenNode('title');
    var logo = el('div', 'sr-logo');
    var txt = el('div', 'sr-logotext', '<span class="w1">Snack</span><span class="w2">Rally</span>');
    logo.appendChild(txt);
    var img = el('img', 'sr-logoimg'); img.alt = 'Snack Rally'; img.draggable = false;
    img.onload = function () { logo.classList.add('has-img'); };
    img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
    if (artState['logo'] !== 'fail') { img.src = 'assets/snack-rally/logo.png'; logo.appendChild(img); img.addEventListener('error', function () { artState.logo = 'fail'; }); }
    n.appendChild(logo);
    var play = button('sr-play', SVG.play, 'Play', function () { go('players'); });
    n.appendChild(play);
    var corner = el('div', 'sr-corner');
    var snd = button('sr-small sr-sound', muted() ? SVG.soundOff : SVG.soundOn, '', function (b) { setMuted(!muted()); b.querySelector('.sr-ico').innerHTML = muted() ? SVG.soundOff : SVG.soundOn; });
    snd.setAttribute('aria-label', 'Sound');
    var hlp = button('sr-small', SVG.help, '', function () { showHelp(helpKind(), null); });
    hlp.setAttribute('aria-label', 'Controls');
    corner.appendChild(hlp); corner.appendChild(snd);
    n.appendChild(corner);
    /* trophy shelf: the best cup place per speed */
    var shelf = el('div', 'sr-shelf');
    SR.CUPS.forEach(function (cd) {
      /* a cup gets its three places on the shelf once something was won in it */
      if (SR.CLASS_IDS.some(function (c) { return p.trophies[trophyKey(cd.id, c)]; })) SR.CLASS_IDS.forEach(function (c) {
        var t = p.trophies[trophyKey(cd.id, c)];
        shelf.appendChild(el('div', 'sr-tro sr-cup-' + cd.id + (t ? ' won p' + t : ''), (t ? SVG.trophy : '') + '<span class="sr-mini-face">' + face(c) + '</span>'));
      });
    });
    if (shelf.childNodes.length) n.appendChild(shelf);
    mount('title', n, { focus: play, back: null });
    backdropTo(p.track);
  }

  /* ---------------------------------------------------------------- players */
  function showPlayers() {
    var p = profile();
    var n = screenNode('players');
    topBar(n, function () { go('title'); }, '<span class="sr-h-ico">' + SVG.wheel + '</span>');
    var row = el('div', 'sr-row sr-cards2');
    var focus = null;
    [1, 2].forEach(function (k) {
      var b = button('sr-card sr-pcard', '', '', function () { draft.players = k; p.players = k; saveProfile(); draft.pick = 0; draft.racers = []; go('racers'); });
      b.innerHTML = '<div class="sr-ppic">' + playersPic(k) + '</div><div class="sr-big-num">' + k + '</div>';
      b.setAttribute('aria-label', k + ' player' + (k > 1 ? 's' : ''));
      row.appendChild(b);
      if (k === (p.players || 1)) focus = b;
    });
    n.appendChild(row);
    mount('players', n, { focus: focus, back: function () { go('title'); } });
  }

  /* ---------------------------------------------------------------- racers */
  function statRow(key, v) {
    var pips = '';
    for (var i = 1; i <= 5; i++) pips += '<i class="' + (i <= v ? 'on' : '') + '"></i>';
    return '<div class="sr-stat sr-st-' + key + '"><span class="sr-sico">' + SVG[key] + '</span><span class="sr-pips">' + pips + '</span></div>';
  }
  function showRacers() {
    var p = profile();
    var nP = draft.players || p.players || 1;
    var pick = draft.pick || 0;
    draft.racers = draft.racers || [];
    var n = screenNode('racers');
    var chip = el('span', 'sr-chip p' + (pick + 1), 'P' + (pick + 1));
    topBar(n, function () {
      if (pick > 0) { draft.pick = pick - 1; go('racers'); } else go('players');
    }, '', nP > 1 || pick > 0 ? chip : null);
    var grid = el('div', 'sr-grid8');
    var focus = null, want = pick === 0 ? (draft.racers[0] || p.racer) : (draft.racers[1] || p.racer2);
    SR.racers.ids().forEach(function (id) {
      var rc = SR.racers.get(id);
      var taken = pick > 0 && draft.racers[0] === id;
      var b = button('sr-card sr-rcard' + (taken ? ' taken' : ''), '', '', function () {
        if (taken) return;
        draft.racers[pick] = id;
        if (pick === 0) p.racer = id; else p.racer2 = id;
        saveProfile();
        if (pick + 1 < nP) { draft.pick = pick + 1; go('racers'); } else go('tracks');
      });
      b.style.setProperty('--rc', css(rc.colors.kart));
      b.style.setProperty('--rc2', css(mixc(rc.colors.kart, [1, 1, 1], 0.55)));
      b.setAttribute('aria-label', rc.name);
      var pic = el('div', 'sr-rpic'); pic.appendChild(U.portrait(id, 256));
      b.appendChild(pic);
      var info = el('div', 'sr-rinfo');
      info.innerHTML = '<div class="sr-rname">' + rc.name + '</div><div class="sr-stats">' +
        statRow('speed', rc.stats.speed) + statRow('accel', rc.stats.accel) + statRow('handling', rc.stats.handling) + statRow('weight', rc.stats.weight) + '</div>';
      b.appendChild(info);
      if (taken) { b.appendChild(el('span', 'sr-chip p1 sr-taken', 'P1')); b.disabled = true; }
      grid.appendChild(b);
      if (id === want && !taken) focus = b;
    });
    n.appendChild(grid);
    mount('racers', n, { focus: focus, back: function () { if (pick > 0) { draft.pick = pick - 1; go('racers'); } else go('players'); } });
  }

  /* ---------------------------------------------------------------- tracks (+ cup) */
  var bdTimer = null;
  function showTracks() {
    var p = profile();
    var n = screenNode('tracks');
    topBar(n, function () { draft.pick = Math.max(0, (draft.players || 1) - 1); go('racers'); }, '<span class="sr-h-ico">' + SVG.flag + '</span>');
    var row = el('div', 'sr-row sr-tcards');
    var focus = null;
    function trackCard(id) {
      var def = SR.tracks.get(id);
      var b = button('sr-card sr-tcard', '', '', function () { draft.mode = 'quick'; draft.track = id; p.track = id; saveProfile(); go('speed'); });
      b.setAttribute('data-track', id);
      b.setAttribute('aria-label', def.name || id);
      var cv = el('canvas', 'sr-map'); cv.width = 240; cv.height = 180;
      try { U.trackMap(cv, id); } catch (e) { /* a broken track map never breaks the menu */ }
      b.appendChild(cv);
      var stars = '';
      for (var i = 1; i <= 3; i++) stars += '<span class="' + (i <= (def.difficulty || 1) ? 'on' : '') + '">' + SVG.star + '</span>';
      b.appendChild(el('div', 'sr-tname', def.name || id));
      b.appendChild(el('div', 'sr-diff', stars));
      row.appendChild(b);
      if (id === p.track && draft.mode !== 'cup') focus = b;
    }
    function cupCard(cd, tracks) {
      var cupB = button('sr-card sr-tcard sr-cupcard sr-cup-' + cd.id, '', '', function () { draft.mode = 'cup'; draft.cup = cd.id; go('speed'); });
      cupB.setAttribute('aria-label', cd.name);
      cupB.innerHTML = '<div class="sr-cuppic">' + SVG.trophy + '</div><div class="sr-cupmaps"></div><div class="sr-tname">' + cd.name + '</div>';
      var maps = cupB.querySelector('.sr-cupmaps');
      tracks.forEach(function (id) {
        var cv = el('canvas', 'sr-minimap'); cv.width = 72; cv.height = 54;
        try { U.trackMap(cv, id); } catch (e) { /* skip */ }
        maps.appendChild(cv);
      });
      row.appendChild(cupB);
      if (draft.mode === 'cup' && SR.modes.cupDef(draft.cup) === cd) focus = cupB;
    }
    /* one row per cup: its three tracks, then the cup itself */
    SR.CUPS.forEach(function (cd) {
      var tracks = cd.tracks.filter(function (id) { return SR.tracks.has(id); });
      tracks.forEach(trackCard);
      if (tracks.length) cupCard(cd, tracks);
    });
    n.appendChild(row);
    mount('tracks', n, { focus: focus, back: function () { draft.pick = Math.max(0, (draft.players || 1) - 1); go('racers'); },
      onFocus: function (b) {
        var id = b.getAttribute('data-track');
        if (!id) return;
        if (bdTimer) clearTimeout(bdTimer);
        bdTimer = setTimeout(function () { if (U.screen === 'tracks') backdropTo(id); }, 260);
      } });
  }

  /* ---------------------------------------------------------------- speed */
  function showSpeed() {
    var p = profile();
    var n = screenNode('speed');
    topBar(n, function () { go('tracks'); }, '<span class="sr-h-ico">' + SVG.speed + '</span>');
    var row = el('div', 'sr-row sr-scards');
    var focus = null;
    SR.CLASS_IDS.forEach(function (c) {
      var cd = SR.classes.get(c) || { name: c };
      var b = button('sr-card sr-scard sr-c-' + c, '', '', function () { draft.cls = c; p.cls = c; saveProfile(); launchFromDraft(); });
      b.setAttribute('aria-label', cd.name || c);
      var t = p.trophies[trophyKey(draft.mode === 'cup' ? draft.cup : null, c)];
      b.innerHTML = '<div class="sr-face">' + face(c) + '</div><div class="sr-tname">' + (cd.name || c) + '</div>' +
        (t ? '<div class="sr-won p' + t + '">' + SVG.trophy + '</div>' : '');
      row.appendChild(b);
      if (c === p.cls) focus = b;
    });
    n.appendChild(row);
    mount('speed', n, { focus: focus, back: function () { go('tracks'); } });
  }

  /* ---------------------------------------------------------------- help (controls card) */
  function helpKind() {
    if (SR.input && SR.input.touch && SR.input.touch.seen) return 'touch';
    if (SR.input && SR.input.pads && SR.input.pads.slots.length) return 'pad';
    return (draft.players || profile().players) >= 2 ? 'keys2' : 'keys1';
  }
  function key(label, cls) { return '<span class="sr-key ' + (cls || '') + '">' + label + '</span>'; }
  function keysBlock(set, who) {
    var L = set.left, Rr = set.right, Up = set.gas, Dn = set.brake;
    return '<div class="sr-kb ' + (who || '') + '">' +
      '<div class="sr-kgroup"><div class="sr-krow">' + key(Up) + '</div><div class="sr-krow">' + key(L) + key(Dn) + key(Rr) + '</div>' +
      '<div class="sr-kcap"><span class="sr-mini">' + SVG.wheel + '</span></div></div>' +
      '<div class="sr-kgroup"><div class="sr-krow">' + key(set.use, set.use.length > 3 ? 'wide' : '') + '</div><div class="sr-kcap"><canvas class="sr-kicon" width="64" height="64"></canvas></div></div>' +
      '<div class="sr-kgroup"><div class="sr-krow">' + key(set.drift, set.drift.length > 3 ? 'wide' : '') + '</div><div class="sr-kcap"><span class="sr-mini">' + SVG.again + '</span></div></div>' +
      '<div class="sr-kgroup"><div class="sr-krow">' + key(set.horn) + '</div><div class="sr-kcap"><span class="sr-mini sr-honk">' + hornSvg() + '</span></div></div>' +
      '</div>';
  }
  function hornSvg() { return '<svg viewBox="0 0 100 100"><path d="M20 42 L44 42 L76 24 L76 76 L44 58 L20 58 Z" fill="#ffd15c" stroke="#2b1d14" stroke-width="7" stroke-linejoin="round"/></svg>'; }
  function helpHtml(kind) {
    if (kind === 'touch') {
      return '<div class="sr-touchpic">' +
        '<div class="sr-phone"><div class="sr-tp l">' + SVG.back.replace('currentColor', '#fff7de') + '</div><div class="sr-tp r">' + SVG.next.replace('currentColor', '#fff7de') + '</div>' +
        '<div class="sr-tp g"><canvas class="sr-kicon" width="64" height="64"></canvas></div><div class="sr-tp b"></div><div class="sr-tp d"></div>' +
        '<div class="sr-thumb tl"></div><div class="sr-thumb tr"></div></div>' +
        '<div class="sr-autogas"><span class="sr-mini">' + SVG.gas + '</span><span class="sr-mini">' + SVG.play + '</span></div></div>';
    }
    if (kind === 'pad') {
      return '<div class="sr-padpic"><svg viewBox="0 0 240 140"><path d="M50 30 H190 Q230 30 232 80 Q234 130 200 126 Q180 124 168 100 H72 Q60 124 40 126 Q6 130 8 80 Q10 30 50 30 Z" fill="#fff7de" stroke="#2b1d14" stroke-width="7"/>' +
        '<path d="M44 66 H76 M60 50 V82" stroke="#2b1d14" stroke-width="12" stroke-linecap="round"/>' +
        '<circle cx="182" cy="90" r="11" fill="#5fd6b5" stroke="#2b1d14" stroke-width="4"/><circle cx="160" cy="68" r="11" fill="#8ef1ff" stroke="#2b1d14" stroke-width="4"/>' +
        '<circle cx="204" cy="68" r="11" fill="#ff6b5e" stroke="#2b1d14" stroke-width="4"/><circle cx="182" cy="46" r="11" fill="#ffd15c" stroke="#2b1d14" stroke-width="4"/>' +
        '<text x="182" y="95" text-anchor="middle" font-size="13" font-weight="900" font-family="Trebuchet MS">A</text><text x="160" y="73" text-anchor="middle" font-size="13" font-weight="900" font-family="Trebuchet MS">X</text></svg>' +
        '<div class="sr-padlegend"><span class="sr-mini">' + SVG.wheel + '</span><span class="dot a"></span><span class="sr-mini">' + SVG.gas + '</span><span class="dot x"></span><canvas class="sr-kicon" width="64" height="64"></canvas></div></div>';
    }
    var B = SR.input ? SR.input.bindings : null;
    if (kind === 'keys2') {
      return '<div class="sr-kb2">' + '<div class="sr-kside"><span class="sr-chip p1">P1</span>' +
        keysBlock({ left: 'A', right: 'D', gas: 'W', brake: 'S', use: 'F', drift: 'G', horn: 'T' }, 'p1') + '</div>' +
        '<div class="sr-kside"><span class="sr-chip p2">P2</span>' +
        keysBlock({ left: '&#9664;', right: '&#9654;', gas: '&#9650;', brake: '&#9660;', use: 'Enter', drift: '.', horn: 'L' }, 'p2') + '</div></div>';
    }
    void B;
    return keysBlock({ left: '&#9664;', right: '&#9654;', gas: '&#9650;', brake: '&#9660;', use: 'Space', drift: 'Shift', horn: 'H' }, 'p1');
  }
  function showHelp(kind, cfg) {
    var n = screenNode('help');
    var backTo = cfg ? 'speed' : 'title';
    topBar(n, function () { go(backTo); }, '<span class="sr-h-ico">' + SVG.help + '</span>');
    var card = el('div', 'sr-helpcard sr-k-' + kind, helpHtml(kind));
    n.appendChild(card);
    var goB = button('sr-play sr-gobtn', SVG.play, cfg ? 'Go!' : 'OK', function () {
      profile().seen[kind] = true; saveProfile();
      if (cfg) launch(cfg); else go('title');
    });
    n.appendChild(goB);
    mount('help', n, { focus: goB, back: function () { go(backTo); } });
    Array.prototype.forEach.call(n.querySelectorAll('canvas.sr-kicon'), function (cv) { U.drawIcon(cv.getContext('2d'), 'berry', 32, 32, 30); });
  }

  /* ---------------------------------------------------------------- launching a race */
  function raceConfig() {
    var p = profile();
    var nP = draft.players || p.players || 1;
    var r1 = (draft.racers && draft.racers[0]) || p.racer, r2 = (draft.racers && draft.racers[1]) || p.racer2;
    if (r2 === r1) r2 = SR.racers.ids().filter(function (id) { return id !== r1; })[0];
    var players = nP >= 2 ? [{ racer: r1 }, { racer: r2 }] : [{ racer: r1 }];
    var track = draft.track || p.track;
    var def = SR.tracks.get(track) || {}, cls = draft.cls || p.cls, cd = SR.classes.get(cls) || {};
    return { mode: draft.mode === 'cup' ? 'cup' : 'quick', cup: draft.cup, track: track, cls: cls, laps: cd.laps || def.laps || 3,
      players: players, countdown: 3, demo: false, cam: 'chase' };
  }
  function launchFromDraft() {
    var cfg = raceConfig();
    var kind = helpKind();
    if (!profile().seen[kind]) showHelp(kind, cfg);
    else launch(cfg);
  }
  function launch(cfg) {
    stopBackdrop();
    clearScreen();
    if (cfg.mode === 'cup') SR.modes.cup.start(cfg);
    else SR.modes.quick.start(cfg);
  }
  U.launch = launch;

  function go(name) {
    if (name === 'title') { draft = { step: 0 }; showTitle(); }
    else if (name === 'players') showPlayers();
    else if (name === 'racers') showRacers();
    else if (name === 'tracks') showTracks();
    else if (name === 'speed') showSpeed();
  }
  U.go = go;

  /* ---------------------------------------------------------------- pause */
  function showPause() {
    hideOverlay();
    var n = screenNode('pause', 'sr-overlay');
    var panel = el('div', 'sr-panel sr-pausepanel');
    var resume = button('sr-play', SVG.play, '', function () { game.pause(false); });
    resume.setAttribute('aria-label', 'Resume');
    panel.appendChild(resume);
    var row = el('div', 'sr-prow');
    var again = button('sr-small', SVG.again, '', function () {
      game.pause(false);
      if (SR.modes.cup.active && game.config && game.config.mode === 'cup') {
        /* restart this cup race without counting it twice */
        SR.modes.cup.index--; SR.modes.cup.next();
      } else game.restart();
    });
    again.setAttribute('aria-label', 'Restart');
    var home = button('sr-small', SVG.home, '', function () { quitToMenu(); });
    home.setAttribute('aria-label', 'Quit');
    var snd = button('sr-small', muted() ? SVG.soundOff : SVG.soundOn, '', function (b) { setMuted(!muted()); b.querySelector('.sr-ico').innerHTML = muted() ? SVG.soundOff : SVG.soundOn; });
    snd.setAttribute('aria-label', 'Sound');
    var gas = button('sr-small sr-gastoggle' + (autoGasOn() ? ' on' : ''), SVG.gas, '<b>A</b>', function (b) { setAutoGas(!autoGasOn()); b.classList.toggle('on', autoGasOn()); });
    gas.setAttribute('aria-label', 'Automatic gas');
    [again, home, snd, gas].forEach(function (b) { row.appendChild(b); });
    panel.appendChild(row);
    n.appendChild(panel);
    showOverlayNode('pause', n, resume, function () { game.pause(false); });
  }
  function quitToMenu() {
    SR.modes.cup.stop();
    hideOverlay();
    if (game.paused) game.pause(false);
    game.quit();
  }

  /* overlays reuse the same nav machinery but live above the HUD */
  function showOverlayNode(name, node, focusEl, backFn) {
    clearScreen();
    U.overlay = name;
    mount(name, node, { focus: focusEl, back: backFn });
  }
  function hideOverlay() {
    if (U.overlay && cur && cur.name === U.overlay) clearScreen();
    U.overlay = null;
    setBodyFlags();
  }

  /* ---------------------------------------------------------------- results */
  function showResults() {
    var race = game.race;
    if (!race) return;
    var res = race.results || SR.sim.results(race);
    var cup = SR.modes.cup, isCup = game.config && game.config.mode === 'cup' && (cup.active || cup.races.length);
    var totals = {};
    if (isCup) cup.standings().forEach(function (s) { totals[s.key] = s.points; });
    var n = screenNode('results', 'sr-overlay');
    var panel = el('div', 'sr-panel sr-respanel' + (isCup ? ' cup' : ''));
    var head = el('div', 'sr-reshead', '<span class="sr-h-ico">' + SVG.flag + '</span>' +
      (isCup ? '<span class="sr-cupstep">' + cup.tracks.map(function (t, i) { return '<i class="' + (i < cup.races.length ? 'on' : '') + '"></i>'; }).join('') + '</span>' : ''));
    panel.appendChild(head);
    var list = el('div', 'sr-reslist');
    res.forEach(function (r, i) {
      var key = SR.modes.keyOf(r);
      var row = el('div', 'sr-resrow' + (r.human ? ' human p' + (r.player + 1) : '') + (i === res.length - 1 ? ' last' : ''));
      row.style.animationDelay = (0.12 + i * 0.11) + 's';
      var rb = el('span', 'sr-rank r' + Math.min(r.rank, 4), r.rank + '<small>' + suffix(r.rank) + '</small>');
      row.appendChild(rb);
      var pic = U.portrait(r.racerId, 128); pic.classList.add('sr-mini-portrait'); row.appendChild(pic);
      var nm = el('span', 'sr-resname', (r.human ? '<span class="sr-chip p' + (r.player + 1) + '">P' + (r.player + 1) + '</span>' : '') + r.name);
      row.appendChild(nm);
      row.appendChild(el('span', 'sr-cheer' + (r.human ? ' big' : ''), (i === res.length - 1 ? SVG.heart : '') + CHEERS[Math.min(i, CHEERS.length - 1)]));
      if (isCup) row.appendChild(el('span', 'sr-pts', '<b>+' + (cup.gained[key] != null ? cup.gained[key] : r.points) + '</b><em>' + (totals[key] || 0) + '</em>'));
      else row.appendChild(el('span', 'sr-time', r.finished ? fmtTime(r.time) : ''));
      list.appendChild(row);
    });
    panel.appendChild(list);
    var row2 = el('div', 'sr-prow');
    var main;
    if (isCup) {
      var last = !cup.active || cup.index >= cup.tracks.length - 1;
      main = button('sr-play sr-next', last ? SVG.trophy : SVG.next, '', function () {
        hideOverlay();
        if (!cup.next()) showPodium();
      });
      main.setAttribute('aria-label', last ? 'Podium' : 'Next race');
    } else {
      main = button('sr-play sr-next', SVG.again, '', function () { hideOverlay(); game.restart(); });
      main.setAttribute('aria-label', 'Race again');
    }
    var home = button('sr-small', SVG.home, '', function () { quitToMenu(); });
    home.setAttribute('aria-label', 'Menu');
    row2.appendChild(home); row2.appendChild(main);
    panel.appendChild(row2);
    n.appendChild(panel);
    n.appendChild(confetti(28));
    acceptAt = game.time + 1.2;
    showOverlayNode('results', n, main, null);
    sfx('results');
  }
  function confetti(count) {
    var c = el('div', 'sr-confetti');
    var cols = ['#ffd15c', '#ff6fa8', '#8ef1ff', '#5fd6b5', '#ff7a55', '#b48cff'];
    for (var i = 0; i < count; i++) {
      var s = el('i');
      s.style.left = (Math.random() * 100) + '%';
      s.style.background = cols[i % cols.length];
      s.style.animationDelay = (Math.random() * 2.5) + 's';
      s.style.animationDuration = (2.6 + Math.random() * 2) + 's';
      c.appendChild(s);
    }
    return c;
  }

  /* ---------------------------------------------------------------- podium (end of a cup) */
  function showPodium() {
    var cup = SR.modes.cup, st = cup.standings();
    var n = screenNode('podium', 'sr-overlay');
    var stage = el('div', 'sr-podium');
    [1, 0, 2].forEach(function (i) {
      var s = st[i]; if (!s) return;
      var col = el('div', 'sr-pcol pl' + (i + 1));
      var who = el('div', 'sr-pwho');
      var pic = U.portrait(s.racerId, 256); pic.classList.add('sr-wiggle');
      who.appendChild(pic);
      if (s.human) who.appendChild(el('span', 'sr-chip p' + (s.player + 1), 'P' + (s.player + 1)));
      col.appendChild(who);
      col.appendChild(el('div', 'sr-pname', s.name));
      var block = el('div', 'sr-pblock', '<span class="sr-pnum">' + (i + 1) + '</span><span class="sr-ppts">' + s.points + '</span>');
      col.appendChild(block);
      stage.appendChild(col);
    });
    n.appendChild(stage);
    /* everyone else, and a big cheer for whoever came last */
    var rest = el('div', 'sr-rest');
    st.slice(3).forEach(function (s, j) {
      var last = j === st.length - 4;
      var r = el('div', 'sr-restone' + (last ? ' last' : '') + (s.human ? ' human' : ''));
      var pic = U.portrait(s.racerId, 96); pic.classList.add('sr-mini-portrait');
      if (last) pic.classList.add('sr-wiggle');
      r.appendChild(el('span', 'sr-rank r4', s.place + '<small>' + suffix(s.place) + '</small>'));
      r.appendChild(pic);
      if (s.human) r.appendChild(el('span', 'sr-chip p' + (s.player + 1), 'P' + (s.player + 1)));
      if (last) r.appendChild(el('span', 'sr-cheer big', SVG.heart + 'Big cheer!'));
      else if (s.human) r.appendChild(el('span', 'sr-cheer big', 'Great job!'));
      rest.appendChild(r);
    });
    n.appendChild(rest);
    /* trophies for the humans (best place per speed class) */
    var p = profile(), cls = (game.config && game.config.cls) || 'chill', tk = trophyKey(cup.cupId, cls);
    st.forEach(function (s) {
      if (s.human && s.place <= 3) { var was = p.trophies[tk]; if (!was || s.place < was) p.trophies[tk] = s.place; }
    });
    saveProfile();
    var row = el('div', 'sr-prow sr-podbtns');
    var home = button('sr-small', SVG.home, '', function () { quitToMenu(); });
    home.setAttribute('aria-label', 'Menu');
    var again = button('sr-play', SVG.again, '', function () {
      hideOverlay();
      var base = {}; for (var k in cup.base) base[k] = cup.base[k];
      cup.start(base);
    });
    again.setAttribute('aria-label', 'Cup again');
    row.appendChild(home); row.appendChild(again);
    n.appendChild(row);
    n.appendChild(confetti(46));
    acceptAt = game.time + 1.2;
    showOverlayNode('podium', n, again, null);
    sfx('podium');
  }

  /* ---------------------------------------------------------------- show(name) for ?screen= */
  U.show = function (name, params) {
    params = params || {};
    if (!HAS_DOM || !root) return;
    var raw = params.raw || {};
    name = { racer: 'racers', track: 'tracks', 'class': 'speed', cls: 'speed', controls: 'help', cup: 'podium' }[name] || name;
    if (params.players) draft.players = params.players >= 2 ? 2 : 1;
    if (name === 'title' || name === 'players' || name === 'racers' || name === 'tracks' || name === 'speed') {
      if (name === 'racers') { draft.pick = raw.pick ? +raw.pick : 0; draft.racers = draft.pick ? [profile().racer] : []; }
      go(name);
    } else if (name === 'help') showHelp(raw.kind || helpKind(), raw.go ? raceConfig() : null);
    else if (name === 'pause') {
      stopBackdrop(); clearScreen();
      game.start({ countdown: 0, laps: 3 });
      game.warp(3);
      game.pause(true);
    } else if (name === 'results') {
      stopBackdrop(); clearScreen();
      game.start({ demo: true, laps: 1, countdown: 0 });
      game.warp(400);
      if (game.state === 'results' && U.overlay !== 'results') showResults();
    } else if (name === 'podium') {
      stopBackdrop(); clearScreen();
      var cup = SR.modes.cup;
      cup.start({ demo: true, laps: 1, countdown: 0, players: params.players >= 2 ? [{ racer: profile().racer }, { racer: profile().racer2 }] : [{ racer: profile().racer }] });
      for (var g = 0; g < 6 && cup.active; g++) {
        game.warp(400);
        if (cup.index >= cup.tracks.length - 1) break;
        cup.next();
      }
      hideOverlay();
      cup.next();
      showPodium();
    } else if (typeof console !== 'undefined') console.info('[snack-rally ui] unknown screen "' + name + '"');
  };

  /* ---------------------------------------------------------------- menu events */
  function onMenu(ev) {
    if (!cur) return;
    var a = ev.action;
    if (a === 'up' || a === 'down' || a === 'left' || a === 'right') move(a);
    else if (a === 'ok') activate(cur.items[cur.focus]);
    else if (a === 'back') {
      if (U.overlay === 'pause') return;           /* Esc also sends 'pause': game.js resumes */
      if (cur.back) { sfx('menuBack'); cur.back(); }
    }
  }

  /* ================================================================ MENU BACKDROP (attract race) */
  var bd = null;
  function backdropTo(trackId) {
    if (!game || !game.glOk || !SR.render || !SR.render.ready || game.race) return;
    if (!SR.tracks.has(trackId)) trackId = SR.tracks.ids()[0];
    if (!trackId) return;
    if (bd && bd.track === trackId) return;
    var race;
    try {
      race = SR.sim.createRace({ track: trackId, cls: 'zippy', laps: 99, seed: Math.floor(Math.random() * 1e9), players: [], countdown: 0 });
      SR.sim.run(race, 5);
    } catch (e) { if (game.reportError) game.reportError('ui backdrop: ' + e.message); return; }
    var k = race.karts[Math.floor(Math.random() * race.karts.length)];
    /* a high side 'drone' camera: the karts stay small, clear of the logo, the Play button and the cards */
    bd = { race: race, track: trackId, views: [{ player: 0, kart: k, rect: { x: 0, y: 0, w: 1, h: 1 }, px: { x: 0, y: 0, w: 1, h: 1 }, cam: null, camMode: 'drone', droneSide: 1 }],
      alpha: 1, acc: 0, camT: 0 };
    game.backdrop = bd;
    SR.render.setRace(race);
    SR.render.setViews(bd.views);
    SR.render.snapCameras();
  }
  function stopBackdrop() {
    if (!bd) return;
    if (game.backdrop === bd) game.backdrop = null;
    if (SR.render && SR.render.race === bd.race && !game.race) SR.render.setRace(null);
    bd = null;
  }
  function stepBackdrop(dt) {
    if (!bd) return;
    if (game.race) { stopBackdrop(); return; }
    bd.acc += Math.min(dt, 0.1);
    var n = 0;
    while (bd.acc >= SR.DT && n < 4) { SR.sim.step(bd.race, null); bd.acc -= SR.DT; n++; }
    if (bd.acc >= SR.DT) bd.acc = 0;
    bd.alpha = bd.acc / SR.DT;
    bd.camT += dt;
    if (bd.camT > 9) {
      bd.camT = 0;
      var ks = bd.race.karts, k = ks[Math.floor(Math.random() * ks.length)];
      bd.views[0].kart = k;
      bd.views[0].camMode = 'drone';
      bd.views[0].droneSide = -bd.views[0].droneSide;
      SR.render.setViews(bd.views); SR.render.snapCameras();
    }
  }
  U.backdrop = function () { return bd; };

  /* ================================================================ HUD (2D canvas, per viewport) */
  var hs = [];            /* per view index */
  function hudState(i) { return hs[i] || (hs[i] = { rank: 0, rankT: -9, rankUp: true, finalT: -9, lapT: -9, item: null, popT: -9, roll: 0, rollT: 0, finishT: -9 }); }
  function txt(ctx, s, x, y, size, color, align, weight) {
    ctx.font = (weight || 900) + ' ' + Math.round(size) + 'px ' + FONT;
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(3, size * 0.18); ctx.strokeStyle = INK;
    ctx.strokeText(s, x, y);
    ctx.fillStyle = color || '#fff'; ctx.fillText(s, x, y);
  }
  var RANK_COL = ['#ffd23f', '#e3e9f2', '#ffa860'];

  function drawRank(ctx, k, x, y, R, st, time) {
    var t = time - st.rankT, bump = t < 0.6 ? 1 + 0.32 * Math.exp(-t * 7) * Math.cos(t * 22) : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(bump, bump);
    var col = k.rank <= 3 ? RANK_COL[k.rank - 1] : '#b48cff';
    if (t < 0.5 && st.rankUp) { ctx.beginPath(); ctx.arc(0, 0, R * (1.1 + t), 0, Math.PI * 2); ctx.fillStyle = 'rgba(124,240,124,' + (0.5 - t) + ')'; ctx.fill(); }
    /* scalloped medal */
    ctx.beginPath();
    for (var i = 0; i <= 32; i++) { var a = i / 32 * Math.PI * 2, rr = R * (i % 2 ? 0.92 : 1); if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(rr, 0); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = Math.max(3, R * 0.09); ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, R * 0.72, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fill();
    var num = String(k.rank), suf = suffix(k.rank);
    ctx.font = '900 ' + Math.round(R * 1.02) + 'px ' + FONT;
    var nw = ctx.measureText(num).width;
    ctx.font = '900 ' + Math.round(R * 0.42) + 'px ' + FONT;
    var sw = ctx.measureText(suf).width;
    var x0 = -(nw + sw) / 2;
    txt(ctx, num, x0 + nw / 2, R * 0.06, R * 1.02, '#fff');
    txt(ctx, suf, x0 + nw + sw / 2, -R * 0.24, R * 0.42, '#fff');
    ctx.restore();
  }
  function drawSlot(ctx, k, x, y, S, st, time, race, keyHint) {
    roundRect(ctx, x, y, S, S, S * 0.22);
    ctx.fillStyle = 'rgba(45,25,85,0.62)'; ctx.fill();
    ctx.lineWidth = Math.max(3, S * 0.05); ctx.strokeStyle = INK; ctx.stroke();
    roundRect(ctx, x + S * 0.07, y + S * 0.07, S * 0.86, S * 0.86, S * 0.17);
    ctx.fillStyle = 'rgba(255,247,222,0.92)'; ctx.fill();
    var cx = x + S / 2, cy = y + S / 2, r = S * 0.36;
    if (k.roulette) {
      var ids = (race.config && race.config.items) || SR.items.ids();
      var ph = clamp(k.roulette.t / (k.roulette.dur || 1.3), 0, 1), iv = 0.05 + 0.18 * ph * ph;
      if (time - st.rollT > iv) { st.rollT = time; st.roll = (st.roll + 1) % Math.max(1, ids.length); }
      ctx.save(); roundRect(ctx, x + S * 0.07, y + S * 0.07, S * 0.86, S * 0.86, S * 0.17); ctx.clip();
      var off = (1 - clamp((time - st.rollT) / iv, 0, 1)) * S * 0.25;
      U.drawIcon(ctx, ids[st.roll], cx, cy - off, r);
      ctx.restore();
      st.item = '?';
    } else if (k.item) {
      if (st.item !== k.item.id) { st.item = k.item.id; st.popT = time; }
      var pt = time - st.popT, pop = pt < 0.45 ? 1 + 0.35 * Math.exp(-pt * 8) * Math.cos(pt * 24) : 1;
      U.drawIcon(ctx, k.item.id, cx, cy, r * pop);
      if (k.item.uses > 1) {
        for (var i = 0; i < k.item.uses; i++) circ(ctx, x + S / 2 + (i - (k.item.uses - 1) / 2) * S * 0.2, y + S + S * 0.1, S * 0.07, '#ffd15c', Math.max(2, S * 0.025));
      }
      if (keyHint) {
        ctx.font = '900 ' + Math.round(S * 0.17) + 'px ' + FONT;
        var kw = Math.max(S * 0.3, ctx.measureText(keyHint).width + S * 0.16), ky = y + S + (k.item.uses > 1 ? S * 0.26 : S * 0.1);
        roundRect(ctx, cx - kw / 2, ky, kw, S * 0.26, S * 0.07); ctx.fillStyle = CREAM; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
        ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(keyHint, cx, ky + S * 0.135);
      }
    } else st.item = null;
  }
  var mmCache = {};
  function drawMinimap(ctx, race, k, x, y, S) {
    var id = race.track.id, m = trackPts(id);
    if (!m) return;
    roundRect(ctx, x, y, S, S, S * 0.16);
    ctx.fillStyle = 'rgba(45,25,85,0.5)'; ctx.fill(); ctx.lineWidth = Math.max(2, S * 0.02); ctx.strokeStyle = 'rgba(43,29,20,0.7)'; ctx.stroke();
    var T = drawTrackLine(ctx, id, x, y, S, S, { lineWidth: Math.max(3, S * 0.05), road: 'rgba(255,247,222,0.95)', pad: 0.1 });
    if (!T) return;
    void mmCache;
    var ks = race.karts.slice().sort(function (a, b) { return (a === k) - (b === k) || (a.human ? 1 : 0) - (b.human ? 1 : 0) || b.rank - a.rank; });
    ks.forEach(function (kk) {
      var q = T(kk.x, kk.z), isMe = kk === k;
      var rr = kk.human ? S * (isMe ? 0.06 : 0.05) : S * 0.035;
      circ(ctx, q[0], q[1], rr, kk.human ? P_COL[kk.player] || '#fff' : css(kk.racer.colors.kart), Math.max(1.5, S * (kk.human ? 0.018 : 0.012)));
      if (isMe) { ctx.beginPath(); ctx.arc(q[0], q[1], rr * 0.42, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); }
    });
  }
  function drawLap(ctx, race, k, x, y, size, st, time, align) {
    var lap = clamp(k.lap, 1, race.laps), fin = lap === race.laps && race.laps > 1;
    var t = time - st.lapT, pop = t < 0.5 ? 1 + 0.3 * Math.exp(-t * 7) : 1;
    var label = lap + '/' + race.laps;
    ctx.save(); ctx.translate(x, y); ctx.scale(pop, pop);
    ctx.font = '900 ' + Math.round(size) + 'px ' + FONT;
    var w = ctx.measureText(label).width, fs = size * 1.05;
    var x0 = align === 'right' ? -w : -(w + fs * 1.1) / 2 + fs * 1.1;
    /* checkered flag picture */
    var fx = x0 - fs * 1.1, fy = -fs * 0.5;
    ctx.fillStyle = '#fff'; ctx.fillRect(fx, fy, fs * 0.8, fs * 0.6); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.strokeRect(fx, fy, fs * 0.8, fs * 0.6);
    ctx.fillStyle = INK;
    for (var i = 0; i < 4; i++) for (var j = 0; j < 3; j++) if ((i + j) % 2) ctx.fillRect(fx + i * fs * 0.2, fy + j * fs * 0.2, fs * 0.2, fs * 0.2);
    ctx.fillRect(fx - 2, fy, 3, fs * 1.05);
    txt(ctx, label, x0 + w / 2, 0, size, fin ? '#ffd23f' : '#fff');
    ctx.restore();
  }
  function drawCountdown(ctx, race, cx, cy, s, time, showGasHint) {
    var go = race.goT != null ? race.t - race.goT : -1;
    if (race.phase === 'countdown' || (go >= 0 && go < 1.1)) {
      var st = race.phase === 'countdown' ? race.cdStage : 3;
      var w = 210 * s, h = 76 * s, x = cx - w / 2, y = cy - h / 2 - 40 * s;
      var fade = go > 0.6 ? 1 - (go - 0.6) / 0.5 : 1;
      ctx.save(); ctx.globalAlpha = clamp(fade, 0, 1);
      roundRect(ctx, x, y, w, h, h * 0.45); ctx.fillStyle = '#2d1955'; ctx.fill(); ctx.lineWidth = 4 * s; ctx.strokeStyle = INK; ctx.stroke();
      var cols = st >= 3 ? ['#5ee06a', '#5ee06a', '#5ee06a'] : ['#ff5a4e', '#ffd23f', '#5ee06a'];
      for (var i = 0; i < 3; i++) {
        var lit = st >= 3 || i < st;
        circ(ctx, x + w * (0.2 + i * 0.3), y + h / 2, h * 0.32, lit ? cols[i] : '#4a3a63', 3 * s);
        if (lit) { ctx.beginPath(); ctx.arc(x + w * (0.2 + i * 0.3) - h * 0.1, y + h / 2 - h * 0.1, h * 0.08, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill(); }
      }
      ctx.restore();
      var word = st === 1 ? 'Ready' : st === 2 ? 'Set' : st >= 3 ? 'GO!' : '';
      if (word) {
        var sz = st >= 3 ? 104 * s * (1 + Math.max(0, go) * 0.35) : 64 * s;
        ctx.save(); ctx.globalAlpha = clamp(fade, 0, 1);
        txt(ctx, word, cx, cy + 54 * s, sz, st >= 3 ? '#7cf07c' : st === 2 ? '#ffd23f' : '#fff');
        ctx.restore();
      }
      if (showGasHint && race.phase === 'countdown' && st >= 1) {
        var pulse = 1 + 0.12 * Math.sin(time * 10), kh = 40 * s * pulse;
        roundRect(ctx, cx - kh / 2, cy + 104 * s, kh, kh, kh * 0.2); ctx.fillStyle = CREAM; ctx.fill(); ctx.lineWidth = 3 * s; ctx.strokeStyle = INK; ctx.stroke();
        ctx.fillStyle = INK; ctx.beginPath(); ctx.moveTo(cx, cy + 104 * s + kh * 0.22); ctx.lineTo(cx + kh * 0.25, cy + 104 * s + kh * 0.7); ctx.lineTo(cx - kh * 0.25, cy + 104 * s + kh * 0.7); ctx.closePath(); ctx.fill();
      }
    }
  }
  function drawBanner(ctx, r, cy, h, t, dur, label, colA, colB, s) {
    /* a ribbon sliding in from the right, pausing, sliding out to the left */
    var inT = 0.35, outT = 0.35, x;
    if (t < inT) x = r.x + r.w * (1 - t / inT) * 1.0;
    else if (t > dur - outT) x = r.x - r.w * ((t - (dur - outT)) / outT);
    else x = r.x;
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.translate(x, 0);
    ctx.fillStyle = colA; ctx.fillRect(0, cy - h / 2, r.w, h);
    ctx.fillStyle = colB; ctx.fillRect(0, cy - h / 2, r.w, h * 0.12); ctx.fillRect(0, cy + h / 2 - h * 0.12, r.w, h * 0.12);
    ctx.lineWidth = 4 * s; ctx.strokeStyle = INK; ctx.strokeRect(-4, cy - h / 2, r.w + 8, h);
    /* checkered ends */
    var c = h * 0.2;
    for (var i = 0; i < 5; i++) for (var j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? INK : '#fff';
      ctx.fillRect(r.w * 0.12 + j * c, cy - h / 2 + i * c, c, c); ctx.fillRect(r.w * 0.88 - (j + 1) * c, cy - h / 2 + i * c, c, c);
    }
    txt(ctx, label, r.w / 2, cy + 2, h * 0.56, '#fff');
    ctx.restore();
  }
  function drawWrongWay(ctx, cx, cy, s, time) {
    /* a big U-turn arrow: up the right side, over the top, down the left */
    var k = s * 1.5 * (1 + 0.06 * Math.sin(time * 8));
    ctx.save(); ctx.translate(cx, cy); ctx.scale(k, k);
    var col = (Math.floor(time * 4) % 2) ? '#ff5a4e' : '#ffd23f';
    ctx.beginPath(); ctx.arc(0, 0, 92, 0, Math.PI * 2); ctx.fillStyle = 'rgba(45,25,85,0.55)'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke();
    function path() { ctx.beginPath(); ctx.moveTo(38, 56); ctx.lineTo(38, -6); ctx.arc(0, -6, 38, 0, Math.PI, true); ctx.lineTo(-38, 18); }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    path(); ctx.lineWidth = 34; ctx.strokeStyle = INK; ctx.stroke();
    path(); ctx.lineWidth = 22; ctx.strokeStyle = col; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-70, 14); ctx.lineTo(-6, 14); ctx.lineTo(-38, 62); ctx.closePath();
    ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.stroke();
    ctx.restore();
  }
  function drawFinish(ctx, r, k, s, st, time) {
    var t = time - st.finishT, cx = r.x + r.w / 2, cy = r.y + r.h * 0.34;
    var pop = t < 0.6 ? 0.4 + 0.6 * (1 - Math.exp(-t * 9)) + 0.25 * Math.exp(-t * 6) * Math.sin(t * 20) : 1;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(pop, pop);
    /* sunburst */
    ctx.save(); ctx.rotate(time * 0.6);
    for (var i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(150 * s, -26 * s); ctx.lineTo(150 * s, 26 * s); ctx.closePath();
      ctx.fillStyle = i % 2 ? 'rgba(255,210,63,0.35)' : 'rgba(255,255,255,0.25)'; ctx.fill();
    }
    ctx.restore();
    var R = 62 * s;
    drawRank(ctx, { rank: k.finishRank || k.rank }, 0, 0, R, { rankT: -9 }, time);
    txt(ctx, CHEERS[Math.min((k.finishRank || 8) - 1, 7)], 0, R + 38 * s, 44 * s, '#ffd23f');
    ctx.restore();
  }

  function hudView(ctx, v, vi, race, time, nViews) {
    var k = v.kart, r = v.px;
    if (!k || !r || r.w < 10) return;
    var st = hudState(vi);
    var s = clamp(Math.min(r.w / 820, r.h / 520), 0.5, 1.3);
    var touch = SR.input && SR.input.touch && SR.input.touch.visible;
    var pad = Math.round(12 * s + 6);
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    /* rank change bookkeeping */
    if (st.rank !== k.rank) { if (st.rank) { st.rankUp = k.rank < st.rank; st.rankT = time; } st.rank = k.rank; }
    if (k.finished && st.finishT < 0) st.finishT = time;
    if (!k.finished) st.finishT = -9;
    /* the funny screen effects (juice splats, speed lines, bees...) go UNDER the HUD, so the
     * minimap, rank badge, lap counter and gadget slot stay readable while you are splatted */
    if (SR.fx && typeof SR.fx.drawOverlay === 'function') {
      ctx.save();
      try { SR.fx.drawOverlay(ctx, r, k, time); } catch (e) { /* the overlay must never break the HUD */ }
      ctx.restore();
    }
    /* top-right: rank + lap (left of the touch pause button) */
    var inset = 0;
    if (touch) {
      var pb = null, tb = SR.input.touch.btns;
      for (var i = 0; i < tb.length; i++) if (tb[i].kind === 'pause') pb = tb[i];
      if (pb && pb.x < r.x + r.w && pb.x + pb.w > r.x + r.w - 160 * s) inset = Math.max(0, r.x + r.w - pb.x) + 6;
    }
    var R = Math.round(46 * s + 8);
    if (race.phase !== 'countdown' && !k.finished) drawRank(ctx, k, r.x + r.w - pad - R - inset, r.y + pad + R, R, st, time);
    if (!k.finished) drawLap(ctx, race, k, r.x + r.w - pad - inset, r.y + pad + R * 2 + 20 * s + 8, 26 * s + 6, st, time, 'right');
    /* top-centre: gadget slot */
    var S = Math.round(78 * s + 14);
    var keyHint = null;
    if (!touch && SR.input && SR.input.lastKind[k.player] === 'keyboard') keyHint = nViews > 1 ? (k.player === 0 ? 'F' : 'Enter') : 'Space';
    if (!k.finished) drawSlot(ctx, k, r.x + r.w / 2 - S / 2, r.y + pad, S, st, time, race, keyHint);
    /* top-left: minimap */
    var M = Math.round(Math.min(r.h * 0.34, 120 * s + 30));
    drawMinimap(ctx, race, k, r.x + pad, r.y + pad, M);
    /* centre: countdown, banners, wrong way, finish */
    var cx = r.x + r.w / 2, cy = r.y + r.h * 0.4;
    drawCountdown(ctx, race, cx, cy, s, time, !touch && !autoGasOn() && SR.input && SR.input.lastKind[k.player] !== 'touch');
    var ft = time - st.finalT;
    if (ft >= 0 && ft < 2.6 && !k.finished) drawBanner(ctx, r, r.y + r.h * 0.3, 70 * s + 10, ft, 2.6, 'FINAL LAP!', '#ff5fa8', '#ffd23f', s);
    if (k.wrongWay && !k.finished && !k.rescue) drawWrongWay(ctx, cx, cy, s, time);
    if (k.finished && game.state !== 'results') drawFinish(ctx, r, k, s, st, time);
    ctx.restore();
  }

  function onSimEvent(ev, type) {
    if (!game || !ev || !ev.race || ev.race !== game.race || game.warping) return;
    var views = game.views;
    for (var i = 0; i < views.length; i++) {
      if (views[i].kart !== ev.kart) continue;
      var st = hudState(i);
      if (type === 'finalLap') st.finalT = game.time;
      else if (type === 'lap') st.lapT = game.time;
    }
  }

  /* touch: the gadget button shows the gadget in hand */
  function updateTouchIcons(W, H) {
    var I = SR.input;
    var uses = I.layoutTouchDom(W, H, game.views.length, { safeR: 0 });
    for (var i = 0; i < uses.length; i++) {
      var u = uses[i]; if (!u) continue;
      var view = game.views[i], k = view && view.kart;
      var id = k ? (k.roulette ? 'roll' : k.item ? k.item.id : '') : '';
      var st = hudState(i);
      var draw = id === 'roll' ? (((race() || {}).config || {}).items || SR.items.ids())[st.roll] : id;
      if (u._id === draw) continue;
      u._id = draw;
      var cv = u.canvas, sz = Math.round(u.b.w * 1.5);
      if (cv.width !== sz) { cv.width = sz; cv.height = sz; }
      var c2 = cv.getContext('2d'); c2.clearRect(0, 0, sz, sz);
      if (draw) U.drawIcon(c2, draw, sz / 2, sz / 2, sz * 0.36);
      u.el.classList.toggle('has', !!draw);
    }
  }
  function race() { return game && game.race; }

  /* ================================================================ BODY FLAGS (Arcade link etc.) */
  function setBodyFlags() {
    if (!HAS_DOM || !document.body) return;
    var b = document.body.classList;
    var st = game ? game.state : 'boot';
    b.toggle('sr-on-title', U.screen === 'title' && !U.overlay);
    b.toggle('sr-in-race', st === 'countdown' || st === 'race' || st === 'results');
    b.toggle('sr-in-menu', st === 'menu');
  }

  /* ================================================================ INIT + FRAME */
  U.init = function (g) {
    game = g;
    profile();
    if (SR.input) SR.input.settings.autoGas = prof.autoGas === true || prof.autoGas === false ? prof.autoGas : 'auto';
    if (!HAS_DOM || !g.dom) return;
    root = g.dom.menu;
    if (SR.input && SR.input.initTouch && g.dom.touch) SR.input.initTouch(g.dom.touch);
    SR.events.on('menu', onMenu);
    SR.events.on('*', onSimEvent);
    SR.events.on('raceSetup', function () { hs = []; stopBackdrop(); });
    SR.events.on('state', function (ev) {
      if (ev.state === 'menu') {
        U.overlay = null;
        if (!cur || cur.name === 'pause' || cur.name === 'results' || cur.name === 'podium') { clearScreen(); go('title'); }
        if (!bd) backdropTo(profile().track);
      } else if (ev.state === 'countdown' || ev.state === 'race') {
        if (ev.paused) { if (U.overlay !== 'pause') showPause(); }
        else { if (U.overlay) hideOverlay(); if (cur) clearScreen(); }
      } else if (ev.state === 'results' && ev.prev !== 'results') {
        if (U.overlay === 'pause') hideOverlay();
        showResults();
      }
      setBodyFlags();
    });
  };

  U.frame = function (ctx, g, dt) {
    U.frames++;
    U.time = g.time;
    if (SR.input && SR.input.pollPads) SR.input.pollPads(dt);
    var race = g.race, W = g.hudW, H = g.hudH;
    if (g.state === 'menu') stepBackdrop(dt);
    var racing = !!race && (g.state === 'countdown' || g.state === 'race');
    /* touch buttons only while driving (not paused), and only on touch devices */
    var I = SR.input;
    if (I && I.showTouch) {
      var want = racing && !g.paused && I.touch.seen && g.views.length > 0;
      if (want) updateTouchIcons(W, H);
      if (want !== I.touch.visible) I.showTouch(want);
    }
    if (race && racing) {
      for (var i = 0; i < g.views.length; i++) if (g.views[i].px) hudView(ctx, g.views[i], i, race, g.time, g.views.length);
      if (g.views.length > 1) { ctx.fillStyle = INK; ctx.fillRect(W / 2 - 3, 0, 6, H); ctx.fillStyle = 'rgba(255,247,222,0.5)'; ctx.fillRect(W / 2 - 1, 0, 2, H); }
    }
  };
})();
