import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  BellRing,
  Bot,
  Compass,
  Cpu,
  Database,
  FileText,
  Globe2,
  Layers,
  Lock,
  MapPin,
  Route,
  ShieldCheck,
  Sparkles,
  Wind,
} from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import { ALL_WORLD_CITIES } from '../data/indianCities';
import type {
  CityAirSnapshot,
  CityProfile,
  EcoMission,
  HouseholdProfile,
  LanguageCode,
  ScreenId,
} from '../types/airQuality';

interface SummitOverviewProps {
  snapshot: CityAirSnapshot | null;
  selectedCity: CityProfile;
  dataMode: 'live' | 'demo';
  household: HouseholdProfile;
  missions: EcoMission[];
  geminiConfigured: boolean;
  language?: LanguageCode;
  onNavigate: (screen: ScreenId) => void;
  onSelectCity: (city: CityProfile) => void;
  onSetDataMode: (mode: 'live' | 'demo') => void;
  onOpenDailyBrief: () => void;
  onStartGuidedTour?: () => void;
}

interface DemoStep {
  stepNumber: string;
  id: string;
  titleEn: string;
  titleHi: string;
  summaryEn: string;
  summaryHi: string;
  targetScreen: ScreenId;
  cityQueryId?: string;
  badgeText: string;
  ctaEn: string;
  ctaHi: string;
}

