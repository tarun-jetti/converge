import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { documentService } from '../services/document.service.js';

export async function list(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const documents = await documentService.getUserDocuments(req.user!.userId);
    res.status(200).json({ documents });
  } catch (error) {
    next(error);
  }
}

export async function create(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const document = await documentService.createDocument(
      req.user!.userId,
      req.body.title
    );
    res.status(201).json({
      message: 'Document created successfully',
      document,
    });
  } catch (error) {
    next(error);
  }
}

export async function get(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const document = await documentService.getDocumentById(
      req.user!.userId,
      req.params.id as string
    );
    res.status(200).json({ document });
  } catch (error) {
    next(error);
  }
}

export async function accessStatus(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = await documentService.getAccessStatus(
      req.user!.userId,
      req.params.id as string
    );
    res.status(200).json(status);
  } catch (error) {
    next(error);
  }
}

export async function requestJoin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await documentService.requestJoinByLink(
      req.user!.userId,
      req.params.id as string
    );
    res.status(result.hasAccess ? 200 : 201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function updateTitle(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const document = await documentService.updateDocument(
      req.user!.userId,
      req.params.id as string,
      req.body.title
    );
    res.status(200).json({
      message: 'Document updated successfully',
      document,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteDoc(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await documentService.deleteDocument(req.user!.userId, req.params.id as string);
    res.status(200).json({
      message: 'Document deleted successfully',
    });
  } catch (error) {
    next(error);
  }
}

export async function addCollaborator(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawIdentifier = (req.body.identifier ?? req.body.email ?? '') as string;
    const result = await documentService.inviteCollaborator(
      req.user!.userId,
      req.params.id as string,
      rawIdentifier
    );
    res.status(result.status === 'PENDING' ? 201 : 200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function listUserRequests(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await documentService.getUserCollaborationRequests(req.user!.userId);
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}

export async function listDocumentRequests(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = await documentService.getDocumentRequests(
      req.user!.userId,
      req.params.id as string
    );
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}

export async function respondToRequest(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await documentService.respondToCollaborationRequest(
      req.user!.userId,
      req.params.requestId as string,
      req.body.action
    );
    res.status(200).json({
      message:
        result.status === 'ACCEPTED'
          ? 'Collaboration request accepted'
          : 'Collaboration request declined',
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

export async function removeCollaborator(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    await documentService.removeCollaborator(
      req.user!.userId,
      req.params.id as string,
      req.params.userId as string
    );
    res.status(200).json({
      message: 'Collaborator removed successfully',
    });
  } catch (error) {
    next(error);
  }
}
