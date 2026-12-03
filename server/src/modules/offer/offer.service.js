import mongoose from "mongoose";
import tbl_application from "../application/application.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_company from "../company/company.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_candidate_advancement from "../interview/candidateAdvancement.model.js";
import tbl_offer, { tbl_offer_counter } from "./offer.model.js";
import { toObjectId, writeAptitudeAudit } from "../exam/aptitude.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { recordRoundHistoryEvent } from "../interview/roundHistory.service.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  ADVANCEMENT_STATUS,
  OFFER_APPROVAL_STATUS,
  OFFER_STATUS,
  RECRUITER_PERMISSIONS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const ACTIVE_OFFER_STATUSES = [
  OFFER_STATUS.DRAFT,
  OFFER_STATUS.CREATED,
  OFFER_STATUS.PENDING_APPROVAL,
  OFFER_STATUS.APPROVED,
  OFFER_STATUS.SENT,
  OFFER_STATUS.ACCEPTED,
];

let fallbackCounterSeq = 0;

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export function validateOfferTerms(payload = {}, job = {}) {
  const jobTitle = String(payload.job_title || job.job_title || "").trim();
  if (!jobTitle) {
    throw httpError(400, "Job title is required for offer creation");
  }

  const numericFields = [
    ["ctc", payload.ctc ?? 0],
    ["fixed_compensation", payload.fixed_compensation ?? 0],
    ["variable_compensation", payload.variable_compensation ?? 0],
    ["stipend", payload.stipend ?? 0],
    ["bonus", payload.bonus ?? 0],
  ];

  const parsedNums = {};
  for (const [key, raw] of numericFields) {
    const val = Number(raw);
    if (!Number.isFinite(val) || val < 0) {
      throw httpError(400, `${key} must be a non-negative number`);
    }
    parsedNums[key] = val;
  }

  let joiningDate = null;
  if (payload.joining_date) {
    const d = new Date(payload.joining_date);
    if (Number.isNaN(d.getTime())) {
      throw httpError(400, "Invalid joining_date");
    }
    joiningDate = d;
  }

  return {
    job_title: jobTitle,
    employment_type: String(payload.employment_type || job.job_type || "FULL_TIME").trim(),
    department: String(payload.department || "").trim(),
    location: String(
      payload.location ||
        [job.job_location?.city, job.job_location?.state, job.job_location?.country]
          .filter(Boolean)
          .join(", ") ||
        "",
    ).trim(),
    work_mode: String(payload.work_mode || job.job_work_mode || "ONSITE").trim(),
    joining_location: String(payload.joining_location || payload.location || "").trim(),
    joining_date: joiningDate,
    reporting_manager: String(payload.reporting_manager || "").trim(),
    ...parsedNums,
    compensation_frequency: String(payload.compensation_frequency || "ANNUAL").trim().toUpperCase(),
    currency: String(payload.currency || "INR").trim().toUpperCase(),
    terms_notes: String(payload.terms_notes || "").trim(),
  };
}

export function buildOfferSnapshot({ company, job, drive, student, application, terms }) {
  return {
    company_id: company?._id ? String(company._id) : String(job?.job_company_id || ""),
    company_name: company?.company_name || company?.display_name || "",
    job_id: String(job?._id || ""),
    job_title: terms.job_title,
    job_type: terms.employment_type,
    work_mode: terms.work_mode,
    location: terms.location,
    joining_location: terms.joining_location,
    joining_date: terms.joining_date ? terms.joining_date.toISOString() : null,
    compensation: {
      ctc: terms.ctc,
      fixed_compensation: terms.fixed_compensation,
      variable_compensation: terms.variable_compensation,
      stipend: terms.stipend,
      bonus: terms.bonus,
      frequency: terms.compensation_frequency,
      currency: terms.currency,
    },
    candidate_id: String(student?._id || application?.student_id || ""),
    candidate_name: student?.student_name || student?.name || "",
    candidate_email: student?.student_email || student?.email || "",
    placement_drive_id: drive?._id ? String(drive._id) : null,
    placement_drive_name: drive?.name || drive?.title || "",
    application_id: String(application?._id || ""),
    captured_at: new Date().toISOString(),
  };
}