const DEMO_JOURNEY_STEPS: DemoStep[] = [
  {
    stepNumber: '01',
    id: 'step-telemetry',
    titleEn: 'Live CAMS Model vs CPCB Ground Feed Audit',
    titleHi: 'लाइव CAMS मॉडल बनाम CPCB ग्राउंड फ़ीड जांच',
    summaryEn:
      'Inspect Delhi’s 6-pollutant CPCB NAQI sub-indices, surface wind dispersion, and explicit UNAVAILABLE status when official CPCB CAAQMS credentials are not attached.',
    summaryHi:
      'दिल्ली के 6 प्रदूषकों के CPCB उप-सूचकांक, हवा फैलाव और आधिकारिक CPCB क्रेडेंशियल न होने पर पारदर्शी UNAVAILABLE स्थिति देखें।',
    targetScreen: 'dashboard',
    cityQueryId: 'delhi',
    badgeText: 'CAMS MODEL + CPCB Scale',
    ctaEn: 'Inspect Delhi Telemetry',
    ctaHi: 'दिल्ली टेलीमेट्री देखें',
  },
  {
    stepNumber: '02',
    id: 'step-3d-globe',
    titleEn: '3D Global Earth Explorer & Drill-Down',
    titleHi: '3D ग्लोबल अर्थ एक्सप्लोरर और ड्रिल-डाउन',
    summaryEn:
      'Orbit the interactive WebGL 3D globe with atmospheric glow, day/night terminator, pollution heatmap markers, 2D fallback map, and Country → State → City drill-down.',
    summaryHi:
      'इंटरएक्टिव 3D ग्लोब, दिन/रात मोड, प्रदूषण हीटमैप, 2D मैप और देश → राज्य → शहर ड्रिल-डाउन का उपयोग करें।',
    targetScreen: 'globe',
    badgeText: 'Three.js WebGL + 2D Map',
    ctaEn: 'Launch 3D Earth',
    ctaHi: '3D अर्थ खोलें',
  },
  {
    stepNumber: '03',
    id: 'step-tier2',
    titleEn: 'Tier-2 & Rural District Parity (Auraiya / Dibiyapur, UP)',
    titleHi: 'टियर-2 और ग्रामीण जिला कवरेज (औरैया / दिबियापुर, यूपी)',
    summaryEn:
      'Most AQI apps fail outside metros. Switch to Auraiya or Dibiyapur to see gridded CAMS telemetry alongside honest nearest-station distance disclosure.',
    summaryHi:
      'महानगरों से बाहर भी सटीक क्षेत्रीय ग्रिड अनुमान और निकटतम CAAQMS स्टेशन दूरी की पारदर्शी जानकारी देखें।',
    targetScreen: 'dashboard',
    cityQueryId: 'auraiya',
    badgeText: 'All-India 28 States + 8 UTs',
    ctaEn: 'Switch to Auraiya, UP',
    ctaHi: 'औरैया, यूपी लोड करें',
  },
  {
    stepNumber: '04',
    id: 'step-routes',
    titleEn: 'Clean-Air Commute & Inhaled Dose Modeling',
    titleHi: 'स्वच्छ-वायु मार्ग और PM2.5 श्वसन खुराक तुलना',
    summaryEn:
      'Compare Metro/Rail, EV Cab, Greenway Cycle, and Arterial Traffic exposure in µg PM2.5 inhaled, factoring wind dispersion and forecast departure slots.',
    summaryHi:
      'मेट्रो, EV कैब और मुख्य सड़क मार्गों में अनुमानित PM2.5 खुराक और प्रस्थान समय के प्रभाव की तुलना करें।',
    targetScreen: 'routes',
    badgeText: 'Modeled ESTIMATE',
    ctaEn: 'Open Route Planner',
    ctaHi: 'मार्ग योजनाकार खोलें',
  },
  {
    stepNumber: '05',
    id: 'step-guardian',
    titleEn: 'Configurable Guardian Thresholds & History',
    titleHi: 'कस्टम गार्जियन सीमा, अलर्ट इतिहास और AI सलाह',
    summaryEn:
      'Configure custom AQI/PM2.5 ceilings with sensitive-cohort tightening (-25 AQI), 30-minute duplicate suppression, persistent notification history, and grounded Gemini chat.',
    summaryHi:
      'बच्चों और वरिष्ठों के लिए अलर्ट सीमा तय करें, अलर्ट इतिहास देखें और सक्रिय टेलीमेट्री पर आधारित Gemini सलाह प्राप्त करें।',
    targetScreen: 'guardian',
    badgeText: 'Smart Alerts + 30m Dedupe',
    ctaEn: 'Configure Alerts & Ask AI',
    ctaHi: 'अलर्ट और AI खोलें',
  },
  {
    stepNumber: '06',
    id: 'step-agents',
    titleEn: '6-Stage Multi-Agent Orchestrator & Fault Recovery',
    titleHi: '6-चरणीय मल्टी-एजेंट ऑर्केस्ट्रेटर और त्रुटि पुनर्प्राप्ति',
    summaryEn:
      'Run the 5 specialized deterministic domain agents + Final Synthesis Agent, monitor real-time API quota telemetry, test fault injection, and preserve partial workflows.',
    summaryHi:
      '5 विशेषज्ञ एजेंट और अंतिम संश्लेषण चलाएं, कोटा स्थिति देखें और त्रुटि पुनर्प्राप्ति का परीक्षण करें।',
    targetScreen: 'agents',
    badgeText: 'Partial Preservation',
    ctaEn: 'Launch Mission Control',
    ctaHi: 'मिशन कंट्रोल खोलें',
  },
  {
    stepNumber: '07',
    id: 'step-impact-rankings',
    titleEn: 'Global Rankings, Comparison & CSV/PDF Reports',
    titleHi: 'ग्लोबल रैंकिंग, शहर तुलना और CSV/PDF रिपोर्ट',
    summaryEn:
      'Benchmark regional AQI across India and global hubs in real time, compare up to 3 cities side-by-side, and export telemetry datasets as CSV or print-ready PDF.',
    summaryHi:
      'भारत और वैश्विक शहरों की AQI रैंकिंग, 3 शहरों की तुलना और CSV/PDF रिपोर्ट एक्सपोर्ट करें।',
    targetScreen: 'impact',
    badgeText: 'CSV + Print PDF',
    ctaEn: 'Open Global Rankings',
    ctaHi: 'ग्लोबल रैंकिंग देखें',
  },
];

