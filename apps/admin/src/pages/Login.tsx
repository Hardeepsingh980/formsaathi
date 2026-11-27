import { useEffect, useState } from 'react';
import { api, setToken } from '../api.ts';

const PIN_LENGTH = 4;

/** PIN pad sign-in. Works with the keyboard too. */
export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);

  const submit = async (value: string) => {
    setBusy(true);
    try {
      const { token } = await api.login(value);
      setToken(token);
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in');
      setPin('');
      setShake((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const press = (d: string) => {
    if (busy) return;
    setError(null);
    setPin((p) => {
      const next = (p + d).slice(0, PIN_LENGTH);
      if (next.length === PIN_LENGTH) void submit(next);
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="login">
      <div className="login__glow" aria-hidden="true" />
      <div className="login__card">
        <div className="logo logo--big" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round">
            <path d="M4 10v4" />
            <path d="M8 7v10" />
            <path d="M12 4v16" />
            <path d="M16 7v10" />
            <path d="M20 10v4" />
          </svg>
        </div>
        <h1>Kiosk admin</h1>
        <p className="muted">Enter the admin PIN</p>
        <div key={shake} className={shake ? 'pin pin--shake' : 'pin'} aria-label={`${pin.length} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, i) => (
            <span key={i} className={i < pin.length ? 'pin__dot pin__dot--on' : 'pin__dot'} />
          ))}
        </div>
        <p className="login__error" role="alert">
          {error}
        </p>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
            k === '' ? (
              <span key={i} />
            ) : (
              <button key={i} type="button" className="key" disabled={busy} onClick={() => (k === '⌫' ? setPin((p) => p.slice(0, -1)) : press(k))} aria-label={k === '⌫' ? 'Delete' : k}>
                {k}
              </button>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
