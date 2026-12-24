// Orange Squad: illustrated hero, blaster and UI art (art contract, see the design bible).
// Pure data: queues one entry per sprite id; depends on nothing and may load in any order.
// All sheets face RIGHT (the engine flips for left). Cells are read left to right, top to bottom.
// anchor = feet point inside a cell: body centre on anchor x, the lowest foot of a grounded frame on anchor y.
// Hero sheets are drawn at 2 sheet pixels per logical pixel (cell 256 -> drawHeight 128), so a standing hero is
// about 85-100 logical px tall and stays crisp at DPR 2.
// Shoulder (where the blaster pivot should sit), facing right, relative to the anchor in LOGICAL px:
//   capy about (+11, -15), sparkle about (+13, -17) (lowered at integration so the blaster sits at chest height and
//   never covers the face). Extra field 'shoulder' below carries the same in cell px.
// Blasters: anchor = grip pivot (the top of the handle, where the paw holds it); the barrel points right at angle 0.
//   'muzzle' = where a shot leaves, in cell px. Rotate the blaster around its anchor toward the aim direction.
(function () {
  var SQ = globalThis.SQ = globalThis.SQ || {};
  SQ.artQueue = SQ.artQueue || [];
  var DIR = 'assets/orange-squad/';

  // Capy: 4x3 grid of 256x256 cells.
  // 0 idle (standing), 1-6 run, 7 hurt (bumped, stars), 8 dizzy (sitting, swirly eyes, circling stars),
  // 9-10 cheer (paws up: hop, land), 11 rest (sitting happily, eyes closed; an extra anim for hideouts or wins).
  SQ.artQueue.push({
    id: 'hero.capy', src: DIR + 'hero-capy.png', cell: [256, 256], anchor: [128, 244], drawHeight: 128,
    faces: 'right', priority: 10, shoulder: [150, 214],
    anims: {
      idle: { frames: [0], fps: 1, loop: true },
      run: { frames: [1, 2, 3, 4, 5, 6], fps: 12, loop: true },
      hurt: { frames: [7], fps: 1 },
      dizzy: { frames: [8], fps: 1, loop: true },
      cheer: { frames: [9, 10], fps: 5, loop: true },
      rest: { frames: [11], fps: 1, loop: true }
    }
  });

  // Sparkle: 4x3 grid of 256x256 cells.
  // 0 idle, 1 idle blink, 2-7 run (bouncy trot), 8 hurt (rearing back, stars), 9 dizzy (sitting, spiral eye, star ring),
  // 10-11 cheer (rearing up with front hooves high; 11 is the same pose a hop higher).
  SQ.artQueue.push({
    id: 'hero.sparkle', src: DIR + 'hero-sparkle.png', cell: [256, 256], anchor: [128, 244], drawHeight: 128,
    faces: 'right', priority: 10, shoulder: [154, 210],
    anims: {
      idle: { frames: [0, 0, 0, 0, 0, 0, 1], fps: 4, loop: true },
      run: { frames: [2, 3, 4, 5, 6, 7], fps: 13, loop: true },
      hurt: { frames: [8], fps: 1 },
      dizzy: { frames: [9], fps: 1, loop: true },
      cheer: { frames: [10, 11], fps: 5, loop: true }
    }
  });

  // Blasters: one still each, 192x128, pointing right. Drawn about 60 logical px long.
  SQ.artQueue.push({
    id: 'blaster.capy', src: DIR + 'blaster-capy.png', cell: [192, 128], anchor: [45, 80], drawHeight: 34,
    faces: 'right', priority: 10, muzzle: [176, 50],
    anims: { idle: { frames: [0], fps: 1 } }
  });
  SQ.artQueue.push({
    id: 'blaster.sparkle', src: DIR + 'blaster-sparkle.png', cell: [192, 128], anchor: [43, 89], drawHeight: 34,
    faces: 'right', priority: 10, muzzle: [178, 56],
    anims: { idle: { frames: [0], fps: 1 } }
  });

  // UI: the 'Orange Squad' wordmark (800x440, drawn 400x220 logical by default) and the 640x640 arcade card.
  // anchor is the picture centre for both.
  SQ.artQueue.push({
    id: 'ui.logo', src: DIR + 'ui-logo.png', cell: [800, 440], anchor: [400, 220], drawHeight: 220,
    faces: 'right', priority: 10, anims: { idle: { frames: [0], fps: 1 } }
  });
  SQ.artQueue.push({
    id: 'ui.card', src: DIR + 'ui-card.png', cell: [640, 640], anchor: [320, 320], drawHeight: 320,
    faces: 'right', priority: 10, anims: { idle: { frames: [0], fps: 1 } }
  });
})();
