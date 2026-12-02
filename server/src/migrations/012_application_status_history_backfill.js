import { deriveCanonicalApplicationStatus } from "../modules/application/application.service.js";

export const id = "012_application_status_history_backfill";
export const name = "Backfill baseline ApplicationStatusHistory for legacy applications";

export async function precondition(db) {
  const appCount = await db.collection("tbl_applications").countDocuments({});
  return { ok: true, applicationCount: appCount };
}

export async function up(db, { dryRun = false } = {}) {
  const apps = await db
    .collection("tbl_applications")
    .find({}, { projection: { _id: 1, institute_id: 1, canonical_status: 1, final_result: 1, round_status: 1, application_status: 1, createdAt: 1 } })
    .toArray();

  const existingHistoryAppIds = new Set(
    (
      await db
        .collection("applicationstatushistories")
        .distinct("application_id")
        .catch(() => [])
    ).map(String),
  );

  const missing = apps.filter((app) => !existingHistoryAppIds.has(String(app._id)));
  if (dryRun) {
    return {
      action: "WOULD_BACKFILL_APPLICATION_STATUS_HISTORY",
      missingCount: missing.length,
    };
  }

  if (missing.length > 0) {
    const docs = missing.map((app) => ({
      application_id: app._id,
      institute_id: app.institute_id || null,
      previous_status: null,
      new_status: deriveCanonicalApplicationStatus(app),
      changed_by: null,
      changed_by_role: "SYSTEM",
      reason: null,
      comment: null,
      source: "DATA_BACKFILL",
      metadata: { backfilled_at: new Date() },
      changed_at: app.createdAt || new Date(),
    }));
    await db.collection("applicationstatushistories").insertMany(docs, { ordered: false });
  }

  await db.collection("applicationstatushistories").createIndex({ application_id: 1, changed_at: 1, _id: 1 });
  return { backfilledCount: missing.length };
}

export async function down() {
  return { noop: true };
}
