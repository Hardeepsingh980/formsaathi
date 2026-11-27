import type { KioskConfig } from '../api.ts';
import { Header } from '../components/Header.tsx';
import { AlertIcon, HeadphonesIcon, MicIcon } from '../components/icons.tsx';
import { WaveBars } from '../components/WaveBars.tsx';
import { LANGUAGES } from '../languages.ts';
import { t } from '../strings.ts';

interface WelcomeProps {
  kiosk: KioskConfig;
  onStart: () => void;
  onCallStaff: () => void;
}

const GREETING_SIZES = [92, 84, 76];

/** The sample-data tour (?preview=…), offered when the server has no Gemini key. */
export const TOUR = [
  { id: 'service', label: 'Service' },
  { id: 'scan', label: 'Scan' },
  { id: 'details', label: 'Questions' },
  { id: 'confirm', label: 'Read-back' },
  { id: 'print', label: 'Print' },
];

/** Screen 01. One button: the kiosk detects the language from the visitor's first words. */
export function Welcome({ kiosk, onStart, onCallStaff }: WelcomeProps) {
  const languages = kiosk.languages.map((code) => LANGUAGES[code]);
  const subtitle = [kiosk.branchName, kiosk.city].filter(Boolean).join(' · ');
  const natives = languages.filter((l) => l.code !== 'en');

  return (
    <div className="screen">
      <Header title="Form Help Kiosk" subtitle={subtitle} onCallStaff={onCallStaff} />

      <main className="welcome">
        <div className="welcome__greeting">
          {languages.map((lang, i) => (
            <span
              key={lang.code}
              className="welcome__hello"
              style={{
                fontFamily: lang.font,
                fontSize: GREETING_SIZES[i] ?? 76,
                color: i === 1 ? 'var(--primary)' : undefined,
                animationDelay: `${i * 0.2}s`,
              }}
            >
              {lang.greeting}
            </span>
          ))}
          <p className="welcome__intro" style={{ animationDelay: `${languages.length * 0.2}s` }}>
            Fill government and bank forms just by talking. Tap the button and speak in your own language.
          </p>
        </div>

        <section className="steps" aria-label="How it works">
          <div className="step-card" style={{ animationDelay: '0s' }}>
            <div className="step-card__art" role="img" aria-label="Speaking animation">
              <div className="step-card__mic">
                <MicIcon />
              </div>
              <WaveBars mode="animate" count={4} />
            </div>
            <StepLabel n={1} title="Speak" text="Tell it what you need" />
          </div>

          <div className="step-card" style={{ animationDelay: '2s' }}>
            <div className="step-card__art step-card__art--scanner" role="img" aria-label="Card going onto a scanner">
              <div className="mini-scanner">
                <div className="mini-scanner__base" />
                <div className="mini-scanner__glass">
                  <div className="mini-scanner__beam" />
                </div>
                <div className="mini-scanner__card" />
              </div>
            </div>
            <StepLabel n={2} title="Scan ID" text="Details fill in" />
          </div>

          <div className="step-card" style={{ animationDelay: '4s' }}>
            <div className="step-card__art step-card__art--printer" role="img" aria-label="Form printing out">
              <div className="mini-printer">
                <div className="mini-printer__slot" />
              </div>
              <div className="mini-paper">
                <div className="mini-paper__sheet">
                  <div className="mini-paper__line mini-paper__line--blue" />
                  <div className="mini-paper__line" style={{ width: '80%' }} />
                  <div className="mini-paper__line" style={{ width: '60%' }} />
                </div>
              </div>
            </div>
            <StepLabel n={3} title="Collect form" text="Printed, ready to sign" />
          </div>
        </section>

        {kiosk.voiceReady === false && <KeyNotice />}

        <button type="button" className="start-button" onClick={onStart}>
          <span className="start-button__mic">
            <span className="ripple" />
            <span className="ripple ripple--2" />
            <span className="ripple ripple--3" />
            <MicIcon size={64} />
          </span>
          <span className="start-button__text">
            <span className="start-button__native">
              {natives.map((l, i) => (
                <span key={l.code} style={{ fontFamily: l.font }}>
                  {i > 0 && ' · '}
                  {t('start', l.code)}
                </span>
              ))}
            </span>
            <span className="start-button__english">Tap to start, then just speak</span>
          </span>
        </button>
      </main>

      <footer className="bar bar--welcome">
        <div className="bar__icon bar__icon--round bar__icon--warning">
          <HeadphonesIcon />
        </div>
        <div className="bar__text">
          <span className="bar__title">Wear the headphones for privacy</span>
          <span className="bar__subtitle">Listening in any language · nothing is recorded</span>
        </div>
        <WaveBars mode="animate" />
      </footer>
    </div>
  );
}

/** No GEMINI_API_KEY on the server: say so, and offer the screens with sample data instead. */
function KeyNotice() {
  return (
    <section className="key-notice" role="status">
      <div className="notice__head">
        <div className="bar__icon bar__icon--round bar__icon--warning">
          <AlertIcon />
        </div>
        <div className="bar__text">
          <span className="bar__title">Gemini API key not set</span>
          <span className="key-notice__detail">
            Voice, ID scanning and form reading need <code>GEMINI_API_KEY</code>. Add it to <code>.env</code> and
            restart. Meanwhile, look through each screen with sample data:
          </span>
        </div>
      </div>
      <nav className="key-notice__tour" aria-label="Sample screens">
        {TOUR.map((s, i) => (
          <a key={s.id} className="key-notice__chip" href={`?preview=${s.id}`}>
            <span className="key-notice__n">{i + 1}</span>
            {s.label}
          </a>
        ))}
      </nav>
    </section>
  );
}

function StepLabel({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <div className="step-card__label">
      <span className="step-card__n">{n}</span>
      <span className="step-card__title">{title}</span>
      <span className="step-card__text">{text}</span>
    </div>
  );
}
