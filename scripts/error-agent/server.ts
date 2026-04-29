/**
 * Hauze Error Fix Agent — Mac mini 常駐デーモン
 *
 * 起動: npm run dev  (開発)
 *       npm run pm2:start  (本番・常駐)
 *
 * フロー:
 *   Hauze (Vercel) → POST /fix → このサーバー
 *     → Claude Code CLI でエラー解析・修正
 *     → git commit & push
 *     → Vercel が自動デプロイ
 *     → Supabase の error_logs を 'fixed' に更新
 */

import 'dotenv/config'
import express from 'express'
import { execSync, exec } from 'child_process'
import { promisify } from 'util'
import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'fs'
import { join, resolve } from 'path'

const execAsync = promisify(exec)

const app = express()
app.use(express.json())

const PORT = process.env.PORT ?? 3010
const AGENT_SECRET = process.env.ERROR_AGENT_SECRET ?? ''
const MAX_CONCURRENT = 1  // 同時修正は1件だけ（競合防止）

// ── リポジトリ設定（マルチリポジトリ対応）──────────────────
const REPOS: Record<string, { path: string; contextFile: string; branch: string }> = {
  hauze: {
    path: process.env.HAUZE_REPO_PATH ?? '/Users/onish/hauze',
    contextFile: join(import.meta.dirname, 'context/hauze.md'),
    branch: process.env.HAUZE_BRANCH ?? 'master',
  },
  unoramen: {
    path: process.env.UNORAMEN_REPO_PATH ?? '/Users/onish/unoramenappver1',
    contextFile: join(import.meta.dirname, 'context/unoramen.md'),
    branch: process.env.UNORAMEN_BRANCH ?? 'main',
  },
}

function getRepo(repoKey: string) {
  return REPOS[repoKey] ?? REPOS.hauze
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
)

let isFixing = false
const queue: FixRequest[] = []

interface FixRequest {
  error_log_id: string
  source: string
  level: string
  message: string
  stack_trace?: string
  file_path?: string
  line_number?: number
  repo_path: string       // 後方互換: 直接パス指定
  repo_key?: string       // 'hauze' | 'unoramen'（推奨）
  instruction?: string    // Hauze チャットからの自然言語指示
}

// ── ヘルスチェック ──────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    isFixing,
    queueLength: queue.length,
    repos: Object.fromEntries(Object.entries(REPOS).map(([k, v]) => [k, v.path])),
  })
})

// ── エラー受信 ──────────────────────────────────────────
app.post('/fix', async (req, res) => {
  // 認証
  const secret = req.headers['x-agent-secret']
  if (secret !== AGENT_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' })
  }

  const payload = req.body as FixRequest
  if (!payload.error_log_id || !payload.message) {
    return res.status(400).json({ error: 'Missing required fields' })
  }

  queue.push(payload)
  console.log(`📥 エラー受信 [${payload.error_log_id}]: ${payload.message.slice(0, 80)}`)

  // キューを処理（既に修正中なら積むだけ）
  if (!isFixing) processQueue()

  res.json({ ok: true, queued: queue.length })
})

// ── キュー処理ループ ─────────────────────────────────────
async function processQueue() {
  if (isFixing || queue.length === 0) return
  isFixing = true

  const req = queue.shift()!
  try {
    await fixError(req)
  } catch (e) {
    console.error('fixError 失敗:', e)
    await updateStatus(req.error_log_id, 'open', undefined, String(e))
  } finally {
    isFixing = false
    if (queue.length > 0) processQueue()
  }
}

