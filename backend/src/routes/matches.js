import express from 'express';
import { prisma } from '../db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { formatOvers, calculateCRR } from '../simulator/scoring.js';
import { simulateNextBall } from '../simulator/matchSimulator.js';

const router = express.Router();

// GET /api/matches
router.get('/', async (req, res) => {
  try {
    const matches = await prisma.match.findMany();
    const formatted = matches.map((m) => ({
      ...m,
      overs: formatOvers(m.legalBalls),
      crr: calculateCRR(m.runs, m.legalBalls),
    }));
    res.json({ matches: formatted });
  } catch (err) {
    console.error('Fetch matches error:', err);
    res.status(500).json({ error: 'Failed to load matches' });
  }
});

// GET /api/matches/:matchId/balls?since=10
router.get('/:matchId/balls', async (req, res) => {
  const { matchId } = req.params;
  const since = Number.parseInt(req.query.since ?? '0', 10);
  const safeSince = Number.isNaN(since) || since < 0 ? 0 : since;

  try {
    const balls = await prisma.ball.findMany({
      where: {
        matchId,
        seq: { gt: safeSince },
      },
      orderBy: { seq: 'asc' },
    });

    res.json({ matchId, since: safeSince, balls });
  } catch (err) {
    console.error('Fetch balls error:', err);
    res.status(500).json({ error: 'Failed to load balls' });
  }
});

// POST /api/matches/:matchId/simulate (Admin only)
router.post('/:matchId/simulate', requireAuth, requireAdmin, async (req, res) => {
  try {
    const payload = await simulateNextBall(req.params.matchId);
    res.status(201).json(payload);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;
