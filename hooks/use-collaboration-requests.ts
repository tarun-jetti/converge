'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiFetch, ApiClientError } from '@/lib/api';
import { CollaborationRequest, UserRequestsResponse } from '@/lib/types';

export function useCollaborationRequests(isAuthenticated: boolean) {
  const [incomingInvites, setIncomingInvites] = useState<CollaborationRequest[]>([]);
  const [ownerJoinRequests, setOwnerJoinRequests] = useState<CollaborationRequest[]>([]);
  const [sentRequests, setSentRequests] = useState<CollaborationRequest[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRequests = useCallback(async () => {
    if (!isAuthenticated) {
      setIncomingInvites([]);
      setOwnerJoinRequests([]);
      setSentRequests([]);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<UserRequestsResponse>('/api/documents/requests/all');
      setIncomingInvites(data.incomingInvites || []);
      setOwnerJoinRequests(data.ownerJoinRequests || []);
      setSentRequests(data.sentRequests || []);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load collaboration requests.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void fetchRequests();
      }
    });
    if (!isAuthenticated) {
      return () => {
        active = false;
      };
    }

    const interval = setInterval(() => {
      void fetchRequests();
    }, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [fetchRequests, isAuthenticated]);

  const respondToRequest = useCallback(
    async (requestId: string, action: 'accept' | 'reject') => {
      const res = await apiFetch<{
        status: 'ACCEPTED' | 'REJECTED';
        request: CollaborationRequest;
      }>(`/api/documents/requests/${requestId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });

      await fetchRequests();
      return res;
    },
    [fetchRequests]
  );

  const pendingCount = incomingInvites.length + ownerJoinRequests.length;

  return {
    incomingInvites,
    ownerJoinRequests,
    sentRequests,
    pendingCount,
    isLoading,
    error,
    fetchRequests,
    respondToRequest,
  };
}
