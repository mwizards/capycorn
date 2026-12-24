// Orange Squad: illustrated invader sprite sheets (art contract, see the design bible).
// Pure data: queues one entry per sprite id. All sheets face RIGHT; the engine flips for left.
// Cells are read left to right, top to bottom. anchor = feet point inside a cell (the body's
// centre of mass sits on anchor x; the lowest paw of a grounded frame sits on anchor y).
// Sheets are drawn at 2 sheet pixels per logical pixel (king: about 1.45), so they stay crisp at DPR 2.
(function () {
  var SQ = globalThis.SQ = globalThis.SQ || {};
  SQ.artQueue = SQ.artQueue || [];
  var DIR = 'assets/orange-squad/';

  // Spotted cub with the red bandana. 3x3 grid of 288x224 cells.
  // 0-5 gallop, 6 pounce wind-up (crouch), 7 pounce leap (paws out, airborne), 8 dizzy (sitting, swirly eyes, juice).
  SQ.artQueue.push({
    id: 'enemy.cub', src: DIR + 'enemy-cub.png', cell: [288, 224], anchor: [144, 214], drawHeight: 112,
    faces: 'right', priority: 10,
    anims: {
      run: { frames: [0, 1, 2, 3, 4, 5], fps: 12, loop: true },
      attack: { frames: [6, 7], fps: 6 },
      dizzy: { frames: [8], fps: 1 }
    }
  });

  // Sprinter: slim cheetah with blue goggles. 3x3 grid of 320x192 cells.
  // 0-5 flat-out sprint, 6 snatch (paw reaching out), 7 fleeing with an orange in its mouth, 8 dizzy.
  // 'carry' is an extra animation for a sprinter that has stolen a snack (falls back to run if unused).
  SQ.artQueue.push({
    id: 'enemy.sprinter', src: DIR + 'enemy-sprinter.png', cell: [320, 192], anchor: [160, 182], drawHeight: 96,
    faces: 'right', priority: 10,
    anims: {
      run: { frames: [0, 1, 2, 3, 4, 5], fps: 16, loop: true },
      attack: { frames: [6], fps: 8 },
      carry: { frames: [7], fps: 1, loop: true },
      dizzy: { frames: [8], fps: 1 }
    }
  });

  // Bruiser: stocky cheetah with steel shoulder guard and wooden shield. 4x2 grid of 320x240 cells.
  // 0-3 stomping walk, 4 wind-up warning (head low, paw scraping, steam puffs), 5-6 head-first charge, 7 dizzy.
  // 'windup' is an extra animation for the telegraph before a charge.
  SQ.artQueue.push({
    id: 'enemy.bruiser', src: DIR + 'enemy-bruiser.png', cell: [320, 240], anchor: [160, 230], drawHeight: 120,
    faces: 'right', priority: 10,
    anims: {
      run: { frames: [0, 1, 2, 3], fps: 7, loop: true },
      windup: { frames: [4], fps: 1, loop: true },
      charge: { frames: [5, 6], fps: 9, loop: true },
      dizzy: { frames: [7], fps: 1 }
    }
  });

  // Slinger: the cub in a green bandana with a wooden slingshot and an acorn pouch. 4x2 grid of 288x224 cells.
  // 0-3 trot (slingshot tucked in its strap), 4 aiming (band pulled back, acorn loaded, sitting up),
  // 5 release (band snapped forward, no acorn drawn: the game's projectile is the acorn), 6 dizzy, 7 idle (slingshot in mouth).
  // Slingshot fork (where the acorn projectile should start) on frames 4-5: about (+36, -55) logical px from the anchor, facing right.
  SQ.artQueue.push({
    id: 'enemy.slinger', src: DIR + 'enemy-slinger.png', cell: [288, 224], anchor: [144, 214], drawHeight: 112,
    faces: 'right', priority: 10,
    anims: {
      run: { frames: [0, 1, 2, 3], fps: 10, loop: true },
      attack: { frames: [4, 5], fps: 3 },
      idle: { frames: [7], fps: 1, loop: true },
      dizzy: { frames: [6], fps: 1 }
    }
  });

  // Cheetah King: gold crown, red cape. 4x3 grid of 400x320 cells, drawn about 190 logical px tall when standing.
  // 0-5 heavy stride, 6-7 proud idle (breathing), 8-9 roar (head back, then mouth wide open),
  // 10 charge (low, head down), 11 dizzy (flopped, juice-splattered, crown fallen OFF on the ground in front of him).
  SQ.artQueue.push({
    id: 'enemy.king', src: DIR + 'enemy-king.png', cell: [400, 320], anchor: [200, 308], drawHeight: 222,
    faces: 'right', priority: 10,
    anims: {
      idle: { frames: [6, 7], fps: 2, loop: true },
      run: { frames: [0, 1, 2, 3, 4, 5], fps: 10, loop: true },
      roar: { frames: [8, 9], fps: 4 },
      charge: { frames: [10], fps: 1, loop: true },
      dizzy: { frames: [11], fps: 1 }
    }
  });
})();
