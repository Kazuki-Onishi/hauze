'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Bot } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'

export default function SignupPage() {
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [workspaceName, setWorkspaceName] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const router = useRouter()
  const supabase = createClient()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    // 1. Supabase Auth でユーザー作成
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
      },
    })

    if (authError || !authData.user) {
      setError(authError?.message ?? 'サインアップに失敗しました')
      setIsLoading(false)
      return
    }

    // 2. ワークスペース作成
    const slug = workspaceName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || 'my-workspace'

    const { data: workspace, error: wsError } = await supabase
      .from('workspaces')
      .insert({
        name: workspaceName || 'My Workspace',
        slug: `${slug}-${Date.now()}`,
        owner_id: authData.user.id,
      })
      .select()
      .single()

    if (wsError || !workspace) {
      setError('ワークスペースの作成に失敗しました')
      setIsLoading(false)
      return
    }

    // 3. メンバーとして追加
    await supabase.from('workspace_members').insert({
      workspace_id: workspace.id,
      user_id: authData.user.id,
      role: 'admin',
    })

    // 4. デフォルトチャンネル作成
    await supabase.from('channels').insert([
      { workspace_id: workspace.id, name: 'general', description: '全体連絡', created_by: authData.user.id },
      { workspace_id: workspace.id, name: 'ai-lab', description: 'AI秘書との作業スペース', created_by: authData.user.id },
      { workspace_id: workspace.id, name: '日報', description: '日々の報告', created_by: authData.user.id },
    ])

    router.push('/')
    router.refresh()
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600">
            <Bot size={24} className="text-white" />
          </div>
          <div className="text-center">
            <h1 className="text-2xl font-bold text-white">Hauze</h1>
            <p className="text-sm text-zinc-400">AIネイティブ業務チャット</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">表示名</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              placeholder="田中太郎"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">ワークスペース名</label>
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              placeholder="〇〇株式会社"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">メールアドレス</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-zinc-300">パスワード</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              placeholder="8文字以上"
            />
          </div>

          {error && <p className="text-sm text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-lg bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60 transition-colors"
          >
            {isLoading ? '作成中...' : 'はじめる'}
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-zinc-500">
          既にアカウントをお持ちの方は{' '}
          <Link href="/login" className="text-indigo-400 hover:underline">
            ログイン
          </Link>
        </p>
      </div>
    </div>
  )
}
