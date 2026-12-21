/* ===================== STATS & PRACTICE ===================== */
// Everything on this screen is counted from the history log: the engine's verdicts and facts read off
// the board. Each figure says what it counts, and how many decisions it rests on.
const Stats = (() => {
  const $ = (s, r = document) => r.querySelector(s);
  const MIST = SKILL.doubtful;   // a "mistake" = 0.04 or more, the app's own doubtful line
  const PHASES = [
    ['open', 'Opening', 'Your first two moves of each game'],
    ['mid', 'Middle game', 'Still in contact, not yet bearing off'],
    ['boc', 'Bearing off, contact', 'All your checkers home, theirs not all past'],
    ['race', 'Race', 'No contact left, not all home yet'],
    ['bo', 'Bearing off', 'No contact, all your checkers home']
  ];
  const SITS = [
    ['anchor', 'Holding an anchor', 'You own a point in their home board'],
    ['bar', 'Entering from the bar', 'You had a checker on the bar'],
    ['dbl', 'Rolled doubles', ''],
    ['ahead', 'Leading the race', 'Fewer pips than them before your roll'],
    ['behind', 'Trailing the race', 'More pips than them before your roll']
  ];
  const SCORES = [
    ['money', 'Single games (money)', ''],
    ['crawford', 'Crawford game', ''],
    ['postc', 'Post-Crawford', 'One player 1-away, after the Crawford game'],
    ['dmp', 'Double match point', 'Both 1-away'],
    ['2away', '2-away', 'You or they need 2 points']
  ];
  const CHOICES = [
    ['hit', 'Hitting', 'hit', 'hit'],
    ['hit2', 'Hitting two checkers', 'hit two', 'hit two'],
    ['mk5', 'Making your 5-point', 'made your 5-point', 'made it'],
    ['mk7', 'Making your bar point', 'made your bar point', 'made it'],
    ['mkH', 'Making a home-board point', 'made a new home-board point', 'made one'],
    ['mkA', 'Making an anchor', 'made an anchor in their board', 'made one'],
    ['brk', 'Breaking a point', 'broke a point', 'broke one'],
    ['back', 'Moving a back checker', 'moved a checker out of their home board', 'moved one']
  ];
  const CUBE = [
    ['missT', 'Missed double (they should take)', 'd'],
    ['missP', 'Missed double (they should pass)', 'd'],
    ['early', 'Doubled too soon', 'd'],
    ['toogood', 'Doubled when too good', 'd'],
    ['wtake', 'Wrong take', 't'],
    ['wpass', 'Wrong pass', 't']
  ];
  const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year'], ['all', 'All time']];

  let F = Object.assign({ period: '30', opp: 'all', mode: 'all', fmt: 'all', cube: 'all' }, Store.get('statsFilter', {}));
  let all = [], games = [], dec = [];

  /* ---------- helpers ---------- */
  const pr = (loss, n) => n ? 500 * loss / n : null;
  const f1 = (x) => x == null ? '–' : x.toFixed(1);
  const pc = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
  const sgn = (x, d = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(d);
  const day = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  function agg(ds) {
    let loss = 0, mist = 0, bl = 0;
    for (const d of ds) { loss += d.l; if (d.l >= MIST) mist++; if (d.l >= SKILL.blunder) bl++; }
    return { n: ds.length, loss, mist, bl, pr: pr(loss, ds.length) };
  }
  function pass(g) {
    if (F.period !== 'all' && g.t < Date.now() - (+F.period) * 864e5) return false;
    if (F.opp === 'bot' && g.opp !== 'bot') return false;
    if (F.opp === 'friend' && g.opp !== 'friend') return false;
    if (/^L\d$/.test(F.opp) && !(g.opp === 'bot' && g.lvl === +F.opp.slice(1))) return false;
    if (F.mode !== 'all' && (g.opp === 'friend' || g.mode !== F.mode)) return false;
    if (F.fmt === 'money' && g.mt) return false;
    if (F.fmt === 'match' && !g.mt) return false;
    if (F.cube === 'on' && !g.cube) return false;
    if (F.cube === 'off' && g.cube) return false;
    return true;
  }
  // back-links for the screen only: not enumerable, so they never reach a backup or the database
  function decOf(gs) {
    const out = [];
    for (const g of gs) g.dec.forEach((d, i) => { Object.defineProperty(d, '_g', { value: g, configurable: true, writable: true }); Object.defineProperty(d, '_i', { value: i, configurable: true, writable: true }); out.push(d); });
    return out;
  }
  function select() {
    games = all.filter(pass).sort((a, b) => a.t - b.t);
    dec = decOf(games);
  }
  // for the home screen: last 30 days (or all time if nothing that recent), and practice counts over everything
  async function summary() {
    await History.backfill().catch(() => 0);
    const gs = [...(await History.all()).values()].sort((a, b) => a.t - b.t);
    const recent = gs.filter(g => g.t >= Date.now() - 30 * 864e5), use = recent.length ? recent : gs;
    let l = 0, n = 0, won = 0;
    for (const g of use) { l += g.me.lc + g.me.lu; n += g.me.nc + g.me.nu; if (g.res.w === 0) won++; }
    const sp = gs.slice(-20).map(g => { const k = g.me.nc + g.me.nu; return k ? pr(g.me.lc + g.me.lu, k) : null; }).filter(x => x != null);
    const now = Date.now(); let pool = 0, due = 0, cpool = 0, cdue = 0;
    for (const g of gs) for (const d of g.dec) {
      const ready = !d.tr || d.tr.due <= now;
      if (practicable(d)) { pool++; if (ready) due++; } else if (cubePract(d)) { cpool++; if (ready) cdue++; }
    }
    return { total: gs.length, n: use.length, period: recent.length ? '30' : 'all', won, pr: pr(l, n), spark: sp, pool, due, cpool, cdue };
  }

  /* ---------- open / close ---------- */
  async function open() {
    let el = $('#stats');
    if (!el) { el = document.createElement('div'); el.id = 'stats'; el.className = 'sx'; document.body.appendChild(el); }
    el.hidden = false;
    el.innerHTML = `<div class="sxh"><button class="iconbtn" id="sxBack" type="button" aria-label="Back">${ICON.back}</button><h1>Your stats</h1><div class="spacer"></div></div><div class="sxb"><p class="muted" style="padding:24px">Loading…</p></div>`;
    $('#sxBack').onclick = close;
    await History.backfill().catch(() => 0);
    all = [...(await History.all()).values()];
    render();
  }
  function close() { const el = $('#stats'); if (el) { el.hidden = true; el.innerHTML = ''; } }
  const isOpen = () => { const el = $('#stats'); return !!(el && !el.hidden); };

  /* ---------- screen ---------- */
  function sel(id, opts, v) { return `<select class="sel" id="${id}">${opts.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`; }
  function render() {
    select();
    const lv = [...new Set(all.filter(g => g.opp === 'bot' && g.lvl).map(g => g.lvl))].sort();
    const oppOpts = [['all', 'All opponents'], ['bot', 'Bot (all levels)']].concat(lv.map(l => ['L' + l, 'Bot · ' + ((LEVELS.find(x => x.v === l) || {}).name || l)])).concat([['friend', 'Friends']]);
    const el = $('#stats');
    const nDue = practicePool().filter(d => !d.tr || d.tr.due <= Date.now()).length;
    el.innerHTML = `<div class="sxh">
        <button class="iconbtn" id="sxBack" type="button" aria-label="Back">${ICON.back}</button>
        <h1>Your stats</h1><div class="spacer"></div>
        <button class="btnx primary sm" id="sxPractice" type="button" ${practicePool().length ? '' : 'disabled'}>Practise${nDue ? ` <span class="pill">${nDue}</span>` : ''}</button>
      </div>
      <div class="sxf">${sel('fPeriod', PERIODS, F.period)}${sel('fOpp', oppOpts, F.opp)}${sel('fMode', [['all', 'Normal & tutor'], ['normal', 'Normal'], ['tutor', 'Tutor']], F.mode)}${sel('fFmt', [['all', 'Games & matches'], ['money', 'Single games'], ['match', 'Matches']], F.fmt)}${sel('fCube', [['all', 'Cube on & off'], ['on', 'Cube on'], ['off', 'Cube off']], F.cube)}</div>
      <div class="sxb" id="sxBody">${games.length ? body() : empty()}</div>`;
    $('#sxBack').onclick = close;
    $('#sxPractice').onclick = () => practice(null);
    const bind = (id, k) => { $('#' + id).onchange = (e) => { F[k] = e.target.value; Store.set('statsFilter', F); const st = $('#sxBody').scrollTop; render(); $('#sxBody').scrollTop = st; }; };
    bind('fPeriod', 'period'); bind('fOpp', 'opp'); bind('fMode', 'mode'); bind('fFmt', 'fmt'); bind('fCube', 'cube');
    el.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => examples(b.dataset.ex));
    el.querySelectorAll('[data-pr]').forEach(b => b.onclick = () => practice(b.dataset.pr));
    wireBackup();
  }
  function empty() {
    return `<div class="sxc"><h2>No games yet${all.length ? ' for these filters' : ''}</h2>
      <p class="muted">${all.length ? 'Try a longer period or fewer filters.' : 'Every game you finish is added here once its analysis is done. Your stats build up from there.'}</p></div>${backupCard()}`;
  }
  function body() {
    return [overview(), prChart(), luckChart(), leaks(), table('Game phase', 'Every checker play with a real choice falls in exactly one phase.', PHASES, d => d.k === 'm', (d, k) => d.ph === k),
      table('Situations', 'These overlap: one decision can be in several.', SITS, d => d.k === 'm', (d, k) => d.t.includes(k)),
      table('Score', 'Checker plays and cube decisions together.', SCORES, () => true, (d, k) => d.t.includes(k)),
      choices(), risk(), cube(), habits(), practiceCard(), backupCard()].join('');
  }

  /* ---------- overview ---------- */
  function overview() {
    const n = games.length, won = games.filter(g => g.res.w === 0).length;
    let lc = 0, nc = 0, lu = 0, nu = 0, luck = 0, net = 0, pts = 0, bl = 0;
    for (const g of games) { lc += g.me.lc; nc += g.me.nc; lu += g.me.lu; nu += g.me.nu; luck += g.me.luck; net += g.me.luck - g.op.luck; pts += g.res.w === 0 ? g.res.p : -g.res.p; bl += g.me.cnt[2]; }
    const all_ = pr(lc + lu, nc + nu);
    const tile = (v, l, sub) => `<div class="tile"><div class="v num">${v}</div><div class="l">${l}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;
    return `<div class="sxc"><div class="tiles">
      ${tile(n, n === 1 ? 'game' : 'games', `${won} won · ${n - won} lost`)}
      ${tile(pc(won, n), 'won', `${sgn(pts, 0)} points overall`)}
      ${tile(f1(all_), 'PR', prLabel(all_) || '')}
      ${tile(f1(pr(lc, nc)), 'checker PR', `${nc} plays`)}
      ${tile(f1(pr(lu, nu)), 'cube PR', `${nu} cube decisions`)}
      ${tile(n ? sgn(luck / n) : '–', 'luck per game', 'points, vs an average roll')}
      ${tile(n ? (bl / n).toFixed(2) : '–', 'blunders per game', `${bl} in all`)}
    </div><p class="muted small">PR here is over every decision in these games (total equity lost ÷ decisions × 500), so long games count for more than short ones.</p></div>`;
  }

  /* ---------- charts ---------- */
  function axisY(max, W, H, pad, fmt) {
    let s = '';
    const step = max > 40 ? 20 : max > 20 ? 10 : 5;
    for (let v = 0; v <= max + 1e-9; v += step) { const y = H - pad.b - (v / max) * (H - pad.t - pad.b); s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}" class="grid"/><text x="${pad.l - 6}" y="${y + 4}" class="ax" text-anchor="end">${fmt ? fmt(v) : v}</text>`; }
    return s;
  }
  function prChart() {
    const pts = games.map(g => ({ g, n: g.me.nc + g.me.nu, l: g.me.lc + g.me.lu })).filter(x => x.n);
    if (pts.length < 2) return '';
    const W = 640, H = 210, pad = { l: 34, r: 12, t: 12, b: 26 };
    const prs = pts.map(x => pr(x.l, x.n));
    const max = Math.max(10, Math.ceil(Math.max(...prs) / 5) * 5);
    const X = (i) => pad.l + (pts.length === 1 ? 0 : i * (W - pad.l - pad.r) / (pts.length - 1));
    const Y = (v) => H - pad.b - Math.min(v, max) / max * (H - pad.t - pad.b);
    // rolling: equity lost ÷ decisions over the last 10 games
    const roll = pts.map((_, i) => { const w = pts.slice(Math.max(0, i - 9), i + 1); return pr(w.reduce((s, x) => s + x.l, 0), w.reduce((s, x) => s + x.n, 0)); });
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="PR per game, with a 10-game average">${axisY(max, W, H, pad)}`;
    s += pts.map((x, i) => `<circle cx="${X(i)}" cy="${Y(prs[i])}" r="${pts.length > 80 ? 2.2 : 3.4}" class="dot"><title>${day(x.g.t)}: PR ${prs[i].toFixed(1)}</title></circle>`).join('');
    s += `<path d="${roll.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join('')}" class="line"/>`;
    s += `<text x="${pad.l}" y="${H - 6}" class="ax">${day(pts[0].g.t)}</text><text x="${W - pad.r}" y="${H - 6}" class="ax" text-anchor="end">${day(pts[pts.length - 1].g.t)}</text></svg>`;
    const last = roll[roll.length - 1];
    return `<div class="sxc"><h2>PR over time</h2><p class="muted small">Dots: each game. Line: the last 10 games together. Lower is better. Latest 10-game PR <b class="num">${f1(last)}</b>.</p>${s}</div>`;
  }
  function luckChart() {
    if (games.length < 2) return '';
    const W = 640, H = 190, pad = { l: 34, r: 12, t: 12, b: 22 };
    const net = games.map(g => g.me.luck - g.op.luck);
    const m = Math.max(0.5, ...net.map(Math.abs));
    const mid = pad.t + (H - pad.t - pad.b) / 2, k = (H - pad.t - pad.b) / 2 / m;
    const bw = (W - pad.l - pad.r) / games.length;
    let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Net luck per game, coloured by result">`;
    s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${mid}" y2="${mid}" class="grid"/><text x="${pad.l - 6}" y="${pad.t + 8}" class="ax" text-anchor="end">${sgn(m, 1)}</text><text x="${pad.l - 6}" y="${H - pad.b}" class="ax" text-anchor="end">${sgn(-m, 1)}</text>`;
    games.forEach((g, i) => {
      const v = net[i], h = Math.max(1, Math.abs(v) * k), x = pad.l + i * bw + bw * 0.15;
      s += `<rect x="${x.toFixed(1)}" y="${(v >= 0 ? mid - h : mid).toFixed(1)}" width="${Math.max(1, bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" class="${g.res.w === 0 ? 'won' : 'lost'}"><title>${day(g.t)}: ${g.res.w === 0 ? 'won' : 'lost'}, net luck ${sgn(v)}</title></rect>`;
    });
    s += `</svg>`;
    const dec_ = games.filter((g, i) => Math.abs(net[i]) > 1e-9);
    const luckierWon = dec_.filter(g => (g.me.luck - g.op.luck > 0) === (g.res.w === 0)).length;
    const total = net.reduce((a, b) => a + b, 0);
    return `<div class="sxc"><h2>Luck and results</h2>
      <p class="muted small">Each bar is one game: how much luckier you were than your opponent, in points (up = you). <span class="key won"></span> won <span class="key lost"></span> lost.</p>${s}
      <p>The luckier player won <b>${luckierWon} of ${dec_.length}</b> games (${pc(luckierWon, dec_.length)}). Your net luck over these games: <b class="num">${sgn(total)}</b> points.</p></div>`;
  }

  /* ---------- where the equity goes ---------- */
  function totalLoss() { return dec.reduce((s, d) => s + d.l, 0); }
  function trend(ds) {
    // earlier half of the games vs the later half; only once there is enough to compare
    const gs = [...new Set(ds.map(d => d._g))];
    if (gs.length < 6 || ds.length < 30) return '';
    const cut = new Set(gs.slice(0, Math.floor(gs.length / 2)));
    const a = agg(ds.filter(d => cut.has(d._g))), b = agg(ds.filter(d => !cut.has(d._g)));
    if (a.n < 10 || b.n < 10) return '';
    const better = b.pr < a.pr;
    return `<span class="trend ${better ? 'up' : 'down'}">earlier ${f1(a.pr)} → recent ${f1(b.pr)}</span>`;
  }
  function groupsAll() {
    const g = [];
    for (const [k, l] of PHASES) g.push({ id: 'ph:' + k, label: l, ds: dec.filter(d => d.k === 'm' && d.ph === k), checker: true });
    for (const [k, l] of SITS) g.push({ id: 't:' + k, label: l, ds: dec.filter(d => d.k === 'm' && d.t.includes(k)), checker: true });
    g.push({ id: 'cube:d', label: 'Doubling decisions', ds: dec.filter(d => d.k === 'c' && d.r === 'd') });
    g.push({ id: 'cube:t', label: 'Take or pass decisions', ds: dec.filter(d => d.k === 'c' && d.r === 't') });
    return g;
  }
  const groupById = (id) => {
    if (id.startsWith('ch:')) { const [, k, w] = id.split(':'); const c = CHOICES.find(x => x[0] === k); return { id, label: c[1], checker: true, ds: dec.filter(d => d.k === 'm' && contactPh(d) && (w === 'miss' ? d.fb.includes(k) && !d.fp.includes(k) : !d.fb.includes(k) && d.fp.includes(k))) }; }
    if (id.startsWith('risk:')) { const w = id.slice(5); return { id, label: w === 'more' ? 'Left more shots than best' : 'Left fewer shots than best', checker: true, ds: riskDs().filter(d => w === 'more' ? d.sh[0] > d.sh[1] : d.sh[0] < d.sh[1]) }; }
    if (id.startsWith('ck:')) { const k = id.slice(3); return { id, label: CUBE.find(c => c[0] === k)[1], ds: dec.filter(d => d.k === 'c' && d.kind === k) }; }
    if (id.startsWith('sc:')) { const k = id.slice(3); return { id, label: SCORES.find(c => c[0] === k)[1], checker: true, ds: dec.filter(d => d.t.includes(k)) }; }
    return groupsAll().find(g => g.id === id);
  };
  const contactPh = (d) => d.ph === 'open' || d.ph === 'mid' || d.ph === 'boc';
  function leaks() {
    const T = totalLoss(), N = dec.length;
    if (!N || T <= 0) return '';
    const overall = pr(T, N);
    const chk = dec.filter(d => d.k === 'm'), cub = dec.filter(d => d.k === 'c');
    const base = { m: agg(chk).pr, c: agg(cub).pr };
    const top = groupsAll().map(g => ({ ...g, a: agg(g.ds) })).filter(g => g.a.n >= 5 && g.a.loss > 0)
      .sort((x, y) => y.a.loss - x.a.loss).slice(0, 3);
    if (!top.length) return '';
    return `<div class="sxc"><h2>Where your equity goes</h2>
      <p class="muted small">The three situations where you gave away the most equity in total (they can overlap). Your PR across everything: <b class="num">${f1(overall)}</b>.</p>
      <div class="leaks">${top.map((g, i) => `<div class="leak">
        <div class="lt"><span class="rank">${i + 1}</span><b>${esc(g.label)}</b></div>
        <div class="big num">${pc(g.a.loss, T)}</div><div class="muted small">of your equity lost, from ${pc(g.a.n, N)} of your decisions</div>
        <div class="kv3"><span>PR here</span><b class="num">${f1(g.a.pr)}</b><span>${g.checker ? 'All your checker plays' : 'All your cube decisions'}</span><b class="num">${f1(g.checker ? base.m : base.c)}</b><span>Mistakes</span><b class="num">${g.a.mist} of ${g.a.n}</b></div>
        ${trend(g.ds)}
        <div class="row">${g.a.mist ? `<button class="btnx sm" data-ex="${g.id}">Examples</button>` : ''}${g.ds.some(d => d.l >= MIST) ? `<button class="btnx sm" data-pr="${g.id}">Practise</button>` : ''}</div>
      </div>`).join('')}</div></div>`;
  }
  function table(title, note, rows, base, inG) {
    const T = totalLoss();
    const ds0 = dec.filter(base);
    const rs = rows.map(([k, l, n]) => ({ k, l, n, ds: ds0.filter(d => inG(d, k)) })).filter(r => r.ds.length);
    if (!rs.length) return '';
    const maxShare = Math.max(...rs.map(r => agg(r.ds).loss / (T || 1)), 0.01);
    const prefix = title === 'Game phase' ? 'ph:' : title === 'Situations' ? 't:' : 'sc:';
    return `<div class="sxc"><h2>${title}</h2><p class="muted small">${note} Mistake = losing ${MIST.toFixed(2)} or more.</p>
      <div class="tbl"><div class="th"><span></span><span>Decisions</span><span>PR</span><span>Mistakes</span><span>Share of equity lost</span></div>
      ${rs.map(r => { const a = agg(r.ds), sh = T ? a.loss / T : 0; return `<div class="tr" ${a.mist ? `data-ex="${prefix + r.k}" role="button" tabindex="0"` : ''}>
        <span><b>${esc(r.l)}</b>${r.n ? `<i>${esc(r.n)}</i>` : ''}</span><span class="num">${a.n}</span><span class="num">${f1(a.pr)}</span><span class="num">${a.mist ? `${a.mist} (${pc(a.mist, a.n)})` : '0'}</span>
        <span class="bar"><i style="width:${(100 * sh / maxShare).toFixed(1)}%"></i><b class="num">${pc(a.loss, T)}</b></span></div>`; }).join('')}
      </div></div>`;
  }
  function choices() {
    const ds = dec.filter(d => d.k === 'm' && contactPh(d) && d.fb && d.fp);
    if (ds.length < 5) return '';
    const rows = CHOICES.map(([k, l, did]) => {
      const yes = ds.filter(d => d.fb.includes(k)), no = ds.filter(d => !d.fb.includes(k));
      const yesYou = yes.filter(d => d.fp.includes(k)).length, noYou = no.filter(d => d.fp.includes(k)).length;
      if (!yes.length && !noYou) return '';
      const missL = yes.filter(d => !d.fp.includes(k)).reduce((s, d) => s + d.l, 0), extraL = no.filter(d => d.fp.includes(k)).reduce((s, d) => s + d.l, 0);
      return `<div class="ch"><b>${l}</b>
        <div class="cr" ${yes.length - yesYou ? `data-ex="ch:${k}:miss" role="button" tabindex="0"` : ''}><span>When the best play ${did}: you did too in <b class="num">${yesYou} of ${yes.length}</b></span><span class="num muted">${yes.length - yesYou ? `missed ${yes.length - yesYou}, cost ${missL.toFixed(2)}` : ''}</span></div>
        <div class="cr" ${noYou ? `data-ex="ch:${k}:extra" role="button" tabindex="0"` : ''}><span>When it didn’t: you did anyway in <b class="num">${noYou} of ${no.length}</b></span><span class="num muted">${noYou ? `cost ${extraL.toFixed(2)}` : ''}</span></div></div>`;
    }).join('');
    return `<div class="sxc"><h2>Move choices</h2><p class="muted small">Your play compared with the best play, in positions with contact (${ds.length} decisions). “Cost” is the equity lost in those decisions. Tap a line for examples.</p><div class="chs">${rows}</div></div>`;
  }
  const riskDs = () => dec.filter(d => d.k === 'm' && contactPh(d) && d.l >= MIST && d.sh);
  function risk() {
    const ds = riskDs();
    if (ds.length < 3) return '';
    const more = ds.filter(d => d.sh[0] > d.sh[1]), fewer = ds.filter(d => d.sh[0] < d.sh[1]), same = ds.length - more.length - fewer.length;
    const avg = (xs) => xs.length ? (xs.reduce((s, d) => s + Math.abs(d.sh[0] - d.sh[1]), 0) / xs.length).toFixed(1) : '0';
    const gp = ds.filter(d => d.pp && d.pb);
    const g1 = gp.filter(d => d.pb[1] - d.pp[1] >= 0.01), g2 = gp.filter(d => d.pp[3] - d.pb[3] >= 0.01), g3 = gp.filter(d => d.pb[0] - d.pp[0] >= 0.01);
    const L = (xs) => xs.reduce((s, d) => s + d.l, 0).toFixed(2);
    return `<div class="sxc"><h2>Risk and gammons</h2><p class="muted small">Your ${ds.length} mistakes in positions with contact, compared with the best play. Shots = how many of their 36 rolls hit a checker of yours.</p>
      <div class="split">
        <div class="sp" ${more.length ? 'data-ex="risk:more" role="button" tabindex="0"' : ''}><div class="big num">${more.length}</div><div>left <b>more shots</b> than the best play <span class="muted">(by ${avg(more)} on average · cost ${L(more)})</span></div></div>
        <div class="sp" ${fewer.length ? 'data-ex="risk:fewer" role="button" tabindex="0"' : ''}><div class="big num">${fewer.length}</div><div>left <b>fewer shots</b> than the best play <span class="muted">(by ${avg(fewer)} · cost ${L(fewer)})</span></div></div>
        <div class="sp"><div class="big num">${same}</div><div>left the same number</div></div>
      </div>
      ${gp.length ? `<p class="muted small" style="margin-top:14px">From the engine’s win and gammon chances for each move (differences of 1 percentage point or more):</p>
      <div class="kv4"><span>Won fewer gammons than the best play</span><b class="num">${g1.length} of ${gp.length}</b><span>Risked more gammon losses</span><b class="num">${g2.length} of ${gp.length}</b><span>Won fewer games</span><b class="num">${g3.length} of ${gp.length}</b></div>` : ''}</div>`;
  }
  function cube() {
    const dd = dec.filter(d => d.k === 'c' && d.r === 'd'), tt = dec.filter(d => d.k === 'c' && d.r === 't');
    if (!dd.length && !tt.length) return '';
    const a = agg(dd), b = agg(tt);
    const first = agg(dec.filter(d => d.k === 'c' && d.cv === 1)), re = agg(dec.filter(d => d.k === 'c' && d.cv > 1));
    const row = ([k, l, r]) => { const xs = dec.filter(d => d.k === 'c' && d.kind === k); const base = r === 'd' ? dd.length : tt.length; return `<div class="tr" ${xs.length ? `data-ex="ck:${k}" role="button" tabindex="0"` : ''}><span><b>${l}</b></span><span class="num">${xs.length} of ${base}</span><span class="num">${xs.length ? xs.reduce((s, d) => s + d.l, 0).toFixed(2) : '–'}</span></div>`; };
    return `<div class="sxc"><h2>Cube</h2>
      <div class="tiles">
        <div class="tile"><div class="v num">${f1(a.pr)}</div><div class="l">PR doubling</div><div class="s">${a.n} decisions</div></div>
        <div class="tile"><div class="v num">${f1(b.pr)}</div><div class="l">PR taking</div><div class="s">${b.n} decisions</div></div>
        <div class="tile"><div class="v num">${f1(first.pr)}</div><div class="l">PR, first double</div><div class="s">${first.n} decisions</div></div>
        <div class="tile"><div class="v num">${f1(re.pr)}</div><div class="l">PR, redoubles</div><div class="s">${re.n} decisions</div></div>
      </div>
      <div class="tbl t3"><div class="th"><span>Wrong decision</span><span>How often</span><span>Equity lost</span></div>${CUBE.map(row).join('')}</div>
      <p class="muted small">“Doubled when too good”: the engine would have played on for a gammon. Doubling decisions only count where doubling was close or you got it wrong, as in the analysis.</p></div>`;
  }
  function habits() {
    const ds = dec.filter(d => d.k === 'm' && d.ms);
    const B = [[0, 5e3, 'Under 5 s'], [5e3, 15e3, '5–15 s'], [15e3, 30e3, '15–30 s'], [30e3, 1e9, 'Over 30 s']];
    const tut = dec.filter(d => d.k === 'm' && d.tu && d.tu.stop);
    const re = tut.filter(d => d.tu.re), found = re.filter(d => d.tu.found === 1);
    if (ds.length < 10 && !tut.length) return '';
    return `<div class="sxc"><h2>Habits</h2>
      ${ds.length >= 10 ? `<p class="muted small">How long you took over each checker play (from when you could move to pressing Done), and how well those plays went.</p>
      <div class="tbl t4"><div class="th"><span>Thinking time</span><span>Plays</span><span>PR</span><span>Mistakes</span></div>
      ${B.map(([lo, hi, l]) => { const xs = ds.filter(d => d.ms >= lo && d.ms < hi); const a = agg(xs); return xs.length ? `<div class="tr"><span><b>${l}</b></span><span class="num">${a.n}</span><span class="num">${f1(a.pr)}</span><span class="num">${pc(a.mist, a.n)}</span></div>` : ''; }).join('')}</div>` : ''}
      ${tut.length ? `<p style="margin-top:14px">The tutor stopped you <b>${tut.length}</b> time${tut.length === 1 ? '' : 's'}. You reassessed <b>${re.length}</b> and found the best play on the second try in <b>${found.length} of ${re.length}</b>.</p>` : ''}</div>`;
  }

  /* ---------- examples ---------- */
  function boardHTML(d, opts = {}) {
    const me = History.dec(d.b.slice(0, 25)), opp = History.dec(d.b.slice(25));
    const st = { b: [me, opp], cubeOn: false };
    if (d.k === 'c' && d.c) Object.assign(st, { cubeOn: true, cube: d.c.cv, owner: d.c.ow === -1 ? -1 : (d.c.ow === 1) === (d.r === 'd') ? 0 : 1 });
    if (d.k === 'm') { st.dice = d.d; st.diceP = 0; if (!opts.plain) st.compare = { p: 0, played: d.pl, best: d.be }; }
    return staticBoardSVG(st, { flip: Settings.flip, humanLight: Settings.humanLight, label: 'Your move (gold) and the best move (green)' });
  }
  function exItem(d) {
    const me = History.dec(d.b.slice(0, 25)), opp = History.dec(d.b.slice(25)), g = d._g;
    const when = `${day(g.t)} · ${g.opp === 'friend' ? 'vs ' + esc(g.name || 'friend') : 'vs bot'}${g.mt ? ` · ${g.mt}-pt` : ''}`;
    if (d.k === 'm') return `<div class="ex"><div class="mini">${boardHTML(d)}</div><div class="exi">
      <div class="exh">${UI.chipFor(d.l)}<span class="num">−${d.l.toFixed(3)}</span><span class="muted small">${when}</span></div>
      <div class="ln"><span class="k amber">You</span><span class="num">${d.d.join('-')}: ${esc(R.notation(me, opp, d.pl))}</span></div>
      <div class="ln"><span class="k green">Best</span><span class="num">${esc(R.notation(me, opp, d.be))}</span></div>
      <div class="muted small">Shots left: yours ${d.sh[0]}, best ${d.sh[1]}</div></div></div>`;
    const names = { nodouble: 'No double', double: 'Double', take: 'Take', pass: 'Pass' };
    const right = cubeRight(d);
    return `<div class="ex"><div class="mini">${boardHTML(d, { plain: true })}</div><div class="exi">
      <div class="exh">${UI.chipFor(d.l)}<span class="num">−${d.l.toFixed(3)}</span><span class="muted small">${when}</span></div>
      <div class="ln"><span class="k amber">You</span><span>${names[d.a] || d.a}${d.cv > 1 ? ` (cube at ${d.cv})` : ''}</span></div>
      <div class="ln"><span class="k green">Right</span><span>${right}</span></div>
      <div class="muted small num">No double ${d.eq[0].toFixed(3)} · Double/take ${d.eq[1].toFixed(3)} · Double/pass ${d.eq[2].toFixed(3)}</div></div></div>`;
  }
  function examples(id) {
    const g = groupById(id); if (!g) return;
    const xs = g.ds.filter(d => d.l >= MIST).sort((a, b) => b.l - a.l).slice(0, 12);
    if (!xs.length) return;
    const card = UI.openCard(`<h2>${esc(g.label)}</h2><p class="sub">Your ${xs.length === 1 ? 'mistake' : `${xs.length} biggest mistakes`} here, largest first.${g.checker ? ' Gold: your move. Green: the best move. Pale: what both did.' : ''}</p>
      <div class="exs">${xs.map(exItem).join('')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btnx" id="exPr">Practise these</button><button class="btnx primary" id="exOk">Close</button></div>`, { wide: true });
    card.querySelector('#exOk').onclick = () => UI.closeCard();
    const p = card.querySelector('#exPr'); if (p) p.onclick = () => { UI.closeCard(true); practice(id); };
  }

  /* ---------- practice ---------- */
  const practicable = (d) => d.k === 'm' && d.l >= MIST && d.b && d.be && d.be.length;
  const cubePract = (d) => d.k === 'c' && d.l >= MIST && d.b && d.c && d.eq;
  const isCubeId = (id) => !!id && (id === 'cube' || id.startsWith('cube:') || id.startsWith('ck:'));
  function practicePool(id, src) {
    let ds = (src || dec).filter(isCubeId(id) ? cubePract : practicable);
    if (id === 'cube') return ds;
    if (id) { const g = groupById(id); const set = new Set(g ? g.ds : []); ds = ds.filter(d => set.has(d)); }
    return ds;
  }
  const BOX_DAYS = [0, 1, 3, 7, 21];
  let run = null;
  async function practice(id, opts = {}) {
    if (Game.M && Game.M.opp === 'friend' && !Game.M.over) { UI.toast('Finish your game with your friend first'); return; }
    const now = Date.now();
    let src = null;
    if (opts.all) { all = [...(await History.all()).values()]; src = decOf(all.slice().sort((a, b) => a.t - b.t)); }
    const pool = practicePool(id, src);
    if (!pool.length) { UI.toast('No mistakes to practise here yet'); return; }
    const due = pool.filter(d => !d.tr || d.tr.due <= now).sort((a, b) => b.l - a.l);
    const later = pool.filter(d => d.tr && d.tr.due > now).sort((a, b) => a.tr.due - b.tr.due);
    const list = due.concat(later).slice(0, 10);
    const label = id === 'cube' ? 'Cube' : id ? (groupById(id) || {}).label : null;
    close();
    run = { list, i: 0, good: 0, done: 0, stop: false, label };
    while (run && !run.stop && run.i < run.list.length) {
      const d = run.list[run.i];
      const r = await (d.k === 'c' ? cubePuzzle : puzzle)(d, run.i, run.list.length, label);
      if (!run || run.stop) break;
      if (r === 'again') continue;
      run.i++;
    }
    if (run && !run.stop) practiceDone();
  }
  function grade(d, ok) {
    const box = ok ? Math.min(4, ((d.tr && d.tr.box) || 0) + 1) : 0;
    const tr = { box, due: Date.now() + BOX_DAYS[box] * 864e5, n: ((d.tr && d.tr.n) || 0) + 1, ok: ((d.tr && d.tr.ok) || 0) + (ok ? 1 : 0), last: Date.now() };
    d.tr = tr;
    History.setPractice(d._g.id, d._i, tr).catch(() => { });
    run.done++; if (ok) run.good++;
  }
  // A cube decision: the real position, score and cube. Graded with the engine's own numbers from the game.
  const CUBE_NAMES = { nodouble: 'No double', double: 'Double', take: 'Take', pass: 'Pass' };
  const cubeRight = (d) => d.r === 't' ? (d.eq[1] <= d.eq[2] ? 'take' : 'pass') : { nd: d.eq[1] > d.eq[2] && d.eq[2] <= d.eq[0] && d.eq[0] > 0 ? 'no double (too good)' : 'no double', dt: 'double, take', dp: 'double, pass' }[d.right];
  function cubeLossOf(d, a) {
    const [nd, dt, dp] = d.eq, dbl = Math.min(dt, dp);
    return Math.max(0, a === 'double' ? Math.max(nd, dbl) - dbl : a === 'nodouble' ? Math.max(nd, dbl) - nd : a === 'take' ? dt - dbl : dp - dbl);
  }
  function scoreLine(d) {
    const c = d.c, mine = d.r === 'd', me = mine ? c.s[0] : c.s[1], op = mine ? c.s[1] : c.s[0];
    return (c.mt ? `${c.mt}-point match, you ${me}, them ${op}` : `Single game${c.j ? ', Jacoby rule' : ''}`) + ` · cube ${c.cv === 1 && c.ow === -1 ? 'not turned yet' : 'at ' + c.cv}`;
  }
  function cubePuzzle(d, i, n, label) {
    const info = `Practice ${i + 1} of ${n}${label ? ' · ' + label : ''} · from ${day(d._g.t)}`;
    if (!Game.startCubeDrill({ b: d.b, c: d.c, r: d.r, info })) { run = null; return Promise.resolve('stop'); }
    const opts = d.r === 'd' ? ['double', 'nodouble'] : ['take', 'pass'];
    return new Promise(resolve => {
      const wire = (t, cb) => { t.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.c === 'stop') { stopPractice(); resolve('stop'); return; } cb(b.dataset.c); }; };
      const t = UI.banner(`<div class="thead"><span class="chip plain num">${i + 1} of ${n}</span><span class="title">${d.r === 'd' ? 'Your roll. Double?' : `They double to ${d.c.cv * 2}. Take?`}</span></div>
        <div class="tmsg">${scoreLine(d)}.</div>
        <div class="actions">${opts.map(o => `<button class="btnx primary" data-c="${o}">${CUBE_NAMES[o]}</button>`).join('')}<button class="btnx" data-c="stop">Stop</button></div>`);
      wire(t, (a) => {
        const loss = cubeLossOf(d, a), ok = loss < MIST;
        grade(d, ok);
        const v = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(3);
        const head = loss < 0.0005 ? '<span class="chip good">Right</span><span class="title">You found it</span>'
          : ok ? `<span class="chip good">Fine</span><span class="title">Very close</span><span class="chip plain num">${fmtLoss(loss)}</span>`
          : `${UI.chipFor(loss)}<span class="title">Not right</span><span class="chip plain num">${fmtLoss(loss)}</span>`;
        const t2 = UI.banner(`<div class="thead">${head}</div>
          <div class="tmsg">Right: <b>${cubeRight(d)}</b>. In the game you chose <b>${CUBE_NAMES[d.a].toLowerCase()}</b> (${fmtLoss(d.l)}). ${Why.cubeText(d)}<br><span class="num small">${d.r === 'd' ? 'For you' : 'For them'}: no double ${v(d.eq[0])} · take ${v(d.eq[1])} · pass ${v(d.eq[2])}</span></div>
          <div class="actions">${!ok ? '<button class="btnx" data-c="again">Try again</button>' : ''}<button class="btnx primary" data-c="next">${i + 1 < n ? 'Next position' : 'Finish'}</button><button class="btnx" data-c="stop">Stop</button></div>`);
        wire(t2, (c) => { UI.hideBanner(); resolve(c); });
      });
    });
  }
  async function puzzle(d, i, n, label) {
    const me = History.dec(d.b.slice(0, 25)), opp = History.dec(d.b.slice(25));
    const info = `Practice ${i + 1} of ${n}${label ? ' · ' + label : ''} · from ${day(d._g.t)}`;
    UI.toast(`Find the best play for ${d.d.join('-')}`);
    const res = await Game.startDrill({ b: d.b, d: d.d, c: d.c, lv: d.lv, info });
    if (!res || !run || run.stop) { run = null; return 'stop'; }
    if (res.error) { UI.toast('Couldn’t check that move'); return 'next'; }
    const loss = res.loss, ok = loss < MIST;
    // spaced repetition: right -> see it later and later; wrong -> again next session
    grade(d, ok);
    const mine = R.notation(me, opp, res.played), best = R.notation(me, opp, res.best), orig = R.notation(me, opp, d.pl);
    const isBest = History.samePos(me, opp, res.played, res.best);
    const head = isBest ? `<span class="chip good">Best play</span><span class="title">You found it</span>`
      : ok ? `<span class="chip good">Fine</span><span class="title">Not a mistake</span><span class="chip plain num">${fmtLoss(loss)}</span>`
      : `${UI.chipFor(loss)}<span class="title">Not the best play</span><span class="chip plain num">${fmtLoss(loss)}</span>`;
    return new Promise(resolve => {
      const show = (second) => {
        const t = UI.banner(`<div class="thead">${head}</div>
          <div class="tmsg">You played <b class="num">${esc(mine)}</b>${isBest ? '' : `; best is <b class="num">${esc(best)}</b>`}. ${History.samePos(me, opp, res.played, d.pl) ? 'Same as you played in the game.' : `In the game you played <span class="num">${esc(orig)}</span> (${fmtLoss(d.l)}).`}</div>
          <div class="actions">${!isBest && !second ? '<button class="btnx" data-c="show">Show both</button>' : ''}${!ok ? '<button class="btnx" data-c="again">Try again</button>' : ''}<button class="btnx primary" data-c="next">${i + 1 < n ? 'Next position' : 'Finish'}</button><button class="btnx" data-c="stop">Stop</button></div>`);
        t.onclick = async (e) => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.c === 'show') { t.querySelectorAll('button').forEach(x => x.disabled = true); await Game.drillShowBest(res); show(true); return; }
          UI.hideBanner();
          if (b.dataset.c === 'stop') { stopPractice(); resolve('stop'); return; }
          resolve(b.dataset.c);
        };
      };
      show(false);
    });
  }
  function practiceDone() {
    const r = run; run = null;
    const card = UI.openCard(`<h2>Practice done</h2><p class="sub">You got it right (losing less than ${MIST.toFixed(2)}) in <b>${r.good} of ${r.done}</b> position${r.done === 1 ? '' : 's'}.</p>
      <p class="muted small">Positions you got right come back after longer and longer gaps (1, 3, 7, then 21 days). Ones you missed come back next time.</p>
      <div class="row" style="justify-content:flex-end"><button class="btnx" id="pdStats">Your stats</button><button class="btnx primary" id="pdOk">Back to the game</button></div>`, { dismiss: false });
    card.querySelector('#pdOk').onclick = () => { UI.closeCard(true); Game.endDrill(); };
    card.querySelector('#pdStats').onclick = () => { UI.closeCard(true); Game.endDrill(); setTimeout(open, 50); };
  }
  function stopPractice() {
    if (run) run.stop = true;
    run = null;
    UI.hideBanner();
    Game.endDrill();
  }
  function practiceCard() {
    const pool = practicePool(), now = Date.now(), cp = practicePool('cube');
    if (!pool.length && !cp.length) return '';
    const cdue = cp.filter(d => !d.tr || d.tr.due <= now).length;
    const cube = cp.length ? `<button class="btnx" data-pr="cube">${cdue ? `Practise ${Math.min(10, cdue)} cube decision${Math.min(10, cdue) === 1 ? '' : 's'}` : 'Cube decisions anyway'}</button>` : '';
    if (!pool.length) return `<div class="sxc"><h2>Practice</h2><p>${cp.length} cube mistake${cp.length === 1 ? '' : 's'} from these games can be practised.</p><div class="row">${cube}</div></div>`;
    const due = pool.filter(d => !d.tr || d.tr.due <= now).length, tried = pool.filter(d => d.tr), right = tried.filter(d => d.tr.box > 0).length;
    return `<div class="sxc"><h2>Practice</h2>
      <p>${pool.length} of your checker mistakes${cp.length ? ` and ${cp.length} cube mistake${cp.length === 1 ? '' : 's'}` : ''} from these games can be practised. Checker plays: ${due} ready now${tried.length ? `, ${right} of the ${tried.length} you’ve tried are currently right` : ''}.</p>
      <p class="muted small">Each one is your real position and roll. Play it on the board and the engine grades your answer at the same strength as the original analysis.</p>
      <div class="row"><button class="btnx primary" data-pr="" ${due ? '' : 'disabled'}>Practise ${Math.min(10, due || pool.length)} positions</button>${cube}</div></div>`;
  }

  /* ---------- backup ---------- */
  function backupCard() {
    return `<div class="sxc"><h2>Your history</h2>
      <p class="muted small">${all.length} game${all.length === 1 ? '' : 's'} saved on this device, in this browser. Each place you play (browser, home-screen app, Claude, desktop app) keeps its own. Back up to keep it safe or move it to another device.</p>
      <div class="row"><button class="btnx" id="bkSave">Back up</button><button class="btnx" id="bkLoad">Restore from file</button><input type="file" id="bkFile" accept=".json,.txt,application/json,text/plain" hidden></div></div>`;
  }
  function wireBackup() {
    const s = $('#bkSave'), l = $('#bkLoad'), f = $('#bkFile');
    if (s) s.onclick = async () => {
      const text = await History.exportText(), d = new Date();
      const name = `prime-history-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
      const host = window.claude && window.claude.use ? await window.claude.use('downloads').catch(() => null) : null;
      if (host) { try { await host.save({ filename: name + '.txt', data: text }); UI.toast('Backup saved'); } catch (e) { if (e && e.code !== 'declined') UI.toast('Saving is blocked here'); } return; }
      try {
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        UI.toast('Backup saved');
      } catch (e) { UI.toast('Couldn’t save the backup here'); }
    };
    if (l) l.onclick = () => f.click();
    if (f) f.onchange = async () => {
      const file = f.files && f.files[0]; if (!file) return;
      try { const r = await History.importText(await file.text()); UI.toast(`Restored ${r.added} new game${r.added === 1 ? '' : 's'}`); all = [...(await History.all()).values()]; render(); }
      catch (e) { UI.toast(e.message || 'Couldn’t read that file'); }
      f.value = '';
    };
  }

  return { open, close, isOpen, practice, stopPractice, summary };
})();
