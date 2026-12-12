import { createEl } from './dom';

/** DOM of the diagram dialog (XSD structure diagram and Project dependency graph). */
export function buildDiagramDom() {
  const openBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diagram-button', type: 'button' },
  });
  const dialog = createEl('dialog', {
    className: 'about-dialog diagram-dialog',
    attrs: {
      'aria-labelledby': 'diagram-dialog-title',
      'aria-describedby': 'diagram-dialog-intro',
    },
  });
  const header = createEl('div', { className: 'about-header' });
  const title = createEl('h2', { className: 'about-title', attrs: { id: 'diagram-dialog-title' } });
  header.appendChild(title);

  const body = createEl('div', { className: 'about-body' });
  const intro = createEl('p', { attrs: { id: 'diagram-dialog-intro' } });

  const modeField = createEl('div', { className: 'save-field' });
  const modeLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diagram-mode-select' },
  });
  const modeSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diagram-mode-select' },
  });
  const modeSchemaOption = createEl('option', { attrs: { value: 'schema' } });
  const modeDependencyOption = createEl('option', { attrs: { value: 'dependency' } });
  const modeReferenceOption = createEl('option', { attrs: { value: 'references' } });
  modeSelect.append(modeSchemaOption, modeDependencyOption, modeReferenceOption);
  modeField.append(modeLabel, modeSelect);

  const rootField = createEl('div', { className: 'save-field' });
  const rootLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diagram-root-select' },
  });
  const rootSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diagram-root-select' },
  });
  const attrsInput = createEl('input', {
    attrs: { id: 'diagram-collapse-attrs', type: 'checkbox' },
  });
  const attrsLabel = createEl('label', { attrs: { for: 'diagram-collapse-attrs' } });
  rootField.append(rootLabel, rootSelect, attrsInput, attrsLabel);

  const fileField = createEl('div', { className: 'save-field' });
  fileField.hidden = true;
  const fileLabel = createEl('label', {
    className: 'save-field-label',
    attrs: { for: 'diagram-file-select' },
  });
  const fileSelect = createEl('select', {
    className: 'tb-select',
    attrs: { id: 'diagram-file-select' },
  });
  fileField.append(fileLabel, fileSelect);

  const statusLine = createEl('p', {
    className: 'save-notice',
    attrs: { id: 'diagram-dialog-status', role: 'status', 'aria-live': 'polite' },
  });
  statusLine.hidden = true;

  const figure = createEl('div', {
    className: 'diagram-figure',
    attrs: { id: 'diagram-figure', tabindex: '0', role: 'group' },
  });
  const textDetails = createEl('details', { className: 'diagram-text-details' });
  textDetails.open = true;
  const textSummary = createEl('summary');
  const textBody = createEl('div', { attrs: { id: 'diagram-text-body' } });
  textDetails.append(textSummary, textBody);

  body.append(intro, modeField, rootField, fileField, statusLine, figure, textDetails);

  const footer = createEl('div', { className: 'about-footer save-footer' });
  const saveSvgBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diagram-save-svg', type: 'button' },
  });
  const closeBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diagram-close', type: 'button' },
  });
  const savePngBtn = createEl('button', {
    className: 'tb-btn',
    attrs: { id: 'diagram-save-png', type: 'button' },
  });
  footer.append(saveSvgBtn, savePngBtn, closeBtn);
  dialog.append(header, body, footer);

  return {
    openBtn,
    dialog,
    title,
    intro,
    modeLabel,
    modeSelect,
    modeSchemaOption,
    modeDependencyOption,
    modeReferenceOption,
    rootField,
    rootLabel,
    rootSelect,
    attrsInput,
    attrsLabel,
    fileField,
    fileLabel,
    fileSelect,
    statusLine,
    figure,
    textSummary,
    textBody,
    saveSvgBtn,
    savePngBtn,
    closeBtn,
  };
}

export type DiagramDom = ReturnType<typeof buildDiagramDom>;
