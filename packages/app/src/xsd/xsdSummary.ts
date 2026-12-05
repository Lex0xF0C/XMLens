import type { XsdOutcome } from '@xmlens/workers';
import type { ValidationMessageKey } from '../validationView';

/** Outcome of the last XSD run on a tab (`timeout` is added by the app when the worker stops). */
export type XsdRunOutcome = XsdOutcome | 'timeout';

export function xsdSummaryKey(outcome: XsdRunOutcome): ValidationMessageKey {
  switch (outcome) {
    case 'valid':
      return 'xsd.result.valid';
    case 'invalid':
      return 'xsd.result.invalid';
    case 'schema-error':
      return 'xsd.result.schemaError';
    case 'instance-error':
      return 'xsd.result.instanceError';
    case 'timeout':
      return 'xsd.result.timeout';
    case 'engine-error':
      return 'xsd.result.engineError';
  }
}
