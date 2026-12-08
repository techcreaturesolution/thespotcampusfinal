import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const histPanelPath = path.resolve("src/components/readiness/ScoreHistoryPanel.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S13-11 Score History and Tracking UI Wiring", () => {
  it("wires ScoreHistoryPanel endpoints for timeline and historical analytics", () => {
    const src = fs.readFileSync(histPanelPath, "utf8");
    assert.ok(src.includes("/readiness/history/timeline"));
    assert.ok(src.includes("/readiness/history/analytics"));
    assert.ok(src.includes("Score History & Tracking"));
  });

  it("mounts ScoreHistoryPanel in ReadinessScoreManager and StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("ScoreHistoryPanel"));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("ScoreHistoryPanel"));
  });
});
