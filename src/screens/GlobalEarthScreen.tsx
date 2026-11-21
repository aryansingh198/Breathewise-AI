import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Compass,
  Globe2,
  Loader2,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { EarthGlobe3D } from '../components/EarthGlobe3D';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import {
  ALL_WORLD_CITIES,
  GLOBAL_BENCHMARK_CITIES,
  INDIAN_CITIES,
} from '../data/indianCities';
import { CPCB_REFERENCE_STATIONS, findNearestReferenceStation } from '../data/indiaLocations';
import type {
  CityAirSnapshot,
  CityProfile,
  GlobalRankingsResponse,
  LanguageCode,
} from '../types/airQuality';
import { fetchJsonSafe } from '../utils/apiClient';
import { getCpcbStyling } from '../utils/cpcb';
import {
  EARTH_ATTRIBUTIONS,
  type EarthSearchResult,
  findParentCityForStation,
  formatCoordPair,
  searchEarthCatalog,
} from '../utils/earthGeography';

interface GlobalEarthScreenProps {
  selectedCity: CityProfile;
  activeSnapshot: CityAirSnapshot | null;
  globalRankings: GlobalRankingsResponse | null;
  rankingsLoading: boolean;
  onRefreshRankings: () => void;
  onSelectCity: (city: CityProfile) => void;
  language: LanguageCode;
}

const RECENT_LOCATIONS_KEY = 'bw_recent_earth_locations_v1';

