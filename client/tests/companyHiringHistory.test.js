import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  groupHiringHistoryByYear,
  validateCorrectionForm,
  validateHiringHistoryForm,
} from "../src/utils/companyHiringHistoryValidation.js";
import {
  ACTIVITY_CATEGORIES,
  formatCompanyActivityMessage,
} from "../src/utils/companyActivityFormatting.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-07 groupHiringHistoryByYear orders years descending and accumulates historical totals", () => {
  const groups = groupHiringHistoryByYear([
    { id: "h1", hiring_year: 2025, metrics: { joined_count: 5, selected_count: 6 } },
    { id: "h2", hiring_year: 2026, metrics: { joined_count: 8, selected_count: 9 } },
    { id: "h3", hiring_year: 2025, metrics: { joined_count: 3, selected_count: 4 } },
  ]);
  assert.deepEqual(
    groups.map((g) => ({ year: g.year, count: g.items.length, totalJoined: g.totalJoined })),
    [
      { year: 2026, count: 1, totalJoined: 8 },
      { year: 2025, count: 2, totalJoined: 8 },
    ],
  );
});

test("S2-07 form validators enforce funnel invariants, non-future dates, and mandatory correction reasons", () => {
  const now = new Date("2026-07-01T10:00:00.000Z");
  const bad = validateHiringHistoryForm(
    {
      role_title: "",
      hiring_date: "2026-08-01",
      selected_count: 5,
      offered_count: 4,
      joined_count: 6,
    },
    now,
  );
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.role_title);
  assert.ok(bad.errors.hiring_date);
  assert.ok(bad.errors.metrics);

  const ok = validateHiringHistoryForm(
    {
      role_title: "Product Engineer",
      hiring_date: "2026-06-15",
      openings_count: 5,
      applications_count: 30,
      selected_count: 5,
      offered_count: 5,
      joined_count: 4,
    },
    now,
  );
  assert.equal(ok.valid, true);

  const badCorr = validateCorrectionForm({ reason: "abc", selected_count: 1, offered_count: 1, joined_count: 1 });
  assert.equal(badCorr.valid, false);
  assert.ok(badCorr.errors.reason);
});

test("S2-07 activity formatting renders HIRING_HISTORY events cleanly", () => {
  assert.ok(ACTIVITY_CATEGORIES.some((c) => c.value === "HIRING_HISTORY"));
  const msg = formatCompanyActivityMessage({
    event_type: "HIRING_HISTORY_FINALIZED",
    actor: { name: "Recruiter One", role: "Recruiter" },
    metadata: { current: { role_title: "Backend Engineer", outcome: "COMPLETED" } },
  });
  assert.match(msg, /Backend Engineer/);
  assert.match(msg, /COMPLETED/);
});

test("S2-07 web components, routing, sidebar, and ManageCompany integration are wired cleanly", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/common/pages/DashboardLayout.jsx"), "utf8");
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const sectionSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/CompanyHiringHistorySection.jsx"),
    "utf8",
  );
  const pageSrc = fs.readFileSync(
    path.join(ROOT, "src/company/pages/CompanyHiringHistoryPage.jsx"),
    "utf8",
  );

  assert.match(appSrc, /company\/hiring-history/);
  assert.match(layoutSrc, /\/dashboard\/company\/hiring-history/);
  assert.match(manageSrc, /CompanyHiringHistorySection/);
  assert.match(manageSrc, /Hiring History/);
  assert.match(sectionSrc, /\/companies\/\$\{companyId\}\/hiring-history/);
  assert.match(sectionSrc, /HISTORICAL SNAPSHOT/);
  assert.match(sectionSrc, /Current Open Hiring/);
  assert.match(pageSrc, /CompanyHiringHistorySection/);

  for (const src of [sectionSrc, pageSrc]) {
    assert.equal(/\bcollege_?id\b/i.test(src), false);
  }
});
