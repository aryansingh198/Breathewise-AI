import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText, Printer, Share2, X } from 'lucide-react';
import type { CityAirSnapshot, EcoMission, HouseholdProfile, LanguageCode } from '../types/airQuality';
import { ProvenanceBadge } from './ProvenanceBadge';

interface DailyBriefModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: CityAirSnapshot | null;
  missions: EcoMission[];
  household: HouseholdProfile;
  language: LanguageCode;
}

export function DailyBriefModal({
  open,
  onClose,
  snapshot,
  missions,
  household,
  language,
}: DailyBriefModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !snapshot) return null;

  const isUnavailable = snapshot.provenance === 'UNAVAILABLE';
  const completedMissions = missions.filter((m) => m.completed);
  const co2SavedKg = Number(
    completedMissions.reduce((s, m) => s + m.estimatedCo2SavedKg, 0).toFixed(1)
  );
  const pmAvoidedMg = Number(
    completedMissions.reduce((s, m) => s + m.estimatedPm25AvoidedMg, 0).toFixed(1)
  );
  const dateLabel = new Date(snapshot.fetchedAtIso).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const locationLine = `${snapshot.city.name}${
    snapshot.city.district && snapshot.city.district !== snapshot.city.name
      ? ` (${snapshot.city.district})`
      : ''
  }, ${snapshot.city.state}`;

  const h24 = snapshot.predictiveSummary?.horizons.find((h) => h.horizonHours === 24);
  const h48 = snapshot.predictiveSummary?.horizons.find((h) => h.horizonHours === 48);
  const h72 = snapshot.predictiveSummary?.horizons.find((h) => h.horizonHours === 72);
  const h168 = snapshot.predictiveSummary?.horizons.find((h) => h.horizonHours === 168);

  const aqiScaleTitle = snapshot.officialCpcbConnected
    ? 'Official CPCB NAQI'
    : snapshot.provenance === 'DEMO DATA'
      ? 'Demo AQI (CPCB Scale)'
      : 'CAMS Model AQI (CPCB Scale)';

  const briefMarkdown =
    language === 'hi'
      ? `# BREATHEWISE AI — दैनिक वायु गुणवत्ता रिपोर्ट (${dateLabel})
स्थान: ${locationLine} (${Number.isFinite(snapshot.city.lat) ? `${snapshot.city.lat.toFixed(2)}°N, ${snapshot.city.lon.toFixed(2)}°E` : 'N/A'})
डेटा प्रमाण: ${snapshot.provenance} | स्रोत: ${snapshot.sourceName}
आधिकारिक CPCB स्टेशन स्थिति: ${snapshot.cpcbStationStatus}

## 1. वर्तमान वायु गुणवत्ता सारांश
- ${snapshot.officialCpcbConnected ? 'आधिकारिक CPCB NAQI' : 'मॉडल AQI (CPCB पैमाना)'}: ${isUnavailable ? 'UNAVAILABLE (उपलब्ध नहीं)' : `${snapshot.aqi} (${snapshot.category})`}
- प्रमुख प्रदूषक: ${snapshot.dominantPollutant}
- स्वास्थ्य प्रभाव: ${snapshot.healthImpact}
${
  snapshot.nearestStation
    ? `- स्थानीय स्टेशन स्थिति: ${snapshot.nearestStation.stationCoverageLabel} · निकटतम CAAQMS संदर्भ: ${snapshot.nearestStation.name} (${snapshot.nearestStation.distanceKm} किमी दूर · लाइव फ़ीड ${snapshot.nearestStation.liveFeedStatus})`
    : ''
}

## 2. प्रमुख प्रदूषक
${
  snapshot.pollutants.length > 0
    ? snapshot.pollutants.map((p) => `- ${p.formula}: ${p.value} ${p.unit} (Sub-AQI ${p.subIndex} · ${p.status})`).join('\n')
    : '- मान्य प्रदूषक डेटा उपलब्ध नहीं है।'
}

## 3. 24h – 7-दिन पूर्वानुमान (अनिश्चितता सहित)
${
  snapshot.predictiveSummary
    ? `- 24h औसत: AQI ${h24?.avgAqi ?? '—'} (सीमा ${h24?.minAqi}–${h24?.maxAqi}, ±${h24?.uncertaintyPct}%)
