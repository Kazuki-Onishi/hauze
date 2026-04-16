import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { askSecretary } from '@/lib/ai/secretary'
import type { MessageAttachment } from '@/types'

export async function POST(request: NextRequest) {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { message, channelId, workspaceId, attachments } = await request.json() as {
    message: string
    channelId: string
    workspaceId: string
    attachments?: MessageAttachment[]
  }

  if (!message || !channelId || !workspaceId) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const [profileResult, channelResult] = await Promise.all([
    supabase.from('profiles').select('display_name, ai_api_key').eq('id', user.id).single(),
    supabase.from('channels').select('name').eq('id', channelId).single(),
  ])

  const stream = await askSecretary(message, {
    userId: user.id,
    workspaceId,
    channelName: channelResult.data?.name ?? 'general',
    userDisplayName: profileResult.data?.display_name ?? 'ユーザー',
    userApiKey: profileResult.data?.ai_api_key,
    attachments,
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Transfer-Encoding': 'chunked',
    },
  })
}
