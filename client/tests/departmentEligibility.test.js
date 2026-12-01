import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildDepartmentRulePayload,
  DEPARTMENT_OPERATORS,
  validateDepartmentConditionInput,
} from "../src/utils/departmentEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-06 — Client Department Eligibility Helper & UI Wiring", () => {
  it("validateDepartmentConditionInput accepts valid single and multi-department selections", () => {
    assert.equal(
      validateDepartmentConditionInput({ operator: "IN", selectedIds: ["d1", "d2"] }),
      null,
    );
    assert.equal(validateDepartmentConditionInput({ operator: "EQ", selectedIds: ["d1"] }), null);
    assert.equal(DEPARTMENT_OPERATORS.length, 4);
  });

  it("validateDepartmentConditionInput rejects empty, duplicate, out-of-institution, and invalid operator", () => {
    assert.match(
      validateDepartmentConditionInput({ operator: "IN", selectedIds: [] }),
      /Select at least one department/i,
    );
    assert.match(
      validateDepartmentConditionInput({ operator: "EQ", selectedIds: [] }),
      /Department is required/i,
    );
    assert.match(
      validateDepartmentConditionInput({ operator: "IN", selectedIds: ["d1", "d1"] }),
      /Duplicate departments/i,
    );
    assert.match(
      validateDepartmentConditionInput(
        { operator: "IN", selectedIds: ["d_other"] },
        { availableIds: new Set(["d1", "d2"]) },
      ),
      /not available for this institution/i,
    );
    assert.match(
      validateDepartmentConditionInput({ operator: "GTE", selectedIds: ["d1"] }),
      /Invalid department condition/i,
    );
  });

  it("buildDepartmentRulePayload submits canonical department IDs for IN and EQ", () => {
    const multi = buildDepartmentRulePayload({
      rule_id: "dept_1",
      operator: "IN",
      selectedIds: ["d1", "d2"],
      departmentNames: { d1: "CSE", d2: "IT" },
    });
    assert.equal(multi.rule_type, "DEPARTMENT");
    assert.deepEqual(multi.value, ["d1", "d2"]);
    assert.deepEqual(multi.metadata.departmentNames, { d1: "CSE", d2: "IT" });

    const single = buildDepartmentRulePayload({
      rule_id: "dept_2",
      operator: "EQ",
      selectedIds: ["d1"],
    });
    assert.equal(single.value, "d1");
  });

  it("EligibilityRulesSection fetches /branch and supports DEPARTMENT selection", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /DEPARTMENT/);
    assert.match(uiSrc, /\/branch/);
    assert.match(uiSrc, /validateDepartmentConditionInput/);
    assert.match(uiSrc, /buildDepartmentRulePayload/);
  });
});
