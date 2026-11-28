import { useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Bot,
  Check,
  History,
  Loader2,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type {
  CityAirSnapshot,
  GuardianAlertNotification,
  GuardianMessage,
  HouseholdProfile,
  LanguageCode,
} from '../types/airQuality';
import { evaluateSmartAlerts } from '../utils/alerts';
import { fetchJsonSafe } from '../utils/apiClient';

interface AiAirGuardianProps {
  snapshot: CityAirSnapshot | null;
  messages: GuardianMessage[];
  onAppendMessages: (newMsgs: GuardianMessage[]) => void;
  onClearHistory: () => void;
  geminiConfigured: boolean;
  household: HouseholdProfile;
  onUpdateHousehold: (patch: Partial<HouseholdProfile>) => void;
  onToggleCohort: (id: string) => void;
  language?: LanguageCode;
  notifications?: GuardianAlertNotification[];
  suppressedAlertCount?: number;
  onAcknowledgeNotification?: (id: string) => void;
  onClearNotifications?: () => void;
}

const AQI_PRESETS = [100, 150, 200, 250, 300];

const SENSITIVITY_OPTIONS = [
  'Standard Healthy Adult',
  'Asthma / Allergic Rhinitis',
  'Household with Young Children',
  'Senior / Cardiac-Respiratory Care',
  'Outdoor Runner / Cyclist',
];

const COMMUTE_OPTIONS = ['Metro / Rail', 'Private EV / AC Cab', 'Two-Wheeler / Walk', 'Work From Home'];

const COHORT_CHIPS = [
  { id: 'children', label: 'Children', hi: 'बच्चे' },
  { id: 'elderly', label: 'Elderly', hi: 'वरिष्ठ' },
  { id: 'respiratory', label: 'Asthma/Resp.', hi: 'श्वसन/अस्थमा' },
  { id: 'adults', label: 'Adults', hi: 'वयस्क' },
];

export function AiAirGuardian({
  snapshot,
  messages,
  onAppendMessages,
  onClearHistory,
  geminiConfigured,
  household,
  onUpdateHousehold,
  onToggleCohort,
  language = 'en',
  notifications = [],
  suppressedAlertCount = 0,
  onAcknowledgeNotification,
  onClearNotifications,
}: AiAirGuardianProps) {
  const isHi = language === 'hi';
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const smartAlertEval = evaluateSmartAlerts(snapshot, household, language);
  const lastUserPrompt = [...messages].reverse().find((m) => m.role === 'user')?.text ?? '';

  const cityName = snapshot?.city.name ?? 'Delhi';
  const aqiDisplay = snapshot && snapshot.provenance !== 'UNAVAILABLE' && snapshot.aqi > 0 ? snapshot.aqi : 'current';

  const suggestedQuestions =
    language === 'hi'
      ? [
          `${cityName} (AQI ${aqiDisplay}) में मेरे परिवार के लिए आज का 24 घंटे का सुरक्षा प्लान बनाएं।`,
          `${cityName} में खिड़कियां खोलने या बाहर टहलने का सबसे सुरक्षित समय कब है?`,
          `${household.sensitivity} और ${household.commuteMode} के लिए N95 मास्क व HEPA रणनीति बताएं।`,
          `CPCB मानकों के तहत ${snapshot?.dominantPollutant ?? 'PM2.5'} की अधिकता का स्वास्थ्य पर क्या असर होता है?`,
        ]
      : [
          `Create a personalized 24-hour household mitigation plan for ${cityName} today (AQI ${aqiDisplay}).`,
          `When is the safest 60-minute window to open windows or walk outdoors in ${cityName}?`,
          `Compare mask protection vs indoor HEPA strategies for ${household.sensitivity} (${household.commuteMode}).`,
          `What does ${snapshot?.dominantPollutant ?? 'PM2.5'} dominance mean for respiratory health under CPCB standards?`,
        ];

  async function handleSend(questionText?: string) {
    const text = (questionText ?? input).trim();
    if (!text || sending) return;

    const userMsg: GuardianMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      timestampIso: new Date().toISOString(),
      contextSnapshot: snapshot
        ? { cityName: snapshot.city.name, aqi: snapshot.aqi, provenance: snapshot.provenance }
        : undefined,
    };

    const nextHistory = [...messages, userMsg];
    onAppendMessages([userMsg]);
    if (!questionText) setInput('');
    setSending(true);

    try {
      const res = await fetchJsonSafe<{
        reply?: string;
        structuredActions?: GuardianMessage['structuredActions'];
        error?: string;
      }>('/api/guardian/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeoutMs: 65_000,
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          cityContext: snapshot,
          language,
          userProfile: {
            sensitivity: household.sensitivity,
            commuteMode: household.commuteMode,
            householdGroups: household.cohorts,
            hasHepaPurifier: household.hasHepaPurifier,
            dailyOutdoorMinutes: household.dailyOutdoorMinutes,
            alertAqiThreshold: smartAlertEval.effectiveAqiThreshold,
            alertPm25Threshold: smartAlertEval.effectivePm25Threshold,
            alertPm10Threshold: smartAlertEval.effectivePm10Threshold,
            alertNo2Threshold: smartAlertEval.effectiveNo2Threshold,
            alertO3Threshold: smartAlertEval.effectiveO3Threshold,
          },
        }),
      });

      if (!res.ok || !res.data) {
        const quotaSuffix =
          res.code === 'QUOTA_EXHAUSTED' || res.status === 429
            ? ` [429 QUOTA_EXHAUSTED${res.retryAfterSeconds ? ` · Retry after ~${res.retryAfterSeconds}s` : ''}]`
            : '';
        onAppendMessages([
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text: `${res.error || `Request failed with status ${res.status}.`}${quotaSuffix}`,
            timestampIso: new Date().toISOString(),
            isError: true,
          },
        ]);
        return;
      }

      onAppendMessages([
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.data.reply || 'No response generated.',
          structuredActions: res.data.structuredActions,
          timestampIso: new Date().toISOString(),
          contextSnapshot: snapshot
            ? { cityName: snapshot.city.name, aqi: snapshot.aqi, provenance: snapshot.provenance }
            : undefined,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Context & Profile Column */}
      <aside className="lg:col-span-4 space-y-5">
        <div className="bw-card rounded-2xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-base font-bold text-white">
              Active Atmospheric Context
            </h2>
            {snapshot && <ProvenanceBadge provenance={snapshot.provenance} />}
          </div>
          {snapshot ? (
            <div className="space-y-2 text-xs text-slate-400">
              <div className="flex justify-between py-1.5 border-b border-slate-800">
                <span>City</span>
                <span className="font-semibold text-white">{snapshot.city.name}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800 tabular-nums">
                <span>
                  {snapshot.officialCpcbConnected ? 'Official CPCB NAQI' : 'AQI (CPCB Scale)'}
                </span>
                <span className="font-semibold text-white">
                  {snapshot.provenance === 'UNAVAILABLE' ? 'Unavailable' : `${snapshot.aqi} (${snapshot.category})`}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800">
                <span>Dominant Pollutant</span>
                <span className="font-semibold text-cyan-300">{snapshot.dominantPollutant}</span>
              </div>
              <div className="flex justify-between py-1.5 tabular-nums">
                <span>Wind Dispersion</span>
                <span className="font-semibold text-slate-200">
                  {snapshot.provenance === 'UNAVAILABLE' || snapshot.weather.windSpeedKmh === null
                    ? 'Unavailable'
                    : `${snapshot.weather.windSpeedKmh} km/h ${snapshot.weather.windCardinal}`}
                </span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No city telemetry loaded yet.</p>
          )}
        </div>

        <div className="bw-card rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-white">
            {language === 'hi' ? 'परिवार और निजीकरण प्रोफ़ाइल' : 'Household Personalization Profile'}
          </h2>

          <div>
            <span className="block text-xs font-semibold text-slate-300 mb-1.5">
              {language === 'hi' ? 'परिवार के सदस्य (Family Protection से सिंक)' : 'Household Cohorts (Synced with Family Tab)'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {COHORT_CHIPS.map((c) => {
                const active = household.cohorts.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onToggleCohort(c.id)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      active
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-500/50'
                    }`}
                  >
                    {language === 'hi' ? c.hi : c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="guardian-sensitivity" className="block text-xs font-semibold text-slate-300 mb-1.5">
              {language === 'hi' ? 'प्राथमिक स्वास्थ्य संवेदनशीलता' : 'Primary Health Sensitivity'}
            </label>
            <select
              id="guardian-sensitivity"
              value={household.sensitivity}
              onChange={(e) => onUpdateHousehold({ sensitivity: e.target.value })}
              className="w-full h-11 px-3 rounded-lg border border-slate-700 bg-slate-900 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {SENSITIVITY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="guardian-commute" className="block text-xs font-semibold text-slate-300 mb-1.5">
              {language === 'hi' ? 'दैनिक यात्रा माध्यम' : 'Primary Daily Transit'}
            </label>
            <select
              id="guardian-commute"
              value={household.commuteMode}
              onChange={(e) => onUpdateHousehold({ commuteMode: e.target.value })}
              className="w-full h-11 px-3 rounded-lg border border-slate-700 bg-slate-900 text-sm text-slate-100 focus:outline-none focus:border-cyan-400"
            >
              {COMMUTE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between text-xs tabular-nums">
              <label htmlFor="guardian-outdoor-min" className="font-semibold text-slate-300">
                {language === 'hi' ? 'दैनिक बाहरी समय:' : 'Daily Outdoor Exposure:'}{' '}
                <strong className="text-cyan-300">{household.dailyOutdoorMinutes} min</strong>
              </label>
              <input
                id="guardian-outdoor-min"
                type="range"
                min={10}
                max={180}
                step={5}
                value={household.dailyOutdoorMinutes}
                onChange={(e) => onUpdateHousehold({ dailyOutdoorMinutes: Number(e.target.value) })}
                className="w-28 accent-cyan-400"
              />
            </div>

            <label className="flex items-center justify-between text-xs font-semibold text-slate-300 cursor-pointer">
              <span>{language === 'hi' ? 'HEPA एयर प्यूरीफायर उपलब्ध' : 'Indoor HEPA Purifier Available'}</span>
              <input
                type="checkbox"
                checked={household.hasHepaPurifier}
                onChange={(e) => onUpdateHousehold({ hasHepaPurifier: e.target.checked })}
                className="w-4 h-4 accent-cyan-400"
              />
            </label>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            {isHi
              ? 'यह प्रोफ़ाइल सीधे Gemini सर्वर पर भेजी जाती है ताकि सुझाव आपके शहर और घर के अनुसार बनें।'
              : 'Household cohorts, HEPA status, and exposure parameters are sent server-side to Gemini so recommendations match your exact setup.'}
          </p>
        </div>

        {/* Configurable Guardian Alert Thresholds */}
        <div className="bw-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-cyan-400" />
              <h2 className="font-display text-base font-bold text-white">
                {isHi ? 'कॉन्फ़िगरेबल अलर्ट थ्रेशोल्ड' : 'Guardian Alert Thresholds'}
              </h2>
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={household.alertsEnabled}
                onChange={(e) => onUpdateHousehold({ alertsEnabled: e.target.checked })}
                aria-label="Enable Guardian threshold alerts"
                className="w-4 h-4 accent-cyan-400 rounded"
              />
              <span>{household.alertsEnabled ? (isHi ? 'सक्रिय' : 'Active') : (isHi ? 'म्यूट' : 'Muted')}</span>
            </label>
          </div>

          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs tabular-nums mb-1.5">
                <label htmlFor="guardian-aqi-threshold" className="font-semibold text-slate-300">
                  {isHi ? 'AQI अलर्ट सीमा' : 'AQI Alert Ceiling'}
                </label>
                <span className="font-mono font-bold text-cyan-300">
                  AQI ≥ {household.alertAqiThreshold}
                </span>
              </div>
              <input
                id="guardian-aqi-threshold"
                type="range"
                min={75}
                max={350}
                step={25}
                value={household.alertAqiThreshold}
                onChange={(e) => onUpdateHousehold({ alertAqiThreshold: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {AQI_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onUpdateHousehold({ alertAqiThreshold: preset })}
                    aria-pressed={household.alertAqiThreshold === preset}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                      household.alertAqiThreshold === preset
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-500/50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs tabular-nums mb-1">
                <label htmlFor="guardian-pm25-threshold" className="font-semibold text-slate-300">
                  {isHi ? 'PM2.5 सीमा' : 'PM2.5 Alert Ceiling'}
                </label>
                <span className="font-mono font-bold text-white">
                  {household.alertPm25Threshold} µg/m³
                </span>
              </div>
              <input
                id="guardian-pm25-threshold"
                type="range"
                min={30}
                max={240}
                step={10}
                value={household.alertPm25Threshold}
                onChange={(e) => onUpdateHousehold({ alertPm25Threshold: Number(e.target.value) })}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <div>
                <div className="flex items-center justify-between text-[11px] tabular-nums mb-1">
                  <label htmlFor="guardian-pm10-threshold" className="font-semibold text-slate-300">
                    PM10
                  </label>
                  <span className="font-mono font-bold text-white">
                    {household.alertPm10Threshold ?? 100}
                  </span>
                </div>
                <input
                  id="guardian-pm10-threshold"
                  type="range"
                  min={50}
                  max={400}
                  step={10}
                  value={household.alertPm10Threshold ?? 100}
                  onChange={(e) => onUpdateHousehold({ alertPm10Threshold: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] tabular-nums mb-1">
                  <label htmlFor="guardian-no2-threshold" className="font-semibold text-slate-300">
                    NO₂
                  </label>
                  <span className="font-mono font-bold text-white">
                    {household.alertNo2Threshold ?? 80}
                  </span>
                </div>
                <input
                  id="guardian-no2-threshold"
                  type="range"
                  min={40}
                  max={240}
                  step={10}
                  value={household.alertNo2Threshold ?? 80}
                  onChange={(e) => onUpdateHousehold({ alertNo2Threshold: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] tabular-nums mb-1">
                  <label htmlFor="guardian-o3-threshold" className="font-semibold text-slate-300">
                    O₃
                  </label>
                  <span className="font-mono font-bold text-white">
                    {household.alertO3Threshold ?? 100}
                  </span>
                </div>
                <input
                  id="guardian-o3-threshold"
                  type="range"
                  min={50}
                  max={240}
                  step={10}
                  value={household.alertO3Threshold ?? 100}
                  onChange={(e) => onUpdateHousehold({ alertO3Threshold: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
              <span>
                {isHi ? 'संवेदनशील समूह होने पर -25 AQI कड़ा करें' : 'Auto-tighten -25 AQI for sensitive cohorts'}
              </span>
              <input
                type="checkbox"
                checked={household.escalateForSensitive}
                onChange={(e) => onUpdateHousehold({ escalateForSensitive: e.target.checked })}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>
          </div>

          <div
            className={`p-3 rounded-xl border text-xs space-y-1 ${
              smartAlertEval.triggeredCount > 0
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-100'
                : snapshot?.provenance === 'UNAVAILABLE'
                  ? 'bg-red-500/15 border-red-500/35 text-red-100'
                  : 'bg-emerald-500/15 border-emerald-500/35 text-emerald-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2 font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                {smartAlertEval.triggeredCount > 0
                  ? `${smartAlertEval.triggeredCount} Active Alert${smartAlertEval.triggeredCount > 1 ? 's' : ''}`
                  : snapshot?.provenance === 'UNAVAILABLE'
                    ? 'Telemetry Unavailable'
                    : 'All Triggers Clear'}
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                Eff: {smartAlertEval.effectiveAqiThreshold} AQI
              </span>
            </div>
            <p className="text-[11px] leading-snug opacity-90">
              {smartAlertEval.alerts[0]?.title}
            </p>
          </div>
        </div>

        {/* Guardian Notification History & 30m Deduplication */}
        <div className="bw-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-purple-400" />
              <h2 className="font-display text-sm font-bold text-white">
                {isHi ? 'अलर्ट सूचना इतिहास' : 'Notification History'}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="text-[10px] font-mono text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded"
                title="Identical city/threshold breach notifications within 30 minutes are suppressed"
              >
                {suppressedAlertCount} deduped (30m)
              </span>
              {notifications.length > 0 && onClearNotifications && (
                <button
                  type="button"
                  onClick={onClearNotifications}
                  className="text-[11px] text-slate-400 hover:text-red-300 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {notifications.length === 0 ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              {isHi
                ? 'थ्रेशोल्ड उल्लंघन होने पर स्वचालित सूचनाएं और दोहराव-रोधी लॉग यहाँ दिखेंगे।'
                : 'Triggered threshold breaches are logged here automatically with a 30-minute duplicate suppression window.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className={`p-2.5 rounded-xl border text-xs transition-opacity ${
                    n.acknowledged
                      ? 'bg-slate-900/50 border-slate-800 text-slate-400 opacity-75'
                      : n.severity === 'critical'
                        ? 'bg-red-500/15 border-red-500/35 text-red-100'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-100'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{n.title}</p>
                      <p className="text-[10px] font-mono opacity-80 mt-0.5 tabular-nums">
                        {n.cityName} · {n.triggerMetric} · Limit {n.thresholdLabel} ·{' '}
                        {new Date(n.createdAtIso).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    {!n.acknowledged && onAcknowledgeNotification ? (
                      <button
                        type="button"
                        onClick={() => onAcknowledgeNotification(n.id)}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10px] font-semibold text-cyan-300 hover:border-cyan-400"
                      >
                        <Check className="w-3 h-3" />
                        Ack
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] font-mono text-emerald-300">Ack ✓</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bw-card rounded-2xl p-5">
          <h3 className="font-display text-sm font-bold text-white mb-3">
            {isHi ? 'सुझाए गए प्रश्न' : 'Suggested Questions'}
          </h3>
          <div className="space-y-2">
            {suggestedQuestions.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => handleSend(q)}
                className="w-full text-left p-2.5 rounded-lg border border-slate-800 bg-slate-900/60 hover:border-cyan-500/50 hover:bg-cyan-500/10 text-xs text-slate-200 transition-colors leading-relaxed disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Conversational Panel */}
      <section className="lg:col-span-8 bw-card-elevated rounded-2xl flex flex-col min-h-[600px] max-h-[820px]">
        <div className="px-6 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 text-slate-950 flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-lg font-bold text-white">
                {language === 'hi' ? 'AI एयर गार्जियन' : 'AI Air Guardian'}
              </h1>
              <p className="text-xs text-slate-400">
                {language === 'hi'
                  ? `Gemini पर्यावरण सलाहकार · ${cityName} टेलीमेट्री आधारित`
                  : `Gemini environmental advisor · Grounded in ${cityName} telemetry`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClearHistory}
            disabled={messages.length === 0 || sending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Chat
          </button>
        </div>

        {!geminiConfigured && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <div>
              <strong className="text-white">Gemini API Key Not Detected:</strong> Configure your server Gemini secret in Settings &gt; Secrets to activate live AI responses. Requests will return an explicit configuration error until set.
            </div>
          </div>
        )}

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 max-w-md mx-auto">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center mb-3">
                <Bot className="w-6 h-6" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                Ask about air safety, masks, ventilation, or daily plans
              </h2>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Select a suggested prompt on the left or ask your own question below. Every response references your active city’s CPCB index and data provenance.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      msg.isError ? 'bg-red-500/20 text-red-300 border border-red-500/40' : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    }`}
                  >
                    {msg.isError ? <AlertCircle className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white'
                      : msg.isError
                        ? 'bg-red-500/15 border border-red-500/35 text-red-100'
                        : 'bg-slate-900/90 border border-slate-800 text-slate-100'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>

                  {msg.isError && lastUserPrompt && (
                    <div className="mt-2.5 pt-2 border-t border-red-500/30">
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => handleSend(lastUserPrompt)}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold hover:bg-red-500 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {isHi ? 'पुनः प्रयास करें' : 'Retry Request'}
                      </button>
                    </div>
                  )}

                  {msg.structuredActions && msg.structuredActions.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-800 space-y-2">
                      <p className="text-[11px] font-semibold text-cyan-300 uppercase tracking-wide">
                        Mitigation Action Plan
                      </p>
                      <div className="space-y-2">
                        {msg.structuredActions.map((act, idx) => (
                          <div key={idx} className="bg-slate-950/70 rounded-xl p-3 border border-slate-800">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-xs text-white">{act.title}</span>
                              <span className="text-[11px] font-mono text-cyan-300 whitespace-nowrap">
                                {act.timeframe}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 mt-1">{act.detail}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div
                    className={`mt-2 flex items-center gap-2 text-[10px] ${
                      msg.role === 'user' ? 'text-cyan-100' : 'text-slate-400'
                    }`}
                  >
                    <span className="font-mono tabular-nums">
                      {new Date(msg.timestampIso).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {msg.contextSnapshot && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {msg.contextSnapshot.cityName} ({msg.contextSnapshot.provenance})
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-lg bg-slate-800 text-cyan-300 border border-slate-700 flex items-center justify-center shrink-0">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-300 flex items-center justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <span>Analyzing {cityName} atmospheric telemetry with Gemini...</span>
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-800 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={`Ask about ${cityName} air quality, commutes, or indoor safety...`}
            className="flex-1 h-12 px-4 rounded-xl border border-slate-700 bg-slate-900 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            disabled={sending}
          />
          <button
            type="submit"
            disabled={!input.trim() || sending}
            className="h-12 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold hover:brightness-110 transition-all inline-flex items-center gap-2 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </section>
    </div>
  );
}
