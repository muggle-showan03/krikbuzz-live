import { GoogleGenAI } from '@google/genai';

let cachedClient = null;
let cachedApiKey = null;

const MODEL = 'gemini-3.5-flash-lite';

function getClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured');
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function isQuotaError(err) {
  const status = err?.status ?? err?.code;
  const msg = String(err?.message || '');
  return status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('"code":429');
}

export function parseRetryDelayMs(err, defaultMs = 60_000) {
  const msg = String(err?.message || '');
  const match = msg.match(/"retryDelay":"(\d+(?:\.\d+)?)s"/);
  if (match) {
    const secs = Number.parseFloat(match[1]);
    if (!Number.isNaN(secs) && secs > 0) {
      // Cap cooldown at 15 minutes so recovery is checked periodically
      return Math.min(Math.ceil(secs * 1000), 15 * 60_000);
    }
  }
  return defaultMs;
}

export async function generateText(systemInstruction, prompt, options = {}) {
  const ai = getClient();
  const config = {
    systemInstruction,
    temperature: options.temperature ?? 0.3,
  };

  if (options.json) {
    config.responseMimeType = 'application/json';
  }

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: prompt,
    config,
  });

  return response.text?.trim() || '';
}
