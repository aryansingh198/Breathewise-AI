export type DataProvenance =
  | 'LIVE DATA'
  | 'CAMS MODEL'
  | 'DEMO DATA'
  | 'ESTIMATE'
  | 'FORECAST'
  | 'STALE'
  | 'UNAVAILABLE';

export type CpcbCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

export type ScreenId =
  | 'dashboard'
  | 'globe'
  | 'guardian'
  | 'routes'
  | 'indoor'
  | 'family'
  | 'eco'
  | 'agents'
  | 'impact'
  | 'summit';

export interface PollutantMetric {
  id: 'pm25' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co';
  label: string;
  formula: string;
  value: number;
  unit: 'µg/m³' | 'mg/m³';
  subIndex: number;
  cpcbLimit24h: number;
  whoGuideline: number;
  status: CpcbCategory;
  sparkline: number[];
  provenance: DataProvenance;
}

export interface WeatherContext {
  temperatureC: number | null;
  apparentTempC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  windCardinal: string;
  condition: string;
  dispersionNote: string;
  provenance: DataProvenance;
}

export type LanguageCode = 'en' | 'hi';

export interface HouseholdProfile {
  cohorts: string[];
  sensitivity: string;
  commuteMode: string;
  hasHepaPurifier: boolean;
  dailyOutdoorMinutes: number;
  alertsEnabled: boolean;
  alertAqiThreshold: number;
  alertPm25Threshold: number;
  alertPm10Threshold?: number;
  alertNo2Threshold?: number;
  alertO3Threshold?: number;
  escalateForSensitive: boolean;
}

export interface HourlyPoint {
  isoTime: string;
  label: string;
  aqi: number;
  lowAqi?: number;
  highAqi?: number;
  uncertaintyPct?: number;
  confidenceTier?: 'Observed' | 'High (0–24h)' | 'Moderate (24–48h)' | 'Lower (48–72h)';
  pm25: number;
  pm10: number;
  no2: number;
  o3: number;
  provenance: 'CAMS MODEL' | 'DEMO DATA' | 'FORECAST';
}

export interface PredictiveHorizonMetric {
  horizonHours: 24 | 48 | 72 | 168;
  label?: string;
  avgAqi: number;
  minAqi: number;
  maxAqi: number;
  uncertaintyPct: number;
  confidenceLabel: 'High' | 'Moderate' | 'Lower';
  category: CpcbCategory;
  provenance: 'FORECAST' | 'DEMO DATA';
}

export interface PredictiveSummary {
  horizons: PredictiveHorizonMetric[];
  cleanestWindowLabel: string;
  cleanestWindowAqi: number;
  peakRiskWindowLabel: string;
  peakRiskWindowAqi: number;
  trendDirection?: 'rising' | 'falling' | 'stable';
  trendDeltaPct?: number;
  weatherCorrelationNote?: string;
  hotspotSummary?: string;
  methodologyNote: string;
}

export interface DailyForecastPoint {
  date: string;
  dayLabel: string;
  minAqi: number;
  maxAqi: number;
  avgAqi: number;
  uncertaintyPct?: number;
  dominantPollutant: string;
  category: CpcbCategory;
  provenance: 'FORECAST' | 'DEMO DATA';
}

export type GpsStatus =
  | 'idle'
  | 'locating'
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'timeout'
  | 'error';

export interface CityProfile {
  id: string;
  name: string;
  hindiName?: string;
  aliases?: string[];
  district?: string;
  state: string;
  country: string;
  lat: number;
  lon: number;
  locationType?: 'metro' | 'city' | 'district' | 'locality' | 'ut-capital' | 'gps';
  referenceStation: string;
  regionContext: string;
}

export interface NearestStationInfo {
  name: string;
  agency: string;
  city: string;
  state: string;
  distanceKm: number;
  liveFeedStatus: 'UNAVAILABLE' | 'CONNECTED';
  hasDirectLocalStation: boolean;
  stationCoverageLabel: string;
  note: string;
}

export interface AqiMethodologyInfo {
  validPollutantCount: number;
  hasParticulateInput: boolean;
  cpcbThreePollutantRuleMet: boolean;
  averagingBasis: string;
  calculationProvenance: string;
  primaryPollutantRationale: string;
}

