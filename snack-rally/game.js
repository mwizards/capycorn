/* =====================================================================
 * SNACK RALLY - game.js : main loop, state machine, config, URL hooks.
 * Core file. Loaded last; boots itself when the page has a #sr-stage.
 * =====================================================================
 * STATES  'boot' -> 'menu' -> 'countdown' -> 'race' -> 'results'
 *   (+ game.paused, a flag on top of countdown/race). Every change, and every
 *   pause/unpause, emits SR.events 'state' {state, prev, paused, game}.
 *   'raceSetup' {race, game} after a race is created and attached,
 *   'raceTeardown' {race, game} before it is dropped, 'pause' {paused}.
 *   countdown -> race when the sim says GO; race -> results 2.5 s after the
 *   sim's raceEnd (every human finished). The sim keeps running in results
 *   (karts cruise on autopilot) until restart() or quit().
 *
 * API (SR.game)
 *   start(cfg) -> race    cfg (all optional; missing keys come from the URL,
 *        then defaults): {mode:'quick'|'cup', track, cls, laps, seed,
 *        players: 1|2 | [{racer},{racer}], racer, racer2, demo, give,
 *        countdown, items:[ids], cam:'chase'|'top'|'orbit'}
 *   restart()  same config, new seed unless one was given;  quit() -> menu
 *   pause(bool), togglePause(), warp(seconds) (fast-forward, no rendering)
 *   setCamera(mode), save(key, value), load(key, fallback)
 *   normalize(cfg) -> full config;  simConfig(config) -> SR.sim config
 *   parseParams(search) -> params object (the URL hooks below)
 *   state, paused, race, config, params, views, players, time (real s),
 *   frames, alpha, warping (true during warp: listeners should ignore
 *   events), errors[] (uncaught errors seen), dom {stage, gl, hud, menu,
 *   touch}, hudW/hudH (CSS px), onFrame[] (fn(game, dt) after each frame)
 *   views[i] = {player, kart, rect {x,y,w,h} fractions, px {x,y,w,h} CSS px,
 *        cam (SR.gl camera; cam.project([x,y,z]) -> CSS px)}
 *   players[i] = {player, racerId, kartIdx, kart, view}
 *   tick(dt) runs one frame by hand (tests; works without a DOM).
 *
 * URL TEST HOOKS (snack-rally.html?...)
 *   auto=1 start a race at once; track=<id> racer=<id> racer2=<id>
 *   class=<chill|zippy|turbo> laps=<n> (default: chill 2, else 3) seed=<n> players=1|2 countdown=<s>
 *   demo=1 AI drives the human karts; warp=<s> fast-forward before the first
 *   frame; give=<gadget id> for player 1; items=a,b allowed gadgets;
 *   cam=chase|top|orbit; screen=<name> opens SR.ui.show(name);
 *   quality=0|1|2 fixed render quality; selftest=1 in-browser sanity pass
 *   that drives the real loop with scripted input and writes JSON to
 *   <pre id="sr-selftest">.
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var game = SR.game = SR.game || {};
  var DT = SR.DT, MAX_STEPS = 8;

  game.state = 'boot'; game.paused = false; game.race = null; game.config = null;
  game.views = []; game.players = []; game.params = {}; game.warping = false;
  game.time = 0; game.frames = 0; game.acc = 0; game.alpha = 1; game.errors = [];
  game.hudW = 0; game.hudH = 0; game.dom = null; game.onFrame = [];
  game.inputs = [null, null];

  /* ------------------------------------------------------------ storage */
  var PREFIX = 'snackRally.';
  game.save = function (key, val) { try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { /* private mode / file:// */ } };
  game.load = function (key, fallback) {
    try { var v = localStorage.getItem(PREFIX + key); return v == null ? fallback : JSON.parse(v); } catch (e) { return fallback; }
  };

  /* ------------------------------------------------------------ params + config */
  game.parseParams = function (search) {
    var q = {};
    String(search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('='), k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i)), v = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
      q[k] = v;
    });
    function flag(v) { return v != null && v !== '0' && v !== 'false'; }
    function num(v) { if (v == null || v === '') return null; var n = parseFloat(v); return isFinite(n) ? n : null; }
    return {
      raw: q, auto: flag(q.auto), track: q.track || null, racer: q.racer || null, racer2: q.racer2 || null,
      cls: q['class'] || q.cls || null, laps: num(q.laps), seed: num(q.seed), players: num(q.players),
      demo: flag(q.demo), warp: num(q.warp), give: q.give || null, cam: q.cam || null, screen: q.screen || null,
      selftest: flag(q.selftest), countdown: num(q.countdown), quality: num(q.quality),
      items: q.items != null ? q.items.split(',').filter(Boolean) : null
    };
  };

  game.defaultConfig = function () {
    return { mode: 'quick', track: 'grove', cls: 'chill', laps: 3, players: 1, racer: 'capy', racer2: 'sparkle',
      demo: false, give: null, countdown: 3, items: null, cam: 'chase', seed: null };
  };

  game.normalize = function (cfg) {
    cfg = cfg || {};
    var p = game.params || {}, d = game.defaultConfig(), c = {};
    function pick(key, pkey) {
      if (cfg[key] != null) return cfg[key];
      var pv = p[pkey || key];
      if (pv != null && pv !== false) return pv;
      return d[key];
    }
    c.mode = pick('mode');
    c.track = pick('track');
    if (!SR.tracks.has(c.track)) c.track = SR.tracks.has('grove') ? 'grove' : SR.tracks.ids()[0];
    c.cls = pick('cls');
    if (!SR.classes.has(c.cls)) c.cls = 'chill';
    /* no lap count given (call or URL): the class's own default (chill = 2), else the track's / 3 */
    var lp = cfg.laps != null ? cfg.laps : (p.laps != null && p.laps !== false ? p.laps : null);
    if (lp == null) { var cd = SR.classes.get(c.cls); lp = (cd && cd.laps) || d.laps; }
    c.laps = Math.max(1, Math.round(lp));
    c.countdown = pick('countdown');
    c.demo = !!pick('demo');
    c.give = pick('give');
    c.items = pick('items');
    c.cam = pick('cam');
    c.racers = Array.isArray(cfg.racers) ? cfg.racers.slice() : null;   /* AI grid order (modes.js cup) */
    var seed = cfg.seed != null ? cfg.seed : p.seed;
    c.seedFixed = seed != null;
    c.seed = seed != null ? seed : Math.floor(Math.random() * 1e9);
    var racers;
    if (Array.isArray(cfg.players)) racers = cfg.players.map(function (x) { return typeof x === 'string' ? x : x.racer; });
    else {
      var n = cfg.players != null ? cfg.players : (p.players != null ? p.players : d.players);
      n = n >= 2 ? 2 : 1;
      racers = [pick('racer'), pick('racer2')].slice(0, n);
    }
    var ids = SR.racers.ids();
    racers = racers.slice(0, 2).map(function (r, i) { return SR.racers.has(r) ? r : ids[i % ids.length]; });
    if (racers.length === 2 && racers[0] === racers[1]) racers[1] = ids.filter(function (id) { return id !== racers[0]; })[0];
    c.players = racers.map(function (r) { return { racer: r }; });
    return c;
  };

  game.simConfig = function (c) {
    var sc = { track: c.track, cls: c.cls, laps: c.laps, seed: c.seed, players: c.players.map(function (p) { return { racer: p.racer }; }),
      demo: !!c.demo, countdown: c.countdown };
    if (c.give) sc.give = c.give;
    if (c.items) sc.items = c.items;
    if (c.racers && c.racers.length) sc.racers = c.racers;
    return sc;
  };

  /* ------------------------------------------------------------ state */
  function setState(s) {
    var prev = game.state;
    game.state = s;
    SR.events.emit('state', { type: 'state', state: s, prev: prev, paused: game.paused, game: game });
  }
  game.setState = setState;

  function buildViews(race) {
    var hs = race.humans, views = [];
    hs.forEach(function (k, i) {
      var rect = hs.length > 1 ? { x: i * 0.5, y: 0, w: 0.5, h: 1 } : { x: 0, y: 0, w: 1, h: 1 };
      views.push({ player: k.player, kart: k, rect: rect, px: { x: 0, y: 0, w: 1, h: 1 }, cam: null });
    });
    return views;
  }

  function teardown() {
    var race = game.race;
    if (!race) return;
    SR.events.emit('raceTeardown', { type: 'raceTeardown', race: race, game: game });
    if (SR.render && SR.render.ready) SR.render.setRace(null);
    game.race = null; game.views = []; game.players = [];
    if (SR.input) { SR.input.setOverride(0, null); SR.input.setOverride(1, null); }
  }

  game.start = function (cfg) {
    teardown();
    var c = game.normalize(cfg);
    game.config = c;
    var race;
    try { race = SR.sim.createRace(game.simConfig(c)); } catch (e) {
      reportError('createRace: ' + (e && e.message || e));
      setState('menu');
      return null;
    }
    game.race = race; game.acc = 0; game.alpha = 1; game.doneT = null; game.paused = false;
    if (SR.input) { SR.input.players = race.humans.length >= 2 ? 2 : 1; SR.input.clear(); }
    game.views = buildViews(race);
    game.players = game.views.map(function (v) { return { player: v.player, racerId: v.kart.racerId, kartIdx: v.kart.idx, kart: v.kart, view: v }; });
    if (SR.render && SR.render.ready) {
      SR.render.setRace(race);
      SR.render.setViews(game.views);
      SR.render.camMode = c.cam || 'chase';
    }
    SR.events.emit('raceSetup', { type: 'raceSetup', race: race, game: game });
    setState(race.phase === 'countdown' ? 'countdown' : 'race');
    if (SR.audio && SR.audio.music) { try { SR.audio.music(race.track.def.music || race.track.id, { race: race }); } catch (e2) { reportError('audio.music: ' + e2.message); } }
    if (game.pendingWarp) { var w = game.pendingWarp; game.pendingWarp = 0; game.warp(w); }
    return race;
  };
  game.restart = function () {
    var c = game.config || {};
    var cfg = {};
    for (var k in c) cfg[k] = c[k];
    if (!c.seedFixed) cfg.seed = Math.floor(Math.random() * 1e9);
    return game.start(cfg);
  };
  game.quit = function () {
    teardown();
    game.paused = false;
    setState('menu');
  };
  game.pause = function (on) {
    on = !!on;
    if (!game.race || (game.state !== 'countdown' && game.state !== 'race')) on = false;
    if (on === game.paused) return;
    game.paused = on;
    if (SR.input) SR.input.clear();
    SR.events.emit('pause', { type: 'pause', paused: on, game: game });
    setState(game.state);
  };
  game.togglePause = function () { game.pause(!game.paused); };
  game.setCamera = function (mode) { if (SR.render) SR.render.camMode = mode; if (game.config) game.config.cam = mode; };

  game.warp = function (seconds) {
    var race = game.race;
    if (!race || !(seconds > 0)) return;
    game.warping = true;
    try { SR.sim.run(race, seconds, null); } catch (e) { reportError('warp: ' + e.message); }
    game.acc = 0; game.alpha = 1;
    updateRaceState();                     /* while warping: a finished race goes straight to results */
    game.warping = false;
    if (SR.render && SR.render.snapCameras) SR.render.snapCameras();
  };

  function updateRaceState() {
    var race = game.race;
    if (!race) return;
    if (game.state === 'countdown' && race.phase !== 'countdown') setState('race');
    if (race.phase === 'done' && game.state !== 'results') {
      if (game.doneT == null) game.doneT = game.time;
      if (game.time - game.doneT >= 2.5 || game.warping) setState('results');
    }
  }

  /* ------------------------------------------------------------ errors */
  var errSeen = {};
  function reportError(msg) {
    msg = String(msg);
    game.errors.push(msg);
    if (game.errors.length > 50) game.errors.shift();
    if (!errSeen[msg]) { errSeen[msg] = true; if (typeof console !== 'undefined') console.error('[snack-rally] ' + msg); }
  }
  game.reportError = reportError;

  /* ------------------------------------------------------------ the frame */
  var hudCtx = null, hudDpr = 1;
  function sizeHud() {
    var d = game.dom;
    if (!d || !d.hud) return;
    var w = d.stage.clientWidth || 1, h = d.stage.clientHeight || 1;
    hudDpr = Math.min((typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1, 2);
    var bw = Math.round(w * hudDpr), bh = Math.round(h * hudDpr);
    if (d.hud.width !== bw || d.hud.height !== bh) { d.hud.width = bw; d.hud.height = bh; }
    game.hudW = w; game.hudH = h;
  }

  game.tick = function (dt) {
    game.time += dt; game.frames++;
    var race = game.race;
    try {
      if (race && !game.paused) {
        game.acc += dt;
        if (game.acc >= DT) {
          var inputs = SR.input ? [SR.input.read(0), SR.input.read(1)] : [null, null];
          game.inputs = inputs;
          var n = 0;
          while (game.acc >= DT && n < MAX_STEPS) { SR.sim.step(race, inputs); game.acc -= DT; n++; }
          if (game.acc >= DT) game.acc = DT * 0.99;          /* too far behind: drop time, never spiral */
        }
        game.alpha = Math.min(1, game.acc / DT);
      }
      updateRaceState();
    } catch (e) { reportError('sim: ' + (e && e.stack || e)); }

    for (var i = 0; i < game.views.length; i++) {
      var v = game.views[i], r = v.rect;
      v.px = v.px || {};
      v.px.x = r.x * game.hudW; v.px.y = r.y * game.hudH; v.px.w = r.w * game.hudW; v.px.h = r.h * game.hudH;
    }
    if (SR.render && SR.render.ready) {
      /* menu backdrop: ui.js may set game.backdrop = {race, views, alpha} (a live attract race) */
      var bd = !game.race && game.backdrop && game.backdrop.race ? game.backdrop : null;
      try { SR.render.frame(bd ? bd.race : game.race, bd ? bd.views : game.views, bd ? bd.alpha : game.alpha, game.paused ? 0 : dt, game.time); }
      catch (e) { reportError('render: ' + (e && e.stack || e)); }
    }
    if (hudCtx) {
      sizeHud();
      hudCtx.setTransform(hudDpr, 0, 0, hudDpr, 0, 0);
      hudCtx.clearRect(0, 0, game.hudW, game.hudH);
      if (SR.ui && SR.ui.frame) { try { SR.ui.frame(hudCtx, game, dt); } catch (e) { reportError('ui: ' + (e && e.stack || e)); } }
    }
    if (SR.audio && SR.audio.frame) { try { SR.audio.frame(dt, game); } catch (e) { reportError('audio: ' + e.message); } }
    for (var j = 0; j < game.onFrame.length; j++) {
      try { game.onFrame[j](game, dt); } catch (e) { reportError('onFrame: ' + (e && e.stack || e)); }
    }
  };

  var lastNow = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    var t = now / 1000;
    var dt = lastNow ? Math.min(0.1, Math.max(0, t - lastNow)) : 1 / 60;
    lastNow = t;
    game.tick(dt);
  }

  /* ------------------------------------------------------------ boot */
  function onMenuAction(ev) {
    if (ev.action === 'pause' && (game.state === 'countdown' || game.state === 'race')) game.togglePause();
    else if (ev.action === 'mute' && SR.audio) { SR.audio.setMuted(!SR.audio.muted); game.save('muted', SR.audio.muted); }
  }

  game.boot = function () {
    if (game.booted || typeof document === 'undefined') return;
    var stage = document.getElementById('sr-stage');
    if (!stage) return;
    game.booted = true;
    var params = game.params = game.parseParams(location.search);
    var dom = game.dom = { stage: stage, gl: document.getElementById('sr-gl'), hud: document.getElementById('sr-hud'),
      menu: document.getElementById('sr-menu'), touch: document.getElementById('sr-touch') };
    window.addEventListener('error', function (e) { reportError((e && e.message) || 'error'); });
    window.addEventListener('unhandledrejection', function (e) { reportError('promise: ' + (e && e.reason && e.reason.message || e.reason)); });

    if (params.quality != null && SR.render) SR.render.setQuality(params.quality, false);
    game.glOk = SR.render ? SR.render.init(dom.gl) : false;
    hudCtx = dom.hud ? dom.hud.getContext('2d') : null;
    sizeHud();
    if (SR.input) SR.input.attach(window);
    if (SR.audio) SR.audio.setMuted(!!game.load('muted', false));
    var unlocked = false;
    function unlock() {
      if (unlocked) return;
      unlocked = true;
      try { if (SR.audio) SR.audio.unlock(); } catch (e) { reportError('audio.unlock: ' + e.message); }
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { window.removeEventListener(n, unlock, true); });
    }
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { window.addEventListener(n, unlock, true); });
    SR.events.on('menu', onMenuAction);
    document.addEventListener('visibilitychange', function () { if (document.hidden && game.race) game.pause(true); });
    dom.stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    if (SR.ui && SR.ui.init) { try { SR.ui.init(game); } catch (e) { reportError('ui.init: ' + (e && e.stack || e)); } }
    if (game.glOk && SR.tracks.ids().length) {
      try { SR.render.setTrack(params.track && SR.tracks.has(params.track) ? params.track : (SR.tracks.has('grove') ? 'grove' : SR.tracks.ids()[0])); }
      catch (e) { reportError('setTrack: ' + (e && e.stack || e)); }
    }
    if (params.warp) game.pendingWarp = params.warp;
    if (params.screen) {
      setState('menu');
      if (SR.ui && SR.ui.show) { try { SR.ui.show(params.screen, params); } catch (e) { reportError('ui.show: ' + e.message); } }
    } else if (params.auto || params.selftest) game.start({});
    else setState('menu');
    if (params.selftest) startSelftest();
    requestAnimationFrame(loop);
  };

  /* ------------------------------------------------------------ selftest */
  function follower(kart) {
    var tr = game.race.track, p = tr.pointAt(kart.d + 7 + Math.max(0, kart.vf) * 0.5, 0);
    var diff = SR.angleDiff(kart.heading, SR.headingOf(p.x - kart.x, p.z - kart.z));
    return { steer: SR.clamp(-diff * 2.5, -1, 1), gas: 1 };
  }
  var SCRIPT = [
    { name: 'warm', until: 1.5 }, { name: 'left', until: 2.0, inp: { gas: 1, steer: -0.8 } },
    { name: 'center1', until: 2.6 }, { name: 'right', until: 3.1, inp: { gas: 1, steer: 0.8 } },
    { name: 'center2', until: 3.8 }, { name: 'drift', until: 5.0, inp: { gas: 1, steer: -0.55, drift: true } },
    { name: 'release', until: 5.6 }, { name: 'gadget', until: 6.2 }, { name: 'horn', until: 6.6 }, { name: 'end', until: 1e9 }
  ];
  function startSelftest() {
    var out = document.createElement('pre');
    out.id = 'sr-selftest'; out.style.display = 'none';
    document.body.appendChild(out);
    var T0 = null, k = null, race = null, evs = [], unsub = null, lastH = 0, prevPhase = null, done = false;
    var turn = {}, speedWarm = 0, frames0 = 0, maxDraw = 0, maxSprites = 0, maxTris = 0, demoWas = false, usedT = -1;
    /* a rival bumping the scripted kart mid-drift cancels the drift (real traffic, not a control bug): retry it */
    var shift = 0, lastBonkT = -9, retries = 0, retryNow = false;
    function finish() {
      done = true;
      if (unsub) unsub();
      SR.input.setOverride(0, null);
      race.demo = demoWas;
      var has = function (f) { return evs.some(f); };
      var R = SR.render, G = SR.gl, el = game.time - T0;
      var dbg = G.gl && G.gl.getExtension('WEBGL_debug_renderer_info');
      var val = SR.track.validate(race.track);
      /* the picture is not mirrored: a point to the kart's right is drawn right of it */
      var v0 = game.views[0], orient = false;
      if (v0 && v0.cam && v0.cam.project) {
        var kk = v0.kart, c0 = v0.cam.project([kk.x, kk.y + 1, kk.z]);
        var r0 = v0.cam.project([kk.x + SR.rightX(kk.heading) * 1.5, kk.y + 1, kk.z + SR.rightZ(kk.heading) * 1.5]);
        orient = !!(c0.depth > 0 && r0.depth > 0 && r0.x > c0.x + 10);
      }
      var checks = {
        screenRightIsKartRight: orient,
        webgl: !!game.glOk && G.glError() === 0,
        framesRendered: R.stats.frames > 60,
        drawCallsUnder400: maxDraw > 0 && maxDraw < 400,
        accelerates: speedWarm > 8,
        steerLeftTurnsLeft: (turn.left || 0) > 0.15,
        steerRightTurnsRight: (turn.right || 0) < -0.15,
        driftStarts: has(function (e) { return e.type === 'drift' && e.phase === 'start'; }),
        driftCharges: has(function (e) { return e.type === 'drift' && e.phase === 'stage' && e.stage >= 1; }),
        driftBoost: has(function (e) { return e.type === 'boost' && e.source === 'drift'; }),
        gadgetUsed: has(function (e) { return e.type === 'itemUse'; }),
        gadgetSpawned: has(function (e) { return e.type === 'entitySpawn'; }),
        horn: has(function (e) { return e.type === 'horn'; }),
        hudDrawn: !!(SR.ui && SR.ui.frames > 0),
        registries: SR.racers.ids().length === SR.RACER_IDS.length && SR.RACER_IDS.every(function (id) { return SR.racers.has(id); }) && race.karts.length === SR.GRID_KARTS && SR.tracks.ids().length > 0 && SR.items.ids().length > 0,
        trackValid: val.ok,
        noErrors: game.errors.length === 0
      };
      var ok = true;
      for (var c in checks) if (!checks[c]) ok = false;
      var res = {
        ok: ok, checks: checks, failed: Object.keys(checks).filter(function (c2) { return !checks[c2]; }),
        turn: { left: +(turn.left || 0).toFixed(3), right: +(turn.right || 0).toFixed(3) }, speedAfterWarm: +speedWarm.toFixed(2),
        events: evs.map(function (e) { return e.type + (e.phase ? ':' + e.phase : '') + (e.stage != null ? ':' + e.stage : '') + (e.source ? ':' + e.source : '') + (e.item ? ':' + e.item : ''); }),
        driftRetries: retries, frames: game.frames - frames0, seconds: +el.toFixed(2), fps: +((game.frames - frames0) / Math.max(0.01, el)).toFixed(1),
        maxDrawCalls: maxDraw, maxSprites: maxSprites, maxTriangles: maxTris, quality: R.quality.level,
        size: [G.width, G.height], dpr: G.dpr, renderer: dbg ? G.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a',
        state: game.state, track: race.track.id, trackLength: +race.track.length.toFixed(1), trackWarnings: val.warnings,
        renderWarnings: R.warnings.slice(0, 10), raceWarnings: race.warnings.slice(0, 10), errors: game.errors.slice(0, 10)
      };
      out.textContent = JSON.stringify(res);
      console.log('[selftest] ' + (ok ? 'PASS' : 'FAIL ' + res.failed.join(',')));
    }
    game.onFrame.push(function (g) {
      if (done || !g.race) return;
      if (T0 == null) {
        race = g.race;
        if (race.phase === 'countdown') g.warp(Math.max(0, race.countdown - race.t) + 0.05);
        demoWas = race.demo; race.demo = false;
        k = race.humans[0];
        T0 = g.time; lastH = k.heading; frames0 = g.frames;
        unsub = SR.events.on('*', function (ev, type) {
          if (ev.race !== race) return;
          if (type === 'bonk' && (ev.a === k || ev.b === k)) { lastBonkT = game.time - T0; evs.push({ type: type }); }
          if (ev.kart === k) evs.push({ type: type, phase: ev.phase, stage: ev.stage, source: ev.source, item: ev.item });
          if (ev.kart === k && type === 'drift' && ev.phase === 'cancel' && retries < 3 && game.time - T0 - lastBonkT < 0.8) { retries++; retryNow = true; }
          else if (type === 'entitySpawn' && ev.entity && ev.entity.owner === k.idx) evs.push({ type: type, item: ev.entity.type });
        });
      }
      if (g.race !== race) { out.textContent = JSON.stringify({ ok: false, error: 'race replaced during selftest' }); done = true; return; }
      maxDraw = Math.max(maxDraw, SR.gl.stats.drawCalls); maxSprites = Math.max(maxSprites, SR.gl.stats.sprites);
      maxTris = Math.max(maxTris, SR.gl.stats.triangles);
      if (retryNow) { retryNow = false; shift = g.time - T0 - 3.1; }   /* back to 'center2', then drift again */
      var t = g.time - T0 - shift;
      /* heading change caused by the input applied during the previous frame */
      var dh = SR.angleDiff(lastH, k.heading); lastH = k.heading;
      if (prevPhase) turn[prevPhase] = (turn[prevPhase] || 0) + dh;
      var ph = SCRIPT[0];
      for (var i = 0; i < SCRIPT.length; i++) { if (t < SCRIPT[i].until) { ph = SCRIPT[i]; break; } }
      if (prevPhase === 'warm' && ph.name !== 'warm') speedWarm = k.speed;
      var inp = ph.inp ? ph.inp : follower(k);
      if (ph.name === 'gadget') {
        if (usedT < 0) { SR.sim.giveItem(race, k, 'berry'); usedT = t; }
        inp = follower(k); inp.use = t - usedT > 0.1 && t - usedT < 0.25;
      }
      if (ph.name === 'horn') { inp = follower(k); inp.horn = true; }
      SR.input.setOverride(0, inp);
      prevPhase = ph.name;
      if (ph.name === 'end') finish();
    });
  }
  game.startSelftest = startSelftest;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', game.boot);
    else game.boot();
  }
})();
