import express from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { formatOvers, calculateCRR } from '../simulator/scoring.js';
import { generateText } from '../services/aiClient.js';

const router = express.Router();

const askSchema = z.object({
  question: z.string().trim().min(3).max(200),
});

// POST /api/matches/:matchId/ask
router.post('/:matchId/ask', async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Please provide a valid question (3-200 chars)' });
  }

  const { matchId } = req.params;
  const q = parsed.data.question.toLowerCase();

  try {
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const overs = formatOvers(match.legalBalls);
    const crr = calculateCRR(match.runs, match.legalBalls);
    let groundedFact = null;

    if (q.includes('wicket')) {
      groundedFact = {
        team: match.battingTeam,
        wickets: match.wickets,
        summary: `${match.battingTeam} have lost ${match.wickets} wicket(s).`,
      };
    } else if (q.includes('run rate') || q.includes('crr')) {
      groundedFact = {
        team: match.battingTeam,
        crr,
        overs,
        summary: `${match.battingTeam}'s current run rate is ${crr} after ${overs} overs.`,
      };
    } else if (q.includes('score') || (q.includes('runs') && !q.includes('last'))) {
      groundedFact = {
        team: match.battingTeam,
        runs: match.runs,
        wickets: match.wickets,
        overs,
        summary: `${match.battingTeam} are ${match.runs}/${match.wickets} in ${overs} overs.`,
      };
    } else if (q.includes('last 5') || q.includes('last five') || q.includes('recent')) {
      const recentBalls = await prisma.ball.findMany({
        where: { matchId },
        orderBy: { seq: 'desc' },
        take: 5,
        select: { seq: true, runs: true, wicket: true, extraType: true },
      });
      const ordered = recentBalls.reverse();
      const summaryList = ordered
        .map((b) => (b.wicket ? 'W' : b.extraType ? `${b.runs}(${b.extraType})` : `${b.runs}`))
        .join(', ');

      groundedFact = {
        last5Balls: ordered,
        summary: `The last ${ordered.length} deliveries were: ${summaryList}.`,
      };
    } else {
      // Refuse unsupported questions instead of letting the AI hallucinate
      return res.status(200).json({
        supported: false,
        answer:
          "I don't have that data for this match. You can ask about the current score, wickets fallen, current run rate, or the last 5 balls.",
      });
    }

    // Let Gemini phrase the verified fact naturally, with a deterministic fallback
    let answer = groundedFact.summary;
    try {
      const systemPrompt =
        'Answer the cricket fan question in 1-2 short sentences using ONLY the provided JSON facts. ' +
        'Never change any number and never add unprovided details.';
      const aiReply = await generateText(
        systemPrompt,
        `Question: ${parsed.data.question}\nVerified Facts: ${JSON.stringify(groundedFact)}`
      );
      if (aiReply) answer = aiReply;
    } catch {
      // Fall back to the exact backend-calculated summary
    }

    return res.status(200).json({
      supported: true,
      answer,
      facts: groundedFact,
    });
  } catch (err) {
    console.error('Ask endpoint error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
