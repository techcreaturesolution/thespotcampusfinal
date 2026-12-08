import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-10 Readiness Score Calculation UI Wiring", () => {
  it("displays recalculation queue status in ReadinessScoreManager and explainable weighted contributions in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("/readiness/calculation-status"));
    assert.ok(mgr.includes("Recalculation Queue"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("weighted_contribution"));
    assert.ok(stu.includes("included_component_count"));
  });
});
