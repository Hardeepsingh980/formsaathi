import { GoogleGenAI, type FunctionResponse, type LiveServerMessage, type Session } from '@google/genai';
import { fetchLiveToken, type LiveTokenResponse } from '../api.ts';
import { MicCapture, PcmPlayer, int16ToBase64 } from './audio.ts';
import { BargeInGate } from './bargeIn.ts';
import type { CaptionAction } from './captions.ts';

export type SessionStatus = 'connecting' | 'live' | 'reconnecting' | 'ended' | 'error';

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

export interface ToolResult {
  response: Record<string, unknown>;
}

export interface LiveSessionEvents {
  onStatus: (status: SessionStatus, message?: string) => void;
  onCaption: (action: CaptionAction) => void;
  onSpeaking: (speaking: boolean) => void;
  onMicLevel: (level: number) => void;
  onToolCall: (call: ToolCall) => Promise<ToolResult>;
  /** A brand-new session replaced one that could not be resumed. Return context to send it. */
  onFreshSession?: () => string | undefined;
}

const MIC_MIME = 'audio/pcm;rate=16000';

const MAX_RECONNECTS = 3;

/**
 * One visitor conversation: mic → Gemini Live → speaker, plus captions and tool calls.
 * Construct it inside a tap handler (browsers only allow audio after a user gesture).
 * Nothing is recorded or stored; stop() drops everything.
 */
export class KioskLiveSession {
  private readonly events: LiveSessionEvents;
  private readonly ctx: AudioContext;
  private readonly mic: MicCapture;
  private readonly player: PcmPlayer;
  private ai: GoogleGenAI | null = null;
  private live: LiveTokenResponse | null = null;
  private conn: Session | null = null;
  private connId = 0;
  private handle: string | null = null;
  private setupComplete = false;
  private streaming = false;
  private stopped = false;
  private greeted = false;
  private reconnecting = false;
  private reconnects = 0;
  private pendingEvents: string[] = [];
  private readonly gate = new BargeInGate();

  constructor(events: LiveSessionEvents) {
    this.events = events;
    this.ctx = new AudioContext();
    this.mic = new MicCapture(this.ctx, (pcm, level) => this.onMicChunk(pcm, level));
    this.player = new PcmPlayer(this.ctx, (speaking) => this.events.onSpeaking(speaking));
  }

  async start(): Promise<void> {
    this.events.onStatus('connecting');
    try {
      void this.ctx.resume();
      const [live] = await Promise.all([fetchLiveToken(), this.mic.start()]);
      if (this.stopped) return;
      this.useToken(live);
      await this.connect(null);
    } catch (err) {
      this.fail(describeError(err));
    }
  }

  /** Tell the model something the screen or hardware did. Never shown as a caption. */
  sendEvent(text: string): void {
    if (!text || this.stopped) return;
    if (this.streaming && this.conn) this.conn.sendRealtimeInput({ text });
    else this.pendingEvents.push(text);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.streaming = false;
    this.connId++;
    try {
      this.conn?.close();
    } catch {
      // already closed
    }
    this.conn = null;
    this.mic.stop();
    this.player.flush();
    void this.ctx.close();
  }

  private useToken(live: LiveTokenResponse) {
    this.live = live;
    this.ai = new GoogleGenAI({ apiKey: live.token, httpOptions: { apiVersion: live.apiVersion } });
  }

  private async connect(handle: string | null): Promise<void> {
    const id = ++this.connId;
    this.setupComplete = false;
    this.streaming = false;
    const live = this.live!;
    const session = await this.ai!.live.connect({
      model: live.model,
      // The token locks the prompt, tools and captions; sessionResumption stays open so we can resume.
      config: { ...live.config, sessionResumption: handle ? { handle } : {} },
      callbacks: {
        onmessage: (msg) => id === this.connId && this.onMessage(msg),
        onerror: (e) => id === this.connId && void this.reconnect(e.message || 'connection error'),
        onclose: (e) => id === this.connId && this.onClose(e),
      },
    });
    if (this.stopped || id !== this.connId) {
      session.close();
      return;
    }
    this.conn = session;
    this.maybeBeginStreaming();
  }

  private maybeBeginStreaming(): void {
    if (this.streaming || !this.setupComplete || !this.conn) return;
    this.streaming = true;
    this.reconnects = 0;
    this.events.onStatus('live');
    if (!this.greeted) {
      this.greeted = true;
      // Kiosk speaks first. This text is model input only; it never appears as a caption.
      this.conn.sendRealtimeInput({ text: this.live!.openingPrompt });
    }
    for (const text of this.pendingEvents.splice(0)) this.conn.sendRealtimeInput({ text });
  }

