import type { ReactNode } from 'react';
import type { KioskConfig } from '../api.ts';
import { Header } from '../components/Header.tsx';
import { AlertIcon } from '../components/icons.tsx';
import { ListeningBar } from '../components/ListeningBar.tsx';
import { Stepper } from '../components/Stepper.tsx';
import { choiceFields, nextAskField } from '../form/engine.ts';
import { LANGUAGES, languageInfo, type LanguageCode } from '../languages.ts';
import { visit, type VisitSnapshot } from '../visit/controller.ts';
import { ConfirmPhase, DetailsPhase, PrintPhase, ScanPhase, ServicePhase } from './phases.tsx';

/** "Update · Resident Indian": the single-choice service answers, as the form labels them. */
function subtitleFor(snap: VisitSnapshot, kiosk: KioskConfig): string {
  const parts = choiceFields(snap.form)
    .filter((f) => !f.multi && snap.form.values[f.id])
    .slice(0, 2)
    .map((f) => f.options?.find((o) => o.value === snap.form.values[f.id]!.value)?.label.en)
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : [kiosk.branchName, kiosk.city].filter(Boolean).join(' · ');
}

export function VisitScreen({ snap, kiosk }: { snap: VisitSnapshot; kiosk: KioskConfig }) {
  const detected = snap.captions.detectedLang as LanguageCode | undefined;
  const lang: LanguageCode = detected && detected in LANGUAGES ? detected : kiosk.defaultLanguage;
  const template = snap.form.template;
  const names = kiosk.languages.map((c) => LANGUAGES[c].english);
  const anyLanguage = `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;

  let body: ReactNode;
  let hint = `Speak in ${anyLanguage} · mix languages freely`;
  let action: ReactNode = (
    <button type="button" className="btn btn--dark btn--pill" onClick={() => visit.end()}>
      End
    </button>
  );

  switch (snap.phase) {
    case 'service':
      body = <ServicePhase snap={snap} lang={lang} kiosk={kiosk} />;
      break;
    case 'scan':
      body = <ScanPhase snap={snap} lang={lang} kiosk={kiosk} />;
      hint = 'Your card image is never saved · only the details go on your form';
      break;
    case 'details': {
      body = <DetailsPhase snap={snap} lang={lang} kiosk={kiosk} />;
      const f = nextAskField(snap.form);
      hint = f && !f.required ? 'Say "pata nahi" to skip this one' : 'Answer in your own words';
      action = (
        <>
          <button type="button" className="btn btn--dark btn--pill" onClick={() => visit.tapNext()}>
            Next
          </button>
          <button type="button" className="btn btn--outline btn--pill btn--small" onClick={() => visit.end()}>
            End
          </button>
        </>
      );
      break;
    }
    case 'confirm':
      body = <ConfirmPhase snap={snap} lang={lang} kiosk={kiosk} />;
      hint = 'Say "yes" to print, or name what to change';
      break;
    case 'print':
      body = <PrintPhase snap={snap} lang={lang} kiosk={kiosk} />;
      break;
  }

  return (
    <div className="screen">
      <Header
        title={template ? template.shortTitle : 'Form Help Kiosk'}
        subtitle={subtitleFor(snap, kiosk)}
        language={languageInfo(detected)}
        onCallStaff={() => visit.callStaff('button')}
      />
      <Stepper phase={snap.phase} />

      <main className="visit" key={snap.phase}>
        {snap.status === 'error' ? (
          <div className="notice notice--error" role="alert">
            <div className="notice__head">
              <div className="bar__icon bar__icon--round bar__icon--warning">
                <AlertIcon />
              </div>
              <div className="bar__text">
                <span className="bar__title">
                  {snap.error?.includes('GEMINI_API_KEY') ? 'Gemini API key not set' : 'The voice connection stopped'}
                </span>
                <span className="notice__detail">{snap.error}</span>
              </div>
            </div>
            <div className="notice__actions">
              <button type="button" className="btn btn--dark" onClick={() => visit.start()}>
                Start again
              </button>
              <button type="button" className="btn btn--outline" onClick={() => visit.end()}>
                Back to start
              </button>
            </div>
          </div>
        ) : (
          body
        )}
      </main>

      {snap.phase === 'print' && snap.status !== 'error' ? (
        <footer className="bar">
          <Countdown seconds={snap.countdown} />
          <div className="bar__text">
            <span className="bar__title">Your details are deleted from this kiosk</span>
            <span className="bar__subtitle">Say "phir se" to hear the steps again</span>
          </div>
          <button type="button" className="btn btn--dark btn--pill" onClick={() => visit.end()}>
            Done
          </button>
        </footer>
      ) : (
        <ListeningBar status={snap.status} speaking={snap.speaking} micLevel={snap.micLevel} hint={hint} action={action} />
      )}

    </div>
  );
}

function Countdown({ seconds }: { seconds: number | null }) {
  const total = 10;
  const left = seconds ?? total;
  const circumference = 276;
  return (
    <div className="countdown" aria-label={`${left} seconds`}>
      <svg width="84" height="84" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44" fill="none" stroke="#E3E7EE" strokeWidth="8" />
        <circle
          cx="50"
          cy="50"
          r="44"
          fill="none"
          stroke="#16A34A"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - left / total)}
          transform="rotate(-90 50 50)"
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>
      <span className="countdown__n">{left}</span>
    </div>
  );
}
