import {
  getRecruiterAnalytics,
  getRecruiterDashboard,
  listRecruiterTeam,
  updateTeamMemberPermissions,
} from "./recruiterPortal.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function getDashboardHandler(req, res) {
  try {
    const data = await getRecruiterDashboard({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listTeamHandler(req, res) {
  try {
    const data = await listRecruiterTeam({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function updateTeamPermissionsHandler(req, res) {
  try {
    const data = await updateTeamMemberPermissions({
      user: req.user,
      memberId: req.params.id,
      teamRole: req.body?.team_role,
      permissions: req.body?.permissions,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function getAnalyticsHandler(req, res) {
  try {
    const data = await getRecruiterAnalytics({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
