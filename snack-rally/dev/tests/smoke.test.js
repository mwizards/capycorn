/* SNACK RALLY - smoke.test.js : the skeleton's DOM-free parts (render geometry,
 * poses and cameras, input mapping, game config and state machine). Owned by
 * the skeleton; lanes add their own *.test.js files instead of editing this. */
module.exports = function (T) {
  var BROWSER = ['gl.js', 'models.js', 'fx.js', 'render.js', 'audio.js', 'input.js', 'ui.js', 'modes.js', 'scenery.js', 'game.js'];
  function loadAll() { BROWSER.forEach(function (f) { T.load(f); }); return T.SR; }

  T.test('every browser file loads in Node without touching the DOM', function () {
    var SR = loadAll();
    ['gl', 'render', 'audio', 'input', 'ui', 'modes', 'scenery', 'game'].forEach(function (n) { T.ok(SR[n], 'SR.' + n + ' exists'); });
    T.ok(typeof SR.render.frame === 'function' && typeof SR.game.start === 'function' && typeof SR.input.read === 'function', 'core APIs');
    ['unlock', 'sfx', 'music', 'setMuted', 'frame'].forEach(function (f) { T.ok(typeof SR.audio[f] === 'function', 'audio.' + f); });
    T.ok(typeof SR.fx.drawOverlay === 'function', 'fx.drawOverlay');
    T.ok(SR.models.has('kart') && SR.models.has('lunchbox') && SR.models.has('berry'), 'stub models registered');
    ['dust', 'puff', 'spark', 'stars', 'confetti', 'flame'].forEach(function (k) { T.ok(SR.fx.has(k), 'built-in fx ' + k); });
    T.eq(SR.game.state, 'boot', 'game does not boot without a page');
  });

  T.test('track geometry: road, shoulder, curbs, barrier, start line, boost strip', function () {
    var SR = loadAll(), tr = SR.track.get('grove');
    var look = SR.render.look(tr.def), geo = SR.render.trackGeometry(tr, look);
    ['road', 'shoulder', 'curbs', 'barrier', 'startLine', 'arch'].forEach(function (k) {
      T.ok(geo[k] && geo[k].data.length > 0, k + ' has triangles');
    });
    T.ok(geo.boost && geo.boost.data.length > 0, 'grove boost strip drawn');
    T.ok(geo.extent > 50 && isFinite(geo.center[0]), 'extent/centre');
    /* road ribbon spans the full road width at the start line */
    var mesh = geo.road.build({ outline: false }), b = mesh.bounds;
    T.ok(b.max[0] - b.min[0] > 200 && b.max[1] < 0.1, 'road is flat and covers the loop');
    T.ok(look.sky.horizon && look.fog.color && look.palette.roadLine, 'look resolved with defaults');
  });

  T.test('render utilities: clearOfTrack and edgePoint agree with the walls', function () {
    var SR = loadAll(), tr = SR.track.get('grove'), U = SR.render.util;
    var p = U.edgePoint(tr, 100, 1, 6);
    var pr = tr.project(p.x, p.z, -1);
    T.near(Math.abs(pr.lat), pr.wall + 6, 0.6, 'edge point is 6 m beyond the wall');
    T.ok(U.clearOfTrack(tr, p.x, p.z, 3), 'a point 6 m out is clear with margin 3');
    var c = tr.pointAt(100, 0);
    T.ok(!U.clearOfTrack(tr, c.x, c.z, 0), 'the road centre is not clear');
  });

  T.test('kart parts and poses: squash, spin, launch, blink', function () {
    var SR = loadAll(), R = SR.render;
    var parts = R.kartParts('capy');
    T.ok(parts.body && parts.body.tris > 0 && parts.wheels.length === 4 && parts.headAt.length === 3, 'kart parts');
    var race = T.race({ track: 'grove', seed: 2, countdown: 0, players: [{ racer: 'capy' }] });
    var k = race.humans[0];
    SR.sim.run(race, 1, function () { return [{ gas: 1 }]; });
    var p = R.kartPose(k, 1, 1, 1 / 60, {});
    T.ok(Math.abs(SR.angleDiff(p.heading, k.heading)) < 1e-6 && p.sy === 1, 'plain pose');
    SR.sim.applyHit(race, k, { kind: 'squash' });
    for (var i = 0; i < 20; i++) p = R.kartPose(k, 1, 1 + i / 60, 1 / 60);
    T.ok(p.sy < 0.45 && p.sx > 1.3, 'squashed flat: sy ' + p.sy.toFixed(2));
    T.ok(p.flash > 0 || R.kartPose(k, 1, 1.09, 1 / 60).flash > 0, 'invulnerable kart blinks');
    var k2 = race.karts[(k.idx + 1) % 8];
    SR.sim.applyHit(race, k2, { kind: 'spin' });
    SR.sim.step(race, null); SR.sim.step(race, null); SR.sim.step(race, null);
    var p2 = R.kartPose(k2, 1, 2, 1 / 60, {});
    T.ok(Math.abs(p2.yaw - p2.heading) > 0.01, 'spin-out turns the drawn yaw, not the travel heading');
    var k3 = race.karts[(k.idx + 2) % 8];
    SR.sim.applyHit(race, k3, { kind: 'launch' });
    SR.sim.run(race, 0.3);
    var p3 = R.kartPose(k3, 1, 3, 1 / 60, {});
    T.ok(p3.y > 1 && Math.abs(p3.pitch) > 0.5, 'launched kart is high and tumbling');
  });

  T.test('chase camera sits behind and above the kart and looks ahead', function () {
    var SR = loadAll(), R = SR.render;
    var race = T.race({ track: 'grove', seed: 3, countdown: 0, players: [{ racer: 'momo' }] });
    var k = race.humans[0];
    SR.sim.run(race, 2, function (r) { return [T.follower(r, k)]; });
    var cs = R.camState(0); cs.snap = true;
    var pose = R.kartPose(k, 1, 0, 0, {});
    for (var i = 0; i < 30; i++) R.chaseCamera(cs, k, pose, 1 / 60, false);
    var cam = cs.cam, fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    var back = (k.x - cam.pos[0]) * fx + (k.z - cam.pos[2]) * fz;
    var ahead = (cam.target[0] - k.x) * fx + (cam.target[2] - k.z) * fz;
    T.ok(back > 4 && back < 8, 'camera 4-8 m behind: ' + back.toFixed(2));
    T.ok(cam.pos[1] >= 1 && cam.pos[1] < 4.5, 'camera height ' + cam.pos[1].toFixed(2));
    T.ok(ahead > 2, 'looks ahead of the kart');
    T.ok(cam.pos[1] > cam.target[1], 'looks slightly down');
  });

  T.test('particles: bursts spawn, age and die; quality caps them', function () {
    var SR = loadAll(), R = SR.render;
    R.particles.length = 0;
    R.burst('dust', 0, 1, 0);
    R.burst('confetti', 0, 1, 0);
    R.burst('splat', 0, 1, 0);
    T.ok(R.particles.length > 10, 'particles spawned: ' + R.particles.length);
    R.burst('no-such-kind', 0, 0, 0);
    T.ok(R.warnings.some(function (w) { return /no-such-kind/.test(w); }), 'unknown kind is a warning, not a crash');
    R.setQuality(0, false);
    for (var i = 0; i < 200; i++) R.burst('confetti', 0, 1, 0);
    T.ok(R.particles.length <= R.quality.levels[0].particles, 'capped at low quality');
    R.setQuality(2, true);
  });

  T.test('keyboard: one player (arrows and WASD), two players (split bindings), taps, menu keys', function () {
    var SR = loadAll(), I = SR.input;
    I.players = 1; I.clear();
    I.keyDown('KeyA'); T.eq(I.read(0).steer, -1, 'A steers left'); I.keyUp('KeyA');
    I.keyDown('ArrowRight'); I.keyDown('ArrowUp'); var r = I.read(0); T.eq(r.steer, 1, 'right arrow'); T.eq(r.gas, 1, 'up = gas');
    I.keyUp('ArrowRight'); I.keyUp('ArrowUp');
    I.keyDown('ShiftLeft'); T.ok(I.read(0).drift, 'shift drifts'); I.keyUp('ShiftLeft');
    I.keyDown('Space'); I.keyUp('Space');
    T.ok(I.read(0).use, 'a tap shorter than a frame still fires the gadget');
    T.ok(!I.read(0).use, 'and only once');
    I.keyDown('KeyH'); T.ok(I.read(0).horn, 'H honks'); I.keyUp('KeyH');
    T.eq(I.read(1).steer, 0, 'no player 2 in one-player mode');
    I.players = 2; I.clear();
    I.keyDown('KeyD'); I.keyDown('ArrowLeft');
    T.eq(I.read(0).steer, 1, 'P1 D'); T.eq(I.read(1).steer, -1, 'P2 left arrow');
    I.keyUp('KeyD'); I.keyUp('ArrowLeft');
    I.keyDown('KeyF'); T.ok(I.read(0).use && !I.read(1).use, 'F is P1 gadget'); I.keyUp('KeyF');
    I.keyDown('Slash'); T.ok(I.read(1).use, '/ is P2 gadget'); I.keyUp('Slash');
    I.keyDown('Enter'); T.ok(I.read(1).use, 'Enter is P2 gadget'); I.keyUp('Enter');
    I.keyDown('KeyG'); T.ok(I.read(0).drift, 'G is P1 drift'); I.keyUp('KeyG');
    I.keyDown('Period'); T.ok(I.read(1).drift, '. is P2 drift'); I.keyUp('Period');
    I.keyDown('ShiftRight'); T.ok(I.read(1).drift && !I.read(0).drift, 'Right Shift is P2 drift'); I.keyUp('ShiftRight');
    I.keyDown('KeyT'); T.ok(I.read(0).horn, 'T is P1 horn'); I.keyUp('KeyT');
    I.keyDown('KeyL'); T.ok(I.read(1).horn, 'L is P2 horn'); I.keyUp('KeyL');
    var acts = [], off = SR.events.on('menu', function (ev) { acts.push(ev.action); });
    I.keyDown('Escape'); I.keyUp('Escape'); I.keyDown('KeyM'); I.keyUp('KeyM'); I.keyDown('KeyP'); I.keyUp('KeyP');
    off();
    T.eq(acts.join(','), 'back,pause,mute,pause', 'menu actions');
  });

  T.test('input sources merge, touch turns on auto gas, overrides win', function () {
    var SR = loadAll(), I = SR.input;
    I.players = 1; I.clear();
    var touching = false;
    I.addSource({ id: 'touch', touch: true, read: function (p, out) { if (p === 0 && touching) { out.steer = 0.5; return true; } return false; } });
    touching = true;
    var r = I.read(0);
    T.eq(r.steer, 0.5, 'source steer'); T.eq(r.gas, 1, 'auto gas after touch');
    I.keyDown('ArrowDown'); T.eq(I.read(0).gas, 0, 'brake beats auto gas'); I.keyUp('ArrowDown');
    touching = false; I.keyDown('KeyW'); I.read(0); I.keyUp('KeyW');
    T.eq(I.read(0).gas, 0, 'keyboard use turns auto gas back off');
    I.setOverride(0, { steer: -0.3, gas: 1, use: true });
    r = I.read(0); T.ok(r.steer === -0.3 && r.use, 'override');
    I.setOverride(0, null); I.removeSource('touch');
  });

  T.test('game config: URL params, defaults and the sim config', function () {
    var SR = loadAll(), g = SR.game;
    var p = g.parseParams('?auto=1&track=grove&racer=dash&class=turbo&laps=2&seed=9&players=2&demo=1&warp=8&give=berry&cam=top&selftest=1&screen=racers&items=soda,berry');
    T.ok(p.auto && p.demo && p.selftest, 'flags'); T.eq(p.cls, 'turbo'); T.eq(p.laps, 2); T.eq(p.seed, 9); T.eq(p.players, 2);
    T.eq(p.warp, 8); T.eq(p.give, 'berry'); T.eq(p.cam, 'top'); T.eq(p.screen, 'racers'); T.eq(p.items.join(), 'soda,berry');
    g.params = p;
    var c = g.normalize({});
    T.eq(c.cls, 'turbo'); T.eq(c.laps, 2); T.eq(c.players.length, 2); T.eq(c.players[0].racer, 'dash');
    T.ok(c.players[1].racer !== 'dash', 'two humans never share a racer');
    T.ok(c.seedFixed && c.seed === 9, 'seed from URL');
    var sc = g.simConfig(c);
    T.ok(sc.demo && sc.give === 'berry' && sc.items.length === 2 && sc.players.length === 2, 'sim config');
    var c2 = g.normalize({ track: 'nope', cls: 'nope', players: [{ racer: 'nope' }], seed: 3 });
    T.ok(SR.tracks.has(c2.track) && c2.cls === 'chill' && SR.racers.has(c2.players[0].racer), 'bad ids fall back');
    g.params = {};
    /* no lap count given: chill races are 2 laps (about 2 min for a young kid), the faster classes 3 */
    T.eq(g.normalize({ cls: 'chill' }).laps, 2, 'chill defaults to 2 laps');
    T.eq(g.normalize({ cls: 'zippy' }).laps, 3, 'zippy keeps 3 laps');
    T.eq(g.normalize({ cls: 'chill', laps: 3 }).laps, 3, 'an explicit lap count wins');
    g.params = g.parseParams('?class=chill&laps=4'); T.eq(g.normalize({}).laps, 4, 'laps= in the URL wins'); g.params = {};
  });

  T.test('game state machine runs a whole race headlessly: countdown -> race -> results', function () {
    var SR = loadAll(), g = SR.game, states = [];
    var off = SR.events.on('state', function (ev) { states.push(ev.state + (ev.paused ? '(p)' : '')); });
    var setups = 0, offS = SR.events.on('raceSetup', function () { setups++; });
    var race = g.start({ track: 'grove', laps: 1, demo: true, seed: 4, players: 1 });
    T.ok(race && setups === 1 && g.views.length === 1 && g.players[0].kart === race.humans[0], 'race, view and player');
    T.eq(g.state, 'countdown');
    g.pause(true); T.ok(g.paused, 'paused');
    var t0 = race.t; g.tick(0.5); T.eq(race.t, t0, 'no sim while paused');
    g.pause(false);
    for (var i = 0; i < 60 * 120 && g.state !== 'results'; i++) g.tick(1 / 60);
    T.eq(g.state, 'results', 'reached results');
    T.ok(race.results && race.results.length === 8, 'results');
    var r2 = g.restart();
    T.ok(r2 && r2 !== race && g.state === 'countdown', 'restart makes a new race');
    g.warp(4); T.eq(g.state, 'race', 'warp past the countdown');
    g.quit(); T.eq(g.state, 'menu'); T.ok(!g.race, 'quit drops the race');
    off(); offS();
    T.eq(states.join(','), 'countdown,countdown(p),countdown,race,results,countdown,race,menu', 'state events');
  });

  T.test('two humans get two side-by-side views', function () {
    var SR = loadAll(), g = SR.game;
    g.start({ players: 2, seed: 1 });
    T.eq(g.views.length, 2);
    T.ok(g.views[0].rect.x === 0 && g.views[1].rect.x === 0.5 && g.views[0].rect.w === 0.5, 'left / right halves');
    T.eq(SR.input.players, 2, 'input switches to two-player bindings');
    T.ok(g.views[0].kart.player === 0 && g.views[1].kart.player === 1, 'player order');
    g.quit();
  });
};
