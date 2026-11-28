import {
  ALL_WORLD_CITIES,
  DEMO_CITY_SEEDS,
  filterGlobalCatalog,
  filterIndianLocations,
  findNearestReferenceStation,
  GLOBAL_BENCHMARK_CITIES,
  hasDevanagariScript,
  haversineDistanceKm,
  INDIAN_CITIES,
  resolveCanonicalCityQuery,
} from '../src/data/indianCities.ts';
import type {
  AqiMethodologyInfo,
  CityAirSnapshot,
  CityProfile,
  DailyForecastPoint,
  DataProvenance,
  GlobalCityRankingItem,
  GlobalRankingsResponse,
  HourlyPoint,
  PollutantMetric,
  PredictiveHorizonMetric,
  PredictiveSummary,
} from '../src/types/airQuality.ts';
import {
  computeCpcbSubIndex,
  type CpcbPollutantId,
  getCpcbCategory,
  getCpcbHealthImpact,
  getWindCardinal,
  isValidConcentration,
  validateCpcbCompositeInputs,
} from '../src/utils/cpcb.ts';

function getLeadTimeUncertainty(hoursAhead: number, windKmh: number | null): {
  uncertaintyPct: number;
  confidenceTier: HourlyPoint['confidenceTier'];
} {
  if (hoursAhead <= 0) {
    return { uncertaintyPct: 8, confidenceTier: 'Observed' };
  }
  // Low wind speeds cause higher boundary-layer accumulation variance
  const stagnationPenalty = windKmh !== null && windKmh < 7 ? 4 : 0;
  if (hoursAhead <= 24) {
    return { uncertaintyPct: 12 + stagnationPenalty, confidenceTier: 'High (0–24h)' };
  }
  if (hoursAhead <= 48) {
    return { uncertaintyPct: 20 + stagnationPenalty, confidenceTier: 'Moderate (24–48h)' };
  }
  return { uncertaintyPct: 28 + stagnationPenalty, confidenceTier: 'Lower (48–72h)' };
}

function buildPredictiveSummary(
  hourlyPoints: HourlyPoint[],
  dailyForecast: DailyForecastPoint[],
  nowMs: number,
  provenance: 'FORECAST' | 'DEMO DATA',
  windKmh: number | null,
  humidityPct: number | null
): PredictiveSummary | undefined {
  const futurePoints = hourlyPoints.filter((pt) => new Date(pt.isoTime).getTime() > nowMs);
  const sourcePool = futurePoints.length > 0 ? futurePoints : hourlyPoints;
  if (sourcePool.length === 0) return undefined;

  const horizons: PredictiveHorizonMetric[] = ([24, 48, 72] as const).map((horizonHours) => {
    const cutoffMs = nowMs + horizonHours * 3600_000;
    const prevCutoffMs = horizonHours === 24 ? nowMs : nowMs + (horizonHours - 24) * 3600_000;
    const slice = sourcePool.filter((pt) => {
      const t = new Date(pt.isoTime).getTime();
      return t > prevCutoffMs && t <= cutoffMs;
    });
    const activeSlice = slice.length > 0 ? slice : sourcePool.slice(0, Math.min(sourcePool.length, 24));
    const avgAqi = Math.round(activeSlice.reduce((s, p) => s + p.aqi, 0) / activeSlice.length);
    const minAqi = Math.min(...activeSlice.map((p) => p.lowAqi ?? p.aqi));
    const maxAqi = Math.max(...activeSlice.map((p) => p.highAqi ?? p.aqi));
    const unc = getLeadTimeUncertainty(horizonHours, windKmh);
    const confidenceLabel: PredictiveHorizonMetric['confidenceLabel'] =
      horizonHours === 24 ? 'High' : horizonHours === 48 ? 'Moderate' : 'Lower';

    return {
      horizonHours,
      label: horizonHours === 24 ? 'Next 24 Hours' : horizonHours === 48 ? '24–48h Outlook' : '3-Day Window',
      avgAqi,
      minAqi,
      maxAqi,
      uncertaintyPct: unc.uncertaintyPct,
      confidenceLabel,
      category: getCpcbCategory(avgAqi),
      provenance,
    };
  });

  if (dailyForecast.length >= 4) {
    const d7Slice = dailyForecast.slice(0, Math.min(7, dailyForecast.length));
    const avg7 = Math.round(d7Slice.reduce((s, d) => s + d.avgAqi, 0) / d7Slice.length);
    const min7 = Math.min(...d7Slice.map((d) => d.minAqi));
    const max7 = Math.max(...d7Slice.map((d) => d.maxAqi));
    const unc7 = 36 + (windKmh !== null && windKmh < 7 ? 4 : 0);
    horizons.push({
      horizonHours: 168,
      label: `${d7Slice.length}-Day Horizon`,
      avgAqi: avg7,
      minAqi: min7,
      maxAqi: max7,
      uncertaintyPct: unc7,
      confidenceLabel: 'Lower',
      category: getCpcbCategory(avg7),
      provenance,
    });
  }

  const next24 = sourcePool.slice(0, Math.min(24, sourcePool.length));
  const cleanest = next24.reduce((best, p) => (p.aqi < best.aqi ? p : best), next24[0]);
  const peak = next24.reduce((worst, p) => (p.aqi > worst.aqi ? p : worst), next24[0]);

  const firstSlice = next24.slice(0, Math.max(1, Math.floor(next24.length / 2)));
  const secondSlice = next24.slice(Math.floor(next24.length / 2));
  const firstAvg = firstSlice.reduce((s, p) => s + p.aqi, 0) / firstSlice.length;
  const secondAvg = secondSlice.length
    ? secondSlice.reduce((s, p) => s + p.aqi, 0) / secondSlice.length
    : firstAvg;
  const trendDeltaPct = firstAvg > 0 ? Math.round(((secondAvg - firstAvg) / firstAvg) * 100) : 0;
  const trendDirection: PredictiveSummary['trendDirection'] =
    trendDeltaPct >= 8 ? 'rising' : trendDeltaPct <= -8 ? 'falling' : 'stable';

  const weatherCorrelationNote =
    windKmh === null
      ? 'Surface wind unavailable; dispersion correlation confidence reduced.'
      : windKmh < 7
        ? `Calm surface wind (${windKmh} km/h) reduces boundary-layer dilution, amplifying diurnal morning/evening PM2.5 peaks${humidityPct !== null && humidityPct > 70 ? ` with ${humidityPct}% RH hygroscopic particle growth` : ''}.`
        : windKmh >= 14
          ? `Brisk wind (${windKmh} km/h) supports active horizontal plume dispersion and lowers nocturnal stagnation.`
          : `Moderate wind (${windKmh} km/h) yields partial afternoon mixing while preserving mild evening accumulation.`;

  const hotspotSummary =
    peak.aqi > 250
      ? `Elevated particulate hotspot peak (${peak.label} ~AQI ${peak.aqi}) driven by ${cleanest.aqi < peak.aqi * 0.8 ? 'diurnal inversion trapping' : 'sustained regional loading'}.`
      : peak.aqi > 150
        ? `Moderate-to-Poor accumulation peak expected around ${peak.label} (~AQI ${peak.aqi}).`
        : `Low hotspot persistence across next 24h (peak ~AQI ${peak.aqi} at ${peak.label}).`;

  return {
    horizons,
    cleanestWindowLabel: cleanest.label,
    cleanestWindowAqi: cleanest.aqi,
    peakRiskWindowLabel: peak.label,
    peakRiskWindowAqi: peak.aqi,
    trendDirection,
    trendDeltaPct,
    weatherCorrelationNote,
    hotspotSummary,
    methodologyNote:
      provenance === 'FORECAST'
        ? 'Derived from Open-Meteo Copernicus CAMS hourly model forecast (24h, 3-Day & 7-Day horizons). Uncertainty widens monotonically with lead time and low surface wind dispersion.'
        : 'Calibrated diurnal demo projection (24h, 3-Day & 7-Day) with synthetic lead-time uncertainty bands; switch to Live Feed for CAMS atmospheric forecasts.',
  };
}

