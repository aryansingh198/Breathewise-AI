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
  isOffline?: boolean;
  latencyMs?: number;
  attempts?: number;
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

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isTransientHttpStatus(status: number): boolean {
  return status === 500 || status === 502 || status === 503 || status === 504;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function fetchJsonSafe<T>(
  url: string,
  init?: RequestInit & {
    timeoutMs?: number;
    retry?: {
      maxRetries?: number;
      baseDelayMs?: number;
    };
  }
): Promise<SafeApiResponse<T>> {
  const startTime = Date.now();
  const timeoutMs = init?.timeoutMs ?? 60_000;
  const maxRetries = Math.max(0, Math.min(3, init?.retry?.maxRetries ?? 0));
  const baseDelayMs = Math.max(150, init?.retry?.baseDelayMs ?? 600);
  const externalSignal = init?.signal ?? undefined;

  if (externalSignal?.aborted) {
    return {
      ok: false,
      status: 0,
      isAborted: true,
      latencyMs: 0,
      attempts: 0,
      error: 'Request cancelled because a newer selection was initiated.',
    };
  }

  if (isBrowserOffline()) {
    return {
      ok: false,
      status: 0,
      isOffline: true,
      code: 'OFFLINE',
      latencyMs: 0,
      attempts: 0,
      error: 'Device is offline. Network connection unavailable; previous verified results remain preserved.',
    };
  }

  let lastResponse: SafeApiResponse<T> | null = null;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const controller = new AbortController();
    let abortedByTimeout = false;
    let abortedByCaller = false;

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
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt - 1,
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
      const { timeoutMs: _t, retry: _r, ...fetchInit } = init ?? {};
      const res = await fetch(url, {
        ...fetchInit,
        headers: {
          Accept: 'application/json',
          ...(fetchInit?.headers ?? {}),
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
        lastResponse = {
          ok: false,
          status: res.status || 502,
          rateLimit,
          isHtmlFallback: true,
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: `Server returned an HTML document instead of JSON (HTTP ${res.status || '502'}). This typically indicates an API gateway timeout or unmatched route.`,
        };
      } else if (!trimmed) {
        lastResponse = {
          ok: false,
          status: res.status,
          rateLimit,
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: `Server returned an empty response body (HTTP ${res.status}).`,
        };
      } else {
        let parsed: T & {
          error?: string;
          message?: string;
          code?: string;
          retryAfterSeconds?: number;
          attempts?: number;
        };
        try {
          parsed = JSON.parse(trimmed) as T & {
            error?: string;
            message?: string;
            code?: string;
            retryAfterSeconds?: number;
            attempts?: number;
          };

          if (!res.ok) {
            const effectiveRetry = parsed.retryAfterSeconds ?? parsedHeaderRetry;
            lastResponse = {
              ok: false,
              status: res.status,
              data: parsed,
              code: parsed.code,
              retryAfterSeconds: effectiveRetry,
              rateLimit: {
                ...rateLimit,
                retryAfterSeconds: effectiveRetry,
              },
              latencyMs: Math.max(1, Date.now() - startTime),
              attempts: typeof parsed.attempts === 'number' ? Math.max(attempt, parsed.attempts) : attempt,
              error: parsed.error || parsed.message || `API request failed (HTTP ${res.status}).`,
            };
          } else {
            return {
              ok: true,
              status: res.status,
              data: parsed,
              rateLimit,
              latencyMs: Math.max(1, Date.now() - startTime),
              attempts: typeof parsed.attempts === 'number' ? Math.max(attempt, parsed.attempts) : attempt,
            };
          }
        } catch (parseErr) {
          const snippet = trimmed.slice(0, 120).replace(/\s+/g, ' ');
          lastResponse = {
            ok: false,
            status: res.status,
            rateLimit,
            latencyMs: Math.max(1, Date.now() - startTime),
            attempts: attempt,
            error: `Invalid JSON response from server (HTTP ${res.status}): ${
              parseErr instanceof Error ? parseErr.message : 'Parse error'
            }. Payload preview: "${snippet}"`,
          };
        }
      }

      const shouldRetry =
        attempt <= maxRetries &&
        !isBrowserOffline() &&
        (isTransientHttpStatus(lastResponse.status) || Boolean(lastResponse.isHtmlFallback));

      if (!shouldRetry) {
        return lastResponse;
      }
    } catch (err) {
      if (abortedByCaller || externalSignal?.aborted) {
        return {
          ok: false,
          status: 0,
          isAborted: true,
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: 'Request cancelled because a newer selection was initiated.',
        };
      }

      if (isBrowserOffline()) {
        return {
          ok: false,
          status: 0,
          isOffline: true,
          code: 'OFFLINE',
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: 'Device went offline during the request. Reconnect and retry.',
        };
      }

      if (abortedByTimeout || (err instanceof Error && err.name === 'AbortError')) {
        lastResponse = {
          ok: false,
          status: 408,
          isTimeout: true,
          code: 'CLIENT_TIMEOUT',
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: `Request timed out after ${Math.round(timeoutMs / 1000)}s waiting for server response.`,
        };
      } else {
        lastResponse = {
          ok: false,
          status: 0,
          code: 'NETWORK_ERROR',
          latencyMs: Math.max(1, Date.now() - startTime),
          attempts: attempt,
          error: err instanceof Error ? err.message : 'Network connection error.',
        };
      }

      if (attempt > maxRetries || isBrowserOffline()) {
        return lastResponse;
      }
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }

    const delayMs = Math.min(4_000, baseDelayMs * Math.pow(2, attempt - 1) + Math.round(Math.random() * 150));
    try {
      await sleepWithAbort(delayMs, externalSignal);
    } catch {
      return {
        ok: false,
        status: 0,
        isAborted: true,
        latencyMs: Math.max(1, Date.now() - startTime),
        attempts: attempt,
        error: 'Request cancelled during retry backoff.',
      };
    }
  }

  return (
    lastResponse ?? {
      ok: false,
      status: 0,
      latencyMs: Math.max(1, Date.now() - startTime),
      attempts: maxRetries + 1,
      error: 'Request failed after bounded retries.',
    }
  );
}
