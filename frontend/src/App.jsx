import { useState } from 'react';
import { useLiveMatch } from './hooks/useLiveMatch';
import { apiFetch } from './services/api';
import AuthModal from './components/AuthModal';

const TABS = [
  { id: 'live', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'chat', label: 'Chat' },
  { id: 'leaderboard', label: 'Ranks' },
  { id: 'ask', label: 'Ask AI' },
];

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
  const [predStatus, setPredStatus] = useState('');
  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  // Ask AI state
  const [question, setQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const nextOpenOver = match ? Math.floor(match.legalBalls / 6) + 2 : 2;
  const predictionsOpen = nextOpenOver <= 20;

  function logout() {
    localStorage.removeItem('krikbuzz_token');
    localStorage.removeItem('krikbuzz_user');
    setUser(null);
  }

  async function submitPrediction(bucket) {
    if (!user) return setShowAuth(true);
    if (!match || !predictionsOpen) return;
    setPredStatus('Submitting...');
    try {
      await apiFetch('/api/matches/demo/predictions', {
        method: 'POST',
        body: JSON.stringify({ innings: match.currentInnings, over: nextOpenOver, bucket }),
      });
      setPredStatus(`Locked in "${bucket}" for Over ${nextOpenOver}!`);
    } catch (err) {
      setPredStatus(err.message);
    }
  }

  async function sendChat(e) {
    e.preventDefault();
    if (!user) return setShowAuth(true);
    if (!chatInput.trim()) return;
    setChatError('');
    try {
      await apiFetch('/api/matches/demo/chat', {
        method: 'POST',
        body: JSON.stringify({ text: chatInput }),
      });
      setChatInput('');
    } catch (err) {
      setChatError(err.message);
    }
  }

  async function askMatch(e) {
    e.preventDefault();
    if (!question.trim()) return;
    setAiLoading(true);
    setAiAnswer('');
    try {
      const data = await apiFetch('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      setAiAnswer(data.answer);
    } catch (err) {
      setAiAnswer(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  const lastSix = balls.slice(0, 6).reverse();

  return (
    <div className="min-h-screen bg-slate-950 pb-20 text-slate-100 md:pb-8">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold tracking-tight">🏏 Krikbuzz Live</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                wsStatus === 'live' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {wsStatus === 'live' ? '● LIVE' : '◌ Reconnecting...'}
            </span>
          </div>
          {user ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="hidden text-slate-300 sm:inline">{user.name}</span>
              <button onClick={logout} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700">
                Logout
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowAuth(true)}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Login / Sign Up
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 p-4">
        {error && (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
            Could not connect to backend: {error}
          </div>
        )}

        {/* Hero Scoreboard */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          {!match ? (
            <p className="text-sm text-slate-400">Loading live match...</p>
          ) : (
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">{match.title}</p>
                <div className="mt-1 flex items-baseline gap-3">
                  <h1 className="text-3xl font-extrabold">
                    {match.battingTeam} {match.runs}/{match.wickets}
                  </h1>
                  <span className="text-lg text-slate-300">({match.overs} ov)</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  CRR: <span className="font-semibold text-emerald-400">{match.crr}</span> · Innings{' '}
                  {match.currentInnings}
                </p>
              </div>

              {/* Last 6 Deliveries */}
              <div className="flex items-center gap-2">
                <span className="mr-1 text-xs text-slate-400">Last 6:</span>
                {lastSix.map((b) => (
                  <span
                    key={b.seq}
                    className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                      b.wicket
                        ? 'bg-red-500 text-white'
                        : b.runs >= 4
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-200'
                    }`}
                  >
                    {b.wicket ? 'W' : b.extraType ? `${b.runs}e` : b.runs}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Responsive Grid (Tabs on mobile, 3-column layout on desktop) */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Ball-by-Ball Commentary */}
          <section
            className={`rounded-2xl border border-slate-800 bg-slate-900 p-4 md:col-span-2 ${
              activeTab !== 'live' ? 'hidden md:block' : ''
            }`}
          >
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-400">Ball-by-Ball</h2>
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {balls.length === 0 && <p className="text-sm text-slate-500">Waiting for next delivery...</p>}
              {balls.map((b) => (
                <div key={b.seq} className="rounded-xl bg-slate-800/60 p-3 text-sm">
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
                    <div className="flex items-center gap-2">
                      <span>Ball #{b.seq}</span>
                      {b.commentaryStatus && b.commentaryStatus !== 'pending' && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            b.commentaryStatus === 'ai'
                              ? 'bg-indigo-500/20 text-indigo-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {b.commentaryStatus}
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-emerald-400">
                      {b.wicket
                        ? 'WICKET'
                        : b.extraType
                        ? `${b.extraType.toUpperCase()} (+${b.runs})`
                        : `${b.runs} run(s)`}
                    </span>
                  </div>
                  <p className={b.commentary ? 'text-slate-200' : 'italic text-slate-400'}>
                    {b.commentary || 'From the comm box...'}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Right Column: Predictions + Leaderboard */}
          <div className="space-y-4">
            {/* Predictions */}
            <section
              className={`rounded-2xl border border-slate-800 bg-slate-900 p-4 ${
                activeTab !== 'predict' ? 'hidden md:block' : ''
              }`}
            >
              <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-400">
                {predictionsOpen ? `Predict Over ${nextOpenOver}` : 'Waiting for Next Innings'}
              </h2>
              <p className="mb-3 text-xs text-slate-400">Exact bucket: 10 pts · Adjacent: 3 pts</p>
              <div className="grid grid-cols-3 gap-2">
                {['0-5', '6-10', '11+'].map((bucket) => (
                  <button
                    key={bucket}
                    disabled={!predictionsOpen}
                    onClick={() => submitPrediction(bucket)}
                    className="rounded-xl bg-slate-800 py-2.5 text-sm font-semibold transition hover:bg-emerald-500 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {bucket}
                  </button>
                ))}
              </div>
              {predStatus && <p className="mt-2 text-xs text-emerald-300">{predStatus}</p>}
            </section>

            {/* Leaderboard */}
            <section
              className={`rounded-2xl border border-slate-800 bg-slate-900 p-4 ${
                activeTab !== 'leaderboard' ? 'hidden md:block' : ''
              }`}
            >
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-400">🏆 Leaderboard</h2>
              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-500">No scored predictions yet. Predict an over to climb the board!</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {leaderboard.map((row) => (
                    <li key={row.userId} className="flex justify-between rounded-lg bg-slate-800/60 px-3 py-2">
                      <span>
                        {row.rank}. {row.name}
                      </span>
                      <span className="font-bold text-emerald-400">{row.points} pts</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Fan Chat */}
          <section
            className={`rounded-2xl border border-slate-800 bg-slate-900 p-4 md:col-span-2 ${
              activeTab !== 'chat' ? 'hidden md:block' : ''
            }`}
          >
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-400">Fan Chat</h2>
            <div className="mb-3 max-h-60 space-y-2 overflow-y-auto pr-1">
              {chat.length === 0 && <p className="text-xs text-slate-500">No messages yet. Say hello!</p>}
              {chat.map((m) => (
                <div key={m.id} className="text-sm">
                  <span className="font-semibold text-emerald-400">{m.name}: </span>
                  <span className="text-slate-200">{m.text}</span>
                </div>
              ))}
            </div>
            {chatError && <p className="mb-2 text-xs text-red-400">{chatError}</p>}
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={user ? 'Cheer for your team...' : 'Log in to join chat'}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950"
              >
                Send
              </button>
            </form>
          </section>

          {/* Ask the Match */}
          <section
            className={`rounded-2xl border border-slate-800 bg-slate-900 p-4 ${
              activeTab !== 'ask' ? 'hidden md:block' : ''
            }`}
          >
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wider text-slate-400">Ask the Match (AI)</h2>
            <form onSubmit={askMatch} className="space-y-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="e.g. What is the current run rate?"
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="w-full rounded-xl bg-indigo-500 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                {aiLoading ? 'Checking match stats...' : 'Ask Match AI'}
              </button>
            </form>
            {aiAnswer && (
              <p className="mt-3 rounded-xl bg-slate-800/80 p-3 text-xs leading-relaxed text-slate-200">
                {aiAnswer}
              </p>
            )}
          </section>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-800 bg-slate-950 md:hidden">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex-1 py-3 text-xs font-semibold ${
              activeTab === tab.id ? 'border-t-2 border-emerald-400 text-emerald-400' : 'text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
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