export type AirFaultMode = 'timeout' | 'invalid' | 'stale' | 'unavailable' | 'unsupported' | null;

function wmoCodeToLabel(code: number): string {
  if (code === 0) return 'Clear Sky';
  if (code <= 3) return 'Partly Cloudy';
  if (code === 45 || code === 48) return 'Mist / Urban Haze';
  if (code >= 51 && code <= 67) return 'Light Rain / Drizzle';
  if (code >= 71 && code <= 77) return 'Snow / Sleet';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Hazy Conditions';
}

function dispersionGuidance(windKmh: number, humidityPct: number): string {
  if (windKmh < 7) {
    return 'Low wind speed (< 7 km/h) limits horizontal pollutant dispersion; particulates accumulate near ground level.';
  }
  if (windKmh < 14) {
    return humidityPct > 70
      ? 'Moderate breeze with elevated humidity; fine particulates may linger in morning hours.'
      : 'Moderate atmospheric mixing helps dilute peak traffic emissions.';
  }
  return 'Brisk surface wind (> 14 km/h) actively disperses urban particulate plumes.';
}

function buildRecommendations(aqi: number, windKmh: number | null, cityName: string) {
  const safeWind = windKmh ?? 8;
  if (aqi > 300) {
    return [
      {
        id: 'rec-mask',
        title: 'Wear fitted N95 / FFP2 respirator outdoors',
        detail: `${cityName} is in the Very Poor/Severe CPCB tier. Avoid prolonged outdoor exertion and keep commutes inside enclosed AC/filtered transit.`,
        priority: 'high' as const,
        audience: 'All residents',
      },
      {
        id: 'rec-indoor',
        title: 'Seal windows & run HEPA air purification',
        detail: 'Switch indoor purifiers to Auto/Turbo and disable fresh-air intake dampers until PM2.5 drops below 90 µg/m³.',
        priority: 'high' as const,
        audience: 'Homes & classrooms',
      },
      {
        id: 'rec-family',
        title: 'Move school play & senior walks indoors',
        detail: 'Children, elderly, and asthma-sensitive members should avoid morning and late-evening outdoor activity.',
        priority: 'high' as const,
        audience: 'Sensitive groups',
      },
    ];
  }

  if (aqi > 200) {
    return [
      {
        id: 'rec-commute',
        title: 'Prefer Metro or recirculated EV transit',
        detail: `Arterial roadways in ${cityName} concentrate diesel NO2 and PM2.5. Select enclosed rail or cabin-filtered commutes.`,
        priority: 'high' as const,
        audience: 'Daily commuters',
      },
      {
        id: 'rec-timing',
        title: 'Schedule essential errands between 13:00–16:00',
        detail:
          safeWind >= 8
            ? 'Afternoon boundary-layer mixing typically provides better dispersion than early morning.'
            : 'Keep outdoor walks brief and stay away from major traffic junctions.',
        priority: 'medium' as const,
        audience: 'General public',
      },
      {
        id: 'rec-indoor-2',
        title: 'Run kitchen exhaust & HEPA on Eco/Auto',
        detail: 'Prevent cooking PM2.5 spikes from compounding ambient infiltration.',
        priority: 'medium' as const,
        audience: 'Households',
      },
    ];
  }

  if (aqi > 100) {
    return [
      {
        id: 'rec-sensitive',
        title: 'Pace outdoor cardio for sensitive groups',
        detail: `${cityName} shows Moderate CPCB air quality. Asthma and cardiac-sensitive individuals should shorten intense outdoor runs.`,
        priority: 'medium' as const,
        audience: 'Sensitive groups',
      },
      {
        id: 'rec-vent',
        title: 'Targeted midday cross-ventilation',
        detail: 'Open windows briefly during afternoon hours when wind dispersion peaks; close during rush hour.',
        priority: 'low' as const,
        audience: 'Indoor spaces',
      },
      {
        id: 'rec-eco',
        title: 'Choose low-emission transit corridors',
        detail: 'Opting for metro, cycle greenways, or shared EVs reduces roadside exposure and local tailpipe NO2.',
        priority: 'low' as const,
        audience: 'Commuters',
      },
    ];
  }

  return [
    {
      id: 'rec-good-vent',
      title: 'Ideal window for natural cross-ventilation',
      detail: `${cityName} currently sits in the ${aqi <= 50 ? 'Good' : 'Satisfactory'} CPCB band. Open cross-facing windows to flush indoor CO2.`,
      priority: 'low' as const,
      audience: 'Households & offices',
    },
    {
      id: 'rec-good-out',
      title: 'Green-light outdoor activity & active commuting',
      detail: 'Favorable air conditions for morning walks, children’s outdoor play, and cycling routes.',
      priority: 'low' as const,
      audience: 'All residents',
    },
  ];
}

function parseOpenMeteoTimeToIso(localTimeStr: string | undefined, utcOffsetSec: number | undefined): string {
  if (!localTimeStr) return new Date().toISOString();
  // Open-Meteo returns YYYY-MM-DDTHH:MM without offset when timezone=auto.
  // Subtract utc_offset_seconds to convert back to an exact UTC ISO string.
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(localTimeStr);
  if (!match) {
    const parsed = new Date(localTimeStr);
    return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }
  const [, y, m, d, hh, mm] = match;
  const asUtcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0);
  const offsetMs = (utcOffsetSec ?? 0) * 1000;
  return new Date(asUtcMs - offsetMs).toISOString();
}

