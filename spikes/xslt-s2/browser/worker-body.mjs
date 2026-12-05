import { runCorpus, runPerf } from '../runner.mjs';
export function install(engine) {
  self.onmessage = async (e) => {
    const { mode, arg, isolated } = e.data;
    try {
      const out =
        mode === 'perf'
          ? await runPerf(engine, arg)
          : await runCorpus(engine, { only: arg ? [arg] : null });
      self.postMessage({
        ok: true,
        isolated,
        sab: typeof SharedArrayBuffer,
        jspi: typeof WebAssembly.Suspending,
        out,
      });
    } catch (err) {
      self.postMessage({
        ok: false,
        isolated,
        sab: typeof SharedArrayBuffer,
        jspi: typeof WebAssembly.Suspending,
        error: String(err?.stack ?? err).slice(0, 400),
      });
    }
  };
}
