import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { recordAuditLog } from "../src/modules/audit/audit.service.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import { toCompanyActivityDto } from "../src/modules/companyActivities/companyActivity.service.js";
import * as migration008 from "../src/migrations/008_company_activity_backfill.js";
import {
  COMPANY_ACTIVITY_CATEGORIES,
  COMPANY_ACTIVITY_VISIBILITY,
} from "../src/utils/constants.js";

test("S2-05 recordAuditLog classifies company events, strips secrets, and deduplicates eventKey retries", async () => {
  const companyId = new mongoose.Types.ObjectId();
  const rows = [];
  const fakeAuditModel = {
    create: async (doc) => {
      if (
        doc.event_key &&
        rows.some((r) => String(r.company_id) === String(doc.company_id) && r.event_key === doc.event_key)
      ) {
        const err = new Error("E11000 duplicate event_key");
        err.code = 11000;
        throw err;
      }
      const created = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...doc };
      rows.push(created);
      return created;
    },
  };

  await recordAuditLog(
    {
      actorId: new mongoose.Types.ObjectId(),
      actorRole: "Admin",
      targetUserId: new mongoose.Types.ObjectId(),
      targetModel: "tbl_company_recruiter",
      targetId: new mongoose.Types.ObjectId(),
      action: "PRIMARY_RECRUITER_ASSIGNED",
      eventKey: "primary-assign-retry-1",
      newValues: { company_id: companyId, token_hash: "secret", password: "pw" },
    },
    fakeAuditModel,
  );

  // Retry with same eventKey -> idempotently ignored
  const dup = await recordAuditLog(
    {
      actorId: new mongoose.Types.ObjectId(),
      actorRole: "Admin",
      targetUserId: new mongoose.Types.ObjectId(),
      targetModel: "tbl_company_recruiter",
      targetId: new mongoose.Types.ObjectId(),
      action: "PRIMARY_RECRUITER_ASSIGNED",
      eventKey: "primary-assign-retry-1",
      newValues: { company_id: companyId },
    },
    fakeAuditModel,
  );

  assert.equal(dup, null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].event_category, COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER);
  assert.equal(rows[0].visibility, COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE);
  assert.equal("password" in rows[0].new_values, false);
  assert.equal("token_hash" in rows[0].new_values, false);
});

test("S2-05 toCompanyActivityDto strips security audit metadata and maps safe DTO", () => {
  const actorMap = new Map([["Company:comp1", "Acme Corp"]]);
  const dto = toCompanyActivityDto(
    {
      _id: "act1",
      company_id: "comp1",
      actor_id: "comp1",
      actor_role: "Company",
      action: "PRIMARY_RECRUITER_CHANGED",
      changed_fields: ["is_primary"],
      previous_values: { previous_primary_id: "r1", ip_address: "10.0.0.1" },
      new_values: { new_primary_id: "r2", token_hash: "leak", college_id: "legacy" },
      ip_address: "192.168.1.1",
      user_agent: "Mozilla/5.0",
      event_timestamp: new Date("2026-01-01T10:00:00Z"),
    },
    actorMap,
  );

  assert.equal(dto.event_category, COMPANY_ACTIVITY_CATEGORIES.PRIMARY_RECRUITER);
  assert.equal(dto.actor.name, "Acme Corp");
  assert.equal("ip_address" in dto, false);
  assert.equal("user_agent" in dto, false);
  assert.equal("token_hash" in dto.metadata.current, false);
  assert.equal("college_id" in dto.metadata.current, false);
  assert.equal("ip_address" in dto.metadata.previous, false);
});

test("S2-05 audit schema enforces immutability middleware on update/delete hooks", () => {
  const preHooks = tbl_audit_log.schema.s.hooks._pres;
  assert.equal(preHooks.has("updateOne"), true);
  assert.equal(preHooks.has("findOneAndUpdate"), true);
  assert.equal(preHooks.has("deleteOne"), true);
  assert.equal(preHooks.has("deleteMany"), true);
});

test("S2-05 migration 008 backfills historical S2 logs idempotently", async () => {
  const c1 = new mongoose.Types.ObjectId();
  const docs = [
    {
      _id: "log1",
      target_model: "tbl_company",
      target_id: c1,
      action: "CREATE_COMPANY_MASTER",
      company_id: null,
      visibility: "ADMIN_AUDIT_ONLY",
      createdAt: new Date("2025-05-01"),
    },
    {
      _id: "log2",
      target_model: "tbl_student",
      target_id: new mongoose.Types.ObjectId(),
      action: "VERIFY_ACADEMIC_PROFILE",
      company_id: null,
      visibility: "ADMIN_AUDIT_ONLY",
    },
  ];

  const db = {
    collection: () => ({
      find: () => ({
        toArray: async () => docs.filter((d) => !d.company_id),
      }),
      updateMany: async (filter, update) => {
        for (const d of docs) {
          if (String(d._id) === String(filter._id)) Object.assign(d, update.$set || {});
        }
        return { modifiedCount: 1 };
      },
    }),
  };

  const dry = await migration008.up(db, { dryRun: true });
  assert.equal(dry.wouldUpdate, 1);
  assert.equal(docs[0].company_id, null);

  const run1 = await migration008.up(db, { dryRun: false });
  assert.equal(run1.updated, 1);
  assert.equal(String(docs[0].company_id), String(c1));
  assert.equal(docs[0].event_category, "COMPANY");
  assert.equal(docs[0].visibility, COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE);
  assert.equal(docs[1].company_id, null); // Non-company student audit untouched!

  const run2 = await migration008.up(db, { dryRun: false });
  assert.equal(run2.updated, 0);
});
