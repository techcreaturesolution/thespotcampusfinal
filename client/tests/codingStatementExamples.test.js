import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  sanitizeRichTextHtml,
  validateSampleExample,
  validateStructuredConstraint,
} from "../src/utils/codingProblemLibrary.js";

describe("S11-03 Problem Statements & Examples Client Helpers & UI Wiring", () => {
  it("sanitizes unsafe HTML and validates constraints and sample examples", () => {
    const clean = sanitizeRichTextHtml('<p>Hello</p><script>alert(1)</script><img src=x onerror="evil()">');
    assert.ok(!clean.includes("<script>"));
    assert.ok(!clean.includes("onerror="));
    assert.ok(clean.includes("<p>Hello</p>"));

    assert.equal(validateSampleExample({ input: "1 2", output: "" }).valid, false);
    assert.equal(validateSampleExample({ input: "1 2", output: "3", order: 1 }).valid, true);

    assert.equal(validateStructuredConstraint("100 <= N <= 10", true).valid, false);
    assert.equal(validateStructuredConstraint("1 <= N <= 100000", true).valid, true);
  });

  it("wires Copy Input/Output, Objective, Notes, and Preview validation in UI components", () => {
    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(detailSrc.includes("Copy Input"));
    assert.ok(detailSrc.includes("Copy Output"));
    assert.ok(detailSrc.includes("structured_constraints"));

    const mgrSrc = fs.readFileSync(
      path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx"),
      "utf8"
    );
    assert.ok(mgrSrc.includes("/preview"));
    assert.ok(mgrSrc.includes("Missing before publish"));
  });
});
