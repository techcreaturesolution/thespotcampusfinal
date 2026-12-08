import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentMissingSkills.jsx");
const appPath = path.resolve("src/App.jsx");
const dashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");

describe("S14-05 Missing Skills Detection UI Wiring", () => {
  it("wires StudentMissingSkills endpoints, severity filter, and status badges", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/readiness/skill-gap/missing"));
    assert.ok(src.includes("Missing Skills Detection"));
    assert.ok(src.includes("All Severities"));
    assert.ok(src.includes("PARTIALLY_MET"));
  });

  it("mounts StudentMissingSkills in App.jsx and links it from StudentReadinessDashboard", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const dashSrc = fs.readFileSync(dashPath, "utf8");
    assert.ok(appSrc.includes("StudentMissingSkills"));
    assert.ok(appSrc.includes("student/missing-skills"));
    assert.ok(dashSrc.includes("/student/missing-skills"));
  });
});
