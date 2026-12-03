import { z } from 'zod';

export const projectFileParamsSchema = z
  .object({
    id: z.string().uuid(),
    fileId: z.string().uuid(),
  })
  .strict();

export const projectFileAskSchema = z
  .object({
    fileIds: z.array(z.string().uuid()).min(1).max(10),
    question: z.string().trim().min(1).max(500),
  })
  .strict()
  .refine((input) => new Set(input.fileIds).size === input.fileIds.length, {
    message: 'Choose each file only once.',
    path: ['fileIds'],
  });
