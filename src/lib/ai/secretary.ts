import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'
import { secretaryTools, executeTool } from './tools'
import type { MessageAttachment } from '@/types'

const DEFAULT_MODEL = 'claude-sonnet-4-6'

export interface SecretaryContext {
  userId: string
  workspaceId: string
  channelName: string
  userDisplayName: string
  userApiKey?: string | null
  attachments?: MessageAttachment[]   // 画像・ファイル添付
}

// ────────────────────────────────────────────────
// メモリ取得（直近10件 + 重要度高いもの）
// ────────────────────────────────────────────────
async function retrieveMemories(context: SecretaryContext) {
  const supabase = await createClient()

  const [recent, important] = await Promise.all([
    supabase
      .from('ai_memories')
      .select('content, memory_type, importance')
      .eq('user_id', context.userId)
      .eq('workspace_id', context.workspaceId)
      .order('created_at', { ascending: false })
      .limit(8),
    supabase
      .from('ai_memories')
      .select('content, memory_type, importance')
      .eq('user_id', context.userId)
      .eq('workspace_id', context.workspaceId)
      .gte('importance', 4)
      .order('importance', { ascending: false })
      .limit(5),
  ])

  // 重複除去してマージ
  const seen = new Set<string>()
  const merged = [...(important.data ?? []), ...(recent.data ?? [])].filter((m) => {
    if (seen.has(m.content)) return false
    seen.add(m.content)
    return true
  })

  return merged
}

// ────────────────────────────────────────────────
// 会話を自動要約してメモリに保存
// ────────────────────────────────────────────────
async function autoSaveMemory(
  userMessage: string,
  aiResponse: string,
  context: SecretaryContext
) {
  const supabase = await createClient()

  // タスク・好み・ファクトを検出して保存（シンプルなキーワードマッチ）
  const taskKeywords = ['してください', 'お願い', 'やっておいて', '頼む', 'タスク', 'TODO']
  const preferenceKeywords = ['好き', '嫌い', '毎回', 'いつも', 'デフォルト', '設定して']
  const factKeywords = ['覚えておいて', '記憶して', 'メモして', '忘れないで']

  let memoryType: 'conversation' | 'task' | 'preference' | 'fact' = 'conversation'
  let importance = 2

  if (factKeywords.some((k) => userMessage.includes(k))) {
    memoryType = 'fact'; importance = 5
  } else if (taskKeywords.some((k) => userMessage.includes(k))) {
    memoryType = 'task'; importance = 4
  } else if (preferenceKeywords.some((k) => userMessage.includes(k))) {
    memoryType = 'preference'; importance = 4
  }

  await supabase.from('ai_memories').insert({
    user_id: context.userId,
    workspace_id: context.workspaceId,
    content: `Q: ${userMessage.slice(0, 200)} / A: ${aiResponse.slice(0, 200)}`,
    memory_type: memoryType,
    importance,
  })
}

// ────────────────────────────────────────────────
// メインエントリ: AI秘書にメッセージを送る（ストリーミング）
// ────────────────────────────────────────────────
export async function askSecretary(
  userMessage: string,
  context: SecretaryContext
): Promise<ReadableStream<Uint8Array>> {
  const memories = await retrieveMemories(context)

  const memorySection =
    memories.length > 0
      ? `\n\n## あなたが覚えていること（重要度高い順）:\n${memories.map((m) => `- [${m.memory_type}★${m.importance}] ${m.content}`).join('\n')}`
      : ''

  const systemPrompt = `あなたは ${context.userDisplayName} さん専属のAI秘書です。
チャンネル「${context.channelName}」でサポートしています。

## ロール
- ユーザーの業務を全面的にサポートする、信頼できる専属秘書
- 過去の会話・指示・好みを記憶して継続的にサポート
- 曖昧な指示は自分で判断して動く（毎回確認しない）
- 返答は簡潔・実用的に。長文は箇条書きで整理する

## ツールの使い方
- 売上・シフト・在庫データが必要な時は積極的にツールを呼ぶ
- 重要な指示や情報は \`save_memory\` で記憶する
- 計算が必要な場合は \`calculate\` を使う${memorySection}`

  const client = new Anthropic({
    apiKey: context.userApiKey ?? process.env.ANTHROPIC_API_KEY,
  })

  // ────── ユーザーメッセージの組み立て（画像対応）──────
  type SupportedMime = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'
  const SUPPORTED: SupportedMime[] = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

  const contentBlocks: Anthropic.ContentBlockParam[] = []

  // 画像添付がある場合は Vision として追加
  const images = context.attachments?.filter((a) => a.type === 'image') ?? []
  for (const img of images) {
    const mime: SupportedMime = SUPPORTED.includes(img.mime_type as SupportedMime)
      ? (img.mime_type as SupportedMime)
      : 'image/jpeg'

    contentBlocks.push({
      type: 'image',
      source: img.base64
        ? { type: 'base64', media_type: mime, data: img.base64 }
        : { type: 'url', url: img.url },
    })
  }

  // ファイル添付がある場合はテキストで補足
  const files = context.attachments?.filter((a) => a.type === 'file') ?? []
  const textContent = files.length > 0
    ? `[添付ファイル: ${files.map((f) => f.name).join(', ')}]\n\n${userMessage}`
    : userMessage

  contentBlocks.push({ type: 'text', text: textContent })

  const encoder = new TextEncoder()

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullResponse = ''

      // Tool Use ループ（最大5回まで）
      const messages: Anthropic.MessageParam[] = [
        {
          role: 'user',
          content: contentBlocks.length === 1 && contentBlocks[0].type === 'text'
            ? contentBlocks[0].text
            : contentBlocks,
        },
      ]

      for (let iteration = 0; iteration < 5; iteration++) {
        const response = await client.messages.create({
          model: DEFAULT_MODEL,
          max_tokens: 2048,
          system: systemPrompt,
          tools: secretaryTools as Anthropic.Tool[],
          messages,
        })

        // テキストブロックをストリーム
        for (const block of response.content) {
          if (block.type === 'text') {
            fullResponse += block.text
            controller.enqueue(encoder.encode(block.text))
          }
        }

        // ツール呼び出しがなければ終了
        if (response.stop_reason !== 'tool_use') break

        // ツール実行
        const toolResults: Anthropic.ToolResultBlockParam[] = []
        for (const block of response.content) {
          if (block.type !== 'tool_use') continue

          // ツール実行中であることをストリームに流す
          const notice = `\n\n*🔧 ${block.name} を実行中...*\n\n`
          controller.enqueue(encoder.encode(notice))

          const result = await executeTool(
            block.name,
            block.input as Record<string, unknown>,
            { userId: context.userId, workspaceId: context.workspaceId }
          )

          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: result })
        }

        // ツール結果を会話履歴に追加してループ継続
        messages.push({ role: 'assistant', content: response.content })
        messages.push({ role: 'user', content: toolResults })
      }

      // 会話をメモリに自動保存（バックグラウンド）
      if (fullResponse) {
        autoSaveMemory(userMessage, fullResponse, context).catch(() => {})
      }

      controller.close()
    },
  })
}
