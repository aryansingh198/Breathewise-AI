import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Compass,
  Flame,
  Globe2,
  Layers,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Satellite,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GLOBAL_BENCHMARK_CITIES } from '../data/globalCities';
import { ALL_INDIA_LOCATIONS, INDIAN_CITIES } from '../data/indianCities';
import { CPCB_REFERENCE_STATIONS, findNearestReferenceStation } from '../data/indiaLocations';
import type {
  CityAirSnapshot,
  CityProfile,
  GlobalCityRankingItem,
  LanguageCode,
} from '../types/airQuality';
import { getCpcbCategory, getCpcbStyling } from '../utils/cpcb';
import {
  CONTINENT_LABELS,
  declutterScreenLabels,
  EARTH_ATTRIBUTIONS,
  type EarthMapMode,
  type EarthZoomTier,
  findParentCityForStation,
  formatCoordPair,
  type GeoScreenLabel,
  getCountryBorderLines,
  getIndiaStateHubs,
  getWorldCountries,
  getZoomTierFrom2DZoom,
  getZoomTierFrom3DDistance,
  latLonToSphereCoords,
  type PlacedScreenLabel,
  projectEq,
  spherePointToLatLon,
} from '../utils/earthGeography';
import { ProvenanceBadge } from './ProvenanceBadge';

export interface EarthMarkerDatum {
  city: CityProfile;
  country: string;
  aqi: number | null;
  pm10: number | null;
  provenance: string;
  pm25: number | null;
  isSelected: boolean;
}

export interface SelectedStationInspector {
  name: string;
  agency: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  parentCity: CityProfile;
}

interface EarthGlobe3DProps {
  selectedCity: CityProfile;
  activeSnapshot: CityAirSnapshot | null;
  rankings: GlobalCityRankingItem[];
  onSelectCity: (city: CityProfile) => void;
  language?: LanguageCode;
  compact?: boolean;
  onExpandFull?: () => void;
  flyRequest?: { cityId: string; zoomDistance?: number; seq: number };
}

// Nighttime urban luminosity hubs [lon, lat, intensity]
const NIGHT_LIGHT_HUBS: Array<[number, number, number]> = [
  [77.2, 28.6, 1.0], [72.8, 19.1, 0.92], [77.6, 12.9, 0.78], [88.3, 22.6, 0.85],
  [80.3, 13.1, 0.72], [78.5, 17.4, 0.72], [75.8, 26.9, 0.7], [80.9, 26.8, 0.8],
  [79.5, 26.46, 0.6], [72.6, 23.0, 0.75], [73.8, 18.5, 0.72], [85.1, 25.6, 0.68],
  [116.4, 39.9, 1.0], [121.5, 31.2, 0.95], [113.3, 23.1, 0.88], [139.7, 35.7, 1.0],
  [127.0, 37.5, 0.9], [103.8, 1.35, 0.82], [100.5, 13.7, 0.76], [106.8, -6.2, 0.8],
  [55.3, 25.2, 0.84], [46.7, 24.7, 0.72], [31.2, 30.0, 0.86], [29.0, 41.0, 0.8],
  [-0.1, 51.5, 0.95], [2.35, 48.8, 0.92], [13.4, 52.5, 0.8], [12.5, 41.9, 0.76],
  [-74.0, 40.7, 1.0], [-87.6, 41.8, 0.82], [-118.2, 34.0, 0.92], [-122.4, 37.7, 0.78],
  [-46.6, -23.5, 0.9], [-58.4, -34.6, 0.78], [151.2, -33.8, 0.78], [28.0, -26.2, 0.75],
];

// Reusable pre-allocated math helpers outside animation loop (Zero-GC discipline)
const _tmpTarget = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _curUnit = new THREE.Vector3();
const _dstUnit = new THREE.Vector3();
const _arcQuat = new THREE.Quaternion();
const _stepQuat = new THREE.Quaternion();
const _idQuat = new THREE.Quaternion();
const _projVec = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _surfNorm = new THREE.Vector3();

function latLonToVector3(lat: number, lon: number, radius: number, out?: THREE.Vector3): THREE.Vector3 {
  const [x, y, z] = latLonToSphereCoords(lat, lon, radius);
  return out ? out.set(x, y, z) : new THREE.Vector3(x, y, z);
}

// Trace Natural Earth polygons cleanly onto a 2D canvas context with antimeridian safety
function traceRingSafely(
  ctx: CanvasRenderingContext2D,
  ring: Array<[number, number]>,
  width: number,
  height: number
) {
  if (ring.length < 3) return;
  let prevLon = ring[0][0];
  const [sx, sy] = projectEq(ring[0][0], ring[0][1], width, height);
  ctx.moveTo(sx, sy);
  for (let i = 1; i < ring.length; i++) {
    const [lon, lat] = ring[i];
    const [px, py] = projectEq(lon, lat, width, height);
    if (Math.abs(lon - prevLon) > 180) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
    prevLon = lon;
  }
  ctx.closePath();
}

// Cached Natural Earth base layer canvases keyed by resolution + mode
const baseMapCanvasCache = new Map<string, HTMLCanvasElement>();