export function SummitOverview({
  snapshot,
  selectedCity,
  dataMode,
  household,
  missions,
  geminiConfigured,
  language = 'en',
  onNavigate,
  onSelectCity,
  onSetDataMode,
  onOpenDailyBrief,
  onStartGuidedTour,
}: SummitOverviewProps) {
  const isHi = language === 'hi';
  const [activeStepIdx, setActiveStepIdx] = useState(0);

  const completedMissionsCount = missions.filter((m) => m.completed).length;

  function launchDemoStep(step: DemoStep, idx: number) {
    setActiveStepIdx(idx);
    if (step.cityQueryId) {
      const found = ALL_WORLD_CITIES.find((c) => c.id === step.cityQueryId);
      if (found) {
        onSelectCity(found);
      }
    }
    onNavigate(step.targetScreen);
  }

  return (
    <div className="space-y-6">
      {/* 1. Summit Hero Product Introduction */}
      <section className="bw-summit-banner rounded-2xl p-6 sm:p-8 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-cyan-300 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <Wind className="w-3.5 h-3.5 text-cyan-400" />
                {isHi
                  ? 'अंतर्राष्ट्रीय प्रौद्योगिकी समिट प्रस्तुति संस्करण'
                  : 'International Technology Summit Presentation Showcase'}
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="text-sky-200">{isHi ? 'भारत CPCB NAQI + वैश्विक कवरेज' : 'India CPCB NAQI + Global Grid'}</span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono text-cyan-200">
                Active: {selectedCity.name} ({dataMode.toUpperCase()})
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-white">
              {isHi
                ? 'BreatheWise AI — शहरी, ग्रामीण भारत और विश्व के लिए पर्यावरणीय बुद्धिमत्ता मंच'
                : 'BreatheWise AI — Global Environmental & Personal Air Intelligence Platform'}
            </h1>

            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {isHi
                ? 'कच्चे AQI नंबरों, 3D ग्लोबल अर्थ विज़ुअलाइज़ेशन और 7-दिवसीय पूर्वानुमान को परिवार, यात्रा मार्ग और इनडोर HEPA निर्णयों में बदलने वाला पारदर्शी मल्टी-एजेंट प्लेटफॉर्म — बिना नकली सेंसर डेटा के।'
                : 'Transforming raw atmospheric pollutants, 3D WebGL Earth visualization, and 24h–7-day forecasts into household-personalized commute, indoor filtration, and protective action plans — with strict data-provenance integrity.'}
            </p>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (onStartGuidedTour) onStartGuidedTour();
                  else launchDemoStep(DEMO_JOURNEY_STEPS[0], 0);
                }}
                className="h-11 px-5 rounded-xl bg-cyan-500 text-slate-950 text-sm font-bold hover:bg-cyan-400 transition-colors inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-cyan-500/20"
              >
                <Sparkles className="w-4 h-4" />
                {isHi ? '12-चरणीय समिट प्रेजेंटेशन टूर शुरू करें' : 'Start 12-Step Summit Tour'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('globe')}
                className="h-11 px-4 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-400/30 text-blue-100 text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Globe2 className="w-4 h-4 text-cyan-300" />
                {isHi ? '3D ग्लोबल अर्थ खोलें' : 'Launch 3D Global Earth'}
              </button>

              <button
                type="button"
                onClick={() => onNavigate('agents')}
                className="h-11 px-4 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-700 text-slate-100 text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Cpu className="w-4 h-4 text-purple-400" />
                {isHi ? '5-एजेंट आर्किटेक्चर देखें' : 'Inspect Multi-Agent Pipeline'}
              </button>

              <button
                type="button"
                onClick={onOpenDailyBrief}
                disabled={!snapshot}
                className="h-11 px-4 rounded-xl bg-slate-900/70 hover:bg-slate-800/80 border border-slate-700 text-slate-100 text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-40"
              >
                <FileText className="w-4 h-4 text-cyan-300" />
                {isHi ? 'दैनिक रिपोर्ट निर्यात' : 'Export Daily Brief'}
              </button>
            </div>
          </div>

          <div className="bg-slate-950/60 backdrop-blur-md border border-cyan-500/20 rounded-xl p-4 min-w-[240px] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-400">{isHi ? 'वर्तमान फ़ीड' : 'Session Telemetry'}</span>
              {snapshot && <ProvenanceBadge provenance={snapshot.provenance} />}
            </div>
            <div className="flex items-center justify-between gap-3 tabular-nums">
              <span className="text-slate-400">{isHi ? 'चयनित शहर' : 'Active Location'}</span>
              <strong className="text-white">{selectedCity.name}</strong>
            </div>
            <div className="flex items-center justify-between gap-3 tabular-nums">
              <span className="text-slate-400">{isHi ? 'गार्जियन सीमा' : 'Alert Threshold'}</span>
              <strong className="font-mono text-cyan-300">AQI ≥ {household.alertAqiThreshold}</strong>
            </div>
            <div className="flex items-center justify-between gap-3 tabular-nums">
              <span className="text-slate-400">{isHi ? 'AI सेवा स्थिति' : 'Server AI Key'}</span>
              <strong className={geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}>
                {geminiConfigured ? 'Configured' : 'Missing Secret'}
              </strong>
            </div>
            <div className="pt-1.5 border-t border-slate-800 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onSetDataMode('live')}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  dataMode === 'live'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Live CAMS
              </button>
              <button
                type="button"
                onClick={() => onSetDataMode('demo')}
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  dataMode === 'demo'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                Demo Mode
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Interactive Live Demo Journey */}
      <section className="bw-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
              <Compass className="w-4 h-4" />
              <span>{isHi ? 'इंटरएक्टिव समिट वॉकथ्रू' : 'Interactive Summit Walkthrough'}</span>
            </div>
            <h2 className="font-display text-xl font-bold text-white mt-1">
              {isHi
                ? 'लाइव डेमो यात्रा (एक क्लिक में किसी भी चरण को चलाएं)'
                : 'Live Demo Journey (7 Interactive Summit Triggers)'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isHi
                ? 'प्रत्येक कार्ड वास्तविक एप्लिकेशन स्क्रीन, 3D ग्लोब, शहर डेटा या मल्टी-एजेंट पाइपलाइन पर ले जाता है।'
                : 'Each stage triggers live telemetry modules, 3D Earth exploration, location switching, rankings, or fault-resilient multi-agent orchestration.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {DEMO_JOURNEY_STEPS.map((step, idx) => {
            const isSelected = activeStepIdx === idx;
            return (
              <div
                key={step.id}
                onMouseEnter={() => setActiveStepIdx(idx)}
                className={`rounded-xl p-4 border flex flex-col justify-between space-y-4 transition-colors ${
                  isSelected
                    ? 'border-cyan-400/50 bg-cyan-500/10'
                    : 'border-slate-800 bg-slate-900/60 hover:border-cyan-500/35'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="font-bold text-cyan-300">STEP {step.stepNumber}</span>
                    <span className="text-slate-400 truncate">{step.badgeText}</span>
                  </div>
                  <h3 className="font-display text-sm font-bold text-white leading-snug">
                    {isHi ? step.titleHi : step.titleEn}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isHi ? step.summaryHi : step.summaryEn}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => launchDemoStep(step, idx)}
                  className="w-full h-9 px-3 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 text-xs font-semibold hover:bg-cyan-500 hover:text-slate-950 transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <span>{isHi ? step.ctaHi : step.ctaEn}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Real-World Problem & Technical Innovation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bw-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <Globe2 className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-300">
                {isHi ? 'वास्तविक दुनिया की समस्या' : 'The Real-World Problem'}
              </span>
              <h2 className="font-display text-lg font-bold text-white">
                {isHi ? 'क्यों केवल एक AQI नंबर पर्याप्त नहीं है' : 'Why Static Metro AQI Numbers Fail Households'}
              </h2>
            </div>
          </div>

          <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
            <p>
              {isHi
                ? 'भारत के टियर-2/3 जिलों और ग्रामीण क्षेत्रों में भौतिक CPCB CAAQMS स्टेशन सीमित हैं। नागरिक या तो बिना डेटा के रहते हैं या मॉडल किए गए डेटा को आधिकारिक स्टेशन मान लेते हैं।'
                : 'Physical CPCB continuous ground monitors cluster heavily inside major metro corridors, leaving hundreds of Tier-2/3 districts and semi-urban towns without local station visibility or provenance clarity.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
                <strong className="text-white block">Actionability Gap</strong>
                <span className="text-slate-400">
                  Knowing AQI is 245 does not tell a parent when school play is safer, which commute mode halves inhaled PM2.5, or when to seal windows.
                </span>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
                <strong className="text-white block">Provenance Blindness</strong>
                <span className="text-slate-400">
                  Many consumer weather widgets blend modeled grids and sensor stations silently without flagging stale timestamps or missing feeds.
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="bw-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-cyan-300">
                {isHi ? 'तकनीकी नवाचार' : 'Technical Innovation'}
              </span>
              <h2 className="font-display text-lg font-bold text-white">
                {isHi ? 'हाइब्रिड CPCB इंजन और मल्टी-एजेंट आर्किटेक्चर' : 'Hybrid CPCB Math + Fault-Resilient Multi-Agent AI'}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <Database className="w-3.5 h-3.5 text-cyan-400" />
                <span>CPCB NAQI Breakpoint Engine</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Computes exact India CPCB sub-indices across PM2.5, PM10, NO₂, O₃, SO₂, and CO while preserving 3-pollutant validity checks &amp; wind dispersion context.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <Cpu className="w-3.5 h-3.5 text-purple-400" />
                <span>6-Stage Hybrid Orchestrator</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Pairs Gemini Planning &amp; Synthesis with 5 deterministic local tools, preserving partial outputs &amp; execution history across HTTP 429/500/offline faults.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <BellRing className="w-3.5 h-3.5 text-amber-300" />
                <span>Configurable Guardian Triggers</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                User-defined AQI &amp; PM2.5 thresholds with sensitive-cohort tightening (-25 AQI), 30m deduplication, and 24h peak early-warning alerts.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <Route className="w-3.5 h-3.5 text-blue-400" />
                <span>Corridor Dose &amp; 7-Day Forecast</span>
              </div>
              <p className="text-slate-400 leading-relaxed">
                Quantifies estimated µg PM2.5 inhaled across rail, EV cab, cycle, and arterial corridors alongside 24h / 3-Day / 7-Day forecast trends.
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* 3B. End-to-End Platform Architecture */}
      <section className="bw-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-5 h-5 text-purple-400" />
            <h2 className="font-display text-lg font-bold text-white">
              {isHi ? 'सिस्टम आर्किटेक्चर (3-स्तरीय पर्यावरण बुद्धिमत्ता)' : 'System Architecture · 3-Tier Environmental Intelligence Stack'}
            </h2>
          </div>
          <span className="text-[11px] font-mono text-cyan-300">React + Three.js → Express Proxy → CAMS + Gemini</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-cyan-300">Tier 1 · Client Presentation &amp; WebGL</span>
            <h3 className="font-bold text-white">Command Center, 3D Earth &amp; Guardian UI</h3>
            <p className="text-slate-400 leading-relaxed">
              Interactive Three.js globe with Natural Earth 50m vector &amp; OSM Street fallback, monotonic search cancellation guards, stale-city clearing, and bilingual EN/हिं accessibility.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-blue-300">Tier 2 · Express Normalization &amp; Math</span>
            <h3 className="font-bold text-white">CPCB NAQI Engine &amp; 5 Deterministic Agents</h3>
            <p className="text-slate-400 leading-relaxed">
              Server-side CPCB breakpoint sub-index calculator, corridor PM2.5 inhalation modeling, 24h historical + 7-day trajectory parser, and strict provenance tagging (`CAMS MODEL` vs `UNAVAILABLE`).
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <span className="text-[10px] font-mono uppercase text-purple-300">Tier 3 · Upstream Feeds &amp; Server AI</span>
            <h3 className="font-bold text-white">Open-Meteo CAMS &amp; Key-Protected Gemini</h3>
            <p className="text-slate-400 leading-relaxed">
              Live Open-Meteo Air Quality + Weather + Geocoding upstream APIs paired with server-side `@google/genai` planning/synthesis with HTTP 429 `Retry-After` preservation.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Honest Architectural Impact & Capabilities (No Fabricated Metrics) */}
      <section className="bw-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-cyan-400" />
            <h2 className="font-display text-lg font-bold text-white">
              {isHi ? 'प्रभाव, कवरेज और पारदर्शी मानक' : 'Verified Platform Capabilities & Transparent Impact Basis'}
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            {isHi ? 'कोई काल्पनिक उपयोगकर्ता या सेंसर आंकड़ा नहीं' : 'Zero fabricated adoption or sensor claims'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] font-semibold text-slate-400">Geographic Registry</span>
            <p className="font-display text-2xl font-extrabold text-white mt-1">India + Global</p>
            <p className="text-xs text-slate-400 mt-1">
              28 States + 8 UTs + Global Hubs via Open-Meteo geocoding, 3D Earth drill-down, &amp; browser GPS.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] font-semibold text-slate-400">Pollutant &amp; Horizon Scope</span>
            <p className="font-display text-2xl font-extrabold text-cyan-300 mt-1">6 Pollutants · 7-Day</p>
            <p className="text-xs text-slate-400 mt-1">
              PM2.5, PM10, NO₂, O₃, SO₂, CO with 24h / 3-Day / 7-Day predictive trends &amp; uncertainty bands.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] font-semibold text-slate-400">Transparent Emission Factor</span>
            <p className="font-display text-2xl font-extrabold text-blue-300 mt-1">148 vs 28 g/km</p>
            <p className="text-xs text-slate-400 mt-1">
              Solo petrol car vs urban electric rail intensity used in Eco Mission estimates ({completedMissionsCount}/{missions.length} active today).
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800">
            <span className="text-[11px] font-semibold text-slate-400">Data Integrity Guarantee</span>
            <p className="font-display text-2xl font-extrabold text-emerald-300 mt-1">0 Fake Reads</p>
            <p className="text-xs text-slate-400 mt-1">
              Missing CPCB keys, offline feeds, and exhausted AI quotas surface honest UNAVAILABLE/429 states.
            </p>
          </div>
        </div>
      </section>

      {/* 5. About, Privacy & Telemetry Governance Charter */}
      <section className="bw-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="font-display text-lg font-bold text-white">
              {isHi ? 'BreatheWise AI के बारे में और डेटा नैतिकता' : 'About BreatheWise AI & Data Ethics Charter'}
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span>Built for Indian &amp; Global Environmental Resilience · EN / हिं Bilingual</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300 leading-relaxed">
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <Lock className="w-3.5 h-3.5 text-cyan-400" />
              <span>Zero Client-Side Secret Exposure</span>
            </div>
            <p className="text-slate-400">
              Gemini API credentials reside exclusively in server-side Express routes (`/api/guardian/chat`, `/api/agents/*`) with bounded retries and `Retry-After` compliance.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <Bot className="w-3.5 h-3.5 text-purple-400" />
              <span>Non-Diagnostic Health Boundary</span>
            </div>
            <p className="text-slate-400">
              All recommendations follow CPCB NAQI public health bands as informational guidance and always prompt clinical consultation for acute respiratory symptoms.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
            <div className="flex items-center gap-1.5 font-bold text-white">
              <Compass className="w-3.5 h-3.5 text-emerald-400" />
              <span>Strict Provenance Labeling</span>
            </div>
            <p className="text-slate-400">
              Open-Meteo Copernicus CAMS grids are labeled <strong className="text-cyan-200">CAMS MODEL</strong>; synthetic offline fixtures are labeled <strong className="text-amber-300">DEMO DATA</strong>; ground CAAQMS requires live CPCB credentials.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
