import { prisma } from '../db.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

// Maps actual runs in an over to its bucket
export function getActualBucket(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

// 10 pts for exact bucket, 3 pts for adjacent bucket, 0 otherwise
export function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = getActualBucket(actualRuns);
  const diff = Math.abs(BUCKETS.indexOf(predictedBucket) - BUCKETS.indexOf(actualBucket));

  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

// Sums all runs (including wides/no-balls) bowled during a specific completed over
// Uses the contiguous tail of the target innings so repeated demo rollovers (1 -> 2 -> 1)
// never mix runs from an earlier innings cycle.
async function getRunsInOver(matchId, innings, targetOver) {
  const recentBalls = await prisma.ball.findMany({
    where: { matchId },
    orderBy: { seq: 'desc' },
    take: 250,
    select: { runs: true, legal: true, innings: true },
  });

  const currentInningsBalls = [];
  for (const ball of recentBalls) {
    if (ball.innings !== innings) {
      if (currentInningsBalls.length === 0) continue;
      break;
    }
    currentInningsBalls.push(ball);
  }
  currentInningsBalls.reverse();

  let legalCount = 0;
  let overRuns = 0;

  for (const ball of currentInningsBalls) {
    // Current over is 1-indexed based on legal balls bowled before this delivery
    const currentOver = Math.floor(legalCount / 6) + 1;
    if (currentOver === targetOver) {
      overRuns += ball.runs;
    }
    if (ball.legal) {
      legalCount += 1;
    }
    if (currentOver > targetOver) break;
  }

  return overRuns;
}

// Scores all unscored predictions for a completed over
export async function scoreCompletedOver(matchId, innings, completedOver) {
  const pending = await prisma.prediction.findMany({
    where: { matchId, innings, over: completedOver, scored: false },
  });

  if (pending.length === 0) return null;

  const actualRuns = await getRunsInOver(matchId, innings, completedOver);

  await prisma.$transaction(
    pending.map((pred) =>
      prisma.prediction.update({
        where: { id: pred.id },
        data: {
          pointsAwarded: calculatePredictionPoints(pred.bucket, actualRuns),
          scored: true,
        },
      })
    )
  );

  return { completedOver, actualRuns, scoredCount: pending.length };
}

// Aggregates total awarded points per user for a match
export async function getLeaderboard(matchId) {
  const grouped = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { matchId, scored: true },
    _sum: { pointsAwarded: true },
    orderBy: { _sum: { pointsAwarded: 'desc' } },
    take: 20,
  });

  if (grouped.length === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: grouped.map((g) => g.userId) } },
    select: { id: true, name: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u.name]));

  return grouped.map((row, index) => ({
    rank: index + 1,
    userId: row.userId,
    name: userMap.get(row.userId) || 'Unknown Fan',
    points: row._sum.pointsAwarded ?? 0,
  }));
}
