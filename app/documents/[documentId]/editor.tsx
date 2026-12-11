'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import Image from '@tiptap/extension-image';
import { TextStyle } from '@tiptap/extension-text-style';
import FontFamily from '@tiptap/extension-font-family';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import LinkExtension from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';
import { Color } from '@tiptap/extension-color';
import { FontSize as FontSizeExtension } from '../../extentions/font-size';
import { apiFetch, ApiClientError } from '@/lib/api';
import {
  DocumentCollaborator,
  DocumentAccessStatusResponse,
  DocumentRequestsResponse,
} from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';
import { AuthDialog } from '@/components/workspace/auth-dialog';
import {
  Clock,
  Lock,
  Loader2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Users,
} from 'lucide-react';

// Modular Components
import { DocumentHeader } from './components/header/document-header';
import { EditorToolbar } from './components/toolbar/editor-toolbar';
import { EditorBubbleMenu } from './components/bubble-menu/editor-bubble-menu';
import { SlashMenu } from './components/slash-command/slash-menu';
import { TableFloatingBar } from './components/table-actions/table-floating-bar';
import { EditorSidebar } from './components/sidebar/editor-sidebar';
import { EditorCanvas } from './components/canvas/editor-canvas';
import { EditorFooter } from './components/footer/editor-footer';

// Modals
import { ExportModal } from './components/modals/export-modal';
import { ShareModal } from './components/modals/share-modal';
import { TemplatePickerModal } from './components/modals/template-picker-modal';
import { ProfileModal } from './components/modals/profile-modal';

// Hooks & Types
import { useEditorEvents } from './hooks/use-editor-events';
import { useCollaboration, getColorForUser, getAvatarText } from './hooks/use-collaboration';
import { UserProfile, PageLayoutMode } from './types';
import { getTemplateById, DocTemplate } from '../templates';

export type { UserProfile, RemoteCursor, ConnectionStatus, PageLayoutMode } from './types';

interface DocumentEditorProps {
  documentId?: string;
  initialTemplateId?: string;
}

