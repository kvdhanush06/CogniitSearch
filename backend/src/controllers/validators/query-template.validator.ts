import { z } from 'zod';
import { searchOptionsSchema, strictObject } from './search.validator.js';

const templateFields = {
  name: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(500),
  searchOptions: searchOptionsSchema,
};

export const queryTemplateCreateSchema = strictObject({
  ...templateFields,
  projectId: z.string().uuid().optional(),
});

export const queryTemplateUpdateSchema = strictObject({
  name: templateFields.name.optional(),
  query: templateFields.query.optional(),
  searchOptions: searchOptionsSchema.optional(),
}).refine((input) => Object.keys(input).length > 0, 'At least one editable field is required');

export const queryTemplateIdParamsSchema = strictObject({
  id: z.string().uuid('Invalid query template ID format'),
});

export const queryTemplateListQuerySchema = strictObject({
  projectId: z.string().uuid().optional(),
});

export type QueryTemplateCreateInput = z.infer<typeof queryTemplateCreateSchema>;
export type QueryTemplateUpdateInput = z.infer<typeof queryTemplateUpdateSchema>;