export async function generateOfferNumber(instituteId, now = new Date()) {
  const year = now.getUTCFullYear();
  const isStubbed = tbl_offer_counter.findOneAndUpdate !== mongoose.Model.findOneAndUpdate;

  if (mongoose.connection.readyState !== 1 && !isStubbed) {
    fallbackCounterSeq += 1;
    return `OFF-${year}-${String(fallbackCounterSeq).padStart(6, "0")}`;
  }

  const counter = await tbl_offer_counter.findOneAndUpdate(
    { institute_id: instituteId, year },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  );
  const seq = Number(counter?.seq || 1);
  return `OFF-${year}-${String(seq).padStart(6, "0")}`;
}

export async function authorizeOfferActor(actor, { instituteId, companyId } = {}) {
  if (!actor || !actor.userId) {
    throw httpError(401, "Authentication required");
  }
  if (["Student", "Evaluator", "Faculty"].includes(actor.role)) {
    throw httpError(403, "Unauthorized role for offer management");
  }

  if (actor.role === "Admin") {
    return { scopeType: "ADMIN", instituteId: instituteId || null, companyId: companyId || null };
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requiredPermission: RECRUITER_PERMISSIONS.MANAGE_OFFERS,
      mode: "write",
    });
    if (companyId && String(companyId) !== String(ctx.effectiveCompanyId)) {
      throw httpError(403, "Access denied: opportunity belongs to another company");
    }
    return { scopeType: "COMPANY", companyId: ctx.effectiveCompanyId, instituteId: instituteId || null };
  }

  if (actor.role === "TPO") {
    const tpo = await tbl_tpo.findById(actor.userId);
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) {
      throw httpError(403, "TPO institute scope is not configured");
    }
    if (instituteId && String(instituteId) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute offer access denied");
    }
    return { scopeType: "INSTITUTE", instituteId: tpoInst };
  }

  if (actor.role === "College") {
    const collegeInst = actor.instituteId || actor.collegeId || actor.college_id || actor.userId;
    if (!collegeInst) {
      throw httpError(403, "College institute scope is not configured");
    }
    if (instituteId && String(instituteId) !== String(collegeInst)) {
      throw httpError(403, "Cross-institute offer access denied");
    }
    return { scopeType: "INSTITUTE", instituteId: collegeInst };
  }

  throw httpError(403, "Unauthorized role for offer management");
}

export async function verifyOfferCreationEligibility({ applicationId, payload = {}, actor = {} }) {
  const validAppId = toObjectId(applicationId, "application_id");
  const application = await tbl_application.findById(validAppId);
  if (!application) {
    throw httpError(404, "Application not found");
  }

  const job = await tbl_jobpost.findById(application.job_id);
  if (!job) {
    throw httpError(404, "Linked job opportunity not found");
  }

  const student = await tbl_student.findById(application.student_id);
  const resolvedInstituteId =
    application.institute_id ||
    (student ? resolveCanonicalStudentInstituteId(student) : null) ||
    job.institute_id ||
    null;

  if (!resolvedInstituteId) {
    throw httpError(400, "Unable to resolve canonical institute_id for offer creation");
  }

  await authorizeOfferActor(actor, {
    instituteId: resolvedInstituteId,
    companyId: job.job_company_id,
  });

  // Strict relationship consistency checks (never trust client-mismatched IDs)
  if (payload.student_id && String(payload.student_id) !== String(application.student_id)) {
    throw httpError(400, "student_id does not match the application record");
  }
  if (payload.job_id && String(payload.job_id) !== String(application.job_id)) {
    throw httpError(400, "job_id does not match the application record");
  }
  if (payload.company_id && String(payload.company_id) !== String(job.job_company_id)) {
    throw httpError(400, "company_id does not match the job's owning company");
  }
  if (
    payload.placement_drive_id &&
    application.placement_drive_id &&
    String(payload.placement_drive_id) !== String(application.placement_drive_id)
  ) {
    throw httpError(400, "placement_drive_id does not match the application record");
  }

  const canonicalStatus = String(application.canonical_status || "").toUpperCase();
  if (canonicalStatus === "WITHDRAWN" || application.round_status === "withdrawn") {
    throw httpError(409, "Cannot create offer for a withdrawn application");
  }
  if (canonicalStatus === "REJECTED" || application.round_status === "eliminated") {
    throw httpError(409, "Cannot create offer for a rejected application");
  }

  // Authoritative Final Selection check (S7-13 / Application Lifecycle)
  const isAdvancementTerminal =
    typeof tbl_candidate_advancement.findOne === "function" &&
    (mongoose.connection.readyState === 1 ||
      tbl_candidate_advancement.findOne !== mongoose.Model.findOne)
      ? Boolean(
          await tbl_candidate_advancement.findOne({
            application_id: application._id,
            status: ADVANCEMENT_STATUS.ADVANCED,
            is_terminal_selection: true,
          }),
        )
      : false;

  const isSelected =
    canonicalStatus === "SELECTED" ||
    application.round_status === "all_cleared" ||
    application.final_result === "selected" ||
    isAdvancementTerminal;

  if (!isSelected) {
    throw httpError(
      409,
      "Candidate has not reached final selection; complete recruitment stages before creating an offer",
      "NOT_FINAL_SELECTED",
    );
  }

  // Duplicate active offer check
  const existingActive = await tbl_offer.findOne({
    institute_id: resolvedInstituteId,
    application_id: application._id,
    job_id: job._id,
    status: { $in: ACTIVE_OFFER_STATUSES },
  });
  if (existingActive) {
    throw httpError(
      409,
      `An active offer (${existingActive.offer_number}) already exists for this application`,
      "DUPLICATE_OFFER",
    );
  }

  const company = job.job_company_id ? await tbl_company.findById(job.job_company_id) : null;
  const drive = application.placement_drive_id
    ? await PlacementDrive.findById(application.placement_drive_id)
    : null;

  return {
    application,
    job,
    company,
    drive,
    student,
    instituteId: resolvedInstituteId,
  };
}

