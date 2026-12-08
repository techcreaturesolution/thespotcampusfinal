import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentMockInterview.jsx");

describe("S14-07 Interview Feedback Generation UI Wiring", () => {
  it("wires S14-07 detailed feedback report generation and history in StudentMockInterview", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/mock-interviews/feedback/my"));
    assert.ok(src.includes("feedback-report"));
    assert.ok(src.includes("Generate Detailed Feedback Report"));
    assert.ok(src.includes("Detailed Interview Feedback"));
  });
});
