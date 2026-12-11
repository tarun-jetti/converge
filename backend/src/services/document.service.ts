import { prisma } from '../lib/prisma.js';
import { AppError } from '../lib/errors.js';
import { eventBus } from '../events/event-bus.js';
import { normalizeIdentifier } from '../lib/identifier.js';

const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  avatarColor: true,
} as const;

const REQUEST_INCLUDE = {
  document: {
    select: {
      id: true,
      title: true,
      ownerId: true,
      owner: { select: USER_PUBLIC_SELECT },
    },
  },
  user: { select: USER_PUBLIC_SELECT },
  requestedBy: { select: USER_PUBLIC_SELECT },
} as const;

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
        owner: { select: USER_PUBLIC_SELECT },
        collaborators: { select: USER_PUBLIC_SELECT },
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
        owner: { select: USER_PUBLIC_SELECT },
      },
    });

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
        owner: { select: USER_PUBLIC_SELECT },
        collaborators: { select: USER_PUBLIC_SELECT },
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

  // 3b. Check access status when entering via room/group link
  async getAccessStatus(userId: string, documentId: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        ownerId: true,
        createdAt: true,
        updatedAt: true,
        owner: { select: USER_PUBLIC_SELECT },
        collaborators: { select: USER_PUBLIC_SELECT },
      },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const isOwner = doc.ownerId === userId;
    const isCollaborator = doc.collaborators.some((c) => c.id === userId);

    if (isOwner || isCollaborator) {
      let pendingRequests: Awaited<ReturnType<typeof prisma.collaborationRequest.findMany>> = [];
      if (isOwner) {
        pendingRequests = await prisma.collaborationRequest.findMany({
          where: { documentId, status: 'PENDING' },
          include: REQUEST_INCLUDE,
          orderBy: { createdAt: 'desc' },
        });
      }
      return {
        hasAccess: true,
        role: isOwner ? ('owner' as const) : ('editor' as const),
        document: doc,
        pendingRequests,
      };
    }

    const latestRequest = await prisma.collaborationRequest.findFirst({
      where: { documentId, userId },
      orderBy: { createdAt: 'desc' },
    });

    let requestStatus: 'NONE' | 'INVITED' | 'PENDING_APPROVAL' | 'REJECTED' = 'NONE';
    if (latestRequest) {
      if (latestRequest.type === 'INVITE' && latestRequest.status === 'PENDING') {
        requestStatus = 'INVITED';
      } else if (latestRequest.type === 'JOIN_REQUEST' && latestRequest.status === 'PENDING') {
        requestStatus = 'PENDING_APPROVAL';
      } else if (latestRequest.status === 'REJECTED') {
        requestStatus = 'REJECTED';
      }
    }

    return {
      hasAccess: false,
      requestStatus,
      requestId: latestRequest?.id ?? null,
      documentTitle: doc.title,
      owner: doc.owner,
    };
  }

  // 3c. Request access to a room via Group Link (creates JOIN_REQUEST for owner)
  async requestJoinByLink(userId: string, documentId: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        title: true,
        ownerId: true,
        collaborators: { select: { id: true } },
      },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    const isOwner = doc.ownerId === userId;
    const isCollaborator = doc.collaborators.some((c) => c.id === userId);

    if (isOwner || isCollaborator) {
      return { hasAccess: true, status: 'ALREADY_MEMBER' };
    }

    // If owner already invited this user, keep / return the pending invite
    const pendingInvite = await prisma.collaborationRequest.findFirst({
      where: { documentId, userId, type: 'INVITE', status: 'PENDING' },
      include: REQUEST_INCLUDE,
    });
    if (pendingInvite) {
      return {
        hasAccess: false,
        requestStatus: 'INVITED' as const,
        request: pendingInvite,
      };
    }

    // Return existing pending join request if one exists
    const existingJoin = await prisma.collaborationRequest.findFirst({
      where: { documentId, userId, type: 'JOIN_REQUEST', status: 'PENDING' },
      include: REQUEST_INCLUDE,
    });
    if (existingJoin) {
      return {
        hasAccess: false,
        requestStatus: 'PENDING_APPROVAL' as const,
        request: existingJoin,
      };
    }

    const created = await prisma.collaborationRequest.create({
      data: {
        documentId,
        userId,
        requestedById: userId,
        type: 'JOIN_REQUEST',
        status: 'PENDING',
      },
      include: REQUEST_INCLUDE,
    });

    return {
      hasAccess: false,
      requestStatus: 'PENDING_APPROVAL' as const,
      request: created,
    };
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
        owner: { select: USER_PUBLIC_SELECT },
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

  // 6. Type 1 Invite: Send collaboration request by user details (Email or Phone)
  async inviteCollaborator(ownerId: string, documentId: string, rawIdentifier: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        ownerId: true,
        collaborators: { select: { id: true } },
      },
    });
    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }
    if (doc.ownerId !== ownerId) {
      throw new AppError('Only the document owner can invite collaborators', 403, 'FORBIDDEN');
    }

    const { channel, value } = normalizeIdentifier(rawIdentifier);
    const targetUser = await prisma.user.findUnique({
      where: channel === 'email' ? { email: value } : { phone: value },
    });

    if (!targetUser) {
      throw new AppError(
        'No registered account found with this email or phone number',
        404,
        'USER_NOT_FOUND'
      );
    }

    if (targetUser.id === ownerId || doc.collaborators.some((c) => c.id === targetUser.id)) {
      throw new AppError('This user already has access to the document', 409, 'ALREADY_COLLABORATOR');
    }

    // If the target user already requested to join via link, approve them immediately!
    const pendingJoin = await prisma.collaborationRequest.findFirst({
      where: {
        documentId,
        userId: targetUser.id,
        type: 'JOIN_REQUEST',
        status: 'PENDING',
      },
    });

    if (pendingJoin) {
      await prisma.$transaction([
        prisma.collaborationRequest.update({
          where: { id: pendingJoin.id },
          data: { status: 'ACCEPTED' },
        }),
        prisma.document.update({
          where: { id: documentId },
          data: { collaborators: { connect: { id: targetUser.id } } },
        }),
      ]);

      const updatedDoc = await prisma.document.findUnique({
        where: { id: documentId },
        select: { collaborators: { select: USER_PUBLIC_SELECT } },
      });

      return {
        status: 'ACCEPTED' as const,
        message: 'User had a pending join request and has been added as a collaborator',
        document: updatedDoc,
      };
    }

    // Avoid duplicate pending invite
    const existingInvite = await prisma.collaborationRequest.findFirst({
      where: {
        documentId,
        userId: targetUser.id,
        type: 'INVITE',
        status: 'PENDING',
      },
      include: REQUEST_INCLUDE,
    });

    if (existingInvite) {
      throw new AppError(
        'A collaboration request is already pending for this user',
        409,
        'INVITE_ALREADY_PENDING'
      );
    }

    const request = await prisma.collaborationRequest.create({
      data: {
        documentId,
        userId: targetUser.id,
        requestedById: ownerId,
        type: 'INVITE',
        status: 'PENDING',
      },
      include: REQUEST_INCLUDE,
    });

    return {
      status: 'PENDING' as const,
      message: 'Collaboration request sent to user',
      request,
    };
  }

  // 7. Get all collaboration requests for the authenticated user (sidebar inbox + owner queue)
  async getUserCollaborationRequests(userId: string) {
    const [incomingInvites, ownerJoinRequests, sentRequests] = await Promise.all([
      prisma.collaborationRequest.findMany({
        where: {
          userId,
          type: 'INVITE',
          status: 'PENDING',
        },
        include: REQUEST_INCLUDE,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.collaborationRequest.findMany({
        where: {
          document: { ownerId: userId },
          type: 'JOIN_REQUEST',
          status: 'PENDING',
        },
        include: REQUEST_INCLUDE,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.collaborationRequest.findMany({
        where: {
          OR: [
            { userId, type: 'JOIN_REQUEST' },
            { requestedById: userId, type: 'INVITE' },
          ],
        },
        include: REQUEST_INCLUDE,
        orderBy: { updatedAt: 'desc' },
        take: 25,
      }),
    ]);

    return {
      incomingInvites,
      ownerJoinRequests,
      sentRequests,
    };
  }

  // 8. Get pending requests for a single document (Owner only, for ShareModal)
  async getDocumentRequests(ownerId: string, documentId: string) {
    const doc = await prisma.document.findUnique({
      where: { id: documentId },
      select: { id: true, ownerId: true },
    });

    if (!doc) {
      throw new AppError('Document not found', 404, 'DOCUMENT_NOT_FOUND');
    }

    if (doc.ownerId !== ownerId) {
      throw new AppError('Only the document owner can view room requests', 403, 'FORBIDDEN');
    }

    const requests = await prisma.collaborationRequest.findMany({
      where: { documentId, status: 'PENDING' },
      include: REQUEST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return {
      joinRequests: requests.filter((r) => r.type === 'JOIN_REQUEST'),
      pendingInvites: requests.filter((r) => r.type === 'INVITE'),
    };
  }

  // 9. Accept or reject a collaboration request
  async respondToCollaborationRequest(
    actorId: string,
    requestId: string,
    action: 'accept' | 'reject'
  ) {
    const reqRecord = await prisma.collaborationRequest.findUnique({
      where: { id: requestId },
      include: {
        document: { select: { id: true, ownerId: true, title: true } },
      },
    });

    if (!reqRecord) {
      throw new AppError('Collaboration request not found', 404, 'REQUEST_NOT_FOUND');
    }

    if (reqRecord.status !== 'PENDING') {
      throw new AppError('This request has already been handled', 400, 'REQUEST_ALREADY_HANDLED');
    }

    if (reqRecord.type === 'INVITE') {
      const isRecipient = reqRecord.userId === actorId;
      const isOwnerCancelling = reqRecord.document.ownerId === actorId && action === 'reject';
      if (!isRecipient && !isOwnerCancelling) {
        throw new AppError('Only the invited user can respond to this invitation', 403, 'FORBIDDEN');
      }
    } else if (reqRecord.type === 'JOIN_REQUEST') {
      if (reqRecord.document.ownerId !== actorId) {
        throw new AppError('Only the document owner can approve or reject join requests', 403, 'FORBIDDEN');
      }
    }

    const nextStatus = action === 'accept' ? 'ACCEPTED' : 'REJECTED';

    const updated = await prisma.$transaction(async (tx) => {
      const updatedReq = await tx.collaborationRequest.update({
        where: { id: requestId },
        data: { status: nextStatus },
        include: REQUEST_INCLUDE,
      });

      if (action === 'accept') {
        await tx.document.update({
          where: { id: reqRecord.documentId },
          data: {
            collaborators: {
              connect: { id: reqRecord.userId },
            },
          },
        });
      }

      return updatedReq;
    });

    return {
      status: nextStatus,
      request: updated,
    };
  }

  // 10. Remove collaborator (Owner Only)
  async removeCollaborator(ownerId: string, documentId: string, collaboratorUserId: string) {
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
