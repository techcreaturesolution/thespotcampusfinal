import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-11 Student Practice History Frontend Wiring", () => {
  test("StudentPracticeHistory is wired into App.jsx and PreparationDashboard.jsx", () => {
    const histSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentPracticeHistory.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(histSrc.includes("/practice-history/student"));
    assert.ok(histSrc.includes("/practice-history/student/export"));
    assert.ok(appSrc.includes("student/preparation/practice-history"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/practice-history"));
  });
});
