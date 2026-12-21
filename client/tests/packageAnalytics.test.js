import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DREAM_CLASSIFICATION_OPTIONS,
  formatPackageOrNA,
  PACKAGE_POPULATION_OPTIONS,
} from "../src/utils/placementAnalytics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-04 Package Analytics Frontend Helpers & Wiring", () => {
  test("PACKAGE_POPULATION_OPTIONS and DREAM_CLASSIFICATION_OPTIONS expose expected choices", () => {
    assert.deepEqual(
      PACKAGE_POPULATION_OPTIONS.map((o) => o.value),
      ["FINAL_PLACEMENT", "OFFER"],
    );
    assert.ok(DREAM_CLASSIFICATION_OPTIONS.some((o) => o.value === "SUPER_DREAM"));
    assert.equal(formatPackageOrNA(null), "N/A");
  });

  test("PackageAnalyticsWidget calls S9-04 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/PackageAnalyticsWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/package-analytics"));
    assert.ok(widgetSrc.includes("/analytics/package-analytics/drilldown"));
    assert.ok(widgetSrc.includes("/api/analytics/package-analytics/export"));
    assert.ok(dashboardSrc.includes("PackageAnalyticsWidget"));
  });
});
