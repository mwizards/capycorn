// levels.js: the campaign. w x h cells, g = what the guests want. No DOM.
(function () {
  const GU = globalThis.GU;
  const t = (id, w, h, g, who, more) => Object.assign({ id, w, h, g, who }, more || {});
  const ROLL = 'roll', MADE = 'made', BIG = 'big';
  GU.PARTIES = [
    // ORANGE GROVE: 2s, 5s, then 3s and 4s
    [t('1a', 2, 2, [2, 2], 'waddles doodle'), t('1b', 3, 4, [4, 8], 'squeak capy'), t('1c', 4, 5, [5, 15], 'coincat waddles'), t('1d', 4, 5, [8, 12], 'coincat waddles'), ROLL,
      t('1e', 4, 6, [4, 8, 12], 'squeak doodle biscuit'), t('1f', 4, 6, [12, 12], 'momo capy', { same: true })],
    [t('2a', 5, 6, [30], 'waddles', { demo: true, pre: [[0, 'h', 5]] }), t('2b', 5, 7, [14, 21], 'sparkle doodle'), ROLL, t('2c', 3, 7, [9, 12], 'coincat biscuit'), MADE, t('2d', 5, 6, [4, 10, 16], 'squeak capy dash')],
    [t('3a', 4, 7, [12, 16], 'capy waddles'), t('3b', 5, 6, [10, 10, 10], 'momo capy coincat', { same: true }), ROLL, t('3c', 4, 5, [6, 6, 8], 'doodle squeak sparkle'), MADE, t('3d', 5, 8, [10, 12, 18], 'biscuit coincat dash')],
    [t('4a', 6, 7, [14, 28], 'doodle biscuit'), t('4b', 4, 9, [16, 20], 'sparkle waddles'), ROLL, t('4c', 6, 6, [8, 12, 16], 'squeak momo capy'), MADE, t('4d', 5, 9, [8, 12, 25], 'coincat dash boss')],
    // DUCK POND: 3s, 4s, 6 x 6
    [t('5a', 3, 10, [3, 27], 'squeak waddles'), t('5b', 6, 7, [18, 24], 'capy doodle'), ROLL, t('5c', 7, 7, [21, 28], 'biscuit sparkle'), MADE, t('5d', 5, 8, [4, 12, 24], 'squeak coincat boss')],
    [t('6a', 4, 10, [4, 36], 'squeak dash'), t('6b', 7, 8, [24, 32], 'momo waddles'), ROLL, t('6c', 6, 6, [18, 18], 'momo capy', { same: true }), MADE, t('6d', 7, 8, [6, 9, 16, 25], 'squeak doodle sparkle boss')],
    [t('7a', 7, 8, [28, 28], 'capy momo', { same: true }), t('7b', 6, 9, [24, 30], 'biscuit coincat'), ROLL, t('7c', 7, 7, [12, 16, 21], 'doodle waddles dash'), MADE, t('7d', 8, 8, [6, 9, 24, 25], 'squeak sparkle capy boss')],
    [t('8a', 8, 8, [12, 20, 32], 'coincat momo biscuit'), t('8b', 7, 9, [16, 20, 27], 'doodle dash waddles'), ROLL, t('8c', 6, 10, [8, 16, 36], 'squeak sparkle capy'), MADE, t('8d', 7, 9, [12, 15, 36], 'dash coincat boss')],
    // MOONLIGHT PICNIC: 6s, 7s, 8s, 9s
    [t('9a', 7, 10, [7, 63], 'squeak biscuit'), t('9b', 7, 8, [4, 10, 42], 'doodle sparkle capy'), ROLL, t('9c', 8, 8, [6, 10, 48], 'coincat waddles momo'), MADE, t('9d', 9, 9, [6, 12, 63], 'squeak dash boss')],
    [t('10a', 7, 9, [6, 8, 49], 'doodle squeak biscuit'), t('10b', 8, 9, [6, 10, 56], 'waddles coincat sparkle'), ROLL, t('10c', 6, 8, [12, 16, 20], 'capy momo dash'), MADE, t('10d', 9, 9, [12, 15, 54], 'doodle sparkle boss')],
    [t('11a', 8, 9, [4, 4, 64], 'momo capy waddles'), t('11b', 7, 8, [12, 16, 28], 'coincat biscuit dash'), ROLL, t('11c', 9, 10, [6, 12, 72], 'squeak doodle sparkle'), MADE, t('11d', 7, 8, [9, 12, 15, 20], 'squeak capy momo boss')],
    [t('12a', 9, 10, [4, 5, 81], 'squeak doodle biscuit'), t('12b', 8, 9, [15, 27, 30], 'coincat waddles capy'), ROLL, t('12c', 8, 9, [16, 20, 36], 'sparkle momo dash'), MADE, t('12d', 9, 10, [12, 14, 28, 36], 'squeak waddles capy boss')]
  ];
  GU.AFTER = [MADE, MADE, ROLL, MADE, MADE, BIG];                   // every party after the twelfth
  // big tables that need planning; the endless game deals them in turn
  GU.BIGS = [[6, 8, [12, 16, 20]], [7, 8, [9, 12, 15, 20]], [8, 9, [12, 16, 20, 24]], [7, 9, [18, 21, 24]], [7, 9, [12, 15, 16, 20]], [8, 8, [6, 15, 18, 25]], [8, 9, [12, 15, 20, 25]], [7, 8, [12, 16, 28]], [8, 9, [10, 15, 20, 27]], [9, 10, [12, 14, 28, 36]], [9, 9, [10, 14, 21, 36]], [8, 9, [16, 20, 36]]];
  const list = sv => sv.extra ? [MADE, MADE, ROLL, MADE, MADE] : GU.PARTIES[sv.party] || GU.AFTER;
  // the same save always gives the same course, so closing the page loses at most one jelly
  GU.nextCourse = sv => {                                           // {kind:'table'|'roll', spec, look?}
    const c = list(sv)[sv.course], rng = GU.rng(sv.seed + sv.n * 101 + sv.course * 7 + 1), table = spec => ({ kind: 'table', spec, look: GU.learn.tableLook(sv, spec) });
    const crowd = n => { const a = GU.WHO.slice(0, 9); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
    if (c === ROLL) return { kind: 'roll', spec: Object.assign({ who: crowd(9) }, GU.learn.roll(sv, rng)) };
    if (c === MADE) { const s = GU.solve.make(GU.learn.want(sv, rng), 2 + sv.ease, sv.party < 4 ? 50 : sv.party < 8 ? 72 : 100, rng); s.who = crowd(s.g.length); return table(s); }
    if (c === BIG) { const b = GU.BIGS[(sv.party - 12) % GU.BIGS.length]; return table({ id: 'big' + (sv.party - 12) % GU.BIGS.length, w: b[0], h: b[1], g: b[2], who: crowd(b[2].length - 1).concat('boss') }); }
    return table(Object.assign({}, c, { who: c.who.split(' ') }));
  };
  // call once when a table or roll is done; true = that was the end of a party
  GU.courseDone = (sv, X, burp) => {
    if (X.kind === 'roll') sv.lastS = X.S; else GU.learn.after(sv, burp, X.misses);
    if (++sv.course < list(sv).length) return false;
    sv.course = 0; sv.asked = []; sv.n++;
    const gate = sv.party === 3 || sv.party === 7;                   // before a new place: is this one solid enough?
    if (gate && sv.extra < 3 && !GU.learn.ready(sv)) { sv.extra++; return true; }
    sv.extra = 0; sv.party += sv.ease === 2 && (sv.party === 1 || sv.party === 5) && GU.learn.ready(sv) ? 2 : 1; return true;   // a flying child skips one party
  };
})();
