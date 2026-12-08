use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;

use chrono::Utc;
use tauri::{AppHandle, Manager};

use crate::model::{default_portfolio_data, PortfolioData};

const PORTFOLIO_FILENAME: &str = "portfolio.json";

pub fn portfolio_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;

    fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create app data directory {}: {e}", dir.display()))?;

    Ok(dir.join(PORTFOLIO_FILENAME))
}

pub fn load_or_init_portfolio(
    app: &AppHandle,
) -> Result<(PortfolioData, PathBuf, Option<String>), String> {
    let path = portfolio_file_path(app)?;

    if path.exists() {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read {}: {e}", path.display()))?;
        let data: PortfolioData = serde_json::from_str(&raw)
            .map_err(|e| format!("Failed to parse {}: {e}", path.display()))?;
        Ok((data, path, None))
    } else {
        let initial = default_portfolio_data();
        let saved_at = save_portfolio_atomic(&path, &initial)?;
        Ok((initial, path, Some(saved_at)))
    }
}

pub fn save_portfolio_atomic(path: &PathBuf, data: &PortfolioData) -> Result<String, String> {
    let json = serde_json::to_string_pretty(data)
        .map_err(|e| format!("Failed to serialize portfolio JSON: {e}"))?;

    let tmp_path = path.with_extension("json.tmp");
    let mut file = File::create(&tmp_path)
        .map_err(|e| format!("Failed to create temp save file {}: {e}", tmp_path.display()))?;

    file.write_all(json.as_bytes())
        .map_err(|e| format!("Failed to write temp save file: {e}"))?;
    file.sync_all()
        .map_err(|e| format!("Failed to flush temp save file to disk: {e}"))?;
    drop(file);

    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed to finalize save file {}: {e}", path.display()))?;

    Ok(Utc::now().to_rfc3339())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{default_portfolio_data, CanvasNodeLayout, VisualizationTab};

    #[test]
    fn atomic_save_and_reload_round_trips_visualization_tabs() {
        let mut temp_path = std::env::temp_dir();
        temp_path.push(format!(
            "portfolio-tracker-test-{}.json",
            std::process::id()
        ));

        let mut data = default_portfolio_data();
        data.visualization_tabs.push(VisualizationTab {
            id: "viz-1".to_string(),
            name: "Crypto + Tech".to_string(),
            nodes: vec![
                CanvasNodeLayout {
                    item_id: "row-1".to_string(),
                    x: 0.25,
                    y: 0.35,
                    z_index: 2,
                },
                CanvasNodeLayout {
                    item_id: "cash".to_string(),
                    x: 0.75,
                    y: 0.65,
                    z_index: 1,
                },
            ],
        });

        let saved_at = save_portfolio_atomic(&temp_path, &data).expect("atomic save succeeds");
        assert!(!saved_at.is_empty());

        let raw = fs::read_to_string(&temp_path).expect("saved file readable");
        let reloaded: PortfolioData =
            serde_json::from_str(&raw).expect("saved file deserializes cleanly");

        assert_eq!(reloaded.visualization_tabs, data.visualization_tabs);

        let _ = fs::remove_file(&temp_path);
    }
}
