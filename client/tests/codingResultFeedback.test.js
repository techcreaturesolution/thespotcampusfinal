import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const detailPath = path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx");
const libPath = path.resolve("src/student/pages/preparation/StudentCodingLibrary.jsx");
const managerPath = path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx");

describe("S11-10 Coding Result & Feedback UI Wiring", () => {
  it("displays authoritative result feedback and actionable tips in StudentCodingProblemDetail", () => {
    const src = fs.readFileSync(detailPath, "utf8");
    assert.ok(src.includes("/coding-problems/results/submissions/"));
    assert.ok(src.includes("authoritativeResult"));
    assert.ok(src.includes("actionable_tips"));
  });

  it("integrates student coding result analytics dashboard in StudentCodingLibrary", () => {
    const src = fs.readFileSync(libPath, "utf8");
    assert.ok(src.includes("/coding-problems/results/dashboard"));
    assert.ok(src.includes("My Results & Analytics"));
    assert.ok(src.includes("difficulty_wise"));
  });

  it("integrates manager result analytics and CSV export in CodingProblemLibraryManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("/coding-problems/results/analytics"));
    assert.ok(src.includes("/coding-problems/results/export?format=csv"));
  });
});
