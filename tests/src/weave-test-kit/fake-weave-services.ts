// Weave test kit. Source: upgrade-0.7/.sdd/2026-12-24-tool-tests/kit. Keep the copies the same.

/**
 * A stand-in for the `WeaveServices` that Moss passes to `AppletServices` calls.
 * A call that `handlers` does not answer throws, so a test shows each Moss call that the tool makes.
 */
export function fakeWeaveServices(handlers: Record<string, (...args: any[]) => any> = {}): any {
  return new Proxy(handlers, {
    get(target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      return () => {
        throw new Error(`fakeWeaveServices: the tool called ${prop}(), which this test does not answer`);
      };
    },
  });
}

/** A 39-byte hash that stands for the applet. The tool only passes it on. */
export function fakeAppletHash(): Uint8Array {
  const hash = new Uint8Array(39);
  hash.set([132, 33, 36]);
  return hash;
}
