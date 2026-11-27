import { useEffect, useState } from 'react';
import { api, type KioskConfig, type LanguageCode, type Overview } from '../api.ts';

const LANGS: { code: LanguageCode; name: string; native: string }[] = [
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'en', name: 'English', native: 'English' },
];

export function SettingsPage({ overview, refresh }: { overview: Overview | null; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState<KioskConfig | null>(overview?.config ?? null);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (overview && !draft) setDraft(overview.config);
  }, [overview, draft]);

  if (!overview || !draft) return <div className="card loading">Loading…</div>;

  const set = (patch: Partial<KioskConfig>) => {
    setDraft({ ...draft, ...patch });
    setStatus('idle');
  };
  const toggleLang = (code: LanguageCode) => {
    const languages = draft.languages.includes(code) ? draft.languages.filter((l) => l !== code) : [...draft.languages, code];
    set({ languages, defaultLanguage: languages.includes(draft.defaultLanguage) ? draft.defaultLanguage : (languages[0] ?? draft.defaultLanguage) });
  };
  const allForms = overview.templates.map((t) => t.id);
  const enabled = draft.enabledForms.length ? draft.enabledForms : allForms;

  const save = async () => {
    setStatus('saving');
    setError(null);
    try {
      setDraft(await api.saveConfig(draft));
      await refresh();
      setStatus('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
      setStatus('error');
    }
  };

  return (
    <div className="stack narrow">
      <section className="section-head">
        <div>
          <h1>Kiosk settings</h1>
          <p className="muted">What visitors see at this branch. Changes apply to the next visit.</p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => void save()} disabled={status === 'saving'}>
          {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved ✓' : 'Save changes'}
        </button>
      </section>
      {error && <p className="error-text">{error}</p>}

      <section className="card settings rise">
        <h2>Branch</h2>
        <div className="form-grid">
          <label>
            Branch name
            <input value={draft.branchName} onChange={(e) => set({ branchName: e.target.value })} />
          </label>
          <label>
            City
            <input value={draft.city} onChange={(e) => set({ city: e.target.value })} />
          </label>
          <label>
            Region / state
            <input value={draft.region} onChange={(e) => set({ region: e.target.value })} />
          </label>
        </div>
      </section>

      <section className="card settings rise" style={{ animationDelay: '0.05s' }}>
        <h2>Languages</h2>
        <p className="muted">The kiosk greets in these and follows whichever the visitor speaks. The default is used before they speak.</p>
        <div className="lang-grid">
          {LANGS.map((l) => {
            const on = draft.languages.includes(l.code);
            return (
              <div key={l.code} className={on ? 'lang lang--on' : 'lang'}>
                <button type="button" className="lang__toggle" onClick={() => toggleLang(l.code)} aria-pressed={on}>
                  <span className="lang__native">{l.native}</span>
                  <span className="muted">{l.name}</span>
                  <span className="lang__check">{on ? '✓' : '+'}</span>
                </button>
                {on && (
                  <label className="radio">
                    <input type="radio" name="default" checked={draft.defaultLanguage === l.code} onChange={() => set({ defaultLanguage: l.code })} />
                    Default
                  </label>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="card settings rise" style={{ animationDelay: '0.1s' }}>
        <h2>Forms on this kiosk</h2>
        {overview.templates.map((t) => (
          <label key={t.id} className="switch switch--row">
            <input
              type="checkbox"
              checked={enabled.includes(t.id)}
              onChange={(e) => set({ enabledForms: e.target.checked ? [...new Set([...enabled, t.id])] : enabled.filter((x) => x !== t.id) })}
            />
            <span className="switch__track" />
            <span className="switch__label">
              <strong>{t.title}</strong>
              <span className="muted"> · {t.summary}</span>
            </span>
          </label>
        ))}
      </section>

      <section className="card settings rise" style={{ animationDelay: '0.15s' }}>
        <h2>Hardware mode</h2>
        <div className="segmented" role="radiogroup">
          {(['sim', 'real'] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={draft.hardwareMode === m} className={draft.hardwareMode === m ? 'segmented__on' : ''} onClick={() => set({ hardwareMode: m })}>
              {m === 'sim' ? 'Simulated (webcam + PDF preview)' : 'Real scanner and printer'}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
