/* =====================================================================
 * SNACK RALLY - input.js : keyboard (1 and 2 players), sources, menu keys.
 * OWNER: UI lane after the skeleton (touch and gamepad go here or in ui.js
 * through SR.input.addSource). Keep read() and the bindings below working.
 * =====================================================================
 * SR.input.read(p) -> {steer -1..1 (+ = right), gas 0..1, brake, drift, use,
 *     horn}   the sim's input shape for human player p (0 or 1). game.js
 *     calls it ONCE per rendered frame per player; it also consumes quick
 *     taps of use/horn, so a press shorter than a frame is never lost.
 * SR.input.players = 1 | 2   set by game.js. 1 player: arrows OR WASD steer,
 *     gas and brake; Space gadget; Shift drift; H horn.
 *     2 players: left = WASD, F gadget, G drift, T horn;
 *                right = arrows, Enter or / gadget, Right Shift or . drift,
 *                L horn.
 * SR.input.settings.autoGas = 'auto' | true | false   'auto' = gas is held
 *     for a player whose last-used source is a touch source (bible: on by
 *     default for touch, off for keyboard). Brake always wins over auto gas.
 * SOURCES (touch buttons, gamepads, anything): SR.input.addSource({id,
 *     touch: bool, read(p, out)}) where read fills any of out.steer/gas/
 *     brake/drift/use/horn for player p and returns true if the player is
 *     actively using this source right now. Sources are merged: the largest
 *     |steer| wins, gas is the max, buttons are OR-ed. removeSource(id).
 *     Built in (UI lane): 'touch' (on-screen buttons, see TOUCH CONTROLS
 *     below) and 'gamepad' (see GAMEPADS below; I.pollPads runs per frame).
 * SR.input.setOverride(p, input|null)   scripted input (selftest, demos):
 *     replaces everything for that player until cleared.
 * MENU ACTIONS: every non-repeat keydown also emits SR.events 'menu'
 *     {action, code, player} with action one of up down left right ok back
 *     pause mute. (Esc gives both 'back' and 'pause'.) game.js handles pause
 *     and mute; the UI lane handles the rest. SR.input.menu(action) emits one
 *     from code (e.g. a tapped on-screen button).
 * SR.input.attach(target=window) / detach(); SR.input.keys = held codes.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var I = SR.input = SR.input || {};

  I.players = 1;
  I.settings = I.settings || { autoGas: 'auto' };
  I.sources = I.sources || [];
  I.override = [null, null];
  I.lastKind = ['keyboard', 'keyboard'];
  var keys = I.keys = {};
  var taps = {};

  var MAP1 = { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], gas: ['ArrowUp', 'KeyW'],
    brake: ['ArrowDown', 'KeyS'], use: ['Space'], drift: ['ShiftLeft', 'ShiftRight'], horn: ['KeyH'] };
  var MAP2 = [
    { left: ['KeyA'], right: ['KeyD'], gas: ['KeyW'], brake: ['KeyS'], use: ['KeyF'], drift: ['KeyG'], horn: ['KeyT'] },
    { left: ['ArrowLeft'], right: ['ArrowRight'], gas: ['ArrowUp'], brake: ['ArrowDown'],
      use: ['Enter', 'NumpadEnter', 'Slash', 'NumpadDivide'], drift: ['ShiftRight', 'Period'], horn: ['KeyL'] }
  ];
  I.bindings = { one: MAP1, two: MAP2 };
  var GAME_KEYS = {};
  [MAP1, MAP2[0], MAP2[1]].forEach(function (m) { for (var k in m) m[k].forEach(function (c) { GAME_KEYS[c] = true; }); });

  var MENU = {
    ArrowUp: ['up'], KeyW: ['up'], ArrowDown: ['down'], KeyS: ['down'], ArrowLeft: ['left'], KeyA: ['left'],
    ArrowRight: ['right'], KeyD: ['right'], Enter: ['ok'], NumpadEnter: ['ok'], Space: ['ok'],
    Escape: ['back', 'pause'], Backspace: ['back'], KeyP: ['pause'], KeyM: ['mute']
  };

  function any(list, consume) {
    var on = false;
    for (var i = 0; i < list.length; i++) {
      if (keys[list[i]] || taps[list[i]]) on = true;
      if (consume) taps[list[i]] = false;
    }
    return on;
  }
  function mapFor(p) { return I.players === 2 ? MAP2[p] : (p === 0 ? MAP1 : null); }

  var tmp = {};
  I.read = function (p) {
    var out = { steer: 0, gas: 0, brake: false, drift: false, use: false, horn: false };
    var ov = I.override[p];
    if (ov) {
      out.steer = +ov.steer || 0; out.gas = ov.gas === true ? 1 : +ov.gas || 0;
      out.brake = !!ov.brake; out.drift = !!ov.drift; out.use = !!ov.use; out.horn = !!ov.horn;
      return out;
    }
    var m = mapFor(p), keyActive = false;
    if (m) {
      /* every read consumes taps: a press shorter than a frame counts once, a held key
       * keeps counting through keys[] */
      var r = any(m.right, true), l = any(m.left, true);
      out.steer = (r ? 1 : 0) - (l ? 1 : 0);
      out.gas = any(m.gas, true) ? 1 : 0;
      out.brake = any(m.brake, true);
      out.drift = any(m.drift, true);
      out.use = any(m.use, true);
      out.horn = any(m.horn, true);
      keyActive = r || l || out.gas > 0 || out.brake || out.drift || out.use || out.horn;
    }
    if (keyActive) I.lastKind[p] = 'keyboard';
    for (var i = 0; i < I.sources.length; i++) {
      var s = I.sources[i];
      tmp.steer = 0; tmp.gas = 0; tmp.brake = false; tmp.drift = false; tmp.use = false; tmp.horn = false;
      var active = false;
      try { active = s.read(p, tmp, I); } catch (e) { if (!s._warned) { s._warned = true; console.warn('input source ' + s.id + ':', e); } }
      if (Math.abs(+tmp.steer || 0) > Math.abs(out.steer)) out.steer = +tmp.steer || 0;
      out.gas = Math.max(out.gas, tmp.gas === true ? 1 : +tmp.gas || 0);
      out.brake = out.brake || !!tmp.brake; out.drift = out.drift || !!tmp.drift;
      out.use = out.use || !!tmp.use; out.horn = out.horn || !!tmp.horn;
      if (active) I.lastKind[p] = s.touch ? 'touch' : (s.id || 'source');
    }
    var ag = I.settings.autoGas;
    if ((ag === true || (ag === 'auto' && I.lastKind[p] === 'touch')) && !out.brake) out.gas = 1;
    out.steer = Math.max(-1, Math.min(1, out.steer));
    return out;
  };

  I.addSource = function (src) { I.removeSource(src.id); I.sources.push(src); return src; };
  I.removeSource = function (id) {
    for (var i = I.sources.length - 1; i >= 0; i--) if (I.sources[i].id === id) I.sources.splice(i, 1);
  };
  I.setOverride = function (p, inp) { I.override[p] = inp || null; };
  I.menu = function (action, extra) {
    var ev = { type: 'menu', action: action, code: (extra && extra.code) || null, player: extra && extra.player != null ? extra.player : 0 };
    SR.events.emit('menu', ev);
  };
  I.clear = function () { for (var k in keys) keys[k] = false; for (k in taps) taps[k] = false; };

  /* test hooks: simulate keys without a DOM */
  I.keyDown = function (code, repeat) {
    if (!keys[code]) taps[code] = true;
    keys[code] = true;
    if (!repeat && MENU[code]) {
      var player = 0;
      if (I.players === 2 && MAP2[1].left.concat(MAP2[1].right, MAP2[1].gas, MAP2[1].brake, MAP2[1].use).indexOf(code) >= 0) player = 1;
      MENU[code].forEach(function (a) { I.menu(a, { code: code, player: player }); });
    }
  };
  I.keyUp = function (code) { keys[code] = false; };

  function typing(e) {
    var t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }
  function onDown(e) {
    if (typing(e)) return;
    I.keyDown(e.code, e.repeat);
    if (GAME_KEYS[e.code] || e.code === 'Space' || e.code === 'Escape') e.preventDefault();
  }
  function onUp(e) { if (typing(e)) return; I.keyUp(e.code); }
  function onBlur() { I.clear(); }
  var target = null;
  I.attach = function (t) {
    if (target || typeof window === 'undefined') return;
    target = t || window;
    target.addEventListener('keydown', onDown);
    target.addEventListener('keyup', onUp);
    target.addEventListener('blur', onBlur);
  };
  I.detach = function () {
    if (!target) return;
    target.removeEventListener('keydown', onDown);
    target.removeEventListener('keyup', onUp);
    target.removeEventListener('blur', onBlur);
    target = null;
  };

  /* ==================================================================
   * TOUCH CONTROLS (bible CONTROLS): big left/right steering bottom-left,
   * a big gadget button bottom-right with smaller brake and drift buttons,
   * pause top-right (top-centre in 2-player), a small horn. True multi-touch:
   * every finger is tracked on its own; a steering finger can slide between
   * left and right; gas is automatic (I.settings.autoGas).
   * The geometry and the finger logic are DOM-free (tested in Node):
   *   I.touchLayout(W, H, players, opts) -> [{player, kind, x, y, w, h}]
   *   I.touchDown(id, x, y) / I.touchMove(id, x, y) / I.touchUp(id)
   *   I.touch.state[p] = {left, right, use, brake, drift, horn}
   * The DOM side (browser only): I.initTouch(container) once; then
   *   I.showTouch(bool) and I.layoutTouchDom(W, H, players, opts) from ui.js.
   *   I.touch.seen = a touch was seen (or the device has only a coarse
   *   pointer); ui.js shows the buttons only then. I.touch.visible.
   * ================================================================== */
  var TT = I.touch = I.touch || {};
  TT.seen = false; TT.visible = false; TT.btns = []; TT.pointers = {};
  TT.state = [{}, {}]; TT.taps = [{}, {}]; TT.el = null; TT.dom = {};
  var ACTIONS = ['use', 'brake', 'drift', 'horn'];

  I.touchLayout = function (W, H, players, o) {
    o = o || {};
    var btns = [], n = players >= 2 ? 2 : 1;
    var safeL = o.safeL || 0, safeR = o.safeR || 0, safeB = o.safeB || 0;
    for (var p = 0; p < n; p++) {
      var ax = n === 2 ? p * W / 2 : 0, aw = n === 2 ? W / 2 : W;
      var left = ax + (p === 0 ? safeL : 0), right = ax + aw - (p === n - 1 ? safeR : 0);
      var unit = Math.min(H, aw * 0.75);
      var S = Math.round(Math.max(58, Math.min(124, unit * (n === 2 ? 0.2 : 0.235))));   /* steering button */
      var Gs = Math.round(S * 1.15), B = Math.round(S * 0.64), m = Math.round(Math.max(10, S * 0.16));
      var bottom = H - m - safeB;
      btns.push({ player: p, kind: 'left', x: left + m, y: bottom - S, w: S, h: S });
      btns.push({ player: p, kind: 'right', x: left + m + S + Math.round(m * 0.9), y: bottom - S, w: S, h: S });
      btns.push({ player: p, kind: 'horn', x: left + m + Math.round(S * 0.18), y: bottom - S - m - B * 0.8, w: Math.round(B * 0.8), h: Math.round(B * 0.8) });
      var gx = right - m - Gs, gy = bottom - Gs;
      btns.push({ player: p, kind: 'use', x: gx, y: gy, w: Gs, h: Gs });
      btns.push({ player: p, kind: 'brake', x: gx - m - B, y: bottom - B, w: B, h: B });
      btns.push({ player: p, kind: 'drift', x: gx + (Gs - B) / 2, y: gy - m - B, w: B, h: B });
    }
    var P = Math.round(Math.max(40, Math.min(54, H * 0.11)));
    if (n === 2) btns.push({ player: 0, kind: 'pause', x: W / 2 - P / 2, y: 8, w: P, h: P });
    else btns.push({ player: 0, kind: 'pause', x: W - P - 10 - safeR, y: 10, w: P, h: P });
    TT.btns = btns; TT.W = W; TT.H = H; TT.players = n;
    return btns;
  };
  function hit(x, y, filter) {
    var best = null, bd = Infinity;
    for (var i = 0; i < TT.btns.length; i++) {
      var b = TT.btns[i];
      if (filter && !filter(b)) continue;
      var pad = Math.max(10, b.w * 0.22);
      if (x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad) continue;
      var dx = x - (b.x + b.w / 2), dy = y - (b.y + b.h / 2), d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
  function steerDir(ptr, x) {
    var L = null, Rb = null;
    for (var i = 0; i < TT.btns.length; i++) {
      var b = TT.btns[i];
      if (b.player !== ptr.player) continue;
      if (b.kind === 'left') L = b; else if (b.kind === 'right') Rb = b;
    }
    if (!L || !Rb) return 0;
    var mid = (L.x + L.w + Rb.x) / 2;
    return x < mid ? -1 : 1;
  }
  function recompute() {
    for (var p = 0; p < 2; p++) { var s = TT.state[p]; s.left = s.right = s.use = s.brake = s.drift = s.horn = false; s.active = false; }
    for (var id in TT.pointers) {
      var ptr = TT.pointers[id], st = TT.state[ptr.player];
      if (!st) continue;
      st.active = true;
      if (ptr.kind === 'steer') { if (ptr.dir < 0) st.left = true; else if (ptr.dir > 0) st.right = true; }
      else if (ACTIONS.indexOf(ptr.kind) >= 0) st[ptr.kind] = true;
    }
    if (TT.onChange) TT.onChange();
  }
  I.touchDown = function (id, x, y) {
    var b = hit(x, y);
    if (!b) return null;
    if (b.kind === 'pause') { I.menu('pause', { code: 'touch', player: b.player }); return b; }
    var ptr = { player: b.player, kind: b.kind === 'left' || b.kind === 'right' ? 'steer' : b.kind, dir: 0 };
    if (ptr.kind === 'steer') ptr.dir = b.kind === 'left' ? -1 : 1;
    else if (ptr.kind === 'use' || ptr.kind === 'horn') TT.taps[b.player][ptr.kind] = true;
    TT.pointers[id] = ptr;
    I.lastKind[b.player] = 'touch';
    recompute();
    return b;
  };
  I.touchMove = function (id, x, y) {
    var ptr = TT.pointers[id];
    if (!ptr) return;
    if (ptr.kind === 'steer') ptr.dir = steerDir(ptr, x);
    else {
      var b = hit(x, y, function (bb) { return bb.player === ptr.player && ACTIONS.indexOf(bb.kind) >= 0; });
      if (b && b.kind !== ptr.kind) {
        ptr.kind = b.kind;
        if (b.kind === 'use' || b.kind === 'horn') TT.taps[ptr.player][b.kind] = true;
      }
    }
    recompute();
  };
  I.touchUp = function (id) { if (TT.pointers[id]) { delete TT.pointers[id]; recompute(); } };
  I.touchReset = function () { TT.pointers = {}; TT.taps = [{}, {}]; recompute(); };

  I.addSource({ id: 'touch', touch: true, read: function (p, out) {
    if (!TT.visible) return false;
    var s = TT.state[p], t = TT.taps[p];
    if (!s) return false;
    out.steer = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    out.brake = !!s.brake; out.drift = !!s.drift;
    out.use = !!(s.use || t.use); out.horn = !!(s.horn || t.horn);
    t.use = false; t.horn = false;
    return !!s.active;
  } });

  /* ---- DOM side of the touch controls (browser only) ---- */
  var ICON = {
    left: '<svg viewBox="0 0 100 100"><path d="M64 18 L26 50 L64 82 Z" fill="#fff7de" stroke="#2b1d14" stroke-width="7" stroke-linejoin="round"/></svg>',
    right: '<svg viewBox="0 0 100 100"><path d="M36 18 L74 50 L36 82 Z" fill="#fff7de" stroke="#2b1d14" stroke-width="7" stroke-linejoin="round"/></svg>',
    brake: '<svg viewBox="0 0 100 100"><rect x="26" y="26" width="48" height="48" rx="10" fill="#ff6b5e" stroke="#2b1d14" stroke-width="7"/></svg>',
    drift: '<svg viewBox="0 0 100 100"><path d="M22 66 C34 30 66 30 78 46" fill="none" stroke="#2b1d14" stroke-width="15" stroke-linecap="round"/><path d="M22 66 C34 30 66 30 78 46" fill="none" stroke="#8ef1ff" stroke-width="8" stroke-linecap="round"/><path d="M70 30 L84 50 L62 54 Z" fill="#8ef1ff" stroke="#2b1d14" stroke-width="5" stroke-linejoin="round"/></svg>',
    horn: '<svg viewBox="0 0 100 100"><path d="M20 42 L44 42 L76 24 L76 76 L44 58 L20 58 Z" fill="#ffd15c" stroke="#2b1d14" stroke-width="7" stroke-linejoin="round"/></svg>',
    pause: '<svg viewBox="0 0 100 100"><rect x="28" y="24" width="15" height="52" rx="5" fill="#fff7de" stroke="#2b1d14" stroke-width="6"/><rect x="57" y="24" width="15" height="52" rx="5" fill="#fff7de" stroke="#2b1d14" stroke-width="6"/></svg>',
    use: ''
  };
  I.initTouch = function (container) {
    if (TT.el || !container || typeof document === 'undefined') return;
    var layer = document.createElement('div');
    layer.className = 'sr-tlayer';
    layer.style.display = 'none';
    container.appendChild(layer);
    TT.el = layer;
    function xy(e) { var r = layer.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    layer.addEventListener('pointerdown', function (e) {
      var p = xy(e);
      I.touchDown(e.pointerId, p[0], p[1]);
      e.preventDefault();
    });
    window.addEventListener('pointermove', function (e) { if (TT.pointers[e.pointerId]) { var p = xy(e); I.touchMove(e.pointerId, p[0], p[1]); } }, { passive: true });
    window.addEventListener('pointerup', function (e) { I.touchUp(e.pointerId); });
    window.addEventListener('pointercancel', function (e) { I.touchUp(e.pointerId); });
    window.addEventListener('blur', function () { I.touchReset(); });
    /* the first touch anywhere: show touch buttons from now on, gas goes automatic */
    function seen(e) {
      if (e.type === 'touchstart' || e.pointerType === 'touch') {
        if (!TT.seen) { TT.seen = true; if (TT.onSeen) TT.onSeen(); }
        I.lastKind[0] = 'touch'; if (I.players !== 2) I.lastKind[1] = 'touch';
      }
    }
    window.addEventListener('pointerdown', seen, true);
    window.addEventListener('touchstart', seen, { capture: true, passive: true });
    try {
      if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches) {
        TT.seen = true; I.lastKind[0] = 'touch'; I.lastKind[1] = 'touch';
      }
    } catch (e) { /* old browsers */ }
    TT.onChange = function () {
      for (var i = 0; i < TT.btns.length; i++) {
        var b = TT.btns[i], el = b.el, st = TT.state[b.player];
        if (!el) continue;
        var on = b.kind === 'pause' ? false : (st && st[b.kind]);
        if (el._on !== !!on) { el._on = !!on; el.classList.toggle('on', !!on); }
      }
    };
  };
  I.showTouch = function (on) {
    on = !!on;
    if (!on && TT.visible) I.touchReset();
    TT.visible = on;
    if (TT.el) TT.el.style.display = on ? 'block' : 'none';
  };
  /* (re)build the button elements; returns the gadget buttons' icon holders */
  I.layoutTouchDom = function (W, H, players, opts) {
    if (!TT.el) return [];
    var key = W + 'x' + H + 'x' + players + JSON.stringify(opts || {});
    if (TT.layoutKey === key) return TT.useEls || [];
    TT.layoutKey = key;
    var btns = I.touchLayout(W, H, players, opts);
    TT.el.innerHTML = '';
    var uses = [];
    btns.forEach(function (b) {
      var el = document.createElement('div');
      el.className = 'sr-tbtn sr-t-' + b.kind + (b.player ? ' p2' : ' p1') + (players >= 2 ? ' two' : '');
      el.style.left = b.x + 'px'; el.style.top = b.y + 'px'; el.style.width = b.w + 'px'; el.style.height = b.h + 'px';
      el.innerHTML = ICON[b.kind] || '';
      if (b.kind === 'use') { var c = document.createElement('canvas'); c.className = 'sr-ticon'; el.appendChild(c); uses[b.player] = { el: el, canvas: c, b: b }; }
      b.el = el;
      TT.el.appendChild(el);
    });
    TT.useEls = uses;
    return uses;
  };

  /* ==================================================================
   * GAMEPADS (up to two). 1 player: every pad drives player 1.
   * 2 players: the first connected pad is P1, the second P2.
   * Standard mapping: left stick / d-pad steer; A or RT gas; B or LT brake;
   * X or LB gadget; RB drift; Y horn; Start pause.
   * Menus: d-pad / stick = up down left right (with repeat), A = ok,
   * B = back, Start = pause.  I.pollPads(dt, padsForTests?) once per frame
   * (ui.js calls it); I.padInput(snapshot) maps one pad (pure, tested).
   * ================================================================== */
  var PADS = I.pads = I.pads || { slots: [], prev: [], rep: [{}, {}], taps: [{}, {}] };
  function btn(pad, i) { var b = pad.buttons && pad.buttons[i]; return b ? (typeof b === 'object' ? (b.pressed || b.value > 0.5) : b > 0.5) : false; }
  function val(pad, i) { var b = pad.buttons && pad.buttons[i]; return b ? (typeof b === 'object' ? (b.value || (b.pressed ? 1 : 0)) : +b) : 0; }
  I.padInput = function (pad) {
    var out = { steer: 0, gas: 0, brake: false, drift: false, use: false, horn: false };
    if (!pad) return out;
    var ax = (pad.axes && pad.axes[0]) || 0;
    if (Math.abs(ax) > 0.22) out.steer = Math.sign(ax) * Math.min(1, (Math.abs(ax) - 0.22) / 0.6);
    if (btn(pad, 14)) out.steer = -1;
    if (btn(pad, 15)) out.steer = 1;
    out.gas = Math.max(btn(pad, 0) ? 1 : 0, val(pad, 7) > 0.15 ? Math.min(1, val(pad, 7) * 1.25) : 0);
    out.brake = btn(pad, 1) || val(pad, 6) > 0.5;
    out.use = btn(pad, 2) || btn(pad, 4);
    out.drift = btn(pad, 5);
    out.horn = btn(pad, 3);
    return out;
  };
  var MENU_BTNS = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'], [0, 'ok'], [1, 'back'], [9, 'pause'], [8, 'back']];
  I.pollPads = function (dt, list) {
    var raw = list;
    if (!raw) { try { raw = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { raw = []; } }
    var slots = [];
    for (var i = 0; raw && i < raw.length; i++) if (raw[i] && raw[i].connected !== false) slots.push(raw[i]);
    PADS.slots = slots.slice(0, 2);
    for (var s = 0; s < PADS.slots.length; s++) {
      var pad = PADS.slots[s], prev = PADS.prev[s] || {}, now = {}, rep = PADS.rep[s] || (PADS.rep[s] = {});
      var ax = (pad.axes && pad.axes[0]) || 0, ay = (pad.axes && pad.axes[1]) || 0;
      now.up = btn(pad, 12) || ay < -0.6; now.down = btn(pad, 13) || ay > 0.6;
      now.left = btn(pad, 14) || ax < -0.6; now.right = btn(pad, 15) || ax > 0.6;
      now.ok = btn(pad, 0); now.back = btn(pad, 1) || btn(pad, 8); now.pause = btn(pad, 9);
      now.use = btn(pad, 2) || btn(pad, 4); now.horn = btn(pad, 3);
      var player = I.players === 2 ? s : 0;
      ['up', 'down', 'left', 'right'].forEach(function (a) {
        if (now[a] && !prev[a]) { rep[a] = 0.4; I.menu(a, { code: 'pad', player: player }); }
        else if (now[a]) { rep[a] -= dt || 0; if (rep[a] <= 0) { rep[a] = 0.16; I.menu(a, { code: 'pad', player: player }); } }
      });
      ['ok', 'back', 'pause'].forEach(function (a) { if (now[a] && !prev[a]) I.menu(a, { code: 'pad', player: player }); });
      var tp = PADS.taps[player] || (PADS.taps[player] = {});
      if (now.use && !prev.use) tp.use = true;
      if (now.horn && !prev.horn) tp.horn = true;
      PADS.prev[s] = now;
    }
    PADS.prev.length = PADS.slots.length;
    return PADS.slots.length;
  };
  I.addSource({ id: 'gamepad', read: function (p, out) {
    var list = I.players === 2 ? (PADS.slots[p] ? [PADS.slots[p]] : []) : (p === 0 ? PADS.slots : []);
    var active = false;
    for (var i = 0; i < list.length; i++) {
      var g = I.padInput(list[i]);
      if (Math.abs(g.steer) > Math.abs(out.steer)) out.steer = g.steer;
      out.gas = Math.max(out.gas, g.gas);
      out.brake = out.brake || g.brake; out.drift = out.drift || g.drift;
      out.use = out.use || g.use; out.horn = out.horn || g.horn;
      if (g.steer || g.gas || g.brake || g.drift || g.use || g.horn) active = true;
    }
    var tp = PADS.taps[p];
    if (tp) { if (tp.use) out.use = true; if (tp.horn) out.horn = true; tp.use = false; tp.horn = false; }
    return active;
  } });
})();
