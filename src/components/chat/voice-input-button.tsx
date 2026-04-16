'use client'

import { useState, useRef, useCallback } from 'react'
import { Mic, MicOff, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

interface VoiceInputButtonProps {
  onTranscript: (text: string) => void
  disabled?: boolean
}

export function VoiceInputButton({ onTranscript, disabled }: VoiceInputButtonProps) {
  const [isListening, setIsListening] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  const startListening = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      chunksRef.current = []

      const recorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm',
      })

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setIsListening(false)
        setIsProcessing(true)

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType })

        // Whisper API 経由で文字起こし
        try {
          const form = new FormData()
          form.append('audio', blob, 'audio.webm')
          const res = await fetch('/api/ai/transcribe', { method: 'POST', body: form })
          const { text } = await res.json() as { text: string }

          if (text?.trim()) {
            onTranscript(text.trim())
          } else {
            // Whisper失敗 → Web Speech API にフォールバック
            fallbackWebSpeech()
          }
        } catch {
          fallbackWebSpeech()
        } finally {
          setIsProcessing(false)
        }
      }

      mediaRecorderRef.current = recorder
      recorder.start(200) // 200ms ごとにデータを収集
      setIsListening(true)
    } catch {
      alert('マイクへのアクセスが許可されていません。ブラウザの設定を確認してください。')
    }
  }, [onTranscript])

  const stopListening = useCallback(() => {
    mediaRecorderRef.current?.stop()
  }, [])

  // Web Speech API フォールバック（Chrome のみ）
  const fallbackWebSpeech = useCallback(() => {
    const win = window as typeof window & {
      webkitSpeechRecognition?: new () => {
        lang: string; continuous: boolean; interimResults: boolean
        onresult: ((e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void) | null
        onerror: (() => void) | null; onend: (() => void) | null
        start: () => void
      }
    }
    const API = win.webkitSpeechRecognition
    if (!API) return
    const recognition = new API()
    recognition.lang = 'ja-JP'
    recognition.continuous = false
    recognition.interimResults = false
    recognition.onresult = (e) => onTranscript(e.results[0][0].transcript)
    recognition.onerror = null
    recognition.onend = null
    recognition.start()
  }, [onTranscript])

  return (
    <button
      type="button"
      onClick={isListening ? stopListening : startListening}
      disabled={disabled || isProcessing}
      className={cn(
        'flex h-9 w-9 items-center justify-center rounded-md transition-all',
        isListening
          ? 'bg-red-500 text-white shadow-lg shadow-red-500/30 animate-pulse'
          : 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100',
        (disabled || isProcessing) && 'opacity-50 cursor-not-allowed'
      )}
      title={isListening ? 'タップして録音停止' : '音声入力'}
    >
      {isProcessing ? (
        <Loader2 size={16} className="animate-spin" />
      ) : isListening ? (
        <MicOff size={16} />
      ) : (
        <Mic size={16} />
      )}
    </button>
  )
}
