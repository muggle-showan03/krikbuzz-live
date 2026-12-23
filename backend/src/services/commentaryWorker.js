import { prisma } from '../db.js';
import { generateText } from './aiClient.js';
import { broadcastToMatch } from '../websocket/hub.js';

let workerInterval = null;
let isProcessing = false;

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
      take: 3,
    });

    for (const ball of pendingBalls) {
      let commentary;
      let status = 'ai';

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
      } catch {
        commentary = buildFactualFallback(ball);
        status = 'fallback';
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
