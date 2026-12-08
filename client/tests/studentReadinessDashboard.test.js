import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const dashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S13-12 Student Readiness Dashboard UI Wiring", () => {
  it("integrates S13-01..S13-11 readiness overview, components, skill gaps, recommendations, history, and notifications", () => {
    const src = fs.readFileSync(dashPath, "utf8");
    assert.ok(src.includes("/readiness/my-score"));
    assert.ok(src.includes("/readiness/my-history"));
    assert.ok(src.includes("/readiness/target"));
    assert.ok(src.includes("/readiness/skill-gap/targets"));
    assert.ok(src.includes("AcademicReadinessPanel"));
    assert.ok(src.includes("TechnicalReadinessPanel"));
    assert.ok(src.includes("AptitudeReadinessPanel"));
    assert.ok(src.includes("CodingReadinessPanel"));
    assert.ok(src.includes("InterviewReadinessPanel"));
    assert.ok(src.includes("SkillGapPanel"));
    assert.ok(src.includes("RecommendationsPanel"));
    assert.ok(src.includes("ScoreHistoryPanel"));
    assert.ok(src.includes("Student Career Readiness Dashboard"));
  });

  it("wires StudentReadinessDashboard routes in App.jsx", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(appSrc.includes("StudentReadinessDashboard"));
    assert.ok(appSrc.includes("student/preparation/readiness"));
    assert.ok(appSrc.includes("student/readiness"));
  });
});
