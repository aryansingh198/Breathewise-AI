import { feature, mesh } from 'topojson-client';
import countries50m from 'world-atlas/countries-50m.json';
import { GLOBAL_BENCHMARK_CITIES } from '../data/globalCities';
import {
  ALL_INDIA_LOCATIONS,
  CPCB_REFERENCE_STATIONS,
  filterIndianLocations,
  haversineDistanceKm,
} from '../data/indiaLocations';
import type { CityProfile } from '../types/airQuality';

export type EarthZoomTier = 'global' | 'country' | 'state' | 'city';

export type EarthMapMode = 'realistic' | 'satellite' | 'dark' | 'street' | 'stations';

export interface WorldCountryFeature {
  id: string;
  name: string;
  rings: Array<Array<[number, number]>>;
  centroidLat: number;
  centroidLon: number;
  areaScore: number;
}

export interface GeoScreenLabel {
  id: string;
  text: string;
  subtext?: string;
  lat: number;
  lon: number;
  tier: EarthZoomTier;
  kind: 'continent' | 'country' | 'state' | 'city' | 'locality' | 'station';
  priority: number;
  color?: string;
  cityTarget?: CityProfile;
  stationMeta?: {
    name: string;
    agency: string;
    city: string;
    state: string;
    lat: number;
    lon: number;
  };
  zoomTargetDistance?: number;
}

export interface PlacedScreenLabel extends GeoScreenLabel {
  x: number;
  y: number;
}

export interface EarthSearchResult {
  id: string;
  kind: 'country' | 'state' | 'district' | 'city' | 'locality' | 'station';
  title: string;
  subtitle: string;
  city: CityProfile;
  zoomDistance: number;
  stationName?: string;
  agency?: string;
}

export const EARTH_ATTRIBUTIONS = {
  naturalEarth: 'Boundaries & Coastlines: Natural Earth 1:50m (world-atlas)',
  osmStreet: 'Street Map Tiles: © OpenStreetMap contributors',
  camsModel: 'Atmospheric Metrics: Open-Meteo Copernicus CAMS Model Grid',
  cpcbNotice: 'CPCB Live Station Feed: UNAVAILABLE (CPCB_API_KEY not configured)',
};

export const CONTINENT_LABELS: Array<{ id: string; name: string; lat: number; lon: number; focusCityId: string }> = [
  { id: 'cont-asia', name: 'ASIA', lat: 36, lon: 96, focusCityId: 'delhi' },
  { id: 'cont-europe', name: 'EUROPE', lat: 50, lon: 14, focusCityId: 'global-paris' },
  { id: 'cont-africa', name: 'AFRICA', lat: 6, lon: 20, focusCityId: 'global-cairo' },
  { id: 'cont-na', name: 'NORTH AMERICA', lat: 43, lon: -100, focusCityId: 'global-new-york' },
  { id: 'cont-sa', name: 'SOUTH AMERICA', lat: -15, lon: -58, focusCityId: 'global-sao-paulo' },
  { id: 'cont-oceania', name: 'OCEANIA', lat: -25, lon: 134, focusCityId: 'global-sydney' },
  { id: 'cont-antarctica', name: 'ANTARCTICA', lat: -78, lon: 25, focusCityId: 'global-sydney' },
];

function computeRingBboxStats(ring: Array<[number, number]>): {
  area: number;
  centerLon: number;
  centerLat: number;
} {
  if (!ring.length) return { area: 0, centerLon: 0, centerLat: 0 };
  let minLon = 180;
  let maxLon = -180;
  let minLat = 90;
  let maxLat = -90;
  let sumLon = 0;
  let sumLat = 0;

  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    sumLon += lon;
    sumLat += lat;
  }

  // Handle antimeridian split polygons cleanly
  const lonSpan = maxLon - minLon > 180 ? 20 : Math.max(0.2, maxLon - minLon);
  const latSpan = Math.max(0.2, maxLat - minLat);
  return {
    area: lonSpan * latSpan,
    centerLon: sumLon / ring.length,
    centerLat: sumLat / ring.length,
  };
}

