/* =====================================================================
 * SNACK FORT - progress.js : what a save knows. DOM-free, deterministic.
 * =====================================================================
 * P = SF.progress.create()            {v, slot 0..2, muted, forts:[3 of FORTSAVE|null], bad:false}
 * P = SF.progress.load(textOrObject)  never throws. P.bad = true when anything had to be thrown
 *                                     away (game.js then keeps the old text under '.bak').
 * P.json() -> string                  SF.progress.newFort(seed, skipTutorial) -> FORTSAVE
 * FORTSAVE = the contract's fields plus:
 *   own  {id:n}  copies ever received (stock = own - placed), so caps and lost copies heal by themselves
 *   gift {..}    a present that was earned but not opened yet (survives closing the page) | null
 *   best         highest raid night on which every cupcake was kept (0 = none yet)
 *   tut          0 draw, 1 door, 2 first present, 3 try a toy, 4 moon, 5 first night, 9 done (SF.progress.TUT)
 *   todo         the step the child had reached when the first moon was rung early: day 2 goes on from there (9 = nothing left)
 *   late         how many late surprises (one new colour, or a hat) were given: from dawn 16 on, every second dawn a surprise instead of a toy, and every dawn once the toy box is full
 * unlocked(fs)  piece ids in tray order (starter toys hide until the first present, tut 3)
 * colors(fs)    how many of SF.COLORS may be used    hats(fs) -> ['crown', ...] earned so far
 * starter(fs) -> GIFT   the first-day present (2 trampolines, 1 bath)
 * dawn(fs, result|null) -> GIFT = {unlock:[ids], yard:n|null, colors:n|null (new totals, null = no change),
 *                hat:id|null, choices:[0..3 toy ids], copies:n, help, start:{id:copies}}
 *                choices only lists toys that can still take a copy, so it can be shorter than 3. empty(gift) = nothing in it: no box
 * choose(fs, id, copies) -> copies really added (pipes come as pairs: one copy = 2 ends)
 * sticker(fs, 'tramp>honey') -> true when new (order does not matter; stored in SF.TOYS order; +1 of the 2nd toy)
 * pairs -> the 36 keys in book order    pairKey('honey>tramp') -> 'tramp>honey' | null
 * nightList(night, help, rng, dare) -> [raiderId]     tonight(fs) -> the same list the raid will use
 * reconcile(fs, fort)  stock := own - toys standing in the fort
 * migrate[v] = fn(rawObject) -> rawObject of version v+1   (hook for later save versions)
 * ===================================================================== */
