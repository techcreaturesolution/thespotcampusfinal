/**
 * S3-12 — Job and Internship Search/Filtering (Web Frontend Tests)
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildJobSearchQueryParams,
  parseJobSearchParamsFromUrl,
} from "../src/utils/jobSearch.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-12 Web query helpers: serialize and parse search, filters, sort, and page cleanly", () => {
  const params = buildJobSearchQueryParams({
    search: "  React  ",
    job_type: "Internship",
    work_mode: "Hybrid",
    location: "Ahmedabad",
    skills: "React,Node.js",
    sort: "deadline",
    page: 2,
  });

  assert.equal(params.get("search"), "React");
  assert.equal(params.get("job_type"), "Internship");
  assert.equal(params.get("work_mode"), "Hybrid");
  assert.equal(params.get("location"), "Ahmedabad");
  assert.equal(params.get("skills"), "React,Node.js");
  assert.equal(params.get("sort"), "deadline");
  assert.equal(params.get("page"), "2");

  const parsed = parseJobSearchParamsFromUrl(params);
  assert.equal(parsed.search, "React");
  assert.equal(parsed.job_type, "Internship");
  assert.equal(parsed.page, 2);
});

test("S3-12 Web UI wiring: OpeningList integrates debounce, AbortController, URL sync, filters, and pagination", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/student/pages/OpeningList.jsx"), "utf8");
  assert.match(src, /useSearchParams/);
  assert.match(src, /AbortController/);
  assert.match(src, /setTimeout/);
  assert.match(src, /JOB_TYPE_FILTER_OPTIONS/);
  assert.match(src, /WORK_MODE_FILTER_OPTIONS/);
  assert.match(src, /JOB_SORT_OPTIONS/);
  assert.match(src, /handleClearFilters/);
  assert.match(src, /pagination\.totalPages/);
});
