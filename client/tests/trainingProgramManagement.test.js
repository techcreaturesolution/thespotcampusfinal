import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S12-01 Training Program Management UI Wiring", () => {
  it("wires TrainingProgramManager endpoints and tabs", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("/training/programs"));
    assert.ok(src.includes("/training/dashboard/stats"));
    assert.ok(src.includes("/batches"));
    assert.ok(src.includes("/modules"));
    assert.ok(src.includes("/sessions"));
    assert.ok(src.includes("/materials"));
  });

  it("wires StudentTrainingDashboard into App.jsx", () => {
    const src = fs.readFileSync(studentPath, "utf8");
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(src.includes("/training/dashboard/student"));
    assert.ok(appSrc.includes("student/preparation/training"));
  });
});
