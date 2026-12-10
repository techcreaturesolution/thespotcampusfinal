import {
  tbl_campaign_audit_log,
  tbl_campaign_institution_participation,
  tbl_multi_institution_campaign,
} from "./multiInstitution.model.js";

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function getRole(user) {
  return user?.canonicalRole || user?.role || "";
}

function isAdminRole(user) {
  return ["Admin", "Super Admin"].includes(getRole(user));
}

function isCompanyRole(user) {
  return ["Company", "Recruiter", "Recruiter / Company HR"].includes(getRole(user));
}

function isCollegeRole(user) {
  return ["College", "College Admin"].includes(getRole(user));
}

function getActorId(user) {
  return user?._id || user?.id || user?.userId;
}

export function resolveCompanyScope(user) {
  const companyId =
    user?.company_id ||
    user?.companyId ||
    user?.scope?.company_id ||
    (isCompanyRole(user) ? user?.userId || user?._id || user?.id : null) ||
    null;
  if (!companyId) {
    throw createHttpError(403, "Authenticated user is missing company context");
  }
  return String(companyId);
}

export function resolveInstituteScope(user) {
  const inst =
    user?.institute_id ||
    user?.college_id ||
    user?.instituteId ||
    user?.tpo_college_id ||
    user?.scope?.college_id ||
    user?.scope?.institute_id ||
    (isCollegeRole(user) ? user?.userId || user?._id || user?.id : null) ||
    null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return String(inst);
}

async function logCampaignAudit({ campaignId, instituteId = null, actorId, action, details = {} }) {
  await tbl_campaign_audit_log.create({
    campaign_id: campaignId,
    institute_id: instituteId,
    actor_id: actorId,
    action,
    details,
  });
}

export async function createCampaign({ user, payload }) {
  const companyId = resolveCompanyScope(user);
  const campaign = await tbl_multi_institution_campaign.create({
    company_id: companyId,
    title: payload.title,
    description: payload.description || "",
    recruitment_category: payload.recruitment_category || "FULL_TIME",
    academic_year: payload.academic_year || "2026-27",
    job_ids: Array.isArray(payload.job_ids) ? payload.job_ids : [],
    application_open_at: payload.application_open_at || null,
    application_close_at: payload.application_close_at || null,
    status: "DRAFT",
    created_by: getActorId(user),
  });

  await logCampaignAudit({
    campaignId: campaign._id,
    actorId: getActorId(user),
    action: "CAMPAIGN_CREATED",
    details: { title: campaign.title },
  });
  return campaign;
}

export async function listCampaigns({ user }) {
  if (isAdminRole(user)) {
    return tbl_multi_institution_campaign.find({}).sort({ updatedAt: -1 }).lean();
  }
  if (user?.company_id || user?.companyId || user?.scope?.company_id || isCompanyRole(user)) {
    const companyId = resolveCompanyScope(user);
    return tbl_multi_institution_campaign.find({ company_id: companyId }).sort({ updatedAt: -1 }).lean();
  }
  const instituteId = resolveInstituteScope(user);
  const participations = await tbl_campaign_institution_participation
    .find({ institute_id: instituteId })
    .select("campaign_id")
    .lean();
  const ids = participations.map((p) => p.campaign_id);
  return tbl_multi_institution_campaign.find({ _id: { $in: ids } }).sort({ updatedAt: -1 }).lean();
}

export async function inviteInstitutions({ user, campaignId, instituteIds = [] }) {
  const companyId = resolveCompanyScope(user);
  const campaign = await tbl_multi_institution_campaign.findOne({ _id: campaignId, company_id: companyId });
  if (!campaign) throw createHttpError(404, "Campaign not found for your company");

  const results = [];
  for (const instId of instituteIds) {
    const existing = await tbl_campaign_institution_participation.findOne({
      campaign_id: campaign._id,
      institute_id: instId,
    });
    if (!existing) {
      const created = await tbl_campaign_institution_participation.create({
        campaign_id: campaign._id,
        institute_id: instId,
        status: "INVITED",
      });
      results.push(created);
      await logCampaignAudit({
        campaignId: campaign._id,
        instituteId: instId,
        actorId: getActorId(user),
        action: "INSTITUTION_INVITED",
      });
    }
  }
  return results;
}

export async function respondToParticipation({ user, campaignId, targetStatus, remarks = "", config = {} }) {
  const instituteId = resolveInstituteScope(user);
  const participation = await tbl_campaign_institution_participation.findOne({
    campaign_id: campaignId,
    institute_id: instituteId,
  });
  if (!participation) {
    throw createHttpError(404, "Institution participation invitation not found");
  }
  participation.status = targetStatus;
  participation.remarks = remarks;
  participation.reviewed_by = getActorId(user);
  participation.reviewed_at = new Date();
  if (Array.isArray(config.eligible_programs)) participation.eligible_programs = config.eligible_programs;
  if (Array.isArray(config.eligible_branches)) participation.eligible_branches = config.eligible_branches;
  if (Array.isArray(config.eligible_batches)) participation.eligible_batches = config.eligible_batches;
  if (config.drive_schedule) participation.drive_schedule = config.drive_schedule;
  await participation.save();

  await logCampaignAudit({
    campaignId,
    instituteId,
    actorId: user._id || user.id,
    action: `INSTITUTION_${targetStatus}`,
    details: { remarks },
  });
  return participation;
}

export async function getCampaignAnalytics({ user, campaignId }) {
  const companyId = resolveCompanyScope(user);
  const campaign = await tbl_multi_institution_campaign.findOne({ _id: campaignId, company_id: companyId }).lean();
  if (!campaign) throw createHttpError(404, "Campaign not found for your company");

  const participations = await tbl_campaign_institution_participation.find({ campaign_id: campaignId }).lean();
  const approvedCount = participations.filter((p) => ["APPROVED", "ACTIVE", "COMPLETED"].includes(p.status)).length;
  const pendingCount = participations.filter((p) => ["INVITED", "PENDING_REVIEW"].includes(p.status)).length;

  return {
    campaign_id: campaignId,
    total_institutions: participations.length,
    approved_institutions: approvedCount,
    pending_institutions: pendingCount,
  };
}
