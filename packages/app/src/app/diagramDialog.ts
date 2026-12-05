/**
 * Diagram dialog: a read-only XSD structure diagram of the active document, and a dependency graph
 * of the Project files reachable from a chosen file (`ResourceBundle`, `ADR-0009`). The SVG is built
 * from escaped, generated markup; a text/table alternative is always shown next to it.
 */
import {
  buildReferenceGraph,
  buildXsdDiagram,
  describeXsdDiagram,
  type XsdDiagramNode,
} from '@xmlens/core';
import {
  buildDiagramSvgDocument,
  layoutLayeredGraph,
  layoutTreeDiagram,
  type DiagramBoxInput,
  type DiagramLinkInput,
  type DiagramTreeInput,
} from '@xmlens/viz';
import { checkCrossFileReferences } from '../diagram/crossFileRefs';
import { createEl } from './dom';
import { triggerBlobDownload } from '../saveXml';
import { buildProjectXsdBundle } from '../xsd/xsdBundle';
import type { ProjectContext } from '../project/projectContext';
import type { AppActions, AppContext } from './context';

const GRAPH_FILE = /\.(xml|xsd|xsl|xslt|sch|schematron|dtd|rng|svg)$/i;

function toTree(node: XsdDiagramNode): DiagramTreeInput {
  const card =
    node.kind === 'attribute' || (node.minOccurs === '1' && node.maxOccurs === '1')
      ? ''
      : ` [${node.minOccurs}..${node.maxOccurs}]`;
  const prefix = node.kind === 'attribute' ? '@' : '';
  const group = node.kind === 'sequence' || node.kind === 'choice' || node.kind === 'all';
  return {
    id: String(node.id),
    label: `${prefix}${node.label}${card}`,
    ...(node.typeLabel !== undefined ? { sublabel: node.typeLabel } : {}),
    kind: node.kind === 'recursive' || node.kind === 'external' ? 'recursive' : node.kind,
    dashed:
      node.minOccurs === '0' || (node.kind === 'attribute' && node.required !== true) || group,
    children: node.children.map(toTree),
  };
}

