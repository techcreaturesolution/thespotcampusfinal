import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-07 Placement Trend Reports Frontend Wiring", () => {
  test("PlacementTrendWidget calls S9-07 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/PlacementTrendWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/placement-trends"));
    assert.ok(widgetSrc.includes("/api/analytics/placement-trends/export"));
    assert.ok(widgetSrc.includes("Placement Trend Reports"));
    assert.ok(dashboardSrc.includes("PlacementTrendWidget"));
  });
});
