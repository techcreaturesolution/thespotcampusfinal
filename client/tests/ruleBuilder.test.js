import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  addChildGroup,
  addRuleToGroup,
  collectGroupOptions,
  createEmptyGroup,
  removeChildGroup,
  removeRuleFromGroup,
  updateGroupLogic,
  validateRuleTreeClient,
} from "../src/utils/ruleBuilder.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-11 — Client AND/OR Rule Builder Helper & UI Wiring", () => {
  it("supports creating, updating logic, adding/removing rules and nested groups", () => {
    let root = createEmptyGroup("AND", "root");
    root = updateGroupLogic(root, "root", "OR");
    assert.equal(root.logic, "OR");

    root = addChildGroup(root, "root", "AND");
    assert.equal(root.groups.length, 1);
    const childId = root.groups[0].group_id;

    root = addRuleToGroup(root, childId, { rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 7 });
    assert.equal(root.groups[0].rules.length, 1);
    assert.equal(validateRuleTreeClient(root), null);
    assert.equal(collectGroupOptions(root).length, 2);

    root = removeRuleFromGroup(root, "r1");
    assert.equal(root.groups[0].rules.length, 0);
    assert.match(validateRuleTreeClient(root), /cannot be empty/i);

    root = removeChildGroup(root, childId);
    assert.equal(root.groups.length, 0);
  });

  it("EligibilityRulesSection wires AND/OR Rule Builder controls", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /AND\/OR Eligibility Rule Builder/);
    assert.match(uiSrc, /handleToggleGroupLogic/);
    assert.match(uiSrc, /handleAddNestedGroup/);
    assert.match(uiSrc, /Save Rule Tree/);
  });
});
