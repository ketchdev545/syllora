// Récupère le son brut du micro, bloc par bloc (AudioWorklet).
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(2048);
    this.n = 0;
  }
  process(inputs) {
    const canal = inputs[0]?.[0];
    if (!canal) return true;
    for (let i = 0; i < canal.length; i++) {
      this.buffer[this.n++] = canal[i];
      if (this.n === this.buffer.length) {
        this.port.postMessage(this.buffer.slice());
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
