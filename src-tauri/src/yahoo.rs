use std::collections::{HashMap, HashSet};
use std::time::Duration;

use serde::Deserialize;
use tokio::task::JoinSet;

use crate::model::SymbolError;

pub const USD_CAD_FX_SYMBOL: &str = "CAD=X";

const USER_AGENT: &str =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Deserialize)]
struct YahooChartResponse {
    chart: YahooChartBody,
}

#[derive(Debug, Deserialize)]
struct YahooChartBody {
    result: Option<Vec<YahooChartResult>>,
    error: Option<YahooChartError>,
}

#[derive(Debug, Deserialize)]
struct YahooChartError {
    code: Option<String>,
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YahooChartResult {
    meta: YahooChartMeta,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct YahooChartMeta {
    regular_market_price: Option<f64>,
    previous_close: Option<f64>,
    chart_previous_close: Option<f64>,
}

fn encode_symbol(symbol: &str) -> String {
    let mut encoded = String::with_capacity(symbol.len());
    for byte in symbol.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(byte as char);
            }
            _ => {
                encoded.push_str(&format!("%{:02X}", byte));
            }
        }
    }
    encoded
}

async fn fetch_single_quote(client: &reqwest::Client, symbol: &str) -> Result<f64, String> {
    let encoded = encode_symbol(symbol);
    let url = format!(
        "https://query1.finance.yahoo.com/v8/finance/chart/{encoded}?interval=1d&range=1d"
    );

    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("HTTP {status}"));
    }

    let body: YahooChartResponse = response
        .json()
        .await
        .map_err(|e| format!("Invalid Yahoo JSON: {e}"))?;

    if let Some(err) = body.chart.error {
        let code = err.code.unwrap_or_else(|| "YahooError".to_string());
        let desc = err.description.unwrap_or_else(|| "Unknown error".to_string());
        return Err(format!("{code}: {desc}"));
    }

    let meta = body
        .chart
        .result
        .and_then(|mut list| list.pop())
        .map(|item| item.meta)
        .ok_or_else(|| "No quote data returned".to_string())?;

    let price = meta
        .regular_market_price
        .or(meta.previous_close)
        .or(meta.chart_previous_close)
        .filter(|p| p.is_finite() && *p > 0.0)
        .ok_or_else(|| "Quote missing price".to_string())?;

    Ok(price)
}

pub async fn fetch_quotes(
    symbols: impl IntoIterator<Item = String>,
) -> Result<(HashMap<String, f64>, Vec<SymbolError>), String> {
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    let unique: HashSet<String> = symbols
        .into_iter()
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty())
        .collect();

    let mut join_set = JoinSet::new();
    for symbol in unique {
        let client_clone = client.clone();
        join_set.spawn(async move {
            let result = fetch_single_quote(&client_clone, &symbol).await;
            (symbol, result)
        });
    }

    let mut quotes = HashMap::new();
    let mut errors = Vec::new();

    while let Some(joined) = join_set.join_next().await {
        match joined {
            Ok((symbol, Ok(price))) => {
                quotes.insert(symbol, price);
            }
            Ok((symbol, Err(error))) => {
                errors.push(SymbolError { symbol, error });
            }
            Err(join_err) => {
                errors.push(SymbolError {
                    symbol: "UNKNOWN".to_string(),
                    error: format!("Task failed: {join_err}"),
                });
            }
        }
    }

    errors.sort_by(|a, b| a.symbol.cmp(&b.symbol));
    Ok((quotes, errors))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "hits live Yahoo Finance API"]
    async fn live_yahoo_smoke_test() {
        let (quotes, errors) = fetch_quotes(vec![
            USD_CAD_FX_SYMBOL.to_string(),
            "SHOP.TO".to_string(),
            "SHOP".to_string(),
        ])
        .await
        .expect("client build should succeed");

        println!("quotes: {quotes:?}, errors: {errors:?}");
        assert!(errors.is_empty(), "expected no errors, got: {errors:?}");
        assert!(quotes.get("CAD=X").copied().unwrap_or(0.0) > 0.5);
        assert!(quotes.get("SHOP.TO").copied().unwrap_or(0.0) > 0.0);
        assert!(quotes.get("SHOP").copied().unwrap_or(0.0) > 0.0);
    }
}
