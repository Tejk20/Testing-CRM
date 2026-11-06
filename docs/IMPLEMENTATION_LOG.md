# SunRaj Intelligence: Implementation Log

Append-only. One section per push, newest last. Do not edit earlier iterations; record corrections in the next one.

---

## Iteration 1: Ingestion and standardization pipeline

- **Branch:** `feature/ingestion-standardization`
- **Date:** 2026-11-05
- **Scope:** upload → recognise → clean → assemble → reconcile → display, with a seed-data generator and tests.

### 1. Summary

Multiple Excel workbooks (`.xlsx`, `.xlsm`) can be uploaded. Each sheet is recognised, mapped to a canonical schema, cleaned and tagged with a calendar-month period and source lineage. The dashboard reads the resulting tables. Nothing is persisted. The dataset is rebuilt from the files currently uploaded, so removing a file removes its rows.

### 2. Pipeline flow

| Stage | Module | Output |
|---|---|---|
| Intake | `engine/ingestion.py` | Raw sheets (`header=None`), SHA-256, header-row inspection |
| Recognise | `engine/schema.py`, `engine/standardization.py` | Report type per sheet, header-to-field mapping, period resolution |
| Standardize and clean | `engine/standardization.py` | One cleaned, period-keyed table per sheet plus a `SourceReport` log |
| Assemble | `engine/dataset.py` | One table per report type across all files (newer upload wins) |
| Analyse | `engine/reconciliation.py`, `engine/comparison_engine.py` | Per-period checks, MoM/YoY, readiness |
| Display | `app.py`, `engine/dataset.py` | Dashboard frames using the existing column names |

### 3. Modules and public API

**`engine/ingestion.py`** (existing file, patched)
- `ingest_workbook(file, report_type=None, reporting_period=None, max_file_mb=30)` and `ingest_bytes(filename, bytes, ...)` return `IngestedWorkbook` (alias `IngestionResult`).
- `validate_file`: accepts `.xlsx` and `.xlsm`, rejects empty files, and enforces the size limit (default 30 MB).
- `detect_header`: scans the first 30 rows. Structure is the main signal (text cells, uniqueness, numeric data beneath), and whole-word keywords add a small bonus. Confidence is HIGH, MEDIUM, LOW or NONE.
- `IngestedWorkbook.extract_table(sheet)` slices at the header row and adds lineage columns `_source_file`, `_source_sheet`, `_source_row` (the Excel row number). Values are not coerced.
- `ingest_multiple_workbooks` (duplicate file hash raises `ValueError`), `get_ingestion_summary` and `get_sheet_inventory` are retained but not used by the app.
- Legacy `detect_reporting_period` (filename dates only) is retained. Standardization uses `periods.py` instead.

**`engine/periods.py`**
- A period is a calendar month, `YYYY-MM`. Each sheet resolves to one of four states: `FOUND`, `UNPARSED`, `CONFLICT` or `ABSENT`.
- `find_period(text)` recognises `October 2026`, `Oct-26`, `Oct'26`, `2026-10`, `10/2026`, and filename forms like `Oct2026`. Fiscal labels (`FY 2026-27`) are flagged unsupported, and a bare month name is month-only.
- `parse_period_value(cell)` handles real dates, Excel serials, ISO dates and `dd/mm/yyyy` (day first).
- `scan_block` reads the rows above the header and uses label-adjacent matching, so a date cell next to a "Period" label is accepted. `scan_text` reads sheet and file names.
- `resolve(candidates)`: one distinct full month is FOUND. Two or more is CONFLICT. A file or sheet name that names a different month than the title is also CONFLICT. Only partial or unsupported candidates give UNPARSED, and no candidates gives ABSENT. Month-only text in a title never overrides a full month.
- `shift_period(key, n)` moves a month key by n months.

