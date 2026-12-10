import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { eventBus } from '../events/event-bus.js';

export class DocumentService {
  // 1. List accessible documents (Owned OR Collaborated)
  async getUserDocuments(userId: string) {
    return await prisma.document.findMany({
      where: {
        OR: [
          { ownerId: userId },
          { collaborators: { some: { id: userId } } },
        ],
      },
      select: {
        id: true,
        title: true,
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        owner: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        collaborators: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  // 2. Create document & emit event
  async createDocument(userId: string, title?: string) {
    const documentTitle = title || 'Untitled Document';

    const doc = await prisma.document.create({
      data: {
        title: documentTitle,
        ownerId: userId,
      },
      select: {
        id: true,
        title: true,
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        owner: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    // Fire side effect event: automatically attaches owner as collaborator in event handler
    eventBus.emit('document.created', {
      documentId: doc.id,
      ownerId: userId,
      title: doc.title,
    });

    return doc;
  }

  // 3. Get document metadata with ACL verification
  async getDocumentById(userId: string, documentId: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        owner: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        collaborators: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const isOwner = doc.ownerId === userId;
    const isCollaborator = doc.collaborators.some((c) => c.id === userId);

    if (!isOwner && !isCollaborator) {
      throw new AppError('Access denied to this document', 403, 'FORBIDDEN');
    }

    return doc;
  }

  // 4. Update document title (Owner Only)
  async updateDocument(userId: string, documentId: string, title: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, ownerId: true },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    if (doc.ownerId !== userId) {
      throw new AppError('Only the document owner can rename this document', 403, 'FORBIDDEN');
    }

    return await prisma.document.update({
      where: { id: documentId },
      data: { title },
      select: {
        id: true,
        title: true,
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        owner: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });
  }

  // 5. Delete document (Owner Only) & emit event
  async deleteDocument(userId: string, documentId: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, ownerId: true },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    if (doc.ownerId !== userId) {
      throw new AppError('Only the document owner can delete this document', 403, 'FORBIDDEN');
    }

    await prisma.document.delete({
      where: { id: documentId },
    });

    eventBus.emit('document.deleted', {
      documentId,
      ownerId: userId,
    });

    return { success: true };
  }

  // 6. Add collaborator by email (Owner Only)
  async addCollaborator(ownerId: string, documentId: string, collaboratorEmail: string) {
    // 1. Find the document by `documentId` (`select: { id: true, ownerId: true }`).
    //    - If not found -> throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND')
    //    - If `doc.ownerId !== ownerId` -> throw new AppError('Only the document owner can share this document', 403, 'FORBIDDEN')
    // 2. Find the target user by `collaboratorEmail.toLowerCase()` (`prisma.user.findUnique`).
    //    - If not found -> throw new AppError('No user registered with this email', 404, 'USER_NOT_FOUND')
    // 3. Connect the user to `collaborators` via `prisma.document.update`,
    //    returning the updated `collaborators` (`select: { id, name, email, avatarUrl }`).
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, ownerId: true },
    });
    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }
    if (doc.ownerId !== ownerId) {
      throw new AppError('Only the document owner can share this document', 403, 'FORBIDDEN');
    }
    
    const targetUser = await prisma.user.findUnique({ where: { email: collaboratorEmail.toLowerCase() } });
    if (!targetUser) {
      throw new AppError('No user registered with this email', 404, 'USER_NOT_FOUND');
    }

    await prisma.document.update({
      where: { id: documentId },
      data: {
        collaborators: {
          connect: { id: targetUser.id },
        },
      },
    });

    return await prisma.document.findUnique({
      where: { id: documentId },
      select: {
        collaborators: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });
  }


  // 7. Remove collaborator (Owner Only)
  async removeCollaborator(ownerId: string, documentId: string, collaboratorUserId: string) {
    // 1. Find the document (`select: { id: true, ownerId: true }`), check exists + `doc.ownerId === ownerId`.
    // 2. Prevent removing the owner themselves (`collaboratorUserId === ownerId` -> 400 AppError).
    // 3. Disconnect `collaboratorUserId` from `collaborators` via `prisma.document.update` and return `{ success: true }`.
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, ownerId: true },
    });
    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }
    if (doc.ownerId !== ownerId) {
      throw new AppError('Only the document owner can remove collaborators', 403, 'FORBIDDEN');
    }
    if (collaboratorUserId === ownerId) {
      throw new AppError('Owner cannot be removed as a collaborator', 400, 'BAD_REQUEST');
    }

    await prisma.document.update({
      where: { id: documentId },
      data: {
        collaborators: {
          disconnect: { id: collaboratorUserId },
        },
      },
    });

    return { success: true };
  }

   
}

export const documentService = new DocumentService();
