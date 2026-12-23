import express from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { chatRateLimit } from '../middleware/rateLimit.js';
import { moderateMessage } from '../services/moderation.js';
import { broadcastToMatch } from '../websocket/hub.js';

const router = express.Router();

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(300, 'Message too long'),
});

// GET /api/matches/:matchId/chat — load recent messages when a fan opens the page
router.get('/:matchId/chat', async (req, res) => {
  const { matchId } = req.params;

  try {
    const messages = await prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { user: { select: { name: true } } },
    });

    res.json({
      matchId,
      messages: messages.reverse().map((m) => ({
        id: m.id,
        name: m.user.name,
        text: m.text,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    console.error('Fetch chat error:', err);
    res.status(500).json({ error: 'Failed to load chat messages' });
  }
});

// POST /api/matches/:matchId/chat — send a moderated, rate-limited message
router.post('/:matchId/chat', requireAuth, chatRateLimit(5, 10_000), async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid message', details: parsed.error.flatten() });
  }

  const { matchId } = req.params;
  const { text } = parsed.data;

  // Run moderation before saving or broadcasting
  let moderation;
  try {
    moderation = await moderateMessage(text);
  } catch (err) {
    console.error('Moderation error:', err.message);
    // Fail-closed: never broadcast unmoderated messages on unexpected moderation errors
    return res.status(503).json({ error: 'Moderation service unavailable. Please try again.' });
  }

  if (!moderation.allowed) {
    return res.status(422).json({
      error: 'Message rejected by moderation',
      reason: moderation.reason,
    });
  }

  try {
    const saved = await prisma.chatMessage.create({
      data: {
        userId: req.user.userId,
        matchId,
        text,
      },
      include: { user: { select: { name: true } } },
    });

    const message = {
      id: saved.id,
      name: saved.user.name,
      text: saved.text,
      createdAt: saved.createdAt,
    };

    // Push instantly to all connected fans in this match
    broadcastToMatch(matchId, { type: 'chat', message });

    return res.status(201).json({ message });
  } catch (err) {
    if (err.code === 'P2003') {
      return res.status(404).json({ error: 'Match not found' });
    }
    console.error('Create chat error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
