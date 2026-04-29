import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * POST /api/integrations/push
 *
 * unoramenappver1・LINE・WhatsApp などの外部サービスから
 * Hauze チャンネルにメッセージを投稿する受け口。
 *
 * 認証: X-Hauze-Secret ヘッダー
 */
export async function POST(request: NextRequest) {
  // ── 認証 ──
  const secret = request.headers.get('X-Hauze-Secret')
  if (!secret || secret !== process.env.HAUZE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json() as {
    workspace_id: string
    channel_name: string
    event_type: string
    source?: 'line' | 'whatsapp' | 'unoramen' | 'custom'
    sender_name?: string      // LINEのユーザー名など
    payload: Record<string, unknown>
  }

  const { workspace_id, channel_name, event_type, source = 'custom', sender_name, payload } = body

  if (!workspace_id || !channel_name || !payload) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  const supabase = createAdminClient()

  // ── チャンネルを名前で検索（なければ作成） ──
  let { data: channel } = await supabase
    .from('channels')
    .select('id, created_by')
    .eq('workspace_id', workspace_id)
    .eq('name', channel_name)
    .single()

  if (!channel) {
    // ワークスペースのオーナーをシステムユーザーとして使う
    const { data: workspace } = await supabase
      .from('workspaces')
      .select('owner_id')
      .eq('id', workspace_id)
      .single()

    if (!workspace) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 })
    }

    const { data: newChannel } = await supabase
      .from('channels')
      .insert({
        workspace_id,
        name: channel_name,
        description: `${source} からの自動投稿`,
        created_by: workspace.owner_id,
      })
      .select('id, created_by')
      .single()

    channel = newChannel
  }

  if (!channel) {
    return NextResponse.json({ error: 'Failed to get or create channel' }, { status: 500 })
  }

  // ── イベント種別 → メッセージ本文に整形 ──
  const content = formatEventMessage(event_type, source, sender_name, payload)

  // ── メッセージ投稿 ──
  const { data: message, error } = await supabase
    .from('messages')
    .insert({
      channel_id: channel.id,
      user_id: channel.created_by,   // システムメッセージはオーナーとして投稿
      content,
      message_type: 'system',
      metadata: { event_type, source, sender_name, original_payload: payload },
    })
    .select('id')
    .single()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true, message_id: message.id })
}

function formatEventMessage(
  eventType: string,
  source: string,
  senderName: string | undefined,
  payload: Record<string, unknown>
): string {
  const sourceLabel: Record<string, string> = {
    line: '📱 LINE',
    whatsapp: '💬 WhatsApp',
    unoramen: '🍜 unoramen',
    custom: '🔗 外部連携',
  }
  const prefix = sourceLabel[source] ?? '🔗 外部連携'
  const sender = senderName ? ` / ${senderName}` : ''

  switch (eventType) {
    case 'daily_report': {
      const { staff_name, store_name, date, sales, customer_count, note } = payload as Record<string, string | number>
      return [
        `${prefix}${sender} — 日報`,
        `📅 ${date}　🏪 ${store_name ?? ''}`,
        `👤 ${staff_name}`,
        `💰 売上: ¥${Number(sales).toLocaleString()}`,
        `👥 来客: ${customer_count}名`,
        note ? `📝 ${note}` : '',
      ].filter(Boolean).join('\n')
    }

    case 'shift_confirmed': {
      const { week_start, store_name, shifts } = payload as {
        week_start: string; store_name: string
        shifts: Array<{ staff_name: string; date: string; start_time: string; end_time: string }>
      }
      const shiftLines = (shifts ?? []).map(
        (s) => `  ${s.date} ${s.staff_name}: ${s.start_time}〜${s.end_time}`
      )
      return [
        `${prefix}${sender} — シフト確定`,
        `📅 週: ${week_start}　🏪 ${store_name}`,
        ...shiftLines,
      ].join('\n')
    }

    case 'sales_alert': {
      const { store_name, date, actual_sales, target_sales, diff_percent, alert_level } =
        payload as Record<string, string | number>
      const emoji = alert_level === 'critical' ? '🔴' : alert_level === 'warning' ? '🟡' : '🟢'
      return [
        `${prefix}${sender} — 売上アラート ${emoji}`,
        `📅 ${date}　🏪 ${store_name}`,
        `💰 実績: ¥${Number(actual_sales).toLocaleString()} / 目標: ¥${Number(target_sales).toLocaleString()}`,
        `📊 達成率: ${Number(diff_percent).toFixed(1)}%`,
      ].join('\n')
    }

    case 'inventory_alert': {
      const { items } = payload as {
        items: Array<{ name: string; current_stock: number; unit: string; reorder_point: number }>
      }
      const itemLines = (items ?? []).map(
        (i) => `  ⚠️ ${i.name}: 残${i.current_stock}${i.unit}（発注点: ${i.reorder_point}${i.unit}）`
      )
      return [`${prefix}${sender} — 在庫アラート`, ...itemLines].join('\n')
    }

    case 'line_message':
    case 'whatsapp_message': {
      const { text } = payload as { text: string }
      return `${prefix}${sender}\n${text}`
    }

    default: {
      const summary = Object.entries(payload)
        .slice(0, 5)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ')
      return `${prefix}${sender} — ${eventType}\n${summary}`
    }
  }
}
