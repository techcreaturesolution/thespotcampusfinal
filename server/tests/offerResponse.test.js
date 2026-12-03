import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_letter from "../src/modules/offer/offerLetter.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import {
  acceptOffer,
  declineOffer,
  getOfferResponse,
  reopenOfferResponse,
  validateDeclineReason,
  validateOfferResponseEligibility,
} from "../src/modules/offer/offerResponse.service.js";
import {
  OFFER_LETTER_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
} from "../src/utils/constants.js";

const origOfferFindById = tbl_offer.findById;
const origOfferFindOne = tbl_offer.findOne;
const origOfferFindOneAndUpdate = tbl_offer.findOneAndUpdate;
const origLetterFindOne = tbl_offer_letter.findOne;
const origTpoFindById = tbl_tpo.findById;
const origAuditCreate = tbl_audit_log.create;
const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;
const origHistFindOne = tbl_round_history_event.findOne;
const origHistCreate = tbl_round_history_event.create;

afterEach(() => {
  tbl_offer.findById = origOfferFindById;
  tbl_offer.findOne = origOfferFindOne;
  tbl_offer.findOneAndUpdate = origOfferFindOneAndUpdate;
  tbl_offer_letter.findOne = origLetterFindOne;
  tbl_tpo.findById = origTpoFindById;
  tbl_audit_log.create = origAuditCreate;
  Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
  tbl_round_history_event.findOne = origHistFindOne;
  tbl_round_history_event.create = origHistCreate;
});

