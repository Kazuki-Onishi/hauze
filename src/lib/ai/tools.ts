import type { ClaudeTool } from '@/types'

/**
 * AI秘書が使えるツール一覧
 * Claude Tool Use (function calling) で実行される
 */
export const secretaryTools: ClaudeTool[] = [
  {
    name: 'get_sales',
    description: '指定日の売上データをunoramenappver1から取得する。「昨日の売上」「今日の売上」などの質問に使う。',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD 形式。"today"か"yesterday"も可' },
        store_name: { type: 'string', description: '店舗名（省略可）' },
      },
      required: ['date'],
    },
  },
  {
    name: 'get_shifts',
    description: '週間シフト表をunoramenappver1から取得する。「今週のシフト」「来週のシフト」などに使う。',
    input_schema: {
      type: 'object',
      properties: {
        week_start: { type: 'string', description: '週の開始日（月曜）YYYY-MM-DD。省略すると今週' },
        staff_name: { type: 'string', description: '特定スタッフのシフトを見る場合に指定' },
      },
      required: [],
    },
  },
  {
    name: 'get_inventory_alerts',
    description: '在庫アラート一覧を取得する。発注推奨アイテム、在庫不足の確認に使う。',
    input_schema: {
      type: 'object',
      properties: {
        urgency: { type: 'string', description: '"high" | "medium" | "all" (デフォルト: "all")' },
      },
      required: [],
    },
  },
  {
    name: 'calculate',
    description: '数値計算を行う。売上合計、原価率、シフト時間計算など。',
    input_schema: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: '計算式。例: "185000 * 0.3" や "(100+200)/3"' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'save_memory',
    description: '重要な情報・指示・好みをユーザーの長期記憶に保存する。「〇〇を覚えておいて」「次回から〇〇して」などに使う。',
    input_schema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '記憶する内容' },
        memory_type: {
          type: 'string',
          description: '"preference"（好み・設定）| "task"（タスク・TODO）| "fact"（ファクト・情報）',
        },
      },
      required: ['content', 'memory_type'],
    },
  },
  {
    name: 'search_memories',
    description: '過去の記憶・会話履歴をキーワードで検索する。',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '検索キーワード' },
      },
      required: ['query'],
    },
  },
  {
    name: 'dispatch_fix',
    description: 'Mac miniの自動修正エージェントにコード修正を指示する。「このエラーを直して」「unoramenの〇〇を修正して」「〇〇を実装して」などに使う。hauzeとunoramenappver1の両リポジトリを修正できる。',
    input_schema: {
      type: 'object',
      properties: {
        repo: {
          type: 'string',
          description: '修正対象リポジトリ。"hauze"（このチャットアプリ）または "unoramen"（飲食業務管理アプリ）',
        },
        instruction: {
          type: 'string',
          description: '修正内容の自然言語指示。具体的に何をどう直すか説明する',
        },
        error_message: {
          type: 'string',
          description: 'エラーメッセージ（あれば）',
        },
        file_path: {
          type: 'string',
          description: '対象ファイルパス（あれば）',
        },
      },
      required: ['repo', 'instruction'],
    },
  },
]

/**
 * ツール実行ハンドラ
 */
