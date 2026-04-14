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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null)

  const startListening = useCallback(() => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      alert('このブラウザは音声入力に対応していません。Chromeをお使いください。')
      return
    }

    type SpeechRecognitionCtor = new () => {
      lang: string
      continuous: boolean
      interimResults: boolean
      onstart: (() => void) | null
      onresult: ((event: { results: { [key: number]: { [key: number]: { transcript: string } } } }) => void) | null
      onerror: (() => void) | null
      onend: (() => void) | null
      start: () => void
      stop: () => void
    }

    const win = window as typeof window & {
      webkitSpeechRecognition?: SpeechRecognitionCtor
      SpeechRecognition?: SpeechRecognitionCtor
    }

    const SpeechRecognitionAPI = win.webkitSpeechRecognition ?? win.SpeechRecognition
    if (!SpeechRecognitionAPI) return

    const recognition = new SpeechRecognitionAPI()
    recognition.lang = 'ja-JP'
    recognition.continuous = false
    recognition.interimResults = false

    recognition.onstart = () => setIsListening(true)

    recognition.onresult = (event) => {
      setIsProcessing(true)
      const transcript = event.results[0][0].transcript
      onTranscript(transcript)
      setIsProcessing(false)
    }

    recognition.onerror = () => {
      setIsListening(false)
      setIsProcessing(false)
    }

    recognition.onend = () => {
      setIsListening(false)
    }

    recognitionRef.current = recognition
    recognition.start()
  }, [onTranscript])

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop()
    setIsListening(false)
  }, [])

  return (
    <button
      type="button"
      onClick={isListening ? stopListening : startListening}
      disabled={disabled || isProcessing}
      className={cn(
        'flex h-9 w-9 items-center justify-center rounded-md transition-colors',
        isListening
          ? 'bg-red-500 text-white animate-pulse'
          : 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100',
        (disabled || isProcessing) && 'opacity-50 cursor-not-allowed'
      )}
      title={isListening ? '録音停止' : '音声入力'}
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
