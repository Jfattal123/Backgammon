/* ===================== ENGINE CLIENT ===================== */
// One engine copy per background thread. `Engine` does analysis in the background;
// `Play` is a small pool that the bot's thinking (and tutor checks) use, so the bot never
// waits behind analysis and its move search is spread across the processor's cores.
function makeEngineWorker(cacheBits) {
  let worker, seq = 0, readyRes, readyRej, info = null, busy = 0;
  const pend = new Map();
  const ready = new Promise((res, rej) => { readyRes = res; readyRej = rej; });
  try {
    if (window.GNUBG_WORKER_SRC) {
      if (!makeEngineWorker.url) makeEngineWorker.url = URL.createObjectURL(new Blob([window.GNUBG_WORKER_SRC], { type: 'text/javascript' }));
      worker = new Worker(makeEngineWorker.url);
    } else worker = new Worker('engine-worker.js');
  } catch (e) { readyRej(e); }
  if (worker) {
    worker.onmessage = (ev) => {
      const d = ev.data;
      if (d.type === 'ready') { info = d; if (cacheBits) worker.postMessage({ id: 0, fn: 'setCache', args: [cacheBits] }); readyRes(d); return; }
      if (d.type === 'error') { readyRej(new Error(d.msg)); return; }
      const p = pend.get(d.id); if (!p) return;
      pend.delete(d.id); busy--;
      d.ok ? p.res(d.r) : p.rej(new Error(d.msg));
    };
    worker.onerror = (e) => readyRej(new Error(e.message || 'Engine failed to load'));
  }
  ready.catch(() => { });
  function call(fn, ...args) {
    busy++;
    return ready.then(() => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); worker.postMessage({ id, fn, args }); }), (e) => { busy--; throw e; });
  }
  return { ready, call, get info() { return info; }, get busy() { return busy; } };
}
const Engine = makeEngineWorker(0);

const Play = (() => {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 8;
  let n = Math.max(1, Math.min(4, cores - 1));
  if (mem <= 2) n = Math.min(n, 1); else if (mem <= 4) n = Math.min(n, 2);
  try { const f = +new URLSearchParams(location.search).get('pool'); if (f >= 1 && f <= 6) n = f; } catch (e) { } // testing override
  const workers = [];
  // start the pool once the main engine is up, so first load isn't slowed down
  const started = Engine.ready.then(() => { for (let i = 0; i < n; i++) workers.push(makeEngineWorker(17)); }).catch(() => { });
  function readyWorkers() { return workers.filter(w => w.info); }
  function pick() {
    const r = readyWorkers();
    if (!r.length) return Engine;
    return r.reduce((a, b) => (b.busy < a.busy ? b : a));
  }
  const call = (fn, ...args) => pick().call(fn, ...args);

  // gnubg's preset searches: plies and move filters [accept, extra, threshold] per ply
  const N8 = [0, 8, 0.16], L16 = [0, 16, 0.32], SKIP = [-1, 0, 0], L4 = [0, 4, 0.08];
  const SEARCH = { 4: { plies: 0, f: [] }, 5: { plies: 2, f: [N8, SKIP] }, 6: { plies: 2, f: [L16, SKIP] }, 7: { plies: 3, f: [L16, SKIP, L4] } };
  const byScore = (a, b) => (b.eq - a.eq) || ((b.eq2 || 0) - (a.eq2 || 0));

  // score `list` at `plies`, split across the ready engines
  async function scoreSplit(opp, me, list, plies, ctx, level) {
    const ws = readyWorkers();
    const pool = ws.length ? ws : [Engine];
    const chunks = pool.map(() => []);
    list.forEach((m, i) => chunks[i % pool.length].push(m));
    const res = await Promise.all(chunks.map((c, i) => c.length ? pool[i].call('scoreList', opp, me, c.map(m => padMove(m.move)), plies, ctx, level) : []));
    chunks.forEach((c, i) => c.forEach((m, j) => { const r = res[i][j]; m.eq = r.eq; m.eq2 = r.eq2; m.probs = r.probs; m.ply = plies; }));
  }
  const padMove = (mv) => { const a = mv.slice(0, 8); while (a.length < 8) a.push(-1); return a; };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // The bot's (or tutor's) move search: the same steps as gnubg's own, with each deep step shared out.
  async function moves(opp, me, d0, d1, ctx, level, played) {
    await started;
    const S = SEARCH[level];
    if (!S || readyWorkers().length < 2) return pick().call('moves', opp, me, d0, d1, ctx, level, played);
    const base = await pick().call('moves', opp, me, d0, d1, ctx, 4, played); // every move, scored at 0-ply
    const all = base.moves.map(m => ({ ...m, eq2: m.probs[5] }));
    let playedIdx = base.played;
    const playedMove = playedIdx >= 0 ? all[playedIdx] : null;
    if (!all.length) return { moves: [], played: -1, total: 0 };
    let cand = all.length, maxPly = 0;
    let finished = false;
    for (let iPly = 0; iPly < S.plies; iPly++) {
      const f = S.f[iPly] || [0, 0, 0];
      if (f[0] < 0) continue;
      if (iPly > 0) await scoreSplit(opp, me, all.slice(0, cand), iPly, ctx, level);
      const head = all.slice(0, cand).sort(byScore);
      all.splice(0, cand, ...head);
      const k = cand;
      cand = Math.min(f[0], cand);
      const limit = Math.min(k, cand + f[1]);
      for (; cand < limit; cand++) if (all[cand].eq < all[0].eq - f[2]) break;
      maxPly = iPly;
      if (cand === 1 && f[0] !== 1) { finished = true; break; }
    }
    if (!finished) {
      await scoreSplit(opp, me, all.slice(0, cand), S.plies, ctx, level);
      const head = all.slice(0, cand).sort(byScore);
      all.splice(0, cand, ...head);
      maxPly = S.plies;
    }
    // analysis: make sure the played move and the best move are judged at full depth
    if (playedMove) {
      const need = [];
      if (playedMove.ply < S.plies && !same(playedMove.move, all[0].move)) need.push(playedMove);
      if (need.length && all[0].ply < S.plies) need.push(all[0]);
      if (need.length) await scoreSplit(opp, me, need, S.plies, ctx, level);
    }
    const out = all.map(m => ({ move: m.move, eq: m.eq, probs: m.probs, ply: m.ply }));
    const pi = playedMove ? all.indexOf(playedMove) : -1;
    return { moves: out, played: pi, total: base.total };
  }
  // score a few given moves at full depth for `level` (the tutor uses this to finish a search started early)
  async function score(opp, me, list, ctx, level) {
    await started;
    const S = SEARCH[level], plies = S ? S.plies : 0;
    const items = list.map(m => ({ move: m.move }));
    await scoreSplit(opp, me, items, plies, ctx, level);
    return items;
  }
  const depth = (level) => (SEARCH[level] ? SEARCH[level].plies : 0);
  return { call, moves, score, depth, get size() { return readyWorkers().length; } };
})();
/* ===================== HELPERS ===================== */
const LEVELS = [
  { v: 4, name: 'Expert', note: '0-ply, instant' },
  { v: 5, name: 'World Class', note: '2-ply, fastest strong level' },
  { v: 6, name: 'Supremo', note: '2-ply, wider search' },
  { v: 7, name: 'Grandmaster', note: '3-ply, strongest' }
];
const aLevel = () => Math.max(5, (typeof Game !== 'undefined' && Game.M && Game.M.level) || Settings.level || 5);
const SKILL = { doubtful: 0.04, error: 0.08, blunder: 0.16 };
function band(loss) {
  if (loss == null) return null;
  if (loss >= SKILL.blunder) return 'blunder';
  if (loss >= SKILL.error) return 'error';
  if (loss >= SKILL.doubtful) return 'doubtful';
  return 'good';
}
// how picky the tutor is: it steps in when a decision costs at least `min` (equity)
const TUTOR_LEVELS = [
  { v: 'any', name: 'Every slip', note: 'anything not best', min: 0.001 },
  { v: 'doubtful', name: 'Doubtful and worse', note: 'loses 0.04+', min: 0.04 },
  { v: 'error', name: 'Errors and blunders', note: 'loses 0.08+', min: 0.08 },
  { v: 'blunder', name: 'Blunders only', note: 'loses 0.16+', min: 0.16 }
];
const tutorLevel = (v) => TUTOR_LEVELS.find(t => t.v === v) || TUTOR_LEVELS[0];
const BAND_LABEL = { good: 'Good', best: 'Best', doubtful: 'Doubtful', error: 'Error', blunder: 'Blunder' };
function prLabel(pr) {
  if (pr == null || isNaN(pr)) return '';
  const t = [[2.5, 'Supernatural'], [5, 'World Class'], [7.5, 'Expert'], [12.5, 'Advanced'], [17.5, 'Intermediate'], [22.5, 'Casual'], [30, 'Beginner'], [35, 'Distracted'], [1e9, 'Awful']];
  for (const [x, n] of t) if (pr < x) return n;
}
// How the dice treated someone, from their average luck per roll (equity gained or lost against an
// average roll). Same cut-offs gnubg uses for its luck rating.
function luckLabel(perMove) {
  if (perMove > 0.06) return 'Very lucky';
  if (perMove > 0.03) return 'Lucky';
  if (perMove < -0.06) return 'Very unlucky';
  if (perMove < -0.03) return 'Unlucky';
  return 'Average dice';
}
function luckTag(st) {
  if (!st || !st.luckN) return '';
  const p = st.luckPer, cls = p > 0.03 ? 'up' : p < -0.03 ? 'down' : 'flat';
  return `<span class="lk ${cls}">${luckLabel(p)}</span>`;
}
function rollDie() {
  const a = new Uint8Array(1);
  while (true) { crypto.getRandomValues(a); if (a[0] < 252) return 1 + (a[0] % 6); }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmtEq = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(3);
const fmtLoss = (x) => x > 0.0005 ? '−' + x.toFixed(3) : '0.000';
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ===================== SOUND ===================== */
// Everything is synthesised (no audio files): checkers are a bright tick over a short hollow knock, like wood on wood.
const Sound = (() => {
  let ctx = null, on = true, out = null, nbuf = null;
  function ac() {
    if (!ctx) {
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        out = ctx.createDynamicsCompressor(); out.threshold.value = -16; out.ratio.value = 5; out.attack.value = .002; out.release.value = .12;
        out.connect(ctx.destination);
        nbuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { ctx = null; }
    }
    return ctx;
  }
  const jit = (v, a = .07) => v * (1 + (Math.random() * 2 - 1) * a);
  function tone(f, d, o = {}) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + (o.when || 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol || .08, t + (o.attack || .004)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g); g.connect(out); osc.start(t); osc.stop(t + d + .03);
  }
  // a short burst of filtered noise
  function click(d, o = {}) {
    const c = ac(); if (!c) return;
    const t = c.currentTime + (o.when || 0), src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    src.buffer = nbuf; f.type = o.type || 'bandpass'; f.frequency.value = o.f || 1800; f.Q.value = o.q || 1;
    g.gain.setValueAtTime(o.vol || .06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * .9, d + .02);
  }
  function clack(vol = 1, when = 0, pitch = 1) {
    click(.02, { vol: .2 * vol, when, f: jit(2700 * pitch), q: .8 });
    click(.055, { vol: .13 * vol, when, f: jit(840 * pitch), q: 2.4 });
    tone(jit(215 * pitch), .075, { vol: .11 * vol, when, to: 118 * pitch });
  }
  const bell = (f, when, vol = .06, d = .55) => { tone(f, d, { type: 'triangle', vol, when, attack: .008 }); tone(f * 2, d * .6, { vol: vol * .35, when, attack: .008 }); };
  const SOUNDS = {
    place: () => clack(1),
    pick: () => click(.012, { vol: .05, f: 3400, q: .7 }),
    hit: () => { clack(1.3, 0, .78); clack(.75, .06, 1.12); },
    off: () => { clack(.7, 0, 1.32); tone(1320, .16, { vol: .018, when: .015 }); },
    dice: () => { let t = 0; for (let i = 0; i < 6; i++) { click(.018, { vol: .1 + Math.random() * .06, when: t, f: jit(3300, .25), q: 1.4 }); t += .035 + Math.random() * .04; } clack(.55, t + .02, 1.7); clack(.5, t + .07, 1.9); },
    deal: () => { for (let i = 0; i < 9; i++) clack(.42 + Math.random() * .2, i * .05 + Math.random() * .02, 1.05 + Math.random() * .3); },
    cube: () => { clack(1, 0, .6); tone(330, .16, { type: 'triangle', vol: .03, when: .01 }); },
    win: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * .085)),
    matchwin: () => { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => bell(f, i * .095, .06, .7)); [523.25, 783.99, 1046.5, 1568].forEach(f => bell(f, .62, .045, 1.2)); },
    lose: () => { tone(392, .4, { type: 'triangle', vol: .05, attack: .01 }); tone(311.1, .6, { type: 'triangle', vol: .05, when: .2, attack: .01 }); },
    turn: () => bell(880, 0, .03, .3)
  };
  // a matching tap on phones that support it (your own moves, hits and wins only)
  const BUZZ = { place: 8, off: 10, hit: [14, 40, 22], win: [18, 50, 18, 50, 40], matchwin: [20, 50, 20, 50, 20, 50, 70], cube: 12 };
  function buzz(kind, p) {
    if (!BUZZ[kind] || (p === 1 && kind !== 'hit') || typeof Settings === 'undefined' || Settings.haptics === false) return;
    try { if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(BUZZ[kind]); } catch (e) { }
  }
  function play(kind, p) {
    buzz(kind, p);
    if (!on || !SOUNDS[kind]) return;
    try { SOUNDS[kind](); } catch (e) { }
  }
  return { play, set on(v) { on = v; if (v) ac(); }, get on() { return on; }, unlock() { const c = ac(); if (c && c.state === 'suspended') c.resume(); } };
})();

