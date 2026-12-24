/* =====================================================================
 * SNACK RALLY - modes.js : Quick Race and Snack Cup (DOM-free logic).
 * OWNER: UI lane. Loads in Node (dev/tests/modes.test.js) and the browser.
 * =====================================================================
 * SR.modes.quick.start(cfg)          one race: SR.game.start(cfg + mode 'quick')
 * SR.modes.cup                       a cup of SR.CUPS, picked with cfg.cup (default
 *                                    the Snack Cup): every track in its list
 *                                    that exists, in order, points per race.
 *   .start(cfg) -> bool              cfg as SR.game.start without track; starts
 *                                    race 1 (cfg.seed, if given, is offset per
 *                                    race so every race differs but replays)
 *   .next() -> bool                  start the next race (false = cup over;
 *                                    .active becomes false, points stay)
 *   .stop()                          abandon the cup (the player quit)
 *   .isLast()                        true while the last race is running
 *   .record(results, track) -> {key: points gained}   adds one race (called
 *                                    by the raceEnd listener; tests call it)
 *   .standings() -> [{key, racerId, name, human, player, points, wins,
 *                     places[8], last, place}]  sorted with tie-breaks
 *   .gained   {key: points from the last recorded race}
 *   .active, .index, .tracks, .points {key: total}, .races [{track,
 *   results:[{key, rank, points}]}], .base (the cfg)
 *   key = racer id for AI karts, 'P1' / 'P2' for humans.
 * Pure helpers (also used by ui.js and the tests):
 *   SR.modes.pointsFor(rank) -> 10 8 6 5 4 3 2 1 (0 past 8th)
 *   SR.modes.keyOf(result) -> key
 *   SR.modes.sortStandings(rows) -> rows sorted: points, then wins, then
 *        more 2nd places, 3rd places, ..., then the better place in the
 *        latest race, then humans before AI, then key (fully deterministic);
 *        sets row.place (1-based, shared on a perfect tie)
 *   SR.modes.gridOrder(standings|null, humanRacerIds) -> [AI racer ids]
 *        grid fill order for the sim (config.racers; slot 0 = front row):
 *        the AI with the FEWEST cup points start at the front, the cup
 *        leaders at the back (kid-friendly catch-up). Only racers already in
 *        the standings: race 1 picks the cup's rivals (the sim's seeded
 *        pickRivals, the roster is 10 for 8 karts) and the same 8 race every
 *        race. null when there are no standings yet.
 * Points are added on the sim's 'raceEnd' (never ignored while warping).
 * ===================================================================== */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};
  var M = SR.modes = SR.modes || {};
  var POINTS = SR.CUP_POINTS || [10, 8, 6, 5, 4, 3, 2, 1];

  M.pointsFor = function (rank) { return POINTS[rank - 1] || 0; };
  M.keyOf = function (r) { return r.human ? 'P' + ((r.player || 0) + 1) : r.racerId; };

  M.sortStandings = function (rows) {
    function sporting(a, b) {
      if (b.points !== a.points) return b.points - a.points;
      for (var i = 0; i < 8; i++) {
        var pa = (a.places && a.places[i]) || 0, pb = (b.places && b.places[i]) || 0;
        if (pb !== pa) return pb - pa;
      }
      return (a.last || 99) - (b.last || 99);
    }
    function cmp(a, b) {
      var sp = sporting(a, b);
      if (sp) return sp;
      if (!!a.human !== !!b.human) return a.human ? -1 : 1;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    }
    rows.sort(cmp);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], p = rows[i - 1];
      r.place = (p && sporting(p, r) === 0) ? p.place : i + 1;   /* a true tie shares the place */
    }
    return rows;
  };

  M.gridOrder = function (standings, humanRacerIds) {
    if (!standings || !standings.length) return null;
    var taken = humanRacerIds || [];
    var ai = standings.filter(function (s) { return !s.human && taken.indexOf(s.racerId) < 0; });
    /* fewest points first (front of the grid); among equals, the lower place first */
    ai = ai.slice().sort(function (a, b) { return a.points - b.points || (b.place || 0) - (a.place || 0); });
    var ids = ai.map(function (s) { return s.racerId; });
    /* only the cup's own rivals: the roster (10) is bigger than the grid (8), and the
     * racers left out of race 1 stay out, so the standings keep making sense. A seat
     * the standings cannot fill (should not happen) is filled by the sim (pickRivals). */
    return ids.length ? ids : null;
  };

  /* ------------------------------------------------------------ quick race */
  M.quick = { id: 'quick', name: 'Quick Race',
    start: function (cfg) {
      var c = {}; for (var k in (cfg || {})) c[k] = cfg[k];
      c.mode = 'quick'; c.racers = null;
      if (M.cup.active) M.cup.stop();
      return SR.game.start(c);
    } };

  /* ------------------------------------------------------------ snack cup */
  var cup = M.cup = { id: 'cup', name: 'Snack Cup', active: false, index: -1, tracks: [], points: {}, names: {},
    places: {}, last: {}, races: [], gained: {}, base: null };

  function humanRacers(cfg) {
    var p = cfg && cfg.players;
    if (Array.isArray(p)) return p.map(function (x) { return typeof x === 'string' ? x : x.racer; });
    var out = [];
    if (cfg && cfg.racer) out.push(cfg.racer);
    if (cfg && p >= 2 && cfg.racer2) out.push(cfg.racer2);
    return out;
  }

  /* the cup with this id (SR.CUPS); anything unknown is the first one, the Snack Cup */
  M.cupDef = function (id) { return SR.CUPS.filter(function (c) { return c.id === id; })[0] || SR.CUPS[0]; };
  cup.cupId = SR.CUPS[0].id;
  cup.reset = function () {
    cup.index = -1; cup.points = {}; cup.names = {}; cup.places = {}; cup.last = {}; cup.races = []; cup.gained = {};
  };
  cup.start = function (cfg) {
    cup.base = {}; for (var k in (cfg || {})) cup.base[k] = cfg[k];
    var def = M.cupDef(cup.base.cup);
    cup.cupId = def.id; cup.name = def.name;
    cup.tracks = def.tracks.filter(function (id) { return SR.tracks.has(id); });
    cup.reset();
    cup.active = true;
    return cup.next();
  };
  cup.next = function () {
    if (!cup.active) return false;
    cup.index++;
    if (cup.index >= cup.tracks.length) { cup.active = false; return false; }
    var cfg = {}; for (var k in cup.base) cfg[k] = cup.base[k];
    cfg.track = cup.tracks[cup.index]; cfg.mode = 'cup';
    if (cup.base.seed != null) cfg.seed = cup.base.seed + cup.index * 1013;
    var humans = SR.game && SR.game.config && SR.game.config.players ? humanRacers({ players: SR.game.config.players }) : humanRacers(cup.base);
    cfg.racers = cup.index > 0 ? M.gridOrder(cup.standings(), humans) : null;
    SR.game.start(cfg);
    return true;
  };
  cup.stop = function () { cup.active = false; };
  cup.isLast = function () { return cup.active && cup.index === cup.tracks.length - 1; };

  cup.record = function (results, track) {
    var gained = {}, rows = [];
    results.forEach(function (r) {
      var key = M.keyOf(r), pts = r.points != null ? r.points : M.pointsFor(r.rank);
      cup.points[key] = (cup.points[key] || 0) + pts;
      cup.names[key] = { racerId: r.racerId, name: r.name, human: !!r.human, player: r.human ? r.player : -1 };
      var pl = cup.places[key] || (cup.places[key] = [0, 0, 0, 0, 0, 0, 0, 0]);
      if (r.rank >= 1 && r.rank <= 8) pl[r.rank - 1]++;
      cup.last[key] = r.rank;
      gained[key] = pts;
      rows.push({ key: key, rank: r.rank, points: pts });
    });
    cup.races.push({ track: track || null, results: rows });
    cup.gained = gained;
    return gained;
  };

  cup.standings = function () {
    return M.sortStandings(Object.keys(cup.points).map(function (key) {
      var n = cup.names[key] || {}, pl = cup.places[key] || [];
      return { key: key, racerId: n.racerId, name: n.name, human: !!n.human, player: n.player, points: cup.points[key],
        wins: pl[0] || 0, places: pl.slice(), last: cup.last[key] || 0 };
    }));
  };

  var lastRecorded = null;
  SR.events.on('raceEnd', function (ev) {
    /* game logic: counted even while SR.game.warping */
    if (!cup.active || !SR.game || ev.race !== SR.game.race || !SR.game.config || SR.game.config.mode !== 'cup') return;
    if (lastRecorded === ev.race) return;
    lastRecorded = ev.race;
    cup.record(ev.results, ev.race.track && ev.race.track.id);
  });
})();
