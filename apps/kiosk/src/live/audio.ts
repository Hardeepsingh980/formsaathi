// Microphone capture (16 kHz PCM16 out) and model audio playback (24 kHz PCM16 in).
// Both share one AudioContext, which must be created inside a tap handler.

const WORKLET_URL = '/pcm-capture-worklet.js';

export class MicCapture {
  private readonly ctx: AudioContext;
  private readonly onChunk: (pcm: ArrayBuffer, level: number) => void;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private stopped = false;

  constructor(ctx: AudioContext, onChunk: (pcm: ArrayBuffer, level: number) => void) {
    this.ctx = ctx;
    this.onChunk = onChunk;
  }

  async start(): Promise<void> {
    this.stopped = false;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    try {
      await this.ctx.audioWorklet.addModule(WORKLET_URL);
    } catch (err) {
      this.stop();
      throw err;
    }
    // stop() may have run while we waited for permission; don't leave the mic on.
    if (this.stopped) {
      this.stop();
      return;
    }
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'pcm-capture');
    this.node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      this.onChunk(e.data.pcm, e.data.level);
    };
    // A silent sink keeps the worklet in the rendering graph on every browser.
    this.sink = this.ctx.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.node).connect(this.sink).connect(this.ctx.destination);
  }

  stop(): void {
    this.stopped = true;
    if (this.node) this.node.port.onmessage = null;
    this.source?.disconnect();
    this.node?.disconnect();
    this.sink?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.source = this.node = this.sink = null;
  }
}

export class PcmPlayer {
  private readonly ctx: AudioContext;
  private readonly onSpeakingChange: (speaking: boolean) => void;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private nextStart = 0;

  /** True while kiosk speech is playing (or queued). */
  get speaking(): boolean {
    return this.sources.size > 0;
  }

  constructor(ctx: AudioContext, onSpeakingChange: (speaking: boolean) => void) {
    this.ctx = ctx;
    this.onSpeakingChange = onSpeakingChange;
  }

  /** Queue a base64 PCM16 chunk right after whatever is already playing. */
  enqueue(base64: string, mimeType = ''): void {
    const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1]) || 24000;
    const samples = base64ToInt16(base64);
    if (samples.length === 0) return;

    const buffer = this.ctx.createBuffer(1, samples.length, rate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i]! / 32768;

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);
    const start = Math.max(this.ctx.currentTime + 0.03, this.nextStart);
    src.start(start);
    this.nextStart = start + buffer.duration;

    const wasIdle = this.sources.size === 0;
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0) this.onSpeakingChange(false);
    };
    if (wasIdle) this.onSpeakingChange(true);
  }

  /** Stop immediately (the visitor interrupted, or the session ended). */
  flush(): void {
    for (const src of this.sources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    const wasSpeaking = this.sources.size > 0;
    this.sources.clear();
    this.nextStart = 0;
    if (wasSpeaking) this.onSpeakingChange(false);
  }
}

export function int16ToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length & ~1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer); // PCM16 little-endian, same as every browser platform
}