let cachedCountries: WorldCountryFeature[] | null = null;
let cachedBorderLines: Array<Array<[number, number]>> | null = null;

export function getWorldCountries(): WorldCountryFeature[] {
  if (cachedCountries) return cachedCountries;

  const topo = countries50m as unknown as Parameters<typeof feature>[0] & {
    objects: { countries: Parameters<typeof feature>[1] };
  };
  const fc = feature(topo, topo.objects.countries) as unknown as {
    features: Array<{
      id?: string | number;
      properties?: { name?: string };
      geometry?: {
        type: 'Polygon' | 'MultiPolygon';
        coordinates: number[][][] | number[][][][];
      } | null;
    }>;
  };

  const out: WorldCountryFeature[] = [];
  const seenIds = new Set<string>();
  let idx = 0;
  for (const f of fc.features || []) {
    if (!f.geometry) continue;
    const rawName = (f.properties?.name || '').trim();
    if (!rawName) continue;

    const rings: Array<Array<[number, number]>> = [];
    if (f.geometry.type === 'Polygon') {
      const poly = f.geometry.coordinates as number[][][];
      if (poly[0]) {
        rings.push(poly[0].map(([lo, la]) => [lo, la]));
      }
    } else if (f.geometry.type === 'MultiPolygon') {
      const mpoly = f.geometry.coordinates as number[][][][];
      for (const poly of mpoly) {
        if (poly[0]) {
          rings.push(poly[0].map(([lo, la]) => [lo, la]));
        }
      }
    }

    if (rings.length === 0) continue;

    // Pick largest mainland ring for label anchor
    let bestRing = rings[0];
    let bestStats = computeRingBboxStats(rings[0]);
    let totalArea = bestStats.area;

    for (let i = 1; i < rings.length; i++) {
      const st = computeRingBboxStats(rings[i]);
      totalArea += st.area;
      if (st.area > bestStats.area) {
        bestStats = st;
        bestRing = rings[i];
      }
    }

    const baseId = String(f.id ?? rawName);
    const uniqueId = seenIds.has(baseId) ? `${baseId}-${idx}` : baseId;
    seenIds.add(uniqueId);
    idx++;

    out.push({
      id: uniqueId,
      name: rawName,
      rings,
      centroidLon: bestRing.length ? bestStats.centerLon : 0,
      centroidLat: bestRing.length ? bestStats.centerLat : 0,
      areaScore: totalArea,
    });
  }

  cachedCountries = out.sort((a, b) => b.areaScore - a.areaScore);
  return cachedCountries;
}

export function getCountryBorderLines(): Array<Array<[number, number]>> {
  if (cachedBorderLines) return cachedBorderLines;
  const topo = countries50m as unknown as Parameters<typeof mesh>[0] & {
    objects: { countries: Parameters<typeof mesh>[1] };
  };
  const m = mesh(topo, topo.objects.countries) as unknown as {
    coordinates: Array<Array<[number, number]>>;
  };
  cachedBorderLines = (m.coordinates || []).map((line) =>
    line.map(([lo, la]) => [lo, la] as [number, number])
  );
  return cachedBorderLines;
}

export interface IndiaStateHub {
  state: string;
  centroidLat: number;
  centroidLon: number;
  cityCount: number;
  hubCity: CityProfile;
}

let cachedIndiaStates: IndiaStateHub[] | null = null;

export function getIndiaStateHubs(): IndiaStateHub[] {
  if (cachedIndiaStates) return cachedIndiaStates;

  const grouped = new Map<string, CityProfile[]>();
  for (const loc of ALL_INDIA_LOCATIONS) {
    const arr = grouped.get(loc.state) ?? [];
    arr.push(loc);
    grouped.set(loc.state, arr);
  }

  const hubs: IndiaStateHub[] = [];
  for (const [state, list] of grouped.entries()) {
    let sumLat = 0;
    let sumLon = 0;
    for (const c of list) {
      sumLat += c.lat;
      sumLon += c.lon;
    }
    const primary =
      list.find((c) => c.locationType === 'metro' || c.locationType === 'ut-capital') || list[0];

    hubs.push({
      state,
      centroidLat: sumLat / list.length,
      centroidLon: sumLon / list.length,
      cityCount: list.length,
      hubCity: primary,
    });
  }

  cachedIndiaStates = hubs.sort((a, b) => a.state.localeCompare(b.state));
  return cachedIndiaStates;
}

