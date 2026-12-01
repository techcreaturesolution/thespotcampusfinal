import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildCgpaRulePayload,
  CGPA_OPERATORS,
  validateCgpaConditionInput,
} from "../src/utils/cgpaEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-02 — Client CGPA Eligibility Helper & UI Wiring", () => {
  it("validateCgpaConditionInput accepts valid single and BETWEEN CGPA conditions", () => {
    assert.equal(validateCgpaConditionInput({ operator: "GTE", value: "7.0" }), null);
    assert.equal(validateCgpaConditionInput({ operator: "BETWEEN", value: "7.0", secondaryValue: "9.0" }), null);
    assert.equal(CGPA_OPERATORS.length, 6);
  });

  it("validateCgpaConditionInput rejects missing, non-numeric, out-of-scale, and reversed range CGPA", () => {
    assert.match(validateCgpaConditionInput({ operator: "GTE", value: "" }), /required/i);
    assert.match(validateCgpaConditionInput({ operator: "GTE", value: "abc" }), /numeric/i);
    assert.match(validateCgpaConditionInput({ operator: "GTE", value: "-1" }), /scale/i);
    assert.match(validateCgpaConditionInput({ operator: "GTE", value: "10.5" }), /scale/i);
    assert.match(
      validateCgpaConditionInput({ operator: "BETWEEN", value: "8.5", secondaryValue: "7.0" }),
      /cannot be less than/i,
    );
  });

  it("buildCgpaRulePayload serializes single and BETWEEN rules cleanly", () => {
    const single = buildCgpaRulePayload({ rule_id: "cgpa_1", operator: ">=".replace(">=", "GTE"), value: "7.5" });
    assert.equal(single.rule_type, "CGPA");
    assert.equal(single.value, 7.5);

    const range = buildCgpaRulePayload({ rule_id: "cgpa_2", operator: "BETWEEN", value: "7", secondaryValue: "9" });
    assert.deepEqual(range.value, [7, 9]);
  });

  it("EligibilityRulesSection is wired into CreateJobModal", () => {
    const modalSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/CreateJobModal.jsx"),
      "utf8",
    );
    assert.match(modalSrc, /EligibilityRulesSection/);
  });
});
