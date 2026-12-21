import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-07 Assignment Management Frontend Wiring", () => {
  test("AssignmentManager is wired into TpoDashboard, CollegeDashboard, and EvaluatorDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/AssignmentManager.jsx"),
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
    const evalDash = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/EvaluatorDashboard.jsx"),
      "utf8",
    );
    assert.ok(mgrSrc.includes("/assignments"));
    assert.ok(tpoDash.includes("AssignmentManager"));
    assert.ok(collegeDash.includes("AssignmentManager"));
    assert.ok(evalDash.includes("/assignments/evaluator/queue"));
  });

  test("StudentAssignments is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentAssignments.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/assignments/student/dashboard"));
    assert.ok(stuSrc.includes("/assignments/student/"));
    assert.ok(appSrc.includes("student/preparation/assignments"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/assignments"));
  });
});
