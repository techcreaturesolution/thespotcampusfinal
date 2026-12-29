import mongoose from "mongoose";
import tbl_career_calendar_event, {
  CALENDAR_CATEGORIES,
} from "./careerCalendar.model.js";
import tbl_job from "../job/job.model.js";
import tbl_placement_drive from "../placementDrive/placementDrive.model.js";
import { tbl_assignment } from "../assignment/assignment.model.js";
import { tbl_practice_schedule } from "../scheduledPractice/scheduledPractice.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_career_event from "../careerEvent/careerEvent.model.js";
import tbl_training_program from "../training/training.model.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import { normalizeRole } from "../../rbac/roleRegistry.js";

function toObjId(val) {
  return val && mongoose.Types.ObjectId.isValid(val)
    ? new mongoose.Types.ObjectId(val)
    : null;
}

function inDateRange(dateVal, startDate, endDate) {
  if (!dateVal) return false;
  const t = new Date(dateVal).getTime();
  if (Number.isNaN(t)) return false;
  if (startDate && t < startDate.getTime()) return false;
  if (endDate && t > endDate.getTime()) return false;
  return true;
}

export async function listUnifiedCalendarEvents(actor = {}, query = {}) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }

  const canonicalRole = normalizeRole(actor.canonicalRole || actor.role) || actor.role;
  const instObjId = toObjId(actor.instituteId);
  const userObjId = toObjId(actor.userId);

  const startDate = query.start ? new Date(query.start) : null;
  const endDate = query.end ? new Date(query.end) : null;
  const categoryFilter = query.category
    ? String(query.category).trim().toUpperCase()
    : null;
  const statusFilter = query.status
    ? String(query.status).trim().toUpperCase()
    : null;

  const instFilter = instObjId ? { institute_id: instObjId } : {};

  const [
    customEventsRes,
    jobsRes,
    drivesRes,
    assignmentsRes,
    schedulesRes,
    interviewsRes,
    careerEventsRes,
    trainingsRes,
  ] = await Promise.allSettled([
    tbl_career_calendar_event
      .find({
        is_deleted: { $ne: true },
        ...(instObjId
          ? { $or: [{ institute_id: instObjId }, { created_by: userObjId }] }
          : { created_by: userObjId }),
      })
      .sort({ start_at: 1 })
      .limit(100)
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
        application_deadline: { $ne: null },
      })
      .select("job_title job_position application_deadline location job_company_id")
      .populate("job_company_id", "company_name")
      .limit(50)
      .lean(),
    tbl_placement_drive
      .find({
        ...instFilter,
        is_deleted: { $ne: true },
      })
      .select("drive_title title drive_type start_date registration_end venue status")
      .limit(50)
      .lean(),
    tbl_assignment
      .find({
        ...instFilter,
        status: { $in: ["PUBLISHED", "SCHEDULED", "ACTIVE"] },
        due_at: { $ne: null },
      })
      .select("title assignment_type due_at status")
      .limit(50)
      .lean(),
    tbl_practice_schedule
      .find({
        ...instFilter,
        is_deleted: { $ne: true },
        status: { $in: ["SCHEDULED", "ACTIVE", "PUBLISHED"] },
      })
      .select("title scheduled_start scheduled_end status")
      .limit(50)
      .lean(),
    tbl_interview
      .find({
        ...(canonicalRole === "Student" && userObjId
          ? { student_id: userObjId }
          : instFilter),
        is_deleted: { $ne: true },
      })
      .select("title interview_type round_type scheduled_at end_at mode venue meeting_url status")
      .limit(50)
      .lean(),
    tbl_career_event
      .find({
        ...instFilter,
        is_deleted: { $ne: true },
      })
      .select("title category event_date start_time end_time venue online_meeting_url status")
      .limit(50)
      .lean(),
    tbl_training_program
      .find({
        ...instFilter,
        is_deleted: { $ne: true },
      })
      .select("title start_date end_date mode status")
      .limit(30)
      .lean(),
  ]);

  const items = [];

  if (customEventsRes.status === "fulfilled") {
    for (const ev of customEventsRes.value || []) {
      items.push({
        id: String(ev._id),
        source: "custom",
        editable: true,
        title: ev.title,
        category: ev.category || "REMINDER",
        start_at: ev.start_at,
        end_at: ev.end_at || ev.start_at,
        venue: ev.venue || "",
        meeting_url: ev.meeting_url || "",
        description: ev.description || "",
        reminder_minutes: ev.reminder_minutes ?? 30,
        status: ev.status || "SCHEDULED",
      });
    }
  }

  if (jobsRes.status === "fulfilled") {
    for (const job of jobsRes.value || []) {
      if (!job.application_deadline) continue;
      items.push({
        id: `job-${job._id}`,
        source: "job",
        editable: false,
        title: `Deadline: ${job.job_title || job.job_position || "Job"}`,
        category: "DEADLINE",
        start_at: job.application_deadline,
        end_at: job.application_deadline,
        venue: job.location || "",
        meeting_url: "",
        description: job.job_company_id?.company_name
          ? `Application deadline for ${job.job_company_id.company_name}`
          : "Job application deadline",
        status: "SCHEDULED",
      });
    }
  }

  if (drivesRes.status === "fulfilled") {
    for (const d of drivesRes.value || []) {
      const startVal = d.start_date || d.registration_end;
      if (!startVal) continue;
      items.push({
        id: `drive-${d._id}`,
        source: "drive",
        editable: false,
        title: d.drive_title || d.title || "Placement Drive",
        category: "DRIVE",
        start_at: startVal,
        end_at: d.registration_end || startVal,
        venue: d.venue || "",
        meeting_url: "",
        description: `Placement Drive (${d.drive_type || "On-Campus"})`,
        status: d.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      });
    }
  }

  if (assignmentsRes.status === "fulfilled") {
    for (const a of assignmentsRes.value || []) {
      if (!a.due_at) continue;
      items.push({
        id: `assignment-${a._id}`,
        source: "assignment",
        editable: false,
        title: `Test/Assignment: ${a.title}`,
        category: String(a.assignment_type || "").toUpperCase().includes("CODING")
          ? "CODING"
          : "TEST",
        start_at: a.due_at,
        end_at: a.due_at,
        venue: "Online",
        meeting_url: "",
        description: `${a.assignment_type || "Assessment"} due`,
        status: "SCHEDULED",
      });
    }
  }

  if (schedulesRes.status === "fulfilled") {
    for (const s of schedulesRes.value || []) {
      if (!s.scheduled_start) continue;
      items.push({
        id: `practice-${s._id}`,
        source: "scheduled_practice",
        editable: false,
        title: `Practice Test: ${s.title}`,
        category: "TEST",
        start_at: s.scheduled_start,
        end_at: s.scheduled_end || s.scheduled_start,
        venue: "Online",
        meeting_url: "",
        description: "Scheduled Practice Assessment",
        status: s.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      });
    }
  }

  if (interviewsRes.status === "fulfilled") {
    for (const iv of interviewsRes.value || []) {
      if (!iv.scheduled_at) continue;
      items.push({
        id: `interview-${iv._id}`,
        source: "interview",
        editable: false,
        title: iv.title || `${iv.round_type || iv.interview_type || "Interview"}`,
        category: "INTERVIEW",
        start_at: iv.scheduled_at,
        end_at: iv.end_at || iv.scheduled_at,
        venue: iv.venue || iv.mode || "",
        meeting_url: iv.meeting_url || "",
        description: `Interview (${iv.mode || "Online"})`,
        status: iv.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      });
    }
  }

  if (careerEventsRes.status === "fulfilled") {
    for (const ce of careerEventsRes.value || []) {
      if (!ce.event_date) continue;
      items.push({
        id: `event-${ce._id}`,
        source: "career_event",
        editable: false,
        title: ce.title,
        category: "EVENT",
        start_at: ce.event_date,
        end_at: ce.event_date,
        venue: ce.venue || "",
        meeting_url: ce.online_meeting_url || "",
        description: `Career Event (${ce.category || "Event"})`,
        status: ce.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      });
    }
  }

  if (trainingsRes.status === "fulfilled") {
    for (const tr of trainingsRes.value || []) {
      if (!tr.start_date) continue;
      items.push({
        id: `training-${tr._id}`,
        source: "training",
        editable: false,
        title: `Training: ${tr.title}`,
        category: "TRAINING",
        start_at: tr.start_date,
        end_at: tr.end_date || tr.start_date,
        venue: tr.mode || "Campus",
        meeting_url: "",
        description: "Training Program",
        status: "SCHEDULED",
      });
    }
  }

  return items
    .filter((item) => {
      if (categoryFilter && categoryFilter !== "ALL" && item.category !== categoryFilter) {
        return false;
      }
      if (statusFilter && statusFilter !== "ALL" && item.status !== statusFilter) {
        return false;
      }
      if (startDate || endDate) {
        return inDateRange(item.start_at, startDate, endDate);
      }
      return true;
    })
    .sort((a, b) => new Date(a.start_at) - new Date(b.start_at));
}

