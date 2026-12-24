/* input.js: gesture and key logic with a fake game that logs commands. Screen: y < 100 is sky, Capy stands at 500,500. */
'use strict';
module.exports = function (T) {
  T.load('input.js'); var SF = T.SF;
  function rig(state) {
    var r = { log: [], state: state || 'day', paused: false, players: 1, yaw: 0, backs: false };
    function cmd() { r.log.push([].slice.call(arguments)); }
    r.g = SF.input.Gestures({ cmd: cmd, state: function () { return r.state; }, sky: function (x, y) { return y < 100; }, capy: function (x, y) { return Math.abs(x - 500) < 20 && Math.abs(y - 500) < 20; } });
    r.k = SF.input.Keys({ cmd: cmd, state: function () { return r.state; }, paused: function () { return r.paused; }, players: function () { return r.players; }, yaw: function () { return r.yaw; }, pieces: function () { return ['block', 'door', 'roof']; }, back: function () { return r.backs; } });
    r.names = function (all) { var a = r.log.map(function (c) { return c[0]; }).filter(function (n) { return all || n !== 'hover'; }); r.log = []; return a.join(' '); };
    r.sum = function (n, i) { return r.log.reduce(function (s, c) { return s + (c[0] === n ? c[i] : 0); }, 0); };
    r.last = function (n) { return r.log.filter(function (c) { return c[0] === n; }).pop(); };
    r.key = function (code, key, o) { var e = { code: code, key: key || code }; for (var k in o) e[k] = o[k]; return r.k.down(e); };
    return r;
  }

  T.test('mouse: a click places at once and ends on release; moving hovers', function () {
    var r = rig(); r.g.move(1, 200, 300, 0); T.eq(r.log[0].join(), 'hover,200,300'); r.names();
    r.g.down(1, 'mouse', 0, 200, 300, 0); T.eq(r.log[0].join(), 'begin,200,300,false'); r.g.up(1, 200, 300, 60); T.eq(r.names(), 'begin end');
  });
  T.test('mouse: left drag paints, from the sky it orbits', function () {
    var r = rig(); r.g.down(1, 'mouse', 0, 200, 300, 0); r.g.move(1, 230, 300, 20); r.g.move(1, 260, 300, 40); r.g.up(1, 260, 300, 50); T.eq(r.names(), 'begin drag drag end');
    r.g.down(1, 'mouse', 0, 200, 50, 0); r.g.move(1, 300, 50, 20); r.g.move(1, 300, 150, 30); T.ok(r.sum('orbit', 1) < 0 && r.sum('orbit', 2) > 0, 'right = turn, down = tilt up'); r.g.up(1, 300, 150, 50); T.eq(r.names(), 'orbit orbit');
  });
  T.test('mouse: right click under 6 px removes, right drag orbits and never removes', function () {
    var r = rig(); r.g.down(1, 'mouse', 2, 200, 300, 0); r.g.move(1, 204, 300, 10); r.g.up(1, 204, 300, 30); T.eq(r.log[0].join(), 'begin,204,300,true'); T.eq(r.names(), 'begin end');
    r.g.down(1, 'mouse', 2, 200, 300, 0); r.g.move(1, 204, 300, 5); r.g.move(1, 240, 310, 10); T.near(r.sum('orbit', 1), -40 * 0.0065, 1e-9, 'nothing lost to the slop'); r.g.up(1, 200, 300, 30); T.eq(r.names(), 'orbit');
  });
  T.test('touch: a tap shows a ghost, places on release only, then hides the ghost', function () {
    var r = rig(); r.g.down(7, 'touch', 0, 200, 300, 0); T.eq(r.names(true), 'hover'); r.g.move(7, 204, 303, 500); T.eq(r.names(true), 'hover');
    r.g.up(7, 204, 303, 900); T.eq(r.log.map(String).join(' '), 'begin,204,303,false end hover,');
  });
  T.test('touch: one finger paints from where it landed', function () {
    var r = rig(); r.g.down(7, 'touch', 0, 200, 300, 0); r.g.move(7, 206, 300, 16); T.eq(r.names(), ''); r.g.move(7, 214, 300, 32); T.eq(r.log.map(String).join(' '), 'begin,200,300,false drag,214,300'); r.names();
    r.g.move(7, 300, 300, 200); r.g.up(7, 300, 300, 220); T.eq(r.names(), 'drag end');
  });
  T.test('two fingers never place a block: still, moving, late or early', function () {
    [0, 40, 149, 400, 2000].forEach(function (lag) {
      var r = rig(); r.g.down(1, 'touch', 0, 200, 300, 0); r.g.down(2, 'touch', 0, 400, 300, lag); r.g.move(1, 220, 320, lag + 20); r.g.move(2, 420, 320, lag + 30);
      r.g.up(1, 220, 320, lag + 90); r.g.move(2, 600, 500, lag + 100); r.g.up(2, 600, 500, lag + 120); T.ok(!/begin|drag|end/.test(r.names()), 'lag ' + lag);
      r.g.down(3, 'touch', 0, 250, 300, 5000); r.g.up(3, 250, 300, 5050); T.eq(r.names(), 'begin end', 'the next tap works');
    });
  });
  T.test('a thumb that holds the tablet does not stop the other hand: it taps, paints and turns alone', function () {
    [[200, 600], [200, 50]].forEach(function (w) {                 /* on the lawn; on the sky */
      var r = rig(), k; r.g.down(1, 'touch', 0, w[0], w[1], 0); r.names(); for (k = 0; k < 3; k++) { r.g.down(2, 'touch', 0, 600, 300, 400 + k * 500); if (!k) r.g.move(1, w[0] + 3, w[1] + 2, 420); r.g.up(2, 602, 301, 460 + k * 500); T.eq(r.names(), 'begin end', 'tap ' + k); }
      r.g.down(2, 'touch', 0, 600, 300, 3000); r.g.move(2, 640, 300, 3030); r.g.move(1, w[0] + 9, w[1], 3040); r.g.move(2, 700, 300, 3060); r.g.up(2, 700, 300, 3080); T.eq(r.names(), 'begin drag drag end', 'a wall');
      r.g.down(2, 'touch', 0, 600, 50, 4000); r.g.move(2, 660, 50, 4030); r.g.up(2, 660, 50, 4060); T.ok(/^orbit/.test(r.names())); r.g.up(1, w[0], w[1], 5000); T.eq(r.names(), '', 'the thumb itself leaves nothing'); T.eq(r.g.count, 0);
      r.g.down(1, 'touch', 0, 300, 300, 6000); r.g.up(1, 300, 300, 6050); T.eq(r.names(), 'begin end');
    });
    var n = rig('night'); n.g.down(1, 'touch', 0, 200, 50, 0); n.g.down(2, 'touch', 0, 600, 300, 500); n.g.move(2, 660, 300, 540); T.eq(n.names(), 'tapNight', 'at night the other finger leads Capy');
  });
  T.test('a stroke that is young or short when the second finger lands was a pinch: it is taken back; a real one is kept', function () {
    var r = rig(); r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 220, 300, 100); r.g.down(2, 'touch', 0, 400, 300, 240); T.eq(r.names(), 'begin drag cancel'); r.g.reset(300); r.names();
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 220, 300, 100); r.g.down(2, 'touch', 0, 400, 300, 900); T.eq(r.names(), 'begin drag cancel', 'old but short'); r.g.reset(950); r.names();
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 320, 300, 100); r.g.down(2, 'touch', 0, 400, 300, 500); T.eq(r.names(), 'begin drag cancel', 'long but young'); r.g.reset(550); r.names();
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 320, 300, 100); r.g.down(2, 'touch', 0, 400, 300, 600); T.eq(r.names(), 'begin drag end'); r.g.move(1, 100, 300, 300); T.eq(r.names(), 'orbit zoom');
  });
  T.test('pinch zooms by the finger distance, sliding turns, twisting turns with the fingers', function () {
    var r = rig(), i; r.g.down(1, 'touch', 0, 300, 300, 0); r.g.down(2, 'touch', 0, 400, 300, 20); r.names();
    r.g.move(1, 250, 300, 40); r.g.move(2, 450, 300, 41); T.near(r.log.reduce(function (z, c) { return c[0] === 'zoom' ? z * c[1] : z; }, 1), 0.5, 1e-6, 'twice as far apart = half the distance'); T.near(r.sum('orbit', 1), 0, 1e-9); r.names();
    r.g.move(1, 350, 300, 50); r.g.move(2, 550, 300, 51); T.near(r.sum('orbit', 1), -100 * 0.0065, 1e-6); r.names(); r.g.reset(60); r.names();
    r.g.down(1, 'touch', 0, 300, 300, 0); r.g.down(2, 'touch', 0, 500, 300, 20); r.names();
    for (i = 1; i <= 10; i++) { var a = i * 0.05; r.g.move(1, 400 - 100 * Math.cos(a), 300 - 100 * Math.sin(a), 30 + i); r.g.move(2, 400 + 100 * Math.cos(a), 300 + 100 * Math.sin(a), 30 + i); }
    T.near(r.sum('orbit', 1), 0.5, 0.02, 'half a radian of twist');
  });
  T.test('the finger that stays after two does nothing; a new second finger pinches again; a third is ignored', function () {
    var r = rig(); r.g.down(1, 'touch', 0, 300, 300, 0); r.g.down(2, 'touch', 0, 400, 300, 9); r.g.up(2, 400, 300, 30); r.names(); r.g.move(1, 500, 500, 60); T.eq(r.names(true), '');
    r.g.down(3, 'touch', 0, 600, 500, 90); r.g.move(3, 700, 500, 99); T.ok(/zoom/.test(r.names())); r.g.down(4, 'touch', 0, 100, 500, 100); r.g.move(4, 200, 500, 110); T.eq(r.names(true), '');
    r.g.up(4, 1, 1, 120); r.g.up(3, 1, 1, 130); r.g.up(1, 1, 1, 140); T.eq(r.g.count, 0); T.eq(r.names(), '');
  });
  T.test('pointercancel, blur and state changes leave nothing half done', function () {
    var r = rig(); r.g.down(1, 'touch', 0, 200, 300, 0); r.g.cancel(1, 50); T.eq(r.names(), ''); r.g.up(1, 200, 300, 60); T.eq(r.names(), '');
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 260, 300, 30); r.g.cancel(1, 90); T.eq(r.names(), 'begin drag cancel');
    r.g.down(1, 'mouse', 0, 200, 300, 0); r.g.move(1, 260, 300, 300); r.g.reset(400); T.eq(r.names(), 'begin drag end'); r.g.up(1, 260, 300, 500); T.eq(r.names(), '');
  });
  T.test('by day: tap Capy, then the ground, walks once; dragging from Capy still paints', function () {
    var r = rig(); r.g.down(1, 'touch', 0, 500, 500, 0); r.g.up(1, 502, 500, 60); T.eq(r.names(), 'tapCapy'); T.ok(r.g.walking);
    r.g.down(1, 'touch', 0, 200, 300, 100); r.g.up(1, 200, 300, 160); T.eq(r.names(), 'walkTo'); r.g.down(1, 'touch', 0, 200, 300, 300); r.g.up(1, 200, 300, 360); T.eq(r.names(), 'begin end');
    r.g.down(1, 'mouse', 0, 500, 500, 400); r.g.move(1, 560, 500, 420); r.g.up(1, 560, 500, 440); T.eq(r.names(), 'begin drag end'); T.ok(!r.g.walking);
  });
  T.test('night: taps, two children tapping together, leading Capy with a finger, sky orbit', function () {
    var r = rig('night'); r.g.down(1, 'touch', 0, 200, 300, 0); T.eq(r.names(), ''); r.g.up(1, 200, 300, 60); T.eq(r.names(), 'tapNight');
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.down(2, 'touch', 0, 700, 300, 20); r.g.up(2, 700, 300, 80); r.g.up(1, 200, 300, 90); T.eq(r.log.map(String).join(' '), 'tapNight,700,300 tapNight,200,300'); r.names();
    r.g.down(1, 'touch', 0, 200, 300, 0); r.g.down(2, 'touch', 0, 700, 300, 20); r.g.move(1, 260, 300, 40); r.g.move(1, 280, 300, 50); r.g.up(1, 280, 300, 80); r.g.up(2, 700, 300, 90); T.eq(r.names(), 'orbit zoom');
    r.g.down(1, 'touch', 0, 200, 300, 0); for (var t = 10; t <= 1000; t += 10) r.g.move(1, 200 + t / 2, 300, t); r.g.up(1, 700, 300, 1010); var n = r.names().split(' '); T.ok(n.length >= 4 && n.length <= 8 && n.every(function (x) { return x === 'tapNight'; }), 'throttled: ' + n.length);
    r.g.down(1, 'touch', 0, 200, 50, 0); r.g.move(1, 260, 50, 20); r.g.up(1, 260, 50, 30); T.eq(r.names(), 'orbit');
    r.g.down(1, 'mouse', 0, 200, 300, 0); T.eq(r.names(), 'tapNight', 'the mouse acts on the press'); r.g.up(1, 200, 300, 60); T.eq(r.names(), '');
    r.g.down(1, 'mouse', 2, 200, 300, 0); r.g.up(1, 200, 300, 60); T.eq(r.names(), '', 'nothing is removed at night');
  });
  T.test('no building outside day; a tap skips the replay', function () {
    ['choose', 'dusk', 'dawn', 'present', 'off'].forEach(function (s) { var r = rig(s); r.g.down(1, 'touch', 0, 200, 300, 0); r.g.move(1, 300, 300, 20); r.g.up(1, 300, 300, 60); T.eq(r.names(true), '', s); });
    var r = rig('replay'); r.g.down(1, 'touch', 0, 200, 300, 0); r.g.up(1, 200, 300, 60); T.eq(r.names(), 'skip');
  });
  T.test('keys: WASD follows the camera, diagonals are not faster, release stops', function () {
    var r = rig(); r.key('KeyW', 'w'); var m = r.last('move'); T.eq(m[1], 0); T.near(m[2], 0, 1e-9); T.near(m[3], -1, 1e-9, 'camera at +z looks to -z');
    r.key('KeyD', 'd'); m = r.last('move'); T.near(m[2], Math.SQRT1_2, 1e-9); T.near(Math.hypot(m[2], m[3]), 1, 1e-9);
    r.k.up({ code: 'KeyD' }); r.yaw = Math.PI / 2; r.k.tick(); m = r.last('move'); T.near(m[2], -1, 1e-9, 'camera at +x looks to -x'); T.near(m[3], 0, 1e-9);
    r.k.up({ code: 'KeyW' }); m = r.last('move'); T.eq(m[2] === 0 && m[3] === 0, true); r.log = []; r.k.tick(); T.eq(r.log.length, 0, 'sent once');
    r.key('KeyA', 'a'); r.k.reset(); m = r.last('move'); T.ok(m[2] === 0 && m[3] === 0, 'blur stops him');
  });
  T.test('keys: arrows are Capy alone, player two once Sparkle has joined', function () {
    var r = rig('night'); r.key('ArrowUp'); T.eq(r.last('move')[1], 0); r.k.reset(); r.log = []; r.key('Enter'); T.eq(r.names(), 'join'); r.players = 2;
    r.key('ArrowUp'); T.eq(r.last('move')[1], 1); r.log = []; r.key('Enter'); r.key('Space', ' '); T.eq(r.log.map(String).join(' '), 'swing,1 swing,0'); r.log = []; r.key('Space', ' ', { repeat: true }); T.eq(r.log.length, 0);
  });
  T.test('keys: tools, tray, undo, pause; browser shortcuts are left alone', function () {
    var r = rig(); T.ok(r.key('KeyR', 'r')); r.key('KeyQ', 'q'); r.key('KeyE', 'e'); r.key('PageUp'); r.key('PageDown'); r.key('Digit2', '2'); r.key('KeyM', 'm'); r.key('KeyP', 'p');
    T.eq(r.log.map(String).join(' '), 'turnPiece turn,-1 turn,1 level,1 level,-1 select,door mute pause,true'); r.log = [];
    T.ok(!r.key('Digit9', '9')); T.ok(r.key('KeyZ', 'z', { metaKey: true })); T.eq(r.names(), 'undo');
    ['KeyR', 'KeyW', 'KeyP', 'Digit1', 'Equal'].forEach(function (c) { T.ok(!r.key(c, c.slice(-1).toLowerCase(), { metaKey: true }) && !r.key(c, c.slice(-1).toLowerCase(), { ctrlKey: true }), c); }); T.ok(!r.key('ArrowLeft', 'ArrowLeft', { altKey: true })); T.eq(r.log.length, 0);
    r.paused = true; T.ok(!r.key('KeyR', 'r')); T.ok(!r.key('KeyZ', 'z', { ctrlKey: true })); r.key('Escape'); T.eq(r.log.map(String).join(' '), 'pause,false'); r.log = []; r.backs = true; r.key('Escape'); T.eq(r.log.length, 0, 'a card closed instead');
    r = rig('night'); T.ok(!r.key('KeyZ', 'z', { ctrlKey: true })); T.ok(!r.key('KeyR', 'r')); T.eq(r.log.length, 0, 'no building at night');
    r = rig(); r.key('KeyW', 'w'); r.key('KeyZ', 'z', { metaKey: true }); var m = r.last('move'); T.ok(m[2] === 0 && m[3] === 0, 'Cmd drops held keys');
  });
};
