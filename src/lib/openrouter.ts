import { getLiteratureForBasin } from './scientificLiterature';
import {
  buildAllowedNumbersFromBasin,
  buildProvenanceChips,
  verifyNumericClaims,
  type NumericVerificationResult,
} from './numericGuardrail';

export const FREE_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'dots-studio/dots-3-note-preview:free',
] as const;

export type FreeModel = (typeof FREE_MODELS)[number];

export interface PlanetaryTriageResult {
  text: string;
  modelUsed: string;
  isLive: boolean;
  verification?: NumericVerificationResult;
}

export type TriageResponse = PlanetaryTriageResult;

/** Label shown with output when no AI model produced it (no key, or every model failed): a fixed template filled from the statistics. */
export const AI_LABEL_TEMPLATE = 'Template summary (no AI model connected)';
/** Label shown with output produced by a language model. */
export const AI_LABEL_MODEL = 'AI-generated summary. Check it against the statistics.';
export const getTriageLabel = (isLive: boolean): string => (isLive ? AI_LABEL_MODEL : AI_LABEL_TEMPLATE);

export function sanitizePlainTextReport(raw: string): string {
  return raw
    .replace(/\$\$([^$]+)\$\$/g, '$1')
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^---\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const CASE_07_LAYA_SYSTEM1_PAYLOAD = {
  triageStatus: '2015 Indonesian El Niño Peat-Fire Crisis (Oct 2015)',
  eventWindow: '2015-08-01 to 2015-11-15 (peak plume 2015-10-14)',
  fourDetectiveAnswers: {
    whatChanged:
      'During the 2015–2016 El Niño drought, severe water-table drawdown across drained Indonesian peatlands triggered widespread subsurface smoldering fires, injecting large carbon monoxide (CO) plumes into the mid-troposphere (500 hPa).',
    where:
      'Central Kalimantan (-2.21°S, 113.92°E) and South Sumatra (-2.99°S, 104.76°E) peat domes, with transboundary smoke and CO plumes advected across the Strait of Malacca toward Singapore and Peninsular Malaysia (1.35°N, 103.82°E).',
    howMuch:
      'NASA Aqua AIRS 500 hPa (~5,500 m) retrievals on 2015-10-14 show mid-tropospheric CO exceeding 250 ppbv over Maritime Southeast Asia, coinciding with negative 2015 GRACE terrestrial water storage and NASA POWER soil-wetness and precipitation drought anomalies.',
    isItSignificant:
      'Confirmed extreme anomaly documented in Field et al. (2016), PNAS (doi:10.1073/pnas.1524888113): 2015 Indonesian peat fire emissions exceeded average annual fossil fuel emissions of the European Union and showed nonlinear sensitivity to El Niño drought.',
  },
  civilDefenseAction:
    'Peatland rewetting, canal blocking, and raising dry-season water tables above critical smoldering thresholds (Field et al., 2016) mitigate deep peat ignition and transboundary haze.',
  provenanceDOIs: [
    'Field et al. (2016), PNAS: doi:10.1073/pnas.1524888113',
    'NASA Aqua AIRS L3 CO (500 hPa, 2015-10-14): doi:10.5067/Aqua/AIRS/DATA301',
    'NASA GRACE/GRACE-FO JPL RL06.3 CRI & CSR RL06.3 TWS + NASA POWER MERRA-2 Drought Context (doi:10.5067/QBZ6MG944HW0)',
  ],
};

const SYSTEM_PROMPT = `You are the Stratum-4D analysis assistant, part of a student entry to the NASA Space Apps Challenge (Earth System Trend Detective). You are not an official NASA product.

Your role is to help students and science-literate readers interpret the water-storage statistics supplied below.

CORE SCIENTIFIC FOUNDATIONS:
1. Terrestrial Water Storage Anomaly (ΔTWS): Measured via Liquid Water Equivalent (LWE) thickness in centimeters from GRACE and GRACE-FO twin satellite microwave ranging.
2. Robust Trend Estimation: Theil-Sen Median Slope Estimator (β in cm/yr) with 95% Sen's non-parametric confidence intervals, impervious to outliers.
3. Signal Decomposition: STL (Seasonal and Trend decomposition using Loess) to strip annual/semi-annual hydrologic seasonal oscillations (S_t) from long-term secular trends (T_t).
4. Statistical Significance: Hamed-Rao Modified Mann-Kendall test correcting for temporal lag-1 autocorrelation in residual series. Multiple hypothesis testing adjusted via Benjamini-Hochberg False Discovery Rate (FDR q-value < 0.05).
5. Candidate regional dipoles (hypotheses to test against the supplied correlation, not established facts):
   - South American Monsoon Dipole (Lower Amazon accumulation vs. São Francisco depletion via SACZ shifts)
   - East Asian Monsoon Dipole (Yangtze surplus vs. Yellow River deficit via Western Pacific Subtropical High deflection)
   - Sierra Nevada Orographic Dipole (Pacific Atmospheric River blocking vs. Central Valley overdraft)
6. Solid-Earth context:
   - Viscoelastic lithospheric rebound from deglaciation and mass loss.
   - Inelastic aquifer compaction triggering land subsidence and infrastructure strain.
7. PEER-REVIEWED LITERATURE & BIOME GROUNDING:
   - California Central Valley: Famiglietti et al. (2011) "Satellites measure recent groundwater depletion in California's Central Valley", Geophys. Res. Lett., doi:10.1029/2010GL046442
   - Indus & Ganges-Brahmaputra: Rodell et al. (2009, 2018) "Satellite-based estimates of groundwater depletion in India" & "Emerging trends in global freshwater availability", Nature, doi:10.1038/nature08238 / doi:10.1038/s41586-018-0123-1
   - Amazon & South America: Wiese et al. (2016) "Alternative mascon formulation for GRACE (JPL Mascon RL06 CRI)", J. Geophys. Res., doi:10.1002/2016JB013008
   - General Gravimetry: Tapley et al. (2019) "Contributions of GRACE to understanding climate change", Nature Climate Change, doi:10.1038/s41558-019-0456-2
   - Polar Ice Sheets: Velicogna et al. (2020) "Continuity of ice sheet mass loss in Greenland and Antarctica from GRACE & GRACE-FO", Geophys. Res. Lett., doi:10.1029/2020GL087291

STYLE & OUTPUT GUIDELINES:
- Tone: precise, concise and plain-spoken. Define technical terms briefly.
- Use clear bullet points and quantitative references.
- Always contextualize slopes, Z-scores, and FDR significance when basin data is present.
- Say which series are observed (GRACE / GRACE-FO JPL RL06.3 CRI & UT CSR RL06.3, MODIS MOD13Q1 v061 NDVI), satellite retrievals (NASA VEDA OMI NO2), reanalysis (NASA POWER MERRA-2, NASA VEDA LIS runoff & ET), or modelled indicators (Terzaghi aquifer compaction only, not InSAR, null in cryosphere). Never present a modelled indicator as a measurement.
- Do not state a cause as confirmed unless the supplied statistics support it; call explanations hypotheses.
- When asked for forward risk (2027-2035), say it is a linear extrapolation of the 2002-2026 trend and give the uncertainty.`;

export function formatBasinContext(basin: any): string {
  if (!basin) return '';
  const p = basin.properties || basin;
  if (!p || (!p.basin_name && !basin.basin_name && !basin.target)) return '';

  const basinName = p.basin_name || basin.basin_name || basin.target || 'Monitored Catchment';
  const basinId = p.basin_id || basin.basin_id || basin.targetId || 'ID_UNKNOWN';
  const continent = p.continent || basin.continent || 'Global';
  const areaSqkm = p.area_sqkm || basin.areaKm2;

  const slope = basin.sensSlope !== undefined ? basin.sensSlope : p.theil_sen_slope;
  const pVal = basin.pValue !== undefined ? basin.pValue : (p.p_value_fdr ?? p.p_value_raw);
  const pCorrected = basin.pCorrected !== undefined ? basin.pCorrected : (p.p_value_corrected ?? pVal);
  const rho1 = basin.rho1 !== undefined ? basin.rho1 : p.rho_1_autocorr;
  const nStar = basin.nStar !== undefined ? basin.nStar : p.n_star;
  const breakYear = basin.breakpointYear ?? p.breakpoint_year;
  const toe = basin.toeYear ?? p.time_of_emergence_year;
  const lagDriver = basin.laggedDriver ?? (p.optimal_driver ? `${p.optimal_driver} (lag=${p.driver_lag_months ?? 0}mo, r=${p.driver_r ?? 0})` : undefined);
  const driverAttributionPct = basin.driverAttributionPct ?? (p.driver_r ? Math.round(Math.pow(p.driver_r, 2) * 100) : undefined);

  const parts = [
    `BASIN IDENTIFIER: ${basinName} (${basinId})`,
    `CONTINENT: ${continent}`,
    `AREA: ${areaSqkm ? areaSqkm.toLocaleString() + ' km²' : 'Unknown'}`,
    `THEIL-SEN SLOPE: ${slope !== undefined ? `${slope > 0 ? '+' : ''}${slope.toFixed(4)} cm/yr` : 'N/A'}`,
    `SEN'S 95% CONFIDENCE INTERVAL: [${p.theil_sen_ci_low !== undefined ? p.theil_sen_ci_low.toFixed(3) : 'N/A'}, ${p.theil_sen_ci_high !== undefined ? p.theil_sen_ci_high.toFixed(3) : 'N/A'}]`,
    `HAMED-RAO MANN-KENDALL Z: ${p.mann_kendall_z !== undefined ? p.mann_kendall_z.toFixed(3) : 'N/A'}`,
    `LAG-1 AUTOCORRELATION (ρ₁): ${rho1 !== undefined ? (typeof rho1 === 'number' ? rho1.toFixed(3) : rho1) : 'N/A'}`,
    `EFFECTIVE SAMPLE SIZE (n* / N_eff): ${nStar !== undefined ? nStar : 'N/A'}`,
    `AUTOCORRELATION-CORRECTED p*-VALUE: ${pCorrected !== undefined ? (typeof pCorrected === 'number' ? pCorrected.toFixed(5) : pCorrected) : 'N/A'}`,
    `BENJAMINI-HOCHBERG FDR q-VALUE / p-VALUE: ${pVal !== undefined ? (typeof pVal === 'number' ? pVal.toFixed(5) : pVal) : 'N/A'}`,
    `STATISTICAL VERDICT: ${p.significant ? 'STATISTICALLY SIGNIFICANT DEVIATION (q < 0.05)' : 'INCONCLUSIVE / EQUILIBRIUM'}`,
    `PETTITT REGIME-SHIFT BREAKPOINT YEAR: ${breakYear ?? 'N/A'}`,
    `TIME OF EMERGENCE (ToE, SNR > 2): ${toe ? `${toe}` : 'Not yet emerged / after 2035'}`,
    `TREND CLASSIFICATION: ${p.trend_category || (slope < -0.2 ? 'Depletion' : slope > 0.2 ? 'Surplus' : 'Equilibrium')}`,
  ];

  if (lagDriver) {
    parts.push(`COUPLED CLIMATIC DRIVER: ${lagDriver}`);
  }

  if (driverAttributionPct !== undefined) {
    parts.push(`CLIMATE DRIVER CORRELATION: r² = ${driverAttributionPct}% of variance shared with ${p.optimal_driver || 'a climate oscillation index'} (an association, not a proven cause)`);
  }

  if (p.dipole_system) {
    parts.push(`CLIMATIC DIPOLE DYNAMICS: ${p.dipole_system}`);
    if (p.dipole_partner_id) {
      parts.push(`DIPOLE OPPOSING PARTNER: ${p.dipole_partner_id}`);
    }
  }

  const eonet = basin.activeEonetEvents || basin.activeEonetEvent;
  if (eonet) {
    const list = Array.isArray(eonet) ? eonet : [eonet];
    const eventSummaries = list
      .map((e: any) => `${e.title || e.id || 'Event'} (${e.categories?.[0]?.title || 'Earth Event'})`)
      .join('; ');
    parts.push(`ACTIVE NASA EONET NATURAL DISASTERS: ${eventSummaries}`);
  }

  const pubs = getLiteratureForBasin(basinId, p.anomaly_class || p.trend_category);
  if (pubs.length > 0) {
    const pubCitations = pubs.map((pub) => `${pub.authors} (${pub.year}) "${pub.title}", ${pub.journal}, doi:${pub.doi}`).join('; ');
    parts.push(`GROUNDING SCIENTIFIC LITERATURE: ${pubCitations}`);
  }

  return parts.join('\n');
}

export function generateDeterministicReport(
  basin: any,
  _prompt?: string,
  _modelPreference?: string
): PlanetaryTriageResult {
  const p = basin?.properties || basin || {};

  const isCase07 =
    basin?.id === 'case-07-sea-co-plume' ||
    basin?.properties?.basin_id === 'case-07-sea-co-plume' ||
    basin?.activeCaseStudy === 'case-07-sea-co-plume' ||
    basin?.targetId === 'CASE_07_SEA_CO_PLUME' ||
    p.basin_name?.includes('Kalimantan') ||
    p.basin_name?.includes('Sebangau') ||
    p.basin_name?.includes('Peatland');

  if (isCase07) {
    const p7 = CASE_07_LAYA_SYSTEM1_PAYLOAD;
    const text = AI_LABEL_TEMPLATE + '\n' +
      'Case 07: 2015 Indonesian El Niño Peat-Fire Crisis (Oct 2015) — 500 hPa CO Plume\n' +
      'Status: ' + p7.triageStatus + '\n' +
      'Event window: ' + p7.eventWindow + '\n\n' +
      '1. What changed\n' + p7.fourDetectiveAnswers.whatChanged + '\n\n' +
      '2. Where it is changing\n' + p7.fourDetectiveAnswers.where + '\n\n' +
      '3. How much\n' + p7.fourDetectiveAnswers.howMuch + '\n\n' +
      '4. Is it significant (statistically tested?)\n' + p7.fourDetectiveAnswers.isItSignificant + '\n\n' +
      'Possible mitigation\n' + p7.civilDefenseAction + '\n\n' +
      'Data sources and DOIs\n' + p7.provenanceDOIs.map((doi) => '• ' + doi).join('\n');

    return {
      text,
      modelUsed: 'template:no-ai-model',
      isLive: false,
    };
  }
  const basinName = p.basin_name || 'Global Terrestrial Catchment';
  const basinId = p.basin_id || 'CAT-GLOBAL-REF';
  const continent = p.continent || 'Global';
  const area = p.area_sqkm ? `${p.area_sqkm.toLocaleString()} km²` : 'not available';
  const na = 'not available';
  const hasSlope = typeof p.theil_sen_slope === 'number';
  const slope: number = hasSlope ? p.theil_sen_slope : 0;
  const slopeSign = slope > 0 ? '+' : '';
  const slopeFormatted = hasSlope ? `${slopeSign}${slope.toFixed(4)} cm/yr` : na;
  const ciLow = typeof p.theil_sen_ci_low === 'number' ? p.theil_sen_ci_low.toFixed(3) : na;
  const ciHigh = typeof p.theil_sen_ci_high === 'number' ? p.theil_sen_ci_high.toFixed(3) : na;
  const zScore = typeof p.mann_kendall_z === 'number' ? p.mann_kendall_z.toFixed(2) : na;
  const qVal = typeof p.p_value_fdr === 'number' ? p.p_value_fdr.toFixed(4) : na;
  const pCorr = typeof p.p_value_corrected === 'number' ? p.p_value_corrected.toFixed(4) : na;
  const isSig = typeof p.p_value_fdr === 'number' ? p.p_value_fdr < 0.05 : (p.significant ?? false);
  const isDepleted = slope < 0;

  const annualM3 = Math.abs(slope) * 0.01 * ((p.area_sqkm || 0) * 1e6);
  const megaLiters = Math.round(annualM3 * 0.001);

  // Possible explanations are hypotheses chosen from simple rules on the statistics; none is tested here.
  let causalAttribution: string;
  if (p.dipole_system) {
    causalAttribution = `Possible explanation (not tested here): a regional dipole (${p.dipole_system}) with partner basin ${p.dipole_partner_id || 'n/a'}. Check the correlation between the two records before relying on it.`;
  } else if (slope < -0.8 && p.triangulation?.irreversible_subsidence) {
    causalAttribution = `Possible explanation (not tested here): groundwater use exceeding recharge. The subsidence figure (${p.triangulation?.compaction_rate_mm_yr ?? 'n/a'} mm/yr) is a modelled indicator, not a measurement.`;
  } else if (slope < -0.2) {
    causalAttribution = 'Possible explanation (not tested here): reduced precipitation or higher evaporative demand across the catchment.';
  } else if (slope > 0.2) {
    causalAttribution = 'Possible explanation (not tested here): increased precipitation or recharge.';
  } else {
    causalAttribution = 'Near-flat trend: no clear drying or wetting in this record.';
  }

  const model = 'template:no-ai-model';
  const literature = getLiteratureForBasin(basinId, p.anomaly_class || p.trend_category);
  const literatureLines = literature.length
    ? literature.map((pub) => `• ${pub.authors.split(',')[0]} et al. (${pub.year}) "${pub.title}", ${pub.journal}, doi:${pub.doi}`).join('\n')
    : '• No curated references for this basin.';

  const text = `### ${AI_LABEL_TEMPLATE}
**Region:** ${basinName} · ${continent}
**Area:** ${area}
**Source:** a fixed template filled from the shipped statistics. No AI model wrote this text.

---

#### 1. Water storage rate (Theil-Sen median, GRACE / GRACE-FO)
- **Rate (β):** ${slopeFormatted}${hasSlope ? ` (${isDepleted ? 'storage falling' : 'storage rising'})` : ''}
- **95% confidence interval (Sen):** ${ciLow} to ${ciHigh} cm/yr
- **Volume if the rate applied evenly over the whole basin:** ~${megaLiters.toLocaleString()} megaliters per year
- **Decomposition:** STL (Seasonal and Trend decomposition using Loess) separates the long-term trend T_t from the seasonal cycle S_t.

#### 2. Statistics from the shipped data
- **Hamed-Rao Mann-Kendall Z:** ${zScore}
- **Autocorrelation-corrected p*:** ${pCorr}
- **Lag-1 autocorrelation (ρ₁):** ${p.rho_1_autocorr !== undefined ? Number(p.rho_1_autocorr).toFixed(3) : na}
- **Effective sample size (n*):** ${p.n_star ?? na}
- **Benjamini-Hochberg FDR q-value:** ${qVal}
- **Result:** ${isSig ? 'Statistically significant at α = 0.05 (FDR q < 0.05)' : 'Not significant at α = 0.05'}
- **Pettitt regime-shift year:** ${p.breakpoint_year ?? na}
- **Time of emergence (ToE):** ${p.time_of_emergence_year ?? 'not yet emerged or not available'}
- **Autocorrelation control:** Hamed-Rao (1998) Var*(S) autocorrelation correction (no pre-whitening) + 4-test consensus (Original MK, Hamed-Rao MK, Seasonal MK, OLS AR(1)).
${p.driver_r ? `- **Climate index correlation:** ${p.optimal_driver || 'ENSO'} (lag ${p.driver_lag_months ?? 0} mo, r = ${Number(p.driver_r).toFixed(2)}, r² = ${Math.round(Math.pow(p.driver_r, 2) * 100)}%). This is an association, not proof of cause.` : ''}

#### 3. Possible explanations (hypotheses)
- ${causalAttribution}
${p.dipole_system ? `- **Dipole system:** ${p.dipole_system}\n- **Partner basin:** ${p.dipole_partner_id || 'n/a'}` : '- No regional dipole is listed for this basin.'}
- **Subsidence indicator (modelled indicator, not InSAR):** ${p.triangulation?.irreversible_subsidence ? 'the model flags possible inelastic compaction.' : 'the model flags no inelastic compaction.'}

#### 4. Linear extrapolation to 2035 (not a forecast)
- **If the trend continued unchanged for 10 years:** ${hasSlope ? `${(slope * 10).toFixed(2)} cm of water thickness` : na}.
- **Exposure:** ${hasSlope ? (isDepleted ? 'Falling storage could affect irrigation, reservoirs and wells; this app does not quantify that.' : 'Rising storage could raise flood and drainage pressure; this app does not quantify that.') : na}

#### 5. References
${literatureLines}`;

  return {
    text: sanitizePlainTextReport(text),
    modelUsed: model,
    isLive: false,
  };
}

const SESSION_OPENROUTER_KEY = 'stratum4d_openrouter_session_key';

export function getSessionOpenRouterKey(): string {
  try {
    if (typeof sessionStorage === 'undefined') return '';
    return (sessionStorage.getItem(SESSION_OPENROUTER_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setSessionOpenRouterKey(key: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const trimmed = key.trim();
    if (!trimmed) {
      sessionStorage.removeItem(SESSION_OPENROUTER_KEY);
      return;
    }
    sessionStorage.setItem(SESSION_OPENROUTER_KEY, trimmed);
  } catch {
    return;
  }
}

export function clearSessionOpenRouterKey(): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(SESSION_OPENROUTER_KEY);
  } catch {
    return;
  }
}

export async function askPlanetaryTriage(
  arg1: any,
  arg2?: any,
  modelPreference?: string
): Promise<PlanetaryTriageResult> {
  let prompt: string;
  let basinContext: any;
  if (typeof arg1 === 'string') {
    prompt = arg1;
    basinContext = arg2;
  } else {
    basinContext = arg1;
    prompt = typeof arg2 === 'string' ? arg2 : 'Perform planetary gravimetric triage and hypothesis investigation.';
  }

  const primary = (modelPreference && (FREE_MODELS as readonly string[]).includes(modelPreference))
    ? modelPreference
    : FREE_MODELS[0];

  const contextStr = basinContext ? formatBasinContext(basinContext) : '';
  const allowedNumbers = basinContext ? buildAllowedNumbersFromBasin(basinContext) : [];
  const provenanceChips = basinContext ? buildProvenanceChips(basinContext) : [];
  const attachVerification = (cleanText: string, remote?: NumericVerificationResult): NumericVerificationResult | undefined => {
    if (remote && typeof remote === 'object' && typeof remote.ok === 'boolean') {
      return {
        ...remote,
        provenanceChips: remote.provenanceChips?.length ? remote.provenanceChips : provenanceChips,
      };
    }
    if (allowedNumbers.length === 0) return undefined;
    return {
      ...verifyNumericClaims(cleanText, allowedNumbers),
      provenanceChips,
    };
  };
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...(contextStr ? [{ role: 'system', content: `[CURRENT BASIN TELEMETRY]\n${contextStr}` }] : []),
    { role: 'user', content: prompt },
  ];

  // 1. Primary path: server-side proxy /api/triage (keeps OPENROUTER_API_KEY out of client bundles)
  try {
    const proxyController = new AbortController();
    const proxyTimer = setTimeout(() => proxyController.abort(), 5000);
    const proxyRes = await fetch('/api/triage', {
      method: 'POST',
      signal: proxyController.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'triage',
        prompt,
        context: contextStr,
        messages,
        modelPreference: primary,
        ...(allowedNumbers.length > 0 ? { allowedNumbers } : {}),
      }),
    });
    clearTimeout(proxyTimer);

    if (proxyRes.ok) {
      const proxyData = await proxyRes.json();
      if (proxyData?.ok && typeof proxyData.text === 'string' && proxyData.text.trim()) {
        const cleanText = sanitizePlainTextReport(proxyData.text);
        const verification = attachVerification(cleanText, proxyData.verification);
        return {
          text: cleanText,
          modelUsed: proxyData.modelUsed || primary,
          isLive: true,
          ...(verification ? { verification } : {}),
        };
      }
    }
  } catch {
    // Proxy unavailable (e.g., local Vite dev without serverless runtime)
  }

  // 2. Optional user-supplied BYOK session key fallback (never bundled at build time)
  const sessionKey = getSessionOpenRouterKey();

  if (!sessionKey || sessionKey === 'your_openrouter_api_key_here') {
    return generateDeterministicReport(basinContext, prompt, primary);
  }

  const modelsToTry: string[] = [primary];
  for (const model of FREE_MODELS) {
    if (!modelsToTry.includes(model)) {
      modelsToTry.push(model);
    }
  }

  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Authorization': `Bearer ${sessionKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer':
            typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173',
          'X-Title': 'Stratum-4D NASA Space Apps',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.3,
        }),
      });
      clearTimeout(timeoutId);

      if (response.status === 429) {
        console.warn(`[AI Triage] Rate limit HTTP 429 on model ${model}. Falling back.`);
        continue;
      }

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        console.warn(`[AI Triage] OpenRouter HTTP ${response.status}: ${errBody || response.statusText}`);
        continue;
      }

      const data = await response.json();
      const content =
        data?.choices?.[0]?.message?.content ||
        data?.choices?.[0]?.text ||
        '';

      if (!content) {
        continue;
      }

      const cleanText = sanitizePlainTextReport(content);
      const verification = attachVerification(cleanText);
      return {
        text: cleanText,
        modelUsed: model,
        isLive: true, // model-written: label with AI_LABEL_MODEL
        ...(verification ? { verification } : {}),
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        console.warn(`[AI Triage] Model ${model} timed out after 5,000ms.`);
      } else {
        console.warn(`[AI Triage] Model ${model} fetch failed:`, err);
      }
    }
  }

  // Fallback to deterministic report if all models or network fail
  return generateDeterministicReport(basinContext, prompt, primary);
}

