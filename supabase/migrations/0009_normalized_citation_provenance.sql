-- Persist bounded research provenance without duplicating full fetched pages.
create unique index if not exists messages_id_conversation_id_uidx
  on public.messages (id, conversation_id);

create table if not exists public.research_run_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null,
  source_index smallint not null check (source_index between 1 and 50),
  source_url text not null check (char_length(source_url) <= 4096 and source_url ~* '^https?://[^[:space:]]+$'),
  canonical_url text check (canonical_url is null or (char_length(canonical_url) <= 4096 and canonical_url ~* '^https?://[^[:space:]]+$')),
  final_url text check (final_url is null or (char_length(final_url) <= 4096 and final_url ~* '^https?://[^[:space:]]+$')),
  title text not null check (char_length(trim(title)) between 1 and 1000),
  publisher_domain text check (publisher_domain is null or char_length(publisher_domain) <= 255),
  source_kind text not null check (source_kind in ('paper', 'news', 'docs', 'web')),
  published_date text check (published_date is null or char_length(published_date) <= 64),
  retrieved_at timestamptz not null,
  content_hash char(64) not null check (content_hash ~ '^[a-f0-9]{64}$'),
  context_length integer not null check (context_length between 0 and 100000),
  extractor_version text not null check (extractor_version = 'bounded-context-v1'),
  created_at timestamptz not null default now(),
  unique (message_id, source_index),
  unique (id, user_id, conversation_id),
  foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade,
  foreign key (message_id, conversation_id)
    references public.messages (id, conversation_id) on delete cascade
);

create index if not exists research_run_sources_conversation_created_idx
  on public.research_run_sources (user_id, conversation_id, created_at desc);

create table if not exists public.research_answer_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null,
  claim_hash char(64) not null check (claim_hash ~ '^[a-f0-9]{64}$'),
  claim_text text not null check (char_length(trim(claim_text)) between 1 and 4000),
  support_state text not null default 'lexically_supported'
    check (support_state in ('supported', 'partially_supported', 'contradicted', 'unsupported', 'source_unavailable', 'evidence_stale', 'lexically_supported')),
  validation_method text not null default 'lexical_overlap_v1'
    check (validation_method in ('lexical_overlap_v1', 'model_assisted_unverified', 'human_reviewed')),
  created_at timestamptz not null default now(),
  unique (message_id, claim_hash),
  unique (id, user_id, conversation_id),
  foreign key (conversation_id, user_id)
    references public.conversations (id, user_id) on delete cascade,
  foreign key (message_id, conversation_id)
    references public.messages (id, conversation_id) on delete cascade
);

create index if not exists research_answer_claims_message_idx
  on public.research_answer_claims (user_id, message_id, created_at);

create table if not exists public.research_evidence_spans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  conversation_id uuid not null,
  source_id uuid not null,
  excerpt text not null check (char_length(trim(excerpt)) between 1 and 500),
  excerpt_hash char(64) not null check (excerpt_hash ~ '^[a-f0-9]{64}$'),
  start_offset integer not null check (start_offset >= 0),
  end_offset integer not null check (end_offset > start_offset),
  locator_scope text not null default 'bounded_extracted_context_utf16'
    check (locator_scope = 'bounded_extracted_context_utf16'),
  created_at timestamptz not null default now(),
  unique (source_id, excerpt_hash, start_offset, end_offset),
  unique (id, user_id, conversation_id),
  foreign key (source_id, user_id, conversation_id)
    references public.research_run_sources (id, user_id, conversation_id) on delete cascade
);

create index if not exists research_evidence_spans_source_offset_idx
  on public.research_evidence_spans (user_id, source_id, start_offset);

create table if not exists public.research_claim_evidence (
  claim_id uuid not null,
  evidence_id uuid not null,
  user_id uuid not null references public.users (id) on delete cascade,
  conversation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (claim_id, evidence_id),
  foreign key (claim_id, user_id, conversation_id)
    references public.research_answer_claims (id, user_id, conversation_id) on delete cascade,
  foreign key (evidence_id, user_id, conversation_id)
    references public.research_evidence_spans (id, user_id, conversation_id) on delete cascade
);

create index if not exists research_claim_evidence_user_conversation_idx
  on public.research_claim_evidence (user_id, conversation_id, claim_id);

alter table public.research_run_sources enable row level security;
alter table public.research_answer_claims enable row level security;
alter table public.research_evidence_spans enable row level security;
alter table public.research_claim_evidence enable row level security;

create policy research_run_sources_owner_read on public.research_run_sources
  for select to authenticated using (user_id = (select auth.uid()));
create policy research_answer_claims_owner_read on public.research_answer_claims
  for select to authenticated using (user_id = (select auth.uid()));
create policy research_evidence_spans_owner_read on public.research_evidence_spans
  for select to authenticated using (user_id = (select auth.uid()));
create policy research_claim_evidence_owner_read on public.research_claim_evidence
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.research_run_sources from public, anon, authenticated;
revoke all on public.research_answer_claims from public, anon, authenticated;
revoke all on public.research_evidence_spans from public, anon, authenticated;
revoke all on public.research_claim_evidence from public, anon, authenticated;
grant select on public.research_run_sources to authenticated;
grant select on public.research_answer_claims to authenticated;
grant select on public.research_evidence_spans to authenticated;
grant select on public.research_claim_evidence to authenticated;

