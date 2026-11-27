// Simulated hardware for development and demos.
// Scanner: a modal with the webcam (hold the card up to it) or an image upload.
// Printer: shows the filled PDF in a modal instead of printing.
// The hidden dev panel (Ctrl+D) can force every error state.

import { Emitter, HardwareError, type Printer, type PrinterEvent, type Scanner, type ScannerEvent } from './types.ts';

export interface SimControls {
  /** Next scan fails with this error, then the flag clears. */
  scanFailure: null | 'error' | 'lid_open' | 'unreadable';
  /** Next print fails with this error, then the flag clears. */
  printFailure: null | 'out_of_paper' | 'error';
}

/** Shared UI state for the sim modals, observed by React. */
export class SimHardwareStore {
  controls: SimControls = { scanFailure: null, printFailure: null };
  /** A scan is waiting for the tester to capture or upload an image. */
  scanRequest: { resolve: (b: Blob) => void; reject: (e: Error) => void } | null = null;
  /** Last printed PDF, shown in the preview modal. */
  printedUrl: string | null = null;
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

  setControls(patch: Partial<SimControls>) {
    this.controls = { ...this.controls, ...patch };
    this.changed();
  }

  clearPrinted() {
    if (this.printedUrl) URL.revokeObjectURL(this.printedUrl);
    this.printedUrl = null;
    this.changed();
  }
}

export const simStore = new SimHardwareStore();

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SimScanner implements Scanner {
  private readonly events = new Emitter<ScannerEvent>();

  on(event: ScannerEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  async scan(): Promise<Blob> {
    this.cancel();
    const failure = simStore.controls.scanFailure;
    if (failure) {
      simStore.setControls({ scanFailure: null });
      await wait(1200);
      if (failure === 'lid_open') {
        this.events.emit('lid_open');
        throw new HardwareError('lid_open', 'the lid was not closed');
      }
      if (failure === 'unreadable') {
        // Hand back a blank image so the vision step reports "no card".
        return blankImage();
      }
      this.events.emit('error', 'scanner error');
      throw new HardwareError('error', 'the scanner had an error');
    }
    this.events.emit('ready');
    const blob = await new Promise<Blob>((resolve, reject) => {
      simStore.scanRequest = { resolve, reject };
      simStore.changed();
    });
    this.events.emit('scanning');
    return blob;
  }

  cancel() {
    const pending = simStore.scanRequest;
    if (!pending) return;
    simStore.scanRequest = null;
    simStore.changed();
    pending.reject(new HardwareError('cancelled', 'scan cancelled'));
  }
}

export class SimPrinter implements Printer {
  private readonly events = new Emitter<PrinterEvent>();

  on(event: PrinterEvent, fn: (detail?: string) => void) {
    return this.events.on(event, fn);
  }

  async print(pdf: Blob): Promise<void> {
    const failure = simStore.controls.printFailure;
    if (failure) {
      simStore.setControls({ printFailure: null });
      await wait(800);
      this.events.emit(failure);
      throw new HardwareError(failure, failure === 'out_of_paper' ? 'the printer is out of paper' : 'the printer had an error');
    }
    this.events.emit('printing');
    simStore.clearPrinted();
    simStore.printedUrl = URL.createObjectURL(pdf);
    simStore.changed();
    await wait(3000);
    this.events.emit('ready');
  }
}

async function blankImage(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 400;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#333';
  g.fillRect(0, 0, 640, 400);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b!), 'image/jpeg', 0.8));
}
