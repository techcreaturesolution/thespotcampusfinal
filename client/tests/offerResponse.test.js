import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  canStudentRespondToLetter,
  OFFER_DECLINE_REASON_OPTIONS,
} from "../src/utils/offerLetter.js";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("S8-04 Client Offer Accept / Decline UX", () => {
  it("enforces deadline expiry and provides decline reason options", () => {
    assert.equal(OFFER_DECLINE_REASON_OPTIONS.length, 6);
    assert.equal(canStudentRespondToLetter("ISSUED", "2099-01-01T00:00:00Z"), true);
    assert.equal(canStudentRespondToLetter("ISSUED", "2020-01-01T00:00:00Z"), false);
    assert.equal(canStudentRespondToLetter("ACCEPTED", "2099-01-01T00:00:00Z"), false);
  });

  it("wires /accept, /decline, /response, and confirmation modals in StudentOffersPage", () => {
    const pageSrc = fs.readFileSync(
      path.join(SRC_ROOT, "student/pages/StudentOffersPage.jsx"),
      "utf8",
    );
    assert.match(pageSrc, /\/offers\/\$\{offerId\}\/accept/);
    assert.match(pageSrc, /\/offers\/\$\{offerId\}\/decline/);
    assert.match(pageSrc, /\/offers\/\$\{offerId\}\/response/);
    assert.match(pageSrc, /Confirm Offer Acceptance/);
    assert.match(pageSrc, /Confirm Offer Decline/);
    assert.match(pageSrc, /idempotency_key/);
  });
});
