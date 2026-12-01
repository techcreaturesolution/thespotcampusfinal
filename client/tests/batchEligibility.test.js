import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BATCH_OPERATORS,
  buildBatchRulePayload,
  validateBatchConditionInput,
} from "../src/utils/batchEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-08 — Client Batch Eligibility Helper & UI Wiring", () => {
  it("validateBatchConditionInput accepts valid single and multi-batch selections", () => {
    assert.equal(
      validateBatchConditionInput({ operator: "IN", selectedBatches: ["2025", "2026"] }),
      null,
    );
    assert.equal(
      validateBatchConditionInput({ operator: "EQ", selectedBatches: ["2022-2026"] }),
      null,
    );
    assert.equal(BATCH_OPERATORS.length, 4);
  });

  it("validateBatchConditionInput rejects empty, duplicate, invalid format, and invalid operator", () => {
    assert.match(
      validateBatchConditionInput({ operator: "IN", selectedBatches: [] }),
      /Select at least one batch/i,
    );
    assert.match(
      validateBatchConditionInput({ operator: "EQ", selectedBatches: [] }),
      /Batch is required/i,
    );
    assert.match(
      validateBatchConditionInput({ operator: "IN", selectedBatches: ["2026", "2026"] }),
      /Duplicate batch values/i,
    );
    assert.match(
      validateBatchConditionInput({ operator: "IN", selectedBatches: ["invalid-batch"] }),
      /valid batch year or range/i,
    );
    assert.match(
      validateBatchConditionInput({ operator: "GTE", selectedBatches: ["2026"] }),
      /Invalid batch condition/i,
    );
  });

  it("buildBatchRulePayload serializes IN and EQ batch rules cleanly", () => {
    const multi = buildBatchRulePayload({
      rule_id: "batch_1",
      operator: "IN",
      selectedBatches: ["2025", "2026"],
    });
    assert.equal(multi.rule_type, "BATCH");
    assert.deepEqual(multi.value, ["2025", "2026"]);

    const single = buildBatchRulePayload({
      rule_id: "batch_2",
      operator: "EQ",
      selectedBatches: ["2026"],
    });
    assert.equal(single.value, "2026");
  });

  it("EligibilityRulesSection supports BATCH condition selection and inputs", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /BATCH/);
    assert.match(uiSrc, /validateBatchConditionInput/);
    assert.match(uiSrc, /buildBatchRulePayload/);
  });
});
