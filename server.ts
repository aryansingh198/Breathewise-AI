import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ThinkingLevel, Type } from '@google/genai';
import { ALL_WORLD_CITIES, INDIAN_CITIES } from './src/data/indianCities.ts';
import type { AgentName, CityAirSnapshot, CityProfile, OrchestrationResult } from './src/types/airQuality.ts';
import {
  buildDemoSnapshot,
  fetchGlobalRankings,
  fetchLiveAirSnapshot,
  resolveGpsCoordinates,
  searchCities,
} from './server/airService.ts';
import {
  type AgentPlanPayload,
  buildPartialOrchestrationResult,
  executeToolsPhase,
  retrySingleAgent,
  runMultiAgentOrchestration,
  runOrchestratorPlanPhase,
  runSingleAgentStandalone,
  runSynthesisAgentPhase,
} from './server/agentOrchestrator.ts';
import {
  extractRateLimitHeaders,
  formatGeminiError,
  forwardRateLimitHeaders,
  GEMINI_MODEL,
  getGeminiClient,
  getUpstreamRateLimitHeaders,
  isGeminiConfigured,
  parseGeminiJsonSafe,
  runCachedGeminiCall,
  withGeminiRetryMeta,
} from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const resolvedEnvPort =
    process.env.PORT &&
    process.env.NGINX_PORT &&
    process.env.PORT === process.env.NGINX_PORT &&
    process.env.DEFAULT_APP_PORT
      ? process.env.DEFAULT_APP_PORT
      : process.env.PORT || process.env.DEFAULT_APP_PORT || '3000';
  const PORT = Number(resolvedEnvPort);

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self)');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'BreatheWise AI',
      geminiConfigured: isGeminiConfigured(),
      geminiModel: GEMINI_MODEL,
      liveFeedProvider: 'Open-Meteo CAMS + Weather API',
      officialCpcbTokenConfigured: Boolean(process.env.CPCB_API_KEY),
      timestampIso: new Date().toISOString(),
    });
  });

  app.get('/api/global/rankings', async (req, res) => {
    const force = req.query.refresh === '1';
    const rankings = await fetchGlobalRankings(force);
    res.json(rankings);
  });

  app.get('/api/cities/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const testFault = req.query.testFault === 'error' ? 'error' : null;
    try {
      const data = await searchCities(q, { testFault });
      res.json(data);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Geocoding service temporarily unavailable.',
        code: 'GEOCODER_UNAVAILABLE',
      });
    }
  });

  app.get('/api/cities/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const resolved = await resolveGpsCoordinates(lat, lon);
    if (!resolved.valid) {
      res.status(400).json({ error: resolved.error || 'Invalid coordinates.' });
      return;
    }
    res.json(resolved);
  });

  app.get('/api/air-quality', async (req, res) => {
    const cityId = typeof req.query.cityId === 'string' ? req.query.cityId : 'delhi';
    const mode = req.query.mode === 'demo' ? 'demo' : 'live';
    const rawFault = typeof req.query.testFault === 'string' ? req.query.testFault : null;
    const testFault =
      rawFault === 'timeout' ||
      rawFault === 'invalid' ||
      rawFault === 'stale' ||
      rawFault === 'unavailable' ||
      rawFault === 'unsupported'
        ? rawFault
        : null;

    const knownCity = ALL_WORLD_CITIES.find((c) => c.id === cityId);
    const latNum = Number(req.query.lat);
    const lonNum = Number(req.query.lon);

    let targetCity: CityProfile;
    if (knownCity) {
      targetCity = knownCity;
    } else if (
      typeof req.query.lat !== 'undefined' &&
      typeof req.query.lon !== 'undefined' &&
      typeof req.query.name === 'string' &&
      req.query.name.trim().length > 0
    ) {
      targetCity = {
        id: cityId,
        name: req.query.name.trim(),
        district:
          typeof req.query.district === 'string' && req.query.district.trim()
            ? req.query.district.trim()
            : undefined,
        state: typeof req.query.state === 'string' ? req.query.state : 'Region',
        country: typeof req.query.country === 'string' ? req.query.country : 'India',
        lat: latNum,
        lon: lonNum,
        referenceStation: Number.isFinite(latNum) && Number.isFinite(lonNum)
          ? `${req.query.name.trim()} Coordinate Grid (${latNum.toFixed(2)}°, ${lonNum.toFixed(2)}°)`
          : 'Coordinates Unavailable',
        regionContext:
          typeof req.query.district === 'string' && req.query.district.trim()
            ? `${req.query.district.trim()} · Geocoded Location`
            : 'Live Geocoded / GPS Location',
      };
    } else if (typeof req.query.cityId === 'string' && req.query.cityId !== 'delhi') {
      targetCity = {
        id: cityId,
        name: typeof req.query.name === 'string' && req.query.name.trim() ? req.query.name.trim() : cityId,
        state: 'Unsupported Region',
        country: 'Unknown',
        lat: Number.NaN,
        lon: Number.NaN,
        referenceStation: 'No Supported Reference Station',
        regionContext: 'Unsupported location identifier without coordinates',
      };
    } else {
      targetCity = INDIAN_CITIES[0];
    }

    if (mode === 'demo') {
      res.json(buildDemoSnapshot(targetCity));
      return;
    }

    const liveSnapshot = await fetchLiveAirSnapshot(targetCity, testFault);
    res.json(liveSnapshot);
  });

  app.post('/api/guardian/chat', async (req, res) => {
    try {
      const { messages, cityContext, userProfile, language } = req.body as {
        messages?: Array<{ role: 'user' | 'assistant'; text: string }>;
        cityContext?: CityAirSnapshot;
        language?: 'en' | 'hi';
        userProfile?: {
          sensitivity?: string;
          commuteMode?: string;
          householdGroups?: string[];
          hasHepaPurifier?: boolean;
          dailyOutdoorMinutes?: number;
          alertAqiThreshold?: number;
          alertPm25Threshold?: number;
          alertPm10Threshold?: number;
          alertNo2Threshold?: number;
          alertO3Threshold?: number;
        };
      };

      if (!messages || !Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'Messages array is required.' });
        return;
      }

      const ai = getGeminiClient();
      const latestUserMessage = messages[messages.length - 1]?.text?.trim().slice(0, 1000);
      if (!latestUserMessage) {
        res.status(400).json({ error: 'Message text cannot be empty.' });
        return;
      }

      const pollutantsSummary = (cityContext?.pollutants ?? [])
        .map((p) => `${p.formula}: ${p.value} ${p.unit} (CPCB sub-index ${p.subIndex}, ${p.status})`)
        .join('; ');

      const forecast24h = cityContext?.predictiveSummary?.horizons.find((h) => h.horizonHours === 24);
      const languageInstruction =
        language === 'hi'
          ? '5. Respond completely in clear Hindi (Devanagari script), while keeping technical abbreviations (PM2.5, PM10, CPCB, AQI, HEPA, N95, LIVE DATA, DEMO DATA, UNAVAILABLE, ESTIMATE) clearly recognizable.'
          : '5. Keep the reply crisp, practical, and structured with concrete household actions.';

      const systemInstruction = `You are BreatheWise Air Guardian, an evidence-grounded environmental health and urban air quality advisor.
Current Environmental Context:
- City: ${cityContext?.city?.name ?? 'Unknown'} (${cityContext?.city?.district ? `${cityContext.city.district}, ` : ''}${cityContext?.city?.state ?? ''})
- Data Provenance: ${cityContext?.provenance ?? 'UNAVAILABLE'} (${cityContext?.sourceName ?? 'Not provided'})
- CPCB AQI: ${cityContext?.aqi ?? 'N/A'} (${cityContext?.category ?? 'N/A'}), Dominant Pollutant: ${cityContext?.dominantPollutant ?? 'N/A'}
- Pollutants: ${pollutantsSummary || 'Unavailable'}
- 24h Predictive Outlook: ${forecast24h ? `Avg AQI ${forecast24h.avgAqi} (±${forecast24h.uncertaintyPct}%), Cleanest Window ${cityContext?.predictiveSummary?.cleanestWindowLabel}` : 'Unavailable'}
- Weather: ${cityContext?.weather?.temperatureC ?? 'N/A'}°C, Humidity ${cityContext?.weather?.humidityPct ?? 'N/A'}%, Wind ${cityContext?.weather?.windSpeedKmh ?? 'N/A'} km/h ${cityContext?.weather?.windCardinal ?? ''}
- Household Profile: Sensitivity="${userProfile?.sensitivity ?? 'Standard'}", Commute="${userProfile?.commuteMode ?? 'Mixed'}", Cohorts=[${(userProfile?.householdGroups ?? []).join(', ') || 'General'}], Indoor HEPA Purifier=${userProfile?.hasHepaPurifier ? 'Available' : 'Not reported'}, Typical Outdoor Duration=${userProfile?.dailyOutdoorMinutes ?? 45} min/day
- Guardian Alert Ceilings: AQI>=${userProfile?.alertAqiThreshold ?? 150}, PM2.5>=${userProfile?.alertPm25Threshold ?? 60} µg/m³, PM10>=${userProfile?.alertPm10Threshold ?? 100} µg/m³, NO2>=${userProfile?.alertNo2Threshold ?? 80} µg/m³, O3>=${userProfile?.alertO3Threshold ?? 100} µg/m³

Strict Integrity Rules:
1. Use India CPCB AQI terminology (Good 0-50, Satisfactory 51-100, Moderate 101-200, Poor 201-300, Very Poor 301-400, Severe 401-500).
2. Explicitly note whether cited air quality figures are CAMS MODEL, DEMO DATA, or UNAVAILABLE, and label exposure/savings projections as ESTIMATE.
3. Never fabricate live sensor readings or medical diagnoses. Include a brief reminder to consult a clinician for acute respiratory symptoms when relevant.
4. Tailor steps specifically to the household cohorts, HEPA purifier status, and outdoor duration above.
${languageInstruction}`;

      const historyText = messages
        .slice(-8, -1)
        .map((m) => `${m.role === 'user' ? 'User' : 'Air Guardian'}: ${String(m.text || '').slice(0, 600)}`)
        .join('\n');

      const prompt = historyText
        ? `Conversation so far:\n${historyText}\n\nLatest User Question: ${latestUserMessage}`
        : latestUserMessage;

      const guardianCacheKey = `guardian:${cityContext?.city?.id ?? 'none'}:${cityContext?.aqi ?? 0}:${language === 'hi' ? 'hi' : 'en'}:${userProfile?.sensitivity ?? ''}:${latestUserMessage.toLowerCase()}`;
      const responseMeta = await runCachedGeminiCall(
        guardianCacheKey,
        () =>
          withGeminiRetryMeta(
            (abortSignal) =>
              ai.models.generateContent({
                model: GEMINI_MODEL,
                contents: prompt,
                config: {
                  abortSignal,
                  systemInstruction,
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      reply: {
                        type: Type.STRING,
                        description: 'Clear, helpful response grounded in the active city context and CPCB guidelines.',
                      },
                      structuredActions: {
                        type: Type.ARRAY,
                        description: '2 to 4 concrete immediate or daily mitigation steps.',
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            title: { type: Type.STRING },
                            timeframe: { type: Type.STRING },
                            detail: { type: Type.STRING },
                          },
                          required: ['title', 'timeframe', 'detail'],
                        },
                      },
                    },
                    required: ['reply', 'structuredActions'],
                  },
                },
              }),
            { maxAttempts: 3, timeoutMs: 22_000, maxTotalWaitMs: 12_000 }
          ),
        30_000
      );

      const response = responseMeta.value;
      const parsed = parseGeminiJsonSafe<{
        reply?: string;
        structuredActions?: Array<{ title: string; timeframe: string; detail: string }>;
      }>(response.text, 'Guardian Chat');

      forwardRateLimitHeaders(res, extractRateLimitHeaders(response));

      res.json({
        reply: parsed.reply || 'Unable to parse structured guidance.',
        structuredActions: parsed.structuredActions || [],
        model: GEMINI_MODEL,
        durationMs: responseMeta.durationMs,
        attempts: responseMeta.attempts,
        timestampIso: new Date().toISOString(),
      });
    } catch (err) {
      forwardRateLimitHeaders(res, extractRateLimitHeaders(err));
      const formatted = formatGeminiError(err);
      if (formatted.retryAfterSeconds) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
        retryAfterSeconds: formatted.retryAfterSeconds,
        quotaExhausted: Boolean(formatted.quotaExhausted),
        attempts: formatted.attempts,
      });
    }
  });

  app.post('/api/agents/run-agent', (req, res) => {
    try {
      const { agent, taskDelegated, snapshot, familyGroups } = req.body as {
        agent?: AgentName;
        taskDelegated?: string;
        snapshot?: CityAirSnapshot;
        familyGroups?: string[];
      };
      if (!agent || !snapshot) {
        res.status(400).json({ error: 'agent and snapshot are required.' });
        return;
      }
      if (req.query.testFault === 'server500') {
        res.status(500).json({ error: `Simulated HTTP 500 server error for ${agent}.`, code: 'AGENT_SERVER_ERROR' });
        return;
      }
      const output = runSingleAgentStandalone({
        agent,
        taskDelegated,
        snapshot,
        familyGroups: familyGroups ?? [],
      });
      res.json(output);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to execute standalone agent.',
      });
    }
  });

  app.post('/api/agents/plan', async (req, res) => {
    try {
      const { userRequest, snapshot, familyGroups, language } = req.body as {
        userRequest?: string;
        snapshot?: CityAirSnapshot;
        familyGroups?: string[];
        language?: 'en' | 'hi';
      };
      if (!userRequest?.trim() || !snapshot) {
        res.status(400).json({ error: 'userRequest and snapshot are required.' });
        return;
      }
      const testFault = typeof req.query.testFault === 'string' ? req.query.testFault : null;
      if (testFault === 'quota429') {
        throw Object.assign(
          new Error('{"error":{"code":429,"message":"Simulated planning quota exhausted","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"25s"}]}}'),
          { status: 429, attempts: 1 }
        );
      }
      if (testFault === 'server500') {
        throw Object.assign(new Error('Simulated HTTP 500 upstream Gemini failure in Planning'), {
          status: 500,
          attempts: 3,
        });
      }
      if (testFault === 'timeout') {
        throw Object.assign(new Error('Simulated Gemini Planning timeout after 22s'), {
          statusCode: 504,
          code: 'GEMINI_TIMEOUT',
          attempts: 3,
        });
      }
      const plan = await runOrchestratorPlanPhase({
        userRequest: userRequest.trim().slice(0, 800),
        snapshot,
        familyGroups: familyGroups ?? [],
        language: language === 'hi' ? 'hi' : 'en',
      });
      forwardRateLimitHeaders(res, getUpstreamRateLimitHeaders(plan));
      res.json(plan);
    } catch (err) {
      forwardRateLimitHeaders(res, extractRateLimitHeaders(err));
      const formatted = formatGeminiError(err);
      if (formatted.retryAfterSeconds) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
        retryAfterSeconds: formatted.retryAfterSeconds,
        quotaExhausted: Boolean(formatted.quotaExhausted),
        attempts: formatted.attempts,
      });
    }
  });

  app.post('/api/agents/execute-tools', (req, res) => {
    try {
      const { plan, snapshot, familyGroups, simulateFaultAgent } = req.body as {
        plan?: AgentPlanPayload;
        snapshot?: CityAirSnapshot;
        familyGroups?: string[];
        simulateFaultAgent?: AgentName | null;
      };
      if (!plan || !snapshot) {
        res.status(400).json({ error: 'plan and snapshot are required.' });
        return;
      }
      if (req.query.testFault === 'server500') {
        res.status(500).json({ error: 'Simulated HTTP 500 failure in tool dispatcher.', code: 'TOOL_DISPATCH_500' });
        return;
      }
      const toolsOutput = executeToolsPhase({
        plan,
        snapshot,
        familyGroups: familyGroups ?? [],
        simulateFaultAgent: simulateFaultAgent ?? null,
      });
      res.json(toolsOutput);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to execute agent tools.',
      });
    }
  });

  app.post('/api/agents/synthesize', async (req, res) => {
    const { plan, toolsOutput, snapshot } = req.body as {
      plan?: AgentPlanPayload;
      toolsOutput?: ReturnType<typeof executeToolsPhase>;
      snapshot?: CityAirSnapshot;
    };
    try {
      if (!plan || !toolsOutput || !snapshot) {
        res.status(400).json({ error: 'plan, toolsOutput, and snapshot are required.' });
        return;
      }
      const testFault = typeof req.query.testFault === 'string' ? req.query.testFault : null;
      if (testFault === 'quota429') {
        const simErr = Object.assign(
          new Error('{"error":{"code":429,"message":"Simulated quota exhausted","status":"RESOURCE_EXHAUSTED","details":[{"retryDelay":"24s"}]}}'),
          { status: 429, attempts: 1 }
        );
        throw simErr;
      }
      if (testFault === 'server500') {
        throw Object.assign(new Error('Simulated HTTP 500 upstream Gemini failure in Synthesis'), {
          status: 500,
          attempts: 3,
        });
      }
      if (testFault === 'timeout') {
        throw Object.assign(new Error('Simulated Gemini Synthesis timeout after 22s'), {
          statusCode: 504,
          code: 'GEMINI_TIMEOUT',
          attempts: 3,
        });
      }
      const finalResult = await runSynthesisAgentPhase({ plan, toolsOutput, snapshot });
      forwardRateLimitHeaders(res, getUpstreamRateLimitHeaders(finalResult));
      res.json(finalResult);
    } catch (err) {
      forwardRateLimitHeaders(res, extractRateLimitHeaders(err));
      const formatted = formatGeminiError(err);
      if (formatted.retryAfterSeconds) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      const partialResult =
        plan && toolsOutput && snapshot
          ? buildPartialOrchestrationResult({
              plan,
              toolsOutput,
              snapshot,
              failureSummary: formatted.message,
              synthesisStatus: formatted.quotaExhausted ? '429_quota_exceeded' : 'failed',
            })
          : undefined;
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
        retryAfterSeconds: formatted.retryAfterSeconds,
        quotaExhausted: Boolean(formatted.quotaExhausted),
        attempts: formatted.attempts,
        partialResult,
      });
    }
  });

  app.post('/api/agents/orchestrate', async (req, res) => {
    try {
      const testFault = typeof req.query.testFault === 'string' ? req.query.testFault : null;
      if (testFault === 'html') {
        res.status(502).type('text/html').send('<!doctype html><html><body>502 Bad Gateway</body></html>');
        return;
      }
      if (testFault === 'malformed') {
        res.status(200).type('application/json').send('{"broken_json": ');
        return;
      }
      if (testFault === 'server500') {
        res.status(500).json({ error: 'Simulated HTTP 500 orchestrator gateway error.', code: 'GEMINI_SERVER_ERROR' });
        return;
      }

      const { userRequest, snapshot, familyGroups, simulateFaultAgent, language } = req.body as {
        userRequest?: string;
        snapshot?: CityAirSnapshot;
        familyGroups?: string[];
        simulateFaultAgent?: AgentName | null;
        language?: 'en' | 'hi';
      };

      if (!userRequest?.trim() || !snapshot) {
        res.status(400).json({ error: 'userRequest and snapshot are required.' });
        return;
      }

      const result = await runMultiAgentOrchestration({
        userRequest: userRequest.trim().slice(0, 800),
        snapshot,
        familyGroups: familyGroups ?? [],
        simulateFaultAgent: simulateFaultAgent ?? null,
        language: language === 'hi' ? 'hi' : 'en',
      });

      forwardRateLimitHeaders(res, getUpstreamRateLimitHeaders(result));
      res.json(result);
    } catch (err) {
      forwardRateLimitHeaders(res, extractRateLimitHeaders(err));
      const formatted = formatGeminiError(err);
      if (formatted.retryAfterSeconds) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      const partialResult = (err as Error & { partialResult?: OrchestrationResult }).partialResult;
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
        retryAfterSeconds: formatted.retryAfterSeconds,
        quotaExhausted: Boolean(formatted.quotaExhausted),
        attempts: formatted.attempts,
        partialResult,
      });
    }
  });

  app.post('/api/agents/retry', async (req, res) => {
    try {
      const { previousRun, agentToRetry, snapshot, familyGroups } = req.body as {
        previousRun?: OrchestrationResult;
        agentToRetry?: AgentName;
        snapshot?: CityAirSnapshot;
        familyGroups?: string[];
      };

      if (!previousRun || !agentToRetry || !snapshot) {
        res.status(400).json({ error: 'previousRun, agentToRetry, and snapshot are required.' });
        return;
      }

      const updated = await retrySingleAgent(previousRun, agentToRetry, snapshot, familyGroups ?? []);
      forwardRateLimitHeaders(res, getUpstreamRateLimitHeaders(updated));
      res.json(updated);
    } catch (err) {
      forwardRateLimitHeaders(res, extractRateLimitHeaders(err));
      const formatted = formatGeminiError(err);
      if (formatted.retryAfterSeconds) {
        res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
      }
      const partialResult = (err as Error & { partialResult?: OrchestrationResult }).partialResult;
      res.status(formatted.status).json({
        error: formatted.message,
        code: formatted.code,
        retryAfterSeconds: formatted.retryAfterSeconds,
        quotaExhausted: Boolean(formatted.quotaExhausted),
        attempts: formatted.attempts,
        partialResult,
      });
    }
  });

  // Strict JSON 404 catch-all for any unmatched /api/* path (prevents Vite/SPA HTML fallback)
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API route not found: ${req.method} ${req.originalUrl}`,
      code: 'API_ROUTE_NOT_FOUND',
    });
  });

  // Strict JSON error handler for malformed request bodies or uncaught /api errors
  app.use(
    '/api',
    (
      err: Error & { status?: number; statusCode?: number; type?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status = err.statusCode || err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
      const safeMessage =
        status >= 500 && process.env.NODE_ENV === 'production'
          ? 'Internal API error'
          : err.message || 'Internal API error';
      res.status(status).json({
        error: safeMessage,
        code: err.type === 'entity.parse.failed' ? 'INVALID_REQUEST_JSON' : 'API_INTERNAL_ERROR',
      });
    }
  );

  // Vite dev middleware vs static production serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BreatheWise AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BreatheWise AI server:', err);
  process.exit(1);
});
