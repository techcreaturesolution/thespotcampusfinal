import mongoose from "mongoose";
import tbl_test_series, {
  TEST_SERIES_ENROLLMENT_STATUS,
  TEST_SERIES_STATUS,
  TEST_SERIES_UNLOCK_MODE,
  tbl_test_series_enrollment,
} from "./testSeries.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import Question from "../preparation/question/question.model.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_notification from "../notifications/notification.model.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

async function resolveQuery(queryResult) {
  if (!queryResult) return [];
  if (typeof queryResult.lean === "function") {
    return await queryResult.lean();
  }
  return await queryResult;
}

async function resolveManagerInstitute(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College can manage test series");
  }
  if (actor.role === "Admin") {
    const inst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return inst ? toObjectId(inst, "institute_id") : null;
  }
  if (actor.role === "TPO") {
    const tpo = isModelActive(tbl_tpo, "findById")
      ? await tbl_tpo.findById(actor.userId)
      : null;
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) throw httpError(403, "TPO institute scope is not configured");
    const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
    if (reqInst && String(reqInst) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute test series access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }
  const collegeInst = actor.instituteId || actor.collegeId || actor.userId;
  if (!collegeInst) throw httpError(403, "College institute scope is not configured");
  const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
  if (reqInst && String(reqInst) !== String(collegeInst)) {
    throw httpError(403, "Cross-institute test series access denied");
  }
  return toObjectId(collegeInst, "institute_id");
}

function assertSeriesOwnership(series, actor, instituteId) {
  if (!series || series.is_deleted) throw httpError(404, "Test series not found");
  if (actor.role !== "Admin" && instituteId && series.institute_id) {
    if (String(series.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute test series access denied");
    }
  }
}

async function sendSeriesNotification({ userId, title, message, type = "INFO", meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type,
      metadata: meta,
    });
  } catch {
    // Non-blocking notification
  }
}

function recalculateSeriesTotals(series, mockTestsMap = new Map()) {
  const activeTests = (series.tests || []).filter((t) => t.is_active !== false);
  series.total_tests = activeTests.length;
  let totalDur = 0;
  let totalMarks = 0;
  for (const t of activeTests) {
    const mt = t.mock_test_id ? mockTestsMap.get(String(t.mock_test_id)) : null;
    totalDur += Number(t.duration_minutes ?? mt?.duration_minutes ?? 30);
    const qCount = mt?.total_questions || mt?.questions?.length || 0;
    const mtMarks = qCount * (mt?.marks_per_question || 1);
    totalMarks += Number(t.marks ?? mtMarks ?? 0);
  }
  series.total_duration_minutes = totalDur;
  series.total_marks = totalMarks;
}

function sanitizeQuestionsForStudent(questions = []) {
  return questions.map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    delete obj.correct_option_index;
    delete obj.explanation;
    if (Array.isArray(obj.options)) {
      obj.options = obj.options.map((opt) => ({
        _id: opt._id,
        text: opt.text,
      }));
    }
    return obj;
  });
}

// ==================== ADMIN / TPO MANAGEMENT ====================

export async function createTestSeries(payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const title = String(payload.title || "").trim();
  const seriesCode = String(payload.series_code || "").trim().toUpperCase();
  if (!title) throw httpError(400, "title is required");
  if (!seriesCode) throw httpError(400, "series_code is required");

  const startDate = payload.start_date ? new Date(payload.start_date) : null;
  const endDate = payload.end_date ? new Date(payload.end_date) : null;
  if (startDate && endDate && endDate.getTime() < startDate.getTime()) {
    throw httpError(400, "end_date cannot precede start_date");
  }

  const existing = await tbl_test_series.findOne({
    institute_id: instituteId,
    series_code: seriesCode,
    is_deleted: { $ne: true },
  });
  if (existing) {
    throw httpError(409, `Duplicate series_code: ${seriesCode}`, "DUPLICATE_SERIES_CODE");
  }

  const created = await tbl_test_series.create({
    institute_id: instituteId,
    title,
    series_code: seriesCode,
    description: String(payload.description || "").trim(),
    instructions: String(payload.instructions || "").trim(),
    thumbnail_url: String(payload.thumbnail_url || "").trim(),
    category: String(payload.category || "").trim(),
    subject_id: payload.subject_id ? toObjectId(payload.subject_id, "subject_id") : null,
    topics: Array.isArray(payload.topics) ? payload.topics.map(String) : [],
    difficulty: payload.difficulty || "mixed",
    start_date: startDate,
    end_date: endDate,
    max_attempts: Math.max(1, Number(payload.max_attempts) || 1),
    passing_percentage:
      payload.passing_percentage !== undefined ? Number(payload.passing_percentage) : 40,
    unlock_mode: payload.unlock_mode || TEST_SERIES_UNLOCK_MODE.ALL_IMMEDIATE,
    settings: payload.settings || {},
    status: TEST_SERIES_STATUS.DRAFT,
    created_by: toObjectId(actor.userId, "actorId"),
    created_by_role: actor.role,
  });
  return created;
}

