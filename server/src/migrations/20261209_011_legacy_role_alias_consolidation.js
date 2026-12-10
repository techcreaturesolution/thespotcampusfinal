import mongoose from "mongoose";
import {
  getDefaultPermissionsForRole,
  normalizeRole,
} from "../rbac/roleRegistry.js";

export const id = "20261209_011_legacy_role_alias_consolidation";
export const description = "Rewrite legacy Placement Officer, Placement Coordinator, Interviewer, and Alumni roles to canonical RBAC roles";

const TARGET_LEGACY_ROLES = [
  "Placement Officer",
  "Placement Coordinator",
  "Interviewer",
  "Alumni",
];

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

export async function up(dbOrOptions, maybeOptions) {
  const { db, dryRun } = resolveArgs(dbOrOptions, maybeOptions);
  const usersCol = db.collection("tbl_users");
  const users = await usersCol
    .find({
      $or: [
        { role: { $in: TARGET_LEGACY_ROLES } },
        { legacy_role: { $in: TARGET_LEGACY_ROLES } },
      ],
    })
    .toArray();

  let updatedCount = 0;
  let skippedCount = 0;

  for (const user of users) {
    const rawRole = user.legacy_role || user.role;
    const canonical = normalizeRole(rawRole);
    if (!canonical) {
      skippedCount += 1;
      continue;
    }

    if (user.canonical_role === canonical && user.role === canonical && user.migration_meta?.migration_id === id) {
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
            role: canonical,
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

  return { id, updatedCount, skippedCount, dryRun };
}

export async function down(dbOrOptions, maybeOptions) {
  const { db, dryRun } = resolveArgs(dbOrOptions, maybeOptions);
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

  return { id, rolledBackCount, dryRun };
}

export const migration = { id, description, up, down };
export default migration;
