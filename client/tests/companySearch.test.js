import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildCompanyFilterChips,
  buildCompanySearchQueryParams,
  DEFAULT_COMPANY_SEARCH_FILTERS,
} from "../src/utils/companyValidation.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-09 buildCompanySearchQueryParams serializes active filters cleanly and trims search whitespace", () => {
  const params = buildCompanySearchQueryParams(
    {
      ...DEFAULT_COMPANY_SEARCH_FILTERS,
      search: "  acme labs  ",
      company_type: "Startup",
      lifecycle_status: "Active",
      has_recruiter: "true",
      followup_status: "OVERDUE",
      sort: "a-z",
    },
    2,
    25,
  );

  assert.equal(params.get("search"), "acme labs");
  assert.equal(params.get("company_type"), "Startup");
  assert.equal(params.get("lifecycle_status"), "Active");
  assert.equal(params.get("has_recruiter"), "true");
  assert.equal(params.get("followup_status"), "OVERDUE");
  assert.equal(params.get("sort"), "a-z");
  assert.equal(params.get("page"), "2");
  assert.equal(params.get("limit"), "25");
  assert.equal(params.get("include_facets"), "true");
});

test("S2-09 buildCompanyFilterChips generates removable chips for active filters", () => {
  const chips = buildCompanyFilterChips({
    ...DEFAULT_COMPANY_SEARCH_FILTERS,
    search: "Acme",
    industry: "IT",
    has_hiring_history: "true",
  });
  assert.deepEqual(
    chips.map((c) => c.key),
    ["search", "industry", "has_hiring_history"],
  );
});

test("S2-09 ManageCompany includes debounce, abort cancellation, facets, filter chips, and zero college_id", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  assert.match(src, /AbortController/);
  assert.match(src, /latestReqSeqRef/);
  assert.match(src, /Lifecycle Facets:/);
  assert.match(src, /Clear All/);
  assert.equal(/\bcollege_?id\b/i.test(src), false);
});
