import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status, {
  tbl_joining_status_history,
} from "../src/modules/offer/joiningStatus.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_round_history from "../src/modules/interview/roundHistoryEvent.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  createJoiningStatus,
  getJoiningStatusByOffer,
  getJoiningStatusHistory,
  getStudentJoiningOverview,
  listJoiningStatusesDashboard,
  reportStudentJoining,
  updateJoiningStatus,
  verifyJoiningStatus,
} from "../src/modules/offer/joiningStatus.service.js";
import { JOINING_STATUS, OFFER_STATUS } from "../src/utils/constants.js";

const originals = {
  offerFind: tbl_offer.find,
  offerFindById: tbl_offer.findById,
  joiningFind: tbl_joining_status.find,
  joiningFindOne: tbl_joining_status.findOne,
  joiningCreate: tbl_joining_status.create,
  joiningFindOneAndUpdate: tbl_joining_status.findOneAndUpdate,
  joiningHistoryFind: tbl_joining_status_history.find,
  joiningHistoryCreate: tbl_joining_status_history.create,
  tpoFindById: tbl_tpo.findById,
  auditCreate: tbl_audit_log.create,
  roundHistoryCreate: tbl_round_history.create,
  roundHistoryFindOne: tbl_round_history.findOne,
  roundHistoryFindOneAndUpdate: tbl_round_history.findOneAndUpdate,
  notifFindOneAndUpdate: Notification.findOneAndUpdate,
};

afterEach(() => {
  tbl_offer.find = originals.offerFind;
  tbl_offer.findById = originals.offerFindById;
  tbl_joining_status.find = originals.joiningFind;
  tbl_joining_status.findOne = originals.joiningFindOne;
  tbl_joining_status.create = originals.joiningCreate;
  tbl_joining_status.findOneAndUpdate = originals.joiningFindOneAndUpdate;
  tbl_joining_status_history.find = originals.joiningHistoryFind;
  tbl_joining_status_history.create = originals.joiningHistoryCreate;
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
  tbl_joining_status_history.create = async (doc) => {
    const row = { _id: oid(), ...doc };
    historyLog.push(row);
    return row;
  };
  tbl_joining_status_history.find = async ({ offer_id }) =>
    historyLog.filter((h) => String(h.offer_id) === String(offer_id));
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
    offer_number: "OFF-2026-000501",
    company_name: "Acme Corp",
    job_title: "Software Engineer",
    status: OFFER_STATUS.ACCEPTED,
    responded_at: new Date("2026-05-10T00:00:00Z"),
    createdAt: new Date("2026-05-01T00:00:00Z"),
    ...overrides,
  };
}

