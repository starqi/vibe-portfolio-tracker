import type {
  CanvasNodeLayout,
  CashItemData,
  CashItemRowView,
  HoldingData,
  HoldingRowView,
  LoadResult,
  PortfolioData,
  PortfolioSnapshot,
  RefreshResult,
  SaveResult,
  VisualizationTab,
} from '../types';
import samplePortfolio from './samplePortfolio.json';

const STORAGE_KEY = 'portfolio-tracker.browser-mock.v1';
const LEGACY_CASH_ITEM_ID = 'cash';
const LEGACY_OPTIONS_ITEM_ID = 'options';

type StoredPortfolioInput = Partial<PortfolioData> & {
  cadCash?: number;
  usdCash?: number;
  options?: number;
};

function cleanNum(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function cleanOptNum(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function cleanUnitCoord(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function resolveBookAndMarket(
  costBasis: number | null,
  cash: number | null,
): { book: number; market: number } {
  const cb = cleanOptNum(costBasis);
  const val = cleanOptNum(cash);
  if (cb !== null && val !== null) return { book: cb, market: val };
  if (cb === null && val !== null) return { book: val, market: val };
  if (cb !== null && val === null) return { book: cb, market: cb };
  return { book: 0, market: 0 };
}

function computeGainLossPercentage(
  totalUsdBook: number,
  totalUsdMarket: number,
): number | null {
  if (
    Number.isFinite(totalUsdBook) &&
    Number.isFinite(totalUsdMarket) &&
    totalUsdBook !== 0
  ) {
    return ((totalUsdMarket - totalUsdBook) / Math.abs(totalUsdBook)) * 100;
  }
  return null;
}

function migrateLegacyCashItems(
  legacyCadCash: number | undefined,
  legacyUsdCash: number | undefined,
  legacyOptions: number | undefined,
): CashItemData[] {
  const cad = cleanNum(legacyCadCash);
  const usd = cleanNum(legacyUsdCash);
  const opt = cleanNum(legacyOptions);

  return [
    {
      id: LEGACY_CASH_ITEM_ID,
      title: 'Cash',
      cadCostBasis: null,
      cadCash: cad !== 0 ? cad : null,
      usdCostBasis: null,
      usdCash: usd !== 0 ? usd : null,
    },
    {
      id: LEGACY_OPTIONS_ITEM_ID,
      title: 'Options',
      cadCostBasis: null,
      cadCash: null,
      usdCostBasis: null,
      usdCash: opt !== 0 ? opt : null,
    },
  ];
}

function sanitizePortfolio(input: StoredPortfolioInput): PortfolioData {
  const rawFx = cleanNum(input.fxUsdToCad);
  const fxUsdToCad = rawFx > 0 ? rawFx : 1;

  const hasLegacyFields =
    input.cadCash !== undefined ||
    input.usdCash !== undefined ||
    input.options !== undefined;

  const incomingCashItems = Array.isArray(input.cashItems) ? input.cashItems : [];
  const rawCashItems =
    incomingCashItems.length === 0 && hasLegacyFields
      ? migrateLegacyCashItems(input.cadCash, input.usdCash, input.options)
      : incomingCashItems;

  const cashItems: CashItemData[] = rawCashItems.map((item) => ({
    id: item.id,
    title: item.title.trim(),
    cadCostBasis: cleanOptNum(item.cadCostBasis),
    cadCash: cleanOptNum(item.cadCash),
    usdCostBasis: cleanOptNum(item.usdCostBasis),
    usdCash: cleanOptNum(item.usdCash),
  }));

  const holdings: HoldingData[] = (input.holdings ?? []).map((h) => ({
    id: h.id,
    cadTicker: h.cadTicker.trim().toUpperCase(),
    cadShares: cleanNum(h.cadShares),
    cadPrice: cleanOptNum(h.cadPrice),
    cadCostBasis: cleanNum(h.cadCostBasis),
    usdTicker: h.usdTicker.trim().toUpperCase(),
    usdShares: cleanNum(h.usdShares),
    usdPrice: cleanOptNum(h.usdPrice),
    usdCostBasis: cleanNum(h.usdCostBasis),
  }));

  const validItemIds = new Set<string>([
    ...cashItems.map((c) => c.id),
    ...holdings.map((h) => h.id),
  ]);
  const seenTabIds = new Set<string>();
  const visualizationTabs: VisualizationTab[] = [];

  const rawTabs = input.visualizationTabs ?? [];
  for (let idx = 0; idx < rawTabs.length; idx += 1) {
    const tab = rawTabs[idx];
    const id = tab.id.trim();
    if (id === '' || seenTabIds.has(id)) continue;
    seenTabIds.add(id);

    const trimmedName = tab.name.trim();
    const name = trimmedName === '' ? `View ${idx + 1}` : trimmedName;

    const dedupedReversed: CanvasNodeLayout[] = [];
    const seenItemIds = new Set<string>();
    const rawNodes = tab.nodes ?? [];
    for (let i = rawNodes.length - 1; i >= 0; i -= 1) {
      const node = rawNodes[i];
      const itemId = node.itemId.trim();
      const isKnown = validItemIds.has(itemId);
      if (!isKnown || seenItemIds.has(itemId)) continue;
      seenItemIds.add(itemId);
      dedupedReversed.push({
        itemId,
        x: cleanUnitCoord(node.x),
        y: cleanUnitCoord(node.y),
        zIndex: Math.max(0, Math.floor(cleanNum(node.zIndex))),
      });
    }
    dedupedReversed.reverse();

    visualizationTabs.push({ id, name, nodes: dedupedReversed });
  }

  return {
    fxUsdToCad,
    cashItems,
    lastRefreshedAt: input.lastRefreshedAt ?? null,
    holdings,
    visualizationTabs,
  };
}

function calculateSnapshot(input: PortfolioData): PortfolioSnapshot {
  const fx =
    Number.isFinite(input.fxUsdToCad) && input.fxUsdToCad > 0
      ? input.fxUsdToCad
      : 1;

  let totalCashItemsUsdBook = 0;
  let totalCashItemsUsdMarket = 0;

  const intermediateCash = input.cashItems.map((item) => {
    const cad = resolveBookAndMarket(item.cadCostBasis, item.cadCash);
    const usd = resolveBookAndMarket(item.usdCostBasis, item.usdCash);

    const totalUsdBook = cad.book / fx + usd.book;
    const totalUsdMarket = cad.market / fx + usd.market;
    const gainLossPercentage = computeGainLossPercentage(
      totalUsdBook,
      totalUsdMarket,
    );

    totalCashItemsUsdBook += totalUsdBook;
    totalCashItemsUsdMarket += totalUsdMarket;

    return {
      item,
      totalUsdBook,
      totalUsdMarket,
      gainLossPercentage,
    };
  });

  let totalHoldingsUsdBook = 0;
  let totalHoldingsUsdMarket = 0;

  const intermediate = input.holdings.map((row) => {
    const cadShares = cleanNum(row.cadShares);
    const cadCostBasis = cleanNum(row.cadCostBasis);
    const cadPrice = cleanOptNum(row.cadPrice);
    const cadBook = cadShares * cadCostBasis;
    const cadMarket = cadShares * (cadPrice ?? 0);

    const usdShares = cleanNum(row.usdShares);
    const usdCostBasis = cleanNum(row.usdCostBasis);
    const usdPrice = cleanOptNum(row.usdPrice);
    const usdBook = usdShares * usdCostBasis;
    const usdMarket = usdShares * (usdPrice ?? 0);

    const totalUsdBook = cadBook / fx + usdBook;
    const totalUsdMarket = cadMarket / fx + usdMarket;
    const gainLossPercentage = computeGainLossPercentage(
      totalUsdBook,
      totalUsdMarket,
    );

    totalHoldingsUsdBook += totalUsdBook;
    totalHoldingsUsdMarket += totalUsdMarket;

    return {
      row,
      cadMarket,
      usdMarket,
      totalUsdBook,
      totalUsdMarket,
      gainLossPercentage,
    };
  });

  const grandTotalUsdBook = totalCashItemsUsdBook + totalHoldingsUsdBook;
  const grandTotalUsdMarket = totalCashItemsUsdMarket + totalHoldingsUsdMarket;
  const totalGainLossPercentage = computeGainLossPercentage(
    grandTotalUsdBook,
    grandTotalUsdMarket,
  );

  const cashRows: CashItemRowView[] = intermediateCash.map((entry) => ({
    ...entry.item,
    totalUsdBook: entry.totalUsdBook,
    totalUsdMarket: entry.totalUsdMarket,
    gainLossPercentage: entry.gainLossPercentage,
    bookPercentage:
      grandTotalUsdBook > 0 ? (entry.totalUsdBook / grandTotalUsdBook) * 100 : 0,
    marketPercentage:
      grandTotalUsdMarket > 0
        ? (entry.totalUsdMarket / grandTotalUsdMarket) * 100
        : 0,
  }));

  const rows: HoldingRowView[] = intermediate.map((item) => ({
    ...item.row,
    cadMarket: item.cadMarket,
    usdMarket: item.usdMarket,
    totalUsdBook: item.totalUsdBook,
    totalUsdMarket: item.totalUsdMarket,
    gainLossPercentage: item.gainLossPercentage,
    bookPercentage:
      grandTotalUsdBook > 0 ? (item.totalUsdBook / grandTotalUsdBook) * 100 : 0,
    marketPercentage:
      grandTotalUsdMarket > 0
        ? (item.totalUsdMarket / grandTotalUsdMarket) * 100
        : 0,
  }));

  return {
    summary: {
      fxUsdToCad: fx,
      totalCashItemsUsdBook,
      totalCashItemsUsdMarket,
      totalHoldingsUsdBook,
      totalHoldingsUsdMarket,
      totalGainLossPercentage,
      grandTotalUsdBook,
      grandTotalUsdMarket,
      lastRefreshedAt: input.lastRefreshedAt,
    },
    cashRows,
    rows,
    visualizationTabs: input.visualizationTabs,
  };
}

function readStoredMock(): PortfolioData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      return sanitizePortfolio(JSON.parse(raw) as StoredPortfolioInput);
    }
  } catch {
    // Fall back to bundled sample fixture.
  }
  return sanitizePortfolio(structuredClone(samplePortfolio) as StoredPortfolioInput);
}

