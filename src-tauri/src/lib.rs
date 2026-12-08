mod model;
mod storage;
mod yahoo;

use chrono::Utc;
use tauri::AppHandle;

use crate::model::{
    calculate_snapshot, sanitize_portfolio, LoadResult, PortfolioData, PortfolioSnapshot,
    RefreshResult, SaveResult,
};
use crate::storage::{load_or_init_portfolio, portfolio_file_path, save_portfolio_atomic};
use crate::yahoo::{fetch_quotes, USD_CAD_FX_SYMBOL};

#[tauri::command]
fn load_portfolio(app: AppHandle) -> Result<LoadResult, String> {
    let (data, path, saved_at) = load_or_init_portfolio(&app)?;
    let cleaned = sanitize_portfolio(data);
    let snapshot = calculate_snapshot(&cleaned);

    Ok(LoadResult {
        snapshot,
        file_path: path.display().to_string(),
        saved_at,
    })
}

#[tauri::command]
fn compute_portfolio(input: PortfolioData) -> PortfolioSnapshot {
    let cleaned = sanitize_portfolio(input);
    calculate_snapshot(&cleaned)
}

#[tauri::command]
fn save_portfolio(app: AppHandle, input: PortfolioData) -> Result<SaveResult, String> {
    let cleaned = sanitize_portfolio(input);
    let path = portfolio_file_path(&app)?;
    let saved_at = save_portfolio_atomic(&path, &cleaned)?;
    let snapshot = calculate_snapshot(&cleaned);

    Ok(SaveResult {
        snapshot,
        file_path: path.display().to_string(),
        saved_at,
    })
}

#[tauri::command]
async fn refresh_prices(app: AppHandle, input: PortfolioData) -> Result<RefreshResult, String> {
    let mut cleaned = sanitize_portfolio(input);

    let mut symbols: Vec<String> = vec![USD_CAD_FX_SYMBOL.to_string()];
    for row in &cleaned.holdings {
        if !row.cad_ticker.is_empty() {
            symbols.push(row.cad_ticker.clone());
        }
        if !row.usd_ticker.is_empty() {
            symbols.push(row.usd_ticker.clone());
        }
    }

    let (quotes, failed_symbols) = fetch_quotes(symbols).await?;

    if let Some(&fx) = quotes.get(USD_CAD_FX_SYMBOL) {
        cleaned.fx_usd_to_cad = fx;
    }

    for row in &mut cleaned.holdings {
        if !row.cad_ticker.is_empty() {
            if let Some(&price) = quotes.get(&row.cad_ticker) {
                row.cad_price = Some(price);
            }
        }
        if !row.usd_ticker.is_empty() {
            if let Some(&price) = quotes.get(&row.usd_ticker) {
                row.usd_price = Some(price);
            }
        }
    }

    if !quotes.is_empty() {
        cleaned.last_refreshed_at = Some(Utc::now().to_rfc3339());
    }

    let path = portfolio_file_path(&app)?;
    let saved_at = save_portfolio_atomic(&path, &cleaned)?;
    let snapshot = calculate_snapshot(&cleaned);

    Ok(RefreshResult {
        snapshot,
        file_path: path.display().to_string(),
        saved_at,
        failed_symbols,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            load_portfolio,
            compute_portfolio,
            save_portfolio,
            refresh_prices
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
