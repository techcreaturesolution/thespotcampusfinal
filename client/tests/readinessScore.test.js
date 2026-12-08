import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const managerCompPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const trainingMgrPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-01 Readiness Score Architecture UI Wiring", () => {
  it("wires ReadinessScoreManager endpoints for overview, config, and bulk recalculation", () => {
    const src = fs.readFileSync(managerCompPath, "utf8");
    assert.ok(src.includes("/readiness/overview"));
    assert.ok(src.includes("/readiness/config"));
    assert.ok(src.includes("/readiness/recalculate"));
    assert.ok(src.includes("Career Readiness Score"));
  });

  it("mounts ReadinessScoreManager in TrainingProgramManager and shows readiness card in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(trainingMgrPath, "utf8");
    assert.ok(mgr.includes("ReadinessScoreManager"));
    assert.ok(mgr.includes('setMainTab("readiness")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/readiness/my-score"));
    assert.ok(stu.includes("Career Readiness Score"));
  });
});
