import crypto from "node:crypto";
import {
  tbl_calendar_sync_conflict,
  tbl_calendar_sync_history,
  tbl_external_calendar_connection,
} from "./calendarIntegration.model.js";

const SUPPORTED_PROVIDERS = {
  GOOGLE: {
    id: "GOOGLE",
    name: "Google Calendar",
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
  },
  MICROSOFT: {
    id: "MICROSOFT",
    name: "Microsoft Outlook / 365 Calendar",
    scopes: ["Calendars.ReadWrite", "offline_access"],
  },
};

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function listSupportedProviders() {
  return Object.values(SUPPORTED_PROVIDERS);
}

export function buildOAuthConnectUrl({ provider, user }) {
  const key = String(provider || "").toUpperCase();
  const cfg = SUPPORTED_PROVIDERS[key];
  if (!cfg) throw createHttpError(400, `Unsupported calendar provider: ${provider}`);

  const state = crypto.randomBytes(16).toString("hex");
  return {
    provider: key,
    state,
    scopes: cfg.scopes,
    pkce_required: true,
    user_id: String(user._id || user.id),
  };
}

export async function listUserConnections({ user }) {
  return tbl_external_calendar_connection
    .find({ user_id: user._id || user.id, status: { $ne: "DISCONNECTED" } })
    .select("-encrypted_refresh_token")
    .lean();
}

export async function disconnectAccount({ user, connectionId }) {
  const conn = await tbl_external_calendar_connection.findOneAndUpdate(
    { _id: connectionId, user_id: user._id || user.id },
    { $set: { status: "DISCONNECTED", sync_enabled: false, encrypted_refresh_token: "" } },
    { new: true },
  );
  if (!conn) throw createHttpError(404, "Calendar connection not found");
  return { _id: conn._id, status: conn.status };
}

export async function updatePreferences({ user, connectionId, payload }) {
  const allowed = {};
  if (payload.sync_enabled !== undefined) allowed.sync_enabled = Boolean(payload.sync_enabled);
  if (payload.sync_direction) allowed.sync_direction = payload.sync_direction;
  if (payload.timezone) allowed.timezone = payload.timezone;
  if (payload.primary_calendar_id) allowed.primary_calendar_id = payload.primary_calendar_id;

  const conn = await tbl_external_calendar_connection
    .findOneAndUpdate({ _id: connectionId, user_id: user._id || user.id }, { $set: allowed }, { new: true })
    .select("-encrypted_refresh_token");
  if (!conn) throw createHttpError(404, "Calendar connection not found");
  return conn;
}

export async function triggerSync({ user, connectionId }) {
  const conn = await tbl_external_calendar_connection.findOne({ _id: connectionId, user_id: user._id || user.id });
  if (!conn || conn.status !== "CONNECTED") {
    throw createHttpError(400, "Active calendar connection required for sync");
  }
  conn.last_synced_at = new Date();
  await conn.save();

  const history = await tbl_calendar_sync_history.create({
    connection_id: conn._id,
    user_id: conn.user_id,
    status: "SUCCESS",
    events_synced: 0,
  });
  return { connection_id: conn._id, last_synced_at: conn.last_synced_at, history_id: history._id };
}

export async function listSyncHistory({ user, connectionId }) {
  return tbl_calendar_sync_history
    .find({ connection_id: connectionId, user_id: user._id || user.id })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();
}

export async function listConflicts({ user }) {
  return tbl_calendar_sync_conflict.find({ user_id: user._id || user.id, resolution_status: "PENDING" }).lean();
}

export async function resolveConflict({ user, conflictId, resolution = "INTERNAL_WINS" }) {
  const conflict = await tbl_calendar_sync_conflict.findOneAndUpdate(
    { _id: conflictId, user_id: user._id || user.id },
    { $set: { resolution_status: resolution } },
    { new: true },
  );
  if (!conflict) throw createHttpError(404, "Sync conflict not found");
  return conflict;
}

export async function checkAvailability({ user }) {
  const connections = await listUserConnections({ user });
  return {
    busy_slots: [],
    connections_checked: connections.length,
    privacy_note: "Only busy/free status is returned; private event titles and descriptions are never exposed.",
  };
}
