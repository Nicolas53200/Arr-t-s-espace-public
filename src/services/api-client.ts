// Client HTTP générique pour l'API backend
// Gère l'authentification, le tenant, et les erreurs HTTP standardisées.

import { ENV } from "@/config/env";

// ---------------------------------------------------------------------------
// Erreurs personnalisées
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Accès interdit") {
    super(message, 403);
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends ApiError {
  constructor(message = "Ressource non trouvée") {
    super(message, 404);
    this.name = "NotFoundError";
  }
}

export class ServerError extends ApiError {
  constructor(message = "Erreur interne du serveur") {
    super(message, 500);
    this.name = "ServerError";
  }
}

// ---------------------------------------------------------------------------
// Stockage local du token et du tenantId
// ---------------------------------------------------------------------------

const STORAGE_TOKEN_KEY = "auth_token";
const STORAGE_TENANT_KEY = "tenant_id";
const PLATFORM_TOKEN_KEY = "platform_token";

function getStoredToken(): string | null {
  return localStorage.getItem(STORAGE_TOKEN_KEY);
}

function getStoredTenantId(): string | null {
  return localStorage.getItem(STORAGE_TENANT_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(STORAGE_TOKEN_KEY, token);
}

export function setTenantId(id: string): void {
  localStorage.setItem(STORAGE_TENANT_KEY, id);
}

export function clearAuth(): void {
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_TENANT_KEY);
}

export function setPlatformToken(token: string): void {
  localStorage.setItem(PLATFORM_TOKEN_KEY, token);
}

export function clearPlatformAuth(): void {
  localStorage.removeItem(PLATFORM_TOKEN_KEY);
}

// ---------------------------------------------------------------------------
// Client API
// ---------------------------------------------------------------------------

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  params?: Record<string, string | undefined>;
  signal?: AbortSignal;
}

function buildUrl(path: string, params?: Record<string, string | undefined>): string {
  const url = new URL(`${ENV.API_URL}${path}`, window.location.origin);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") {
        url.searchParams.set(key, value);
      }
    }
  }
  return url.toString();
}

function buildHeaders(path: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const isPlatform = path.startsWith("/platform/");
  const token = isPlatform ? localStorage.getItem(PLATFORM_TOKEN_KEY) : getStoredToken();
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const tenantId = isPlatform ? null : getStoredTenantId();
  if (tenantId) {
    headers["X-Tenant-ID"] = tenantId;
  }
  return headers;
}

async function handleResponse<T>(
  response: Response,
  options: { redirectOnUnauthorized?: boolean } = {},
): Promise<T> {
  if (response.status === 401) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    if (options.redirectOnUnauthorized !== false) {
      if (window.location.pathname.startsWith("/super-admin") || window.location.pathname === "/platform/login") {
        clearPlatformAuth();
        if (window.location.pathname !== "/platform/login") window.location.href = "/platform/login";
      } else {
        clearAuth();
        if (window.location.pathname !== "/login") window.location.href = "/login";
      }
    }
    throw new ApiError(body?.error || "Non authentifié", 401, body);
  }

  if (response.status === 403) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new ForbiddenError(body?.error || "Accès interdit");
  }

  if (response.status === 404) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new NotFoundError(body?.error || "Ressource non trouvée");
  }

  if (response.status >= 500) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new ServerError(body?.error || "Erreur interne du serveur");
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new ApiError(
      body?.error || `HTTP ${response.status}: ${response.statusText}`,
      response.status,
      body,
    );
  }

  return response.json() as Promise<T>;
}

async function request<T>(
  method: HttpMethod,
  path: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const url = buildUrl(path, options?.params);
  const init: RequestInit = {
    method,
    headers: buildHeaders(path),
    signal: options?.signal,
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(url, init);
  return handleResponse<T>(response, {
    // A bad password is a normal login response; it should be shown on the
    // login screen rather than triggering a navigation back to that screen.
    redirectOnUnauthorized: path !== "/auth/login" && path !== "/platform/auth/login",
  });
}

export const apiClient = {
  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return request<T>("GET", path, undefined, options);
  },

  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>("POST", path, body, options);
  },

  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>("PUT", path, body, options);
  },

  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>("PATCH", path, body, options);
  },

  delete<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>("DELETE", path, body, options);
  },

  /** Téléchargement binaire (PDF, CSV, etc.) */
  async getBlob(path: string, options?: RequestOptions): Promise<Blob> {
    const url = buildUrl(path, options?.params);
    const response = await fetch(url, {
      method: "GET",
      headers: buildHeaders(path),
      signal: options?.signal,
    });

    if (!response.ok) {
      await handleResponse<never>(response);
    }

    return response.blob();
  },
};

// ---------------------------------------------------------------------------
// Utilitaire mock (conservé pour compatibilité)
// ---------------------------------------------------------------------------

export async function mockDelay(ms = 150): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
