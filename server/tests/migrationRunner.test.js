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
import * as mig009 from "../src/migrations/20261207_001_coding_problem_library_indexes.js";
import * as mig010 from "../src/migrations/20261207_002_coding_classification_indexes.js";
import * as mig011 from "../src/migrations/20261207_003_coding_drafts_indexes.js";
import * as mig012 from "../src/migrations/20261207_004_coding_language_config_indexes.js";
import * as mig013 from "../src/migrations/20261207_005_coding_execution_jobs_indexes.js";
import * as mig014 from "../src/migrations/20261207_006_coding_evaluation_indexes.js";
import * as mig015 from "../src/migrations/20261207_007_coding_hidden_audit_indexes.js";
import * as mig016 from "../src/migrations/20261207_008_coding_submission_management_indexes.js";
import * as mig017 from "../src/migrations/20261207_009_training_program_management_indexes.js";
import * as mig018 from "../src/migrations/20261207_010_trainer_management_indexes.js";
import * as mig019 from "../src/migrations/20261207_011_training_attendance_indexes.js";
import * as mig020 from "../src/migrations/20261207_012_training_assignment_indexes.js";
import * as mig021 from "../src/migrations/20261207_013_training_assessment_indexes.js";
import * as mig022 from "../src/migrations/20261207_014_training_certificate_indexes.js";
import * as mig023 from "../src/migrations/20261207_015_training_completion_indexes.js";
import * as mig024 from "../src/migrations/20261207_016_training_calendar_indexes.js";
import * as mig025 from "../src/migrations/20261208_001_training_reminder_worker_indexes.js";
import * as mig026 from "../src/migrations/20261208_002_readiness_score_indexes.js";
import * as mig027 from "../src/migrations/20261208_003_readiness_score_components.js";
import * as mig028 from "../src/migrations/20261208_004_academic_performance_indexes.js";
import * as mig029 from "../src/migrations/20261208_005_skill_gap_analysis_indexes.js";
import * as mig030 from "../src/migrations/20261208_006_improvement_recommendations_indexes.js";

describe("Migration Runner & Step 10 Migrations", () => {
  it("discovers all 46 migrations in deterministic order with unique IDs and checksums", async () => {
    const migrations = await loadMigrations();
    assert.equal(migrations.length, 46);

    const ids = migrations.map((m) => m.id);
    assert.equal(new Set(ids).size, 46);

    const numericCount = migrations.filter((m) => /^\d{3}_/.test(m.file)).length;
    const datedCount = migrations.filter((m) => /^\d{8}_\d{3}_/.test(m.file)).length;
    assert.equal(numericCount, 16);
    assert.equal(datedCount, 30);

    // Numeric migrations (001..015) must precede date-prefixed migrations (20261204_* / 20261207_*)
    const firstDatedIndex = migrations.findIndex((m) => /^\d{8}_\d{3}_/.test(m.file));
    assert.equal(firstDatedIndex, 16);
    assert.equal(migrations[firstDatedIndex].id, "20261204_001_test_series_indexes");
    assert.equal(migrations[migrations.length - 1].id, "20261208_006_improvement_recommendations_indexes");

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

  it("supports dryRun mode on all Step 10 & Step 11 migrations without a live DB", async () => {
    const stepMigrations = [mig001, mig002, mig003, mig004, mig005, mig006, mig007, mig008, mig009, mig010, mig011, mig012, mig013, mig014, mig015, mig016, mig017, mig018, mig019, mig020, mig021, mig022, mig023, mig024, mig025, mig026];
    for (const mig of stepMigrations) {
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
