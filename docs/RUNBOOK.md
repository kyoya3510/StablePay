# 安裝與執行

在包含 package.json 的專案根目錄執行。需要 Node.js 22.13 以上與 npm。已驗證 Linux x64 的 Node.js 22.16.0 與 24.24.0。第一次安裝需連網，完成後執行本機測試、展示與實驗不需要外部網路。未安裝 Node.js 可從 [Node.js 官方網站](https://nodejs.org/) 取得，或直接開啟離線簡報。

### Windows 與 WSL

- Windows 原生環境可雙擊 start_windows.cmd。請勿直接在 ZIP 預覽內啟動。批次檔使用純 ASCII 與 CRLF 換行。原生 Windows 啟動檔未在 Windows 實機測試。
- WSL Ubuntu 可把 StablePay 資料夾搬到家目錄，在專案目錄執行 `bash start.sh`。不想用啟動檔也可以逐行執行下方指令。
- 只需一個終端機，自動編譯並部署。不必啟動舊的 Ganache、匯入 MetaMask 或刪除舊資料庫。

### 手動執行

~~~bash
node -v
npm -v
npm ci --ignore-scripts
npm test
npm start
~~~

啟動後打開 [本機收款頁面](http://127.0.0.1:3000)。停用服務時按 Ctrl+C。下次只需在專案目錄執行 `npm start`。每次啟動會產生一條新鏈與獨立的 data/lab-*/ledger.db。本機鏈只存在記憶體中，重啟後無法接續原鏈。舊帳本仍可保留作查詢用途，並不會自動套用到新鏈。

## 現場展示

1. 保留固定 3 次確認，建立 25.50 dUSD 訂單。商家餘額為 0。
2. 選 Alice 付款。餘額增為 25.50，確認數為 1/3。查看授權與付款的不同交易雜湊。
3. 按「增加 2 個區塊」到 3/3，記下右上角的鏈高與雜湊。
4. 按「替換成空區塊」，核對高度不變、雜湊改變、餘額歸零、訂單待付款。右下方保留上次重組當下的紀錄。「只看高度會保留」是依當時舊值給的對照，另有實驗腳本實際執行基準組。
5. 按「再次同步對帳」，應沒有新事件。選 Bob 重新付款，也能另試「替換成商家取消」。
6. 打開「互動簡報」第 3 頁，切換一筆直接由 Bob 改付的既有實驗。第 7 頁比較不同門檻。有網頁故障時可直接打開 docs 裡的 HTML 或靜態 PDF。

只有最近一筆付款及其後續空區塊可由介面替換。開立新訂單、取消或再次付款會更新可替換範圍。狀態為待付款時可以付款或取消，已付款後無法直接取消。測試快照位於授權後，替換掉付款並不移除之前的授權。

## 驗證報告

~~~bash
node scripts/verify.mjs evidence
npm run reproduce
node scripts/brief.mjs results
~~~

第一行只需 Node.js，直接核對保存的 CSV 與 JSON。第二行需要安裝相依套件，會重跑 96 組主要實驗及 30 組比較，覆寫 results 下的實驗輸出，不會修改 evidence。第三行可選，用新結果建立 results/StablePay_Demo.html。報告引用的是 evidence 版本。

| 指令 | 用途 |
| --- | --- |
| npm run compile | 用本機 solc 編譯合約，輸出 artifacts |
| npm test | 編譯後執行合約、策略、索引器與 HTTP 共 23 項測試 |
| npm run experiment | 只跑 96 組主實驗並輸出分級比較 |
| npm run scale | 只跑 30 組重掃和局部重建比較 |
| npm run verify | 有 results/trials.json 時查新資料，否則查 evidence。若尚未產生 scaling.json 會明確提示。 |
| npm run reproduce | 依序跑主實驗、規模比較與檢核 |

## 常見問題

- 顯示 Using µWS fallback implementation 屬於本專題刻意指定 Ganache 的 JavaScript 備援模式，避免需要特定 Node 版本的原生 WebSocket 模組。程式不開放區塊鏈 RPC 通訊埠。Node 22 也可能顯示 SQLite ExperimentalWarning。以最後是否看到網址、測試通過或實際錯誤為準。
- 若找不到 node:sqlite，確認 Node 版本。在 WSL 用 `command -v node` 和 `command -v npm` 檢查兩者均來自同一套 Linux 工具，避免混用 Windows npm。
- 若第一次安裝失敗，確認網路可下載 npm 套件，保留隨附 package-lock.json 後重跑 `npm ci --ignore-scripts`。Ganache 內含僅供 macOS 使用的 fsevents 項目，鎖定檔已將該項標為 optional，已在 Linux 做過乾淨安裝。
- 若出現 EADDRINUSE，WSL 可執行 `PORT=3100 npm start`，Windows 命令提示字元則先執行 `set PORT=3100` 再執行 `npm start`。改開 http://127.0.0.1:3100。
- 本版只在本機提供服務，買家身分由展示頁切換，不含正式帳戶驗證。請勿對外公開。更改門檻只影響網頁的條件判斷，不會移動代幣或真的出貨。
