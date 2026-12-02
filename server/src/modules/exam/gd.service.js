import mongoose from "mongoose";
import tbl_exam from "./exam.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import tbl_application_status_history from "../application/applicationStatusHistory.model.js";
import {
  dispatchApplicationNotification,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";
import {
  APTITUDE_LIFECYCLE_STATUS,
  APTITUDE_RESULT_VISIBILITY,
  EXAM_STATUS,
  GD_ATTENDANCE_STATUS,
  GD_EVALUATION_STATUS,
  GD_SESSION_STATUS,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  validateAptitudeConfigPayload,
  verifyStudentEligibilityForExam,
  writeAptitudeAudit,
} from "./aptitude.service.js";

const VALID_ATTENDANCE = new Set(Object.values(GD_ATTENDANCE_STATUS));
const VALID_SESSION_STATUS = new Set(Object.values(GD_SESSION_STATUS));

export function validateGdConfigPayload(payload = {}) {
  const prepTime = Number(payload.prep_time_minutes ?? 5);
  if (!Number.isFinite(prepTime) || prepTime < 0 || prepTime > 120) {
    throw new BadRequestError("prep_time_minutes must be between 0 and 120");
  }
  const discussionDuration = Number(payload.discussion_duration_minutes ?? 20);
  if (!Number.isFinite(discussionDuration) || discussionDuration <= 0 || discussionDuration > 180) {
    throw new BadRequestError("discussion_duration_minutes must be greater than 0 and <= 180");
  }
  const minPart = Number(payload.min_participants_per_group ?? 4);
  const maxPart = Number(payload.max_participants_per_group ?? 10);
  if (!Number.isInteger(minPart) || minPart < 1 || !Number.isInteger(maxPart) || maxPart < minPart) {
    throw new BadRequestError("min_participants_per_group (>= 1) must be <= max_participants_per_group");
  }
  const mode = String(payload.assignment_mode || "automatic").toLowerCase();
  if (!["manual", "automatic", "random"].includes(mode)) {
    throw new BadRequestError("assignment_mode must be manual, automatic, or random");
  }
  return {
    prep_time_minutes: Math.round(prepTime),
    discussion_duration_minutes: Math.round(discussionDuration),
    min_participants_per_group: minPart,
    max_participants_per_group: maxPart,
    assignment_mode: mode,
    reveal_topic_on_start: Boolean(payload.reveal_topic_on_start),
    require_attendance: payload.require_attendance !== undefined ? Boolean(payload.require_attendance) : true,
  };
}

export function calculateGdWeightedScore(exam, criterionScores = [], { groupScore = null } = {}) {
  const activeCriteria = (exam?.gd_criteria || []).filter((c) => c.is_active !== false);
  if (activeCriteria.length === 0) {
    throw new BadRequestError("No active GD evaluation criteria configured");
  }

  const scoreMap = new Map();
  for (const item of Array.isArray(criterionScores) ? criterionScores : []) {
    if (!item?.criterion_id) continue;
    scoreMap.set(String(item.criterion_id), Number(item.score));
  }

  let weightedSum = 0;
  let maxWeightedSum = 0;
  let individualWeighted = 0;
  let individualMaxWeighted = 0;

  for (const c of activeCriteria) {
    const cId = String(c._id);
    const maxScore = Number(c.max_score || 10);
    const weight = Number(c.weight || 1);
    const given = scoreMap.get(cId);

    if (c.is_mandatory !== false && (given === undefined || Number.isNaN(given))) {
      throw new BadRequestError(`Mandatory criterion '${c.name}' score is required`);
    }
    const safeScore = given !== undefined && !Number.isNaN(given) ? given : 0;
    if (safeScore < 0 || safeScore > maxScore) {
      throw new BadRequestError(`Score for '${c.name}' must be between 0 and ${maxScore}`);
    }

    weightedSum += safeScore * weight;
    maxWeightedSum += maxScore * weight;
    if (c.scope !== "group") {
      individualWeighted += safeScore * weight;
      individualMaxWeighted += maxScore * weight;
    }
  }

  const configuredMax = Number(exam?.total_marks) > 0 ? Number(exam.total_marks) : 100;
  const finalScore = maxWeightedSum > 0 ? Math.round((weightedSum / maxWeightedSum) * configuredMax * 100) / 100 : 0;
  const individualScore =
    individualMaxWeighted > 0 ? Math.round((individualWeighted / individualMaxWeighted) * configuredMax * 100) / 100 : finalScore;
  const percentage = configuredMax > 0 ? Math.round((finalScore / configuredMax) * 10000) / 100 : 0;

  const passingMarks = Number(exam?.passing_marks || 0);
  const passingPct = Number(exam?.passing_percentage || 0);
  const passed = finalScore >= passingMarks && percentage >= passingPct;

  return {
    individual_score: individualScore,
    group_score: groupScore !== null && groupScore !== undefined ? Number(groupScore) : null,
    final_score: finalScore,
    max_score: configuredMax,
    percentage,
    passed,
  };
}

function authorizeGdGroupEvaluator(exam, group, actor) {
  if (!actor || !actor.role) throw new UnauthorizedError("Authentication required");
  if (actor.role === "Student") throw new UnauthorizedError("Students cannot perform GD evaluator actions");
  if (actor.role === "Admin") return;

  const isAssigned = (group?.evaluators || []).some((e) => String(e.user_id) === String(actor.userId));
  if (isAssigned) {
    if (exam.institute_id && actor.instituteId && String(exam.institute_id) !== String(actor.instituteId)) {
      throw new UnauthorizedError("Cross-institute GD evaluation is forbidden");
    }
    return;
  }

  // TPO / College / Company / Recruiter managing their own institute/company round
  authorizeAptitudeManager(exam, actor);
}

export async function createOrConfigureGdRound(payload = {}, actor) {
  const baseConfig = validateAptitudeConfigPayload(
    {
      ...payload,
      subject: payload.subject || "Group Discussion",
      duration_minutes: payload.discussion_duration_minutes || payload.duration_minutes || 20,
      total_marks: payload.total_marks ?? 100,
      assessment_kind: "GROUP_DISCUSSION",
    },
    { partial: false },
  );
  const gdConfig = validateGdConfigPayload(payload);

  let resolvedInstituteId = actor.instituteId ? toObjectId(actor.instituteId, "instituteId") : null;
  let companyId = payload.company_id ? toObjectId(payload.company_id, "companyId") : null;
  let drive = null;

  if (payload.placement_drive_id) {
    const driveId = toObjectId(payload.placement_drive_id, "placement_drive_id");
    drive = await PlacementDrive.findOne({ _id: driveId, is_deleted: { $ne: true } }).lean();
    if (!drive) throw new NotFoundError("Placement drive not found");
    authorizeAptitudeManager(drive, actor);
    resolvedInstituteId = drive.institute_id || resolvedInstituteId;
    companyId = drive.company_id || companyId;
  } else {
    authorizeAptitudeManager({ institute_id: resolvedInstituteId, company_id: companyId }, actor);
  }

  const defaultCriteria = Array.isArray(payload.criteria) && payload.criteria.length > 0
    ? payload.criteria
    : [
        { name: "Communication", max_score: 10, weight: 1, is_mandatory: true, scope: "individual", is_active: true },
        { name: "Leadership & Teamwork", max_score: 10, weight: 1, is_mandatory: true, scope: "individual", is_active: true },
        { name: "Content & Critical Thinking", max_score: 10, weight: 1, is_mandatory: true, scope: "individual", is_active: true },
      ];

  const exam = await tbl_exam.create({
    institute_id: resolvedInstituteId,
    company_id: companyId,
    job_id: payload.job_id ? toObjectId(payload.job_id, "job_id") : null,
    placement_drive_id: drive ? drive._id : null,
    stage_id: payload.stage_id ? toObjectId(payload.stage_id, "stage_id") : null,
    round_id: payload.round_id ? toObjectId(payload.round_id, "round_id") : null,
    is_aptitude_round: false,
    assessment_kind: "GROUP_DISCUSSION",
    created_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    ...baseConfig,
    gd_config: gdConfig,
    gd_topics: [],
    gd_criteria: defaultCriteria,
    gd_groups: [],
    noOfQuestion: 0,
    status: EXAM_STATUS.DRAFT,
    lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
  });

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: resolvedInstituteId,
    companyId,
    action: "GD_ROUND_CREATED",
    changedFields: ["title", "gd_config", "gd_criteria"],
  });

  return exam;
}

