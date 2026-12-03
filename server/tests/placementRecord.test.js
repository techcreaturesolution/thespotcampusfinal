import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record, {
  tbl_placement_record_history,
} from "../src/modules/offer/placementRecord.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_round_history from "../src/modules/interview/roundHistoryEvent.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import tbl_dream_company_policy from "../src/modules/offer/dreamCompanyPolicy.model.js";
import {
  confirmPlacementRecord,
  createPlacementRecordFromOffer,
  getPlacementRecordById,
  getPlacementRecordHistory,
  listPlacementsDashboard,
  revokeOrCancelPlacementRecord,
  verifyPlacementRecord,
} from "../src/modules/offer/placementRecord.service.js";
import {
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
} from "../src/utils/constants.js";

const originals = {
  offerFind: tbl_offer.find,
  offerFindById: tbl_offer.findById,
  joiningFindOne: tbl_joining_status.findOne,
  placementFind: tbl_placement_record.find,
  placementFindOne: tbl_placement_record.findOne,
  placementFindById: tbl_placement_record.findById,
  placementCreate: tbl_placement_record.create,
  placementFindOneAndUpdate: tbl_placement_record.findOneAndUpdate,
  placementHistoryFind: tbl_placement_record_history.find,
  placementHistoryCreate: tbl_placement_record_history.create,
  studentFindById: tbl_student.findById,
  companyFindById: tbl_company.findById,
  jobFindById: tbl_jobpost.findById,
  tpoFindById: tbl_tpo.findById,
  auditCreate: tbl_audit_log.create,
  roundHistoryCreate: tbl_round_history.create,
  roundHistoryFindOne: tbl_round_history.findOne,
  roundHistoryFindOneAndUpdate: tbl_round_history.findOneAndUpdate,
  notifFindOneAndUpdate: Notification.findOneAndUpdate,
  policyFind: tbl_dream_company_policy.find,
};