function writeStoredMock(data: PortfolioData): string {
  const savedAt = new Date().toISOString();
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota issues in mock preview.
  }
  return savedAt;
}

export async function mockLoadPortfolio(): Promise<LoadResult> {
  const data = readStoredMock();
  return {
    snapshot: calculateSnapshot(data),
    filePath: 'browser-mock://samplePortfolio.json (localStorage)',
    savedAt: null,
  };
}

export async function mockComputePortfolio(
  input: PortfolioData,
): Promise<PortfolioSnapshot> {
  return calculateSnapshot(sanitizePortfolio(input));
}

export async function mockSavePortfolio(input: PortfolioData): Promise<SaveResult> {
  const cleaned = sanitizePortfolio(input);
  const savedAt = writeStoredMock(cleaned);
  return {
    snapshot: calculateSnapshot(cleaned),
    filePath: 'browser-mock://samplePortfolio.json (localStorage)',
    savedAt,
  };
}

export async function mockRefreshPrices(
  input: PortfolioData,
): Promise<RefreshResult> {
  const cleaned = sanitizePortfolio(input);
  cleaned.lastRefreshedAt = new Date().toISOString();
  const savedAt = writeStoredMock(cleaned);
  return {
    snapshot: calculateSnapshot(cleaned),
    filePath: 'browser-mock://samplePortfolio.json (localStorage)',
    savedAt,
    failedSymbols: [],
  };
}
