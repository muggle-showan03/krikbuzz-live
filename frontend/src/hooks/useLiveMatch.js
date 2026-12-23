import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../services/api';

const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:5000';

export function useLiveMatch(matchId = 'demo') {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting'); // connecting | live | reconnecting
  const [error, setError] = useState(null);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set());

  useEffect(() => {
    let ws = null;
    let reconnectTimer = null;
    let isMounted = true;

    lastSeqRef.current = 0;
    seenSeqsRef.current = new Set();

    async function loadInitialState() {
      try {
        const [matchRes, ballsRes, chatRes, lbRes] = await Promise.all([
          apiFetch('/api/matches'),
          apiFetch(`/api/matches/${matchId}/balls?since=0`),
          apiFetch(`/api/matches/${matchId}/chat`),
          apiFetch(`/api/matches/${matchId}/leaderboard`),
        ]);

        if (!isMounted) return;

        const currentMatch = matchRes.matches.find((m) => m.id === matchId);
        setMatch(currentMatch || null);

        const initialBalls = ballsRes.balls || [];
        initialBalls.forEach((b) => {
          seenSeqsRef.current.add(b.seq);
          if (b.seq > lastSeqRef.current) lastSeqRef.current = b.seq;
        });

        setBalls(initialBalls.slice(-30).reverse());
        setChat(chatRes.messages || []);
        setLeaderboard(lbRes.leaderboard || []);
        setError(null);
        connectWebSocket();
      } catch (err) {
        if (isMounted) setError(err.message);
      }
    }

    function connectWebSocket() {
      if (!isMounted) return;
      const url = `${WS_URL}/ws?matchId=${matchId}&since=${lastSeqRef.current}`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (isMounted) setWsStatus('live');
      };

      ws.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          // Idempotency: ignore any sequence number already processed
          if (seenSeqsRef.current.has(msg.seq)) return;
          seenSeqsRef.current.add(msg.seq);
          if (msg.seq > lastSeqRef.current) lastSeqRef.current = msg.seq;

          setMatch((prev) => (prev ? { ...prev, ...msg.score, currentInnings: msg.innings } : prev));
          setBalls((prev) => [msg, ...prev].slice(0, 30));
        } else if (msg.type === 'commentary') {
          setBalls((prev) =>
            prev.map((b) =>
              b.seq === msg.seq
                ? { ...b, commentary: msg.commentary, commentaryStatus: msg.commentaryStatus }
                : b
            )
          );
        } else if (msg.type === 'chat') {
          setChat((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev, msg.message].slice(-50);
          });
        } else if (msg.type === 'leaderboard') {
          setLeaderboard(msg.leaderboard || []);
        }
      };

      ws.onerror = () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      };

      ws.onclose = () => {
        if (!isMounted) return;
        setWsStatus('reconnecting');
        reconnectTimer = setTimeout(connectWebSocket, 2000);
      };
    }

    loadInitialState();

    return () => {
      isMounted = false;
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { match, balls, chat, leaderboard, wsStatus, error };
}
