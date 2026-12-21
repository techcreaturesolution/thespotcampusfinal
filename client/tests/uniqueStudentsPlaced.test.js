import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S9-05 Unique Students Placed Frontend Wiring", () => {
  test("UniqueStudentsPlacedWidget calls S9-05 endpoints and is mounted in TpoDashboard", () => {
    const widgetSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/UniqueStudentsPlacedWidget.jsx"),
      "utf8",
    );
    const dashboardSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoAnalyticsPage.jsx"),
      "utf8",
    );
    assert.ok(widgetSrc.includes("/analytics/unique-students-placed"));
    assert.ok(widgetSrc.includes("/api/analytics/unique-students-placed/export"));
    assert.ok(widgetSrc.includes("Unique Students Placed"));
    assert.ok(dashboardSrc.includes("UniqueStudentsPlacedWidget"));
  });
});
