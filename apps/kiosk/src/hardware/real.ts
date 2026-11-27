// Real hardware adapters. They talk to a small helper service running on the kiosk PC,
// which wraps the OS drivers. Not built yet: these are the contracts it must implement.
//
//   GET  http://127.0.0.1:7400/scan    → waits for lid close, returns image/jpeg (SANE on Linux, TWAIN/WIA on Windows)
//   POST http://127.0.0.1:7400/print   ← application/pdf, prints on A4 (CUPS/IPP)
//   GET  http://127.0.0.1:7400/status  → { scanner: "ready"|"lid_open"|"error", printer: "ready"|"out_of_paper"|"error" }

import { Emitter, HardwareError, type Printer, type PrinterEvent, type Scanner, type ScannerEvent } from './types.ts';

const HELPER = 'http://127.0.0.1:7400';

export class RealScanner implements Scanner {
  private readonly events = new Emitter<ScannerEvent>();
  private controller: AbortController | null = null;

  on(event: ScannerEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  async scan(): Promise<Blob> {
    // TODO: poll /status to emit lid_open / ready while waiting.
    this.cancel();
    this.controller = new AbortController();
    this.events.emit('ready');
    const res = await fetch(`${HELPER}/scan`, { signal: this.controller.signal }).catch((e: unknown) => {
      throw new HardwareError('error', e instanceof Error ? e.message : 'scanner helper not reachable');
    });
    if (!res.ok) {
      this.events.emit('error', `scanner helper returned ${res.status}`);
      throw new HardwareError('error', `scanner helper returned ${res.status}`);
    }
    this.events.emit('scanning');
    return res.blob();
  }

  cancel() {
    this.controller?.abort();
    this.controller = null;
  }
}

export class RealPrinter implements Printer {
  private readonly events = new Emitter<PrinterEvent>();

  on(event: PrinterEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  async print(pdf: Blob): Promise<void> {
    // TODO: map helper error codes to out_of_paper vs error.
    this.events.emit('printing');
    const res = await fetch(`${HELPER}/print`, { method: 'POST', headers: { 'Content-Type': 'application/pdf' }, body: pdf }).catch(
      (e: unknown) => {
        throw new HardwareError('error', e instanceof Error ? e.message : 'printer helper not reachable');
      },
    );
    if (res.status === 507) {
      this.events.emit('out_of_paper');
      throw new HardwareError('out_of_paper', 'the printer is out of paper');
    }
    if (!res.ok) {
      this.events.emit('error');
      throw new HardwareError('error', `printer helper returned ${res.status}`);
    }
    this.events.emit('ready');
  }
}
