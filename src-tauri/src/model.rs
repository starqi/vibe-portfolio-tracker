use std::collections::HashSet;

use serde::{Deserialize, Serialize};

pub const LEGACY_CASH_ITEM_ID: &str = "cash";
pub const LEGACY_OPTIONS_ITEM_ID: &str = "options";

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CashItemData {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub cad_cost_basis: Option<f64>,
    #[serde(default)]
    pub cad_cash: Option<f64>,
    #[serde(default)]
    pub usd_cost_basis: Option<f64>,
    #[serde(default)]
    pub usd_cash: Option<f64>,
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
    #[serde(default)]
    pub cash_items: Vec<CashItemData>,
    pub last_refreshed_at: Option<String>,
    pub holdings: Vec<HoldingData>,
    #[serde(default)]
    pub visualization_tabs: Vec<VisualizationTab>,

    // Legacy top-level fields accepted on read for backward compatibility, omitted on write.
    #[serde(rename = "cadCash", default, skip_serializing)]
    pub legacy_cad_cash: Option<f64>,
    #[serde(rename = "usdCash", default, skip_serializing)]
    pub legacy_usd_cash: Option<f64>,
    #[serde(rename = "options", default, skip_serializing)]
    pub legacy_options: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CashItemRowView {
    pub id: String,
    pub title: String,
    pub cad_cost_basis: Option<f64>,
    pub cad_cash: Option<f64>,
    pub usd_cost_basis: Option<f64>,
    pub usd_cash: Option<f64>,
    pub total_usd_book: f64,
    pub total_usd_market: f64,
    pub gain_loss_percentage: Option<f64>,
    pub book_percentage: f64,
    pub market_percentage: f64,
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
    pub gain_loss_percentage: Option<f64>,
    pub book_percentage: f64,
    pub market_percentage: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioSummaryView {
    pub fx_usd_to_cad: f64,
    pub total_cash_items_usd_book: f64,
    pub total_cash_items_usd_market: f64,
    pub total_holdings_usd_book: f64,
    pub total_holdings_usd_market: f64,
    pub total_gain_loss_percentage: Option<f64>,
    pub grand_total_usd_book: f64,
    pub grand_total_usd_market: f64,
    pub last_refreshed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioSnapshot {
    pub summary: PortfolioSummaryView,
    pub cash_rows: Vec<CashItemRowView>,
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

fn resolve_book_and_market(cost_basis: Option<f64>, cash: Option<f64>) -> (f64, f64) {
    match (clean_opt_num(cost_basis), clean_opt_num(cash)) {
        (Some(book), Some(market)) => (book, market),
        (None, Some(market)) => (market, market),
        (Some(book), None) => (book, book),
        (None, None) => (0.0, 0.0),
    }
}

fn compute_gain_loss_percentage(total_usd_book: f64, total_usd_market: f64) -> Option<f64> {
    if total_usd_book.is_finite() && total_usd_market.is_finite() && total_usd_book != 0.0 {
        Some(((total_usd_market - total_usd_book) / total_usd_book.abs()) * 100.0)
    } else {
        None
    }
}

pub fn default_portfolio_data() -> PortfolioData {
    PortfolioData {
        fx_usd_to_cad: 1.38,
        cash_items: vec![
            CashItemData {
                id: LEGACY_CASH_ITEM_ID.to_string(),
                title: "Cash".to_string(),
                cad_cost_basis: None,
                cad_cash: Some(10000.0),
                usd_cost_basis: None,
                usd_cash: Some(5000.0),
            },
            CashItemData {
                id: LEGACY_OPTIONS_ITEM_ID.to_string(),
                title: "Options".to_string(),
                cad_cost_basis: None,
                cad_cash: None,
                usd_cost_basis: None,
                usd_cash: Some(1250.0),
            },
        ],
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
        legacy_cad_cash: None,
        legacy_usd_cash: None,
        legacy_options: None,
    }
}

fn migrate_legacy_cash_items(
    legacy_cad_cash: Option<f64>,
    legacy_usd_cash: Option<f64>,
    legacy_options: Option<f64>,
) -> Vec<CashItemData> {
    let cad = clean_num(legacy_cad_cash.unwrap_or(0.0));
    let usd = clean_num(legacy_usd_cash.unwrap_or(0.0));
    let opt = clean_num(legacy_options.unwrap_or(0.0));

    vec![
        CashItemData {
            id: LEGACY_CASH_ITEM_ID.to_string(),
            title: "Cash".to_string(),
            cad_cost_basis: None,
            cad_cash: if cad != 0.0 { Some(cad) } else { None },
            usd_cost_basis: None,
            usd_cash: if usd != 0.0 { Some(usd) } else { None },
        },
        CashItemData {
            id: LEGACY_OPTIONS_ITEM_ID.to_string(),
            title: "Options".to_string(),
            cad_cost_basis: None,
            cad_cash: None,
            usd_cost_basis: None,
            usd_cash: if opt != 0.0 { Some(opt) } else { None },
        },
    ]
}

pub fn sanitize_portfolio(input: PortfolioData) -> PortfolioData {
    let raw_fx = clean_num(input.fx_usd_to_cad);
    let fx_usd_to_cad = if raw_fx > 0.0 { raw_fx } else { 1.0 };

    let has_legacy_cash_fields = input.legacy_cad_cash.is_some()
        || input.legacy_usd_cash.is_some()
        || input.legacy_options.is_some();

    let raw_cash_items = if input.cash_items.is_empty() && has_legacy_cash_fields {
        migrate_legacy_cash_items(
            input.legacy_cad_cash,
            input.legacy_usd_cash,
            input.legacy_options,
        )
    } else {
        input.cash_items
    };

    let cash_items: Vec<CashItemData> = raw_cash_items
        .into_iter()
        .map(|item| CashItemData {
            id: item.id,
            title: item.title.trim().to_string(),
            cad_cost_basis: clean_opt_num(item.cad_cost_basis),
            cad_cash: clean_opt_num(item.cad_cash),
            usd_cost_basis: clean_opt_num(item.usd_cost_basis),
            usd_cash: clean_opt_num(item.usd_cash),
        })
        .collect();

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

    let valid_item_ids: HashSet<&str> = cash_items
        .iter()
        .map(|c| c.id.as_str())
        .chain(holdings.iter().map(|h| h.id.as_str()))
        .collect();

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

        // Keep last node entry per item_id and prune only genuinely deleted item IDs.
        let mut deduped_reversed: Vec<CanvasNodeLayout> = Vec::with_capacity(tab.nodes.len());
        let mut seen_item_ids: HashSet<String> = HashSet::new();
        for node in tab.nodes.into_iter().rev() {
            let item_id = node.item_id.trim().to_string();
            let is_known_item = valid_item_ids.contains(item_id.as_str());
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
        cash_items,
        last_refreshed_at: input.last_refreshed_at,
        holdings,
        visualization_tabs,
        legacy_cad_cash: None,
        legacy_usd_cash: None,
        legacy_options: None,
    }
}

pub fn calculate_snapshot(input: &PortfolioData) -> PortfolioSnapshot {
    let fx = if input.fx_usd_to_cad.is_finite() && input.fx_usd_to_cad > 0.0 {
        input.fx_usd_to_cad
    } else {
        1.0
    };

    struct IntermediateCashItem<'a> {
        data: &'a CashItemData,
        total_usd_book: f64,
        total_usd_market: f64,
        gain_loss_percentage: Option<f64>,
    }

    let mut total_cash_items_usd_book = 0.0;
    let mut total_cash_items_usd_market = 0.0;
    let mut intermediate_cash: Vec<IntermediateCashItem<'_>> =
        Vec::with_capacity(input.cash_items.len());

    for item in &input.cash_items {
        let (cad_book, cad_market) = resolve_book_and_market(item.cad_cost_basis, item.cad_cash);
        let (usd_book, usd_market) = resolve_book_and_market(item.usd_cost_basis, item.usd_cash);

        let total_usd_book = (cad_book / fx) + usd_book;
        let total_usd_market = (cad_market / fx) + usd_market;
        let gain_loss_percentage = compute_gain_loss_percentage(total_usd_book, total_usd_market);

        total_cash_items_usd_book += total_usd_book;
        total_cash_items_usd_market += total_usd_market;

        intermediate_cash.push(IntermediateCashItem {
            data: item,
            total_usd_book,
            total_usd_market,
            gain_loss_percentage,
        });
    }

    struct IntermediateRow<'a> {
        data: &'a HoldingData,
        cad_market: f64,
        usd_market: f64,
        total_usd_book: f64,
        total_usd_market: f64,
        gain_loss_percentage: Option<f64>,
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
        let gain_loss_percentage = compute_gain_loss_percentage(total_usd_book, total_usd_market);

        total_holdings_usd_book += total_usd_book;
        total_holdings_usd_market += total_usd_market;

        intermediate.push(IntermediateRow {
            data: row,
            cad_market,
            usd_market,
            total_usd_book,
            total_usd_market,
            gain_loss_percentage,
        });
    }

    let grand_total_usd_book = total_cash_items_usd_book + total_holdings_usd_book;
    let grand_total_usd_market = total_cash_items_usd_market + total_holdings_usd_market;
    let total_gain_loss_percentage =
        compute_gain_loss_percentage(grand_total_usd_book, grand_total_usd_market);

    let cash_rows = intermediate_cash
        .into_iter()
        .map(|item| {
            let book_percentage = if grand_total_usd_book > 0.0 {
                (item.total_usd_book / grand_total_usd_book) * 100.0
            } else {
                0.0
            };
            let market_percentage = if grand_total_usd_market > 0.0 {
                (item.total_usd_market / grand_total_usd_market) * 100.0
            } else {
                0.0
            };

            CashItemRowView {
                id: item.data.id.clone(),
                title: item.data.title.clone(),
                cad_cost_basis: clean_opt_num(item.data.cad_cost_basis),
                cad_cash: clean_opt_num(item.data.cad_cash),
                usd_cost_basis: clean_opt_num(item.data.usd_cost_basis),
                usd_cash: clean_opt_num(item.data.usd_cash),
                total_usd_book: item.total_usd_book,
                total_usd_market: item.total_usd_market,
                gain_loss_percentage: item.gain_loss_percentage,
                book_percentage,
                market_percentage,
            }
        })
        .collect();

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
                gain_loss_percentage: row.gain_loss_percentage,
                book_percentage,
                market_percentage,
            }
        })
        .collect();

    PortfolioSnapshot {
        summary: PortfolioSummaryView {
            fx_usd_to_cad: fx,
            total_cash_items_usd_book,
            total_cash_items_usd_market,
            total_holdings_usd_book,
            total_holdings_usd_market,
            total_gain_loss_percentage,
            grand_total_usd_book,
            grand_total_usd_market,
            last_refreshed_at: input.last_refreshed_at.clone(),
        },
        cash_rows,
        rows,
        visualization_tabs: input.visualization_tabs.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_legacy_portfolio_cash_and_options_into_two_zero_gain_items() {
        let legacy_json = r#"{
            "fxUsdToCad": 1.4,
            "cadCash": 1400,
            "usdCash": 500,
            "options": 250,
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
            ],
            "visualizationTabs": [
                {
                    "id": "viz-1",
                    "name": "Legacy View",
                    "nodes": [
                        { "itemId": "row-1", "x": 0.2, "y": 0.3, "zIndex": 1 },
                        { "itemId": "cash", "x": 0.7, "y": 0.2, "zIndex": 2 },
                        { "itemId": "options", "x": 0.8, "y": 0.6, "zIndex": 3 }
                    ]
                }
            ]
        }"#;

        let parsed: PortfolioData =
            serde_json::from_str(legacy_json).expect("legacy json should deserialize");
        let cleaned = sanitize_portfolio(parsed);

        assert_eq!(cleaned.cash_items.len(), 2);
        assert_eq!(
            cleaned.cash_items[0],
            CashItemData {
                id: "cash".to_string(),
                title: "Cash".to_string(),
                cad_cost_basis: None,
                cad_cash: Some(1400.0),
                usd_cost_basis: None,
                usd_cash: Some(500.0),
            }
        );
        assert_eq!(
            cleaned.cash_items[1],
            CashItemData {
                id: "options".to_string(),
                title: "Options".to_string(),
                cad_cost_basis: None,
                cad_cash: None,
                usd_cost_basis: None,
                usd_cash: Some(250.0),
            }
        );
        // Existing visualization nodes for "cash" and "options" are preserved after migration.
        assert_eq!(cleaned.visualization_tabs[0].nodes.len(), 3);

        let snapshot = calculate_snapshot(&cleaned);
        assert_eq!(snapshot.cash_rows[0].total_usd_book, 1500.0);
        assert_eq!(snapshot.cash_rows[0].total_usd_market, 1500.0);
        assert_eq!(snapshot.cash_rows[0].gain_loss_percentage, Some(0.0));
        assert_eq!(snapshot.cash_rows[1].total_usd_book, 250.0);
        assert_eq!(snapshot.cash_rows[1].total_usd_market, 250.0);
        assert_eq!(snapshot.cash_rows[1].gain_loss_percentage, Some(0.0));
        // Holding market = (1400/1.4) + 500 = 1500; grand total = 1500 + 1500 + 250 = 3250.
        assert_eq!(snapshot.summary.grand_total_usd_market, 3250.0);

        // Reserializing omits legacy top-level keys, and deleting all cashItems stays empty.
        let mut emptied = cleaned.clone();
        emptied.cash_items.clear();
        let sanitized_emptied = sanitize_portfolio(emptied);
        let saved_json =
            serde_json::to_string(&sanitized_emptied).expect("serialize new format");
        let saved_value: serde_json::Value =
            serde_json::from_str(&saved_json).expect("valid json object");
        assert!(saved_value.get("cadCash").is_none());
        assert!(saved_value.get("usdCash").is_none());
        assert!(saved_value.get("options").is_none());

        let reloaded: PortfolioData =
            serde_json::from_str(&saved_json).expect("reload empty cashItems");
        let sanitized_reloaded = sanitize_portfolio(reloaded);
        assert!(sanitized_reloaded.cash_items.is_empty());
        // With "cash" and "options" deleted, their viz nodes are pruned (not hardcoded).
        assert_eq!(sanitized_reloaded.visualization_tabs[0].nodes.len(), 1);
        assert_eq!(
            sanitized_reloaded.visualization_tabs[0].nodes[0].item_id,
            "row-1"
        );
    }

    #[test]
    fn calculates_section0_blank_cost_basis_or_blank_market_and_explicit_gains() {
        let data = PortfolioData {
            fx_usd_to_cad: 1.4,
            cash_items: vec![
                // Dual-currency chequing account on 1 line with blank cost basis => 0 gain.
                CashItemData {
                    id: "cash-cibc".to_string(),
                    title: "CIBC Chequing".to_string(),
                    cad_cost_basis: None,
                    cad_cash: Some(1400.0),
                    usd_cost_basis: None,
                    usd_cash: Some(500.0),
                },
                // Private equity fund carried at cost (blank current market) => 0 gain.
                CashItemData {
                    id: "pe-fund-a".to_string(),
                    title: "Fund A".to_string(),
                    cad_cost_basis: None,
                    cad_cash: None,
                    usd_cost_basis: Some(10000.0),
                    usd_cash: None,
                },
                // Options with explicit cost basis vs current value => +$1,500 gain.
                CashItemData {
                    id: "opt-a".to_string(),
                    title: "Options A".to_string(),
                    cad_cost_basis: None,
                    cad_cash: None,
                    usd_cost_basis: Some(2000.0),
                    usd_cash: Some(3500.0),
                },
                // Expired worthless options (explicit 0 market) => -$800 loss.
                CashItemData {
                    id: "opt-expired".to_string(),
                    title: "Expired Calls".to_string(),
                    cad_cost_basis: None,
                    cad_cash: None,
                    usd_cost_basis: Some(800.0),
                    usd_cash: Some(0.0),
                },
            ],
            last_refreshed_at: None,
            holdings: vec![],
            visualization_tabs: vec![],
            legacy_cad_cash: None,
            legacy_usd_cash: None,
            legacy_options: None,
        };

        let snapshot = calculate_snapshot(&sanitize_portfolio(data));
        assert_eq!(snapshot.cash_rows[0].total_usd_book, 1500.0);
        assert_eq!(snapshot.cash_rows[0].total_usd_market, 1500.0);
        assert_eq!(snapshot.cash_rows[0].gain_loss_percentage, Some(0.0));

        assert_eq!(snapshot.cash_rows[1].total_usd_book, 10000.0);
        assert_eq!(snapshot.cash_rows[1].total_usd_market, 10000.0);
        assert_eq!(snapshot.cash_rows[1].gain_loss_percentage, Some(0.0));

        assert_eq!(snapshot.cash_rows[2].total_usd_book, 2000.0);
        assert_eq!(snapshot.cash_rows[2].total_usd_market, 3500.0);
        assert_eq!(snapshot.cash_rows[2].gain_loss_percentage, Some(75.0));

        assert_eq!(snapshot.cash_rows[3].total_usd_book, 800.0);
        assert_eq!(snapshot.cash_rows[3].total_usd_market, 0.0);
        assert_eq!(snapshot.cash_rows[3].gain_loss_percentage, Some(-100.0));

        assert_eq!(snapshot.summary.grand_total_usd_book, 14300.0);
        assert_eq!(snapshot.summary.grand_total_usd_market, 15000.0);
        assert!(
            (snapshot.summary.total_gain_loss_percentage.unwrap() - (700.0 / 14300.0 * 100.0))
                .abs()
                < 1e-9
        );
    }

    #[test]
    fn sanitize_prunes_deleted_rows_but_preserves_broken_rows_and_clamps_coords() {
        let data = PortfolioData {
            fx_usd_to_cad: 1.4,
            cash_items: vec![CashItemData {
                id: "cash-1".to_string(),
                title: "  CIBC USD  ".to_string(),
                cad_cost_basis: None,
                cad_cash: None,
                usd_cost_basis: None,
                usd_cash: Some(500.0),
            }],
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
                        item_id: "cash-1".to_string(),
                        x: 0.8,
                        y: 0.2,
                        z_index: 5,
                    },
                    // Deleted / non-existent "options" node is pruned (not hardcoded).
                    CanvasNodeLayout {
                        item_id: "options".to_string(),
                        x: 0.9,
                        y: 0.9,
                        z_index: 1,
                    },
                ],
            }],
            legacy_cad_cash: None,
            legacy_usd_cash: None,
            legacy_options: None,
        };

        let cleaned = sanitize_portfolio(data);
        assert_eq!(cleaned.cash_items[0].title, "CIBC USD");
        assert_eq!(cleaned.visualization_tabs.len(), 1);
        let tab = &cleaned.visualization_tabs[0];
        assert_eq!(tab.name, "Core Clusters");
        assert_eq!(tab.nodes.len(), 3);
        assert_eq!(tab.nodes[0].item_id, "row-valid");
        assert_eq!(tab.nodes[0].x, 0.0);
        assert_eq!(tab.nodes[0].y, 1.0);
        assert_eq!(tab.nodes[1].item_id, "row-broken");
        assert_eq!(tab.nodes[1].x, 0.5);
        assert_eq!(tab.nodes[1].y, 0.4);
        assert_eq!(tab.nodes[2].item_id, "cash-1");

        let snapshot = calculate_snapshot(&cleaned);
        assert_eq!(snapshot.visualization_tabs, cleaned.visualization_tabs);
    }

    #[test]
    fn calculates_short_position_with_negative_shares_and_cash_proceeds() {
        let data = PortfolioData {
            fx_usd_to_cad: 1.4,
            cash_items: vec![CashItemData {
                id: "cash-ibkr".to_string(),
                title: "IBKR Cash".to_string(),
                cad_cost_basis: None,
                cad_cash: None,
                // $10,000 initial cash + $3,000 short sale proceeds = $13,000
                usd_cost_basis: None,
                usd_cash: Some(13000.0),
            }],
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
            legacy_cad_cash: None,
            legacy_usd_cash: None,
            legacy_options: None,
        };

        let cleaned = sanitize_portfolio(data);
        assert_eq!(cleaned.holdings[1].usd_shares, -10.0);
        assert_eq!(cleaned.visualization_tabs[0].nodes.len(), 1);

        let snapshot = calculate_snapshot(&cleaned);
        let short_row = &snapshot.rows[1];
        assert_eq!(short_row.total_usd_book, -3000.0);
        assert_eq!(short_row.total_usd_market, -2500.0);
        // Shorted at $300, now $250 => +$500 on $3,000 short exposure => +16.666...% gain.
        assert!(
            (short_row.gain_loss_percentage.unwrap() - (500.0 / 3000.0 * 100.0)).abs() < 1e-9
        );
        // Grand total market: 6000 (NVDA) - 2500 (TSLA short) + 13000 (cash incl proceeds) = 16500.
        assert_eq!(snapshot.summary.grand_total_usd_market, 16500.0);
        assert!((short_row.market_percentage - (-2500.0 / 16500.0 * 100.0)).abs() < 1e-9);
        assert!(
            (snapshot.cash_rows[0].market_percentage
                + snapshot.rows[0].market_percentage
                + short_row.market_percentage
                - 100.0)
                .abs()
                < 1e-9
        );
    }
}
