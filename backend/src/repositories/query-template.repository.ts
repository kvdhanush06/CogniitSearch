import type {
  QueryTemplateCreateInput,
  QueryTemplateUpdateInput,
} from '../controllers/validators/query-template.validator.js';
import type { DatabaseClient } from '../db/client.js';

export interface QueryTemplate {
  id: string;
  user_id: string;
  project_id: string | null;
  name: string;
  query: string;
  search_options: QueryTemplateCreateInput['searchOptions'];
  created_at: string;
  updated_at: string;
}

export type QueryTemplateUpdate = Pick<
  QueryTemplateUpdateInput,
  'name' | 'query' | 'searchOptions'
>;

interface RepositoryError extends Error {
  code?: string;
}

function repositoryError(operation: string, error: unknown): RepositoryError {
  const detail =
    error && typeof error === 'object' && 'message' in error
      ? String(error.message)
      : 'Unknown database error';
  const wrapped = new Error(
    `QueryTemplateRepository.${operation} failed: ${detail}`,
  ) as RepositoryError;
  if (error && typeof error === 'object' && 'code' in error) {
    wrapped.code = String(error.code);
  }
  return wrapped;
}

export class QueryTemplateRepository {
  constructor(private readonly injectedClient?: DatabaseClient) {}

  private async database(): Promise<DatabaseClient> {
    if (this.injectedClient) return this.injectedClient;
    const { supabaseAdmin } = await import('../config/supabase.js');
    return supabaseAdmin;
  }

  async list(userId: string, projectId?: string): Promise<QueryTemplate[]> {
    const client = await this.database();
    let query = client
      .from('research_query_templates')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });
    query = projectId
      ? query.or(`project_id.is.null,project_id.eq.${projectId}`)
      : query.is('project_id', null);
    const { data, error } = await query;
    if (error) throw repositoryError('list', error);
    return (data as QueryTemplate[]) ?? [];
  }

  async get(userId: string, id: string): Promise<QueryTemplate | null> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_query_templates')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw repositoryError('get', error);
    return data as QueryTemplate | null;
  }

  async projectExistsForUser(userId: string, projectId: string): Promise<boolean> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_projects')
      .select('id')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw repositoryError('projectExistsForUser', error);
    return Boolean(data);
  }

  async create(userId: string, input: QueryTemplateCreateInput): Promise<QueryTemplate> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_query_templates')
      .insert({
        user_id: userId,
        project_id: input.projectId ?? null,
        name: input.name,
        query: input.query,
        search_options: input.searchOptions,
      })
      .select('*')
      .single();
    if (error) throw repositoryError('create', error);
    return data as QueryTemplate;
  }

  async update(
    userId: string,
    id: string,
    input: QueryTemplateUpdate,
  ): Promise<QueryTemplate | null> {
    const client = await this.database();
    const update = {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.query !== undefined && { query: input.query }),
      ...(input.searchOptions !== undefined && { search_options: input.searchOptions }),
    };
    const { data, error } = await client
      .from('research_query_templates')
      .update(update)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw repositoryError('update', error);
    return data as QueryTemplate | null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const client = await this.database();
    const { error, count } = await client
      .from('research_query_templates')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw repositoryError('delete', error);
    return (count ?? 0) > 0;
  }
}

export const queryTemplateRepository = new QueryTemplateRepository();