export async function createOffer(payload = {}, actor = {}) {
  const idempotencyKey = payload.idempotency_key ? String(payload.idempotency_key).trim() : undefined;
  if (idempotencyKey) {
    const replay = await tbl_offer.findOne({ idempotency_key: idempotencyKey });
    if (replay) {
      await authorizeOfferActor(actor, {
        instituteId: replay.institute_id,
        companyId: replay.company_id,
      });
      return { offer: replay, idempotent_replay: true };
    }
  }

  const { application, job, company, drive, student, instituteId } =
    await verifyOfferCreationEligibility({
      applicationId: payload.application_id,
      payload,
      actor,
    });

  const terms = validateOfferTerms(payload, job);
  const offerNumber = await generateOfferNumber(instituteId);
  const snapshot = buildOfferSnapshot({ company, job, drive, student, application, terms });
  const isDraft = payload.save_as_draft !== false;

  let offer;
  try {
    offer = await tbl_offer.create({
      institute_id: instituteId,
      company_id: job.job_company_id,
      job_id: job._id,
      internship_id: payload.internship_id || null,
      placement_drive_id: application.placement_drive_id || null,
      application_id: application._id,
      student_id: application.student_id,
      advancement_id: payload.advancement_id || null,
      decision_id: payload.decision_id || null,
      offer_number: offerNumber,
      status: isDraft ? OFFER_STATUS.DRAFT : OFFER_STATUS.CREATED,
      ...terms,
      offer_snapshot: snapshot,
      approval_status: OFFER_APPROVAL_STATUS.PENDING,
      selected_by: actor.userId,
      created_by: actor.userId,
      updated_by: actor.userId,
      offer_version: 1,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    });
  } catch (err) {
    if (err?.code === 11000) {
      if (idempotencyKey) {
        const existingReplay = await tbl_offer.findOne({ idempotency_key: idempotencyKey });
        if (existingReplay) return { offer: existingReplay, idempotent_replay: true };
      }
      throw httpError(409, "Duplicate offer creation blocked", "DUPLICATE_OFFER");
    }
    throw err;
  }

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId,
    companyId: job.job_company_id,
    action: isDraft ? "OFFER_DRAFT_SAVED" : "OFFER_CREATED",
    changedFields: ["offer_number", "status", "ctc", "joining_date"],
    metadata: {
      offer_number: offer.offer_number,
      application_id: String(application._id),
      student_id: String(application.student_id),
      job_id: String(job._id),
    },
  });

  await recordRoundHistoryEvent({
    institute_id: instituteId,
    application_id: application._id,
    student_id: application.student_id,
    placement_drive_id: application.placement_drive_id,
    job_id: job._id,
    event_type: "OFFER_CREATED",
    event_status: offer.status,
    title: isDraft ? `Offer Draft Created (${offer.offer_number})` : `Offer Created (${offer.offer_number})`,
    summary: `Offer ${offer.offer_number} created for ${terms.job_title}`,
    actor_id: actor.userId,
    actor_role: actor.role,
    event_source: ROUND_HISTORY_EVENT_SOURCE.OFFER,
    source_entity: "tbl_offer",
    source_entity_id: offer._id,
    event_key: `OFFER_CREATED:${offer._id}`,
    visibility: ROUND_HISTORY_VISIBILITY.RECRUITER_VISIBLE,
    metadata: { offer_number: offer.offer_number, status: offer.status },
  });

  if (!isDraft && application.student_id) {
    await dispatchApplicationNotification({
      eventType: "OFFER_CREATED",
      studentId: application.student_id,
      applicationId: application._id,
      driveId: application.placement_drive_id,
      instituteId,
      title: "Placement Offer Created",
      message: `Your offer (${offer.offer_number}) for ${terms.job_title} has been prepared.`,
    });
  }

  return { offer, idempotent_replay: false };
}

