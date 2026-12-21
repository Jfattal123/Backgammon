/* ===================== UI ===================== */
const $ = (s, el = document) => el.querySelector(s);
const ICON = {
  menu: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  logo: '<svg viewBox="0 0 24 24" fill="none"><path d="M3 3.5h8L7 15z" fill="currentColor" opacity=".35"/><path d="M13 3.5h8l-4 11.5z" fill="currentColor" opacity=".35"/><circle cx="7" cy="18.5" r="3.6" fill="currentColor"/><circle cx="17" cy="18.5" r="3.6" stroke="currentColor" stroke-width="1.8"/></svg>'
};
// The board is always drawn the standard way (you move from top right round to bottom right).
// On tall screens it sits at the top with big controls underneath.
function isPortrait() {
  const st = document.querySelector('.stage');
  if (!st) return false;
  const r = st.getBoundingClientRect();
  return r.height > r.width * 1.05;
}
// One place decides how the board is drawn for the space available, from scratch each time:
// upright phones get the compact frame with the controls underneath; everything else the standard frame.
// The point length (checkers before a stack squeezes) and the exact pixel size follow from the space.
// Nothing here changes the board itself; board.rebuild applies it.
const ACTBAR_SPACE = 66; // the big buttons under the board on upright phones
function boardLayout() {
  const app = document.getElementById('app');
  const portrait = isPortrait();
  app.classList.toggle('portrait', portrait);
  const bx = document.querySelector('.boardbox');
  const r = bx ? bx.getBoundingClientRect() : { width: 0, height: 0 };
  const compact = portrait;
  if (portrait) app.classList.remove('dock');
  // upright phones: room for the control bar under the board, or for the tutor panel while it is open
  const tu = document.getElementById('tutor');
  const reserve = !portrait ? 0 : (tu && !tu.hidden ? tu.offsetHeight + 14 : ACTBAR_SPACE);
  const w = Math.max(200, r.width || 0), h = Math.max(140, (r.height || 0) - reserve);
  const W = G.widthOf(compact);
  if (portrait) {
    // upright phones: the board spans the width; points stay a natural length (6 checkers) and the
    // middle strip (dice, cube, messages) grows to use the height, like a real board seen from above
    // the dice sit in the middle strip (in your half), so it keeps room for them
    const k = w / W, CD = G.frameOf(true).CD;
    let slots = 6, room = h / k - 2 * G.frameOf(true).FV;
    while (slots > 5 && room - 2 * slots * CD < 150) slots--;
    while (slots < 7 && room - 2 * slots * CD > 330) slots++;   // tall screens: stacks run longer before squeezing
    const mid = Math.max(130, Math.min(600, Math.round(room - 2 * slots * CD)));
    const H = G.heightOf(true, slots, mid), kk = Math.min(k, h / H);
    return { rot: 0, compact, slots, mid, px: { w: W * kk, h: H * kk } };
  }
  // phones on their side (short screens): the slim frame, so five checkers sit on a point at full size
  const frame = h < 560 ? 'slim' : false, FW = G.widthOf(frame);
  const fit = (ww) => { const slots = G.bestSlots(ww, h, 10, frame), H = G.heightOf(frame, slots); return { slots, H, k: Math.min(ww / FW, h / H) }; };
  let L = fit(w), dock = false;
  // a message (tutor, practice) goes beside the board when there is room, instead of over it:
  // used when the board would keep at least 85% of its size
  if (tu && !tu.hidden) {
    // short screens (phones on their side) have no free strip for it, so they accept a smaller board
    const P = Math.round(Math.min(320, Math.max(h < 500 ? 190 : 220, w * 0.27)));
    const D = fit(w - P - 12);
    if (D.k >= L.k * (h < 500 ? 0.62 : 0.85)) { L = D; dock = true; app.style.setProperty('--dockw', P + 'px'); }
  }
  app.classList.toggle('dock', dock);
  return { rot: 0, compact: frame, slots: L.slots, mid: 0, px: { w: FW * L.k, h: L.H * L.k } };
}
const dotStyle = (p) => `background:${(p === 0) === Settings.humanLight ? '#f2efe9' : '#1a1d21'}`;

// A burst of confetti for a win: two cannons from the bottom corners (and a shower from the top for a match).
const Confetti = (() => {
  let raf = 0;
  function burst(big) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let cv = document.getElementById('confetti');
    if (!cv) { cv = document.createElement('canvas'); cv.id = 'confetti'; cv.setAttribute('aria-hidden', 'true'); document.body.appendChild(cv); }
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    const cx = cv.getContext('2d'); if (!cx) { cv.remove(); return; }
    const cols = ['#f0b548', '#f7d98a', '#4c7d85', '#e2d2b7', '#ffffff', '#e07a2e', '#2f9e6a'];
    const rnd = (a, b) => a + Math.random() * (b - a), P = [];
    const power = Math.min(1.25, Math.max(.7, H / 800));
    const add = (x, y, ang, sp, delay) => P.push({ x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, w: rnd(6, 11), h: rnd(9, 16), r: rnd(0, 6.28), vr: rnd(-9, 9), f: rnd(0, 6.28), vf: rnd(6, 13), c: cols[Math.floor(Math.random() * cols.length)], d: delay, round: Math.random() < .22 });
    const n = big ? 80 : 46;
    for (let i = 0; i < n; i++) {
      add(-10, H * .96, rnd(-1.32, -0.78), rnd(820, 1500) * power, rnd(0, .12));
      add(W + 10, H * .96, Math.PI - rnd(-1.32, -0.78), rnd(820, 1500) * power, rnd(0, .12));
    }
    if (big) for (let i = 0; i < 90; i++) add(rnd(0, W), rnd(-H * .5, -20), rnd(1.3, 1.85), rnd(60, 260), rnd(.25, 1.1));
    cancelAnimationFrame(raf);
    let last = performance.now(); const t0 = last, maxT = big ? 4.6 : 3.4;
    (function frame(now) {
      const dt = Math.min(.033, (now - last) / 1000); last = now;
      const T = (now - t0) / 1000;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, H);
      let alive = 0;
      for (const q of P) {
        if (T < q.d) { alive++; continue; }
        q.vy += 1500 * dt; q.vx *= 1 - 1.5 * dt; q.vy *= 1 - 1.1 * dt;
        q.x += q.vx * dt; q.y += q.vy * dt; q.r += q.vr * dt; q.f += q.vf * dt;
        if (q.y > H + 30) continue;
        alive++;
        cx.save(); cx.translate(q.x, q.y); cx.rotate(q.r); cx.scale(1, Math.cos(q.f));
        cx.globalAlpha = Math.max(0, Math.min(1, (maxT - T) / .7)); cx.fillStyle = q.c;
        if (q.round) { cx.beginPath(); cx.arc(0, 0, q.w * .55, 0, 6.2832); cx.fill(); } else cx.fillRect(-q.w / 2, -q.h / 2, q.w, q.h);
        cx.restore();
      }
      if (alive && T < maxT) raf = requestAnimationFrame(frame); else cv.remove();
    })(last);
  }
  return { burst };
})();
// count a number up to its value (the stats on the game-over card)
function countUp(el, to, fmt, ms = 650) {
  if (!el || to == null || !isFinite(to) || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const t0 = performance.now();
  (function step(now) { const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3); el.textContent = fmt(to * e); if (t < 1 && el.isConnected) requestAnimationFrame(step); })(t0);
}

