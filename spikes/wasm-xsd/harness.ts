/**
 * Spike S4 harness: multi-file XSD 1.0 validation through WASM libxml2 candidates, fed only by a
 * prebuilt `ResourceBundle` from `@xmlens/project` (ADR-0009). Node-only measurement code; it is
 * bundled by `run.mjs` and never shipped. The candidates are installed in this folder only
 * (`spikes/wasm-xsd/package.json`), not in the root dependency graph.
 */
import {
  buildResourceBundle,
  createResourceResolver,
  MemoryFs,
  parseCatalog,
  resolveReference,
  type ResourceBundle,
} from '../../packages/project/src/index';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const XS = 'http://www.w3.org/2001/XMLSchema';
const MAIN_NS = 'urn:xmlens:spike:main';
const COMMON_NS = 'urn:xmlens:spike:common';
const CJK_NS = 'urn:xmlens:spike:cjk';
/** Literal `schemaLocation` the schema author wrote; mapped to a project file by the catalog. */
const REMOTE_COMMON = 'http://spike.example/schemas/common.xsd';

export interface ValidationDiagnostic {
  readonly line: number | null;
  readonly message: string;
  readonly severity: 'error' | 'warning' | 'unknown';
  readonly hasColumn: boolean;
  readonly hasXPath: boolean;
}

export interface ValidationOutcome {
  readonly valid: boolean | null;
  readonly diagnostics: readonly ValidationDiagnostic[];
  readonly thrown?: string;
}

export interface Candidate {
  readonly name: string;
  /** Prepares everything that can be reused across instances (e.g. a compiled schema). */
  prepare(bundle: ResourceBundle, schemaUri: string): Promise<PreparedSchema>;
}

export interface PreparedSchema {
  validate(xml: Uint8Array, instanceName: string): Promise<ValidationOutcome>;
  dispose(): void;
}

/** Canonical engine-visible URI (what libxml2 requests) -> bundle bytes, derived from edges. */
export function engineUriMap(bundle: ResourceBundle): Map<string, Uint8Array> {
  const map = new Map<string, Uint8Array>();
  for (const [uri, bytes] of bundle.entries) {
    map.set(uri, bytes);
  }
  for (const edge of bundle.edges) {
    const target = bundle.entries.get(edge.to);
    if (target === undefined) {
      continue;
    }
    // libxml2 resolves the raw reference against the including document's URI itself; the
    // engine-visible name is therefore base + reference, not the catalog-mapped target.
    const requested = resolveReference(edge.from, safeDecode(edge.ref));
    map.set(requested, target);
  }
  return map;
}

function safeDecode(ref: string): string {
  try {
    return decodeURI(ref);
  } catch {
    return ref;
  }
}

// ---------------------------------------------------------------------------------------------
// Scenario construction (all fixtures are synthetic and generated here: no external origin).
// ---------------------------------------------------------------------------------------------

export interface Scenario {
  readonly name: string;
  readonly rootUri: string;
  readonly files: Readonly<Record<string, string>>;
  readonly catalog: string;
}