export async function addGdTopic(examId, topicPayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const title = typeof topicPayload.title === "string" ? topicPayload.title.trim() : "";
  if (!title || title.length > 200) throw new BadRequestError("Topic title must be between 1 and 200 characters");

  exam.gd_topics.push({
    title,
    description: typeof topicPayload.description === "string" ? topicPayload.description.trim() : "",
    instructions: typeof topicPayload.instructions === "string" ? topicPayload.instructions.trim() : "",
    prep_time_minutes: Number(topicPayload.prep_time_minutes ?? exam.gd_config?.prep_time_minutes ?? 5),
    discussion_duration_minutes: Number(
      topicPayload.discussion_duration_minutes ?? exam.gd_config?.discussion_duration_minutes ?? 20,
    ),
    is_active: topicPayload.is_active !== undefined ? Boolean(topicPayload.is_active) : true,
  });
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_TOPIC_ADDED",
    metadata: { title },
  });
  return exam;
}

export async function createGdGroup(examId, groupPayload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const groupNumber = (exam.gd_groups?.length || 0) + 1;
  const groupName = typeof groupPayload.group_name === "string" && groupPayload.group_name.trim()
    ? groupPayload.group_name.trim()
    : `GD Group ${groupNumber}`;

  exam.gd_groups.push({
    group_name: groupName,
    group_number: groupNumber,
    topic_id: groupPayload.topic_id ? toObjectId(groupPayload.topic_id, "topic_id") : null,
    scheduled_at: groupPayload.scheduled_at ? new Date(groupPayload.scheduled_at) : null,
    venue: typeof groupPayload.venue === "string" ? groupPayload.venue.trim() : "",
    meeting_link: typeof groupPayload.meeting_link === "string" ? groupPayload.meeting_link.trim() : "",
    meeting_platform: typeof groupPayload.meeting_platform === "string" ? groupPayload.meeting_platform.trim() : "",
    session_status: groupPayload.scheduled_at ? GD_SESSION_STATUS.SCHEDULED : GD_SESSION_STATUS.CREATED,
    evaluators: Array.isArray(groupPayload.evaluators) ? groupPayload.evaluators : [],
    participants: [],
  });
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_GROUP_CREATED",
    metadata: { group_name: groupName },
  });
  return exam;
}

