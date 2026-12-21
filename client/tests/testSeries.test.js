import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-02 Test Series Management Frontend Wiring", () => {
  test("TestSeriesManager is wired into TpoDashboard and CollegeDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/TestSeriesManager.jsx"),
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
    assert.ok(mgrSrc.includes("/test-series"));
    assert.ok(mgrSrc.includes("Bulk Enroll Students"));
    assert.ok(tpoDash.includes("TestSeriesManager"));
    assert.ok(collegeDash.includes("TestSeriesManager"));
  });

  test("StudentTestSeries is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentTestSeries.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/test-series/student/dashboard"));
    assert.ok(stuSrc.includes("/dashboard/student/preparation/take-test/"));
    assert.ok(appSrc.includes("student/preparation/test-series"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/test-series"));
  });
});
