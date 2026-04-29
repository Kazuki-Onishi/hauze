import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export default async function HomePage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name')
    .eq('id', user.id)
    .single()

  const { data: membership } = await supabase
    .from('workspace_members')
    .select('workspace_id')
    .eq('user_id', user.id)
    .limit(1)
    .single()

  let workspaceId = membership?.workspace_id

  // 初回ログイン時にワークスペース＋チャンネルを自動作成
  if (!workspaceId) {
    const slug = `ws-${user.id.slice(0, 8)}`
    const wsName = profile?.display_name ? `${profile.display_name}のワークスペース` : 'マイワークスペース'

    const { data: ws, error: wsError } = await supabase
      .from('workspaces')
      .insert({ name: wsName, slug, owner_id: user.id })
      .select('id')
      .single()

    if (wsError) console.error('workspace insert error:', JSON.stringify(wsError))

    if (ws) {
      const { error: memError } = await supabase.from('workspace_members').insert({
        workspace_id: ws.id,
        user_id: user.id,
        role: 'admin',
      })
      if (memError) console.error('member insert error:', memError)

      const { error: chError } = await supabase.from('channels').insert([
        { workspace_id: ws.id, name: '全体', created_by: user.id },
        { workspace_id: ws.id, name: 'AI秘書', created_by: user.id },
      ])
      if (chError) console.error('channel insert error:', chError)

      workspaceId = ws.id
    }
  }

  if (workspaceId) {
    const { data: channel } = await supabase
      .from('channels')
      .select('id')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true })
      .limit(1)
      .single()

    if (channel) redirect(`/channels/${channel.id}`)
  }

  return (
    <div className="flex flex-1 items-center justify-center text-zinc-500">
      <p>チャンネルを作成してはじめましょう</p>
    </div>
  )
}
