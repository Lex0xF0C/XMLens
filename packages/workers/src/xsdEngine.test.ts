import {
  buildResourceBundle,
  createResourceResolver,
  MemoryFs,
  parseCatalog,
  type ResourceBundle,
} from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import { computeLineStarts, validateAgainstXsd } from './xsdEngine';
import { handleXsdRequest } from './xsdWorker';
import { XSD_PROTOCOL_VERSION } from './xsdProtocol';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const XS = 'http://www.w3.org/2001/XMLSchema';
const NS = 'urn:test:main';
const COMMON = 'urn:test:common';
const REMOTE = 'http://example.invalid/common.xsd';

const schema = (ns: string, body: string, decls = ''): string =>
  `<?xml version="1.0" encoding="UTF-8"?><xs:schema xmlns:xs="${XS}" targetNamespace="${ns}" xmlns="${ns}" ${decls} elementFormDefault="qualified">${body}</xs:schema>`;

async function bundleFor(files: Record<string, string>, catalog?: string): Promise<ResourceBundle> {
  const fs = new MemoryFs();
  for (const [path, content] of Object.entries(files)) {
    await fs.write(path, enc(content));
  }
  const listed = await fs.list();
  const paths = listed.ok ? listed.entries.map((e) => e.path) : [];
  const resolver = createResourceResolver({
    projectFiles: paths,
    catalogs: catalog === undefined ? [] : [parseCatalog(catalog, 'project:/catalog.xml')],
  });
  const built = await buildResourceBundle({ rootUri: 'project:/schemas/main.xsd', fs, resolver });
  if (!built.ok) {
    throw new Error(built.reason);
  }
  return built.bundle;
}

const baseFiles = (extraImport = ''): Record<string, string> => ({
  'schemas/main.xsd': schema(
    NS,
    `<xs:include schemaLocation="parts/base.xsd"/><xs:import namespace="${COMMON}" schemaLocation="${REMOTE}"/>${extraImport}` +
      `<xs:element name="root"><xs:complexType><xs:sequence><xs:element name="code" type="c:Code"/><xs:element name="n" type="Num"/></xs:sequence></xs:complexType></xs:element>`,
    `xmlns:c="${COMMON}"`,
  ),
  'schemas/parts/base.xsd': schema(
    NS,
    `<xs:simpleType name="Num"><xs:restriction base="xs:int"><xs:maxInclusive value="9"/></xs:restriction></xs:simpleType>`,
  ),
  'vendor/common.xsd': schema(
    COMMON,
    `<xs:simpleType name="Code"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{3}"/></xs:restriction></xs:simpleType>`,
  ),
});
const CATALOG = `<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog"><uri name="${REMOTE}" uri="project:/vendor/common.xsd"/></catalog>`;

