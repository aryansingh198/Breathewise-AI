import { useEffect, useState } from 'react';
import { CheckCircle2, Globe, LocateFixed, Lock, MapPin, ShieldCheck, X } from 'lucide-react';
import { SHORTCUT_CITIES } from '../data/indianCities';
import type { CityProfile, GpsStatus, HouseholdProfile, LanguageCode } from '../types/airQuality';

interface OnboardingModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  onChangeLanguage: (lang: LanguageCode) => void;
  selectedCity: CityProfile;
  onSelectCity: (city: CityProfile) => void;
  onRequestGps: () => void;
  onOpenManualSearch: () => void;
  gpsStatus: GpsStatus;
  gpsFeedback: string | null;
  household: HouseholdProfile;
  onToggleCohort: (id: string) => void;
  onUpdateHousehold: (patch: Partial<HouseholdProfile>) => void;
}

const COHORT_OPTIONS = [
  { id: 'children', en: 'Children (2–12 yrs)', hi: 'बच्चे (2–12 वर्ष)' },
  { id: 'elderly', en: 'Seniors (65+ yrs)', hi: 'वरिष्ठ नागरिक (65+)' },
  { id: 'respiratory', en: 'Asthma / Respiratory Care', hi: 'अस्थमा / श्वसन संवेदनशील' },
  { id: 'adults', en: 'Active Adults', hi: 'सक्रिय वयस्क' },
];

