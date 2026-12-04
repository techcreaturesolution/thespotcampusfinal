import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { loadMigrations } from "../src/migrations/runner.js";
import tbl_test_notification_job from "../src/modules/notifications/testNotificationJob.model.js";
import tbl_assessment_integration_mapping from "../src/modules/examIntegration/examIntegration.model.js";
import * as mig001 from "../src/migrations/20261204_001_test_series_indexes.js";
import * as mig002 from "../src/migrations/20261204_002_scheduled_practice_indexes.js";
import * as mig003 from "../src/migrations/20261204_003_company_mock_template_indexes.js";
import * as mig004 from "../src/migrations/20261204_004_mock_campaign_indexes.js";
import * as mig005 from "../src/migrations/20261204_005_section_performance_indexes.js";
import * as mig006 from "../src/migrations/20261204_006_assignment_indexes.js";
import * as mig007 from "../src/migrations/20261204_007_test_notification_job_indexes.js";
import * as mig008 from "../src/migrations/20261204_008_exam_integration_indexes.js";

describe("Migration Runner & Step 10 Migrations", () => {
  it("discovers all 24 migrations in deterministic order with unique IDs and checksums", async () => {
    const migrations = await loadMigrations();
    assert.equal(migrations.length, 24);

    const ids = migrations.map((m) => m.id);
    assert.equal(new Set(ids).size, 24);

    const numericCount = migrations.filter((m) => /^\d{3}_/.test(m.file)).length;
    const datedCount = migrations.filter((m) => /^\d{8}_\d{3}_/.test(m.file)).length;
    assert.equal(numericCount, 16);
    assert.equal(datedCount, 8);

    // Numeric migrations (001..015) must precede date-prefixed migrations (20261204_*)
    const firstDatedIndex = migrations.findIndex((m) => /^\d{8}_\d{3}_/.test(m.file));
    assert.equal(firstDatedIndex, 16);
    assert.equal(migrations[firstDatedIndex].id, "20261204_001_test_series_indexes");
    assert.equal(migrations[migrations.length - 1].id, "20261204_008_exam_integration_indexes");

    for (const m of migrations) {
      assert.ok(m.checksum && m.checksum.length === 16, `Missing checksum for ${m.file}`);
      assert.equal(typeof m.up, "function", `Missing up() for ${m.file}`);
    }
  });

  it("throws on duplicate migration IDs", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mig-dup-test-"));
    try {
      fs.writeFileSync(
        path.join(tempDir, "001_first.js"),
        'export const id = "dup_id"; export async function up() {}\n',
        "utf8"
      );
      fs.writeFileSync(
        path.join(tempDir, "002_second.js"),
        'export const id = "dup_id"; export async function up() {}\n',
        "utf8"
      );

      await assert.rejects(
        () => loadMigrations(tempDir),
        /Duplicate migration ID detected: dup_id/
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("supports dryRun mode on all Step 10 migrations without a live DB", async () => {
    const step10Migrations = [mig001, mig002, mig003, mig004, mig005, mig006, mig007, mig008];
    for (const mig of step10Migrations) {
      const res = await mig.up(null, { dryRun: true });
      assert.equal(res.dryRun, true, `${mig.id} did not return dryRun: true`);
      assert.ok(Array.isArray(res.collections) && res.collections.length > 0);
    }
  });

  it("performs targeted index rollback in down() and preserves _id_ and unrelated indexes", async () => {
    const readyStateDesc = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");
    const origNotifCollection = tbl_test_notification_job.collection;
    const origExamCollection = tbl_assessment_integration_mapping.collection;

    const droppedNotif = [];
    const droppedExam = [];

    try {
      Object.defineProperty(mongoose.connection, "readyState", {
        configurable: true,
        get: () => 1,
      });

      Object.defineProperty(tbl_test_notification_job, "collection", {
        configurable: true,
        value: {
          indexes: async () => [
            { name: "_id_" },
            { name: "idempotency_key_1" },
            { name: "status_1_scheduled_for_1" },
            { name: "schedule_id_1_schedule_version_1_status_1" },
            { name: "custom_unrelated_idx" },
          ],
          dropIndex: async (name) => {
            droppedNotif.push(name);
          },
        },
      });

      Object.defineProperty(tbl_assessment_integration_mapping, "collection", {
        configurable: true,
        value: {
          indexes: async () => [
            { name: "_id_" },
            { name: "attempt_id_1" },
            { name: "student_id_1_source_type_1_source_id_1" },
            { name: "custom_unrelated_idx" },
          ],
          dropIndex: async (name) => {
            droppedExam.push(name);
          },
        },
      });

      const res007 = await mig007.down();
      assert.equal(res007.dropped, 3);
      assert.deepEqual(droppedNotif.sort(), [
        "idempotency_key_1",
        "schedule_id_1_schedule_version_1_status_1",
        "status_1_scheduled_for_1",
      ]);

      const res008 = await mig008.down();
      assert.equal(res008.dropped, 2);
      assert.deepEqual(droppedExam.sort(), [
        "attempt_id_1",
        "student_id_1_source_type_1_source_id_1",
      ]);
    } finally {
      if (readyStateDesc) {
        Object.defineProperty(mongoose.connection, "readyState", readyStateDesc);
      }
      Object.defineProperty(tbl_test_notification_job, "collection", {
        configurable: true,
        value: origNotifCollection,
      });
      Object.defineProperty(tbl_assessment_integration_mapping, "collection", {
        configurable: true,
        value: origExamCollection,
      });
    }
  });
});
