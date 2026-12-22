import express from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { BUCKETS, getLeaderboard } from '../services/predictions.js';

const router = express.Router();

const predictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: z.enum(BUCKETS),
});

// POST /api/matches/:matchId/predictions
router.post('/:matchId/predictions', requireAuth, async (req, res) => {
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid prediction input', details: parsed.error.flatten() });
  }

  const { matchId } = req.params;
  const { innings, over, bucket } = parsed.data;

  try {
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    // Lock check: reject past innings or any over that has already started
    if (innings < match.currentInnings) {
      return res.status(400).json({ error: 'Predictions are closed for past innings' });
    }
    if (innings === match.currentInnings && match.legalBalls > (over - 1) * 6) {
      return res.status(400).json({ error: `Over ${over} has already started; predictions are locked` });
    }

    const prediction = await prisma.prediction.create({
      data: {
        userId: req.user.userId,
        matchId,
        innings,
        over,
        bucket,
      },
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    // Prisma P2002 = unique constraint violation (userId + matchId + innings + over)
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'You already submitted a prediction for this over' });
    }
    console.error('Prediction error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/matches/:matchId/leaderboard
router.get('/:matchId/leaderboard', async (req, res) => {
  try {
    const leaderboard = await getLeaderboard(req.params.matchId);
    res.json({ matchId: req.params.matchId, leaderboard });
  } catch (err) {
    console.error('Leaderboard error:', err);
    res.status(500).json({ error: 'Failed to load leaderboard' });
  }
});

export default router;
