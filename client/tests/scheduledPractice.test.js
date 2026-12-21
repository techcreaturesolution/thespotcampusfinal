import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-03 Scheduled Practice Tests Frontend Wiring", () => {
  test("ScheduledPracticeManager is wired into TpoDashboard and CollegeDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/ScheduledPracticeManager.jsx"),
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
    assert.ok(mgrSrc.includes("/scheduled-practice"));
    assert.ok(mgrSrc.includes("/scheduled-practice/calendar"));
    assert.ok(mgrSrc.includes("/scheduled-practice/conflicts"));
    assert.ok(tpoDash.includes("ScheduledPracticeManager"));
    assert.ok(collegeDash.includes("ScheduledPracticeManager"));
  });

  test("StudentScheduledTests is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentScheduledTests.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/scheduled-practice/student/dashboard"));
    assert.ok(stuSrc.includes("/dashboard/student/preparation/take-test/"));
    assert.ok(appSrc.includes("student/preparation/scheduled-tests"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/scheduled-tests"));
  });
});
