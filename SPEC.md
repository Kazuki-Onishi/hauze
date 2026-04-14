# Hauze 統合仕様書

> バージョン: 0.1.0  
> 最終更新: 2026-04-14  
> ステータス: ドラフト

---

## 概要

Hauze と **unoramenappver1** は独立したアプリケーションだが、**双方向のデータ連携**によって一体的に機能する。

```
┌─────────────────────────────────────────────────────────┐
│                    データフロー全体像                     │
│                                                         │
│  unoramenappver1 (飲食業務アプリ)                        │
│  ┌────────────────────────────────────────┐             │
│  │  売上 / シフト / 日報 / 予約 / 在庫     │             │
│  └──────────┬─────────────────▲───────────┘             │
│             │ Push通知・イベント  │ コマンド実行          │
│             ▼                 │                         │
│  ┌─────────────────────────────────────┐                │
│  │           Hauze (AIチャット)         │                │
│  │  チャンネル / AI秘書 / Realtime      │                │
│  └─────────────────────────────────────┘                │
└─────────────────────────────────────────────────────────┘
```

---

## 連携パターン

### パターン A: unoramenappver1 → Hauze（Push）

unoramenappver1 で発生したイベントを Hauze のチャンネルに自動投稿する。

| イベント | 投稿先チャンネル | 内容 |
|---|---|---|
| 日報提出 | `#日報` | スタッフ名・売上・特記事項 |
| シフト確定 | `#シフト` | 週間シフト表 |
| 売上アラート | `#アラート` | 目標比・前日比 |
| 在庫アラート | `#アラート` | 発注推奨アイテム |
| 予約通知 | `#予約` | 予約者・人数・時間 |

**実装方法:**

```typescript
// unoramenappver1 側: イベント発生時に Hauze の API を呼ぶ
await fetch(`${HAUZE_API_URL}/api/integrations/push`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Hauze-Secret': process.env.HAUZE_WEBHOOK_SECRET,
  },
  body: JSON.stringify({
    workspace_id: 'xxx',
    channel_name: '日報',          // チャンネル名で指定
    event_type: 'daily_report',
    payload: {
      staff_name: '田中',
      sales: 185000,
      note: '雨天で来客少なめ',
    },
  }),
})
```

---

### パターン B: Hauze → unoramenappver1（Pull / コマンド）

Hauze の AI秘書が unoramenappver1 のデータを取得・操作する。

| ユーザーの発言 | AI秘書のアクション |
|---|---|
| `@ai 今週のシフト教えて` | unoramenappver1 の `/api/shifts` を呼び出して整形 |
| `@ai 昨日の売上は？` | `/api/sales?date=yesterday` を呼び出してサマリ |
| `@ai Aさんのシフトを変更して` | `/api/shifts/update` を呼び出して承認フロー起動 |
| `@ai 在庫確認して` | `/api/inventory` を呼び出してアラート一覧 |

**実装方法:**

AI秘書に「ツール」として unoramenappver1 の API をバインドする（Claude Tool Use）：

```typescript
// src/lib/ai/tools/unoramen.ts
export const unoramenTools = [
  {
    name: 'get_sales',
    description: '指定日の売上データを取得する',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD 形式' },
        store_id: { type: 'string' },
      },
      required: ['date'],
    },
  },
  {
    name: 'get_shifts',
    description: '週間シフトを取得する',
    input_schema: {
      type: 'object',
      properties: {
        week_start: { type: 'string', description: 'YYYY-MM-DD (月曜日)' },
      },
      required: ['week_start'],
    },
  },
  {
    name: 'get_inventory_alerts',
    description: '在庫アラート一覧を取得する',
    input_schema: { type: 'object', properties: {} },
  },
]
```

---

### パターン C: 共有 Supabase（同一プロジェクト運用）

最もシンプルな連携。**両アプリが同一の Supabase プロジェクトを使う**。

```
Supabase Project (shared)
├── auth.users               ← 共通認証
├── public.profiles          ← Hauze ユーザー情報
├── public.workspaces        ← Hauze ワークスペース
├── public.channels          ← Hauze チャンネル
├── public.messages          ← Hauze メッセージ
├── public.ai_memories       ← AI秘書メモリ
│
├── public.organizations     ← unoramen 店舗情報
├── public.staff             ← unoramen スタッフ
├── public.sales             ← unoramen 売上
├── public.shifts            ← unoramen シフト
└── public.daily_reports     ← unoramen 日報
```

メリット:
- Supabase Realtime でリアルタイム同期が自動
- RLS で適切なアクセス制御
- API を経由しないので低レイテンシ

デメリット:
- 両アプリのスキーマ変更が影響し合う可能性
- 将来の分離が難しくなる

**推奨: MVP段階では共有 Supabase で進め、スケール後に分離する。**

---

## API インターフェース仕様

### Hauze が外部に提供する API

#### `POST /api/integrations/push`

外部サービスから Hauze チャンネルにメッセージを投稿する。

**認証:** `X-Hauze-Secret` ヘッダー（環境変数 `HAUZE_WEBHOOK_SECRET` と照合）

**リクエスト:**

```json
{
  "workspace_id": "uuid",
  "channel_name": "日報",
  "event_type": "daily_report | shift_confirmed | sales_alert | inventory_alert | custom",
  "payload": {
    // イベント種別ごとに異なる（下記参照）
  }
}
```

