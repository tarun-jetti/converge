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

export const addCollaboratorSchema = z.object({
  email: z.string().trim().email({ message: 'Valid collaborator email is required' }),
});

export const collaboratorParamSchema = z.object({
  id: z.string().uuid({ message: 'Invalid document UUID format' }),
  userId: z.string().uuid({ message: 'Invalid user UUID format' }),
});

export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
export type DocumentIdParam = z.infer<typeof documentIdParamSchema>;
export type AddCollaboratorInput = z.infer<typeof addCollaboratorSchema>;
export type CollaboratorParam = z.infer<typeof collaboratorParamSchema>;