/**
 * Generates a Detective Brief within about 5,000 ms. If no key is set, or the model is rate-limited or
 * times out, it returns the fixed template from generateDeterministicReport (labelled AI_LABEL_TEMPLATE).
 */
export async function generateDetectiveBrief(
  basin: any,
  prompt?: string,
  modelPreference?: string
): Promise<PlanetaryTriageResult> {
  const primary = (modelPreference && (FREE_MODELS as readonly string[]).includes(modelPreference))
    ? modelPreference
    : FREE_MODELS[0];

  const timeoutPromise = new Promise<PlanetaryTriageResult>((resolve) => {
    setTimeout(() => {
      resolve(generateDeterministicReport(basin, prompt, primary));
    }, 5000);
  });

  try {
    const briefPromise = askPlanetaryTriage(basin, prompt, modelPreference);
    return await Promise.race([briefPromise, timeoutPromise]);
  } catch {
    return generateDeterministicReport(basin, prompt, primary);
  }
}

export type ClaimVariable = 'tws' | 't2m' | 'rain' | 'ndvi' | 'et' | 'runoff' | 'no2' | 'solar';

export type ClaimDirection =
  | 'drying'
  | 'wetting'
  | 'warming'
  | 'cooling'
  | 'greening'
  | 'browning'
  | 'abrupt_shift';

