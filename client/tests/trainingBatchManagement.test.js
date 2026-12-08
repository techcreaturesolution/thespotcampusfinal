import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/BatchManagementPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");

describe("S12-03 Training Batch Management UI Wiring", () => {
  it("wires BatchManagementPanel endpoints for listing, eligible students, bulk allocation, transfer, and dashboard", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/training/batches"));
    assert.ok(src.includes("/eligible-students"));
    assert.ok(src.includes("/bulk-enroll"));
    assert.ok(src.includes("/transfer"));
    assert.ok(src.includes("/dashboard"));
  });

  it("mounts BatchManagementPanel inside TrainingProgramManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("BatchManagementPanel"));
    assert.ok(src.includes('setMainTab("batches")'));
  });
});
