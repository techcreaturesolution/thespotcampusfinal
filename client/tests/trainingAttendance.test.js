import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingAttendancePanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-05 Training Attendance UI Wiring", () => {
  it("wires TrainingAttendancePanel endpoints for roster, submission, corrections, summary, and CSV export", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/attendance"));
    assert.ok(src.includes("/corrections"));
    assert.ok(src.includes("/attendance/summary"));
    assert.ok(src.includes("/attendance/export?format=csv"));
  });

  it("mounts TrainingAttendancePanel in TrainingProgramManager and shows attendance in StudentTrainingDashboard", () => {
    const mgrSrc = fs.readFileSync(managerPath, "utf8");
    const stSrc = fs.readFileSync(studentPath, "utf8");
    assert.ok(mgrSrc.includes("TrainingAttendancePanel"));
    assert.ok(mgrSrc.includes('setMainTab("attendance")'));
    assert.ok(stSrc.includes("My Training Attendance"));
    assert.ok(stSrc.includes("/attendance"));
  });
});
