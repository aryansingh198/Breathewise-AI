import type { DataProvenance } from '../types/airQuality';

interface ProvenanceBadgeProps {
  provenance: DataProvenance;
  detail?: string;
}

const STYLES: Record<
  DataProvenance,
  { label: string; text: string; dot: string; border: string; bg: string }
> = {
  'LIVE DATA': {
    label: 'LIVE',
    text: 'text-emerald-300',
    dot: 'bg-emerald-400',
    border: 'border-emerald-500/35',
    bg: 'bg-emerald-500/15',
  },
  'CAMS MODEL': {
    label: 'MODEL ESTIMATE',
    text: 'text-cyan-300',
    dot: 'bg-cyan-400',
    border: 'border-cyan-500/35',
    bg: 'bg-cyan-500/15',
  },
  'DEMO DATA': {
    label: 'DEMO',
    text: 'text-amber-300',
    dot: 'bg-amber-400',
    border: 'border-amber-500/35',
    bg: 'bg-amber-500/15',
  },
  ESTIMATE: {
    label: 'ESTIMATE',
    text: 'text-sky-300',
    dot: 'bg-sky-400',
    border: 'border-sky-500/35',
    bg: 'bg-sky-500/15',
  },
  FORECAST: {
    label: 'FORECAST',
    text: 'text-violet-300',
    dot: 'bg-violet-400',
    border: 'border-violet-500/35',
    bg: 'bg-violet-500/15',
  },
  STALE: {
    label: 'STALE · MODEL ESTIMATE',
    text: 'text-orange-300',
    dot: 'bg-orange-400',
    border: 'border-orange-500/35',
    bg: 'bg-orange-500/15',
  },
  UNAVAILABLE: {
    label: 'UNAVAILABLE',
    text: 'text-red-300',
    dot: 'bg-red-400',
    border: 'border-red-500/40',
    bg: 'bg-red-500/15',
  },
};

export function ProvenanceBadge({ provenance, detail }: ProvenanceBadgeProps) {
  const s = STYLES[provenance];
  return (
    <span
      title={detail || provenance}
      data-provenance={provenance}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold tracking-wide whitespace-nowrap shrink-0 ${s.bg} ${s.border} ${s.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}
