# Listingrail Data Feeds for Google Sheets

Listingrail Data Feeds for Google Sheets is an MIT-licensed Google Sheets Add-on (Google Apps Script V8) that imports normalized real-estate and rental listings from 24 US, UK, European, and UAE property portals directly into spreadsheet tabs. Non-developer teams can preview keyless sandbox data immediately or bring their own Listingrail API key for live searches and daily price-change diffs.

Built and maintained by [Listingrail](https://listingrail.com/feeds/) (`benthepythondev00`). Last updated: 2026-12-25.

## What can this Google Sheets add-on pull?

Every portal returns the same 15-column tabular schema (`id`, `source`, `property_type`, `price`, `currency`, `price_period`, `beds`, `baths`, `area`, `area_unit`, `address`, `city`, `region`, `postal_code`, `url`) with automatic spreadsheet formula-injection sanitization on untrusted portal text.

| Function / Action | Auth Required | Listingrail Endpoint | What It Returns |
|---|---|---|---|
| `=LISTINGRAIL_SOURCES()` | None (keyless) | `GET /v1/sources` | All 24 supported portals, countries, sale/rent modes, filters, and credits per row |
| `=LISTINGRAIL_SAMPLE("zumper")` | None (keyless) | `GET /v1/sandbox/sample` | Cached normalized listings for zero-cost evaluation before signup |
| `=LISTINGRAIL_FEED_SAMPLE()` | None (keyless) | `GET /v1/feed-sample` | Live daily Manchester feed-diff rows (`new`, `price_changed`, `removed`) |
| `=LISTINGRAIL_SEARCH(source, location, type, limit, minPrice, maxPrice, minBeds)` | BYOK (`re_...`) | `POST /v1/listings/search` | Live portal listings (1–500 rows; 1 credit = 1 listing; empty/failed reads cost 0) |
| `=LISTINGRAIL_MONITOR_CHANGES(monitorId)` | BYOK (`re_...`) | `GET /v1/monitors/{id}/changes` | Daily new, removed, and price-changed rows from a configured Listingrail monitor |

## How do I install it in Google Sheets?

You can run the add-on today via Google Apps Script (`clasp` or copy/paste) or install it from the Google Workspace Marketplace once the store listing review completes.

### Option A: Push with `clasp` (recommended for teams)

1. Clone this repository and install Google's official Apps Script CLI:
   ```bash
   git clone https://github.com/benthepythondev00/listingrail-sheets-addon.git
   cd listingrail-sheets-addon
   cp .clasp.json.example .clasp.json
   ```
2. Open a Google Sheet, click **Extensions > Apps Script**, copy its Script ID from **Project Settings**, and paste it into `.clasp.json`.
3. Authenticate and push the V8 project:
   ```bash
   npx @google/clasp login
   npm run clasp:push
   ```
4. Reload your Google Sheet and open **Extensions > Listingrail Data Feeds > Open Data Feed Sidebar**.

### Option B: Test the data pipeline locally without Google Sheets

Run the unit tests and live API verification script with Node.js 18+:

```bash
npm test
npm run verify:live
```

`npm run verify:live` runs the exact request builders and table normalizers from `src/Core.gs` against the live Listingrail API (`https://listingrail.com/v1/sources`, `/v1/sandbox/sample?source=zumper`, and `/v1/feed-sample`) and prints the verified spreadsheet rows.

## How do pricing and Managed B2B Data Feeds work?

Keyless sandbox previews (`LISTINGRAIL_SOURCES`, `LISTINGRAIL_SAMPLE`, `LISTINGRAIL_FEED_SAMPLE`) require no account and no card. For live portal queries and automated daily monitoring:

| Plan | Monthly Price | Included Volume | Best For |
|---|---|---|---|
| Free | $0 (no card) | 250 listings/mo, 1 monitor | Testing live Sheets formulas ([get free key](https://listingrail.com/#key)) |
| Pack | $9 one-time | 2,500 listings | Ad-hoc market snapshots |
| Starter | $49/mo ($470/yr) | 25,000 listings/mo, 3 monitors | Small investment or brokerage teams |
| Growth | $149/mo ($1,430/yr) | 90,000 listings/mo, 10 monitors | Multi-city rental & comp tracking |
| Feed | $499/mo ($4,790/yr) | 250,000 credits + 25 daily monitors (checks take 0 credits) | Automated daily market diffs |
| Managed Custom Feed | From $1,500/mo | 500,000+ listings, custom schema & SLA | Dedicated S3, BigQuery, Snowflake, Postgres, or Webhook delivery |

Explore full specs and self-serve plans on [Listingrail Managed B2B Data Feeds](https://listingrail.com/feeds/).

## What Google permissions does this add-on request?

This add-on follows Google Workspace Marketplace's principle of least privilege and granular OAuth consent policy:

- `https://www.googleapis.com/auth/spreadsheets.currentonly` (`@OnlyCurrentDoc`): writes tables only to the currently open spreadsheet. It never requests access to other spreadsheets or Google Drive.
- `https://www.googleapis.com/auth/script.external_request`: restricted by `urlFetchWhitelist` in `appsscript.json` strictly to `https://listingrail.com/`.
- `https://www.googleapis.com/auth/script.container.ui`: renders the sidebar and add-on menu.

Your BYOK API key is stored only in Google's per-user `PropertiesService.getUserProperties()` and sent exclusively in the `X-API-Key` header over HTTPS to `https://listingrail.com`.

## Repository layout

- `appsscript.json` — Apps Script V8 manifest with least-privilege `oauthScopes` and `urlFetchWhitelist`
- `src/Core.gs` — pure request builders, error handlers, formula-injection sanitizer, and 2D table mappers
- `src/Code.gs` — `@OnlyCurrentDoc` menu, granular scope checks, custom spreadsheet formulas, and sidebar RPC handlers
- `src/Sidebar.html` — accessible sidebar UI for keyless previews, live searches, and monitor diffs
- `marketplace/store-listing.json` — Google Workspace Marketplace SDK metadata and reviewer scope justifications
- `assets/` — 32x32, 128x128, and 512x512 PNG icons
- `examples/verify-live.mjs` — runnable live verification script against `https://listingrail.com`
- `tests/core.test.mjs` — Node.js unit test suite

## Links

- Managed B2B Data Feeds: https://listingrail.com/feeds/
- Free 250-credit API key: https://listingrail.com/#key
- API documentation: https://listingrail.com/docs/
- Privacy policy: https://listingrail.com/privacy/
- Terms of service: https://listingrail.com/terms/
- License: [MIT](LICENSE)
