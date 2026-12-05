/**
 * Project-wide literal search and replace. Reads Project files through `ProjectFileSystem`, decodes
 * UTF-8 only (other encodings are skipped, never rewritten), and writes replacements back with
 * optimistic `ifVersion` tokens so a file that changed since the search is left alone.
 */
import {
  PROJECT_MANIFEST_PATH,
  replaceText,
  searchText,
  type TextMatch,
  type TextSearchOptions,
} from '@xmlens/project';
import type { ProjectContext } from '../project/projectContext';
import { decodeProjectText, encodeProjectText } from '../project/projectText';
import type { AppActions, AppContext } from './context';

/** Largest file searched; bigger ones are skipped. */
export const PROJECT_SEARCH_MAX_FILE_BYTES = 8 * 1024 * 1024;
/** Total matches collected before the search stops. */
export const PROJECT_SEARCH_MAX_MATCHES = 2000;
/** Match lines listed per file (the file's full count is still shown and replaced). */
const MAX_LISTED_PER_FILE = 50;

interface FoundFile {
  readonly path: string;
  readonly version: string;
  readonly count: number;
  readonly matches: readonly TextMatch[];
}

export function createProjectSearch(ctx: AppContext): Pick<AppActions, 'applyProjectSearchLocale'> {
  const { state, t, actions } = ctx;
  const d = ctx.dom.projectSearch;

  let project: ProjectContext | null = null;
  let found: FoundFile[] = [];
  let snapshot: { query: string; options: TextSearchOptions } | null = null;
  const selected = new Set<string>();

  const say = (text: string): void => {
    d.statusLine.hidden = text === '';
    d.statusLine.textContent = text;
  };

  const applyProjectSearchLocale = (): void => {
    d.openBtn.textContent = t('toolbar.psearch');
    d.title.textContent = t('psearch.dialog.title');
    d.intro.textContent = t('psearch.dialog.intro');
    d.findLabel.textContent = t('psearch.find.label');
    d.replaceLabel.textContent = t('psearch.replace.label');
    d.caseLabel.textContent = t('psearch.case');
    d.wordLabel.textContent = t('psearch.word');
    d.searchBtn.textContent = t('psearch.run');
    d.replaceBtn.textContent = t('psearch.replaceRun');
    d.closeBtn.textContent = t('psearch.close');
    d.results.setAttribute('aria-label', t('psearch.results.label'));
  };

  const options = (): TextSearchOptions => ({
    caseSensitive: d.caseInput.checked,
    wholeWord: d.wordInput.checked,
  });

  const clearResults = (): void => {
    found = [];
    snapshot = null;
    selected.clear();
    d.results.replaceChildren();
    d.results.hidden = true;
    d.replaceBtn.disabled = true;
  };

  const updateReplaceEnabled = (): void => {
    d.replaceBtn.disabled = selected.size === 0;
  };

  const openMatch = async (path: string, match: TextMatch): Promise<void> => {
    d.dialog.close();
    if (!(await actions.openProjectFile(path))) {
      return;
    }
    const lines = (state.editor?.getText() ?? '').split('\n');
    let offset = 0;
    for (let i = 0; i < match.line - 1 && i < lines.length; i += 1) {
      offset += (lines[i]?.length ?? 0) + 1;
    }
    const end = offset + match.column - 1 + match.length;
    state.editor?.setSelectionRange(offset + match.column - 1, end, { focus: true });
  };

  const renderResults = (): void => {
    d.results.replaceChildren();
    for (const file of found) {
      const item = document.createElement('li');
      item.className = 'psearch-file';
      const row = document.createElement('div');
      row.className = 'diff-check';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.id = `psearch-file-${found.indexOf(file)}`;
      box.checked = selected.has(file.path);
      box.setAttribute('aria-label', t('psearch.file.select', { path: file.path }));
      box.addEventListener('change', () => {
        if (box.checked) {
          selected.add(file.path);
        } else {
          selected.delete(file.path);
        }
        updateReplaceEnabled();
      });
      const name = document.createElement('span');
      name.className = 'psearch-path';
      name.textContent = `${file.path} (${file.count})`;
      row.append(box, name);
      const list = document.createElement('ul');
      list.className = 'psearch-matches';
      for (const match of file.matches.slice(0, MAX_LISTED_PER_FILE)) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'diag-item-btn';
        btn.textContent = `${match.line}:${match.column}  ${match.lineText.trim()}`;
        btn.addEventListener('click', () => void openMatch(file.path, match));
        li.appendChild(btn);
        list.appendChild(li);
      }
      if (file.count > MAX_LISTED_PER_FILE) {
        const more = document.createElement('li');
        more.className = 'psearch-more';
        more.textContent = t('psearch.match.more', { count: file.count - MAX_LISTED_PER_FILE });
        list.appendChild(more);
      }
      item.append(row, list);
      d.results.appendChild(item);
    }
    d.results.hidden = found.length === 0;
    updateReplaceEnabled();
  };

  const runSearch = async (): Promise<void> => {
    clearResults();
    const query = d.findInput.value;
    if (query === '') {
      say(t('psearch.status.empty'));
      return;
    }
    project = await actions.loadProjectContext();
    if (project === null) {
      say(t('psearch.noProject'));
      return;
    }
    say(t('psearch.status.searching'));
    const opts = options();
    let scanned = 0;
    let skipped = 0;
    let total = 0;
    let truncated = false;
    const hits: FoundFile[] = [];
    for (const path of [...project.paths].sort()) {
      if (path === PROJECT_MANIFEST_PATH) {
        continue;
      }
      const read = await project.fs.read(path);
      if (!read.ok) {
        skipped += 1;
        continue;
      }
      const decoded = decodeProjectText(read.bytes, PROJECT_SEARCH_MAX_FILE_BYTES);
      if (!decoded.ok) {
        skipped += 1;
        continue;
      }
      scanned += 1;
      const budget = PROJECT_SEARCH_MAX_MATCHES - total;
      const matches = searchText(decoded.text, query, opts, budget);
      if (matches.length > 0) {
        hits.push({ path, version: read.stat.version, count: matches.length, matches });
        total += matches.length;
      }
      if (total >= PROJECT_SEARCH_MAX_MATCHES) {
        truncated = true;
        break;
      }
    }
    found = hits;
    snapshot = { query, options: opts };
    for (const file of hits) {
      selected.add(file.path);
    }
    renderResults();
    if (hits.length === 0) {
      say(t('psearch.status.none', { scanned, skipped }));
      return;
    }
    const base = t('psearch.status.found', {
      matches: total,
      files: hits.length,
      scanned,
      skipped,
    });
    say(truncated ? `${base} ${t('psearch.status.truncated', { matches: total })}` : base);
  };

  const runReplace = async (): Promise<void> => {
    if (project === null || snapshot === null) {
      return;
    }
    const { query, options: opts } = snapshot;
    const targets = found.filter((f) => selected.has(f.path));
    if (targets.length === 0) {
      say(t('psearch.status.noneSelected'));
      return;
    }
    const replacement = d.replaceInput.value;
    d.replaceBtn.disabled = true;
    d.searchBtn.disabled = true;
    let replaced = 0;
    let files = 0;
    let failed = 0;
    const changedPaths = new Set<string>();
    try {
      for (const file of targets) {
        const read = await project.fs.read(file.path);
        const decoded = read.ok
          ? decodeProjectText(read.bytes, PROJECT_SEARCH_MAX_FILE_BYTES)
          : null;
        if (!read.ok || decoded === null || !decoded.ok || read.stat.version !== file.version) {
          failed += 1;
          continue;
        }
        const out = replaceText(decoded.text, query, replacement, opts);
        if (out.count === 0) {
          continue;
        }
        const written = await project.fs.write(
          file.path,
          encodeProjectText(out.text, decoded.bom),
          { ifVersion: file.version },
        );
        if (written.ok) {
          replaced += out.count;
          files += 1;
          changedPaths.add(file.path);
        } else {
          failed += 1;
        }
      }
    } finally {
      d.searchBtn.disabled = false;
    }
    clearResults();
    await actions.refreshProject();
    const parts = [t('psearch.status.replaced', { count: replaced, files })];
    if (failed > 0) {
      parts.push(t('psearch.status.replacedIssues', { failed }));
    }
    let staleTabs = 0;
    for (const binding of state.projectBindings.values()) {
      if (changedPaths.has(binding.path)) {
        staleTabs += 1;
      }
    }
    if (staleTabs > 0) {
      parts.push(t('psearch.status.openTabs', { tabs: staleTabs }));
    }
    say(parts.join(' '));
  };

  d.openBtn.addEventListener('click', () => {
    applyProjectSearchLocale();
    say('');
    clearResults();
    if (!d.dialog.open) {
      d.dialog.showModal();
    }
    d.findInput.focus();
    void actions.loadProjectContext().then((p) => {
      project = p;
      d.projectInfo.textContent =
        p === null
          ? t('psearch.noProject')
          : t('psearch.project.info', { name: p.projectName, count: p.paths.length });
    });
  });
  d.searchBtn.addEventListener('click', () => void runSearch());
  d.replaceBtn.addEventListener('click', () => void runReplace());
  d.findInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      void runSearch();
    }
  });
  for (const el of [d.findInput, d.caseInput, d.wordInput]) {
    el.addEventListener('input', clearResults);
  }
  d.closeBtn.addEventListener('click', () => d.dialog.close());
  d.dialog.addEventListener('close', () => d.openBtn.focus());

  return { applyProjectSearchLocale };
}
