/** XSD validation dialog wiring: file selection, root schema choice, and the validate action. */
import { isSchemaPath, normalizeSelection } from '../xsd/xsdBundle';
import type { AppContext } from './context';
import { XSD_MAX_FILE_BYTES } from './xsdValidation';

export function bindXsdDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const x = ctx.dom.xsd;
  const { diagSideTabBtn } = ctx.dom;

  const renderFiles = (): void => {
    x.fileList.replaceChildren();
    const paths = [...state.xsdFiles.keys()].sort();
    for (const path of paths) {
      const li = document.createElement('li');
      li.textContent = path;
      x.fileList.appendChild(li);
    }
    const schemas = paths.filter(isSchemaPath);
    x.rootSelect.replaceChildren();
    for (const path of schemas) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = path;
      x.rootSelect.appendChild(opt);
    }
    if (state.xsdRootPath === null || !state.xsdFiles.has(state.xsdRootPath)) {
      state.xsdRootPath = schemas[0] ?? null;
    }
    if (state.xsdRootPath !== null) {
      x.rootSelect.value = state.xsdRootPath;
    }
    x.rootSelect.disabled = schemas.length === 0;
    actions.applyXsdLocale();
  };

  const addFromInput = async (input: HTMLInputElement): Promise<void> => {
    const picked = [...(input.files ?? [])];
    input.value = '';
    let skipped = 0;
    const selected = [];
    for (const file of picked) {
      if (file.size > XSD_MAX_FILE_BYTES) {
        skipped += 1;
        continue;
      }
      const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      selected.push({
        path: rel !== undefined && rel !== '' ? rel : file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    }
    for (const [path, bytes] of normalizeSelection(selected)) {
      state.xsdFiles.set(path, bytes);
    }
    renderFiles();
    x.statusLine.hidden = skipped === 0;
    x.statusLine.textContent = skipped === 0 ? '' : t('xsd.dialog.skipped', { count: skipped });
  };

  x.openBtn.addEventListener('click', () => {
    renderFiles();
    if (!x.dialog.open) {
      x.dialog.showModal();
    }
  });
  x.addFilesBtn.addEventListener('click', () => x.filesInput.click());
  x.addFolderBtn.addEventListener('click', () => x.folderInput.click());
  x.filesInput.addEventListener('change', () => void addFromInput(x.filesInput));
  x.folderInput.addEventListener('change', () => void addFromInput(x.folderInput));
  x.clearBtn.addEventListener('click', () => {
    state.xsdFiles.clear();
    state.xsdRootPath = null;
    renderFiles();
  });
  x.rootSelect.addEventListener('change', () => {
    state.xsdRootPath = x.rootSelect.value === '' ? null : x.rootSelect.value;
  });
  x.closeBtn.addEventListener('click', () => x.dialog.close());
  x.dialog.addEventListener('close', () => x.openBtn.focus());

  x.validateBtn.addEventListener('click', () => {
    void actions.runXsdValidation().then((ran) => {
      if (ran) {
        x.dialog.close();
        if (!diagSideTabBtn.classList.contains('is-active')) {
          diagSideTabBtn.click();
        }
      }
    });
  });
}
