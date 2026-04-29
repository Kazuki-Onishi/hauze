# unoramenappver1 — Claude Code 向けコンテキスト（error-agent 用）

> このファイルは Mac mini の Error Fix Agent が unoramenappver1 のエラーを修正する際に
> Claude Code に渡すシステムコンテキストです。

---

## プロジェクト概要

飲食店（ラーメン店）向け総合管理システム。
在庫・原価・シフト・勤怠・POS・予約・HACCP・AI連携を統合した Next.js Webアプリ。

デプロイ: Vercel  
リポジトリ: `/Users/onish/unoramenappver1`

---

## 技術スタック

| カテゴリ | 技術 |
|---|---|
| フレームワーク | Next.js (App Router) + TypeScript |
| DB / Auth | Supabase (PostgreSQL + Supabase Auth) |
| UI | Tailwind CSS v4 + shadcn/ui (Radix UI) |
| フォーム | React Hook Form + Zod |
| クライアントState | TanStack Query + Zustand |
| AI | Google Gemini API（メイン）、OpenAI（サブ） |
| 外部連携 | LINE Messaging API、Square（決済）、Funfo（売上同期） |
| テスト | Vitest + Playwright |

---

## 重要なディレクトリ

```
src/
├── app/
│   ├── (app)/             # 認証済みルート（管理者・オーナー）
│   ├── staff/             # スタッフ向けルート
│   └── api/
│       ├── line/          # LINE Webhook（複雑・慎重に）
│       ├── ai/            # AI推論エンドポイント
│       ├── hauze/         # Hauze AI秘書向けデータAPI
│       └── cron/          # バッチ処理
├── features/              # 機能ドメインロジック
├── lib/
│   ├── supabase/          # client/server/middleware
│   ├── gemini-client.ts   # Gemini APIラッパー
│   └── sales-import.ts    # 売上インポート（大型・複雑）
└── types_db.ts            # Supabase自動生成型（直接編集禁止）
```

---

## 修正時の必須ルール

1. **`org_id` フィルタを必ず入れる** — マルチテナント構成。抜けるとデータ漏洩
2. **`types_db.ts` を直接編集しない** — Supabase CLI 自動生成ファイル
3. **`src/lib/sales-import.ts` は慎重に** — 複雑な大型ファイル。最小限の変更に留める
4. **LINE Webhook の変更前に `docs/line-platform-architecture.md` を読む**
5. **`middleware.ts` と `middleware_disabled.ts` を混同しない**
6. **型は `types_db.ts` から参照する**（ドメイン型は各 feature の `types.ts`）

---

## よく使うコマンド

```bash
npm run dev          # 開発サーバー起動
npm run build        # ビルド（修正後に必ず確認）
npm run lint         # ESLint
npm test             # Vitest
```

---

## Hauze との連携エンドポイント

このアプリは Hauze に以下の API を提供する：

```
GET /api/hauze/sales             # 売上データ（X-Unoramen-Secret 認証）
GET /api/hauze/shifts            # シフトデータ
GET /api/hauze/inventory-alerts  # 在庫アラート
```

Hauze からイベントを受け取る際は `/api/integrations/push` を叩く。
詳細は `docs/hauze-integration-plan.md` 参照。

---

## 認証・権限の構造

- Supabase Auth（JWT）
- `users_orgs` テーブルでロール管理（`system_owner` / `manager` / `staff`）
- `middleware.ts` が `/staff/*` などを認証チェック
- RLS は `org_id` ベース

---

## 環境変数（主要）

```env
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
GEMINI_API_KEY
OPENAI_API_KEY
LINE_CHANNEL_SECRET
LINE_CHANNEL_ACCESS_TOKEN
HAUZE_API_URL          # Hauze への通知先
HAUZE_WEBHOOK_SECRET
UNORAMEN_API_SECRET    # Hauze からの受信認証
```
