import { apiClient } from './client.js';
import type { SourceAttribution } from './chat.api.js';

export interface ConversationListItem {
  id: string;
  user_id: string;
  title: string;
  query: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  created_at: string;
  updated_at: string;
  archived?: boolean;
  pinned?: boolean;
}

export interface ConversationPagination {
  page: number;
  limit: number;
  total: number;
  hasMore: boolean;
}

export interface ConversationListResponse {
  conversations: ConversationListItem[];
  pagination: ConversationPagination;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  sources?: SourceAttribution[] | Array<{ url: string; title: string; snippet?: string }> | null;
  model?: string | null;
  createdAt: string;
}

export interface ConversationDetail {
  id: string;
  title: string;
  query: string;
  status: ConversationListItem['status'];
  createdAt: string;
  updatedAt: string;
  messages: ConversationMessage[];
}

export class ConversationListService {
  async list(
    opts: { limit?: number; offset?: number; includeArchived?: boolean } = {},
  ): Promise<ConversationListResponse> {
    return apiClient.get<ConversationListResponse>('/conversations', {
      limit: opts.limit ?? 20,
      offset: opts.offset ?? 0,
      includeArchived: opts.includeArchived ?? false,
    });
  }

  async search(
    query: string,
    includeArchived = false,
  ): Promise<{ conversations: ConversationListItem[] }> {
    return apiClient.get('/conversations/search', { query, includeArchived });
  }

  async archive(id: string, archived: boolean): Promise<void> {
    await apiClient.post(`/conversations/${id}/${archived ? 'archive' : 'unarchive'}`, {});
  }

  async pin(id: string, pinned: boolean): Promise<void> {
    await apiClient.post(`/conversations/${id}/${pinned ? 'pin' : 'unpin'}`, {});
  }

  async rename(id: string, title: string): Promise<void> {
    await apiClient.patch(`/conversations/${id}`, { title });
  }

  async duplicate(id: string): Promise<{ conversation: ConversationListItem }> {
    return apiClient.post(`/conversations/${id}/duplicate`, {});
  }

  async branch(
    id: string,
    title: string,
    query: string,
  ): Promise<{ conversation: ConversationListItem }> {
    return apiClient.post(`/conversations/${id}/branch`, { title, query });
  }

  async get(id: string): Promise<ConversationDetail> {
    return apiClient.get<ConversationDetail>(`/conversations/${id}`);
  }

  async delete(id: string): Promise<void> {
    return apiClient.delete<void>(`/conversations/${id}`);
  }
}

export const conversationsApi = new ConversationListService();
