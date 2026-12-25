/**
 * @OnlyCurrentDoc
 *
 * Listingrail Data Feeds — Google Sheets Add-on
 * Pull live real-estate listings, 24 portal catalogs, zero-cost sandbox samples,
 * and daily new/removed/price-changed feed diffs directly into Google Sheets.
 *
 * Managed B2B Data Feeds: https://listingrail.com/feeds/
 */

var API_KEY_PROPERTY = "LISTINGRAIL_API_KEY";
var CACHE_TTL_SOURCES_SEC = 21600; // 6 hours
var CACHE_TTL_SAMPLE_SEC = 900;    // 15 minutes

/**
 * Runs when the add-on is installed from Google Workspace Marketplace.
 */
function onInstall(e) {
  onOpen(e);
}

/**
 * Adds the Listingrail Data Feeds menu when the spreadsheet opens.
 */
function onOpen(e) {
  SpreadsheetApp.getUi()
    .createAddonMenu()
    .addItem("Open Data Feed Sidebar", "showSidebar")
    .addSeparator()
    .addItem("Preview Free Sandbox Sample (Zumper)", "menuLoadSandboxSample")
    .addItem("Preview Daily Feed Diffs (Manchester)", "menuLoadFeedSample")
    .addItem("List All 24 Supported Portals", "menuLoadSources")
    .addSeparator()
    .addItem("Set / Clear API Key", "menuConfigureApiKey")
    .addItem("Check Account & Credits", "menuCheckAccount")
    .addItem("Managed B2B Feeds & Docs", "menuShowDocs")
    .addToUi();
}

/**
 * Verify granular OAuth consent (Google Workspace 2025-2026 granular consent policy).
 */
function assertGranularScopes_(requiredScopes) {
  if (typeof ScriptApp === "undefined" || !ScriptApp.getAuthorizationInfo) {
    return;
  }
  var authInfo = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
  if (!authInfo || !authInfo.getAuthorizationStatus) {
    return;
  }
  if (authInfo.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED) {
    throw new Error(
      "Additional Google Sheets permission is required (" +
      requiredScopes.join(", ") +
      "). Re-authorize Listingrail Data Feeds from Extensions > Listingrail Data Feeds."
    );
  }
}

/**
 * Open the interactive sidebar inside the current spreadsheet.
 */
function showSidebar() {
  assertGranularScopes_([
    "https://www.googleapis.com/auth/spreadsheets.currentonly",
    "https://www.googleapis.com/auth/script.container.ui"
  ]);
  var html = HtmlService.createHtmlOutputFromFile("src/Sidebar")
    .setTitle("Listingrail Data Feeds");
  SpreadsheetApp.getUi().showSidebar(html);
}

/**
 * Internal helper: read saved user API key from UserProperties.
 */
function getStoredApiKey_() {
  return PropertiesService.getUserProperties().getProperty(API_KEY_PROPERTY) || "";
}

/**
 * Internal helper: execute a UrlFetchApp request spec with optional CacheService caching.
 */
function executeApiRequest_(spec, cacheKey, ttlSeconds) {
  assertGranularScopes_(["https://www.googleapis.com/auth/script.external_request"]);
  var cache = CacheService.getUserCache();
  if (cacheKey && ttlSeconds > 0) {
    var cached = cache.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {
        // Fall through to live fetch on corrupted cache entry.
      }
    }
  }
  var response = UrlFetchApp.fetch(spec.url, spec.options);
  var statusCode = response.getResponseCode();
  var bodyText = response.getContentText();
  var data = parseApiResponse(statusCode, bodyText);
  if (cacheKey && ttlSeconds > 0) {
    var serialized = JSON.stringify(data);
    if (serialized.length < 95000) {
      cache.put(cacheKey, serialized, ttlSeconds);
    }
  }
  return data;
}

/**
 * Write a 2D table into a named tab (creating it if needed) with frozen bold header.
 */
function writeTableToSheet_(sheetName, rows) {
  assertGranularScopes_(["https://www.googleapis.com/auth/spreadsheets.currentonly"]);
  if (!rows || !rows.length) {
    throw new Error("No rows returned to write.");
  }
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  } else {
    sheet.clearContents();
  }
  var numRows = rows.length;
  var numCols = rows[0].length;
  sheet.getRange(1, 1, numRows, numCols).setValues(rows);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, numCols).setFontWeight("bold");
  sheet.autoResizeColumns(1, Math.min(numCols, 10));
  ss.setActiveSheet(sheet);
  return {
    sheetName: sheet.getName(),
    rowsWritten: Math.max(0, numRows - 1)
  };
}

