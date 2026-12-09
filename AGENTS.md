# Agent Instructions

Local-first macOS desktop portfolio tracker (**Tauri v2 + React 19 + TypeScript + Rust**). Tracks dual-currency (CAD/USD) holdings with Yahoo Finance quotes and spatial allocation views.

## Directory Map

```
src/
  App.tsx                     # Root 100vh shell, Holdings tab + viz tab switching, auto-save orchestration
  backend.ts                  # Tauri invoke wrapper; auto-routes to browserMock in Chrome dev mode
  types.ts                    # Shared TS mirror of Rust serde structs (camelCase)
  components/
    TabBar.tsx                # Fixed Holdings tab + add/rename/delete viz tabs
    VisualizationCanvas.tsx   # Strict bounded viewport canvas, drag + z-order + Reset Layout
  viz/layout.ts               # Pure TS: non-broken filtering, area-proportional sizing, packing, normalized coords
  mocks/
    browserMock.ts            # Dev-only localStorage mock of Rust commands/math for Chrome testing
    samplePortfolio.json      # Reusable synthetic test portfolio (includes dual-listed, crypto, tiny, broken rows)
src-tauri/src/
  lib.rs                      # Tauri command handlers (load_portfolio, compute_portfolio, save_portfolio, refresh_prices)
  model.rs                    # Source of truth for schema, sanitize_portfolio, and financial calculations
  storage.rs                  # Atomic JSON persistence (temp file + rename)
  yahoo.rs                    # Yahoo Finance quote + CAD=X FX fetcher
```

## Verification & Testing

- **Rust unit tests:** `cargo test --manifest-path src-tauri/Cargo.toml`
  - `live_yahoo_smoke_test` is intentionally `#[ignore]`d (hits live Yahoo Finance).
- **Typecheck & frontend build:** `npm run build` (`tsc && vite build`).
- **Browser UI testing:** Tauri runs in macOS WKWebView (no Chrome CDP / `tauri-driver`). To verify UI interactively in a browser, open `http://localhost:1420` in Chrome: when `import.meta.env.DEV && !('__TAURI_INTERNALS__' in window)`, `src/backend.ts` automatically runs `browserMock.ts` seeded from `samplePortfolio.json` in `localStorage` without touching real user data.
  - **Vite 8 lock gotcha:** If `npm run tauri dev` is already running on `:1420`, reuse that server in Chrome directly rather than spawning a second Vite process (Vite 8 blocks duplicate dev instances unless `--bypass-lock` is passed).

## Ownership & Hidden Couplings

- **Rust (`model.rs`)** owns portfolio sanitization and financial math; **TS (`viz/layout.ts`)** owns canvas filtering, sizing, shelf packing, and `[0, 1]` coordinate clamping.
- **`src/mocks/browserMock.ts` mirrors `model.rs` and `lib.rs`** for Chrome testing. Whenever you change Tauri commands, sanitization rules, or financial calculations in Rust, update `src/types.ts` and `src/mocks/browserMock.ts` to match.

## Data Safety & Schema Compatibility

- Live user data is stored outside the repo at:
  `~/Library/Application Support/com.starqi.portfolio-tracker/portfolio.json`
  Never read, overwrite, or test against this file.
- Always annotate new persisted fields in `model.rs` with `#[serde(default)]` so existing `portfolio.json` files stay backward-compatible.
- Keep the auto-save pill (`Saving…` → `Saved HH:MM:SS`) truthful to actual disk save completion.

## Product Invariants (Do Not Change Without Asking)

- **Manual refresh only:** Quotes and FX update *only* when the user clicks **Refresh Prices**. Never auto-refresh on app load.
- **Per-share cost basis:** `cadCostBasis` and `usdCostBasis` are **per-share** prices, not total position book cost (`book = shares * costBasis`).
- **Dual tickers per row:** Keep separate `cadTicker` and `usdTicker` columns — the same company can have different symbols on TSX vs US exchanges.
- **Viz filtering & percentages:** Show one rect per non-broken holding (`totalUsdMarket > 0`, at least one non-empty ticker, and every side with non-zero shares has a non-null price) plus `CASH` and `OPTIONS` when `> 0`. Dual-ticker label prefers `usdTicker`, else `cadTicker`. Card percentages are based on visible canvas items (always summing to 100%).
- **Strict bounded viz canvas:** Intentionally no pan, zoom, or scrollbars. Persist node positions as normalized `[0, 1]` centers and clamp to viewport bounds at render time so spatial clusters survive resizes and price refreshes.
- **Preserve broken-row slots:** `sanitize_portfolio` prunes viz nodes only for deleted holding IDs; temporarily broken rows retain their saved positions.
- **No drag snapback:** Apply viz tab edits optimistically in `App.tsx` before `save_portfolio` finishes flushing.
- **Neutral card colors:** Keep holding cards uniform neutral (distinct tints only on `CASH` and `OPTIONS`) so color stays free for future grouping.

## Planned Direction (Do Not Implement Until Asked)

- **Future ticker grouping on viz tabs:** Keep `VisualizationTab.nodes` keyed by stable `itemId` (`row.id` / `"cash"` / `"options"`) so future `groups` / `groupId` fields can attach cleanly without breaking layouts.
- **Deferred features:** Do not add ticker grouping, spreadsheet ergonomics (keyboard nav, sorting, formatted-on-blur inputs), or CSV/Numbers import unless explicitly requested.
