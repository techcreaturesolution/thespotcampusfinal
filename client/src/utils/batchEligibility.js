export const BATCH_OPERATORS = Object.freeze([
  { value: "IN", label: "IN (Any selected batch)" },
  { value: "EQ", label: "= (Exact batch)" },
  { value: "NOT_IN", label: "NOT IN (Exclude batches)" },
  { value: "NEQ", label: "!= (Not equal to batch)" },
]);

export const BATCH_VALUE_REGEX = /^((19|20)\d{2}-(19|20)\d{2}|(19|20)\d{2}-\d{2}|(19|20)\d{2})$/;

export const STANDARD_BATCH_OPTIONS = Object.freeze([
  "2024",
  "2025",
  "2026",
  "2027",
  "2028",
  "2022-2026",
  "2023-2027",
  "2024-2028",
]);

export function validateBatchConditionInput({ operator = "IN", selectedBatches = [] } = {}) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(BATCH_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid batch condition.";
  }

  const list = Array.isArray(selectedBatches)
    ? selectedBatches.map((b) => String(b || "").trim()).filter(Boolean)
    : selectedBatches
      ? [String(selectedBatches).trim()].filter(Boolean)
      : [];

  if (list.length === 0) {
    return op === "IN" || op === "NOT_IN" ? "Select at least one batch." : "Batch is required.";
  }

  if (new Set(list.map((b) => b.toLowerCase())).size !== list.length) {
    return "Duplicate batch values are not allowed.";
  }

  const invalid = list.find((b) => !BATCH_VALUE_REGEX.test(b));
  if (invalid) {
    return "Use a valid batch year or range (e.g. 2026 or 2022-2026).";
  }

  return null;
}

export function buildBatchRulePayload({
  rule_id,
  operator = "IN",
  selectedBatches = [],
  required = true,
} = {}) {
  const op = String(operator || "IN").trim().toUpperCase();
  const list = Array.isArray(selectedBatches)
    ? selectedBatches.map((b) => String(b || "").trim()).filter(Boolean)
    : [String(selectedBatches || "").trim()].filter(Boolean);

  const normalizedValue = op === "EQ" || op === "NEQ" ? list[0] : list;
  return {
    rule_id: rule_id || `batch_${Date.now()}`,
    rule_type: "BATCH",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
  };
}
