'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Share2,
  X,
  Check,
  Copy,
  Trash2,
  Loader2,
  AlertCircle,
  UserPlus,
  Clock,
  CheckCircle2,
  Link2,
} from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import {
  CollaborationRequest,
  DocumentCollaborator,
  DocumentRequestsResponse,
} from '@/lib/types';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
  documentTitle: string;
  ownerId?: string;
  currentUserId?: string;
  collaborators: DocumentCollaborator[];
  onCollaboratorsChange: (collaborators: DocumentCollaborator[]) => void;
  onRequestsUpdated?: () => void;
}

export function ShareModal({
  isOpen,
  onClose,
  documentId,
  documentTitle,
  ownerId,
  currentUserId,
  collaborators,
  onCollaboratorsChange,
  onRequestsUpdated,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [actingRequestId, setActingRequestId] = useState<string | null>(null);
  const [joinRequests, setJoinRequests] = useState<CollaborationRequest[]>([]);
  const [pendingInvites, setPendingInvites] = useState<CollaborationRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const isOwner = Boolean(ownerId && currentUserId && ownerId === currentUserId);

  const fetchDocRequests = useCallback(async () => {
    if (!isOpen || !isOwner || !documentId || documentId === 'default-doc') return;
    try {
      const data = await apiFetch<DocumentRequestsResponse>(
        `/api/documents/${documentId}/requests`
      );
      setJoinRequests(data.joinRequests || []);
      setPendingInvites(data.pendingInvites || []);
    } catch {
      // ignore background refresh failures
    }
  }, [isOpen, isOwner, documentId]);

  useEffect(() => {
    if (!isOpen) return;
    queueMicrotask(() => {
      void fetchDocRequests();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, fetchDocRequests]);

  if (!isOpen) return null;

  const currentUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/documents/${documentId}`
      : 'https://converge.dev';

  const copyLink = () => {
    navigator.clipboard.writeText(currentUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = identifier.trim();
    if (!trimmed) return;

    setIsSubmitting(true);
    setError(null);
    setSuccessNotice(null);
    try {
      const res = await apiFetch<{
        status?: 'PENDING' | 'ACCEPTED';
        message?: string;
        document?: { collaborators: DocumentCollaborator[] };
      }>(`/api/documents/${documentId}/collaborators`, {
        method: 'POST',
        body: JSON.stringify({ identifier: trimmed }),
      });

      if (res.document?.collaborators) {
        onCollaboratorsChange(res.document.collaborators);
      }
      setIdentifier('');
      setSuccessNotice(
        res.message ||
          'Collaboration request sent. The user can accept it in their account.'
      );
      await fetchDocRequests();
      onRequestsUpdated?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to send collaboration request.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRespond = async (
    requestId: string,
    action: 'accept' | 'reject'
  ) => {
    setActingRequestId(requestId);
    setError(null);
    setSuccessNotice(null);
    try {
      await apiFetch(`/api/documents/requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });

      if (action === 'accept') {
        const docRes = await apiFetch<{
          document: { collaborators: DocumentCollaborator[] };
        }>(`/api/documents/${documentId}`);
        if (docRes.document?.collaborators) {
          onCollaboratorsChange(docRes.document.collaborators);
        }
      }

      await fetchDocRequests();
      onRequestsUpdated?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to respond to request.'
      );
    } finally {
      setActingRequestId(null);
    }
  };

  const handleRemove = async (userId: string) => {
    setRemovingId(userId);
    setError(null);
    try {
      await apiFetch(`/api/documents/${documentId}/collaborators/${userId}`, {
        method: 'DELETE',
      });
      onCollaboratorsChange(collaborators.filter((c) => c.id !== userId));
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to remove collaborator.'
      );
    } finally {
      setRemovingId(null);
    }
  };

  const formatUserLabel = (u: DocumentCollaborator) =>
    u.name || u.email || u.phone || 'User';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${documentTitle}`}
      className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 select-none max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <h3 className="font-bold text-sm text-slate-900 truncate">
              Share &ldquo;{documentTitle}&rdquo;
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {/* TYPE 1: Invite by User Details (Email or Phone) */}
          <form onSubmit={sendInvite} className="space-y-2">
            <label
              htmlFor="invite-identifier"
              className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5 text-indigo-600" />
              <span>1. Invite by Account Details (Email or Phone)</span>
            </label>
            <p className="text-[11px] text-slate-400">
              Sends a collaboration request to their account for them to accept.
            </p>
            <div className="flex gap-2">
              <input
                id="invite-identifier"
                type="text"
                placeholder="colleague@company.com or +1 555 123 4567"
                value={identifier}
                disabled={isSubmitting || !isOwner}
                onChange={(e) => setIdentifier(e.target.value)}
                className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white transition disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSubmitting || !isOwner || !identifier.trim()}
                className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition active:scale-95 shadow-xs shrink-0 disabled:opacity-50 flex items-center gap-1.5"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Send Request</span>
              </button>
            </div>
            {!isOwner && ownerId && (
              <p className="text-[11px] text-slate-400">
                Only the document owner can invite or approve collaborators.
              </p>
            )}
          </form>

          {error && (
            <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {successNotice && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{successNotice}</span>
            </div>
          )}

          {/* Incoming Group-Link Join Requests (Owner Approval Queue) */}
          {isOwner && joinRequests.length > 0 && (
            <div className="space-y-2 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/80">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  Waiting to Join via Group Link ({joinRequests.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {joinRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex items-center justify-between gap-2 bg-white border border-amber-200/70 rounded-xl px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {formatUserLabel(req.user)}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {req.user.email || req.user.phone}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={actingRequestId === req.id}
                        onClick={() => handleRespond(req.id, 'reject')}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold transition"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={actingRequestId === req.id}
                        onClick={() => handleRespond(req.id, 'accept')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition flex items-center gap-1"
                      >
                        {actingRequestId === req.id && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        <span>Accept</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pending Direct Invites */}
          {isOwner && pendingInvites.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Clock className="w-3 h-3" />
                Pending Invitations ({pendingInvites.length})
              </span>
              <div className="space-y-1.5 max-h-28 overflow-y-auto">
                {pendingInvites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800 truncate">
                        {formatUserLabel(inv.user)}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Waiting for acceptance
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={actingRequestId === inv.id}
                      onClick={() => handleRespond(inv.id, 'reject')}
                      className="text-[11px] font-semibold text-slate-400 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-rose-50 transition"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Collaborators List */}
          {collaborators.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                People with Access ({collaborators.length})
              </span>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {collaborators.map((collab) => {
                  const isDocOwner = collab.id === ownerId;
                  return (
                    <div
                      key={collab.id}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          {formatUserLabel(collab)}
                        </div>
                        {collab.name && (
                          <div className="text-[11px] text-slate-400 truncate">
                            {collab.email || collab.phone}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isDocOwner
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {isDocOwner ? 'Owner' : 'Editor'}
                        </span>
                        {isOwner && !isDocOwner && (
                          <button
                            type="button"
                            disabled={removingId === collab.id}
                            onClick={() => handleRemove(collab.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition disabled:opacity-50"
                            title="Remove collaborator"
                          >
                            {removingId === collab.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TYPE 2: Group Link Sharing */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-indigo-600" />
                <span>2. Group Room Link</span>
              </span>
              <span className="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Approval required
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              New visitors create an account first; existing users wait until you approve their request.
            </p>
            <div className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200/80 rounded-2xl">
              <span className="text-xs text-slate-500 font-mono truncate flex-1 px-1">
                {currentUrl}
              </span>
              <button
                type="button"
                onClick={copyLink}
                className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition flex items-center gap-1.5 shrink-0 shadow-2xs"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-600 font-bold">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Group Link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
