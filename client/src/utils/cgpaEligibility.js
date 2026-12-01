export const CGPA_OPERATORS = Object.freeze([
  { value: "GTE", label: ">= (Minimum CGPA)" },
  { value: "LTE", label: "<= (Maximum CGPA)" },
  { value: "GT", label: "> (Greater than)" },
  { value: "LT", label: "< (Less than)" },
  { value: "EQ", label: "= (Exact CGPA)" },
  { value: "BETWEEN", label: "BETWEEN (Range)" },
]);

export function validateCgpaConditionInput(
  { operator = "GTE", value = "", secondaryValue = "" } = {},
  { min = 0, max = 10 } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(CGPA_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid CGPA operator.";
  }

  const parseStrict = (raw) => {
    if (raw === null || raw === undefined || typeof raw === "boolean") return NaN;
    const str = String(raw).trim();
    if (!str) return NaN;
    const n = Number(str);
    return Number.isFinite(n) ? n : NaN;
  };

  if (String(value ?? "").trim() === "") {
    return op === "BETWEEN" ? "Minimum CGPA is required." : "CGPA is required.";
  }
  const primary = parseStrict(value);
  if (Number.isNaN(primary)) {
    return "CGPA must be numeric.";
  }
  if (primary < min || primary > max) {
    return `CGPA exceeds the configured academic scale (${min}–${max}).`;
  }

  if (op === "BETWEEN") {
    if (String(secondaryValue ?? "").trim() === "") {
      return "Maximum CGPA is required for range condition.";
    }
    const secondary = parseStrict(secondaryValue);
    if (Number.isNaN(secondary)) {
      return "Maximum CGPA must be numeric.";
    }
    if (secondary < min || secondary > max) {
      return `Maximum CGPA exceeds the configured academic scale (${min}–${max}).`;
    }
    if (secondary < primary) {
      return "Maximum CGPA cannot be less than minimum CGPA.";
    }
  }

  return null;
}

export function buildCgpaRulePayload({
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
    rule_id: rule_id || `cgpa_${Date.now()}`,
    rule_type: "CGPA",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
  };
}