/* --------------------------------------------------------------------------
 * Custom Google Sheets Formulas (callable directly in spreadsheet cells)
 * -------------------------------------------------------------------------- */

/**
 * List all 24 supported real-estate portals on Listingrail (keyless).
 *
 * @return {Array<Array<*>>} Portal table with countries, sale/rent kinds, filters, and credits per row.
 * @customfunction
 */
function LISTINGRAIL_SOURCES() {
  var data = executeApiRequest_(buildSourcesRequest(), "lr_sources_v1", CACHE_TTL_SOURCES_SEC);
  return sourcesToTable(data, true);
}

/**
 * Load zero-cost cached real-estate sample rows for a portal (keyless).
 *
 * @param {string=} source Portal source key, e.g. "zumper" or "rightmove" (default: "zumper").
 * @return {Array<Array<*>>} Normalized sample listings table.
 * @customfunction
 */
function LISTINGRAIL_SAMPLE(source) {
  var clean = String(source || "zumper").trim().toLowerCase();
  var data = executeApiRequest_(
    buildSandboxSampleRequest(clean),
    "lr_sample_" + clean,
    CACHE_TTL_SAMPLE_SEC
  );
  return listingsToTable(data.listings || [], true);
}

/**
 * Load the live daily Manchester property feed diff sample (new, removed, price-changed; keyless).
 *
 * @return {Array<Array<*>>} Daily feed diff table.
 * @customfunction
 */
function LISTINGRAIL_FEED_SAMPLE() {
  var data = executeApiRequest_(buildFeedSampleRequest(), "lr_feed_sample_v1", CACHE_TTL_SAMPLE_SEC);
  return feedSampleToTable(data, true);
}

/**
 * Search live real-estate and rental listings across 24 portals (BYOK Listingrail API key).
 *
 * @param {string} source Portal source key, e.g. "rightmove", "zillow", "zumper", "idealista".
 * @param {string} location City, ZIP/postcode, or portal search URL.
 * @param {string=} type Optional "sale" or "rent".
 * @param {number=} limit Maximum rows to return (1 to 500, default 25).
 * @param {number=} minPrice Optional minimum price filter.
 * @param {number=} maxPrice Optional maximum price filter.
 * @param {number=} minBeds Optional minimum bedrooms filter.
 * @return {Array<Array<*>>} Normalized live listings table.
 * @customfunction
 */
function LISTINGRAIL_SEARCH(source, location, type, limit, minPrice, maxPrice, minBeds) {
  var apiKey = getStoredApiKey_();
  var spec = buildSearchRequest(
    {
      source: source,
      location: location,
      type: type,
      limit: limit,
      minPrice: minPrice,
      maxPrice: maxPrice,
      minBeds: minBeds
    },
    apiKey
  );
  var data = executeApiRequest_(spec, null, 0);
  return listingsToTable(data.listings || [], true);
}

/**
 * Pull the latest daily new/removed/price-changed rows for a Listingrail monitor (BYOK).
 *
 * @param {number|string} monitorId Listingrail monitor ID.
 * @return {Array<Array<*>>} Monitor change diff table.
 * @customfunction
 */
function LISTINGRAIL_MONITOR_CHANGES(monitorId) {
  var apiKey = getStoredApiKey_();
  var spec = buildMonitorChangesRequest(monitorId, apiKey);
  var data = executeApiRequest_(spec, null, 0);
  return monitorChangesToTable(data, monitorId, true);
}

/* --------------------------------------------------------------------------
 * Menu & Sidebar RPC Actions
 * -------------------------------------------------------------------------- */

function menuLoadSandboxSample() {
  var res = sidebarImportSandbox("zumper");
  SpreadsheetApp.getUi().alert(
    "Loaded " + res.rowsWritten + " keyless sample rows into tab '" + res.sheetName + "'."
  );
}

function menuLoadFeedSample() {
  var res = sidebarImportFeedSample();
  SpreadsheetApp.getUi().alert(
    "Loaded " + res.rowsWritten + " daily feed-diff rows into tab '" + res.sheetName + "'."
  );
}

function menuLoadSources() {
  var res = sidebarImportSources();
  SpreadsheetApp.getUi().alert(
    "Loaded " + res.rowsWritten + " supported portals into tab '" + res.sheetName + "'."
  );
}

