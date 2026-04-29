import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { Sidebar } from '@/components/layout/sidebar'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  // プロフィール取得
  const { data: profile } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single()

  if (!profile) redirect('/login')

  // ワークスペース取得 (最初のワークスペースを使用)
  const { data: membership } = await supabase
    .from('workspace_members')
    .select('workspace:workspaces(*)')
    .eq('user_id', user.id)
    .order('joined_at', { ascending: true })
    .limit(1)
    .single()

  const workspace = (membership?.workspace as unknown as { id: string; name: string }) ?? null

  // チャンネル取得
  const { data: channels } = workspace
    ? await supabase
        .from('channels')
        .select('*')
        .eq('workspace_id', workspace.id)
        .order('created_at', { ascending: true })
    : { data: [] }

  return (
    <div className="flex h-screen overflow-hidden bg-zinc-900">
      <Sidebar
        channels={channels ?? []}
        profile={profile}
        workspaceName={workspace?.name ?? 'Hauze'}
        workspaceId={workspace?.id ?? null}
      />
      <main className="flex flex-1 overflow-hidden">{children}</main>
    </div>
  )
}
