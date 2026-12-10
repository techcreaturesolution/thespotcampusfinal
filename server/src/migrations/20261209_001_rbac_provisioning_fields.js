import mongoose from "mongoose";

export const id = "20261209_001_rbac_provisioning_fields";
export const name = "Add RBAC provisioning mode, invitation tracking, and status lifecycle fields to tbl_users";

function resolveArgs(arg1, arg2) {
  // Supports both runner.js signature: up(db, { dryRun })
  // and object signature: up({ db, dryRun })
  if (arg1 && typeof arg1.collection === "function") {
    return {
      db: arg1,
      dryRun: Boolean(arg2?.dryRun),
    };
  }
  return {
    db: arg1?.db || mongoose.connection.db,
    dryRun: Boolean(arg1?.dryRun ?? arg2?.dryRun),
  };
}

export async function precondition(db = mongoose.connection.db) {
  const existing = await db.listCollections({ name: "tbl_users" }).toArray();
  return {
    ok: existing.length === 1,
    collectionExists: existing.length === 1,
  };
}

export async function up(arg1, arg2) {
  const { db, dryRun } = resolveArgs(arg1, arg2);
  const usersCol = db.collection("tbl_users");
  if (dryRun) {
    const count = await usersCol.countDocuments({ provisioning_mode: { $exists: false } });
    return { dryRun: true, wouldUpdate: count };
  }

  const res = await usersCol.updateMany(
    { provisioning_mode: { $exists: false } },
    {
      $set: {
        provisioning_mode: "DIRECT_PASSWORD",
        invite_token_hash: null,
        invite_expires_at: null,
        invite_used_at: null,
        invite_sent_at: null,
        status_reason: "",
        status_updated_at: null,
        status_updated_by: null,
      },
    },
  );

  return { modifiedCount: res.modifiedCount || 0 };
}

export async function down(arg1, arg2) {
  const { db, dryRun } = resolveArgs(arg1, arg2);
  const usersCol = db.collection("tbl_users");
  if (dryRun) {
    const count = await usersCol.countDocuments({ provisioning_mode: { $exists: true } });
    return { dryRun: true, wouldRevert: count };
  }

  const res = await usersCol.updateMany(
    {},
    {
      $unset: {
        provisioning_mode: "",
        invite_token_hash: "",
        invite_expires_at: "",
        invite_used_at: "",
        invite_sent_at: "",
        status_reason: "",
        status_updated_at: "",
        status_updated_by: "",
      },
    },
  );

  return { modifiedCount: res.modifiedCount || 0 };
}
