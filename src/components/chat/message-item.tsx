import { Bot, FileText, ExternalLink, Wrench } from 'lucide-react'
import { formatTime } from '@/lib/utils'
import type { Message } from '@/types'

interface MessageItemProps {
  message: Message
  isOwn: boolean
}

export function MessageItem({ message, isOwn }: MessageItemProps) {
  const isAI = message.message_type === 'ai'
  const isSystem = message.message_type === 'system'
  const attachments = message.metadata?.attachments ?? []
  const toolCalls = message.metadata?.tool_calls ?? []

  // システムメッセージ（LINE/外部連携通知）
  if (isSystem) {
    return (
      <div className="px-4 py-2">
        <div className="rounded-lg border border-zinc-700/60 bg-zinc-800/50 px-4 py-3 text-sm text-zinc-400">
          <pre className="whitespace-pre-wrap font-sans leading-relaxed">{message.content}</pre>
          <span className="mt-1 block text-xs text-zinc-600">{formatTime(message.created_at)}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="flex gap-3 px-4 py-2 hover:bg-zinc-800/30 group">
      {/* アバター */}
      <div className="mt-0.5 shrink-0">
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
          <span className={`text-sm font-semibold ${isAI ? 'text-indigo-400' : isOwn ? 'text-white' : 'text-zinc-100'}`}>
            {isAI
              ? `${message.profile?.display_name ?? ''}のAI秘書`
              : (message.profile?.display_name ?? '不明')}
          </span>
          <span className="text-xs text-zinc-500">{formatTime(message.created_at)}</span>
        </div>

        {/* テキスト本文 */}
        {message.content && (
          <p className="mt-0.5 text-sm leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
            {message.content}
          </p>
        )}

        {/* 画像添付 */}
        {attachments.filter((a) => a.type === 'image').length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {attachments
              .filter((a) => a.type === 'image')
              .map((img, i) => (
                <a key={i} href={img.url} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.url}
                    alt={img.name}
                    className="max-h-48 max-w-xs rounded-lg border border-zinc-700 object-contain hover:opacity-90 transition-opacity"
                  />
                </a>
              ))}
          </div>
        )}

        {/* ファイル添付 */}
        {attachments.filter((a) => a.type === 'file').length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {attachments
              .filter((a) => a.type === 'file')
              .map((file, i) => (
                <a
                  key={i}
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700 transition-colors w-fit"
                >
                  <FileText size={14} className="text-zinc-400 shrink-0" />
                  <span className="max-w-48 truncate">{file.name}</span>
                  <span className="text-zinc-500">
                    {file.size < 1024 * 1024
                      ? `${(file.size / 1024).toFixed(0)}KB`
                      : `${(file.size / 1024 / 1024).toFixed(1)}MB`}
                  </span>
                  <ExternalLink size={10} className="text-zinc-500 shrink-0" />
                </a>
              ))}
          </div>
        )}

        {/* ツール実行ログ（AI秘書のみ） */}
        {isAI && toolCalls.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {toolCalls.map((tc, i) => (
              <div key={i} className="flex items-start gap-1.5 text-xs text-zinc-500">
                <Wrench size={10} className="mt-0.5 shrink-0 text-indigo-500" />
                <span>
                  <span className="text-indigo-400">{tc.tool}</span>
                  {' → '}
                  <span className="truncate">{tc.output}</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
