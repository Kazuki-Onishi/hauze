# hauze — Claude Code 向けコンテキスト（error-agent 用）

> このファイルは Mac mini の Error Fix Agent が hauze のエラーを修正する際に
> Claude Code に渡すシステムコンテキストです。
> 詳細な設計は `hauze/docs/SYSTEM.md` も参照してください。

---

## プロジェクト概要

AIネイティブ業務チャットプラットフォーム。
Per-User AI Secretary（専属AI秘書）と Supabase Realtime チャットが核心。

デプロイ: Vercel  
リポジトリ: `/Users/onish/hauze`

---

## 技術スタック

| カテゴリ | 技術 |
|---|---|
| フレームワーク | Next.js 15 (App Router) + TypeScript strict |
| DB / Auth / Realtime | Supabase (PostgreSQL + RLS + pgvector) |
| AI | Anthropic Claude SDK（claude-sonnet-4-6）+ Tool Use |
| スタイル | Tailwind CSS v4 |
| ファイル保存 | Supabase Storage (message-attachments) |
| デプロイ | Vercel |

---

## 重要なディレクトリ

```
src/
├── app/
│   ├── (auth)/                     # login / signup
│   ├── (app)/channels/[channelId]/ # メインチャット（Realtime）
│   └── api/
│       ├── ai/secretary/           # AI秘書ストリーミング（Tool Use）
│       ├── ai/transcribe/          # Whisper 文字起こし
│       ├── upload/                 # Supabase Storage アップロード
│       ├── channels/[id]/messages/ # メッセージ CRUD
│       └── integrations/           # 外部連携（push / ai-query / error-report）
├── lib/
│   ├── ai/secretary.ts   # AI秘書本体（メモリ取得・Tool Use ループ・ストリーミング）
│   └── ai/tools.ts       # Tool 定義 + executeTool() ハンドラ
└── types/index.ts        # 全型定義
```

---

## 修正時の必須ルール

1. **Next.js 15 の `params` は `Promise` 型** — `await params` か `use(params)` が必要
2. **Supabase クライアントを使い分ける**
   - ブラウザ: `import { createClient } from '@/lib/supabase/client'`（await 不要）
   - サーバー: `import { createClient } from '@/lib/supabase/server'`（await 必要）
3. **`use client` / `use server` の境界を守る** — Server Component で useState は使えない
4. **RLS を壊さない** — サービスロールキーを使う場合は明示的にコメントを書く
5. **ストリーミング API は `response.body` を null チェックする**
6. **型安全を守る** — `any` は使わない

---

## よく使うコマンド

```bash
npm run dev          # 開発サーバー
npm run build        # ビルド
npx tsc --noEmit     # 型チェック（修正後に必ず確認）
```

---

## 外部連携エンドポイント（認証: X-Hauze-Secret）

```
POST /api/integrations/push        # 外部→チャンネル投稿
POST /api/integrations/ai-query    # 外部→AI秘書に質問
POST /api/integrations/error-report # エラー受信→Mac mini転送
```

---

## 環境変数（主要）

```env
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
ANTHROPIC_API_KEY
HAUZE_WEBHOOK_SECRET
UNORAMEN_API_URL
UNORAMEN_API_SECRET
ERROR_AGENT_URL
ERROR_AGENT_SECRET
```
