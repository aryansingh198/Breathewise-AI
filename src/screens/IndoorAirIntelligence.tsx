import { useState } from 'react';
import { Fan, Home, Info, Radio, Wind } from 'lucide-react';
import { ProvenanceBadge } from '../components/ProvenanceBadge';
import type { CityAirSnapshot, IndoorRoom } from '../types/airQuality';
import { computeCpcbSubIndex, getCpcbCategory, getCpcbStyling } from '../utils/cpcb';

interface IndoorAirIntelligenceProps {
  snapshot: CityAirSnapshot | null;
}

const INITIAL_ROOMS: IndoorRoom[] = [
  {
    id: 'living',
    name: 'Living Room',
    floorAreaSqFt: 280,
    basePm25Ratio: 0.62,
    baseCo2Ppm: 720,
    humidityPct: 52,
    purifierMode: 'auto',
    windowState: 'sealed',
    exhaustActive: false,
    sensorStatus: 'DEMO_SIMULATED',
  },
  {
    id: 'bedroom',
    name: 'Master Bedroom',
    floorAreaSqFt: 210,
    basePm25Ratio: 0.54,
    baseCo2Ppm: 860,
    humidityPct: 54,
    purifierMode: 'eco',
    windowState: 'sealed',
    exhaustActive: false,
    sensorStatus: 'DEMO_SIMULATED',
  },
  {
    id: 'kids',
    name: 'Kids / Study Room',
    floorAreaSqFt: 165,
    basePm25Ratio: 0.58,
    baseCo2Ppm: 680,
    humidityPct: 50,
    purifierMode: 'auto',
    windowState: 'cracked',
    exhaustActive: false,
    sensorStatus: 'HARDWARE_UNAVAILABLE',
  },
  {
    id: 'kitchen',
    name: 'Kitchen & Dining',
    floorAreaSqFt: 140,
    basePm25Ratio: 0.85,
    baseCo2Ppm: 940,
    humidityPct: 59,
    purifierMode: 'off',
    windowState: 'cracked',
    exhaustActive: true,
    sensorStatus: 'DEMO_SIMULATED',
  },
];

