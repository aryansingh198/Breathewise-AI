import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Clock, Info, MapPin, Navigation, ShieldCheck, SlidersHorizontal, Train, Wind } from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { buildRoutesForCity } from '../data/indianCities';
import type { CityAirSnapshot, LanguageCode } from '../types/airQuality';
import { getCpcbCategory, getCpcbStyling } from '../utils/cpcb';

interface SmartRoutePlannerProps {
  snapshot: CityAirSnapshot | null;
  language?: LanguageCode;
}

type SortKey = 'exposure' | 'time' | 'distance';

const CUSTOM_MODES = [
  { id: 'metro', labelEn: 'Metro / Electric Rail', labelHi: 'मेट्रो / इलेक्ट्रिक रेल', factor: 0.58, speedKmh: 30, ventM3Min: 0.014 },
  { id: 'ev', labelEn: 'EV / AC Filtered Cab', labelHi: 'EV / AC फ़िल्टर्ड कैब', factor: 0.76, speedKmh: 24, ventM3Min: 0.012 },
  { id: 'cycle', labelEn: 'Greenway Cycle / Walk', labelHi: 'ग्रीनवे साइकिल / पैदल', factor: 0.94, speedKmh: 14, ventM3Min: 0.022 },
  { id: 'arterial', labelEn: 'Arterial Road Traffic', labelHi: 'मुख्य सड़क यातायात', factor: 1.24, speedKmh: 19, ventM3Min: 0.012 },
] as const;

