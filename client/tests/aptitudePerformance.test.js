import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const aptPanelPath = path.resolve("src/components/readiness/AptitudeReadinessPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-05 Aptitude Performance Component UI Wiring", () => {
  it("wires AptitudeReadinessPanel endpoints for student and coordinator views", () => {
    const src = fs.readFileSync(aptPanelPath, "utf8");
    assert.ok(src.includes("/readiness/aptitude/my"));
    assert.ok(src.includes("/readiness/aptitude/students/"));
    assert.ok(src.includes("Aptitude Performance Readiness"));
  });

  it("mounts AptitudeReadinessPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("AptitudeReadinessPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("AptitudeReadinessPanel"));
  });
});