// ── メイン: エラー修正フロー ─────────────────────────────
async function fixError(req: FixRequest) {
  // repo_key 優先、なければ repo_path から推定
  const repoKey = req.repo_key
    ?? (req.repo_path.includes('unoramen') ? 'unoramen' : 'hauze')
  const repo = getRepo(repoKey)
  const repoPath = req.repo_path ? resolve(req.repo_path) : resolve(repo.path)

  console.log(`\n🔧 修正開始 [${req.error_log_id}] repo=${repoKey}`)
  console.log(`   メッセージ: ${req.message}`)
  console.log(`   ファイル: ${req.file_path ?? '不明'}`)

  // DB を 'fixing' に更新
  await updateStatus(req.error_log_id, 'fixing')

  // ── 0. リポジトリ用コンテキストファイルを読み込む ─────────
  let repoContext = ''
  if (existsSync(repo.contextFile)) {
    repoContext = readFileSync(repo.contextFile, 'utf-8')
    console.log(`   📄 コンテキスト読み込み: ${repo.contextFile}`)
  }

  // ── 1. 関連ファイルを収集 ──────────────────────────────
  const context = await buildContext(repoPath, req)

  // ── 2. Claude にエラー分析・修正方針を聞く ──────────────
  console.log('🤖 Claude で分析中...')
  const analysis = await analyzeError(req, context, repoContext)
  console.log(`   分析結果: ${analysis.summary}`)

  if (analysis.confidence < 0.6) {
    console.log('   信頼度低のためスキップ')
    await updateStatus(req.error_log_id, 'open', undefined, `信頼度不足 (${analysis.confidence}): ${analysis.summary}`)
    return
  }

  // ── 3. Claude Code CLI で実際に修正 ─────────────────────
  console.log('✏️  Claude Code で修正中...')
  await runClaudeCode(repoPath, req, analysis, repoContext)

  // ── 4. TypeScript ビルドチェック ─────────────────────────
  console.log('🔍 型チェック中...')
  try {
    execSync('npx tsc --noEmit', { cwd: repoPath, stdio: 'pipe' })
    console.log('   ✅ 型チェック通過')
  } catch (e) {
    console.error('   ❌ 型エラーが残っています。修正を中断')
    await updateStatus(req.error_log_id, 'open', undefined, `型チェック失敗: ${String(e).slice(0, 200)}`)
    // 変更を元に戻す
    execSync('git checkout .', { cwd: repoPath })
    return
  }

  // ── 5. git commit & push ──────────────────────────────────
  console.log('📤 コミット & プッシュ中...')
  const commitMsg = `fix: ${analysis.summary}\n\n自動修正 by Hauze Error Agent\nError ID: ${req.error_log_id}\nSource: ${req.source}\n\nCo-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>`

  try {
    execSync('git add -A', { cwd: repoPath })
    const statusOut = execSync('git status --porcelain', { cwd: repoPath }).toString()

    if (!statusOut.trim()) {
      console.log('   変更なし。修正不要だった可能性があります')
      await updateStatus(req.error_log_id, 'ignored', undefined, '変更なし: ' + analysis.summary)
      return
    }

    execSync(`git commit -m ${JSON.stringify(commitMsg)}`, { cwd: repoPath })
    execSync(`git push origin ${repo.branch}`, { cwd: repoPath })
    console.log('   ✅ プッシュ完了 → Vercel が自動デプロイ')
  } catch (e) {
    console.error('   git 操作失敗:', e)
    throw e
  }

  // ── 6. DB を 'fixed' に更新 ──────────────────────────────
  await updateStatus(req.error_log_id, 'fixed', analysis.summary)
  console.log(`✅ 修正完了 [${req.error_log_id}]\n`)
}

