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
  attempts?: number;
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
  const errObj = error as {
    status?: number;
    statusCode?: number;
    code?: string;
    message?: string;
    attempts?: number;
  };
  const rawMessage = errObj?.message || 'Unknown Gemini API error';
  const status = errObj?.statusCode || errObj?.status || 500;
  const retryAfterSeconds = extractRetryAfterSeconds(error);
  const attempts = typeof errObj?.attempts === 'number' ? errObj.attempts : undefined;

  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 503,
      code: 'API_KEY_MISSING',
      attempts,
      message: 'Gemini API key is not configured on the server. AI features require a valid server API key.',
    };
  }
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED') || status === 403) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      attempts,
      message: 'Gemini API key was rejected (403/400). Verify the configured server key.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('QUOTA_EXHAUSTED') || status === 429) {
    const waitHint = retryAfterSeconds
      ? ` Upstream suggests waiting ~${retryAfterSeconds}s before retrying.`
      : ' Wait ~30s before retrying or verify API quota tier.';
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      retryAfterSeconds,
      quotaExhausted: true,
      attempts,
      message: `Gemini API rate limit or quota exceeded (429 QUOTA_EXHAUSTED).${waitHint}`,
    };
  }
  if (
    errObj?.code === 'GEMINI_TIMEOUT' ||
    status === 504 ||
    status === 408 ||
    /timed out|AbortError|ETIMEDOUT/i.test(rawMessage)
  ) {
    return {
      status: 504,
      code: 'GEMINI_TIMEOUT',
      retryAfterSeconds: retryAfterSeconds ?? 5,
      attempts,
      message: `Gemini request timed out before completing (${attempts ? `${attempts} attempt(s)` : 'timeout'}). Retry when ready.`,
    };
  }
  if (errObj?.code === 'GEMINI_INVALID_JSON' || status === 502) {
    return {
      status: 502,
      code: 'GEMINI_INVALID_RESPONSE',
      retryAfterSeconds: retryAfterSeconds ?? 3,
      attempts,
      message: rawMessage || 'Upstream AI returned an unparseable response.',
    };
  }
  if (rawMessage.includes('NOT_FOUND') || status === 404) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      attempts,
      message: `Requested Gemini model (${GEMINI_MODEL}) was not found.`,
    };
  }
  if (status >= 500 || /INTERNAL|500 Internal Server Error/i.test(rawMessage)) {
    return {
      status: typeof status === 'number' && status >= 500 && status < 600 ? status : 500,
      code: 'GEMINI_SERVER_ERROR',
      retryAfterSeconds: retryAfterSeconds ?? 4,
      attempts,
      message: `Gemini upstream server error (HTTP ${status >= 500 && status < 600 ? status : 500}) after ${attempts ?? 1} attempt(s): ${rawMessage}`,
    };
  }
  return {
    status: typeof status === 'number' && status >= 400 && status < 600 ? status : 500,
    code: 'GEMINI_UPSTREAM_ERROR',
    retryAfterSeconds,
    attempts,
    message: rawMessage,
  };
}

export function parseGeminiJsonSafe<T>(rawText: string | undefined, contextLabel = 'Gemini JSON'): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    const err = new Error(`${contextLabel} payload was empty.`) as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 502;
    err.code = 'GEMINI_INVALID_JSON';
    throw err;
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch (parseErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        // fall through to structured 502 error
      }
    }
    const err = new Error(
      `${contextLabel} response was malformed JSON: ${parseErr instanceof Error ? parseErr.message : 'Parse failed'}`
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 502;
    err.code = 'GEMINI_INVALID_JSON';
    throw err;
  }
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

export async function withGeminiTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs = 22_000
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const timeoutErr = new Error(
            `Gemini upstream request timed out after ${Math.round(timeoutMs / 1000)}s.`
          ) as Error & { statusCode?: number; code?: string };
          timeoutErr.statusCode = 504;
          timeoutErr.code = 'GEMINI_TIMEOUT';
          controller.abort(timeoutErr);
          reject(timeoutErr);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface GeminiRetryOptions {
  maxAttempts?: number;
  timeoutMs?: number;
  maxTotalWaitMs?: number;
  baseDelayMs?: number;
}

export interface GeminiRetryMeta<T> {
  value: T;
  attempts: number;
  durationMs: number;
}

function isRetryableGeminiError(err: unknown): { retryable: boolean; isQuota: boolean } {
  const errObj = err as { status?: number; statusCode?: number; code?: string; message?: string };
  const status = errObj?.statusCode || errObj?.status;
  const code = errObj?.code || '';
  const msg = errObj?.message || '';

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    msg.includes('GEMINI_API_KEY is not configured') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED')
  ) {
    return { retryable: false, isQuota: false };
  }

  const isQuota =
    status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('QUOTA_EXHAUSTED');

  const isTransient =
    isQuota ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === 'GEMINI_TIMEOUT' ||
    code === 'GEMINI_INVALID_JSON' ||
    /\b(500|502|503|504)\b|UNAVAILABLE|INTERNAL|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|AbortError/i.test(
      msg
    );

  return { retryable: isTransient, isQuota };
}

export async function withGeminiRetryMeta<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: GeminiRetryOptions = {}
): Promise<GeminiRetryMeta<T>> {
  const maxAttempts = Math.max(1, Math.min(4, options.maxAttempts ?? 3));
  const timeoutMs = options.timeoutMs ?? 22_000;
  const maxTotalWaitMs = options.maxTotalWaitMs ?? 12_000;
  const baseDelayMs = options.baseDelayMs ?? 1000;

  const overallStart = Date.now();
  let lastError: unknown;
  let totalWaitedMs = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await withGeminiTimeout(fn, timeoutMs);
      return {
        value,
        attempts: attempt,
        durationMs: Math.max(1, Date.now() - overallStart),
      };
    } catch (err) {
      lastError = err;
      if (err && typeof err === 'object') {
        (err as { attempts?: number }).attempts = attempt;
      }

      const { retryable } = isRetryableGeminiError(err);
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }

      const retryAfterSec = extractRetryAfterSeconds(err);
      const jitter = Math.floor(Math.random() * 350);
      let delayMs = Math.min(6000, baseDelayMs * Math.pow(2, attempt - 1)) + jitter;

      if (retryAfterSec !== undefined) {
        const requestedMs = retryAfterSec * 1000 + jitter;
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

export async function withGeminiRetry<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  maxAttemptsOrOptions: number | GeminiRetryOptions = 3
): Promise<T> {
  const opts =
    typeof maxAttemptsOrOptions === 'number'
      ? { maxAttempts: maxAttemptsOrOptions }
      : maxAttemptsOrOptions;
  const meta = await withGeminiRetryMeta(fn, opts);
  return meta.value;
}
