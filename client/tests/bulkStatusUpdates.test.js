import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-07 — Client Bulk Status Updates UI Wiring", () => {
  it("wires PATCH /application/bulk-status, multi-select, Deselect All, status options, confirmation, and result summary in CompanyApplications", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../src/company/pages/CompanyApplications.jsx"),
      "utf8",
    );

    assert.match(src, /\/application\/bulk-status/);
    assert.match(src, /Bulk Update Status/);
    assert.match(src, /Deselect All/);
    assert.match(src, /BULK_STATUS_OPTIONS/);
    assert.match(src, /Update status for \{selectedIds\.length\} selected applications\?/);
    assert.match(src, /Updating\.\.\./);
    assert.match(src, /bulkStatusSummary/);
  });
});