// ── コンテキスト収集 ─────────────────────────────────────
async function buildContext(repoPath: string, req: FixRequest): Promise<string> {
  const parts: string[] = []

  // スタックトレース
  if (req.stack_trace) {
    parts.push(`## スタックトレース\n\`\`\`\n${req.stack_trace}\n\`\`\``)
  }

  // 指定ファイルの内容
  if (req.file_path) {
    const absPath = join(repoPath, req.file_path.replace(/^\//, ''))
    if (existsSync(absPath)) {
      const content = readFileSync(absPath, 'utf-8')
      const lines = content.split('\n')
      // エラー行の前後30行
      const start = Math.max(0, (req.line_number ?? 1) - 30)
      const end = Math.min(lines.length, (req.line_number ?? 1) + 30)
      parts.push(`## 該当ファイル: ${req.file_path} (L${start + 1}-${end})\n\`\`\`typescript\n${lines.slice(start, end).join('\n')}\n\`\`\``)
    }
  }

  // スタックトレースから関連ファイルを抽出
  if (req.stack_trace) {
    const fileMatches = req.stack_trace.matchAll(/at .+ \((.+\.tsx?):(\d+):\d+\)/g)
    for (const match of fileMatches) {
      const filePath = match[1].replace(repoPath, '').replace(/^\//, '')
      const absPath = join(repoPath, filePath)
      if (existsSync(absPath) && !parts.some((p) => p.includes(filePath))) {
        const content = readFileSync(absPath, 'utf-8').slice(0, 2000)
        parts.push(`## 関連ファイル: ${filePath}\n\`\`\`typescript\n${content}\n\`\`\``)
        if (parts.length >= 4) break  // 最大3ファイルまで
      }
    }
  }

  return parts.join('\n\n')
}

// ── Claude でエラー分析 ──────────────────────────────────
interface Analysis {
  summary: string
  confidence: number
  fixInstruction: string
  targetFiles: string[]
}

async function analyzeError(req: FixRequest, context: string, repoContext: string): Promise<Analysis> {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1024,
    system: repoContext
      ? `あなたはコードの自動修正エージェントです。以下のシステムコンテキストを踏まえて分析してください。\n\n${repoContext}`
      : 'あなたはコードの自動修正エージェントです。',
    messages: [{
      role: 'user',
      content: `以下の本番エラーを分析して、修正方針をJSONで返してください。

## エラー情報
- メッセージ: ${req.message}
- ファイル: ${req.file_path ?? '不明'} L${req.line_number ?? '?'}
- レベル: ${req.level}
${req.instruction ? `- 追加指示: ${req.instruction}` : ''}

${context}

以下のJSON形式だけで返してください（説明不要）:
{
  "summary": "修正内容の一行要約（git commitメッセージ用）",
  "confidence": 0.0〜1.0（修正できる確信度）,
  "fixInstruction": "Claude Codeに渡す具体的な修正指示（日本語）",
  "targetFiles": ["修正が必要なファイルパスの配列"]
}`,
    }],
  })

  const text = response.content[0].type === 'text' ? response.content[0].text : ''
  const jsonMatch = text.match(/\{[\s\S]+\}/)
  if (!jsonMatch) {
    return { summary: 'エラー解析失敗', confidence: 0, fixInstruction: '', targetFiles: [] }
  }

  return JSON.parse(jsonMatch[0]) as Analysis
}

// ── Claude Code CLI で実際に修正 ─────────────────────────
async function runClaudeCode(
  repoPath: string,
  req: FixRequest,
  analysis: Analysis,
  repoContext: string
): Promise<string> {
  const instruction = [
    `本番エラーを修正してください。`,
    ``,
    `## エラー`,
    `${req.message}`,
    req.file_path ? `## 場所\n${req.file_path}:${req.line_number ?? ''}` : '',
    req.stack_trace ? `## スタックトレース\n${req.stack_trace}` : '',
    `## 修正方針`,
    analysis.fixInstruction,
    ``,
    req.instruction ? `## 追加指示\n${req.instruction}` : '',
    `## 注意`,
    `- TypeScriptの型エラーが出ないようにしてください`,
    `- 最小限の変更で修正してください`,
    `- テストは変更しないでください`,
    repoContext ? `\n## プロジェクト規約（必ず守ること）\n${repoContext.slice(0, 3000)}` : '',
  ].filter(Boolean).join('\n')

  try {
    const { stdout, stderr } = await execAsync(
      `claude "${instruction.replace(/"/g, '\\"')}" --dangerously-skip-permissions`,
      {
        cwd: repoPath,
        timeout: 5 * 60 * 1000,  // 5分タイムアウト
        env: { ...process.env, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY },
      }
    )
    return stdout + stderr
  } catch (e) {
    throw new Error(`Claude Code 実行失敗: ${String(e)}`)
  }
}

// ── Supabase ステータス更新 ──────────────────────────────
async function updateStatus(
  id: string,
  status: 'open' | 'fixing' | 'fixed' | 'ignored',
  fixSummary?: string,
  note?: string
) {
  await supabase
    .from('error_logs')
    .update({
      status,
      fix_summary: fixSummary ?? note,
      resolved_at: status === 'fixed' ? new Date().toISOString() : null,
    })
    .eq('id', id)
}

// ── 起動 ────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`
🤖 Hauze Error Fix Agent 起動
   ポート: ${PORT}
   リポジトリ: hauze=${REPOS.hauze.path} / unoramen=${REPOS.unoramen.path}
   待機中...
`)
})
