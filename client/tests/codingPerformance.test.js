import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const codingPanelPath = path.resolve("src/components/readiness/CodingReadinessPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-06 Coding Performance Component UI Wiring", () => {
  it("wires CodingReadinessPanel endpoints for student and coordinator views", () => {
    const src = fs.readFileSync(codingPanelPath, "utf8");
    assert.ok(src.includes("/readiness/coding/my"));
    assert.ok(src.includes("/readiness/coding/students/"));
    assert.ok(src.includes("Coding Performance Readiness"));
  });

  it("mounts CodingReadinessPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("CodingReadinessPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("CodingReadinessPanel"));
  });
});
