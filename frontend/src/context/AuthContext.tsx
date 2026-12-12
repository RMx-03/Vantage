import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import * as authClient from '../lib/authClient';
import { clearSession } from '../lib/sessionState';
import type { AuthUser } from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /**
   * Changes on every owner change, including a sign-out and back in as the same owner. An async
   * callback compares it with the value from when it started, to drop a stale session's result.
   */
  sessionEpoch: () => number;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  signIn: async () => {},
  signUp: async () => {},
  signOut: async () => {},
  refreshUser: async () => {},
  sessionEpoch: () => 0,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();
  const ownerIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  // Advanced by every sign-in and sign-out. A hydration that started under an
  // earlier generation is describing a session that no longer exists, and its
  // result must be dropped rather than applied over the newer one.
  const generationRef = useRef(0);
  const epochRef = useRef(0);
  // Re-arms the proactive refresh after a transient failure.
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyUser = useCallback(
    (nextUser: AuthUser | null) => {
      if (!mountedRef.current) return;
      const nextOwnerId = nextUser?.id ?? null;

      if (nextOwnerId !== ownerIdRef.current) {
        // The signed-in owner changed (sign-in, sign-out, account switch). Every cached query
        // belongs to one owner, so drop them all (in-flight fetches are cancelled) before the
        // next owner can render.
        queryClient.clear();
        // Per-tab session state too, except the next owner's own: hydrating from nobody is a
        // reload of the same tab, whose last run and created runs must survive it.
        clearSession(nextOwnerId);
        epochRef.current += 1;
        ownerIdRef.current = nextOwnerId;
      }

      setUser(nextUser);
    },
    [queryClient]
  );

  const hydrate = useCallback(async (): Promise<authClient.RefreshOutcome> => {
    const generation = generationRef.current;
    const stale = () => !mountedRef.current || generation !== generationRef.current;

    let outcome: authClient.RefreshOutcome;
    try {
      outcome = await authClient.refreshSession();
    } catch {
      outcome = 'unavailable';
    }
    if (stale()) return outcome;

    if (outcome === 'unauthenticated') {
      applyUser(null);
      return outcome;
    }
    if (outcome === 'unavailable') {
      // Keep the current user. A network blip or a 5xx says nothing about
      // whether the session is valid, and signing out here would wipe an
      // active user's session and cache on every hiccup.
      return outcome;
    }

    try {
      const me = await authClient.fetchMe();
      if (stale()) return outcome;
      applyUser(me);
      return outcome;
    } catch (error) {
      if (stale()) return 'unavailable';
      if (error instanceof authClient.AuthApiError && error.status === 401) {
        applyUser(null);
        return 'unauthenticated';
      }
      return 'unavailable';
    }
  }, [applyUser]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void hydrate().finally(() => {
      if (mountedRef.current) {
        setLoading(false);
      }
    });
  }, [hydrate]);

  // Proactively refresh shortly before expiry so an active user never sees a
  // request fail. The 401 path in researchRuns.ts remains the safety net.
  useEffect(() => {
    if (!user) return;
    const leadMs = 60_000;
    const delay = Math.max(authClient.accessTokenExpiresAt() - Date.now() - leadMs, 5_000);
    const timer = window.setTimeout(() => {
      void hydrate().then((outcome) => {
        if (outcome === 'unavailable' && mountedRef.current) {
          setRetryNonce((n) => n + 1);
        }
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [user, hydrate, retryNonce]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      generationRef.current += 1;
      await authClient.login(email, password);
      applyUser(await authClient.fetchMe());
    },
    [applyUser]
  );

  const signUp = useCallback(async (email: string, password: string) => {
    await authClient.register(email, password);
  }, []);

  const signOut = useCallback(async () => {
    generationRef.current += 1;
    await authClient.logout();
    applyUser(null);
  }, [applyUser]);

  const refreshUser = useCallback(async () => {
    await hydrate();
  }, [hydrate]);

  const sessionEpoch = useCallback(() => epochRef.current, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, signIn, signUp, signOut, refreshUser, sessionEpoch }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// Convenience hook — import this instead of useContext(AuthContext) directly.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext);
}