export async function assignStudentToGdGroup(examId, groupId, { student_id, application_id } = {}, actor) {
  const examObjectId = toObjectId(examId, "examId");
  const studentObjectId = toObjectId(student_id, "student_id");
  const exam = await tbl_exam.findById(examObjectId).lean();
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  // Verify student application / drive eligibility
  if (application_id) {
    const app = await tbl_application.findById(toObjectId(application_id, "application_id")).lean();
    if (!app) throw new NotFoundError("Application not found");
    if (String(app.student_id) !== String(studentObjectId)) {
      throw new BadRequestError("Application does not belong to student");
    }
    if (exam.placement_drive_id && app.placement_drive_id && String(app.placement_drive_id) !== String(exam.placement_drive_id)) {
      throw new BadRequestError("Application does not belong to this placement drive");
    }
    if (["Withdrawn", "Rejected", "WITHDRAWN", "REJECTED"].includes(app.application_status) || app.eligibility_status === "ineligible") {
      throw new BadRequestError("Student application is withdrawn, rejected, or ineligible");
    }
  } else if (exam.placement_drive_id) {
    const drive = await PlacementDrive.findById(exam.placement_drive_id).select("registrations").lean();
    const reg = (drive?.registrations || []).find((r) => String(r.student_id) === String(studentObjectId));
    if (!reg || ["CANCELLED", "WITHDRAWN"].includes(reg.status)) {
      throw new BadRequestError("Student is not eligible/registered for this placement drive");
    }
  }

  const groups = Array.isArray(exam.gd_groups) ? [...exam.gd_groups] : [];
  const targetIdx = groups.findIndex((g) => String(g._id) === String(groupId));
  if (targetIdx === -1) throw new NotFoundError("GD group not found");

  // Duplicate active group assignment guard
  const alreadyAssigned = groups.some(
    (g) =>
      g.session_status !== GD_SESSION_STATUS.CANCELLED &&
      (g.participants || []).some((p) => String(p.student_id) === String(studentObjectId)),
  );
  if (alreadyAssigned) {
    throw new ConflictError("Student is already assigned to an active GD group in this round");
  }

  const maxCap = Number(exam.gd_config?.max_participants_per_group || 10);
  const currentParticipants = groups[targetIdx].participants || [];
  if (currentParticipants.length >= maxCap) {
    throw new BadRequestError(`GD group capacity (${maxCap}) exceeded`);
  }

  groups[targetIdx] = {
    ...groups[targetIdx],
    participants: [
      ...currentParticipants,
      {
        student_id: studentObjectId,
        application_id: application_id ? toObjectId(application_id, "application_id") : null,
        attendance_status: GD_ATTENDANCE_STATUS.PENDING,
        evaluation_status: GD_EVALUATION_STATUS.NOT_STARTED,
      },
    ],
  };

  // Atomic optimistic concurrency update
  const updated = await tbl_exam.findOneAndUpdate(
    { _id: examObjectId, exam_version: exam.exam_version || 1 },
    { $set: { gd_groups: groups }, $inc: { exam_version: 1 } },
    { new: true },
  );
  if (!updated) {
    throw new ConflictError("Concurrent group assignment detected; please refresh and retry");
  }

  await writeAptitudeAudit({
    actor,
    targetId: examObjectId,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_STUDENT_ASSIGNED",
    metadata: { group_id: String(groupId), student_id: String(studentObjectId) },
  });

  return updated;
}

