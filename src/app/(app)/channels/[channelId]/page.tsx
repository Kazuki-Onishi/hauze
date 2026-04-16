'use client'

import { useEffect, useState, useCallback, use } from 'react'
import { Hash } from 'lucide-react'
import { MessageList } from '@/components/chat/message-list'
import { ChatInput } from '@/components/chat/chat-input'
import { createClient } from '@/lib/supabase/client'
import type { Message, Channel } from '@/types'

interface ChannelPageProps {
  params: Promise<{ channelId: string }>
}

export default function ChannelPage({ params }: ChannelPageProps) {
  const { channelId } = use(params)
  const [messages, setMessages] = useState<Message[]>([])
  const [channel, setChannel] = useState<Channel | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string>('')
  const [workspaceId, setWorkspaceId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)

  const supabase = createClient()

  // 初期データ取得
  useEffect(() => {
    async function load() {
      setIsLoading(true)

      const { data: { user } } = await supabase.auth.getUser()
      if (user) setCurrentUserId(user.id)

      // チャンネル情報
      const { data: ch } = await supabase
        .from('channels')
        .select('*')
        .eq('id', channelId)
        .single()
      if (ch) {
        setChannel(ch)
        setWorkspaceId(ch.workspace_id)
      }

      // メッセージ取得
      const { data: msgs } = await supabase
        .from('messages')
        .select('*, profile:profiles(id, display_name, avatar_url)')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: true })
        .limit(100)

      setMessages((msgs as Message[]) ?? [])
      setIsLoading(false)
    }

    load()
  }, [channelId])

  // Supabase Realtime でリアルタイム更新
  useEffect(() => {
    const subscription = supabase
      .channel(`messages:${channelId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `channel_id=eq.${channelId}`,
        },
        async (payload) => {
          // プロフィール情報を追加取得
          const { data: msg } = await supabase
            .from('messages')
            .select('*, profile:profiles(id, display_name, avatar_url)')
            .eq('id', payload.new.id)
            .single()

          if (msg) {
            setMessages((prev) => [...prev, msg as Message])
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(subscription)
    }
  }, [channelId])

  const handleSendMessage = useCallback(
    async (content: string, attachments?: import('@/types').MessageAttachment[]) => {
      await fetch(`/api/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content,
          message_type: attachments?.some((a) => a.type === 'image') ? 'image' : 'text',
          metadata: attachments?.length ? { attachments } : undefined,
        }),
      })
    },
    [channelId]
  )

  const handleAskAI = useCallback(
    async (userMessage: string, attachments?: import('@/types').MessageAttachment[]) => {
      const displayContent = attachments?.length
        ? `@ai ${userMessage || '(添付ファイル)'}`
        : `@ai ${userMessage}`

      // ユーザーのメッセージをチャンネルに投稿
      await fetch(`/api/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: displayContent,
          message_type: 'text',
          metadata: attachments?.length ? { attachments } : undefined,
        }),
      })

      // AI秘書にストリーミングリクエスト
      const response = await fetch('/api/ai/secretary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: userMessage, channelId, workspaceId, attachments }),
      })

      if (!response.ok || !response.body) return

      // ストリーミングでAI返答を組み立て
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let aiResponse = ''

      // AI返答の仮メッセージを追加
      const tempId = `temp-${Date.now()}`
      setMessages((prev) => [
        ...prev,
        {
          id: tempId,
          channel_id: channelId,
          user_id: null,
          ai_user_id: currentUserId,
          content: '',
          message_type: 'ai',
          metadata: {},
          created_at: new Date().toISOString(),
          profile: undefined,
        } as Message,
      ])

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        aiResponse += decoder.decode(value, { stream: true })

        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, content: aiResponse } : m))
        )
      }

      // 最終的なAIメッセージをDBに保存
      await fetch(`/api/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: aiResponse,
          message_type: 'ai',
          ai_user_id: currentUserId,
        }),
      })

      // 仮メッセージを削除（Realtimeで本物が来る）
      setMessages((prev) => prev.filter((m) => m.id !== tempId))
    },
    [channelId, currentUserId, workspaceId]
  )

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-zinc-900">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col bg-zinc-900">
      {/* チャンネルヘッダー */}
      <div className="flex h-14 items-center gap-2 border-b border-zinc-700 px-4">
        <Hash size={18} className="text-zinc-400 shrink-0" />
        <div>
          <h1 className="font-semibold text-zinc-100">{channel?.name ?? ''}</h1>
          {channel?.description && (
            <p className="text-xs text-zinc-500">{channel.description}</p>
          )}
        </div>
      </div>

      {/* メッセージ一覧 */}
      <MessageList messages={messages} currentUserId={currentUserId} />

      {/* 入力欄 */}
      <ChatInput
        channelName={channel?.name ?? ''}
        onSendMessage={handleSendMessage}
        onAskAI={handleAskAI}
      />
    </div>
  )
}
