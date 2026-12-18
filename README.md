# StablePay

**穩定幣收款系統的區塊重組與自動對帳**

當收款頁已顯示「付款完成」，包含這筆付款的區塊卻被替換，商家要怎麼知道？StablePay 在本機 Ethereum 虛擬機上重現這個情境，對照智慧合約和 SQLite 的訂單紀錄，再比較不同出貨門檻的影響。

[研究報告 PDF](docs/StablePay_Report.pdf)　[簡報 PDF](docs/StablePay_Handout.pdf)　[互動實驗回放](docs/StablePay_Demo.html)　[安裝與操作](docs/RUNBOOK.md)　[實驗方法與資料字典](docs/REPRODUCE.md)

> 本專題使用程序內的測試鏈與六位小數的模擬代幣 dUSD。無美元儲備或兌付功能，不接受真實資金。出貨判斷僅供實驗。

## 一筆付款如何從帳本消失

[第 45 組實驗](evidence/trials.csv) 中，Alice 在第 8 個區塊支付 200 dUSD。鏈高到 10 時，這筆付款已有 3 次確認。測試程式以 3 個空區塊取代原分支，鏈高仍是 10，付款卻已消失。

| 核對來源 | 替換前 | 替換後 |
| --- | --- | --- |
| 直接查詢合約 | Alice 已付款 | 待付款 |
| 只記錄最後掃描高度 | Alice 已付款 | Alice 已付款，與合約不符 |
| 比對區塊雜湊並局部重建 | Alice 已付款 | 待付款，與合約一致 |

下載互動回放的 HTML 檔後，以瀏覽器開啟。第 3 頁可切換付款消失、商家取消或 Bob 改付。第 7 頁可調整固定確認次數，比較提早放行的訂單總額。回放讀取已保存的實驗資料，不會建立新交易。

## 設計

![StablePay 的交易與對帳流程](docs/architecture.png)

1. 商家在合約建立訂單。買家先授權，再按訂單金額支付，代幣由買家直接轉給商家。
2. 索引器比對區塊雜湊。發現分支變化時，回查最後一個共同區塊。
3. 將新舊分支涉及的訂單 ID 取聯集，重播這些訂單的有效事件，再把區塊、事件、訂單與修復紀錄放在同一筆 SQLite 交易中提交。

[收款合約](contracts/StablePay.sol)　[索引器](src/ledger.mjs)　[出貨門檻](src/policy.mjs)　[元件、資料表與 API](docs/IMPLEMENTATION.md)

## 實驗結果

| 研究問題 | 測試設計 | 本機結果 |
| --- | --- | --- |
| 帳本和合約一致嗎？ | 24 組正常付款、72 組同高度替換 | 正常組兩種方法皆一致。替換組只看高度有 72 組不一致，局部重建後為 0 組。 |
| 每次都要重掃歷史嗎？ | 10、50、200 筆歷史訂單，各比較 10 次 | 30 次的完整訂單清單都相同。200 筆歷史、替換 1 個區塊時，事件查詢由 203 次降至 1 次，局部方法另讀 5 次區塊標頭。 |
| 等多久才放行？ | 48 組最終未收款情境，另以 24 組正常付款計算等待 | 固定 3 次與分級策略都平均多等 2 個區塊、提早放行 32 筆，總額分別為 2,096 與 1,224 dUSD。 |

在這組等權實驗中，分級策略讓提早放行的訂單總額減少 41.6%。若只看深度 1 的替換案例，分級會先放行 4 dUSD，固定 3 次則為 0。這些結果取決於金額與深度分布，無法推估主網重組頻率、真實損失或共識最終性。

[96 組逐筆資料](evidence/trials.csv)　[30 組重建比較](evidence/scaling.csv)　[七種確認策略](evidence/policies.csv)　[統計摘要](evidence/summary.json)

## 本機執行

建議使用 Node.js 24 與 npm。曾以 Linux x64 的 Node.js 22.16.0 及 24.24.0 執行測試。首次安裝需連網，合約與測試均在本機執行。

~~~bash
npm ci --ignore-scripts
npm test
npm start
~~~

看到啟動網址後，開啟 [本機收款頁](http://127.0.0.1:3000)。建立 25.50 dUSD 訂單，以 Alice 付款，增加兩個區塊，再按「替換成空區塊」。可觀察鏈高維持不變，商家餘額回到零，訂單回到待付款。按 Ctrl+C 結束。重啟服務會另建一條測試鏈。

## 重現與核對

| 命令 | 驗證範圍 |
| --- | --- |
| `node scripts/verify.mjs evidence` | 只需 Node.js，核對已保存的 CSV、JSON、統計與條件組合 |
| `npm test` | 編譯合約並執行 23 項測試 |
| `npm run reproduce` | 重跑主要實驗與重建比較，輸出到 results，保留 evidence 原始紀錄 |
| `node scripts/brief.mjs results` | 用重跑後的資料產生新的離線回放 |

也可從 GitHub 的 **Actions** 選取 [Verify StablePay](.github/workflows/verify.yml)，手動執行測試並比對統計。此工作流程只有手動觸發，無須提供錢包或額外金鑰。環境、交易雜湊與耗時可能因執行批次而不同。

## 資料與授權

沿用 StablePay 原型的 MockUSD、合約架構及編譯流程。此版修改商家權限及取消事件，重寫後端、對帳邏輯、介面及比較實驗。程式實作、測試設計和文件使用生成式 AI 輔助。原始程式保留 [MIT 授權](LICENSE)。

技術依據包含 [ERC-20](https://eips.ethereum.org/EIPS/eip-20)、[Geth 事件通知](https://geth.ethereum.org/docs/interacting-with-geth/rpc/pubsub)、[SQLite 交易](https://www.sqlite.org/transactional.html) 與 [Ethereum PoS](https://ethereum.org/developers/docs/consensus-mechanisms/pos/)。詳細出處收錄於研究報告。
