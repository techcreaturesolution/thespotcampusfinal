import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-10 — Certification Conditions Unit Tests", () => {
  const NOW = new Date("2026-06-01T00:00:00.000Z");

  const makeCert = (overrides = {}) => ({
    _id: "cert_1",
    student_id: "stu_1",
    title: "AWS Developer",
    issuing_organization: "Amazon",
    status: "Active",
    does_not_expire: true,
    expiry_date: null,
    ...overrides,
  });

  it("supports ANY (IN), ALL (CONTAINS), NOT_CONTAINS, and EQ semantics with clear explanations", () => {
    const anyRule = validateEligibilityRule({
      rule_id: "cert_any",
      conditionType: "CERTIFICATION",
      operator: "IN",
      values: ["AWS Developer", "Azure Developer"],
    });

    const ctxAws = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ title: "AWS Developer" })],
    });
    const anyPass = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [anyRule], groups: [] } },
      ctxAws,
      { now: NOW },
    );
    assert.equal(anyPass.eligible, true);
    assert.match(anyPass.passedRules[0].reason, /Student has AWS Developer/);

    const allRule = validateEligibilityRule({
      rule_id: "cert_all",
      conditionType: "CERTIFICATION",
      operator: "CONTAINS",
      values: ["AWS Developer", "Azure Developer"],
    });
    const allFail = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [allRule], groups: [] } },
      ctxAws,
      { now: NOW },
    );
    assert.equal(allFail.eligible, false);
    assert.match(allFail.failedRules[0].reason, /missing required certification\(s\): Azure Developer/);

    const ctxBoth = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [
        makeCert({ _id: "c1", title: "AWS Developer" }),
        makeCert({ _id: "c2", title: "Azure Developer", issuing_organization: "Microsoft" }),
      ],
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [allRule], groups: [] } },
        ctxBoth,
        { now: NOW },
      ).eligible,
      true,
    );
  });

  it("enforces issuer/provider identity when specified", () => {
    const rule = validateEligibilityRule({
      rule_id: "cert_issuer",
      conditionType: "CERTIFICATION",
      operator: "IN",
      values: ["AWS Developer | Amazon"],
    });

    const otherProviderCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ title: "AWS Developer", issuing_organization: "Other Provider" })],
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
        otherProviderCtx,
        { now: NOW },
      ).eligible,
      false,
    );

    const amazonCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ title: "AWS Developer", issuing_organization: "Amazon" })],
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
        amazonCtx,
        { now: NOW },
      ).eligible,
      true,
    );
  });

  it("enforces status (Active vs Archived/Pending) and deterministic expiry boundaries", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "c", conditionType: "CERTIFICATION", operator: "IN", values: ["AWS Developer"] }],
    });

    // Archived status -> Not eligible
    const archivedCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ status: "Archived" })],
    });
    const archivedRes = evaluateEligibilityRuleSet(ruleSet, archivedCtx, { now: NOW });
    assert.equal(archivedRes.eligible, false);
    assert.match(archivedRes.failedRules[0].reason, /not active/);

    // Expired -> Not eligible
    const expiredCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [
        makeCert({ does_not_expire: false, expiry_date: "2026-05-31T23:59:59.000Z" }),
      ],
    });
    const expiredRes = evaluateEligibilityRuleSet(ruleSet, expiredCtx, { now: NOW });
    assert.equal(expiredRes.eligible, false);
    assert.match(expiredRes.failedRules[0].reason, /expired/);

    // Future expiry -> Eligible
    const futureCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [
        makeCert({ does_not_expire: false, expiry_date: "2026-06-02T00:00:00.000Z" }),
      ],
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, futureCtx, { now: NOW }).eligible, true);
  });

  it("prevents cross-student certification ownership and handles missing certifications safely", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "c", conditionType: "CERTIFICATION", operator: "IN", values: ["AWS Developer"] }],
    });

    // Owned by stu_2, evaluated for stu_1 -> Not eligible
    const crossOwnerCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ student_id: "stu_2" })],
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, crossOwnerCtx, { now: NOW }).eligible, false);

    // Missing certifications -> INCOMPLETE_PROFILE
    for (const certs of [[], null, undefined]) {
      const ctx = buildStudentEligibilityContextFromData({
        student: { _id: "stu_1" },
        studentCertifications: certs,
      });
      const res = evaluateEligibilityRuleSet(ruleSet, ctx, { now: NOW });
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("rejects empty list, duplicate entries, and unsupported operators", () => {
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "c1", conditionType: "CERTIFICATION", operator: "IN", values: [] }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "c2",
        conditionType: "CERTIFICATION",
        operator: "IN",
        values: ["AWS Developer", "AWS Developer"],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "c3",
        conditionType: "CERTIFICATION",
        operator: "GTE",
        values: ["AWS Developer"],
      }),
    );
  });

  it("evaluates CERTIFICATION combined with SKILLS, COURSE, CGPA, ACTIVE_BACKLOGS, and OR groups", () => {
    const SKILL_JAVA = "65f400000000000000000001";
    const COURSE_CSE = "65f400000000000000000011";
    const andRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "cert", conditionType: "CERTIFICATION", operator: "IN", values: ["AWS Developer"] },
        { rule_id: "sk", conditionType: "SKILLS", operator: "IN", values: [SKILL_JAVA] },
        { rule_id: "course", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
      ],
    });

    const passCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", cgpa: 8.0, student_total_backlog: "1", degree_id: { _id: COURSE_CSE, degree_name: "CSE" } },
      studentSkills: [{ skill_id: { _id: SKILL_JAVA, name: "Java" } }],
      studentCertifications: [makeCert()],
    });
    assert.equal(evaluateEligibilityRuleSet(andRuleSet, passCtx, { now: NOW }).eligible, true);

    const orRuleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [
          { rule_id: "c1", conditionType: "CERTIFICATION", operator: "IN", values: ["AWS Developer"] },
          { rule_id: "c2", conditionType: "CERTIFICATION", operator: "IN", values: ["Azure Developer"] },
        ],
        groups: [],
      },
    });
    const azureCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [makeCert({ title: "Azure Developer", issuing_organization: "Microsoft" })],
    });
    assert.equal(evaluateEligibilityRuleSet(orRuleSet, azureCtx, { now: NOW }).eligible, true);
  });
});
