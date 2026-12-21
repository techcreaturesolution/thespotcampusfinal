import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-06 Section-wise Performance Frontend Wiring", () => {
  test("SectionPerformanceAnalytics is wired into TpoDashboard and CollegeDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/SectionPerformanceAnalytics.jsx"),
      "utf8",
    );
    const tpoDash = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoPracticeHubPage.jsx"),
      "utf8",
    );
    const collegeDash = fs.readFileSync(
      path.join(clientRoot, "src/college/pages/CollegeDashboard.jsx"),
      "utf8",
    );
    assert.ok(mgrSrc.includes("/section-performance/admin"));
    assert.ok(tpoDash.includes("SectionPerformanceAnalytics"));
    assert.ok(collegeDash.includes("SectionPerformanceAnalytics"));
  });

  test("StudentSectionPerformance is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentSectionPerformance.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/section-performance/student"));
    assert.ok(stuSrc.includes("/section-performance/export"));
    assert.ok(appSrc.includes("student/preparation/section-performance"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/section-performance"));
  });
});
