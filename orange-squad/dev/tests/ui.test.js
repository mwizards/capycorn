/* Orange Squad: the UI lane (input.js gamepads, touch and join hooks; ui.js pure helpers and the canvas HUD) in Node.
   Drawing runs against a do-nothing 2D context: these tests prove the code paths run, stay finite and place things
   where they must; screenshots (orange-squad/dev/shot.sh) prove how it looks. */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var ROOT = path.resolve(__dirname, '../..');

function fakeCtx(log) {
  var store = {};
  var stub = new Proxy(function () {}, {
    get: function (t, k) {
      if (k in store) return store[k];
      if (k === 'measureText') return function (s) { return { width: String(s).length * 7 }; };
      if (k === Symbol.toPrimitive) return function () { return 0; };
      if (log && (k === 'arc' || k === 'translate' || k === 'fillText' || k === 'drawImage')) return function () { log.push([k].concat([].slice.call(arguments))); return stub; };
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
var ready = false;
function setup() {
  if (ready) return;
  ready = true;
  if (SQ.iso && SQ.iso.ctx && SQ.render && SQ.render.frame && SQ.ui && SQ.ui.drawHud && SQ.input && SQ.input.touchLayout && SQ.game) return; // the skeleton test set it up
  SQ.artQueue = SQ.artQueue || [];
  delete SQ.iso;
  ['iso.js', 'terrain.js', 'fx.js', 'render.js', 'input.js', 'audio.js', 'ui.js', 'game.js'].forEach(function (f) {
    var p = path.join(ROOT, f); vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
  });
  fs.readdirSync(path.join(ROOT, 'art')).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
    var p = path.join(ROOT, 'art', f); vm.runInThisContext(fs.readFileSync(p, 'utf8'), { filename: p });
  });
  var hadWin = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  if (!hadWin) globalThis.window = { innerWidth: 960, innerHeight: 540, devicePixelRatio: 1 };
  try { SQ.iso.init(fakeCanvas(960, 540), { fit: false, layout: false }); } finally { if (!hadWin) delete globalThis.window; }
  SQ.iso.resize(960, 540);
}
function pad(index, o) {
  o = o || {};
  var b = []; for (var i = 0; i < 17; i++) b.push({ pressed: false, value: 0 });
  (o.buttons || []).forEach(function (n) { b[n] = { pressed: true, value: 1 }; });
  return { index: index, id: 'test pad ' + index, connected: true, axes: o.axes || [0, 0, 0, 0], buttons: b };
}
function finite(o, what) { for (var k in o) if (typeof o[k] === 'number' && !isFinite(o[k])) throw new Error(what + '.' + k + ' is not finite'); }

module.exports = function (T) {
  T.test('ui input: keyboard halves, pads and touch report their first press (press-to-join)', function () {
    setup();
    var I = SQ.input, got = [], old = I.onPress;
    I.onPress = function (d) { got.push(d); };
    try {
      I.reset();
      T.eq(I.deviceForCode('KeyF'), 'kbL'); T.eq(I.deviceForCode('KeyW'), 'kbL'); T.eq(I.deviceForCode('Slash'), 'kbR');
      T.eq(I.deviceForCode('ArrowUp'), 'kbR'); T.eq(I.deviceForCode('Space'), 'kb'); T.eq(I.deviceForCode('KeyQ'), null);
      I._key('KeyG', true); I._key('KeyG', true); I._key('KeyG', false); I._key('Period', true); I._key('Period', false);
      T.eq(got.join(','), 'kbL,kbR', 'a held key reports once: ' + got);
      I._pads([pad(3, { buttons: [0] })]); I.poll(1 / 60);
      T.ok(got.indexOf('pad3') >= 0, 'pad press reported by gamepad.index: ' + got);
      I._pads([]); I.poll(1 / 60);
      I.touch.enabled = false; I._touch(1, 'down', 100, 100); I._touch(1, 'up');
      T.ok(got.indexOf('touch') >= 0 && I.touch.seen, 'touch press reported and remembered');
    } finally { I.onPress = old; I._pads(null); I.touch.seen = false; I.reset(); }
  });

  T.test('ui input: gamepads drive the sim input (twin-stick aim, buttons, dead zone, 1P any pad, 2P own pad)', function () {
    setup();
    var I = SQ.input;
    try {
      I.reset();
      I.setup([{ scheme: 'kb', mouse: false, pad: -1, autoFire: false }]);
      I._pads([pad(0, { axes: [0.1, -0.1, 0, 0] })]); I.poll(1 / 60);
      var o = I.read(0); T.ok(o.mx === 0 && o.my === 0, 'inside the dead zone: ' + o.mx + ',' + o.my);
      I._pads([pad(1, { axes: [1, 0, 0, -1], buttons: [2, 5] })]); I.poll(1 / 60);
      o = I.read(0);
      T.near(o.mx, 1, 1e-6, 'left stick moves (any pad drives a lone player)'); T.near(o.my, 0, 1e-6);
      T.ok(o.aimSX != null && Math.abs(o.aimSY + 1) < 1e-6, 'right stick aims up the screen: ' + o.aimSX + ',' + o.aimSY);
      T.ok(o.fire, 'a pushed right stick fires'); T.ok(o.special, 'X = special'); T.ok(o.roll, 'RB = roll');
      I._pads([pad(0, { buttons: [13, 0] })]); I.poll(1 / 60);
      o = I.read(0); T.near(o.my, 1, 1e-6, 'd-pad moves when the stick is idle'); T.ok(o.fire && !o.aimSX, 'A fires with smart aim (no manual aim)');
      // two players: each pad drives only its own player
      I.setup([{ scheme: 'kbL', pad: -1 }, { scheme: null, pad: 1 }]);
      I._pads([pad(0, { axes: [-1, 0, 0, 0] }), pad(1, { axes: [0, 1, 0, 0], buttons: [1] })]); I.poll(1 / 60);
      var a = I.read(0), b = I.read(1);
      T.ok(a.mx === 0 && !a.special, 'pad 0 is nobody\'s in this 2P setup');
      T.near(b.my, 1, 1e-6, 'pad 1 moves P2'); T.ok(b.special, 'B = special');
    } finally { I._pads(null); I.poll(0); I.reset(); I.setup([{ scheme: 'kb', mouse: true, pad: -1 }]); }
  });

  T.test('ui input: pads navigate menus (A ok, B back, Start pause, d-pad with repeat)', function () {
    setup();
    var I = SQ.input, seen = [];
    var fn = SQ.events.on('menuAction', function (p) { seen.push(p.action); });
    try {
      I._pads([pad(0)]); I.poll(0.016);
      I._pads([pad(0, { buttons: [0] })]); I.poll(0.016);
      I._pads([pad(0, { buttons: [1, 9] })]); I.poll(0.016);
      T.ok(seen.indexOf('ok') >= 0 && seen.indexOf('back') >= 0 && seen.indexOf('pause') >= 0, 'buttons: ' + seen);
      seen.length = 0;
      for (var i = 0; i < 60; i++) { I._pads([pad(0, { buttons: [15] })]); I.poll(1 / 60); }
      var rights = seen.filter(function (x) { return x === 'right'; }).length;
      T.ok(rights >= 3 && rights <= 6, 'holding right repeats a few times a second, not every frame: ' + rights);
    } finally { SQ.events.off('menuAction', fn); I._pads(null); I.poll(0); I.reset(); }
  });

  T.test('ui input: true multi-touch (floating stick + fire + special + roll + pause at once), clear of the HUD', function () {
    setup();
    var I = SQ.input, W = 1169, H = 540, L = I.touchLayout(W, H), seen = [];
    // every thumb control is on screen and clear of the hearts (top-left) and the top HUD band
    ['fire', 'special', 'roll', 'pause'].forEach(function (k) {
      var b = L[k]; T.ok(b.x - b.r >= 0 && b.x + b.r <= W && b.y - b.r >= 0 && b.y + b.r <= H, k + ' on screen');
      if (k !== 'pause') T.ok(b.y - b.r > 150, k + ' below the HUD band');
    });
    T.ok(L.fire.r * 2 >= 120, 'fire is a big thumb button: ' + L.fire.r * 2 + ' logical px');
    T.ok(L.stickHome.y - L.stickR > 150 && L.stickHome.x - L.stickR >= 0, 'stick home clear of the hearts');
    var fn = SQ.events.on('menuAction', function (p) { seen.push(p.action); });
    var oldW = SQ.iso.W; SQ.iso.W = W;
    try {
      I.reset(); I.setup([{ scheme: 'kb', mouse: true, pad: -1, touch: true }]);
      I.touch.enabled = false;
      T.ok(!I._touch(1, 'down', 120, 420), 'ignored while not playing (menus use the DOM)');
      I._touch(1, 'up');
      I.touch.enabled = true;
      I._touch(1, 'down', 120, 420); I._touch(1, 'move', 220, 420); // dragged past the rim: the base follows
      I._touch(2, 'down', L.fire.x, L.fire.y);
      I._touch(3, 'down', L.special.x, L.special.y);
      var o = I.read(0);
      T.near(o.mx, 1, 1e-6, 'stick right'); T.ok(Math.abs(o.my) < 1e-6, 'no drift'); T.ok(o.fire && o.special && !o.roll, 'fire + special together');
      T.ok(I.touch.stick.ox > 120, 'the stick base followed the thumb');
      I._touch(4, 'down', L.roll.x, L.roll.y); T.ok(I.read(0).roll, 'roll');
      I._touch(2, 'up'); I._touch(3, 'up'); I._touch(4, 'up');
      o = I.read(0); T.ok(!o.fire && !o.special && !o.roll && o.mx > 0.9, 'buttons release, stick still held');
      I._touch(5, 'down', W - 300, 300); T.ok(I.read(0).fire, 'anywhere on the right half fires'); I._touch(5, 'up');
      I._touch(6, 'down', L.pause.x, L.pause.y); I._touch(6, 'up');
      T.ok(seen.indexOf('pause') >= 0, 'pause button sends pause');
      I._touch(1, 'up'); o = I.read(0); T.ok(o.mx === 0 && o.my === 0, 'stick released');
      // two players: touch drives only the player with touch:true
      I.setup([{ scheme: 'kbL' }, { scheme: null, touch: true }]);
      I._touch(8, 'down', 120, 420); I._touch(8, 'move', 120, 340);
      T.ok(I.read(0).my === 0 && I.read(1).my < -0.9, 'touch drives P2 only');
      I._touch(8, 'up');
    } finally { SQ.events.off('menuAction', fn); SQ.iso.W = oldW; I.touch.enabled = false; I.touch.seen = false; I.reset(); I.setup([{ scheme: 'kb', mouse: true, pad: -1 }]); }
  });

  T.test('ui: unlocks follow the trail (next stop opens on a win; the arena after the first win)', function () {
    setup();
    var U = SQ.ui, un = U.unlocked({}, {});
    T.ok(un.picnic && !un.grove && !un.endless && !un.king, 'a fresh save opens only the first stop');
    un = U.unlocked({ picnic: 1 }, {}); T.ok(un.grove && un.endless && !un.bridges, 'one star opens the next stop and the arena');
    un = U.unlocked({ picnic: 3, grove: 2, bridges: 1 }, {}); T.ok(un.canyon && !un.moonlight, 'chain');
    un = U.unlocked({}, { unlocked: ['canyon'] }); T.ok(un.canyon, 'saved unlocks count');
    un = U.unlocked({}, { unlockAll: true }); T.eq(Object.keys(un).length, 7, 'unlock=1 opens all seven');
  });

  T.test('ui: device assignment builds input setups for any mix of keyboard halves, pads and touch', function () {
    setup();
    var U = SQ.ui;
    var one = U.inputsFor(1, [], {}, false);
    T.eq(one.length, 1); T.eq(one[0].scheme, 'kb'); T.ok(one[0].mouse && one[0].touch && one[0].pad === 'any', '1P takes every device'); T.eq(one[0].autoFire, false, 'auto-fire off on keyboard');
    T.eq(U.inputsFor(1, [], {}, true)[0].autoFire, true, 'auto-fire on by default for touch');
    T.eq(U.inputsFor(1, [], { autoFire: false }, true)[0].autoFire, false, 'the player\'s own choice wins');
    var d = U.inputsFor(2, [null, null], {}, false);
    T.eq(d[0].scheme, 'kbL'); T.eq(d[1].scheme, 'kbR'); T.ok(d[0].autoFire && d[1].autoFire, 'two on one keyboard: auto-fire on');
    var m = U.inputsFor(2, ['pad0', 'kb'], {}, false);
    T.eq(m[0].pad, 0); T.eq(m[0].scheme, null); T.eq(m[0].autoFire, false, 'a pad player aims with the stick');
    T.eq(m[1].scheme, 'kbL', 'a plain keyboard press takes the free left half');
    var p2 = U.inputsFor(2, ['kbR', null], {}, false); T.eq(p2[0].scheme, 'kbR'); T.eq(p2[1].scheme, 'kbL', 'empty slot gets the other half');
    var t = U.inputsFor(2, ['touch', 'pad1'], {}, false); T.ok(t[0].touch && t[0].autoFire && t[1].pad === 1, 'touch + pad');
    // those setups really drive the inputs
    var I = SQ.input;
    try {
      I.setup(m); I.reset(); I._pads([pad(0, { axes: [0, -1, 0, 0] })]); I.poll(0.016); I._key('KeyD', true);
      var a = I.read(0), b = I.read(1);
      T.ok(a.my < -0.9 && a.mx === 0, 'P1 on pad 0'); T.ok(b.mx === 1 && b.my === 0, 'P2 on the left keyboard half');
    } finally { I._pads(null); I.poll(0); I.reset(); I.setup([{ scheme: 'kb', mouse: true, pad: -1 }]); }
    T.eq(U.controlsKind(1, null, 'touch', true, 0), 'touch'); T.eq(U.controlsKind(1, null, 'gamepad', false, 1), 'pad');
    T.eq(U.controlsKind(1, null, 'keyboard', false, 1), 'kb1'); T.eq(U.controlsKind(2, null, 'keyboard', false, 0), 'kb2');
  });

  T.test('ui: the objective tracker reads every mission type (snacks, portals, waves, secrets, next-wave countdown)', function () {
    setup();
    var U = SQ.ui;
    ['core.picnic', 'core.grove'].concat(SQ.missions.ids().filter(function (id) { return /^(picnic|grove|bridges|canyon|moonlight|king|endless)$/.test(id); })).forEach(function (id) {
      if (!SQ.missions.has(id)) return;
      var st = SQ.sim.create({ mission: id, seed: 5, players: 1, demo: true });
      for (var n = 0; n < 60 * 12 && !st.result; n++) SQ.sim.step(st, []);
      var ob = U.objective(st), keys = ob.items.map(function (i) { return i.key; });
      T.ok(keys[0] === 'oranges', id + ' shows the oranges first');
      ob.items.forEach(function (i) { T.ok(typeof i.text === 'string' && i.text.length && i.text.indexOf('NaN') < 0 && i.text.indexOf('undefined') < 0, id + ' item ' + i.key + ' text ' + i.text); });
      if (st.snacks.max > 0) T.ok(keys.indexOf('snacks') >= 0, id + ' shows the palace snacks');
      if (st.mission.type === 'assault' && st.structures.some(function (s) { return s.type === 'portal' && s.closable; })) T.ok(keys.indexOf('portals') >= 0, id + ' shows portals left');
      if (st.mission.waves > 0) T.ok(keys.indexOf('wave') >= 0, id + ' shows the wave');
      if (st.secrets.total) T.ok(keys.indexOf('secrets') >= 0, id + ' shows secrets found');
      if (st.mission.phase === 'play') T.ok(ob.line.length > 0, id + ' has an objective line');
      if (st.mission.waveState === 'break' && st.mission.breakT > 0) T.ok(ob.count > 0, id + ' counts down to the next wave');
      T.log(id + ': ' + ob.items.map(function (i) { return i.key + '=' + i.text; }).join(' ') + ' | ' + ob.line + (ob.count != null ? ' ' + ob.count : ''));
    });
  });

  T.test('ui: raid arrows always land inside the HUD-free frame (never under the top HUD)', function () {
    setup();
    var U = SQ.ui, W = 960, H = 540, top = 132, bad = 0;
    for (var a = 0; a < 360; a += 7.5) for (var d = 300; d <= 3000; d *= 2.2) {
      var r = a * Math.PI / 180, p = U.edgeClamp(W / 2 + Math.cos(r) * d, (top + H - 40) / 2 + Math.sin(r) * d, W, H, top);
      if (p.inside) continue; // on screen: drawn where it is
      if (p.x < 40 - 1e-6 || p.x > W - 40 + 1e-6 || p.y < top - 1e-6 || p.y > H - 40 + 1e-6) bad++;
    }
    T.eq(bad, 0, 'arrows out of the frame');
    T.ok(!U.edgeClamp(W / 2, -900, W, H, top).inside && U.edgeClamp(W / 2, -900, W, H, top).y >= top, 'straight above lands on the top edge of the frame');
    var q = U.edgeClamp(500, 300, W, H, top); T.ok(q.inside && q.x === 500 && q.y === 300, 'a visible point stays where it is');
  });

  T.test('ui: the HUD draws 1P (buddy), 2P, touch, map camera and every power badge without a throw', function () {
    setup();
    var had = Object.prototype.hasOwnProperty.call(globalThis, 'document'), old = globalThis.document;
    globalThis.document = { createElement: function () { return fakeCanvas(); } };
    var I = SQ.input;
    try {
      [{ players: 1, buddy: true }, { players: 2 }].forEach(function (c) {
        var st = SQ.sim.create({ mission: 'core.picnic', seed: 9, players: c.players, buddy: c.buddy, demo: true, viewW: SQ.iso.W, viewH: SQ.iso.H });
        for (var n = 0; n < 60 * 6; n++) SQ.sim.step(st, []);
        var h = st.heroes[0];
        h.level = 3; h.status.shield = 5; h.status.zoom = 1; h.status.magnet = 9; h.weapon = 'triple'; h.weaponT = 4;
        if (st.heroes[1]) { st.heroes[1].dizzy = true; st.heroes[1].reviveT = 0.5; }
        ['top', 'topRight', 'left', 'bottomLeft'].forEach(function (s) { SQ.sim.raid(st, { from: 'edge:' + s, enemies: { cub: 2 }, raw: true }, -1); });
        SQ.sim.spawnEnemy(st, 'cub', h.x + 1, h.y, {});
        if (SQ.enemies.has('king')) { var k = SQ.sim.spawnEnemy(st, 'king', h.x + 4, h.y + 4, {}); k.hp = k.maxHp / 2; }
        SQ.ui.onEvent({ type: 'secretFound' }, st); SQ.ui.onEvent({ type: 'friendFreed', friend: { type: 'momo' } }, st);
        SQ.ui.onEvent({ type: 'heroHurt', hero: h }, st); SQ.ui.onEvent({ type: 'levelUp', hero: h }, st);
        var log = [];
        [false, true].forEach(function (touch) {
          I.touch.seen = touch; I.touch.enabled = touch;
          SQ.ui.drawHud(fakeCtx(log), st, SQ.render);
        });
        st.config.cam = 'map'; SQ.ui.drawHud(fakeCtx(log), st, SQ.render); st.config.cam = 'follow';
        SQ.render.frame(st, 1 / 60, {});
        var badNum = log.filter(function (e) { return e.slice(1).some(function (v) { return typeof v === 'number' && !isFinite(v); }); });
        T.eq(badNum.length, 0, 'every drawing call got finite numbers: ' + JSON.stringify(badNum[0] || null));
        T.ok(log.length > 50, c.players + 'P drew the HUD: ' + log.length + ' calls');
        finite(SQ.iso.cam, 'iso.cam');
      });
    } finally {
      I.touch.seen = false; I.touch.enabled = false;
      if (had) globalThis.document = old; else delete globalThis.document;
    }
  });
};