describe('validateAgainstXsd', () => {
  it('validates a multi-file schema fed only from the bundle', async () => {
    const bundle = await bundleFor(baseFiles(), CATALOG);
    const ok = await validateAgainstXsd(
      bundle,
      enc(`<root xmlns="${NS}"><code>ABC</code><n>3</n></root>`),
      'untitled:1',
    );
    expect(ok.outcome).toBe('valid');
    expect(ok.diagnostics.map((d) => d.code)).toEqual(['XSD_VALID']);
  });

  it('reports schema violations with line, offset and xpath', async () => {
    const bundle = await bundleFor(baseFiles(), CATALOG);
    const xml = `<root xmlns="${NS}">\n<code>abc</code>\n<n>30</n></root>`;
    const bad = await validateAgainstXsd(bundle, enc(xml), 'untitled:1');
    expect(bad.outcome).toBe('invalid');
    const errors = bad.diagnostics.filter((d) => d.code === 'XSD_VALIDATION_ERROR');
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors[0]?.range?.line).toBe(2);
    expect(errors[0]?.range?.offset).toBe(computeLineStarts(xml)[1]);
    expect(errors[0]?.source).toBe('xsd');
    expect(errors.some((d) => (d.xpath ?? '').length > 0)).toBe(true);
  });

  it('surfaces unresolved imports that the engine silently skips', async () => {
    const bundle = await bundleFor(baseFiles());
    const result = await validateAgainstXsd(
      bundle,
      enc(`<root xmlns="${NS}"><code>ABC</code><n>3</n></root>`),
      'untitled:1',
    );
    expect(result.diagnostics.some((d) => d.code === 'XSD_UNRESOLVED_REFERENCE')).toBe(true);
  });

  it('warns about raw non-ASCII schemaLocation', async () => {
    const files = baseFiles(
      `<xs:import namespace="urn:test:cjk" schemaLocation="../types/型.xsd"/>`,
    );
    files['types/型.xsd'] = schema('urn:test:cjk', '');
    const bundle = await bundleFor(files, CATALOG);
    const result = await validateAgainstXsd(
      bundle,
      enc(`<root xmlns="${NS}"><code>ABC</code><n>3</n></root>`),
      'untitled:1',
    );
    expect(result.diagnostics.some((d) => d.code === 'XSD_NON_ASCII_SCHEMA_LOCATION')).toBe(true);
  });

  it('reports a broken schema as schema-error', async () => {
    const bundle = await bundleFor({
      'schemas/main.xsd': schema(NS, `<xs:element name="a" type="Missing"/>`),
    });
    const result = await validateAgainstXsd(bundle, enc(`<a xmlns="${NS}"/>`), 'untitled:1');
    expect(result.outcome).toBe('schema-error');
    expect(result.diagnostics.some((d) => d.code === 'XSD_SCHEMA_ERROR')).toBe(true);
  });

  it('does not expand external entities (XXE hard-off)', async () => {
    const bundle = await bundleFor({
      'schemas/main.xsd': schema(NS, `<xs:element name="a" type="xs:string"/>`),
    });
    const xml = `<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a xmlns="${NS}">&x;</a>`;
    const result = await validateAgainstXsd(bundle, enc(xml), 'untitled:1');
    const joined = JSON.stringify(result.diagnostics);
    expect(joined).not.toContain('root:');
  });

  it('handles documents with internal entity references', async () => {
    const bundle = await bundleFor({
      'schemas/main.xsd': schema(NS, `<xs:element name="a" type="xs:string"/>`),
    });
    const xml = `<?xml version="1.0"?><!DOCTYPE a [<!ENTITY e "hi">]><a xmlns="${NS}">&e;</a>`;
    const result = await validateAgainstXsd(bundle, enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
  });

  it('reports a not well-formed instance as instance-error', async () => {
    const bundle = await bundleFor(baseFiles(), CATALOG);
    const result = await validateAgainstXsd(
      bundle,
      enc(`<root xmlns="${NS}"><x></root>`),
      'untitled:1',
    );
    expect(result.outcome).toBe('instance-error');
  });
});

describe('handleXsdRequest', () => {
  it('rejects malformed requests and unknown protocol versions', async () => {
    expect((await handleXsdRequest(null)).ok).toBe(false);
    const wrong = await handleXsdRequest({ protocolVersion: 99, id: 4 });
    expect(wrong.ok).toBe(false);
    const bad = await handleXsdRequest({
      protocolVersion: XSD_PROTOCOL_VERSION,
      id: 5,
      type: 'validateXsd',
    });
    expect(bad.ok === false && bad.error.code).toBe('INVALID_REQUEST');
  });

  it('validates through the RPC envelope', async () => {
    const bundle = await bundleFor(baseFiles(), CATALOG);
    const response = await handleXsdRequest({
      protocolVersion: XSD_PROTOCOL_VERSION,
      id: 7,
      type: 'validateXsd',
      payload: {
        bundle,
        instance: enc(`<root xmlns="${NS}"><code>ABC</code><n>3</n></root>`),
        instanceUri: 'untitled:1',
      },
    });
    expect(response.ok && response.result.outcome).toBe('valid');
  });
});
