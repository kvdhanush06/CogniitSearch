create or replace function public.duplicate_conversation_with_messages(
  p_conversation_id uuid,
  p_user_id uuid,
  p_title text,
  p_new_query text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  original public.conversations%rowtype;
  duplicate_id uuid;
  copied_message_count integer;
begin
  select * into original
  from public.conversations
  where id = p_conversation_id and user_id = p_user_id;

  if not found then
    return null;
  end if;

  insert into public.conversations (
    user_id, title, query, status, archived, pinned, last_accessed_at,
    message_count, context_tokens
  ) values (
    p_user_id, p_title, coalesce(p_new_query, original.query), original.status, false, false, now(), 0,
    original.context_tokens
  ) returning id into duplicate_id;

  insert into public.messages (
    conversation_id, role, content, sources, model, tokens_used, created_at
  )
  select duplicate_id, role, content, sources, model, tokens_used, created_at
  from public.messages
  where conversation_id = p_conversation_id
  order by created_at, id;

  get diagnostics copied_message_count = row_count;

  insert into public.sources (
    conversation_id, url, title, snippet, relevance_score, domain, published_date, created_at
  )
  select duplicate_id, url, title, snippet, relevance_score, domain, published_date, created_at
  from public.sources
  where conversation_id = p_conversation_id;

  update public.conversations
  set message_count = copied_message_count
  where id = duplicate_id and user_id = p_user_id;

  return duplicate_id;
end;
$$;

revoke all on function public.duplicate_conversation_with_messages(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.duplicate_conversation_with_messages(uuid, uuid, text, text)
  to service_role;
