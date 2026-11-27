import type { Overview } from '../api.ts';

const NAMES = { pa: 'Punjabi', hi: 'Hindi', en: 'English' } as const;

/** The kiosk-at-a-glance strip from the admin design: region, languages, hardware. */
export function SettingsStrip({ overview }: { overview: Overview }) {
  const { config, hardware } = overview;
  const ok = hardware.scanner === 'ready' && hardware.printer === 'ready';
  return (
    <section className="card strip rise">
      <span className="strip__key">Region</span>
      <span className="strip__value">{config.region || '—'}</span>
      <span className="strip__key">Languages</span>
      <div className="chips">
        {config.languages.map((l) => (
          <span key={l} className={l === config.defaultLanguage ? 'pill pill--on' : 'pill'}>
            {NAMES[l]}
            {l === config.defaultLanguage ? ' · default' : ''}
          </span>
        ))}
        <a className="pill pill--dashed" href="#settings">
          Change
        </a>
      </div>
      <span className="strip__key">Hardware</span>
      <span className="strip__status">
        <span className={ok ? 'dot dot--green' : 'dot dot--orange'} />
        {hardware.mode === 'sim' ? 'Simulated · ' : ''}Scanner {hardware.scanner} · Printer {hardware.printer}
      </span>
    </section>
  );
}
