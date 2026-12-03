import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  canManageOffers,
  OFFER_STATUS_META,
  validateOfferForm,
} from "../src/utils/offer.js";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("S8-01 Client Offer Creation & Management UI", () => {
  it("validates offer form terms and role permissions", () => {
    assert.equal(canManageOffers("TPO"), true);
    assert.equal(canManageOffers("Recruiter"), true);
    assert.equal(canManageOffers("Student"), false);
    assert.equal(canManageOffers("Evaluator"), false);

    assert.equal(validateOfferForm({ job_title: "" }).valid, false);
    assert.equal(validateOfferForm({ job_title: "SDE", ctc: -1 }).valid, false);
    assert.equal(validateOfferForm({ job_title: "SDE", ctc: 1200000 }).valid, true);
    assert.ok(OFFER_STATUS_META.DRAFT);
  });

  it("wires OfferCreateModal, OffersManagementPage, and RoleGuard /offers route", () => {
    const modalSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/OfferCreateModal.jsx"),
      "utf8",
    );
    assert.match(modalSrc, /customFetch\.post\("\/offers"/);
    assert.match(modalSrc, /customFetch\.patch\(`\/offers\/\$\{existingOffer\._id\}`/);
    assert.match(modalSrc, /DRAFT/);

    const pageSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/OffersManagementPage.jsx"),
      "utf8",
    );
    assert.match(pageSrc, /\/offers\?/);
    assert.match(pageSrc, /Edit Draft/);

    const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");
    assert.match(appSrc, /path:\s*"offers".*RoleGuard/);
  });
});
