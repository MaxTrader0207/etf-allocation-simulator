/**
 * 介面層：讀表單、呼叫引擎、畫圖表、匯出、網址分享
 */
(function () {
  'use strict';
  const D = window.ETF_DATA;
  const E = window.ETFEngine;
  const $ = id => document.getElementById(id);

  const COLORS = ['#4338ca', '#0ea5e9', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#64748b', '#ec4899'];
  const fmt = n => 'NT$ ' + Math.round(n).toLocaleString('zh-TW');
  const fmtShort = n => n >= 1e8 ? (n / 1e8).toFixed(2) + ' 億' : n >= 1e4 ? Math.round(n / 1e4).toLocaleString('zh-TW') + ' 萬' : Math.round(n).toLocaleString('zh-TW');
  const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let state = null;           // 目前結果
  let charts = { alloc: null, growth: null };
  const STORE_KEY = 'etf-sim:last';

  /* ---------------- 表單 <-> 物件 ---------------- */

  function readForm() {
    const f = $('etfForm');
    const radio = n => f.querySelector(`input[name="${n}"]:checked`)?.value;
    const num = (id, lo, hi) => {
      const v = Number($(id).value);
      return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : NaN;
    };
    return {
      goal: radio('goal'), horizon: radio('horizon'), risk: radio('risk'), dividend: radio('dividend'),
      categories: [...f.querySelectorAll('input[name="cat"]:checked')].map(el => el.value),
      initial: num('initial', 0, 1e9), monthly: num('monthly', 0, 1e7),
      scenario: $('scenario').value, inflation: num('inflation', 0, 10) / 100,
      rebalance: $('rebalance').checked
    };
  }

  function writeForm(a) {
    const f = $('etfForm');
    ['goal', 'horizon', 'risk', 'dividend'].forEach(n => {
      const el = f.querySelector(`input[name="${n}"][value="${a[n]}"]`);
      if (el) el.checked = true;
    });
    f.querySelectorAll('input[name="cat"]').forEach(el => { el.checked = (a.categories || []).includes(el.value); });
    if (a.initial != null) $('initial').value = a.initial;
    if (a.monthly != null) $('monthly').value = a.monthly;
    if (a.scenario) $('scenario').value = a.scenario;
    if (a.inflation != null) $('inflation').value = +(a.inflation * 100).toFixed(2);
    if (a.rebalance != null) $('rebalance').checked = a.rebalance;
  }

  function toQuery(a) {
    const p = new URLSearchParams({
      g: a.goal, h: a.horizon, r: a.risk, d: a.dividend, c: a.categories.join('.'),
      i: a.initial, m: a.monthly, s: a.scenario, f: +(a.inflation * 100).toFixed(2), b: a.rebalance ? 1 : 0
    });
    return p.toString();
  }

  function fromQuery(qs) {
    const p = new URLSearchParams(qs);
    if (!p.has('g')) return null;
    return {
      goal: p.get('g'), horizon: p.get('h'), risk: p.get('r'), dividend: p.get('d'),
      categories: (p.get('c') || '').split('.').filter(Boolean),
      initial: Number(p.get('i')), monthly: Number(p.get('m')),
      scenario: p.get('s') || 'base', inflation: Number(p.get('f') ?? 2) / 100, rebalance: p.get('b') !== '0'
    };
  }

  const storage = {
    get() { try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch { return null; } },
    set(v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* 無痕模式等情況忽略 */ } }
  };

  /* ---------------- 主流程 ---------------- */

  function run(answers, { push = true } = {}) {
    if (!Number.isFinite(answers.initial) || !Number.isFinite(answers.monthly)) {
      return showError('請輸入有效的金額。');
    }
    if (answers.initial === 0 && answers.monthly === 0) {
      return showError('初始投入與每月投入不能同時為 0。');
    }
    showError('');

    const plan = E.buildPortfolio(answers);
    const stats = E.portfolioStats(plan.allocations, answers.scenario);
    const simArgs = { ...answers, allocations: plan.allocations, years: 10 };
    const rows = E.simulateDeterministic(simArgs);
    const mc = E.simulateMonteCarlo(simArgs);

    state = { answers, plan, stats, rows, mc, horizon: 10 };
    storage.set(answers);
    if (push) history.replaceState(null, '', '?' + toQuery(answers));

    renderSummary();
    renderAllocation();
    renderTable();
    setHorizon(10);

    $('quizSection').classList.add('hidden');
    $('resultSection').classList.remove('hidden');
    $('btnRestart').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showError(msg) {
    const el = $('formError');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
  }

  /* ---------------- 渲染 ---------------- */

  function renderSummary() {
    const { plan, stats, rows, mc, answers } = state;
    const last = rows[rows.length - 1];
    const band = mc.bands[mc.bands.length - 1];
    const scen = D.SCENARIOS[answers.scenario]?.label || '基準';

    $('resultTitle').textContent = plan.strategy.title;
    $('resultDesc').textContent = plan.strategy.desc;

    const kpis = [
      ['假設年化報酬', pct(stats.ret), `${scen}情境・加權平均`],
      ['年化波動', pct(stats.vol), `風險等級：${stats.riskLabel}`],
      ['較差的一年', pct(stats.badYear), '約 5% 機率會更差'],
      ['10 年基準資產', fmtShort(last.total), `投入本金 ${fmtShort(last.principal)}`],
      ['10 年 80% 區間', `${fmtShort(band.p10)}–${fmtShort(band.p90)}`, `低於本金機率 ${pct(band.lossProb, 0)}`]
    ];
    if (last.cash > 0) kpis.push(['10 年累計領息', fmtShort(last.cash), '未再投入的配息']);
    $('kpis').innerHTML = kpis.map(([k, v, s]) => `<div class="kpi"><span>${k}</span><b>${v}</b><small>${s}</small></div>`).join('');

    $('warnings').innerHTML = plan.warnings.map(w => `<li>${esc(w)}</li>`).join('');
    $('analysis').textContent = plan.strategy.analysis;

    const tips = [...plan.strategy.tips];
    if (plan.bondTarget > 0) tips.push(`依你的期間與風險，債券目標約 ${pct(plan.bondTarget, 0)}，股市大跌時可用債券部位再平衡。`);
    if (answers.dividend !== 'reinvest') tips.push('配息領出會降低複利效果；試算中的「累計領息」已計入總收益。');
    tips.push('試算假設不含交易成本、稅負與匯率變化，實際結果會有落差。');
    $('tips').innerHTML = tips.map(t => `<li>${esc(t)}</li>`).join('');

    $('etfList').innerHTML = plan.allocations.map((a, i) => `
      <div class="etf">
        <span class="etf-bar" style="background:${COLORS[i % COLORS.length]}"></span>
        <div>
          <h4>${esc(a.name)}<code>${a.code}</code></h4>
          <p>${esc(a.desc)}</p>
        </div>
        <div class="etf-w">${a.weight}%
          <small>報酬 ${pct(E.adjustedReturn(a, answers.scenario))}・波動 ${pct(a.vol, 0)}</small>
          <small>殖利率 ${pct(a.yld)}</small>
        </div>
      </div>`).join('');
  }

  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  function renderAllocation() {
    if (!window.Chart) return;
    const { plan } = state;
    charts.alloc?.destroy();
    charts.alloc = new Chart($('allocationChart'), {
      type: 'doughnut',
      data: {
        labels: plan.allocations.map(a => `${a.code} ${a.name}`),
        datasets: [{ data: plan.allocations.map(a => a.weight), backgroundColor: COLORS, borderColor: cssVar('--surface'), borderWidth: 2 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: '66%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 10, color: cssVar('--text'), font: { size: 11 } } },
          tooltip: { callbacks: { label: c => ` ${c.raw}%` } }
        }
      }
    });
  }

  function renderGrowth() {
    if (!window.Chart) return;
    const { rows, mc, horizon } = state;
    const r = rows.slice(0, horizon + 1), b = mc.bands.slice(0, horizon + 1);
    const accent = cssVar('--accent'), muted = cssVar('--muted'), grid = cssVar('--border');
    charts.growth?.destroy();
    charts.growth = new Chart($('growthChart'), {
      type: 'line',
      data: {
        labels: r.map(x => x.year === 0 ? '起始' : `第 ${x.year} 年`),
        datasets: [
          { label: '90 百分位', data: b.map(x => x.p90), borderColor: 'transparent', pointRadius: 0, fill: false },
          { label: '10–90 百分位區間', data: b.map(x => x.p10), borderColor: 'transparent', backgroundColor: accent + '22', pointRadius: 0, fill: '-1' },
          { label: '基準路徑', data: r.map(x => x.total), borderColor: accent, borderWidth: 3, pointRadius: 2, tension: .25 },
          { label: '實質購買力（扣通膨）', data: r.map(x => x.real), borderColor: cssVar('--accent-2'), borderWidth: 2, pointRadius: 0, tension: .25 },
          { label: '累計投入本金', data: r.map(x => x.principal), borderColor: muted, borderDash: [5, 5], borderWidth: 2, pointRadius: 0 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: cssVar('--text'), boxWidth: 12, filter: i => i.datasetIndex !== 0 } },
          tooltip: {
            filter: i => i.datasetIndex !== 1,
            callbacks: {
              label: c => c.datasetIndex === 0
                ? ` 10–90 百分位：${fmtShort(b[c.dataIndex].p10)} – ${fmtShort(b[c.dataIndex].p90)}`
                : ` ${c.dataset.label}：${fmt(c.raw)}`
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: muted } },
          y: { beginAtZero: true, grid: { color: grid }, ticks: { color: muted, callback: v => fmtShort(v) } }
        }
      }
    });
  }

  function renderTable() {
    const { plan, rows } = state;
    const hasCash = rows[rows.length - 1].cash > 0;
    const head = ['年度', '年度投入', '累計本金', ...plan.allocations.map(a => a.code), '期末總資產', ...(hasCash ? ['累計領息'] : []), '累計淨收益', '實質購買力'];
    $('tableHead').innerHTML = '<tr>' + head.map(h => `<th>${h}</th>`).join('') + '</tr>';

    const rowsToShow = rows.slice(0, state.horizon + 1);
    $('tableBody').innerHTML = rowsToShow.map(r => {
      const cells = [
        `<td>${r.year === 0 ? '起始' : `第 ${r.year} 年`}</td>`,
        `<td class="num-cell">${fmt(r.contrib)}</td>`,
        `<td class="num-cell">${fmt(r.principal)}</td>`,
        ...r.blocks.map(v => `<td class="num-cell">${fmt(v)}</td>`),
        `<td class="num-cell total">${fmt(r.total)}</td>`,
        ...(hasCash ? [`<td class="num-cell">${fmt(r.cash)}</td>`] : []),
        `<td class="num-cell ${r.gain >= 0 ? 'pos' : 'neg'}">${r.gain >= 0 ? '+' : '−'}${fmt(Math.abs(r.gain))}</td>`,
        `<td class="num-cell">${fmt(r.real)}</td>`
      ];
      return '<tr>' + cells.join('') + '</tr>';
    }).join('');
  }

  function setHorizon(h) {
    state.horizon = h;
    document.querySelectorAll('#horizonButtons button').forEach(b => b.classList.toggle('active', +b.dataset.h === h));
    renderGrowth();
    renderTable();
  }

  /* ---------------- 匯出 ---------------- */

  function csvCell(v) {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCSV() {
    if (!state) return;
    const { plan, rows } = state;
    const head = ['年度', '年度投入', '累計本金', ...plan.allocations.map(a => `${a.code} ${a.name}`), '期末總資產', '累計領息', '累計淨收益', '實質購買力'];
    const lines = [head, ...rows.map(r => [r.year, r.contrib, r.principal, ...r.blocks, r.total, r.cash, r.gain, r.real].map(v => typeof v === 'number' ? Math.round(v) : v))];
    const csv = '﻿' + lines.map(l => l.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `ETF試算_${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function summaryText() {
    const { plan, stats, rows, mc, answers } = state;
    const last = rows[rows.length - 1], band = mc.bands[mc.bands.length - 1];
    return [
      `【ETF 研究配置摘要】${plan.strategy.title}`,
      `假設年化報酬 ${pct(stats.ret)}｜年化波動 ${pct(stats.vol)}｜風險 ${stats.riskLabel}`,
      `初始 ${fmt(answers.initial)}｜每月 ${fmt(answers.monthly)}`,
      '— 配置 —',
      ...plan.allocations.map(a => `${a.code} ${a.name}：${a.weight}%`),
      '— 10 年試算 —',
      `投入本金 ${fmt(last.principal)}`,
      `基準資產 ${fmt(last.total)}${last.cash ? `，另累計領息 ${fmt(last.cash)}` : ''}`,
      `80% 區間 ${fmt(band.p10)} – ${fmt(band.p90)}`,
      `連結：${location.href}`,
      '（假設值試算，非投資建議）'
    ].join('\n');
  }

  async function copy(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } finally { ta.remove(); }
    }
    toast(okMsg);
  }

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 3000);
  }

  function restart() {
    $('resultSection').classList.add('hidden');
    $('btnRestart').classList.add('hidden');
    $('quizSection').classList.remove('hidden');
    history.replaceState(null, '', location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 初始化 ---------------- */

  function init() {
    $('dataMeta').textContent = `資料檢查日：${D.DATA_META.reviewed}。${D.DATA_META.note}`;
    $('etfForm').addEventListener('submit', e => { e.preventDefault(); run(readForm()); });
    $('btnRestart').addEventListener('click', restart);
    $('horizonButtons').addEventListener('click', e => { const h = +e.target.dataset?.h; if (h) setHorizon(h); });
    $('btnCsv').addEventListener('click', exportCSV);
    $('btnPrint').addEventListener('click', () => window.print());
    $('btnCopy').addEventListener('click', () => copy(summaryText(), '已複製摘要'));
    $('btnShare').addEventListener('click', () => copy(location.href, '已複製分享連結，對方打開即可看到相同結果'));

    // 深色模式切換時重畫圖表顏色
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state) { renderAllocation(); renderGrowth(); } });

    const fromUrl = fromQuery(location.search);
    if (fromUrl) { writeForm(fromUrl); run(readForm(), { push: false }); return; }
    const last = storage.get();
    if (last) writeForm(last);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