- 3-दिन औसत: AQI ${h72?.avgAqi ?? h48?.avgAqi ?? '—'} (सीमा ${(h72 ?? h48)?.minAqi}–${(h72 ?? h48)?.maxAqi}, ±${(h72 ?? h48)?.uncertaintyPct}%)
- 7-दिन औसत: AQI ${h168?.avgAqi ?? '—'} (सीमा ${h168?.minAqi ?? '—'}–${h168?.maxAqi ?? '—'}, ±${h168?.uncertaintyPct ?? '—'}%)
- सबसे स्वच्छ खिड़की: ${snapshot.predictiveSummary.cleanestWindowLabel} (AQI ${snapshot.predictiveSummary.cleanestWindowAqi})`
    : '- पूर्वानुमान उपलब्ध नहीं है।'
}

## 4. परिवार और इको प्रभाव (ESTIMATE)
- परिवार प्रोफ़ाइल: ${household.cohorts.join(', ') || 'सामान्य'} | यात्रा: ${household.commuteMode} | HEPA: ${household.hasHepaPurifier ? 'सक्रिय' : 'रिपोर्ट नहीं'}
- आज के पूर्ण मिशन (${completedMissions.length}/${missions.length}): अनुमानित ${co2SavedKg} kg CO₂e और ${pmAvoidedMg} mg PM2.5 बचाया गया (ESTIMATE)

---
अस्वीकरण: यह रिपोर्ट केवल पर्यावरणीय जानकारी के लिए है, चिकित्सा निदान नहीं।
`
      : `# BREATHEWISE AI — Daily Pollution Brief (${dateLabel})
Location: ${locationLine} (${Number.isFinite(snapshot.city.lat) ? `${snapshot.city.lat.toFixed(2)}°N, ${snapshot.city.lon.toFixed(2)}°E` : 'N/A'})
Data Provenance: ${snapshot.provenance} | Source: ${snapshot.sourceName}
Measurement Type: ${snapshot.measurementType}
Official CPCB Station Feed: ${snapshot.cpcbStationStatus}

## 1. Current Air Quality Overview
- ${aqiScaleTitle}: ${isUnavailable ? 'UNAVAILABLE (Telemetry missing — no figure fabricated)' : `${snapshot.aqi} (${snapshot.category})`}
- Dominant Pollutant: ${snapshot.dominantPollutant}
- Advisory: ${snapshot.healthImpact}
${
  snapshot.nearestStation
    ? `- Monitoring Coverage: ${snapshot.nearestStation.stationCoverageLabel} · Nearest CAAQMS Station: ${snapshot.nearestStation.name} (${snapshot.nearestStation.agency}, ${snapshot.nearestStation.distanceKm} km away · Feed: ${snapshot.nearestStation.liveFeedStatus})`
    : ''
}

## 2. Pollutant Breakdown
${
  snapshot.pollutants.length > 0
    ? snapshot.pollutants.map((p) => `- ${p.formula}: ${p.value} ${p.unit} (Sub-Index ${p.subIndex} · ${p.status})`).join('\n')
    : '- Pollutant readings unavailable.'
}

## 3. 24h, 3-Day & 7-Day Predictive Outlook
${
  snapshot.predictiveSummary
    ? `- Next 24h: Avg AQI ${h24?.avgAqi ?? '—'} (Band ${h24?.minAqi}–${h24?.maxAqi}, ±${h24?.uncertaintyPct}% · ${h24?.confidenceLabel} confidence)
