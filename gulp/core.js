// core.js: namespace, constants, seeded random, save. No DOM.
(function () {
  const GU = globalThis.GU = globalThis.GU || {};
  GU.WHO = ['capy', 'waddles', 'doodle', 'coincat', 'sparkle', 'squeak', 'biscuit', 'momo', 'dash', 'boss'];
  GU.SAVE = 'gulp.v1';
  // small seeded generator: same seed, same table, so a reload brings the same jelly back
  GU.rng = seed => { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  GU.pick = (a, r) => a[Math.floor(r() * a.length)];
  GU.fact = (a, b) => (a < 2 || b < 2 || a > 9 || b > 9) ? null : Math.min(a, b) + 'x' + Math.max(a, b);
  // n = parties played (the clock for bringing facts back), party = place in the campaign, extra = practice parties before a new place
  GU.fresh = seed => ({ v: 1, seed: seed >>> 0, n: 0, party: 0, course: 0, extra: 0, ease: 0, run: 0, lastS: 0, asked: [], facts: {}, taught: {}, mute: false, secret: null });
  GU.load = txt => { try { const s = JSON.parse(txt); if (!s || s.v !== 1 || !(s.party >= 0) || !(s.course >= 0) || !(s.n >= 0) || typeof s.facts !== 'object' || !s.facts) return null; return Object.assign(GU.fresh(s.seed || 1), s); } catch (e) { return null; } };
})();
