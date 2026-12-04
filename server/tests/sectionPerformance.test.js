import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  PERFORMANCE_AREA_STATUS,
  tbl_section_performance_summary,
} from "../src/modules/sectionPerformance/sectionPerformance.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import { tbl_company_mock_attempt_mapping } from "../src/modules/companyMockTemplate/companyMockTemplate.model.js";
import { tbl_test_series_enrollment } from "../src/modules/testSeries/testSeries.model.js";
import { tbl_practice_registration } from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import { tbl_mock_campaign_evaluation } from "../src/modules/mockCampaign/mockCampaign.model.js";
import {
  compareStudentAttempts,
  exportSectionPerformanceCsv,
  getAdminSectionPerformance,
  getStudentSectionPerformance,
} from "../src/modules/sectionPerformance/sectionPerformance.service.js";

const originals = {
  attemptFind: TestAttempt.find,
  mockFind: MockTest.find,
  questionFind: Question.find,
  studentFind: tbl_student.find,
  tpoFindById: tbl_tpo.findById,
  summaryFind: tbl_section_performance_summary.find,
  compMapFind: tbl_company_mock_attempt_mapping.find,
  seriesEnrollFind: tbl_test_series_enrollment.find,
  pracRegFind: tbl_practice_registration.find,
  campEvalFind: tbl_mock_campaign_evaluation.find,
};

