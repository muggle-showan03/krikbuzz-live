import { generateText, isQuotaError, parseRetryDelayMs } from './aiClient.js';

const BLOCKED_PATTERNS = [
  /\b(idiot|idiots|stupid|dumb|moron|trash|loser|losers|cheat|cheater|scam|spam)\b/i,
  /\b(hate|abuse|abusive|kill\s+yourself|jump\s+off\s+a\s+cliff|shut\s+up|die)\b/i,
  /\b(f+u+c+k|s+h+i+t|b+i+t+c+h|a+s+s+h+o+l+e|b+a+s+t+a+r+d)\b/i,
];

let aiModerationPausedUntil = 0;

function checkLocalSafety(text) {
  // Collapse simple obfuscation like "i.d.i.o.t" or "i d i o t"
  const compact = text.toLowerCase();
  const stripped = compact.replace(/[._*-]+/g, '');

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(compact) || pattern.test(stripped)) {
      return { allowed: false, reason: 'abusive language', source: 'local' };
    }
  }

  return null;
}

export async function moderateMessage(text) {
  // Tier 1: Fast local safety filter (zero API quota, always enforced)
  const localBlock = checkLocalSafety(text);
  if (localBlock) return localBlock;

  // Tier 2: If Gemini is in a 429 quota cooldown, fall back to the local filter instead of blocking chat with 503
  if (Date.now() < aiModerationPausedUntil) {
    return { allowed: true, reason: null, source: 'local-fallback' };
  }

  // Tier 3: Live Gemini AI classification for subtle harassment, spam, or toxicity
  const systemPrompt =
    'You are a strict chat moderator for a live cricket fan chat. ' +
    'Reply with ONLY valid JSON in this exact format: {"allowed": true, "reason": null} ' +
    'or {"allowed": false, "reason": "short reason"}.';

  let raw;
  try {
    raw = await generateText(systemPrompt, `Message: "${text}"`, { json: true, temperature: 0 });
  } catch (err) {
    if (isQuotaError(err)) {
      const cooldownMs = parseRetryDelayMs(err, 2 * 60_000);
      aiModerationPausedUntil = Date.now() + cooldownMs;
      console.warn(
        `Gemini quota hit in chat moderation; using local safety filter for ${Math.round(cooldownMs / 1000)}s.`
      );
      return { allowed: true, reason: null, source: 'local-fallback' };
    }
    throw err;
  }

  const cleaned = raw.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(cleaned);

  if (typeof parsed.allowed !== 'boolean') {
    throw new Error('Invalid moderation response format');
  }

  return {
    allowed: parsed.allowed,
    reason: parsed.reason || (parsed.allowed ? null : 'inappropriate content'),
    source: 'ai',
  };
}
