import { useState } from 'react';
import { CalendarClock, HeartPulse, ShieldAlert, Users } from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type { CityAirSnapshot, FamilyMemberProfile } from '../types/airQuality';
import { getCpcbStyling } from '../utils/cpcb';

interface FamilyProtectionProps {
  snapshot: CityAirSnapshot | null;
  selectedGroups: string[];
  onToggleGroup: (id: string) => void;
}

const FAMILY_COHORTS: FamilyMemberProfile[] = [
  {
    id: 'children',
    label: 'Children (Ages 2–12)',
    group: 'children',
    sensitivityMultiplier: 1.35,
    description: 'Developing lungs & higher breathing rate per body weight during outdoor play.',
  },
  {
    id: 'elderly',
    label: 'Elderly (65+ Years)',
    group: 'elderly',
    sensitivityMultiplier: 1.4,
    description: 'Elevated cardiovascular and lower-airway sensitivity to PM2.5 and NO₂.',
  },
  {
    id: 'respiratory',
    label: 'Asthma / Respiratory Sensitive',
    group: 'respiratory',
    sensitivityMultiplier: 1.5,
    description: 'Higher risk of bronchospasm during sudden particulate or ozone spikes.',
  },
  {
    id: 'adults',
    label: 'Active Adults',
    group: 'adults',
    sensitivityMultiplier: 1.0,
    description: 'Standard adult baseline; reduce intense outdoor exertion at Poor+ AQI.',
  },
];

