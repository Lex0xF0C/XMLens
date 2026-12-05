/**
 * Diagram dialog: a read-only XSD structure diagram of the active document, and a dependency graph
 * of the Project files reachable from a chosen file (`ResourceBundle`, `ADR-0009`). The SVG is built
 * from escaped, generated markup; a text/table alternative is always shown next to it.
 */
import { buildXsdDiagram, describeXsdDiagram, type XsdDiagramNode } from '@xmlens/core';
import {
  buildDiagramSvgDocument,
  layoutLayeredGraph,
  layoutTreeDiagram,
  type DiagramBoxInput,
  type DiagramLinkInput,
  type DiagramTreeInput,
} from '@xmlens/viz';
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
    d.rootLabel.textContent = t('diagram.root.label');
    d.fileLabel.textContent = t('diagram.file.label');
    d.saveSvgBtn.textContent = t('diagram.save');
    d.closeBtn.textContent = t('diagram.close');
    d.textSummary.textContent = t('diagram.text.summary');
  };

  const showSvg = (svg: string, label: string): void => {
    svgText = svg;
    d.saveSvgBtn.disabled = svg === '';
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

  const renderSchema = (): void => {
    d.rootField.hidden = false;
    d.fileField.hidden = true;
    actions.saveActiveEditorSnapshot();
    const text = state.editor?.getText() ?? '';
    const wanted = d.rootSelect.value === '' ? undefined : d.rootSelect.value;
    const result = buildXsdDiagram(text, wanted === undefined ? {} : { rootElement: wanted });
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

  const render = (): void => {
    if (d.modeSelect.value === 'dependency') {
      void renderDependencies();
    } else {
      renderSeq += 1;
      renderSchema();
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
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => {
    renderSeq += 1;
    d.openBtn.focus();
  });

  return { applyDiagramLocale };
}
