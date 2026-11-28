import { useEffect, useMemo, useState } from 'react';
import type { HourlyPoint, LanguageCode } from '../types/airQuality';
import { ProvenanceBadge } from './ProvenanceBadge';

interface TrendChartProps {
  points: HourlyPoint[];
  language?: LanguageCode;
}

type MetricKey = 'aqi' | 'pm25' | 'pm10' | 'no2' | 'o3';
type HorizonKey = '24h' | '48h' | '72h' | '7d';

const METRIC_LABELS: Record<MetricKey, { label: string; unit: string; color: string }> = {
  aqi: { label: 'AQI (CPCB Scale)', unit: 'Index', color: '#06B6D4' },
  pm25: { label: 'PM2.5', unit: 'µg/m³', color: '#38BDF8' },
  pm10: { label: 'PM10', unit: 'µg/m³', color: '#3B82F6' },
  no2: { label: 'NO₂', unit: 'µg/m³', color: '#F59E0B' },
  o3: { label: 'O₃', unit: 'µg/m³', color: '#8B5CF6' },
};

export function TrendChart({ points, language = 'en' }: TrendChartProps) {
  const [metric, setMetric] = useState<MetricKey>('aqi');
  const [horizon, setHorizon] = useState<HorizonKey>('24h');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [points]);

  const { visiblePoints, observedSummary, forecastSummary } = useMemo(() => {
    if (!points || points.length === 0) {
      return { visiblePoints: [], observedSummary: null, forecastSummary: null };
    }
    const forecastIdx = points.findIndex((p) => p.provenance === 'FORECAST');
    const pivot = forecastIdx > 0 ? forecastIdx : Math.min(24, points.length);
    const futureHours =
      horizon === '24h' ? 24 : horizon === '48h' ? 48 : horizon === '72h' ? 72 : points.length;
    const startIdx = Math.max(0, pivot - 24);
    const endIdx = Math.min(points.length, pivot + futureHours);
    const rawSlice =
      horizon === '24h'
        ? points.slice(Math.max(0, pivot - 12), Math.min(points.length, pivot + 24))
        : points.slice(startIdx, endIdx);

    const obsPts = rawSlice.filter((p) => p.provenance !== 'FORECAST');
    const fcPts = rawSlice.filter((p) => p.provenance === 'FORECAST');

    const obsStats =
      obsPts.length > 0
        ? {
            count: obsPts.length,
            avg: Math.round(obsPts.reduce((s, p) => s + p[metric], 0) / obsPts.length),
            max: Math.round(Math.max(...obsPts.map((p) => p[metric]))),
          }
        : null;
    const fcStats =
      fcPts.length > 0
        ? {
            count: fcPts.length,
            avg: Math.round(fcPts.reduce((s, p) => s + p[metric], 0) / fcPts.length),
            min: Math.round(Math.min(...fcPts.map((p) => p[metric]))),
            max: Math.round(Math.max(...fcPts.map((p) => p[metric]))),
          }
        : null;

    let sampled = rawSlice;
    if (horizon === '7d' && rawSlice.length > 48) {
      const step = Math.ceil(rawSlice.length / 44);
      sampled = rawSlice.filter((_, idx) => idx % step === 0 || idx === rawSlice.length - 1);
    } else if (horizon === '72h' && rawSlice.length > 42) {
      sampled = rawSlice.filter((_, idx) => idx % 2 === 0 || idx === rawSlice.length - 1);
    } else if (horizon === '48h' && rawSlice.length > 36) {
      sampled = rawSlice.filter((_, idx) => idx < 12 || idx % 2 === 0 || idx === rawSlice.length - 1);
    }

    return {
      visiblePoints: sampled,
      observedSummary: obsStats,
      forecastSummary: fcStats,
    };
  }, [points, horizon, metric]);

  if (!visiblePoints || visiblePoints.length === 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-slate-400">
        {language === 'hi'
          ? 'इस स्थान के लिए प्रति घंटा पूर्वानुमान डेटा उपलब्ध नहीं है।'
          : 'Hourly trend series unavailable for this city.'}
      </div>
    );
  }

  const meta = METRIC_LABELS[metric];
  const values = visiblePoints.map((p) => p[metric]);
  const upperValues =
    metric === 'aqi' ? visiblePoints.map((p) => p.highAqi ?? p.aqi) : values;
  const lowerValues =
    metric === 'aqi' ? visiblePoints.map((p) => p.lowAqi ?? p.aqi) : values;

  const maxVal = Math.max(10, ...upperValues) * 1.1;
  const minVal = Math.max(0, Math.min(...lowerValues) * 0.8);
  const range = Math.max(1, maxVal - minVal);

  const width = 680;
  const height = 220;
  const padLeft = 42;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const coords = visiblePoints.map((pt, i) => {
    const x = padLeft + (i / Math.max(1, visiblePoints.length - 1)) * plotW;
    const y = padTop + plotH - ((pt[metric] - minVal) / range) * plotH;
    const yHigh =
      metric === 'aqi'
        ? padTop + plotH - (((pt.highAqi ?? pt.aqi) - minVal) / range) * plotH
        : y;
    const yLow =
      metric === 'aqi'
        ? padTop + plotH - (((pt.lowAqi ?? pt.aqi) - minVal) / range) * plotH
        : y;
    return { x, y, yHigh, yLow, pt };
  });

  const forecastStartIdx = visiblePoints.findIndex((p) => p.provenance === 'FORECAST');
  const activeIdx =
    hoverIdx !== null && hoverIdx < coords.length
      ? hoverIdx
      : Math.max(0, forecastStartIdx > 0 ? forecastStartIdx - 1 : coords.length - 1);
  const active = coords[activeIdx];

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${padTop + plotH} L ${coords[0].x.toFixed(1)} ${padTop + plotH} Z`;

  const uncertaintyBandPath =
    metric === 'aqi' && coords.length > 1
      ? [
          ...coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.yHigh.toFixed(1)}`),
          ...[...coords]
            .reverse()
            .map((c) => `L ${c.x.toFixed(1)} ${c.yLow.toFixed(1)}`),
          'Z',
        ].join(' ')
      : null;

  const labelStep = Math.max(3, Math.ceil(coords.length / 7));

  return (
    <div>
      {(observedSummary || forecastSummary) && (
        <div className="mb-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs tabular-nums">
          {observedSummary && (
            <div className="px-3 py-2 rounded-lg bg-slate-900/75 border border-slate-800 flex items-center justify-between gap-2">
              <span className="text-slate-400">
                {language === 'hi'
                  ? `ऐतिहासिक अवलोकन (पिछले ${observedSummary.count}h):`
                  : `Historical Window (Past ${observedSummary.count}h):`}
              </span>
              <span className="font-mono font-semibold text-cyan-200">
                Avg {observedSummary.avg} · Peak {observedSummary.max}
              </span>
            </div>
          )}
          {forecastSummary && (
            <div className="px-3 py-2 rounded-lg bg-violet-500/10 border border-violet-500/25 flex items-center justify-between gap-2">
              <span className="text-violet-200">
                {language === 'hi'
                  ? `पूर्वानुमान (${horizon === '7d' ? '7-दिन' : horizon}):`
                  : `Forecast Horizon (${horizon === '7d' ? '7-Day' : horizon}):`}
              </span>
              <span className="font-mono font-semibold text-white">
                Avg {forecastSummary.avg} ({forecastSummary.min}–{forecastSummary.max})
              </span>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-700/70 rounded-lg" role="group" aria-label="Pollutant metric selector">
            {(Object.keys(METRIC_LABELS) as MetricKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                aria-pressed={metric === key}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  metric === key
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {METRIC_LABELS[key].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-violet-500/10 border border-violet-500/25 rounded-lg" role="group" aria-label="Forecast horizon selector">
            {(['24h', '48h', '72h', '7d'] as HorizonKey[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHorizon(h);
                  setHoverIdx(null);
                }}
                aria-pressed={horizon === h}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  horizon === h
                    ? 'bg-violet-500/30 text-violet-100 border border-violet-400/50'
                    : 'text-violet-300/75 hover:text-violet-100'
                }`}
              >
                {h === '7d' ? '7-Day' : h}
              </button>
            ))}
          </div>
        </div>

        {active && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 tabular-nums" aria-live="polite">
            <span className="font-mono text-slate-400">{active.pt.label}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-semibold text-white">
              {active.pt[metric]} {meta.unit}
            </span>
            {metric === 'aqi' && active.pt.lowAqi !== undefined && active.pt.highAqi !== undefined && (
              <span className="text-[11px] text-violet-300 font-mono">
                (Band {active.pt.lowAqi}–{active.pt.highAqi} · ±{active.pt.uncertaintyPct ?? 12}%)
              </span>
            )}
            <ProvenanceBadge provenance={active.pt.provenance} detail={active.pt.confidenceTier} />
          </div>
        )}
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full min-w-[520px] h-56 select-none"
          role="img"
          aria-label={`${meta.label} ${horizon} predictive trajectory chart`}
        >
          <defs>
            <linearGradient id="bwTrendGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={meta.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={meta.color} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padTop + plotH * t;
            const val = Math.round(maxVal - range * t);
            return (
              <g key={t}>
                <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#1E293B" strokeDasharray="3 3" />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                  {val}
                </text>
              </g>
            );
          })}

          {/* Forecast Zone Shaded Backdrop */}
          {forecastStartIdx > 0 && coords[forecastStartIdx] && (
            <g>
              <rect
                x={coords[forecastStartIdx].x}
                y={padTop}
                width={width - padRight - coords[forecastStartIdx].x}
                height={plotH}
                fill="#3B82F6"
                fillOpacity="0.09"
              />
              <line
                x1={coords[forecastStartIdx].x}
                y1={padTop}
                x2={coords[forecastStartIdx].x}
                y2={padTop + plotH}
                stroke="#8B5CF6"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={coords[forecastStartIdx].x + 6}
                y={padTop + 12}
                className="fill-violet-300 text-[10px] font-semibold"
              >
                {language === 'hi' ? `पूर्वानुमान (${horizon})` : `FORECAST (${horizon === '7d' ? '7-Day' : horizon})`}
              </text>
            </g>
          )}

          {/* Uncertainty Ribbon for AQI */}
          {uncertaintyBandPath && (
            <path d={uncertaintyBandPath} fill="#8B5CF6" fillOpacity="0.16" />
          )}

          <path d={areaPath} fill="url(#bwTrendGrad)" />
          <path d={linePath} fill="none" stroke={meta.color} strokeWidth="2.5" strokeLinejoin="round" />

          {/* Active Point Marker */}
          {active && (
            <g>
              <line
                x1={active.x}
                y1={padTop}
                x2={active.x}
                y2={padTop + plotH}
                stroke="#38BDF8"
                strokeOpacity="0.4"
                strokeWidth="1"
              />
              <circle cx={active.x} cy={active.y} r="5" fill="#0B132B" stroke={meta.color} strokeWidth="2.5" />
            </g>
          )}

          {/* X-axis labels */}
          {coords.map((c, idx) =>
            idx % labelStep === 0 || idx === coords.length - 1 ? (
              <text
                key={`${c.pt.isoTime}-${idx}`}
                x={c.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-mono"
              >
                {c.pt.label}
              </text>
            ) : null
          )}

          {/* Hover / Keyboard Focus Hit Targets */}
          {coords.map((c, idx) => (
            <rect
              key={`hit-${c.pt.isoTime}-${idx}`}
              x={c.x - plotW / Math.max(1, coords.length) / 2}
              y={padTop}
              width={plotW / Math.max(1, coords.length)}
              height={plotH}
              fill="transparent"
              tabIndex={0}
              aria-label={`${c.pt.label}: ${c.pt[metric]} ${meta.unit}`}
              onFocus={() => setHoverIdx(idx)}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          ))}
        </svg>
      </div>
      {metric === 'aqi' && (
        <p className="text-[11px] text-slate-400 mt-2">
          {language === 'hi'
            ? 'बैंगनी छायांकित पट्टी पूर्वानुमान अनिश्चितता सीमा (±%) दर्शाती है, जो 24h से 7-दिन तक बढ़ती जाती है।'
            : 'Shaded violet ribbon indicates lead-time uncertainty band (±%), widening from 0–24h (High) through 3-Day and 7-Day horizons.'}
        </p>
      )}
    </div>
  );
}
