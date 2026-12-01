import { formatMessage, type LocaleCode, type MessageCatalog } from '@xmlens/core';
import type { JSX } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ValidationMessageKey } from '../validationView';
import {
  getStatsData,
  sliceStatsRows,
  STATS_TABLE_DEFAULT_LIMIT,
  type TabStatsState,
} from './statsModel';
import type { StatsStore } from './statsStore';

export interface StatsPanelProps {
  readonly store: StatsStore;
  readonly catalogs: Readonly<Record<LocaleCode, MessageCatalog>>;
  readonly onSelectOffset: (offset: number) => void;
}

type StatsTableKey = 'elementFreq' | 'attributeFreq' | 'depthHistogram' | 'namespaces' | 'hotspots';

function getStatusMessage(
  state: TabStatsState,
  t: (key: ValidationMessageKey, params?: Readonly<Record<string, string | number>>) => string,
): { readonly text: string; readonly isError: boolean } | null {
  switch (state.kind) {
    case 'empty':
      return { text: t('stats.empty'), isError: false };
    case 'not-well-formed':
      return { text: t('stats.notWellFormed'), isError: true };
    case 'too-large':
      return { text: t('stats.tooLarge', { limitMb: state.limitMb }), isError: true };
    case 'timeout':
      return { text: t('stats.timeout'), isError: true };
    case 'error':
      return {
        text: state.detail ? t('stats.error', { detail: state.detail }) : t('stats.errorGeneric'),
        isError: true,
      };
    case 'ok':
    case 'truncated':
      return null;
  }
}

