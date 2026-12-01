export const PERCENTAGE_OPERATORS = Object.freeze([
  { value: "GTE", label: ">= (Minimum percentage)" },
  { value: "LTE", label: "<= (Maximum percentage)" },
  { value: "GT", label: "> (Greater than)" },
  { value: "LT", label: "< (Less than)" },
  { value: "EQ", label: "= (Exact percentage)" },
  { value: "BETWEEN", label: "BETWEEN (Range)" },
]);

export function validatePercentageConditionInput(
  { operator = "GTE", value = "", secondaryValue = "" } = {},
  { min = 0, max = 100 } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(PERCENTAGE_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid percentage condition.";
  }

  const parseStrict = (raw) => {
    if (raw === null || raw === undefined || typeof raw === "boolean") return NaN;
    const str = String(raw).trim();
    if (!str) return NaN;
    const n = Number(str);
    return Number.isFinite(n) ? n : NaN;
  };

  if (String(value ?? "").trim() === "") {
    return op === "BETWEEN" ? "Minimum percentage is required." : "Percentage is required.";
  }
  const primary = parseStrict(value);
  if (Number.isNaN(primary)) {
    return "Percentage must be numeric.";
  }
  if (primary < min || primary > max) {
    return `Percentage must be between ${min} and ${max}.`;
  }

  if (op === "BETWEEN") {
    if (String(secondaryValue ?? "").trim() === "") {
      return "Maximum percentage is required.";
    }
    const secondary = parseStrict(secondaryValue);
    if (Number.isNaN(secondary)) {
      return "Percentage must be numeric.";
    }
    if (secondary < min || secondary > max) {
      return `Percentage must be between ${min} and ${max}.`;
    }
    if (secondary < primary) {
      return "Maximum percentage cannot be less than minimum percentage.";
    }
  }

  return null;
}

export function buildPercentageRulePayload({
  rule_id,
  operator = "GTE",
  value,
  secondaryValue,
  required = true,
} = {}) {
  const op = String(operator || "GTE").trim().toUpperCase();
  const numPrimary = Number(value);
  const normalizedValue = op === "BETWEEN" ? [numPrimary, Number(secondaryValue)] : numPrimary;
  return {
    rule_id: rule_id || `percentage_${Date.now()}`,
    rule_type: "PERCENTAGE",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
  };
}
