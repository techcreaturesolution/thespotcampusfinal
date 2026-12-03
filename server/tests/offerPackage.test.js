import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  calculatePackageBreakdown,
  getOfferPackage,
  reorderOfferPackageComponents,
  upsertOfferPackage,
} from "../src/modules/offer/offerPackage.service.js";
import {
  OFFER_STATUS,
  PACKAGE_COMPONENT_CLASS,
  PACKAGE_FREQUENCY,
} from "../src/utils/constants.js";

const origOfferFindById = tbl_offer.findById;
const origTpoFindById = tbl_tpo.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_offer.findById = origOfferFindById;
  tbl_tpo.findById = origTpoFindById;
  tbl_audit_log.create = origAuditCreate;
});

describe("S8-02 Package Breakdown Engine, Precision, Lifecycle & Security", () => {
  it("calculates exact fixed, variable, bonus, non-CTC, and monthly×12 totals without float drift", () => {
    const pkg = calculatePackageBreakdown(
      {
        currency: "INR",
        pay_period: "ANNUAL",
        total_ctc: 1000000,
        components: [
          {
            name: "Basic Salary",
            component_type: PACKAGE_COMPONENT_CLASS.FIXED,
            amount: 33333.33,
            frequency: PACKAGE_FREQUENCY.MONTHLY,
            order: 1,
          },
          {
            name: "HRA & Allowances",
            component_type: PACKAGE_COMPONENT_CLASS.FIXED,
            amount: 400000.04,
            frequency: PACKAGE_FREQUENCY.ANNUAL,
            order: 2,
          },
          {
            name: "Performance Bonus",
            component_type: PACKAGE_COMPONENT_CLASS.VARIABLE,
            amount: 150000,
            frequency: PACKAGE_FREQUENCY.ANNUAL,
            order: 3,
          },
          {
            name: "Joining Bonus",
            component_type: PACKAGE_COMPONENT_CLASS.BONUS,
            amount: 50000,
            frequency: PACKAGE_FREQUENCY.ONE_TIME,
            order: 4,
          },
          {
            name: "Health Insurance (Non-CTC)",
            component_type: PACKAGE_COMPONENT_CLASS.OTHER,
            amount: 25000,
            frequency: PACKAGE_FREQUENCY.ANNUAL,
            included_in_ctc: false,
            order: 5,
          },
        ],
      },
      { currency: "INR" },
    );

    assert.equal(pkg.fixed_ctc, 800000);
    assert.equal(pkg.variable_ctc, 150000);
    assert.equal(pkg.joining_bonus, 50000);
    assert.equal(pkg.total_ctc, 1000000);
    assert.equal(pkg.non_ctc_benefits, 25000);
    assert.equal(pkg.components[0].annualized_amount, 399999.96);
  });

  it("rejects mismatched declared CTC, duplicate components, negative amounts, excessive precision, and currency mismatch", () => {
    assert.throws(
      () =>
        calculatePackageBreakdown({
          total_ctc: 1000000,
          components: [{ name: "Basic", amount: 800000 }],
        }),
      /does not match sum/,
    );

    assert.throws(
      () =>
        calculatePackageBreakdown({
          components: [
            { name: "Basic", amount: 400000 },
            { name: "basic", amount: 100000 },
          ],
        }),
      /Duplicate/,
    );

    assert.throws(
      () => calculatePackageBreakdown({ components: [{ name: "Basic", amount: -100 }] }),
      /non-negative/,
    );

    assert.throws(
      () => calculatePackageBreakdown({ components: [{ name: "Basic", amount: 100.123 }] }),
      /2 decimal places/,
    );

    assert.throws(
      () =>
        calculatePackageBreakdown(
          { currency: "USD", components: [{ name: "Basic", amount: 50000 }] },
          { currency: "INR" },
        ),
      /must match offer currency/,
    );
  });

  it("supports upsert, reorder, optimistic concurrency, lifecycle locking, student privacy, and tenant isolation", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const offerId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();
    const tpoActor = { userId: String(tpoId), role: "TPO", instituteId: String(instA) };

    const offerDoc = {
      _id: offerId,
      institute_id: instA,
      company_id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      offer_number: "OFF-2026-000001",
      status: OFFER_STATUS.DRAFT,
      currency: "INR",
      offer_version: 1,
      package_configured: false,
      package_breakdown: null,
      offer_snapshot: { compensation: {} },
      async save() {
        return this;
      },
    };

    tbl_offer.findById = async () => offerDoc;
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    tbl_audit_log.create = async (doc) => doc;

    // 1. Upsert package on DRAFT offer
    const saved = await upsertOfferPackage(
      offerId,
      {
        currency: "INR",
        pay_period: "ANNUAL",
        expected_version: 1,
        components: [
          { name: "Basic", component_type: "FIXED", amount: 500000, order: 1 },
          { name: "HRA", component_type: "FIXED", amount: 300000, order: 2 },
          { name: "Bonus", component_type: "VARIABLE", amount: 200000, order: 3 },
        ],
      },
      tpoActor,
    );
    assert.equal(saved.package.total_ctc, 1000000);
    assert.equal(offerDoc.ctc, 1000000);
    assert.equal(offerDoc.offer_snapshot.package_breakdown.total_ctc, 1000000);
    assert.equal(offerDoc.offer_version, 2);

    // 2. Optimistic concurrency conflict
    await assert.rejects(
      () =>
        upsertOfferPackage(
          offerId,
          { expected_version: 1, components: [{ name: "Basic", amount: 500000 }] },
          tpoActor,
        ),
      (err) => err.statusCode === 409,
    );

    // 3. Reorder components
    const reordered = await reorderOfferPackageComponents(
      offerId,
      { ordered_names: ["HRA", "Basic", "Bonus"] },
      tpoActor,
    );
    assert.equal(reordered.package.components[0].name, "HRA");
    assert.equal(reordered.package.components[0].order, 1);

    // 4. Student blocked from DRAFT package (403)
    await assert.rejects(
      () => getOfferPackage(offerId, { userId: String(studentId), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    // 5. Cross-institute TPO blocked (403)
    tbl_tpo.findById = async () => ({ _id: new mongoose.Types.ObjectId(), institute_id: instB });
    await assert.rejects(
      () =>
        getOfferPackage(offerId, {
          userId: String(new mongoose.Types.ObjectId()),
          role: "TPO",
          instituteId: String(instB),
        }),
      (err) => err.statusCode === 403,
    );

    // 6. Locked/SENT offer rejects modifications (409) but allows owning student read (200)
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    offerDoc.status = OFFER_STATUS.SENT;
    await assert.rejects(
      () =>
        upsertOfferPackage(
          offerId,
          { components: [{ name: "Basic", amount: 900000 }] },
          tpoActor,
        ),
      (err) => err.statusCode === 409 && err.code === "OFFER_LOCKED",
    );

    const studentView = await getOfferPackage(offerId, {
      userId: String(studentId),
      role: "Student",
    });
    assert.equal(studentView.package.total_ctc, 1000000);
    assert.equal(studentView.offer_version, undefined);
  });
});
