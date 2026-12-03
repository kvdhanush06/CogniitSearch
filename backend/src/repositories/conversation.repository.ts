import { supabaseAdmin } from '../db/client.js';
import { TABLES } from '../db/client.js';

export interface Conversation {
  id: string;
  user_id: string;
  title: string;
  query: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  created_at: string;
  updated_at: string;
  // Conversation metadata for management features
  archived: boolean;
  pinned: boolean;
  last_accessed_at: string;
  message_count: number;
  context_tokens: number;
}

export type CreateConversationData = Pick<Conversation, 'user_id' | 'title' | 'query'> &
  Partial<Pick<Conversation, 'status' | 'archived' | 'pinned'>>;

export type UpdateConversationData = Partial<
  Pick<Conversation, 'title' | 'query' | 'status' | 'archived' | 'pinned' | 'last_accessed_at'>
>;

export interface FindByUserIdOptions {
  limit?: number;
  offset?: number;
  includeArchived?: boolean;
}

export interface SearchConversationsOptions {
  query: string;
  includeArchived?: boolean;
}

export class ConversationRepository {
  async findById(id: string): Promise<Conversation | null> {
    const { data, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`ConversationRepository.findById failed: ${error.message}`);
    }

    return data as Conversation | null;
  }

  async findByIdForUser(id: string, userId: string): Promise<Conversation | null> {
    const { data, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(`ConversationRepository.findByIdForUser failed: ${error.message}`);
    }

    return data as Conversation | null;
  }

  async findByUserId(userId: string, options: FindByUserIdOptions = {}): Promise<Conversation[]> {
    const { limit = 50, offset = 0, includeArchived = false } = options;

    const query = supabaseAdmin.from(TABLES.CONVERSATIONS).select('*').eq('user_id', userId);

    // Filter out archived conversations unless explicitly requested
    if (!includeArchived) {
      query.eq('archived', false);
    }

    const { data, error } = await query
      .order('updated_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      throw new Error(`ConversationRepository.findByUserId failed: ${error.message}`);
    }

    return (data as Conversation[]) ?? [];
  }

  async create(data: CreateConversationData): Promise<Conversation> {
    const { data: created, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .insert({
        ...data,
        archived: false,
        pinned: false,
        last_accessed_at: new Date().toISOString(),
        message_count: 0,
        context_tokens: 0,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.create failed: ${error.message}`);
    }

    return created as Conversation;
  }

  async update(id: string, data: UpdateConversationData): Promise<Conversation | null> {
    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update(data)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) {
      throw new Error(`ConversationRepository.update failed: ${error.message}`);
    }

    return updated as Conversation | null;
  }

  async delete(id: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .delete({ count: 'exact' })
      .eq('id', id);

    if (error) {
      throw new Error(`ConversationRepository.delete failed: ${error.message}`);
    }

    return (count ?? 0) > 0;
  }

  async deleteForUser(id: string, userId: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .delete({ count: 'exact' })
      .eq('id', id)
      .eq('user_id', userId);

    if (error) {
      throw new Error(`ConversationRepository.deleteForUser failed: ${error.message}`);
    }

    return (count ?? 0) > 0;
  }

  async countByUserId(userId: string): Promise<number> {
    const { count, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);

    if (error) {
      throw new Error(`ConversationRepository.countByUserId failed: ${error.message}`);
    }

    return count ?? 0;
  }

  async countVisibleByUserId(userId: string, includeArchived = false): Promise<number> {
    let query = supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId);
    if (!includeArchived) query = query.eq('archived', false);
    const { count, error } = await query;
    if (error)
      throw new Error(`ConversationRepository.countVisibleByUserId failed: ${error.message}`);
    return count ?? 0;
  }

  // New methods for conversation management

  async archive(id: string, userId: string): Promise<Conversation | null> {
    // First verify ownership
    const conversation = await this.findByIdForUser(id, userId);
    if (!conversation) {
      return null;
    }

    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update({ archived: true, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.archive failed: ${error.message}`);
    }

    return updated as Conversation;
  }

  async unarchive(id: string, userId: string): Promise<Conversation | null> {
    // First verify ownership
    const conversation = await this.findByIdForUser(id, userId);
    if (!conversation) {
      return null;
    }

    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update({ archived: false, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.unarchive failed: ${error.message}`);
    }

    return updated as Conversation;
  }

  async pin(id: string, userId: string): Promise<Conversation | null> {
    // First verify ownership
    const conversation = await this.findByIdForUser(id, userId);
    if (!conversation) {
      return null;
    }

    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update({ pinned: true, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.pin failed: ${error.message}`);
    }

    return updated as Conversation;
  }

  async unpin(id: string, userId: string): Promise<Conversation | null> {
    // First verify ownership
    const conversation = await this.findByIdForUser(id, userId);
    if (!conversation) {
      return null;
    }

    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update({ pinned: false, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.unpin failed: ${error.message}`);
    }

    return updated as Conversation;
  }

  async rename(id: string, userId: string, newTitle: string): Promise<Conversation | null> {
    // First verify ownership
    const conversation = await this.findByIdForUser(id, userId);
    if (!conversation) {
      return null;
    }

    const { data: updated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .update({ title: newTitle, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.rename failed: ${error.message}`);
    }

    return updated as Conversation;
  }

  async searchConversations(
    userId: string,
    options: SearchConversationsOptions,
  ): Promise<Conversation[]> {
    const { query, includeArchived = false } = options;

    const supabaseQuery = supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('*')
      .eq('user_id', userId);

    // Filter out archived conversations unless explicitly requested
    if (!includeArchived) {
      supabaseQuery.eq('archived', false);
    }

    const escaped = query.replace(/[\\%_]/g, (character) => `\\${character}`);
    const [titles, queries] = await Promise.all([
      supabaseQuery
        .ilike('title', `%${escaped}%`)
        .order('updated_at', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from(TABLES.CONVERSATIONS)
        .select('*')
        .eq('user_id', userId)
        .ilike('query', `%${escaped}%`)
        .order('updated_at', { ascending: false })
        .limit(100),
    ]);
    if (titles.error || queries.error) {
      throw new Error(
        `ConversationRepository.searchConversations failed: ${titles.error?.message ?? queries.error?.message}`,
      );
    }

    const unique = new Map<string, Conversation>();
    for (const conversation of [
      ...(titles.data ?? []),
      ...(queries.data ?? []),
    ] as Conversation[]) {
      if (includeArchived || !conversation.archived) unique.set(conversation.id, conversation);
    }
    return [...unique.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async branchConversation(
    id: string,
    userId: string,
    newTitle: string,
    newQuery: string,
  ): Promise<Conversation | null> {
    // First verify ownership
    const original = await this.findByIdForUser(id, userId);
    if (!original) {
      return null;
    }

    // Create a new conversation with the same structure but different title/query
    const { data: branched, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .insert({
        user_id: userId,
        title: newTitle,
        query: newQuery,
        status: original.status,
        archived: false,
        pinned: false,
        last_accessed_at: new Date().toISOString(),
        message_count: 0,
        context_tokens: 0,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.branchConversation failed: ${error.message}`);
    }

    return branched as Conversation | null;
  }

  async duplicateConversation(
    id: string,
    userId: string,
    newTitle: string,
  ): Promise<Conversation | null> {
    // First verify ownership
    const original = await this.findByIdForUser(id, userId);
    if (!original) {
      return null;
    }

    // Create a new conversation with the same query but new title
    const { data: duplicated, error } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .insert({
        user_id: userId,
        title: newTitle,
        query: original.query,
        status: original.status,
        archived: false,
        pinned: false,
        last_accessed_at: new Date().toISOString(),
        message_count: 0,
        context_tokens: 0,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`ConversationRepository.duplicateConversation failed: ${error.message}`);
    }

    return duplicated as Conversation | null;
  }

  async getConversationStats(userId: string): Promise<{
    totalConversations: number;
    activeConversations: number;
    archivedConversations: number;
    pinnedConversations: number;
    totalMessages: number;
  }> {
    const { data, error } = await supabaseAdmin.rpc('get_user_conversation_stats', {
      p_user_id: userId,
    });
    if (error)
      throw new Error(`ConversationRepository.getConversationStats failed: ${error.message}`);
    const stats = Array.isArray(data) ? data[0] : data;
    return {
      totalConversations: Number(stats?.total_conversations ?? 0),
      activeConversations: Number(stats?.active_conversations ?? 0),
      archivedConversations: Number(stats?.archived_conversations ?? 0),
      pinnedConversations: Number(stats?.pinned_conversations ?? 0),
      totalMessages: Number(stats?.total_messages ?? 0),
    };
  }
}

export const conversationRepository = new ConversationRepository();