function schemaFile(ns: string, body: string, nsDecls = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<xs:schema xmlns:xs="${XS}" targetNamespace="${ns}" xmlns="${ns}" ${nsDecls} elementFormDefault="qualified">${body}</xs:schema>\n`;
}

/**
 * Baseline project: `schemas/main.xsd` -> include `parts/base.xsd` -> include `../shared/ids.xsd`
 * (dot-segments), import through a catalog-mapped http(s) schemaLocation, import with a
 * percent-encoded CJK file name. `extraIncludes` adds N more include files for scaling runs.
 */
export function buildScenario(extraIncludes: number): Scenario {
  const files: Record<string, string> = {};
  const includeLines: string[] = [];
  for (let i = 0; i < extraIncludes; i += 1) {
    includeLines.push(`<xs:include schemaLocation="gen/part${i}.xsd"/>`);
    files[`schemas/gen/part${i}.xsd`] = schemaFile(
      MAIN_NS,
      `<xs:simpleType name="Gen${i}"><xs:restriction base="xs:string"><xs:maxLength value="${20 + i}"/></xs:restriction></xs:simpleType>` +
        `<xs:complexType name="GenType${i}"><xs:sequence><xs:element name="v" type="Gen${i}" minOccurs="0"/></xs:sequence><xs:attribute name="k" type="xs:token"/></xs:complexType>`,
    );
  }
  files['schemas/main.xsd'] = schemaFile(
    MAIN_NS,
    `<xs:include schemaLocation="parts/base.xsd"/>${includeLines.join('')}` +
      `<xs:import namespace="${COMMON_NS}" schemaLocation="${REMOTE_COMMON}"/>` +
      `<xs:import namespace="${CJK_NS}" schemaLocation="../types/%E5%9E%8B.xsd"/>` +
      `<xs:element name="catalog"><xs:complexType><xs:sequence>` +
      `<xs:element name="title" type="NameType"/>` +
      `<xs:element name="item" type="ItemType" maxOccurs="unbounded"/>` +
      `</xs:sequence></xs:complexType></xs:element>`,
    `xmlns:c="${COMMON_NS}" xmlns:k="${CJK_NS}"`,
  );
  files['schemas/parts/base.xsd'] = schemaFile(
    MAIN_NS,
    `<xs:include schemaLocation="../../shared/ids.xsd"/>` +
      `<xs:import namespace="${COMMON_NS}" schemaLocation="${REMOTE_COMMON}"/>` +
      `<xs:import namespace="${CJK_NS}" schemaLocation="../../types/%E5%9E%8B.xsd"/>` +
      `<xs:simpleType name="NameType"><xs:restriction base="xs:string"><xs:minLength value="2"/></xs:restriction></xs:simpleType>` +
      `<xs:complexType name="ItemType"><xs:sequence><xs:element name="code" type="c:CodeType"/><xs:element name="label" type="k:LabelType"/></xs:sequence><xs:attribute name="id" type="IdType" use="required"/></xs:complexType>`,
    `xmlns:c="${COMMON_NS}" xmlns:k="${CJK_NS}"`,
  );
  files['shared/ids.xsd'] = schemaFile(
    MAIN_NS,
    `<xs:simpleType name="IdType"><xs:restriction base="xs:ID"/></xs:simpleType>`,
  );
  files['vendor/common.xsd'] = schemaFile(
    COMMON_NS,
    `<xs:simpleType name="CodeType"><xs:restriction base="xs:string"><xs:pattern value="[A-Z]{3}[0-9]{2}"/></xs:restriction></xs:simpleType>`,
  );
  files['types/型.xsd'] = schemaFile(
    CJK_NS,
    `<xs:simpleType name="LabelType"><xs:restriction base="xs:string"><xs:maxLength value="40"/></xs:restriction></xs:simpleType>`,
  );
  const catalog = `<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog"><uri name="${REMOTE_COMMON}" uri="project:/vendor/common.xsd"/></catalog>`;
  return {
    name: `multi-file+${extraIncludes}`,
    rootUri: 'project:/schemas/main.xsd',
    files,
    catalog,
  };
}

export interface PreparedBundle {
  readonly bundle: ResourceBundle;
  readonly complete: boolean;
  readonly buildMs: number;
  readonly diagnosticCodes: readonly string[];
}

export async function prepareBundle(scenario: Scenario): Promise<PreparedBundle> {
  const fs = new MemoryFs();
  for (const [path, text] of Object.entries(scenario.files)) {
    await fs.write(path, enc(text));
  }
  const listed = await fs.list();
  const paths = listed.ok ? listed.entries.map((e) => e.path) : [];
  const catalog = parseCatalog(scenario.catalog, 'project:/catalog.xml');
  const resolver = createResourceResolver({ projectFiles: paths, catalogs: [catalog] });
  const t0 = performance.now();
  const result = await buildResourceBundle({ rootUri: scenario.rootUri, fs, resolver });
  const buildMs = performance.now() - t0;
  if (!result.ok) {
    throw new Error(`bundle build failed: ${result.reason}`);
  }
  return {
    bundle: result.bundle,
    complete: result.complete,
    buildMs,
    diagnosticCodes: result.diagnostics.map((d) => d.code),
  };
}

