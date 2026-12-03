alter table public.conversations
  add column if not exists archived boolean not null default false,
  add column if not exists pinned boolean not null default false,
  add column if not exists last_accessed_at timestamptz not null default now(),
  add column if not exists message_count integer not null default 0 check (message_count >= 0),
  add column if not exists context_tokens integer not null default 0 check (context_tokens >= 0);

create index if not exists conversations_user_visibility_idx
  on public.conversations (user_id, archived, pinned desc, updated_at desc);

create index if not exists conversations_user_access_idx
  on public.conversations (user_id, last_accessed_at desc);

create or replace function public.get_user_conversation_stats(p_user_id uuid)
returns table (
  total_conversations bigint,
  active_conversations bigint,
  archived_conversations bigint,
  pinned_conversations bigint,
  total_messages bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  with owned_conversations as (
    select id, archived, pinned, status
    from public.conversations
    where user_id = p_user_id
  )
  select
    count(distinct c.id),
    count(distinct c.id) filter (where not c.archived and c.status = 'completed'),
    count(distinct c.id) filter (where c.archived),
    count(distinct c.id) filter (where c.pinned),
    count(m.id)
  from owned_conversations c
  left join public.messages m on m.conversation_id = c.id;
$$;

grant execute on function public.get_user_conversation_stats(uuid) to service_role;