const UI = (() => {
  let board;
  let toastT;

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1700);
  }

  function update() {
    const M = Game.M;
    const sc = $('#score'), mi = $('#matchinfo');
    if (!M) { sc.innerHTML = ''; sc.dataset.k = ''; mi.textContent = ''; return; }
    const g = M.games[M.games.length - 1];
    const turn = M.cur ? M.cur.turn : -1;
    const len = M.matchTo ? `${M.matchTo}-pt` : 'Single';
    const key = [M.id, len, Game.oppName, Settings.humanLight].join('|');
    if (sc.dataset.k !== key) {
      sc.dataset.k = key;
      sc.innerHTML = `<div class="side" data-s="0"><span class="dot" style="${dotStyle(0)}"></span><span class="nm">You</span><span class="pts"></span></div>
        <span class="len">${len}</span>
        <div class="side" data-s="1"><span class="pts"></span><span class="nm">${esc(Game.oppName)}</span><span class="dot" style="${dotStyle(1)}"></span></div>`;
    }
    for (const p of [0, 1]) {
      const side = sc.querySelector(`[data-s="${p}"]`), el = side.querySelector('.pts'), v = String(M.score[p]);
      side.classList.toggle('turn', turn === p);
      if (el.textContent !== v) { const first = el.textContent === ''; el.textContent = v; if (!first) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } }
    }
    if (M.mode === 'drill') { mi.textContent = M.drillInfo || 'Practice'; return; }
    const bits = [];
    bits.push(M.matchTo ? `${M.matchTo}-point match` : 'Single game');
    bits.push(`Game ${g ? g.no : 1}`);
    if (g && g.crawford) bits.push('Crawford');
    else if (!M.cubeOn) bits.push('No cube');
    if (M.opp === 'friend') bits.push('vs ' + Game.oppName + (Net.connected || M.over ? '' : ' (offline)'));
    else { bits.push(M.mode === 'tutor' ? 'Tutor' : 'Normal'); bits.push(LEVELS.find(l => l.v === M.level)?.name || ''); }
    mi.textContent = bits.join(' · ');
  }

  /* ---------- overlay helpers ---------- */
  function openCard(html, opts = {}) {
    const swap = !!$('#scrim');
    closeCard(true);
    const s = document.createElement('div');
    s.className = 'scrim' + (swap ? ' swap' : ''); s.id = 'scrim';
    s.innerHTML = `<div class="card${opts.wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    if (opts.dismiss !== false) s.addEventListener('pointerdown', (e) => { if (e.target === s) closeCard(); });
    document.body.appendChild(s);
    const f = s.querySelector('[autofocus]') || s.querySelector('button');
    f && f.focus({ preventScroll: true });
    return s;
  }
  // Closing leaves a fading copy behind for a moment; it is no longer "the card" (no ids, not interactive).
  function closeCard(now) {
    const s = $('#scrim'); if (!s) return;
    if (now === true) { s.remove(); return; }
    s.removeAttribute('id'); s.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    s.classList.remove('swap'); s.classList.add('out'); s.inert = true;
    setTimeout(() => s.remove(), 190);
  }

  function seg(id, options, val) {
    return `<div class="seg" id="${id}" role="group">${options.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${String(v) === String(val)}">${l}</button>`).join('')}</div>`;
  }
  function wireSeg(root, id, cb) {
    const el = root.querySelector('#' + id);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      el.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      cb(b.dataset.v);
    });
  }
  function toggle(id, label, note, checked) {
    return `<label class="toggle" for="${id}"><span class="t"><span>${label}</span>${note ? `<small>${note}</small>` : ''}</span>
      <span class="switch"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}><span></span></span></label>`;
  }

  /* ---------- setup ---------- */
  const setupState = Object.assign({ format: 'match', len: 5, cube: true, jacoby: false, mode: 'normal' }, Store.get('setup', {}));
  if (!setupState.v2) { setupState.len = 5; setupState.jacoby = false; setupState.v2 = true; } // 5-point matches are the default
  function engineLine() {
    const i = Engine.info;
    if (i) return `<span class="chip good">Engine ready</span>`;
    return `<span class="loading"><span class="spin"></span>Loading GNU Backgammon engine…</span>`;
  }
  function cubeNote(st) {
    if (st.format === 'single') return st.cube ? 'One game played for points: you can double and redouble. The game is worth 1, 2 or 3 points times the cube.' : 'One game, no cube: a win is worth 1, a gammon 2, a backgammon 3.';
    return st.cube ? 'Crawford rule applies automatically.' : 'No doubling: each game is worth 1, 2 or 3 points.';
  }
  // the tutor's pickiness: a dropdown, the same on the new-match screen and in Settings
  function tutorSelect(id, val) {
    return `<select class="sel" id="${id}" aria-label="When the tutor steps in">${TUTOR_LEVELS.map(t => `<option value="${t.v}" ${t.v === val ? 'selected' : ''}>${t.name} · ${t.note}</option>`).join('')}</select>`;
  }
  function modeNote(mode, tl) {
    if (mode !== 'tutor') return 'Play straight through. Full move-by-move analysis is ready after each game.';
    const what = { any: 'any move or cube decision that isn’t the best', doubtful: 'a doubtful move or cube decision, or worse', error: 'an error or a blunder', blunder: 'a blunder' }[tl] || 'any move that isn’t the best';
    return `Stops you after ${what}, and lets you think again or see the right play.`;
  }
  let setupTutor = null;
  const showSetup = () => showHome();
  function newMatchCard(opp) {
    setupTutor = Settings.tutorLevel || 'any';
    const st = setupState;
    if (opp) st.opp = opp;
    const html = `
      <h2>New match</h2>
      <div class="field"><span class="lab">Play against</span>${seg('sOpp', [['bot', 'The computer'], ['friend', 'A friend']], st.opp || 'bot')}</div>
      <div class="field"><span class="lab">Format</span>${seg('sFormat', [['match', 'Match'], ['single', 'Single game']], st.format)}</div>
      <div class="field" id="lenField" ${st.format === 'single' ? 'hidden' : ''}><span class="lab">Match length</span>
        <div class="row"><div class="stepper"><button type="button" id="lenDn" aria-label="Shorter">−</button><output id="lenOut">${st.len} pts</output><button type="button" id="lenUp" aria-label="Longer">+</button></div></div></div>
      <div class="field">${toggle('sCube', 'Doubling cube', '', st.cube)}
        <small id="cubeNote" style="color:var(--muted);font-size:12.5px;margin-top:-4px">${cubeNote(st)}</small>
        <div id="jacWrap" ${st.format === 'single' && st.cube ? '' : 'hidden'}>${toggle('sJac', 'Jacoby rule', 'A gammon or backgammon only counts once the cube has been turned. Off: gammons always count.', st.jacoby)}</div></div>
      <div class="field botonly"><span class="lab">Mode</span>${seg('sMode', [['normal', 'Normal'], ['tutor', 'Tutor']], st.mode)}
        <small id="modeNote" style="color:var(--muted);font-size:13px;line-height:1.45">${modeNote(st.mode, setupTutor)}</small></div>
      <div class="field botonly" id="tutField" ${st.mode === 'tutor' ? '' : 'hidden'}><span class="lab">Tutor steps in for</span>
        ${tutorSelect('sTutor', setupTutor)}</div>
      <div class="field botonly"><span class="lab">Opponent</span>
        <select class="sel" id="sLevel" aria-label="Opponent strength">${LEVELS.map(l => `<option value="${l.v}" ${Settings.level === l.v ? 'selected' : ''}>${l.name} · ${l.note}</option>`).join('')}</select></div>
      <div class="row botonly" style="justify-content:space-between"><div id="engLine">${engineLine()}</div><button class="btnx primary" id="startBtn" type="button" autofocus>Start ${st.format === 'single' ? 'game' : 'match'}</button></div>
      <div class="friendonly field" id="friendBox">
        <span class="lab">Your name</span>
        <input class="sel txt" id="fName" maxlength="20" placeholder="So your friend knows it’s you" value="${esc(Store.get('name', ''))}">
        <div class="row" style="justify-content:space-between;margin-top:6px"><small style="color:var(--muted);max-width:26ch">Make a code and send it to your friend. No tutor in friend games; analysis is ready after each game.</small><button class="btnx primary" id="fHost" type="button">Create game</button></div>
        <div class="hr" style="margin:6px 0"></div>
        <span class="lab">Have a code?</span>
        <div class="row"><input class="sel txt code" id="fCode" maxlength="6" placeholder="ABCDE" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btnx" id="fJoin" type="button">Join game</button></div>
        <small id="fNote" style="color:var(--muted);line-height:1.45"></small>
      </div>`;
    const s = openCard(html);
    const card = s.querySelector('.card');
    const showOpp = () => {
      const fr = (st.opp || 'bot') === 'friend';
      card.querySelectorAll('.botonly').forEach(e => e.hidden = fr);
      card.querySelectorAll('.friendonly').forEach(e => e.hidden = !fr);
      if (fr) Net.available().then(r => { const n = $('#fNote'); if (n && !r) n.innerHTML = Net.kind === 'room' ? '<b>Not available in this view.</b> Inside Claude, friend play needs both of you signed in and invited to this page. The GitHub version works with just the link.' : '<b>Can’t reach the friend-play server.</b> Check your internet connection and try again.'; });
    };
    wireSeg(card, 'sOpp', (v) => { st.opp = v; Store.set('setup', st); showOpp(); });
    showOpp();
    const cfgNow = () => ({ matchTo: st.format === 'single' ? 0 : st.len, cubeOn: st.cube, jacoby: st.format === 'single' && st.cube && st.jacoby });
    const nameNow = () => { const n = ($('#fName').value || '').trim().slice(0, 20) || 'Friend'; Store.set('name', n); return n; };
    $('#fHost').onclick = () => { Store.set('setup', st); hostFriend(cfgNow(), nameNow()); };
    $('#fJoin').onclick = () => { const c = ($('#fCode').value || '').trim().toUpperCase(); if (c.length < 4) { $('#fNote').textContent = 'Enter the code your friend sent you.'; return; } joinFriend(c, nameNow()); };
    $('#fCode').onkeydown = (e) => { if (e.key === 'Enter') $('#fJoin').click(); };
    wireSeg(card, 'sFormat', (v) => { st.format = v; $('#lenField').hidden = v === 'single'; $('#jacWrap').hidden = !(v === 'single' && st.cube); $('#cubeNote').textContent = cubeNote(st); $('#startBtn').textContent = v === 'single' ? 'Start game' : 'Start match'; });
    wireSeg(card, 'sMode', (v) => { st.mode = v; $('#modeNote').textContent = modeNote(v, setupTutor); $('#tutField').hidden = v !== 'tutor'; });
    $('#sTutor').onchange = (e) => { setupTutor = e.target.value; $('#modeNote').textContent = modeNote(st.mode, setupTutor); };
    const setLen = (n) => { st.len = Math.max(1, Math.min(25, n)); $('#lenOut').textContent = st.len + (st.len === 1 ? ' pt' : ' pts'); };
    $('#lenDn').onclick = () => setLen(st.len - (st.len > 3 ? 2 : 1));
    $('#lenUp').onclick = () => setLen(st.len + (st.len >= 3 ? 2 : 1));
    $('#sCube').onchange = (e) => { st.cube = e.target.checked; $('#jacWrap').hidden = !(st.format === 'single' && st.cube); $('#cubeNote').textContent = cubeNote(st); };
    $('#sJac').onchange = (e) => { st.jacoby = e.target.checked; };
    $('#sLevel').onchange = (e) => { Settings.level = +e.target.value; Store.set('settings', Settings); };
    $('#startBtn').onclick = () => {
      Sound.unlock();
      Store.set('setup', st);
      closeCard();
      if (Game.M && Game.M.opp === 'friend') Game.leaveFriend();
      Game.newMatch({ mode: st.mode, matchTo: st.format === 'single' ? 0 : st.len, cubeOn: st.cube, jacoby: st.format === 'single' && st.cube && st.jacoby, level: Settings.level, tutorLevel: setupTutor });
    };
    if (!Engine.info) Engine.ready.then(() => { const e = $('#engLine'); if (e) e.innerHTML = engineLine(); }).catch(err => { const e = $('#engLine'); if (e) e.innerHTML = `<span class="chip blunder">Engine failed to load</span>`; });
  }
  /* ---------- home ---------- */
  const homeOpen = () => { const h = $('#home'); return !!(h && !h.hidden); };
  function hideHome() { const h = $('#home'); if (h) h.hidden = true; }
  function spark(xs) {
    if (xs.length < 2) return '';
    const W = 220, H = 48, max = Math.max(10, ...xs), min = 0;
    const X = (i) => 3 + i * (W - 6) / (xs.length - 1), Y = (v) => H - 4 - (v - min) / (max - min) * (H - 8);
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path d="${xs.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join('')}"/><circle cx="${X(xs.length - 1)}" cy="${Y(xs[xs.length - 1])}" r="3.5"/></svg>`;
  }
  async function showHome() {
    closeCard(true); closeMenu();
    if (Stats.isOpen()) Stats.close();
    if (!$('#review').hidden) Review.close();
    let h = $('#home');
    if (!h) { h = document.createElement('div'); h.id = 'home'; h.className = 'home'; document.body.appendChild(h); }
    h.hidden = false;
    const M = Game.M, saved = Store.get('current', null);
    const live = M && !M.over && M.mode !== 'drill' && Game.phase !== 'over' && !M.friendLeft;
    const cont = live ? M : (saved && !saved.over && !saved.friendLeft && saved.cur ? saved : null);
    const st = setupState, lv = LEVELS.find(l => l.v === Settings.level);
    const hist = Store.get('history', []).slice(0, 5);
    const who = (m) => m.opp === 'friend' ? (m.oppName || 'Friend') : (LEVELS.find(l => l.v === m.level)?.name || 'Bot');
    h.innerHTML = `<div class="hm">
      <header class="hmh"><span class="hmlogo">${ICON.logo}</span><h1>Prime <span>Backgammon</span></h1><div class="spacer"></div>
        <button class="iconbtn" id="hmSettings" type="button" aria-label="Settings">${ICON.gear}</button></header>
      ${cont ? `<button class="hmcont" id="resume" type="button"><span class="grow"><span class="k">${live ? 'Your game' : 'Unfinished match'}</span>
        <b>${cont.matchTo ? cont.matchTo + '-point match' : 'Single game'} vs ${esc(who(cont))}</b>
        <span class="sc num">You ${cont.score[0]} – ${cont.score[1]}</span></span><span class="go">Continue ${ICON.back}</span></button>` : ''}
      <div class="hmplay">
        <button class="hmbig" id="hmBot" type="button"><svg class="pts" viewBox="0 0 120 70" preserveAspectRatio="none" aria-hidden="true">${[0,1,2,3,4,5].map(i => `<path d="M${i * 20} 0h20l-10 70z" fill="${i % 2 ? 'var(--pt-b)' : 'var(--pt-a)'}"/>`).join('')}</svg><span class="ic">${ICON.logo}</span><b>Play the computer</b><span>${esc(lv ? lv.name : '')} · ${st.format === 'single' ? 'single game' : st.len + '-point match'}${st.mode === 'tutor' ? ' · tutor' : ''}</span></button>
        <button class="hmbig" id="hmFriend" type="button"><span class="ic">${ICON.share}</span><b>Play a friend</b><span>Make a code or join one</span></button>
      </div>
      <div class="hmgrid">
        <section class="hmc" id="hmProg"><h2>Your stats</h2><p class="muted"><span class="spin"></span></p></section>
        <section class="hmc" id="hmPrac"><h2>Practice</h2><p class="muted"><span class="spin"></span></p></section>
      </div>
      ${hist.length ? `<section class="hmc"><h2>Recent matches</h2><div class="list">${hist.map(x => histItem(x)).join('')}</div></section>` : ''}
    </div>`;
    $('#hmSettings').onclick = () => showSettings();
    $('#hmBot').onclick = () => newMatchCard('bot');
    $('#hmFriend').onclick = () => newMatchCard('friend');
    if (cont) $('#resume').onclick = () => { Sound.unlock(); if (live) hideHome(); else Game.resume(saved); };
    h.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => { const x = Store.get('history', []).find(y => y.id === b.dataset.hist); if (x) Review.open(x); });
    const sum = await Stats.summary().catch(() => null);
    const pg = $('#hmProg'), pc = $('#hmPrac');
    if (!pg || !pc || h.hidden) return;
    if (!sum || !sum.total) {
      pg.innerHTML = `<h2>Your stats</h2><p class="muted">Finish a game and your results, error rate and luck start building up here, along with where you lose the most.</p>`;
      pc.innerHTML = `<h2>Practice</h2><p class="muted">Your mistakes come back here as puzzles: your real position and roll, graded by the engine.</p>`;
      return;
    }
    const per = sum.period === '30' ? 'Last 30 days' : 'All time';
    pg.innerHTML = `<h2>Your stats <span class="per">${per}</span></h2>
      <div class="hmnums"><div><b class="num">${sum.n}</b><span>game${sum.n === 1 ? '' : 's'}</span></div><div><b class="num">${sum.won}</b><span>won</span></div><div><b class="num">${sum.pr == null ? '–' : sum.pr.toFixed(1)}</b><span>PR</span></div></div>
      ${sum.spark.length >= 2 ? `<div class="hmspark">${spark(sum.spark)}<span class="muted">PR, last ${sum.spark.length} games</span></div>` : ''}
      <button class="btnx" id="hmStats" type="button">${ICON.chart}See all your stats</button>`;
    pc.innerHTML = `<h2>Practice</h2>
      ${sum.pool ? `<div class="hmnums"><div><b class="num">${sum.due}</b><span>ready now</span></div><div><b class="num">${sum.pool}</b><span>mistakes saved</span></div></div>
        <p class="muted small">Replay your own mistakes on the board. The engine grades each answer.</p>
        <button class="btnx ${sum.due ? 'primary' : ''}" id="hmPractice" type="button">${sum.due ? `Practise ${Math.min(10, sum.due)} position${Math.min(10, sum.due) === 1 ? '' : 's'}` : 'Practise anyway'}</button>`
      : `<p class="muted">No checker mistakes to practise yet. Every move that loses 0.04 or more lands here.</p>`}
      ${sum.cpool ? `<button class="btnx" id="hmCube" type="button">Cube decisions <span class="pill">${sum.cdue || sum.cpool}</span></button>` : ''}`;
    $('#hmStats').onclick = () => Stats.open();
    const cb = $('#hmCube'); if (cb) cb.onclick = () => Stats.practice('cube', { all: true });
    const pb = $('#hmPractice'); if (pb) pb.onclick = () => Stats.practice(null, { all: true });
  }

  /* ---------- friend games ---------- */
  // Plain-English reason for a friend-play failure, with the technical code for diagnosis
  function friendError(e) {
    const code = (e && (e.code || e.message)) || String(e);
    let why = 'Something went wrong connecting to the friend-play server.';
    if (/operation-not-allowed|admin-restricted/.test(code)) why = 'Anonymous sign-in isn’t switched on in Firebase (Authentication → Sign-in method → Anonymous).';
    else if (/permission.denied|PERMISSION_DENIED/i.test(code)) why = 'The database refused access. Check the Realtime Database rules were published.';
    else if (/load /.test(code)) why = 'Couldn’t load the friend-play code. Check your internet connection.';
    else if (/network/i.test(code)) why = 'No connection to the friend-play server. Check your internet connection.';
    else if (/timeout/i.test(code)) why = 'The database didn’t answer. It may not have been created yet, or its address is different.';
    else if (/unavailable/.test(code)) why = 'Friend play isn’t available in this view.';
    return why + ' (Details: ' + String(code).slice(0, 160) + ')';
  }
  async function hostFriend(cfg, name) {
    if (Game.M && Game.M.opp === 'friend') await Game.leaveFriend();
    const desc = `${cfg.matchTo ? cfg.matchTo + '-point match' : 'Single game'} · ${cfg.cubeOn ? 'with cube' : 'no cube'}${cfg.jacoby ? ' · Jacoby' : ''}`;
    let started = false;
    let st;
    try {
      st = await Net.host(cfg, name, {
        found: (p) => {
          if (started) return; started = true;
          closeCard();
          Game.newMatch({ mode: 'normal', matchTo: cfg.matchTo, cubeOn: cfg.cubeOn, jacoby: cfg.jacoby, level: Settings.level, opp: 'friend', net: Net.state, oppName: Net.oppName });
          toast(`${Net.oppName} joined`);
        }
      });
    } catch (e) {
      console.warn('host failed', e);
      openCard(`<h2>Couldn’t create the game</h2><p class="sub">${esc(friendError(e))}</p>
        <div class="row" style="justify-content:flex-end"><button class="btnx primary" id="feOk">OK</button></div>`);
      $('#feOk').onclick = () => { closeCard(); showSetup(); };
      return;
    }
    const s = openCard(`<h2>Your game code</h2><p class="sub">${esc(desc)}. Send this code to your friend; the match starts as soon as they join.</p>
      <div class="codebig num" id="codeBig">${st.code}</div>
      <div class="row" style="justify-content:space-between"><span class="loading"><span class="spin"></span>Waiting for your friend…</span>
        <span class="row"><button class="btnx" id="cCopy">Copy code</button><button class="btnx" id="cCancel">Cancel</button></span></div>`, { dismiss: false });
    $('#cCopy').onclick = async () => { try { await navigator.clipboard.writeText(st.code); toast('Code copied'); } catch (e) { const r = document.createRange(); r.selectNodeContents($('#codeBig')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); } };
    $('#cCancel').onclick = async () => { started = true; await Net.leave(); closeCard(); showSetup(); };
  }
  async function joinFriend(code, name) {
    if (Game.M && Game.M.opp === 'friend') await Game.leaveFriend();
    let started = false;
    openCard(`<h2>Joining ${esc(code)}</h2><p class="sub">Looking for your friend’s game…</p>
      <div class="row" style="justify-content:space-between"><span class="loading"><span class="spin"></span>Connecting</span><button class="btnx" id="jCancel">Cancel</button></div>`, { dismiss: false });
    $('#jCancel').onclick = async () => { started = true; await Net.leave(); closeCard(); showSetup(); };
    try {
      await Net.join(code, name, {
        found: (p) => {
          if (started || !p.cfg) return; started = true;
          const c = p.cfg;
          closeCard();
          Game.newMatch({ mode: 'normal', matchTo: c.matchTo | 0, cubeOn: !!c.cubeOn, jacoby: !!c.jacoby, level: Settings.level, opp: 'friend', net: Net.state, oppName: Net.oppName });
          toast(`Playing ${Net.oppName}`);
        }
      });
    } catch (e) {
      if (started) return;
      const sub = document.querySelector('#scrim .sub'), ld = document.querySelector('#scrim .loading');
      if (ld) ld.remove();
      if (sub) sub.textContent = e.message === 'nogame' ? 'No game with that code. Check the code with your friend.' : e.message === 'full' ? 'That game already has two players.' : friendError(e);
      return;
    }
    setTimeout(() => { if (!started && $('#jCancel')) { const sub = document.querySelector('#scrim .sub'); if (sub) sub.textContent = 'No game with that code yet. Check the code, or ask your friend to keep their game open.'; } }, 8000);
  }

  function histItem(h) {
    const won = h.winner === 0;
    const st = Game.stats(h.games, 0);
    const d = new Date(h.created);
    return `<button class="histitem" type="button" data-hist="${h.id}"><span class="grow"><span><b>${won ? 'Won' : 'Lost'}</b> ${h.score[0]}–${h.score[1]} · ${h.matchTo ? h.matchTo + '-pt' : 'single game'}${h.opp === 'friend' ? ' vs ' + esc(h.oppName || 'Friend') : ''}</span>
      <span>${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${h.opp === 'friend' ? 'Friend' : h.mode === 'tutor' ? 'Tutor' : 'Normal'}${st.prAll != null ? ` · PR ${st.prAll.toFixed(1)}` : ''}</span></span><span class="chip plain">Review</span></button>`;
  }

  /* ---------- menu ---------- */
  let menuAnchor = null;
  function showMenu(anchor) {
    if ($('#menu')) { closeMenu(); return; }   // the button toggles it
    menuAnchor = anchor;
    const m = document.createElement('div');
    m.className = 'menu'; m.id = 'menu'; m.setAttribute('role', 'menu');
    const live = Game.M && !Game.M.over && Game.phase !== 'over' && !Game.inDrill;
    m.innerHTML = `${Game.inDrill ? `<button role="menuitem" data-a="enddrill">${ICON.close}Stop practising</button>` : ''}<button role="menuitem" data-a="home">${ICON.home}Home</button><button role="menuitem" data-a="new">${ICON.plus}New match</button>
      ${Game.M && Game.M.over ? `<button role="menuitem" data-a="rematch">${ICON.plus}Rematch${Game.rematchAsked ? ' <span class="chip plain">asked</span>' : ''}</button>` : ''}
      ${live ? `<button role="menuitem" data-a="resign">${ICON.flag}Resign…</button>` : ''}
      <div class="sep"></div>
      <button role="menuitem" data-a="stats">${ICON.chart}Your stats</button>
      <button role="menuitem" data-a="settings">${ICON.gear}Settings</button>`;
    document.body.appendChild(m);
    placeMenu();
    m.querySelector('button').focus({ preventScroll: true });
    m.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      closeMenu();
      if (b.dataset.a === 'new') newMatchCard();
      if (b.dataset.a === 'home') showHome();
      if (b.dataset.a === 'rematch') { if (!$('#review').hidden) Review.close(); rematch(); }
      if (b.dataset.a === 'resign') showResign();
      if (b.dataset.a === 'settings') showSettings();
      if (b.dataset.a === 'stats') Stats.open();
      if (b.dataset.a === 'enddrill') Stats.stopPractice();
    });
    setTimeout(() => document.addEventListener('pointerdown', outside), 0);
  }
  // Keep the menu fully on screen whatever the layout: below the button if it fits, else above,
  // else beside it (the side column on a phone held sideways), clamped to the visible area.
  function placeMenu() {
    const m = $('#menu'); if (!m || !menuAnchor) return;
    const vv = window.visualViewport;
    const vw = Math.min(window.innerWidth, vv ? vv.width + vv.offsetLeft : 1e9);
    const vh = Math.min(window.innerHeight, vv ? vv.height + vv.offsetTop : 1e9);
    const pad = 8, gap = 6;
    m.style.maxHeight = (vh - 2 * pad) + 'px';
    const r = menuAnchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    let top, left;
    const column = getComputedStyle(document.querySelector('.topbar')).flexDirection === 'column';
    let origin = '100% 0';   // where it grows from: the corner nearest the button
    if (column && r.left - gap - w >= pad) { left = r.left - gap - w; top = r.bottom - h; origin = '100% 100%'; }   // beside the side column
    else if (r.bottom + gap + h <= vh - pad) { top = r.bottom + gap; left = r.right - w; }
    else if (r.top - gap - h >= pad) { top = r.top - gap - h; left = r.right - w; origin = '100% 100%'; }
    else if (r.left - gap - w >= pad) { left = r.left - gap - w; top = r.bottom - h; origin = '100% 100%'; }
    else { left = r.right + gap; top = r.bottom - h; origin = '0 100%'; }
    m.style.setProperty('--mo', origin);
    m.style.left = Math.max(pad, Math.min(vw - w - pad, left)) + 'px';
    m.style.top = Math.max(pad, Math.min(vh - h - pad, top)) + 'px';
  }
  function outside(e) { const m = $('#menu'); if (m && !m.contains(e.target) && !(menuAnchor && menuAnchor.contains(e.target))) closeMenu(); }
  function closeMenu() { const m = $('#menu'); if (m) m.remove(); document.removeEventListener('pointerdown', outside); }

  function showResign() {
    const M = Game.M;
    if (!M || !M.cur || M.over) return;
    const now = Game.canResignNow, fr = Game.isFriend, name = esc(Game.oppName);
    const pts = (l) => { const n = Game.resignPoints(l); return `${n} point${n > 1 ? 's' : ''}`; };
    const s = openCard(`<h2>Resign</h2><p class="sub">${fr ? name + ' can accept or decline.' : 'The bot accepts only if your offer is at least what it expects to win.'}</p>
      <div class="rmnote" id="rsNote" ${now ? 'hidden' : ''}>You can offer to resign on your own turn, before you roll or while you move.</div>
      <div class="list">
        <button class="histitem" data-l="1" ${now ? '' : 'disabled'}><span class="grow"><span><b>Single game</b></span><span>${pts(1)}</span></span></button>
        <button class="histitem" data-l="2" ${now ? '' : 'disabled'}><span class="grow"><span><b>Gammon</b></span><span>${pts(2)}</span></span></button>
        <button class="histitem" data-l="3" ${now ? '' : 'disabled'}><span class="grow"><span><b>Backgammon</b></span><span>${pts(3)}</span></span></button>
      </div><div class="row" style="justify-content:flex-end"><button class="btnx" id="rsCancel">Keep playing</button></div>`);
    // While the card is open: hold off auto-playing a forced move (so the turn isn't over before you can
    // choose), and keep the options in step with whose turn it is.
    Game.holdForResign(true);
    const tick = setInterval(() => {
      if (!s.isConnected) { clearInterval(tick); Game.holdForResign(false); return; }
      const ok = Game.canResignNow;
      s.querySelectorAll('[data-l]').forEach(b => { b.disabled = !ok; });
      const n = s.querySelector('#rsNote'); if (n) n.hidden = ok;
    }, 200);
    s.querySelectorAll('[data-l]').forEach(b => b.onclick = async () => {
      clearInterval(tick);
      const lvl = +b.dataset.l;
      // a small waiting card; the game-over card replaces it if the offer is accepted
      const wait = openCard(`<h2>Resigning</h2><p class="sub">${fr ? `Waiting for ${name} to accept or decline.` : 'Asking the bot…'}</p>
        <div class="row" style="justify-content:space-between"><span class="loading"><span class="spin"></span>${fr ? 'Waiting' : 'Thinking'}</span>${fr ? '<button class="btnx" id="rsHide">Hide</button>' : ''}</div>`, { dismiss: false });
      const hide = wait.querySelector('#rsHide'); if (hide) hide.onclick = () => closeCard();
      const ok = await Game.humanResign(lvl);
      Game.holdForResign(false);
      if ($('#scrim') === wait) closeCard();
      if (ok === 'notnow') toast('You can resign on your own turn');
      else if (ok === false) toast(`${Game.oppName} declines. Play on`);
    });
    $('#rsCancel').onclick = closeCard;
  }

  /* ---------- settings ---------- */
  function showSettings() {
    const S = Settings;
    const s = openCard(`<h2>Settings</h2>
      <div class="field"><span class="lab">Opponent</span><select class="sel" id="stLevel" aria-label="Opponent strength">${LEVELS.map(l => `<option value="${l.v}" ${S.level === l.v ? 'selected' : ''}>${l.name} · ${l.note}</option>`).join('')}</select></div>
      <div class="field"><span class="lab">Tutor steps in for</span>${tutorSelect('stTutor', S.tutorLevel)}
        <small style="color:var(--muted);font-size:12.5px">Your default for new tutor matches. You can change it for each match when you start one.</small></div>
      <div class="field"><span class="lab">Animation speed</span>${seg('stSpeed', [['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']], S.speed)}</div>
      <div class="field"><span class="lab">Your checkers</span>${seg('stCol', [['1', 'Light'], ['0', 'Dark']], S.humanLight ? '1' : '0')}</div>
      <div class="field">
        ${toggle('stDice', 'Dice roll animation', 'The dice tumble onto the board', S.diceAnim)}
        ${toggle('stForced', 'Auto-play forced moves', 'When only one move is possible', S.autoForced)}
        ${toggle('stRoll', 'Roll automatically', 'When you have no cube decision', S.autoRoll)}
        ${toggle('stPips', 'Pip counts', '', S.pips)}
        ${toggle('stSound', 'Sound', '', S.sound)}
        ${navigator.vibrate ? toggle('stHap', 'Vibration', 'A light tap when you move, on phones that support it', S.haptics !== false) : ''}
      </div>
      <div class="row" style="justify-content:flex-end"><button class="btnx primary" id="stDone" autofocus>Done</button></div>`);
    const card = s.querySelector('.card');
    const apply = () => { Store.set('settings', Settings); Sound.on = Settings.sound; Game.redraw(); update(); };
    $('#stLevel').onchange = (e) => { S.level = +e.target.value; if (Game.M && !Game.M.over) Game.M.level = S.level; apply(); };
    $('#stTutor').onchange = (e) => { S.tutorLevel = e.target.value; apply(); };
    wireSeg(card, 'stSpeed', v => { S.speed = v; apply(); });
    wireSeg(card, 'stCol', v => { S.humanLight = v === '1'; apply(); });
    $('#stDice').onchange = e => { S.diceAnim = e.target.checked; apply(); };
    $('#stForced').onchange = e => { S.autoForced = e.target.checked; apply(); };
    $('#stRoll').onchange = e => { S.autoRoll = e.target.checked; apply(); };
    $('#stPips').onchange = e => { S.pips = e.target.checked; apply(); };
    $('#stSound').onchange = e => { S.sound = e.target.checked; apply(); if (S.sound) { Sound.unlock(); Sound.play('place'); } };
    if ($('#stHap')) $('#stHap').onchange = e => { S.haptics = e.target.checked; apply(); if (S.haptics) Sound.play('place', 0); };
    $('#stDone').onclick = closeCard;
  }

  /* ---------- tutor banners ---------- */
  function banner(html) {
    const t = $('#tutor');
    t.innerHTML = html; t.hidden = false;
    document.getElementById('app').classList.add('tutoring');
    relayout();
    return t;
  }
  function hideBanner() { const t = $('#tutor'); if (t.hidden) return; t.hidden = true; t.innerHTML = ''; document.getElementById('app').classList.remove('tutoring'); relayout(); }
  function chipFor(loss) { const b = band(loss); return `<span class="chip ${b}">${BAND_LABEL[b]}</span>`; }

  function tutorMove(rec) {
    return new Promise(res => {
      const me = rec.b[0], opp = rec.b[1];
      const mine = R.notation(me, opp, R.toGnubg(rec.subs).slice(0, rec.subs.length * 2));
      const best = R.notation(me, opp, rec.an.cands[0].m);
      const loss = rec.an.loss;
      const title = loss >= SKILL.doubtful ? `${BAND_LABEL[band(loss)]}: not the best move` : 'Not quite the best move';
      function first() {
        const t = banner(`<div class="thead">${chipFor(loss)}<span class="title">${title}</span><span class="chip plain num">${fmtLoss(loss)}</span></div>
          <div class="tmsg">You played <b class="num">${esc(mine)}</b>. Reassess to try again with the same roll.</div>
          <div class="actions"><button class="btnx primary" data-c="retry">Reassess</button><button class="btnx" data-c="show">Show best move</button><button class="btnx" data-c="keep">Continue</button></div>`);
        t.querySelector('[data-c]').focus();
        t.onclick = async (e) => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.c === 'show') { t.querySelectorAll('button').forEach(x => x.disabled = true); await Game.previewBest(rec); second(); return; }
          hideBanner(); res(b.dataset.c);
        };
      }
      function second() {
        const t = banner(`<div class="thead">${chipFor(loss)}<span class="title">Best: <span class="num">${esc(best)}</span></span></div>
          <div class="tmsg"><b style="color:var(--good)">Green</b> arrows show the best move, <b style="color:#d9952a">amber</b> show yours (<span class="num">${esc(mine)}</span>, ${fmtLoss(loss)}).</div>
          <div class="actions"><button class="btnx accent" data-c="best">Play best move</button><button class="btnx" data-c="retry">Try again</button><button class="btnx" data-c="keep">Keep my move</button></div>`);
        t.querySelector('[data-c]').focus();
        t.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; hideBanner(); res(b.dataset.c); };
      }
      first();
    });
  }

  function cubeNames(rec) {
    const a = rec.an;
    const rows = [['No double', a.nd], ['Double, take', a.dt], ['Double, pass', a.dp]];
    return rows.map(([n, v]) => `${n} <b class="num">${fmtEq(v)}</b>`).join(' · ');
  }
  function properAction(rec) {
    const a = rec.an;
    const dbl = Math.min(a.dt, a.dp) > a.nd;
    const take = a.dt <= a.dp;
    if (rec.k === 'take') return take ? 'take' : 'pass';
    if (!dbl) return a.dt > a.dp && a.dp > a.nd ? 'no double (too good)' : 'no double';
    return take ? 'double, take' : 'double, pass';
  }
  function tutorCube(rec, action) {
    return new Promise(res => {
      const loss = rec.loss;
      const titles = { nodouble: 'Missed double', double: 'Not a double', take: 'Wrong take', pass: 'Wrong pass' };
      const sw = { nodouble: 'Double instead', double: 'Roll instead', take: 'Pass instead', pass: 'Take instead' };
      const keep = { nodouble: 'Roll anyway', double: 'Double anyway', take: 'Take anyway', pass: 'Pass anyway' };
      let title = titles[action];
      if (action === 'nodouble' && properAction(rec).startsWith('no double')) title = 'Cube decision';
      const t = banner(`<div class="thead">${chipFor(loss)}<span class="title">${title}</span><span class="chip plain num">${fmtLoss(loss)}</span></div>
        <div class="tmsg">Right action: <b>${properAction(rec)}</b>. ${cubeNames(rec)}</div>
        <div class="actions"><button class="btnx primary" data-c="switch">${sw[action]}</button><button class="btnx" data-c="keep">${keep[action]}</button></div>`);
      t.querySelector('[data-c]').focus();
      t.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; hideBanner(); res(b.dataset.c); };
    });
  }

  function botResigns(lvl, who, pts) {
    return new Promise(res => {
      const names = ['', 'a single game', 'a gammon', 'a backgammon'];
      const s = openCard(`<h2>${esc(who || 'Bot')} resigns</h2><p class="sub">${esc(who || 'The bot')} offers to concede ${names[lvl]}${pts ? ` (${pts} point${pts > 1 ? 's' : ''})` : ''}. Accept to win ${pts ? 'those points' : 'the game'} now, or play on.</p>
        <div class="row" style="justify-content:flex-end"><button class="btnx" id="brNo">Play on</button><button class="btnx primary" id="brYes" autofocus>Accept</button></div>`, { dismiss: false });
      $('#brYes').onclick = () => { closeCard(); res(true); };
      $('#brNo').onclick = () => { closeCard(); res(false); };
    });
  }

  /* ---------- game over ---------- */
  async function gameOver(g, M, again) {
    hideBanner();
    const won = g.result.winner === 0;
    const how = g.result.how;
    const pts = g.result.points;
    const matchOver = M.over;
    const kind = /passed/.test(how) ? 'pass' : /resigned/.test(how) ? 'resign' : how;
    const opp = Game.oppName;
    const who = won ? 'You' : opp;
    let title;
    if (matchOver && M.matchTo) title = won ? 'You win the match' : `${opp} wins the match`;
    else if (kind === 'pass') title = won ? `${opp} passes your double` : `You pass. ${opp} wins`;
    else if (kind === 'resign') title = won ? `${opp} resigns` : 'You resign';
    else title = `${who} win${won ? '' : 's'} ${how === 'single' ? 'the game' : 'a ' + how}`;
    const subtitle = `${who} +${pts} point${pts > 1 ? 's' : ''}${kind === 'resign' ? ' · ' + how : ''}${M.matchTo ? ` · ${M.matchTo}-point match` : ''}`;
    // the race to the match length: points already won, and the ones this game added
    let track = '';
    if (M.matchTo) {
      const start = g.startScore || [0, 0], n = M.matchTo;
      const row = (p) => {
        const now = Math.min(n, M.score[p]), was = Math.min(n, start[p]);
        const cells = n <= 15
          ? `<span class="pipsrow">${Array.from({ length: n }, (_, i) => `<i class="pp${i < was ? ' on' : i < now ? ' new' : ''}"${i >= was && i < now ? ` style="--i:${i - was}"` : ''}></i>`).join('')}</span>`
          : `<span class="barwrap"><i style="width:${(100 * now / n).toFixed(1)}%"></i></span>`;
        return `<div class="trow"><span class="nm"><span class="pd" style="${dotStyle(p)}"></span>${p === 0 ? 'You' : esc(opp)}</span>${cells}<span class="tot">${M.score[p]}</span></div>`;
      };
      track = `<div class="track" aria-label="Score ${M.score[0]} to ${M.score[1]}, first to ${n}">${row(0)}${row(1)}</div>`;
    }
    if (won && !again) Confetti.burst(matchOver && !!M.matchTo);
    const s = openCard(`<div class="gohead">${won ? `<div class="gobadge win" aria-hidden="true">+${pts}</div>` : ''}<div style="flex:1;min-width:0"><h2>${esc(title)}</h2><p class="sub">${esc(subtitle)}</p></div></div>
      ${track}
      <div id="goStats"><span class="loading"><span class="spin"></span>Finishing the analysis…</span></div>
      ${matchOver ? '<div id="goRm" class="rmnote" hidden></div>' : ''}
      <div class="row" style="justify-content:flex-end">
        <button class="btnx" id="goReview">${matchOver && M.matchTo ? 'Review match' : 'Review game'}</button>
        ${matchOver ? '<button class="btnx" id="goNew">New match</button>' : ''}
        <button class="btnx primary" id="goNext" autofocus>${matchOver ? 'Rematch' : 'Next game'}</button></div>`, { dismiss: false });
    $('#goReview').onclick = () => { closeCard(); Review.open(M, matchOver && M.matchTo ? 'all' : M.games.length - 1, true); };
    if (matchOver) $('#goNew').onclick = () => { closeCard(); newMatchCard(); };
    $('#goNext').onclick = () => { if (matchOver) rematch(); else { closeCard(); Game.nextGame(); } };
    if (matchOver && Game.rematchAsked) rematchUI('asked');
    // finish pending analyses for this game
    for (const r of g.recs) await Game.ensureAnalysis(r);
    History.record(M).catch(() => { });   // into the permanent log, once every decision is analysed
    if (!M.over && Game.M === M) Game.saveAnalysis();
    if (M.over) { const hist = Store.get('history', []); const i = hist.findIndex(h => h.id === M.id); const copy = clone(M); copy.cur = null; if (i >= 0) hist[i] = copy; Store.set('history', hist); }
    const el = $('#goStats'); if (!el) return;
    const scope = matchOver && M.matchTo ? M.games : [g];
    const a = Game.stats(scope, 0), b = Game.stats(scope, 1);
    const pr = (x) => x == null ? '–' : x.toFixed(1);
    el.innerHTML = `<div class="stats">
      ${[['You', a, 0], [Game.oppName, b, 1]].map(([n, st, p]) => `<div class="stat"><div class="who"><span class="dot" style="${dotStyle(p)}"></span>${esc(n)}</div>
        <div class="pr"><span class="big" data-pr="${st.prAll == null ? '' : st.prAll}">${pr(st.prAll)}</span><span class="lbl">PR</span></div>
        <div class="rating">${prLabel(st.prAll) || 'No decisions'}</div>
        <div class="kv"><span>Checker</span><span>${pr(st.prChecker)}</span><span>Cube</span><span>${pr(st.prCube)}</span><span>Luck</span><span>${st.luckPts >= 0 ? '+' : '−'}${Math.abs(st.luckPts).toFixed(2)}</span></div>
        ${luckTag(st) ? `<div class="lkrow">${luckTag(st)}</div>` : ''}</div>`).join('')}
    </div>`;
    el.querySelectorAll('[data-pr]').forEach(e => { if (e.dataset.pr !== '') countUp(e, +e.dataset.pr, v => v.toFixed(1)); });
  }

  // the friend left on purpose (started something else)
  function friendLeft(name) {
    const el = $('#goRm');
    if (el) { el.hidden = false; el.innerHTML = `${esc(name)} has left, so a rematch isn’t possible. Start a new game from New match.`; const b = $('#goNext'); if (b && Game.M && Game.M.over) b.disabled = true; return; }
    if (Game.M && !Game.M.over) {
      openCard(`<h2>${esc(name)} has left</h2><p class="sub">They started something else, so this match can’t carry on. You can review it or start a new one.</p>
        <div class="row" style="justify-content:flex-end"><button class="btnx" id="flReview">Review</button><button class="btnx primary" id="flNew" autofocus>New match</button></div>`, { dismiss: false });
      $('#flReview').onclick = () => { closeCard(); const M = Game.M; Review.open(M, M.games.length > 1 ? 'all' : 0); };
      $('#flNew').onclick = () => { closeCard(); showSetup(); };
    } else toast(`${name} has left`);
  }

  /* ---------- rematch ---------- */
  function rmDesc(M) { return `${M.matchTo ? M.matchTo + '-point match' : 'single game'}${M.cubeOn ? '' : ', no cube'}`; }
  function rematch() {
    const M = Game.M;
    if (!M || !M.over) return;
    Sound.unlock && Sound.unlock();
    const r = Game.requestRematch();
    if (r === 'started' || r == null) return;
    // waiting for the friend to accept
    if (!$('#goRm')) {
      openCard(`<h2>Rematch</h2><p class="sub">Same settings: ${esc(rmDesc(M))}.</p><div id="goRm" class="rmnote"></div>
        <div class="row" style="justify-content:flex-end"><button class="btnx" id="rmCancel">Close</button></div>`, { dismiss: false });
      $('#rmCancel').onclick = () => closeCard();
    }
    rematchUI('waiting');
  }
  function rematchUI(state) {
    const M = Game.M, name = esc(Game.oppName);
    if (state === 'start') { closeCard(); if (!$('#review').hidden) Review.close(); toast('Rematch'); return; }
    let el = $('#goRm');
    if (state === 'asked' && !el) {
      if (!$('#review').hidden || $('#scrim')) { toast(`${Game.oppName} wants a rematch. Use the menu to accept.`); return; }
      openCard(`<h2>${name} wants a rematch</h2><p class="sub">Same settings: ${esc(rmDesc(M))}.</p>
        <div class="row" style="justify-content:flex-end"><button class="btnx" id="rmNo">Not now</button><button class="btnx primary" id="rmYes" autofocus>Play again</button></div>`, { dismiss: false });
      $('#rmNo').onclick = () => { Game.declineRematch(); closeCard(); };
      $('#rmYes').onclick = () => rematch();
      return;
    }
    if (!el) { if (state === 'declined') toast(`${Game.oppName} doesn’t want a rematch`); return; }
    el.hidden = false;
    const btn = $('#goNext');
    if (state === 'waiting') { el.innerHTML = `<span class="loading"><span class="spin"></span>Waiting for ${name} to accept…</span>`; if (btn) { btn.disabled = true; btn.textContent = 'Asked'; } }
    if (state === 'asked') { el.innerHTML = `<b>${name} wants a rematch.</b>`; if (btn) { btn.disabled = false; btn.textContent = 'Accept rematch'; } }
    if (state === 'declined') { el.innerHTML = `${name} doesn’t want a rematch right now.`; if (btn) { btn.disabled = false; btn.textContent = 'Ask again'; } }
  }

  /* ---------- board layout ---------- */
  function idleBoard() { board.rebuild([R.startSide(), R.startSide()], { flip: Settings.flip, humanLight: Settings.humanLight, pips: Settings.pips, ...boardLayout() }); board.drawCube({ on: true, value: 1, owner: -1 }); }
  /* ---------- the page stays put ---------- */
  function pinPage() {
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    const se = document.scrollingElement; if (se && (se.scrollTop || se.scrollLeft)) { se.scrollTop = 0; se.scrollLeft = 0; }
    // fit the app to what is actually visible, wherever the browser thinks the page is
    const vv = window.visualViewport, st = document.documentElement.style;
    const w = vv ? vv.width * vv.scale : window.innerWidth, h = vv ? vv.height * vv.scale : window.innerHeight;
    const set = (k, v) => { const x = Math.round(v) + 'px'; if (st.getPropertyValue(k) !== x) st.setProperty(k, x); };
    set('--vv-w', vv && vv.scale > 1.01 ? window.innerWidth : w);
    set('--vv-h', vv && vv.scale > 1.01 ? window.innerHeight : h);
    set('--vv-top', vv && vv.scale <= 1.01 ? vv.offsetTop : 0);
    set('--vv-left', vv && vv.scale <= 1.01 ? vv.offsetLeft : 0);
  }
  // iOS keeps a pinch zoom through a rotation; rewriting the viewport tag snaps it back to 1
  function resetZoom() {
    const vv = window.visualViewport, m = document.querySelector('meta[name=viewport]');
    if (!m || !vv || Math.abs(vv.scale - 1) < 0.01) return;
    const c = m.getAttribute('content');
    m.setAttribute('content', c.replace(/,?\s*maximum-scale=[^,]*/g, '') + ', maximum-scale=1');
    setTimeout(() => m.setAttribute('content', c), 60);
  }
  // no pinch or double-tap zoom on the game: it only ever pushes the board off the screen
  function lockZoom() {
    const stop = (e) => e.preventDefault();
    ['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, stop, { passive: false }));
    document.addEventListener('touchmove', (e) => { if (e.touches && e.touches.length > 1) stop(e); }, { passive: false });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => { if (window.visualViewport.scale > 1.01) resetZoom(); pinPage(); });
      window.visualViewport.addEventListener('scroll', pinPage);
    }
    pinPage();
  }
  function relayout() {
    if (!board) return;
    const L = boardLayout();
    renderBar();
    placeMenu();
    if (L.slots !== board.slots || L.compact !== board.compact || (L.mid || 0) !== (board.mid || 0)) { if (Game.M && Game.M.cur) Game.redraw(); else idleBoard(); }
    else board.size(L.px.w, L.px.h);
  }

  /* ---------- boot ---------- */
  function init() {
    $('#btnMenu').innerHTML = ICON.menu;
    $('#btnReview').innerHTML = ICON.chart + '<span class="lt">Review</span>';
    $('.brand').insertAdjacentHTML('afterbegin', ICON.logo);
    $('.brand').setAttribute('role', 'button'); $('.brand').tabIndex = 0; $('.brand').title = 'Home';
    $('.brand').onclick = () => showHome();
    $('#btnMenu').onclick = (e) => showMenu(e.currentTarget);
    $('#btnReview').onclick = () => { if (Game.inDrill) { Stats.open(); return; } if (Game.M && Game.M.opp === 'friend' && !Game.M.over && Game.phase !== 'over' && !Game.M.friendLeft) { toast('Analysis opens when the game ends'); return; } if (Game.M) Review.open(Game.M, Game.M.games.length > 1 ? 'all' : 0); else { const h = Store.get('history', [])[0]; if (h) Review.open(h); else toast('Play a game first'); } };
    board = createBoard($('#board'), {
      canPick: (f) => Game.canPick(f),
      queueTap: (f) => Game.queueTap(f),
      cantPick: () => { if (Game.phase === 'moving' && !Game.busy) toast('That checker can’t move'); },
      dests: (f) => Game.dests(f),
      tap: (f) => Game.tap(f),
      drop: (f, d) => Game.drop(f, d),
      button: (id) => Game.button(id),
      pips: () => Settings.pips ? Game.pips() : null,
      isPortrait: () => document.getElementById('app').classList.contains('portrait'),
      htmlButtons: (btns) => { bar.btns = btns || []; renderBar(); },
      barDice: (st) => { bar.dice = st; renderBar(); },
      sound: (k, p) => Sound.play(k, p)
    });
    Sound.on = Settings.sound;
    Game.attach(board, { update, toast, showSetup, hideHome, tutorMove, tutorCube, botResigns, gameOver, rematch: rematchUI, clearTransient: () => { hideBanner(); closeMenu(); }, friendLeft });
    document.addEventListener('keydown', (e) => {
      if ($('#scrim') || !$('#review').hidden || $('#menu') || Stats.isOpen() || homeOpen()) { if (e.key === 'Escape') { closeMenu(); if (!$('#review').hidden) Review.back(); else if (!$('#scrim') && Stats.isOpen()) Stats.close(); } return; }
      if (!$('#tutor').hidden) return;
      Game.key(e);
    });
    // fill the permanent history from saved matches once the app is idle ; then finish any analysis that was
    // cut short when the app was closed, so every finished game reaches your stats
    setTimeout(() => (window.requestIdleCallback || setTimeout)(() => History.backfill().catch(() => { }).then(() => History.finish()).catch(() => { })), 2500);
    // initial board behind the setup card
    idleBoard();
    update();
    // Re-lay the board out whenever the screen changes shape (rotation, browser bars, split screen).
    // Phones report rotation in several steps, so check again a little later as well.
    let timers = [];
    // The page itself never moves: after any resize or rotation, scroll it back to the top-left, undo any zoom,
    // and lay the board out again a few times while the browser settles on its final size.
    let lastOrient = isPortrait();
    const onResize = () => {
      const o = isPortrait();
      if (o !== lastOrient) { lastOrient = o; if (board) board.resetInput(); resetZoom(); }
      pinPage();
      timers.forEach(clearTimeout);
      timers = [0, 120, 350, 800, 1500].map(ms => setTimeout(() => { pinPage(); relayout(); }, ms));
    };
    window.addEventListener('pageshow', onResize);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onResize(); });
    window.addEventListener('scroll', pinPage, { passive: true });
    lockZoom();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
    if (window.ResizeObserver) new ResizeObserver(onResize).observe(document.querySelector('.stage'));
    const hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ M: Game.M }));
    const start = (data) => {
      if (data && data.M && !data.M.over) Game.resume(data.M);
      else showSetup();
    };
    if (hot && hot.ready) hot.ready(start); else start(hot && hot.data || {});
  }
  /* ---------- portrait control bar: big buttons and dice under the board ---------- */
  const bar = { btns: [], dice: null };
  // dim / fresh: [left, right] halves spent / just spent (see diceHalves)
  function miniDie(v, dim, fresh) {
    const light = Settings.humanLight;
    dim = dim || [false, false]; fresh = fresh || [false, false];
    const P = pipDots(v).map(([x, y]) => `<circle cx="${26 + x}" cy="${26 + y}" r="4.8" fill="${light ? '#1a1d21' : '#f2efe9'}"/>`).join('');
    const body = `<rect x="1" y="1" width="50" height="50" rx="11" fill="${light ? 'url(#gDieL) #f7f4ee' : 'url(#gDieD) #24282d'}" stroke="${light ? '#c4bcae' : '#111316'}" stroke-width="1.4"/><rect x="3.4" y="3.4" width="45.2" height="45.2" rx="9" fill="none" stroke="${light ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.13)'}" stroke-width="1.2"/>${P}`;
    const svg = (inner, op) => `<svg viewBox="0 0 52 52" width="48" height="48"${op ? ` style="opacity:${op}"` : ''}>${inner}</svg>`;
    if (!dim[0] && !dim[1]) return svg(body);
    if (dim[0] && dim[1] && !fresh[0] && !fresh[1]) return svg(body, .3);
    const id = 'mh' + (++dieUid);
    let s = `<defs><clipPath id="${id}l"><rect x="0" y="0" width="26" height="52"/></clipPath><clipPath id="${id}r"><rect x="26" y="0" width="26" height="52"/></clipPath></defs><g opacity=".3">${body}</g>`;
    ['l', 'r'].forEach((h, i) => {
      if (!dim[i]) s += `<g clip-path="url(#${id}${h})">${body}</g>`;
      else if (fresh[i]) s += `<g class="spend" clip-path="url(#${id}${h})">${body}</g>`;
    });
    if (dim[0] !== dim[1]) s += `<line x1="26" y1="4" x2="26" y2="48" stroke="${light ? '#c4bcae' : '#111316'}" stroke-opacity=".5" stroke-width="1"/>`;
    return svg(s);
  }
  const barHalves = halvesTracker();
  function renderBar() {
    const el = $('#actbar');
    const portrait = document.getElementById('app').classList.contains('portrait');
    const btns = portrait ? bar.btns : [];
    const dice = null;   // the dice are on the board now, in your half
    if (!btns.length && !dice) { el.hidden = true; el.innerHTML = ''; bar.shown = new Set(); return; }
    let mid = '';
    if (dice) {
      const dbl = dice.vals.length === 4;
      const ord = dbl ? [0, 1] : (dice.order || [0, 1]);
      const hv = dice.rolling ? { h: [[false, false], [false, false]], fresh: [[false, false], [false, false]] } : barHalves(dice);
      const face = (k) => (dice.rolling && dice.faces && dice.faces[k]) || dice.vals[dbl ? 0 : ord[k]];
      // mid-throw: only the faces change, so the tumble isn't restarted
      const live = dice.rolling && el.querySelector('.dicebtn.rolling');
      if (live) { live.querySelectorAll('.d').forEach((d, k) => { d.innerHTML = miniDie(face(k)); }); return; }
      const now = performance.now();
      if (!dice.rolling && bar.wasRolling) bar.landAt = now;
      bar.wasRolling = !!dice.rolling;
      const landing = !dice.rolling && bar.landAt && now - bar.landAt < 420;
      const delay = (k) => landing ? ` style="animation-delay:${Math.round(k * 50 - (now - bar.landAt))}ms"` : '';
      mid = `<button type="button" class="dicebtn${dice.rolling ? ' rolling' : landing ? ' landed' : ''}" data-b="dice" aria-label="Dice: tap to swap which is played first, or to confirm">${[0, 1].map(k => `<span class="d"${delay(k)}>${miniDie(face(k), hv.h[k], hv.fresh[k])}</span>`).join('')}</button>`;
    } else bar.wasRolling = false;
    const had = bar.shown || new Set();
    const btn = (b) => `<button type="button" class="btnx ${b.kind === 'primary' ? 'primary' : b.kind === 'accent' ? 'accent' : ''}${had.has(b.id) ? '' : ' in'}" data-b="${b.id}" aria-label="${esc(b.aria || b.label)}">${esc(b.label)}</button>`;
    const left = btns.filter(b => b.id === 'double' || b.id === 'undo' || b.id === 'pass');
    const right = btns.filter(b => !left.includes(b));
    el.innerHTML = `<div class="side l">${left.map(btn).join('')}</div>${mid}<div class="side r">${right.map(btn).join('')}</div>`;
    bar.shown = new Set(btns.map(b => b.id));
    el.hidden = false;
    el.onclick = (e) => { const x = e.target.closest('[data-b]'); if (x) Game.button(x.dataset.b); };
  }
  // Back from Review with a finished game still waiting: bring its card (Next game / Rematch) back
  function afterReview(match) {
    const M = Game.M;
    if (!M || match !== M || Game.phase !== 'over' || $('#scrim .card')) return;
    const g = M.games[M.games.length - 1];
    if (g && g.result) gameOver(g, M, true);
  }
  return { init, toast, update, showSetup, showHome, hideHome, newMatchCard, closeCard, renderBar, placeMenu, afterReview, banner, hideBanner, openCard, chipFor, relayout: () => relayout() };
})();
