import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_company_mock_template, {
  COMPANY_MOCK_STATUS,
  QUESTION_SELECTION_MODE,
  tbl_company_mock_attempt_mapping,
  tbl_company_mock_question_rule,
  tbl_company_mock_section,
  tbl_company_mock_template_version,
} from "../src/modules/companyMockTemplate/companyMockTemplate.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_practice_schedule, {
  tbl_practice_session,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import {
  archiveCompanyMockTemplate,
  assignQuestionRules,
  configureTemplateSections,
  createCompanyMockTemplate,
  duplicateCompanyMockTemplate,
  generateMockExamFromTemplate,
  getAdminCompanyAnalytics,
  getCompanyMockTemplateDetails,
  getStudentCompanyAnalytics,
  getStudentCompanyMockDashboard,
  publishCompanyMockTemplate,
  scheduleCompanyMockTest,
  startCompanyMockAttempt,
  submitCompanyMockAttempt,
  updateCompanyMockTemplate,
} from "../src/modules/companyMockTemplate/companyMockTemplate.service.js";

const originals = {
  tplCreate: tbl_company_mock_template.create,
  tplFindOne: tbl_company_mock_template.findOne,
  tplFindById: tbl_company_mock_template.findById,
  tplFind: tbl_company_mock_template.find,
  secCreate: tbl_company_mock_section.create,
  secDeleteMany: tbl_company_mock_section.deleteMany,
  secFind: tbl_company_mock_section.find,
  ruleCreate: tbl_company_mock_question_rule.create,
  ruleDeleteMany: tbl_company_mock_question_rule.deleteMany,
  ruleFind: tbl_company_mock_question_rule.find,
  verCreate: tbl_company_mock_template_version.create,
  verFindOne: tbl_company_mock_template_version.findOne,
  verFind: tbl_company_mock_template_version.find,
  mapCreate: tbl_company_mock_attempt_mapping.create,
  mapFindOne: tbl_company_mock_attempt_mapping.findOne,
  mapFind: tbl_company_mock_attempt_mapping.find,
  companyFindById: tbl_company.findById,
  mockCreate: MockTest.create,
  mockFindById: MockTest.findById,
  questionFind: Question.find,
  attemptCreate: TestAttempt.create,
  attemptFindOne: TestAttempt.findOne,
  attemptFindById: TestAttempt.findById,
  attemptFind: TestAttempt.find,
  tpoFindById: tbl_tpo.findById,
  schCreate: tbl_practice_schedule.create,
  schFind: tbl_practice_schedule.find,
  sessCreate: tbl_practice_session.create,
};

