// The five phase bodies of a visit (screens 02–06). Each one renders from the visit snapshot;
// voice drives the flow, and every button is a touch fallback that is also told to the model.

import { useEffect, useRef } from 'react';
import type { KioskConfig } from '../api.ts';
import { FormPreview } from '../components/FormPreview.tsx';
import { PrinterArt, ScannerArt } from '../components/HardwareArt.tsx';
import { SpeakerIcon } from '../components/icons.tsx';
import { Confetti, SuccessBurst } from '../components/Motion.tsx';
import { PromptBubbles } from '../components/PromptBubbles.tsx';
import { choiceFields, formFields, REQUEST_SECTION } from '../form/engine.ts';
import { localized, maskAadhaar, readbackValue } from '../form/display.ts';
import type { LanguageCode } from '../languages.ts';
import { spokenDigits } from '../live/digits.ts';
import { captionText } from '../live/captions.ts';
import { fontFor, t } from '../strings.ts';
import { visit, type VisitSnapshot } from '../visit/controller.ts';

interface PhaseProps {
  snap: VisitSnapshot;
  lang: LanguageCode | undefined;
  kiosk: KioskConfig;
}

// ---------- 02 Service ----------

export function ServicePhase({ snap, lang }: PhaseProps) {
  const { form } = snap;
  const t0 = form.template;
  // Once every choice is answered the visit moves on to scanning by itself, so there is no
  // separate "continue" step here; the kiosk confirms the form by voice before select_form.
  const choices = choiceFields(form);

  return (
    <div className="phase">
      {snap.captions.turns.length === 0 ? (
        <div className="waiting">
          <div className="pulse-dot" />
          Getting ready…
        </div>
      ) : (
        <PromptBubbles captions={snap.captions} />
      )}

      {t0 ? (
        <>
          <div className="match">
            <div className="match__doc" aria-hidden="true">
              <span style={{ height: 14, background: '#3A3F4B' }} />
              <span style={{ width: '80%' }} />
              <span />
              <span style={{ width: '70%' }} />
              <span className="match__stamp" />
            </div>
            <div className="match__text">
              <span className="match__tag">Matched from your words</span>
              <span className="match__title">{t0.title}</span>
              <span className="match__summary">{t0.summary}</span>
            </div>
          </div>

          <div className="choices">
            {choices.map((f, i) => (
              <div
                key={f.id}
                className={f.multi || (f.options?.length ?? 0) > 2 ? 'choice choice--wide' : 'choice'}
                style={{ animationDelay: `${0.15 + i * 0.08}s` }}
              >
                <span className="choice__label">
                  {f.label}
                  {f.multi && <em> · tick all that apply</em>}
                </span>
                <div className="choice__options">
                  {f.options?.map((o) => {
                    const selected = (form.values[f.id]?.value ?? '').split(',').includes(o.value);
                    return (
                      <button
                        key={o.value}
                        type="button"
                        className={selected ? 'chip chip--on' : 'chip'}
                        aria-pressed={selected}
                        onClick={() => visit.tapChoice(f.id, o.value, o.label.en)}
                      >
                        <span style={{ fontFamily: fontFor(lang) }}>{localized(o.label, lang)}</span>
                        {selected && ' ✓'}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

        </>
      ) : (
        form.templates.length > 0 && (
          <div className="forms-list">
            <span className="forms-list__label">Forms at this kiosk</span>
            {form.templates.map((tpl) => (
              <div key={tpl.id} className="forms-list__item">
                <span className="forms-list__title">{tpl.title}</span>
                <span className="forms-list__summary">{tpl.summary}</span>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}

// ---------- 03 Scan ----------

export function ScanPhase({ snap, lang }: PhaseProps) {
  const { form } = snap;
  const { scan } = form;
  const showResults = scan.status === 'result' || scan.status === 'accepted';
  return (
    <div className="phase">
      <PromptBubbles captions={snap.captions} max={1} compact />
      <div className="scan-stage">
        <ScannerArt status={scan.status} />
        {scan.status === 'result' && <SuccessBurst />}
      </div>
      {showResults && (
        <div className="found">
          <span className="found__title">Found on your card</span>
          {scan.found.map((id, i) => {
            const f = form.template?.fields.find((x) => x.id === id);
            const v = form.values[id]?.value ?? '';
            return (
              <div key={id} className="found__row" style={{ animationDelay: `${0.25 + i * 0.18}s` }}>
                <span className="found__label">{f?.label}</span>
                <span className="found__value">
                  {f?.mask === 'last4' ? maskAadhaar(v) : f?.type === 'date' ? v.replace(/-/g, ' ') : f?.type === 'choice' ? v.toUpperCase() : v}{' '}
                  <svg className="tick" width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" style={{ animationDelay: `${0.45 + i * 0.18}s` }}>
                    <path d="m5 12 5 5 9-10" fill="none" stroke="#16A34A" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div className="phase__actions">
        {showResults && (
          <button type="button" className="btn btn--dark btn--big" style={{ flex: 2 }} onClick={() => visit.tapLooksRight()}>
            {t('looksRight', lang)}
          </button>
        )}
        <button type="button" className="btn btn--outline btn--big" style={{ flex: 1.4, fontFamily: fontFor(lang) }} onClick={() => visit.tapNoCard()}>
          {t('noCard', lang)}
        </button>
      </div>
    </div>
  );
}

// ---------- 04 Details (and 04b digit-by-digit) ----------

export function DetailsPhase({ snap, lang }: PhaseProps) {
  const { form } = snap;
  return (
    <div className="phase">
      <PromptBubbles captions={snap.captions} compact />
      {form.digitMode ? <DigitMode snap={snap} lang={lang} fieldId={form.digitMode} /> : <FormPreview form={form} />}
    </div>
  );
}

function DigitMode({ snap, lang, fieldId }: { snap: VisitSnapshot; lang: LanguageCode | undefined; fieldId: string }) {
  const f = snap.form.template?.fields.find((x) => x.id === fieldId);
  const count = f?.validate?.length ?? (f?.type === 'date' ? 8 : 6);
  const lastUser = [...snap.captions.turns].reverse().find((turn) => turn.role === 'user');
  const heard = spokenDigits(lastUser ? captionText(lastUser) : '').slice(0, count);
  const noisy = snap.noise > 0.18;
  const level = Math.min(8, Math.round((snap.noise / 0.4) * 8));

  return (
    <div className="digits">
      {noisy && (
        <>
          <h2 className="digits__noisy" style={{ fontFamily: fontFor(lang) }}>
            {t('noisy', lang)}
          </h2>
          <div className="noise">
            <span className="noise__label">Background noise</span>
            <div className="noise__bars">
              {Array.from({ length: 8 }, (_, i) => (
                <span key={i} className={i < level ? 'noise__bar noise__bar--on' : 'noise__bar'} style={{ height: 30 + i * 5 }} />
              ))}
            </div>
            <span className="noise__value">{level >= 6 ? 'High' : level >= 3 ? 'Medium' : 'Low'}</span>
          </div>
          <div className="headset">
            <span className="headset__title" style={{ fontFamily: fontFor(lang) }}>
              {t('wearHeadset', lang)}
            </span>
            <span className="headset__sub">The mic on the headset blocks out the room</span>
          </div>
        </>
      )}
      <div className="digits__panel">
        <span className="digits__title" style={{ fontFamily: fontFor(lang) }}>
          {t('slowDigits', lang)}
        </span>
        <span className="digits__sub">Say the {f?.label ?? 'number'} slowly, one digit at a time</span>
        <div className="digits__boxes">
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className={i < heard.length ? 'digit digit--on' : i === heard.length ? 'digit digit--next' : 'digit'}>
              {heard[i] ?? (i === heard.length ? '_' : '')}
            </span>
          ))}
        </div>
      </div>
      <div className="phase__actions">
        <button type="button" className="btn btn--outline btn--big" onClick={() => visit.tapExitDigits()}>
          Back to questions
        </button>
        <button type="button" className="btn btn--warning btn--big" onClick={() => visit.callStaff('button')}>
          Call staff to help
        </button>
      </div>
    </div>
  );
}

// ---------- 05 Confirm (read-back) ----------

export function ConfirmPhase({ snap, lang }: PhaseProps) {
  const { form } = snap;
  const request = choiceFields(form).filter((f) => form.values[f.id]?.value);
  const fields = [...request.map((f) => ({ ...f, section: REQUEST_SECTION })), ...formFields(form).filter((f) => form.values[f.id]?.value)];
  const sections = [{ id: REQUEST_SECTION, label: 'Your request' }, ...(form.template?.sections ?? [])];
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('.readback--reading, .readback__row--reading');
    el?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [form.readingSection, form.readingFieldId]);
  return (
    <div className="phase">
      <div className="readback__head">
        <h2 className="readback__title" style={{ fontFamily: fontFor(lang) }}>
          {t('listenOnce', lang)}
        </h2>
        <span className="readback__sub">I'm reading every detail aloud. Stop me if anything is wrong.</span>
      </div>
      <div className="readback__list" ref={listRef}>
      {sections.map((section) => {
        const rows = fields.filter((f) => f.section === section.id);
        if (rows.length === 0) return null;
        return (
          <section key={section.id} className={form.readingSection === section.id ? 'readback readback--reading' : 'readback'}>
            <span className="readback__section">
              {section.label}
              {form.readingSection === section.id && (
                <em className="readback__now">
                  <SpeakerIcon size={28} color="#2F5BFF" /> reading now
                </em>
              )}
            </span>
            {rows.map((f) => {
              const v = form.values[f.id]!;
              const reading = form.readingFieldId === f.id;
              const corrected = Boolean(v.previous);
              const cls = ['readback__row', reading ? 'readback__row--reading' : '', corrected && !reading ? 'readback__row--corrected' : ''].join(' ');
              return (
                <div key={f.id} className={cls}>
                  <span className="readback__label">
                    {reading && <SpeakerIcon size={30} color="#2F5BFF" />}
                    {f.label}
                    {reading && <em> · reading now</em>}
                    {corrected && !reading && <em> · corrected</em>}
                  </span>
                  <span className="readback__value">
                    {corrected && <s>{readbackValue(f, v.previous!)}</s>}
                    {readbackValue(f, v.value)}
                    {v.confirmed && !reading && <b className="readback__tick">✓</b>}
                  </span>
                </div>
              );
            })}
          </section>
        );
      })}
      </div>
      <div className="phase__actions">
        <button type="button" className="btn btn--dark btn--big" style={{ flex: 1.4, fontFamily: fontFor(lang) }} onClick={() => visit.tapPrint()}>
          {t('yesPrint', lang)}
        </button>
        <button type="button" className="btn btn--outline btn--big" style={{ flex: 1, fontFamily: fontFor(lang) }} onClick={() => visit.tapChange()}>
          {t('changeSomething', lang)}
        </button>
      </div>
    </div>
  );
}

// ---------- 06 Print ----------

export function PrintPhase({ snap, lang }: PhaseProps) {
  const { form, printer } = snap;
  const steps = form.template?.paperSteps ?? [];
  const lines = formFields(form)
    .filter((f) => f.id !== 'aadhaar_number')
    .map((f) => form.values[f.id]?.value)
    .filter((v): v is string => Boolean(v));
  return (
    <div className="phase">
      <div className="readback__head">
        <h2 className="readback__title" style={{ fontFamily: fontFor(lang) }}>
          {t(printer === 'done' ? 'printed' : 'printing', lang)}
        </h2>
        <span className="readback__sub">Take it from the tray below the screen</span>
      </div>
      {printer === 'done' && <Confetti />}
      {printer === 'error' ? (
        <div className="notice notice--error" role="alert">
          <span className="bar__title">The printer stopped: {snap.printerProblem}</span>
          <span className="bar__subtitle">A staff member has been called and will print it for you. Your details are still here.</span>
        </div>
      ) : (
        <PrinterArt values={lines} printing={printer === 'printing'} />
      )}
      <span className="paper__heading">Before you submit</span>
      <div className="paper">
        {steps.map((step, i) => (
          <div key={step.id} className={step.highlight ? 'paper__card paper__card--highlight' : 'paper__card'} style={{ animationDelay: `${0.3 + i * 0.12}s` }}>
            <span className="paper__n">{i + 1}</span>
            <span className="paper__title" style={{ fontFamily: fontFor(lang) }}>
              {localized(step.title, lang)}
            </span>
            <span className="paper__detail">{step.detail}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
