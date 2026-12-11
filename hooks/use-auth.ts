'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  User,
  AuthResponse,
  OtpRequestResponse,
  OtpVerifyResponse,
} from '@/lib/types';
import { getAuthToken, getAuthUser, setAuth, clearAuth, onAuthChange } from '@/lib/auth-storage';
import { apiFetch, ApiClientError } from '@/lib/api';

export function useAuth() {
  const [user, setUser] = useState<User | null>(() => getAuthUser());
  const [token, setToken] = useState<string | null>(() => getAuthToken());
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Synchronize state with reactive storage events
  useEffect(() => {
    const unsubscribe = onAuthChange(({ token: nextToken, user: nextUser }) => {
      setToken(nextToken);
      setUser(nextUser);
    });

    return unsubscribe;
  }, []);

  // Validate token against /api/auth/me when token changes
  useEffect(() => {
    if (!token) return;
    let active = true;

    apiFetch<{ user: User }>('/api/auth/me', { token })
      .then((data) => {
        if (active) {
          setUser(data.user);
          setAuth(token, data.user);
        }
      })
      .catch(() => {
        if (active) {
          clearAuth();
          setUser(null);
          setToken(null);
        }
      });

    return () => {
      active = false;
    };
  }, [token]);

  const refreshUser = useCallback(async () => {
    const currentToken = getAuthToken();
    if (!currentToken) {
      setUser(null);
      setToken(null);
      return;
    }
    try {
      const data = await apiFetch<{ user: User }>('/api/auth/me', { token: currentToken });
      setUser(data.user);
      setAuth(currentToken, data.user);
    } catch {
      clearAuth();
      setUser(null);
      setToken(null);
    }
  }, []);

  const login = async (identifier: string, password: string): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setAuth(data.token, data.user);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Login failed. Please check your credentials.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const requestSignupOtp = async (identifier: string): Promise<OtpRequestResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      return await apiFetch<OtpRequestResponse>('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not send verification code.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const verifySignupOtp = async (
    identifier: string,
    otp: string
  ): Promise<OtpVerifyResponse> => {
    setIsLoading(true);
    setError(null);
    try {
      return await apiFetch<OtpVerifyResponse>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ identifier, otp }),
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Invalid verification code.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    verificationToken: string,
    password: string,
    name: string
  ): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ verificationToken, password, name }),
      });
      setAuth(data.token, data.user);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Registration failed. Please try again.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const updateProfile = async (updates: {
    name?: string;
    avatarColor?: string;
  }): Promise<User> => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      const currentToken = getAuthToken();
      if (currentToken) {
        setAuth(currentToken, data.user);
      }
      setUser(data.user);
      return data.user;
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to update profile.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<void> => {
    setIsLoading(true);
    setError(null);
    try {
      await apiFetch<{ message: string }>('/api/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to change password.';
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = (): void => {
    clearAuth();
    setUser(null);
    setToken(null);
  };

  return {
    user,
    token,
    isAuthenticated: Boolean(token && user),
    isLoading,
    error,
    login,
    requestSignupOtp,
    verifySignupOtp,
    register,
    updateProfile,
    changePassword,
    logout,
    refreshUser,
  };
}
