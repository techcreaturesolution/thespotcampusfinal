import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-08 Student Practice Dashboard Frontend Wiring", () => {
  test("StudentPracticeDashboard is wired into App.jsx and PreparationDashboard.jsx", () => {
    const dashSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentPracticeDashboard.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(dashSrc.includes("/student-practice/dashboard"));
    assert.ok(dashSrc.includes("Continue Practice"));
    assert.ok(dashSrc.includes("Performance Snapshot"));
    assert.ok(appSrc.includes("student/preparation/practice-dashboard"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/practice-dashboard"));
  });
});
