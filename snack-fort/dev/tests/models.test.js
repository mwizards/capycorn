/* SNACK FORT - models lane: budgets, poses, pieces. The meshes are baked in Node by the same code the game runs. */
module.exports = function (T) {
  var SF = T.SF; T.load('../snack-rally/gl.js'); T.load('models.js');
  var X = SF.models, ST = 14, RA = 'wait walk door push squeeze clamber drop float jump dig fly land stuck bathe hop slide sink pipe grab sleep giggle run trip refuse'.split(' ');
  var HA = 'idle walk hop fall fly stuck bathe slide sink pipe nap bubble swing'.split(' '), HERO = ['capy', 'sparkle'], T0 = [0, 0.15, 0.3, 0.5, 0.7, 0.95];
  function box(m) { var b = [9, 9, 9, -9, -9, -9]; for (var i = 0; i < m.count; i++) for (var j = 0; j < 3; j++) { var v = m.data[i * ST + j]; if (v < b[j]) b[j] = v; if (v > b[j + 3]) b[j + 3] = v; } return b; }
  function sane(m) { for (var i = 0; i < m.count * ST; i++) if (!isFinite(m.data[i])) return false; return m.count > 0 && m.count % 3 === 0; }
  function diff(a, b) { if (a.count !== b.count) return 9; var d = 0; for (var i = 0; i < a.count; i++) for (var j = 0; j < 3; j++) d = Math.max(d, Math.abs(a.data[i * ST + j] - b.data[i * ST + j])); return d; }
  function each(kinds, acts, looks, fn) { kinds.forEach(function (k) { acts.forEach(function (a) { T0.forEach(function (u) { looks.forEach(function (l) { fn(k, a, X.bake(k, Object.assign({ act: a, actT: u, actLen: 1, time: 1 + u }, l))); }); }); }); }); }

  T.test('raiders: every act, party hat, cupcake and wind-up stays within 1500 triangles', function () {
    var worst = {}; each(SF.RAIDER_IDS, RA, [{}, { hat: 'party' }, { cake: true }, { wants: 1 }, { cake: true, hat: 'party' }, { windup: true }], function (k, a, m) { if (!sane(m)) T.fail(k + ' ' + a + ' has bad numbers'); if (!worst[k] || m.tris > worst[k][0]) worst[k] = [m.tris, a]; });
    Object.keys(worst).forEach(function (k) { T.ok(worst[k][0] <= 1500, k + ' ' + worst[k]); }); T.log('worst: ' + JSON.stringify(worst));
  });
  T.test('heroes: every act and hat stays within 3000 triangles', function () {
    var worst = {}; each(HERO, HA, [{}, { hat: 'crown' }, { hat: 'wizard' }, { hat: 'pirate' }, { hat: 'party' }], function (k, a, m) { if (!sane(m)) T.fail(k + ' ' + a + ' has bad numbers'); worst[k] = Math.max(worst[k] || 0, m.tris); });
    HERO.forEach(function (k) { T.ok(worst[k] <= 3000, k + ' ' + worst[k]); }); T.log('worst: ' + JSON.stringify(worst));
  });
  T.test('a character is one mesh a frame, whatever he does', function () {
    var n = 0, G = { builder: SR.gl.builder, gl: null, freeMesh: SR.gl.freeMesh, draw: function () { n++; } }; X.init(G);
    RA.forEach(function (a, i) { n = 0; X.raider(G, { kind: 'boss', uid: 1, act: a, actT: 0.4, actLen: 1, cake: i % 2 === 0 }, { x: 0, y: 0, z: 0, heading: 0, time: i, dt: 1 / 60, hat: 'party' }); T.eq(n, 1, a); }); X.init(null);
  });
  T.test('the five cheetahs have different silhouettes', function () {
    var H = {}, W = {}; SF.RAIDER_IDS.forEach(function (k) { var b = box(X.bake(k, { act: 'wait', actT: 0.3, time: 1.12 })); H[k] = b[4]; W[k] = b[3] - b[0]; });
    T.ok(H.boss > H.tiptoe + 0.2, 'boss towers'); T.ok(H.springs > H.tiptoe + 0.02, 'springs stands on coils'); T.ok(W.boss > W.tiptoe * 1.3, 'boss is wide'); T.log(JSON.stringify(H));
  });
  T.test('acts are really different poses, and they move', function () {
    SF.RAIDER_IDS.forEach(function (k) { RA.forEach(function (a) { if (a === 'sleep' || a === 'wait') return; var p = X.bake(k, { act: a, actT: 0.12, actLen: 1, time: 1.1, phase: 0.4 }), q = X.bake(k, { act: a, actT: 0.47, actLen: 1, time: 1.45, phase: 2.6 }); T.ok(diff(p, q) > 0.01, k + ' ' + a + ' moves'); }); });
  });
  T.test('digger: only the hat and the mound show in the tunnel', function () { var b = box(X.bake('digger', { act: 'dig', actT: 1.2, actLen: 2.5 })), w = box(X.bake('digger')); T.ok(b[4] < 0.55 && b[4] > 0.2, 'top ' + b[4]); T.ok(w[4] > 0.75, 'standing ' + w[4]); });
  T.test('sleeping raiders lie down on the mattress, head at -x', function () { SF.RAIDER_IDS.forEach(function (k) { var m = X.bake(k, { act: 'sleep', actT: 2, actLen: 40 }), b = box(m), s = box(X.bake(k)); T.ok(b[4] < s[4], k + ' lies low'); var y = 0; for (var i = 0; i < m.count; i++) { y += m.data[i * ST + 1] / m.count; } T.ok(y > 0.3, k + ' rests on the mattress (0.3), not in it: ' + y); T.ok(b[1] > 0, k + ' is not in the floor'); }); });
  T.test('hero nap: on the lawn he sits, on a bed he lies', function () { var a = box(X.bake('capy', { act: 'nap', bed: false })), b = box(X.bake('capy', { act: 'nap', bed: true })); T.ok(a[1] < 0.08, 'on the grass ' + a[1]); T.ok(b[1] > 0.1, 'on the bed ' + b[1]); });
  T.test('the wind-up key turns', function () { var a = X.bake('tiptoe', { windup: true, act: 'squeeze', actT: 0.2, time: 1 }), p = X.bake('tiptoe', { act: 'squeeze', actT: 0.2, time: 1 }); T.ok(a.tris > p.tris + 50, 'has a key'); T.ok(diff(a, X.bake('tiptoe', { windup: true, act: 'squeeze', actT: 0.2, time: 1.3 })) > 0.03, 'turns'); });
  T.test('baking is deterministic', function () { ['boss', 'sparkle'].forEach(function (k) { T.eq(diff(X.bake(k, { act: 'fly' }), X.bake(k, { act: 'fly' })), 0, k); }); });

  var IDS = SF.TRAY.concat(SF.TOYS).filter(function (id, i, a) { return a.indexOf(id) === i && id !== 'rug' && id !== 'block' && id !== 'roof'; });
  T.test('pieces stand in their own cell (a door has an awning and a mat on both sides)', function () { IDS.forEach(function (id) { var m = X.bake(id), b = box(m); var ex = id === 'door' ? 0.9 : 0.525; T.ok(sane(m), id); T.ok(b[0] > -ex && b[3] < ex && b[2] > -0.525 && b[5] < 0.525 && b[1] > -0.04 && b[4] < 1.05, id + ' ' + b.map(function (v) { return v.toFixed(2); })); }); });
  T.test('a resting toy looks exactly like its piece', function () { SF.TOYS.concat('door').forEach(function (id) { var b = SR.gl.builder(); X.piece(b, id, {}); T.eq(diff({ data: b.data, count: b.data.length / ST }, X.bake(id, { k: 0 })), 0, id); }); });
  T.test('every toy moves when it fires, and is back at rest at k 1', function () { SF.TOYS.forEach(function (id) { var r = X.bake(id), most = 0; [0.03, 0.08, 0.15, 0.3, 0.5].forEach(function (k) { var m = X.bake(id, { k: k, time: 0.4 }); T.ok(sane(m), id); most = Math.max(most, diff(r, m)); }); T.ok(most > 0.02, id + ' moves ' + most); T.ok(diff(r, X.bake(id, { k: 1 })) < 0.02, id + ' settles'); }); });
  T.test('rot 0 is +x: glove, tramp arrow and ramp', function () { T.ok(box(X.bake('glove', { k: 0.12 }))[3] > 1.2, 'the glove punches into the next cell at +x'); var m = X.bake('ramp'), lo = 0, hi = 0; for (var i = 0; i < m.count; i++) { var x = m.data[i * ST], y = m.data[i * ST + 1]; if (x < -0.4) lo = Math.max(lo, y); if (x > 0.4) hi = Math.max(hi, y); } T.ok(hi > 0.95 && lo < 0.3, 'ramp climbs towards +x ' + lo + ' ' + hi); });
  T.test('the fence joins where it is told', function () { for (var d = 0; d < 4; d++) { var b = SR.gl.builder(); X.piece(b, 'fence', { variant: 1 << d }); var q = box({ data: b.data, count: b.data.length / ST }), D = SF.DIRS[d]; T.ok(D[0] > 0 ? q[3] > 0.45 : D[0] < 0 ? q[0] < -0.45 : D[1] > 0 ? q[5] > 0.45 : q[2] < -0.45, 'dir ' + d); } });
  T.test('the stand shows 0 to 8 cupcakes', function () { var t = []; for (var n = 0; n <= 8; n++) t.push(X.bake('stand', { cakes: n }).tris); for (n = 7; n <= 8; n++) T.ok(t[n] > t[n - 1], 'cake ' + n); T.ok(t[8] - t[6] === 2 * (t[8] - t[7]), 'same cake each time'); T.ok(t[8] > t[0] + 700, 'full ' + t); });
  T.test('pictures are filled, transparent outside and outlined', function () { ['tiptoe', 'boss', 'capy'].forEach(function (k) { var m = X.bake(k), p = X.pixels(m.data, m.count, 56, { yaw: 0.4, pitch: 0.3, extent: 0.62, center: [0, 0.5, 0], thick: 0.03 }), on = 0, dark = 0; for (var i = 0; i < p.length; i += 4) if (p[i + 3] > 200) { on++; if (p[i] + p[i + 1] + p[i + 2] < 190) dark++; } T.ok(on > 500 && on < 2800, k + ' covers ' + on); T.ok(dark > 60, k + ' outline ' + dark); T.eq(p[3], 0, 'corner is clear'); }); });
};
