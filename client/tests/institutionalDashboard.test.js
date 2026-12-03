import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-10 Institutional Dashboard Frontend Wiring", () => {
  test("InstitutionalAnalyticsDashboard wires /analytics/institutional-dashboard, export, refresh, retry & is mounted in CollegeDashboard", () => {
    const compSrc = fs.readFileSync(
      path.join(clientRoot, "src/college/components/InstitutionalAnalyticsDashboard.jsx"),
      "utf8",
    );
    const pageSrc = fs.readFileSync(
      path.join(clientRoot, "src/college/pages/CollegeDashboard.jsx"),
      "utf8",
    );
    assert.ok(compSrc.includes("/analytics/institutional-dashboard"));
    assert.ok(compSrc.includes("/analytics/export"));
    assert.ok(compSrc.includes("institutionalDashboard"));
    assert.ok(compSrc.includes("Executive Summary"));
    assert.ok(compSrc.includes("Eligible vs Placed Comparison"));
    assert.ok(compSrc.includes("Institutional Recruitment Funnel"));
    assert.ok(compSrc.includes("Offer Lifecycle"));
    assert.ok(compSrc.includes("Joining Status"));
    assert.ok(compSrc.includes("Placement Verification"));
    assert.ok(compSrc.includes("Package Analytics & Distribution"));
    assert.ok(compSrc.includes("Department Performance"));
    assert.ok(compSrc.includes("Company Recruitment Overview"));
    assert.ok(compSrc.includes("Historical Placement Trends"));
    assert.ok(compSrc.includes("percentage points"));
    assert.ok(compSrc.includes("Retry"));
    assert.ok(pageSrc.includes("InstitutionalAnalyticsDashboard"));
  });
});
