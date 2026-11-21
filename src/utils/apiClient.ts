export interface RateLimitResponseHeaders {
  remaining: number | null;
  limit: number | null;
  resetRaw: string | null;
  retryAfterSeconds?: number;
  hasRemainingHeader: boolean;
  httpStatus: number;
  endpoint: string;
  updatedAtIso: string;
}

export interface SafeApiResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: string;
  retryAfterSeconds?: number;
  rateLimit?: RateLimitResponseHeaders;
  isHtmlFallback?: boolean;
  isTimeout?: boolean;
  isAborted?: boolean;
}

function parseNonNegativeHeaderNumber(val: string | null): number | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function extractRateLimitFromHeaders(
  headers: Headers,
  httpStatus: number,
  endpoint: string,
  parsedHeaderRetry?: number
): RateLimitResponseHeaders {
  const remainingRaw = headers.get('x-ratelimit-remaining');
  const limitRaw = headers.get('x-ratelimit-limit');
  const resetRaw = headers.get('x-ratelimit-reset')?.trim() || null;
  const remaining = parseNonNegativeHeaderNumber(remainingRaw);
  const limit = parseNonNegativeHeaderNumber(limitRaw);

  return {
    remaining,
    limit: limit !== null && limit > 0 ? limit : null,
    resetRaw,
    retryAfterSeconds: parsedHeaderRetry,
    hasRemainingHeader: remaining !== null,
    httpStatus,
    endpoint,
    updatedAtIso: new Date().toISOString(),
  };
}

export async function fetchJsonSafe<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<SafeApiResponse<T>> {
  const timeoutMs = init?.timeoutMs ?? 60_000;
  const controller = new AbortController();
  let abortedByTimeout = false;
  let abortedByCaller = false;

  const externalSignal = init?.signal;
  const onExternalAbort = () => {
    abortedByCaller = true;
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      return {
        ok: false,
        status: 0,
        isAborted: true,
        error: 'Request cancelled because a newer selection was initiated.',
      };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    abortedByTimeout = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const retryAfterHdr = res.headers.get('retry-after');
    const parsedHeaderRetry =
      retryAfterHdr && /^\d+(\.\d+)?$/.test(retryAfterHdr.trim())
        ? Math.ceil(Number(retryAfterHdr.trim()))
        : undefined;
    const rateLimit = extractRateLimitFromHeaders(res.headers, res.status, url, parsedHeaderRetry);
    const rawText = await res.text();
    const trimmed = rawText.trim();
    const looksLikeHtml =
      trimmed.startsWith('<!') ||
      trimmed.toLowerCase().startsWith('<html') ||
      contentType.toLowerCase().includes('text/html');

    if (looksLikeHtml) {
      return {
        ok: false,
        status: res.status || 502,
        rateLimit,
        isHtmlFallback: true,
        error: `Server returned an HTML document instead of JSON (HTTP ${res.status || '502'}). This typically indicates an API gateway timeout or unmatched route.`,
      };
    }

    if (!trimmed) {
      return {
        ok: false,
        status: res.status,
        rateLimit,
        error: `Server returned an empty response body (HTTP ${res.status}).`,
      };
    }

    let parsed: T & { error?: string; message?: string; code?: string; retryAfterSeconds?: number };
    try {
      parsed = JSON.parse(trimmed) as T & {
        error?: string;
        message?: string;
        code?: string;
        retryAfterSeconds?: number;
      };
    } catch (parseErr) {
      const snippet = trimmed.slice(0, 120).replace(/\s+/g, ' ');
      return {
        ok: false,
        status: res.status,
        rateLimit,
        error: `Invalid JSON response from server (HTTP ${res.status}): ${
          parseErr instanceof Error ? parseErr.message : 'Parse error'
        }. Payload preview: "${snippet}"`,
      };
    }

    if (!res.ok) {
      const effectiveRetry = parsed.retryAfterSeconds ?? parsedHeaderRetry;
      return {
        ok: false,
        status: res.status,
        data: parsed,
        code: parsed.code,
        retryAfterSeconds: effectiveRetry,
        rateLimit: {
          ...rateLimit,
          retryAfterSeconds: effectiveRetry,
        },
        error: parsed.error || parsed.message || `API request failed (HTTP ${res.status}).`,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed,
      rateLimit,
    };
  } catch (err) {
    if (abortedByCaller || (externalSignal && externalSignal.aborted)) {
      return {
        ok: false,
        status: 0,
        isAborted: true,
        error: 'Request cancelled because a newer selection was initiated.',
      };
    }
    if (abortedByTimeout || (err instanceof Error && err.name === 'AbortError')) {
      return {
        ok: false,
        status: 408,
        isTimeout: true,
        error: `Request timed out after ${Math.round(timeoutMs / 1000)}s waiting for server response.`,
      };
    }
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Network connection error.',
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
