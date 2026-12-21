# BubbleFish Manager｜泡泡魚場管理系統

這是一個可在 GitHub Codespaces 開發的 iPhone 管理 App 起始專案，包含：
- Expo / React Native iPhone App
- Node.js + Express API
- SQLite 開發資料庫
- LINE Official Account Messaging API Webhook
- 公開訂購表單頁面

## 重要的 LINE 限制
1. LINE Webhook 能接收設定完成後的新事件（例如客人傳訊息、加入好友），不是匯入完整歷史聊天紀錄。
2. LINE 官方帳號管理後台人工發送的訊息，不會自動完整同步到本系統。請在 App 中手動標記「已回覆」。
3. 收款、出貨、到貨等狀態不是 LINE 自動提供的資訊，必須由管理者在 App 更新，或另行串接可靠的金流／物流系統。
4. LINE 顯示名稱不是可靠的法律姓名；請只收集訂單必要資料，並妥善保護客戶資料。

## 1. Codespaces 啟動後端
在 Codespaces 終端機：

```bash
cd server
cp .env.example .env
npm install
npm run dev
```

修改 `server/.env`：
- `ADMIN_PASSWORD`：管理員登入密碼
- `ADMIN_TOKEN`：長隨機字串，作為 API token
- `PUBLIC_ORDER_KEY`：公開訂購表單網址的隨機金鑰
- LINE 串接欄位稍後在 LINE Developers 建立 Messaging API channel 後填入

後端預設埠號 4000。Codespaces 會提示轉發埠號，請把 4000 設為 Private（不要公開管理 API）。公開訂購表單需另行設定部署與存取方式，勿將管理 API 公開。

## 2. LINE Webhook
1. 在 LINE Official Account Manager 啟用 Messaging API，並連到 LINE Developers Provider / Channel。
2. 在 LINE Developers 的 Messaging API 設定頁，將 Webhook URL 設為：`https://你的公開後端網址/line/webhook`
3. 開啟 Use webhook。
4. 將 Channel access token 與 Channel secret 放進 `server/.env`。
5. 後端必須部署在有 HTTPS 的公開網址，Codespaces 暫時網址只適合測試，可能變更或休眠。

## 3. 啟動 iPhone App
在 Codespaces 另一個終端機：

```bash
cd mobile
npm install
npx expo start --tunnel
```

在 `mobile/.env` 設定：

```env
EXPO_PUBLIC_API_URL=https://你的後端轉發網址
```

在 iPhone 安裝 Expo Go，掃描 QR code 測試。Expo Go 是開發預覽，不是正式上架 App。

## 4. 正式安裝到 iPhone
正式 iOS App 需要 Apple Developer 的簽署與建置流程。可使用 EAS Build 雲端建置：

```bash
cd mobile
npx eas-cli login
npx eas-cli build:configure
npx eas-cli build --platform ios
```

要安裝到自己的 iPhone，可依 Apple 當時提供的簽署方式使用 Ad Hoc / TestFlight；公開上架需符合 App Store 審核規範。Apple Developer Program 可能需要付費，未成年請由家長協助帳號、付款與合約事項。

## 5. 目前功能
- 管理員登入（MVP token 驗證）
- 儀表板統計：客戶、訂單、已收款／未收款、已到貨／未到貨、待回覆
- 客戶列表
- 訂單建立、列表、狀態更新
- 魚貨庫存建立、列表、數量更新
- LINE Webhook 新訊息建立客戶／訊息紀錄並標記待回覆
- 公開訂購表單 `/order?key=PUBLIC_ORDER_KEY`

## 6. 上線前必做
此專案是可運行的 MVP 起點，不是已完成資安稽核的商用系統。上線前至少要：
- 將 SQLite 改為具備備份的託管 PostgreSQL
- 使用正式身分驗證、權限分級、HTTPS、速率限制與稽核紀錄
- 將管理 API 與公開表單分開部署／限制存取
- 加密敏感資料並制定保存期限、刪除流程及隱私權告知
- 由家長／合法營運者協助處理商業、付款、客戶個資與 Apple 開發者帳號事項
