import crypto from "node:crypto";
import {
  tbl_enterprise_api_audit_log,
  tbl_enterprise_api_client,
  tbl_enterprise_api_credential,
  tbl_enterprise_webhook,
} from "./enterpriseApi.model.js";

const API_PRODUCTS = [
  { id: "students", name: "Student APIs", scopes: ["students:read", "students:write"] },
  { id: "placements", name: "Placement APIs", scopes: ["placements:read", "jobs:read", "applications:read"] },
  { id: "training", name: "Training APIs", scopes: ["training:read"] },
  { id: "documents", name: "Document Management APIs", scopes: ["documents:read"] },
  { id: "calendar", name: "Calendar Integration APIs", scopes: ["calendar:read"] },
  { id: "analytics", name: "Analytics APIs", scopes: ["analytics:read"] },
];

const API_VERSIONS = [
  { version: "v1", status: "ACTIVE", released_at: "2026-01-01", deprecation_date: null },
];

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function validateWebhookUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw createHttpError(400, "Invalid webhook URL");
  }
  if (!["https:", "http:"].includes(parsed.protocol)) {
    throw createHttpError(400, "Webhook URL must use HTTP or HTTPS");
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw createHttpError(400, "Private or loopback webhook destinations are blocked (SSRF protection)");
  }
  return parsed.toString();
}

export async function createApiClient({ user, payload }) {
  const client = await tbl_enterprise_api_client.create({
    name: payload.name,
    description: payload.description || "",
    institute_id: user.institute_id || user.college_id || null,
    company_id: payload.company_id || null,
    environment: payload.environment || "DEVELOPMENT",
    status: "PENDING",
    scopes: Array.isArray(payload.scopes) ? payload.scopes : [],
    rate_limit_per_minute: Math.max(1, Number(payload.rate_limit_per_minute || 60)),
    created_by: user._id || user.id,
  });
  await tbl_enterprise_api_audit_log.create({
    client_id: client._id,
    actor_id: user._id || user.id,
    action: "CLIENT_CREATED",
    details: { name: client.name },
  });
  return client;
}

export async function listApiClients({ user }) {
  const filter = {};
  if (String(user?.role || "").toLowerCase() !== "superadmin") {
    filter.institute_id = user.institute_id || user.college_id || null;
  }
  return tbl_enterprise_api_client.find(filter).sort({ createdAt: -1 }).lean();
}

function resolveOrgFilter(user) {
  if (String(user?.role || "").toLowerCase() === "superadmin") {
    return {};
  }
  const inst = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return { institute_id: inst };
}

export async function updateClientStatus({ user, clientId, status }) {
  const orgFilter = resolveOrgFilter(user);
  const client = await tbl_enterprise_api_client.findOneAndUpdate(
    { _id: clientId, ...orgFilter },
    { $set: { status } },
    { new: true },
  );
  if (!client) throw createHttpError(404, "API client not found in your organization");
  await tbl_enterprise_api_audit_log.create({
    client_id: client._id,
    actor_id: user._id || user.id,
    action: `CLIENT_${status}`,
  });
  return client;
}

export async function generateClientCredential({ user, clientId }) {
  const orgFilter = resolveOrgFilter(user);
  const client = await tbl_enterprise_api_client.findOne({ _id: clientId, ...orgFilter });
  if (!client) throw createHttpError(404, "API client not found in your organization");

  const rawSecret = `tsc_${crypto.randomBytes(24).toString("hex")}`;
  const keyPrefix = rawSecret.slice(0, 12);
  const secretHash = crypto.createHash("sha256").update(rawSecret).digest("hex");

  const cred = await tbl_enterprise_api_credential.create({
    client_id: client._id,
    key_prefix: keyPrefix,
    secret_hash: secretHash,
    status: "ACTIVE",
    created_by: user._id || user.id,
  });

  await tbl_enterprise_api_audit_log.create({
    client_id: client._id,
    actor_id: user._id || user.id,
    action: "CREDENTIAL_GENERATED",
    details: { key_prefix: keyPrefix },
  });

  return {
    credential_id: cred._id,
    key_prefix: keyPrefix,
    api_secret: rawSecret,
    warning: "Store this secret securely; it will not be shown again.",
  };
}

export async function revokeCredential({ user, clientId, credentialId }) {
  const cred = await tbl_enterprise_api_credential.findOneAndUpdate(
    { _id: credentialId, client_id: clientId },
    { $set: { status: "REVOKED" } },
    { new: true },
  );
  if (!cred) throw createHttpError(404, "API credential not found");
  await tbl_enterprise_api_audit_log.create({
    client_id: clientId,
    actor_id: user._id || user.id,
    action: "CREDENTIAL_REVOKED",
    details: { credential_id: credentialId },
  });
  return cred;
}

export async function registerWebhook({ user, payload }) {
  const orgFilter = resolveOrgFilter(user);
  const client = await tbl_enterprise_api_client.findOne({ _id: payload.client_id, ...orgFilter });
  if (!client) throw createHttpError(403, "API client does not belong to your organization");

  const safeUrl = validateWebhookUrl(payload.url);
  const signingSecret = crypto.randomBytes(24).toString("hex");
  const signingHash = crypto.createHash("sha256").update(signingSecret).digest("hex");

  const webhook = await tbl_enterprise_webhook.create({
    client_id: payload.client_id,
    institute_id: user.institute_id || user.college_id || null,
    url: safeUrl,
    events: Array.isArray(payload.events) ? payload.events : [],
    signing_secret_hash: signingHash,
    is_active: true,
  });

  return {
    webhook_id: webhook._id,
    url: webhook.url,
    events: webhook.events,
    signing_secret: signingSecret,
  };
}

export function listApiProducts() {
  return API_PRODUCTS;
}

export function listApiVersions() {
  return API_VERSIONS;
}

export async function getEnterpriseApiAnalytics({ user } = {}) {
  const orgFilter = resolveOrgFilter(user);
  const [totalClients, activeClients, activeWebhooks] = await Promise.all([
    tbl_enterprise_api_client.countDocuments(orgFilter),
    tbl_enterprise_api_client.countDocuments({ ...orgFilter, status: "ACTIVE" }),
    tbl_enterprise_webhook.countDocuments({ ...orgFilter, is_active: true }),
  ]);
  const activeCredentials = await tbl_enterprise_api_credential.countDocuments({ status: "ACTIVE" });
  return { totalClients, activeClients, activeCredentials, activeWebhooks };
}
