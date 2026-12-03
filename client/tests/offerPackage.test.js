import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  COMPONENT_TYPE_OPTIONS,
  computePackagePreview,
  FREQUENCY_OPTIONS,
  validatePackageComponents,
} from "../src/utils/offerPackage.js";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("S8-02 Client Offer Package Breakdown UI", () => {
  it("computes minor-unit preview totals and validates package components", () => {
    assert.equal(COMPONENT_TYPE_OPTIONS.length, 5);
    assert.equal(FREQUENCY_OPTIONS.length, 3);

    assert.equal(validatePackageComponents([]).valid, false);
    assert.equal(
      validatePackageComponents([
        { name: "Basic", amount: 1000 },
        { name: "basic", amount: 500 },
      ]).valid,
      false,
    );

    const preview = computePackagePreview([
      { name: "Basic", component_type: "FIXED", amount: 50000, frequency: "MONTHLY", included_in_ctc: true },
      { name: "Bonus", component_type: "VARIABLE", amount: 100000, frequency: "ANNUAL", included_in_ctc: true },
      { name: "Perk", component_type: "OTHER", amount: 25000, frequency: "ANNUAL", included_in_ctc: false },
    ]);
    assert.equal(preview.fixedCtc, 600000);
    assert.equal(preview.variableCtc, 100000);
    assert.equal(preview.totalCtc, 700000);
    assert.equal(preview.nonCtcBenefits, 25000);
  });

  it("wires OfferPackageEditorModal and locked state into OffersManagementPage", () => {
    const modalSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/OfferPackageEditorModal.jsx"),
      "utf8",
    );
    assert.match(modalSrc, /\/offers\/\$\{offer\._id\}\/package/);
    assert.match(modalSrc, /Financial terms are locked/);

    const pageSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/OffersManagementPage.jsx"),
      "utf8",
    );
    assert.match(pageSrc, /OfferPackageEditorModal/);
  });
});
