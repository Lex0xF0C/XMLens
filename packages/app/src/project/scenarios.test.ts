import { createEmptyManifest } from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import { addValidationScenario, removeScenario, validationScenarios } from './scenarios';

describe('scenarios', () => {
  it('adds validation scenarios with unique ids and removes them', () => {
    const base = createEmptyManifest('p');
    const a = addValidationScenario(base, { name: 'A', input: 'a.xml', schemaPath: 's.xsd' });
    const b = addValidationScenario(a.manifest, { name: 'B', input: 'b.xml', schemaPath: 's.xsd' });
    expect(a.id).toBe('validation-1');
    expect(b.id).toBe('validation-2');
    expect(validationScenarios(b.manifest).map((s) => s.name)).toEqual(['A', 'B']);
    expect(a.manifest.scenarios[0]?.resources).toEqual(['s.xsd']);
    const removed = removeScenario(b.manifest, 'validation-1');
    expect(removed.scenarios.map((s) => s.id)).toEqual(['validation-2']);
    const c = addValidationScenario(removed, { name: 'C', input: 'c.xml', schemaPath: 's.xsd' });
    expect(c.id).toBe('validation-1');
  });
});
