import {
  COMPANY_ACTIVITY_EVENTS,
  COMPANY_ACTIVITY_VISIBILITY,
} from "../utils/constants.js";

export const id = "008_company_activity_backfill";
export const name = "Backfill company_id, taxonomy category, visibility, and event_timestamp on historical S2 audit logs";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_audit_logs" }).toArray();
  return { ok: true, auditCollectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const auditCol = db.collection("tbl_audit_logs");
  const targetActions = Object.keys(COMPANY_ACTIVITY_EVENTS);

  const cursor = auditCol.find({
    action: { $in: targetActions },
    $or: [{ company_id: null }, { company_id: { $exists: false } }, { visibility: "ADMIN_AUDIT_ONLY" }],
  });

  const logs = await cursor.toArray();
  let wouldUpdate = 0;
  let updated = 0;
  let skippedNoCompany = 0;

  for (const log of logs) {
    const meta = COMPANY_ACTIVITY_EVENTS[log.action];
    if (!meta) continue;

    const derivedCompanyId =
      log.company_id ||
      (log.target_model === "tbl_company" ? log.target_id : null) ||
      log.new_values?.company_id ||
      log.previous_values?.company_id ||
      null;

    if (!derivedCompanyId) {
      skippedNoCompany += 1;
      continue;
    }

    if (dryRun) {
      wouldUpdate += 1;
      continue;
    }

    await auditCol.updateMany(
      { _id: log._id },
      {
        $set: {
          company_id: derivedCompanyId,
          event_category: meta.category,
          related_entity_type: meta.entityType,
          related_entity_id: log.related_entity_id || log.target_id || null,
          visibility: meta.defaultVisibility || COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
          event_timestamp: log.event_timestamp || log.createdAt || new Date(),
        },
      },
    );
    updated += 1;
  }

  return dryRun
    ? { action: "WOULD_BACKFILL_COMPANY_ACTIVITY", wouldUpdate, skippedNoCompany }
    : { updated, skippedNoCompany };
}

export async function down() {
  return {
    note: "Non-destructive rollback: backfilled activity timeline projection fields retained safely on canonical tbl_audit_logs",
  };
}
