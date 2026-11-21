import { useState } from 'react';
import { CheckCircle2, Circle, Info, Leaf, Plus } from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type { CityAirSnapshot, EcoMission } from '../types/airQuality';

interface EcoLifestylePlannerProps {
  snapshot: CityAirSnapshot | null;
  missions: EcoMission[];
  onToggleMission: (id: string) => void;
  onAddMission: (mission: Omit<EcoMission, 'id' | 'completed'>) => void;
}

const TRANSPORT_MODES = [
  {
    mode: 'Metro Rail / Suburban Electric Train',
    co2GramsPerKm: 28,
    pm25MgPerKm: 1.2,
    note: 'Electric traction with zero tailpipe emissions along urban street corridors.',
  },
  {
    mode: 'Bicycle / Walking (Green Corridor)',
    co2GramsPerKm: 0,
    pm25MgPerKm: 0,
    note: 'Zero emissions; pair with N95 mask when city AQI (CPCB scale) exceeds 150.',
  },
  {
    mode: 'Shared EV Cab / E-Auto',
    co2GramsPerKm: 62,
    pm25MgPerKm: 3.1,
    note: 'Eliminates tailpipe NO₂; only brake/tire dust persists.',
  },
  {
    mode: 'Solo Petrol Hatchback',
    co2GramsPerKm: 148,
    pm25MgPerKm: 9.4,
    note: 'Higher per-passenger CO₂e and urban NOₓ/PM2.5 exhaust.',
  },
  {
    mode: 'Solo Diesel SUV',
    co2GramsPerKm: 215,
    pm25MgPerKm: 24.0,
    note: 'Highest roadside fine particulate and nitrogen dioxide emission profile.',
  },
];

export function EcoLifestylePlanner({
  snapshot,
  missions,
  onToggleMission,
  onAddMission,
}: EcoLifestylePlannerProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | EcoMission['category']>('all');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<EcoMission['category']>('commute');
  const [tripKm, setTripKm] = useState(14);

  const cityName = snapshot?.city.name ?? 'Selected City';
  const filtered =
    categoryFilter === 'all' ? missions : missions.filter((m) => m.category === categoryFilter);

  const totalCo2Saved = missions
    .filter((m) => m.completed)
    .reduce((sum, m) => sum + m.estimatedCo2SavedKg, 0);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddMission({
      title: newTitle.trim(),
      category: newCategory,
      description: `Custom clean-air habit for ${cityName} daily routine.`,
      estimatedCo2SavedKg: newCategory === 'commute' ? 2.4 : 1.1,
      estimatedPm25AvoidedMg: newCategory === 'commute' ? 14 : 6,
      impactRationale: 'Estimated based on standard urban household & passenger-km emission factors.',
      isCustom: true,
    });
    setNewTitle('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>Low-Emission Daily Routines</span>
              <span aria-hidden="true">·</span>
              <span>{cityName}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              Eco Lifestyle Planner
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Adopt low-emission daily habits, compare transport alternatives, and track estimated emissions avoided.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right tabular-nums">
              <span className="text-[11px] text-slate-400">Completed Today (Est.)</span>
              <p className="font-display text-xl font-extrabold text-emerald-400">
                {totalCo2Saved.toFixed(1)} kg CO₂e
              </p>
            </div>
            <ProvenanceBadge provenance="ESTIMATE" />
          </div>
        </div>
      </section>

      {/* Personalized Eco Missions */}
      <section className="bw-card rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Leaf className="w-5 h-5 text-emerald-400" />
            <h2 className="font-display text-lg font-bold text-white">
              Daily Low-Emission Missions
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
            {(['all', 'commute', 'energy', 'household', 'advocacy'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors ${
                  categoryFilter === cat
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800">
          {filtered.map((m) => (
            <div key={m.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => onToggleMission(m.id)}
                className="flex items-start gap-3 text-left group"
              >
                {m.completed ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-5 h-5 text-slate-500 group-hover:text-cyan-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <span
                    className={`text-sm font-bold ${
                      m.completed ? 'line-through text-slate-500' : 'text-white'
                    }`}
                  >
                    {m.title}
                  </span>
                  <p className="text-xs text-slate-300 mt-0.5">{m.description}</p>
                  <p className="text-[11px] text-slate-400 mt-1">{m.impactRationale}</p>
                </div>
              </button>

              <div className="text-left sm:text-right shrink-0 tabular-nums pl-8 sm:pl-0">
                <span className="text-xs font-bold text-emerald-300">
                  Est. {m.estimatedCo2SavedKg} kg CO₂e
                </span>
                <p className="text-[11px] text-slate-400">
                  ~{m.estimatedPm25AvoidedMg} mg PM2.5 avoided
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Add Custom Habit */}
        <form onSubmit={handleCreate} className="pt-4 border-t border-slate-800 flex flex-wrap gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a custom low-emission routine (e.g., Batch weekly groceries in one EV trip)"
            className="flex-1 min-w-[220px] h-10 px-3.5 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as EcoMission['category'])}
            className="h-10 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs font-medium text-slate-100"
          >
            <option value="commute">Commute</option>
            <option value="energy">Energy</option>
            <option value="household">Household</option>
            <option value="advocacy">Community</option>
          </select>
          <button
            type="submit"
            disabled={!newTitle.trim()}
            className="h-10 px-4 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Mission
          </button>
        </form>
      </section>

      {/* Sustainable Transport Comparison */}
      <section className="bw-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">
              Sustainable Transport Alternatives
            </h2>
            <p className="text-xs text-slate-400">
              Compare estimated emissions for a daily round-trip commute distance
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <label htmlFor="trip-km" className="font-semibold text-slate-300">
              Round-trip: <strong className="text-cyan-300">{tripKm} km</strong>
            </label>
            <input
              id="trip-km"
              type="range"
              min={2}
              max={50}
              value={tripKm}
              onChange={(e) => setTripKm(Number(e.target.value))}
              className="w-32 accent-cyan-400"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-semibold">Transport Mode</th>
                <th className="py-2.5 px-4 font-semibold text-right">Est. CO₂e ({tripKm} km)</th>
                <th className="py-2.5 px-4 font-semibold text-right">Est. Local PM2.5</th>
                <th className="py-2.5 pl-4 font-semibold">Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 tabular-nums">
              {TRANSPORT_MODES.map((t) => {
                const co2Kg = ((t.co2GramsPerKm * tripKm) / 1000).toFixed(2);
                const pmMg = (t.pm25MgPerKm * tripKm).toFixed(1);
                return (
                  <tr key={t.mode} className="hover:bg-slate-900/60">
                    <td className="py-3 pr-4 font-semibold text-white">{t.mode}</td>
                    <td className="py-3 px-4 text-right font-mono text-cyan-200">{co2Kg} kg</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-200">{pmMg} mg</td>
                    <td className="py-3 pl-4 text-slate-300">{t.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="pt-3 border-t border-slate-800 flex items-start gap-2 text-[11px] text-slate-400">
          <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <span>
            Methodology (<strong className="text-slate-200">ESTIMATE</strong>): Emission intensities use average Indian urban grid & BS-VI fleet lifecycle factors (g CO₂e/passenger-km and mg PM2.5/km). Actual figures vary by vehicle occupancy and grid renewable share.
          </span>
        </div>
      </section>
    </div>
  );
}