export function StatsPanel({ store, catalogs, onSelectOffset }: StatsPanelProps): JSX.Element {
  const locale = store.locale.value;
  const activeDocTabId = store.activeDocTabId.value;
  const entry = store.activeEntry.value;
  const state = entry.statsState;
  const data = getStatsData(state);

  const [expandedTables, setExpandedTables] = useState<
    Readonly<Partial<Record<StatsTableKey, boolean>>>
  >({});

  useEffect(() => {
    setExpandedTables({});
  }, [activeDocTabId]);

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(locale === 'ja' ? 'ja-JP' : 'en-US'),
    [locale],
  );

  const formatNum = (value: number): string => numberFormatter.format(value);

  const t = (
    key: ValidationMessageKey,
    params?: Readonly<Record<string, string | number>>,
  ): string => formatMessage(catalogs[locale], catalogs.en, key, params);

  const toggleTable = (tableKey: StatsTableKey): void => {
    setExpandedTables((prev) => ({
      ...prev,
      [tableKey]: !prev[tableKey],
    }));
  };

  if (entry.isLoading && data === null) {
    return (
      <div class="stats-status" role="status">
        {t('stats.loading')}
      </div>
    );
  }

  const statusInfo = getStatusMessage(state, t);
  if (statusInfo !== null || data === null) {
    const message = statusInfo?.text ?? t('stats.empty');
    const isError = statusInfo?.isError ?? false;
    return (
      <div class={`stats-status${isError ? ' is-invalid' : ''}`} role="status">
        {message}
      </div>
    );
  }

  const elementFreqSlice = sliceStatsRows(
    data.elementFrequency,
    Boolean(expandedTables.elementFreq),
    STATS_TABLE_DEFAULT_LIMIT,
  );
  const attributeFreqSlice = sliceStatsRows(
    data.attributeFrequency,
    Boolean(expandedTables.attributeFreq),
    STATS_TABLE_DEFAULT_LIMIT,
  );
  const depthSlice = sliceStatsRows(
    data.depthHistogram,
    Boolean(expandedTables.depthHistogram),
    STATS_TABLE_DEFAULT_LIMIT,
  );
  const namespaceSlice = sliceStatsRows(
    data.namespaces,
    Boolean(expandedTables.namespaces),
    STATS_TABLE_DEFAULT_LIMIT,
  );
  const hotspotSlice = sliceStatsRows(
    data.sizeHotspots,
    Boolean(expandedTables.hotspots),
    STATS_TABLE_DEFAULT_LIMIT,
  );

  const renderToggle = (
    tableKey: StatsTableKey,
    tableId: string,
    canToggle: boolean,
    totalCount: number,
  ): JSX.Element | null => {
    if (!canToggle) {
      return null;
    }
    const isExpanded = Boolean(expandedTables[tableKey]);
    return (
      <button
        type="button"
        class="tb-btn stats-toggle-btn"
        aria-expanded={isExpanded ? 'true' : 'false'}
        aria-controls={tableId}
        onClick={() => toggleTable(tableKey)}
      >
        {isExpanded
          ? t('stats.showTop', { limit: STATS_TABLE_DEFAULT_LIMIT })
          : t('stats.showAll', { count: formatNum(totalCount) })}
      </button>
    );
  };

  return (
    <div class="stats-container">
      {state.kind === 'truncated' ? (
        <div class="stats-truncated-banner" role="status">
          {t('stats.truncated', { shown: formatNum(data.elementCount) })}
        </div>
      ) : null}

      <section class="stats-summary-section" aria-labelledby="stats-summary-heading">
        <h3 id="stats-summary-heading" class="stats-section-heading">
          {t('stats.summaryHeading')}
        </h3>
        <dl class="stats-summary-grid">
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.elements')}</dt>
            <dd class="stats-summary-val">{formatNum(data.elementCount)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.attributes')}</dt>
            <dd class="stats-summary-val">{formatNum(data.attributeCount)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.maxDepth')}</dt>
            <dd class="stats-summary-val">{formatNum(data.maxDepth)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.textNodes')}</dt>
            <dd class="stats-summary-val">{formatNum(data.nodeCounts.text)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.nonWhitespaceText')}</dt>
            <dd class="stats-summary-val">{formatNum(data.nodeCounts.nonWhitespaceText)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.cdata')}</dt>
            <dd class="stats-summary-val">{formatNum(data.nodeCounts.cdata)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.comments')}</dt>
            <dd class="stats-summary-val">{formatNum(data.nodeCounts.comment)}</dd>
          </div>
          <div class="stats-summary-item">
            <dt class="stats-summary-term">{t('stats.summary.processingInstructions')}</dt>
            <dd class="stats-summary-val">{formatNum(data.nodeCounts.processingInstruction)}</dd>
          </div>
        </dl>
      </section>

      <div class="stats-table-section">
        <div class="stats-table-wrap">
          <table id="stats-table-element-freq" class="stats-table">
            <caption class="stats-table-caption">{t('stats.tables.elementFreq.caption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('stats.col.qname')}</th>
                <th scope="col">{t('stats.col.namespace')}</th>
                <th scope="col" class="stats-num">
                  {t('stats.col.count')}
                </th>
              </tr>
            </thead>
            <tbody>
              {elementFreqSlice.visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={3} class="stats-empty-cell">
                    {t('stats.noRows')}
                  </td>
                </tr>
              ) : (
                elementFreqSlice.visibleRows.map((row) => (
                  <tr key={`${row.namespaceURI}\0${row.qname}`}>
                    <td class="stats-code-cell">{row.qname}</td>
                    <td class="stats-uri-cell">{row.namespaceURI || t('stats.noNamespace')}</td>
                    <td class="stats-num">{formatNum(row.count)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderToggle(
          'elementFreq',
          'stats-table-element-freq',
          elementFreqSlice.canToggle,
          elementFreqSlice.totalCount,
        )}
      </div>

      <div class="stats-table-section">
        <div class="stats-table-wrap">
          <table id="stats-table-attribute-freq" class="stats-table">
            <caption class="stats-table-caption">{t('stats.tables.attributeFreq.caption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('stats.col.qname')}</th>
                <th scope="col">{t('stats.col.namespace')}</th>
                <th scope="col" class="stats-num">
                  {t('stats.col.count')}
                </th>
              </tr>
            </thead>
            <tbody>
              {attributeFreqSlice.visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={3} class="stats-empty-cell">
                    {t('stats.noRows')}
                  </td>
                </tr>
              ) : (
                attributeFreqSlice.visibleRows.map((row) => (
                  <tr key={`${row.namespaceURI}\0${row.qname}`}>
                    <td class="stats-code-cell">{row.qname}</td>
                    <td class="stats-uri-cell">{row.namespaceURI || t('stats.noNamespace')}</td>
                    <td class="stats-num">{formatNum(row.count)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderToggle(
          'attributeFreq',
          'stats-table-attribute-freq',
          attributeFreqSlice.canToggle,
          attributeFreqSlice.totalCount,
        )}
      </div>

      <div class="stats-table-section">
        <div class="stats-table-wrap">
          <table id="stats-table-depth" class="stats-table">
            <caption class="stats-table-caption">
              {t('stats.tables.depthHistogram.caption')}
            </caption>
            <thead>
              <tr>
                <th scope="col" class="stats-num">
                  {t('stats.col.depth')}
                </th>
                <th scope="col" class="stats-num">
                  {t('stats.col.elements')}
                </th>
              </tr>
            </thead>
            <tbody>
              {depthSlice.visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={2} class="stats-empty-cell">
                    {t('stats.noRows')}
                  </td>
                </tr>
              ) : (
                depthSlice.visibleRows.map((row) => (
                  <tr key={row.depth}>
                    <td class="stats-num">{formatNum(row.depth)}</td>
                    <td class="stats-num">{formatNum(row.elementCount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderToggle(
          'depthHistogram',
          'stats-table-depth',
          depthSlice.canToggle,
          depthSlice.totalCount,
        )}
      </div>

      <div class="stats-table-section">
        <div class="stats-table-wrap">
          <table id="stats-table-namespaces" class="stats-table">
            <caption class="stats-table-caption">{t('stats.tables.namespaces.caption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('stats.col.prefix')}</th>
                <th scope="col">{t('stats.col.uri')}</th>
                <th scope="col" class="stats-num">
                  {t('stats.col.declarations')}
                </th>
                <th scope="col" class="stats-num">
                  {t('stats.col.elementUses')}
                </th>
                <th scope="col" class="stats-num">
                  {t('stats.col.attributeUses')}
                </th>
              </tr>
            </thead>
            <tbody>
              {namespaceSlice.visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} class="stats-empty-cell">
                    {t('stats.noRows')}
                  </td>
                </tr>
              ) : (
                namespaceSlice.visibleRows.map((row) => (
                  <tr key={`${row.prefix}\0${row.uri}`}>
                    <td class="stats-code-cell">{row.prefix || t('stats.defaultPrefix')}</td>
                    <td class="stats-uri-cell">{row.uri || t('stats.noNamespace')}</td>
                    <td class="stats-num">{formatNum(row.declarationCount)}</td>
                    <td class="stats-num">{formatNum(row.elementUsageCount)}</td>
                    <td class="stats-num">{formatNum(row.attributeUsageCount)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderToggle(
          'namespaces',
          'stats-table-namespaces',
          namespaceSlice.canToggle,
          namespaceSlice.totalCount,
        )}
      </div>

      <div class="stats-table-section">
        <div class="stats-table-wrap">
          <table id="stats-table-hotspots" class="stats-table">
            <caption class="stats-table-caption">{t('stats.tables.hotspots.caption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('stats.col.qname')}</th>
                <th scope="col" class="stats-num">
                  {t('stats.col.depth')}
                </th>
                <th scope="col" class="stats-num">
                  {t('stats.col.spanLength')}
                </th>
              </tr>
            </thead>
            <tbody>
              {hotspotSlice.visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={3} class="stats-empty-cell">
                    {t('stats.noRows')}
                  </td>
                </tr>
              ) : (
                hotspotSlice.visibleRows.map((spot) => (
                  <tr
                    key={`${spot.startOffset}-${spot.qname}`}
                    class="stats-hotspot-row"
                    data-start-offset={String(spot.startOffset)}
                    onClick={(event) => {
                      const target = event.target;
                      if (target instanceof Element && target.closest('button') !== null) {
                        return;
                      }
                      onSelectOffset(spot.startOffset);
                    }}
                  >
                    <td class="stats-code-cell">
                      <button
                        type="button"
                        class="stats-hotspot-btn"
                        data-start-offset={String(spot.startOffset)}
                        aria-label={t('stats.hotspotJumpLabel', {
                          qname: spot.qname,
                          span: formatNum(spot.spanLength),
                        })}
                        onClick={() => onSelectOffset(spot.startOffset)}
                      >
                        {spot.qname}
                      </button>
                    </td>
                    <td class="stats-num">{formatNum(spot.depth)}</td>
                    <td class="stats-num">{formatNum(spot.spanLength)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {renderToggle(
          'hotspots',
          'stats-table-hotspots',
          hotspotSlice.canToggle,
          hotspotSlice.totalCount,
        )}
      </div>
    </div>
  );
}
