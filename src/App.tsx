import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Compass,
  Cpu,
  FileText,
  Globe2,
  Home,
  LayoutDashboard,
  Leaf,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  Menu,
  RefreshCw,
  Route,
  Search,
  Shield,
  Sparkles,
  Wind,
  X,
} from 'lucide-react';
import { DailyBriefModal } from './components/DailyBriefModal';
import { OnboardingModal } from './components/OnboardingModal';
import { ProvenanceBadge } from './components/ProvenanceBadge';
import {
  ALL_WORLD_CITIES,
  filterIndianLocations,
  INDIAN_CITIES,
  SHORTCUT_CITIES,
} from './data/indianCities';
import { SCREEN_LABELS, t } from './i18n/translations';
import { AiAirGuardian } from './screens/AiAirGuardian';
import { EcoLifestylePlanner } from './screens/EcoLifestylePlanner';
import { FamilyProtection } from './screens/FamilyProtection';
import { GlobalEarthScreen } from './screens/GlobalEarthScreen';
import { HomeDashboard } from './screens/HomeDashboard';
import { ImpactDashboard } from './screens/ImpactDashboard';
import { IndoorAirIntelligence } from './screens/IndoorAirIntelligence';
import {
  createUniformAgentStatuses,
  MultiAgentControlCenter,
  PRESET_REQUESTS,
} from './screens/MultiAgentControlCenter';
import { SmartRoutePlanner } from './screens/SmartRoutePlanner';
import { SummitOverview } from './screens/SummitOverview';
import type {
  CityAirSnapshot,
  CityProfile,
  EcoMission,
  GlobalRankingsResponse,
  GpsStatus,
  GuardianAlertNotification,
  GuardianMessage,
  HouseholdProfile,
  LanguageCode,
  MultiAgentWorkflowState,
  OrchestrationResult,
  ScreenId,
} from './types/airQuality';
import { evaluateSmartAlerts, mergeAlertHistory } from './utils/alerts';
import { fetchJsonSafe } from './utils/apiClient';

const NAV_ITEMS: Array<{
  id: ScreenId;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'globe', icon: Globe2 },
  { id: 'guardian', icon: Bot },
  { id: 'routes', icon: Route },
  { id: 'indoor', icon: Home },
  { id: 'family', icon: Shield },
  { id: 'eco', icon: Leaf },
  { id: 'agents', icon: Cpu },
  { id: 'impact', icon: Activity },
  { id: 'summit', icon: Sparkles },
];

const INITIAL_MISSIONS: EcoMission[] = [
  {
    id: 'm-metro',
    title: 'Take Metro / Electric Transit instead of Solo Cab',
    category: 'commute',
    description: 'Replace one 18 km urban car commute with rail or shared EV transit.',
    estimatedCo2SavedKg: 2.6,
    estimatedPm25AvoidedMg: 15.4,
    impactRationale: 'Est. 148 g/km petrol car vs 28 g/km metro passenger intensity.',
    completed: true,
  },
  {
    id: 'm-exhaust',
    title: 'Use Kitchen Chimney & Lid Cooking to Cut Indoor PM2.5',
    category: 'household',
    description: 'Run mechanical exhaust 10 minutes past cooking completion.',
    estimatedCo2SavedKg: 0.4,
    estimatedPm25AvoidedMg: 9.2,
    impactRationale: 'Reduces indoor peak particulate accumulation during meal prep.',
    completed: false,
  },
  {
    id: 'm-ac',
    title: 'Set AC to 25°C Eco Mode & Enable Air Recirculation',
    category: 'energy',
    description: 'Lower peak grid draw while keeping indoor particulate infiltration minimal.',
    estimatedCo2SavedKg: 1.4,
    estimatedPm25AvoidedMg: 3.8,
    impactRationale: 'Est. ~1.8 kWh cooling load reduction across afternoon hours.',
    completed: false,
  },
  {
    id: 'm-carpool',
    title: 'Consolidate Evening Errands into One Walk / EV Loop',
    category: 'commute',
    description: 'Eliminate cold-start short vehicle trips during evening inversion.',
    estimatedCo2SavedKg: 1.2,
    estimatedPm25AvoidedMg: 8.1,
    impactRationale: 'Cold-start engines emit disproportionately high NO₂ and hydrocarbons.',
    completed: false,
  },
  {
    id: 'm-report',
    title: 'Share Daily AQI Safe-Window Alert with Family Group',
    category: 'advocacy',
    description: 'Coordinate outdoor walks and school commutes around lowest-AQI hours.',
    estimatedCo2SavedKg: 0.2,
    estimatedPm25AvoidedMg: 4.5,
    impactRationale: 'Reduces household peak-hour exposure through schedule alignment.',
    completed: false,
  },
];

