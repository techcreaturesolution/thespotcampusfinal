import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const acadPanelPath = path.resolve("src/components/readiness/AcademicReadinessPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-03 Academic Performance Component UI Wiring", () => {
  it("wires AcademicReadinessPanel endpoints for student academic readiness and grading rules", () => {
    const src = fs.readFileSync(acadPanelPath, "utf8");
    assert.ok(src.includes("/readiness/academic/my"));
    assert.ok(src.includes("/readiness/academic/grading-rule"));
    assert.ok(src.includes("/readiness/academic/students/"));
    assert.ok(src.includes("Academic Performance Readiness"));
  });

  it("mounts AcademicReadinessPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("AcademicReadinessPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("AcademicReadinessPanel"));
  });
});
