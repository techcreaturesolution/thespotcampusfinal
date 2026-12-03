import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_letter from "../src/modules/offer/offerLetter.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_round_history from "../src/modules/interview/roundHistoryEvent.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import { acceptOffer, declineOffer } from "../src/modules/offer/offerResponse.service.js";
import {
  compareStudentOffers,
  getManagerStudentOffers,
  getStudentOffersPortfolio,
  getTpoMultipleOffersDashboard,
  resolveMultipleAcceptedOffersConflict,
} from "../src/modules/offer/multipleOffers.service.js";
import { OFFER_LETTER_STATUS, OFFER_RESPONSE_STATUS, OFFER_STATUS } from "../src/utils/constants.js";

const originals = {
  offerFind: tbl_offer.find,
  offerFindOne: tbl_offer.findOne,
  offerFindById: tbl_offer.findById,
  offerFindOneAndUpdate: tbl_offer.findOneAndUpdate,
  letterFindOne: tbl_offer_letter.findOne,
  tpoFindById: tbl_tpo.findById,
  auditCreate: tbl_audit_log.create,
  historyCreate: tbl_round_history.create,
  historyFindOne: tbl_round_history.findOne,
  historyFindOneAndUpdate: tbl_round_history.findOneAndUpdate,
  notifFindOneAndUpdate: Notification.findOneAndUpdate,
};

