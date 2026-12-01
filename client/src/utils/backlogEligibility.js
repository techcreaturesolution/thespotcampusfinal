export const ACTIVE_BACKLOG_OPERATORS = Object.freeze([
  { value: "LTE", label: "<= (Maximum active backlogs)" },
  { value: "EQ", label: "= (Exact active backlogs)" },
  { value: "LT", label: "< (Less than)" },
  { value: "GTE", label: ">= (Minimum active backlogs)" },
  { value: "GT", label: "> (Greater than)" },
  { value: "BETWEEN", label: "BETWEEN (Range)" },
]);

export function validateActiveBacklogInput(
  { operator = "LTE", value = "", secondaryValue = "" } = {},
  { min = 0, max = 50 } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(ACTIVE_BACKLOG_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid backlog condition.";
  }

  const parseStrict = (raw) => {
    if (raw === null || raw === undefined || typeof raw === "boolean") return NaN;
    const str = String(raw).trim();
    if (!str) return NaN;
    const n = Number(str);
    return Number.isFinite(n) ? n : NaN;
  };

  if (String(value ?? "").trim() === "") {
    return op === "BETWEEN" ? "Minimum active backlogs is required." : "Backlog count is required.";
  }
  const primary = parseStrict(value);
  if (Number.isNaN(primary)) {
    return "Backlog count must be an integer.";
  }
  if (primary < min) {
    return "Backlog count cannot be negative.";
  }
  if (!Number.isInteger(primary)) {
    return "Backlog count must be an integer.";
  }
  if (primary > max) {
    return `Backlog count cannot exceed ${max}.`;
  }

  if (op === "BETWEEN") {
    if (String(secondaryValue ?? "").trim() === "") {
      return "Maximum active backlogs is required.";
    }
    const secondary = parseStrict(secondaryValue);
    if (Number.isNaN(secondary)) {
      return "Backlog count must be an integer.";
    }
    if (secondary < min) {
      return "Backlog count cannot be negative.";
    }
    if (!Number.isInteger(secondary)) {
      return "Backlog count must be an integer.";
    }
    if (secondary > max) {
      return `Backlog count cannot exceed ${max}.`;
    }
    if (secondary < primary) {
      return "Maximum cannot be less than minimum.";
    }
  }

  return null;
}

export function buildActiveBacklogRulePayload({
  rule_id,
  operator = "LTE",
  value,
  secondaryValue,
  required = true,
} = {}) {
  const op = String(operator || "LTE").trim().toUpperCase();
  const numPrimary = Number(value);
  const normalizedValue = op === "BETWEEN" ? [numPrimary, Number(secondaryValue)] : numPrimary;
  return {
    rule_id: rule_id || `active_backlogs_${Date.now()}`,
    rule_type: "ACTIVE_BACKLOGS",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
  };
}
