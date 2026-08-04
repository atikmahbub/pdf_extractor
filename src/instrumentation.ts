/** Browser geometry shim required by pdf.js 6 when Next runs on Node 20. */
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || typeof globalThis.DOMMatrix !== "undefined") return;

  class ServerDomMatrix {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
    constructor(init?: number[]) {
      if (init && init.length >= 6) [this.a, this.b, this.c, this.d, this.e, this.f] = init;
    }
  }

  Object.defineProperty(globalThis, "DOMMatrix", {
    value: ServerDomMatrix,
    configurable: true,
    writable: true,
  });
}
