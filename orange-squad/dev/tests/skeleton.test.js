/* Orange Squad: the playable skeleton (game.js, input.js, terrain.js, fx.js, render.js, audio.js, ui.js) without a browser.
   Drawing runs against a do-nothing 2D context, so these tests prove the code paths run and stay finite, not how it looks
   (screenshots do that: orange-squad/dev/shot.sh). */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '../..');

// a 2D context that accepts every call: any method returns the same chainable stub
function fakeCtx() {
  var store = {};
  var stub = new Proxy(function () {}, {
    get: function (t, k) {
      if (k in store) return store[k];
      if (k === 'measureText') return function (s) { return { width: String(s).length * 7 }; };
      if (k === 'getImageData' || k === 'createImageData') return function (x, y, w, h) { w = w || 1; h = h || 1; return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; };
      if (k === Symbol.toPrimitive) return function () { return 0; };
      return stub;
    },
    set: function (t, k, v) { store[k] = v; return true; },
    apply: function () { return stub; }
  });
  return stub;
}
function fakeCanvas(w, h) {
  var c = { width: w || 1, height: h || 1, style: {}, getContext: function () { return c._ctx || (c._ctx = fakeCtx()); },
    getBoundingClientRect: function () { return { left: 0, top: 0, width: c.width, height: c.height }; }, addEventListener: function () {} };
  return c;
}

var loaded = false;
function setup(T) {
  if (loaded) return;
  loaded = true;
  globalThis.SQ.artQueue = globalThis.SQ.artQueue || [];
  delete globalThis.SQ.iso;
  ['iso.js', 'terrain.js', 'fx.js', 'render.js', 'input.js', 'audio.js', 'ui.js', 'game.js'].forEach(function (f) {
    var p = path.join(ROOT, f);
    vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
  });
  // re-queue the art files so the fresh iso knows every sheet (they only queue data)
  fs.readdirSync(path.join(ROOT, 'art')).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
    var p = path.join(ROOT, 'art', f); vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
  });
  // iso.init measures the window once; give it a 960x540 one just for that call
  var hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  if (!hadWin) globalThis.window = { innerWidth: 960, innerHeight: 540, devicePixelRatio: 1 };
  try { SQ.iso.init(fakeCanvas(960, 540), { fit: false, layout: false }); } finally { if (!hadWin) delete globalThis.window; }
  SQ.iso.resize(960, 540);
}
// newCanvas in iso needs document.createElement('canvas'); provide it only while a test draws
function withDoc(fn) {
  var had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), old = globalThis.document;
  globalThis.document = { createElement: function () { return fakeCanvas(); } };
  try { return fn(); } finally { if (had) globalThis.document = old; else delete globalThis.document; }
}
function finite(o, what) {
  for (var k in o) if (typeof o[k] === 'number' && !isFinite(o[k])) throw new Error(what + '.' + k + ' is not finite');
}

