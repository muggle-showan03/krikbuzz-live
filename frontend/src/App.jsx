import { useState } from 'react';
import { useLiveMatch } from './hooks/useLiveMatch';
import { apiFetch } from './services/api';
import AuthModal from './components/AuthModal';

const TABS = [
  { id: 'live', label: 'Ball Feed' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'leaderboard', label: 'Ranks' },
  { id: 'ask', label: 'Ask' },
];

const QUICK_QUESTIONS = [
  'Current run rate?',
  'Wickets fallen?',
  'Last 5 balls?',
  'Current score?',
];

function teamCode(name = '') {
  return name.slice(0, 3).toUpperCase() || 'TBC';
}

function ballBadge(ball) {
  if (ball.wicket) {
    return {
      text: 'W',
      classes: 'bg-[#e5484d] text-white border-[#e5484d]',
      label: 'Wicket',
    };
  }
  if (ball.extraType === 'wide') {
    return {
      text: `${ball.runs}wd`,
      classes: 'bg-[#60a5fa]/15 text-[#93c5fd] border-[#60a5fa]/40',
      label: 'Wide',
    };
  }
  if (ball.extraType === 'no-ball') {
    return {
      text: `${ball.runs}nb`,
      classes: 'bg-[#60a5fa]/15 text-[#93c5fd] border-[#60a5fa]/40',
      label: 'No-ball',
    };
  }
  if (ball.runs === 6) {
    return {
      text: '6',
      classes: 'bg-[#e8b343] text-[#1a1304] border-[#e8b343]',
      label: 'Six',
    };
  }
  if (ball.runs === 4) {
    return {
      text: '4',
      classes: 'bg-[#1ec97f] text-[#05140d] border-[#1ec97f]',
      label: 'Four',
    };
  }
  if (ball.runs === 0) {
    return {
      text: '•',
      classes: 'bg-[#1a221e] text-[#8b9690] border-[#2a342f]',
      label: 'Dot',
    };
  }
  return {
    text: String(ball.runs),
    classes: 'bg-[#181f1c] text-[#f3f5f3] border-[#2f3b35]',
    label: `${ball.runs} run${ball.runs > 1 ? 's' : ''}`,
  };
}

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function TabIcon({ id, className = 'h-4 w-4' }) {
  if (id === 'live') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 12h4l2-6 4 12 2-6h4" />
      </svg>
    );
  }
  if (id === 'predict') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v4l2.5 2.5" />
      </svg>
    );
  }
  if (id === 'chat') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (id === 'leaderboard') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 20h16M7 20V10M12 20V4M17 20v-7" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export default function App() {
  const { match, balls, chat, leaderboard, wsStatus, error } = useLiveMatch('demo');
  const [activeTab, setActiveTab] = useState('live');
  const [showAuth, setShowAuth] = useState(false);
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('krikbuzz_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Prediction state
  const [predStatus, setPredStatus] = useState(null); // { ok, text }
  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatSending, setChatSending] = useState(false);
  // Ask AI state
  const [question, setQuestion] = useState('');
  const [aiResult, setAiResult] = useState(null); // { supported, answer }
  const [aiLoading, setAiLoading] = useState(false);

  const nextOpenOver = match ? Math.floor(match.legalBalls / 6) + 2 : 2;
  const predictionsOpen = nextOpenOver <= 20;
  const latestBall = balls[0] || null;
  const lastSix = balls.slice(0, 6).reverse();

  function logout() {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');
    setUser(null);
  }

  async function submitPrediction(bucket) {
    if (!user) return setShowAuth(true);
    if (!match || !predictionsOpen) return;
    setPredStatus({ ok: true, text: 'Locking prediction...' });
    try {
      await apiFetch('/api/matches/demo/predictions', {
        method: 'POST',
        body: JSON.stringify({ innings: match.currentInnings, over: nextOpenOver, bucket }),
      });
      setPredStatus({ ok: true, text: `Locked "${bucket}" for Over ${nextOpenOver}.` });
    } catch (err) {
      setPredStatus({ ok: false, text: err.message });
    }
  }

  async function sendChat(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    if (!chatInput.trim() || chatSending) return;
    setChatError('');
    setChatSending(true);
    try {
      await apiFetch('/api/matches/demo/chat', {
        method: 'POST',
        body: JSON.stringify({ text: chatInput }),
      });
      setChatInput('');
    } catch (err) {
      setChatError(err.message);
    } finally {
      setChatSending(false);
    }
  }

  async function runAsk(q) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setAiLoading(true);
    setAiResult(null);
    try {
      const data = await apiFetch('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question: trimmed }),
      });
      setAiResult({ supported: data.supported !== false, answer: data.answer });
    } catch (err) {
      setAiResult({ supported: false, answer: err.message });
    } finally {
      setAiLoading(false);
    }
  }

  function askMatch(e) {
    e.preventDefault();
    runAsk(question);
  }

  return (
    <div className="min-h-screen bg-[#0b0e0d] pb-20 text-[#f3f5f3] md:pb-10">
      {/* Broadcast Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#232c28] bg-[#0b0e0d]/95 backdrop-blur">
        <div className="mx-auto flex h-13 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            {/* Minimal cricket seam brand mark */}
            <div className="flex items-center gap-2">
              <svg className="h-5 w-5 text-[#1ec97f]" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
                <path
                  d="M7 6.5C10.5 9.5 10.5 14.5 7 17.5M17 6.5C13.5 9.5 13.5 14.5 17 17.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeDasharray="2 2"
                />
              </svg>
              <span className="font-display text-xl font-extrabold tracking-wider uppercase text-[#f3f5f3]">
                Krikbuzz
              </span>
            </div>

            <span className="hidden h-4 w-px bg-[#232c28] sm:inline-block" />

            <div className="flex items-center gap-1.5 font-mono-num text-[11px] uppercase tracking-wider">
              <span
                className={`h-2 w-2 rounded-full ${
                  wsStatus === 'live'
                    ? 'animate-live-pulse bg-[#1ec97f]'
                    : 'animate-live-pulse bg-[#e8b343]'
                }`}
              />
              <span className={wsStatus === 'live' ? 'text-[#1ec97f]' : 'text-[#e8b343]'}>
                {wsStatus === 'live' ? 'Live' : wsStatus === 'connecting' ? 'Connecting' : 'Reconnecting'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {user ? (
              <>
                <span className="hidden text-xs font-medium text-[#b6c0ba] sm:inline">{user.name}</span>
                <button
                  onClick={logout}
                  className="rounded border border-[#2a342f] bg-[#121715] px-2.5 py-1 text-xs font-medium text-[#b6c0ba] transition hover:border-[#3d4b44] hover:text-white"
                >
                  Sign out
                </button>
              </>
            ) : (
              <button
                onClick={() => setShowAuth(true)}
                className="rounded bg-[#1ec97f] px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-[#05140d] transition hover:bg-[#27d98c]"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Scoreboard Masthead */}
      <section className="border-b border-[#232c28] bg-[#101513]">
        <div className="mx-auto max-w-6xl px-4 py-5">
          {error && (
            <div className="mb-4 rounded border border-[#e5484d]/40 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#f59a9d]">
              Connection error: {error}
            </div>
          )}

          {!match ? (
            <div className="flex items-center gap-3 py-2 text-sm text-[#8b9690]">
              <span className="h-2 w-2 animate-live-pulse rounded-full bg-[#8b9690]" />
              Loading live match centre...
            </div>
          ) : (
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              {/* Primary Score Block */}
              <div>
                <div className="mb-1 flex flex-wrap items-center gap-2 font-mono-num text-[11px] uppercase tracking-[0.12em] text-[#8b9690]">
                  <span>{match.title}</span>
                  <span>·</span>
                  <span>
                    {teamCode(match.battingTeam)} vs {teamCode(match.bowlingTeam)}
                  </span>
                  <span>·</span>
                  <span>Inn {match.currentInnings}</span>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <h1 className="font-display text-5xl font-extrabold leading-none tracking-tight text-white sm:text-6xl">
                    <span className="mr-2.5 text-[#8b9690] font-bold">{teamCode(match.battingTeam)}</span>
                    <span className="font-mono-num tracking-tighter">
                      {match.runs}/{match.wickets}
                    </span>
                  </h1>
                  <span className="font-mono-num text-xl font-medium text-[#b6c0ba]">
                    {match.overs} <span className="text-xs uppercase tracking-wider text-[#5f6a64]">ov</span>
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="uppercase tracking-wider text-[#5f6a64]">CRR</span>
                    <span className="font-mono-num text-sm font-semibold text-[#1ec97f]">{match.crr}</span>
                  </div>
                  <span className="h-3.5 w-px bg-[#232c28]" />
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1 uppercase tracking-wider text-[#5f6a64]">Recent</span>
                    {lastSix.map((b) => {
                      const badge = ballBadge(b);
                      return (
                        <span
                          key={b.seq}
                          title={`Ball #${b.seq}: ${badge.label}`}
                          className={`font-mono-num flex h-6 min-w-6 items-center justify-center rounded border px-1 text-[11px] font-semibold ${badge.classes}`}
                        >
                          {badge.text}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Latest Ball Ticker Callout (Desktop) */}
              {latestBall && (
                <div className="hidden max-w-md border-l border-[#232c28] pl-5 lg:block">
                  <div className="mb-1 flex items-center gap-2 font-mono-num text-[10px] uppercase tracking-[0.14em] text-[#8b9690]">
                    <span>Last Ball #{latestBall.seq}</span>
                    {latestBall.commentaryStatus && latestBall.commentaryStatus !== 'pending' && (
                      <span
                        className={
                          latestBall.commentaryStatus === 'ai' ? 'text-[#1ec97f]' : 'text-[#e8b343]'
                        }
                      >
                        {latestBall.commentaryStatus === 'ai' ? 'AI' : 'Fallback'}
                      </span>
                    )}
                  </div>
                  <p
                    className={`text-sm leading-snug ${
                      latestBall.commentary ? 'text-[#d8dfdb]' : 'italic text-[#6f7b75]'
                    }`}
                  >
                    {latestBall.commentary || 'From the comm box...'}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Main Workspace */}
      <main className="mx-auto max-w-6xl px-4 pt-5">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          {/* LEFT COLUMN: Ball-by-Ball Timeline + Fan Chat */}
          <div className="space-y-5 md:col-span-7">
            {/* Ball-by-Ball Commentary */}
            <section
              className={`rounded-lg border border-[#232c28] bg-[#121715] ${
                activeTab !== 'live' ? 'hidden md:block' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[#232c28] px-4 py-3">
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#d8dfdb]">
                  Ball-by-Ball
                </h2>
                <span className="font-mono-num text-[11px] text-[#5f6a64]">
                  {balls.length > 0 ? `Latest #${balls[0].seq}` : 'Standing by'}
                </span>
              </div>

              <div className="thin-scroll max-h-[30rem] divide-y divide-[#1c2420] overflow-y-auto">
                {balls.length === 0 && (
                  <p className="px-4 py-8 text-center text-xs text-[#5f6a64]">
                    Waiting for the next delivery...
                  </p>
                )}
                {balls.map((b, idx) => {
                  const badge = ballBadge(b);
                  return (
                    <div
                      key={b.seq}
                      className={`flex gap-3.5 px-4 py-3 transition hover:bg-[#171e1b] ${
                        idx === 0 ? 'animate-ball-in bg-[#151c19]' : ''
                      }`}
                    >
                      <div className="flex flex-col items-center pt-0.5">
                        <span
                          className={`font-mono-num flex h-7 min-w-7 items-center justify-center rounded border px-1 text-xs font-bold ${badge.classes}`}
                        >
                          {badge.text}
                        </span>
                        <span className="font-mono-num mt-1 text-[10px] text-[#5f6a64]">#{b.seq}</span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="mb-0.5 flex items-center gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8b9690]">
                            {badge.label}
                          </span>
                          {b.commentaryStatus && b.commentaryStatus !== 'pending' && (
                            <span
                              className={`font-mono-num rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                                b.commentaryStatus === 'ai'
                                  ? 'border-[#1ec97f]/30 bg-[#1ec97f]/10 text-[#1ec97f]'
                                  : 'border-[#e8b343]/30 bg-[#e8b343]/10 text-[#e8b343]'
                              }`}
                            >
                              {b.commentaryStatus}
                            </span>
                          )}
                        </div>
                        <p
                          className={`text-[13px] leading-relaxed ${
                            b.commentary ? 'text-[#e3e7e5]' : 'italic text-[#6f7b75]'
                          }`}
                        >
                          {b.commentary || 'From the comm box...'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Fan Chat */}
            <section
              className={`rounded-lg border border-[#232c28] bg-[#121715] ${
                activeTab !== 'chat' ? 'hidden md:block' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[#232c28] px-4 py-3">
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#d8dfdb]">
                  Fan Chat
                </h2>
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#5f6a64]">
                  Moderated · 5 / 10s
                </span>
              </div>

              <div className="thin-scroll max-h-64 space-y-2 overflow-y-auto px-4 py-3">
                {chat.length === 0 && (
                  <p className="py-4 text-center text-xs text-[#5f6a64]">
                    No messages yet. Start the thread.
                  </p>
                )}
                {chat.map((m) => (
                  <div key={m.id} className="flex items-baseline gap-2 text-[13px] leading-snug">
                    <span className="font-mono-num shrink-0 text-[10px] text-[#5f6a64]">
                      {formatTime(m.createdAt)}
                    </span>
                    <p className="min-w-0 break-words">
                      <span className="mr-1.5 font-semibold text-[#1ec97f]">{m.name}</span>
                      <span className="text-[#dce1de]">{m.text}</span>
                    </p>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#232c28] p-3">
                {chatError && (
                  <p className="mb-2 rounded border border-[#e5484d]/35 bg-[#e5484d]/10 px-2.5 py-1.5 text-xs text-[#f59a9d]">
                    {chatError}
                  </p>
                )}
                <form onSubmit={sendChat} className="flex gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={user ? 'Write a message...' : 'Sign in to post in chat'}
                    className="flex-1 rounded border border-[#2a342f] bg-[#0b0e0d] px-3 py-2 text-xs text-[#f3f5f3] placeholder-[#5f6a64] outline-none transition focus:border-[#1ec97f]"
                  />
                  <button
                    type="submit"
                    disabled={chatSending}
                    className="rounded bg-[#1ec97f] px-4 py-2 text-xs font-bold uppercase tracking-wide text-[#05140d] transition hover:bg-[#27d98c] disabled:opacity-50"
                  >
                    {chatSending ? '...' : 'Send'}
                  </button>
                </form>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Predictor + Leaderboard + Match Desk (Ask AI) */}
          <div className="space-y-5 md:col-span-5">
            {/* Over Predictor */}
            <section
              className={`rounded-lg border border-[#232c28] bg-[#121715] p-4 ${
                activeTab !== 'predict' ? 'hidden md:block' : ''
              }`}
            >
              <div className="mb-3 flex items-baseline justify-between">
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#d8dfdb]">
                  {predictionsOpen ? `Predict Over ${nextOpenOver}` : 'Innings Closing'}
                </h2>
                <span className="font-mono-num text-[10px] text-[#5f6a64]">10 / 3 PTS</span>
              </div>
              <p className="mb-3 text-xs text-[#8b9690]">
                Call the total runs in Over {nextOpenOver}. Locks on the first legal ball.
              </p>

              <div className="grid grid-cols-3 gap-2">
                {[
                  { bucket: '0-5', hint: 'Quiet' },
                  { bucket: '6-10', hint: 'Steady' },
                  { bucket: '11+', hint: 'Big over' },
                ].map(({ bucket, hint }) => (
                  <button
                    key={bucket}
                    disabled={!predictionsOpen}
                    onClick={() => submitPrediction(bucket)}
                    className="group rounded border border-[#2b3631] bg-[#0b0e0d] px-2 py-2.5 text-center transition hover:border-[#1ec97f] hover:bg-[#1ec97f]/10 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <span className="font-mono-num block text-sm font-bold text-[#f3f5f3] group-hover:text-[#1ec97f]">
                      {bucket}
                    </span>
                    <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-[#5f6a64]">
                      {hint}
                    </span>
                  </button>
                ))}
              </div>

              {predStatus && (
                <p
                  className={`mt-3 border-l-2 pl-2.5 text-xs ${
                    predStatus.ok
                      ? 'border-[#1ec97f] text-[#a7ecd0]'
                      : 'border-[#e5484d] text-[#f59a9d]'
                  }`}
                >
                  {predStatus.text}
                </p>
              )}
            </section>

            {/* Leaderboard */}
            <section
              className={`rounded-lg border border-[#232c28] bg-[#121715] ${
                activeTab !== 'leaderboard' ? 'hidden md:block' : ''
              }`}
            >
              <div className="flex items-center justify-between border-b border-[#232c28] px-4 py-3">
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#d8dfdb]">
                  Standings
                </h2>
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#5f6a64]">
                  Live Points
                </span>
              </div>

              {leaderboard.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-[#5f6a64]">
                  No scored predictions yet.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1c2420] font-mono-num text-[10px] uppercase tracking-wider text-[#5f6a64]">
                      <th className="w-10 px-4 py-2 font-medium">#</th>
                      <th className="px-2 py-2 font-medium">Fan</th>
                      <th className="px-4 py-2 text-right font-medium">Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1c2420]">
                    {leaderboard.map((row) => (
                      <tr key={row.userId} className="hover:bg-[#171e1b]">
                        <td
                          className={`font-mono-num px-4 py-2.5 font-semibold ${
                            row.rank === 1 ? 'text-[#e8b343]' : 'text-[#8b9690]'
                          }`}
                        >
                          {row.rank}
                        </td>
                        <td className="px-2 py-2.5 font-medium text-[#e3e7e5]">{row.name}</td>
                        <td className="font-mono-num px-4 py-2.5 text-right font-semibold text-[#1ec97f]">
                          {row.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* Ask the Match (Grounded AI Desk) */}
            <section
              className={`rounded-lg border border-[#232c28] bg-[#121715] p-4 ${
                activeTab !== 'ask' ? 'hidden md:block' : ''
              }`}
            >
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#d8dfdb]">
                  Match Desk
                </h2>
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[#5f6a64]">
                  DB-Grounded
                </span>
              </div>
              <p className="mb-3 text-xs text-[#8b9690]">
                Ask about score, wickets, run rate, or the last 5 balls.
              </p>

              <div className="mb-3 flex flex-wrap gap-1.5">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={aiLoading}
                    onClick={() => runAsk(q)}
                    className="rounded border border-[#2a342f] bg-[#181f1c] px-2 py-1 text-[11px] text-[#b6c0ba] transition hover:border-[#1ec97f]/60 hover:text-[#f3f5f3] disabled:opacity-40"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <form onSubmit={askMatch} className="flex gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about this match..."
                  className="flex-1 rounded border border-[#2a342f] bg-[#0b0e0d] px-3 py-2 text-xs text-[#f3f5f3] placeholder-[#5f6a64] outline-none transition focus:border-[#1ec97f]"
                />
                <button
                  type="submit"
                  disabled={aiLoading}
                  className="rounded border border-[#313d37] bg-[#1b2420] px-3.5 py-2 text-xs font-semibold text-[#f3f5f3] transition hover:border-[#1ec97f] hover:text-[#1ec97f] disabled:opacity-40"
                >
                  {aiLoading ? '...' : 'Ask'}
                </button>
              </form>

              {aiResult && (
                <div
                  className={`mt-3 rounded border px-3 py-2.5 text-xs leading-relaxed ${
                    aiResult.supported
                      ? 'border-[#232c28] bg-[#0b0e0d] text-[#dce1de]'
                      : 'border-[#e8b343]/30 bg-[#e8b343]/5 text-[#e8d5a8]'
                  }`}
                >
                  {aiResult.answer}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[#232c28] bg-[#0b0e0d]/95 backdrop-blur md:hidden">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-semibold uppercase tracking-wider transition ${
                active ? 'border-t-2 border-[#1ec97f] text-[#1ec97f]' : 'border-t-2 border-transparent text-[#6f7b75]'
              }`}
            >
              <TabIcon id={tab.id} className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {showAuth && (
        <AuthModal
          onSuccess={(u) => {
            setUser(u);
            setShowAuth(false);
          }}
          onClose={() => setShowAuth(false)}
        />
      )}
    </div>
  );
}
