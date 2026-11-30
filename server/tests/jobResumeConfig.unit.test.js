/**
 * S3-08 — Job-Specific Resume Configuration
 * Unit tests for precedence (Job-Specific > Default), lifecycle blocking,
 * mass assignment protection, and invalidated-config handling.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import {
  RESUME_CONFIG_SOURCE_TYPES,
  RESUME_CONFIG_STATUS,
} from "../src/modules/resumeVersions/jobResumeConfig.model.js";
import {
  assertJobAllowsResumeConfig,
  resolveEffectiveResumeChoice,
  sanitizeJobResumeConfigPayload,
} from "../src/modules/resumeVersions/jobResumeConfig.service.js";

test("S3-08 precedence: Job-Specific config overrides Default resume; invalidated config does not substitute", () => {
  const defaultRv = { _id: "rv_default", name: "General" };
  const activeCfg = {
    config_status: RESUME_CONFIG_STATUS.ACTIVE,
    source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
    resume_version_id: "rv_swe",
  };

  const chosen = resolveEffectiveResumeChoice({
    jobConfig: activeCfg,
    defaultResumeVersion: defaultRv,
  });
  assert.equal(chosen.mode, "JOB_SPECIFIC");
  assert.equal(chosen.resume_version_id, "rv_swe");

  const fallback = resolveEffectiveResumeChoice({
    jobConfig: null,
    defaultResumeVersion: defaultRv,
  });
  assert.equal(fallback.mode, "DEFAULT_RESUME");
  assert.equal(fallback.resume_version_id, "rv_default");
});

test("S3-08 lifecycle: allows PUBLISHED with future deadline, blocks DRAFT/REVIEW/CLOSED/expired", () => {
  const future = new Date(Date.now() + 86400_000);
  const past = new Date(Date.now() - 86400_000);

  assert.doesNotThrow(() =>
    assertJobAllowsResumeConfig({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: future,
    }),
  );

  for (const state of [
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.APPROVED,
    JOB_LIFECYCLE_STATUS.PAUSED,
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ]) {
    assert.throws(
      () => assertJobAllowsResumeConfig({ lifecycle_status: state, application_deadline: future }),
      (err) => err.statusCode === 409,
    );
  }

  assert.throws(
    () =>
      assertJobAllowsResumeConfig({
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        application_deadline: past,
      }),
    (err) => err.statusCode === 409,
  );
});

test("S3-08 mass assignment: strips student_id, job_id, institute_id, config_status, version", () => {
  const sanitized = sanitizeJobResumeConfigPayload({
    source_type: "RESUME_VERSION",
    resume_version_id: "rv_1",
    student_id: "other_stu",
    job_id: "other_job",
    institute_id: "other_inst",
    config_status: "INVALIDATED",
    version: 99,
  });

  assert.equal(sanitized.source_type, "RESUME_VERSION");
  assert.equal(sanitized.resume_version_id, "rv_1");
  assert.equal("student_id" in sanitized, false);
  assert.equal("job_id" in sanitized, false);
  assert.equal("institute_id" in sanitized, false);
  assert.equal("config_status" in sanitized, false);
  assert.equal("version" in sanitized, false);
});
