import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-09 Student Improvement Reports Frontend Wiring", () => {
  test("StudentImprovementReports is wired into App.jsx and PreparationDashboard.jsx", () => {
    const repSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentImprovementReports.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(repSrc.includes("/improvement-reports/student"));
    assert.ok(repSrc.includes("/improvement-reports/student/export"));
    assert.ok(appSrc.includes("student/preparation/improvement-reports"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/improvement-reports"));
  });
});
