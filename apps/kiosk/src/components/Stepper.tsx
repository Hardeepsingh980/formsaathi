import type { Phase } from '../form/engine.ts';

const STEPS: { phase: Phase; label: string }[] = [
  { phase: 'service', label: 'Service' },
  { phase: 'scan', label: 'Scan' },
  { phase: 'details', label: 'Details' },
  { phase: 'confirm', label: 'Confirm' },
  { phase: 'print', label: 'Print' },
];

function Check() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12 5 5 9-10" />
    </svg>
  );
}

export function Stepper({ phase }: { phase: Phase }) {
  const current = STEPS.findIndex((s) => s.phase === phase);
  return (
    <ol className="stepper" aria-label="Progress">
      {STEPS.map((step, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={step.phase} className={`stepper__item stepper__item--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <div className="stepper__track">
              <span className={`stepper__line ${i === 0 ? 'stepper__line--hidden' : i <= current ? 'stepper__line--done' : ''}`} />
              <span className="stepper__dot">{state === 'done' ? <Check /> : i + 1}</span>
              <span className={`stepper__line ${i === STEPS.length - 1 ? 'stepper__line--hidden' : i < current ? 'stepper__line--done' : ''}`} />
            </div>
            <span className="stepper__label">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
