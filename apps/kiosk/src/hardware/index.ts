import { RealPrinter, RealScanner } from './real.ts';
import { SimPrinter, SimScanner } from './sim.ts';
import type { Printer, Scanner } from './types.ts';

export interface Hardware {
  mode: 'sim' | 'real';
  scanner: Scanner;
  printer: Printer;
}

export function createHardware(mode: 'sim' | 'real'): Hardware {
  return mode === 'real'
    ? { mode, scanner: new RealScanner(), printer: new RealPrinter() }
    : { mode, scanner: new SimScanner(), printer: new SimPrinter() };
}

export type { Printer, Scanner } from './types.ts';
export { HardwareError } from './types.ts';
