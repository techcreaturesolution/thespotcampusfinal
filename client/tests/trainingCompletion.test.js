import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingCompletionPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-09 Training Completion Tracking UI Wiring", () => {
  it("wires TrainingCompletionPanel endpoints for rules, dashboard, approval, and CSV export", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/progress/dashboard"));
    assert.ok(src.includes("/training/completion-rules/"));
    assert.ok(src.includes("/decision"));
    assert.ok(src.includes("training_completion_report.csv"));
  });

  it("mounts TrainingCompletionPanel in TrainingProgramManager and shows student progress in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingCompletionPanel"));
    assert.ok(mgr.includes('setMainTab("completion")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/training/progress/my-progress"));
    assert.ok(stu.includes("My Training Progress"));
  });
});
