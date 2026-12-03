import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record, {
  tbl_placement_record_history,
} from "../src/modules/offer/placementRecord.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_round_history from "../src/modules/interview/roundHistoryEvent.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  getPlacementVerificationHistory,
  getVerificationQueue,
  rejectPlacementVerification,
  requestPlacementCorrection,
  resubmitPlacementForVerification,
  revokePlacementVerification,
  verifyPlacement,
} from "../src/modules/offer/placementVerification.service.js";
import {
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
} from "../src/utils/constants.js";

const originals = {
  offerFindById: tbl_offer.findById,
  joiningFindOne: tbl_joining_status.findOne,
  placementFind: tbl_placement_record.find,
  placementFindById: tbl_placement_record.findById,
  placementFindOneAndUpdate: tbl_placement_record.findOneAndUpdate,
  historyFind: tbl_placement_record_history.find,
  historyCreate: tbl_placement_record_history.create,
  tpoFindById: tbl_tpo.findById,
  auditCreate: tbl_audit_log.create,
  roundHistoryCreate: tbl_round_history.create,
  roundHistoryFindOne: tbl_round_history.findOne,
  roundHistoryFindOneAndUpdate: tbl_round_history.findOneAndUpdate,
  notifFindOneAndUpdate: Notification.findOneAndUpdate,
};