afterEach(() => {
  tbl_offer.find = originals.offerFind;
  tbl_offer.findOne = originals.offerFindOne;
  tbl_offer.findById = originals.offerFindById;
  tbl_offer.findOneAndUpdate = originals.offerFindOneAndUpdate;
  tbl_offer_letter.findOne = originals.letterFindOne;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_audit_log.create = originals.auditCreate;
  tbl_round_history.create = originals.historyCreate;
  tbl_round_history.findOne = originals.historyFindOne;
  tbl_round_history.findOneAndUpdate = originals.historyFindOneAndUpdate;
  Notification.findOneAndUpdate = originals.notifFindOneAndUpdate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

function stubInfra() {
  tbl_audit_log.create = async (doc) => doc;
  tbl_round_history.create = async (doc) => doc;
  tbl_round_history.findOne = async () => null;
  tbl_round_history.findOneAndUpdate = async (_q, update) => update?.$setOnInsert || update || {};
  Notification.findOneAndUpdate = async (_q, update) => update?.$setOnInsert || {};
}

describe("S8-05 Multiple Offers Management", () => {
  test("1. Student portfolio supports multiple pending offers simultaneously", async () => {
    const studentId = oid();
    const instId = oid();
    const offers = [
      {
        _id: oid(),
        institute_id: instId,
        student_id: studentId,
        offer_number: "OFF-2026-000101",
        company_name: "Alpha Tech",
        job_title: "SDE-1",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        ctc: 1200000,
        package_breakdown: { total_ctc: 1200000, fixed_ctc: 1000000, variable_pay: 200000 },
        createdAt: new Date("2026-05-01T10:00:00Z"),
      },
      {
        _id: oid(),
        institute_id: instId,
        student_id: studentId,
        offer_number: "OFF-2026-000102",
        company_name: "Beta Cloud",
        job_title: "Backend Engineer",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        ctc: 1500000,
        package_breakdown: { total_ctc: 1500000, fixed_ctc: 1300000, variable_pay: 200000 },
        createdAt: new Date("2026-05-02T10:00:00Z"),
      },
    ];

    tbl_offer.find = async () => offers;

    const portfolio = await getStudentOffersPortfolio(
      { sort: "highest_ctc" },
      { userId: String(studentId), role: "Student" },
    );

    assert.equal(portfolio.summary.total, 2);
    assert.equal(portfolio.summary.pending, 2);
    assert.equal(portfolio.summary.has_accepted_offer, false);
    assert.equal(portfolio.items[0].offer_number, "OFF-2026-000102");
    assert.equal(portfolio.items[0].can_accept, true);
    assert.equal(portfolio.items[1].can_accept, true);
  });

  test("2. Declining one offer leaves other offers in the student portfolio unaffected", async () => {
    stubInfra();
    const studentId = oid();
    const instId = oid();
    const offerAId = oid();
    const offerBId = oid();

    const store = {
      [String(offerAId)]: {
        _id: offerAId,
        institute_id: instId,
        company_id: oid(),
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-2026-000201",
        job_title: "SDE-1",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
      [String(offerBId)]: {
        _id: offerBId,
        institute_id: instId,
        company_id: oid(),
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-2026-000202",
        job_title: "Data Engineer",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
    };

    tbl_offer.findById = async (id) => store[String(id)] || null;
    tbl_offer.findOne = async () => null;
    tbl_offer_letter.findOne = async ({ offer_id }) => ({
      _id: oid(),
      offer_id,
      status: OFFER_LETTER_STATUS.ISSUED,
      save: async function () {
        return this;
      },
    });
    tbl_offer.findOneAndUpdate = async (query, update) => {
      const target = store[String(query._id)];
      if (!target) return null;
      Object.assign(target, update.$set);
      target.offer_version += 1;
      target.response_history.push(update.$push.response_history);
      return target;
    };
    tbl_offer.find = async () => Object.values(store);

    await declineOffer(
      String(offerAId),
      { reason: "ACCEPTED_ANOTHER_OFFER", reason_detail: "Preferring another role" },
      { userId: String(studentId), role: "Student" },
    );

    assert.equal(store[String(offerAId)].status, OFFER_STATUS.DECLINED);
    assert.equal(store[String(offerBId)].status, OFFER_STATUS.SENT);
    assert.equal(store[String(offerBId)].response_status, OFFER_RESPONSE_STATUS.PENDING);

    const portfolio = await getStudentOffersPortfolio(
      {},
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(portfolio.summary.declined, 1);
    assert.equal(portfolio.summary.pending, 1);
    const offerBView = portfolio.items.find((o) => String(o._id) === String(offerBId));
    assert.equal(offerBView.can_accept, true);
  });

  test("3. Accepting second offer while another is ACCEPTED fails with 409 EXISTING_ACCEPTED_OFFER", async () => {
    stubInfra();
    const studentId = oid();
    const instId = oid();
    const offerAId = oid();
    const offerBId = oid();

    const offerA = {
      _id: offerAId,
      institute_id: instId,
      student_id: studentId,
      offer_number: "OFF-2026-000301",
      status: OFFER_STATUS.ACCEPTED,
      response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
    };
    const offerB = {
      _id: offerBId,
      institute_id: instId,
      company_id: oid(),
      application_id: oid(),
      placement_drive_id: oid(),
      job_id: oid(),
      student_id: studentId,
      offer_number: "OFF-2026-000302",
      job_title: "ML Engineer",
      status: OFFER_STATUS.SENT,
      response_status: OFFER_RESPONSE_STATUS.PENDING,
      offer_version: 1,
      response_history: [],
    };

    tbl_offer.findById = async (id) => (String(id) === String(offerBId) ? offerB : offerA);
    tbl_offer.findOne = async (query) => {
      if (query?.status === OFFER_STATUS.ACCEPTED) return offerA;
      return null;
    };
    tbl_offer_letter.findOne = async () => ({
      _id: oid(),
      offer_id: offerBId,
      status: OFFER_LETTER_STATUS.ISSUED,
    });

    await assert.rejects(
      () =>
        acceptOffer(
          String(offerBId),
          {},
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 409 && err.code === "EXISTING_ACCEPTED_OFFER",
    );

    assert.equal(offerA.status, OFFER_STATUS.ACCEPTED);
    assert.equal(offerB.status, OFFER_STATUS.SENT);
  });

  test("4. Concurrent DB unique partial index conflict (11000) maps to 409 EXISTING_ACCEPTED_OFFER", async () => {
    stubInfra();
    const studentId = oid();
    const offerBId = oid();
    const offerB = {
      _id: offerBId,
      institute_id: oid(),
      company_id: oid(),
      application_id: oid(),
      placement_drive_id: oid(),
      job_id: oid(),
      student_id: studentId,
      offer_number: "OFF-2026-000402",
      job_title: "Frontend Engineer",
      status: OFFER_STATUS.SENT,
      response_status: OFFER_RESPONSE_STATUS.PENDING,
      offer_version: 1,
    };

    tbl_offer.findById = async () => offerB;
    tbl_offer.findOne = async () => null;
    tbl_offer_letter.findOne = async () => ({
      _id: oid(),
      offer_id: offerBId,
      status: OFFER_LETTER_STATUS.ISSUED,
    });
    tbl_offer.findOneAndUpdate = async () => {
      const err = new Error("E11000 duplicate key error");
      err.code = 11000;
      throw err;
    };

    await assert.rejects(
      () =>
        acceptOffer(
          String(offerBId),
          {},
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 409 && err.code === "EXISTING_ACCEPTED_OFFER",
    );
  });

  test("5. Student comparison returns breakdown values and blocks IDOR across students", async () => {
    const studentA = oid();
    const studentB = oid();
    const offer1 = {
      _id: oid(),
      student_id: studentA,
      offer_number: "OFF-1",
      company_name: "Acme",
      job_title: "SDE",
      status: OFFER_STATUS.SENT,
      package_breakdown: { total_ctc: 1400000, fixed_ctc: 1200000, variable_pay: 200000, currency: "INR" },
    };
    const offer2 = {
      _id: oid(),
      student_id: studentA,
      offer_number: "OFF-2",
      company_name: "Globex",
      job_title: "SDE-2",
      status: OFFER_STATUS.SENT,
      package_breakdown: { total_ctc: 1800000, fixed_ctc: 1500000, variable_pay: 300000, currency: "INR" },
    };
    const otherStudentOffer = {
      _id: oid(),
      student_id: studentB,
      offer_number: "OFF-3",
      company_name: "Initech",
      job_title: "QA",
      status: OFFER_STATUS.SENT,
    };

    tbl_offer.find = async () => [offer1, offer2];
    const compared = await compareStudentOffers(
      [String(offer1._id), String(offer2._id)],
      { userId: String(studentA), role: "Student" },
    );
    assert.equal(compared.items.length, 2);
    assert.equal(compared.items[1].ctc, 1800000);

    tbl_offer.find = async () => [offer1, otherStudentOffer];
    await assert.rejects(
      () =>
        compareStudentOffers(
          [String(offer1._id), String(otherStudentOffer._id)],
          { userId: String(studentA), role: "Student" },
        ),
      (err) => err.statusCode === 403,
    );
  });

  test("6. TPO dashboard & student view enforce institute isolation and detect conflicts", async () => {
    const instA = oid();
    const instB = oid();
    const tpoId = oid();
    const studentId = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    tbl_offer.find = async () => [
      {
        _id: oid(),
        institute_id: instA,
        student_id: studentId,
        offer_number: "OFF-A1",
        status: OFFER_STATUS.ACCEPTED,
        offer_snapshot: { candidate_name: "Riya Patel" },
      },
      {
        _id: oid(),
        institute_id: instA,
        student_id: studentId,
        offer_number: "OFF-A2",
        status: OFFER_STATUS.SENT,
        offer_snapshot: { candidate_name: "Riya Patel" },
      },
    ];

    const dashboard = await getTpoMultipleOffersDashboard(
      { only_multiple: "true" },
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(dashboard.items.length, 1);
    assert.equal(dashboard.items[0].has_multiple_offers, true);
    assert.equal(dashboard.items[0].summary.accepted, 1);

    await assert.rejects(
      () =>
        getManagerStudentOffers(
          String(studentId),
          { institute_id: String(instB) },
          { userId: String(tpoId), role: "TPO" },
        ),
      (err) => err.statusCode === 403,
    );
  });

  test("7. TPO conflict resolution supersedes duplicate accepted offer without deleting history", async () => {
    stubInfra();
    const instId = oid();
    const tpoId = oid();
    const studentId = oid();
    const winningId = oid();
    const losingId = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });

    const winningOffer = {
      _id: winningId,
      institute_id: instId,
      company_id: oid(),
      application_id: oid(),
      placement_drive_id: oid(),
      job_id: oid(),
      student_id: studentId,
      offer_number: "OFF-WIN",
      status: OFFER_STATUS.ACCEPTED,
      response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
      offer_version: 2,
      response_history: [],
    };
    const losingOffer = {
      _id: losingId,
      institute_id: instId,
      company_id: oid(),
      application_id: oid(),
      placement_drive_id: oid(),
      job_id: oid(),
      student_id: studentId,
      offer_number: "OFF-LOSE",
      status: OFFER_STATUS.ACCEPTED,
      response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
      offer_version: 2,
      response_history: [{ action: "OFFER_ACCEPTED" }],
    };

    tbl_offer.find = async () => [winningOffer, losingOffer];
    tbl_offer.findOneAndUpdate = async (query, update) => {
      assert.equal(String(query._id), String(losingId));
      Object.assign(losingOffer, update.$set);
      losingOffer.offer_version += 1;
      losingOffer.response_history.push(update.$push.response_history);
      return losingOffer;
    };

    const result = await resolveMultipleAcceptedOffersConflict(
      String(studentId),
      {
        winning_offer_id: String(winningId),
        reason: "Student confirmed preference with placement cell",
      },
      { userId: String(tpoId), role: "TPO" },
    );

    assert.equal(result.superseded_count, 1);
    assert.equal(losingOffer.status, OFFER_STATUS.WITHDRAWN);
    assert.equal(losingOffer.response_history.length, 2);
    assert.equal(winningOffer.status, OFFER_STATUS.ACCEPTED);
  });
});
