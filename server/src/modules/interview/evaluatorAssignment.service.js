import tbl_evaluator_assignment from "./evaluatorAssignment.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_interview from "./interview.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_application from "../application/application.model.js";
import User from "../auth/user.model.js";
import { dispatchDriveNotification } from "../notifications/notification.service.js";
import {
  EVALUATOR_ASSIGNMENT_SCOPE,
  EVALUATOR_ASSIGNMENT_STATUS,
  EVALUATOR_ASSIGNMENT_STRATEGY,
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
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";

const ELIGIBLE_EVALUATOR_ROLES = new Set([
  "Admin",
  "Super Admin",
  "TPO",
  "TPO / Placement Officer",
  "College",
  "College Admin",
  "Company",
  "Recruiter",
  "Recruiter / Company HR",
  "Evaluator",
  "Mentor",
  "Evaluator & Mentor",
  "Faculty",
  "Trainer",
  "Exam Coordinator",
  "Academic & Training Coordinator",
]);

const ACTIVE_ASSIGNMENT_STATUSES = [
  EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
  EVALUATOR_ASSIGNMENT_STATUS.ACCEPTED,
  EVALUATOR_ASSIGNMENT_STATUS.REASSIGNMENT_REQUESTED,
];

function buildTargetKey({ session_id, group_id, student_id, application_id, stage_id, exam_id }) {
  if (session_id) return `SESSION:${session_id}`;
  if (group_id) return `GROUP:${group_id}`;
  if (application_id) return `APP:${application_id}`;
  if (student_id) return `STUDENT:${student_id}`;
  return `STAGE:${stage_id || exam_id}`;
}

function resolveScope(payload = {}) {
  if (payload.assignment_scope && Object.values(EVALUATOR_ASSIGNMENT_SCOPE).includes(payload.assignment_scope)) {
    return payload.assignment_scope;
  }
  if (payload.session_id) return EVALUATOR_ASSIGNMENT_SCOPE.INTERVIEW_SESSION;
  if (payload.group_id) return EVALUATOR_ASSIGNMENT_SCOPE.GROUP;
  if (payload.student_id || payload.application_id) return EVALUATOR_ASSIGNMENT_SCOPE.CANDIDATE;
  return EVALUATOR_ASSIGNMENT_SCOPE.RECRUITMENT_STAGE;
}

function intervalsOverlap(startA, durA, startB, durB) {
  if (!startA || !startB) return false;
  const sA = new Date(startA).getTime();
  const eA = sA + Number(durA || 45) * 60 * 1000;
  const sB = new Date(startB).getTime();
  const eB = sB + Number(durB || 45) * 60 * 1000;
  return sA < eB && sB < eA;
}

export async function verifyEvaluatorEligibility(evaluatorId, exam) {
  const evalObjId = toObjectId(evaluatorId, "evaluator_id");
  const user = await User.findById(evalObjId).lean();
  if (!user) throw new NotFoundError("Evaluator user not found");

  if (user.is_active === false || String(user.status || "").toLowerCase() === "inactive") {
    throw new BadRequestError("Evaluator account is inactive");
  }
  if (!ELIGIBLE_EVALUATOR_ROLES.has(user.role)) {
    throw new UnauthorizedError(`User role '${user.role}' is not eligible to be assigned as an evaluator`);
  }

  const userInst = user.institute_id || user.college_id || null;
  if (
    user.role !== "Admin" &&
    exam?.institute_id &&
    userInst &&
    String(userInst) !== String(exam.institute_id)
  ) {
    throw new UnauthorizedError("Evaluator belongs to a different institute/tenant");
  }

  return user;
}

async function syncTargetEvaluatorList(exam, { session_id, group_id, evaluator_id, role, is_primary }, { remove = false } = {}) {
  try {
    if (session_id && typeof tbl_interview.updateOne === "function") {
      if (remove) {
        await tbl_interview.updateOne(
          { _id: toObjectId(session_id, "session_id") },
          { $pull: { interviewers: { user_id: toObjectId(evaluator_id, "evaluator_id") } } },
        );
      } else {
        await tbl_interview.updateOne(
          { _id: toObjectId(session_id, "session_id"), "interviewers.user_id": { $ne: toObjectId(evaluator_id, "evaluator_id") } },
          {
            $push: {
              interviewers: {
                user_id: toObjectId(evaluator_id, "evaluator_id"),
                role: role || "Recruiter",
                is_primary: Boolean(is_primary),
                weight: 1,
              },
            },
          },
        );
      }
    }
    if (group_id && exam?._id && typeof tbl_exam.updateOne === "function") {
      if (remove) {
        await tbl_exam.updateOne(
          { _id: exam._id, "gd_groups._id": toObjectId(group_id, "group_id") },
          { $pull: { "gd_groups.$.evaluators": { user_id: toObjectId(evaluator_id, "evaluator_id") } } },
        );
      } else {
        await tbl_exam.updateOne(
          { _id: exam._id, "gd_groups._id": toObjectId(group_id, "group_id") },
          {
            $push: {
              "gd_groups.$.evaluators": {
                user_id: toObjectId(evaluator_id, "evaluator_id"),
                role: role || "Recruiter",
                is_primary: Boolean(is_primary),
              },
            },
          },
        );
      }
    }
  } catch {
    // Non-fatal mirror sync
  }
}

export async function assignEvaluator(examId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment round / assessment not found");
  authorizeAptitudeManager(exam, actor);

  const evaluatorUser = await verifyEvaluatorEligibility(payload.evaluator_id, exam);
  const studentId = payload.student_id ? toObjectId(payload.student_id, "student_id") : null;
  if (studentId && String(studentId) === String(evaluatorUser._id)) {
    throw new BadRequestError("Conflict of interest: evaluator cannot evaluate themselves");
  }

  const targetKey = buildTargetKey({
    session_id: payload.session_id,
    group_id: payload.group_id,
    student_id: payload.student_id,
    application_id: payload.application_id,
    stage_id: payload.stage_id || exam.stage_id,
    exam_id: exam._id,
  });

  // Check duplicate active assignment, time conflicts, and capacity
  const existingForEvaluator = await tbl_evaluator_assignment
    .find({
      evaluator_id: evaluatorUser._id,
      assignment_status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    })
    .lean();

  if (existingForEvaluator.some((a) => String(a.exam_id) === String(exam._id) && a.target_key === targetKey)) {
    throw new ConflictError("Evaluator is already assigned to this target");
  }

  if (payload.scheduled_at) {
    const overlap = existingForEvaluator.find((a) =>
      intervalsOverlap(payload.scheduled_at, payload.duration_minutes || exam.timeLimit, a.scheduled_at, a.duration_minutes),
    );
    if (overlap) {
      throw new ConflictError("Evaluator has an overlapping assignment during this time slot");
    }
  }

  const maxCapacity = Number(payload.max_capacity ?? 20);
  if (existingForEvaluator.length >= maxCapacity && !payload.manual_override) {
    throw new BadRequestError(`Evaluator capacity (${maxCapacity}) reached`);
  }
  if (payload.manual_override && (!payload.override_reason || !String(payload.override_reason).trim())) {
    throw new BadRequestError("override_reason is required for manual capacity override");
  }

  const assignment = await tbl_evaluator_assignment.create({
    institute_id: exam.institute_id || null,
    placement_drive_id: exam.placement_drive_id || null,
    stage_id: payload.stage_id ? toObjectId(payload.stage_id, "stage_id") : exam.stage_id || null,
    exam_id: exam._id,
    application_id: payload.application_id ? toObjectId(payload.application_id, "application_id") : null,
    student_id: studentId,
    session_id: payload.session_id ? toObjectId(payload.session_id, "session_id") : null,
    group_id: payload.group_id ? toObjectId(payload.group_id, "group_id") : null,
    evaluator_id: evaluatorUser._id,
    evaluator_role: evaluatorUser.role,
    is_primary: Boolean(payload.is_primary),
    assignment_scope: resolveScope(payload),
    assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
    target_key: targetKey,
    scheduled_at: payload.scheduled_at ? new Date(payload.scheduled_at) : null,
    duration_minutes: Number(payload.duration_minutes || exam.timeLimit || 45),
    assigned_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    manual_override: Boolean(payload.manual_override),
    override_reason: String(payload.override_reason || "").trim(),
  });

  await syncTargetEvaluatorList(exam, {
    session_id: payload.session_id,
    group_id: payload.group_id,
    evaluator_id: evaluatorUser._id,
    role: evaluatorUser.role,
    is_primary: payload.is_primary,
  });

  await writeAptitudeAudit({
    actor,
    targetId: assignment._id,
    targetModel: "tbl_evaluator_assignment",
    instituteId: exam.institute_id,
    action: "EVALUATOR_ASSIGNED",
    metadata: { evaluator_id: String(evaluatorUser._id), target_key: targetKey, scope: assignment.assignment_scope },
  });

  return assignment;
}

export async function bulkAssignEvaluators(examId, { evaluator_id, targets = [], assignment_scope } = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment round / assessment not found");
  authorizeAptitudeManager(exam, actor);

  const evaluatorUser = await verifyEvaluatorEligibility(evaluator_id, exam);
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new BadRequestError("targets array is required for bulk assignment");
  }

  const existing = await tbl_evaluator_assignment
    .find({
      exam_id: exam._id,
      evaluator_id: evaluatorUser._id,
      assignment_status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    })
    .select("target_key")
    .lean();
  const existingKeys = new Set((existing || []).map((e) => e.target_key));

  const toInsert = [];
  const skipped = [];
  const failed = [];

  for (const t of targets) {
    if (t.student_id && String(t.student_id) === String(evaluatorUser._id)) {
      failed.push({ target: t, reason: "Conflict of interest: self-evaluation prohibited" });
      continue;
    }
    const targetKey = buildTargetKey({ ...t, stage_id: t.stage_id || exam.stage_id, exam_id: exam._id });
    if (existingKeys.has(targetKey)) {
      skipped.push({ target_key: targetKey, reason: "Already assigned" });
      continue;
    }
    existingKeys.add(targetKey);
    toInsert.push({
      institute_id: exam.institute_id || null,
      placement_drive_id: exam.placement_drive_id || null,
      stage_id: t.stage_id ? toObjectId(t.stage_id, "stage_id") : exam.stage_id || null,
      exam_id: exam._id,
      application_id: t.application_id ? toObjectId(t.application_id, "application_id") : null,
      student_id: t.student_id ? toObjectId(t.student_id, "student_id") : null,
      session_id: t.session_id ? toObjectId(t.session_id, "session_id") : null,
      group_id: t.group_id ? toObjectId(t.group_id, "group_id") : null,
      evaluator_id: evaluatorUser._id,
      evaluator_role: evaluatorUser.role,
      assignment_scope: assignment_scope || resolveScope(t),
      assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
      target_key: targetKey,
      assigned_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    });
  }

  let inserted = [];
  if (toInsert.length > 0 && typeof tbl_evaluator_assignment.insertMany === "function") {
    inserted = await tbl_evaluator_assignment.insertMany(toInsert, { ordered: false });
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    action: "BULK_EVALUATORS_ASSIGNED",
    metadata: { evaluator_id: String(evaluatorUser._id), assigned_count: toInsert.length, skipped_count: skipped.length },
  });

  return {
    assigned_count: toInsert.length,
    skipped_count: skipped.length,
    failed_count: failed.length,
    assigned: inserted,
    skipped,
    failed,
  };
}

