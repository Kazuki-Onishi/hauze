import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const formData = await request.formData()
  const audio = formData.get('audio') as File | null
  if (!audio) return NextResponse.json({ error: 'No audio provided' }, { status: 400 })

  // OpenAI Whisper API へ転送
  const whisperForm = new FormData()
  whisperForm.append('file', audio, audio.name || 'audio.webm')
  whisperForm.append('model', 'whisper-1')
  whisperForm.append('language', 'ja')
  whisperForm.append('response_format', 'json')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: whisperForm,
  })

  if (!res.ok) {
    const err = await res.text()
    // Whisper失敗時は空テキストを返してWeb Speech API側で処理
    console.error('Whisper error:', err)
    return NextResponse.json({ text: '', error: 'transcription_failed' }, { status: 200 })
  }

  const { text } = await res.json() as { text: string }
  return NextResponse.json({ text })
}