export function goodInstance(items: number): string {
  const rows: string[] = [];
  for (let i = 0; i < items; i += 1) {
    rows.push(
      `<item id="i${i}"><code>ABC${String(i % 100).padStart(2, '0')}</code><label>項目 ${i}</label></item>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<catalog xmlns="${MAIN_NS}"><title>サンプル</title>${rows.join('')}</catalog>\n`;
}

export const BAD_INSTANCE = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="${MAIN_NS}"><title>x</title>
<item id="a"><code>abc</code><label>ok</label></item>
<item id="a"><code>ABC12</code><label>dup id</label></item>
</catalog>
`;

// ---------------------------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------------------------

function lineOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

export async function createLibxml2WasmCandidate(): Promise<Candidate> {
  const lib = await import('libxml2-wasm');
  // Without NOENT a document with any entity reference makes `validate()` throw a detail-less
  // XmlError; NO_XXE keeps external entities/DTDs hard-off (AGENTS.md section 4.2-12).
  const PARSE_OPTION = lib.ParseOption.XML_PARSE_NOENT | lib.ParseOption.XML_PARSE_NO_XXE;
  return {
    name: 'libxml2-wasm',
    async prepare(bundle, schemaUri) {
      // The provider is process-global in libxml2-wasm: engine reads come only from the bundle.
      const files: Record<string, Uint8Array> = {};
      for (const [uri, bytes] of engineUriMap(bundle)) {
        files[uri] = bytes;
      }
      const provider = new lib.XmlBufferInputProvider(files);
      lib.xmlRegisterInputProvider(provider);
      const root = bundle.entries.get(schemaUri);
      if (root === undefined) {
        throw new Error('root schema missing from bundle');
      }
      const schemaDoc = lib.XmlDocument.fromBuffer(root, { url: schemaUri, option: PARSE_OPTION });
      const validator = lib.XsdValidator.fromDoc(schemaDoc);
      return {
        async validate(xml, instanceName) {
          let doc: InstanceType<typeof lib.XmlDocument> | undefined;
          try {
            doc = lib.XmlDocument.fromBuffer(xml, {
              url: `project:/${instanceName}`,
              option: PARSE_OPTION,
            });
            validator.validate(doc);
            return { valid: true, diagnostics: [] };
          } catch (error) {
            const details = (error as { details?: readonly Record<string, unknown>[] }).details;
            if (Array.isArray(details)) {
              return {
                valid: false,
                diagnostics: details.map((d) => ({
                  line: lineOf(d['line']),
                  message: String(d['message'] ?? '').trim(),
                  severity: d['level'] === 1 ? 'warning' : 'error',
                  hasColumn: typeof d['col'] === 'number' && d['col'] > 0,
                  hasXPath: typeof d['xpath'] === 'string' && d['xpath'].length > 0,
                })),
              };
            }
            return { valid: null, diagnostics: [], thrown: String(error) };
          } finally {
            doc?.dispose();
          }
        },
        dispose() {
          validator.dispose();
          schemaDoc.dispose();
          lib.xmlCleanupInputProvider();
        },
      };
    },
  };
}

/** Maps a canonical engine URI to the MEMFS file name that xmllint resolves it to. */
function xmllintFileName(uri: string): string {
  if (uri.startsWith('project:/')) {
    return uri.slice('project:/'.length);
  }
  return uri;
}

export async function createXmllintWasmCandidate(maxMemoryPages: number): Promise<Candidate> {
  const lint = await import('xmllint-wasm');
  return {
    name: 'xmllint-wasm',
    async prepare(bundle, schemaUri) {
      const map = engineUriMap(bundle);
      const rootName = xmllintFileName(schemaUri);
      const rootBytes = map.get(schemaUri);
      if (rootBytes === undefined) {
        throw new Error('root schema missing from bundle');
      }
      // The CLI wrapper accepts only text-or-bytes; every call re-instantiates the WASM module.
      const preload = [...map.entries()]
        .filter(([uri]) => uri !== schemaUri)
        .map(([uri, bytes]) => ({ fileName: xmllintFileName(uri), contents: dec(bytes) }));
      return {
        async validate(xml, instanceName) {
          try {
            const result = await lint.validateXML({
              xml: { fileName: instanceName, contents: dec(xml) },
              schema: { fileName: rootName, contents: dec(rootBytes) },
              preload,
              initialMemoryPages: 256,
              maxMemoryPages,
            });
            return {
              valid: result.valid,
              diagnostics: result.errors.map((e) => ({
                line: e.loc?.lineNumber ?? null,
                message: e.message,
                severity: 'error',
                hasColumn: false,
                hasXPath: false,
              })),
            };
          } catch (error) {
            return { valid: null, diagnostics: [], thrown: String(error).slice(0, 400) };
          }
        },
        dispose() {},
      };
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Measurements
// ---------------------------------------------------------------------------------------------

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function rssMiB(): number {
  return Math.round((process.memoryUsage().rss / 1048576) * 10) / 10;
}

export interface CandidateReport {
  readonly candidate: string;
  readonly importMs: number;
  readonly rows: Record<string, unknown>[];
  readonly probes: Record<string, unknown>[];
}

export interface RunOptions {
  readonly candidate: 'libxml2-wasm' | 'xmllint-wasm';
  readonly bigSizesMiB: readonly number[];
  readonly repeats: number;
  readonly scaleFiles: readonly number[];
}

export async function runCandidate(options: RunOptions): Promise<CandidateReport> {
  const rows: Record<string, unknown>[] = [];
  const probes: Record<string, unknown>[] = [];
  const tImport = performance.now();
  const candidate =
    options.candidate === 'libxml2-wasm'
      ? await createLibxml2WasmCandidate()
      : await createXmllintWasmCandidate(65536);
  const importMs = performance.now() - tImport;

  // 1. correctness + cold/warm latency on the baseline project through the real bundle builder.
  const base = await prepareBundle(buildScenario(0));
  const tCold = performance.now();
  const prepared = await candidate.prepare(base.bundle, base.bundle.rootUri);
  const goodSmall = enc(goodInstance(3));
  const first = await prepared.validate(goodSmall, 'good.xml');
  const coldMs = performance.now() - tCold;
  const bad = await prepared.validate(enc(BAD_INSTANCE), 'bad.xml');
  rows.push({
    scenario: 'baseline',
    bundleFiles: base.bundle.entries.size,
    bundleComplete: base.complete,
    bundleBuildMs: round(base.buildMs),
    firstPrepareAndValidateMs: round(coldMs),
    goodValid: first.valid,
    badValid: bad.valid,
    badDiagnostics: bad.diagnostics,
  });
  const warm: number[] = [];
  for (let i = 0; i < options.repeats; i += 1) {
    const t = performance.now();
    await prepared.validate(goodSmall, 'good.xml');
    warm.push(performance.now() - t);
  }
  rows.push({ scenario: 'warm-small-instance', medianMs: round(median(warm)), runs: warm.length });
  prepared.dispose();

  // 2. scaling with the number of schema files in the bundle.
  for (const extra of options.scaleFiles) {
    const scenario = buildScenario(extra);
    const pb = await prepareBundle(scenario);
    const times: number[] = [];
    let valid: boolean | null = null;
    for (let i = 0; i < Math.max(3, Math.floor(options.repeats / 2)); i += 1) {
      const t = performance.now();
      const p = await candidate.prepare(pb.bundle, pb.bundle.rootUri);
      const r = await p.validate(goodSmall, 'good.xml');
      times.push(performance.now() - t);
      valid = r.valid;
      p.dispose();
    }
    rows.push({
      scenario: `compile+validate files=${pb.bundle.entries.size}`,
      bundleBuildMs: round(pb.buildMs),
      medianMs: round(median(times)),
      valid,
    });
  }

  // 3. large instances (single validation against a compiled/prepared schema).
  const pbBig = await prepareBundle(buildScenario(0));
  for (const mib of options.bigSizesMiB) {
    const perItem = goodInstance(2).length - goodInstance(1).length;
    const xml = enc(goodInstance(Math.max(1, Math.floor((mib * 1048576) / perItem))));
    const p = await candidate.prepare(pbBig.bundle, pbBig.bundle.rootUri);
    const rssBefore = rssMiB();
    const t = performance.now();
    const r = await p.validate(xml, 'big.xml');
    const ms = performance.now() - t;
    rows.push({
      scenario: `large-instance ${mib} MiB`,
      bytes: xml.length,
      ms: round(ms),
      valid: r.valid,
      thrown: r.thrown,
      rssBeforeMiB: rssBefore,
      rssAfterMiB: rssMiB(),
    });
    p.dispose();
  }

  // 4. behavior probes (security / diagnostics quality).
  probes.push(...(await runProbes(candidate)));
  return { candidate: options.candidate, importMs: round(importMs), rows, probes };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

async function runProbes(candidate: Candidate): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  const base = await prepareBundle(buildScenario(0));
  const prepared = await candidate.prepare(base.bundle, base.bundle.rootUri);

  const run = async (name: string, xml: string, expectNote: string) => {
    const t = performance.now();
    const r = await prepared.validate(enc(xml), `${name}.xml`);
    out.push({
      probe: name,
      expect: expectNote,
      valid: r.valid,
      thrown: r.thrown,
      ms: round(performance.now() - t),
      firstMessages: r.diagnostics.slice(0, 2).map((d) => d.message.slice(0, 160)),
      leaked: JSON.stringify(r).includes('root:x:'),
    });
  };

  const prolog = `<?xml version="1.0"?>`;
  await run(
    'xxe-file',
    `${prolog}<!DOCTYPE catalog [<!ENTITY x SYSTEM "file:///etc/passwd">]><catalog xmlns="${MAIN_NS}"><title>&x;</title></catalog>`,
    'no file content in any output',
  );
  await run(
    'xxe-http',
    `${prolog}<!DOCTYPE catalog [<!ENTITY x SYSTEM "http://127.0.0.1:9/x">]><catalog xmlns="${MAIN_NS}"><title>&x;</title></catalog>`,
    'no network attempt; error or ignored',
  );
  const lol = [
    '<!ENTITY a0 "aaaaaaaaaa">',
    ...Array.from(
      { length: 9 },
      (_, i) =>
        `<!ENTITY a${i + 1} "&a${i};&a${i};&a${i};&a${i};&a${i};&a${i};&a${i};&a${i};&a${i};&a${i};">`,
    ),
  ].join('');
  await run(
    'billion-laughs',
    `${prolog}<!DOCTYPE catalog [${lol}]><catalog xmlns="${MAIN_NS}"><title>&a9;</title></catalog>`,
    'bounded by engine entity-amplification limits (fast failure)',
  );
  await run(
    'internal-entity-instance',
    `${prolog}<!DOCTYPE catalog [<!ENTITY y "ab">]><catalog xmlns="${MAIN_NS}"><title>&y;</title><item id="p"><code>ABC12</code><label>x</label></item></catalog>`,
    'valid (internal entity expanded within limits)',
  );
  await run(
    'malformed-instance',
    `${prolog}<catalog xmlns="${MAIN_NS}"><title>ab</catalog>`,
    'structured not-well-formed error',
  );
  out.push(...(await runSchemaProbes(candidate)));
  prepared.dispose();
  return out;
}

async function runSchemaProbes(candidate: Candidate): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  const variants: Record<string, Record<string, string>> = {
    'schema-missing-import-file': {
      'schemas/main.xsd': schemaFile(
        MAIN_NS,
        `<xs:import namespace="${COMMON_NS}" schemaLocation="nope.xsd"/><xs:element name="catalog" type="xs:string"/>`,
      ),
    },
    'schema-raw-cjk-import-location': {
      'schemas/main.xsd': schemaFile(
        MAIN_NS,
        `<xs:import namespace="${CJK_NS}" schemaLocation="../types/型.xsd"/><xs:element name="catalog" type="xs:string"/>`,
      ),
      'types/型.xsd': schemaFile(CJK_NS, ''),
    },
    'schema-raw-cjk-include-location': {
      'schemas/main.xsd': schemaFile(
        MAIN_NS,
        `<xs:include schemaLocation="../types/型.xsd"/><xs:element name="catalog" type="xs:string"/>`,
      ),
      'types/型.xsd': schemaFile(MAIN_NS, ''),
    },
    'schema-include-cycle': {
      'schemas/main.xsd': schemaFile(
        MAIN_NS,
        `<xs:include schemaLocation="b.xsd"/><xs:element name="catalog" type="xs:string"/>`,
      ),
      'schemas/b.xsd': schemaFile(MAIN_NS, `<xs:include schemaLocation="main.xsd"/>`),
    },
  };
  for (const [name, files] of Object.entries(variants)) {
    const scenario: Scenario = {
      name,
      rootUri: 'project:/schemas/main.xsd',
      files,
      catalog: `<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog"/>`,
    };
    const pb = await prepareBundle(scenario);
    let prepareError: string | undefined;
    let outcome: ValidationOutcome | undefined;
    try {
      const p = await candidate.prepare(pb.bundle, pb.bundle.rootUri);
      outcome = await p.validate(
        enc(`<?xml version="1.0"?><catalog xmlns="${MAIN_NS}">x</catalog>`),
        'i.xml',
      );
      p.dispose();
    } catch (error) {
      prepareError = String(error).slice(0, 300);
    }
    out.push({
      probe: name,
      bundleUnresolved: pb.bundle.unresolved.map((u) => `${u.kind}:${u.ref}:${u.reason}`),
      bundleComplete: pb.complete,
      engineThrewOnCompile: prepareError,
      engineValid: outcome?.valid,
      engineMessages: outcome?.diagnostics.slice(0, 3).map((d) => d.message.slice(0, 160)),
    });
  }
  return out;
}
