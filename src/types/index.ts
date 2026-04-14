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

export interface Message {
  id: string
  channel_id: string
  user_id: string | null
  ai_user_id: string | null
  content: string
  message_type: 'text' | 'voice' | 'ai' | 'system'
  metadata: Record<string, unknown>
  created_at: string
  profile?: Profile
}

export interface AIMemory {
  id: string
  user_id: string
  workspace_id: string
  content: string
  embedding: number[] | null
  memory_type: 'conversation' | 'task' | 'preference' | 'fact'
  created_at: string
}

export interface AIMessage {
  role: 'user' | 'assistant'
  content: string
}