export function findParentCityForStation(lat: number, lon: number, stationCityName: string): CityProfile {
  const byName = ALL_INDIA_LOCATIONS.find(
    (c) => c.name.toLowerCase() === stationCityName.toLowerCase()
  );
  if (byName) return byName;

  let best = ALL_INDIA_LOCATIONS[0];
  let bestDist = haversineDistanceKm(lat, lon, best.lat, best.lon);
  for (let i = 1; i < ALL_INDIA_LOCATIONS.length; i++) {
    const d = haversineDistanceKm(lat, lon, ALL_INDIA_LOCATIONS[i].lat, ALL_INDIA_LOCATIONS[i].lon);
    if (d < bestDist) {
      best = ALL_INDIA_LOCATIONS[i];
      bestDist = d;
    }
  }
  return best;
}

export function getZoomTierFrom3DDistance(dist: number): EarthZoomTier {
  if (dist >= 2.85) return 'global';
  if (dist >= 2.2) return 'country';
  if (dist >= 1.8) return 'state';
  return 'city';
}

export function getZoomTierFrom2DZoom(zoom: number): EarthZoomTier {
  if (zoom < 2.2) return 'global';
  if (zoom < 4.4) return 'country';
  if (zoom < 7.5) return 'state';
  return 'city';
}

