/* ORANGE SQUAD — bot.js (Allies lane: the hero bot, which is also the AI buddy). DOM-free.

   SQ.bot.think(state, heroIndex) -> input {mx,my,fire,special,roll[,aimX,aimY]}
     A pure function of the state: its memory lives in hero.bot (plain numbers, so snapshots and determinism keep
     working) and it never touches state.rng. The same bot proves missions completable in the tests, drives every
     hero in the menu's attract mode (config.demo) and plays the second hero as the AI buddy in one-player games.

   PRIORITIES (first that applies wins; dodging is layered on top of all of them)
     dodge     telegraphs (circle, line, expanding ring), lobbed acorns, straight shots, pounces aimed at me and
               charging invaders: step out, and roll (a roll is invulnerable) when it is about to land
     revive    a dizzy partner: run over and hug (keeps shooting while hugging)
     hide      low on hearts with invaders about: duck into the nearest leafy den, stay quiet until healed or the
               leaves are about to fall (never camps: the den's own timer throws everyone out)
     snacks    dropped snacks and snack thieves (defence)
     pickups   worth a detour, shared fairly: a hero who needs it more (the human first) gets it; the bot even
               steers clear of pickups it leaves for the partner, so the magnet radius does not steal them
     cages     free caged friends (in a game with a human the friend then joins the CHILD's line, see allies.js)
     mission   defence/endless: guard the palace, intercept raids, build and upgrade pads in calm moments, shake
               orange trees for oranges, peek at nearby secrets in long breaks. assault: fight what is near, break
               camps and cannons, close portals, walk into trigger zones (boss arenas), reach zones, then explore
     partner   stay on the partner's wing, never in their way
   BUDDY RULES (an AI hero in a game with a human, i.e. !config.demo)
     - deals a bit less damage than a human (SQ.bot.SKILL[diff].dmg, applied by a 'damage' hook)
     - leaves the last hit on big targets (boss, portals, tents, anything with lots of hp) to an active human
     - follows the child's lead in assault missions instead of running off to the objective
     - keeps out of the human's way: never closer than ~1.5 tiles, side-steps when the human walks at it
     - keeps a little orange reserve before building, and never builds the pad the human is standing on
   SKILL  SQ.bot.SKILL.{chill,brave,wild,kid}: react (s before a new danger is noticed), kite (keep-away radius),
     roll (how readily it rolls), crowd (invaders within 3.2 tiles before a melon bomb), dmg (buddy damage).
     Harder classes get a sharper bot (faster reactions, wider kiting, readier rolls). config.botSkill === 'kid'
     is the sloppy test bot (forgets to fire, rarely rolls, dawdles): keep it.
   HELPERS  SQ.bot.pathDir(state, h, gx, gy, out) -> distance   SQ.bot.danger(state, h, skill) -> {x,y,mag,urgent}
            SQ.bot.isHuman(state, h)   SQ.bot.skill(state)   SQ.bot.reserved(state, h, target) -> true = leave it
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var m = SQ.m, MAP = SQ.map, MASK = SQ.MASK;
  var TMP = { x: 0, y: 0 };
  var bot = SQ.bot = SQ.bot || {};

  var SKILL = bot.SKILL = {
    chill: { react: 0.16, kite: 2.7, roll: 0.75, crowd: 3, dmg: 0.85, partnerFar: 6.5 },
    brave: { react: 0.1, kite: 3.0, roll: 0.9, crowd: 4, dmg: 0.8, partnerFar: 6.5 },
    wild: { react: 0.05, kite: 3.3, roll: 1, crowd: 4, dmg: 0.8, partnerFar: 6.5 },
    kid: { react: 0.45, kite: 0, roll: 0.2, crowd: 5, dmg: 1, partnerFar: 8 }
  };
  bot.skill = function (state) { return state.config.botSkill === 'kid' ? SKILL.kid : (SKILL[state.diff.id] || SKILL.brave); };
  bot.isHuman = function (state, h) { return !!h && !h.ai && !state.config.demo; };
  // deterministic pseudo-random 0..1 from numbers (the bot never touches state.rng)
  function hash01(a, b) { var x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); }

  // ---------------------------------------------------------------- path finding
  function pathDir(state, h, gx, gy, out) {
    var d = m.dist(h.x, h.y, gx, gy);
    if (d < 0.05) { out.x = 0; out.y = 0; return 0; }
    if (d < 2.5 || MAP.walkClear(state.map, h.x, h.y, gx, gy, h.r, MASK.HERO)) { out.x = (gx - h.x) / d; out.y = (gy - h.y) / d; return d; }
    var f = MAP.fieldTo(state.map, gx, gy, MASK.HERO, 0.6);
    var fd = MAP.flow(state.map, f, h.x, h.y, out);
    if (fd < 0 || (out.x === 0 && out.y === 0)) { out.x = (gx - h.x) / d; out.y = (gy - h.y) / d; }
    return d;
  }
  bot.pathDir = pathDir;
  function reachable(state, h, x, y) {
    if (MAP.walkClear(state.map, h.x, h.y, x, y, h.r, MASK.HERO)) return true;
    var f = MAP.fieldTo(state.map, x, y, MASK.HERO, 0.6);
    return isFinite(MAP.fieldDist(state.map, f, h.x, h.y));
  }

  // remember goals I cannot walk to for a while (a pickup sealed in a pocket, a cage across a river)
  function goalOk(state, h, mem, key, x, y) {
    var u = mem.unr || (mem.unr = {});
    if (u[key] > state.t) return false;
    if (reachable(state, h, x, y)) return true;
    u[key] = state.t + 12;
    return false;
  }
  // a goal sealed off by breakable crates or fences: the crate to shoot open first (null if none would help)
  function crateUnlock(state, h, x, y) {
    var best = null, bs = Infinity;
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.dead || !(s.hp > 0) || s.team === 'enemy' || s.team === 'hero' || !s.tile) continue;
      var dg = m.dist(s.x, s.y, x, y);
      if (dg > 4.5) continue;
      var f = MAP.fieldTo(state.map, s.x, s.y, MASK.HERO, 0.6), dd = MAP.fieldDist(state.map, f, h.x, h.y);
      if (!isFinite(dd)) continue;
      var sc = dg * 2 + dd * 0.3;
      if (sc < bs) { bs = sc; best = s; }
    }
    return best;
  }
  function crateGoal(c) { return { x: c.x, y: c.y, stop: 2.2, kind: 'crate', tgt: c.id }; }
  // walk to (x, y) if I can; else open the way through crates; else null (and remember it for a while)
  function approach(state, h, mem, key, g) {
    if (goalOk(state, h, mem, key, g.x, g.y)) return g;
    var c = crateUnlock(state, h, g.x, g.y);
    if (c) { mem.unr[key] = 0; return crateGoal(c); }
    return null;
  }

  // ---------------------------------------------------------------- dangers
  // a push vector away from everything about to hurt me. urgent = it lands within a roll's invulnerability
  function danger(state, h, S) {
    S = S || SKILL.brave;
    var vx = 0, vy = 0, urgent = false, i, react = S.react;
    for (i = 0; i < state.telegraphs.length; i++) {
      var tg = state.telegraphs[i];
      if (tg.dead || tg.team !== 'enemy') continue;
      if (tg.shape !== 'ring' && (tg.total - tg.t) < react) continue;
      if (tg.shape === 'line') {
        var dx = tg.x2 - tg.x, dy = tg.y2 - tg.y, l2 = dx * dx + dy * dy || 1;
        var t = m.clamp(((h.x - tg.x) * dx + (h.y - tg.y) * dy) / l2, 0, 1);
        var px = tg.x + dx * t, py = tg.y + dy * t, d = m.dist(h.x, h.y, px, py);
        if (d < tg.w / 2 + h.r + 0.55) {
          var l = Math.sqrt(l2), nx = -dy / l, ny = dx / l;
          var side = (h.x - px) * nx + (h.y - py) * ny;
          if (Math.abs(side) < 0.05) side = ((h.idx + (tg.id % 2)) % 2) ? 1 : -1; // dead centre: pick a side and commit
          if (side < 0) { nx = -nx; ny = -ny; }
          vx += nx * 2.2; vy += ny * 2.2; if (tg.t < 0.4) urgent = true;
        }
      } else if (tg.shape === 'ring') {
        var rd = m.dist(h.x, h.y, tg.x, tg.y), band = (tg.w || 0.7) / 2 + h.r;
        if (rd > (tg.r1 || tg.r) + band + 0.3 || rd < tg.r - band) continue;   // outside its reach, or already passed
        var arrive = (rd - band - tg.r) / Math.max(0.5, tg.grow || 5);
        var ok = rd > 0.01 ? 1 / rd : 1;
        vx += (h.x - tg.x) * ok * 1.6; vy += (h.y - tg.y) * ok * 1.6 + (rd <= 0.01 ? 1 : 0);
        if (arrive < 0.28) urgent = true;
      } else {
        var dd = m.dist(h.x, h.y, tg.x, tg.y);
        if (dd < tg.r + h.r + 0.45) {
          var k = dd > 0.01 ? 1 / dd : 1;
          vx += (h.x - tg.x) * k * 2; vy += (h.y - tg.y) * k * 2 + (dd <= 0.01 ? 1 : 0);
          if (tg.t < 0.35) urgent = true;
        }
      }
    }
    for (i = 0; i < state.projectiles.length; i++) {
      var p = state.projectiles[i];
      if (p.dead || p.team !== 'enemy' || p.age < react) continue;
      if (p.mode === 'lob') {
        var ld = m.dist(h.x, h.y, p.tx, p.ty);
        if (ld < (p.splash || 0.5) + h.r + 0.5) {
          var kk = ld > 0.01 ? 1 / ld : 1; vx += (h.x - p.tx) * kk * 2; vy += (h.y - p.ty) * kk * 2 + (ld <= 0.01 ? 1 : 0);
          if ((p.flight || 1) - p.age < 0.35) urgent = true;
        }
      } else {
        var rx = h.x - p.x, ry = h.y - p.y, sp2 = p.vx * p.vx + p.vy * p.vy || 1;
        var tt = (rx * p.vx + ry * p.vy) / sp2;
        if (tt > 0 && tt < 0.8) {
          var cx = p.x + p.vx * tt - h.x, cy = p.y + p.vy * tt - h.y, rr = h.r + p.r + 0.35;
          if (cx * cx + cy * cy < rr * rr) {
            var sp = Math.sqrt(sp2), qx = -p.vy / sp, qy = p.vx / sp;
            if (qx * -cx + qy * -cy < 0) { qx = -qx; qy = -qy; }
            vx += qx * 1.6; vy += qy * 1.6; if (tt < 0.25) urgent = true;
          }
        }
      }
    }
    for (i = 0; i < state.enemies.length; i++) {
      var e = state.enemies[i];
      if (e.dizzy || e.dead || e.spawnT > 0.3) continue;
      var ex = h.x - e.x, ey = h.y - e.y, ed = Math.sqrt(ex * ex + ey * ey) || 0.01;
      // a pounce winding up on me
      if ((e.mode === 'windup' || e.mode === 'lunge') && (e.vars.atk === h.idx || e.vars.atk == null)) {
        if (ed < 2.4) { vx += ex / ed * 1.6; vy += ey / ed * 1.6; if (e.modeT < 0.2 || e.mode === 'lunge') urgent = true; }
        continue;
      }
      // something charging straight at me (a bruiser dash, the king's charge): step sideways
      var evx = (e.vx || 0) + (e.kx || 0), evy = (e.vy || 0) + (e.ky || 0), es = Math.sqrt(evx * evx + evy * evy);
      if ((e.mode === 'charge' || es > 6) && es > 2 && ed < 7) {
        var tc = (ex * evx + ey * evy) / (es * es);
        if (tc > 0 && tc < 1.2) {
          var mx = e.x + evx * tc - h.x, my = e.y + evy * tc - h.y, rad = e.r + h.r + 0.5;
          if (mx * mx + my * my < rad * rad) {
            var ux = -evy / es, uy = evx / es;
            if (ux * -mx + uy * -my < 0) { ux = -ux; uy = -uy; }
            vx += ux * 2.4; vy += uy * 2.4; if (tc < 0.4) urgent = true;
          }
        }
      }
    }
    return { x: vx, y: vy, mag: Math.sqrt(vx * vx + vy * vy), urgent: urgent };
  }
  bot.danger = danger;

  // ---------------------------------------------------------------- context
  function activeEnemies(state) {
    var out = [];
    for (var i = 0; i < state.enemies.length; i++) { var e = state.enemies[i]; if (!e.dizzy && !e.dead && e.spawnT <= 0.3) out.push(e); }
    return out;
  }
  function nearestEnemy(h, enemies, maxD) {
    var best = null, bd = maxD;
    for (var i = 0; i < enemies.length; i++) { var d = m.dist(h.x, h.y, enemies[i].x, enemies[i].y); if (d < bd) { bd = d; best = enemies[i]; } }
    return best;
  }
  function countNear(x, y, enemies, r) {
    var n = 0;
    for (var i = 0; i < enemies.length; i++) if (m.dist2(x, y, enemies[i].x, enemies[i].y) < r * r) n++;
    return n;
  }

  // a big target: the boss, a portal, a camp, or anything with lots of hit points
  function bigTarget(t) {
    if (!t) return false;
    if (t.kind === 'enemy') return !!t.boss || t.maxHp >= 14;
    if (t.kind === 'structure') return t.team === 'enemy' && t.maxHp >= 8;
    return false;
  }
  // true = a buddy should leave this target for the human (the human gets the last hit on big targets)
  bot.reserved = function (state, h, t, ctx) {
    ctx = ctx || buildCtx(state, h, h.bot || {});
    if (!ctx.buddy || !ctx.humanActive || !bigTarget(t)) return false;
    var hu = ctx.human;
    if (!hu || hu.dizzy || m.dist(hu.x, hu.y, t.x, t.y) > 10) return false;
    return t.hp <= Math.max(2.5, t.maxHp * 0.22);
  };

  function buildCtx(state, h, mem) {
    var ctx = { partner: null, human: null, buddy: false, humanActive: false };
    for (var i = 0; i < state.heroes.length; i++) if (i !== h.idx) { ctx.partner = state.heroes[i]; break; }
    var p = ctx.partner;
    if (p && h.ai && bot.isHuman(state, p)) {
      ctx.human = p; ctx.buddy = true;
      if (p.speedNow > 0.4 || p.firing || p.rollT > 0) mem.humanAct = state.t;
      ctx.humanActive = mem.humanAct != null && state.t - mem.humanAct < 4;
    }
    return ctx;
  }

  // ---------------------------------------------------------------- pickups, shared fairly
  function need(state, h, p) {
    if (!h || h.dizzy) return 0;
    var pd = SQ.pickups.get(p.type);
    if (pd && pd.canUse && !pd.canUse(state, h, p)) return 0;        // it would not take it anyway (full, capped...)
    switch (p.type) {
      case 'power': return h.level < 3 ? 10 - h.level : 2;
      case 'shield': case 'zoom': case 'magnet': return (h.status[p.type] || 0) > 2 ? 1 : 6;
      case 'weaponCrate': return h.weaponT > 3 && h.weapon !== ((SQ.heroes.get(h.type) || {}).weapon || 'orange') ? 2 : 7;
      case 'heart': return h.hearts < h.maxHearts ? 6 + (h.maxHearts - h.hearts) * 2 : 0;
      case 'bomb': return h.specials >= 4 ? 1 : 5 - h.specials * 0.5;
      case 'snack': return 14;
      case 'orange': return 1;
      default: return 2;
    }
  }
  // should hero h leave pickup p for its partner?
  function leaveFor(state, h, p, ctx) {
    var o = ctx.partner;
    if (!o || o.dizzy || p.type === 'snack') return false;
    var mine = need(state, h, p), theirs = need(state, o, p), dO = m.dist(o.x, o.y, p.x, p.y), dMe = m.dist(h.x, h.y, p.x, p.y);
    if (p.type === 'heart' && h.hearts <= 1 && theirs <= mine) return false;       // I really need it
    if (p.life != null && p.life - p.age < 4 && dO > 6) return false;             // about to vanish: better me than nobody
    if (ctx.buddy) {
      if (p.type === 'orange') return dO < 5;                                     // the child likes collecting too
      return theirs >= mine * 0.8 && theirs > 1 && dO < 14;
    }
    return theirs > mine && dO < dMe + 4;
  }

  // ---------------------------------------------------------------- goals
  function denFor(state, h, maxD) {
    var best = null, bd = maxD;
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type !== 'hideout' || s.dead || s.den === 'bare') continue;
      if (s.den === 'shelter' && s.left < 1.5 && h.hidden !== s.id) continue;
      var d = m.dist(h.x, h.y, s.x, s.y);
      if (d < bd && reachable(state, h, s.x, s.y)) { bd = d; best = s; }
    }
    return best;
  }
  function padCost(pad) {
    var td = SQ.towers.get(pad.tower) || {};
    if (!pad.built) return pad.cost == null ? (td.cost || 10) : pad.cost;
    if (pad.level < (td.maxLevel || 2)) return pad.upCost == null ? (td.upCost || 15) : pad.upCost;
    return Infinity;
  }
  function padGoal(state, h, ctx, anchor, maxD) {
    var best = null, bs = Infinity, anyUnbuilt = false, i, pad;
    for (i = 0; i < state.structures.length; i++) { pad = state.structures[i]; if (pad.type === 'pad' && !pad.dead && !pad.built && padCost(pad) <= state.oranges) anyUnbuilt = true; }
    for (i = 0; i < state.structures.length; i++) {
      pad = state.structures[i];
      if (pad.type !== 'pad' || pad.dead) continue;
      var cost = padCost(pad);
      if (!isFinite(cost)) continue;
      if (pad.built && anyUnbuilt) continue;                                  // spread out before upgrading
      var reserve = ctx.buddy ? (pad.built ? 4 : 2) : 0;
      if (state.oranges < cost + reserve) continue;
      if (ctx.human && m.dist(ctx.human.x, ctx.human.y, pad.x, pad.y) < 1.6) continue;   // the child is building it
      if (m.dist(anchor.x, anchor.y, pad.x, pad.y) > maxD) continue;
      var sc = m.dist(h.x, h.y, pad.x, pad.y) + (pad.built ? 5 : 0) + cost * 0.25;
      if (sc < bs) { bs = sc; best = pad; }
    }
    if (!best) return null;
    var on = m.dist(h.x, h.y, best.x, best.y) <= (best.r || 1);
    if (!best.armed && on) return { x: best.x + 2.2, y: best.y + 1.2, stop: 0.3, kind: 'padleave', pad: best.id };
    return { x: best.x + (best.built ? 0.6 : 0), y: best.y + (best.built ? 0.25 : 0), stop: 0.12, kind: 'pad', pad: best.id };
  }
  function treeGoal(state, h, anchor, maxD) {
    var best = null, bd = Infinity;
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type !== 'orangeTree' || s.dead || !(s.fruit > 0)) continue;
      if (m.dist(anchor.x, anchor.y, s.x, s.y) > maxD) continue;
      var d = m.dist(h.x, h.y, s.x, s.y);
      if (d < bd && reachable(state, h, s.x, s.y)) { bd = d; best = s; }
    }
    return best ? { x: best.x, y: best.y, stop: best.r + h.r + 0.3, kind: 'tree' } : null;
  }
  function nextPadCost(state) {
    var c = Infinity;
    for (var i = 0; i < state.structures.length; i++) { var p = state.structures[i]; if (p.type === 'pad' && !p.dead) c = Math.min(c, padCost(p)); }
    return c;
  }
  function wingSpot(state, h, o, out) {
    var a = o.moveAngle, side = h.idx % 2 ? 1 : -1;
    var x = o.x - Math.cos(a) * 1.4 - Math.sin(a) * side * 1.5, y = o.y - Math.sin(a) * 1.4 + Math.cos(a) * side * 1.5;
    if (!MAP.walkable(state.map, x, y, MASK.HERO)) { x = o.x - Math.cos(a) * 2; y = o.y - Math.sin(a) * 2; }
    if (!MAP.walkable(state.map, x, y, MASK.HERO)) { x = o.x; y = o.y; }
    out.x = x; out.y = y;
    return out;
  }
  // would a hero standing here be hidden behind something tall (the palace, a tower)? Sprites are drawn in x + y
  // order, so a tall thing hides whatever stands just behind it (smaller x + y) within its screen width.
  function hiddenSpot(state, x, y) {
    for (var i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.dead) continue;
      var half = s.type === 'palace' ? 3.4 : s.type === 'tower' ? 1.3 : 0, depth = s.type === 'palace' ? 6.5 : 2.6;
      if (!half) continue;
      var dd = (s.x + s.y) - (x + y);
      if (dd > -0.3 && dd < depth && Math.abs((x - y) - (s.x - s.y)) < half) return true;
    }
    return false;
  }
  bot.hiddenSpot = hiddenSpot;
  // a guard post next to the palace, facing the danger; the two heroes take different sides, and never a spot
  // where the camera would only show a see-through copy behind the palace or a tower
  function homePost(state, h, pal, ctx) {
    var face = null, i, bd = Infinity;
    for (i = 0; i < state.raids.length; i++) { var r = state.raids[i]; var d = m.dist(pal.x, pal.y, r.x, r.y); if (d < bd) { bd = d; face = r; } }
    if (!face) for (i = 0; i < state.structures.length; i++) {
      var s = state.structures[i];
      if (s.type === 'portal' && s.open && !s.dead) { var dp = m.dist(pal.x, pal.y, s.x, s.y); if (dp < bd) { bd = dp; face = s; } }
    }
    var a = face ? Math.atan2(face.y - pal.y, face.x - pal.x) : Math.PI * 0.25;
    var off = h.idx % 2 ? 0.95 : -0.95, rad0 = pal.r + 2.1, other = ctx.partner;
    for (var ring = 0; ring < 3; ring++) {
      var rad = rad0 + ring * 1.2;
      for (var k = 0; k < 13; k++) {
        var aa = a + off + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.42;
        var x = pal.x + Math.cos(aa) * rad, y = pal.y + Math.sin(aa) * rad;
        if (!MAP.walkable(state.map, x, y, MASK.HERO) || !MAP.freeCircle(state.map, x, y, h.r + 0.1, MASK.HERO) || hiddenSpot(state, x, y)) continue;
        if (other && !other.dizzy && m.dist(other.x, other.y, x, y) < 2) continue;
        var clash = false;
        for (i = 0; i < state.structures.length; i++) {
          var q = state.structures[i];
          if (!q.dead && (q.type === 'tower' || q.type === 'pad' || q.type === 'hideout' || q.type === 'orangeTree') && m.dist(q.x, q.y, x, y) < 1.4) { clash = true; break; }
        }
        if (!clash) return { x: x, y: y };
      }
    }
    return { x: pal.x + Math.cos(a) * rad0, y: pal.y + Math.sin(a) * rad0 };
  }
  function unexploredSpot(state, h, mem) {
    if (mem.exT > state.t && mem.exX != null) {
      var i0 = Math.floor(mem.exX), j0 = Math.floor(mem.exY);
      if (!state.explored[j0 * state.map.w + i0]) return { x: mem.exX, y: mem.exY };
    }
    var map = state.map, best = null, bd = Infinity, step = 3;
    for (var j = 1; j < map.h; j += step) for (var i = 1; i < map.w; i += step) {
      if (state.explored[j * map.w + i]) continue;
      if (MAP.blocked(map, i, j, MASK.HERO)) continue;
      var d = m.dist(h.x, h.y, i + 0.5, j + 0.5);
      if (d < bd && reachable(state, h, i + 0.5, j + 0.5)) { bd = d; best = { x: i + 0.5, y: j + 0.5 }; }
    }
    if (best) { mem.exX = best.x; mem.exY = best.y; mem.exT = state.t + 6; }
    return best;
  }

  function chooseGoal(state, h, ctx, enemies, mem, S) {
    var M = state.mission, pal = SQ.sim.palace(state), range = SQ.sim.weaponStats(state, h, h.weapon).range, i, d;
    var partner = ctx.partner;
    var threatNear = nearestEnemy(h, enemies, 6);
    // 1. revive the partner
    if (partner && partner.dizzy) return { x: partner.x, y: partner.y, stop: 0.75, kind: 'revive', hold: true };
    // 2. hide when low on hearts and something is about
    var low = h.hearts <= 1 && (h.maxHearts >= 3 || h.hearts < h.maxHearts);
    var staying = h.hidden && h.hearts < Math.min(h.maxHearts, 3);
    if ((low || staying) && (nearestEnemy(h, enemies, 9) || staying)) {
      var den = h.hidden ? SQ.sim.find(state, h.hidden) : denFor(state, h, 11);
      if (den && !(h.hidden && den.left < 0.5)) return { x: den.x, y: den.y, stop: 0.25, kind: 'hide', hold: true };
    }
    // 3. snacks: dropped ones and thieves (defence)
    var snack = null, sd = 20;
    for (i = 0; i < state.pickups.length; i++) { var sp = state.pickups[i]; if (!sp.dead && sp.type === 'snack') { d = m.dist(h.x, h.y, sp.x, sp.y); if (d < sd) { sd = d; snack = sp; } } }
    if (snack) return { x: snack.x, y: snack.y, stop: 0.1, kind: 'snack' };
    var thief = null, thd = Infinity;
    for (i = 0; i < enemies.length; i++) { var en = enemies[i]; if (en.carry > 0) { d = m.dist(h.x, h.y, en.x, en.y); if (d < thd) { thd = d; thief = en; } } }
    if (thief) return { x: thief.x, y: thief.y, stop: range * 0.5, kind: 'thief' };
    // 4. pickups worth a detour
    var best = null, bs = 0;
    mem.leave = 0;
    for (i = 0; i < state.pickups.length; i++) {
      var p = state.pickups[i];
      if (p.dead) continue;
      var w = need(state, h, p), dd = m.dist(h.x, h.y, p.x, p.y);
      if (w <= 0 || dd > (w >= 8 ? 14 : w >= 5 ? 10 : 7)) continue;
      if (leaveFor(state, h, p, ctx)) { if (dd < 4 && !mem.leave) mem.leave = p.id; continue; }
      if (threatNear && w < 5 && dd > 3) continue;
      if (mem.unr && mem.unr['p' + p.id] > state.t) continue;
      var sc = w / (1 + dd);
      if (sc > bs) { bs = sc; best = p; }
    }
    if (best && (bs > 0.35 || !threatNear)) {
      // standing on it and it is still there: it will not be taken (for whatever reason), forget it for a while
      if (m.dist(h.x, h.y, best.x, best.y) < h.r + 0.3) { if (mem.onPk !== best.id) { mem.onPk = best.id; mem.onPkT = state.t; } else if (state.t - mem.onPkT > 1.5) (mem.unr || (mem.unr = {}))['p' + best.id] = state.t + 20; }
      var pg = approach(state, h, mem, 'p' + best.id, { x: best.x, y: best.y, stop: 0.05, kind: 'pickup' });
      if (pg) return pg;
    }
    // 5. cages
    if (!threatNear || M.type === 'assault') {
      var cage = null, cd = ctx.buddy && ctx.humanActive ? 9 : 18;
      for (i = 0; i < state.structures.length; i++) {
        var c = state.structures[i];
        if (c.type !== 'cage' || c.open || c.dead) continue;
        var dc = m.dist(h.x, h.y, c.x, c.y);
        if (ctx.buddy && ctx.humanActive && m.dist(ctx.human.x, ctx.human.y, c.x, c.y) > 10) continue;
        if (dc < cd && !(mem.unr && mem.unr['c' + c.id] > state.t)) { cd = dc; cage = c; }
      }
      if (cage && !nearestEnemy(cage, enemies, 4)) {
        var cg = approach(state, h, mem, 'c' + cage.id, { x: cage.x, y: cage.y, stop: cage.r + h.r + 0.25, kind: 'cage' });
        if (cg) return cg;
      }
    }
    // 6. the mission
    var g = M.type === 'assault' ? assaultGoal(state, h, ctx, enemies, mem, range) : defenceGoal(state, h, ctx, enemies, mem, range, pal);
    if (g) {
      // a buddy follows the child's lead: it does not run off to far-away objectives
      if (ctx.buddy && ctx.humanActive && g.kind !== 'fight' && m.dist(g.x, g.y, ctx.human.x, ctx.human.y) > 9 && M.type === 'assault') g = null;
      else return g;
    }
    if (partner && !partner.dizzy) { wingSpot(state, h, partner, TMP); return { x: TMP.x, y: TMP.y, stop: 0.7, kind: 'partner' }; }
    return { x: h.x, y: h.y, stop: 1, kind: 'idle' };
  }

  function defenceGoal(state, h, ctx, enemies, mem, range, pal) {
    var M = state.mission, i, partner = ctx.partner;
    var anchor = pal || (ctx.human || h);
    if (enemies.length) {
      var pe = null, pd = Infinity;
      for (i = 0; i < enemies.length; i++) {
        var e = enemies[i], dPal = m.dist(anchor.x, anchor.y, e.x, e.y), dMe = m.dist(h.x, h.y, e.x, e.y);
        var score = Math.min(dPal, dMe * 1.2);
        if (e.tgt && e.tgt.k === 'palace') score -= 1.5;
        if (ctx.human && e.tgt && e.tgt.k === 'hero' && e.tgt.i === ctx.human.idx && dMe < 9) score -= 2;   // help the child
        if (e.id === mem.fightId) score -= 1;
        if (score < pd) { pd = score; pe = e; }
      }
      if (pe && (pd < 14 || !pal)) { mem.fightId = pe.id; mem.strayT = 0; return { x: pe.x, y: pe.y, stop: range * 0.62, kind: 'fight', tgt: pe.id }; }
      // stragglers far from home (stuck, or dawdling at the map's edge) keep a wave alive: after a few calm
      // seconds go and fetch them
      mem.strayT = (mem.strayT || 0) + SQ.DT;
      if (mem.strayT > 5 && !(ctx.buddy && ctx.humanActive)) {
        var sx = nearestEnemy(h, enemies, Infinity);
        if (sx) return { x: sx.x, y: sx.y, stop: range * 0.62, kind: 'stray', tgt: sx.id };
      }
    } else mem.strayT = 0;
    var calm = !nearestEnemy(anchor, enemies, 9) && !nearestEnemy(h, enemies, 7);
    if (calm) {
      var pg = padGoal(state, h, ctx, anchor, 16);
      if (pg) return pg;
      var npc = nextPadCost(state);
      if (state.oranges < npc && isFinite(npc)) { var tg = treeGoal(state, h, anchor, 11); if (tg) return tg; }
      var op = null, od = Infinity;
      for (i = 0; i < state.pickups.length; i++) {
        var pk = state.pickups[i];
        if (pk.dead || pk.type !== 'orange' || pk.id === mem.leave) continue;
        if (ctx.buddy && ctx.human && m.dist(ctx.human.x, ctx.human.y, pk.x, pk.y) < 5) continue;
        var d3 = m.dist(h.x, h.y, pk.x, pk.y);
        if (d3 < 10 && m.dist(anchor.x, anchor.y, pk.x, pk.y) < 14 && d3 < od) { od = d3; op = pk; }
      }
      if (op) return { x: op.x, y: op.y, stop: 0.05, kind: 'orange' };
      // a long quiet break: peek at a secret nearby (shows exploring in the attract mode)
      if (!ctx.buddy && M.waveState === 'break' && M.breakT > 7 && pal) {
        for (i = 0; i < state.secrets.list.length; i++) {
          var sc = state.secrets.list[i];
          if (sc.found || m.dist(pal.x, pal.y, sc.x, sc.y) >= 13) continue;
          var sg = approach(state, h, mem, 's' + i, { x: sc.x, y: sc.y, stop: Math.max(0.3, (sc.r || 1) * 0.5), kind: 'secret' });
          if (sg) return sg;
        }
      }
    }
    if (pal) {
      if (ctx.buddy && ctx.humanActive && m.dist(ctx.human.x, ctx.human.y, pal.x, pal.y) > 8) return null;   // go along with the explorer
      var post = homePost(state, h, pal, ctx);
      return { x: post.x, y: post.y, stop: 0.5, kind: 'home' };
    }
    return null;
  }

  function assaultGoal(state, h, ctx, enemies, mem, range) {
    var M = state.mission, i, d;
    // fight whatever is close (or coming for me)
    var fe = null, fd = Infinity;
    for (i = 0; i < enemies.length; i++) {
      var e = enemies[i]; d = m.dist(h.x, h.y, e.x, e.y);
      var mine = e.tgt && e.tgt.k === 'hero' && e.tgt.i === h.idx;
      var lim = mine ? 11 : 8.5;
      if (ctx.human && e.tgt && e.tgt.k === 'hero' && e.tgt.i === ctx.human.idx) { lim = 11; d -= 1.5; }
      if (d > lim) continue;
      if (e.id === mem.fightId) d -= 1;
      if (d < fd) { fd = d; fe = e; }
    }
    if (fe) { mem.fightId = fe.id; return { x: fe.x, y: fe.y, stop: range * 0.62, kind: 'fight', tgt: fe.id }; }
    // hostile structures (camps, cannons, portals) that matter
    var wantOf = {};
    M.objectives.forEach(function (o) { if (!o.done && o.type === 'destroyAll') wantOf[o.of || 'portal'] = true; });
    var target = null, td = Infinity;
    for (i = 0; i < state.structures.length; i++) {
      var st = state.structures[i];
      if (st.dead || st.team !== 'enemy' || !(st.hp > 0) || st.untargetable) continue;
      if (st.type === 'portal' && (!st.open || !st.closable)) continue;
      d = m.dist(h.x, h.y, st.x, st.y);
      if (!wantOf[st.type] && d > 9) continue;                       // side camps only when they are on the way
      if (d < td) { td = d; target = st; }
    }
    if (target) return { x: target.x, y: target.y, stop: Math.min(range * 0.72, 4.5) + target.r, kind: 'structure', tgt: target.id };
    // objectives that need walking
    var boss = null;
    for (i = 0; i < state.enemies.length; i++) if (state.enemies[i].boss && !state.enemies[i].dizzy) boss = state.enemies[i];
    if (boss) return { x: boss.x, y: boss.y, stop: range * 0.65, kind: 'fight', tgt: boss.id };
    for (i = 0; i < M.objectives.length; i++) {
      var o = M.objectives[i];
      if (o.done) continue;
      if (o.type === 'reach' && state.map.zones[o.zone]) {
        var zc = MAP.zoneCenter(state.map.zones[o.zone]), rg = approach(state, h, mem, 'z' + o.zone, { x: zc.x, y: zc.y, stop: 0.5, kind: 'reach' });
        if (rg) return rg;
      }
      if (o.type === 'freeFriends') {
        for (var k = 0; k < state.structures.length; k++) {
          var c = state.structures[k];
          if (c.type !== 'cage' || c.open || c.dead) continue;
          var fg = approach(state, h, mem, 'c' + c.id, { x: c.x, y: c.y, stop: c.r + h.r + 0.25, kind: 'cage' });
          if (fg) return fg;
        }
      }
    }
    // trigger zones not walked into yet (boss arenas, ambushes that open the way)
    var mdef = SQ.missions.get(M.id) || {}, trs = mdef.triggers || [], tz = null, tzd = Infinity;
    for (i = 0; i < trs.length; i++) {
      if (!trs[i].zone || M.trig[i]) continue;
      var z = state.map.zones[trs[i].zone]; if (!z) continue;
      var zc2 = MAP.zoneCenter(z); d = m.dist(h.x, h.y, zc2.x, zc2.y);
      if (d < tzd) { tzd = d; tz = zc2; }
    }
    if (tz) { var tgz = approach(state, h, mem, 't' + Math.floor(tz.x) + ',' + Math.floor(tz.y), { x: tz.x, y: tz.y, stop: 0.5, kind: 'trigger' }); if (tgz) return tgz; }
    var far = nearestEnemy(h, enemies, Infinity);
    if (far) return { x: far.x, y: far.y, stop: range * 0.62, kind: 'fight', tgt: far.id };
    var ex = unexploredSpot(state, h, mem);
    if (ex) return { x: ex.x, y: ex.y, stop: 1.2, kind: 'explore' };
    return null;
  }

  // steer around a circle I must not enter: inside `hard` push straight out; between hard and R slide around it
  // on the side I am already heading to
  var AV = { x: 0, y: 0 };
  function avoidCircle(h, cx, cy, R, hard, v) {
    var dx = h.x - cx, dy = h.y - cy, d = Math.sqrt(dx * dx + dy * dy);
    if (d >= R) return;
    if (d < 1e-3) { dx = 1; dy = 0; d = 1; }
    var nx = dx / d, ny = dy / d;
    if (d < hard) { v.x += nx * 2.5; v.y += ny * 2.5; return; }
    var inward = -(v.x * nx + v.y * ny);
    if (inward <= 0) return;                        // already moving away
    var w = (R - d) / (R - hard);
    // cancel the inward part and keep the tangential part (at least a little, so we go around)
    var tx = -ny, ty = nx;
    if (v.x * tx + v.y * ty < 0) { tx = -tx; ty = -ty; }
    var keep = Math.max(0.6, Math.abs(v.x * tx + v.y * ty));
    v.x = v.x + nx * inward * Math.min(1, w * 1.5) + tx * keep * w * 0.5 + nx * w * 0.3;
    v.y = v.y + ny * inward * Math.min(1, w * 1.5) + ty * keep * w * 0.5 + ny * w * 0.3;
  }

  // ---------------------------------------------------------------- think
  bot.think = function (state, idx) {
    var h = state.heroes[idx], inp = { mx: 0, my: 0, fire: false, special: false, roll: false };
    if (!h || h.dizzy || (state.result && state.result.win)) return inp;
    var mem = h.bot || (h.bot = {});
    if (mem.unr && (state.frame % 300) === idx) for (var uk in mem.unr) if (!(mem.unr[uk] > state.t)) delete mem.unr[uk];   // keep the memory small
    var S = bot.skill(state), kid = state.config.botSkill === 'kid';
    var ctx = buildCtx(state, h, mem);
    var enemies = activeEnemies(state), i;
    var st = SQ.sim.weaponStats(state, h, h.weapon);
    var goal = chooseGoal(state, h, ctx, enemies, mem, S);
    mem.goal = goal.kind;
    var partner = ctx.partner;
    var mvx = 0, mvy = 0;
    var dz = danger(state, h, S);
    var healing = h.hidden && goal.kind === 'hide' && m.dist(h.x, h.y, goal.x, goal.y) < 0.6;
    if (dz.mag > 0.01 && !(h.hidden && goal.kind === 'hide')) {
      mvx = dz.x / dz.mag; mvy = dz.y / dz.mag;
      // do not run into a wall while dodging: slide along it
      if (!MAP.walkable(state.map, h.x + mvx * 0.7, h.y + mvy * 0.7, MASK.HERO)) {
        var ax = -mvy, ay = mvx;
        if (!MAP.walkable(state.map, h.x + ax * 0.7, h.y + ay * 0.7, MASK.HERO)) { ax = -ax; ay = -ay; }
        mvx = ax; mvy = ay;
      }
      // dodging together: do not both dive onto the same spot
      if (partner && !partner.dizzy) {
        var qx = h.x - partner.x, qy = h.y - partner.y, qd = Math.sqrt(qx * qx + qy * qy) || 0.01;
        if (qd < 1.3) { var qw = (1.3 - qd) / 1.3 * 1.2; mvx += qx / qd * qw; mvy += qy / qd * qw; }
      }
      if (dz.urgent && h.rollCd <= 0 && !mem.rollPrev && hash01(state.frame, idx + 1) < S.roll) inp.roll = true;
    } else {
      var gd = m.dist(h.x, h.y, goal.x, goal.y);
      if (gd > goal.stop) { pathDir(state, h, goal.x, goal.y, TMP); mvx = TMP.x; mvy = TMP.y; if (gd < goal.stop + 0.6) { mvx *= 0.6; mvy *= 0.6; } }
      else if (goal.kind === 'fight' || goal.kind === 'structure' || goal.kind === 'thief') {
        // in range: strafe a little so we are not a sitting duck
        var sside = ((state.frame / 90) | 0) % 2 ? 1 : -1, gx = goal.x - h.x, gy = goal.y - h.y, gl = Math.sqrt(gx * gx + gy * gy) || 1;
        mvx = -gy / gl * 0.45 * sside; mvy = gx / gl * 0.45 * sside;
        if (!MAP.walkable(state.map, h.x + mvx * 1.5, h.y + mvy * 1.5, MASK.HERO)) { mvx = -mvx; mvy = -mvy; }
      }
      if (!goal.hold && S.kite > 0) {
        // kite: keep invaders at arm's length, backing off along open ground
        for (i = 0; i < enemies.length; i++) {
          var en = enemies[i], cd = m.dist(h.x, h.y, en.x, en.y);
          if (cd >= S.kite || en.carry > 0) continue;
          var wgt = (S.kite - cd) / S.kite * 2.2 * (en.boss ? 1.5 : 1);
          mvx += (h.x - en.x) / (cd || 0.01) * wgt; mvy += (h.y - en.y) / (cd || 0.01) * wgt;
        }
        var kl = Math.sqrt(mvx * mvx + mvy * mvy);
        if (kl > 0.01 && !MAP.walkable(state.map, h.x + mvx / kl * 0.8, h.y + mvy / kl * 0.8, MASK.HERO)) {
          var sx = -mvy / kl, sy = mvx / kl;
          if (!MAP.walkable(state.map, h.x + sx * 0.8, h.y + sy * 0.8, MASK.HERO)) { sx = -sx; sy = -sy; }
          mvx = sx * kl; mvy = sy * kl;
        }
      }
      // keep out of the partner's way (but hug a dizzy one, and both may share a den)
      if (partner && !partner.dizzy && goal.kind !== 'revive' && !(goal.kind === 'hide' && partner.hidden)) {
        var px = h.x - partner.x, py = h.y - partner.y, pdist = Math.sqrt(px * px + py * py) || 0.01;
        var keep = ctx.buddy ? 1.8 : 1.7;   // wide enough that the two heroes never stand on top of each other on screen
        if (pdist < keep) { var pw = (keep - pdist) / keep * 2.4; mvx += px / pdist * pw; mvy += py / pdist * pw; }
        if (ctx.buddy && partner.speedNow > 1 && pdist < 3.2) {
          // the human is walking and I am in front of them, in their path: get out of the way (this overrides
          // my own goal). Step aside if there is room, otherwise walk on ahead at full speed.
          var pvx = partner.vx / partner.speedNow, pvy = partner.vy / partner.speedNow;
          var along = px * pvx + py * pvy, lat = px * -pvy + py * pvx;
          if (along > -0.2 && Math.abs(lat) < 1.3) {
            var sgn = lat >= 0 ? 1 : -1, cx2 = -pvy * sgn, cy2 = pvx * sgn;
            if (!MAP.walkable(state.map, h.x + cx2 * 0.8, h.y + cy2 * 0.8, MASK.HERO)) { cx2 = -cx2; cy2 = -cy2; }
            if (!MAP.walkable(state.map, h.x + cx2 * 0.8, h.y + cy2 * 0.8, MASK.HERO)) { mvx = pvx; mvy = pvy; }   // narrow path: lead the way
            else { mvx = cx2 + pvx * 0.6; mvy = cy2 + pvy * 0.6; }
            mem.yieldT = state.t;
          }
        }
      }
      // steer clear of pickups left for the partner, of dens (walking through one spends its shelter) and of
      // build pads I do not mean to build
      AV.x = mvx; AV.y = mvy;
      var pullR = SQ.tune.power.pickupRange + (h.status.magnet > 0 ? SQ.tune.power.magnetRange - SQ.tune.power.pickupRange : 0);
      for (i = 0; i < state.pickups.length; i++) {
        var lp = state.pickups[i];
        if (lp.dead || lp.type === 'orange' || m.dist2(h.x, h.y, lp.x, lp.y) > (pullR + 1.2) * (pullR + 1.2) || !leaveFor(state, h, lp, ctx)) continue;
        avoidCircle(h, lp.x, lp.y, pullR + 0.9, pullR + 0.15, AV);
      }
      for (i = 0; i < state.structures.length; i++) {
        var q = state.structures[i];
        if (q.dead) continue;
        var avoid = 0;
        if (q.type === 'hideout' && goal.kind !== 'hide' && q.den !== 'bare') avoid = SQ.tune.hideout.radius + 0.45;
        else if (q.type === 'pad' && goal.kind !== 'pad' && isFinite(padCost(q)) && state.oranges >= padCost(q)) avoid = (q.r || 1) + 0.3;
        if (avoid && (goal.kind !== 'pad' || q.id !== goal.pad)) avoidCircle(h, q.x, q.y, avoid, avoid - 0.45, AV);
      }
      mvx = AV.x; mvy = AV.y;
      var ml = Math.sqrt(mvx * mvx + mvy * mvy);
      if (ml > 1) { mvx /= ml; mvy /= ml; }
    }
    // unstick
    mem.chkT = (mem.chkT || 0) - SQ.DT;
    if (mem.chkT <= 0) {
      var moved = mem.lx == null ? 9 : m.dist(mem.lx, mem.ly, h.x, h.y);
      if (moved < 0.35 && mem.wantMove) { mem.unstickT = 0.7; mem.unstickA = (state.frame * 2.39996 + idx * 1.7) % (Math.PI * 2); }
      mem.lx = h.x; mem.ly = h.y; mem.chkT = 1;
    }
    mem.wantMove = (mvx * mvx + mvy * mvy) > 0.1;
    if (mem.unstickT > 0 && !(dz.mag > 0.01)) { mem.unstickT -= SQ.DT; mvx = Math.cos(mem.unstickA); mvy = Math.sin(mem.unstickA); }
    if (healing) { mvx = 0; mvy = 0; }
    var sd = m.worldToScreenDir(mvx, mvy), mag = Math.min(1, Math.sqrt(mvx * mvx + mvy * mvy));
    inp.mx = sd.x * mag; inp.my = sd.y * mag;

    // ---- fire: smart aim, except that a buddy leaves the last hit on a big target to the human
    if (!healing) {
      var tgt = SQ.sim.findTarget(state, h, st.range, h.aimTarget);
      if (tgt && bot.reserved(state, h, tgt, ctx)) {
        var alt = null, ad = Infinity;
        for (i = 0; i < enemies.length; i++) {
          var a2 = enemies[i]; if (a2 === tgt || bot.reserved(state, h, a2, ctx)) continue;
          var dd2 = m.dist(h.x, h.y, a2.x, a2.y);
          if (dd2 <= st.range && dd2 < ad && MAP.los(state.map, h.x, h.y, a2.x, a2.y, MASK.HSHOT)) { ad = dd2; alt = a2; }
        }
        if (alt) { var lt = ad / Math.max(1, st.speed) * 0.5; inp.aimX = alt.x + (alt.vx || 0) * lt; inp.aimY = alt.y + (alt.vy || 0) * lt; inp.fire = true; }
        mem.leftLast = (mem.leftLast || 0) + 1;
      } else inp.fire = !!tgt;
      // open the way: shoot the crate or fence that seals my goal (when nothing hostile needs shooting)
      if (!tgt && goal.kind === 'crate') {
        var cr = SQ.sim.find(state, goal.tgt);
        if (cr && !cr.dead && m.dist(h.x, h.y, cr.x, cr.y) < Math.min(st.range, 5)) {
          var hit = MAP.raycast(state.map, h.x, h.y, cr.x, cr.y, MASK.HSHOT);
          if (!hit || hit.owner === cr.id || (hit.i === Math.floor(cr.x) && hit.j === Math.floor(cr.y))) { inp.aimX = cr.x; inp.aimY = cr.y; inp.fire = true; }
        }
      }
    }
    // ---- melon bomb when crowded (or on the boss)
    var crowd = countNear(h.x, h.y, enemies, 3.2);
    var bossNear = false;
    for (i = 0; i < enemies.length; i++) if (enemies[i].boss && m.dist(h.x, h.y, enemies[i].x, enemies[i].y) < 4.5 && !bot.reserved(state, h, enemies[i], ctx)) bossNear = true;
    if (!healing && h.specials > 0 && !mem.spPrev && (mem.spT || 0) <= state.t && (crowd >= S.crowd || bossNear)) inp.special = true;
    if (inp.special) mem.spT = state.t + 2.5;
    // ---- 'kid' skill (config.botSkill = 'kid'): sloppy timing, so tests can measure what a young player feels
    if (kid) {
      var ph = (state.frame + idx * 37) % 240;
      if (ph > 170) inp.fire = false;                      // forgets to hold fire now and then
      if (!dz.urgent || ph % 3) inp.roll = false;           // rarely rolls
      if (ph > 200) { inp.mx *= 0.3; inp.my *= 0.3; }       // dawdles
    }
    mem.spPrev = inp.special; mem.rollPrev = inp.roll;
    return inp;
  };

  // ---------------------------------------------------------------- the buddy hits a bit softer than a human
  SQ.hooks.add('damage', function (amount, state, target, src) {
    if (!src || src.team !== 'hero' || src.heroIdx == null || src.heroIdx < 0 || state.config.demo) return amount;
    var h = state.heroes[src.heroIdx];
    if (!h || !h.ai) return amount;
    if (!target || (target.kind !== 'enemy' && target.kind !== 'structure')) return amount;
    return amount * bot.skill(state).dmg;
  }, 50);
})();
