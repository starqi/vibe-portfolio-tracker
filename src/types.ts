export interface CanvasNodeLayout {
  itemId: string;
  x: number;
  y: number;
  zIndex: number;
}

export interface VisualizationTab {
  id: string;
  name: string;
  nodes: CanvasNodeLayout[];
}

export interface CashItemData {
  id: string;
  title: string;
  cadCostBasis: number | null;
  cadCash: number | null;
  usdCostBasis: number | null;
  usdCash: number | null;
}

export interface HoldingData {
  id: string;
  cadTicker: string;
  cadShares: number;
  cadPrice: number | null;
  cadCostBasis: number;
  usdTicker: string;
  usdShares: number;
  usdPrice: number | null;
  usdCostBasis: number;
}

export interface PortfolioData {
  fxUsdToCad: number;
  cashItems: CashItemData[];
  lastRefreshedAt: string | null;
  holdings: HoldingData[];
  visualizationTabs: VisualizationTab[];
}

export interface CashItemRowView extends CashItemData {
  totalUsdBook: number;
  totalUsdMarket: number;
  gainLossPercentage: number | null;
  bookPercentage: number;
  marketPercentage: number;
}

export interface HoldingRowView extends HoldingData {
  cadMarket: number;
  usdMarket: number;
  totalUsdBook: number;
  totalUsdMarket: number;
  gainLossPercentage: number | null;
  bookPercentage: number;
  marketPercentage: number;
}

export interface PortfolioSummaryView {
  fxUsdToCad: number;
  totalCashItemsUsdBook: number;
  totalCashItemsUsdMarket: number;
  totalHoldingsUsdBook: number;
  totalHoldingsUsdMarket: number;
  totalGainLossPercentage: number | null;
  grandTotalUsdBook: number;
  grandTotalUsdMarket: number;
  lastRefreshedAt: string | null;
}

export interface PortfolioSnapshot {
  summary: PortfolioSummaryView;
  cashRows: CashItemRowView[];
  rows: HoldingRowView[];
  visualizationTabs: VisualizationTab[];
}

export interface LoadResult {
  snapshot: PortfolioSnapshot;
  filePath: string;
  savedAt: string | null;
}

export interface SaveResult {
  snapshot: PortfolioSnapshot;
  filePath: string;
  savedAt: string;
}

export interface SymbolError {
  symbol: string;
  error: string;
}

export interface RefreshResult {
  snapshot: PortfolioSnapshot;
  filePath: string;
  savedAt: string;
  failedSymbols: SymbolError[];
}
