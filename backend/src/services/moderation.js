import { generateText } from './aiClient.js';

const BLOCKED_TERMS = ['idiot', 'stupid', 'trash', 'hate', 'abuse', 'cheat'];

export async function moderateMessage(text) {
  // Fast local check for obvious slurs/abuse
  const normalized = text.toLowerCase();
  for (const term of BLOCKED_TERMS) {
    if (normalized.includes(term)) {
      return { allowed: false, reason: 'abusive language' };
    }
  }

  // AI classification for subtle harassment, spam, or toxicity
  const systemPrompt =
    'You are a strict chat moderator for a live cricket fan chat. ' +
    'Reply with ONLY valid JSON in this exact format: {"allowed": true, "reason": null} ' +
    'or {"allowed": false, "reason": "short reason"}. Do not include markdown fences.';

  const raw = await generateText(systemPrompt, `Message: "${text}"`);
  const cleaned = raw.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(cleaned);

  if (typeof parsed.allowed !== 'boolean') {
    throw new Error('Invalid moderation response format');
  }

  return {
    allowed: parsed.allowed,
    reason: parsed.reason || (parsed.allowed ? null : 'inappropriate content'),
  };
}
