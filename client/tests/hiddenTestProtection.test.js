import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("S11-08 Hidden Test Protection Client Security", () => {
  it("wires hidden test security status into CodingProblemLibraryManager and keeps student UI clean", () => {
    const mgrSrc = fs.readFileSync(
      path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx"),
      "utf8"
    );
    assert.ok(mgrSrc.includes("/coding-problems/security/hidden-status"));
    assert.ok(mgrSrc.includes("Missing Hidden Tests:"));

    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(!detailSrc.includes("reference_solutions"));
    assert.ok(!detailSrc.includes("localStorage"));
  });
});
