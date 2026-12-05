/**
 * Project Explorer (M3): a left pane to create, open, and import Projects stored in IndexedDB,
 * browse their files, open files in editor tabs, and mark root documents and XML catalogs in
 * `xmlens.project.json`. Engines never see this state; it only talks to `ProjectFileSystem`.
 */
import {
  createEmptyManifest,
  loadProjectManifest,
  PROJECT_MANIFEST_PATH,
  profileProjectFolder,
  saveProjectManifest,
  type FileStat,
  type ProfileManifest,
  type ProjectFileSystem,
  type ProjectManifest,
} from '@xmlens/project';
import {
  createProject,
  deleteProject,
  IndexedDbFs,
  loadDirectoryHandle,
  saveDirectoryHandle,
  listProjects,
  openProjectDb,
  requestPersistentStorage,
  type ProjectInfo,
} from '../projectStorage/indexedDbFs';
import { planImport, totalSkipped } from '../project/importEntries';
import {
  ensureReadWrite,
  FsaFs,
  isFsaSupported,
  pickDirectory,
  UnavailableFs,
  type FsaDirectoryHandle,
} from '../projectStorage/fsaFs';
import { loadProfileFiles, listProfiles } from '../profiles/registry';
import { triggerBlobDownload } from '../saveXml';
import type { ProjectContext } from '../project/projectContext';
import {
  baseName,
  buildExplorerRows,
  computeFileRoles,
  forgetPath,
  generateProjectId,
  isOpenableInEditor,
  setCatalog,
  setRoot,
  type ExplorerRow,
  type FileKind,
} from '../project/projectModel';
import type { ValidationMessageKey } from '../validationView';
import type { AppActions, AppContext } from './context';
import { createEl } from './dom';

const STORAGE_LAST_PROJECT_KEY = 'xmlens.project.last';
const STORAGE_EXPLORER_OPEN_KEY = 'xmlens.explorer.open';

type StatusKind = 'info' | 'warning' | 'error';
interface StatusMessage {
  readonly key: ValidationMessageKey;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly kind: StatusKind;
}

type PendingConfirm =
  { readonly type: 'project' } | { readonly type: 'file'; readonly path: string };

/** Largest ZIP file accepted for import before it is even handed to the worker. */
const ZIP_MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access restrictions.
  }
}

const KIND_KEYS: Readonly<Record<FileKind, ValidationMessageKey | null>> = {
  xml: 'explorer.kind.xml',
  schema: 'explorer.kind.schema',
  stylesheet: 'explorer.kind.stylesheet',
  schematron: 'explorer.kind.schematron',
  catalog: 'explorer.kind.catalog',
  other: null,
};

export function createExplorer(
  ctx: AppContext,
): Pick<
  AppActions,
  | 'applyExplorerLocale'
  | 'loadProjectContext'
  | 'updateProjectManifest'
  | 'refreshProject'
  | 'openProjectFile'
