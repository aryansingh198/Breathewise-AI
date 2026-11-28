import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Calculator,
  CheckCircle2,
  Download,
  FileText,
  Flame,
  Globe2,
  Printer,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type {
  CityAirSnapshot,
  CityProfile,
  EcoMission,
  GlobalRankingsResponse,
  LanguageCode,
  ScreenId,
} from '../types/airQuality';
import { getCpcbStyling } from '../utils/cpcb';

interface ImpactDashboardProps {
  snapshot: CityAirSnapshot | null;
  missions: EcoMission[];
  onToggleMission: (id: string) => void;
  language?: LanguageCode;
  onOpenDailyBrief?: () => void;
  globalRankings?: GlobalRankingsResponse | null;
  rankingsLoading?: boolean;
  rankingsError?: string | null;
  onRefreshRankings?: () => void;
  onSelectCity?: (city: CityProfile) => void;
  onNavigate?: (screen: ScreenId) => void;
}

const WEEKLY_SERIES = [
  { day: 'Mon', co2Kg: 3.1, pmMg: 16 },
  { day: 'Tue', co2Kg: 4.2, pmMg: 21 },
  { day: 'Wed', co2Kg: 2.8, pmMg: 14 },
  { day: 'Thu', co2Kg: 5.0, pmMg: 26 },
  { day: 'Fri', co2Kg: 3.8, pmMg: 19 },
  { day: 'Sat', co2Kg: 2.4, pmMg: 11 },
];

const EMISSION_FACTORS = [
  { label: 'Petrol Hatchback', value: '148 g CO₂e/km' },
  { label: 'Diesel SUV', value: '215 g CO₂e/km' },
  { label: 'Shared EV / E-Auto', value: '62 g CO₂e/km' },
  { label: 'Metro / Electric Rail', value: '28 g CO₂e/km' },
  { label: 'India CEA Grid Factor', value: '0.716 kg CO₂e/kWh' },
];

