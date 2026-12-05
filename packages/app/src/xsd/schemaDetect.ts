/** Finds the schema a document points at (`xsi:schemaLocation`, `xml-model`) inside a Project. */
import { createGenericReferenceExtractor, type ResourceResolver } from '@xmlens/project';

export interface DetectedSchema {
  /** Project path of the located `.xsd` file. */
  readonly path: string;
  readonly kind: 'xsi-schemaLocation' | 'xsi-noNamespaceSchemaLocation' | 'xml-model';
  /** Reference text exactly as written in the document. */
  readonly ref: string;
}

const PROJECT_PREFIX = 'project:/';
const extractor = createGenericReferenceExtractor();

/**
 * Returns the first declared schema reference that resolves to a Project file. Relative
 * references resolve against `documentPath`; for an unsaved document (`null`) only references
 * that an XML Catalog maps into the Project can match (`ADR-0016`).
 */
export function detectProjectSchema(
  text: string,
  documentPath: string | null,
  resolver: ResourceResolver,
  projectPaths: ReadonlySet<string>,
): DetectedSchema | null {
  const { references } = extractor.extract({ text });
  for (const ref of references) {
    if (
      ref.kind !== 'xsi-schemaLocation' &&
      ref.kind !== 'xsi-noNamespaceSchemaLocation' &&
      !(ref.kind === 'xml-model' && ref.nature === 'xsd')
    ) {
      continue;
    }
    const located = resolver.locate({
      uri: ref.ref,
      ...(documentPath !== null ? { baseUri: `${PROJECT_PREFIX}${documentPath}` } : {}),
      nature: 'xsd',
    });
    if (!located.ok || !located.uri.startsWith(PROJECT_PREFIX)) {
      continue;
    }
    let path: string;
    try {
      path = decodeURIComponent(located.uri.slice(PROJECT_PREFIX.length));
    } catch {
      continue;
    }
    if (projectPaths.has(path)) {
      return { path, kind: ref.kind, ref: ref.ref };
    }
  }
  return null;
}
