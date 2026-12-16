class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (channel) {
      const samples = Int16Array.from(channel, (sample) =>
        Math.max(-32768, Math.min(32767, sample * 32768)),
      );
      this.port.postMessage(samples.buffer, [samples.buffer]);
    }
    return true;
  }
}
registerProcessor("ago-capture", Capture);
