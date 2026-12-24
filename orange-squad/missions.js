/* ORANGE SQUAD — missions.js (Missions lane). DOM-free.
   The seven missions of the design bible, in menu order: picnic, grove, bridges, canyon, moonlight, king, endless.
   Mission format: core.js (MISSION DEF). Maps: maps.js. Every mission here:
     - scripts its waves (defence) or its raid parties and zone triggers (assault) so that invaders come from the
       portals AND from every side and corner of the screen (group.from 'edge:<side>'), announced by arrows;
     - introduces one new thing at a time, in the bible's order (moving and shooting and one pad; weapon crates;
       sprinters, slingers and several pads; cannons, bruisers and caged friends; night, three portals and a bruiser
       pack; the Cheetah King);
     - is tolerant of lanes that are still stubs: an invader id that is not registered is simply left out of a
       group (sim.groupList), a structure id that is not registered (tent, cannon) is skipped by the map loader,
       the King falls back to a big crowned cub, a friend id without a def still follows and throws.
   Assaults are built from HOLDS (see below): walk into a camp's zone, its shield stays up while rounds of
   defenders come from the portal and the screen edges, then the shield drops and the camp/portal can be broken.
   Extra fields the UI may use: brief (one short line for the briefing card), goal (2-4 words), icon (item frame),
   holds (assault). Shielded structures carry s.vars.shielded = 1 and s.untargetable = true (render may show it);
   'shieldDown' {s,x,y} fires when a shield drops, 'shieldBlock' {s,x,y,structure:true} when an orange bounces.
   SQ.missionGuide(state) -> {x, y, kind} | null : where the next goal is (for a guide arrow or the minimap).
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m;

  // ---------------------------------------------------------------- shared helpers
  function has(id) { return SQ.enemies.has(id); }
  // stars: you won / you kept most snacks / you found a secret
  function defenceStars(state) {
    var s = state.snacks, k = s.max ? s.stock / s.max : 1, st = 1;
    if (k >= 0.6) st++;
    if (state.secrets.found >= 1 || state.secrets.total === 0) st++;
    return st;
  }
  // stars: you won / you freed every friend / you found a secret
  function assaultStars(state) {
    var st = 1, caged = state.structures.some(function (s) { return s.type === 'cage' && !s.open; });
    if (!caged) st++;
    if (state.secrets.found >= 1 || state.secrets.total === 0) st++;
    return st;
  }
  // camp guards stand at their camp (home) until a hero comes into sight, then walk home again
  function guards(state, x, y, list) {
    var k = 0;
    list.forEach(function (p) {
      var type = p[0], n = p[1];
      if (!has(type) && type !== 'cub') return;
      for (var c = 0; c < n; c++, k++) {
        var a = k * 2.399 + 0.6, r = 1.2 + (k % 3) * 0.7;
        var pt = SQ.map.nearestWalkable(state.map, x + Math.cos(a) * r, y + Math.sin(a) * r, SQ.MASK.ENEMY, 3) || { x: x, y: y };
        SQ.sim.spawnEnemy(state, type, pt.x, pt.y, { from: 'camp' });
      }
    });
  }
  function scaled(state, n) { return Math.max(1, Math.round(n * (state.diff.countMul || 1))); }
  // the King, or (while the Invaders lane has no king yet) a big crowned cub that counts as the boss
  function spawnBoss(state, x, y) {
    var e = SQ.sim.spawnEnemy(state, has('king') ? 'king' : 'cub', x, y, { wave: -1, from: 'arena', hunt: true, spawnT: 0.8 });
    if (!e.boss) { e.boss = true; e.hp = e.maxHp = Math.round(40 * state.diff.enemyHp); e.r = 0.6; e.vars.standIn = true; }
    return e;
  }
  function structuresBy(state, fn) { return state.structures.filter(function (s) { return !s.dead && fn(s); }); }
  function portalByPid(state, pid) { return structuresBy(state, function (s) { return s.type === 'portal' && s.pid === pid; })[0] || null; }
  // close a portal the way a hero's last orange does (rainbow implosion, checkpoint), whatever the portal's def does
  function closePortalNow(state, s) {
    if (!s || !s.open) return;
    s.hp = s.maxHp = Math.max(1, s.maxHp || 1); s.closable = true;
    SQ.sim.damage(state, s, s.hp + 999, { team: 'hero', owner: 0, x: s.x, y: s.y, kind: 'mission' });
    if (s.open) { // a portal def that refuses damage: close it by hand
      s.open = false; s.hp = 0;
      var c = SQ.sim.circleOf(state, s); if (c) SQ.map.setCircleOn(state.map, c, false);
      SQ.sim.emit(state, 'portalClosed', { s: s, x: s.x, y: s.y });
      SQ.sim.checkpoint(state);
    }
  }
  function openGate(state, tag) {
    var any = false;
    state.structures.forEach(function (s) {
      if (s.dead || s.tag !== tag) return;
      SQ.sim.removeStructure(state, s);
      SQ.sim.emit(state, 'crateBreak', { s: s, x: s.x, y: s.y });
      any = true;
    });
    return any;
  }
  // ---------------------------------------------------------------- holds
  // A HOLD is the heart of an assault: when a hero walks into its zone, the camp or portal named in `shield`
  // keeps a leafy shield (oranges bounce off, auto-aim ignores it) while its defenders come in rounds from the
  // portal and from the sides of the screen. When a round is splatted (and at least `gap` seconds have gone by)
  // the next one comes; after the last round the shield drops and the target can be broken. So an assault lasts
  // as long as its fights, not as long as it takes to shoot one big health bar, and a child always knows what
  // to do: splat the defenders, then break the camp.
  //   hold: {zone, shield: [tag or portal pid...], banner, done, gap (s), rounds: [[group...], ...]}
  // Memory: mission.vars.hold<i> (0 waiting, k = round k running, -1 done) and hold<i>t (round start).
  // Hold invaders carry wave = HOLD_WAVE + i, so a round knows when it is splatted.
  var HOLD_WAVE = 200;
  function shieldOf(state, hd) {
    var tags = hd.shield || [];
    return structuresBy(state, function (s) { return tags.indexOf(s.tag) >= 0 || (s.type === 'portal' && tags.indexOf(s.pid) >= 0); });
  }
  function setShield(state, hd, on) {
    shieldOf(state, hd).forEach(function (s) {
      if (on) { s.vars.shielded = 1; s.untargetable = true; }
      else if (s.vars.shielded) { s.vars.shielded = 0; s.untargetable = false; SQ.sim.emit(state, 'shieldDown', { s: s, x: s.x, y: s.y }); }
    });
  }
  function holdAlive(state, mark) {
    var n = 0, i;
    for (i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (e.wave === mark && !e.dizzy && !e.dead) n++; }
    for (i = 0; i < state.spawnQueue.length; i++) if (state.spawnQueue[i].wave === mark) n++;
    for (i = 0; i < state.raids.length; i++) if (state.raids[i].wave === mark) n += state.raids[i].count || 1;
    return n;
  }
  function holdRound(state, hd, i, r) {
    (hd.rounds[r] || []).forEach(function (g) { SQ.sim.scheduleGroup(state, Object.assign({ hunt: true }, g), HOLD_WAVE + i); });
  }
  function initHolds(state, holds) {
    holds.forEach(function (hd, i) { setShield(state, hd, true); if (!state.map.zones[hd.zone]) state.mission.vars['hold' + i] = -1; });
  }
  // one hold at a time (in any order the heroes like): hold i is armed when it has not run and no other is running
  function holdArmed(state, i) {
    var V = state.mission.vars;
    for (var k in V) if (/^hold\d+$/.test(k) && V[k] > 0) return false;
    return !V['hold' + i];
  }
  // the zone triggers that start the holds (and save a checkpoint); the bot and the guide walk to them
  function holdTriggers(holds) {
    return holds.map(function (hd, i) {
      return { zone: hd.zone, name: 'hold:' + hd.zone, checkpoint: true,
        when: function (state) { return holdArmed(state, i); },
        run: function (state) {
          var V = state.mission.vars;
          V['hold' + i] = 1; V['hold' + i + 't'] = state.mission.t;
          if (hd.banner) SQ.sim.banner(state, hd.banner, 'info', hd.icon || null);
          holdRound(state, hd, i, 0);
        } };
    });
  }
  // the hold to work on now: the running one, else the nearest one not yet run: {i, def, st} or null
  function currentHold(state, holds) {
    var V = state.mission.vars, best = null, bd = Infinity, cx = 0, cy = 0, n = 0, i;
    for (i = 0; i < holds.length; i++) if (V['hold' + i] > 0) return { i: i, def: holds[i], st: V['hold' + i] };
    state.heroes.forEach(function (h) { if (!h.dizzy) { cx += h.x; cy += h.y; n++; } });
    if (!n) return null; cx /= n; cy /= n;
    for (i = 0; i < holds.length; i++) {
      var z = state.map.zones[holds[i].zone];
      if (V['hold' + i] || !z) continue;
      var zc = SQ.map.zoneCenter(z), d = m.dist(cx, cy, zc.x, zc.y);
      if (d < bd) { bd = d; best = { i: i, def: holds[i], st: 0 }; }
    }
    return best;
  }
  function runHolds(state, holds) {
    var M = state.mission, V = M.vars;
    holds.forEach(function (hd, i) {
      var key = 'hold' + i, st = V[key] || 0;
      if (st <= 0) return;
      var since = M.t - V[key + 't'], alive = holdAlive(state, HOLD_WAVE + i);
      // the next round when this one is splatted; a straggler that cannot find the heroes never blocks a hold
      if (since < (hd.gap || 12) || (alive > 0 && since < 75)) return;
      if (st < hd.rounds.length) {
        V[key] = st + 1; V[key + 't'] = M.t;
        if (st + 1 === hd.rounds.length && hd.last) SQ.sim.banner(state, hd.last, 'info', null);
        holdRound(state, hd, i, st);
      } else {
        V[key] = -1;
        setShield(state, hd, false);
        if (hd.done) SQ.sim.banner(state, hd.done, 'info', hd.icon || 'orange');
      }
    });
  }
  function holdsOf(state) { var d = SQ.missions.get(state.mission.id); return (d && d.holds) || null; }
  // oranges bounce off a shielded camp or portal (and the child is told why, once in a while)
  SQ.hooks.add('damage', function (amount, state, tgt, src) {
    if (!tgt || tgt.kind !== 'structure' || !tgt.vars || !tgt.vars.shielded || (src && src.kind === 'mission')) return amount;
    var V = state.mission && state.mission.vars, h = src && src.heroIdx != null ? state.heroes[src.heroIdx] : null;
    if (V && h && (V.shieldTold == null || state.mission.t - V.shieldTold > 10)) {
      V.shieldTold = state.mission.t;
      SQ.sim.say(state, h, 'Shielded! Splat the guards first!', 2.5);
      SQ.sim.emit(state, 'shieldBlock', { s: tgt, x: tgt.x, y: tgt.y, structure: true });
    }
    return 0;
  }, 10);

  function registerAssault(id, def) {
    def.triggers = (def.triggers || []).concat(holdTriggers(def.holds || []));
    SQ.missions.register(id, def);
  }

  // first time an edge party is announced, tell the child to look at the arrows
  function teachArrows(state) {
    var V = state.mission.vars;
    if (!V.toldArrows && state.raids.length) { V.toldArrows = 1; SQ.sim.banner(state, 'Look at the arrows!', 'info', 'orange'); }
  }
  function openCount(state, type) { return structuresBy(state, function (s) { return s.type === type && (type === 'portal' ? s.open && s.closable : s.hp > 0); }).length; }

  // where to go next (a guide arrow for the UI, the minimap, or a curious test)
  SQ.missionGuide = function (state) {
    if (!state || !state.mission) return null;
    var M = state.mission, hs = state.heroes, cx = 0, cy = 0, n = 0, i;
    for (i = 0; i < hs.length; i++) if (!hs[i].dizzy) { cx += hs[i].x; cy += hs[i].y; n++; }
    if (!n) return null; cx /= n; cy /= n;
    var d = SQ.missions.get(M.id) || {};
    if (d.guide) { var g = d.guide(state); if (g !== undefined) return g; }
    function nearest(list, kind) {
      var best = null, bd = Infinity;
      list.forEach(function (s) { var dd = m.dist(cx, cy, s.x, s.y); if (dd < bd) { bd = dd; best = { x: s.x, y: s.y, kind: kind, id: s.id }; } });
      return best;
    }
    var thieves = state.enemies.filter(function (e) { return e.carry > 0 && !e.dizzy; });
    if (thieves.length) return nearest(thieves, 'thief');
    if (M.type === 'assault') {
      var boss = state.enemies.filter(function (e) { return e.boss && !e.dizzy; });
      if (boss.length) return nearest(boss, 'boss');
      var cur = d.holds ? currentHold(state, d.holds) : null;
      if (cur && cur.st > 0) {
        var foes = state.enemies.filter(function (e) { return e.wave === HOLD_WAVE + cur.i && !e.dizzy; });
        if (foes.length) return nearest(foes, 'fight');
      }
      if (cur && cur.st === 0 && state.map.zones[cur.def.zone]) {
        // the next hold: its camp or portal if there is one, else the middle of its zone
        var sh = shieldOf(state, cur.def), zc = SQ.map.zoneCenter(state.map.zones[cur.def.zone]);
        return sh.length ? { x: sh[0].x, y: sh[0].y, kind: 'target', id: sh[0].id } : { x: zc.x, y: zc.y, kind: 'reach' };
      }
      var cand = structuresBy(state, function (s) { return s.team === 'enemy' && s.hp > 0 && (s.type !== 'portal' || (s.open && s.closable)); });
      for (i = 0; i < M.objectives.length; i++) {
        var o = M.objectives[i];
        if (!o.done && o.type === 'reach' && state.map.zones[o.zone] && !cand.some(function (s) { return s.type === 'portal'; })) { var z = SQ.map.zoneCenter(state.map.zones[o.zone]); return { x: z.x, y: z.y, kind: 'reach' }; }
      }
      var p = nearest(cand.filter(function (s) { return s.type === 'portal' || s.type === 'tent'; }), 'target');
      if (p) return p;
      return null;
    }
    var pal = SQ.sim.palace(state);
    return pal ? { x: pal.x, y: pal.y, kind: 'palace' } : null;
  };

  // =====================================================================================================
  // 1. PICNIC PANIC — defence. Teaches moving, shooting and one build pad. Cubs only. The first edge party
  //    arrives in wave 2, so the arrows are learned while it is still easy.
  // =====================================================================================================
  SQ.missions.register('picnic', {
    name: 'Picnic Panic', type: 'defence', map: 'picnic', snacks: 10, startOranges: 8, intro: 2,
    brief: 'Cheetahs want our snacks! Splat them with oranges.', goal: 'Guard the snacks', icon: 'star',
    startBanner: 'Guard the snacks!',
    waves: [
      { delay: 14, banner: 'Here they come!', reward: { oranges: 4 },
        groups: [{ from: 'portal', enemies: { cub: 5 }, interval: 1.6 }, { from: 'portal', enemies: { cub: 3 }, interval: 1.6, delay: 14 }] },
      { delay: 30, reward: { oranges: 5 },
        groups: [{ from: 'portal', enemies: { cub: 4 }, interval: 1.3 },
          { from: 'edge:right', enemies: { cub: 3 }, delay: 9 },
          { from: 'portal', enemies: { cub: 3 }, interval: 1.2, delay: 20 },
          { from: 'edge:top', enemies: { cub: 2 }, delay: 30 }] },
      { delay: 30, reward: { oranges: 6 },
        groups: [{ from: 'portal', enemies: { cub: 5 }, interval: 1.1 },
          { from: 'edge:left', enemies: { cub: 3 }, delay: 8 },
          { from: 'edge:bottom', enemies: { cub: 3 }, delay: 18 },
          { from: 'portal', enemies: { cub: 4 }, interval: 1, delay: 27 },
          { from: 'edge:topRight', enemies: { cub: 3 }, delay: 36 }] },
      { delay: 32, banner: 'Last wave!', reward: { oranges: 6 },
        groups: [{ from: 'portal', enemies: { cub: 6 }, interval: 0.9 },
          { from: 'edge:top', enemies: { cub: 3 }, delay: 5 },
          { from: 'edge:bottomLeft', enemies: { cub: 3 }, delay: 14 },
          { from: 'edge:bottomRight', enemies: { cub: 3 }, delay: 23 },
          { from: 'portal', enemies: { cub: 5 }, interval: 0.8, delay: 31 },
          { from: 'edge', enemies: { cub: 4 }, delay: 38 }] }
    ],
    stars: defenceStars,
    update: function (state) {
      teachArrows(state);
      var V = state.mission.vars;
      // after the first wave, point at the build pad once (it costs what the first waves pay)
      if (!V.toldPad && state.mission.waveIdx === 0 && state.mission.waveState === 'break') {
        V.toldPad = 1;
        var pad = structuresBy(state, function (s) { return s.type === 'pad' && !s.built; })[0];
        if (pad) SQ.sim.banner(state, 'Stand on the glowing pad!', 'info', 'orange');
      }
    }
  });

  // =====================================================================================================
  // 2. GROVE PUSH — assault. Weapon crates on the road. Two camps (tents + guards), one caged friend (Momo),
  //    one portal at the far end. Raid parties from every side keep the march lively.
  // =====================================================================================================
  registerAssault('grove', {
    name: 'Grove Push', type: 'assault', map: 'grove', snacks: 0, startOranges: 4, intro: 2,
    brief: 'March through the orange grove and close the portal!', goal: 'Close the portal', icon: 'weaponCrate',
    startBanner: 'Follow the road!',
    // break both camps, free Momo, close the portal (the order is up to the heroes; the guide points the way)
    objectives: [{ type: 'destroyAll', of: 'tent' }, { type: 'freeFriends' }, { type: 'destroyAll', of: 'portal' }],
    raids: { first: 26, every: [20, 28], size: [2, 3], types: { cub: 4, sprinter: 1 }, grow: 0.25, max: 6, cap: 18, from: 'edge', hunt: true },
    holds: [
      { zone: 'camp1', shield: ['camp1'], banner: 'A cheetah camp! Splat the guards!', done: 'The tent is open! Break it!', gap: 21, rounds: [
        [{ from: 'edge:left', enemies: { cub: 3 }, delay: 2 }, { from: 'edge:top', enemies: { cub: 2 }, delay: 8 }],
        [{ from: 'edge:bottom', enemies: { cub: 3 } }, { from: 'edge:right', enemies: { cub: 2 }, delay: 7 }],
        [{ from: 'edge:corner', enemies: { cub: 3, sprinter: 1 } }]] },
      { zone: 'bridge', banner: 'Hold the bridge!', done: 'The bridge is ours!', gap: 21, rounds: [
        [{ from: 'edge:top', enemies: { cub: 2, sprinter: 1 } }, { from: 'edge:bottom', enemies: { cub: 3 }, delay: 6 }],
        [{ from: 'edge:right', enemies: { cub: 3 } }, { from: 'edge:left', enemies: { cub: 2 }, delay: 5 }],
        [{ from: 'edge:bottomRight', enemies: { cub: 3, sprinter: 1 } }]] },
      { zone: 'camp2', shield: ['camp2'], banner: 'Another camp! Splat the guards!', done: 'The tent is open! Break it!', gap: 21, rounds: [
        [{ from: 'edge:right', enemies: { cub: 3 }, delay: 2 }, { from: 'edge:topLeft', enemies: { cub: 2, sprinter: 1 }, delay: 8 }],
        [{ from: 'edge:bottom', enemies: { cub: 4 } }, { from: 'edge:topRight', enemies: { sprinter: 1, cub: 1 }, delay: 5 }],
        [{ from: 'edge:corner', enemies: { cub: 3, sprinter: 1 } }]] },
      { zone: 'portal', shield: ['p1'], banner: 'The portal fights back!', last: 'Last guards! Then close the portal!', done: 'The shield is down! Close the portal!', gap: 22, rounds: [
        [{ from: 'portal', enemies: { cub: 4 }, interval: 1.2, delay: 1 }, { from: 'edge:corner', enemies: { cub: 2, sprinter: 1 }, delay: 7 }],
        [{ from: 'portal', enemies: { cub: 3, sprinter: 1 }, interval: 1.2 }, { from: 'edge:bottom', enemies: { cub: 3 }, delay: 7 }],
        [{ from: 'portal', enemies: { cub: 4, sprinter: 1 }, interval: 1.1 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 6 }],
        [{ from: 'portal', enemies: { cub: 5 }, interval: 1 }, { from: 'edge', enemies: { cub: 3, sprinter: 1 }, delay: 5 }]] }
    ],
    init: function (state) {
      initHolds(state, this.holds);
      var tents = SQ.structures.has('tent') ? 2 : 0;
      guards(state, 9.5, 30, [['cub', 2]]);                         // two cubs in the first orchard: the first fight
      guards(state, 18.5, 24.5, [['cub', 2 + tents]]);
      guards(state, 33.5, 18.8, [['cub', 3]]);                      // waiting past the bridge
      guards(state, 41.5, 11.2, [['cub', 2 + tents], ['sprinter', 1]]);
      guards(state, 48.5, 8.5, [['cub', 3]]);
    },
    update: function (state) { teachArrows(state); runHolds(state, this.holds); },
    stars: assaultStars
  });

  // =====================================================================================================
  // 3. BRIDGE BRAWL — defence over a river. Two portals on the far bank, two bridges, four pads.
  //    New: sprinters that grab snacks and run (wave 2), slingers that lob acorns (wave 4).
  // =====================================================================================================
  SQ.missions.register('bridges', {
    name: 'Bridge Brawl', type: 'defence', map: 'bridges', snacks: 12, startOranges: 10, intro: 2,
    brief: 'Hold the two bridges. Catch the snack thieves!', goal: 'Hold the bridges', icon: 'star',
    startBanner: 'Hold the bridges!',
    waves: [
      { delay: 12, reward: { oranges: 5 },
        groups: [{ from: 'portal:west', enemies: { cub: 4 }, interval: 1.4 }, { from: 'portal:east', enemies: { cub: 4 }, interval: 1.4, delay: 8 }] },
      { delay: 24, banner: 'Sprinters! Catch the thieves!', reward: { oranges: 6 },
        groups: [{ from: 'portal:east', enemies: { cub: 4 }, interval: 1.1 }, { from: 'portal:west', enemies: { sprinter: 2 }, interval: 2, delay: 6 },
          { from: 'edge:bottom', enemies: { cub: 3 }, delay: 14 }, { from: 'portal:west', enemies: { cub: 3 }, interval: 1, delay: 24 }] },
      { delay: 24, reward: { oranges: 6 },
        groups: [{ from: 'portal:west', enemies: { cub: 4, sprinter: 1 }, interval: 1 }, { from: 'edge:right', enemies: { cub: 3 }, delay: 9 },
          { from: 'portal:east', enemies: { cub: 4, sprinter: 1 }, interval: 1, delay: 18 }, { from: 'edge:bottomLeft', enemies: { cub: 3 }, delay: 26 }] },
      { delay: 24, banner: 'Slingers! Watch the circles!', reward: { oranges: 7 },
        groups: [{ from: 'portal:east', enemies: { slinger: 2, cub: 3 }, interval: 1.2 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 10 },
          { from: 'portal:west', enemies: { cub: 4, slinger: 1 }, interval: 1, delay: 18 }, { from: 'edge:top', enemies: { sprinter: 2 }, delay: 26 }] },
      { delay: 24, reward: { oranges: 7 },
        groups: [{ from: 'portal', enemies: { cub: 8, sprinter: 2, slinger: 1 }, interval: 0.8 }, { from: 'edge:topLeft', enemies: { cub: 3 }, delay: 8 },
          { from: 'edge:bottomRight', enemies: { cub: 3, sprinter: 1 }, delay: 18 }, { from: 'portal', enemies: { cub: 4, slinger: 1 }, interval: 0.9, delay: 28 }] },
      { delay: 26, banner: 'Last wave!', reward: { oranges: 8 },
        groups: [{ from: 'portal:west', enemies: { cub: 5, slinger: 1 }, interval: 0.8 }, { from: 'portal:east', enemies: { cub: 5, sprinter: 2 }, interval: 0.8, delay: 4 },
          { from: 'edge:bottom', enemies: { cub: 4 }, delay: 12 }, { from: 'edge:corner', enemies: { sprinter: 2, cub: 2 }, delay: 20 },
          { from: 'portal', enemies: { cub: 4, slinger: 2 }, interval: 0.9, delay: 28 }, { from: 'edge', enemies: { cub: 4 }, delay: 36 }] }
    ],
    stars: defenceStars,
    update: function (state) { teachArrows(state); }
  });

  // =====================================================================================================
  // 4. CANYON RAID — assault through a winding canyon. New: cannons on the ledges, bruisers that charge,
  //    two caged friends (Pip and Coincat). Two portals: the middle bowl and the far end.
  // =====================================================================================================
  registerAssault('canyon', {
    name: 'Canyon Raid', type: 'assault', map: 'canyon', snacks: 0, startOranges: 6, intro: 2,
    brief: 'Through the canyon! Free Pip and Coincat, close both portals.', goal: 'Close both portals', icon: 'bomb',
    startBanner: 'Into the canyon!',
    objectives: [{ type: 'destroyAll', of: 'portal' }, { type: 'freeFriends' }, { type: 'destroyAll', of: 'tent' }, { type: 'destroyAll', of: 'cannon', optional: true }],
    raids: { first: 26, every: [20, 28], size: [2, 3], types: { cub: 4, sprinter: 1, bruiser: 1 }, grow: 0.2, max: 6, cap: 18, from: 'edge', hunt: true },
    triggers: [
      { zone: 'bend', banner: 'Cannons! Step out of the red line!', checkpoint: true, groups: [{ from: 'edge:top', enemies: { cub: 3 }, delay: 3 }, { from: 'edge:left', enemies: { cub: 2, sprinter: 1 }, delay: 14 }] },
    ],
    holds: [
      { zone: 'middle', shield: ['middle'], banner: 'A bruiser! Roll out of its way!', last: 'Last guards!', done: 'The shield is down! Close the portal!', gap: 20, rounds: [
        [{ from: 'edge:right', enemies: { bruiser: 1, cub: 2 }, delay: 2 }, { from: 'portal:middle', enemies: { cub: 3 }, interval: 1.2, delay: 8 }],
        [{ from: 'portal:middle', enemies: { cub: 3, sprinter: 1 }, interval: 1.1 }, { from: 'edge:top', enemies: { cub: 3 }, delay: 7 }],
        [{ from: 'portal:middle', enemies: { cub: 4 }, interval: 1.1 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 6 }],
        [{ from: 'portal:middle', enemies: { cub: 3, sprinter: 1 }, interval: 1.1 }, { from: 'edge:bottom', enemies: { cub: 2, bruiser: 1 }, delay: 5 }]] },
      { zone: 'bend2', shield: ['bend2'], banner: 'Another camp! Splat the guards!', done: 'The tent is open! Break it!', gap: 19, rounds: [
        [{ from: 'edge:bottom', enemies: { cub: 3, sprinter: 1 }, delay: 2 }, { from: 'edge:top', enemies: { cub: 2 }, delay: 8 }],
        [{ from: 'edge:right', enemies: { cub: 3 } }, { from: 'edge:left', enemies: { cub: 2, sprinter: 1 }, delay: 7 }],
        [{ from: 'edge:corner', enemies: { cub: 3, bruiser: 1 } }]] },
      { zone: 'end', shield: ['end'], banner: 'The last portal fights back!', last: 'Last guards!', done: 'The shield is down! Close the portal!', gap: 20, rounds: [
        [{ from: 'edge:corner', enemies: { bruiser: 1, cub: 3 }, delay: 2 }, { from: 'portal:end', enemies: { cub: 3 }, interval: 1.1, delay: 8 }],
        [{ from: 'portal:end', enemies: { cub: 4 }, interval: 1.1 }, { from: 'edge:bottom', enemies: { cub: 2, sprinter: 1 }, delay: 7 }],
        [{ from: 'portal:end', enemies: { cub: 4, sprinter: 1 }, interval: 1 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 6 }],
        [{ from: 'portal:end', enemies: { cub: 3, bruiser: 1 }, interval: 1.3 }, { from: 'edge', enemies: { cub: 3, sprinter: 1 }, delay: 5 }]] }
    ],
    init: function (state) {
      initHolds(state, this.holds);
      guards(state, 9.5, 36.5, [['cub', 2]]);
      guards(state, 19.5, 24.5, [['cub', 3]]);
      guards(state, 33.5, 24, [['cub', 3], ['bruiser', 1]]);
      guards(state, 49.5, 12.5, [['cub', 2]]);
      guards(state, 41.5, 9, [['cub', 2]]);                         // Coincat's guards
      guards(state, 64, 8.5, [['cub', 3], ['bruiser', 1]]);
    },
    update: function (state) { teachArrows(state); runHolds(state, this.holds); },
    stars: assaultStars
  });

  // =====================================================================================================
  // 5. MOONLIGHT SIEGE — defence at night. Three portals, eight short waves, lantern roads, four pads
  //    (the mortar is new). Wave 6 is a bruiser pack.
  // =====================================================================================================
  SQ.missions.register('moonlight', {
    name: 'Moonlight Siege', type: 'defence', map: 'moonlight', night: true, snacks: 14, startOranges: 12, intro: 2,
    brief: 'Three portals glow in the night. Keep the snacks safe till morning!', goal: 'Last the night', icon: 'star',
    startBanner: 'Guard the palace!',
    waves: [
      { delay: 12, reward: { oranges: 5 }, groups: [{ from: 'portal:north', enemies: { cub: 4 }, interval: 1.2 }, { from: 'portal:east', enemies: { cub: 3 }, interval: 1.2, delay: 7 }] },
      { delay: 18, reward: { oranges: 5 }, groups: [{ from: 'portal:west', enemies: { cub: 4, sprinter: 1 }, interval: 1 }, { from: 'edge:bottom', enemies: { cub: 3 }, delay: 10 }] },
      { delay: 18, reward: { oranges: 6 }, groups: [{ from: 'portal', enemies: { cub: 6, slinger: 1 }, interval: 0.9 }, { from: 'edge:right', enemies: { cub: 3 }, delay: 9 }, { from: 'edge:left', enemies: { sprinter: 2 }, delay: 17 }] },
      { delay: 18, reward: { oranges: 6 }, groups: [{ from: 'portal:north', enemies: { cub: 4, slinger: 1 }, interval: 0.9 }, { from: 'portal:east', enemies: { cub: 3, sprinter: 1 }, interval: 0.9, delay: 6 },
        { from: 'portal:west', enemies: { cub: 3 }, interval: 0.9, delay: 12 }, { from: 'edge:bottomRight', enemies: { cub: 3 }, delay: 18 }] },
      { delay: 18, reward: { oranges: 7 }, groups: [{ from: 'portal', enemies: { cub: 6, sprinter: 2, slinger: 1 }, interval: 0.8 }, { from: 'edge:topLeft', enemies: { cub: 3 }, delay: 8 },
        { from: 'edge:bottomLeft', enemies: { cub: 3 }, delay: 16 }] },
      { delay: 20, banner: 'A bruiser pack! Roll away!', reward: { oranges: 8 }, groups: [{ from: 'portal:north', enemies: { bruiser: 2 }, interval: 2.5 }, { from: 'portal:west', enemies: { bruiser: 1, cub: 3 }, interval: 1, delay: 6 },
        { from: 'edge:bottom', enemies: { cub: 4 }, delay: 12 }, { from: 'portal:east', enemies: { bruiser: 1, cub: 2 }, interval: 1.2, delay: 18 }] },
      { delay: 18, reward: { oranges: 8 }, groups: [{ from: 'portal', enemies: { cub: 6, sprinter: 2, slinger: 2 }, interval: 0.7 }, { from: 'edge:corner', enemies: { cub: 3 }, delay: 8 },
        { from: 'edge:right', enemies: { sprinter: 2, cub: 2 }, delay: 16 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 22 }] },
      { delay: 22, banner: 'Last wave! Almost morning!', reward: { oranges: 10 }, groups: [{ from: 'portal:north', enemies: { cub: 4, bruiser: 1 }, interval: 0.8 }, { from: 'portal:east', enemies: { cub: 4, slinger: 1 }, interval: 0.8, delay: 4 },
        { from: 'portal:west', enemies: { cub: 4, sprinter: 2 }, interval: 0.8, delay: 8 }, { from: 'edge:bottom', enemies: { cub: 4 }, delay: 14 }, { from: 'edge', enemies: { bruiser: 1, cub: 3 }, delay: 22 },
        { from: 'edge:corner', enemies: { cub: 4 }, delay: 30 }] }
    ],
    stars: defenceStars,
    update: function (state) { teachArrows(state); }
  });

  // =====================================================================================================
  // 6. KING'S PORTAL — assault. Close the meadow portal and the camp portal; the gate in the cliff ring opens;
  //    in the arena the Cheetah King waits. When he is beaten his portal implodes and the day is won.
  // =====================================================================================================
  registerAssault('king', {
    name: "King's Portal", type: 'assault', map: 'king', snacks: 0, startOranges: 8, intro: 2,
    brief: 'Close two portals to open the gate. Then beat the Cheetah King!', goal: 'Beat the King', icon: 'power',
    startBanner: 'Close the two portals!',
    objectives: [{ type: 'destroyAll', of: 'portal' }, { type: 'destroyAll', of: 'tent' }, { type: 'freeFriends' }, { type: 'defeatBoss' }],
    raids: { first: 30, every: [24, 32], size: [2, 3], types: { cub: 4, sprinter: 1, slinger: 1, bruiser: 1 }, grow: 0.15, max: 5, cap: 16, from: 'edge', hunt: true },
    triggers: [
      { zone: 'gate', banner: 'The King\'s gate!', checkpoint: true, groups: [{ from: 'edge:corner', enemies: { cub: 3, slinger: 1 }, delay: 2 }] },
      { zone: 'arena', banner: 'The Cheetah King!', run: function (state) {
        var z = state.map.zones.arena, k = portalByPid(state, 'king');
        spawnBoss(state, k ? k.x - 2.2 : z.x + 2, k ? k.y + 2.2 : z.y - 2);
        state.mission.vars.bossT = state.mission.t;
      } }
    ],
    holds: [
      { zone: 'meadow', shield: ['meadow'], banner: 'A portal in the meadow! Splat its guards!', done: 'The shield is down! Close the portal!', gap: 22, rounds: [
        [{ from: 'edge:top', enemies: { cub: 3 }, delay: 2 }, { from: 'portal:meadow', enemies: { cub: 3, sprinter: 1 }, interval: 1.2, delay: 8 }],
        [{ from: 'portal:meadow', enemies: { cub: 4 }, interval: 1.1 }, { from: 'edge:bottom', enemies: { cub: 2, sprinter: 1 }, delay: 7 }],
        [{ from: 'portal:meadow', enemies: { cub: 3, slinger: 1 }, interval: 1.1 }, { from: 'edge:left', enemies: { cub: 3 }, delay: 6 }]] },
      { zone: 'camp', shield: ['camp'], banner: 'A cheetah camp! Splat the guards!', last: 'Last guards!', done: 'Break the tent and close the portal!', gap: 22, rounds: [
        [{ from: 'edge:bottom', enemies: { cub: 3, slinger: 1 }, delay: 2 }, { from: 'portal:camp', enemies: { cub: 3 }, interval: 1.2, delay: 8 }],
        [{ from: 'portal:camp', enemies: { cub: 3, bruiser: 1 }, interval: 1.3 }, { from: 'edge:right', enemies: { cub: 3 }, delay: 6 }],
        [{ from: 'portal:camp', enemies: { cub: 4, sprinter: 1 }, interval: 1 }, { from: 'edge:corner', enemies: { cub: 2, slinger: 1 }, delay: 5 }]] }
    ],
    init: function (state) {
      initHolds(state, this.holds);
      guards(state, 21.5, 18.2, [['cub', 3]]);
      guards(state, 34.5, 33.5, [['cub', 3], ['slinger', 1]]);
      guards(state, 26.5, 26, [['cub', 2]]);
      guards(state, 15.5, 38, [['cub', 2]]);                        // by the caged friend
      guards(state, 45.5, 26.8, [['cub', 3], ['bruiser', 1]]);      // before the gate
    },
    update: function (state) {
      teachArrows(state);
      runHolds(state, this.holds);
      var V = state.mission.vars, M = state.mission;
      // the gate opens when the two outer portals are closed
      if (!V.gateOpen) {
        var outer = structuresBy(state, function (s) { return s.type === 'portal' && s.pid !== 'king' && s.open; });
        if (!outer.length) { V.gateOpen = 1; if (openGate(state, 'gate')) SQ.sim.banner(state, 'The gate is open!', 'info', 'power'); }
      }
      // the King calls a few cubs out of his portal while he fights (never more than a handful alive)
      var boss = state.enemies.filter(function (e) { return e.boss && !e.dizzy && !e.dead; })[0];
      if (boss && V.bossT != null) {
        V.callT = (V.callT == null ? 9 : V.callT) - SQ.DT;
        if (V.callT <= 0) {
          V.callT = state.diff.id === 'chill' ? 16 : state.diff.id === 'brave' ? 12 : 9;
          var helpers = state.enemies.filter(function (e) { return e.from === 'kingcall' && !e.dizzy; }).length, kp = portalByPid(state, 'king');
          if (kp && kp.open && helpers < (state.diff.id === 'chill' ? 2 : 4)) {
            for (var c = 0; c < (state.diff.id === 'chill' ? 1 : 2); c++) state.spawnQueue.push({ type: 'cub', x: kp.x, y: kp.y, delay: c * 0.6, wave: -1, party: 0, raid: false, hunt: true, from: 'kingcall', portal: kp.id });
            SQ.sim.say(state, boss, 'Roar!', 3);
          }
        }
      }
      // the King is beaten: his portal implodes
      if (M.bossDefeated && !V.kingPortalClosed) {
        V.kingPortalClosed = 1;
        closePortalNow(state, portalByPid(state, 'king'));
        SQ.sim.banner(state, 'The King is beaten!', 'win', 'power');
      }
    },
    stars: assaultStars
  });

  // =====================================================================================================
  // 7. INVASION — endless waves on a compact hill. Every wave a little bigger and faster; new invader types
  //    join as the waves climb; a snack comes back every third wave. Score = points (local high score).
  //    Budget: a wave never holds more than WAVE_CAP invaders and the next wave only starts when this one is
  //    splatted, so the field stays under the bible's 60-invader performance budget.
  // =====================================================================================================
  var WAVE_CAP = 36, HP_CAP = 3.5;
  var SIDES = ['top', 'right', 'bottom', 'left', 'topRight', 'bottomLeft', 'topLeft', 'bottomRight'];
  function endlessWave(state, n) {
    var M = state.mission;
    // the count stops at WAVE_CAP (the budget); after that the waves keep getting tougher, faster and nastier
    M.hpMul = Math.min(HP_CAP, 1 + 0.06 * (n - 1));
    M.spdMul = Math.min(1.4, 1 + 0.015 * (n - 1));
    var pool = [['cub', 6]];
    if (n >= 3 && has('sprinter')) pool.push(['sprinter', 2 + n / 20]);
    if (n >= 5 && has('slinger')) pool.push(['slinger', 1.5 + n / 20]);
    if (n >= 7 && has('bruiser')) pool.push(['bruiser', 1 + n / 15]);
    var total = Math.min(WAVE_CAP, Math.round((4 + n * 1.7) * (state.diff.countMul || 1)));
    var parts = Math.min(5, 1 + Math.floor((n + 1) / 2)), groups = [], left = total;
    for (var g = 0; g < parts; g++) {
      var cnt = g === parts - 1 ? left : Math.max(1, Math.round(total / parts));
      left -= cnt; if (cnt <= 0) break;
      var e = {};
      for (var k = 0; k < cnt; k++) { var tp = state.rng.weighted(pool); e[tp] = (e[tp] || 0) + 1; }
      var from = g === 0 ? 'portal' : (g % 2 === 0 && n > 4 ? 'portal' : 'edge:' + SIDES[(n + g * 3) % SIDES.length]);
      groups.push({ from: from, enemies: e, delay: g * Math.max(3, 8 - n * 0.25), interval: Math.max(0.35, 0.9 - n * 0.03), raw: true });
    }
    // every fifth wave: a bruiser pack from a corner
    if (n % 5 === 0 && has('bruiser')) groups.push({ from: 'edge:corner', enemies: { bruiser: Math.min(3, 1 + Math.floor(n / 10)) }, delay: 6, raw: true });
    return { banner: n % 5 === 0 ? 'Wave ' + n + '! Big one!' : 'Wave ' + n, groups: groups, delay: n === 1 ? 8 : Math.max(4, 7 - Math.floor(n / 12)), reward: { oranges: 3 + Math.min(5, Math.floor(n / 3)) } };
  }
  SQ.missions.register('endless', {
    name: 'Invasion', type: 'endless', map: 'endless', snacks: 10, startOranges: 10, intro: 2,
    brief: 'They never stop coming. How many waves can you hold?', goal: 'Beat your best', icon: 'star',
    startBanner: 'Hold the hill!',
    objectives: [{ type: 'protect' }],
    makeWave: endlessWave,
    waveCap: WAVE_CAP,
    onWaveClear: function (state, i) {
      var s = state.snacks;
      state.stats.points += 50 * (i + 1);
      if ((i + 1) % 3 === 0 && s.stock < s.max) { s.stock++; SQ.sim.banner(state, 'A snack came back!', 'info', 'star'); }
    },
    update: function (state) { teachArrows(state); }
  });
})();
