/* ORANGE SQUAD — enemies.js (Invaders lane: invader behaviours, hostile structures, the boss). DOM-free.

   ENEMY DEF  SQ.enemies.register(id, {name, sprite, hp, speed (tiles/s), radius, mass, sight (tiles), worth (oranges
              dropped), points, powerDrop (0..1 chance of a power-up), drops:[{type, chance, life}], heartMul,
              steals (false = never raids the palace), hunt (always knows where heroes are), boss, dizzyTime, stunAnim,
              init(state, e), perceive(state, e) (every 0.2 s; default SQ.ai.perceive),
              update(state, e, dt) (set e.vx/e.vy = desired velocity, e.anim; default SQ.ai.basic),
              onHit(state, e, src, amount) -> new amount, onDefeat(state, e, src), onLost(state, e, hero)})
   STRUCTURE  SQ.structures.register(id, {name, sprite, team, hp, r, solid, tile, loot, init, update, onHit, onDestroy})

   THE CAST (ids fixed by the bible). Every number lives in SQ.tune.invaders (printed by the tuning test).
   cub       chases the nearest hero it can see (or the palace in defence), and POUNCES: it crouches (red '!', a red
             lane on the ground from it to where it will land, pounceWarn), then leaps along that lane. Step off the
             lane and it lands on nothing, then sits panting for a moment (free hits).
   sprinter  fast and zigzagging. In defence it ignores heroes and runs for the palace, grabs a snack ('Yum!') and
             zigzags off to the nearest portal, slower while carrying; any hit makes it drop the snack ('Eek!') and
             scamper away for a second. In assault it plays hit-and-run: dart in, quick swipe-leap, dart out.
   bruiser   slow and tough (mass 3: hardly knocked back). Lines up on a hero (it turns to follow for the first part of
             the wind-up, scraping its paw, with a long red lane drawn the whole way), then locks and charges in a
             straight line. Hits whoever stands on the lane. If it runs into anything solid (rock, tree, palace, a den,
             deep water) it is stunned ('Bonk!', stars) and takes DOUBLE damage while it sits there. Up close it shoves.
   slinger   keeps 4-7 tiles away and backs off (faster when a hero gets close). Sits up, pulls the band back
             (anim attack), then lobs a slow acorn that lands EXACTLY on the ring marked on the ground.
   king      the Cheetah King (boss). Three phases at 2/3 and 1/3 of his health, each started by a roar (briefly
             unhurtable) with a banner, rings and cubs. Attacks: charge across the arena (long lane, tracks you, then
             locks; hits a wall -> flopped and stunned, double damage), summon cubs with a roar (capped), stomp
             shockwave rings with GREEN GAPS (stand in a gap and the ring passes you by; the gaps are drawn on the ground
             as green wedges), and throw his crown out and back like a boomerang (he takes extra damage while it is away).
             Phase 1: charge, summon. Phase 2: + stomp (1 ring), crown. Phase 3: double charges, 2-3 rings, faster.
             Defeat: slapstick flop, crown off (art), every summoned cub pops, a shower of oranges, hearts, a power star.
   FAIRNESS (group rules, all invaders): every attack is telegraphed (diff.telegraph: chill x1.6, wild x0.8); melee
   needs the core's engagement token (chill: 2 per hero; others circle and wait); on top of that no more than
   diff.maxAttackers invaders may be winding up / leaping / charging at one hero at once (canAttack); ranged attacks
   and charges only start while the attacker is on screen (no unannounced off-screen hits); separation is the core's.
   LOST (owner's hideout rule; the core drops the target): each type searches differently while e.lost is set:
   cub sniffs round the last spot, sprinter darts about and gives up fast, bruiser stomps over and looks left-right,
   slinger peeks from a distance, the king paces to the den and roars. Then the core's default applies (defence:
   the palace; raid/hunt parties: the nearest visible hero).
   STRUCTURES  portal (spawner; closable in assault, trickles guards while heroes are near), tent (camp: sleeps
   with 'Zz', wakes when a hero comes near or shoots it and releases its guards, sends a few reinforcements, breaks
   for loot), cannon (turns to the nearest visible hero, shows a red lane, then fires a big slow acorn down it;
   can be destroyed). Crates and fences are the core's breakable 'crate'/'fence'. Map fields: portal {hp, guards,
   guardType, trickle, wake}; tent {hp, guards, guardType ('cub' or 'cub:2,sprinter:1'), wake, reserve, every};
   cannon {hp, range, rate}. Structure hp is scaled down on chill (never up: an assault must stay finishable).
   RENDER HOOKS (filled here, used by render.js): drawEnemy.bruiser/king/sprinter/slinger, drawProjectile.crown
   (code-drawn sticker crown: there is no crown art), drawStructure.tent/cannon, 'renderWorld' (green ring gaps),
   'renderScreen' (the boss health bar with phase marks; skipped if SQ.ui.drawsBossBar is true).
   EVENTS used (all documented in core.js): pounceWarn, pounce, telegraph, telegraphEnd, shockwave, shoot, say,
   shake, banner, enemySpawn, projEnd.
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m, MASK = SQ.MASK, MAP = SQ.map;
  var sim = SQ.sim, ai = SQ.ai;
  var TAU = Math.PI * 2;

  // ================================================================= tuning (one table; the tests print it)
  var TU = SQ.tune.invaders = {
    cub: { hp: 4, speed: 3.1, start: 1.9, windup: 0.45, leapTime: 0.3, over: 1.0, maxLeap: 3.6, recover: 0.55, cd: 1.2, lane: 1.0, defenceSight: 6.5 },
    sprinter: { hp: 3, speed: 4.4, zig: 0.55, carryMul: 0.78, start: 1.0, windup: 0.32, leapTime: 0.22, over: 1.4, maxLeap: 3, recover: 0.2, cd: 1.5, away: 1.3, scared: 1.1, lane: 0.9 },
    bruiser: { hp: 18, speed: 1.7, chargeMul: 5.4, chargeMin: 2.4, chargeMax: 8, chargeLen: 10, windup: 1.05, track: 0.55, stun: 2.4, stunMul: 2, cd: 3.2, lane: 1.3, shove: { start: 0.35, windup: 0.6, leapTime: 0.2, over: 0.5, maxLeap: 1.2, recover: 0.6, cd: 1.6, lane: 1.1 } },
    slinger: { hp: 4, speed: 2.5, min: 5.2, max: 7.4, panic: 2.6, panicMul: 1.3, range: 8.8, windup: 0.55, flight: 1.25, splash: 0.8, cd: 2.6, lead: { chill: 0, brave: 0.25, wild: 0.45 }, volley: { chill: 1, brave: 2, wild: 3 }, volleyGap: 0.3 },
    king: { hp: 1150, hpMul: { chill: 1, brave: 1.08, wild: 1.15 }, soloMul: 0.42, speed: 1.9, gap: [2.8, 2.2, 1.6], chargeMul: 5, chargeLen: 15, windup: 1.15, track: 0.55, stun: 2.6, stunMul: 1.5,
      lane: 1.8, ringSpeed: 4.2, ringR1: 10.5, ringW: 0.8, ringEvery: 1.1, stompWind: 0.6,
      gaps: { chill: [3, 0.6], brave: [2, 0.52], wild: [2, 0.42] }, rings: { chill: [1, 2], brave: [1, 3], wild: [2, 3] },
      throwWind: 0.75, crownSpeed: 8, crownOut: 0.95, crownMul: 1.4, roar: 1.3,
      summon: { chill: 2, brave: 3, wild: 4 }, summonCap: { chill: 3, brave: 4, wild: 6 } },
    tent: { hp: 16, guards: 3, wake: 6.5, reserve: 2, every: 9 },
    cannon: { hp: 12, range: 9, rate: 3.4, aim: 0.95, speed: 6.5, turn: 2.2 },
    portal: { trickle: 6, wake: 11, guards: 3 },
    gapChill: 1.4   // gaps between attacks are this much longer on chill
  };

  function D(state) { return state.diff; }
  function chill(state) { return state.diff.id === 'chill'; }
  function tele(state, t) { return t * (state.diff.telegraph || 1); }
  function byDiff(o, state) { return o[state.diff.id] != null ? o[state.diff.id] : o.brave; }
  function emit(state, type, payload) { sim.emit(state, type, payload); }
  function heroTarget(state, e) {
    if (!e.tgt || e.tgt.k !== 'hero') return null;
    var h = state.heroes[e.tgt.i];
    return h && !h.hidden && !h.dizzy ? h : null;
  }
  function onScreen(state, x, y) { return sim.inView(state, x, y, -24); }
  function faceTo(e, dx, dy) { var fx = dx - dy; if (Math.abs(fx) > 0.02) e.face = fx > 0 ? 1 : -1; }
  function stop(e) { e.vx = 0; e.vy = 0; }
  function findTele(state, id) {
    if (!id) return null;
    for (var i = 0; i < state.telegraphs.length; i++) if (state.telegraphs[i].id === id) return state.telegraphs[i];
    return null;
  }
  // end a telegraph early (the core then emits telegraphEnd on the next step)
  function endTele(state, id) { var tg = findTele(state, id); if (tg && !tg.dead && tg.t > 0) tg.t = 0.0001; }
  // how many invaders are winding up / leaping / charging at hero idx right now (the attack cap)
  var BUSY = { windup: 1, lunge: 1, charge: 1, k_aim: 1, k_charge: 1, k_throw: 1 };
  function attackers(state, idx, self) {
    var n = 0;
    for (var i = 0; i < state.enemies.length; i++) {
      var o = state.enemies[i];
      if (o === self || o.dead || o.dizzy || o.boss) continue;
      if (BUSY[o.mode] && o.vars.atk === idx) n++;
    }
    return n;
  }
  function canAttack(state, e, h) {
    if (!h || h.hidden || h.dizzy || !e.token) return false;
    return attackers(state, h.idx, e) < (state.diff.maxAttackers || 2);
  }
  // point on the line from (x,y) toward (tx,ty), stopped short of anything that blocks a walker
  function clearRun(state, x, y, dx, dy, len, mask) {
    var ex = x + dx * len, ey = y + dy * len;
    var hit = MAP.raycast(state.map, x, y, ex, ey, mask || MASK.ENEMY);
    if (hit) { var l = Math.max(0, hit.t * len - 0.35); ex = x + dx * l; ey = y + dy * l; return { x: ex, y: ey, len: l, wall: true }; }
    return { x: ex, y: ey, len: len, wall: false };
  }
  // the lane telegraph of a leap/charge; returns its id
  function lane(state, e, x2, y2, w, t, tag) {
    var tg = sim.telegraph(state, { shape: 'line', x: e.x, y: e.y, x2: x2, y2: y2, w: w, t: t, raw: true, owner: e.id, tag: tag });
    return tg.id;
  }
  function zigzag(e, amp, rate) {
    var sp = Math.sqrt(e.vx * e.vx + e.vy * e.vy);
    if (sp < 0.2) return;
    var s = Math.sin(e.t * (rate || 7.5) + e.id * 1.7) * amp;
    var px = -e.vy / sp, py = e.vx / sp;
    var nx = e.vx + px * sp * s, ny = e.vy + py * sp * s, nl = Math.sqrt(nx * nx + ny * ny) || 1;
    e.vx = nx / nl * sp; e.vy = ny / nl * sp;
  }

  // ================================================================= the leap (cub pounce, sprinter swipe, bruiser shove)
  // modes: 'windup' (crouch, red lane) -> 'lunge' (leap along the locked lane) -> 'recover' (panting) -> 'run'.
  // e.vars: atk (hero idx), lx/ly (landing point), tg (lane telegraph), lastAtk (time the leap ended), hitDone
  function leapBusy(e) { return e.mode === 'windup' || e.mode === 'lunge' || e.mode === 'recover'; }
  function leap(state, e, h, o) {
    var v = e.vars;
    if (e.mode === 'windup') {
      stop(e); e.anim = 'attack'; e.lockFace = true;
      if (e.modeT <= 0) {
        var dx = v.lx - e.x, dy = v.ly - e.y, l = Math.sqrt(dx * dx + dy * dy);
        e.mode = 'lunge'; e.modeT = o.leapTime; v.hitDone = 0;
        v.ldx = l > 0.01 ? dx / l : 0; v.ldy = l > 0.01 ? dy / l : 0; v.lsp = l / o.leapTime;
        emit(state, 'pounce', { enemy: e, hero: state.heroes[v.atk] || null });
      }
      return true;
    }
    if (e.mode === 'lunge') {
      e.anim = 'attack'; e.lockFace = true;
      e.vx = v.ldx * v.lsp; e.vy = v.ldy * v.lsp;
      var pr = 1 - Math.max(0, e.modeT) / o.leapTime;
      e.z = Math.sin(m.clamp(pr, 0, 1) * Math.PI) * 0.32;
      for (var k = 0; k < state.heroes.length; k++) {
        var hh = state.heroes[k];
        if (hh.dizzy || hh.hidden || (v.hitDone & (1 << k))) continue;
        if (m.dist(e.x, e.y, hh.x, hh.y) <= e.r + hh.r + 0.03) {
          v.hitDone |= (1 << k);
          sim.damage(state, hh, 1, { team: 'enemy', owner: e.id, x: e.x, y: e.y, dirX: v.ldx, dirY: v.ldy, kind: 'melee' });
        }
      }
      if (e.modeT <= 0 || (e.hitWall && pr > 0.2)) {
        e.mode = 'recover'; e.modeT = o.recover; e.z = 0; stop(e);
        endTele(state, v.tg); v.tg = 0;
      }
      return true;
    }
    if (e.mode === 'recover') {
      stop(e); e.anim = 'run'; e.z = 0;
      if (e.modeT <= 0) {
        e.mode = 'run'; e.lockFace = false; v.lastAtk = state.t;
        e.atkCd = o.cd * (chill(state) ? 1.4 : 1);
      }
      return true;
    }
    // start one?
    if (!h || e.atkCd > 0 || e.spawnT > 0) return false;
    var d = m.dist(e.x, e.y, h.x, h.y);
    if (d > e.r + h.r + o.start || !canAttack(state, e, h)) return false;
    if (!MAP.los(state.map, e.x, e.y, h.x, h.y, MASK.ENEMY)) return false;
    var ux = (h.x - e.x) / (d || 1), uy = (h.y - e.y) / (d || 1);
    var run = clearRun(state, e.x, e.y, ux, uy, Math.min(o.maxLeap, d + o.over), MASK.ENEMY);
    e.mode = 'windup'; e.modeT = tele(state, o.windup); e.lockFace = true;
    v.atk = h.idx; v.lx = run.x; v.ly = run.y; v.hitDone = 0;
    faceTo(e, ux, uy); stop(e);
    endTele(state, v.tg);
    v.tg = lane(state, e, run.x, run.y, o.lane || 1, e.modeT, 'pounce');
    emit(state, 'pounceWarn', { enemy: e, hero: h, t: e.modeT });
    return true;
  }
  // after the core cancels a wind-up (the hero hid) or anything else breaks a sequence: tidy up
  function tidy(state, e) {
    var v = e.vars;
    if (!leapBusy(e) && !BUSY[e.mode] && e.mode !== 'k_stomp' && e.mode !== 'k_roar' && e.mode !== 'k_crownless' && e.mode !== 'skid') {
      if (v.tg) { endTele(state, v.tg); v.tg = 0; }
      e.lockFace = false;
      if (e.z) e.z = Math.max(0, e.z - 0.05);
    }
  }

  // ================================================================= moving about
  // approach a hero; spread out a little (flank) so a group does not arrive in a single file
  function approach(state, e, h, mul) {
    ai.chase(state, e, h, mul);
    if (!e.token) return;
    var dx = h.x - e.x, dy = h.y - e.y, d = Math.sqrt(dx * dx + dy * dy);
    if (d > 2.4 && d < 7) {
      var side = (e.id % 3) - 1; if (!side) return;
      var s = Math.sqrt(e.vx * e.vx + e.vy * e.vy); if (s < 0.1) return;
      e.vx += -dy / d * side * s * 0.35; e.vy += dx / d * side * s * 0.35;
      var l = Math.sqrt(e.vx * e.vx + e.vy * e.vy) || 1; e.vx = e.vx / l * s; e.vy = e.vy / l * s;
    }
  }
  function goPalace(state, e, mul) {
    var pal = sim.palace(state);
    if (!pal) { e.tgt = null; return; }
    var dp = m.dist(e.x, e.y, pal.x, pal.y);
    if (dp < pal.r + 2.4) {
      // close by: walk straight at the palace and slide round its wall (the flow field's goal cells sit up to a
      // tile away, so following it can leave an invader parked out of reach of the snacks for good)
      var sp = e.speed * (mul == null ? 1 : mul);
      e.vx = (pal.x - e.x) / (dp || 1) * sp; e.vy = (pal.y - e.y) / (dp || 1) * sp;
    }
    else ai.moveField(state, e, sim.field(state, 'palace'), mul);
    ai.steal(state, e);
  }
  function goPoint(state, e, mul) {
    var t = e.tgt;
    if (ai.moveTo(state, e, t.x, t.y, mul) < 0.6) e.tgt = null;
  }
  // searching the last spot a hidden hero was seen (e.lost {x,y,t,i})
  function search(state, e, mul, circle) {
    var L = e.lost, d = ai.moveTo(state, e, L.x, L.y, mul);
    if (d < 1.4) {
      var a = e.t * (circle || 2.2) + e.id;
      var s = e.speed * mul * 0.5;
      e.vx = Math.cos(a) * s; e.vy = Math.sin(a) * s;
      if (MAP.raycast(state.map, e.x, e.y, e.x + e.vx * 0.25, e.y + e.vy * 0.25, MASK.ENEMY)) { e.vx = -e.vx; e.vy = -e.vy; }
    }
    e.anim = 'run';
  }
  function common(state, e, mul) { // the shared non-attack part of every walker's update
    var t = e.tgt;
    if (!t) { ai.wander(state, e, 0.35); e.anim = 'run'; return; }
    if (t.k === 'palace') goPalace(state, e, mul);
    else if (t.k === 'pt' || t.k === 'exit') goPoint(state, e, mul);
    e.anim = 'run';
  }
  function scale(state, s, base) {
    var k = Math.min(1, state.diff.enemyHp || 1);
    s.hp = Math.max(1, Math.round((s.hp || base) * k)); s.maxHp = s.hp;
  }

  // ================================================================= cub
  SQ.enemies.register('cub', {
    name: 'Cub', sprite: 'enemy.cub', hp: TU.cub.hp, speed: TU.cub.speed, radius: 0.36, sight: 8, worth: 1, points: 10, powerDrop: 0.03,
    init: function (state, e) { e.atkCd = 0.8; },
    perceive: function (state, e) {
      // in defence, portal cubs mostly want the snacks: they only turn on heroes that come close
      if (state.mission.type !== 'assault' && !e.raid && !e.hunt && e.from.indexOf('guard') < 0) {
        var s0 = e.sight; e.sight = Math.min(s0, TU.cub.defenceSight); ai.perceive(state, e); e.sight = s0;
      } else ai.perceive(state, e);
    },
    update: function (state, e, dt) {
      tidy(state, e);
      if (leapBusy(e)) { leap(state, e, null, TU.cub); return; }
      if (e.carry > 0) { ai.flee(state, e, 1); e.anim = 'run'; return; }
      if (e.lost) { search(state, e, 0.6, 2.4); return; }
      var h = heroTarget(state, e);
      if (h) {
        if (leap(state, e, h, TU.cub)) return;
        approach(state, e, h, 1); e.anim = 'run';
        return;
      }
      common(state, e, 1);
    },
    onDefeat: function (state, e) { endTele(state, e.vars.tg); e.z = 0; },
    onLost: function (state, e) { if (e.id % 3 === 0) sim.say(state, e, 'Huh?', 3); }
  });

  // ================================================================= sprinter
  SQ.enemies.register('sprinter', {
    name: 'Sprinter', sprite: 'enemy.sprinter', hp: TU.sprinter.hp, speed: TU.sprinter.speed, radius: 0.34, mass: 0.8, sight: 9,
    worth: 1, points: 15, powerDrop: 0.05,
    init: function (state, e) { e.atkCd = 0.6; },
    perceive: function (state, e) {
      if (e.carry > 0) return ai.perceive(state, e);
      var pal = sim.palace(state);
      if (state.mission.type !== 'assault' && pal && state.snacks.stock > 0 && !e.lost) {
        var near = ai.nearestHero(state, e.x, e.y, 1.6);  // only a hero right in its face distracts it
        if (!near) { e.tgt = { k: 'palace' }; return; }
      }
      ai.perceive(state, e);
    },
    update: function (state, e, dt) {
      var T = TU.sprinter, v = e.vars;
      tidy(state, e);
      if (leapBusy(e)) { leap(state, e, null, T); return; }
      if (e.carry > 0) { ai.flee(state, e, T.carryMul); zigzag(e, T.zig * 0.7, 6); e.anim = 'run'; return; }
      var h0 = ai.nearestHero(state, e.x, e.y, 6);
      if ((v.scaredT || 0) > state.t && h0) { // just got hit: scamper away from the nearest hero
        var dx = e.x - h0.x, dy = e.y - h0.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
        e.vx = dx / dl * e.speed; e.vy = dy / dl * e.speed; zigzag(e, T.zig, 9); e.anim = 'run';
        if (MAP.raycast(state.map, e.x, e.y, e.x + e.vx * 0.3, e.y + e.vy * 0.3, MASK.ENEMY)) { e.vx = -dy / dl * e.speed; e.vy = dx / dl * e.speed; }
        return;
      }
      if (e.lost) { search(state, e, 1.0, 4); zigzag(e, T.zig, 9); return; }
      var h = heroTarget(state, e);
      if (h) {
        var d = m.dist(e.x, e.y, h.x, h.y);
        if (v.lastAtk != null && state.t - v.lastAtk < T.away) { // hit and run: dart away after a swipe
          var ax = e.x - h.x, ay = e.y - h.y, al = d || 1;
          e.vx = ax / al * e.speed; e.vy = ay / al * e.speed; zigzag(e, T.zig, 8);
          if (MAP.raycast(state.map, e.x, e.y, e.x + e.vx * 0.3, e.y + e.vy * 0.3, MASK.ENEMY)) { e.vx = -ay / al * e.speed; e.vy = ax / al * e.speed; }
          e.anim = 'run'; return;
        }
        if (leap(state, e, h, T)) return;
        approach(state, e, h, 1); if (d > 2.2) zigzag(e, T.zig, 7.5); e.anim = 'run';
        return;
      }
      common(state, e, 1);
      if (e.tgt && e.tgt.k === 'palace') { var pal = sim.palace(state); if (pal && m.dist(e.x, e.y, pal.x, pal.y) > pal.r + 2.5) zigzag(e, T.zig, 7.5); }
    },
    onHit: function (state, e, src, amount) {
      if (e.carry > 0) { e.vars.scaredT = state.t + TU.sprinter.scared; sim.say(state, e, 'Eek!', 1.5); }
      return amount;
    },
    onDefeat: function (state, e) { endTele(state, e.vars.tg); e.z = 0; },
    onLost: function (state, e) { if (e.lost) e.lost.t = 1.4; }
  });

  // ================================================================= bruiser
  function bruiserCharge(state, e, h) {
    var T = TU.bruiser, v = e.vars;
    if (e.mode === 'windup' && v.ak === 'charge') {
      stop(e); e.anim = 'charge'; e.lockFace = true;   // render shows the 'windup' frame (head low, paw scraping)
      var total = v.wind, tracking = e.modeT > total * (1 - T.track);
      var th = state.heroes[v.atk];
      if (tracking && th && !th.hidden && !th.dizzy) { // lining up: turn to follow the hero, the lane follows
        var dx = th.x - e.x, dy = th.y - e.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
        v.cdx = dx / dl; v.cdy = dy / dl; faceTo(e, v.cdx, v.cdy);
        var run = clearRun(state, e.x, e.y, v.cdx, v.cdy, T.chargeLen, MASK.ENEMY);
        v.cx = run.x; v.cy = run.y; v.cwall = run.wall;
        var tg = findTele(state, v.tg); if (tg) { tg.x = e.x; tg.y = e.y; tg.x2 = run.x; tg.y2 = run.y; }
      }
      if (e.modeT <= 0) {
        e.mode = 'charge'; v.dist = 0; v.plan = m.dist(e.x, e.y, v.cx, v.cy) + (v.cwall ? 1.6 : 0.6); v.hitDone = 0; v.cT = 0;
        sim.say(state, e, 'Hrrr!', 2);
      }
      return true;
    }
    if (e.mode === 'charge') {
      var sp = e.speed * T.chargeMul;
      e.vx = v.cdx * sp; e.vy = v.cdy * sp; e.anim = 'charge'; e.lockFace = true;
      v.cT += SQ.DT; v.dist += sp * SQ.DT;
      for (var k = 0; k < state.heroes.length; k++) {
        var hh = state.heroes[k];
        if (hh.dizzy || hh.hidden || (v.hitDone & (1 << k))) continue;
        if (m.dist(e.x, e.y, hh.x, hh.y) <= e.r + hh.r + 0.03) {
          v.hitDone |= (1 << k);
          // knocked aside, away from the lane
          var px = -v.cdy, py = v.cdx; if ((hh.x - e.x) * px + (hh.y - e.y) * py < 0) { px = -px; py = -py; }
          sim.damage(state, hh, 1, { team: 'enemy', owner: e.id, x: e.x, y: e.y, dirX: px + v.cdx * 0.5, dirY: py + v.cdy * 0.5, kind: 'charge' });
        }
      }
      if (e.hitWall && v.cT > 0.1) { // ran into something solid: bonk
        stop(e); e.mode = 'stunned'; e.stunT = byDiff({ chill: T.stun * 1.35, brave: T.stun, wild: T.stun * 0.85 }, state);
        e.kx -= v.cdx * 2.5; e.ky -= v.cdy * 2.5;
        endTele(state, v.tg); v.tg = 0;
        sim.say(state, e, 'Bonk!', 1);
        emit(state, 'shake', { amount: 0.35, time: 0.25 });
        return true;
      }
      if (v.dist >= v.plan || v.cT > 3) { e.mode = 'skid'; e.modeT = 0.55; endTele(state, v.tg); v.tg = 0; }
      return true;
    }
    if (e.mode === 'skid') { // slides to a halt, then turns round slowly (another opening)
      var f = Math.max(0, e.modeT / 0.55);
      e.vx = v.cdx * e.speed * T.chargeMul * 0.4 * f; e.vy = v.cdy * e.speed * T.chargeMul * 0.4 * f; e.anim = 'run';
      if (e.modeT <= 0) { e.mode = 'run'; e.lockFace = false; e.atkCd = T.cd * (chill(state) ? 1.4 : 1); v.lastAtk = state.t; }
      return true;
    }
    if (e.mode === 'stunned') { e.mode = 'run'; e.lockFace = false; e.atkCd = T.cd * 0.7 * (chill(state) ? 1.4 : 1); v.lastAtk = state.t; return false; }
    // start a charge?
    if (!h || e.atkCd > 0 || e.spawnT > 0) return false;
    var d = m.dist(e.x, e.y, h.x, h.y);
    if (d < T.chargeMin || d > T.chargeMax || !onScreen(state, e.x, e.y) || !canAttack(state, e, h)) return false;
    if (!MAP.los(state.map, e.x, e.y, h.x, h.y, MASK.ENEMY)) return false;
    var ux = (h.x - e.x) / d, uy = (h.y - e.y) / d, run2 = clearRun(state, e.x, e.y, ux, uy, T.chargeLen, MASK.ENEMY);
    e.mode = 'windup'; v.ak = 'charge'; v.wind = e.modeT = tele(state, T.windup); v.atk = h.idx;
    v.cdx = ux; v.cdy = uy; v.cx = run2.x; v.cy = run2.y; v.cwall = run2.wall; faceTo(e, ux, uy); stop(e);
    endTele(state, v.tg);
    v.tg = lane(state, e, run2.x, run2.y, T.lane, e.modeT, 'charge');
    emit(state, 'pounceWarn', { enemy: e, hero: h, t: e.modeT });
    return true;
  }
  SQ.enemies.register('bruiser', {
    name: 'Bruiser', sprite: 'enemy.bruiser', hp: TU.bruiser.hp, speed: TU.bruiser.speed, radius: 0.5, mass: 3, sight: 9,
    worth: 3, points: 40, powerDrop: 0.3, heartMul: 2.5, dizzyTime: 1.3,
    init: function (state, e) { e.atkCd = 1.2; e.vars.ak = ''; },
    update: function (state, e, dt) {
      var v = e.vars;
      tidy(state, e);
      if (e.mode === 'windup' && v.ak === 'shove') { leap(state, e, null, TU.bruiser.shove); e.anim = 'charge'; return; }
      if (e.mode === 'lunge' || e.mode === 'recover') { leap(state, e, null, TU.bruiser.shove); if (e.mode === 'lunge') e.anim = 'charge'; return; }
      if (e.mode === 'windup' || e.mode === 'charge' || e.mode === 'skid' || e.mode === 'stunned') { if (bruiserCharge(state, e, null)) return; }
      if (e.carry > 0) { ai.flee(state, e, 1); e.anim = 'run'; return; }
      if (e.lost) { // stomps over, then stands and looks left and right
        var dl = ai.moveTo(state, e, e.lost.x, e.lost.y, 0.7);
        if (dl < 1.6) { stop(e); e.lockFace = true; e.face = Math.sin(e.t * 3) > 0 ? 1 : -1; }
        e.anim = 'run'; return;
      }
      var h = heroTarget(state, e);
      if (h) {
        if (bruiserCharge(state, e, h)) return;
        if (e.atkCd <= 0 && leap(state, e, h, TU.bruiser.shove)) { v.ak = 'shove'; e.anim = 'charge'; return; }
        approach(state, e, h, 1); e.anim = 'run';
        return;
      }
      common(state, e, 1);
    },
    onHit: function (state, e, src, amount) {
      if (e.stunT > 0) return amount * TU.bruiser.stunMul;   // stunned = vulnerable
      return amount;
    },
    onDefeat: function (state, e) { endTele(state, e.vars.tg); e.z = 0; },
    onLost: function (state, e) { sim.say(state, e, 'Hmm?', 3); }
  });

  // ================================================================= slinger
  // one lobbed acorn at hero v.atk (where it stands now plus leadMul x the class lead), marked where it will land
  function sling(state, e, leadMul) {
    var T = TU.slinger, v = e.vars, th = state.heroes[v.atk], tx = v.tx, ty = v.ty;
    if (th && !th.hidden && !th.dizzy) { var ld = byDiff(T.lead, state) * leadMul; tx = th.x + th.vx * ld; ty = th.y + th.vy * ld; }
    else if (leadMul > 1) return; // nobody to follow up on
    var dd = m.dist(e.x, e.y, tx, ty);
    if (dd > T.range + 1) { tx = e.x + (tx - e.x) / dd * (T.range + 1); ty = e.y + (ty - e.y) / dd * (T.range + 1); }
    var land = MAP.nearestWalkable(state.map, tx, ty, MASK.HERO, 1);
    if (land && !MAP.walkable(state.map, tx, ty, MASK.HERO)) { tx = land.x; ty = land.y; }
    ai.lobAt(state, e, tx, ty, { flight: T.flight, splash: T.splash });
    emit(state, 'shoot', { shooter: e, team: 'enemy', weapon: 'acorn', x: e.x, y: e.y, angle: Math.atan2(ty - e.y, tx - e.x), level: 1, count: 1 });
  }
  SQ.enemies.register('slinger', {
    name: 'Slinger', sprite: 'enemy.slinger', hp: TU.slinger.hp, speed: TU.slinger.speed, radius: 0.36, sight: 10,
    worth: 2, points: 20, powerDrop: 0.08,
    init: function (state, e) { e.atkCd = 1.6; },
    update: function (state, e, dt) {
      var T = TU.slinger, v = e.vars;
      tidy(state, e);
      if (e.mode === 'windup') { // sitting up, band pulled back
        stop(e); e.anim = 'attack'; e.lockFace = true;
        if (e.modeT <= 0) {
          sling(state, e, 1);
          // brave / wild: a quick follow-up acorn or two where the hero is running to (each with its own marker)
          v.vol = Math.max(0, byDiff(T.volley, state) - 1); v.volT = T.volleyGap;
          e.mode = 'release'; e.modeT = 0.4 + T.volleyGap * v.vol;
        }
        return;
      }
      if (e.mode === 'release') {
        stop(e); e.anim = 'attack';
        if (v.vol > 0) { v.volT -= dt; if (v.volT <= 0) { v.vol--; v.volT = T.volleyGap; sling(state, e, 2.2); } }
        if (e.modeT <= 0) { e.mode = 'run'; e.lockFace = false; v.vol = 0; e.atkCd = T.cd * (D(state).enemyFire || 1); }
        return;
      }
      if (e.carry > 0) { ai.flee(state, e, 1); e.anim = 'run'; return; }
      if (e.lost) { // peeks at the spot from a safe distance
        var dl = m.dist(e.x, e.y, e.lost.x, e.lost.y);
        if (dl > 4.5) ai.moveTo(state, e, e.lost.x, e.lost.y, 0.6); else { stop(e); e.lockFace = true; faceTo(e, e.lost.x - e.x, e.lost.y - e.y); }
        e.anim = dl > 4.5 ? 'run' : 'idle'; return;
      }
      var h = heroTarget(state, e);
      if (h) {
        var d = m.dist(e.x, e.y, h.x, h.y);
        var panic = d < T.panic;
        ai.keepDistance(state, e, h, T.min, T.max, panic ? T.panicMul : 1);
        e.anim = 'run';
        if (!panic && e.atkCd <= 0 && d <= T.range && onScreen(state, e.x, e.y) && canAttack(state, e, h)) {
          e.mode = 'windup'; e.modeT = tele(state, T.windup); v.atk = h.idx; v.tx = h.x; v.ty = h.y; e.lockFace = true;
          faceTo(e, h.x - e.x, h.y - e.y); stop(e); e.anim = 'attack';
        }
        return;
      }
      common(state, e, 1);
    },
    onLost: function (state, e) { if (e.lost) e.lost.t = 3; }
  });

  // ================================================================= the Cheetah King
  // modes: 'run' (between attacks) | 'k_roar' (phase-up or summon) | 'k_aim' -> 'k_charge' -> 'k_skid'
  //        | 'k_stomp' (hop, land, rings) | 'k_throw' -> 'k_crownless' (crown away) | 'stunned' (core stunT)
  var CYCLE = { 1: ['charge', 'summon', 'charge'], 2: ['stomp', 'charge', 'throw', 'summon', 'charge', 'stomp', 'throw'],
    3: ['stomp', 'charge2', 'throw', 'summon', 'charge2', 'stomp', 'throw'] };
  SQ.tune.invaders.kingCycle = CYCLE;
  function kingGap(state, e) { return TU.king.gap[e.phase - 1] * (chill(state) ? TU.gapChill : 1); }
  function kingSummon(state, e, n) {
    var cap = byDiff(TU.king.summonCap, state), alive = 0, i;
    for (i = 0; i < state.enemies.length; i++) { var c = state.enemies[i]; if (c.from === 'king' && !c.dizzy && !c.dead) alive++; }
    n = Math.min(n, cap - alive);
    for (i = 0; i < n; i++) {
      var a = state.rng.angle(), p = MAP.nearestWalkable(state.map, e.x + Math.cos(a) * (e.r + 1.3), e.y + Math.sin(a) * (e.r + 1.3), MASK.ENEMY, 3);
      if (!p) continue;
      var c2 = sim.spawnEnemy(state, 'cub', p.x, p.y, { wave: e.wave, hunt: true, from: 'king', spawnT: 0.6 });
      c2.atkCd = 1.2 + i * 0.4;
    }
  }
  function kingRing(state, e) {
    var K = TU.king, g = byDiff(K.gaps, state);
    var tg = sim.shockwave(state, { x: e.x, y: e.y, r0: e.r + 0.2, r1: K.ringR1, speed: K.ringSpeed * (chill(state) ? 0.8 : 1), w: K.ringW, dmg: 1, owner: e.id, tag: 'kingRing' });
    var base = state.rng.angle(), gaps = [];
    for (var k = 0; k < g[0]; k++) gaps.push([m.wrap(base + k * TAU / g[0] + state.rng.range(-0.3, 0.3)), g[1]]);
    tg.gaps = gaps;
    emit(state, 'shake', { amount: 0.5, time: 0.3 });
    return tg;
  }
  // a hero inside a green gap of a king ring is passed by (damage hook; the ring itself is the core's shockwave)
  function inGap(state, h, src) {
    for (var i = 0; i < state.telegraphs.length; i++) {
      var tg = state.telegraphs[i];
      if (!tg.gaps || tg.owner !== src.owner || tg.dead) continue;
      var d = m.dist(h.x, h.y, tg.x, tg.y);
      if (Math.abs(d - tg.r) > tg.w / 2 + h.r + 0.05) continue;
      var a = Math.atan2(h.y - tg.y, h.x - tg.x), slack = h.r / Math.max(0.5, d);
      for (var k = 0; k < tg.gaps.length; k++) if (Math.abs(m.angDiff(a, tg.gaps[k][0])) <= tg.gaps[k][1] - slack * 0.5) return true;
    }
    return false;
  }
  SQ.hooks.add('damage', function (amount, state, target, src) {
    if (src && src.kind === 'shockwave' && target && target.kind === 'hero' && src.team === 'enemy' && inGap(state, target, src)) return 0;
    return amount;
  });
  function kingStart(state, e, act, h) {
    var K = TU.king, v = e.vars;
    v.act = act;
    if (act === 'summon') { e.mode = 'k_roar'; e.modeT = K.roar; v.summonDone = false; v.phaseUp = false; sim.say(state, e, 'ROAR!', 2); return; }
    if (act === 'stomp') {
      e.mode = 'k_stomp'; v.sub = 'hop'; e.modeT = tele(state, K.stompWind);
      var rr = byDiff(K.rings, state); v.rings = e.phase >= 3 ? rr[1] : rr[0];
      v.tg = sim.telegraph(state, { shape: 'circle', x: e.x, y: e.y, r: e.r + 1.1, t: e.modeT, raw: true, owner: e.id, tag: 'stomp' }).id;
      return;
    }
    if (act === 'charge' || act === 'charge2') {
      v.charges = act === 'charge2' && !chill(state) ? 2 : 1;
      return kingAim(state, e, h, 1);
    }
    if (act === 'throw') {
      var dx = h.x - e.x, dy = h.y - e.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
      e.mode = 'k_throw'; e.modeT = tele(state, K.throwWind); v.atk = h.idx;
      v.tdx = dx / dl; v.tdy = dy / dl; faceTo(e, dx, dy);
      var reach = K.crownSpeed * K.crownOut;
      v.tg = lane(state, e, e.x + v.tdx * reach, e.y + v.tdy * reach, 0.8, e.modeT, 'crown');
      sim.say(state, e, 'Catch!', 2);
    }
  }
  function kingAim(state, e, h, windMul) {
    var K = TU.king, v = e.vars;
    if (!h) { e.mode = 'run'; return; }
    var dx = h.x - e.x, dy = h.y - e.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
    v.cdx = dx / dl; v.cdy = dy / dl; v.atk = h.idx;
    var run = clearRun(state, e.x, e.y, v.cdx, v.cdy, K.chargeLen, MASK.ENEMY);
    v.cx = run.x; v.cy = run.y; v.cwall = run.wall;
    e.mode = 'k_aim'; v.wind = e.modeT = tele(state, K.windup * windMul); faceTo(e, dx, dy);
    endTele(state, v.tg);
    v.tg = lane(state, e, run.x, run.y, K.lane, e.modeT, 'charge');
  }
  function kingCancel(state, e) { var v = e.vars; endTele(state, v.tg); v.tg = 0; e.z = 0; }
  function kingUpdate(state, e, dt) {
    var K = TU.king, v = e.vars, h = heroTarget(state, e), i;
    // phase changes at 2/3 and 1/3 of the health: a roar (unhurtable for a moment), rings and cubs
    var frac = e.hp / e.maxHp, ph = frac > 2 / 3 + 1e-9 ? 1 : frac > 1 / 3 + 1e-9 ? 2 : 3;
    if (ph > e.phase) {
      e.phase = ph; kingCancel(state, e);
      e.mode = 'k_roar'; e.modeT = K.roar + 0.3; v.phaseUp = true; v.summonDone = false; v.inv = true; v.act = 'phase'; v.ci = 0;
      stop(e); e.anim = 'roar';
      sim.say(state, e, ph === 2 ? 'GRRR!' : 'ROOOAR!', 2);
      sim.banner(state, ph === 2 ? 'The King is cross!' : 'The King is FURIOUS!', 'wave');
      emit(state, 'shake', { amount: 0.7, time: 0.5 });
      kingRing(state, e);
      return;
    }
    e.z = e.mode === 'k_stomp' ? e.z : Math.max(0, e.z - 0.08);
    switch (e.mode) {
      case 'k_roar': {
        stop(e); e.anim = 'roar';
        var Rt = v.phaseUp ? K.roar + 0.3 : K.roar;
        if (!v.summonDone && e.modeT < Rt * 0.55) {
          v.summonDone = true;
          kingSummon(state, e, byDiff(K.summon, state) + (v.phaseUp ? 0 : e.phase - 1));
          if (v.phaseUp && e.phase >= 3) kingRing(state, e);
        }
        if (e.modeT <= 0) { e.mode = 'run'; v.inv = false; v.phaseUp = false; e.atkCd = kingGap(state, e); }
        return;
      }
      case 'k_aim': {
        stop(e); e.anim = 'charge'; e.lockFace = true;
        var th = state.heroes[v.atk];
        if (e.modeT > v.wind * (1 - K.track) && th && !th.hidden && !th.dizzy) {
          var dx = th.x - e.x, dy = th.y - e.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
          v.cdx = dx / dl; v.cdy = dy / dl; faceTo(e, dx, dy);
          var run = clearRun(state, e.x, e.y, v.cdx, v.cdy, K.chargeLen, MASK.ENEMY);
          v.cx = run.x; v.cy = run.y; v.cwall = run.wall;
          var tg = findTele(state, v.tg); if (tg) { tg.x = e.x; tg.y = e.y; tg.x2 = run.x; tg.y2 = run.y; }
        }
        if (e.modeT <= 0) { e.mode = 'k_charge'; v.dist = 0; v.plan = m.dist(e.x, e.y, v.cx, v.cy) + (v.cwall ? 1.8 : 0.8); v.hitDone = 0; v.cT = 0; sim.say(state, e, 'CHARGE!', 1.5); }
        return;
      }
      case 'k_charge': {
        var sp = e.speed * K.chargeMul;
        e.vx = v.cdx * sp; e.vy = v.cdy * sp; e.anim = 'charge'; e.lockFace = true;
        v.cT += dt; v.dist += sp * dt;
        for (i = 0; i < state.heroes.length; i++) {
          var hh = state.heroes[i];
          if (hh.dizzy || hh.hidden || (v.hitDone & (1 << i))) continue;
          if (m.dist(e.x, e.y, hh.x, hh.y) <= e.r + hh.r + 0.03) {
            v.hitDone |= (1 << i);
            var px = -v.cdy, py = v.cdx; if ((hh.x - e.x) * px + (hh.y - e.y) * py < 0) { px = -px; py = -py; }
            sim.damage(state, hh, 1, { team: 'enemy', owner: e.id, x: e.x, y: e.y, dirX: px + v.cdx * 0.5, dirY: py + v.cdy * 0.5, kind: 'charge' });
          }
        }
        if (e.hitWall && v.cT > 0.12) {
          kingCancel(state, e); stop(e);
          e.mode = 'stunned'; e.stunT = byDiff({ chill: K.stun * 1.3, brave: K.stun, wild: K.stun * 0.8 }, state);
          e.kx -= v.cdx * 2; e.ky -= v.cdy * 2; v.charges = 0;
          sim.say(state, e, 'BONK!', 1); emit(state, 'shake', { amount: 0.8, time: 0.4 });
          return;
        }
        if (v.dist >= v.plan || v.cT > 3.5) { kingCancel(state, e); e.mode = 'k_skid'; e.modeT = 0.6; }
        return;
      }
      case 'k_skid': {
        var f = Math.max(0, e.modeT / 0.6);
        e.vx = v.cdx * e.speed * K.chargeMul * 0.35 * f; e.vy = v.cdy * e.speed * K.chargeMul * 0.35 * f; e.anim = 'charge';
        if (e.modeT <= 0) {
          e.lockFace = false;
          v.charges = (v.charges || 1) - 1;
          if (v.charges > 0 && h) kingAim(state, e, h, 0.75);
          else { e.mode = 'run'; e.atkCd = kingGap(state, e); }
        }
        return;
      }
      case 'stunned': { e.mode = 'run'; e.lockFace = false; e.atkCd = kingGap(state, e) * 0.8; sim.say(state, e, 'Ow ow ow!', 2); return; }
      case 'k_stomp': {
        stop(e); e.anim = v.sub === 'hop' ? 'roar' : 'idle';
        if (v.sub === 'hop') {
          var tot = tele(state, K.stompWind), pr = 1 - Math.max(0, e.modeT) / tot;
          e.z = Math.sin(pr * Math.PI) * 0.9;
          if (e.modeT <= 0) { e.z = 0; kingRing(state, e); v.rings--; v.sub = 'wait'; e.modeT = K.ringEvery * (chill(state) ? 1.25 : 1); sim.say(state, e, 'STOMP!', 0.8); }
        } else {
          var tot2 = K.ringEvery * (chill(state) ? 1.25 : 1), pr2 = 1 - Math.max(0, e.modeT) / tot2;
          e.z = v.rings > 0 ? Math.sin(pr2 * Math.PI) * 0.45 : 0;
          if (e.modeT <= 0) {
            if (v.rings > 0) { e.z = 0; kingRing(state, e); v.rings--; e.modeT = tot2; }
            else { e.mode = 'run'; e.atkCd = kingGap(state, e); }
          }
        }
        return;
      }
      case 'k_throw': {
        stop(e); e.anim = 'roar'; e.lockFace = true;
        if (e.modeT <= 0) {
          var a = Math.atan2(v.tdy, v.tdx);
          var p = sim.spawnProjectile(state, { team: 'enemy', owner: e.id, ownerKind: 'enemy', behave: 'crown', sprite: 'acorn', weapon: 'crown',
            x: e.x + v.tdx * (e.r + 0.3), y: e.y + v.tdy * (e.r + 0.3), z: 1.1, angle: a, speed: K.crownSpeed, life: 8, r: 0.32, dmg: 1, knock: 0,
            vars: { out: K.crownOut, back: false, hit: 0 } });
          v.crownId = p.id; v.crownAway = true; v.crownT = 0;
          emit(state, 'shoot', { shooter: e, team: 'enemy', weapon: 'crown', x: e.x, y: e.y, angle: a, level: 1, count: 1 });
          endTele(state, v.tg); v.tg = 0;
          e.mode = 'k_crownless'; e.lockFace = false;
        }
        return;
      }
      case 'k_crownless': { // the crown is away: he stomps after it, slowly, and takes extra damage
        e.anim = 'run';
        if (h) ai.chase(state, e, h, 0.35); else stop(e);
        if (!v.crownAway) { e.mode = 'run'; e.atkCd = kingGap(state, e) * 0.8; }
        return;
      }
    }
    // 'run': between attacks
    e.lockFace = false;
    if (e.lost) { var ld = ai.moveTo(state, e, e.lost.x, e.lost.y, 0.6); if (ld < 2.5) stop(e); e.anim = ld < 2.5 ? 'idle' : 'run'; return; }
    if (!h) { if (e.tgt && (e.tgt.k === 'pt' || e.tgt.k === 'exit')) goPoint(state, e, 0.6); else stop(e); e.anim = (Math.abs(e.vx) + Math.abs(e.vy)) > 0.1 ? 'run' : 'idle'; return; }
    var d = m.dist(e.x, e.y, h.x, h.y);
    if (d > 4.5) ai.chase(state, e, h, 1);
    else if (d < 2.4) ai.keepDistance(state, e, h, 2.4, 4.5, 0.6);
    else ai.keepDistance(state, e, h, 2.4, 4.5, 0.5);
    e.anim = (Math.abs(e.vx) + Math.abs(e.vy)) > 0.1 ? 'run' : 'idle';
    if (e.atkCd <= 0 && e.spawnT <= 0 && onScreen(state, e.x, e.y)) {
      var cyc = CYCLE[e.phase] || CYCLE[1];
      var act = cyc[(v.ci || 0) % cyc.length]; v.ci = (v.ci || 0) + 1;
      if ((act === 'charge' || act === 'charge2') && !MAP.los(state.map, e.x, e.y, h.x, h.y, MASK.ENEMY)) act = 'summon';
      kingStart(state, e, act, h);
    }
  }
  SQ.enemies.register('king', {
    name: 'Cheetah King', sprite: 'enemy.king', hp: TU.king.hp, speed: TU.king.speed, radius: 0.75, mass: 8, sight: 30,
    hunt: true, boss: true, steals: false, worth: 18, points: 100, dizzyTime: 4, stunAnim: 'dizzy',
    drops: [{ type: 'power', chance: 1 }, { type: 'heart', chance: 1 }, { type: 'heart', chance: 1 }, { type: 'bomb', chance: 1 }],
    init: function (state, e) {
      // the boss sets its own health per class (the plain enemyHp scale made wild fights drag on and chill ones too
      // short); one hero alone fights a smaller King. The King's portal mission may still apply its own hpMul.
      var T = TU.king, M = state.mission, heroes = state.heroes.length;
      var hp = Math.round(T.hp * (T.hpMul[state.diff.id] || 1) * (heroes < 2 ? T.soloMul : 1) * (M && M.hpMul ? M.hpMul : 1));
      e.hp = e.maxHp = Math.max(1, hp);
      e.phase = 1; e.atkCd = 2.2; e.vars.ci = 0; e.vars.inv = false; e.vars.crownAway = false; },
    update: kingUpdate,
    onHit: function (state, e, src, amount) {
      var v = e.vars;
      if (v.inv) return 0;
      var mul = 1;
      if (e.stunT > 0) mul = TU.king.stunMul;
      else if (v.crownAway) mul = TU.king.crownMul;
      amount *= mul;
      // a phase is never skipped: the hit that crosses 2/3 or 1/3 stops right there, wakes him and he roars
      var next = e.phase === 1 ? 2 / 3 : e.phase === 2 ? 1 / 3 : 0;
      if (next > 0 && e.hp - amount <= next * e.maxHp) { amount = Math.max(0.001, e.hp - next * e.maxHp + 0.001); e.stunT = 0; }
      return amount;
    },
    onDefeat: function (state, e) {
      kingCancel(state, e);
      sim.say(state, e, 'Nooo! My crown!', 4);
      emit(state, 'shake', { amount: 1, time: 0.8 });
      for (var i = 0; i < state.enemies.length; i++) {
        var c = state.enemies[i];
        if (c !== e && c.from === 'king' && !c.dizzy && !c.dead) sim.defeat(state, c, { team: 'hero', x: e.x, y: e.y });
      }
      for (var k = 0; k < state.projectiles.length; k++) { var p = state.projectiles[k]; if (p.owner === e.id && p.team === 'enemy') p.dead = true; }
      e.vars.crownAway = false;
    },
    onLost: function (state, e) { sim.say(state, e, 'Where are you?!', 3); }
  });

  // the crown boomerang: flies out (high, over walls), turns, homes back to the king. Hits heroes both ways.
  SQ.projectiles.register('crown', {
    update: function (state, p, dt) {
      var v = p.vars, o = sim.find(state, p.owner);
      if (!o || o.dead || o.dizzy || p.age > 7.5) {
        p.dead = true; if (o && o.vars) o.vars.crownAway = false;
        emit(state, 'projEnd', { p: p, x: p.x, y: p.y, team: p.team, sprite: p.sprite });
        return true;
      }
      var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || TU.king.crownSpeed;
      if (!v.back) {
        if (p.age >= v.out) { v.back = true; v.hit = 0; }
        else { var slow = 1 - 0.45 * (p.age / v.out); p.x += p.vx * slow * dt; p.y += p.vy * slow * dt; }
      }
      if (v.back) {
        var dx = o.x - p.x, dy = o.y - p.y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
        var bs = TU.king.crownSpeed * Math.min(1.25, 0.4 + (p.age - v.out) * 1.2);
        p.vx = dx / dl * sp; p.vy = dy / dl * sp;
        p.x += dx / dl * bs * dt; p.y += dy / dl * bs * dt;
        if (dl < o.r + 0.35) { p.dead = true; v.home = true; o.vars.crownAway = false; sim.say(state, o, 'Hmph!', 2); emit(state, 'projEnd', { p: p, x: p.x, y: p.y, team: p.team, sprite: p.sprite }); return true; }
      }
      p.z = 1.0 + Math.sin(p.age * 3) * 0.12;
      for (var k = 0; k < state.heroes.length; k++) {
        var h = state.heroes[k];
        if (h.dizzy || h.hidden || h.rollInv > 0 || (v.hit & (1 << k))) continue;
        if (m.dist(h.x, h.y, p.x, p.y) <= h.r + p.r) {
          v.hit |= (1 << k);
          if (sim.damage(state, h, 1, { team: 'enemy', owner: p.owner, x: p.x, y: p.y, dirX: p.vx, dirY: p.vy, kind: 'crown' }))
            emit(state, 'projHit', { p: p, x: p.x, y: p.y, z: p.z, team: p.team, sprite: p.sprite, target: h.id, on: 'hero' });
        }
      }
      return true;
    }
  });

  // ================================================================= hostile structures
  // portal: in assault missions (hp > 0) it can be closed, and it trickles out guards while heroes are near
  function guardType(state, spec) {
    if (!spec) return 'cub';
    if (spec.indexOf(':') < 0 && spec.indexOf(',') < 0) return spec;
    var w = {};
    spec.split(',').forEach(function (p) { var b = p.split(':'); if (SQ.enemies.has(b[0])) w[b[0]] = parseFloat(b[1] || '1') || 1; });
    return state.rng.weighted(w) || 'cub';
  }
  SQ.structures.register('portal', {
    name: 'Portal', sprite: 'building.portal', team: 'enemy', hp: 0, r: 0.95, solid: MASK.HERO | MASK.HSHOT,
    init: function (state, s) { s.open = true; s.closable = s.hp > 0; if (s.closable) scale(state, s, 40); s.trickleT = 3; },
    update: function (state, s, dt) {
      if (!s.open || !s.closable || state.result) return;
      var P = TU.portal, near = false;
      for (var i = 0; i < state.heroes.length; i++) { var h = state.heroes[i]; if (!h.dizzy && m.dist(s.x, s.y, h.x, h.y) < (s.wake || P.wake)) near = true; }
      if (!near) return;
      s.trickleT -= dt;
      if (s.trickleT > 0) return;
      s.trickleT = (s.trickle || P.trickle) * (chill(state) ? 1.4 : state.diff.id === 'wild' ? 0.8 : 1);
      var alive = 0;
      for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].from === 'guard' + s.id && !state.enemies[i].dizzy) alive++;
      if (alive >= (s.guards || P.guards)) return;
      state.spawnQueue.push({ type: guardType(state, s.guardType), x: s.x, y: s.y, delay: 0, wave: -1, party: 0, raid: false, hunt: true, from: 'guard' + s.id, portal: s.id });
    }
  });

  // tent: a cheetah camp. Sleeps ('Zz') until a hero comes near or shoots it, then out pour the guards
  // (emerging from the door), and while heroes stay near it sends a few reinforcements. Break it for loot.
  function tentWake(state, s) {
    var v = s.vars;
    if (v.awake) return;
    v.awake = true; v.nextT = state.t + (s.every || TU.tent.every) * (chill(state) ? 1.3 : 1);
    var n = s.guards == null ? TU.tent.guards : s.guards;
    n = Math.max(1, Math.round(n * (state.diff.countMul > 1 ? 1.34 : state.diff.countMul < 1 ? 0.75 : 1)));
    for (var k = 0; k < n; k++) tentSpawn(state, s, k);
    sim.say(state, s, 'Intruders!', 3);
  }
  function tentSpawn(state, s, k) {
    var a = Math.PI * 0.25 + (k - 1) * 0.7, dist = s.r + 0.9;  // out of the door (the door faces screen-down)
    var p = MAP.nearestWalkable(state.map, s.x + Math.cos(a) * dist, s.y + Math.sin(a) * dist, MASK.ENEMY, 3);
    if (!p) return null;
    var e = sim.spawnEnemy(state, guardType(state, s.guardType), s.x + Math.cos(a) * s.r * 0.6, s.y + Math.sin(a) * s.r * 0.6, { hunt: true, from: 'tent' + s.id, spawnT: 0.5 });
    e.vx = (p.x - e.x) / 0.5; e.vy = (p.y - e.y) / 0.5; e.home = { x: p.x, y: p.y }; e.atkCd = 1 + k * 0.3;
    if (!MAP.walkable(state.map, e.x, e.y, MASK.ENEMY)) { e.x = p.x; e.y = p.y; e.vx = e.vy = 0; }
    s.vars.out = (s.vars.out || 0) + 1;
    return e;
  }
  SQ.structures.register('tent', {
    name: 'Camp', sprite: 'prop.tent', team: 'enemy', hp: TU.tent.hp, r: 0.85, solid: MASK.ALL, loot: { orange: 4 },
    init: function (state, s) { scale(state, s, TU.tent.hp); s.vars.awake = false; s.vars.left = s.reserve == null ? TU.tent.reserve : s.reserve; s.vars.out = 0; },
    update: function (state, s, dt) {
      var v = s.vars;
      if (state.result) return;
      var near = ai.nearestHero(state, s.x, s.y, s.wake || TU.tent.wake);
      if (!v.awake) { if (near) tentWake(state, s); return; }
      if (v.left > 0 && near && state.t >= v.nextT) {
        var alive = 0;
        for (var i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (e.from === 'tent' + s.id && !e.dizzy && !e.dead) alive++; }
        if (alive < 2 && tentSpawn(state, s, 1)) v.left--;
        v.nextT = state.t + (s.every || TU.tent.every) * (chill(state) ? 1.3 : 1);
      }
    },
    onHit: function (state, s, src, amount) { tentWake(state, s); return amount; },
    onDestroy: function (state, s) {
      sim.spawnPickup(state, state.rng.chance(0.5) ? 'heart' : 'bomb', s.x, s.y, { pop: true, life: 25 });
      emit(state, 'shake', { amount: 0.3, time: 0.2 });
    }
  });

  // cannon: turns toward the nearest visible hero, shows a red lane for a moment, then fires a big slow acorn
  // straight down it. Only fires while it is on screen and has a clear shot. Hidden heroes are invisible to it.
  SQ.structures.register('cannon', {
    name: 'Acorn cannon', sprite: 'prop.cannon', team: 'enemy', hp: TU.cannon.hp, r: 0.6, solid: MASK.ALL, loot: { orange: 3 },
    init: function (state, s) { scale(state, s, TU.cannon.hp); s.vars.cd = 2.5; s.vars.st = 'idle'; s.aim = s.aim == null ? Math.PI * 0.75 : s.aim; s.flip = false; s.kick = 0; },
    update: function (state, s, dt) {
      var C = TU.cannon, v = s.vars, range = s.range || C.range;
      s.kick = Math.max(0, (s.kick || 0) - dt * 3);
      if (state.result) return;
      if (v.st === 'aim') {
        v.t -= dt;
        if (v.t <= 0) {
          var a = s.aim, ca = Math.cos(a), sa = Math.sin(a);
          sim.spawnProjectile(state, { team: 'enemy', owner: s.id, ownerKind: 'enemy', weapon: 'acorn', sprite: 'acorn', mode: 'straight',
            x: s.x + ca * (s.r + 0.3), y: s.y + sa * (s.r + 0.3), z: 0.6, angle: a, speed: C.speed, range: range + 0.5, dmg: 1, r: 0.26, knock: 0, scale: 1.6 });
          emit(state, 'shoot', { shooter: s, team: 'enemy', weapon: 'acorn', x: s.x, y: s.y, angle: a, level: 1, count: 1 });
          s.kick = 1; v.st = 'idle'; v.cd = (s.rate || C.rate) * (state.diff.enemyFire || 1);
        }
        return;
      }
      v.cd -= dt;
      var h = null, bd = range;
      for (var i = 0; i < state.heroes.length; i++) {
        var hh = state.heroes[i];
        if (hh.dizzy || hh.hidden) continue;
        var d = m.dist(s.x, s.y, hh.x, hh.y);
        if (d < bd && MAP.los(state.map, s.x, s.y, hh.x, hh.y, MASK.ESHOT)) { bd = d; h = hh; }
      }
      if (!h) return;
      var want = Math.atan2(h.y - s.y, h.x - s.x), diff = m.angDiff(s.aim, want), step = C.turn * dt;
      s.aim = m.wrap(s.aim + m.clamp(diff, -step, step));
      s.flip = Math.cos(m.screenAngle(s.aim)) < 0;
      if (v.cd <= 0 && Math.abs(diff) < 0.12 && onScreen(state, s.x, s.y)) {
        v.st = 'aim'; v.t = tele(state, C.aim);
        var ca2 = Math.cos(s.aim), sa2 = Math.sin(s.aim), run = clearRun(state, s.x + ca2 * (s.r + 0.3), s.y + sa2 * (s.r + 0.3), ca2, sa2, range, MASK.ESHOT);
        sim.telegraph(state, { shape: 'line', x: s.x + ca2 * (s.r + 0.3), y: s.y + sa2 * (s.r + 0.3), x2: run.x, y2: run.y, w: 0.7, t: v.t, raw: true, owner: s.id, tag: 'cannon' });
      }
    }
  });

  // ================================================================= drawing hooks (browser only; assigning them is DOM-free)
  var R = SQ.render = SQ.render || {};
  R.drawEnemy = R.drawEnemy || {};
  R.drawProjectile = R.drawProjectile || {};
  R.drawStructure = R.drawStructure || {};
  function iso() { return SQ.iso; }
  R.drawEnemy.bruiser = function (state, e, RR, o) {
    if (e.stunT > 0 && !e.dizzy) {
      o.anim = 'dizzy'; o.rot = Math.sin(iso().time * 10 + e.id) * 0.1;
      if (RR.dizzyStars) RR.dizzyStars(e.x, e.y, RR.top('enemy.bruiser') * 0.8, '#fff3a8');
    }
  };
  R.drawEnemy.sprinter = function (state, e, RR, o) {
    if (e.carry > 0 && !e.dizzy) o.oy = (o.oy || 0) - Math.abs(Math.sin(iso().time * 16 + e.id)) * 5; // the carry pose is one still: bob it
  };
  R.drawEnemy.cub = function (state, e, RR, o) {
    if (e.mode === 'recover' && !e.dizzy) { o.sy = 1 + Math.sin(iso().time * 14) * 0.04; o.move = 0; }
  };
  R.drawEnemy.king = function (state, e, RR, o) {
    var I = iso(), v = e.vars;
    if (e.dizzy) return;
    if (e.stunT > 0) { o.anim = 'dizzy'; o.rot = Math.sin(I.time * 8) * 0.06; if (RR.dizzyStars) RR.dizzyStars(e.x, e.y, 120, '#fff3a8'); }
    if (v.inv) { o.tint = '#ffd84a'; o.tintAmt = 0.35 + 0.2 * Math.sin(I.time * 20); }
    else if (e.mode === 'k_aim' || e.mode === 'k_throw' || (e.mode === 'k_stomp' && v.sub === 'hop')) { o.tint = '#ff3b2f'; o.tintAmt = 0.2 + 0.15 * Math.sin(I.time * 30); o.ox = Math.sin(I.time * 60) * 2; }
    else if (v.crownAway || e.stunT > 0) o.glow = Math.floor(I.time * 6) % 2 ? '#ff6a9a' : '#ffffff';
    if (e.mode === 'k_aim' || e.mode === 'k_throw') I.bubble('!', e.x, e.y, e.z || 0, { oy: 205, color: '#e8553e', size: 26 });
  };
  var crownImg = null;
  function crownSticker() {
    if (crownImg) return crownImg;
    crownImg = iso().sticker(64, 46, function (c) {
      c.fillStyle = '#ffc62a';
      c.beginPath(); c.moveTo(4, 42); c.lineTo(2, 10); c.lineTo(17, 24); c.lineTo(32, 3); c.lineTo(47, 24); c.lineTo(62, 10); c.lineTo(60, 42); c.closePath(); c.fill();
      c.fillStyle = '#e89a12'; c.fillRect(4, 33, 56, 9);
      c.fillStyle = '#ff4d6d'; c.beginPath(); c.arc(32, 22, 5, 0, TAU); c.fill();
      c.fillStyle = '#5ad1ff'; c.beginPath(); c.arc(15, 37, 3.5, 0, TAU); c.arc(49, 37, 3.5, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.arc(12, 20, 2.5, 0, TAU); c.fill();
    }, { outline: 3.5 });
    return crownImg;
  }
  R.drawProjectile.crown = function (state, p, RR, o) {
    var I = iso(), img = crownSticker();
    I.shadow(p.x, p.y, 0, 0.32, 0.25);
    I.add(p.x, p.y, p.z, function (c, q) {
      var k = q.k, w = img.width * 0.62 * k, h = img.height * 0.62 * k;
      c.save(); c.translate(q.x, q.y); c.rotate(Math.sin(p.age * 14) * 0.5); c.scale(Math.cos(p.age * 9) * 0.35 + 0.75, 1);
      c.drawImage(img, -w / 2, -h / 2, w, h); c.restore();
    });
    return true;
  };
  R.drawStructure.tent = function (state, s, RR) {
    var I = iso(), v = s.vars, shake = s.hitT > 0 ? Math.sin(I.time * 70) * 3 * s.hitT / 0.12 : 0;
    var breathe = v.awake ? 1 : 1 + Math.sin(I.time * 2 + s.id) * 0.015;
    I.sprite(s.sprite || 'prop.tent', s.x, s.y, 0, { anim: 'idle', ox: shake, sy: breathe });
    var top = RR.top(s.sprite || 'prop.tent');
    if (!v.awake) I.bubble(Math.floor(I.time * 1.5) % 2 ? 'Zz' : 'Zzz', s.x, s.y, 0, { oy: top + 4, size: 15 });
    if (s.hp < s.maxHp) I.bar(s.x, s.y, 0, s.hp / s.maxHp, { oy: top + 2, w: 46, h: 7 });
    return true;
  };
  R.drawStructure.cannon = function (state, s, RR) {
    var I = iso(), shake = s.hitT > 0 ? Math.sin(I.time * 70) * 3 * s.hitT / 0.12 : 0, k = s.kick || 0;
    var aiming = s.vars.st === 'aim';
    var sx = Math.cos(m.screenAngle(s.aim || 0)) < 0 ? 1 : -1;
    I.sprite(s.sprite || 'prop.cannon', s.x, s.y, 0, { anim: 'idle', flip: !!s.flip, ox: shake + sx * k * 6, sx: 1 + k * 0.08, sy: 1 - k * 0.1,
      tint: aiming ? '#ff3b2f' : null, tintAmt: aiming ? 0.18 + 0.12 * Math.sin(I.time * 24) : 0 });
    var top = RR.top(s.sprite || 'prop.cannon');
    if (s.hp < s.maxHp) I.bar(s.x, s.y, 0, s.hp / s.maxHp, { oy: top + 4, w: 40, h: 6 });
    if (aiming) I.bubble('!', s.x, s.y, 0, { oy: top + 2, color: '#e8553e', size: 18 });
    return true;
  };
  // green safe gaps on the king's shockwave rings: a faint wedge all the way out, and a bright arc on the band
  SQ.hooks.add('renderWorld', function (state, RR) {
    var I = iso(); if (!I) return;
    for (var i = 0; i < state.telegraphs.length; i++) {
      var tg = state.telegraphs[i];
      if (!tg.gaps || tg.dead) continue;
      (function (tg) {
        I.addGround(tg.x, tg.y, function (c, q) {
          var k = q.k;
          function pt(r, a) { var wx = Math.cos(a) * r, wy = Math.sin(a) * r; return [q.x + (wx - wy) * 40 * k, q.y + (wx + wy) * 20 * k]; }
          for (var g = 0; g < tg.gaps.length; g++) {
            var a0 = tg.gaps[g][0] - tg.gaps[g][1], a1 = tg.gaps[g][0] + tg.gaps[g][1], n = 14, s, p;
            c.beginPath();
            for (s = 0; s <= n; s++) { p = pt(tg.r0 || 0.5, a0 + (a1 - a0) * s / n); if (s) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
            for (s = n; s >= 0; s--) { p = pt(tg.r1, a0 + (a1 - a0) * s / n); c.lineTo(p[0], p[1]); }
            c.closePath(); c.fillStyle = 'rgba(126,227,107,0.22)'; c.fill();
            c.beginPath();
            for (s = 0; s <= n; s++) { p = pt(Math.max(0.1, tg.r), a0 + (a1 - a0) * s / n); if (s) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }
            c.lineCap = 'round';
            c.lineWidth = (Math.max(4, tg.w * 18) + 7) * k; c.strokeStyle = '#3b2414'; c.stroke();
            c.lineWidth = (Math.max(4, tg.w * 18) + 3) * k; c.strokeStyle = '#8af07a'; c.stroke();
          }
        });
      })(tg);
    }
  });
  // the boss health bar (bottom centre) with the two phase marks and a crown badge
  SQ.hooks.add('renderScreen', function (state, ctx, RR) {
    if (SQ.ui && SQ.ui.drawsBossBar) return;
    var boss = null;
    for (var i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (e.boss && !e.dead) { boss = e; break; } }
    if (!boss || !ctx) return;
    var I = iso(), W = I.W || 960, H = I.H || 540;
    var w = Math.min(440, W * 0.46), h = 18, x = (W - w) / 2, y = H - 40;
    var f = boss.dizzy ? 0 : m.clamp(boss.hp / boss.maxHp, 0, 1);
    var disp = boss.vars._shown == null ? f : boss.vars._shown;
    disp += (f - disp) * 0.15; boss.vars._shown = disp;
    function rr(x0, y0, w0, h0, r0) { ctx.beginPath(); ctx.moveTo(x0 + r0, y0); ctx.arcTo(x0 + w0, y0, x0 + w0, y0 + h0, r0); ctx.arcTo(x0 + w0, y0 + h0, x0, y0 + h0, r0); ctx.arcTo(x0, y0 + h0, x0, y0, r0); ctx.arcTo(x0, y0, x0 + w0, y0, r0); ctx.closePath(); }
    ctx.save();
    ctx.fillStyle = '#3b2414'; rr(x - 4, y - 4, w + 8, h + 8, (h + 8) / 2); ctx.fill();
    ctx.fillStyle = '#f3e6cf'; rr(x, y, w, h, h / 2); ctx.fill();
    if (disp > f + 0.002) { ctx.fillStyle = '#ffd84a'; rr(x, y, Math.max(h, w * disp), h, h / 2); ctx.fill(); }
    if (f > 0) {
      var g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#ff7a5a'); g.addColorStop(1, '#d9322b');
      ctx.fillStyle = boss.vars.inv ? '#ffd84a' : g; rr(x, y, Math.max(h, w * f), h, h / 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; rr(x + 3, y + 2, Math.max(0, w * f - 6), h * 0.32, h * 0.16); ctx.fill();
    }
    ctx.strokeStyle = '#3b2414'; ctx.lineWidth = 3;
    for (var q = 1; q <= 2; q++) { var mx = x + w * q / 3; ctx.beginPath(); ctx.moveTo(mx, y - 3); ctx.lineTo(mx, y + h + 3); ctx.stroke(); }
    // crown badge
    var cx = x - 6, cy = y + h / 2;
    ctx.fillStyle = '#3b2414'; ctx.beginPath(); ctx.arc(cx, cy, 20, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff4d6'; ctx.beginPath(); ctx.arc(cx, cy, 16.5, 0, TAU); ctx.fill();
    if (I.sticker) { var img = crownSticker(); ctx.drawImage(img, cx - 15, cy - 11, 30, 22); }
    // phase pips
    for (q = 0; q < 3; q++) {
      ctx.fillStyle = q < (boss.phase || 1) ? '#ff5a3c' : 'rgba(59,36,20,0.25)';
      ctx.beginPath(); ctx.arc(x + w * (q + 0.5) / 3, y + h + 11, 4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  });
})();
