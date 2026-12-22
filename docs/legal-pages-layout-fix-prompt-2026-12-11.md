# Post Bridge 法務頁排版修正 prompt（給 AdaL）

## 背景

`/privacy`、`/terms`、`/data-deletion` 三頁已上線，法務內文正確（Resend、無第三方 analytics、備份 rotate 寫法都已確認上線）。現在只修排版，不改內文實質內容、不改其他功能。

## 問題一：拿掉多餘的藍色 container

現況：只有部分章節被包在淺藍色背景 container 裡，看起來不一致——例如 Terms 第 3 節 Connected platforms 整節被包在藍框裡，但同頁的第 4、6 節是一般排版；Privacy 第 4 節 AI processing 被包在藍框裡，但 Terms 第 5 節 AI features 卻沒有。使用者覺得奇怪。

修正：三頁統一規則——**只有最上方的 "In short" 摘要框保留淺藍色 container**，其他所有章節一律用一般標題 + 內文 / 列表，不要包任何背景色 container。特別是：

- Privacy 第 4 節 AI processing — required：拿掉藍框，改為一般章節排版。
- Terms 第 3 節 Connected platforms：拿掉藍框，改為一般章節排版（標題 + 條列）。

效果：三頁的章節排版完全一致，不再有「某些點被額外包住」的感覺。

## 問題二：底部 Contact 區塊只留信箱

現況：三頁底部的 Contact 區塊寫著 "Questions about privacy: 0927bob@gmail.com."、"Support and legal contact: 0927bob@gmail.com."、"Data-deletion questions: 0927bob@gmail.com."。

修正：三頁底部的 Contact 區塊**只留信箱 0927bob@gmail.com**（保持 mailto 連結），刪掉前面的說明文字。頁面上方的 "Last updated" 與 Contact 識別行（營運者 WANG, WEI trading as Post Bridge、South Brisbane QLD 4101）不要動，那是法務識別資訊。

## 驗收

- 本機 build 後檢查三頁：除了 "In short" 之外，沒有任何章節包在藍色 container 裡；三頁底部的 Contact 區塊都只有信箱。
- 跑格式檢查（`ruff format --check`、frontend 與 mobile 的 `npm run format:check`）與相關測試，通過後 commit、push，等 CI 變綠再部署。
- 回報：列出改了哪些檔案，附上三頁修正後的截圖或檢查結果。
