import { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';

export default function AuthModal({ onSuccess, onClose }) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const body = mode === 'signup' ? { name, email, password } : { email, password };
      const data = await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });

      localStorage.setItem('krikbuzz_token', data.token);
      localStorage.setItem('krikbuzz_user', JSON.stringify(data.user));
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm border border-[#2b3631] bg-[#121715] p-6 text-[#f3f5f3] shadow-2xl rounded-lg">
        <div className="mb-5 flex items-start justify-between border-b border-[#232c28] pb-4">
          <div>
            <p className="font-mono-num text-[11px] uppercase tracking-[0.14em] text-[#8b9690]">
              Krikbuzz Account
            </p>
            <h2 className="font-display mt-0.5 text-2xl font-bold tracking-wide uppercase">
              {mode === 'signup' ? 'Create Fan Pass' : 'Sign In'}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1 text-[#8b9690] transition hover:bg-[#1f2824] hover:text-white"
            aria-label="Close modal"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {error && (
          <div className="mb-4 border border-[#e5484d]/40 bg-[#e5484d]/10 px-3 py-2 text-xs text-[#f59a9d] rounded">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <label className="block">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#8b9690]">
                Display Name
              </span>
              <input
                type="text"
                placeholder="e.g. Virat Fan"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded border border-[#2b3631] bg-[#0b0e0d] px-3 py-2 text-sm text-[#f3f5f3] placeholder-[#5f6a64] outline-none transition focus:border-[#1ec97f]"
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#8b9690]">
              Email
            </span>
            <input
              type="email"
              placeholder="fan@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full rounded border border-[#2b3631] bg-[#0b0e0d] px-3 py-2 text-sm text-[#f3f5f3] placeholder-[#5f6a64] outline-none transition focus:border-[#1ec97f]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-[#8b9690]">
              Password
            </span>
            <input
              type="password"
              placeholder="Minimum 6 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full rounded border border-[#2b3631] bg-[#0b0e0d] px-3 py-2 text-sm text-[#f3f5f3] placeholder-[#5f6a64] outline-none transition focus:border-[#1ec97f]"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="mt-2 w-full rounded bg-[#1ec97f] py-2.5 text-xs font-bold uppercase tracking-wider text-[#06140d] transition hover:bg-[#27d98c] disabled:opacity-50"
          >
            {loading ? 'Working...' : mode === 'signup' ? 'Create Account' : 'Sign In'}
          </button>
        </form>

        <div className="mt-4 border-t border-[#232c28] pt-3 text-center">
          <button
            onClick={() => {
              setError('');
              setMode(mode === 'signup' ? 'login' : 'signup');
            }}
            className="text-xs text-[#8b9690] transition hover:text-[#1ec97f]"
          >
            {mode === 'signup' ? 'Already have an account? Sign in' : 'New here? Create a fan account'}
          </button>
        </div>
      </div>
    </div>
  );
}