create or replace function public.persist_message_provenance(
  p_user_id uuid,
  p_message_id uuid,
  p_sources jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conversation_id uuid;
  v_source jsonb;
  v_match jsonb;
  v_source_id uuid;
  v_claim_id uuid;
  v_evidence_id uuid;
  v_source_index integer := 0;
  v_match_index integer;
  v_claim_count integer := 0;
  v_total_matches integer := 0;
  v_url text;
  v_claim_text text;
  v_evidence text;
  v_start integer;
  v_end integer;
begin
  if p_user_id is null or p_message_id is null or jsonb_typeof(p_sources) is distinct from 'array' then
    raise exception 'invalid provenance payload';
  end if;
  if jsonb_array_length(p_sources) > 50 then
    raise exception 'invalid provenance payload';
  end if;

  select m.conversation_id into v_conversation_id
  from public.messages m
  join public.conversations c on c.id = m.conversation_id and c.user_id = p_user_id
  where m.id = p_message_id and m.role = 'assistant';
  if v_conversation_id is null then
    raise exception 'assistant message not found for owner';
  end if;

  delete from public.research_answer_claims
  where message_id = p_message_id and user_id = p_user_id;
  delete from public.research_run_sources
  where message_id = p_message_id and user_id = p_user_id;

  for v_source in select value from jsonb_array_elements(p_sources) loop
    v_source_index := v_source_index + 1;
    v_url := v_source->>'sourceUrl';
    if v_url is null or char_length(v_url) > 4096 or v_url !~* '^https?://[^[:space:]]+$'
       or coalesce(char_length(trim(v_source->>'title')), 0) not between 1 and 1000
       or coalesce(v_source->>'sourceKind', '') not in ('paper', 'news', 'docs', 'web')
       or coalesce(v_source->>'retrievedAt', '') = ''
       or coalesce(v_source->>'contentHash', '') !~ '^[a-f0-9]{64}$'
       or coalesce(v_source->>'extractorVersion', '') <> 'bounded-context-v1'
       or coalesce((v_source->>'contextLength')::integer, -1) not between 0 and 100000 then
      raise exception 'invalid source provenance at index %', v_source_index;
    end if;
    if coalesce(jsonb_typeof(v_source->'claimEvidence'), '') <> 'array' then
      raise exception 'invalid source provenance at index %', v_source_index;
    end if;
    if jsonb_array_length(v_source->'claimEvidence') > 50 then
      raise exception 'invalid source provenance at index %', v_source_index;
    end if;

    insert into public.research_run_sources (
    user_id, conversation_id, message_id, source_index, source_url, canonical_url,
    final_url, title, publisher_domain, source_kind, retrieved_at, published_date, content_hash,
      context_length, extractor_version
    ) values (
      p_user_id, v_conversation_id, p_message_id, v_source_index,
      v_url, v_source->>'canonicalUrl', v_source->>'finalUrl',
      v_source->>'title', nullif(v_source->>'domain', ''), v_source->>'sourceKind',
      (v_source->>'retrievedAt')::timestamptz, v_source->>'publishedDate', v_source->>'contentHash',
      (v_source->>'contextLength')::integer, v_source->>'extractorVersion'
    ) returning id into v_source_id;

    v_match_index := 0;
    for v_match in select value from jsonb_array_elements(v_source->'claimEvidence') loop
      v_match_index := v_match_index + 1;
      v_total_matches := v_total_matches + 1;
      v_claim_text := v_match->>'claim';
      v_evidence := v_match->>'evidence';
      v_start := (v_match->>'startOffset')::integer;
      v_end := (v_match->>'endOffset')::integer;
      if v_total_matches > 200 or coalesce(char_length(trim(v_claim_text)), 0) not between 1 and 4000
         or coalesce(char_length(trim(v_evidence)), 0) not between 1 and 500
         or coalesce(v_match->>'claimHash', '') !~ '^[a-f0-9]{64}$'
         or coalesce(v_match->>'evidenceHash', '') !~ '^[a-f0-9]{64}$'
         or coalesce((v_match->>'evidenceLength')::integer, -1) <> v_end - v_start
         or v_start < 0 or v_end <= v_start
         or v_end > (v_source->>'contextLength')::integer then
        raise exception 'invalid evidence provenance at source % match %', v_source_index, v_match_index;
      end if;

      insert into public.research_answer_claims (
        user_id, conversation_id, message_id, claim_hash, claim_text,
        support_state, validation_method
      ) values (
        p_user_id, v_conversation_id, p_message_id, v_match->>'claimHash', v_claim_text,
        'lexically_supported', 'lexical_overlap_v1'
      ) on conflict (message_id, claim_hash) do update set claim_text = excluded.claim_text
      returning id into v_claim_id;

      insert into public.research_evidence_spans (
        user_id, conversation_id, source_id, excerpt, excerpt_hash, start_offset, end_offset
      ) values (
        p_user_id, v_conversation_id, v_source_id, v_evidence, v_match->>'evidenceHash', v_start, v_end
      ) on conflict (source_id, excerpt_hash, start_offset, end_offset)
      do update set excerpt = excluded.excerpt
      returning id into v_evidence_id;

      insert into public.research_claim_evidence (claim_id, evidence_id, user_id, conversation_id)
      values (v_claim_id, v_evidence_id, p_user_id, v_conversation_id)
      on conflict (claim_id, evidence_id) do nothing;
      v_claim_count := v_claim_count + 1;
    end loop;
  end loop;

  return v_claim_count;
end;
$$;

revoke all on function public.persist_message_provenance(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.persist_message_provenance(uuid, uuid, jsonb) to service_role;
