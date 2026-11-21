import type { CpcbCategory, DataProvenance } from '../types/airQuality';
import { getCpcbStyling } from '../utils/cpcb';

interface AqiGaugeProps {
  aqi: number;
  category: CpcbCategory;
  dominantPollutant: string;
  provenance?: DataProvenance;
  officialCpcbConnected?: boolean;
  unavailable?: boolean;
}

function getGaugeMethodologyLabel(
  provenance?: DataProvenance,
  officialCpcbConnected?: boolean,
  unavailable?: boolean
): string {
  if (unavailable || provenance === 'UNAVAILABLE') return 'TELEMETRY UNAVAILABLE';
  if (officialCpcbConnected && provenance === 'LIVE DATA') return 'OFFICIAL CPCB NAQI';
  if (provenance === 'DEMO DATA') return 'DEMO AQI · CPCB SCALE';
  if (provenance === 'STALE') return 'STALE CAMS · CPCB SCALE';
  return 'CAMS MODEL · CPCB SCALE';
}

export function AqiGauge({
  aqi,
  category,
  dominantPollutant,
  provenance,
  officialCpcbConnected,
  unavailable,
}: AqiGaugeProps) {
  const style = getCpcbStyling(category);
  const clamped = Math.max(0, Math.min(500, aqi));
  const pct = unavailable ? 0 : clamped / 500;
  const gaugeLabel = getGaugeMethodologyLabel(provenance, officialCpcbConnected, unavailable);

  // Semicircle arc math (radius 82, center 110,104)
  const r = 82;
  const cx = 110;
  const cy = 104;
  const circumference = Math.PI * r;
  const dashOffset = circumference * (1 - pct);

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative w-[220px] h-[132px]">
        <svg viewBox="0 0 220 132" className="w-full h-full overflow-visible" aria-label={`${gaugeLabel} ${aqi} ${category}`}>
          {/* Track Arc */}
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="#1E293B"
            strokeWidth="14"
            strokeLinecap="round"
          />
          {/* Value Arc */}
          {!unavailable && (
            <path
              d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
              fill="none"
              stroke={style.colorHex}
              strokeWidth="14"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{
                transition: 'stroke-dashoffset 450ms cubic-bezier(0.16, 1, 0.3, 1)',
                filter: `drop-shadow(0 0 10px ${style.colorHex}55)`,
              }}
            />
          )}
          {/* Scale End Labels */}
          <text x="20" y="124" className="fill-slate-400 text-[10px] font-mono">
            0
          </text>
          <text x="184" y="124" className="fill-slate-400 text-[10px] font-mono">
            500
          </text>
        </svg>

        <div className="absolute inset-x-0 bottom-3 flex flex-col items-center text-center">
          <span className="text-[10px] font-semibold tracking-wide text-cyan-300/90 uppercase">
            {gaugeLabel}
          </span>
          <span className="font-display text-[44px] leading-none font-extrabold tracking-tight text-white tabular-nums mt-0.5">
            {unavailable ? '—' : aqi}
          </span>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2 text-sm">
        <span
          className="inline-block w-2.5 h-2.5 rounded-full"
          style={{ backgroundColor: unavailable ? '#64748B' : style.colorHex }}
          aria-hidden="true"
        />
        <span className="font-semibold text-slate-100">
          {unavailable ? 'Telemetry Unavailable' : category}
        </span>
        {!unavailable && (
          <>
            <span className="text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-400 text-xs">
              Primary: <strong className="font-semibold text-white">{dominantPollutant}</strong>
            </span>
          </>
        )}
      </div>
    </div>
  );
}
