/**
 * Listingrail for Google Sheets — Core request builders and table normalizers.
 *
 * Pure ES5/V8-compatible JavaScript with zero external dependencies. Runs inside
 * Google Apps Script V8 as global symbols and exports via module.exports in Node.js
 * for automated testing and live API verification.
 *
 * Docs & Managed B2B Data Feeds: https://listingrail.com/feeds/
 */

var LISTINGRAIL_API_BASE = "https://listingrail.com";
var LISTINGRAIL_FEEDS_URL = "https://listingrail.com/feeds/";
var LISTINGRAIL_KEY_URL = "https://listingrail.com/#key";
var LISTINGRAIL_DOCS_URL = "https://listingrail.com/docs/";
var LISTINGRAIL_USER_AGENT = "listingrail-sheets-addon/1.0.0";

var LISTING_COLUMNS = [
  "id",
  "source",
  "property_type",
  "price",
  "currency",
  "price_period",
  "beds",
  "baths",
  "area",
  "area_unit",
  "address",
  "city",
  "region",
  "postal_code",
  "url"
];

var SOURCE_COLUMNS = [
  "source",
  "countries",
  "kinds",
  "filters",
  "details",
  "credits_per_row",
  "location_hint"
];

var FEED_CHANGE_COLUMNS = [
  "change_type",
  "monitor_id",
  "source",
  "location",
  "checked_at",
  "id",
  "address",
  "postal_code",
  "beds",
  "price",
  "old_price",
  "new_price",
  "url"
];

/**
 * Sanitize untrusted string values before writing into spreadsheet cells.
 * Prevents spreadsheet formula injection (CSV/Sheets DDE injection) on leading
 * '=', '+', '-', '@', tab, or carriage-return characters, and collapses newlines.
 */
function sanitizeSheetCell(value) {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return isFinite(value) ? value : "";
  }
  if (typeof value === "boolean") {
    return value;
  }
  var text = String(value).replace(/[\r\n]+/g, ", ").trim();
  if (!text) {
    return "";
  }
  var first = text.charAt(0);
  if (first === "=" || first === "+" || first === "-" || first === "@" || first === "\t") {
    return "'" + text;
  }
  return text;
}

/**
 * Clamp and validate integer bounds.
 */
function parseOptionalNumber(raw) {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }
  var num = Number(raw);
  if (!isFinite(num) || num < 0) {
    return null;
  }
  return num;
}

/**
 * Build UrlFetchApp request spec for GET /v1/sources (keyless).
 */
function buildSourcesRequest() {
  return {
    url: LISTINGRAIL_API_BASE + "/v1/sources",
    options: {
      method: "get",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "User-Agent": LISTINGRAIL_USER_AGENT
      }
    }
  };
}

/**
 * Build UrlFetchApp request spec for GET /v1/sandbox/sample?source=... (keyless).
 */
function buildSandboxSampleRequest(source) {
  var cleanSource = String(source || "zumper").trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(cleanSource)) {
    throw new Error("Invalid source key: " + cleanSource + ". Run LISTINGRAIL_SOURCES() to list valid portal keys.");
  }
  return {
    url: LISTINGRAIL_API_BASE + "/v1/sandbox/sample?source=" + encodeURIComponent(cleanSource),
    options: {
      method: "get",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "User-Agent": LISTINGRAIL_USER_AGENT
      }
    }
  };
}

/**
 * Build UrlFetchApp request spec for GET /v1/feed-sample (keyless daily Manchester diff).
 */
function buildFeedSampleRequest() {
  return {
    url: LISTINGRAIL_API_BASE + "/v1/feed-sample",
    options: {
      method: "get",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "User-Agent": LISTINGRAIL_USER_AGENT
      }
    }
  };
}

/**
 * Build UrlFetchApp request spec for POST /v1/listings/search (BYOK).
 */
function buildSearchRequest(params, apiKey) {
  var key = String(apiKey || "").trim();
  if (!key) {
    throw new Error(
      "Listingrail API key is not set. Open Extensions > Listingrail Data Feeds > Set / Clear API Key, or get a free 250-credit key at " +
      LISTINGRAIL_KEY_URL
    );
  }
  var source = String((params && params.source) || "").trim().toLowerCase();
  var location = String((params && params.location) || "").trim();
  if (!source || !/^[a-z0-9-]+$/.test(source)) {
    throw new Error("Parameter 'source' is required (e.g. 'rightmove', 'zillow', 'zumper').");
  }
  if (!location) {
    throw new Error("Parameter 'location' is required (e.g. 'Manchester' or 'Austin, TX').");
  }

  var body = {
    source: source,
    location: location
  };

  var listingType = String((params && params.type) || "").trim().toLowerCase();
  if (listingType) {
    if (listingType !== "sale" && listingType !== "rent") {
      throw new Error("Parameter 'type' must be 'sale' or 'rent'.");
    }
    body.type = listingType;
  }

  var rawLimit = params && params.limit !== undefined && params.limit !== "" ? Number(params.limit) : 25;
  if (!isFinite(rawLimit) || rawLimit < 1) {
    rawLimit = 25;
  }
  body.limit = Math.min(500, Math.max(1, Math.floor(rawLimit)));

  var minPrice = parseOptionalNumber(params && params.minPrice);
  var maxPrice = parseOptionalNumber(params && params.maxPrice);
  var minBeds = parseOptionalNumber(params && params.minBeds);
  if (minPrice !== null) body.minPrice = minPrice;
  if (maxPrice !== null) body.maxPrice = maxPrice;
  if (minBeds !== null) body.minBeds = minBeds;

  return {
    url: LISTINGRAIL_API_BASE + "/v1/listings/search",
    options: {
      method: "post",
      contentType: "application/json",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "X-API-Key": key,
        "User-Agent": LISTINGRAIL_USER_AGENT
      },
      payload: JSON.stringify(body)
    }
  };
}

