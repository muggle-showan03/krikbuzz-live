import { prisma } from '../db.js';
import { generateRandomDelivery, formatOvers, calculateCRR } from './scoring.js';
import { scoreCompletedOver, getLeaderboard } from '../services/predictions.js';

let simulatorInterval = null;
let isTickRunning = false;
let onBallCreatedCallback = null;

// Allows the WebSocket hub (Task 2.3) to subscribe to newly committed balls
export function setBallBroadcastHandler(handler) {
  onBallCreatedCallback = handler;
}

// Simulates and persists one ball inside a database transaction
export async function simulateNextBall(matchId = 'demo') {
  const delivery = generateRandomDelivery();

  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new Error(`Match "${matchId}" not found. Run prisma/seed.js first.`);
    }

    // Find the highest sequence number for this match
    const lastBall = await tx.ball.findFirst({
      where: { matchId },
      orderBy: { seq: 'desc' },
      select: { seq: true },
    });
    const nextSeq = (lastBall?.seq ?? 0) + 1;

    // Reset innings if 10 wickets fell or 20 overs (120 legal balls) completed
    let currentRuns = match.runs;
    let currentWickets = match.wickets;
    let currentLegalBalls = match.legalBalls;
    let currentInnings = match.currentInnings;

    if (currentWickets >= 10 || currentLegalBalls >= 120) {
      currentRuns = 0;
      currentWickets = 0;
      currentLegalBalls = 0;
      currentInnings = currentInnings === 1 ? 2 : 1;
    }

    const updatedRuns = currentRuns + delivery.runs;
    const updatedWickets = currentWickets + (delivery.wicket ? 1 : 0);
    const updatedLegalBalls = currentLegalBalls + (delivery.legal ? 1 : 0);

    const ball = await tx.ball.create({
      data: {
        matchId,
        seq: nextSeq,
        innings: currentInnings,
        runs: delivery.runs,
        wicket: delivery.wicket,
        legal: delivery.legal,
        extraType: delivery.extraType,
        commentaryStatus: 'pending',
      },
    });

    const updatedMatch = await tx.match.update({
      where: { id: matchId },
      data: {
        runs: updatedRuns,
        wickets: updatedWickets,
        legalBalls: updatedLegalBalls,
        currentInnings,
      },
    });

    return { ball, match: updatedMatch };
  });

  const payload = {
    type: 'ball',
    matchId: result.match.id,
    seq: result.ball.seq,
    innings: result.ball.innings,
    runs: result.ball.runs,
    wicket: result.ball.wicket,
    legal: result.ball.legal,
    extraType: result.ball.extraType,
    score: {
      runs: result.match.runs,
      wickets: result.match.wickets,
      legalBalls: result.match.legalBalls,
      overs: formatOvers(result.match.legalBalls),
      crr: calculateCRR(result.match.runs, result.match.legalBalls),
    },
  };

  // Notify WebSocket hub after the transaction is committed
  if (onBallCreatedCallback) {
    onBallCreatedCallback(payload);
  }

  // Score predictions automatically when the 6th legal ball of an over completes
  if (result.ball.legal && result.match.legalBalls > 0 && result.match.legalBalls % 6 === 0) {
    const completedOver = result.match.legalBalls / 6;
    try {
      const summary = await scoreCompletedOver(matchId, result.ball.innings, completedOver);

      if (summary && onBallCreatedCallback) {
        const leaderboard = await getLeaderboard(matchId);
        onBallCreatedCallback({
          type: 'leaderboard',
          matchId,
          completedOver,
          actualRuns: summary.actualRuns,
          leaderboard,
        });
      }
    } catch (err) {
      console.error(`Error scoring over ${completedOver}:`, err.message);
    }
  }

  return payload;
}

export function startSimulator(matchId = 'demo', intervalMs = 3000) {
  if (simulatorInterval) return;

  console.log(`Starting live simulator for "${matchId}" every ${intervalMs}ms`);
  simulatorInterval = setInterval(async () => {
    if (isTickRunning) return;
    isTickRunning = true;
    try {
      await simulateNextBall(matchId);
    } catch (err) {
      console.error('Simulator error:', err.message);
    } finally {
      isTickRunning = false;
    }
  }, intervalMs);
}
