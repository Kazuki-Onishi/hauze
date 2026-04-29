import { GoogleGenerativeAI, type Part, type FunctionDeclaration } from '@google/generative-ai'
import { createClient } from '@/lib/supabase/server'
import { secretaryTools, executeTool } from './tools'
import type { MessageAttachment } from '@/types'

const DEFAULT_MODEL = 'gemini-2.0-flash'

export interface SecretaryContext {
  userId: string
  workspaceId: string
  channelName: string
  userDisplayName: string
  userApiKey?: string | null
  attachments?: MessageAttachment[]
}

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

  const seen = new Set<string>()
  const merged = [...(important.data ?? []), ...(recent.data ?? [])].filter((m) => {
    if (seen.has(m.content)) return false
    seen.add(m.content)
    return true
  })

  return merged
}

async function autoSaveMemory(
  userMessage: string,
  aiResponse: string,
  context: SecretaryContext
) {
  const supabase = await createClient()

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

  const apiKey = context.userApiKey ?? process.env.GEMINI_API_KEY ?? ''
  const genAI = new GoogleGenerativeAI(apiKey)

  const functionDeclarations: FunctionDeclaration[] = secretaryTools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    parameters: tool.input_schema as any,
  }))

  const model = genAI.getGenerativeModel({
    model: DEFAULT_MODEL,
    systemInstruction: systemPrompt,
    tools: [{ functionDeclarations }],
  })

  // 画像添付をGemini Parts形式に変換
  const parts: Part[] = []

  const images = context.attachments?.filter((a) => a.type === 'image') ?? []
  for (const img of images) {
    if (img.base64) {
      parts.push({
        inlineData: {
          mimeType: img.mime_type || 'image/jpeg',
          data: img.base64,
        },
      })
    }
  }

  const files = context.attachments?.filter((a) => a.type === 'file') ?? []
  const textContent = files.length > 0
    ? `[添付ファイル: ${files.map((f) => f.name).join(', ')}]\n\n${userMessage}`
    : userMessage

  parts.push({ text: textContent })

  const encoder = new TextEncoder()

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let fullResponse = ''

      const chat = model.startChat()
      let chatResult = await chat.sendMessage(parts)

      for (let iteration = 0; iteration < 5; iteration++) {
        const response = chatResult.response
        const functionCalls = response.functionCalls()

        if (!functionCalls || functionCalls.length === 0) {
          const text = response.text()
          fullResponse += text
          controller.enqueue(encoder.encode(text))
          break
        }

        // ツール実行
        const toolResultParts: Part[] = []
        for (const call of functionCalls) {
          const notice = `\n\n*🔧 ${call.name} を実行中...*\n\n`
          controller.enqueue(encoder.encode(notice))

          const result = await executeTool(
            call.name,
            call.args as Record<string, unknown>,
            { userId: context.userId, workspaceId: context.workspaceId }
          )

          toolResultParts.push({
            functionResponse: {
              name: call.name,
              response: { result },
            },
          })
        }

        chatResult = await chat.sendMessage(toolResultParts)
      }

      if (fullResponse) {
        autoSaveMemory(userMessage, fullResponse, context).catch(() => {})
      }

      controller.close()
    },
  })
}
