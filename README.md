# 奇幻王國 Deck-Building（HTML 版）

以純 HTML / CSS / 原生 JavaScript 打造的奇幻王國牌庫構築遊戲原型，免建置、雙擊即玩，也適合部署到 GitHub Pages 並在手機版 Antigravity 上進行雲端開發與測試。

## 檔案結構

```text
.
├─ index.html           # 頁面入口與區塊骨架
├─ style.css            # 樣式與手機版 RWD 排版
├─ js/
│  ├─ data.js           # 卡牌與世界牌庫資料定義
│  ├─ engine.js         # 遊戲狀態、回合流程、戰鬥與市場規則
│  └─ ui.js             # 日誌、互動視窗與畫面渲染
├─ GAME_DESIGN_SPEC.md  # 核心遊戲設計規格書
└─ TEST_DECK_V01.md     # v0.1 測試牌組說明
```

## 本機遊玩

直接雙擊 `index.html` 即可用瀏覽器開啟遊玩（使用傳統 `<script>` 載入，不需本機伺服器）。

## 部署到 GitHub Pages（手機測試）

1. 將此專案推送到 GitHub repository。
2. 到 GitHub repo 的 **Settings → Pages**。
3. Source 選擇 **Deploy from a branch**，分支選 `main`、資料夾選 `/ (root)`，按 **Save**。
4. 等待約 1 分鐘即可用產生的 HTTPS 網址在手機瀏覽器試玩。

## 版本戳記與快取規範

- **時區統一使用台灣時間（UTC+8）**：每次修改並推送前端檔案時，`index.html` 中的 `#ui-version`（格式：`v0.3 · YYYY-MM-DD HH:mm`）與靜態資源的 `?v=YYYYMMDDHHmm` 參數（`style.css`、`js/data.js`、`js/engine.js`、`js/ui.js`）皆須以台灣時間（UTC+8）壓上最新版本時間。
- **Service Worker 快取**：同步遞增 `sw.js` 中的 `CACHE_NAME` 版本號，確保瀏覽器與 PWA 能即時載入最新內容。
