import {
  PRIMARY_ELIGIBLE_RECRUITER_ROLES,
  RECRUITER_ROLE_RANK,
  RECRUITER_STATUS,
} from "../utils/constants.js";

export const id = "007_primary_recruiter_consistency";
export const name = "Audit and normalize canonical primary recruiter invariant (at most 1 eligible active primary per company)";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_company_recruiters" }).toArray();
  return { ok: true, collectionExists: cols.length > 0 };
}

/**
 * Deterministic selection order when resolving missing or duplicate primaries:
 * 1. Highest role authority (COMPANY_ADMIN > SENIOR_RECRUITER > HIRING_MANAGER > RECRUITMENT_COORDINATOR > RECRUITER)
 * 2. Earliest joined_at / createdAt timestamp
 * 3. Lowest string _id tie-breaker
 */
export const selectDeterministicPrimary = (candidates = []) => {
  const sorted = [...candidates].sort((a, b) => {
    const rankDiff = (RECRUITER_ROLE_RANK[b.recruiter_role] || 0) - (RECRUITER_ROLE_RANK[a.recruiter_role] || 0);
    if (rankDiff !== 0) return rankDiff;
    const at = new Date(a.joined_at || a.createdAt || 0).getTime();
    const bt = new Date(b.joined_at || b.createdAt || 0).getTime();
    if (at !== bt) return at - bt;
    return String(a._id).localeCompare(String(b._id));
  });
  return sorted[0] || null;
};

export async function up(db, { dryRun = false } = {}) {
  const companiesCol = db.collection("tbl_companies");
  const recruitersCol = db.collection("tbl_company_recruiters");

  const companies = await companiesCol
    .find({ is_deleted: { $ne: true } })
    .toArray();

  let clearedIneligible = 0;
  let normalizedDuplicates = 0;
  let assignedMissing = 0;
  let companiesWithoutEligibleRecruiters = 0;
  const companiesVerified = companies.length;

  for (const company of companies) {
    const rows = await recruitersCol
      .find({ company_id: company._id, is_deleted: { $ne: true } })
      .toArray();

    const ineligiblePrimaries = rows.filter(
      (r) =>
        r.is_primary &&
        (r.status !== RECRUITER_STATUS.ACTIVE ||
          !PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(r.recruiter_role)),
    );

    if (ineligiblePrimaries.length > 0) {
      clearedIneligible += ineligiblePrimaries.length;
      if (!dryRun) {
        await recruitersCol.updateMany(
          { _id: { $in: ineligiblePrimaries.map((r) => r._id) } },
          { $set: { is_primary: false, updatedAt: new Date() } },
        );
      }
    }

    const eligibleActive = rows.filter(
      (r) =>
        r.status === RECRUITER_STATUS.ACTIVE &&
        PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(r.recruiter_role),
    );

    if (eligibleActive.length === 0) {
      companiesWithoutEligibleRecruiters += 1;
      continue;
    }

    const activePrimaries = eligibleActive.filter((r) => r.is_primary);
    if (activePrimaries.length === 1) {
      continue;
    }

    if (activePrimaries.length > 1) {
      const winner = selectDeterministicPrimary(activePrimaries);
      const losers = activePrimaries.filter((r) => String(r._id) !== String(winner._id));
      normalizedDuplicates += losers.length;
      if (!dryRun && losers.length > 0) {
        await recruitersCol.updateMany(
          { _id: { $in: losers.map((r) => r._id) } },
          { $set: { is_primary: false, updatedAt: new Date() } },
        );
      }
      continue;
    }

    // Zero eligible active primaries -> assign deterministic winner
    const winner = selectDeterministicPrimary(eligibleActive);
    if (winner) {
      assignedMissing += 1;
      if (!dryRun) {
        await recruitersCol.updateMany(
          { _id: winner._id },
          { $set: { is_primary: true, updatedAt: new Date() } },
        );
      }
    }
  }

  return dryRun
    ? {
        action: "WOULD_RECONCILE_PRIMARY_RECRUITERS",
        companiesVerified,
        clearedIneligible,
        normalizedDuplicates,
        assignedMissing,
        companiesWithoutEligibleRecruiters,
      }
    : {
        companiesVerified,
        clearedIneligible,
        normalizedDuplicates,
        assignedMissing,
        companiesWithoutEligibleRecruiters,
      };
}

export async function down() {
  return {
    note: "Non-destructive rollback: normalized single-primary flags retained to preserve recruiter consistency invariant",
  };
}
