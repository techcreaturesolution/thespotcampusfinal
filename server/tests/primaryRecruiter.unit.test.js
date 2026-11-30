import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import * as migration007 from "../src/migrations/007_primary_recruiter_consistency.js";
import {
  PRIMARY_ELIGIBLE_RECRUITER_ROLES,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
} from "../src/utils/constants.js";

test("S2-04 permission & role eligibility rules restrict primary designation", () => {
  assert.ok(
    RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN.includes(
      RECRUITER_PERMISSIONS.MANAGE_PRIMARY_RECRUITER,
    ),
  );
  assert.equal(
    RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER.includes(
      RECRUITER_PERMISSIONS.MANAGE_PRIMARY_RECRUITER,
    ),
    false,
  );
  assert.equal(PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes("VIEWER"), false);
  assert.equal(PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes("INTERVIEWER"), false);
  assert.equal(PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes("RECRUITER"), true);
});

test("S2-04 selectDeterministicPrimary ranks role authority, earliest join time, and ID", () => {
  const winner = migration007.selectDeterministicPrimary([
    { _id: "r3", recruiter_role: "RECRUITER", joined_at: "2024-01-01" },
    { _id: "r2", recruiter_role: "COMPANY_ADMIN", joined_at: "2024-05-01" },
    { _id: "r1", recruiter_role: "COMPANY_ADMIN", joined_at: "2024-01-01" },
  ]);
  assert.equal(winner._id, "r1");
});

test("S2-04 migration 007 cleans ineligible primaries, deduplicates multiple primaries, and assigns missing primary idempotently", async () => {
  const cDup = new mongoose.Types.ObjectId();
  const cMissing = new mongoose.Types.ObjectId();
  const cEmpty = new mongoose.Types.ObjectId();

  const docs = [
    // cDup has two active primaries + one ineligible inactive primary
    { _id: "d1", company_id: cDup, recruiter_role: "VIEWER", status: RECRUITER_STATUS.ACTIVE, is_primary: true, is_deleted: false },
    { _id: "d2", company_id: cDup, recruiter_role: "RECRUITER", status: RECRUITER_STATUS.ACTIVE, is_primary: true, is_deleted: false, joined_at: new Date("2025-01-01") },
    { _id: "d3", company_id: cDup, recruiter_role: "COMPANY_ADMIN", status: RECRUITER_STATUS.ACTIVE, is_primary: true, is_deleted: false, joined_at: new Date("2025-02-01") },
    // cMissing has active eligible recruiters but zero primary
    { _id: "m1", company_id: cMissing, recruiter_role: "SENIOR_RECRUITER", status: RECRUITER_STATUS.ACTIVE, is_primary: false, is_deleted: false },
    { _id: "m2", company_id: cMissing, recruiter_role: "RECRUITER", status: RECRUITER_STATUS.ACTIVE, is_primary: false, is_deleted: false },
    // cEmpty has only VIEWER (not eligible)
    { _id: "e1", company_id: cEmpty, recruiter_role: "VIEWER", status: RECRUITER_STATUS.ACTIVE, is_primary: false, is_deleted: false },
  ];

  const db = {
    collection: (name) => {
      if (name === "tbl_companies") {
        return {
          find: () => ({
            toArray: async () => [{ _id: cDup }, { _id: cMissing }, { _id: cEmpty }],
          }),
        };
      }
      return {
        find: (filter) => ({
          toArray: async () =>
            docs.filter((d) => String(d.company_id) === String(filter.company_id) && !d.is_deleted),
        }),
        updateMany: async (filter, update) => {
          const ids = filter._id?.$in ? filter._id.$in.map(String) : [String(filter._id)];
          for (const d of docs) {
            if (ids.includes(String(d._id))) Object.assign(d, update.$set || {});
          }
          return { modifiedCount: ids.length };
        },
      };
    },
  };

  const dry = await migration007.up(db, { dryRun: true });
  assert.equal(dry.companiesVerified, 3);
  assert.equal(dry.clearedIneligible, 1);
  assert.equal(dry.normalizedDuplicates, 1);
  assert.equal(dry.assignedMissing, 1);
  assert.equal(dry.companiesWithoutEligibleRecruiters, 1);

  const run1 = await migration007.up(db, { dryRun: false });
  assert.equal(run1.clearedIneligible, 1);
  assert.equal(run1.normalizedDuplicates, 1);
  assert.equal(run1.assignedMissing, 1);

  assert.equal(docs.find((d) => d._id === "d1").is_primary, false);
  assert.equal(docs.find((d) => d._id === "d2").is_primary, false);
  assert.equal(docs.find((d) => d._id === "d3").is_primary, true); // COMPANY_ADMIN won deterministically
  assert.equal(docs.find((d) => d._id === "m1").is_primary, true); // SENIOR_RECRUITER won deterministically

  // Repeat run is idempotent (0 changes)
  const run2 = await migration007.up(db, { dryRun: false });
  assert.equal(run2.clearedIneligible, 0);
  assert.equal(run2.normalizedDuplicates, 0);
  assert.equal(run2.assignedMissing, 0);
});
