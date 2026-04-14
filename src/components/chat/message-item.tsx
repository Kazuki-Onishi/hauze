import { Bot } from 'lucide-react'
import { formatTime } from '@/lib/utils'
import type { Message } from '@/types'

interface MessageItemProps {
  message: Message
  isOwn: boolean
}

export function MessageItem({ message, isOwn }: MessageItemProps) {
  const isAI = message.message_type === 'ai'

  return (
    <div className={`flex gap-3 px-4 py-2 hover:bg-zinc-800/30 group ${isOwn ? '' : ''}`}>
      {/* アバター */}
      <div className="shrink-0 mt-0.5">
        {isAI ? (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600">
            <Bot size={14} className="text-white" />
          </div>
        ) : (
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-600 text-xs font-bold text-white">
            {(message.profile?.display_name ?? '?').charAt(0).toUpperCase()}
          </div>
        )}
      </div>

      {/* 本文 */}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={`text-sm font-semibold ${isAI ? 'text-indigo-400' : 'text-zinc-100'}`}>
            {isAI
              ? `${message.profile?.display_name ?? ''}のAI秘書`
              : (message.profile?.display_name ?? '不明')}
          </span>
          <span className="text-xs text-zinc-500">{formatTime(message.created_at)}</span>
        </div>
        <p className="mt-0.5 text-sm leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
          {message.content}
        </p>
      </div>
    </div>
  )
}
