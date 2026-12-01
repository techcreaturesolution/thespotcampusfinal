import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildHistoricalBacklogRulePayload,
  HISTORICAL_BACKLOG_OPERATORS,
  validateHistoricalBacklogInput,
} from "../src/utils/historicalBacklogEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-05 — Client Historical Backlog Eligibility Helper & UI Wiring", () => {
  it("validateHistoricalBacklogInput accepts valid integer and BETWEEN conditions", () => {
    assert.equal(validateHistoricalBacklogInput({ operator: "LTE", value: "2" }), null);
    assert.equal(validateHistoricalBacklogInput({ operator: "EQ", value: "0" }), null);
    assert.equal(
      validateHistoricalBacklogInput({ operator: "BETWEEN", value: "0", secondaryValue: "2" }),
      null,
    );
    assert.equal(HISTORICAL_BACKLOG_OPERATORS.length, 6);
  });

  it("validateHistoricalBacklogInput rejects missing, negative, decimal, non-numeric, invalid operator, and reversed range", () => {
    assert.match(validateHistoricalBacklogInput({ operator: "LTE", value: "" }), /required/i);
    assert.match(validateHistoricalBacklogInput({ operator: "LTE", value: "-1" }), /negative/i);
    assert.match(validateHistoricalBacklogInput({ operator: "LTE", value: "1.5" }), /integer/i);
    assert.match(validateHistoricalBacklogInput({ operator: "LTE", value: "abc" }), /integer/i);
    assert.match(
      validateHistoricalBacklogInput({ operator: "INVALID", value: "1" }),
      /Invalid historical backlog condition/i,
    );
    assert.match(
      validateHistoricalBacklogInput({ operator: "BETWEEN", value: "3", secondaryValue: "1" }),
      /cannot be less than/i,
    );
  });

  it("buildHistoricalBacklogRulePayload serializes single and BETWEEN rules cleanly", () => {
    const single = buildHistoricalBacklogRulePayload({ rule_id: "hist_1", operator: "LTE", value: "2" });
    assert.equal(single.rule_type, "HISTORICAL_BACKLOGS");
    assert.equal(single.value, 2);

    const range = buildHistoricalBacklogRulePayload({
      rule_id: "hist_2",
      operator: "BETWEEN",
      value: "0",
      secondaryValue: "2",
    });
    assert.deepEqual(range.value, [0, 2]);
  });

  it("EligibilityRulesSection supports HISTORICAL_BACKLOGS condition selection and inputs", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /HISTORICAL_BACKLOGS/);
    assert.match(uiSrc, /validateHistoricalBacklogInput/);
    assert.match(uiSrc, /buildHistoricalBacklogRulePayload/);
  });
});
