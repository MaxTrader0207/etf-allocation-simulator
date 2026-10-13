/**
 * ETF 資料與策略設定
 * ------------------------------------------------------------
 * 所有「預期報酬 / 波動 / 殖利率」都是長期假設值，不是預測，也不是歷史績效。
 *   ret : 長期年化總報酬假設（幾何平均，已粗略扣除內扣費用）
 *   vol : 年化波動度假設
 *   yld : 年化現金殖利率假設（用於「配息拿去花」的情境）
 *   cls : 資產類別，用於相關係數矩陣（tw = 台股、global = 海外股票、bond = 債券）
 * 更新資料時只需改這個檔案，引擎與介面不必動。
 * 最後檢查日期請寫在 DATA_META.reviewed。
 */
(function (root) {
  const DATA_META = {
    reviewed: '2026-10-14',
    note: '報酬與波動為示意用長期假設，請依自身研究調整；ETF 名稱與代號上線前請再核對一次公開說明書。'
  };

  const ETFS = {
    '0050':   { name: '元大台灣50',       cls: 'tw',     cat: 'market',    ret: 0.080, vol: 0.20, yld: 0.025, desc: '追蹤臺灣市值前 50 大公司，台股核心部位；台積電權重高。' },
    '006208': { name: '富邦台50',         cls: 'tw',     cat: 'market',    ret: 0.080, vol: 0.20, yld: 0.030, desc: '同樣追蹤臺灣50指數，可與 0050 擇一。' },
    '00646':  { name: '元大S&P500',       cls: 'global', cat: 'global',    ret: 0.075, vol: 0.17, yld: 0.010, desc: '追蹤美國標普500，分散台股集中風險；以台幣計價需承擔匯率波動。' },
    '0056':   { name: '元大高股息',       cls: 'tw',     cat: 'dividend',  ret: 0.065, vol: 0.16, yld: 0.065, desc: '以預測股利選股的老牌高股息 ETF。' },
    '00878':  { name: '國泰永續高股息',   cls: 'tw',     cat: 'dividend',  ret: 0.065, vol: 0.15, yld: 0.060, desc: 'ESG 篩選加高股息，季配息。' },
    '00919':  { name: '群益台灣精選高息', cls: 'tw',     cat: 'dividend',  ret: 0.065, vol: 0.17, yld: 0.080, desc: '以已公告股利率選股，季配息；高配息不等於高總報酬。' },
    '00881':  { name: '國泰台灣科技龍頭', cls: 'tw',     cat: 'tech',      ret: 0.090, vol: 0.26, yld: 0.030, desc: '原「國泰台灣5G+」，2025 年更名；台積電、鴻海等科技龍頭權重高。' },
    '00929':  { name: '復華台灣科技優息', cls: 'tw',     cat: 'tech',      ret: 0.070, vol: 0.22, yld: 0.070, desc: '科技股中篩選高股息、月配息；屬「科技高息」而非純成長型。' },
    '00893':  { name: '國泰智能電動車',   cls: 'global', cat: 'theme',     ret: 0.070, vol: 0.32, yld: 0.000, desc: '全球電動車與自駕供應鏈，主題型、波動大。' },
    '00692':  { name: '富邦公司治理',     cls: 'tw',     cat: 'esg',       ret: 0.078, vol: 0.19, yld: 0.030, desc: '篩選公司治理評鑑較佳的台股企業。' },
    '00720B': { name: '元大投資級公司債', cls: 'bond',   cat: 'bond',      ret: 0.040, vol: 0.10, yld: 0.045, desc: '美元投資級公司債，提供息收；台幣計價含匯率與利率風險。' },
    '00679B': { name: '元大美債20年',     cls: 'bond',   cat: 'bond',      ret: 0.035, vol: 0.15, yld: 0.035, desc: '長天期美國公債，對利率高度敏感，並非「低波動」資產。' },
    '00981A': { name: '主動統一台股增長', cls: 'tw',     cat: 'active',    ret: 0.085, vol: 0.24, yld: 0.020, desc: '經理人主動選股；成立時間短、績效紀錄有限，費用率高於被動型。' },
    '00631L': { name: '元大台灣50正2',     cls: 'tw',     cat: 'leveraged', ret: 0.100, vol: 0.40, yld: 0.000, lev: true,
                desc: '每日追蹤 2 倍報酬；盤整時有波動耗損，較適合交易而非長期存股。' }
  };

  /** 勾選類別時，依序挑選尚未在投組中的代表 ETF */
  const CATEGORY_PICKS = {
    market:    ['0050', '006208'],
    dividend:  ['00878', '0056', '00919'],
    tech:      ['00881', '00929'],
    esg:       ['00692'],
    bond:      ['00720B', '00679B'],
    active:    ['00981A'],
    leveraged: ['00631L']
  };

  const CATEGORY_LABELS = {
    market: '市值型', dividend: '高股息', tech: '科技', esg: 'ESG／公司治理',
    bond: '債券', active: '主動式', leveraged: '槓桿型', global: '海外股票', theme: '主題型'
  };

  /** 各目標的基礎配置；後續會依風險、期間、類別偏好調整 */
  const STRATEGIES = {
    growth: {
      title: '核心市值 + 海外分散的長期成長配置',
      desc: '以台股市值型與美股標普500為核心，搭配科技龍頭衛星部位，透過定期投入與長期持有累積資產。',
      analysis: '核心部位分散在台、美兩大市場，降低單一市場風險；科技衛星提高成長性，但也讓組合與台積電、AI 景氣連動更深。',
      tips: ['定期定額比單筆擇時更容易執行。', '每年檢查一次權重，偏離目標 5 個百分點以上再平衡。'],
      allocations: { '0050': 40, '00646': 40, '00881': 20 }
    },
    cashflow: {
      title: '多策略高股息現金流配置',
      desc: '以三檔選股邏輯不同的高股息 ETF 分散配息來源，並依風險承受度搭配債券降低波動。',
      analysis: '配息率高不代表總報酬高；部分配息可能來自收益平準金或資本利得。高股息組合在科技主升段通常落後大盤。',
      tips: ['三檔除息月份錯開，可拼出接近月月領的現金流。', '單筆股利達 NT$20,000 會被扣取二代健保補充保費（目前費率 2.11%）。'],
      allocations: { '0056': 35, '00878': 35, '00919': 30 }
    },
    global: {
      title: '台美股債分散配置',
      desc: '以美股與台股市值型做股票核心，搭配投資級債降低整體回檔幅度。',
      analysis: '台股與美股相關性中等，加入債券可在股市修正時提供緩衝；但美元資產換回台幣有匯率風險。',
      tips: ['留意美元兌台幣匯率對報酬的影響。', '若台股部位已重押科技，海外部位可多偏重非科技產業。'],
      allocations: { '00646': 45, '006208': 30, '00720B': 25 }
    },
    theme: {
      title: '科技與 AI 趨勢衛星配置',
      desc: '以台灣科技龍頭與全球電動車主題為衛星，保留市值型作為核心緩衝。',
      analysis: '產業型 ETF 波動明顯高於大盤，題材退燒時回檔可能超過 30%。建議主題部位不超過總資產三成。',
      tips: ['主題型部位設定上限，並與核心部位分開檢視。', '先確認能承受 30% 以上的帳面回檔再進場。'],
      allocations: { '00881': 40, '0050': 35, '00893': 25 }
    },
    trade: {
      title: '短期資金防禦配置',
      desc: '短期內可能動用的資金，以債券為主、少量股票，降低本金大幅回撤的機率。',
      analysis: '注意：長天期美債（00679B）對利率極敏感，短期內也可能下跌 10% 以上；一年內要用的錢，定存或短債通常更合適。',
      tips: ['一年內要動用的資金，先確認可接受的最大虧損。', '短線交易須預先設定停損與部位上限。'],
      allocations: { '00720B': 50, '00679B': 30, '0050': 20 }
    }
  };

  /** 資產類別間相關係數假設 */
  const CORRELATION = {
    'tw|tw': 0.85, 'global|global': 0.80, 'bond|bond': 0.70,
    'tw|global': 0.60, 'tw|bond': 0.05, 'global|bond': 0.15
  };

  /** 情境調整：股票 / 債券年化報酬加減 */
  const SCENARIOS = {
    conservative: { label: '保守', equity: -0.02, bond: -0.01 },
    base:         { label: '基準', equity: 0, bond: 0 },
    optimistic:   { label: '樂觀', equity: 0.02, bond: 0.01 }
  };

  const api = { DATA_META, ETFS, CATEGORY_PICKS, CATEGORY_LABELS, STRATEGIES, CORRELATION, SCENARIOS };
  root.ETF_DATA = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