export async function autoAssignEvaluators(
  examId,
  { evaluator_ids = [], targets = [], strategy = EVALUATOR_ASSIGNMENT_STRATEGY.ROUND_ROBIN, max_capacity = 20 } = {},
  actor,
) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment round / assessment not found");
  authorizeAptitudeManager(exam, actor);

  if (!Array.isArray(evaluator_ids) || evaluator_ids.length === 0) {
    throw new BadRequestError("evaluator_ids array is required");
  }
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new BadRequestError("targets array is required");
  }

  const eligibleEvaluators = [];
  for (const evId of evaluator_ids) {
    const user = await verifyEvaluatorEligibility(evId, exam);
    const activeCount = await tbl_evaluator_assignment.countDocuments({
      evaluator_id: user._id,
      assignment_status: { $in: ACTIVE_ASSIGNMENT_STATUSES },
    });
    eligibleEvaluators.push({ user, load: activeCount });
  }

  const normalizedStrategy = String(strategy || EVALUATOR_ASSIGNMENT_STRATEGY.ROUND_ROBIN).toUpperCase();
  let list = [...targets];
  if (normalizedStrategy === EVALUATOR_ASSIGNMENT_STRATEGY.RANDOM) {
    list = list.sort(() => Math.random() - 0.5);
  }

  const toInsert = [];
  const unassigned = [];
  let rrIdx = 0;

  for (const t of list) {
    const available = eligibleEvaluators.filter(
      (e) => e.load < Number(max_capacity) && (!t.student_id || String(t.student_id) !== String(e.user._id)),
    );
    if (available.length === 0) {
      unassigned.push({ target: t, reason: "No evaluator with available capacity" });
      continue;
    }

    let chosen;
    if (normalizedStrategy === EVALUATOR_ASSIGNMENT_STRATEGY.LOAD_BALANCED) {
      available.sort((a, b) => a.load - b.load);
      chosen = available[0];
    } else {
      chosen = available[rrIdx % available.length];
      rrIdx += 1;
    }

    chosen.load += 1;
    const targetKey = buildTargetKey({ ...t, stage_id: t.stage_id || exam.stage_id, exam_id: exam._id });
    toInsert.push({
      institute_id: exam.institute_id || null,
      placement_drive_id: exam.placement_drive_id || null,
      stage_id: t.stage_id ? toObjectId(t.stage_id, "stage_id") : exam.stage_id || null,
      exam_id: exam._id,
      application_id: t.application_id ? toObjectId(t.application_id, "application_id") : null,
      student_id: t.student_id ? toObjectId(t.student_id, "student_id") : null,
      session_id: t.session_id ? toObjectId(t.session_id, "session_id") : null,
      group_id: t.group_id ? toObjectId(t.group_id, "group_id") : null,
      evaluator_id: chosen.user._id,
      evaluator_role: chosen.user.role,
      assignment_scope: resolveScope(t),
      assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
      target_key: targetKey,
      assigned_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    });
  }

  let inserted = [];
  if (toInsert.length > 0 && typeof tbl_evaluator_assignment.insertMany === "function") {
    inserted = await tbl_evaluator_assignment.insertMany(toInsert, { ordered: false });
  }

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    action: "AUTO_ASSIGNMENT_EXECUTED",
    metadata: { strategy: normalizedStrategy, assigned_count: toInsert.length, unassigned_count: unassigned.length },
  });

  return {
    strategy: normalizedStrategy,
    assigned_count: toInsert.length,
    unassigned_count: unassigned.length,
    assigned: inserted,
    unassigned,
  };
}

