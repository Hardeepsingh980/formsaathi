import { useEffect, useState } from 'react';
import { visit } from '../visit/controller.ts';
import { useSimHardware, useVisit } from '../visit/useVisit.ts';

/** Hidden panel for testing hardware errors. Toggle with Ctrl+D. Sim mode only. */
export function DevPanel() {
  const [open, setOpen] = useState(false);
  const sim = useSimHardware();
  const snap = useVisit();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!open) return null;
  const c = sim.controls;
  const toggle = (on: boolean) => (on ? 'dev__btn dev__btn--on' : 'dev__btn');

  return (
    <div className="dev" role="dialog" aria-label="Developer panel">
      <div className="dev__head">
        Dev panel <span>Ctrl+D</span>
      </div>
      <div className="dev__state">
        status {snap.status} · phase {snap.phase} · scan {snap.form.scan.status} · printer {snap.printer}
      </div>
      <div className="dev__group">Next scan</div>
      <div className="dev__row">
        <button className={toggle(c.scanFailure === 'error')} onClick={() => sim.setControls({ scanFailure: c.scanFailure === 'error' ? null : 'error' })}>
          scanner error
        </button>
        <button className={toggle(c.scanFailure === 'lid_open')} onClick={() => sim.setControls({ scanFailure: c.scanFailure === 'lid_open' ? null : 'lid_open' })}>
          lid open
        </button>
        <button className={toggle(c.scanFailure === 'unreadable')} onClick={() => sim.setControls({ scanFailure: c.scanFailure === 'unreadable' ? null : 'unreadable' })}>
          unreadable card
        </button>
      </div>
      <div className="dev__group">Next print</div>
      <div className="dev__row">
        <button className={toggle(c.printFailure === 'out_of_paper')} onClick={() => sim.setControls({ printFailure: c.printFailure === 'out_of_paper' ? null : 'out_of_paper' })}>
          out of paper
        </button>
        <button className={toggle(c.printFailure === 'error')} onClick={() => sim.setControls({ printFailure: c.printFailure === 'error' ? null : 'error' })}>
          printer error
        </button>
        <button className="dev__btn" onClick={() => visit.retryPrint()} disabled={snap.printer !== 'error'}>
          retry print
        </button>
      </div>
    </div>
  );
}
