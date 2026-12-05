import { summarizeFacets } from './xsdExplorer';
import type {
  XsdAttributeUse,
  XsdChildRef,
  XsdDecl,
  XsdDeclKind,
  XsdIndex,
  XsdUsageRole,
} from './xsdIndex';

/** Localized wording for the exported reference (supplied by the app). */
export interface ReferenceLabels {
  readonly title: string;
  readonly lang: string;
  readonly kinds: Readonly<Record<XsdDeclKind, string>>;
  readonly roles: Readonly<Record<XsdUsageRole, string>>;
  readonly noDescription: string;
  readonly source: string;
  readonly line: (line: number) => string;
  readonly otherFile: string;
  readonly type: string;
  readonly derivation: Readonly<Record<'extension' | 'restriction', string>>;
  readonly substitution: string;
  readonly abstract: string;
  readonly nillable: string;
  readonly mixed: string;
  readonly yes: string;
  readonly defaultValue: string;
  readonly fixedValue: string;
  readonly model: string;
  readonly children: string;
  readonly attributes: string;
  readonly facets: string;
  readonly usedBy: string;
  readonly derived: string;
  readonly members: string;
  readonly col: Readonly<
    Record<
      'name' | 'type' | 'occurrence' | 'use' | 'constraints' | 'origin' | 'description',
      string
    >
  >;
  readonly required: string;
  readonly optional: string;
  readonly origin: Readonly<Record<'own' | 'base' | 'group', string>>;
  readonly toc: string;
}

interface Section {
  readonly facts: readonly (readonly [string, string, string | undefined])[];
  readonly model: string | undefined;
  readonly facets: readonly string[];
  readonly childHead: readonly string[];
  readonly children: readonly (readonly string[])[];
  readonly attrHead: readonly string[];
  readonly attrs: readonly (readonly string[])[];
  readonly usedBy: readonly (readonly [string, string])[];
  readonly derived: readonly (readonly [string, string])[];
}

const KIND_ORDER: readonly XsdDeclKind[] = [
  'element',
  'complexType',
  'simpleType',
  'group',
  'attributeGroup',
  'attribute',
];

function label(index: XsdIndex, key: string, L: ReferenceLabels): string {
  const d = index.byKey.get(key);
  return d === undefined ? key : `${L.kinds[d.kind]} ${d.name}`;
}

function occ(c: XsdChildRef): string {
  const max = c.max === 'unbounded' ? '*' : c.max;
  return c.min === max ? c.min : `${c.min}..${max}`;
}

function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n')[0] ?? '';
}

function attrConstraints(a: XsdAttributeUse): string {
  const parts: string[] = [];
  if (a.facets !== undefined && a.facets.length > 0) parts.push(summarizeFacets(a.facets));
  if (a.defaultValue !== undefined) parts.push(`default: ${a.defaultValue}`);
  if (a.fixedValue !== undefined) parts.push(`fixed: ${a.fixedValue}`);
  return parts.join('; ');
}

function section(index: XsdIndex, d: XsdDecl, L: ReferenceLabels): Section {
  const facts: [string, string, string | undefined][] = [];
  facts.push([L.source, d.line !== undefined ? L.line(d.line) : L.otherFile, undefined]);
  if (d.typeLabel !== undefined) facts.push([L.type, d.typeLabel, d.typeKey]);
  if (d.substitutionGroup !== undefined) {
    facts.push([
      L.substitution,
      d.substitutionGroup,
      `element:${d.substitutionGroup.replace(/^.*:/, '')}`,
    ]);
  }
  const base = d.content?.base;
  if (base !== undefined) facts.push([L.derivation[base.derivation], base.label, base.key]);
  if (d.abstract) facts.push([L.abstract, L.yes, undefined]);
  if (d.nillable) facts.push([L.nillable, L.yes, undefined]);
  if (d.content?.mixed === true) facts.push([L.mixed, L.yes, undefined]);
  if (d.defaultValue !== undefined) facts.push([L.defaultValue, d.defaultValue, undefined]);
  if (d.fixedValue !== undefined) facts.push([L.fixedValue, d.fixedValue, undefined]);
  if (d.simple !== undefined && d.simple.base !== '') {
    facts.push([L.type, `${d.simple.variety}: ${d.simple.base}`, undefined]);
  }
  return {
    facts,
    model: d.modelText,
    facets: (d.simple?.facets ?? []).map((f) => `${f.name}: ${f.value}`),
    childHead: [L.col.name, L.col.occurrence, L.col.type],
    children: d.children.map((c) => [c.name, occ(c), c.typeLabel ?? '']),
    attrHead: [
      L.col.name,
      L.col.type,
      L.col.use,
      L.col.constraints,
      L.col.origin,
      L.col.description,
    ],
    attrs: d.attributes.map((a) => [
      `@${a.name}`,
      a.typeLabel ?? '',
      a.wildcard ? '' : a.required ? L.required : L.optional,
      attrConstraints(a),
      a.origin.kind === 'own'
        ? L.origin.own
        : `${L.origin[a.origin.kind]}: ${label(index, a.origin.from, L)}`,
      firstLine(a.documentation),
    ]),
    usedBy: d.usedBy.map(
      (u) =>
        [
          `${L.roles[u.role]}: ${label(index, u.fromKey, L)}${u.via === undefined ? '' : ` › ${u.via}`}`,
          u.fromKey,
        ] as const,
    ),
    derived: d.derived.map((k) => [label(index, k, L), k] as const),
  };
}

function ordered(index: XsdIndex): XsdDecl[] {
  return [...index.decls].sort(
    (a, b) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name),
  );
}

