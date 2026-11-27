import { useSyncExternalStore } from 'react';
import { simStore } from '../hardware/sim.ts';
import { visit, type VisitSnapshot } from './controller.ts';

export function useVisit(): VisitSnapshot {
  return useSyncExternalStore(visit.subscribe, visit.getSnapshot);
}

export function useSimHardware() {
  useSyncExternalStore(simStore.subscribe, simStore.getVersion);
  return simStore;
}