function loadRecentLocations(): CityProfile[] {
  try {
    const raw = window.localStorage.getItem(RECENT_LOCATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CityProfile[]).slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function GlobalEarthScreen({
  selectedCity,
  activeSnapshot,
  globalRankings,
  rankingsLoading,
  onRefreshRankings,
  onSelectCity,
  language,
}: GlobalEarthScreenProps) {
  const isHi = language === 'hi';

  // Geographic Drill-Down State: Country -> State/Region -> City -> Reference Station
  const [drillCountry, setDrillCountry] = useState<string>(selectedCity.country || 'India');
  const [drillState, setDrillState] = useState<string>('ALL');

  // Sync Geographic Drill-Down when selectedCity changes externally
  useEffect(() => {
    setDrillCountry(selectedCity.country || 'India');
    setDrillState('ALL');
  }, [selectedCity.id, selectedCity.country]);

  // Advanced Location Search + Recent History + Keyboard Navigation
  const [flyQuery, setFlyQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [remoteMatches, setRemoteMatches] = useState<EarthSearchResult[]>([]);
  const [flySearching, setFlySearching] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [recentCities, setRecentCities] = useState<CityProfile[]>(loadRecentLocations);
  const [flyRequest, setFlyRequest] = useState<{ cityId: string; zoomDistance?: number; seq: number }>({
    cityId: selectedCity.id,
    seq: 0,
  });
  const flySeqRef = useRef(0);

  const recordRecentCity = (city: CityProfile) => {
    setRecentCities((prev) => {
      const next = [city, ...prev.filter((c) => c.id !== city.id)].slice(0, 6);
      try {
        window.localStorage.setItem(RECENT_LOCATIONS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  // Synchronous client catalog results across Countries, States/UTs, Districts, Cities, Stations
  const catalogMatches = useMemo(() => searchEarthCatalog(flyQuery), [flyQuery]);

  // Live Open-Meteo / Nominatim remote fallback/augmentation for unlisted towns worldwide
  useEffect(() => {
    const q = flyQuery.trim();
    if (!q) {
      setRemoteMatches([]);
      setFlySearching(false);
      return;
    }
    setHighlightIdx(0);
    setFlySearching(true);
    const timer = setTimeout(async () => {
      const seq = ++flySeqRef.current;
      const res = await fetchJsonSafe<{ results?: CityProfile[] }>(
        `/api/cities/search?q=${encodeURIComponent(q)}`,
        { timeoutMs: 7000 }
      );
      if (seq !== flySeqRef.current) return;
      if (res.ok && res.data?.results) {
        const mapped: EarthSearchResult[] = res.data.results.slice(0, 6).map((c) => ({
          id: `remote-${c.id}`,
          kind: c.locationType === 'district' ? 'district' : c.locationType === 'locality' ? 'locality' : 'city',
          title: c.hindiName ? `${c.name} (${c.hindiName})` : c.name,
          subtitle: `${c.district && c.district !== c.name ? `${c.district}, ` : ''}${c.state}, ${c.country}`,
          city: c,
          zoomDistance: 1.95,
        }));
        setRemoteMatches(mapped);
      } else {
        setRemoteMatches([]);
      }
      setFlySearching(false);
    }, 240);
    return () => clearTimeout(timer);
  }, [flyQuery]);

  const combinedSearchMatches = useMemo(() => {
    const byCityId = new Map<string, EarthSearchResult>();
    for (const item of catalogMatches) {
      byCityId.set(item.id, item);
    }
    for (const rem of remoteMatches) {
      const dup = Array.from(byCityId.values()).some((x) => x.city.id === rem.city.id);
      if (!dup) {
        byCityId.set(rem.id, rem);
      }
    }
    return Array.from(byCityId.values()).slice(0, 14);
  }, [catalogMatches, remoteMatches]);

  const selectAndFly = (city: CityProfile, zoomDistance?: number) => {
    setDrillCountry(city.country || 'India');
    setDrillState('ALL');
    recordRecentCity(city);
    onSelectCity(city);
    setFlyRequest((prev) => ({
      cityId: city.id,
      zoomDistance,
      seq: prev.seq + 1,
    }));
    setFlyQuery('');
    setSearchFocused(false);
  };

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setFlyQuery('');
      setSearchFocused(false);
      return;
    }
    if (combinedSearchMatches.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % combinedSearchMatches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + combinedSearchMatches.length) % combinedSearchMatches.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = combinedSearchMatches[highlightIdx] || combinedSearchMatches[0];
      if (chosen) selectAndFly(chosen.city, chosen.zoomDistance);
    }
  };

  const countries = useMemo(() => {
    const set = new Set<string>(['India']);
    for (const c of ALL_WORLD_CITIES) {
      set.add(c.country || 'India');
    }
    return Array.from(set);
  }, []);

  const statesInCountry = useMemo(() => {
    const set = new Set<string>();
    for (const c of ALL_WORLD_CITIES) {
      if ((c.country || 'India') === drillCountry) {
        set.add(c.state);
      }
    }
    return ['ALL', ...Array.from(set).sort()];
  }, [drillCountry]);

  const drillCities = useMemo(() => {
    return ALL_WORLD_CITIES.filter((c) => {
      const cCountry = c.country || 'India';
      if (cCountry !== drillCountry) return false;
      if (drillState !== 'ALL' && c.state !== drillState) return false;
      return true;
    });
  }, [drillCountry, drillState]);

  const stationsInDrillView = useMemo(() => {
    if (drillCountry !== 'India') return [];
    return CPCB_REFERENCE_STATIONS.filter((st) =>
      drillState === 'ALL' ? true : st.state.toLowerCase() === drillState.toLowerCase()
    ).slice(0, 8);
  }, [drillCountry, drillState]);

  const nearestStation = useMemo(
    () => findNearestReferenceStation(selectedCity.lat, selectedCity.lon),
    [selectedCity.lat, selectedCity.lon]
  );

  const flyPresets = useMemo(
    () => [
      { label: 'India Overview', city: INDIAN_CITIES[0], dist: 2.38 },
      { label: 'Delhi NCR', city: INDIAN_CITIES.find((c) => c.id === 'delhi')!, dist: 1.82 },
      { label: 'Auraiya · UP', city: INDIAN_CITIES.find((c) => c.id === 'auraiya')!, dist: 1.85 },
      { label: 'Mumbai', city: INDIAN_CITIES.find((c) => c.id === 'mumbai')!, dist: 1.88 },
      { label: 'Bengaluru', city: INDIAN_CITIES.find((c) => c.id === 'bengaluru')!, dist: 1.88 },
      { label: 'London · UK', city: GLOBAL_BENCHMARK_CITIES.find((c) => c.id === 'global-london')!, dist: 2.05 },
      { label: 'Tokyo · JP', city: GLOBAL_BENCHMARK_CITIES.find((c) => c.id === 'global-tokyo')!, dist: 2.05 },
      { label: 'New York · US', city: GLOBAL_BENCHMARK_CITIES.find((c) => c.id === 'global-new-york')!, dist: 2.05 },
      { label: 'Sydney · AU', city: GLOBAL_BENCHMARK_CITIES.find((c) => c.id === 'global-sydney')!, dist: 2.05 },
    ].filter((x) => Boolean(x.city)),
    []
  );

  const aqiStyle = activeSnapshot ? getCpcbStyling(activeSnapshot.category) : null;
  const pm25Val = activeSnapshot?.pollutants.find((p) => p.id === 'pm25')?.value ?? null;
  const pm10Val = activeSnapshot?.pollutants.find((p) => p.id === 'pm10')?.value ?? null;

  const kindBadgeLabel: Record<EarthSearchResult['kind'], string> = {
    country: 'Country',
    state: 'State/UT',
    district: 'District',
    city: 'City',
    locality: 'Locality',
    station: 'CAAQMS Ref',
  };

  return (
    <div className="space-y-6">
      {/* Header Command Strip */}
      <div className="bw-summit-banner rounded-2xl p-5 sm:p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-mono text-cyan-300 uppercase tracking-wider">
              <Globe2 className="w-4 h-4" />
              <span>
                {isHi
                  ? '3D ग्लोबल वायु गुणवत्ता और भारत भू-स्थानिक कमान'
                  : 'Global Earth & India Deep Exploration Platform'}
              </span>
            </div>
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-white">
              {isHi
                ? 'Natural Earth 3D ग्लोब और मल्टी-लेयर मानचित्र एक्सप्लोरर'
                : 'Interactive 3D Earth, Intelligent Labels & Multi-Mode Map Explorer'}
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              {isHi
                ? 'Natural Earth 1:50m तटीय सीमाएं, ज़ूम-आधारित बुद्धिमान लेबल, OpenStreetMap स्ट्रीट व्यू, प्रदूषण हीटमैप और भारत के सभी 28 राज्यों व 8 केंद्र शासित प्रदेशों की खोज।'
                : 'Explore Natural Earth 1:50m coastlines & country boundaries, zoom through Global → Country → State → City & CAAQMS Station tiers, switch Realistic / Satellite / Dark / OSM Street modes, or double-click any location to zoom.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onRefreshRankings}
            disabled={rankingsLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${rankingsLoading ? 'animate-spin' : ''}`} />
            {rankingsLoading
              ? isHi
                ? 'वैश्विक ग्रिड सिंक...'
                : 'Syncing Global Grid...'
              : isHi
                ? 'ग्लोबल ग्रिड रीफ्रेश करें'
                : 'Refresh Global Grid'}
          </button>
        </div>

        {/* Advanced Multi-Entity Search (Countries, States, Districts, Cities, Stations) + Recents */}
        <div className="mt-4 pt-4 border-t border-white/10 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="relative flex-1 max-w-xl">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#071026]/95 border border-cyan-500/35 focus-within:border-cyan-400">
                <Search className="w-4 h-4 text-cyan-400 shrink-0" />
                <input
                  type="text"
                  value={flyQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setFlyQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  placeholder={
                    isHi
                      ? 'देश, राज्य, जिला, शहर या CAAQMS स्टेशन खोजें (जैसे Auraiya, Uttarakhand, ITO, Japan)...'
                      : 'Search country, state, district, city, or CPCB station (e.g. Auraiya, Uttarakhand, ITO, Tokyo)...'
                  }
                  aria-label="Search country, state, district, city, or monitoring station on Earth"
                  className="w-full bg-transparent text-xs text-white placeholder:text-slate-400 focus:outline-none"
                />
                {flyQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setFlyQuery('');
                      setHighlightIdx(0);
                    }}
                    aria-label="Clear globe location search"
                    className="p-0.5 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                {flySearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />}
              </div>

              {searchFocused && flyQuery.trim().length > 0 && (
                <div
                  role="listbox"
                  className="absolute left-0 right-0 mt-1.5 bg-[#070E22] border border-cyan-500/40 rounded-xl shadow-2xl z-30 max-h-72 overflow-y-auto divide-y divide-slate-800/80"
                >
                  {combinedSearchMatches.length === 0 && !flySearching ? (
                    <p className="px-3 py-3 text-xs text-slate-400">
                      No matching country, state, district, city, or CPCB station found for &ldquo;{flyQuery}&rdquo;.
                    </p>
                  ) : (
                    combinedSearchMatches.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={idx === highlightIdx}
                        onClick={() => selectAndFly(item.city, item.zoomDistance)}
                        className={`w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                          idx === highlightIdx ? 'bg-cyan-500/20' : 'hover:bg-cyan-500/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-cyan-300 border border-cyan-500/25 shrink-0">
                              {kindBadgeLabel[item.kind]}
                            </span>
                            <p className="text-xs font-bold text-white truncate">{item.title}</p>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">{item.subtitle}</p>
                        </div>
                        <span className="text-[10px] font-mono text-cyan-300 shrink-0">Fly-To →</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {recentCities.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 font-mono text-slate-400 mr-0.5">
                  <Clock className="w-3 h-3 text-cyan-400" />
                  Recent:
                </span>
                {recentCities.slice(0, 4).map((rc) => (
                  <button
                    key={`recent-${rc.id}`}
                    type="button"
                    onClick={() => selectAndFly(rc, 1.92)}
                    className="px-2 py-1 rounded-md bg-slate-900/90 border border-slate-700 hover:border-cyan-400/50 text-slate-200 font-medium"
                  >
                    {rc.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-cyan-300 mr-1">
              {isHi ? 'फ़्लाई-टू प्रीसेट:' : 'Quick Fly-To:'}
            </span>
            {flyPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => selectAndFly(preset.city, preset.dist)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                  selectedCity.id === preset.city.id && preset.label !== 'India Overview'
                    ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                    : preset.label === 'India Overview'
                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40 hover:border-emerald-300'
                      : 'bg-[#071026]/85 text-slate-200 border-cyan-500/25 hover:border-cyan-400/60'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Split: Larger Responsive Globe (left 8 cols) + Active Location & India Deep Explorer (right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-[#0B132B] border border-cyan-500/25 shadow-2xl rounded-2xl p-3 sm:p-4">
          <EarthGlobe3D
            selectedCity={selectedCity}
            activeSnapshot={activeSnapshot}
            rankings={globalRankings?.items ?? []}
            onSelectCity={(city) => {
              recordRecentCity(city);
              onSelectCity(city);
            }}
            language={language}
            flyRequest={flyRequest}
          />
        </div>

        <div className="xl:col-span-4 space-y-4">
          {/* Active Target Telemetry & Provenance Inspector */}
          <div className="bw-card rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[11px] font-mono text-cyan-400 uppercase tracking-wider">
                  {isHi ? 'सक्रिय लोकेशन टेलीमेट्री' : 'Locked Location Telemetry'}
                </span>
                <h3 className="font-display text-lg font-bold text-white mt-0.5 truncate">
                  {selectedCity.name}
                </h3>
                <p className="text-xs text-slate-400">
                  {selectedCity.district && selectedCity.district !== selectedCity.name
                    ? `${selectedCity.district}, `
                    : ''}
                  {selectedCity.state}, {selectedCity.country || 'India'}
                </p>
              </div>
              {activeSnapshot && <ProvenanceBadge provenance={activeSnapshot.provenance} />}
            </div>

            {activeSnapshot && activeSnapshot.provenance !== 'UNAVAILABLE' ? (
              <div className="space-y-2.5 tabular-nums">
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                    <span className="text-[11px] text-slate-400 block">AQI (CPCB Scale)</span>
                    <span className="font-display text-2xl font-extrabold text-white">
                      {activeSnapshot.aqi}
                    </span>
                    {aqiStyle && (
                      <span className={`inline-block ml-1.5 text-xs font-semibold ${aqiStyle.textClass}`}>
                        {activeSnapshot.category}
                      </span>
                    )}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
                    <span className="text-[11px] text-slate-400 block">Dominant / PM</span>
                    <span className="font-display text-lg font-extrabold text-cyan-300">
                      {activeSnapshot.dominantPollutant}
                    </span>
                    <span className="block text-[11px] font-mono text-slate-300">
                      PM2.5: {pm25Val ?? '—'} · PM10: {pm10Val ?? '—'} µg/m³
                    </span>
                  </div>
                </div>
                <p className="text-[11px] font-mono text-slate-400 flex items-center justify-between gap-2">
                  <span>{activeSnapshot.sourceName}</span>
                  <span>
                    Obs: {new Date(activeSnapshot.observationTimestampIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </p>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                Telemetry unavailable or awaiting sync for {selectedCity.name}.
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
                  <Radio className="w-3.5 h-3.5 text-cyan-400" />
                  Station & Model Distinction
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-amber-300 border border-amber-500/30">
                  {activeSnapshot?.cpcbStationStatus === 'UNAVAILABLE' || !activeSnapshot
                    ? 'CPCB FEED UNAVAILABLE'
                    : 'CAMS + CAAQMS'}
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                {!Number.isFinite(selectedCity.lat) || !Number.isFinite(selectedCity.lon)
                  ? 'Geographic coordinates unavailable for this location. No synthetic telemetry generated.'
                  : nearestStation.distanceKm > 450 ||
                      nearestStation.stationCoverageLabel === 'Global CAMS Atmospheric Model Grid'
                    ? `Coordinates (${formatCoordPair(selectedCity.lat, selectedCity.lon)}) lie outside India CPCB CAAQMS coverage; metrics come strictly from Open-Meteo Copernicus CAMS global grid.`
                    : `${nearestStation.stationCoverageLabel}. Nearest CAAQMS station: ${nearestStation.name} (${nearestStation.agency}, ${nearestStation.distanceKm} km away · live feed requires CPCB_API_KEY).`}
              </p>
            </div>
          </div>

          {/* India Deep Exploration & Global Geographic Drill-Down */}
          <div className="bw-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Compass className="w-4 h-4 text-cyan-400" />
                <span>{isHi ? 'भारत और वैश्विक ड्रिल-डाउन' : 'India & Global Drill-Down'}</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400">{drillCities.length} locations</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  1. Country
                </label>
                <select
                  value={drillCountry}
                  onChange={(e) => {
                    setDrillCountry(e.target.value);
                    setDrillState('ALL');
                  }}
                  aria-label="Filter globe drill-down by country"
                  className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-white"
                >
                  {countries.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  2. State / UT / Region
                </label>
                <select
                  value={drillState}
                  onChange={(e) => {
                    const nextSt = e.target.value;
                    setDrillState(nextSt);
                    if (nextSt !== 'ALL') {
                      const firstCity = ALL_WORLD_CITIES.find(
                        (c) => (c.country || 'India') === drillCountry && c.state === nextSt
                      );
                      if (firstCity) selectAndFly(firstCity, 2.02);
                    }
                  }}
                  aria-label="Filter globe drill-down by state or region"
                  className="w-full px-2.5 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs font-semibold text-white"
                >
                  {statesInCountry.map((s) => (
                    <option key={s} value={s}>
                      {s === 'ALL' ? 'All States / Regions' : s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {drillCities.map((c) => {
                const ranked = globalRankings?.items.find((r) => r.city.id === c.id);
                const active = selectedCity.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectAndFly(c, c.locationType === 'locality' ? 1.68 : 1.92)}
                    className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                      active
                        ? 'bg-cyan-500/20 border-cyan-400/60 text-white'
                        : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate flex items-center gap-1.5">
                        <MapPin className="w-3 h-3 text-cyan-400 shrink-0" />
                        <span>{c.name}</span>
                      </p>
                      <p className="text-[10px] font-mono text-slate-400 truncate">
                        {c.district && c.district !== c.name ? `${c.district} · ` : ''}
                        {c.state} · {c.lat.toFixed(2)}°, {c.lon.toFixed(2)}°
                      </p>
                    </div>
                    {ranked && ranked.aqi !== null ? (
                      <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[11px] font-mono font-bold text-cyan-300 tabular-nums shrink-0">
                        AQI {ranked.aqi}
                      </span>
                    ) : (
                      <Navigation className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Step 3: Regional CAAQMS Monitoring Stations */}
            <div className="pt-2.5 border-t border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-300">
                  3. Reference Monitoring Stations
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-amber-300 border border-amber-500/30">
                  CPCB FEED UNAVAILABLE
                </span>
              </div>
              {stationsInDrillView.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {stationsInDrillView.map((st) => (
                    <button
                      key={`st-chip-${st.name}`}
                      type="button"
                      onClick={() => {
                        const parent = findParentCityForStation(st.lat, st.lon, st.city);
                        selectAndFly(
                          {
                            ...parent,
                            lat: st.lat,
                            lon: st.lon,
                            referenceStation: `${st.name} (${st.agency})`,
                          },
                          1.7
                        );
                      }}
                      className="px-2 py-1 rounded-md bg-slate-900/90 border border-amber-500/30 hover:border-amber-400 text-[10px] font-mono text-amber-200 truncate max-w-full"
                      title={`${st.name} · ${st.agency} (${st.lat.toFixed(2)}°, ${st.lon.toFixed(2)}°)`}
                    >
                      {st.name.replace(' CAAQMS Station', '')} ({st.agency})
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  {drillCountry === 'India'
                    ? `No cataloged CAAQMS station inside ${drillState}; nearest is ${nearestStation.name} (${nearestStation.distanceKm} km away).`
                    : `International region (${drillCountry}) uses Copernicus CAMS global atmospheric grid.`}
                </p>
              )}
              <p className="text-[10px] font-mono text-slate-500 leading-relaxed">
                {EARTH_ATTRIBUTIONS.naturalEarth} · {EARTH_ATTRIBUTIONS.camsModel}.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