function mdCell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function mdTable(head: readonly string[], rows: readonly (readonly string[])[]): string[] {
  return [
    `| ${head.map(mdCell).join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(mdCell).join(' | ')} |`),
    '',
  ];
}

/** Whole-schema reference as Markdown: one section per declaration. */
export function renderReferenceMarkdown(index: XsdIndex, L: ReferenceLabels): string {
  const out: string[] = [`# ${L.title}`, ''];
  if (index.targetNamespace !== '') out.push(`\`${index.targetNamespace}\``, '');
  for (const d of ordered(index)) {
    const s = section(index, d, L);
    out.push(`## ${L.kinds[d.kind]} \`${d.name}\``, '');
    out.push(
      d.documentation === undefined
        ? `_${L.noDescription}_`
        : d.documentation
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n'),
      '',
    );
    for (const [k, v] of s.facts) out.push(`- **${k}:** ${v}`);
    out.push('');
    if (s.model !== undefined) out.push(`**${L.model}:** \`${s.model}\``, '');
    if (s.facets.length > 0) out.push(`**${L.facets}:**`, '', ...s.facets.map((f) => `- ${f}`), '');
    if (s.children.length > 0)
      out.push(`**${L.children}**`, '', ...mdTable(s.childHead, s.children));
    if (s.attrs.length > 0) out.push(`**${L.attributes}**`, '', ...mdTable(s.attrHead, s.attrs));
    if (s.usedBy.length > 0) {
      out.push(
        `**${L.usedBy} (${s.usedBy.length}):**`,
        '',
        ...s.usedBy.slice(0, 300).map(([t]) => `- ${t}`),
        '',
      );
    }
    if (s.derived.length > 0) {
      out.push(
        `**${d.kind === 'element' ? L.members : L.derived} (${s.derived.length}):**`,
        '',
        ...s.derived.map(([t]) => `- ${t}`),
        '',
      );
    }
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const HTML_CSS =
  'body{font-family:system-ui,sans-serif;max-width:60rem;margin:1rem auto;padding:0 1rem;line-height:1.45}' +
  'h2{border-bottom:1px solid #999;margin-top:2rem}code{font-family:ui-monospace,monospace}' +
  'table{border-collapse:collapse;font-size:.9em}th,td{border:1px solid #999;padding:2px 6px;text-align:left;vertical-align:top}' +
  'th{background:#eee}.doc{white-space:pre-wrap}.kind{color:#555;font-size:.8em}';

/** Whole-schema reference as one self-contained HTML page (no scripts; all text escaped). */
export function renderReferenceHtml(index: XsdIndex, L: ReferenceLabels): string {
  const decls = ordered(index);
  const ids = new Map(decls.map((d, i) => [d.key, `d${i}`]));
  const link = (text: string, key: string | undefined): string => {
    const id = key === undefined ? undefined : ids.get(key);
    return id === undefined ? esc(text) : `<a href="#${id}">${esc(text)}</a>`;
  };
  const table = (head: readonly string[], rows: readonly (readonly string[])[]): string =>
    `<table><thead><tr>${head.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
      .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>`;
  const out: string[] = [
    '<!DOCTYPE html>',
    `<html lang="${esc(L.lang)}"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>${esc(L.title)}</title><style>${HTML_CSS}</style></head><body>`,
    `<h1>${esc(L.title)}</h1>`,
  ];
  if (index.targetNamespace !== '') out.push(`<p><code>${esc(index.targetNamespace)}</code></p>`);
  out.push(`<nav aria-label="${esc(L.toc)}"><h2>${esc(L.toc)}</h2>`);
  for (const kind of KIND_ORDER) {
    const group = decls.filter((d) => d.kind === kind);
    if (group.length === 0) continue;
    out.push(
      `<h3>${esc(L.kinds[kind])} (${group.length})</h3><p>${group.map((d) => link(d.name, d.key)).join(' · ')}</p>`,
    );
  }
  out.push('</nav>');
  for (const d of decls) {
    const s = section(index, d, L);
    out.push(
      `<section><h2 id="${ids.get(d.key)}"><code>${esc(d.name)}</code> <span class="kind">${esc(L.kinds[d.kind])}</span></h2>`,
      `<p class="doc">${esc(d.documentation ?? L.noDescription)}</p>`,
      `<dl>${s.facts
        .map(([k, v, key]) => `<dt>${esc(k)}</dt><dd>${link(v, key)}</dd>`)
        .join('')}</dl>`,
    );
    if (s.model !== undefined)
      out.push(`<p><strong>${esc(L.model)}:</strong> <code>${esc(s.model)}</code></p>`);
    if (s.facets.length > 0) {
      out.push(
        `<h3>${esc(L.facets)}</h3><ul>${s.facets.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`,
      );
    }
    if (s.children.length > 0)
      out.push(`<h3>${esc(L.children)}</h3>${table(s.childHead, s.children)}`);
    if (s.attrs.length > 0) out.push(`<h3>${esc(L.attributes)}</h3>${table(s.attrHead, s.attrs)}`);
    if (s.usedBy.length > 0) {
      out.push(
        `<h3>${esc(L.usedBy)} (${s.usedBy.length})</h3><ul>${s.usedBy
          .slice(0, 300)
          .map(([t, k]) => `<li>${link(t, k)}</li>`)
          .join('')}</ul>`,
      );
    }
    if (s.derived.length > 0) {
      out.push(
        `<h3>${esc(d.kind === 'element' ? L.members : L.derived)} (${s.derived.length})</h3><ul>${s.derived
          .map(([t, k]) => `<li>${link(t, k)}</li>`)
          .join('')}</ul>`,
      );
    }
    out.push('</section>');
  }
  out.push('</body></html>');
  return `${out.join('\n')}\n`;
}
