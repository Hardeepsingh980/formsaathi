import { useEffect, useRef, useState } from 'react';
import { api, type Overview } from '../api.ts';
import { go } from '../App.tsx';
import { SettingsStrip } from './SettingsStrip.tsx';

const READING_STEPS = [
  'Opening the PDF…',
  'Finding tick boxes and digit cells…',
  'Reading every label on the page…',
  'Working out what each field means…',
  'Deciding what to scan, ask or leave for paper…',
  'Writing the questions in Hindi and Punjabi…',
  'Checking the rules and conditions…',
];

export function FormsPage({ overview, refresh }: { overview: Overview | null; refresh: () => Promise<void> }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const extracting = overview?.drafts.some((d) => d.status === 'extracting');

  // While Gemini reads a form, check back every few seconds.
  useEffect(() => {
    if (!extracting) return;
    const t = setInterval(() => void refresh(), 3000);
    return () => clearInterval(t);
  }, [extracting, refresh]);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please choose a PDF of the blank form.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      await api.upload(file, 1);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const toggle = async (id: string, on: boolean) => {
    if (!overview) return;
    const all = overview.templates.map((t) => t.id);
    const current = overview.config.enabledForms.length ? overview.config.enabledForms : all;
    const enabledForms = on ? [...new Set([...current, id])] : current.filter((x) => x !== id);
    await api.saveConfig({ ...overview.config, enabledForms });
    await refresh();
  };

  return (
    <div className="stack">
      {overview && <SettingsStrip overview={overview} />}

      <section className="section-head">
        <div>
          <h1>Forms</h1>
          <p className="muted">The kiosk fills these by voice. Upload a blank form and Gemini sets it up for you to check.</p>
        </div>
      </section>

      <div className="grid-cards">
        {overview?.templates.map((t, i) => (
          <article key={t.id} className="card form-card rise" style={{ animationDelay: `${i * 0.06}s` }}>
            <div className="form-card__doc" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </div>
            <div className="form-card__body">
              <span className="eyebrow">{t.enabled ? 'On the kiosk' : 'Hidden from the kiosk'}</span>
              <h3>{t.title}</h3>
              <p className="muted">{t.summary}</p>
              <div className="chips">
                <span className="chip chip--blue">{t.kioskFills} filled by the kiosk</span>
                <span className="chip chip--grey">{t.onPaper} on paper</span>
              </div>
            </div>
            <div className="form-card__actions">
              <label className="switch">
                <input type="checkbox" checked={t.enabled} onChange={(e) => void toggle(t.id, e.target.checked)} />
                <span className="switch__track" />
                <span className="switch__label">{t.enabled ? 'On' : 'Off'}</span>
              </label>
              <button
                type="button"
                className="btn btn--ghost"
                onClick={async () => {
                  const { id } = await api.editTemplate(t.id);
                  go(`#review/${id}`);
                }}
              >
                Review & edit
              </button>
            </div>
          </article>
        ))}

        {overview?.drafts.map((d, i) => (
          <article key={d.id} className={`card form-card form-card--draft rise ${d.status === 'extracting' ? 'form-card--reading' : ''}`} style={{ animationDelay: `${(overview.templates.length + i) * 0.06}s` }}>
            <div className="form-card__doc" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              {d.status === 'extracting' && <i className="beam" />}
            </div>
            <div className="form-card__body">
              <span className="eyebrow eyebrow--orange">{d.editing ? 'Editing' : 'New draft'} · {d.fileName}</span>
              <h3>{d.title ?? 'Reading the form…'}</h3>
              {d.status === 'extracting' && <ReadingProgress since={d.createdAt} />}
              {d.status === 'ready' && (
                <div className="chips">
                  <span className="chip chip--blue">{d.fields} fields</span>
                  {d.flags > 0 ? <span className="chip chip--orange">{d.flags} need review</span> : <span className="chip chip--green">Ready to publish</span>}
                </div>
              )}
              {d.status === 'error' && <p className="error-text">{d.error}</p>}
            </div>
            <div className="form-card__actions">
              {d.status === 'ready' && (
                <button type="button" className="btn btn--primary" onClick={() => go(`#review/${d.id}`)}>
                  Review
                </button>
              )}
              {d.status === 'error' && (
                <button type="button" className="btn btn--ghost" onClick={async () => (await api.reextract(d.id), refresh())}>
                  Try again
                </button>
              )}
              <button type="button" className="btn btn--quiet" onClick={async () => (await api.deleteDraft(d.id), refresh())}>
                Discard
              </button>
            </div>
          </article>
        ))}

        <label
          className={`card dropzone ${dragging ? 'dropzone--over' : ''} ${uploading ? 'dropzone--busy' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void upload(e.dataTransfer.files[0]);
          }}
        >
          <input ref={fileRef} type="file" accept="application/pdf" hidden onChange={(e) => void upload(e.target.files?.[0])} />
          <div className="dropzone__icon" aria-hidden="true">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
              <path d="M14 3v5h5" />
              <path d="M12 18v-6" />
              <path d="m9 14 3-3 3 3" />
            </svg>
          </div>
          <strong>{uploading ? 'Uploading…' : 'Add a form'}</strong>
          <span className="muted">Drop a blank PDF here, or click to choose. Gemini reads it in a minute or two.</span>
          {error && <span className="error-text">{error}</span>}
        </label>
      </div>
    </div>
  );
}

function ReadingProgress({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  const step = READING_STEPS[Math.min(READING_STEPS.length - 1, Math.floor(seconds / 18))];
  const pct = Math.min(95, 8 + seconds * 0.45);
  return (
    <div className="reading">
      <span className="reading__step" key={step}>
        {step}
      </span>
      <div className="progress">
        <div className="progress__bar" style={{ width: `${pct}%` }} />
      </div>
      <span className="reading__time">
        Gemini is reading · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
    </div>
  );
}
