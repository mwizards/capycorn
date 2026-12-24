/* SNACK FORT - input.js : mouse, keys and fingers -> SF.game.cmd(...). OWNER: UI lane.
 * =====================================================================
 * SF.input.init(canvas)   attach the listeners (safe to call twice; it also attaches itself to #sf-gl once the page has loaded)
 * SF.input.reset()        drop every held finger and key (blur, resize, state change and screens call it)
 * SF.input.walking        true after Capy was tapped by day: the next tap on the ground sends him there
 * SF.input.touch          true once a finger was used (ui.js shows the swing button then)
 * SF.input.Gestures(env), SF.input.Keys(env)   the DOM-free logic, used by dev/tests/input.test.js
 *
 * COMMANDS SENT  (px, py are CSS pixels on the canvas)
 *   day    hover px py | hover null (ghost off) | begin px py erase | drag px py | end | cancel | tapCapy on (true: the next tap walks) | walkTo px py
 *          select id (1-9, tray order) | turnPiece (R) | undo (Ctrl/Cmd+Z) | level +1/-1 (PgUp/PgDn)
 *   night  tapNight px py | swing 0|1 | join          both  orbit dyaw dpitch | zoom f (above 1 = further away) | turn +1/-1
 *          move p mx mz (world direction, length <= 1; 0 0 once on release) | pause b | mute | skip (tap in the replay)
 * GESTURE RULES
 *   Mouse  left press begins a stroke at once. Left drag from water or sky, right drag and middle drag orbit. A right click that
 *          moved under 6 px removes. Ctrl+click on a Mac is a right click.
 *   Touch  one finger: nothing is placed until it lifts (a tap) or has moved 10 px (a stroke), so a second finger can still turn
 *          it into orbit and pinch. A stroke younger than 450 ms or shorter than 60 px is taken back then (it was the start of a
 *          pinch), a longer one ends and keeps its blocks. After two fingers, the one that stays down does nothing until all are up.
 *          A finger that has rested for 250 ms without moving, on land, water or sky, is a thumb holding the tablet: the next
 *          finger taps, paints and turns as if it were alone. Orbit and pinch need two fingers that land together or both move.
 *   Night  a tap walks or swings. Dragging a finger over the ground leads Capy along. Two children tapping at the same moment
 *          are two taps; two fingers that move are orbit and pinch.
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var SLOP = 10, CLICK = 6, YOUNG = 150, LATE = 450, SHORT = 60, REST = 250, STEER_MS = 160, STEER_PX = 18, KYAW = 0.0065, KPITCH = 0.005;
  var I = SF.input = { walking: false, touch: false };

  /* ---------------- pointers. env: cmd(name, ...), state(), sky(x,y) -> nothing there, capy(x,y) -> on Capy ---------------- */
  function Gestures(env) {
    var cmd = env.cmd, P = {}, ids = [], mode = null, walking = false;
    var x0 = 0, y0 = 0, lx = 0, ly = 0, born = 0, steerT = 0, onCapy = false, base = null, gone = 0, rested = false, palm = {};
    function setWalking(b) { walking = b; if (env.onWalking) env.onWalking(b); }
    function far(x, y, d) { return (x - x0) * (x - x0) + (y - y0) * (y - y0) >= d * d; }
    function orbit(dx, dy) { if (dx || dy) cmd('orbit', -dx * KYAW, dy * KPITCH); }
    function abort(t, pinch) { cmd(t - born <= (pinch ? LATE : YOUNG) || (pinch && gone < SHORT) ? 'cancel' : 'end'); }
    function moved(p) { return Math.max(Math.abs(p.x - p.x0), Math.abs(p.y - p.y0)) >= SLOP; }
    /* the first finger is a resting thumb: forget it until it lifts, and let the second one start afresh where it landed */
    function alone(t) { var a = ids[0], b = ids[1], q = P[b]; palm[a] = 1; delete P[a]; P = {}; ids = []; mode = null; down(b, q.type, 0, q.x0, q.y0, t); }
    function pair() {
      var a = P[ids[0]], b = P[ids[1]], dx = b.x - a.x, dy = b.y - a.y;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(24, Math.sqrt(dx * dx + dy * dy)), a: Math.atan2(dy, dx) };
    }
    function begin(x, y, t) { cmd('begin', x, y, false); mode = 'paint'; born = t; }
    /* a finished tap by day: Capy, a walk target, or one piece */
    function tap(x, y) {
      if (onCapy) { setWalking(!walking); cmd('tapCapy', walking); }
      else if (walking) { setWalking(false); cmd('walkTo', x, y); }
      else { cmd('begin', x, y, false); cmd('end'); }
    }
    function down(id, type, button, x, y, t) {
      var st = env.state(), mouse = type === 'mouse';
      if (P[id]) up(id, x, y, t); delete palm[id];
      if (mouse && ids.length) return;                              /* one mouse button, or one kind of pointer, at a time */
      P[id] = { x: x, y: y, x0: x, y0: y, t: t, type: type, touch: !mouse }; ids.push(id);
      if (ids.length > 2) return;
      if (ids.length === 2) {                                       /* the second finger */
        var a = P[ids[0]]; rested = !moved(a) && t - a.t > REST;
        if (mode === 'taps' || (rested && (mode === 'pend' || mode === 'orbit'))) { if (mode === 'pend') cmd('hover', null); base = pair(); mode = 'two?'; return; }
        if (mode === 'pend') cmd('hover', null); else if (mode === 'paint') { abort(t, true); cmd('hover', null); }
        base = pair(); mode = st === 'day' || st === 'night' ? 'two' : 'spent'; return;
      }
      x0 = lx = x; y0 = ly = y; gone = 0; onCapy = false;
      if (st === 'replay') { mode = 'skip'; return; }
      if (st !== 'day' && st !== 'night') { mode = 'spent'; return; }
      if (mouse && button === 2) { mode = 'right'; return; }
      if (mouse && button === 1) { mode = 'orbit'; return; }
      if (mouse && button !== 0) { mode = 'spent'; return; }
      if (st === 'night') {
        if (env.sky(x, y)) mode = 'orbit';
        else if (mouse) { cmd('tapNight', x, y); mode = 'steer'; steerT = t; }
        else mode = 'taps';
        return;
      }
      onCapy = !!env.capy(x, y);
      if (!onCapy && env.sky(x, y)) { mode = 'orbit'; return; }
      if (mouse && !onCapy && !walking) { begin(x, y, t); return; }
      mode = 'pend'; if (!onCapy && !walking) cmd('hover', x, y);
    }
    function move(id, x, y, t) {
      var p = P[id], dx, dy, b;
      if (!p) { if (palm[id]) return; if (!ids.length && env.state() === 'day') cmd('hover', x, y); return; }    /* a mouse passing over */
      p.x = x; p.y = y;
      if (ids.length > 1) {
        if (id !== ids[0] && id !== ids[1]) return;
        if (mode === 'two?' && moved(p)) { if (rested && id === ids[1]) { alone(t); move(id, x, y, t); return; } mode = 'two'; base = pair(); return; }
        if (mode !== 'two') return;
        b = pair(); dx = SF.wrapAngle(b.a - base.a);
        orbit(b.x - base.x - dx / KYAW, b.y - base.y);              /* slide or twist turns, up and down tilts */
        if (Math.abs(b.d - base.d) > 0.5) cmd('zoom', base.d / b.d);
        base = b; return;
      }
      dx = x - lx; dy = y - ly; gone = Math.max(gone, Math.sqrt((x - x0) * (x - x0) + (y - y0) * (y - y0)));
      if (mode === 'pend') {
        if (far(x, y, SLOP)) { onCapy = false; setWalking(false); begin(x0, y0, t); cmd('drag', x, y); }
        else if (!onCapy && !walking) cmd('hover', x, y);
      } else if (mode === 'paint') cmd('drag', x, y);
      else if (mode === 'right') { if (far(x, y, CLICK)) { mode = 'orbit'; orbit(dx, dy); } else return; }
      else if (mode === 'orbit') orbit(dx, dy);
      else if (mode === 'taps') { if (far(x, y, SLOP)) { mode = 'steer'; steerT = t; cmd('tapNight', x, y); } else return; }
      else if (mode === 'steer') { if (t - steerT >= STEER_MS && dx * dx + dy * dy >= STEER_PX * STEER_PX) { steerT = t; cmd('tapNight', x, y); } else return; }
      lx = x; ly = y;
    }
    function up(id, x, y, t) {
      var p = P[id]; if (!p) { delete palm[id]; return; }
      if (mode === 'two?' && rested && ids.length === 2 && id === ids[1] && env.state() === 'day') { alone(t); up(id, x, y, t); return; }
      delete P[id]; ids.splice(ids.indexOf(id), 1);
      if (mode === 'two?') { if (env.state() === 'night') cmd('tapNight', x, y); if (!ids.length) mode = null; else if (env.state() === 'day') mode = 'spent'; return; }
      if (ids.length) { mode = 'spent'; return; }
      var m = mode; mode = null;
      if (m === 'pend') { tap(x, y); cmd('hover', null); }
      else if (m === 'paint') { cmd('end'); if (p.touch) cmd('hover', null); }
      else if (m === 'right' && env.state() === 'day') { cmd('begin', x, y, true); cmd('end'); }
      else if (m === 'taps') cmd('tapNight', x, y);
      else if (m === 'skip') cmd('skip');
    }
    return {
      down: function (id, type, button, x, y, t) { down(id, type, button, x, y, t); },
      move: move, up: up,
      /* the system took the finger away */
      cancel: function (id, t) { if (!P[id]) { delete palm[id]; return; } if (mode === 'paint') { abort(t); cmd('hover', null); } else if (mode === 'pend') cmd('hover', null); delete P[id]; ids.splice(ids.indexOf(id), 1); mode = ids.length ? 'spent' : null; },
      leave: function () { if (!ids.length) cmd('hover', null); },
      reset: function (t) { if (mode === 'paint') abort(t); if (mode === 'paint' || mode === 'pend') cmd('hover', null); P = {}; ids = []; mode = null; palm = {}; if (walking) setWalking(false); },
      walk: setWalking,
      get mode() { return mode; }, get count() { return ids.length; }, get walking() { return walking; }
    };
  }

  /* ---------------- keys. env: cmd, state(), paused(), players(), yaw(), pieces() -> [ids], back() -> bool (a card closed) ---------------- */
  var WASD = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };
  var ARROWS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  function Keys(env) {
    var cmd = env.cmd, held = {}, n = 0, sent = [[0, 0], [0, 0]];
    function sum(maps) {
      var x = 0, y = 0;
      maps.forEach(function (m) { for (var c in m) if (held[c]) { x += m[c][0]; y += m[c][1]; } });
      x = SF.clamp(x, -1, 1); y = SF.clamp(y, -1, 1); var l = Math.sqrt(x * x + y * y);
      if (!l) return [0, 0];
      var a = env.yaw(), s = Math.sin(a), c = Math.cos(a); x /= l; y /= l;
      return [x * c - y * s, -x * s - y * c];                       /* right = (cos, -sin), ahead = (-sin, -cos) on (x, z) */
    }
    function tick() {
      var two = env.players() > 1, ok = !env.paused() && (env.state() === 'day' || env.state() === 'night');
      var v = ok ? [sum(two ? [WASD] : [WASD, ARROWS]), two ? sum([ARROWS]) : [0, 0]] : [[0, 0], [0, 0]];
      for (var p = 0; p < 2; p++) if (Math.abs(v[p][0] - sent[p][0]) + Math.abs(v[p][1] - sent[p][1]) > 1e-3) { sent[p] = v[p]; cmd('move', p, v[p][0], v[p][1]); }
    }
    return {
      /* e {code, key, ctrlKey, metaKey, altKey, repeat} -> true when the game used the key */
      down: function (e) {
        var st = env.state(), key = (e.key || '').toLowerCase(), code = e.code || '', night = st === 'night', day = st === 'day', m;
        if (e.ctrlKey || e.metaKey) {
          if (n) { held = {}; n = 0; tick(); }          /* a Mac never reports the key up while Cmd is down */
          if (key === 'z' && !e.shiftKey && !e.altKey && day && !env.paused()) { cmd('undo'); return true; }
          return false;
        }
        if (e.altKey) return false;
        if (key === 'escape' || key === 'p') { if (!e.repeat && !env.back()) cmd('pause', !env.paused()); return true; }
        if (key === 'm') { if (!e.repeat) cmd('mute'); return true; }
        if (env.paused()) return false;
        if (st === 'replay' && (key === ' ' || key === 'enter')) { if (!e.repeat) cmd('skip'); return true; }
        if (!day && !night) return false;
        if (WASD[code] || ARROWS[code]) { if (!held[code]) { held[code] = 1; n++; tick(); } return true; }
        if (code === 'KeyQ' || code === 'KeyE') { if (!e.repeat) cmd('turn', code === 'KeyQ' ? -1 : 1); return true; }
        if (night) {
          if (key === ' ') { if (!e.repeat) cmd('swing', 0); return true; }
          if (key === 'enter') { if (!e.repeat) { if (env.players() > 1) cmd('swing', 1); else cmd('join'); } return true; }
          return false;
        }
        if (key === 'r') { if (!e.repeat) cmd('turnPiece'); return true; }
        if (key === 'pageup' || key === 'pagedown') { cmd('level', key === 'pageup' ? 1 : -1); return true; }
        if ((m = /^(?:Digit|Numpad)([1-9])$/.exec(code))) { m = env.pieces()[m[1] - 1]; if (m && !e.repeat) cmd('select', m); return !!m; }
        return false;
      },
      up: function (e) { if (held[e.code]) { delete held[e.code]; n--; tick(); } },
      tick: tick, reset: function () { held = {}; n = 0; tick(); }, get held() { return n; }
    };
  }
  I.Gestures = Gestures; I.Keys = Keys;

  /* ---------------- the page ---------------- */
  var cv = null, ges = null, keys = null, raf = 0, last = '';
  function game() { return SF.game; }
  function cmd() { var g = game(); if (g && g.cmd) g.cmd.apply(g, arguments); }
  function state() { var g = game(); if (!g || g.paused || g.screen || (SF.ui && SF.ui.modal)) return 'off'; return g.state; }
  function now() { return performance.now(); }
  function when(e) { var t = e.timeStamp, n = now(); return t > 0 && t <= n + 1 && n - t < 5000 ? t : n; }         /* when the finger did it, not when a slow frame got to hear of it */
  function hero() { var S = game() && game().S; return S && S.heroes && S.heroes[0]; }
  function onCapy(x, y) {
    var R = SF.render, h = hero(); if (!h || !R || !R.project) return false;
    if (game().time - game().builtAt < 4) return false;               /* still building: a tap here is for the cell */
    var a = R.project(h.x, h.y, h.z), b = R.project(h.x, h.y + 0.85, h.z); if (!a || !b || a.visible === false) return false;
    var hgt = Math.max(30, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    if (Math.abs(x - cx) > hgt * 0.42 || Math.abs(y - cy) > hgt * 0.56) return false;
    var hit = R.pick(x, y); if (!hit || hit.t == null || !SF.mesh || !SF.mesh.ray || !SR.gl) return true;
    /* something stands in front of him: the tap is for that */
    var yaw = R.cam.yaw, hx = hit.x + 0.5 - h.x, hz = hit.z + 0.5 - h.z; return hit.y < 0 || hx * Math.sin(yaw) + hz * Math.cos(yaw) < 0.75;
  }
  function pump() { raf = 0; if (!keys.held) return; keys.tick(); raf = requestAnimationFrame(pump); }   /* the camera can turn while a key is held */
  I.reset = function () { if (!ges) return; ges.reset(now()); keys.reset(); };
  I.init = function (canvas) {
    if (cv || !canvas) return; cv = canvas;
    ges = Gestures({ cmd: cmd, state: state, capy: onCapy, onWalking: function (b) { I.walking = b; cmd('tapCapy', b); },
      sky: function (x, y) { var R = SF.render; return !(R && R.pick && R.pick(x, y)); } });
    keys = Keys({ cmd: cmd, state: function () { return (game() && game().state) || 'boot'; }, yaw: function () { var R = SF.render; return (R && R.cam && R.cam.yaw) || 0; },
      paused: function () { var g = game(); return !!(g && (g.paused || g.screen)) || !!(SF.ui && SF.ui.modal); },
      players: function () { var S = game() && game().S; return S && S.heroes && S.heroes.length > 1 && game().time - game().sparkAt < 10 ? 2 : 1; },       /* nobody plays Sparkle for 10 s: the arrows are Capy's again, Enter calls her back */
      pieces: function () { var g = game(); return (SF.ui && SF.ui.tray) || (g && g.fs && SF.progress ? SF.progress.unlocked(g.fs) : []); },
      back: function () { return !!(SF.ui && SF.ui.back && SF.ui.back()); } });
    function at(fn) { return function (e) { var r = cv.getBoundingClientRect(); fn(e, e.clientX - r.left, e.clientY - r.top); }; }
    function unlock() { if (SF.audio && SF.audio.unlock) SF.audio.unlock(); }
    cv.addEventListener('pointerdown', at(function (e, x, y) {
      e.preventDefault(); unlock();
      if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
      if (e.pointerType === 'touch') I.touch = true;
      try { cv.setPointerCapture(e.pointerId); } catch (err) { }
      ges.down(e.pointerId, e.pointerType || 'mouse', e.button === 0 && e.ctrlKey ? 2 : e.button, x, y, when(e));
    }));
    cv.addEventListener('pointermove', at(function (e, x, y) { ges.move(e.pointerId, x, y, when(e)); }));
    cv.addEventListener('pointerup', at(function (e, x, y) { ges.up(e.pointerId, x, y, when(e)); }));
    cv.addEventListener('pointercancel', function (e) { ges.cancel(e.pointerId, now()); });
    cv.addEventListener('lostpointercapture', function (e) { setTimeout(function () { ges.cancel(e.pointerId, now()); }, 0); });
    cv.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') ges.leave(); });
    cv.addEventListener('wheel', function (e) {
      e.preventDefault(); if (state() !== 'day' && state() !== 'night') return;
      var d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1) * (e.ctrlKey ? 4 : 1);
      if (d) cmd('zoom', Math.exp(SF.clamp(d, -160, 160) * 0.0016));
    }, { passive: false });
    ['contextmenu', 'dblclick', 'selectstart', 'dragstart'].forEach(function (t) { cv.addEventListener(t, function (e) { e.preventDefault(); }); });
    ['touchstart', 'touchmove', 'gesturestart', 'gesturechange'].forEach(function (t) { cv.addEventListener(t, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    window.addEventListener('keydown', function (e) {
      var el = e.target, inUi = el && el.closest && el.closest('#sf-ui button');
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (inUi && !e.defaultPrevented && /^(Enter| )$/.test(e.key)) return;           /* the focused button takes it */
      if (e.defaultPrevented) return;
      unlock(); if (keys.down(e)) e.preventDefault();
      if (keys.held && !raf) raf = requestAnimationFrame(pump);
    });
    window.addEventListener('keyup', function (e) { keys.up(e); });
    window.addEventListener('blur', I.reset);
    window.addEventListener('resize', function () { ges.reset(now()); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) I.reset(); });
    SF.events.on('state', function (e) { if (e.state !== last) { last = e.state; ges.reset(now()); keys.tick(); } });
    SF.events.on('select', function () { if (ges.walking) ges.walk(false); });
  };
  if (typeof document !== 'undefined') {
    var auto = function () { I.init(document.getElementById('sf-gl')); };
    if (document.readyState === 'complete') auto(); else window.addEventListener('load', auto);
  }
})();
