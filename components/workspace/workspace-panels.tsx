'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  History,
  FileText,
  ExternalLink,
  Copy,
  Check,
  Users,
  UserPlus,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Settings,
  Lock,
  Eye,
  EyeOff,
  Info,
  ShieldCheck,
  Zap,
  Layers,
  AlertCircle,
} from 'lucide-react';
import { format, isToday, isThisWeek } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  CollaborationRequest,
  DocumentItem,
  User,
} from '@/lib/types';

const AVATAR_COLORS = [
  { name: 'Indigo', hex: '#4f46e5' },
  { name: 'Violet', hex: '#7c3aed' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Rose', hex: '#e11d48' },
  { name: 'Amber', hex: '#d97706' },
  { name: 'Cyan', hex: '#0891b2' },
  { name: 'Pink', hex: '#db2777' },
  { name: 'Slate', hex: '#475569' },
];

/* ==========================================================================
   1. OLD DOCS HISTORY PANEL
   ========================================================================== */
export function DocsHistoryPanel({
  documents,
  currentUserId,
}: {
  documents: DocumentItem[];
  currentUserId?: string;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const today: DocumentItem[] = [];
    const thisWeek: DocumentItem[] = [];
    const older: DocumentItem[] = [];

    for (const doc of documents) {
      const date = new Date(doc.updatedAt || doc.createdAt);
      if (isToday(date)) {
        today.push(doc);
      } else if (isThisWeek(date)) {
        thisWeek.push(doc);
      } else {
        older.push(doc);
      }
    }
    return [
      { label: 'Today', items: today },
      { label: 'Earlier this week', items: thisWeek },
      { label: 'Older documents', items: older },
    ].filter((group) => group.items.length > 0);
  }, [documents]);

  const copyLink = (id: string) => {
    const url = `${window.location.origin}/documents/${id}`;
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <History className="size-5 text-indigo-600" />
            <span>Document History</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chronological timeline of all documents you own or collaborated on.
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-600">
          {documents.length} total
        </span>
      </div>

      {documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center">
          <History className="size-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-700">No document history yet</p>
          <p className="text-xs text-slate-400 mt-1">
            Create or collaborate on a document to see your timeline here.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <div key={group.label} className="space-y-2.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {group.label}
              </h3>
              <div className="rounded-2xl border border-slate-200/80 bg-white divide-y divide-slate-100 overflow-hidden shadow-2xs">
                {group.items.map((doc) => {
                  const isOwner = doc.ownerId === currentUserId;
                  const collabCount = doc.collaborators?.length ?? 1;
                  let formattedTime = '';
                  try {
                    formattedTime = format(
                      new Date(doc.updatedAt || doc.createdAt),
                      'MMM d, yyyy · h:mm a'
                    );
                  } catch {
                    formattedTime = 'Recently updated';
                  }

                  return (
                    <div
                      key={doc.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/80 transition"
                    >
                      <Link
                        href={`/documents/${doc.id}`}
                        className="flex items-start gap-3 min-w-0 flex-1 group"
                      >
                        <div className="size-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                          <FileText className="size-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">
                              {doc.title || 'Untitled Document'}
                            </p>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                isOwner
                                  ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70'
                                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                              }`}
                            >
                              {isOwner ? 'Owner' : 'Collaborator'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                            <span suppressHydrationWarning>{formattedTime}</span>
                            <span className="inline-flex items-center gap-1">
                              <Users className="size-3" />
                              {collabCount} member{collabCount === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                      </Link>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => copyLink(doc.id)}
                          className="h-8 text-xs gap-1.5 border-slate-200 text-slate-600"
                        >
                          {copiedId === doc.id ? (
                            <>
                              <Check className="size-3.5 text-emerald-600" />
                              <span className="text-emerald-600">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="size-3.5" />
                              <span>Copy link</span>
                            </>
                          )}
                        </Button>
                        <Link
                          href={`/documents/${doc.id}`}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                        >
                          <span>Open</span>
                          <ExternalLink className="size-3" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ==========================================================================
   2. COLLABORATION REQUESTS PANEL
   ========================================================================== */
export function CollabRequestsPanel({
  incomingInvites,
  ownerJoinRequests,
  sentRequests,
  isLoading,
  onRefresh,
  onRespond,
  onAccepted,
}: {
  incomingInvites: CollaborationRequest[];
  ownerJoinRequests: CollaborationRequest[];
  sentRequests: CollaborationRequest[];
  isLoading: boolean;
  onRefresh: () => void;
  onRespond: (requestId: string, action: 'accept' | 'reject') => Promise<unknown>;
  onAccepted: () => void;
}) {
  const [actingId, setActingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleAction = async (requestId: string, action: 'accept' | 'reject') => {
    setActingId(requestId);
    setActionError(null);
    try {
      await onRespond(requestId, action);
      if (action === 'accept') {
        onAccepted();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update request');
    } finally {
      setActingId(null);
    }
  };

  const formatContact = (u: CollaborationRequest['user']) =>
    u.name ? `${u.name} (${u.email || u.phone || ''})` : u.email || u.phone || 'User';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="size-5 text-indigo-600" />
            <span>Collaboration Requests</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Accept room invitations sent to your account and approve or reject group-link join requests for your documents.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isLoading}
          className="h-8 text-xs gap-1.5 border-slate-200"
        >
          <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {actionError && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          <AlertCircle className="size-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* A. Invitations for Your Account */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Room Invitations Sent to You
          </h3>
          {incomingInvites.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold">
              {incomingInvites.length}
            </span>
          )}
        </div>

        {incomingInvites.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 text-xs text-slate-400">
            No pending room invitations right now.
          </div>
        ) : (
          <div className="space-y-2.5">
            {incomingInvites.map((req) => (
              <div
                key={req.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-indigo-200/80 shadow-2xs"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {req.document.title}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Invited by{' '}
                    <strong className="text-slate-700">
                      {formatContact(req.requestedBy)}
                    </strong>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actingId === req.id}
                    onClick={() => handleAction(req.id, 'reject')}
                    className="h-8 text-xs border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200"
                  >
                    Decline
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={actingId === req.id}
                    onClick={() => handleAction(req.id, 'accept')}
                    className="h-8 text-xs bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                  >
                    {actingId === req.id && <Loader2 className="size-3.5 animate-spin" />}
                    <span>Accept & Join</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* B. Requests to Enter Your Documents (via Group Link) */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Waiting for Your Approval (Group Link)
          </h3>
          {ownerJoinRequests.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
              {ownerJoinRequests.length}
            </span>
          )}
        </div>

        {ownerJoinRequests.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 text-xs text-slate-400">
            No one is currently waiting for permission to enter your rooms.
          </div>
        ) : (
          <div className="space-y-2.5">
            {ownerJoinRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-white border border-amber-200/90 shadow-2xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {formatContact(req.user)}
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    wants to collaborate on{' '}
                    <strong className="text-slate-700">{req.document.title}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actingId === req.id}
                    onClick={() => handleAction(req.id, 'reject')}
                    className="h-8 text-xs border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                  >
                    Reject
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={actingId === req.id}
                    onClick={() => handleAction(req.id, 'accept')}
                    className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                  >
                    {actingId === req.id && <Loader2 className="size-3.5 animate-spin" />}
                    <span>Approve</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* C. Sent Requests & Activity */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Sent Requests History
        </h3>

        {sentRequests.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 text-xs text-slate-400">
            You haven&apos;t sent any room invites or join requests yet.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white divide-y divide-slate-100 overflow-hidden">
            {sentRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800 truncate">
                    {req.document.title}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {req.type === 'INVITE'
                      ? `Invited ${formatContact(req.user)}`
                      : `Requested access from ${formatContact(req.document.owner)}`}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      req.status === 'ACCEPTED'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : req.status === 'REJECTED'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {req.status === 'ACCEPTED' && <CheckCircle2 className="size-3" />}
                    {req.status === 'REJECTED' && <XCircle className="size-3" />}
                    {req.status === 'PENDING' && <Clock className="size-3" />}
                    <span>{req.status}</span>
                  </span>
                  {req.status === 'ACCEPTED' && (
                    <Link
                      href={`/documents/${req.documentId}`}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      Open
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ==========================================================================
   3. PROFILE SETTINGS PANEL
   ========================================================================== */
export function ProfileSettingsPanel({
  user,
  onUpdateProfile,
  onChangePassword,
}: {
  user: User;
  onUpdateProfile: (updates: { name?: string; avatarColor?: string }) => Promise<User>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}) {
  const [name, setName] = useState(user.name || '');
  const [avatarColor, setAvatarColor] = useState(user.avatarColor || '#4f46e5');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const initials =
    (name || user.email || user.phone || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || 'U';

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    setProfileMsg(null);
    try {
      await onUpdateProfile({ name: name.trim(), avatarColor });
      setProfileMsg({ type: 'ok', text: 'Profile settings saved.' });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update profile.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingPassword(true);
    setPasswordMsg(null);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg({ type: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setPasswordMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update password.',
      });
    } finally {
      setIsSavingPassword(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div className="border-b border-slate-200/80 pb-4">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Settings className="size-5 text-indigo-600" />
          <span>Profile Settings</span>
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage your collaborator identity, cursor color, and account password.
        </p>
      </div>

      {/* Profile Identity Form */}
      <form
        onSubmit={handleProfileSubmit}
        className="rounded-2xl border border-slate-200/80 bg-white p-6 space-y-5 shadow-2xs"
      >
        <div className="flex items-center gap-4">
          <div
            style={{ backgroundColor: avatarColor }}
            className="size-14 rounded-2xl text-white text-lg font-bold flex items-center justify-center shadow-sm shrink-0"
          >
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              {name || 'Converge Member'}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {user.email || user.phone}
            </p>
            <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5">
              <CheckCircle2 className="size-3" /> Verified Account
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="profile-name" className="text-xs font-semibold text-slate-700">
              Display Name
            </Label>
            <Input
              id="profile-name"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-slate-700">
              Verified Contact
            </Label>
            <Input
              readOnly
              disabled
              value={user.email || user.phone || ''}
              className="h-9 text-xs bg-slate-50 text-slate-500"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-slate-700">
            Cursor &amp; Presence Color
          </Label>
          <div className="flex flex-wrap items-center gap-2.5">
            {AVATAR_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                onClick={() => setAvatarColor(c.hex)}
                style={{ backgroundColor: c.hex }}
                title={c.name}
                className={`size-8 rounded-xl flex items-center justify-center text-white transition-transform ${
                  avatarColor === c.hex
                    ? 'ring-2 ring-slate-900 ring-offset-2 scale-105'
                    : 'hover:scale-105'
                }`}
              >
                {avatarColor === c.hex && <Check className="size-4" />}
              </button>
            ))}
          </div>
        </div>

        {profileMsg && (
          <div
            className={`text-xs px-3 py-2 rounded-xl border ${
              profileMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {profileMsg.text}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={isSavingProfile}
            className="h-9 px-5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl"
          >
            {isSavingProfile ? <Loader2 className="size-4 animate-spin" /> : 'Save Profile'}
          </Button>
        </div>
      </form>

      {/* Password Form */}
      <form
        onSubmit={handlePasswordSubmit}
        className="rounded-2xl border border-slate-200/80 bg-white p-6 space-y-4 shadow-2xs"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Lock className="size-4 text-indigo-600" />
            <span>Change Password</span>
          </h3>
          <button
            type="button"
            onClick={() => setShowPasswords((p) => !p)}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
          >
            {showPasswords ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            <span>{showPasswords ? 'Hide' : 'Show'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="current-pw" className="text-xs font-semibold text-slate-700">
              Current Password
            </Label>
            <Input
              id="current-pw"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-pw" className="text-xs font-semibold text-slate-700">
              New Password (min 8 chars)
            </Label>
            <Input
              id="new-pw"
              type={showPasswords ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={72}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-9 text-xs"
            />
          </div>
        </div>

        {passwordMsg && (
          <div
            className={`text-xs px-3 py-2 rounded-xl border ${
              passwordMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {passwordMsg.text}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={isSavingPassword}
            variant="outline"
            className="h-9 px-5 border-slate-300 text-slate-800 hover:bg-slate-50 text-xs font-semibold rounded-xl"
          >
            {isSavingPassword ? <Loader2 className="size-4 animate-spin" /> : 'Update Password'}
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ==========================================================================
   4. ABOUT US PANEL
   ========================================================================== */
export function AboutUsPanel() {
  return (
    <div className="max-w-3xl space-y-6">
      <div className="border-b border-slate-200/80 pb-4">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Info className="size-5 text-indigo-600" />
          <span>About Converge</span>
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Real-time, conflict-free collaborative document editing engineered for speed and trust.
        </p>
      </div>

      <div className="rounded-2xl border border-indigo-200/70 bg-gradient-to-br from-indigo-50/80 via-white to-violet-50/70 p-6 space-y-3 shadow-2xs">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-indigo-200/80 text-xs font-semibold text-indigo-700">
          <Layers className="size-3.5" />
          <span>Converge Workspace</span>
        </div>
        <h3 className="text-xl font-bold text-slate-900">
          Built for teams who write, design, and ship together.
        </h3>
        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Converge combines Conflict-Free Replicated Data Types (Yjs CRDTs) with real-time WebSocket synchronization (Hocuspocus) and PostgreSQL persistence so multiple editors can write simultaneously without overwrite conflicts.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-2 shadow-2xs">
          <div className="size-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Zap className="size-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900">Live WebSocket RTT</h4>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Every active room continuously measures real round-trip WebSocket ping latency between your browser and the collaboration relay.
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-2 shadow-2xs">
          <div className="size-9 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
            <ShieldCheck className="size-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900">Permissioned Rooms</h4>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Invite teammates directly by email/phone for account acceptance, or share a group room link where owners approve every incoming request.
          </p>
        </div>

        <div className="p-5 rounded-2xl bg-white border border-slate-200/80 space-y-2 shadow-2xs">
          <div className="size-9 rounded-xl bg-violet-50 border border-violet-100 flex items-center justify-center text-violet-600">
            <Users className="size-4" />
          </div>
          <h4 className="text-xs font-bold text-slate-900">Verified Accounts</h4>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Account creation verifies ownership of your email address or phone number via 6-digit OTP before setting credentials.
          </p>
        </div>
      </div>
    </div>
  );
}
