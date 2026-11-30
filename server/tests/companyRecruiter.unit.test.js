import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  ALLOWED_RECRUITER_STATUS_TRANSITIONS,
  toInvitationDto,
  toRecruiterDto,
} from "../src/modules/companyRecruiters/companyRecruiter.service.js";
import { sanitizePermissionsForRole } from "../src/utils/recruiterUtils.js";
import * as migration006 from "../src/migrations/006_company_recruiter_backfill.js";
import {
  RECRUITER_INVITATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
} from "../src/utils/constants.js";

test("S2-03 sanitizePermissionsForRole enforces least privilege & blocks escalation", () => {
  const viewerDefaults = sanitizePermissionsForRole("VIEWER");
  assert.deepEqual(viewerDefaults, RECRUITER_ROLE_DEFAULT_PERMISSIONS.VIEWER);
  assert.equal(viewerDefaults.includes(RECRUITER_PERMISSIONS.MANAGE_RECRUITERS), false);

  assert.throws(
    () =>
      sanitizePermissionsForRole(
        "RECRUITER",
        [RECRUITER_PERMISSIONS.CREATE_JOBS, RECRUITER_PERMISSIONS.MANAGE_RECRUITERS],
        RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER,
      ),
    /beyond your own authority/,
  );

  assert.throws(
    () => sanitizePermissionsForRole("SUPER_BOSS"),
    /recruiter_role must be one of/,
  );
});

test("S2-03 recruiter status transitions treat REMOVED as terminal state", () => {
  assert.deepEqual(ALLOWED_RECRUITER_STATUS_TRANSITIONS[RECRUITER_STATUS.ACTIVE], [
    RECRUITER_STATUS.INACTIVE,
    RECRUITER_STATUS.SUSPENDED,
    RECRUITER_STATUS.REMOVED,
  ]);
  assert.deepEqual(ALLOWED_RECRUITER_STATUS_TRANSITIONS[RECRUITER_STATUS.REMOVED], []);
});

test("S2-03 DTOs never expose password or token_hash secrets", () => {
  const recDto = toRecruiterDto(
    {
      _id: "r1",
      company_id: "c1",
      user_id: {
        _id: "u1",
        full_name: "Priya Rao",
        email: "priya@acme.com",
        password: "$2a$10$secretHashValue",
        status: "Active",
      },
      recruiter_role: "SENIOR_RECRUITER",
      permissions: ["CREATE_JOBS"],
      is_primary: true,
      status: "ACTIVE",
    },
  );
  assert.equal(recDto.user.email, "priya@acme.com");
  assert.equal("password" in recDto.user, false);

  const invDto = toInvitationDto({
    _id: "inv1",
    company_id: "c1",
    email: "new@acme.com",
    recruiter_role: "RECRUITER",
    token_hash: "deadbeef1234",
    status: RECRUITER_INVITATION_STATUS.PENDING,
    expires_at: new Date(Date.now() - 10000),
  });
  assert.equal("token_hash" in invDto, false);
  assert.equal("token" in invDto, false);
  assert.equal(invDto.status, RECRUITER_INVITATION_STATUS.EXPIRED);
});

test("S2-03 migration 006 backfill supports dryRun and idempotent execution", async () => {
  const c1 = new mongoose.Types.ObjectId();
  const c2 = new mongoose.Types.ObjectId();
  const inserted = [];
  const existingRows = [{ company_id: c2, is_deleted: false }];

  const db = {
    collection: (name) => {
      if (name === "tbl_companies") {
        return {
          find: () => ({
            toArray: async () => [
              { _id: c1, company_name: "Acme Alpha", createdAt: new Date("2025-01-01") },
              { _id: c2, company_name: "Acme Beta", createdAt: new Date("2025-01-02") },
            ],
          }),
        };
      }
      return {
        countDocuments: async ({ company_id }) =>
          existingRows.filter((r) => String(r.company_id) === String(company_id) && !r.is_deleted).length,
        insertOne: async (doc) => {
          inserted.push(doc);
          existingRows.push(doc);
        },
      };
    },
  };

  const dry = await migration006.up(db, { dryRun: true });
  assert.equal(dry.wouldCreate, 1);
  assert.equal(dry.skippedExisting, 1);
  assert.equal(inserted.length, 0);

  const run1 = await migration006.up(db, { dryRun: false });
  assert.equal(run1.created, 1);
  assert.equal(run1.skippedExisting, 1);
  assert.equal(inserted[0].recruiter_role, "COMPANY_ADMIN");
  assert.equal(inserted[0].user_model, "tbl_company");
  assert.equal(inserted[0].is_primary, true);

  const run2 = await migration006.up(db, { dryRun: false });
  assert.equal(run2.created, 0);
  assert.equal(run2.skippedExisting, 2);
});