export function createDiagramDialog(ctx: AppContext): Pick<AppActions, 'applyDiagramLocale'> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.diagram;
  let svgText = '';
  let project: ProjectContext | null = null;
  let renderSeq = 0;

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const applyDiagramLocale = (): void => {
    d.openBtn.textContent = t('toolbar.diagram');
    d.title.textContent = t('diagram.dialog.title');
    d.intro.textContent = t('diagram.dialog.intro');
    d.modeLabel.textContent = t('diagram.mode.label');
    d.modeSchemaOption.textContent = t('diagram.mode.schema');
    d.modeDependencyOption.textContent = t('diagram.mode.dependency');
    d.modeReferenceOption.textContent = t('diagram.mode.references');
    d.rootLabel.textContent = t('diagram.root.label');
    d.fileLabel.textContent = t('diagram.file.label');
    d.saveSvgBtn.textContent = t('diagram.save');
    d.savePngBtn.textContent = t('diagram.savePng');
    d.closeBtn.textContent = t('diagram.close');
    d.textSummary.textContent = t('diagram.text.summary');
  };

  const savePng = (): void => {
    if (svgText === '') {
      return;
    }
    const bytes = new TextEncoder().encode(svgText);
    let binary = '';
    for (const b of bytes) {
      binary += String.fromCharCode(b);
    }
    const img = new Image();
    img.addEventListener('load', () => {
      const scale = Math.min(2, 8192 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext('2d');
      if (g === null) {
        say(t('diagram.png.failed'));
        return;
      }
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob === null) {
          say(t('diagram.png.failed'));
          return;
        }
        void blob.arrayBuffer().then((buf) => {
          triggerBlobDownload(new Uint8Array(buf), 'diagram.png', 'image/png');
        });
      }, 'image/png');
    });
    img.addEventListener('error', () => say(t('diagram.png.failed')));
    // A data: URL keeps the image same-origin for the strict CSP (`img-src 'self' data:`).
    img.src = `data:image/svg+xml;base64,${btoa(binary)}`;
  };

  const showSvg = (svg: string, label: string): void => {
    svgText = svg;
    d.saveSvgBtn.disabled = svg === '';
    d.savePngBtn.disabled = svg === '';
    d.figure.replaceChildren();
    d.figure.setAttribute('aria-label', label);
    if (svg !== '') {
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      d.figure.appendChild(document.importNode(doc.documentElement, true));
    }
  };

  const clearOutput = (): void => {
    showSvg('', '');
    d.textBody.replaceChildren();
  };

  /** Schema documents reachable from the active Project file (include/import closure), if any. */
  const projectSchemaTexts = async (): Promise<string[]> => {
    const binding = state.projectBindings.get(state.tabsManager.activeTabId);
    const ctxProject = binding === undefined ? null : await actions.loadProjectContext();
    if (
      binding === undefined ||
      ctxProject === null ||
      binding.projectId !== ctxProject.projectId
    ) {
      return [];
    }
    const built = await buildProjectXsdBundle(
      ctxProject.fs,
      ctxProject.manifest,
      ctxProject.paths,
      binding.path,
    );
    if (!built.ok) {
      return [];
    }
    const decoder = new TextDecoder('utf-8');
    return [...built.bundle.entries]
      .filter(([uri]) => uri !== built.bundle.rootUri)
      .map(([, bytes]) => decoder.decode(bytes));
  };

  const renderSchema = async (): Promise<void> => {
    const seq = ++renderSeq;
    d.rootField.hidden = false;
    d.fileField.hidden = true;
    actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    const wanted = d.rootSelect.value === '' ? undefined : d.rootSelect.value;
    const additionalSchemas = await projectSchemaTexts();
    if (seq !== renderSeq) return;
    const result = buildXsdDiagram(text, {
      ...(wanted === undefined ? {} : { rootElement: wanted }),
      additionalSchemas,
    });
    if (!result.ok) {
      d.rootSelect.replaceChildren();
      d.rootSelect.disabled = true;
      clearOutput();
      say(t(`diagram.error.${result.reason}`));
      return;
    }
    if (wanted === undefined || d.rootSelect.options.length !== result.globalElements.length) {
      d.rootSelect.replaceChildren();
      for (const name of result.globalElements) {
        const opt = createEl('option', { text: name, attrs: { value: name } });
        d.rootSelect.appendChild(opt);
      }
    }
    d.rootSelect.disabled = false;
    d.rootSelect.value = result.rootElement;
    say(result.truncated ? t('diagram.truncated') : '');
    const label = t('diagram.svg.schemaLabel', { name: result.rootElement });
    showSvg(
      buildDiagramSvgDocument(layoutTreeDiagram(toTree(result.root)), { title: label }),
      label,
    );
    d.textBody.replaceChildren(
      createEl('pre', {
        className: 'diagram-text-pre',
        text: describeXsdDiagram(result.root).join('\n'),
      }),
    );
  };

  const renderDependencies = async (): Promise<void> => {
    const seq = ++renderSeq;
    d.rootField.hidden = true;
    d.fileField.hidden = false;
    project = await actions.loadProjectContext();
    if (seq !== renderSeq) return;
    if (project === null) {
      d.fileSelect.replaceChildren();
      d.fileSelect.disabled = true;
      clearOutput();
      say(t('diagram.deps.noProject'));
      return;
    }
    const files = project.paths.filter((p) => GRAPH_FILE.test(p)).sort();
    const previous = d.fileSelect.value;
    d.fileSelect.replaceChildren();
    for (const path of files) {
      d.fileSelect.appendChild(createEl('option', { text: path, attrs: { value: path } }));
    }
    d.fileSelect.disabled = files.length === 0;
    if (files.length === 0) {
      clearOutput();
      say(t('diagram.deps.noFiles'));
      return;
    }
    const binding = state.projectBindings.get(state.tabsManager.activeTabId);
    const bound = binding?.projectId === project.projectId ? binding.path : undefined;
    const pick = [previous, bound].find((p) => p !== undefined && files.includes(p)) ?? files[0];
    d.fileSelect.value = pick ?? '';
    const built = await buildProjectXsdBundle(
      project.fs,
      project.manifest,
      project.paths,
      d.fileSelect.value,
    );
    if (seq !== renderSeq) return;
    if (!built.ok) {
      clearOutput();
      say(t('diagram.deps.failed'));
      return;
    }
    say('');
    const { bundle } = built;
    const nodes: DiagramBoxInput[] = [...bundle.entries.keys()].map((uri) => ({
      id: uri,
      label: uri.replace(/^project:\//, ''),
      kind: uri === bundle.rootUri ? 'root' : 'file',
    }));
    const edges: DiagramLinkInput[] = bundle.edges.map((e) => ({ from: e.from, to: e.to }));
    for (const u of bundle.unresolved) {
      const id = `missing:${u.ref}`;
      if (!nodes.some((n) => n.id === id)) {
        nodes.push({
          id,
          label: u.ref,
          sublabel: t('diagram.deps.unresolved'),
          kind: 'missing',
          dashed: true,
        });
      }
      edges.push({ from: u.from, to: id, dashed: true });
    }
    const label = t('diagram.svg.dependencyLabel', { name: d.fileSelect.value });
    showSvg(buildDiagramSvgDocument(layoutLayeredGraph(nodes, edges), { title: label }), label);
    const table = createEl('table', { className: 'diagram-table' });
    const head = createEl('tr');
    for (const key of ['diagram.deps.from', 'diagram.deps.kind', 'diagram.deps.to'] as const) {
      head.appendChild(createEl('th', { text: t(key), attrs: { scope: 'col' } }));
    }
    table.appendChild(head);
    const clean = (uri: string): string => uri.replace(/^project:\//, '');
    for (const e of bundle.edges) {
      const row = createEl('tr');
      row.append(
        createEl('td', { text: clean(e.from) }),
        createEl('td', { text: e.kind }),
        createEl('td', { text: clean(e.to) }),
      );
      table.appendChild(row);
    }
    for (const u of bundle.unresolved) {
      const row = createEl('tr');
      row.append(
        createEl('td', { text: clean(u.from) }),
        createEl('td', { text: u.kind }),
        createEl('td', { text: `${u.ref} (${t('diagram.deps.unresolved')}: ${u.reason})` }),
      );
      table.appendChild(row);
    }
    d.textBody.replaceChildren(
      bundle.edges.length + bundle.unresolved.length === 0
        ? createEl('p', { text: t('diagram.deps.none') })
        : table,
    );
  };

  const GRAPH_EDGE_LIMIT = 300;

  const renderReferences = async (): Promise<void> => {
    const seq = ++renderSeq;
    d.rootField.hidden = true;
    d.fileField.hidden = true;
    actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    const result = buildReferenceGraph(text);
    if (!result.ok) {
      clearOutput();
      say(t(`diagram.refs.error.${result.reason}`));
      return;
    }
    const broken = result.edges.filter((e) => !e.resolved).length;
    say(
      result.truncated
        ? t('diagram.refs.truncated')
        : t('diagram.refs.summary', {
            targets: result.targets.length,
            references: result.edges.length,
            broken,
            duplicates: result.duplicates.length,
          }),
    );
    const nodes: DiagramBoxInput[] = [];
    const seen = new Set<string>();
    const addNode = (node: DiagramBoxInput): void => {
      if (!seen.has(node.id)) {
        seen.add(node.id);
        nodes.push(node);
      }
    };
    const edges: DiagramLinkInput[] = [];
    for (const e of result.edges.slice(0, GRAPH_EDGE_LIMIT)) {
      const from = e.sourceId !== undefined ? `id:${e.sourceId}` : `src:${e.range.offset}`;
      addNode({
        id: from,
        label: e.sourceId ?? `<${e.sourceName}> @${e.range.line}`,
        sublabel: e.sourceId !== undefined ? `<${e.sourceName}>` : undefined,
        kind: 'file',
      } as DiagramBoxInput);
      const to = e.resolved ? `id:${e.targetId}` : `missing:${e.targetId}`;
      if (e.resolved) {
        const target = result.targets.find((x) => x.id === e.targetId);
        addNode({
          id: to,
          label: e.targetId,
          sublabel: target !== undefined ? `<${target.elementName}>` : undefined,
          kind: 'file',
        } as DiagramBoxInput);
      } else {
        addNode({
          id: to,
          label: e.targetId,
          sublabel: t('diagram.refs.broken'),
          kind: 'missing',
          dashed: true,
        });
      }
      edges.push({ from, to, dashed: !e.resolved });
    }
    const label = t('diagram.svg.referencesLabel');
    if (edges.length === 0) {
      showSvg('', label);
    } else {
      showSvg(buildDiagramSvgDocument(layoutLayeredGraph(nodes, edges), { title: label }), label);
    }

    const table = createEl('table', { className: 'diagram-table' });
    const head = createEl('tr');
    for (const key of [
      'diagram.refs.line',
      'diagram.refs.source',
      'diagram.refs.attribute',
      'diagram.refs.target',
      'diagram.refs.status',
    ] as const) {
      head.appendChild(createEl('th', { text: t(key), attrs: { scope: 'col' } }));
    }
    table.appendChild(head);
    const jump = (offset: number): void => {
      d.dialog.close();
      state.editor?.setSelection(offset, { focus: true, scrollIntoView: true });
    };
    const ordered = [...result.edges].sort((a, b) => Number(a.resolved) - Number(b.resolved));
    for (const e of ordered.slice(0, 1000)) {
      const row = createEl('tr');
      const lineCell = createEl('td');
      const btn = createEl('button', {
        className: 'tb-btn',
        text: String(e.range.line),
        attrs: { type: 'button', 'aria-label': t('diagram.refs.goto', { line: e.range.line }) },
      });
      btn.addEventListener('click', () => jump(e.range.offset));
      lineCell.appendChild(btn);
      row.append(
        lineCell,
        createEl('td', {
          text: e.sourceId !== undefined ? `${e.sourceName} #${e.sourceId}` : e.sourceName,
        }),
        createEl('td', { text: e.attribute }),
        createEl('td', { text: e.targetId }),
        createEl('td', { text: e.resolved ? t('diagram.refs.ok') : t('diagram.refs.broken') }),
      );
      table.appendChild(row);
    }
    const parts: HTMLElement[] = [];
    if (result.edges.length > 0) {
      parts.push(table);
    } else {
      parts.push(createEl('p', { text: t('diagram.refs.none') }));
    }
    if (result.duplicates.length > 0) {
      const list = createEl('ul');
      for (const dup of result.duplicates) {
        list.appendChild(
          createEl('li', {
            text: t('diagram.refs.duplicate', {
              id: dup.id,
              lines: dup.ranges.map((r) => r.line).join(', '),
            }),
          }),
        );
      }
      parts.push(createEl('p', { text: t('diagram.refs.duplicatesHeading') }), list);
    }
    if (result.externalRefs.length > 0) {
      parts.push(createEl('p', { text: t('diagram.refs.crossHeading') }));
      const binding = state.projectBindings.get(state.tabsManager.activeTabId);
      const proj = binding === undefined ? null : await actions.loadProjectContext();
      if (seq !== renderSeq) return;
      if (binding === undefined || proj === null || proj.projectId !== binding.projectId) {
        parts.push(createEl('p', { text: t('diagram.refs.crossNeedProject') }));
      } else {
        const rows = await checkCrossFileReferences(
          result.externalRefs,
          binding.path,
          new Set(proj.paths),
          async (path) => {
            const read = await proj.fs.read(path);
            return read.ok ? new TextDecoder('utf-8').decode(read.bytes) : undefined;
          },
        );
        if (seq !== renderSeq) return;
        const cross = createEl('table', { className: 'diagram-table' });
        const crossHead = createEl('tr');
        for (const key of [
          'diagram.refs.line',
          'diagram.refs.attribute',
          'diagram.refs.link',
          'diagram.refs.status',
        ] as const) {
          crossHead.appendChild(createEl('th', { text: t(key), attrs: { scope: 'col' } }));
        }
        cross.appendChild(crossHead);
        const rank = (s: string): number => (s === 'ok' || s === 'external-url' ? 1 : 0);
        for (const row of [...rows]
          .sort((a, b) => rank(a.status) - rank(b.status))
          .slice(0, 1000)) {
          const tr = createEl('tr');
          const lineCell = createEl('td');
          const btn = createEl('button', {
            className: 'tb-btn',
            text: String(row.reference.range.line),
            attrs: {
              type: 'button',
              'aria-label': t('diagram.refs.goto', { line: row.reference.range.line }),
            },
          });
          btn.addEventListener('click', () => jump(row.reference.range.offset));
          lineCell.appendChild(btn);
          tr.append(
            lineCell,
            createEl('td', { text: row.reference.attribute }),
            createEl('td', { text: row.reference.href }),
            createEl('td', { text: t(`diagram.refs.cross.${row.status}`) }),
          );
          cross.appendChild(tr);
        }
        parts.push(cross);
      }
    }
    d.textBody.replaceChildren(...parts);
  };

  const render = (): void => {
    if (d.modeSelect.value === 'references') {
      void renderReferences();
    } else if (d.modeSelect.value === 'dependency') {
      void renderDependencies();
    } else {
      void renderSchema();
    }
  };

  d.openBtn.addEventListener('click', () => {
    applyDiagramLocale();
    say('');
    d.rootSelect.replaceChildren();
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    d.modeSelect.focus();
    render();
  });
  d.modeSelect.addEventListener('change', render);
  d.rootSelect.addEventListener('change', render);
  d.fileSelect.addEventListener('change', render);
  d.saveSvgBtn.addEventListener('click', () => {
    if (svgText !== '') {
      triggerBlobDownload(new TextEncoder().encode(svgText), 'diagram.svg', 'image/svg+xml');
    }
  });
  d.savePngBtn.addEventListener('click', savePng);
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    renderSeq += 1;
    d.openBtn.focus();
  });

  return { applyDiagramLocale };
}
