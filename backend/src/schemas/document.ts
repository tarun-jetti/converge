import { z } from 'zod';

export const createDocumentSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { message: 'Title cannot be empty' })
    .max(120, { message: 'Title cannot exceed 120 characters' })
    .optional(),
});

export const updateDocumentSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, { message: 'Title cannot be empty' })
    .max(120, { message: 'Title cannot exceed 120 characters' }),
});

export const documentIdParamSchema = z.object({
  id: z.string().uuid({ message: 'Invalid document UUID format' }),
});

export const addCollaboratorSchema = z
  .object({
    identifier: z
      .string()
      .trim()
      .min(3, { message: 'Valid collaborator email or phone number is required' })
      .max(120)
      .optional(),
    email: z
      .string()
      .trim()
      .min(3, { message: 'Valid collaborator email or phone number is required' })
      .max(120)
      .optional(),
  })
  .refine((data) => Boolean(data.identifier || data.email), {
    message: 'Collaborator email or phone number is required',
    path: ['identifier'],
  });

export const collaboratorParamSchema = z.object({
  id: z.string().uuid({ message: 'Invalid document UUID format' }),
  userId: z.string().uuid({ message: 'Invalid user UUID format' }),
});

export const requestIdParamSchema = z.object({
  requestId: z.string().uuid({ message: 'Invalid request UUID format' }),
});

export const respondCollabRequestSchema = z.object({
  action: z.enum(['accept', 'reject']),
});

export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
export type DocumentIdParam = z.infer<typeof documentIdParamSchema>;
export type AddCollaboratorInput = z.infer<typeof addCollaboratorSchema>;
export type CollaboratorParam = z.infer<typeof collaboratorParamSchema>;
export type RespondCollabRequestInput = z.infer<typeof respondCollabRequestSchema>;
