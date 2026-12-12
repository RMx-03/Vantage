import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from './AuthContext';
import * as authClient from '../lib/authClient';
import { readSession, writeSession } from '../lib/sessionState';

function Probe() {
  const { user, loading } = useAuth();
  if (loading) return <p>loading</p>;
  return <p>{user ? `signed-in:${user.email}` : 'signed-out'}</p>;
}

function renderProbe(client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <AuthProvider>
        <Probe />
      </AuthProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  authClient.setAccessToken(null);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('hydration', () => {
  it('signs the user in when the refresh cookie is valid', async () => {
    vi.spyOn(authClient, 'refreshSession').mockResolvedValue('refreshed');
    vi.spyOn(authClient, 'fetchMe').mockResolvedValue({
      id: 'user-1',
      email: 'operator@example.com',
      email_verified: true,
    });

    renderProbe();
    await waitFor(() =>
      expect(screen.getByText('signed-in:operator@example.com')).toBeInTheDocument()
    );
  });

  it('settles signed-out when there is no valid cookie', async () => {
    vi.spyOn(authClient, 'refreshSession').mockResolvedValue('unauthenticated');
    renderProbe();
    await waitFor(() => expect(screen.getByText('signed-out')).toBeInTheDocument());
  });

  it('stops loading even when hydration throws', async () => {
    // A hung loading state locks the user out of the whole application.
    vi.spyOn(authClient, 'refreshSession').mockRejectedValue(new Error('network down'));
    renderProbe();
    await waitFor(() => expect(screen.getByText('signed-out')).toBeInTheDocument());
  });
});

describe('owner-change purge', () => {
  // Every cached query and every per-tab session entry belongs to one owner. Without this,
  // the next user signed into the same browser could be handed the previous user's rows.
  it('drops every cached query when the signed-in owner changes', async () => {
    const client = new QueryClient();
    client.setQueryData(['research-runs', 'user-1'], [{ id: 'run-from-previous-user' }]);
    client.setQueryData(['research-run', 'user-1', 'run-1'], { id: 'detail' });
    client.setQueryData(['experiments', 'user-1'], [{ id: 'experiment-1' }]);
    client.setQueryData(['experiment', 'user-1', 'experiment-1'], { id: 'experiment-1' });

    vi.spyOn(authClient, 'refreshSession').mockResolvedValue('refreshed');
    vi.spyOn(authClient, 'fetchMe').mockResolvedValue({
      id: 'user-2',
      email: 'second@example.com',
      email_verified: true,
    });

    renderProbe(client);
    await waitFor(() =>
      expect(screen.getByText('signed-in:second@example.com')).toBeInTheDocument()
    );
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  function SessionProbe() {
    const { user, loading, refreshUser, signOut } = useAuth();
    if (loading) return <p>loading</p>;
    return (
      <>
        <p>{user ? `signed-in:${user.id}` : 'signed-out'}</p>
        <button onClick={() => void refreshUser()}>refresh</button>
        <button onClick={() => void signOut()}>sign out</button>
      </>
    );
  }

  async function signedInAs(id: string) {
    vi.spyOn(authClient, 'refreshSession').mockResolvedValue('refreshed');
    vi.spyOn(authClient, 'fetchMe').mockResolvedValue({
      id,
      email: `${id}@example.com`,
      email_verified: true,
    });
  }

  function renderSessionProbe() {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <SessionProbe />
        </AuthProvider>
      </QueryClientProvider>
    );
  }

  it("keeps the tab's session state when a reload signs the same owner in", async () => {
    writeSession('last-research-path', 'user-1', '/app/research/run-1');
    await signedInAs('user-1');
    renderSessionProbe();
    await screen.findByText('signed-in:user-1');
    expect(readSession('last-research-path', 'user-1')).toBe('/app/research/run-1');
  });

  it("removes another owner's session state when an owner hydrates after a reload", async () => {
    writeSession('last-research-path', 'user-a', '/app/research/run-a');
    await signedInAs('user-b');
    renderSessionProbe();
    await screen.findByText('signed-in:user-b');
    expect(sessionStorage.getItem('vantage:session:last-research-path')).toBeNull();
  });

  it('moves the session epoch on a sign-out and back in as the same owner', async () => {
    await signedInAs('user-1');
    vi.spyOn(authClient, 'logout').mockResolvedValue();
    const probe = { epoch: () => -1 };
    function EpochProbe() {
      const { sessionEpoch } = useAuth();
      useEffect(() => {
        probe.epoch = sessionEpoch;
      }, [sessionEpoch]);
      return null;
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <SessionProbe />
          <EpochProbe />
        </AuthProvider>
      </QueryClientProvider>
    );
    await screen.findByText('signed-in:user-1');
    const before = probe.epoch();
    fireEvent.click(screen.getByText('sign out'));
    await screen.findByText('signed-out');
    fireEvent.click(screen.getByText('refresh'));
    await screen.findByText('signed-in:user-1');
    expect(probe.epoch()).not.toBe(before);
  });

  it("clears the tab's session state when another owner signs in", async () => {
    await signedInAs('user-1');
    renderSessionProbe();
    await screen.findByText('signed-in:user-1');
    writeSession('last-research-path', 'user-1', '/app/research/run-1');

    await signedInAs('user-2');
    fireEvent.click(screen.getByText('refresh'));
    await screen.findByText('signed-in:user-2');
    expect(sessionStorage.getItem('vantage:session:last-research-path')).toBeNull();
  });

  it("clears the tab's session state on sign-out", async () => {
    await signedInAs('user-1');
    vi.spyOn(authClient, 'logout').mockResolvedValue();
    renderSessionProbe();
    await screen.findByText('signed-in:user-1');
    writeSession('last-research-path', 'user-1', '/app/research/run-1');

    fireEvent.click(screen.getByText('sign out'));
    await screen.findByText('signed-out');
    expect(sessionStorage.getItem('vantage:session:last-research-path')).toBeNull();
  });
});
