import type { CpcbCategory } from '../types/airQuality.ts';

interface Breakpoint {
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
}

export type CpcbPollutantId = 'pm25' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co';

// Official India CPCB (2014) National Air Quality Index (NAQI) breakpoints
// 24-hour average: PM2.5, PM10, NO2, SO2 | 8-hour average: O3, CO (mg/m³)
// Continuous lower bounds prevent floating-point gaps between integer standard tiers.
const PM25_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 30, iLow: 0, iHigh: 50 },
  { cLow: 30, cHigh: 60, iLow: 51, iHigh: 100 },
  { cLow: 60, cHigh: 90, iLow: 101, iHigh: 200 },
  { cLow: 90, cHigh: 120, iLow: 201, iHigh: 300 },
  { cLow: 120, cHigh: 250, iLow: 301, iHigh: 400 },
  { cLow: 250, cHigh: 380, iLow: 401, iHigh: 500 },
];

const PM10_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
  { cLow: 50, cHigh: 100, iLow: 51, iHigh: 100 },
  { cLow: 100, cHigh: 250, iLow: 101, iHigh: 200 },
  { cLow: 250, cHigh: 350, iLow: 201, iHigh: 300 },
  { cLow: 350, cHigh: 430, iLow: 301, iHigh: 400 },
  { cLow: 430, cHigh: 600, iLow: 401, iHigh: 500 },
];

const NO2_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
  { cLow: 40, cHigh: 80, iLow: 51, iHigh: 100 },
  { cLow: 80, cHigh: 180, iLow: 101, iHigh: 200 },
  { cLow: 180, cHigh: 280, iLow: 201, iHigh: 300 },
  { cLow: 280, cHigh: 400, iLow: 301, iHigh: 400 },
  { cLow: 400, cHigh: 800, iLow: 401, iHigh: 500 },
];

const O3_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 50, iLow: 0, iHigh: 50 },
  { cLow: 50, cHigh: 100, iLow: 51, iHigh: 100 },
  { cLow: 100, cHigh: 168, iLow: 101, iHigh: 200 },
  { cLow: 168, cHigh: 208, iLow: 201, iHigh: 300 },
  { cLow: 208, cHigh: 748, iLow: 301, iHigh: 400 },
  { cLow: 748, cHigh: 1000, iLow: 401, iHigh: 500 },
];

const SO2_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 40, iLow: 0, iHigh: 50 },
  { cLow: 40, cHigh: 80, iLow: 51, iHigh: 100 },
  { cLow: 80, cHigh: 380, iLow: 101, iHigh: 200 },
  { cLow: 380, cHigh: 800, iLow: 201, iHigh: 300 },
  { cLow: 800, cHigh: 1600, iLow: 301, iHigh: 400 },
  { cLow: 1600, cHigh: 2400, iLow: 401, iHigh: 500 },
];

// CO in mg/m³
const CO_BREAKPOINTS: Breakpoint[] = [
  { cLow: 0, cHigh: 1.0, iLow: 0, iHigh: 50 },
  { cLow: 1.0, cHigh: 2.0, iLow: 51, iHigh: 100 },
  { cLow: 2.0, cHigh: 10.0, iLow: 101, iHigh: 200 },
  { cLow: 10.0, cHigh: 17.0, iLow: 201, iHigh: 300 },
  { cLow: 17.0, cHigh: 34.0, iLow: 301, iHigh: 400 },
  { cLow: 34.0, cHigh: 50.0, iLow: 401, iHigh: 500 },
];

const BREAKPOINT_MAP: Record<CpcbPollutantId, Breakpoint[]> = {
  pm25: PM25_BREAKPOINTS,
  pm10: PM10_BREAKPOINTS,
  no2: NO2_BREAKPOINTS,
  o3: O3_BREAKPOINTS,
  so2: SO2_BREAKPOINTS,
  co: CO_BREAKPOINTS,
};