function assembleValidatedPollutants(
  raw: Partial<Record<CpcbPollutantId, number | null | undefined>>,
  sparklines: Partial<Record<CpcbPollutantId, number[]>>,
  provenance: DataProvenance,
  averagingBasis: string
): {
  pollutants: PollutantMetric[];
  aqi: number;
  dominantPollutant: string;
  methodology: AqiMethodologyInfo;
  validationError?: string;
} {
  const catalog: Array<{
    id: CpcbPollutantId;
    label: string;
    formula: string;
    unit: PollutantMetric['unit'];
    decimals: number;
    cpcbLimit24h: number;
    whoGuideline: number;
  }> = [
    { id: 'pm25', label: 'Fine Particulate Matter', formula: 'PM2.5', unit: 'µg/m³', decimals: 1, cpcbLimit24h: 60, whoGuideline: 15 },
    { id: 'pm10', label: 'Coarse Particulate Matter', formula: 'PM10', unit: 'µg/m³', decimals: 1, cpcbLimit24h: 100, whoGuideline: 45 },
    { id: 'no2', label: 'Nitrogen Dioxide', formula: 'NO₂', unit: 'µg/m³', decimals: 1, cpcbLimit24h: 80, whoGuideline: 25 },
    { id: 'o3', label: 'Ground-Level Ozone', formula: 'O₃', unit: 'µg/m³', decimals: 1, cpcbLimit24h: 100, whoGuideline: 100 },
    { id: 'so2', label: 'Sulphur Dioxide', formula: 'SO₂', unit: 'µg/m³', decimals: 1, cpcbLimit24h: 80, whoGuideline: 40 },
    { id: 'co', label: 'Carbon Monoxide', formula: 'CO', unit: 'mg/m³', decimals: 2, cpcbLimit24h: 2.0, whoGuideline: 4.0 },
  ];

  const pollutants: PollutantMetric[] = [];
  for (const item of catalog) {
    const val = raw[item.id];
    if (!isValidConcentration(val)) {
      continue;
    }
    const roundedVal = Number(val.toFixed(item.decimals));
    const subIndex = computeCpcbSubIndex(item.id, roundedVal);
    pollutants.push({
      id: item.id,
      label: item.label,
      formula: item.formula,
      value: roundedVal,
      unit: item.unit,
      subIndex,
      cpcbLimit24h: item.cpcbLimit24h,
      whoGuideline: item.whoGuideline,
      status: getCpcbCategory(subIndex),
      sparkline: sparklines[item.id] ?? [roundedVal],
      provenance,
    });
  }

  const validation = validateCpcbCompositeInputs(pollutants.map((p) => p.id));
  if (!validation.valid) {
    return {
      pollutants,
      aqi: 0,
      dominantPollutant: 'N/A',
      methodology: {
        validPollutantCount: pollutants.length,
        hasParticulateInput: validation.hasParticulate,
        cpcbThreePollutantRuleMet: false,
        averagingBasis,
        calculationProvenance: `Rejected CPCB composite AQI: ${validation.reason}`,
        primaryPollutantRationale: 'Insufficient validated pollutants to determine dominant species.',
      },
      validationError: validation.reason,
    };
  }

  const sorted = [...pollutants].sort((a, b) => b.subIndex - a.subIndex);
  const maxSub = sorted[0];
  const runnerUp = sorted[1];
  const scaleOriginNote =
    provenance === 'LIVE DATA'
      ? 'Official CPCB NAQI = Max(Sub-Indices)'
      : provenance === 'DEMO DATA'
        ? 'Demo AQI (India CPCB Breakpoints) = Max(Sub-Indices)'
        : 'CAMS Modeled AQI (India CPCB Breakpoints) = Max(Sub-Indices)';

  return {
    pollutants,
    aqi: maxSub.subIndex,
    dominantPollutant: maxSub.formula,
    methodology: {
      validPollutantCount: pollutants.length,
      hasParticulateInput: validation.hasParticulate,
      cpcbThreePollutantRuleMet: true,
      averagingBasis,
      calculationProvenance: `${scaleOriginNote} across ${pollutants.length} validated pollutants (${pollutants.map((p) => `${p.formula}=${p.subIndex}`).join(', ')}).${
        provenance === 'LIVE DATA' ? '' : ' Not an official CPCB physical station measurement.'
      }`,
      primaryPollutantRationale: `${maxSub.formula} (${maxSub.value} ${maxSub.unit} → sub-index ${maxSub.subIndex}) exceeds ${
        runnerUp ? `${runnerUp.formula} (sub-index ${runnerUp.subIndex})` : 'other monitored species'
      }.`,
    },
  };
}

