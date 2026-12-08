import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("S11-07 Test-Case Evaluation Client Wiring", () => {
  it("renders score, public test results, and safe hidden test summary in StudentCodingProblemDetail", () => {
    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(detailSrc.includes("execResult.max_score"));
    assert.ok(detailSrc.includes("execResult.hidden_summary"));
    assert.ok(detailSrc.includes("execResult.public_results"));
    assert.ok(detailSrc.includes("Hidden Test Cases:"));
  });
});
