import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-09 — Client TPO Application Management UI Wiring", () => {
  it("wires server-side filters, pagination, bulk status, shortlist, detail modal, and status timeline in TpoApplications", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../src/tpo/pages/TpoApplications.jsx"),
      "utf8",
    );

    assert.match(src, /\/application\/institution\?/);
    assert.match(src, /\/application\/institution\/\$\{appId\}/);
    assert.match(src, /\/application\/\$\{appId\}\/shortlist/);
    assert.match(src, /\/application\/bulk-status/);
    assert.match(src, /Select all visible applications/);
    assert.match(src, /Bulk Update Status/);
    assert.match(src, /ApplicationStatusTimeline/);
    assert.match(src, /No applications found in your authorized scope\./);
    assert.match(src, /No applications match current filters\./);
    assert.match(src, /Previous/);
    assert.match(src, /Next/);
  });
});
