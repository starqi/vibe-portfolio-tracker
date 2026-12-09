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
  CashItemData,
  HoldingData,
  PortfolioData,
  PortfolioSnapshot,
  SymbolError,
  VisualizationTab,
} from './types';
import './App.css';

type NumericCashField =
  | 'cadCostBasis'
  | 'cadCash'
  | 'usdCostBasis'
  | 'usdCash';
type NumericHoldingField =
  | 'cadShares'
  | 'cadCostBasis'
  | 'usdShares'
  | 'usdCostBasis';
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

function formatSignedPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(2));
  if (rounded === 0) return '0.00%';
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(2)}%`;
}

function gainToneClass(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '';
  const rounded = Number(value.toFixed(2));
  if (rounded > 0) return 'gain-pos';
  if (rounded < 0) return 'gain-neg';
  return '';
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

function parseOptNum(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function snapshotToData(snapshot: PortfolioSnapshot): PortfolioData {
  return {
    fxUsdToCad: snapshot.summary.fxUsdToCad,
    cashItems: snapshot.cashRows.map((item): CashItemData => ({
      id: item.id,
      title: item.title,
      cadCostBasis: item.cadCostBasis,
      cadCash: item.cadCash,
      usdCostBasis: item.usdCostBasis,
      usdCash: item.usdCash,
    })),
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

function TitleCell({
  value,
  placeholder,
  onCommit,
  onBlurFlush,
}: {
  value: string;
  placeholder?: string;
  onCommit: (next: string) => void;
  onBlurFlush?: () => void;
}) {
  const [draft, setDraft] = useState<string>(value);
  const [editing, setEditing] = useState<boolean>(false);

  useEffect(() => {
    if (!editing) {
      setDraft(value);
    }
  }, [value, editing]);

  return (
    <input
      className="sheet-input sheet-input-title"
      type="text"
      placeholder={placeholder}
      value={draft}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        const nextText = e.target.value;
        setDraft(nextText);
        onCommit(nextText);
      }}
      onBlur={() => {
        setEditing(false);
        const trimmed = draft.trim();
        setDraft(trimmed);
        if (trimmed !== value) {
          onCommit(trimmed);
        }
        onBlurFlush?.();
      }}
    />
  );
}

function OptionalNumberCell({
  value,
  step = 'any',
  onCommit,
  onBlurFlush,
}: {
  value: number | null;
  step?: string;
  onCommit: (next: number | null) => void;
  onBlurFlush?: () => void;
}) {
  const [draft, setDraft] = useState<string>(
    value === null ? '' : String(value),
  );
  const [editing, setEditing] = useState<boolean>(false);

  useEffect(() => {
    if (!editing) {
      setDraft(value === null ? '' : String(value));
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
        if (nextText === '') {
          onCommit(null);
        } else if (nextText !== '-' && nextText !== '.' && nextText !== '-.') {
          const parsed = parseOptNum(nextText);
          if (parsed !== null) {
            onCommit(parsed);
          }
        }
      }}
      onBlur={() => {
        setEditing(false);
        const committed = parseOptNum(draft);
        setDraft(committed === null ? '' : String(committed));
        if (committed !== value) {
          onCommit(committed);
        }
        onBlurFlush?.();
      }}
    />
  );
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

  function handleFxChange(value: number): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData.fxUsdToCad = value;
    applyEdit(nextData, false);
  }

  function handleCashTitleChange(itemId: string, title: string): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    const target = nextData.cashItems.find((item) => item.id === itemId);
    if (target === undefined) return;
    target.title = title;
    applyEdit(nextData, false);
  }

  function handleCashNumberChange(
    itemId: string,
    field: NumericCashField,
    value: number | null,
  ): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    const target = nextData.cashItems.find((item) => item.id === itemId);
    if (target === undefined) return;
    target[field] = value;
    applyEdit(nextData, false);
  }

  function handleAddCashRow(): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData.cashItems.push({
      id: `cash-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      cadCostBasis: null,
      cadCash: null,
      usdCostBasis: null,
      usdCash: null,
    });
    applyEdit(nextData, true);
  }

  function handleDeleteCashRow(itemId: string): void {
    if (snapshot === null) return;
    const nextData = structuredClone(
      latestDataRef.current ?? snapshotToData(snapshot),
    );
    nextData.cashItems = nextData.cashItems.filter((item) => item.id !== itemId);
    applyEdit(nextData, true);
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

  const { summary, cashRows, rows, visualizationTabs } = snapshot;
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
                    onCommit={handleFxChange}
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
              <div className="section-header">
                <div className="section-label">
                  Section 0 — Cash &amp; Manual Assets
                </div>
                <button
                  className="add-btn"
                  type="button"
                  onClick={handleAddCashRow}
                >
                  + Add Row
                </button>
              </div>
              <div className="table-wrap">
                <table className="sheet-table cash-table">
                  <thead>
                    <tr>
                      <th className="col-title">Title</th>
                      <th>CAD Cost Basis</th>
                      <th>CAD Cash</th>
                      <th>USD Cost Basis</th>
                      <th>USD Cash</th>
                      <th>Total USD Book</th>
                      <th>Total USD Market</th>
                      <th>Gain/Loss %</th>
                      <th>Book %</th>
                      <th>Market %</th>
                      <th className="col-action" />
                    </tr>
                  </thead>
                  <tbody>
                    {cashRows.map((item) => {
                      const gainClass = gainToneClass(item.gainLossPercentage);
                      return (
                        <tr key={item.id}>
                          <td className="editable-cell">
                            <TitleCell
                              value={item.title}
                              placeholder="e.g. CIBC Chequing"
                              onCommit={(v) => handleCashTitleChange(item.id, v)}
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <OptionalNumberCell
                              value={item.cadCostBasis}
                              onCommit={(v) =>
                                handleCashNumberChange(
                                  item.id,
                                  'cadCostBasis',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <OptionalNumberCell
                              value={item.cadCash}
                              onCommit={(v) =>
                                handleCashNumberChange(item.id, 'cadCash', v)
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <OptionalNumberCell
                              value={item.usdCostBasis}
                              onCommit={(v) =>
                                handleCashNumberChange(
                                  item.id,
                                  'usdCostBasis',
                                  v,
                                )
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="editable-cell">
                            <OptionalNumberCell
                              value={item.usdCash}
                              onCommit={(v) =>
                                handleCashNumberChange(item.id, 'usdCash', v)
                              }
                              onBlurFlush={flushPendingSave}
                            />
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(item.totalUsdBook, 'USD')}
                          </td>
                          <td className="computed-cell num">
                            {formatCurrency(item.totalUsdMarket, 'USD')}
                          </td>
                          <td className={`computed-cell num ${gainClass}`}>
                            {formatSignedPercent(item.gainLossPercentage)}
                          </td>
                          <td className="computed-cell num">
                            {formatPercent(item.bookPercentage)}
                          </td>
                          <td className="computed-cell num">
                            {formatPercent(item.marketPercentage)}
                          </td>
                          <td className="action-cell">
                            <button
                              className="delete-btn"
                              type="button"
                              title="Delete row"
                              onClick={() => handleDeleteCashRow(item.id)}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="sheet-section">
              <div className="section-header">
                <div className="section-label">Section 1 — Holdings</div>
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
                      <th>Gain/Loss %</th>
                      <th>Book %</th>
                      <th>Market %</th>
                      <th className="col-action" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const gainClass = gainToneClass(row.gainLossPercentage);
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
                            {formatSignedPercent(row.gainLossPercentage)}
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
