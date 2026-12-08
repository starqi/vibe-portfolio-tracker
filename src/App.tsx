import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computePortfolio,
  loadPortfolio,
  refreshPrices,
  savePortfolio,
} from './backend';
import { HOLDINGS_TAB_ID, TabBar } from './components/TabBar';
import { VisualizationCanvas } from './components/VisualizationCanvas';
import type {
  CanvasNodeLayout,
  HoldingData,
  PortfolioData,
  PortfolioSnapshot,
  SymbolError,
  VisualizationTab,
} from './types';
import './App.css';

type NumericHoldingField =
  | 'cadShares'
  | 'cadCostBasis'
  | 'usdShares'
  | 'usdCostBasis';
type NumericSummaryField = 'fxUsdToCad' | 'cadCash' | 'usdCash' | 'options';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DELAY_MS = 400;

function formatCurrency(value: number, currency: 'USD' | 'CAD' = 'USD'): string {
  const prefix = currency === 'CAD' ? 'C$' : '$';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${prefix}${abs}`;
}

function formatOptionalPrice(
  value: number | null,
  currency: 'USD' | 'CAD',
): string {
  if (value === null) return '—';
  return formatCurrency(value, currency);
}

function formatSignedCurrency(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const abs = Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}$${abs}`;
}

function formatPercent(value: number): string {
  return `${value.toFixed(2)}%`;
}

function formatTimestamp(iso: string | null): string {
  if (iso === null) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatTimeOnly(iso: string | null): string {
  if (iso === null) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function parseNum(raw: string): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function snapshotToData(snapshot: PortfolioSnapshot): PortfolioData {
  return {
    fxUsdToCad: snapshot.summary.fxUsdToCad,
    cadCash: snapshot.summary.cadCash,
    usdCash: snapshot.summary.usdCash,
    options: snapshot.summary.options,
    lastRefreshedAt: snapshot.summary.lastRefreshedAt,
    holdings: snapshot.rows.map((row): HoldingData => ({
      id: row.id,
      cadTicker: row.cadTicker,
      cadShares: row.cadShares,
      cadPrice: row.cadPrice,
      cadCostBasis: row.cadCostBasis,
      usdTicker: row.usdTicker,
      usdShares: row.usdShares,
      usdPrice: row.usdPrice,
      usdCostBasis: row.usdCostBasis,
    })),
    visualizationTabs: structuredClone(snapshot.visualizationTabs ?? []),
  };
}

function nextDefaultViewName(existingTabs: VisualizationTab[]): string {
  const used = new Set(existingTabs.map((t) => t.name.trim().toLowerCase()));
  let index = 1;
  while (used.has(`view ${index}`)) {
    index += 1;
  }
  return `View ${index}`;
}

function NumberCell({
  value,
  step = 'any',
  onCommit,
  onBlurFlush,
}: {
  value: number;
  step?: string;
  onCommit: (next: number) => void;
  onBlurFlush?: () => void;
}) {
  const [draft, setDraft] = useState<string>(String(value));
  const [editing, setEditing] = useState<boolean>(false);

  useEffect(() => {
    if (!editing) {
      setDraft(String(value));
    }
  }, [value, editing]);

  return (
    <input
      className="sheet-input sheet-input-num"
      type="number"
      step={step}
      value={draft}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        const nextText = e.target.value;
        setDraft(nextText);
        if (nextText !== '' && nextText !== '-' && nextText !== '.') {
          onCommit(parseNum(nextText));
        }
      }}
      onBlur={() => {
        setEditing(false);
        const committed = parseNum(draft);
        setDraft(String(committed));
        if (committed !== value) {
          onCommit(committed);
        }
        onBlurFlush?.();
      }}
    />
  );
}

