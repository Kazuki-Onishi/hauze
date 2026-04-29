import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const state = searchParams.get('state')
  const cookieStore = await cookies()
  const savedState = cookieStore.get('line_oauth_state')?.value

  if (!code || !state || state !== savedState) {
    return NextResponse.redirect(`${origin}/login?error=invalid_state`)
  }

  // LINEアクセストークン取得
  const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: process.env.LINE_LOGIN_REDIRECT_URI!,
      client_id: process.env.LINE_LOGIN_CHANNEL_ID!,
      client_secret: process.env.LINE_LOGIN_CHANNEL_SECRET!,
    }),
  })

  if (!tokenRes.ok) {
    return NextResponse.redirect(`${origin}/login?error=line_token_failed`)
  }

  const tokenData = await tokenRes.json() as { access_token: string }

  // LINEプロフィール取得
  const profileRes = await fetch('https://api.line.me/v2/profile', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  })

  if (!profileRes.ok) {
    return NextResponse.redirect(`${origin}/login?error=line_profile_failed`)
  }

  const lineProfile = await profileRes.json() as {
    userId: string
    displayName: string
    pictureUrl?: string
  }

  const supabaseAdmin = createAdminClient()
  const syntheticEmail = `line-${lineProfile.userId}@hauze.app`

  // line_user_id で既存ユーザーを検索
  const { data: existingProfile } = await supabaseAdmin
    .from('profiles')
    .select('id, email')
    .eq('line_user_id', lineProfile.userId)
    .single()

  let userEmail = existingProfile?.email ?? syntheticEmail

  if (!existingProfile) {
    // 新規ユーザー作成
    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: syntheticEmail,
      email_confirm: true,
      user_metadata: { display_name: lineProfile.displayName },
    })

    if (createError) {
      return NextResponse.redirect(`${origin}/login?error=user_creation_failed`)
    }

    // line_user_id・アバターを保存
    if (newUser.user) {
      await supabaseAdmin
        .from('profiles')
        .update({
          line_user_id: lineProfile.userId,
          display_name: lineProfile.displayName,
          avatar_url: lineProfile.pictureUrl ?? null,
        })
        .eq('id', newUser.user.id)
    }

    userEmail = syntheticEmail
  }

  // マジックリンクで自動ログイン
  const { data: linkData } = await supabaseAdmin.auth.admin.generateLink({
    type: 'magiclink',
    email: userEmail,
    options: { redirectTo: `${origin}/` },
  })

  const response = NextResponse.redirect(
    linkData?.properties?.action_link ?? `${origin}/login?error=session_failed`
  )
  response.cookies.delete('line_oauth_state')
  return response
}
