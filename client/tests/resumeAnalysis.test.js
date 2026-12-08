import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentResumeAnalysis.jsx");
const appPath = path.resolve("src/App.jsx");
const assistantPath = path.resolve("src/student/pages/preparation/StudentCareerAssistant.jsx");

describe("S14-02 Resume Analysis UI Wiring", () => {
  it("wires StudentResumeAnalysis endpoints, upload/replace, ATS, rewrite approval, and history", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/resume-analysis"));
    assert.ok(src.includes("AI Resume Analysis"));
    assert.ok(src.includes("ATS Compatibility"));
    assert.ok(src.includes("Approve Suggestion"));
    assert.ok(src.includes("Analysis History"));
  });

  it("mounts StudentResumeAnalysis in App.jsx and links it from StudentCareerAssistant", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const asstSrc = fs.readFileSync(assistantPath, "utf8");
    assert.ok(appSrc.includes("StudentResumeAnalysis"));
    assert.ok(appSrc.includes("student/resume-analysis"));
    assert.ok(asstSrc.includes("/student/resume-analysis"));
  });
});
