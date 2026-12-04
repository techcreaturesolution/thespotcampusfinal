import mongoose from "mongoose";
import { getStudentTestSeriesDashboard } from "../testSeries/testSeries.service.js";
import { getStudentScheduledDashboard } from "../scheduledPractice/scheduledPractice.service.js";
import { getStudentCompanyMockDashboard } from "../companyMockTemplate/companyMockTemplate.service.js";
import { getStudentMockCampaignDashboard } from "../mockCampaign/mockCampaign.service.js";
import { getStudentSectionPerformance } from "../sectionPerformance/sectionPerformance.service.js";
import { getStudentAssignmentDashboard } from "../assignment/assignment.service.js";
import tbl_notification from "../notifications/notification.model.js";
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

function assertStudentActor(actor = {}, query = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can access the Student Practice Dashboard");
  }
  if (query.student_id && String(query.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students cannot access another student's practice dashboard");
  }
  return toObjectId(actor.userId, "student_id");
}

function normalizeTestSeriesActivities(seriesDash) {
  if (!seriesDash) return [];
  const all = [
    ...(seriesDash.enrolled || []),
    ...(seriesDash.available || []),
    ...(seriesDash.completed || []),
  ];
  const seen = new Set();
  const out = [];
  for (const s of all) {
    const id = String(s._id);
    if (seen.has(id)) continue;
    seen.add(id);
    const completedFlag = Boolean(s.is_completed || s.enrollment?.status === "COMPLETED");
    const inProgressFlag = !completedFlag && Boolean(s.is_enrolled && (s.attempts_used || 0) > 0);
    const status = completedFlag ? "completed" : inProgressFlag ? "in_progress" : "active";
    out.push({
      id: `SERIES:${id}`,
      source_id: id,
      activity_type: "TEST_SERIES",
      title: s.title,
      organization: s.category || "Test Series",
      description: s.description || "",
      start_date: s.start_date || null,
      due_date: s.end_date || null,
      total_marks: s.total_marks || null,
      max_attempts: s.max_attempts || null,
      attempts_used: s.attempts_used || 0,
      best_score: s.best_score ?? null,
      status,
      action_label: completedFlag ? "View Result" : inProgressFlag ? "Continue Series" : "Start Series",
      action_link: "/dashboard/student/preparation/test-series",
    });
  }
  return out;
}

function normalizeScheduledActivities(schedDash, now) {
  if (!schedDash) return [];
  const all = [
    ...(schedDash.upcoming || []),
    ...(schedDash.ongoing || []),
    ...(schedDash.completed || []),
    ...(schedDash.missed || []),
  ];
  const seen = new Set();
  const out = [];
  for (const s of all) {
    const id = String(s._id);
    if (seen.has(id)) continue;
    seen.add(id);
    const endMs = s.end_at ? new Date(s.end_at).getTime() : Infinity;
    const isExpired = !s.is_completed && endMs < now.getTime();
    const status = s.is_completed
      ? "completed"
      : s.is_ongoing
        ? "active"
        : s.is_upcoming
          ? "upcoming"
          : isExpired
            ? "expired"
            : "pending";
    out.push({
      id: `SCHED:${id}`,
      source_id: id,
      activity_type: "SCHEDULED_PRACTICE",
      title: s.title,
      organization: "Scheduled Practice",
      description: s.description || "",
      start_date: s.start_at || null,
      due_date: s.end_at || null,
      duration_minutes: s.duration_minutes || null,
      max_attempts: s.max_attempts || 1,
      attempts_used: s.attempts_used || 0,
      best_score: null,
      status,
      action_label: s.is_ongoing ? "Start Test" : s.is_completed ? "View Result" : "View Schedule",
      action_link: "/dashboard/student/preparation/scheduled-tests",
    });
  }
  return out;
}

