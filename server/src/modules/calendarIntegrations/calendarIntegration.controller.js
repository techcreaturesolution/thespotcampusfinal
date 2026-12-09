import {
  buildOAuthConnectUrl,
  checkAvailability,
  disconnectAccount,
  listConflicts,
  listSupportedProviders,
  listSyncHistory,
  listUserConnections,
  resolveConflict,
  triggerSync,
  updatePreferences,
} from "./calendarIntegration.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export function getProvidersHandler(req, res) {
  return res.status(200).json({ success: true, data: listSupportedProviders() });
}

export function connectProviderHandler(req, res) {
  try {
    const data = buildOAuthConnectUrl({ provider: req.params.provider, user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listAccountsHandler(req, res) {
  try {
    const data = await listUserConnections({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function disconnectAccountHandler(req, res) {
  try {
    const data = await disconnectAccount({ user: req.user, connectionId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function updatePreferencesHandler(req, res) {
  try {
    const data = await updatePreferences({ user: req.user, connectionId: req.params.id, payload: req.body || {} });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function triggerSyncHandler(req, res) {
  try {
    const data = await triggerSync({ user: req.user, connectionId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listSyncHistoryHandler(req, res) {
  try {
    const data = await listSyncHistory({ user: req.user, connectionId: req.params.id });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listConflictsHandler(req, res) {
  try {
    const data = await listConflicts({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function resolveConflictHandler(req, res) {
  try {
    const data = await resolveConflict({
      user: req.user,
      conflictId: req.params.id,
      resolution: req.body?.resolution || "INTERNAL_WINS",
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function checkAvailabilityHandler(req, res) {
  try {
    const data = await checkAvailability({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
