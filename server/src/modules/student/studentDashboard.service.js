import mongoose from "mongoose";
import tbl_student from "./student.model.js";
import tbl_job from "../job/job.model.js";
import tbl_placement_drive from "../placementDrive/placementDrive.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_offer from "../offer/offer.model.js";
import { tbl_assignment } from "../assignment/assignment.model.js";
import { tbl_practice_schedule } from "../scheduledPractice/scheduledPractice.model.js";
import { getStudentReadinessProfile } from "../readiness/readiness.service.js";
import { getCareerRecommendations } from "../careerAssistant/careerRecommendations.service.js";
import { resolveCanonicalStudentInstituteId } from "../../utils/instituteScope.js";
import { BadRequestError, NotFoundError } from "../../errors/customErrors.js";

function normalizeStringList(value, maxItems = 20) {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item || "").trim())
      .filter(Boolean)
      .slice(0, maxItems);
  }
  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return undefined;
}

export async function getStudentCareerPreferences(studentId) {
  const student = await tbl_student
    .findById(studentId)
    .select(
      "career_objective preferred_roles preferred_locations expected_salary linkedin_url github_url",
    )
    .lean();

  if (!student) {
    throw new NotFoundError("Student profile not found");
  }

  return {
    career_objective: student.career_objective || "",
    preferred_roles: Array.isArray(student.preferred_roles)
      ? student.preferred_roles
      : [],
    preferred_locations: Array.isArray(student.preferred_locations)
      ? student.preferred_locations
      : [],
    expected_salary:
      student.expected_salary !== undefined ? student.expected_salary : null,
    linkedin_url: student.linkedin_url || "",
    github_url: student.github_url || "",
  };
}

export async function updateStudentCareerPreferences(studentId, payload = {}) {
  const update = {};

  if (typeof payload.career_objective === "string") {
    update.career_objective = payload.career_objective.trim().slice(0, 1000);
  }

  const rolesList = normalizeStringList(payload.preferred_roles);
  if (rolesList !== undefined) {
    update.preferred_roles = rolesList;
  }

  const locationsList = normalizeStringList(payload.preferred_locations);
  if (locationsList !== undefined) {
    update.preferred_locations = locationsList;
  }

  if (
    payload.expected_salary !== undefined &&
    payload.expected_salary !== null &&
    payload.expected_salary !== ""
  ) {
    const num = Number(payload.expected_salary);
    if (!Number.isFinite(num) || num < 0) {
      throw new BadRequestError("expected_salary must be a non-negative number");
    }
    update.expected_salary = num;
  } else if (payload.expected_salary === null || payload.expected_salary === "") {
    update.expected_salary = null;
  }

  if (typeof payload.linkedin_url === "string") {
    update.linkedin_url = payload.linkedin_url.trim().slice(0, 300);
  }

  if (typeof payload.github_url === "string") {
    update.github_url = payload.github_url.trim().slice(0, 300);
  }

  const updated = await tbl_student
    .findByIdAndUpdate(
      studentId,
      { $set: { ...update, profile_setup_completed: true } },
      { new: true },
    )
    .select(
      "career_objective preferred_roles preferred_locations expected_salary linkedin_url github_url",
    )
    .lean();

  if (!updated) {
    throw new NotFoundError("Student profile not found");
  }

  return {
    career_objective: updated.career_objective || "",
    preferred_roles: Array.isArray(updated.preferred_roles)
      ? updated.preferred_roles
      : [],
    preferred_locations: Array.isArray(updated.preferred_locations)
      ? updated.preferred_locations
      : [],
    expected_salary:
      updated.expected_salary !== undefined ? updated.expected_salary : null,
    linkedin_url: updated.linkedin_url || "",
    github_url: updated.github_url || "",
  };
}

