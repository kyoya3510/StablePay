# 實驗重現與資料字典

在專案根目錄跑 npm ci --ignore-scripts、npm test、npm run reproduce。初次安裝時需要 npm 套件來源，實驗本身只依賴本機合約。用 node scripts/verify.mjs evidence 核對隨附的保存版，或用 node scripts/verify.mjs results 檢查重跑版。兩份都有時，可比較 summary.json 與 policies.csv，數值應相同。原始交易雜湊、測試地址、Gas 及時延可能變動。

## 主要實驗

- 總共 96 組。第 1 至 24 組正常付款。第 25 至 48 組移除付款。第 49 至 72 組改為取消。第 73 至 96 組改由 Bob 付款。
- 每組都從相同起始快照進行獨立實驗。歷史與新索引器共用同一組真實本機合約交易，資料庫各自隔離。基準組是關閉雜湊與父子檢查的消融版本，不是原型程式直接執行的輸出。
- 每個替換類別有四種金額，每種金額有 1 到 6 個區塊的替換深度。正常控制組在四個區間內各有六筆金額。正常組的 confirmations 是最後追蹤到的 6 次確認，正常組不做替換。
- 在主實驗中兩位買家都會預先授權，付款位於第 8 個區塊。在網頁第一次付款時只有一名買家授權，付款通常位於第 7 個區塊。這是刻意的差異，讓主實驗可在同一個區塊深度改由 Bob 付款。
- 第 45 組為 200 dUSD、深度 3 的空區塊替換。共同祖先 7、原頂端與新頂端高度 10，商家餘額從 200 歸零。第 93 組是相同金額與深度但由 Bob 改付，商家餘額不變。

## trials.csv 和 trials.json

| 欄位 | 定義 |
| --- | --- |
| trial、scenario、invoiceId | 序號、情境、鏈上訂單識別碼 |
| units、balanceBefore、balanceAfter | 訂單與商家餘額，以 10 的負六次方 dUSD 為單位。金額除以 1,000,000 才是顯示值。 |
| confirmations、common、oldTip、newTip | 原付款確認數、共同祖先、兩條鏈頂端高度 |
| oldHash、newHash、aliceTx | 兩個頂端雜湊和原付款交易雜湊 |
| removedEvents、affectedOrders | 移除的舊收款事件數及局部重建的訂單數 |
| truthStatus、truthPayer | 直接讀合約的狀態及付款人標籤 |
| baselineStatus、baselinePayer、baselineWrong | 高度基準的判斷及與合約不符指標，1 代表不符 |
| repairedStatus、repairedPayer、repairedWrong | 局部重建的判斷及與合約不符指標。實驗程式會比對 ID、金額、商家、狀態及付款人。 |
| createGas、approveGas、paymentGas | 原分支的開單、Alice 授權和付款 Gas 用量，不包括 Bob 授權 |
| heightSyncMs、hashSyncMs | 替換後或正常組最後一次同步的程序內毫秒數。高度組先執行，兩者工作內容不同。 |
| k1Wait 至 k6Wait、tieredWait | 正常控制組第一次符合條件時，比付款區塊多等的區塊數。替換組不填。 |

## policies.csv、summary.json

每個策略針對 48 個最終未收款情境計算 cases 和 exposedUnits。前者為原付款確認數已達策略門檻的筆數，後者為它們的最小單位金額加總。正常付款的 24 筆才用於計算 meanExtraBlocks 和 maxExtraBlocks。這是同一批資料的反事實比較，沒有真的下出貨指令。策略門檻是實驗參數，未以真實商家資料做最佳化。

費用、脫鉤、消費者續付和真實分支機率均未納入。四個金額等權與深度等權時，固定三次與分級都提早放行 32 筆。若只看深度 1，固定三次暴露為 0，分級為 4 dUSD。別把整組 41.6% 直接套用到市場。

## scaling.csv 和 scaling.json

每個規模有 10 次。prefixOrders 為未付款的舊訂單數，rows 為比對的總訂單數，first 說明先測哪一組。inc 與 full 分別為局部重建及整段重掃。Headers、LogReads、Rebuilt、Ms 依序代表標頭查詢、事件查詢、重建訂單筆數及同步毫秒。allRowsEqual 只會在程式先斷言整份訂單清單相同後寫入 1。每種規模排序後取第 5、6 筆耗時的平均作中位數。

比較時每個區塊查一次事件，兩種方法用相同事件解析與資料庫邏輯。計時不包含建立空資料庫及驗證。單一區塊替換時，局部讀 5 次標頭和 1 次事件。若歷史有 200 張舊單，完整讀取 206 次標頭和 203 次事件。支援成批事件查詢的系統會有不同成本。

## 證據範圍

environment.json 列出主實驗環境和當次臨時合約地址。tests-node22.txt 與 tests-node24.txt 為實際測試輸出。verify 會核對 CSV/JSON、案例覆蓋、主要結果與等待策略，不會從已終止的記憶體鏈取回收據。需要重新執行合約時，使用 npm run reproduce。詳細背景來源見研究報告的超連結註腳。