afterEach(() => {
  tbl_offer.find = originals.offerFind;
  tbl_offer.findById = originals.offerFindById;
  tbl_joining_status.findOne = originals.joiningFindOne;
  tbl_placement_record.find = originals.placementFind;
  tbl_placement_record.findOne = originals.placementFindOne;
  tbl_placement_record.findById = originals.placementFindById;
  tbl_placement_record.create = originals.placementCreate;
  tbl_placement_record.findOneAndUpdate = originals.placementFindOneAndUpdate;
  tbl_placement_record_history.find = originals.placementHistoryFind;
  tbl_placement_record_history.create = originals.placementHistoryCreate;
  tbl_student.findById = originals.studentFindById;
  tbl_company.findById = originals.companyFindById;
  tbl_jobpost.findById = originals.jobFindById;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_audit_log.create = originals.auditCreate;
  tbl_round_history.create = originals.roundHistoryCreate;
  tbl_round_history.findOne = originals.roundHistoryFindOne;
  tbl_round_history.findOneAndUpdate = originals.roundHistoryFindOneAndUpdate;
  Notification.findOneAndUpdate = originals.notifFindOneAndUpdate;
  tbl_dream_company_policy.find = originals.policyFind;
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
  tbl_dream_company_policy.find = async () => [];
  tbl_student.findById = async () => ({
    student_name: "Aarav Shah",
    department: "CSE",
    batch: "2026",
  });
  tbl_company.findById = async () => ({ company_name: "Nova Corp", company_code: "NOVA" });
  tbl_jobpost.findById = async () => ({ job_title: "SDE-1", job_type: "FULL_TIME" });
  tbl_placement_record_history.create = async (doc) => {
    const row = { _id: oid(), ...doc };
    historyLog.push(row);
    return row;
  };
  tbl_placement_record_history.find = async ({ placement_record_id }) =>
    historyLog.filter((h) => String(h.placement_record_id) === String(placement_record_id));
}

function makeOffer(overrides = {}) {
  return {
    _id: oid(),
    institute_id: oid(),
    student_id: oid(),
    company_id: oid(),
    job_id: oid(),
    placement_drive_id: oid(),
    application_id: oid(),
    offer_number: "OFF-2026-000701",
    status: OFFER_STATUS.ACCEPTED,
    responded_at: new Date("2026-05-10T00:00:00Z"),
    package_breakdown: { total_ctc: 2400000, fixed_ctc: 2000000, variable_pay: 400000, currency: "INR" },
    dream_policy_evaluation: {
      company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
      policy_id: oid(),
      policy_version: 2,
    },
    ...overrides,
  };
}

describe("S8-09 Placement Record Creation", () => {
  test("1. Standard flow: ACCEPTED -> JOINED -> Create -> Verify -> Confirm with immutable snapshot & history", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({ institute_id: instId });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;
    tbl_offer.find = async () => [offer];
    tbl_joining_status.findOne = async () => ({
      _id: oid(),
      offer_id: offer._id,
      status: JOINING_STATUS.JOINED,
      joining_date: new Date("2026-07-01"),
    });

    let storedRecord = null;
    tbl_placement_record.findOne = async () => storedRecord;
    tbl_placement_record.findById = async () => storedRecord;
    tbl_placement_record.create = async (doc) => {
      storedRecord = { _id: oid(), ...doc };
      return storedRecord;
    };
    tbl_placement_record.findOneAndUpdate = async (_q, u) => {
      Object.assign(storedRecord, u.$set);
      storedRecord.version += 1;
      return storedRecord;
    };

    const actor = { userId: String(tpoId), role: "TPO" };
    const created = await createPlacementRecordFromOffer(String(offer._id), {}, actor);
    assert.equal(created.placement_record.placement_status, PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION);
    assert.equal(created.placement_record.package_snapshot.total_ctc, 2400000);
    assert.equal(created.placement_record.dream_company_type, DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM);

    const verified = await verifyPlacementRecord(String(storedRecord._id), {}, actor);
    assert.equal(verified.verified, true);

    const confirmed = await confirmPlacementRecord(String(storedRecord._id), {}, actor);
    assert.equal(confirmed.placement_status, PLACEMENT_RECORD_STATUS.CONFIRMED);

    const history = await getPlacementRecordHistory(String(storedRecord._id), actor);
    assert.equal(history.items.length, 3);
  });

  test("2. Pending joining mode creates PENDING_VERIFICATION and blocks confirm until JOINED", async () => {
    stubInfra();
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({ institute_id: instId });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;
    tbl_offer.find = async () => [offer];
    tbl_joining_status.findOne = async () => ({
      _id: oid(),
      offer_id: offer._id,
      status: JOINING_STATUS.EXPECTED,
      joining_date: null,
    });

    let storedRecord = null;
    tbl_placement_record.findOne = async () => storedRecord;
    tbl_placement_record.findById = async () => storedRecord;
    tbl_placement_record.create = async (doc) => {
      storedRecord = { _id: oid(), ...doc };
      return storedRecord;
    };

    const actor = { userId: String(tpoId), role: "TPO" };
    const created = await createPlacementRecordFromOffer(
      String(offer._id),
      { allow_pending_joining: true },
      actor,
    );
    assert.equal(created.placement_record.joining_date, null);

    await assert.rejects(
      () => confirmPlacementRecord(String(storedRecord._id), {}, actor),
      (err) => err.statusCode === 409 && err.code === "JOINING_REQUIRED_FOR_CONFIRMATION",
    );
  });

  test("3. Rejects declined offer, NOT_JOINED status, and multiple accepted offers conflict", async () => {
    stubInfra();
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    // Declined offer
    const declinedOffer = makeOffer({ institute_id: instId, status: OFFER_STATUS.DECLINED });
    tbl_offer.findById = async () => declinedOffer;
    await assert.rejects(
      () => createPlacementRecordFromOffer(String(declinedOffer._id), {}, actor),
      (err) => err.statusCode === 409 && err.code === "OFFER_NOT_ACCEPTED",
    );

    // Multiple accepted offers conflict
    const accepted1 = makeOffer({ institute_id: instId });
    const accepted2 = makeOffer({ institute_id: instId, student_id: accepted1.student_id });
    tbl_offer.findById = async () => accepted1;
    tbl_offer.find = async () => [accepted1, accepted2];
    tbl_placement_record.findOne = async () => null;
    await assert.rejects(
      () => createPlacementRecordFromOffer(String(accepted1._id), {}, actor),
      (err) => err.statusCode === 409 && err.code === "MULTIPLE_ACCEPTED_OFFERS_CONFLICT",
    );

    // NOT_JOINED joining status
    tbl_offer.find = async () => [accepted1];
    tbl_joining_status.findOne = async () => ({ status: JOINING_STATUS.NOT_JOINED });
    await assert.rejects(
      () =>
        createPlacementRecordFromOffer(
          String(accepted1._id),
          { allow_pending_joining: true },
          actor,
        ),
      (err) => err.statusCode === 409 && err.code === "JOINING_NOT_ELIGIBLE",
    );
  });

  test("4. Duplicate prevention blocks manual double creation while autoTriggered is idempotent", async () => {
    stubInfra();
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({ institute_id: instId });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;
    tbl_placement_record.findOne = async () => ({
      _id: oid(),
      offer_id: offer._id,
      placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
    });

    const actor = { userId: String(tpoId), role: "TPO" };
    await assert.rejects(
      () => createPlacementRecordFromOffer(String(offer._id), {}, actor),
      (err) => err.statusCode === 409 && err.code === "DUPLICATE_PLACEMENT_RECORD",
    );

    const replay = await createPlacementRecordFromOffer(String(offer._id), {}, actor, {
      autoTriggered: true,
    });
    assert.equal(replay.idempotent_replay, true);
  });

  test("5. Revocation preserves record with reason & history; Security & Reporting enforced", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    const tpoB = oid();
    const studentA = oid();
    const studentB = oid();

    const record = {
      _id: oid(),
      institute_id: instA,
      student_id: studentA,
      offer_id: oid(),
      application_id: oid(),
      company_id: oid(),
      job_id: oid(),
      placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      package_snapshot: { total_ctc: 1600000 },
      joining_date: new Date("2026-07-01"),
      version: 2,
    };

    tbl_placement_record.findById = async () => record;
    tbl_placement_record.findOneAndUpdate = async (_q, u) => {
      Object.assign(record, u.$set);
      record.version += 1;
      return record;
    };
    tbl_placement_record.find = async () => [record];

    // Student cannot create or revoke
    await assert.rejects(
      () =>
        createPlacementRecordFromOffer(String(record.offer_id), {}, {
          userId: String(studentA),
          role: "Student",
        }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        revokeOrCancelPlacementRecord(
          String(record._id),
          PLACEMENT_RECORD_STATUS.REVOKED,
          { reason: "Self revoke" },
          { userId: String(studentA), role: "Student" },
        ),
      (err) => err.statusCode === 403,
    );

    // Cross-student IDOR blocked
    await assert.rejects(
      () => getPlacementRecordById(String(record._id), { userId: String(studentB), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    // Cross-institute TPO blocked
    tbl_tpo.findById = async () => ({ _id: tpoB, institute_id: instB });
    await assert.rejects(
      () => getPlacementRecordById(String(record._id), { userId: String(tpoB), role: "TPO" }),
      (err) => err.statusCode === 403,
    );

    // Authorized TPO revokes and views dashboard report
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const dashboardBefore = await listPlacementsDashboard({}, { userId: String(tpoA), role: "TPO" });
    assert.equal(dashboardBefore.summary.confirmed_placements, 1);
    assert.equal(dashboardBefore.summary.dream_placements, 1);
    assert.equal(dashboardBefore.summary.highest_ctc, 1600000);

    const revoked = await revokeOrCancelPlacementRecord(
      String(record._id),
      PLACEMENT_RECORD_STATUS.REVOKED,
      { reason: "Offer withdrawn by company after restructuring" },
      { userId: String(tpoA), role: "TPO" },
    );
    assert.equal(revoked.placement_status, PLACEMENT_RECORD_STATUS.REVOKED);
    assert.equal(historyLog.length, 1);
  });
});