export async function updateTestSeries(seriesId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  if (payload.series_code) {
    const nextCode = String(payload.series_code).trim().toUpperCase();
    if (nextCode !== series.series_code) {
      const dup = await tbl_test_series.findOne({
        _id: { $ne: series._id },
        institute_id: series.institute_id,
        series_code: nextCode,
        is_deleted: { $ne: true },
      });
      if (dup) throw httpError(409, `Duplicate series_code: ${nextCode}`);
      series.series_code = nextCode;
    }
  }

  const allowedFields = [
    "title",
    "description",
    "instructions",
    "thumbnail_url",
    "category",
    "topics",
    "difficulty",
    "max_attempts",
    "passing_percentage",
    "unlock_mode",
    "settings",
  ];
  for (const field of allowedFields) {
    if (payload[field] !== undefined) series[field] = payload[field];
  }
  if (payload.subject_id !== undefined) {
    series.subject_id = payload.subject_id
      ? toObjectId(payload.subject_id, "subject_id")
      : null;
  }
  if (payload.start_date !== undefined) {
    series.start_date = payload.start_date ? new Date(payload.start_date) : null;
  }
  if (payload.end_date !== undefined) {
    series.end_date = payload.end_date ? new Date(payload.end_date) : null;
  }
  if (
    series.start_date &&
    series.end_date &&
    series.end_date.getTime() < series.start_date.getTime()
  ) {
    throw httpError(400, "end_date cannot precede start_date");
  }

  await series.save();
  return series;
}

