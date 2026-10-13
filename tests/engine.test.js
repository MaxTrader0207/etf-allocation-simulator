// 執行：node tests/engine.test.js
const assert = require('assert');
require('../js/data.js');
const E = require('../js/engine.js');

const goals = ['growth', 'cashflow', 'global', 'theme', 'trade'];
const horizons = ['short', 'medium', 'long'];
const risks = ['low', 'medium', 'high'];
const cats = ['market', 'dividend', 'tech', 'esg', 'bond', 'active', 'leveraged'];

let n = 0;
for (const goal of goals) for (const horizon of horizons) for (const risk of risks) {
  for (const categories of [[], cats, ['leveraged'], ['bond', 'active']]) {
    const p = E.buildPortfolio({ goal, horizon, risk, categories, dividend: 'reinvest' });
    const sum = p.allocations.reduce((s, a) => s + a.weight, 0);
    assert.strictEqual(sum, 100, `${goal}/${horizon}/${risk}/${categories} 權重總和 ${sum}`);
    assert(p.allocations.every(a => a.weight >= 1));
    const lev = p.allocations.find(a => a.code === '00631L');
    if (lev) { assert(risk === 'high'); assert(lev.weight <= 10); }
    n++;
  }
}

// 0 報酬時，決定性試算 = 投入本金
const flat = [{ code: 'X', weight: 100, ret: 0, yld: 0, vol: 0.1, cls: 'tw' }];
const rows = E.simulateDeterministic({ allocations: flat, initial: 1000, monthly: 100, years: 2 });
assert(Math.abs(rows[2].total - 3400) < 1e-6, '零報酬檢查');
assert.strictEqual(rows[1].contrib, 1200);

// 蒙地卡羅中位數應接近決定性結果
const p = E.buildPortfolio({ goal: 'growth', horizon: 'long', risk: 'medium', categories: [] });
const det = E.simulateDeterministic({ allocations: p.allocations, initial: 500000, monthly: 20000 });
const mc = E.simulateMonteCarlo({ allocations: p.allocations, initial: 500000, monthly: 20000 });
const ratio = mc.bands[10].p50 / det[10].total;
assert(ratio > 0.9 && ratio < 1.1, 'MC 中位數偏離 ' + ratio);

console.log(`OK：${n} 組配置測試通過；10 年決定性 ${Math.round(det[10].total).toLocaleString()}，MC 中位數 ${Math.round(mc.bands[10].p50).toLocaleString()}，P10–P90 ${Math.round(mc.bands[10].p10).toLocaleString()} – ${Math.round(mc.bands[10].p90).toLocaleString()}`);
console.log(p.allocations.map(a => `${a.code} ${a.weight}%`).join(' / '), E.portfolioStats(p.allocations));