export async function autoAssignGdGroups(examId, { students = [], randomize = false } = {}, actor) {
  const examObjectId = toObjectId(examId, "examId");
  const exam = await tbl_exam.findById(examObjectId).lean();
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const maxCap = Number(exam.gd_config?.max_participants_per_group || 10);
  const existingGroups = Array.isArray(exam.gd_groups) ? [...exam.gd_groups] : [];
  const assignedSet = new Set(
    existingGroups
      .filter((g) => g.session_status !== GD_SESSION_STATUS.CANCELLED)
      .flatMap((g) => (g.participants || []).map((p) => String(p.student_id))),
  );

  let unassigned = (Array.isArray(students) ? students : []).filter(
    (s) => s?.student_id && !assignedSet.has(String(s.student_id)),
  );
  if (randomize) {
    unassigned = [...unassigned].sort(() => Math.random() - 0.5);
  }
  if (unassigned.length === 0) {
    throw new BadRequestError("No unassigned eligible students provided");
  }

  const newGroups = [];
  for (let i = 0; i < unassigned.length; i += maxCap) {
    const chunk = unassigned.slice(i, i + maxCap);
    const num = existingGroups.length + newGroups.length + 1;
    newGroups.push({
      group_name: `GD Group ${num}`,
      group_number: num,
      session_status: GD_SESSION_STATUS.CREATED,
      evaluators: [],
      participants: chunk.map((s) => ({
        student_id: toObjectId(s.student_id, "student_id"),
        application_id: s.application_id ? toObjectId(s.application_id, "application_id") : null,
        attendance_status: GD_ATTENDANCE_STATUS.PENDING,
        evaluation_status: GD_EVALUATION_STATUS.NOT_STARTED,
      })),
    });
  }

  const updated = await tbl_exam.findOneAndUpdate(
    { _id: examObjectId, exam_version: exam.exam_version || 1 },
    { $set: { gd_groups: [...existingGroups, ...newGroups] }, $inc: { exam_version: 1 } },
    { new: true },
  );
  if (!updated) throw new ConflictError("Concurrent update detected while generating GD groups");

  await writeAptitudeAudit({
    actor,
    targetId: examObjectId,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_GROUPS_AUTO_ASSIGNED",
    metadata: { groups_created: newGroups.length, students_assigned: unassigned.length },
  });
  return updated;
}

export async function assignGdEvaluators(examId, groupId, evaluators = [], actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const group = (exam.gd_groups || []).find((g) => String(g._id) === String(groupId));
  if (!group) throw new NotFoundError("GD group not found");

  group.evaluators = (Array.isArray(evaluators) ? evaluators : []).map((ev, idx) => ({
    user_id: toObjectId(ev.user_id || ev, "evaluator user_id"),
    role: ev.role || "TPO",
    is_primary: ev.is_primary !== undefined ? Boolean(ev.is_primary) : idx === 0,
  }));
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_EVALUATORS_ASSIGNED",
    metadata: { group_id: String(groupId), count: group.evaluators.length },
  });
  return exam;
}

