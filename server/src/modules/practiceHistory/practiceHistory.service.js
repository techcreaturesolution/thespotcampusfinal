import mongoose from "mongoose";
import * as XLSX from "xlsx";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import tbl_test_series, { tbl_test_series_enrollment } from "../testSeries/testSeries.model.js";
import tbl_practice_schedule, {
  PRACTICE_SCHEDULE_STATUS,
  tbl_practice_registration,
} from "../scheduledPractice/scheduledPractice.model.js";
import tbl_company_mock_template, {
  tbl_company_mock_attempt_mapping,
} from "../companyMockTemplate/companyMockTemplate.model.js";
import tbl_mock_placement_campaign, {
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
} from "../mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  tbl_assignment_submission,
  tbl_assignment_submission_version,
} from "../assignment/assignment.model.js";
import Notification from "../notifications/notification.model.js";
import { TEST_NOTIFICATION_EVENT_TYPE } from "../notifications/testNotificationJob.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

function round2(val) {
  return Number(Number(val || 0).toFixed(2));
}

function sanitizeFormulaCell(val) {
  const str = String(val ?? "");
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

function assertStudentActor(actor = {}, query = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access Student Practice History");
  }
  if (query.student_id && String(query.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students cannot access another student's practice history");
  }
  return toObjectId(actor.userId, "student_id");
}

export async function getStudentPracticeHistory(query = {}, actor = {}, now = new Date()) {
  const studentId = assertStudentActor(actor, query);

  if (query.date_from && query.date_to && new Date(query.date_to) < new Date(query.date_from)) {
    throw httpError(400, "Invalid date range: date_to must be after date_from");
  }

  const [
    attempts,
    seriesEnrollments,
    schedRegs,
    compMappings,
    campRegs,
    campProgresses,
    assignSubs,
    assignVersions,
    notifications,
  ] = await Promise.all([
    isModelActive(TestAttempt, "find")
      ? resolveQuery(TestAttempt.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_test_series_enrollment, "find")
      ? resolveQuery(tbl_test_series_enrollment.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_practice_registration, "find")
      ? resolveQuery(tbl_practice_registration.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_company_mock_attempt_mapping, "find")
      ? resolveQuery(tbl_company_mock_attempt_mapping.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_registration, "find")
      ? resolveQuery(tbl_mock_campaign_registration.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_progress, "find")
      ? resolveQuery(tbl_mock_campaign_progress.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_assignment_submission, "find")
      ? resolveQuery(tbl_assignment_submission.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_assignment_submission_version, "find")
      ? resolveQuery(tbl_assignment_submission_version.find({ student_id: studentId }))
      : [],
    isModelActive(Notification, "find")
      ? resolveQuery(
          Notification.find({
            recipient_id: studentId,
            event_type: { $in: Object.values(TEST_NOTIFICATION_EVENT_TYPE) },
          }),
        )
      : [],
  ]);

  // Bulk fetch parent metadata (avoid N+1 queries)
  const mockIds = [...new Set(attempts.map((a) => a.mock_test_id).filter(Boolean).map(String))];
  const seriesIds = [...new Set(seriesEnrollments.map((e) => e.series_id).filter(Boolean).map(String))];
  const schedIds = [...new Set(schedRegs.map((r) => r.schedule_id).filter(Boolean).map(String))];
  const compTplIds = [...new Set(compMappings.map((m) => m.template_id).filter(Boolean).map(String))];
  const campIds = [...new Set(campRegs.map((r) => r.campaign_id).filter(Boolean).map(String))];
  const assignIds = [...new Set(assignSubs.map((s) => s.assignment_id).filter(Boolean).map(String))];

  const [mocks, seriesList, schedules, compTpls, campaigns, assignments] = await Promise.all([
    mockIds.length > 0 && isModelActive(MockTest, "find")
      ? resolveQuery(MockTest.find({ _id: { $in: mockIds } }))
      : [],
    seriesIds.length > 0 && isModelActive(tbl_test_series, "find")
      ? resolveQuery(tbl_test_series.find({ _id: { $in: seriesIds } }))
      : [],
    schedIds.length > 0 && isModelActive(tbl_practice_schedule, "find")
      ? resolveQuery(tbl_practice_schedule.find({ _id: { $in: schedIds } }))
      : [],
    compTplIds.length > 0 && isModelActive(tbl_company_mock_template, "find")
      ? resolveQuery(tbl_company_mock_template.find({ _id: { $in: compTplIds } }))
      : [],
    campIds.length > 0 && isModelActive(tbl_mock_placement_campaign, "find")
      ? resolveQuery(tbl_mock_placement_campaign.find({ _id: { $in: campIds } }))
      : [],
    assignIds.length > 0 && isModelActive(tbl_assignment, "find")
      ? resolveQuery(tbl_assignment.find({ _id: { $in: assignIds } }))
      : [],
  ]);

  const mockMap = new Map(mocks.map((m) => [String(m._id), m]));
  const seriesMap = new Map(seriesList.map((s) => [String(s._id), s]));
  const schedMap = new Map(schedules.map((s) => [String(s._id), s]));
  const compTplMap = new Map(compTpls.map((t) => [String(t._id), t]));
  const campMap = new Map(campaigns.map((c) => [String(c._id), c]));
  const assignMap = new Map(assignments.map((a) => [String(a._id), a]));
  const campProgMap = new Map(campProgresses.map((p) => [String(p.campaign_id), p]));

  const attemptById = new Map(attempts.map((a) => [String(a._id), a]));
  const compAttemptIds = new Set(compMappings.map((m) => String(m.attempt_id)));

  // Track attempt numbers per mock_test_id
  const attemptCounter = new Map();
  const sortedAttempts = [...attempts].sort(
    (a, b) => new Date(a.started_at || a.createdAt || 0) - new Date(b.started_at || b.createdAt || 0),
  );

  const timeline = [];

  // 1 & 3. Exam Attempts & Company Mocks (preserve every attempt separately without overwriting!)
  for (const att of sortedAttempts) {
    const mKey = att.mock_test_id ? String(att.mock_test_id) : String(att._id);
    const num = (attemptCounter.get(mKey) || 0) + 1;
    attemptCounter.set(mKey, num);

    const mock = att.mock_test_id ? mockMap.get(String(att.mock_test_id)) : null;
    const isCompanyMock = compAttemptIds.has(String(att._id));
    const compMap = isCompanyMock
      ? compMappings.find((m) => String(m.attempt_id) === String(att._id))
      : null;
    const compTpl = compMap ? compTplMap.get(String(compMap.template_id)) : null;

    timeline.push({
      id: `ATTEMPT:${att._id}`,
      source_id: String(att._id),
      activity_type: isCompanyMock ? "COMPANY_MOCK" : "EXAM_ATTEMPT",
      title: compTpl?.template_name || mock?.title || att.test_type || "Practice Test",
      company_name: compTpl?.company_name || mock?.company_name || null,
      attempt_number: num,
      activity_date: att.completed_at || att.started_at || att.createdAt || null,
      completion_date: att.completed_at || null,
      score: att.status === "completed" ? Number(att.score || 0) : null,
      total_marks: att.max_score || null,
      accuracy: att.status === "completed" ? Number(att.percentage ?? 0) : null,
      status: att.status === "completed" ? "COMPLETED" : "IN_PROGRESS",
      result_published: att.status === "completed",
      action_link: isCompanyMock
        ? "/dashboard/student/preparation/company-mocks"
        : `/dashboard/student/preparation/test-result/${att._id}`,
    });
  }

  // 2. Test Series Enrollments
  for (const enr of seriesEnrollments) {
    const ser = seriesMap.get(String(enr.series_id));
    timeline.push({
      id: `SERIES:${enr.series_id}`,
      source_id: String(enr.series_id),
      activity_type: "TEST_SERIES",
      title: ser?.title || "Test Series",
      company_name: null,
      attempt_number: null,
      activity_date: enr.enrolled_at || enr.createdAt || null,
      completion_date: enr.completed_at || null,
      score: null,
      total_marks: ser?.total_marks || null,
      accuracy: null,
      status: enr.status || "ENROLLED",
      result_published: false,
      action_link: "/dashboard/student/preparation/test-series",
    });
  }

  // 3. Scheduled Practice Tests (NEVER classify CANCELLED as MISSED!)
  for (const reg of schedRegs) {
    const sch = schedMap.get(String(reg.schedule_id));
    const endMs = sch?.end_at ? new Date(sch.end_at).getTime() : Infinity;
    let status = "SCHEDULED";
    if (sch?.status === PRACTICE_SCHEDULE_STATUS.CANCELLED) status = "CANCELLED";
    else if (reg.status === "COMPLETED") status = "COMPLETED";
    else if (endMs < now.getTime()) status = "MISSED";

    timeline.push({
      id: `SCHED:${reg.schedule_id}`,
      source_id: String(reg.schedule_id),
      activity_type: "SCHEDULED_PRACTICE",
      title: sch?.title || "Scheduled Practice Test",
      company_name: null,
      attempt_number: 1,
      activity_date: sch?.start_at || reg.registered_at || null,
      completion_date: null,
      score: null,
      total_marks: null,
      accuracy: null,
      status,
      result_published: false,
      action_link: "/dashboard/student/preparation/scheduled-tests",
    });
  }

  // 4. Mock Placement Campaigns (always clearly labeled simulated)
  for (const reg of campRegs) {
    const camp = campMap.get(String(reg.campaign_id));
    const prog = campProgMap.get(String(reg.campaign_id));
    timeline.push({
      id: `CAMP:${reg.campaign_id}`,
      source_id: String(reg.campaign_id),
      activity_type: "MOCK_CAMPAIGN",
      title: camp?.campaign_title || "Mock Placement Campaign",
      company_name: camp?.mock_company_name ? `${camp.mock_company_name} (Simulated)` : "Simulated",
      is_simulated: true,
      attempt_number: 1,
      activity_date: reg.registered_at || reg.createdAt || null,
      completion_date: camp?.status === "COMPLETED" ? camp.end_date : null,
      score: null,
      total_marks: null,
      accuracy: null,
      status: prog?.overall_status || reg.status || "REGISTERED",
      result_published: false,
      action_link: "/dashboard/student/preparation/mock-campaigns",
    });
  }

  // 5. Assignment Submission History (preserve submission versions & respect results_published!)
  for (const sub of assignSubs) {
    const assign = assignMap.get(String(sub.assignment_id));
    const versions = assignVersions.filter(
      (v) => String(v.assignment_id) === String(sub.assignment_id),
    );
    timeline.push({
      id: `ASSIGN:${sub.assignment_id}`,
      source_id: String(sub.assignment_id),
      activity_type: "ASSIGNMENT",
      title: assign?.title || "Assignment",
      company_name: null,
      attempt_number: sub.attempt_number || 1,
      submission_versions_count: versions.length || 1,
      activity_date: sub.submitted_at || sub.createdAt || null,
      completion_date: sub.submitted_at || null,
      score: sub.results_published ? sub.marks_obtained : null,
      total_marks: assign?.total_marks || null,
      accuracy: null,
      status: sub.status || "DRAFT",
      result_published: Boolean(sub.results_published),
      action_link: "/dashboard/student/preparation/assignments",
    });
  }

  // Apply filters
  let filtered = [...timeline];
  if (query.activity_type) {
    filtered = filtered.filter((t) => t.activity_type === String(query.activity_type).toUpperCase());
  }
  if (query.status) {
    filtered = filtered.filter((t) => t.status === String(query.status).toUpperCase());
  }
  if (query.company) {
    const c = String(query.company).trim().toLowerCase();
    filtered = filtered.filter((t) => (t.company_name || "").toLowerCase().includes(c));
  }
  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    filtered = filtered.filter(
      (t) =>
        (t.title || "").toLowerCase().includes(q) ||
        (t.company_name || "").toLowerCase().includes(q),
    );
  }
  if (query.date_from) {
    const fromMs = new Date(query.date_from).getTime();
    filtered = filtered.filter((t) => t.activity_date && new Date(t.activity_date).getTime() >= fromMs);
  }
  if (query.date_to) {
    const toMs = new Date(query.date_to).getTime();
    filtered = filtered.filter((t) => t.activity_date && new Date(t.activity_date).getTime() <= toMs);
  }

  // Sorting
  const sortMode = String(query.sort || "newest").toLowerCase();
  if (sortMode === "oldest") {
    filtered.sort((a, b) => new Date(a.activity_date || 0) - new Date(b.activity_date || 0));
  } else if (sortMode === "highest_score") {
    filtered.sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));
  } else if (sortMode === "lowest_score") {
    filtered.sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity));
  } else {
    filtered.sort((a, b) => new Date(b.activity_date || 0) - new Date(a.activity_date || 0));
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const paged = filtered.slice((page - 1) * limit, page * limit);

  const completedAttempts = attempts.filter((a) => a.status === "completed");
  const scores = completedAttempts.map((a) => Number(a.score || 0));

  return {
    summary: {
      total_activities: timeline.length,
      total_test_attempts: attempts.length,
      total_completed_tests: completedAttempts.length,
      total_assignments_submitted: assignSubs.filter((s) => s.status !== "DRAFT").length,
      total_company_mocks_attempted: compMappings.length,
      total_mock_campaigns_participated: campRegs.length,
      average_score:
        scores.length > 0 ? round2(scores.reduce((s, v) => s + v, 0) / scores.length) : 0,
      best_score: scores.length > 0 ? Math.max(...scores) : 0,
      latest_activity_date: filtered[0]?.activity_date || null,
    },
    timeline: {
      items: paged,
      total: filtered.length,
      page,
      limit,
    },
    // Notifications kept strictly separate from actual practice attempts!
    notification_history: notifications.map((n) => ({
      id: String(n._id),
      event_type: n.event_type,
      title: n.title,
      message: n.message,
      created_at: n.createdAt || null,
      is_read: Boolean(n.is_read),
    })),
    attempt_by_id_count: attemptById.size,
  };
}

export async function exportStudentPracticeHistory(query = {}, actor = {}, now = new Date()) {
  const data = await getStudentPracticeHistory({ ...query, page: 1, limit: 100 }, actor, now);
  const format = String(query.format || "xlsx").toLowerCase();

  const rows = [
    [
      "Activity Type",
      "Title",
      "Company / Org",
      "Attempt #",
      "Activity Date",
      "Score",
      "Total Marks",
      "Accuracy (%)",
      "Status",
      "Result Published",
    ],
    ...data.timeline.items.map((item) =>
      [
        item.activity_type,
        item.title,
        item.company_name || "-",
        item.attempt_number ?? "-",
        item.activity_date ? new Date(item.activity_date).toISOString() : "-",
        item.score ?? "-",
        item.total_marks ?? "-",
        item.accuracy ?? "-",
        item.status,
        item.result_published ? "Yes" : "No",
      ].map(sanitizeFormulaCell),
    ),
  ];

  if (format === "csv") {
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    return {
      contentType: "text/csv; charset=utf-8",
      filename: "student-practice-history.csv",
      buffer: Buffer.from(csv, "utf8"),
    };
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "PracticeHistory");
  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  return {
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: "student-practice-history.xlsx",
    buffer,
  };
}