afterEach(() => {
  tbl_company_mock_template.create = originals.tplCreate;
  tbl_company_mock_template.findOne = originals.tplFindOne;
  tbl_company_mock_template.findById = originals.tplFindById;
  tbl_company_mock_template.find = originals.tplFind;
  tbl_company_mock_section.create = originals.secCreate;
  tbl_company_mock_section.deleteMany = originals.secDeleteMany;
  tbl_company_mock_section.find = originals.secFind;
  tbl_company_mock_question_rule.create = originals.ruleCreate;
  tbl_company_mock_question_rule.deleteMany = originals.ruleDeleteMany;
  tbl_company_mock_question_rule.find = originals.ruleFind;
  tbl_company_mock_template_version.create = originals.verCreate;
  tbl_company_mock_template_version.findOne = originals.verFindOne;
  tbl_company_mock_template_version.find = originals.verFind;
  tbl_company_mock_attempt_mapping.create = originals.mapCreate;
  tbl_company_mock_attempt_mapping.findOne = originals.mapFindOne;
  tbl_company_mock_attempt_mapping.find = originals.mapFind;
  tbl_company.findById = originals.companyFindById;
  MockTest.create = originals.mockCreate;
  MockTest.findById = originals.mockFindById;
  Question.find = originals.questionFind;
  TestAttempt.create = originals.attemptCreate;
  TestAttempt.findOne = originals.attemptFindOne;
  TestAttempt.findById = originals.attemptFindById;
  TestAttempt.find = originals.attemptFind;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_practice_schedule.create = originals.schCreate;
  tbl_practice_schedule.find = originals.schFind;
  tbl_practice_session.create = originals.sessCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-04 Company-Specific Mock Templates Service", () => {
  test("createCompanyMockTemplate associates existing company, blocks duplicate codes, and enforces RBAC", async () => {
    const instId = oid();
    const companyId = oid();
    const tpoActor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };

    await assert.rejects(
      () =>
        createCompanyMockTemplate(
          { template_name: "Student Hack", template_code: "HACK", company_id: String(companyId) },
          { userId: String(oid()), role: "Student" },
        ),
      /Only Admin, TPO, or College/i,
    );

    tbl_company.findById = async () => ({
      _id: companyId,
      company_name: "TCS",
      display_name: "TCS",
      logo_url: "https://cdn.example.com/tcs.png",
    });
    tbl_company_mock_template.findOne = async () => ({ _id: oid(), template_code: "TCS_NQT_01" });

    await assert.rejects(
      () =>
        createCompanyMockTemplate(
          {
            template_name: "TCS NQT Mock",
            template_code: "TCS_NQT_01",
            company_id: String(companyId),
            total_questions: 30,
            total_marks: 30,
            total_duration_minutes: 45,
          },
          tpoActor,
        ),
      /already exists/i,
    );

    tbl_company_mock_template.findOne = async () => null;
    tbl_company_mock_template.create = async (d) => ({ _id: oid(), ...d });
    tbl_company_mock_template_version.create = async (d) => ({ _id: oid(), ...d });

    const created = await createCompanyMockTemplate(
      {
        template_name: "TCS NQT Mock",
        template_code: "tcs_nqt_01",
        company_id: String(companyId),
        job_role: "Ninja",
        total_questions: 30,
        total_marks: 30,
        total_duration_minutes: 45,
      },
      tpoActor,
    );
    assert.equal(created.company_name, "TCS");
    assert.equal(created.template_code, "TCS_NQT_01");
    assert.equal(created.status, COMPANY_MOCK_STATUS.DRAFT);
    assert.equal(created.current_version, 1);
  });

  test("configureTemplateSections validates question/mark/duration totals and difficulty distribution", async () => {
    const instId = oid();
    const tplId = oid();
    const actor = { userId: String(oid()), role: "Admin", instituteId: String(instId) };

    tbl_company_mock_template.findById = async () => ({
      _id: tplId,
      institute_id: instId,
      total_questions: 20,
      total_marks: 20,
      total_duration_minutes: 30,
      current_version: 1,
    });

    await assert.rejects(
      () =>
        configureTemplateSections(
          String(tplId),
          [{ section_name: "Quant", question_count: 10 }],
          actor,
        ),
      /must match template total_questions/i,
    );

    tbl_company_mock_section.deleteMany = async () => ({});
    tbl_company_mock_section.create = async (d) => ({ _id: oid(), ...d });

    const sections = await configureTemplateSections(
      String(tplId),
      [
        {
          section_name: "Quantitative Aptitude",
          question_count: 10,
          marks_per_question: 1,
          section_duration_minutes: 15,
          difficulty_distribution: { easy: 4, medium: 4, hard: 2 },
        },
        {
          section_name: "Technical MCQs",
          question_count: 10,
          marks_per_question: 1,
          section_duration_minutes: 15,
          difficulty_distribution: { easy: 3, medium: 5, hard: 2 },
        },
      ],
      actor,
    );
    assert.equal(sections.length, 2);
  });

  test("assignQuestionRules & generateMockExamFromTemplate select unique questions and reuse S10-01 MockTest", async () => {
    const instId = oid();
    const tplId = oid();
    const q1 = oid();
    const q2 = oid();
    const q3 = oid();
    const actor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };

    const tplDoc = {
      _id: tplId,
      institute_id: instId,
      company_name: "Infosys",
      template_name: "Infosys OA Mock",
      total_questions: 3,
      total_marks: 6,
      total_duration_minutes: 30,
      negative_marking: true,
      negative_mark_value: 0.5,
      passing_percentage: 40,
      shuffle_questions: false,
      current_version: 1,
      save: async function () {
        return this;
      },
    };
    tbl_company_mock_template.findById = async () => tplDoc;
    tbl_company_mock_question_rule.deleteMany = async () => ({});
    tbl_company_mock_question_rule.create = async (d) => ({ _id: oid(), ...d });

    const rules = await assignQuestionRules(
      String(tplId),
      [
        {
          selection_mode: QUESTION_SELECTION_MODE.FIXED,
          fixed_question_ids: [String(q1), String(q2)],
          question_count: 2,
        },
        {
          selection_mode: QUESTION_SELECTION_MODE.RANDOM,
          difficulties: ["medium"],
          question_count: 1,
        },
      ],
      actor,
    );
    assert.equal(rules.length, 2);

    tbl_company_mock_question_rule.find = async () => rules;
    Question.find = async (filter) => {
      if (filter._id) return [{ _id: q1 }, { _id: q2 }];
      return [{ _id: q2 }, { _id: q3 }]; // q2 is duplicate, should be skipped!
    };
    MockTest.create = async (d) => ({ _id: oid(), ...d });

    const generated = await generateMockExamFromTemplate(String(tplId), actor);
    assert.equal(generated.questionCount, 3);
    assert.equal(generated.mockTest.test_type, "company");
    assert.equal(generated.mockTest.negative_marking, true);
    assert.ok(tplDoc.generated_mock_test_id);
  });

  test("updateCompanyMockTemplate versions PUBLISHED template, preserves history, and archive/duplicate work", async () => {
    const instId = oid();
    const tplId = oid();
    const actor = { userId: String(oid()), role: "Admin", instituteId: String(instId) };

    const tplDoc = {
      _id: tplId,
      institute_id: instId,
      company_id: oid(),
      company_name: "Wipro",
      template_name: "Wipro NLTH",
      template_code: "WIPRO_NLTH",
      total_questions: 10,
      total_marks: 10,
      total_duration_minutes: 20,
      status: COMPANY_MOCK_STATUS.PUBLISHED,
      current_version: 1,
      generated_mock_test_id: oid(),
      save: async function () {
        return this;
      },
    };
    const prevVerDoc = {
      template_id: tplId,
      version_number: 1,
      status: COMPANY_MOCK_STATUS.PUBLISHED,
      save: async function () {
        return this;
      },
    };

    tbl_company_mock_template.findById = async () => tplDoc;
    tbl_company_mock_template_version.findOne = async ({ version_number }) =>
      version_number === 1 ? prevVerDoc : null;
    tbl_company_mock_template_version.create = async (d) => ({ _id: oid(), ...d });

    const updated = await updateCompanyMockTemplate(
      String(tplId),
      { total_duration_minutes: 25 },
      actor,
    );
    assert.equal(updated.current_version, 2);
    assert.equal(updated.status, COMPANY_MOCK_STATUS.DRAFT);
    assert.equal(prevVerDoc.status, COMPANY_MOCK_STATUS.ARCHIVED);

    const published = await publishCompanyMockTemplate(String(tplId), actor);
    assert.equal(published.status, COMPANY_MOCK_STATUS.PUBLISHED);

    tbl_company_mock_template.create = async (d) => ({ _id: oid(), ...d });
    const dup = await duplicateCompanyMockTemplate(String(tplId), actor);
    assert.equal(dup.status, COMPANY_MOCK_STATUS.DRAFT);
    assert.match(dup.template_name, /\(Copy\)$/);

    const archived = await archiveCompanyMockTemplate(String(tplId), actor);
    assert.equal(archived.status, COMPANY_MOCK_STATUS.ARCHIVED);
  });

  test("Student cannot access unpublished template, attempt limit & frozen scoring with negative marking work", async () => {
    const tplId = oid();
    const stuId = oid();
    const mockId = oid();
    const q1 = oid();
    const q2 = oid();

    tbl_company_mock_template.findById = async () => ({
      _id: tplId,
      status: COMPANY_MOCK_STATUS.DRAFT,
      is_deleted: false,
    });
    await assert.rejects(
      () => getCompanyMockTemplateDetails(String(tplId), { userId: String(stuId), role: "Student" }),
      /not accessible to students/i,
    );
    await assert.rejects(
      () => startCompanyMockAttempt(String(tplId), { userId: String(stuId), role: "Student" }),
      /not published yet/i,
    );

    const pubTpl = {
      _id: tplId,
      company_id: oid(),
      template_name: "Accenture OA",
      status: COMPANY_MOCK_STATUS.PUBLISHED,
      generated_mock_test_id: mockId,
      total_questions: 2,
      total_marks: 4,
      total_duration_minutes: 20,
      passing_percentage: 50,
      negative_marking: true,
      negative_mark_value: 0.5,
      max_attempts: 1,
      current_version: 2,
      shuffle_options: false,
      show_results_immediately: true,
      is_deleted: false,
    };
    tbl_company_mock_template.findById = async () => pubTpl;
    MockTest.findById = async () => ({ _id: mockId, questions: [q1, q2] });
    TestAttempt.findOne = async () => null;
    tbl_company_mock_attempt_mapping.find = async () => [{ _id: oid() }];

    await assert.rejects(
      () => startCompanyMockAttempt(String(tplId), { userId: String(stuId), role: "Student" }),
      /Maximum attempt limit reached/i,
    );

    // Fresh attempt
    tbl_company_mock_attempt_mapping.find = async () => [];
    tbl_company_mock_section.find = async () => [];
    Question.find = async () => [
      {
        _id: q1,
        question_text: "Q1",
        options: [{ _id: oid(), text: "A" }, { _id: oid(), text: "B" }],
        correct_option_index: 1,
        explanation: "Ans B",
      },
      {
        _id: q2,
        question_text: "Q2",
        options: [{ _id: oid(), text: "X" }, { _id: oid(), text: "Y" }],
        correct_option_index: 0,
        explanation: "Ans X",
      },
    ];
    let createdAttempt = null;
    TestAttempt.create = async (d) => {
      createdAttempt = { _id: oid(), status: "in_progress", ...d, save: async function () { return this; } };
      return createdAttempt;
    };
    let createdMapping = null;
    tbl_company_mock_attempt_mapping.create = async (d) => {
      createdMapping = { _id: oid(), ...d };
      return createdMapping;
    };

    const started = await startCompanyMockAttempt(String(tplId), {
      userId: String(stuId),
      role: "Student",
    });
    assert.equal(started.questions.length, 2);
    assert.equal("correct_option_index" in started.questions[0], false);
    assert.equal(started.version_number, 2);
    assert.equal(createdMapping.frozen_config.negative_mark_value, 0.5);

    // Submit 1 right (+2) and 1 wrong (-0.5) => 1.5 / 4 = 37.5% (< 50% fail)
    TestAttempt.findById = async () => createdAttempt;
    tbl_company_mock_attempt_mapping.findOne = async () => createdMapping;
    const submitted = await submitCompanyMockAttempt(
      String(createdAttempt._id),
      [
        { question_id: String(q1), selected_option: 1 },
        { question_id: String(q2), selected_option: 1 },
      ],
      { userId: String(stuId), role: "Student" },
    );
    assert.equal(submitted.attempt.score, 1.5);
    assert.equal(submitted.attempt.percentage, 37.5);
    assert.equal(submitted.attempt.passed, false);
  });

  test("Student dashboard, company analytics, and S10-03 scheduled mock integration work", async () => {
    const instId = oid();
    const stuId = oid();
    const compId = oid();
    const tplId = oid();
    const mockId = oid();
    const attId = oid();

    tbl_company_mock_template.find = async () => [
      {
        _id: tplId,
        company_id: compId,
        company_name: "Capgemini",
        template_name: "Capgemini Mock",
        generated_mock_test_id: mockId,
        total_questions: 10,
        total_marks: 10,
        total_duration_minutes: 20,
        max_attempts: 3,
      },
    ];
    tbl_company_mock_attempt_mapping.find = async () => [
      { template_id: tplId, company_id: compId, attempt_id: attId },
    ];
    TestAttempt.find = async () => [
      { _id: attId, status: "completed", score: 8, percentage: 80, completed_at: new Date() },
    ];
    tbl_practice_schedule.find = async () => [{ _id: oid(), mock_test_id: mockId, title: "Scheduled Capgemini" }];

    const dash = await getStudentCompanyMockDashboard({}, { userId: String(stuId), role: "Student" });
    assert.equal(dash.companies.length, 1);
    assert.equal(dash.completed.length, 1);
    assert.equal(dash.upcoming_scheduled.length, 1);

    const stuAnalytics = await getStudentCompanyAnalytics({ userId: String(stuId), role: "Student" });
    assert.equal(stuAnalytics.total_attempts, 1);
    assert.equal(stuAnalytics.company_summary[0].best_score, 8);

    const adminAnalytics = await getAdminCompanyAnalytics({}, { userId: String(oid()), role: "Admin", instituteId: String(instId) });
    assert.equal(adminAnalytics.total_templates, 1);
    assert.equal(adminAnalytics.total_attempts, 1);

    // S10-03 scheduleCompanyMockTest
    tbl_company_mock_template.findById = async () => ({
      _id: tplId,
      institute_id: instId,
      company_name: "Capgemini",
      template_name: "Capgemini Mock",
      generated_mock_test_id: mockId,
      total_duration_minutes: 20,
      max_attempts: 2,
    });
    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 20 });
    tbl_practice_schedule.create = async (d) => ({ _id: oid(), ...d });
    tbl_practice_session.create = async (d) => ({ _id: oid(), ...d });

    const scheduled = await scheduleCompanyMockTest(
      String(tplId),
      { start_at: "2026-12-20T10:00:00Z", end_at: "2026-12-20T11:00:00Z" },
      { userId: String(oid()), role: "TPO", instituteId: String(instId) },
    );
    assert.equal(String(scheduled.mock_test_id), String(mockId));
  });
});
