import type { SupabaseClient } from '@supabase/supabase-js';

const PAGE_SIZE = 250;
type Row = Record<string, unknown>;

interface ExportTable {
  name: string;
  columns: string;
  ownerColumn: string;
  ownerValue?: (ownerId: string) => string;
  orderColumns: string[];
  pageSize?: number;
  relationFilter?: string;
  relationProjection?: string;
  readyFilesOnly?: boolean;
}

// Explicit projections keep credentials, auth metadata, and private storage paths out of exports.
const TABLES: ExportTable[] = [
  {
    name: 'conversations',
    columns: 'id,user_id,title,query,status,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'messages',
    columns:
      'id,conversation_id,role,content,sources,model,tokens_used,created_at,conversations!inner(user_id)',
    ownerColumn: 'conversations.user_id',
    relationFilter: 'conversations.user_id',
    relationProjection: 'conversations',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'sources',
    columns:
      'id,conversation_id,url,title,snippet,relevance_score,domain,published_date,created_at,conversations!inner(user_id)',
    ownerColumn: 'conversations.user_id',
    relationFilter: 'conversations.user_id',
    relationProjection: 'conversations',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_projects',
    columns: 'id,user_id,name,description,archived,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_conversations',
    columns: 'project_id,conversation_id,user_id,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'project_id', 'conversation_id'],
  },
  {
    name: 'research_project_sources',
    columns:
      'id,project_id,user_id,url,canonical_url,title,domain,source_type,evidence_excerpt,note,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_notes',
    columns: 'id,project_id,user_id,title,content,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_findings',
    columns: 'id,project_id,user_id,title,content,status,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_finding_sources',
    columns: 'finding_id,source_id,project_id,user_id,evidence_excerpt,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'finding_id', 'source_id'],
  },
  {
    name: 'research_project_reports',
    columns: 'id,project_id,user_id,title,content,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_report_sources',
    columns:
      'report_id,source_id,project_id,user_id,source_title,source_url,source_canonical_url,source_domain,source_type,citation_index,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'report_id', 'citation_index'],
  },
  {
    name: 'research_source_collections',
    columns: 'id,user_id,scope,project_id,conversation_id,name,description,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_source_collection_items',
    columns:
      'id,collection_id,user_id,title,url,canonical_url,domain,source_type,evidence_excerpt,note,display_position,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_project_files',
    columns:
      'id,project_id,user_id,filename,mime_type,size_bytes,sha256,sections,summary,key_points,warnings,word_count,status,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
    readyFilesOnly: true,
    pageSize: 1,
  },
  {
    name: 'research_run_sources',
    columns:
      'id,user_id,conversation_id,message_id,source_index,source_url,canonical_url,final_url,title,publisher_domain,source_kind,published_date,retrieved_at,content_hash,context_length,extractor_version,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_answer_claims',
    columns:
      'id,user_id,conversation_id,message_id,claim_hash,claim_text,support_state,validation_method,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_evidence_spans',
    columns:
      'id,user_id,conversation_id,source_id,excerpt,excerpt_hash,start_offset,end_offset,locator_scope,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
  {
    name: 'research_claim_evidence',
    columns: 'claim_id,evidence_id,user_id,conversation_id,created_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'claim_id', 'evidence_id'],
  },
  {
    name: 'research_query_templates',
    columns: 'id,user_id,project_id,name,query,search_options,created_at,updated_at',
    ownerColumn: 'user_id',
    orderColumns: ['created_at', 'id'],
  },
];

export interface ExportEnvelope {
  type: 'profile' | 'record' | 'complete';
  schemaVersion?: 1;
  table?: string;
  data?: Row;
  completedAt?: string;
}

export async function* exportUserData(
  client: SupabaseClient,
  ownerId: string,
  profile: {
    email: string | null;
    displayName: string | null;
    avatarUrl: string | null;
    provider: string | null;
  },
  signal?: AbortSignal,
): AsyncGenerator<ExportEnvelope> {
  if (!ownerId) throw new Error('An authenticated owner is required');
  yield { type: 'profile', schemaVersion: 1, data: { id: ownerId, ...profile } };

  for (const table of TABLES) {
    const pageSize = table.pageSize ?? PAGE_SIZE;
    let offset = 0;
    while (true) {
      if (signal?.aborted) throw new Error('Export cancelled');
      let query = client.from(table.name).select(table.columns);
      query = query.eq(table.ownerColumn, ownerId);
      if (table.readyFilesOnly) query = query.eq('status', 'ready');
      for (const column of table.orderColumns) query = query.order(column, { ascending: true });
      query = query.range(offset, offset + pageSize - 1);
      let data: unknown[] | null;
      try {
        const result = await query;
        if (result.error) throw result.error;
        data = result.data as unknown[] | null;
      } catch {
        throw new Error(`Unable to export ${table.name}`);
      }
      const rows = (data ?? []) as Row[];
      for (const row of rows) {
        if (signal?.aborted) throw new Error('Export cancelled');
        const exportedRow = { ...row };
        if (table.relationProjection) delete exportedRow[table.relationProjection];
        delete exportedRow.storage_path;
        if (
          table.readyFilesOnly &&
          typeof row.project_id === 'string' &&
          typeof row.id === 'string'
        ) {
          exportedRow.downloadPath = `/projects/${row.project_id}/files/${row.id}/download`;
        }
        yield { type: 'record', schemaVersion: 1, table: table.name, data: exportedRow };
      }
      if (rows.length < pageSize) break;
      offset += rows.length;
    }
  }

  // A public profile row may not exist for accounts that have only signed in.
  const { data: userRows, error: userError } = await client
    .from('users')
    .select('id,email,display_name,avatar_url,created_at,updated_at')
    .eq('id', ownerId)
    .limit(1);
  if (userError) throw new Error('Unable to export profile record');
  for (const row of (userRows ?? []) as Row[]) {
    if (signal?.aborted) throw new Error('Export cancelled');
    yield { type: 'record', schemaVersion: 1, table: 'users', data: row };
  }

  if (signal?.aborted) throw new Error('Export cancelled');
  yield { type: 'complete', schemaVersion: 1, completedAt: new Date().toISOString() };
}

export const __test__ = { PAGE_SIZE, TABLES };