export function buildDemoSnapshot(city: CityProfile): CityAirSnapshot {
  const seed = DEMO_CITY_SEEDS[city.id] ?? {
    pm25: 68,
    pm10: 124,
    no2: 39,
    o3: 45,
    so2: 12,
    coMg: 1.0,
    tempC: 25,
    humidityPct: 58,
    windKmh: 9.2,
    windDeg: 280,
    condition: 'Light Urban Haze',
  };

  const now = new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const hourlyTrend: HourlyPoint[] = [];

  for (let offset = -23; offset <= 168; offset++) {
    const t = new Date(nowMs + offset * 3600_000);
    const hr = t.getHours();
    const dayShift =
      offset > 24 && offset <= 48
        ? 0.94
        : offset > 48 && offset <= 96
          ? 0.91
          : offset > 96
            ? 0.95
            : 1.0;
    const diurnalFactor =
      (hr >= 7 && hr <= 10
        ? 1.14
        : hr >= 13 && hr <= 16
          ? 0.82
          : hr >= 20 || hr <= 2
            ? 1.18
            : 1.0) * dayShift;

    const pm25 = Number((seed.pm25 * diurnalFactor).toFixed(1));
    const pm10 = Number((seed.pm10 * diurnalFactor).toFixed(1));
    const no2 = Number((seed.no2 * (hr >= 8 && hr <= 21 ? 1.1 : 0.85)).toFixed(1));
    const o3 = Number((seed.o3 * (hr >= 12 && hr <= 16 ? 1.25 : 0.8)).toFixed(1));
    const aqi = Math.max(
      computeCpcbSubIndex('pm25', pm25),
      computeCpcbSubIndex('pm10', pm10),
      computeCpcbSubIndex('no2', no2),
      computeCpcbSubIndex('o3', o3)
    );
    const unc = getLeadTimeUncertainty(offset, seed.windKmh);
    const lowAqi = Math.max(5, Math.round(aqi * (1 - unc.uncertaintyPct / 100)));
    const highAqi = Math.min(500, Math.round(aqi * (1 + unc.uncertaintyPct / 100)));
    const monthDay = t.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const hhmm = `${String(hr).padStart(2, '0')}:00`;

    hourlyTrend.push({
      isoTime: t.toISOString(),
      label: offset > 12 || offset < 0 ? `${monthDay} ${hhmm}` : hhmm,
      aqi,
      lowAqi,
      highAqi,
      uncertaintyPct: unc.uncertaintyPct,
      confidenceTier: unc.confidenceTier,
      pm25,
      pm10,
      no2,
      o3,
      provenance: offset <= 0 ? 'DEMO DATA' : 'FORECAST',
    });
  }

  const pastPoints = hourlyTrend.slice(12, 24);
  const { pollutants, aqi, dominantPollutant, methodology } = assembleValidatedPollutants(
    {
      pm25: seed.pm25,
      pm10: seed.pm10,
      no2: seed.no2,
      o3: seed.o3,
      so2: seed.so2,
      co: seed.coMg,
    },
    {
      pm25: pastPoints.map((p) => p.pm25),
      pm10: pastPoints.map((p) => p.pm10),
      no2: pastPoints.map((p) => p.no2),
      o3: pastPoints.map((p) => p.o3),
      so2: pastPoints.map((_, i) => Number((seed.so2 * (0.9 + (i % 3) * 0.08)).toFixed(1))),
      co: pastPoints.map((_, i) => Number((seed.coMg * (0.92 + (i % 4) * 0.06)).toFixed(2))),
    },
    'DEMO DATA',
    'Calibrated synthetic baseline (not a live CPCB station 24h average)'
  );

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dailyForecast: DailyForecastPoint[] = [0, 1, 2, 3, 4, 5, 6].map((d) => {
    const dt = new Date(now.getTime() + d * 86400_000);
    const mod = d === 0 ? 1.0 : d === 1 ? 0.94 : d === 2 ? 0.89 : d === 3 ? 0.96 : d === 4 ? 1.03 : d === 5 ? 0.97 : 0.92;
    const avgAqi = Math.round(aqi * mod);
    const uncertaintyPct = d === 0 ? 10 : d === 1 ? 14 : d === 2 ? 22 : d === 3 ? 28 : d === 4 ? 32 : d === 5 ? 36 : 40;
    return {
      date: dt.toISOString().slice(0, 10),
      dayLabel: d === 0 ? 'Today' : dayNames[dt.getDay()],
      minAqi: Math.max(15, Math.round(avgAqi * (1 - uncertaintyPct / 100))),
      maxAqi: Math.min(500, Math.round(avgAqi * (1 + uncertaintyPct / 100))),
      avgAqi,
      uncertaintyPct,
      dominantPollutant,
      category: getCpcbCategory(avgAqi),
      provenance: 'DEMO DATA',
    };
  });

  const predictiveSummary = buildPredictiveSummary(
    hourlyTrend,
    dailyForecast,
    nowMs,
    'DEMO DATA',
    seed.windKmh,
    seed.humidityPct
  );

  const category = getCpcbCategory(aqi);

  return {
    city,
    aqi,
    category,
    dominantPollutant,
    healthImpact: getCpcbHealthImpact(category),
    provenance: 'DEMO DATA',
    measurementType: 'Calibrated Demo Baseline (Not Live Sensor / Not Official CPCB)',
    cpcbStationStatus: 'UNAVAILABLE',
    sourceName: 'BreatheWise Calibrated Demo Baseline',
    sourceDetails:
      'Representative seasonal demo profile computed with India CPCB NAQI breakpoints. Official CPCB station API is not connected.',
    officialCpcbConnected: false,
    nearestStation: findNearestReferenceStation(city.lat, city.lon),
    observationTimestampIso: nowIso,
    fetchedAtIso: nowIso,
    lastUpdatedIso: nowIso,
    dataAgeMinutes: 0,
    isStale: false,
    aqiMethodology: methodology,
    pollutants,
    weather: {
      temperatureC: seed.tempC,
      apparentTempC: seed.tempC - 1,
      humidityPct: seed.humidityPct,
      windSpeedKmh: seed.windKmh,
      windDirectionDeg: seed.windDeg,
      windCardinal: getWindCardinal(seed.windDeg),
      condition: seed.condition,
      dispersionNote: dispersionGuidance(seed.windKmh, seed.humidityPct),
      provenance: 'DEMO DATA',
    },
    hourlyTrend,
    predictiveSummary,
    dailyForecast,
    recommendations: buildRecommendations(aqi, seed.windKmh, city.name),
  };
}

function buildUnavailableSnapshot(city: CityProfile, reason: string): CityAirSnapshot {
  const nowIso = new Date().toISOString();
  return {
    city,
    aqi: 0,
    category: 'Satisfactory',
    dominantPollutant: 'N/A',
    healthImpact: 'Atmospheric telemetry could not be validated. Switch to Calibrated Demo Data or retry.',
    provenance: 'UNAVAILABLE',
    measurementType: 'Unavailable (No Validated CPCB or CAMS Data)',
    cpcbStationStatus: 'UNAVAILABLE',
    sourceName: 'Telemetry Unavailable',
    sourceDetails: `${reason} BreatheWise never fabricates live or station readings when upstream data is missing, invalid, or timed out.`,
    officialCpcbConnected: false,
    nearestStation: Number.isFinite(city.lat) && Number.isFinite(city.lon) ? findNearestReferenceStation(city.lat, city.lon) : undefined,
    observationTimestampIso: 'N/A',
    fetchedAtIso: nowIso,
    lastUpdatedIso: nowIso,
    dataAgeMinutes: null,
    isStale: false,
    aqiMethodology: {
      validPollutantCount: 0,
      hasParticulateInput: false,
      cpcbThreePollutantRuleMet: false,
      averagingBasis: 'Unavailable',
      calculationProvenance: `Calculation withheld: ${reason}`,
      primaryPollutantRationale: 'No validated pollutant inputs available.',
    },
    pollutants: [],
    weather: {
      temperatureC: null,
      apparentTempC: null,
      humidityPct: null,
      windSpeedKmh: null,
      windDirectionDeg: null,
      windCardinal: 'N/A',
      condition: 'Unavailable',
      dispersionNote: 'Meteorological feed unavailable.',
      provenance: 'UNAVAILABLE',
    },
    hourlyTrend: [],
    dailyForecast: [],
    recommendations: [],
    errorMessage: reason,
  };
}