export function IndoorAirIntelligence({ snapshot }: IndoorAirIntelligenceProps) {
  const [rooms, setRooms] = useState<IndoorRoom[]>(INITIAL_ROOMS);
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});

  const pm25Val = snapshot?.pollutants.find((p) => p.id === 'pm25')?.value ?? null;
  const outdoorUnavailable = !snapshot || snapshot.provenance === 'UNAVAILABLE' || pm25Val === null;
  const outdoorPm25 = pm25Val ?? 0;
  const outdoorAqi = snapshot?.aqi ?? 0;
  const cityName = snapshot?.city.name ?? 'Selected City';

  const updateRoom = (roomId: string, patch: Partial<IndoorRoom>) => {
    setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, ...patch } : r)));
  };

  const applyManualReading = (roomId: string) => {
    const val = Number(manualInputs[roomId]);
    if (!Number.isFinite(val) || val < 0 || val > 999) return;
    updateRoom(roomId, {
      sensorStatus: 'MANUAL_ENTRY',
      manualPm25: Number(val.toFixed(1)),
      manualUpdatedIso: new Date().toISOString(),
    });
  };

  const calculateEstimatedIndoorPm25 = (room: IndoorRoom): number | null => {
    if (room.sensorStatus === 'MANUAL_ENTRY' && room.manualPm25 !== undefined) {
      return room.manualPm25;
    }
    if (outdoorUnavailable) {
      return null;
    }
    const purifierFactor =
      room.purifierMode === 'turbo'
        ? 0.34
        : room.purifierMode === 'auto'
          ? 0.48
          : room.purifierMode === 'eco'
            ? 0.66
            : 1.0;

    const windowInfiltration =
      room.windowState === 'cross-ventilated' ? 0.92 : room.windowState === 'cracked' ? 0.72 : 0.45;

    const exhaustRelief = room.id === 'kitchen' ? (room.exhaustActive ? 0.68 : 1.32) : 1.0;

    return Number(
      Math.max(6, outdoorPm25 * room.basePm25Ratio * purifierFactor * (windowInfiltration / 0.55) * exhaustRelief).toFixed(1)
    );
  };

  const ventilationSafe = !outdoorUnavailable && outdoorAqi <= 100;

  return (
    <div className="space-y-6">
      {/* Top Ventilation Guidance Card */}
      <section className="bw-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-cyan-300/90">
              <span>Indoor Environmental Control</span>
              <span aria-hidden="true">·</span>
              <span>
                {outdoorUnavailable ? `Outdoor ${cityName} telemetry unavailable` : `Outdoor ${cityName} AQI ${outdoorAqi}`}
              </span>
            </div>
            <h1 className="font-display text-2xl font-bold text-white mt-1">
              Indoor Air Intelligence
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-2xl">
              Manage room-level filtration, window ventilation states, and distinguish sample/estimated baselines from physical IoT sensors.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ProvenanceBadge provenance="DEMO DATA" />
            <ProvenanceBadge provenance="ESTIMATE" />
          </div>
        </div>

        <div
          className={`mt-5 p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
            outdoorUnavailable
              ? 'bg-red-500/15 border-red-500/35 text-red-100'
              : ventilationSafe
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-100'
                : 'bg-amber-500/15 border-amber-500/35 text-amber-100'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs leading-relaxed">
            <Wind className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong className="text-white">Ventilation Strategy: </strong>
              {outdoorUnavailable
                ? `Outdoor telemetry for ${cityName} is currently unavailable, so modeled room infiltration estimates are withheld. Retry Live Sync, switch to Demo Data, or enter a handheld PM2.5 reading below.`
                : ventilationSafe
                  ? `Outdoor air in ${cityName} (${outdoorPm25} µg/m³ PM2.5) is favorable. Cross-ventilate rooms for 30 minutes to flush CO₂.`
                  : `Outdoor PM2.5 in ${cityName} is ${outdoorPm25} µg/m³ (${snapshot?.provenance ?? 'ESTIMATE'} AQI ${outdoorAqi} · CPCB scale). Keep exterior windows sealed and rely on HEPA filtration; open windows briefly only if CO₂ exceeds 1,100 ppm.`}
            </div>
          </div>
        </div>
      </section>

      {/* Hardware Sensor Transparency Banner */}
      <div className="bw-card rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-300">
        <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
        <div>
          <strong className="text-white">Real Sensor vs Sample Data Policy:</strong> No physical Matter/MQTT air quality monitor is paired to this browser session. Rooms labeled <strong className="text-amber-300">DEMO DATA</strong> use modeled infiltration estimates; the Kids / Study Room demonstrates an <strong className="text-red-300">UNAVAILABLE</strong> hardware sensor state. You can enter a real reading from a handheld laser monitor in any room card.
        </div>
      </div>

      {/* Room Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {rooms.map((room) => {
          const isHardwareUnavailable = room.sensorStatus === 'HARDWARE_UNAVAILABLE';
          const estPm25 = calculateEstimatedIndoorPm25(room);
          const roomSubAqi = estPm25 !== null ? computeCpcbSubIndex('pm25', estPm25) : null;
          const roomCat = roomSubAqi !== null ? getCpcbCategory(roomSubAqi) : 'Satisfactory';
          const rStyle = getCpcbStyling(roomCat);

          return (
            <section key={room.id} className="bw-card rounded-2xl p-6 flex flex-col justify-between space-y-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center">
                      <Home className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-white">{room.name}</h2>
                      <p className="text-xs text-slate-400 tabular-nums">{room.floorAreaSqFt} sq ft</p>
                    </div>
                  </div>

                  {isHardwareUnavailable ? (
                    <ProvenanceBadge provenance="UNAVAILABLE" detail="Physical sensor disconnected" />
                  ) : room.sensorStatus === 'MANUAL_ENTRY' ? (
                    <ProvenanceBadge provenance="LIVE DATA" detail="User-entered handheld monitor value" />
                  ) : (
                    <ProvenanceBadge provenance="DEMO DATA" detail="Modeled indoor infiltration estimate" />
                  )}
                </div>

                {isHardwareUnavailable ? (
                  <div className="mt-4 p-4 rounded-xl bg-red-500/15 border border-red-500/35 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-red-200">
                      <Radio className="w-4 h-4" />
                      <span>Physical Sensor Disconnected (MQTT / Matter Offline)</span>
                    </div>
                    <p className="text-xs text-red-100/80 leading-relaxed">
                      No real sensor telemetry is available for {room.name}. Pair a monitor, switch to Demo Modeling, or enter a manual reading below.
                    </p>
                    <button
                      type="button"
                      onClick={() => updateRoom(room.id, { sensorStatus: 'DEMO_SIMULATED' })}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 border border-red-500/40 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Enable Modeled Demo Estimate
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-3 gap-3 py-3 border-y border-slate-800 tabular-nums">
                    <div>
                      <span className="text-[11px] text-slate-400">
                        {room.sensorStatus === 'MANUAL_ENTRY' ? 'Measured PM2.5' : 'Est. PM2.5'}
                      </span>
                      <p className="font-display text-2xl font-extrabold text-white mt-0.5">
                        {estPm25 !== null ? (
                          <>
                            {estPm25}
                            <span className="text-xs font-normal text-slate-400 ml-1">µg/m³</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">Est. Room AQI</span>
                      <p
                        className={`font-display text-xl font-bold mt-0.5 ${
                          roomSubAqi !== null ? rStyle.textClass : 'text-slate-500'
                        }`}
                      >
                        {roomSubAqi !== null ? `${roomSubAqi} · ${roomCat}` : 'Unavailable'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-400">Sample CO₂ / RH</span>
                      <p className="text-sm font-semibold text-slate-200 mt-1">
                        {room.windowState === 'cross-ventilated' ? 510 : room.baseCo2Ppm} ppm
                      </p>
                      <p className="text-[11px] text-slate-400">{room.humidityPct}% RH</p>
                    </div>
                  </div>
                )}

                {/* Controls */}
                <div className="mt-4 space-y-3">
                  <div>
                    <span className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                      <Fan className="w-3.5 h-3.5 text-cyan-400" />
                      HEPA Purifier Speed (CADR Control)
                    </span>
                    <div className="grid grid-cols-4 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                      {(['off', 'eco', 'auto', 'turbo'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateRoom(room.id, { purifierMode: mode })}
                          className={`py-1.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                            room.purifierMode === mode
                              ? 'bg-cyan-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Window Ventilation State
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg">
                      {(
                        [
                          { id: 'sealed', label: 'Sealed' },
                          { id: 'cracked', label: 'Cracked' },
                          { id: 'cross-ventilated', label: 'Cross-Vent' },
                        ] as const
                      ).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => updateRoom(room.id, { windowState: w.id })}
                          className={`py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                            room.windowState === w.id
                              ? 'bg-cyan-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {room.id === 'kitchen' && (
                    <label className="flex items-center justify-between pt-1 text-xs font-semibold text-slate-300 cursor-pointer">
                      <span>Cooking Chimney / Exhaust Hood Active</span>
                      <input
                        type="checkbox"
                        checked={room.exhaustActive}
                        onChange={(e) => updateRoom(room.id, { exhaustActive: e.target.checked })}
                        className="w-4 h-4 accent-cyan-400 rounded"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Manual Handheld Reading Entry */}
              <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={999}
                  step="0.5"
                  value={manualInputs[room.id] ?? ''}
                  onChange={(e) => setManualInputs((p) => ({ ...p, [room.id]: e.target.value }))}
                  placeholder="Enter handheld PM2.5 (µg/m³)"
                  className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-700 bg-slate-900 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => applyManualReading(room.id)}
                  className="h-9 px-3.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400 transition-colors whitespace-nowrap"
                >
                  Log Reading
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
