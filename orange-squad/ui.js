/* ORANGE SQUAD — ui.js (UI LANE owns this file, with ui.css and input.js). No DOM access at load time.

   CALLED BY THE CORE (keep these names):
     SQ.ui.init(rootEl, game)        once at boot; rootEl = <div id="sq-ui"> above the canvas
     SQ.ui.drawHud(ctx, state, R)    every frame from render.js after the world is flushed; ctx in LOGICAL px
     SQ.ui.onEvent(ev, state)        every live sim event (game.js)
     SQ.ui.frame(dt, state, game)    every frame; state is null in menus (the title's live attract battle runs here)
   SCREENS (DOM, styled in ui.css). Menu screens live inside the game's 'menu' screen:
     title -> players -> (join, two players) -> heroes -> map -> difficulty -> (controls, first game per device) -> start
     Game screens follow SQ.events 'gameScreen': briefing, pause (gamePause), retry, results; play/cleared show the HUD.
     URL screen=<name> jumps to any of: title players join heroes map difficulty controls briefing pause retry results
     (game screens start a mission first). Extra URL hooks for the UI: unlock=1 (every stop open this session),
     controls=kb1|kb2|pad|touch (which controls card to show).
   SAVE (one key, game.js's 'orangeSquad.v1'): data.stars, data.best (endless best) and data.settings {players, hero,
     buddy, mission, difficulty, autoFire (only once the player flips it), muted (mirrors SQ.audio), unlocked [ids],
     seen {controls kind: true}, slots [2P devices]}.
   PURE HELPERS (tested in Node): U.unlocked(stars, settings) -> {id: true}, U.inputsFor(players, slots, settings, touch)
     -> input setups for SQ.game.start, U.objective(state) -> {items, line, count, icon}, U.controlsKind(...).
   SOUNDS asked of the Audio lane (optional; unknown names should be ignored): SQ.audio.sfx('uiTap'|'uiBack'|'uiJoin'|
     'uiStar'|'uiUnlock').
   MISSION DEF EXTRAS read here if a mission sets them (all optional): news: [artId | [artId, frameOrAnim]] (the
     briefing's "New!" pictures; a built-in table covers the seven fixed ids), mapIcon: [artId, frame] (trail stop).
*/
(function () {
  'use strict';
  var SQ = globalThis.SQ = globalThis.SQ || {};
  var U = SQ.ui = SQ.ui || {};
  var TAU = Math.PI * 2, INK = '#3b2414', CREAM = '#fff6e2';
  var ORDER = ['picnic', 'grove', 'bridges', 'canyon', 'moonlight', 'king', 'endless'];
  var STOPS = [[8, 72], [22, 34], [36, 70], [50.5, 30], [64.5, 70], [78.5, 33], [92, 66]];
  // pictures per mission: trail icon, the goal picture and what is new (the Missions lane may override with md.news)
  var MINFO = {
    picnic: { icon: ['prop.picnic', 'idle'], news: [['tower.snacker', 'idle'], ['prop.hideout', 'idle']] },
    grove: { icon: ['prop.orangeTree', 'idle'], news: [['item.sheet', 'weaponCrate'], ['prop.cage', 'idle'], ['prop.tent', 'idle']] },
    bridges: { icon: ['enemy.sprinter', 'run'], news: [['enemy.sprinter', 'run'], ['enemy.slinger', 'run'], ['tower.mortar', 'idle']] },
    canyon: { icon: ['prop.cannon', 'idle'], news: [['prop.cannon', 'idle'], ['enemy.bruiser', 'run'], ['tower.chill', 'idle']] },
    moonlight: { icon: ['prop.lantern', 'idle'], news: [['prop.lantern', 'idle'], ['enemy.bruiser', 'charge']] },
    king: { icon: ['enemy.king', 'idle'], news: [['enemy.king', 'roar']] },
    endless: { icon: ['building.portal', 'idle'], news: [['enemy.cub', 'run'], ['enemy.sprinter', 'run'], ['enemy.bruiser', 'run']] }
  };
  var MENU_SUBS = { title: 1, players: 1, join: 1, heroes: 1, map: 1, difficulty: 1, controls: 1 };
  var GAME_SUBS = { briefing: 1, play: 1, cleared: 1, retry: 1, results: 1, pause: 1 };

  var root = null, G = null, scr = {}, cur = null, focusEl = null, pics = [], pendingSub = null, bootDone = false;
  var attract = null, attractAcc = 0, attractOff = false, lastRecord = null, joinAt = 0, clock = 0, picT = 0;
  var sel = { players: 1, hero: 'capy', buddy: true, mission: 'picnic', difficulty: 'chill', slots: [null, null] };
  var pulses = {}, toasts = [];
  U.pulses = pulses;

  // ================================================================ pure helpers (Node-tested)
  U.ORDER = ORDER;
  U.unlocked = function (stars, settings) {
    stars = stars || {}; settings = settings || {};
    var out = {}, list = settings.unlocked || [];
    ORDER.forEach(function (id, i) {
      if (i === 0 || settings.unlockAll || (stars[ORDER[i - 1]] || 0) > 0 || (stars[id] || 0) > 0 || list.indexOf(id) >= 0) out[id] = true;
    });
    if ((stars[ORDER[0]] || 0) > 0) out.endless = true; // the arena opens once the first mission is won
    return out;
  };
  /* players 1|2, slots [device, device] ('kbL'|'kbR'|'kb'|'pad<n>'|'touch'), settings (autoFire boolean = the
     player's own choice), touch (a touch device). Returns SQ.input setups. */
  U.inputsFor = function (players, slots, settings, touch) {
    settings = settings || {};
    var forced = typeof settings.autoFire === 'boolean' ? settings.autoFire : null;
    if (players < 2) return [{ scheme: 'kb', mouse: true, pad: 'any', touch: true, autoFire: forced != null ? forced : !!touch }];
    slots = (slots || []).slice(0, 2);
    var used = {};
    slots.forEach(function (d) { if (d) used[d] = 1; });
    for (var i = 0; i < 2; i++) {
      if (slots[i] === 'kb') slots[i] = used.kbL ? 'kbR' : 'kbL';
      if (!slots[i]) { slots[i] = !used.kbL ? 'kbL' : !used.kbR ? 'kbR' : (i ? 'kbR' : 'kbL'); }
      used[slots[i]] = 1;
    }
    return slots.map(function (d) {
      var pad = /^pad\d+$/.test(d) ? +d.slice(3) : -1, isTouch = d === 'touch', scheme = d === 'kbL' || d === 'kbR' ? d : null;
      var af = forced != null ? forced : (isTouch || !!scheme);
      return { scheme: scheme, mouse: false, pad: pad, touch: isTouch, autoFire: af, device: d };
    });
  };
  U.controlsKind = function (players, inputs, lastDevice, touchSeen, padCount) {
    if (players >= 2) return 'kb2';
    if (touchSeen && lastDevice === 'touch') return 'touch';
    if (padCount > 0 && lastDevice === 'gamepad') return 'pad';
    return 'kb1';
  };
  function bossOf(st) { for (var i = 0; i < st.enemies.length; i++) { var e = st.enemies[i]; if (e.boss && !e.dead && !e.sucked) return e; } return null; }
  U.objective = function (st) {
    var M = st.mission, md = SQ.missions.get(M.id) || {}, items = [], out = { items: items, line: '', count: null, icon: null };
    items.push({ key: 'oranges', art: ['item.sheet', 'orange'], text: String(st.oranges | 0), color: '#ffb02e' });
    var sn = st.snacks;
    if (sn && sn.max > 0) items.push({ key: 'snacks', art: ['building.palace', 'idle'], text: sn.stock + '/' + sn.max, color: sn.stock <= Math.ceil(sn.max * 0.3) ? '#ff7a6a' : '#ffd84a' });
    var portals = 0, portalsAll = 0, cages = 0, tents = 0, tentObj = false, cageObj = false, bossObj = false;
    st.structures.forEach(function (s) {
      if (s.type === 'portal' && s.closable) { portalsAll++; if (s.open) portals++; }
      else if (s.type === 'cage' && !s.open) cages++;
      else if (s.type === 'tent' && !s.dead && s.hp > 0) tents++;
    });
    (M.objectives || []).forEach(function (o) {
      if (o.type === 'destroyAll' && o.of === 'tent') tentObj = true;
      if (o.type === 'freeFriends') cageObj = true;
      if (o.type === 'defeatBoss') bossObj = true;
    });
    if (portalsAll > 0) items.push({ key: 'portals', art: ['building.portal', 'idle'], text: String(portals), color: '#d2b0ff' });
    if (tents > 0 && (tentObj || M.type === 'assault')) items.push({ key: 'tents', art: ['prop.tent', 'idle'], text: String(tents), color: '#ffd84a' });
    if (cages > 0) items.push({ key: 'cages', art: ['prop.cage', 'idle'], text: String(cages), color: '#ff9fc4' });
    var waveTxt = null;
    if (M.waves === Infinity || M.type === 'endless') waveTxt = String(Math.max(1, M.endlessN || (M.waveIdx + 1) || 1));
    else if (M.waves > 0) {
      var n = M.waveState === 'done' ? M.waves : M.waveIdx + 1 + (M.waveState === 'break' ? 1 : 0);
      waveTxt = Math.max(1, Math.min(M.waves, n)) + '/' + M.waves;
    }
    if (waveTxt) items.push({ key: 'wave', glyph: 'flag', text: waveTxt, color: '#ffffff' });
    if (st.secrets && st.secrets.total > 0) items.push({ key: 'secrets', glyph: 'gem', text: st.secrets.found + '/' + st.secrets.total, color: '#e7c8ff' });
    var boss = bossOf(st);
    if (M.phase === 'intro') out.line = md.name || '';
    else if (M.phase === 'won') out.line = '';
    else if (boss && !boss.dizzy) { out.line = 'Beat the King!'; out.icon = ['enemy.king', 'idle']; }
    else if (M.waveState === 'break' && M.breakT > 0 && (M.type !== 'assault' || M.waves > 0)) { out.line = 'Next wave'; out.count = Math.ceil(M.breakT); }
    else if (M.type === 'endless') out.line = 'Wave ' + (M.endlessN || M.waveIdx + 1);
    else if (M.type === 'defence') out.line = M.waveState === 'done' ? 'Hooray!' : 'Guard the snacks!';
    else if (portals > 0) out.line = portals > 1 ? 'Close the portals!' : 'Close the portal!';
    else if (tentObj && tents > 0) out.line = 'Clear the camps!';
    else if (cageObj && cages > 0) out.line = 'Free your friends!';
    else if (bossObj && !M.bossDefeated) out.line = 'Find the King!';
    else out.line = 'Go go go!';
    return out;
  };

  // ================================================================ small DOM helpers
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function add(parent, child) { parent.appendChild(child); return child; }
  function sfx(n) { try { if (SQ.audio && SQ.audio.sfx) SQ.audio.sfx(n, {}); } catch (e) { /* optional */ } }
  function button(cls, inner, onClick) {
    var b = el('button', 'sq-btn ' + (cls || ''), inner);
    b.type = 'button';
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (b.disabled) return;
      if (SQ.audio && SQ.audio.unlock) SQ.audio.unlock();
      sfx(/back/.test(cls || '') ? 'uiBack' : 'uiTap');
      b.classList.remove('sq-tap'); void b.offsetWidth; b.classList.add('sq-tap');
      onClick(b, e);
    });
    b.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !b.disabled) setFocus(b); });
    return b;
  }
  var ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 4.8v14.4L19.6 12z" fill="currentColor" stroke="#3b2414" stroke-width="2.2" stroke-linejoin="round"/></svg>',
    back: '<svg viewBox="0 0 24 24"><path d="M14.5 4.5L6.5 12l8 7.5M7 12h12" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9.5 4.5l8 7.5-8 7.5M17 12H5" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    again: '<svg viewBox="0 0 24 24"><path d="M18.5 9A7.5 7.5 0 1 0 19 15" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/><path d="M19.8 3.8v6h-6z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    map: '<svg viewBox="0 0 24 24"><path d="M3 6l5.5-2.5 7 2.5L21 3.5v14.5l-5.5 2.5-7-2.5L3 20.5z" fill="#ffe7a8" stroke="#3b2414" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.5 3.5v14.5M15.5 6v14.5" stroke="#3b2414" stroke-width="1.5"/><path d="M5 14c2-1 3 1 5 0s3-3 5-2 3 1 4-1" fill="none" stroke="#e0552e" stroke-width="1.6" stroke-dasharray="2 1.6"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M3.5 11.5L12 4l8.5 7.5M6 10v9.5h12V10" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 19.5v-5h4v5" fill="none" stroke="currentColor" stroke-width="2.4"/></svg>',
    sound: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4z" fill="currentColor" stroke="#3b2414" stroke-width="1.6" stroke-linejoin="round"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12.5 5v14l-5-4.5H4z" fill="currentColor" stroke="#3b2414" stroke-width="1.6" stroke-linejoin="round"/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="#e0552e" stroke-width="2.6" stroke-linecap="round"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><rect x="5.5" y="4.5" width="4.6" height="15" rx="1.6" fill="currentColor" stroke="#3b2414" stroke-width="1.6"/><rect x="13.9" y="4.5" width="4.6" height="15" rx="1.6" fill="currentColor" stroke="#3b2414" stroke-width="1.6"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M4.5 12.5l5 5L19.5 6.5" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/></svg>',
    lock: '<svg viewBox="0 0 24 24"><path d="M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5" fill="none" stroke="#3b2414" stroke-width="2.6"/><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="#ffd15c" stroke="#3b2414" stroke-width="2"/><circle cx="12" cy="15.3" r="1.7" fill="#3b2414"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 2.4l2.95 6.05 6.65.85-4.9 4.6 1.25 6.6L12 17.2l-5.95 3.3 1.25-6.6-4.9-4.6 6.65-.85z" fill="currentColor" stroke="#3b2414" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    gem: '<svg viewBox="0 0 24 24"><path d="M6 4h12l4 5.5L12 21 2 9.5z" fill="#c58cff" stroke="#3b2414" stroke-width="1.8" stroke-linejoin="round"/><path d="M2 9.5h20M8.5 4L12 21M15.5 4L12 21M6 4l2.5 5.5M18 4l-2.5 5.5" fill="none" stroke="#3b2414" stroke-width="1.1" opacity=".55"/><path d="M7.5 5.5l-2.5 3.5" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".8"/></svg>',
    aim: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    pad: '<svg viewBox="0 0 48 30"><path d="M12 4h24c6 0 9 6 10.5 13S46 29 41 28s-6-6-9-6H16c-3 0-4 5-9 6S0 24 1.5 17 6 4 12 4z" fill="#e8e0f5" stroke="#3b2414" stroke-width="2.2" stroke-linejoin="round"/><path d="M11 11v8M7 15h8" stroke="#3b2414" stroke-width="3" stroke-linecap="round"/><circle cx="36" cy="11.5" r="2.6" fill="#ffd15c" stroke="#3b2414" stroke-width="1.3"/><circle cx="36" cy="19" r="2.6" fill="#7ee36b" stroke="#3b2414" stroke-width="1.3"/><circle cx="32.2" cy="15.2" r="2.6" fill="#5ad1ff" stroke="#3b2414" stroke-width="1.3"/><circle cx="39.8" cy="15.2" r="2.6" fill="#ff7a6a" stroke="#3b2414" stroke-width="1.3"/></svg>',
    hand: '<svg viewBox="0 0 24 24"><path d="M9 11V4.5a1.6 1.6 0 0 1 3.2 0V10l.1-1.2a1.6 1.6 0 0 1 3.2.2V11a1.6 1.6 0 0 1 3.1.3v4.2c0 4-2.6 6.5-6.4 6.5-2.6 0-4.2-1.2-5.5-3.3L4.6 15a1.6 1.6 0 0 1 2.6-1.8L9 15z" fill="#ffe1c2" stroke="#3b2414" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    roll: '<svg viewBox="0 0 24 24"><path d="M5 15a7 7 0 1 1 9.5 5.2" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M11.5 22.5l4-2.5-3.2-3.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mouse: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="6" fill="#e8e0f5" stroke="#3b2414" stroke-width="1.8"/><path d="M12 2.5v7M6 9.5h12" stroke="#3b2414" stroke-width="1.6"/><path d="M6.6 8.8V8a5.4 5.4 0 0 1 4.8-5.4v6.2z" fill="#ffb02e"/></svg>',
    flag: '<svg viewBox="0 0 24 24"><path d="M5.5 21.5V3" stroke="#3b2414" stroke-width="2.4" stroke-linecap="round"/><path d="M6 3.5h12.5l-3 4 3 4H6z" fill="#ff6a4a" stroke="#3b2414" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="#fff" stroke="#3b2414" stroke-width="2"/><circle cx="12" cy="12" r="3.6" fill="#3b2414"/></svg>'
  };
  var FACE = {
    chill: '<svg viewBox="0 0 100 100"><circle cx="50" cy="52" r="43" fill="#7ee36b" stroke="#3b2414" stroke-width="6"/><path d="M29 47q8-9 16 0M55 47q8-9 16 0" fill="none" stroke="#3b2414" stroke-width="5.5" stroke-linecap="round"/><path d="M31 61q19 20 38 0z" fill="#3b2414" stroke="#3b2414" stroke-width="4" stroke-linejoin="round"/><path d="M40 70q10 6 20 0" fill="none" stroke="#ff8fa3" stroke-width="4" stroke-linecap="round"/><ellipse cx="24" cy="60" rx="6.5" ry="4.5" fill="#ff9fb0" opacity=".75"/><ellipse cx="76" cy="60" rx="6.5" ry="4.5" fill="#ff9fb0" opacity=".75"/><path d="M30 26a24 24 0 0 1 22-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/></svg>',
    brave: '<svg viewBox="0 0 100 100"><circle cx="50" cy="52" r="43" fill="#ffb13d" stroke="#3b2414" stroke-width="6"/><path d="M27 36l17 7M73 36l-17 7" stroke="#3b2414" stroke-width="6" stroke-linecap="round"/><circle cx="38" cy="50" r="5.5" fill="#3b2414"/><circle cx="62" cy="50" r="5.5" fill="#3b2414"/><path d="M30 63q20 15 40 0" fill="#fff" stroke="#3b2414" stroke-width="5" stroke-linejoin="round"/><ellipse cx="22" cy="62" rx="6" ry="4" fill="#ff7a5c" opacity=".6"/><ellipse cx="78" cy="62" rx="6" ry="4" fill="#ff7a5c" opacity=".6"/><path d="M30 26a24 24 0 0 1 22-14" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/></svg>',
    wild: '<svg viewBox="0 0 100 100"><path d="M20 30l6-22 10 14 6-18 8 16 8-16 6 18 10-14 6 22z" fill="#ffd84a" stroke="#3b2414" stroke-width="5" stroke-linejoin="round"/><circle cx="50" cy="54" r="41" fill="#ff5f4a" stroke="#3b2414" stroke-width="6"/><circle cx="37" cy="48" r="9.5" fill="#fff" stroke="#3b2414" stroke-width="4"/><circle cx="63" cy="48" r="9.5" fill="#fff" stroke="#3b2414" stroke-width="4"/><circle cx="39" cy="49" r="4" fill="#3b2414"/><circle cx="61" cy="49" r="4" fill="#3b2414"/><path d="M28 64q22 26 44 0z" fill="#3b2414" stroke="#3b2414" stroke-width="4" stroke-linejoin="round"/><path d="M33 65h34l-4 6H37z" fill="#fff"/><path d="M42 80q8-7 16 0" fill="#ff8fa3"/></svg>'
  };
  var DIFF_WORD = { chill: 'Chill', brave: 'Brave', wild: 'Wild' };
  function stars(n, max, cls) {
    var s = '';
    for (var i = 1; i <= (max || 3); i++) s += '<span class="sq-star ' + (i <= n ? 'on' : 'off') + (cls ? ' ' + cls : '') + '" style="--i:' + i + '">' + ICON.star + '</span>';
    return s;
  }
  function data() { return G && G.data ? G.data : { stars: {}, best: {}, settings: {} }; }
  function settings() { return data().settings; }
  function save() { if (G && G.save) G.save(); }
  function heroColor(id) { var d = SQ.heroes.get(id); return d && d.color || (id === 'sparkle' ? '#c46bff' : '#ff7a1a'); }
  function heroIds() { var ids = SQ.heroes.ids(); return ids.length ? ids.slice(0, 2) : ['capy', 'sparkle']; }
  function otherHero(id) { var ids = heroIds(); return ids[0] === id ? (ids[1] || ids[0]) : ids[0]; }

  // ================================================================ art pictures in DOM canvases
  function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function animFrame(en, name, t) {
    if (typeof name === 'number') return name;
    var a = en.anims && (en.anims[name] || (en.names && en.names[name] != null ? null : (en.anims.idle || en.anims.run)));
    if (!a) return en.names && en.names[name] != null ? en.names[name] : 0;
    var n = a.frames.length, i = Math.floor(t * (a.fps || 6));
    i = a.loop === false || a.once ? Math.min(n - 1, i) : i % n;
    return a.frames[i] != null ? a.frames[i] : 0;
  }
  /* spec {id, anim, mode 'fit'|'feet', scale, foot, flip, figs: [{id, anim, dx, flip, scale}]} */
  function pic(cls, spec) {
    var cv = el('canvas', 'sq-pic ' + (cls || ''));
    var p = { cv: cv, spec: spec, t0: now(), drawn: false, key: '' };
    cv._pic = p;
    pics.push(p);
    return cv;
  }
  function setPic(cv, spec) { if (cv && cv._pic) { cv._pic.spec = spec; cv._pic.drawn = false; cv._pic.t0 = now(); } }
  function drawPic(p, force) {
    var cv = p.cv, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h || !SQ.iso || !SQ.iso.art || !SQ.render || !SQ.render.icon) return;
    var dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    var bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; p.drawn = false; }
    var figs = p.spec.figs || [p.spec], t = (now() - p.t0) / 1000, ready = true, animated = false, i, en;
    for (i = 0; i < figs.length; i++) {
      en = SQ.iso.art.get(figs[i].id);
      if (!en || en.status !== 'ok') { ready = false; break; }
      var a = en.anims && en.anims[figs[i].anim];
      if (a && a.frames.length > 1) animated = true;
    }
    if (!ready) return;
    if (p.drawn && !animated && !force) return;
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    for (i = 0; i < figs.length; i++) {
      var f = figs[i]; en = SQ.iso.art.get(f.id);
      var fr = animFrame(en, f.anim || 'idle', t + (f.dt || 0));
      if ((f.mode || p.spec.mode) === 'feet') {
        SQ.render.art(ctx, f.id, fr, w * (0.5 + (f.dx || 0)), h * (f.foot || p.spec.foot || 0.96), h * (f.scale || p.spec.scale || 1), { flip: !!f.flip });
      } else {
        SQ.render.icon(ctx, f.id, fr, w * (0.5 + (f.dx || 0)), h * (0.5 + (f.dy || 0)), Math.min(w, h) * (f.scale || p.spec.scale || 1));
      }
    }
    p.drawn = true;
  }
  function drawPics() {
    for (var i = 0; i < pics.length; i++) {
      var p = pics[i];
      if (!p.cv.isConnected) continue;
      if (p.cv.offsetParent === null) continue; // hidden screen
      drawPic(p);
    }
  }
  function itemPic(frame, cls) { return pic('sq-ico ' + (cls || ''), { id: 'item.sheet', anim: frame, mode: 'fit', scale: 1 }); }
  function artPic(art, cls, scale) { return pic(cls || 'sq-ico', { id: art[0], anim: art[1] || 'idle', mode: 'fit', scale: scale || 1 }); }

  // ================================================================ screens, focus and navigation
  function screen(name, opts) {
    var s = { name: name, el: el('div', 'sq-screen sq-s-' + name + (opts && opts.menu ? ' sq-menu' : ' sq-over')), back: opts && opts.back, onShow: opts && opts.onShow };
    root.appendChild(s.el);
    scr[name] = s;
    return s;
  }
  function show(name, focusSel) {
    for (var k in scr) scr[k].el.classList.toggle('on', k === name);
    cur = name || null;
    setFocus(null);
    if (cur && scr[cur].onShow) scr[cur].onShow();
    if (cur) {
      var list = focusables(), d = focusSel ? scr[cur].el.querySelector(focusSel) : scr[cur].el.querySelector('.sq-default');
      setFocus(d && !d.disabled ? d : list[0] || null);
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('sq-in-menu', !!(cur && MENU_SUBS[cur]));
      document.body.classList.toggle('sq-overlay', !!cur);
    }
    pics.forEach(function (p) { p.drawn = false; });
  }
  U.show = show;
  U.current = function () { return cur; };
  function focusables() {
    if (!cur) return [];
    var b = scr[cur].el.querySelectorAll('.sq-btn'), out = [];
    for (var i = 0; i < b.length; i++) if (!b[i].disabled && b[i].offsetParent !== null) out.push(b[i]);
    return out;
  }
  function setFocus(b) {
    if (focusEl) focusEl.classList.remove('sq-focus');
    focusEl = b || null;
    if (focusEl) focusEl.classList.add('sq-focus');
  }
  function moveFocus(dir) {
    var list = focusables();
    if (!list.length) return;
    if (!focusEl || list.indexOf(focusEl) < 0) { setFocus(list[0]); return; }
    var r0 = focusEl.getBoundingClientRect(), x0 = r0.left + r0.width / 2, y0 = r0.top + r0.height / 2, best = null, bs = Infinity;
    list.forEach(function (b) {
      if (b === focusEl) return;
      var r = b.getBoundingClientRect(), dx = r.left + r.width / 2 - x0, dy = r.top + r.height / 2 - y0;
      var main = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      var side = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
      if (main <= 6) return;
      var sc = main + side * 2.4;
      if (sc < bs) { bs = sc; best = b; }
    });
    if (best) { setFocus(best); sfx('uiTap'); }
  }
  function backBtn(fn) { return button('sq-round sq-backbtn', ICON.back, fn); }

  // ---------------------------------------------------------------- the flow
  function openMenu(name) {
    if (!SQ.missions.has(sel.mission)) sel.mission = G.missionOrder()[0] || 'picnic';
    show(name);
  }
  function goPlayers() { openMenu('players'); }
  function pickPlayers(n) {
    sel.players = n;
    settings().players = n; save();
    if (n === 2) openMenu('join'); else openMenu('heroes');
  }
  function afterDifficulty() {
    var kind = currentControlsKind();
    var seen = settings().seen || {};
    if (!seen[kind]) { controlsFrom = 'menu'; openMenu('controls'); }
    else startGame();
  }
  function currentControlsKind() {
    var I = SQ.input || {};
    if (G.params && G.params.controls) return G.params.controls;
    return U.controlsKind(sel.players, null, I.lastDevice, I.touch && I.touch.seen, I.pad ? I.pad.count : 0) + (sel.players > 1 ? ':' + slotsFilled().join('+') : '');
  }
  function slotsFilled() {
    var ins = U.inputsFor(2, sel.slots.map(function (s) { return s && s.dev; }), {}, false);
    return ins.map(function (i) { return i.device; });
  }
  function startGame() {
    var s = settings();
    s.players = sel.players; s.hero = sel.hero; s.buddy = sel.buddy; s.mission = sel.mission; s.difficulty = sel.difficulty;
    s.slots = sel.slots.map(function (x) { return x && x.dev; });
    save();
    var I = SQ.input || {};
    var cfg = G.configFromParams({ mission: sel.mission, players: String(sel.players), hero: sel.hero, 'class': sel.difficulty, buddy: sel.buddy ? '1' : '0' }, s);
    cfg.inputs = U.inputsFor(sel.players, s.slots, s, !!(G.touch || (I.touch && I.touch.seen)));
    cfg.autoFire = [cfg.inputs[0].autoFire, (cfg.inputs[1] || cfg.inputs[0]).autoFire];
    cfg.auto = false; cfg.screen = null; cfg.warp = 0; cfg.demo = false; cfg.god = false; cfg.give = null; cfg.spawn = null;
    attract = null;
    G.start(cfg);
  }
  U.startGame = startGame;

  // ---------------------------------------------------------------- build every screen once
  var controlsFrom = 'menu', titleMute = null, pauseMute = null, pauseAuto = null;
  function buildTitle() {
    var s = screen('title', { menu: true });
    var box = add(s.el, el('div', 'sq-titlebox'));
    var logo = add(box, el('img', 'sq-logo'));
    logo.alt = 'Orange Squad';
    logo.src = 'assets/orange-squad/ui-logo.png';
    logo.addEventListener('error', function () { var t = el('div', 'sq-logotext', 'ORANGE<br>SQUAD'); logo.replaceWith(t); });
    add(box, button('sq-play sq-default', '<span class="sq-play-ico">' + ICON.play + '</span><span>Play</span>', goPlayers));
    var corner = add(s.el, el('div', 'sq-corner'));
    titleMute = add(corner, button('sq-round sq-mutebtn', ICON.sound, toggleMute));
  }
  function buildPlayers() {
    var s = screen('players', { menu: true, back: function () { openMenu('title'); } });
    var row = add(s.el, el('div', 'sq-row sq-picks'));
    var one = add(row, button('sq-pick sq-pick-players', '', function () { pickPlayers(1); }));
    add(one, pic('sq-pickart', { mode: 'feet', figs: [{ id: 'hero.capy', anim: 'cheer', foot: 0.97, scale: 1.05 }] }));
    add(one, el('div', 'sq-bignum', '1'));
    var two = add(row, button('sq-pick sq-pick-players', '', function () { pickPlayers(2); }));
    add(two, pic('sq-pickart', { mode: 'feet', figs: [{ id: 'hero.capy', anim: 'cheer', dx: -0.2, foot: 0.97, scale: 0.92 }, { id: 'hero.sparkle', anim: 'cheer', dx: 0.2, flip: true, foot: 0.97, scale: 0.92, dt: 0.3 }] }));
    add(two, el('div', 'sq-bignum', '2'));
    s.one = one; s.two = two;
    s.onShow = function () { setTimeout(function () { setFocus(sel.players === 2 ? two : one); }, 0); };
    add(s.el, backBtn(s.back));
  }
  // ---- press-to-join (two players)
  var DEV_ICON = {
    kbL: function () { return '<div class="sq-keys">' + keyT('W', 'A', 'S', 'D') + '</div><div class="sq-keys sq-keys-sm">' + keycap('F', 'fire') + '</div>'; },
    kbR: function () { return '<div class="sq-keys">' + keyT.apply(null, ARROWS) + '</div><div class="sq-keys sq-keys-sm">' + keycap('/', 'fire') + '</div>'; },
    pad: function (n) { return '<div class="sq-devpad">' + ICON.pad + '<b>' + (n + 1) + '</b></div>'; },
    touch: function () { return '<div class="sq-devpad sq-devhand">' + ICON.hand + '</div>'; }
  };
  function keycap(k, cls) { return '<span class="sq-key ' + (cls || '') + '">' + k + '</span>'; }
  function keyT(u, l, d, r) { return '<span class="sq-keyt"><span>' + keycap(u) + '</span><span>' + keycap(l) + keycap(d) + keycap(r) + '</span></span>'; }
  var ARROWS = ['\u2191', '\u2190', '\u2193', '\u2192'];
  function devHTML(dev) {
    if (!dev) return '';
    if (/^pad/.test(dev)) return DEV_ICON.pad(+dev.slice(3));
    return (DEV_ICON[dev] || DEV_ICON.kbL)();
  }
  function buildJoin() {
    var s = screen('join', { menu: true, back: function () { openMenu('players'); } });
    add(s.el, el('div', 'sq-head', '<span class="sq-bigtxt">2</span>'));
    var row = add(s.el, el('div', 'sq-row sq-slots'));
    s.slots = [0, 1].map(function (i) {
      var b = add(row, button('sq-slot', '', function () { if (sel.slots[i]) { sel.slots[i] = null; renderJoin(); } }));
      b.innerHTML = '<div class="sq-ptag">P' + (i + 1) + '</div><div class="sq-dev"></div><div class="sq-press"><span class="sq-hint"></span></div>';
      return b;
    });
    s.go = add(s.el, button('sq-go sq-default', ICON.next, function () {
      var ins = U.inputsFor(2, sel.slots.map(function (x) { return x && x.dev; }), {}, false);
      sel.slots = ins.map(function (i) { return { dev: i.device, auto: false }; });
      openMenu('heroes');
    }));
    s.onShow = function () {
      var I = SQ.input || {}, pads = I.pad ? I.pad.count : 0;
      var saved = settings().slots || [];
      if (!sel.slots[0] && !sel.slots[1]) {
        if (!pads) sel.slots = [{ dev: saved[0] && !/^pad/.test(saved[0]) ? saved[0] : 'kbL', auto: true }, { dev: saved[1] && !/^pad/.test(saved[1]) ? saved[1] : 'kbR', auto: true }];
        else sel.slots = [null, null];
      }
      renderJoin();
    };
    add(s.el, backBtn(s.back));
  }
  function renderJoin() {
    var s = scr.join; if (!s) return;
    var cols = [heroColor(sel.hero), heroColor(otherHero(sel.hero))];
    s.slots.forEach(function (b, i) {
      var sl = sel.slots[i];
      b.style.setProperty('--pc', cols[i]);
      b.classList.toggle('sq-empty', !sl);
      b.classList.toggle('sq-auto', !!(sl && sl.auto));
      b.querySelector('.sq-dev').innerHTML = sl ? devHTML(sl.dev) : '';
      b.querySelector('.sq-hint').innerHTML = sl ? ICON.check : (i === 0 ? keycap('F') : keycap('/')) + ' ' + '<span class="sq-or">' + ICON.pad.replace('<svg', '<svg class="sq-mini"') + '</span>';
    });
  }
  function joinPress(dev) {
    if (cur !== 'join' || !dev || dev === 'mouse') return;
    var taken = sel.slots.map(function (x) { return x && !x.auto ? x.dev : null; });
    if (dev === 'kb') dev = taken.indexOf('kbL') < 0 ? 'kbL' : 'kbR';
    if (taken.indexOf(dev) >= 0) return;
    // a real press takes the first empty slot, else the first slot that was only filled in as a default
    var i = sel.slots.findIndex(function (x) { return !x; });
    if (i < 0) i = sel.slots.findIndex(function (x) { return x && x.auto; });
    if (i < 0) return;
    // a default slot that already holds this device just becomes real
    var same = sel.slots.findIndex(function (x) { return x && x.auto && x.dev === dev; });
    if (same >= 0) i = same;
    sel.slots.forEach(function (x, k) { if (x && x.auto && x.dev === dev && k !== i) sel.slots[k] = null; });
    sel.slots[i] = { dev: dev, auto: false };
    joinAt = now();
    sfx('uiJoin');
    renderJoin();
    var b = scr.join.slots[i]; b.classList.remove('sq-pop'); void b.offsetWidth; b.classList.add('sq-pop');
  }
  // ---- heroes
  function buildHeroes() {
    var s = screen('heroes', { menu: true, back: function () { openMenu(sel.players === 2 ? 'join' : 'players'); } });
    var row = add(s.el, el('div', 'sq-row sq-picks'));
    s.cards = heroIds().map(function (id) {
      var b = add(row, button('sq-pick sq-pick-hero', '', function () { sel.hero = id; renderHeroes(); }));
      b.dataset.hero = id;
      b.style.setProperty('--pc', heroColor(id));
      b.appendChild(pic('sq-pickart', { mode: 'feet', figs: [{ id: 'hero.' + id, anim: 'idle', foot: 0.98, scale: 1.12, flip: id !== heroIds()[0] }] }));
      var d = SQ.heroes.get(id) || {};
      add(b, el('div', 'sq-name', d.name || id));
      var hearts = add(b, el('div', 'sq-hearts'));
      for (var k = 0; k < (d.hearts || 3); k++) hearts.appendChild(itemPic('heart', 'sq-heart'));
      add(b, el('div', 'sq-ptag sq-ptag-card'));
      return b;
    });
    var bottom = add(s.el, el('div', 'sq-row sq-herobottom'));
    s.buddy = add(bottom, button('sq-buddy', '', function () { sel.buddy = !sel.buddy; renderHeroes(); }));
    s.buddy.innerHTML = '<span class="sq-buddyart"></span><span class="sq-buddyword">Buddy</span><span class="sq-toggle"></span>';
    s.buddyPic = pic('sq-buddypic', { mode: 'feet', figs: [{ id: 'hero.sparkle', anim: 'idle', foot: 0.98, scale: 1.15 }] });
    s.buddy.querySelector('.sq-buddyart').appendChild(s.buddyPic);
    s.go = add(bottom, button('sq-go sq-default', ICON.next, function () { openMenu('map'); }));
    s.onShow = renderHeroes;
    add(s.el, backBtn(s.back));
  }
  function renderHeroes() {
    var s = scr.heroes; if (!s) return;
    var two = sel.players === 2, other = otherHero(sel.hero);
    s.cards.forEach(function (b) {
      var id = b.dataset.hero, on = id === sel.hero;
      b.classList.toggle('sq-selected', on);
      b.classList.toggle('sq-second', two && !on);
      var tag = b.querySelector('.sq-ptag-card');
      tag.textContent = two ? (on ? 'P1' : 'P2') : (on ? '' : '');
      tag.style.display = two || on ? '' : 'none';
      if (!two && on) tag.innerHTML = ICON.check;
      setPic(b.querySelector('.sq-pickart'), { mode: 'feet', figs: [{ id: 'hero.' + id, anim: on ? 'cheer' : 'idle', foot: 0.98, scale: 1.12, flip: id !== heroIds()[0] }] });
    });
    s.buddy.style.display = two ? 'none' : '';
    s.buddy.classList.toggle('sq-on', sel.buddy);
    s.buddy.style.setProperty('--pc', heroColor(other));
    s.buddy.querySelector('.sq-toggle').innerHTML = sel.buddy ? ICON.check : ICON.x;
    setPic(s.buddyPic, { mode: 'feet', figs: [{ id: 'hero.' + other, anim: sel.buddy ? 'cheer' : 'dizzy', foot: 0.98, scale: 1.15 }] });
  }
  // ---- the mission map: a little illustrated trail of seven stops
  function buildMap() {
    var s = screen('map', { menu: true, back: function () { openMenu('heroes'); } });
    var card = add(s.el, el('div', 'sq-mapcard'));
    var trail = add(card, el('div', 'sq-trail'));
    var d = 'M ' + STOPS[0][0] + ' ' + STOPS[0][1];
    for (var i = 1; i < STOPS.length; i++) {
      var a = STOPS[i - 1], b = STOPS[i], mx = (a[0] + b[0]) / 2;
      d += ' C ' + mx + ' ' + a[1] + ' ' + mx + ' ' + b[1] + ' ' + b[0] + ' ' + b[1];
    }
    trail.innerHTML = '<svg class="sq-trailsvg" viewBox="0 0 100 100" preserveAspectRatio="none">' +
      '<path d="' + d + '" fill="none" stroke="#c99a5c" stroke-width="16" stroke-linecap="round" vector-effect="non-scaling-stroke" opacity=".55"/>' +
      '<path d="' + d + '" fill="none" stroke="#8a5a2b" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>' +
      '<div class="sq-blob b1"></div><div class="sq-blob b2"></div><div class="sq-blob b3"></div><div class="sq-pond"></div>';
    s.stops = ORDER.map(function (id, i) {
      var b = add(trail, button('sq-stop', '', function () { selectStop(id, true); }));
      b.style.left = STOPS[i][0] + '%'; b.style.top = STOPS[i][1] + '%';
      b.dataset.id = id;
      var info = MINFO[id] || {}, md = SQ.missions.get(id) || {}, ic = md.mapIcon || info.icon || ['building.portal', 'idle'];
      var disc = add(b, el('span', 'sq-disc'));
      disc.appendChild(artPic(ic, 'sq-stopart', 0.92));
      add(b, el('span', 'sq-num', String(i + 1)));
      add(b, el('span', 'sq-stopstars'));
      add(b, el('span', 'sq-lock', ICON.lock));
      return b;
    });
    var prev = add(s.el, el('div', 'sq-preview'));
    s.prevArt = add(prev, pic('sq-prevart', { id: 'building.palace', anim: 'idle', mode: 'fit' }));
    s.prevInfo = add(prev, el('div', 'sq-previnfo'));
    s.go = add(prev, button('sq-go sq-default', ICON.play, function () { if (isOpen(sel.mission)) openMenu('difficulty'); }));
    s.onShow = function () {
      renderMap();
      setTimeout(function () { var b = s.stops[ORDER.indexOf(sel.mission)]; setFocus(b && !b.disabled ? b : s.go); }, 0);
    };
    add(s.el, backBtn(s.back));
  }
  function isOpen(id) {
    var un = U.unlocked(data().stars, Object.assign({}, settings(), { unlockAll: !!(G.params && G.params.unlock) }));
    return !!un[id] && SQ.missions.has(id);
  }
  function selectStop(id, fromClick) {
    if (!isOpen(id)) return;
    if (fromClick && sel.mission === id) { openMenu('difficulty'); return; } // a second tap on the same stop goes on
    sel.mission = id;
    renderMap();
  }
  function renderMap() {
    var s = scr.map; if (!s) return;
    var st = data().stars, best = data().best;
    if (!isOpen(sel.mission)) sel.mission = ORDER.filter(isOpen)[0] || G.missionOrder()[0] || 'picnic';
    s.stops.forEach(function (b) {
      var id = b.dataset.id, open = isOpen(id), on = id === sel.mission;
      b.disabled = !open;
      b.classList.toggle('sq-locked', !open);
      b.classList.toggle('sq-selected', on);
      b.querySelector('.sq-stopstars').innerHTML = open && id !== 'endless' ? stars(st[id] || 0, 3) : '';
    });
    var md = SQ.missions.get(sel.mission) || {}, type = md.type || 'defence';
    var art = sel.mission === 'king' ? ['enemy.king', 'idle'] : type === 'assault' ? ['building.portal', 'idle'] : type === 'endless' ? ['enemy.cub', 'run'] : ['building.palace', 'idle'];
    setPic(s.prevArt, { id: art[0], anim: art[1], mode: 'fit', scale: 1 });
    var extra = sel.mission === 'endless' ? '<div class="sq-best">' + ICON.flag + '<b>' + (best.endless || 0) + '</b></div>' : '<div class="sq-prevstars">' + stars(st[sel.mission] || 0, 3) + '</div>';
    s.prevInfo.innerHTML = '<div class="sq-prevname">' + (md.name || sel.mission) + '</div>' + extra;
  }
  // ---- difficulty faces
  function buildDifficulty() {
    var s = screen('difficulty', { menu: true, back: function () { openMenu('map'); } });
    var row = add(s.el, el('div', 'sq-row sq-picks sq-faces'));
    s.cards = ['chill', 'brave', 'wild'].map(function (id, i) {
      var b = add(row, button('sq-pick sq-face sq-face-' + id, '', function () { sel.difficulty = id; settings().difficulty = id; save(); afterDifficulty(); }));
      b.dataset.diff = id;
      add(b, el('div', 'sq-faceart', FACE[id]));
      add(b, el('div', 'sq-name', DIFF_WORD[id]));
      var cubs = add(b, el('div', 'sq-cubs'));
      for (var k = 0; k <= i; k++) cubs.appendChild(pic('sq-cub', { id: 'enemy.cub', anim: 'run', mode: 'fit', scale: 1.25 }));
      return b;
    });
    s.onShow = function () {
      s.cards.forEach(function (b) { b.classList.toggle('sq-selected', b.dataset.diff === sel.difficulty); });
      setTimeout(function () { setFocus(s.cards[['chill', 'brave', 'wild'].indexOf(sel.difficulty)] || s.cards[0]); }, 0);
    };
    add(s.el, backBtn(s.back));
  }
  // ---- controls picture card
  function ctlRow(keys, art, label) {
    return '<div class="sq-ctl"><div class="sq-ctlkeys">' + keys + '</div><div class="sq-ctlarrow">' + ICON.next + '</div><div class="sq-ctlart" data-art="' + art + '"></div>' + (label ? '<div class="sq-ctlword">' + label + '</div>' : '') + '</div>';
  }
  function ctlColumn(dev, idx, two) {
    var col = two ? '<div class="sq-ptag" style="--pc:' + heroColor(idx === 0 ? sel.hero : otherHero(sel.hero)) + '">P' + (idx + 1) + '</div>' : '';
    var k = keycap;
    if (dev === 'kb1') return col +
      ctlRow(keyT('W', 'A', 'S', 'D') + '<i>/</i>' + keyT.apply(null, ARROWS), 'move', '') +
      ctlRow(k('Space', 'wide'), 'fire', '') + ctlRow(k('E'), 'bomb', '') + ctlRow(k('Shift', 'wide'), 'roll', '') +
      ctlRow('<span class="sq-ctlsvg">' + ICON.mouse + '</span>', 'aim', '');
    if (dev === 'kbL') return col + ctlRow(keyT('W', 'A', 'S', 'D'), 'move') + ctlRow(k('F'), 'fire') + ctlRow(k('G'), 'bomb') + ctlRow(k('H'), 'roll');
    if (dev === 'kbR') return col + ctlRow(keyT.apply(null, ARROWS), 'move') + ctlRow(k('/'), 'fire') + ctlRow(k('.'), 'bomb') + ctlRow(k(','), 'roll');
    if (dev === 'touch') return col +
      ctlRow('<span class="sq-thumb sq-thumb-stick"></span>', 'move') + ctlRow('<span class="sq-thumb sq-thumb-fire"></span>', 'fire') +
      ctlRow('<span class="sq-thumb sq-thumb-bomb"></span>', 'bomb') + ctlRow('<span class="sq-thumb sq-thumb-roll">' + ICON.roll + '</span>', 'roll');
    // gamepad
    return col +
      ctlRow('<span class="sq-padbtn sq-stick">L</span>', 'move') + ctlRow('<span class="sq-padbtn sq-stick">R</span><i>/</i><span class="sq-padbtn sq-a">A</span>', 'fire') +
      ctlRow('<span class="sq-padbtn sq-x">X</span><span class="sq-padbtn sq-b">B</span>', 'bomb') + ctlRow('<span class="sq-padbtn sq-rb">RB</span>', 'roll');
  }
  var CTL_ART = { move: null, fire: ['item.sheet', 'orange'], bomb: ['item.sheet', 'bomb'], roll: 'roll', aim: 'aim' };
  function fillControls() {
    var s = scr.controls, kind = currentControlsKind(), body = s.body;
    var base = kind.split(':')[0], devs = (kind.split(':')[1] || '').split('+');
    var cols;
    if (base === 'kb2') {
      if (!devs[0]) devs = ['kbL', 'kbR'];
      cols = devs.map(function (d, i) { return '<div class="sq-ctlcol">' + ctlColumn(/^pad/.test(d) ? 'pad' : d, i, true) + '</div>'; }).join('');
    } else cols = '<div class="sq-ctlcol">' + ctlColumn(base === 'touch' ? 'touch' : base === 'pad' ? 'pad' : 'kb1', 0, false) + '</div>';
    body.innerHTML = cols;
    var arts = body.querySelectorAll('.sq-ctlart');
    for (var i = 0; i < arts.length; i++) {
      var a = arts[i].dataset.art, h = arts[i];
      if (a === 'move') h.appendChild(pic('sq-ctlpic', { mode: 'feet', figs: [{ id: 'hero.' + sel.hero, anim: 'run', foot: 0.98, scale: 1.25 }] }));
      else if (a === 'roll' || a === 'aim') h.innerHTML = '<span class="sq-ctlsvg">' + ICON[a] + '</span>';
      else h.appendChild(itemPic(CTL_ART[a][1], 'sq-ctlpic'));
    }
    s.kind = kind;
  }
  function buildControls() {
    var s = screen('controls', { menu: true, back: function () { if (controlsFrom === 'pause') { show('pause'); } else openMenu('difficulty'); } });
    var card = add(s.el, el('div', 'sq-card sq-ctlcard'));
    s.body = add(card, el('div', 'sq-ctlbody'));
    s.go = add(card, button('sq-go sq-default', ICON.check, function () {
      var se = settings(); se.seen = se.seen || {}; se.seen[s.kind] = true; save();
      if (controlsFrom === 'pause') { show('pause'); return; }
      startGame();
    }));
    s.onShow = fillControls;
    add(s.el, backBtn(s.back));
  }
  // ---- briefing: what to protect or where to go, and what is new
  function buildBriefing() {
    var s = screen('briefing', { back: function () { pendingSub = 'map'; G.quit(); } });
    var card = add(s.el, el('div', 'sq-card sq-briefcard'));
    s.name = add(card, el('div', 'sq-title'));
    s.goal = add(card, el('div', 'sq-goal'));
    s.news = add(card, el('div', 'sq-news'));
    s.go = add(card, button('sq-go sq-gobig sq-default', ICON.play, function () { G.begin(); }));
  }
  function fillBriefing() {
    var s = scr.briefing, st = G.state; if (!st) return;
    var md = SQ.missions.get(st.mission.id) || {}, info = MINFO[st.mission.id] || {}, type = st.mission.type;
    s.name.textContent = md.name || st.mission.id;
    s.goal.innerHTML = '';
    var heroes = { mode: 'feet', figs: [{ id: 'hero.' + st.heroes[0].type, anim: 'run', dx: st.heroes[1] ? -0.18 : 0, foot: 0.97, scale: 1 }].concat(st.heroes[1] ? [{ id: 'hero.' + st.heroes[1].type, anim: 'run', dx: 0.18, foot: 0.97, scale: 1, dt: 0.2 }] : []) };
    function g(node) { s.goal.appendChild(node); return node; }
    var boss = st.mission.id === 'king' || (st.mission.objectives || []).some(function (o) { return o.type === 'defeatBoss'; });
    if (type === 'defence') {
      g(pic('sq-goalart sq-ga-cubs', { mode: 'fit', figs: [{ id: 'enemy.cub', anim: 'run', scale: 0.62, dx: -0.2, dy: -0.22 }, { id: 'enemy.cub', anim: 'run', scale: 0.62, dx: -0.22, dy: 0.2, dt: 0.2 }] }));
      g(el('div', 'sq-goalarrow sq-bad', ICON.next));
      var pal = g(el('div', 'sq-goalpal'));
      pal.appendChild(pic('sq-goalart', { id: 'building.palace', anim: 'idle', mode: 'fit' }));
      pal.appendChild(el('div', 'sq-shield', ICON.check));
      g(el('div', 'sq-goalarrow sq-good sq-flip', ICON.next));
      g(pic('sq-goalart', heroes));
    } else if (type === 'endless') {
      g(pic('sq-goalart', heroes));
      g(el('div', 'sq-goalarrow sq-bad sq-flip', ICON.next));
      g(pic('sq-goalart sq-ga-cubs', { mode: 'fit', figs: [{ id: 'enemy.cub', anim: 'run', scale: 0.55, dx: -0.22, dy: -0.2 }, { id: 'enemy.sprinter', anim: 'run', scale: 0.55, dx: 0.2, dy: -0.05, dt: 0.1 }, { id: 'enemy.cub', anim: 'run', scale: 0.55, dx: -0.1, dy: 0.24, dt: 0.3 }] }));
      g(el('div', 'sq-goalflag', ICON.flag + '<b>' + ((data().best.endless) || 0) + '</b>'));
    } else {
      g(pic('sq-goalart', heroes));
      g(el('div', 'sq-goalarrow sq-good', ICON.next));
      var tgt = g(el('div', 'sq-goalpal'));
      tgt.appendChild(pic('sq-goalart', boss ? { id: 'enemy.king', anim: 'idle', mode: 'fit' } : { id: 'building.portal', anim: 'idle', mode: 'fit' }));
      tgt.appendChild(el('div', 'sq-shield sq-x', ICON.x));
    }
    var news = (md.news || info.news || []).map(function (n) { return typeof n === 'string' ? [n, 'idle'] : n; });
    s.news.innerHTML = '';
    s.news.style.display = news.length ? '' : 'none';
    if (news.length) {
      s.news.appendChild(el('div', 'sq-newtag', 'New!'));
      news.slice(0, 4).forEach(function (n) { var b = add(s.news, el('div', 'sq-newitem')); b.appendChild(artPic(n, 'sq-newart', n[0] === 'item.sheet' ? 0.8 : 1)); });
    }
  }
  // ---- pause
  function buildPause() {
    var s = screen('pause', { back: function () { G.pause(false); } });
    var card = add(s.el, el('div', 'sq-card sq-pausecard'));
    add(card, el('div', 'sq-head sq-pausehead', ICON.pause));
    var main = add(card, el('div', 'sq-row'));
    add(main, button('sq-go sq-gobig sq-default', ICON.play, function () { G.pause(false); }));
    var row = add(card, el('div', 'sq-row sq-tools'));
    function tool(icon, word, fn, cls) { var b = add(row, button('sq-tool ' + (cls || ''), '<span class="sq-toolico">' + icon + '</span><span class="sq-toolword">' + word + '</span>', fn)); return b; }
    tool(ICON.again, 'Again', function () { G.restart(); });
    tool(ICON.map, 'Map', function () { pendingSub = 'map'; G.quit(); });
    pauseMute = tool(ICON.sound, 'Sound', toggleMute, 'sq-mutebtn');
    pauseAuto = tool(ICON.aim, 'Auto', toggleAuto, 'sq-autobtn');
    tool(ICON.pad, 'Keys', function () { controlsFrom = 'pause'; show('controls'); });
    tool(ICON.home, 'Arcade', function () { location.href = 'index.html'; });
    s.onShow = function () { syncToggles(); };
  }
  function toggleMute() {
    if (!SQ.audio) return;
    if (SQ.audio.toggleMute) SQ.audio.toggleMute(); else if (SQ.audio.setMuted) SQ.audio.setMuted(!SQ.audio.muted);
    settings().muted = !!SQ.audio.muted; save();
    syncToggles();
  }
  function autoOn() { var c = G.config || {}; return !!(c.autoFire && c.autoFire[0]); }
  function toggleAuto() {
    var on = !autoOn(), c = G.config || {};
    c.autoFire = [on, on];
    (c.inputs || []).forEach(function (i) { i.autoFire = on; });
    if (G.lastConfig) { G.lastConfig.autoFire = [on, on]; (G.lastConfig.inputs || []).forEach(function (i) { i.autoFire = on; }); }
    if (SQ.input && SQ.input.players) SQ.input.players.forEach(function (p) { p.autoFire = on; });
    if (G.state && G.state.config) G.state.config.autoFire = [on, on];
    settings().autoFire = on; save();
    syncToggles();
  }
  var lastMuted = null;
  function syncToggles() {
    var m = !!(SQ.audio && SQ.audio.muted);
    lastMuted = m;
    [titleMute, pauseMute].forEach(function (b) {
      if (!b) return;
      var ico = b.querySelector('.sq-toolico') || b;
      ico.innerHTML = m ? ICON.mute : ICON.sound;
      b.classList.toggle('sq-off', m);
    });
    if (pauseAuto) pauseAuto.classList.toggle('sq-off', !autoOn());
  }
  // ---- retry (brave/wild): kind
  function buildRetry() {
    var s = screen('retry', { back: function () { pendingSub = 'map'; G.quit(); } });
    var card = add(s.el, el('div', 'sq-card sq-retrycard'));
    s.art = add(card, pic('sq-retryart', { mode: 'feet', figs: [{ id: 'hero.capy', anim: 'dizzy', dx: -0.2, foot: 0.96 }, { id: 'hero.sparkle', anim: 'dizzy', dx: 0.2, flip: true, foot: 0.96 }] }));
    s.title = add(card, el('div', 'sq-title', 'So close!'));
    var row = add(card, el('div', 'sq-row'));
    add(row, button('sq-go sq-gobig sq-default', ICON.again, function () { G.retry(); }));
    add(row, button('sq-round sq-mapbtn', ICON.map, function () { pendingSub = 'map'; G.quit(); }));
  }
  function fillRetry() {
    var s = scr.retry, st = G.state; if (!st) return;
    setPic(s.art, { mode: 'feet', figs: st.heroes.map(function (h, i) { return { id: 'hero.' + h.type, anim: 'dizzy', dx: st.heroes.length > 1 ? (i ? 0.2 : -0.2) : 0, flip: i === 1, foot: 0.96 }; }) });
    s.title.textContent = ['So close!', 'Oops!', 'Again?'][(st.mission.retries || 0) % 3];
  }
  // ---- results
  function buildResults() {
    var s = screen('results', { back: function () { pendingSub = 'map'; G.quit(); } });
    var card = add(s.el, el('div', 'sq-card sq-resultcard'));
    s.title = add(card, el('div', 'sq-title'));
    s.stars = add(card, el('div', 'sq-bigstars'));
    s.stats = add(card, el('div', 'sq-stats'));
    s.friends = add(card, el('div', 'sq-friends'));
    var row = add(card, el('div', 'sq-row'));
    s.next = add(row, button('sq-go sq-gobig', ICON.next, function () { G.next(); }));
    s.again = add(row, button('sq-round sq-againbtn', ICON.again, function () { G.restart(); }));
    s.map = add(row, button('sq-round sq-mapbtn', ICON.map, function () { pendingSub = 'map'; G.quit(); }));
  }
  function fillResults(d) {
    var s = scr.results, st = G.state; if (!st) return;
    var r = st.result || (d && d.result) || { win: true, stars: 3, secretsFound: st.secrets.found, secretsTotal: st.secrets.total, splats: st.stats.splats, preview: true };
    var endless = st.mission.type === 'endless', rec = lastRecord || (d && d.record) || {};
    s.title.textContent = endless ? 'Great run!' : r.win ? 'You did it!' : 'Nice try!';
    s.stars.innerHTML = endless ? '<div class="sq-endless">' + ICON.flag + '<b>' + (r.wave || st.mission.endlessN || 1) + '</b></div>' : stars(r.win ? r.stars || 1 : 0, 3, 'sq-popin');
    var html = '';
    var sec = r.secretsTotal != null ? r.secretsTotal : st.secrets.total;
    if (sec) html += '<div class="sq-stat">' + ICON.gem + '<b>' + (r.secretsFound != null ? r.secretsFound : st.secrets.found) + '/' + sec + '</b></div>';
    html += '<div class="sq-stat sq-stat-splat"><span class="sq-statpic"></span><b>' + (r.splats != null ? r.splats : st.stats.splats) + '</b></div>';
    if (endless) html += '<div class="sq-stat sq-stat-best' + (rec.newBest ? ' sq-newbest' : '') + '">' + ICON.star + '<b>' + (r.points || st.stats.points || 0) + '</b>' + (rec.newBest ? '<span class="sq-newtag">New!</span>' : '') + '</div>';
    s.stats.innerHTML = html;
    var sp = s.stats.querySelector('.sq-statpic');
    if (sp) sp.appendChild(pic('sq-ico', { id: 'enemy.cub', anim: 'dizzy', mode: 'fit', scale: 1.2 }));
    var fr = [];
    st.friends.forEach(function (f) { if (fr.indexOf(f.type) < 0) fr.push(f.type); });
    s.friends.innerHTML = '';
    s.friends.style.display = fr.length ? '' : 'none';
    fr.forEach(function (t, i) { var c = add(s.friends, el('div', 'sq-friend')); c.style.setProperty('--i', i); c.appendChild(pic('sq-friendpic', { id: 'friend.' + t, anim: 'idle', mode: 'fit', scale: 1.05 })); });
    var ids = G.missionOrder(), i = ids.indexOf(st.mission.id), hasNext = r.win && !endless && i >= 0 && i + 1 < ids.length && SQ.missions.has(ids[i + 1]);
    s.next.style.display = hasNext ? '' : 'none';
    s.again.classList.toggle('sq-default', !hasNext);
    s.next.classList.toggle('sq-default', hasNext);
    if (!hasNext) { s.again.className = s.again.className.replace('sq-round', 'sq-go sq-gobig'); }
    else s.again.className = s.again.className.replace('sq-go sq-gobig', 'sq-round');
    if (r.win && !r.preview) setTimeout(function () { sfx('uiStar'); }, 400);
  }

  // ================================================================ init + events
  U.init = function (rootEl, game) {
    root = rootEl; G = game;
    if (!root || typeof document === 'undefined') return;
    root.innerHTML = '';
    var se = settings();
    if (se.hero && SQ.heroes.has(se.hero)) sel.hero = se.hero;
    if (se.players) sel.players = se.players === 2 ? 2 : 1;
    if (se.buddy != null) sel.buddy = !!se.buddy;
    if (se.difficulty && SQ.difficulty[se.difficulty]) sel.difficulty = se.difficulty;
    if (se.mission && SQ.missions.has(se.mission)) sel.mission = se.mission;
    if (typeof se.muted === 'boolean' && SQ.audio && SQ.audio.setMuted && !!SQ.audio.muted !== se.muted) SQ.audio.setMuted(se.muted);
    buildTitle(); buildPlayers(); buildJoin(); buildHeroes(); buildMap(); buildDifficulty(); buildControls();
    buildBriefing(); buildPause(); buildRetry(); buildResults();
    show(null);
    if (SQ.input) SQ.input.onPress = joinPress;
    SQ.events.on('gameScreen', function (p) {
      var s = p.screen;
      if (s === 'menu') { onMenu(); return; }
      if (MENU_SUBS[s]) { pendingSub = s; setTimeout(function () { G.quit(); }, 0); return; }
      if (s === 'pause') { setTimeout(function () { if (G.state) { G.setScreen('play'); G.pause(true); } }, 0); return; }
      if (s === 'briefing') { fillBriefing(); show('briefing'); return; }
      if (s === 'results') { fillResults(p.data); show('results'); return; }
      if (s === 'retry') { fillRetry(p.data); show('retry'); return; }
      show(null);
    });
    SQ.events.on('gamePause', function (p) { if (p.paused) show('pause'); else if (cur === 'pause' || cur === 'controls') show(null); });
    SQ.events.on('gameResult', function (p, st) {
      lastRecord = p.record || null;
      var r = p.result;
      if (r && r.win && st) {
        var se2 = settings(), ids = ORDER, i = ids.indexOf(st.mission.id), nx = ids[i + 1];
        se2.unlocked = se2.unlocked || [];
        if (nx && se2.unlocked.indexOf(nx) < 0) { se2.unlocked.push(nx); sfx('uiUnlock'); }
        save();
      }
    });
    SQ.events.on('gameStart', function () { lastRecord = null; toasts.length = 0; });
    SQ.events.on('menuAction', function (p) {
      if (!cur) return;
      var a = p.action;
      if (cur === 'join' && a === 'ok' && now() - joinAt < 250) return; // that press was a join
      if (a === 'up' || a === 'down' || a === 'left' || a === 'right') { moveFocus(a); return; }
      if (a === 'ok') { if (focusEl && !focusEl.disabled) focusEl.click(); return; }
      if (a === 'back') {
        if (cur === 'pause' && p.code === 'Escape') return; // Escape also sends 'pause', which resumes
        if (scr[cur] && scr[cur].back) { sfx('uiBack'); scr[cur].back(); }
      }
    });
  };
  function onMenu() {
    var first = !bootDone; bootDone = true;
    var ps = first && G.params && G.params.screen;
    if (ps && GAME_SUBS[ps]) { setTimeout(function () { G.start(G.configFromParams()); }, 0); return; }
    var target = pendingSub || (ps && MENU_SUBS[ps] ? ps : 'title');
    pendingSub = null;
    if (target === 'join' && !sel.slots[0] && !sel.slots[1]) sel.players = 2;
    if (target === 'controls') controlsFrom = 'menu';
    openMenu(target);
  }

  U.onEvent = function (ev, state) {
    var t = SQ.iso ? SQ.iso.time : 0;
    switch (ev.type) {
      case 'pickup': if (ev.item === 'orange' || ev.item === 'snack') pulses.oranges = t; break;
      case 'heroHurt': if (ev.hero) pulses['hurt' + ev.hero.idx] = t; break;
      case 'levelUp': case 'levelDown': case 'weaponGet': case 'powerUp': if (ev.hero) pulses['hero' + ev.hero.idx] = t; break;
      case 'snackStolen': case 'snackLost': pulses.snacks = t; break;
      case 'secretFound': pulses.secrets = t; toast(t, { glyph: 'gem', text: 'Secret!' }); break;
      case 'friendFreed': if (ev.friend) toast(t, { art: ['friend.' + ev.friend.type, 'idle'], text: 'Friend!' }); break;
      case 'portalClosed': pulses.portals = t; toast(t, { art: ['building.portal', 'idle'], text: 'Closed!' }); break;
      case 'towerBuilt': pulses.oranges = t; break;
    }
  };
  function toast(t, o) { o.t = t; toasts.push(o); if (toasts.length > 2) toasts.shift(); }

  // ================================================================ per frame: attract battle, pictures, toggles
  U.frame = function (dt, state, game) {
    clock += dt;
    if (!root || !G) return;
    var I = SQ.input;
    if (I && I.touch) I.touch.enabled = G.screen === 'play' && !G.paused && !!G.state;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('sq-playing', !!G.state && (G.screen === 'play' || G.screen === 'cleared') && !G.paused);
    }
    if (G.screen === 'menu' && !G.state) runAttract(dt);
    picT += dt;
    if (picT > 1 / 30) { picT = 0; drawPics(); }
    if (SQ.audio && !!SQ.audio.muted !== lastMuted) { syncToggles(); if (G.data) { settings().muted = !!SQ.audio.muted; save(); } }
  };
  function newAttract() {
    var iso = SQ.iso, ids = G.missionOrder(), id = SQ.missions.has('endless') ? 'endless' : (ids[0] || 'picnic');
    try {
      attract = SQ.sim.create({ mission: id, players: 2, heroes: heroIds(), demo: true, god: true, difficulty: 'brave',
        seed: ((Date.now() % 99991) >>> 0) + 1, viewW: iso.W, viewH: iso.H, spawn: 'cub:5', give: 'triple' });
      for (var n = 0; n < 60 * 6 && !attract.result; n++) SQ.sim.step(attract, []);
    } catch (e) { attract = null; attractOff = true; if (typeof console !== 'undefined') console.warn('Orange Squad attract mode off:', e); }
    attractAcc = 0;
  }
  function runAttract(dt) {
    var iso = SQ.iso;
    if (attractOff || !iso || !iso.ctx || !SQ.render || !SQ.sim) return;
    try {
      if (!attract || attract.result || attract.t > 95) newAttract();
      if (!attract) return;
      SQ.sim.setView(attract, iso.W, iso.H);
      attractAcc += Math.min(dt, 0.1);
      var n = 0;
      while (attractAcc >= SQ.DT && n < 3) {
        SQ.sim.step(attract, []);
        attractAcc -= SQ.DT; n++;
        if (SQ.fx && SQ.fx.handle) for (var i = 0; i < attract.events.length; i++) SQ.fx.handle(attract.events[i], attract);
      }
      if (n >= 3) attractAcc = 0;
      SQ.render.frame(attract, dt, { cam: 'follow' });
    } catch (e) { attractOff = true; attract = null; if (typeof console !== 'undefined') console.warn('Orange Squad attract mode off:', e); }
  }
  U.attractState = function () { return attract; };

  // ================================================================ the canvas HUD (logical px, 540 high)
  function FONT() { return SQ.iso.font; }
  function rr(ctx, x, y, w, h, r) { SQ.iso.roundRect(ctx, x, y, w, h, r); }
  function panelBg(ctx, x, y, w, h, fill, edge) {
    rr(ctx, x, y + 3, w, h, h / 2); ctx.fillStyle = 'rgba(40,20,10,0.28)'; ctx.fill();
    rr(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = fill || 'rgba(255,248,232,0.94)'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = edge || INK; ctx.stroke();
  }
  function text(ctx, s, x, y, size, col, align, stroke) {
    ctx.font = '900 ' + size + 'px ' + FONT(); ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round'; ctx.lineWidth = stroke != null ? stroke : Math.max(3, size * 0.24); ctx.strokeStyle = INK;
    if (ctx.lineWidth > 0) ctx.strokeText(s, x, y);
    ctx.fillStyle = col || '#ffffff'; ctx.fillText(s, x, y);
  }
  function tw(ctx, s, size) { ctx.font = '900 ' + size + 'px ' + FONT(); return ctx.measureText(s).width; }
  function ring(ctx, x, y, r, frac, col, w) {
    ctx.lineCap = 'round';
    ctx.lineWidth = (w || 4) + 2; ctx.strokeStyle = 'rgba(59,36,20,0.55)'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.lineWidth = w || 4; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.max(0, Math.min(1, frac))); ctx.stroke();
    ctx.lineCap = 'butt';
  }
  function glyph(ctx, g, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s / 24, s / 24); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (g === 'flag') {
      ctx.strokeStyle = INK; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(-6, 10); ctx.lineTo(-6, -10); ctx.stroke();
      ctx.fillStyle = '#ff6a4a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-5.5, -10); ctx.lineTo(8, -10); ctx.lineTo(4.5, -5.5); ctx.lineTo(8, -1); ctx.lineTo(-5.5, -1); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (g === 'gem') {
      ctx.fillStyle = '#c58cff'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-6, -8); ctx.lineTo(6, -8); ctx.lineTo(10, -2.5); ctx.lineTo(0, 9); ctx.lineTo(-10, -2.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(59,36,20,0.5)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-10, -2.5); ctx.lineTo(10, -2.5); ctx.moveTo(-3, -8); ctx.lineTo(0, 9); ctx.lineTo(3, -8); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(-5, -6); ctx.lineTo(-7.5, -3); ctx.stroke();
    } else if (g === 'roll') {
      ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, 0, 8, Math.PI * 0.8, Math.PI * 2.35); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 8, Math.PI * 0.8, Math.PI * 2.35); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(2, 4); ctx.lineTo(11, 9); ctx.lineTo(3, 13); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (g === 'pause') {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = INK; ctx.lineWidth = 2;
      rr(ctx, -8, -9, 6, 18, 2); ctx.fill(); ctx.stroke(); rr(ctx, 2, -9, 6, 18, 2); ctx.fill(); ctx.stroke();
    } else if (g === 'plus') {
      ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.moveTo(0, -7); ctx.lineTo(0, 7); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3.5; ctx.stroke();
    }
    ctx.restore();
  }
  function icon(ctx, R, art, x, y, size, alpha) {
    if (!art) return;
    if (art.glyph) return glyph(ctx, art.glyph, x, y, size);
    var a = art.art || art;
    R.icon(ctx, a[0], a[1] || 'idle', x, y, size, alpha);
  }
  function pulseK(key, len) { var t0 = pulses[key]; if (t0 == null) return 0; var a = SQ.iso.time - t0; return a >= 0 && a < (len || 0.35) ? 1 - a / (len || 0.35) : 0; }

  // ---- hero panels
  var PANEL = { w: 236, h: 70, sw: 168, sh: 44 };
  // face points per hero sheet, measured on the art (x right, y up from the feet, in cell heights)
  var FACE_PT = { idle: [0.16, -0.5], hurt: [0.14, -0.55], dizzy: [0.03, -0.56] };
  var FACE_BY = { capy: { idle: [0.18, -0.43], hurt: [0.16, -0.48], dizzy: [0.03, -0.5] } };
  function portrait(ctx, R, h, cx, cy, r, flip) {
    var hd = SQ.heroes.get(h.type) || {}, id = hd.sprite || 'hero.' + h.type;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = h.color; ctx.globalAlpha *= 0.35; ctx.fill(); ctx.globalAlpha /= 0.35;
    ctx.clip();
    var anim = h.dizzy ? 'dizzy' : (h.hurtT > 0.6 ? 'hurt' : 'idle');
    // the face sits about (+0.16, -0.52) cell heights from the feet (measured on both hero sheets; dizzy sits lower)
    var en = SQ.iso.art.get(id), fp = (en && en.face) || (FACE_BY[h.type] || FACE_PT)[anim] || FACE_PT.idle, dh = r * 4.4;
    R.art(ctx, id, anim, cx - fp[0] * dh * (flip ? -1 : 1), cy - fp[1] * dh, dh, { flip: !!flip });
    ctx.restore();
    ctx.lineWidth = 3.5; ctx.strokeStyle = h.color; ctx.beginPath(); ctx.arc(cx, cy, r - 1, 0, TAU); ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(cx, cy, r + 1, 0, TAU); ctx.stroke();
  }
  function heroPanel(ctx, R, st, h, x, y, right, small, tag) {
    var I = SQ.iso, W = small ? PANEL.sw : PANEL.w, Hh = small ? PANEL.sh : PANEL.h, sgn = right ? -1 : 1, x0 = right ? x - W : x;
    var hurt = pulseK('hurt' + h.idx, 0.45), pop = pulseK('hero' + h.idx, 0.4);
    var shakeX = hurt ? Math.sin(I.time * 60) * 4 * hurt : 0;
    ctx.save(); ctx.translate(shakeX, 0);
    if (h.hidden) ctx.globalAlpha = 0.92;
    panelBg(ctx, x0, y, W, Hh, h.dizzy ? 'rgba(255,226,232,0.95)' : 'rgba(255,248,232,0.94)', INK);
    // a band in the player's colour along the panel's bottom
    ctx.save(); rr(ctx, x0, y, W, Hh, Hh / 2); ctx.clip(); ctx.fillStyle = h.color; ctx.globalAlpha *= 0.85; ctx.fillRect(x0, y + Hh - 6, W, 6); ctx.restore();
    var pr = Hh / 2 - 4, pcx = right ? x0 + W - Hh / 2 : x0 + Hh / 2, pcy = y + Hh / 2;
    portrait(ctx, R, h, pcx, pcy, pr, right);
    if (h.dizzy) {
      var df = st.diff || {}, fr = h.reviveT / (df.reviveTime || 1.5);
      ring(ctx, pcx, pcy, pr + 4, fr, '#ff5a7a', 4);
      glyph(ctx, 'plus', pcx + sgn * pr * 0.72, pcy + pr * 0.7, 18);
    }
    if (tag) {
      var tx = pcx, ty = y + Hh + 2;
      ctx.font = '900 12px ' + FONT();
      rr(ctx, tx - 15, ty - 9, 30, 18, 9); ctx.fillStyle = h.color; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
      text(ctx, tag, tx, ty + 1, 12, '#fff', 'center', 3);
    }
    var cx0 = right ? x0 + W - Hh - 4 : x0 + Hh + 4;
    if (small) {
      for (var k = 0; k < h.maxHearts; k++) R.icon(ctx, 'item.sheet', 'heart', cx0 + sgn * (k * 17 + 8), y + Hh / 2, 18, k < h.hearts ? 1 : 0.22);
      var wdS = SQ.weapons.get(h.weapon) || {};
      if (wdS.temp) R.icon(ctx, 'item.sheet', wdS.sprite || 'orange', cx0 + sgn * (h.maxHearts * 17 + 16), y + Hh / 2, 20);
      ctx.restore();
      return;
    }
    // row 1: hearts
    var hs = h.maxHearts > 4 ? 20 : 24, step = hs + 1;
    for (k = 0; k < h.maxHearts; k++) {
      var lost = k >= h.hearts, s2 = hs * (k === h.hearts && hurt ? 1 + hurt * 0.5 : 1);
      R.icon(ctx, 'item.sheet', 'heart', cx0 + sgn * (k * step + hs / 2), y + 21, s2, lost ? 0.2 : 1);
    }
    // row 2: weapon (+timer ring), bombs, blaster level
    var wd = SQ.weapons.get(h.weapon) || {}, wx = cx0 + sgn * 14, wy = y + 48, wsz = 26 * (1 + pop * 0.3);
    ctx.fillStyle = wd.temp ? '#fff1b8' : 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(wx, wy, 14, 0, TAU); ctx.fill();
    R.icon(ctx, 'item.sheet', wd.sprite || 'orange', wx, wy, wsz);
    if (wd.temp && h.weaponT > 0) ring(ctx, wx, wy, 15, Math.min(1, h.weaponT / (h.weaponMax || wd.duration || 12)), '#ffb000', 3.5);
    var bx = wx + sgn * 34;
    R.icon(ctx, 'item.sheet', 'bomb', bx, wy, 24, h.specials > 0 ? 1 : 0.3);
    text(ctx, 'x' + (h.specials | 0), bx + sgn * 13, wy + 3, 15, '#fff', right ? 'right' : 'left', 3.5);
    var lx = bx + sgn * 48;
    for (var l = 1; l <= 3; l++) {
      var on = l <= (h.level || 1), sz = on ? 19 + (l === h.level ? pop * 8 : 0) : 15;
      R.icon(ctx, 'item.sheet', 'power', lx + sgn * (l - 1) * 17, wy, sz, on ? 1 : 0.25);
    }
    ctx.restore();
    // badges under the panel: hiding, shield, zoom, magnet (each with its time ring)
    var P = SQ.tune.power || {}, by = y + Hh + 22, bxx = right ? x - 22 : x + 22, H = SQ.tune.hideout || { shelter: 6 };
    if (tag) bxx += sgn * 34;
    if (h.hidden) {
      var den = null;
      for (var d = 0; d < st.structures.length; d++) if (st.structures[d].id === h.hidden) den = st.structures[d];
      badge(ctx, R, bxx, by, ['prop.hideout', 'idle'], den ? den.left / (H.shelter || 6) : 1, '#7ee36b', false);
      bxx += sgn * 42;
    }
    ['shield', 'zoom', 'magnet'].forEach(function (s) {
      var left = h.status && h.status[s];
      if (!(left > 0)) return;
      badge(ctx, R, bxx, by, ['item.sheet', s], left / (P[s] || 8), s === 'shield' ? '#7fd6ff' : s === 'zoom' ? '#5ad1ff' : '#ff6a6a', left < 2);
      bxx += sgn * 42;
    });
  }
  function badge(ctx, R, x, y, art, frac, col, blink) {
    var I = SQ.iso;
    if (blink && Math.floor(I.time * 8) % 2) ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(255,248,232,0.95)'; ctx.beginPath(); ctx.arc(x, y, 17, 0, TAU); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
    R.icon(ctx, art[0], art[1], x, y, art[0] === 'item.sheet' ? 26 : 30);
    ring(ctx, x, y, 19, frac, col, 4);
    ctx.globalAlpha = 1;
  }

  // ---- shared status pill + objective line
  var breakMax = { k: '', v: 0 };
  function statusPill(ctx, R, st, cx, y, maxW) {
    var ob = U.objective(st), items = ob.items, sz = 26, gap = 6, pad = 16, sp = 16, total = pad * 2 - sp, i;
    for (i = 0; i < items.length; i++) { items[i].w = sz + gap + tw(ctx, items[i].text, 20); total += items[i].w + sp; }
    var k = Math.min(1, maxW / total);
    ctx.save(); ctx.translate(cx, y); ctx.scale(k, k);
    panelBg(ctx, -total / 2, 0, total, 40);
    var x = -total / 2 + pad;
    for (i = 0; i < items.length; i++) {
      var it = items[i], p = pulseK(it.key, 0.4);
      icon(ctx, R, it.glyph ? { glyph: it.glyph } : it.art, x + sz / 2, 20, sz * (1 + p * 0.35));
      text(ctx, it.text, x + sz + gap, 21, 20, it.color, 'left');
      x += it.w + sp;
    }
    ctx.restore();
    // the objective line under it: short words, a picture, and a countdown ring between waves
    var ly = y + 40 * k + 20;
    if (ob.line) {
      var lw = tw(ctx, ob.line, 17), extra = ob.count != null ? 34 : ob.icon ? 30 : 0, lx = cx - (lw + extra) / 2;
      text(ctx, ob.line, lx, ly, 17, '#ffffff', 'left');
      if (ob.count != null) {
        var rx = lx + lw + 20, M = st.mission, bk = st.seed + ':' + M.waveIdx + ':' + (M.retries || 0);
        if (breakMax.k !== bk || M.breakT > breakMax.v) { breakMax.k = bk; breakMax.v = M.breakT; }
        ctx.fillStyle = 'rgba(255,248,232,0.95)'; ctx.beginPath(); ctx.arc(rx, ly, 14, 0, TAU); ctx.fill();
        ring(ctx, rx, ly, 14, M.breakT / (breakMax.v || 1), '#ffd84a', 3.5);
        text(ctx, String(ob.count), rx, ly + 1, ob.count > 9 ? 12 : 14, INK, 'center', 0);
      } else if (ob.icon) icon(ctx, R, ob.icon, lx + lw + 18, ly, 30);
    }
  }
  // toasts (secret found, friend freed, portal closed): bottom centre, above the boss bar, newest at the bottom
  function drawToasts(ctx, R, W, H) {
    var I = SQ.iso, i, ty = H - 92;
    for (i = toasts.length - 1; i >= 0; i--) if (I.time - toasts[i].t > 2.2 || I.time < toasts[i].t) toasts.splice(i, 1);
    for (i = toasts.length - 1; i >= 0; i--) {
      var tt = toasts[i], a = I.time - tt.t, s = a < 0.2 ? a / 0.2 : 1, al = a > 1.8 ? 1 - (a - 1.8) / 0.4 : 1;
      ctx.save(); ctx.globalAlpha = Math.max(0, al); ctx.translate(W / 2, ty - (1 - s) * 20); ctx.scale(0.6 + 0.4 * s, 0.6 + 0.4 * s);
      var w = tw(ctx, tt.text, 20) + 62;
      panelBg(ctx, -w / 2, -19, w, 38, 'rgba(255,240,180,0.96)');
      icon(ctx, R, tt.glyph ? { glyph: tt.glyph } : tt.art, -w / 2 + 24, 0, 28);
      text(ctx, tt.text, -w / 2 + 44, 1, 20, '#fff', 'left');
      ctx.restore();
      ty -= 44;
    }
  }

  // ---- minimap (explored tiles bright, unexplored dimmed, never black)
  var mm = null, mmVer = -1, mmState = null, mmT = 0;
  function minimap(ctx, R, st, x, y, w) {
    var iso = SQ.iso;
    if (mmState !== st || st.exploreVersion !== mmVer || iso.time - mmT > 2 || !mm || mm.w !== w) {
      mm = iso.renderMinimap({ width: w, explored: st.explored, canvas: mm && mm.canvas, dim: 0.5 }) || mm;
      mmState = st; mmVer = st.exploreVersion; mmT = iso.time;
    }
    if (!mm) return null;
    panelBg(ctx, x - 8, y - 6, mm.w + 16, mm.h + 12, 'rgba(255,248,232,0.93)');
    ctx.drawImage(mm.canvas, x, y, mm.w, mm.h);
    function dot(wx, wy, col, r, shape) {
      var p = mm.toMini(wx, wy), px = x + p.x, py = y + p.y;
      ctx.fillStyle = col; ctx.beginPath();
      if (shape === 'diamond') { ctx.moveTo(px, py - r * 1.3); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r * 1.3); ctx.lineTo(px - r, py); ctx.closePath(); }
      else if (shape === 'square') ctx.rect(px - r, py - r, r * 2, r * 2);
      else ctx.arc(px, py, r, 0, TAU);
      ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = INK; ctx.stroke();
    }
    var mw = st.map.w, ex = st.explored, blink = Math.floor(iso.time * 4) % 2;
    st.structures.forEach(function (s) {
      var seen = !ex || ex[Math.floor(s.y) * mw + Math.floor(s.x)];
      if (s.type === 'palace') dot(s.x, s.y, '#ffd84a', 4.6, 'square');
      else if (s.type === 'portal') { if (s.open) dot(s.x, s.y, '#b98cff', 4.4, 'diamond'); }
      else if (!seen) return;
      else if (s.type === 'cage' && !s.open) dot(s.x, s.y, '#ff8fb8', 3.2);
      else if (s.type === 'hideout') dot(s.x, s.y, s.den === 'bare' ? '#a8b88a' : '#5fd35a', 2.6);
      else if (s.type === 'tent' && !s.dead && s.hp > 0) dot(s.x, s.y, '#d9822b', 3.2, 'square');
    });
    st.secrets && st.secrets.list && st.secrets.list.forEach(function (s) { if (s.found) dot(s.x, s.y, '#e7c8ff', 2.4, 'diamond'); });
    st.enemies.forEach(function (e) {
      if (e.dizzy || e.dead) return;
      if (!e.boss && ex && !ex[Math.floor(e.y) * mw + Math.floor(e.x)]) return;
      dot(e.x, e.y, e.boss ? '#ff2f2f' : '#e8553e', e.boss ? 4 : 2.1);
    });
    if (blink) st.raids.forEach(function (r) { dot(r.x, r.y, '#ff3b2f', 3.4, 'diamond'); });
    st.heroes.forEach(function (h) { var p = mm.toMini(h.x, h.y); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + p.x, y + p.y, 5, 0, TAU); ctx.fill(); dot(h.x, h.y, h.color, 3.8); });
    // the part of the map on screen
    var a = iso.toWorld(0, 0), b = iso.toWorld(iso.W, 0), c = iso.toWorld(iso.W, iso.H), d = iso.toWorld(0, iso.H);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, mm.w, mm.h); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.6; ctx.beginPath();
    [a, b, c, d].forEach(function (q, i) { var p = mm.toMini(q.x, q.y); if (i) ctx.lineTo(x + p.x, y + p.y); else ctx.moveTo(x + p.x, y + p.y); });
    ctx.closePath(); ctx.stroke(); ctx.restore();
    return { x: x - 8, y: y - 6, w: mm.w + 16, h: mm.h + 12 };
  }

  // ---- raid-party arrows: kept inside the HUD-free area and drawn above everything
  /* where an off-screen point's arrow goes: on the border of the rectangle [40, W-40] x [top, H-40] along the line
     from that rectangle's centre (pure; tested) */
  U.edgeClamp = function (px, py, W, H, top) {
    var L = 40, Rt = W - 40, T = top, B = H - 40, cx = W / 2, cy = (T + B) / 2, dx = px - cx, dy = py - cy;
    var out = { x: px, y: py, angle: Math.atan2(dy, dx), inside: px > L && px < Rt && py > T && py < B };
    if (!out.inside) {
      var sx = (Rt - cx) / Math.max(1e-6, Math.abs(dx)), sy = dy < 0 ? (cy - T) / Math.max(1e-6, -dy) : (B - cy) / Math.max(1e-6, dy), s = Math.min(sx, sy);
      out.x = cx + dx * s; out.y = cy + dy * s;
    }
    return out;
  };
  function raidArrows(ctx, R, st, W, H, top) {
    var iso = SQ.iso;
    for (var i = 0; i < st.raids.length; i++) {
      var r = st.raids[i], p = iso.toScreen(r.x, r.y, 0.4), t = (r.types && r.types[0]) || 'cub', ed = SQ.enemies.get(t) || {};
      var art = ed.sprite || 'enemy.' + t, frac = r.total ? Math.max(0, r.t) / r.total : 0, urgent = r.t < 1;
      var ep = U.edgeClamp(p.x, p.y, W, H, top), inside = ep.inside, ax = ep.x, ay = ep.y, ang = ep.angle;
      var pul = 1 + (urgent ? 0.14 : 0.07) * Math.sin(iso.time * (urgent ? 16 : 7));
      ctx.save(); ctx.translate(ax, ay); ctx.scale(pul, pul);
      if (!inside) {
        ctx.save(); ctx.rotate(ang);
        ctx.fillStyle = '#ff5a3c'; ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(40, 0); ctx.lineTo(22, -14); ctx.lineTo(22, 14); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = '#fff6e6'; ctx.beginPath(); ctx.arc(0, 0, 23, 0, TAU); ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, 21, 0, TAU); ctx.clip();
      R.icon(ctx, art, 'run', 0, 2, 40);
      ctx.restore();
      ring(ctx, 0, 0, 25, frac, '#ff5a3c', 4);
      if (r.count > 1) {
        ctx.fillStyle = '#ff5a3c'; ctx.beginPath(); ctx.arc(17, 17, 11, 0, TAU); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
        text(ctx, String(r.count), 17, 18, 13, '#fff', 'center', 0);
      }
      if (inside) text(ctx, '!', 0, -36 - Math.abs(Math.sin(iso.time * 8)) * 6, 30, '#ff5a3c', 'center');
      ctx.restore();
    }
  }

  // ---- boss bar
  // the UI draws the boss bar (enemies.js skips its own when this is true): phase marks at thirds, a lagging
  // damage trail, gold while the King roars (unhurtable), phase pips, and the King's own face in the badge
  U.drawsBossBar = true;
  var bossShown = { id: 0, v: 1 };
  function bossBar(ctx, R, st, W, H) {
    var e = bossOf(st);
    if (!e) return;
    var w = Math.min(440, W * 0.44), x = W / 2 - w / 2 + 14, y = H - 34, bh = 18;
    var fr = e.dizzy ? 0 : e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 0;
    if (bossShown.id !== e.id) { bossShown.id = e.id; bossShown.v = fr; }
    bossShown.v += (fr - bossShown.v) * 0.12;
    var inv = !!(e.vars && e.vars.inv), phases = (SQ.enemies.get(e.type) || {}).phases || 3;
    panelBg(ctx, x - 10, y - bh / 2 - 6, w + 20, bh + 12, 'rgba(60,24,40,0.92)', INK);
    rr(ctx, x, y - bh / 2, w, bh, bh / 2); ctx.fillStyle = '#f3e6cf'; ctx.fill();
    if (bossShown.v > fr + 0.003) { rr(ctx, x, y - bh / 2, Math.max(bh, w * bossShown.v), bh, bh / 2); ctx.fillStyle = '#ffd84a'; ctx.fill(); }
    if (fr > 0) {
      rr(ctx, x, y - bh / 2, Math.max(bh, w * fr), bh, bh / 2);
      var g = ctx.createLinearGradient(0, y - bh / 2, 0, y + bh / 2); g.addColorStop(0, '#ff7a5a'); g.addColorStop(1, '#d9322b');
      ctx.fillStyle = inv ? '#ffd84a' : g; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; rr(ctx, x + 4, y - bh / 2 + 2, Math.max(0, w * fr - 8), bh * 0.3, bh * 0.15); ctx.fill();
    }
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    for (var q = 1; q < phases; q++) { var mx = x + w * q / phases; ctx.beginPath(); ctx.moveTo(mx, y - bh / 2 - 2); ctx.lineTo(mx, y + bh / 2 + 2); ctx.stroke(); }
    rr(ctx, x, y - bh / 2, w, bh, bh / 2); ctx.lineWidth = 2.5; ctx.stroke();
    for (q = 0; q < phases; q++) {
      ctx.fillStyle = q < (e.phase || 1) ? '#ff5a3c' : 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(x + w * (q + 0.5) / phases, y + bh / 2 + 9, 3.6, 0, TAU); ctx.fill();
    }
    var cx = x - 20, k = inv ? 1 + 0.08 * Math.sin(SQ.iso.time * 20) : 1;
    ctx.save(); ctx.translate(cx, y); ctx.scale(k, k);
    ctx.fillStyle = inv ? '#ffd84a' : '#fff6e6'; ctx.beginPath(); ctx.arc(0, 0, 27, 0, TAU); ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 25, 0, TAU); ctx.clip();
    var fp = e.dizzy ? [0.2, -0.3] : [0.2, -0.6], dh = 128; // the King's face, measured on enemy-king.png
    R.art(ctx, 'enemy.king', e.dizzy ? 'dizzy' : 'idle', -fp[0] * dh, -fp[1] * dh, dh, {});
    ctx.restore();
  }

  // ---- wave banner (a ribbon that pops in)
  var BANNER_COL = { wave: '#ffb02e', win: '#5fcf4a', retry: '#ff7aa8', info: '#7a5cff' };
  function banner(ctx, R, st, W, H) {
    var b = st.mission.banner;
    if (!b || st.t - b.t >= 2.4 || st.t < b.t) return;
    var age = st.t - b.t, pop = Math.min(1, age * 7), sc = pop < 1 ? pop * 1.12 : 1 + 0.12 * Math.max(0, 1 - (age - 0.14) * 6);
    var a = age > 1.9 ? 1 - (age - 1.9) / 0.5 : 1, col = BANNER_COL[b.kind] || BANNER_COL.info;
    var size = 40, w = tw(ctx, b.text, size) + 90, y = H * 0.36;
    ctx.save(); ctx.globalAlpha = Math.max(0, a); ctx.translate(W / 2, y); ctx.scale(sc, sc);
    ctx.fillStyle = 'rgba(40,20,10,0.3)'; ribbon(ctx, -w / 2, 5, w, 62); ctx.fill();
    ribbon(ctx, -w / 2, 0, w, 62); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(ctx, -w / 2 + 30, -22, w - 60, 10, 5); ctx.fill();
    text(ctx, b.text, 0, 2, size, '#fff', 'center', 7);
    ctx.restore();
  }
  function ribbon(ctx, x, y, w, h) {
    var t = 26;
    ctx.beginPath();
    ctx.moveTo(x - t, y - h / 2 + 8); ctx.lineTo(x + 14, y - h / 2 + 8); ctx.lineTo(x + 14, y - h / 2);
    ctx.lineTo(x + w - 14, y - h / 2); ctx.lineTo(x + w - 14, y - h / 2 + 8); ctx.lineTo(x + w + t, y - h / 2 + 8);
    ctx.lineTo(x + w + t - 14, y + 4); ctx.lineTo(x + w + t, y + h / 2); ctx.lineTo(x + w - 14, y + h / 2); ctx.lineTo(x + w - 14, y + h / 2 - 8);
    ctx.lineTo(x + 14, y + h / 2 - 8); ctx.lineTo(x + 14, y + h / 2); ctx.lineTo(x - t, y + h / 2); ctx.lineTo(x - t + 14, y + 4); ctx.closePath();
  }
  function clearedStars(ctx, st, W, H) {
    var r = st.result; if (!r || !r.win || st.mission.type === 'endless') return;
    var age = G ? G.screenT : 1, n = r.stars || 1;
    for (var i = 0; i < 3; i++) {
      var a = age - 0.35 - i * 0.28, on = i < n;
      if (a < 0) continue;
      var s = Math.min(1, a * 5), sc = s < 1 ? s * 1.25 : 1 + 0.25 * Math.max(0, 1 - (a - 0.2) * 5);
      starShape(ctx, W / 2 + (i - 1) * 74, H * 0.36 + 78 - (i === 1 ? 12 : 0), 30 * sc, on ? '#ffd84a' : 'rgba(255,255,255,0.35)');
    }
  }
  function starShape(ctx, x, y, r, col) {
    ctx.beginPath();
    for (var k = 0; k < 10; k++) { var a = k / 10 * TAU - Math.PI / 2, rr2 = k % 2 ? r * 0.48 : r; ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.stroke();
  }

  // ---- touch controls (exactly SQ.input.touchLayout)
  function touchControls(ctx, R, st, W, H) {
    var I = SQ.input, T = I.touch, L = I.touchLayout(W, H), h = st.heroes[0];
    var S = T.stick, sx = S.id != null ? S.ox : L.stickHome.x, sy = S.id != null ? S.oy : L.stickHome.y;
    ctx.save();
    ctx.globalAlpha = S.id != null ? 0.9 : 0.5;
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.arc(sx, sy, L.stickR, 0, TAU); ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(59,36,20,0.7)'; ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(sx, sy, L.stickR - 6, 0, TAU); ctx.stroke();
    var kx = sx + (S.id != null ? S.mx * L.stickR * 0.72 : 0), ky = sy + (S.id != null ? S.my * L.stickR * 0.72 : 0);
    ctx.globalAlpha = S.id != null ? 1 : 0.6;
    ctx.fillStyle = h ? h.color : '#ff9f1a'; ctx.beginPath(); ctx.arc(kx, ky, 30, 0, TAU); ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = INK; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.arc(kx - 9, ky - 10, 9, 0, TAU); ctx.fill();
    ctx.restore();
    function btnC(b, pressed, fill, draw) {
      ctx.save();
      var s = pressed ? 0.92 : 1;
      ctx.translate(b.x, b.y); ctx.scale(s, s);
      ctx.globalAlpha = pressed ? 1 : 0.82;
      ctx.fillStyle = 'rgba(40,20,10,0.3)'; ctx.beginPath(); ctx.arc(0, 4, b.r, 0, TAU); ctx.fill();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(0, 0, b.r, 0, TAU); ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.ellipse(-b.r * 0.25, -b.r * 0.38, b.r * 0.5, b.r * 0.25, -0.3, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      draw(b.r);
      ctx.restore();
    }
    var B = T.btn;
    btnC(L.fire, B.fire != null, '#ffb02e', function (r) { var wd = SQ.weapons.get(h && h.weapon) || {}; R.icon(ctx, 'item.sheet', wd.sprite || 'orange', 0, 2, r * 1.1); });
    btnC(L.special, B.special != null, h && h.specials > 0 ? '#9be37a' : '#cfcfcf', function (r) {
      R.icon(ctx, 'item.sheet', 'bomb', 0, 1, r * 1.15, h && h.specials > 0 ? 1 : 0.4);
      text(ctx, String(h ? h.specials | 0 : 0), r * 0.6, r * 0.62, 16, '#fff', 'center', 4);
    });
    btnC(L.roll, B.roll != null, '#8fd3ff', function (r) { glyph(ctx, 'roll', 0, 0, r * 1.1); });
    btnC(L.pause, B.pause != null, '#fff6e2', function (r) { glyph(ctx, 'pause', 0, 0, r * 1.2); });
  }

  U.drawHud = function (ctx, st, R) {
    if (!st || st === attract || !st.mission) return;
    var iso = SQ.iso, W = iso.W, H = iso.H, i;
    var I = SQ.input, players = st.config && st.config.players || 1, two = players > 1;
    var touchOn = !!(I && I.touch && I.touch.seen && I.touch.enabled && I.touchLayout);
    var mapCam = st.config && st.config.cam === 'map' || (SQ.render && SQ.render.cam === 'map');
    var mmW = W < 860 ? 150 : 172;
    // minimap: top-right for one player (left of the pause button on touch), bottom-right for two
    if (!mapCam) {
      if (two) minimap(ctx, R, st, W - mmW - 18, H - mmW / 2 - 18, mmW);
      else minimap(ctx, R, st, W - mmW - 18 - (touchOn ? 64 : 0), 16, mmW);
    }
    // hero panels: P1 top-left; P2 top-right in two-player games; the AI buddy as a small chip under P1
    var h0 = st.heroes[0], h1 = st.heroes[1];
    if (h0) heroPanel(ctx, R, st, h0, 12, 12, false, false, two ? 'P1' : null);
    if (h1) {
      if (two) heroPanel(ctx, R, st, h1, W - 12, 12, true, false, 'P2');
      else heroPanel(ctx, R, st, h1, 22, 12 + PANEL.h + (h0 && (h0.hidden || h0.status.shield > 0 || h0.status.zoom > 0 || h0.status.magnet > 0) ? 50 : 10), false, true, null);
    }
    // shared status in the middle
    var leftEdge = 12 + PANEL.w + 12, rightEdge = two ? W - 12 - PANEL.w - 12 : W - mmW - 36 - (touchOn ? 64 : 0);
    var avail = Math.max(140, rightEdge - leftEdge), cx = leftEdge + avail / 2;
    if (Math.abs(cx - W / 2) < avail / 2 - 120) cx = W / 2; // keep it centred when there is room
    statusPill(ctx, R, st, cx, 12, Math.min(avail, (Math.min(cx - leftEdge, rightEdge - cx)) * 2));
    banner(ctx, R, st, W, H);
    if (SQ.game && SQ.game.screen === 'cleared') clearedStars(ctx, st, W, H);
    bossBar(ctx, R, st, W, H);
    drawToasts(ctx, R, W, H);
    if (touchOn && !(SQ.game && SQ.game.paused)) touchControls(ctx, R, st, W, H);
    raidArrows(ctx, R, st, W, H, 132);
  };
})();
