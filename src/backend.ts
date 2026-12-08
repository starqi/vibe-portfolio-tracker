import { invoke } from '@tauri-apps/api/core';
import type {
  LoadResult,
  PortfolioData,
  PortfolioSnapshot,
  RefreshResult,
  SaveResult,
} from './types';

function shouldUseBrowserMock(): boolean {
  return (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    !('__TAURI_INTERNALS__' in window)
  );
}

export async function loadPortfolio(): Promise<LoadResult> {
  if (shouldUseBrowserMock()) {
    const mock = await import('./mocks/browserMock');
    return mock.mockLoadPortfolio();
  }
  return invoke<LoadResult>('load_portfolio');
}

export async function computePortfolio(
  input: PortfolioData,
): Promise<PortfolioSnapshot> {
  if (shouldUseBrowserMock()) {
    const mock = await import('./mocks/browserMock');
    return mock.mockComputePortfolio(input);
  }
  return invoke<PortfolioSnapshot>('compute_portfolio', { input });
}

export async function savePortfolio(input: PortfolioData): Promise<SaveResult> {
  if (shouldUseBrowserMock()) {
    const mock = await import('./mocks/browserMock');
    return mock.mockSavePortfolio(input);
  }
  return invoke<SaveResult>('save_portfolio', { input });
}

export async function refreshPrices(
  input: PortfolioData,
): Promise<RefreshResult> {
  if (shouldUseBrowserMock()) {
    const mock = await import('./mocks/browserMock');
    return mock.mockRefreshPrices(input);
  }
  return invoke<RefreshResult>('refresh_prices', { input });
}