export async function fetchLiveAirSnapshot(
  city: CityProfile,
  testFault: AirFaultMode = null
): Promise<CityAirSnapshot> {
  if (
    testFault === 'unsupported' ||
    !Number.isFinite(city.lat) ||
    !Number.isFinite(city.lon) ||
    city.lat < -90 ||
    city.lat > 90 ||
    city.lon < -180 ||
    city.lon > 180
  ) {
    return buildUnavailableSnapshot(
      city,
      `Location "${city.name}" has unsupported or out-of-bounds coordinates (${city.lat}, ${city.lon}). No AQI measurement invented.`
    );
  }
  if (testFault === 'unavailable') {
    return buildUnavailableSnapshot(city, 'Simulated upstream 503 unavailable condition.');
  }

  const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${city.lat}&longitude=${city.lon}&current=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone&hourly=pm10,pm2_5,nitrogen_dioxide,ozone&past_hours=24&forecast_days=7&timezone=auto`;
  const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m&timezone=auto`;

  const controller = new AbortController();
  const timeoutMs = testFault === 'timeout' ? 1 : 8500;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const [aqRes, wxRes] = await Promise.all([
      fetch(aqUrl, { signal: controller.signal }),
      fetch(wxUrl, { signal: controller.signal }),
    ]);

    if (!aqRes.ok) {
      throw new Error(`Open-Meteo Air Quality API returned HTTP ${aqRes.status}`);
    }

    const aqData =
      testFault === 'invalid'
        ? ({ malformed: true } as unknown as {
            utc_offset_seconds?: number;
            current?: Record<string, unknown>;
            hourly?: Record<string, unknown>;
          })
        : ((await aqRes.json()) as {
            utc_offset_seconds?: number;
            current?: {
              time?: string;
              pm2_5?: number | null;
              pm10?: number | null;
              nitrogen_dioxide?: number | null;
              ozone?: number | null;
              sulphur_dioxide?: number | null;
              carbon_monoxide?: number | null;
            };
            hourly?: {
              time?: string[];
              pm2_5?: (number | null)[];
              pm10?: (number | null)[];
              nitrogen_dioxide?: (number | null)[];
              ozone?: (number | null)[];
            };
          });

    if (!aqData || typeof aqData !== 'object' || !aqData.current || typeof aqData.current !== 'object') {
      throw new Error('Invalid air quality API payload: missing "current" telemetry object.');
    }

    // Parse & verify actual observation freshness
    const fetchedAtIso = new Date().toISOString();
    const observationTimestampIso =
      testFault === 'stale'
        ? new Date(Date.now() - 6 * 3600_000).toISOString()
        : parseOpenMeteoTimeToIso(
            typeof aqData.current.time === 'string' ? aqData.current.time : undefined,
            typeof aqData.utc_offset_seconds === 'number' ? aqData.utc_offset_seconds : 0
          );

    const dataAgeMinutes = Math.max(
      0,
      Math.round((Date.now() - new Date(observationTimestampIso).getTime()) / 60_000)
    );
    const isStale = dataAgeMinutes > 180;
    const activeProvenance: DataProvenance = isStale ? 'STALE' : 'CAMS MODEL';

    const curr = aqData.current as {
      pm2_5?: number | null;
      pm10?: number | null;
      nitrogen_dioxide?: number | null;
      ozone?: number | null;
      sulphur_dioxide?: number | null;
      carbon_monoxide?: number | null;
    };

    // Never synthesize missing PM10 from PM2.5; pass raw values to validator
    const rawCoMg = isValidConcentration(curr.carbon_monoxide) ? curr.carbon_monoxide / 1000 : null;

    const hTimes = Array.isArray(aqData.hourly?.time) ? (aqData.hourly?.time as string[]) : [];
    const hPm25 = Array.isArray(aqData.hourly?.pm2_5) ? (aqData.hourly?.pm2_5 as (number | null)[]) : [];
    const hPm10 = Array.isArray(aqData.hourly?.pm10) ? (aqData.hourly?.pm10 as (number | null)[]) : [];
    const hNo2 = Array.isArray(aqData.hourly?.nitrogen_dioxide)
      ? (aqData.hourly?.nitrogen_dioxide as (number | null)[])
      : [];
    const hO3 = Array.isArray(aqData.hourly?.ozone) ? (aqData.hourly?.ozone as (number | null)[]) : [];

    const nowMs = Date.now();
    const utcOffsetSec = typeof aqData.utc_offset_seconds === 'number' ? aqData.utc_offset_seconds : 0;

    // Validate weather response independently first so surface wind can inform dispersion uncertainty
    let weather: CityAirSnapshot['weather'] = {
      temperatureC: null,
      apparentTempC: null,
      humidityPct: null,
      windSpeedKmh: null,
      windDirectionDeg: null,
      windCardinal: 'N/A',
      condition: 'Unavailable',
      dispersionNote: 'Weather telemetry unavailable.',
      provenance: 'UNAVAILABLE',
    };

    if (wxRes.ok) {
      const wxData = (await wxRes.json()) as {
        current?: {
          temperature_2m?: number | null;
          relative_humidity_2m?: number | null;
          apparent_temperature?: number | null;
          weather_code?: number | null;
          wind_speed_10m?: number | null;
          wind_direction_10m?: number | null;
        };
      };

      if (wxData?.current && typeof wxData.current.temperature_2m === 'number') {
        const tempC = Number(wxData.current.temperature_2m.toFixed(1));
        const apparentTempC =
          typeof wxData.current.apparent_temperature === 'number'
            ? Number(wxData.current.apparent_temperature.toFixed(1))
            : null;
        const humidityPct =
          typeof wxData.current.relative_humidity_2m === 'number'
            ? Math.round(wxData.current.relative_humidity_2m)
            : null;
        const windKmh =
          typeof wxData.current.wind_speed_10m === 'number'
            ? Number(wxData.current.wind_speed_10m.toFixed(1))
            : null;
        const windDeg =
          typeof wxData.current.wind_direction_10m === 'number'
            ? Math.round(wxData.current.wind_direction_10m)
            : null;

        weather = {
          temperatureC: tempC,
          apparentTempC,
          humidityPct,
          windSpeedKmh: windKmh,
          windDirectionDeg: windDeg,
          windCardinal: windDeg !== null ? getWindCardinal(windDeg) : 'N/A',
          condition:
            typeof wxData.current.weather_code === 'number'
              ? wmoCodeToLabel(wxData.current.weather_code)
              : 'Observed',
          dispersionNote:
            windKmh !== null && humidityPct !== null
              ? dispersionGuidance(windKmh, humidityPct)
              : 'Wind or humidity telemetry partial.',
          provenance: isStale ? 'STALE' : 'LIVE DATA',
        };
      }
    }

    const hourlyPoints: HourlyPoint[] = [];

    for (let i = 0; i < Math.min(192, hTimes.length); i++) {
      const rawIso = hTimes[i];
      const ptIso = parseOpenMeteoTimeToIso(rawIso, utcOffsetSec);
      const p25 = isValidConcentration(hPm25[i]) ? Number((hPm25[i] as number).toFixed(1)) : null;
      const p10 = isValidConcentration(hPm10[i]) ? Number((hPm10[i] as number).toFixed(1)) : null;
      const no2 = isValidConcentration(hNo2[i]) ? Number((hNo2[i] as number).toFixed(1)) : null;
      const o3 = isValidConcentration(hO3[i]) ? Number((hO3[i] as number).toFixed(1)) : null;

      const subIndices: number[] = [];
      if (p25 !== null) subIndices.push(computeCpcbSubIndex('pm25', p25));
      if (p10 !== null) subIndices.push(computeCpcbSubIndex('pm10', p10));
      if (no2 !== null) subIndices.push(computeCpcbSubIndex('no2', no2));
      if (o3 !== null) subIndices.push(computeCpcbSubIndex('o3', o3));

      if (subIndices.length === 0) continue;

      const tMs = new Date(ptIso).getTime();
      const hoursAhead = Math.round((tMs - nowMs) / 3600_000);
      const aqiPt = Math.max(...subIndices);
      const unc = getLeadTimeUncertainty(hoursAhead, weather.windSpeedKmh);
      const lowAqi = Math.max(5, Math.round(aqiPt * (1 - unc.uncertaintyPct / 100)));
      const highAqi = Math.min(500, Math.round(aqiPt * (1 + unc.uncertaintyPct / 100)));
      const datePrefix = Math.abs(hoursAhead) > 12 ? `${rawIso.slice(5, 10)} ` : '';

      hourlyPoints.push({
        isoTime: ptIso,
        label: `${datePrefix}${rawIso.slice(11, 16)}`,
        aqi: aqiPt,
        lowAqi,
        highAqi,
        uncertaintyPct: unc.uncertaintyPct,
        confidenceTier: unc.confidenceTier,
        pm25: p25 ?? 0,
        pm10: p10 ?? 0,
        no2: no2 ?? 0,
        o3: o3 ?? 0,
        provenance: tMs <= nowMs + 1800_000 ? 'CAMS MODEL' : 'FORECAST',
      });
    }

    const observedPoints = hourlyPoints.filter((p) => p.provenance === 'CAMS MODEL');
    const sparkSlice = (observedPoints.length >= 6 ? observedPoints : hourlyPoints).slice(-12);
    const assembled = assembleValidatedPollutants(
      {
        pm25: curr.pm2_5,
        pm10: curr.pm10,
        no2: curr.nitrogen_dioxide,
        o3: curr.ozone,
        so2: curr.sulphur_dioxide,
        co: rawCoMg,
      },
      {
        pm25: sparkSlice.length ? sparkSlice.map((p) => p.pm25) : undefined,
        pm10: sparkSlice.length ? sparkSlice.map((p) => p.pm10) : undefined,
        no2: sparkSlice.length ? sparkSlice.map((p) => p.no2) : undefined,
        o3: sparkSlice.length ? sparkSlice.map((p) => p.o3) : undefined,
      },
      activeProvenance,
      'Hourly Open-Meteo Copernicus CAMS grid concentration (converted via CPCB 24h/8h NAQI breakpoints; not a 24h CPCB ground-station average)'
    );

    if (assembled.validationError) {
      return buildUnavailableSnapshot(city, assembled.validationError);
    }

    // Aggregate 5-day forecast from hourly arrays
    const byDate = new Map<string, number[]>();
    for (let i = 0; i < hTimes.length; i++) {
      const dateStr = hTimes[i].slice(0, 10);
      const p25 = hPm25[i];
      const p10 = hPm10[i];
      const subs: number[] = [];
      if (isValidConcentration(p25)) subs.push(computeCpcbSubIndex('pm25', p25));
      if (isValidConcentration(p10)) subs.push(computeCpcbSubIndex('pm10', p10));
      if (subs.length === 0) continue;
      const arr = byDate.get(dateStr) ?? [];
      arr.push(Math.max(...subs));
      byDate.set(dateStr, arr);
    }

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const dailyForecast: DailyForecastPoint[] = Array.from(byDate.entries())
      .slice(0, 7)
      .map(([date, vals], idx) => {
        const minAqi = Math.min(...vals);
        const maxAqi = Math.max(...vals);
        const avgAqi = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
        const uncertaintyPct =
          idx === 0 ? 12 : idx === 1 ? 16 : idx === 2 ? 22 : idx === 3 ? 28 : idx === 4 ? 32 : idx === 5 ? 36 : 40;
        const dt = new Date(`${date}T12:00:00Z`);
        return {
          date,
          dayLabel: idx === 0 ? 'Today' : dayNames[dt.getUTCDay()],
          minAqi,
          maxAqi,
          avgAqi,
          uncertaintyPct,
          dominantPollutant: assembled.dominantPollutant,
          category: getCpcbCategory(avgAqi),
          provenance: 'FORECAST',
        };
      });

    const predictiveSummary = buildPredictiveSummary(
      hourlyPoints,
      dailyForecast,
      nowMs,
      'FORECAST',
      weather.windSpeedKmh,
      weather.humidityPct
    );

    const category = getCpcbCategory(assembled.aqi);

    return {
      city,
      aqi: assembled.aqi,
      category,
      dominantPollutant: assembled.dominantPollutant,
      healthImpact: getCpcbHealthImpact(category),
      provenance: activeProvenance,
      measurementType: isStale
        ? `Stale CAMS Atmospheric Model Estimate (${dataAgeMinutes} min old; >180 min threshold)`
        : 'Copernicus CAMS Atmospheric Model Grid Estimate (Not Official CPCB Station)',
      cpcbStationStatus: 'UNAVAILABLE',
      sourceName: 'Open-Meteo Copernicus CAMS Atmospheric Model',
      sourceDetails:
        'Model-derived hourly concentrations from Open-Meteo Copernicus CAMS grid, evaluated against India CPCB NAQI breakpoints. Official CPCB CAAQMS ground-station token is NOT configured.',
      officialCpcbConnected: false,
      nearestStation: findNearestReferenceStation(city.lat, city.lon),
      observationTimestampIso,
      fetchedAtIso,
      lastUpdatedIso: observationTimestampIso,
      dataAgeMinutes,
      isStale,
      aqiMethodology: assembled.methodology,
      pollutants: assembled.pollutants,
      weather,
      hourlyTrend: hourlyPoints,
      predictiveSummary,
      dailyForecast,
      recommendations: buildRecommendations(assembled.aqi, weather.windSpeedKmh, city.name),
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? `Live feed request timed out after ${timeoutMs}ms`
          : err.message
        : 'Unable to reach atmospheric telemetry API.';
    return buildUnavailableSnapshot(city, rawMsg);
  } finally {
    clearTimeout(timer);
  }
}