export interface CityAirSnapshot {
  city: CityProfile;
  aqi: number;
  category: CpcbCategory;
  dominantPollutant: string;
  healthImpact: string;
  provenance: DataProvenance;
  measurementType: string;
  cpcbStationStatus: 'UNAVAILABLE' | 'CONNECTED';
  sourceName: string;
  sourceDetails: string;
  officialCpcbConnected: boolean;
  nearestStation?: NearestStationInfo;
  observationTimestampIso: string;
  fetchedAtIso: string;
  lastUpdatedIso: string;
  dataAgeMinutes: number | null;
  isStale: boolean;
  aqiMethodology: AqiMethodologyInfo;
  pollutants: PollutantMetric[];
  weather: WeatherContext;
  hourlyTrend: HourlyPoint[];
  predictiveSummary?: PredictiveSummary;
  dailyForecast: DailyForecastPoint[];
  recommendations: {
    id: string;
    title: string;
    detail: string;
    priority: 'high' | 'medium' | 'low';
    audience: string;
  }[];
  errorMessage?: string;
}

export interface RouteOption {
  id: string;
  cityId: string;
  corridorTitle: string;
  origin: string;
  destination: string;
  routeName: string;
  mode: 'Metro + Walk' | 'Green Corridor Cycle' | 'EV / Cab Express' | 'Arterial Road';
  distanceKm: number;
  durationMin: number;
  exposureFactor: number;
  estimatedCorridorAqi: number;
  estimatedInhaledPm25Ug: number;
  exposureDeltaPct: number;
  highlights: string[];
  methodologyNote: string;
  provenance: 'ESTIMATE';
}

export interface IndoorRoom {
  id: string;
  name: string;
  floorAreaSqFt: number;
  basePm25Ratio: number;
  baseCo2Ppm: number;
  humidityPct: number;
  purifierMode: 'off' | 'eco' | 'auto' | 'turbo';
  windowState: 'sealed' | 'cracked' | 'cross-ventilated';
  exhaustActive: boolean;
  sensorStatus: 'DEMO_SIMULATED' | 'HARDWARE_UNAVAILABLE' | 'MANUAL_ENTRY';
  manualPm25?: number;
  manualUpdatedIso?: string;
}

export interface FamilyMemberProfile {
  id: string;
  label: string;
  group: 'children' | 'elderly' | 'respiratory' | 'adults';
  sensitivityMultiplier: number;
  description: string;
}

export interface EcoMission {
  id: string;
  title: string;
  category: 'commute' | 'energy' | 'household' | 'advocacy';
  description: string;
  estimatedCo2SavedKg: number;
  estimatedPm25AvoidedMg: number;
  impactRationale: string;
  completed: boolean;
  isCustom?: boolean;
}

export interface GuardianMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestampIso: string;
  contextSnapshot?: {
    cityName: string;
    aqi: number;
    provenance: DataProvenance;
  };
  structuredActions?: {
    title: string;
    timeframe: string;
    detail: string;
  }[];
  isError?: boolean;
}

export type AgentName =
  | 'Air Intelligence Agent'
  | 'Location Intelligence Agent'
  | 'Lifestyle Recommendation Agent'
  | 'Family Guidance Agent'
  | 'Sustainability Impact Agent';

export type AgentRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'retrying';

export type AgentTaskStatus = 'pending' | 'success' | '429_quota_exceeded' | 'failed';

export interface ToolExecutionLog {
  id: string;
  toolName: string;
  agent: AgentName;
  executionMode: 'Deterministic Tool';
  status: 'success' | 'error';
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
  timestampIso: string;
  provenanceUsed: DataProvenance;
}

export interface AgentExecutionRecord {
  agent: AgentName;
  role: string;
  executionMode: 'Gemini AI Delegation + Deterministic Tool';
  status: AgentRunStatus;
  taskDelegated: string;
  inputSummary: string;
  outputSummary: string;
  validationStatus: 'verified' | 'flagged' | 'pending';
  validationNote: string;
  durationMs: number;
  startedAtIso: string;
  completedAtIso: string;
  retryCount: number;
  errorMessage?: string;
}

export interface AgentMessage {
  id: string;
  fromAgent: string;
  toAgent: string;
  channelMode: 'Gemini AI Delegation' | 'Deterministic Handoff' | 'Gemini AI Synthesis';
  messageType: 'delegation' | 'data-handoff' | 'validation-alert' | 'synthesis-input';
  payloadSummary: string;
  timestampIso: string;
}

