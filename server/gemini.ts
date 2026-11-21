import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return Boolean(key && key.trim().length > 0 && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Configure it in the Secrets panel to enable Gemini AI responses.'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface FormattedGeminiError {
  status: number;
  message: string;
  code: string;
  retryAfterSeconds?: number;
  quotaExhausted?: boolean;
}

function parseRetryDurationToSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Numeric seconds header (e.g. "25")
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Math.ceil(Number(trimmed));
    return val > 0 ? val : undefined;
  }

  // Google RPC duration (e.g. "24s", "24.5s", "1m30s")
  const minSecMatch = /^(?:(\d+)m)?\s*(\d+(?:\.\d+)?)s$/i.exec(trimmed);
  if (minSecMatch) {
    const mins = Number(minSecMatch[1] || 0);
    const secs = Number(minSecMatch[2] || 0);
    const total = Math.ceil(mins * 60 + secs);
    return total > 0 ? total : undefined;
  }

  // HTTP-date format
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const diffSec = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : undefined;
  }

  return undefined;
}

export interface UpstreamRateLimitHeaders {
  remaining?: string;
  limit?: string;
  reset?: string;
  retryAfter?: string;
}

function readHeaderCaseInsensitive(
  source: unknown,
  headerName: string
): string | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const maybeHeaders = source as {
    get?: (k: string) => string | null;
    [key: string]: unknown;
  };
  if (typeof maybeHeaders.get === 'function') {
    const val = maybeHeaders.get(headerName) ?? maybeHeaders.get(headerName.toLowerCase());
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  const target = headerName.toLowerCase();
  for (const [key, value] of Object.entries(maybeHeaders)) {
    if (key.toLowerCase() === target && typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function extractRateLimitHeaders(source: unknown): UpstreamRateLimitHeaders | undefined {
  if (!source || typeof source !== 'object') return undefined;
  const obj = source as {
    sdkHttpResponse?: { headers?: unknown };
    headers?: unknown;
    response?: { headers?: unknown };
    rateLimitHeaders?: UpstreamRateLimitHeaders;
  };

  if (obj.rateLimitHeaders) {
    return obj.rateLimitHeaders;
  }

  const headerBags = [obj.sdkHttpResponse?.headers, obj.headers, obj.response?.headers].filter(Boolean);
  let remaining: string | undefined;
  let limit: string | undefined;
  let reset: string | undefined;
  let retryAfter: string | undefined;

  for (const bag of headerBags) {
    remaining = remaining ?? readHeaderCaseInsensitive(bag, 'x-ratelimit-remaining');
    limit = limit ?? readHeaderCaseInsensitive(bag, 'x-ratelimit-limit');
    reset = reset ?? readHeaderCaseInsensitive(bag, 'x-ratelimit-reset');
    retryAfter = retryAfter ?? readHeaderCaseInsensitive(bag, 'retry-after');
  }

  if (!remaining && !limit && !reset && !retryAfter) {
    return undefined;
  }
  return { remaining, limit, reset, retryAfter };
}

const upstreamRateLimitStore = new WeakMap<object, UpstreamRateLimitHeaders>();

export function attachUpstreamRateLimitHeaders<T extends object>(
  target: T,
  headers?: UpstreamRateLimitHeaders
): T {
  if (headers) {
    upstreamRateLimitStore.set(target, headers);
  }
  return target;
}

export function getUpstreamRateLimitHeaders(source: unknown): UpstreamRateLimitHeaders | undefined {
  if (!source || typeof source !== 'object') return undefined;
  return upstreamRateLimitStore.get(source);
}

export function forwardRateLimitHeaders(
  res: { setHeader: (name: string, value: string) => unknown },
  headers?: UpstreamRateLimitHeaders
): void {
  if (!headers) return;
  if (headers.remaining !== undefined) {
    res.setHeader('x-ratelimit-remaining', headers.remaining);
  }
  if (headers.limit !== undefined) {
    res.setHeader('x-ratelimit-limit', headers.limit);
  }
  if (headers.reset !== undefined) {
    res.setHeader('x-ratelimit-reset', headers.reset);
  }
  if (headers.retryAfter !== undefined) {
    res.setHeader('retry-after', headers.retryAfter);
  }
}

export function extractRetryAfterSeconds(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const errObj = error as {
    retryAfterSeconds?: number;
    headers?: { get?: (k: string) => string | null; [key: string]: unknown };
    response?: { headers?: { get?: (k: string) => string | null } };
    details?: unknown[];
    errorDetails?: unknown[];
    message?: string;
  };

  if (typeof errObj.retryAfterSeconds === 'number' && errObj.retryAfterSeconds > 0) {
    return Math.ceil(errObj.retryAfterSeconds);
  }

  const headerVal =
    errObj.headers?.get?.('retry-after') ??
    errObj.response?.headers?.get?.('retry-after') ??
    (typeof errObj.headers?.['retry-after'] === 'string'
      ? (errObj.headers['retry-after'] as string)
      : undefined);

  if (typeof headerVal === 'string') {
    const parsed = parseRetryDurationToSeconds(headerVal);
    if (parsed) return parsed;
  }

  const detailArrays = [errObj.details, errObj.errorDetails].filter(Array.isArray) as unknown[][];
  for (const arr of detailArrays) {
    for (const item of arr) {
      if (item && typeof item === 'object' && 'retryDelay' in item) {
        const rd = (item as { retryDelay?: unknown }).retryDelay;
        if (typeof rd === 'string') {
          const parsed = parseRetryDurationToSeconds(rd);
          if (parsed) return parsed;
        }
      }
    }
  }

  const msg = errObj.message || '';
  const rpcJsonMatch = /"retryDelay"\s*:\s*"([^"]+)"/i.exec(msg);
  if (rpcJsonMatch) {
    const parsed = parseRetryDurationToSeconds(rpcJsonMatch[1]);
    if (parsed) return parsed;
  }

  const humanMatch = /retry(?:ing)?\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(s|sec|seconds?)/i.exec(msg);
  if (humanMatch) {
    const val = Math.ceil(Number(humanMatch[1]));
    if (val > 0) return val;
  }

  return undefined;
}

export function formatGeminiError(error: unknown): FormattedGeminiError {
  const errObj = error as { status?: number; statusCode?: number; message?: string };
  const rawMessage = errObj?.message || 'Unknown Gemini API error';
  const status = errObj?.statusCode || errObj?.status || 500;
  const retryAfterSeconds = extractRetryAfterSeconds(error);

  if (status === 503 || rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 503,
      code: 'API_KEY_MISSING',
      message: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message: 'Gemini API key was rejected (403/400). Verify the key in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('QUOTA_EXHAUSTED') || status === 429) {
    const waitHint = retryAfterSeconds
      ? ` Upstream suggests waiting ~${retryAfterSeconds}s before retrying.`
      : ' Wait ~30s before retrying or verify API billing tier.';
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      retryAfterSeconds,
      quotaExhausted: true,
      message: `Gemini API rate limit or quota exceeded (429 QUOTA_EXHAUSTED).${waitHint}`,
    };
  }
  if (rawMessage.includes('NOT_FOUND') || status === 404) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `Requested Gemini model (${GEMINI_MODEL}) was not found.`,
    };
  }
  return {
    status: typeof status === 'number' && status >= 400 && status < 600 ? status : 500,
    code: 'GEMINI_UPSTREAM_ERROR',
    retryAfterSeconds,
    message: rawMessage,
  };
}

