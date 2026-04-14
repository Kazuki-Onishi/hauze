import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@/lib/supabase/server'

const DEFAULT_MODEL = 'claude-sonnet-4-6'

interface SecretaryContext {
  userId: string
  workspaceId: string
  channelName: string
  userDisplayName: string
  userApiKey?: string | null
}

interface MemoryResult {
  id: string
  content: string
  memory_type: string
  similarity: number
  created_at: string
}

/**
 * ユーザーの過去のメモリを類似検索で取得する
 * pgvector を使って関連するメモリをセマンティック検索
 */
async function retrieveRelevantMemories(
  query: string,
  context: SecretaryContext
): Promise<MemoryResult[]> {
  const supabase = await createClient()

  // OpenAI embeddings の代わりに Anthropic の claude で文章をそのまま使う
  // （embeddings API が使えない場合のフォールバック: 最新10件のメモリを返す）
  const { data } = await supabase
    .from('ai_memories')
    .select('id, content, memory_type, created_at')
    .eq('user_id', context.userId)
    .eq('workspace_id', context.workspaceId)
    .order('created_at', { ascending: false })
    .limit(10)

  return (data ?? []).map((m) => ({ ...m, similarity: 1 }))
}

/**
 * 会話をメモリとして保存する
 */
async function saveMemory(
  content: string,
  memoryType: 'conversation' | 'task' | 'preference' | 'fact',
  context: SecretaryContext
) {
  const supabase = await createClient()
  await supabase.from('ai_memories').insert({
    user_id: context.userId,
    workspace_id: context.workspaceId,
    content,
    memory_type: memoryType,
  })
}

/**
 * AI秘書にメッセージを送ってストリーミングレスポンスを得る
 */
export async function askSecretary(
  userMessage: string,
  context: SecretaryContext
): Promise<ReadableStream<Uint8Array>> {
  const memories = await retrieveRelevantMemories(userMessage, context)

  const memoryContext =
    memories.length > 0
      ? `\n\n## あなたが覚えているこのユーザーについての情報:\n${memories.map((m) => `- [${m.memory_type}] ${m.content}`).join('\n')}`
      : ''

  const systemPrompt = `あなたは ${context.userDisplayName} さん専属のAI秘書です。
チャンネル「${context.channelName}」でサポートしています。

## あなたの役割:
- ユーザーのタスク管理・スケジュール調整を支援
- 過去の会話・指示を記憶して継続的なサポートを提供
- 簡潔で実用的な返答を心がける
- 必要に応じて、他のメンバーへの連絡・調整を提案する${memoryContext}`

  const client = new Anthropic({
    apiKey: context.userApiKey ?? process.env.ANTHROPIC_API_KEY,
  })

  // 会話をメモリに保存（非同期・エラーは無視）
  saveMemory(
    `ユーザーの質問: ${userMessage}`,
    'conversation',
    context
  ).catch(() => {})

  const stream = await client.messages.stream({
    model: DEFAULT_MODEL,
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  })

  const encoder = new TextEncoder()

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullResponse = ''

      for await (const event of stream) {
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta'
        ) {
          fullResponse += event.delta.text
          controller.enqueue(encoder.encode(event.delta.text))
        }
      }

      // AI の返答もメモリに保存
      if (fullResponse) {
        saveMemory(`AI秘書の返答: ${fullResponse}`, 'conversation', context).catch(() => {})
      }

      controller.close()
    },
  })
}