**`engine/schema.py`**: the canonical contract (config, not logic)
- Six report types: `vertical`, `service`, `staff`, `customer`, `new_clients`, `quality`.
- Fields have a tier (required, optional or derivable), a dtype and aliases.
- Each type has a row key and the sheet names it answers to (case, punctuation and a `tbl` prefix are ignored).
- Required fields:

| Type | Required |
|---|---|
| vertical | vertical, sales, profit |
| service | vertical, service_category |
| staff | employee, vertical |

- Customer and new-client sheets are passthrough and name-only (recognised by sheet name only). Quality is passthrough, so it never blocks.
- Master list of five verticals (Ticketing, Holidays, Visa, Other Income, Service Charge) with spelling aliases. `canonical_vertical()` keeps unknown names, trimmed, and never guesses.

**`engine/standardization.py`**
- `map_headers`: exact match, then alias, then fuzzy (`rapidfuzz` `fuzz.ratio` ≥ 88).
  - Period words in a header (`July Sales or Value`, `March 2026 Profit`) are split off as a tag.
  - YTD and fiscal headers are logged as deferred.
  - Period-only headers are unmapped.
  - Two columns that resolve to the same field and period keep the higher-confidence one.
- `classify`: sheet name first, then headers. A type qualifies only if all its required fields map, and the most mapped fields wins.
- `standardize_sheet` returns a `StandardizedSource(report, table)`. The `SourceReport` records the mapping, the unmapped and deferred columns, the cleaning actions, the warnings, the period state and the row counts.
- A sheet missing required fields is `BLOCKED` and not loaded, except for passthrough types.
- `to_number` is the single numeric parser. It handles ₹, `Rs`, commas, `%` and `(1,234)` negatives. Blank, `-`, `n/a`, `nil` and unreadable values become NaN, never 0.

**`engine/dataset.py`**
- `standardize_file(name, bytes)` is the expensive per-file step. Failures are isolated per file and per sheet.
- `merge_files(results)` returns a `Dataset`, `build_dataset(files)` is the shortcut, and `dashboard_frames(ds, period)` adapts the tables to the dashboard's existing column names.
- `Dataset` exposes `tables`, `sources`, `notices`, `files`, `periods`, `period_options` (latest first, `Undated` last), `has_undated`, `mapping_report()` and `file_status()`.

**`engine/reconciliation.py`**
- `run_checks(ds, period=None)` returns a DataFrame with columns `Period, Check, Vertical, Summary value, Detail value, Difference, Status, Explanation, Source`.
- Checks: staff vs vertical and service detail vs vertical (transactions, sales, profit), reported vs calculated margin, and duplicate keys.
- Matching is by exact period only. If no detail exists for a period, a `Cannot check` row is emitted.
- Tolerances are screening values: max(₹1, 0.1% of summary) for amounts and 0.15 pp for margin.
- `Source` lists the file, sheet and row ranges behind each check.

**`engine/comparison_engine.py`**
- `period_comparison(vertical_df, as_of)` returns `(DataFrame, notes)` with profit MoM and YoY. A comparison appears only when both periods are loaded, nothing is interpolated, and Change % is null if the earlier value is 0.
- `monthly_series(vertical_df)` gives sales and profit per period and vertical.
- `analytics_readiness(periods)` returns the period count, longest contiguous run, gaps, and Layer 2 (≥2 contiguous) and Layer 3 (≥12 contiguous) flags.

### 4. Data contract (output tables)

All tables carry `period` (`YYYY-MM` string or null) and `period_source` (`row value`, a cell or filename location, `header`, or `undated`).

| Table | Columns |
|---|---|
| `vertical` | vertical, transactions, sales, profit, profit_margin, profit_margin_reported, profit_margin_calc, profit_margin_source, dq_flags + lineage |
| `service` | vertical, service_category, transactions, sales, profit, profit_margin (plus margin provenance columns), dq_flags + lineage |
| `staff` | employee, vertical, transactions, sales, profit, profit_margin, reconciliation_status (plus margin provenance columns), dq_flags + lineage |
| `customer`, `new_clients` | customer_id, category, client_type, acquisition_date (datetime), plus unmapped columns kept as-is, + lineage |
| `quality` | exception_id, rule_name, severity, status, flagged_row, plus unmapped columns kept as-is, + lineage |

