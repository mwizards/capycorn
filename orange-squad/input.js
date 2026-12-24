/* ORANGE SQUAD — input.js (UI LANE owns this file, with ui.js and ui.css).
   Keyboard for one and two players exactly as the bible's CONTROLS, mouse aim for player 1, gamepads (up to two,
   twin-stick), true multi-touch (floating stick + thumb buttons), menu navigation from every device, and the
   press-to-join hook used by the two-player join screen. Loads in Node (no DOM access at load time).

   SQ.input.attach(canvas)          game.js calls it once at boot (key, mouse, touch and blur listeners)
   SQ.input.setup(players)          game.js calls it on every start: players = [{scheme:'kb'|'kbL'|'kbR'|null,
                                    mouse: bool (P1 only), pad: -1|0|1|'any', touch: bool, autoFire: bool}]
                                    In a ONE-player game every connected pad and the touch controls drive player 1
                                    whatever the entry says. In two-player games pad n drives the player whose
                                    entry has pad:n (gamepad.index) and touch drives the player with touch:true.
   SQ.input.read(playerIndex) -> the simulation's input {mx,my (screen axes, +my = down), fire, special, roll,
                                    autoFire, aimX,aimY (mouse, world point) | aimSX,aimSY (stick, screen dir)}
   SQ.input.poll(dt)                once per frame from game.js (polls the extra sources: gamepads, touch)
   SQ.input.addSource(name, src)    src = { poll(dt), read(playerIndex, out, cfg) -> true when it contributed }.
                                    read() merges every source into the keyboard result: the bigger movement wins,
                                    buttons are OR-ed, an aim from a source overrides smart aim, autoFire true from a
                                    source turns it on. cfg is that player's setup entry. Built-in: 'gamepad', 'touch'.
   SQ.input.SCHEMES                 key codes per scheme (KeyboardEvent.code)
   SQ.input.mouse                   {x, y (logical screen px), down, lastMove, inside}; mouse aim is active while the
                                    button is held or the mouse moved in the last 2 s
   SQ.input.deviceForCode(code)     'kbL' | 'kbR' | 'kb' (a 1P-only key) | null
   SQ.input.onPress = fn(device)    called on the FIRST press of any device: 'kbL'|'kbR'|'kb'|'pad<index>'|'touch'|
                                    'mouse'. ui.js uses it for the press-to-join screen.
   SQ.input.pad                     {list: [pad states], count} (see padState below; refreshed by poll)
   SQ.input.touch                   {seen, enabled (ui.js sets it: true only while playing), stick {id,ox,oy,x,y,mx,my},
                                    btn {fire, special, roll, pause: pointer id|null}, lastT}
   SQ.input.touchLayout(W, H)       the thumb layout in logical px {stickHome {x,y}, stickR, zoneX (stick half),
                                    fire, special, roll, pause: {x,y,r}}; ui.js draws exactly this
   Menu navigation: key presses, pad buttons (A ok, B back, Start pause, d-pad / left stick with repeat) emit SQ.events
     'menuAction' {action, code, pad?} with action one of 'up','down','left','right','ok','back','pause','mute'.
     game.js handles 'pause' and 'mute' during play; ui.js handles the rest. SQ.input.lastDevice = 'keyboard'|'mouse'|
     'touch'|'gamepad' (for button prompts and the controls card).
   Test helpers (Node tests): SQ.input._key(code, down), SQ.input._touch(id, 'down'|'move'|'up', x, y) (logical px),
     SQ.input._pads(arrayOfGamepadLikeObjects) (replaces navigator.getGamepads until called with null), SQ.input.reset().
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var I = SQ.input = SQ.input || {};

  I.SCHEMES = {
    kb: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
      fire: ['Space', 'KeyJ'], special: ['KeyE', 'KeyK'], roll: ['ShiftLeft', 'ShiftRight', 'KeyL'] },
    kbL: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'], fire: ['KeyF'], special: ['KeyG'], roll: ['KeyH'] },
    kbR: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
      fire: ['Slash', 'Enter', 'NumpadEnter'], special: ['Period'], roll: ['Comma'] }
  };
  var MENU = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', Escape: 'back', Backspace: 'back', KeyP: 'pause', KeyM: 'mute'
  };
  var GAME_KEYS = {}, HALF = {};
  Object.keys(I.SCHEMES).forEach(function (s) { var sc = I.SCHEMES[s]; for (var k in sc) sc[k].forEach(function (c) { GAME_KEYS[c] = true; if (s !== 'kb') HALF[c] = s; }); });

  var keys = I.keys = Object.create(null);
  I.mouse = { x: 0, y: 0, down: false, lastMove: -1e9, inside: false };
  I.players = [{ scheme: 'kb', mouse: true, pad: -1, touch: false, autoFire: false }];
  I.sources = {};
  I.lastDevice = 'keyboard';
  I.enabled = true;
  I.onPress = null;

  function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function any(list) { for (var i = 0; i < list.length; i++) if (keys[list[i]]) return true; return false; }
  function menu(action, code, extra) {
    if (!SQ.events) return;
    var p = { action: action, code: code };
    if (extra) for (var k in extra) p[k] = extra[k];
    SQ.events.emit('menuAction', p);
  }
  function pressed(dev) { if (I.onPress) { try { I.onPress(dev); } catch (e) { /* a UI bug must never break input */ } } }

  I.deviceForCode = function (code) { return HALF[code] || (GAME_KEYS[code] || MENU[code] ? 'kb' : null); };
  I.setup = function (players) { I.players = players && players.length ? players : I.players; };
  I.addSource = function (name, src) { I.sources[name] = src; return src; };
  I.reset = function () {
    for (var k in keys) delete keys[k];
    I.mouse.down = false; I.mouse.lastMove = -1e9;
    var T = I.touch; T.stick.id = null; T.stick.mx = T.stick.my = 0;
    for (var b in T.btn) T.btn[b] = null;
  };
  I._key = function (code, down) {
    if (down) {
      var first = !keys[code];
      keys[code] = true;
      I.lastDevice = 'keyboard';
      if (first) { var dev = I.deviceForCode(code); if (dev) pressed(dev); }
      var act = MENU[code];
      if (act && (first || act === 'up' || act === 'down' || act === 'left' || act === 'right')) {
        menu(act, code);
        if (code === 'Escape') menu('pause', code);
      }
    } else delete keys[code];
  };

  I.mouseAim = function () { return I.mouse.down || (now() - I.mouse.lastMove < 2000 && I.mouse.inside); };

  var TMP = {};
  I.read = function (p, out) {
    out = out || {};
    out.mx = 0; out.my = 0; out.fire = false; out.special = false; out.roll = false;
    var cfg = I.players[p] || {};
    out.autoFire = !!cfg.autoFire;
    delete out.aimX; delete out.aimY; delete out.aimSX; delete out.aimSY;
    if (!I.enabled) return out;
    var sc = cfg.scheme && I.SCHEMES[cfg.scheme];
    if (sc) {
      out.mx = (any(sc.right) ? 1 : 0) - (any(sc.left) ? 1 : 0);
      out.my = (any(sc.down) ? 1 : 0) - (any(sc.up) ? 1 : 0);
      out.fire = any(sc.fire); out.special = any(sc.special); out.roll = any(sc.roll);
    }
    if (cfg.mouse && I.mouseAim() && SQ.iso && SQ.iso.toWorld) {
      // aim at the body height under the cursor, not the ground behind it
      var k = (SQ.iso.cam && SQ.iso.cam.zoom) || 1;
      var w = SQ.iso.toWorld(I.mouse.x, I.mouse.y + 34 * k, TMP);
      out.aimX = w.x; out.aimY = w.y;
      if (I.mouse.down) out.fire = true;
    }
    for (var name in I.sources) {
      var src = I.sources[name];
      if (!src || !src.read) continue;
      var o = { mx: 0, my: 0, fire: false, special: false, roll: false };
      if (!src.read(p, o, cfg)) continue;
      if (o.mx * o.mx + o.my * o.my > out.mx * out.mx + out.my * out.my) { out.mx = o.mx; out.my = o.my; }
      out.fire = out.fire || !!o.fire; out.special = out.special || !!o.special; out.roll = out.roll || !!o.roll;
      if (o.aimSX != null) { out.aimSX = o.aimSX; out.aimSY = o.aimSY; delete out.aimX; delete out.aimY; }
      if (o.aimX != null) { out.aimX = o.aimX; out.aimY = o.aimY; }
      if (o.autoFire) out.autoFire = true;
    }
    return out;
  };

  I.poll = function (dt) {
    for (var name in I.sources) { var s = I.sources[name]; if (s && s.poll) s.poll(dt || 0); }
  };

  // ================================================================ GAMEPADS
  /* A pad state: {index, id, lx, ly (left stick after the dead zone, d-pad folded in), rx, ry (right stick), a, b, x, y,
     lb, rb, lt, rt, back, start, up, down, left, right (booleans)}. Standard mapping (buttons 0 A, 1 B, 2 X, 3 Y,
     4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 12-15 d-pad; axes 0/1 left stick, 2/3 right stick). */
  var PAD = I.pad = { list: [], count: 0, deadzone: 0.24, fake: null };
  var padPrev = {}, padRep = {};
  I._pads = function (arr) { PAD.fake = arr; };
  function rawPads() {
    if (PAD.fake) return PAD.fake;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    try { return navigator.getGamepads() || []; } catch (e) { return []; }
  }
  function stick(x, y, dz) {
    x = +x || 0; y = +y || 0;
    var l = Math.sqrt(x * x + y * y);
    if (l < dz) return [0, 0];
    var k = Math.min(1, (l - dz) / (1 - dz)) / l;
    return [x * k, y * k];
  }
  function padState(gp) {
    var b = gp.buttons || [], ax = gp.axes || [];
    function btn(i) { var v = b[i]; return !!v && (typeof v === 'object' ? (!!v.pressed || v.value > 0.5) : v > 0.5); }
    function val(i) { var v = b[i]; return !v ? 0 : typeof v === 'object' ? (+v.value || (v.pressed ? 1 : 0)) : +v; }
    var L = stick(ax[0], ax[1], PAD.deadzone), Rr = stick(ax[2], ax[3], PAD.deadzone);
    var s = { index: gp.index, id: gp.id || '', lx: L[0], ly: L[1], rx: Rr[0], ry: Rr[1],
      a: btn(0), b: btn(1), x: btn(2), y: btn(3), lb: btn(4), rb: btn(5), lt: val(6) > 0.45, rt: val(7) > 0.45,
      back: btn(8), start: btn(9), up: btn(12), down: btn(13), left: btn(14), right: btn(15) };
    var dx = (s.right ? 1 : 0) - (s.left ? 1 : 0), dy = (s.down ? 1 : 0) - (s.up ? 1 : 0);
    if ((dx || dy) && s.lx * s.lx + s.ly * s.ly < 0.25) { var dl = Math.sqrt(dx * dx + dy * dy); s.lx = dx / dl; s.ly = dy / dl; }
    return s;
  }
  var NAV = [['up', function (s) { return s.up || s.ly < -0.6; }], ['down', function (s) { return s.down || s.ly > 0.6; }],
    ['left', function (s) { return s.left || s.lx < -0.6; }], ['right', function (s) { return s.right || s.lx > 0.6; }]];
  function pollPads(dt) {
    var raw = rawPads(), list = [];
    for (var i = 0; i < raw.length; i++) { var gp = raw[i]; if (gp && gp.connected !== false) list.push(padState(gp)); }
    PAD.list = list; PAD.count = list.length;
    var seen = {};
    list.forEach(function (s) {
      var key = 'p' + s.index, pv = padPrev[key] || {}, rep = padRep[key] || (padRep[key] = {});
      seen[key] = true;
      var code = 'Pad' + s.index;
      var edge = function (n) { return s[n] && !pv[n]; };
      var anyBtn = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'up', 'down', 'left', 'right'].some(edge);
      var moved = Math.abs(s.lx) + Math.abs(s.ly) + Math.abs(s.rx) + Math.abs(s.ry) > 0.5;
      if (anyBtn || moved) I.lastDevice = 'gamepad';
      if (anyBtn) pressed('pad' + s.index);
      if (edge('a')) menu('ok', code + 'A', { pad: s.index });
      if (edge('b')) menu('back', code + 'B', { pad: s.index });
      if (edge('start')) menu('pause', code + 'Start', { pad: s.index });
      NAV.forEach(function (nv) {
        var on = nv[1](s), r = rep[nv[0]];
        if (!on) { rep[nv[0]] = 0; return; }
        if (!r) { rep[nv[0]] = 0.42; menu(nv[0], code + nv[0], { pad: s.index }); return; }
        rep[nv[0]] = r - (dt || 0);
        if (rep[nv[0]] <= 0) { rep[nv[0]] = 0.16; menu(nv[0], code + nv[0], { pad: s.index }); }
      });
      padPrev[key] = s;
    });
    for (var k in padPrev) if (!seen[k]) { delete padPrev[k]; delete padRep[k]; }
  }
  function padsFor(p, cfg) {
    if (!PAD.list.length) return [];
    if (I.players.length <= 1) return PAD.list;
    if (cfg && cfg.pad === 'any') return PAD.list;
    if (cfg && cfg.pad != null && cfg.pad >= 0) return PAD.list.filter(function (s) { return s.index === cfg.pad; });
    return [];
  }
  I.addSource('gamepad', {
    poll: pollPads,
    read: function (p, out, cfg) {
      var list = padsFor(p, cfg);
      if (!list.length) return false;
      for (var i = 0; i < list.length; i++) {
        var s = list[i];
        if (s.lx * s.lx + s.ly * s.ly > out.mx * out.mx + out.my * out.my) { out.mx = s.lx; out.my = s.ly; }
        var rm = Math.sqrt(s.rx * s.rx + s.ry * s.ry);
        if (rm > 0.3) { out.aimSX = s.rx / rm; out.aimSY = s.ry / rm; if (rm > 0.55) out.fire = true; }
        if (s.a || s.rt) out.fire = true;
        if (s.x || s.b) out.special = true;
        if (s.rb || s.lb || s.lt) out.roll = true;
      }
      return true;
    }
  });

  // ================================================================ TOUCH
  var TOUCH = I.touch = { seen: false, enabled: false, lastT: -1e9,
    stick: { id: null, ox: 0, oy: 0, x: 0, y: 0, mx: 0, my: 0 }, btn: { fire: null, special: null, roll: null, pause: null } };
  /* Thumb layout in logical px (the HUD is 540 high). Buttons are sized for a child's thumb (fire is about 90 css px
     across on a phone) and kept clear of the hearts (top-left) and the minimap (top-right, which ui.js moves left of
     the pause button when touch is on). */
  I.touchLayout = function (W, H) {
    W = W || 960; H = H || 540;
    return {
      stickHome: { x: 118, y: H - 112 }, stickR: 62, zoneX: W * 0.48, zoneTop: 150,
      fire: { x: W - 108, y: H - 104, r: 66 },
      special: { x: W - 238, y: H - 64, r: 44 },
      roll: { x: W - 72, y: H - 238, r: 40 },
      pause: { x: W - 36, y: 36, r: 26 }
    };
  };
  function view() { var iso = SQ.iso; return { W: iso && iso.W || 960, H: iso && iso.H || 540 }; }
  function inBtn(b, x, y, k) { var dx = x - b.x, dy = y - b.y, r = b.r * (k || 1.25); return dx * dx + dy * dy <= r * r; }
  function touchDown(id, x, y) {
    TOUCH.seen = true; TOUCH.lastT = now(); I.lastDevice = 'touch';
    pressed('touch');
    if (!TOUCH.enabled) return false;
    var v = view(), L = I.touchLayout(v.W, v.H), B = TOUCH.btn;
    if (inBtn(L.pause, x, y, 1.4)) { B.pause = id; menu('pause', 'TouchPause'); return true; }
    if (inBtn(L.special, x, y)) { B.special = id; return true; }
    if (inBtn(L.roll, x, y)) { B.roll = id; return true; }
    if (inBtn(L.fire, x, y, 1.35)) { B.fire = id; return true; }
    var S = TOUCH.stick;
    if (x < L.zoneX && S.id == null) { S.id = id; S.ox = S.x = x; S.oy = S.y = y; S.mx = S.my = 0; return true; }
    if (x >= L.zoneX && B.fire == null) { B.fire = id; return true; } // the whole right side fires
    return false;
  }
  function touchMove(id, x, y) {
    var S = TOUCH.stick;
    if (S.id !== id) return;
    var v = view(), R = I.touchLayout(v.W, v.H).stickR;
    S.x = x; S.y = y;
    var dx = x - S.ox, dy = y - S.oy, d = Math.sqrt(dx * dx + dy * dy);
    if (d > R) { S.ox = x - dx / d * R; S.oy = y - dy / d * R; dx = x - S.ox; dy = y - S.oy; d = R; } // the base follows the thumb
    var dead = R * 0.14;
    if (d < dead) { S.mx = S.my = 0; return; }
    var k = Math.min(1, (d - dead) / (R * 0.72 - dead)) / d;
    S.mx = dx * k; S.my = dy * k;
  }
  function touchUp(id) {
    var S = TOUCH.stick, B = TOUCH.btn;
    if (S.id === id) { S.id = null; S.mx = S.my = 0; }
    for (var b in B) if (B[b] === id) B[b] = null;
  }
  I._touch = function (id, phase, x, y) {
    if (phase === 'down') return touchDown(id, x, y);
    if (phase === 'move') return touchMove(id, x, y);
    touchUp(id);
  };
  I.addSource('touch', {
    poll: function () { if (!TOUCH.enabled && (TOUCH.stick.id != null || TOUCH.btn.fire != null)) { touchUp(TOUCH.stick.id); for (var b in TOUCH.btn) TOUCH.btn[b] = null; } },
    read: function (p, out, cfg) {
      if (!TOUCH.seen) return false;
      var mine = I.players.length <= 1 ? p === 0 : !!(cfg && cfg.touch);
      if (!mine) return false;
      out.mx = TOUCH.stick.mx; out.my = TOUCH.stick.my;
      out.fire = TOUCH.btn.fire != null; out.special = TOUCH.btn.special != null; out.roll = TOUCH.btn.roll != null;
      return true;
    }
  });

  // ================================================================ DOM listeners
  I.attach = function (canvas) {
    if (typeof window === 'undefined' || I._attached) return;
    I._attached = true;
    window.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var t = e.target && e.target.tagName;
      if (t === 'INPUT' || t === 'TEXTAREA') return;
      if (GAME_KEYS[e.code] || MENU[e.code]) e.preventDefault();
      I._key(e.code, true);
    });
    window.addEventListener('keyup', function (e) { I._key(e.code, false); });
    window.addEventListener('blur', function () { I.reset(); });
    function recentTouch() { return now() - TOUCH.lastT < 1200; } // ignore the mouse events browsers fake after a tap
    function pos(e) {
      if (!SQ.iso || !SQ.iso.clientToLogical) return;
      var p = SQ.iso.clientToLogical(e.clientX, e.clientY);
      I.mouse.x = p.x; I.mouse.y = p.y;
    }
    function logical(e) { return SQ.iso && SQ.iso.clientToLogical ? SQ.iso.clientToLogical(e.clientX, e.clientY) : { x: e.clientX, y: e.clientY }; }
    if (canvas) {
      canvas.addEventListener('mousemove', function (e) { if (recentTouch()) return; pos(e); I.mouse.lastMove = now(); I.mouse.inside = true; I.lastDevice = 'mouse'; });
      canvas.addEventListener('mouseleave', function () { I.mouse.inside = false; I.mouse.down = false; });
      canvas.addEventListener('mousedown', function (e) { if (e.button !== 0 || recentTouch()) return; pos(e); I.mouse.down = true; I.mouse.inside = true; I.mouse.lastMove = now(); I.lastDevice = 'mouse'; pressed('mouse'); });
      window.addEventListener('mouseup', function (e) { if (e.button === 0) I.mouse.down = false; });
      canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      // true multi-touch through pointer events (each finger has its own pointerId)
      canvas.addEventListener('pointerdown', function (e) {
        if (e.pointerType !== 'touch') return;
        var p = logical(e);
        if (touchDown(e.pointerId, p.x, p.y)) e.preventDefault();
      }, { passive: false });
      window.addEventListener('pointermove', function (e) { if (e.pointerType !== 'touch') return; var p = logical(e); touchMove(e.pointerId, p.x, p.y); }, { passive: true });
      window.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch') touchUp(e.pointerId); });
      window.addEventListener('pointercancel', function (e) { if (e.pointerType === 'touch') touchUp(e.pointerId); });
      // a touch anywhere (menus included) tells us this is a touch device
      window.addEventListener('touchstart', function () { TOUCH.seen = true; TOUCH.lastT = now(); I.lastDevice = 'touch'; }, { passive: true, capture: true });
      canvas.addEventListener('touchstart', function (e) { if (TOUCH.enabled) e.preventDefault(); }, { passive: false });
    }
  };
})();