export async function scheduleOrUpdateGdSession(examId, groupId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const group = (exam.gd_groups || []).find((g) => String(g._id) === String(groupId));
  if (!group) throw new NotFoundError("GD group not found");

  if (payload.scheduled_at !== undefined) {
    const dt = new Date(payload.scheduled_at);
    if (Number.isNaN(dt.getTime())) throw new BadRequestError("Invalid scheduled_at date");
    group.scheduled_at = dt;
    if (group.session_status === GD_SESSION_STATUS.CREATED) {
      group.session_status = GD_SESSION_STATUS.SCHEDULED;
    }
  }
  if (payload.venue !== undefined) group.venue = String(payload.venue || "").trim();
  if (payload.meeting_link !== undefined) group.meeting_link = String(payload.meeting_link || "").trim();
  if (payload.meeting_platform !== undefined) group.meeting_platform = String(payload.meeting_platform || "").trim();
  if (payload.topic_id !== undefined) group.topic_id = payload.topic_id ? toObjectId(payload.topic_id, "topic_id") : null;
  if (payload.session_status !== undefined) {
    const nextStatus = String(payload.session_status).toUpperCase();
    if (!VALID_SESSION_STATUS.has(nextStatus)) throw new BadRequestError(`Invalid session_status '${nextStatus}'`);
    group.session_status = nextStatus;
    if (nextStatus === GD_SESSION_STATUS.IN_PROGRESS && !group.actual_started_at) {
      group.actual_started_at = new Date();
    }
    if (nextStatus === GD_SESSION_STATUS.COMPLETED && !group.actual_ended_at) {
      group.actual_ended_at = new Date();
    }
  }

  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  // Optional calendar & notification sync
  try {
    if (exam.placement_drive_id && group.scheduled_at && typeof dispatchDriveNotification === "function") {
      await dispatchDriveNotification({
        eventType: "DRIVE_STAGE_UPDATED",
        driveId: exam.placement_drive_id,
        instituteId: exam.institute_id || null,
        title: `GD Session Scheduled: ${group.group_name}`,
        message: `Scheduled at ${group.scheduled_at.toISOString()}`,
      });
    }
  } catch {
    // Non-fatal
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_SESSION_UPDATED",
    metadata: { group_id: String(groupId), session_status: group.session_status },
  });
  return group;
}

export async function markGdAttendance(examId, groupId, { student_id, attendance_status } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  const group = (exam.gd_groups || []).find((g) => String(g._id) === String(groupId));
  if (!group) throw new NotFoundError("GD group not found");

  authorizeGdGroupEvaluator(exam, group, actor);

  const normalizedStatus = String(attendance_status || "").toLowerCase();
  if (!VALID_ATTENDANCE.has(normalizedStatus) || normalizedStatus === GD_ATTENDANCE_STATUS.PENDING) {
    throw new BadRequestError(`Invalid attendance_status '${attendance_status}'`);
  }

  const participant = (group.participants || []).find((p) => String(p.student_id) === String(student_id));
  if (!participant) throw new NotFoundError("Participant not found in this GD group");

  participant.attendance_status = normalizedStatus;
  participant.attendance_marked_at = new Date();
  participant.attendance_marked_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  await exam.save();

  if (normalizedStatus === GD_ATTENDANCE_STATUS.ABSENT && participant.application_id) {
    try {
      await tbl_application.findByIdAndUpdate(participant.application_id, {
        $set: { round_status: "eliminated", application_status: "Rejected", final_result: "rejected" },
      });
      if (typeof tbl_application_status_history.create === "function") {
        await tbl_application_status_history.create({
          application_id: participant.application_id,
          student_id: participant.student_id,
          institute_id: exam.institute_id || null,
          previous_status: "GD_SCHEDULED",
          new_status: "GD_ABSENT",
          changed_by: toObjectId(actor.userId, "actorId"),
          changed_by_role: actor.role,
          reason: "Marked absent in Group Discussion session",
        });
      }
    } catch {
      // Non-fatal
    }
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_ATTENDANCE_MARKED",
    metadata: { group_id: String(groupId), student_id: String(student_id), attendance_status: normalizedStatus },
  });
  return participant;
}

