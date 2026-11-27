// Real hardware adapters. They talk to a small helper service running on the kiosk PC
// (kiosk-pc/hardware-helper.py), which wraps the OS drivers:
//
//   GET  http://127.0.0.1:7400/scan    → scans the flatbed now, returns image/jpeg cropped to the card (SANE)
//   POST http://127.0.0.1:7400/print   ← application/pdf, prints on A4 (CUPS); 507 = out of paper
//   GET  http://127.0.0.1:7400/status  → { scanner: "ready"|"error", printer: "ready"|"out_of_paper"|"error" }
//
// A flatbed can't tell when the card is on the glass, so a scan waits for the visitor to tap
// "Scan now" (RealScanPrompt), just as the simulated scanner waits for a camera capture.

import { Emitter, HardwareError, type Printer, type PrinterEvent, type Scanner, type ScannerEvent } from './types.ts';

const HELPER = 'http://127.0.0.1:7400';

/** Shared UI state for the "Scan now" prompt, observed by React. */
export class RealHardwareStore {
  /** Waiting for the visitor to place the card and tap "Scan now". */
  scanRequest: { go: () => void } | null = null;
  /** The scanner is running. */
  scanning = false;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getVersion = () => this.version;

  changed() {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}

export const realStore = new RealHardwareStore();

export class RealScanner implements Scanner {
  private readonly events = new Emitter<ScannerEvent>();
  private controller: AbortController | null = null;

  on(event: ScannerEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  private rejectWait: ((e: Error) => void) | null = null;

  async scan(): Promise<Blob> {
    this.cancel();
    this.events.emit('ready');
    // Wait for the tap on "Scan now".
    await new Promise<void>((resolve, reject) => {
      this.rejectWait = reject;
      realStore.scanRequest = {
        go: () => {
          realStore.scanRequest = null;
          this.rejectWait = null;
          resolve();
        },
      };
      realStore.changed();
    });
    this.controller = new AbortController();
    realStore.scanning = true;
    realStore.changed();
    this.events.emit('scanning');
    try {
      const res = await fetch(`${HELPER}/scan`, { signal: this.controller.signal }).catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') throw new HardwareError('cancelled', 'scan cancelled');
        throw new HardwareError('error', e instanceof Error ? e.message : 'scanner helper not reachable');
      });
      if (!res.ok) {
        this.events.emit('error', `scanner helper returned ${res.status}`);
        throw new HardwareError('error', `scanner helper returned ${res.status}`);
      }
      return await res.blob();
    } finally {
      realStore.scanning = false;
      realStore.changed();
    }
  }

  cancel() {
    this.controller?.abort();
    this.controller = null;
    if (this.rejectWait) {
      const reject = this.rejectWait;
      this.rejectWait = null;
      realStore.scanRequest = null;
      realStore.changed();
      reject(new HardwareError('cancelled', 'scan cancelled'));
    }
  }
}

export class RealPrinter implements Printer {
  private readonly events = new Emitter<PrinterEvent>();

  on(event: PrinterEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  async print(pdf: Blob): Promise<void> {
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
