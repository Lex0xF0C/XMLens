import { buildProjectXsdBundle } from './xsdBundle';
import type { AppContext } from '../app/context';

/**
 * Texts of the schema documents reachable (`xs:include`/`xs:import` closure) from the active tab's
 * Project file, excluding the root itself. Empty when the tab is not bound to the current Project.
 */
export async function loadProjectSchemaTexts(ctx: AppContext): Promise<string[]> {
  const { state, actions } = ctx;
  const binding = state.projectBindings.get(state.tabsManager.activeTabId);
  const project = binding === undefined ? null : await actions.loadProjectContext();
  if (binding === undefined || project === null || binding.projectId !== project.projectId) {
    return [];
  }
  const built = await buildProjectXsdBundle(
    project.fs,
    project.manifest,
    project.paths,
    binding.path,
  );
  if (!built.ok) {
    return [];
  }
  const decoder = new TextDecoder('utf-8');
  return [...built.bundle.entries]
    .filter(([uri]) => uri !== built.bundle.rootUri)
    .map(([, bytes]) => decoder.decode(bytes));
}
