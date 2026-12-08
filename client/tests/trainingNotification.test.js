import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainingNotificationPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-12 Training Notifications UI Wiring", () => {
  it("wires TrainingNotificationPanel endpoints for inbox, preferences, announcements, templates, and delivery", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/notifications"));
    assert.ok(src.includes("/training/notifications/preferences"));
    assert.ok(src.includes("/training/notifications/announcements"));
    assert.ok(src.includes("/training/notifications/templates"));
    assert.ok(src.includes("/training/notifications/delivery-status"));
  });

  it("mounts TrainingNotificationPanel in TrainingProgramManager and shows student notifications in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("TrainingNotificationPanel"));
    assert.ok(mgr.includes('setMainTab("notifications")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/training/notifications"));
    assert.ok(stu.includes("My Training Notifications"));
  });
});