/**
 * Build UrlFetchApp request spec for GET /v1/monitors/{id}/changes (BYOK).
 */
function buildMonitorChangesRequest(monitorId, apiKey) {
  var key = String(apiKey || "").trim();
  if (!key) {
    throw new Error("Listingrail API key is required for monitor diffs. Set your key in the Listingrail sidebar.");
  }
  var cleanId = String(monitorId || "").trim();
  if (!/^[0-9]+$/.test(cleanId)) {
    throw new Error("Parameter 'monitorId' must be a positive integer.");
  }
  return {
    url: LISTINGRAIL_API_BASE + "/v1/monitors/" + encodeURIComponent(cleanId) + "/changes",
    options: {
      method: "get",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "X-API-Key": key,
        "User-Agent": LISTINGRAIL_USER_AGENT
      }
    }
  };
}

/**
 * Build UrlFetchApp request spec for GET /v1/account (BYOK).
 */
function buildAccountRequest(apiKey) {
  var key = String(apiKey || "").trim();
  if (!key) {
    throw new Error("Listingrail API key is not configured.");
  }
  return {
    url: LISTINGRAIL_API_BASE + "/v1/account",
    options: {
      method: "get",
      muteHttpExceptions: true,
      headers: {
        Accept: "application/json",
        "X-API-Key": key,
        "User-Agent": LISTINGRAIL_USER_AGENT
      }
    }
  };
}

/**
 * Parse and validate an HTTP response from Listingrail API.
 */
function parseApiResponse(statusCode, bodyText) {
  var parsed = null;
  if (bodyText) {
    try {
      parsed = JSON.parse(bodyText);
    } catch (e) {
      parsed = null;
    }
  }

  if (statusCode >= 200 && statusCode < 300) {
    if (parsed === null) {
      throw new Error("Listingrail returned non-JSON response (HTTP " + statusCode + ").");
    }
    return parsed;
  }

  var detail = (parsed && (parsed.detail || parsed.message || (parsed.error && parsed.error.message))) || "";
  if (statusCode === 400) {
    throw new Error("Invalid search request (400, 0 credits charged): " + (detail || "Check source and location."));
  }
  if (statusCode === 401 || statusCode === 403) {
    throw new Error("Authentication failed (" + statusCode + "): Check your Listingrail API key at " + LISTINGRAIL_KEY_URL);
  }
  if (statusCode === 402) {
    throw new Error(
      "Listingrail credits exhausted (402). Upgrade to a Starter, Growth, or Managed Data Feed plan at " +
      LISTINGRAIL_FEEDS_URL
    );
  }
  if (statusCode === 404) {
    throw new Error("Resource not found (404): " + (detail || "Check the requested monitor or source ID."));
  }
  if (statusCode === 429) {
    throw new Error("Rate limit reached (429). Wait a few seconds and retry.");
  }
  if (statusCode === 502 || statusCode === 503 || statusCode === 504) {
    throw new Error("Upstream portal temporarily unavailable (" + statusCode + ", 0 credits charged). Retry shortly.");
  }
  throw new Error("Listingrail API error (HTTP " + statusCode + "): " + (detail || "Unexpected error."));
}

/**
 * Convert an array of normalized Listingrail listing objects to a 2D spreadsheet grid.
 */
function listingsToTable(listings, includeHeader) {
  var rows = [];
  if (includeHeader !== false) {
    rows.push(LISTING_COLUMNS.slice());
  }
  var items = Array.isArray(listings) ? listings : [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i] || {};
    rows.push([
      sanitizeSheetCell(item.id),
      sanitizeSheetCell(item.source),
      sanitizeSheetCell(item.property_type),
      sanitizeSheetCell(item.price),
      sanitizeSheetCell(item.currency),
      sanitizeSheetCell(item.price_period),
      sanitizeSheetCell(item.beds),
      sanitizeSheetCell(item.baths),
      sanitizeSheetCell(item.area),
      sanitizeSheetCell(item.area_unit),
      sanitizeSheetCell(item.address),
      sanitizeSheetCell(item.city),
      sanitizeSheetCell(item.region),
      sanitizeSheetCell(item.postal_code),
      sanitizeSheetCell(item.url)
    ]);
  }
  return rows;
}

