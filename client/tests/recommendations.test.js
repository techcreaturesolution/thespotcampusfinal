import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const recPanelPath = path.resolve("src/components/readiness/RecommendationsPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-09 Improvement Recommendations UI Wiring", () => {
  it("wires RecommendationsPanel endpoints for student list, status, verify, and analytics", () => {
    const src = fs.readFileSync(recPanelPath, "utf8");
    assert.ok(src.includes("/readiness/recommendations/my"));
    assert.ok(src.includes("/readiness/recommendations/analytics"));
    assert.ok(src.includes("/verify"));
    assert.ok(src.includes("Improvement Recommendations"));
  });

  it("mounts RecommendationsPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("RecommendationsPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("RecommendationsPanel"));
  });
});
