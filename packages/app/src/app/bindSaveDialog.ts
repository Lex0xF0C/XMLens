/** Save As dialog. */
import { formatCodeUnitHex, inspectXmlDeclarationForSave } from '@xmlens/core';
import {
  getDefaultSavePreferences,
  isLineEnding,
  isSaveEncoding,
  prepareXmlSaveBytes,
  sanitizeDownloadFilename,
  triggerBlobDownload,
} from '../saveXml';
import { renameTabFilename } from '../tabsModel';
import type { AppContext } from './context';

export function bindSaveDialog(ctx: AppContext): void {
  const { state, t, actions } = ctx;
  const {
    saveBtn,
    saveDialog,
    saveForm,
    saveLegacyNotice,
    saveFilenameInput,
    saveEncodingSelect,
    saveBomCheckbox,
    saveBomHint,
    saveEolSelect,
    saveDeclBox,
    saveDeclCheckbox,
    saveErrorBox,
    saveCancelBtn,
  } = ctx.dom;

  let utf8BomChoice = false;

  const syncSaveBomControl = (): void => {
    const selectedEnc = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    if (selectedEnc === 'UTF-8') {
      saveBomCheckbox.disabled = false;
      saveBomCheckbox.checked = utf8BomChoice;
      saveBomHint.hidden = true;
    } else {
      saveBomCheckbox.disabled = true;
      saveBomCheckbox.checked = true;
      saveBomHint.hidden = false;
    }
  };

  const syncSaveDeclarationPrompt = (): void => {
    const selectedEnc = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    const currentText = state.editor?.getText() ?? '';
    const declCheck = inspectXmlDeclarationForSave(currentText, selectedEnc);
    state.activeSaveSelectedEncoding = selectedEnc;
    state.activeSaveDeclCheck = declCheck;
    if (declCheck.needsUpdate) {
      saveDeclBox.hidden = false;
      saveDeclCheckbox.checked = true;
      actions.updateSaveDeclarationLocaleText();
    } else {
      saveDeclBox.hidden = true;
      saveDeclCheckbox.checked = false;
    }
  };

  saveBomCheckbox.addEventListener('change', () => {
    if (saveEncodingSelect.value === 'UTF-8') {
      utf8BomChoice = saveBomCheckbox.checked;
    }
  });

  saveEncodingSelect.addEventListener('change', () => {
    syncSaveBomControl();
    syncSaveDeclarationPrompt();
  });

  saveBtn.addEventListener('click', () => {
    actions.saveActiveEditorSnapshot();
    const activeTab = actions.getCurrentTab();
    const prefs = getDefaultSavePreferences(
      activeTab.loadedEncodingInfo,
      activeTab.loadedLineEnding,
    );
    saveFilenameInput.value = sanitizeDownloadFilename(activeTab.filename);
    saveEncodingSelect.value = prefs.encoding;
    utf8BomChoice = prefs.encoding === 'UTF-8' ? prefs.includeBom : false;
    saveEolSelect.value = prefs.lineEnding;

    state.activeSaveLegacyEncoding = prefs.legacySourceEncoding;
    if (state.activeSaveLegacyEncoding !== undefined) {
      saveLegacyNotice.hidden = false;
      saveLegacyNotice.textContent = t('save.legacyNotice', {
        encoding: state.activeSaveLegacyEncoding,
      });
    } else {
      saveLegacyNotice.hidden = true;
      saveLegacyNotice.textContent = '';
    }

    state.activeSaveLoneSurrogate = null;
    saveErrorBox.hidden = true;
    saveErrorBox.textContent = '';
    syncSaveBomControl();
    syncSaveDeclarationPrompt();
    actions.prepareSaveProjectField();

    if (!saveDialog.open) {
      saveDialog.showModal();
      saveFilenameInput.focus();
      saveFilenameInput.select();
    }
  });

  saveCancelBtn.addEventListener('click', () => {
    saveDialog.close();
  });

  saveDialog.addEventListener('close', () => {
    state.activeSaveLegacyEncoding = undefined;
    state.activeSaveDeclCheck = null;
    state.activeSaveLoneSurrogate = null;
    saveBtn.focus();
  });

  saveForm.addEventListener('submit', (event) => {
    event.preventDefault();
    state.activeSaveLoneSurrogate = null;
    saveErrorBox.hidden = true;
    saveErrorBox.textContent = '';

    const activeTab = actions.getCurrentTab();
    const currentText = state.editor?.getText() ?? '';
    const chosenEncoding = isSaveEncoding(saveEncodingSelect.value)
      ? saveEncodingSelect.value
      : 'UTF-8';
    const chosenEol = isLineEnding(saveEolSelect.value) ? saveEolSelect.value : 'LF';
    const includeBom = chosenEncoding === 'UTF-8' ? saveBomCheckbox.checked : true;
    const updateDeclaration = !saveDeclBox.hidden && saveDeclCheckbox.checked;
    const filename = sanitizeDownloadFilename(saveFilenameInput.value);

    const prepared = prepareXmlSaveBytes(currentText, {
      encoding: chosenEncoding,
      includeBom,
      lineEnding: chosenEol,
      updateDeclaration,
    });

    if (!prepared.ok) {
      state.activeSaveLoneSurrogate = prepared.loneSurrogate;
      saveErrorBox.hidden = false;
      saveErrorBox.textContent = t('save.loneSurrogateError', {
        codeUnit: formatCodeUnitHex(prepared.loneSurrogate.codeUnit),
        line: prepared.loneSurrogate.line,
        column: prepared.loneSurrogate.column,
        offset: prepared.loneSurrogate.offset,
      });
      return;
    }

    if (ctx.dom.saveProject.destSelect.value === 'project') {
      void actions.saveToProject(prepared.bytes, saveFilenameInput.value).then((saved) => {
        if (saved) {
          saveDialog.close();
        }
      });
      return;
    }

    triggerBlobDownload(prepared.bytes, filename);
    state.tabsManager = renameTabFilename(state.tabsManager, activeTab.id, filename);
    actions.renderTabBar();
    saveDialog.close();
  });
}