export async function respondToEvaluatorAssignment(assignmentId, { action, reason = "" } = {}, actor) {
  const assignment = await tbl_evaluator_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  if (!assignment) throw new NotFoundError("Evaluator assignment not found");

  if (!actor || String(assignment.evaluator_id) !== String(actor.userId)) {
    throw new UnauthorizedError("You can only respond to your own evaluator assignments");
  }

  const act = String(action || "").toLowerCase();
  if (act === "accept") {
    if (assignment.assignment_status !== EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED) {
      throw new ConflictError(`Cannot accept assignment in ${assignment.assignment_status} state`);
    }
    assignment.assignment_status = EVALUATOR_ASSIGNMENT_STATUS.ACCEPTED;
    assignment.accepted_at = new Date();
  } else if (act === "decline") {
    if (![EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED, EVALUATOR_ASSIGNMENT_STATUS.ACCEPTED].includes(assignment.assignment_status)) {
      throw new ConflictError(`Cannot decline assignment in ${assignment.assignment_status} state`);
    }
    assignment.assignment_status = EVALUATOR_ASSIGNMENT_STATUS.DECLINED;
    assignment.declined_at = new Date();
    assignment.decline_reason = String(reason || "").trim();
  } else if (act === "request_reassignment") {
    assignment.assignment_status = EVALUATOR_ASSIGNMENT_STATUS.REASSIGNMENT_REQUESTED;
    assignment.decline_reason = String(reason || "").trim();
  } else {
    throw new BadRequestError(`Unsupported assignment action '${action}'`);
  }

  await assignment.save();

  const auditAction =
    act === "accept"
      ? "ASSIGNMENT_ACCEPTED"
      : act === "decline"
        ? "ASSIGNMENT_DECLINED"
        : "REASSIGNMENT_REQUESTED";

  await writeAptitudeAudit({
    actor,
    targetId: assignment._id,
    targetModel: "tbl_evaluator_assignment",
    instituteId: assignment.institute_id,
    action: auditAction,
  });

  return assignment;
}