  private onMicChunk(pcm: ArrayBuffer, level: number): void {
    this.events.onMicLevel(level);
    if (!this.streaming || !this.conn) return;
    for (const chunk of this.gate.process(pcm, level, this.player.speaking)) {
      this.conn.sendRealtimeInput({ audio: { data: int16ToBase64(chunk), mimeType: MIC_MIME } });
    }
  }


  private onMessage(msg: LiveServerMessage): void {
    if (this.stopped) return;

    if (msg.setupComplete) {
      this.setupComplete = true;
      this.maybeBeginStreaming();
    }

    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
      this.handle = msg.sessionResumptionUpdate.newHandle;
    }

    if (msg.toolCall?.functionCalls?.length) {
      void this.runTools(msg.toolCall.functionCalls);
    }

    const content = msg.serverContent;
    if (content) {
      if (content.interrupted) {
        this.player.flush();
        this.events.onCaption({ type: 'model-interrupted' });
      }
      for (const part of content.modelTurn?.parts ?? []) {
        const data = part.inlineData?.data;
        if (data && part.inlineData?.mimeType?.startsWith('audio/')) {
          this.player.enqueue(data, part.inlineData.mimeType);
        }
      }
      if (content.interimInputTranscription?.text) {
        this.events.onCaption({ type: 'user-interim', text: content.interimInputTranscription.text });
      }
      if (content.inputTranscription?.text) {
        this.events.onCaption({
          type: 'user-final',
          text: content.inputTranscription.text,
          lang: content.inputTranscription.languageCode,
        });
      }
      const said = cleanTranscript(content.outputTranscription?.text);
      if (said) this.events.onCaption({ type: 'model-text', text: said });
      if (content.turnComplete) {
        this.events.onCaption({ type: 'model-turn-complete' });
      }
    }

    if (msg.goAway) {
      // Connections last about 10 minutes. Move to a new one before this one is cut.
      void this.reconnect('goAway');
    }
  }

  private async runTools(calls: { id?: string; name?: string; args?: Record<string, unknown> }[]) {
    const conn = this.conn;
    const responses: FunctionResponse[] = await Promise.all(
      calls.map(async (fc) => {
        const name = fc.name ?? '';
        try {
          const result = await this.events.onToolCall({ name, args: fc.args ?? {} });
          return { id: fc.id, name, response: result.response };
        } catch (err) {
          return { id: fc.id, name, response: { ok: false, problem: `The kiosk had an error: ${describeError(err)}` } };
        }
      }),
    );
    if (!this.stopped && conn && conn === this.conn) conn.sendToolResponse({ functionResponses: responses });
  }

  private onClose(e: CloseEvent): void {
    if (this.stopped) return;
    // Closed before setup finished: the resumption handle was refused, so start fresh next time.
    if (!this.setupComplete) this.handle = null;
    void this.reconnect(e.reason ? `${e.reason} (code ${e.code})` : `connection closed (code ${e.code})`);
  }

  /** Resume with the latest handle; if that fails, start a fresh session and replay the form state. */
  private async reconnect(reason: string): Promise<void> {
    if (this.stopped || this.reconnecting) return;
    if (++this.reconnects > MAX_RECONNECTS) {
      this.fail(reason);
      return;
    }
    this.reconnecting = true;
    this.streaming = false;
    this.events.onStatus('reconnecting', reason);
    // Gemini refuses to resume while the old connection is open ("session is already connected"),
    // so close it first. Bumping connId makes its close event a no-op.
    const old = this.conn;
    this.conn = null;
    this.connId++;
    try {
      old?.close();
    } catch {
      // already closed
    }
    try {
      if (!this.handle) throw new Error('no resumption handle yet');
      await new Promise((r) => setTimeout(r, 300));
      await this.connect(this.handle);
    } catch {
      try {
        this.player.flush();
        this.useToken(await fetchLiveToken());
        this.handle = null;
        const context = this.events.onFreshSession?.();
        if (context) this.pendingEvents.unshift(context);
        await this.connect(null);
      } catch (err) {
        this.reconnecting = false;
        this.fail(describeError(err));
        return;
      }
    }
    this.reconnecting = false;
  }

  private fail(message: string): void {
    if (this.stopped) return;
    this.stop();
    this.events.onStatus('error', message);
  }
}

/** Drops non-speech markers the model sometimes emits while waiting, e.g. "<no speech>{pause}". */
export function cleanTranscript(text: string | undefined): string {
  if (!text) return '';
  return text
    .replace(/<[^>]*>|\{[^}]*\}/g, '')
    .replace(/\bresponse:\w+\{?\S*/g, ''); // tool-call syntax the model occasionally says out loud
}

function describeError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'NotAllowedError') {
    return 'Microphone permission was blocked. Allow the microphone for this page and try again.';
  }
  if (err instanceof DOMException && err.name === 'NotFoundError') {
    return 'No microphone found. Plug in the headset and try again.';
  }
  return err instanceof Error ? err.message : String(err);
}
