import type { CityProfile, RouteOption } from '../types/airQuality.ts';
import {
  ALL_INDIA_LOCATIONS,
  filterIndianLocations,
  findNearestReferenceStation,
  hasDevanagariScript,
  haversineDistanceKm,
  resolveCanonicalCityQuery,
} from './indiaLocations.ts';
import { filterGlobalCatalog, GLOBAL_BENCHMARK_CITIES } from './globalCities.ts';

export {
  ALL_INDIA_LOCATIONS,
  filterGlobalCatalog,
  filterIndianLocations,
  findNearestReferenceStation,
  GLOBAL_BENCHMARK_CITIES,
  hasDevanagariScript,
  haversineDistanceKm,
  resolveCanonicalCityQuery,
};

export const INDIAN_CITIES: CityProfile[] = ALL_INDIA_LOCATIONS;

export const ALL_WORLD_CITIES: CityProfile[] = [
  ...ALL_INDIA_LOCATIONS,
  ...GLOBAL_BENCHMARK_CITIES,
];

export const SHORTCUT_CITIES: CityProfile[] = ALL_INDIA_LOCATIONS.slice(0, 4);

export interface DemoCitySeed {
  pm25: number;
  pm10: number;
  no2: number;
  o3: number;
  so2: number;
  coMg: number;
  tempC: number;
  humidityPct: number;
  windKmh: number;
  windDeg: number;
  condition: string;
}

// Calibrated typical seasonal baselines strictly labeled as DEMO DATA when Demo mode is chosen
export const DEMO_CITY_SEEDS: Record<string, DemoCitySeed> = {
  delhi: {
    pm25: 138,
    pm10: 242,
    no2: 64,
    o3: 48,
    so2: 18,
    coMg: 1.7,
    tempC: 21,
    humidityPct: 62,
    windKmh: 5.4,
    windDeg: 310,
    condition: 'Urban Haze',
  },
  agra: {
    pm25: 112,
    pm10: 198,
    no2: 46,
    o3: 54,
    so2: 14,
    coMg: 1.4,
    tempC: 22,
    humidityPct: 58,
    windKmh: 6.2,
    windDeg: 295,
    condition: 'Particulate Mist',
  },
  gurugram: {
    pm25: 124,
    pm10: 226,
    no2: 58,
    o3: 51,
    so2: 16,
    coMg: 1.5,
    tempC: 21,
    humidityPct: 55,
    windKmh: 6.8,
    windDeg: 305,
    condition: 'Light Haze',
  },
  mumbai: {
    pm25: 48,
    pm10: 94,
    no2: 34,
    o3: 42,
    so2: 11,
    coMg: 0.9,
    tempC: 29,
    humidityPct: 71,
    windKmh: 14.5,
    windDeg: 265,
    condition: 'Sea Breeze Clear',
  },
  bengaluru: {
    pm25: 31,
    pm10: 62,
    no2: 26,
    o3: 38,
    so2: 8,
    coMg: 0.7,
    tempC: 24,
    humidityPct: 64,
    windKmh: 11.2,
    windDeg: 110,
    condition: 'Partly Cloudy',
  },
  pune: {
    pm25: 42,
    pm10: 84,
    no2: 31,
    o3: 44,
    so2: 10,
    coMg: 0.8,
    tempC: 26,
    humidityPct: 56,
    windKmh: 10.4,
    windDeg: 240,
    condition: 'Clear Afternoon',
  },
  'global-london': {
    pm25: 14,
    pm10: 26,
    no2: 29,
    o3: 46,
    so2: 5,
    coMg: 0.4,
    tempC: 14,
    humidityPct: 74,
    windKmh: 18.2,
    windDeg: 245,
    condition: 'Atlantic Breeze',
  },
  'global-new-york': {
    pm25: 16,
    pm10: 31,
    no2: 28,
    o3: 49,
    so2: 6,
    coMg: 0.5,
    tempC: 17,
    humidityPct: 60,
    windKmh: 15.6,
    windDeg: 290,
    condition: 'Clear Sky',
  },
  'global-tokyo': {
    pm25: 18,
    pm10: 34,
    no2: 32,
    o3: 54,
    so2: 6,
    coMg: 0.5,
    tempC: 19,
    humidityPct: 58,
    windKmh: 14.2,
    windDeg: 145,
    condition: 'Pacific Fair',
  },
  'global-singapore': {
    pm25: 21,
    pm10: 41,
    no2: 27,
    o3: 39,
    so2: 9,
    coMg: 0.6,
    tempC: 30,
    humidityPct: 78,
    windKmh: 12.1,
    windDeg: 170,
    condition: 'Humid Strait',
  },
  'global-beijing': {
    pm25: 62,
    pm10: 108,
    no2: 44,
    o3: 48,
    so2: 11,
    coMg: 1.1,
    tempC: 16,
    humidityPct: 48,
    windKmh: 8.6,
    windDeg: 320,
    condition: 'Continental Haze',
  },
  'global-sydney': {
    pm25: 11,
    pm10: 22,
    no2: 19,
    o3: 41,
    so2: 4,
    coMg: 0.3,
    tempC: 22,
    humidityPct: 61,
    windKmh: 19.4,
    windDeg: 115,
    condition: 'Tasman Clear',
  },
};

