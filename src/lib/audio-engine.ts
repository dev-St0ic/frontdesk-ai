"use client";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export class MicCapture {
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private muted = false;

  async start(
    onChunk: (base64Pcm16: string) => void,
    onVolume: (rms: number) => void
  ): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.context = new AudioContext({ sampleRate: 16000 });
    await this.context.audioWorklet.addModule("/pcm-processor.js");

    const source = this.context.createMediaStreamSource(this.stream);
    this.workletNode = new AudioWorkletNode(this.context, "pcm-capture-processor");

    this.workletNode.port.onmessage = (event: MessageEvent<{ pcm16: ArrayBuffer; rms: number }>) => {
      if (this.muted) {
        onVolume(0);
        return;
      }
      onVolume(Math.min(1, event.data.rms * 5));
      onChunk(arrayBufferToBase64(event.data.pcm16));
    };

    source.connect(this.workletNode);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  async stop() {
    this.workletNode?.disconnect();
    this.workletNode = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
  }
}

export class PcmSpeaker {
  private context: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private onVolumeChange?: (level: number) => void;

  constructor(onVolumeChange?: (level: number) => void) {
    this.onVolumeChange = onVolumeChange;
  }

  private ensureContext(): AudioContext {
    if (!this.context || this.context.state === "closed") {
      this.context = new AudioContext({ sampleRate: 24000 });
      this.nextPlayTime = this.context.currentTime;
    }
    if (this.context.state === "suspended") {
      void this.context.resume();
    }
    return this.context;
  }

  enqueue(base64Pcm24k: string) {
    const ctx = this.ensureContext();
    const int16 = base64ToInt16Array(base64Pcm24k);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    let sumSq = 0;
    for (let i = 0; i < int16.length; i++) {
      const sample = int16[i] / 32768;
      float32[i] = sample;
      sumSq += sample * sample;
    }
    const rms = Math.min(1, Math.sqrt(sumSq / int16.length) * 4.5);
    this.onVolumeChange?.(rms);

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.015, this.nextPlayTime);
    source.start(startAt);
    this.nextPlayTime = startAt + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onVolumeChange?.(0);
      }
    };
  }

  clear() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    if (this.context) {
      this.nextPlayTime = this.context.currentTime;
    }
    this.onVolumeChange?.(0);
  }

  async close() {
    this.clear();
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
  }
}
