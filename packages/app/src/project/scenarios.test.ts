import { createEmptyManifest } from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import {
  addSchematronScenario,
  addValidationScenario,
  removeScenario,
  schematronScenarios,
  validationScenarios,
} from './scenarios';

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

  it('keeps Schematron and XSD scenarios apart and stores the phase in params', () => {
    const base = createEmptyManifest('p');
    const xsd = addValidationScenario(base, { name: 'X', input: 'a.xml', schemaPath: 's.xsd' });
    const sch = addSchematronScenario(xsd.manifest, {
      name: 'S',
      input: 'a.xml',
      schemaPath: 'rules.SCH',
      phase: 'strict',
    });
    const dflt = addSchematronScenario(sch.manifest, {
      name: 'D',
      input: 'a.xml',
      schemaPath: 'rules.sch',
      phase: '',
    });
    expect(validationScenarios(dflt.manifest).map((s) => s.name)).toEqual(['X']);
    const found = schematronScenarios(dflt.manifest);
    expect(found.map((s) => s.name)).toEqual(['S', 'D']);
    expect(found[0]?.params).toEqual({ phase: 'strict' });
    expect(found[1]?.params).toEqual({});
    expect(new Set(dflt.manifest.scenarios.map((s) => s.id)).size).toBe(3);
  });
});
