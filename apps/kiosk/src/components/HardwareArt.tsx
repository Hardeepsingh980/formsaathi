import type { ScanStatus } from '../form/engine.ts';

/** The scanner illustration from screen 03: card drops onto the glass, beam scans, lid swings. */
export function ScannerArt({ status }: { status: ScanStatus }) {
  const busy = status === 'waiting' || status === 'reading';
  return (
    <div className="scanner" role="img" aria-label="Scanner: place the card face down and close the lid">
      <div className="scanner__body">
        <div className="scanner__glass">{busy && <div className="scanner__beam" />}</div>
        <div className="scanner__card">
          <div className="scanner__photo" />
          <div className="scanner__lines">
            <span style={{ width: '90%', background: '#3A3F4B' }} />
            <span style={{ width: '70%' }} />
            <span style={{ width: '55%' }} />
            <span style={{ width: '80%', marginTop: 'auto', background: '#FF9F43', height: 10 }} />
          </div>
        </div>
        <div className={busy ? 'scanner__lid scanner__lid--moving' : 'scanner__lid'} />
      </div>
      {status === 'waiting' && <div className="scanner__chip">Close the lid</div>}
      {status === 'reading' && (
        <div className="scanner__status">
          <span className="blink-dot" />
          Reading card…
        </div>
      )}
      {status === 'failed' && <div className="scanner__status scanner__status--warn">Couldn't read it, trying again…</div>}
    </div>
  );
}

/** The printer illustration from screen 06, with the filled form sliding out. */
export function PrinterArt({ values, printing }: { values: string[]; printing: boolean }) {
  return (
    <div className="printer" role="img" aria-label={printing ? 'Printer printing the form' : 'Printed form in the tray'}>
      <div className="printer__body">
        <div className="printer__slot" />
        <span className="printer__label">A4</span>
        <span className="printer__led" />
      </div>
      <div className="printer__paperwell">
        <div className={printing ? 'printer__paper printer__paper--moving' : 'printer__paper'}>
          <div className="printer__paperhead" />
          {values.slice(0, 5).map((v, i) => (
            <div key={i} className="printer__line">
              <span className="printer__linelabel" />
              <span className="printer__linevalue">{v}</span>
            </div>
          ))}
          <div className="printer__photo">PHOTO</div>
        </div>
      </div>
    </div>
  );
}