Lineage columns: `_source_file`, `_source_sheet`, `_source_row`. Margins are in percentage points. `profit_margin_source` is `reported`, `derived` or `missing`. `dq_flags` is `duplicate_key` or empty.

### 5. Behaviour rules

**Cleaning order (per sheet, each step logged)**
1. Drop empty rows and trim text.
2. Drop total and subtotal rows (`Total`, `Grand Total`, `Ticketing Total`).
3. Fill blank vertical cells downward on staff and service sheets (merged cells assumed).
4. Map vertical names to the master list. Unknown names are kept and flagged.
5. Drop rows with no label (the primary field).
6. Parse numbers. Blanks stay NULL, and unreadable values become NULL with a warning.
7. Convert fraction-style margins (max ≤ 1) to percent, and derive missing margins as profit ÷ sales × 100, tagged `derived`.
8. Drop exact duplicate rows, and flag same-key rows whose values differ as `duplicate_key`.
9. Attach lineage.

**Periods**
- Month-only headers (`July Profit`) take their year from the sheet's resolved period. If none, the rows are undated.
- Row-level period columns are parsed per row.
- Undated rows stay loaded and appear under `Undated`. Period-dependent features are blocked for them.

**Merging**
- Files merge in upload order. For each (report type, period), the newer upload wins and a notice names what was ignored.
- Header-embedded comparison columns (for example `September 2026 Profit` in an October file) rank below real period rows regardless of upload order.

**Warnings only (not applied)**
- Unit mentions (`Lakhs`, `Crores`): values are loaded as-is and not rescaled.

### 6. App changes (`app.py`)

- Multi-file uploader (`.xlsx`, `.xlsm`). Parsing is cached per file by name and SHA-256, and the dataset is re-merged on every run.
- Reporting-period selector at the bottom of the sidebar (latest by default, `Undated` last).
- With no files, the app shows the marked placeholder figures.
- Financial Validation uses `run_checks`.
- Financial Performance shows MoM/YoY, a monthly trend chart and a readiness caption.
- New **Data Intake** page: file status, notices, column mapping and cleaning log.
- Removed (superseded by `engine/`): `to_num`, `read_sheet`, `normalise_*`, `get_source_data`, `money_num`, `financial_validation`, `historical_analysis`.
- Kept: `rules_based_insights`, formatting helpers, `clean_col`, `find_column`, the page layouts and the CSS (one added rule for the sidebar select box).

### 7. Seed data (`scripts/seed_data.py`)

`python scripts/seed_data.py` writes four workbooks to `data/imports/` (git-ignored). `generate(out_dir, seed=42)` is deterministic.

| File | Purpose |
|---|---|
| `SunRaj_MIS_Oct2026.xlsx` | Current month, starter layout, all six sheets |
| `SunRaj_History_2024-11_to_2026-08.xlsm` | 22 months, period per row (vertical, staff, service) |
| `Dept_Summary_Sep2026.xlsm` | Alternate headers (Particulars / Count / Net Sales), `Sep-26` title |
| `ZZ_edge_case_no_period.xlsx` | FY label only, "in Lakhs", `n/a` values |

Together they cover 24 contiguous months. The `.xlsm` files carry the macro-enabled content type with no VBA.

**Planted issues (reference results, seed 42)**
- 2026-10: Visa staff sales short by ₹12,500.
- 2026-10: Holidays service detail missing Hotels & Cruises (transactions, sales and profit mismatch).
- 2026-10: Ticketing service transactions off by 90 (blank count kept NULL).
- 2026-10: Ticketing reported margin 7.91% vs about 6.7% calculated.
- 2025-06: Holidays staff sales +₹50,000.
- Cleaned and logged: duplicate staff row, subtotal rows, a ₹ text value, blank vertical cells.
- Edge file: UNPARSED period and a unit warning.