export async function executeTool(
  toolName: string,
  input: Record<string, unknown>,
  context: { userId: string; workspaceId: string }
): Promise<string> {
  switch (toolName) {
    case 'get_sales': {
      const unoramenUrl = process.env.UNORAMEN_API_URL
      const secret = process.env.UNORAMEN_API_SECRET
      if (!unoramenUrl || !secret) return 'unoramenappver1 との連携が設定されていません。'

      let date = String(input.date ?? 'today')
      if (date === 'today') date = new Date().toISOString().split('T')[0]
      if (date === 'yesterday') {
        const d = new Date(); d.setDate(d.getDate() - 1)
        date = d.toISOString().split('T')[0]
      }

      try {
        const res = await fetch(`${unoramenUrl}/api/hauze/sales?date=${date}`, {
          headers: { 'X-Unoramen-Secret': secret },
        })
        if (!res.ok) return `売上データの取得に失敗しました（${res.status}）`
        const data = await res.json()
        return JSON.stringify(data)
      } catch {
        return '売上データの取得中にエラーが発生しました。'
      }
    }

    case 'get_shifts': {
      const unoramenUrl = process.env.UNORAMEN_API_URL
      const secret = process.env.UNORAMEN_API_SECRET
      if (!unoramenUrl || !secret) return 'unoramenappver1 との連携が設定されていません。'

      const today = new Date()
      const dayOfWeek = today.getDay()
      const monday = new Date(today)
      monday.setDate(today.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1))
      const weekStart = String(input.week_start ?? monday.toISOString().split('T')[0])

      try {
        const res = await fetch(
          `${unoramenUrl}/api/hauze/shifts?week_start=${weekStart}`,
          { headers: { 'X-Unoramen-Secret': secret } }
        )
        if (!res.ok) return `シフトデータの取得に失敗しました（${res.status}）`
        const data = await res.json()
        return JSON.stringify(data)
      } catch {
        return 'シフトデータの取得中にエラーが発生しました。'
      }
    }

    case 'get_inventory_alerts': {
      const unoramenUrl = process.env.UNORAMEN_API_URL
      const secret = process.env.UNORAMEN_API_SECRET
      if (!unoramenUrl || !secret) return 'unoramenappver1 との連携が設定されていません。'

      try {
        const res = await fetch(`${unoramenUrl}/api/hauze/inventory-alerts`, {
          headers: { 'X-Unoramen-Secret': secret },
        })
        if (!res.ok) return `在庫データの取得に失敗しました（${res.status}）`
        const data = await res.json()
        return JSON.stringify(data)
      } catch {
        return '在庫データの取得中にエラーが発生しました。'
      }
    }

    case 'calculate': {
      try {
        const expr = String(input.expression ?? '')
        // 安全な数値計算のみ許可（文字列・関数呼び出しを排除）
        if (!/^[\d\s+\-*/().%]+$/.test(expr)) {
          return '計算式に使用できない文字が含まれています。'
        }
        const result = Function(`"use strict"; return (${expr})`)()
        return `計算結果: ${result}`
      } catch {
        return '計算式が無効です。'
      }
    }

    case 'save_memory': {
      const { createClient } = await import('@/lib/supabase/server')
      const supabase = await createClient()
      const content = String(input.content ?? '')
      const memoryType = String(input.memory_type ?? 'fact') as 'preference' | 'task' | 'fact' | 'conversation'

      const { error } = await supabase.from('ai_memories').insert({
        user_id: context.userId,
        workspace_id: context.workspaceId,
        content,
        memory_type: memoryType,
        importance: 3,
      })

      return error ? '記憶の保存に失敗しました。' : `記憶しました: "${content}"`
    }

    case 'search_memories': {
      const { createClient } = await import('@/lib/supabase/server')
      const supabase = await createClient()
      const query = String(input.query ?? '')

      const { data } = await supabase
        .from('ai_memories')
        .select('content, memory_type, created_at')
        .eq('user_id', context.userId)
        .eq('workspace_id', context.workspaceId)
        .ilike('content', `%${query}%`)
        .order('importance', { ascending: false })
        .limit(5)

      if (!data || data.length === 0) return `"${query}" に関する記憶は見つかりませんでした。`
      return data.map((m) => `[${m.memory_type}] ${m.content}`).join('\n')
    }

    case 'dispatch_fix': {
      const agentUrl = process.env.ERROR_AGENT_URL
      const secret = process.env.ERROR_AGENT_SECRET
      if (!agentUrl || !secret) return 'Error Fix Agent の接続設定がありません（ERROR_AGENT_URL / ERROR_AGENT_SECRET）。'

      const repo = String(input.repo ?? 'hauze')
      const instruction = String(input.instruction ?? '')
      const errorMessage = String(input.error_message ?? instruction)
      const filePath = input.file_path ? String(input.file_path) : undefined

      const errorLogId = `manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

      try {
        const res = await fetch(`${agentUrl}/fix`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-agent-secret': secret,
          },
          body: JSON.stringify({
            error_log_id: errorLogId,
            source: 'hauze-chat',
            level: 'manual',
            message: errorMessage,
            repo_key: repo,
            instruction,
            ...(filePath ? { file_path: filePath } : {}),
          }),
        })

        if (!res.ok) {
          const text = await res.text()
          return `修正指示の送信に失敗しました（${res.status}）: ${text}`
        }

        const data = await res.json() as { ok: boolean; queued: number }
        return `✅ ${repo} の修正指示をMac miniに送信しました（キュー: ${data.queued}件）\n修正完了後、自動でgit push & Vercelデプロイされます。`
      } catch (e) {
        return `Error Fix Agent への接続に失敗しました: ${String(e)}`
      }
    }

    default:
      return `未知のツール: ${toolName}`
  }
}
