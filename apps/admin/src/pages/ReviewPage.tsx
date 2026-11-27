import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkWhen } from '../../../../shared/when.ts';
import { api, type Box, type Draft, type FormTemplate, type TemplateField } from '../api.ts';
import { go } from '../App.tsx';
import { PdfView, type OverlayItem, type Tone } from './PdfView.tsx';

type Lang = 'en' | 'hi' | 'pa';
type Placing = { fieldId: string; label: string; option?: string; boxIndex?: number };

const SOURCE_LABEL: Record<string, string> = { scan: 'ID scan', ask: 'Ask by voice', choice: 'Choice', auto: 'Auto', paper: 'On paper' };

function toneOf(f: TemplateField, flagged: boolean): Tone {
  if (flagged) return 'review';
  if (f.type === 'choice') return 'choice';
  if (f.auto === 'pin' || f.auto === 'today' || f.source === 'auto') return 'auto';
  return (f.source as Tone) ?? 'ask';
}

function ruleText(f: TemplateField): string {
  const parts: string[] = [];
  if (f.source === 'paper') parts.push('Left blank');
  else parts.push(f.required ? 'Required' : 'Optional');
  if (f.multi) parts.push('Tick one or more');
  if (f.validate?.length) parts.push(`${f.validate.length} digits`);
  if (f.validate?.checksum) parts.push('Verhoeff check');
  if (f.auto === 'pin') parts.push('From PIN code');
  if (f.auto === 'today') parts.push("Today's date");
  if (f.readAs === 'letters') parts.push('Spelled out');
  if (f.mask) parts.push('Masked on screen');
  if (f.when) parts.push(`Only if ${f.when}`);
  return parts.join(' · ');
}

