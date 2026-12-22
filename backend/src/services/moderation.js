const BLOCKED_TERMS = ['idiot', 'stupid', 'trash', 'hate', 'abuse', 'cheat'];

export async function moderateMessage(text) {
  const normalized = text.toLowerCase();

  for (const term of BLOCKED_TERMS) {
    if (normalized.includes(term)) {
      return { allowed: false, reason: 'abusive language' };
    }
  }

  return { allowed: true, reason: null };
}