export async function reassignEvaluator(assignmentId, { new_evaluator_id, reason = "" } = {}, actor) {
  const oldAssignment = await tbl_evaluator_assignment.findById(toObjectId(assignmentId, "assignmentId"));
  if (!oldAssignment) throw new NotFoundError("Evaluator assignment not found");

  const exam = await tbl_exam.findById(oldAssignment.exam_id).lean();
  if (!exam) throw new NotFoundError("Recruitment round / assessment not found");
  authorizeAptitudeManager(exam, actor);

  if (oldAssignment.assignment_status === EVALUATOR_ASSIGNMENT_STATUS.COMPLETED) {
    throw new ConflictError("Cannot reassign a completed evaluation assignment");
  }

  const newEvaluator = await verifyEvaluatorEligibility(new_evaluator_id, exam);
  if (oldAssignment.student_id && String(oldAssignment.student_id) === String(newEvaluator._id)) {
    throw new BadRequestError("Conflict of interest: evaluator cannot evaluate themselves");
  }

  // Create new assignment preserving old assignment history
  const newAssignment = await tbl_evaluator_assignment.create({
    institute_id: oldAssignment.institute_id,
    placement_drive_id: oldAssignment.placement_drive_id,
    stage_id: oldAssignment.stage_id,
    exam_id: oldAssignment.exam_id,
    application_id: oldAssignment.application_id,
    student_id: oldAssignment.student_id,
    session_id: oldAssignment.session_id,
    group_id: oldAssignment.group_id,
    evaluator_id: newEvaluator._id,
    evaluator_role: newEvaluator.role,
    is_primary: oldAssignment.is_primary,
    assignment_scope: oldAssignment.assignment_scope,
    assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
    target_key: oldAssignment.target_key,
    scheduled_at: oldAssignment.scheduled_at,
    duration_minutes: oldAssignment.duration_minutes,
    assigned_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    reassigned_from_id: oldAssignment._id,
    override_reason: String(reason || "").trim(),
  });

  oldAssignment.assignment_status = EVALUATOR_ASSIGNMENT_STATUS.REASSIGNED;
  oldAssignment.reassigned_to_id = newAssignment._id;
  await oldAssignment.save();

  await syncTargetEvaluatorList(exam, {
    session_id: oldAssignment.session_id,
    group_id: oldAssignment.group_id,
    evaluator_id: oldAssignment.evaluator_id,
  }, { remove: true });
  await syncTargetEvaluatorList(exam, {
    session_id: newAssignment.session_id,
    group_id: newAssignment.group_id,
    evaluator_id: newEvaluator._id,
    role: newEvaluator.role,
    is_primary: newAssignment.is_primary,
  });

  await writeAptitudeAudit({
    actor,
    targetId: newAssignment._id,
    targetModel: "tbl_evaluator_assignment",
    instituteId: exam.institute_id,
    action: "EVALUATOR_REASSIGNED",
    metadata: {
      old_assignment_id: String(oldAssignment._id),
      old_evaluator_id: String(oldAssignment.evaluator_id),
      new_evaluator_id: String(newEvaluator._id),
    },
  });

  return { old_assignment: oldAssignment, new_assignment: newAssignment };
}

