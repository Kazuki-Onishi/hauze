'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Hash, Plus, Settings, Bot, Volume2, LogOut } from 'lucide-react'
import { cn } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'
import { useRouter } from 'next/navigation'
import type { Channel, Profile } from '@/types'

interface SidebarProps {
  channels: Channel[]
  profile: Profile
  workspaceName: string
  workspaceId: string | null
}

export function Sidebar({ channels, profile, workspaceName, workspaceId }: SidebarProps) {
  const pathname = usePathname()
  const router = useRouter()
  const supabase = createClient()

  async function handleSignOut() {
    await supabase.auth.signOut()
    router.push('/login')
  }

  async function handleAddChannel() {
    if (!workspaceId) return
    const name = window.prompt('チャンネル名を入力してください')
    if (!name?.trim()) return

    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return

    await supabase.from('channels').insert({
      workspace_id: workspaceId,
      name: name.trim(),
      created_by: user.id,
    })
    router.refresh()
  }

  return (
    <aside className="flex h-full w-64 flex-col bg-zinc-900 text-zinc-100">
      {/* ワークスペース名 */}
      <div className="flex h-14 items-center border-b border-zinc-700 px-4">
        <span className="font-bold text-white truncate">{workspaceName}</span>
      </div>

      {/* チャンネル一覧 */}
      <div className="flex-1 overflow-y-auto p-2">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            チャンネル
          </span>
          <button onClick={handleAddChannel} className="rounded p-0.5 hover:bg-zinc-700 text-zinc-400 hover:text-white">
            <Plus size={14} />
          </button>
        </div>

        <nav className="space-y-0.5">
          {channels.map((channel) => {
            const isActive = pathname === `/channels/${channel.id}`
            return (
              <Link
                key={channel.id}
                href={`/channels/${channel.id}`}
                className={cn(
                  'flex items-center gap-2 rounded px-2 py-1.5 text-sm transition-colors',
                  isActive
                    ? 'bg-zinc-600 text-white'
                    : 'text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100'
                )}
              >
                {channel.name === '音声' ? (
                  <Volume2 size={14} className="shrink-0" />
                ) : (
                  <Hash size={14} className="shrink-0" />
                )}
                <span className="truncate">{channel.name}</span>
              </Link>
            )
          })}
        </nav>
      </div>

      {/* ユーザー情報 */}
      <div className="border-t border-zinc-700 p-2">
        <div className="flex items-center gap-2 rounded px-2 py-1.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
            {profile.display_name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-100">{profile.display_name}</p>
            <p className="truncate text-xs text-zinc-400 flex items-center gap-1">
              <Bot size={10} />
              {profile.ai_model}
            </p>
          </div>
          <div className="flex gap-1">
            <Link
              href="/settings"
              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
            >
              <Settings size={14} />
            </Link>
            <button
              onClick={handleSignOut}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  )
}