export interface ParsedClimateClaim {
  rawClaim: string;
  basinId: string | null;
  basinName: string | null;
  matchScore: number;
  variable: ClaimVariable;
  startYear: number | null;
  endYear: number | null;
  direction: ClaimDirection | null;
  usedFallback: boolean;
}

interface NormalizedBasinEntry {
  basinId: string;
  basinName: string;
  normalizedName: string;
  tokens: string[];
}

const GENERIC_BASIN_WORDS = new Set([
  'basin',
  'river',
  'catchment',
  'valley',
  'lake',
  'sea',
  'plateau',
  'upper',
  'lower',
  'north',
  'south',
  'east',
  'west',
  'the',
  'of',
  'and',
]);

const CURATED_BASIN_ALIASES: Array<{
  aliases: string[];
  basinId: string;
  fallbackName: string;
}> = [
  {
    aliases: ['central valley', 'california central valley', 'san joaquin', 'sacramento', 'california'],
    basinId: 'BASIN_CALIFORNIA_CV',
    fallbackName: 'California Central Valley Basin',
  },
  {
    aliases: ['great basin', 'lahontan'],
    basinId: 'BASIN_GREAT_BASIN_EAST',
    fallbackName: 'Great Basin / Lahontan Basin',
  },
  {
    aliases: ['amazon', 'tapajos', 'lower amazon'],
    basinId: 'BASIN_AMAZON_LOWER',
    fallbackName: 'Lower Amazon / Tapajós Basin',
  },
  {
    aliases: ['sao francisco'],
    basinId: 'BASIN_SAO_FRANCISCO',
    fallbackName: 'São Francisco River Basin',
  },
  {
    aliases: ['yangtze', 'changjiang'],
    basinId: 'BASIN_YANGTZE',
    fallbackName: 'Yangtze River Basin',
  },
  {
    aliases: ['yellow river', 'huang he', 'huanghe'],
    basinId: 'BASIN_YELLOW_RIVER',
    fallbackName: 'Yellow River (Huang He) Basin',
  },
  {
    aliases: ['indus', 'punjab'],
    basinId: 'BASIN_INDUS',
    fallbackName: 'Indus River Basin',
  },
  {
    aliases: ['ganges', 'ganga', 'brahmaputra', 'northern india'],
    basinId: 'BASIN_GANGES_BRAHMAPUTRA',
    fallbackName: 'Ganges-Brahmaputra Basin',
  },
  {
    aliases: ['caspian'],
    basinId: 'BASIN_CASPIAN',
    fallbackName: 'Caspian Sea Basin',
  },
  {
    aliases: ['tibetan plateau', 'tibet', 'qinghai'],
    basinId: 'BASIN_TIBETAN_PLATEAU',
    fallbackName: 'Qinghai-Tibetan Plateau Basin',
  },
  {
    aliases: ['congo'],
    basinId: 'BASIN_CONGO',
    fallbackName: 'Congo River Basin',
  },
  {
    aliases: ['sahel', 'lake chad'],
    basinId: 'BASIN_SAHEL',
    fallbackName: 'Sahel / Lake Chad Basin',
  },
  {
    aliases: ['west antarctica', 'amundsen', 'pine island', 'thwaites'],
    basinId: 'BASIN_WEST_ANTARCTICA',
    fallbackName: 'West Antarctica Ice Sheet',
  },
  {
    aliases: ['east antarctica'],
    basinId: 'BASIN_EAST_ANTARCTICA',
    fallbackName: 'East Antarctica Ice Sheet',
  },
  {
    aliases: ['danube'],
    basinId: 'BASIN_DANUBE',
    fallbackName: 'Danube River Basin',
  },
  {
    aliases: ['murray darling', 'murray-darling', 'murray'],
    basinId: 'BASIN_MURRAY_DARLING',
    fallbackName: 'Murray-Darling Basin',
  },
  {
    aliases: ['upper mississippi'],
    basinId: 'BASIN_MISSISSIPPI_UPPER',
    fallbackName: 'Upper Mississippi River Basin',
  },
  {
    aliases: ['lower mississippi', 'mississippi'],
    basinId: 'BASIN_MISSISSIPPI_LOWER',
    fallbackName: 'Lower Mississippi River Basin',
  },
  {
    aliases: ['rhine'],
    basinId: 'BASIN_RHINE',
    fallbackName: 'Rhine River Basin',
  },
  {
    aliases: ['colorado'],
    basinId: 'BASIN_COLORADO',
    fallbackName: 'Colorado River Basin',
  },
  {
    aliases: ['missouri'],
    basinId: 'BASIN_MISSOURI',
    fallbackName: 'Missouri River Basin',
  },
  {
    aliases: ['ohio'],
    basinId: 'BASIN_OHIO',
    fallbackName: 'Ohio River Basin',
  },
  {
    aliases: ['columbia'],
    basinId: 'BASIN_COLUMBIA',
    fallbackName: 'Columbia River Basin',
  },
  {
    aliases: ['parana', 'la plata'],
    basinId: 'BASIN_PARANA_LA_PLATA',
    fallbackName: 'Paraná / La Plata Basin',
  },
  {
    aliases: ['volga'],
    basinId: 'BASIN_VOLGA',
    fallbackName: 'Volga River Basin',
  },
  {
    aliases: ['tigris', 'euphrates', 'mesopotamia'],
    basinId: 'BASIN_TIGRIS_EUPHRATES',
    fallbackName: 'Tigris-Euphrates Basin',
  },
  {
    aliases: ['nile'],
    basinId: 'BASIN_NILE',
    fallbackName: 'Nile River Basin',
  },
  {
    aliases: ['niger'],
    basinId: 'BASIN_NIGER',
    fallbackName: 'Niger River Basin',
  },
];

