import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  generateRejectionReasons,
  REJECTION_REASON_CODES,
  sanitizeEligibilityResultForStudent,
} from "../src/modules/eligibility/rejectionReason.service.js";

function makeRuleSet(rootGroup) {
  return { active: true, ruleSetVersion: 1, rootGroup };
}

function makeBaseContext(overrides = {}) {
  return {
    studentId: "stu-1",
    institute: { id: "inst-1" },
    academic: {
      cgpa: 8.2,
      percentage: 82,
    },
    backlog: {
      active: 0,
      historical: 0,
    },
    department: { id: "dept-cse", name: "CSE" },
    branch: { id: "dept-cse", name: "CSE" },
    course: { id: "course-btech", name: "B.Tech" },
    program: { id: "course-btech", name: "B.Tech" },
    batch: { value: "2026" },
    skills: ["React", "Node.js"],
    certifications: [
      { id: "c-aws", title: "AWS Cloud Practitioner", status: "active", doesNotExpire: true },
    ],
    ...overrides,
  };
}

describe("S4-14 Rejection Reason Unit Tests — All Condition Types", () => {
  it("handles CGPA pass, below min, above max, and missing data", () => {
    const minRule = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
      groups: [],
    });

    assert.deepEqual(evaluateEligibilityRuleSet(minRule, makeBaseContext()).rejection_reasons, []);

    const lowRes = evaluateEligibilityRuleSet(
      minRule,
      makeBaseContext({ academic: { cgpa: 6.4, percentage: 80, activeBacklogs: 0, historicalBacklogs: 0 } }),
    );
    assert.equal(lowRes.eligible, false);
    assert.equal(lowRes.rejection_reasons.length, 1);
    assert.equal(lowRes.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);
    assert.equal(lowRes.rejection_reasons[0].actual_value, 6.4);
    assert.equal(lowRes.rejection_reasons[0].required_value, 7.0);

    const maxRule = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-cgpa-max", rule_type: "CGPA", operator: "LTE", value: 8.0 }],
      groups: [],
    });
    const highRes = evaluateEligibilityRuleSet(maxRule, makeBaseContext());
    assert.equal(highRes.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_ABOVE_REQUIRED);

    const missingRes = evaluateEligibilityRuleSet(
      minRule,
      makeBaseContext({ academic: { cgpa: null, percentage: 80, activeBacklogs: 0, historicalBacklogs: 0 } }),
    );
    assert.equal(missingRes.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_DATA_UNAVAILABLE);
    assert.equal(missingRes.rejection_reasons[0].actual_value, null);
  });

  it("handles Percentage pass, below min, above max, and missing data", () => {
    const minRule = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-pct", rule_type: "PERCENTAGE", operator: "GTE", value: 60 }],
      groups: [],
    });
    assert.deepEqual(evaluateEligibilityRuleSet(minRule, makeBaseContext()).rejection_reasons, []);

    const lowRes = evaluateEligibilityRuleSet(
      minRule,
      makeBaseContext({ academic: { cgpa: 8, percentage: 55, activeBacklogs: 0, historicalBacklogs: 0 } }),
    );
    assert.equal(lowRes.rejection_reasons[0].code, REJECTION_REASON_CODES.PERCENTAGE_BELOW_REQUIRED);

    const maxRule = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-pct-max", rule_type: "PERCENTAGE", operator: "LTE", value: 75 }],
      groups: [],
    });
    const highRes = evaluateEligibilityRuleSet(maxRule, makeBaseContext());
    assert.equal(highRes.rejection_reasons[0].code, REJECTION_REASON_CODES.PERCENTAGE_ABOVE_REQUIRED);

    const missingRes = evaluateEligibilityRuleSet(
      minRule,
      makeBaseContext({ academic: { cgpa: 8, percentage: undefined, activeBacklogs: 0, historicalBacklogs: 0 } }),
    );
    assert.equal(missingRes.rejection_reasons[0].code, REJECTION_REASON_CODES.PERCENTAGE_DATA_UNAVAILABLE);
  });

  it("handles Active Backlogs and Historical Backlogs exceeded & missing data", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [
        { rule_id: "r-ab", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 0 },
        { rule_id: "r-hb", rule_type: "HISTORICAL_BACKLOGS", operator: "LTE", value: 1 },
      ],
      groups: [],
    });

    const exceeded = evaluateEligibilityRuleSet(
      ruleSet,
      makeBaseContext({ backlog: { active: 2, historical: 3 } }),
    );
    assert.deepEqual(
      exceeded.rejection_reasons.map((r) => r.code),
      [
        REJECTION_REASON_CODES.ACTIVE_BACKLOG_EXCEEDED,
        REJECTION_REASON_CODES.HISTORICAL_BACKLOG_EXCEEDED,
      ],
    );

    const missing = evaluateEligibilityRuleSet(
      ruleSet,
      makeBaseContext({ backlog: { active: null, historical: null } }),
    );
    assert.deepEqual(
      missing.rejection_reasons.map((r) => r.code),
      [
        REJECTION_REASON_CODES.ACTIVE_BACKLOG_DATA_UNAVAILABLE,
        REJECTION_REASON_CODES.HISTORICAL_BACKLOG_DATA_UNAVAILABLE,
      ],
    );
  });

  it("handles Department, Course, and Batch match, mismatch, and missing data", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [
        {
          rule_id: "r-dept",
          rule_type: "DEPARTMENT",
          operator: "IN",
          value: ["dept-cse", "dept-it"],
          metadata: { departmentNames: { "dept-cse": "CSE", "dept-it": "IT", "dept-mech": "Mechanical" } },
        },
        {
          rule_id: "r-course",
          rule_type: "COURSE",
          operator: "EQ",
          value: "course-btech",
          metadata: { courseNames: { "course-btech": "B.Tech", "course-mtech": "M.Tech" } },
        },
        { rule_id: "r-batch", rule_type: "BATCH", operator: "IN", value: ["2025", "2026"] },
      ],
      groups: [],
    });

    assert.deepEqual(evaluateEligibilityRuleSet(ruleSet, makeBaseContext()).rejection_reasons, []);

    const mismatch = evaluateEligibilityRuleSet(
      ruleSet,
      makeBaseContext({
        department: { id: "dept-mech", name: "Mechanical" },
        branch: { id: "dept-mech", name: "Mechanical" },
        course: { id: "course-mtech", name: "M.Tech" },
        program: { id: "course-mtech", name: "M.Tech" },
        batch: { value: "2024" },
      }),
    );
    assert.deepEqual(
      mismatch.rejection_reasons.map((r) => r.code),
      [
        REJECTION_REASON_CODES.DEPARTMENT_MISMATCH,
        REJECTION_REASON_CODES.COURSE_MISMATCH,
        REJECTION_REASON_CODES.BATCH_MISMATCH,
      ],
    );
    assert.equal(mismatch.rejection_reasons[0].actual_value, "Mechanical");

    const missing = evaluateEligibilityRuleSet(
      ruleSet,
      makeBaseContext({ department: null, branch: null, course: null, program: null, batch: null }),
    );
    assert.deepEqual(
      missing.rejection_reasons.map((r) => r.code),
      [
        REJECTION_REASON_CODES.DEPARTMENT_DATA_UNAVAILABLE,
        REJECTION_REASON_CODES.COURSE_DATA_UNAVAILABLE,
        REJECTION_REASON_CODES.BATCH_DATA_UNAVAILABLE,
      ],
    );
  });

  it("handles Skills (all present, one missing, multiple missing, unavailable)", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [
        {
          rule_id: "r-skills",
          rule_type: "SKILLS",
          operator: "CONTAINS",
          value: ["React", "Node.js", "TypeScript"],
        },
      ],
      groups: [],
    });

    assert.deepEqual(
      evaluateEligibilityRuleSet(
        ruleSet,
        makeBaseContext({
          skills: ["React", "Node.js", "TypeScript"],
        }),
      ).rejection_reasons,
      [],
    );

    const oneMissing = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(oneMissing.rejection_reasons[0].code, REJECTION_REASON_CODES.REQUIRED_SKILL_MISSING);
    assert.deepEqual(oneMissing.rejection_reasons[0].missing_skills, ["TypeScript"]);

    const multiMissing = evaluateEligibilityRuleSet(
      ruleSet,
      makeBaseContext({ skills: ["Python"] }),
    );
    assert.deepEqual(multiMissing.rejection_reasons[0].missing_skills, [
      "React",
      "Node.js",
      "TypeScript",
    ]);

    const missingData = evaluateEligibilityRuleSet(ruleSet, makeBaseContext({ skills: [] }));
    assert.equal(missingData.rejection_reasons[0].code, REJECTION_REASON_CODES.SKILL_DATA_UNAVAILABLE);
  });

  it("handles Certifications (present, missing, multiple missing, unavailable)", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [
        {
          rule_id: "r-cert",
          rule_type: "CERTIFICATION",
          operator: "CONTAINS",
          value: ["AWS Cloud Practitioner", "Docker Certified"],
        },
      ],
      groups: [],
    });

    assert.deepEqual(
      evaluateEligibilityRuleSet(
        ruleSet,
        makeBaseContext({
          certifications: [
            { title: "AWS Cloud Practitioner", status: "active", doesNotExpire: true },
            { title: "Docker Certified", status: "active", doesNotExpire: true },
          ],
        }),
      ).rejection_reasons,
      [],
    );

    const oneMissing = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(
      oneMissing.rejection_reasons[0].code,
      REJECTION_REASON_CODES.REQUIRED_CERTIFICATION_MISSING,
    );
    assert.deepEqual(oneMissing.rejection_reasons[0].missing_certifications, ["Docker Certified"]);

    const missingData = evaluateEligibilityRuleSet(ruleSet, makeBaseContext({ certifications: [] }));
    assert.equal(
      missingData.rejection_reasons[0].code,
      REJECTION_REASON_CODES.CERTIFICATION_DATA_UNAVAILABLE,
    );
  });
});