export function FamilyProtection({
  snapshot,
  selectedGroups,
  onToggleGroup,
}: FamilyProtectionProps) {
  const [activityFilter, setActivityFilter] = useState<'all' | 'safe-only'>('all');

  const telemetryUnavailable = !snapshot || snapshot.provenance === 'UNAVAILABLE' || snapshot.aqi <= 0;
  const aqi = telemetryUnavailable ? 0 : snapshot.aqi;
  const cityName = snapshot?.city.name ?? 'Selected City';
  const cat = snapshot?.category ?? 'Satisfactory';
  const style = getCpcbStyling(cat);

  const hourlyWindows = (snapshot?.hourlyTrend ?? []).slice(0, 12).map((pt) => {
    const status =
      pt.aqi <= 100
        ? 'Safe Window'
        : pt.aqi <= 200
          ? 'Short Caution (<30m)'
          : 'Indoors Recommended';
    return {
      ...pt,
      status,
    };
  });

  const visibleWindows =
    activityFilter === 'safe-only'
      ? hourlyWindows.filter((w) => w.status === 'Safe Window')
      : hourlyWindows;

  return (
    <div className="space-y-6">
      {/* Header & Cohort Selector */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>Household Safety Planning</span>
              <span aria-hidden="true">·</span>
              <span>{cityName}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              Family Protection Guidance
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Tailor outdoor activity windows and protective precautions for children, older adults, and sensitive household members.
            </p>
          </div>
          {snapshot && <ProvenanceBadge provenance={snapshot.provenance} />}
        </div>

        <div className="mt-5 pt-5 border-t border-slate-800">
          <p className="text-xs font-semibold text-slate-200 mb-3 flex items-center gap-1.5">
            <Users className="w-4 h-4 text-cyan-400" />
            Select Household Profiles to Tailor Guidance
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {FAMILY_COHORTS.map((c) => {
              const active = selectedGroups.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onToggleGroup(c.id)}
                  className={`text-left p-3.5 rounded-xl border transition-colors ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/15'
                      : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{c.label}</span>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] font-bold ${
                        active
                          ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                          : 'border-slate-600 bg-slate-900'
                      }`}
                    >
                      {active ? '✓' : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 mt-1.5 leading-relaxed">{c.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Cohort-Specific Guidance */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bw-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-white">
              Child-Friendly Recommendations
            </h2>
            <span className={`text-xs font-semibold ${telemetryUnavailable ? 'text-red-300' : style.textClass}`}>
              {telemetryUnavailable ? 'AQI Unavailable' : `AQI ${aqi} (${cat})`}
            </span>
          </div>
          <ul className="space-y-2.5 text-sm text-slate-300 leading-relaxed">
            <li>
              • <strong className="text-white">Playtime Scheduling:</strong>{' '}
              {telemetryUnavailable
                ? `Air telemetry for ${cityName} is currently unavailable. Verify local conditions or switch to Demo Data before prolonged outdoor play.`
                : aqi <= 100
                  ? 'Outdoor park and sports activities are generally safe today.'
                  : aqi <= 200
                    ? 'Shift outdoor play to 13:00–16:00 afternoon window and keep vigorous running under 30 minutes.'
                    : 'Replace outdoor playground sessions with indoor active play; avoid early-morning schoolyard exposure.'}
            </li>
            <li>
              • <strong className="text-white">School Commute:</strong>{' '}
              {telemetryUnavailable
                ? 'Carry a pediatric N95/KF94 mask as a precaution if visible haze or traffic exhaust is present.'
                : aqi > 150
                  ? 'Use a well-fitted pediatric N95/KF94 mask if walking or riding in open vehicles.'
                  : 'Standard transit fine; avoid waiting directly behind idling buses.'}
            </li>
            <li>
              • <strong className="text-white">Hydration & Nasal Hygiene:</strong> Encourage regular water intake and gentle saline rinse after dusty outdoor commutes.
            </li>
          </ul>
        </section>

        <section className="bw-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-white">
              Elderly & Respiratory Recommendations
            </h2>
            <HeartPulse className="w-5 h-5 text-cyan-400" />
          </div>
          <ul className="space-y-2.5 text-sm text-slate-300 leading-relaxed">
            <li>
              • <strong className="text-white">Morning Walk Protocol:</strong>{' '}
              {telemetryUnavailable
                ? 'Telemetry is unavailable; favor indoor walking or wait until afternoon mixing clears any morning haze.'
                : aqi <= 100
                  ? 'Morning walks are favorable; maintain normal pace.'
                  : 'Avoid pre-dawn and early-morning walks when temperature inversion traps PM2.5 close to street level. Walk indoors or mid-afternoon instead.'}
            </li>
            <li>
              • <strong className="text-white">Bedroom Air Quality:</strong>{' '}
              {telemetryUnavailable
                ? 'Keep HEPA filtration on auto/quiet mode if indoor dust or haze is noticeable until live air readings resume.'
                : aqi > 150
                  ? 'Keep bedroom doors/windows sealed overnight and run HEPA filtration on low/quiet mode.'
                  : 'Cross-ventilate mid-day, then close windows near evening peak traffic.'}
            </li>
            <li>
              • <strong className="text-white">Medication Readiness:</strong> Keep prescribed rescue inhalers or cardiac/respiratory medications accessible and monitor for wheezing or chest tightness.
            </li>
          </ul>
        </section>
      </div>

      {/* Outdoor Activity Window Planner */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Hourly Outdoor Activity Planner
              </h2>
              <p className="text-xs text-slate-400">
                Derived from {cityName} observed and modeled forecast hours
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setActivityFilter('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                activityFilter === 'all' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              All Windows
            </button>
            <button
              type="button"
              onClick={() => setActivityFilter('safe-only')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                activityFilter === 'safe-only' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Safe Windows Only
            </button>
          </div>
        </div>

        {telemetryUnavailable || visibleWindows.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-300 bg-slate-900/70 border border-slate-800 rounded-xl">
            {telemetryUnavailable
              ? `Hourly outdoor activity windows are unavailable while ${cityName} telemetry is offline.`
              : `No strictly Safe (≤ 100 AQI) outdoor windows appear in the current 12-hour slice for ${cityName}. Prefer indoor activities and filtered transit.`}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {visibleWindows.map((w) => {
              const badgeColor =
                w.status === 'Safe Window'
                  ? 'text-emerald-200 bg-emerald-500/15 border-emerald-500/35'
                  : w.status === 'Short Caution (<30m)'
                    ? 'text-amber-200 bg-amber-500/15 border-amber-500/35'
                    : 'text-red-200 bg-red-500/15 border-red-500/35';
              return (
                <div key={w.isoTime} className={`p-3 rounded-xl border ${badgeColor} tabular-nums`}>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span>{w.label}</span>
                    <span className="font-bold">AQI {w.aqi}</span>
                  </div>
                  <p className="text-xs font-semibold mt-1.5">{w.status}</p>
                  <p className="text-[10px] opacity-80 mt-0.5">{w.provenance}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Health Disclaimer */}
      <div className="bw-card rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-300">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-white">Health & Medical Disclaimer:</strong> BreatheWise AI provides general environmental guidance aligned with India CPCB NAQI health impact tiers. It is not a medical device and does not replace advice from a qualified physician. Seek prompt medical attention for shortness of breath, chest pain, or acute asthma symptoms.
        </p>
      </div>
    </div>
  );
}
