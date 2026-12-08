import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const intPanelPath = path.resolve("src/components/readiness/InterviewReadinessPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-07 Interview Readiness Component UI Wiring", () => {
  it("wires InterviewReadinessPanel endpoints for student and coordinator views", () => {
    const src = fs.readFileSync(intPanelPath, "utf8");
    assert.ok(src.includes("/readiness/interview/my"));
    assert.ok(src.includes("/readiness/interview/students/"));
    assert.ok(src.includes("Interview Readiness"));
  });

  it("mounts InterviewReadinessPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("InterviewReadinessPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("InterviewReadinessPanel"));
  });
});
