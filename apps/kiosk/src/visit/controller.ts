// One visitor visit: voice session + form engine + hardware + timers.
// React only reads snapshots from here and calls the tap handlers.

import { fetchFilledPdf, notifyStaff, scanCard } from '../api.ts';
import { FormEngine, nextAskField, nextStep, phaseOf, type FormState, type Phase } from '../form/engine.ts';
import { dispatchTool } from '../form/tools.ts';
import type { FormTemplate } from '../form/types.ts';
import { createHardware, HardwareError, type Hardware } from '../hardware/index.ts';
import { simStore } from '../hardware/sim.ts';
import { LANGUAGES } from '../languages.ts';
import { captionsReducer, captionText, initialCaptions, type CaptionAction, type CaptionState } from '../live/captions.ts';
import { LanguageTracker } from '../live/script.ts';
import { KioskLiveSession, type SessionStatus } from '../live/liveSession.ts';

export type VisitStatus = 'idle' | SessionStatus;

export interface VisitSnapshot {
  status: VisitStatus;
  error: string | null;
  speaking: boolean;
  micLevel: number;
  /** Background noise floor, 0..1. */
  noise: number;
  captions: CaptionState;
  form: FormState;
  phase: Phase;
  printer: 'idle' | 'printing' | 'done' | 'error';
  printerProblem: string | null;
  staffCalled: boolean;
  /** Seconds left before the kiosk wipes itself after printing. */
  countdown: number | null;
}

const SILENCE_PROMPT_S = 20;
const SILENCE_RESET_S = 60;
const WIPE_AFTER_PRINT_S = 10;
const NOISE_FLOOR_HIGH = 0.22;
const NOISE_HIGH_FOR_S = 10;
const STAFF_BANNER_MS = 20_000;

export class VisitController {
  private hardware: Hardware = createHardware('sim');
  private readonly engine = new FormEngine();
  private session: KioskLiveSession | null = null;
  private snap: VisitSnapshot;
  private readonly listeners = new Set<() => void>();
  private visitId = 0;
  private lastActivity = Date.now();
  private silencePrompted = false;
  private scanInFlight = false;
  private printStarted = false;
  private levels: number[] = [];
  private noisySeconds = 0;
  private noiseWarned = false;
  private speechChunks = 0;
  private language = new LanguageTracker();
  private held = false;
  private tick: number | undefined;
  private staffTimer: number | undefined;

  constructor() {
    this.snap = this.idleSnapshot();
    this.engine.subscribe((form) => this.onFormChange(form));
  }

  // ----- Store plumbing for useSyncExternalStore -----

  getSnapshot = () => this.snap;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private patch(p: Partial<VisitSnapshot>) {
    this.snap = { ...this.snap, ...p };
    for (const fn of this.listeners) fn();
  }

  private idleSnapshot(): VisitSnapshot {
    return {
      status: 'idle',
      error: null,
      speaking: false,
      micLevel: 0,
      noise: 0,
      captions: initialCaptions,
      form: this.engine.state,
      phase: phaseOf(this.engine.state),
      printer: 'idle',
      printerProblem: null,
      staffCalled: false,
      countdown: null,
    };
  }

  configure(templates: FormTemplate[], hardwareMode: 'sim' | 'real') {
    this.hardware = createHardware(hardwareMode);
    this.engine.reset(templates);
  }

  // ----- Visit lifecycle -----

  /** Call directly from the Start tap so the browser allows audio. */
  start() {
    this.end();
    const id = ++this.visitId;
    this.lastActivity = Date.now();
    const session = new KioskLiveSession({
      onStatus: (status, message) => {
        if (id !== this.visitId) return;
        this.touch();
        this.patch({ status, error: status === 'error' ? (message ?? 'Something went wrong.') : this.snap.error });
        if (status === 'error' || status === 'ended') this.patch({ speaking: false, micLevel: 0 });
      },
      onCaption: (action) => id === this.visitId && this.onCaption(action),
      onSpeaking: (speaking) => {
        if (id !== this.visitId) return;
        this.touch();
        this.patch({ speaking });
      },
      onMicLevel: (level) => id === this.visitId && this.onMicLevel(level),
      onToolCall: async ({ name, args }) => {
        this.touch();
        return dispatchTool(this.engine, name, args, { onStaff: () => this.callStaff('voice') });
      },
      onFreshSession: () => this.engine.summaryForModel(),
    });
    this.session = session;
    this.patch({ ...this.idleSnapshot(), status: 'connecting' });
    this.tick = window.setInterval(() => this.onTick(), 1000);
    void session.start();
  }

