import mongoose from "mongoose";
import {
  getDefaultPermissionsForRole,
  normalizeRole,
} from "../rbac/roleRegistry.js";

export const id = "20261208_001_canonical_role_consolidation";
export const name = "Consolidate legacy Evaluator/Mentor/Faculty/Trainer/Exam Coordinator roles into canonical RBAC schema";

/**
 * Idempotent migration:
 * - Preserves existing user IDs, company/recruiter associations, and historical records.
 * - Normalizes `tbl_user.canonical_role` and preserves `legacy_role` + `migration_meta`.
 * - Assigns scoped legacy-equivalent permissions ONLY when `permissions` is currently empty.
 * - Never deletes legacy collections or historical audit records.
 */
export async function up({ db = mongoose.connection.db, dryRun = false } = {}) {
  const usersCol = db.collection("tbl_users");
  const cursor = usersCol.find({});
  const users = await cursor.toArray();

  let updatedCount = 0;
  let skippedCount = 0;

  for (const user of users) {
    const rawRole = user.legacy_role || user.role || "Recruiter";
    const canonical = normalizeRole(rawRole);
    if (!canonical) {
      skippedCount += 1;
      continue;
    }

    const alreadyMigrated =
      user.canonical_role === canonical &&
      user.migration_meta?.migration_id === id;

    if (alreadyMigrated) {
      skippedCount += 1;
      continue;
    }

    const existingPerms = Array.isArray(user.permissions) ? user.permissions : [];
    const nextPerms =
      existingPerms.length > 0 ? existingPerms : getDefaultPermissionsForRole(rawRole);

    if (!dryRun) {
      await usersCol.updateOne(
        { _id: user._id },
        {
          $set: {
            canonical_role: canonical,
            legacy_role: user.legacy_role || user.role,
            permissions: nextPerms,
            migration_meta: {
              migrated_from_role: user.role,
              migrated_at: new Date(),
              migration_id: id,
            },
          },
        },
      );
    }
    updatedCount += 1;
  }

  return { updatedCount, skippedCount, dryRun };
}

/**
 * Idempotent rollback:
 * - Restores `role` from `migration_meta.migrated_from_role` (or `legacy_role`)
 * - Unsets `canonical_role` and `migration_meta` added by this migration.
 */
export async function down({ db = mongoose.connection.db, dryRun = false } = {}) {
  const usersCol = db.collection("tbl_users");
  const migratedUsers = await usersCol
    .find({ "migration_meta.migration_id": id })
    .toArray();

  let rolledBackCount = 0;
  for (const user of migratedUsers) {
    const restoreRole = user.migration_meta?.migrated_from_role || user.legacy_role || user.role;
    if (!dryRun) {
      await usersCol.updateOne(
        { _id: user._id },
        {
          $set: { role: restoreRole },
          $unset: {
            canonical_role: "",
            migration_meta: "",
          },
        },
      );
    }
    rolledBackCount += 1;
  }

  return { rolledBackCount, dryRun };
}