> {
  const { t } = ctx;
  const { projectBtn, explorerPane, explorerHeading, explorerBody, workspace } = ctx.dom;

  // ---- controller state (feature-private; engines never read it) ----
  let db: IDBDatabase | null = null;
  let initialized = false;
  let projects: ProjectInfo[] = [];
  let currentId: string | null = null;
  let manifest: ProjectManifest = createEmptyManifest();
  let manifestVersion = '';
  let entries: readonly FileStat[] = [];
  const collapsed = new Set<string>();
  let selectedPath: string | null = null;
  let pendingConfirm: PendingConfirm | null = null;
  let status: StatusMessage | null = null;
  let busy = false;
  let profiles: readonly ProfileManifest[] = [];

  // ---- static DOM ----
  const projectField = createEl('div', { className: 'control-group explorer-project-field' });
  const projectLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'explorer-project-select' },
  });
  const projectSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'explorer-project-select' },
  });
  projectField.append(projectLabel, projectSelect);

  const makeBtn = (id: string): HTMLButtonElement =>
    createEl('button', { className: 'tb-btn', attrs: { id, type: 'button' } });
  const newBtn = makeBtn('explorer-new-button');
  const importFolderBtn = makeBtn('explorer-import-folder-button');
  const importFilesBtn = makeBtn('explorer-import-files-button');
  const importZipBtn = makeBtn('explorer-import-zip-button');
  const exportZipBtn = makeBtn('explorer-export-zip-button');
  const openFolderBtn = makeBtn('explorer-open-folder-button');
  const reconnectBtn = makeBtn('explorer-reconnect-folder-button');
  const profileSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'explorer-profile-select' },
  });
  const profileLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'explorer-profile-select' },
  });
  const addProfileBtn = makeBtn('explorer-add-profile-button');
  const profileRow = createEl('div', { className: 'explorer-row' });
  profileRow.append(profileLabel, profileSelect, addProfileBtn);
  const deleteProjectBtn = makeBtn('explorer-delete-project-button');
  const actionRow = createEl('div', { className: 'explorer-row' });
  actionRow.append(
    newBtn,
    importFolderBtn,
    importFilesBtn,
    importZipBtn,
    exportZipBtn,
    openFolderBtn,
    reconnectBtn,
    deleteProjectBtn,
  );

  const folderInput = createEl('input', {
    className: 'explorer-file-input',
    attrs: { type: 'file', tabindex: '-1', 'aria-hidden': 'true', multiple: '' },
  });
  folderInput.setAttribute('webkitdirectory', '');
  folderInput.id = 'explorer-folder-input';
  const filesInput = createEl('input', {
    className: 'explorer-file-input',
    attrs: {
      id: 'explorer-files-input',
      type: 'file',
      multiple: '',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });

  const zipInput = createEl('input', {
    className: 'explorer-file-input',
    attrs: {
      id: 'explorer-zip-input',
      type: 'file',
      accept: '.zip,application/zip',
      tabindex: '-1',
      'aria-hidden': 'true',
    },
  });

  const newForm = createEl('form', { className: 'explorer-row explorer-form' });
  newForm.hidden = true;
  const nameLabel = createEl('label', {
    className: 'control-label',
    attrs: { for: 'explorer-name-input' },
  });
  const nameInput = createEl('input', {
    className: 'tb-select explorer-name-input',
    attrs: { id: 'explorer-name-input', type: 'text', maxlength: '120', autocomplete: 'off' },
  });
  const createBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'explorer-create-button', type: 'submit' },
  });
  const cancelNewBtn = makeBtn('explorer-cancel-new-button');
  newForm.append(nameLabel, nameInput, createBtn, cancelNewBtn);

  const confirmRow = createEl('div', {
    className: 'explorer-row explorer-confirm',
    attrs: { role: 'alertdialog', 'aria-labelledby': 'explorer-confirm-text' },
  });
  confirmRow.hidden = true;
  const confirmText = createEl('span', { attrs: { id: 'explorer-confirm-text' } });
  const confirmYesBtn = makeBtn('explorer-confirm-yes-button');
  const confirmNoBtn = makeBtn('explorer-confirm-no-button');
  confirmRow.append(confirmText, confirmYesBtn, confirmNoBtn);

  const statusBox = createEl('div', {
    className: 'explorer-status',
    attrs: { role: 'status', 'aria-live': 'polite' },
  });

  const emptyMsg = createEl('p', { className: 'explorer-empty' });
  const tree = createEl('div', {
    className: 'explorer-tree',
    attrs: { id: 'explorer-tree', role: 'tree' },
  });

  const details = createEl('div', {
    className: 'explorer-details',
    attrs: { role: 'group', 'aria-labelledby': 'explorer-details-title' },
  });
  details.hidden = true;
  const detailsTitle = createEl('div', {
    className: 'explorer-details-title',
    attrs: { id: 'explorer-details-title' },
  });
  const detailsRoles = createEl('div', { className: 'explorer-details-roles' });
  const detailsActions = createEl('div', { className: 'explorer-row' });
  const openFileBtn = makeBtn('explorer-open-file-button');
  const rootBtn = makeBtn('explorer-root-button');
  const catalogBtn = makeBtn('explorer-catalog-button');
  const removeFileBtn = makeBtn('explorer-remove-file-button');
  detailsActions.append(openFileBtn, rootBtn, catalogBtn, removeFileBtn);
  details.append(detailsTitle, detailsRoles, detailsActions);

  explorerBody.append(
    projectField,
    actionRow,
    profileRow,
    folderInput,
    filesInput,
    zipInput,
    newForm,
    confirmRow,
    statusBox,
    emptyMsg,
    tree,
    details,
  );

  // ---- helpers ----
  const setStatus = (next: StatusMessage | null): void => {
    status = next;
    renderStatus();
  };

  const currentProject = (): ProjectInfo | undefined => projects.find((p) => p.id === currentId);

  /** Folder Projects (File System Access) whose handle permission is currently granted. */
  const folderFs = new Map<string, FsaFs>();
  const unavailableFs = new UnavailableFs();
  const isFolderProject = (id: string | null): boolean =>
    id !== null && projects.find((p) => p.id === id)?.storage === 'fsa';

  const fsFor = (id: string): ProjectFileSystem => {
    if (!db) {
      throw new Error('Project database is not open');
    }
    if (isFolderProject(id)) {
      return folderFs.get(id) ?? unavailableFs;
    }
    return new IndexedDbFs(db, id);
  };

  // Serializes storage work so rapid user actions queue instead of being dropped or interleaved.
  let chain: Promise<void> = Promise.resolve();
  const guarded = (work: () => Promise<void>): Promise<void> => {
    const run = chain.then(async () => {
      busy = true;
      syncDisabled();
      try {
        await work();
      } catch {
        setStatus({ key: 'explorer.status.storageError', kind: 'error' });
      } finally {
        busy = false;
        syncDisabled();
      }
    });
    chain = run;
    return run;
  };

  // ---- rendering ----
  const kindLabel = (kind: FileKind): string => {
    const key = KIND_KEYS[kind];
    return key ? t(key) : '';
  };

  const rolesText = (path: string): string => {
    const roles = computeFileRoles(path, manifest);
    const parts: string[] = [];
    if (roles.isRoot) {
      parts.push(t('explorer.role.root'));
    }
    const label = kindLabel(roles.kind);
    if (label) {
      parts.push(label);
    }
    if (roles.override) {
      parts.push(roles.override);
    }
    return parts.join(', ');
  };

  const renderStatus = (): void => {
    statusBox.textContent = status ? t(status.key, status.params) : '';
    statusBox.classList.toggle('is-warning', status?.kind === 'warning');
    statusBox.classList.toggle('is-error', status?.kind === 'error');
  };

  const syncDisabled = (): void => {
    const hasProject = currentId !== null;
    for (const btn of [newBtn, importFolderBtn, importFilesBtn, importZipBtn]) {
      btn.disabled = busy;
    }
    exportZipBtn.disabled = busy || !hasProject || entries.length === 0;
    exportZipBtn.hidden = !hasProject;
    openFolderBtn.hidden = !isFsaSupported();
    openFolderBtn.disabled = busy;
    reconnectBtn.hidden = !(
      hasProject &&
      isFolderProject(currentId) &&
      !folderFs.has(currentId ?? '')
    );
    reconnectBtn.disabled = busy;
    addProfileBtn.disabled = busy || profiles.length === 0;
    profileRow.hidden = profiles.length === 0;
    projectSelect.disabled = busy || projects.length === 0;
    deleteProjectBtn.disabled = busy || !hasProject;
    deleteProjectBtn.hidden = !hasProject;
    createBtn.disabled = busy;
  };

  const renderProjectSelect = (): void => {
    projectSelect.replaceChildren(
      ...projects.map((p) => {
        const opt = createEl('option', { text: p.name, attrs: { value: p.id } });
        opt.selected = p.id === currentId;
        return opt;
      }),
    );
    projectField.hidden = projects.length === 0;
  };

  const renderConfirm = (): void => {
    confirmRow.hidden = pendingConfirm === null;
    if (!pendingConfirm) {
      return;
    }
    confirmText.textContent =
      pendingConfirm.type === 'project'
        ? t(
            isFolderProject(currentId)
              ? 'explorer.confirm.forgetFolder'
              : 'explorer.confirm.deleteProject',
            { name: currentProject()?.name ?? '' },
          )
        : t(
            isFolderProject(currentId)
              ? 'explorer.confirm.removeDiskFile'
              : 'explorer.confirm.removeFile',
            { path: pendingConfirm.path },
          );
  };

  const visibleRows = (): readonly ExplorerRow[] =>
    buildExplorerRows(entries, collapsed, new Set([PROJECT_MANIFEST_PATH]));

  const renderDetails = (): void => {
    const path = selectedPath;
    const exists = path !== null && entries.some((e) => e.path === path);
    details.hidden = !exists || path === null;
    if (!exists || path === null) {
      return;
    }
    const roles = computeFileRoles(path, manifest);
    detailsTitle.textContent = path;
    detailsRoles.textContent = rolesText(path) || t('explorer.role.none');
    openFileBtn.disabled = !isOpenableInEditor(path);
    rootBtn.textContent = roles.isRoot
      ? t('explorer.action.unsetRoot')
      : t('explorer.action.setRoot');
    catalogBtn.textContent = roles.isCatalog
      ? t('explorer.action.unsetCatalog')
      : t('explorer.action.setCatalog');
  };

  const renderTree = (focusPath?: string): void => {
    const rows = visibleRows();
    const hasProject = currentId !== null;
    emptyMsg.hidden = rows.length > 0 && hasProject;
    emptyMsg.textContent = !hasProject
      ? t('explorer.empty.noProject')
      : rows.length === 0
        ? t('explorer.empty.noFiles')
        : '';
    tree.hidden = rows.length === 0;
    tree.setAttribute('aria-label', t('explorer.treeLabel'));

    const tabStop =
      (selectedPath && rows.some((r) => r.path === selectedPath) ? selectedPath : null) ??
      rows[0]?.path ??
      null;

    tree.replaceChildren(
      ...rows.map((row) => {
        const item = createEl('div', {
          className: `explorer-item is-${row.type} explorer-level-${Math.min(row.level, 12)}`,
          attrs: {
            role: 'treeitem',
            'aria-level': String(row.level),
            'aria-selected': row.path === selectedPath ? 'true' : 'false',
            tabindex: row.path === tabStop ? '0' : '-1',
            'data-path': row.path,
          },
        });
        if (row.type === 'folder') {
          item.setAttribute('aria-expanded', collapsed.has(row.path) ? 'false' : 'true');
          item.append(
            createEl('span', {
              className: 'explorer-twisty',
              text: collapsed.has(row.path) ? '+' : '-',
              attrs: { 'aria-hidden': 'true' },
            }),
            createEl('span', { className: 'explorer-name', text: row.name }),
          );
        } else {
          item.append(createEl('span', { className: 'explorer-name', text: row.name }));
          const text = rolesText(row.path);
          if (text) {
            item.append(createEl('span', { className: 'explorer-role', text }));
          }
        }
        return item;
      }),
    );

    if (focusPath) {
      const target = [...tree.children].find((c) => c.getAttribute('data-path') === focusPath);
      (target as HTMLElement | undefined)?.focus();
    }
    renderDetails();
  };

  const renderAll = (): void => {
    renderProjectSelect();
    renderConfirm();
    renderStatus();
    renderTree();
    syncDisabled();
  };

  // ---- data operations ----
  const reloadEntries = async (): Promise<void> => {
    if (!currentId) {
      entries = [];
      manifest = createEmptyManifest();
      manifestVersion = '';
      return;
    }
    const fs = fsFor(currentId);
    const listed = await fs.list();
    entries = listed.ok ? listed.entries : [];
    const loaded = await loadProjectManifest(fs);
    if (loaded.ok) {
      manifest = loaded.manifest;
      manifestVersion = loaded.version;
      if (loaded.diagnostics.length > 0) {
        setStatus({ key: 'explorer.status.manifestWarnings', kind: 'warning' });
      }
    } else {
      manifest = createEmptyManifest();
      manifestVersion = '';
      setStatus({ key: 'explorer.status.manifestInvalid', kind: 'warning' });
    }
    if (selectedPath && !entries.some((e) => e.path === selectedPath)) {
      selectedPath = null;
    }
  };

  /** Restores a folder Project's handle; `interactive` may show the browser permission prompt. */
  const connectFolder = async (id: string, interactive: boolean): Promise<boolean> => {
    if (!db) {
      return false;
    }
    if (folderFs.has(id)) {
      return true;
    }
    const stored = (await loadDirectoryHandle(db, id)) as FsaDirectoryHandle | undefined;
    if (!stored || !(await ensureReadWrite(stored, interactive))) {
      return false;
    }
    folderFs.set(id, new FsaFs(stored));
    return true;
  };

  const selectProject = async (id: string | null): Promise<void> => {
    currentId = id;
    selectedPath = null;
    collapsed.clear();
    pendingConfirm = null;
    writeStorage(STORAGE_LAST_PROJECT_KEY, id);
    if (id !== null && isFolderProject(id) && !(await connectFolder(id, false))) {
      setStatus({ key: 'explorer.status.folderNeedsPermission', kind: 'warning' });
    }
    await reloadEntries();
  };

  const openFolderLive = async (): Promise<void> => {
    if (!db) {
      return;
    }
    const handle = await pickDirectory();
    if (!handle) {
      return;
    }
    const info: ProjectInfo = {
      id: generateProjectId(),
      name: handle.name,
      createdAt: Date.now(),
      storage: 'fsa',
    };
    await saveDirectoryHandle(db, info.id, handle);
    await createProject(db, info);
    folderFs.set(info.id, new FsaFs(handle));
    projects = await listProjects(db);
    await selectProject(info.id);
    setStatus({ key: 'explorer.status.folderOpened', params: { name: info.name }, kind: 'info' });
  };

  const reconnectFolder = async (): Promise<void> => {
    const id = currentId;
    if (id === null || !isFolderProject(id)) {
      return;
    }
    if (await connectFolder(id, true)) {
      await selectProject(id);
      setStatus({ key: 'explorer.status.folderReconnected', kind: 'info' });
    } else {
      setStatus({ key: 'explorer.status.folderNeedsPermission', kind: 'warning' });
    }
  };

  const persistManifest = async (next: ProjectManifest): Promise<boolean> => {
    if (!currentId) {
      return false;
    }
    const saved = await saveProjectManifest(
      fsFor(currentId),
      next,
      manifestVersion ? { ifVersion: manifestVersion } : { ifVersion: '' },
    );
    if (!saved.ok) {
      setStatus({ key: 'explorer.status.manifestConflict', kind: 'error' });
      await reloadEntries();
      return false;
    }
    manifest = next;
    manifestVersion = saved.stat.version;
    const listed = await fsFor(currentId).list();
    entries = listed.ok ? listed.entries : entries;
    return true;
  };

  const ensureInitialized = async (): Promise<void> => {
    if (initialized) {
      return;
    }
    initialized = true;
    try {
      db = await openProjectDb();
      projects = await listProjects(db);
      const last = readStorage(STORAGE_LAST_PROJECT_KEY);
      const initial = projects.find((p) => p.id === last) ?? projects[0] ?? null;
      await selectProject(initial?.id ?? null);
    } catch {
      initialized = false;
      db = null;
      setStatus({ key: 'explorer.status.storageUnavailable', kind: 'error' });
    }
  };

  const createNewProject = async (name: string): Promise<ProjectInfo> => {
    if (!db) {
      throw new Error('Project database is not open');
    }
    const info: ProjectInfo = { id: generateProjectId(), name, createdAt: Date.now() };
    await createProject(db, info);
    projects = await listProjects(db);
    await selectProject(info.id);
    await persistManifest(createEmptyManifest(name));
    return info;
  };

  interface ImportItem {
    readonly path: string;
    readonly size: number;
    readonly bytes: () => Promise<Uint8Array>;
  }

  /** Writes planned items into the current (or a new) Project; shared by folder, files, and ZIP. */
  const importItems = async (
    items: readonly ImportItem[],
    options: { readonly stripSharedRoot: boolean; readonly fallbackName: string },
  ): Promise<void> => {
    if (!db) {
      return;
    }
    const plan = planImport(
      items.map((i) => ({ path: i.path, size: i.size })),
      { stripSharedRoot: options.stripSharedRoot },
    );
    if (plan.accepted.length === 0) {
      setStatus({ key: 'explorer.status.importNothing', kind: 'warning' });
      return;
    }
    if (!currentId) {
      await createNewProject(plan.strippedRoot ?? options.fallbackName);
    }
    const id = currentId;
    if (!id) {
      return;
    }
    void requestPersistentStorage();
    const fs = fsFor(id);
    let written = 0;
    let failed = 0;
    for (const item of plan.accepted) {
      const source = items[item.index];
      if (!source) {
        continue;
      }
      const result = await fs.write(item.path, await source.bytes());
      if (result.ok) {
        written++;
      } else {
        failed++;
      }
    }
    await reloadEntries();
    const skipped = totalSkipped(plan) + failed;
    if (plan.caseCollisionGroups > 0) {
      setStatus({
        key: 'explorer.status.importedCollisions',
        params: { count: written, groups: plan.caseCollisionGroups },
        kind: 'warning',
      });
    } else if (skipped > 0) {
      setStatus({
        key: 'explorer.status.importedSkipped',
        params: { count: written, skipped },
        kind: 'warning',
      });
    } else {
      setStatus({ key: 'explorer.status.imported', params: { count: written }, kind: 'info' });
    }
  };

  const importFiles = (files: readonly File[], isFolder: boolean): Promise<void> =>
    importItems(
      files.map((f) => ({
        path: isFolder && f.webkitRelativePath ? f.webkitRelativePath : f.name,
        size: f.size,
        bytes: async () => new Uint8Array(await f.arrayBuffer()),
      })),
      { stripSharedRoot: isFolder, fallbackName: t('explorer.defaultProjectName') },
    );

  const importZip = async (file: File): Promise<void> => {
    if (file.size > ZIP_MAX_ARCHIVE_BYTES) {
      setStatus({ key: 'explorer.status.zipTooLarge', kind: 'error' });
      return;
    }
    setStatus({ key: 'explorer.status.zipReading', kind: 'info' });
    renderStatus();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const outcome = await ctx.clients.zipWorkerClient.read(bytes);
    if (outcome.status === 'cancelled') {
      return;
    }
    if (outcome.status === 'timeout') {
      setStatus({ key: 'explorer.status.zipTimeout', kind: 'error' });
      return;
    }
    if (outcome.status === 'error') {
      setStatus({
        key: 'explorer.status.zipFailed',
        params: { detail: outcome.message },
        kind: 'error',
      });
      return;
    }
    const read = outcome.value;
    if (!read.ok) {
      setStatus({
        key: 'explorer.status.zipRejected',
        params: { reason: t(`explorer.zipError.${read.code}`), detail: read.detail ?? '' },
        kind: 'error',
      });
      return;
    }
    await importItems(
      read.entries.map((e) => ({
        path: e.name,
        size: e.bytes.length,
        bytes: () => Promise.resolve(e.bytes),
      })),
      {
        stripSharedRoot: true,
        fallbackName: file.name.replace(/\.zip$/i, '') || t('explorer.defaultProjectName'),
      },
    );
  };

  const renderProfileSelect = (): void => {
    profileSelect.replaceChildren(
      ...profiles.map((p) =>
        createEl('option', { text: p.name[ctx.state.locale], attrs: { value: p.id } }),
      ),
    );
  };

  /** Copies a bundled pack into the Project under `profiles/<id>/` (user-supplied schemas excluded). */
  const addProfilePack = async (): Promise<void> => {
    const profile = profiles.find((p) => p.id === profileSelect.value);
    if (!profile || !db) {
      return;
    }
    if (!currentId) {
      await createNewProject(profile.name[ctx.state.locale]);
    }
    const id = currentId;
    if (!id) {
      return;
    }
    const fs = fsFor(id);
    const folder = profileProjectFolder(profile.id);
    let count = 0;
    for (const file of await loadProfileFiles(profile)) {
      const result = await fs.write(`${folder}/${file.path}`, file.bytes);
      if (!result.ok) {
        setStatus({ key: 'explorer.status.storageError', kind: 'error' });
        return;
      }
      count += 1;
    }
    await reloadEntries();
    const name = profile.name[ctx.state.locale];
    if (profile.userSuppliedSchemas.length === 0) {
      setStatus({
        key: 'explorer.status.profileAdded',
        params: { name, count, folder },
        kind: 'info',
      });
    } else {
      setStatus({
        key: 'explorer.status.profileAddedSchemas',
        params: {
          name,
          count,
          folder,
          schemas: profile.userSuppliedSchemas.map((s) => s.fileName).join(', '),
        },
        kind: 'info',
      });
    }
  };

  const exportZip = async (): Promise<void> => {
    const id = currentId;
    if (!id || entries.length === 0) {
      return;
    }
    const fs = fsFor(id);
    const files: { path: string; bytes: Uint8Array }[] = [];
    for (const entry of entries) {
      const read = await fs.read(entry.path);
      if (!read.ok) {
        setStatus({
          key: 'explorer.status.openFailed',
          params: { path: entry.path },
          kind: 'error',
        });
        return;
      }
      files.push({ path: entry.path, bytes: read.bytes });
    }
    const outcome = await ctx.clients.zipWorkerClient.write(files);
    if (outcome.status !== 'ok') {
      setStatus({
        key: 'explorer.status.zipFailed',
        params: { detail: outcome.status === 'error' ? outcome.message : outcome.status },
        kind: 'error',
      });
      return;
    }
    triggerBlobDownload(
      outcome.value,
      `${currentProject()?.name || 'project'}.zip`,
      'application/zip',
    );
    setStatus({
      key: 'explorer.status.zipExported',
      params: { count: files.length },
      kind: 'info',
    });
  };

  /** Opens `path` in an editor tab, or switches to the tab already bound to it. */
  const openProjectFile = async (path: string): Promise<boolean> => {
    if (!currentId || !isOpenableInEditor(path)) {
      setStatus({ key: 'explorer.status.notOpenable', params: { path }, kind: 'warning' });
      return false;
    }
    const projectId = currentId;
    for (const tab of ctx.state.tabsManager.tabs) {
      const bound = ctx.state.projectBindings.get(tab.id);
      if (bound && bound.projectId === projectId && bound.path === path) {
        ctx.actions.switchToTab(tab.id);
        return true;
      }
    }
    const read = await fsFor(projectId).read(path);
    if (!read.ok) {
      setStatus({ key: 'explorer.status.openFailed', params: { path }, kind: 'error' });
      return false;
    }
    const file = new File([read.bytes as BlobPart], baseName(path), { type: 'application/xml' });
    await ctx.actions.openXmlFile(file, { projectId, path, version: read.stat.version });
    return true;
  };

  const openSelectedFile = async (path: string): Promise<void> => {
    await openProjectFile(path);
  };

  const currentContext = (): ProjectContext | null =>
    db && currentId
      ? {
          projectId: currentId,
          projectName: currentProject()?.name ?? '',
          fs: fsFor(currentId),
          manifest,
          paths: entries.map((e) => e.path),
        }
      : null;

  const loadProjectContext = async (): Promise<ProjectContext | null> => {
    await guarded(ensureInitialized);
    return currentContext();
  };

  const updateProjectManifest = async (
    change: (m: ProjectManifest) => ProjectManifest,
  ): Promise<boolean> => {
    let ok = false;
    await guarded(async () => {
      await ensureInitialized();
      if (currentId) {
        ok = await persistManifest(change(manifest));
        renderAll();
      }
    });
    return ok;
  };

  const refreshProject = (): Promise<void> =>
    guarded(async () => {
      await reloadEntries();
      renderAll();
    });

  const toggleRole = async (kind: 'root' | 'catalog'): Promise<void> => {
    const path = selectedPath;
    if (!path) {
      return;
    }
    const roles = computeFileRoles(path, manifest);
    const next =
      kind === 'root'
        ? setRoot(manifest, path, !roles.isRoot)
        : setCatalog(manifest, path, !roles.isCatalog);
    if (await persistManifest(next)) {
      setStatus(null);
    }
  };

  const removeFile = async (path: string): Promise<void> => {
    if (!currentId) {
      return;
    }
    const fs = fsFor(currentId);
    const removed = await fs.remove(path);
    if (!removed.ok && removed.error.code !== 'not-found') {
      setStatus({ key: 'explorer.status.storageError', kind: 'error' });
      return;
    }
    if (selectedPath === path) {
      selectedPath = null;
    }
    await persistManifest(forgetPath(manifest, path));
    setStatus({ key: 'explorer.status.fileRemoved', params: { path }, kind: 'info' });
  };

  const removeProject = async (): Promise<void> => {
    if (!db || !currentId) {
      return;
    }
    const name = currentProject()?.name ?? '';
    await deleteProject(db, currentId);
    projects = await listProjects(db);
    await selectProject(projects[0]?.id ?? null);
    setStatus({ key: 'explorer.status.projectDeleted', params: { name }, kind: 'info' });
  };

  // ---- events ----
  const setOpen = (open: boolean): void => {
    explorerPane.hidden = !open;
    workspace.classList.toggle('has-explorer', open);
    projectBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    writeStorage(STORAGE_EXPLORER_OPEN_KEY, open ? '1' : null);
  };

  const openPane = async (): Promise<void> => {
    setOpen(true);
    await guarded(ensureInitialized);
    renderAll();
  };

  projectBtn.addEventListener('click', () => {
    if (explorerPane.hidden) {
      void openPane();
    } else {
      setOpen(false);
      projectBtn.focus();
    }
  });

  projectSelect.addEventListener('change', () => {
    void guarded(async () => {
      await selectProject(projectSelect.value || null);
      setStatus(null);
      renderAll();
    });
  });

  newBtn.addEventListener('click', () => {
    newForm.hidden = false;
    nameInput.value = '';
    nameInput.focus();
  });
  cancelNewBtn.addEventListener('click', () => {
    newForm.hidden = true;
    newBtn.focus();
  });
  newForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      setStatus({ key: 'explorer.status.nameRequired', kind: 'warning' });
      nameInput.focus();
      return;
    }
    void guarded(async () => {
      void requestPersistentStorage();
      await createNewProject(name);
      newForm.hidden = true;
      setStatus({ key: 'explorer.status.created', params: { name }, kind: 'info' });
      renderAll();
      newBtn.focus();
    });
  });

  importFolderBtn.addEventListener('click', () => {
    folderInput.value = '';
    folderInput.click();
  });
  importFilesBtn.addEventListener('click', () => {
    filesInput.value = '';
    filesInput.click();
  });
  folderInput.addEventListener('change', () => {
    const files = [...(folderInput.files ?? [])];
    void guarded(async () => {
      await ensureInitialized();
      await importFiles(files, true);
      renderAll();
    });
  });
  filesInput.addEventListener('change', () => {
    const files = [...(filesInput.files ?? [])];
    void guarded(async () => {
      await ensureInitialized();
      await importFiles(files, false);
      renderAll();
    });
  });

  importZipBtn.addEventListener('click', () => {
    zipInput.value = '';
    zipInput.click();
  });
  zipInput.addEventListener('change', () => {
    const file = zipInput.files?.[0];
    if (!file) {
      return;
    }
    void guarded(async () => {
      await ensureInitialized();
      await importZip(file);
      renderAll();
    });
  });
  exportZipBtn.addEventListener('click', () => {
    void guarded(async () => {
      await exportZip();
      renderAll();
    });
  });

  openFolderBtn.addEventListener('click', () => {
    void guarded(async () => {
      await ensureInitialized();
      await openFolderLive();
      renderAll();
    });
  });
  reconnectBtn.addEventListener('click', () => {
    void guarded(async () => {
      await reconnectFolder();
      renderAll();
    });
  });

  addProfileBtn.addEventListener('click', () => {
    void guarded(async () => {
      await ensureInitialized();
      await addProfilePack();
      renderAll();
    });
  });

  deleteProjectBtn.addEventListener('click', () => {
    pendingConfirm = { type: 'project' };
    renderConfirm();
    confirmNoBtn.focus();
  });
  removeFileBtn.addEventListener('click', () => {
    if (selectedPath) {
      pendingConfirm = { type: 'file', path: selectedPath };
      renderConfirm();
      confirmNoBtn.focus();
    }
  });
  confirmNoBtn.addEventListener('click', () => {
    const wasFile = pendingConfirm?.type === 'file';
    pendingConfirm = null;
    renderConfirm();
    (wasFile ? removeFileBtn : deleteProjectBtn).focus();
  });
  confirmYesBtn.addEventListener('click', () => {
    const action = pendingConfirm;
    pendingConfirm = null;
    void guarded(async () => {
      if (action?.type === 'project') {
        await removeProject();
      } else if (action?.type === 'file') {
        await removeFile(action.path);
      }
      renderAll();
      (action?.type === 'file'
        ? tree.querySelector<HTMLElement>('[tabindex="0"]')
        : newBtn
      )?.focus();
    });
  });
  confirmRow.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      confirmNoBtn.click();
    }
  });

  openFileBtn.addEventListener('click', () => {
    if (selectedPath) {
      void openSelectedFile(selectedPath);
    }
  });
  rootBtn.addEventListener('click', () => {
    void guarded(async () => {
      await toggleRole('root');
      renderTree(selectedPath ?? undefined);
      rootBtn.focus();
    });
  });
  catalogBtn.addEventListener('click', () => {
    void guarded(async () => {
      await toggleRole('catalog');
      renderTree();
      catalogBtn.focus();
    });
  });

  const itemOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof Element ? target.closest<HTMLElement>('.explorer-item') : null;

  const activateRow = (path: string, row: ExplorerRow | undefined): void => {
    if (row?.type === 'folder') {
      if (collapsed.has(path)) {
        collapsed.delete(path);
      } else {
        collapsed.add(path);
      }
      selectedPath = path;
      renderTree(path);
      return;
    }
    selectedPath = path;
    renderTree(path);
    void openSelectedFile(path);
  };

  tree.addEventListener('click', (event) => {
    const item = itemOf(event.target);
    const path = item?.getAttribute('data-path');
    if (!item || !path) {
      return;
    }
    const row = visibleRows().find((r) => r.path === path);
    if (row?.type === 'folder') {
      activateRow(path, row);
    } else {
      selectedPath = path;
      renderTree(path);
    }
  });
  tree.addEventListener('dblclick', (event) => {
    const path = itemOf(event.target)?.getAttribute('data-path');
    if (path) {
      activateRow(
        path,
        visibleRows().find((r) => r.path === path),
      );
    }
  });
  tree.addEventListener('keydown', (event) => {
    const item = itemOf(event.target);
    const path = item?.getAttribute('data-path');
    if (!item || !path) {
      return;
    }
    const rows = visibleRows();
    const index = rows.findIndex((r) => r.path === path);
    const row = rows[index];
    if (!row) {
      return;
    }
    const focusRow = (next: ExplorerRow | undefined): void => {
      if (next) {
        selectedPath = next.path;
        renderTree(next.path);
      }
    };
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusRow(rows[index + 1]);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusRow(rows[index - 1]);
        break;
      case 'Home':
        event.preventDefault();
        focusRow(rows[0]);
        break;
      case 'End':
        event.preventDefault();
        focusRow(rows[rows.length - 1]);
        break;
      case 'ArrowRight':
        if (row.type === 'folder') {
          event.preventDefault();
          if (collapsed.has(path)) {
            collapsed.delete(path);
            selectedPath = path;
            renderTree(path);
          } else {
            focusRow(rows[index + 1]?.level === row.level + 1 ? rows[index + 1] : undefined);
          }
        }
        break;
      case 'ArrowLeft':
        event.preventDefault();
        if (row.type === 'folder' && !collapsed.has(path)) {
          collapsed.add(path);
          selectedPath = path;
          renderTree(path);
        } else {
          for (let i = index - 1; i >= 0; i--) {
            const candidate = rows[i];
            if (candidate && candidate.level < row.level) {
              focusRow(candidate);
              break;
            }
          }
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        activateRow(path, row);
        break;
      default:
        break;
    }
  });

  const applyExplorerLocale = (): void => {
    projectBtn.textContent = t('toolbar.project');
    explorerHeading.textContent = t('explorer.heading');
    projectLabel.textContent = t('explorer.projectLabel');
    newBtn.textContent = t('explorer.action.new');
    importFolderBtn.textContent = t('explorer.action.importFolder');
    importFilesBtn.textContent = t('explorer.action.importFiles');
    importZipBtn.textContent = t('explorer.action.importZip');
    exportZipBtn.textContent = t('explorer.action.exportZip');
    openFolderBtn.textContent = t('explorer.action.openFolder');
    reconnectBtn.textContent = t('explorer.action.reconnectFolder');
    profileLabel.textContent = t('explorer.profileLabel');
    addProfileBtn.textContent = t('explorer.action.addProfile');
    renderProfileSelect();
    deleteProjectBtn.textContent = t('explorer.action.deleteProject');
    nameLabel.textContent = t('explorer.nameLabel');
    createBtn.textContent = t('explorer.action.create');
    cancelNewBtn.textContent = t('explorer.action.cancel');
    confirmYesBtn.textContent = t('explorer.action.confirmDelete');
    confirmNoBtn.textContent = t('explorer.action.cancel');
    openFileBtn.textContent = t('explorer.action.open');
    removeFileBtn.textContent = t('explorer.action.removeFile');
    renderAll();
  };

  void listProfiles().then((list) => {
    profiles = list;
    renderProfileSelect();
    syncDisabled();
  });

  if (readStorage(STORAGE_EXPLORER_OPEN_KEY) === '1') {
    void openPane();
  }

  return {
    applyExplorerLocale,
    loadProjectContext,
    updateProjectManifest,
    refreshProject,
    openProjectFile,
  };
}
