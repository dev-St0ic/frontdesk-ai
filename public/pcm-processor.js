class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.chunkSize = 1600; // 100ms at 16kHz
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const channelData = input[0];
    const ratio = sampleRate / this.targetRate;

    if (ratio <= 1.01) {
      for (let i = 0; i < channelData.length; i++) {
        this.buffer.push(channelData[i]);
      }
    } else {
      let idx = 0;
      while (idx < channelData.length) {
        this.buffer.push(channelData[Math.floor(idx)]);
        idx += ratio;
      }
    }

    while (this.buffer.length >= this.chunkSize) {
      const slice = this.buffer.splice(0, this.chunkSize);
      const pcm16 = new Int16Array(slice.length);
      let sumSq = 0;
      for (let i = 0; i < slice.length; i++) {
        const clamped = Math.max(-1, Math.min(1, slice[i]));
        sumSq += clamped * clamped;
        pcm16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }
      const rms = Math.sqrt(sumSq / slice.length);
      this.port.postMessage({ pcm16: pcm16.buffer, rms }, [pcm16.buffer]);
    }

    return true;
  }
}

registerProcessor("pcm-capture-processor", PcmCaptureProcessor);