export function ImpactDashboard({
  snapshot,
  missions,
  onToggleMission,
  language = 'en',
  onOpenDailyBrief,
  globalRankings = null,
  rankingsLoading = false,
  rankingsError = null,
  onRefreshRankings,
  onSelectCity,
  onNavigate,
}: ImpactDashboardProps) {
  const isHi = language === 'hi';
  const [regionFilter, setRegionFilter] = useState<'all' | 'india' | 'global'>('all');
  const [sortBy, setSortBy] = useState<'aqi-desc' | 'aqi-asc' | 'pm25-desc'>('aqi-desc');
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const completed = missions.filter((m) => m.completed);
  const todayCo2 = Number(completed.reduce((s, m) => s + m.estimatedCo2SavedKg, 0).toFixed(1));
  const todayPmMg = Number(completed.reduce((s, m) => s + m.estimatedPm25AvoidedMg, 0).toFixed(1));

  const fullWeek = [...WEEKLY_SERIES, { day: isHi ? 'आज' : 'Today', co2Kg: todayCo2, pmMg: todayPmMg }];
  const weeklyTotalCo2 = Number(fullWeek.reduce((s, d) => s + d.co2Kg, 0).toFixed(1));
  const weeklyTotalPm = Number(fullWeek.reduce((s, d) => s + d.pmMg, 0).toFixed(1));
  const maxCo2 = Math.max(5, ...fullWeek.map((d) => d.co2Kg));

  const achievements = [
    {
      title: isHi ? 'स्वच्छ यात्री' : 'Clean Commuter',
      criterion: isHi ? 'कम से कम 1 कम-उत्सर्जन यात्रा मिशन पूरा करें' : 'Complete at least 1 low-emission commute mission',
      unlocked: completed.some((m) => m.category === 'commute'),
    },
    {
      title: isHi ? 'वेंटिलेशन रणनीतिकार' : 'Ventilation Strategist',
      criterion: isHi ? 'कम से कम 1 इनडोर या ऊर्जा मिशन पूरा करें' : 'Complete at least 1 indoor or energy mission',
      unlocked: completed.some((m) => m.category === 'energy' || m.category === 'household'),
    },
    {
      title: isHi ? 'दैनिक कार्बन रक्षक' : 'Daily Carbon Saver',
      criterion: isHi ? 'आज >= 3.0 kg अनुमानित CO₂e बचाएं' : 'Reach >= 3.0 kg estimated CO₂e avoided today',
      unlocked: todayCo2 >= 3.0,
    },
    {
      title: isHi ? 'पूर्ण स्वच्छ-वायु अभियान' : 'Full Clean-Air Sweep',
      criterion: isHi ? 'एक दिन में 4+ मिशन पूरे करें' : 'Complete 4+ missions in a single day',
      unlocked: completed.length >= 4,
    },
  ];

  const filteredRankings = useMemo(() => {
    const raw = globalRankings?.items ?? [];
    const byRegion = raw.filter((item) => {
      const isIndia = (item.city.country || 'India') === 'India';
      if (regionFilter === 'india') return isIndia;
      if (regionFilter === 'global') return !isIndia;
      return true;
    });

    return [...byRegion].sort((a, b) => {
      if (a.aqi === null && b.aqi === null) return 0;
      if (a.aqi === null) return 1;
      if (b.aqi === null) return -1;
      if (sortBy === 'aqi-asc') return a.aqi - b.aqi;
      if (sortBy === 'pm25-desc') return (b.pm25 ?? -1) - (a.pm25 ?? -1);
      return b.aqi - a.aqi;
    });
  }, [globalRankings, regionFilter, sortBy]);

  const hotspots = useMemo(() => {
    return (globalRankings?.items ?? [])
      .filter((i) => i.aqi !== null)
      .sort((a, b) => (b.aqi ?? 0) - (a.aqi ?? 0))
      .slice(0, 3);
  }, [globalRankings]);

  const effectiveCompareIds = useMemo(() => {
    if (compareIds.length > 0) return compareIds;
    return filteredRankings.slice(0, 3).map((i) => i.city.id);
  }, [compareIds, filteredRankings]);

  const comparedItems = useMemo(() => {
    const pool = globalRankings?.items ?? [];
    return effectiveCompareIds
      .map((id) => pool.find((p) => p.city.id === id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [effectiveCompareIds, globalRankings]);

  function toggleCompareCity(cityId: string) {
    setCompareIds((prev) => {
      const base = prev.length > 0 ? prev : filteredRankings.slice(0, 3).map((i) => i.city.id);
      if (base.includes(cityId)) {
        const next = base.filter((id) => id !== cityId);
        return next.length > 0 ? next : [cityId];
      }
      return [...base.slice(-2), cityId];
    });
  }

  function escapeCsvCell(val: string | number | null | undefined): string {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  }

  function handleExportCsv() {
    const rows = [
      ['Day', 'Estimated CO2e Avoided (kg)', 'Estimated PM2.5 Avoided (mg)', 'Provenance'],
      ...fullWeek.map((d) => [
        d.day,
        String(d.co2Kg),
        String(d.pmMg),
        d.day === 'Today' || d.day === 'आज' ? 'ESTIMATE (Session)' : 'DEMO DATA (Sample Week)',
      ]),
    ];
    const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breathewise-impact-${snapshot?.city.id ?? 'city'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleExportRankingsCsv() {
    if (filteredRankings.length === 0) return;
    const rows = [
      ['Rank', 'City', 'State/Region', 'Country', 'Model AQI (CPCB Scale)', 'Category', 'PM2.5 (ug/m3)', 'PM10 (ug/m3)', 'NO2 (ug/m3)', 'O3 (ug/m3)', 'Dominant Pollutant', 'Provenance', 'Observation Timestamp'],
      ...filteredRankings.map((item, idx) => [
        String(idx + 1),
        item.city.name,
        item.city.state,
        item.city.country || 'India',
        item.aqi !== null ? String(item.aqi) : 'UNAVAILABLE',
        item.category ?? 'UNAVAILABLE',
        item.pm25 !== null ? String(item.pm25) : '',
        item.pm10 !== null ? String(item.pm10) : '',
        item.no2 !== null ? String(item.no2) : '',
        item.o3 !== null ? String(item.o3) : '',
        item.dominantPollutant,
        item.provenance,
        item.observationTimestampIso,
      ]),
    ];
    const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breathewise-global-aqi-rankings-${regionFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>{isHi ? 'वैश्विक AQI रैंकिंग, शहर तुलना और इको प्रभाव' : 'Global AQI Rankings, City Comparison & Sustainability Impact'}</span>
              <span aria-hidden="true">·</span>
              <span>{snapshot?.city.name ?? 'India & Global'}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              {isHi ? 'रैंकिंग, प्रभाव और रिपोर्ट केंद्र' : 'Rankings, Impact & Reports'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              {isHi
                ? 'भारत और वैश्विक शहरों की वास्तविक समय CAMS मॉडल रैंकिंग, साइड-बाई-साइड तुलना, हॉटस्पॉट विश्लेषण और PDF/CSV रिपोर्ट।'
                : 'Compare real-time Open-Meteo CAMS AQI rankings across Indian hubs & global cities, inspect hotspots, and export environmental reports.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 bw-print-hidden">
            <ProvenanceBadge provenance="ESTIMATE" />
            {onOpenDailyBrief && (
              <button
                type="button"
                onClick={onOpenDailyBrief}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:border-cyan-400 transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-cyan-400" />
                {isHi ? 'दैनिक रिपोर्ट' : 'Daily Brief'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:border-cyan-400 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              {isHi ? 'इको CSV' : 'Impact CSV'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-bold hover:brightness-110 transition-all whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              {isHi ? 'PDF / प्रिंट रिपोर्ट' : 'Print / Save PDF Report'}
            </button>
          </div>
        </div>
      </section>

      {/* Global & All-India AQI Rankings + Hotspot Explorer */}
      <section className="bw-card-elevated rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300 font-semibold">
              <Globe2 className="w-4 h-4" />
              <span>Open-Meteo Copernicus CAMS Batch Telemetry</span>
              {globalRankings?.cached && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                  120s cache
                </span>
              )}
            </div>
            <h2 className="font-display text-lg font-bold text-white mt-1">
              {isHi ? 'वैश्विक और भारतीय AQI रैंकिंग' : 'Global & India Multi-City AQI Rankings'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {globalRankings?.methodology ||
                'Evaluated uniformly on the India CPCB NAQI scale. Official CPCB ground stations remain marked UNAVAILABLE without credentials.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 bw-print-hidden">
            <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All Cities' },
                  { id: 'india', label: 'India' },
                  { id: 'global', label: 'Global Hubs' },
                ] as const
              ).map((rf) => (
                <button
                  key={rf.id}
                  type="button"
                  onClick={() => setRegionFilter(rf.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    regionFilter === rf.id ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {rf.label}
                </button>
              ))}
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort global rankings"
              className="h-8 px-2.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100"
            >
              <option value="aqi-desc">Highest AQI First</option>
              <option value="aqi-asc">Cleanest Air First</option>
              <option value="pm25-desc">Highest PM2.5 First</option>
            </select>

            {filteredRankings.length > 0 && (
              <button
                type="button"
                onClick={handleExportRankingsCsv}
                className="h-8 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-cyan-200 hover:border-cyan-400 inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                Rankings CSV
              </button>
            )}

            {onRefreshRankings && (
              <button
                type="button"
                onClick={onRefreshRankings}
                disabled={rankingsLoading}
                className="h-8 px-3 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-white hover:border-cyan-400 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${rankingsLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            )}
          </div>
        </div>

        {/* Hotspot Analysis Summary */}
        {hotspots.length > 0 && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <Flame className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white block">Active Regional Hotspot Analysis (CAMS Model Grid):</strong>
                <span className="text-amber-100/90">
                  Peak grid readings observed in{' '}
                  {hotspots
                    .map((h) => `${h.city.name} (AQI ${h.aqi} · ${h.dominantPollutant})`)
                    .join(', ')}
                  . Inspect diurnal trajectories or compare corridors before transit.
                </span>
              </div>
            </div>
            <span className="font-mono text-[10px] text-amber-300 shrink-0 tabular-nums">
              {globalRankings ? `Synced ${new Date(globalRankings.fetchedAtIso).toLocaleTimeString()}` : ''}
            </span>
          </div>
        )}

        {/* Side-by-Side City Comparison Cards */}
        {comparedItems.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5" />
                {isHi
                  ? `शहरों की तुलना (${comparedItems.length}/3 चयनित)`
                  : `Side-by-Side City Comparison (${comparedItems.length}/3 Selected via Checkboxes Below)`}
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 tabular-nums">
              {(() => {
                const maxCmpAqi = Math.max(50, ...comparedItems.map((c) => c.aqi ?? 0));
                const maxCmpPm25 = Math.max(20, ...comparedItems.map((c) => c.pm25 ?? 0));
                return comparedItems.map((item) => {
                  const cStyle = item.category ? getCpcbStyling(item.category) : null;
                  const aqiPct = item.aqi !== null ? Math.max(6, Math.round((item.aqi / maxCmpAqi) * 100)) : 0;
                  const pm25Pct = item.pm25 !== null ? Math.max(6, Math.round((item.pm25 / maxCmpPm25) * 100)) : 0;
                  return (
                    <div
                      key={item.city.id}
                      className="p-4 rounded-xl bg-slate-900/85 border border-slate-800 space-y-2.5 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-white">{item.city.name}</p>
                            <p className="text-[11px] text-slate-400">
                              {item.city.state}, {item.city.country || 'India'}
                            </p>
                          </div>
                          <ProvenanceBadge provenance={item.provenance} />
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-display text-2xl font-extrabold text-white">
                            {item.aqi ?? '—'}
                          </span>
                          {cStyle && (
                            <span className={`text-xs font-semibold ${cStyle.textClass}`}>
                              {item.category}
                            </span>
                          )}
                        </div>
                        <div className="space-y-1.5 pt-1">
                          <div>
                            <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5">
                              <span>AQI Scale</span>
                              <span>{item.aqi ?? '—'}</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{ width: `${aqiPct}%`, backgroundColor: cStyle?.colorHex ?? '#38BDF8' }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5">
                              <span>PM2.5 µg/m³</span>
                              <span>{item.pm25 ?? '—'}</span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-cyan-400 transition-all"
                                style={{ width: `${pm25Pct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-800 text-[10px] font-mono text-slate-300">
                          <div>
                            <span className="text-slate-500 block">PM2.5</span>
                            <span>{item.pm25 ?? '—'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">PM10</span>
                            <span>{item.pm10 ?? '—'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">NO₂</span>
                            <span>{item.no2 ?? '—'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Dom</span>
                            <span className="text-cyan-300">{item.dominantPollutant}</span>
                          </div>
                        </div>
                      </div>
                      {onSelectCity && onNavigate && (
                        <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80 bw-print-hidden">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCity(item.city);
                              onNavigate('dashboard');
                            }}
                            className="flex-1 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCity(item.city);
                              onNavigate('globe');
                            }}
                            className="flex-1 py-1 rounded bg-cyan-500/15 border border-cyan-500/35 hover:bg-cyan-500/25 text-[11px] font-semibold text-cyan-300"
                          >
                            3D Earth
                          </button>
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* Rankings Table */}
        {rankingsLoading && filteredRankings.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            Fetching multi-city atmospheric grid from Open-Meteo CAMS...
          </div>
        ) : rankingsError && filteredRankings.length === 0 ? (
          <div role="alert" className="p-6 text-center text-xs text-red-200 bg-red-500/10 rounded-xl border border-red-500/35 space-y-2">
            <p className="font-semibold">{rankingsError}</p>
            {onRefreshRankings && (
              <button
                type="button"
                onClick={onRefreshRankings}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-500"
              >
                Retry Rankings Sync
              </button>
            )}
          </div>
        ) : filteredRankings.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400 bg-slate-900/60 rounded-xl border border-slate-800">
            Global rankings currently unavailable. Click Refresh to retry fetching Open-Meteo CAMS benchmarks.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2 font-semibold">Cmp</th>
                  <th className="py-2 px-2 font-semibold">#</th>
                  <th className="py-2 px-3 font-semibold">City &amp; Region</th>
                  <th className="py-2 px-3 font-semibold text-right">AQI</th>
                  <th className="py-2 px-3 font-semibold text-right">PM2.5</th>
                  <th className="py-2 px-3 font-semibold text-right">PM10</th>
                  <th className="py-2 px-3 font-semibold">Dominant</th>
                  <th className="py-2 px-3 font-semibold">Provenance</th>
                  <th className="py-2 pl-3 font-semibold text-right bw-print-hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 tabular-nums">
                {filteredRankings.map((item, idx) => {
                  const cStyle = item.category ? getCpcbStyling(item.category) : null;
                  const checked = effectiveCompareIds.includes(item.city.id);
                  return (
                    <tr key={item.city.id} className="hover:bg-slate-900/70">
                      <td className="py-2.5 pr-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompareCity(item.city.id)}
                          aria-label={`Compare ${item.city.name}`}
                          className="w-3.5 h-3.5 accent-cyan-400"
                        />
                      </td>
                      <td className="py-2.5 px-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2.5 px-3">
                        <span className="font-semibold text-white">{item.city.name}</span>
                        <span className="block text-[11px] text-slate-400">
                          {item.city.state}, {item.city.country || 'India'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        <span className={`font-bold ${cStyle ? cStyle.textClass : 'text-slate-400'}`}>
                          {item.aqi ?? '—'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                        {item.pm25 !== null ? `${item.pm25}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                        {item.pm10 !== null ? `${item.pm10}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-cyan-300">{item.dominantPollutant}</td>
                      <td className="py-2.5 px-3">
                        <ProvenanceBadge provenance={item.provenance} />
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap bw-print-hidden">
                        <div className="inline-flex items-center gap-1.5">
                          {onSelectCity && onNavigate && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectCity(item.city);
                                  onNavigate('dashboard');
                                }}
                                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200"
                              >
                                Inspect
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectCity(item.city);
                                  onNavigate('globe');
                                }}
                                className="px-2 py-1 rounded bg-cyan-500/15 border border-cyan-500/35 hover:bg-cyan-500/25 text-[11px] font-semibold text-cyan-300"
                              >
                                3D Globe
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bw-card rounded-2xl p-5">
          <span className="text-xs font-medium text-slate-400">
            {isHi ? 'आज पूरे किए गए मिशन' : 'Missions Completed Today'}
          </span>
          <p className="font-display text-3xl font-extrabold text-white mt-1">
            {completed.length} / {missions.length}
          </p>
          <p className="text-[11px] text-emerald-300 mt-1 font-medium">
            {isHi ? 'इको प्लानर से सिंक' : 'Synced with Eco Planner'}
          </p>
        </div>

        <div className="bw-card rounded-2xl p-5">
          <span className="text-xs font-medium text-slate-400">
            {isHi ? 'आज बचाया गया अनुमानित CO₂e' : 'Today’s Est. CO₂e Avoided'}
          </span>
          <p className="font-display text-3xl font-extrabold text-emerald-400 mt-1">
            {todayCo2} kg
          </p>
          <p className="text-[11px] text-slate-400 mt-1">ESTIMATE · Session actions</p>
        </div>

        <div className="bw-card rounded-2xl p-5">
          <span className="text-xs font-medium text-slate-400">
            {isHi ? 'साप्ताहिक अनुमानित CO₂e बचत' : 'Weekly Est. CO₂e Avoided'}
          </span>
          <p className="font-display text-3xl font-extrabold text-white mt-1">
            {weeklyTotalCo2} kg
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Mon–Sat sample (DEMO) + Today</p>
        </div>

        <div className="bw-card rounded-2xl p-5">
          <span className="text-xs font-medium text-slate-400">
            {isHi ? 'साप्ताहिक अनुमानित PM2.5 बचत' : 'Weekly Est. PM2.5 Avoided'}
          </span>
          <p className="font-display text-3xl font-extrabold text-cyan-300 mt-1">
            {weeklyTotalPm} mg
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Tailpipe & household reduction</p>
        </div>
      </div>

      {/* Weekly Progress Chart + Achievements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bw-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-5">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-emerald-400" />
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    {isHi ? 'साप्ताहिक कार्बन बचत रुझान' : 'Weekly Carbon Savings Trend'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    Mon–Sat historical sample (DEMO DATA) + live session Today (ESTIMATE)
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-3 items-end h-48 pt-6 pb-2 border-b border-slate-800 tabular-nums">
              {fullWeek.map((d, idx) => {
                const heightPct = Math.max(8, Math.round((d.co2Kg / maxCo2) * 100));
                const isToday = idx === fullWeek.length - 1;
                return (
                  <div key={d.day} className="flex flex-col items-center justify-end h-full gap-2">
                    <span className="text-[11px] font-mono font-semibold text-slate-200">
                      {d.co2Kg}
                    </span>
                    <div className="w-full max-w-[36px] flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-lg transition-all ${
                          isToday ? 'bg-cyan-400' : 'bg-blue-600/80'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        isToday ? 'text-cyan-300' : 'text-slate-400'
                      }`}
                    >
                      {d.day}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] text-slate-400 mt-4">
            {isHi
              ? 'आज के बार को वास्तविक समय में अपडेट होते देखने के लिए नीचे या इको प्लानर में मिशन चुनें।'
              : 'Toggle daily missions below or in Eco Lifestyle Planner to watch Today’s bar update in real time.'}
          </p>
        </section>

        <section className="lg:col-span-5 bw-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Award className="w-5 h-5 text-cyan-400" />
            <h2 className="font-display text-lg font-bold text-white">
              {isHi ? 'स्वच्छ-वायु उपलब्धियां' : 'Clean-Air Achievements'}
            </h2>
          </div>

          <div className="divide-y divide-slate-800">
            {achievements.map((ach) => (
              <div key={ach.title} className="py-3 flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-white">{ach.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{ach.criterion}</p>
                </div>
                <span
                  className={`text-xs font-semibold whitespace-nowrap ${
                    ach.unlocked ? 'text-emerald-300' : 'text-slate-500'
                  }`}
                >
                  {ach.unlocked ? (isHi ? 'अनलॉक' : 'Unlocked') : (isHi ? 'प्रगति पर' : 'In Progress')}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Transparent CO2e & PM2.5 Calculation Ledger */}
      <section className="bw-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isHi ? 'पारदर्शी CO₂e और PM2.5 गणना बहीखाता' : 'Transparent CO₂e & PM2.5 Calculation Ledger'}
              </h2>
              <p className="text-xs text-slate-400">
                {isHi
                  ? 'प्रत्येक मिशन के पीछे सटीक उत्सर्जन कारक और गणितीय आधार'
                  : 'Exact India reference emission factors & per-mission formula derivation'}
              </p>
            </div>
          </div>
          <ProvenanceBadge provenance="ESTIMATE" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {EMISSION_FACTORS.map((ef) => (
            <div key={ef.label} className="p-2.5 rounded-xl bg-slate-900/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 block">{ef.label}</span>
              <span className="text-xs font-mono font-bold text-white">{ef.value}</span>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2 pr-3 font-semibold">{isHi ? 'मिशन' : 'Mission'}</th>
                <th className="py-2 px-3 font-semibold">{isHi ? 'सूत्र / आधार' : 'Formula & Rationale'}</th>
                <th className="py-2 px-3 font-semibold text-right">Est. CO₂e</th>
                <th className="py-2 pl-3 font-semibold text-right">Est. PM2.5</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 tabular-nums">
              {missions.map((m) => (
                <tr key={m.id} className={m.completed ? 'bg-emerald-500/10' : 'opacity-70'}>
                  <td className="py-2.5 pr-3 font-semibold text-white">
                    {m.completed ? '✓ ' : '○ '}
                    {m.title}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300">{m.impactRationale}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-300 whitespace-nowrap">
                    {m.completed ? `+${m.estimatedCo2SavedKg} kg` : `(${m.estimatedCo2SavedKg} kg)`}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono font-semibold text-cyan-300 whitespace-nowrap">
                    {m.completed ? `+${m.estimatedPm25AvoidedMg} mg` : `(${m.estimatedPm25AvoidedMg} mg)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Quick Daily Mission Checklist */}
      <section className="bw-card rounded-2xl p-6 bw-print-hidden">
        <h2 className="font-display text-lg font-bold text-white mb-3">
          {isHi ? 'आज के स्वच्छ-वायु मिशन' : 'Today’s Clean-Air Missions'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {missions.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onToggleMission(m.id)}
              className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                m.completed
                  ? 'border-emerald-500/40 bg-emerald-500/15'
                  : 'border-slate-800 bg-slate-900/70 hover:border-cyan-500/40'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 ${
                    m.completed ? 'text-emerald-400' : 'text-slate-600'
                  }`}
                />
                <span className={`text-xs font-semibold ${m.completed ? 'text-emerald-100' : 'text-slate-200'}`}>
                  {m.title}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
                {m.estimatedCo2SavedKg} kg
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
