import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const libPath = path.resolve("src/student/pages/preparation/StudentCodingLibrary.jsx");
const managerPath = path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx");

describe("S11-11 Coding Performance Analytics UI Wiring", () => {
  it("wires student overview, language, efficiency, recommendations, and period/context filters in StudentCodingLibrary", () => {
    const src = fs.readFileSync(libPath, "utf8");
    assert.ok(src.includes("/coding-problems/analytics/student/overview"));
    assert.ok(src.includes("/coding-problems/analytics/student/difficulty"));
    assert.ok(src.includes("/coding-problems/analytics/student/categories"));
    assert.ok(src.includes("/coding-problems/analytics/student/trends"));
    assert.ok(src.includes("/coding-problems/analytics/student/languages"));
    assert.ok(src.includes("/coding-problems/analytics/student/efficiency"));
    assert.ok(src.includes("/coding-problems/analytics/student/recommendations"));
    assert.ok(src.includes("customDateFrom"));
    assert.ok(src.includes("analyticsPeriod"));
    assert.ok(src.includes("analyticsContext"));
  });

  it("wires admin/TPO/Faculty overview analytics and batch comparison in CodingProblemLibraryManager", () => {
    const src = fs.readFileSync(managerPath, "utf8");
    assert.ok(src.includes("/coding-problems/analytics/admin/overview"));
    assert.ok(src.includes("/coding-problems/analytics/tpo/overview"));
    assert.ok(src.includes("/coding-problems/analytics/faculty/overview"));
    assert.ok(src.includes("batch_comparison"));
    assert.ok(src.includes("students_needing_practice"));
  });
});
