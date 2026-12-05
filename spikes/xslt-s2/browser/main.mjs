// Runs one engine in a module Worker; reports to window.__spikeResult.
const params = new URLSearchParams(location.search);
const engine = params.get('engine');
const mode = params.get('mode') ?? 'corpus';
const arg = params.get('arg');
const noguard = params.get('noguard') === '1' ? '?noguard=1' : '';
const workers = {
  libxslt: () =>
    new Worker(new URL('./w-libxslt.mjs', import.meta.url) + noguard, { type: 'module' }),
  pretext: () =>
    new Worker(new URL('./w-pretext.mjs', import.meta.url) + noguard, { type: 'module' }),
  xsltjs: () => new Worker(new URL('./w-xsltjs.mjs', import.meta.url), { type: 'module' }),
};
const w = workers[engine]();
w.onmessage = (e) => (globalThis.__spikeResult = e.data);
w.onerror = (e) => (globalThis.__spikeResult = { fatal: String(e.message ?? e) });
w.postMessage({ mode, arg, isolated: globalThis.crossOriginIsolated });
