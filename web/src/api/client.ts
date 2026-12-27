import type { AuthResponse } from '@buenprecio/shared';
import { API_BASE } from '@buenprecio/shared';
import { clearSession, loadSession, notify, saveSession, type Session } from './session';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
};

function apiErrorFrom(status: number, data: unknown): ApiError {
  const payload = data as { message?: string; code?: string } | null;
  return new ApiError(status, payload?.message ?? 'Error inesperado', payload?.code);
}

async function rawRequest(path: string, init: RequestInit, session: Session | null) {
  const isForm = init.body instanceof FormData;
  const headers: Record<string, string> = { ...(init.body && !isForm ? { 'content-type': 'application/json' } : {}) };
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
  }
  const res = await fetch(API_BASE + path, { ...init, headers });
  if (res.status === 204) {
    return null;
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw apiErrorFrom(res.status, data);
  }
  return data;
}

async function rawBlobRequest(path: string, session: Session | null): Promise<{ blob: Blob; filename: string | null }> {
  const headers: Record<string, string> = {};
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
  }
  const res = await fetch(API_BASE + path, { headers });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw apiErrorFrom(res.status, data);
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  let filename: string | null = null;
  if (match?.[1]) {
    try {
      filename = decodeURIComponent(match[1]);
    } catch {
      filename = match[1];
    }
  }
  return { blob: await res.blob(), filename };
}

async function tryRefresh(refreshToken: string): Promise<Session | null> {
  try {
    const res = await fetch(API_BASE + '/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as AuthResponse;
    const next: Session = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user,
    };
    saveSession(next);
    notify(next);
    return next;
  } catch {
    return null;
  }
}

function expireSession(): never {
  clearSession();
  notify(null);
  throw new ApiError(401, 'Tu sesión expiró, vuelve a entrar');
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = false } = options;
  const session = auth ? loadSession() : null;
  if (auth && !session) {
    throw new ApiError(401, 'Inicia sesión para continuar');
  }
  const init: RequestInit = {
    method,
    body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
  };
  try {
    return (await rawRequest(path, init, session)) as T;
  } catch (error) {
    if (auth && session && error instanceof ApiError && error.status === 401) {
      const next = await tryRefresh(session.refreshToken);
      if (next) {
        return (await rawRequest(path, init, next)) as T;
      }
      expireSession();
    }
    throw error;
  }
}

/** Descarga un recurso binario del API (PDF, CSV, expedientes) con refresco de sesión. */
export async function apiBlob(path: string, options: { auth?: boolean } = {}): Promise<{ blob: Blob; filename: string | null }> {
  const { auth = false } = options;
  const session = auth ? loadSession() : null;
  if (auth && !session) {
    throw new ApiError(401, 'Inicia sesión para continuar');
  }
  try {
    return await rawBlobRequest(path, session);
  } catch (error) {
    if (auth && session && error instanceof ApiError && error.status === 401) {
      const next = await tryRefresh(session.refreshToken);
      if (next) {
        return await rawBlobRequest(path, next);
      }
      expireSession();
    }
    throw error;
  }
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Descarga un recurso del API autenticado y dispara la descarga en el navegador. */
export async function downloadFromApi(path: string, fallbackName: string): Promise<void> {
  const { blob, filename } = await apiBlob(path, { auth: true });
  triggerDownload(blob, filename ?? fallbackName);
}
