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

/** Paths of the `.xsd` files stored in the current Project (empty when there is none). */
export async function listProjectSchemaPaths(ctx: AppContext): Promise<string[]> {
  const project = await ctx.actions.loadProjectContext();
  return project === null ? [] : project.paths.filter((p) => /\.xsd$/i.test(p)).sort();
}

/** Text of a Project schema and of its include/import closure (without the root itself). */
export async function loadProjectSchemaClosure(
  ctx: AppContext,
  path: string,
): Promise<{ text: string; additional: string[] } | undefined> {
  const project = await ctx.actions.loadProjectContext();
  if (project === null) return undefined;
  const built = await buildProjectXsdBundle(project.fs, project.manifest, project.paths, path);
  if (!built.ok) return undefined;
  const decoder = new TextDecoder('utf-8');
  const root = built.bundle.entries.get(built.bundle.rootUri);
  if (root === undefined) return undefined;
  return {
    text: decoder.decode(root),
    additional: [...built.bundle.entries]
      .filter(([uri]) => uri !== built.bundle.rootUri)
      .map(([, bytes]) => decoder.decode(bytes)),
  };
}
