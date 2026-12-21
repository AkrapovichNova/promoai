import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setSessionExpiredHandler } from './api';
import { tokenStore } from './storage';
import type { BusinessProfile, Locale, Tokens, User } from './types';

type AuthContextValue = {
  booting: boolean;
  user: User | null;
  hasProfile: boolean;
  locale: Locale;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  setLocale: (locale: Locale) => Promise<void>;
  markProfileSaved: () => void;
  reloadProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [hasProfile, setHasProfile] = useState(false);
  const [locale, setLocaleState] = useState<Locale>('en');

  const loadProfile = useCallback(async () => {
    try {
      const res = await api<{ profile: BusinessProfile | null }>('/business-profile');
      setHasProfile(Boolean(res.profile));
    } catch {
      setHasProfile(false);
    }
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      queryClient.clear();
      setUser(null);
      setHasProfile(false);
    });
    return () => setSessionExpiredHandler(null);
  }, [queryClient]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { accessToken } = await tokenStore.get();
        if (accessToken) {
          const me = await api<{ user: User }>('/auth/me');
          if (!alive) return;
          setUser(me.user);
          setLocaleState(me.user.locale);
          await loadProfile();
        }
      } catch {
        await tokenStore.clear();
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [loadProfile]);

  const afterAuth = useCallback(
    async (res: { user: User } & Tokens) => {
      await tokenStore.set(res.accessToken, res.refreshToken);
      setUser(res.user);
      setLocaleState(res.user.locale);
      await loadProfile();
    },
    [loadProfile],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await api<{ user: User } & Tokens>('/auth/login', {
        method: 'POST',
        body: { email: email.trim().toLowerCase(), password },
        auth: false,
      });
      await afterAuth(res);
    },
    [afterAuth],
  );

  const signUp = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await api<{ user: User } & Tokens>('/auth/register', {
        method: 'POST',
        body: { name: name.trim(), email: email.trim().toLowerCase(), password, locale },
        auth: false,
      });
      await afterAuth(res);
    },
    [afterAuth, locale],
  );

  const signOut = useCallback(async () => {
    try {
      const { refreshToken } = await tokenStore.get();
      if (refreshToken) await api('/auth/logout', { method: 'POST', body: { refreshToken }, auth: false });
    } catch {
      /* the local session is cleared anyway */
    }
    await tokenStore.clear();
    queryClient.clear();
    setUser(null);
    setHasProfile(false);
  }, [queryClient]);

  const setLocale = useCallback(
    async (next: Locale) => {
      setLocaleState(next);
      if (user) {
        try {
          const res = await api<{ user: User }>('/auth/me', { method: 'PATCH', body: { locale: next } });
          setUser(res.user);
        } catch {
          /* keep the local choice; it will be saved on the next change */
        }
      }
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      booting,
      user,
      hasProfile,
      locale,
      signIn,
      signUp,
      signOut,
      setLocale,
      markProfileSaved: () => setHasProfile(true),
      reloadProfile: loadProfile,
    }),
    [booting, user, hasProfile, locale, signIn, signUp, signOut, setLocale, loadProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
