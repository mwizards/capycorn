// Orange Squad - world art (props and item icons). Generated sticker art, registered through the art contract.
// Each entry is a still (one cell) unless noted. anchor = ground point inside a cell (centre of the object's footprint).
// footprint = rough width of the solid base in tiles (for collision sizes); 'fenceA' runs along world x (screen up-left to down-right),
// 'fenceB' along world y (screen up-right to down-left); each fence piece is exactly one tile long, centred on its anchor.
// prop.cage: frame 0 closed (padlocked), frame 1 door open; draw a caged friend BEFORE the cage so it shows through the bars.
// prop.hideout: frame 0 leafy den, frame 1 bare twigs (regrowing). item.sheet: 13 icons, frames by name in 'names'.
(function () {
  var SQ = globalThis.SQ = globalThis.SQ || {};
  SQ.artQueue = SQ.artQueue || [];
  var A = SQ.artQueue;
  A.push({id: "prop.orangeTree", src: "assets/orange-squad/prop-orange-tree.png", cell: [289, 306], anchor: [145, 283], drawHeight: 173, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.7});
  A.push({id: "prop.pine", src: "assets/orange-squad/prop-pine.png", cell: [255, 306], anchor: [130, 283], drawHeight: 173, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.7});
  A.push({id: "prop.bush", src: "assets/orange-squad/prop-bush.png", cell: [134, 126], anchor: [67, 91], drawHeight: 63, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.8});
  A.push({id: "prop.boulder", src: "assets/orange-squad/prop-boulder.png", cell: [152, 136], anchor: [76, 97], drawHeight: 73, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1});
  A.push({id: "prop.crate", src: "assets/orange-squad/prop-crate.png", cell: [124, 126], anchor: [62, 94], drawHeight: 63, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.8});
  A.push({id: "prop.hay", src: "assets/orange-squad/prop-hay.png", cell: [144, 126], anchor: [72, 89], drawHeight: 63, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.9});
  A.push({id: "prop.tent", src: "assets/orange-squad/prop-tent.png", cell: [256, 276], anchor: [128, 211], drawHeight: 153, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1.7});
  A.push({id: "prop.cannon", src: "assets/orange-squad/prop-cannon.png", cell: [217, 176], anchor: [109, 156], drawHeight: 93, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1.2});
  A.push({id: "prop.banner", src: "assets/orange-squad/prop-banner.png", cell: [105, 236], anchor: [52, 229], drawHeight: 133, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.2});
  A.push({id: "prop.cage", src: "assets/orange-squad/prop-cage.png", cell: [301, 206], anchor: [101, 154], drawHeight: 113, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}, open: {frames: [1], fps: 1}}, names: {closed: 0, open: 1}, footprint: 1.3});
  A.push({id: "prop.hideout", src: "assets/orange-squad/prop-hideout.png", cell: [227, 236], anchor: [114, 178], drawHeight: 133, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}, bare: {frames: [1], fps: 1}}, names: {full: 0, bare: 1}, footprint: 1.5});
  A.push({id: "prop.fenceA", src: "assets/orange-squad/prop-fence-a.png", cell: [142, 126], anchor: [75, 94], drawHeight: 52, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1});
  A.push({id: "prop.fenceB", src: "assets/orange-squad/prop-fence-b.png", cell: [142, 126], anchor: [67, 94], drawHeight: 52, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1});
  A.push({id: "prop.lantern", src: "assets/orange-squad/prop-lantern.png", cell: [160, 216], anchor: [28, 203], drawHeight: 123, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 0.25});
  A.push({id: "prop.picnic", src: "assets/orange-squad/prop-picnic.png", cell: [209, 166], anchor: [105, 112], drawHeight: 83, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}}, footprint: 1.3});
  A.push({id: "item.sheet", src: "assets/orange-squad/items.png", cell: [96, 96], anchor: [48, 91], drawHeight: 40, faces: "right", priority: 10, anims: {idle: {frames: [0], fps: 1}, orange: {frames: [0], fps: 1}, tangerine: {frames: [1], fps: 1}, melon: {frames: [2], fps: 1}, lemon: {frames: [3], fps: 1}, star: {frames: [4], fps: 1}, acorn: {frames: [5], fps: 1}, heart: {frames: [6], fps: 1}, bomb: {frames: [7], fps: 1}, weaponCrate: {frames: [8], fps: 1}, power: {frames: [9], fps: 1}, shield: {frames: [10], fps: 1}, zoom: {frames: [11], fps: 1}, magnet: {frames: [12], fps: 1}}, names: {orange: 0, tangerine: 1, melon: 2, lemon: 3, star: 4, acorn: 5, heart: 6, bomb: 7, weaponCrate: 8, power: 9, shield: 10, zoom: 11, magnet: 12}});
})();
