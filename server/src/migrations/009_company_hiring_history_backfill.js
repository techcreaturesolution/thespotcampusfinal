import {
  HIRING_HISTORY_METRICS_SOURCE,
  HIRING_HISTORY_OUTCOMES,
  HIRING_HISTORY_SOURCES,
  RECRUITER_STATUS,
  STATUS,
} from "../utils/constants.js";
import { computeJobFunnelMetrics } from "../modules/companyHiringHistory/companyHiringHistory.service.js";

export const id = "009_company_hiring_history_backfill";
export const name = "Idempotently backfill historical hiring snapshots from closed jobs and applications";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_jobposts" }).toArray();
  return { ok: true, jobsCollectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const jobsCol = db.collection("tbl_jobposts");
  const companiesCol = db.collection("tbl_companies");
  const appsCol = db.collection("tbl_applications");
  const roundsCol = db.collection("tbl_candidate_rounds");
  const interviewsCol = db.collection("tbl_interviews");
  const recruitersCol = db.collection("tbl_company_recruiters");
  const contactsCol = db.collection("tbl_company_contacts");
  const usersCol = db.collection("tbl_users");
  const historyCol = db.collection("tbl_company_hiring_history");

  const closedJobs = await jobsCol.find({ job_status: STATUS.DEACTIVE }).toArray();
  let wouldInsert = 0;
  let inserted = 0;
  let skippedExisting = 0;
  let skippedMissingCompany = 0;

  for (const job of closedJobs) {
    if (!job.job_company_id) {
      skippedMissingCompany += 1;
      continue;
    }

    const company = await companiesCol.findOne({ _id: job.job_company_id });
    if (!company || company.is_deleted) {
      skippedMissingCompany += 1;
      continue;
    }

    const instituteId = company.institute_id || job.job_college?.[0]?.job_college_id || null;
    const sourceEventKey = `job:${String(job._id)}`;

    const existing = await historyCol.findOne({
      company_id: company._id,
      institute_id: instituteId,
      source_event_key: sourceEventKey,
    });
    if (existing) {
      skippedExisting += 1;
      continue;
    }

    if (dryRun) {
      wouldInsert += 1;
      continue;
    }

    const [applications, candidateRounds, interviews] = await Promise.all([
      appsCol.find({ job_id: job._id }).toArray(),
      roundsCol.find({ job_id: job._id }).toArray(),
      interviewsCol.find({ job_id: job._id }).toArray(),
    ]);

    const derived = computeJobFunnelMetrics({ job, applications, candidateRounds, interviews });
    let recruiterDoc = null;
    if (job.created_by_user_id) {
      recruiterDoc = await recruitersCol.findOne({
        company_id: company._id,
        user_id: job.created_by_user_id,
        is_deleted: { $ne: true },
      });
    }
    if (!recruiterDoc) {
      recruiterDoc = await recruitersCol.findOne({
        company_id: company._id,
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: true,
        is_deleted: { $ne: true },
      });
    }

    let recruiterName = "";
    if (recruiterDoc?.user_id) {
      const userDoc = await usersCol.findOne({ _id: recruiterDoc.user_id });
      recruiterName = userDoc?.full_name || userDoc?.email || recruiterDoc.recruiter_role || "";
    }

    const contactDoc = await contactsCol.findOne({
      company_id: company._id,
      is_primary: true,
      is_deleted: { $ne: true },
    });

    const hiringDate = job.updatedAt ? new Date(job.updatedAt) : new Date(job.createdAt || Date.now());
    const outcome =
      derived.joined_count > 0 || derived.selected_count > 0
        ? derived.openings_count > 0 && derived.joined_count >= derived.openings_count
          ? HIRING_HISTORY_OUTCOMES.FULFILLED
          : HIRING_HISTORY_OUTCOMES.COMPLETED
        : HIRING_HISTORY_OUTCOMES.CANCELLED;

    await historyCol.insertOne({
      company_id: company._id,
      institute_id: instituteId,
      source_type: HIRING_HISTORY_SOURCES.JOB_POST,
      source_job_id: job._id,
      source_event_key: sourceEventKey,
      hiring_cycle: `${hiringDate.getUTCFullYear()} Campus Drive`,
      hiring_year: hiringDate.getUTCFullYear(),
      hiring_date: hiringDate,
      outcome,
      company_name_snapshot: company.company_name || company.display_name || "Company",
      company_type_snapshot: company.company_type || "",
      role_title_snapshot: job.job_title || job.job_position || "Role",
      job_type_snapshot: job.job_type || "",
      work_mode_snapshot: job.job_work_mode || "",
      location_snapshot: [job.job_location?.city, job.job_location?.state, job.job_location?.country]
        .filter(Boolean)
        .join(", "),
      historical_recruiter_id: recruiterDoc?._id || null,
      historical_recruiter_user_id: recruiterDoc?.user_id || job.created_by_user_id || null,
      historical_recruiter_name_snapshot: recruiterName,
      historical_recruiter_role_snapshot: recruiterDoc?.recruiter_role || "",
      historical_recruiter_is_primary: Boolean(recruiterDoc?.is_primary),
      historical_contact_id: contactDoc?._id || null,
      historical_contact_name_snapshot: contactDoc
        ? [contactDoc.first_name, contactDoc.last_name].filter(Boolean).join(" ").trim()
        : "",
      historical_contact_designation_snapshot: contactDoc?.designation || contactDoc?.job_title || "",
      ...derived,
      metrics_source: HIRING_HISTORY_METRICS_SOURCE.BACKFILL_MIGRATION,
      notes: "Backfilled idempotently from closed recruitment job record.",
      is_finalized: true,
      finalized_at: hiringDate,
      finalized_by_id: recruiterDoc?.user_id || company._id,
      finalized_by_role: "System",
      revision: 1,
      correction_history: [],
      is_archived: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    inserted += 1;
  }

  return dryRun
    ? { action: "WOULD_BACKFILL_HIRING_HISTORY", wouldInsert, skippedExisting, skippedMissingCompany }
    : { inserted, skippedExisting, skippedMissingCompany };
}

export async function down() {
  return {
    note: "Non-destructive rollback: finalized historical hiring snapshots are preserved.",
  };
}