export async function authorizeAssignedEvaluatorAccess({ examId, targetKey, actor }) {
  if (!actor || !actor.role) throw new UnauthorizedError("Authentication required");
  if (actor.role === "Student") throw new UnauthorizedError("Students cannot access evaluator records");
  if (["Admin", "TPO", "College"].includes(actor.role)) return true;

  const assignment = await tbl_evaluator_assignment
    .findOne({
      exam_id: toObjectId(examId, "examId"),
      target_key: targetKey,
      evaluator_id: toObjectId(actor.userId, "actorId"),
      assignment_status: { $in: [EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED, EVALUATOR_ASSIGNMENT_STATUS.ACCEPTED] },
    })
    .lean();

  if (!assignment) {
    throw new UnauthorizedError("You are not assigned as an evaluator for this target");
  }
  return assignment;
}

export async function getEvaluatorAssignmentsForActor(actor, { status, examId } = {}) {
  if (!actor || !actor.role || actor.role === "Student") {
    throw new UnauthorizedError("Students cannot access evaluator assignments");
  }
  const filter = { evaluator_id: toObjectId(actor.userId, "actorId") };
  if (status) filter.assignment_status = String(status).toUpperCase();
  if (examId) filter.exam_id = toObjectId(examId, "examId");

  const assignments = await tbl_evaluator_assignment
    .find(filter)
    .populate("student_id", "student_name email")
    .populate("exam_id", "title assessment_kind")
    .sort({ scheduled_at: 1, createdAt: -1 })
    .lean();

  return { assignments };
}