/* ===================== STORAGE ===================== */
const Store = {
  get(k, d) { try { const v = localStorage.getItem('prime.v1.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { return this.setRaw(k, JSON.stringify(v)); },
  setRaw(k, text) { try { localStorage.setItem('prime.v1.' + k, text); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem('prime.v1.' + k); } catch (e) { } }
};

const DEFAULT_SETTINGS = { level: 7, diceHighFirst: true, tutorLevel: 'any', speed: 'normal', diceAnim: true, autoForced: true, autoRoll: true, flip: false, pips: true, sound: true, haptics: true, humanLight: true };
let Settings = Object.assign({}, DEFAULT_SETTINGS, Store.get('settings', {}));
if (!Settings.v2) { Settings.level = 7; Settings.v2 = true; Store.set('settings', Settings); } // Grandmaster is now the default
if (!Settings.tutorLevel) { Settings.tutorLevel = Settings.tutorAny === false ? 'doubtful' : 'any'; Store.set('settings', Settings); } // was a yes/no switch
Settings.flip = false; // always: you move from top right round to bottom right
const SPEEDS = { fast: .6, normal: 1, slow: 1.5 };
const DICE_MS = 460;   // a throw at normal speed

/* ===================== GAME CONTROLLER ===================== */
const Game = (() => {
  let M = null;        // match
  let board = null;    // board view
  let busy = false;    // animation lock
  let turnInfo = null; // rules info for human's current roll
  let partial = [];    // human submoves this turn [{from,to,die,hit,snap}]
  let rem = [];        // remaining dice values
  let order = [0, 1];  // display order of dice indices
  let phase = 'idle';  // idle | opening | preroll | moving | cubeOffer | botTurn | tutor | over
  let pendingCube = null; // promise for human cube analysis
  let lastBotIds = [];
  let resignOffered = 0;
  let pendingRecord = null; // move record in progress (tutor first attempt)
  let tutorPre = null;       // {rec, lvl, res: Promise} the tutor's search, started when the dice were rolled
  // Every new match, game, resume or game end bumps the epoch. Long-running turn flows (bot thinking,
  // waiting for a friend, animations) note the epoch when they start and stop if it has moved on, so a
  // flow from a finished or abandoned game can never touch the current one.
  let epoch = 0;
  let resignWanted = false; // a resignation offer is waiting for the dice to land: don't auto-play this turn
  const stale = (ep) => ep !== epoch;
  // clear everything belonging to a turn in progress (new game, new match, resume)
  function resetTurnState() {
    busy = false; turnInfo = null; partial = []; rem = []; pendingRecord = null; pendingCube = null;
    if (ui._cubeResolve) ui._cubeResolve = null;
    ui.clearTransient && ui.clearTransient();
  }
  const ui = {}; // hooks set by UI layer

  const cur = () => M && M.cur;
  const friend = () => !!(M && M.opp === 'friend');
  const oppName = () => friend() ? (M.oppName = Net.oppName) : 'Bot';
  const game = () => M && M.games[M.games.length - 1];

  function ctxFor(p) {
    if (M.mode === 'drill') return { ...M.drillCtx };
    const c = cur(), g = game();
    return {
      matchTo: M.matchTo, sMe: M.score[p], sOpp: M.score[1 - p],
      cube: c.cube.value, owner: c.cube.owner === -1 ? -1 : (c.cube.owner === p ? 1 : 0),
      crawford: !!g.crawford, jacoby: !!(M.matchTo === 0 && M.jacoby && M.cubeOn), cubeful: !!M.cubeOn
    };
  }
  const sides = (p) => { const b = cur().b; return { me: b[p], opp: b[1 - p] }; };
  function canDouble(p) {
    if (!M.cubeOn) return false;
    const c = cur(), g = game();
    if (g.crawford) return false;
    if (c.cube.owner !== -1 && c.cube.owner !== p) return false;
    if (M.matchTo && M.score[p] + c.cube.value >= M.matchTo) return false; // dead cube for doubler
    return true;
  }

  function save() {
    if (!M || M.mode === 'drill') return;
    try {
      M.savedAt = Date.now();
      // while your friend's moves are being shown live, the saved board stays at the start of their turn
      // (and likewise at the start of your own turn if you're part-way through a move)
      const c = M.cur, base = liveBase || (partial.length ? partial[0].snap : null), keep = c && base ? c.b : null;
      if (keep) c.b = base;
      lastSave = JSON.stringify(M);
      if (keep) c.b = keep;
      Store.setRaw('current', lastSave);
    } catch (e) { }
  }
  // The last save is always a point the game can restart from. Analysis that finishes later is added to that
  // save, rather than saving whatever the board happens to look like mid-turn.
  let lastSave = null;
  function savedCopy() { try { const m = lastSave && JSON.parse(lastSave); return m && M && m.id === M.id ? m : null; } catch (e) { return null; } }
  function saveAnalysis() {
    if (!M || M.over || M.mode === 'drill') return;
    const m = savedCopy(); if (!m) return;
    m.games.forEach((g, i) => g.recs.forEach((r, j) => {
      const x = M.games[i] && M.games[i].recs[j]; if (!x || x.k !== r.k || x.p !== r.p) return;
      for (const k of ['an', 'alv', 'luck', 'mwcK', 'loss', 'counted']) if (x[k] !== undefined) r[k] = x[k];
    }));
    lastSave = JSON.stringify(m);
    Store.setRaw('current', lastSave);
  }

  /* ---------- analysis ---------- */
  const ANALYSIS_MAX_CANDS = 8;
  function compactMoves(res, playedIdx) {
    const keep = res.moves.slice(0, ANALYSIS_MAX_CANDS).map((m, i) => ({ ...m, i }));
    if (playedIdx >= ANALYSIS_MAX_CANDS && res.moves[playedIdx]) keep.push({ ...res.moves[playedIdx], i: playedIdx });
    return keep.map(m => ({ m: m.move, eq: +m.eq.toFixed(5), pr: m.probs.map(x => +x.toFixed(4)), ply: m.ply, i: m.i }));
  }
  // fg = someone is waiting for this (tutor): use the play pool; otherwise background engine
  async function analyseMove(rec, precomputed, fg, lvl = aLevel()) {
    const me = rec.b[rec.p], opp = rec.b[1 - rec.p];
    try {
      if (rec.forcedNone) { rec.an = { cands: [], played: -1, loss: 0, total: 0 }; }
      else {
        const played = R.toGnubg(rec.subs);
        const res = precomputed || (fg ? await Play.moves(opp, me, rec.dice[0], rec.dice[1], rec.ctx, lvl, played)
          : await Engine.call('moves', opp, me, rec.dice[0], rec.dice[1], rec.ctx, lvl, played));
        let pi = precomputed ? (precomputed.played >= 0 ? precomputed.played : 0) : res.played;
        if (pi < 0) pi = 0;
        // best = highest eq among full-ply moves
        let best = res.moves[0];
        for (const m of res.moves) if (m.ply >= best.ply && m.eq > best.eq) best = m;
        const loss = Math.max(0, best.eq - res.moves[pi].eq);
        rec.an = { cands: compactMoves(res, pi), played: pi, loss: +loss.toFixed(5), total: res.total };
        rec.alv = lvl;
      }
      if (rec.luck == null) {
        const L = await Engine.call('luck', opp, me, rec.dice[0], rec.dice[1], rec.ctx);
        rec.luck = +L.luck.toFixed(5);
        if (rec.ctx.matchTo) {
          const hi = await Engine.call('eq2mwc', 1, rec.ctx), lo = await Engine.call('eq2mwc', -1, rec.ctx);
          rec.mwcK = +((hi - lo) / 2).toFixed(5);
        }
      }
    } catch (e) { console.warn('analysis failed', e); }
    return rec;
  }
  function cubeLoss(rec) {
    const a = rec.an; if (!a) return null;
    if (rec.k === 'cube') {
      const dbl = Math.min(a.dt, a.dp);
      const opt = Math.max(a.nd, dbl);
      const got = rec.action === 'double' ? dbl : a.nd;
      return Math.max(0, opt - got);
    } else { // take decision, a is from doubler perspective
      const best = Math.min(a.dt, a.dp);
      const got = rec.action === 'take' ? a.dt : a.dp;
      return Math.max(0, got - best);
    }
  }
  async function analyseCube(rec, pre) {
    try {
      const a = pre || await Engine.call('cube', rec.b[1 - rec.doubler], rec.b[rec.doubler], rec.ctx, aLevel());
      rec.an = { nd: +a.nd.toFixed(5), dt: +a.dt.toFixed(5), dp: +a.dp.toFixed(5), optimal: +a.optimal.toFixed(5), cd: a.cd, close: a.close, pr: a.probs.map(x => +x.toFixed(4)) };
      rec.loss = +cubeLoss(rec).toFixed(5);
      rec.counted = rec.k === 'take' || rec.action === 'double' || rec.an.close || rec.loss > 0.0005;
    } catch (e) { console.warn('cube analysis failed', e); }
    return rec;
  }
  // engine 'cube' wants (opp, me) for the doubler on roll
  function cubeCall(doubler, ctx, fg) {
    const b = cur().b;
    return (fg ? Play : Engine).call('cube', b[1 - doubler], b[doubler], ctx, aLevel());
  }
  // (analysis level follows the bot's level, so the bot's own cube decisions use it too)
  async function ensureAnalysis(rec, lvl = aLevel()) {
    if (rec.k === 'move' && (!rec.an || rec.luck == null)) await analyseMove(rec, null, false, lvl);
    else if ((rec.k === 'cube' || rec.k === 'take') && !rec.an) {
      const a = await Engine.call('cube', rec.b[1 - rec.doubler], rec.b[rec.doubler], rec.ctx, lvl);
      await analyseCube(rec, a);
    }
    return rec;
  }

  /* ---------- match lifecycle ---------- */
  function newMatch(opts) {
    epoch++;
    ui.hideHome && ui.hideHome();
    if (drill) { const d = drill; drill = null; d.done(null); }
    M = {
      id: 'm' + Date.now().toString(36), created: Date.now(), mode: opts.mode, matchTo: opts.matchTo, cubeOn: opts.cubeOn,
      jacoby: opts.jacoby, level: opts.level, tutorLevel: opts.tutorLevel || Settings.tutorLevel, score: [0, 0], crawfordUsed: false, games: [], cur: null, over: false, winner: null,
      opp: opts.opp || 'bot', net: opts.net || null, oppName: opts.oppName || ''
    };
    if (friend()) { M.mode = 'normal'; Net.setHooks(netHooks()); }
    startGame();
  }
  function startGame() {
    epoch++;
    resetTurnState();
    const g = { no: M.games.length + 1, startScore: M.score.slice(), crawford: false, recs: [], result: null, t0: Date.now() };
    if (M.matchTo && M.cubeOn && !M.crawfordUsed && (M.score[0] === M.matchTo - 1 || M.score[1] === M.matchTo - 1)) { g.crawford = true; M.crawfordUsed = true; }
    M.games.push(g);
    M.cur = { b: [R.startSide(), R.startSide()], turn: -1, cube: { value: 1, owner: -1 }, dice: null, opening: true };
    resignOffered = 0;
    lastBotIds = [];
    render(true);
    dealMs = board.dealIn() || 0;
    save();
    ui.update && ui.update();
    openingRoll();
  }

  function render(full) {
    const c = cur();
    board.setSpeed(SPEEDS[Settings.speed] || 1);
    board.rebuild(c.b, { flip: Settings.flip, humanLight: Settings.humanLight, pips: Settings.pips, ...boardLayout() });
    board.drawCube({ on: M.cubeOn && !game().crawford, value: c.cube.value, owner: c.cube.owner });
    board.drawDice(null);
    board.drawButtons([]);
    board.drawStatus(0, ''); board.drawStatus(1, '');
    board.drawArrows('');
  }

  let dealMs = 0;   // how long the checkers take to be dealt onto the board
  async function openingRoll() {
    if (friend()) return friendOpening();
    const ep = epoch;
    phase = 'opening';
    busy = true;
    if (dealMs) { const w = dealMs * 0.85; dealMs = 0; await sleep(w); if (stale(ep)) { busy = false; return; } }
    let a, b;
    do {
      a = rollDie(); b = rollDie();
      await board.rollDice({ single: [[0, a], [1, b]] }, Settings.diceAnim ? DICE_MS : 0);
      if (a === b) { ui.toast && ui.toast(`Both rolled ${a}. Rolling again`); await sleep(650); }
      if (stale(ep)) { busy = false; return; }
    } while (a === b);
    await sleep(420);
    if (stale(ep)) { busy = false; return; }
    const p = a > b ? 0 : 1;
    const dice = p === 0 ? [a, b] : [b, a];
    cur().opening = false;
    busy = false;
    if (p === 0) await humanRolled(dice, true);
    else await botPlay(dice, true);
  }

  // Roll sits alone in the middle of your half; Double lives on the cube (and, in the
  // portrait button bar, at the far end away from Roll).
  function prerollButtons(dbl) {
    const b = [{ id: 'roll', label: 'Roll', kind: 'primary', side: 0, slot: 'center', w: 120, aria: 'Roll the dice' }];
    if (dbl) b.push({ id: 'double', label: 'Double', kind: 'accent', htmlOnly: true, aria: 'Offer a double' });
    return b;
  }
  function drawCubeNow(canDbl, animate) {
    const c = cur();
    board.drawCube({ on: M.cubeOn && !game().crawford, value: c.cube.value, owner: c.cube.owner, canDouble: !!canDbl }, animate);
  }
  /* ---------- human turn ---------- */
  async function humanPreRoll() {
    phase = 'preroll';
    const c = cur();
    c.turn = 0; c.dice = null;
    board.drawDice(null);
    save();
    ui.update && ui.update();
    const dbl = canDouble(0);
    pendingCube = dbl ? cubeCall(0, ctxFor(0), M.mode === 'tutor' || !friend()) : null;
    if (!dbl && Settings.autoRoll) { await sleep(120); return doRoll(); }
    board.drawButtons(prerollButtons(dbl));
    if (dbl) drawCubeNow(true);
  }

  async function doRoll(skipCubeRecord) {
    if (!skipCubeRecord && phase !== 'preroll') return;
    phase = 'rolling';
    board.drawButtons([]);
    drawCubeNow(false);
    if (canDouble(0) && !skipCubeRecord) {
      // record the "no double" decision
      const rec = { k: 'cube', p: 0, doubler: 0, action: 'nodouble', b: clone(cur().b), ctx: ctxFor(0) };
      game().recs.push(rec);
      if (M.mode === 'tutor') {
        const ep = epoch;
        const a = await pendingCube;
        await analyseCube(rec, a);
        if (stale(ep)) return;
        if (rec.loss != null && tutorFlag(rec.loss)) {
          phase = 'tutor';
          const choice = await ui.tutorCube(rec, 'nodouble');
          if (stale(ep)) return;
          phase = 'rolling';
          if (choice === 'switch') { rec.tutorSwitched = true; return doDouble(true); }
        }
      } else if (pendingCube) pendingCube.then(a => analyseCube(rec, a)).catch(() => { });
    }
    const d = [rollDie(), rollDie()];
    if (friend()) { const c = cur(); c.turn = 0; c.dice = d; save(); Net.send({ t: 'roll', d }); }
    await humanRolled(d, false);
  }

  async function humanRolled(dice, opening) {
    phase = 'moving';
    const c = cur();
    c.turn = 0; c.dice = dice;
    // the larger die always comes first; tapping the dice swaps them for this roll only
    order = dice[0] >= dice[1] ? [0, 1] : [1, 0];
    partial = []; rem = R.diceList(dice[0], dice[1]); pendingTaps = [];
    save();   // the roll counts from the moment it's rolled
    const { me, opp } = sides(0);
    turnInfo = R.turnInfo(me, opp, dice[0], dice[1]);
    pendingRecord = { k: 'move', p: 0, dice: dice.slice(), b: clone(c.b), ctx: ctxFor(0), subs: [] };
    // tutor: start working out the best move now (while the dice tumble and you think),
    // so checking your move is instant once you've played it
    tutorPre = null;
    if ((M.mode === 'tutor' || M.mode === 'drill') && turnInfo.finals.size > 1) {
      const rec = pendingRecord, lvl = aLevel();
      tutorPre = { rec, lvl, res: Play.moves(opp, me, dice[0], dice[1], rec.ctx, lvl) };
      tutorPre.res.catch(() => { });
    }
    if (turnInfo.maxTotal === 0) {
      phase = 'auto';
      pendingRecord.forcedNone = true;
      // shut out completely (no roll at all could move): skip straight on.
      // Otherwise show the roll so it is clear what was rolled, then pass the turn.
      if (!opening && !shutOut(me, opp)) {
        const ep = epoch;
        busy = true;
        await board.rollDice(diceView(dice), Settings.diceAnim ? DICE_MS : 0);
        ui.toast && ui.toast('No legal move with ' + dice.join('-'));
        await sleep(1100);
        busy = false;
        if (stale(ep)) return;
      }
      return commitHuman(true);
    }
    const ep = epoch;
    if (!opening) { busy = true; await board.rollDice(diceView(dice), Settings.diceAnim ? DICE_MS : 0); busy = false; if (stale(ep)) return; }
    else board.drawDice(diceView(dice));
    if (pendingRecord) pendingRecord.tStart = Date.now();   // thinking time: from when you can move to Done
    save();
    ui.update && ui.update();
    if (turnInfo.finals.size === 1 && Settings.autoForced && !resignWanted) {
      const seq = [...turnInfo.finals.values()][0];
      phase = 'auto';
      await sleep(250);
      if (stale(ep)) return;
      busy = true;
      for (const s of seq) { await playStep(s.from, s.die, true); if (stale(ep)) { busy = false; return; } }
      busy = false;
      await sleep(200);
      if (stale(ep)) return;
      return commitHuman(true);
    }
    board.setInteractive(true);
    drawMoveButtons();
  }

  // Dice that can't be used this turn whatever is played (only one of two, or three of a double's four):
  // they're dimmed straight away. Doubles: the unusable quarters are the last ones, moves fill from the first.
  function deadMask(ti, dice) {
    if (dice[0] === dice[1]) { const dead = 4 - ti.maxTotal; return [0, 1, 2, 3].map(i => i >= 4 - dead); }
    if (ti.maxTotal >= 2) return [false, false];
    if (ti.maxTotal === 0) return [true, true];
    let die = ti.forceDie;
    if (!die) { const f = ti.finals.values().next().value; die = f && f[0] && f[0].die; }
    return die ? dice.map(v => v !== die) : [false, false];
  }
  function diceView(dice) {
    const vals = dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice();
    return { p: 0, vals, used: vals.map(() => false), order: order.slice() };
  }
  function usedFlags(vals) {
    if (!rem) return vals.map(() => false);
    const c = cur(), dead = turnInfo && c.dice ? deadMask(turnInfo, c.dice) : null;
    if (vals.length === 4) { const n = 4 - rem.length; return vals.map((_, i) => i < n || !!(dead && dead[i])); }
    const r = rem.slice();
    return vals.map((v, k) => { if (dead && dead[k]) return true; const i = r.indexOf(v); if (i >= 0) { r.splice(i, 1); return false; } return true; });
  }
  function drawMoveButtons() {
    const c = cur();
    if (!c.dice) return;
    board.drawDice({ p: 0, vals: c.dice[0] === c.dice[1] ? [c.dice[0], c.dice[0], c.dice[0], c.dice[0]] : c.dice.slice(), used: usedFlags(c.dice[0] === c.dice[1] ? [c.dice[0], c.dice[0], c.dice[0], c.dice[0]] : c.dice), order: order.slice() });
    const btns = [];
    if (partial.length) btns.push({ id: 'undo', label: 'Undo', kind: 'ghost', side: 0, slot: 'farleft', w: 100, aria: 'Undo last checker move' });
    if (turnInfo && partial.length === turnInfo.maxTotal) {
      btns.push({ id: 'done', label: 'Done', kind: 'accent', side: 0, slot: 'farright', w: 100, aria: 'Confirm move' });
      // tutor: your move is complete, so judge it now rather than when you press Done
      const pre = tutorPre;
      if (pre && pendingRecord && pre.rec === pendingRecord && !pendingRecord.tutorDone) {
        const subs = partial.map(x => ({ from: x.from, to: x.to, die: x.die, hit: x.hit })), key = subsKey(subs);
        if (!pre.judged || pre.judged.key !== key) {
          pre.judged = { key, p: pre.res.then(res => judgePlayed(pre.rec, subs, res, pre.lvl)) };
          pre.judged.p.catch(() => { });
        }
      }
    }
    board.drawButtons(btns);
    ui.update && ui.update();
  }

  function preferredDice() {
    const c = cur();
    if (c.dice[0] === c.dice[1]) return [c.dice[0]];
    return order.map(i => c.dice[i]);
  }
  function canPick(from) {
    if (phase !== 'moving' || busy || !turnInfo) return false;
    const { me, opp } = sides(0);
    if (!me[from]) return false;
    for (const d of new Set(rem)) if (R.stepLegal(turnInfo, me, opp, rem, partial.length, from, d)) return true;
    return false;
  }
  function dests(from) {
    if (!turnInfo) return new Map();
    const { me, opp } = sides(0);
    return R.destinations(turnInfo, me, opp, rem, partial.length, from, preferredDice());
  }
  async function tap(from) {
    if (phase !== 'moving' || busy || !turnInfo) return;
    const played = await tapPlay(from);
    if (!played) flushTap();
  }
  async function tapPlay(from) {
    const { me, opp } = sides(0);
    // bearing off: prefer the smallest die that takes the checker off
    const offDice = [...new Set(rem)].sort((a, b) => a - b).filter(d => R.subDest(me, opp, from, d) === -1 && R.stepLegal(turnInfo, me, opp, rem, partial.length, from, d));
    if (offDice.length > 1) { busy = true; await playStep(from, offDice[0]); busy = false; afterStep(); flushTap(); return true; }
    for (const d of preferredDice().concat(rem)) {
      if (!rem.includes(d)) continue;
      if (R.stepLegal(turnInfo, me, opp, rem, partial.length, from, d)) { busy = true; await playStep(from, d); busy = false; afterStep(); flushTap(); return true; }
    }
    return false;
  }
  async function drop(from, dest) {
    if (phase !== 'moving' || busy || !turnInfo) return;
    const path = dests(from).get(dest);
    if (!path) return;
    busy = true;
    for (const st of path) await playStep(st.from, st.d, false, path.length > 1 ? 170 : 200);
    busy = false;
    afterStep();
    flushTap();
  }
  // friend games: the checker moves you've made so far this turn, so your friend sees them as you make them.
  // k = how many actions you've sent, which is exactly how many they have applied while waiting for this move.
  function shareLive() {
    if (!friend() || !Net.state || phase !== 'moving') return;
    Net.live({ k: Net.state.out.length, m: R.toGnubg(partial).slice(0, partial.length * 2) });
  }
  // a checker tapped while the previous one is still sliding: play it as soon as that finishes
  let pendingTaps = [];
  function queueTap(from) {
    if (phase !== 'moving' || !busy || !turnInfo || pendingTaps.length >= 4) return false;
    pendingTaps.push(from);
    return true;
  }
  function flushTap() {
    if (!pendingTaps.length || phase !== 'moving' || busy) return;
    tap(pendingTaps.shift());   // tap() flushes the next one when its checker has landed
  }
  async function playStep(from, d, auto, dur) {
    const c = cur();
    const snap = clone(c.b);
    const s = R.applySub(c.b[0], c.b[1], from, d);
    partial.push({ ...s, snap });
    rem = R.removeOne(rem, d);
    shareLive();
    board.setMarked([]);
    await board.moveChecker(0, from, s.to, s.hit, { dur });
    if (auto) drawMoveButtons();
  }
  function afterStep() {
    drawMoveButtons();
    if (turnInfo && partial.length === turnInfo.maxTotal && rem.length >= 0) {
      // all usable dice played: nothing else to do; wait for Done (tap dice also confirms)
    }
  }
  async function undo() {
    if (phase !== 'moving' || busy || !partial.length) return;
    busy = true;
    const s = partial.pop();
    cur().b = s.snap;
    rem.push(s.die);
    shareLive();
    await board.unmoveChecker(0, s.from, s.to, s.hit);
    busy = false;
    drawMoveButtons();
    flushTap();
  }
  async function undoAll(fast) {
    busy = true;
    while (partial.length) {
      const s = partial.pop();
      cur().b = s.snap;
      rem.push(s.die);
      await board.unmoveChecker(0, s.from, s.to, s.hit);
    }
    busy = false;
  }
  function swapDice() {
    const c = cur();
    if (phase !== 'moving' || busy || !c.dice || c.dice[0] === c.dice[1]) return;
    if (partial.length) return;
    order = [order[1], order[0]];
    drawMoveButtons();
  }
  async function diceTap() {
    if (phase !== 'moving') return;
    if (turnInfo && partial.length === turnInfo.maxTotal) return confirmMove();
    swapDice();
  }

  async function confirmMove() {
    if (phase !== 'moving' || busy || !turnInfo) return;
    if (partial.length !== turnInfo.maxTotal) return;
    return commitHuman(false);
  }

  function tutorFlag(loss) { return loss >= tutorLevel((M && M.tutorLevel) || Settings.tutorLevel).min; }

  // Finish the tutor's early search for the move you actually played: find it in the list and make sure it
  // and the best move are judged at full depth, exactly as a search told the played move would do.
  const subsKey = (subs) => subs.map(x => x.from + '>' + x.to).join(' ');
  async function judgePlayed(rec, subs, res, lvl) {
    const me = rec.b[0], opp = rec.b[1];
    const k = (pairs) => { const x = R.simulatePairs(me, opp, pairs); return R.key(x.me, x.opp); };
    const want = k(R.toGnubg(subs));
    const moves = res.moves.map(m => ({ ...m }));
    const pi = moves.findIndex(m => k(m.move) === want);
    if (pi < 0) return null;   // shouldn't happen: fall back to a fresh search
    const full = Play.depth(lvl), need = [];
    if (pi !== 0 && moves[pi].ply < full) need.push(moves[pi]);
    if (need.length && moves[0].ply < full) need.push(moves[0]);
    if (need.length) {
      const sc = await Play.score(opp, me, need, rec.ctx, lvl);
      need.forEach((m, i) => { m.eq = sc[i].eq; m.probs = sc[i].probs; m.ply = full; });
    }
    return { moves, played: pi, total: res.total };
  }
  async function commitHuman(forced) {
    const ep = epoch;
    phase = 'committing';
    pendingTaps = [];
    board.setInteractive(false);
    board.drawButtons([]);
    const rec = pendingRecord;
    const subsNow = partial.map(s => ({ from: s.from, to: s.to, die: s.die, hit: s.hit }));
    if (!rec.tutorDone) {
      rec.subs = subsNow;   // the first attempt is what counts
      if (rec.tStart) rec.ms = Date.now() - rec.tStart;
    } else if (rec.retried && !rec.subs2) rec.subs2 = subsNow;   // tutor: what you played when you reassessed
    delete rec.tStart;
    if (M.mode === 'drill') return drillCommit(rec, ep);
    rec.forced = forced || (turnInfo && turnInfo.finals.size <= 1);
    if (M.mode === 'tutor' && !rec.forced && !rec.forcedNone && !rec.tutorDone) {
      phase = 'tutor';
      const pre = tutorPre && tutorPre.rec === rec && tutorPre.lvl === aLevel() ? tutorPre : null;
      tutorPre = null;
      const t = setTimeout(() => { if (!stale(ep)) board.drawStatus(0, 'Checking your move'); }, 150);
      let res = null;
      if (pre) {
        const key = subsKey(rec.subs);
        try { res = await (pre.judged && pre.judged.key === key ? pre.judged.p : judgePlayed(rec, rec.subs, await pre.res, pre.lvl)); } catch (e) { res = null; }
      }
      if (stale(ep)) { clearTimeout(t); return; }
      await analyseMove(rec, res, true);
      clearTimeout(t);
      board.drawStatus(0, '');
      if (stale(ep)) return;
      rec.tutorDone = true;
      if (rec.an && tutorFlag(rec.an.loss)) {
        rec.tutorStop = true;
        const choice = await ui.tutorMove(rec);
        board.drawArrows('');
        if (stale(ep)) return;
        if (choice === 'retry') {
          if (partial.length) await undoAll();
          rec.retried = true;
          phase = 'moving';
          board.setInteractive(true);
          drawMoveButtons();
          return; // stays pending; first attempt already analysed
        }
        if (choice === 'best') {
          if (partial.length) await undoAll();
          await playPairs(rec.an.cands[0].m);
          rec.playedBest = true;
        } else if (choice === 'keep' && !partial.length) {
          await playPairs(R.toGnubg(rec.subs).filter(x => x !== -1 || true).slice(0, rec.subs.length * 2));
        }
      }
    } else if (!rec.an) {
      analyseMove(rec); // background
    }
    game().recs.push(rec);
    if (friend()) Net.send({ t: 'move', m: rec.forcedNone ? [] : R.toGnubg(rec.subs).slice(0, rec.subs.length * 2) });
    pendingRecord = null;
    cur().dice = null;
    board.drawDice(null);
    turnInfo = null; partial = [];
    if (checkWin(0)) return;
    cur().turn = 1;   // it's their turn from here, also if the app is closed and reopened
    save();
    await sleep(120);
    if (stale(ep)) return;
    if (friend()) friendTurn(); else botTurn();
  }
  // play gnubg-style pairs for the human (used for tutor "best" / "keep")
  async function playPairs(pairs) {
    busy = true;
    const { subs } = R.simulatePairs(cur().b[0], cur().b[1], pairs);
    for (const s of subs) {
      const c = cur(), snap = clone(c.b);
      const die = s.to >= 0 ? s.from - s.to : bestDieFor(s.from);
      const r = R.applySub(c.b[0], c.b[1], s.from, die);
      partial.push({ ...r, snap }); rem = R.removeOne(rem, die);
      await board.moveChecker(0, s.from, r.to, r.hit);
    }
    busy = false;
  }
  // tutor: rewind to the start of the turn and show your move (amber) vs the best move (green)
  async function previewBest(rec) {
    if (partial.length) await undoAll();
    const b = cur().b;
    const best = rec.an.cands[0].m;
    board.drawArrows([[b, 0, R.toGnubg(rec.subs).slice(0, rec.subs.length * 2), 'amber'], [b, 0, best, 'green']]);
  }
  function bestDieFor(from) {
    // bearing off with a larger die: pick the smallest remaining die that bears off legally
    const { me, opp } = sides(0);
    const ds = [...new Set(rem)].sort((a, b) => a - b);
    for (const d of ds) if (R.subDest(me, opp, from, d) === -1) return d;
    return ds[ds.length - 1];
  }

  async function doDouble(fromTutor) {
    if (!fromTutor && phase !== 'preroll') return;
    const ep = epoch;
    phase = 'doubling';
    board.drawButtons([]);
    drawCubeNow(false);
    if (friend()) {
      // no need to wait for the analysis before offering: it is only for the review
      const c = cur();
      const rec = { k: 'cube', p: 0, doubler: 0, action: 'double', b: clone(c.b), ctx: ctxFor(0) };
      game().recs.push(rec);
      const pc = pendingCube;
      if (pc) pc.then(a => analyseCube(rec, a)).catch(() => { });
      Sound.play('cube');
      c.offer = { k: 'dbl' };
      Net.send({ t: 'dbl' });
      save();
      return awaitDoubleAnswer(null, pc);
    }
    const a = await pendingCube;
    if (stale(ep)) return;
    const rec = { k: 'cube', p: 0, doubler: 0, action: 'double', b: clone(cur().b), ctx: ctxFor(0) };
    await analyseCube(rec, a);
    if (stale(ep)) return;
    if (!fromTutor) {
      game().recs.push(rec);
      if (M.mode === 'tutor' && rec.loss != null && tutorFlag(rec.loss)) {
        phase = 'tutor';
        const choice = await ui.tutorCube(rec, 'double');
        if (stale(ep)) return;
        phase = 'doubling';
        if (choice === 'switch') { rec.tutorSwitched = true; return doRoll(true); }
      }
    }
    const c = cur();
    Sound.play('cube');
    phase = 'cubeOffer';
    board.drawCube({ on: true, value: c.cube.value, owner: c.cube.owner, offeredTo: 1, prev: null }, true);
    board.drawStatus(1, 'Considering…');
    await sleep(500);
    if (stale(ep)) return;
    // bot decides: take if doubler's equity when taken < when passed
    const take = rec.an ? rec.an.dt < rec.an.dp : true;
    return afterDoubleAnswer(take, a);
  }
  // You doubled your friend: wait for take or pass (they may also resign instead of answering).
  async function awaitDoubleAnswer(a, pc) {
    const ep = epoch, c = cur();
    phase = 'cubeOffer';
    board.drawCube({ on: true, value: c.cube.value, owner: c.cube.owner, offeredTo: 1, prev: null }, true);
    board.drawStatus(1, `${oppName()} is deciding`);
    let act;
    while (true) {
      act = await Net.next();
      if (stale(ep)) return;
      if (act.t === 'take' || act.t === 'pass') break;
      if (act.t === 'resign') { if (await answerResign(act.l)) return; board.drawStatus(1, `${oppName()} is deciding`); }
    }
    c.offer = null;
    if (!a) { try { a = await (pc || cubeCall(0, ctxFor(0))); } catch (e) { a = null; } if (stale(ep)) return; }
    return afterDoubleAnswer(act.t === 'take', a);
  }
  async function afterDoubleAnswer(take, a) {
    const ep = epoch, c = cur();
    const trec = { k: 'take', p: 1, doubler: 0, action: take ? 'take' : 'pass', b: clone(c.b), ctx: ctxFor(0) };
    if (a) await analyseCube(trec, a);
    if (stale(ep)) return;
    game().recs.push(trec);
    board.drawStatus(1, '');
    if (!take) {
      ui.toast && ui.toast(`${oppName()} passes`);
      await sleep(500);
      if (stale(ep)) return;
      return endGame(0, c.cube.value, 'pass');
    }
    ui.toast && ui.toast(`${oppName()} takes`);
    c.cube.value *= 2; c.cube.owner = 1;
    board.drawCube({ on: true, value: c.cube.value, owner: 1 }, true);
    save();
    ui.update && ui.update();
    await sleep(350);
    if (stale(ep)) return;
    const d = [rollDie(), rollDie()];
    if (friend()) { c.turn = 0; c.dice = d; save(); Net.send({ t: 'roll', d }); }
    await humanRolled(d, false);
  }

  /* ---------- bot turn ---------- */
  async function botTurn() {
    const ep = epoch;
    phase = 'botTurn';
    const c = cur();
    c.turn = 1; c.dice = null;
    ui.update && ui.update();
    board.setMarked([]);
    // resignation check + cube decision
    let ca = null;
    if (canDouble(1)) {
      ca = await cubeCall(1, ctxFor(1), true);
      if (stale(ep)) return;
      const rec = { k: 'cube', p: 1, doubler: 1, action: 'nodouble', b: clone(c.b), ctx: ctxFor(1) };
      const doubles = [0, 1, 5, 7, 8, 16, 17, 18, 19, 20].includes(ca.cd);
      rec.action = doubles ? 'double' : 'nodouble';
      await analyseCube(rec, ca);
      if (stale(ep)) return;
      game().recs.push(rec);
      if (doubles) {
        const res = await humanCubeResponse(ca);
        if (res !== 'take' || stale(ep)) return;
      }
    }
    // the bot resigns only when winning has become mathematically impossible
    const lvl = certainLoss(c.b[1], c.b[0]);
    if (lvl && lvl !== resignOffered) {
      resignOffered = lvl;
      const ok = await ui.botResigns(lvl, 'Bot', lvl * c.cube.value);
      if (stale(ep)) return;
      if (ok) return endGame(0, lvl, 'resign');
    }
    const d = [rollDie(), rollDie()];
    await botPlay(d, false);
  }
  // Bot (side `me`, on roll) vs human (`opp`). Returns 0, 1 (single) or 2 (gammon) when the
  // bot cannot win even if it rolls 6-6 every turn and the human rolls 2-1 every turn.
  function certainLoss(me, opp) {
    if (me[24] || opp[24]) return 0;
    let mMax = -1, oMax = -1;
    for (let i = 0; i < 24; i++) { if (me[i]) mMax = i; if (opp[i]) oMax = i; }
    if (mMax + oMax >= 23) return 0; // still contact: anything can happen
    // human: an achievable number of turns rolling 2-1 every time (upper bound)
    const hTurns = turnsWithRoll(opp, 2, 1);
    // bot: a lower bound on turns with 6-6 every time
    const n = 15 - R.off(me);
    const botTurns = Math.max(Math.ceil(R.pips(me) / 24), Math.ceil(n / 4));
    // bot rolls first; it wins if it finishes on its turn k <= human's finishing turn
    if (botTurns <= hTurns) return 0;
    if (R.off(me) === 0) {
      let outside = 0;
      for (let i = 6; i < 24; i++) outside += me[i] * (i - 5);
      const firstOff = Math.ceil((outside + 1) / 24);
      if (firstOff > hTurns) {
        // backgammon too if it can't even get every checker out of your home board in time
        let stuck = 0, nStuck = 0;
        for (let i = 18; i < 24; i++) { stuck += me[i] * (i - 17); nStuck += me[i]; }
        if (nStuck && Math.max(Math.ceil(stuck / 24), Math.ceil(nStuck / 4)) > hTurns) return 3;
        return 2;
      }
    }
    return 1;
  }
  function turnsWithRoll(side, d0, d1) {
    let me = side.slice(), opp = Array(25).fill(0), turns = 0;
    while (R.off(me) < 15 && turns < 200) {
      const ti = R.turnInfo(me, opp, d0, d1);
      let best = null, bp = 1e9;
      for (const seq of ti.finals.values()) {
        const m = me.slice(), o = opp.slice();
        for (const st of seq) R.applySub(m, o, st.from, st.die);
        const score = R.pips(m) * 20 - R.off(m);
        if (score < bp) { bp = score; best = m; }
      }
      if (best) me = best;
      turns++;
    }
    return turns;
  }
  // The other side (bot or friend) has doubled you: take or pass. Returns 'take', 'pass' or null if the game moved on.
  async function humanCubeResponse(ca) {
    const ep = epoch, c = cur();
    phase = 'cubeOffer';
    Sound.play('cube');
    board.drawCube({ on: true, value: c.cube.value, owner: c.cube.owner, offeredTo: 0 }, true);
    const choice = await new Promise(res => {
      ui._cubeResolve = res;
      board.drawButtons([
        { id: 'take', label: 'Take', kind: 'primary', side: 0, slot: 'left', w: 112, aria: 'Take the double', dy: 70 },
        { id: 'pass', label: 'Pass', kind: 'ghost', side: 0, slot: 'right', w: 112, aria: 'Pass the double', dy: 70 }
      ]);
      ui.toast && ui.toast(`${oppName()} doubles to ${c.cube.value * 2}`);
    });
    if (stale(ep)) return null;
    board.drawButtons([]);
    const rec = { k: 'take', p: 0, doubler: 1, action: choice, b: clone(c.b), ctx: ctxFor(1) };
    await analyseCube(rec, ca);
    if (stale(ep)) return null;
    let final = choice;
    if (!friend() && M.mode === 'tutor' && rec.loss != null && tutorFlag(rec.loss)) {
      const t = await ui.tutorCube(rec, choice);
      if (stale(ep)) return null;
      if (t === 'switch') { final = choice === 'take' ? 'pass' : 'take'; rec.tutorSwitched = true; }
    }
    game().recs.push(rec);
    if (friend()) Net.send({ t: final });
    if (final === 'pass') { await endGame(1, c.cube.value, 'pass'); return 'pass'; }
    c.cube.value *= 2; c.cube.owner = 0;
    board.drawCube({ on: true, value: c.cube.value, owner: 0 }, true);
    save();
    ui.update && ui.update();
    await sleep(250);
    if (stale(ep)) return null;
    return 'take';
  }

  async function botPlay(dice, opening) {
    const ep = epoch;
    phase = 'botTurn';
    const c = cur();
    c.turn = 1; c.dice = dice;
    save();   // the bot's roll is fixed now: reopening the app plays this same roll
    ui.update && ui.update();
    const bv = { p: 1, vals: dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice(), used: [false, false, false, false], order: [0, 1] };
    if (!opening && R.turnInfo(c.b[1], c.b[0], dice[0], dice[1]).maxTotal === 0) {
      // the bot cannot move: show the roll unless no roll at all could move, then go to your turn
      if (!shutOut(c.b[1], c.b[0])) {
        await board.rollDice(bv, Settings.diceAnim ? DICE_MS : 0);
        ui.toast && ui.toast(oppName() + ' can’t move with ' + dice.join('-'));
        await sleep(1100);
        if (stale(ep)) return;
        board.drawDice(null);
      }
      const rec = { k: 'move', p: 1, dice: dice.slice(), b: clone(c.b), ctx: ctxFor(1), subs: [], forcedNone: true };
      analyseMove(rec);
      game().recs.push(rec);
      c.dice = null; c.turn = 0;
      save();
      return humanPreRoll();
    }
    if (!opening) await board.rollDice(bv, Settings.diceAnim ? DICE_MS : 0);
    else board.drawDice({ p: 1, vals: dice.slice(), used: [false, false], order: [0, 1] });
    if (stale(ep)) return;
    if (!opening) {
      const dm = deadMask(R.turnInfo(c.b[1], c.b[0], dice[0], dice[1]), dice);
      if (dm.some(Boolean)) board.drawDice({ ...bv, used: dm });
    }
    const ctx = ctxFor(1);
    const me = c.b[1], opp = c.b[0];
    const rec = { k: 'move', p: 1, dice: dice.slice(), b: clone(c.b), ctx, subs: [] };
    const t0 = performance.now();
    let thinking = setTimeout(() => { if (!stale(ep)) board.drawStatus(1, 'Thinking'); }, 500);
    let res;
    try { res = await Play.moves(opp, me, dice[0], dice[1], ctx, M.level || 5); }
    catch (e) { clearTimeout(thinking); if (!stale(ep)) { board.drawStatus(1, ''); ui.toast && ui.toast('Engine error: ' + e.message); } return; }
    clearTimeout(thinking);
    if (stale(ep)) return;
    board.drawStatus(1, '');
    const el = performance.now() - t0;
    if (el < 380) { await sleep(380 - el); if (stale(ep)) return; }
    if (!res.moves.length) {
      rec.forcedNone = true;
    } else {
      const best = res.moves[0].move;
      const { subs } = R.simulatePairs(me, opp, best);
      const ids = [];
      for (let i = 0; i < subs.length; i++) {
        const s = subs[i];
        const sim = R.simulatePairs(c.b[1], c.b[0], [s.from, s.to]);
        c.b[1] = sim.me; c.b[0] = sim.opp;
        const id = await board.moveChecker(1, s.from, s.to, s.hit);
        if (stale(ep)) return;
        ids.push(id);
        await sleep(60);
      }
      rec.subs = subs.map(s => ({ from: s.from, to: s.to, die: s.die, hit: s.hit }));
      rec.forced = res.total <= 1;
      lastBotIds = ids.filter(x => x != null);
      board.setMarked(lastBotIds);
      // analysis: reuse when bot plays at analysis level
      if ((M.level || 5) === aLevel()) analyseMove(rec, res); else analyseMove(rec);
      rec.alv = aLevel();
    }
    if (rec.forcedNone) analyseMove(rec);
    game().recs.push(rec);
    await sleep(250);
    if (stale(ep)) return;
    c.dice = null;
    board.drawDice(null);
    if (checkWin(1)) return;
    c.turn = 0;
    save();
    humanPreRoll();
  }

  // Firebase may hand back an array as an object keyed 0,1,2…: accept either
  const arr = (x) => Array.isArray(x) ? x : (x && typeof x === 'object' ? Object.keys(x).sort((a, b) => a - b).map(k => x[k]) : []);
  const validDice = (d) => { d = arr(d).map(x => x | 0); return d.length === 2 && d.every(x => x >= 1 && x <= 6) ? d : null; };

  /* ---------- friend (remote player) ----------
     Each side rolls its own dice and sends what it does: open (host's opening roll), roll, move, dbl,
     take, pass, resign (with the level), racc / rdec (resignation accepted / declined), rm / rmno (rematch).
     Whatever we are waiting for, a resignation offer can arrive instead and is always answered. */
  function netHooks() {
    return {
      live: (x) => { lastLive = x; if (liveSink) liveSink(x); },
      status: (k) => {
        if (k === 'gone') { ui.toast && ui.toast(`${oppName()} disconnected. Waiting for them to come back`); board.drawStatus(1, `Waiting for ${oppName()}`); }
        if (k === 'back') { ui.toast && ui.toast(`${oppName()} is back`); board.drawStatus(1, ''); }
        if (k === 'left') {
          if (M) { M.friendLeft = true; save(); }
          if (rm) { rm.theirs = false; rm.mine = false; }
          ui.friendLeft && ui.friendLeft(oppName());
          if (M && !M.over) board.drawStatus(1, `${oppName()} left`);
        }
        ui.update && ui.update();
      }
    };
  }
  // They offer to resign. Returns true if you accepted (the game is then over).
  async function answerResign(l) {
    const ep = epoch, c = cur();
    const ok = await ui.botResigns(l, oppName(), resignPoints(l));
    if (stale(ep)) return true;
    Net.send({ t: ok ? 'racc' : 'rdec' });
    if (ok) { await endGame(0, l, 'resign'); return true; }
    save();
    return false;
  }
  async function friendOpening() {
    const ep = epoch;
    phase = 'opening';
    const c = cur();
    // the host rolls the opening for both; the guest waits for it. Either way it is kept, so a reload replays it.
    if (!c.openMsg) {
      if (M.net.role === 'host') {
        let a, b;
        do { a = rollDie(); b = rollDie(); } while (a === b);
        c.openMsg = { a, b };
        Net.send({ t: 'open', a, b, g: game().no });
      } else {
        board.drawStatus(1, `Waiting for ${oppName()}`);
        let act;
        do { act = await Net.next(); if (stale(ep)) return; } while (act.t !== 'open');
        board.drawStatus(1, '');
        c.openMsg = { a: act.b | 0, b: act.a | 0 };   // a = my die, b = theirs
      }
      save();
    }
    const mine = c.openMsg.a, theirs = c.openMsg.b;
    busy = true;
    await board.rollDice({ single: [[0, mine], [1, theirs]] }, Settings.diceAnim ? DICE_MS : 0);
    await sleep(420);
    busy = false;
    if (stale(ep)) return;
    c.opening = false;
    if (mine > theirs) await humanRolled([mine, theirs], true);
    else { c.turn = 1; c.dice = [theirs, mine]; save(); await remotePlay([theirs, mine], true); }
  }
  // Their turn: wait for what they do next (double, roll or resign).
  async function friendTurn() {
    const ep = epoch;
    phase = 'remote';
    const c = cur();
    c.turn = 1; c.dice = null;
    ui.update && ui.update();
    board.setMarked([]);
    save();
    board.drawStatus(1, Net.connected ? '' : `Waiting for ${oppName()}`);
    while (true) {
      const act = await Net.next();
      if (stale(ep)) return;
      if (act.t === 'dbl') {
        const ca = await cubeCall(1, ctxFor(1));
        if (stale(ep)) return;
        const rec = { k: 'cube', p: 1, doubler: 1, action: 'double', b: clone(c.b), ctx: ctxFor(1) };
        await analyseCube(rec, ca);
        if (stale(ep)) return;
        game().recs.push(rec);
        const res = await humanCubeResponse(ca);
        if (res !== 'take' || stale(ep)) return;
        phase = 'remote';
        continue;
      }
      if (act.t === 'resign') {
        if (await answerResign(act.l)) return;
        continue;
      }
      if (act.t === 'roll') {
        if (canDouble(1)) {
          const rec = { k: 'cube', p: 1, doubler: 1, action: 'nodouble', b: clone(c.b), ctx: ctxFor(1) };
          game().recs.push(rec);
          cubeCall(1, ctxFor(1)).then(a => analyseCube(rec, a)).catch(() => { });
        }
        const d = validDice(act.d);
        if (!d) continue;
        c.dice = d;
        save();
        return remotePlay(c.dice, false);
      }
    }
  }
  // true when no roll at all (all 21) would give this side a legal move, e.g. on the bar against a closed board
  function shutOut(me, opp) {
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) if (R.turnInfo(me, opp, a, b).maxTotal > 0) return false;
    return true;
  }
  // They have rolled: show the roll, then wait for their move (or a resignation offer).
  async function remotePlay(dice, opening) {
    const ep = epoch;
    phase = 'remote';
    const c = cur();
    c.turn = 1; c.dice = dice;
    ui.update && ui.update();
    const ctx = ctxFor(1);
    const rec = { k: 'move', p: 1, dice: dice.slice(), b: clone(c.b), ctx, subs: [] };
    const canMove = R.turnInfo(c.b[1], c.b[0], dice[0], dice[1]).maxTotal > 0;
    const view = { p: 1, vals: dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : dice.slice(), used: [false, false, false, false], order: [0, 1] };
    if (canMove || !shutOut(c.b[1], c.b[0])) {
      if (!opening) await board.rollDice(view, Settings.diceAnim ? DICE_MS : 0);
      else board.drawDice(view);
      if (stale(ep)) return;
    }
    // show their checkers moving as they move them (undos too); the final move then only fills any gap
    const mirror = liveMirror(ep, view, dice);
    liveSink = (x) => { if (x && Net.state && x.k === Net.state.inSeq) mirror.sync(arr(x.m).slice(0, 8).map(v => v | 0)); };
    if (lastLive) liveSink(lastLive);   // moves they made while their dice were still landing here
    let act;
    try {
      while (true) {
        act = await Net.next();
        if (stale(ep)) return;
        if (act.t === 'move') break;
        if (act.t === 'resign') { if (await answerResign(act.l)) return; }
      }
    } finally { liveSink = null; }
    const pairs = arr(act.m).slice(0, 8).map(x => x | 0);
    if (!pairs.length) { await mirror.sync([]); rec.forcedNone = true; }
    else {
      await mirror.sync(pairs);
      if (stale(ep)) return;
      rec.subs = mirror.shown.map(s => ({ from: s.from, to: s.to, die: s.die, hit: s.hit }));
      lastBotIds = mirror.shown.map(s => s.id).filter(x => x != null);
      board.setMarked(lastBotIds);
    }
    mirror.done();
    analyseMove(rec);
    game().recs.push(rec);
    c.dice = null; c.turn = 0;   // their move is in: your turn
    save();
    await sleep(90);
    if (stale(ep)) return;
    board.drawDice(null);
    if (checkWin(1)) return;
    humanPreRoll();
  }
  // Mirrors the friend's turn on your board as their moves come in. sync(pairs) brings the board to
  // "start of turn + pairs", undoing and replaying only what changed; calls run one after another.
  let liveSink = null, liveBase = null, lastLive = null;
  function liveMirror(ep, view, dice) {
    const c = cur(), base = clone(c.b), shown = [], snaps = [];
    liveBase = base;
    let chain = Promise.resolve();
    const dbl = dice[0] === dice[1];
    const dead = deadMask(R.turnInfo(base[1], base[0], dice[0], dice[1]), dice);
    const showDice = () => {
      // which dice are spent (a checker borne off with a bigger die counts against the smallest die that does it)
      let used;
      if (dbl) used = [0, 1, 2, 3].map(i => i < shown.length || dead[i]);
      else {
        used = dead.slice();
        for (const s of shown) {
          let k = view.vals.findIndex((v, i) => !used[i] && v === s.die);
          if (k < 0 && s.to < 0) { const opts = view.vals.map((v, i) => [v, i]).filter(([v, i]) => !used[i] && v >= s.from + 1).sort((a, b) => a[0] - b[0]); if (opts.length) k = opts[0][1]; }
          if (k >= 0) used[k] = true;
        }
      }
      board.drawDice({ ...view, used });
    };
    function plan(pairs) {
      // the board each step leads to, checking every step is possible (anything odd is ignored)
      const me = base[1].slice(), opp = base[0].slice(), out = [];
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        const from = pairs[i], to = pairs[i + 1];
        if (from < 0) break;   // padding
        if (!(from >= 0 && from <= 24 && to >= -1 && to < 24 && to < from && me[from] > 0)) return null;
        if (to >= 0 && opp[23 - to] >= 2) return null;
        const sim = R.simulatePairs(me, opp, [from, to]);
        me.splice(0, 25, ...sim.me); opp.splice(0, 25, ...sim.opp);
        out.push(sim.subs[0]);
      }
      return out;
    }
    function sync(pairs) {
      chain = chain.then(async () => {
        if (stale(ep)) return;
        const target = plan(pairs);
        if (!target) return;
        let i = 0;
        while (i < shown.length && i < target.length && shown[i].from === target[i].from && shown[i].to === target[i].to) i++;
        while (shown.length > i) {
          const s = shown.pop(); c.b = snaps.pop();
          await board.unmoveChecker(1, s.from, s.to, s.hit);
          if (stale(ep)) return;
          showDice();
        }
        for (let j = i; j < target.length; j++) {
          const s = { ...target[j] };
          snaps.push(clone(c.b));
          const sim = R.simulatePairs(c.b[1], c.b[0], [s.from, s.to]);
          c.b[1] = sim.me; c.b[0] = sim.opp;
          shown.push(s);
          showDice();
          s.id = await board.moveChecker(1, s.from, s.to, s.hit);
          if (stale(ep)) return;
        }
      }).catch(e => console.warn('live move', e));
      return chain;
    }
    return { sync, shown, done() { liveBase = null; } };
  }

  /* ---------- game end ---------- */
  function checkWin(p) {
    const c = cur();
    if (R.off(c.b[p]) < 15) return false;
    let lvl = R.gameValue(c.b[1 - p]);
    if (M.matchTo === 0 && M.jacoby && M.cubeOn && c.cube.value === 1 && c.cube.owner === -1) lvl = 1;
    endGame(p, lvl * c.cube.value, ['', 'single', 'gammon', 'backgammon'][lvl], lvl);
    return true;
  }
  async function endGame(winner, points, how, lvl) {
    if (phase === 'over') return;
    epoch++;
    phase = 'over';
    board.setInteractive(false);
    board.drawButtons([]);
    const g = game(), c = cur();
    if (how === 'resign') {
      let lv = points;
      const jac = M.matchTo === 0 && M.jacoby && M.cubeOn && c.cube.value === 1 && c.cube.owner === -1;
      how = ['', 'single game', 'gammon', 'backgammon'][lv] + ' resigned';
      if (jac) lv = 1;
      points = lv * c.cube.value;
    }
    if (how === 'pass') how = 'double passed';
    g.result = { winner, points, how, cube: c.cube.value };
    g.t1 = Date.now();
    M.score[winner] += points;
    if (M.matchTo && M.score[winner] >= M.matchTo) { M.over = true; M.winner = winner; }
    if (!M.matchTo) { M.over = true; M.winner = winner; }
    save();
    if (M.over) archive();   // into the saved matches straight away, in case the app is closed now
    ui.update && ui.update();
    await sleep(350);
    Sound.play(winner === 0 ? (M.over && M.matchTo ? 'matchwin' : 'win') : 'lose');
    ui.gameOver && ui.gameOver(g, M);
    if (M.over && friend()) rematchListen(M);
  }
  /* ---------- rematch: same settings again (and the same friend, over the same connection) ---------- */
  let rm = null;   // { M, mine, theirs } for the finished friend match
  function rematchOpts(m) {
    return { mode: m.mode, matchTo: m.matchTo, cubeOn: m.cubeOn, jacoby: m.jacoby, level: m.level, opp: m.opp, net: m.opp === 'friend' ? Net.state : null, oppName: m.oppName };
  }
  async function rematchListen(myM) {
    rm = { M: myM, mine: false, theirs: false };
    while (true) {
      let act;
      try { act = await Net.next(); } catch (e) { return; }
      if (!rm || rm.M !== myM || M !== myM) return;
      if (act.t === 'rm') {
        rm.theirs = true;
        if (rm.mine) return startRematch();
        ui.rematch && ui.rematch('asked');
      } else if (act.t === 'rmno') {
        rm.mine = false;
        ui.rematch && ui.rematch('declined');
      }
    }
  }
  function startRematch() {
    const opts = rematchOpts(M);
    rm = null;
    if (opts.opp === 'friend') Net.cancelWaits();
    ui.rematch && ui.rematch('start');
    newMatch(opts);
  }
  // returns 'started' or 'waiting'
  function requestRematch() {
    if (!M || !M.over) return null;
    if (!friend()) { startRematch(); return 'started'; }
    if (!Net.state || M.friendLeft) { ui.toast && ui.toast(`${oppName()} has left`); return null; }
    if (!rm || rm.M !== M) rematchListen(M);
    rm.mine = true;
    Net.send({ t: 'rm' });
    if (rm.theirs) { startRematch(); return 'started'; }
    return 'waiting';
  }
  function declineRematch() {
    if (rm && friend()) { rm.theirs = false; try { Net.send({ t: 'rmno' }); } catch (e) { } }
  }
  function archive() {
    const hist = Store.get('history', []);
    const i = hist.findIndex(h => h.id === M.id);
    const copy = clone(M); copy.cur = null;
    if (i >= 0) hist[i] = copy; else hist.unshift(copy);
    while (hist.length > 25) hist.pop();
    if (!Store.set('history', hist)) { // storage full: drop oldest analyses
      while (hist.length > 5) hist.pop();
      Store.set('history', hist);
    }
    Store.del('current');
  }
  function nextGame() { if (!M.over) startGame(); }
  // leaving a friend game on purpose: tell them, so they are not left waiting
  async function leaveFriend() {
    if (!friend() || !Net.state) return;
    epoch++;
    try { if (!M.friendLeft) Net.send({ t: 'bye' }); } catch (e) { }
    await sleep(150);
    await Net.leave();
  }

  // what a resignation at level l (1 single, 2 gammon, 3 backgammon) is worth right now
  function resignPoints(l) {
    const c = cur();
    const jac = M.matchTo === 0 && M.jacoby && M.cubeOn && c.cube.value === 1 && c.cube.owner === -1;
    return (jac ? 1 : l) * c.cube.value;
  }
  // You can offer to resign on your own turn: before rolling or while moving.
  const canResignNow = () => !!(M && !M.over && (phase === 'preroll' || phase === 'moving'));
  // (a roll in progress counts as your turn: the offer goes in as soon as the dice land)
  const canOfferResign = () => canResignNow() || !!(M && !M.over && phase === 'rolling');
  // the Resign card is open: don't auto-play a forced move meanwhile
  function holdForResign(on) { if (phase !== 'resigning') resignWanted = !!on; }
  // Returns true (accepted: game over), false (declined, play on) or 'notnow'.
  async function humanResign(lvl) {
    if (!canOfferResign()) return 'notnow';
    resignWanted = true;
    try { for (let i = 0; (busy || phase === 'rolling') && i < 80; i++) await sleep(50); } finally { resignWanted = false; }
    if (!canResignNow() || busy) return 'notnow';
    const ep = epoch, c = cur(), was = phase;
    if (phase === 'moving' && partial.length) await undoAll();
    if (stale(ep)) return false;
    phase = 'resigning';
    board.setInteractive(false);
    let accept;
    if (friend()) {
      c.offer = { k: 'resign', l: lvl };
      Net.send({ t: 'resign', l: lvl });
      save();
      accept = await awaitResignAnswer();
      if (accept == null) return false;
    } else {
      // the bot evaluates from its own perspective as if on roll
      const ctx = ctxFor(1);
      let ev;
      if (c.turn === 1 || c.turn === -1) ev = await Play.call('evaluate', c.b[0], c.b[1], ctx, aLevel());
      else { const e0 = await Play.call('evaluate', c.b[1], c.b[0], ctxFor(0), aLevel()); ev = { eq: -e0.eq }; }
      const val = await Engine.call('pointsEq', lvl, ctx);
      if (stale(ep)) return false;
      accept = val >= ev.eq - 1e-4;
    }
    if (accept) { await endGame(1, lvl, 'resign'); return true; }
    // declined: back to where you were
    phase = was;
    if (was === 'moving') { board.setInteractive(true); drawMoveButtons(); }
    else { board.drawButtons(prerollButtons(canDouble(0))); drawCubeNow(canDouble(0)); }
    return false;
  }
  // You offered your friend a resignation: wait for their answer. true / false, or null if the game moved on.
  async function awaitResignAnswer() {
    const ep = epoch, c = cur();
    board.drawStatus(1, `${oppName()} is deciding`);
    let act;
    do { act = await Net.next(); if (stale(ep)) return null; } while (act.t !== 'racc' && act.t !== 'rdec');
    board.drawStatus(1, '');
    c.offer = null;
    save();
    return act.t === 'racc';
  }

  /* ---------- resume ---------- */
  async function resume(saved) {
    ui.hideHome && ui.hideHome();
    epoch++;
    resetTurnState();
    M = saved;
    const c = cur();
    if (!M.over) {
      lastSave = JSON.stringify(M);
      // saves from before turn 1 was recorded at your Done: your move was in, so it's their turn
      const rs = (game() || {}).recs || [], lr = rs[rs.length - 1];
      if (c && c.turn === 0 && !c.dice && !c.offer && lr && lr.k === 'move' && lr.p === 0) c.turn = 1;
    }
    render(true);
    ui.update && ui.update();
    if (M.over) return;
    // closed in the moment after a last checker came off: finish the game off
    if (c && !(game() && game().result)) for (const p of [0, 1]) if (R.off(c.b[p]) >= 15) {
      if (friend()) { try { await Net.resume(M.net, netHooks()); M.net = Net.state; } catch (e) { } }
      checkWin(p); return;
    }
    // closed between games: this game is already scored, so show its result again with Next game
    const last = game();
    if (last && last.result) {
      phase = 'over';
      if (friend()) { try { await Net.resume(M.net, netHooks()); M.net = Net.state; } catch (e) { ui.toast && ui.toast('Can’t reconnect to your friend here'); } }
      ui.gameOver && ui.gameOver(last, M, true);
      return;
    }
    if (friend()) {
      try { await Net.resume(M.net, netHooks()); M.net = Net.state; }
      catch (e) { ui.toast && ui.toast('Can’t reconnect to your friend here'); return; }
      if (c.opening || c.turn === -1) return friendOpening();
      if (c.turn === 0) {
        // an offer was out when the page closed: keep waiting for the answer
        if (c.offer && c.offer.k === 'dbl') { pendingCube = null; return awaitDoubleAnswer(null); }
        if (c.offer && c.offer.k === 'resign') {
          phase = 'resigning';
          const lvl = c.offer.l;
          const ok = await awaitResignAnswer();
          if (ok == null) return;
          if (ok) return endGame(1, lvl, 'resign');
          ui.toast && ui.toast(`${oppName()} declines your resignation`);
        }
        if (c.dice) return humanRolled(c.dice, true);
        return humanPreRoll();
      }
      if (c.dice) return remotePlay(c.dice, true);
      return friendTurn();
    }
    if (c.opening || c.turn === -1) return openingRoll();
    c.offer = null;
    if (c.turn === 0) { if (c.dice) return humanRolled(c.dice, true); return humanPreRoll(); }
    return c.dice ? botPlay(c.dice, false) : botTurn();
  }

  /* ---------- stats ---------- */
  /* ---------- practice: one of your past positions, played on the real board, graded by the engine ---------- */
  let drill = null;   // { saved: the match to go back to, done: resolve(result) }
  function startDrill(pz) {
    if (M && M.opp === 'friend' && !M.over && !(drill)) { ui.toast && ui.toast('Finish your game with your friend first'); return null; }
    epoch++;
    resetTurnState();
    ui.hideHome && ui.hideHome();
    const saved = drill ? drill.saved : (M && !M.over && savedCopy()) || M;
    const me = History.dec(pz.b.slice(0, 25)), opp = History.dec(pz.b.slice(25));
    const ctx = History.ctxX(pz.c);
    M = { id: 'drill', mode: 'drill', drillCtx: ctx, drillInfo: pz.info || '', matchTo: ctx.matchTo, cubeOn: false, level: Math.max(5, pz.lv || aLevel()),
      score: [ctx.sMe, ctx.sOpp], games: [{ no: 1, recs: [], startScore: [ctx.sMe, ctx.sOpp], result: null }], over: false, opp: 'bot', oppName: '',
      cur: { b: [me, opp], turn: 0, cube: { value: ctx.cube, owner: ctx.owner === -1 ? -1 : ctx.owner === 1 ? 0 : 1 }, dice: null, opening: false } };
    return new Promise((done) => {
      drill = { saved, done, pz, start: [me.slice(), opp.slice()] };
      render(true);
      ui.update && ui.update();
      humanRolled(pz.d.slice(), false);
    });
  }
  // A cube decision from your history, shown on the board. The screen that asks (Stats) shows the choices.
  function startCubeDrill(pz) {
    if (M && M.opp === 'friend' && !M.over && !drill) { ui.toast && ui.toast('Finish your game with your friend first'); return false; }
    epoch++;
    resetTurnState();
    ui.hideHome && ui.hideHome();
    const saved = drill ? drill.saved : (M && !M.over && savedCopy()) || M;
    const me = History.dec(pz.b.slice(0, 25)), opp = History.dec(pz.b.slice(25)), ctx = History.ctxX(pz.c);
    const mine = pz.r === 'd';   // you're deciding whether to double; otherwise they have doubled you
    const score = mine ? [ctx.sMe, ctx.sOpp] : [ctx.sOpp, ctx.sMe];
    const owner = ctx.owner === -1 ? -1 : (ctx.owner === 1) === mine ? 0 : 1;
    M = { id: 'drill', mode: 'drill', drillCtx: ctx, drillInfo: pz.info || '', matchTo: ctx.matchTo, cubeOn: true, level: Math.max(5, aLevel()),
      score, games: [{ no: 1, recs: [], startScore: score.slice(), result: null }], over: false, opp: 'bot', oppName: '',
      cur: { b: [me, opp], turn: mine ? 0 : 1, cube: { value: ctx.cube, owner }, dice: null, opening: false } };
    drill = { saved, done: () => { }, pz, cube: true };
    phase = 'drillcube';
    render(true);
    board.setInteractive(false);
    if (!mine) board.drawCube({ on: true, value: ctx.cube, owner, offeredTo: 0 });
    ui.update && ui.update();
    return true;
  }
  async function drillCommit(rec, ep) {
    phase = 'tutor';
    rec.luck = 0;   // not needed here
    const pre = tutorPre && tutorPre.rec === rec ? tutorPre : null;
    tutorPre = null;
    const t = setTimeout(() => { if (!stale(ep)) board.drawStatus(0, 'Checking your move'); }, 150);
    let res = null;
    if (pre) { try { res = await judgePlayed(rec, rec.subs, await pre.res, pre.lvl); } catch (e) { res = null; } }
    if (stale(ep)) { clearTimeout(t); return; }
    await analyseMove(rec, res, true);
    clearTimeout(t);
    board.drawStatus(0, '');
    if (stale(ep) || !drill) return;
    rec.tutorDone = true;
    const an = rec.an;
    if (!an || !an.cands || !an.cands.length) { drill.done({ error: true }); return; }
    const best = History._.bestOf(an.cands);
    drill.done({ rec, loss: an.loss, best: best.m, played: R.toGnubg(rec.subs).slice(0, rec.subs.length * 2), total: an.total });
  }
  // show your move (amber) and the best (green) from the start position
  async function drillShowBest(r) {
    if (!drill) return;
    // back to the position before your move, with the roll showing, then both moves on it
    partial = []; rem = [];
    cur().b = [drill.start[0].slice(), drill.start[1].slice()];
    render(true);
    board.drawDice(diceView(drill.pz.d));
    board.drawArrows([[cur().b, 0, r.played, 'amber'], [cur().b, 0, r.best, 'green']]);
  }
  function endDrill() {
    if (!drill) return;
    const saved = drill.saved, done = drill.done;
    drill = null;
    done(null);   // a practice run waiting on this position stops
    epoch++;
    resetTurnState();
    board.drawArrows('');
    if (saved && !saved.over) return resume(saved);
    M = saved || null;
    if (M) { render(true); ui.update && ui.update(); }
    ui.showSetup && ui.showSetup();
  }

  function stats(games, p) {
    let cl = 0, cn = 0, ul = 0, un = 0, luck = 0, luckN = 0, luckPts = 0, luckMwc = 0;
    const cnt = { doubtful: 0, error: 0, blunder: 0 }, ccnt = { doubtful: 0, error: 0, blunder: 0 };
    let pending = 0;
    for (const g of games) for (const r of g.recs) {
      if (r.p !== p) continue;
      if (r.k === 'move') {
        if (r.luck != null) { luck += r.luck; luckN++; luckPts += r.luck * (r.ctx.cube || 1); if (r.mwcK) luckMwc += r.luck * r.mwcK; }
        if (!r.an) { if (!r.forcedNone) pending++; continue; }
        if (r.forced || r.forcedNone || r.an.total <= 1) continue;
        cl += r.an.loss; cn++;
        const b = band(r.an.loss); if (cnt[b] != null) cnt[b]++;
      } else if (r.k === 'cube' || r.k === 'take') {
        if (!r.an) { pending++; continue; }
        if (!r.counted) continue;
        ul += r.loss; un++;
        const b = band(r.loss); if (ccnt[b] != null) ccnt[b]++;
      }
    }
    const pr = (l, n) => n ? 500 * l / n : null;
    return {
      prChecker: pr(cl, cn), prCube: pr(ul, un), prAll: pr(cl + ul, cn + un), nChecker: cn, nCube: un,
      lossChecker: cl, lossCube: ul, cnt, ccnt, luck, luckN, luckPts, luckMwc, luckPer: luckN ? luck / luckN : 0, pending
    };
  }

  return {
    attach(b, hooks) { board = b; Object.assign(ui, hooks); },
    startDrill, startCubeDrill, saveAnalysis, drillShowBest, endDrill, get inDrill() { return !!drill; },
    newMatch, resume, nextGame, leaveFriend, humanResign, holdForResign, stats, ensureAnalysis, band, requestRematch, declineRematch, resignPoints,
    get canResignNow() { return canOfferResign(); },
    get rematchAsked() { return !!(rm && rm.M === M && rm.theirs); },
    get M() { return M; }, get phase() { return phase; }, get busy() { return busy; }, previewBest, queueTap,
    canPick, dests, tap, drop, undo, diceTap, swapDice,
    button(id) {
      Sound.unlock();
      if (id === 'roll') return doRoll();
      if (id === 'double') return doDouble();
      if (id === 'undo') return undo();
      if (id === 'done') return confirmMove();
      if (id === 'dice') return diceTap();
      if (id === 'take' || id === 'pass') { const r = ui._cubeResolve; ui._cubeResolve = null; if (r) r(id); }
    },
    key(e) {
      if (phase === 'moving') {
        if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); undo(); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (turnInfo && partial.length === turnInfo.maxTotal) confirmMove(); else swapDice(); }
      } else if (phase === 'preroll') {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'r') { e.preventDefault(); doRoll(); }
        else if (e.key === 'd' && canDouble(0)) { e.preventDefault(); doDouble(); }
      }
    },
    redraw() {
      if (!M) return;
      const c = cur();
      board.setSpeed(SPEEDS[Settings.speed] || 1);
      // the board keeps its own dice, cube, buttons, status and arrows across a rebuild
      board.rebuild(c.b, { flip: Settings.flip, humanLight: Settings.humanLight, pips: Settings.pips, ...boardLayout() });
      board.setMarked(lastBotIds);
    },
    pips() { if (!M || !M.cur) return null; return [R.pips(M.cur.b[0]), R.pips(M.cur.b[1])]; },
    canDoubleNow: () => M && phase === 'preroll' && canDouble(0),
    get isFriend() { return friend(); },
    get oppName() { return M ? (friend() ? Net.oppName : 'Bot') : 'Bot'; },
    debugRestart() { render(true); humanRolled(cur().dice, true); },
    debugTurnStart() { return pendingRecord ? pendingRecord.b : cur().b; },
    debugWin(w = 0, pts = 2) { return endGame(w, pts, pts === 2 ? 'gammon' : 'single'); },
    certainLoss
  };
})();
