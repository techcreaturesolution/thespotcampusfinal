import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function readClient(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Step 8 Gap Completion — Frontend Wiring & Route Audit", () => {
  test("1. DreamCompanyPolicyPage uses /placement-policy (no /dream-company-policy) and supports Edit", () => {
    const src = readClient("src/tpo/pages/DreamCompanyPolicyPage.jsx");
    assert.doesNotMatch(src, /\/dream-company-policy/);
    assert.match(src, /\/placement-policy/);
    assert.match(src, /\/placement-policy\/\$\{editingPolicyId\}/);
    assert.match(src, /Save Policy Update/);
  });

  test("2. MultipleOffersManagementPage is wired at /multiple-offers and integrates TPO APIs", () => {
    const src = readClient("src/tpo/pages/MultipleOffersManagementPage.jsx");
    assert.match(src, /\/offers\/tpo\/multiple/);
    assert.match(src, /resolve-conflict/);

    const appSrc = readClient("src/App.jsx");
    assert.match(appSrc, /MultipleOffersManagementPage/);
    assert.match(appSrc, /"multiple-offers"/);
  });

  test("3. OfferLetterModal supports letter templates and withdrawal", () => {
    const src = readClient("src/common/components/OfferLetterModal.jsx");
    assert.match(src, /\/offers\/letter-templates/);
    assert.match(src, /template_id/);
    assert.match(src, /\/letter\/withdraw/);
  });

  test("4. PlacementsDashboardPage exposes full verification lifecycle and Create Placement modal", () => {
    const src = readClient("src/tpo/pages/PlacementsDashboardPage.jsx");
    assert.match(src, /"reject"/);
    assert.match(src, /"request-correction"/);
    assert.match(src, /"resubmit-verification"/);
    assert.match(src, /"revoke-verification"/);
    assert.match(src, /\+ Create Placement Record/);
    assert.match(src, /\/offers\/\$\{selectedOfferId\}\/placement/);
  });

  test("5. OffersManagementPage has History link and DashboardLayout has Step 8 navigation", () => {
    const offersSrc = readClient("src/tpo/pages/OffersManagementPage.jsx");
    assert.match(offersSrc, /\/dashboard\/offers\/\$\{offer\._id\}\/history/);

    const layoutSrc = readClient("src/common/pages/DashboardLayout.jsx");
    assert.match(layoutSrc, /\/dashboard\/multiple-offers/);
    assert.match(layoutSrc, /\/dashboard\/joining-status/);
    assert.match(layoutSrc, /\/dashboard\/dream-company-policy/);
    assert.match(layoutSrc, /\/dashboard\/placements/);
    assert.match(layoutSrc, /\/dashboard\/student\/offers/);
    assert.match(layoutSrc, /\/dashboard\/student\/joining/);
    assert.match(layoutSrc, /\/dashboard\/student\/placement/);
  });
});