module.exports = function (T) {
  T.test('skeleton: files load in Node and expose the lane APIs', function () {
    setup(T);
    ['attach', 'frame', 'onEvent', 'icon', 'art', 'edgeArrow'].forEach(function (k) { T.ok(typeof SQ.render[k] === 'function', 'SQ.render.' + k); });
    ['unlock', 'sfx', 'music', 'setMuted', 'toggleMute', 'frame', 'onEvent', 'onScreen'].forEach(function (k) { T.ok(typeof SQ.audio[k] === 'function', 'SQ.audio.' + k); });
    ['init', 'drawHud', 'onEvent', 'frame'].forEach(function (k) { T.ok(typeof SQ.ui[k] === 'function', 'SQ.ui.' + k); });
    ['setup', 'read', 'addSource', 'poll', 'attach', 'reset'].forEach(function (k) { T.ok(typeof SQ.input[k] === 'function', 'SQ.input.' + k); });
    ['start', 'restart', 'retry', 'quit', 'pause', 'advance', 'configFromParams', 'parseParams', 'runSelfTest'].forEach(function (k) { T.ok(typeof SQ.game[k] === 'function', 'SQ.game.' + k); });
    T.ok(typeof SQ.fx.handle === 'function' && SQ.fx.ids().length >= 20, 'fx registry has the basic set: ' + SQ.fx.ids().length);
    T.ok(!SQ.game.booted, 'the game does not boot without a browser');
  });

  T.test('skeleton: URL params become a sim config (all test hooks)', function () {
    setup(T);
    var G = SQ.game;
    var p = G.parseParams('?auto=1&mission=grove&players=2&hero=sparkle&class=brave&seed=5&give=rapid&spawn=cub:3,bruiser:1&warp=12&cam=map&demo=1&god=1');
    var c = G.configFromParams(p, {});
    T.eq(c.mission, 'grove'); T.eq(c.players, 2); T.eq(c.heroes[0], 'sparkle'); T.eq(c.heroes[1], 'capy', 'hero2 defaults to the other hero');
    T.eq(c.difficulty, 'brave'); T.eq(c.seed, 5); T.eq(c.give, 'rapid'); T.eq(c.spawn, 'cub:3,bruiser:1'); T.eq(c.warp, 12); T.eq(c.cam, 'map');
    T.ok(c.demo && c.god && c.auto, 'flags'); T.eq(c.buddy, false, 'no buddy in 2P');
    T.eq(c.inputs.length, 2); T.eq(c.inputs[0].scheme, 'kbL'); T.eq(c.inputs[1].scheme, 'kbR'); T.ok(c.autoFire[0], '2P keyboard defaults to auto-fire');
    var d = G.configFromParams(G.parseParams('mission=nope&class=nope&players=9'), {});
    T.eq(d.mission, G.missionOrder()[0], 'unknown mission falls back'); T.eq(d.difficulty, 'chill'); T.eq(d.players, 2, 'players clamps to 2');
    var e = G.configFromParams(G.parseParams('difficulty=wild&buddy=0'), {});
    T.eq(e.difficulty, 'wild'); T.eq(e.players, 1); T.eq(e.buddy, false); T.eq(e.inputs[0].scheme, 'kb'); T.ok(e.inputs[0].mouse, '1P uses the mouse');
    T.ok(G.missionOrder().indexOf('picnic') >= 0, 'mission order lists picnic');
  });

  T.test('skeleton: keyboard maps to the sim input shape for 1P and 2P', function () {
    setup(T);
    var I = SQ.input;
    I.setup([{ scheme: 'kb', mouse: false }]); I.reset();
    I._key('KeyW', true); I._key('KeyD', true); I._key('Space', true);
    var o = I.read(0); T.eq(o.my, -1); T.eq(o.mx, 1); T.ok(o.fire && !o.roll && !o.special, 'fire only');
    I._key('ShiftLeft', true); I._key('KeyE', true); o = I.read(0); T.ok(o.roll && o.special, 'roll + special');
    I.reset(); o = I.read(0); T.ok(o.mx === 0 && o.my === 0 && !o.fire, 'reset clears keys');
    I.setup([{ scheme: 'kbL' }, { scheme: 'kbR', autoFire: true }]);
    I._key('KeyA', true); I._key('ArrowDown', true); I._key('Slash', true); I._key('KeyH', true);
    var a = I.read(0), b = I.read(1);
    T.eq(a.mx, -1); T.eq(a.my, 0); T.ok(a.roll && !a.fire, 'P1 roll on H'); T.eq(b.my, 1); T.eq(b.mx, 0); T.ok(b.fire && b.autoFire, 'P2 fire on / with auto-fire');
    var seen = []; var fn = SQ.events.on('menuAction', function (p) { seen.push(p.action); });
    I._key('Escape', true); I._key('Escape', false);
    SQ.events.off('menuAction', fn);
    T.ok(seen.indexOf('back') >= 0 && seen.indexOf('pause') >= 0, 'Escape = back + pause: ' + seen);
    I.addSource('testpad', { read: function (p, out) { if (p !== 0) return false; out.mx = 0.5; out.my = 0.9; out.special = true; out.aimSX = 1; out.aimSY = 0; return true; } });
    I.reset(); var s = I.read(0); delete I.sources.testpad;
    T.near(s.my, 0.9, 1e-9, 'a source with more movement wins'); T.ok(s.special && s.aimSX === 1, 'source buttons OR-ed, aim passes through');
    I.reset(); I.setup([{ scheme: 'kb', mouse: true }]);
  });

  T.test('skeleton: the fixed-step accumulator runs whole 1/60 steps and never spirals', function () {
    setup(T);
    var G = SQ.game;
    withDoc(function () {
      G.script = function () { return null; };
      G.start(Object.assign(G.configFromParams(G.parseParams('mission=picnic&seed=2&auto=1'), {}), { warp: 0 }));
      T.eq(G.screen, 'play', 'auto=1 skips the briefing');
      var t0 = G.state.t;
      T.eq(G.advance(1 / 60), 1); T.eq(G.advance(0.5 / 60), 0); T.eq(G.advance(0.5 / 60), 1);
      T.eq(G.advance(1), G.maxSteps, 'a long frame is capped');
      T.ok(G.acc < 1 / 60, 'leftover time is dropped, not stored: ' + G.acc);
      T.near(G.state.t - t0, (2 + G.maxSteps) / 60, 1e-6, 'sim time advanced by the steps taken');
      G.script = null;
    });
  });

  T.test('skeleton: screens follow the sim (play -> cleared -> results, play -> retry) and emit gameScreen', function () {
    setup(T);
    var G = SQ.game, seen = [];
    var fn = SQ.events.on('gameScreen', function (p) { seen.push(p.screen); });
    withDoc(function () {
      G.start(Object.assign(G.configFromParams(G.parseParams('mission=picnic&seed=4'), {}), { warp: 0 }));
      T.eq(G.screen, 'briefing'); G.begin(); T.eq(G.screen, 'play');
      G.pause(true); T.ok(G.paused && !G.simRunning(), 'paused'); G.pause(false);
      G.state.result = { win: true, stars: 2 }; G.update(0.016); T.eq(G.screen, 'cleared');
      G.update(G.clearedTime + 0.1); T.eq(G.screen, 'results');
      G.restart(); T.eq(G.screen, 'play', 'restart skips the briefing');
      G.state.result = { win: false, stars: 0 }; G.update(0.016); T.eq(G.screen, 'retry');
      G.quit(); T.eq(G.screen, 'menu'); T.eq(G.state, null);
    });
    SQ.events.off('gameScreen', fn);
    ['briefing', 'play', 'cleared', 'results', 'retry', 'menu'].forEach(function (s) { T.ok(seen.indexOf(s) >= 0, 'gameScreen ' + s + ' in ' + seen); });
  });

  T.test('skeleton: terrain grid covers every map tile and scatter is deterministic', function () {
    setup(T);
    ['picnic', 'grove'].forEach(function (id) {
      if (!SQ.missions.has(id)) return;
      var st = SQ.sim.create({ mission: id, seed: 1 }), g = SQ.terrain.grid(st.map), styles = SQ.terrain.stylesFor(st.map);
      T.eq(g.w, st.map.w); T.eq(g.h, st.map.h);
      for (var j = 0; j < g.h; j++) for (var i = 0; i < g.w; i++) { var k = g.get(i, j); T.ok(typeof k === 'string' && k.length, id + ' tile ' + i + ',' + j); }
      T.ok(styles && typeof styles === 'object', 'styles');
      var a = SQ.terrain.scatter(st.map), b = SQ.terrain.scatter(st.map);
      T.ok(a.length > 10, id + ' scatter places decor outside the map: ' + a.length); T.eq(JSON.stringify(a), JSON.stringify(b), 'deterministic');
      a.forEach(function (p) { T.ok(p.x < 0 || p.y < 0 || p.x > st.map.w || p.y > st.map.h, 'decor stays off the playfield'); });
    });
  });

  T.test('skeleton: render + fx + HUD draw real picnic and grove states for 20 s without a throw', function () {
    setup(T);
    var fxCount = 0;
    withDoc(function () {
      ['picnic', 'grove'].forEach(function (id) {
        if (!SQ.missions.has(id)) return;
        var st = SQ.sim.create({ mission: id, seed: 7, players: 2, demo: true, spawn: 'cub:4', give: 'rapid', viewW: SQ.iso.W, viewH: SQ.iso.H });
        SQ.render.cam = 'follow';
        for (var n = 0; n < 60 * 20; n++) {
          SQ.sim.step(st, []);
          for (var e = 0; e < st.events.length; e++) { SQ.fx.handle(st.events[e], st); SQ.audio.onEvent(st.events[e], st); SQ.ui.onEvent(st.events[e], st); fxCount++; }
          if (n % 20 === 0) { var s = SQ.render.frame(st, 20 / 60, {}); T.ok(s.submitted > 0, 'submitted sprites'); finite(SQ.iso.cam, 'iso.cam'); }
        }
        SQ.render.frame(st, 0, { cam: 'map' }); finite(SQ.iso.cam, 'map cam');
        T.ok(SQ.iso.cam.zoom < st.cam.zoom, id + ' map view zooms out: ' + SQ.iso.cam.zoom.toFixed(2));
        SQ.render.cam = 'follow';
      });
    });
    T.ok(fxCount > 50, 'fx saw live events: ' + fxCount);
  });

  T.test('skeleton: lanes hear creation events once (not after a warp) and the events of a manual retry', function () {
    setup(T);
    var G = SQ.game, seen = [];
    var fn = SQ.hooks.add('liveEvent', function (ev) { seen.push(ev.type); });
    try {
      withDoc(function () {
        G.start(Object.assign(G.configFromParams(G.parseParams('mission=picnic&seed=4&auto=1&spawn=cub:2'), {}), { warp: 0 }));
        T.ok(seen.indexOf('missionStart') >= 0 && seen.indexOf('raidWarning') >= 0, 'missionStart + spawn= raidWarning dispatched: ' + seen.filter(function (x, i) { return seen.indexOf(x) === i; }));
        seen.length = 0;
        G.start(Object.assign(G.configFromParams(G.parseParams('mission=picnic&seed=4&auto=1'), {}), { warp: 3 }));
        T.ok(seen.indexOf('missionStart') < 0, 'not after a warp');
        G.state.result = { win: false }; G.state.mission.phase = 'lost';
        seen.length = 0; G.retry();
        T.ok(seen.indexOf('retry') >= 0, 'manual retry dispatched its events: ' + seen);
        T.eq(G.screen, 'play');
        G.quit();
      });
    } finally { SQ.hooks.remove('liveEvent', fn); }
  });

  T.test('skeleton: lane draw hooks are called (drawEnemy[*]/[type], drawProjectile, drawPickup, drawFriend, drawStructure, renderWorld)', function () {
    setup(T);
    var R = SQ.render, called = {};
    function mark(k) { return function () { called[k] = (called[k] || 0) + 1; }; }
    R.drawEnemy['*'] = mark('enemy*'); R.drawEnemy.cub = mark('enemy.cub'); R.drawProjectile['gate.crown'] = mark('proj');
    R.drawPickup.heart = mark('pickup'); R.drawFriend.momo = mark('friend'); R.drawStructure.hideout = mark('hideout');
    var rw = SQ.hooks.add('renderWorld', mark('renderWorld')), rs = SQ.hooks.add('renderScreen', mark('renderScreen'));
    try {
      withDoc(function () {
        var st = SQ.sim.create({ mission: 'picnic', seed: 3, players: 1, viewW: SQ.iso.W, viewH: SQ.iso.H });
        var h = st.heroes[0];
        SQ.sim.spawnEnemy(st, 'cub', h.x + 2, h.y, {});
        SQ.sim.spawnProjectile(st, { team: 'enemy', behave: 'gate.crown', art: 'enemy.king', anim: 'idle', x: h.x + 1, y: h.y, angle: 0, speed: 1, life: 5 });
        SQ.sim.spawnPickup(st, 'heart', h.x + 1, h.y + 1, { life: null });
        SQ.sim.addFriend(st, 'momo', h.x - 1, h.y, 0);
        var den = st.structures.filter(function (s) { return s.type === 'hideout'; })[0];
        if (den) { h.x = den.x + 1.5; h.y = den.y; }
        SQ.sim.shockwave(st, { x: h.x + 3, y: h.y, r0: 0.5, r1: 4, speed: 3 });
        SQ.sim.step(st, []);
        var s = R.frame(st, 1 / 60, {});
        T.ok(s.submitted > 0, 'drew');
      });
      ['enemy*', 'enemy.cub', 'proj', 'pickup', 'friend', 'hideout', 'renderWorld', 'renderScreen'].forEach(function (k) { T.ok(called[k] > 0, k + ' hook called'); });
    } finally {
      delete R.drawEnemy['*']; delete R.drawEnemy.cub; delete R.drawProjectile['gate.crown']; delete R.drawPickup.heart; delete R.drawFriend.momo; delete R.drawStructure.hideout;
      SQ.hooks.remove('renderWorld', rw); SQ.hooks.remove('renderScreen', rs);
    }
  });
};