export async function createCalendarEvent(payload = {}, actor = {}) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const title = String(payload.title || "").trim();
  if (!title) {
    throw new BadRequestError("title is required");
  }
  const startAt = payload.start_at ? new Date(payload.start_at) : null;
  if (!startAt || Number.isNaN(startAt.getTime())) {
    throw new BadRequestError("Valid start_at date is required");
  }
  const endAt = payload.end_at ? new Date(payload.end_at) : startAt;
  const category = CALENDAR_CATEGORIES.includes(String(payload.category || "").toUpperCase())
    ? String(payload.category).toUpperCase()
    : "REMINDER";

  const created = await tbl_career_calendar_event.create({
    institute_id: toObjId(actor.instituteId),
    created_by: toObjId(actor.userId) || actor.userId,
    created_by_role: actor.canonicalRole || actor.role || "",
    title,
    category,
    description: String(payload.description || "").trim().slice(0, 1000),
    start_at: startAt,
    end_at: Number.isNaN(endAt.getTime()) ? startAt : endAt,
    venue: String(payload.venue || "").trim().slice(0, 250),
    meeting_url: String(payload.meeting_url || "").trim().slice(0, 500),
    reminder_minutes:
      payload.reminder_minutes !== undefined ? Number(payload.reminder_minutes) : 30,
    status: "SCHEDULED",
  });

  return created;
}

