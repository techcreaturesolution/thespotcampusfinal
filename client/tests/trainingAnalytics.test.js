import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingAnalyticsPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");

describe("S12-10 Training Analytics UI Wiring", () => {
  it("wires TrainingAnalyticsPanel endpoints for overview, programs, batches, students, trainers, trends, and CSV export", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/analytics/overview"));
    assert.ok(src.includes("/training/analytics/programs"));
    assert.ok(src.includes("/training/analytics/batches"));
    assert.ok(src.includes("/training/analytics/students"));
    assert.ok(src.includes("/training/analytics/trainers"));
    assert.ok(src.includes("/training/analytics/trends"));
    assert.ok(src.includes("/api/training/analytics/export"));
  });

  it("mounts TrainingAnalyticsPanel in TrainingProgramManager", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingAnalyticsPanel"));
    assert.ok(mgr.includes('setMainTab("analytics")'));
  });
});
