import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("S11-05 Programming Language Configuration Client Wiring", () => {
  it("wires language management actions into CodingProblemLibraryManager", () => {
    const mgrSrc = fs.readFileSync(
      path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx"),
      "utf8"
    );
    assert.ok(mgrSrc.includes("/coding-problems/languages/sync"));
    assert.ok(mgrSrc.includes("Set Default"));
    assert.ok(mgrSrc.includes("Sync Provider Languages"));
    assert.ok(mgrSrc.includes("provider_language_id"));
  });

  it("dynamically consumes active language config and default_language in StudentCodingProblemDetail", () => {
    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(detailSrc.includes("/coding-problems/languages?active_only=true"));
    assert.ok(detailSrc.includes("default_language"));
    assert.ok(detailSrc.includes("No active programming languages are currently configured"));
  });
});
