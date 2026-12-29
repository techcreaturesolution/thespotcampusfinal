import mongoose from "mongoose";
import { tbl_alumni_mentorship, tbl_alumni_profile } from "../alumni/alumni.model.js";
import {
  tbl_mentor_profile,
  tbl_mentorship_assignment,
  tbl_mentorship_feedback,
  tbl_mentorship_goal,
  tbl_mentorship_session,
} from "./mentorship.model.js";

const REQUEST_TRANSITIONS = {
  REQUESTED: ["PENDING_REVIEW", "APPROVED", "DECLINED", "CANCELLED"],
  PENDING_REVIEW: ["APPROVED", "DECLINED", "CANCELLED"],
  APPROVED: ["ASSIGNED", "ACTIVE", "DECLINED", "CANCELLED"],
  ASSIGNED: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  DECLINED: [],
  CANCELLED: [],
};

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function resolveInstituteScope(user) {
  const inst = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return String(inst);
}

export async function registerMentor({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const alumni = await tbl_alumni_profile.findOne({
    user_id: user._id || user.id,
    institute_id: instituteId,
  });
  if (!alumni) {
    throw createHttpError(404, "Alumni profile not found for this institution");
  }
  if (alumni.verification_status !== "VERIFIED") {
    throw createHttpError(403, "Only verified alumni can register as mentors");
  }

  const existing = await tbl_mentor_profile.findOne({ alumni_id: alumni._id });
  if (existing) {
    throw createHttpError(409, "Mentor profile already exists for this alumni");
  }

  const mentor = await tbl_mentor_profile.create({
    alumni_id: alumni._id,
    user_id: alumni.user_id,
    institute_id: alumni.institute_id,
    designation: payload.designation || "",
    current_company: payload.current_company || "",
    industry: payload.industry || "",
    experience_years: Number(payload.experience_years || 0),
    technical_skills: Array.isArray(payload.technical_skills) ? payload.technical_skills : [],
    areas_of_expertise: Array.isArray(payload.areas_of_expertise) ? payload.areas_of_expertise : [],
    guidance_topics: Array.isArray(payload.guidance_topics) ? payload.guidance_topics : [],
    preferred_departments: Array.isArray(payload.preferred_departments) ? payload.preferred_departments : [],
    preferred_graduation_years: Array.isArray(payload.preferred_graduation_years) ? payload.preferred_graduation_years : [],
    languages: Array.isArray(payload.languages) && payload.languages.length ? payload.languages : ["English"],
    preferred_mode: payload.preferred_mode || "ONLINE",
    weekly_availability: Array.isArray(payload.weekly_availability) ? payload.weekly_availability : [],
    max_active_mentees: Math.max(1, Number(payload.max_active_mentees || alumni.mentor_capacity || 3)),
    introduction: payload.introduction || "",
    visibility: payload.visibility || "INSTITUTE_ONLY",
    status: payload.auto_approve ? "ACTIVE" : "PENDING_APPROVAL",
    status_history: [{ status: payload.auto_approve ? "ACTIVE" : "PENDING_APPROVAL", changed_at: new Date() }],
  });

  await tbl_alumni_profile.updateOne(
    { _id: alumni._id },
    { $set: { is_mentor: true, mentor_expertise: mentor.areas_of_expertise, mentor_capacity: mentor.max_active_mentees } },
  );

  return mentor;
}

export async function listMentors({ user, query = {} }) {
  const instituteId = resolveInstituteScope(user);
  const filter = {
    institute_id: instituteId,
    status: "ACTIVE",
  };
  if (query.industry) filter.industry = new RegExp(String(query.industry), "i");
  if (query.company) filter.current_company = new RegExp(String(query.company), "i");
  if (query.skill) filter.technical_skills = { $in: [new RegExp(String(query.skill), "i")] };
  if (query.topic) filter.guidance_topics = { $in: [new RegExp(String(query.topic), "i")] };
  if (query.department) filter.preferred_departments = { $in: [String(query.department)] };

  const mentors = await tbl_mentor_profile
    .find(filter)
    .populate("alumni_id", "full_name department branch graduation_year visibility hide_contact_details")
    .lean();

  const studentSkills = Array.isArray(query.student_skills)
    ? query.student_skills.map((s) => String(s).toLowerCase())
    : [];
  const studentDept = query.student_department ? String(query.student_department).toLowerCase() : "";

  return mentors
    .filter((m) => (m.active_mentees_count || 0) < (m.max_active_mentees || 3))
    .map((m) => {
      const reasons = [];
      let matchScore = 0;
      const mentorSkills = (m.technical_skills || []).map((s) => String(s).toLowerCase());
      const overlap = studentSkills.filter((s) => mentorSkills.includes(s));
      if (overlap.length) {
        matchScore += overlap.length * 25;
        reasons.push(`Matching skills: ${overlap.join(", ")}`);
      }
      if (studentDept && (m.preferred_departments || []).some((d) => String(d).toLowerCase() === studentDept)) {
        matchScore += 20;
        reasons.push(`Preferred department match (${query.student_department})`);
      }
      if ((m.experience_years || 0) >= 3) {
        matchScore += 10;
        reasons.push(`${m.experience_years}+ years industry experience`);
      }
      return {
        ...m,
        available_slots: Math.max(0, (m.max_active_mentees || 3) - (m.active_mentees_count || 0)),
        advisory_match_score: Math.min(100, matchScore),
        match_reasons: reasons,
        advisory_only: true,
      };
    });
}

export async function createMentorshipRequest({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const mentor = await tbl_mentor_profile.findOne({ _id: payload.mentor_id, institute_id: instituteId });
  if (!mentor || mentor.status !== "ACTIVE") {
    throw createHttpError(404, "Active mentor not found in your institution");
  }
  if ((mentor.active_mentees_count || 0) >= (mentor.max_active_mentees || 3)) {
    throw createHttpError(409, "Mentor has reached maximum active mentee capacity");
  }

  return tbl_alumni_mentorship.create({
    mentor_alumni_id: mentor.alumni_id,
    mentee_student_id: user.student_id || user._id || user.id,
    institute_id: instituteId,
    topic: payload.topic || payload.goals || "Career Guidance",
    status: "REQUESTED",
  });
}

export async function updateMentorshipRequestStatus({ user, requestId, nextStatus, remarks = "" }) {
  const instituteId = resolveInstituteScope(user);
  const reqDoc = await tbl_alumni_mentorship.findOne({ _id: requestId, institute_id: instituteId });
  if (!reqDoc) {
    throw createHttpError(404, "Mentorship request not found");
  }
  const allowed = REQUEST_TRANSITIONS[reqDoc.status] || [];
  if (!allowed.includes(nextStatus)) {
    throw createHttpError(400, `Invalid status transition from ${reqDoc.status} to ${nextStatus}`);
  }
  reqDoc.status = nextStatus;
  if (remarks) {
    reqDoc.feedback = { ...(reqDoc.feedback || {}), coordinator_or_mentor_remarks: remarks };
  }
  await reqDoc.save();
  return reqDoc;
}

export async function assignMentor({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const mentor = await tbl_mentor_profile.findOne({ _id: payload.mentor_id, institute_id: instituteId });
  if (!mentor || mentor.status !== "ACTIVE") {
    throw createHttpError(404, "Active mentor not found in your institution");
  }

  const duplicate = await tbl_mentorship_assignment.findOne({
    mentor_id: mentor._id,
    student_id: payload.student_id,
    status: "ACTIVE",
  });
  if (duplicate) {
    throw createHttpError(409, "Duplicate active mentorship assignment is not allowed");
  }

  // Atomic capacity check & increment
  const updatedMentor = await tbl_mentor_profile.findOneAndUpdate(
    {
      _id: mentor._id,
      institute_id: instituteId,
      status: "ACTIVE",
      $expr: { $lt: ["$active_mentees_count", "$max_active_mentees"] },
    },
    { $inc: { active_mentees_count: 1 } },
    { new: true },
  );
  if (!updatedMentor) {
    throw createHttpError(409, "Mentor capacity reached");
  }

  const assignment = await tbl_mentorship_assignment.create({
    mentor_id: mentor._id,
    alumni_id: mentor.alumni_id,
    student_id: payload.student_id,
    request_id: payload.request_id || null,
    institute_id: instituteId,
    assigned_by: user._id || user.id,
    duration_weeks: Number(payload.duration_weeks || 12),
    status: "ACTIVE",
    assignment_history: [{ action: "ASSIGNED", by: user._id || user.id, at: new Date() }],
  });

  if (payload.request_id && mongoose.isValidObjectId(payload.request_id)) {
    await tbl_alumni_mentorship.updateOne(
      { _id: payload.request_id, institute_id: instituteId },
      { $set: { status: "ASSIGNED" } },
    );
  }

  return assignment;
}

export async function createGoal({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const assignment = await tbl_mentorship_assignment.findOne({
    _id: payload.assignment_id,
    institute_id: instituteId,
  });
  if (!assignment) {
    throw createHttpError(404, "Mentorship assignment not found");
  }
  return tbl_mentorship_goal.create({
    assignment_id: assignment._id,
    institute_id: instituteId,
    title: payload.title,
    description: payload.description || "",
    category: payload.category || "CAREER_PLANNING",
    target_date: payload.target_date || null,
    priority: payload.priority || "MEDIUM",
    owner_role: payload.owner_role || "STUDENT",
    milestones: Array.isArray(payload.milestones) ? payload.milestones : [],
  });
}

export async function scheduleSession({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const assignment = await tbl_mentorship_assignment.findOne({
    _id: payload.assignment_id,
    institute_id: instituteId,
    status: "ACTIVE",
  });
  if (!assignment) {
    throw createHttpError(404, "Active mentorship assignment not found");
  }
  return tbl_mentorship_session.create({
    assignment_id: assignment._id,
    institute_id: instituteId,
    scheduled_at: new Date(payload.scheduled_at),
    duration_minutes: Number(payload.duration_minutes || 45),
    timezone: payload.timezone || "Asia/Kolkata",
    mode: payload.mode || "ONLINE",
    meeting_link_or_location: payload.meeting_link_or_location || "",
    agenda: payload.agenda || "",
  });
}

export async function getSessionDetails({ user, sessionId }) {
  const instituteId = resolveInstituteScope(user);
  const session = await tbl_mentorship_session.findOne({ _id: sessionId, institute_id: instituteId }).lean();
  if (!session) {
    throw createHttpError(404, "Mentorship session not found");
  }
  const role = String(user?.role || "").toLowerCase();
  if (role === "student" && !session.share_mentor_notes) {
    delete session.confidential_mentor_notes;
  }
  return session;
}

export async function submitFeedback({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const assignment = await tbl_mentorship_assignment.findOne({
    _id: payload.assignment_id,
    institute_id: instituteId,
  });
  if (!assignment) {
    throw createHttpError(404, "Mentorship assignment not found");
  }
  return tbl_mentorship_feedback.create({
    assignment_id: assignment._id,
    session_id: payload.session_id || null,
    institute_id: instituteId,
    author_user_id: user._id || user.id,
    author_role: String(user.role || "STUDENT").toUpperCase(),
    ratings: payload.ratings || {},
    comments: payload.comments || "",
    is_confidential: Boolean(payload.is_confidential),
  });
}

export async function getMentorshipAnalytics({ user }) {
  const instituteId = resolveInstituteScope(user);
  const [totalMentors, activeMentors, totalRequests, pendingRequests, activeAssignments, completedSessions, completedGoals] =
    await Promise.all([
      tbl_mentor_profile.countDocuments({ institute_id: instituteId }),
      tbl_mentor_profile.countDocuments({ institute_id: instituteId, status: "ACTIVE" }),
      tbl_alumni_mentorship.countDocuments({ institute_id: instituteId }),
      tbl_alumni_mentorship.countDocuments({ institute_id: instituteId, status: { $in: ["REQUESTED", "PENDING_REVIEW"] } }),
      tbl_mentorship_assignment.countDocuments({ institute_id: instituteId, status: "ACTIVE" }),
      tbl_mentorship_session.countDocuments({ institute_id: instituteId, status: "COMPLETED" }),
      tbl_mentorship_goal.countDocuments({ institute_id: instituteId, status: "COMPLETED" }),
    ]);

  return {
    totalMentors,
    activeMentors,
    totalRequests,
    pendingRequests,
    activeAssignments,
    completedSessions,
    completedGoals,
  };
}

export async function getMentorWorkspace({ user }) {
  const instituteId = resolveInstituteScope(user);
  const userId = user?._id || user?.id;
  const mentorProfile = await tbl_mentor_profile.findOne({ user_id: userId, institute_id: instituteId }).lean();
  const alumniFilter = mentorProfile?.alumni_id ? { mentor_alumni_id: mentorProfile.alumni_id } : null;

  const [requests, assignments, sessions, goals] = await Promise.all([
    alumniFilter
      ? tbl_alumni_mentorship.find({ institute_id: instituteId, ...alumniFilter }).sort({ createdAt: -1 }).lean()
      : [],
    mentorProfile?._id
      ? tbl_mentorship_assignment.find({ institute_id: instituteId, mentor_id: mentorProfile._id }).sort({ createdAt: -1 }).lean()
      : [],
    mentorProfile?._id
      ? tbl_mentorship_session.find({ institute_id: instituteId }).sort({ scheduled_at: 1 }).limit(50).lean()
      : [],
    mentorProfile?._id
      ? tbl_mentorship_goal.find({ institute_id: instituteId }).sort({ createdAt: -1 }).limit(50).lean()
      : [],
  ]);

  const assignmentIds = new Set(assignments.map((a) => String(a._id)));
  return {
    mentorProfile: mentorProfile || null,
    requests,
    assignments,
    sessions: sessions.filter((s) => assignmentIds.has(String(s.assignment_id))),
    goals: goals.filter((g) => assignmentIds.has(String(g.assignment_id))),
  };
}
