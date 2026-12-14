export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

function getCookie(name: string): string | undefined {
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return undefined;
}

let refreshPromise: Promise<boolean> | null = null;
let lastImageRefreshAt = 0;

async function attemptRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

/**
 * Deduplicated, throttled session refresh for <img> / <video> elements that cannot
 * intercept 401 responses directly like `apiFetch` does.
 */
export async function refreshSessionIfNeeded(): Promise<boolean> {
  const now = Date.now();
  if (now - lastImageRefreshAt < 15_000) {
    return refreshPromise ?? false;
  }
  lastImageRefreshAt = now;
  return attemptRefresh();
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  retryOnAuth = true,
  coldStartRetriesLeft = 1,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCookie('drivelens_csrf');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  const timeoutController = !options.signal ? new AbortController() : null;
  const timeoutId = timeoutController
    ? window.setTimeout(() => timeoutController.abort(), 30_000)
    : undefined;

  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: 'include',
      signal: options.signal ?? timeoutController?.signal,
    });
  } catch (err) {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    // Retry once on transient network blip during cold start for idempotent GETs
    if (method === 'GET' && coldStartRetriesLeft > 0 && !options.signal?.aborted) {
      await new Promise((r) => setTimeout(r, 1200));
      return apiFetch<T>(url, options, retryOnAuth, coldStartRetriesLeft - 1);
    }
    throw err;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }

  // Handle Render cold-start 502/503/504 briefly on safe GET requests
  if (
    method === 'GET' &&
    coldStartRetriesLeft > 0 &&
    (res.status === 502 || res.status === 503 || res.status === 504)
  ) {
    await new Promise((r) => setTimeout(r, 1500));
    return apiFetch<T>(url, options, retryOnAuth, coldStartRetriesLeft - 1);
  }

  if (res.status === 401 && retryOnAuth && !url.startsWith('/api/auth/')) {
    const refreshed = await attemptRefresh();
    if (refreshed) {
      return apiFetch<T>(url, options, false, coldStartRetriesLeft);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(
      res.status,
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed with status ${res.status}`,
      err?.details,
    );
  }

  return data as T;
}
