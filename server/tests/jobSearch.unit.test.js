/**
 * S3-12 — Job and Internship Search/Filtering
 * Unit tests for keyword normalization, regex escaping, multi-value filters,
 * sort whitelist, pagination bounds, operator injection rejection, and Mongo filter composition.
 */

import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  MAX_JOB_LIMIT,
  MAX_JOB_SEARCH_LENGTH,
  buildActiveCompanyNameQuery,
  buildStudentJobSearchMongoFilter,
  escapeRegex,
  normalizeSearchKeyword,
  scoreJobRelevance,
  validateAndParseJobSearchQuery,
} from "../src/modules/job/jobSearch.service.js";

test("S3-12 normalization & regex safety: trims, collapses spaces, caps length, and escapes regex", () => {
  assert.equal(normalizeSearchKeyword("   React   Developer   "), "React Developer");
  assert.equal(normalizeSearchKeyword("   ").length, 0);
  assert.equal(normalizeSearchKeyword("a".repeat(250)).length, MAX_JOB_SEARCH_LENGTH);
  assert.equal(escapeRegex("C++ (Node.js)?.*"), "C\\+\\+ \\(Node\\.js\\)\\?\\.\\*");
});

test("S3-12 validation: supports multi-value filters, enforces sort whitelist & pagination bounds", () => {
  const parsed = validateAndParseJobSearchQuery({
    keyword: "  react  ",
    job_type: "Full-Time,Internship",
    work_mode: "Remote,Hybrid",
    location: "Ahmedabad,Gandhinagar",
    skills: "React,Node.js",
    min_stipend: "10000",
    max_stipend: "25000",
    sort: "deadline",
    page: "2",
    limit: "100",
  });

  assert.equal(parsed.keyword, "react");
  assert.deepEqual(parsed.jobTypes, ["Full-Time", "Internship"]);
  assert.deepEqual(parsed.workModes, ["Remote", "Hybrid"]);
  assert.deepEqual(parsed.locations, ["Ahmedabad", "Gandhinagar"]);
  assert.deepEqual(parsed.skills, ["React", "Node.js"]);
  assert.equal(parsed.minStipend, 10000);
  assert.equal(parsed.maxStipend, 25000);
  assert.equal(parsed.sortKey, "deadline");
  assert.equal(parsed.page, 2);
  assert.equal(parsed.limit, MAX_JOB_LIMIT);

  // Invalid inputs rejected with 400
  for (const badQuery of [
    { sort: "password" },
    { sort: "$where" },
    { page: "0" },
    { page: "-1" },
    { limit: "0" },
    { job_type: "HackerType" },
    { work_mode: "Mars" },
    { company_id: "not-an-id" },
    { min_stipend: "20000", max_stipend: "5000" },
    { $where: "1==1" },
    { location: { $ne: "" } },
  ]) {
    assert.throws(
      () => validateAndParseJobSearchQuery(badQuery),
      (err) => err.statusCode === 400,
    );
  }
});

test("S3-12 Mongo filter composition: enforces visibility, tenant scope, AND across categories, OR within", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const parsed = validateAndParseJobSearchQuery({
    keyword: "React",
    job_type: "Internship",
    location: "Ahmedabad,Gandhinagar",
    skills: "React,Node.js",
    work_mode: "Hybrid",
  });

  const filter = buildStudentJobSearchMongoFilter(parsed, {
    studentCollegeId: collegeId,
    studentInstituteId: collegeId,
    matchingCompanyIds: [companyId],
  });

  assert.ok(Array.isArray(filter.$and));
  // 3 base visibility/tenant conditions + keyword + job_type + work_mode + location + skills = 8
  assert.equal(filter.$and.length, 8);

  // Empty student scope never matches all records
  const emptyScopeFilter = buildStudentJobSearchMongoFilter(parsed, {});
  assert.deepEqual(emptyScopeFilter.$and[0], { _id: null });

  const companyQuery = buildActiveCompanyNameQuery("Tech");
  assert.ok(companyQuery.company_name instanceof RegExp);
  assert.ok(
    scoreJobRelevance({ job_title: "React", job_skills: "React" }, "React") >
      scoreJobRelevance({ job_title: "Backend", job_skills: "React" }, "React"),
  );
});