function getInitialLanguage(): LanguageCode {
  try {
    const saved = window.localStorage.getItem('bw_lang_v1');
    return saved === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

function getInitialOnboardingOpen(): boolean {
  try {
    return window.localStorage.getItem('bw_onboarded_v1') !== '1';
  } catch {
    return false;
  }
}

const DEFAULT_HOUSEHOLD_PROFILE: HouseholdProfile = {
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

interface SummitTourStepConfig {
  step: number;
  titleEn: string;
  titleHi: string;
  noteEn: string;
  noteHi: string;
  screen: ScreenId;
  cityId?: string;
}

const SUMMIT_TOUR_STEPS: SummitTourStepConfig[] = [
  {
    step: 1,
    titleEn: 'Product Introduction',
    titleHi: 'उत्पाद परिचय',
    noteEn: 'BreatheWise AI transforms raw pollutants and forecasts into household-personalized decisions.',
    noteHi: 'BreatheWise AI कच्चे प्रदूषण डेटा को पारिवारिक सुरक्षा और दैनिक निर्णयों में बदलता है।',
    screen: 'summit',
  },
  {
    step: 2,
    titleEn: 'Air Pollution Problem',
    titleHi: 'वायु प्रदूषण चुनौती',
    noteEn: 'Metro monitors leave Tier-2 cities blind while static AQI numbers lack exposure guidance.',
    noteHi: 'महानगरों के बाहर स्टेशन सीमित हैं और साधारण AQI संख्याएं क्रियात्मक मार्गदर्शन नहीं देतीं।',
    screen: 'summit',
  },
  {
    step: 3,
    titleEn: 'Provenance & AI Innovation',
    titleHi: 'डेटा पारदर्शिता और AI नवाचार',
    noteEn: 'Hybrid CPCB NAQI math separates CAMS Model forecasts, Demo fixtures, and Official CPCB feeds.',
    noteHi: 'हाइब्रिड CPCB गणित और पारदर्शी स्रोत लेबलिंग बिना किसी नकली रीडिंग के सटीक विश्लेषण देते हैं।',
    screen: 'summit',
  },
  {
    step: 4,
    titleEn: 'System Architecture',
    titleHi: 'सिस्टम आर्किटेक्चर',
    noteEn: 'Three-tier React + Three.js WebGL HUD, Express CPCB proxy, and server-side Gemini orchestrator.',
    noteHi: 'तीन-स्तरीय आर्किटेक्चर में API कुंजियां सर्वर पर सुरक्षित रहती हैं और आंशिक परिणाम संरक्षित रहते हैं।',
    screen: 'summit',
  },
  {
    step: 5,
    titleEn: '3D Global Earth Demo',
    titleHi: '3D ग्लोबल अर्थ डेमो',
    noteEn: 'Explore Three.js globe rotation, heatmap pins, Day/Night mode, Stations, and Country → State drill-down.',
    noteHi: '3D ग्लोब, हीटमैप, दिन/रात मोड, स्टेशन और देश → राज्य ड्रिल-डाउन का अनुभव करें।',
    screen: 'globe',
    cityId: 'delhi',
  },
  {
    step: 6,
    titleEn: 'Tier-2 City Selection (Auraiya, UP)',
    titleHi: 'टियर-2 शहर चयन (औरैया, यूपी)',
    noteEn: 'Instant city switching clears stale telemetry and discloses nearest CAAQMS distance honestly.',
    noteHi: 'नया शहर चुनते ही पुराना डेटा तुरंत हटता है और निकटतम स्टेशन दूरी स्पष्ट दिखाई जाती है।',
    screen: 'dashboard',
    cityId: 'auraiya',
  },
  {
    step: 7,
    titleEn: '24h / 3-Day / 7-Day AI Forecast',
    titleHi: '24 घंटे / 3-दिन / 7-दिन पूर्वानुमान',
    noteEn: 'Inspect hourly dispersion, observed-vs-forecast trend windows, and uncertainty spread on Delhi.',
    noteHi: 'दिल्ली के प्रति-घंटे फैलाव, ऐतिहासिक बनाम पूर्वानुमान चार्ट और मौसम सहसंबंध की जांच करें।',
    screen: 'dashboard',
    cityId: 'delhi',
  },
  {
    step: 8,
    titleEn: 'Clean-Air Route Comparison',
    titleHi: 'स्वच्छ-वायु मार्ग तुलना',
    noteEn: 'Compare Metro Rail, EV Cab, and Arterial traffic exposure by estimated inhaled µg PM2.5.',
    noteHi: 'मेट्रो, EV कैब और मुख्य सड़क मार्गों में अनुमानित PM2.5 श्वसन खुराक की तुलना करें।',
    screen: 'routes',
  },
  {
    step: 9,
    titleEn: 'Configurable Guardian Alerts',
    titleHi: 'कस्टम गार्जियन अलर्ट',
    noteEn: 'Tune AQI, PM2.5, PM10, NO₂ & O₃ triggers with sensitive-cohort tightening and 30m deduplication.',
    noteHi: 'AQI और प्रमुख प्रदूषकों की सीमा तय करें, अलर्ट इतिहास और ग्राउंडेड Gemini चैट देखें।',
    screen: 'guardian',
  },
  {
    step: 10,
    titleEn: '5 Specialized AI Agents',
    titleHi: '5 विशेषज्ञ AI एजेंट',
    noteEn: 'Inspect deterministic tools + Gemini synthesis, API quota telemetry, and fault recovery.',
    noteHi: '5 विशेषज्ञ एजेंट, कोटा मॉनिटर और 429/ऑफ़लाइन त्रुटि पुनर्प्राप्ति का परीक्षण करें।',
    screen: 'agents',
  },
  {
    step: 11,
    titleEn: 'Global Rankings & Impact Reports',
    titleHi: 'ग्लोबल रैंकिंग और प्रभाव रिपोर्ट',
    noteEn: 'Compare global hubs side-by-side and export verified telemetry datasets as CSV or print PDF.',
    noteHi: 'शहरों की तुलना करें और सत्यापित डेटासेट को CSV या प्रिंट-रेडी PDF में निर्यात करें।',
    screen: 'impact',
  },
  {
    step: 12,
    titleEn: 'About & Data Ethics Charter',
    titleHi: 'डेटा नैतिकता और परिचय',
    noteEn: 'Non-diagnostic safety framing, zero secret exposure, and strict live-vs-demo provenance.',
    noteHi: 'गैर-नैदानिक स्वास्थ्य सीमा, सर्वर-साइड सुरक्षा और सख्त डेटा प्रामाणिकता नीति।',
    screen: 'summit',
  },
];

function getInitialHousehold(): HouseholdProfile {
  try {
    const raw = window.localStorage.getItem('bw_household_v1');
    if (!raw) return DEFAULT_HOUSEHOLD_PROFILE;
    return { ...DEFAULT_HOUSEHOLD_PROFILE, ...(JSON.parse(raw) as Partial<HouseholdProfile>) };
  } catch {
    return DEFAULT_HOUSEHOLD_PROFILE;
  }
}

function getInitialAgentHistory(): OrchestrationResult[] {
  try {
    const raw = window.localStorage.getItem('bw_agent_history_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrchestrationResult[]).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function getInitialAlertHistory(): GuardianAlertNotification[] {
  try {
    const raw = window.localStorage.getItem('bw_alert_history_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GuardianAlertNotification[]).slice(0, 40) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [selectedCity, setSelectedCity] = useState<CityProfile>(INDIAN_CITIES[0]);
  const [dataMode, setDataMode] = useState<'live' | 'demo'>('live');
  const [snapshot, setSnapshot] = useState<CityAirSnapshot | null>(null);
  const [loadingAir, setLoadingAir] = useState(true);
  const [geminiConfigured, setGeminiConfigured] = useState(true);

  // Global Rankings & Network Online State
  const [globalRankings, setGlobalRankings] = useState<GlobalRankingsResponse | null>(null);
  const [rankingsLoading, setRankingsLoading] = useState(false);
  const [rankingsError, setRankingsError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [summitTourStep, setSummitTourStep] = useState<number | null>(null);

  // Alert Notification History & Duplicate Suppression State
  const [alertHistory, setAlertHistory] = useState<GuardianAlertNotification[]>(getInitialAlertHistory);
  const [suppressedAlertCount, setSuppressedAlertCount] = useState(0);
  const alertHistoryRef = useRef<GuardianAlertNotification[]>(alertHistory);
  alertHistoryRef.current = alertHistory;

  // Language, Onboarding, Daily Brief, and Privacy modals
  const [language, setLanguage] = useState<LanguageCode>(getInitialLanguage);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(getInitialOnboardingOpen);
  const [dailyBriefOpen, setDailyBriefOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // City search & GPS dropdown state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<CityProfile[]>(ALL_WORLD_CITIES.slice(0, 22));
  const [searchSource, setSearchSource] = useState<'LIVE DATA' | 'LOCAL REGISTRY'>('LOCAL REGISTRY');
  const [searchProvider, setSearchProvider] = useState<string>('India + Global Registry');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchUnsupportedMsg, setSearchUnsupportedMsg] = useState<string | null>(null);
  const [searchingCities, setSearchingCities] = useState(false);
  const [searchRetryNonce, setSearchRetryNonce] = useState(0);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('idle');
  const [gpsFeedback, setGpsFeedback] = useState<string | null>(null);

  // Request cancellation & monotonic sequencing guards
  const airAbortRef = useRef<AbortController | null>(null);
  const airSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const gpsReqSeqRef = useRef(0);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  // Mobile "All Screens" drawer
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-screen shared state
  const [guardianMessages, setGuardianMessages] = useState<GuardianMessage[]>([]);
  const [household, setHousehold] = useState<HouseholdProfile>(getInitialHousehold);
  const [missions, setMissions] = useState<EcoMission[]>(INITIAL_MISSIONS);
  const [agentWorkflowState, setAgentWorkflowState] = useState<MultiAgentWorkflowState>(() => ({
    userRequest: PRESET_REQUESTS[0],
    result: null,
    executionHistory: getInitialAgentHistory(),
    agentTaskStatuses: createUniformAgentStatuses('pending'),
    synthesisStatus: 'pending',
    pendingSynthesis: null,
    errorMsg: null,
    quotaInfo: null,
    rateLimitTelemetry: null,
    singleAgentResult: null,
  }));

  useEffect(() => {
    try {
      window.localStorage.setItem('bw_household_v1', JSON.stringify(household));
    } catch {
      // ignore storage quota errors
    }
  }, [household]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'bw_agent_history_v1',
        JSON.stringify(agentWorkflowState.executionHistory.slice(0, 8))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [agentWorkflowState.executionHistory]);

  useEffect(() => {
    try {
      window.localStorage.setItem('bw_alert_history_v1', JSON.stringify(alertHistory.slice(0, 40)));
    } catch {
      // ignore storage quota errors
    }
  }, [alertHistory]);

  const handleChangeLanguage = useCallback((nextLang: LanguageCode) => {
    setLanguage(nextLang);
    try {
      window.localStorage.setItem('bw_lang_v1', nextLang);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleCloseOnboarding = useCallback(() => {
    setOnboardingOpen(false);
    try {
      window.localStorage.setItem('bw_onboarded_v1', '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileMenuOpen(false);
        setPrivacyOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [searchOpen]);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const loadHealth = useCallback(async () => {
    const res = await fetchJsonSafe<{ geminiConfigured?: boolean }>('/api/health', { timeoutMs: 8000 });
    if (res.ok && res.data) {
      setGeminiConfigured(Boolean(res.data.geminiConfigured));
    }
  }, []);

  const loadGlobalRankings = useCallback(async (forceRefresh = false) => {
    setRankingsLoading(true);
    setRankingsError(null);
    const url = `/api/global/rankings${forceRefresh ? '?refresh=1' : ''}`;
    const res = await fetchJsonSafe<GlobalRankingsResponse>(url, { timeoutMs: 18_000 });
    if (res.ok && res.data) {
      setGlobalRankings(res.data);
      setRankingsError(null);
    } else {
      setRankingsError(res.error || 'Failed to load regional & global AQI rankings.');
    }
    setRankingsLoading(false);
  }, []);

  const loadCityAir = useCallback(async (city: CityProfile, mode: 'live' | 'demo') => {
    airAbortRef.current?.abort();
    const controller = new AbortController();
    airAbortRef.current = controller;
    const reqSeq = ++airSeqRef.current;

    setLoadingAir(true);
    // Guarantee previous city telemetry is immediately cleared when city switches
    setSnapshot((prev) => (prev && prev.city.id === city.id ? prev : null));

    const nowIso = new Date().toISOString();
    const params = new URLSearchParams({
      cityId: city.id,
      mode,
      name: city.name,
      district: city.district ?? '',
      state: city.state,
      country: city.country,
      lat: String(city.lat),
      lon: String(city.lon),
    });

    const res = await fetchJsonSafe<CityAirSnapshot>(`/api/air-quality?${params.toString()}`, {
      timeoutMs: 15_000,
      signal: controller.signal,
    });

    // Discard outdated / aborted responses when user rapidly switched cities
    if (controller.signal.aborted || res.isAborted || reqSeq !== airSeqRef.current) {
      return;
    }

    if (res.ok && res.data) {
      setSnapshot(res.data);
      setLoadingAir(false);
      return;
    }

    const msg = res.error || 'Connection failed';
    setSnapshot({
      city,
      aqi: 0,
      category: 'Satisfactory',
      dominantPollutant: 'N/A',
      healthImpact: 'Unable to retrieve validated telemetry from BreatheWise backend.',
      provenance: 'UNAVAILABLE',
      measurementType: 'Unavailable',
      cpcbStationStatus: 'UNAVAILABLE',
      sourceName: 'Backend / Feed Unreachable',
      sourceDetails: msg,
      officialCpcbConnected: false,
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
        calculationProvenance: `Calculation withheld: ${msg}`,
        primaryPollutantRationale: 'Unavailable',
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
        dispersionNote: 'Unavailable',
        provenance: 'UNAVAILABLE',
      },
      hourlyTrend: [],
      dailyForecast: [],
      recommendations: [],
      errorMessage: msg,
    });
    setLoadingAir(false);
  }, []);

  useEffect(() => {
    loadHealth();
    loadGlobalRankings(false);
  }, [loadHealth, loadGlobalRankings]);

  useEffect(() => {
    loadCityAir(selectedCity, dataMode);
    return () => {
      airAbortRef.current?.abort();
    };
  }, [selectedCity, dataMode, loadCityAir]);

  // Evaluate Guardian thresholds & merge persistent alert history with 30m duplicate suppression
  useEffect(() => {
    const activeForCity = snapshot && snapshot.city.id === selectedCity.id ? snapshot : null;
    if (!activeForCity || activeForCity.provenance === 'UNAVAILABLE') return;

    const evaluation = evaluateSmartAlerts(activeForCity, household, language);
    const { nextHistory, addedCount, suppressedCount } = mergeAlertHistory(
      alertHistoryRef.current,
      activeForCity,
      evaluation
    );
    if (addedCount > 0) {
      alertHistoryRef.current = nextHistory;
      setAlertHistory(nextHistory);
    }
    if (suppressedCount > 0) {
      setSuppressedAlertCount((prev) => prev + suppressedCount);
    }
  }, [snapshot, selectedCity.id, household, language]);

  // Debounced India + Global location autocomplete search (English, variants & Hindi)
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      searchAbortRef.current?.abort();
      setSearchingCities(false);
      setSearchResults(ALL_WORLD_CITIES.slice(0, 22));
      setSearchSource('LOCAL REGISTRY');
      setSearchProvider('India + Global Registry');
      setSearchError(null);
      setSearchUnsupportedMsg(null);
      return;
    }

    setSearchingCities(true);
    setSearchError(null);

    const timer = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const reqSeq = ++searchSeqRef.current;

      const res = await fetchJsonSafe<{
        results?: CityProfile[];
        source?: 'LIVE DATA' | 'LOCAL REGISTRY';
        provider?: string;
        remoteError?: string;
        unsupportedReason?: string;
      }>(`/api/cities/search?q=${encodeURIComponent(q)}`, {
        timeoutMs: 8000,
        signal: controller.signal,
      });

      if (controller.signal.aborted || res.isAborted || reqSeq !== searchSeqRef.current) {
        return;
      }

      if (res.ok && res.data) {
        setSearchResults(res.data.results ?? []);
        setSearchSource(res.data.source ?? 'LOCAL REGISTRY');
        setSearchProvider(res.data.provider ?? 'Open-Meteo Geocoding API');
        setSearchError(res.data.remoteError ?? null);
        setSearchUnsupportedMsg(res.data.unsupportedReason ?? null);
      } else {
        const localFallback = filterIndianLocations(q, ALL_WORLD_CITIES);
        setSearchResults(localFallback);
        setSearchSource('LOCAL REGISTRY');
        setSearchProvider('India + Global Registry (Offline Fallback)');
        setSearchError(res.error || 'Geocoding API failed — showing verified local matches.');
        setSearchUnsupportedMsg(
          localFallback.length === 0 ? `No matching location found for "${q}".` : null
        );
      }
      setSearchingCities(false);
    }, 240);

    return () => {
      clearTimeout(timer);
      searchAbortRef.current?.abort();
    };
  }, [searchQuery, searchOpen, searchRetryNonce]);

  const handleUseGpsLocation = () => {
    const gpsSeq = ++gpsReqSeqRef.current;

    if (!('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      setGpsFeedback(
        language === 'hi'
          ? 'इस ब्राउज़र में GPS/जियोलोकेशन उपलब्ध नहीं है। नीचे किसी भी भारतीय या वैश्विक शहर को खोजें।'
          : 'Browser geolocation API is unavailable on this device. Search any Indian or global city manually.'
      );
      setSearchOpen(true);
      return;
    }

    setGpsStatus('locating');
    setGpsFeedback(
      language === 'hi' ? 'ब्राउज़र GPS निर्देशांक प्राप्त किए जा रहे हैं...' : 'Requesting browser GPS coordinates...'
    );

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (gpsSeq !== gpsReqSeqRef.current) return;
        const { latitude, longitude } = pos.coords;
        const rev = await fetchJsonSafe<{
          valid: boolean;
          city?: CityProfile;
          inIndiaBounds?: boolean;
          error?: string;
        }>(`/api/cities/reverse?lat=${latitude}&lon=${longitude}`, { timeoutMs: 8000 });

        if (gpsSeq !== gpsReqSeqRef.current) return;

        if (rev.ok && rev.data?.valid && rev.data.city) {
          const resolvedCity = rev.data.city;
          setGpsStatus('granted');
          setGpsFeedback(
            rev.data.inIndiaBounds
              ? `GPS locked: ${resolvedCity.name}, ${resolvedCity.state}, ${resolvedCity.country} (${latitude.toFixed(2)}°N, ${longitude.toFixed(2)}°E).`
              : `GPS outside India (${latitude.toFixed(2)}°, ${longitude.toFixed(2)}°) — using regional CAMS grid.`
          );
          setSelectedCity(resolvedCity);
          setSearchOpen(false);
        } else {
          setGpsStatus('error');
          setGpsFeedback(rev.error || 'Unable to resolve GPS coordinates. Retry GPS or use manual search.');
          setSearchOpen(true);
        }
      },
      (geoErr) => {
        if (gpsSeq !== gpsReqSeqRef.current) return;
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setGpsFeedback(
            language === 'hi'
              ? 'GPS अनुमति अस्वीकृत — अनुमति जांचें और पुनः प्रयास करें, या नीचे मैन्युअल शहर चुनें।'
              : 'GPS permission denied — allow location access and Retry GPS, or choose any city manually below.'
          );
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          setGpsStatus('unavailable');
          setGpsFeedback(
            language === 'hi'
              ? 'GPS सिग्नल/स्थिति अनुपलब्ध (POSITION_UNAVAILABLE) — पुनः प्रयास करें या मैन्युअल खोजें।'
              : 'GPS position unavailable (signal/hardware unavailable) — Retry GPS or use manual search below.'
          );
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setGpsStatus('timeout');
          setGpsFeedback(
            language === 'hi'
              ? 'GPS अनुरोध समय समाप्त (TIMEOUT) — पुनः प्रयास करें या मैन्युअल शहर चुनें।'
              : 'GPS request timed out after 8s — click Retry GPS or use manual location search below.'
          );
        } else {
          setGpsStatus('error');
          setGpsFeedback('Unable to acquire GPS fix — click Retry GPS or use manual location search below.');
        }
        setSearchOpen(true);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 0 }
    );
  };

  const handleSelectCity = (city: CityProfile) => {
    // Cancel any pending GPS lock so it cannot overwrite manual user choice
    gpsReqSeqRef.current += 1;
    setSelectedCity(city);
    setSearchOpen(false);
    setSearchQuery('');
  };

  const applySummitTourStep = useCallback((idx: number | null) => {
    if (idx === null) {
      setSummitTourStep(null);
      return;
    }
    const clamped = Math.max(0, Math.min(SUMMIT_TOUR_STEPS.length - 1, idx));
    const stepCfg = SUMMIT_TOUR_STEPS[clamped];
    setSummitTourStep(clamped);
    if (stepCfg.cityId) {
      const targetCity = ALL_WORLD_CITIES.find((c) => c.id === stepCfg.cityId);
      if (targetCity) {
        gpsReqSeqRef.current += 1;
        setSelectedCity(targetCity);
      }
    }
    setActiveScreen(stepCfg.screen);
    setMobileMenuOpen(false);
  }, []);

  const handleToggleFamilyGroup = (id: string) => {
    setHousehold((prev) => ({
      ...prev,
      cohorts: prev.cohorts.includes(id)
        ? prev.cohorts.filter((item) => item !== id)
        : [...prev.cohorts, id],
    }));
  };

  const handleUpdateHousehold = (patch: Partial<HouseholdProfile>) => {
    setHousehold((prev) => ({ ...prev, ...patch }));
  };

  const handleToggleMission = (id: string) => {
    setMissions((prev) => prev.map((m) => (m.id === id ? { ...m, completed: !m.completed } : m)));
  };

  const handleAddMission = (mission: Omit<EcoMission, 'id' | 'completed'>) => {
    setMissions((prev) => [
      {
        ...mission,
        id: `custom_${Date.now()}`,
        completed: false,
      },
      ...prev,
    ]);
  };

  const handleAcknowledgeNotification = useCallback((id: string) => {
    setAlertHistory((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, acknowledged: true } : item));
      alertHistoryRef.current = next;
      return next;
    });
  }, []);

  const handleClearNotifications = useCallback(() => {
    alertHistoryRef.current = [];
    setAlertHistory([]);
    setSuppressedAlertCount(0);
  }, []);

  const currentLabels = SCREEN_LABELS[language][activeScreen];
  // Strictly ensure old-city telemetry can NEVER appear under a newly selected city
  const activeSnapshot = snapshot && snapshot.city.id === selectedCity.id ? snapshot : null;
  const isGpsFailure =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'timeout' ||
    gpsStatus === 'error';

  const latLabel = Number.isFinite(selectedCity.lat)
    ? `${Math.abs(selectedCity.lat).toFixed(2)}°${selectedCity.lat >= 0 ? 'N' : 'S'}`
    : '—';
  const lonLabel = Number.isFinite(selectedCity.lon)
    ? `${Math.abs(selectedCity.lon).toFixed(2)}°${selectedCity.lon >= 0 ? 'E' : 'W'}`
    : '—';

  return (
    <div className="min-h-screen bg-[#050A18] text-slate-100 flex flex-col lg:flex-row">
      {/* Skip to Main Content Link for Keyboard Accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-cyan-500 focus:text-slate-950 focus:text-xs focus:font-bold focus:shadow-lg"
      >
        {t(language, 'skipToContent')}
      </a>

      {/* Desktop Left Sidebar */}
      <aside className="bw-print-hidden hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#040917] text-slate-100 border-r border-cyan-500/15 z-30">
        <div className="px-6 py-5 border-b border-cyan-500/15">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-cyan-500/20">
              <Wind className="w-5 h-5" />
            </div>
            <div>
              <span className="font-display text-base font-extrabold tracking-tight block leading-tight text-white">
                BREATHEWISE AI
              </span>
              <span className="text-[11px] text-cyan-300/80 block">
                {t(language, 'tagline')}
              </span>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeScreen;
            const navLabel = SCREEN_LABELS[language][item.id].label;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveScreen(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500 text-slate-950 font-semibold shadow-md shadow-cyan-500/20'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{navLabel}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-cyan-500/15 text-[11px] text-slate-400 space-y-2">
          <div className="flex items-center justify-between">
            <span>{t(language, 'telemetryMode')}</span>
            <span className="font-semibold text-cyan-300 uppercase">{dataMode}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>{t(language, 'aqiStandard')}</span>
            <span className="font-semibold text-white">India CPCB Scale</span>
          </div>
          <div className="pt-1 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setDailyBriefOpen(true)}
              disabled={!activeSnapshot}
              className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-slate-200 font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <FileText className="w-3 h-3 text-cyan-400" />
              <span className="truncate">{t(language, 'dailyBrief')}</span>
            </button>
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-slate-200 font-semibold flex items-center justify-center gap-1"
            >
              <Compass className="w-3 h-3 text-cyan-400" />
              <span className="truncate">{t(language, 'setupGuide')}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="w-full py-1.5 px-2 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/30 text-slate-300 flex items-center justify-center gap-1.5 font-medium"
          >
            <Lock className="w-3 h-3 text-cyan-400" />
            <span>{t(language, 'privacyNotice')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Contextual Top Bar */}
        <header className="bw-print-hidden sticky top-0 z-20 bw-topbar px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          {/* Left: Mobile Brand / Desktop Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden flex items-center gap-2 shrink-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 flex items-center justify-center">
                <Wind className="w-4 h-4" />
              </div>
              <span className="font-display text-sm font-extrabold text-white whitespace-nowrap">
                BREATHEWISE
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold text-white truncate">
                {currentLabels.label}
              </span>
              <span className="text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="text-slate-300 truncate">
                {selectedCity.district && selectedCity.district !== selectedCity.name
                  ? `${selectedCity.name} (${selectedCity.district}, ${selectedCity.state})`
                  : `${selectedCity.name}, ${selectedCity.state}${selectedCity.country && selectedCity.country !== 'India' ? `, ${selectedCity.country}` : ''}`}
              </span>
              {activeSnapshot && <ProvenanceBadge provenance={activeSnapshot.provenance} />}
            </div>
          </div>

          {/* Right: Language + GPS + Search + Daily Brief + Live/Demo + Refresh */}
          <div className="flex items-center gap-2 shrink-0">
            {/* EN | हिं Toggle */}
            <div
              className="flex items-center p-0.5 bg-slate-900 rounded-lg border border-slate-800"
              role="group"
              aria-label="Language switcher"
            >
              <button
                type="button"
                onClick={() => handleChangeLanguage('en')}
                aria-pressed={language === 'en'}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  language === 'en' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => handleChangeLanguage('hi')}
                aria-pressed={language === 'hi'}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors ${
                  language === 'hi' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                हिं
              </button>
            </div>

            <button
              type="button"
              onClick={handleUseGpsLocation}
              disabled={gpsStatus === 'locating'}
              title="Use current browser GPS coordinates"
              aria-label={t(language, 'useGps')}
              className="h-10 px-2.5 sm:px-3 rounded-lg border border-slate-700 bg-[#0B132B] hover:border-cyan-400/50 text-xs font-semibold text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              {gpsStatus === 'locating' ? (
                <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
              ) : (
                <LocateFixed className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span className="hidden md:inline">
                {gpsStatus === 'locating' ? t(language, 'locating') : t(language, 'useGps')}
              </span>
            </button>

            {/* Quick Cities + India/Global Search Trigger */}
            <div className="relative" ref={searchContainerRef}>
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-expanded={searchOpen}
                aria-controls="bw-location-search-popover"
                className="h-10 px-3 rounded-lg border border-slate-700 bg-[#0B132B] hover:border-cyan-400/50 text-xs font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap max-w-[180px]"
              >
                <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="truncate">{selectedCity.name}</span>
                <Search className="w-3 h-3 text-slate-400 shrink-0" />
              </button>

              {searchOpen && (
                <div
                  id="bw-location-search-popover"
                  className="absolute right-0 mt-2 w-96 max-w-[92vw] bw-card-elevated rounded-2xl p-3.5 z-40"
                >
                  <div className="flex items-center gap-2 pb-2.5 border-b border-slate-800">
                    <Search className="w-4 h-4 text-cyan-400 shrink-0" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        language === 'hi'
                          ? 'भारत या विश्व का शहर/जिला खोजें (जैसे दिल्ली, London, Gurgaon)...'
                          : 'Search Indian or global city, variant, or Hindi name (e.g. Auraiya, London, दिल्ली)...'
                      }
                      aria-label="Search any Indian or global city, state, district, or locality"
                      className="w-full text-xs text-white placeholder:text-slate-500 bg-transparent focus:outline-none"
                      autoFocus
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search query"
                        className="p-1 text-slate-400 hover:text-white text-[10px] font-semibold"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSearchOpen(false)}
                      aria-label="Close location search"
                      className="p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {gpsFeedback && (
                    <div
                      role="status"
                      className={`mt-2 px-2.5 py-2 rounded-lg text-[11px] leading-snug flex items-center justify-between gap-2 ${
                        isGpsFailure
                          ? 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                          : 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30'
                      }`}
                    >
                      <span>{gpsFeedback}</span>
                      {isGpsFailure && (
                        <button
                          type="button"
                          onClick={handleUseGpsLocation}
                          className="px-2 py-1 rounded bg-amber-400 text-slate-950 text-[10px] font-bold hover:bg-amber-300 whitespace-nowrap shrink-0"
                        >
                          {language === 'hi' ? 'पुनः GPS' : 'Retry GPS'}
                        </button>
                      )}
                    </div>
                  )}

                  {searchError && (
                    <div
                      role="alert"
                      className="mt-2 px-2.5 py-2 rounded-lg bg-red-500/15 border border-red-500/30 text-red-200 text-[11px] flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-400" />
                        <span className="truncate">{searchError}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSearchRetryNonce((n) => n + 1)}
                        className="px-2 py-1 rounded bg-red-500 text-white text-[10px] font-semibold hover:bg-red-400 whitespace-nowrap shrink-0"
                      >
                        {language === 'hi' ? 'पुनः प्रयास' : 'Retry Search'}
                      </button>
                    </div>
                  )}

                  <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400 px-1 gap-2">
                    <span className="truncate">
                      {searchQuery.trim()
                        ? `${searchProvider}`
                        : 'India + Global Registry (28 States, 8 UTs & Global Hubs)'}
                    </span>
                    <span className="font-mono text-cyan-300 shrink-0">
                      {searchSource === 'LIVE DATA' ? 'LIVE GEOCODER' : 'LOCAL REGISTRY'}
                    </span>
                  </div>

                  <div className="mt-1.5 max-h-72 overflow-y-auto divide-y divide-slate-800/80">
                    {searchingCities ? (
                      <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-300" role="status">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                        <span>
                          {language === 'hi' ? 'स्थान खोजे जा रहे हैं...' : 'Searching India & global locations...'}
                        </span>
                      </div>
                    ) : searchResults.length === 0 ? (
                      <div className="py-4 px-2 text-center space-y-2">
                        <p className="text-xs font-semibold text-white">
                          {searchUnsupportedMsg || 'No matching location found.'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          BreatheWise will not invent AQI for unsupported or unresolved places.
                        </p>
                        <div className="flex items-center justify-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-200 hover:border-cyan-400/50"
                          >
                            Clear Search
                          </button>
                          <button
                            type="button"
                            onClick={() => setSearchRetryNonce((n) => n + 1)}
                            className="px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 text-[11px] font-bold hover:bg-cyan-400"
                          >
                            Retry Search
                          </button>
                        </div>
                      </div>
                    ) : (
                      searchResults.map((city) => (
                        <button
                          key={city.id}
                          type="button"
                          onClick={() => handleSelectCity(city)}
                          className={`w-full text-left px-2.5 py-2 rounded-lg hover:bg-cyan-500/10 transition-colors flex items-center justify-between gap-2 ${
                            city.id === selectedCity.id ? 'bg-cyan-500/15 font-semibold' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {city.name}
                              {city.hindiName ? (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                                  ({city.hindiName})
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {city.district && city.district !== city.name ? `${city.district} · ` : ''}
                              {city.state}, {city.country}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono text-cyan-300/80 shrink-0 tabular-nums">
                            {city.lat.toFixed(2)}°, {city.lon.toFixed(2)}°
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setDailyBriefOpen(true)}
              disabled={!activeSnapshot}
              title={t(language, 'dailyBrief')}
              aria-label={t(language, 'dailyBrief')}
              className="hidden md:inline-flex h-10 px-3 rounded-lg border border-slate-700 bg-[#0B132B] hover:border-cyan-400/50 text-xs font-semibold text-slate-100 items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
            >
              <FileText className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t(language, 'dailyBrief')}</span>
            </button>

            {/* Live / Demo Segmented Toggle */}
            <div className="hidden sm:flex items-center p-1 bg-slate-900 rounded-lg border border-slate-800">
              <button
                type="button"
                onClick={() => setDataMode('live')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  dataMode === 'live'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t(language, 'liveFeed')}
              </button>
              <button
                type="button"
                onClick={() => setDataMode('demo')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  dataMode === 'demo'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {t(language, 'demoData')}
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadCityAir(selectedCity, dataMode)}
              disabled={loadingAir}
              aria-label="Refresh air quality data"
              className="h-10 w-10 rounded-lg border border-slate-700 bg-[#0B132B] hover:border-cyan-400/50 flex items-center justify-center text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 text-cyan-400 ${loadingAir ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* Quick City Strip & Selected Coordinates Pill + Mobile Mode Bar */}
        <div className="bw-print-hidden px-4 sm:px-6 lg:px-8 pt-4 max-w-[1240px] w-full mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {SHORTCUT_CITIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleSelectCity(c)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  selectedCity.id === c.id
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-[#0B132B] border border-slate-800 text-slate-300 hover:border-cyan-500/40 hover:text-white'
                }`}
              >
                {c.name}
              </button>
            ))}
            <span className="text-[11px] font-mono text-slate-400 pl-2 whitespace-nowrap tabular-nums">
              {selectedCity.name}
              {selectedCity.district && selectedCity.district !== selectedCity.name
                ? ` · ${selectedCity.district}`
                : ''}
              , {selectedCity.state} ({latLabel}, {lonLabel})
            </span>
          </div>

          <div className="sm:hidden flex items-center gap-1 p-1 bg-slate-900 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setDataMode('live')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                dataMode === 'live' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400'
              }`}
            >
              Live
            </button>
            <button
              type="button"
              onClick={() => setDataMode('demo')}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                dataMode === 'demo' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
              }`}
            >
              Demo
            </button>
          </div>
        </div>

        {/* Live Telemetry / GPS Status Announcement for Screen Readers */}
        {gpsFeedback && !searchOpen && (
          <div className="bw-print-hidden px-4 sm:px-6 lg:px-8 pt-2 max-w-[1240px] w-full mx-auto" aria-live="polite">
            <div
              className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                isGpsFailure
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                  : 'bg-[#0B132B] border-cyan-500/25 text-slate-200'
              }`}
            >
              <span>{gpsFeedback}</span>
              <div className="flex items-center gap-2 shrink-0">
                {isGpsFailure && (
                  <button
                    type="button"
                    onClick={handleUseGpsLocation}
                    className="px-2.5 py-1 rounded-md bg-amber-400 text-slate-950 text-[11px] font-bold hover:bg-amber-300 whitespace-nowrap"
                  >
                    {language === 'hi' ? 'पुनः GPS' : 'Retry GPS'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setGpsFeedback(null)}
                  aria-label="Dismiss GPS notice"
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Browser Offline Notice & Recovery Bar */}
        {!isOnline && (
          <div className="bw-print-hidden px-4 sm:px-6 lg:px-8 pt-2 max-w-[1240px] w-full mx-auto" role="alert">
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                <span>
                  {language === 'hi'
                    ? 'ब्राउज़र ऑफ़लाइन है — लाइव टेलीमेट्री और Gemini सिंथेसिस अनुपलब्ध हैं। Demo Mode में स्विच करें या कनेक्शन लौटने पर पुनः प्रयास करें।'
                    : 'Browser offline detected — live atmospheric streams and Gemini synthesis are unreachable. Switch to Demo Mode or retry sync when online.'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDataMode('demo')}
                  className="px-2.5 py-1 rounded-md bg-amber-400 text-slate-950 text-[11px] font-bold hover:bg-amber-300"
                >
                  Demo Mode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    loadHealth();
                    loadCityAir(selectedCity, dataMode);
                    loadGlobalRankings(false);
                  }}
                  className="px-2.5 py-1 rounded-md bg-red-500 text-white text-[11px] font-bold hover:bg-red-400"
                >
                  Retry Sync
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 12-Step Guided Summit Presentation Tour Control Bar */}
        {summitTourStep !== null && (
          <div
            data-testid="summit-tour-bar"
            className="bw-print-hidden px-4 sm:px-6 lg:px-8 pt-2 max-w-[1440px] w-full mx-auto"
          >
            <div className="px-4 py-2.5 rounded-xl bg-[#071128] border border-cyan-400/45 shadow-lg shadow-cyan-500/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="px-2 py-0.5 rounded-md bg-cyan-500 text-slate-950 font-mono text-[11px] font-extrabold shrink-0 tabular-nums">
                  SUMMIT TOUR {SUMMIT_TOUR_STEPS[summitTourStep].step} / {SUMMIT_TOUR_STEPS.length}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">
                    {language === 'hi'
                      ? SUMMIT_TOUR_STEPS[summitTourStep].titleHi
                      : SUMMIT_TOUR_STEPS[summitTourStep].titleEn}
                  </p>
                  <p className="text-[11px] text-cyan-200/85 truncate">
                    {language === 'hi'
                      ? SUMMIT_TOUR_STEPS[summitTourStep].noteHi
                      : SUMMIT_TOUR_STEPS[summitTourStep].noteEn}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={summitTourStep === 0}
                  onClick={() => applySummitTourStep(summitTourStep - 1)}
                  className="px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 hover:border-cyan-400/50 disabled:opacity-40"
                >
                  {language === 'hi' ? 'पिछला' : 'Prev'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (summitTourStep >= SUMMIT_TOUR_STEPS.length - 1) {
                      applySummitTourStep(null);
                    } else {
                      applySummitTourStep(summitTourStep + 1);
                    }
                  }}
                  className="px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400"
                >
                  {summitTourStep >= SUMMIT_TOUR_STEPS.length - 1
                    ? language === 'hi'
                      ? 'समाप्त करें'
                      : 'Finish Tour'
                    : language === 'hi'
                      ? 'अगला चरण →'
                      : 'Next Step →'}
                </button>
                <button
                  type="button"
                  onClick={() => applySummitTourStep(null)}
                  aria-label="Exit Summit Presentation Tour"
                  className="px-2 py-1 rounded-lg border border-slate-700 text-xs text-slate-400 hover:text-white"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active Screen Viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className={`flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-10 ${
            activeScreen === 'globe' ? 'max-w-[1440px]' : 'max-w-[1240px]'
          } w-full mx-auto focus:outline-none`}
        >
          {loadingAir && !activeSnapshot && activeScreen !== 'dashboard' && (
            <div
              role="status"
              className="bw-print-hidden mb-4 px-3.5 py-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200 flex items-center gap-2"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
              <span>
                {language === 'hi'
                  ? `${selectedCity.name} (${selectedCity.state}) का वायु गुणवत्ता डेटा अपडेट किया जा रहा है...`
                  : `Syncing verified telemetry for ${selectedCity.name}, ${selectedCity.state}... Previous city data cleared.`}
              </span>
            </div>
          )}
          {activeScreen === 'dashboard' && (
            <HomeDashboard
              snapshot={activeSnapshot}
              loading={loadingAir}
              language={language}
              household={household}
              onRetryLive={() => loadCityAir(selectedCity, 'live')}
              onSwitchToDemo={() => setDataMode('demo')}
              onNavigate={setActiveScreen}
              onOpenDailyBrief={() => setDailyBriefOpen(true)}
            />
          )}
          {activeScreen === 'globe' && (
            <GlobalEarthScreen
              selectedCity={selectedCity}
              activeSnapshot={activeSnapshot}
              globalRankings={globalRankings}
              rankingsLoading={rankingsLoading}
              onRefreshRankings={() => loadGlobalRankings(true)}
              onSelectCity={handleSelectCity}
              language={language}
            />
          )}
          {activeScreen === 'guardian' && (
            <AiAirGuardian
              snapshot={activeSnapshot}
              messages={guardianMessages}
              onAppendMessages={(newMsgs) =>
                setGuardianMessages((prev) => [...prev, ...newMsgs])
              }
              onClearHistory={() => setGuardianMessages([])}
              geminiConfigured={geminiConfigured}
              household={household}
              onUpdateHousehold={handleUpdateHousehold}
              onToggleCohort={handleToggleFamilyGroup}
              language={language}
              notifications={alertHistory}
              suppressedAlertCount={suppressedAlertCount}
              onAcknowledgeNotification={handleAcknowledgeNotification}
              onClearNotifications={handleClearNotifications}
            />
          )}
          {activeScreen === 'routes' && (
            <SmartRoutePlanner snapshot={activeSnapshot} language={language} />
          )}
          {activeScreen === 'indoor' && <IndoorAirIntelligence snapshot={activeSnapshot} />}
          {activeScreen === 'family' && (
            <FamilyProtection
              snapshot={activeSnapshot}
              selectedGroups={household.cohorts}
              onToggleGroup={handleToggleFamilyGroup}
            />
          )}
          {activeScreen === 'eco' && (
            <EcoLifestylePlanner
              snapshot={activeSnapshot}
              missions={missions}
              onToggleMission={handleToggleMission}
              onAddMission={handleAddMission}
            />
          )}
          {activeScreen === 'agents' && (
            <MultiAgentControlCenter
              snapshot={activeSnapshot}
              familyGroups={household.cohorts}
              geminiConfigured={geminiConfigured}
              language={language}
              workflowState={agentWorkflowState}
              onUpdateWorkflowState={setAgentWorkflowState}
            />
          )}
          {activeScreen === 'impact' && (
            <ImpactDashboard
              snapshot={activeSnapshot}
              missions={missions}
              onToggleMission={handleToggleMission}
              language={language}
              onOpenDailyBrief={() => setDailyBriefOpen(true)}
              globalRankings={globalRankings}
              rankingsLoading={rankingsLoading}
              rankingsError={rankingsError}
              onRefreshRankings={() => loadGlobalRankings(true)}
              onSelectCity={handleSelectCity}
              onNavigate={setActiveScreen}
            />
          )}
          {activeScreen === 'summit' && (
            <SummitOverview
              snapshot={activeSnapshot}
              selectedCity={selectedCity}
              dataMode={dataMode}
              household={household}
              missions={missions}
              geminiConfigured={geminiConfigured}
              language={language}
              onNavigate={setActiveScreen}
              onSelectCity={handleSelectCity}
              onSetDataMode={setDataMode}
              onOpenDailyBrief={() => setDailyBriefOpen(true)}
              onStartGuidedTour={() => applySummitTourStep(0)}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="bw-print-hidden lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#040917]/95 backdrop-blur-lg border-t border-slate-800 px-2 py-1.5 flex items-center justify-around"
        aria-label="Mobile Navigation"
      >
        {(
          [
            { id: 'dashboard', icon: LayoutDashboard },
            { id: 'globe', icon: Globe2 },
            { id: 'guardian', icon: Bot },
            { id: 'agents', icon: Cpu },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeScreen === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setActiveScreen(tab.id);
                setMobileMenuOpen(false);
              }}
              className={`flex flex-col items-center justify-center px-3 py-1 rounded-lg text-[11px] font-semibold min-w-[60px] ${
                active ? 'text-cyan-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 mb-0.5" />
              <span>{SCREEN_LABELS[language][tab.id].short}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-controls="bw-mobile-drawer"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className={`flex flex-col items-center justify-center px-3 py-1 rounded-lg text-[11px] font-semibold min-w-[60px] ${
            ['routes', 'indoor', 'family', 'eco', 'impact', 'summit'].includes(activeScreen)
              ? 'text-cyan-400'
              : 'text-slate-400'
          }`}
        >
          <Menu className="w-4 h-4 mb-0.5" />
          <span>{language === 'hi' ? 'अधिक' : 'More'}</span>
        </button>
      </nav>

      {/* Mobile All-Screens Drawer */}
      {mobileMenuOpen && (
        <div
          id="bw-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="All BreatheWise Modules"
          className="bw-print-hidden lg:hidden fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-xs flex items-end"
        >
          <div className="w-full bg-[#0B132B] border-t border-cyan-500/25 rounded-t-2xl p-5 pb-8 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <span className="font-display text-base font-bold text-white">
                {language === 'hi' ? 'सभी BreatheWise मॉड्यूल' : 'All BreatheWise Modules'}
              </span>
              <button
                type="button"
                aria-label="Close mobile menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeScreen;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveScreen(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border text-left text-xs font-semibold ${
                      active
                        ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                        : 'border-slate-800 bg-slate-900/60 text-slate-300'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{SCREEN_LABELS[language][item.id].short}</span>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDailyBriefOpen(true);
                }}
                className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200"
              >
                {t(language, 'dailyBrief')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setOnboardingOpen(true);
                }}
                className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200"
              >
                {t(language, 'setupGuide')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPrivacyOpen(true);
                }}
                className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold text-slate-200"
              >
                {t(language, 'privacyNotice')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Onboarding Modal */}
      <OnboardingModal
        open={onboardingOpen}
        onClose={handleCloseOnboarding}
        language={language}
        onChangeLanguage={handleChangeLanguage}
        selectedCity={selectedCity}
        onSelectCity={handleSelectCity}
        onRequestGps={handleUseGpsLocation}
        onOpenManualSearch={() => {
          handleCloseOnboarding();
          setSearchOpen(true);
        }}
        gpsStatus={gpsStatus}
        gpsFeedback={gpsFeedback}
        household={household}
        onToggleCohort={handleToggleFamilyGroup}
        onUpdateHousehold={handleUpdateHousehold}
      />

      {/* Daily Pollution Brief Modal */}
      <DailyBriefModal
        open={dailyBriefOpen}
        onClose={() => setDailyBriefOpen(false)}
        snapshot={activeSnapshot}
        missions={missions}
        household={household}
        language={language}
      />

      {/* Privacy & API Credential Security Modal */}
      {privacyOpen && (
        <div
          className="bw-print-hidden fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bw-privacy-title"
        >
          <div className="w-full max-w-lg bg-[#0B132B] rounded-2xl shadow-2xl border border-cyan-500/25 overflow-hidden">
            <div className="px-6 py-4 bg-[#070E24] border-b border-cyan-500/20 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-cyan-400" />
                <h2 id="bw-privacy-title" className="font-display text-base font-bold">
                  {language === 'hi'
                    ? 'गोपनीयता और API सुरक्षा नीति'
                    : 'Privacy & API Credential Security'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPrivacyOpen(false)}
                aria-label="Close privacy dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-xs text-slate-300 leading-relaxed">
              <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25">
                <strong className="text-cyan-200 block mb-0.5">
                  Server-Side Only AI Credentials
                </strong>
                The server AI secret is strictly read inside the Express server layer and is never bundled into Vite client code, browser localStorage, or public API health responses.
              </div>
              <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                <strong className="text-white block mb-0.5">
                  Ephemeral Browser Geolocation
                </strong>
                GPS coordinates are only requested when you explicitly click <strong className="text-white">Use GPS</strong> and are used solely to resolve your nearest district/city via <code className="text-cyan-300">/api/cities/reverse</code>. Coordinates are never stored in a remote database.
              </div>
              <div className="p-3 rounded-xl bg-slate-900/70 border border-slate-800">
                <strong className="text-white block mb-0.5">
                  Honest Telemetry Provenance
                </strong>
                Atmospheric forecasts come from Open-Meteo CAMS / Weather APIs and are never labeled as official CPCB station monitors unless verified CPCB ground feeds are attached.
              </div>
              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setPrivacyOpen(false)}
                  className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-bold hover:bg-cyan-400"
                >
                  {language === 'hi' ? 'बंद करें' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
