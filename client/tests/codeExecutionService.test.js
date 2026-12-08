import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("S11-06 Code Execution Service Client Wiring", () => {
  it("wires execution state feedback, retry on failure, and job ref into StudentCodingProblemDetail", () => {
    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(detailSrc.includes("Executing code in isolated sandbox"));
    assert.ok(detailSrc.includes("Retry"));
    assert.ok(detailSrc.includes("execResult.job_id"));
  });

  it("wires execution health and metrics into CodingProblemLibraryManager", () => {
    const mgrSrc = fs.readFileSync(
      path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx"),
      "utf8"
    );
    assert.ok(mgrSrc.includes("/coding-problems/execution/health"));
    assert.ok(mgrSrc.includes("/coding-problems/execution/metrics"));
    assert.ok(mgrSrc.includes("Exec Jobs:"));
  });
});
