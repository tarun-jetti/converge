export interface User {
  id: string;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
  createdAt?: string;
}

export interface DocumentCollaborator {
  id: string;
  email?: string | null;
  phone?: string | null;
  name?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
}

export type CollaborationRequestType = 'INVITE' | 'JOIN_REQUEST';
export type CollaborationRequestStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface CollaborationRequest {
  id: string;
  documentId: string;
  type: CollaborationRequestType;
  status: CollaborationRequestStatus;
  userId: string;
  requestedById: string;
  createdAt: string;
  updatedAt: string;
  document: {
    id: string;
    title: string;
    ownerId: string;
    owner: DocumentCollaborator;
  };
  user: DocumentCollaborator;
  requestedBy: DocumentCollaborator;
}

export interface UserRequestsResponse {
  incomingInvites: CollaborationRequest[];
  ownerJoinRequests: CollaborationRequest[];
  sentRequests: CollaborationRequest[];
}

export interface DocumentRequestsResponse {
  joinRequests: CollaborationRequest[];
  pendingInvites: CollaborationRequest[];
}

export interface DocumentAccessStatusResponse {
  hasAccess: boolean;
  role?: 'owner' | 'editor';
  document?: DocumentItem;
  pendingRequests?: CollaborationRequest[];
  requestStatus?: 'NONE' | 'INVITED' | 'PENDING_APPROVAL' | 'REJECTED';
  requestId?: string | null;
  documentTitle?: string;
  owner?: DocumentCollaborator;
}

export type IdentifierChannel = 'email' | 'phone';

export interface OtpRequestResponse {
  message?: string;
  channel: IdentifierChannel;
  identifier: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  devOtp?: string;
}

export interface OtpVerifyResponse {
  message?: string;
  verified: boolean;
  verificationToken: string;
  identifier: string;
  channel: IdentifierChannel;
}

export interface DocumentItem {
  id: string;
  title: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  owner?: DocumentCollaborator;
  collaborators?: DocumentCollaborator[];
}

export interface AuthResponse {
  message?: string;
  token: string;
  user: User;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface TemplateItem {
  id: string;
  name: string;
  description: string;
  defaultTitle: string;
  category: string;
  badge?: string;
}
