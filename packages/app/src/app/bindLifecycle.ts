/** Page teardown. */
import { render } from 'preact';
import type { AppContext } from './context';

export function bindLifecycle(ctx: AppContext): void {
  const { state, actions } = ctx;
  const { outlineBody, statsBody, treemapBody } = ctx.dom;
  const {
    workerClient,
    xpathWorkerClient,
    analysisWorkerClient,
    statsWorkerClient,
    treemapWorkerClient,
  } = ctx.clients;

  window.addEventListener('pagehide', () => {
    actions.clearDebounce();
    actions.clearXPathDebounce();
    actions.clearOutlineDebounce();
    actions.clearStatsDebounce();
    actions.clearTreemapDebounce();
    state.editor?.dispose();
    workerClient.dispose();
    xpathWorkerClient.dispose();
    analysisWorkerClient.dispose();
    statsWorkerClient.dispose();
    treemapWorkerClient.dispose();
    ctx.clients.xsdWorkerClient.dispose();
    render(null, outlineBody);
    render(null, statsBody);
    render(null, treemapBody);
  });
}
