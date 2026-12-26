import { getAccessToken, refresh } from '../lib/authClient';
import type { PriceWindow, ResearchRun, ResearchRunPage, ResearchSymbol, SafeError } from '../types/research';

export class ApiError extends Error {
  status: number;
  error: SafeError;

  constructor(status: number, error: SafeError) {
    super(error.message);
    this.status = status;
    this.error = error;
    this.name = 'ApiError';
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_URL as string) || '';

const AUTH_REQUIRED: SafeError = {
  code: 'AUTH_REQUIRED',
  message: 'Your session has expired.',
  retryable: false,
};

async function send(path: string, init: RequestInit, token: string): Promise<Response> {
  return fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...init.headers,
    },
  });
}

/** Fetch with the access token, refreshing it once on a 401. */
export async function authorizedFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  let token = getAccessToken();

  if (!token) {
    // No token in memory — a fresh page load, or one that expired. The refresh
    // cookie may still be good.
    if (!(await refresh())) throw new ApiError(401, AUTH_REQUIRED);
    token = getAccessToken();
    if (!token) throw new ApiError(401, AUTH_REQUIRED);
  }

  let response = await send(path, init, token);

  // Exactly one retry. `refresh` is single-flight, so parallel 401s share one
  // rotation rather than racing and tripping reuse detection.
  if (response.status === 401) {
    if (!(await refresh())) throw new ApiError(401, AUTH_REQUIRED);
    const retryToken = getAccessToken();
    if (!retryToken) throw new ApiError(401, AUTH_REQUIRED);
    response = await send(path, init, retryToken);
  }
  return response;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await authorizedFetch(path, init);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) throw apiError(response, body);
  return body as T;
}

export function apiError(response: Response, body: unknown): ApiError {
  const errorBody = body as { detail?: SafeError } | null;
  const errorDetail: SafeError = errorBody?.detail ?? {
    code: 'REQUEST_FAILED',
    message:
      response.statusText || 'An error occurred while communicating with the server.',
    retryable: response.status >= 500,
  };
  return new ApiError(response.status, errorDetail);
}

export const createResearchRun = (symbol: string): Promise<ResearchRun> =>
  request<ResearchRun>('/research-runs', {
    method: 'POST',
    headers: { Prefer: 'respond-async' },
    body: JSON.stringify({ symbol: symbol.trim().toUpperCase() }),
  });

export const getResearchRun = (id: string): Promise<ResearchRun> =>
  request<ResearchRun>(`/research-runs/${id}`);

/** One page of history, newest first; with `symbol`, only the runs whose symbol starts with it. */
export const listResearchRuns = (before?: string, symbol?: string): Promise<ResearchRunPage> =>
  request<ResearchRunPage>(
    `/research-runs?limit=20${before ? `&before=${encodeURIComponent(before)}` : ''}${
      symbol ? `&symbol=${encodeURIComponent(symbol)}` : ''
    }`
  );

/** Every symbol the user has researched, the most recently run first. */
export const listSymbols = (): Promise<ResearchSymbol[]> => request<ResearchSymbol[]>('/research-runs/symbols');

/** The run's stored session window; 404 when the run has no snapshot or is not the caller's. */
export const getPriceWindow = (id: string): Promise<PriceWindow> =>
  request<PriceWindow>(`/research-runs/${id}/price-window`);
