import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { askSecretary } from '@/lib/ai/secretary'

export async function POST(request: NextRequest) {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { message, channelId, workspaceId } = await request.json()

  if (!message || !channelId || !workspaceId) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  // プロフィール取得
  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, ai_api_key, ai_model')
    .eq('id', user.id)
    .single()

  // チャンネル情報取得
  const { data: channel } = await supabase
    .from('channels')
    .select('name')
    .eq('id', channelId)
    .single()

  const stream = await askSecretary(message, {
    userId: user.id,
    workspaceId,
    channelName: channel?.name ?? 'general',
    userDisplayName: profile?.display_name ?? 'ユーザー',
    userApiKey: profile?.ai_api_key,
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Transfer-Encoding': 'chunked',
    },
  })
}