function getOrBuildBaseWorldCanvas(width: number, height: number, mapMode: EarthMapMode): HTMLCanvasElement {
  const effectiveMode = mapMode === 'street' ? 'dark' : mapMode;
  const cacheKey = `${width}x${height}-${effectiveMode}`;
  const existing = baseMapCanvasCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const countries = getWorldCountries();
  const borders = getCountryBorderLines();

  // 1. Bathymetric Oceans
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  if (effectiveMode === 'realistic') {
    oceanGrad.addColorStop(0, '#0D3663');
    oceanGrad.addColorStop(0.22, '#072852');
    oceanGrad.addColorStop(0.5, '#041C3C');
    oceanGrad.addColorStop(0.78, '#072852');
    oceanGrad.addColorStop(1, '#0C3258');
  } else if (effectiveMode === 'satellite') {
    oceanGrad.addColorStop(0, '#0F3B68');
    oceanGrad.addColorStop(0.5, '#062042');
    oceanGrad.addColorStop(1, '#0C3358');
  } else {
    // 'dark' and 'stations'
    oceanGrad.addColorStop(0, '#020714');
    oceanGrad.addColorStop(0.5, '#040D22');
    oceanGrad.addColorStop(1, '#020714');
  }
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle lat/lon graticule
  ctx.strokeStyle =
    effectiveMode === 'realistic' || effectiveMode === 'satellite'
      ? 'rgba(125, 211, 252, 0.08)'
      : 'rgba(56, 189, 248, 0.10)';
  ctx.lineWidth = Math.max(0.5, width / 2000);
  for (let lon = -150; lon <= 150; lon += 30) {
    const [gx] = projectEq(lon, 0, width, height);
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const [, gy] = projectEq(0, lat, width, height);
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }

  // Coastal Continental Shelf Glow (Realistic / Satellite)
  if (effectiveMode === 'realistic' || effectiveMode === 'satellite') {
    ctx.save();
    ctx.strokeStyle = effectiveMode === 'satellite' ? 'rgba(56, 189, 248, 0.25)' : 'rgba(34, 211, 238, 0.22)';
    ctx.lineWidth = Math.max(2.5, width / 380);
    ctx.lineJoin = 'round';
    for (const c of countries) {
      ctx.beginPath();
      for (const ring of c.rings) {
        traceRingSafely(ctx, ring, width, height);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Natural Earth 1:50m Landmasses
  const landGrad = ctx.createLinearGradient(0, height * 0.08, 0, height * 0.92);
  if (effectiveMode === 'realistic') {
    landGrad.addColorStop(0, '#DCE7F3');
    landGrad.addColorStop(0.14, '#3B664E');
    landGrad.addColorStop(0.32, '#4E794B');
    landGrad.addColorStop(0.5, '#2E6B47');
    landGrad.addColorStop(0.68, '#4F7748');
    landGrad.addColorStop(0.86, '#3B644C');
    landGrad.addColorStop(1, '#E2EEF8');
  } else if (effectiveMode === 'satellite') {
    landGrad.addColorStop(0, '#E2EEF8');
    landGrad.addColorStop(0.16, '#2E5847');
    landGrad.addColorStop(0.42, '#5F6E4A');
    landGrad.addColorStop(0.55, '#255D3F');
    landGrad.addColorStop(0.84, '#345E48');
    landGrad.addColorStop(1, '#E5EFF9');
  }

  for (const c of countries) {
    const isIndia = c.id === '356' || c.name === 'India';
    const isIceZone = c.name === 'Antarctica' || c.name === 'Greenland';

    ctx.beginPath();
    for (const ring of c.rings) {
      traceRingSafely(ctx, ring, width, height);
    }

    if (effectiveMode === 'dark' || effectiveMode === 'stations') {
      ctx.fillStyle = isIndia
        ? '#123163'
        : isIceZone
          ? '#162849'
          : effectiveMode === 'stations'
            ? '#0A1633'
            : '#0F2248';
    } else {
      ctx.fillStyle = isIceZone ? '#E5EFF9' : landGrad;
    }
    ctx.fill();
  }

  // Biome Overlays for Realistic & Satellite Modes (Sahara, Arabian, Thar/Gobi deserts + Himalaya snow relief)
  if (effectiveMode === 'realistic' || effectiveMode === 'satellite') {
    const paintBiomeRadial = (lon: number, lat: number, radFrac: number, colorRgba: string) => {
      const [bx, by] = projectEq(lon, lat, width, height);
      const rg = ctx.createRadialGradient(bx, by, 0, bx, by, width * radFrac);
      rg.addColorStop(0, colorRgba);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(bx - width * radFrac, by - width * radFrac, width * radFrac * 2, width * radFrac * 2);
    };
    // Clip to land silhouettes using source-atop
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    paintBiomeRadial(12, 23, 0.11, 'rgba(196, 158, 102, 0.66)'); // Sahara
    paintBiomeRadial(46, 23, 0.065, 'rgba(198, 162, 106, 0.62)'); // Arabia
    paintBiomeRadial(71, 27, 0.032, 'rgba(188, 156, 104, 0.45)'); // Thar / Rajasthan desert
    paintBiomeRadial(102, 41, 0.06, 'rgba(176, 146, 102, 0.48)'); // Gobi / Tarim
    paintBiomeRadial(86, 33, 0.048, 'rgba(224, 238, 250, 0.72)'); // Tibetan Plateau & Himalayas
    paintBiomeRadial(-112, 34, 0.045, 'rgba(176, 144, 98, 0.48)'); // US Southwest
    paintBiomeRadial(133, -24, 0.065, 'rgba(184, 128, 86, 0.56)'); // Australian Outback
    if (effectiveMode === 'satellite') {
      // Subtle atmospheric cloud wisps across storm belts
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.16)';
      ctx.lineWidth = Math.max(1.5, width / 420);
      for (let i = 0; i < 16; i++) {
        const cx = ((i * 173) % 360) - 180;
        const cy = ((i * 53) % 110) - 55;
        const [sx, sy] = projectEq(cx, cy, width, height);
        ctx.beginPath();
        ctx.ellipse(sx, sy, width * 0.055, height * 0.014, 0.18, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 3. Single-pass Natural Earth 1:50m Country Borders + Coastlines
  ctx.save();
  ctx.strokeStyle =
    effectiveMode === 'realistic'
      ? 'rgba(186, 230, 253, 0.34)'
      : effectiveMode === 'satellite'
        ? 'rgba(148, 163, 184, 0.28)'
        : 'rgba(56, 189, 248, 0.52)';
  ctx.lineWidth = Math.max(0.7, width / 1500);
  ctx.beginPath();
  for (const line of borders) {
    if (line.length < 2) continue;
    let prevLon = line[0][0];
    const [sx, sy] = projectEq(line[0][0], line[0][1], width, height);
    ctx.moveTo(sx, sy);
    for (let i = 1; i < line.length; i++) {
      const [lon, lat] = line[i];
      const [px, py] = projectEq(lon, lat, width, height);
      if (Math.abs(lon - prevLon) > 180) {
        ctx.moveTo(px, py);
      } else {
        ctx.lineTo(px, py);
      }
      prevLon = lon;
    }
  }
  ctx.stroke();
  ctx.restore();

  // Emphasize India international boundary gently
  const indiaCountry = countries.find((c) => c.id === '356' || c.name === 'India');
  if (indiaCountry) {
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.85)';
    ctx.lineWidth = Math.max(1.2, width / 950);
    ctx.beginPath();
    for (const ring of indiaCountry.rings) {
      traceRingSafely(ctx, ring, width, height);
    }
    ctx.stroke();
    ctx.restore();
  }

  baseMapCanvasCache.set(cacheKey, canvas);
  return canvas;
}

// Ocean specular vs matte landmass roughness map from Natural Earth 50m
let cachedRoughnessCanvas: HTMLCanvasElement | null = null;
function getOrBuildRoughnessCanvas(width: number, height: number): HTMLCanvasElement {
  if (cachedRoughnessCanvas) return cachedRoughnessCanvas;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#4B4B4B'; // Oceans = subtle specular reflection
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#E0E0E0'; // Landmasses = matte
  const countries = getWorldCountries();
  for (const c of countries) {
    ctx.beginPath();
    for (const ring of c.rings) {
      traceRingSafely(ctx, ring, width, height);
    }
    ctx.fill();
  }
  cachedRoughnessCanvas = canvas;
  return canvas;
}

function drawWorldTextureCanvas(options: {
  width: number;
  height: number;
  mapMode: EarthMapMode;
  dayNight: boolean;
  showHeatmap: boolean;
  markers: EarthMarkerDatum[];
}): HTMLCanvasElement {
  const { width, height, mapMode, dayNight, showHeatmap, markers } = options;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Composite cached Natural Earth 50m base canvas in < 2ms
  const baseCanvas = getOrBuildBaseWorldCanvas(width, height, mapMode);
  ctx.drawImage(baseCanvas, 0, 0, width, height);

  // Pollution Heatmap Thermal Plumes
  if (showHeatmap || mapMode === 'stations') {
    for (const m of markers) {
      if (m.aqi === null || m.aqi <= 0 || !Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) continue;
      const [px, py] = projectEq(m.city.lon, m.city.lat, width, height);
      const radiusPx = Math.max(14, (width / 48) * Math.min(2.3, 0.65 + m.aqi / 210));
      const cat = getCpcbCategory(m.aqi);
      const colorHex = getCpcbStyling(cat).colorHex;
      const rg = ctx.createRadialGradient(px, py, 0, px, py, radiusPx);
      rg.addColorStop(0, `${colorHex}BD`);
      rg.addColorStop(0.5, `${colorHex}4A`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(px, py, radiusPx, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Real-time Solar Day/Night Terminator + Nighttime City Lights
  if (dayNight) {
    const now = new Date();
    const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
    const subsolarLon = (((12 - utcHours) * 15 + 540) % 360) - 180;
    const nightCenterLon = ((subsolarLon + 180 + 540) % 360) - 180;
    const [nx] = projectEq(nightCenterLon, 0, width, height);

    ctx.save();
    const nightWidth = width * 0.52;
    const drawNightBand = (centerX: number) => {
      const grad = ctx.createLinearGradient(centerX - nightWidth / 2, 0, centerX + nightWidth / 2, 0);
      grad.addColorStop(0, 'rgba(2, 6, 23, 0)');
      grad.addColorStop(0.22, 'rgba(2, 6, 23, 0.64)');
      grad.addColorStop(0.5, 'rgba(2, 6, 23, 0.80)');
      grad.addColorStop(0.78, 'rgba(2, 6, 23, 0.64)');
      grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(centerX - nightWidth / 2, 0, nightWidth, height);
    };
    drawNightBand(nx);
    drawNightBand(nx - width);
    drawNightBand(nx + width);

    for (const [lon, lat, intensity] of NIGHT_LIGHT_HUBS) {
      const dLon = Math.abs((((lon - nightCenterLon) + 540) % 360) - 180);
      if (dLon < 95) {
        const [lx, ly] = projectEq(lon, lat, width, height);
        const glowR = (width / 160) * intensity;
        const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, glowR);
        lg.addColorStop(0, 'rgba(253, 224, 71, 0.94)');
        lg.addColorStop(0.45, 'rgba(245, 158, 11, 0.42)');
        lg.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  return canvas;
}

function populateMarkerGroup(
  group: THREE.Group,
  items: EarthMarkerDatum[],
  showStations: boolean
) {
  while (group.children.length > 0) {
    const ch = group.children.pop();
    if (ch instanceof THREE.Mesh) {
      ch.geometry.dispose();
      if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
      else ch.material.dispose();
    }
  }

  const baseSphereGeo = new THREE.SphereGeometry(0.019, 12, 12);
  const activeSphereGeo = new THREE.SphereGeometry(0.032, 16, 16);
  const ringGeo = new THREE.RingGeometry(0.04, 0.056, 24);
  const stationGeo = new THREE.OctahedronGeometry(0.014, 0);
  const upVec = new THREE.Vector3(0, 1, 0);
  const dirVec = new THREE.Vector3();

  for (const m of items) {
    if (!Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) continue;
    const pos = latLonToVector3(m.city.lat, m.city.lon, 1.014);
    const colorHex =
      m.aqi !== null && m.aqi > 0
        ? getCpcbStyling(getCpcbCategory(m.aqi)).colorHex
        : '#38BDF8';

    // Subtle vertical AQI column stem proportional to CPCB NAQI severity
    if (m.aqi !== null && m.aqi > 0) {
      const colHeight = Math.max(0.022, Math.min(0.115, (m.aqi / 450) * 0.115));
      const colGeo = new THREE.CylinderGeometry(0.0045, 0.007, colHeight, 8);
      const colMat = new THREE.MeshBasicMaterial({
        color: m.isSelected ? '#22D3EE' : colorHex,
        transparent: true,
        opacity: m.isSelected ? 0.92 : 0.72,
      });
      const colMesh = new THREE.Mesh(colGeo, colMat);
      dirVec.copy(pos).normalize();
      colMesh.position.copy(dirVec).multiplyScalar(1.005 + colHeight * 0.5);
      colMesh.quaternion.setFromUnitVectors(upVec, dirVec);
      colMesh.userData = { marker: m };
      group.add(colMesh);
    }

    const mat = new THREE.MeshBasicMaterial({
      color: m.isSelected ? '#22D3EE' : colorHex,
    });
    const tipRadius = m.aqi !== null && m.aqi > 0
      ? 1.008 + Math.max(0.022, Math.min(0.115, (m.aqi / 450) * 0.115))
      : 1.014;
    const mesh = new THREE.Mesh(m.isSelected ? activeSphereGeo.clone() : baseSphereGeo.clone(), mat);
    mesh.position.copy(latLonToVector3(m.city.lat, m.city.lon, tipRadius));
    mesh.userData = { marker: m };
    group.add(mesh);

    if (m.isSelected) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#38BDF8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      });
      const ring = new THREE.Mesh(ringGeo.clone(), ringMat);
      ring.position.copy(latLonToVector3(m.city.lat, m.city.lon, 1.018));
      ring.lookAt(_tmpTarget.copy(ring.position).multiplyScalar(2));
      group.add(ring);
    }
  }

  if (showStations) {
    for (const st of CPCB_REFERENCE_STATIONS) {
      const pos = latLonToVector3(st.lat, st.lon, 1.012);
      const stMat = new THREE.MeshBasicMaterial({
        color: '#F59E0B',
      });
      const stMesh = new THREE.Mesh(stationGeo.clone(), stMat);
      stMesh.position.copy(pos);
      stMesh.userData = { station: st };
      group.add(stMesh);
    }
  }

  baseSphereGeo.dispose();
  activeSphereGeo.dispose();
  ringGeo.dispose();
  stationGeo.dispose();
}

class WebGLErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onErrorDetected: () => void },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    this.props.onErrorDetected();
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

// Slippy OSM Web Mercator helpers
function lonToOsmPx(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom) * 256;
}
function latToOsmPx(lat: number, zoom: number): number {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, zoom) *
    256
  );
}

const MAJOR_COUNTRY_PRIORITIES: Record<string, number> = {
  India: 120,
  'United States of America': 108,
  China: 106,
  'United Kingdom': 102,
  Japan: 100,
  Russia: 98,
  Brazil: 96,
  Australia: 94,
  France: 92,
  Germany: 90,
  Canada: 89,
  Egypt: 86,
  'Saudi Arabia': 85,
  Indonesia: 84,
  Thailand: 82,
  'South Africa': 80,
};

export function EarthGlobe3D({
  selectedCity,
  activeSnapshot,
  rankings,
  onSelectCity,
  language = 'en',
  compact = false,
  onExpandFull,
  flyRequest,
}: EarthGlobe3DProps) {
  const isHi = language === 'hi';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewportBoxRef = useRef<HTMLDivElement | null>(null);

  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [mapMode, setMapMode] = useState<EarthMapMode>('realistic');
  const [dayNight, setDayNight] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showStations, setShowStations] = useState(true);
  const [autoRotate, setAutoRotate] = useState(!compact);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [hoveredMarker, setHoveredMarker] = useState<EarthMarkerDatum | null>(null);
  const [inspectedStation, setInspectedStation] = useState<SelectedStationInspector | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [zoomTrigger, setZoomTrigger] = useState<{ delta: number; seq: number }>({ delta: 0, seq: 0 });
  const [zoomTier, setZoomTier] = useState<EarthZoomTier>('global');
  const [placedLabels, setPlacedLabels] = useState<PlacedScreenLabel[]>([]);

  // 2D Natural Earth Vector Pan/Zoom + Slippy OSM Pan/Zoom State
  const [twoDZoom, setTwoDZoom] = useState<number>(compact ? 1.0 : 2.1);
  const [twoDCenter, setTwoDCenter] = useState<{ lat: number; lon: number }>({
    lat: Number.isFinite(selectedCity.lat) ? selectedCity.lat : 23,
    lon: Number.isFinite(selectedCity.lon) ? selectedCity.lon : 78,
  });
  const [osmZoom, setOsmZoom] = useState<number>(7);
  const [osmCenter, setOsmCenter] = useState<{ lat: number; lon: number }>({
    lat: Number.isFinite(selectedCity.lat) ? selectedCity.lat : 28.6139,
    lon: Number.isFinite(selectedCity.lon) ? selectedCity.lon : 77.209,
  });
  const [osmTileErrors, setOsmTileErrors] = useState(0);
  const [osmTileLoaded, setOsmTileLoaded] = useState(0);
  const [viewportDims, setViewportDims] = useState<{ w: number; h: number }>({ w: 720, h: 520 });

  // Measure viewport dimensions reliably for 2D / OSM / Label collision placement
  useEffect(() => {
    const el = viewportBoxRef.current;
    if (!el) return;
    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportDims({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    };
    updateDims();
    const ro = new ResizeObserver(updateDims);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen, compact]);

  // Escape exits fullscreen
  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  // Center 2D / OSM views when selectedCity updates
  useEffect(() => {
    if (!Number.isFinite(selectedCity.lat) || !Number.isFinite(selectedCity.lon)) return;
    setTwoDCenter({ lat: selectedCity.lat, lon: selectedCity.lon });
    setOsmCenter({ lat: selectedCity.lat, lon: selectedCity.lon });
  }, [selectedCity.id, selectedCity.lat, selectedCity.lon]);

  // Merged world markers + rankings
  const markers: EarthMarkerDatum[] = useMemo(() => {
    const byId = new Map<string, EarthMarkerDatum>();
    for (const r of rankings) {
      byId.set(r.city.id, {
        city: r.city,
        country: r.city.country || 'India',
        aqi: r.aqi,
        pm10: r.pm10,
        provenance: r.provenance,
        pm25: r.pm25,
        isSelected: r.city.id === selectedCity.id,
      });
    }

    for (const c of [...GLOBAL_BENCHMARK_CITIES, ...INDIAN_CITIES.slice(0, 26)]) {
      if (!byId.has(c.id)) {
        byId.set(c.id, {
          city: c,
          country: c.country ?? 'India',
          aqi: null,
          pm10: null,
          provenance: 'PENDING',
          pm25: null,
          isSelected: c.id === selectedCity.id,
        });
      }
    }

    byId.set(selectedCity.id, {
      city: selectedCity,
      country: selectedCity.country ?? 'India',
      aqi:
        activeSnapshot && activeSnapshot.city.id === selectedCity.id && activeSnapshot.provenance !== 'UNAVAILABLE'
          ? activeSnapshot.aqi
          : byId.get(selectedCity.id)?.aqi ?? null,
      pm10:
        activeSnapshot?.pollutants.find((p) => p.id === 'pm10')?.value ??
        byId.get(selectedCity.id)?.pm10 ??
        null,
      provenance: activeSnapshot?.provenance ?? 'CAMS MODEL',
      pm25:
        activeSnapshot?.pollutants.find((p) => p.id === 'pm25')?.value ??
        byId.get(selectedCity.id)?.pm25 ??
        null,
      isSelected: true,
    });

    return Array.from(byId.values());
  }, [rankings, selectedCity, activeSnapshot]);

  // Build Intelligent Multi-Tier Label Catalog
  const labelCandidates: GeoScreenLabel[] = useMemo(() => {
    const out: GeoScreenLabel[] = [];
    const countries = getWorldCountries();
    const stateHubs = getIndiaStateHubs();

    // Global Tier: Continents + Major Countries + Selected Global Hubs
    for (const cont of CONTINENT_LABELS) {
      const target =
        GLOBAL_BENCHMARK_CITIES.find((c) => c.id === cont.focusCityId) || ALL_INDIA_LOCATIONS[0];
      out.push({
        id: cont.id,
        text: cont.name,
        lat: cont.lat,
        lon: cont.lon,
        tier: 'global',
        kind: 'continent',
        priority: 95,
        cityTarget: target,
        zoomTargetDistance: 3.1,
      });
    }

    for (const c of countries) {
      const p = MAJOR_COUNTRY_PRIORITIES[c.name] ?? (c.areaScore > 120 ? 72 : 45);
      if (p < 70) continue;
      const matched =
        c.name === 'India'
          ? ALL_INDIA_LOCATIONS[0]
          : GLOBAL_BENCHMARK_CITIES.find(
              (g) =>
                g.country.toLowerCase() === c.name.toLowerCase() ||
                (c.name === 'United States of America' && g.country === 'United States')
            );
      out.push({
        id: `lbl-country-${c.id}`,
        text: c.name === 'United States of America' ? 'United States' : c.name,
        lat: c.centroidLat,
        lon: c.centroidLon,
        tier: 'global',
        kind: 'country',
        priority: p,
        cityTarget: matched ?? {
          id: `country-${c.id}`,
          name: c.name,
          state: c.name,
          country: c.name,
          lat: c.centroidLat,
          lon: c.centroidLon,
          referenceStation: `${c.name} Centroid`,
          regionContext: `${c.name} · Global CAMS Grid`,
        },
        zoomTargetDistance: c.name === 'India' ? 2.45 : 2.6,
      });
    }

    // Country Tier: India States & UTs
    for (const st of stateHubs) {
      out.push({
        id: `lbl-state-${st.state}`,
        text: st.state.replace(' (UT)', ''),
        subtext: `${st.cityCount} nodes`,
        lat: st.centroidLat,
        lon: st.centroidLon,
        tier: 'country',
        kind: 'state',
        priority: 82 + Math.min(10, st.cityCount),
        cityTarget: st.hubCity,
        zoomTargetDistance: 2.02,
      });
    }

    // State & Global City Markers
    for (const m of markers) {
      if (!Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) continue;
      const isGlobal = m.country !== 'India';
      const isLocality = m.city.locationType === 'locality';
      const isDistrict = m.city.locationType === 'district';
      out.push({
        id: `lbl-city-${m.city.id}`,
        text: m.city.name,
        subtext:
          m.aqi !== null
            ? `AQI ${m.aqi}${m.pm25 ? ` · PM2.5 ${m.pm25}` : ''}`
            : m.city.district && m.city.district !== m.city.name
              ? m.city.district
              : undefined,
        lat: m.city.lat,
        lon: m.city.lon,
        tier: isLocality ? 'city' : isDistrict ? 'state' : isGlobal ? 'global' : 'country',
        kind: isLocality ? 'locality' : 'city',
        priority: m.isSelected ? 200 : isGlobal ? 88 : m.city.locationType === 'metro' ? 86 : 68,
        cityTarget: m.city,
        zoomTargetDistance: isLocality ? 1.66 : 1.88,
      });
    }

    // City / State Tier: CPCB Reference Monitoring Stations
    if (showStations) {
      for (const st of CPCB_REFERENCE_STATIONS) {
        const parentCity = findParentCityForStation(st.lat, st.lon, st.city);
        out.push({
          id: `lbl-st-${st.name}`,
          text: st.name.replace(' CAAQMS Station', ''),
          subtext: `${st.agency} Ref`,
          lat: st.lat,
          lon: st.lon,
          tier: 'state',
          kind: 'station',
          priority: 64,
          cityTarget: {
            ...parentCity,
            lat: st.lat,
            lon: st.lon,
            referenceStation: `${st.name} (${st.agency})`,
          },
          stationMeta: {
            name: st.name,
            agency: st.agency,
            city: st.city,
            state: st.state,
            lat: st.lat,
            lon: st.lon,
          },
          zoomTargetDistance: 1.66,
        });
      }
    }

    return out;
  }, [markers, showStations]);

  // Mutable refs to keep Three.js decoupled from React re-renders
  const onSelectCityRef = useRef(onSelectCity);
  onSelectCityRef.current = onSelectCity;
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const labelCandidatesRef = useRef(labelCandidates);
  labelCandidatesRef.current = labelCandidates;
  const viewportDimsRef = useRef(viewportDims);
  viewportDimsRef.current = viewportDims;

  const earthMatRef = useRef<THREE.MeshStandardMaterial | THREE.MeshPhongMaterial | null>(null);
  const earthTexRef = useRef<THREE.CanvasTexture | null>(null);
  const markerGroupRef = useRef<THREE.Group | null>(null);
  const earthMeshRef = useRef<THREE.Mesh | null>(null);
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const isSoftwareGlRef = useRef(false);
  const lastLabelSyncRef = useRef(0);
  const labelTimersRef = useRef<number[]>([]);

  // Project visible-hemisphere 3D geographic labels with collision avoidance
  const sync3DLabelsNow = useCallback((force = false) => {
    const cam = cameraRef.current;
    const host = containerRef.current;
    if (!cam || !host) return;

    const now = performance.now();
    if (!force && now - lastLabelSyncRef.current < 90) return;
    lastLabelSyncRef.current = now;

    const w = host.clientWidth || viewportDimsRef.current.w;
    const h = host.clientHeight || viewportDimsRef.current.h;
    const dist = cam.position.length() || 2.55;
    const tier = getZoomTierFrom3DDistance(dist);
    setZoomTier((prev) => (prev === tier ? prev : tier));

    _camDir.copy(cam.position).normalize();

    const tierRank: Record<EarthZoomTier, number> = { global: 0, country: 1, state: 2, city: 3 };
    const currentRank = tierRank[tier];

    const screenCandidates: Array<GeoScreenLabel & { x: number; y: number }> = [];
    for (const lbl of labelCandidatesRef.current) {
      const reqRank = tierRank[lbl.tier];
      // Show active tier + higher-importance anchors unless zoomed way in (hide continents at city view)
      if (lbl.kind === 'continent' && currentRank >= 2) continue;
      if (lbl.kind === 'country' && currentRank >= 3) continue;
      if (reqRank > currentRank) continue;

      const [sx, sy, sz] = latLonToSphereCoords(lbl.lat, lbl.lon, 1.018);
      _surfNorm.set(sx, sy, sz).normalize();
      if (_surfNorm.dot(_camDir) < 0.24) continue; // Back hemisphere hidden cleanly

      _projVec.set(sx, sy, sz).project(cam);
      if (_projVec.z > 1) continue;

      const px = ((_projVec.x + 1) / 2) * w;
      const py = ((-_projVec.y + 1) / 2) * h;

      screenCandidates.push({
        ...lbl,
        x: px,
        y: py,
      });
    }

    setPlacedLabels(declutterScreenLabels(screenCandidates, w, h, compact ? 10 : 22));
  }, [compact]);

  const sync3DLabelsRef = useRef(sync3DLabelsNow);
  sync3DLabelsRef.current = sync3DLabelsNow;

  // Initialize Three.js WebGL Engine once per 3D mount
  useEffect(() => {
    if (viewMode !== '3d' || mapMode === 'street' || webglUnavailable) return;
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let cleanupScene: (() => void) | null = null;

    const initRaf = requestAnimationFrame(() => {
      if (cancelled) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
          alpha: true,
        });
      } catch {
        setWebglUnavailable(true);
        setViewMode('2d');
        return;
      }

      const gl = renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      isSoftwareGlRef.current = isSoftwareGl;

      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(container.clientWidth || 720, container.clientHeight || 520);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.style.touchAction = 'none';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      let envRT: THREE.WebGLRenderTarget | null = null;
      if (!isSoftwareGl) {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        envRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = envRT.texture;
        scene.environmentIntensity = 0.52;
        roomEnv.dispose();
        pmrem.dispose();
      }

      const camera = new THREE.PerspectiveCamera(
        40,
        (container.clientWidth || 720) / (container.clientHeight || 520),
        0.1,
        100
      );
      latLonToVector3(selectedCity.lat, selectedCity.lon, compact ? 3.15 : 2.48, camera.position);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.06;
      controls.enablePan = false;
      controls.minDistance = 1.45;
      controls.maxDistance = 5.4;
      controls.rotateSpeed = 0.65;
      controls.zoomSpeed = 0.9;
      controls.autoRotate = !isSoftwareGl && autoRotateRef.current;
      controls.autoRotateSpeed = 0.42;
      controlsRef.current = controls;

      // Deep-space starfield
      const starPositions = new Float32Array(700 * 3);
      for (let i = 0; i < 700; i++) {
        const r = 14 + (i % 7) * 2.2;
        const theta = Math.acos(2 * ((i * 0.6180339) % 1) - 1);
        const phi = (i * 2.39996) % (Math.PI * 2);
        starPositions[i * 3] = r * Math.sin(theta) * Math.cos(phi);
        starPositions[i * 3 + 1] = r * Math.cos(theta);
        starPositions[i * 3 + 2] = r * Math.sin(theta) * Math.sin(phi);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0x7dd3fc,
        size: 0.045,
        transparent: true,
        opacity: 0.5,
      });
      const stars = new THREE.Points(starGeo, starMat);
      scene.add(stars);

      // 3-Point Orbital Lighting Rig
      const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, isSoftwareGl ? 1.25 : 0.92);
      scene.add(hemiLight);
      const keyLight = new THREE.DirectionalLight(0xf0f9ff, isSoftwareGl ? 1.75 : 1.55);
      keyLight.position.set(5, 3, 4);
      scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight(0x8b5cf6, 0.72);
      rimLight.position.set(-4, -2, -3);
      scene.add(rimLight);

      // High-Res Natural Earth Sphere
      const texCanvas = drawWorldTextureCanvas({
        width: isSoftwareGl ? 1024 : 2048,
        height: isSoftwareGl ? 512 : 1024,
        mapMode,
        dayNight,
        showHeatmap,
        markers: markersRef.current,
      });
      const earthTex = new THREE.CanvasTexture(texCanvas);
      earthTex.colorSpace = THREE.SRGBColorSpace;
      earthTex.anisotropy = isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy();
      earthTexRef.current = earthTex;

      const earthGeo = new THREE.SphereGeometry(1, isSoftwareGl ? 36 : 80, isSoftwareGl ? 24 : 56);
      let roughTex: THREE.CanvasTexture | null = null;
      let earthMat: THREE.MeshStandardMaterial | THREE.MeshPhongMaterial;
      if (isSoftwareGl) {
        earthMat = new THREE.MeshPhongMaterial({
          map: earthTex,
          shininess: 18,
          specular: new THREE.Color(0x1e3a5f),
        });
      } else {
        const roughCanvas = getOrBuildRoughnessCanvas(1024, 512);
        roughTex = new THREE.CanvasTexture(roughCanvas);
        roughTex.colorSpace = THREE.NoColorSpace;
        earthMat = new THREE.MeshStandardMaterial({
          map: earthTex,
          roughnessMap: roughTex,
          roughness: 0.88,
          metalness: 0.08,
        });
      }
      earthMatRef.current = earthMat;
      const earthMesh = new THREE.Mesh(earthGeo, earthMat);
      earthMeshRef.current = earthMesh;
      scene.add(earthMesh);

      // Subtle Equatorial Telemetry Ring
      const eqGeo = new THREE.RingGeometry(1.135, 1.14, isSoftwareGl ? 64 : 120);
      const eqMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      });
      const eqMesh = new THREE.Mesh(eqGeo, eqMat);
      eqMesh.rotation.x = Math.PI / 2;
      scene.add(eqMesh);

      // Atmospheric Fresnel Rim Glow
      const atmoGeo = new THREE.SphereGeometry(1.072, isSoftwareGl ? 36 : 64, isSoftwareGl ? 24 : 44);
      const atmoMat = new THREE.ShaderMaterial({
        transparent: true,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: {
          glowColor: { value: new THREE.Color('#38BDF8') },
        },
        vertexShader: `
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewPos = -mvPos.xyz;
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: `
          uniform vec3 glowColor;
          varying vec3 vNormal;
          varying vec3 vViewPos;
          void main() {
            float fresnel = pow(0.66 - dot(normalize(vNormal), normalize(vViewPos)), 3.2);
            gl_FragColor = vec4(glowColor, clamp(fresnel * 0.9, 0.0, 0.72));
          }
        `,
      });
      const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
      scene.add(atmoMesh);

      // City + Reference Station Markers Group
      const markerGroup = new THREE.Group();
      scene.add(markerGroup);
      markerGroupRef.current = markerGroup;
      populateMarkerGroup(markerGroup, markersRef.current, showStations);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      let frameId = 0;
      let isDisposed = false;
      let renderBusy = false;
      let renderDirty = false;
      let lastTime = performance.now();

      function afterDraw(cb: () => void) {
        const glCtx = renderer.getContext() as WebGL2RenderingContext;
        if (typeof glCtx.fenceSync === 'function') {
          const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
          glCtx.flush();
          let polls = 0;
          const poll = () => {
            if (isDisposed) {
              if (sync) glCtx.deleteSync(sync);
              return;
            }
            const state = sync ? glCtx.getSyncParameter(sync, glCtx.SYNC_STATUS) : glCtx.SIGNALED;
            if (state === glCtx.UNSIGNALED && polls++ < 8) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) glCtx.deleteSync(sync);
              frameId = window.setTimeout(cb, 32);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 32);
        }
      }

      function stepScene(dt: number) {
        if (flyTargetRef.current) {
          const target = flyTargetRef.current;
          const curRadius = camera.position.length() || 2.48;
          const dstRadius = target.length() || 2.48;
          _curUnit.copy(camera.position).normalize();
          _dstUnit.copy(target).normalize();

          if (isSoftwareGl) {
            camera.position.copy(target);
            flyTargetRef.current = null;
          } else {
            const alpha = 1 - Math.exp(-4.8 * Math.max(dt, 0.008));
            _arcQuat.setFromUnitVectors(_curUnit, _dstUnit);
            _stepQuat.copy(_idQuat).slerp(_arcQuat, alpha);
            _curUnit.applyQuaternion(_stepQuat).normalize();
            const nextRadius = THREE.MathUtils.damp(curRadius, dstRadius, 4.8, dt);
            camera.position.copy(_curUnit).multiplyScalar(nextRadius);
            if (camera.position.distanceTo(target) < 0.025) {
              flyTargetRef.current = null;
            }
          }
        }
        controls.autoRotate = !isSoftwareGl && autoRotateRef.current && flyTargetRef.current === null;
        controls.update();
      }

      function requestRender() {
        if (isDisposed || !isSoftwareGl) return;
        if (renderBusy) {
          renderDirty = true;
          return;
        }
        renderBusy = true;
        frameId = requestAnimationFrame((now) => {
          if (isDisposed) return;
          renderDirty = false;
          const dt = Math.min(0.05, (now - lastTime) / 1000);
          lastTime = now;
          stepScene(dt);
          renderer.render(scene, camera);
          sync3DLabelsRef.current(true);
          afterDraw(() => {
            renderBusy = false;
            if (renderDirty && !isDisposed) requestRender();
          });
        });
      }
      requestRenderRef.current = requestRender;

      const cancelFly = () => {
        flyTargetRef.current = null;
      };
      controls.addEventListener('start', cancelFly);
      const onControlsChange = () => {
        if (isSoftwareGl) requestRender();
        else sync3DLabelsRef.current(false);
      };
      controls.addEventListener('change', onControlsChange);

      // Raycasting for Marker/Station Click, Hover & Double-Click Earth Zoom
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let downPos = { x: 0, y: 0 };
      let lastHoverTs = 0;

      const onPointerDown = (e: PointerEvent) => {
        downPos = { x: e.clientX, y: e.clientY };
      };

      const onPointerMove = (e: PointerEvent) => {
        const now = performance.now();
        if (now - lastHoverTs < 50) return;
        lastHoverTs = now;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(markerGroup.children, false);
        if (hits.length > 0) {
          const ud = hits[0].object.userData as {
            marker?: EarthMarkerDatum;
            station?: (typeof CPCB_REFERENCE_STATIONS)[number];
          };
          renderer.domElement.style.cursor = ud.marker || ud.station ? 'pointer' : 'grab';
          if (ud.marker) setHoveredMarker(ud.marker);
          else if (ud.station) {
            setHoveredMarker({
              city: {
                id: `st-${ud.station.name}`,
                name: ud.station.name,
                state: ud.station.state,
                country: 'India',
                lat: ud.station.lat,
                lon: ud.station.lon,
                referenceStation: ud.station.name,
                regionContext: `${ud.station.agency} CAAQMS Reference`,
              },
              country: 'India',
              aqi: null,
              pm10: null,
              pm25: null,
              provenance: 'UNAVAILABLE',
              isSelected: false,
            });
          }
        } else {
          renderer.domElement.style.cursor = 'grab';
          setHoveredMarker(null);
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const dist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
        if (dist > 6) return;
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(markerGroup.children, false);
        if (hits.length > 0) {
          const ud = hits[0].object.userData as {
            marker?: EarthMarkerDatum;
            station?: (typeof CPCB_REFERENCE_STATIONS)[number];
          };
          if (ud.marker) {
            setInspectedStation(null);
            onSelectCityRef.current(ud.marker.city);
          } else if (ud.station) {
            const parent = findParentCityForStation(ud.station.lat, ud.station.lon, ud.station.city);
            setInspectedStation({
              name: ud.station.name,
              agency: ud.station.agency,
              city: ud.station.city,
              state: ud.station.state,
              lat: ud.station.lat,
              lon: ud.station.lon,
              parentCity: parent,
            });
            flyTargetRef.current = latLonToVector3(ud.station.lat, ud.station.lon, 1.72);
            requestRender();
          }
        }
      };

      // Double-Click Anywhere on Globe to Zoom & Center Smoothly
      const onDblClick = (e: MouseEvent) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const globeHits = raycaster.intersectObject(earthMesh, false);
        if (globeHits.length > 0) {
          const pt = globeHits[0].point;
          const { lat, lon } = spherePointToLatLon(pt.x, pt.y, pt.z);
          const curDist = camera.position.length() || 2.48;
          const nextDist = Math.max(1.55, curDist * 0.72);
          const nextPos = latLonToVector3(lat, lon, nextDist);
          if (isSoftwareGl) {
            camera.position.copy(nextPos);
            flyTargetRef.current = null;
            controls.update();
            sync3DLabelsRef.current(true);
          } else {
            flyTargetRef.current = nextPos;
          }
          requestRender();
        }
      };

      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('dblclick', onDblClick);

      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(260, entry.contentRect.width);
          const h = Math.max(240, entry.contentRect.height);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          if (isSoftwareGl) requestRender();
          else sync3DLabelsRef.current(true);
        }
      });
      ro.observe(container);

      sync3DLabelsRef.current(true);

      if (isSoftwareGl) {
        requestRender();
      } else {
        const renderLoop = (now: number) => {
          if (isDisposed) return;
          frameId = requestAnimationFrame(renderLoop);
          const dt = Math.min(0.05, (now - lastTime) / 1000);
          lastTime = now;
          stepScene(dt);
          renderer.render(scene, camera);
          sync3DLabelsRef.current(false);
        };
        frameId = requestAnimationFrame(renderLoop);
      }

      cleanupScene = () => {
        isDisposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        requestRenderRef.current = null;
        ro.disconnect();
        controls.removeEventListener('start', cancelFly);
        controls.removeEventListener('change', onControlsChange);
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('dblclick', onDblClick);
        controls.dispose();
        if (envRT) envRT.dispose();
        earthGeo.dispose();
        earthMat.dispose();
        earthTex.dispose();
        if (roughTex) roughTex.dispose();
        eqGeo.dispose();
        eqMat.dispose();
        atmoGeo.dispose();
        atmoMat.dispose();
        starGeo.dispose();
        starMat.dispose();
        if (markerGroupRef.current) {
          for (const child of markerGroupRef.current.children) {
            if (child instanceof THREE.Mesh) {
              child.geometry.dispose();
              if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
              else child.material.dispose();
            }
          }
        }
        renderer.dispose();
        if (container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
        }
        earthMatRef.current = null;
        earthTexRef.current = null;
        earthMeshRef.current = null;
        markerGroupRef.current = null;
        controlsRef.current = null;
        cameraRef.current = null;
      };
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(initRaf);
      labelTimersRef.current.forEach((id) => window.clearTimeout(id));
      labelTimersRef.current = [];
      if (cleanupScene) cleanupScene();
    };
  }, [viewMode, mapMode === 'street', webglUnavailable]);

  // Update Earth texture reactively on MapMode, Day/Night, Heatmap, or Marker AQI changes
  useEffect(() => {
    if (viewMode !== '3d' || mapMode === 'street' || !earthMatRef.current) return;
    const texCanvas = drawWorldTextureCanvas({
      width: isSoftwareGlRef.current ? 1024 : 2048,
      height: isSoftwareGlRef.current ? 512 : 1024,
      mapMode,
      dayNight,
      showHeatmap,
      markers,
    });
    const nextTex = new THREE.CanvasTexture(texCanvas);
    nextTex.colorSpace = THREE.SRGBColorSpace;
    if (earthTexRef.current) {
      nextTex.anisotropy = earthTexRef.current.anisotropy;
      earthTexRef.current.dispose();
    }
    earthTexRef.current = nextTex;
    earthMatRef.current.map = nextTex;
    earthMatRef.current.needsUpdate = true;
    requestRenderRef.current?.();
  }, [viewMode, mapMode, dayNight, showHeatmap, markers]);

  // Rebuild 3D markers cleanly when markers or showStations changes
  useEffect(() => {
    const group = markerGroupRef.current;
    if (!group || viewMode !== '3d' || mapMode === 'street') return;
    populateMarkerGroup(group, markers, showStations);
    sync3DLabelsRef.current(true);
    requestRenderRef.current?.();
  }, [markers, showStations, viewMode, mapMode]);

  // Fly to selected city or custom flyRequest (with zoomDistance hint)
  useEffect(() => {
    if (viewMode !== '3d' || mapMode === 'street' || !cameraRef.current) return;
    if (!Number.isFinite(selectedCity.lat) || !Number.isFinite(selectedCity.lon)) return;
    const distance = flyRequest?.zoomDistance ?? (compact ? 3.15 : 2.38);
    flyTargetRef.current = latLonToVector3(selectedCity.lat, selectedCity.lon, distance);
    requestRenderRef.current?.();
    if (!isSoftwareGlRef.current) {
      const tid = window.setTimeout(() => sync3DLabelsRef.current(true), 220);
      labelTimersRef.current.push(tid);
    }
  }, [
    selectedCity.id,
    selectedCity.lat,
    selectedCity.lon,
    resetTick,
    compact,
    viewMode,
    mapMode,
    flyRequest?.seq,
    flyRequest?.zoomDistance,
  ]);

  // Handle Manual Zoom In/Out for 3D OR 2D/OSM
  useEffect(() => {
    if (zoomTrigger.seq === 0) return;
    if (mapMode === 'street') {
      setOsmZoom((z) => Math.max(3, Math.min(13, z + (zoomTrigger.delta < 0 ? 1 : -1))));
      return;
    }
    if (viewMode === '2d' || webglUnavailable) {
      setTwoDZoom((z) => Math.max(1.0, Math.min(9.0, Number((z * (zoomTrigger.delta < 0 ? 1.45 : 0.7)).toFixed(2)))));
      return;
    }
    const cam = cameraRef.current;
    if (!cam) return;
    const baseVec = flyTargetRef.current ?? cam.position;
    const currentDist = baseVec.length() || 2.48;
    const targetDist = Math.max(1.45, Math.min(5.2, currentDist + zoomTrigger.delta));
    const nextPos = _tmpDir.copy(baseVec).normalize().multiplyScalar(targetDist).clone();
    if (isSoftwareGlRef.current) {
      cam.position.copy(nextPos);
      flyTargetRef.current = null;
      controlsRef.current?.update();
      sync3DLabelsRef.current(true);
    } else {
      flyTargetRef.current = nextPos;
    }
    requestRenderRef.current?.();
    const tid = window.setTimeout(() => sync3DLabelsRef.current(true), 120);
    labelTimersRef.current.push(tid);
  }, [zoomTrigger, viewMode, mapMode, webglUnavailable]);

  // Update ZoomTier cleanly for 2D & OSM modes + compute 2D/OSM placed labels
  const twoDPlacedLabels: PlacedScreenLabel[] = useMemo(() => {
    if (viewMode === '3d' && mapMode !== 'street' && !webglUnavailable) return [];

    const w = viewportDims.w || 720;
    const h = viewportDims.h || 520;
    const effectiveZoom = mapMode === 'street' ? Math.pow(2, Math.max(0, osmZoom - 4)) : twoDZoom;
    const tier = getZoomTierFrom2DZoom(effectiveZoom);
    const tierRank: Record<EarthZoomTier, number> = { global: 0, country: 1, state: 2, city: 3 };
    const currentRank = tierRank[tier];

    const cands: Array<GeoScreenLabel & { x: number; y: number }> = [];
    if (mapMode === 'street') {
      const cxPx = lonToOsmPx(osmCenter.lon, osmZoom);
      const cyPx = latToOsmPx(osmCenter.lat, osmZoom);
      for (const lbl of labelCandidates) {
        if (lbl.kind === 'continent' && currentRank >= 2) continue;
        if (tierRank[lbl.tier] > currentRank) continue;
        const px = lonToOsmPx(lbl.lon, osmZoom) - cxPx + w / 2;
        const py = latToOsmPx(lbl.lat, osmZoom) - cyPx + h / 2;
        if (px < 0 || px > w || py < 0 || py > h) continue;
        cands.push({ ...lbl, x: px, y: py });
      }
    } else {
      const [centerX, centerY] = projectEq(twoDCenter.lon, twoDCenter.lat, 1000, 500);
      const scale = Math.min(w / 1000, h / 500) * twoDZoom;
      for (const lbl of labelCandidates) {
        if (lbl.kind === 'continent' && currentRank >= 2) continue;
        if (tierRank[lbl.tier] > currentRank) continue;
        const [gx, gy] = projectEq(lbl.lon, lbl.lat, 1000, 500);
        const px = (gx - centerX) * scale + w / 2;
        const py = (gy - centerY) * scale + h / 2;
        if (px < 0 || px > w || py < 0 || py > h) continue;
        cands.push({ ...lbl, x: px, y: py });
      }
    }
    return declutterScreenLabels(cands, w, h, compact ? 10 : 20);
  }, [
    viewMode,
    mapMode,
    webglUnavailable,
    viewportDims.w,
    viewportDims.h,
    osmZoom,
    osmCenter.lat,
    osmCenter.lon,
    twoDZoom,
    twoDCenter.lat,
    twoDCenter.lon,
    labelCandidates,
    compact,
  ]);

  const activeTier: EarthZoomTier = useMemo(() => {
    if (mapMode === 'street') return getZoomTierFrom2DZoom(Math.pow(2, Math.max(0, osmZoom - 4)));
    if (viewMode === '2d' || webglUnavailable) return getZoomTierFrom2DZoom(twoDZoom);
    return zoomTier;
  }, [mapMode, osmZoom, viewMode, webglUnavailable, twoDZoom, zoomTier]);

  const visiblePlacedLabels =
    viewMode === '3d' && mapMode !== 'street' && !webglUnavailable ? placedLabels : twoDPlacedLabels;

  const nearestStation = useMemo(
    () => findNearestReferenceStation(selectedCity.lat, selectedCity.lon),
    [selectedCity.lat, selectedCity.lon]
  );

  // Build Natural Earth 2D Interactive SVG/Canvas Map View
  const countriesList = useMemo(() => getWorldCountries(), []);
  const twoDPanDragRef = useRef<{ active: boolean; startX: number; startY: number; startLat: number; startLon: number }>({
    active: false,
    startX: 0,
    startY: 0,
    startLat: 0,
    startLon: 0,
  });

  const twoDViewBox = useMemo(() => {
    const z = Math.max(1.0, twoDZoom);
    const vbW = 1000 / z;
    const vbH = 500 / z;
    const [cx, cy] = projectEq(twoDCenter.lon, twoDCenter.lat, 1000, 500);
    const x = Math.max(0, Math.min(1000 - vbW, cx - vbW / 2));
    const y = Math.max(0, Math.min(500 - vbH, cy - vbH / 2));
    return { x, y, w: vbW, h: vbH };
  }, [twoDZoom, twoDCenter.lat, twoDCenter.lon]);

  const twoDFallback = (
    <div
      data-testid="globe-2d-fallback"
      className="relative w-full h-full bg-[#030917] flex flex-col justify-between overflow-hidden rounded-xl select-none cursor-grab active:cursor-grabbing touch-none"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('g.cursor-pointer, polygon.cursor-pointer, button')) return;
        twoDPanDragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          startLat: twoDCenter.lat,
          startLon: twoDCenter.lon,
        };
      }}
      onPointerMove={(e) => {
        if (!twoDPanDragRef.current.active) return;
        const dx = e.clientX - twoDPanDragRef.current.startX;
        const dy = e.clientY - twoDPanDragRef.current.startY;
        const lonDelta = (dx / (viewportDims.w || 720)) * (360 / twoDZoom);
        const latDelta = (dy / (viewportDims.h || 520)) * (180 / twoDZoom);
        setTwoDCenter({
          lon: Math.max(-180, Math.min(180, twoDPanDragRef.current.startLon - lonDelta)),
          lat: Math.max(-80, Math.min(80, twoDPanDragRef.current.startLat + latDelta)),
        });
      }}
      onPointerUp={() => {
        twoDPanDragRef.current.active = false;
      }}
      onPointerCancel={() => {
        twoDPanDragRef.current.active = false;
      }}
      onWheel={(e) => {
        const factor = e.deltaY < 0 ? 1.18 : 0.85;
        setTwoDZoom((z) => Math.max(1.0, Math.min(9.0, Number((z * factor).toFixed(2)))));
      }}
      onDoubleClick={() => {
        setTwoDZoom((z) => Math.min(9.0, Number((z * 1.55).toFixed(2))));
      }}
    >
      <svg
        viewBox={`${twoDViewBox.x.toFixed(1)} ${twoDViewBox.y.toFixed(1)} ${twoDViewBox.w.toFixed(1)} ${twoDViewBox.h.toFixed(1)}`}
        className="w-full h-full select-none"
        role="img"
        aria-label="Interactive Natural Earth 2D global and India air quality projection"
      >
        <defs>
          <radialGradient id="bw2dOcean" cx="50%" cy="50%" r="75%">
            <stop offset="0%" stopColor={mapMode === 'realistic' || mapMode === 'satellite' ? '#0B2F59' : '#061534'} />
            <stop offset="100%" stopColor="#020714" />
          </radialGradient>
        </defs>
        <rect x="0" y="0" width="1000" height="500" fill="url(#bw2dOcean)" />

        {[-120, -60, 0, 60, 120].map((lon) => {
          const [gx] = projectEq(lon, 0, 1000, 500);
          return (
            <line
              key={lon}
              x1={gx}
              y1="0"
              x2={gx}
              y2="500"
              stroke="#1E3A5F"
              strokeOpacity="0.32"
              strokeWidth={0.7 / Math.sqrt(twoDZoom)}
              strokeDasharray="3 3"
            />
          );
        })}
        {[-60, -30, 0, 30, 60].map((lat) => {
          const [, gy] = projectEq(0, lat, 1000, 500);
          return (
            <line
              key={lat}
              x1="0"
              y1={gy}
              x2="1000"
              y2={gy}
              stroke="#1E3A5F"
              strokeOpacity="0.32"
              strokeWidth={0.7 / Math.sqrt(twoDZoom)}
              strokeDasharray="3 3"
            />
          );
        })}

        {countriesList.map((country) => {
          const isIndia = country.id === '356' || country.name === 'India';
          const isIce = country.name === 'Antarctica' || country.name === 'Greenland';
          const dParts: string[] = [];
          for (const ring of country.rings) {
            let prevLon = ring[0][0];
            const cmds = ring.map(([lon, lat], idx) => {
              const [px, py] = projectEq(lon, lat, 1000, 500);
              const cmd = idx === 0 || Math.abs(lon - prevLon) > 180 ? 'M' : 'L';
              prevLon = lon;
              return `${cmd} ${px.toFixed(1)} ${py.toFixed(1)}`;
            });
            dParts.push(cmds.join(' ') + ' Z');
          }
          const fillCol =
            mapMode === 'dark' || mapMode === 'stations'
              ? isIndia
                ? '#133368'
                : '#0F2248'
              : isIce
                ? '#CFE2F3'
                : isIndia
                  ? '#2F6B50'
                  : '#295744';
          return (
            <path
              key={country.id}
              d={dParts.join(' ')}
              fill={fillCol}
              stroke={isIndia ? '#22D3EE' : '#38BDF8'}
              strokeOpacity={isIndia ? 0.85 : 0.38}
              strokeWidth={(isIndia ? 1.1 : 0.55) / Math.sqrt(twoDZoom)}
            />
          );
        })}

        {(showHeatmap || mapMode === 'stations') &&
          markers.map((m) => {
            if (m.aqi === null || m.aqi <= 0 || !Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) {
              return null;
            }
            const [cx, cy] = projectEq(m.city.lon, m.city.lat, 1000, 500);
            const hex = getCpcbStyling(getCpcbCategory(m.aqi)).colorHex;
            return (
              <circle
                key={`heat2d-${m.city.id}`}
                cx={cx}
                cy={cy}
                r={Math.max(5, Math.min(24, m.aqi / 12)) / Math.sqrt(twoDZoom)}
                fill={hex}
                fillOpacity="0.28"
              />
            );
          })}

        {showStations &&
          CPCB_REFERENCE_STATIONS.map((st) => {
            const [sx, sy] = projectEq(st.lon, st.lat, 1000, 500);
            const r = 2.6 / Math.sqrt(twoDZoom);
            return (
              <polygon
                key={`st2d-${st.name}`}
                points={`${sx},${sy - r} ${sx + r},${sy} ${sx},${sy + r} ${sx - r},${sy}`}
                fill="#F59E0B"
                stroke="#030816"
                strokeWidth={0.6 / Math.sqrt(twoDZoom)}
                className="cursor-pointer"
                onClick={(ev) => {
                  ev.stopPropagation();
                  const parent = findParentCityForStation(st.lat, st.lon, st.city);
                  setInspectedStation({
                    name: st.name,
                    agency: st.agency,
                    city: st.city,
                    state: st.state,
                    lat: st.lat,
                    lon: st.lon,
                    parentCity: parent,
                  });
                }}
              />
            );
          })}

        {markers.map((m) => {
          if (!Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) return null;
          const [cx, cy] = projectEq(m.city.lon, m.city.lat, 1000, 500);
          const hex =
            m.aqi !== null && m.aqi > 0
              ? getCpcbStyling(getCpcbCategory(m.aqi)).colorHex
              : '#38BDF8';
          const dotR = (m.isSelected ? 4.8 : 3.2) / Math.sqrt(twoDZoom);
          return (
            <g
              key={m.city.id}
              onClick={(ev) => {
                ev.stopPropagation();
                setInspectedStation(null);
                onSelectCity(m.city);
              }}
              onMouseEnter={() => setHoveredMarker(m)}
              onMouseLeave={() => setHoveredMarker(null)}
              className="cursor-pointer"
            >
              {m.isSelected && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={dotR * 2}
                  fill="none"
                  stroke="#22D3EE"
                  strokeWidth={1.2 / Math.sqrt(twoDZoom)}
                  strokeDasharray="2 1.5"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={dotR}
                fill={m.isSelected ? '#22D3EE' : hex}
                stroke="#030816"
                strokeWidth={0.9 / Math.sqrt(twoDZoom)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );

  // Interactive OpenStreetMap Slippy Street Layer (with clean vector fallback notice if offline/blocked)
  const osmDragRef = useRef<{ active: boolean; startX: number; startY: number; startLat: number; startLon: number }>({
    active: false,
    startX: 0,
    startY: 0,
    startLat: 0,
    startLon: 0,
  });

  const osmStreetLayer = useMemo(() => {
    if (mapMode !== 'street') return null;
    const w = viewportDims.w || 720;
    const h = viewportDims.h || 520;
    const z = osmZoom;
    const maxTiles = Math.pow(2, z);
    const centerPxX = lonToOsmPx(osmCenter.lon, z);
    const centerPxY = latToOsmPx(osmCenter.lat, z);

    const minTx = Math.floor((centerPxX - w / 2) / 256);
    const maxTx = Math.floor((centerPxX + w / 2) / 256);
    const minTy = Math.max(0, Math.floor((centerPxY - h / 2) / 256));
    const maxTy = Math.min(maxTiles - 1, Math.floor((centerPxY + h / 2) / 256));

    const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const wrappedX = ((tx % maxTiles) + maxTiles) % maxTiles;
        tiles.push({
          key: `${z}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${z}/${wrappedX}/${ty}.png`,
          left: Math.round(tx * 256 - centerPxX + w / 2),
          top: Math.round(ty * 256 - centerPxY + h / 2),
        });
      }
    }

    const osmUnavailable = osmTileErrors >= 4 && osmTileLoaded === 0;

    return (
      <div
        data-testid="osm-street-map"
        className="relative w-full h-full bg-[#071124] overflow-hidden rounded-xl select-none cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          osmDragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            startLat: osmCenter.lat,
            startLon: osmCenter.lon,
          };
        }}
        onPointerMove={(e) => {
          if (!osmDragRef.current.active) return;
          const dx = e.clientX - osmDragRef.current.startX;
          const dy = e.clientY - osmDragRef.current.startY;
          const degPerPxLon = 360 / (Math.pow(2, osmZoom) * 256);
          const degPerPxLat = degPerPxLon * Math.cos((osmDragRef.current.startLat * Math.PI) / 180);
          setOsmCenter({
            lon: Math.max(-180, Math.min(180, osmDragRef.current.startLon - dx * degPerPxLon)),
            lat: Math.max(-80, Math.min(80, osmDragRef.current.startLat + dy * degPerPxLat)),
          });
        }}
        onPointerUp={() => {
          osmDragRef.current.active = false;
        }}
        onPointerCancel={() => {
          osmDragRef.current.active = false;
        }}
        onWheel={(e) => {
          setOsmZoom((cur) => Math.max(3, Math.min(13, cur + (e.deltaY < 0 ? 1 : -1))));
        }}
        onDoubleClick={() => setOsmZoom((cur) => Math.min(13, cur + 1))}
      >
        {osmUnavailable ? (
          <div className="w-full h-full relative">
            {twoDFallback}
            <div className="absolute top-14 left-3 bg-[#070E22]/95 border border-amber-500/40 rounded-lg px-2.5 py-1.5 text-[11px] text-amber-200 z-20">
              OpenStreetMap tile stream unavailable offline — showing Natural Earth 50m vector fallback.
            </div>
          </div>
        ) : (
          <>
            {tiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                onLoad={() => setOsmTileLoaded((n) => n + 1)}
                onError={() => setOsmTileErrors((n) => n + 1)}
                style={{
                  position: 'absolute',
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: '256px',
                  height: '256px',
                  filter: 'invert(92%) hue-rotate(180deg) brightness(88%) contrast(94%)',
                }}
                className="pointer-events-none select-none"
              />
            ))}

            {/* City & CPCB Station Pin Overlays in Slippy OSM Space */}
            {markers.map((m) => {
              if (!Number.isFinite(m.city.lat) || !Number.isFinite(m.city.lon)) return null;
              const px = lonToOsmPx(m.city.lon, z) - centerPxX + w / 2;
              const py = latToOsmPx(m.city.lat, z) - centerPxY + h / 2;
              if (px < -20 || px > w + 20 || py < -20 || py > h + 20) return null;
              const hex =
                m.aqi !== null && m.aqi > 0
                  ? getCpcbStyling(getCpcbCategory(m.aqi)).colorHex
                  : '#38BDF8';
              return (
                <button
                  key={`osm-pin-${m.city.id}`}
                  type="button"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setInspectedStation(null);
                    onSelectCity(m.city);
                  }}
                  style={{ left: `${px}px`, top: `${py}px`, backgroundColor: m.isSelected ? '#22D3EE' : hex }}
                  aria-label={`Select ${m.city.name}`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#030712] shadow-md transition-transform hover:scale-125 ${
                    m.isSelected ? 'w-4 h-4 ring-2 ring-cyan-300' : 'w-3 h-3'
                  }`}
                />
              );
            })}

            {showStations &&
              CPCB_REFERENCE_STATIONS.map((st) => {
                const px = lonToOsmPx(st.lon, z) - centerPxX + w / 2;
                const py = latToOsmPx(st.lat, z) - centerPxY + h / 2;
                if (px < -16 || px > w + 16 || py < -16 || py > h + 16) return null;
                return (
                  <button
                    key={`osm-st-${st.name}`}
                    type="button"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      const parent = findParentCityForStation(st.lat, st.lon, st.city);
                      setInspectedStation({
                        name: st.name,
                        agency: st.agency,
                        city: st.city,
                        state: st.state,
                        lat: st.lat,
                        lon: st.lon,
                        parentCity: parent,
                      });
                    }}
                    style={{ left: `${px}px`, top: `${py}px` }}
                    title={`${st.name} (${st.agency})`}
                    aria-label={`Inspect ${st.name}`}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-amber-400 border border-[#030712] hover:scale-125"
                  />
                );
              })}

            <div className="pointer-events-none absolute bottom-10 right-3 bg-[#070E22]/90 border border-slate-700 rounded px-2 py-0.5 text-[10px] font-mono text-slate-300 z-20">
              {EARTH_ATTRIBUTIONS.osmStreet}
            </div>
          </>
        )}
      </div>
    );
  }, [
    mapMode,
    viewportDims.w,
    viewportDims.h,
    osmZoom,
    osmCenter.lat,
    osmCenter.lon,
    osmTileErrors,
    osmTileLoaded,
    markers,
    showStations,
    onSelectCity,
    twoDFallback,
  ]);

  const handleLabelClick = (lbl: PlacedScreenLabel) => {
    if (lbl.stationMeta) {
      const parent = findParentCityForStation(
        lbl.stationMeta.lat,
        lbl.stationMeta.lon,
        lbl.stationMeta.city
      );
      setInspectedStation({
        ...lbl.stationMeta,
        parentCity: parent,
      });
    } else {
      setInspectedStation(null);
    }

    if (lbl.cityTarget) {
      const isAlreadySelected = lbl.cityTarget.id === selectedCity.id;
      if (!isAlreadySelected) {
        onSelectCity(lbl.cityTarget);
      }
      if (mapMode === 'street') {
        setOsmCenter({ lat: lbl.lat, lon: lbl.lon });
        setOsmZoom((cur) =>
          isAlreadySelected
            ? Math.min(13, cur + 2)
            : lbl.kind === 'station' || lbl.kind === 'locality'
              ? 11
              : lbl.kind === 'city'
                ? 9
                : 6
        );
      } else if (viewMode === '2d' || webglUnavailable) {
        setTwoDCenter({ lat: lbl.lat, lon: lbl.lon });
        setTwoDZoom((cur) =>
          isAlreadySelected
            ? Math.min(9.0, Number((cur * 1.45).toFixed(2)))
            : lbl.kind === 'station' || lbl.kind === 'locality'
              ? 6.5
              : lbl.kind === 'state'
                ? 4.5
                : 2.6
        );
      } else if (cameraRef.current) {
        const curDist =
          (flyTargetRef.current ? flyTargetRef.current.length() : cameraRef.current.position.length()) || 2.48;
        const targetDist = isAlreadySelected
          ? Math.max(1.52, curDist * 0.72)
          : (lbl.zoomTargetDistance ?? 2.1);
        flyTargetRef.current = latLonToVector3(lbl.lat, lbl.lon, targetDist);
        requestRenderRef.current?.();
      }
    }
  };

  const activeHeightClass = isFullscreen
    ? 'flex-1 min-h-[440px]'
    : compact
      ? 'h-[310px] sm:h-[360px]'
      : 'h-[470px] sm:h-[600px]';

  const zoomTierLabel: Record<EarthZoomTier, string> = {
    global: 'Global View · Continents & Countries',
    country: 'Country View · States & Major Cities',
    state: 'State View · Districts, Towns & Stations',
    city: 'City View · Localities, Stations & Coords',
  };

  const mapModeOptions: Array<{ id: EarthMapMode; label: string }> = [
    { id: 'realistic', label: 'Realistic Earth' },
    { id: 'satellite', label: 'Satellite Composite' },
    { id: 'dark', label: 'Dark Geo' },
    { id: 'street', label: 'Street (OSM)' },
    { id: 'stations', label: 'AQI Stations' },
  ];

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#030712] p-3 sm:p-5 flex flex-col gap-3'
          : 'space-y-3'
      }
      data-testid="earth-globe-wrapper"
    >
      {/* Top Control Deck (Solid background — ZERO backdrop-blur near WebGL) */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#070E22] border border-cyan-500/20 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* 3D / 2D Switch */}
          <div className="inline-flex rounded-lg bg-[#040814] border border-slate-700 p-0.5">
            <button
              type="button"
              disabled={webglUnavailable}
              onClick={() => {
                if (mapMode === 'street') setMapMode('realistic');
                setViewMode('3d');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                viewMode === '3d' && mapMode !== 'street' && !webglUnavailable
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white disabled:opacity-40'
              }`}
            >
              <Globe2 className="w-3.5 h-3.5" />
              3D Globe
            </button>
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                viewMode === '2d' || mapMode === 'street' || webglUnavailable
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              2D Map
            </button>
          </div>

          {/* Map Visualization Mode Selector */}
          <div className="flex flex-wrap items-center gap-1 bg-[#040814] border border-slate-700 rounded-lg p-0.5">
            {mapModeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMapMode(opt.id);
                  if (opt.id === 'street') {
                    setOsmTileErrors(0);
                    setOsmTileLoaded(0);
                  }
                }}
                aria-pressed={mapMode === opt.id}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                  mapMode === opt.id
                    ? 'bg-sky-500/25 text-cyan-200 border border-cyan-400/50'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {opt.id === 'satellite' && <Satellite className="w-3 h-3" />}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          {mapMode !== 'street' && (
            <>
              <button
                type="button"
                onClick={() => setDayNight((d) => !d)}
                aria-pressed={dayNight}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  dayNight
                    ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                    : 'bg-[#0B132B] border-slate-700 text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                {dayNight ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{isHi ? 'दिन/रात' : 'Day/Night'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowHeatmap((h) => !h)}
                aria-pressed={showHeatmap}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                  showHeatmap
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#0B132B] border-slate-700 text-slate-300 hover:border-cyan-500/40'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>{isHi ? 'हीटमैप' : 'Heatmap'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowStations((s) => !s)}
            aria-pressed={showStations}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
              showStations
                ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
                : 'bg-[#0B132B] border-slate-700 text-slate-300 hover:border-cyan-500/40'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Stations</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {viewMode === '3d' && mapMode !== 'street' && !webglUnavailable && (
            <button
              type="button"
              onClick={() => setAutoRotate((a) => !a)}
              aria-label={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-xs font-semibold text-slate-300 hover:text-white"
            >
              {autoRotate ? <Pause className="w-3.5 h-3.5 text-cyan-400" /> : <Play className="w-3.5 h-3.5 text-cyan-400" />}
              <span className="hidden sm:inline">{autoRotate ? 'Spin On' : 'Paused'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setZoomTrigger((z) => ({ delta: -0.42, seq: z.seq + 1 }))}
            aria-label="Zoom in globe"
            className="p-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-slate-300 hover:text-white"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoomTrigger((z) => ({ delta: 0.42, seq: z.seq + 1 }))}
            aria-label="Zoom out globe"
            className="p-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-slate-300 hover:text-white"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setTwoDZoom(compact ? 1.0 : 2.1);
              setTwoDCenter({ lat: selectedCity.lat, lon: selectedCity.lon });
              setOsmZoom(7);
              setOsmCenter({ lat: selectedCity.lat, lon: selectedCity.lon });
              setResetTick((t) => t + 1);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-xs font-semibold text-cyan-300 hover:border-cyan-500/40"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{isHi ? 'शहर फोकस' : 'Focus City'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setInspectedStation(null);
              setTwoDZoom(1.0);
              setTwoDCenter({ lat: 20, lon: 40 });
              setOsmZoom(3);
              setOsmCenter({ lat: 20, lon: 40 });
              if (cameraRef.current) {
                const globalOverviewVec = latLonToVector3(20, 45, 3.35);
                if (isSoftwareGlRef.current) {
                  cameraRef.current.position.copy(globalOverviewVec);
                  flyTargetRef.current = null;
                  controlsRef.current?.update();
                  sync3DLabelsRef.current(true);
                } else {
                  flyTargetRef.current = globalOverviewVec;
                }
                requestRenderRef.current?.();
              }
            }}
            aria-label="Reset globe to global overview"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-xs font-semibold text-slate-200 hover:border-cyan-500/40"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>{isHi ? 'ग्लोब रीसेट' : 'Reset Globe'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            aria-label={isFullscreen ? 'Exit fullscreen globe' : 'Expand fullscreen globe'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#0B132B] text-xs font-semibold text-slate-200 hover:border-cyan-400/50"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-cyan-400" /> : <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />}
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
          </button>
          {onExpandFull && !isFullscreen && (
            <button
              type="button"
              onClick={onExpandFull}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{isHi ? 'पूर्ण 3D एक्सप्लोरर' : 'Full 3D Command'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Viewport Container (NO backdrop-blur on HUD overlays inside this box) */}
      <div
        ref={viewportBoxRef}
        className={`relative w-full ${activeHeightClass} rounded-2xl border border-cyan-500/20 bg-[#030712] overflow-hidden`}
      >
        {mapMode === 'street' ? (
          osmStreetLayer
        ) : viewMode === '2d' || webglUnavailable ? (
          twoDFallback
        ) : (
          <WebGLErrorBoundary
            fallback={twoDFallback}
            onErrorDetected={() => {
              setWebglUnavailable(true);
              setViewMode('2d');
            }}
          >
            <div ref={containerRef} className="w-full h-full" data-testid="threejs-globe-canvas-host" />
          </WebGLErrorBoundary>
        )}

        {/* Intelligent Collision-Avoided Geographic Labels Overlay */}
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden z-10"
          data-testid="globe-intelligent-labels"
        >
          {visiblePlacedLabels.map((lbl) => (
            <button
              key={lbl.id}
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                handleLabelClick(lbl);
              }}
              style={{
                left: `${lbl.x.toFixed(1)}px`,
                top: `${lbl.y.toFixed(1)}px`,
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 px-2 py-0.5 rounded-md border text-[10px] font-mono leading-tight transition-transform hover:scale-105 whitespace-nowrap ${
                lbl.kind === 'continent'
                  ? 'bg-[#040B1C]/80 border-cyan-500/30 text-cyan-200 tracking-widest uppercase font-bold'
                  : lbl.kind === 'country'
                    ? 'bg-[#070E22]/90 border-sky-400/35 text-slate-100 font-semibold'
                    : lbl.kind === 'state'
                      ? 'bg-[#0B1736]/90 border-violet-400/40 text-violet-200 font-semibold'
                      : lbl.kind === 'station'
                        ? 'bg-[#1F1505]/90 border-amber-400/50 text-amber-200'
                        : lbl.cityTarget?.id === selectedCity.id
                          ? 'bg-cyan-500 text-slate-950 border-cyan-300 font-bold'
                          : 'bg-[#070E22]/95 border-slate-700 text-slate-200 hover:border-cyan-400'
              }`}
            >
              <span>{lbl.text}</span>
              {lbl.subtext && (
                <span
                  className={`ml-1.5 text-[9px] ${
                    lbl.cityTarget?.id === selectedCity.id ? 'text-slate-900 font-bold' : 'text-cyan-300'
                  }`}
                >
                  {lbl.subtext}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Top-Left Active Target HUD + Top-Right Zoom Tier / Hover Readout (Solid #070E22/95) */}
        <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-start justify-between gap-2 z-20">
          <div className="pointer-events-auto bg-[#070E22]/95 border border-cyan-500/25 rounded-xl px-3.5 py-2 text-xs max-w-sm">
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="font-bold text-white truncate">
                {selectedCity.name}, {selectedCity.state}
              </span>
              {activeSnapshot && <ProvenanceBadge provenance={activeSnapshot.provenance} />}
            </div>
            <p className="text-[11px] font-mono text-slate-400 mt-1 tabular-nums">
              {formatCoordPair(selectedCity.lat, selectedCity.lon)} ·{' '}
              {nearestStation.distanceKm > 450 ||
              nearestStation.stationCoverageLabel === 'Global CAMS Atmospheric Model Grid'
                ? 'Global CAMS Atmospheric Grid'
                : `Ref CAAQMS: ${nearestStation.name} (${nearestStation.distanceKm} km)`}
            </p>
            {mapMode === 'satellite' && (
              <p className="text-[10px] font-mono text-amber-300 mt-1">
                Orbital Terrain Composite · Live satellite imagery tile API not configured
              </p>
            )}
          </div>

          <div className="flex flex-col items-end gap-2">
            <div
              data-testid="globe-zoom-tier-badge"
              className="bg-[#070E22]/95 border border-cyan-500/30 rounded-lg px-2.5 py-1 text-[10px] font-mono text-cyan-300"
            >
              {zoomTierLabel[activeTier]}
            </div>

            {hoveredMarker && (
              <div className="bg-[#070E22]/95 border border-violet-500/40 rounded-xl px-3 py-2 text-xs max-w-xs">
                <p className="font-bold text-white">
                  {hoveredMarker.city.name} · {hoveredMarker.country}
                </p>
                <p className="font-mono text-[11px] text-cyan-300 tabular-nums">
                  {hoveredMarker.aqi !== null
                    ? `Model AQI ${hoveredMarker.aqi} (${getCpcbCategory(hoveredMarker.aqi)}) · PM2.5 ${hoveredMarker.pm25 ?? '—'} · PM10 ${hoveredMarker.pm10 ?? '—'} µg/m³`
                    : hoveredMarker.provenance === 'UNAVAILABLE'
                      ? 'CPCB Reference Station · Live feed UNAVAILABLE'
                      : 'Click marker to load atmospheric telemetry'}
                </p>
              </div>
            )}

            {inspectedStation && (
              <div className="pointer-events-auto bg-[#070E22]/95 border border-amber-400/50 rounded-xl p-3 text-xs max-w-xs space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-amber-300">
                      {inspectedStation.agency} CAAQMS Reference
                    </span>
                    <h4 className="font-bold text-white leading-tight">{inspectedStation.name}</h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedStation(null)}
                    aria-label="Close station card"
                    className="text-slate-400 hover:text-white p-0.5"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[11px] text-slate-300">
                  {inspectedStation.city}, {inspectedStation.state} ({formatCoordPair(inspectedStation.lat, inspectedStation.lon)})
                </p>
                <p className="text-[10px] font-mono text-amber-200">
                  Live station stream: UNAVAILABLE (CPCB_API_KEY not configured)
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onSelectCity(inspectedStation.parentCity);
                    setInspectedStation(null);
                  }}
                  className="w-full py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-bold text-[11px] hover:bg-cyan-400"
                >
                  Load {inspectedStation.parentCity.name} CAMS Model Grid →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Legend & Provenance Strip */}
        <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 z-20">
          <div className="bg-[#070E22]/95 border border-slate-700/80 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center gap-3 text-[10px] font-mono text-slate-300">
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#10B981]" /> 0–100 Good</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#F59E0B]" /> 101–200 Mod</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#FB923C]" /> 201–300 Poor</span>
            <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#F87171]" /> 301+ V.Poor/Sev</span>
            {showStations && (
              <span className="inline-flex items-center gap-1 text-amber-300">
                <span className="w-2 h-2 rotate-45 bg-amber-400 inline-block" /> CPCB Ref Station
              </span>
            )}
            {webglUnavailable && <span className="text-amber-300">· Auto 2D Fallback (No WebGL)</span>}
          </div>

          <div className="hidden sm:block bg-[#070E22]/95 border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono text-slate-400">
            {EARTH_ATTRIBUTIONS.naturalEarth} · Double-click to zoom
          </div>
        </div>
      </div>
    </div>
  );
}
