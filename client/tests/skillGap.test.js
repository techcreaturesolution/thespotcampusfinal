import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const sgPanelPath = path.resolve("src/components/readiness/SkillGapPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-08 Skill Gap Analysis UI Wiring", () => {
  it("wires SkillGapPanel endpoints for targets, student gaps, analytics, and recommendations", () => {
    const src = fs.readFileSync(sgPanelPath, "utf8");
    assert.ok(src.includes("/readiness/skill-gap/targets"));
    assert.ok(src.includes("/readiness/skill-gap/my"));
    assert.ok(src.includes("/readiness/skill-gap/analytics"));
    assert.ok(src.includes("Skill Gap Analysis"));
    assert.ok(src.includes("Recommended Improvement Activities"));
  });

  it("mounts SkillGapPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("SkillGapPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("SkillGapPanel"));
  });
});
