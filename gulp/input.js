// input.js: finger, mouse and keys into intents. Knows where things are, never changes the game.
//   GU.input.start(canvas, onIntent)   use(state | null, L)   held() -> a finger is down   drop() forget every finger and key
// Besides the intents in the spec it sends
//   {t:'touch', x, y}                every finger down and every key: wakes the hint clock, skips the dance
//   {t:'aim', wire, x, y, dx, dy}    wire may be null; the finger is at x, y and moved by dx, dy (to push the wobble)
//   {t:'shiver', piece}              that piece cannot be cut that way, or the lift came too early
//   {t:'select', piece | null}       the piece the keyboard has chosen (white rim)
//   {t:'offer', guest, piece}        a piece is being dragged and the finger is over that hungry guest's head. guest -1: it left again. Lifting there sends 'lick'
(function () {
  const GU = globalThis.GU, K = GU.knife, I = GU.input = {}, EDGE = 14, DRAG = 12, REACH = 28, ABOVE = 44, FLICK = 240;
  let cv = null, send = () => {}, X = null, L = null, f = null, kb = { piece: null, wire: null };
  const emit = i => send(i);
  const roll = () => X && X.kind === 'roll';
  const boxes = () => !X ? [] : roll() ? [{ id: 0, w: 10, h: X.S, r: { x: L.jelly.x, y: L.jelly.y, w: L.W - L.jelly.x, h: X.S * L.cell } }] : X.pieces.map(p => ({ id: p.id, w: p.w, h: p.h, r: L.rect(p) }));
  const knife = (x, y, t) => K.start(boxes(), x, y, t, L ? L.cell : 40, roll() ? 'v' : null);
  const far = (r, x, y) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
  const under = (x, y) => { let best = null, d = REACH + .01; for (const b of boxes()) { const q = far(b.r, x, y); if (q < d) { d = q; best = b.id; } } return best; };

  // ---- fingers -------------------------------------------------------------
  const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function down(e) {
    if (e.cancelable) e.preventDefault();
    if (GU.audio && GU.audio.unlock) GU.audio.unlock();
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.blur) document.activeElement.blur();
    if (f && (f.id === e.pointerId || e.isPrimary)) cancel();            // its lift got lost: never leave the game deaf
    if (f && f.moved < DRAG && !(f.k && f.k.p && f.k.wire) && e.timeStamp - f.t0 > (f.mode === 'knife' && !(f.k && f.k.p) ? 200 : 500)) cancel();   // a palm or a thumb that only rests there makes way for the finger that slices; its lift means nothing
    if (f || e.button > 0) return;
    const [x, y] = at(e), touch = e.pointerType !== 'mouse';
    if (touch && L && (x < EDGE || x > L.W - EDGE)) return;              // Safari's back swipe starts here
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* a made-up pointer in a test */ }
    if (kb.piece !== null || kb.wire) { kb = { piece: null, wire: null }; emit({ t: 'select', piece: null }); }
    f = { id: e.pointerId, touch, x0: x, y0: y, x, y, t0: e.timeStamp, moved: 0, mode: 'knife', k: null, guest: -1, sad: false, offer: -1 };
    emit({ t: 'touch', x, y }); if (!f) return;
    if (GU.scene.hitPip(x, y) && !boxes().some(b => far(b.r, x, y) === 0)) { f.mode = 'pip'; return; }
    f.guest = GU.guests.at(x, y); if (f.guest >= 0) { f.mode = 'head'; return; }
    f.guest = GU.guests.plateAt(x, y); if (f.guest >= 0) { f.mode = 'plate'; return; }
    f.k = knife(x, y, e.timeStamp);
  }
  function step(x, y, t) {
    f.moved = Math.max(f.moved, Math.hypot(x - f.x0, y - f.y0)); f.x = x; f.y = y;
    if (f.mode === 'head' && f.moved >= DRAG) { const g = X && X.kind !== 'roll' && X.guests[f.guest]; f.mode = g && !g.fed && !X.done ? 'tongue' : 'knife'; }
    if (f.mode === 'plate' && f.moved >= DRAG || f.mode === 'pip' && f.moved >= 18) f.mode = 'knife';
    if (f.mode === 'knife') { if (!f.k) f.k = knife(f.x0, f.y0, f.t0); K.move(f.k, x, y, t); f.offer = offered(x, y, t); }
  }
  // a stroke that began ON a piece and is now over a hungry guest's head brings him that piece. A quick flick that shoots past the jelly is still a slice
  function offered(x, y, t) { if (roll() || !X || X.done || !f.k.p || f.k.from !== 'in' || t - f.t0 < FLICK) return -1; const i = GU.guests.at(x, y), g = X.guests[i]; return g && !g.fed ? i : -1; }
  function report(x0, y0) {
    if (f.mode === 'knife' && f.offer !== f.told) { const was = f.told; f.told = f.offer; if (was !== undefined || f.offer >= 0) emit({ t: 'offer', guest: f.offer, piece: f.k.p ? f.k.p.id : null }); }
    if (f.offer >= 0) return;
    if (f.mode === 'tongue') emit({ t: 'tongue', guest: f.guest, x: f.x, y: f.y - (f.touch ? ABOVE : 0) });
    else if (f.mode === 'knife' && f.k) {
      if (f.k.p && f.k.axis && !f.k.wire && !f.sad) { f.sad = true; emit({ t: 'shiver', piece: f.k.p.id }); }
      emit({ t: 'aim', wire: f.k.wire, x: f.x, y: f.y, dx: f.x - x0, dy: f.y - y0 });
    }
  }
  function move(e) {
    if (!f || e.pointerId !== f.id) return; if (e.cancelable) e.preventDefault();
    const x0 = f.x, y0 = f.y; let list = e.getCoalescedEvents ? e.getCoalescedEvents() : null; if (!list || !list.length) list = [e];
    for (const q of list) { const [x, y] = at(q); step(x, y, q.timeStamp || e.timeStamp); }
    report(x0, y0);
  }
  function up(e) {
    if (!f || e.pointerId !== f.id) return; if (e.cancelable) e.preventDefault();
    if (GU.audio && GU.audio.unlock) GU.audio.unlock();                  // iOS counts the lift as the real tap
    const [x, y] = at(e); if (x !== f.x || y !== f.y) step(x, y, e.timeStamp);
    const d = f; f = null;                                               // act on a clean slate: the answer may bring a new table
    if (d.mode === 'pip') return emit({ t: 'pip' });
    if (d.mode === 'head' || d.mode === 'plate') return emit({ t: 'guest', guest: d.guest });
    if (d.mode === 'tongue') return emit({ t: 'lick', guest: d.guest, piece: under(d.x, d.y - (d.touch ? ABOVE : 0)) });
    if (d.offer >= 0) { emit({ t: 'aim', wire: null, x: d.x, y: d.y, dx: 0, dy: 0 }); return emit({ t: 'lick', guest: d.offer, piece: d.k.p.id, brought: true }); }
    if (d.told >= 0) emit({ t: 'offer', guest: -1, piece: d.k.p.id });
    if (!d.k) return; const r = K.end(d.k); emit({ t: 'aim', wire: null, x: d.x, y: d.y, dx: 0, dy: 0 });
    if (r) emit(r); else if (d.k.p && d.k.wire) emit({ t: 'shiver', piece: d.k.p.id });
  }
  function cancel() {
    const d = f; f = null; if (!d) return; if (d.told >= 0) emit({ t: 'offer', guest: -1, piece: null });
    if (d.mode === 'tongue') emit({ t: 'lick', guest: d.guest, piece: null }); else if (d.k) emit({ t: 'aim', wire: null, x: d.x, y: d.y, dx: 0, dy: 0 });
  }

  // ---- keys ----------------------------------------------------------------
  const kbPiece = () => { if (roll()) return { id: 0, w: 10, h: X.S }; const p = X.pieces.find(q => q.id === kb.piece); return p || [...X.pieces].sort((a, b) => b.w * b.h - a.w * a.h)[0] || null; };
  const choose = p => { kb.piece = p ? p.id : null; emit({ t: 'select', piece: roll() ? null : kb.piece }); };
  const show = () => emit({ t: 'aim', wire: kb.wire, key: true });
  function place(axis, by) {
    const p = kbPiece(); if (!p) return; if (p.id !== kb.piece) choose(p); const n = axis === 'v' ? p.w : p.h, top = roll() ? 9 : n - 1;
    if (n < 2) { kb.wire = null; show(); return emit({ t: 'shiver', piece: p.id }); }
    const w = kb.wire && kb.wire.piece === p.id && kb.wire.axis === axis ? kb.wire : null;
    kb.wire = { piece: p.id, axis, k: w ? Math.max(1, Math.min(top, w.k + by)) : 1, n, armed: true }; show();
  }
  function key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, open = GU.game && GU.game.friendsOpen;
    const btn = document.activeElement && document.activeElement.tagName === 'BUTTON'; if (btn && !open && /^(Arrow|[1-9cz]$)/.test(k)) document.activeElement.blur(); else if (btn && (k === 'Enter' || k === ' ')) return;
    if (GU.audio && GU.audio.unlock) GU.audio.unlock();
    const go = i => { e.preventDefault(); emit(i); };
    if (!e.repeat) {
      if (k === 'f' || k === 'Escape' && open) return go({ t: 'friends', open: !open }); if (k === 'm') return go({ t: 'mute' }); if (k === 'h') return go({ t: 'home' });
    }
    if (open || !L) return; emit({ t: 'touch', key: true });
    if (!e.repeat && k === 'r') return go({ t: 'again' }); if (!e.repeat && (k === 'Backspace' || k === 'z')) { put(); return go({ t: 'pip' }); }
    if (!X || X.done || f) { if (/^(Arrow| $|Backspace)/.test(k)) e.preventDefault(); return; }
    if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); return place('v', k === 'ArrowLeft' ? -1 : 1); }
    if (k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); if (!roll()) place('h', k === 'ArrowUp' ? -1 : 1); return; }
    if (k === 'Escape') { e.preventDefault(); return put(); }
    if (k === 'Tab') {                                                 // through the pieces, then on to the corner buttons
      if (btn || roll() || !X.pieces.length) return; const i = X.pieces.findIndex(q => q.id === kb.piece), to = i < 0 ? (e.shiftKey ? -1 : 0) : i + (e.shiftKey ? -1 : 1); put(); if (!X.pieces[to]) return choose(null); e.preventDefault(); choose(X.pieces[to]); return cv.focus({ preventScroll: true });
    }
    if (e.repeat) return;
    if (k === ' ' || k === 'Enter') { e.preventDefault(); const w = kb.wire; if (!w) return; put(); emit({ t: 'cut', piece: w.piece, axis: w.axis, k: w.k }); if (X && !roll() && kb.piece !== null && !X.pieces.some(q => q.id === kb.piece)) choose(X.pieces.length ? kbPiece() : null); return; }
    if (k === 'c') { const p = kbPiece(); if (p) { if (!roll()) choose(p); go({ t: 'tap', piece: p.id }); } return; }
    if (roll()) { if (/^[1-9]$/.test(k)) { e.preventDefault(); kb.wire = { piece: 0, axis: 'v', k: +k, n: 10, armed: true }; show(); } return; }
    if (/^[1-4]$/.test(k) && X.guests[k - 1]) { const p = kbPiece(); if (p) { choose(p); go({ t: 'lick', guest: k - 1, piece: p.id, key: true }); if (X && !X.pieces.some(q => q.id === kb.piece)) choose(X.pieces.length ? kbPiece() : null); } }
  }
  function put() { if (kb.wire) { kb.wire = null; show(); } }

  // ---- wiring --------------------------------------------------------------
  I.held = () => !!f;
  I.ready = () => boxes().length > 0;                                    // for tests: a slice would land now
  I.drop = () => { cancel(); if (kb.wire) put(); };
  I.use = (state, layout) => {
    const same = state === X, moved = layout !== L;
    if (moved && f && same) cancel();                                    // the screen turned under the finger
    X = state; L = layout; if (same && !moved) return;
    if (!same) { kb = { piece: null, wire: null }; if (f && f.mode === 'tongue') cancel(); }
    if (f && f.k) { if (f.k.p) cancel(); else f.k = knife(f.x, f.y, f.t0); }   // a finger waiting on the cloth meets the new jelly
  };
  I.start = (canvas, onIntent) => {
    cv = canvas; send = onIntent; const no = e => { if (e.cancelable) e.preventDefault(); }, hard = { passive: false };
    cv.tabIndex = 0; cv.addEventListener('focus', () => { let key = false; try { key = cv.matches(':focus-visible'); } catch (e) { /* old Safari */ } if (key && X && !X.done && !roll() && kb.piece === null && X.pieces.length) choose(X.pieces[0]); });   // coming back from the buttons
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', e => { if (f && e.pointerId === f.id) cancel(); }); cv.addEventListener('lostpointercapture', e => { if (f && e.pointerId === f.id) cancel(); });
    for (const t of ['touchstart', 'touchmove']) cv.addEventListener(t, no, hard);   // or Safari's back swipe and zoom steal the knife
    for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(t, no, hard);
    cv.addEventListener('contextmenu', no); window.addEventListener('keydown', key); window.addEventListener('blur', I.drop);
  };
})();
