// Maps userId -> array of timestamps (ms) within the rolling window
const userMessageTimestamps = new Map();

export function chatRateLimit(maxMessages = 5, windowMs = 10_000) {
  return (req, res, next) => {
    const userId = req.user.userId;
    const now = Date.now();
    const cutoff = now - windowMs;

    const recent = (userMessageTimestamps.get(userId) || []).filter((ts) => ts > cutoff);

    if (recent.length >= maxMessages) {
      return res.status(429).json({
        error: `Rate limit exceeded: max ${maxMessages} messages per ${windowMs / 1000} seconds`,
      });
    }

    recent.push(now);
    userMessageTimestamps.set(userId, recent);
    next();
  };
}
