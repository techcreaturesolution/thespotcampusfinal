import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPercentageRulePayload,
  PERCENTAGE_OPERATORS,
  validatePercentageConditionInput,
} from "../src/utils/percentageEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-03 — Client Percentage Eligibility Helper & UI Wiring", () => {
  it("validatePercentageConditionInput accepts valid single and BETWEEN percentage conditions", () => {
    assert.equal(validatePercentageConditionInput({ operator: "GTE", value: "60" }), null);
    assert.equal(
      validatePercentageConditionInput({ operator: "BETWEEN", value: "60", secondaryValue: "80" }),
      null,
    );
    assert.equal(PERCENTAGE_OPERATORS.length, 6);
  });

  it("validatePercentageConditionInput rejects missing, non-numeric, out-of-range, invalid operator, and reversed range", () => {
    assert.match(validatePercentageConditionInput({ operator: "GTE", value: "" }), /required/i);
    assert.match(validatePercentageConditionInput({ operator: "GTE", value: "abc" }), /numeric/i);
    assert.match(validatePercentageConditionInput({ operator: "GTE", value: "-1" }), /between 0 and 100/i);
    assert.match(validatePercentageConditionInput({ operator: "GTE", value: "101" }), /between 0 and 100/i);
    assert.match(validatePercentageConditionInput({ operator: "INVALID", value: "60" }), /Invalid percentage condition/i);
    assert.match(
      validatePercentageConditionInput({ operator: "BETWEEN", value: "80", secondaryValue: "60" }),
      /cannot be less than/i,
    );
  });

  it("buildPercentageRulePayload serializes single and BETWEEN rules cleanly", () => {
    const single = buildPercentageRulePayload({ rule_id: "pct_1", operator: "GTE", value: "60" });
    assert.equal(single.rule_type, "PERCENTAGE");
    assert.equal(single.value, 60);

    const range = buildPercentageRulePayload({
      rule_id: "pct_2",
      operator: "BETWEEN",
      value: "60",
      secondaryValue: "80",
    });
    assert.deepEqual(range.value, [60, 80]);
  });

  it("EligibilityRulesSection supports PERCENTAGE condition selection and inputs", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /PERCENTAGE/);
    assert.match(uiSrc, /validatePercentageConditionInput/);
    assert.match(uiSrc, /buildPercentageRulePayload/);
  });
});
