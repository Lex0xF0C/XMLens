/** Pure helpers for validation scenarios stored in `xmlens.project.json`. */
import type { ProjectManifest, ProjectScenario } from '@xmlens/project';

import { isSchematronPath } from '../schematron/schematronSummary';

function usesSchematron(scenario: ProjectScenario): boolean {
  const resource = scenario.resources[0];
  return resource !== undefined && isSchematronPath(resource);
}

/** XSD validation scenarios (validation scenarios whose root resource is not a Schematron file). */
export function validationScenarios(manifest: ProjectManifest): readonly ProjectScenario[] {
  return manifest.scenarios.filter((s) => s.kind === 'validation' && !usesSchematron(s));
}

/**
 * Schematron validation scenarios: `kind: 'validation'` whose first resource is a `.sch` /
 * `.schematron` file. The optional `params.phase` selects the phase (no manifest schema change).
 */
export function schematronScenarios(manifest: ProjectManifest): readonly ProjectScenario[] {
  return manifest.scenarios.filter((s) => s.kind === 'validation' && usesSchematron(s));
}

function nextId(manifest: ProjectManifest, prefix = 'validation'): string {
  const used = new Set(manifest.scenarios.map((s) => s.id));
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${n}`;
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

/** Adds a Schematron scenario; an empty `phase` means the schema default. */
export function addSchematronScenario(
  manifest: ProjectManifest,
  scenario: {
    readonly name: string;
    readonly input: string;
    readonly schemaPath: string;
    readonly phase: string;
  },
): { readonly manifest: ProjectManifest; readonly id: string } {
  const id = nextId(manifest);
  const added: ProjectScenario = {
    id,
    kind: 'validation',
    name: scenario.name,
    input: scenario.input,
    resources: [scenario.schemaPath],
    params: scenario.phase === '' ? {} : { phase: scenario.phase },
  };
  return { manifest: { ...manifest, scenarios: [...manifest.scenarios, added] }, id };
}

/** XSLT transformation scenarios: `resources[0]` is the stylesheet, `params` its parameters. */
export function transformationScenarios(manifest: ProjectManifest): readonly ProjectScenario[] {
  return manifest.scenarios.filter((s) => s.kind === 'transformation');
}

/** Adds a transformation scenario: `input` is transformed with the stylesheet at `stylesheetPath`. */
export function addTransformationScenario(
  manifest: ProjectManifest,
  scenario: {
    readonly name: string;
    readonly input: string;
    readonly stylesheetPath: string;
    readonly params: Readonly<Record<string, string>>;
  },
): { readonly manifest: ProjectManifest; readonly id: string } {
  const id = nextId(manifest, 'transformation');
  const added: ProjectScenario = {
    id,
    kind: 'transformation',
    name: scenario.name,
    input: scenario.input,
    resources: [scenario.stylesheetPath],
    params: { ...scenario.params },
  };
  return { manifest: { ...manifest, scenarios: [...manifest.scenarios, added] }, id };
}

export function removeScenario(manifest: ProjectManifest, id: string): ProjectManifest {
  return { ...manifest, scenarios: manifest.scenarios.filter((s) => s.id !== id) };
}
