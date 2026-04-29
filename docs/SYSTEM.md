# Hauze システム全体像（Claude Code 向けコンテキスト）

> このドキュメントは Claude Code（ローカルAI）がコードを修正・生成する際に
> システム全体を理解するための設計書です。必ず読んでから作業してください。

---

## プロジェクト間の関係

```
hauze/                        ← AIネイティブ業務チャット（このリポジトリ）
  └─ Supabase Realtime チャット
  └─ Per-User AI Secretary（Claude Sonnet 4.6）
  └─ LINE / WhatsApp ブリッジ
  └─ Error Fix Agent への指令

unoramenappver1/              ← 飲食業務管理アプリ（別リポジトリ）
  └─ シフト管理 / 売上 / 日報 / 在庫
  └─ LINE連携（既存ユーザーの窓口）
  └─ Hauze に業務データをプッシュ

scripts/error-agent/          ← Mac mini 常駐デーモン
  └─ 両リポジトリのエラーを受け取り Claude Code で自動修正
```

---

## Hauze の技術スタック

| 層 | 技術 | バージョン |
|---|---|---|
| フレームワーク | Next.js (App Router) | 15 |
| 言語 | TypeScript | strict mode |
| スタイル | Tailwind CSS | v4 |
| DB / Auth / Realtime | Supabase | PostgreSQL + RLS + pgvector |
| AI | Anthropic Claude SDK | claude-sonnet-4-6 |
| ファイル保存 | Supabase Storage | message-attachments bucket |
| デプロイ | Vercel | |

---

## ディレクトリ構造と役割

```
src/
├── app/
│   ├── (auth)/              # 未認証ページ（login, signup）
│   ├── (app)/               # 認証済みページ（middleware で保護）
│   │   ├── layout.tsx       # サイドバー + ワークスペース取得
│   │   ├── page.tsx         # / → 最初のチャンネルにリダイレクト
│   │   └── channels/[channelId]/page.tsx  # メインチャット画面
│   └── api/
│       ├── ai/
│       │   ├── secretary/route.ts   # AI秘書ストリーミング（Tool Use対応）
│       │   └── transcribe/route.ts  # 音声 → Whisper 文字起こし
│       ├── upload/route.ts          # Supabase Storage ファイルアップロード
│       ├── channels/[channelId]/messages/route.ts  # メッセージ CRUD
│       └── integrations/
│           ├── push/route.ts        # 外部→Hauze チャンネル投稿
│           ├── ai-query/route.ts    # 外部→AI秘書 質問転送
│           └── error-report/route.ts # エラー受信→Mac mini転送
├── components/
│   ├── chat/
│   │   ├── chat-input.tsx    # 入力欄（音声・画像・ファイル・ドロップ対応）
│   │   ├── message-item.tsx  # メッセージ表示（画像・ファイル・ツールログ）
│   │   ├── message-list.tsx  # メッセージ一覧（自動スクロール）
│   │   └── voice-input-button.tsx  # MediaRecorder + Whisper
│   ├── layout/
│   │   └── sidebar.tsx       # チャンネル一覧・ユーザー情報
│   └── ui/
│       └── button.tsx        # shadcn 系UIコンポーネント
├── lib/
│   ├── ai/
│   │   ├── secretary.ts      # AI秘書本体（メモリ取得・Tool Use ループ）
│   │   └── tools.ts          # Tool Use 定義 + 実行ハンドラ
│   ├── supabase/
│   │   ├── client.ts         # ブラウザ用クライアント
│   │   ├── server.ts         # サーバー用クライアント（cookies対応）
│   │   └── middleware.ts     # 認証ガード（updateSession）
│   └── utils.ts              # cn(), formatTime(), formatDate()
├── middleware.ts              # Next.js ミドルウェア（認証リダイレクト）
└── types/index.ts             # 全型定義
```

---

## データベーススキーマ（Supabase）

### 主要テーブル

