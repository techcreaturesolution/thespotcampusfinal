import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingCalendarPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-11 Training Calendar UI Wiring", () => {
  it("wires TrainingCalendarPanel endpoints and Day/Week/Month/Agenda views", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/calendar/events"));
    assert.ok(src.includes('"day"'));
    assert.ok(src.includes('"week"'));
    assert.ok(src.includes('"month"'));
    assert.ok(src.includes('"agenda"'));
  });

  it("mounts TrainingCalendarPanel in TrainingProgramManager and shows student calendar in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingCalendarPanel"));
    assert.ok(mgr.includes('setMainTab("calendar")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/training/calendar/my-calendar"));
    assert.ok(stu.includes("My Training Calendar"));
  });
});
