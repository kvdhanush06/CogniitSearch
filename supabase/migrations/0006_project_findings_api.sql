create or replace function public.save_research_project_finding(
  p_user_id uuid,
  p_project_id uuid,
  p_title text,
  p_content text,
  p_status text,
  p_sources jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  finding_id uuid;
  requested_count integer;
  valid_count integer;
  distinct_count integer;
begin
  if not exists (
    select 1 from public.research_projects
    where id = p_project_id and user_id = p_user_id
  ) then
    return null;
  end if;

  select count(*) into requested_count
  from jsonb_to_recordset(coalesce(p_sources, '[]'::jsonb)) as item(source_id uuid, evidence_excerpt text);

  if requested_count > 50 then
    return null;
  end if;

  select count(distinct item.source_id) into distinct_count
  from jsonb_to_recordset(coalesce(p_sources, '[]'::jsonb)) as item(source_id uuid, evidence_excerpt text);
  if requested_count <> distinct_count then
    return null;
  end if;

  select count(distinct item.source_id) into valid_count
  from jsonb_to_recordset(coalesce(p_sources, '[]'::jsonb)) as item(source_id uuid, evidence_excerpt text)
  join public.research_project_sources source
    on source.id = item.source_id
   and source.project_id = p_project_id
   and source.user_id = p_user_id;

  if requested_count <> valid_count then
    return null;
  end if;

  insert into public.research_project_findings (project_id, user_id, title, content, status)
  values (p_project_id, p_user_id, p_title, p_content, p_status)
  returning id into finding_id;

  insert into public.research_project_finding_sources (
    finding_id, source_id, project_id, user_id, evidence_excerpt
  )
  select finding_id, item.source_id, p_project_id, p_user_id, item.evidence_excerpt
  from jsonb_to_recordset(coalesce(p_sources, '[]'::jsonb)) as item(source_id uuid, evidence_excerpt text);

  return finding_id;
end;
$$;

revoke all on function public.save_research_project_finding(uuid, uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_research_project_finding(uuid, uuid, text, text, text, jsonb)
  to service_role;
