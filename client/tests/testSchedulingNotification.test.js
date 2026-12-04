import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-10 Test Scheduling Notifications Frontend Wiring", () => {
  test("StudentScheduledTests wires student notification preferences", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentScheduledTests.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/test-notifications/student/preferences"));
    assert.ok(stuSrc.includes("Notification Preferences"));
  });
});
