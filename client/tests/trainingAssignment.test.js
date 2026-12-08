import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingAssignmentPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-06 Training Assignments UI Wiring", () => {
  it("wires TrainingAssignmentPanel endpoints for creation, distribution, submission review, evaluation, and analytics", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/assignments?module_scope=TRAINING"));
    assert.ok(src.includes("/assignments/training/analytics"));
    assert.ok(src.includes("/distribute/preview"));
    assert.ok(src.includes("/distribute"));
    assert.ok(src.includes("/submissions"));
    assert.ok(src.includes("/evaluate"));
    assert.ok(src.includes('"publish-results"'));
  });

  it("mounts TrainingAssignmentPanel in TrainingProgramManager and shows training assignments in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingAssignmentPanel"));
    assert.ok(mgr.includes('setMainTab("assignments")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/assignments/student/dashboard?module_scope=TRAINING"));
    assert.ok(stu.includes("My Training Assignments"));
    assert.ok(stu.includes("/assignments/student/${activeAssignment._id}/submit"));
  });
});
