import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentPerformanceInsights.jsx");
const appPath = path.resolve("src/App.jsx");
const dashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");

describe("S14-09 AI Student Performance Insights UI Wiring", () => {
  it("wires StudentPerformanceInsights endpoints and category filter", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/readiness/insights/my"));
    assert.ok(src.includes("AI Student Performance Insights"));
    assert.ok(src.includes("All Categories"));
    assert.ok(src.includes("Insufficient Evidence"));
  });

  it("mounts StudentPerformanceInsights in App.jsx and links it from StudentReadinessDashboard", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const dashSrc = fs.readFileSync(dashPath, "utf8");
    assert.ok(appSrc.includes("StudentPerformanceInsights"));
    assert.ok(appSrc.includes("student/performance-insights"));
    assert.ok(dashSrc.includes("/student/performance-insights"));
  });
});
