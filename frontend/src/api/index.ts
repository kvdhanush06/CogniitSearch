// API Client
export { apiClient, ApiClient } from './client.js';
export type { ApiResponse, ApiError } from './client.js';

// API Services
export { searchApi, SearchApiService } from './search.api.js';
export { chatApi, ChatApiService } from './chat.api.js';
export { conversationApi, ConversationApiService } from './conversation.api.js';
export { conversationsApi, ConversationListService } from './conversations.api.js';
export { researchProjectApi, ResearchProjectApi } from './research-project.api.js';
export { sourceCollectionApi, SourceCollectionApi } from './source-collection.api.js';
export { queryTemplateApi, QueryTemplateApi } from './query-template.api.js';
export type {
  QueryTemplate,
  QueryTemplateInput,
  QueryTemplateUpdate,
} from './query-template.api.js';
export type {
  SourceCollection,
  SourceCollectionItem,
  SourceCollectionInput,
  SourceCollectionItemInput,
  SourceCollectionScope,
  CollectionSourceType,
} from './source-collection.api.js';
export type {
  ResearchProject,
  ResearchProjectDetail,
  ProjectNote,
  ProjectFinding,
  ProjectSource,
  ProjectConversation,
  ProjectReport,
  ProjectFile,
  ProjectFileAnswer,
} from './research-project.api.js';

// Types
export type {
  SearchRequest,
  SearchResult,
  SearchContext,
  SearchResponse,
  SearchMode,
  SearchSourceType,
  SearchOptions,
} from './types.js';

export type {
  ChatRequest,
  ChatResponse,
  Citation,
  CitationAnalysis,
  SourceAttribution,
  StreamChunk,
  PipelineStage,
} from './chat.api.js';

export type { Message, Conversation } from './conversation.api.js';
export type {
  ConversationListItem,
  ConversationListResponse,
  ConversationPagination,
  ConversationDetail,
  ConversationMessage,
} from './conversations.api.js';