describe("S8-06 Joining Status Management", () => {
  test("1. Blocks joining status creation for non-accepted offers (DRAFT, SENT, DECLINED, CANCELLED)", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });

    for (const status of [
      OFFER_STATUS.DRAFT,
      OFFER_STATUS.SENT,
      OFFER_STATUS.DECLINED,
      OFFER_STATUS.CANCELLED,
    ]) {
      const offer = makeOffer({ institute_id: instId, status });
      tbl_offer.findById = async () => offer;
      await assert.rejects(
        () =>
          createJoiningStatus(
            String(offer._id),
            { expected_joining_date: "2026-07-01" },
            { userId: String(tpoId), role: "TPO" },
          ),
        (err) => err.statusCode === 409 && err.code === "OFFER_NOT_ACCEPTED",
      );
    }
  });

  test("2. Full lifecycle: EXPECTED -> DEFERRED (preserves original date) -> JOINED -> TPO Verified + append-only history", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({ institute_id: instId });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;

    let currentJoining = null;
    tbl_joining_status.findOne = async () => currentJoining;
    tbl_joining_status.create = async (doc) => {
      currentJoining = { _id: oid(), ...doc };
      return currentJoining;
    };
    tbl_joining_status.findOneAndUpdate = async (query, update) => {
      if (!currentJoining || query.version !== currentJoining.version) return null;
      Object.assign(currentJoining, update.$set);
      currentJoining.version += 1;
      return currentJoining;
    };

    const actor = { userId: String(tpoId), role: "TPO" };
    const created = await createJoiningStatus(
      String(offer._id),
      { expected_joining_date: "2026-07-01" },
      actor,
    );
    assert.equal(created.status, JOINING_STATUS.EXPECTED);

    const deferred = await updateJoiningStatus(
      String(offer._id),
      {
        status: JOINING_STATUS.DEFERRED,
        expected_joining_date: "2026-08-01",
        deferment_reason: "Onboarding batch shifted by company",
      },
      actor,
    );
    assert.equal(deferred.joining_status.status, JOINING_STATUS.DEFERRED);
    assert.equal(
      deferred.joining_status.original_expected_joining_date.toISOString().slice(0, 10),
      "2026-07-01",
    );

    const joined = await updateJoiningStatus(
      String(offer._id),
      {
        status: JOINING_STATUS.JOINED,
        joining_date: "2026-08-02",
      },
      actor,
    );
    assert.equal(joined.joining_status.status, JOINING_STATUS.JOINED);

    const verified = await verifyJoiningStatus(
      String(offer._id),
      { verified: true, reason: "Joining letter verified" },
      actor,
    );
    assert.equal(verified.verified, true);

    const history = await getJoiningStatusHistory(String(offer._id), actor);
    assert.equal(history.items.length, 4);
  });

  test("3. Enforces terminal state protection (JOINED -> NOT_JOINED blocked) and non-joining reason requirement", async () => {
    const historyLog = [];
    stubInfra(historyLog);
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({ institute_id: instId });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;

    const joinedRecord = {
      _id: oid(),
      institute_id: instId,
      offer_id: offer._id,
      student_id: offer.student_id,
      status: JOINING_STATUS.JOINED,
      joining_date: new Date("2026-07-01"),
      version: 2,
    };
    tbl_joining_status.findOne = async () => joinedRecord;

    await assert.rejects(
      () =>
        updateJoiningStatus(
          String(offer._id),
          { status: JOINING_STATUS.NOT_JOINED, non_joining_reason: "CANDIDATE_DID_NOT_REPORT" },
          { userId: String(tpoId), role: "TPO" },
        ),
      (err) => err.statusCode === 409 && err.code === "INVALID_JOINING_TRANSITION",
    );

    const expectedRecord = { ...joinedRecord, status: JOINING_STATUS.EXPECTED, joining_date: null };
    tbl_joining_status.findOne = async () => expectedRecord;
    await assert.rejects(
      () =>
        updateJoiningStatus(
          String(offer._id),
          { status: JOINING_STATUS.NOT_JOINED },
          { userId: String(tpoId), role: "TPO" },
        ),
      (err) => err.statusCode === 400,
    );
  });

  test("4. Date validation blocks joining_date preceding offer acceptance date", async () => {
    const instId = oid();
    const tpoId = oid();
    const offer = makeOffer({
      institute_id: instId,
      responded_at: new Date("2026-06-15T00:00:00Z"),
    });
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => offer;
    tbl_joining_status.findOne = async () => null;

    await assert.rejects(
      () =>
        createJoiningStatus(
          String(offer._id),
          { expected_joining_date: "2026-06-01" },
          { userId: String(tpoId), role: "TPO" },
        ),
      (err) => err.statusCode === 400 && err.code === "INVALID_DATE_ORDER",
    );
  });

  test("5. Student can report joining (unverified) but cannot verify their own joining (403)", async () => {
    stubInfra();
    const offer = makeOffer();
    tbl_offer.findById = async () => offer;
    tbl_joining_status.findOne = async () => null;
    tbl_joining_status.create = async (doc) => ({ _id: oid(), ...doc });

    const reported = await reportStudentJoining(
      String(offer._id),
      { note: "Joined Pune office today" },
      { userId: String(offer.student_id), role: "Student" },
    );
    assert.equal(reported.student_reported_joined, true);
    assert.equal(reported.verified, false);

    await assert.rejects(
      () =>
        verifyJoiningStatus(
          String(offer._id),
          { verified: true },
          { userId: String(offer.student_id), role: "Student" },
        ),
      (err) => err.statusCode === 403,
    );
  });

  test("6. Multiple offers & dashboard reporting keep offers independent and distinguish accepted vs joined", async () => {
    const instId = oid();
    const tpoId = oid();
    const studentId = oid();
    const offerA = makeOffer({
      institute_id: instId,
      student_id: studentId,
      offer_number: "OFF-A",
      status: OFFER_STATUS.ACCEPTED,
    });
    const offerB = makeOffer({
      institute_id: instId,
      student_id: studentId,
      offer_number: "OFF-B",
      status: OFFER_STATUS.DECLINED,
    });

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.find = async () => [offerA, offerB];
    tbl_joining_status.find = async () => [
      {
        _id: oid(),
        offer_id: offerA._id,
        student_id: studentId,
        status: JOINING_STATUS.EXPECTED,
        verified: false,
      },
    ];

    const studentView = await getStudentJoiningOverview({
      userId: String(studentId),
      role: "Student",
    });
    assert.equal(studentView.items.length, 2);
    assert.equal(studentView.items[0].joining_eligible, true);
    assert.equal(studentView.items[0].joining_status.status, JOINING_STATUS.EXPECTED);
    assert.equal(studentView.items[1].joining_eligible, false);
    assert.equal(studentView.items[1].joining_status, null);

    const dashboard = await listJoiningStatusesDashboard(
      {},
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(dashboard.summary.offers_accepted, 1);
    assert.equal(dashboard.summary.expected, 1);
    assert.equal(dashboard.summary.joined, 0);
  });

  test("7. Security & Concurrency: blocks cross-institute TPO, cross-student IDOR, and version conflicts", async () => {
    const instA = oid();
    const instB = oid();
    const tpoB = oid();
    const otherStudent = oid();
    const offer = makeOffer({ institute_id: instA });

    tbl_offer.findById = async () => offer;
    tbl_tpo.findById = async () => ({ _id: tpoB, institute_id: instB });

    await assert.rejects(
      () => getJoiningStatusByOffer(String(offer._id), { userId: String(tpoB), role: "TPO" }),
      (err) => err.statusCode === 403,
    );

    await assert.rejects(
      () =>
        getJoiningStatusByOffer(String(offer._id), {
          userId: String(otherStudent),
          role: "Student",
        }),
      (err) => err.statusCode === 403,
    );

    tbl_tpo.findById = async () => ({ _id: oid(), institute_id: instA });
    tbl_joining_status.findOne = async () => ({
      _id: oid(),
      offer_id: offer._id,
      status: JOINING_STATUS.EXPECTED,
      version: 3,
    });
    await assert.rejects(
      () =>
        updateJoiningStatus(
          String(offer._id),
          { status: JOINING_STATUS.JOINED, joining_date: "2026-07-01", expected_version: 2 },
          { userId: String(oid()), role: "TPO" },
        ),
      (err) => err.statusCode === 409 && err.code === "CONCURRENT_JOINING_CONFLICT",
    );
  });
});
