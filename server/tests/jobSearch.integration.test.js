/**
 * S3-12 — Job and Internship Search/Filtering
 * Integration & Security tests for getJobs controller:
 * server-side pagination, publication visibility filtering, empty results, and error handling.
 */

import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import { getJobs } from "../src/modules/job/job.controller.js";
import { COMPANY_MASTER_STATUS, JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";

function createMockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

test("S3-12 integration: getJobs executes server-side pagination, enforces visibility, and handles empty results", async (t) => {
  const studentId = new mongoose.Types.ObjectId();
  const collegeId = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();

  const origStudentFindById = tbl_student.findById;
  const origAppFind = tbl_application.find;
  const origCompanyFind = tbl_company.find;
  const origJobFind = tbl_jobpost.find;
  const origJobCount = tbl_jobpost.countDocuments;

  t.after(() => {
    tbl_student.findById = origStudentFindById;
    tbl_application.find = origAppFind;
    tbl_company.find = origCompanyFind;
    tbl_jobpost.find = origJobFind;
    tbl_jobpost.countDocuments = origJobCount;
  });

  tbl_student.findById = () => ({
    select: () => ({
      lean: async () => ({ _id: studentId, college_id: collegeId, institute_id: collegeId }),
    }),
  });
  tbl_application.find = () => ({
    select: () => ({
      lean: async () => [],
    }),
  });
  tbl_company.find = () => ({
    select: () => ({
      lean: async () => [],
    }),
  });

  let capturedSkip = null;
  let capturedLimit = null;
  const mockDocs = [
    {
      _id: jobId,
      job_title: "React Intern",
      job_type: "Internship",
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: new Date(Date.now() + 5 * 86400_000),
      job_company_id: { company_name: "TechCorp", lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
      toObject() {
        return { ...this };
      },
    },
    {
      _id: new mongoose.Types.ObjectId(),
      job_title: "Suspended Co Role",
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: new Date(Date.now() + 5 * 86400_000),
      job_company_id: { company_name: "BadCorp", lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED },
      toObject() {
        return { ...this };
      },
    },
  ];

  tbl_jobpost.find = () => ({
    populate: () => ({
      populate: () => ({
        sort: () => ({
          skip: (s) => {
            capturedSkip = s;
            return {
              limit: async (l) => {
                capturedLimit = l;
                return mockDocs;
              },
            };
          },
        }),
      }),
    }),
  });
  tbl_jobpost.countDocuments = async () => 25;

  const res = createMockRes();
  await getJobs(
    {
      user: { userId: String(studentId), role: "Student" },
      query: { keyword: "React", job_type: "Internship", sort: "relevance", page: "2", limit: "10" },
    },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(capturedSkip, 10);
  assert.equal(capturedLimit, 10);
  assert.equal(res.body.page, 2);
  assert.equal(res.body.limit, 10);
  assert.equal(res.body.total, 25);
  assert.equal(res.body.totalPages, 3);
  assert.equal(res.body.hasNext, true);
  assert.equal(res.body.hasPrevious, true);
  // Suspended company record filtered out by isJobPubliclyDiscoverable
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].job_title, "React Intern");

  // Empty result returns 200 with empty array
  tbl_jobpost.find = () => ({
    populate: () => ({
      populate: () => ({
        sort: () => ({
          skip: () => ({ limit: async () => [] }),
        }),
      }),
    }),
  });
  tbl_jobpost.countDocuments = async () => 0;

  const emptyRes = createMockRes();
  await getJobs({ user: { userId: String(studentId), role: "Student" }, query: {} }, emptyRes);
  assert.equal(emptyRes.statusCode, 200);
  assert.deepEqual(emptyRes.body.items, []);
  assert.equal(emptyRes.body.total, 0);

  // Invalid sort rejected with 400
  const badRes = createMockRes();
  await getJobs(
    { user: { userId: String(studentId), role: "Student" }, query: { sort: "__proto__" } },
    badRes,
  );
  assert.equal(badRes.statusCode, 400);
});
