import type {
  CanvasNodeLayout,
  HoldingData,
  HoldingRowView,
  LoadResult,
  PortfolioData,
  PortfolioSnapshot,
  RefreshResult,
  SaveResult,
  VisualizationTab,
} from '../types';
import { CASH_ITEM_ID, OPTIONS_ITEM_ID } from '../viz/layout';
import samplePortfolio from './samplePortfolio.json';

const STORAGE_KEY = 'portfolio-tracker.browser-mock.v1';

function cleanNum(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function cleanOptNum(value: number | null): number | null {
  return value !== null && Number.isFinite(value) ? value : null;
}

function cleanUnitCoord(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function sanitizePortfolio(input: PortfolioData): PortfolioData {
  const rawFx = cleanNum(input.fxUsdToCad);
  const fxUsdToCad = rawFx > 0 ? rawFx : 1;

  const holdings: HoldingData[] = input.holdings.map((h) => ({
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

  const validHoldingIds = new Set(holdings.map((h) => h.id));
  const seenTabIds = new Set<string>();
  const visualizationTabs: VisualizationTab[] = [];

  for (let idx = 0; idx < (input.visualizationTabs ?? []).length; idx += 1) {
    const tab = input.visualizationTabs[idx];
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
      const isKnown =
        itemId === CASH_ITEM_ID ||
        itemId === OPTIONS_ITEM_ID ||
        validHoldingIds.has(itemId);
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
    cadCash: cleanNum(input.cadCash),
    usdCash: cleanNum(input.usdCash),
    options: cleanNum(input.options),
    lastRefreshedAt: input.lastRefreshedAt ?? null,
    holdings,
    visualizationTabs,
  };
}

function calculateSnapshot(input: PortfolioData): PortfolioSnapshot {
  const fx = Number.isFinite(input.fxUsdToCad) && input.fxUsdToCad > 0 ? input.fxUsdToCad : 1;
  const cadCash = cleanNum(input.cadCash);
  const usdCash = cleanNum(input.usdCash);
  const options = cleanNum(input.options);
  const totalUsdCash = cadCash / fx + usdCash;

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
    const gainLoss = totalUsdMarket - totalUsdBook;

    totalHoldingsUsdBook += totalUsdBook;
    totalHoldingsUsdMarket += totalUsdMarket;

    return {
      row,
      cadMarket,
      usdMarket,
      totalUsdBook,
      totalUsdMarket,
      gainLoss,
    };
  });

  const grandTotalUsdBook = totalHoldingsUsdBook + totalUsdCash + options;
  const grandTotalUsdMarket = totalHoldingsUsdMarket + totalUsdCash + options;
  const totalGainLoss = totalHoldingsUsdMarket - totalHoldingsUsdBook;
  const cashPercentage =
    grandTotalUsdMarket > 0 ? (totalUsdCash / grandTotalUsdMarket) * 100 : 0;

  const rows: HoldingRowView[] = intermediate.map((item) => ({
    ...item.row,
    cadMarket: item.cadMarket,
    usdMarket: item.usdMarket,
    totalUsdBook: item.totalUsdBook,
    totalUsdMarket: item.totalUsdMarket,
    gainLoss: item.gainLoss,
    bookPercentage:
      grandTotalUsdBook > 0 ? (item.totalUsdBook / grandTotalUsdBook) * 100 : 0,
    marketPercentage:
      grandTotalUsdMarket > 0 ? (item.totalUsdMarket / grandTotalUsdMarket) * 100 : 0,
  }));

  return {
    summary: {
      fxUsdToCad: fx,
      cadCash,
      usdCash,
      totalUsdCash,
      options,
      cashPercentage,
      totalHoldingsUsdBook,
      totalHoldingsUsdMarket,
      totalGainLoss,
      grandTotalUsdBook,
      grandTotalUsdMarket,
      lastRefreshedAt: input.lastRefreshedAt,
    },
    rows,
    visualizationTabs: input.visualizationTabs,
  };
}

function readStoredMock(): PortfolioData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      return sanitizePortfolio(JSON.parse(raw) as PortfolioData);
    }
  } catch {
    // Fall back to bundled sample fixture.
  }
  return sanitizePortfolio(structuredClone(samplePortfolio) as PortfolioData);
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
