import { supabaseAdmin } from '../db/client.js';
import { TABLES } from '../db/client.js';

export interface Source {
  url: string;
  canonicalUrl?: string;
  retrievedAt?: string;
  title: string;
  snippet: string;
  domain?: string;
  relevanceScore?: number;
  citationCount?: number;
  claims?: string[];
  sourceType?: string;
  sourceKind?: string;
  qualityScore?: number;
  evidence?: string;
  evidenceStartOffset?: number | null;
  evidenceEndOffset?: number | null;
  sourceContentHash?: string;
  sourceContentLength?: number;
  extractorVersion?: string;
  claimEvidence?: Array<{
    claim: string;
    evidence: string;
    startOffset: number;
    endOffset: number;
  }>;
  publishedDate?: string;
  'why this source?'?: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: Source[] | null;
  model: string | null;
  tokens_used: number | null;
  created_at: string;
}

export type CreateMessageData = Pick<Message, 'conversation_id' | 'role' | 'content'> &
  Partial<Pick<Message, 'sources' | 'model' | 'tokens_used'>>;

export interface FindByConversationIdOptions {
  limit?: number;
  offset?: number;
}

export class MessageRepository {
  async findById(id: string): Promise<Message | null> {
    const { data, error } = await supabaseAdmin
      .from(TABLES.MESSAGES)
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`MessageRepository.findById failed: ${error.message}`);
    }

    return data as Message | null;
  }

  async findByConversationId(
    conversationId: string,
    options: FindByConversationIdOptions = {},
  ): Promise<Message[]> {
    const { limit = 100, offset = 0 } = options;

    const { data, error } = await supabaseAdmin
      .from(TABLES.MESSAGES)
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .range(offset, offset + limit - 1);

    if (error) {
      throw new Error(`MessageRepository.findByConversationId failed: ${error.message}`);
    }

    return (data as Message[]) ?? [];
  }

  async create(data: CreateMessageData): Promise<Message> {
    const { data: created, error } = await supabaseAdmin
      .from(TABLES.MESSAGES)
      .insert(data)
      .select('*')
      .single();

    if (error) {
      throw new Error(`MessageRepository.create failed: ${error.message}`);
    }

    return created as Message;
  }

  async createForUser(
    userId: string,
    data: CreateMessageData,
    signal?: AbortSignal,
    ensureWithinDeadline?: () => void,
  ): Promise<Message> {
    signal?.throwIfAborted();
    const { data: conversation, error: conversationError } = await supabaseAdmin
      .from(TABLES.CONVERSATIONS)
      .select('id')
      .eq('id', data.conversation_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (conversationError) {
      throw new Error(
        `MessageRepository.createForUser ownership check failed: ${conversationError.message}`,
      );
    }
    if (!conversation) {
      throw new Error('Conversation not found for authenticated user');
    }

    signal?.throwIfAborted();
    ensureWithinDeadline?.();
    return this.create(data);
  }

  async delete(id: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from(TABLES.MESSAGES)
      .delete({ count: 'exact' })
      .eq('id', id);

    if (error) {
      throw new Error(`MessageRepository.delete failed: ${error.message}`);
    }

    return (count ?? 0) > 0;
  }

  async deleteByConversationId(conversationId: string): Promise<boolean> {
    const { error, count } = await supabaseAdmin
      .from(TABLES.MESSAGES)
      .delete({ count: 'exact' })
      .eq('conversation_id', conversationId);

    if (error) {
      throw new Error(`MessageRepository.deleteByConversationId failed: ${error.message}`);
    }

    return (count ?? 0) > 0;
  }
}

export const messageRepository = new MessageRepository();
