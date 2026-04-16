-- ============================================================
-- ERROR LOGS
-- 本番エラーを記録 + 自動修正の履歴を管理
-- ============================================================
create table public.error_logs (
  id            uuid primary key default uuid_generate_v4(),
  source        text not null default 'custom',   -- 'sentry' | 'vercel' | 'custom'
  level         text not null default 'error'
                  check (level in ('error', 'warning', 'fatal')),
  message       text not null,
  stack_trace   text,
  file_path     text,                             -- 推定ファイルパス
  line_number   int,
  metadata      jsonb not null default '{}',      -- 元のwebhookペイロード全体
  status        text not null default 'open'
                  check (status in ('open', 'fixing', 'fixed', 'ignored')),
  fix_pr_url    text,                             -- 修正PRのURL
  fix_summary   text,                             -- Claudeが行った修正の概要
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz
);

create index error_logs_status on public.error_logs(status, created_at desc);
create index error_logs_source on public.error_logs(source, created_at desc);

-- RLS: 認証済みユーザーなら読める（管理者のみ書ける想定）
alter table public.error_logs enable row level security;

create policy "error_logs: authenticated can read" on public.error_logs
  for select using (auth.uid() is not null);