export async function listTestSeries(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.status) filter.status = String(query.status).toUpperCase();
  if (query.category) filter.category = String(query.category).trim();
  if (query.difficulty) filter.difficulty = String(query.difficulty).trim();
  if (query.subject_id) filter.subject_id = toObjectId(query.subject_id, "subject_id");
  if (query.search) {
    filter.$or = [
      { title: { $regex: String(query.search).trim(), $options: "i" } },
      { series_code: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }

  const sortMap = {
    title_asc: { title: 1 },
    title_desc: { title: -1 },
    created_asc: { createdAt: 1 },
    created_desc: { createdAt: -1 },
  };
  const sort = sortMap[query.sort_by] || { createdAt: -1 };
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const seriesList = await resolveQuery(
    tbl_test_series.find(filter),
  );
  // Sort & paginate safely in offline/mocked and DB modes
  const sorted = [...seriesList].sort((a, b) => {
    if (sort.title) return sort.title * String(a.title).localeCompare(String(b.title));
    const da = new Date(a.createdAt || 0).getTime();
    const db = new Date(b.createdAt || 0).getTime();
    return sort.createdAt === 1 ? da - db : db - da;
  });
  const total = sorted.length;
  const paged = sorted.slice(skip, skip + limit);

  return {
    series: paged,
    total,
    page,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function getTestSeriesDetail(seriesId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);
  return series;
}

export async function deleteDraftTestSeries(seriesId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  if (series.status === TEST_SERIES_STATUS.PUBLISHED) {
    const enrollCount = isModelActive(tbl_test_series_enrollment, "countDocuments")
      ? await tbl_test_series_enrollment.countDocuments({ test_series_id: series._id })
      : 0;
    if (enrollCount > 0) {
      throw httpError(
        409,
        "Cannot delete a published test series with enrolled students or attempts; archive it instead",
      );
    }
  }
  series.is_deleted = true;
  await series.save();
  return { deleted: true, series_id: String(series._id) };
}

export async function transitionTestSeriesStatus(seriesId, targetStatus, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  if (!Object.values(TEST_SERIES_STATUS).includes(targetStatus)) {
    throw httpError(400, `Invalid status: ${targetStatus}`);
  }
  if (
    targetStatus === TEST_SERIES_STATUS.PUBLISHED &&
    (!Array.isArray(series.tests) || series.tests.length === 0)
  ) {
    throw httpError(400, "Add at least one test before publishing a test series");
  }

  series.status = targetStatus;
  if (targetStatus === TEST_SERIES_STATUS.PUBLISHED) {
    series.published_at = new Date();
  } else if (targetStatus === TEST_SERIES_STATUS.ARCHIVED) {
    series.archived_at = new Date();
  }
  await series.save();
  return series;
}

export async function duplicateTestSeries(seriesId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const source = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(source, actor, instituteId);

  const newCode = `${source.series_code}_COPY_${Date.now().toString().slice(-4)}`;
  const copy = await tbl_test_series.create({
    institute_id: source.institute_id,
    title: `${source.title} (Copy)`,
    series_code: newCode,
    description: source.description,
    instructions: source.instructions,
    thumbnail_url: source.thumbnail_url,
    category: source.category,
    subject_id: source.subject_id,
    topics: [...(source.topics || [])],
    difficulty: source.difficulty,
    start_date: source.start_date,
    end_date: source.end_date,
    max_attempts: source.max_attempts,
    passing_percentage: source.passing_percentage,
    unlock_mode: source.unlock_mode,
    settings: source.settings,
    tests: (source.tests || []).map((t) => ({
      mock_test_id: t.mock_test_id,
      exam_id: t.exam_id,
      sequence: t.sequence,
      title_override: t.title_override,
      is_mandatory: t.is_mandatory,
      duration_minutes: t.duration_minutes,
      max_attempts: t.max_attempts,
      passing_percentage: t.passing_percentage,
      marks: t.marks,
      weightage: t.weightage,
      unlock_mode: t.unlock_mode,
      available_from: t.available_from,
      available_until: t.available_until,
      is_active: t.is_active,
    })),
    total_tests: source.total_tests,
    total_duration_minutes: source.total_duration_minutes,
    total_marks: source.total_marks,
    status: TEST_SERIES_STATUS.DRAFT,
    created_by: toObjectId(actor.userId, "actorId"),
    created_by_role: actor.role,
  });
  return copy;
}

// ==================== TESTS INSIDE SERIES ====================

export async function addTestToSeries(seriesId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  const mockTestId = payload.mock_test_id
    ? toObjectId(payload.mock_test_id, "mock_test_id")
    : null;
  const examId = payload.exam_id ? toObjectId(payload.exam_id, "exam_id") : null;
  if (!mockTestId && !examId) {
    throw httpError(400, "mock_test_id or exam_id is required");
  }

  // Prevent duplicate exam/mock test inside same series
  const isDuplicate = (series.tests || []).some(
    (t) =>
      (mockTestId && t.mock_test_id && String(t.mock_test_id) === String(mockTestId)) ||
      (examId && t.exam_id && String(t.exam_id) === String(examId)),
  );
  if (isDuplicate) {
    throw httpError(409, "This test is already added to the test series", "DUPLICATE_TEST");
  }

  const mockTestsMap = new Map();
  if (mockTestId && isModelActive(MockTest, "findById")) {
    const mt = await MockTest.findById(mockTestId);
    if (!mt) throw httpError(404, "Mock test not found");
    mockTestsMap.set(String(mt._id), mt);
  }

  const nextSeq =
    payload.sequence !== undefined
      ? Number(payload.sequence)
      : (series.tests?.length || 0) + 1;

  series.tests.push({
    mock_test_id: mockTestId,
    exam_id: examId,
    sequence: nextSeq,
    title_override: String(payload.title_override || "").trim(),
    is_mandatory: payload.is_mandatory !== undefined ? Boolean(payload.is_mandatory) : true,
    duration_minutes:
      payload.duration_minutes !== undefined && payload.duration_minutes !== null
        ? Number(payload.duration_minutes)
        : null,
    max_attempts: Math.max(1, Number(payload.max_attempts) || series.max_attempts || 1),
    passing_percentage:
      payload.passing_percentage !== undefined && payload.passing_percentage !== null
        ? Number(payload.passing_percentage)
        : null,
    marks: payload.marks !== undefined && payload.marks !== null ? Number(payload.marks) : null,
    weightage:
      payload.weightage !== undefined && payload.weightage !== null
        ? Number(payload.weightage)
        : 100,
    unlock_mode: payload.unlock_mode || null,
    available_from: payload.available_from ? new Date(payload.available_from) : null,
    available_until: payload.available_until ? new Date(payload.available_until) : null,
    is_active: true,
  });

  series.tests.sort((a, b) => a.sequence - b.sequence);
  recalculateSeriesTotals(series, mockTestsMap);
  await series.save();
  return series;
}

export async function removeTestFromSeries(seriesId, testItemId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  const beforeLen = series.tests.length;
  series.tests = series.tests.filter((t) => String(t._id) !== String(testItemId));
  if (series.tests.length === beforeLen) {
    throw httpError(404, "Series test item not found");
  }
  series.tests.sort((a, b) => a.sequence - b.sequence);
  series.tests.forEach((t, idx) => {
    t.sequence = idx + 1;
  });
  recalculateSeriesTotals(series);
  await series.save();
  return series;
}

export async function reorderSeriesTests(seriesId, orderedIds = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw httpError(400, "orderedIds array is required");
  }
  const orderMap = new Map(orderedIds.map((id, idx) => [String(id), idx + 1]));
  series.tests.forEach((t) => {
    const newSeq = orderMap.get(String(t._id));
    if (newSeq !== undefined) t.sequence = newSeq;
  });
  series.tests.sort((a, b) => a.sequence - b.sequence);
  await series.save();
  return series;
}

// ==================== ENROLLMENT ====================

function checkStudentEligibility(student, series) {
  const settings = series.settings || {};
  if (
    Array.isArray(settings.eligible_department_ids) &&
    settings.eligible_department_ids.length > 0
  ) {
    const allowedDepts = new Set(settings.eligible_department_ids.map(String));
    if (!student.branch_id || !allowedDepts.has(String(student.branch_id))) {
      return { eligible: false, reason: "Department not eligible for this test series" };
    }
  }
  if (
    Array.isArray(settings.eligible_course_ids) &&
    settings.eligible_course_ids.length > 0
  ) {
    const allowedCourses = new Set(settings.eligible_course_ids.map(String));
    if (!student.degree_id || !allowedCourses.has(String(student.degree_id))) {
      return { eligible: false, reason: "Course/Degree not eligible for this test series" };
    }
  }
  if (Array.isArray(settings.eligible_batches) && settings.eligible_batches.length > 0) {
    const allowedBatches = new Set(settings.eligible_batches.map(String));
    if (!student.academic_batch || !allowedBatches.has(String(student.academic_batch))) {
      return { eligible: false, reason: "Batch not eligible for this test series" };
    }
  }
  if (settings.min_cgpa !== null && settings.min_cgpa !== undefined) {
    const cgpa = Number(student.cgpa ?? student.student_cgpa ?? 0);
    if (cgpa < Number(settings.min_cgpa)) {
      return { eligible: false, reason: `Minimum CGPA ${settings.min_cgpa} required` };
    }
  }
  return { eligible: true };
}

export async function enrollStudentInSeries(seriesId, studentIdParam = null, actor = {}) {
  const isSelf = actor.role === "Student";
  const targetStudentId = isSelf
    ? toObjectId(actor.userId, "student_id")
    : toObjectId(studentIdParam, "student_id");

  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  if (!series || series.is_deleted) throw httpError(404, "Test series not found");
  if (isSelf) {
    if (series.status !== TEST_SERIES_STATUS.PUBLISHED) {
      throw httpError(400, "Cannot enroll in an unpublished test series");
    }
    if (series.settings?.allow_self_enrollment === false) {
      throw httpError(403, "Self-enrollment is disabled for this test series");
    }
  } else {
    const instituteId = await resolveManagerInstitute(actor, {});
    assertSeriesOwnership(series, actor, instituteId);
  }

  const existing = await tbl_test_series_enrollment.findOne({
    test_series_id: series._id,
    student_id: targetStudentId,
  });
  if (existing && existing.status !== TEST_SERIES_ENROLLMENT_STATUS.CANCELLED) {
    throw httpError(409, "Student is already enrolled in this test series", "DUPLICATE_ENROLLMENT");
  }

  const student = isModelActive(tbl_student, "findById")
    ? await tbl_student.findById(targetStudentId)
    : null;
  if (student) {
    const elig = checkStudentEligibility(student, series);
    if (!elig.eligible) throw httpError(403, elig.reason, "NOT_ELIGIBLE");
  }

  const initialStatus =
    isSelf && series.settings?.require_enrollment_approval
      ? TEST_SERIES_ENROLLMENT_STATUS.PENDING_APPROVAL
      : TEST_SERIES_ENROLLMENT_STATUS.ENROLLED;

  let enrollment;
  if (existing) {
    existing.status = initialStatus;
    existing.cancelled_at = null;
    existing.enrolled_at = new Date();
    await existing.save();
    enrollment = existing;
  } else {
    enrollment = await tbl_test_series_enrollment.create({
      institute_id: series.institute_id || student?.institute_id || null,
      test_series_id: series._id,
      student_id: targetStudentId,
      enrollment_source: isSelf ? "SELF" : actor.role === "TPO" ? "TPO" : "ADMIN",
      status: initialStatus,
      eligibility_checked: true,
      enrolled_by: toObjectId(actor.userId, "actorId"),
    });
  }

  await sendSeriesNotification({
    userId: targetStudentId,
    title: "Test Series Enrollment Confirmed",
    message: `You have been enrolled in "${series.title}" (${series.series_code}).`,
    meta: { test_series_id: String(series._id) },
  });

  return enrollment;
}

export async function bulkEnrollStudentsInSeries(seriesId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  let targetStudents = [];
  if (Array.isArray(payload.student_ids) && payload.student_ids.length > 0) {
    const ids = payload.student_ids.map((id) => toObjectId(id, "student_id"));
    targetStudents = isModelActive(tbl_student, "find")
      ? await resolveQuery(tbl_student.find({ _id: { $in: ids } }))
      : ids.map((_id) => ({ _id }));
  } else {
    const stuFilter = {};
    if (instituteId) stuFilter.institute_id = instituteId;
    if (payload.department_id) stuFilter.branch_id = toObjectId(payload.department_id, "department_id");
    if (payload.course_id) stuFilter.degree_id = toObjectId(payload.course_id, "course_id");
    if (payload.batch) stuFilter.academic_batch = String(payload.batch).trim();
    targetStudents = isModelActive(tbl_student, "find")
      ? await resolveQuery(tbl_student.find(stuFilter))
      : [];
  }

  let enrolledCount = 0;
  let skippedCount = 0;
  for (const stu of targetStudents) {
    try {
      const elig = checkStudentEligibility(stu, series);
      if (!elig.eligible) {
        skippedCount += 1;
        continue;
      }
      const existing = await tbl_test_series_enrollment.findOne({
        test_series_id: series._id,
        student_id: stu._id,
      });
      if (existing && existing.status !== TEST_SERIES_ENROLLMENT_STATUS.CANCELLED) {
        skippedCount += 1;
        continue;
      }
      await tbl_test_series_enrollment.create({
        institute_id: series.institute_id || instituteId,
        test_series_id: series._id,
        student_id: stu._id,
        enrollment_source: payload.department_id
          ? "DEPARTMENT"
          : payload.course_id
            ? "COURSE"
            : payload.batch
              ? "BATCH"
              : "BULK",
        status: TEST_SERIES_ENROLLMENT_STATUS.ENROLLED,
        eligibility_checked: true,
        enrolled_by: toObjectId(actor.userId, "actorId"),
      });
      enrolledCount += 1;
    } catch {
      skippedCount += 1;
    }
  }

  return { enrolledCount, skippedCount, totalTargeted: targetStudents.length };
}

export async function listSeriesEnrollments(seriesId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  const enrollments = await resolveQuery(
    tbl_test_series_enrollment.find({ test_series_id: series._id }),
  );
  return enrollments;
}

// ==================== UNLOCK EVALUATION & PROGRESS ====================

export function evaluateSeriesTestStates(series, attempts = [], now = new Date()) {
  const sortedTests = [...(series.tests || [])]
    .filter((t) => t.is_active !== false)
    .sort((a, b) => a.sequence - b.sequence);

  const nowMs = now.getTime();
  const seriesStarted = !series.start_date || nowMs >= new Date(series.start_date).getTime();
  const seriesEnded = series.end_date && nowMs > new Date(series.end_date).getTime();

  let prevCompleted = true;
  let prevPassed = true;

  let testsAttempted = 0;
  let testsCompleted = 0;
  let testsPassed = 0;
  let testsFailed = 0;
  let totalMarksObtained = 0;
  let totalPossibleMarks = 0;
  let timeSpentSeconds = 0;
  let highestScore = null;
  let lowestScore = null;
  let lastAttemptedAt = null;

  const evaluatedTests = sortedTests.map((t, index) => {
    const testAttempts = attempts.filter(
      (a) =>
        (t.mock_test_id && a.mock_test_id && String(a.mock_test_id) === String(t.mock_test_id)) ||
        (t.exam_id && a.exam_id && String(a.exam_id) === String(t.exam_id)),
    );
    const completedAttempts = testAttempts.filter((a) => a.status === "completed");
    const inProgressAttempt = testAttempts.find((a) => a.status === "in_progress") || null;

    const maxAttempts = Number(t.max_attempts || series.max_attempts || 1);
    const passingPct = Number(t.passing_percentage ?? series.passing_percentage ?? 40);

    let bestScore = 0;
    let bestPct = 0;
    let bestMaxScore = Number(t.marks || 0);
    for (const a of completedAttempts) {
      const sc = Number(a.score || 0);
      const ms = Number(a.max_score || bestMaxScore || 0);
      const pct = ms > 0 ? (sc / ms) * 100 : 0;
      if (sc >= bestScore) {
        bestScore = sc;
        bestMaxScore = ms;
      }
      if (pct >= bestPct) bestPct = pct;
      timeSpentSeconds += Number(a.time_taken_seconds || 0);
      const dt = a.completed_at || a.started_at;
      if (dt && (!lastAttemptedAt || new Date(dt) > new Date(lastAttemptedAt))) {
        lastAttemptedAt = dt;
      }
    }

    const isAttempted = testAttempts.length > 0;
    const isCompleted = completedAttempts.length > 0;
    const isPassed = isCompleted && bestPct >= passingPct;

    if (isAttempted) testsAttempted += 1;
    if (isCompleted) {
      testsCompleted += 1;
      if (isPassed) testsPassed += 1;
      else testsFailed += 1;
      totalMarksObtained += bestScore;
      totalPossibleMarks += bestMaxScore;
      if (highestScore === null || bestScore > highestScore) highestScore = bestScore;
      if (lowestScore === null || bestScore < lowestScore) lowestScore = bestScore;
    }

    const mode = t.unlock_mode || series.unlock_mode || TEST_SERIES_UNLOCK_MODE.ALL_IMMEDIATE;
    let isUnlocked = true;
    let lockReason = "";

    if (!seriesStarted) {
      isUnlocked = false;
      lockReason = "Test series has not started yet";
    } else if (seriesEnded) {
      isUnlocked = false;
      lockReason = "Test series has ended";
    } else if (t.available_from && nowMs < new Date(t.available_from).getTime()) {
      isUnlocked = false;
      lockReason = "Test is not yet available (scheduled date)";
    } else if (t.available_until && nowMs > new Date(t.available_until).getTime()) {
      isUnlocked = false;
      lockReason = "Test availability window has closed";
    } else if (index > 0) {
      if (
        mode === TEST_SERIES_UNLOCK_MODE.SEQUENTIAL ||
        mode === TEST_SERIES_UNLOCK_MODE.PREVIOUS_COMPLETED
      ) {
        if (!prevCompleted) {
          isUnlocked = false;
          lockReason = "Complete the previous test to unlock";
        }
      } else if (mode === TEST_SERIES_UNLOCK_MODE.PREVIOUS_PASSED) {
        if (!prevPassed) {
          isUnlocked = false;
          lockReason = "Pass the previous test to unlock";
        }
      }
    }

    const attemptsRemaining = Math.max(0, maxAttempts - completedAttempts.length);
    const canStartOrResume =
      isUnlocked && (Boolean(inProgressAttempt) || attemptsRemaining > 0);

    prevCompleted = isCompleted;
    prevPassed = isPassed;

    return {
      _id: t._id,
      sequence: t.sequence,
      mock_test_id: t.mock_test_id,
      exam_id: t.exam_id,
      title_override: t.title_override,
      is_mandatory: t.is_mandatory,
      duration_minutes: t.duration_minutes,
      max_attempts: maxAttempts,
      passing_percentage: passingPct,
      marks: t.marks,
      weightage: t.weightage,
      unlock_mode: mode,
      available_from: t.available_from,
      available_until: t.available_until,
      is_unlocked: isUnlocked,
      lock_reason: lockReason,
      can_start: canStartOrResume,
      attempts_used: completedAttempts.length,
      attempts_remaining: attemptsRemaining,
      in_progress_attempt_id: inProgressAttempt?._id || null,
      is_completed: isCompleted,
      is_passed: isPassed,
      best_score: isCompleted ? bestScore : null,
      best_percentage: isCompleted ? Number(bestPct.toFixed(2)) : null,
    };
  });

  const totalTests = evaluatedTests.length;
  const completionPercentage =
    totalTests === 0 ? 0 : Number(((testsCompleted / totalTests) * 100).toFixed(2));
  const averageScore =
    testsCompleted === 0 ? null : Number((totalMarksObtained / testsCompleted).toFixed(2));

  return {
    tests: evaluatedTests,
    progress: {
      totalTests,
      testsAttempted,
      testsCompleted,
      testsPassed,
      testsFailed,
      testsRemaining: Math.max(0, totalTests - testsCompleted),
      completionPercentage,
      totalMarksObtained,
      totalPossibleMarks,
      averageScore,
      highestScore,
      lowestScore,
      timeSpentSeconds,
      lastAttemptedAt,
    },
  };
}

// ==================== STUDENT DASHBOARD & ATTEMPT FLOW ====================

export async function getStudentTestSeriesDashboard(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const seriesFilter = {
    status: TEST_SERIES_STATUS.PUBLISHED,
    is_deleted: { $ne: true },
  };
  if (query.category) seriesFilter.category = String(query.category).trim();
  if (query.difficulty) seriesFilter.difficulty = String(query.difficulty).trim();
  if (query.search) {
    seriesFilter.title = { $regex: String(query.search).trim(), $options: "i" };
  }

  const [allPublished, enrollments, attempts] = await Promise.all([
    resolveQuery(tbl_test_series.find(seriesFilter)),
    resolveQuery(tbl_test_series_enrollment.find({ student_id: studentId })),
    resolveQuery(tbl_prep_test_attempt_find_safe(studentId)),
  ]);

  const enrollmentMap = new Map(
    enrollments.map((e) => [String(e.test_series_id), e]),
  );

  const items = allPublished.map((s) => {
    const enroll = enrollmentMap.get(String(s._id)) || null;
    const { progress } = evaluateSeriesTestStates(s, attempts);
    const now = Date.now();
    const isUpcoming = s.start_date && now < new Date(s.start_date).getTime();
    const isCompleted =
      enroll?.status === TEST_SERIES_ENROLLMENT_STATUS.COMPLETED ||
      (progress.totalTests > 0 && progress.testsCompleted >= progress.totalTests);
    const isEnrolled =
      Boolean(enroll) && enroll.status !== TEST_SERIES_ENROLLMENT_STATUS.CANCELLED;

    return {
      ...s,
      enrollment: enroll,
      is_enrolled: isEnrolled,
      is_upcoming: Boolean(isUpcoming),
      is_completed: isCompleted,
      progress,
    };
  });

  return {
    available: items,
    enrolled: items.filter((i) => i.is_enrolled),
    in_progress: items.filter((i) => i.is_enrolled && !i.is_completed),
    completed: items.filter((i) => i.is_enrolled && i.is_completed),
    upcoming: items.filter((i) => i.is_upcoming),
  };
}

async function tbl_prep_test_attempt_find_safe(studentId) {
  if (!isModelActive(TestAttempt, "find")) return [];
  return resolveQuery(TestAttempt.find({ student_id: studentId }));
}

export async function getStudentTestSeriesDetail(seriesId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  if (!series || series.is_deleted || series.status !== TEST_SERIES_STATUS.PUBLISHED) {
    throw httpError(404, "Published test series not found");
  }

  const enrollment = await tbl_test_series_enrollment.findOne({
    test_series_id: series._id,
    student_id: studentId,
  });
  if (!enrollment || enrollment.status === TEST_SERIES_ENROLLMENT_STATUS.CANCELLED) {
    throw httpError(403, "You must be enrolled in this test series to view test details");
  }

  const attempts = await tbl_prep_test_attempt_find_safe(studentId);
  const evaluated = evaluateSeriesTestStates(series, attempts);

  return {
    series,
    enrollment,
    tests: evaluated.tests,
    progress: evaluated.progress,
  };
}

export async function startSeriesTest(seriesId, testItemId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  if (!series || series.is_deleted || series.status !== TEST_SERIES_STATUS.PUBLISHED) {
    throw httpError(404, "Published test series not found");
  }

  const enrollment = await tbl_test_series_enrollment.findOne({
    test_series_id: series._id,
    student_id: studentId,
  });
  if (
    !enrollment ||
    [
      TEST_SERIES_ENROLLMENT_STATUS.CANCELLED,
      TEST_SERIES_ENROLLMENT_STATUS.PENDING_APPROVAL,
    ].includes(enrollment.status)
  ) {
    throw httpError(403, "Active enrollment is required to start tests in this series");
  }

  const attempts = await tbl_prep_test_attempt_find_safe(studentId);
  const { tests } = evaluateSeriesTestStates(series, attempts);
  const targetTest = tests.find((t) => String(t._id) === String(testItemId));
  if (!targetTest) throw httpError(404, "Test item not found in this series");
  if (!targetTest.is_unlocked) {
    throw httpError(403, targetTest.lock_reason || "Test is locked", "TEST_LOCKED");
  }
  if (!targetTest.can_start) {
    throw httpError(403, "Maximum attempt limit reached for this test", "MAX_ATTEMPTS_REACHED");
  }
  if (!targetTest.mock_test_id) {
    throw httpError(400, "No mock test linked to this series item");
  }

  // Delegate to existing S10-01 MockTest / TestAttempt engine (no duplicate exam engine)
  const mockTest = await MockTest.findById(targetTest.mock_test_id);
  if (!mockTest) throw httpError(404, "Linked mock test not found");

  const durationMinutes = targetTest.duration_minutes || mockTest.duration_minutes || 30;
  const existingInProgress = await TestAttempt.findOne({
    student_id: studentId,
    mock_test_id: mockTest._id,
    status: "in_progress",
  });

  if (existingInProgress) {
    const questionIds = existingInProgress.answers.map((a) => a.question_id);
    const questions = await Question.find({ _id: { $in: questionIds } });
    const elapsedMs = Date.now() - new Date(existingInProgress.started_at).getTime();
    const remaining_seconds = Math.max(
      0,
      Math.ceil((durationMinutes * 60 * 1000 - elapsedMs) / 1000),
    );
    return {
      attempt: existingInProgress,
      questions: sanitizeQuestionsForStudent(questions),
      resumed: true,
      remaining_seconds,
    };
  }

  let questions;
  if (mockTest.questions && mockTest.questions.length > 0) {
    questions = await Question.find({ _id: { $in: mockTest.questions } });
  } else {
    const filter = { is_active: true };
    if (mockTest.subject_id) filter.subject_id = mockTest.subject_id;
    questions = await Question.aggregate([
      { $match: filter },
      { $sample: { size: mockTest.total_questions } },
    ]);
  }

  const attempt = await TestAttempt.create({
    student_id: studentId,
    test_type: "mock_test",
    mock_test_id: mockTest._id,
    subject_id: mockTest.subject_id || series.subject_id || null,
    total_questions: questions.length,
    max_score: questions.length * (mockTest.marks_per_question || 1),
    answers: questions.map((q) => ({ question_id: q._id, selected_option: -1 })),
  });

  if (enrollment.status === TEST_SERIES_ENROLLMENT_STATUS.ENROLLED) {
    enrollment.status = TEST_SERIES_ENROLLMENT_STATUS.IN_PROGRESS;
    await enrollment.save();
  }

  return {
    attempt,
    questions: sanitizeQuestionsForStudent(questions),
    resumed: false,
    remaining_seconds: durationMinutes * 60,
  };
}

// ==================== SERIES ANALYTICS ====================

export async function getSeriesAnalytics(seriesId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const series = await tbl_test_series.findById(toObjectId(seriesId, "seriesId"));
  assertSeriesOwnership(series, actor, instituteId);

  const enrollments = await resolveQuery(
    tbl_test_series_enrollment.find({
      test_series_id: series._id,
      status: { $ne: TEST_SERIES_ENROLLMENT_STATUS.CANCELLED },
    }),
  );

  const studentIds = enrollments.map((e) => e.student_id);
  const mockTestIds = (series.tests || [])
    .map((t) => t.mock_test_id)
    .filter(Boolean);

  const attempts =
    studentIds.length > 0 && mockTestIds.length > 0 && isModelActive(TestAttempt, "find")
      ? await resolveQuery(
          TestAttempt.find({
            student_id: { $in: studentIds },
            mock_test_id: { $in: mockTestIds },
            status: "completed",
          }),
        )
      : [];

  let completedStudents = 0;
  let activeStudents = 0;
  let totalTime = 0;
  let completedCount = 0;

  for (const e of enrollments) {
    const stuAttempts = attempts.filter(
      (a) => String(a.student_id) === String(e.student_id),
    );
    const { progress } = evaluateSeriesTestStates(series, stuAttempts);
    if (progress.testsAttempted > 0) activeStudents += 1;
    if (progress.totalTests > 0 && progress.testsCompleted >= progress.totalTests) {
      completedStudents += 1;
    }
    totalTime += progress.timeSpentSeconds;
    completedCount += progress.testsCompleted;
  }

  const testWise = (series.tests || []).map((t) => {
    const relevant = attempts.filter(
      (a) => t.mock_test_id && String(a.mock_test_id) === String(t.mock_test_id),
    );
    const participants = new Set(relevant.map((a) => String(a.student_id))).size;
    const scores = relevant.map((a) => Number(a.score || 0));
    const passingPct = Number(t.passing_percentage ?? series.passing_percentage ?? 40);
    const passedCount = relevant.filter((a) => {
      const ms = Number(a.max_score || 0);
      return ms > 0 ? (Number(a.score || 0) / ms) * 100 >= passingPct : false;
    }).length;
    return {
      test_item_id: String(t._id),
      sequence: t.sequence,
      mock_test_id: t.mock_test_id ? String(t.mock_test_id) : null,
      participants,
      attempts: relevant.length,
      average_score:
        scores.length > 0
          ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2))
          : null,
      highest_score: scores.length > 0 ? Math.max(...scores) : null,
      lowest_score: scores.length > 0 ? Math.min(...scores) : null,
      pass_percentage:
        relevant.length > 0
          ? Number(((passedCount / relevant.length) * 100).toFixed(2))
          : 0,
    };
  });

  const totalEnrolled = enrollments.length;
  return {
    series_id: String(series._id),
    title: series.title,
    series_code: series.series_code,
    total_enrolled: totalEnrolled,
    active_students: activeStudents,
    completed_students: completedStudents,
    incomplete_students: Math.max(0, totalEnrolled - completedStudents),
    completion_rate:
      totalEnrolled > 0
        ? Number(((completedStudents / totalEnrolled) * 100).toFixed(2))
        : 0,
    average_completion_time_seconds:
      completedCount > 0 ? Math.round(totalTime / completedCount) : 0,
    test_wise: testWise,
  };
}
