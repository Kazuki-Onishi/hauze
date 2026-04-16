# Hauze Error Fix Agent

Mac mini に常駐し、本番エラーを自動で検知・修正・デプロイするエージェント。

```
本番エラー発生（Vercel）
  → Sentry または Vercel Log Drain がキャッチ
  → Hauze /api/integrations/error-report に通知
  → このエージェントが Claude Code で修正
  → git push → Vercel が自動デプロイ
```

---

## セットアップ（Mac mini で実行）

### 1. 依存インストール

```bash
cd hauze/scripts/error-agent
npm install
```

### 2. 環境変数の設定

```bash
cp .env.example .env
# .env を編集して各値を設定
```

### 3. Claude Code CLI が入っていることを確認

```bash
claude --version
# 入っていない場合:
npm install -g @anthropic-ai/claude-code
```

### 4. 起動テスト

```bash
npm run dev
# → ポート 3010 でリッスン開始
```

### 5. 疎通確認

```bash
curl http://localhost:3010/health
# → {"status":"ok","isFixing":false,"queueLength":0,...}
```

### 6. pm2 で常駐化

```bash
npm install -g pm2
npm run pm2:start

# Mac 再起動後も自動起動
pm2 startup
pm2 save
```

---

## 外部からのアクセス設定

Mac mini はローカルネットワーク内にいるため、Vercel（外部）からアクセスできるようにする必要がある。

### オプション A: ngrok（簡単・推奨）

```bash
# インストール
brew install ngrok

# 起動（毎回URLが変わる）
ngrok http 3010

# 固定URLにしたい場合は ngrok の有料プラン
```

`.env` の `ERROR_AGENT_URL` に ngrok の URL を設定する。

### オプション B: Cloudflare Tunnel（無料・固定URL）

```bash
brew install cloudflared

# トンネル作成
cloudflared tunnel create hauze-error-agent
cloudflared tunnel route dns hauze-error-agent error-agent.yourdomain.com

# 起動
cloudflared tunnel run hauze-error-agent
```

### オプション C: 固定IP + ポート開放

ルーターの設定でポート 3010 を Mac mini に転送。

---

## Sentry との連携

Sentry ダッシュボード → Settings → Integrations → Webhooks

```
URL: https://hauze.vercel.app/api/integrations/error-report
Headers:
  X-Hauze-Secret: your-webhook-secret
Events: issue (新規エラーのみ)
```

---

## Vercel Log Drain との連携

Vercel ダッシュボード → Project → Settings → Log Drains

```
Endpoint: https://hauze.vercel.app/api/integrations/error-report
Headers:
  X-Hauze-Secret: your-webhook-secret
Sources: Lambda (エラーログのみ)
```

---

## 手動でエラーを送るテスト

```bash
curl -X POST http://localhost:3010/fix \
  -H "Content-Type: application/json" \
  -H "X-Agent-Secret: your-agent-secret" \
  -d '{
    "error_log_id": "test-001",
    "source": "custom",
    "level": "error",
    "message": "TypeError: Cannot read properties of undefined (reading '\''content'\'')",
    "file_path": "src/lib/ai/secretary.ts",
    "line_number": 42,
    "repo_path": "/Users/onish/hauze"
  }'
```

---

## ログ確認

```bash
# pm2 のログをリアルタイムで見る
npm run pm2:log

# または直接
tail -f logs/out.log
```

---

## 安全装置

- **型チェック必須**: `tsc --noEmit` が通らない修正はコミットしない
- **変更なしの場合**: コミットせずに `ignored` ステータスにする
- **信頼度 < 0.6**: Claude が自信を持てない場合は修正しない
- **同時修正は1件まで**: キューで直列処理（git競合防止）
- **5分タイムアウト**: Claude Code が長時間かかった場合は中断
