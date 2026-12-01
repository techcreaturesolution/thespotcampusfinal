import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildSkillsRulePayload,
  SKILLS_OPERATORS,
  validateSkillsConditionInput,
} from "../src/utils/skillsEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-09 — Client Skills Eligibility Helper & UI Wiring", () => {
  it("validateSkillsConditionInput accepts valid ANY (IN) and ALL (CONTAINS) skill selections", () => {
    assert.equal(validateSkillsConditionInput({ operator: "IN", selectedIds: ["s1", "s2"] }), null);
    assert.equal(validateSkillsConditionInput({ operator: "CONTAINS", selectedIds: ["s1"] }), null);
    assert.equal(SKILLS_OPERATORS.length, 3);
  });

  it("validateSkillsConditionInput rejects empty, duplicate, unavailable, and invalid operator", () => {
    assert.match(
      validateSkillsConditionInput({ operator: "IN", selectedIds: [] }),
      /Select at least one skill/i,
    );
    assert.match(
      validateSkillsConditionInput({ operator: "IN", selectedIds: ["s1", "s1"] }),
      /Duplicate skills/i,
    );
    assert.match(
      validateSkillsConditionInput(
        { operator: "IN", selectedIds: ["s_bad"] },
        { availableIds: new Set(["s1", "s2"]) },
      ),
      /not available/i,
    );
    assert.match(
      validateSkillsConditionInput({ operator: "GTE", selectedIds: ["s1"] }),
      /Invalid skills condition/i,
    );
  });

  it("buildSkillsRulePayload serializes canonical skill IDs and display metadata", () => {
    const rule = buildSkillsRulePayload({
      rule_id: "skills_1",
      operator: "IN",
      selectedIds: ["s1", "s2"],
      skillNames: { s1: "Java", s2: "Python" },
    });
    assert.equal(rule.rule_type, "SKILLS");
    assert.equal(rule.operator, "IN");
    assert.deepEqual(rule.value, ["s1", "s2"]);
    assert.deepEqual(rule.metadata.skillNames, { s1: "Java", s2: "Python" });
  });

  it("EligibilityRulesSection uses /skills/master and supports SKILLS selection", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /SKILLS/);
    assert.match(uiSrc, /\/skills\/master/);
    assert.match(uiSrc, /validateSkillsConditionInput/);
    assert.match(uiSrc, /buildSkillsRulePayload/);
  });
});
