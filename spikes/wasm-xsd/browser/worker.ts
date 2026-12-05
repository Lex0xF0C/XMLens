import { BAD_INSTANCE, createLibxml2WasmCandidate, goodInstance } from '../harness';
import type { ResourceBundle } from '../../../packages/project/src/index';

interface Job {
  readonly bundle: ResourceBundle;
}

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

self.onmessage = async (event: MessageEvent<Job>) => {
  try {
    const t0 = performance.now();
    const candidate = await createLibxml2WasmCandidate();
    const prepared = await candidate.prepare(event.data.bundle, event.data.bundle.rootUri);
    const good = await prepared.validate(enc(goodInstance(3)), 'good.xml');
    const bad = await prepared.validate(enc(BAD_INSTANCE), 'bad.xml');
    prepared.dispose();
    self.postMessage({
      ok: true,
      goodValid: good.valid,
      badValid: bad.valid,
      badCount: bad.diagnostics.length,
      ms: Math.round(performance.now() - t0),
    });
  } catch (error) {
    self.postMessage({ ok: false, error: String(error).slice(0, 300) });
  }
};
