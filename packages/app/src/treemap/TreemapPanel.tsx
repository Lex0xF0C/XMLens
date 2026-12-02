import { formatMessage, type LocaleCode, type MessageCatalog } from '@xmlens/core';
import {
  buildTreemapSvgDocument,
  LIGHT_TREEMAP_EXPORT_PALETTE,
  type TreemapExportPalette,
  type TreemapLayoutResult,
  type TreemapRect,
} from '@xmlens/viz';
import type { JSX, TargetedFocusEvent, TargetedKeyboardEvent } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { sanitizeDownloadFilename, triggerBlobDownload } from '../saveXml';
import type { ValidationMessageKey } from '../validationView';
import { getTreemapLayout, type TabTreemapState } from './treemapModel';
import type { TreemapStore } from './treemapStore';

export interface TreemapPanelProps {
  readonly store: TreemapStore;
  readonly catalogs: Readonly<Record<LocaleCode, MessageCatalog>>;
  readonly getDocumentFilename: () => string;
  readonly onSelectOffset: (offset: number) => void;
}

const DARK_TREEMAP_EXPORT_PALETTE: TreemapExportPalette = {
  background: '#0f172a',
  fills: ['#0f172a', '#1e293b', '#172033', '#263244', '#131c2e', '#202b3d'],
  stroke: '#64748b',
  groupStroke: '#94a3b8',
  text: '#f1f5f9',
};

const HIGH_CONTRAST_TREEMAP_EXPORT_PALETTE: TreemapExportPalette = {
  background: '#000000',
  fills: ['#000000', '#121212', '#0a0a0a', '#1a1a1a', '#050505', '#161616'],
  stroke: '#ffffff',
  groupStroke: '#ffff00',
  text: '#ffffff',
};

function getExportPaletteForActiveTheme(): TreemapExportPalette {
  const theme = document.documentElement.getAttribute('data-theme');
  if (theme === 'dark') {
    return DARK_TREEMAP_EXPORT_PALETTE;
  }
  if (theme === 'high-contrast') {
    return HIGH_CONTRAST_TREEMAP_EXPORT_PALETTE;
  }
  return LIGHT_TREEMAP_EXPORT_PALETTE;
}

function getExportFileStem(rawName: string): string {
  const clean = sanitizeDownloadFilename(rawName, 'untitled.xml');
  const dotIdx = clean.lastIndexOf('.');
  return dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
}

function getStatusMessage(
  state: TabTreemapState,
  t: (key: ValidationMessageKey, params?: Readonly<Record<string, string | number>>) => string,
): { readonly text: string; readonly isError: boolean } | null {
  switch (state.kind) {
    case 'empty':
      return { text: t('treemap.empty'), isError: false };
    case 'not-well-formed':
      return { text: t('treemap.notWellFormed'), isError: true };
    case 'too-large':
      return { text: t('treemap.tooLarge', { limitMb: state.limitMb }), isError: true };
    case 'timeout':
      return { text: t('treemap.timeout'), isError: true };
    case 'error':
      return {
        text: state.detail
          ? t('treemap.error', { detail: state.detail })
          : t('treemap.errorGeneric'),
        isError: true,
      };
    case 'ok':
      return null;
  }
}

function buildAncestorNodeIdSet(
  rects: readonly TreemapRect[],
  selectedNodeId: number | null,
): ReadonlySet<number> {
  if (selectedNodeId === null) {
    return new Set();
  }
  const byNodeId = new Map<number, TreemapRect>();
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    if (r) {
      byNodeId.set(r.nodeId, r);
    }
  }
  const selectedRect = byNodeId.get(selectedNodeId);
  if (!selectedRect || selectedRect.isTerminal) {
    return new Set();
  }
  // Any terminal tile whose ancestor chain reaches `selectedNodeId` belongs to this container.
  const matching = new Set<number>();
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    if (!r || !r.isTerminal) {
      continue;
    }
    let cursor: TreemapRect | undefined = r;
    const seen = new Set<number>();
    while (cursor && cursor.parentNodeId !== null && !seen.has(cursor.nodeId)) {
      seen.add(cursor.nodeId);
      if (cursor.parentNodeId === selectedNodeId) {
        matching.add(r.nodeId);
        break;
      }
      cursor = byNodeId.get(cursor.parentNodeId);
    }
  }
  return matching;
}

