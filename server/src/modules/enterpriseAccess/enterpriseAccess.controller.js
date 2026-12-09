import {
  createAccessPolicy,
  createAccessReview,
  createDelegation,
  getAccessPolicies,
  listAccessReviews,
  listDelegations,
  listEamAuditLogs,
  listRolePermissions,
  revokeDelegation,
  upsertRolePermissions,
} from "./enterpriseAccess.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function listRolesHandler(req, res) {
  try {
    const data = await listRolePermissions({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function upsertRolePermissionsHandler(req, res) {
  try {
    const data = await upsertRolePermissions({
      user: req.user,
      roleName: req.params.role,
      permissions: req.body?.permissions || [],
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getPoliciesHandler(req, res) {
  try {
    const data = await getAccessPolicies({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function createPolicyHandler(req, res) {
  try {
    const data = await createAccessPolicy({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listDelegationsHandler(req, res) {
  try {
    const data = await listDelegations({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function createDelegationHandler(req, res) {
  try {
    const data = await createDelegation({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function revokeDelegationHandler(req, res) {
  try {
    const data = await revokeDelegation({ user: req.user, delegationId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listReviewsHandler(req, res) {
  try {
    const data = await listAccessReviews({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function createReviewHandler(req, res) {
  try {
    const data = await createAccessReview({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listAuditHandler(req, res) {
  try {
    const data = await listEamAuditLogs({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