export async function evaluateGdParticipant(
  examId,
  groupId,
  { student_id, criterion_scores = [], group_score = null, comments = "", private_notes = "", recommendation = "", reopen = false } = {},
  actor,
) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  const group = (exam.gd_groups || []).find((g) => String(g._id) === String(groupId));
  if (!group) throw new NotFoundError("GD group not found");

  authorizeGdGroupEvaluator(exam, group, actor);

  const participant = (group.participants || []).find((p) => String(p.student_id) === String(student_id));
  if (!participant) throw new NotFoundError("Participant not found in this GD group");

  if (participant.evaluation_status === GD_EVALUATION_STATUS.EVALUATED && !reopen) {
    throw new ConflictError("Participant has already been evaluated; reopen explicitly to modify");
  }
  if (exam.gd_config?.require_attendance && participant.attendance_status === GD_ATTENDANCE_STATUS.ABSENT) {
    throw new BadRequestError("Cannot pass or evaluate an absent participant");
  }

  const scoreRes = calculateGdWeightedScore(exam, criterion_scores, { groupScore: group_score });

  participant.criterion_scores = criterion_scores;
  participant.individual_score = scoreRes.individual_score;
  participant.group_score = scoreRes.group_score;
  participant.final_score = scoreRes.final_score;
  participant.percentage = scoreRes.percentage;
  participant.passed = scoreRes.passed;
  participant.comments = String(comments || "").trim();
  participant.private_notes = String(private_notes || "").trim();
  participant.recommendation = String(recommendation || "").trim();
  participant.evaluation_status = GD_EVALUATION_STATUS.EVALUATED;
  participant.evaluated_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  participant.evaluated_at = new Date();

  await exam.save();

  // Pipeline progression & ApplicationStatusHistory
  try {
    if (participant.application_id && typeof tbl_application.findByIdAndUpdate === "function") {
      await tbl_application.findByIdAndUpdate(participant.application_id, {
        $set: {
          round_status: scoreRes.passed ? "in_progress" : "eliminated",
          application_status: scoreRes.passed ? "Interview" : "Rejected",
          final_result: scoreRes.passed ? "pending" : "rejected",
        },
      });
      if (typeof tbl_application_status_history.create === "function") {
        await tbl_application_status_history.create({
          application_id: participant.application_id,
          student_id: participant.student_id,
          institute_id: exam.institute_id || null,
          previous_status: "GD_SCHEDULED",
          new_status: scoreRes.passed ? "GD_COMPLETED" : "GD_FAILED",
          changed_by: toObjectId(actor.userId, "actorId"),
          changed_by_role: actor.role,
          reason: `GD evaluation: ${scoreRes.final_score}/${scoreRes.max_score} (${scoreRes.percentage}%)`,
        });
      }
    }

    if (exam.placement_drive_id && exam.stage_id && typeof PlacementDrive.updateOne === "function") {
      const setPayload = { "registrations.$.outcome": scoreRes.passed ? "PENDING" : "REJECTED" };
      if (scoreRes.passed && typeof PlacementDrive.findById === "function") {
        const driveDoc = await PlacementDrive.findById(exam.placement_drive_id).select("recruitment_stages").lean();
        const activeStages = (driveDoc?.recruitment_stages || [])
          .filter((s) => s.active !== false && !s.is_archived)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const idx = activeStages.findIndex((s) => String(s.stage_id) === String(exam.stage_id));
        if (idx !== -1 && idx + 1 < activeStages.length) {
          setPayload["registrations.$.current_stage_id"] = activeStages[idx + 1].stage_id;
          setPayload["registrations.$.current_stage"] = activeStages[idx + 1].name;
        }
      }
      await PlacementDrive.updateOne(
        { _id: exam.placement_drive_id, "registrations.student_id": participant.student_id },
        {
          $set: setPayload,
          $push: {
            "registrations.$.stage_history": {
              stage_id: exam.stage_id,
              stage_name: exam.title,
              status: scoreRes.passed ? "PASSED" : "FAILED",
              updated_at: new Date(),
              notes: `GD score ${scoreRes.final_score}/${scoreRes.max_score} (${scoreRes.percentage}%)`,
            },
          },
        },
      );
    }
  } catch {
    // Non-fatal pipeline sync
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_PARTICIPANT_EVALUATED",
    metadata: { group_id: String(groupId), student_id: String(student_id), final_score: scoreRes.final_score, passed: scoreRes.passed },
  });

  return participant;
}

export async function publishGdResults(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  if (exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED) {
    throw new ConflictError("GD results have already been published");
  }

  const now = new Date();
  exam.lifecycle_status = APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED;
  exam.results_published_at = now;
  exam.results_published_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  for (const g of exam.gd_groups || []) {
    g.session_status = GD_SESSION_STATUS.RESULT_PUBLISHED;
    for (const p of g.participants || []) {
      if (p.evaluation_status === GD_EVALUATION_STATUS.EVALUATED) {
        p.evaluation_status = GD_EVALUATION_STATUS.PUBLISHED;
      }
    }
  }
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    companyId: exam.company_id,
    action: "GD_RESULTS_PUBLISHED",
  });
  return { published: true, published_at: now };
}

