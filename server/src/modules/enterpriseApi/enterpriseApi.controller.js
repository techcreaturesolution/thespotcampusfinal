import {
  createApiClient,
  generateClientCredential,
  getEnterpriseApiAnalytics,
  listApiClients,
  listApiProducts,
  listApiVersions,
  registerWebhook,
  revokeCredential,
  updateClientStatus,
} from "./enterpriseApi.service.js";

function handleError(res, err) {
  return res.status(err.statusCode || 500).json({ success: false, message: err.message || "Internal server error" });
}

export async function createClientHandler(req, res) {
  try {
    const data = await createApiClient({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function listClientsHandler(req, res) {
  try {
    const data = await listApiClients({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export function makeStatusHandler(status) {
  return async (req, res) => {
    try {
      const data = await updateClientStatus({ user: req.user, clientId: req.params.id, status });
      return res.status(200).json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  };
}

export async function generateCredentialHandler(req, res) {
  try {
    const data = await generateClientCredential({ user: req.user, clientId: req.params.id });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function revokeCredentialHandler(req, res) {
  try {
    const data = await revokeCredential({
      user: req.user,
      clientId: req.params.id,
      credentialId: req.params.credentialId,
    });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export async function registerWebhookHandler(req, res) {
  try {
    const data = await registerWebhook({ user: req.user, payload: req.body || {} });
    return res.status(201).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}

export function listProductsHandler(req, res) {
  return res.status(200).json({ success: true, data: listApiProducts() });
}

export function listVersionsHandler(req, res) {
  return res.status(200).json({ success: true, data: listApiVersions() });
}

export async function getAnalyticsHandler(req, res) {
  try {
    const data = await getEnterpriseApiAnalytics({ user: req.user });
    return res.status(200).json({ success: true, data });
  } catch (err) {
    return handleError(res, err);
  }
}
