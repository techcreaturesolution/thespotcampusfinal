import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-06 — Client Shortlisting & Bulk Selection UI Wiring", () => {
  it("wires individual shortlist, bulk shortlist confirmation, filters, and status timeline in CompanyApplications", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../src/company/pages/CompanyApplications.jsx"),
      "utf8",
    );

    assert.match(src, /\/application\/\$\{appId\}\/shortlist/);
    assert.match(src, /\/application\/bulk-shortlist/);
    assert.match(src, /Shortlist Selected/);
    assert.match(src, /selected applicants\?/);
    assert.match(src, /Shortlisting\.\.\./);
    assert.match(src, /Select all visible shortlistable applications/);
    assert.match(src, /statusFilter === "shortlisted"/);
    assert.match(src, /statusFilter === "withdrawn"/);
    assert.match(src, /Not Available/);
    assert.match(src, /ApplicationStatusTimeline/);
  });
});
