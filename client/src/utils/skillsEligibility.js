export const SKILLS_OPERATORS = Object.freeze([
  { value: "IN", label: "Has any of" },
  { value: "CONTAINS", label: "Has all of" },
  { value: "NOT_CONTAINS", label: "Has none of" },
]);

export function validateSkillsConditionInput(
  { operator = "IN", selectedIds = [] } = {},
  { availableIds = null } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(SKILLS_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid skills condition.";
  }

  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : selectedIds
      ? [String(selectedIds).trim()].filter(Boolean)
      : [];

  if (list.length === 0) {
    return "Select at least one skill.";
  }

  if (new Set(list.map((id) => id.toLowerCase())).size !== list.length) {
    return "Duplicate skills are not allowed.";
  }

  if (availableIds instanceof Set && availableIds.size > 0) {
    const hasUnknown = list.some((id) => !availableIds.has(id));
    if (hasUnknown) {
      return "Selected skill is not available.";
    }
  }

  return null;
}

export function buildSkillsRulePayload({
  rule_id,
  operator = "IN",
  selectedIds = [],
  skillNames = {},
  required = true,
} = {}) {
  const op = String(operator || "IN").trim().toUpperCase();
  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [String(selectedIds || "").trim()].filter(Boolean);

  const scopedNames = {};
  for (const id of list) {
    if (skillNames[id]) {
      scopedNames[id] = skillNames[id];
    }
  }

  return {
    rule_id: rule_id || `skills_${Date.now()}`,
    rule_type: "SKILLS",
    operator: op,
    value: list,
    required: required !== false,
    enabled: true,
    metadata: Object.keys(scopedNames).length > 0 ? { skillNames: scopedNames } : {},
  };
}
