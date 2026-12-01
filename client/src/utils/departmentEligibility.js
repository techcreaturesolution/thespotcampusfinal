export const DEPARTMENT_OPERATORS = Object.freeze([
  { value: "IN", label: "IN (Any selected department)" },
  { value: "EQ", label: "= (Exact department)" },
  { value: "NOT_IN", label: "NOT IN (Exclude departments)" },
  { value: "NEQ", label: "!= (Not equal to department)" },
]);

export function validateDepartmentConditionInput(
  { operator = "IN", selectedIds = [] } = {},
  { availableIds = null } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(DEPARTMENT_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid department condition.";
  }

  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : selectedIds
      ? [String(selectedIds).trim()].filter(Boolean)
      : [];

  if (list.length === 0) {
    return op === "IN" || op === "NOT_IN"
      ? "Select at least one department."
      : "Department is required.";
  }

  if (new Set(list.map((id) => id.toLowerCase())).size !== list.length) {
    return "Duplicate departments are not allowed.";
  }

  if (availableIds instanceof Set && availableIds.size > 0) {
    const hasUnknown = list.some((id) => !availableIds.has(id));
    if (hasUnknown) {
      return "Selected department is not available for this institution.";
    }
  }

  return null;
}

export function buildDepartmentRulePayload({
  rule_id,
  operator = "IN",
  selectedIds = [],
  departmentNames = {},
  required = true,
} = {}) {
  const op = String(operator || "IN").trim().toUpperCase();
  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [String(selectedIds || "").trim()].filter(Boolean);

  const normalizedValue = op === "EQ" || op === "NEQ" ? list[0] : list;
  const scopedNames = {};
  for (const id of list) {
    if (departmentNames[id]) {
      scopedNames[id] = departmentNames[id];
    }
  }

  return {
    rule_id: rule_id || `department_${Date.now()}`,
    rule_type: "DEPARTMENT",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
    metadata: Object.keys(scopedNames).length > 0 ? { departmentNames: scopedNames } : {},
  };
}
