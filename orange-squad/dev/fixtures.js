/* ORANGE SQUAD — dev/fixtures.js (dev only; never listed in orange-squad.html).
   FROZEN copies of the skeleton's stub maps and missions under the ids 'core.picnic' and 'core.grove', so the core
   engine tests (dev/tests/core.test.js, gate.test.js) keep testing the ENGINE while the Missions lane rewrites the
   real 'picnic' and 'grove'. Loaded by dev/test.js after the lane files. Do not edit to make a test pass.
   The actors (cub, weapons, towers, bot) are the live lane definitions on purpose: a lane change that makes these
   tiny missions unwinnable for the bot on chill is a real regression.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};

  SQ.maps.register('core.picnic', {
    name: 'Sunny Meadow', theme: 'meadow',
    rows: [
      '....................................',
      '.P.............P.................P..',
      '.........P..........................',
      '....................................',
      '......................,,...~~~......',
      '..P............T..........~~~~~.....',
      '..............T..........~~www~~....',
      '.......===..............~~wwwww~~...',
      '.......=====........T...~~wwwww~~...',
      '.P......=o===...........~~wwwww~~o..',
      '..........====...........~~www~~....',
      '............===...........~~~~~.....',
      '.....,,......===.....b.....~~~......',
      '........b....====..............b....',
      '...#........P.===.......T.........P.',
      '..##...........===...k..............',
      '..###...........===.................',
      '..##.............==.......P...,,....',
      '.......b.....o......................',
      '....................=...............',
      '.....................=...b........P.',
      '...PPPPPPPP....k.....ff.............',
      '...P......P.T..........o..,,........',
      '...P......P.............=..,........',
      '..........P.....b........=....T.....',
      '......T...c...............=.........',
      '..........c,.......b.......==.......',
      '.....T....P.,.........###...==......',
      '..........P...........###....==.....',
      '..........P....................=....',
      '.P............P...P..............P..',
      '....................................'
    ],
    objects: [
      { type: 'palace', x: 18.5, y: 18.5 },
      { type: 'portal', id: 'p1', x: 6.5, y: 6.5 },
      { type: 'heroStart', x: 21.5, y: 19.5 },
      { type: 'heroStart', x: 19.5, y: 21.5 },
      { type: 'pad', x: 15.5, y: 19.5, tower: 'snacker' },
      { type: 'hideout', x: 23.5, y: 17.5 },
      { type: 'hideout', x: 23.5, y: 11.5 },
      { type: 'hideout', x: 6.5, y: 14.5 },
      { type: 'hideout', x: 7.5, y: 24.5 },
      { type: 'spawn', name: 'nw', x: 0.5, y: 3.5 },
      { type: 'spawn', name: 'ne', x: 35.5, y: 0.5 },
      { type: 'spawn', name: 'se', x: 35.5, y: 31.5 },
      { type: 'spawn', name: 'sw', x: 0.5, y: 31.5 },
      { type: 'secret', name: 'grove', x: 6.5, y: 25.5, r: 1.8 },
      { type: 'secret', name: 'pond', x: 28.5, y: 8.5, r: 4.4 },
      { type: 'secret', name: 'rocks', x: 1.5, y: 16.5, r: 1.2 },
      { type: 'pickup', item: 'power', x: 7.5, y: 26.5 },
      { type: 'pickup', item: 'shield', x: 1.5, y: 16.5 },
      { type: 'pickup', item: 'orange', x: 24.5, y: 6.5 }, { type: 'pickup', item: 'orange', x: 24.5, y: 10.5 },
      { type: 'pickup', item: 'orange', x: 32.5, y: 6.5 }, { type: 'pickup', item: 'orange', x: 32.5, y: 10.5 },
      { type: 'pickup', item: 'orange', x: 28.5, y: 4.5 }, { type: 'pickup', item: 'orange', x: 28.5, y: 12.5 }
    ]
  });

  SQ.maps.register('core.grove', {
    name: 'Orange Grove', theme: 'grove',
    rows: [
      '.............ww...................',
      '.P.....P.....ww.....P...........P.',
      '...P.........ww...................',
      '.............ww........o..........',
      '.....PPPPP...HH...................',
      '.........P...ww...................',
      '.P.......c...ww..P......====......',
      '.....o.......ww........=====......',
      '.............ww.......====........',
      '..........b..~~......====.....b...',
      '...................=====..........',
      '..................====............',
      '....T.T.T.T......====.......##....',
      '................====........##....',
      '..............====..........##....',
      '....T.T.T.T..=====................',
      '...........=====.....fffff........',
      '..........====.b..................',
      '........=====.....................',
      '.......=====........T..T..T..T....',
      '.....===b=.......###...........P..',
      '....====.........###..............',
      '....===.....o....###......b.......',
      '....==............................',
      '..................................',
      '..................................',
      '..P......P................P.....P.',
      '..................................'
    ],
    objects: [
      { type: 'heroStart', x: 4.5, y: 23.5 },
      { type: 'heroStart', x: 6.5, y: 24.5 },
      { type: 'portal', id: 'p1', x: 26.5, y: 4.5, hp: 60 },
      { type: 'cage', friend: 'momo', x: 30.5, y: 16.5 },
      { type: 'hideout', x: 7.5, y: 21.5 },
      { type: 'hideout', x: 15.5, y: 11.5 },
      { type: 'hideout', x: 30.5, y: 3.5 },
      { type: 'zone', name: 'camp', x: 19, y: 9, w: 9, h: 7 },
      { type: 'spawn', name: 'nw', x: 0.5, y: 0.5 },
      { type: 'spawn', name: 'ne', x: 33.5, y: 0.5 },
      { type: 'spawn', name: 'se', x: 33.5, y: 27.5 },
      { type: 'secret', name: 'nook', x: 7.5, y: 2.5, r: 1.5 },
      { type: 'secret', name: 'bridge', x: 13.5, y: 4.5, r: 1.2 },
      { type: 'pickup', item: 'power', x: 7.5, y: 2.5 },
      { type: 'pickup', item: 'weaponCrate', x: 7.5, y: 13.5 },
      { type: 'pickup', item: 'magnet', x: 13.5, y: 4.5 }
    ]
  });
})();
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};

  SQ.missions.register('core.picnic', {
    name: 'Picnic Panic', type: 'defence', map: 'core.picnic', snacks: 10, startOranges: 8, intro: 2,
    waves: [
      { delay: 4, groups: [{ from: 'portal', enemies: { cub: 4 }, interval: 0.7 }], reward: { oranges: 4 } },
      { delay: 12, groups: [{ from: 'portal', enemies: { cub: 5 }, interval: 0.6 }, { from: 'edge', enemies: { cub: 3 }, delay: 4 }], reward: { oranges: 5 } },
      { delay: 12, groups: [{ from: 'portal', enemies: { cub: 6 }, interval: 0.5 }, { from: 'edge:corner', enemies: { cub: 3 }, delay: 2 },
        { from: 'edge', enemies: { cub: 3 }, delay: 9 }], reward: { oranges: 6 } },
      { delay: 14, banner: 'Last wave!', groups: [{ from: 'portal', enemies: { cub: 7 }, interval: 0.45 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 3 },
        { from: 'edge:right', enemies: { cub: 3 }, delay: 8 }, { from: 'edge', enemies: { cub: 4 }, delay: 14 }], reward: { oranges: 6 } }
    ]
    // objectives default for defence: protect the snacks + survive every wave
  });

  SQ.missions.register('core.grove', {
    name: 'Grove Push', type: 'assault', map: 'core.grove', snacks: 0, startOranges: 0, intro: 2,
    objectives: [{ type: 'destroyAll', of: 'portal' }],
    raids: { first: 12, every: [20, 28], size: [2, 3], types: { cub: 1 }, grow: 0.3, max: 6 },
    triggers: [
      { zone: 'camp', banner: 'Ambush!', groups: [{ from: 'edge', enemies: { cub: 3 } }], checkpoint: true }
    ],
    // a few guards wait at the camp; they only chase heroes they can see, then walk home
    init: function (state) {
      [[22.5, 12.5], [24.5, 11.5], [23.5, 14.5], [25.5, 13.5]].forEach(function (p) { SQ.sim.spawnEnemy(state, 'cub', p[0], p[1], { from: 'camp' }); });
    }
  });
})();
