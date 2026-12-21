import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  formatPlacementPercentage,
  PLACEMENT_ANALYTICS_TYPE_OPTIONS,
} from "../src/utils/placementAnalytics.js";

describe("S9-01 Client Placement Percentage Helpers & Dashboard Wiring", () => {
  test("formatPlacementPercentage handles valid, zero, and invalid values safely", () => {
    assert.equal(PLACEMENT_ANALYTICS_TYPE_OPTIONS.length, 6);
    assert.equal(formatPlacementPercentage(85), "85.00%");
    assert.equal(formatPlacementPercentage(33.333), "33.33%");
    assert.equal(formatPlacementPercentage(0), "0.00%");
    assert.equal(formatPlacementPercentage(NaN), "0.00%");
  });

  test("PlacementPercentageWidget and TpoDashboard are wired to /analytics/placement-percentage", () => {
    const widgetSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/tpo/components/PlacementPercentageWidget.jsx"),
      "utf8",
    );
    assert.match(widgetSrc, /\/analytics\/placement-percentage/);
    assert.match(widgetSrc, /Eligible Students/);
    assert.match(widgetSrc, /Placed Students/);

    const tpoDashSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.match(tpoDashSrc, /PlacementPercentageWidget/);
  });
});