```sql
-- Hauze 側
profiles          -- ユーザー情報（ai_model, ai_api_key含む）
workspaces        -- ワークスペース
workspace_members -- メンバーシップ + ロール
channels          -- チャンネル（workspace_id で分離）
messages          -- メッセージ（message_type: text|voice|ai|system|image|file）
ai_memories       -- AI秘書の長期記憶（pgvector, importance スコア付き）
error_logs        -- 本番エラーログ（status: open|fixing|fixed|ignored）
```

### RLS の考え方
- ユーザーは自分が所属するワークスペースのデータのみ読める
- `ai_memories` は自分のもののみ（完全プライベート）
- `error_logs` は認証済みユーザーなら読める

---

## AI秘書の仕組み

```
ユーザーが @ai メッセージを送信
  ↓
POST /api/ai/secretary
  ↓
retrieveMemories() で長期記憶を取得
  ↓
Claude messages.create（Tool Use 有効）
  ↓
ツールが必要なら executeTool() で実行
  └─ get_sales / get_shifts / get_inventory_alerts → unoramen API
  └─ calculate → 安全な数式評価
  └─ save_memory / search_memories → Supabase ai_memories
  └─ dispatch_fix → Mac mini error-agent に修正指令
  ↓
レスポンスをストリーミングでクライアントに返す
  ↓
autoSaveMemory() で会話を記憶に保存（重要度スコア付き）
```

---

## 外部連携エンドポイント一覧

| エンドポイント | 方向 | 用途 |
|---|---|---|
| `POST /api/integrations/push` | 外部→Hauze | イベント通知（日報・シフト等） |
| `POST /api/integrations/ai-query` | 外部→AI秘書 | LINE から AI秘書に質問 |
| `POST /api/integrations/error-report` | 外部→Mac mini | エラー受信・自動修正トリガー |

認証: すべて `X-Hauze-Secret` ヘッダー

---

## よくあるコーディングパターン

### Supabase サーバー側クライアント
```typescript
import { createClient } from '@/lib/supabase/server'
const supabase = await createClient()
const { data: { user } } = await supabase.auth.getUser()
```

### Supabase ブラウザ側クライアント
```typescript
import { createClient } from '@/lib/supabase/client'
const supabase = createClient()  // await 不要
```

### API Route の認証パターン
```typescript
const { data: { user } } = await supabase.auth.getUser()
if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
```

### ストリーミングレスポンス
```typescript
return new Response(stream, {
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Transfer-Encoding': 'chunked' }
})
```

---

## 修正時の注意事項

1. **型安全を必ず守る** — `any` は使わない。unknown 経由で型ガードを書く
2. **RLSを壊さない** — サービスロールキーを使う場合は明示的にコメントを書く
3. **Supabase クライアントの使い分け** — ブラウザ/サーバーで別ファイルを使う
4. **ストリーミングAPIは `response.body` を必ず null チェック**
5. **`use client` / `use server` の境界を意識する**
6. **環境変数は `process.env.XXX` で参照し、`!` アサーションは最小限に**
7. **Next.js 15 の `params` は `Promise` 型** — `await params` または `use(params)` が必要

---

## 環境変数一覧

```env
# 必須
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
ANTHROPIC_API_KEY

# 外部連携
HAUZE_WEBHOOK_SECRET      # 受信認証
HAUZE_WORKSPACE_ID        # 通知先ワークスペース

# unoramen連携
UNORAMEN_API_URL
UNORAMEN_API_SECRET

# Error Fix Agent
ERROR_AGENT_URL           # Mac miniのアドレス（例: http://mac-mini.local:3010）
ERROR_AGENT_SECRET

# オプション
OPENAI_API_KEY            # Whisper文字起こし
```

---

## unoramenappver1 との連携ポイント

Hauze の AI秘書は以下の unoramen API を呼ぶ：

```
GET /api/hauze/sales?date=YYYY-MM-DD        # 売上データ
GET /api/hauze/shifts?week_start=YYYY-MM-DD # シフト
GET /api/hauze/inventory-alerts             # 在庫アラート
```

認証: `X-Unoramen-Secret` ヘッダー

unoramen 側は以下のエンドポイントに Push してくる：
```
POST /api/integrations/push  # 日報・シフト確定・売上アラート
```
