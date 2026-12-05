/** Pure helpers for validation scenarios stored in `xmlens.project.json`. */
import type { ProjectManifest, ProjectScenario } from '@xmlens/project';

export function validationScenarios(manifest: ProjectManifest): readonly ProjectScenario[] {
  return manifest.scenarios.filter((s) => s.kind === 'validation');
}

function nextId(manifest: ProjectManifest): string {
  const used = new Set(manifest.scenarios.map((s) => s.id));
  for (let n = 1; ; n += 1) {
    const id = `validation-${n}`;
    if (!used.has(id)) {
      return id;
    }
  }
}

/**
 * Adds a validation scenario: `input` is validated against `schemaPath` (the root schema; the
 * other schema files are discovered through its imports and catalogs).
 */
export function addValidationScenario(
  manifest: ProjectManifest,
  scenario: { readonly name: string; readonly input: string; readonly schemaPath: string },
): { readonly manifest: ProjectManifest; readonly id: string } {
  const id = nextId(manifest);
  const added: ProjectScenario = {
    id,
    kind: 'validation',
    name: scenario.name,
    input: scenario.input,
    resources: [scenario.schemaPath],
    params: {},
  };
  return { manifest: { ...manifest, scenarios: [...manifest.scenarios, added] }, id };
}

export function removeScenario(manifest: ProjectManifest, id: string): ProjectManifest {
  return { ...manifest, scenarios: manifest.scenarios.filter((s) => s.id !== id) };
}
