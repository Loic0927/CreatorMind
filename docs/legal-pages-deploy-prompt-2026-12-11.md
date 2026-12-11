# Post Bridge 法務頁部署 prompt（給 AdaL / Codex）

## 背景

線上 https://postbridge.dev 的 `/privacy`、`/terms`（已在 2026-12-11 上午現場確認）仍顯示舊的 TODO 佔位文字，例如「TODO: legal text — describe account, connected-platform, post, and performance data.」。最新部署的 commit `0045223` 只改了註冊同意和帳號刪除，沒有包含法務頁內文。完整的法務內文 v2（2026-12-08 定稿）尚未上線。

## 任務

把以下三個公開頁面的佔位內容，換成 `legal-pages-draft-v2.md` 的正式內文，然後部署上線：

| 頁面 | 內文來源 |
|---|---|
| `/privacy` | v2 草稿第 1 節 Privacy Policy |
| `/terms` | v2 草稿第 2 節 Terms of Service |
| `/data-deletion` | v2 草稿第 3 節 Data Deletion |

內文來源以隨附的 `legal-pages-draft-v2.md` 為準；如果 repo 裡已有舊版草稿，以隨附的 v2 為準。頁面設計維持現狀：英文、寬度 720–760px 置中、標題 + Last updated + 聯絡方式在上方、有 "In short" 摘要框、編號章節、表格、Gemini 與 Instagram/TikTok 權限的提示框。

## 已定事項（不要改動、不要自行發揮）

- 營運者寫法：`WANG, WEI trading as Post Bridge`；公開地址只寫 `South Brisbane QLD 4101, Australia`，**絕對不要**刊出 ASIC 註冊文件上的完整街道地址（那也是住家地址，僅供 Meta Business Verification 用）。
- ABN 號碼：除非使用者明確要求顯示，否則不要寫；**不要自己編號碼**。
- 最低年齡 16+，註冊時以聲明方式確認，不收集出生日期。
- Google Gemini AI 處理是使用 Post Bridge 的必要條件，註冊時必須同意。
- TikTok 發文在上線時不提供（等 Content Posting API 另外審核通過才開放）。
- 帳號刪除目標是 30 天內完成，是目標不是保證；不要寫成「立即永久刪除」。
- 全文維持英文。

## 三個 [TO CONFIRM] 的處理方式

1. **Email 廠商（Privacy §5）**：到 postbridge-prod 線上 app container 或 VM 的 `.env.oci` 查 `POSTBRIDGE_SMTP_*`，確認實際是哪家服務寄登入驗證信（例如 SendGrid / SES / OCI Email Delivery），寫實際名稱。**不要猜。**（注意：不要去 Creana 那台 VM 查。）
2. **Analytics / error tracking（Privacy §5）**：從程式碼和 production 設定確認是否有啟用任何第三方分析或錯誤追蹤。如果確認沒有，寫 "We do not currently use third-party analytics or error-tracking services."。**不要猜。**
3. **OCI 備份保留期限（Privacy §7、Data Deletion §4）**：在確認出真實數字之前，只寫 "backups are removed as those backups rotate"，**不要寫任何天數**。`scripts/oci/backup-postgres.sh` 裡的 14 天只是本地檔案保留期，不是 OCI 備份保留期。另外注意：DB 備份上傳器目前是壞的（缺少 `upload_file` import），修復它是另外的工作，不要在本任務順手改它的行為；本任務只確保頁面不寫錯數字。

另外兩點同樣不可自行宣稱：

4. **Gemini 訓練用途**：在確認線上 `GEMINI_API_KEY` 屬於付費 CreatorMind 專案之前，**不要**寫「不會用於訓練」之類的承諾。v2 草稿的寫法（依 Google 該服務條款處理）已經是正確的，保持原樣。
5. **Meta data-deletion callback**：在程式碼中找到並測試通過之前，**不要**寫 Post Bridge 有處理 Meta 自動化 data-deletion callback。上線時只提供 Data Deletion 說明頁（`/data-deletion`）加上 app 內刪除和 email 刪除。

## 前置檢查

- 確認 `backend/auth_api.py` 的刪除流程：雲端媒體清理失敗時**不可以**回傳成功。如果還沒修，先修好再發佈刪除相關的文字。
- 確認 migration `20261208_0022` 是否已套用；未套用才執行，不要重複執行。
- 部署時 API / worker / web / mobile 一起部署，不要只部署 web。

## 部署後

- 到 Meta App 後台把 Data Deletion URL 設為 `https://postbridge.dev/data-deletion`。
- 驗收：用 curl 直接抓線上 `/privacy`、`/terms`、`/data-deletion`，確認三頁都不再含有 "TODO: legal text"，且內容與 v2 草稿一致；確認註冊流程的 16+ 聲明與 Gemini 必要同意仍正常運作。
- 回報：列出三個 [TO CONFIRM] 各自最後寫上去的文字（或仍待確認的原因），以及驗收的 curl 結果。