export function ReviewPage({ draftId, refresh }: { draftId: string; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [template, setTemplate] = useState<FormTemplate | null>(null);
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [save, setSave] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [askLang, setAskLang] = useState<Lang>('hi');
  const [sampleUrl, setSampleUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dismissed = useRef<string[]>([]);
  const saveTimer = useRef<number | undefined>(undefined);
  const latest = useRef<FormTemplate | null>(null);

  // Load the draft (waiting while Gemini is still reading) and its PDF.
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const d = await api.draft(draftId);
        if (stop) return;
        setDraft(d);
        if (d.status === 'extracting') return void setTimeout(load, 3000);
        if (d.template) {
          setTemplate(d.template);
          latest.current = d.template;
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load the draft');
      }
    };
    void load();
    void api.draftPdf(draftId).then((b) => !stop && setPdf(b));
    return () => {
      stop = true;
      window.clearTimeout(saveTimer.current);
    };
  }, [draftId]);

  const persist = useCallback(async () => {
    if (!latest.current) return;
    setSave('saving');
    try {
      const d = await api.saveDraft(draftId, latest.current, dismissed.current);
      setDraft(d);
      setSave('saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
      setSave('error');
    }
  }, [draftId]);

  /** Edit the template; saved automatically a moment later. */
  const update = useCallback(
    (fn: (t: FormTemplate) => void) => {
      setTemplate((t) => {
        if (!t) return t;
        const next = structuredClone(t);
        fn(next);
        latest.current = next;
        return next;
      });
      setSave('dirty');
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void persist(), 700);
    },
    [persist],
  );

  const updateField = (id: string, fn: (f: TemplateField) => void) =>
    update((t) => {
      const f = t.fields.find((x) => x.id === id);
      if (f) fn(f);
    });

  const flags = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const f of draft?.flags ?? []) m.set(f.fieldId, [...(m.get(f.fieldId) ?? []), f.reason]);
    return m;
  }, [draft]);

  const items: OverlayItem[] = useMemo(() => {
    if (!template) return [];
    return template.fields.flatMap((f) => {
      const tone = toneOf(f, flags.has(f.id));
      if (f.type === 'choice') {
        return (f.options ?? []).filter((o) => o.box.w).map((o) => ({ key: `${f.id}:${o.value}`, fieldId: f.id, box: o.box, tone, title: `${f.label}: ${o.label.en}` }));
      }
      return (f.boxes ?? []).map((b, i) => ({ key: `${f.id}:${i}`, fieldId: f.id, box: b, tone, title: f.label }));
    });
  }, [template, flags]);

  const place = (box: Box) => {
    if (!placing) return;
    updateField(placing.fieldId, (f) => {
      if (placing.option) {
        const o = f.options?.find((x) => x.value === placing.option);
        if (o) o.box = { x: box.x, y: box.y, w: box.w, h: box.h };
      } else {
        const boxes = [...(f.boxes ?? [])];
        if (placing.boxIndex === undefined || placing.boxIndex >= boxes.length) boxes.push(box);
        else boxes[placing.boxIndex] = box;
        f.boxes = boxes;
      }
    });
    setPlacing(null);
  };

  const testPrint = async () => {
    if (!template) return;
    setBusy('sample');
    try {
      const blob = await api.sample(draftId, template);
      setSampleUrl(URL.createObjectURL(blob));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the test print');
    } finally {
      setBusy(null);
    }
  };

  const approve = async () => {
    setBusy('approve');
    try {
      window.clearTimeout(saveTimer.current);
      await persist();
      await api.approve(draftId);
      await refresh();
      go('#forms');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish');
    } finally {
      setBusy(null);
    }
  };

  if (error && !draft) return <div className="card error-text">{error}</div>;
  if (!draft || draft.status === 'extracting') {
    return (
      <div className="stack">
        <section className="section-head">
          <div>
            <span className="eyebrow">{draft?.fileName ?? 'Uploaded form'}</span>
            <h1>Gemini is reading the form…</h1>
            <p className="muted">Finding every box, working out what it means, and writing the questions. This takes a minute or two.</p>
          </div>
        </section>
        {pdf && draft && (
          <div className="card review__pdf" style={{ maxWidth: 720 }}>
            <PdfView pdf={pdf} pageIndex={draft.page} pageSize={draft.pageSize.width ? draft.pageSize : { width: 612, height: 792 }} items={[]} selected={null} onSelect={() => undefined} placing={null} candidates={[]} onPlace={() => undefined} scanning />
          </div>
        )}
      </div>
    );
  }
  if (draft.status === 'error' || !template) return <div className="card error-text">{draft.error ?? 'This draft could not be read.'}</div>;

  const fill = template.fields.filter((f) => f.source !== 'paper').length;
  const paper = template.fields.length - fill;
  const flagged = new Set(draft.flags.map((f) => f.fieldId)).size;

  return (
    <div className="stack">
      <section className="section-head">
        <div>
          <span className="eyebrow">
            {draft.editing ? 'Editing a published form' : 'New form'} · uploaded PDF, page {draft.page + 1} of {draft.pageCount}
          </span>
          <h1>{template.title}</h1>
          <p className="muted">
            Gemini found {template.fields.length} fields in {template.sections.length} sections. {fill} the kiosk fills, {paper} stay on paper.{' '}
            {flagged > 0 ? <strong className="text-orange">{flagged} need your review.</strong> : <strong className="text-green">Everything is checked.</strong>}
          </p>
        </div>
        <div className="actions">
          <span className={`savestate savestate--${save}`}>{save === 'saved' ? 'Saved' : save === 'saving' ? 'Saving…' : save === 'dirty' ? 'Editing…' : 'Not saved'}</span>
          <button type="button" className="btn btn--ghost" onClick={() => void testPrint()} disabled={busy === 'sample'}>
            {busy === 'sample' ? 'Preparing…' : 'Test print'}
          </button>
          <button type="button" className="btn btn--primary" onClick={() => void approve()} disabled={flagged > 0 || busy === 'approve' || save !== 'saved'} title={flagged > 0 ? 'Review the flagged fields first' : ''}>
            {busy === 'approve' ? 'Publishing…' : 'Approve & publish'}
          </button>
        </div>
      </section>
      {error && <p className="error-text">{error}</p>}

      <div className="review">
        <aside className="card review__pdf">
          <div className="review__pdfhead">
            <span className="card__title">Detected layout</span>
            {placing && (
              <button type="button" className="btn btn--quiet btn--small" onClick={() => setPlacing(null)}>
                Cancel
              </button>
            )}
          </div>
          {pdf && (
            <PdfView
              pdf={pdf}
              pageIndex={draft.page}
              pageSize={draft.pageSize}
              items={items}
              selected={selected}
              onSelect={(id) => {
                setSelected(id);
                document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
              }}
              placing={placing ? { label: placing.label } : null}
              candidates={draft.candidates}
              onPlace={place}
            />
          )}
          <div className="legend">
            <span className="legend__i legend__i--scan">ID scan</span>
            <span className="legend__i legend__i--ask">Ask by voice</span>
            <span className="legend__i legend__i--choice">Choice</span>
            <span className="legend__i legend__i--auto">Auto</span>
            <span className="legend__i legend__i--review">Review</span>
            <span className="legend__i legend__i--paper">On paper</span>
          </div>
        </aside>

        <div className="review__main">
          <section className="card table-card">
            <table className="fields">
              <thead>
                <tr>
                  <th>Field on form</th>
                  <th>What it means</th>
                  <th>Source</th>
                  <th>Rule</th>
                  <th>
                    Kiosk asks{' '}
                    <select value={askLang} onChange={(e) => setAskLang(e.target.value as Lang)} aria-label="Language of the questions">
                      <option value="hi">Hindi</option>
                      <option value="pa">Punjabi</option>
                      <option value="en">English</option>
                    </select>
                  </th>
                </tr>
              </thead>
              <tbody>
                {template.fields.map((f, i) => {
                  const reasons = flags.get(f.id);
                  const open = selected === f.id;
                  return [
                    <tr
                      key={f.id}
                      id={`row-${f.id}`}
                      className={`${reasons ? 'row--flag' : ''} ${open ? 'row--open' : ''}`}
                      style={{ animationDelay: `${Math.min(i * 25, 700)}ms` }}
                      onClick={() => setSelected(open ? null : f.id)}
                    >
                      <td className="fields__name">{f.label}</td>
                      <td>{f.meaning}</td>
                      <td>
                        <span className={`src src--${reasons ? 'review' : toneOf(f, false)}`}>{reasons ? 'Review' : SOURCE_LABEL[f.type === 'choice' ? 'choice' : f.auto ? 'auto' : f.source]}</span>
                      </td>
                      <td className="muted">{ruleText(f)}</td>
                      <td className={f.askPrompt ? '' : 'muted'}>{f.source === 'ask' || f.type === 'choice' ? (f.askPrompt?.[askLang] ?? f.askPrompt?.en ?? '—') : f.source === 'scan' ? 'Read from card' : f.auto ? 'Not asked' : 'Explained at print'}</td>
                    </tr>,
                    open && (
                      <tr key={`${f.id}-edit`} className="row--editor">
                        <td colSpan={5}>
                          <FieldEditor
                            field={f}
                            template={template}
                            reasons={reasons}
                            onChange={(fn) => updateField(f.id, fn)}
                            onPlace={(p) => setPlacing({ fieldId: f.id, ...p })}
                            onDismiss={() => {
                              dismissed.current = [...dismissed.current, f.id];
                              void persist();
                            }}
                            onDelete={() => {
                              update((t) => {
                                t.fields = t.fields.filter((x) => x.id !== f.id);
                              });
                              setSelected(null);
                            }}
                          />
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          </section>

          <div className="grid-two">
            <section className="card">
              <span className="card__title">Form details</span>
              <label className="field">
                Short name on the kiosk
                <input value={template.shortTitle} onChange={(e) => update((t) => void (t.shortTitle = e.target.value))} />
              </label>
              <label className="field">
                Summary
                <input value={template.summary} onChange={(e) => update((t) => void (t.summary = e.target.value))} />
              </label>
              <label className="field">
                When should the kiosk use this form?
                <textarea rows={4} value={template.useWhen} onChange={(e) => update((t) => void (t.useWhen = e.target.value))} />
              </label>
              {!draft.editing && (
                <label className="field">
                  Form id
                  <input value={template.id} onChange={(e) => update((t) => void (t.id = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')))} />
                </label>
              )}
            </section>
            <section className="card">
              <span className="card__title">Form-wide rules Gemini found</span>
              <textarea className="plain" rows={5} value={template.rules.join('\n')} onChange={(e) => update((t) => void (t.rules = e.target.value.split('\n').filter((l) => l.trim())))} />
              <span className="card__title">Kiosk tells the resident after printing</span>
              <ol className="steps-list">
                {template.paperSteps.map((p, i) => (
                  <li key={p.id}>
                    <input value={p.title.en} onChange={(e) => update((t) => void (t.paperSteps[i]!.title.en = e.target.value))} />
                    <input className="muted" value={p.detail} onChange={(e) => update((t) => void (t.paperSteps[i]!.detail = e.target.value))} />
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      </div>

      {sampleUrl && (
        <div className="modal" role="dialog" aria-label="Test print" onClick={() => setSampleUrl(null)}>
          <div className="modal__card" onClick={(e) => e.stopPropagation()}>
            <div className="modal__head">
              <div>
                <strong>Test print with sample values</strong>
                <p className="muted">Every field filled, so you can check each value lands in its box.</p>
              </div>
              <button type="button" className="btn btn--ghost" onClick={() => (URL.revokeObjectURL(sampleUrl), setSampleUrl(null))}>
                Close
              </button>
            </div>
            <iframe src={sampleUrl} title="Test print" className="modal__pdf" />
          </div>
        </div>
      )}
    </div>
  );
}

function FieldEditor({
  field: f,
  template,
  reasons,
  onChange,
  onPlace,
  onDismiss,
  onDelete,
}: {
  field: TemplateField;
  template: FormTemplate;
  reasons?: string[];
  onChange: (fn: (f: TemplateField) => void) => void;
  onPlace: (p: { label: string; option?: string; boxIndex?: number }) => void;
  onDismiss: () => void;
  onDelete: () => void;
}) {
  const whenError = checkWhen(f.when);
  return (
    <div className="editor" onClick={(e) => e.stopPropagation()}>
      {reasons && (
        <div className="editor__flag">
          <div>
            {reasons.map((r) => (
              <p key={r}>⚠︎ {r}</p>
            ))}
          </div>
          <button type="button" className="btn btn--small btn--orange" onClick={onDismiss}>
            Looks right
          </button>
        </div>
      )}
      <div className="editor__grid">
        <label className="field">
          Label on the form
          <input value={f.label} onChange={(e) => onChange((x) => void (x.label = e.target.value))} />
        </label>
        <label className="field">
          What it means
          <input value={f.meaning} onChange={(e) => onChange((x) => void (x.meaning = e.target.value))} />
        </label>
        <label className="field">
          Source
          <select
            value={f.type === 'choice' ? 'choice' : f.auto ? `auto:${f.auto}` : f.source}
            onChange={(e) =>
              onChange((x) => {
                const v = e.target.value;
                if (v === 'choice') return;
                if (v.startsWith('auto:')) {
                  x.source = 'auto';
                  x.auto = v.slice(5) as 'pin' | 'today';
                } else {
                  x.source = v as TemplateField['source'];
                  delete x.auto;
                }
              })
            }
            disabled={f.type === 'choice'}
          >
            <option value="ask">Ask by voice</option>
            <option value="scan">ID scan</option>
            <option value="auto:pin">Auto from PIN</option>
            <option value="auto:today">Today's date</option>
            <option value="paper">On paper</option>
            {f.type === 'choice' && <option value="choice">Choice</option>}
          </select>
        </label>
        <label className="field">
          Type
          <select value={f.type} onChange={(e) => onChange((x) => void (x.type = e.target.value as TemplateField['type']))}>
            {['text', 'digits', 'date', 'email', 'choice', 'signature', 'photo'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Section
          <select value={f.section ?? ''} onChange={(e) => onChange((x) => void (x.section = e.target.value || undefined))}>
            <option value="">—</option>
            {template.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--check">
          <input type="checkbox" checked={f.required} onChange={(e) => onChange((x) => void (x.required = e.target.checked))} />
          Required
        </label>
        <label className="field field--wide">
          Only when <span className="muted">(e.g. purpose=update, or update_items has address)</span>
          <input className={whenError ? 'input--error' : ''} value={f.when ?? ''} placeholder="Always" onChange={(e) => onChange((x) => void (x.when = e.target.value || undefined))} />
          {whenError && <span className="error-text">{whenError}</span>}
        </label>
        {(['en', 'hi', 'pa'] as const).map((l) => (
          <label key={l} className="field field--wide">
            Kiosk asks ({l === 'en' ? 'English' : l === 'hi' ? 'Hindi' : 'Punjabi'})
            <input
              value={f.askPrompt?.[l] ?? ''}
              onChange={(e) =>
                onChange((x) => {
                  x.askPrompt = { en: x.askPrompt?.en ?? '', ...x.askPrompt, [l]: e.target.value };
                })
              }
            />
          </label>
        ))}
      </div>

      {f.type === 'choice' ? (
        <div className="editor__boxes">
          <span className="card__title">Tick boxes</span>
          {f.options?.map((o, i) => (
            <div key={o.value} className="boxrow">
              <code>{o.value}</code>
              <input value={o.label.en} onChange={(e) => onChange((x) => void (x.options![i]!.label.en = e.target.value))} />
              <input value={o.label.hi ?? ''} onChange={(e) => onChange((x) => void (x.options![i]!.label.hi = e.target.value))} placeholder="Hindi" />
              <span className={o.box.w ? 'muted' : 'error-text'}>{o.box.w ? `at ${Math.round(o.box.x)}, ${Math.round(o.box.y)}` : 'not placed'}</span>
              <button type="button" className="btn btn--small btn--ghost" onClick={() => onPlace({ label: `${f.label}: ${o.label.en}`, option: o.value })}>
                Place
              </button>
            </div>
          ))}
          <label className="field field--check">
            <input type="checkbox" checked={Boolean(f.multi)} onChange={(e) => onChange((x) => void (x.multi = e.target.checked))} />
            Several boxes may be ticked
          </label>
        </div>
      ) : (
        f.source !== 'paper' && (
          <div className="editor__boxes">
            <span className="card__title">Where it is written</span>
            {(f.boxes ?? []).map((b, i) => (
              <div key={i} className="boxrow">
                <span className="muted">
                  Box {i + 1} · {Math.round(b.w)}×{Math.round(b.h)} pt at {Math.round(b.x)}, {Math.round(b.y)}
                </span>
                <label className="cells">
                  cells
                  <input type="number" min={0} max={60} value={b.cells ?? 0} onChange={(e) => onChange((x) => void (x.boxes![i]!.cells = Number(e.target.value) || undefined))} />
                </label>
                <button type="button" className="btn btn--small btn--ghost" onClick={() => onPlace({ label: f.label, boxIndex: i })}>
                  Redraw
                </button>
                <button type="button" className="btn btn--small btn--quiet" onClick={() => onChange((x) => void x.boxes!.splice(i, 1))}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="btn btn--small btn--ghost" onClick={() => onPlace({ label: f.label, boxIndex: f.boxes?.length ?? 0 })}>
              + Add a box
            </button>
          </div>
        )
      )}

      <div className="editor__foot">
        <code className="muted">id: {f.id}</code>
        <button type="button" className="btn btn--small btn--quiet" onClick={onDelete}>
          Delete field
        </button>
      </div>
    </div>
  );
}