  /** End the visit and wipe everything: captions, form values, printed PDF. */
  end() {
    this.visitId++;
    this.session?.stop();
    this.session = null;
    this.hardware.scanner.cancel();
    simStore.clearPrinted();
    window.clearInterval(this.tick);
    window.clearTimeout(this.staffTimer);
    this.scanInFlight = false;
    this.printStarted = false;
    this.silencePrompted = false;
    this.levels = [];
    this.noisySeconds = 0;
    this.noiseWarned = false;
    this.speechChunks = 0;
    this.held = false;
    this.language = new LanguageTracker();
    this.engine.reset();
    this.snap = this.idleSnapshot();
    for (const fn of this.listeners) fn();
  }

  private send(text: string) {
    const language = this.engine.state.visitorLanguage;
    this.session?.sendEvent(language ? `${text} Speak to the visitor in ${language}.` : text);
  }

  private touch() {
    this.lastActivity = Date.now();
    this.silencePrompted = false;
  }

  private onCaption(action: CaptionAction) {
    if (action.type === 'user-final' || action.type === 'user-interim' || action.type === 'model-text') this.touch();
    let captions = captionsReducer(this.snap.captions, action);
    if (action.type === 'user-final') {
      const turn = [...captions.turns].reverse().find((x) => x.role === 'user');
      const text = turn ? captionText(turn) : '';
      this.engine.noteVisitorSpoke(text);
      // Recorded for tool replies (speak_to_visitor_in) and kiosk events. Not sent as its own
      // message: text input interrupts whatever the kiosk is saying, which cut off its first reply.
      const changed = this.language.observe(text);
      if (changed) this.engine.setVisitorLanguage(LANGUAGES[changed].english);
    }
    // The pill shows the settled language, not each utterance's guess.
    if (this.language.current) captions = { ...captions, detectedLang: this.language.current };
    this.patch({ captions });
  }

  private onMicLevel(level: number) {
    this.levels.push(level);
    if (this.levels.length > 60) this.levels.shift();
    const sorted = [...this.levels].sort((a, b) => a - b);
    const noise = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
    // A burst of speech well above the background counts as the visitor speaking,
    // even before (or without) a transcription arriving.
    const speech = level > Math.max(0.15, noise * 2);
    this.speechChunks = speech ? this.speechChunks + 1 : 0;
    if (this.speechChunks === 3 && !this.snap.speaking) this.engine.noteVisitorSpoke();
    this.patch({ micLevel: level, noise });
  }

  /** Pause the silence and wipe timers (e.g. while the printed-PDF preview is open). */
  setHold(held: boolean) {
    this.held = held;
    this.touch();
  }

  private onTick() {
    const s = this.snap;
    if (s.status !== 'live') return;
    if (this.held) {
      this.touch();
      return;
    }

    // Wipe countdown after printing; held while the kiosk is still talking.
    if (s.phase === 'print' && s.printer === 'done') {
      const next = s.speaking ? WIPE_AFTER_PRINT_S : (s.countdown ?? WIPE_AFTER_PRINT_S) - 1;
      if (next <= 0) this.end();
      else this.patch({ countdown: next });
      return;
    }

    // Noise: warn once if the background stays loud.
    this.noisySeconds = s.noise > NOISE_FLOOR_HIGH ? this.noisySeconds + 1 : 0;
    if (this.noisySeconds >= NOISE_HIGH_FOR_S && !this.noiseWarned) {
      this.noiseWarned = true;
      this.send('[Kiosk event] The room is noisy (background noise is high). Ask them kindly to put on the headset.');
    }

    // Silence: nudge at 20 s, wipe at 60 s. Not while scanning or printing.
    if (s.speaking || this.scanInFlight || s.phase === 'print') {
      this.touch();
      return;
    }
    const idle = (Date.now() - this.lastActivity) / 1000;
    if (idle >= SILENCE_RESET_S) {
      this.end();
    } else if (idle >= SILENCE_PROMPT_S && !this.silencePrompted) {
      this.silencePrompted = true;
      this.send('[Kiosk event] The visitor has been silent for 20 seconds. Gently ask if they are still there.');
    }
  }

  // ----- Reacting to form changes (scanner, printer) -----

  private onFormChange(form: FormState) {
    const phase = phaseOf(form);
    this.snap = { ...this.snap, form, phase };
    for (const fn of this.listeners) fn();
    if (this.snap.status === 'idle') return;
    if (form.scan.status === 'waiting' && !this.scanInFlight) void this.runScan();
    if (phase === 'print' && !this.printStarted) void this.runPrint();
  }

