import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/TrainerManagementPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");

describe("S12-02 Trainer Management UI Wiring", () => {
  it("wires TrainerManagementPanel endpoints for directory, verification, skills, availability, and trainer dashboard", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/trainers"));
    assert.ok(src.includes("/training/trainers/dashboard"));
    assert.ok(src.includes("/training/dashboard/trainer"));
    assert.ok(src.includes("/qualifications"));
    assert.ok(src.includes("/skills"));
    assert.ok(src.includes("/availability"));
    assert.ok(src.includes("/workload"));
  });

  it("mounts TrainerManagementPanel inside TrainingProgramManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("TrainerManagementPanel"));
    assert.ok(src.includes('setMainTab("trainers")'));
  });
});