async function queryOpenMeteoGeocoding(term: string, language: 'en' | 'hi'): Promise<CityProfile[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      term
    )}&count=12&language=${language}&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo Geocoding HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      results?: Array<{
        id: number;
        name: string;
        admin1?: string;
        admin2?: string;
        country?: string;
        country_code?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const allRemote = data.results ?? [];
    const indianRemote = allRemote.filter((r) => r.country_code === 'IN' || r.country === 'India');
    const globalRemote = allRemote.filter((r) => r.country_code !== 'IN' && r.country !== 'India');
    // Prioritize Indian locations first, followed by global city hits so both India-wide and global search work seamlessly
    const orderedRemote = [...indianRemote, ...globalRemote];

    return orderedRemote.map((r) => ({
      id: `geo-${r.id}`,
      name: r.name,
      district: r.admin2 || undefined,
      state: r.admin1 || r.country || 'Region',
      country: r.country || 'India',
      lat: r.latitude,
      lon: r.longitude,
      locationType: r.country_code === 'IN' || r.country === 'India' ? 'district' : 'city',
      referenceStation: `${r.name} Coordinate Grid (${r.latitude.toFixed(2)}°, ${r.longitude.toFixed(2)}°)`,
      regionContext: `${r.admin2 ? `${r.admin2}, ` : ''}${r.admin1 ? `${r.admin1}, ` : ''}${r.country || 'Global'} · Open-Meteo Geocoded`,
    }));
  } finally {
    clearTimeout(timer);
  }
}

