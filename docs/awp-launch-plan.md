# AWP Launch Plan

> 目標: GitHubスター獲得 + 思想の拡散  
> 期間: 約6週間

---

## Phase 0: 準備（1週間）

### やること
- [ ] リポジトリ名を決める（"awp"より短くキャッチーなもの）
- [ ] ドメイン取得（任意）
- [ ] 英語READMEの骨格を書く
- [ ] Twitterアカウント（英語発信用）を準備

### 成果物
- GitHubリポジトリ（プライベート）
- README草稿

---

## Phase 1: MVP構築（3〜4週間）

### 絶対に作るもの（これだけあれば伝わる）

**1. チャンネルチャット**
- Supabase Realtime でリアルタイムメッセージ
- チャンネル分離（#general, #daily-report 等）

**2. Per-User AI サイドバー**
- 各ユーザーに専属AI（Claude API）
- 会話を覚えている（pgvector でメモリ）
- サイドバーにAIが常駐している見た目

**3. 委任ボタン**
- どのメッセージにも「AIに任せる」ボタン
- AIがタスクを要約して返す

**4. 音声入力**
- ブラウザマイク → Whisper → テキスト変換
- 既にLINEで実装した経験あり

### 作らなくていいもの（MVP対象外）
- Agent-to-Agent通信
- マーケットプレイス
- モバイルアプリ

### 技術スタック
```
Next.js (App Router)
Supabase (DB + Auth + Realtime + pgvector)
Claude API (Anthropic)
Whisper API (音声)
Tailwind CSS + shadcn/ui
Vercel (デプロイ)
```

---

## Phase 2: 見せ方の準備（1週間）

### デモ動画（30秒）
シナリオ：
1. ユーザーAがチャンネルにメッセージを投稿
2. 「AIに任せる」ボタンを押す
3. ユーザーAのAIがタスクを処理して返答
4. ユーザーBのAIが内容を要約して通知

ツール: Loom or OBS

### README（英語）
```
# [プロジェクト名]

AI agents as first-class workspace members.

[30秒デモGIF]

## The Problem
...

## The Solution
...

## Quick Start
...
```

### HN投稿文の準備
```
Show HN: [name] – workspace where AI agents are members, not bots
```

---

## Phase 3: ローンチ（1日）

### 同日に全部投げる

| 媒体 | 内容 |
|---|---|
| GitHub | パブリック公開 |
| Hacker News | Show HN 投稿（平日 9-11am EST が最適） |
| Twitter/X | デモ動画 + リンク |
| Product Hunt | ローンチページ |
| Reddit | r/MachineLearning, r/LocalLLaMA |

---

## タイムライン

```
Week 1    : リポジトリ・README骨格・環境構築
Week 2-3  : チャンネルチャット + AI サイドバー実装
Week 4    : 委任ボタン + 音声入力 + メモリ
Week 5    : デモ動画撮影・README完成・英語磨き
Week 6    : ローンチ
```

---

## 成功の定義（最低ライン）

- HNでフロントページ入り（100コメント以上）
- GitHubスター 500以上（1週間以内）
- Twitter インプレッション 10万以上

---

## 次のアクション（今すぐ）

1. **リポジトリ名を決める**
2. **GitHubリポジトリ作成（プライベート）**
3. **Next.js + Supabase でプロジェクト初期化**
