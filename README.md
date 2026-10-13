# ETF 配置與複利試算

回答 4 個問題（目標、期間、風險、配息處理）＋可選類別偏好，產生一組 ETF 研究配置，並以**逐月複利**與**蒙地卡羅模擬**呈現 10 年資產區間。純靜態網站，無建置步驟，直接部署 GitHub Pages。

線上版（部署後）：`https://maxtrader0207.github.io/etf-allocation-simulator/`

## 專案結構

```
├── index.html               頁面結構（無 inline script / onclick）
├── css/style.css            自寫樣式，支援深色模式與列印
├── js/data.js               ETF 清單、策略、相關係數、情境假設 ← 更新資料只改這裡
├── js/engine.js             配置與試算引擎（純函式，可在 Node 測試）
├── js/app.js                介面、圖表、CSV／摘要／分享連結
├── tests/engine.test.js     180 組配置組合 + 試算正確性測試
├── .github/workflows/pages.yml  push 到 main → 先跑測試 → 部署 Pages
└── .nojekyll
```

## 部署

```bash
git init && git add . && git commit -m "init"
git branch -M main
git remote add origin https://github.com/MaxTrader0207/etf-allocation-simulator.git
git push -u origin main
```

到 repo **Settings → Pages → Source** 選 **GitHub Actions**，之後每次 push 會自動測試並部署。

本機預覽：`python3 -m http.server 8000` 後開 `http://localhost:8000`（直接雙擊 index.html 也能用）。

## 試算方法

| 項目 | 做法 |
|---|---|
| 配置 | 目標 → 基礎配置；勾選類別 → 加重或新增（傾斜，不取代）；風險＋期間 → 債券目標比重；槓桿型需風險「高」且上限 10%；權重以最大餘數法取整到 100% |
| 基準路徑 | 每月複利、月底投入；價格報酬 = 總報酬 − 殖利率，配息依選項再投入 100% / 50% / 0%；可選每年再平衡 |
| 區間 | 投組層級對數常態模擬 2,000 條路徑（固定亂數種子，結果可重現），波動由資產類別相關係數矩陣計算；顯示 P10–P90 |
| 風險 | 年化波動分級；「較差的一年」＝ 5% 分位一年報酬 |
| 實質購買力 | 依通膨率折現 |

**限制**：不含交易成本、稅負、二代健保、匯率；報酬／波動為假設值，非預測。槓桿型以高波動近似其耗損，真實每日重設效果可能更差。

## 更新資料

編輯 `js/data.js` 的 `ETFS`，並修改 `DATA_META.reviewed`。新增類別需同步 `CATEGORY_PICKS` 與 `index.html` 的勾選項。改完執行 `node tests/engine.test.js`。

## 免責聲明

僅供研究與教育用途，不構成投資建議。