export async function getStudentGdOverview(examId, { applicationId } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("GD round not found");
  await verifyStudentEligibilityForExam(exam, actor.userId, applicationId, actor);

  let assignedGroup = null;
  let myParticipant = null;
  for (const g of exam.gd_groups || []) {
    const found = (g.participants || []).find((p) => String(p.student_id) === String(actor.userId));
    if (found) {
      assignedGroup = g;
      myParticipant = found;
      break;
    }
  }

  const sessionStarted =
    assignedGroup &&
    [GD_SESSION_STATUS.IN_PROGRESS, GD_SESSION_STATUS.COMPLETED, GD_SESSION_STATUS.EVALUATED, GD_SESSION_STATUS.RESULT_PUBLISHED].includes(
      assignedGroup.session_status,
    );

  const topicObj = assignedGroup?.topic_id
    ? (exam.gd_topics || []).find((t) => String(t._id) === String(assignedGroup.topic_id))
    : null;

  const canRevealTopic = !exam.gd_config?.reveal_topic_on_start || sessionStarted;
  const canShowResult =
    myParticipant &&
    (exam.result_visibility === APTITUDE_RESULT_VISIBILITY.IMMEDIATE ||
      exam.lifecycle_status === APTITUDE_LIFECYCLE_STATUS.RESULT_PUBLISHED ||
      myParticipant.evaluation_status === GD_EVALUATION_STATUS.PUBLISHED);

  return {
    gd_round: {
      _id: exam._id,
      title: exam.title,
      instructions: exam.instructions,
      lifecycle_status: exam.lifecycle_status,
      prep_time_minutes: exam.gd_config?.prep_time_minutes,
      discussion_duration_minutes: exam.gd_config?.discussion_duration_minutes,
    },
    group: assignedGroup
      ? {
          _id: assignedGroup._id,
          group_name: assignedGroup.group_name,
          group_number: assignedGroup.group_number,
          scheduled_at: assignedGroup.scheduled_at,
          venue: assignedGroup.venue,
          meeting_link: assignedGroup.meeting_link,
          meeting_platform: assignedGroup.meeting_platform,
          session_status: assignedGroup.session_status,
          topic: canRevealTopic && topicObj ? { title: topicObj.title, description: topicObj.description } : null,
        }
      : null,
    my_status: myParticipant
      ? {
          attendance_status: myParticipant.attendance_status,
          evaluation_status: myParticipant.evaluation_status,
          // Private evaluator notes & other students' scores NEVER exposed!
          result: canShowResult
            ? {
                final_score: myParticipant.final_score,
                percentage: myParticipant.percentage,
                passed: myParticipant.passed,
                comments: myParticipant.comments,
              }
            : null,
        }
      : null,
  };
}

export async function getGdDashboardStats(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("GD round not found");
  authorizeAptitudeManager(exam, actor);

  const allParticipants = (exam.gd_groups || []).flatMap((g) => g.participants || []);
  const presentCount = allParticipants.filter((p) => p.attendance_status === GD_ATTENDANCE_STATUS.PRESENT || p.attendance_status === GD_ATTENDANCE_STATUS.LATE).length;
  const evaluated = allParticipants.filter((p) => p.final_score !== null && p.final_score !== undefined);
  const passed = evaluated.filter((p) => p.passed === true);
  const failed = evaluated.filter((p) => p.passed === false);
  const scores = evaluated.map((p) => Number(p.final_score));

  return {
    exam,
    stats: {
      totalGroups: (exam.gd_groups || []).length,
      totalAssigned: allParticipants.length,
      attendanceRate: allParticipants.length > 0 ? Math.round((presentCount / allParticipants.length) * 10000) / 100 : 0,
      evaluated: evaluated.length,
      passed: passed.length,
      failed: failed.length,
      passRate: evaluated.length > 0 ? Math.round((passed.length / evaluated.length) * 10000) / 100 : 0,
      averageScore: scores.length > 0 ? Math.round((scores.reduce((s, n) => s + n, 0) / scores.length) * 100) / 100 : 0,
      highestScore: scores.length > 0 ? Math.max(...scores) : 0,
      lowestScore: scores.length > 0 ? Math.min(...scores) : 0,
    },
  };
}
