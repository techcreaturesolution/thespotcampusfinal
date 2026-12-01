import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ACTIVE_BACKLOG_OPERATORS,
  buildActiveBacklogRulePayload,
  validateActiveBacklogInput,
} from "../src/utils/backlogEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-04 — Client Active Backlog Eligibility Helper & UI Wiring", () => {
  it("validateActiveBacklogInput accepts valid integer and BETWEEN backlog conditions", () => {
    assert.equal(validateActiveBacklogInput({ operator: "LTE", value: "2" }), null);
    assert.equal(validateActiveBacklogInput({ operator: "EQ", value: "0" }), null);
    assert.equal(
      validateActiveBacklogInput({ operator: "BETWEEN", value: "0", secondaryValue: "2" }),
      null,
    );
    assert.equal(ACTIVE_BACKLOG_OPERATORS.length, 6);
  });

  it("validateActiveBacklogInput rejects missing, negative, decimal, non-numeric, invalid operator, and reversed range", () => {
    assert.match(validateActiveBacklogInput({ operator: "LTE", value: "" }), /required/i);
    assert.match(validateActiveBacklogInput({ operator: "LTE", value: "-1" }), /negative/i);
    assert.match(validateActiveBacklogInput({ operator: "LTE", value: "2.5" }), /integer/i);
    assert.match(validateActiveBacklogInput({ operator: "LTE", value: "abc" }), /integer/i);
    assert.match(validateActiveBacklogInput({ operator: "INVALID", value: "1" }), /Invalid backlog condition/i);
    assert.match(
      validateActiveBacklogInput({ operator: "BETWEEN", value: "3", secondaryValue: "1" }),
      /cannot be less than/i,
    );
  });

  it("buildActiveBacklogRulePayload serializes single and BETWEEN rules cleanly", () => {
    const single = buildActiveBacklogRulePayload({ rule_id: "bk_1", operator: "LTE", value: "2" });
    assert.equal(single.rule_type, "ACTIVE_BACKLOGS");
    assert.equal(single.value, 2);

    const range = buildActiveBacklogRulePayload({
      rule_id: "bk_2",
      operator: "BETWEEN",
      value: "0",
      secondaryValue: "2",
    });
    assert.deepEqual(range.value, [0, 2]);
  });

  it("EligibilityRulesSection supports ACTIVE_BACKLOGS condition selection and inputs", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /ACTIVE_BACKLOGS/);
    assert.match(uiSrc, /validateActiveBacklogInput/);
    assert.match(uiSrc, /buildActiveBacklogRulePayload/);
  });
});
