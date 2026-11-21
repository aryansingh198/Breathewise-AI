import { AlertTriangle, RefreshCw } from 'lucide-react';

export function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-label="Loading air quality data">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bw-card rounded-2xl p-6 h-72 bg-slate-900/60" />
        <div className="lg:col-span-7 bw-card rounded-2xl p-6 h-72 bg-slate-900/60" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <div key={n} className="bw-card rounded-2xl p-5 h-36 bg-slate-900/60" />
        ))}
      </div>
    </div>
  );
}

interface UnavailablePanelProps {
  title: string;
  message: string;
  onRetry?: () => void;
  onSwitchDemo?: () => void;
}

export function UnavailablePanel({ title, message, onRetry, onSwitchDemo }: UnavailablePanelProps) {
  return (
    <div className="bw-card rounded-2xl p-6 border-red-500/40 bg-red-950/30">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-red-500/20 text-red-300 border border-red-500/35 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-white">{title}</h3>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Live Sync
            </button>
          )}
          {onSwitchDemo && (
            <button
              type="button"
              onClick={onSwitchDemo}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-600 bg-slate-900/80 text-slate-200 text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Use Calibrated Demo Data
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