**payload の型 (event_type 別):**

```typescript
// daily_report
{
  staff_name: string
  store_name: string
  date: string           // YYYY-MM-DD
  sales: number          // 売上（円）
  customer_count: number
  note?: string
}

// shift_confirmed
{
  week_start: string     // YYYY-MM-DD
  store_name: string
  shifts: Array<{
    staff_name: string
    date: string
    start_time: string
    end_time: string
  }>
}

// sales_alert
{
  store_name: string
  date: string
  actual_sales: number
  target_sales: number
  diff_percent: number   // 達成率 (%)
  alert_level: 'info' | 'warning' | 'critical'
}

// inventory_alert
{
  items: Array<{
    name: string
    current_stock: number
    unit: string
    reorder_point: number
  }>
}
```

**レスポンス:**

```json
{ "ok": true, "message_id": "uuid" }
```

---

#### `POST /api/integrations/ai-query`

外部サービスが Hauze の AI秘書に質問を投げる（LINE経由など）。

**認証:** `X-Hauze-Secret`

**リクエスト:**

```json
{
  "workspace_id": "uuid",
  "user_identifier": "line_user_id or staff_id",
  "query": "今日の売上どうだった？",
  "context": {
    "store_id": "xxx",
    "date": "2026-04-14"
  }
}
```

**レスポンス (Server-Sent Events or JSON):**

```json
{ "answer": "本日の売上は185,000円で、目標の95%達成です。..." }
```

---

### unoramenappver1 が Hauze に公開する API

#### `GET /api/hauze/sales`

**認証:** `X-Unoramen-Secret`

```json
{
  "date": "2026-04-14",
  "store_id": "xxx"
}
```

**レスポンス:**

```json
{
  "date": "2026-04-14",
  "store_name": "うのラーメン 祇園店",
  "sales": 185000,
  "customer_count": 142,
  "target": 195000,
  "achievement_rate": 0.949
}
```

---

#### `GET /api/hauze/shifts`

```json
{ "week_start": "2026-04-14" }
```

**レスポンス:**

```json
{
  "week_start": "2026-04-14",
  "shifts": [
    {
      "staff_name": "田中",
      "date": "2026-04-14",
      "start_time": "10:00",
      "end_time": "18:00"
    }
  ]
}
```

---

#### `GET /api/hauze/inventory-alerts`

**レスポンス:**

```json
{
  "alerts": [
    {
      "item_name": "豚骨",
      "current_stock": 5,
      "unit": "kg",
      "reorder_point": 10,
      "urgency": "high"
    }
  ]
}
```

---

## 環境変数

### Hauze 側

```env
# 外部からの書き込みを認証するシークレット
HAUZE_WEBHOOK_SECRET=your-strong-secret

# unoramenappver1 へのアクセス
UNORAMEN_API_URL=https://your-unoramen-app.vercel.app
UNORAMEN_API_SECRET=your-unoramen-secret
```

### unoramenappver1 側

```env
# Hauze へのイベント投稿
HAUZE_API_URL=https://hauze.vercel.app
HAUZE_WEBHOOK_SECRET=your-strong-secret
HAUZE_WORKSPACE_ID=your-workspace-uuid

# Hauze からのクエリ受付
UNORAMEN_API_SECRET=your-unoramen-secret
```

---

## 実装ロードマップ

### Phase 1: 片方向（unoramen → Hauze）

- [ ] Hauze: `POST /api/integrations/push` エンドポイント実装
- [ ] unoramen: 日報提出時に Hauze へ通知を送る
- [ ] unoramen: シフト確定時に Hauze へ通知を送る

### Phase 2: AI秘書によるデータ取得（Hauze → unoramen）

- [ ] unoramen: `/api/hauze/sales`, `/api/hauze/shifts`, `/api/hauze/inventory-alerts` 実装
- [ ] Hauze: AI秘書に Claude Tool Use として unoramen ツールをバインド
- [ ] Hauze: `@ai 今週のシフト` などのコマンドで動作確認

### Phase 3: 共有 Supabase による完全統合

- [ ] Supabase プロジェクトの統合（または Supabase Realtime を使ったリアルタイム同期）
- [ ] LINE → Hauze AI秘書 への橋渡し（LINEブリッジ）
- [ ] 承認ワークフロー（Hauzeで承認 → unoramenで反映）

---

## セキュリティ考慮事項

- `X-Hauze-Secret` / `X-Unoramen-Secret` は最低32文字のランダム文字列
- 本番環境では Supabase Edge Functions / Vercel Serverless で処理
- ユーザーのAPIキー（BYOK）は暗号化してDBに保存（`pgcrypto` 推奨）
- RLS によりユーザーは自分のデータのみアクセス可能

---

## 用語集

| 用語 | 説明 |
|---|---|
| Hauze | AIネイティブ業務チャットプラットフォーム |
| unoramenappver1 | 飲食業務管理アプリ（シフト・売上・在庫・日報） |
| AI秘書 | 各ユーザー専属のAIエージェント。記憶・ツール呼び出し可能 |
| BYOK | Bring Your Own Key。ユーザーが自分のAPIキーを持ち込む方式 |
| Push連携 | unoramen → Hauze へのイベント通知 |
| Pull連携 | Hauze AI秘書 → unoramen からのデータ取得 |
| LINEブリッジ | LINE → Hauze へメッセージを橋渡しする中継層 |
