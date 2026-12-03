import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_letter from "../src/modules/offer/offerLetter.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_round_history from "../src/modules/interview/roundHistoryEvent.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import tbl_dream_company_policy, {
  tbl_dream_company_entry,
  tbl_dream_policy_evaluation,
} from "../src/modules/offer/dreamCompanyPolicy.model.js";
import {
  evaluateDreamCompanyPolicy,
  getDreamPolicyReport,
  getStudentDreamState,
} from "../src/modules/offer/dreamCompanyPolicy.service.js";
import { acceptOffer } from "../src/modules/offer/offerResponse.service.js";
import {
  DREAM_COMPANY_CLASSIFICATION,
  DREAM_POLICY_STATUS,
  JOINING_STATUS,
  OFFER_LETTER_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
} from "../src/utils/constants.js";

const originals = {
  policyFind: tbl_dream_company_policy.find,
  entryFind: tbl_dream_company_entry.find,
  evalFind: tbl_dream_policy_evaluation.find,
  evalFindOne: tbl_dream_policy_evaluation.findOne,
  evalCreate: tbl_dream_policy_evaluation.create,
  offerFind: tbl_offer.find,
  offerFindOne: tbl_offer.findOne,
  offerFindById: tbl_offer.findById,
  offerFindOneAndUpdate: tbl_offer.findOneAndUpdate,
  letterFindOne: tbl_offer_letter.findOne,
  joiningFind: tbl_joining_status.find,
  tpoFindById: tbl_tpo.findById,
  auditCreate: tbl_audit_log.create,
  roundHistoryCreate: tbl_round_history.create,
  roundHistoryFindOne: tbl_round_history.findOne,
  roundHistoryFindOneAndUpdate: tbl_round_history.findOneAndUpdate,
  notifFindOneAndUpdate: Notification.findOneAndUpdate,
};

