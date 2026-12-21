import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildProblemSlug,
  getDifficultyBadgeClass,
  getStarterCodeForLanguage,
  getStatusBadgeClass,
  validateProblemForm,
} from "../src/utils/codingProblemLibrary.js";

describe("S11-01 Coding Problem Library Client Helpers & Wiring", () => {
  it("builds normalized slugs and validates problem form payloads", () => {
    assert.equal(buildProblemSlug("Two Sum (Easy)!!"), "two-sum-easy");

    const invalid = validateProblemForm({
      title: "",
      description: "desc",
      statement: "stmt",
      supported_languages: ["python"],
    });
    assert.equal(invalid.valid, false);

    const unsupported = validateProblemForm({
      title: "Test",
      description: "desc",
      statement: "stmt",
      supported_languages: ["brainfuck"],
    });
    assert.equal(unsupported.valid, false);

    const valid = validateProblemForm({
      title: "Binary Search",
      description: "Find target",
      statement: "Return index",
      supported_languages: ["python", "cpp"],
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.slug, "binary-search");
  });

  it("retrieves starter code and badge classes cleanly", () => {
    const problem = {
      starter_code: [
        {
          language: "python",
          import_statements: "import sys",
          starter_code: "def solve():\n    pass",
          is_active: true,
        },
      ],
    };
    const code = getStarterCodeForLanguage(problem, "python");
    assert.ok(code.includes("import sys"));
    assert.ok(code.includes("def solve():"));
    assert.equal(getStarterCodeForLanguage(problem, "java"), "");

    assert.ok(getDifficultyBadgeClass("Easy").includes("emerald"));
    assert.ok(getStatusBadgeClass("PUBLISHED").includes("emerald"));
  });

  it("wires CodingProblemLibraryManager & StudentCodingLibrary into dashboards and routes", () => {
    const appSrc = fs.readFileSync(path.resolve("src/App.jsx"), "utf8");
    assert.ok(appSrc.includes("StudentCodingLibrary"));
    assert.ok(appSrc.includes("StudentCodingProblemDetail"));
    assert.ok(appSrc.includes("student/preparation/coding-library"));

    for (const file of [
      "src/tpo/pages/TpoCodingLibraryPage.jsx",
      "src/college/pages/CollegeDashboard.jsx",
      "src/admin/pages/AdminDashboard.jsx",
      "src/tpo/pages/EvaluatorDashboard.jsx",
    ]) {
      const content = fs.readFileSync(path.resolve(file), "utf8");
      assert.ok(content.includes("CodingProblemLibraryManager"), `${file} missing CodingProblemLibraryManager`);
    }

    const prepSrc = fs.readFileSync(path.resolve("src/student/pages/preparation/PreparationDashboard.jsx"), "utf8");
    assert.ok(prepSrc.includes("/dashboard/student/preparation/coding-library"));
  });
});
