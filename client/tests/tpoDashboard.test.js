import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-09 TPO Dashboard Frontend Command Center Wiring", () => {
  test("TpoAnalyticsCommandCenter wires /analytics/tpo-dashboard, global filters, refresh, retry & is mounted in TpoDashboard", () => {
    const centerSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/TpoAnalyticsCommandCenter.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoDashboard.jsx"),
      "utf8",
    );
    assert.ok(centerSrc.includes("/analytics/tpo-dashboard"));
    assert.ok(centerSrc.includes("useSearchParams"));
    assert.ok(centerSrc.includes("Refresh"));
    assert.ok(centerSrc.includes("Retry"));
    assert.ok(centerSrc.includes("Offer Lifecycle"));
    assert.ok(centerSrc.includes("Joining Status"));
    assert.ok(dashboardSrc.includes("TpoAnalyticsCommandCenter"));
  });
});
