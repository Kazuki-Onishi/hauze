import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { askSecretary } from '@/lib/ai/secretary'

/**
 * POST /api/integrations/ai-query
 *
 * LINE / WhatsApp から Hauze の AI秘書に質問を投げる。
 * LINE Bot → Hauze → AI秘書（記憶付き）→ 返答 → LINE に返す
 *
 * 認証: X-Hauze-Secret
 */
export async function POST(request: NextRequest) {
  const secret = request.headers.get('X-Hauze-Secret')
  if (!secret || secret !== process.env.HAUZE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const {
    workspace_id,
    user_identifier,  // LINEのuserID or メールアドレス
    query,
    channel_name = 'ai-lab',
    context: extraContext,
  } = await request.json() as {
    workspace_id: string
    user_identifier: string
    query: string
    channel_name?: string
    context?: Record<string, unknown>
  }

  if (!workspace_id || !user_identifier || !query) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const supabase = await createClient()

  // LINE userID などで Hauze ユーザーを探す
  // メタデータの line_user_id フィールドで照合
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, display_name, ai_api_key')
    .or(`email.eq.${user_identifier},id.eq.${user_identifier}`)
    .eq('workspace_id_lookup', workspace_id)  // RLSで制限
    .limit(1)
    .maybeSingle()

  // ユーザーが見つからない場合はワークスペースオーナーとして処理
  const { data: workspace } = await supabase
    .from('workspaces')
    .select('owner_id, name')
    .eq('id', workspace_id)
    .single()

  if (!workspace) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 })
  }

  const userId = profile?.id ?? workspace.owner_id
  const displayName = profile?.display_name ?? user_identifier

  // AI秘書にストリーミングで問い合わせ（この場合は集約して返す）
  const stream = await askSecretary(
    extraContext
      ? `${query}\n\n[コンテキスト: ${JSON.stringify(extraContext)}]`
      : query,
    {
      userId,
      workspaceId: workspace_id,
      channelName: channel_name,
      userDisplayName: displayName,
      userApiKey: profile?.ai_api_key,
    }
  )

  // ストリームを読んで最終テキストを作る
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let answer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    answer += decoder.decode(value, { stream: true })
  }

  // ツール実行の通知行（*🔧 ...* ）は除去してクリーンなテキストに
  const cleanAnswer = answer.replace(/\n\n\*🔧[^*]+\*\n\n/g, '\n').trim()

  return NextResponse.json({ answer: cleanAnswer })
}
