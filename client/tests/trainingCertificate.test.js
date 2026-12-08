import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const panelPath = path.resolve("src/components/training/CertificateManagementPanel.jsx");
const managerPath = path.resolve("src/components/training/TrainingProgramManager.jsx");
const studentDashPath = path.resolve("src/student/pages/preparation/StudentTrainingDashboard.jsx");

describe("S12-08 Training Certificate UI Wiring", () => {
  it("wires CertificateManagementPanel endpoints for templates, rules, eligibility, bulk generation, lifecycle, and verification", () => {
    const src = fs.readFileSync(panelPath, "utf8");
    assert.ok(src.includes("/certificates/templates"));
    assert.ok(src.includes("/certificates/rules"));
    assert.ok(src.includes("/certificates/eligibility"));
    assert.ok(src.includes("/certificates/bulk-generate"));
    assert.ok(src.includes("/certificates/verify/"));
  });

  it("mounts CertificateManagementPanel in TrainingProgramManager and shows student certificates in StudentTrainingDashboard", () => {
    const mgr = fs.readFileSync(managerPath, "utf8");
    assert.ok(mgr.includes("CertificateManagementPanel"));
    assert.ok(mgr.includes('setMainTab("certificates")'));

    const stu = fs.readFileSync(studentDashPath, "utf8");
    assert.ok(stu.includes("/certificates/my-certificates"));
    assert.ok(stu.includes("My Training Certificates"));
    assert.ok(stu.includes("/api/certificates/${c._id}/download"));
  });
});
