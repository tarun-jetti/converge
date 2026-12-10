'use client';

import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { getAuthToken } from '@/lib/auth-storage';
import { ConnectionStatus, UserProfile } from '../types';

const COLLAB_WS_URL =
  process.env.NEXT_PUBLIC_COLLAB_URL || 'ws://localhost:4001';

const PEER_COLORS = [
  '#6366f1', // indigo
  '#f43f5e', // rose
  '#10b981', // emerald
  '#f59e0b', // amber
  '#06b6d4', // cyan
  '#8b5cf6', // violet
  '#ec4899', // pink
];

export function getColorForUser(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length];
}

export function getAvatarText(name?: string | null, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export interface UseCollaborationResult {
  ydoc: Y.Doc;
  provider: HocuspocusProvider | null;
  connectionStatus: ConnectionStatus;
  isSynced: boolean;
  hasUnsyncedChanges: boolean;
  remotePeers: UserProfile[];
  authError: string | null;
}

export function useCollaboration(
  documentId: string,
  currentUser: { id?: string; name?: string | null; email?: string } | null
): UseCollaborationResult {
  // Fresh Y.Doc per documentId
  const ydoc = useMemo(() => new Y.Doc(), [documentId]);

  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [isSynced, setIsSynced] = useState(false);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const [remotePeers, setRemotePeers] = useState<UserProfile[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      ydoc.destroy();
    };
  }, [ydoc]);

  useEffect(() => {
    const token = getAuthToken();
    if (!documentId || documentId === 'default-doc' || !token) {
      setConnectionStatus('offline');
      return;
    }

    setAuthError(null);
    setIsSynced(false);
    setConnectionStatus('connecting');

    const collabProvider = new HocuspocusProvider({
      url: COLLAB_WS_URL,
      name: documentId,
      document: ydoc,
      token,
      onStatus: ({ status }) => {
        if (status === 'connected') {
          setConnectionStatus('connected');
        } else if (status === 'connecting') {
          setConnectionStatus('connecting');
        } else {
          setConnectionStatus('offline');
        }
      },
      onSynced: ({ state }) => setIsSynced(state),
      onUnsyncedChanges: ({ number }) => setHasUnsyncedChanges(number > 0),
      onAuthenticationFailed: ({ reason }) =>{
        setConnectionStatus('offline');
        setAuthError(reason || 'Authentication failed');
      },  
      onAwarenessChange: ({ states }) => {
        const remoteStates = states.filter(
          (state) => state.clientId !== ydoc.clientID && state.user
        );
        const peers = remoteStates.map((state) => ({
          id: `${state.user!.id || 'peer'}-${state.clientId}`,
          name: String(state.user!.name || state.user!.email || 'Collaborator'),
          avatarText: getAvatarText(state.user!.name, state.user!.email),
          role: 'editor' as const,
          color: state.user!.color || getColorForUser(state.user!.id || String(state.clientId)),
        }));
        setRemotePeers(peers);
      },
    });

    setProvider(collabProvider);
    return () => {
      collabProvider.destroy();
      setProvider(null);
    };
  }, [documentId, ydoc, currentUser?.id]);

  return {
    ydoc,
    provider,
    connectionStatus,
    isSynced,
    hasUnsyncedChanges,
    remotePeers,
    authError,
  };
}
