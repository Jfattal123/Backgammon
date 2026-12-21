/* ===================== HISTORY ===================== */
// A compact, permanent log of every finished game: a summary per game plus one record per decision you
// made with a real choice. Everything recorded is a fact: either counted from the board with the rules
// (shots, points made, hits, game phase...) or taken from the engine's own analysis (equity lost, win
// and gammon chances). Nothing is inferred. Kept in IndexedDB so it can hold thousands of games.
const History = (() => {
  const VER = 1;
  /* ---------- facts from the rules (always from the mover's own side: 0 = ace point, 24 = bar) ---------- */
  const enc = (a) => a.map(x => x.toString(36)).join('');
  const dec = (s) => s.split('').map(c => parseInt(c, 36));
  const trim = (pairs) => { const out = []; for (let i = 0; i + 1 < (pairs || []).length; i += 2) { if (pairs[i] < 0) break; out.push(pairs[i], pairs[i + 1]); } return out; };
  // contact: some checker of yours still has to pass some checker of theirs
  function contact(me, opp) {
    let back = -1; for (let i = 24; i >= 0; i--) if (me[i]) { back = i; break; }
    let front = 99;                      // their furthest-back checker, counted in your numbering
    if (opp[24]) front = -1; else for (let j = 23; j >= 0; j--) if (opp[j]) { front = 23 - j; break; }
    return back > front;
  }
  const allHome = (me) => { for (let i = 6; i <= 24; i++) if (me[i]) return false; return true; };
  const hasAnchor = (me) => { for (let i = 18; i <= 23; i++) if (me[i] >= 2) return true; return false; };
  const blots = (me) => { let n = 0; for (let i = 0; i < 24; i++) if (me[i] === 1) n++; return n; };
  // How many of their 36 rolls can hit a checker of yours (every legal way of playing each roll is checked)
  function shots(me, opp) {
    if (!blots(me) || !contact(me, opp)) return 0;
    let n = 0;
    for (let a = 1; a <= 6; a++) for (let b = a; b <= 6; b++) {
      const ti = R.turnInfo(opp, me, a, b);
      let hit = false;
      for (const seq of ti.finals.values()) if (seq.some(s => s.hit)) { hit = true; break; }
      if (hit) n += a === b ? 1 : 2;
    }
    return n;
  }
  // What a move does: features compared between your move and the best one
  function features(me, opp, pairs) {
    const sim = R.simulatePairs(me, opp, trim(pairs));
    const after = sim.me, f = [];
    const hits = sim.subs.filter(s => s.hit).length;
    if (hits) f.push('hit');
    if (hits >= 2) f.push('hit2');
    for (let i = 0; i < 24; i++) {
      if (me[i] < 2 && after[i] >= 2) {
        if (i === 4) f.push('mk5');
        if (i === 6) f.push('mk7');
        if (i <= 5) f.push('mkH');
        if (i >= 18) f.push('mkA');
      }
      if (me[i] >= 2 && after[i] < 2) f.push('brk');
    }
    if (sim.subs.some(s => s.from >= 18 && s.from <= 23)) f.push('back');
    return { f: [...new Set(f)], blots: blots(after), shots: shots(after, sim.opp) };
  }
  function scoreTags(ctx) {
    if (!ctx || !ctx.matchTo) return ['money'];
    const a = ctx.matchTo - ctx.sMe, b = ctx.matchTo - ctx.sOpp, t = ['match'];
    if (ctx.crawford) t.push('crawford');
    else if (a === 1 && b === 1) t.push('dmp');
    else if (a === 1 || b === 1) t.push('postc');
    if ((a === 2 || b === 2) && !(a === 1 && b === 1)) t.push('2away');
    return t;
  }
  // The situation before a checker play. ph (exactly one): open | mid | boc | race | bo
  function situation(me, opp, dice, ctx, moveNo) {
    const ct = contact(me, opp), hm = allHome(me);
    const ph = moveNo <= 2 && ct ? 'open' : !ct ? (hm ? 'bo' : 'race') : (hm ? 'boc' : 'mid');
    const t = [];
    if (ct && !hm && hasAnchor(me)) t.push('anchor');
    if (me[24]) t.push('bar');
    if (dice[0] === dice[1]) t.push('dbl');
    const pm = R.pips(me), po = R.pips(opp);
    if (pm < po) t.push('ahead'); else if (pm > po) t.push('behind');
    return { ph, t: t.concat(scoreTags(ctx)), ct, pips: [pm, po] };
  }
  // the move gnubg ranks best: the highest equity among those searched to the full depth
  function bestOf(cands) {
    let b = cands[0];
    for (const m of cands) if (m.ply > b.ply || (m.ply === b.ply && m.eq > b.eq)) b = m;
    return b;
  }
  const ctxC = (c) => ({ mt: c.matchTo || 0, s: [c.sMe || 0, c.sOpp || 0], cv: c.cube || 1, ow: c.owner, cr: c.crawford ? 1 : 0, cf: c.cubeful ? 1 : 0, j: c.jacoby ? 1 : 0 });
  const ctxX = (c) => ({ matchTo: c.mt, sMe: c.s[0], sOpp: c.s[1], cube: c.cv, owner: c.ow, crawford: !!c.cr, cubeful: !!c.cf, jacoby: !!c.j });
  const r5 = (x) => Math.round(x * 1e5) / 1e5, r4 = (x) => Math.round(x * 1e4) / 1e4;
  // One checker play with a real choice -> a record of facts
  function moveFacts(rec, moveNo) {
    const p = rec.p, me = rec.b[p], opp = rec.b[1 - p], an = rec.an;
    const played = an.cands.find(c => c.i === an.played) || an.cands[0];
    const best = bestOf(an.cands);
    const sit = situation(me, opp, rec.dice, rec.ctx, moveNo);
    const d = { k: 'm', n: moveNo, d: rec.dice.slice(), b: enc(me) + enc(opp), c: ctxC(rec.ctx), lv: rec.alv || null,
      ph: sit.ph, t: sit.t, l: r5(an.loss), pl: trim(played.m), be: trim(best.m), nC: an.total };
    if (played.pr && best.pr) { d.pp = played.pr.map(r4); d.pb = best.pr.map(r4); }
    const same = samePos(me, opp, d.pl, d.be);
    const fp = features(me, opp, d.pl), fb = same ? fp : features(me, opp, d.be);
    d.fp = fp.f; d.fb = fb.f; d.sh = [fp.shots, fb.shots]; d.bl = [fp.blots, fb.blots];
    if (rec.ms != null && rec.ms > 0 && rec.ms < 600000) d.ms = Math.round(rec.ms);
    if (rec.tutorStop) d.tu = { stop: 1, re: rec.retried ? 1 : 0, found: rec.retried && rec.subs2 ? (samePos(me, opp, R.toGnubg(rec.subs2), d.be) ? 1 : 0) : null, shown: rec.playedBest ? 1 : 0 };
    return d;
  }
  function samePos(me, opp, a, b) {
    const x = R.simulatePairs(me, opp, trim(a)), y = R.simulatePairs(me, opp, trim(b));
    return R.key(x.me, x.opp) === R.key(y.me, y.opp);
  }
  // One cube decision (doubling, or taking) -> facts. Equities are the engine's, from the doubler's side.
  function cubeFacts(rec) {
    const a = rec.an, role = rec.k === 'cube' ? 'd' : 't';
    const dblRight = Math.min(a.dt, a.dp) > a.nd, takeRight = a.dt <= a.dp;
    const loss = rec.loss || 0;
    let kind = null;
    if (loss > 0.0005) {
      if (role === 'd') kind = rec.action === 'nodouble' ? (takeRight ? 'missT' : 'missP') : (takeRight ? 'early' : 'toogood');
      else kind = rec.action === 'take' ? 'wtake' : 'wpass';
    }
    const p = rec.p, me = rec.b[p], opp = rec.b[1 - p];
    return { k: 'c', r: role, a: rec.action, l: r5(loss), kind, cv: rec.ctx.cube || 1, t: scoreTags(rec.ctx),
      b: enc(me) + enc(opp), c: ctxC(rec.ctx), eq: [r5(a.nd), r5(a.dt), r5(a.dp)], pr: a.pr ? a.pr.slice(0, 5) : null, right: dblRight ? (takeRight ? 'dt' : 'dp') : 'nd',
      ph: situation(me, opp, [0, 1], rec.ctx, 99).ph };
  }
  // A finished, fully analysed game -> its log entry (null if not ready yet)
  function summarise(M, gi, stats) {
    const g = M.games[gi];
    if (!g || !g.result) return null;
    const s0 = stats([g], 0), s1 = stats([g], 1);
    if (s0.pending || s1.pending) return null;
    const pick = (s) => ({ pr: s.prAll, prc: s.prChecker, pru: s.prCube, nc: s.nChecker, nu: s.nCube, lc: r5(s.lossChecker), lu: r5(s.lossCube),
      luck: r4(s.luckPts), ln: s.luckN, cnt: [s.cnt.doubtful + s.ccnt.doubtful, s.cnt.error + s.ccnt.error, s.cnt.blunder + s.ccnt.blunder] });
    const decs = [];
    let moveNo = 0;
    for (const r of g.recs) {
      if (r.p !== 0) continue;
      if (r.k === 'move') {
        moveNo++;
        if (!r.an || r.forced || r.forcedNone || r.an.total <= 1) continue;
        try { decs.push(moveFacts(r, moveNo)); } catch (e) { console.warn('history: move', e); }
      } else if ((r.k === 'cube' || r.k === 'take') && r.an && r.counted) {
        try { decs.push(cubeFacts(r)); } catch (e) { console.warn('history: cube', e); }
      }
    }
    return {
      id: M.id + ':' + g.no, v: VER, mid: M.id, no: g.no, t: g.t1 || M.savedAt || M.created, t0: g.t0 || M.created,
      opp: M.opp || 'bot', lvl: M.level || null, name: M.oppName || '', mode: M.mode, mt: M.matchTo || 0, cube: !!M.cubeOn,
      res: { w: g.result.winner, p: g.result.points, how: g.result.how, cv: g.result.cube || 1 },
      me: pick(s0), op: pick(s1), dec: decs
    };
  }

  /* ---------- storage ---------- */
  let dbp = null, cache = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const r = indexedDB.open('prime-history', 1);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('games')) r.result.createObjectStore('games', { keyPath: 'id' }); };
        r.onsuccess = () => res(r.result);
        r.onerror = () => res(null);
        r.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  async function all() {
    if (cache) return cache;
    const d = await db();
    const list = await new Promise((res) => {
      if (!d) return res([]);
      try { const q = d.transaction('games').objectStore('games').getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => res([]); }
      catch (e) { res([]); }
    });
    if (!cache) { cache = new Map(); for (const g of list) if (g && g.id) cache.set(g.id, g); }
    return cache;
  }
  async function put(entries) {
    const c = await all();
    for (const e of entries) c.set(e.id, e);
    const d = await db();
    if (!d) return false;
    return new Promise((res) => {
      try {
        const tx = d.transaction('games', 'readwrite'), st = tx.objectStore('games');
        for (const e of entries) st.put(e);
        tx.oncomplete = () => res(true); tx.onerror = () => res(false); tx.onabort = () => res(false);
      } catch (e) { res(false); }
    });
  }
  // Log every finished, analysed game of a match that isn't logged yet
  async function record(M) {
    if (!M || !M.games || M.mode === 'drill' || typeof Game === 'undefined') return 0;
    const c = await all(), add = [];
    M.games.forEach((g, i) => {
      if (c.has(M.id + ':' + g.no)) return;
      const e = summarise(M, i, Game.stats);
      if (e) add.push(e);
    });
    if (add.length) await put(add);
    return add.length;
  }
  // The matches already saved on this device (and the one in progress) fill in the log
  async function backfill() {
    let n = 0;
    for (const M of (Store.get('history', []) || [])) n += await record(M).catch(() => 0);
    const cur = Store.get('current', null);
    if (cur) n += await record(cur).catch(() => 0);
    return n;
  }
  // Saved matches whose analysis was cut short (the app was closed first): finish it in the background, one
  // decision at a time, then log their games.
  async function finish() {
    if (typeof Game === 'undefined') return 0;
    const todo = (r) => r.k === 'move' ? !r.an || r.luck == null : (r.k === 'cube' || r.k === 'take') && !r.an;
    let n = 0;
    for (const id of (Store.get('history', []) || []).map(m => m.id)) {
      const m = (Store.get('history', []) || []).find(x => x.id === id);
      if (!m || (Game.M && Game.M.id === id)) continue;   // the match on screen finishes its own
      const miss = m.games.filter(g => g.result).flatMap(g => g.recs).filter(todo);
      if (!miss.length) continue;
      for (const r of miss) await Game.ensureAnalysis(r, Math.max(5, m.level || 5));
      const h = Store.get('history', []) || [], i = h.findIndex(x => x.id === id);
      if (i >= 0) { h[i] = m; Store.set('history', h); }
      n += await record(m);
    }
    return n;
  }
  async function setPractice(gameId, idx, tr) {
    const c = await all(), g = c.get(gameId);
    if (!g || !g.dec[idx]) return;
    g.dec[idx].tr = tr;
    await put([g]);
  }
  /* ---------- backup ---------- */
  async function exportText() {
    const c = await all();
    return JSON.stringify({ app: 'prime-backgammon', kind: 'history', v: VER, saved: Date.now(), games: [...c.values()] });
  }
  async function importText(text) {
    let o; try { o = JSON.parse(text); } catch (e) { throw new Error('That file isn’t a history backup'); }
    if (!o || o.kind !== 'history' || !Array.isArray(o.games)) throw new Error('That file isn’t a history backup');
    const c = await all(), add = [];
    for (const g of o.games) {
      if (!g || typeof g.id !== 'string' || !Array.isArray(g.dec) || !g.res || !g.me || typeof g.t !== 'number') continue;
      if (!c.has(g.id)) add.push(g);
    }
    if (add.length) await put(add);
    return { added: add.length, total: o.games.length };
  }
  async function clear() {
    const d = await db(); cache = new Map();
    if (!d) return;
    await new Promise((res) => { try { const tx = d.transaction('games', 'readwrite'); tx.objectStore('games').clear(); tx.oncomplete = res; tx.onerror = res; } catch (e) { res(); } });
  }

  return { record, backfill, finish, all, setPractice, exportText, importText, clear, dec, ctxX, trim, samePos,
    // for tests
    _: { contact, allHome, shots, features, situation, scoreTags, moveFacts, cubeFacts, summarise, bestOf, enc } };
})();
if (typeof module !== 'undefined') module.exports = { History };
