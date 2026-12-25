#!/usr/bin/env node
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../src/Core.gs");

async function fetchJson(spec) {
  const res = await fetch(spec.url, {
    method: (spec.options.method || "get").toUpperCase(),
    headers: {
      ...(spec.options.headers || {}),
      "X-IE-Probe": "1",
    },
    body: spec.options.payload || undefined,
  });
  const body = await res.text();
  return core.parseApiResponse(res.status, body);
}

async function main() {
  const sourcesDoc = await fetchJson(core.buildSourcesRequest());
  const sourcesTable = core.sourcesToTable(sourcesDoc, true);
  if (sourcesTable.length < 21) {
    throw new Error(`Expected >= 20 sources + header, got ${sourcesTable.length}`);
  }

  const sampleDoc = await fetchJson(core.buildSandboxSampleRequest("zumper"));
  const sampleTable = core.listingsToTable(sampleDoc.listings || [], true);
  if (sampleTable.length < 2) {
    throw new Error("Expected >= 1 sample listing row from /v1/sandbox/sample?source=zumper");
  }

  const feedDoc = await fetchJson(core.buildFeedSampleRequest());
  const feedTable = core.feedSampleToTable(feedDoc, true);
  if (feedTable.length < 2) {
    throw new Error("Expected >= 1 diff row from /v1/feed-sample");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        sources_rows: sourcesTable.length - 1,
        sample_source: sampleDoc.source,
        sample_location: sampleDoc.location,
        sample_rows: sampleTable.length - 1,
        sample_preview_row: sampleTable[1],
        feed_sample_city: feedDoc.city,
        feed_diff_rows: feedTable.length - 1,
        feed_preview_row: feedTable[1],
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
