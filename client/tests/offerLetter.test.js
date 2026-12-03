import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  canStudentRespondToLetter,
  getOfferLetterStatusMeta,
} from "../src/utils/offerLetter.js";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("S8-03 Client Offer Letter Management & Student Portal", () => {
  it("evaluates student response eligibility and status badges", () => {
    assert.equal(canStudentRespondToLetter("ISSUED"), true);
    assert.equal(canStudentRespondToLetter("VIEWED"), true);
    assert.equal(canStudentRespondToLetter("DRAFT"), false);
    assert.equal(canStudentRespondToLetter("ACCEPTED"), false);
    assert.equal(getOfferLetterStatusMeta("ISSUED").label, "Issued");
  });

  it("wires OfferLetterModal, StudentOffersPage, OffersManagementPage, and RoleGuard route", () => {
    const modalSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/OfferLetterModal.jsx"),
      "utf8",
    );
    assert.match(modalSrc, /\/letter\/preview/);
    assert.match(modalSrc, /\/letter\/generate/);
    assert.match(modalSrc, /\/letter\/issue/);
    assert.match(modalSrc, /\/offers\/letters\/\$\{letter\._id\}\/download/);

    const studentSrc = fs.readFileSync(
      path.join(SRC_ROOT, "student/pages/StudentOffersPage.jsx"),
      "utf8",
    );
    assert.match(studentSrc, /\/accept/);
    assert.match(studentSrc, /\/decline/);
    assert.match(studentSrc, /Accept Offer/);
    assert.match(studentSrc, /Decline Offer/);

    const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");
    assert.match(appSrc, /student\/offers\/:offerId\?.*RoleGuard/);
  });
});