describe("S4-14 AND / OR, Nested Rules, Ordering, Deduplication & Privacy", () => {
  it("AND(PASS, OR(FAIL, PASS)) is ELIGIBLE with no rejection reasons", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
      groups: [
        {
          group_id: "or-skills",
          logic: "OR",
          rules: [
            { rule_id: "r-ang", rule_type: "SKILLS", operator: "CONTAINS", value: ["Angular"] },
            { rule_id: "r-react", rule_type: "SKILLS", operator: "CONTAINS", value: ["React"] },
          ],
          groups: [],
        },
      ],
    });

    const res = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(res.eligible, true);
    assert.deepEqual(res.rejection_reasons, []);
  });

  it("AND(PASS, OR(FAIL, FAIL)) is INELIGIBLE with OR-branch rejection reasons only", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [{ rule_id: "r-cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
      groups: [
        {
          group_id: "or-skills",
          logic: "OR",
          rules: [
            { rule_id: "r-ang", rule_type: "SKILLS", operator: "CONTAINS", value: ["Angular"] },
            { rule_id: "r-go", rule_type: "SKILLS", operator: "CONTAINS", value: ["Go"] },
          ],
          groups: [],
        },
      ],
    });

    const res = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(res.eligible, false);
    assert.equal(res.rejection_reasons.length, 2);
    assert.deepEqual(
      res.rejection_reasons.map((r) => r.missing_skills[0]),
      ["Angular", "Go"],
    );
  });

  it("nested (FAIL AND PASS) OR (PASS AND PASS) is ELIGIBLE and suppresses failed OR branch", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "OR",
      rules: [],
      groups: [
        {
          group_id: "branch-1",
          logic: "AND",
          rules: [
            { rule_id: "r-cgpa-high", rule_type: "CGPA", operator: "GTE", value: 9.5 },
            { rule_id: "r-pct", rule_type: "PERCENTAGE", operator: "GTE", value: 60 },
          ],
          groups: [],
        },
        {
          group_id: "branch-2",
          logic: "AND",
          rules: [
            { rule_id: "r-dept", rule_type: "DEPARTMENT", operator: "IN", value: ["dept-cse"] },
            { rule_id: "r-react", rule_type: "SKILLS", operator: "CONTAINS", value: ["React"] },
          ],
          groups: [],
        },
      ],
    });

    const res = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(res.eligible, true);
    assert.deepEqual(res.rejection_reasons, []);
  });

  it("orders multiple AND failures deterministically and deduplicates identical conditions", () => {
    const ruleSet = makeRuleSet({
      group_id: "root",
      logic: "AND",
      rules: [
        { rule_id: "r-dept", rule_type: "DEPARTMENT", operator: "IN", value: ["dept-it"], priority: 1 },
        { rule_id: "r-pct", rule_type: "PERCENTAGE", operator: "GTE", value: 90, priority: 2 },
        { rule_id: "r-cgpa-1", rule_type: "CGPA", operator: "GTE", value: 9.0, priority: 3 },
        { rule_id: "r-cgpa-2", rule_type: "CGPA", operator: "GTE", value: 9.0, priority: 4 },
      ],
      groups: [],
    });

    const res = evaluateEligibilityRuleSet(ruleSet, makeBaseContext());
    assert.equal(res.eligible, false);
    assert.deepEqual(
      res.rejection_reasons.map((r) => r.code),
      [
        REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED,
        REJECTION_REASON_CODES.PERCENTAGE_BELOW_REQUIRED,
        REJECTION_REASON_CODES.DEPARTMENT_MISMATCH,
      ],
    );
  });

  it("sanitizeEligibilityResultForStudent strips internal ruleId and group_tree, and generator handles invalid input safely", () => {
    const safe = sanitizeEligibilityResultForStudent({
      student_id: "stu-1",
      opportunity_id: "job-1",
      eligible: false,
      status: "INELIGIBLE",
      group_tree: { groupId: "root", rules: [{ ruleId: "secret-rule" }] },
      conditions: [{ ruleId: "secret-rule" }],
      rejection_reasons: [
        {
          condition_type: "CGPA",
          code: REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED,
          message: "CGPA (6.4) is below the required minimum (7).",
          actual_value: 6.4,
          required_value: 7,
        },
      ],
    });
    assert.equal("group_tree" in safe, false);
    assert.equal("conditions" in safe, false);
    assert.equal(safe.rejection_reasons.length, 1);

    assert.deepEqual(generateRejectionReasons(null), []);
    assert.deepEqual(generateRejectionReasons({ eligible: true }), []);
  });
});
