import { z } from 'zod';

export const strictObject = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();

export const searchRequestSchema = strictObject({
  query: z.string().trim().min(1, 'Query is required').max(500, 'Query too long'),
  maxResults: z.number().int().min(1).max(50).optional(),
  /** Date range filters (ISO date strings) */
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional(),
  /** Domain filtering (e.g., 'github.com', 'arxiv.org') */
  domain: z.string().trim().max(100).optional(),
  /** Source type filter (article, paper, news, blog, etc.) */
  sourceType: z.string().trim().max(50).optional(),
  /** Language filter (ISO 639-1 code, e.g., 'en', 'fr', 'de') */
  language: z.string().trim().max(10).optional(),
  /** Content type filter (web, pdf, article, paper, news, etc.) */
  contentType: z.string().trim().max(50).optional(),
  /** Country/region filter (ISO 3166-1 alpha-2, e.g., 'US', 'GB', 'DE') */
  country: z.string().trim().max(10).optional(),
  /** Standard safe search and crawl options */
  safeSearch: z.boolean().optional(),
  freshness: z.enum(['day', 'week', 'month', 'none']).optional(),
  enableCrawl: z.boolean().optional(),
  enableRanking: z.boolean().optional(),
});

export type SearchRequest = z.infer<typeof searchRequestSchema>;

export const chatMessageSchema = strictObject({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string().trim().min(1).max(8000),
});

export const chatRequestSchema = strictObject({
  query: z.string().trim().min(1, 'Query is required').max(500, 'Query too long'),
  conversationId: z.string().uuid().optional(),
  model: z.string().trim().min(1).max(100).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(100).max(8192).optional(),
  stream: z.boolean().optional(),
  messages: z.array(chatMessageSchema).max(24).optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export const conversationParamsSchema = strictObject({
  id: z.string().uuid('Invalid conversation ID format'),
});

export type ConversationParams = z.infer<typeof conversationParamsSchema>;

export const reattachStreamParamsSchema = strictObject({
  id: z.string().uuid('Invalid conversation ID format'),
  messageId: z.string().uuid('Invalid message ID format'),
});

export type ReattachStreamParams = z.infer<typeof reattachStreamParamsSchema>;

export const paginationQuerySchema = strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  includeArchived: z.coerce.boolean().default(false),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const conversationCreateSchema = strictObject({
  title: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(500),
});

export const conversationRenameSchema = strictObject({
  title: z.string().trim().min(1).max(120),
});

export const conversationSearchSchema = strictObject({
  query: z.string().trim().min(1).max(200),
  includeArchived: z.coerce.boolean().default(false),
});

export const conversationBranchSchema = strictObject({
  title: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(500),
});

export const conversationDuplicateSchema = strictObject({
  title: z.string().trim().min(1).max(120).optional(),
}).default({});

export const errorResponseSchema = strictObject({
  success: z.literal(false),
  error: strictObject({
    message: z.string(),
    code: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
