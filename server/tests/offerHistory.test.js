import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_history_event from "../src/modules/offer/offerHistory.model.js";
import { tbl_joining_status_history } from "../src/modules/offer/joiningStatus.model.js";
import { tbl_placement_record_history } from "../src/modules/offer/placementRecord.model.js";
import { tbl_dream_policy_evaluation } from "../src/modules/offer/dreamCompanyPolicy.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  categorizeOfferEvent,
  getOfferHistory,
  listInstituteOfferHistory,
  recordOfferHistoryEvent,
} from "../src/modules/offer/offerHistory.service.js";
import {
  OFFER_HISTORY_CATEGORIES,
  OFFER_STATUS,
  ROUND_HISTORY_VISIBILITY,
} from "../src/utils/constants.js";

const originals = {
  offerFindById: tbl_offer.findById,
  historyFind: tbl_offer_history_event.find,
  historyCreate: tbl_offer_history_event.create,
  historyFindOneAndUpdate: tbl_offer_history_event.findOneAndUpdate,
  joiningHistFind: tbl_joining_status_history.find,
  placementHistFind: tbl_placement_record_history.find,
  policyEvalFind: tbl_dream_policy_evaluation.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_offer.findById = originals.offerFindById;
  tbl_offer_history_event.find = originals.historyFind;
  tbl_offer_history_event.create = originals.historyCreate;
  tbl_offer_history_event.findOneAndUpdate = originals.historyFindOneAndUpdate;
  tbl_joining_status_history.find = originals.joiningHistFind;
  tbl_placement_record_history.find = originals.placementHistFind;
  tbl_dream_policy_evaluation.find = originals.policyEvalFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S8-11 Offer History Timeline", () => {
  test("1. Event categorization and idempotent append-only recording prevent duplicates", async () => {
    assert.equal(categorizeOfferEvent("OFFER_CREATED"), OFFER_HISTORY_CATEGORIES.OFFER);
    assert.equal(categorizeOfferEvent("PACKAGE_UPDATED"), OFFER_HISTORY_CATEGORIES.PACKAGE);
    assert.equal(categorizeOfferEvent("OFFER_LETTER_ISSUED"), OFFER_HISTORY_CATEGORIES.LETTER);
    assert.equal(categorizeOfferEvent("OFFER_ACCEPTED"), OFFER_HISTORY_CATEGORIES.RESPONSE);
    assert.equal(categorizeOfferEvent("DREAM_POLICY_APPLIED"), OFFER_HISTORY_CATEGORIES.POLICY);
    assert.equal(categorizeOfferEvent("JOINING_STATUS_CREATED"), OFFER_HISTORY_CATEGORIES.JOINING);
    assert.equal(categorizeOfferEvent("PLACEMENT_RECORD_CREATED"), OFFER_HISTORY_CATEGORIES.PLACEMENT);
    assert.equal(categorizeOfferEvent("PLACEMENT_VERIFIED"), OFFER_HISTORY_CATEGORIES.VERIFICATION);

    const store = new Map();
    tbl_offer_history_event.findOneAndUpdate = async (query, update) => {
      if (!store.has(query.idempotency_key)) {
        store.set(query.idempotency_key, { _id: oid(), ...update.$setOnInsert });
      }
      return store.get(query.idempotency_key);
    };

    const instId = oid();
    const offerId = oid();
    const studentId = oid();

    await recordOfferHistoryEvent({
      institute_id: instId,
      offer_id: offerId,
      student_id: studentId,
      event_type: "OFFER_CREATED",
      title: "Offer Created",
      idempotency_key: "offer_created_1",
    });
    await recordOfferHistoryEvent({
      institute_id: instId,
      offer_id: offerId,
      student_id: studentId,
      event_type: "OFFER_CREATED",
      title: "Offer Created",
      idempotency_key: "offer_created_1",
    });

    assert.equal(store.size, 1);
  });

  test("2. End-to-end chronological timeline merges Offer, Joining, Placement, Policy & strips internal data for Student", async () => {
    const instId = oid();
    const tpoId = oid();
    const studentId = oid();
    const offerId = oid();

    const offer = {
      _id: offerId,
      institute_id: instId,
      student_id: studentId,
      company_id: oid(),
      offer_number: "OFF-2026-000901",
      company_name: "Vertex AI",
      job_title: "ML Engineer",
      status: OFFER_STATUS.ACCEPTED,
      ctc: 2200000,
      response_history: [
        {
          _id: oid(),
          action: "OFFER_ACCEPTED",
          previous_status: "SENT",
          new_status: "ACCEPTED",
          actor_id: studentId,
          actor_role: "Student",
          timestamp: new Date("2026-05-05T12:00:00Z"),
        },
      ],
    };

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;
    tbl_offer_history_event.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        offer_id: offerId,
        student_id: studentId,
        event_type: "OFFER_CREATED",
        event_category: OFFER_HISTORY_CATEGORIES.OFFER,
        title: "Offer Created",
        event_at: new Date("2026-05-01T10:00:00Z"),
        sequence_number: 1,
        actor_id: tpoId,
        actor_role: "TPO",
        visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
        metadata: { internal_remarks: "Secret HR note", audit_id: "aud-1" },
      },
      {
        _id: oid(),
        institute_id: instId,
        offer_id: offerId,
        student_id: studentId,
        event_type: "ADMIN_NOTE",
        event_category: OFFER_HISTORY_CATEGORIES.ADMIN,
        title: "Internal Admin Review",
        event_at: new Date("2026-05-02T10:00:00Z"),
        sequence_number: 2,
        actor_id: tpoId,
        actor_role: "TPO",
        visibility: ROUND_HISTORY_VISIBILITY.INTERNAL,
      },
    ];
    tbl_joining_status_history.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        offer_id: offerId,
        student_id: studentId,
        event_type: "JOINING_MARKED_JOINED",
        new_status: "JOINED",
        actor_id: tpoId,
        actor_role: "TPO",
        timestamp: new Date("2026-07-01T09:00:00Z"),
      },
    ];
    tbl_placement_record_history.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        offer_id: offerId,
        student_id: studentId,
        event_type: "PLACEMENT_VERIFIED",
        new_status: "VERIFIED",
        actor_id: tpoId,
        actor_role: "TPO",
        timestamp: new Date("2026-07-05T11:00:00Z"),
      },
    ];
    tbl_dream_policy_evaluation.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        offer_id: offerId,
        student_id: studentId,
        company_type: "SUPER_DREAM",
        allowed: true,
        policy_version: 2,
        evaluation_timestamp: new Date("2026-05-05T11:59:00Z"),
      },
    ];

    const studentTimeline = await getOfferHistory(
      String(offerId),
      {},
      { userId: String(studentId), role: "Student" },
    );
    // Internal event excluded for Student; 5 candidate-visible events ordered chronologically
    assert.equal(studentTimeline.items.length, 5);
    assert.equal(studentTimeline.items[0].event_type, "OFFER_CREATED");
    assert.equal(studentTimeline.items[0].metadata.internal_remarks, undefined);
    assert.equal(studentTimeline.items[0].actor_id, undefined);
    assert.equal(studentTimeline.items[4].event_type, "PLACEMENT_VERIFIED");

    const tpoTimeline = await getOfferHistory(
      String(offerId),
      {},
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(tpoTimeline.items.length, 6);
  });

  test("3. Enforces IDOR, BOLA, and cross-institute isolation on Offer History and /api/offer-history", async () => {
    const instA = oid();
    const instB = oid();
    const tpoB = oid();
    const studentA = oid();
    const studentB = oid();
    const offerA = {
      _id: oid(),
      institute_id: instA,
      student_id: studentA,
      company_id: oid(),
      offer_number: "OFF-A",
      status: OFFER_STATUS.SENT,
    };

    tbl_offer.findById = async () => offerA;
    tbl_tpo.findById = async () => ({ _id: tpoB, institute_id: instB });

    // Student B cannot access Student A's offer history
    await assert.rejects(
      () => getOfferHistory(String(offerA._id), {}, { userId: String(studentB), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    // TPO B cannot access Institute A's offer history directly or via listInstituteOfferHistory
    await assert.rejects(
      () => getOfferHistory(String(offerA._id), {}, { userId: String(tpoB), role: "TPO" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        listInstituteOfferHistory(
          { offer_id: String(offerA._id) },
          { userId: String(tpoB), role: "TPO" },
        ),
      (err) => err.statusCode === 403,
    );
  });

  test("4. Supports server-side filtering, search, and pagination on listInstituteOfferHistory", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer_history_event.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        offer_id: oid(),
        event_type: "OFFER_CREATED",
        event_category: OFFER_HISTORY_CATEGORIES.OFFER,
        title: "Offer Created for Alpha",
        event_at: new Date("2026-05-01T10:00:00Z"),
        snapshot: { offer_number: "OFF-101", company_name: "Alpha" },
      },
      {
        _id: oid(),
        institute_id: instId,
        offer_id: oid(),
        event_type: "PACKAGE_UPDATED",
        event_category: OFFER_HISTORY_CATEGORIES.PACKAGE,
        title: "Package Updated for Beta",
        event_at: new Date("2026-05-02T10:00:00Z"),
        snapshot: { offer_number: "OFF-102", company_name: "Beta" },
      },
    ];

    const filtered = await listInstituteOfferHistory(
      { search: "Beta", page: 1, limit: 10 },
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0].event_type, "PACKAGE_UPDATED");
    assert.equal(filtered.pagination.total, 1);
  });
});
