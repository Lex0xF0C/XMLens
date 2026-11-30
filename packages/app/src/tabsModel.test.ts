import { describe, expect, it } from 'vitest';
import {
  activateTab,
  closeTab,
  createInitialTabsManager,
  createNewTab,
  findTabById,
  formatTabDisplayLabel,
  getActiveTab,
  getAdjacentTabId,
  openTabForFile,
  renameTabFilename,
  shouldConfirmTabClose,
  updateTab,
} from './tabsModel';
import { transitionDocumentEditState } from './validationView';

describe('tabsModel (DOM-free)', () => {
  it('assigns monotonic stable untitled:N URIs distinct from filenames and preserves URI on rename', () => {
    let manager = createInitialTabsManager<string>();
    const tab1 = getActiveTab(manager);
    expect(tab1.uri).toBe('untitled:1');
    expect(tab1.filename).toBeNull();
    expect(formatTabDisplayLabel(tab1)).toBe('untitled:1');

    // Reusing initial untouched empty tab keeps untitled:1 URI while storing filename.
    const opened1 = openTabForFile(manager, 'first.xml', { activeTabTextEmpty: true });
    manager = opened1.manager;
    expect(opened1.targetTabId).toBe(tab1.id);
    expect(findTabById(manager, tab1.id)?.uri).toBe('untitled:1');
    expect(findTabById(manager, tab1.id)?.filename).toBe('first.xml');
    expect(formatTabDisplayLabel(getActiveTab(manager))).toBe('first.xml');

    // Opening a second file allocates a new tab with untitled:2 URI.
    const opened2 = openTabForFile(manager, 'second.xml', { activeTabTextEmpty: false });
    manager = opened2.manager;
    expect(manager.tabs).toHaveLength(2);
    expect(getActiveTab(manager).id).toBe(opened2.targetTabId);
    expect(getActiveTab(manager).uri).toBe('untitled:2');
    expect(getActiveTab(manager).filename).toBe('second.xml');

    // Renaming updates filename only; URI stays untitled:2 forever.
    manager = renameTabFilename(manager, opened2.targetTabId, 'renamed-second.xml');
    expect(getActiveTab(manager).filename).toBe('renamed-second.xml');
    expect(getActiveTab(manager).uri).toBe('untitled:2');

    // Opening a third blank tab gets untitled:3.
    const created3 = createNewTab(manager);
    manager = created3.manager;
    expect(created3.tab.uri).toBe('untitled:3');
    expect(manager.activeTabId).toBe(created3.tab.id);
  });

  it('tracks per-tab editor state snapshots, dirty confirmation, adjacent activation, and last-tab replacement', () => {
    let manager = createInitialTabsManager<string>();
    const tab1Id = manager.activeTabId;
    manager = updateTab(manager, tab1Id, (t) => ({
      ...t,
      editorState: 'STATE_1',
      documentEditState: transitionDocumentEditState(t.documentEditState, { type: 'user-edited' }),
    }));
    expect(shouldConfirmTabClose(getActiveTab(manager))).toBe(true);
    expect(formatTabDisplayLabel(getActiveTab(manager))).toBe('untitled:1 *');

    const created2 = createNewTab(manager);
    manager = created2.manager;
    expect(shouldConfirmTabClose(getActiveTab(manager))).toBe(false);

    const created3 = createNewTab(manager);
    manager = created3.manager;

    // Arrow-key wrap navigation
    expect(getAdjacentTabId(manager, tab1Id, 'prev')).toBe(created3.tab.id);
    expect(getAdjacentTabId(manager, created3.tab.id, 'next')).toBe(tab1Id);
    expect(getAdjacentTabId(manager, created2.tab.id, 'first')).toBe(tab1Id);
    expect(getAdjacentTabId(manager, tab1Id, 'last')).toBe(created3.tab.id);

    // Switch back to tab1, then close tab2 -> tab1 stays active with STATE_1 intact
    manager = activateTab(manager, tab1Id);
    expect(getActiveTab(manager).editorState).toBe('STATE_1');
    manager = closeTab(manager, created2.tab.id);
    expect(manager.activeTabId).toBe(tab1Id);
    expect(manager.tabs.map((t) => t.uri)).toEqual(['untitled:1', 'untitled:3']);

    // Closing the active tab activates neighbor
    manager = closeTab(manager, tab1Id);
    expect(manager.activeTabId).toBe(created3.tab.id);

    // Closing the sole remaining tab allocates fresh untitled:4 without reusing old URIs
    manager = closeTab(manager, created3.tab.id);
    expect(manager.tabs).toHaveLength(1);
    expect(getActiveTab(manager).uri).toBe('untitled:4');
    expect(getActiveTab(manager).filename).toBeNull();
  });
});