function menuConfigureApiKey() {
  var ui = SpreadsheetApp.getUi();
  var current = getStoredApiKey_();
  var promptText = current
    ? "A Listingrail API key is saved (ends with ..." + current.slice(-4) + "). Paste a new key to replace it, or leave blank and click OK to clear it:"
    : "Paste your Listingrail API key (re_...). Free 250-credit key at " + LISTINGRAIL_KEY_URL;
  var result = ui.prompt("Listingrail API Key", promptText, ui.ButtonSet.OK_CANCEL);
  if (result.getSelectedButton() !== ui.Button.OK) {
    return;
  }
  var value = String(result.getResponseText() || "").trim();
  if (!value) {
    sidebarClearApiKey();
    ui.alert("Listingrail API key cleared.");
  } else {
    sidebarSaveApiKey(value);
    ui.alert("Listingrail API key saved for your Google account (UserProperties).");
  }
}

function menuCheckAccount() {
  var ui = SpreadsheetApp.getUi();
  var apiKey = getStoredApiKey_();
  if (!apiKey) {
    ui.alert("No API key saved yet. Get a free 250-credit key at " + LISTINGRAIL_KEY_URL);
    return;
  }
  var account = executeApiRequest_(buildAccountRequest(apiKey), null, 0);
  ui.alert(
    "Plan: " + (account.plan || "free") +
    "\nCredits remaining: " + (account.credits !== undefined ? account.credits : "n/a") +
    "\nUpgrade or managed B2B feeds: " + LISTINGRAIL_FEEDS_URL
  );
}

function menuShowDocs() {
  SpreadsheetApp.getUi().alert(
    "Listingrail Managed B2B Data Feeds: " + LISTINGRAIL_FEEDS_URL +
    "\nAPI Docs: " + LISTINGRAIL_DOCS_URL +
    "\nFree 250-credit key: " + LISTINGRAIL_KEY_URL
  );
}

function sidebarGetStatus() {
  var key = getStoredApiKey_();
  var sourcesData = executeApiRequest_(buildSourcesRequest(), "lr_sources_v1", CACHE_TTL_SOURCES_SEC);
  var sources = (sourcesData && Array.isArray(sourcesData.sources)) ? sourcesData.sources : [];
  return {
    hasApiKey: Boolean(key),
    keySuffix: key ? key.slice(-4) : "",
    sources: sources.map(function (s) {
      return {
        source: s.source,
        countries: (s.countries || []).join(", "),
        kinds: (s.kinds || []).join("/")
      };
    })
  };
}

function sidebarSaveApiKey(apiKey) {
  var clean = String(apiKey || "").trim();
  if (!clean) {
    throw new Error("API key cannot be empty.");
  }
  PropertiesService.getUserProperties().setProperty(API_KEY_PROPERTY, clean);
  return { ok: true, keySuffix: clean.slice(-4) };
}

function sidebarClearApiKey() {
  PropertiesService.getUserProperties().deleteProperty(API_KEY_PROPERTY);
  return { ok: true };
}

function sidebarImportSources() {
  var data = executeApiRequest_(buildSourcesRequest(), "lr_sources_v1", CACHE_TTL_SOURCES_SEC);
  return writeTableToSheet_("Listingrail Portals", sourcesToTable(data, true));
}

function sidebarImportSandbox(source) {
  var clean = String(source || "zumper").trim().toLowerCase();
  var data = executeApiRequest_(
    buildSandboxSampleRequest(clean),
    "lr_sample_" + clean,
    CACHE_TTL_SAMPLE_SEC
  );
  return writeTableToSheet_("Sample - " + clean, listingsToTable(data.listings || [], true));
}

function sidebarImportFeedSample() {
  var data = executeApiRequest_(buildFeedSampleRequest(), "lr_feed_sample_v1", CACHE_TTL_SAMPLE_SEC);
  return writeTableToSheet_("Daily Feed Diff Sample", feedSampleToTable(data, true));
}

function sidebarImportSearch(params) {
  var apiKey = getStoredApiKey_();
  var spec = buildSearchRequest(params, apiKey);
  var data = executeApiRequest_(spec, null, 0);
  var tabName = "Listings - " + String(params.source || "search").slice(0, 20);
  return writeTableToSheet_(tabName, listingsToTable(data.listings || [], true));
}

function sidebarImportMonitorChanges(monitorId) {
  var apiKey = getStoredApiKey_();
  var spec = buildMonitorChangesRequest(monitorId, apiKey);
  var data = executeApiRequest_(spec, null, 0);
  return writeTableToSheet_("Monitor " + String(monitorId).trim(), monitorChangesToTable(data, monitorId, true));
}
