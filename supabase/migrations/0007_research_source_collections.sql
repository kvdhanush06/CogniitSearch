create table if not exists public.research_source_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  scope text not null check (scope in ('user', 'project', 'conversation')),
  project_id uuid,
  conversation_id uuid,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade,
  check (
    (scope = 'user' and project_id is null and conversation_id is null) or
    (scope = 'project' and project_id is not null and conversation_id is null) or
    (scope = 'conversation' and project_id is null and conversation_id is not null)
  )
);

create index if not exists research_source_collections_user_scope_updated_idx
  on public.research_source_collections (user_id, scope, updated_at desc);

drop trigger if exists research_source_collections_touch on public.research_source_collections;
create trigger research_source_collections_touch
  before update on public.research_source_collections
  for each row execute function public.touch_updated_at();

create table if not exists public.research_source_collection_items (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 300),
  url text not null check (
    char_length(url) <= 2048 and
    url ~* '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
  ),
  canonical_url text check (
    canonical_url is null or (
      char_length(canonical_url) <= 2048 and
      canonical_url ~* '^https?://[^/@[:space:]]+([/?#][^[:space:]]*)?$'
    )
  ),
  domain text check (domain is null or char_length(domain) <= 253),
  source_type text not null default 'web'
    check (source_type in ('web', 'paper', 'news', 'docs', 'dataset', 'file', 'other')),
  evidence_excerpt text check (evidence_excerpt is null or char_length(evidence_excerpt) <= 12000),
  note text not null default '' check (char_length(note) <= 4000),
  display_position integer not null default 0 check (display_position >= 0),
  created_at timestamptz not null default now(),
  foreign key (collection_id, user_id)
    references public.research_source_collections (id, user_id) on delete cascade
);

create index if not exists research_source_collection_items_user_order_idx
  on public.research_source_collection_items (user_id, collection_id, display_position, created_at);

create unique index if not exists research_source_collection_items_canonical_uidx
  on public.research_source_collection_items (collection_id, canonical_url)
  where canonical_url is not null;

alter table public.research_source_collections enable row level security;
alter table public.research_source_collection_items enable row level security;

drop policy if exists "Users manage their own source collections"
  on public.research_source_collections;
create policy "Users manage their own source collections"
  on public.research_source_collections for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users manage their own source collection items"
  on public.research_source_collection_items;
create policy "Users manage their own source collection items"
  on public.research_source_collection_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
