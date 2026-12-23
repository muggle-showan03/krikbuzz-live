import http from 'http';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { prisma } from './db.js';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';
import predictionRoutes from './routes/predictions.js';
import chatRoutes from './routes/chat.js';
import askRoutes from './routes/ask.js';
import { startSimulator, setBallBroadcastHandler } from './simulator/matchSimulator.js';
import { startCommentaryWorker } from './services/commentaryWorker.js';
import { setupWebSocket, broadcastToMatch } from './websocket/hub.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/matches', predictionRoutes);
app.use('/api/matches', chatRoutes);
app.use('/api/matches', askRoutes);

app.get('/', (req, res) => {
    res.send('API is running');
});

app.get('/api/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.status(200).json({
            status: 'ok',
            database: 'connected',
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        res.status(500).json({ status: 'error', database: 'disconnected' });
    }
});

// Create a shared HTTP server for Express + WebSocket
const server = http.createServer(app);
setupWebSocket(server);

// Connect simulator commits to WebSocket broadcasts
setBallBroadcastHandler((ballPayload) => {
    broadcastToMatch(ballPayload.matchId, ballPayload);
});

server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`WebSocket ready at ws://localhost:${PORT}/ws?matchId=demo`);
    startSimulator('demo', 3000);
    startCommentaryWorker(2000);
});
