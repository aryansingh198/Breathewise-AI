import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Compass,
  Droplets,
  FileText,
  Globe2,
  Info,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Wind,
} from 'lucide-react';
import { AqiGauge } from '../components/AqiGauge';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { Sparkline } from '../components/Sparkline';
import { DashboardSkeleton, UnavailablePanel } from '../components/StatePanels';
import { TrendChart } from '../components/TrendChart';
import { CPCB_CATEGORY_LABELS, t } from '../i18n/translations';
import type { CityAirSnapshot, HouseholdProfile, LanguageCode, ScreenId } from '../types/airQuality';
import { evaluateSmartAlerts } from '../utils/alerts';
import { getCpcbStyling } from '../utils/cpcb';

interface HomeDashboardProps {
  snapshot: CityAirSnapshot | null;
  loading: boolean;
  language?: LanguageCode;
  household?: HouseholdProfile;
  onRetryLive: () => void;
  onSwitchToDemo: () => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenDailyBrief?: () => void;
}

const DEFAULT_HOUSEHOLD: HouseholdProfile = {
  cohorts: ['children', 'elderly'],
  sensitivity: 'Standard Healthy Adult',
  commuteMode: 'Metro / Rail',
  hasHepaPurifier: true,
  dailyOutdoorMinutes: 45,
  alertsEnabled: true,
  alertAqiThreshold: 150,
  alertPm25Threshold: 60,
  alertPm10Threshold: 100,
  alertNo2Threshold: 80,
  alertO3Threshold: 100,
  escalateForSensitive: true,
};

