import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentResumeAnalysis.jsx");

describe("S14-03 Resume Quality Feedback UI Wiring", () => {
  it("wires S14-03 feedback generation, priority filter, checklist actions, and version comparison", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/resume-analysis/feedback"));
    assert.ok(src.includes("/feedback/compare"));
    assert.ok(src.includes("Generate Quality Feedback"));
    assert.ok(src.includes("All Priorities"));
    assert.ok(src.includes("Compare Versions"));
  });
});
