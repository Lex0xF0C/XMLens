import {
  formatMessage,
  type LocaleCode,
  type MessageCatalog,
  type OutlineNode,
} from '@xmlens/core';
import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { ValidationMessageKey } from '../validationView';
import type { OutlineStore } from './outlineStore';
import {
  getOutlineNodesList,
  type OutlineTreeNodeMeta,
  type TabOutlineState,
} from './outlineTreeModel';

export interface OutlinePanelProps {
  readonly store: OutlineStore;
  readonly catalogs: Readonly<Record<LocaleCode, MessageCatalog>>;
  readonly onSelectOffset: (offset: number) => void;
}

function getStatusMessage(
  state: TabOutlineState,
  t: (key: ValidationMessageKey, params?: Readonly<Record<string, string | number>>) => string,
): { readonly text: string; readonly isError: boolean } | null {
  switch (state.kind) {
    case 'empty':
      return { text: t('outline.empty'), isError: false };
    case 'not-well-formed':
      return { text: t('outline.notWellFormed'), isError: true };
    case 'too-large':
      return { text: t('outline.tooLarge', { limitMb: state.limitMb }), isError: true };
    case 'timeout':
      return { text: t('outline.timeout'), isError: true };
    case 'error':
      return {
        text: state.detail
          ? t('outline.error', { detail: state.detail })
          : t('outline.errorGeneric'),
        isError: true,
      };
    case 'ok':
    case 'truncated':
      return null;
  }
}

