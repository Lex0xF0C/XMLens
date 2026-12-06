import type { MatrixCell, MatrixStatus } from '@xmlens/core';
import type { AppContext } from '../app/context';
import {
  buildProjectXsdBundle,
  buildXsdBundle,
  normalizeSelection,
  type BuildXsdBundleResult,
} from './xsdBundle';

export type MatrixSchemaSource =
  | { readonly kind: 'project'; readonly path: string }
  | { readonly kind: 'local'; readonly path: string };

export interface MatrixRequest {
  readonly schemas: readonly MatrixSchemaSource[];
  /** Every picked local file (schemas and their includes), by the name it was picked with. */
  readonly localFiles: readonly { readonly path: string; readonly bytes: Uint8Array }[];
  readonly instances: readonly { readonly label: string; readonly bytes: Uint8Array }[];
  readonly onProgress: (done: number, total: number) => void;
  readonly isCancelled: () => boolean;
}

const STATUS: Readonly<Record<string, MatrixStatus>> = {
  valid: 'valid',
  invalid: 'invalid',
  'schema-error': 'schema-error',
  'instance-error': 'instance-error',
  'engine-error': 'engine-error',
};

/**
 * Validates every instance against every schema through the shared XSD worker, one run at a time
 * (each run has the worker's own timeout). Returns cells as `[instance][schema]`; runs that were
 * not reached after cancellation stay `skipped`. Schemas are bundled once per schema.
 */
export async function runValidationMatrix(
  ctx: AppContext,
  req: MatrixRequest,
): Promise<MatrixCell[][]> {
  const cells: MatrixCell[][] = req.instances.map(() =>
    req.schemas.map(() => ({ status: 'skipped', errorCount: 0 })),
  );
  const total = req.schemas.length * req.instances.length;
  let done = 0;
  const project = req.schemas.some((s) => s.kind === 'project')
    ? await ctx.actions.loadProjectContext()
    : null;
  const local = normalizeSelection(req.localFiles);

  for (let s = 0; s < req.schemas.length; s += 1) {
    const source = req.schemas[s] as MatrixSchemaSource;
    let built: BuildXsdBundleResult;
    if (source.kind === 'project') {
      built =
        project === null
          ? { ok: false, diagnostics: [] }
          : await buildProjectXsdBundle(project.fs, project.manifest, project.paths, source.path);
    } else {
      built = await buildXsdBundle(local, source.path);
    }
    for (let i = 0; i < req.instances.length; i += 1) {
      if (req.isCancelled()) return cells;
      const row = cells[i] as MatrixCell[];
      if (!built.ok) {
        row[s] = { status: 'schema-error', errorCount: 1 };
      } else {
        const inst = req.instances[i] as MatrixRequest['instances'][number];
        const out = await ctx.clients.xsdWorkerClient.validate(
          built.bundle,
          inst.bytes,
          `matrix:${i}`,
        );
        if (out.status === 'cancelled') return cells;
        row[s] =
          out.status === 'ok'
            ? {
                status: STATUS[out.result.outcome] ?? 'engine-error',
                errorCount: out.result.diagnostics.filter((d) => d.severity === 'error').length,
              }
            : { status: out.status === 'timeout' ? 'timeout' : 'engine-error', errorCount: 1 };
      }
      done += 1;
      req.onProgress(done, total);
    }
  }
  return cells;
}