export interface RouteTemplate {
  id: string;
  cityId: string;
  corridorTitle: string;
  origin: string;
  destination: string;
  options: Omit<RouteOption, 'estimatedCorridorAqi' | 'estimatedInhaledPm25Ug' | 'exposureDeltaPct'>[];
}

export const CITY_ROUTE_TEMPLATES: RouteTemplate[] = [
  {
    id: 'delhi-cp-cyber',
    cityId: 'delhi',
    corridorTitle: 'Central Delhi to NCR Business District',
    origin: 'Connaught Place (Rajiv Chowk)',
    destination: 'DLF Cyber City / South Delhi Hub',
    options: [
      {
        id: 'dl-metro',
        cityId: 'delhi',
        corridorTitle: 'Central Delhi to NCR Business District',
        origin: 'Connaught Place (Rajiv Chowk)',
        destination: 'DLF Cyber City / South Delhi Hub',
        routeName: 'Yellow Line Underground Metro + E-Shuttle',
        mode: 'Metro + Walk',
        distanceKm: 24.6,
        durationMin: 46,
        exposureFactor: 0.56,
        highlights: [
          'Filtered underground concourse reduces coarse dust & tailpipe NO2',
          'Short 6-minute last-mile e-shuttle transfer',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.56 underground/filtered cabin factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'dl-ridge',
        cityId: 'delhi',
        corridorTitle: 'Central Delhi to NCR Business District',
        origin: 'Connaught Place (Rajiv Chowk)',
        destination: 'DLF Cyber City / South Delhi Hub',
        routeName: 'Central Ridge & Shanti Path Tree Corridor (EV Cab)',
        mode: 'EV / Cab Express',
        distanceKm: 26.2,
        durationMin: 52,
        exposureFactor: 0.72,
        highlights: [
          'Recirculated cabin AC cuts particulate infiltration by ~28% vs open road',
          'Avoids Ring Road diesel truck bottlenecks',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.72 vegetated road + recirculated cabin factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'dl-nh48',
        cityId: 'delhi',
        corridorTitle: 'Central Delhi to NCR Business District',
        origin: 'Connaught Place (Rajiv Chowk)',
        destination: 'DLF Cyber City / South Delhi Hub',
        routeName: 'Ring Road → NH-48 Arterial Surface Route',
        mode: 'Arterial Road',
        distanceKm: 23.4,
        durationMin: 58,
        exposureFactor: 1.24,
        highlights: [
          'Highest congestion dwell time near heavy traffic junctions',
          'Elevated near-roadway PM2.5 and NO2 concentration plume',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 1.24 high-traffic arterial multiplier.',
        provenance: 'ESTIMATE',
      },
    ],
  },
  {
    id: 'agra-cantt-taj',
    cityId: 'agra',
    corridorTitle: 'Agra Cantt Transit to Taj East Zone',
    origin: 'Agra Cantt Railway Station',
    destination: 'Taj East Gate Eco-Zone',
    options: [
      {
        id: 'ag-eco',
        cityId: 'agra',
        corridorTitle: 'Agra Cantt Transit to Taj East Zone',
        origin: 'Agra Cantt Railway Station',
        destination: 'Taj East Gate Eco-Zone',
        routeName: 'Mall Road Canopy + Taj Trapezium E-Shuttle',
        mode: 'Metro + Walk',
        distanceKm: 7.4,
        durationMin: 24,
        exposureFactor: 0.76,
        highlights: [
          'Enters Taj Trapezium Zone (TTZ) zero-combustion shuttle buffer',
          'Lower diesel exhaust dispersion along cantonment avenue',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.76 TTZ low-emission corridor factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'ag-cycle',
        cityId: 'agra',
        corridorTitle: 'Agra Cantt Transit to Taj East Zone',
        origin: 'Agra Cantt Railway Station',
        destination: 'Taj East Gate Eco-Zone',
        routeName: 'Cantonment Parkland Cycle Track (N95 Recommended)',
        mode: 'Green Corridor Cycle',
        distanceKm: 6.9,
        durationMin: 28,
        exposureFactor: 0.94,
        highlights: [
          'Higher minute ventilation during cycling increases inhaled dose unless masked',
          'Avoids main commercial intersection idling',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.94 with 1.8x active cycling inhalation rate.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'ag-mg',
        cityId: 'agra',
        corridorTitle: 'Agra Cantt Transit to Taj East Zone',
        origin: 'Agra Cantt Railway Station',
        destination: 'Taj East Gate Eco-Zone',
        routeName: 'MG Road Commercial Arterial Route',
        mode: 'Arterial Road',
        distanceKm: 7.8,
        durationMin: 34,
        exposureFactor: 1.22,
        highlights: [
          'Stop-and-go intersections increase roadside PM10 resuspension',
          'Longest idling exposure window',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 1.22 commercial arterial multiplier.',
        provenance: 'ESTIMATE',
      },
    ],
  },
  {
    id: 'gurugram-sec51-cyber',
    cityId: 'gurugram',
    corridorTitle: 'Sector 51 Residential to CyberHub',
    origin: 'Sector 51 / Mayfield Garden',
    destination: 'DLF CyberHub',
    options: [
      {
        id: 'gg-rapid',
        cityId: 'gurugram',
        corridorTitle: 'Sector 51 Residential to CyberHub',
        origin: 'Sector 51 / Mayfield Garden',
        destination: 'DLF CyberHub',
        routeName: 'Huda City Centre Metro → Rapid Metro Link',
        mode: 'Metro + Walk',
        distanceKm: 13.8,
        durationMin: 33,
        exposureFactor: 0.61,
        highlights: [
          'Bypasses Golf Course Road & NH-48 peak-hour traffic plumes',
          'Consistent air-conditioned coach filtration',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.61 elevated rail + indoor transfer factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'gg-aravalli',
        cityId: 'gurugram',
        corridorTitle: 'Sector 51 Residential to CyberHub',
        origin: 'Sector 51 / Mayfield Garden',
        destination: 'DLF CyberHub',
        routeName: 'Aravalli Biodiversity Perimeter + EV Recirculate',
        mode: 'EV / Cab Express',
        distanceKm: 14.5,
        durationMin: 36,
        exposureFactor: 0.78,
        highlights: [
          'Skirts green belt buffer away from active construction zones',
          'Cabin recirculation mode assumed',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.78 green perimeter factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'gg-nh48',
        cityId: 'gurugram',
        corridorTitle: 'Sector 51 Residential to CyberHub',
        origin: 'Sector 51 / Mayfield Garden',
        destination: 'DLF CyberHub',
        routeName: 'Sohna Road → NH-48 Highway Corridor',
        mode: 'Arterial Road',
        distanceKm: 12.9,
        durationMin: 44,
        exposureFactor: 1.28,
        highlights: [
          'Heavy freight and highway dust resuspension',
          'Highest estimated NO2 and PM2.5 commuter exposure',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 1.28 highway corridor factor.',
        provenance: 'ESTIMATE',
      },
    ],
  },
  {
    id: 'mumbai-bkc-colaba',
    cityId: 'mumbai',
    corridorTitle: 'Bandra Kurla Complex to South Mumbai',
    origin: 'BKC Financial District',
    destination: 'Colaba / Nariman Point',
    options: [
      {
        id: 'mb-aqua',
        cityId: 'mumbai',
        corridorTitle: 'Bandra Kurla Complex to South Mumbai',
        origin: 'BKC Financial District',
        destination: 'Colaba / Nariman Point',
        routeName: 'Metro Line 3 (Aqua) Underground Corridor',
        mode: 'Metro + Walk',
        distanceKm: 20.4,
        durationMin: 36,
        exposureFactor: 0.54,
        highlights: [
          'Climate-controlled underground stations minimize coastal humidity & road dust',
          'Fastest predictable door-to-door transit',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.54 filtered metro factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'mb-coastal',
        cityId: 'mumbai',
        corridorTitle: 'Bandra Kurla Complex to South Mumbai',
        origin: 'BKC Financial District',
        destination: 'Colaba / Nariman Point',
        routeName: 'Sea Link → Marine Drive Coastal Corridor',
        mode: 'EV / Cab Express',
        distanceKm: 22.1,
        durationMin: 42,
        exposureFactor: 0.68,
        highlights: [
          'Strong onshore Arabian Sea dispersion lowers particulate stagnation',
          'Minimal signal idling across Sea Link span',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 0.68 coastal dispersion factor.',
        provenance: 'ESTIMATE',
      },
      {
        id: 'mb-eeh',
        cityId: 'mumbai',
        corridorTitle: 'Bandra Kurla Complex to South Mumbai',
        origin: 'BKC Financial District',
        destination: 'Colaba / Nariman Point',
        routeName: 'Sion → Eastern Express Surface Arterial',
        mode: 'Arterial Road',
        distanceKm: 21.3,
        durationMin: 61,
        exposureFactor: 1.19,
        highlights: [
          'Longer congestion dwell near port & industrial junctions',
          'Higher NO2 and diesel particulate concentration',
        ],
        methodologyNote: 'Estimated using city background PM2.5 × 1.19 arterial congestion multiplier.',
        provenance: 'ESTIMATE',
      },
    ],
  },
];

export function buildRoutesForCity(cityId: string, cityPm25: number, cityAqi: number): RouteOption[] {
  const template =
    CITY_ROUTE_TEMPLATES.find((t) => t.cityId === cityId) ??
    ({
      id: `${cityId}-default`,
      cityId,
      corridorTitle: 'City Center to Technology Corridor',
      origin: 'Central Transit Hub',
      destination: 'Business & Civic District',
      options: [
        {
          id: `${cityId}-rail`,
          cityId,
          corridorTitle: 'City Center to Technology Corridor',
          origin: 'Central Transit Hub',
          destination: 'Business & Civic District',
          routeName: 'Rapid Rail / Metro + Short Walk',
          mode: 'Metro + Walk' as const,
          distanceKm: 14.2,
          durationMin: 31,
          exposureFactor: 0.58,
          highlights: [
            'Protected transit concourse reduces roadway particulate spikes',
            'Predictable schedule avoids junction idling',
          ],
          methodologyNote: 'Estimated using city background PM2.5 × 0.58 rapid transit factor.',
          provenance: 'ESTIMATE' as const,
        },
        {
          id: `${cityId}-green`,
          cityId,
          corridorTitle: 'City Center to Technology Corridor',
          origin: 'Central Transit Hub',
          destination: 'Business & Civic District',
          routeName: 'Parkland Avenue EV / Filtered Cab',
          mode: 'EV / Cab Express' as const,
          distanceKm: 15.1,
          durationMin: 37,
          exposureFactor: 0.76,
          highlights: [
            'Tree-lined secondary roads reduce coarse dust resuspension',
            'Cabin recirculation lowers fine particulate ingress',
          ],
          methodologyNote: 'Estimated using city background PM2.5 × 0.76 greenway + cabin factor.',
          provenance: 'ESTIMATE' as const,
        },
        {
          id: `${cityId}-arterial`,
          cityId,
          corridorTitle: 'City Center to Technology Corridor',
          origin: 'Central Transit Hub',
          destination: 'Business & Civic District',
          routeName: 'Main Ring Arterial Highway',
          mode: 'Arterial Road' as const,
          distanceKm: 13.6,
          durationMin: 45,
          exposureFactor: 1.24,
          highlights: [
            'High-density mixed traffic increases NO2 & exhaust plume',
            'Longest exposure duration in open traffic',
          ],
          methodologyNote: 'Estimated using city background PM2.5 × 1.24 arterial traffic multiplier.',
          provenance: 'ESTIMATE' as const,
        },
      ],
    } satisfies RouteTemplate);

  const arterial = template.options.find((o) => o.mode === 'Arterial Road') ?? template.options[template.options.length - 1];
  // Typical minute ventilation: ~0.012 m3/min seated, ~0.022 m3/min cycling/walking
  const calcDose = (opt: (typeof template.options)[number]) => {
    const ventRateM3PerMin = opt.mode === 'Green Corridor Cycle' ? 0.022 : opt.mode === 'Metro + Walk' ? 0.014 : 0.012;
    const corridorPm25 = cityPm25 * opt.exposureFactor;
    return Number((corridorPm25 * ventRateM3PerMin * opt.durationMin).toFixed(1));
  };

  const baselineDose = Math.max(0.1, calcDose(arterial));

  return template.options.map((opt) => {
    const dose = calcDose(opt);
    const deltaPct = Math.round(((dose - baselineDose) / baselineDose) * 100);
    return {
      ...opt,
      estimatedCorridorAqi: Math.max(10, Math.round(cityAqi * opt.exposureFactor)),
      estimatedInhaledPm25Ug: dose,
      exposureDeltaPct: deltaPct,
    };
  });
}
