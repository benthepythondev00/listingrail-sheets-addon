import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const core = require("../src/Core.gs");

test("sanitizeSheetCell neutralizes formula injection and collapses newlines", () => {
  assert.equal(core.sanitizeSheetCell("=IMPORTXML(\"https://evil.example\")"), "'=IMPORTXML(\"https://evil.example\")");
  assert.equal(core.sanitizeSheetCell("+1+2"), "'+1+2");
  assert.equal(core.sanitizeSheetCell("-cmd"), "'-cmd");
  assert.equal(core.sanitizeSheetCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(core.sanitizeSheetCell("4b Albany Road\r\nChorlton\r\nManchester"), "4b Albany Road, Chorlton, Manchester");
  assert.equal(core.sanitizeSheetCell(2890), 2890);
  assert.equal(core.sanitizeSheetCell(null), "");
  assert.equal(core.sanitizeSheetCell(undefined), "");
});

test("buildSourcesRequest and buildSandboxSampleRequest target listingrail.com", () => {
  const srcReq = core.buildSourcesRequest();
  assert.equal(srcReq.url, "https://listingrail.com/v1/sources");
  assert.equal(srcReq.options.method, "get");

  const sampleReq = core.buildSandboxSampleRequest("Zumper");
  assert.equal(sampleReq.url, "https://listingrail.com/v1/sandbox/sample?source=zumper");

  assert.throws(() => core.buildSandboxSampleRequest("bad/source"), /Invalid source key/);
});

test("buildSearchRequest validates params, clamps limit, and sends X-API-Key header", () => {
  assert.throws(() => core.buildSearchRequest({ source: "rightmove", location: "Manchester" }, ""), /API key is not set/);
  assert.throws(() => core.buildSearchRequest({ source: "rightmove", location: "" }, "re_test123"), /location/);
  assert.throws(() => core.buildSearchRequest({ source: "rightmove", location: "Manchester", type: "lease" }, "re_test123"), /sale.*rent/);

  const req = core.buildSearchRequest(
    {
      source: "Rightmove",
      location: "Manchester",
      type: "rent",
      limit: 999,
      minPrice: 1200,
      maxPrice: 2500,
      minBeds: 2,
    },
    "re_test_key_123"
  );
  assert.equal(req.url, "https://listingrail.com/v1/listings/search");
  assert.equal(req.options.method, "post");
  assert.equal(req.options.headers["X-API-Key"], "re_test_key_123");
  const payload = JSON.parse(req.options.payload);
  assert.deepEqual(payload, {
    source: "rightmove",
    location: "Manchester",
    type: "rent",
    limit: 500,
    minPrice: 1200,
    maxPrice: 2500,
    minBeds: 2,
  });
});

test("buildMonitorChangesRequest validates positive integer monitor ID", () => {
  assert.throws(() => core.buildMonitorChangesRequest("abc", "re_test"), /positive integer/);
  const req = core.buildMonitorChangesRequest(42, "re_test");
  assert.equal(req.url, "https://listingrail.com/v1/monitors/42/changes");
  assert.equal(req.options.headers["X-API-Key"], "re_test");
});

test("parseApiResponse surfaces clear messages for 400, 401, 402, 429, 502", () => {
  assert.deepEqual(core.parseApiResponse(200, "{\"ok\":true}"), { ok: true });
  assert.throws(() => core.parseApiResponse(400, "{\"detail\":\"unknown_location\"}"), /0 credits charged.*unknown_location/);
  assert.throws(() => core.parseApiResponse(401, "{}"), /Authentication failed/);
  assert.throws(() => core.parseApiResponse(402, "{}"), /listingrail\.com\/feeds\//);
  assert.throws(() => core.parseApiResponse(429, "{}"), /Rate limit/);
  assert.throws(() => core.parseApiResponse(502, "{}"), /0 credits charged/);
});

test("listingsToTable maps normalized listing objects to 15-column grid", () => {
  const rows = core.listingsToTable([
    {
      id: "58575010",
      source: "zumper",
      property_type: "Apartment",
      price: 2890,
      currency: "USD",
      price_period: "month",
      beds: 1,
      baths: 1,
      area: 650,
      area_unit: "sqft",
      address: "=149 New Montgomery St",
      city: "San Francisco",
      region: "CA",
      postal_code: "94105",
      url: "https://www.zumper.com/example",
    },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].length, 15);
  assert.equal(rows[1][0], "58575010");
  assert.equal(rows[1][3], 2890);
  assert.equal(rows[1][10], "'=149 New Montgomery St");
});

test("sourcesToTable and feedSampleToTable map live API shapes cleanly", () => {
  const sTable = core.sourcesToTable({
    sources: [
      {
        source: "rightmove",
        countries: ["GB"],
        kinds: ["sale", "rent"],
        filters: ["minPrice", "maxPrice", "minBeds"],
        details: false,
        credits_per_row: 1,
        location: "UK city or postcode",
      },
    ],
  });
  assert.equal(sTable.length, 2);
  assert.equal(sTable[1][0], "rightmove");
  assert.equal(sTable[1][1], "GB");
  assert.equal(sTable[1][2], "sale, rent");

  const fTable = core.feedSampleToTable({
    city: "Manchester",
    monitors: [
      {
        monitor_id: 1,
        source: "rightmove",
        location: "Manchester",
        checked_at: "2026-12-25T06:20:22Z",
        new: [{ id: "101", address: "Redland Ave", postal_code: "M1", beds: 3, price: 380000, url: "https://example.com/101" }],
        price_changed: [{ id: "102", address: "Oak St", old_price: 300000, new_price: 285000, url: "https://example.com/102" }],
        removed: [{ id: "103", address: "Pine Rd", price: 250000, url: "https://example.com/103" }],
      },
    ],
  });
  assert.equal(fTable.length, 4);
  assert.equal(fTable[1][0], "new");
  assert.equal(fTable[2][0], "price_changed");
  assert.equal(fTable[2][10], 300000);
  assert.equal(fTable[2][11], 285000);
  assert.equal(fTable[3][0], "removed");
});

test("appsscript.json and marketplace/store-listing.json maintain strict 3-place scope parity and @OnlyCurrentDoc", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "appsscript.json"), "utf8"));
  const store = JSON.parse(fs.readFileSync(path.join(repoRoot, "marketplace/store-listing.json"), "utf8"));
  const codeGs = fs.readFileSync(path.join(repoRoot, "src/Code.gs"), "utf8");

  assert.equal(manifest.runtimeVersion, "V8");
  assert.deepEqual(manifest.oauthScopes, store.oauthScopes);
  assert.deepEqual(manifest.urlFetchWhitelist, ["https://listingrail.com/"]);
  assert.deepEqual(store.urlFetchWhitelist, manifest.urlFetchWhitelist);
  assert.ok(manifest.oauthScopes.includes("https://www.googleapis.com/auth/spreadsheets.currentonly"));
  assert.ok(!manifest.oauthScopes.includes("https://www.googleapis.com/auth/spreadsheets"), "Must not request broad spreadsheets scope");
  assert.ok(!manifest.oauthScopes.includes("https://www.googleapis.com/auth/drive"), "Must not request broad Drive scope");
  assert.ok(codeGs.includes("@OnlyCurrentDoc"), "Code.gs must declare @OnlyCurrentDoc");

  for (const scope of manifest.oauthScopes) {
    assert.ok(store.scopeJustifications[scope], `Missing reviewer justification for scope ${scope}`);
  }
});
