export const HISTORICAL_BACKLOG_OPERATORS = Object.freeze([
  { value: "LTE", label: "<= (Maximum historical backlogs)" },
  { value: "EQ", label: "= (Exact historical backlogs)" },
  { value: "LT", label: "< (Less than)" },
  { value: "GTE", label: ">= (Minimum historical backlogs)" },
  { value: "GT", label: "> (Greater than)" },
  { value: "BETWEEN", label: "BETWEEN (Range)" },
]);

export function validateHistoricalBacklogInput(
  { operator = "LTE", value = "", secondaryValue = "" } = {},
  { min = 0, max = 50 } = {},
) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(HISTORICAL_BACKLOG_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid historical backlog condition.";
  }

  const parseStrict = (raw) => {
    if (raw === null || raw === undefined || typeof raw === "boolean") return NaN;
    const str = String(raw).trim();
    if (!str) return NaN;
    const n = Number(str);
    return Number.isFinite(n) ? n : NaN;
  };

  if (String(value ?? "").trim() === "") {
    return op === "BETWEEN"
      ? "Minimum historical backlogs is required."
      : "Historical backlog count is required.";
  }
  const primary = parseStrict(value);
  if (Number.isNaN(primary)) {
    return "Historical backlog count must be an integer.";
  }
  if (primary < min) {
    return "Historical backlog count cannot be negative.";
  }
  if (!Number.isInteger(primary)) {
    return "Historical backlog count must be an integer.";
  }
  if (primary > max) {
    return `Historical backlog count cannot exceed ${max}.`;
  }

  if (op === "BETWEEN") {
    if (String(secondaryValue ?? "").trim() === "") {
      return "Maximum historical backlogs is required.";
    }
    const secondary = parseStrict(secondaryValue);
    if (Number.isNaN(secondary)) {
      return "Historical backlog count must be an integer.";
    }
    if (secondary < min) {
      return "Historical backlog count cannot be negative.";
    }
    if (!Number.isInteger(secondary)) {
      return "Historical backlog count must be an integer.";
    }
    if (secondary > max) {
      return `Historical backlog count cannot exceed ${max}.`;
    }
    if (secondary < primary) {
      return "Maximum cannot be less than minimum.";
    }
  }

  return null;
}

export function buildHistoricalBacklogRulePayload({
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
    rule_id: rule_id || `historical_backlogs_${Date.now()}`,
    rule_type: "HISTORICAL_BACKLOGS",
    operator: op,
    value: normalizedValue,
    required: required !== false,
    enabled: true,
  };
}
