import { apiClient, type ApiClient } from './client.js';

export type SourceCollectionScope = 'user' | 'project' | 'conversation';
export type CollectionSourceType = 'web' | 'paper' | 'news' | 'docs' | 'dataset' | 'file' | 'other';

export interface SourceCollection {
  id: string;
  user_id: string;
  scope: SourceCollectionScope;
  project_id: string | null;
  conversation_id: string | null;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export interface SourceCollectionItem {
  id: string;
  collection_id: string;
  user_id: string;
  title: string;
  url: string;
  canonical_url: string | null;
  domain: string | null;
  source_type: CollectionSourceType;
  excerpt: string | null;
  note: string;
  position: number;
  created_at: string;
}

export interface SourceCollectionInput {
  scope: SourceCollectionScope;
  projectId?: string;
  conversationId?: string;
  name: string;
  description?: string;
}

export interface SourceCollectionItemInput {
  title: string;
  url: string;
  canonicalUrl?: string;
  domain?: string;
  sourceType: CollectionSourceType;
  excerpt?: string;
  note?: string;
}

export class SourceCollectionApi {
  private readonly client: Pick<ApiClient, 'get' | 'post' | 'patch' | 'delete'>;

  constructor(client: Pick<ApiClient, 'get' | 'post' | 'patch' | 'delete'> = apiClient) {
    this.client = client;
  }

  list(): Promise<{ collections: SourceCollection[] }> {
    return this.client.get('/collections');
  }

  create(input: SourceCollectionInput): Promise<{ collection: SourceCollection }> {
    return this.client.post('/collections', input);
  }

  get(id: string): Promise<{ collection: SourceCollection }> {
    return this.client.get(`/collections/${id}`);
  }

  update(
    id: string,
    input: { name?: string; description?: string },
  ): Promise<{ collection: SourceCollection }> {
    return this.client.patch(`/collections/${id}`, input);
  }

  delete(id: string): Promise<void> {
    return this.client.delete(`/collections/${id}`);
  }

  listItems(id: string): Promise<{ items: SourceCollectionItem[] }> {
    return this.client.get(`/collections/${id}/items`);
  }

  addItem(id: string, input: SourceCollectionItemInput): Promise<{ item: SourceCollectionItem }> {
    return this.client.post(`/collections/${id}/items`, input);
  }

  importProjectSource(
    id: string,
    projectId: string,
    sourceId: string,
  ): Promise<{ item: SourceCollectionItem }> {
    return this.client.post(`/collections/${id}/items/project-source`, { projectId, sourceId });
  }

  deleteItem(id: string, itemId: string): Promise<void> {
    return this.client.delete(`/collections/${id}/items/${itemId}`);
  }
}

export const sourceCollectionApi = new SourceCollectionApi();
