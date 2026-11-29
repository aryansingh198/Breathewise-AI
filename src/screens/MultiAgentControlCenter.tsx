import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Code2,
  Cpu,
  Gauge,
  History,
  Info,
  MessageSquareShare,
  Play,
  RotateCcw,
  Sparkles,
  Terminal,
  Trash2,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import { ApiQuotaIndicator } from '../components/ApiQuotaIndicator';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type {
  AgentExecutionRecord,
  AgentName,
  AgentPlanPayload,
  AgentQuickTelemetry,
  AgentStatusMap,
  AgentTaskStatus,
  ApiRateLimitHeaderSnapshot,
  CityAirSnapshot,
  LanguageCode,
  MultiAgentWorkflowState,
  OrchestrationResult,
  PendingSynthesisPayload,
  ToolExecutionLog,
} from '../types/airQuality';
import { fetchJsonSafe, type RateLimitResponseHeaders } from '../utils/apiClient';

interface MultiAgentControlCenterProps {
  snapshot: CityAirSnapshot | null;
  familyGroups: string[];
  geminiConfigured: boolean;
  language?: LanguageCode;
  workflowState: MultiAgentWorkflowState;
  onUpdateWorkflowState: (
    updater: (prev: MultiAgentWorkflowState) => MultiAgentWorkflowState
  ) => void;
}

const ALL_AGENTS: Array<{ agent: AgentName; scope: string }> = [
  { agent: 'Air Intelligence Agent', scope: 'CPCB sub-indices & dispersion' },
  { agent: 'Location Intelligence Agent', scope: 'Commute corridor PM2.5 dose' },
  { agent: 'Lifestyle Recommendation Agent', scope: 'HEPA & window timing' },
  { agent: 'Family Guidance Agent', scope: 'Child/senior risk tiers' },
  { agent: 'Sustainability Impact Agent', scope: 'CO₂e & tailpipe delta' },
];

export function createUniformAgentStatuses(status: AgentTaskStatus): AgentStatusMap {
  return {
    'Air Intelligence Agent': status,
    'Location Intelligence Agent': status,
    'Lifestyle Recommendation Agent': status,
    'Family Guidance Agent': status,
    'Sustainability Impact Agent': status,
  };
}

export function deriveStatusesFromAgentRecords(
  records: AgentExecutionRecord[],
  fallback: AgentTaskStatus = 'pending'
): AgentStatusMap {
  const next = createUniformAgentStatuses(fallback);
  for (const rec of records) {
    if (rec.status === 'completed') {
      next[rec.agent] = 'success';
    } else if (rec.status === 'failed') {
      next[rec.agent] = 'failed';
    } else {
      next[rec.agent] = 'pending';
    }
  }
  return next;
}

function upsertHistory(
  history: OrchestrationResult[],
  entry: OrchestrationResult
): OrchestrationResult[] {
  const filtered = history.filter((item) => item.runId !== entry.runId);
  return [entry, ...filtered].slice(0, 8);
}

function mergeRateLimitTelemetry(
  prev: ApiRateLimitHeaderSnapshot | null | undefined,
  rateLimit: RateLimitResponseHeaders | undefined,
  isQuotaError = false
): ApiRateLimitHeaderSnapshot | null {
  if (!rateLimit) return prev ?? null;

  if (rateLimit.hasRemainingHeader && rateLimit.remaining !== null) {
    const observedPeakLimit = Math.max(
      prev?.observedPeakLimit ?? 0,
      rateLimit.limit ?? 0,
      rateLimit.remaining
    );
    return {
      ...rateLimit,
      observedPeakLimit: observedPeakLimit > 0 ? observedPeakLimit : null,
    };
  }

  if (isQuotaError || rateLimit.httpStatus === 429) {
    return {
      remaining: null,
      limit: rateLimit.limit ?? prev?.limit ?? null,
      observedPeakLimit: prev?.observedPeakLimit ?? null,
      resetRaw: rateLimit.resetRaw ?? prev?.resetRaw ?? null,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      httpStatus: rateLimit.httpStatus,
      endpoint: rateLimit.endpoint,
      hasRemainingHeader: false,
      updatedAtIso: rateLimit.updatedAtIso,
    };
  }

  // Keep already-observed x-ratelimit-remaining from an active Gemini phase if a local tool sub-step omits rate-limit headers
  const isLocalToolEndpoint =
    rateLimit.endpoint.includes('/api/agents/execute-tools') ||
    rateLimit.endpoint.includes('/api/agents/run-agent');
  if (isLocalToolEndpoint && prev?.hasRemainingHeader) {
    return prev;
  }

  return {
    remaining: null,
    limit: rateLimit.limit,
    observedPeakLimit: prev?.observedPeakLimit ?? null,
    resetRaw: rateLimit.resetRaw,
    retryAfterSeconds: rateLimit.retryAfterSeconds,
    httpStatus: rateLimit.httpStatus,
    endpoint: rateLimit.endpoint,
    hasRemainingHeader: false,
    updatedAtIso: rateLimit.updatedAtIso,
  };
}

const AGENT_STATUS_STYLES: Record<
  AgentTaskStatus,
  {
    enLabel: string;
    hiLabel: string;
    badgeClass: string;
    cardClass: string;
  }
> = {
  pending: {
    enLabel: 'Pending',
    hiLabel: 'लंबित',
    badgeClass: 'bg-slate-800/90 text-slate-300 border-slate-700',
    cardClass: 'border-slate-800 bg-slate-900/70',
  },
  success: {
    enLabel: 'Success',
    hiLabel: 'सफल',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    cardClass: 'border-emerald-500/35 bg-emerald-500/10',
  },
  '429_quota_exceeded': {
    enLabel: '429 Quota Exceeded',
    hiLabel: '429 कोटा समाप्त',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    cardClass: 'border-amber-500/35 bg-amber-500/10',
  },
  failed: {
    enLabel: 'Failed',
    hiLabel: 'विफल',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/35',
    cardClass: 'border-red-500/35 bg-red-500/10',
  },
};

