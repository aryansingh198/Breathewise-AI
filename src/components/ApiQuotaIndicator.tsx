import { AlertTriangle, CheckCircle2, Clock3, Gauge, Info } from 'lucide-react';
import type { ApiRateLimitHeaderSnapshot } from '../types/airQuality';

interface ApiQuotaIndicatorProps {
  telemetry: ApiRateLimitHeaderSnapshot | null;
  quotaInfo: { code?: string; retryAfterSeconds?: number } | null;
  isHi?: boolean;
}

function formatResetDisplay(resetRaw: string | null): string {
  if (!resetRaw) return 'Not sent';
  if (/^\d+(\.\d+)?$/.test(resetRaw)) {
    const num = Number(resetRaw);
    // Distinguish Unix epoch seconds (> 1e9) vs delta seconds
    if (num > 1_000_000_000) {
      return new Date(num * 1000).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
    return `${Math.ceil(num)}s`;
  }
  const parsedMs = Date.parse(resetRaw);
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return resetRaw;
}

export function ApiQuotaIndicator({
  telemetry,
  quotaInfo,
  isHi = false,
}: ApiQuotaIndicatorProps) {
  const isQuotaExhausted =
    quotaInfo?.code === 'QUOTA_EXHAUSTED' ||
    telemetry?.httpStatus === 429 ||
    telemetry?.remaining === 0;

  const hasHeader = Boolean(telemetry?.hasRemainingHeader && telemetry.remaining !== null);
  const remaining = hasHeader && telemetry ? (telemetry.remaining as number) : null;
  const effectiveDenominator =
    telemetry?.limit && telemetry.limit > 0
      ? telemetry.limit
      : telemetry?.observedPeakLimit && telemetry.observedPeakLimit > 0
        ? telemetry.observedPeakLimit
        : remaining !== null && remaining > 0
          ? remaining
          : 1;

  const quotaPct =
    isQuotaExhausted
      ? 0
      : remaining !== null
        ? Math.max(0, Math.min(100, Math.round((remaining / effectiveDenominator) * 100)))
        : 0;

  const isLowQuota = hasHeader && !isQuotaExhausted && quotaPct <= 20;
  const isAwaiting = telemetry === null && !isQuotaExhausted;
  const isHeaderMissing = telemetry !== null && !hasHeader && !isQuotaExhausted;

  const retrySeconds = quotaInfo?.retryAfterSeconds ?? telemetry?.retryAfterSeconds;

  const statusMeta = isQuotaExhausted
    ? {
        label: isHi ? '429 कोटा समाप्त' : 'Quota Exhausted (429)',
        badgeClass: 'bg-red-500/15 text-red-300 border-red-500/40',
        barClass: 'bg-red-500',
        Icon: AlertTriangle,
      }
    : isLowQuota
      ? {
          label: isHi ? `कम कोटा चेतावनी (${quotaPct}%)` : `Low Quota (${quotaPct}%)`,
          badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
          barClass: 'bg-amber-500',
          Icon: AlertTriangle,
        }
      : hasHeader
        ? {
            label: isHi ? `सक्रिय (${quotaPct}% शेष)` : `Nominal (${quotaPct}% remaining)`,
            badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
            barClass: 'bg-emerald-400',
            Icon: CheckCircle2,
          }
        : isHeaderMissing
          ? {
              label: isHi
                ? `हेडर अनुपलब्ध (HTTP ${telemetry.httpStatus})`
                : `Header Not Sent (HTTP ${telemetry.httpStatus})`,
              badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
              barClass: 'bg-slate-600',
              Icon: Info,
            }
          : {
              label: isHi ? 'API प्रतिक्रिया की प्रतीक्षा' : 'Awaiting API Response',
              badgeClass: 'bg-slate-800 text-slate-400 border-slate-700',
              barClass: 'bg-slate-600',
              Icon: Clock3,
            };

  const StatusIcon = statusMeta.Icon;

  const ariaValueText = isQuotaExhausted
    ? `Quota exhausted${retrySeconds ? `, retry after ${retrySeconds} seconds` : ''}`
    : hasHeader && remaining !== null
      ? telemetry?.limit
        ? `${remaining} of ${telemetry.limit} requests remaining (${quotaPct}%)`
        : `${remaining} requests remaining (${quotaPct}% of observed session peak ${effectiveDenominator})`
      : isHeaderMissing
        ? `Upstream HTTP ${telemetry?.httpStatus ?? 200} omitted x-ratelimit-remaining header`
        : 'Awaiting first API call to inspect x-ratelimit-remaining header';

  const denominatorLabel =
    telemetry?.limit && telemetry.limit > 0
      ? `/ ${telemetry.limit}`
      : telemetry?.observedPeakLimit && telemetry.observedPeakLimit > 0 && remaining !== null
        ? `/ ${telemetry.observedPeakLimit} (peak)`
        : '';

  return (
    <div
      data-testid="api-quota-indicator"
      className="pt-4 border-t border-slate-800 space-y-2.5"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Gauge className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-200 truncate">
            {isHi
              ? 'API अनुरोध कोटा और दर-सीमा स्थिति'
              : 'API Request Quota & Rate-Limit Status'}
          </span>
          <span className="hidden sm:inline text-[11px] font-mono text-slate-500">
            · x-ratelimit-remaining
          </span>
        </div>

        <span
          data-quota-status={
            isQuotaExhausted
              ? 'exhausted'
              : isLowQuota
                ? 'low'
                : hasHeader
                  ? 'healthy'
                  : isHeaderMissing
                    ? 'missing-header'
                    : 'idle'
          }
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 ${statusMeta.badgeClass}`}
        >
          <StatusIcon className="w-3 h-3 shrink-0" />
          <span>{statusMeta.label}</span>
        </span>
      </div>

      {/* Real-time Rate-Limit Progress Bar */}
      <div className="space-y-1.5">
        <div
          role="progressbar"
          aria-label={
            isHi
              ? 'x-ratelimit-remaining के आधार पर शेष API अनुरोध कोटा'
              : 'Remaining API request quota from x-ratelimit-remaining header'
          }
          aria-valuemin={0}
          aria-valuemax={effectiveDenominator}
          aria-valuenow={isQuotaExhausted ? 0 : remaining ?? 0}
          aria-valuetext={ariaValueText}
          className="w-full h-2.5 rounded-full bg-slate-900 border border-slate-700/80 overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${statusMeta.barClass}`}
            style={{ width: `${quotaPct}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              <span className="text-slate-500">Remaining: </span>
              <strong className="text-white">
                {isQuotaExhausted && !hasHeader
                  ? '0 (HTTP 429)'
                  : remaining !== null
                    ? `${remaining} ${denominatorLabel}`.trim()
                    : isAwaiting
                      ? 'Pending call'
                      : 'Not sent'}
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              <span className="text-slate-500">Limit Header: </span>
              <span className="text-slate-300">
                {telemetry?.limit ? telemetry.limit : 'Not sent'}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              <span className="text-slate-500">
                {retrySeconds ? 'Retry-After: ' : 'Reset: '}
              </span>
              <span className={retrySeconds ? 'text-red-300 font-semibold' : 'text-slate-300'}>
                {retrySeconds ? `${retrySeconds}s` : formatResetDisplay(telemetry?.resetRaw ?? null)}
              </span>
            </span>
          </div>

          {telemetry ? (
            <span className="text-slate-400 whitespace-nowrap">
              {telemetry.endpoint} · HTTP {telemetry.httpStatus} ·{' '}
              {new Date(telemetry.updatedAtIso).toLocaleTimeString()}
            </span>
          ) : (
            <span className="font-sans text-slate-400">
              {isHi
                ? 'वास्तविक x-ratelimit-remaining हेडर प्राप्त करने के लिए कोई एजेंट या वर्कफ़्लो चलाएं।'
                : 'Execute a workflow or standalone agent call to read live x-ratelimit-remaining headers.'}
            </span>
          )}
        </div>

        {isHeaderMissing && (
          <p className="text-[11px] text-slate-400 leading-snug">
            {isHi
              ? 'सर्वर प्रतिक्रिया में x-ratelimit-remaining हेडर शामिल नहीं था; कोई कृत्रिम कोटा संख्या नहीं दिखाई गई है।'
              : 'Latest HTTP response omitted x-ratelimit-remaining — remaining quota cannot be verified from headers alone (no synthetic count shown).'}
          </p>
        )}
      </div>
    </div>
  );
}
