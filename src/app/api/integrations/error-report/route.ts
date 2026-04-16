import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

/**
 * POST /api/integrations/error-report
 *
 * Sentry / Vercel Log Drain / カスタムから本番エラーを受け取り：
 *  1. Supabase の error_logs テーブルに記録
 *  2. Mac mini の自動修正エージェントに転送
 *  3. Hauze の #alerts チャンネルに通知
 *
 * 認証: X-Hauze-Secret
 */
export async function POST(request: NextRequest) {
  const secret = request.headers.get('X-Hauze-Secret')
  if (!secret || secret !== process.env.HAUZE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const raw = await request.json() as Record<string, unknown>

  // ── Sentry / Vercel / カスタム を正規化 ──
  const normalized = normalizeErrorPayload(raw)

  const supabase = await createClient()

  // 1. DB に記録
  const { data: errorLog, error: dbError } = await supabase
    .from('error_logs')
    .insert({
      source: normalized.source,
      level: normalized.level,
      message: normalized.message,
      stack_trace: normalized.stackTrace,
      file_path: normalized.filePath,
      line_number: normalized.lineNumber,
      metadata: raw,
      status: 'open',
    })
    .select('id')
    .single()

  if (dbError) {
    console.error('error_logs insert failed:', dbError)
    return NextResponse.json({ error: 'DB error' }, { status: 500 })
  }

  // 2. Mac mini エージェントに転送（非同期・失敗しても続行）
  const agentUrl = process.env.ERROR_AGENT_URL  // 例: http://mac-mini.local:3010
  if (agentUrl) {
    fetch(`${agentUrl}/fix`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Agent-Secret': process.env.ERROR_AGENT_SECRET ?? '',
      },
      body: JSON.stringify({
        error_log_id: errorLog.id,
        source: normalized.source,
        level: normalized.level,
        message: normalized.message,
        stack_trace: normalized.stackTrace,
        file_path: normalized.filePath,
        line_number: normalized.lineNumber,
        repo_path: process.env.REPO_PATH ?? '/Users/onish/hauze',
      }),
    }).catch((e) => console.error('Agent forward failed:', e))
  }

  // 3. Hauze の #alerts チャンネルに通知
  const workspaceId = process.env.HAUZE_WORKSPACE_ID
  if (workspaceId) {
    const emoji = normalized.level === 'fatal' ? '🔴' : normalized.level === 'error' ? '🟠' : '🟡'
    const channelRes = await supabase
      .from('channels')
      .select('id, created_by')
      .eq('workspace_id', workspaceId)
      .eq('name', 'alerts')
      .maybeSingle()

    if (channelRes.data) {
      await supabase.from('messages').insert({
        channel_id: channelRes.data.id,
        user_id: channelRes.data.created_by,
        content: [
          `${emoji} **本番エラー検知** [${normalized.source}]`,
          `\`${normalized.message}\``,
          normalized.filePath ? `📄 ${normalized.filePath}${normalized.lineNumber ? `:${normalized.lineNumber}` : ''}` : '',
          agentUrl ? `🔧 自動修正エージェントに転送しました` : `⚠️ 自動修正エージェント未設定`,
          `🆔 \`${errorLog.id}\``,
        ].filter(Boolean).join('\n'),
        message_type: 'system',
        metadata: { event_type: 'error_report', error_log_id: errorLog.id },
      })
    }
  }

  return NextResponse.json({ ok: true, error_log_id: errorLog.id })
}

// ── ペイロード正規化 ──────────────────────────────────────

interface NormalizedError {
  source: string
  level: 'error' | 'warning' | 'fatal'
  message: string
  stackTrace?: string
  filePath?: string
  lineNumber?: number
}

function normalizeErrorPayload(raw: Record<string, unknown>): NormalizedError {
  // Sentry webhook
  if (raw.exception || raw.event_id) {
    const event = (raw.data as Record<string, unknown>)?.event as Record<string, unknown> | undefined
    const exception = (event?.exception as Record<string, unknown>)?.values as Array<Record<string, unknown>> | undefined
    const first = exception?.[0]
    const frame = (first?.stacktrace as Record<string, unknown>)?.frames as Array<Record<string, unknown>> | undefined
    const topFrame = frame?.at(-1)

    return {
      source: 'sentry',
      level: String(event?.level ?? 'error') as 'error' | 'warning' | 'fatal',
      message: String(first?.value ?? event?.title ?? 'Unknown error'),
      stackTrace: first ? `${first.type}: ${first.value}` : undefined,
      filePath: topFrame?.filename ? String(topFrame.filename) : undefined,
      lineNumber: topFrame?.lineno ? Number(topFrame.lineno) : undefined,
    }
  }

  // Vercel Log Drain
  if (raw.projectId || raw.deploymentId) {
    const logs = raw.logs as Array<Record<string, unknown>> | undefined
    const errorLog = logs?.find((l) => l.level === 'error' || l.level === 'fatal')
    return {
      source: 'vercel',
      level: String(errorLog?.level ?? 'error') as 'error' | 'warning' | 'fatal',
      message: String(errorLog?.message ?? 'Vercel runtime error'),
      stackTrace: errorLog?.stackTrace ? String(errorLog.stackTrace) : undefined,
    }
  }

  // カスタム（Hauze 内部からも送れる）
  return {
    source: String(raw.source ?? 'custom'),
    level: (['error', 'warning', 'fatal'].includes(String(raw.level)) ? raw.level : 'error') as 'error' | 'warning' | 'fatal',
    message: String(raw.message ?? 'Unknown error'),
    stackTrace: raw.stack_trace ? String(raw.stack_trace) : undefined,
    filePath: raw.file_path ? String(raw.file_path) : undefined,
    lineNumber: raw.line_number ? Number(raw.line_number) : undefined,
  }
}
