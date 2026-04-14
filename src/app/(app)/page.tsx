import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export default async function HomePage() {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // 最初のチャンネルにリダイレクト
  const { data: membership } = await supabase
    .from('workspace_members')
    .select('workspace_id')
    .eq('user_id', user.id)
    .limit(1)
    .single()

  if (membership) {
    const { data: channel } = await supabase
      .from('channels')
      .select('id')
      .eq('workspace_id', membership.workspace_id)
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
