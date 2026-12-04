import { apiClient } from './client.js';
import type { SearchOptions } from './types.js';

// Chat-related types
export interface ChatRequest extends SearchOptions {
  query: string;
  /** Stable across retries of this logical streaming request. */
  requestId?: string;
  conversationId?: string;
  model?: string;
  temperature?: number;
  maxTokens?: number;
  stream?: boolean;
  messages?: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string;
  }>;
}

export interface Citation {
  marker: string;
  sourceIndex: number;
  sourceUrl: string;
  sourceTitle: string;
  claims: string[];
}

export interface CitationAnalysis {
  citations: Citation[];
  uncitedClaims: string[];
  invalidCitations: string[];
  totalCitations: number;
  uniqueSources: number;
  citationDensity: number;
}

export interface SourceAttribution {
  url: string;
  canonicalUrl?: string;
  retrievedAt?: string;
  title: string;
  domain?: string;
  relevanceScore: number;
  citationCount: number;
  claims: string[];
  sourceType?: string;
  sourceKind?: 'paper' | 'news' | 'docs' | 'web';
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

export interface ChatResponse {
  query: string;
  answer: string;
  citations: CitationAnalysis;
  sources: SourceAttribution[];
  followUps?: string[];
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  searchMetadata: {
    totalResults: number;
    searchDuration: number;
    rankingDuration: number;
    crawlDuration: number;
    contextBuildDuration: number;
    totalDuration: number;
    config: Record<string, unknown>;
  };
  answerMetadata: {
    generateDuration: number;
    citationDuration: number;
    totalDuration: number;
    streamed: boolean;
  };
}

/**
 * Stream chunk types — extended for the new async pipeline.
 *
 *   content    — a piece of the assistant's answer (text delta)
 *   progress   — a pipeline stage transition with a user-facing message
 *   follow_ups — three suggested follow-up questions (sent near the end)
 *   done       — terminal chunk with citations, sources, follow-ups, timing
 *   error      — terminal chunk; the stream is unrecoverable
 */
export type PipelineStage = 'search' | 'rank' | 'crawl' | 'context' | 'answer' | 'citation';

export interface StreamChunkContent {
  type: 'content';
  content: string;
}

export interface StreamChunkProgress {
  type: 'progress';
  stage: PipelineStage;
  message: string;
  count?: number;
  ratio?: number;
}

export interface StreamChunkFollowUps {
  type: 'follow_ups';
  questions: string[];
}

export interface StreamChunkDone {
  type: 'done';
  content: string;
}

export interface StreamChunkError {
  type: 'error';
  error: string;
}

/** First chunk on every stream — carries the conversation row id (and
 *  the freshly-persisted user message id) so the SPA can thread
 *  follow-up queries into the same conversation and scope the
 *  reattach endpoint + the chat session store entry. */
export interface StreamChunkConversation {
  type: 'conversation';
  conversationId: string;
  messageId?: string;
}

export type StreamChunk =
  | StreamChunkContent
  | StreamChunkProgress
  | StreamChunkFollowUps
  | StreamChunkDone
  | StreamChunkError
  | StreamChunkConversation;

export class ChatApiService {
  /**
   * Send chat message (non-streaming)
   */
  async chat(request: ChatRequest): Promise<ChatResponse> {
    return apiClient.post<ChatResponse>('/chat', { ...request, stream: false });
  }

  /**
   * Send chat message with streaming
   */
  async *chatStream(
    request: ChatRequest,
    signal?: AbortSignal,
  ): AsyncIterableIterator<StreamChunk> {
    for await (const data of apiClient.stream('/chat', { ...request, stream: true }, { signal })) {
      try {
        const parsed: unknown = JSON.parse(data);
        if (isStreamChunk(parsed)) yield parsed;
      } catch (error) {
        console.error('Failed to parse stream chunk:', error);
      }
    }
  }
}

function isStreamChunk(value: unknown): value is StreamChunk {
  if (typeof value !== 'object' || value === null || !('type' in value)) return false;
  const chunk = value as Record<string, unknown>;
  switch (chunk.type) {
    case 'content':
    case 'done':
      return typeof chunk.content === 'string';
    case 'progress':
      return typeof chunk.stage === 'string' && typeof chunk.message === 'string';
    case 'follow_ups':
      return (
        Array.isArray(chunk.questions) && chunk.questions.every((item) => typeof item === 'string')
      );
    case 'error':
      return typeof chunk.error === 'string';
    case 'conversation':
      return typeof chunk.conversationId === 'string';
    default:
      return false;
  }
}

export const chatApi = new ChatApiService();
