import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COMPANY_RECRUITMENT_FUNNEL_STEPS,
  COMPANY_SORT_OPTIONS,
  formatPackageOrNA,
} from "../src/utils/placementAnalytics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-03 Company-wise Recruitment Frontend Helpers & Wiring", () => {
  test("COMPANY_SORT_OPTIONS and COMPANY_RECRUITMENT_FUNNEL_STEPS expose expected keys", () => {
    const sortKeys = COMPANY_SORT_OPTIONS.map((o) => o.value);
    assert.ok(sortKeys.includes("placed_students"));
    assert.ok(sortKeys.includes("applicants"));
    assert.ok(sortKeys.includes("application_to_placement_percentage"));
    assert.ok(sortKeys.includes("average_package"));

    const funnelKeys = COMPANY_RECRUITMENT_FUNNEL_STEPS.map((s) => s.key);
    assert.deepEqual(funnelKeys, [
      "applications",
      "eligible_students",
      "participated_students",
      "selected_students",
      "offers",
      "accepted_students",
      "joined_students",
      "placed_students",
    ]);
    assert.equal(formatPackageOrNA(null), "N/A");
  });

  test("CompanyRecruitmentWidget calls S9-03 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/CompanyRecruitmentWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/company-wise-recruitment"));
    assert.ok(widgetSrc.includes("/api/analytics/company-wise-recruitment/export"));
    assert.ok(dashboardSrc.includes("CompanyRecruitmentWidget"));
  });
});
