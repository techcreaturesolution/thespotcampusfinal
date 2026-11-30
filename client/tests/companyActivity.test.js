import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ACTIVITY_CATEGORIES,
  formatCompanyActivityMessage,
} from "../src/utils/companyActivityFormatting.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-05 companyActivityFormatting renders safe human-readable timeline messages", () => {
  assert.ok(ACTIVITY_CATEGORIES.some((c) => c.value === "PRIMARY_RECRUITER"));
  const msg = formatCompanyActivityMessage({
    event_type: "PRIMARY_RECRUITER_CHANGED",
    actor: { name: "Acme Corp", role: "Company" },
    metadata: { current: { reason: "Fall drive lead" } },
  });
  assert.match(msg, /Acme Corp/);
  assert.match(msg, /Fall drive lead/);
  assert.equal(msg.includes("/api/"), false);
});

test("S2-05 timeline component, routing, sidebar, and admin integration are wired cleanly", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/common/pages/DashboardLayout.jsx"), "utf8");
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const timelineSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/CompanyActivityTimeline.jsx"),
    "utf8",
  );
  const pageSrc = fs.readFileSync(
    path.join(ROOT, "src/company/pages/CompanyActivityPage.jsx"),
    "utf8",
  );

  assert.match(appSrc, /company\/activity/);
  assert.match(layoutSrc, /\/dashboard\/company\/activity/);
  assert.match(manageSrc, /CompanyActivityTimeline/);
  assert.match(manageSrc, /Activity Timeline/);
  assert.match(timelineSrc, /\/companies\/\$\{companyId\}\/activities/);
  assert.match(timelineSrc, /nextCursor/);
  assert.match(pageSrc, /CompanyActivityTimeline/);

  for (const src of [timelineSrc, pageSrc]) {
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(src), false);
  }
});
