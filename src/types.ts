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
  cadCash: number;
  usdCash: number;
  options: number;
  lastRefreshedAt: string | null;
  holdings: HoldingData[];
  visualizationTabs: VisualizationTab[];
}

export interface HoldingRowView extends HoldingData {
  cadMarket: number;
  usdMarket: number;
  totalUsdBook: number;
  totalUsdMarket: number;
  gainLoss: number;
  bookPercentage: number;
  marketPercentage: number;
}

export interface PortfolioSummaryView {
  fxUsdToCad: number;
  cadCash: number;
  usdCash: number;
  totalUsdCash: number;
  options: number;
  cashPercentage: number;
  totalHoldingsUsdBook: number;
  totalHoldingsUsdMarket: number;
  totalGainLoss: number;
  grandTotalUsdBook: number;
  grandTotalUsdMarket: number;
  lastRefreshedAt: string | null;
}

export interface PortfolioSnapshot {
  summary: PortfolioSummaryView;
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
