import type { IncomingMessage, ServerResponse } from 'node:http';
import { verifyNumericClaims } from '../src/lib/numericGuardrail.ts';

const FREE_MODELS = [
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'dots-studio/dots-3-note-preview:free',
] as const;

const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const ipRequestTimestamps = new Map<string, number[]>();

const CLAIM_PARSE_SYSTEM_PROMPT = `You extract structured climate claim parameters for Stratum-4D.
Return ONLY valid JSON with these exact keys (no markdown fences, no commentary):
{
  "basinQuery": string | null,
  "variable": "tws" | "t2m" | "rain" | "ndvi" | "et" | "runoff" | "no2" | "solar",
  "startYear": number | null,
  "endYear": number | null,
  "direction": "drying" | "wetting" | "warming" | "cooling" | "greening" | "browning" | "abrupt_shift" | null
}`;

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

interface VercelLikeResponse extends ServerResponse {
  status?: (code: number) => VercelLikeResponse;
  json?: (payload: unknown) => void;
}

interface TriageRequestBody {
  mode?: 'triage' | 'claim_parse';
  prompt?: string;
  claimText?: string;
  context?: string;
  messages?: Array<{ role: string; content: string }>;
  modelPreference?: string;
  basinNames?: string[];
  allowedNumbers?: number[];
}

function sendJson(res: VercelLikeResponse, statusCode: number, payload: unknown): void {
  if (typeof res.status === 'function') {
    const next = res.status(statusCode);
    if (next && typeof next.json === 'function') {
      next.json(payload);
      return;
    }
  }
  if (typeof res.json === 'function') {
    res.statusCode = statusCode;
    res.json(payload);
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getClientIp(req: VercelLikeRequest): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0 && xff[0].trim()) {
    return xff[0].split(',')[0].trim();
  }
  const xri = req.headers['x-real-ip'];
  if (typeof xri === 'string' && xri.trim()) {
    return xri.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip: string, now: number): boolean {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const existing = ipRequestTimestamps.get(ip) || [];
  const recent = existing.filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    ipRequestTimestamps.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipRequestTimestamps.set(ip, recent);

  if (ipRequestTimestamps.size > 1000) {
    for (const [key, list] of ipRequestTimestamps.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        ipRequestTimestamps.delete(key);
      } else {
        ipRequestTimestamps.set(key, kept);
      }
    }
  }
  return false;
}

async function readRequestBody(req: VercelLikeRequest): Promise<TriageRequestBody> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      return req.body.trim() ? (JSON.parse(req.body) as TriageRequestBody) : {};
    }
    if (typeof req.body === 'object') {
      return req.body as TriageRequestBody;
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw) as TriageRequestBody;
}

function makeAbortSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function parseClaimJson(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[0]);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp, Date.now())) {
    res.setHeader('Retry-After', String(Math.ceil(RATE_LIMIT_WINDOW_MS / 1000)));
    sendJson(res, 429, { ok: false, fallback: true, reason: 'rate_limited' });
    return;
  }

  const apiKey = (process.env.OPENROUTER_API_KEY || '').trim();
  if (!apiKey || apiKey === 'your_openrouter_api_key_here') {
    sendJson(res, 200, { ok: false, fallback: true, reason: 'no_server_key' });
    return;
  }

  let body: TriageRequestBody;
  try {
    body = await readRequestBody(req);
  } catch {
    sendJson(res, 400, { ok: false, fallback: true, reason: 'invalid_json' });
    return;
  }

  const mode = body.mode === 'claim_parse' ? 'claim_parse' : 'triage';
  const preferred =
    typeof body.modelPreference === 'string' &&
    (FREE_MODELS as readonly string[]).includes(body.modelPreference)
      ? body.modelPreference
      : FREE_MODELS[0];

  const modelsToTry: string[] = [preferred];
  for (const m of FREE_MODELS) {
    if (!modelsToTry.includes(m)) modelsToTry.push(m);
  }

  let messages: Array<{ role: string; content: string }>;
  if (mode === 'claim_parse') {
    const claimText = (body.claimText || body.prompt || '').trim();
    if (!claimText) {
      sendJson(res, 400, { ok: false, fallback: true, reason: 'missing_claim_text' });
      return;
    }
    const basinHint =
      Array.isArray(body.basinNames) && body.basinNames.length > 0
        ? `\nKnown basins sample: ${body.basinNames.slice(0, 60).join(', ')}`
        : '';
    messages = [
      { role: 'system', content: CLAIM_PARSE_SYSTEM_PROMPT },
      { role: 'user', content: `Claim: ${claimText}${basinHint}` },
    ];
  } else if (Array.isArray(body.messages) && body.messages.length > 0) {
    messages = body.messages;
  } else {
    const prompt = (body.prompt || 'Perform planetary gravimetric triage.').trim();
    const context = (body.context || '').trim();
    messages = [
      ...(context ? [{ role: 'system', content: context }] : []),
      { role: 'user', content: prompt },
    ];
  }

  for (const model of modelsToTry) {
    try {
      const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: makeAbortSignal(7000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'Stratum-4D NASA Space Apps',
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: mode === 'claim_parse' ? 0.1 : 0.3,
        }),
      });

      if (!upstream.ok) continue;

      const data = (await upstream.json()) as {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
      };
      const content = data?.choices?.[0]?.message?.content || data?.choices?.[0]?.text || '';
      if (!content) continue;

      if (mode === 'claim_parse') {
        const parsed = parseClaimJson(content);
        if (!parsed) continue;
        sendJson(res, 200, {
          ok: true,
          mode: 'claim_parse',
          modelUsed: model,
          parsed,
        });
        return;
      }

      const allowedNumbers = Array.isArray(body.allowedNumbers)
        ? body.allowedNumbers.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        : [];
      const verification =
        allowedNumbers.length > 0 ? verifyNumericClaims(content, allowedNumbers) : undefined;

      sendJson(res, 200, {
        ok: true,
        mode: 'triage',
        modelUsed: model,
        text: content,
        ...(verification ? { verification } : {}),
      });
      return;
    } catch {
      // Try next free model
    }
  }

  sendJson(res, 200, { ok: false, fallback: true, reason: 'upstream_unavailable' });
}
