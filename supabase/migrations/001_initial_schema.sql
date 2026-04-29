-- Enable required extensions
create extension if not exists "uuid-ossp";
create extension if not exists "vector";

-- ============================================================
-- PROFILES (Supabase Auth と連動)
-- ============================================================
create table public.profiles (
  id          uuid references auth.users(id) on delete cascade primary key,
  email       text not null,
  display_name text not null,
  avatar_url  text,
  ai_model    text not null default 'claude' check (ai_model in ('claude', 'gemini', 'gpt')),
  ai_api_key  text, -- BYOK: ユーザーが自分のAPIキーを持ち込む (暗号化推奨)
  created_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles: own read" on public.profiles
  for select using (auth.uid() = id);

create policy "profiles: own update" on public.profiles
  for update using (auth.uid() = id);

create function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- WORKSPACES
-- ============================================================
create table public.workspaces (
  id          uuid primary key default uuid_generate_v4(),
  name        text not null,
  slug        text not null unique,
  description text,
  owner_id    uuid references public.profiles(id) on delete cascade not null,
  created_at  timestamptz not null default now()
);

alter table public.workspaces enable row level security;

-- ============================================================
-- WORKSPACE MEMBERS
-- ============================================================
create table public.workspace_members (
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id      uuid references public.profiles(id) on delete cascade,
  role         text not null default 'member' check (role in ('admin', 'member', 'guest')),
  joined_at    timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

alter table public.workspace_members enable row level security;

create policy "workspace_members: members can read" on public.workspace_members
  for select using (
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_members.workspace_id
        and wm.user_id = auth.uid()
    )
  );

-- ワークスペースポリシー (memberテーブル経由)
create policy "workspaces: members can read" on public.workspaces
  for select using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = workspaces.id and user_id = auth.uid()
    )
  );

create policy "workspaces: owner can update" on public.workspaces
  for update using (owner_id = auth.uid());

-- ============================================================
-- CHANNELS
-- ============================================================
create table public.channels (
  id           uuid primary key default uuid_generate_v4(),
  workspace_id uuid references public.workspaces(id) on delete cascade not null,
  name         text not null,
  description  text,
  is_private   boolean not null default false,
  created_by   uuid references public.profiles(id) not null,
  created_at   timestamptz not null default now(),
  unique(workspace_id, name)
);

alter table public.channels enable row level security;

create policy "channels: workspace members can read" on public.channels
  for select using (
    exists (
      select 1 from public.workspace_members
      where workspace_id = channels.workspace_id and user_id = auth.uid()
    )
  );

create policy "channels: workspace members can insert" on public.channels
  for insert with check (
    exists (
      select 1 from public.workspace_members
      where workspace_id = channels.workspace_id and user_id = auth.uid()
    )
  );

-- ============================================================
-- MESSAGES
-- ============================================================
create table public.messages (
  id           uuid primary key default uuid_generate_v4(),
  channel_id   uuid references public.channels(id) on delete cascade not null,
  user_id      uuid references public.profiles(id) on delete set null,
  ai_user_id   uuid references public.profiles(id) on delete set null, -- どのユーザーのAIが送ったか
  content      text not null,
  message_type text not null default 'text' check (message_type in ('text', 'voice', 'ai', 'system', 'image', 'file')),
  metadata     jsonb not null default '{}',
  created_at   timestamptz not null default now()
);

create index messages_channel_id_created_at on public.messages(channel_id, created_at desc);

alter table public.messages enable row level security;

create policy "messages: channel members can read" on public.messages
  for select using (
    exists (
      select 1 from public.channels c
      join public.workspace_members wm on wm.workspace_id = c.workspace_id
      where c.id = messages.channel_id and wm.user_id = auth.uid()
    )
  );

create policy "messages: channel members can insert" on public.messages
  for insert with check (
    user_id = auth.uid() and
    exists (
      select 1 from public.channels c
      join public.workspace_members wm on wm.workspace_id = c.workspace_id
      where c.id = messages.channel_id and wm.user_id = auth.uid()
    )
  );

-- ============================================================
-- AI MEMORY (pgvector)
-- Per-User AI Secretary のメモリストア
-- ============================================================
create table public.ai_memories (
  id           uuid primary key default uuid_generate_v4(),
  user_id      uuid references public.profiles(id) on delete cascade not null,
  workspace_id uuid references public.workspaces(id) on delete cascade not null,
  content      text not null,
  embedding    vector(1536),        -- text-embedding-3-small
  memory_type  text not null default 'conversation'
                check (memory_type in ('conversation', 'task', 'preference', 'fact')),
  importance   int not null default 2 check (importance between 1 and 5),
  created_at   timestamptz not null default now()
);

create index ai_memories_user_workspace on public.ai_memories(user_id, workspace_id);
create index ai_memories_embedding on public.ai_memories using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

alter table public.ai_memories enable row level security;

create policy "ai_memories: own only" on public.ai_memories
  for all using (user_id = auth.uid());

-- ベクトル類似検索関数
create or replace function match_ai_memories(
  query_embedding vector(1536),
  match_user_id   uuid,
  match_workspace_id uuid,
  match_count     int default 5
)
returns table (
  id           uuid,
  content      text,
  memory_type  text,
  similarity   float,
  created_at   timestamptz
)
language sql stable as $$
  select
    id, content, memory_type,
    1 - (embedding <=> query_embedding) as similarity,
    created_at
  from public.ai_memories
  where user_id = match_user_id
    and workspace_id = match_workspace_id
    and embedding is not null
  order by embedding <=> query_embedding
  limit match_count;
$$;