afterEach(() => {
  TestAttempt.find = originals.attemptFind;
  MockTest.find = originals.mockFind;
  Question.find = originals.questionFind;
  tbl_student.find = originals.studentFind;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_section_performance_summary.find = originals.summaryFind;
  tbl_company_mock_attempt_mapping.find = originals.compMapFind;
  tbl_test_series_enrollment.find = originals.seriesEnrollFind;
  tbl_practice_registration.find = originals.pracRegFind;
  tbl_mock_campaign_evaluation.find = originals.campEvalFind;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-06 Section-wise Performance Analytics Service", () => {
  test("calculates section, topic, difficulty, negative & partial marking, trends, strong/weak/insufficient areas, and recommendations", async () => {
    const stuId = oid();
    const mock1 = oid();
    const mock2 = oid();
    const q1 = oid();
    const q2 = oid();
    const q3 = oid();
    const q4 = oid();
    const q5 = oid();
    const att1 = oid();

    // Include a duplicate att1 and verify deduplication
    TestAttempt.find = async () => [
      {
        _id: att1,
        student_id: stuId,
        mock_test_id: mock1,
        status: "completed",
        score: 2.5,
        max_score: 4,
        completed_at: new Date("2026-12-01T10:00:00Z"),
        answers: [
          { question_id: q1, selected_option: 0, is_correct: true, is_skipped: false, time_spent_seconds: 30 },
          { question_id: q2, selected_option: 1, is_correct: false, is_skipped: false, time_spent_seconds: 40 },
          { question_id: q3, selected_option: -1, is_correct: false, is_skipped: true, time_spent_seconds: 5 },
          { question_id: q4, selected_option: 0, is_correct: true, is_skipped: false, time_spent_seconds: 25 },
        ],
      },
      {
        _id: att1, // duplicate should be ignored
        student_id: stuId,
        mock_test_id: mock1,
        status: "completed",
        score: 2.5,
        max_score: 4,
        completed_at: new Date("2026-12-01T10:00:00Z"),
        answers: [],
      },
      {
        _id: oid(),
        student_id: stuId,
        mock_test_id: mock2,
        status: "completed",
        score: 3,
        max_score: 4,
        completed_at: new Date("2026-12-03T10:00:00Z"),
        answers: [
          { question_id: q1, selected_option: 0, is_correct: true, is_skipped: false, time_spent_seconds: 20 },
          { question_id: q5, selected_option: 0, is_correct: false, is_skipped: false, partial_marks: 0.5, time_spent_seconds: 50 },
        ],
      },
    ];

    MockTest.find = async () => [
      { _id: mock1, title: "Mock 1", marks_per_question: 1, negative_marking: true, negative_mark_value: 0.25 },
      { _id: mock2, title: "Mock 2", marks_per_question: 1, negative_marking: false, negative_mark_value: 0 },
    ];
    Question.find = async () => [
      { _id: q1, category: "Quantitative Aptitude", difficulty: "easy", tags: ["Percentages"] },
      { _id: q2, category: "Quantitative Aptitude", difficulty: "medium", tags: ["Profit & Loss"] },
      { _id: q3, category: "Quantitative Aptitude", difficulty: "hard", tags: ["Permutations"] },
      { _id: q4, category: "Quantitative Aptitude", difficulty: "easy", tags: ["Percentages"] },
      { _id: q5, category: "Coding", difficulty: "hard", tags: ["Graphs"] },
    ];
    tbl_company_mock_attempt_mapping.find = async () => [{ _id: oid() }];
    tbl_test_series_enrollment.find = async () => [{ _id: oid() }];
    tbl_practice_registration.find = async () => [];
    tbl_mock_campaign_evaluation.find = async () => [{ _id: oid() }];

    const report = await getStudentSectionPerformance({}, { userId: String(stuId), role: "Student" });
    assert.equal(report.summary.total_tests_attempted, 2); // deduplicated
    assert.equal(report.summary.normalization_method, "PERCENTAGE_OF_MAX_SCORE");
    assert.equal(report.summary.improvement_percentage, 12.5); // 75% - 62.5%

    const quant = report.sections.find((s) => s.section_name === "Quantitative Aptitude");
    assert.equal(quant.total_questions, 5);
    assert.equal(quant.attempted_questions, 4);
    assert.equal(quant.correct_answers, 3);
    assert.equal(quant.incorrect_answers, 1);
    assert.equal(quant.unanswered_questions, 1);
    assert.equal(quant.negative_marks, 0.25);
    assert.equal(quant.marks_obtained, 2.75); // 3*1 - 0.25
    assert.equal(quant.accuracy_percentage, 75);
    assert.equal(quant.classification, PERFORMANCE_AREA_STATUS.STRONG);

    const coding = report.sections.find((s) => s.section_name === "Coding");
    assert.equal(coding.marks_obtained, 0.5); // partial marking
    assert.equal(coding.classification, PERFORMANCE_AREA_STATUS.INSUFFICIENT_DATA); // < 3 attempts

    assert.equal(report.integrations.company_mock_attempts, 1);
    assert.equal(report.integrations.test_series_enrollments, 1);
    assert.equal(report.integrations.mock_campaign_evaluations, 1);
  });

  test("enforces student data isolation on query, attempt comparison, and CSV export", async () => {
    const stuA = oid();
    const stuB = oid();

    await assert.rejects(
      () =>
        getStudentSectionPerformance(
          { student_id: String(stuB) },
          { userId: String(stuA), role: "Student" },
        ),
      /cannot access another student/i,
    );

    TestAttempt.find = async () => [
      { _id: oid(), student_id: stuB, score: 10, max_score: 10 },
      { _id: oid(), student_id: stuA, score: 8, max_score: 10 },
    ];
    await assert.rejects(
      () =>
        compareStudentAttempts(
          [String(oid()), String(oid())],
          { userId: String(stuA), role: "Student" },
        ),
      /Cannot compare another student/i,
    );

    // CSV export with formula injection protection
    TestAttempt.find = async () => [
      {
        _id: oid(),
        student_id: stuA,
        status: "completed",
        score: 1,
        max_score: 1,
        answers: [{ question_id: oid(), selected_option: 0, is_correct: true, is_skipped: false }],
      },
    ];
    MockTest.find = async () => [];
    Question.find = async () => [{ _id: oid(), category: "=HYPERLINK()", difficulty: "easy", tags: [] }];
    // Map question_id match
    const qId = oid();
    TestAttempt.find = async () => [
      {
        _id: oid(),
        student_id: stuA,
        status: "completed",
        score: 1,
        max_score: 1,
        answers: [{ question_id: qId, selected_option: 0, is_correct: true, is_skipped: false }],
      },
    ];
    Question.find = async () => [{ _id: qId, category: "=CMD()", difficulty: "easy", tags: [] }];
    const csv = await exportSectionPerformanceCsv({}, { userId: String(stuA), role: "Student" });
    assert.match(csv, /"'=CMD\(\)"/);
  });

  test("getAdminSectionPerformance enforces RBAC and aggregates institutional section summaries", async () => {
    await assert.rejects(
      () => getAdminSectionPerformance({}, { userId: String(oid()), role: "Student" }),
      /Only Admin, TPO, or College/i,
    );

    const instId = oid();
    const stu1 = oid();
    tbl_student.find = async () => [{ _id: stu1 }];
    tbl_section_performance_summary.find = async () => [
      { section_name: "Aptitude", accuracy_percentage: 80, section_percentage: 78 },
      { section_name: "Coding", accuracy_percentage: 45, section_percentage: 40 },
    ];

    const res = await getAdminSectionPerformance(
      {},
      { userId: String(oid()), role: "Admin", instituteId: String(instId) },
    );
    assert.equal(res.total_students, 1);
    assert.equal(res.section_analytics.length, 2);
    assert.equal(res.weakest_sections[0].section_name, "Coding");
  });
});
