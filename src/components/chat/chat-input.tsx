'use client'

import { useState, useRef, KeyboardEvent, useCallback, DragEvent } from 'react'
import { Send, Bot, Paperclip, X, Image as ImageIcon, FileText, Loader2 } from 'lucide-react'
import { VoiceInputButton } from './voice-input-button'
import { cn } from '@/lib/utils'
import type { MessageAttachment } from '@/types'

interface ChatInputProps {
  channelName: string
  onSendMessage: (content: string, attachments?: MessageAttachment[]) => Promise<void>
  onAskAI: (content: string, attachments?: MessageAttachment[]) => Promise<void>
  disabled?: boolean
}

export function ChatInput({ channelName, onSendMessage, onAskAI, disabled }: ChatInputProps) {
  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState<MessageAttachment[]>([])
  const [isSending, setIsSending] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadingCount, setUploadingCount] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isAIMode = input.trimStart().startsWith('@ai') || input.trimStart().startsWith('@AI')

  // ── ファイルアップロード ──
  const uploadFile = useCallback(async (file: File): Promise<MessageAttachment | null> => {
    const form = new FormData()
    form.append('file', file)

    const res = await fetch('/api/upload', { method: 'POST', body: form })
    if (!res.ok) {
      const { error } = await res.json() as { error: string }
      alert(error ?? 'アップロードに失敗しました')
      return null
    }
    return await res.json() as MessageAttachment
  }, [])

  const handleFiles = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files)
    setUploadingCount((c) => c + fileArray.length)

    const results = await Promise.all(fileArray.map(uploadFile))
    const valid = results.filter((r): r is MessageAttachment => r !== null)

    setAttachments((prev) => [...prev, ...valid])
    setUploadingCount((c) => c - fileArray.length)
  }, [uploadFile])

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) handleFiles(e.target.files)
    e.target.value = ''
  }

  // ── ドラッグ&ドロップ ──
  const handleDragOver = (e: DragEvent) => { e.preventDefault(); setIsDragging(true) }
  const handleDragLeave = () => setIsDragging(false)
  const handleDrop = (e: DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files)
  }

  // ── ペースト（画像ペースト対応）──
  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const imageFiles = Array.from(e.clipboardData.files).filter((f) =>
      f.type.startsWith('image/')
    )
    if (imageFiles.length > 0) {
      e.preventDefault()
      handleFiles(imageFiles)
    }
  }, [handleFiles])

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index))
  }

  // ── 送信 ──
  const handleSend = async () => {
    const content = input.trim()
    if ((!content && attachments.length === 0) || isSending || uploadingCount > 0) return

    setIsSending(true)
    const snapshot = [...attachments]
    setInput('')
    setAttachments([])

    try {
      if (isAIMode) {
        const query = content.replace(/^@ai\s*/i, '').trim() || '添付ファイルを確認して'
        await onAskAI(query, snapshot)
      } else {
        await onSendMessage(content, snapshot)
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

  const canSend = (input.trim() || attachments.length > 0) && !isSending && !disabled && uploadingCount === 0

  return (
    <div
      className={cn(
        'border-t border-zinc-700 bg-zinc-900 p-4 transition-colors',
        isDragging && 'bg-indigo-950/50 border-indigo-500'
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div className="mb-2 flex items-center justify-center rounded-lg border-2 border-dashed border-indigo-500 py-4 text-sm text-indigo-400">
          ここにファイルをドロップ
        </div>
      )}

      {/* AIモードのヒント */}
      {isAIMode ? (
        <p className="mb-2 text-xs text-indigo-400">
          <Bot size={10} className="inline mr-1" />
          AI秘書モード — 画像・ファイルも添付できます
        </p>
      ) : (
        <p className="mb-2 text-xs text-zinc-600">
          <span className="text-indigo-400">@ai </span>で始めるとAI秘書に質問
        </p>
      )}

      {/* 添付ファイルプレビュー */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {attachments.map((att, i) => (
            <div
              key={i}
              className="group relative flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1.5 text-xs text-zinc-300"
            >
              {att.type === 'image' ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={att.url} alt={att.name} className="h-8 w-8 rounded object-cover" />
              ) : (
                <FileText size={14} className="text-zinc-400" />
              )}
              <span className="max-w-24 truncate">{att.name}</span>
              <button
                onClick={() => removeAttachment(i)}
                className="ml-1 rounded text-zinc-500 hover:text-red-400"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* アップロード中インジケーター */}
      {uploadingCount > 0 && (
        <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
          <Loader2 size={12} className="animate-spin" />
          アップロード中...
        </div>
      )}

      {/* 入力欄 */}
      <div
        className={cn(
          'flex items-end gap-2 rounded-lg border bg-zinc-800 px-3 py-2 transition-colors focus-within:border-indigo-500',
          isAIMode ? 'border-indigo-600/60' : 'border-zinc-700'
        )}
      >
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={`#${channelName} にメッセージを送信 (画像はペースト可)`}
          rows={1}
          disabled={disabled || isSending}
          className="flex-1 resize-none bg-transparent text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none max-h-32 min-h-[1.5rem]"
          onInput={(e) => {
            const t = e.target as HTMLTextAreaElement
            t.style.height = 'auto'
            t.style.height = `${t.scrollHeight}px`
          }}
        />

        <div className="flex items-center gap-1 pb-0.5">
          {/* ファイル添付ボタン */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled || isSending}
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100 disabled:opacity-50"
            title="ファイル・画像を添付"
          >
            <Paperclip size={16} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,audio/*,.pdf,.txt,.csv,.xlsx,.docx"
            onChange={handleFileInput}
            className="hidden"
          />

          {/* 音声入力 */}
          <VoiceInputButton onTranscript={handleVoiceTranscript} disabled={disabled || isSending} />

          {/* 送信ボタン */}
          <button
            onClick={handleSend}
            disabled={!canSend}
            className={cn(
              'flex h-9 w-9 items-center justify-center rounded-md transition-colors',
              canSend
                ? isAIMode
                  ? 'bg-indigo-600 text-white hover:bg-indigo-500'
                  : 'bg-zinc-600 text-white hover:bg-zinc-500'
                : 'text-zinc-600 cursor-not-allowed'
            )}
            title={isAIMode ? 'AI秘書に送信' : '送信'}
          >
            {isAIMode ? <Bot size={16} /> : <Send size={16} />}
          </button>
        </div>
      </div>
    </div>
  )
}
