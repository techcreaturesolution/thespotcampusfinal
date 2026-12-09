import mongoose from "mongoose";

const ExternalCalendarConnectionSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    provider: { type: String, enum: ["GOOGLE", "MICROSOFT"], required: true, index: true },
    provider_account_email: { type: String, default: "" },
    primary_calendar_id: { type: String, default: "primary" },
    encrypted_refresh_token: { type: String, default: "", select: false },
    scopes: { type: [String], default: [] },
    status: { type: String, enum: ["CONNECTED", "EXPIRED", "REVOKED", "DISCONNECTED"], default: "CONNECTED", index: true },
    sync_enabled: { type: Boolean, default: true },
    sync_direction: { type: String, enum: ["ONE_WAY_INTERNAL_TO_EXTERNAL", "TWO_WAY"], default: "ONE_WAY_INTERNAL_TO_EXTERNAL" },
    timezone: { type: String, default: "Asia/Kolkata" },
    last_synced_at: { type: Date, default: null },
    last_error: { type: String, default: "" },
  },
  { timestamps: true },
);

const ExternalCalendarMappingSchema = new mongoose.Schema(
  {
    connection_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_external_calendar_connection", required: true, index: true },
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    internal_event_id: { type: String, required: true, index: true },
    internal_event_type: { type: String, default: "PLACEMENT_DRIVE" },
    external_event_id: { type: String, required: true },
    last_synced_version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

const CalendarSyncConflictSchema = new mongoose.Schema(
  {
    connection_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    internal_event_id: { type: String, required: true },
    external_event_id: { type: String, required: true },
    conflict_reason: { type: String, default: "Simultaneous time modification" },
    resolution_status: { type: String, enum: ["PENDING", "INTERNAL_WINS", "EXTERNAL_WINS", "RESOLVED"], default: "PENDING" },
  },
  { timestamps: true },
);

const CalendarSyncHistorySchema = new mongoose.Schema(
  {
    connection_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    status: { type: String, enum: ["SUCCESS", "FAILED", "PARTIAL"], required: true },
    events_synced: { type: Number, default: 0 },
    error_message: { type: String, default: "" },
  },
  { timestamps: true },
);

export const tbl_external_calendar_connection =
  mongoose.models.tbl_external_calendar_connection ||
  mongoose.model("tbl_external_calendar_connection", ExternalCalendarConnectionSchema);
export const tbl_external_calendar_mapping =
  mongoose.models.tbl_external_calendar_mapping ||
  mongoose.model("tbl_external_calendar_mapping", ExternalCalendarMappingSchema);
export const tbl_calendar_sync_conflict =
  mongoose.models.tbl_calendar_sync_conflict ||
  mongoose.model("tbl_calendar_sync_conflict", CalendarSyncConflictSchema);
export const tbl_calendar_sync_history =
  mongoose.models.tbl_calendar_sync_history ||
  mongoose.model("tbl_calendar_sync_history", CalendarSyncHistorySchema);
