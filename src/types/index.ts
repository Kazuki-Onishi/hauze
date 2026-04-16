export type UserRole = 'admin' | 'member' | 'guest'

export interface Profile {
  id: string
  email: string
  display_name: string
  avatar_url: string | null
  ai_model: 'claude' | 'gemini' | 'gpt'
  ai_api_key: string | null
  created_at: string
}

export interface Workspace {
  id: string
  name: string
  slug: string
  description: string | null
  owner_id: string
  created_at: string
}

export interface Channel {
  id: string
  workspace_id: string
  name: string
  description: string | null
  is_private: boolean
  created_by: string
  created_at: string
}

// メッセージに添付できるメディア
export interface MessageAttachment {
  type: 'image' | 'file' | 'audio'
  url: string           // Supabase Storage の公開URL
  name: string          // 元のファイル名
  size: number          // バイト数
  mime_type: string
  // 画像の場合: Claude Vision に渡すための base64 (送信時のみ、DBには保存しない)
  base64?: string
}

export interface Message {
  id: string
  channel_id: string
  user_id: string | null
  ai_user_id: string | null
  content: string
  message_type: 'text' | 'voice' | 'ai' | 'system' | 'image' | 'file'
  metadata: {
    attachments?: MessageAttachment[]
    transcribed_from?: string   // 音声から文字起こしされた場合の元テキスト
    tool_calls?: ToolCallRecord[]
    [key: string]: unknown
  }
  created_at: string
  profile?: Profile
}

// AI秘書のツール実行ログ
export interface ToolCallRecord {
  tool: string
  input: Record<string, unknown>
  output: string
}

export interface AIMemory {
  id: string
  user_id: string
  workspace_id: string
  content: string
  embedding: number[] | null
  memory_type: 'conversation' | 'task' | 'preference' | 'fact'
  importance: number      // 1-5 重要度スコア
  created_at: string
}

// Claude Tool Use の型
export interface ClaudeTool {
  name: string
  description: string
  input_schema: {
    type: 'object'
    properties: Record<string, { type: string; description: string }>
    required?: string[]
  }
}

export interface AIMessage {
  role: 'user' | 'assistant'
  content: string | ContentBlock[]
}

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