export async function rescheduleCalendarEvent(eventId, payload = {}, actor = {}) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) {
    throw new BadRequestError("Invalid calendar event ID");
  }
  const ev = await tbl_career_calendar_event.findById(eventId);
  if (!ev || ev.is_deleted) {
    throw new NotFoundError("Calendar event not found");
  }
  if (
    actor.canonicalRole !== "Super Admin" &&
    String(ev.created_by) !== String(actor.userId) &&
    (!actor.instituteId || String(ev.institute_id) !== String(actor.instituteId))
  ) {
    throw new UnauthorizedError("Unauthorized to reschedule this event");
  }

  const startAt = payload.start_at ? new Date(payload.start_at) : null;
  if (!startAt || Number.isNaN(startAt.getTime())) {
    throw new BadRequestError("Valid start_at date is required");
  }
  const endAt = payload.end_at ? new Date(payload.end_at) : startAt;

  ev.start_at = startAt;
  ev.end_at = Number.isNaN(endAt.getTime()) ? startAt : endAt;
  ev.status = "RESCHEDULED";
  if (payload.reason) {
    ev.status_reason = String(payload.reason).trim().slice(0, 300);
  }
  await ev.save();
  return ev;
}

export async function cancelCalendarEvent(eventId, payload = {}, actor = {}) {
  if (!mongoose.Types.ObjectId.isValid(eventId)) {
    throw new BadRequestError("Invalid calendar event ID");
  }
  const ev = await tbl_career_calendar_event.findById(eventId);
  if (!ev || ev.is_deleted) {
    throw new NotFoundError("Calendar event not found");
  }
  if (
    actor.canonicalRole !== "Super Admin" &&
    String(ev.created_by) !== String(actor.userId) &&
    (!actor.instituteId || String(ev.institute_id) !== String(actor.instituteId))
  ) {
    throw new UnauthorizedError("Unauthorized to cancel this event");
  }

  ev.status = "CANCELLED";
  if (payload.reason) {
    ev.status_reason = String(payload.reason).trim().slice(0, 300);
  }
  await ev.save();
  return ev;
}
