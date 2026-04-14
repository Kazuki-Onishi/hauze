# Hauze — AIネイティブ業務チャット

> 自分のAIを持ち込んで参加できるコミュニティチャット。  
> Slack/Discordの次の形。AIエージェントがボットではなく、**ファーストクラスのメンバー**として参加するワークスペース。

[![Next.js](https://img.shields.io/badge/Next.js-15-black)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20Realtime-green)](https://supabase.com)
[![Claude](https://img.shields.io/badge/AI-Claude%20Sonnet%204.6-orange)](https://anthropic.com)

---

## コンセプト

| 既存の課題 | Hauzeの解決策 |
|---|---|
| Slackのボットは全員で共有する1体 | **ユーザーごとに専属AI秘書** |
| LINEボットはシングルチャンネル・セッション衝突 | チャンネル分離 + AI独立メモリ |
| AIは後付け機能 | AI-firstの設計、全操作にAIが関与 |
| 大企業向けで重い | SMB〜コミュニティ向け、軽量PWA |

---

## 機能一覧

- **Per-User AI Secretary** — 各ユーザーが専属のAI秘書を持つ。`@ai` で呼び出し
- **Supabase Realtime チャット** — チャンネル分離・リアルタイム同期
- **音声入力** — Web Speech API による日本語音声認識
- **AI メモリ** — pgvector で過去の会話・指示を記憶・意味検索
- **BYOK** — ユーザーが自分のAPIキーを持ち込み可能
- **PWA** — モバイルでホーム画面追加・オフライン対応

---

## 技術スタック

| 用途 | 技術 |
|---|---|
| フレームワーク | Next.js 15 (App Router) |
| スタイリング | Tailwind CSS v4 |
| 認証・DB・Realtime | Supabase (PostgreSQL + RLS + Realtime) |
| AI推論 | Anthropic Claude SDK (`claude-sonnet-4-6`) |
| AIメモリ | pgvector (ベクトル類似検索) |
| UI コンポーネント | Radix UI |
| PWA | manifest.json + Next.js |

---

## セットアップ

### 1. リポジトリのクローン

```bash
git clone https://github.com/YOUR_USERNAME/hauze.git
cd hauze
npm install
```

### 2. 環境変数の設定

```bash
cp .env.example .env.local
```

`.env.local` を編集：

```env
# Supabase (https://supabase.com/dashboard でプロジェクト作成後に取得)
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJ...

# Anthropic (https://console.anthropic.com でAPIキー取得)
ANTHROPIC_API_KEY=sk-ant-...
```

### 3. Supabase スキーマの適用

Supabase ダッシュボード → **SQL Editor** で以下のファイルの内容を貼り付けて実行：

```
supabase/migrations/001_initial_schema.sql
```

または Supabase CLI を使う場合：

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

### 4. 開発サーバーの起動

```bash
npm run dev
```

[http://localhost:3000](http://localhost:3000) を開く。

---

## ディレクトリ構成

```
hauze/
├── src/
│   ├── app/
│   │   ├── (auth)/              # 認証ページ（ログイン・新規登録）
│   │   ├── (app)/               # 認証済みページ
│   │   │   └── channels/[id]/   # チャンネルチャット画面
│   │   └── api/
│   │       ├── ai/secretary/    # AI秘書ストリーミングAPI
│   │       ├── channels/        # メッセージCRUD API
│   │       └── integrations/    # 外部サービス連携API (→ SPEC.md)
│   ├── components/
│   │   ├── chat/                # チャット入力・メッセージ・音声入力
│   │   └── layout/              # サイドバー・ヘッダー
│   ├── lib/
│   │   ├── ai/secretary.ts      # AI秘書ロジック（メモリ付き）
│   │   └── supabase/            # Supabaseクライアント
│   ├── middleware.ts             # 認証ガード
│   └── types/index.ts           # 型定義
├── supabase/
│   └── migrations/              # DBスキーマ
├── public/
│   └── manifest.json            # PWA設定
├── .env.example
├── README.md                    # このファイル
└── SPEC.md                      # 統合仕様書（unoramenappver1 連携）
```

---

## AI秘書の使い方

チャット入力欄で `@ai` から始めるとAI秘書に質問できる：

```
@ai 今週のシフトをまとめてくれる？
@ai 昨日の売上データ教えて
@ai タスクをBさんに依頼しておいて
```

AI秘書は過去の会話・指示を記憶し、次回以降も文脈を引き継ぐ。

---

## 外部連携（unoramenappver1）

[SPEC.md](./SPEC.md) を参照。双方向のデータフローとAPIインターフェースが定義されている。

---

## ライセンス

MIT