describe("S8-04 Offer Accept / Decline, Atomicity, Concurrency & Security", () => {
  it("validates response eligibility, deadline expiry, unissued offers, and decline reasons", () => {
    const instA = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuActor = { userId: String(stuA), role: "Student", instituteId: String(instA) };

    const validOffer = {
      _id: "o1",
      student_id: stuA,
      institute_id: instA,
      status: OFFER_STATUS.SENT,
      response_status: OFFER_RESPONSE_STATUS.PENDING,
      response_deadline: new Date("2027-01-01T00:00:00Z"),
    };
    const validLetter = { status: OFFER_LETTER_STATUS.ISSUED };

    // Valid
    validateOfferResponseEligibility(validOffer, validLetter, stuActor, new Date("2026-12-01T00:00:00Z"));

    // Deadline passed -> OFFER_EXPIRED
    assert.throws(
      () =>
        validateOfferResponseEligibility(
          validOffer,
          validLetter,
          stuActor,
          new Date("2027-02-01T00:00:00Z"),
        ),
      (err) => err.statusCode === 409 && err.code === "OFFER_EXPIRED",
    );

    // Draft offer -> OFFER_NOT_ISSUED
    assert.throws(
      () =>
        validateOfferResponseEligibility(
          { ...validOffer, status: OFFER_STATUS.DRAFT },
          validLetter,
          stuActor,
        ),
      (err) => err.statusCode === 409 && err.code === "OFFER_NOT_ISSUED",
    );

    // Decline reason validation
    assert.throws(() => validateDeclineReason({ reason: "" }), /required/);
    assert.throws(() => validateDeclineReason({ reason: "no" }), /5 characters/);
    assert.equal(
      validateDeclineReason({ reason: "COMPENSATION", reason_detail: "Below band" }),
      "COMPENSATION: Below band",
    );
  });

  it("handles atomic accept, idempotent replay, concurrent accept/decline conflict, reopen, and security", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const offerId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();

    const studentActor = { userId: String(studentId), role: "Student", instituteId: String(instA) };
    const tpoActor = { userId: String(tpoId), role: "TPO", instituteId: String(instA) };

    const offerDoc = {
      _id: offerId,
      institute_id: instA,
      company_id: new mongoose.Types.ObjectId(),
      job_id: new mongoose.Types.ObjectId(),
      application_id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      created_by: tpoId,
      offer_number: "OFF-2026-000012",
      job_title: "SRE",
      status: OFFER_STATUS.SENT,
      response_status: OFFER_RESPONSE_STATUS.PENDING,
      offer_version: 1,
      response_history: [],
      async save() {
        return this;
      },
    };
    const letterDoc = {
      _id: new mongoose.Types.ObjectId(),
      offer_id: offerId,
      status: OFFER_LETTER_STATUS.ISSUED,
      is_current: true,
      async save() {
        return this;
      },
    };

    const notifications = [];
    const historyEvents = [];

    tbl_offer.findById = async () => offerDoc;
    tbl_offer.findOne = async (q) => {
      if (q.response_idempotency_key && offerDoc.response_idempotency_key === q.response_idempotency_key) {
        return offerDoc;
      }
      return null;
    };
    tbl_offer.findOneAndUpdate = async (filter, update) => {
      if (
        offerDoc.status !== filter.status ||
        offerDoc.response_status !== filter.response_status ||
        offerDoc.offer_version !== filter.offer_version
      ) {
        return null; // Simulates atomic optimistic lock loss on concurrent race
      }
      Object.assign(offerDoc, update.$set);
      offerDoc.offer_version += update.$inc.offer_version;
      offerDoc.response_history.push(update.$push.response_history);
      return offerDoc;
    };
    tbl_offer_letter.findOne = async () => letterDoc;
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA });
    tbl_audit_log.create = async (doc) => doc;
    Notification.findOneAndUpdate = async (f, u) => {
      notifications.push({ f, u });
      return {};
    };
    tbl_round_history_event.findOne = async () => null;
    tbl_round_history_event.create = async (doc) => {
      historyEvents.push(doc);
      return doc;
    };

    // 1. Security: unauthenticated, another student, cross-institute, evaluator blocked
    await assert.rejects(
      () => acceptOffer(offerId, {}, null),
      (err) => err.statusCode === 401,
    );
    await assert.rejects(
      () => acceptOffer(offerId, {}, { userId: String(otherStudentId), role: "Student", instituteId: String(instA) }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => acceptOffer(offerId, {}, { userId: String(studentId), role: "Student", instituteId: String(instB) }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => acceptOffer(offerId, {}, { userId: String(tpoId), role: "Evaluator" }),
      (err) => err.statusCode === 403,
    );

    // 2. Accept succeeds atomically
    const accepted = await acceptOffer(offerId, { idempotency_key: "acc-1" }, studentActor);
    assert.equal(accepted.idempotent_replay, false);
    assert.equal(offerDoc.status, OFFER_STATUS.ACCEPTED);
    assert.equal(offerDoc.response_status, OFFER_RESPONSE_STATUS.ACCEPTED);
    assert.equal(letterDoc.status, OFFER_LETTER_STATUS.ACCEPTED);
    assert.equal(notifications.length, 1);
    assert.equal(historyEvents.length, 1);

    // 3. Idempotent replay returns accepted state without duplicating notification
    const replay = await acceptOffer(offerId, { idempotency_key: "acc-1" }, studentActor);
    assert.equal(replay.idempotent_replay, true);
    assert.equal(notifications.length, 1);

    // 4. Subsequent decline (or concurrent decline) is blocked (409)
    await assert.rejects(
      () => declineOffer(offerId, { reason: "COMPENSATION" }, studentActor),
      (err) => err.statusCode === 409 && err.code === "ALREADY_RESPONDED",
    );

    // 5. Student cannot reopen; authorized TPO can reopen with mandatory reason -> preserves history
    await assert.rejects(
      () => reopenOfferResponse(offerId, { reason: "Reopen please" }, studentActor),
      (err) => err.statusCode === 403,
    );
    const reopened = await reopenOfferResponse(
      offerId,
      { reason: "Candidate requested correction after accidental click" },
      tpoActor,
    );
    assert.equal(reopened.status, OFFER_STATUS.SENT);
    assert.equal(reopened.response_status, OFFER_RESPONSE_STATUS.PENDING);
    assert.equal(letterDoc.status, OFFER_LETTER_STATUS.ISSUED);
    assert.equal(reopened.response_history.length, 2);

    // 6. Now student declines cleanly
    const declined = await declineOffer(
      offerId,
      { reason: "ACCEPTED_ANOTHER_OPPORTUNITY" },
      studentActor,
    );
    assert.equal(declined.offer.status, OFFER_STATUS.DECLINED);
    assert.equal(declined.offer.response_reason, "ACCEPTED_ANOTHER_OPPORTUNITY");

    const respSummary = await getOfferResponse(offerId, studentActor);
    assert.equal(respSummary.response_status, OFFER_RESPONSE_STATUS.DECLINED);
  });
});
