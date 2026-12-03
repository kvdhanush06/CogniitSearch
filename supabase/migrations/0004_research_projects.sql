create table if not exists public.research_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create index if not exists research_projects_user_updated_idx
  on public.research_projects (user_id, archived, updated_at desc);

create unique index if not exists conversations_id_user_id_uidx
  on public.conversations (id, user_id);

drop trigger if exists research_projects_touch on public.research_projects;
create trigger research_projects_touch
  before update on public.research_projects
  for each row execute function public.touch_updated_at();

create table if not exists public.research_project_conversations (
  project_id uuid not null,
  conversation_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (project_id, conversation_id),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade
);

create index if not exists research_project_conversations_user_idx
  on public.research_project_conversations (user_id, project_id, created_at desc);

create table if not exists public.research_project_sources (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  url text not null check (char_length(url) <= 4096 and url ~* '^https?://[^[:space:]]+$'),
  canonical_url text check (
    canonical_url is null or
    (char_length(canonical_url) <= 4096 and canonical_url ~* '^https?://[^[:space:]]+$')
  ),
  title text not null check (char_length(title) between 1 and 1000),
  domain text,
  source_type text not null default 'web' check (source_type in ('web', 'paper', 'news', 'docs', 'file')),
  evidence_excerpt text check (char_length(evidence_excerpt) <= 12000),
  note text not null default '' check (char_length(note) <= 4000),
  created_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  unique (project_id, url),
  unique (id, project_id, user_id)
);

create index if not exists research_project_sources_user_idx
  on public.research_project_sources (user_id, project_id, created_at desc);

create table if not exists public.research_project_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  content text not null default '' check (char_length(content) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade
);

create index if not exists research_project_notes_user_idx
  on public.research_project_notes (user_id, project_id, updated_at desc);

drop trigger if exists research_project_notes_touch on public.research_project_notes;
create trigger research_project_notes_touch
  before update on public.research_project_notes
  for each row execute function public.touch_updated_at();

create table if not exists public.research_project_findings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  content text not null default '' check (char_length(content) <= 20000),
  status text not null default 'draft' check (status in ('draft', 'supported', 'needs_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  unique (id, project_id, user_id)
);

create index if not exists research_project_findings_user_idx
  on public.research_project_findings (user_id, project_id, updated_at desc);

drop trigger if exists research_project_findings_touch on public.research_project_findings;
create trigger research_project_findings_touch
  before update on public.research_project_findings
  for each row execute function public.touch_updated_at();

create table if not exists public.research_project_finding_sources (
  finding_id uuid not null,
  source_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  evidence_excerpt text check (char_length(evidence_excerpt) <= 12000),
  created_at timestamptz not null default now(),
  primary key (finding_id, source_id),
  foreign key (finding_id, project_id, user_id)
    references public.research_project_findings (id, project_id, user_id) on delete cascade,
  foreign key (source_id, project_id, user_id)
    references public.research_project_sources (id, project_id, user_id) on delete cascade
);

create index if not exists research_project_finding_sources_user_idx
  on public.research_project_finding_sources (user_id, project_id, finding_id);

create table if not exists public.research_project_reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  content text not null default '' check (char_length(content) <= 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  unique (id, project_id, user_id)
);

create index if not exists research_project_reports_user_idx
  on public.research_project_reports (user_id, project_id, updated_at desc);

create table if not exists public.research_project_report_sources (
  report_id uuid not null,
  source_id uuid not null,
  project_id uuid not null,
  user_id uuid not null,
  source_title text not null,
  source_url text not null,
  source_canonical_url text,
  source_domain text,
  source_type text not null,
  citation_index smallint not null check (citation_index between 1 and 50),
  created_at timestamptz not null default now(),
  primary key (report_id, citation_index),
  foreign key (report_id, project_id, user_id)
    references public.research_project_reports (id, project_id, user_id) on delete cascade
);

create index if not exists research_project_report_sources_user_idx
  on public.research_project_report_sources (user_id, project_id, report_id);

drop trigger if exists research_project_reports_touch on public.research_project_reports;
create trigger research_project_reports_touch
  before update on public.research_project_reports
  for each row execute function public.touch_updated_at();

create or replace function public.save_research_project_report(
  p_user_id uuid,
  p_project_id uuid,
  p_title text,
  p_content text,
  p_source_ids uuid[]
)
returns public.research_project_reports
language plpgsql
security definer
set search_path = public
as $$
declare
  saved public.research_project_reports;
  requested_count integer := coalesce(cardinality(p_source_ids), 0);
  owned_count integer;
begin
  if not exists (
    select 1 from public.research_projects
    where id = p_project_id and user_id = p_user_id
  ) then
    raise exception 'Research project not found' using errcode = '42501';
  end if;
  if requested_count > 50 then
    raise exception 'Report source limit exceeded' using errcode = '22023';
  end if;
  select count(distinct id)::integer into owned_count
  from public.research_project_sources
  where id = any(coalesce(p_source_ids, '{}'))
    and project_id = p_project_id and user_id = p_user_id;
  if owned_count <> requested_count then
    raise exception 'Report source is not in this project' using errcode = '42501';
  end if;

  insert into public.research_project_reports (project_id, user_id, title, content)
  values (p_project_id, p_user_id, p_title, p_content)
  returning * into saved;

  insert into public.research_project_report_sources (
    report_id, source_id, project_id, user_id, source_title, source_url,
    source_canonical_url, source_domain, source_type, citation_index
  )
  select saved.id, source.id, p_project_id, p_user_id, source.title, source.url,
    source.canonical_url, source.domain, source.source_type, item.position::smallint
  from unnest(coalesce(p_source_ids, '{}')) with ordinality as item(source_id, position)
  join public.research_project_sources source
    on source.id = item.source_id
    and source.project_id = p_project_id
    and source.user_id = p_user_id;
  return saved;
end;
$$;

revoke all on function public.save_research_project_report(uuid, uuid, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.save_research_project_report(uuid, uuid, text, text, uuid[]) to service_role;

alter table public.research_projects enable row level security;
alter table public.research_project_conversations enable row level security;
alter table public.research_project_sources enable row level security;
alter table public.research_project_notes enable row level security;
alter table public.research_project_findings enable row level security;
alter table public.research_project_finding_sources enable row level security;
alter table public.research_project_reports enable row level security;
alter table public.research_project_report_sources enable row level security;

create policy "Users manage their own research projects"
  on public.research_projects for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own project conversations"
  on public.research_project_conversations for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own project sources"
  on public.research_project_sources for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own project notes"
  on public.research_project_notes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own project findings"
  on public.research_project_findings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own finding source links"
  on public.research_project_finding_sources for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own project reports"
  on public.research_project_reports for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Users manage their own report source links"
  on public.research_project_report_sources for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
