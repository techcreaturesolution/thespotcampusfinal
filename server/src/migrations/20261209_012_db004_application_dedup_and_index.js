import mongoose from "mongoose";

export const id = "20261209_012_db004_application_dedup_and_index";
export const description = "DB-004: Deduplicate {student_id, job_id} in tbl_applications and verify unique partial index";

const INDEX_NAME = "student_id_1_job_id_1";
const INDEX_KEY = { student_id: 1, job_id: 1 };
const INDEX_OPTIONS = {
  unique: true,
  partialFilterExpression: { student_id: { $exists: true }, job_id: { $exists: true } },
};

function resolveArgs(dbOrOptions, maybeOptions) {
  if (dbOrOptions && typeof dbOrOptions === "object" && !("collection" in dbOrOptions)) {
    return {
      db: dbOrOptions.db || mongoose.connection.db,
      dryRun: Boolean(dbOrOptions.dryRun),
    };
  }
  return {
    db: dbOrOptions || mongoose.connection.db,
    dryRun: Boolean(maybeOptions?.dryRun),
  };
}

function pickCanonicalApplication(docs) {
  return [...docs].sort((a, b) => {
    const aWithdrawn = a.canonical_status === "WITHDRAWN" ? 1 : 0;
    const bWithdrawn = b.canonical_status === "WITHDRAWN" ? 1 : 0;
    if (aWithdrawn !== bWithdrawn) return aWithdrawn - bWithdrawn;

    const aVer = Number(a.status_version ?? 0);
    const bVer = Number(b.status_version ?? 0);
    if (aVer !== bVer) return bVer - aVer;

    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aTime - bTime;
  })[0];
}

export async function up(dbOrOptions, maybeOptions) {
  const { db, dryRun } = resolveArgs(dbOrOptions, maybeOptions);
  const appsCol = db.collection("tbl_applications");

  const duplicateGroups = await appsCol
    .aggregate([
      { $match: { student_id: { $ne: null }, job_id: { $ne: null } } },
      {
        $group: {
          _id: { student_id: "$student_id", job_id: "$job_id" },
          ids: { $push: "$_id" },
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();

  let removedDuplicates = 0;
  for (const group of duplicateGroups) {
    const docs = await appsCol.find({ _id: { $in: group.ids } }).toArray();
    if (docs.length <= 1) continue;
    const winner = pickCanonicalApplication(docs);
    const loserIds = docs.filter((d) => String(d._id) !== String(winner._id)).map((d) => d._id);
    if (loserIds.length > 0) {
      if (!dryRun) {
        await appsCol.deleteMany({ _id: { $in: loserIds } });
      }
      removedDuplicates += loserIds.length;
    }
  }

  let indexVerified = false;
  if (!dryRun) {
    await appsCol.createIndex(INDEX_KEY, INDEX_OPTIONS);
    const indexes = await appsCol.indexes();
    indexVerified = indexes.some(
      (idx) =>
        idx.name === INDEX_NAME &&
        idx.unique === true &&
        Boolean(idx.partialFilterExpression),
    );
  }

  return {
    id,
    dryRun,
    duplicateGroupsFound: duplicateGroups.length,
    removedDuplicates,
    indexVerified: dryRun ? "dry-run" : indexVerified,
  };
}

export async function down(dbOrOptions, maybeOptions) {
  const { db, dryRun } = resolveArgs(dbOrOptions, maybeOptions);
  if (!dryRun) {
    await db.collection("tbl_applications").dropIndex(INDEX_NAME).catch((err) => {
      if (err?.codeName !== "IndexNotFound" && err?.code !== 27) throw err;
    });
  }
  return { id, dryRun, droppedIndex: INDEX_NAME };
}

export const migration = { id, description, up, down };
export default migration;
