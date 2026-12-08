import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const techPanelPath = path.resolve("src/components/readiness/TechnicalReadinessPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-04 Technical Skills Component UI Wiring", () => {
  it("wires TechnicalReadinessPanel endpoints and verified vs self-declared skills display", () => {
    const src = fs.readFileSync(techPanelPath, "utf8");
    assert.ok(src.includes("/readiness/technical/my"));
    assert.ok(src.includes("/readiness/technical/students/"));
    assert.ok(src.includes("Technical Skills Readiness"));
    assert.ok(src.includes("Verified Languages:"));
    assert.ok(src.includes("Self-Declared Skills (Unverified):"));
  });

  it("mounts TechnicalReadinessPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("TechnicalReadinessPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("TechnicalReadinessPanel"));
  });
});
