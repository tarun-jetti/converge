'use client';

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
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
import Link from '@tiptap/extension-link';
import Highlight from '@tiptap/extension-highlight';
import { Color } from '@tiptap/extension-color';
import { FontSize as FontSizeExtension } from '../../extentions/font-size';
import { apiFetch } from '@/lib/api';
import { DocumentItem, DocumentCollaborator } from '@/lib/types';
import { useAuth } from '@/hooks/use-auth';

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
  // Resolve initial template if provided in URL
  const initialTemplate = useMemo(() => {
    return initialTemplateId ? getTemplateById(initialTemplateId) : undefined;
  }, [initialTemplateId]);

  // Auth user + Document metadata State
  const { user: authUser } = useAuth();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const [documentTitle, setDocumentTitle] = useState(
    initialTemplate ? initialTemplate.defaultTitle : 'Untitled Document'
  );
  const [ownerId, setOwnerId] = useState<string | undefined>(undefined);
  const [collaborators, setCollaborators] = useState<DocumentCollaborator[]>([]);

  // Sync document metadata (title, owner, collaborators) from server on mount
  useEffect(() => {
    if (!documentId || documentId === 'default-doc') return;
    let isMounted = true;
    apiFetch<{ document: DocumentItem }>(`/api/documents/${documentId}`)
      .then((res) => {
        if (!isMounted || !res?.document) return;
        if (res.document.title) setDocumentTitle(res.document.title);
        setOwnerId(res.document.ownerId);
        if (res.document.collaborators) setCollaborators(res.document.collaborators);
      })
      .catch((err) => {
        // Fallback to local or template title silently
        console.debug('Using local document title:', err?.message || err);
      });
    return () => {
      isMounted = false;
    };
  }, [documentId]);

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
      'Collaborator';
    return {
      id,
      name,
      avatarText:
        profileOverride.avatarText || getAvatarText(name, activeAuthUser?.email),
      color: profileOverride.color || getColorForUser(id),
      role: ownerId && activeAuthUser?.id === ownerId ? 'owner' : 'editor',
    };
  }, [mounted, authUser, ownerId, profileOverride]);

  // Real-time Yjs + Hocuspocus collaboration state
  const {
    ydoc,
    provider,
    connectionStatus,
    isSynced,
    hasUnsyncedChanges,
    remotePeers,
    authError,
  } = useCollaboration(documentId, authUser);

  const hasSeededTemplateRef = useRef(false);
  const saveStatus: 'saved' | 'saving' | 'idle' =
    connectionStatus === 'offline'
      ? 'idle'
      : hasUnsyncedChanges || !isSynced
        ? 'saving'
        : 'saved';

  // TipTap Instance (keep Collaboration + CollaborationCaret wired below!)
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
        Link.configure({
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

  // Reactive Event Hook (selection, transactions)
  const { canUndo, canRedo, activeState, currentFont, currentFontSize } = useEditorEvents(editor);

  // Template insertion handler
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

  return (
    <div className={`min-h-screen bg-[#fafbfc] flex flex-col antialiased text-slate-800 ${isFullscreen ? 'fixed inset-0 z-50 overflow-hidden' : ''}`}>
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
        simulatedLatency={12}
      />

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

      {/* 6. COLLAPSIBLE LEFT SIDEBAR (Outline, Stats, Templates) */}
      <EditorSidebar
        editor={editor}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onApplyTemplate={handleApplyTemplate}
      />

      {/* 7. MAIN CANVAS CONTAINER (Live carets are rendered inline by CollaborationCaret) */}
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