export default function DocumentEditor({
  documentId = 'default-doc',
  initialTemplateId,
}: DocumentEditorProps) {
  const initialTemplate = useMemo(() => {
    return initialTemplateId ? getTemplateById(initialTemplateId) : undefined;
  }, [initialTemplateId]);

  const {
    user: authUser,
    isAuthenticated,
    login,
    requestSignupOtp,
    verifySignupOtp,
    register,
  } = useAuth();

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    queueMicrotask(() => setMounted(true));
  }, []);

  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  // Room access state for Group Link & Collaboration Requests
  const isRemoteDoc = Boolean(documentId && documentId !== 'default-doc');
  const [accessChecking, setAccessChecking] = useState<boolean>(isRemoteDoc);
  const [hasRoomAccess, setHasRoomAccess] = useState<boolean>(!isRemoteDoc);
  const [accessState, setAccessState] = useState<DocumentAccessStatusResponse | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [isSendingJoinReq, setIsSendingJoinReq] = useState(false);
  const [pendingJoinCount, setPendingJoinCount] = useState(0);

  const [documentTitle, setDocumentTitle] = useState(
    initialTemplate ? initialTemplate.defaultTitle : 'Untitled Document'
  );
  const [ownerId, setOwnerId] = useState<string | undefined>(undefined);
  const [collaborators, setCollaborators] = useState<DocumentCollaborator[]>([]);

  const checkRoomAccess = useCallback(async () => {
    if (!isRemoteDoc || !isAuthenticated) return;
    try {
      const res = await apiFetch<DocumentAccessStatusResponse>(
        `/api/documents/${documentId}/access-status`
      );
      setAccessError(null);
      setAccessState(res);

      if (res.hasAccess && res.document) {
        setHasRoomAccess(true);
        if (res.document.title) setDocumentTitle(res.document.title);
        setOwnerId(res.document.ownerId);
        if (res.document.collaborators) {
          setCollaborators(res.document.collaborators);
        }
        const pendingJoins = (res.pendingRequests || []).filter(
          (r) => r.type === 'JOIN_REQUEST' && r.status === 'PENDING'
        ).length;
        setPendingJoinCount(pendingJoins);
      } else {
        setHasRoomAccess(false);
        if (res.documentTitle) setDocumentTitle(res.documentTitle);

        // If arriving via group link with no prior request, automatically request access from owner
        if (res.requestStatus === 'NONE') {
          setIsSendingJoinReq(true);
          try {
            const joinRes = await apiFetch<{
              hasAccess: boolean;
              requestStatus?: 'INVITED' | 'PENDING_APPROVAL';
              request?: { id: string };
            }>(`/api/documents/${documentId}/join-request`, {
              method: 'POST',
            });
            if (joinRes.hasAccess) {
              setHasRoomAccess(true);
            } else {
              setAccessState((prev) =>
                prev
                  ? {
                      ...prev,
                      requestStatus: joinRes.requestStatus || 'PENDING_APPROVAL',
                      requestId: joinRes.request?.id ?? prev.requestId,
                    }
                  : prev
              );
            }
          } finally {
            setIsSendingJoinReq(false);
          }
        }
      }
    } catch (err) {
      setHasRoomAccess(false);
      setAccessError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to load room details.'
      );
    } finally {
      setAccessChecking(false);
    }
  }, [documentId, isRemoteDoc, isAuthenticated]);

  // Initial room access check once mounted & authenticated
  useEffect(() => {
    if (!mounted || !isRemoteDoc) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (!isAuthenticated) {
        setAccessChecking(false);
        setHasRoomAccess(false);
        return;
      }
      setAccessChecking(true);
      void checkRoomAccess();
    });
    return () => {
      active = false;
    };
  }, [mounted, isRemoteDoc, isAuthenticated, checkRoomAccess]);

  // Poll while waiting in Waiting Room until owner approves/rejects
  useEffect(() => {
    if (!mounted || !isRemoteDoc || !isAuthenticated || hasRoomAccess) return;
    if (accessState?.requestStatus !== 'PENDING_APPROVAL') return;

    const interval = setInterval(checkRoomAccess, 3000);
    return () => clearInterval(interval);
  }, [mounted, isRemoteDoc, isAuthenticated, hasRoomAccess, accessState?.requestStatus, checkRoomAccess]);

  // Poll incoming join requests for the owner inside the room
  const refreshOwnerJoinCount = useCallback(async () => {
    if (!isRemoteDoc || !hasRoomAccess || !ownerId || authUser?.id !== ownerId) {
      return;
    }
    try {
      const data = await apiFetch<DocumentRequestsResponse>(
        `/api/documents/${documentId}/requests`
      );
      setPendingJoinCount((data.joinRequests || []).length);
    } catch {
      // ignore background poll failures
    }
  }, [isRemoteDoc, hasRoomAccess, ownerId, authUser?.id, documentId]);

  useEffect(() => {
    if (!hasRoomAccess || !ownerId || authUser?.id !== ownerId) return;
    const interval = setInterval(refreshOwnerJoinCount, 5000);
    return () => clearInterval(interval);
  }, [hasRoomAccess, ownerId, authUser?.id, refreshOwnerJoinCount]);

  const handleManualJoinRequest = async () => {
    setIsSendingJoinReq(true);
    setAccessError(null);
    try {
      await apiFetch(`/api/documents/${documentId}/join-request`, {
        method: 'POST',
      });
      await checkRoomAccess();
    } catch (err) {
      setAccessError(
        err instanceof ApiClientError ? err.message : 'Could not send join request.'
      );
    } finally {
      setIsSendingJoinReq(false);
    }
  };

  const handleAcceptInviteInRoom = async () => {
    if (!accessState?.requestId) return;
    setIsSendingJoinReq(true);
    setAccessError(null);
    try {
      await apiFetch(`/api/documents/requests/${accessState.requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action: 'accept' }),
      });
      await checkRoomAccess();
    } catch (err) {
      setAccessError(
        err instanceof ApiClientError ? err.message : 'Could not accept invitation.'
      );
    } finally {
      setIsSendingJoinReq(false);
    }
  };

  // Rename document handler with server sync
  const handleTitleChange = useCallback(
    (newTitle: string) => {
      setDocumentTitle(newTitle);
      if (!documentId || documentId === 'default-doc') return;
      apiFetch(`/api/documents/${documentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: newTitle }),
      }).catch((err) => {
        console.warn('Could not sync title to server:', err);
      });
    },
    [documentId]
  );

  const [zoomLevel, setZoomLevel] = useState(100);
  const [layoutMode, setLayoutMode] = useState<PageLayoutMode>('canvas');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Modals state
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);

  // Live collaborator presence derived from authenticated user + ProfileModal overrides
  const [profileOverride, setProfileOverride] = useState<Partial<UserProfile>>({});
  const currentUser: UserProfile = useMemo(() => {
    const activeAuthUser = mounted ? authUser : null;
    const id = activeAuthUser?.id || 'guest-user';
    const name =
      profileOverride.name ||
      activeAuthUser?.name ||
      activeAuthUser?.email?.split('@')[0] ||
      activeAuthUser?.phone ||
      'Collaborator';
    return {
      id,
      name,
      avatarText:
        profileOverride.avatarText ||
        getAvatarText(name, activeAuthUser?.email || activeAuthUser?.phone),
      color:
        profileOverride.color ||
        activeAuthUser?.avatarColor ||
        getColorForUser(id),
      role: ownerId && activeAuthUser?.id === ownerId ? 'owner' : 'editor',
    };
  }, [mounted, authUser, ownerId, profileOverride]);

  // Real-time Yjs + Hocuspocus collaboration state (enabled only once room access is granted!)
  const {
    ydoc,
    provider,
    connectionStatus,
    isSynced,
    hasUnsyncedChanges,
    remotePeers,
    latencyMs,
    authError,
  } = useCollaboration(documentId, authUser, hasRoomAccess);

  const hasSeededTemplateRef = useRef(false);
  const saveStatus: 'saved' | 'saving' | 'idle' =
    connectionStatus === 'offline'
      ? 'idle'
      : hasUnsyncedChanges || !isSynced
        ? 'saving'
        : 'saved';

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3] },
          undoRedo: false,
          link: false,
          underline: false,
        }),
        Collaboration.configure({ document: ydoc }),
        ...(provider
          ? [
              CollaborationCaret.configure({
                provider,
                user: {
                  id: currentUser.id,
                  name: currentUser.name,
                  color: currentUser.color,
                },
              }),
            ]
          : []),
        Underline,
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        Placeholder.configure({
          placeholder: 'Write something brilliant, or type "/" for commands...',
        }),
        Table.configure({
          resizable: true,
          allowTableNodeSelection: true,
          HTMLAttributes: {
            class: 'tiptap-table border-collapse border border-slate-300 w-full my-4 table-fixed',
            style: 'border-collapse: collapse; border: 1px solid #cbd5e1; width: 100%; table-layout: fixed; margin: 1.25rem 0;',
          },
        }),
        TableRow.configure({
          HTMLAttributes: {
            class: 'border-b border-slate-300',
            style: 'border-bottom: 1px solid #cbd5e1;',
          },
        }),
        TableHeader.configure({
          HTMLAttributes: {
            class: 'border border-slate-300 p-3 min-w-[100px] bg-slate-100 font-semibold text-left text-slate-900',
            style: 'border: 1px solid #cbd5e1; padding: 10px 14px; min-width: 100px; background-color: #f1f5f9; font-weight: 600; text-align: left; color: #0f172a;',
          },
        }),
        TableCell.configure({
          HTMLAttributes: {
            class: 'border border-slate-300 p-3 min-w-[100px] align-top text-slate-800',
            style: 'border: 1px solid #cbd5e1; padding: 10px 14px; min-width: 100px; vertical-align: top;',
          },
        }),
        Image.configure({
          inline: false,
          allowBase64: true,
          HTMLAttributes: {
            class: 'rounded-xl max-w-full h-auto my-6 border border-slate-200/80 shadow-md mx-auto transition-transform hover:scale-[1.01]',
          },
        }),
        TaskList.configure({
          HTMLAttributes: {
            class: 'tiptap-task-list not-prose my-3 space-y-1.5',
          },
        }),
        TaskItem.configure({
          nested: true,
          HTMLAttributes: {
            class: 'tiptap-task-item flex items-start gap-2.5 leading-normal',
          },
        }),
        LinkExtension.configure({
          openOnClick: false,
          HTMLAttributes: {
            class: 'text-indigo-600 underline underline-offset-2 hover:text-indigo-800 cursor-pointer',
          },
        }),
        TextStyle,
        Color,
        FontFamily,
        FontSizeExtension,
        Highlight.configure({
          multicolor: true,
        }),
      ],
      editorProps: {
        attributes: {
          class:
            'tiptap-content focus:outline-none min-h-[950px] text-slate-800 leading-relaxed font-normal selection:bg-indigo-500/15 selection:text-indigo-900',
        },
      },
    },
    [ydoc, provider]
  );

  // Seed initial template once after sync if the Yjs document is still empty
  useEffect(() => {
    if (!editor || !isSynced || !initialTemplate || hasSeededTemplateRef.current) return;
    if (ydoc.getXmlFragment('default').length === 0) {
      editor.commands.setContent(initialTemplate.content);
    }
    hasSeededTemplateRef.current = true;
  }, [editor, isSynced, initialTemplate, ydoc]);

  // Keep Awareness user metadata in sync if profile changes
  useEffect(() => {
    if (!provider?.awareness) return;
    provider.awareness.setLocalStateField('user', {
      id: currentUser.id,
      name: currentUser.name,
      color: currentUser.color,
    });
  }, [provider, currentUser.id, currentUser.name, currentUser.color]);

  const { canUndo, canRedo, activeState, currentFont, currentFontSize } = useEditorEvents(editor);

  const handleApplyTemplate = useCallback(
    (template: DocTemplate, mode: 'replace' | 'append') => {
      if (!editor) return;
      if (mode === 'replace') {
        editor.commands.setContent(template.content);
        handleTitleChange(template.defaultTitle);
      } else {
        editor.commands.insertContent(template.content);
      }
    },
    [editor, handleTitleChange]
  );

  /* ======================================================================
     GATE 1: UNAUTHENTICATED GROUP LINK VISITOR (Sign in / Create account)
     ====================================================================== */
  if (mounted && isRemoteDoc && !isAuthenticated) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/90 shadow-xl p-8 text-center space-y-5">
          <div className="size-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-black text-lg mx-auto shadow-md shadow-indigo-500/20">
            C
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900">
              Join Collaborative Room
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              Sign in to your Converge account or create a new account to request access to this document room.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => setAuthDialogOpen(true)}
              className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition"
            >
              Sign in or Create Account
            </button>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-1.5 w-full h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 transition"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to Workspace</span>
            </Link>
          </div>
        </div>

        <AuthDialog
          open={authDialogOpen}
          onOpenChange={setAuthDialogOpen}
          onLogin={login}
          onRequestOtp={requestSignupOtp}
          onVerifyOtp={verifySignupOtp}
          onRegister={register}
        />
      </div>
    );
  }

  /* ======================================================================
     GATE 2: WAITING ROOM / APPROVAL / INVITE ACCEPTANCE
     ====================================================================== */
  if (mounted && isRemoteDoc && (accessChecking || !hasRoomAccess)) {
    const ownerLabel =
      accessState?.owner?.name ||
      accessState?.owner?.email ||
      accessState?.owner?.phone ||
      'the document owner';

    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/90 shadow-xl p-8 text-center space-y-5">
          {accessChecking || isSendingJoinReq ? (
            <>
              <Loader2 className="size-10 text-indigo-600 animate-spin mx-auto" />
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">
                  Checking Room Access
                </h1>
                <p className="text-xs text-slate-500">
                  Verifying your permissions for this document...
                </p>
              </div>
            </>
          ) : accessError ? (
            <>
              <div className="size-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mx-auto">
                <Lock className="size-5" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-bold text-slate-900">
                  Unable to Enter Room
                </h1>
                <p className="text-xs text-rose-600">{accessError}</p>
              </div>
              <Link
                href="/"
                className="inline-flex items-center justify-center gap-1.5 w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
              >
                <ArrowLeft className="size-3.5" />
                <span>Return to Workspace</span>
              </Link>
            </>
          ) : accessState?.requestStatus === 'INVITED' ? (
            <>
              <div className="size-12 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 mx-auto">
                <CheckCircle2 className="size-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-slate-900">
                  You&apos;re Invited to Collaborate
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  <strong>{ownerLabel}</strong> invited you to edit{' '}
                  <strong>&ldquo;{documentTitle}&rdquo;</strong>.
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleAcceptInviteInRoom}
                  className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shadow-xs"
                >
                  Accept &amp; Enter Room
                </button>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-1.5 w-full h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 transition"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Back to Workspace</span>
                </Link>
              </div>
            </>
          ) : accessState?.requestStatus === 'REJECTED' ? (
            <>
              <div className="size-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 mx-auto">
                <XCircle className="size-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-slate-900">
                  Request Declined
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {ownerLabel} declined your request to enter{' '}
                  <strong>&ldquo;{documentTitle}&rdquo;</strong>.
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleManualJoinRequest}
                  className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition"
                >
                  Request Access Again
                </button>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center gap-1.5 w-full h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 transition"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Return to Workspace</span>
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="size-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
                <Clock className="size-6 animate-pulse" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-slate-900">
                  Waiting for Owner Approval
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Your collaboration request for{' '}
                  <strong>&ldquo;{documentTitle}&rdquo;</strong> has been sent to{' '}
                  <strong>{ownerLabel}</strong>. This room will open automatically as soon as they accept.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-500">
                <span className="size-2 rounded-full bg-amber-500 animate-ping" />
                <span>Listening for permission...</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={checkRoomAccess}
                  className="flex-1 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <RefreshCw className="size-3.5" />
                  <span>Check Status</span>
                </button>
                <Link
                  href="/"
                  className="flex-1 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center justify-center gap-1.5 transition"
                >
                  <ArrowLeft className="size-3.5" />
                  <span>Workspace</span>
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  /* ======================================================================
     MAIN COLLABORATIVE EDITOR ROOM
     ====================================================================== */
  return (
    <div className={`min-h-screen bg-[#f8fafc] flex flex-col antialiased text-slate-800 ${isFullscreen ? 'fixed inset-0 z-50 overflow-hidden' : ''}`}>
      {/* 1. TOP MODULAR HEADER */}
      <DocumentHeader
        documentTitle={documentTitle}
        onTitleChange={handleTitleChange}
        saveStatus={saveStatus}
        onOpenTemplates={() => setShowTemplateModal(true)}
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        isSidebarOpen={isSidebarOpen}
        layoutMode={layoutMode}
        onLayoutModeChange={setLayoutMode}
        onOpenExport={() => setShowExportModal(true)}
        onOpenShare={() => setShowShareModal(true)}
        onOpenProfile={() => setShowProfileModal(true)}
        currentUser={currentUser}
        remotePeers={remotePeers}
        connectionStatus={connectionStatus}
        latencyMs={latencyMs}
        pendingJoinCount={pendingJoinCount}
      />

      {/* Owner notification banner when teammates wait on the group link */}
      {pendingJoinCount > 0 && ownerId === authUser?.id && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-center gap-3 text-xs text-amber-900 font-medium print:hidden">
          <Users className="size-3.5 text-amber-600 shrink-0" />
          <span>
            {pendingJoinCount} {pendingJoinCount === 1 ? 'person is' : 'people are'} waiting to join this room via the group link.
          </span>
          <button
            type="button"
            onClick={() => setShowShareModal(true)}
            className="px-2.5 py-0.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold transition"
          >
            Review Requests
          </button>
        </div>
      )}

      {authError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-700 text-center font-medium">
          Collaboration connection rejected: {authError}. Make sure you are signed in and have access to this document.
        </div>
      )}

      {/* 2. FLOATING ISLAND TOOLBAR */}
      <EditorToolbar
        editor={editor}
        canUndo={canUndo}
        canRedo={canRedo}
        activeState={activeState}
        currentFont={currentFont}
        currentFontSize={currentFontSize}
      />

      {/* 3. CONTEXTUAL SELECTION BUBBLE MENU */}
      <EditorBubbleMenu editor={editor} activeState={activeState} />

      {/* 4. INTERACTIVE SLASH COMMANDS PALETTE */}
      <SlashMenu editor={editor} />

      {/* 5. CONTEXTUAL TABLE FLOATING ACTION BAR */}
      <TableFloatingBar editor={editor} isInsideTable={activeState.isTable} />

      {/* 6. COLLAPSIBLE LEFT SIDEBAR */}
      <EditorSidebar
        editor={editor}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onApplyTemplate={handleApplyTemplate}
      />

      {/* 7. MAIN CANVAS CONTAINER */}
      <EditorCanvas
        editor={editor}
        remoteCursors={[]}
        zoomLevel={zoomLevel}
        layoutMode={layoutMode}
      />

      {/* 8. BOTTOM STATUS BAR */}
      <EditorFooter
        editor={editor}
        zoomLevel={zoomLevel}
        onZoomChange={setZoomLevel}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => setIsFullscreen(!isFullscreen)}
      />

      {/* 9. MODALS & DIALOGS */}
      <TemplatePickerModal
        isOpen={showTemplateModal}
        onClose={() => setShowTemplateModal(false)}
        editor={editor}
        onSelectTemplate={handleApplyTemplate}
      />

      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        editor={editor}
        documentTitle={documentTitle}
      />

      <ShareModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        documentId={documentId}
        documentTitle={documentTitle}
        ownerId={ownerId}
        currentUserId={authUser?.id}
        collaborators={collaborators}
        onCollaboratorsChange={setCollaborators}
        onRequestsUpdated={refreshOwnerJoinCount}
      />

      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        currentUser={currentUser}
        onSaveProfile={(updated) => setProfileOverride((prev) => ({ ...prev, ...updated }))}
      />
    </div>
  );
}