/**
 * Convert /v1/sources payload to a 2D spreadsheet grid.
 */
function sourcesToTable(sourcesDoc, includeHeader) {
  var rows = [];
  if (includeHeader !== false) {
    rows.push(SOURCE_COLUMNS.slice());
  }
  var list = Array.isArray(sourcesDoc) ? sourcesDoc : (sourcesDoc && Array.isArray(sourcesDoc.sources) ? sourcesDoc.sources : []);
  for (var i = 0; i < list.length; i++) {
    var s = list[i] || {};
    rows.push([
      sanitizeSheetCell(s.source),
      sanitizeSheetCell(Array.isArray(s.countries) ? s.countries.join(", ") : s.countries),
      sanitizeSheetCell(Array.isArray(s.kinds) ? s.kinds.join(", ") : s.kinds),
      sanitizeSheetCell(Array.isArray(s.filters) ? s.filters.join(", ") : s.filters),
      Boolean(s.details),
      sanitizeSheetCell(s.credits_per_row !== undefined ? s.credits_per_row : 1),
      sanitizeSheetCell(s.location)
    ]);
  }
  return rows;
}

/**
 * Push diff rows for a single monitor payload into target rows array.
 */
function appendMonitorDiffRows_(rows, monitor, fallbackId) {
  var monitorId = monitor.monitor_id !== undefined ? monitor.monitor_id : fallbackId;
  var source = monitor.source || "";
  var location = monitor.location || "";
  var checkedAt = monitor.checked_at || "";

  var buckets = [
    { key: "new", label: "new" },
    { key: "price_changed", label: "price_changed" },
    { key: "removed", label: "removed" }
  ];

  for (var b = 0; b < buckets.length; b++) {
    var items = Array.isArray(monitor[buckets[b].key]) ? monitor[buckets[b].key] : [];
    for (var j = 0; j < items.length; j++) {
      var r = items[j] || {};
      rows.push([
        buckets[b].label,
        sanitizeSheetCell(monitorId),
        sanitizeSheetCell(source),
        sanitizeSheetCell(location),
        sanitizeSheetCell(checkedAt),
        sanitizeSheetCell(r.id),
        sanitizeSheetCell(r.address),
        sanitizeSheetCell(r.postal_code),
        sanitizeSheetCell(r.beds),
        sanitizeSheetCell(r.price !== undefined ? r.price : r.new_price),
        sanitizeSheetCell(r.old_price),
        sanitizeSheetCell(r.new_price),
        sanitizeSheetCell(r.url)
      ]);
    }
  }
}

/**
 * Convert /v1/feed-sample payload into a unified 2D spreadsheet diff grid.
 */
function feedSampleToTable(feedDoc, includeHeader) {
  var rows = [];
  if (includeHeader !== false) {
    rows.push(FEED_CHANGE_COLUMNS.slice());
  }
  var monitors = (feedDoc && Array.isArray(feedDoc.monitors)) ? feedDoc.monitors : [];
  for (var i = 0; i < monitors.length; i++) {
    appendMonitorDiffRows_(rows, monitors[i] || {}, i + 1);
  }
  return rows;
}

/**
 * Convert /v1/monitors/{id}/changes payload into a unified 2D spreadsheet diff grid.
 */
function monitorChangesToTable(changesDoc, monitorId, includeHeader) {
  var rows = [];
  if (includeHeader !== false) {
    rows.push(FEED_CHANGE_COLUMNS.slice());
  }
  if (changesDoc && typeof changesDoc === "object") {
    appendMonitorDiffRows_(rows, changesDoc, monitorId);
  }
  return rows;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    LISTINGRAIL_API_BASE: LISTINGRAIL_API_BASE,
    LISTINGRAIL_FEEDS_URL: LISTINGRAIL_FEEDS_URL,
    LISTINGRAIL_KEY_URL: LISTINGRAIL_KEY_URL,
    LISTINGRAIL_DOCS_URL: LISTINGRAIL_DOCS_URL,
    LISTING_COLUMNS: LISTING_COLUMNS,
    SOURCE_COLUMNS: SOURCE_COLUMNS,
    FEED_CHANGE_COLUMNS: FEED_CHANGE_COLUMNS,
    sanitizeSheetCell: sanitizeSheetCell,
    buildSourcesRequest: buildSourcesRequest,
    buildSandboxSampleRequest: buildSandboxSampleRequest,
    buildFeedSampleRequest: buildFeedSampleRequest,
    buildSearchRequest: buildSearchRequest,
    buildMonitorChangesRequest: buildMonitorChangesRequest,
    buildAccountRequest: buildAccountRequest,
    parseApiResponse: parseApiResponse,
    listingsToTable: listingsToTable,
    sourcesToTable: sourcesToTable,
    feedSampleToTable: feedSampleToTable,
    monitorChangesToTable: monitorChangesToTable
  };
}