export async function getManagerAssignmentDashboard(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Recruitment round / assessment not found");
  authorizeAptitudeManager(exam, actor);

  const assignments = await tbl_evaluator_assignment
    .find({ exam_id: exam._id })
    .populate("evaluator_id", "name email role")
    .populate("student_id", "student_name email")
    .sort({ createdAt: -1 })
    .lean();

  const workloadMap = new Map();
  for (const a of assignments) {
    const evId = String(a.evaluator_id?._id || a.evaluator_id);
    if (!workloadMap.has(evId)) {
      workloadMap.set(evId, {
        evaluator_id: evId,
        name: a.evaluator_id?.name || "Evaluator",
        assigned: 0,
        completed: 0,
        pending: 0,
        declined: 0,
      });
    }
    const entry = workloadMap.get(evId);
    if (ACTIVE_ASSIGNMENT_STATUSES.includes(a.assignment_status)) {
      entry.assigned += 1;
      entry.pending += 1;
    } else if (a.assignment_status === EVALUATOR_ASSIGNMENT_STATUS.COMPLETED) {
      entry.assigned += 1;
      entry.completed += 1;
    } else if (a.assignment_status === EVALUATOR_ASSIGNMENT_STATUS.DECLINED) {
      entry.declined += 1;
    }
  }

  // Unassigned candidate detection for placement drives
  let unassignedCandidates = [];
  if (exam.placement_drive_id) {
    const drive = await PlacementDrive.findById(exam.placement_drive_id).select("registrations").lean();
    const assignedStudentIds = new Set(
      assignments
        .filter((a) => ACTIVE_ASSIGNMENT_STATUSES.includes(a.assignment_status) && a.student_id)
        .map((a) => String(a.student_id?._id || a.student_id)),
    );
    unassignedCandidates = (drive?.registrations || [])
      .filter((r) => !["CANCELLED", "WITHDRAWN"].includes(r.status) && r.outcome !== "REJECTED")
      .filter((r) => !assignedStudentIds.has(String(r.student_id)))
      .map((r) => ({ student_id: String(r.student_id) }));
  }

  return {
    exam,
    assignments,
    workload: [...workloadMap.values()],
    unassigned_candidates: unassignedCandidates,
  };
}