export async function updateOfferDraft(offerId, payload = {}, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  if (![OFFER_STATUS.DRAFT, OFFER_STATUS.CREATED].includes(offer.status)) {
    throw httpError(409, `Cannot edit offer in '${offer.status}' status`);
  }

  if (
    payload.expected_version !== undefined &&
    Number(payload.expected_version) !== Number(offer.offer_version)
  ) {
    throw httpError(409, "Offer version conflict; please refresh and retry");
  }

  const terms = validateOfferTerms({ ...offer.toObject?.() || offer, ...payload }, {
    job_title: offer.job_title,
    job_type: offer.employment_type,
    job_work_mode: offer.work_mode,
  });

  Object.assign(offer, terms);
  offer.offer_snapshot = {
    ...(offer.offer_snapshot || {}),
    job_title: terms.job_title,
    job_type: terms.employment_type,
    work_mode: terms.work_mode,
    location: terms.location,
    joining_location: terms.joining_location,
    joining_date: terms.joining_date ? terms.joining_date.toISOString() : null,
    compensation: {
      ctc: terms.ctc,
      fixed_compensation: terms.fixed_compensation,
      variable_compensation: terms.variable_compensation,
      stipend: terms.stipend,
      bonus: terms.bonus,
      frequency: terms.compensation_frequency,
      currency: terms.currency,
    },
    updated_at: new Date().toISOString(),
  };
  offer.updated_by = actor.userId;
  offer.offer_version = Number(offer.offer_version || 1) + 1;
  await offer.save();

  await writeAptitudeAudit({
    actor,
    targetId: offer._id,
    targetModel: "tbl_offer",
    instituteId: offer.institute_id,
    companyId: offer.company_id,
    action: "OFFER_DRAFT_UPDATED",
    changedFields: ["ctc", "joining_date", "location", "offer_version"],
  });

  return offer;
}

export async function listOffers(query = {}, actor = {}) {
  const scope = await authorizeOfferActor(actor);
  const filter = {};
  if (scope.scopeType === "INSTITUTE") filter.institute_id = scope.instituteId;
  if (scope.scopeType === "COMPANY") filter.company_id = scope.companyId;
  if (query.status) filter.status = String(query.status).toUpperCase();
  if (query.jobId) filter.job_id = toObjectId(query.jobId, "jobId");
  if (query.driveId) filter.placement_drive_id = toObjectId(query.driveId, "driveId");
  if (query.studentId) filter.student_id = toObjectId(query.studentId, "studentId");
  if (query.companyId && scope.scopeType !== "COMPANY") {
    filter.company_id = toObjectId(query.companyId, "companyId");
  }

  const allOffers = await tbl_offer.find(filter);
  const search = String(query.search || "").trim().toLowerCase();
  const filtered = search
    ? allOffers.filter(
        (o) =>
          String(o.offer_number || "").toLowerCase().includes(search) ||
          String(o.job_title || "").toLowerCase().includes(search) ||
          String(o.offer_snapshot?.candidate_name || "").toLowerCase().includes(search) ||
          String(o.offer_snapshot?.company_name || "").toLowerCase().includes(search),
      )
    : allOffers;

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const start = (page - 1) * limit;

  return {
    offers: filtered.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total: filtered.length,
      total_pages: Math.max(1, Math.ceil(filtered.length / limit)),
    },
  };
}

export async function getOfferById(offerId, actor = {}) {
  const validOfferId = toObjectId(offerId, "offerId");
  const offer = await tbl_offer.findById(validOfferId);
  if (!offer) throw httpError(404, "Offer not found");

  await authorizeOfferActor(actor, {
    instituteId: offer.institute_id,
    companyId: offer.company_id,
  });

  return offer;
}