export interface TreemapSvgCanvasProps {
  readonly layout: TreemapLayoutResult;
  readonly canvasLabel: string;
  readonly focusTargetId: number | null;
  readonly selectedNodeId: number | null;
  readonly ancestorMatchedIds: ReadonlySet<number>;
  readonly svgRef?: { current: SVGSVGElement | null } | undefined;
  readonly formatTileLabel: (tile: TreemapRect) => string;
  readonly onFocusIn?: (() => void) | undefined;
  readonly onFocusOut?: ((event: TargetedFocusEvent<SVGSVGElement>) => void) | undefined;
  readonly onKeyDown?: ((event: TargetedKeyboardEvent<SVGSVGElement>) => void) | undefined;
  readonly onActivateNode?: ((nodeId: number) => void) | undefined;
}

/**
 * Pure (hook-free) SVG canvas renderer for treemap tiles and group frames.
 * Uses lowercase `tabindex` on SVG `<g>` elements because Preact sets SVG attributes
 * via `setAttribute()` verbatim without HTML property normalization, and SVG attributes
 * are case-sensitive.
 */
export function TreemapSvgCanvas({
  layout,
  canvasLabel,
  focusTargetId,
  selectedNodeId,
  ancestorMatchedIds,
  svgRef,
  formatTileLabel,
  onFocusIn,
  onFocusOut,
  onKeyDown,
  onActivateNode,
}: TreemapSvgCanvasProps): JSX.Element {
  return (
    <svg
      ref={svgRef ?? null}
      class="treemap-svg"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      role="group"
      aria-label={canvasLabel}
      onFocusIn={onFocusIn}
      onFocusOut={onFocusOut}
      onKeyDown={onKeyDown}
    >
      <defs>
        {layout.terminalRects.map((tile) => {
          const clipW = Math.max(0, tile.width - 4);
          const clipH = Math.max(0, tile.height - 4);
          if (tile.width < 56 || tile.height < 22 || clipW <= 0 || clipH <= 0) {
            return null;
          }
          return (
            <clipPath key={`clip-${tile.rectId}`} id={`treemap-clip-${tile.rectId}`}>
              <rect x={tile.x + 2} y={tile.y + 2} width={clipW} height={clipH} />
            </clipPath>
          );
        })}
      </defs>

      {layout.terminalRects.map((tile) => {
        const depthBucket = Math.max(0, tile.depth - 1) % 6;
        const isSelected = selectedNodeId === tile.nodeId;
        const isAncestorSelected = ancestorMatchedIds.has(tile.nodeId);
        const isFocused = focusTargetId === tile.nodeId;
        const showLabel = tile.width >= 56 && tile.height >= 22;
        const tileClasses = [
          'treemap-tile',
          `treemap-depth-${depthBucket}`,
          isSelected ? 'is-selected' : '',
          isAncestorSelected ? 'is-ancestor-selected' : '',
          isFocused ? 'is-focused' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return (
          <g
            key={tile.rectId}
            class={tileClasses}
            role="button"
            tabindex={isFocused ? 0 : -1}
            data-node-id={String(tile.nodeId)}
            data-start-offset={String(tile.startOffset)}
            aria-label={formatTileLabel(tile)}
            onClick={() => onActivateNode?.(tile.nodeId)}
          >
            <rect
              class="treemap-tile-rect"
              x={tile.x}
              y={tile.y}
              width={tile.width}
              height={tile.height}
            />
            {showLabel ? (
              <text
                class="treemap-tile-text"
                x={tile.x + 6}
                y={tile.y + 16}
                clip-path={`url(#treemap-clip-${tile.rectId})`}
              >
                {tile.qname}
              </text>
            ) : null}
          </g>
        );
      })}

      {layout.rects.map((rect) => {
        if (rect.isTerminal || rect.width < 6 || rect.height < 6) {
          return null;
        }
        const isGroupSelected = selectedNodeId === rect.nodeId;
        return (
          <rect
            key={`frame-${rect.rectId}`}
            class={`treemap-group-frame${isGroupSelected ? ' is-selected' : ''}`}
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.height}
          />
        );
      })}
    </svg>
  );
}

