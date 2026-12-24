'use strict';
/* The whole game in Node: no picture, no sound, no buttons. The only stand-in is a finger: SF.render.pick(px, py) says
 * "the top of the pile in column (px, py)". Everything goes through SF.game.cmd, as the real page does it. */
module.exports = function (T) {
  var SF = T.SF, DT = 1 / 30, log = [];
  SF.events.on('*', function (e, t) { if (!e.replay) log.push(t); });
  function need(n) { if (!SF[n]) throw new Error(n + '.js is not there yet'); }
  function store() { var m = {}; return { m: m, get: function (k) { return k in m ? m[k] : null; }, set: function (k, v) { m[k] = String(v); } }; }
  function finger() {
    return { info: null, frame: function (i) { this.info = i; }, cut: null, setCut: function (y) { this.cut = y; }, pick: function (px, py) {
      var x = Math.floor(px), z = Math.floor(py), f = SF.game.fort, y = SF.H - 1; if (!SF.inside(x, 0, z)) return null;
      while (y >= 0 && !f.id[SF.I(x, y, z)]) y--;
      return { x: x, y: y, z: z, f: 2, px: x, py: y + 1, pz: z, t: 10 };
    } };
  }
  function boot(search, st) { ['build', 'sim'].forEach(need); log.length = 0; SF.render = finger(); T.load('game.js'); SF.game.boot({ search: search, store: st || store() }); return SF.game; }
  function run(g, s) { for (var n = Math.round(s / DT); n > 0; n--) g.tick(DT); }
  function until(g, fn, max, what) { var t = 0; while (!fn()) { if (t > max) T.fail('waited ' + max + ' s for ' + what + ' (state ' + g.state + ', tut ' + g.fs.tut + ')'); g.tick(DT); t += DT; } return t; }
  function tap(g, x, z, erase) { g.cmd('begin', x + 0.5, z + 0.5, !!erase); g.tick(DT); g.cmd('end'); }
  function drag(g, cells) { g.cmd('begin', cells[0][0] + 0.5, cells[0][2] + 0.5, false); for (var i = 1; i < cells.length; i++) { g.tick(DT); g.cmd('drag', cells[i][0] + 0.5, cells[i][2] + 0.5); } g.cmd('end'); }
  function line(x0, z0, x1, z1) { var a = [], n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0)); for (var i = 0; i <= n; i++) a.push([Math.round(x0 + (x1 - x0) * i / (n || 1)), 0, Math.round(z0 + (z1 - z0) * i / (n || 1))]); return a; }
  function cells(f) { return SF.grid.encode(f).cells; }
  function clean(g) { T.eq(JSON.stringify(g.errors), '[]', 'errors'); }
  function has(t) { return log.indexOf(t) >= 0; }
  /* a small house round the cupcakes with a door to the west, as a child would */
  function houseUp(g) {
    g.cmd('select', 'block'); drag(g, line(9, 9, 15, 9)); drag(g, line(15, 10, 15, 15)); drag(g, line(14, 15, 9, 15)); drag(g, line(9, 14, 9, 13)); drag(g, line(9, 11, 9, 10));
    g.cmd('select', 'door'); tap(g, 9, 12); T.eq(g.fort.rooms.length, 1, 'a room');
  }
  function skipGift(g) { if (g.state === 'present') g.cmd('present', g.gift.choices[0]); }

  T.test('the first three minutes, played by following the hand', function () {
    var g = boot('?seed=11'), t0 = g.time, h, seen = [], gone = 0; g.players = 1;
    SF.events.on('windupEnd', function () { gone++; });
    T.eq(g.state, 'day'); T.ok(g.intro, 'the stand is falling');
    run(g, 1.5); T.eq(g.intro, null); T.ok(has('drop'), 'thump'); T.eq(g.hint, null, 'no hand yet');
    until(g, function () { return g.hint; }, 6, 'the hand'); T.near(g.time - t0, 4, 0.2, 'after four seconds'); T.eq(g.hint.kind, 'drag'); T.eq(g.moonReady, false);
    g.cmd('orbit', 0.1, 0); T.eq(g.hint, null, 'any play takes the hand away'); run(g, 3.5); T.eq(g.hint, null); run(g, 1); h = g.hint; T.eq(h.kind, 'drag');
    var before = SF.nav.ribbon(g.fort, 0).length, v = g.fort.version;
    drag(g, h.cells); T.eq(g.fort.count, h.cells.length, 'one drag, one wall'); T.ok(g.fort.version !== v && SF.nav.ribbon(g.fort, 0).length > before, 'the ribbon bends round it'); g.tick(DT); T.eq(g.fs.tut, SF.progress.TUT.DOOR);
    /* now do whatever the hand says until the present comes */
    for (var k = 0; k < 40 && g.state === 'day'; k++) {
      until(g, function () { return g.hint || g.state !== 'day'; }, 12, 'the next hint'); h = g.hint; if (!h) break; seen.push(h.kind + (h.id ? ':' + h.id : ''));
      if (h.kind === 'drag') drag(g, h.cells); else if (h.kind === 'tray') g.cmd('select', h.id); else if (h.kind === 'place') tap(g, h.cells[0][0], h.cells[0][2]);
    }
    T.log('hand: ' + seen.join(' ') + '; first present at ' + (g.time - t0).toFixed(0) + ' s, ' + g.fort.count + ' pieces');
    T.ok(has('room'), 'a room chimed'); T.eq(g.state, 'present'); T.ok(g.time - t0 < 95); T.eq(g.gift.unlock.join(), 'tramp,bath'); T.eq(g.gift.choices.length, 0);
    g.cmd('present', null); T.eq(g.state, 'day'); T.eq(g.B.sel, 'tramp', 'a trampoline is already in the hand'); T.eq(g.fs.stock.tramp, 2);
    until(g, function () { return g.hint; }, 6, 'where to put it'); T.eq(g.hint.kind, 'place'); h = g.hint.cells[0]; tap(g, h[0], h[2]); T.eq(g.fs.stock.tramp, 1);
    until(g, function () { return g.S.raiders.length; }, 3, 'the wind-up cheetah'); T.eq(g.S.raiders[0].windup, true);
    until(g, function () { return has('toy'); }, 20, 'the trampoline to work');
    /* second beat: the bath, in the glowing room, and somebody to use it */
    until(g, function () { return g.hint; }, 45, 'the bath hint'); T.eq(g.hint.kind + g.hint.id, 'traybath'); T.eq(g.wiggle, 'bath'); T.ok(g.fs.tut === SF.progress.TUT.TOY, 'no moon yet'); g.cmd('select', 'bath'); T.eq(g.hint, null);
    until(g, function () { return g.hint; }, 6, 'where the bath goes'); T.eq(g.hint.kind, 'place'); h = g.hint.cells[0]; T.ok(g.fort.roomOf[SF.I(h[0], 0, h[2])] >= 0, 'in the room'); tap(g, h[0], h[2]); T.eq(g.hint, null, 'the old hint is gone at once');
    log.length = 0; until(g, function () { return g.S.raiders.length; }, 3, 'the second wind-up cheetah'); var baths = 0; SF.events.on('toy', function (e) { if (e.id === 'bath' && e.r) baths++; }); until(g, function () { return baths; }, 30, 'the bath to be used');
    until(g, function () { return g.fs.tut === SF.progress.TUT.MOON; }, 40, 'the moon'); T.eq(g.moonReady, true); until(g, function () { return g.hint; }, 6, 'the moon hint'); T.eq(g.hint.kind, 'moon');
    var t1 = g.time - t0; g.cmd('moon'); T.eq(g.state, 'dusk', 'no menu before the first night'); T.eq(g.tonight.list.join(), 'tiptoe'); until(g, function () { return g.state === 'night'; }, 3, 'night');
    T.near(g.stateT, 0, 0.1); var len = until(g, function () { return g.state === 'dawn'; }, 62, 'dawn'); T.eq(g.result.kept, 8, 'the first cheetah can only be funny, even when nobody helps');
    until(g, function () { return g.state === 'present'; }, 14, 'the second present'); T.ok(g.gift.unlock.indexOf('whoopee') >= 0); T.eq(g.gift.choices.length, 3); g.cmd('present', g.gift.choices[1]); T.eq(g.state, 'day');
    T.eq(g.fs.tut, SF.progress.TUT.DONE); T.log('moon at ' + t1.toFixed(0) + ' s, first night ' + len.toFixed(0) + ' s, building again at ' + (g.time - t0).toFixed(0) + ' s'); clean(g);
  });
  T.test('a child who ignores every hint still gets the present, the cheetah and the moon', function () {
    var g = boot('?seed=5'); until(g, function () { return g.state === 'present'; }, 95, 'the present'); T.ok(g.time > 55); g.cmd('present');
    until(g, function () { return g.S.raiders.length; }, 25, 'the wind-up cheetah'); until(g, function () { return g.fs.tut === SF.progress.TUT.MOON; }, 40, 'the moon'); T.eq(g.moonReady, true); clean(g);
  });
  T.test('the ribbons are still there the morning after, also when nothing was changed', function () {
    var g = boot('?seed=21&tut=0&demo=1'); houseUp(g); run(g, 1);
    function lit(n) { var r = SF.render.info.ribbons; return r.length === n && r.every(function (p) { return p.length > 3; }); }
    T.ok(lit(1)); for (var n = 1; n <= 4; n++) { g.cmd('moon'); g.cmd('choose', 'raid'); until(g, function () { return g.state === 'night'; }, 3, 'night'); run(g, 0.2); T.eq(SF.render.info.ribbons.length, 0, 'none at night');
      until(g, function () { return g.state === 'present'; }, 120, 'morning'); skipGift(g); run(g, 0.5); T.ok(lit(g.tonight.gates), 'morning ' + n + ': ' + SF.render.info.ribbons.map(function (p) { return p.length; })); } clean(g);
  });
  T.test('the hand helps with the fort the child is building, not with its own', function () {
    function hint(g) { until(g, function () { return g.hint || g.state !== 'day'; }, 12, 'a hint'); return g.hint; }
    /* a closed ring somewhere else, no way in */
    var g = boot('?seed=5'), h; run(g, 1); drag(g, line(9, 9, 16, 9)); drag(g, line(16, 10, 16, 16)); drag(g, line(15, 16, 9, 16)); drag(g, line(9, 15, 9, 10));
    h = hint(g); T.eq(h.kind + ':' + h.id, 'tray:door'); T.eq(g.wiggle, 'door'); g.cmd('select', 'door'); g.tick(DT); T.eq(g.wiggle, null, 'it is in the hand already'); h = hint(g); T.eq(h.kind + ':' + h.id, 'place:door'); T.ok(h.face, 'on the side of the wall');
    var c = h.cells[0], r = SF.nav.ribbon(g.fort, 0); T.eq(SF.grid.def(g.fort, c[0], 0, c[2]).id, 'block'); T.ok(r.some(function (p) { return Math.abs(p[0] - c[0]) + Math.abs(p[2] - c[2]) < 5; }), 'near the ribbon'); tap(g, c[0], c[2]); T.eq(g.fort.rooms.length, 1, 'even a tap on top puts it into the wall'); clean(g);
    /* a door and three walls: the missing side */
    g = boot('?seed=5'); run(g, 1); drag(g, line(8, 9, 15, 9)); drag(g, line(15, 10, 15, 16)); drag(g, line(14, 16, 8, 16)); g.cmd('select', 'door'); tap(g, 11, 17); T.ok(g.wiggle !== 'door');
    h = hint(g); T.eq(h.kind + ':' + h.id, 'tray:block', 'the door is there, blocks are missing'); g.cmd('select', 'block'); h = hint(g); T.eq(h.kind, 'drag'); T.ok(h.cells.length >= 5 && h.cells.every(function (q) { return q[0] === h.cells[0][0]; }), JSON.stringify(h.cells)); var one = h.cells.pop(); drag(g, h.cells);
    h = hint(g); T.eq(h.kind, 'place'); T.eq(h.cells[0].join(), one.join(), 'only the last gap'); clean(g);
    /* one gap and no door: that is where the door goes */
    g = boot('?seed=5'); run(g, 1); drag(g, line(9, 9, 16, 9)); drag(g, line(16, 10, 16, 16)); drag(g, line(15, 16, 9, 16)); drag(g, line(9, 15, 9, 13)); drag(g, line(9, 11, 9, 10)); g.cmd('select', 'door'); h = hint(g); T.eq(h.kind + h.id + h.cells.join(), 'placedoor9,0,12'); tap(g, 9, 12); T.eq(g.fort.rooms.length, 1); clean(g);
  });
  T.test('the moon rung in the first minute: the present first, and day two goes on teaching', function () {
    var g = boot('?seed=5'), U = SF.progress.TUT; run(g, 2); T.eq(g.moonReady, false); for (var i = 0; i < 8; i++) tap(g, 6 + i, 6); run(g, 0.5); T.eq(g.moonReady, false, 'eight blocks are not a house');
    g.cmd('moon'); T.eq(g.state, 'present'); T.eq(g.gift.unlock.join(), 'tramp,bath'); g.cmd('present'); T.eq(g.state, 'day'); T.eq(g.fs.tut, U.TOY); g.cmd('moon'); T.eq(g.state, 'dusk'); until(g, function () { return g.state === 'present'; }, 90, 'morning');
    skipGift(g); T.eq(g.fs.tut, U.DOOR, 'still no room'); run(g, 0.1); T.eq(g.moonReady, true); houseUp(g); until(g, function () { return g.fs.tut === U.TOY; }, 6, 'the toys'); T.eq(g.state, 'day', 'no second first present');
    g.cmd('select', 'block'); until(g, function () { return g.hint; }, 6, 'the hint'); T.eq(g.hint.kind + g.hint.id, 'traytramp'); g.cmd('moon'); T.eq(g.state, 'choose'); clean(g);
  });
  T.test('night one: the hand waits until the cheetah has met his toy', function () {
    var g = boot('?seed=11&night=1&tut=1'), early = 0, i, r; /* tut=1: a first night */
    g = boot('?seed=11'); houseUp(g); until(g, function () { return g.state === 'present'; }, 10, 'present'); g.cmd('present'); var p = SF.nav.ribbon(g.fort, 0), c = p[p.length - 5]; g.cmd('select', 'tramp'); tap(g, c[0], c[2]); g.cmd('moon'); until(g, function () { return g.state === 'night'; }, 3, 'night');
    for (i = 0; i < 40 * 30 && g.state === 'night'; i++) { g.tick(DT); r = g.S.raiders[0]; if (r && g.hint && !r.stars.length && !r.cake && !Object.keys(r.uses).length) early++; } T.eq(early, 0); clean(g);
  });
  T.test('Capy walks into the night from where he stood; colour, piece and undo survive it', function () {
    var g = boot('?seed=8&tut=0'); houseUp(g); g.cmd('select', 'roof'); g.cmd('color', 6); var steps = g.B.steps; g.cmd('walkTo', 6.5, 6.5); run(g, 5); var h = g.S.heroes[0]; g.cmd('moon'); g.cmd('choose', 'raid');
    until(g, function () { h = g.S.heroes[0]; var x = h.x, y = h.y, z = h.z; g.tick(DT); var q = g.S.heroes[0]; T.ok(Math.abs(q.x - x) + Math.abs(q.y - y) + Math.abs(q.z - z) < 0.8, 'he blinked from ' + [x, y, z] + ' to ' + [q.x, q.y, q.z] + ' in ' + g.state); return g.state === 'night' && g.stateT > 1; }, 5, 'night');
    until(g, function () { return g.state === 'present'; }, 120, 'morning'); skipGift(g); T.eq(g.B.col, 6); T.eq(g.B.steps, steps); g.cmd('undo'); T.eq(g.fort.rooms.length, 0, 'the door of yesterday is taken back'); clean(g);
  });
  T.test('look inside: one press shows the rooms, then a storey lower, then the roof is back', function () {
    var g = boot('?seed=8&tut=0&fort=house6'); T.eq(g.fort.count, 247); g.cmd('level', -1); T.eq(g.cut, 0, 'pointed roof and flag gone in one press'); g.cmd('level', -1); T.eq(g.cut, null);
    g = boot('?seed=8&tut=0&fort=castle'); g.cmd('level', -1); T.eq(g.cut, 0, 'towers do not come first');
    g = boot('?seed=8&tut=0&fort=bigCastle'); g.cmd('level', -1); T.eq(g.cut, 2, 'upstairs'); g.cmd('level', -1); T.eq(g.cut, 0, 'downstairs'); g.cmd('level', 1); T.eq(g.cut, null, 'roof on at once'); clean(g);
  });
  T.test('clear all: asks, empties the island, gives the toys back, and one undo returns everything', function () {
    var st = store(), g = boot('?seed=8&tut=0', st), empty = cells(g.fort); g.cmd('clear'); T.eq(g.screen, null, 'nothing to clear'); houseUp(g); var s = g.fs.stock.tramp; g.cmd('select', 'tramp'); tap(g, 11, 11); T.eq(g.fs.stock.tramp, s - 1);
    var full = cells(g.fort), steps = g.B.steps, dawns = g.fs.dawns; g.cmd('clear', true); T.eq(cells(g.fort), full, 'never without asking'); g.cmd('clear'); T.eq(g.screen, 'clear'); g.cmd('clear', false); T.eq(cells(g.fort), full); T.ok(!g.paused);
    g.cmd('clear'); g.cmd('clear', true); T.eq(g.fort.count, 0); T.eq(cells(g.fort), empty, 'stand in the middle'); T.eq(g.fs.stock.tramp, s); T.eq(g.fs.dawns, dawns); T.eq(g.B.steps, steps + 1); T.ok(!g.paused && !g.screen); run(g, 1.3);
    T.eq(SF.grid.decode(SF.progress.load(st.get('snackFort.v1')).forts[0]).count, 0, 'saved'); g.cmd('undo'); T.eq(cells(g.fort), full, 'undo'); T.eq(g.fs.stock.tramp, s - 1); run(g, 5); clean(g);
  });
  T.test('nothing is built out of sight above the cut', function () {
    var g = boot('?seed=8&tut=0'); g.cmd('select', 'block'); for (var i = 0; i < 4; i++) tap(g, 8, 8); g.cmd('level', -1); g.cmd('level', -1); g.cmd('level', -1); T.eq(g.cut, 0); tap(g, 6, 6); tap(g, 6, 6); T.eq(g.cut, 1); T.eq(SF.render.cut, 1); tap(g, 8, 8); T.eq(g.cut, null); clean(g);
  });
  T.test('player two stays at home when nobody moved her', function () {
    var g = boot('?seed=8&tut=0'); function night() { g.cmd('moon'); g.cmd('choose', 'raid'); until(g, function () { return g.state === 'night'; }, 3, 'night'); run(g, 0.5); } function day() { until(g, function () { return g.state === 'present'; }, 120, 'day'); skipGift(g); }
    night(); g.cmd('join'); T.eq(g.S.heroes.length, 2); day(); T.eq(g.players, 1); night(); T.eq(g.S.heroes.length, 1); g.cmd('join'); g.cmd('move', 1, 1, 0); run(g, 1); g.cmd('move', 1, 0, 0); day(); T.eq(g.players, 2); night(); T.eq(g.S.heroes.length, 2); clean(g);
  });
  T.test('a full disk: leaving the slot mid-raid still goes back to this evening; an empty box is never opened', function () {
    var g = boot('?seed=4&tut=0', { get: function () { return null; }, set: function () { throw new Error('full'); } }); houseUp(g); var was = cells(g.fort); g.fs.dawns = 60; g.fs.late = 15; SF.TOYS.forEach(function (id) { g.fs.own[id] = g.fs.stock[id] = SF.P[id].max; });
    g.cmd('moon'); g.cmd('choose', 'raid'); until(g, function () { return g.state === 'night'; }, 3, 'night'); run(g, 3); g.cmd('slot', 1); g.cmd('slot', 0); T.eq(cells(g.fort), was); T.eq(g.fs.dawns, 60); T.eq(g.fs.raidNight, 1);
    g.cmd('moon'); g.cmd('choose', 'quiet'); log.length = 0; until(g, function () { return g.state === 'day'; }, 20, 'day'); T.ok(!has('present')); T.eq(g.gift, null); clean(g);
  });
  T.test('the picture is lost: the game waits', function () {
    var g = boot('?seed=4&tut=0&night=3'), was = globalThis.SR; globalThis.SR = { gl: { lost: true } }; try { run(g, 1); var t = g.S.t; run(g, 3); T.eq(g.S.t, t); } finally { globalThis.SR = was; } clean(g);
  });
  T.test('strokes: rows, undo, cancel, broom, colours, and a save one second after an edit', function () {
    var st = store(), g = boot('?seed=3&tut=0', st), empty = cells(g.fort);
    g.cmd('select', 'block'); g.cmd('color', 3); drag(g, line(7, 7, 12, 7)); T.eq(g.fort.count, 6); T.eq(g.fort.col[SF.I(9, 0, 7)], 3);
    T.eq(st.get('snackFort.v1'), null, 'not yet'); run(g, 0.5); T.eq(st.get('snackFort.v1'), null); run(g, 0.7); T.ok(st.get('snackFort.v1'), 'saved'); T.eq(cells(SF.grid.decode(SF.progress.load(st.get('snackFort.v1')).forts[0])), cells(g.fort));
    g.cmd('undo'); T.eq(cells(g.fort), empty, 'one stroke, one undo'); T.ok(has('undo'));
    g.cmd('begin', 7.5, 9.5, false); g.cmd('drag', 8.5, 9.5); g.cmd('cancel'); T.eq(cells(g.fort), empty, 'cancel leaves nothing');
    tap(g, 8, 8); tap(g, 8, 8); T.eq(g.fort.count, 2, 'stacked'); tap(g, 8, 8, true); T.eq(g.fort.count, 1); T.ok(has('placed') && has('removed'));
    var s = g.fs.stock.tramp; g.cmd('select', 'tramp'); tap(g, 6, 6); T.eq(g.fs.stock.tramp, s - 1); g.cmd('tool', 'broom'); tap(g, 6, 6); T.eq(g.fs.stock.tramp, s, 'the broom gives the toy back'); clean(g);
  });
  T.test('Capy potters about by himself, and WASD or a tap takes over', function () {
    var g = boot('?seed=8&tut=0'); houseUp(g); g.cmd('select', 'bath'); tap(g, 12, 14); g.cmd('select', 'flowers'); tap(g, 6, 8);
    var seen = {}, far = 0, h = g.S.heroes[0], x0 = h.x, z0 = h.z, n = 0; for (var i = 0; i < 90 * 30; i++) { g.tick(DT); h = g.S.heroes[0]; if (!seen[h.act]) { seen[h.act] = 1; n++; } far = Math.max(far, Math.abs(h.x - x0) + Math.abs(h.z - z0)); }
    T.log('in 90 s he did: ' + Object.keys(seen).join(' ') + '; went ' + far.toFixed(1) + ' cells'); T.ok(seen.walk && seen.idle && far > 2);
    g.cmd('move', 0, 0, 1); var z1 = g.S.heroes[0].z; run(g, 0.8); T.ok(g.S.heroes[0].z > z1 + 1, 'WASD walks'); g.cmd('move', 0, 0, 0); run(g, 0.5);
    g.cmd('tapCapy'); T.eq(g.walking, true); g.cmd('walkTo', 4.5, 4.5); T.eq(g.walking, false); until(g, function () { var q = g.S.heroes[0]; return Math.abs(q.x - 4.5) + Math.abs(q.z - 4.5) < 0.6; }, 12, 'Capy to walk there'); clean(g);
  });
  T.test('twenty-two nights: every fort survives, presents and unlocks arrive, saves reload', function () {
    var st = store(), g = boot('?seed=21&tut=0&demo=1', st), kept = [], replays = 0, stick = 0; houseUp(g);
    for (var n = 1; n <= 22; n++) {
      T.eq(g.state, 'day'); T.eq(g.fs.raidNight, n); T.eq(g.fs.dawns, n - 1);
      /* place the toys of the tray along the ribbon and in the house */
      SF.TOYS.forEach(function (id) {
        for (var tries = 0; (g.fs.stock[id] || 0) > 0 && tries < 3; tries++) {
          var path = SF.nav.ribbon(g.fort, (n + tries) % g.tonight.gates), spot = null; for (var i = path.length - 2; i > 2; i--) if (path[i][1] === 0 && SF.grid.canPlace(g.fort, id, path[i][0], 0, path[i][2]).ok) { spot = path[i]; break; }
          if (!spot) break; g.cmd('select', id); tap(g, spot[0], spot[2]);
        }
      });
      g.cmd('select', 'block'); if (n < 6) drag(g, line(6, 5 + n, 6 + n, 5 + n));
      run(g, 1.2); var before = cells(g.fort), stock = JSON.stringify(g.fs.stock);
      g.cmd('moon'); T.eq(g.state, 'choose'); g.cmd('choose', 'raid'); T.eq(g.state, 'dusk');
      var saved = st.get('snackFort.v1'); until(g, function () { return g.state === 'night'; }, 3, 'night ' + n); T.eq(g.S.fort === g.fort, false, 'the raid plays on a clone'); T.eq(g.S.fort.count, g.fort.count);
      run(g, 5); T.eq(st.get('snackFort.v1'), saved, 'never saved mid-raid');
      if (n === 7) { /* the page is closed in the middle of the raid: back to that evening */
        var P = SF.progress.load(st.get('snackFort.v1')); T.eq(P.forts[0].raidNight, 7); T.eq(P.forts[0].dawns, 6); T.eq(P.forts[0].cells, before); }
      until(g, function () { return g.state === 'dawn'; }, SF.nightLen(n) + 21, 'the end of night ' + n); var r = g.result; T.eq(r.kept + r.lost, 8); kept.push(r.kept);
      T.eq(cells(g.fort), before, 'the child\'s fort is untouched after night ' + n);
      until(g, function () { return g.state !== 'dawn'; }, 4, 'after dawn'); if (g.state === 'replay') { replays++; T.ok(g.replay.len / 0.5 <= 8.01, 'replay ' + g.replay.len); T.ok(g.S.raiders.length > 0); var star = g.S.raiders.filter(function (x) { return x.uid === g.replay.uid; })[0]; T.ok(star && star.going !== 'gone', 'the star of the replay is on the island'); T.ok(isFinite(star.x + star.y + star.z + star.heading) && star.act); if (n % 2) g.cmd('skip'); else until(g, function () { return g.state !== 'replay'; }, 9, 'the replay to end'); }
      T.eq(g.state, 'present'); T.ok(g.gift.copies === (r.kept === 8 ? 2 : 1) || n > 12, 'copies'); T.ok(!SF.progress.empty(g.gift), 'something in the box'); T.ok(g.S.mode === 'day' && g.S.fort === g.fort);
      if (n === 9) { /* closed with the present still wrapped: it waits */
        var st9 = store(); st9.set('snackFort.v1', st.get('snackFort.v1')); var g9 = boot('', st9); T.eq(g9.state, 'present'); T.eq(g9.gift.choices.join(), g.gift.choices.join()); clean(g9); SF.game = g; }
      skipGift(g); T.eq(g.state, 'day'); T.eq(cells(g.fort), before); clean(g);
    }
    stick = g.fs.book.length; T.log('cupcakes kept: ' + kept.join(' ') + '; replays ' + replays + ', stickers ' + stick + ', help ' + g.fs.help + ', ' + g.fort.count + ' pieces, save ' + st.get('snackFort.v1').length + ' bytes');
    T.ok(replays > 5, 'replays'); T.eq(SF.progress.unlocked(g.fs).length, SF.TRAY.length); T.eq(g.fort.yard, 2);
    run(g, 1.2); var was = cells(g.fort), fs = JSON.stringify(g.fs), g2 = boot('', st); T.eq(cells(g2.fort), was, 'reloaded fort'); T.eq(g2.fs.raidNight, 23); T.eq(JSON.stringify(g2.fs), fs, 'reloaded progress'); T.eq(g2.state, 'day'); clean(g2);
  });
  T.test('a quiet night: eight seconds, the same presents, no raid used up', function () {
    var g = boot('?seed=2&tut=0'); g.cmd('moon'); g.cmd('choose', 'quiet'); var t = until(g, function () { return g.state === 'present'; }, 20, 'morning');
    T.near(t, 2 + 8 + 3, 0.5); T.eq(g.fs.raidNight, 1); T.eq(g.fs.dawns, 1); T.eq(g.gift.copies, 1); T.eq(g.result, null); clean(g);
    g.cmd('present', g.gift.choices[0]); g.cmd('moon'); g.cmd('choose', null); T.eq(g.state, 'day', 'changed my mind');
  });
  T.test('an open lawn on night four loses cupcakes, and only cupcakes', function () {
    var g = boot('?seed=2&night=4'), was = cells(g.fort); T.eq(g.state, 'night'); T.eq(g.tonight.list.length, 4); until(g, function () { return g.state === 'dawn'; }, 100, 'dawn');
    T.eq(g.result.lost, 4, 'one for each cheetah'); T.log('kept ' + g.result.kept + ' of 8'); until(g, function () { return g.state === 'present'; }, 14, 'present'); T.eq(g.gift.copies, 1); T.eq(cells(g.fort), was); T.eq(g.fs.raidNight, 5); clean(g);
  });
  T.test('two different surprises in a row by day earn a sticker and a spare toy', function () {
    var g = boot('?seed=2&tut=0'), step = SF.sim.step, got = 0; SF.events.on('sticker', function (e) { got++; T.eq(e.pair, 'tramp>bath'); });
    SF.sim.step = function (S, i) { step(S, i); S.events.push({ type: 'chain', r: null, a: 'bath', b: 'tramp', n: 1 }); }; run(g, 0.5); SF.sim.step = step;
    T.eq(got, 1); T.eq(g.fs.book.join(), 'tramp>bath'); T.eq(g.fs.stock.tramp, 3); T.eq(g.B.stock.tramp, 3, 'the tray sees it at once'); clean(g);
  });
  T.test('pause stops the night; leaving the slot mid-raid goes back to the evening', function () {
    var st = store(), g = boot('?seed=4&tut=0', st); houseUp(g); var was = cells(g.fort); g.cmd('moon'); g.cmd('choose', 'raid'); until(g, function () { return g.state === 'night'; }, 3, 'night'); run(g, 4);
    var t = g.S.t; g.cmd('pause', true); run(g, 5); T.eq(g.S.t, t); T.eq(g.screen, 'pause'); g.cmd('begin', 5, 5); g.cmd('moon'); T.eq(g.state, 'night'); g.cmd('book'); T.eq(g.screen, 'book'); g.cmd('book'); T.eq(g.screen, 'pause');
    g.cmd('slot', 1); T.eq(g.paused, false); T.eq(g.state, 'day'); T.eq(g.fort.count, 0, 'a new fort'); T.eq(g.P.slot, 1); g.cmd('pause', true); g.cmd('slot', 0); T.eq(cells(g.fort), was); T.eq(g.fs.dawns, 0); T.eq(g.state, 'day'); clean(g);
    g.cmd('mute'); run(g, 1.2); T.eq(SF.progress.load(st.get('snackFort.v1')).muted, true);
  });
  T.test('a broken lane is reported once and the game goes on', function () {
    var err = console.error, said = 0; console.error = function () { said++; };
    try {
      var g = boot('?seed=4&tut=0'), n = 0; SF.render.frame = function () { n++; throw new Error('no picture'); }; SF.audio = { frame: function () { throw new Error('no sound'); } }; SF.ui = { frame: function () { throw new Error('no buttons'); } };
      run(g, 2); T.ok(n > 50, 'still drawn every frame'); T.eq(g.errors.length, 3); T.eq(said, 3); T.ok(g.S.t > 1.9, 'the day goes on');
      var bang = SF.sim.step; g.cmd('moon'); g.cmd('choose', 'raid'); until(g, function () { return g.state === 'night'; }, 3, 'night'); SF.sim.step = function () { throw new Error('sim'); };
      until(g, function () { return g.state === 'dawn'; }, 5, 'a kind end to a broken night'); SF.sim.step = bang; T.eq(g.result.kept, 8); until(g, function () { return g.state === 'present'; }, 14, 'present');
    } finally { console.error = err; delete SF.audio; delete SF.ui; }
  });
  T.test('a ruined save is kept as .bak and the game starts anyway', function () {
    var st = store(); st.set('snackFort.v1', '{"v":1,"forts":[{"dawns":"x","cells":"@@@"},'); var g = boot('', st); T.eq(g.state, 'day'); T.ok(st.get('snackFort.v1.bak')); clean(g);
    st = store(); st.set('snackFort.v1', '{"v":1,"slot":0,"forts":[{"dawns":4,"raidNight":3,"cells":"@@@","stock":{"tramp":1},"own":{"tramp":4}}]}');
    var e = console.error; console.error = function () {}; try { g = boot('', st); } finally { console.error = e; } T.eq(g.fs.dawns, 4, 'progress stays'); T.eq(g.fs.stock.tramp, 4, 'toys of the lost fort come back'); T.ok(st.get('snackFort.v1.bak'));
  });
  T.test('fresh=1 and test hooks never write', function () { ['?fresh=1&tut=0', '?fort=castle', '?all=1', '?night=3'].forEach(function (q) { var st = store(), g = boot(q + '&seed=1', st); run(g, 1); if (g.state === 'day') { tap(g, 4, 4); run(g, 2); } T.eq(Object.keys(st.m).length, 0, q); }); });
};
