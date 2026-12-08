import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/BatchManagementPanel.jsx");
const studentPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-04 Student Batch Assignment UI Wiring", () => {
  it("wires assignment summary and withdrawal status updates in BatchManagementPanel", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/assignments/dashboard"));
    assert.ok(src.includes("/training/assignments/"));
    assert.ok(src.includes("Withdraw"));
  });

  it("displays assigned batches in StudentTrainingDashboard", () => {
    const src = fs.readFileSync(studentPath, "utf8");
    assert.ok(src.includes("enrolled_batches"));
    assert.ok(src.includes("My Assigned Training Batches"));
  });
});
