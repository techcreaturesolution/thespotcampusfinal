import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentCareerRecommendations.jsx");
const appPath = path.resolve("src/App.jsx");
const dashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");

describe("S14-08 Career Recommendations UI Wiring", () => {
  it("wires StudentCareerRecommendations endpoints, category filter, and roadmap generator", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/career-assistant/recommendations"));
    assert.ok(src.includes("/career-assistant/roadmap"));
    assert.ok(src.includes("AI Career Recommendations"));
    assert.ok(src.includes("All Categories"));
  });

  it("mounts StudentCareerRecommendations in App.jsx and links it from StudentReadinessDashboard", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const dashSrc = fs.readFileSync(dashPath, "utf8");
    assert.ok(appSrc.includes("StudentCareerRecommendations"));
    assert.ok(appSrc.includes("student/career-recommendations"));
    assert.ok(dashSrc.includes("/student/career-recommendations"));
  });
});
