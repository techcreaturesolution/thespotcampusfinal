import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEPARTMENT_SORT_OPTIONS,
  formatPackageOrNA,
} from "../src/utils/placementAnalytics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-02 Department-wise Reports Frontend Helpers & Wiring", () => {
  test("formatPackageOrNA returns N/A for null/undefined/NaN and formatted INR for valid numbers", () => {
    assert.equal(formatPackageOrNA(null), "N/A");
    assert.equal(formatPackageOrNA(undefined), "N/A");
    assert.equal(formatPackageOrNA(Number.NaN), "N/A");
    const formatted = formatPackageOrNA(850000);
    assert.ok(formatted.includes("8,50,000"));
    assert.ok(formatted.includes("₹") || formatted.includes("INR"));
  });

  test("DEPARTMENT_SORT_OPTIONS exposes expected sort keys", () => {
    const keys = DEPARTMENT_SORT_OPTIONS.map((o) => o.value);
    assert.ok(keys.includes("placement_percentage"));
    assert.ok(keys.includes("placed_students"));
    assert.ok(keys.includes("average_package"));
    assert.ok(keys.includes("department_name"));
  });

  test("DepartmentReportsWidget calls S9-02 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/DepartmentReportsWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/department-wise"));
    assert.ok(widgetSrc.includes("/api/analytics/department-wise/export"));
    assert.ok(dashboardSrc.includes("DepartmentReportsWidget"));
  });
});