- 48h Horizon: Avg AQI ${h48?.avgAqi ?? '—'} (Band ${h48?.minAqi}–${h48?.maxAqi}, ±${h48?.uncertaintyPct}% · ${h48?.confidenceLabel} confidence)
- 3-Day Horizon: Avg AQI ${h72?.avgAqi ?? '—'} (Band ${h72?.minAqi}–${h72?.maxAqi}, ±${h72?.uncertaintyPct}% · ${h72?.confidenceLabel} confidence)
- 7-Day Outlook: Avg AQI ${h168?.avgAqi ?? '—'} (Band ${h168?.minAqi ?? '—'}–${h168?.maxAqi ?? '—'}, ±${h168?.uncertaintyPct ?? '—'}% · ${h168?.confidenceLabel ?? 'Indicative'})
- Cleanest Window (Next 24h): ${snapshot.predictiveSummary.cleanestWindowLabel} (AQI ${snapshot.predictiveSummary.cleanestWindowAqi})
- Peak Risk Window (Next 24h): ${snapshot.predictiveSummary.peakRiskWindowLabel} (AQI ${snapshot.predictiveSummary.peakRiskWindowAqi})`
    : '- Predictive forecast unavailable.'
}

## 4. Household Protection & Eco Impact (ESTIMATE)
- Household Cohorts: ${household.cohorts.join(', ') || 'General'} | Primary Commute: ${household.commuteMode} | Indoor HEPA: ${household.hasHepaPurifier ? 'Available' : 'Not reported'}
- Completed Eco Missions (${completedMissions.length}/${missions.length}): Est. ${co2SavedKg} kg CO2e avoided & ~${pmAvoidedMg} mg PM2.5 avoided (ESTIMATE)

## 5. Methodology & Disclaimer
- ${snapshot.aqiMethodology.calculationProvenance}
- Medical Disclaimer: Informational environmental guidance only; consult a qualified physician for acute respiratory symptoms.
`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(briefMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      handleDownload('md');
    }
  }

  const snap = snapshot;

  function handleDownload(format: 'md' | 'json') {
    const content =
      format === 'json'
        ? JSON.stringify(
            {
              generatedAtIso: new Date().toISOString(),
              city: snap.city,
              provenance: snap.provenance,
              cpcbStationStatus: snap.cpcbStationStatus,
              aqi: snap.aqi,
              category: snap.category,
              dominantPollutant: snap.dominantPollutant,
              nearestStation: snap.nearestStation,
              predictiveSummary: snap.predictiveSummary,
              pollutants: snap.pollutants,
              householdProfile: household,
              sessionEcoEstimate: {
                completedCount: completedMissions.length,
                estimatedCo2SavedKg: co2SavedKg,
                estimatedPm25AvoidedMg: pmAvoidedMg,
              },
            },
            null,
            2
          )
        : briefMarkdown;
    const mime = format === 'json' ? 'application/json;charset=utf-8;' : 'text/markdown;charset=utf-8;';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `breathewise-daily-brief-${snap.city.id}-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daily-brief-title"
    >
      <div className="w-full max-w-2xl bg-[#0B132B] rounded-2xl shadow-2xl border border-cyan-500/25 overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3 bg-[#091024]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h2 id="daily-brief-title" className="font-display text-base font-bold text-white">
                {language === 'hi' ? 'दैनिक प्रदूषण संक्षिप्त रिपोर्ट' : 'Daily Pollution Brief'}
              </h2>
              <p className="text-xs text-slate-400">
                {locationLine} · {dateLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ProvenanceBadge provenance={snapshot.provenance} />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Daily Brief"
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs tabular-nums">
            <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
              <span className="text-slate-400 block">{aqiScaleTitle}</span>
              <span className="font-display text-xl font-extrabold text-white">
                {isUnavailable ? 'UNAVAILABLE' : `${snapshot.aqi} (${snapshot.category})`}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
              <span className="text-slate-400 block">
                {language === 'hi' ? 'अगले 24h पूर्वानुमान' : 'Next 24h Forecast'}
              </span>
              <span className="font-display text-xl font-extrabold text-violet-300">
                {h24 ? `${h24.avgAqi} (±${h24.uncertaintyPct}%)` : '—'}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
              <span className="text-slate-400 block">
                {language === 'hi' ? 'आज की अनुमानित बचत' : "Today's Est. Savings"}
              </span>
              <span className="font-display text-xl font-extrabold text-emerald-300">
                {co2SavedKg} kg CO₂e
              </span>
            </div>
          </div>

          <pre className="p-4 rounded-xl bg-[#050A18] border border-slate-800 text-slate-200 text-xs font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto max-h-72">
            {briefMarkdown}
          </pre>
        </div>

        <div className="px-6 py-4 border-t border-slate-800 bg-[#091024] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied
                ? language === 'hi'
                  ? 'कॉपी हो गया!'
                  : 'Copied Brief'
                : language === 'hi'
                  ? 'टेक्स्ट कॉपी करें'
                  : 'Copy Shareable Text'}
            </button>
            <button
              type="button"
              onClick={() => handleDownload('md')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              {language === 'hi' ? 'डाउनलोड (.md)' : 'Download (.md)'}
            </button>
            <button
              type="button"
              onClick={() => handleDownload('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:bg-slate-800"
            >
              <Share2 className="w-3.5 h-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-200 text-xs font-semibold hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" />
              {language === 'hi' ? 'प्रिंट' : 'Print / Save PDF'}
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
          >
            {language === 'hi' ? 'बंद करें' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
