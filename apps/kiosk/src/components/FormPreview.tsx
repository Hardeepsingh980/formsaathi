import { useEffect, useRef } from 'react';
import { formFields, isDone, nextAskField, type FormState } from '../form/engine.ts';
import { previewValue } from '../form/display.ts';

/** Live preview of the paper form, filling in as the visitor answers (screen 04). */
export function FormPreview({ form }: { form: FormState }) {
  const fields = formFields(form);
  const active = form.digitMode ?? nextAskField(form)?.id;
  const filled = fields.filter((f) => isDone(form, f)).length;
  const rowsRef = useRef<HTMLDivElement>(null);

  // Long forms scroll: keep the question being asked in view.
  useEffect(() => {
    const row = rowsRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    row?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [active]);

  return (
    <section className="preview" aria-label="Form preview">
      <header className="preview__head">
        <span className="preview__title">Resident's details</span>
        <span key={filled} className="preview__count">
          {filled} of {fields.length}
        </span>
      </header>
      <div className="preview__rows" ref={rowsRef}>
        {fields.map((f) => {
          const v = form.values[f.id]?.value;
          const skipped = form.skipped.includes(f.id);
          const cls = ['preview__box', v ? '' : 'preview__box--empty', f.id === active ? 'preview__box--active' : ''].join(' ');
          return (
            <div key={f.id} className="preview__row" data-active={f.id === active}>
              <span className={f.id === active ? 'preview__label preview__label--active' : 'preview__label'}>{f.label}</span>
              <span className={cls}>
                {v ? (
                  <span key={v} className="typed">
                    {previewValue(f, v)}
                  </span>
                ) : skipped ? (
                  '—'
                ) : (
                  ''
                )}
              </span>
            </div>
          );
        })}
      </div>
      <p className="preview__note">Filled in BLOCK LETTERS, as the form requires</p>
    </section>
  );
}
