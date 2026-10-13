/**
 * 配置與試算引擎（純函式，不碰 DOM，可在 Node 直接測試）
 */
(function (root) {
  const D = root.ETF_DATA || (typeof require !== 'undefined' ? require('./data.js') : null);

  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  /* ---------------- 1. 建立投組 ---------------- */

  function bondTargetFor({ goal, horizon, risk, categories }) {
    let t = { low: 0.35, medium: 0.15, high: 0 }[risk] ?? 0.15;
    t += { short: 0.30, medium: 0.10, long: 0 }[horizon] ?? 0;
    const goalFloor = { trade: 0.6, global: 0.15 }[goal] ?? 0;
    t = Math.max(t, goalFloor);
    if (categories.includes('bond')) t = Math.max(t, 0.10);
    return clamp(t, 0, 0.9);
  }

  /** 最大餘數法：把權重四捨五入成整數百分比且總和剛好 100 */
  function roundToHundred(entries) {
    const raw = entries.map(([code, w]) => [code, w * 100]);
    const floored = raw.map(([c, v]) => [c, Math.floor(v), v - Math.floor(v)]);
    let left = 100 - floored.reduce((s, [, f]) => s + f, 0);
    floored.sort((a, b) => b[2] - a[2]);
    for (let i = 0; left > 0 && i < floored.length; i++, left--) floored[i][1] += 1;
    return floored.map(([c, f]) => [c, f]).filter(([, f]) => f > 0);
  }

  function buildPortfolio(answers) {
    const { goal, horizon, risk, categories = [] } = answers;
    const strategy = D.STRATEGIES[goal] || D.STRATEGIES.growth;
    const warnings = [];
    const w = { ...strategy.allocations }; // 百分比

    // (a) 類別偏好：作為「傾斜」而非整組取代
    for (const cat of categories) {
      if (cat === 'leveraged' && risk !== 'high') {
        warnings.push('已勾選槓桿型，但風險承受度未選「高」，因此未納入 00631L。');
        continue;
      }
      const present = Object.keys(w).filter(c => D.ETFS[c].cat === cat);
      if (present.length) {
        present.forEach(c => { w[c] += 5 / present.length; });
      } else {
        const pick = (D.CATEGORY_PICKS[cat] || []).find(c => !(c in w));
        if (pick) w[pick] = (cat === 'leveraged' || cat === 'active') ? 10 : 15;
      }
    }

    // (b) 依風險與期間決定債券比重
    const bondTarget = bondTargetFor({ goal, horizon, risk, categories });
    const isBond = c => D.ETFS[c].cls === 'bond';
    if (bondTarget > 0 && !Object.keys(w).some(isBond)) w['00720B'] = 1;
    if (bondTarget === 0) Object.keys(w).filter(isBond).forEach(c => delete w[c]);

    const sumOf = pred => Object.keys(w).filter(pred).reduce((s, c) => s + w[c], 0);
    const bondSum = sumOf(isBond), eqSum = sumOf(c => !isBond(c));
    const norm = {};
    for (const c of Object.keys(w)) {
      norm[c] = isBond(c)
        ? (bondSum ? w[c] / bondSum * bondTarget : 0)
        : (eqSum ? w[c] / eqSum * (1 - bondTarget) : 0);
    }

    // (c) 槓桿型上限 10%
    if (norm['00631L'] > 0.10) {
      const excess = norm['00631L'] - 0.10;
      norm['00631L'] = 0.10;
      const others = Object.keys(norm).filter(c => c !== '00631L' && !isBond(c));
      const os = others.reduce((s, c) => s + norm[c], 0);
      others.forEach(c => { norm[c] += excess * norm[c] / os; });
    }

    // (d) 去掉 3% 以下的零碎部位後重新正規化並取整
    let entries = Object.entries(norm).filter(([, v]) => v >= 0.03);
    const tot = entries.reduce((s, [, v]) => s + v, 0);
    entries = roundToHundred(entries.map(([c, v]) => [c, v / tot]));
    entries.sort((a, b) => b[1] - a[1]);

    const allocations = entries.map(([code, weight]) => ({ code, weight, ...D.ETFS[code] }));

    if (allocations.some(a => a.lev) && horizon === 'long')
      warnings.push('槓桿型 ETF 長期持有有波動耗損，試算已用較高波動度反映，但實際結果可能更差。');
    if (horizon === 'short' && goal !== 'trade')
      warnings.push('持有期不到 1 年，股票部位的結果高度不確定，下方區間比中位數更值得參考。');
    if (goal === 'cashflow' && answers.dividend === 'reinvest')
      warnings.push('目標是現金流但選擇配息再投入：累積期可以這樣做，退休提領期再改為領出。');

    return { strategy, allocations, bondTarget, warnings };
  }

  /* ---------------- 2. 投組統計 ---------------- */

  function adjustedReturn(a, scenarioKey) {
    const s = D.SCENARIOS[scenarioKey] || D.SCENARIOS.base;
    const shift = a.cls === 'bond' ? s.bond : s.equity * (a.lev ? 2 : 1);
    return a.ret + shift;
  }

  function corr(a, b) {
    if (a.code === b.code) return 1;
    const k1 = `${a.cls}|${b.cls}`, k2 = `${b.cls}|${a.cls}`;
    return D.CORRELATION[k1] ?? D.CORRELATION[k2] ?? 0.5;
  }

  function portfolioStats(allocations, scenarioKey = 'base') {
    let ret = 0, yld = 0, variance = 0;
    for (const a of allocations) {
      const wa = a.weight / 100;
      ret += wa * adjustedReturn(a, scenarioKey);
      yld += wa * a.yld;
      for (const b of allocations) variance += wa * (b.weight / 100) * a.vol * b.vol * corr(a, b);
    }
    const vol = Math.sqrt(variance);
    // 5% 機率的壞年份（對數常態近似）
    const badYear = Math.exp(Math.log(1 + ret) - 1.645 * vol) - 1;
    const riskLabel = vol < 0.08 ? '低' : vol < 0.13 ? '中低' : vol < 0.18 ? '中' : vol < 0.24 ? '中高' : '高';
    return { ret, yld, vol, badYear, riskLabel };
  }

  /* ---------------- 3. 決定性試算（逐月複利） ---------------- */

  const REINVEST = { reinvest: 1, flexible: 0.5, spend: 0 };

  function simulateDeterministic({ allocations, initial, monthly, years = 10, dividend = 'reinvest',
                                   scenario = 'base', inflation = 0.02, rebalance = true }) {
    const reinvest = REINVEST[dividend] ?? 1;
    const blocks = allocations.map(a => {
      const r = adjustedReturn(a, scenario);
      const priceGrowth = Math.pow(Math.max(1 + r - a.yld, 0.01), 1 / 12) - 1;
      return { w: a.weight / 100, yld: a.yld, priceGrowth, v: initial * a.weight / 100 };
    });

    let principal = initial, cash = 0, yearContrib = initial;
    const rows = [{ year: 0, contrib: initial, principal, blocks: blocks.map(b => b.v), total: initial, cash: 0, real: initial }];

    for (let m = 1; m <= years * 12; m++) {
      for (const b of blocks) {
        b.v *= 1 + b.priceGrowth;
        const div = b.v * b.yld / 12;
        b.v += div * reinvest;
        cash += div * (1 - reinvest);
        b.v += monthly * b.w;
      }
      principal += monthly;
      if (m % 12 === 1) yearContrib = 0;
      yearContrib += monthly;

      if (m % 12 === 0) {
        const total = blocks.reduce((s, b) => s + b.v, 0);
        if (rebalance) blocks.forEach(b => { b.v = total * b.w; });
        const y = m / 12;
        rows.push({
          year: y, contrib: yearContrib, principal,
          blocks: blocks.map(b => b.v), total, cash,
          real: total / Math.pow(1 + inflation, y)
        });
      }
    }
    rows.forEach(r => { r.gain = r.total + r.cash - r.principal; });
    return rows;
  }

  /* ---------------- 4. 蒙地卡羅（投組層級） ---------------- */

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function simulateMonteCarlo({ allocations, initial, monthly, years = 10, dividend = 'reinvest',
                                scenario = 'base', paths = 2000, seed = 20261014 }) {
    const st = portfolioStats(allocations, scenario);
    const withdrawn = st.yld * (1 - (REINVEST[dividend] ?? 1));
    const g = Math.max(st.ret - withdrawn, -0.9);
    const mu = Math.log(1 + g) / 12;
    const sd = st.vol / Math.sqrt(12);
    const rand = mulberry32(seed);
    const normal = () => {
      const u = 1 - rand(), v = rand();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    const yearly = Array.from({ length: years + 1 }, () => new Float64Array(paths));
    const withCash = Array.from({ length: years + 1 }, () => new Float64Array(paths));
    for (let p = 0; p < paths; p++) {
      let v = initial, cash = 0;
      yearly[0][p] = withCash[0][p] = v;
      for (let m = 1; m <= years * 12; m++) {
        v = v * Math.exp(mu + sd * normal());
        cash += v * withdrawn / 12;          // 領出的配息仍屬於投資人的報酬
        v += monthly;
        if (m % 12 === 0) { yearly[m / 12][p] = v; withCash[m / 12][p] = v + cash; }
      }
    }

    const pct = (arr, q) => {
      const s = Array.from(arr).sort((a, b) => a - b);
      return s[Math.min(s.length - 1, Math.floor(q * s.length))];
    };
    const bands = yearly.map((arr, y) => ({
      year: y, p10: pct(arr, 0.10), p50: pct(arr, 0.50), p90: pct(arr, 0.90),
      lossProb: Array.from(withCash[y]).filter(x => x < initial + monthly * 12 * y).length / paths
    }));
    return { bands, stats: st };
  }

  const api = { buildPortfolio, portfolioStats, simulateDeterministic, simulateMonteCarlo, adjustedReturn, roundToHundred };
  root.ETFEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
