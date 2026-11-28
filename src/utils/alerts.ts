import type {
  CityAirSnapshot,
  DataProvenance,
  GuardianAlertNotification,
  HouseholdProfile,
  LanguageCode,
  ScreenId,
} from '../types/airQuality';

export interface SmartAlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'safe' | 'unavailable';
  title: string;
  detail: string;
  triggerMetric: string;
  thresholdLabel: string;
  provenance: DataProvenance;
  actionLabel?: string;
  actionScreen?: ScreenId;
}

export interface SmartAlertEvaluation {
  alertsEnabled: boolean;
  hasSensitiveGroup: boolean;
  effectiveAqiThreshold: number;
  effectivePm25Threshold: number;
  effectivePm10Threshold: number;
  effectiveNo2Threshold: number;
  effectiveO3Threshold: number;
  triggeredCount: number;
  alerts: SmartAlertItem[];
}

export function buildAlertNotificationFingerprint(
  cityId: string,
  alert: SmartAlertItem,
  snapshotIso: string
): string {
  // Bucket by reading timestamp (hourly/reading stamp) + alert rule ID + trigger metric
  return `${cityId}::${alert.id}::${alert.triggerMetric}::${alert.thresholdLabel}::${snapshotIso.slice(0, 13)}`;
}

export function mergeAlertHistory(
  existing: GuardianAlertNotification[],
  snapshot: CityAirSnapshot | null,
  evaluation: SmartAlertEvaluation
): { nextHistory: GuardianAlertNotification[]; addedCount: number; suppressedCount: number } {
  if (!snapshot || !evaluation.alertsEnabled) {
    return { nextHistory: existing, addedCount: 0, suppressedCount: 0 };
  }
  const activeBreaches = evaluation.alerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'warning'
  );
  if (activeBreaches.length === 0) {
    return { nextHistory: existing, addedCount: 0, suppressedCount: 0 };
  }

  const nowMs = Date.now();
  const dedupeWindowMs = 30 * 60 * 1000; // 30-minute duplicate suppression for identical triggers
  const existingKeys = new Set(
    existing
      .filter((item) => nowMs - new Date(item.createdAtIso).getTime() < dedupeWindowMs)
      .map((item) => item.fingerprint)
  );

  const newlyCreated: GuardianAlertNotification[] = [];
  let suppressedCount = 0;

  for (const alert of activeBreaches) {
    const fingerprint = buildAlertNotificationFingerprint(
      snapshot.city.id,
      alert,
      snapshot.fetchedAtIso
    );
    if (existingKeys.has(fingerprint)) {
      suppressedCount += 1;
      continue;
    }
    existingKeys.add(fingerprint);
    newlyCreated.push({
      id: `${snapshot.city.id}-${alert.id}-${nowMs}`,
      fingerprint,
      cityId: snapshot.city.id,
      cityName: `${snapshot.city.name}, ${snapshot.city.state}`,
      severity: alert.severity === 'critical' ? 'critical' : 'warning',
      title: alert.title,
      detail: alert.detail,
      triggerMetric: alert.triggerMetric,
      thresholdLabel: alert.thresholdLabel,
      provenance: alert.provenance,
      createdAtIso: new Date().toISOString(),
      acknowledged: false,
    });
  }

  if (newlyCreated.length === 0) {
    return { nextHistory: existing, addedCount: 0, suppressedCount };
  }

  return {
    nextHistory: [...newlyCreated, ...existing].slice(0, 40),
    addedCount: newlyCreated.length,
    suppressedCount,
  };
}