// Short-TTL verified-response cache (never caches errors or fake responses)
const verifiedGeminiCache = new Map<string, { value: unknown; expiresAt: number }>();
const inFlightGeminiCalls = new Map<string, Promise<unknown>>();

export async function runCachedGeminiCall<T>(
  cacheKey: string,
  fn: () => Promise<T>,
  ttlMs = 30_000
): Promise<T> {
  const now = Date.now();
  const cached = verifiedGeminiCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }
  if (cached && cached.expiresAt <= now) {
    verifiedGeminiCache.delete(cacheKey);
  }

  const inFlight = inFlightGeminiCalls.get(cacheKey);
  if (inFlight) {
    return inFlight as Promise<T>;
  }

  const promise = fn()
    .then((result) => {
      if (verifiedGeminiCache.size > 40) {
        const oldestKey = verifiedGeminiCache.keys().next().value;
        if (oldestKey) verifiedGeminiCache.delete(oldestKey);
      }
      verifiedGeminiCache.set(cacheKey, { value: result, expiresAt: Date.now() + ttlMs });
      return result;
    })
    .finally(() => {
      inFlightGeminiCalls.delete(cacheKey);
    });

  inFlightGeminiCalls.set(cacheKey, promise);
  return promise;
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  let totalWaitedMs = 0;
  const maxTotalWaitMs = 15_000;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const errObj = err as { status?: number; statusCode?: number; message?: string };
      const status = errObj?.statusCode || errObj?.status;
      const msg = errObj?.message || '';
      const isQuota =
        status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('QUOTA_EXHAUSTED');
      const isTransient =
        isQuota ||
        status === 503 ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET');

      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }

      const retryAfterSec = extractRetryAfterSeconds(err);
      const jitter = Math.floor(Math.random() * 350);
      let delayMs = Math.min(8000, 1500 * Math.pow(2, attempt - 1)) + jitter;

      if (retryAfterSec !== undefined) {
        const requestedMs = retryAfterSec * 1000 + jitter;
        // If upstream asks us to wait longer than our bounded HTTP budget, fail fast cleanly
        if (requestedMs > maxTotalWaitMs - totalWaitedMs) {
          throw err;
        }
        delayMs = requestedMs;
      } else if (totalWaitedMs + delayMs > maxTotalWaitMs) {
        throw err;
      }

      totalWaitedMs += delayMs;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}