(function () {
  'use strict';
  var SF = globalThis.SF = globalThis.SF || {};
  var TUT = { DRAW: 0, DOOR: 1, PRESENT: 2, TOY: 3, MOON: 4, NIGHT: 5, DONE: 9 };
  var HATS = Object.keys(SF.DAWNS).filter(function (d) { return SF.DAWNS[d].hat; }).map(function (d) { return { id: SF.DAWNS[d].hat, dawn: +d }; });
  var MAX_LIST = 14, MAX_HELP = 3, migrate = {};
  /* the late surprises, one at a time: these colours (numbers 18, 19, ... of SF.COLORS) and, in between, a party hat */
  var MORE = [[0.92, 0.20, 0.27], [1.0, 0.58, 0.16], [0.68, 0.88, 0.26], [0.14, 0.66, 0.66], [0.98, 0.32, 0.62], [0.24, 0.42, 0.88], [1.0, 0.93, 0.28], [0.52, 0.28, 0.78],
    [0.20, 0.60, 0.33], [0.50, 0.96, 0.82], [0.99, 0.99, 0.98], [0.88, 0.66, 0.18], [0.64, 0.22, 0.44], [0.17, 0.17, 0.22]];
  var LATE = 16, HAT_AT = 4, PARTY = 'party', FIRST = SF.COLORS.length;
  MORE.forEach(function (c) { SF.COLORS.push(c); });
  var SURPRISES = MORE.length + 1;

  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function int(v, a, b, d) { return typeof v === 'number' && isFinite(v) ? SF.clamp(Math.floor(v), a, b) : d; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isToy(id) { return typeof id === 'string' && SF.TOYS.indexOf(id) >= 0; }
  function ends(id) { return id === 'pipe' ? 2 : 1; }

  /* ---------------- the Boing Book ---------------- */
  var pairs = [];
  SF.TOYS.forEach(function (a, i) { SF.TOYS.slice(i + 1).forEach(function (b) { pairs.push(a + '>' + b); }); });
  function pairKey(p) {
    var s = String(p).split('>'), a = SF.TOYS.indexOf(s[0]), b = SF.TOYS.indexOf(s[1]);
    if (s.length !== 2 || a < 0 || b < 0 || a === b) return null;
    return a < b ? s[0] + '>' + s[1] : s[1] + '>' + s[0];
  }

  /* ---------------- unlocks ---------------- */
  function unlocked(fs) {
    var early = fs.dawns < 1 && fs.tut < TUT.TOY;
    return SF.TRAY.filter(function (id) { var p = SF.P[id]; return p.dawn <= fs.dawns && !(early && p.toy); });
  }
  function colors(fs) { var n = 8; for (var d in SF.DAWNS) if (SF.DAWNS[d].colors && +d <= fs.dawns) n += SF.DAWNS[d].colors; n = Math.min(n, FIRST); var x = fs.late || 0; return n < FIRST ? n : Math.min(n + x - (x >= HAT_AT ? 1 : 0), SF.COLORS.length); }
  function yardAt(dawns) { var y = 0; for (var d in SF.DAWNS) if (SF.DAWNS[d].yard && +d <= dawns) y = Math.max(y, SF.DAWNS[d].yard); return y; }
  function hats(fs) { return HATS.filter(function (h) { return h.dawn <= fs.dawns; }).map(function (h) { return h.id; }).concat((fs.late || 0) >= HAT_AT ? [PARTY] : []); }

  function give(fs, id, n) {
    var own = fs.own[id] || 0, add = Math.max(0, Math.min(n, SF.P[id].max - own));
    fs.own[id] = own + add; fs.stock[id] = (fs.stock[id] || 0) + add;
    return add;
  }
  /* every unlocked toy that was never handed out gets its starting copies (also heals old saves) */
  function handOut(fs) {
    var got = {};
    unlocked(fs).forEach(function (id) { if (SF.P[id].toy && !has(fs.own, id)) { fs.own[id] = 0; got[id] = give(fs, id, SF.P[id].start); } });
    return got;
  }
  function gift(fs, unlock, start) { return { unlock: unlock, yard: null, colors: null, hat: null, choices: [], copies: 0, help: fs.help, start: start }; }

  function newFort(seed, skip) {
    var fs = { seed: seed >>> 0, dawns: 0, raidNight: 1, help: 0, perfect: 0, yard: 0, stock: {}, own: {}, book: [], hat: null, cells: null, pipes: [], best: 0,
      tut: skip ? TUT.DONE : TUT.DRAW, todo: TUT.DONE, dare: 0, late: 0, gift: null };
    handOut(fs);
    return fs;
  }
  function starter(fs) {
    if (fs.tut < TUT.TOY) fs.tut = TUT.TOY;
    var got = handOut(fs);
    return gift(fs, SF.TRAY.filter(function (id) { return has(got, id); }), got);
  }

  function dawn(fs, result) {
    var before = unlocked(fs), col0 = colors(fs), yard0 = fs.yard, n = fs.dawns + 1;
    fs.dawns = n;
    fs.tut = n === 1 && fs.todo < TUT.MOON ? fs.todo : TUT.DONE; fs.todo = TUT.DONE;     /* the moon was rung early: the hand is still there tomorrow */
    var copies = 1;
    if (result) {
      var kept = int(result.kept, 0, SF.CAKES, 0);
      copies = kept >= SF.CAKES ? 2 : 1;
      fs.dare = SF.nextDare(fs.dare, fs.raidNight, SF.CAKES - kept);
      if (kept >= SF.CAKES) {
        fs.best = Math.max(fs.best, fs.raidNight);
        if (++fs.perfect >= 2) { fs.perfect = 0; fs.help = Math.max(0, fs.help - 1); }
      } else { fs.perfect = 0; if (SF.CAKES - kept >= 6) fs.help = Math.min(MAX_HELP, fs.help + 1); }
      fs.raidNight++;
    }
    fs.yard = Math.max(fs.yard, yardAt(n));
    var got = handOut(fs), g = gift(fs, unlocked(fs).filter(function (id) { return before.indexOf(id) < 0 || has(got, id); }), got), row = SF.DAWNS[n];
    if (fs.yard !== yard0) g.yard = fs.yard;
    if (row && row.hat) { g.hat = row.hat; fs.hat = row.hat; }
    /* three different toys, rarest first more often, so the toy box stays varied */
    var rng = new SF.RNG(SF.hash(fs.seed + ':gift:' + n));
    g.choices = rng.shuffle(unlocked(fs).filter(function (id) { return SF.P[id].toy && fs.own[id] < SF.P[id].max; }))
      .map(function (id) { return [id, fs.own[id] / ends(id) + rng.next() * 3]; }).sort(function (a, b) { return a[1] - b[1]; }).slice(0, 3).map(function (a) { return a[0]; });
    var room = 0; unlocked(fs).forEach(function (id) { if (SF.P[id].toy) room += (SF.P[id].max - fs.own[id]) / ends(id); });
    g.copies = room < 12 ? 1 : copies;                         /* the last few come one by one, so there is a reason to open the box for longer */
    if (n >= LATE && fs.late < SURPRISES && (!g.choices.length || n % 2 === 0)) { g.choices = []; if (++fs.late === HAT_AT) g.hat = fs.hat = PARTY; }
    if (colors(fs) !== col0) g.colors = colors(fs);
    fs.gift = empty(g) ? null : g;
    return g;
  }
  function empty(g) { return !g || !(g.choices.length || g.unlock.length || g.yard || g.colors || g.hat); }
  function choose(fs, id, copies) {
    if (!isToy(id) || unlocked(fs).indexOf(id) < 0) return 0;
    var n = int(copies, 0, 8, fs.gift ? fs.gift.copies : 1);
    fs.gift = null;
    return give(fs, id, n * ends(id));
  }
  function sticker(fs, pair) {
    var k = pairKey(pair), b = String(pair).split('>')[1];
    if (!k || fs.book.indexOf(k) >= 0) return false;
    fs.book.push(k);
    if (unlocked(fs).indexOf(b) >= 0) give(fs, b, ends(b));
    return true;
  }
  function reconcile(fs, fort) {
    var n = {}, i, p;
    for (i = 0; i < fort.id.length; i++) if (fort.id[i] && (p = SF.PIECES[fort.id[i]]) && p.toy) n[p.id] = (n[p.id] || 0) + 1;
    SF.TOYS.forEach(function (id) {
      if (!has(fs.own, id) && !n[id]) return;
      fs.own[id] = Math.max(fs.own[id] || 0, n[id] || 0);
      fs.stock[id] = fs.own[id] - (n[id] || 0);
    });
  }

  /* ---------------- who comes tonight ---------------- */
  function counts(night, rng) {
    if (night < SF.NIGHTS.length) { var c = SF.NIGHTS[night].slice(); while (c.length < 5) c.push(0); return c; }
    var price = [1, 2, 2, 3, 6], n = [0, 0, 0, 0, 0], total = 0, B = Math.min(34, 20 + Math.floor((night - 15) / 2));
    function buy(k) { if (total >= MAX_LIST || price[k] > B) return false; n[k]++; total++; B -= price[k]; return true; }
    if (night % 5 === 0) buy(4);
    var focus = [1, 2, 3, 0][(night - 16) % 4], stop = B - Math.floor(B / 2);
    while (B - price[focus] >= stop && buy(focus)) { /* half goes to the focus type */ }
    while (total < MAX_LIST && B > 0) { var can = [0, 1, 2, 3].filter(function (k) { return price[k] <= B; }); if (!can.length || !buy(rng.pick(can))) break; }
    return n;
  }
  function nightList(night, help, rng, dare) {
    night = Math.max(1, Math.floor(night) || 1); rng = rng || new SF.RNG('night' + night);
    var n = counts(night, rng), total = n.reduce(function (a, b) { return a + b; }, 0), k, i;
    /* quiet help: one fewer of whoever there are most of (the trickier kind on ties); the Boss always comes */
    for (help = SF.clamp(Math.floor(help) || 0, 0, MAX_HELP); help > 0 && total > 1; help--) {
      k = 0; for (i = 1; i < 4; i++) if (n[i] && n[i] >= n[k]) k = i;
      if (!n[k]) break;
      n[k]--; total--;
    }
    /* and the other way round: the better it goes, the more of them dare to come */
    SF.dareMore(night, dare, total).forEach(function (id) { n[SF.RAIDER_IDS.indexOf(id)]++; total++; });
    var out = [];
    for (k = 0; k < 4; k++) for (i = 0; i < n[k]; i++) out.push(SF.RAIDER_IDS[k]);
    rng.shuffle(out);
    /* an easy one opens the night, the Boss makes his entrance in the middle */
    i = out.indexOf('tiptoe'); if (i > 0) { out[i] = out[0]; out[0] = 'tiptoe'; }
    for (i = 0; i < n[4]; i++) out.splice(Math.ceil(out.length / 2), 0, 'boss');
    return out;
  }
  function tonight(fs) { return nightList(fs.raidNight, fs.help, new SF.RNG(SF.hash(fs.seed + ':night:' + fs.raidNight)), fs.dare); }

  /* ---------------- save and load ---------------- */
  function cleanGift(g, fs) {
    if (!isObj(g) || !Array.isArray(g.choices)) return null;
    var open = unlocked(fs), c = g.choices.filter(function (id, i, a) { return isToy(id) && open.indexOf(id) >= 0 && a.indexOf(id) === i && (fs.own[id] || 0) < SF.P[id].max; }).slice(0, 3);
    var out = gift(fs, (Array.isArray(g.unlock) ? g.unlock : []).filter(function (id) { return open.indexOf(id) >= 0; }), {});
    out.choices = c; out.copies = int(g.copies, 1, 2, 1);
    out.yard = g.yard === 1 || g.yard === 2 ? g.yard : null; out.colors = g.colors ? colors(fs) : null; out.hat = hats(fs).indexOf(g.hat) >= 0 ? g.hat : null;
    if (isObj(g.start)) SF.TOYS.forEach(function (id) { if (g.start[id] > 0) out.start[id] = int(g.start[id], 0, 8, 0); });
    return empty(out) ? null : out;
  }
  function cleanFort(o, slot) {
    if (!isObj(o)) return null;
    var fs = newFort(int(o.seed, 0, 4294967295, SF.hash('slot' + slot)), true), k;
    /* fields this version does not know (grid.encode may add some) travel along untouched */
    for (k in o) if (has(o, k) && !has(fs, k) && k !== '__proto__') fs[k] = o[k];
    fs.dawns = int(o.dawns, 0, 1e6, 0); fs.raidNight = int(o.raidNight, 1, 1e6, 1); fs.help = int(o.help, 0, MAX_HELP, 0); fs.perfect = int(o.perfect, 0, 1, 0);
    fs.yard = Math.max(int(o.yard, 0, 2, 0), yardAt(fs.dawns)); fs.best = int(o.best, 0, 1e6, 0);
    fs.dare = int(o.dare, 0, SF.DARE.max, 0); fs.late = fs.dawns >= LATE ? int(o.late, 0, SURPRISES, 0) : 0; fs.todo = int(o.todo, 0, 9, TUT.DONE);
    fs.tut = fs.dawns > 1 ? TUT.DONE : int(o.tut, 0, 9, TUT.DONE);
    if (fs.tut > TUT.NIGHT) fs.tut = TUT.DONE;
    fs.stock = {}; fs.own = {};
    SF.TOYS.forEach(function (id) {
      var m = SF.P[id].max, s = isObj(o.stock) ? int(o.stock[id], 0, m, -1) : -1, w = isObj(o.own) ? int(o.own[id], 0, m, -1) : -1;
      if (s < 0 && w < 0) return;
      fs.own[id] = Math.max(s, w); fs.stock[id] = s < 0 ? w : s;
    });
    handOut(fs);
    fs.book = [];
    if (Array.isArray(o.book)) o.book.forEach(function (p) { var q = typeof p === 'string' && pairKey(p); if (q && fs.book.indexOf(q) < 0) fs.book.push(q); });
    fs.hat = hats(fs).indexOf(o.hat) >= 0 ? o.hat : null;
    fs.cells = typeof o.cells === 'string' || isObj(o.cells) || Array.isArray(o.cells) ? o.cells : null;
    fs.pipes = Array.isArray(o.pipes) ? o.pipes : [];
    fs.gift = cleanGift(o.gift, fs);
    return fs;
  }

  function create() {
    return { v: SF.VERSION, slot: 0, muted: false, forts: [null, null, null], bad: false,
      json: function () { return JSON.stringify({ v: this.v, slot: this.slot, muted: this.muted, forts: this.forts }); } };
  }
  function load(src) {
    var P = create(), o = src;
    if (src == null || src === '') return P;
    try {
      if (typeof src === 'string') o = JSON.parse(src);
      if (!isObj(o)) throw new Error('not a save');
      for (var v = int(o.v, 0, 1e6, SF.VERSION), hops = 0; v < SF.VERSION && hops < 100; v++, hops++) if (migrate[v]) o = migrate[v](o);
      if (!isObj(o)) throw new Error('bad migration');
      if (o.v > SF.VERSION) P.bad = true;              /* from a newer game: use what we know, keep the original */
      P.slot = int(o.slot, 0, 2, 0); P.muted = o.muted === true;
      if (!Array.isArray(o.forts)) { P.bad = true; return P; }
      for (var i = 0; i < 3; i++) {
        if (o.forts[i] == null) continue;
        try { P.forts[i] = cleanFort(o.forts[i], i); } catch (e) { P.forts[i] = null; }
        if (!P.forts[i]) P.bad = true;
      }
    } catch (e) { P = create(); P.bad = true; }
    return P;
  }

  SF.progress = { TUT: TUT, HATS: HATS, create: create, load: load, migrate: migrate, newFort: newFort, unlocked: unlocked, colors: colors, hats: hats, starter: starter,
    dawn: dawn, empty: empty, choose: choose, sticker: sticker, pairs: pairs, pairKey: pairKey, nightList: nightList, tonight: tonight, reconcile: reconcile };
})();