export interface OrchestrationResult {
  runId: string;
  userRequest: string;
  cityName: string;
  provenanceNote: string;
  isSimulatedNotice: string;
  stages: {
    stage:
      | 'User Request'
      | 'Orchestrator Planning'
      | 'Agent Delegation'
      | 'Tool Execution'
      | 'Result Validation'
      | 'Recommendation Synthesis';
    executionMode: 'System Input' | 'Gemini AI' | 'Deterministic Tools';
    status: 'completed' | 'partial' | 'failed';
    summary: string;
    timestampIso: string;
  }[];
  planRationale: string;
  agents: AgentExecutionRecord[];
  agentMessages: AgentMessage[];
  toolLogs: ToolExecutionLog[];
  synthesizedBrief: {
    synthesisAgentName: string;
    executionMode: 'Gemini AI';
    headline: string;
    summary: string;
    durationMs?: number;
    attempts?: number;
    prioritizedActions: {
      ownerAgent: AgentName;
      action: string;
      rationale: string;
      dataBasis: DataProvenance;
    }[];
  };
  modelUsed: string;
  totalDurationMs: number;
  createdAtIso: string;
  workflowStatus?: 'completed' | 'partial' | 'failed';
  failedStage?: string;
  synthesisStatus?: AgentTaskStatus;
}

export interface AgentPlanPayload {
  runId: string;
  userRequest: string;
  cityName: string;
  language?: LanguageCode;
  modelUsed: string;
  planRationale: string;
  planFailedReason?: string;
  planLatencyMs?: number;
  planAttempts?: number;
  delegations: Array<{ agent: AgentName; taskDelegated: string }>;
  stages: OrchestrationResult['stages'];
  agentMessages: OrchestrationResult['agentMessages'];
  createdAtIso: string;
}

export type AgentStatusMap = Record<AgentName, AgentTaskStatus>;

export interface PendingSynthesisPayload {
  plan: AgentPlanPayload;
  toolsOutput: {
    agents: OrchestrationResult['agents'];
    toolLogs: OrchestrationResult['toolLogs'];
    agentMessages: OrchestrationResult['agentMessages'];
    stages: OrchestrationResult['stages'];
  };
}

export interface ApiRateLimitHeaderSnapshot {
  remaining: number | null;
  limit: number | null;
  observedPeakLimit: number | null;
  resetRaw: string | null;
  retryAfterSeconds?: number;
  httpStatus: number;
  endpoint: string;
  hasRemainingHeader: boolean;
  updatedAtIso: string;
}

export interface GuardianAlertNotification {
  id: string;
  fingerprint: string;
  cityId: string;
  cityName: string;
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
  triggerMetric: string;
  thresholdLabel: string;
  provenance: DataProvenance;
  createdAtIso: string;
  acknowledged: boolean;
}

export interface GlobalCityRankingItem {
  city: CityProfile;
  aqi: number | null;
  category: CpcbCategory | null;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  dominantPollutant: string;
  provenance: DataProvenance;
  observationTimestampIso: string;
}

export interface GlobalRankingsResponse {
  items: GlobalCityRankingItem[];
  sourceName: string;
  fetchedAtIso: string;
  methodology: string;
  cached: boolean;
}

export interface AgentQuickTelemetry {
  durationMs?: number;
  attempts?: number;
  lastRunIso?: string;
  errorMessage?: string;
}

export interface MultiAgentWorkflowState {
  userRequest: string;
  result: OrchestrationResult | null;
  executionHistory: OrchestrationResult[];
  agentTaskStatuses: AgentStatusMap;
  synthesisStatus: AgentTaskStatus;
  pendingSynthesis: PendingSynthesisPayload | null;
  errorMsg: string | null;
  quotaInfo: { code?: string; retryAfterSeconds?: number } | null;
  rateLimitTelemetry?: ApiRateLimitHeaderSnapshot | null;
  singleAgentResult: {
    record: AgentExecutionRecord;
    toolLog: ToolExecutionLog;
  } | null;
  singleAgentError?: {
    agent: AgentName;
    message: string;
    status: AgentTaskStatus;
    timestampIso: string;
  } | null;
  agentTelemetry?: Partial<Record<AgentName | 'Final Synthesis Agent', AgentQuickTelemetry>>;
}
