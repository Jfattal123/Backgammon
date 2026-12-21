/* ===================== WHY WAS THIS WRONG ===================== */
// Compares your play with a better one using only things that can be counted on the board (shots, points,
// hits, checkers sent back) and the engine's own win and gammon chances. It reports the differences; it
// doesn't guess at intentions.
const Why = (() => {
  const pct = (x) => (x * 100).toFixed(1) + '%';
  const ptName = (i) => i === 6 ? 'bar point' : `${i + 1}-point`;
  const list = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  function facts(me, opp, pairs) {
    const F = History._.features(me, opp, pairs), sim = R.simulatePairs(me, opp, History.trim(pairs)), after = sim.me;
    const made = [], broke = [];
    for (let i = 23; i >= 0; i--) { if (me[i] < 2 && after[i] >= 2) made.push(i); if (me[i] >= 2 && after[i] < 2) broke.push(i); }
    return { shots: F.shots, blots: F.blots, hits: sim.subs.filter(s => s.hit).length, made, broke, off: R.off(after) - R.off(me) };
  }
  // where the engine says the equity went: 2 x wins, plus gammons and backgammons won and lost
  function split(a, b) {
    return [['wins', 2 * (b[0] - a[0])], ['won', (b[1] - a[1]) + (b[2] - a[2])], ['lost', (a[3] - b[3]) + (a[4] - b[4])]].sort((x, y) => y[1] - x[1]);
  }
  // who: 'you' or 'they'; bn: what the better move is called ('best' or 'move 3')
  function compare(me, opp, played, best, pp, pb, who, bn) {
    const a = facts(me, opp, played), b = facts(me, opp, best), contact = History._.contact(me, opp);
    const mine = who === 'you' ? 'your' : 'their', Mine = who === 'you' ? 'Yours' : 'Theirs', B = bn === 'best' ? 'The best move' : bn[0].toUpperCase() + bn.slice(1);
    const said = [];
    if (pp && pb) {
      const parts = split(pp, pb), what = { wins: ['Games won', 0], won: ['Gammons won', 1], lost: ['Gammons lost', 3] };
      const say = ([k]) => `${pct(pp[what[k][1]])} instead of ${pct(pb[what[k][1]])}`;
      if (parts[0][1] > 0.004) said.push(`The biggest part is ${what[parts[0][0]][0].toLowerCase()}: ${say(parts[0])}.`);
      if (parts[1][1] > 0.004 && parts[1][1] >= parts[0][1] * 0.4) said.push(`${what[parts[1][0]][0]} matter too: ${say(parts[1])}.`);
    }
    if (b.hits > a.hits) said.push(a.hits ? `${B} hits ${b.hits} checkers, ${mine} move hits ${a.hits}.` : `${B} hits${b.hits > 1 ? ' two checkers' : ''}; ${mine} move doesn’t.`);
    if (a.hits > b.hits) said.push(`${Mine} hits${a.hits > 1 && b.hits ? ' more checkers' : ''}; ${B[0].toLowerCase() + B.slice(1)} ${b.hits ? 'hits fewer' : 'doesn’t'}.`);
    const own = (i) => who === 'you' ? `your ${ptName(i)}` : `their ${ptName(i)}`;
    const m1 = b.made.filter(i => !a.made.includes(i)), m2 = a.made.filter(i => !b.made.includes(i));
    const k1 = a.broke.filter(i => !b.broke.includes(i)), k2 = b.broke.filter(i => !a.broke.includes(i));
    if (m1.length) said.push(`${B} makes ${list(m1.map(own))}.`);
    if (m2.length) said.push(`${Mine} makes ${list(m2.map(own))} instead.`);
    if (k1.length) said.push(`${Mine} gives up ${list(k1.map(own))}; ${bn === 'best' ? 'the best move' : bn} keeps ${k1.length > 1 ? 'them' : 'it'}.`);
    if (k2.length) said.push(`${B} gives up ${list(k2.map(own))} and still comes out ahead.`);
    if (contact && a.shots !== b.shots) said.push(a.shots > b.shots ? `${Mine} can be hit by ${a.shots} of 36 rolls, ${bn} by ${b.shots}.` : `${Mine} is hit less often (${a.shots} of 36 rolls against ${b.shots}) but still comes out worse.`);
    if (b.off !== a.off) said.push(`${B} bears off ${b.off}, ${mine} move ${a.off}.`);
    const row = (l, x, y) => x === y ? '' : `<span>${l}</span><b class="num">${x}</b><b class="num">${y}</b>`;
    const rows = (pp && pb ? row('Win', pct(pp[0]), pct(pb[0])) + row('Win a gammon', pct(pp[1]), pct(pb[1])) + row('Lose a gammon', pct(pp[3]), pct(pb[3])) : '')
      + (contact ? row('Rolls that hit', `${a.shots}/36`, `${b.shots}/36`) + row('Single checkers', a.blots, b.blots) : '');
    return { said, html: `<ul>${said.map(s => `<li>${s}</li>`).join('')}</ul>${rows ? `<div class="wt"><i></i><i class="amber">${Mine}</i><i class="green">${bn === 'best' ? 'Best' : bn[0].toUpperCase() + bn.slice(1)}</i>${rows}</div>` : ''}` };
  }
  const v = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(3);
  // d: a cube record { r: 'd' | 't', kind, eq: [no double, double/take, double/pass] (doubler's side), pr }
  function cubeText(d) {
    const [nd, dt, dp] = d.eq;
    const g = d.pr ? ` The doubler wins ${pct(d.pr[0])}, with ${pct(d.pr[1])} gammons.` : '';
    const t = {
      missT: `Doubling was worth ${v(dt)} against ${v(nd)} for waiting, even though they can take.`,
      missP: `They should pass, so doubling wins the current stake at once (${v(dp)}); playing on was worth ${v(nd)}.`,
      early: `They can take: doubling was worth ${v(dt)}, waiting ${v(nd)}.`,
      toogood: `Too good to double: they would pass for ${v(dp)}, and playing on for a gammon was worth ${v(nd)}.`,
      wtake: `Passing loses ${dp.toFixed(3)}; taking loses ${dt.toFixed(3)} on average.`,
      wpass: `Passing loses ${dp.toFixed(3)}; taking ${dt >= 0 ? 'loses only ' + dt.toFixed(3) : 'gains ' + (-dt).toFixed(3)} on average.`
    }[d.kind];
    return t ? t + g : '';
  }
  return { compare, cubeText, facts, split };
})();
if (typeof module !== 'undefined') module.exports = { Why };