export function OnboardingModal({
  open,
  onClose,
  language,
  onChangeLanguage,
  selectedCity,
  onSelectCity,
  onRequestGps,
  onOpenManualSearch,
  gpsStatus,
  gpsFeedback,
  household,
  onToggleCohort,
  onUpdateHousehold,
}: OnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-xl bg-[#0B132B] rounded-2xl shadow-2xl border border-cyan-500/25 overflow-hidden">
        {/* Top Progress Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#09132E] via-[#0F234B] to-[#1C1B4B] border-b border-cyan-500/20 text-white flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-mono text-cyan-300 uppercase tracking-wider">
              {language === 'hi' ? `चरण ${step} / 3 · BreatheWise सेटअप` : `Step ${step} of 3 · BreatheWise Command Setup`}
            </span>
            <h2 id="onboarding-title" className="font-display text-lg font-bold mt-0.5 text-white">
              {language === 'hi'
                ? 'BreatheWise AI में आपका स्वागत है'
                : 'Welcome to BreatheWise AI'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Skip onboarding"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/75 border border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  <span>{language === 'hi' ? 'भाषा चुनें / Select Language' : 'Preferred Language'}</span>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => onChangeLanguage('en')}
                    className={`px-3 py-1 rounded text-xs font-semibold ${
                      language === 'en' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLanguage('hi')}
                    className={`px-3 py-1 rounded text-xs font-semibold ${
                      language === 'hi' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    हिन्दी
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-white">
                      {language === 'hi' ? 'ईमानदार डेटा पारदर्शिता:' : 'Strict Telemetry Transparency:'}
                    </strong>{' '}
                    {language === 'hi'
                      ? 'हम Open-Meteo Copernicus CAMS मॉडल डेटा को आधिकारिक CPCB ग्राउंड स्टेशन रीडिंग से अलग दिखाते हैं। यदि कोई डेटा उपलब्ध नहीं है, तो हम कभी भी नकली आंकड़े नहीं बनाते।'
                      : 'We clearly separate Open-Meteo CAMS atmospheric model grids from official CPCB ground stations, and never invent readings when data is unavailable.'}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30">
                  <Lock className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="text-white">
                      {language === 'hi' ? 'गोपनीयता और API सुरक्षा:' : 'Privacy & Credential Safety:'}
                    </strong>{' '}
                    {language === 'hi'
                      ? 'आपकी GPS स्थिति केवल स्थान खोजने के लिए उपयोग होती है और किसी रिमोट डेटाबेस में सेव नहीं की जाती। सभी Gemini API कुंजियाँ सुरक्षित रूप से सर्वर पर रहती हैं।'
                      : 'Your GPS coordinates are used strictly on demand to fetch local forecasts and are never stored on remote databases. AI API keys remain strictly server-side.'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                {language === 'hi'
                  ? 'सटीक AQI पूर्वानुमान और 3D ग्लोब टेलीमेट्री देखने के लिए अपना स्थान चुनें या ब्राउज़र GPS अनुमति दें।'
                  : 'Grant browser GPS permission for automatic district matching, or search manually across all Indian States/UTs and global benchmark hubs.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onRequestGps}
                  disabled={gpsStatus === 'locating'}
                  className="p-4 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/15 text-left space-y-1.5 transition-colors"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-cyan-200">
                    <LocateFixed className="w-4 h-4 text-cyan-400" />
                    <span>{language === 'hi' ? 'वर्तमान GPS उपयोग करें' : 'Use Browser GPS'}</span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    {gpsStatus === 'locating'
                      ? language === 'hi'
                        ? 'स्थान खोजा जा रहा है...'
                        : 'Acquiring coordinates...'
                      : language === 'hi'
                        ? 'अनुमति मिलने पर निकटतम जिला स्वतः चुनें'
                        : 'Resolves coordinates to nearest locality & station'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenManualSearch();
                  }}
                  className="p-4 rounded-xl border border-slate-700 bg-slate-900/75 hover:border-cyan-500/45 text-left space-y-1.5 transition-colors"
                >
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <MapPin className="w-4 h-4 text-blue-400" />
                    <span>{language === 'hi' ? 'मैन्युअल शहर खोजें' : 'Search India & Globe'}</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {language === 'hi'
                      ? 'भारतीय जिलों और वैश्विक शहरों में खोजें'
                      : 'Autocomplete across India & global environmental hubs'}
                  </p>
                </button>
              </div>

              {gpsFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-center justify-between gap-2 ${
                    gpsStatus === 'denied' ||
                    gpsStatus === 'unavailable' ||
                    gpsStatus === 'timeout' ||
                    gpsStatus === 'error'
                      ? 'bg-amber-500/15 border border-amber-500/35 text-amber-200'
                      : 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-200'
                  }`}
                >
                  <span>{gpsFeedback}</span>
                  {(gpsStatus === 'denied' ||
                    gpsStatus === 'unavailable' ||
                    gpsStatus === 'timeout' ||
                    gpsStatus === 'error') && (
                    <button
                      type="button"
                      onClick={onRequestGps}
                      className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-[11px] font-bold hover:bg-amber-300 whitespace-nowrap shrink-0"
                    >
                      {language === 'hi' ? 'पुनः प्रयास करें' : 'Retry GPS'}
                    </button>
                  )}
                </div>
              )}

              <div>
                <p className="text-[11px] font-semibold text-slate-400 mb-2">
                  {language === 'hi' ? 'त्वरित शहर चुनें:' : 'Quick City Shortcuts:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {SHORTCUT_CITIES.map((city) => (
                    <button
                      key={city.id}
                      type="button"
                      onClick={() => onSelectCity(city)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        selectedCity.id === city.id
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-cyan-500/40'
                      }`}
                    >
                      {city.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <p className="text-xs text-slate-300">
                {language === 'hi'
                  ? 'AI एयर गार्जियन और परिवार सुरक्षा सलाह को निजीकृत करने के लिए अपने घर की प्रोफ़ाइल चुनें:'
                  : 'Tailor AI Air Guardian and Family Protection alerts to your household members:'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {COHORT_OPTIONS.map((opt) => {
                  const active = household.cohorts.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onToggleCohort(opt.id)}
                      className={`p-3 rounded-xl border text-left text-xs font-semibold flex items-center justify-between ${
                        active
                          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-slate-900/75 text-slate-300'
                      }`}
                    >
                      <span>{language === 'hi' ? opt.hi : opt.en}</span>
                      <CheckCircle2
                        className={`w-4 h-4 ${active ? 'text-cyan-400' : 'text-slate-600'}`}
                      />
                    </button>
                  );
                })}
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl border border-slate-800 bg-slate-900/75 text-xs font-semibold text-slate-200 cursor-pointer">
                <span>
                  {language === 'hi'
                    ? 'घर में HEPA एयर प्यूरीफायर उपलब्ध है'
                    : 'Indoor HEPA Air Purifier Available at Home'}
                </span>
                <input
                  type="checkbox"
                  checked={household.hasHepaPurifier}
                  onChange={(e) => onUpdateHousehold({ hasHepaPurifier: e.target.checked })}
                  className="w-4 h-4 accent-cyan-400"
                />
              </label>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-4 bg-[#091024] border-t border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {([1, 2, 3] as const).map((n) => (
              <button
                key={n}
                type="button"
                aria-label={`Go to step ${n}`}
                onClick={() => setStep(n)}
                className={`h-2 rounded-full transition-all ${
                  step === n ? 'w-6 bg-cyan-400' : 'w-2 bg-slate-700'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-3.5 py-2 rounded-lg border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                {language === 'hi' ? 'पीछे' : 'Back'}
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-bold hover:bg-cyan-400"
              >
                {language === 'hi' ? 'आगे बढ़ें' : 'Continue'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
              >
                {language === 'hi' ? 'डैशबोर्ड खोलें' : 'Finish Setup'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
