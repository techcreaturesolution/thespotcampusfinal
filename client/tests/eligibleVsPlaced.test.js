import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-06 Eligible vs Placed Frontend Wiring", () => {
  test("EligibleVsPlacedWidget calls S9-06 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/EligibleVsPlacedWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/eligible-vs-placed"));
    assert.ok(widgetSrc.includes("/analytics/eligible-vs-placed/drilldown"));
    assert.ok(widgetSrc.includes("/api/analytics/eligible-vs-placed/export"));
    assert.ok(widgetSrc.includes("Eligible vs Placed Analytics"));
    assert.ok(dashboardSrc.includes("EligibleVsPlacedWidget"));
  });
});
