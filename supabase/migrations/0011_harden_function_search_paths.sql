alter function public.save_research_project_report(uuid, uuid, text, text, uuid[])
  set search_path = '';

alter function public.register_research_project_file(
  uuid, uuid, uuid, text, text, bigint, text, text, jsonb, text, jsonb, jsonb, integer
) set search_path = '';

alter function public.persist_message_provenance(uuid, uuid, jsonb)
  set search_path = '';
