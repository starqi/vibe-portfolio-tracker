use std::collections::HashSet;

use serde::{Deserialize, Serialize};

pub const CASH_ITEM_ID: &str = "cash";
pub const OPTIONS_ITEM_ID: &str = "options";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CanvasNodeLayout {
    pub item_id: String,
    pub x: f64,
    pub y: f64,
    pub z_index: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VisualizationTab {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub nodes: Vec<CanvasNodeLayout>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HoldingData {
    pub id: String,
    pub cad_ticker: String,
    pub cad_shares: f64,
    pub cad_price: Option<f64>,
    pub cad_cost_basis: f64,
    pub usd_ticker: String,
    pub usd_shares: f64,
    pub usd_price: Option<f64>,
    pub usd_cost_basis: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioData {
    pub fx_usd_to_cad: f64,
    pub cad_cash: f64,
    pub usd_cash: f64,
    pub options: f64,
    pub last_refreshed_at: Option<String>,
    pub holdings: Vec<HoldingData>,
    #[serde(default)]
    pub visualization_tabs: Vec<VisualizationTab>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HoldingRowView {
    pub id: String,
    pub cad_ticker: String,
    pub cad_shares: f64,
    pub cad_price: Option<f64>,
    pub cad_cost_basis: f64,
    pub cad_market: f64,
    pub usd_ticker: String,
    pub usd_shares: f64,
    pub usd_price: Option<f64>,
    pub usd_cost_basis: f64,
    pub usd_market: f64,
    pub total_usd_book: f64,
    pub total_usd_market: f64,
    pub gain_loss: f64,
    pub book_percentage: f64,
    pub market_percentage: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioSummaryView {
    pub fx_usd_to_cad: f64,
    pub cad_cash: f64,
    pub usd_cash: f64,
    pub total_usd_cash: f64,
    pub options: f64,
    pub cash_percentage: f64,
    pub total_holdings_usd_book: f64,
    pub total_holdings_usd_market: f64,
    pub total_gain_loss: f64,
    pub grand_total_usd_book: f64,
    pub grand_total_usd_market: f64,
    pub last_refreshed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioSnapshot {
    pub summary: PortfolioSummaryView,
    pub rows: Vec<HoldingRowView>,
    #[serde(default)]
    pub visualization_tabs: Vec<VisualizationTab>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadResult {
    pub snapshot: PortfolioSnapshot,
    pub file_path: String,
    pub saved_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveResult {
    pub snapshot: PortfolioSnapshot,
    pub file_path: String,
    pub saved_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolError {
    pub symbol: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshResult {
    pub snapshot: PortfolioSnapshot,
    pub file_path: String,
    pub saved_at: String,
    pub failed_symbols: Vec<SymbolError>,
}

fn clean_num(value: f64) -> f64 {
    if value.is_finite() { value } else { 0.0 }
}

fn clean_opt_num(value: Option<f64>) -> Option<f64> {
    value.filter(|v| v.is_finite())
}

fn clean_unit_coord(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.5
    }
}

pub fn default_portfolio_data() -> PortfolioData {
    PortfolioData {
        fx_usd_to_cad: 1.38,
        cad_cash: 10000.0,
        usd_cash: 5000.0,
        options: 1250.0,
        last_refreshed_at: None,
        holdings: vec![HoldingData {
            id: "row-1".to_string(),
            cad_ticker: "SHOP.TO".to_string(),
            cad_shares: 50.0,
            cad_price: Some(138.0),
            cad_cost_basis: 110.0,
            usd_ticker: "SHOP".to_string(),
            usd_shares: 20.0,
            usd_price: Some(100.0),
            usd_cost_basis: 80.0,
        }],
        visualization_tabs: Vec::new(),
    }
}

pub fn sanitize_portfolio(input: PortfolioData) -> PortfolioData {
    let raw_fx = clean_num(input.fx_usd_to_cad);
    let fx_usd_to_cad = if raw_fx > 0.0 { raw_fx } else { 1.0 };

    let holdings: Vec<HoldingData> = input
        .holdings
        .into_iter()
        .map(|h| HoldingData {
            id: h.id,
            cad_ticker: h.cad_ticker.trim().to_uppercase(),
            cad_shares: clean_num(h.cad_shares),
            cad_price: clean_opt_num(h.cad_price),
            cad_cost_basis: clean_num(h.cad_cost_basis),
            usd_ticker: h.usd_ticker.trim().to_uppercase(),
            usd_shares: clean_num(h.usd_shares),
            usd_price: clean_opt_num(h.usd_price),
            usd_cost_basis: clean_num(h.usd_cost_basis),
        })
        .collect();

    let valid_holding_ids: HashSet<&str> = holdings.iter().map(|h| h.id.as_str()).collect();

    let mut seen_tab_ids: HashSet<String> = HashSet::new();
    let mut visualization_tabs: Vec<VisualizationTab> =
        Vec::with_capacity(input.visualization_tabs.len());

    for (idx, tab) in input.visualization_tabs.into_iter().enumerate() {
        let id = tab.id.trim().to_string();
        if id.is_empty() || !seen_tab_ids.insert(id.clone()) {
            continue;
        }
        let trimmed_name = tab.name.trim();
        let name = if trimmed_name.is_empty() {
            format!("View {}", idx + 1)
        } else {
            trimmed_name.to_string()
        };

        // Keep last node entry per item_id and prune only genuinely deleted holding IDs.
        let mut deduped_reversed: Vec<CanvasNodeLayout> = Vec::with_capacity(tab.nodes.len());
        let mut seen_item_ids: HashSet<String> = HashSet::new();
        for node in tab.nodes.into_iter().rev() {
            let item_id = node.item_id.trim().to_string();
            let is_known_item = item_id == CASH_ITEM_ID
                || item_id == OPTIONS_ITEM_ID
                || valid_holding_ids.contains(item_id.as_str());
            if !is_known_item || !seen_item_ids.insert(item_id.clone()) {
                continue;
            }
            deduped_reversed.push(CanvasNodeLayout {
                item_id,
                x: clean_unit_coord(node.x),
                y: clean_unit_coord(node.y),
                z_index: node.z_index,
            });
        }
        deduped_reversed.reverse();

        visualization_tabs.push(VisualizationTab {
            id,
            name,
            nodes: deduped_reversed,
        });
    }

    PortfolioData {
        fx_usd_to_cad,
        cad_cash: clean_num(input.cad_cash),
        usd_cash: clean_num(input.usd_cash),
        options: clean_num(input.options),
        last_refreshed_at: input.last_refreshed_at,
        holdings,
        visualization_tabs,
    }
}

pub fn calculate_snapshot(input: &PortfolioData) -> PortfolioSnapshot {
    let fx = if input.fx_usd_to_cad.is_finite() && input.fx_usd_to_cad > 0.0 {
        input.fx_usd_to_cad
    } else {
        1.0
    };

    let cad_cash = clean_num(input.cad_cash);
    let usd_cash = clean_num(input.usd_cash);
    let options = clean_num(input.options);
    let total_usd_cash = (cad_cash / fx) + usd_cash;

    struct IntermediateRow<'a> {
        data: &'a HoldingData,
        cad_market: f64,
        usd_market: f64,
        total_usd_book: f64,
        total_usd_market: f64,
        gain_loss: f64,
    }

    let mut total_holdings_usd_book = 0.0;
    let mut total_holdings_usd_market = 0.0;
    let mut intermediate: Vec<IntermediateRow<'_>> = Vec::with_capacity(input.holdings.len());

    for row in &input.holdings {
        let cad_shares = clean_num(row.cad_shares);
        let cad_cost_basis = clean_num(row.cad_cost_basis);
        let cad_price = clean_opt_num(row.cad_price);
        let cad_book = cad_shares * cad_cost_basis;
        let cad_market = cad_shares * cad_price.unwrap_or(0.0);

        let usd_shares = clean_num(row.usd_shares);
        let usd_cost_basis = clean_num(row.usd_cost_basis);
        let usd_price = clean_opt_num(row.usd_price);
        let usd_book = usd_shares * usd_cost_basis;
        let usd_market = usd_shares * usd_price.unwrap_or(0.0);

        let total_usd_book = (cad_book / fx) + usd_book;
        let total_usd_market = (cad_market / fx) + usd_market;
        let gain_loss = total_usd_market - total_usd_book;

        total_holdings_usd_book += total_usd_book;
        total_holdings_usd_market += total_usd_market;

        intermediate.push(IntermediateRow {
            data: row,
            cad_market,
            usd_market,
            total_usd_book,
            total_usd_market,
            gain_loss,
        });
    }

    let grand_total_usd_book = total_holdings_usd_book + total_usd_cash + options;
    let grand_total_usd_market = total_holdings_usd_market + total_usd_cash + options;
    let total_gain_loss = total_holdings_usd_market - total_holdings_usd_book;

    let cash_percentage = if grand_total_usd_market > 0.0 {
        (total_usd_cash / grand_total_usd_market) * 100.0
    } else {
        0.0
    };

    let rows = intermediate
        .into_iter()
        .map(|row| {
            let book_percentage = if grand_total_usd_book > 0.0 {
                (row.total_usd_book / grand_total_usd_book) * 100.0
            } else {
                0.0
            };
            let market_percentage = if grand_total_usd_market > 0.0 {
                (row.total_usd_market / grand_total_usd_market) * 100.0
            } else {
                0.0
            };

            HoldingRowView {
                id: row.data.id.clone(),
                cad_ticker: row.data.cad_ticker.clone(),
                cad_shares: clean_num(row.data.cad_shares),
                cad_price: clean_opt_num(row.data.cad_price),
                cad_cost_basis: clean_num(row.data.cad_cost_basis),
                cad_market: row.cad_market,
                usd_ticker: row.data.usd_ticker.clone(),
                usd_shares: clean_num(row.data.usd_shares),
                usd_price: clean_opt_num(row.data.usd_price),
                usd_cost_basis: clean_num(row.data.usd_cost_basis),
                usd_market: row.usd_market,
                total_usd_book: row.total_usd_book,
                total_usd_market: row.total_usd_market,
                gain_loss: row.gain_loss,
                book_percentage,
                market_percentage,
            }
        })
        .collect();

    PortfolioSnapshot {
        summary: PortfolioSummaryView {
            fx_usd_to_cad: fx,
            cad_cash,
            usd_cash,
            total_usd_cash,
            options,
            cash_percentage,
            total_holdings_usd_book,
            total_holdings_usd_market,
            total_gain_loss,
            grand_total_usd_book,
            grand_total_usd_market,
            last_refreshed_at: input.last_refreshed_at.clone(),
        },
        rows,
        visualization_tabs: input.visualization_tabs.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_legacy_portfolio_without_visualization_tabs() {
        let legacy_json = r#"{
            "fxUsdToCad": 1.4,
            "cadCash": 1000,
            "usdCash": 500,
            "options": 0,
            "lastRefreshedAt": null,
            "holdings": [
                {
                    "id": "row-1",
                    "cadTicker": "SHOP.TO",
                    "cadShares": 10,
                    "cadPrice": 140,
                    "cadCostBasis": 100,
                    "usdTicker": "SHOP",
                    "usdShares": 5,
                    "usdPrice": 100,
                    "usdCostBasis": 80
                }
            ]
        }"#;

        let parsed: PortfolioData =
            serde_json::from_str(legacy_json).expect("legacy json should deserialize");
        assert!(parsed.visualization_tabs.is_empty());
        assert_eq!(parsed.holdings.len(), 1);
    }

    #[test]
    fn sanitize_prunes_deleted_rows_but_preserves_broken_rows_and_clamps_coords() {
        let data = PortfolioData {
            fx_usd_to_cad: 1.4,
            cad_cash: 0.0,
            usd_cash: 500.0,
            options: 100.0,
            last_refreshed_at: None,
            holdings: vec![
                HoldingData {
                    id: "row-valid".to_string(),
                    cad_ticker: "".to_string(),
                    cad_shares: 0.0,
                    cad_price: None,
                    cad_cost_basis: 0.0,
                    usd_ticker: "NVDA".to_string(),
                    usd_shares: 10.0,
                    usd_price: Some(120.0),
                    usd_cost_basis: 90.0,
                },
                // Temporarily broken row (missing price): layout entry must be preserved.
                HoldingData {
                    id: "row-broken".to_string(),
                    cad_ticker: "".to_string(),
                    cad_shares: 0.0,
                    cad_price: None,
                    cad_cost_basis: 0.0,
                    usd_ticker: "BTC-USD".to_string(),
                    usd_shares: 0.1,
                    usd_price: None,
                    usd_cost_basis: 60000.0,
                },
            ],
            visualization_tabs: vec![VisualizationTab {
                id: "viz-1".to_string(),
                name: "  Core Clusters  ".to_string(),
                nodes: vec![
                    CanvasNodeLayout {
                        item_id: "row-valid".to_string(),
                        x: -0.25,
                        y: 1.75,
                        z_index: 2,
                    },
                    CanvasNodeLayout {
                        item_id: "row-broken".to_string(),
                        x: f64::NAN,
                        y: 0.4,
                        z_index: 3,
                    },
                    CanvasNodeLayout {
                        item_id: "row-deleted".to_string(),
                        x: 0.3,
                        y: 0.3,
                        z_index: 4,
                    },
                    CanvasNodeLayout {
                        item_id: CASH_ITEM_ID.to_string(),
                        x: 0.8,
                        y: 0.2,
                        z_index: 5,
                    },
                    CanvasNodeLayout {
                        item_id: OPTIONS_ITEM_ID.to_string(),
                        x: 0.9,
                        y: 0.9,
                        z_index: 1,
                    },
                ],
            }],
        };

        let cleaned = sanitize_portfolio(data);
        assert_eq!(cleaned.visualization_tabs.len(), 1);
        let tab = &cleaned.visualization_tabs[0];
        assert_eq!(tab.name, "Core Clusters");
        assert_eq!(tab.nodes.len(), 4);
        assert_eq!(tab.nodes[0].item_id, "row-valid");
        assert_eq!(tab.nodes[0].x, 0.0);
        assert_eq!(tab.nodes[0].y, 1.0);
        assert_eq!(tab.nodes[1].item_id, "row-broken");
        assert_eq!(tab.nodes[1].x, 0.5);
        assert_eq!(tab.nodes[1].y, 0.4);
        assert_eq!(tab.nodes[2].item_id, CASH_ITEM_ID);
        assert_eq!(tab.nodes[3].item_id, OPTIONS_ITEM_ID);

        let snapshot = calculate_snapshot(&cleaned);
        assert_eq!(snapshot.visualization_tabs, cleaned.visualization_tabs);
    }

    #[test]
    fn calculates_short_position_with_negative_shares_and_cash_proceeds() {
        let data = PortfolioData {
            fx_usd_to_cad: 1.4,
            cad_cash: 0.0,
            // $10,000 initial cash + $3,000 short sale proceeds = $13,000
            usd_cash: 13000.0,
            options: 0.0,
            last_refreshed_at: None,
            holdings: vec![
                HoldingData {
                    id: "row-long".to_string(),
                    cad_ticker: "".to_string(),
                    cad_shares: 0.0,
                    cad_price: None,
                    cad_cost_basis: 0.0,
                    usd_ticker: "NVDA".to_string(),
                    usd_shares: 50.0,
                    usd_price: Some(120.0),
                    usd_cost_basis: 100.0,
                },
                HoldingData {
                    id: "row-short".to_string(),
                    cad_ticker: "".to_string(),
                    cad_shares: 0.0,
                    cad_price: None,
                    cad_cost_basis: 0.0,
                    usd_ticker: "TSLA".to_string(),
                    usd_shares: -10.0,
                    usd_price: Some(250.0),
                    usd_cost_basis: 300.0,
                },
            ],
            visualization_tabs: vec![VisualizationTab {
                id: "viz-1".to_string(),
                name: "Main".to_string(),
                nodes: vec![CanvasNodeLayout {
                    item_id: "row-short".to_string(),
                    x: 0.25,
                    y: 0.5,
                    z_index: 1,
                }],
            }],
        };

        let cleaned = sanitize_portfolio(data);
        assert_eq!(cleaned.holdings[1].usd_shares, -10.0);
        assert_eq!(cleaned.visualization_tabs[0].nodes.len(), 1);

        let snapshot = calculate_snapshot(&cleaned);
        let short_row = &snapshot.rows[1];
        assert_eq!(short_row.total_usd_book, -3000.0);
        assert_eq!(short_row.total_usd_market, -2500.0);
        // Shorted at $300, now $250 => +$500 gain.
        assert_eq!(short_row.gain_loss, 500.0);
        // Grand total market: 6000 (NVDA) - 2500 (TSLA short) + 13000 (cash incl proceeds) = 16500.
        assert_eq!(snapshot.summary.grand_total_usd_market, 16500.0);
        assert!((short_row.market_percentage - (-2500.0 / 16500.0 * 100.0)).abs() < 1e-9);
        assert!(
            (snapshot.summary.cash_percentage
                + snapshot.rows[0].market_percentage
                + short_row.market_percentage
                - 100.0)
                .abs()
                < 1e-9
        );
    }
}
