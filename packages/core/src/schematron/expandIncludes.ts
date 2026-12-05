import { checkWellFormedness } from '../wellFormedness';
import { buildXmlTree, type XNode } from '../xpath/xmlTree';
import { SCHEMATRON_DIAGNOSTIC_KEYS, SCHEMATRON_NAMESPACE } from './types';
import type { SchematronEngineDiagnostic } from './types';

/** An included document located by the caller (for example from a `ResourceBundle`). */
export interface SchematronIncludeTarget {
  /** Canonical identity of the target, used for cycle detection. */
  readonly key: string;
  readonly text: string;
}

/**
 * Locates the document an `href` points to. `fromKey` is the key of the document that contains the
 * `<sch:include>`. Returns `undefined` when it cannot be found. Must be pure and synchronous.
 */
export type SchematronIncludeLoader = (
  href: string,
  fromKey: string,
) => SchematronIncludeTarget | undefined;

export interface ExpandSchematronIncludesOptions {
  /** Maximum include nesting depth (default 8). */
  readonly maxDepth?: number;
  /** Maximum number of expanded includes in total (default 200). */
  readonly maxIncludes?: number;
  /** Maximum node count when scanning each document (default 200,000). */
  readonly maxNodes?: number;
}

export interface ExpandSchematronIncludesResult {
  readonly text: string;
  readonly diagnostics: readonly SchematronEngineDiagnostic[];
}

function includeProblem(href: string, detail: string): SchematronEngineDiagnostic {
  return {
    severity: 'warning',
    code: 'SCHEMATRON_INCLUDE_FAILED',
    messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.INCLUDE_FAILED,
    params: { href, detail },
    detail,
  };
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function rootElement(document: XNode): XNode | undefined {
  return document.children.find((c) => c.kind === 'element');
}

function collectIncludes(node: XNode, out: XNode[]): void {
  for (const child of node.children) {
    if (child.kind !== 'element') {
      continue;
    }
    if (child.namespaceURI === SCHEMATRON_NAMESPACE && child.localName === 'include') {
      out.push(child);
    } else {
      collectIncludes(child, out);
    }
  }
}

/**
 * Expands `<sch:include href="…"/>` (ISO/IEC 19757-3 §5.4.7) by replacing each element with the
 * document element of the referenced document, recursively. Prefixed namespace declarations that are
 * in scope at the include are carried onto the inserted element when it does not declare them itself,
 * so prefixes used inside `@test`/`@context` keep working. Fragment identifiers, cycles, depth and
 * count overruns, and unreadable targets are reported as warnings and leave the element in place
 * (the parser then reports it as an unsupported include). `<xi:include>` is not expanded.
 */
export function expandSchematronIncludes(
  rootText: string,
  rootKey: string,
  load: SchematronIncludeLoader,
  options: ExpandSchematronIncludesOptions = {},
): ExpandSchematronIncludesResult {
  const maxDepth = options.maxDepth ?? 8;
  const maxIncludes = options.maxIncludes ?? 200;
  const maxNodes = options.maxNodes ?? 200_000;
  const diagnostics: SchematronEngineDiagnostic[] = [];
  let expanded = 0;

  const expand = (text: string, key: string, stack: readonly string[]): string => {
    if (!checkWellFormedness(text).wellFormed) {
      return text;
    }
    const tree = buildXmlTree(text, maxNodes);
    if (tree.truncated) {
      return text;
    }
    const root = rootElement(tree.document);
    if (root === undefined) {
      return text;
    }
    const includes: XNode[] = [];
    collectIncludes(root, includes);
    let out = text;
    for (let i = includes.length - 1; i >= 0; i -= 1) {
      const node = includes[i];
      if (node === undefined) {
        continue;
      }
      const href = node.attributes.find((a) => a.qname === 'href')?.value ?? '';
      if (href.trim() === '') {
        continue;
      }
      const fail = (detail: string): void => {
        diagnostics.push(includeProblem(href, detail));
      };
      if (href.includes('#')) {
        fail('Fragment identifiers in include references are not supported');
        continue;
      }
      if (stack.length >= maxDepth) {
        fail(`Include nesting exceeds the depth limit (${maxDepth})`);
        continue;
      }
      if (expanded >= maxIncludes) {
        fail(`Too many includes (limit ${maxIncludes})`);
        continue;
      }
      const target = load(href.trim(), key);
      if (target === undefined) {
        fail('The referenced document was not found');
        continue;
      }
      if (target.key === key || stack.includes(target.key)) {
        fail('The include forms a cycle');
        continue;
      }
      if (!checkWellFormedness(target.text).wellFormed) {
        fail('The referenced document is not well-formed');
        continue;
      }
      expanded += 1;
      const inner = expand(target.text, target.key, [...stack, key]);
      const innerRoot = rootElement(buildXmlTree(inner, maxNodes).document);
      if (innerRoot === undefined) {
        fail('The referenced document has no root element');
        continue;
      }
      let fragment = inner.slice(innerRoot.startOffset, innerRoot.endOffset);
      const injected: string[] = [];
      for (const [prefix, uri] of node.namespaces) {
        if (prefix !== '' && prefix !== 'xml' && !innerRoot.namespaces.has(prefix)) {
          injected.push(` xmlns:${prefix}="${escapeAttr(uri)}"`);
        }
      }
      if (injected.length > 0) {
        const at = 1 + innerRoot.qname.length;
        fragment = fragment.slice(0, at) + injected.join('') + fragment.slice(at);
      }
      out = out.slice(0, node.startOffset) + fragment + out.slice(node.endOffset);
    }
    return out;
  };

  return { text: expand(rootText, rootKey, []), diagnostics };
}
