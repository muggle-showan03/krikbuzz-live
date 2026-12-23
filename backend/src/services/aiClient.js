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

export async function generateText(systemInstruction, prompt) {
  const ai = getClient();

  const response = await ai.models.generateContent({
    model: MODEL,
    contents: prompt,
    config: {
      systemInstruction,
      temperature: 0.3,
    },
  });

  return response.text?.trim() || '';
}
