import {
  approvePolicy,
  createPolicy,
  deactivatePolicy,
  evaluateEligibility,
  getPolicyAuditLogs,
  getPolicyById,
  getPolicyVersions,
  listPolicies,
  publishPolicy,
  rejectPolicy,
  submitPolicy,
  updatePolicy,
} from "./placementPolicy.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function createPolicyHandler(req, res) {
  try {
    const data = await createPolicy({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listPoliciesHandler(req, res) {
  try {
    const data = await listPolicies({ user: req.user, query: req.query || {} });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getPolicyByIdHandler(req, res) {
  try {
    const data = await getPolicyById({ user: req.user, policyId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function updatePolicyHandler(req, res) {
  try {
    const data = await updatePolicy({ user: req.user, policyId: req.params.id, payload: req.body || {} });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function submitPolicyHandler(req, res) {
  try {
    const data = await submitPolicy({ user: req.user, policyId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function approvePolicyHandler(req, res) {
  try {
    const data = await approvePolicy({ user: req.user, policyId: req.params.id, remarks: req.body?.remarks });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function rejectPolicyHandler(req, res) {
  try {
    const data = await rejectPolicy({ user: req.user, policyId: req.params.id, reason: req.body?.reason });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function publishPolicyHandler(req, res) {
  try {
    const data = await publishPolicy({ user: req.user, policyId: req.params.id, changeSummary: req.body?.change_summary });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function deactivatePolicyHandler(req, res) {
  try {
    const data = await deactivatePolicy({ user: req.user, policyId: req.params.id, reason: req.body?.reason });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function evaluateEligibilityHandler(req, res) {
  try {
    const data = await evaluateEligibility({ user: req.user, payload: req.body || {} });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getPolicyVersionsHandler(req, res) {
  try {
    const data = await getPolicyVersions({ user: req.user, policyId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getPolicyAuditLogsHandler(req, res) {
  try {
    const data = await getPolicyAuditLogs({ user: req.user, policyId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
