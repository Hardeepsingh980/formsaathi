// The rest of the app only talks to these two interfaces.

export type ScannerEvent = 'ready' | 'lid_open' | 'scanning' | 'error';
export type PrinterEvent = 'ready' | 'printing' | 'out_of_paper' | 'error';

type Listener = (detail?: string) => void;

export interface Scanner {
  /** Resolves with the card image once the lid is closed and the scan is done. */
  scan(): Promise<Blob>;
  /** Abandon a pending scan (visit ended, or the visitor has no card). */
  cancel(): void;
  on(event: ScannerEvent, fn: Listener): () => void;
}

export interface Printer {
  print(pdf: Blob): Promise<void>;
  on(event: PrinterEvent, fn: Listener): () => void;
}

export class HardwareError extends Error {
  readonly kind: string;
  constructor(kind: string, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** Tiny typed event emitter shared by the adapters. */
export class Emitter<E extends string> {
  private readonly map = new Map<E, Set<Listener>>();

  on(event: E, fn: Listener): () => void {
    if (!this.map.has(event)) this.map.set(event, new Set());
    this.map.get(event)!.add(fn);
    return () => this.map.get(event)?.delete(fn);
  }

  emit(event: E, detail?: string) {
    for (const fn of this.map.get(event) ?? []) fn(detail);
  }
}
