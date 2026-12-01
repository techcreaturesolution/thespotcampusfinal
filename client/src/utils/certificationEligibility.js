export const CERTIFICATION_OPERATORS = Object.freeze([
  { value: "IN", label: "Has any of" },
  { value: "CONTAINS", label: "Has all of" },
  { value: "NOT_CONTAINS", label: "Has none of" },
]);

export function validateCertificationConditionInput({ operator = "IN", entries = [] } = {}) {
  const op = String(operator || "").trim().toUpperCase();
  const validOps = new Set(CERTIFICATION_OPERATORS.map((o) => o.value));
  if (!validOps.has(op)) {
    return "Invalid certification condition.";
  }

  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    return "Add at least one certification.";
  }

  const seen = new Set();
  for (const item of list) {
    const title = String(typeof item === "string" ? item : item?.title || "").trim();
    const issuer = String(typeof item === "string" ? "" : item?.issuer || "").trim();
    if (!title) {
      return "Certification title is required.";
    }
    const key = `${title.toLowerCase()}||${issuer.toLowerCase()}`;
    if (seen.has(key)) {
      return "Duplicate certifications are not allowed.";
    }
    seen.add(key);
  }

  return null;
}

export function buildCertificationRulePayload({
  rule_id,
  operator = "IN",
  entries = [],
  required = true,
} = {}) {
  const op = String(operator || "IN").trim().toUpperCase();
  const list = Array.isArray(entries) ? entries : [];
  const values = [];
  const issuers = {};

  for (const item of list) {
    const title = String(typeof item === "string" ? item : item?.title || "").trim();
    const issuer = String(typeof item === "string" ? "" : item?.issuer || "").trim();
    if (!title) continue;
    const token = issuer ? `${title} | ${issuer}` : title;
    values.push(token);
    if (issuer) {
      issuers[token] = issuer;
    }
  }

  return {
    rule_id: rule_id || `certification_${Date.now()}`,
    rule_type: "CERTIFICATION",
    operator: op,
    value: values,
    required: required !== false,
    enabled: true,
    metadata: Object.keys(issuers).length > 0 ? { issuers } : {},
  };
}
