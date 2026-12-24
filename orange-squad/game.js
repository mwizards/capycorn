/* =============================================================================
 ORANGE SQUAD — game.js : main loop, screens, config, URL test hooks (core file). Loaded LAST.
 No DOM access at load time (loads in Node for the tests); boots on DOMContentLoaded in a browser.
 ------------------------------------------------------------------------------
 SCREENS  'boot' -> 'menu' -> 'briefing' -> 'play' -> 'cleared' (won: ~3 s of cheering) -> 'results'
                                              'play' -> 'retry' (lost on brave/wild: retry the checkpoint or quit)
                                              endless ends in 'results'. Pause is a flag inside 'play' (G.paused).
 EVENTS (SQ.events, emitted with the live sim state as the 2nd argument, or null in menus)
   'gameScreen' {screen, prev, data}   every screen change (the UI lane drives its menus from this)
   'gamePause'  {paused}               'gameStart' {config}   'gameResult' {result, record {stars, best, newBest}}
   'menuAction' {action, code}         from input.js; game.js handles 'pause' (P/Esc) and 'mute' (M) in play
 LIVE SIM EVENTS  after every sim step of the live game (never warp steps) each event in state.events goes to:
   SQ.fx.handle(ev, state), SQ.audio.onEvent(ev, state), SQ.ui.onEvent(ev, state), SQ.render.onEvent(ev, state),
   then SQ.hooks.run('liveEvent', ev, state). Events emitted by sim.create (missionStart, structureAdd, raidWarning for
   spawn=...) are dispatched once by start() unless warp > 0; events of a manual retry() are dispatched by retry().
 API  SQ.game.start(config)  begin()  restart()  retry()  next()  quit()  pause(bool)  togglePause()
      setScreen(name, data)  step(n) (n live steps now)  advance(dt) -> steps (the fixed-step accumulator)
      configFromParams(params?, settings?) -> config      parseParams(search) -> {key: string}
      missionOrder() -> ids   data {stars{}, best{}, settings{}} (localStorage 'orangeSquad.v1'): save(), settings(patch)
      state (live sim state) config players (human player setups, see input.js setup) screen paused params
      script = fn(state, playerIndex) -> input | null   TEST HOOK: replaces SQ.input.read for human players
      runSelfTest() (URL selftest=1) -> writes JSON into <pre id="sq-selftest">
 CONFIG (SQ.sim config + game fields): {mission, players, heroes, buddy, difficulty, seed, god, demo, autoFire[],
   give, spawn, viewW, viewH, botSkill, warp (s), cam 'follow'|'map', inputs [player setups], auto, screen}
 URL  auto=1 mission= players=1|2 hero= hero2= class=chill|brave|wild (also difficulty=) seed= demo=1 warp=s god=1
      give=<weapon> spawn=<type>:<n>[,..] cam=follow|map screen=<name> selftest=1 buddy=0|1 autofire=0|1 speed=<x>
============================================================================= */
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var G = SQ.game = SQ.game || {};
  var DT = SQ.DT, SAVE_KEY = 'orangeSquad.v1';
  var ORDER = ['picnic', 'grove', 'bridges', 'canyon', 'moonlight', 'king', 'endless'];

  G.SCREENS = ['boot', 'menu', 'briefing', 'play', 'cleared', 'retry', 'results'];
  G.screen = 'boot'; G.paused = false; G.state = null; G.config = null; G.lastConfig = null; G.players = [];
  G.params = {}; G.acc = 0; G.speed = 1; G.maxSteps = 5; G.clearedTime = 3; G.screenT = 0; G.script = null; G.frames = 0;
  G.data = { stars: {}, best: {}, settings: {} };

  function emit(name, payload) { SQ.events.emit(name, payload, G.state); }
  function bool(v) { return v === '1' || v === 'true' || v === 'yes' || v === 'on'; }

  // ---------------------------------------------------------------- params + config
  G.parseParams = function (search) {
    var out = {};
    String(search || '').replace(/^\?/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('='), k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i)), v = i < 0 ? '1' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
      out[k] = v;
    });
    return out;
  };
  G.missionOrder = function () { return ORDER.filter(function (id) { return SQ.missions.has(id); }).concat(SQ.missions.ids().filter(function (id) { return ORDER.indexOf(id) < 0 && !/^t\d+$/.test(id) && !/^core\./.test(id); })); };

  G.configFromParams = function (p, settings) {
    p = p || G.params; settings = settings || G.data.settings || {};
    var players = Math.max(1, Math.min(2, parseInt(p.players || settings.players || 1, 10) || 1));
    var hero = SQ.heroes.has(p.hero) ? p.hero : (settings.hero && SQ.heroes.has(settings.hero) ? settings.hero : 'capy');
    var hero2 = SQ.heroes.has(p.hero2) ? p.hero2 : (hero === 'capy' ? 'sparkle' : 'capy');
    var diff = p['class'] || p.difficulty || settings.difficulty || 'chill';
    if (!SQ.difficulty[diff]) diff = 'chill';
    var mission = SQ.missions.has(p.mission) ? p.mission : (settings.mission && SQ.missions.has(settings.mission) ? settings.mission : (G.missionOrder()[0] || 'picnic'));
    var touch = !!G.touch;
    var afDefault = touch || players === 2;
    var af = p.autofire != null ? bool(p.autofire) : (settings.autoFire != null && settings.autoFire !== 'auto' ? !!settings.autoFire : afDefault);
    var inputs = players === 1
      ? [{ scheme: 'kb', mouse: true, pad: -1, touch: touch, autoFire: af }]
      : [{ scheme: 'kbL', mouse: false, pad: -1, touch: false, autoFire: af }, { scheme: 'kbR', mouse: false, pad: -1, touch: false, autoFire: af }];
    var iso = SQ.iso;
    return {
      mission: mission, players: players, heroes: [hero, hero2], difficulty: diff,
      buddy: players === 1 && (p.buddy != null ? bool(p.buddy) : settings.buddy !== false),
      seed: p.seed != null && p.seed !== '' ? (parseInt(p.seed, 10) >>> 0) : (((Date.now() % 1000000007) >>> 0) || 1),
      demo: bool(p.demo), god: bool(p.god), give: p.give || null, spawn: p.spawn || null,
      autoFire: [af, af], inputs: inputs, warp: +(p.warp || 0) || 0, cam: p.cam === 'map' ? 'map' : 'follow',
      auto: bool(p.auto), screen: p.screen || null,
      viewW: iso && iso.W ? iso.W : 960, viewH: iso && iso.H ? iso.H : 540
    };
  };

  // ---------------------------------------------------------------- save data
  G.load = function () {
    try { var s = typeof localStorage !== 'undefined' && localStorage.getItem(SAVE_KEY); if (s) { var d = JSON.parse(s); G.data.stars = d.stars || {}; G.data.best = d.best || {}; G.data.settings = d.settings || {}; } } catch (e) { /* private mode */ }
    return G.data;
  };
  G.save = function () { try { if (typeof localStorage !== 'undefined') localStorage.setItem(SAVE_KEY, JSON.stringify(G.data)); } catch (e) { /* ignore */ } };
  G.settings = function (patch) { if (patch) { for (var k in patch) G.data.settings[k] = patch[k]; G.save(); } return G.data.settings; };
  G.recordResult = function (state) {
    var r = state.result, id = state.mission.id, rec = { stars: G.data.stars[id] || 0, best: G.data.best[id] || 0, newBest: false };
    if (!r) return rec;
    if (r.win && r.stars > rec.stars) { G.data.stars[id] = r.stars; rec.stars = r.stars; rec.newBest = true; }
    if (state.mission.type === 'endless') { var sc = r.points || 0; if (sc > rec.best) { G.data.best[id] = sc; rec.best = sc; rec.newBest = true; } }
    G.save();
    return rec;
  };

  // ---------------------------------------------------------------- screens
  G.setScreen = function (name, data) {
    var prev = G.screen;
    G.screen = name; G.screenT = 0;
    if (name !== 'play') G.paused = false;
    if (SQ.audio && SQ.audio.onScreen) SQ.audio.onScreen(name, prev);
    emit('gameScreen', { screen: name, prev: prev, data: data || null });
  };
  G.pause = function (on) {
    on = !!on;
    if (G.screen !== 'play' || G.paused === on) return;
    G.paused = on;
    if (SQ.input) SQ.input.reset();
    if (SQ.audio && SQ.audio.onScreen) SQ.audio.onScreen(on ? 'pause' : 'resume', 'play');
    emit('gamePause', { paused: on });
  };
  G.togglePause = function () { G.pause(!G.paused); };

  // ---------------------------------------------------------------- start / flow
  G.start = function (config) {
    config = config || G.configFromParams();
    G.config = config; G.lastConfig = JSON.parse(JSON.stringify(config));
    G.players = (config.inputs || []).slice(0, config.players);
    if (SQ.input) SQ.input.setup(G.players);
    var iso = SQ.iso;
    if (iso && iso.W) { config.viewW = iso.W; config.viewH = iso.H; }
    var state = SQ.sim.create(config);
    G.state = state; G.acc = 0; G.paused = false;
    var created = state.events.slice(); // missionStart, structureAdd, raidWarning (spawn=) ... from sim.create
    var n = Math.round((config.warp || 0) * 60);
    for (var i = 0; i < n && !state.result; i++) G.stepOnce(false);
    if (SQ.render && SQ.render.attach && iso && iso.ctx) { SQ.render.cam = config.cam || 'follow'; SQ.render.attach(state); }
    emit('gameStart', { config: config });
    if (!n) G.dispatch(created, state); // lanes hear the creation events exactly once (never after a warp)
    G.setScreen(config.auto || config.skipBriefing ? 'play' : 'briefing', { mission: state.mission.id });
    if (config.screen) G.setScreen(config.screen, { forced: true });
    return state;
  };
  G.begin = function () { if (G.state && G.screen === 'briefing') G.setScreen('play'); };
  G.restart = function () { if (G.lastConfig) { var c = JSON.parse(JSON.stringify(G.lastConfig)); c.screen = null; c.warp = 0; c.skipBriefing = true; G.start(c); } };
  G.retry = function () {
    if (!G.state) return;
    var k = G.state.events.length;
    if (SQ.sim.retryCheckpoint(G.state, 'retry')) { G.dispatch(G.state.events.slice(k), G.state); G.setScreen('play'); } else G.restart();
  };
  G.next = function () {
    var ids = G.missionOrder(), cur = G.state ? G.state.mission.id : null, i = ids.indexOf(cur);
    var nx = ids[(i + 1) % ids.length] || ids[0];
    var c = JSON.parse(JSON.stringify(G.lastConfig || G.configFromParams()));
    c.mission = nx; c.screen = null; c.warp = 0; c.skipBriefing = false; c.auto = false;
    G.start(c);
  };
  G.quit = function () { G.state = null; G.setScreen('menu'); };

  // ---------------------------------------------------------------- the fixed-step loop
  var ZERO = { mx: 0, my: 0, fire: false, special: false, roll: false };
  var inBuf = [{}, {}];
  G.readInputs = function () {
    var st = G.state, out = [], n = G.config ? G.config.players : 1;
    for (var p = 0; p < n; p++) {
      if (G.script) out[p] = G.script(st, p) || ZERO;
      else out[p] = SQ.input ? SQ.input.read(p, inBuf[p]) : ZERO;
    }
    return out;
  };
  G.stepOnce = function (live) {
    var st = G.state; if (!st) return;
    SQ.sim.step(st, G.readInputs());
    if (live) G.dispatch(st.events, st);
  };
  G.dispatch = function (events, st) {
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (SQ.fx && SQ.fx.handle) SQ.fx.handle(ev, st);
      if (SQ.audio && SQ.audio.onEvent) SQ.audio.onEvent(ev, st);
      if (SQ.ui && SQ.ui.onEvent) SQ.ui.onEvent(ev, st);
      if (SQ.render && SQ.render.onEvent) SQ.render.onEvent(ev, st);
      SQ.hooks.run('liveEvent', ev, st);
    }
  };
  G.step = function (n) { for (var i = 0; i < (n || 1); i++) G.stepOnce(true); };
  G.advance = function (dt) {
    G.acc += Math.max(0, dt);
    var n = 0;
    while (G.acc >= DT - 1e-9 && n < G.maxSteps) { G.stepOnce(true); G.acc -= DT; n++; }
    if (n >= G.maxSteps && G.acc > DT) G.acc = DT * 0.5; // never spiral: drop time we cannot catch up
    return n;
  };
  G.simRunning = function () {
    if (!G.state || G.paused) return false;
    return G.screen === 'play' || G.screen === 'cleared' || (G.screen === 'results' && G.state.result && G.state.result.win);
  };
  // screen transitions that follow the simulation
  G.update = function (dt) {
    G.screenT += dt;
    var st = G.state;
    if (!st) return;
    if (G.screen === 'play' && st.result) {
      var rec = G.recordResult(st);
      emit('gameResult', { result: st.result, record: rec });
      if (st.result.win) G.setScreen('cleared', { result: st.result, record: rec });
      else G.setScreen(st.mission.type === 'endless' ? 'results' : 'retry', { result: st.result, record: rec });
    } else if (G.screen === 'cleared' && G.screenT >= G.clearedTime) {
      G.setScreen('results', { result: st.result, record: { stars: G.data.stars[st.mission.id] || 0 } });
    }
  };

  var last = 0;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    var dt = last ? Math.min(0.1, Math.max(0, (nowMs - last) / 1000)) : 0;
    last = nowMs;
    G.frames++;
    if (SQ.input) SQ.input.poll(dt);
    var run = G.simRunning();
    if (run) G.advance(dt * G.speed);
    G.update(dt);
    var iso = SQ.iso;
    if (G.state && SQ.render) SQ.render.frame(G.state, run ? dt : 0, { cam: G.config && G.config.cam, game: G });
    else if (iso && iso.ctx) { var c = iso.ctx; c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#5f9e48'; c.fillRect(0, 0, iso.canvas.width, iso.canvas.height); }
    if (SQ.audio && SQ.audio.frame) SQ.audio.frame(run ? dt : 0, G.state, G);
    if (SQ.ui && SQ.ui.frame) SQ.ui.frame(dt, G.state, G);
  }

  // ---------------------------------------------------------------- boot
  G.boot = function () {
    if (G.booted) return; G.booted = true;
    G.params = G.parseParams(location.search);
    G.load();
    G.touch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0 && window.matchMedia && matchMedia('(pointer: coarse)').matches);
    if (G.params.speed) G.speed = Math.max(0.1, Math.min(8, +G.params.speed || 1));
    var canvas = document.getElementById('sq-canvas');
    var iso = SQ.iso;
    iso.init(canvas, { background: '#5f9e48' });
    iso.onResize = function (W, H) { if (G.state) SQ.sim.setView(G.state, W, H); };
    iso.art.preload();
    if (SQ.input) SQ.input.attach(canvas);
    var unlock = function () { if (SQ.audio && SQ.audio.unlock) SQ.audio.unlock(); };
    ['pointerdown', 'keydown', 'touchstart'].forEach(function (n) { window.addEventListener(n, unlock, { passive: true }); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) G.pause(true); });
    SQ.events.on('menuAction', function (p) {
      if (p.action === 'mute' && SQ.audio) SQ.audio.toggleMute();
      if (p.action === 'pause' && G.screen === 'play') G.togglePause();
    });
    if (SQ.ui && SQ.ui.init) SQ.ui.init(document.getElementById('sq-ui'), G);
    window.addEventListener('error', function (e) { G.errors = (G.errors || []).concat(String(e.message || e)); });
    if (bool(G.params.selftest)) { setTimeout(G.runSelfTest, 30); }
    else if (bool(G.params.auto)) G.start(G.configFromParams());
    else G.setScreen('menu');
    requestAnimationFrame(frame);
  };

  // ---------------------------------------------------------------- in-browser self test (URL selftest=1)
  G.runSelfTest = function () {
    var out = { ok: true, errors: [], sim: null, script: null, render: null, art: {} };
    try {
      out.sim = SQ.sim.selfTest({ seconds: 12 });
      if (!out.sim.ok) { out.ok = false; out.errors = out.errors.concat(out.sim.errors); }
    } catch (e) { out.ok = false; out.errors.push('sim.selfTest: ' + e); }
    // a scripted input sequence through the REAL loop: circle, fire, roll, special
    var cfg = G.configFromParams();
    cfg.players = 1; cfg.buddy = false; cfg.demo = false; cfg.god = true; cfg.auto = true; cfg.seed = 11; cfg.warp = 0;
    cfg.difficulty = 'chill'; cfg.inputs = [{ scheme: 'kb', mouse: false, pad: -1, touch: false, autoFire: false }]; cfg.autoFire = [false, false];
    var st = G.start(cfg), h = st.heroes[0], t0 = st.t, rec = { path: 0, oct: {}, shots: 0, rolls: 0, specials: 0, specialsBefore: h.specials, steps: 0 };
    var lx = h.x, ly = h.y;
    G.script = function (s, p) {
      var t = s.t - t0;
      if (t < 2.4) { var a = t / 2 * Math.PI * 2; return { mx: Math.cos(a), my: Math.sin(a), fire: false, special: false, roll: false }; }
      if (t < 3.4) return { mx: 0, my: 0, fire: true, special: false, roll: false };
      if (t < 3.5) return { mx: 1, my: 0, fire: false, special: false, roll: true };
      if (t > 3.8 && t < 3.9) return { mx: 0, my: 0, fire: false, special: true, roll: false };
      return null;
    };
    var post = SQ.hooks.add('postStep', function (s) {
      if (s !== G.state || !G.script) return;
      rec.steps++;
      var d = SQ.m.dist(lx, ly, h.x, h.y);
      if (d > 0.01) { rec.path += d; var a = Math.atan2(h.y - ly, h.x - lx); rec.oct[Math.floor((a + Math.PI) / (Math.PI / 4)) % 8] = 1; }
      lx = h.x; ly = h.y;
    });
    var live = SQ.hooks.add('liveEvent', function (ev, s) {
      if (s !== G.state || !G.script) return;
      if (ev.type === 'shoot' && ev.shooter === h) rec.shots++;
      if (ev.type === 'heroRoll' && ev.hero === h) rec.rolls++;
      if (ev.type === 'special' && ev.hero === h) rec.specials++;
    });
    var startWall = Date.now();
    (function wait() {
      if (G.state !== st) { out.ok = false; out.errors.push('state replaced during the scripted run'); return finish(); }
      if (st.t - t0 < 4.3 && Date.now() - startWall < 9000) return setTimeout(wait, 50);
      finish();
    })();
    function finish() {
      G.script = null;
      SQ.hooks.remove('postStep', post); SQ.hooks.remove('liveEvent', live);
      var octs = Object.keys(rec.oct).length;
      out.script = { simSeconds: +(st.t - t0).toFixed(2), wallMs: Date.now() - startWall, steps: rec.steps, path: +rec.path.toFixed(2), directions: octs,
        shots: rec.shots, rolls: rec.rolls, specials: rec.specials, specialsLeft: h.specials, specialsBefore: rec.specialsBefore };
      out.script.ok = rec.path > 3 && octs >= 6 && rec.shots >= 2 && rec.rolls >= 1 && rec.specials >= 1 && h.specials === rec.specialsBefore - 1;
      if (!out.script.ok) { out.ok = false; out.errors.push('scripted input: hero did not respond as expected'); }
      var iso = SQ.iso, ids = Object.keys(iso.art.entries);
      ids.forEach(function (id) { var e = iso.art.get(id); out.art[id] = e ? (e.builtin ? 'builtin' : 'p' + e.priority) + ':' + e.status : 'none'; });
      out.render = { W: iso.W, H: iso.H, pixelScale: iso.pixelScale, sprites: iso.stats.sprites, placeholders: iso.stats.placeholders, items: iso.stats.items, frameMs: iso.stats.ms, renderMs: SQ.render.stats.ms, frames: G.frames };
      if (G.errors && G.errors.length) { out.ok = false; out.errors = out.errors.concat(G.errors); }
      G.selftestResult = out;
      st.heroes[0].ai = true; // keep the scene lively for the screenshot
      var pre = document.getElementById('sq-selftest');
      if (pre) pre.textContent = JSON.stringify(out);
    }
  };

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', G.boot);
    else setTimeout(G.boot, 0);
  }
})();
