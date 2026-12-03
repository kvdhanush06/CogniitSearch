insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'research-project-files',
  'research-project-files',
  false,
  52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv'
  ]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.research_project_files (
  id uuid primary key,
  project_id uuid not null,
  user_id uuid not null,
  filename text not null check (
    char_length(trim(filename)) between 1 and 180 and
    position('/' in filename) = 0 and
    position(chr(92) in filename) = 0
  ),
  mime_type text not null check (mime_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv'
  )),
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique check (
    storage_path = user_id::text || '/' || project_id::text || '/' || id::text
  ),
  sections jsonb not null check (
    jsonb_typeof(sections) = 'array' and
    jsonb_array_length(sections) <= 100000 and
    pg_column_size(sections) <= 16777216
  ),
  summary text not null default '' check (char_length(summary) <= 12000),
  key_points jsonb not null default '[]'::jsonb check (
    jsonb_typeof(key_points) = 'array' and
    jsonb_array_length(key_points) <= 100
  ),
  warnings jsonb not null default '[]'::jsonb check (
    jsonb_typeof(warnings) = 'array' and
    jsonb_array_length(warnings) <= 100
  ),
  word_count integer not null default 0 check (word_count >= 0),
  status text not null default 'ready' check (status in ('ready', 'deleting')),
  created_at timestamptz not null default now(),
  foreign key (project_id, user_id)
    references public.research_projects (id, user_id) on delete cascade,
  unique (project_id, user_id, sha256),
  unique (id, project_id, user_id)
);

create index if not exists research_project_files_user_project_created_idx
  on public.research_project_files (user_id, project_id, created_at desc)
  where status = 'ready';

alter table public.research_project_files enable row level security;

drop policy if exists "Users manage their own project files"
  on public.research_project_files;
create policy "Users manage their own project files"
  on public.research_project_files for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users read their own project file objects" on storage.objects;
create policy "Users read their own project file objects"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'research-project-files' and
    (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users upload their own project file objects" on storage.objects;
create policy "Users upload their own project file objects"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'research-project-files' and
    (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update their own project file objects" on storage.objects;
create policy "Users update their own project file objects"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'research-project-files' and
    (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'research-project-files' and
    (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete their own project file objects" on storage.objects;
create policy "Users delete their own project file objects"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'research-project-files' and
    (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.register_research_project_file(
  p_user_id uuid,
  p_project_id uuid,
  p_file_id uuid,
  p_filename text,
  p_mime_type text,
  p_size_bytes bigint,
  p_sha256 text,
  p_storage_path text,
  p_sections jsonb,
  p_summary text,
  p_key_points jsonb,
  p_warnings jsonb,
  p_word_count integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  found_project_id uuid;
  current_count integer;
  current_size bigint;
begin
  select id into found_project_id
  from public.research_projects
  where id = p_project_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'Research project not found' using errcode = '42501';
  end if;

  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 52428800 then
    raise exception 'Project file size limit exceeded' using errcode = '22023';
  end if;
  if p_sections is null or jsonb_typeof(p_sections) <> 'array' or
     jsonb_array_length(p_sections) > 100000 or pg_column_size(p_sections) > 16777216 then
    raise exception 'Project file sections exceed storage limits' using errcode = '22023';
  end if;

  select count(*)::integer, coalesce(sum(size_bytes), 0)::bigint
    into current_count, current_size
  from public.research_project_files
  where project_id = p_project_id and user_id = p_user_id and status <> 'deleting';

  if current_count >= 20 or current_size + p_size_bytes > 262144000 then
    raise exception 'Project file quota exceeded' using errcode = '22023';
  end if;

  insert into public.research_project_files (
    id, project_id, user_id, filename, mime_type, size_bytes, sha256,
    storage_path, sections, summary, key_points, warnings, word_count
  ) values (
    p_file_id, p_project_id, p_user_id, p_filename, p_mime_type, p_size_bytes, p_sha256,
    p_storage_path, p_sections, p_summary, p_key_points, p_warnings, p_word_count
  );

  return p_file_id;
end;
$$;

revoke all on function public.register_research_project_file(
  uuid, uuid, uuid, text, text, bigint, text, text, jsonb, text, jsonb, jsonb, integer
) from public, anon, authenticated;
grant execute on function public.register_research_project_file(
  uuid, uuid, uuid, text, text, bigint, text, text, jsonb, text, jsonb, jsonb, integer
) to service_role;
