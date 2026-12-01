/**
 * S4-01 — Eligibility Rule Architecture
 * Canonical constants for rule operators, group logic, criticality, and evaluation outcomes.
 */

export const ELIGIBILITY_ENGINE_VERSION = "1.0.0";

export const ELIGIBILITY_OPERATORS = Object.freeze({
  EQ: "EQ",
  NEQ: "NEQ",
  GT: "GT",
  GTE: "GTE",
  LT: "LT",
  LTE: "LTE",
  IN: "IN",
  NOT_IN: "NOT_IN",
  CONTAINS: "CONTAINS",
  NOT_CONTAINS: "NOT_CONTAINS",
  BETWEEN: "BETWEEN",
});

export const ELIGIBILITY_GROUP_LOGIC = Object.freeze({
  AND: "AND",
  OR: "OR",
});

export const ELIGIBILITY_CRITICALITY = Object.freeze({
  BLOCKING: "BLOCKING",
  NON_BLOCKING: "NON_BLOCKING",
});

export const ELIGIBILITY_RULE_OUTCOME = Object.freeze({
  PASSED: "PASSED",
  FAILED: "FAILED",
  MISSING_DATA: "MISSING_DATA",
});

export const ELIGIBILITY_OVERALL_STATUS = Object.freeze({
  ELIGIBLE: "ELIGIBLE",
  INELIGIBLE: "INELIGIBLE",
  INCOMPLETE_PROFILE: "INCOMPLETE_PROFILE",
});

export const MAX_ELIGIBILITY_GROUP_DEPTH = 4;
export const MAX_ELIGIBILITY_RULES_COUNT = 50;