function interpolate(concentration: number, table: Breakpoint[]): number {
  const c = Math.max(0, concentration);
  for (const bp of table) {
    if (c <= bp.cHigh) {
      const ratio = Math.max(0, Math.min(1, (c - bp.cLow) / Math.max(0.0001, bp.cHigh - bp.cLow)));
      const val = Math.round(bp.iLow + ratio * (bp.iHigh - bp.iLow));
      return Math.max(bp.iLow, Math.min(bp.iHigh, val));
    }
  }
  return 500;
}

export function isValidConcentration(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

export function computeCpcbSubIndex(pollutant: CpcbPollutantId, concentration: number): number {
  if (!isValidConcentration(concentration)) {
    throw new Error(`Invalid concentration for ${pollutant}: ${String(concentration)}`);
  }
  return interpolate(concentration, BREAKPOINT_MAP[pollutant]);
}

export function validateCpcbCompositeInputs(
  availableIds: CpcbPollutantId[]
): { valid: boolean; hasParticulate: boolean; reason: string } {
  const unique = Array.from(new Set(availableIds));
  const hasParticulate = unique.includes('pm25') || unique.includes('pm10');
  if (unique.length < 3) {
    return {
      valid: false,
      hasParticulate,
      reason: `CPCB NAQI requires at least 3 valid pollutants (only ${unique.length} available).`,
    };
  }
  if (!hasParticulate) {
    return {
      valid: false,
      hasParticulate: false,
      reason: 'CPCB NAQI requires PM2.5 or PM10 among the validated pollutants.',
    };
  }
  return {
    valid: true,
    hasParticulate: true,
    reason: `Validated ${unique.length} pollutants including particulate matter (PM2.5/PM10).`,
  };
}

export function getCpcbCategory(aqi: number): CpcbCategory {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very Poor';
  return 'Severe';
}

export function getCpcbHealthImpact(category: CpcbCategory): string {
  switch (category) {
    case 'Good':
      return 'Minimal impact. Ideal conditions for outdoor exercise and natural ventilation.';
    case 'Satisfactory':
      return 'Minor breathing discomfort possible for uniquely sensitive individuals.';
    case 'Moderate':
      return 'Breathing discomfort to people with lung disease, asthma, children, and older adults.';
    case 'Poor':
      return 'Breathing discomfort to most people on prolonged exposure; reduce outdoor exertion.';
    case 'Very Poor':
      return 'Respiratory illness risk on prolonged exposure; indoor HEPA filtration advised.';
    case 'Severe':
      return 'Affects healthy people and seriously impacts those with existing respiratory or cardiac conditions.';
  }
}

export function getCpcbStyling(category: CpcbCategory): {
  colorHex: string;
  bgTintClass: string;
  textClass: string;
  borderClass: string;
  rangeLabel: string;
} {
  switch (category) {
    case 'Good':
      return {
        colorHex: '#10B981',
        bgTintClass: 'bg-emerald-500/15',
        textClass: 'text-emerald-300',
        borderClass: 'border-emerald-500/35',
        rangeLabel: '0–50',
      };
    case 'Satisfactory':
      return {
        colorHex: '#2DD4BF',
        bgTintClass: 'bg-teal-500/15',
        textClass: 'text-teal-300',
        borderClass: 'border-teal-500/35',
        rangeLabel: '51–100',
      };
    case 'Moderate':
      return {
        colorHex: '#F59E0B',
        bgTintClass: 'bg-amber-500/15',
        textClass: 'text-amber-300',
        borderClass: 'border-amber-500/35',
        rangeLabel: '101–200',
      };
    case 'Poor':
      return {
        colorHex: '#FB923C',
        bgTintClass: 'bg-orange-500/15',
        textClass: 'text-orange-300',
        borderClass: 'border-orange-500/35',
        rangeLabel: '201–300',
      };
    case 'Very Poor':
      return {
        colorHex: '#F87171',
        bgTintClass: 'bg-red-500/15',
        textClass: 'text-red-300',
        borderClass: 'border-red-500/35',
        rangeLabel: '301–400',
      };
    case 'Severe':
      return {
        colorHex: '#E11D48',
        bgTintClass: 'bg-rose-500/20',
        textClass: 'text-rose-200',
        borderClass: 'border-rose-500/45',
        rangeLabel: '401–500',
      };
  }
}

export function getWindCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}
