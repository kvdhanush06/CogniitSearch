export { UserRepository, userRepository } from './user.repository.js';
export type { User, CreateUserData, UpdateUserData } from './user.repository.js';

export { ConversationRepository, conversationRepository } from './conversation.repository.js';
export type {
  Conversation,
  CreateConversationData,
  UpdateConversationData,
  FindByUserIdOptions,
} from './conversation.repository.js';

export { MessageRepository, messageRepository } from './message.repository.js';
export type {
  Message,
  Source,
  CreateMessageData,
  FindByConversationIdOptions,
} from './message.repository.js';

export {
  ResearchProjectRepository,
  researchProjectRepository,
} from './research-project.repository.js';
export type {
  ResearchProject,
  ResearchProjectConversation,
  ResearchProjectNote,
  ResearchProjectReport,
  ResearchProjectReportRecord,
  ResearchProjectReportSource,
  ResearchProjectSource,
} from './research-project.repository.js';

export {
  ResearchProjectFileRepository,
  researchProjectFileRepository,
} from './research-project-file.repository.js';
export type {
  ResearchProjectFile,
  ResearchProjectFileSummary,
} from './research-project-file.repository.js';

export {
  SourceCollectionRepository,
  sourceCollectionRepository,
} from './source-collection.repository.js';
export type {
  CreateSourceCollectionInput,
  CreateSourceCollectionItemInput,
  SavedProjectSourceSnapshot,
  SourceCollection,
  SourceCollectionItem,
  SourceCollectionScope,
  SourceCollectionSourceType,
} from './source-collection.repository.js';
export { QueryTemplateRepository, queryTemplateRepository } from './query-template.repository.js';
export type { QueryTemplate, QueryTemplateUpdate } from './query-template.repository.js';