export function OutlinePanel({ store, catalogs, onSelectOffset }: OutlinePanelProps): JSX.Element {
  const locale = store.locale.value;
  const activeSideTab = store.activeSideTab.value;
  const entry = store.activeEntry.value;
  const metaList = store.activeTreeMeta.value;
  const state = entry.outlineState;
  const nodes = getOutlineNodesList(state);
  const treeRef = useRef<HTMLUListElement | null>(null);

  const t = (
    key: ValidationMessageKey,
    params?: Readonly<Record<string, string | number>>,
  ): string => formatMessage(catalogs[locale], catalogs.en, key, params);

  useEffect(() => {
    const treeEl = treeRef.current;
    if (!treeEl) {
      store.setTreeHasFocus(false);
      return;
    }

    const handleFocusIn = (): void => {
      store.setTreeHasFocus(true);
    };

    const handleFocusOut = (event: FocusEvent): void => {
      const related = event.relatedTarget;
      if (related instanceof Node && treeEl.contains(related)) {
        return;
      }
      store.setTreeHasFocus(false);
    };

    treeEl.addEventListener('focusin', handleFocusIn);
    treeEl.addEventListener('focusout', handleFocusOut);

    return () => {
      treeEl.removeEventListener('focusin', handleFocusIn);
      treeEl.removeEventListener('focusout', handleFocusOut);
      store.setTreeHasFocus(false);
    };
  }, [store, state.kind]);

  useEffect(() => {
    if (activeSideTab !== 'outline' || !treeRef.current) {
      return;
    }
    if (store.treeHasFocus.value && entry.focusedNodeId !== null) {
      const el = treeRef.current.querySelector<HTMLElement>(
        `[data-node-id="${entry.focusedNodeId}"]`,
      );
      if (el) {
        if (document.activeElement !== el) {
          el.focus();
        }
        el.scrollIntoView({ block: 'nearest' });
      }
      return;
    }

    if (!store.treeHasFocus.value && entry.selectedNodeId !== null) {
      const selectedEl = treeRef.current.querySelector<HTMLElement>(
        `[data-node-id="${entry.selectedNodeId}"]`,
      );
      selectedEl?.scrollIntoView({ block: 'nearest' });
    }
  }, [
    activeSideTab,
    entry.expandedIds,
    entry.focusedNodeId,
    entry.selectedNodeId,
    nodes.length,
    store,
  ]);

  if (entry.isLoading && nodes.length === 0) {
    return (
      <div class="outline-status" role="status">
        {t('outline.loading')}
      </div>
    );
  }

  const statusInfo = getStatusMessage(state, t);
  if (statusInfo !== null) {
    return (
      <div class={`outline-status${statusInfo.isError ? ' is-invalid' : ''}`} role="status">
        {statusInfo.text}
      </div>
    );
  }

  const rovingTargetId = entry.focusedNodeId ?? entry.selectedNodeId ?? nodes[0]?.id ?? null;

  const handleItemKeyDown = (event: KeyboardEvent): void => {
    const result = store.handleTreeKeyDown(event.key);
    if (!result.handled) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (result.activateOffset !== null) {
      onSelectOffset(result.activateOffset);
    }
  };

  const handleItemClick = (event: MouseEvent, nodeId: number): void => {
    event.stopPropagation();
    const target = event.target;
    if (target instanceof Element && target.closest('[data-outline-toggle]') !== null) {
      store.toggleNodeExpanded(nodeId);
      if (event.currentTarget instanceof HTMLElement) {
        event.currentTarget.focus();
      }
      return;
    }
    const offset = store.activateNode(nodeId);
    if (offset !== null) {
      onSelectOffset(offset);
    }
  };

  const renderTreeNode = (nodeId: number): JSX.Element | null => {
    const node: OutlineNode | undefined = nodes[nodeId];
    const meta: OutlineTreeNodeMeta | undefined = metaList[nodeId];
    if (!node || !meta) {
      return null;
    }
    const hasChildren = meta.childIds.length > 0;
    const isExpanded = hasChildren && entry.expandedIds.has(node.id);
    const isSelected = entry.selectedNodeId === node.id;
    const isFocused = rovingTargetId === node.id;
    const labelId = `outline-label-${node.id}`;

    return (
      <li
        key={node.id}
        id={`outline-node-${node.id}`}
        class="outline-item"
        role="treeitem"
        data-node-id={String(node.id)}
        data-start-offset={String(node.startOffset)}
        aria-labelledby={labelId}
        aria-level={node.depth}
        aria-setsize={meta.setSize}
        aria-posinset={meta.posInSet}
        aria-selected={isSelected ? 'true' : 'false'}
        tabIndex={isFocused ? 0 : -1}
        {...(hasChildren ? { 'aria-expanded': isExpanded ? 'true' : 'false' } : {})}
        onKeyDown={handleItemKeyDown}
        onClick={(event) => handleItemClick(event, node.id)}
      >
        <div
          class={`outline-row${isSelected ? ' is-selected' : ''}`}
          {...(node.namespaceURI ? { title: node.namespaceURI } : {})}
        >
          <span
            class={`outline-toggle${
              hasChildren ? (isExpanded ? ' is-expanded' : ' is-collapsed') : ' is-leaf'
            }`}
            aria-hidden="true"
            {...(hasChildren ? { 'data-outline-toggle': String(node.id) } : {})}
          >
            {hasChildren ? <span class="outline-caret" /> : null}
          </span>
          <span id={labelId} class="outline-qname">
            {node.qname}
          </span>
        </div>
        {hasChildren && isExpanded ? (
          <ul class="outline-group" role="group">
            {meta.childIds.map((childId) => renderTreeNode(childId))}
          </ul>
        ) : null}
      </li>
    );
  };

  const rootIds = nodes.filter((node) => node.parentId === null).map((node) => node.id);

  return (
    <div class="outline-container">
      {state.kind === 'truncated' ? (
        <div class="outline-truncated-banner" role="status">
          {t('outline.truncated', { shown: nodes.length })}
        </div>
      ) : null}
      <ul ref={treeRef} class="outline-tree" role="tree" aria-label={t('outline.treeLabel')}>
        {rootIds.map((rootId) => renderTreeNode(rootId))}
      </ul>
    </div>
  );
}
