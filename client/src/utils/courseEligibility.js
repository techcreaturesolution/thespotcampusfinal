export const COURSE_OPERATORS = Object.freeze([
  { value: "IN", label: "IN (Any selected course)" },
  { value: "EQ", label: "= (Exact course)" },
  { value: "NOT_IN", label: "NOT IN (Exclude courses)" },
  { value: "NEQ", label: "!= (Not equal to course)" },
]);

export function validateCourseConditionInput(
  { operator = "IN", selectedIds = [] } = {},
  { availableIds = null } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(COURSE_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid course condition.";
  }

  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : selectedIds
      ? [String(selectedIds).trim()].filter(Boolean)
      : [];

  if (list.length === 0) {
    return op === "IN" || op === "NOT_IN"
      ? "Select at least one course."
      : "Course is required.";
  }

  if (new Set(list.map((id) => id.toLowerCase())).size !== list.length) {
    return "Duplicate courses are not allowed.";
  }

  if (availableIds instanceof Set && availableIds.size > 0) {
    const hasUnknown = list.some((id) => !availableIds.has(id));
    if (hasUnknown) {
      return "Selected course is not available for this institution.";
    }
  }

  return null;
}

export function buildCourseRulePayload({
  rule_id,
  operator = "IN",
  selectedIds = [],
  courseNames = {},
  required = true,
} = {}) {
  const op = String(operator || "IN").trim().toUpperCase();
  const list = Array.isArray(selectedIds)
    ? selectedIds.map((id) => String(id || "").trim()).filter(Boolean)
    : [String(selectedIds || "").trim()].filter(Boolean);

  const normalizedValue = op === "EQ" || op === "NEQ" ? list[0] : list;
  const scopedNames = {};
  for (const id of list) {
    if (courseNames[id]) {
      scopedNames[id] = courseNames[id];
    }
  }

  return {
    rule_id: rule_id || `course_${Date.now()}`,
    rule_type: "COURSE",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
    metadata: Object.keys(scopedNames).length > 0 ? { courseNames: scopedNames } : {},
  };
}
