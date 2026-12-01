import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildCertificationRulePayload,
  CERTIFICATION_OPERATORS,
  validateCertificationConditionInput,
} from "../src/utils/certificationEligibility.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-10 — Client Certification Eligibility Helper & UI Wiring", () => {
  it("validateCertificationConditionInput accepts valid ANY and ALL certification lists", () => {
    assert.equal(
      validateCertificationConditionInput({
        operator: "IN",
        entries: [{ title: "AWS Developer", issuer: "Amazon" }],
      }),
      null,
    );
    assert.equal(
      validateCertificationConditionInput({
        operator: "CONTAINS",
        entries: [{ title: "AWS Developer" }, { title: "Azure Developer" }],
      }),
      null,
    );
    assert.equal(CERTIFICATION_OPERATORS.length, 3);
  });

  it("validateCertificationConditionInput rejects empty, blank title, duplicate, and invalid operator", () => {
    assert.match(
      validateCertificationConditionInput({ operator: "IN", entries: [] }),
      /Add at least one certification/i,
    );
    assert.match(
      validateCertificationConditionInput({ operator: "IN", entries: [{ title: "" }] }),
      /title is required/i,
    );
    assert.match(
      validateCertificationConditionInput({
        operator: "IN",
        entries: [
          { title: "AWS Developer", issuer: "Amazon" },
          { title: "AWS Developer", issuer: "Amazon" },
        ],
      }),
      /Duplicate certifications/i,
    );
    assert.match(
      validateCertificationConditionInput({
        operator: "GTE",
        entries: [{ title: "AWS Developer" }],
      }),
      /Invalid certification condition/i,
    );
  });

  it("buildCertificationRulePayload serializes titles, issuers, and metadata cleanly", () => {
    const rule = buildCertificationRulePayload({
      rule_id: "cert_1",
      operator: "IN",
      entries: [
        { title: "AWS Developer", issuer: "Amazon" },
        { title: "Azure Developer", issuer: "" },
      ],
    });
    assert.equal(rule.rule_type, "CERTIFICATION");
    assert.equal(rule.operator, "IN");
    assert.deepEqual(rule.value, ["AWS Developer | Amazon", "Azure Developer"]);
    assert.deepEqual(rule.metadata.issuers, { "AWS Developer | Amazon": "Amazon" });
  });

  it("EligibilityRulesSection supports CERTIFICATION condition selection and inputs", () => {
    const uiSrc = fs.readFileSync(
      path.join(__dirname, "../src/company/components/EligibilityRulesSection.jsx"),
      "utf8",
    );
    assert.match(uiSrc, /CERTIFICATION/);
    assert.match(uiSrc, /validateCertificationConditionInput/);
    assert.match(uiSrc, /buildCertificationRulePayload/);
  });
});
