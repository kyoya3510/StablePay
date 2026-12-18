# 從一筆訂單讀懂程式

## 建議閱讀順序

1. 先看 contracts/StablePay.sol 的 Invoice、createInvoice、payInvoice、cancelInvoice。記住合約僅有 None、Pending、Paid、Cancelled 四種狀態。確認中與可出貨是從鏈高推導出的畫面資訊。
2. 打開 src/policy.mjs。units 把輸入字串換算為整數，money 負責顯示。tier 將金額映射到 1、2、4、5 次確認，eligible 判斷目前能否放行。策略僅用於比較。
3. 讀 src/evm.mjs 的 openChain。每次建一個程序內 provider，部署 MockUSD 和 StablePay。用 ethers 的 ABI 編解碼，交易由本機測試節點的臨時帳戶送出。send 直接讀 pending nonce，並檢查交易收據狀態。
4. 在 src/lab.mjs 追 action 的 pay 分支。它檢查訂單、授權、記快照、付款。replace 會還原到付款前，再挖同樣數量的新區塊，選擇空區塊或取消訂單。perform 以 Promise 佇列互斥處理操作。
5. 讀 src/ledger.mjs 的 scan、apply、rebuild。scan 找共同祖先並取得新的連續資料，apply 交易式更新事件和區塊，rebuild 重播單筆訂單。最後看 tests/ledger.test.mjs 的同高度反例。
6. src/server.mjs 是 loopback HTTP 伺服器，public/app.js 將 API 結果畫成訂單列表。scripts/experiment.mjs 直接呼叫同一個 EVM 與索引器，在每組實驗用新的記憶體資料庫隔離，不依賴網頁。
7. scripts/scaling.mjs 將局部修復和全新資料庫重掃逐列比對。metrics.mjs 計算統計。verify.mjs 用另外的計算方式檢查輸出及 CSV 一致性。

## 以程式交互順序理解

| 誰 | 做什麼 | 直接證據 |
| --- | --- | --- |
| 商家 | 開立固定金額的訂單 | InvoiceCreated 及鏈上 invoices(id) |
| Alice | approve 授權收款合約 | 代幣合約額度已設定，商家餘額仍為 0 |
| Alice | payInvoice(id) | 轉帳後的餘額、InvoicePaid、交易收據 |
| 索引器 | 掃描收款合約的日誌 | 區塊表、事件表和 orders |
| 前端 | 判斷確認次數 | 付款高度與最高高度之差再加 1 |
| 測試節點 | 還原快照後重建另一條分支 | 同一位置出現不同的雜湊 |
| 索引器 | 回到共同祖先，重建受影響的訂單 | orders 與合約一致，repairs 留下舊雜湊 |

## SQLite 結構

| 表 | 關鍵欄位 | 用途 |
| --- | --- | --- |
| network | singleton、identity | 限定鏈 ID、創世雜湊、合約地址、起始區塊雜湊及索引器模式 |
| blocks | h 主鍵、hash 唯一、parent | 目前分支的所有區塊，包含沒有事件的空區塊。最大 h 即游標。 |
| events | (hash, idx) 主鍵、(tx, idx) 唯一 | 僅收款合約的開單、付款、取消。外鍵連接 blocks，移除舊分支會連帶移除事件。 |
| orders | id 主鍵、amount、merchant、status、payer、created、updated、tx | 從有效事件建立的查詢表。amount 存文字化的最小整數單位，計算用 BigInt。 |
| repairs | seq、common、oldTip、newTip、oldHash、newHash、removed、affected | 記錄分歧及受影響筆數，不參與餘額計算。 |

本原型的單一服務會按序執行所有動作。合約狀態、SQLite 交易與外部出貨不是一筆分散式交易。索引器失敗後可以重查同一條鏈，但整個服務重啟會新建鏈。未實作多服務協調、外部出貨佇列、退款、實際錢包登入、跨鏈或商品履約。

## HTTP 介面

GET /api/state 先同步，再回傳 head、orders、balances、events、repairs、matches、canReplace 與 comparison。POST /api/action 使用 application/json，回傳最新狀態。瀏覽器必須同源。API 限示範用，沒有使用者驗證。

| action | 其他欄位 | 效果 |
| --- | --- | --- |
| create | amount 為十進位字串，例如 "25.50" | 建立 0.000001 至 5000 dUSD 的訂單 |
| pay | id 取自 orders、buyer 為 Alice 或 Bob | 授權並付款，記住付款前快照 |
| cancel | id | 取消仍待付款的訂單 |
| mine | n 為 1 至 6 的整數 | 新增空區塊 |
| replace | id 取自 canReplace.id、variant 為 pending 或 cancelled | 替換最後付款所在分支 |
| resync | 無 | 重複同步，檢查事件筆數 |

GET /show 顯示 evidence 生成的互動簡報，GET /evidence.csv 是同一批 96 組試驗。兩者不會隨當前新交易變動。即時畫面中的對照欄是重組當下快照，不會因後續重新付款而覆蓋。