export function evaluateSmartAlerts(
  snapshot: CityAirSnapshot | null,
  household: HouseholdProfile,
  language: LanguageCode = 'en'
): SmartAlertEvaluation {
  const isHi = language === 'hi';
  const hasSensitiveGroup =
    household.cohorts.some((c) => c === 'children' || c === 'elderly' || c === 'respiratory') ||
    household.sensitivity !== 'Standard Healthy Adult';

  const tighteningDelta = household.escalateForSensitive && hasSensitiveGroup ? 25 : 0;
  const effectiveAqiThreshold = Math.max(50, household.alertAqiThreshold - tighteningDelta);
  const effectivePm25Threshold = Math.max(25, household.alertPm25Threshold);
  const effectivePm10Threshold = Math.max(40, household.alertPm10Threshold ?? 100);
  const effectiveNo2Threshold = Math.max(30, household.alertNo2Threshold ?? 80);
  const effectiveO3Threshold = Math.max(40, household.alertO3Threshold ?? 100);

  if (!household.alertsEnabled) {
    return {
      alertsEnabled: false,
      hasSensitiveGroup,
      effectiveAqiThreshold,
      effectivePm25Threshold,
      effectivePm10Threshold,
      effectiveNo2Threshold,
      effectiveO3Threshold,
      triggeredCount: 0,
      alerts: [
        {
          id: 'alerts-muted',
          severity: 'safe',
          title: isHi ? 'गार्जियन अलर्ट म्यूट हैं' : 'Guardian Threshold Alerts Paused',
          detail: isHi
            ? 'आपने थ्रेशोल्ड अलर्ट रोके हुए हैं। उन्हें पुनः सक्रिय करने के लिए AI एयर गार्जियन खोलें।'
            : 'Configurable threshold alerts are paused. Re-enable alerts inside AI Air Guardian at any time.',
          triggerMetric: 'Paused',
          thresholdLabel: `AQI ≥ ${effectiveAqiThreshold}`,
          provenance: snapshot?.provenance ?? 'UNAVAILABLE',
          actionLabel: isHi ? 'थ्रेशोल्ड बदलें' : 'Configure Thresholds',
          actionScreen: 'guardian',
        },
      ],
    };
  }

  if (!snapshot || snapshot.provenance === 'UNAVAILABLE' || snapshot.aqi <= 0) {
    return {
      alertsEnabled: true,
      hasSensitiveGroup,
      effectiveAqiThreshold,
      effectivePm25Threshold,
      effectivePm10Threshold,
      effectiveNo2Threshold,
      effectiveO3Threshold,
      triggeredCount: 0,
      alerts: [
        {
          id: 'telemetry-unavailable',
          severity: 'unavailable',
          title: isHi
            ? 'टेलीमेट्री अनुपलब्ध — थ्रेशोल्ड मूल्यांकन रोका गया'
            : 'Alert Evaluation Paused — Telemetry Unavailable',
          detail: isHi
            ? 'वर्तमान AQI या PM2.5 डेटा उपलब्ध नहीं होने के कारण BreatheWise नकली अलर्ट नहीं दिखाता।'
            : 'Atmospheric telemetry is currently unavailable. BreatheWise will not fabricate threshold alerts without validated pollutant data.',
          triggerMetric: 'Unavailable',
          thresholdLabel: `AQI ≥ ${effectiveAqiThreshold}`,
          provenance: 'UNAVAILABLE',
          actionLabel: isHi ? 'गार्जियन खोलें' : 'Open Guardian',
          actionScreen: 'guardian',
        },
      ],
    };
  }

  const alerts: SmartAlertItem[] = [];
  const pm25 = snapshot.pollutants.find((p) => p.id === 'pm25')?.value ?? null;
  const pm10 = snapshot.pollutants.find((p) => p.id === 'pm10')?.value ?? null;
  const no2 = snapshot.pollutants.find((p) => p.id === 'no2')?.value ?? null;
  const o3 = snapshot.pollutants.find((p) => p.id === 'o3')?.value ?? null;
  const cityName = snapshot.city.name;

  // 1. Primary AQI threshold evaluation
  if (snapshot.aqi >= effectiveAqiThreshold) {
    const isCritical = snapshot.aqi >= 300 || snapshot.aqi >= effectiveAqiThreshold + 75;
    alerts.push({
      id: 'aqi-threshold-breach',
      severity: isCritical ? 'critical' : 'warning',
      title: isHi
        ? `${cityName} AQI (${snapshot.aqi}) आपके थ्रेशोल्ड (${effectiveAqiThreshold}) से ऊपर`
        : `${cityName} AQI (${snapshot.aqi}) Exceeds Guardian Threshold (${effectiveAqiThreshold})`,
      detail: isHi
        ? `${household.hasHepaPurifier ? 'HEPA प्यूरीफायर को Auto/Turbo पर रखें' : 'बाहरी खिड़कियां बंद रखें'} और ${household.commuteMode} में अनावश्यक बाहरी समय कम करें।`
        : `${household.hasHepaPurifier ? 'Keep indoor HEPA purifier on Auto/Turbo and seal exterior windows.' : 'Seal exterior windows and limit prolonged outdoor exertion.'} Cleanest forecast window: ${snapshot.predictiveSummary?.cleanestWindowLabel ?? 'mid-afternoon'}.`,
      triggerMetric: `AQI ${snapshot.aqi} (${snapshot.category})`,
      thresholdLabel:
        tighteningDelta > 0
          ? `AQI ≥ ${effectiveAqiThreshold} (Sensitive -25)`
          : `AQI ≥ ${effectiveAqiThreshold}`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'स्वच्छ मार्ग देखें' : 'View Clean Routes',
      actionScreen: 'routes',
    });
  }

  // 2. PM2.5 concentration threshold evaluation
  if (pm25 !== null && pm25 >= effectivePm25Threshold) {
    alerts.push({
      id: 'pm25-threshold-breach',
      severity: pm25 >= 120 ? 'critical' : 'warning',
      title: isHi
        ? `PM2.5 (${pm25} µg/m³) सीमा (${effectivePm25Threshold} µg/m³) से अधिक`
        : `PM2.5 (${pm25} µg/m³) Above Configured Ceiling (${effectivePm25Threshold} µg/m³)`,
      detail: isHi
        ? 'फाइन पार्टिकुलेट स्तर भारत CPCB 24-घंटे सीमा (60 µg/m³) या आपकी निर्धारित सीमा से ऊपर है। यात्रा में N95 मास्क उपयोग करें।'
        : 'Fine particulate concentration is elevated above your household ceiling. Favor enclosed transit and fitted N95 filtration outdoors.',
      triggerMetric: `${pm25} µg/m³`,
      thresholdLabel: `PM2.5 ≥ ${effectivePm25Threshold} µg/m³`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'इनडोर नियंत्रण' : 'Indoor HEPA Plan',
      actionScreen: 'indoor',
    });
  }

  // 3. PM10 coarse particulate threshold evaluation
  if (pm10 !== null && pm10 >= effectivePm10Threshold) {
    alerts.push({
      id: 'pm10-threshold-breach',
      severity: pm10 >= 250 ? 'critical' : 'warning',
      title: isHi
        ? `PM10 (${pm10} µg/m³) सीमा (${effectivePm10Threshold} µg/m³) से अधिक`
        : `PM10 (${pm10} µg/m³) Above Configured Ceiling (${effectivePm10Threshold} µg/m³)`,
      detail: isHi
        ? 'मोटे धूल कण (PM10) आपकी निर्धारित सीमा से ऊपर हैं। सड़कों के किनारे पैदल चलना कम करें और खिड़कियां बंद रखें।'
        : 'Coarse particulate dust (PM10) exceeds your ceiling. Reduce roadside exertion and keep exterior windows sealed against coarse dust.',
      triggerMetric: `${pm10} µg/m³`,
      thresholdLabel: `PM10 ≥ ${effectivePm10Threshold} µg/m³`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'स्वच्छ मार्ग' : 'Compare Routes',
      actionScreen: 'routes',
    });
  }

  // 4. NO2 & O3 gaseous pollutant threshold evaluation
  if (no2 !== null && no2 >= effectiveNo2Threshold) {
    alerts.push({
      id: 'no2-threshold-breach',
      severity: no2 >= 180 ? 'critical' : 'warning',
      title: isHi
        ? `NO₂ (${no2} µg/m³) सीमा (${effectiveNo2Threshold} µg/m³) से अधिक`
        : `NO₂ (${no2} µg/m³) Above Configured Ceiling (${effectiveNo2Threshold} µg/m³)`,
      detail: isHi
        ? 'नाइट्रोजन डाइऑक्साइड (NO₂) अधिक है। भारी ट्रैफिक वाली मुख्य सड़कों के बजाय रेल/मेट्रो मार्ग चुनें।'
        : 'Traffic-linked nitrogen dioxide (NO₂) exceeds your threshold. Prefer enclosed metro/rail transit over congested arterial roads.',
      triggerMetric: `${no2} µg/m³`,
      thresholdLabel: `NO₂ ≥ ${effectiveNo2Threshold} µg/m³`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'स्वच्छ मार्ग देखें' : 'View Clean Routes',
      actionScreen: 'routes',
    });
  }

  if (o3 !== null && o3 >= effectiveO3Threshold) {
    alerts.push({
      id: 'o3-threshold-breach',
      severity: o3 >= 168 ? 'critical' : 'warning',
      title: isHi
        ? `ओज़ोन O₃ (${o3} µg/m³) सीमा (${effectiveO3Threshold} µg/m³) से अधिक`
        : `Ozone O₃ (${o3} µg/m³) Above Configured Ceiling (${effectiveO3Threshold} µg/m³)`,
      detail: isHi
        ? 'दोपहर के धूप वाले घंटों में ज़मीनी ओज़ोन बढ़ जाता है; तीव्र बाहरी व्यायाम सुबह या शाम को करें।'
        : 'Ground-level ozone (O₃) is elevated above your ceiling; schedule vigorous outdoor exercise during lower-UV morning or evening windows.',
      triggerMetric: `${o3} µg/m³`,
      thresholdLabel: `O₃ ≥ ${effectiveO3Threshold} µg/m³`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'परिवार विंडोज़' : 'Family Windows',
      actionScreen: 'family',
    });
  }

  // 5. Predictive Peak Early Warning (when current is below or even above)
  const peakAqi = snapshot.predictiveSummary?.peakRiskWindowAqi ?? 0;
  if (peakAqi >= effectiveAqiThreshold && snapshot.aqi < effectiveAqiThreshold && snapshot.predictiveSummary) {
    alerts.push({
      id: 'forecast-peak-warning',
      severity: 'warning',
      title: isHi
        ? `आगामी 24h पीक चेतावनी: ${snapshot.predictiveSummary.peakRiskWindowLabel} पर AQI ~${peakAqi}`
        : `24h Early Warning: Peak AQI ~${peakAqi} Expected Around ${snapshot.predictiveSummary.peakRiskWindowLabel}`,
      detail: isHi
        ? 'वर्तमान हवा आपकी सीमा के भीतर है, लेकिन पूर्वानुमान में जल्द ही वृद्धि दिख रही है। बाहरी कार्य पहले ही पूरा करें।'
        : 'Current air is below your threshold, but forecast modeling indicates a rise above your trigger limit. Complete outdoor errands earlier.',
      triggerMetric: `Forecast AQI ${peakAqi}`,
      thresholdLabel: `AQI ≥ ${effectiveAqiThreshold}`,
      provenance: 'FORECAST',
      actionLabel: isHi ? 'परिवार खिड़कियां' : 'Family Windows',
      actionScreen: 'family',
    });
  }

  if (alerts.length === 0) {
    alerts.push({
      id: 'within-threshold',
      severity: 'safe',
      title: isHi
        ? `${cityName} आपके गार्जियन थ्रेशोल्ड (${effectiveAqiThreshold} AQI) के भीतर है`
        : `${cityName} Within Your Guardian Threshold (Below ${effectiveAqiThreshold} AQI)`,
      detail: isHi
        ? `वर्तमान AQI ${snapshot.aqi} (${snapshot.category}) और PM2.5 ${pm25 ?? '—'} µg/m³ आपकी निर्धारित सीमा से नीचे हैं।`
        : `Current ${snapshot.provenance} AQI ${snapshot.aqi} and PM2.5 ${pm25 ?? '—'} µg/m³ remain below your configured alert limits.`,
      triggerMetric: `AQI ${snapshot.aqi}`,
      thresholdLabel: `AQI < ${effectiveAqiThreshold}`,
      provenance: snapshot.provenance,
      actionLabel: isHi ? 'थ्रेशोल्ड जांचें' : 'Tune Thresholds',
      actionScreen: 'guardian',
    });
  }

  const triggeredCount = alerts.filter(
    (a) => a.severity === 'critical' || a.severity === 'warning'
  ).length;

  return {
    alertsEnabled: true,
    hasSensitiveGroup,
    effectiveAqiThreshold,
    effectivePm25Threshold,
    effectivePm10Threshold,
    effectiveNo2Threshold,
    effectiveO3Threshold,
    triggeredCount,
    alerts,
  };
}
