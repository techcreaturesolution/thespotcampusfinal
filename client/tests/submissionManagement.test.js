import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const managerPath = path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx");
const studentDetailPath = path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx");

describe("S11-09 Submission Management UI Wiring", () => {
  it("exposes Submissions management tab with filtering, export, and re-evaluation in CodingProblemLibraryManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes('setActiveTab("submissions")'));
    assert.ok(src.includes("/coding-problems/submissions/list"));
    assert.ok(src.includes("/coding-problems/submissions/stats"));
    assert.ok(
      src.includes("/coding-problems/submissions/export") ||
        src.includes("/coding-problems/results/export")
    );
    assert.ok(src.includes("/re-evaluate"));
  });

  it("supports side-by-side submission comparison in StudentCodingProblemDetail history tab", () => {
    const src = fs.readFileSync(studentDetailPath, "utf8");
    assert.ok(src.includes("/coding-problems/submissions/compare"));
    assert.ok(src.includes("compareIds"));
    assert.ok(src.includes("Compare"));
  });
});
