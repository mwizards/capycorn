/* SNACK RALLY - racers.js : the cast. Data only.
 * Shape: see core.js header (RACER DEF). Stats 1..5.
 * colors.main = body/fur, second = clothing/second colour, accent = small
 * details (scarf, horn, collar, bandana), kart = kart body paint.
 * palette = the same four in order, for UI swatches and confetti. */
(function () {
  'use strict';
  var SR = globalThis.SR = globalThis.SR || {};

  function hex(h) {
    h = h.replace('#', '');
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }
  function racer(id, name, stats, c, extra) {
    var colors = { main: hex(c[0]), second: hex(c[1]), accent: hex(c[2]), kart: hex(c[3]) };
    var def = {
      name: name,
      stats: { speed: stats[0], accel: stats[1], handling: stats[2], weight: stats[3] },
      colors: colors,
      palette: [colors.main, colors.second, colors.accent, colors.kart]
    };
    for (var k in extra) def[k] = extra[k];
    SR.racers.register(id, def);
  }

  racer('capy', 'Capy', [3, 3, 3, 3], ['#a8703f', '#2f6fd1', '#e23b3b', '#f2c230'], {
    desc: 'capybara in aviator goggles, red polka-dot scarf, blue jacket',
    art: 'assets/capy-driver-sprite.png', voice: { pitch: 1.0, wobble: 0.2 }
  });
  racer('sparkle', 'Sparkle', [3, 5, 4, 1], ['#fbf7ff', '#ff7ac8', '#f7c843', '#9b6bff'], {
    desc: 'white unicorn, gold horn, rainbow mane',
    art: null, voice: { pitch: 1.6, wobble: 0.35 },
    mane: [hex('#ff5a5a'), hex('#ffa53a'), hex('#ffe04a'), hex('#5ad66b'), hex('#4aa8ff'), hex('#a46bff')]
  });
  racer('coincat', 'Coin Cat', [3, 4, 5, 2], ['#f29a3a', '#d8342f', '#f6c945', '#3fbf6a'], {
    desc: 'orange tabby, green eyes, red collar with a gold heart tag',
    art: 'assets/coin-cat-sprites-v3.png', voice: { pitch: 1.35, wobble: 0.5 }, eyes: hex('#4cc25a')
  });
  racer('momo', 'Momo', [2, 2, 3, 5], ['#d9b27a', '#3d6db5', '#f4e2b8', '#ff8a3d'], {
    desc: 'round sandy capybara in blue denim overalls',
    art: 'assets/moving-day/momo.png', voice: { pitch: 0.75, wobble: 0.15 }
  });
  racer('dash', 'Dash', [4, 4, 2, 2], ['#f2b640', '#d62f2f', '#3a2a1c', '#1fa0e0'], {
    desc: 'cheetah cub with spots and a red bandana',
    art: 'assets/cheetahs/normal.png', voice: { pitch: 1.25, wobble: 0.3 }
  });
  racer('boss', 'Boss', [4, 1, 2, 5], ['#e09a2a', '#3b2b20', '#f3e7c8', '#7b2fd0'], {
    desc: 'the big boss cheetah',
    art: 'assets/cheetahs/boss.png', voice: { pitch: 0.6, wobble: 0.1 }
  });
  racer('doodle', 'Doodle', [2, 5, 5, 1], ['#ffffff', '#2b2b3a', '#ff6fa8', '#5fd3e8'], {
    desc: 'a friendly white paper ghost with a crayon face',
    art: null, voice: { pitch: 1.45, wobble: 0.7 }
  });
  racer('squeak', 'Squeak', [4, 3, 3, 2], ['#9a9aa6', '#7a3fc2', '#ffb3c6', '#e8e14a'], {
    desc: 'grumpy grey mouse in a purple cape',
    art: 'assets/coin-cat-sprites-v3.png', voice: { pitch: 1.8, wobble: 0.25 }
  });
  racer('biscuit', 'Biscuit', [5, 3, 3, 3], ['#a5582c', '#3f9e45', '#f3e2bf', '#6dbb2f'], {
    desc: 'chestnut pony with a cream blaze, black mane, straw hat and a green checked neckerchief',
    art: null, voice: { pitch: 0.9, wobble: 0.3 }, hat: hex('#f2cf6e')
  });
  racer('waddles', 'Waddles', [2, 4, 5, 1], ['#ffd23a', '#2d5fc4', '#ff9a1f', '#74c8ff'], {
    desc: 'round yellow duckling with a big orange bill, a three-feather tuft and a blue sailor collar',
    art: null, voice: { pitch: 1.5, wobble: 0.45 }
  });
})();