Full run across all periods: 706 PASS, 8 REVIEW, 3 Cannot check.

### 8. Tests (17 passing)

- `tests/test_ingestion.py`: 6 tests (unchanged).
- `tests/test_standardization.py`: 11 tests covering period formats, cell parsing, the four period states, numeric parsing, and an end-to-end run on the seed files (24 periods, cleaning, null preservation, planted issues found, the comparison-column rule, dashboard frames, file removal).
- Run with `python -m unittest tests.test_ingestion tests.test_standardization -v`.

### 9. Dependencies and config

- New: `rapidfuzz==3.14.6` in `requirements.txt`.
- Config lives in code: aliases, sheet names and the vertical master list in `schema.py`, the fuzzy cutoff in `standardization.py`, reconciliation tolerances in `reconciliation.py`, and the size limit and extensions in `ingestion.py`.

### 10. Design decisions

- Rules decide, not an LLM. The same file gives the same result, and every mapping is explainable.
- Values are carried as reported. Only margin is derived, and it carries provenance.
- A blank is NULL, never zero.
- The pipeline outputs a pure function of the current uploads, with no persistence yet.
- The canonical period is a calendar month. Fiscal labels are deferred.
- Newer upload wins per period, with a visible notice.
- Files with an undetermined period stay loaded and are blocked from period-dependent features.

### 11. Known limitations and TODO register

| Item | Tag | Behaviour today |
|---|---|---|
| YTD and fiscal-year columns | TODO(data) | Logged as deferred, not loaded |
| Unit scaling (lakhs, crores) | TODO(data) | Warning only |
| Wide month-column layouts | TODO(data) | Headers reported as unmapped |
| Side-by-side tables, multi-row headers | TODO(data) | Not handled |
| Target, lead and enquiry reports | TODO(data) | Sheets ignored (no schema) |
| Period confirmation step in the UI | TODO(frontend) | Plain-text notices only |
| Vertical master list management | TODO(backend) | Hardcoded in `schema.py` |
| Persistence and re-upload policy | TODO(backend) | None (session only) |
| Size limit (30 MB code vs 200 MB spec), CSV | TODO(backend) | Not changed, CSV rejected |
| Filename dates like `31.10.2026` | open question | Not read by `periods.py` |

Also:
- Header detection has only been tested on synthetic files.
- The merged-cell fill and fraction-margin conversion are assumptions, recorded in the cleaning log.
- Tolerances are screening values, not accounting policy.
- Dashboard KPI totals (sums, overall margin) are still calculated in `app.py`.
- Unit-mention figures stay unscaled, so the Undated seed figures show tiny values.

### 12. Handoff points

- **Frontend:** period-confirmation flow, notice display, the Data Intake layout, and the "Undated" selector label.
- **Backend:** persistence and ownership, re-upload policy, vertical master storage, upload limits, CSV, and mapping tables to the API (JSON, `null`).
- **Analytics and AI:** use the period-keyed tables and reconciliation output, exclude Undated rows from time series, and rely on lineage for traceability.

### 13. Run

```
python -m venv .venv && .venv\Scripts\activate
pip install -r requirements.txt
python scripts\seed_data.py
python -m unittest tests.test_ingestion tests.test_standardization -v
streamlit run app.py
```

---

## Iteration 2: CSV Support

- **Branch:** `feature/ingestion-standardization`
- **Date:** `2026-11-06`
- **Scope:** Added support for .csv files.

### 1. Summary
Files `ingestion.py` and `app.py` were slightly tweaked to now support uploading and processing .csv files in the same way excel files are processed. The rest of the pipeline remains the same.