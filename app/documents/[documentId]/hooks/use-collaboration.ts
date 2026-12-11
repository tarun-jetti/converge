'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { getAuthToken } from '@/lib/auth-storage';
import { ConnectionStatus, UserProfile } from '../types';

const COLLAB_WS_URL =
  process.env.NEXT_PUBLIC_COLLAB_URL || 'ws://localhost:4001';

const PEER_COLORS = [
  '#4f46e5', // indigo
  '#e11d48', // rose
  '#059669', // emerald
  '#d97706', // amber
  '#0891b2', // cyan
  '#7c3aed', // violet
  '#db2777', // pink
];

export function getColorForUser(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return PEER_COLORS[Math.abs(hash) % PEER_COLORS.length];
}

export function getAvatarText(name?: string | null, contact?: string | null): string {
  const source = (name || contact || 'U').trim();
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
  latencyMs: number | null;
  authError: string | null;
}

export function useCollaboration(
  documentId: string,
  currentUser: { id?: string; name?: string | null; email?: string | null; phone?: string | null } | null,
  enabled: boolean = true
): UseCollaborationResult {
  const ydoc = useMemo(() => new Y.Doc(), [documentId]);

  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [isSynced, setIsSynced] = useState(false);
  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const [remotePeers, setRemotePeers] = useState<UserProfile[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const pendingPingsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    return () => {
      ydoc.destroy();
    };
  }, [ydoc]);

  useEffect(() => {
    const token = getAuthToken();
    if (!enabled || !documentId || documentId === 'default-doc' || !token) {
      return;
    }

    const pendingPings = pendingPingsRef.current;
    pendingPings.clear();
    let isConnected = false;

    const sendPing = (targetProvider: HocuspocusProvider) => {
      if (!isConnected) return;
      const pingId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      if (pendingPings.size > 10) {
        pendingPings.clear();
      }
      pendingPings.set(pingId, performance.now());
      targetProvider.sendStateless(`ping:${pingId}`);
    };

    const collabProvider = new HocuspocusProvider({
      url: COLLAB_WS_URL,
      name: documentId,
      document: ydoc,
      token,
      onStatus: ({ status }) => {
        if (status === 'connected') {
          isConnected = true;
          setConnectionStatus('connected');
          setAuthError(null);
          sendPing(collabProvider);
        } else if (status === 'connecting') {
          isConnected = false;
          setConnectionStatus('connecting');
        } else {
          isConnected = false;
          setConnectionStatus('offline');
          setLatencyMs(null);
        }
      },
      onSynced: ({ state }) => setIsSynced(state),
      onUnsyncedChanges: ({ number }) => setHasUnsyncedChanges(number > 0),
      onAuthenticationFailed: ({ reason }) => {
        setConnectionStatus('offline');
        setLatencyMs(null);
        setAuthError(reason || 'Authentication failed');
      },
      onStateless: ({ payload }) => {
        if (typeof payload === 'string' && payload.startsWith('pong:')) {
          const pingId = payload.slice(5);
          const sentAt = pendingPings.get(pingId);
          if (sentAt !== undefined) {
            pendingPings.delete(pingId);
            const rtt = Math.max(1, Math.round(performance.now() - sentAt));
            setLatencyMs(rtt);
          }
        }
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

    const pingInterval = setInterval(() => sendPing(collabProvider), 4000);
    const initialPingTimer = setTimeout(() => sendPing(collabProvider), 300);

    // Defer provider state assignment slightly out of synchronous effect body
    queueMicrotask(() => {
      setProvider(collabProvider);
      setAuthError(null);
      setIsSynced(false);
      setConnectionStatus('connecting');
    });

    return () => {
      clearInterval(pingInterval);
      clearTimeout(initialPingTimer);
      pendingPings.clear();
      collabProvider.destroy();
      setProvider(null);
      setLatencyMs(null);
    };
  }, [documentId, ydoc, currentUser?.id, enabled]);

  return {
    ydoc,
    provider,
    connectionStatus: enabled ? connectionStatus : 'offline',
    isSynced: enabled ? isSynced : false,
    hasUnsyncedChanges: enabled ? hasUnsyncedChanges : false,
    remotePeers: enabled ? remotePeers : [],
    latencyMs: enabled ? latencyMs : null,
    authError: enabled ? authError : null,
  };
}
