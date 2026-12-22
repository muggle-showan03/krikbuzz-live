import { WebSocketServer, WebSocket } from 'ws';
import { prisma } from '../db.js';
import { formatOvers, calculateCRR } from '../simulator/scoring.js';

// Tracks all connected clients with their replay/buffer state
const clients = new Set();

export function broadcastToMatch(matchId, payload) {
  const serialized = JSON.stringify(payload);

  for (const client of clients) {
    if (client.matchId !== matchId) continue;
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    if (client.state === 'buffering') {
      client.buffer.push(payload);
      continue;
    }

    // Prevent sending duplicate or out-of-order balls
    if (payload.type === 'ball') {
      if (payload.seq <= client.lastSentSeq) continue;
      client.lastSentSeq = payload.seq;
    }

    client.ws.send(serialized);
  }
}

export function setupWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const parsedSince = sinceParam !== null ? Number.parseInt(sinceParam, 10) : NaN;
    const hasSince = !Number.isNaN(parsedSince);
    const since = hasSince ? Math.max(0, parsedSince) : null;

    // 1. Register immediately in buffering state so no live ball is missed during DB replay
    const client = {
      ws,
      matchId,
      state: 'buffering',
      buffer: [],
      lastSentSeq: since ?? 0,
    };
    clients.add(client);

    ws.on('close', () => {
      clients.delete(client);
    });

    ws.on('error', () => {
      clients.delete(client);
    });

    try {
      // 2. If the client sent ?since=N, replay missed balls from PostgreSQL in order
      if (hasSince) {
        const [match, missedBalls] = await Promise.all([
          prisma.match.findUnique({ where: { id: matchId } }),
          prisma.ball.findMany({
            where: { matchId, seq: { gt: since } },
            orderBy: { seq: 'asc' },
          }),
        ]);

        if (match && ws.readyState === WebSocket.OPEN) {
          for (const ball of missedBalls) {
            const replayPayload = {
              type: 'ball',
              replayed: true,
              matchId: ball.matchId,
              seq: ball.seq,
              innings: ball.innings,
              runs: ball.runs,
              wicket: ball.wicket,
              legal: ball.legal,
              extraType: ball.extraType,
              commentary: ball.commentary,
              score: {
                runs: match.runs,
                wickets: match.wickets,
                legalBalls: match.legalBalls,
                overs: formatOvers(match.legalBalls),
                crr: calculateCRR(match.runs, match.legalBalls),
              },
            };

            ws.send(JSON.stringify(replayPayload));
            client.lastSentSeq = ball.seq;
          }
        }
      }

      // 3. Flush any live events that arrived while PostgreSQL was replaying
      for (const buffered of client.buffer) {
        if (ws.readyState !== WebSocket.OPEN) break;

        if (buffered.type === 'ball') {
          if (buffered.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = buffered.seq;
        }

        ws.send(JSON.stringify(buffered));
      }

      // 4. Switch to normal live broadcasting
      client.buffer = [];
      client.state = 'live';
    } catch (err) {
      console.error('WebSocket replay error:', err.message);
      clients.delete(client);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(1011, 'Replay failed');
      }
    }
  });

  return wss;
}