  private async runScan() {
    const id = this.visitId;
    this.scanInFlight = true;
    try {
      const image = await this.hardware.scanner.scan();
      if (id !== this.visitId) return;
      this.engine.scanStarted();
      const result = await scanCard(image);
      if (id !== this.visitId) return;
      this.send(this.engine.scanSucceeded(result));
    } catch (err) {
      if (id !== this.visitId || (err instanceof HardwareError && err.kind === 'cancelled')) return;
      this.send(this.engine.scanFailed(err instanceof Error ? err.message : 'scan failed'));
      if (this.engine.state.scan.status === 'failed') {
        window.setTimeout(() => id === this.visitId && this.engine.rearmScan(), 2500);
      }
    } finally {
      if (id === this.visitId) this.scanInFlight = false;
    }
  }

  private async runPrint() {
    const id = this.visitId;
    const template = this.engine.state.template;
    if (!template) return;
    this.printStarted = true;
    this.patch({ printer: 'printing', printerProblem: null });
    try {
      const pdf = await fetchFilledPdf(template.id, this.engine.pdfValues());
      if (id !== this.visitId) return;
      await this.hardware.printer.print(pdf);
      if (id !== this.visitId) return;
      this.patch({ printer: 'done', countdown: WIPE_AFTER_PRINT_S });
    } catch (err) {
      if (id !== this.visitId) return;
      const problem = err instanceof Error ? err.message : 'printing failed';
      this.patch({ printer: 'error', printerProblem: problem });
      this.callStaff('system');
      this.send(`[Kiosk event] Printing failed (${problem}). Staff has been called. Tell the visitor kindly that someone is coming to help, and to wait here.`);
    }
  }

  /** Retry printing after staff fixed the printer (dev panel / staff action). */
  retryPrint() {
    if (this.snap.phase !== 'print') return;
    this.printStarted = false;
    void this.runPrint();
  }

  // ----- Staff -----

  callStaff(from: 'button' | 'voice' | 'system') {
    this.touch();
    if (!this.snap.staffCalled) void notifyStaff().catch(() => undefined);
    this.patch({ staffCalled: true });
    window.clearTimeout(this.staffTimer);
    this.staffTimer = window.setTimeout(() => this.patch({ staffCalled: false }), STAFF_BANNER_MS);
    if (from === 'button') {
      this.send('[Kiosk event] The visitor pressed "Call staff". Staff has been notified. Tell them someone is coming, and keep helping while they wait.');
    }
  }

  // ----- Touch fallbacks: every tap is also told to the model -----

  tapChoice(fieldId: string, option: string, label: string) {
    this.touch();
    const field = this.engine.state.template?.fields.find((f) => f.id === fieldId);
    let value = option;
    if (field?.multi) {
      // Multi-select: a tap toggles that box.
      const current = (this.engine.state.values[fieldId]?.value ?? '').split(',').filter(Boolean);
      const next = current.includes(option) ? current.filter((v) => v !== option) : [...current, option];
      if (next.length === 0) return;
      value = next.join(',');
    }
    const r = this.engine.setChoice(fieldId, value, 'touch');
    if (r.ok) {
      this.send(`[Kiosk event] The visitor tapped "${label}" for ${fieldId} on the screen (saved). Next: ${JSON.stringify(nextStep(this.engine.state))}`);
    }
  }

  tapLooksRight() {
    this.touch();
    this.send(this.engine.acceptScan());
  }

  tapNoCard() {
    this.touch();
    this.hardware.scanner.cancel();
    this.send(this.engine.skipScan());
  }

  tapNext() {
    this.touch();
    const f = nextAskField(this.engine.state);
    if (!f) return;
    this.send(
      f.required
        ? `[Kiosk event] The visitor tapped "Next", but ${f.id} is required. Ask it again kindly.`
        : `[Kiosk event] The visitor tapped "Next" to skip ${f.id}. Call set_field with an empty value for it, then continue.`,
    );
  }

  tapExitDigits() {
    this.touch();
    this.engine.exitDigitMode();
    this.send('[Kiosk event] The visitor tapped "Back to questions". Ask the last question again in the normal way.');
  }

  tapPrint() {
    this.touch();
    this.send('[Kiosk event] The visitor tapped "Yes, print". If you have read every detail back, call finish_form now.');
  }

  tapChange() {
    this.touch();
    this.send('[Kiosk event] The visitor tapped "Change something". Ask which detail is wrong.');
  }
}

export const visit = new VisitController();