function AgentStatusIndicator({
  status,
  isHi,
  active,
}: {
  status: AgentTaskStatus;
  isHi: boolean;
  active?: boolean;
}) {
  const cfg = AGENT_STATUS_STYLES[status];
  const Icon =
    status === 'success'
      ? CheckCircle2
      : status === '429_quota_exceeded'
        ? Gauge
        : status === 'failed'
          ? XCircle
          : Clock3;

  return (
    <span
      data-agent-status={status}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold tracking-wide whitespace-nowrap shrink-0 ${cfg.badgeClass}`}
    >
      <Icon className={`w-3 h-3 shrink-0 ${active && status === 'pending' ? 'animate-spin' : ''}`} />
      <span>{isHi ? cfg.hiLabel : cfg.enLabel}</span>
    </span>
  );
}

export const PRESET_REQUESTS = [
  'Build a full daily air protection, commute, and eco-impact brief for my household today.',
  'Optimize outdoor exercise & school drop-off timing while cutting daily transport emissions.',
  'Assess indoor ventilation risk and recommend HEPA + commute mitigation for poor air quality.',
];

function buildLocalPartialResult(
  plan: AgentPlanPayload,
  toolsOutput: PendingSynthesisPayload['toolsOutput'],
  activeSnapshot: CityAirSnapshot,
  failureSummary: string,
  synthesisStatus: AgentTaskStatus,
  failedStageOverride?: string
): OrchestrationResult {
  const effectiveFailedStage =
    failedStageOverride ?? (plan.planFailedReason ? 'Orchestrator Planning' : 'Recommendation Synthesis');
  return {
    runId: plan.runId,
    userRequest: plan.userRequest,
    cityName: activeSnapshot.city.name,
    provenanceNote: `Primary atmospheric basis: ${activeSnapshot.provenance} (${activeSnapshot.sourceName}). Route and carbon deltas are modeled ESTIMATE values.`,
    isSimulatedNotice:
      'Transparent Architecture Notice: Planning and Final Synthesis execute via Gemini API calls, while domain metrics execute via deterministic server tools within this session.',
    stages: [
      ...toolsOutput.stages,
      {
        stage: 'Recommendation Synthesis',
        executionMode: 'Gemini AI',
        status: 'failed',
        summary: failureSummary,
        timestampIso: new Date().toISOString(),
      },
    ],
    planRationale: plan.planRationale,
    agents: toolsOutput.agents,
    agentMessages: toolsOutput.agentMessages,
    toolLogs: toolsOutput.toolLogs,
    synthesizedBrief: {
      synthesisAgentName: 'Final Synthesis Agent (Withheld on Error)',
      executionMode: 'Gemini AI',
      headline: 'Final Synthesis Withheld — Partial Agent Outputs Preserved',
      summary: failureSummary,
      prioritizedActions: [],
    },
    modelUsed: plan.modelUsed,
    totalDurationMs: Math.max(1, Date.now() - new Date(plan.createdAtIso).getTime()),
    createdAtIso: plan.createdAtIso,
    workflowStatus: 'partial',
    failedStage: effectiveFailedStage,
    synthesisStatus,
  };
}

function buildClientFallbackPlan(
  userRequest: string,
  activeSnapshot: CityAirSnapshot,
  language: LanguageCode,
  failureReason: string,
  planLatencyMs?: number,
  planAttempts?: number
): AgentPlanPayload {
  const nowIso = new Date().toISOString();
  const runId = `run_${Date.now().toString(36)}`;
  const delegations: Array<{ agent: AgentName; taskDelegated: string }> = [
    {
      agent: 'Air Intelligence Agent',
      taskDelegated: `Analyze live/modeled pollutant metrics and hourly windows in ${activeSnapshot.city.name} for: ${userRequest}`,
    },
    {
      agent: 'Location Intelligence Agent',
      taskDelegated: `Compare commuter corridor PM2.5 dose estimates in ${activeSnapshot.city.name}.`,
    },
    {
      agent: 'Lifestyle Recommendation Agent',
      taskDelegated: `Recommend indoor HEPA & ventilation windows for AQI ${activeSnapshot.aqi} (${activeSnapshot.category}).`,
    },
    {
      agent: 'Family Guidance Agent',
      taskDelegated: 'Evaluate household exposure limits and sensitive-group precautions.',
    },
    {
      agent: 'Sustainability Impact Agent',
      taskDelegated: 'Quantify daily CO2e & tailpipe PM2.5 reduction impact of cleaner transit.',
    },
  ];
  return {
    runId,
    userRequest,
    cityName: activeSnapshot.city.name,
    language,
    modelUsed: 'gemini-4-hydrogen',
    planRationale: `Fallback deterministic delegation after Stage 1 Planning error (${failureReason}). No fabricated AI planning summary was generated.`,
    planFailedReason: failureReason,
    planLatencyMs,
    planAttempts,
    delegations,
    stages: [
      {
        stage: 'User Request',
        executionMode: 'System Input',
        status: 'completed',
        summary: `Received objective for ${activeSnapshot.city.name} (${activeSnapshot.provenance} AQI ${activeSnapshot.aqi}).`,
        timestampIso: nowIso,
      },
      {
        stage: 'Orchestrator Planning',
        executionMode: 'Gemini AI',
        status: 'failed',
        summary: `Gemini planning halted (${failureReason}); direct deterministic delegation preserved domain tools.`,
        timestampIso: nowIso,
      },
      {
        stage: 'Agent Delegation',
        executionMode: 'Deterministic Tools',
        status: 'partial',
        summary: 'Directly dispatched all 5 specialized domain agents despite Stage 1 failure.',
        timestampIso: nowIso,
      },
    ],
    agentMessages: delegations.map((d, i) => ({
      id: `msg_fb_${runId}_${i}`,
      fromAgent: 'Direct Fallback Dispatcher',
      toAgent: d.agent,
      channelMode: 'Deterministic Handoff',
      messageType: 'delegation',
      payloadSummary: d.taskDelegated,
      timestampIso: nowIso,
    })),
    createdAtIso: nowIso,
  };
}

function buildTelemetryFromTools(
  agents: AgentExecutionRecord[],
  prev?: Partial<Record<AgentName | 'Final Synthesis Agent', AgentQuickTelemetry>>
): Partial<Record<AgentName | 'Final Synthesis Agent', AgentQuickTelemetry>> {
  const next: Partial<Record<AgentName | 'Final Synthesis Agent', AgentQuickTelemetry>> = {
    ...(prev ?? {}),
  };
  for (const rec of agents) {
    next[rec.agent] = {
      durationMs: rec.durationMs,
      attempts: Math.max(1, rec.retryCount + 1),
      lastRunIso: rec.completedAtIso,
      errorMessage: rec.status === 'failed' ? rec.errorMessage || rec.validationNote : undefined,
    };
  }
  return next;
}

function reconstructPendingSynthesis(run: OrchestrationResult, language: LanguageCode): PendingSynthesisPayload {
  const delegations = run.agents.map((a) => ({
    agent: a.agent,
    taskDelegated: a.taskDelegated,
  }));
  const preSynthesisStages = run.stages.filter((s) => s.stage !== 'Recommendation Synthesis');
  const planStages = preSynthesisStages.filter(
    (s) =>
      s.stage === 'User Request' ||
      s.stage === 'Orchestrator Planning' ||
      s.stage === 'Agent Delegation'
  );
  return {
    plan: {
      runId: run.runId,
      userRequest: run.userRequest,
      cityName: run.cityName,
      language,
      modelUsed: run.modelUsed,
      planRationale: run.planRationale,
      delegations,
      stages: planStages,
      agentMessages: run.agentMessages.filter((m) => m.messageType === 'delegation'),
      createdAtIso: run.createdAtIso,
    },
    toolsOutput: {
      agents: run.agents,
      toolLogs: run.toolLogs,
      agentMessages: run.agentMessages,
      stages: preSynthesisStages,
    },
  };
}

export function MultiAgentControlCenter({
  snapshot,
  familyGroups,
  geminiConfigured,
  language = 'en',
  workflowState,
  onUpdateWorkflowState,
}: MultiAgentControlCenterProps) {
  const isHi = language === 'hi';
  const [simulateFault, setSimulateFault] = useState(false);
  const [running, setRunning] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>('');
  const [retryingAgent, setRetryingAgent] = useState<AgentName | null>(null);
  const [runningSingleAgent, setRunningSingleAgent] = useState<AgentName | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | 'success' | 'error'>('all');
  const [expandedJsonAgents, setExpandedJsonAgents] = useState<Record<string, boolean>>({});
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const {
    userRequest,
    result,
    executionHistory,
    agentTaskStatuses,
    synthesisStatus,
    pendingSynthesis,
    errorMsg,
    quotaInfo,
    rateLimitTelemetry,
    singleAgentResult,
    singleAgentError,
    agentTelemetry,
  } = workflowState;

  const cityName = snapshot?.city.name ?? 'Delhi';

  function toggleAgentJson(agentKey: string) {
    setExpandedJsonAgents((prev) => ({ ...prev, [agentKey]: !prev[agentKey] }));
  }

  async function runSynthesisStep(
    plan: AgentPlanPayload,
    toolsOutput: PendingSynthesisPayload['toolsOutput'],
    activeSnapshot: CityAirSnapshot
  ) {
    setPhaseLabel(
      isHi
        ? 'चरण 6/6: अंतिम संश्लेषण एजेंट सत्यापित परिणामों को जोड़ रहा है...'
        : 'Stage 6/6: Final Synthesis Agent combining verified multi-agent outputs...'
    );
    const synthRes = await fetchJsonSafe<
      OrchestrationResult & { partialResult?: OrchestrationResult }
    >('/api/agents/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeoutMs: 65_000,
      retry: { maxRetries: 1, baseDelayMs: 700 },
      body: JSON.stringify({
        plan,
        toolsOutput,
        snapshot: activeSnapshot,
      }),
    });

    if (!synthRes.ok || !synthRes.data) {
      const isQuota = synthRes.status === 429 || synthRes.code === 'QUOTA_EXHAUSTED';
      const nextSynthStatus: AgentTaskStatus = isQuota ? '429_quota_exceeded' : 'failed';
      const failureSummary =
        synthRes.error || `Final Synthesis Agent failed (HTTP ${synthRes.status}).`;

      const partialFallback: OrchestrationResult =
        synthRes.data?.partialResult ??
        buildLocalPartialResult(plan, toolsOutput, activeSnapshot, failureSummary, nextSynthStatus);

      onUpdateWorkflowState((prev) => ({
        ...prev,
        result: partialFallback,
        executionHistory: upsertHistory(prev.executionHistory, partialFallback),
        synthesisStatus: nextSynthStatus,
        pendingSynthesis: { plan, toolsOutput },
        quotaInfo: isQuota
          ? { code: synthRes.code || 'QUOTA_EXHAUSTED', retryAfterSeconds: synthRes.retryAfterSeconds }
          : null,
        rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, synthRes.rateLimit, isQuota),
        agentTelemetry: {
          ...buildTelemetryFromTools(toolsOutput.agents, prev.agentTelemetry),
          'Final Synthesis Agent': {
            durationMs: synthRes.latencyMs,
            attempts: synthRes.attempts,
            lastRunIso: new Date().toISOString(),
            errorMessage: failureSummary,
          },
        },
        errorMsg: failureSummary,
      }));
      return;
    }

    const completedRun: OrchestrationResult = {
      ...synthRes.data,
      workflowStatus:
        synthRes.data.workflowStatus ??
        (synthRes.data.agents.some((a) => a.status === 'failed') || Boolean(plan.planFailedReason)
          ? 'partial'
          : 'completed'),
      synthesisStatus: 'success',
    };

    onUpdateWorkflowState((prev) => ({
      ...prev,
      pendingSynthesis: null,
      quotaInfo: null,
      rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, synthRes.rateLimit, false),
      errorMsg: null,
      synthesisStatus: 'success',
      result: completedRun,
      executionHistory: upsertHistory(prev.executionHistory, completedRun),
      agentTelemetry: {
        ...buildTelemetryFromTools(completedRun.agents, prev.agentTelemetry),
        'Final Synthesis Agent': {
          durationMs: completedRun.synthesizedBrief.durationMs ?? synthRes.latencyMs,
          attempts: completedRun.synthesizedBrief.attempts ?? synthRes.attempts ?? 1,
          lastRunIso: completedRun.createdAtIso,
        },
      },
    }));
  }

  async function handleRunOrchestrator() {
    if (!snapshot || !userRequest.trim() || running) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      onUpdateWorkflowState((prev) => ({
        ...prev,
        errorMsg:
          'Device is offline. Cannot reach server orchestrator; existing verified results remain preserved.',
      }));
      return;
    }

    setRunning(true);
    onUpdateWorkflowState((prev) => ({
      ...prev,
      errorMsg: null,
      quotaInfo: null,
      agentTaskStatuses: createUniformAgentStatuses('pending'),
      synthesisStatus: 'pending',
    }));

    try {
      // Phase 1: Gemini AI Orchestrator Planning & Delegation
      setPhaseLabel(
        isHi
          ? 'चरण 1–3/6: Gemini AI ऑर्केस्ट्रेटर योजना और एजेंट डेलिगेशन...'
          : 'Stage 1–3/6: Invoking Gemini AI Orchestrator Planning & Agent Delegation...'
      );
      const planRes = await fetchJsonSafe<AgentPlanPayload>('/api/agents/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 65_000,
        retry: { maxRetries: 1, baseDelayMs: 700 },
        body: JSON.stringify({
          userRequest: userRequest.trim(),
          snapshot,
          familyGroups,
          language,
        }),
      });

      // Handle offline / network down cleanly without wiping preserved results
      if (planRes.isOffline || (planRes.status === 0 && typeof navigator !== 'undefined' && !navigator.onLine)) {
        setIsOffline(true);
        onUpdateWorkflowState((prev) => ({
          ...prev,
          agentTaskStatuses: prev.result ? deriveStatusesFromAgentRecords(prev.result.agents) : createUniformAgentStatuses('failed'),
          synthesisStatus: prev.result ? prev.synthesisStatus : 'failed',
          errorMsg: planRes.error || 'Device went offline during Stage 1 Planning.',
        }));
        return;
      }

      const planFailed = !planRes.ok || !planRes.data;
      const isPlanQuota = planRes.status === 429 || planRes.code === 'QUOTA_EXHAUSTED';
      const isPlanAuthError =
        planRes.code === 'API_KEY_MISSING' ||
        planRes.code === 'API_KEY_INVALID' ||
        planRes.status === 401 ||
        planRes.status === 403;

      // Never cascade a Stage 1 Gemini error to kill all 5 deterministic domain agents!
      const effectivePlan: AgentPlanPayload = planRes.ok && planRes.data
        ? planRes.data
        : buildClientFallbackPlan(
            userRequest.trim(),
            snapshot,
            language,
            planRes.error || `Planning stage failed (HTTP ${planRes.status}).`,
            planRes.latencyMs,
            planRes.attempts
          );

      if (!planFailed) {
        onUpdateWorkflowState((prev) => ({
          ...prev,
          rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, planRes.rateLimit, false),
        }));
      }

      // Phase 2: Deterministic Tool Execution + Agent-to-Agent Handoffs + Validation
      setPhaseLabel(
        isHi
          ? 'चरण 4–5/6: 5 डिटरमिनिस्टिक एजेंट टूल्स और सत्यापन...'
          : planFailed
            ? 'Stage 4–5/6: Planning degraded — running 5 Deterministic Agent Tools directly...'
            : 'Stage 4–5/6: Executing 5 Deterministic Agent Tools & A2A Handoff Validation...'
      );
      const toolsRes = await fetchJsonSafe<PendingSynthesisPayload['toolsOutput']>(
        '/api/agents/execute-tools',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          timeoutMs: 15_000,
          retry: { maxRetries: 2, baseDelayMs: 500 },
          body: JSON.stringify({
            plan: effectivePlan,
            snapshot,
            familyGroups,
            simulateFaultAgent: simulateFault ? 'Location Intelligence Agent' : null,
          }),
        }
      );

      if (!toolsRes.ok || !toolsRes.data) {
        const isToolsOffline = Boolean(toolsRes.isOffline);
        if (isToolsOffline) setIsOffline(true);
        const isQuota = toolsRes.status === 429 || toolsRes.code === 'QUOTA_EXHAUSTED';
        onUpdateWorkflowState((prev) => ({
          ...prev,
          agentTaskStatuses: createUniformAgentStatuses(isQuota ? '429_quota_exceeded' : 'failed'),
          synthesisStatus: isQuota ? '429_quota_exceeded' : 'failed',
          rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, toolsRes.rateLimit, isQuota),
          errorMsg: toolsRes.error || `Tool execution stage failed (HTTP ${toolsRes.status}).`,
        }));
        return;
      }

      const toolsData = toolsRes.data;
      const nextAgentStatuses = deriveStatusesFromAgentRecords(toolsData.agents, 'pending');
      const nextTelemetry = buildTelemetryFromTools(toolsData.agents, agentTelemetry);

      // If Stage 1 failed due to 429 quota or missing/invalid API key, preserve 5 domain tools without wasting a doomed Synthesis call
      if (planFailed && (isPlanQuota || isPlanAuthError)) {
        const nextSynthStatus: AgentTaskStatus = isPlanQuota ? '429_quota_exceeded' : 'failed';
        const failureSummary =
          planRes.error || `Orchestrator Planning failed (HTTP ${planRes.status}).`;
        const partialPreserved = buildLocalPartialResult(
          effectivePlan,
          toolsData,
          snapshot,
          `${failureSummary} All ${toolsData.agents.filter((a) => a.status === 'completed').length}/5 deterministic domain tools executed and remain preserved.`,
          nextSynthStatus,
          'Orchestrator Planning'
        );

        onUpdateWorkflowState((prev) => ({
          ...prev,
          agentTaskStatuses: nextAgentStatuses,
          synthesisStatus: nextSynthStatus,
          pendingSynthesis: { plan: effectivePlan, toolsOutput: toolsData },
          quotaInfo: isPlanQuota
            ? { code: planRes.code || 'QUOTA_EXHAUSTED', retryAfterSeconds: planRes.retryAfterSeconds }
            : null,
          rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, planRes.rateLimit, isPlanQuota),
          agentTelemetry: {
            ...nextTelemetry,
            'Final Synthesis Agent': {
              durationMs: planRes.latencyMs,
              attempts: planRes.attempts,
              lastRunIso: new Date().toISOString(),
              errorMessage: failureSummary,
            },
          },
          result: partialPreserved,
          executionHistory: upsertHistory(prev.executionHistory, partialPreserved),
          errorMsg: `${failureSummary} (5/5 deterministic agent tools preserved — use Retry Synthesis Only to complete Stage 6.)`,
        }));
        return;
      }

      const provisionalPartial = buildLocalPartialResult(
        effectivePlan,
        toolsData,
        snapshot,
        planFailed
          ? `Stage 1 Planning degraded (${planRes.error}); attempting Final Synthesis with preserved domain tools.`
          : 'Stage 6/6 Final Synthesis pending or awaiting recovery.',
        'pending',
        planFailed ? 'Orchestrator Planning' : undefined
      );

      // Immediately store partial Phase 1+2 state so any network/quota drop in Phase 3 preserves verified tools
      onUpdateWorkflowState((prev) => ({
        ...prev,
        agentTaskStatuses: nextAgentStatuses,
        synthesisStatus: 'pending',
        pendingSynthesis: { plan: effectivePlan, toolsOutput: toolsData },
        rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, toolsRes.rateLimit, false),
        agentTelemetry: nextTelemetry,
        result: provisionalPartial,
        executionHistory: upsertHistory(prev.executionHistory, provisionalPartial),
      }));

      // Phase 3: Final Synthesis Agent via Gemini AI
      await runSynthesisStep(effectivePlan, toolsData, snapshot);
    } finally {
      setRunning(false);
      setPhaseLabel('');
    }
  }

  async function handleRetrySynthesisOnly() {
    if (!snapshot || running) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      onUpdateWorkflowState((prev) => ({
        ...prev,
        errorMsg: 'Device is offline. Cannot execute Final Synthesis Agent until reconnected.',
      }));
      return;
    }

    setRunning(true);
    onUpdateWorkflowState((prev) => ({
      ...prev,
      errorMsg: null,
      quotaInfo: null,
      synthesisStatus: 'pending',
    }));

    try {
      let effectivePending =
        pendingSynthesis ?? (result ? reconstructPendingSynthesis(result, language) : null);

      // Allow independent Final Synthesis execution even before a full workflow has run
      if (!effectivePending) {
        setPhaseLabel(
          isHi
            ? 'अंतिम संश्लेषण के लिए 5 डोमेन टूल्स एकत्र किए जा रहे हैं...'
            : 'Gathering 5 verified domain tool outputs for independent Final Synthesis...'
        );
        const directPlan = buildClientFallbackPlan(
          userRequest.trim() || PRESET_REQUESTS[0],
          snapshot,
          language,
          'Independent Final Synthesis execution requested directly.'
        );
        directPlan.planFailedReason = undefined;
        directPlan.stages = directPlan.stages.map((s) =>
          s.stage === 'Orchestrator Planning'
            ? {
                ...s,
                status: 'completed',
                summary: 'Skipped directly to verified deterministic delegation for independent synthesis.',
              }
            : s.stage === 'Agent Delegation'
              ? { ...s, status: 'completed', summary: 'Dispatched 5 domain tools for synthesis input.' }
              : s
        );

        const toolsRes = await fetchJsonSafe<PendingSynthesisPayload['toolsOutput']>(
          '/api/agents/execute-tools',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            timeoutMs: 15_000,
            retry: { maxRetries: 2, baseDelayMs: 500 },
            body: JSON.stringify({
              plan: directPlan,
              snapshot,
              familyGroups,
              simulateFaultAgent: simulateFault ? 'Location Intelligence Agent' : null,
            }),
          }
        );

        if (!toolsRes.ok || !toolsRes.data) {
          onUpdateWorkflowState((prev) => ({
            ...prev,
            synthesisStatus: 'failed',
            errorMsg: toolsRes.error || 'Failed to gather deterministic tool outputs for synthesis.',
          }));
          return;
        }
        effectivePending = { plan: directPlan, toolsOutput: toolsRes.data };
        onUpdateWorkflowState((prev) => ({
          ...prev,
          agentTaskStatuses: deriveStatusesFromAgentRecords(toolsRes.data!.agents),
          pendingSynthesis: effectivePending,
          agentTelemetry: buildTelemetryFromTools(toolsRes.data!.agents, prev.agentTelemetry),
        }));
      }

      await runSynthesisStep(effectivePending.plan, effectivePending.toolsOutput, snapshot);
    } finally {
      setRunning(false);
      setPhaseLabel('');
    }
  }

  async function handleRunSingleAgent(agentName: AgentName) {
    if (!snapshot || runningSingleAgent) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const offlineMsg = `Device is offline. Cannot run ${agentName}.`;
      onUpdateWorkflowState((prev) => ({
        ...prev,
        singleAgentResult: null,
        singleAgentError: {
          agent: agentName,
          message: offlineMsg,
          status: 'failed',
          timestampIso: new Date().toISOString(),
        },
        agentTelemetry: {
          ...(prev.agentTelemetry ?? {}),
          [agentName]: {
            ...(prev.agentTelemetry?.[agentName] ?? {}),
            lastRunIso: new Date().toISOString(),
            errorMessage: offlineMsg,
          },
        },
        errorMsg: offlineMsg,
      }));
      return;
    }

    setRunningSingleAgent(agentName);
    onUpdateWorkflowState((prev) => ({
      ...prev,
      errorMsg: null,
      singleAgentError: null,
      agentTaskStatuses: { ...prev.agentTaskStatuses, [agentName]: 'pending' },
    }));

    try {
      const res = await fetchJsonSafe<{
        record: AgentExecutionRecord;
        toolLog: ToolExecutionLog;
      }>('/api/agents/run-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 15_000,
        retry: { maxRetries: 2, baseDelayMs: 450 },
        body: JSON.stringify({
          agent: agentName,
          taskDelegated: userRequest.trim(),
          snapshot,
          familyGroups,
        }),
      });

      if (!res.ok || !res.data) {
        if (res.isOffline) setIsOffline(true);
        const isQuota = res.status === 429 || res.code === 'QUOTA_EXHAUSTED';
        const failStatus: AgentTaskStatus = isQuota ? '429_quota_exceeded' : 'failed';
        const errText = res.error || `Independent run for ${agentName} failed (HTTP ${res.status}).`;
        onUpdateWorkflowState((prev) => ({
          ...prev,
          singleAgentResult: null,
          singleAgentError: {
            agent: agentName,
            message: errText,
            status: failStatus,
            timestampIso: new Date().toISOString(),
          },
          agentTaskStatuses: {
            ...prev.agentTaskStatuses,
            [agentName]: failStatus,
          },
          agentTelemetry: {
            ...(prev.agentTelemetry ?? {}),
            [agentName]: {
              durationMs: res.latencyMs,
              attempts: res.attempts,
              lastRunIso: new Date().toISOString(),
              errorMessage: errText,
            },
          },
          quotaInfo: isQuota
            ? { code: res.code || 'QUOTA_EXHAUSTED', retryAfterSeconds: res.retryAfterSeconds }
            : prev.quotaInfo,
          rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, res.rateLimit, isQuota),
          errorMsg: errText,
        }));
        return;
      }

      const nextStatus: AgentTaskStatus =
        res.data.record.status === 'failed' ? 'failed' : 'success';
      const rec = res.data.record;
      onUpdateWorkflowState((prev) => ({
        ...prev,
        singleAgentError: null,
        agentTaskStatuses: { ...prev.agentTaskStatuses, [agentName]: nextStatus },
        agentTelemetry: {
          ...(prev.agentTelemetry ?? {}),
          [agentName]: {
            durationMs: rec.durationMs,
            attempts: res.attempts ?? 1,
            lastRunIso: rec.completedAtIso,
          },
        },
        rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, res.rateLimit, false),
        singleAgentResult: res.data ?? null,
      }));
    } finally {
      setRunningSingleAgent(null);
    }
  }

  async function handleRetryAgent(agentName: AgentName) {
    if (!result || !snapshot || retryingAgent) {
      if (!result && snapshot) {
        await handleRunSingleAgent(agentName);
      }
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      onUpdateWorkflowState((prev) => ({
        ...prev,
        errorMsg: `Device is offline. Cannot retry ${agentName} until reconnected; existing outputs remain preserved.`,
      }));
      return;
    }

    setRetryingAgent(agentName);
    onUpdateWorkflowState((prev) => ({
      ...prev,
      errorMsg: null,
      quotaInfo: null,
      agentTaskStatuses: { ...prev.agentTaskStatuses, [agentName]: 'pending' },
    }));

    try {
      const res = await fetchJsonSafe<
        OrchestrationResult & { partialResult?: OrchestrationResult }
      >('/api/agents/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 65_000,
        retry: { maxRetries: 1, baseDelayMs: 600 },
        body: JSON.stringify({
          previousRun: result,
          agentToRetry: agentName,
          snapshot,
          familyGroups,
        }),
      });

      if (!res.ok || !res.data) {
        if (res.isOffline) setIsOffline(true);
        const isQuota = res.status === 429 || res.code === 'QUOTA_EXHAUSTED';
        const nextSynthStatus: AgentTaskStatus = isQuota ? '429_quota_exceeded' : 'failed';
        const errText = res.error || `Retry failed (HTTP ${res.status}).`;

        if (res.data?.partialResult) {
          const partial = {
            ...res.data.partialResult,
            workflowStatus: 'partial' as const,
            synthesisStatus: nextSynthStatus,
          };
          onUpdateWorkflowState((prev) => ({
            ...prev,
            result: partial,
            executionHistory: upsertHistory(prev.executionHistory, partial),
            agentTaskStatuses: deriveStatusesFromAgentRecords(partial.agents),
            synthesisStatus: nextSynthStatus,
            pendingSynthesis: reconstructPendingSynthesis(partial, language),
            agentTelemetry: {
              ...buildTelemetryFromTools(partial.agents, prev.agentTelemetry),
              'Final Synthesis Agent': {
                durationMs: res.latencyMs,
                attempts: res.attempts,
                lastRunIso: new Date().toISOString(),
                errorMessage: errText,
              },
            },
            quotaInfo: isQuota
              ? { code: res.code || 'QUOTA_EXHAUSTED', retryAfterSeconds: res.retryAfterSeconds }
              : null,
            rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, res.rateLimit, isQuota),
            errorMsg: `${errText} (${agentName} tool output was recovered and preserved locally.)`,
          }));
        } else {
          onUpdateWorkflowState((prev) => ({
            ...prev,
            agentTaskStatuses: {
              ...prev.agentTaskStatuses,
              [agentName]: isQuota ? '429_quota_exceeded' : 'failed',
            },
            synthesisStatus: nextSynthStatus,
            agentTelemetry: {
              ...(prev.agentTelemetry ?? {}),
              [agentName]: {
                durationMs: res.latencyMs,
                attempts: res.attempts,
                lastRunIso: new Date().toISOString(),
                errorMessage: errText,
              },
            },
            quotaInfo: isQuota
              ? { code: res.code || 'QUOTA_EXHAUSTED', retryAfterSeconds: res.retryAfterSeconds }
              : null,
            rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, res.rateLimit, isQuota),
            errorMsg: errText,
          }));
        }
        return;
      }

      const recoveredRun: OrchestrationResult = {
        ...res.data,
        workflowStatus:
          res.data.workflowStatus ??
          (res.data.agents.some((a) => a.status === 'failed') ? 'partial' : 'completed'),
        synthesisStatus: 'success',
      };

      onUpdateWorkflowState((prev) => ({
        ...prev,
        pendingSynthesis: null,
        errorMsg: null,
        quotaInfo: null,
        rateLimitTelemetry: mergeRateLimitTelemetry(prev.rateLimitTelemetry, res.rateLimit, false),
        result: recoveredRun,
        executionHistory: upsertHistory(prev.executionHistory, recoveredRun),
        agentTaskStatuses: deriveStatusesFromAgentRecords(recoveredRun.agents),
        agentTelemetry: {
          ...buildTelemetryFromTools(recoveredRun.agents, prev.agentTelemetry),
          'Final Synthesis Agent': {
            durationMs: recoveredRun.synthesizedBrief.durationMs ?? res.latencyMs,
            attempts: recoveredRun.synthesizedBrief.attempts ?? res.attempts ?? 1,
            lastRunIso: new Date().toISOString(),
          },
        },
        synthesisStatus: 'success',
      }));
    } finally {
      setRetryingAgent(null);
    }
  }

  function handleRestoreHistoryRun(entry: OrchestrationResult) {
    const isPartial = entry.workflowStatus === 'partial' || entry.synthesisStatus !== 'success';
    onUpdateWorkflowState((prev) => ({
      ...prev,
      result: entry,
      agentTaskStatuses: deriveStatusesFromAgentRecords(entry.agents),
      synthesisStatus:
        entry.synthesisStatus ??
        (entry.stages.find((s) => s.stage === 'Recommendation Synthesis')?.status === 'completed'
          ? 'success'
          : 'failed'),
      pendingSynthesis: isPartial ? reconstructPendingSynthesis(entry, language) : null,
      errorMsg: isPartial
        ? entry.synthesizedBrief.summary || 'Restored partial workflow — use Retry Synthesis Only to complete Stage 6.'
        : null,
      quotaInfo:
        entry.synthesisStatus === '429_quota_exceeded'
          ? { code: 'QUOTA_EXHAUSTED' }
          : null,
    }));
  }

  function handleClearHistory() {
    onUpdateWorkflowState((prev) => ({
      ...prev,
      executionHistory: [],
    }));
  }

  const filteredToolLogs =
    result?.toolLogs.filter((l) => (logFilter === 'all' ? true : l.status === logFilter)) ?? [];

  const maxAgentLatency = result
    ? Math.max(10, ...result.agents.map((a) => Math.max(1, a.durationMs)))
    : 100;

  const canRetrySynthesis = Boolean(pendingSynthesis || (result && synthesisStatus !== 'success'));

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <section className="bw-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>{isHi ? 'व्याख्यात्मक Gemini ऑर्केस्ट्रेटर' : 'Explainable Gemini Orchestrator'}</span>
              <span aria-hidden="true">·</span>
              <span>5 Specialized Agents + Final Synthesis Agent</span>
              <span aria-hidden="true">·</span>
              <span>{cityName}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              {isHi ? 'मल्टी-एजेंट AI मिशन कंट्रोल' : 'Multi-Agent AI Control Center'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-3xl">
              {isHi
                ? '6-चरणीय निष्पादन पाइपलाइन, एजेंट टाइमलाइन, टूल लॉग्स और विफलता पुनर्प्राप्ति के साथ 5 विशेष एजेंटों का समन्वय।'
                : 'Coordinates Air Intelligence, Location Intelligence, Lifestyle Recommendation, Family Guidance, and Sustainability Impact agents through an inspectable 6-stage execution pipeline.'}
            </p>
          </div>
          {snapshot && <ProvenanceBadge provenance={snapshot.provenance} />}
        </div>

        {/* Honest Simulation Disclosure */}
        <div className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 flex items-start gap-2.5 text-xs text-slate-300">
          <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-white">{isHi ? 'आर्किटेक्चर पारदर्शिता:' : 'Architecture Honesty:'}</strong>{' '}
            {isHi
              ? 'ऑर्केस्ट्रेटर प्लानिंग और अंतिम संश्लेषण वास्तविक Gemini API कॉल चलाते हैं, जबकि 5 एजेंट इस सत्र में पारदर्शी डिटरमिनिस्टिक स्थानीय टूल्स चलाते हैं।'
              : 'Orchestrator Planning and Final Synthesis Agent execute real Gemini API calls, while the 5 specialized agents execute Deterministic Local Tools within this session (not autonomous background daemons).'}
          </div>
        </div>

        {/* Scenario Input & Controls */}
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {PRESET_REQUESTS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  onUpdateWorkflowState((prev) => ({ ...prev, userRequest: preset }))
                }
                className={`px-3 py-1.5 rounded-lg border text-xs transition-colors text-left ${
                  userRequest === preset
                    ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200 font-semibold'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={userRequest}
              onChange={(e) =>
                onUpdateWorkflowState((prev) => ({ ...prev, userRequest: e.target.value }))
              }
              placeholder={
                isHi
                  ? 'ऑर्केस्ट्रेटर के लिए एक पर्यावरणीय योजना लक्ष्य दर्ज करें...'
                  : 'Enter an environmental planning objective for the orchestrator...'
              }
              aria-label="Orchestrator planning objective"
              className="flex-1 h-12 px-4 rounded-xl border border-slate-700 bg-slate-900 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={handleRunOrchestrator}
              disabled={running || !snapshot || !userRequest.trim()}
              className="h-12 px-6 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-bold hover:brightness-110 transition-all inline-flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              {running
                ? isHi ? 'एजेंट्स चल रहे हैं...' : 'Orchestrating Agents...'
                : isHi ? 'वर्कफ़्लो चलाएं' : 'Execute Workflow'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={simulateFault}
                onChange={(e) => setSimulateFault(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
              <span>
                {isHi
                  ? 'Location Intelligence Agent में त्रुटि का परीक्षण करें (पुनर्प्राप्ति जांच)'
                  : 'Inject fault in Location Intelligence Agent (test error handling & retry recovery)'}
              </span>
            </label>

            {!geminiConfigured && (
              <span className="text-amber-300 font-semibold">
                Gemini API key missing in Secrets — execution will surface an explicit error.
              </span>
            )}
          </div>
        </div>

        {/* Real-Time API Request Quota & x-ratelimit-remaining Indicator */}
        <ApiQuotaIndicator
          telemetry={rateLimitTelemetry ?? null}
          quotaInfo={quotaInfo}
          isHi={isHi}
        />

        {/* Independent Single-Agent Execution Bar + 5 Specialized Agents + Final Synthesis Status */}
        <div className="pt-4 border-t border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-cyan-400" />
              {isHi
                ? 'किसी भी विशेषज्ञ एजेंट को स्वतंत्र रूप से चलाएं'
                : 'Run Any Specialized Agent Independently (Deterministic Tool Inspection)'}
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
              <span>
                {Object.values(agentTaskStatuses).filter((s) => s === 'success').length}/5 domain success
              </span>
              <span>·</span>
              <span>Synthesis: {synthesisStatus}</span>
              {Object.values(agentTaskStatuses).some((s) => s === '429_quota_exceeded') && (
                <span className="text-amber-300 font-semibold">
                  · {Object.values(agentTaskStatuses).filter((s) => s === '429_quota_exceeded').length} quota-limited
                </span>
              )}
              {Object.values(agentTaskStatuses).some((s) => s === 'failed') && (
                <span className="text-red-300 font-semibold">
                  · {Object.values(agentTaskStatuses).filter((s) => s === 'failed').length} failed
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
            {ALL_AGENTS.map((item) => {
              const taskStatus = agentTaskStatuses[item.agent];
              const isActivelyRunning =
                runningSingleAgent === item.agent ||
                retryingAgent === item.agent ||
                (running && taskStatus === 'pending');
              const styleCfg = AGENT_STATUS_STYLES[taskStatus];
              const tel = agentTelemetry?.[item.agent];
              const recInResult = result?.agents.find((a) => a.agent === item.agent);
              const displayMs = tel?.durationMs ?? recInResult?.durationMs;
              const displayErr = tel?.errorMessage ?? recInResult?.errorMessage;
              const hasFailed = taskStatus === 'failed' || taskStatus === '429_quota_exceeded';

              return (
                <div
                  key={item.agent}
                  aria-label={`${item.agent} — ${styleCfg.enLabel}`}
                  className={`p-3 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${styleCfg.cardClass}`}
                >
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-white leading-snug">{item.agent}</p>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      {runningSingleAgent === item.agent
                        ? 'Running tool...'
                        : retryingAgent === item.agent
                          ? 'Retrying...'
                          : item.scope}
                    </p>
                    {(typeof displayMs === 'number' || typeof tel?.attempts === 'number') && (
                      <p className="text-[10px] font-mono tabular-nums text-cyan-300/90">
                        {typeof displayMs === 'number' ? `${displayMs} ms` : '—'}
                        {typeof tel?.attempts === 'number' && tel.attempts > 1 ? ` · ${tel.attempts}x` : ''}
                      </p>
                    )}
                    {displayErr && (
                      <p className="text-[10px] text-red-300 line-clamp-2" title={displayErr}>
                        {displayErr}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-1">
                      <AgentStatusIndicator
                        status={taskStatus}
                        isHi={isHi}
                        active={isActivelyRunning}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!snapshot || runningSingleAgent !== null || retryingAgent !== null}
                        onClick={() => handleRunSingleAgent(item.agent)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg border border-slate-700 bg-slate-900/90 text-[10px] font-semibold text-slate-200 hover:border-cyan-400 disabled:opacity-40"
                      >
                        <Play className="w-2.5 h-2.5" />
                        Run
                      </button>
                      {hasFailed && (
                        <button
                          type="button"
                          disabled={!snapshot || runningSingleAgent !== null || retryingAgent !== null}
                          onClick={() =>
                            result && recInResult?.status === 'failed'
                              ? handleRetryAgent(item.agent)
                              : handleRunSingleAgent(item.agent)
                          }
                          className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-red-600 text-white text-[10px] font-semibold hover:bg-red-500 disabled:opacity-40"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Retry
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* 6th Status Card: Final Synthesis Agent */}
            {(() => {
              const synthTel = agentTelemetry?.['Final Synthesis Agent'];
              const synthMs = synthTel?.durationMs ?? result?.synthesizedBrief?.durationMs;
              const synthAttempts = synthTel?.attempts ?? result?.synthesizedBrief?.attempts;
              const synthErr = synthTel?.errorMessage;
              const synthFailed = synthesisStatus === 'failed' || synthesisStatus === '429_quota_exceeded';

              return (
                <div
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${AGENT_STATUS_STYLES[synthesisStatus].cardClass}`}
                >
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-white leading-snug">
                      Final Synthesis Agent
                    </p>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Gemini Stage 6 action synthesis
                    </p>
                    {(typeof synthMs === 'number' || typeof synthAttempts === 'number') && (
                      <p className="text-[10px] font-mono tabular-nums text-cyan-300/90">
                        {typeof synthMs === 'number' ? `${synthMs} ms` : '—'}
                        {typeof synthAttempts === 'number' ? ` · ${synthAttempts} attempt${synthAttempts === 1 ? '' : 's'}` : ''}
                      </p>
                    )}
                    {synthErr && (
                      <p className="text-[10px] text-red-300 line-clamp-2" title={synthErr}>
                        {synthErr}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between gap-1">
                      <AgentStatusIndicator
                        status={synthesisStatus}
                        isHi={isHi}
                        active={running && synthesisStatus === 'pending'}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!snapshot || running}
                      onClick={handleRetrySynthesisOnly}
                      className={`w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold disabled:opacity-40 ${
                        synthFailed
                          ? 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                          : 'border border-slate-700 bg-slate-900/90 text-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      {synthFailed ? 'Retry Synthesis' : 'Run Synthesis'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </section>

      {isOffline && (
        <div
          role="status"
          className="bw-card rounded-2xl p-4 border-amber-500/40 bg-amber-500/15 flex items-center gap-3 text-xs text-amber-100"
        >
          <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
          <span>
            {isHi
              ? 'आपका डिवाइस ऑफ़लाइन है। पिछले सत्यापित एजेंट परिणाम सुरक्षित हैं; पुनः कनेक्ट होने पर फिर प्रयास करें।'
              : 'Network Offline Detected: Live Gemini & API requests cannot complete while offline. Any previously verified outputs and execution history remain safely preserved.'}
          </span>
        </div>
      )}

      {/* Execution History Inspector */}
      {executionHistory.length > 0 && (
        <section className="bw-card rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-sm font-bold text-white">
                {isHi ? 'निष्पादन इतिहास (पृष्ठ बदलने पर भी सुरक्षित)' : 'Execution History (Preserved Across Navigation)'}
              </h2>
            </div>
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-[11px] font-semibold text-slate-300 hover:border-red-500/50 hover:text-red-300"
            >
              <Trash2 className="w-3 h-3" />
              {isHi ? 'इतिहास साफ करें' : 'Clear History'}
            </button>
          </div>
          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
            {executionHistory.map((item) => {
              const isSelected = result?.runId === item.runId;
              const isPartial =
                item.workflowStatus === 'partial' || item.synthesisStatus !== 'success';
              return (
                <button
                  key={item.runId}
                  type="button"
                  onClick={() => handleRestoreHistoryRun(item)}
                  className={`min-w-[210px] max-w-[250px] text-left p-3 rounded-xl border transition-colors shrink-0 ${
                    isSelected
                      ? 'border-cyan-400 bg-cyan-500/15'
                      : 'border-slate-800 bg-slate-900/70 hover:border-cyan-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                    <span className="text-slate-400">{item.runId}</span>
                    <span
                      className={`font-bold uppercase ${
                        item.workflowStatus === 'failed'
                          ? 'text-red-300'
                          : isPartial
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      {item.workflowStatus === 'failed'
                        ? 'Failed'
                        : isPartial
                          ? 'Partial Preserved'
                          : 'Completed'}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-white mt-1 truncate">
                    {item.cityName}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{item.userRequest}</p>
                  <p className="text-[10px] font-mono text-slate-500 mt-1 tabular-nums">
                    {new Date(item.createdAtIso).toLocaleTimeString()} ·{' '}
                    {item.agents.filter((a) => a.status === 'completed').length}/5 tools ·{' '}
                    {item.totalDurationMs} ms
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="bw-card rounded-2xl p-4 border-red-500/40 bg-red-500/15 flex flex-wrap items-start justify-between gap-3 text-sm text-red-100"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-white">
                {quotaInfo?.code === 'QUOTA_EXHAUSTED'
                  ? 'Gemini 429 QUOTA_EXHAUSTED (No Fake Output Shown)'
                  : 'Orchestration Error (No Fake Output Shown)'}
              </p>
              <p className="text-xs mt-0.5 text-red-100">{errorMsg}</p>
              {result && (
                <p className="text-[11px] font-medium text-amber-200 mt-1">
                  Verified domain agent outputs and execution history remain preserved below.
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canRetrySynthesis && (
              <button
                type="button"
                onClick={handleRetrySynthesisOnly}
                disabled={running || !snapshot}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Synthesis Only
              </button>
            )}
            <button
              type="button"
              onClick={handleRunOrchestrator}
              disabled={running || !snapshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry Workflow
            </button>
          </div>
        </div>
      )}

      {/* Standalone Agent Error Panel */}
      {singleAgentError && (
        <section className="bw-card rounded-2xl p-5 border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-red-300 shrink-0" />
              <h2 className="font-display text-sm font-bold text-white">
                Standalone Run Failed: {singleAgentError.agent}
              </h2>
            </div>
            <p className="text-xs text-red-200">{singleAgentError.message}</p>
          </div>
          <button
            type="button"
            disabled={!snapshot || runningSingleAgent !== null}
            onClick={() => handleRunSingleAgent(singleAgentError.agent)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry {singleAgentError.agent}
          </button>
        </section>
      )}

      {/* Standalone Agent Output Card */}
      {singleAgentResult && (
        <section className="bw-card rounded-2xl p-5 border-emerald-500/35 bg-emerald-500/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-white">
                Standalone Verification: {singleAgentResult.record.agent}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300">
              <span>Deterministic Tool: {singleAgentResult.toolLog.toolName}</span>
              <span aria-hidden="true">·</span>
              <span>{singleAgentResult.record.durationMs} ms</span>
              <button
                type="button"
                disabled={!snapshot || runningSingleAgent !== null}
                onClick={() => handleRunSingleAgent(singleAgentResult.record.agent)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-500/40 bg-slate-900 text-emerald-200 font-sans text-[10px] font-semibold hover:border-cyan-400 ml-1"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Run Again
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-slate-900/80 rounded-xl p-3 border border-slate-800">
              <span className="font-semibold text-slate-400 block mb-1">Defined Input</span>
              <span className="font-mono text-[11px] text-cyan-200">{singleAgentResult.record.inputSummary}</span>
            </div>
            <div className="bg-slate-900/80 rounded-xl p-3 border border-slate-800">
              <span className="font-semibold text-slate-400 block mb-1">Verified Output</span>
              <span className="text-slate-100">{singleAgentResult.record.outputSummary}</span>
            </div>
            <div className="bg-slate-900/80 rounded-xl p-3 border border-slate-800">
              <span className="font-semibold text-slate-400 block mb-1">Validation &amp; Provenance</span>
              <span
                className={
                  singleAgentResult.record.validationStatus === 'verified'
                    ? 'text-emerald-300 font-medium'
                    : 'text-amber-300 font-medium'
                }
              >
                {singleAgentResult.record.validationNote}
              </span>
            </div>
          </div>
        </section>
      )}

      {!result && !running && !errorMsg && (
        <div className="bw-card rounded-2xl p-10 text-center space-y-2">
          <Cpu className="w-8 h-8 text-cyan-400 mx-auto" />
          <h2 className="font-display text-base font-bold text-white">
            Ready to Orchestrate 5 Specialized Agents + Final Synthesis Agent
          </h2>
          <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
            Click <strong className="text-white">Execute Workflow</strong> above to run Gemini planning, deterministic tool execution, agent-to-agent handoffs, provenance validation, and Final Synthesis for {cityName}.
          </p>
        </div>
      )}

      {running && (
        <div className="bw-card rounded-2xl p-8 text-center space-y-2" aria-live="polite">
          <p className="font-display text-sm font-bold text-white">
            Running 6-Stage Multi-Agent Workflow for {cityName}...
          </p>
          <p className="text-xs text-cyan-300 font-medium">
            {phaseLabel || 'Invoking Gemini Orchestrator Planning → Deterministic Tool Calls → Validation → Synthesis'}
          </p>
        </div>
      )}

      {result && !running && (
        <div className="space-y-6">
          {/* 6-Stage Explainable Pipeline */}
          <section className="bw-card rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  {isHi ? 'व्याख्यात्मक 6-चरणीय निष्पादन पाइपलाइन' : 'Explainable Execution Pipeline'}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                    result.workflowStatus === 'partial' || synthesisStatus !== 'success'
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                      : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  }`}
                >
                  {result.workflowStatus === 'partial' || synthesisStatus !== 'success'
                    ? 'Partial Preserved'
                    : 'Completed'}
                </span>
              </div>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                Run {result.runId} · {result.totalDurationMs} ms · {result.modelUsed}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {result.stages.map((st, idx) => (
                <div
                  key={st.stage}
                  className={`p-3.5 rounded-xl border ${
                    st.status === 'completed'
                      ? 'bg-emerald-500/10 border-emerald-500/30'
                      : st.status === 'failed'
                        ? 'bg-red-500/15 border-red-500/35'
                        : 'bg-amber-500/15 border-amber-500/35'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span>0{idx + 1}</span>
                    <span className="font-semibold uppercase text-slate-200">{st.status}</span>
                  </div>
                  <p className="text-xs font-bold text-white mt-1">{st.stage}</p>
                  <p className="text-[10px] font-semibold text-cyan-300 mt-0.5">{st.executionMode}</p>
                  <p className="text-[11px] text-slate-300 mt-1 leading-snug">{st.summary}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Execution Timeline & Latency Breakdown */}
          <section className="bw-card rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock3 className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-bold text-white">
                  {isHi ? 'एजेंट निष्पादन टाइमलाइन और विलंबता' : 'Agent Execution Timeline & Latency Breakdown'}
                </h2>
              </div>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                Total Workflow: {result.totalDurationMs} ms (incl. Gemini API Planning + Synthesis)
              </span>
            </div>

            <div className="space-y-2.5 tabular-nums">
              {result.agents.map((ag) => {
                const widthPct = Math.max(8, Math.round((Math.max(1, ag.durationMs) / maxAgentLatency) * 100));
                const taskStatus = agentTaskStatuses[ag.agent];
                const statusBarClass =
                  taskStatus === 'failed'
                    ? 'bg-red-500'
                    : taskStatus === '429_quota_exceeded'
                      ? 'bg-amber-500'
                      : ag.retryCount > 0
                        ? 'bg-amber-500'
                        : 'bg-cyan-400';
                return (
                  <div key={ag.agent} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <div className="col-span-5 sm:col-span-4 truncate font-semibold text-slate-200">
                      {ag.agent}
                    </div>
                    <div className="col-span-5 sm:col-span-6 h-2.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${statusBarClass}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="col-span-2 text-right font-mono text-[11px] text-slate-300">
                      {ag.durationMs} ms{ag.retryCount > 0 ? ` (R${ag.retryCount})` : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5 Specialized Agent Cards */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-bold text-white">
              {isHi ? 'एजेंट डेलिगेशन और सत्यापन स्थिति' : 'Agent Delegation & Validation Status'}
            </h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {result.agents.map((ag) => {
                const taskStatus = agentTaskStatuses[ag.agent];
                const isFailed = ag.status === 'failed' || taskStatus === 'failed' || taskStatus === '429_quota_exceeded';
                const jsonExpanded = Boolean(expandedJsonAgents[ag.agent]);
                const cardBorderClass =
                  taskStatus === '429_quota_exceeded'
                    ? 'border-amber-500/40 bg-amber-500/10'
                    : isFailed
                      ? 'border-red-500/40 bg-red-500/10'
                      : '';
                return (
                  <div
                    key={ag.agent}
                    className={`bw-card rounded-2xl p-5 flex flex-col justify-between space-y-3 ${cardBorderClass}`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-display text-base font-bold text-white">
                            {ag.agent}
                          </h3>
                          <p className="text-[11px] text-slate-400">{ag.role}</p>
                          <p className="text-[10px] font-semibold text-cyan-300 mt-0.5">
                            {ag.executionMode}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          <AgentStatusIndicator status={taskStatus} isHi={isHi} />
                        </div>
                      </div>

                      <div className="mt-3 space-y-2 text-xs">
                        <div>
                          <span className="font-semibold text-slate-300">Task Delegated: </span>
                          <span className="text-slate-300">{ag.taskDelegated}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-300">Input: </span>
                          <span className="font-mono text-[11px] text-cyan-200">{ag.inputSummary}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-300">Output: </span>
                          <span className="text-slate-100">{ag.outputSummary}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-slate-300">Validation: </span>
                          <span
                            className={
                              ag.validationStatus === 'verified' ? 'text-emerald-300' : 'text-amber-300'
                            }
                          >
                            {ag.validationNote}
                          </span>
                        </div>
                        {ag.errorMessage && (
                          <div className="p-2 rounded-lg bg-red-500/15 border border-red-500/35 text-[11px] text-red-200">
                            <span className="font-semibold">Error: </span>
                            {ag.errorMessage}
                          </div>
                        )}
                      </div>

                      {jsonExpanded && (
                        <pre className="mt-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-cyan-200 font-mono text-[10px] overflow-x-auto leading-relaxed">
                          {JSON.stringify(
                            {
                              agent: ag.agent,
                              status: ag.status,
                              executionMode: ag.executionMode,
                              validationStatus: ag.validationStatus,
                              validationNote: ag.validationNote,
                              inputSummary: ag.inputSummary,
                              outputSummary: ag.outputSummary,
                              durationMs: ag.durationMs,
                              retryCount: ag.retryCount,
                              errorMessage: ag.errorMessage,
                              startedAtIso: ag.startedAtIso,
                              completedAtIso: ag.completedAtIso,
                            },
                            null,
                            2
                          )}
                        </pre>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                      <span>
                        {new Date(ag.completedAtIso).toLocaleTimeString()} · {ag.durationMs} ms
                        {ag.retryCount > 0 ? ` · Retries: ${ag.retryCount}` : ''}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleAgentJson(ag.agent)}
                          aria-expanded={jsonExpanded}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 font-sans text-[11px] font-semibold hover:border-cyan-400"
                        >
                          <Code2 className="w-3 h-3" />
                          {jsonExpanded ? 'Hide JSON' : 'Inspect JSON'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRunSingleAgent(ag.agent)}
                          disabled={!snapshot || runningSingleAgent === ag.agent}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 font-sans text-[11px] font-semibold hover:border-cyan-400 disabled:opacity-50"
                        >
                          <Play className="w-3 h-3" />
                          {runningSingleAgent === ag.agent ? 'Running...' : 'Run Solo'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRetryAgent(ag.agent)}
                          disabled={retryingAgent === ag.agent || !snapshot}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-sans text-xs font-semibold disabled:opacity-50 ${
                            isFailed
                              ? 'bg-red-600 text-white hover:bg-red-500'
                              : 'border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                          }`}
                        >
                          <RotateCcw className="w-3 h-3" />
                          {retryingAgent === ag.agent
                            ? 'Retrying...'
                            : isFailed
                              ? 'Retry Agent'
                              : 'Re-run + Synth'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Agent-to-Agent Communication & Delegation Trace */}
          {result.agentMessages && result.agentMessages.length > 0 && (
            <section className="bw-card rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MessageSquareShare className="w-4 h-4 text-cyan-400" />
                  <h2 className="font-display text-base font-bold text-white">
                    {isHi ? 'एजेंट-से-एजेंट संचार और डेलिगेशन ट्रेस' : 'Agent-to-Agent Communication & Delegation Trace'}
                  </h2>
                </div>
                <span className="text-xs text-slate-400">
                  {result.agentMessages.length} recorded handoff messages
                </span>
              </div>

              <div className="space-y-2.5">
                {result.agentMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      msg.messageType === 'validation-alert'
                        ? 'bg-red-500/15 border-red-500/35'
                        : msg.channelMode === 'Gemini AI Delegation'
                          ? 'bg-blue-500/15 border-blue-500/35'
                          : msg.channelMode === 'Gemini AI Synthesis'
                            ? 'bg-emerald-500/15 border-emerald-500/35'
                            : 'bg-slate-900/75 border-slate-800'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-white">
                        <span>{msg.fromAgent}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-cyan-300">{msg.toAgent}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 ml-1">
                          {msg.channelMode}
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">{msg.payloadSummary}</p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                      {new Date(msg.timestampIso).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Final Synthesis Agent Brief */}
          <section className="bw-card-elevated rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 text-slate-950 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold text-cyan-300 block">
                    {result.synthesizedBrief.synthesisAgentName || 'Final Synthesis Agent'} ·{' '}
                    {result.synthesizedBrief.executionMode || 'Gemini AI'}
                    {typeof result.synthesizedBrief.durationMs === 'number'
                      ? ` · ${result.synthesizedBrief.durationMs} ms`
                      : ''}
                    {typeof result.synthesizedBrief.attempts === 'number'
                      ? ` · ${result.synthesizedBrief.attempts} attempt${result.synthesizedBrief.attempts === 1 ? '' : 's'}`
                      : ''}
                  </span>
                  <h2 className="font-display text-lg font-bold text-white">
                    {result.synthesizedBrief.headline}
                  </h2>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <AgentStatusIndicator status={synthesisStatus} isHi={isHi} />
                <button
                  type="button"
                  onClick={handleRetrySynthesisOnly}
                  disabled={running || !snapshot}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/20 border border-cyan-500/40 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                  {synthesisStatus === 'success' ? 'Re-synthesize' : 'Retry Synthesis'}
                </button>
              </div>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">{result.synthesizedBrief.summary}</p>
            <p className="text-[11px] text-slate-400">{result.provenanceNote}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {result.synthesizedBrief.prioritizedActions.map((act, idx) => (
                <div key={idx} className="p-4 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cyan-300">{act.ownerAgent}</span>
                    <ProvenanceBadge provenance={act.dataBasis} />
                  </div>
                  <p className="text-sm font-bold text-white">{act.action}</p>
                  <p className="text-xs text-slate-300 leading-relaxed">{act.rationale}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Tool Execution Logs with Status Filter */}
          <section className="bw-card rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-cyan-400" />
                <h2 className="font-display text-base font-bold text-white">
                  {isHi ? 'टूल निष्पादन लॉग्स' : 'Tool Execution Logs'}
                </h2>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                {(['all', 'success', 'error'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setLogFilter(f)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors ${
                      logFilter === f ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3 font-semibold">Timestamp</th>
                    <th className="py-2 px-3 font-semibold">Tool</th>
                    <th className="py-2 px-3 font-semibold">Agent</th>
                    <th className="py-2 px-3 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold">Provenance</th>
                    <th className="py-2 pl-3 font-semibold text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 font-mono text-[11px] tabular-nums">
                  {filteredToolLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-center font-sans text-slate-400">
                        No tool logs match filter &ldquo;{logFilter}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredToolLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-900/60">
                        <td className="py-2.5 pr-3 text-slate-400">
                          {new Date(log.timestampIso).toLocaleTimeString()}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-white">{log.toolName}</td>
                        <td className="py-2.5 px-3 font-sans text-slate-300">{log.agent}</td>
                        <td
                          className={`py-2.5 px-3 font-semibold uppercase ${
                            log.status === 'success' ? 'text-emerald-300' : 'text-red-300'
                          }`}
                        >
                          {log.status}
                        </td>
                        <td className="py-2.5 px-3 font-sans text-slate-300">{log.provenanceUsed}</td>
                        <td className="py-2.5 pl-3 text-right text-slate-300">{log.durationMs} ms</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