afterEach(() => {
  tbl_dream_company_policy.find = originals.policyFind;
  tbl_dream_company_entry.find = originals.entryFind;
  tbl_dream_policy_evaluation.find = originals.evalFind;
  tbl_dream_policy_evaluation.findOne = originals.evalFindOne;
  tbl_dream_policy_evaluation.create = originals.evalCreate;
  tbl_offer.find = originals.offerFind;
  tbl_offer.findOne = originals.offerFindOne;
  tbl_offer.findById = originals.offerFindById;
  tbl_offer.findOneAndUpdate = originals.offerFindOneAndUpdate;
  tbl_offer_letter.findOne = originals.letterFindOne;
  tbl_joining_status.find = originals.joiningFind;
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

function stubInfra() {
  tbl_audit_log.create = async (doc) => doc;
  tbl_round_history.create = async (doc) => doc;
  tbl_round_history.findOne = async () => null;
  tbl_round_history.findOneAndUpdate = async (_q, u) => u?.$setOnInsert || u || {};
  Notification.findOneAndUpdate = async (_q, u) => u?.$setOnInsert || {};
  tbl_dream_policy_evaluation.create = async (doc) => ({ _id: oid(), ...doc });
  tbl_dream_policy_evaluation.findOne = async () => null;
  tbl_joining_status.find = async () => [];
}

describe("S8-08 Super Dream Company Policy", () => {
  test("1. Package-based classification distinguishes NORMAL, DREAM_COMPANY, and SUPER_DREAM", async () => {
    stubInfra();
    const instId = oid();
    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 2,
      job_scope: "FULL_TIME_ONLY",
      rules: {
        package_threshold_enabled: true,
        package_threshold_ctc: 1200000,
        super_dream_package_threshold_enabled: true,
        super_dream_package_threshold_ctc: 2500000,
      },
    };
    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [];
    tbl_offer.find = async () => [];

    const normalEval = await evaluateDreamCompanyPolicy({
      offer: { _id: oid(), institute_id: instId, company_id: oid(), student_id: oid(), package_breakdown: { total_ctc: 800000 } },
      persist: false,
    });
    const dreamEval = await evaluateDreamCompanyPolicy({
      offer: { _id: oid(), institute_id: instId, company_id: oid(), student_id: oid(), package_breakdown: { total_ctc: 1500000 } },
      persist: false,
    });
    const superDreamEval = await evaluateDreamCompanyPolicy({
      offer: { _id: oid(), institute_id: instId, company_id: oid(), student_id: oid(), package_breakdown: { total_ctc: 3200000 } },
      persist: false,
    });

    assert.equal(normalEval.companyType, DREAM_COMPANY_CLASSIFICATION.NORMAL);
    assert.equal(dreamEval.companyType, DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY);
    assert.equal(superDreamEval.companyType, DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM);
  });

  test("2. Super Dream acceptance supersedes accepted Dream offer & blocks subsequent lower-tier/duplicate Super Dream", async () => {
    stubInfra();
    const instId = oid();
    const studentId = oid();
    const dreamComp = oid();
    const superComp1 = oid();
    const superComp2 = oid();
    const normalComp = oid();

    const dreamOfferId = oid();
    const superOffer1Id = oid();
    const superOffer2Id = oid();
    const normalOfferId = oid();

    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 1,
      job_scope: "FULL_TIME_ONLY",
      rules: {
        max_dream_offers_accepted: 1,
        max_super_dream_offers_accepted: 1,
        allow_super_dream_after_dream_accept: true,
        block_lower_tier_after_super_dream_accept: true,
        supersede_action: OFFER_STATUS.WITHDRAWN,
      },
    };

    const entries = [
      { _id: oid(), policy_id: policy._id, company_id: dreamComp, classification: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY, priority: 2, active: true },
      { _id: oid(), policy_id: policy._id, company_id: superComp1, classification: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM, priority: 1, active: true },
      { _id: oid(), policy_id: policy._id, company_id: superComp2, classification: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM, priority: 1, active: true },
    ];

    const store = {
      [String(dreamOfferId)]: {
        _id: dreamOfferId,
        institute_id: instId,
        company_id: dreamComp,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-DREAM",
        job_title: "SDE",
        status: OFFER_STATUS.ACCEPTED,
        response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
        offer_version: 2,
        response_history: [],
      },
      [String(superOffer1Id)]: {
        _id: superOffer1Id,
        institute_id: instId,
        company_id: superComp1,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-SUPER-1",
        job_title: "Principal SDE",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
      [String(superOffer2Id)]: {
        _id: superOffer2Id,
        institute_id: instId,
        company_id: superComp2,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-SUPER-2",
        job_title: "Staff SDE",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
      [String(normalOfferId)]: {
        _id: normalOfferId,
        institute_id: instId,
        company_id: normalComp,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-NORMAL",
        job_title: "QA",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
    };

    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => entries;
    tbl_offer.find = async () => Object.values(store);
    tbl_offer.findById = async (id) => store[String(id)] || null;
    tbl_offer.findOne = async (q) => {
      if (q?.status === OFFER_STATUS.ACCEPTED) {
        return (
          Object.values(store).find(
            (o) =>
              o.status === OFFER_STATUS.ACCEPTED &&
              (!q._id?.$ne || String(o._id) !== String(q._id.$ne)),
          ) || null
        );
      }
      return null;
    };
    tbl_offer.findOneAndUpdate = async (query, update) => {
      const target = store[String(query._id)];
      if (!target) return null;
      Object.assign(target, update.$set);
      target.offer_version += 1;
      if (update.$push?.response_history) {
        target.response_history.push(update.$push.response_history);
      }
      return target;
    };
    tbl_offer_letter.findOne = async ({ offer_id }) => ({
      _id: oid(),
      offer_id,
      status: OFFER_LETTER_STATUS.ISSUED,
      save: async function () {
        return this;
      },
    });

    const acceptedSuper = await acceptOffer(
      String(superOffer1Id),
      {},
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(acceptedSuper.offer.status, OFFER_STATUS.ACCEPTED);
    assert.equal(store[String(dreamOfferId)].status, OFFER_STATUS.WITHDRAWN);

    // Lower-tier Normal offer blocked
    await assert.rejects(
      () =>
        acceptOffer(
          String(normalOfferId),
          {},
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 409 && err.code === "DREAM_POLICY_BLOCKED",
    );

    // Second Super Dream offer blocked
    await assert.rejects(
      () =>
        acceptOffer(
          String(superOffer2Id),
          {},
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 409 && err.code === "DREAM_POLICY_BLOCKED",
    );
  });

  test("3. Joining Status integration & reporting track Super Dream offers cleanly", async () => {
    stubInfra();
    const instId = oid();
    const tpoId = oid();
    const studentId = oid();
    const superComp = oid();
    const superOfferId = oid();

    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 1,
      job_scope: "FULL_TIME_ONLY",
      rules: { block_new_offers_after_super_dream_joined: true },
    };

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [
      {
        _id: oid(),
        policy_id: policy._id,
        company_id: superComp,
        classification: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        priority: 1,
        active: true,
      },
    ];
    tbl_offer.find = async () => [
      {
        _id: superOfferId,
        institute_id: instId,
        company_id: superComp,
        student_id: studentId,
        status: OFFER_STATUS.ACCEPTED,
      },
    ];
    tbl_joining_status.find = async () => [
      { offer_id: superOfferId, status: JOINING_STATUS.JOINED },
    ];
    tbl_dream_policy_evaluation.find = async () => [];

    const state = await getStudentDreamState(String(studentId), {
      userId: String(studentId),
      role: "Student",
      instituteId: String(instId),
    });
    assert.equal(state.state, "SUPER_DREAM_OFFER_JOINED");

    const report = await getDreamPolicyReport({}, { userId: String(tpoId), role: "TPO" });
    assert.equal(report.total_super_dream_companies, 1);
    assert.equal(report.super_dream_offers_accepted, 1);
    assert.equal(report.super_dream_offers_joined, 1);
  });
});