export function formatCoordPair(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'Coordinates unavailable';
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function latLonToSphereCoords(lat: number, lon: number, radius: number): [number, number, number] {
  const safeLat = Number.isFinite(lat) ? Math.max(-90, Math.min(90, lat)) : 28.6139;
  const safeLon = Number.isFinite(lon) ? Math.max(-180, Math.min(180, lon)) : 77.209;
  const phi = ((safeLon + 180) / 360) * Math.PI * 2;
  const theta = ((90 - safeLat) / 180) * Math.PI;
  const x = -radius * Math.cos(phi) * Math.sin(theta);
  const y = radius * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return [x, y, z];
}

export function spherePointToLatLon(x: number, y: number, z: number): { lat: number; lon: number } {
  const r = Math.hypot(x, y, z) || 1;
  const ny = Math.max(-1, Math.min(1, y / r));
  const theta = Math.acos(ny);
  const lat = 90 - (theta * 180) / Math.PI;
  // Inverse of x = -r cos(phi) sin(theta), z = r sin(phi) sin(theta)
  let phi = Math.atan2(z, -x);
  if (phi < 0) phi += Math.PI * 2;
  let lon = (phi / (Math.PI * 2)) * 360 - 180;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return { lat, lon };
}

export function projectEq(lon: number, lat: number, w: number, h: number): [number, number] {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

// Greedy screen-space collision avoidance so labels never overlap across zoom levels
export function declutterScreenLabels(
  candidates: Array<GeoScreenLabel & { x: number; y: number }>,
  viewportW: number,
  viewportH: number,
  maxCount = 26
): PlacedScreenLabel[] {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const accepted: PlacedScreenLabel[] = [];

  for (const item of sorted) {
    if (accepted.length >= maxCount) break;
    if (item.x < 40 || item.x > viewportW - 40 || item.y < 52 || item.y > viewportH - 42) {
      continue;
    }

    const estW = Math.min(176, Math.max(64, item.text.length * 7.2 + 24));
    const estH = item.subtext ? 34 : 24;
    const pad = 8;

    const x1 = item.x - estW / 2 - pad;
    const x2 = item.x + estW / 2 + pad;
    const y1 = item.y - estH / 2 - pad;
    const y2 = item.y + estH / 2 + pad;

    let collides = false;
    for (const box of placed) {
      if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) {
        collides = true;
        break;
      }
    }

    if (!collides) {
      placed.push({ x1, y1, x2, y2 });
      accepted.push(item);
    }
  }

  return accepted;
}

// Unified client-side search across Countries, States/UTs, Districts, Cities/Towns/Localities & CPCB Stations
export function searchEarthCatalog(rawQuery: string): EarthSearchResult[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];

  const results: EarthSearchResult[] = [];
  const seenIds = new Set<string>();

  // 1. Countries from Natural Earth + Global Benchmark City target
  const countries = getWorldCountries();
  for (const c of countries) {
    if (c.name.toLowerCase().includes(q)) {
      const matchedHub =
        c.name === 'India'
          ? ALL_INDIA_LOCATIONS[0]
          : GLOBAL_BENCHMARK_CITIES.find(
              (g) =>
                g.country.toLowerCase() === c.name.toLowerCase() ||
                (c.name === 'United States of America' && g.country === 'United States')
            );

      const city: CityProfile = matchedHub ?? {
        id: `country-${c.id}`,
        name: c.name,
        state: c.name,
        country: c.name,
        lat: c.centroidLat,
        lon: c.centroidLon,
        locationType: 'metro',
        referenceStation: `Natural Earth Country Centroid (${c.centroidLat.toFixed(2)}°, ${c.centroidLon.toFixed(2)}°)`,
        regionContext: `${c.name} · Copernicus CAMS Global Atmospheric Grid`,
      };

      const id = `country-${c.id}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        results.push({
          id,
          kind: 'country',
          title: c.name,
          subtitle: `Country · Focus & CAMS Grid (${formatCoordPair(city.lat, city.lon)})`,
          city,
          zoomDistance: c.name === 'India' ? 2.45 : 2.65,
        });
      }
      if (results.length >= 4) break;
    }
  }

  // 2. India States & UTs
  for (const st of getIndiaStateHubs()) {
    if (st.state.toLowerCase().includes(q)) {
      const id = `state-${st.state}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        results.push({
          id,
          kind: 'state',
          title: st.state,
          subtitle: `Indian State / UT · ${st.cityCount} mapped nodes · Hub: ${st.hubCity.name}`,
          city: st.hubCity,
          zoomDistance: 2.05,
        });
      }
    }
  }

  // 3. CPCB Reference Monitoring Stations
  for (const st of CPCB_REFERENCE_STATIONS) {
    const hay = `${st.name} ${st.agency} ${st.city} ${st.state}`.toLowerCase();
    if (hay.includes(q)) {
      const parentCity = findParentCityForStation(st.lat, st.lon, st.city);
      const stationCity: CityProfile = {
        ...parentCity,
        lat: st.lat,
        lon: st.lon,
        referenceStation: `${st.name} (${st.agency})`,
      };
      const id = `station-${st.name}`;
      if (!seenIds.has(id)) {
        seenIds.add(id);
        results.push({
          id,
          kind: 'station',
          title: st.name,
          subtitle: `${st.agency} CAAQMS Ref · ${st.city}, ${st.state} (Live Feed UNAVAILABLE → CAMS Grid)`,
          city: stationCity,
          zoomDistance: 1.72,
          stationName: st.name,
          agency: st.agency,
        });
      }
    }
  }

  // 4. India Cities, Districts, Towns & Localities + Global Cities
  const localMatches = [
    ...filterIndianLocations(rawQuery, ALL_INDIA_LOCATIONS),
    ...filterIndianLocations(rawQuery, GLOBAL_BENCHMARK_CITIES),
  ];

  for (const city of localMatches.slice(0, 10)) {
    const kind: EarthSearchResult['kind'] =
      city.locationType === 'locality'
        ? 'locality'
        : city.locationType === 'district'
          ? 'district'
          : 'city';
    const id = `loc-${city.id}`;
    if (!seenIds.has(id)) {
      seenIds.add(id);
      results.push({
        id,
        kind,
        title: city.hindiName ? `${city.name} (${city.hindiName})` : city.name,
        subtitle: `${city.district && city.district !== city.name ? `${city.district}, ` : ''}${city.state}, ${city.country}`,
        city,
        zoomDistance: kind === 'locality' ? 1.68 : 1.95,
      });
    }
  }

  return results.slice(0, 14);
}