async function queryNominatimLocation(term: string, indiaBounded: boolean): Promise<CityProfile[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const countryParam = indiaBounded ? '&countrycodes=in' : '';
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      term
    )}&format=jsonv2${countryParam}&addressdetails=1&limit=8&accept-language=en,hi`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BreatheWiseAI/1.0 (https://localhost)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`Nominatim Geocoding HTTP ${res.status}`);
    }
    const data = (await res.json()) as Array<{
      place_id: number;
      name?: string;
      display_name?: string;
      lat: string;
      lon: string;
      address?: {
        city?: string;
        town?: string;
        village?: string;
        suburb?: string;
        city_district?: string;
        state_district?: string;
        county?: string;
        state?: string;
        country?: string;
      };
    }>;

    return (Array.isArray(data) ? data : [])
      .map((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        const primaryName =
          item.name ||
          item.address?.city ||
          item.address?.town ||
          item.address?.village ||
          item.address?.suburb ||
          (item.display_name ? item.display_name.split(',')[0].trim() : '');
        const rawDistrict =
          item.address?.state_district || item.address?.city_district || item.address?.county;
        const district = rawDistrict ? rawDistrict.replace(/\s+District$/i, '').trim() : undefined;
        const country = item.address?.country || 'India';
        const state = item.address?.state || country;
        return {
          id: `osm-${item.place_id}`,
          name: primaryName,
          district,
          state,
          country,
          lat,
          lon,
          locationType: 'district' as const,
          referenceStation: `${primaryName} Coordinate Grid (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
          regionContext: `${district ? `${district}, ` : ''}${state}, ${country} · OSM Nominatim Geocoded`,
        };
      })
      .filter((c) => c.name.length > 0 && Number.isFinite(c.lat) && Number.isFinite(c.lon));
  } finally {
    clearTimeout(timer);
  }
}

export async function searchCities(
  query: string,
  options?: { testFault?: 'error' | null }
): Promise<{
  results: CityProfile[];
  source: 'LIVE DATA' | 'LOCAL REGISTRY';
  provider: string;
  totalCatalogCount: number;
  remoteError?: string;
  unsupportedReason?: string;
}> {
  const raw = query.trim();
  const localIndian = filterIndianLocations(raw, INDIAN_CITIES);
  const localGlobal = raw ? filterGlobalCatalog(raw) : GLOBAL_BENCHMARK_CITIES;
  const localMatches = [...localIndian, ...localGlobal];

  if (!raw) {
    return {
      results: [...INDIAN_CITIES.slice(0, 12), ...GLOBAL_BENCHMARK_CITIES.slice(0, 8)],
      source: 'LOCAL REGISTRY',
      provider: 'All-India + Global Registry',
      totalCatalogCount: ALL_WORLD_CITIES.length,
    };
  }

  if (options?.testFault === 'error') {
    throw new Error('Simulated geocoding upstream service outage (503).');
  }

  const isHindi = hasDevanagariScript(raw);
  const canonical = resolveCanonicalCityQuery(raw);
  const queryTerm = canonical || raw;

  let remoteResults: CityProfile[] = [];
  let providerName = 'Open-Meteo Global Geocoding API';
  const errors: string[] = [];

  try {
    remoteResults = await queryOpenMeteoGeocoding(queryTerm, isHindi && !canonical ? 'hi' : 'en');
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Open-Meteo geocoding failed');
  }

  // Fallback to free OpenStreetMap Nominatim India-bounded first, then global if no India matches
  if (remoteResults.length === 0) {
    try {
      let osmHits = await queryNominatimLocation(raw, true);
      if (osmHits.length === 0) {
        osmHits = await queryNominatimLocation(raw, false);
      }
      if (osmHits.length > 0) {
        remoteResults = osmHits;
        providerName = 'OpenStreetMap Nominatim';
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Nominatim geocoding failed');
    }
  }

  const merged = [...localMatches];
  for (const item of remoteResults) {
    const dup = merged.some(
      (m) =>
        (m.name.toLowerCase() === item.name.toLowerCase() ||
          (canonical && m.name.toLowerCase() === canonical.toLowerCase())) &&
        Math.abs(m.lat - item.lat) < 0.25 &&
        Math.abs(m.lon - item.lon) < 0.25
    );
    if (!dup) {
      merged.push(item);
    }
  }

  const remoteSucceeded = remoteResults.length > 0 || errors.length === 0;
  return {
    results: merged.slice(0, 16),
    source: remoteSucceeded && remoteResults.length > 0 ? 'LIVE DATA' : 'LOCAL REGISTRY',
    provider: remoteSucceeded ? providerName : 'All-India + Global Registry (Fallback)',
    totalCatalogCount: ALL_WORLD_CITIES.length,
    remoteError: errors.length > 0 && remoteResults.length === 0 ? errors.join(' | ') : undefined,
    unsupportedReason:
      merged.length === 0
        ? `No matching India or global location found for "${raw}". Try a city, town, district, state, or country name.`
        : undefined,
  };
}

export async function resolveGpsCoordinates(
  lat: number,
  lon: number
): Promise<{
  valid: boolean;
  city?: CityProfile;
  nearestCityDistanceKm?: number;
  inIndiaBounds: boolean;
  reverseSource?: 'OpenStreetMap Nominatim' | 'All-India Registry Fallback';
  error?: string;
}> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return {
      valid: false,
      inIndiaBounds: false,
      error: `Invalid GPS coordinates (${String(lat)}, ${String(lon)}).`,
    };
  }

  // Approximate India bounding box (6.4°N–37.3°N, 68.0°E–97.6°E)
  const inIndiaBounds = lat >= 6.4 && lat <= 37.3 && lon >= 68.0 && lon <= 97.6;

  let nearest = INDIAN_CITIES[0];
  let bestDist = haversineDistanceKm(lat, lon, nearest.lat, nearest.lon);
  for (let i = 1; i < INDIAN_CITIES.length; i++) {
    const d = haversineDistanceKm(lat, lon, INDIAN_CITIES[i].lat, INDIAN_CITIES[i].lon);
    if (d < bestDist) {
      nearest = INDIAN_CITIES[i];
      bestDist = d;
    }
  }

  // Try free OSM Nominatim reverse geocoding so towns/districts outside catalog resolve accurately
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const revUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&addressdetails=1&accept-language=en`;
    const res = await fetch(revUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BreatheWiseAI/1.0 (https://localhost)',
        Accept: 'application/json',
      },
    });
    if (res.ok) {
      const geo = (await res.json()) as {
        address?: {
          city?: string;
          town?: string;
          village?: string;
          suburb?: string;
          city_district?: string;
          state_district?: string;
          county?: string;
          state?: string;
          country?: string;
          country_code?: string;
        };
      };
      const addr = geo.address;
      const place =
        addr?.city ||
        addr?.town ||
        addr?.village ||
        addr?.suburb ||
        addr?.city_district;
      const district = (addr?.state_district || addr?.county)?.replace(/\s+District$/i, '').trim();
      const state = addr?.state || (inIndiaBounds ? nearest.state : 'Outside India Bounds');
      const country = addr?.country || (inIndiaBounds ? 'India' : 'International');
      if (place) {
        return {
          valid: true,
          inIndiaBounds,
          nearestCityDistanceKm: bestDist,
          reverseSource: 'OpenStreetMap Nominatim',
          city: {
            id: `gps-${lat.toFixed(3)}-${lon.toFixed(3)}`,
            name: place,
            district: district && district !== place ? district : undefined,
            state,
            country,
            lat: Number(lat.toFixed(4)),
            lon: Number(lon.toFixed(4)),
            locationType: 'gps',
            referenceStation: `${place} GPS Coordinate Grid (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
            regionContext: `Browser GPS Lock · ${place}${district ? `, ${district}` : ''}, ${state}, ${country}`,
          },
        };
      }
    }
  } catch {
    // Fall back gracefully to nearest India Registry location below
  } finally {
    clearTimeout(timer);
  }

  const labelName =
    bestDist <= 35
      ? `GPS Near ${nearest.name}`
      : `GPS Location (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`;

  return {
    valid: true,
    inIndiaBounds,
    nearestCityDistanceKm: bestDist,
    reverseSource: 'All-India Registry Fallback',
    city: {
      id: `gps-${lat.toFixed(3)}-${lon.toFixed(3)}`,
      name: labelName,
      district: bestDist <= 60 ? nearest.district || nearest.name : undefined,
      state: inIndiaBounds ? nearest.state : 'Outside India Bounds',
      country: inIndiaBounds ? 'India' : 'International / Ocean',
      lat: Number(lat.toFixed(4)),
      lon: Number(lon.toFixed(4)),
      locationType: 'gps',
      referenceStation: `GPS Coordinate Grid (${lat.toFixed(2)}°, ${lon.toFixed(2)}°)`,
      regionContext: inIndiaBounds
        ? `Browser GPS Lock · ${bestDist} km from ${nearest.name} (${nearest.state})`
        : `GPS Coordinates outside India (${lat.toFixed(2)}°, ${lon.toFixed(2)}°); using global CAMS grid where available`,
    },
  };
}

