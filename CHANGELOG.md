# Changelog

## 1.0.0 - 2026-12-25

- Initial MIT-licensed Google Sheets Add-on (Google Apps Script V8) for Listingrail Managed B2B Data Feeds.
- Added 5 custom spreadsheet formulas: `LISTINGRAIL_SOURCES`, `LISTINGRAIL_SAMPLE`, `LISTINGRAIL_FEED_SAMPLE`, `LISTINGRAIL_SEARCH`, and `LISTINGRAIL_MONITOR_CHANGES`.
- Added interactive Google Sheets sidebar (`src/Sidebar.html`) with keyless sandbox previews, live BYOK portal search, daily monitor diff import, and per-user `UserProperties` API key storage.
- Enforced least-privilege OAuth scopes (`spreadsheets.currentonly` / `@OnlyCurrentDoc`, `script.external_request` whitelisted to `https://listingrail.com/`, `script.container.ui`), granular OAuth consent checks, and spreadsheet formula-injection sanitization.
- Added Node.js unit test suite (`tests/core.test.mjs`), live API verification example (`examples/verify-live.mjs`), Google Workspace Marketplace SDK metadata (`marketplace/store-listing.json`), and 32x32 / 128x128 / 512x512 icons.
