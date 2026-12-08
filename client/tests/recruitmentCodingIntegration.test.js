import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const managerPath = path.resolve("src/tpo/components/CodingRoundManager.jsx");
const studentTestPath = path.resolve("src/student/pages/StudentCodingTest.jsx");

describe("S11-12 Recruitment Coding Integration UI Wiring", () => {
  it("wires library import, candidate assignment, outcome override, recalculation, and CSV export in CodingRoundManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("/assign-library-problems"));
    assert.ok(src.includes("/eligible-candidates"));
    assert.ok(src.includes("/candidates/assign"));
    assert.ok(src.includes("handleScheduleLifecycle"));
    assert.ok(src.includes("/override"));
    assert.ok(src.includes("/recalculate-results"));
    assert.ok(src.includes("/export?format=csv"));
  });

  it("keeps StudentCodingTest connected to recruitment coding round APIs", () => {
    const src = fs.readFileSync(studentTestPath, "utf8");
    assert.ok(src.includes("/student/overview"));
    assert.ok(src.includes("/student/start"));
    assert.ok(src.includes("/submit-solution"));
  });
});
