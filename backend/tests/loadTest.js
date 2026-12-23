import WebSocket from 'ws';

const WS_URL = process.env.WS_URL || 'ws://localhost:5000';
const TOTAL_CLIENTS = 50;
const RECONNECT_COUNT = 10;

const clients = [];
const ballArrivalTimes = new Map(); // seq -> [timestamps]

function createClient(id, since = null, priorSeqs = []) {
  return new Promise((resolve, reject) => {
    const query = since !== null ? `matchId=demo&since=${since}` : 'matchId=demo';
    const ws = new WebSocket(`${WS_URL}/ws?${query}`);

    const state = {
      id,
      ws,
      receivedSeqs: [...priorSeqs],
      outOfOrder: 0,
      duplicates: 0,
      lastSeq: since ?? 0,
    };

    ws.on('open', () => resolve(state));
    ws.on('error', reject);

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type !== 'ball') return;

      const now = Date.now();
      if (!msg.replayed) {
        if (!ballArrivalTimes.has(msg.seq)) ballArrivalTimes.set(msg.seq, []);
        ballArrivalTimes.get(msg.seq).push(now);
      }

      if (msg.seq === state.lastSeq || state.receivedSeqs.includes(msg.seq)) {
        state.duplicates += 1;
        return;
      }
      if (msg.seq < state.lastSeq) {
        state.outOfOrder += 1;
      }

      state.lastSeq = msg.seq;
      state.receivedSeqs.push(msg.seq);
    });
  });
}

async function runLoadTest() {
  console.log(`Connecting ${TOTAL_CLIENTS} WebSocket clients to ${WS_URL}...`);
  for (let i = 0; i < TOTAL_CLIENTS; i++) {
    clients.push(await createClient(i));
  }
  console.log(`All ${clients.length} clients connected. Listening for 12 seconds...`);

  await new Promise((r) => setTimeout(r, 12_000));

  // Disconnect 10 clients to simulate network drop
  console.log(`Disconnecting ${RECONNECT_COUNT} clients for 7 seconds to test replay...`);
  const dropped = clients.slice(0, RECONNECT_COUNT);
  const droppedLastSeqs = dropped.map((c) => c.lastSeq);
  const droppedHistories = dropped.map((c) => c.receivedSeqs);
  dropped.forEach((c) => c.ws.close());

  await new Promise((r) => setTimeout(r, 7_000));

  // Reconnect those 10 clients using their last received seq
  console.log('Reconnecting dropped clients with ?since=<lastSeq>...');
  for (let i = 0; i < RECONNECT_COUNT; i++) {
    clients[i] = await createClient(i, droppedLastSeqs[i], droppedHistories[i]);
  }

  await new Promise((r) => setTimeout(r, 6_000));

  // Close all connections and compute real measured metrics
  clients.forEach((c) => c.ws.close());

  const totalOutOfOrder = clients.reduce((sum, c) => sum + c.outOfOrder, 0);
  const totalDuplicates = clients.reduce((sum, c) => sum + c.duplicates, 0);

  // Check if any client has a gap in its sequence numbers
  let missingBalls = 0;
  for (const c of clients) {
    for (let i = 1; i < c.receivedSeqs.length; i++) {
      const gap = c.receivedSeqs[i] - c.receivedSeqs[i - 1] - 1;
      if (gap > 0) missingBalls += gap;
    }
  }

  // Broadcast spread latency (max - min arrival time across all 50 clients for each live ball)
  let maxSpreadMs = 0;
  let fullLiveBalls = 0;
  for (const times of ballArrivalTimes.values()) {
    if (times.length >= TOTAL_CLIENTS) {
      fullLiveBalls += 1;
      const spread = Math.max(...times) - Math.min(...times);
      if (spread > maxSpreadMs) maxSpreadMs = spread;
    }
  }

  const avgBallsReceived = (
    clients.reduce((sum, c) => sum + c.receivedSeqs.length, 0) / clients.length
  ).toFixed(1);

  console.log('\n=== 50-Client WebSocket Load Test Results ===');
  console.log(`Connected clients:      ${TOTAL_CLIENTS}`);
  console.log(`Full 50-client balls:   ${fullLiveBalls}`);
  console.log(`Avg balls / client:     ${avgBallsReceived}`);
  console.log(`Max broadcast latency:  ${maxSpreadMs} ms (target: < 1000 ms)`);
  console.log(`Missing balls:          ${missingBalls} (target: 0)`);
  console.log(`Out-of-order balls:     ${totalOutOfOrder} (target: 0)`);
  console.log(`Duplicate balls:        ${totalDuplicates} (target: 0)`);
}

runLoadTest().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