function normalizeCompanyMockActivities(compDash) {
  if (!compDash) return [];
  const out = [];
  for (const t of compDash.templates || []) {
    const id = String(t._id);
    const status = t.has_in_progress
      ? "in_progress"
      : (t.attempts_used || 0) > 0
        ? "completed"
        : "active";
    out.push({
      id: `COMP:${id}`,
      source_id: id,
      activity_type: "COMPANY_MOCK",
      title: t.template_name,
      organization: t.company_name || "Company Mock",
      description: t.job_role ? `Role: ${t.job_role}` : "",
      start_date: null,
      due_date: null,
      duration_minutes: t.total_duration_minutes || null,
      total_marks: t.total_marks || null,
      max_attempts: t.max_attempts || 3,
      attempts_used: t.attempts_used || 0,
      best_score: t.best_score ?? null,
      status,
      action_label: t.has_in_progress ? "Resume Mock" : status === "completed" ? "Retake Mock" : "Start Mock",
      action_link: "/dashboard/student/preparation/company-mocks",
    });
  }
  return out;
}

function normalizeCampaignActivities(campDash) {
  if (!campDash) return [];
  const out = [];
  for (const c of campDash.available || []) {
    const id = String(c._id);
    const status =
      c.status === "COMPLETED" || c.overall_status === "MOCK_SELECTED"
        ? "completed"
        : c.is_registered
          ? "in_progress"
          : "active";
    out.push({
      id: `CAMP:${id}`,
      source_id: id,
      activity_type: "MOCK_CAMPAIGN",
      title: c.campaign_title,
      organization: `${c.mock_company_name || "Simulated"} (Mock)`,
      description: c.description || "",
      start_date: c.start_date || null,
      due_date: c.end_date || null,
      max_attempts: 1,
      attempts_used: c.is_registered ? 1 : 0,
      best_score: null,
      status,
      action_label: c.is_registered ? "View Campaign Progress" : "View Campaign",
      action_link: "/dashboard/student/preparation/mock-campaigns",
    });
  }
  return out;
}

function normalizeAssignmentActivities(assignDash) {
  if (!assignDash) return [];
  const out = [];
  for (const a of assignDash.all || []) {
    const id = String(a._id);
    const status =
      a.submission_status === "EVALUATED" || a.submission_status === "SUBMITTED" || a.submission_status === "LATE_SUBMITTED"
        ? "completed"
        : a.is_overdue
          ? "overdue"
          : a.submission_status === "DRAFT"
            ? "in_progress"
            : "pending";
    out.push({
      id: `ASSIGN:${id}`,
      source_id: id,
      activity_type: "ASSIGNMENT",
      title: a.title,
      organization: a.category || "Assignment",
      description: a.description || "",
      start_date: a.start_at || null,
      due_date: a.effective_due_at || a.due_at || null,
      total_marks: a.total_marks || null,
      max_attempts: a.max_attempts || 1,
      attempts_used: a.attempts_used || 0,
      best_score: a.marks_obtained ?? null,
      status,
      action_label: status === "completed" ? "View Feedback" : status === "in_progress" ? "Resume Draft" : "Submit Assignment",
      action_link: "/dashboard/student/preparation/assignments",
    });
  }
  return out;
}

