'use client'

import { useState, useRef, KeyboardEvent } from 'react'
import { Send, Bot } from 'lucide-react'
import { VoiceInputButton } from './voice-input-button'
import { cn } from '@/lib/utils'

interface ChatInputProps {
  channelName: string
  onSendMessage: (content: string) => Promise<void>
  onAskAI: (content: string) => Promise<void>
  disabled?: boolean
}

export function ChatInput({ channelName, onSendMessage, onAskAI, disabled }: ChatInputProps) {
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSend = async () => {
    const content = input.trim()
    if (!content || isSending) return

    setIsSending(true)
    setInput('')
    try {
      // @ai で始まる場合はAI秘書に投げる
      if (content.startsWith('@ai ') || content.startsWith('@AI ')) {
        await onAskAI(content.slice(4).trim())
      } else {
        await onSendMessage(content)
      }
    } finally {
      setIsSending(false)
      textareaRef.current?.focus()
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleVoiceTranscript = (text: string) => {
    setInput((prev) => prev + text)
    textareaRef.current?.focus()
  }

  return (
    <div className="border-t border-zinc-700 bg-zinc-900 p-4">
      {/* ヒント */}
      <p className="mb-2 text-xs text-zinc-500">
        <span className="text-indigo-400 font-medium">@ai </span>で始めるとAI秘書に質問できます
      </p>

      <div className="flex items-end gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 focus-within:border-indigo-500 transition-colors">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={`#${channelName} にメッセージを送信`}
          rows={1}
          disabled={disabled || isSending}
          className={cn(
            'flex-1 resize-none bg-transparent text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none',
            'max-h-32 min-h-[1.5rem]'
          )}
          style={{ height: 'auto' }}
          onInput={(e) => {
            const target = e.target as HTMLTextAreaElement
            target.style.height = 'auto'
            target.style.height = `${target.scrollHeight}px`
          }}
        />

        <div className="flex items-center gap-1 pb-0.5">
          <VoiceInputButton onTranscript={handleVoiceTranscript} disabled={disabled || isSending} />

          <button
            onClick={handleSend}
            disabled={!input.trim() || isSending || disabled}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-md transition-colors',
              input.trim() && !isSending && !disabled
                ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                : 'text-zinc-600 cursor-not-allowed'
            )}
          >
            {input.startsWith('@ai ') || input.startsWith('@AI ') ? (
              <Bot size={16} />
            ) : (
              <Send size={16} />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