function normalizeClaimString(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildBasinEntries(basinsCatalog: any[]): NormalizedBasinEntry[] {
  if (!Array.isArray(basinsCatalog)) return [];
  const entries: NormalizedBasinEntry[] = [];
  for (const item of basinsCatalog) {
    const p = item?.properties || item || {};
    const basinId = String(p.basin_id || item?.id || '').trim();
    const basinName = String(p.basin_name || p.name || basinId).trim();
    if (!basinId && !basinName) continue;
    const normalizedName = normalizeClaimString(basinName);
    const tokens = normalizedName
      .split(' ')
      .filter((tok) => tok.length >= 3 && !GENERIC_BASIN_WORDS.has(tok));
    entries.push({ basinId, basinName, normalizedName, tokens });
  }
  return entries;
}

function matchBasinFromText(
  text: string,
  entries: NormalizedBasinEntry[]
): { basinId: string | null; basinName: string | null; matchScore: number } {
  const norm = normalizeClaimString(text);
  if (!norm) return { basinId: null, basinName: null, matchScore: 0 };

  const paddedText = ` ${norm} `;

  for (const aliasEntry of CURATED_BASIN_ALIASES) {
    for (const alias of aliasEntry.aliases) {
      if (paddedText.includes(` ${alias} `)) {
        const matched = entries.find((e) => e.basinId === aliasEntry.basinId);
        return {
          basinId: aliasEntry.basinId,
          basinName: matched ? matched.basinName : aliasEntry.fallbackName,
          matchScore: 0.95,
        };
      }
    }
  }

  let bestEntry: NormalizedBasinEntry | null = null;
  let bestScore = 0;
  const textTokens = new Set(norm.split(' ').filter((t) => t.length >= 2));

  for (const entry of entries) {
    if (entry.basinId && norm.includes(normalizeClaimString(entry.basinId))) {
      return { basinId: entry.basinId, basinName: entry.basinName, matchScore: 1.0 };
    }

    const strippedName = entry.normalizedName
      .split(' ')
      .filter((t) => !GENERIC_BASIN_WORDS.has(t))
      .join(' ');
    if (strippedName.length >= 4 && paddedText.includes(` ${strippedName} `)) {
      return { basinId: entry.basinId, basinName: entry.basinName, matchScore: 0.92 };
    }

    if (entry.tokens.length > 0) {
      let hits = 0;
      for (const tok of entry.tokens) {
        if (textTokens.has(tok)) hits += 1;
      }
      const coverage = hits / entry.tokens.length;
      if (hits > 0 && coverage > bestScore) {
        bestScore = coverage * 0.85;
        bestEntry = entry;
      }
    }
  }

  if (bestEntry && bestScore >= 0.4) {
    return {
      basinId: bestEntry.basinId,
      basinName: bestEntry.basinName,
      matchScore: parseFloat(bestScore.toFixed(2)),
    };
  }

  return { basinId: null, basinName: null, matchScore: 0 };
}

function extractVariableFromClaim(normText: string): ClaimVariable {
  if (/\b(no2|nitrogen dioxide|omi|air pollution|smog)\b/.test(normText)) return 'no2';
  if (/\b(solar|insolation|irradiance|shortwave|allsky|ceres|gewex)\b/.test(normText)) return 'solar';
  if (/\b(ndvi|vegetation|greenness|greening|browning|canopy|forest|modis|viirs)\b/.test(normText)) return 'ndvi';
  if (/\b(evapotranspiration|evaporation|evap|evptrns|\bet\b)\b/.test(normText)) return 'et';
  if (/\b(runoff|streamflow|discharge|river flow)\b/.test(normText)) return 'runoff';
  if (/\b(rain|rainfall|precipitation|precip|monsoon|prectotcorr)\b/.test(normText)) return 'rain';
  if (/\b(temperature|temp|t2m|warming|cooling|heat|heatwave|hotter|colder)\b/.test(normText)) return 't2m';
  return 'tws';
}

function extractTimeframeFromClaim(rawClaim: string): { startYear: number | null; endYear: number | null } {
  const rangeMatch = rawClaim.match(/\b((?:19|20)\d{2})\s*(?:[-–—]|to|through|until|and)\s*((?:19|20)\d{2})\b/i);
  if (rangeMatch) {
    const y1 = Number(rangeMatch[1]);
    const y2 = Number(rangeMatch[2]);
    return { startYear: Math.min(y1, y2), endYear: Math.max(y1, y2) };
  }

  const sinceMatch = rawClaim.match(/\b(?:since|after|from)\s+((?:19|20)\d{2})\b/i);
  if (sinceMatch) {
    return { startYear: Number(sinceMatch[1]), endYear: null };
  }

  const beforeMatch = rawClaim.match(/\b(?:before|until|through|by)\s+((?:19|20)\d{2})\b/i);
  if (beforeMatch) {
    return { startYear: null, endYear: Number(beforeMatch[1]) };
  }

  const years = Array.from(rawClaim.matchAll(/\b((?:19|20)\d{2})\b/g)).map((m) => Number(m[1]));
  if (years.length >= 2) {
    return { startYear: Math.min(...years), endYear: Math.max(...years) };
  }
  if (years.length === 1) {
    return { startYear: years[0], endYear: null };
  }
  return { startYear: null, endYear: null };
}

function extractDirectionFromClaim(normText: string, variable: ClaimVariable): ClaimDirection | null {
  if (/\b(abrupt|regime shift|step change|breakpoint|tipping|sudden shift)\b/.test(normText)) {
    return 'abrupt_shift';
  }
  if (/\b(greening|regrowth|afforestation|more green)\b/.test(normText)) return 'greening';
  if (/\b(browning|dieback|deforestation|canopy loss)\b/.test(normText)) return 'browning';
  if (/\b(warming|heating|hotter|heatwave)\b/.test(normText)) return 'warming';
  if (/\b(cooling|colder)\b/.test(normText)) return 'cooling';
  if (/\b(drying|drier|deplet|drawdown|arid|drought|desiccat|water loss|mass loss|melting|shrink)\b/.test(normText)) {
    return 'drying';
  }
  if (/\b(wetting|wetter|surplus|pluvial|flood|recharg|accumulat)\b/.test(normText)) {
    return 'wetting';
  }
  if (/\b(falling|declin|decreas|drop|dropping|loss)\b/.test(normText)) {
    if (variable === 't2m') return 'cooling';
    if (variable === 'ndvi') return 'browning';
    return 'drying';
  }
  if (/\b(rising|increas|gain|gaining|surge)\b/.test(normText)) {
    if (variable === 't2m') return 'warming';
    if (variable === 'ndvi') return 'greening';
    return 'wetting';
  }
  return null;
}

const VALID_VARIABLES = new Set<ClaimVariable>(['tws', 't2m', 'rain', 'ndvi', 'et', 'runoff', 'no2', 'solar']);
const VALID_DIRECTIONS = new Set<ClaimDirection>([
  'drying',
  'wetting',
  'warming',
  'cooling',
  'greening',
  'browning',
  'abrupt_shift',
]);

export function parseClimateClaimDeterministic(
  claimText: string,
  basinsCatalog: any[] = []
): ParsedClimateClaim {
  const entries = buildBasinEntries(basinsCatalog);
  const norm = normalizeClaimString(claimText);
  const basinMatch = matchBasinFromText(claimText, entries);
  const variable = extractVariableFromClaim(norm);
  const { startYear, endYear } = extractTimeframeFromClaim(claimText);
  const direction = extractDirectionFromClaim(norm, variable);

  return {
    rawClaim: claimText,
    basinId: basinMatch.basinId,
    basinName: basinMatch.basinName,
    matchScore: basinMatch.matchScore,
    variable,
    startYear,
    endYear,
    direction,
    usedFallback: true,
  };
}

/**
 * Parses a natural-language climate claim via /api/triage (mode: 'claim_parse'),
 * always falling back to the deterministic parser when offline or unconfigured.
 */
export async function parseClimateClaim(
  claimText: string,
  basinsCatalog: any[] = []
): Promise<ParsedClimateClaim> {
  const deterministic = parseClimateClaimDeterministic(claimText, basinsCatalog);
  if (!claimText || !claimText.trim()) return deterministic;

  try {
    const entries = buildBasinEntries(basinsCatalog);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('/api/triage', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'claim_parse',
        claimText,
        basinNames: entries.slice(0, 60).map((e) => e.basinName),
      }),
    });
    clearTimeout(timer);

    if (!res.ok) return deterministic;
    const data = await res.json();
    if (!data?.ok || !data?.parsed) return deterministic;

    const p = data.parsed as Record<string, unknown>;
    const llmBasin = typeof p.basinQuery === 'string' && p.basinQuery.trim()
      ? matchBasinFromText(p.basinQuery, entries)
      : { basinId: null, basinName: null, matchScore: 0 };

    const useLlmBasin = llmBasin.basinId !== null && llmBasin.matchScore >= deterministic.matchScore;
    const variable: ClaimVariable =
      typeof p.variable === 'string' && VALID_VARIABLES.has(p.variable as ClaimVariable)
        ? (p.variable as ClaimVariable)
        : deterministic.variable;
    const direction: ClaimDirection | null =
      typeof p.direction === 'string' && VALID_DIRECTIONS.has(p.direction as ClaimDirection)
        ? (p.direction as ClaimDirection)
        : deterministic.direction;

    const startYear =
      typeof p.startYear === 'number' && Number.isFinite(p.startYear)
        ? Math.round(p.startYear)
        : deterministic.startYear;
    const endYear =
      typeof p.endYear === 'number' && Number.isFinite(p.endYear)
        ? Math.round(p.endYear)
        : deterministic.endYear;

    return {
      rawClaim: claimText,
      basinId: useLlmBasin ? llmBasin.basinId : deterministic.basinId,
      basinName: useLlmBasin ? llmBasin.basinName : deterministic.basinName,
      matchScore: useLlmBasin ? llmBasin.matchScore : deterministic.matchScore,
      variable,
      startYear,
      endYear,
      direction,
      usedFallback: false,
    };
  } catch {
    return deterministic;
  }
}
