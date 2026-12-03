import { z } from 'zod';
import { strictObject } from './search.validator.js';

const collectionId = z.string().uuid('Invalid source collection ID format');
const sourceUrl = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return (
        ['http:', 'https:'].includes(parsed.protocol) &&
        parsed.username.length === 0 &&
        parsed.password.length === 0
      );
    } catch {
      return false;
    }
  }, 'Source URL must be credential-free HTTP(S)');

export const sourceCollectionCreateSchema = strictObject({
  scope: z.enum(['user', 'project', 'conversation']),
  projectId: z.string().uuid('Invalid project ID format').optional(),
  conversationId: z.string().uuid('Invalid conversation ID format').optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(''),
}).superRefine((collection, context) => {
  const hasProject = collection.projectId !== undefined;
  const hasConversation = collection.conversationId !== undefined;
  const validScope =
    (collection.scope === 'user' && !hasProject && !hasConversation) ||
    (collection.scope === 'project' && hasProject && !hasConversation) ||
    (collection.scope === 'conversation' && !hasProject && hasConversation);

  if (!validScope) {
    context.addIssue({
      code: 'custom',
      message: 'Resource IDs must match the selected collection scope',
      path: ['scope'],
    });
  }
});

export const sourceCollectionUpdateSchema = strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
}).refine((input) => input.name !== undefined || input.description !== undefined, {
  message: 'At least one collection field must be provided',
});

export const sourceCollectionItemCreateSchema = strictObject({
  title: z.string().trim().min(1).max(300),
  url: sourceUrl,
  canonicalUrl: sourceUrl.optional(),
  domain: z.string().trim().max(253).optional(),
  sourceType: z.enum(['web', 'paper', 'news', 'docs', 'dataset', 'file', 'other']).default('web'),
  evidenceExcerpt: z.string().max(12000).optional(),
  note: z.string().max(4000).default(''),
});

export const sourceCollectionProjectSourceImportSchema = strictObject({
  projectId: z.string().uuid('Invalid project ID format'),
  sourceId: z.string().uuid('Invalid project source ID format'),
});

export const sourceCollectionParamsSchema = strictObject({ id: collectionId });

export const sourceCollectionItemParamsSchema = strictObject({
  id: collectionId,
  itemId: z.string().uuid('Invalid source collection item ID format'),
});
