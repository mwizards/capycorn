/* =====================================================================
 * SNACK FORT - dev/forts.js : named forts for tests, screenshots, playtests
 * =====================================================================
 *   SF.dev.build(name) -> fort     everything goes through SF.grid.place and
 *     moveStand, so a fort here is always one a child could have built.
 *     Unknown name -> null. SF.dev.lastFails = ['id x,y,z why'...] of the
 *     last build (empty when all is well; the nav tests check that).
 *   SF.dev.names -> all names.     Needs core.js and grid.js. Page hook:
 *     ?fort=<name>.
 *   SF.dev.forts[name](F) describes one:
 *     F.yard(0|1|2)  first line; the yard the fort needs
 *     F.put(id, x,y,z, rot, col)  F.box(id, x0,y0,z0, x1,y1,z1, col, rot)
 *     F.ring(...) like box, only the four sides  F.air(x0,y0,z0, x1,y1,z1)
 *     F.stand(x,y,z)  F.temp(x,y,z) scaffold, taken away at the end (that is
 *     how something floats)
 *     Later puts replace earlier ones. col is a number, an array (chequered
 *     by x+y+z) or fn(x,y,z). Order does not matter except for pipes: they
 *     pair up in the order they are put.
 * nothing sealed cube tower mushroom floating maze corridorTramps
 * corridorMix starterHouse house6 castle bigCastle
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var dev = SF.dev = SF.dev || { forts: {} }, forts = dev.forts, I = SF.I;
  /* colours by name */
  var CREAM = 0, TAN = 1, RED = 2, YELLOW = 3, GREEN = 4, BLUE = 5, LILAC = 6, PINK = 7;
  var PX = 0, PZ = 1, NX = 2, NZ = 3;

  function builder(f) {
    var cells = new Map(), temps = [], stand = null;
    function put(id, x, y, z, rot, col) {
      var c = typeof col === 'function' ? col(x, y, z) : Array.isArray(col) ? col[(x + y + z) % col.length] : col || 0, i = I(x, y, z);
      cells.delete(i); cells.set(i, [id, x, y, z, rot || 0, c]);
    }
    function each(x0, y0, z0, x1, y1, z1, fn) { for (var y = y0; y <= y1; y++) for (var z = z0; z <= z1; z++) for (var x = x0; x <= x1; x++) fn(x, y, z); }
    var F = {
      yard: function (n) { f.yard = n; }, put: put, stand: function (x, y, z) { stand = [x, y, z]; },
      box: function (id, x0, y0, z0, x1, y1, z1, col, rot) { each(x0, y0, z0, x1, y1, z1, function (x, y, z) { put(id, x, y, z, rot, col); }); },
      ring: function (id, x0, y0, z0, x1, y1, z1, col, rot) { each(x0, y0, z0, x1, y1, z1, function (x, y, z) { if (x === x0 || x === x1 || z === z0 || z === z1) put(id, x, y, z, rot, col); }); },
      air: function (x0, y0, z0, x1, y1, z1) { each(x0, y0, z0, x1, y1, z1, function (x, y, z) { cells.delete(I(x, y, z)); }); },
      temp: function (x, y, z) { temps.push([x, y, z]); }
    };
    F.finish = function () {
      var todo = Array.from(cells.values()), fails = dev.lastFails = [], again = true, why, r;
      temps.forEach(function (t) { todo.unshift(['block', t[0], t[1], t[2], 0, 0]); });
      if (stand) cells.delete(I(stand[0], stand[1], stand[2]));
      while (again && (todo.length || stand)) {
        again = false; why = [];
        todo = todo.filter(function (c) {
          if (stand && c[1] === stand[0] && c[2] === stand[1] && c[3] === stand[2]) return false;
          r = SF.grid.place(f, c[0], c[1], c[2], c[3], c[4], c[5]); if (r.ok) { again = true; return false; }
          why.push(c[0] + ' ' + c.slice(1, 4) + ' ' + r.why); return true;
        });
        if (stand) {
          var s = SF.XYZ(f.stand); r = s.join() === stand.join() ? { ok: true } : SF.grid.moveStand(f, stand[0], stand[1], stand[2]);
          if (r.ok) { stand = null; again = true; } else why.push('stand ' + stand + ' ' + r.why);
        }
      }
      if (todo.length || stand) why.forEach(function (w) { fails.push(w); });
      temps.reverse().forEach(function (t) { r = SF.grid.remove(f, t[0], t[1], t[2]); if (!r.ok) fails.push('temp ' + t + ' ' + r.why); });
      SF.grid.refresh(f); return f;
    };
    return F;
  }
  dev.build = function (name) {
    if (!Object.prototype.hasOwnProperty.call(forts, name)) return null;
    var f = SF.grid.create(), F = builder(f); forts[name](F); return F.finish();
  };
  Object.defineProperty(dev, 'names', { configurable: true, get: function () { return Object.keys(forts); } });

  /* mostly colour a, now and then b: walls that look hand-made */
  function mix(a, b, every) { return function (x, y, z) { return SF.hash(x * 7 + y * 131 + z * 1009) % (every || 5) === 0 ? b : a; }; }
  function stripes(cols) { return function (x, y) { return cols[y % cols.length]; }; }

  /* ---------------- tiny ones, one idea each ---------------- */
  forts.nothing = function () {};
  forts.sealed = function (F) { F.box('block', 11, 0, 11, 13, 1, 13, [PINK, CREAM]); F.stand(12, 0, 12); };
  forts.cube = function (F) { F.box('block', 8, 0, 8, 16, 4, 16, stripes([BLUE, GREEN, YELLOW, RED, PINK])); F.stand(12, 0, 12); };
  forts.tower = function (F) {
    F.box('block', 12, 0, 12, 12, 6, 12, stripes([RED, CREAM])); F.stand(12, 7, 12);
    [[11, 11], [13, 11], [11, 13], [13, 13]].forEach(function (p, i) { F.put('flowers', p[0], 0, p[1], 0, [PINK, YELLOW, LILAC, RED][i]); });
  };
  forts.mushroom = function (F) {
    F.box('block', 12, 0, 12, 12, 5, 12, CREAM);
    F.box('block', 9, 6, 9, 15, 6, 15, function (x, y, z) { return (x * 2 + z) % 5 === 1 ? CREAM : RED; });
    F.stand(12, 7, 12);
    [[10, 11], [14, 13], [11, 14], [13, 10], [9, 13]].forEach(function (p, i) { F.put('flowers', p[0], 0, p[1], 0, [YELLOW, PINK, BLUE, LILAC, RED][i]); });
  };
  forts.floating = function (F) {                                  /* a garden in the sky */
    var y; for (y = 0; y < 5; y++) F.temp(12, y, 12);
    F.box('block', 11, 5, 11, 13, 5, 13, TAN); F.box('block', 10, 6, 10, 14, 6, 14, GREEN);
    F.stand(12, 7, 12);
    [[10, 10], [14, 10], [10, 14], [14, 14]].forEach(function (p, i) { F.put('flowers', p[0], 7, p[1], 0, [PINK, YELLOW, RED, LILAC][i]); });
    F.put('flag', 12, 7, 10, 0, BLUE); F.put('lantern', 10, 7, 12); F.put('lantern', 14, 7, 12);
  };
  forts.maze = function (F) {                                      /* three rings, the gaps on opposite sides */
    F.yard(1); F.stand(12, 0, 12);
    [[3, 1, PINK], [5, -1, YELLOW], [7, 1, GREEN]].forEach(function (r) {
      F.ring('block', 12 - r[0], 0, 12 - r[0], 12 + r[0], 1, 12 + r[0], mix(r[2], CREAM));
      F.air(12 + r[1] * r[0], 0, 12, 12 + r[1] * r[0], 1, 12);
    });
    F.put('lantern', 16, 0, 11); F.put('lantern', 8, 0, 13); F.put('flowers', 13, 0, 14, 0, RED); F.put('flowers', 11, 0, 10, 0, LILAC);
  };

  /* a walled court with one door and one long corridor to it, the toys in the corridor */
  function corridor(F, toys) {
    F.yard(2); F.ring('block', 8, 0, 8, 16, 1, 16, mix(BLUE, LILAC)); F.stand(12, 0, 12);
    F.put('door', 8, 0, 12, 0, RED);
    F.box('block', 1, 0, 11, 7, 0, 11, [CREAM, YELLOW]); F.box('block', 1, 0, 13, 7, 0, 13, [CREAM, YELLOW]);
    toys.forEach(function (id, i) { F.put(id, 7 - i, 0, 12, NX); });
    F.put('lantern', 9, 0, 9); F.put('lantern', 15, 0, 15); F.put('flowers', 15, 0, 9, 0, PINK); F.put('flowers', 9, 0, 15, 0, YELLOW);
  }
  forts.corridorTramps = function (F) { corridor(F, ['tramp', 'tramp', 'tramp', 'tramp', 'tramp', 'tramp', 'tramp']); };
  forts.corridorMix = function (F) { corridor(F, ['tramp', 'honey', 'whoopee']); };

  /* ---------------- what a child builds on day one: loops drawn by hand, a roof tap, the first three toys ---------------- */
  forts.starterHouse = function (F) {
    F.ring('block', 9, 0, 9, 15, 0, 15, function (x, y, z) { return z === 9 ? YELLOW : x === 15 ? GREEN : z === 15 ? PINK : BLUE; });
    F.box('roof', 9, 1, 9, 15, 1, 15, RED);
    F.put('door', 9, 0, 12, 0, YELLOW); F.stand(13, 0, 12);
    F.put('block', 14, 2, 10, 0, CREAM); F.put('block', 14, 3, 10, 0, RED);                 /* chimney */
    F.box('block', 6, 0, 9, 7, 0, 9, LILAC); F.put('block', 7, 1, 9, 0, LILAC);             /* something that was going to be a tower */
    F.put('tramp', 8, 0, 12, NX); F.put('tramp', 10, 0, 12, NX); F.put('bath', 11, 0, 10);
    F.put('ramp', 16, 0, 14, NX, GREEN);
    [[8, 10, PINK], [8, 14, YELLOW], [7, 14, RED], [12, 16, PINK], [14, 16, LILAC], [12, 14, YELLOW]].forEach(function (p) { F.put('flowers', p[0], 0, p[1], 0, p[2]); });
  };

  /* two rooms under one roof, six toys; stand in the far one */
  forts.house6 = function (F) {
    F.ring('block', 7, 0, 7, 17, 0, 17, mix(CREAM, TAN, 4)); F.box('block', 12, 0, 8, 12, 0, 16, PINK);
    F.box('roof', 7, 1, 7, 17, 1, 17, BLUE); F.box('roof', 9, 2, 9, 15, 2, 15, BLUE); F.box('roof', 11, 3, 11, 13, 3, 13, BLUE); F.put('flag', 12, 4, 12, 0, RED);
    F.stand(14, 0, 12);
    F.put('door', 12, 0, 12, 0, YELLOW); F.put('door', 7, 0, 12, 0, RED); F.put('door', 10, 0, 17, 0, RED);
    [[7, 9], [7, 15], [17, 9], [17, 12], [17, 15], [9, 7], [15, 7], [14, 17]].forEach(function (p) { F.put('window', p[0], 0, p[1], 0, CREAM); });
    F.put('tramp', 8, 0, 12, NX); F.put('bath', 9, 0, 9); F.put('bath', 10, 0, 14); F.put('honey', 11, 0, 12); F.put('honey', 13, 0, 12); F.put('bed', 9, 0, 15);
    F.put('lantern', 11, 0, 8); F.put('lantern', 16, 0, 8); F.put('lantern', 16, 0, 16); F.put('lantern', 6, 0, 11); F.put('lantern', 9, 0, 18);
    [[6, 8, PINK], [6, 9, YELLOW], [6, 14, RED], [6, 15, PINK], [13, 18, LILAC], [14, 18, YELLOW], [15, 18, PINK]].forEach(function (p) { F.put('flowers', p[0], 0, p[1], 0, p[2]); });
  };

  /* a hollow 3x3 tower: walls to level h, a wide hat, a smaller one, a flag */
  function turret(F, x, z, y0, h, wall, hat, flag) {
    F.ring('block', x - 1, y0, z - 1, x + 1, y0 + h - 1, z + 1, wall);
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(function (d) { F.put('window', x + d[0], y0 + h - 1, z + d[1], 0, hat); });
    F.box('roof', x - 1, y0 + h, z - 1, x + 1, y0 + h, z + 1, hat); F.put('roof', x, y0 + h + 1, z, 0, hat); F.put('flag', x, y0 + h + 2, z, 0, flag);
  }
  /* wall-top teeth on every other cell of a ring at level y */
  function teeth(F, a, y, b, col) {
    for (var k = a; k <= b; k += 2) [[k, a], [k, b], [a, k], [b, k]].forEach(function (p) { F.put('block', p[0], y, p[1], 0, col); });
  }

  /* about 350 pieces: curtain wall, four hats, a court, a keep with two rooms */
  forts.castle = function (F) {
    F.yard(1);
    F.ring('block', 6, 0, 6, 18, 1, 18, mix(CREAM, TAN, 6)); teeth(F, 6, 2, 18, PINK);
    turret(F, 6, 6, 0, 4, mix(CREAM, TAN, 6), RED, YELLOW); turret(F, 6, 18, 0, 4, mix(CREAM, TAN, 6), RED, YELLOW);
    turret(F, 18, 6, 0, 3, mix(CREAM, TAN, 6), LILAC, PINK); turret(F, 18, 18, 0, 3, mix(CREAM, TAN, 6), LILAC, PINK);
    F.put('door', 6, 0, 12, 0, RED); F.box('block', 6, 1, 11, 6, 1, 13, RED); F.put('window', 6, 0, 9, 0, YELLOW); F.put('window', 6, 0, 15, 0, YELLOW);
    F.put('door', 12, 0, 18, 0, RED);
    /* the keep */
    F.ring('block', 9, 0, 9, 15, 0, 15, YELLOW); F.box('block', 12, 0, 10, 12, 0, 14, PINK);
    F.box('roof', 9, 1, 9, 15, 1, 15, BLUE); F.ring('block', 11, 2, 11, 13, 2, 13, YELLOW); F.put('window', 11, 2, 12, 0, PINK); F.put('window', 12, 2, 13, 0, PINK);
    F.box('roof', 11, 3, 11, 13, 3, 13, BLUE); F.put('roof', 12, 4, 12, 0, BLUE); F.put('flag', 12, 5, 12, 0, RED);
    F.put('door', 9, 0, 12, 0, RED); F.put('door', 12, 0, 12, 0, RED); F.stand(14, 0, 12);
    [[9, 10], [9, 14], [15, 10], [15, 12], [15, 14], [11, 15], [13, 15], [11, 9], [13, 9]].forEach(function (p) { F.put('window', p[0], 0, p[1], 0, CREAM); });
    F.put('tramp', 8, 0, 12, NX); F.put('glove', 7, 0, 13, NZ); F.put('soap', 7, 0, 10); F.put('honey', 10, 0, 12); F.put('whoopee', 13, 0, 12);
    F.put('bath', 10, 0, 10); F.put('bed', 11, 0, 14); F.put('soap', 12, 0, 17); F.put('honey', 8, 0, 16);
    /* the court and the way in */
    F.put('lantern', 5, 0, 11); F.put('lantern', 5, 0, 13); F.put('lantern', 11, 0, 10); F.put('lantern', 14, 0, 14); F.put('lantern', 14, 0, 10); F.put('lantern', 8, 0, 9);
    F.put('lantern', 13, 0, 19); F.put('lantern', 11, 0, 19); F.put('lantern', 16, 0, 16);
    [[4, 11, PINK], [4, 13, PINK], [3, 11, YELLOW], [3, 13, YELLOW], [16, 8, RED], [16, 10, PINK], [17, 9, YELLOW], [17, 12, LILAC], [16, 13, PINK], [10, 16, RED], [14, 16, YELLOW], [15, 17, PINK],
      [10, 8, LILAC], [12, 8, PINK], [14, 8, YELLOW]].forEach(function (p) { F.put('flowers', p[0], 0, p[1], 0, p[2]); });
  };

  function tree(F, x, z, col) {
    F.put('block', x, 0, z, 0, TAN); F.put('block', x, 1, z, 0, TAN);
    F.box('block', x - 1, 2, z, x + 1, 2, z, col); F.put('block', x, 2, z - 1, 0, col); F.put('block', x, 2, z + 1, 0, col); F.put('block', x, 3, z, 0, col);
  }
  /* a 5x5 hut with one door (side d) and a pointed roof */
  function hut(F, x, z, wall, hat, door) {
    F.ring('block', x - 2, 0, z - 2, x + 2, 0, z + 2, wall); F.box('roof', x - 2, 1, z - 2, x + 2, 1, z + 2, hat); F.box('roof', x - 1, 2, z - 1, x + 1, 2, z + 1, hat); F.put('roof', x, 3, z, 0, hat);
    SF.DIRS.forEach(function (d, i) { F.put(i === door ? 'door' : 'window', x + 2 * d[0], 0, z + 2 * d[1], 0, i === door ? RED : CREAM); });
  }
  /* about 1000 pieces: the whole island. The cakes are upstairs in the keep */
  forts.bigCastle = function (F) {
    F.yard(2); var wall = mix(CREAM, TAN, 6);
    F.ring('block', 2, 0, 2, 21, 1, 21, wall);
    for (var k = 4; k <= 19; k += 2) { F.put('block', k, 2, 2, 0, PINK); F.put('block', k + 1 > 19 ? 19 : k, 2, 21, 0, PINK); F.put('block', 2, 2, k, 0, PINK); F.put('block', 21, 2, k, 0, PINK); }
    turret(F, 2, 2, 0, 5, wall, RED, YELLOW); turret(F, 2, 21, 0, 5, wall, BLUE, PINK); turret(F, 21, 2, 0, 5, wall, LILAC, YELLOW); turret(F, 21, 21, 0, 5, wall, GREEN, PINK);
    /* gates: west (big), east, north, south */
    F.box('block', 2, 0, 10, 2, 3, 10, YELLOW); F.box('block', 2, 0, 14, 2, 3, 14, YELLOW); F.put('roof', 2, 4, 10, 0, RED); F.put('roof', 2, 4, 14, 0, RED);
    F.put('flag', 2, 5, 10, 0, BLUE); F.put('flag', 2, 5, 14, 0, BLUE); F.box('block', 2, 1, 11, 2, 1, 13, RED); F.air(2, 2, 11, 2, 2, 13);
    F.put('door', 2, 0, 12, 0, RED); F.put('door', 21, 0, 11, 0, RED); F.put('door', 12, 0, 2, 0, RED); F.put('door', 11, 0, 21, 0, RED);
    /* the keep: downstairs level 0, floor slab 1, upstairs 2, roof 3 */
    F.ring('block', 8, 0, 8, 16, 0, 16, YELLOW); F.box('block', 12, 0, 9, 12, 0, 15, PINK); F.box('block', 8, 1, 8, 16, 1, 16, TAN);
    F.ring('block', 8, 2, 8, 16, 2, 16, YELLOW); F.box('block', 12, 2, 9, 12, 2, 15, PINK); F.box('roof', 8, 3, 8, 16, 3, 16, BLUE);
    F.ring('block', 11, 4, 11, 13, 5, 13, YELLOW); [[12, 11], [12, 13], [11, 12], [13, 12]].forEach(function (p) { F.put('window', p[0], 5, p[1], 0, PINK); });
    F.box('roof', 11, 6, 11, 13, 6, 13, RED); F.put('flag', 12, 7, 12, 0, YELLOW);
    [[8, 8], [16, 8], [8, 16], [16, 16]].forEach(function (p) { F.put('block', p[0], 4, p[1], 0, RED); F.put('flag', p[0], 5, p[1], 0, PINK); });
    [0, 2].forEach(function (y) { [10, 14].forEach(function (a) { F.put('window', a, y, 8, 0, CREAM); F.put('window', a, y, 16, 0, CREAM); F.put('window', 8, y, a, 0, CREAM); F.put('window', 16, y, a, 0, CREAM); }); });
    F.put('door', 8, 0, 12, 0, RED); F.put('door', 16, 0, 12, 0, RED); F.put('door', 12, 0, 12, 0, RED); F.put('door', 12, 2, 12, 0, RED);
    F.put('ramp', 15, 0, 11, NZ, GREEN); F.put('ramp', 15, 1, 10, NZ, GREEN); F.put('block', 15, 0, 10, 0, GREEN); F.air(15, 1, 11, 15, 1, 12);   /* the stairs */
    F.stand(10, 2, 12);
    F.put('honey', 9, 0, 12); F.put('bath', 9, 0, 14); F.put('bed', 10, 0, 9); F.put('whoopee', 13, 0, 12); F.put('trapdoor', 13, 1, 12); F.put('bath', 14, 2, 15); F.put('honey', 11, 2, 12); F.put('bed', 13, 2, 9);
    F.box('rug', 9, 0, 10, 11, 0, 11, PINK); F.box('rug', 9, 2, 9, 11, 2, 10, LILAC); F.box('rug', 9, 2, 14, 11, 2, 15, LILAC);
    [[11, 0, 15], [13, 0, 9], [13, 0, 15], [9, 2, 13], [13, 2, 14], [15, 2, 9]].forEach(function (p) { F.put('lantern', p[0], p[1], p[2]); });
    /* bath-house and nap-hut, trees, flower beds, paths */
    hut(F, 5, 18, PINK, LILAC, NZ); F.put('bath', 5, 0, 18); F.put('lantern', 4, 0, 19); F.put('soap', 5, 0, 17); F.box('rug', 6, 0, 17, 6, 0, 19, BLUE);
    hut(F, 18, 5, GREEN, RED, NX); F.put('bed', 18, 0, 5); F.put('lantern', 19, 0, 4); F.put('whoopee', 17, 0, 5); F.box('rug', 17, 0, 6, 19, 0, 6, YELLOW);
    tree(F, 6, 6, GREEN); tree(F, 18, 18, GREEN); tree(F, 18, 14, PINK); tree(F, 11, 5, PINK); tree(F, 14, 19, GREEN);
    F.box('rug', 3, 0, 12, 7, 0, 12, [CREAM, PINK]); F.box('rug', 17, 0, 11, 20, 0, 11, [CREAM, PINK]);
    F.put('tramp', 7, 0, 12, NX); F.put('soap', 4, 0, 12); F.put('tramp', 18, 0, 11, PX); F.put('glove', 6, 0, 13, NZ); F.put('glove', 19, 0, 13, NZ);
    F.put('tramp', 12, 0, 4, NZ); F.put('honey', 11, 0, 19); F.put('pipe', 9, 0, 6, NZ); F.put('pipe', 9, 0, 19, PX);
    [[3, 11], [3, 13], [20, 10], [20, 13], [13, 3], [10, 3], [10, 20], [12, 20], [7, 7], [17, 17]].forEach(function (p) { F.put('lantern', p[0], 0, p[1]); });
    F.box('fence', 4, 0, 9, 6, 0, 9, CREAM); F.box('fence', 3, 0, 15, 4, 0, 15, CREAM); F.box('fence', 6, 0, 15, 7, 0, 15, CREAM); F.box('fence', 13, 0, 7, 15, 0, 7, CREAM);
    var beds = [PINK, YELLOW, RED, LILAC, BLUE];
    [[4, 10], [5, 10], [6, 10], [4, 14], [5, 14], [6, 14], [13, 6], [14, 6], [15, 6], [10, 7], [5, 7], [7, 5], [4, 6], [6, 4], [19, 16], [17, 19], [19, 19], [16, 18], [10, 17], [12, 17], [14, 17], [18, 10], [19, 9], [9, 17], [17, 10], [9, 4], [8, 4], [1, 11], [1, 13], [1, 10], [1, 14], [22, 10], [22, 13]]
      .forEach(function (p, i) { F.put('flowers', p[0], 0, p[1], 0, beds[i % 5]); });
  };
})();
