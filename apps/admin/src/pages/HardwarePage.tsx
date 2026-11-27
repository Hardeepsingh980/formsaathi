import type { Overview } from '../api.ts';

export function HardwarePage({ overview, refresh }: { overview: Overview | null; refresh: () => Promise<void> }) {
  if (!overview) return <div className="card loading">Loading…</div>;
  const { hardware, models } = overview;
  const devices = [
    { name: 'ID scanner', status: hardware.scanner, detail: hardware.mode === 'sim' ? 'Webcam capture or image upload on the kiosk screen' : 'SANE / TWAIN through the kiosk helper' },
    { name: 'A4 printer', status: hardware.printer, detail: hardware.mode === 'sim' ? 'Shows the filled PDF on screen instead of printing' : 'CUPS / IPP through the kiosk helper' },
  ];
  return (
    <div className="stack narrow">
      <section className="section-head">
        <div>
          <h1>Hardware</h1>
          <p className="muted">{hardware.note}</p>
        </div>
        <button type="button" className="btn btn--ghost" onClick={() => void refresh()}>
          Check again
        </button>
      </section>
      <div className="grid-two">
        {devices.map((d, i) => (
          <article key={d.name} className="card device rise" style={{ animationDelay: `${i * 0.06}s` }}>
            <span className={d.status === 'ready' ? 'device__led device__led--ok' : 'device__led'} />
            <h3>{d.name}</h3>
            <p className="device__status">{d.status}</p>
            <p className="muted">{d.detail}</p>
          </article>
        ))}
      </div>
      <section className="card settings rise" style={{ animationDelay: '0.12s' }}>
        <h2>Gemini models</h2>
        <dl className="kv">
          <dt>Voice conversation</dt>
          <dd>{models.live}</dd>
          <dt>Reading ID cards</dt>
          <dd>{models.vision}</dd>
          <dt>Reading new forms</dt>
          <dd>{models.admin}</dd>
        </dl>
        <p className="muted">Change these with GEMINI_LIVE_MODEL, GEMINI_VISION_MODEL and GEMINI_ADMIN_MODEL on the server.</p>
      </section>
    </div>
  );
}
