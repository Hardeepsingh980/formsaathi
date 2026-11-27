// Barge-in gate: while the kiosk is talking, background noise must not cut it off.
// Only clear, sustained speech gets through (so the visitor can still interrupt, but a cough,
// a fan or people talking nearby can't). Everything else is replaced with silence, which keeps
// the audio stream steady. When the gate opens, the held-back audio is sent too, so the
// visitor's first word isn't lost. When the kiosk is quiet, all audio passes untouched.
//
// Mic levels are 0..1 (RMS x 4); normal speech near the mic is ~0.3-0.8, room noise ~0.02-0.15.

export const BARGE_IN_MIN_LEVEL = 0.25; // never open the gate below this
const BARGE_IN_OVER_NOISE = 3; // ...or below 3x the background noise
const BARGE_IN_CHUNKS = 3; // 3 x 100 ms of clear speech to interrupt
const GATE_CLOSE_CHUNKS = 8; // 0.8 s below the threshold closes it again

export class BargeInGate {
  private noiseFloor = 0.05;
  private open = false;
  private loudChunks = 0;
  private quietChunks = 0;
  private held: ArrayBuffer[] = [];

  /** Returns the chunks to send to Gemini for this 100 ms of mic audio. */
  process(pcm: ArrayBuffer, level: number, kioskSpeaking: boolean): ArrayBuffer[] {
    const threshold = Math.max(BARGE_IN_MIN_LEVEL, this.noiseFloor * BARGE_IN_OVER_NOISE);
    // Track the background level from quiet moments only.
    if (level < threshold) this.noiseFloor = this.noiseFloor * 0.97 + Math.min(level, 0.2) * 0.03;

    if (!kioskSpeaking) {
      this.open = false;
      this.loudChunks = 0;
      this.held = [];
      return [pcm];
    }
    if (this.open) {
      this.quietChunks = level < threshold * 0.6 ? this.quietChunks + 1 : 0;
      if (this.quietChunks >= GATE_CLOSE_CHUNKS) this.open = false;
      return [pcm];
    }
    this.held.push(pcm);
    if (this.held.length > BARGE_IN_CHUNKS) this.held.shift();
    this.loudChunks = level >= threshold ? this.loudChunks + 1 : 0;
    if (this.loudChunks >= BARGE_IN_CHUNKS) {
      this.open = true;
      this.quietChunks = 0;
      const out = this.held;
      this.held = [];
      return out;
    }
    return [new ArrayBuffer(pcm.byteLength)]; // silence
  }
}