export async function getStudentDashboardSummary(actor = {}) {
  const studentId = actor.userId;
  const student = await tbl_student
    .findById(studentId)
    .select("institute_id college_id career_objective preferred_roles preferred_locations")
    .lean();

  const instituteId =
    actor.instituteId || resolveCanonicalStudentInstituteId(student) || null;
  const now = new Date();
  const studentObjId = mongoose.Types.ObjectId.isValid(studentId)
    ? new mongoose.Types.ObjectId(studentId)
    : studentId;
  const instObjId =
    instituteId && mongoose.Types.ObjectId.isValid(instituteId)
      ? new mongoose.Types.ObjectId(instituteId)
      : null;

  const [
    readinessRes,
    assignmentsRes,
    schedulesRes,
    jobsRes,
    drivesRes,
    interviewsRes,
    offersRes,
    recommendationsRes,
  ] = await Promise.allSettled([
    getStudentReadinessProfile(studentId, actor),
    tbl_assignment
      .find({
        ...(instObjId ? { institute_id: instObjId } : {}),
        status: { $in: ["PUBLISHED", "SCHEDULED", "ACTIVE"] },
        due_at: { $gte: now },
      })
      .select("title assignment_type due_at status total_marks")
      .sort({ due_at: 1 })
      .limit(5)
      .lean(),
    tbl_practice_schedule
      .find({
        ...(instObjId ? { institute_id: instObjId } : {}),
        is_deleted: { $ne: true },
        status: { $in: ["SCHEDULED", "ACTIVE", "PUBLISHED"] },
        scheduled_end: { $gte: now },
      })
      .select("title scheduled_start scheduled_end duration_minutes")
      .sort({ scheduled_start: 1 })
      .limit(5)
      .lean(),
    tbl_job
      .find({
        ...(instObjId
          ? {
              $or: [
                { institute_id: instObjId },
                { approved_colleges: instObjId },
                { "job_college.job_college_id": instObjId },
              ],
            }
          : {}),
        lifecycle_status: { $in: ["PUBLISHED", "APPROVED"] },
        application_deadline: { $gte: now },
      })
      .select("job_title job_position application_deadline job_company_id location work_mode")
      .populate("job_company_id", "company_name")
      .sort({ application_deadline: 1 })
      .limit(5)
      .lean(),
    tbl_placement_drive
      .find({
        "registrations.student_id": studentObjId,
        is_deleted: { $ne: true },
      })
      .select("drive_title title drive_type status start_date registration_end registrations")
      .sort({ start_date: 1 })
      .limit(5)
      .lean(),
    tbl_interview
      .find({
        student_id: studentObjId,
        is_deleted: { $ne: true },
      })
      .select("title interview_type round_type scheduled_at mode status meeting_url venue")
      .sort({ scheduled_at: 1 })
      .limit(5)
      .lean(),
    tbl_offer
      .find({
        student_id: studentObjId,
        is_deleted: { $ne: true },
      })
      .select("designation ctc status offer_date joining_date company_id")
      .populate("company_id", "company_name")
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),
    getCareerRecommendations(actor, { limit: 4 }),
  ]);

  const readinessData =
    readinessRes.status === "fulfilled" ? readinessRes.value : null;
  const upcomingTests = [
    ...(assignmentsRes.status === "fulfilled"
      ? (assignmentsRes.value || []).map((a) => ({
          id: a._id,
          title: a.title,
          type: a.assignment_type || "Assignment",
          deadline: a.due_at,
          source: "assignment",
        }))
      : []),
    ...(schedulesRes.status === "fulfilled"
      ? (schedulesRes.value || []).map((s) => ({
          id: s._id,
          title: s.title,
          type: "Scheduled Test",
          deadline: s.scheduled_start || s.scheduled_end,
          source: "scheduled_practice",
        }))
      : []),
  ]
    .sort((a, b) => new Date(a.deadline || 0) - new Date(b.deadline || 0))
    .slice(0, 5);

  const jobDeadlines =
    jobsRes.status === "fulfilled"
      ? (jobsRes.value || []).map((j) => ({
          id: j._id,
          title: j.job_title || j.job_position || "Job Opportunity",
          company_name: j.job_company_id?.company_name || "Company",
          deadline: j.application_deadline,
          location: j.location || "",
        }))
      : [];

  const driveRegistrations =
    drivesRes.status === "fulfilled"
      ? (drivesRes.value || []).map((d) => {
          const myReg = (d.registrations || []).find(
            (r) => String(r.student_id) === String(studentId),
          );
          return {
            id: d._id,
            title: d.drive_title || d.title || "Placement Drive",
            drive_type: d.drive_type,
            drive_status: d.status,
            start_date: d.start_date,
            registration_status: myReg?.status || "REGISTERED",
          };
        })
      : [];

  const interviews =
    interviewsRes.status === "fulfilled" ? interviewsRes.value || [] : [];

  const offers = offersRes.status === "fulfilled" ? offersRes.value || [] : [];

  const recPayload =
    recommendationsRes.status === "fulfilled" ? recommendationsRes.value : null;
  const recommendations = Array.isArray(recPayload?.recommendations)
    ? recPayload.recommendations.slice(0, 4)
    : Array.isArray(recPayload)
      ? recPayload.slice(0, 4)
      : [];

  return {
    readiness: readinessData
      ? {
          overall_score:
            readinessData.overall_score ??
            readinessData.score ??
            readinessData.readiness?.overall_score ??
            null,
          readiness_level:
            readinessData.readiness_level ||
            readinessData.band ||
            readinessData.readiness?.readiness_level ||
            "Not Calculated",
        }
      : { overall_score: null, readiness_level: "Not Calculated" },
    upcoming_tests: upcomingTests,
    job_deadlines: jobDeadlines,
    drive_registrations: driveRegistrations,
    interviews,
    offers: {
      total: offers.length,
      pending: offers.filter((o) =>
        ["ISSUED", "AWAITING", "issued", "awaiting"].includes(o.status),
      ).length,
      accepted: offers.filter((o) =>
        ["ACCEPTED", "JOINED", "accepted", "joined"].includes(o.status),
      ).length,
      items: offers,
    },
    recommendations,
    preferences_configured: Boolean(
      student?.career_objective ||
        (Array.isArray(student?.preferred_roles) &&
          student.preferred_roles.length > 0),
    ),
  };
}
