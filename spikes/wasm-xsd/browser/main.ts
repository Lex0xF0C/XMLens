import { buildScenario, createXmllintWasmCandidate, goodInstance, prepareBundle } from '../harness';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);

async function viaWorker(): Promise<unknown> {
  const { bundle } = await prepareBundle(buildScenario(0));
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: 'timeout 15s' }), 15000);
    worker.onmessage = (event) => {
      clearTimeout(timer);
      resolve(event.data);
    };
    worker.onerror = (event) => {
      clearTimeout(timer);
      resolve({ ok: false, error: `worker error: ${event.message}` });
    };
    worker.postMessage({ bundle });
  });
}

async function viaXmllint(): Promise<unknown> {
  try {
    const { bundle } = await prepareBundle(buildScenario(0));
    const candidate = await createXmllintWasmCandidate(512);
    const prepared = await candidate.prepare(bundle, bundle.rootUri);
    const t0 = performance.now();
    const good = await prepared.validate(enc(goodInstance(3)), 'good.xml');
    return {
      ok: true,
      goodValid: good.valid,
      thrown: good.thrown,
      ms: Math.round(performance.now() - t0),
    };
  } catch (error) {
    return { ok: false, error: String(error).slice(0, 300) };
  }
}

const result = { libxml2Wasm: await viaWorker(), xmllintWasm: await viaXmllint() };
(globalThis as unknown as { __spikeResult: unknown }).__spikeResult = result;
const out = document.getElementById('out');
if (out) {
  out.textContent = JSON.stringify(result);
}
