import { z } from 'zod';

export const strictObject = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();

const isoDate = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Use a valid ISO date (YYYY-MM-DD)');

const searchOptionsShape = {
  mode: z
    .enum(['quick', 'deep', 'technical', 'academic', 'news', 'developer', 'compare'])
    .optional(),
  maxResults: z.number().int().min(1).max(50).optional(),
  dateFrom: isoDate.optional(),
  dateTo: isoDate.optional(),
  domain: z
    .string()
    .trim()
    .max(253)
    .regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i)
    .optional(),
  sourceType: z.enum(['paper', 'news', 'docs', 'web']).optional(),
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2}(?:-[A-Za-z0-9]{2,8})?$/i)
    .optional(),
  contentType: z.enum(['web', 'pdf']).optional(),
  country: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/i)
    .optional(),
  region: z.string().trim().max(80).optional(),
  freshness: z.enum(['day', 'week', 'month', 'none']).optional(),
  enableCrawl: z.boolean().optional(),
  enableRanking: z.boolean().optional(),
};

const hasValidDateRange = (value: { dateFrom?: string; dateTo?: string }): boolean =>
  !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo;
const dateRangeError = {
  message: 'dateFrom must be earlier than or equal to dateTo',
  path: ['dateTo'],
};

const booleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

export const searchOptionsSchema = strictObject(searchOptionsShape).refine(
  hasValidDateRange,
  dateRangeError,
);

export const searchRequestSchema = strictObject({
  query: z.string().trim().min(1, 'Query is required').max(500, 'Query too long'),
  ...searchOptionsShape,
}).refine(hasValidDateRange, dateRangeError);

export type SearchRequest = z.infer<typeof searchRequestSchema>;

export const chatMessageSchema = strictObject({
  role: z.enum(['system', 'user', 'assistant']),
  content: z.string().trim().min(1).max(8000),
});

export const chatRequestSchema = strictObject({
  query: z.string().trim().min(1, 'Query is required').max(500, 'Query too long'),
  ...searchOptionsShape,
  requestId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  model: z.string().trim().min(1).max(100).optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(100).max(8192).optional(),
  stream: z.boolean().optional(),
  messages: z.array(chatMessageSchema).max(24).optional(),
}).refine(hasValidDateRange, dateRangeError);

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
  includeArchived: booleanQuery.default(false),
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
  includeArchived: booleanQuery.default(false),
});

export const conversationBranchSchema = strictObject({
  title: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(500),
});

export const conversationDuplicateSchema = strictObject({
  title: z.string().trim().min(1).max(120).optional(),
}).default({});

export const projectParamsSchema = strictObject({
  id: z.string().uuid('Invalid project ID format'),
});
export const projectCreateSchema = strictObject({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(4000).default(''),
});
export const projectUpdateSchema = strictObject({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(4000).optional(),
  archived: z.boolean().optional(),
});
export const projectSearchSchema = strictObject({
  query: z.string().trim().min(1).max(200),
  includeArchived: booleanQuery.default(false),
});
export const projectNoteCreateSchema = strictObject({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(20000).default(''),
});
export const projectFindingCreateSchema = strictObject({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(20000).default(''),
  status: z.enum(['draft', 'supported', 'needs_review']).default('draft'),
  sources: z
    .array(
      strictObject({
        sourceId: z.string().uuid(),
        evidenceExcerpt: z.string().max(12000).optional(),
      }),
    )
    .max(50)
    .default([]),
}).superRefine((finding, context) => {
  if (finding.status === 'supported' && finding.sources.length === 0) {
    context.addIssue({
      code: 'custom',
      message: 'A supported finding must link at least one saved project source',
      path: ['sources'],
    });
  }
});
export const projectFindingUpdateSchema = strictObject({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().max(20000).optional(),
  status: z.enum(['draft', 'supported', 'needs_review']).optional(),
});
export const projectFindingParamsSchema = projectParamsSchema.extend({
  findingId: z.string().uuid('Invalid project finding ID format'),
});
export const projectSourceCreateSchema = strictObject({
  url: z
    .string()
    .url()
    .max(4096)
    .refine((value) => {
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
      } catch {
        return false;
      }
    }),
  canonicalUrl: z
    .string()
    .url()
    .max(4096)
    .refine((value) => {
      try {
        return ['http:', 'https:'].includes(new URL(value).protocol);
      } catch {
        return false;
      }
    })
    .optional(),
  title: z.string().trim().min(1).max(1000),
  domain: z.string().max(253).optional(),
  sourceType: z.enum(['web', 'paper', 'news', 'docs', 'file']).default('web'),
  evidenceExcerpt: z.string().max(12000).optional(),
  note: z.string().max(4000).default(''),
});
export const projectConversationCreateSchema = strictObject({
  conversationId: z.string().uuid('Invalid conversation ID format'),
});
export const projectReportCreateSchema = strictObject({
  title: z.string().trim().min(1).max(200),
  query: z.string().trim().min(1).max(1000),
});

export const errorResponseSchema = strictObject({
  success: z.literal(false),
  error: strictObject({
    message: z.string(),
    code: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
