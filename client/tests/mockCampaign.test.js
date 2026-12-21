import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-05 Mock Placement Campaigns Frontend Wiring", () => {
  test("MockCampaignManager is wired into TpoDashboard, CollegeDashboard, and EvaluatorDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/MockCampaignManager.jsx"),
      "utf8",
    );
    const tpoDash = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoMockPlacementPage.jsx"),
      "utf8",
    );
    const collegeDash = fs.readFileSync(
      path.join(clientRoot, "src/college/pages/CollegeDashboard.jsx"),
      "utf8",
    );
    const evalDash = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/EvaluatorDashboard.jsx"),
      "utf8",
    );
    assert.ok(mgrSrc.includes("/mock-campaigns"));
    assert.ok(mgrSrc.includes("Simulated Practice Only"));
    assert.ok(tpoDash.includes("MockCampaignManager"));
    assert.ok(collegeDash.includes("MockCampaignManager"));
    assert.ok(evalDash.includes("/mock-campaigns/evaluator/assignments"));
  });

  test("StudentMockCampaigns is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentMockCampaigns.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/mock-campaigns/student/dashboard"));
    assert.ok(stuSrc.includes("/mock-campaigns/student/"));
    assert.ok(appSrc.includes("student/preparation/mock-campaigns"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/mock-campaigns"));
  });
});