export function TreemapPanel({
  store,
  catalogs,
  getDocumentFilename,
  onSelectOffset,
}: TreemapPanelProps): JSX.Element {
  const locale = store.locale.value;
  const activeDocTabId = store.activeDocTabId.value;
  const entry = store.activeEntry.value;
  const state = entry.treemapState;
  const layout: TreemapLayoutResult | null = getTreemapLayout(state);

  const svgRef = useRef<SVGSVGElement>(null);
  const utf8Encoder = useMemo(() => new TextEncoder(), []);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setExportError(null);
  }, [activeDocTabId, state]);

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale === 'ja' ? 'ja-JP' : 'en-US'),
    [locale],
  );
  const percentFormatter = useMemo(
    () =>
      new Intl.NumberFormat(locale === 'ja' ? 'ja-JP' : 'en-US', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [locale],
  );

  const formatNum = (value: number): string => numberFormatter.format(value);
  const formatShareNum = (share: number): string => percentFormatter.format(share * 100);

  const t = (
    key: ValidationMessageKey,
    params?: Readonly<Record<string, string | number>>,
  ): string => formatMessage(catalogs[locale], catalogs.en, key, params);

  useEffect(() => {
    if (!store.treemapHasFocus.value || entry.focusedNodeId === null) {
      return;
    }
    const el = svgRef.current?.querySelector<SVGGElement>(
      `[data-node-id="${entry.focusedNodeId}"]`,
    );
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  }, [entry.focusedNodeId, store.treemapHasFocus.value]);

  const ancestorMatchedIds = useMemo(
    () => (layout ? buildAncestorNodeIdSet(layout.rects, entry.selectedNodeId) : new Set<number>()),
    [layout, entry.selectedNodeId],
  );

  if (entry.isLoading && layout === null) {
    return (
      <div class="treemap-status" role="status">
        {t('treemap.loading')}
      </div>
    );
  }

  const statusInfo = getStatusMessage(state, t);
  if (statusInfo !== null || state.kind !== 'ok' || layout === null) {
    const message = statusInfo?.text ?? t('treemap.empty');
    const isError = statusInfo?.isError ?? false;
    return (
      <div class={`treemap-status${isError ? ' is-invalid' : ''}`} role="status">
        {message}
      </div>
    );
  }

  const focusTargetId = entry.focusedNodeId ?? layout.terminalRects[0]?.nodeId ?? null;

  const handleActivateNode = (nodeId: number): void => {
    const offset = store.activateNode(nodeId);
    if (offset !== null) {
      store.setTreemapHasFocus(false);
      onSelectOffset(offset);
    }
  };

  const handleExportSvg = (): void => {
    setExportError(null);
    const stem = getExportFileStem(getDocumentFilename());
    const svgDoc = buildTreemapSvgDocument(layout, {
      title: t('treemap.canvasLabel'),
      palette: getExportPaletteForActiveTheme(),
    });
    triggerBlobDownload(
      utf8Encoder.encode(svgDoc),
      `${stem}-treemap.svg`,
      'image/svg+xml;charset=utf-8',
    );
  };

  const handleExportPng = (): void => {
    setExportError(null);
    const stem = getExportFileStem(getDocumentFilename());
    const svgDoc = buildTreemapSvgDocument(layout, {
      title: t('treemap.canvasLabel'),
      palette: getExportPaletteForActiveTheme(),
    });
    const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgDoc)}`;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(layout.width));
      canvas.height = Math.max(1, Math.round(layout.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setExportError(t('treemap.exportPngFailed'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) {
          setExportError(t('treemap.exportPngFailed'));
          return;
        }
        void blob.arrayBuffer().then((buf) => {
          triggerBlobDownload(new Uint8Array(buf), `${stem}-treemap.png`, 'image/png');
        });
      }, 'image/png');
    };
    img.onerror = () => {
      setExportError(t('treemap.exportPngFailed'));
    };
    img.src = dataUri;
  };

  const showBanner = layout.truncated || state.truncatedByOutline;
  const bannerText = state.truncatedByOutline
    ? t('treemap.truncatedAndOmitted', {
        omitted: formatNum(layout.omittedCount),
        shown: formatNum(layout.terminalRects.length),
        maxDepth: formatNum(layout.effectiveMaxDepth),
      })
    : t('treemap.omitted', {
        omitted: formatNum(layout.omittedCount),
        shown: formatNum(layout.terminalRects.length),
        maxDepth: formatNum(layout.effectiveMaxDepth),
      });

  return (
    <div class="treemap-container">
      <div class="treemap-toolbar" role="toolbar" aria-label={t('treemap.toolbarLabel')}>
        <button
          id="treemap-export-svg"
          type="button"
          class="tb-btn treemap-export-btn"
          onClick={handleExportSvg}
        >
          {t('treemap.exportSvg')}
        </button>
        <button
          id="treemap-export-png"
          type="button"
          class="tb-btn treemap-export-btn"
          onClick={handleExportPng}
        >
          {t('treemap.exportPng')}
        </button>
      </div>

      {exportError !== null ? (
        <div class="treemap-status is-invalid" role="status">
          {exportError}
        </div>
      ) : null}

      {showBanner ? (
        <div class="treemap-truncated-banner" role="status">
          {bannerText}
        </div>
      ) : null}

      <div class="treemap-canvas-wrap">
        <TreemapSvgCanvas
          layout={layout}
          canvasLabel={t('treemap.canvasLabel')}
          focusTargetId={focusTargetId}
          selectedNodeId={entry.selectedNodeId}
          ancestorMatchedIds={ancestorMatchedIds}
          svgRef={svgRef}
          formatTileLabel={(tile) =>
            t('treemap.tileLabel', {
              qname: tile.qname,
              depth: tile.depth,
              span: formatNum(tile.spanLength),
              share: formatShareNum(tile.share),
            })
          }
          onFocusIn={() => store.setTreemapHasFocus(true)}
          onFocusOut={(event) => {
            const nextFocused = event.relatedTarget;
            if (
              svgRef.current &&
              nextFocused instanceof Node &&
              svgRef.current.contains(nextFocused)
            ) {
              return;
            }
            store.setTreemapHasFocus(false);
          }}
          onKeyDown={(event) => {
            const res = store.handleCanvasKeyDown(event.key);
            if (!res.handled) {
              return;
            }
            event.preventDefault();
            if (res.activateOffset !== null) {
              store.setTreemapHasFocus(false);
              onSelectOffset(res.activateOffset);
            }
          }}
          onActivateNode={handleActivateNode}
        />
      </div>

      <div class="treemap-table-section">
        <div class="stats-table-wrap">
          <table id="treemap-regions-table" class="stats-table treemap-table">
            <caption class="stats-table-caption">{t('treemap.tableCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('treemap.col.qname')}</th>
                <th scope="col" class="stats-num">
                  {t('treemap.col.depth')}
                </th>
                <th scope="col" class="stats-num">
                  {t('treemap.col.span')}
                </th>
                <th scope="col" class="stats-num">
                  {t('treemap.col.share')}
                </th>
              </tr>
            </thead>
            <tbody>
              {layout.terminalRects.map((tile) => {
                const isSelected =
                  entry.selectedNodeId === tile.nodeId || ancestorMatchedIds.has(tile.nodeId);
                return (
                  <tr
                    key={`row-${tile.rectId}`}
                    class={`treemap-table-row${isSelected ? ' is-selected' : ''}`}
                    data-node-id={String(tile.nodeId)}
                    data-start-offset={String(tile.startOffset)}
                  >
                    <td class="stats-code-cell">
                      <button
                        type="button"
                        class="stats-hotspot-btn treemap-table-btn"
                        data-node-id={String(tile.nodeId)}
                        data-start-offset={String(tile.startOffset)}
                        aria-label={t('treemap.jumpLabel', {
                          qname: tile.qname,
                          depth: tile.depth,
                          span: formatNum(tile.spanLength),
                        })}
                        onClick={() => handleActivateNode(tile.nodeId)}
                      >
                        {tile.qname}
                      </button>
                    </td>
                    <td class="stats-num">{formatNum(tile.depth)}</td>
                    <td class="stats-num">{formatNum(tile.spanLength)}</td>
                    <td class="stats-num">{`${formatShareNum(tile.share)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
