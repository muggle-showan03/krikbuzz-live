import { prisma } from '../db.js';
import { generateText, isQuotaError, parseRetryDelayMs } from './aiClient.js';
import { broadcastToMatch } from '../websocket/hub.js';

let workerInterval = null;
let isProcessing = false;
let aiPausedUntil = 0;

// Only call Gemini for fresh live deliveries so old pending backlog never burns daily quota
const LIVE_MAX_AGE_MS = 60_000;

function buildFactualFallback(ball) {
  if (ball.wicket) return '[Fallback] WICKET! A wicket falls on this delivery.';
  if (ball.extraType === 'wide') return `[Fallback] Wide ball! ${ball.runs} extra run added.`;
  if (ball.extraType === 'no-ball') return `[Fallback] No-ball! ${ball.runs} extra run added.`;
  if (ball.runs === 6) return '[Fallback] SIX! Six runs added to the total.';
  if (ball.runs === 4) return '[Fallback] FOUR! A boundary brings four runs.';
  if (ball.runs === 0) return '[Fallback] Dot ball. No runs scored.';
  return `[Fallback] ${ball.runs} run${ball.runs > 1 ? 's' : ''} scored from the delivery.`;
}

async function processPendingCommentary() {
  if (isProcessing) return;
  isProcessing = true;

  try {
    const pendingBalls = await prisma.ball.findMany({
      where: { commentaryStatus: 'pending' },
      orderBy: { seq: 'desc' },
      take: 1,
    });

    for (const ball of pendingBalls) {
      let commentary;
      let status = 'ai';
      const isFresh = Date.now() - new Date(ball.createdAt).getTime() <= LIVE_MAX_AGE_MS;
      const aiAvailable = isFresh && Date.now() >= aiPausedUntil;

      if (!aiAvailable) {
        commentary = buildFactualFallback(ball);
        status = 'fallback';
      } else {
        try {
          const systemPrompt =
            'You are a cricket commentator. Write ONE short, exciting sentence describing the delivery. ' +
            'CRITICAL: Use ONLY the facts provided. NEVER invent player names, shot directions, bowling speeds, or stadium details.';
          const userPrompt = JSON.stringify({
            seq: ball.seq,
            innings: ball.innings,
            runs: ball.runs,
            wicket: ball.wicket,
            legal: ball.legal,
            extraType: ball.extraType,
          });

          commentary = await generateText(systemPrompt, userPrompt);
          if (!commentary) throw new Error('Empty AI response');
        } catch (err) {
          if (isQuotaError(err)) {
            const cooldownMs = parseRetryDelayMs(err, 5 * 60_000);
            aiPausedUntil = Date.now() + cooldownMs;
            console.warn(
              `Gemini quota hit in commentary worker; pausing AI commentary for ${Math.round(cooldownMs / 1000)}s.`
            );
          }
          commentary = buildFactualFallback(ball);
          status = 'fallback';
        }
      }

      await prisma.ball.update({
        where: { id: ball.id },
        data: { commentary, commentaryStatus: status },
      });

      broadcastToMatch(ball.matchId, {
        type: 'commentary',
        matchId: ball.matchId,
        seq: ball.seq,
        commentary,
        commentaryStatus: status,
      });
    }
  } catch (err) {
    console.error('Commentary worker error:', err.message);
  } finally {
    isProcessing = false;
  }
}

export function startCommentaryWorker(intervalMs = 2000) {
  if (workerInterval) return;

  console.log('Starting non-blocking AI commentary worker...');
  workerInterval = setInterval(processPendingCommentary, intervalMs);
}
