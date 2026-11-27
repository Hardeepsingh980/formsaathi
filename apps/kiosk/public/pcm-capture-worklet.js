// AudioWorklet: turns microphone audio into 16 kHz, 16-bit PCM chunks for the Gemini Live API.
// Runs on the audio thread. `sampleRate` is the AudioContext rate (usually 44.1k or 48k).
// Posts { pcm: ArrayBuffer (Int16 LE), level: 0..1 } roughly every 100 ms.

const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100 ms at 16 kHz

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.phase = 0; // fractional position carried across render blocks
    this.sum = 0;
    this.count = 0;
    this.out = new Int16Array(CHUNK_SAMPLES);
    this.outIndex = 0;
    this.energy = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      // Box-filter downsampling: average the input samples that fall into each output sample.
      this.sum += channel[i];
      this.count += 1;
      this.phase += 1;
      if (this.phase < this.ratio) continue;
      this.phase -= this.ratio;

      const sample = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.energy += sample * sample;
      this.out[this.outIndex++] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;

      if (this.outIndex === CHUNK_SAMPLES) {
        const level = Math.min(1, Math.sqrt(this.energy / CHUNK_SAMPLES) * 4);
        this.port.postMessage({ pcm: this.out.buffer, level }, [this.out.buffer]);
        this.out = new Int16Array(CHUNK_SAMPLES);
        this.outIndex = 0;
        this.energy = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor);
