import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildCourseRulePayload,
  COURSE_OPERATORS,
  validateCourseConditionInput,
} from "../src/utils/courseEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-07 — Client Course Eligibility Helper & UI Wiring", () => {
  it("validateCourseConditionInput accepts valid single and multi-course selections", () => {
    assert.equal(validateCourseConditionInput({ operator: "IN", selectedIds: ["c1", "c2"] }), null);
    assert.equal(validateCourseConditionInput({ operator: "EQ", selectedIds: ["c1"] }), null);
    assert.equal(COURSE_OPERATORS.length, 4);
  });

  it("validateCourseConditionInput rejects empty, duplicate, out-of-institution, and invalid operator", () => {
    assert.match(
      validateCourseConditionInput({ operator: "IN", selectedIds: [] }),
      /Select at least one course/i,
    );
    assert.match(
      validateCourseConditionInput({ operator: "EQ", selectedIds: [] }),
      /Course is required/i,
    );
    assert.match(
      validateCourseConditionInput({ operator: "IN", selectedIds: ["c1", "c1"] }),
      /Duplicate courses/i,
    );
    assert.match(
      validateCourseConditionInput(
        { operator: "IN", selectedIds: ["c_other"] },
        { availableIds: new Set(["c1", "c2"]) },
      ),
      /not available for this institution/i,
    );
    assert.match(
      validateCourseConditionInput({ operator: "GTE", selectedIds: ["c1"] }),
      /Invalid course condition/i,
    );
  });

  it("buildCourseRulePayload submits canonical course IDs for IN and EQ", () => {
    const multi = buildCourseRulePayload({
      rule_id: "course_1",
      operator: "IN",
      selectedIds: ["c1", "c2"],
      courseNames: { c1: "B.Tech CSE", c2: "B.Tech IT" },
    });
    assert.equal(multi.rule_type, "COURSE");
    assert.deepEqual(multi.value, ["c1", "c2"]);
    assert.deepEqual(multi.metadata.courseNames, { c1: "B.Tech CSE", c2: "B.Tech IT" });

    const single = buildCourseRulePayload({
      rule_id: "course_2",
      operator: "EQ",
      selectedIds: ["c1"],
    });
    assert.equal(single.value, "c1");
  });

  it("EligibilityRulesSection fetches /degree and supports COURSE selection", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /COURSE/);
    assert.match(uiSrc, /\/degree/);
    assert.match(uiSrc, /validateCourseConditionInput/);
    assert.match(uiSrc, /buildCourseRulePayload/);
  });
});