export function SmartRoutePlanner({ snapshot, language = 'en' }: SmartRoutePlannerProps) {
  const isHi = language === 'hi';
  const [sortBy, setSortBy] = useState<SortKey>('exposure');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const [customOrigin, setCustomOrigin] = useState('');
  const [customDest, setCustomDest] = useState('');
  const [customDistanceKm, setCustomDistanceKm] = useState(12);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(0);

  const pm25Val = snapshot?.pollutants.find((p) => p.id === 'pm25')?.value ?? null;
  const telemetryUnavailable = !snapshot || snapshot.provenance === 'UNAVAILABLE' || pm25Val === null || snapshot.aqi <= 0;
  const cityPm25 = pm25Val ?? 0;
  const cityAqi = snapshot?.aqi ?? 0;
  const cityId = snapshot?.city.id ?? 'pending';
  const cityName = snapshot?.city.name ?? (isHi ? 'चयनित शहर' : 'Selected City');

  useEffect(() => {
    setSelectedRouteId(null);
    setSelectedSlotIdx(0);
  }, [cityId]);

  const routes = useMemo(() => {
    const list = buildRoutesForCity(cityId, cityPm25, cityAqi);
    return [...list].sort((a, b) => {
      if (sortBy === 'exposure') return a.estimatedInhaledPm25Ug - b.estimatedInhaledPm25Ug;
      if (sortBy === 'time') return a.durationMin - b.durationMin;
      return a.distanceKm - b.distanceKm;
    });
  }, [cityId, cityPm25, cityAqi, sortBy]);

  const lowestExposureRoute = useMemo(
    () => [...routes].sort((a, b) => a.estimatedInhaledPm25Ug - b.estimatedInhaledPm25Ug)[0],
    [routes]
  );
  const highestExposureRoute = useMemo(
    () => [...routes].sort((a, b) => b.estimatedInhaledPm25Ug - a.estimatedInhaledPm25Ug)[0],
    [routes]
  );

  const departureSlots = useMemo(() => {
    const trend = snapshot?.hourlyTrend ?? [];
    if (trend.length === 0) return [];
    const forecastPoints = trend.filter((p) => p.provenance === 'FORECAST' || p.confidenceTier !== 'Observed');
    const base = forecastPoints.length > 0 ? forecastPoints : trend;
    const picks = [0, 3, 6, 12, 24, 36, 48]
      .filter((i) => i < base.length)
      .map((i) => base[i]);

    const seen = new Set<string>();
    return picks.filter((p) => {
      if (seen.has(p.isoTime)) return false;
      seen.add(p.isoTime);
      return true;
    });
  }, [snapshot]);

  const activeSlot = departureSlots[Math.min(selectedSlotIdx, Math.max(0, departureSlots.length - 1))] ?? null;
  const slotPm25 = activeSlot ? activeSlot.pm25 : cityPm25;
  const cleanestPm25 =
    departureSlots.length > 0
      ? Math.min(...departureSlots.map((s) => s.pm25))
      : cityPm25;
  const peakPm25 =
    departureSlots.length > 0
      ? Math.max(...departureSlots.map((s) => s.pm25))
      : cityPm25;

  const customModeEstimates = useMemo(() => {
    const arterialBaseline =
      slotPm25 * 1.24 * 0.012 * Math.max(5, Math.round((customDistanceKm / 19) * 60));

    return CUSTOM_MODES.map((m) => {
      const durationMin = Math.max(5, Math.round((customDistanceKm / m.speedKmh) * 60));
      const corridorPm = slotPm25 * m.factor;
      const inhaledUg = Number((corridorPm * m.ventM3Min * durationMin).toFixed(1));
      const deltaVsArterialPct =
        arterialBaseline > 0 ? Math.round(((inhaledUg - arterialBaseline) / arterialBaseline) * 100) : 0;
      return {
        ...m,
        durationMin,
        corridorPm: Number(corridorPm.toFixed(1)),
        inhaledUg,
        deltaVsArterialPct,
      };
    });
  }, [customDistanceKm, slotPm25]);

  const timingSavingsPct =
    peakPm25 > 0 && cleanestPm25 < peakPm25
      ? Math.round(((peakPm25 - cleanestPm25) / peakPm25) * 100)
      : 0;

  const activeRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0];
  const maxDose = Math.max(1, ...routes.map((r) => r.estimatedInhaledPm25Ug));

  const windSpeed = snapshot?.weather.windSpeedKmh ?? null;
  const windDir = snapshot?.weather.windCardinal ?? 'N/A';

  return (
    <div className="space-y-6">
      {/* Header & Integrity Disclosure */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>{isHi ? 'कॉरिडोर एक्सपोज़र तुलना' : 'Corridor Exposure Comparison'}</span>
              <span aria-hidden="true">·</span>
              <span>{cityName}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              {isHi ? 'स्मार्ट स्वच्छ-वायु मार्ग योजनाकार' : 'Smart Route Planner'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              {isHi
                ? 'अनुमानित PM2.5 श्वसन खुराक, यात्रा समय और परिवहन मोड के आधार पर मार्गों की तुलना करें।'
                : 'Compare commute corridors by estimated particulate inhalation dose, travel time, and transit mode.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ProvenanceBadge provenance="ESTIMATE" />
            {snapshot && <ProvenanceBadge provenance={snapshot.provenance} />}
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <div className="flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                <strong className="text-white">{routes[0]?.origin}</strong> →{' '}
                <strong className="text-white">{routes[0]?.destination}</strong>
              </span>
            </div>
            {!telemetryUnavailable && windSpeed !== null && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 tabular-nums">
                <Wind className="w-3.5 h-3.5 text-cyan-400" />
                Wind {windSpeed} km/h {windDir}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            {(
              [
                { id: 'exposure', label: isHi ? 'न्यूनतम जोखिम' : 'Lowest Exposure' },
                { id: 'time', label: isHi ? 'सबसे तेज़' : 'Fastest' },
                { id: 'distance', label: isHi ? 'सबसे छोटा' : 'Shortest' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSortBy(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  sortBy === tab.id ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {!telemetryUnavailable && lowestExposureRoute && highestExposureRoute && (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-800 text-xs tabular-nums">
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35">
              <span className="text-[11px] text-emerald-300 font-semibold block">
                {isHi ? 'सबसे स्वच्छ विकल्प' : 'Lowest-Exposure Corridor'}
              </span>
              <span className="font-display text-sm font-bold text-white block mt-0.5 truncate">
                {lowestExposureRoute.routeName}
              </span>
              <span className="text-[11px] text-emerald-300 font-mono">
                Est. {lowestExposureRoute.estimatedInhaledPm25Ug} µg PM2.5 ({lowestExposureRoute.durationMin} min)
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">
                {isHi ? 'अधिकतम जोखिम कॉरिडोर' : 'Highest-Exposure Corridor'}
              </span>
              <span className="font-display text-sm font-bold text-white block mt-0.5 truncate">
                {highestExposureRoute.routeName}
              </span>
              <span className="text-[11px] text-orange-300 font-mono">
                Est. {highestExposureRoute.estimatedInhaledPm25Ug} µg PM2.5 ({highestExposureRoute.durationMin} min)
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
              <span className="text-[11px] text-slate-400 font-semibold block">
                {isHi ? 'फैलाव संदर्भ (पृष्ठभूमि PM2.5)' : 'Dispersion & Baseline'}
              </span>
              <span className="font-display text-sm font-bold text-white block mt-0.5">
                {cityPm25} µg/m³ ({snapshot?.provenance})
              </span>
              <span className="text-[11px] text-slate-300">
                {windSpeed !== null
                  ? windSpeed < 8
                    ? isHi
                      ? 'धीमी हवा (<8 km/h): खुली सड़कों की बजाय बंद रेल/EV बेहतर'
                      : 'Low wind (<8 km/h): favors enclosed rail/EV over open roads'
                    : isHi
                      ? `मध्यम वायु फैलाव (${windSpeed} km/h ${windDir})`
                      : `Moderate dispersion (${windSpeed} km/h ${windDir})`
                  : isHi
                    ? 'हवा फैलाव डेटा अनुपलब्ध'
                    : 'Wind dispersion data unavailable'}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Honest Methodology Banner */}
      <div className="bw-card rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-300">
        <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
        <div>
          <strong className="text-white">
            {isHi ? 'पारदर्शी मॉडलिंग सूचना:' : 'Transparent Modeling Notice:'}
          </strong>{' '}
          {isHi
            ? 'लाइव सड़क-वार ट्रैफ़िक या रोडसाइड माइक्रो-सेंसर API कनेक्ट नहीं हैं।'
            : 'Live street-by-street traffic or roadside micro-sensor APIs are not connected.'}{' '}
          {telemetryUnavailable ? (
            <span className="text-red-300 font-semibold">
              {isHi
                ? `${cityName} के लिए बाहरी PM2.5 डेटा अनुपलब्ध है, इसलिए मार्ग अनुमान रोके गए हैं।`
                : `Outdoor PM2.5 telemetry for ${cityName} is currently unavailable, so corridor exposure estimates are withheld rather than fabricated. Switch to Demo Data or retry Live Sync.`}
            </span>
          ) : (
            <>
              {isHi
                ? `मार्ग मान ${cityName} के पृष्ठभूमि PM2.5 (${cityPm25} µg/m³, ${snapshot?.provenance}) और कॉरिडोर फैलाव गुणांक से प्राप्त ESTIMATE हैं।`
                : `Route exposure values are ESTIMATES derived from ${cityName}’s background PM2.5 (${cityPm25} µg/m³, ${snapshot?.provenance}) multiplied by corridor filtration/dispersion coefficients and transit inhalation rates.`}
            </>
          )}
        </div>
      </div>

      {/* Route Cards + Detailed Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          {routes.map((route, idx) => {
            const isSelected = route.id === activeRoute?.id;
            const corridorCat = getCpcbCategory(route.estimatedCorridorAqi);
            const cStyle = getCpcbStyling(corridorCat);
            const barPct = telemetryUnavailable ? 0 : Math.round((route.estimatedInhaledPm25Ug / maxDose) * 100);

            return (
              <button
                key={route.id}
                type="button"
                onClick={() => setSelectedRouteId(route.id)}
                className={`w-full text-left bw-card rounded-2xl p-5 transition-all ${
                  isSelected
                    ? 'ring-2 ring-cyan-400 bg-slate-900/95'
                    : 'hover:border-cyan-500/40'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-cyan-300">{route.mode}</span>
                      {!telemetryUnavailable && idx === 0 && sortBy === 'exposure' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-emerald-300">
                            {isHi ? 'सबसे कम अनुमानित खुराक' : 'Lowest Estimated Dose'}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="font-display text-base font-bold text-white mt-1">
                      {route.routeName}
                    </h2>
                  </div>

                  <div className="text-right tabular-nums">
                    <span className="font-display text-xl font-extrabold text-white">
                      {telemetryUnavailable ? '—' : `${route.estimatedInhaledPm25Ug} µg`}
                    </span>
                    <p className="text-[11px] font-semibold text-slate-400">
                      {telemetryUnavailable
                        ? isHi ? 'डेटा अनुपलब्ध' : 'Exposure withheld (no baseline)'
                        : isHi
                          ? `अनुमानित PM2.5 खुराक (${route.exposureDeltaPct <= 0 ? `${route.exposureDeltaPct}%` : `+${route.exposureDeltaPct}%`} बनाम मुख्य मार्ग)`
                          : `Est. PM2.5 Inhaled (${route.exposureDeltaPct <= 0 ? `${route.exposureDeltaPct}%` : `+${route.exposureDeltaPct}%`} vs arterial)`}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3 text-xs tabular-nums">
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Navigation className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{route.distanceKm} km</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{isHi ? `${route.durationMin} मिनट अनुमान` : `${route.durationMin} min est.`}</span>
                  </div>
                  <div className={`font-semibold text-right ${telemetryUnavailable ? 'text-slate-500' : cStyle.textClass}`}>
                    {telemetryUnavailable
                      ? isHi ? 'कॉरिडोर AQI —' : 'Corridor AQI —'
                      : isHi
                        ? `अनुमानित AQI ${route.estimatedCorridorAqi} (${corridorCat})`
                        : `Est. Corridor AQI ${route.estimatedCorridorAqi} (${corridorCat})`}
                  </div>
                </div>

                <div className="mt-3">
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${barPct}%`, backgroundColor: cStyle.colorHex }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Route Inspection */}
        {activeRoute && (
          <aside className="lg:col-span-5 bw-card-elevated rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Train className="w-5 h-5 text-cyan-400" />
                <h2 className="font-display text-lg font-bold text-white">
                  {isHi ? 'कॉरिडोर विवरण' : 'Corridor Breakdown'}
                </h2>
              </div>
              <ProvenanceBadge provenance="ESTIMATE" />
            </div>

            <div>
              <h3 className="font-display text-base font-bold text-white">{activeRoute.routeName}</h3>
              <p className="text-xs text-slate-400 mt-1">
                {activeRoute.origin} → {activeRoute.destination}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 py-4 border-y border-slate-800 tabular-nums">
              <div>
                <span className="text-xs text-slate-400">{isHi ? 'अनुमानित खुराक' : 'Estimated Dose'}</span>
                <p className="font-display text-2xl font-extrabold text-white mt-0.5">
                  {telemetryUnavailable ? '—' : `${activeRoute.estimatedInhaledPm25Ug} µg`}
                </p>
              </div>
              <div>
                <span className="text-xs text-slate-400">{isHi ? 'अंतर (बनाम मुख्य सड़क)' : 'Exposure Difference'}</span>
                <p
                  className={`font-display text-2xl font-extrabold mt-0.5 ${
                    telemetryUnavailable
                      ? 'text-slate-500'
                      : activeRoute.exposureDeltaPct <= 0
                        ? 'text-emerald-400'
                        : 'text-orange-400'
                  }`}
                >
                  {telemetryUnavailable
                    ? '—'
                    : activeRoute.exposureDeltaPct <= 0
                      ? `${activeRoute.exposureDeltaPct}%`
                      : `+${activeRoute.exposureDeltaPct}%`}
                </p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-white mb-2 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                {isHi ? 'कॉरिडोर कारक' : 'Corridor Factors'}
              </h4>
              <ul className="space-y-2 text-xs text-slate-300">
                {activeRoute.highlights.map((h) => (
                  <li key={h} className="leading-relaxed">
                    • {h}
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-800 text-[11px] text-slate-400 leading-relaxed">
              <strong className="text-slate-200">{isHi ? 'पद्धति:' : 'Methodology:'}</strong> {activeRoute.methodologyNote}
            </div>
          </aside>
        )}
      </div>

      {/* Custom Corridor & Departure Forecast Estimator */}
      <section className="bw-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {isHi
                  ? 'कस्टम कॉरिडोर और प्रस्थान समय पूर्वानुमान कैलकुलेटर'
                  : 'Custom Corridor & Departure Forecast Estimator'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {isHi
                  ? `${cityName} के पूर्वानुमान के साथ अपनी दूरी और प्रस्थान समय चुनकर अनुमानित खुराक देखें।`
                  : `Estimate inhaled PM2.5 across transit modes for a custom ${cityName} commute distance and forecasted departure hour.`}
              </p>
            </div>
          </div>
          <ProvenanceBadge provenance="ESTIMATE" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="bw-route-origin" className="text-[11px] font-semibold text-slate-300 block mb-1">
              {isHi ? 'प्रारंभिक स्थान (वैकल्पिक)' : 'Origin Locality (Optional)'}
            </label>
            <input
              id="bw-route-origin"
              type="text"
              value={customOrigin}
              onChange={(e) => setCustomOrigin(e.target.value)}
              placeholder={routes[0]?.origin || `${cityName} Home`}
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="bw-route-dest" className="text-[11px] font-semibold text-slate-300 block mb-1">
              {isHi ? 'गंतव्य स्थान (वैकल्पिक)' : 'Destination (Optional)'}
            </label>
            <input
              id="bw-route-dest"
              type="text"
              value={customDest}
              onChange={(e) => setCustomDest(e.target.value)}
              placeholder={routes[0]?.destination || `${cityName} Office`}
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="bw-route-dist" className="text-[11px] font-semibold text-slate-300 block mb-1">
              {isHi ? `दूरी: ${customDistanceKm} km` : `Commute Distance: ${customDistanceKm} km`}
            </label>
            <input
              id="bw-route-dist"
              type="range"
              min={2}
              max={45}
              step={1}
              value={customDistanceKm}
              onChange={(e) => setCustomDistanceKm(Number(e.target.value))}
              className="w-full accent-cyan-400 mt-2"
            />
          </div>

          <div>
            <label htmlFor="bw-route-slot" className="text-[11px] font-semibold text-slate-300 block mb-1 flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5 text-cyan-400" />
              {isHi ? 'प्रस्थान पूर्वानुमान समय' : 'Departure Forecast Slot'}
            </label>
            <select
              id="bw-route-slot"
              value={selectedSlotIdx}
              onChange={(e) => setSelectedSlotIdx(Number(e.target.value))}
              disabled={departureSlots.length === 0 || telemetryUnavailable}
              className="w-full h-10 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 disabled:opacity-50"
            >
              {departureSlots.length === 0 ? (
                <option value={0}>Current Baseline ({cityPm25} µg/m³)</option>
              ) : (
                departureSlots.map((slot, idx) => (
                  <option key={slot.isoTime} value={idx}>
                    {slot.label} — Est. AQI {slot.aqi} (PM2.5 {slot.pm25})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {telemetryUnavailable ? (
          <div className="p-4 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-200">
            {isHi
              ? 'बाहरी टेलीमेट्री अनुपलब्ध होने के कारण कस्टम मार्ग अनुमान नहीं दिखाया जा सकता।'
              : 'Custom corridor estimates are withheld while city PM2.5 telemetry is UNAVAILABLE.'}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
              {customModeEstimates.map((est) => (
                <div key={est.id} className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      {isHi ? est.labelHi : est.labelEn}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-semibold ${
                        est.deltaVsArterialPct <= 0 ? 'text-emerald-300' : 'text-orange-300'
                      }`}
                    >
                      {est.deltaVsArterialPct <= 0 ? `${est.deltaVsArterialPct}%` : `+${est.deltaVsArterialPct}%`}
                    </span>
                  </div>
                  <p className="font-display text-xl font-extrabold text-white">
                    {est.inhaledUg} µg
                  </p>
                  <p className="text-[11px] text-slate-400">
                    ~{est.durationMin} min · {est.corridorPm} µg/m³ corridor est.
                  </p>
                </div>
              ))}
            </div>

            <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
              <span>
                <strong className="text-slate-200">{customOrigin.trim() || routes[0]?.origin}</strong> →{' '}
                <strong className="text-slate-200">{customDest.trim() || routes[0]?.destination}</strong> ({customDistanceKm} km @{' '}
                {activeSlot ? activeSlot.label : 'Now'}, {slotPm25} µg/m³ baseline)
              </span>
              {timingSavingsPct > 0 && (
                <span className="text-emerald-300 font-semibold">
                  {isHi
                    ? `अधिकतम जोखिम के बजाय सबसे स्वच्छ समय में निकलने पर ~${timingSavingsPct}% कम PM2.5 जोखिम`
                    : `Cleanest vs peak forecast departure shifts background PM2.5 by ~${timingSavingsPct}%`}
                </span>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