function App() {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [activeTabId, setActiveTabId] = useState<string>(HOLDINGS_TAB_ID);
  const [filePath, setFilePath] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [refreshErrors, setRefreshErrors] = useState<SymbolError[]>([]);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const saveSeqRef = useRef<number>(0);
  const saveTimerRef = useRef<number | null>(null);
  const latestDataRef = useRef<PortfolioData | null>(null);

  useEffect(() => {
    // Load saved JSON only — never auto-refresh stock prices on load.
    loadPortfolio()
      .then((res) => {
        setSnapshot(res.snapshot);
        latestDataRef.current = snapshotToData(res.snapshot);
        setFilePath(res.filePath);
        setSavedAt(res.savedAt);
        setSaveStatus('saved');
        setFatalError(null);
      })
      .catch((err) => {
        setFatalError(String(err));
      });

    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const persistNow = useCallback(
    async (data: PortfolioData, seq: number): Promise<void> => {
      setSaveStatus('saving');
      setSaveError(null);
      try {
        const res = await savePortfolio(data);
        if (seq === saveSeqRef.current) {
          setSnapshot(res.snapshot);
          latestDataRef.current = snapshotToData(res.snapshot);
          setFilePath(res.filePath);
          setSavedAt(res.savedAt);
          setSaveStatus('saved');
        }
      } catch (err) {
        if (seq === saveSeqRef.current) {
          setSaveStatus('error');
          setSaveError(String(err));
        }
      }
    },
    [],
  );

  const applyEdit = useCallback(
    (nextData: PortfolioData, immediate = false): void => {
      latestDataRef.current = nextData;
      const seq = ++saveSeqRef.current;

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }

      setSaveStatus('saving');
      setSaveError(null);

      if (immediate) {
        void persistNow(nextData, seq);
        return;
      }

      // Recompute derived columns immediately, then finalize JSON write after short debounce.
      computePortfolio(nextData)
        .then((computed) => {
          if (seq === saveSeqRef.current) {
            setSnapshot(computed);
          }
        })
        .catch((err) => {
          setSaveError(String(err));
        });

      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void persistNow(nextData, seq);
      }, AUTO_SAVE_DELAY_MS);
    },
    [persistNow],
  );

  const applyVisualizationEdit = useCallback(
    (nextTabs: VisualizationTab[], immediate = true): void => {
      const current = latestDataRef.current;
      if (current === null) return;

      const nextData: PortfolioData = {
        ...current,
        visualizationTabs: nextTabs,
      };
      // Optimistically apply tab/layout updates so drags never snap back while disk save flushes.
      setSnapshot((prev) =>
        prev === null ? null : { ...prev, visualizationTabs: nextTabs },
      );
      applyEdit(nextData, immediate);
    },
    [applyEdit],
  );

  function flushPendingSave(): void {
    if (saveTimerRef.current !== null && latestDataRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const seq = saveSeqRef.current;
      void persistNow(latestDataRef.current, seq);
    }
  }

  async function handleRefreshPrices(): Promise<void> {
    if (snapshot === null || refreshing) return;

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const input = latestDataRef.current ?? snapshotToData(snapshot);
    const seq = ++saveSeqRef.current;

    setRefreshing(true);
    setRefreshErrors([]);
    setSaveStatus('saving');
    setSaveError(null);

    try {
      const res = await refreshPrices(input);
      if (seq === saveSeqRef.current) {
        setSnapshot(res.snapshot);
        latestDataRef.current = snapshotToData(res.snapshot);
        setFilePath(res.filePath);
        setSavedAt(res.savedAt);
        setSaveStatus('saved');
        setRefreshErrors(res.failedSymbols);
      }
    } catch (err) {
      setSaveStatus('error');
      setSaveError(String(err));
    } finally {
      setRefreshing(false);
    }
  }

  function handleSummaryChange(field: NumericSummaryField, value: number): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData[field] = value;
    applyEdit(nextData, false);
  }

  function handleTickerChange(
    rowId: string,
    side: 'cad' | 'usd',
    ticker: string,
  ): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    const target = nextData.holdings.find((row) => row.id === rowId);
    if (target === undefined) return;

    const normalized = ticker.toUpperCase();
    if (side === 'cad') {
      if (target.cadTicker !== normalized) {
        target.cadTicker = normalized;
        target.cadPrice = null;
      }
    } else {
      if (target.usdTicker !== normalized) {
        target.usdTicker = normalized;
        target.usdPrice = null;
      }
    }
    applyEdit(nextData, false);
  }

  function handleHoldingNumberChange(
    rowId: string,
    field: NumericHoldingField,
    value: number,
  ): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    const target = nextData.holdings.find((row) => row.id === rowId);
    if (target === undefined) return;
    target[field] = value;
    applyEdit(nextData, false);
  }

  function handleAddRow(): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData.holdings.push({
      id: `row-${Date.now()}`,
      cadTicker: '',
      cadShares: 0,
      cadPrice: null,
      cadCostBasis: 0,
      usdTicker: '',
      usdShares: 0,
      usdPrice: null,
      usdCostBasis: 0,
    });
    applyEdit(nextData, true);
  }

  function handleDeleteRow(rowId: string): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData.holdings = nextData.holdings.filter((row) => row.id !== rowId);
    applyEdit(nextData, true);
  }

  function handleSelectTab(nextTabId: string): void {
    flushPendingSave();
    setActiveTabId(nextTabId);
  }

  function handleAddVizTab(): void {
    if (snapshot === null) return;
    flushPendingSave();
    const currentTabs =
      latestDataRef.current?.visualizationTabs ?? snapshot.visualizationTabs;
    const newTab: VisualizationTab = {
      id: `viz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: nextDefaultViewName(currentTabs),
      nodes: [],
    };
    const nextTabs = [...currentTabs, newTab];
    applyVisualizationEdit(nextTabs, true);
    setActiveTabId(newTab.id);
  }

  function handleRenameVizTab(tabId: string, nextName: string): void {
    if (snapshot === null) return;
    const currentTabs =
      latestDataRef.current?.visualizationTabs ?? snapshot.visualizationTabs;
    const nextTabs = currentTabs.map((tab) =>
      tab.id === tabId ? { ...tab, name: nextName } : tab,
    );
    applyVisualizationEdit(nextTabs, true);
  }

  function handleDeleteVizTab(tabId: string): void {
    if (snapshot === null) return;
    const currentTabs =
      latestDataRef.current?.visualizationTabs ?? snapshot.visualizationTabs;
    const deletedIndex = currentTabs.findIndex((t) => t.id === tabId);
    const nextTabs = currentTabs.filter((tab) => tab.id !== tabId);

    if (activeTabId === tabId) {
      if (nextTabs.length === 0) {
        setActiveTabId(HOLDINGS_TAB_ID);
      } else {
        const fallbackIndex = Math.max(0, deletedIndex - 1);
        setActiveTabId(nextTabs[fallbackIndex]?.id ?? HOLDINGS_TAB_ID);
      }
    }

    applyVisualizationEdit(nextTabs, true);
  }

  const handleUpdateVizTabNodes = useCallback(
    (tabId: string, nextNodes: CanvasNodeLayout[], immediate: boolean): void => {
      const current = latestDataRef.current;
      if (current === null) return;
      const nextTabs = current.visualizationTabs.map((tab) =>
        tab.id === tabId ? { ...tab, nodes: nextNodes } : tab,
      );
      applyVisualizationEdit(nextTabs, immediate);
    },
    [applyVisualizationEdit],
  );

  if (fatalError !== null) {
    return (
      <main className="page">
        <div className="error-box">
          <strong>Backend error:</strong> {fatalError}
          <p className="error-hint">
            Make sure you launch via <code>npm run tauri dev</code> so the Rust
            backend is attached.
          </p>
        </div>
      </main>
    );
  }

  if (snapshot === null) {
    return (
      <main className="page">
        <div className="loading">Loading saved portfolio…</div>
      </main>
    );
  }

  const { summary, rows, visualizationTabs } = snapshot;
  const activeVizTab =
    activeTabId === HOLDINGS_TAB_ID
      ? null
      : (visualizationTabs.find((tab) => tab.id === activeTabId) ?? null);
  const resolvedActiveTabId =
    activeVizTab !== null ? activeVizTab.id : HOLDINGS_TAB_ID;

  const saveLabel =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'error'
        ? 'Save failed'
        : savedAt !== null
          ? `Saved ${formatTimeOnly(savedAt)}`
          : 'Saved';

  const saveTooltip =
    saveError !== null
      ? saveError
      : filePath !== ''
        ? `Auto-saved JSON: ${filePath}`
        : 'Auto-save status';

  return (
    <div className="app-shell">
      <TabBar
        activeTabId={resolvedActiveTabId}
        visualizationTabs={visualizationTabs}
        onSelectTab={handleSelectTab}
        onAddTab={handleAddVizTab}
        onRenameTab={handleRenameVizTab}
        onDeleteTab={handleDeleteVizTab}
      />

      {activeVizTab !== null ? (
        <VisualizationCanvas
          key={activeVizTab.id}
          tab={activeVizTab}
          snapshot={snapshot}
          saveStatus={saveStatus}
          saveLabel={saveLabel}
          saveTooltip={saveTooltip}
          onUpdateNodes={handleUpdateVizTabNodes}
        />
      ) : (
        <div className="holdings-scroll">
          <main className="page">
            <header className="topbar">
              <div>
                <h1 className="title">Portfolio Tracker</h1>
                <span className="subtitle">
                  Grand Total (USD Market):{' '}
                  <strong>
                    {formatCurrency(summary.grandTotalUsdMarket, 'USD')}
                  </strong>
                </span>
              </div>

              <div className="topbar-controls">
                <div className="refresh-group">
                  <button
                    className="refresh-btn"
                    type="button"
                    disabled={refreshing}
                    onClick={() => void handleRefreshPrices()}
                  >
                    {refreshing ? 'Refreshing…' : 'Refresh Prices'}
                  </button>
                  <span className="refresh-meta">
                    Last refreshed:{' '}
                    <strong>{formatTimestamp(summary.lastRefreshedAt)}</strong>
                  </span>
                </div>

                <label className="fx-control">
                  <span>USD/CAD FX</span>
                  <NumberCell
                    value={Number(summary.fxUsdToCad.toFixed(4))}
                    step="0.0001"
                    onCommit={(v) => handleSummaryChange('fxUsdToCad', v)}
                    onBlurFlush={flushPendingSave}
                  />
                </label>

                <span
                  className={`save-pill save-pill-${saveStatus}`}
                  title={saveTooltip}
                >
                  <span className="save-dot" />
                  {saveLabel}
                </span>
              </div>
            </header>

            {saveError !== null && (
              <div className="banner banner-error">
                <strong>Save error:</strong> {saveError}
              </div>
            )}

            {refreshErrors.length > 0 && (
              <div className="banner banner-warn">
                <div>
                  <strong>
                    Some Yahoo quotes failed (previous cached prices kept):
                  </strong>{' '}
                  {refreshErrors
                    .map((e) => `${e.symbol} (${e.error})`)
                    .join(', ')}
                </div>
                <button
                  className="banner-close"
                  type="button"
                  onClick={() => setRefreshErrors([])}
                >
                  ×
                </button>
              </div>
            )}

            <section className="sheet-section">
              <div className="section-label">Row 0 — Cash &amp; Options</div>
              <div className="table-wrap">
                <table className="sheet-table summary-table">
                  <thead>
                    <tr>
                      <th>CAD Cash</th>
                      <th>USD Cash</th>
                      <th>Total USD Cash</th>
                      <th>Options</th>
                      <th>% Cash</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="editable-cell">
                        <NumberCell
                          value={summary.cadCash}
                          onCommit={(v) => handleSummaryChange('cadCash', v)}
                          onBlurFlush={flushPendingSave}
                        />
                      </td>
                      <td className="editable-cell">
                        <NumberCell
                          value={summary.usdCash}
                          onCommit={(v) => handleSummaryChange('usdCash', v)}
                          onBlurFlush={flushPendingSave}
                        />
                      </td>
                      <td className="computed-cell num">
                        {formatCurrency(summary.totalUsdCash, 'USD')}
                      </td>
                      <td className="editable-cell">
                        <NumberCell
                          value={summary.options}
                          onCommit={(v) => handleSummaryChange('options', v)}
                          onBlurFlush={flushPendingSave}
                        />
                      </td>
                      <td className="computed-cell num">
                        {formatPercent(summary.cashPercentage)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="sheet-section">
              <div className="section-header">
                <div className="section-label">Row 1 — Holdings</div>
                <button
                  className="add-btn"
                  type="button"
                  onClick={handleAddRow}
                >
                  + Add Row
                </button>
              </div>

              <div className="table-wrap">
                <table className="sheet-table holdings-table">
                  <thead>
                    <tr>
                      <th className="col-ticker">CAD Ticker</th>
                      <th>CAD Shares</th>
                      <th>CAD Price</th>
                      <th>CAD Cost Basis</th>
                      <th>CAD Market</th>
                      <th className="col-ticker">USD Ticker</th>
                      <th>USD Shares</th>
                      <th>USD Price</th>
                      <th>USD Cost Basis</th>
                      <th>USD Market</th>
                      <th>Total USD Book</th>
                      <th>Total USD Market</th>
                      <th>Gain/Loss</th>
                      <th>Book %</th>
                      <th>Market %</th>
                      <th className="col-action" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const gainClass =
                        row.gainLoss > 0
                          ? 'gain-pos'
                          : row.gainLoss < 0
                            ? 'gain-neg'
                            : '';
                      return (
                        <tr key={row.id}>
                          <td className="editable-cell">
                            <input
                              className="sheet-input sheet-input-ticker"
                              type="text"
                              placeholder="e.g. SHOP.TO"
                              value={row.cadTicker}
                              onChange={(e) =>
                                handleTickerChange(
                                  row.id,
                                  'cad',
                                  e.target.value,
                                )
                              }
                              onBlur={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <NumberCell
                              value={row.cadShares}
                              onCommit={(v) =>
                                handleHoldingNumberChange(
                                  row.id,
                                  'cadShares',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="computed-cell num">
                            {formatOptionalPrice(row.cadPrice, 'CAD')}
                          </td>
                          <td className="editable-cell">
                            <NumberCell
                              value={row.cadCostBasis}
                              onCommit={(v) =>
                                handleHoldingNumberChange(
                                  row.id,
                                  'cadCostBasis',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(row.cadMarket, 'CAD')}
                          </td>
                          <td className="editable-cell">
                            <input
                              className="sheet-input sheet-input-ticker"
                              type="text"
                              placeholder="e.g. SHOP"
                              value={row.usdTicker}
                              onChange={(e) =>
                                handleTickerChange(
                                  row.id,
                                  'usd',
                                  e.target.value,
                                )
                              }
                              onBlur={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <NumberCell
                              value={row.usdShares}
                              onCommit={(v) =>
                                handleHoldingNumberChange(
                                  row.id,
                                  'usdShares',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="computed-cell num">
                            {formatOptionalPrice(row.usdPrice, 'USD')}
                          </td>
                          <td className="editable-cell">
                            <NumberCell
                              value={row.usdCostBasis}
                              onCommit={(v) =>
                                handleHoldingNumberChange(
                                  row.id,
                                  'usdCostBasis',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(row.usdMarket, 'USD')}
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(row.totalUsdBook, 'USD')}
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(row.totalUsdMarket, 'USD')}
                          </td>
                          <td className={`computed-cell num ${gainClass}`}>
                            {formatSignedCurrency(row.gainLoss)}
                          </td>
                          <td className="computed-cell num">
                            {formatPercent(row.bookPercentage)}
                          </td>
                          <td className="computed-cell num">
                            {formatPercent(row.marketPercentage)}
                          </td>
                          <td className="action-cell">
                            <button
                              className="delete-btn"
                              type="button"
                              title="Delete row"
                              onClick={() => handleDeleteRow(row.id)}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={10} className="total-label">
                        Holdings Subtotal
                      </td>
                      <td className="computed-cell num total-val">
                        {formatCurrency(summary.totalHoldingsUsdBook, 'USD')}
                      </td>
                      <td className="computed-cell num total-val">
                        {formatCurrency(summary.totalHoldingsUsdMarket, 'USD')}
                      </td>
                      <td
                        className={`computed-cell num total-val ${
                          summary.totalGainLoss > 0
                            ? 'gain-pos'
                            : summary.totalGainLoss < 0
                              ? 'gain-neg'
                              : ''
                        }`}
                      >
                        {formatSignedCurrency(summary.totalGainLoss)}
                      </td>
                      <td className="computed-cell num total-val">
                        {formatPercent(
                          rows.reduce((acc, row) => acc + row.bookPercentage, 0),
                        )}
                      </td>
                      <td className="computed-cell num total-val">
                        {formatPercent(
                          rows.reduce(
                            (acc, row) => acc + row.marketPercentage,
                            0,
                          ),
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          </main>
        </div>
      )}
    </div>
  );
}

export default App;
