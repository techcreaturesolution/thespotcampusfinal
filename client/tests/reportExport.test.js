import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  EXPORT_FORMAT_OPTIONS,
  EXPORT_REPORT_TYPES,
} from "../src/utils/placementAnalytics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-08 Exportable Reports Frontend Helpers & Wiring", () => {
  test("EXPORT_REPORT_TYPES covers all 7 S9 reports plus institutionalDashboard and EXPORT_FORMAT_OPTIONS supports csv, xlsx, and pdf", () => {
    assert.equal(EXPORT_REPORT_TYPES.length, 8);
    assert.ok(EXPORT_REPORT_TYPES.some((r) => r.value === "institutionalDashboard"));
    assert.deepEqual(
      EXPORT_FORMAT_OPTIONS.map((f) => f.value),
      ["csv", "xlsx", "pdf"],
    );
  });

  test("ExportReportsBar calls /analytics/export with blob response, full filter sync & is mounted in TpoDashboard", () => {
    const barSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/ExportReportsBar.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(barSrc.includes("/analytics/export"));
    assert.ok(barSrc.includes('responseType: "blob"'));
    assert.ok(barSrc.includes("disabled={downloading}"));
    assert.ok(barSrc.includes("sharedFilters"));
    assert.ok(barSrc.includes("department_id"));
    assert.ok(barSrc.includes("verification_status"));
    assert.ok(dashboardSrc.includes("ExportReportsBar"));
  });
});