export function HomeDashboard({
  snapshot,
  loading,
  language = 'en',
  household = DEFAULT_HOUSEHOLD,
  onRetryLive,
  onSwitchToDemo,
  onNavigate,
  onOpenDailyBrief,
}: HomeDashboardProps) {
  if (loading && !snapshot) {
    return <DashboardSkeleton />;
  }

  if (!snapshot) {
    return (
      <UnavailablePanel
        title="No City Telemetry Loaded"
        message="Select a city from the top selector or retry syncing atmospheric data."
        onRetry={onRetryLive}
        onSwitchDemo={onSwitchToDemo}
      />
    );
  }

  const isUnavailable = snapshot.provenance === 'UNAVAILABLE';
  const cpcbStyle = getCpcbStyling(snapshot.category);
  const obsTimeFormatted =
    snapshot.observationTimestampIso && snapshot.observationTimestampIso !== 'N/A'
      ? new Date(snapshot.observationTimestampIso).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'N/A';
  const fetchedTimeFormatted = new Date(snapshot.fetchedAtIso).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const weatherUnavailable = snapshot.weather.provenance === 'UNAVAILABLE';
  const alertEval = evaluateSmartAlerts(snapshot, household, language);

  const outdoorGuidance = isUnavailable
    ? language === 'hi'
      ? 'बाहरी गतिविधि सलाह रोकी गई है क्योंकि वर्तमान टेलीमेट्री उपलब्ध नहीं है।'
      : 'Outdoor exertion schedule withheld while live atmospheric telemetry is unavailable.'
    : snapshot.aqi <= 100
      ? language === 'hi'
        ? `बाहरी व्यायाम, पैदल चलना और स्कूल खेल अनुकूल हैं (सर्वोत्तम समय: ${snapshot.predictiveSummary?.cleanestWindowLabel ?? 'दोपहर'}).`
        : `Normal outdoor walking and park activity favorable across ${snapshot.city.name} (optimal window: ${snapshot.predictiveSummary?.cleanestWindowLabel ?? 'mid-afternoon'}).`
      : snapshot.aqi <= 200
        ? language === 'hi'
          ? `बाहरी गतिविधियों को ${snapshot.predictiveSummary?.cleanestWindowLabel ?? 'दोपहर 13:00–16:00'} तक सीमित रखें और संवेदनशील वर्ग के लिए अवधि <30 मिनट रखें।`
          : `Shift jogging or outdoor play to ${snapshot.predictiveSummary?.cleanestWindowLabel ?? 'afternoon mixing hours'} and keep intense exertion under 30 minutes.`
        : language === 'hi'
          ? `बाहरी व्यायाम से बचें (${snapshot.category} श्रेणी); घर के अंदर HEPA फ़िल्टर चलाएं और आवागमन में N95 पहनें।`
          : `Avoid strenuous outdoor exercise (${snapshot.category} tier); move workouts indoors with HEPA filtration and use fitted N95 outdoors.`;

  const latLabel = Number.isFinite(snapshot.city.lat)
    ? `${Math.abs(snapshot.city.lat).toFixed(2)}°${snapshot.city.lat >= 0 ? 'N' : 'S'}`
    : 'Invalid lat';
  const lonLabel = Number.isFinite(snapshot.city.lon)
    ? `${Math.abs(snapshot.city.lon).toFixed(2)}°${snapshot.city.lon >= 0 ? 'E' : 'W'}`
    : 'Invalid lon';

  return (
    <div className="space-y-6">
      {isUnavailable && (
        <UnavailablePanel
          title={`Atmospheric Telemetry Unavailable for ${snapshot.city.name}`}
          message={
            snapshot.errorMessage ||
            'Could not retrieve validated atmospheric telemetry. BreatheWise will not fabricate live or CPCB station readings.'
          }
          onRetry={onRetryLive}
          onSwitchDemo={onSwitchToDemo}
        />
      )}

      {snapshot.isStale && !isUnavailable && (
        <UnavailablePanel
          title={`Stale Model Observation Detected (${snapshot.dataAgeMinutes} min old)`}
          message="The upstream CAMS observation timestamp is older than 3 hours and has been marked STALE rather than LIVE DATA. Retry sync or switch to Demo baseline."
          onRetry={onRetryLive}
          onSwitchDemo={onSwitchToDemo}
        />
      )}

      {/* Hero Atmospheric Overview + Weather Context */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Primary AQI Hero Card */}
        <section className="lg:col-span-5 bw-card-elevated rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-cyan-300/90">
                  {snapshot.city.district && snapshot.city.district !== snapshot.city.name
                    ? `${snapshot.city.district} · `
                    : ''}
                  {snapshot.city.state}, {snapshot.city.country} ({latLabel}, {lonLabel})
                </p>
                <h1 className="font-display text-2xl font-bold text-white mt-1">
                  {snapshot.city.name} {t(language, 'airQualitySuffix')}
                </h1>
              </div>
              <ProvenanceBadge provenance={snapshot.provenance} detail={snapshot.measurementType} />
            </div>

            <div className="my-5">
              <AqiGauge
                aqi={snapshot.aqi}
                category={snapshot.category}
                dominantPollutant={snapshot.dominantPollutant}
                provenance={snapshot.provenance}
                officialCpcbConnected={snapshot.officialCpcbConnected}
                unavailable={isUnavailable}
              />
            </div>

            <p className="text-sm text-slate-300 text-center leading-relaxed max-w-md mx-auto">
              {snapshot.healthImpact}
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 space-y-1.5 text-xs text-slate-400">
            <div className="flex items-center justify-between gap-2">
              <span>{t(language, 'source')}</span>
              <strong className="font-medium text-slate-100 text-right">{snapshot.sourceName}</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>{t(language, 'measurementType')}</span>
              <span className="font-medium text-slate-200 text-right">{snapshot.measurementType}</span>
            </div>
            <div className="flex items-center justify-between gap-2 tabular-nums">
              <span>{t(language, 'obsFreshness')}</span>
              <span className="font-mono text-cyan-200/90">
                Obs {obsTimeFormatted}
                {snapshot.dataAgeMinutes !== null ? ` (${snapshot.dataAgeMinutes}m ago)` : ''} · Sync {fetchedTimeFormatted}
              </span>
            </div>
          </div>
        </section>

        {/* Weather & Dispersion Context + CPCB Provenance */}
        <section className="lg:col-span-7 bw-card rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  {t(language, 'meteorologyHeader')}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{snapshot.city.regionContext}</p>
              </div>
              <ProvenanceBadge provenance={snapshot.weather.provenance} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-800">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{t(language, 'temperature')}</span>
                </div>
                <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">
                  {weatherUnavailable || snapshot.weather.temperatureC === null
                    ? '—'
                    : `${snapshot.weather.temperatureC}°C`}
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Feels{' '}
                  {weatherUnavailable || snapshot.weather.apparentTempC === null
                    ? '—'
                    : `${snapshot.weather.apparentTempC}°C`}
                </p>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Droplets className="w-3.5 h-3.5 text-blue-400" />
                  <span>{t(language, 'humidity')}</span>
                </div>
                <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">
                  {weatherUnavailable || snapshot.weather.humidityPct === null
                    ? '—'
                    : `${snapshot.weather.humidityPct}%`}
                </p>
                <p className="text-[11px] text-slate-400">{snapshot.weather.condition}</p>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Wind className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t(language, 'surfaceWind')}</span>
                </div>
                <p className="font-display text-2xl font-bold text-white tabular-nums mt-1">
                  {weatherUnavailable || snapshot.weather.windSpeedKmh === null
                    ? '—'
                    : `${snapshot.weather.windSpeedKmh}`}
                  {snapshot.weather.windSpeedKmh !== null && (
                    <span className="text-xs font-medium text-slate-400 ml-1">km/h</span>
                  )}
                </p>
                <p className="text-[11px] text-slate-400">
                  Vector {snapshot.weather.windCardinal}
                  {snapshot.weather.windDirectionDeg !== null
                    ? ` (${snapshot.weather.windDirectionDeg}°)`
                    : ''}
                </p>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Compass className="w-3.5 h-3.5 text-purple-400" />
                  <span>{t(language, 'cpcbTier')}</span>
                </div>
                <p className={`font-display text-lg font-bold mt-1.5 ${cpcbStyle.textClass}`}>
                  {isUnavailable ? '—' : CPCB_CATEGORY_LABELS[language][snapshot.category]}
                </p>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  Band {isUnavailable ? '—' : cpcbStyle.rangeLabel}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">Dispersion Analysis: </span>
                  {snapshot.weather.dispersionNote}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                <p>
                  <span className="font-semibold text-white">
                    {snapshot.officialCpcbConnected
                      ? 'Official CPCB NAQI Calculation Provenance: '
                      : 'AQI Calculation & Scale Provenance (Modeled on CPCB Scale): '}
                  </span>
                  {snapshot.aqiMethodology.calculationProvenance}
                </p>
                <p className="text-slate-300">
                  <span className="font-semibold text-cyan-200">Primary Pollutant: </span>
                  {snapshot.aqiMethodology.primaryPollutantRationale}
                </p>
                <p className="text-[11px] text-slate-400">
                  Averaging Basis: {snapshot.aqiMethodology.averagingBasis}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-800 space-y-3">
            {snapshot.nearestStation && (
              <div
                className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                  snapshot.nearestStation.hasDirectLocalStation
                    ? 'bg-slate-900/80 border-slate-800'
                    : 'bg-amber-500/10 border-amber-500/30'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-white">
                      {snapshot.nearestStation.stationCoverageLabel}
                    </span>
                    <span className="text-slate-300">
                      · Nearest CAAQMS Reference: {snapshot.nearestStation.name} ({snapshot.nearestStation.agency})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-cyan-200 tabular-nums">
                    {snapshot.nearestStation.distanceKm} km away · {snapshot.nearestStation.city}, {snapshot.nearestStation.state}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {snapshot.nearestStation.note}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>{t(language, 'officialCpcbStation')}:</span>
                <ProvenanceBadge provenance={snapshot.cpcbStationStatus === 'CONNECTED' ? 'LIVE DATA' : 'UNAVAILABLE'} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('globe')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/25 transition-colors whitespace-nowrap"
                >
                  <Globe2 className="w-3.5 h-3.5" />
                  3D Earth View
                </button>
                {onOpenDailyBrief && (
                  <button
                    type="button"
                    onClick={onOpenDailyBrief}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:border-cyan-500/50 transition-colors whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 text-cyan-400" />
                    {t(language, 'dailyBrief')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('guardian')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold hover:brightness-110 transition-all whitespace-nowrap"
                >
                  {t(language, 'askGuardian')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('agents')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-purple-500/35 bg-purple-500/15 text-purple-200 text-xs font-semibold hover:bg-purple-500/25 transition-colors whitespace-nowrap"
                >
                  {t(language, 'runMultiAgentBrief')}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Interactive 3D Earth Command Bridge Banner */}
      <section className="bw-summit-banner rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
            <Globe2 className="w-6 h-6 text-cyan-300" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-cyan-300">
              <span>THREE.JS WEBGL PLANETARY TELEMETRY</span>
              <span aria-hidden="true">·</span>
              <span>INDIA + GLOBAL BENCHMARKS</span>
            </div>
            <h2 className="font-display text-base font-bold text-white mt-0.5">
              Interactive 3D Earth Atmospheric Explorer & Geographic Drill-Down
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-2xl">
              Rotate the 3D globe, toggle pollution heatmaps, day/night terminator, and satellite textures, or drill down from Country to State, City, and {snapshot.city.name} reference stations.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('impact')}
            className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900/90 text-slate-200 text-xs font-semibold hover:border-cyan-500/50 transition-colors whitespace-nowrap"
          >
            Global AQI Rankings
          </button>
          <button
            type="button"
            onClick={() => onNavigate('globe')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors whitespace-nowrap"
          >
            <Globe2 className="w-3.5 h-3.5" />
            Launch 3D Global Earth
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Smart Guardian Alerts & Outdoor Activity Window */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 bw-card rounded-2xl p-5 flex flex-col justify-between space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-bold text-white">
                {t(language, 'smartAlerts')}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 tabular-nums">
              <span>Threshold: AQI ≥ {alertEval.effectiveAqiThreshold}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('guardian')}
                className="font-sans font-semibold text-cyan-300 hover:underline whitespace-nowrap"
              >
                {language === 'hi' ? 'थ्रेशोल्ड बदलें' : 'Configure Thresholds'}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {alertEval.alerts.map((al) => {
              const boxClass =
                al.severity === 'critical'
                  ? 'bg-red-500/15 border-red-500/35 text-red-100'
                  : al.severity === 'warning'
                    ? 'bg-amber-500/15 border-amber-500/35 text-amber-100'
                    : al.severity === 'unavailable'
                      ? 'bg-slate-900/80 border-slate-700 text-slate-200'
                      : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-100';
              return (
                <div
                  key={al.id}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${boxClass}`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <strong className="text-white">{al.title}</strong>
                      <span className="font-mono text-[10px] opacity-80 tabular-nums">
                        {al.triggerMetric} · Limit {al.thresholdLabel}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed opacity-90">{al.detail}</p>
                  </div>
                  {al.actionLabel && al.actionScreen && (
                    <button
                      type="button"
                      onClick={() => onNavigate(al.actionScreen!)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 font-semibold text-[11px] hover:border-cyan-400 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
                    >
                      {al.actionLabel}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 bw-card rounded-2xl p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-400" />
                <h2 className="font-display text-base font-bold text-white">
                  {t(language, 'outdoorWindowTitle')}
                </h2>
              </div>
              {snapshot.predictiveSummary && !isUnavailable && (
                <span className="text-[11px] font-mono font-semibold text-cyan-300 tabular-nums">
                  {snapshot.predictiveSummary.cleanestWindowLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mt-2.5">
              {outdoorGuidance}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">
              {household.hasHepaPurifier
                ? language === 'hi' ? 'HEPA फ़िल्टर सक्रिय प्रोफ़ाइल' : 'HEPA purifier profile active'
                : language === 'hi' ? 'सामान्य इनडोर प्रोफ़ाइल' : 'Standard indoor ventilation profile'}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('routes')}
                className="font-semibold text-cyan-300 hover:underline whitespace-nowrap"
              >
                {language === 'hi' ? 'स्वच्छ मार्ग' : 'Clean Routes'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('family')}
                className="font-semibold text-emerald-300 hover:underline whitespace-nowrap"
              >
                {language === 'hi' ? 'परिवार विंडोज़' : 'Family Windows'}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Pollutant Breakdown Grid */}
      {!isUnavailable && snapshot.pollutants.length > 0 && (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {t(language, 'pollutantsTitle')}
              </h2>
              <p className="text-xs text-slate-400">
                {t(language, 'pollutantsSub')}
              </p>
            </div>
            <ProvenanceBadge provenance={snapshot.provenance} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {snapshot.pollutants.map((p) => {
              const pStyle = getCpcbStyling(p.status);
              const pctOfLimit = Math.min(100, Math.round((p.value / p.cpcbLimit24h) * 100));
              return (
                <div key={p.id} className="bw-card rounded-2xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-medium text-slate-400">{p.label}</span>
                        <div className="flex items-baseline gap-1.5 mt-1">
                          <span className="font-display text-2xl font-extrabold text-white tabular-nums">
                            {p.value}
                          </span>
                          <span className="text-xs font-medium text-slate-400">{p.unit}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="font-display text-sm font-bold text-cyan-200">{p.formula}</span>
                        <div className={`text-[11px] font-semibold mt-0.5 ${pStyle.textClass}`}>
                          {p.status} · Sub-AQI {p.subIndex}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3">
                      <Sparkline values={p.sparkline} color={pStyle.colorHex} />
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-800">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums mb-1.5">
                      <span>CPCB 24h Limit: {p.cpcbLimit24h} {p.unit}</span>
                      <span>{pctOfLimit}% of limit</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pctOfLimit}%`, backgroundColor: pStyle.colorHex }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Predictive Air Quality Intelligence (24h · 3-Day · 7-Day) & 7-Day Outlook */}
      {!isUnavailable && (
        <div className="space-y-6">
          {snapshot.predictiveSummary && (
            <section className="bw-card rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {snapshot.predictiveSummary.trendDirection === 'falling' ? (
                    <TrendingDown className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <TrendingUp className="w-5 h-5 text-purple-400 shrink-0" />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-lg font-bold text-white">
                        {t(language, 'predictiveTitle')}
                      </h2>
                      {snapshot.predictiveSummary.trendDirection && (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border ${
                            snapshot.predictiveSummary.trendDirection === 'falling'
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : snapshot.predictiveSummary.trendDirection === 'rising'
                                ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                                : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300'
                          }`}
                        >
                          {snapshot.predictiveSummary.trendDirection.toUpperCase()}{' '}
                          {typeof snapshot.predictiveSummary.trendDeltaPct === 'number'
                            ? `${snapshot.predictiveSummary.trendDeltaPct > 0 ? '+' : ''}${snapshot.predictiveSummary.trendDeltaPct}%`
                            : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{t(language, 'predictiveSub')}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-200 font-semibold">
                    {t(language, 'cleanestWindow')}: {snapshot.predictiveSummary.cleanestWindowLabel} (AQI{' '}
                    {snapshot.predictiveSummary.cleanestWindowAqi})
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-200 font-semibold">
                    {t(language, 'peakRiskWindow')}: {snapshot.predictiveSummary.peakRiskWindowLabel} (AQI{' '}
                    {snapshot.predictiveSummary.peakRiskWindowAqi})
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
                {snapshot.predictiveSummary.horizons.map((hz) => {
                  const hStyle = getCpcbStyling(hz.category);
                  const fallbackLabel =
                    hz.horizonHours === 24
                      ? '0–24h Horizon'
                      : hz.horizonHours === 48
                        ? '24–48h Horizon'
                        : hz.horizonHours === 72
                          ? '3-Day Horizon'
                          : '7-Day Horizon';
                  return (
                    <div key={hz.horizonHours} className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">
                          {hz.label ?? fallbackLabel}
                        </span>
                        <ProvenanceBadge provenance={hz.provenance} />
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <span className="font-display text-2xl font-extrabold text-white">
                            {hz.avgAqi}
                          </span>
                          <span className={`text-xs font-semibold ml-2 ${hStyle.textClass}`}>
                            {CPCB_CATEGORY_LABELS[language][hz.category]}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-purple-300 font-semibold">
                          ±{hz.uncertaintyPct}% ({hz.confidenceLabel})
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono">
                        Range: AQI {hz.minAqi}–{hz.maxAqi}
                      </p>
                    </div>
                  );
                })}
              </div>

              {(snapshot.predictiveSummary.weatherCorrelationNote || snapshot.predictiveSummary.hotspotSummary) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {snapshot.predictiveSummary.weatherCorrelationNote && (
                    <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25 text-slate-200">
                      <span className="font-semibold text-cyan-300">Meteorology Dispersion Link: </span>
                      {snapshot.predictiveSummary.weatherCorrelationNote}
                    </div>
                  )}
                  {snapshot.predictiveSummary.hotspotSummary && (
                    <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/25 text-slate-200">
                      <span className="font-semibold text-purple-300">Hotspot Peak Window: </span>
                      {snapshot.predictiveSummary.hotspotSummary}
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-slate-400">{snapshot.predictiveSummary.methodologyNote}</p>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 bw-card rounded-2xl p-6">
              <div className="mb-4">
                <h2 className="font-display text-lg font-bold text-white">
                  {language === 'hi'
                    ? '24 घंटे · 3-दिन · 7-दिन वायु गुणवत्ता पूर्वानुमान ग्राफ'
                    : '24h · 3-Day · 7-Day Air Quality Trajectory'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {language === 'hi'
                    ? 'अवलोकन बनाम पूर्वानुमान और अनिश्चितता सीमा देखने के लिए 24h, 48h, 72h या 7d चुनें'
                    : 'Switch between 24h, 48h, 72h, and 7-Day horizons to inspect observed vs modeled uncertainty bands'}
                </p>
              </div>
              <TrendChart points={snapshot.hourlyTrend} language={language} />
            </section>

            <section className="lg:col-span-4 bw-card rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <h2 className="font-display text-lg font-bold text-white">
                    {t(language, 'fiveDayOutlook')}
                  </h2>
                  <ProvenanceBadge
                    provenance={snapshot.dailyForecast[0]?.provenance ?? 'FORECAST'}
                  />
                </div>

                <div className="divide-y divide-slate-800">
                  {snapshot.dailyForecast.slice(0, 7).map((day) => {
                    const dStyle = getCpcbStyling(day.category);
                    return (
                      <div key={day.date} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold text-white">{day.dayLabel}</p>
                          <p className="text-[11px] text-slate-400 font-mono">{day.date}</p>
                        </div>
                        <div className="text-right tabular-nums">
                          <span className="text-sm font-bold text-white">Avg {day.avgAqi}</span>
                          <span className="text-xs text-slate-500 mx-1">·</span>
                          <span className={`text-xs font-semibold ${dStyle.textClass}`}>
                            {CPCB_CATEGORY_LABELS[language][day.category]}
                          </span>
                          <p className="text-[11px] text-slate-400">
                            Band {day.minAqi}–{day.maxAqi}
                            {day.uncertaintyPct ? ` (±${day.uncertaintyPct}%)` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="text-[11px] text-slate-400 mt-4 pt-3 border-t border-slate-800">
                Forecast ranges include lead-time uncertainty bands and may shift with surface wind or local emissions.
              </p>
            </section>
          </div>
        </div>
      )}

      {/* Personalized Actionable Recommendations */}
      {!isUnavailable && snapshot.recommendations.length > 0 && (
        <section className="bw-card rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
              <h2 className="font-display text-lg font-bold text-white">
                {t(language, 'personalizedGuidance')} {snapshot.city.name}
              </h2>
            </div>
            <span className="text-xs text-slate-400">
              {snapshot.officialCpcbConnected
                ? `Official CPCB ${CPCB_CATEGORY_LABELS[language][snapshot.category]} tier`
                : `Modeled ${CPCB_CATEGORY_LABELS[language][snapshot.category]} tier (CPCB Scale · ${snapshot.provenance})`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 divide-y md:divide-y-0 md:divide-x divide-slate-800">
            {snapshot.recommendations.map((rec, idx) => (
              <div key={rec.id} className={idx > 0 ? 'pt-4 md:pt-0 md:pl-5' : ''}>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-1.5">
                  <span className="font-semibold text-cyan-300">{rec.audience}</span>
                  <span className="uppercase tracking-wide font-semibold text-[10px]">
                    {rec.priority} priority
                  </span>
                </div>
                <h3 className="font-display text-sm font-bold text-white">{rec.title}</h3>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{rec.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
