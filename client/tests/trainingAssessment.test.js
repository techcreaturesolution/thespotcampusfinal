import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingAssessmentPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-07 Training Assessments UI Wiring", () => {
  it("wires TrainingAssessmentPanel endpoints for creation, questions, batch assignment, publishing, and analytics", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/assessments"));
    assert.ok(src.includes("/training/assessments/analytics"));
    assert.ok(src.includes("/questions"));
    assert.ok(src.includes("/assign"));
    assert.ok(src.includes("publish-results"));
  });

  it("mounts TrainingAssessmentPanel in TrainingProgramManager and shows training assessments in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingAssessmentPanel"));
    assert.ok(mgr.includes('setMainTab("assessments")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/training/assessments/student"));
    assert.ok(stu.includes("My Training Assessments"));
    assert.ok(stu.includes("/training/assessments/${exam._id}/start"));
    assert.ok(stu.includes("/training/assessments/attempts/${activeAssessmentAttempt.attempt._id}/submit"));
  });
});
