'use client';

import React, { useState, useEffect } from 'react';
import { Share2, X, Check, Copy, Trash2, Loader2, AlertCircle } from 'lucide-react';
import { apiFetch, ApiClientError } from '@/lib/api';
import { DocumentCollaborator } from '@/lib/types';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentId: string;
  documentTitle: string;
  ownerId?: string;
  currentUserId?: string;
  collaborators: DocumentCollaborator[];
  onCollaboratorsChange: (collaborators: DocumentCollaborator[]) => void;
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
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.href : 'https://converge.dev';
  const isOwner = Boolean(ownerId && currentUserId && ownerId === currentUserId);

  const copyLink = () => {
    navigator.clipboard.writeText(currentUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const sendInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<{ document: { collaborators: DocumentCollaborator[] } }>(
        `/api/documents/${documentId}/collaborators`,
        {
          method: 'POST',
          body: JSON.stringify({ email: trimmed }),
        }
      );
      if (res.document?.collaborators) {
        onCollaboratorsChange(res.document.collaborators);
      }
      setEmail('');
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to add collaborator.'
      );
    } finally {
      setIsSubmitting(false);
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
        err instanceof ApiClientError ? err.message : 'Failed to remove collaborator.'
      );
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Share ${documentTitle}`}
      className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 select-none">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <h3 className="font-bold text-sm text-slate-900 truncate">
              Share &ldquo;{documentTitle}&rdquo;
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Invite Input (Owner only) */}
          <form onSubmit={sendInvite} className="space-y-2">
            <label className="text-xs font-bold text-slate-700 block">
              Invite Registered Collaborator
            </label>
            <div className="flex gap-2">
              <input
                type="email"
                placeholder="colleague@company.com"
                value={email}
                disabled={isSubmitting || !isOwner}
                onChange={(e) => setEmail(e.target.value)}
                className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-indigo-500/20 focus:bg-white transition disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSubmitting || !isOwner || !email.trim()}
                className="px-4 py-2.5 bg-slate-950 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition active:scale-95 shadow-xs shrink-0 disabled:opacity-50 flex items-center gap-1.5"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Invite</span>
              </button>
            </div>
            {!isOwner && ownerId && (
              <p className="text-[11px] text-slate-400">
                Only the document owner can add or remove collaborators.
              </p>
            )}
          </form>

          {error && (
            <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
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
                          {collab.name || collab.email}
                        </div>
                        {collab.name && (
                          <div className="text-[11px] text-slate-400 truncate">
                            {collab.email}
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

          {/* Direct Link Sharing */}
          <div className="pt-3 border-t border-slate-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700">Room URL</span>
              <span className="text-[11px] font-medium text-emerald-600 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live CRDT channel
              </span>
            </div>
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
                    <span>Copy Link</span>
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
