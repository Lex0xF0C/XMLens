import { createEl } from './dom';

/** Extra Save dialog controls for saving into the current Project (text set by `saveProject.ts`). */
export function buildSaveProjectDom() {
  const destField = createEl('div', { className: 'save-field' });
  const destLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'save-destination-select' },
  });
  const destSelect = createEl('select', {
    className: 'save-input',
    attrs: { id: 'save-destination-select' },
  });
  const downloadOption = createEl('option', { attrs: { value: 'download' } });
  const projectOption = createEl('option', { attrs: { value: 'project' } });
  destSelect.append(downloadOption, projectOption);
  destField.append(destLabel, destSelect);
  destField.hidden = true;

  const overwriteRow = createEl('div', { className: 'save-checkbox-row' });
  const overwriteCheckbox = createEl('input', {
    attrs: { id: 'save-overwrite-checkbox', type: 'checkbox' },
  });
  const overwriteLabel = createEl('label', { attrs: { for: 'save-overwrite-checkbox' } });
  overwriteRow.append(overwriteCheckbox, overwriteLabel);
  overwriteRow.hidden = true;

  return {
    destField,
    destLabel,
    destSelect,
    downloadOption,
    projectOption,
    overwriteRow,
    overwriteCheckbox,
    overwriteLabel,
  };
}

export type SaveProjectDom = ReturnType<typeof buildSaveProjectDom>;
