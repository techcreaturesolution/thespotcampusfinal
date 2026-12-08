import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentMockInterview.jsx");
const appPath = path.resolve("src/App.jsx");
const dashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");

describe("S14-06 AI Mock Interview UI Wiring", () => {
  it("wires StudentMockInterview endpoints, session controls, and report display", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/mock-interviews/templates"));
    assert.ok(src.includes("/mock-interviews/sessions"));
    assert.ok(src.includes("Start Mock Interview"));
    assert.ok(src.includes("Submit Answer"));
    assert.ok(src.includes("End & Generate Report"));
  });

  it("mounts StudentMockInterview in App.jsx and links it from StudentReadinessDashboard", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const dashSrc = fs.readFileSync(dashPath, "utf8");
    assert.ok(appSrc.includes("StudentMockInterview"));
    assert.ok(appSrc.includes("student/mock-interview"));
    assert.ok(dashSrc.includes("/student/mock-interview"));
  });
});
