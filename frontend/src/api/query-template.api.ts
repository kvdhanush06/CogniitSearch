import { apiClient, type ApiClient } from './client.js';
import type { SearchOptions } from './types.js';

export interface QueryTemplate {
  id: string;
  user_id: string;
  project_id: string | null;
  name: string;
  query: string;
  search_options: SearchOptions;
  created_at: string;
  updated_at: string;
}

export interface QueryTemplateInput {
  name: string;
  query: string;
  projectId?: string;
  searchOptions: SearchOptions;
}

export type QueryTemplateUpdate = Partial<
  Pick<QueryTemplateInput, 'name' | 'query' | 'searchOptions'>
>;

export class QueryTemplateApi {
  constructor(
    private readonly client: Pick<ApiClient, 'get' | 'post' | 'patch' | 'delete'> = apiClient,
  ) {}

  list(projectId?: string): Promise<{ templates: QueryTemplate[] }> {
    return this.client.get('/query-templates', projectId ? { projectId } : undefined);
  }

  create(input: QueryTemplateInput): Promise<{ template: QueryTemplate }> {
    return this.client.post('/query-templates', input);
  }

  update(id: string, input: QueryTemplateUpdate): Promise<{ template: QueryTemplate }> {
    return this.client.patch(`/query-templates/${id}`, input);
  }

  delete(id: string): Promise<void> {
    return this.client.delete(`/query-templates/${id}`);
  }
}

export const queryTemplateApi = new QueryTemplateApi();
