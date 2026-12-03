import type { DatabaseClient } from '../db/client.js';

export type SourceCollectionScope = 'user' | 'project' | 'conversation';
export type SourceCollectionSourceType =
  | 'web'
  | 'paper'
  | 'news'
  | 'docs'
  | 'dataset'
  | 'file'
  | 'other';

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
  source_type: SourceCollectionSourceType;
  evidence_excerpt: string | null;
  note: string;
  display_position: number;
  created_at: string;
}

export interface CreateSourceCollectionInput {
  scope: SourceCollectionScope;
  projectId?: string;
  conversationId?: string;
  name: string;
  description?: string;
}

export interface CreateSourceCollectionItemInput {
  title: string;
  url: string;
  canonicalUrl?: string;
  domain?: string;
  sourceType?: SourceCollectionSourceType;
  evidenceExcerpt?: string;
  note?: string;
}

export interface SavedProjectSourceSnapshot {
  id: string;
  url: string;
  canonical_url: string | null;
  title: string;
  domain: string | null;
  source_type: string;
  evidence_excerpt: string | null;
  note: string;
}

export class SourceCollectionRepository {
  constructor(private readonly injectedClient?: DatabaseClient) {}

  private async database(): Promise<DatabaseClient> {
    if (this.injectedClient) return this.injectedClient;
    const { supabaseAdmin } = await import('../config/supabase.js');
    return supabaseAdmin;
  }

  async list(userId: string): Promise<SourceCollection[]> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collections')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`SourceCollectionRepository.list failed: ${error.message}`);
    return (data as SourceCollection[]) ?? [];
  }

  async get(userId: string, id: string): Promise<SourceCollection | null> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collections')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(`SourceCollectionRepository.get failed: ${error.message}`);
    return data as SourceCollection | null;
  }

  async create(userId: string, input: CreateSourceCollectionInput): Promise<SourceCollection> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collections')
      .insert({
        user_id: userId,
        scope: input.scope,
        project_id: input.projectId ?? null,
        conversation_id: input.conversationId ?? null,
        name: input.name,
        description: input.description ?? '',
      })
      .select('*')
      .single();
    if (error) throw new Error(`SourceCollectionRepository.create failed: ${error.message}`);
    return data as SourceCollection;
  }

  async update(
    userId: string,
    id: string,
    input: { name?: string; description?: string },
  ): Promise<SourceCollection | null> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collections')
      .update(input)
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error) throw new Error(`SourceCollectionRepository.update failed: ${error.message}`);
    return data as SourceCollection | null;
  }

  async delete(userId: string, id: string): Promise<boolean> {
    const client = await this.database();
    const { error, count } = await client
      .from('research_source_collections')
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);
    if (error) throw new Error(`SourceCollectionRepository.delete failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async listItems(userId: string, collectionId: string): Promise<SourceCollectionItem[]> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collection_items')
      .select('*')
      .eq('collection_id', collectionId)
      .eq('user_id', userId)
      .order('display_position', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw new Error(`SourceCollectionRepository.listItems failed: ${error.message}`);
    return (data as SourceCollectionItem[]) ?? [];
  }

  async addItem(
    userId: string,
    collectionId: string,
    input: CreateSourceCollectionItemInput,
  ): Promise<SourceCollectionItem> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_source_collection_items')
      .insert({
        collection_id: collectionId,
        user_id: userId,
        title: input.title,
        url: input.url,
        canonical_url: input.canonicalUrl ?? null,
        domain: input.domain ?? null,
        source_type: input.sourceType ?? 'web',
        evidence_excerpt: input.evidenceExcerpt ?? null,
        note: input.note ?? '',
      })
      .select('*')
      .single();
    if (error) throw new Error(`SourceCollectionRepository.addItem failed: ${error.message}`);
    return data as SourceCollectionItem;
  }

  async deleteItem(userId: string, collectionId: string, itemId: string): Promise<boolean> {
    const client = await this.database();
    const { error, count } = await client
      .from('research_source_collection_items')
      .delete({ count: 'exact' })
      .eq('id', itemId)
      .eq('collection_id', collectionId)
      .eq('user_id', userId);
    if (error) throw new Error(`SourceCollectionRepository.deleteItem failed: ${error.message}`);
    return (count ?? 0) > 0;
  }

  async getProjectSource(
    userId: string,
    projectId: string,
    sourceId: string,
  ): Promise<SavedProjectSourceSnapshot | null> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_project_sources')
      .select('id, url, canonical_url, title, domain, source_type, evidence_excerpt, note')
      .eq('id', sourceId)
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error)
      throw new Error(`SourceCollectionRepository.getProjectSource failed: ${error.message}`);
    return data as SavedProjectSourceSnapshot | null;
  }

  async projectExistsForUser(userId: string, projectId: string): Promise<boolean> {
    const client = await this.database();
    const { data, error } = await client
      .from('research_projects')
      .select('id')
      .eq('id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error)
      throw new Error(`SourceCollectionRepository.projectExistsForUser failed: ${error.message}`);
    return data !== null;
  }

  async conversationExistsForUser(userId: string, conversationId: string): Promise<boolean> {
    const client = await this.database();
    const { data, error } = await client
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error)
      throw new Error(
        `SourceCollectionRepository.conversationExistsForUser failed: ${error.message}`,
      );
    return data !== null;
  }
}

export const sourceCollectionRepository = new SourceCollectionRepository();
