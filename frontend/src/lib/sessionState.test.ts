import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { clearSession, readSession, useSessionValue, writeSession } from './sessionState';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('sessionState', () => {
  it('round-trips a value for its owner and removes it on undefined', () => {
    writeSession('k', 'user-a', ['r2', 'r1']);
    expect(readSession('k', 'user-a')).toEqual(['r2', 'r1']);
    writeSession('k', 'user-a', undefined);
    expect(readSession('k', 'user-a')).toBeUndefined();
    expect(sessionStorage.getItem('vantage:session:k')).toBeNull();
  });

  it('never hands one owner a value another owner stored', () => {
    writeSession('k', 'user-a', '/app/research/run-a');
    expect(readSession('k', 'user-b')).toBeUndefined();
    expect(readSession('k', null)).toBeUndefined();
  });

  it('reads malformed or untagged entries as undefined', () => {
    sessionStorage.setItem('vantage:session:k', 'not json');
    expect(readSession('k', 'user-a')).toBeUndefined();
    sessionStorage.setItem('vantage:session:k', '"bare"');
    expect(readSession('k', 'user-a')).toBeUndefined();
  });

  it('swallows storage errors', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => writeSession('k', 'user-a', 1)).not.toThrow();
    expect(readSession('k', 'user-a')).toBeUndefined();
  });

  it('clears only its own keys', () => {
    writeSession('a', 'user-a', 1);
    writeSession('b', 'user-a', 2);
    sessionStorage.setItem('other', 'keep');
    clearSession();
    expect(sessionStorage.getItem('vantage:session:a')).toBeNull();
    expect(sessionStorage.getItem('vantage:session:b')).toBeNull();
    expect(sessionStorage.getItem('other')).toBe('keep');
  });

  it("keeps only the named owner's entries", () => {
    writeSession('a', 'user-a', 1);
    writeSession('b', 'user-b', 2);
    sessionStorage.setItem('vantage:session:c', 'not json');
    clearSession('user-b');
    expect(readSession('a', 'user-a')).toBeUndefined();
    expect(readSession('b', 'user-b')).toBe(2);
    expect(sessionStorage.getItem('vantage:session:c')).toBeNull();
  });

  it('re-renders subscribers on a write and keeps a stable value between writes', () => {
    const { result, rerender } = renderHook(() => useSessionValue<string[]>('k', 'user-a'));
    expect(result.current).toBeUndefined();
    act(() => writeSession('k', 'user-a', ['r1']));
    const first = result.current;
    expect(first).toEqual(['r1']);
    rerender();
    expect(result.current).toBe(first);
    act(() => clearSession());
    expect(result.current).toBeUndefined();
  });
});
