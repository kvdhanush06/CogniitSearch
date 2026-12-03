create table if not exists public.research_query_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  project_id uuid,
  name text not null check (char_length(trim(name)) between 1 and 120),
  query text not null check (char_length(trim(query)) between 1 and 500),
  search_options jsonb not null default '{}'::jsonb check (
    jsonb_typeof(search_options) = 'object' and
    octet_length(search_options::text) <= 16384
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade
);

create index if not exists research_query_templates_user_scope_updated_idx
  on public.research_query_templates (user_id, updated_at desc)
  where project_id is null;

create index if not exists research_query_templates_project_scope_updated_idx
  on public.research_query_templates (user_id, project_id, updated_at desc)
  where project_id is not null;

create unique index if not exists research_query_templates_user_name_uidx
  on public.research_query_templates (user_id, lower(trim(name)))
  where project_id is null;

create unique index if not exists research_query_templates_project_name_uidx
  on public.research_query_templates (project_id, lower(trim(name)))
  where project_id is not null;

drop trigger if exists research_query_templates_touch on public.research_query_templates;
create trigger research_query_templates_touch
  before update on public.research_query_templates
  for each row execute function public.touch_updated_at();

create or replace function public.prevent_query_template_scope_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
    or new.project_id is distinct from old.project_id then
    raise exception 'query template ownership and scope are immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_query_template_scope_change() from public, anon, authenticated;
drop trigger if exists research_query_templates_immutable_scope
  on public.research_query_templates;
create trigger research_query_templates_immutable_scope
  before update of user_id, project_id on public.research_query_templates
  for each row execute function public.prevent_query_template_scope_change();

alter table public.research_query_templates enable row level security;

drop policy if exists "Users manage their own query templates"
  on public.research_query_templates;
create policy "Users manage their own query templates"
  on public.research_query_templates for all to authenticated
  using (
    user_id = auth.uid() and (
      project_id is null or exists (
        select 1 from public.research_projects p
        where p.id = project_id and p.user_id = auth.uid()
      )
    )
  )
  with check (
    user_id = auth.uid() and (
      project_id is null or exists (
        select 1 from public.research_projects p
        where p.id = project_id and p.user_id = auth.uid()
      )
    )
  );

revoke all on table public.research_query_templates from anon;
grant select, insert, update, delete on table public.research_query_templates to authenticated;
grant all on table public.research_query_templates to service_role;
