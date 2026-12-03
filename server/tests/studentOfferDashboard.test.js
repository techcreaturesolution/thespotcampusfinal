import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_letter from "../src/modules/offer/offerLetter.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import {
  getStudentOfferDetail,
  getStudentOffersPortfolio,
} from "../src/modules/offer/multipleOffers.service.js";
import {
  JOINING_STATUS,
  OFFER_LETTER_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
} from "../src/utils/constants.js";

const originals = {
  offerFind: tbl_offer.find,
  offerFindById: tbl_offer.findById,
  letterFind: tbl_offer_letter.find,
  letterFindOne: tbl_offer_letter.findOne,
  joiningFind: tbl_joining_status.find,
  joiningFindOne: tbl_joining_status.findOne,
  placementFind: tbl_placement_record.find,
  placementFindOne: tbl_placement_record.findOne,
};

afterEach(() => {
  tbl_offer.find = originals.offerFind;
  tbl_offer.findById = originals.offerFindById;
  tbl_offer_letter.find = originals.letterFind;
  tbl_offer_letter.findOne = originals.letterFindOne;
  tbl_joining_status.find = originals.joiningFind;
  tbl_joining_status.findOne = originals.joiningFindOne;
  tbl_placement_record.find = originals.placementFind;
  tbl_placement_record.findOne = originals.placementFindOne;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S8-12 Student Offer Dashboard Aggregation & Security", () => {
  test("1. Aggregated portfolio includes Dream/Super Dream, Joining, Placement Verification, and hides DRAFT letters", async () => {
    const studentId = oid();
    const instId = oid();
    const offer1Id = oid();
    const offer2Id = oid();

    tbl_offer.find = async () => [
      {
        _id: offer1Id,
        institute_id: instId,
        student_id: studentId,
        offer_number: "OFF-2026-801",
        company_name: "Alpha SuperDream",
        job_title: "SDE-1",
        status: OFFER_STATUS.ACCEPTED,
        response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
        ctc: 2800000,
        dream_policy_evaluation: { company_type: "SUPER_DREAM" },
      },
      {
        _id: offer2Id,
        institute_id: instId,
        student_id: studentId,
        offer_number: "OFF-2026-802",
        company_name: "Beta Normal",
        job_title: "Analyst",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        ctc: 900000,
      },
    ];

    tbl_joining_status.find = async () => [
      { offer_id: offer1Id, status: JOINING_STATUS.JOINED, joining_date: new Date("2026-07-01") },
    ];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        offer_id: offer1Id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        verified: true,
        verification_remarks: "Internal TPO check note",
      },
    ];
    tbl_offer_letter.find = async () => [
      { _id: oid(), offer_id: offer1Id, status: OFFER_LETTER_STATUS.ACCEPTED },
      { _id: oid(), offer_id: offer2Id, status: OFFER_LETTER_STATUS.DRAFT },
    ];

    const portfolio = await getStudentOffersPortfolio(
      {},
      { userId: String(studentId), role: "Student" },
    );

    assert.equal(portfolio.summary.total, 2);
    assert.equal(portfolio.summary.joined, 1);
    assert.equal(portfolio.summary.placement_confirmed, 1);

    const o1 = portfolio.items.find((o) => String(o._id) === String(offer1Id));
    const o2 = portfolio.items.find((o) => String(o._id) === String(offer2Id));

    assert.equal(o1.dream_classification, "SUPER_DREAM");
    assert.equal(o1.joining_summary.status, JOINING_STATUS.JOINED);
    assert.equal(o1.placement_summary.verification_status, PLACEMENT_VERIFICATION_STATUS.VERIFIED);
    assert.equal(o1.placement_summary.verification_remarks, "");
    assert.equal(o1.offer_letter_available, true);

    assert.equal(o2.offer_letter_available, false);
    assert.equal(o2.offer_letter_id, null);

    const superOnly = await getStudentOffersPortfolio(
      { classification: "SUPER_DREAM" },
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(superOnly.items.length, 1);
    assert.equal(superOnly.items[0].offer_number, "OFF-2026-801");
  });

  test("2. getStudentOfferDetail blocks DRAFT letter, enforces IDOR, and returns joining/placement state", async () => {
    const studentA = oid();
    const studentB = oid();
    const offerId = oid();
    const offer = {
      _id: offerId,
      student_id: studentA,
      offer_number: "OFF-900",
      status: OFFER_STATUS.ACCEPTED,
    };

    tbl_offer.findById = async () => offer;
    tbl_offer_letter.findOne = async () => ({
      _id: oid(),
      offer_id: offerId,
      status: OFFER_LETTER_STATUS.DRAFT,
    });
    tbl_joining_status.findOne = async () => ({ status: JOINING_STATUS.EXPECTED });
    tbl_placement_record.findOne = async () => null;
    tbl_offer.find = async () => [offer];

    const detail = await getStudentOfferDetail(String(offerId), {
      userId: String(studentA),
      role: "Student",
    });
    assert.equal(detail.letter, null);
    assert.equal(detail.joining_status.status, JOINING_STATUS.EXPECTED);

    await assert.rejects(
      () =>
        getStudentOfferDetail(String(offerId), {
          userId: String(studentB),
          role: "Student",
        }),
      (err) => err.statusCode === 403,
    );
  });
});
