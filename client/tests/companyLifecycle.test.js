import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { formatCompanyActivityMessage } from "../src/utils/companyActivityFormatting.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-08 activity formatter renders company lifecycle events cleanly", () => {
  const msg = formatCompanyActivityMessage({
    event_type: "COMPANY_SUSPENDED",
    actor: { name: "Platform Admin", role: "Admin" },
    metadata: { current: { reason: "Compliance check" } },
  });
  assert.match(msg, /suspended/i);
  assert.match(msg, /Compliance check/);

  const restMsg = formatCompanyActivityMessage({
    event_type: "COMPANY_RESTORED",
    actor: { name: "Platform Admin", role: "Admin" },
    metadata: { current: { reason: "Verified documentation" } },
  });
  assert.match(restMsg, /restored/i);
  assert.match(restMsg, /Inactive/);
});

test("S2-08 CompanyLifecycleModal and ManageCompany integration are wired cleanly without college_id", () => {
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/CompanyLifecycleModal.jsx"),
    "utf8",
  );

  assert.match(manageSrc, /CompanyLifecycleModal/);
  assert.match(manageSrc, /Lifecycle & History/);
  assert.match(manageSrc, /Restore Archived Company/);
  assert.match(modalSrc, /\/companies\/\$\{companyId\}\/lifecycle/);
  assert.match(modalSrc, /Immutable Transition History/);
  assert.match(modalSrc, /expected_version/);

  assert.equal(/\bcollege_?id\b/i.test(modalSrc), false);
});