let cachedRankings: { expiresAt: number; payload: GlobalRankingsResponse } | null = null;

const RANKING_INDIA_IDS = [
  'delhi',
  'gurugram',
  'agra',
  'lucknow',
  'patna',
  'jaipur',
  'mumbai',
  'ahmedabad',
  'kolkata',
  'hyderabad',
  'bengaluru',
  'chennai',
  'dehradun',
  'auraiya',
];

export async function fetchGlobalRankings(forceRefresh = false): Promise<GlobalRankingsResponse> {
  if (!forceRefresh && cachedRankings && cachedRankings.expiresAt > Date.now()) {
    return { ...cachedRankings.payload, cached: true };
  }

  const targetCities: CityProfile[] = [
    ...RANKING_INDIA_IDS.map((id) => INDIAN_CITIES.find((c) => c.id === id)).filter(
      (c): c is CityProfile => Boolean(c)
    ),
    ...GLOBAL_BENCHMARK_CITIES,
  ];

  const lats = targetCities.map((c) => c.lat.toFixed(4)).join(',');
  const lons = targetCities.map((c) => c.lon.toFixed(4)).join(',');
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=pm10,pm2_5,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide&timezone=auto`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const fetchedAtIso = new Date().toISOString();

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Open-Meteo batch rankings returned HTTP ${res.status}`);
    }
    const rawJson = await res.json();
    const arr = Array.isArray(rawJson) ? rawJson : [rawJson];

    const items: GlobalCityRankingItem[] = targetCities.map((city, idx) => {
      const entry = arr[idx] as
        | {
            utc_offset_seconds?: number;
            current?: {
              time?: string;
              pm2_5?: number | null;
              pm10?: number | null;
              nitrogen_dioxide?: number | null;
              ozone?: number | null;
              sulphur_dioxide?: number | null;
              carbon_monoxide?: number | null;
            };
          }
        | undefined;

      const curr = entry?.current;
      if (!curr) {
        return {
          city,
          aqi: null,
          category: null,
          pm25: null,
          pm10: null,
          no2: null,
          o3: null,
          dominantPollutant: 'N/A',
          provenance: 'UNAVAILABLE',
          observationTimestampIso: 'N/A',
        };
      }

      const rawCoMg = isValidConcentration(curr.carbon_monoxide) ? curr.carbon_monoxide / 1000 : null;
      const assembled = assembleValidatedPollutants(
        {
          pm25: curr.pm2_5,
          pm10: curr.pm10,
          no2: curr.nitrogen_dioxide,
          o3: curr.ozone,
          so2: curr.sulphur_dioxide,
          co: rawCoMg,
        },
        {},
        'CAMS MODEL',
        'Copernicus CAMS batch ranking grid'
      );

      if (assembled.validationError || assembled.aqi <= 0) {
        return {
          city,
          aqi: null,
          category: null,
          pm25: isValidConcentration(curr.pm2_5) ? Number(curr.pm2_5.toFixed(1)) : null,
          pm10: isValidConcentration(curr.pm10) ? Number(curr.pm10.toFixed(1)) : null,
          no2: isValidConcentration(curr.nitrogen_dioxide) ? Number(curr.nitrogen_dioxide.toFixed(1)) : null,
          o3: isValidConcentration(curr.ozone) ? Number(curr.ozone.toFixed(1)) : null,
          dominantPollutant: 'N/A',
          provenance: 'UNAVAILABLE',
          observationTimestampIso: 'N/A',
        };
      }

      const obsIso = parseOpenMeteoTimeToIso(
        typeof curr.time === 'string' ? curr.time : undefined,
        typeof entry?.utc_offset_seconds === 'number' ? entry.utc_offset_seconds : 0
      );

      return {
        city,
        aqi: assembled.aqi,
        category: getCpcbCategory(assembled.aqi),
        pm25: isValidConcentration(curr.pm2_5) ? Number(curr.pm2_5.toFixed(1)) : null,
        pm10: isValidConcentration(curr.pm10) ? Number(curr.pm10.toFixed(1)) : null,
        no2: isValidConcentration(curr.nitrogen_dioxide) ? Number(curr.nitrogen_dioxide.toFixed(1)) : null,
        o3: isValidConcentration(curr.ozone) ? Number(curr.ozone.toFixed(1)) : null,
        dominantPollutant: assembled.dominantPollutant,
        provenance: 'CAMS MODEL',
        observationTimestampIso: obsIso,
      };
    });

    items.sort((a, b) => (b.aqi ?? -1) - (a.aqi ?? -1));

    const payload: GlobalRankingsResponse = {
      items,
      sourceName: 'Open-Meteo Copernicus CAMS Global Atmospheric Grid',
      fetchedAtIso,
      methodology:
        'Synchronized Copernicus CAMS grid concentrations across Indian & international hubs evaluated via India CPCB NAQI breakpoints. Tagged CAMS MODEL (not ground CPCB/EPA sensors).',
      cached: false,
    };

    cachedRankings = { expiresAt: Date.now() + 120_000, payload };
    return payload;
  } catch (err) {
    const unavailableItems: GlobalCityRankingItem[] = targetCities.map((city) => ({
      city,
      aqi: null,
      category: null,
      pm25: null,
      pm10: null,
      no2: null,
      o3: null,
      dominantPollutant: 'N/A',
      provenance: 'UNAVAILABLE',
      observationTimestampIso: 'N/A',
    }));
    return {
      items: unavailableItems,
      sourceName: `Rankings Unavailable (${err instanceof Error ? err.message : 'Upstream error'})`,
      fetchedAtIso,
      methodology: 'Upstream CAMS batch request failed; zero synthetic values fabricated.',
      cached: false,
    };
  } finally {
    clearTimeout(timer);
  }
}