afterEach(() => {
  tbl_offer.findById = originals.offerFindById;
  tbl_joining_status.findOne = originals.joiningFindOne;
  tbl_placement_record.find = originals.placementFind;
  tbl_placement_record.findById = originals.placementFindById;
  tbl_placement_record.findOneAndUpdate = originals.placementFindOneAndUpdate;
  tbl_placement_record_history.find = originals.historyFind;
  tbl_placement_record_history.create = originals.historyCreate;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_audit_log.create = originals.auditCreate;
  tbl_round_history.create = originals.roundHistoryCreate;
  tbl_round_history.findOne = originals.roundHistoryFindOne;
  tbl_round_history.findOneAndUpdate = originals.roundHistoryFindOneAndUpdate;
  Notification.findOneAndUpdate = originals.notifFindOneAndUpdate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

function stubInfra(historyLog = []) {
  tbl_audit_log.create = async (doc) => doc;
  tbl_round_history.create = async (doc) => doc;
  tbl_round_history.findOne = async () => null;
  tbl_round_history.findOneAndUpdate = async (_q, u) => u?.$setOnInsert || u || {};
  Notification.findOneAndUpdate = async (_q, u) => u?.$setOnInsert || {};
  tbl_placement_record_history.create = async (doc) => {
    const row = { _id: oid(), ...doc };
    historyLog.push(row);
    return row;
  };
  tbl_placement_record_history.find = async ({ placement_record_id }) =>
    historyLog.filter((h) => String(h.placement_record_id) === String(placement_record_id));
}

function makePlacement(overrides = {}) {
  return {
    _id: oid(),
    institute_id: oid(),
    student_id: oid(),
    company_id: oid(),
    job_id: oid(),
    application_id: oid(),
    offer_id: oid(),
    placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
    verification_status: PLACEMENT_VERIFICATION_STATUS.PENDING,
    verified: false,
    version: 1,
    verification_version: 1,
    company_name_snapshot: "Zenith Tech",
    ...overrides,
  };
}

describe("S8-10 Placement Verification", () => {
  test("1. TPO verifies placement, ignores forged verified_by, and handles idempotent repeat", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instId = oid();
    const tpoId = oid();
    const forgedId = oid();
    const record = makePlacement({ institute_id: instId });

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => ({
      _id: record.offer_id,
      student_id: record.student_id,
      status: OFFER_STATUS.ACCEPTED,
    });
    tbl_joining_status.findOne = async () => ({
      offer_id: record.offer_id,
      status: JOINING_STATUS.JOINED,
    });
    tbl_placement_record.findById = async () => record;
    tbl_placement_record.findOneAndUpdate = async (q, u) => {
      if (q.version !== record.version) return null;
      Object.assign(record, u.$set);
      record.version += u.$inc.version;
      record.verification_version += u.$inc.verification_version;
      return record;
    };

    const actor = { userId: String(tpoId), role: "TPO" };
    const res1 = await verifyPlacement(
      String(record._id),
      { verified_by: String(forgedId), verification_remarks: "Checked offer & joining letter" },
      actor,
    );
    assert.equal(res1.idempotent_replay, false);
    assert.equal(res1.placement_record.verified, true);
    assert.equal(res1.placement_record.verification_status, PLACEMENT_VERIFICATION_STATUS.VERIFIED);
    assert.equal(String(res1.placement_record.verified_by), String(tpoId));

    const res2 = await verifyPlacement(String(record._id), {}, actor);
    assert.equal(res2.idempotent_replay, true);
    assert.equal(historyLog.length, 1);
  });

  test("2. Correction, Resubmission, Rejection, and Verification Revocation preserve history", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instId = oid();
    const tpoId = oid();
    const record = makePlacement({ institute_id: instId });

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => ({
      _id: record.offer_id,
      student_id: record.student_id,
      status: OFFER_STATUS.ACCEPTED,
    });
    tbl_joining_status.findOne = async () => ({ status: JOINING_STATUS.JOINED });
    tbl_placement_record.findById = async () => record;
    tbl_placement_record.findOneAndUpdate = async (q, u) => {
      if (q.version !== record.version) return null;
      Object.assign(record, u.$set);
      record.version += u.$inc.version;
      record.verification_version += u.$inc.verification_version;
      return record;
    };

    const actor = { userId: String(tpoId), role: "TPO" };

    await requestPlacementCorrection(
      String(record._id),
      { reason: "Joining date mismatch on letter" },
      actor,
    );
    assert.equal(record.verification_status, PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION);

    await resubmitPlacementForVerification(
      String(record._id),
      { reason: "Joining date corrected" },
      actor,
    );
    assert.equal(record.verification_status, PLACEMENT_VERIFICATION_STATUS.PENDING);

    await verifyPlacement(String(record._id), {}, actor);
    assert.equal(record.verification_status, PLACEMENT_VERIFICATION_STATUS.VERIFIED);

    await revokePlacementVerification(
      String(record._id),
      { reason: "Audit found discrepancy in joining letter" },
      actor,
    );
    assert.equal(record.verification_status, PLACEMENT_VERIFICATION_STATUS.REVOKED);
    assert.equal(record.verified, false);

    // Reject flow blocks non-admin direct verification
    record.verification_status = PLACEMENT_VERIFICATION_STATUS.PENDING;
    await rejectPlacementVerification(
      String(record._id),
      { reason: "Invalid offer verification details" },
      actor,
    );
    await assert.rejects(
      () => verifyPlacement(String(record._id), {}, actor),
      (err) => err.statusCode === 409 && err.code === "INVALID_VERIFICATION_TRANSITION",
    );

    const hist = await getPlacementVerificationHistory(String(record._id), actor);
    assert.equal(hist.items.length, 5);
  });

  test("3. Security, upstream validation, and concurrency conflict protection", async () => {
    stubInfra();
    const instA = oid();
    const instB = oid();
    const tpoB = oid();
    const otherStudent = oid();
    const record = makePlacement({ institute_id: instA });

    tbl_placement_record.findById = async () => record;
    tbl_tpo.findById = async () => ({ _id: tpoB, institute_id: instB });

    // Student cannot verify
    await assert.rejects(
      () =>
        verifyPlacement(String(record._id), {}, {
          userId: String(record.student_id),
          role: "Student",
        }),
      (err) => err.statusCode === 403,
    );

    // Cross-institute TPO blocked
    await assert.rejects(
      () => verifyPlacement(String(record._id), {}, { userId: String(tpoB), role: "TPO" }),
      (err) => err.statusCode === 403,
    );

    // Cross-student verification history blocked
    await assert.rejects(
      () =>
        getPlacementVerificationHistory(String(record._id), {
          userId: String(otherStudent),
          role: "Student",
        }),
      (err) => err.statusCode === 403,
    );

    // Concurrent modification conflict
    tbl_tpo.findById = async () => ({ _id: oid(), institute_id: instA });
    tbl_offer.findById = async () => ({
      _id: record.offer_id,
      student_id: record.student_id,
      status: OFFER_STATUS.ACCEPTED,
    });
    tbl_joining_status.findOne = async () => ({ status: JOINING_STATUS.JOINED });
    tbl_placement_record.findOneAndUpdate = async () => null;
    await assert.rejects(
      () => verifyPlacement(String(record._id), {}, { userId: String(oid()), role: "TPO" }),
      (err) => err.statusCode === 409 && err.code === "CONCURRENT_VERIFICATION_CONFLICT",
    );
  });

  test("4. Verification Queue returns accurate status counts and filters", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_placement_record.find = async () => [
      makePlacement({ institute_id: instId, verification_status: PLACEMENT_VERIFICATION_STATUS.PENDING }),
      makePlacement({ institute_id: instId, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED, verified: true }),
      makePlacement({ institute_id: instId, verification_status: PLACEMENT_VERIFICATION_STATUS.REQUIRES_CORRECTION }),
    ];

    const queue = await getVerificationQueue(
      { verification_status: "PENDING" },
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(queue.counts.pending, 1);
    assert.equal(queue.counts.verified, 1);
    assert.equal(queue.counts.requires_correction, 1);
    assert.equal(queue.items.length, 1);
  });
});
