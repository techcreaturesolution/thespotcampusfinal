import {
  createCampaign,
  getCampaignAnalytics,
  inviteInstitutions,
  listCampaigns,
  respondToParticipation,
} from "./multiInstitution.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function createCampaignHandler(req, res) {
  try {
    const data = await createCampaign({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listCampaignsHandler(req, res) {
  try {
    const data = await listCampaigns({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function inviteInstitutionsHandler(req, res) {
  try {
    const data = await inviteInstitutions({
      user: req.user,
      campaignId: req.params.id,
      instituteIds: req.body?.institute_ids || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function approveParticipationHandler(req, res) {
  try {
    const data = await respondToParticipation({
      user: req.user,
      campaignId: req.params.id,
      targetStatus: "APPROVED",
      remarks: req.body?.remarks || "",
      config: req.body || {},
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function rejectParticipationHandler(req, res) {
  try {
    const data = await respondToParticipation({
      user: req.user,
      campaignId: req.params.id,
      targetStatus: "REJECTED",
      remarks: req.body?.remarks || "",
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function withdrawParticipationHandler(req, res) {
  try {
    const data = await respondToParticipation({
      user: req.user,
      campaignId: req.params.id,
      targetStatus: "WITHDRAWN",
      remarks: req.body?.remarks || "",
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getCampaignAnalyticsHandler(req, res) {
  try {
    const data = await getCampaignAnalytics({ user: req.user, campaignId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
