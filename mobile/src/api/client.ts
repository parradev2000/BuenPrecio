import type { AuthResponse } from '@buenprecio/shared';
import { API_BASE } from '../config';
import { clearSession, loadSession, saveSession, type Session } from './session';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  auth?: boolean;
  timeout?: number;
  contentType?: string;
};

async function rawRequest(
  path: string,
  init: RequestInit,
  session: Session | null,
  timeout?: number,
  contentType?: string,
) {
  const isForm = init.body instanceof FormData;
  const headers: Record<string, string> = {};
  if (contentType) {
    headers['content-type'] = contentType;
  } else if (init.body && !isForm) {
    headers['content-type'] = 'application/json';
  }
  if (session) {
    headers.authorization = `Bearer ${session.accessToken}`;
  }
  const controller = timeout && timeout > 0 ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : undefined;
  try {
    const res = await fetch(API_BASE + path, { ...init, headers, signal: controller?.signal ?? init.signal });
    if (res.status === 204) {
      return null;
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiError(res.status, (data as { message?: string } | null)?.message ?? 'Error inesperado');
    }
    return data;
  } catch (error) {
    if (controller?.signal.aborted) {
      throw new ApiError(408, 'La petición tardó demasiado (timeout). Revisa la conexión e inténtalo de nuevo');
    }
    throw error;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

const isBinaryBody = (body: unknown): boolean =>
  body instanceof ArrayBuffer || ArrayBuffer.isView(body) || body instanceof Blob;

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = false, timeout, contentType } = options;
  const session = auth ? await loadSession() : null;
  if (auth && !session) {
    throw new ApiError(401, 'Inicia sesión para continuar');
  }
  const isForm = body instanceof FormData;
  const init: RequestInit = {
    method,
    body:
      body !== undefined
        ? isForm
          ? (body as unknown as BodyInit)
          : isBinaryBody(body)
            ? (body as BodyInit)
            : JSON.stringify(body)
        : undefined,
  };
  try {
    return (await rawRequest(path, init, session, timeout, contentType)) as T;
  } catch (error) {
    if (auth && session && error instanceof ApiError && error.status === 401) {
      const next = await tryRefresh(session.refreshToken);
      if (next) {
        return (await rawRequest(path, init, next, timeout, contentType)) as T;
      }
      await clearSession();
      throw new ApiError(401, 'Tu sesión expiró, vuelve a entrar');
    }
    throw error;
  }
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
    await saveSession(next);
    return next;
  } catch {
    return null;
  }
}