export async function getConsolidatedStudentPracticeDashboard(query = {}, actor = {}, now = new Date()) {
  const studentId = assertStudentActor(actor, query);

  const [seriesRes, schedRes, compRes, campRes, perfRes, assignRes, notifRes] =
    await Promise.allSettled([
      getStudentTestSeriesDashboard({}, actor),
      getStudentScheduledDashboard({}, actor, now),
      getStudentCompanyMockDashboard({}, actor),
      getStudentMockCampaignDashboard({}, actor),
      getStudentSectionPerformance({}, actor),
      getStudentAssignmentDashboard({}, actor, now),
      isModelActive(tbl_notification, "find")
        ? resolveQuery(tbl_notification.find({ recipient_id: studentId }))
        : [],
    ]);

  const moduleWarnings = [];
  const val = (res, name) => {
    if (res.status === "fulfilled") return res.value;
    moduleWarnings.push(`${name}: ${res.reason?.message || "unavailable"}`);
    return null;
  };

  const seriesDash = val(seriesRes, "testSeries");
  const schedDash = val(schedRes, "scheduledPractice");
  const compDash = val(compRes, "companyMocks");
  const campDash = val(campRes, "mockCampaigns");
  const perfReport = val(perfRes, "sectionPerformance");
  const assignDash = val(assignRes, "assignments");
  const notifications = val(notifRes, "notifications") || [];

  const allActivities = [
    ...normalizeTestSeriesActivities(seriesDash),
    ...normalizeScheduledActivities(schedDash, now),
    ...normalizeCompanyMockActivities(compDash),
    ...normalizeCampaignActivities(campDash),
    ...normalizeAssignmentActivities(assignDash),
  ];

  // Apply optional filters
  let filtered = [...allActivities];
  if (query.status) {
    filtered = filtered.filter((a) => a.status === String(query.status).toLowerCase());
  }
  if (query.activity_type) {
    filtered = filtered.filter((a) => a.activity_type === String(query.activity_type).toUpperCase());
  }
  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        (a.title || "").toLowerCase().includes(q) ||
        (a.organization || "").toLowerCase().includes(q),
    );
  }
  if (query.sort === "title") {
    filtered.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
  } else if (query.sort === "due_date") {
    filtered.sort(
      (a, b) =>
        new Date(a.due_date || "2099-12-31").getTime() -
        new Date(b.due_date || "2099-12-31").getTime(),
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const pagedActivities = filtered.slice((page - 1) * limit, page * limit);

  const completedCount = allActivities.filter((a) => a.status === "completed").length;
  const inProgressCount = allActivities.filter((a) => a.status === "in_progress").length;
  const pendingCount = allActivities.filter((a) => ["pending", "active", "upcoming"].includes(a.status)).length;
  const completionPct =
    allActivities.length > 0 ? Number(((completedCount / allActivities.length) * 100).toFixed(2)) : 0;

  const upcoming = allActivities
    .filter((a) => ["upcoming", "active", "pending"].includes(a.status) && a.due_date && new Date(a.due_date).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.due_date) - new Date(b.due_date));

  const continuePractice = allActivities.filter((a) => a.status === "in_progress");

  const recentActivity = (perfReport?.trends || [])
    .slice()
    .reverse()
    .slice(0, 10)
    .map((t) => ({
      event_title: `Completed ${t.title}`,
      activity_type: "ASSESSMENT",
      timestamp: t.completed_at,
      status: `${t.normalized_percentage}%`,
      link: "/dashboard/student/preparation/section-performance",
    }));

  const recommendations = [
    ...(perfReport?.recommendations || []),
    ...(pendingCount > 0
      ? [
          {
            type: "PENDING_WORK",
            message: `You have ${pendingCount} pending or active practice activities`,
            link: "/dashboard/student/preparation/assignments",
          },
        ]
      : []),
  ];

  return {
    summary: {
      total_activities: allActivities.length,
      tests_attempted: perfReport?.summary?.total_tests_attempted ?? 0,
      tests_remaining: pendingCount,
      upcoming_scheduled_tests: schedDash?.upcoming?.length ?? 0,
      active_test_series: seriesDash?.enrolled?.length ?? 0,
      company_mocks_attempted: compDash?.completed?.length ?? 0,
      mock_campaigns_joined: campDash?.registered?.length ?? 0,
      pending_assignments: assignDash?.pending?.length ?? 0,
      completed_assignments: assignDash?.evaluated?.length ?? 0,
      average_practice_score: perfReport?.summary?.average_score_pct ?? 0,
      overall_accuracy: perfReport?.summary?.overall_accuracy ?? 0,
      completion_percentage: completionPct,
    },
    progress: {
      total_activities: allActivities.length,
      completed: completedCount,
      in_progress: inProgressCount,
      pending: pendingCount,
      completion_percentage: completionPct,
    },
    continue_practice: continuePractice,
    upcoming_practice: upcoming,
    activities: {
      items: pagedActivities,
      total: filtered.length,
      page,
      limit,
    },
    performance_snapshot: perfReport?.summary || null,
    recommendations,
    recent_activity: recentActivity,
    notifications: notifications.slice(0, 10),
    module_warnings: moduleWarnings,
  };
}
