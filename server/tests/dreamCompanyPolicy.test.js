import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_company from "../src/modules/company/company.model.js";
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
  activatePolicy,
  assignDreamCompany,
  createPolicy,
  evaluateDreamCompanyPolicy,
  getDreamPolicyReport,
  getStudentDreamState,
  overridePolicyDecision,
  updatePolicy,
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
  policyFindById: tbl_dream_company_policy.findById,
  policyCreate: tbl_dream_company_policy.create,
  policyUpdateMany: tbl_dream_company_policy.updateMany,
  entryFind: tbl_dream_company_entry.find,
  entryFindOneAndUpdate: tbl_dream_company_entry.findOneAndUpdate,
  evalFind: tbl_dream_policy_evaluation.find,
  evalFindOne: tbl_dream_policy_evaluation.findOne,
  evalCreate: tbl_dream_policy_evaluation.create,
  companyFindById: tbl_company.findById,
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
  tbl_dream_company_policy.findById = originals.policyFindById;
  tbl_dream_company_policy.create = originals.policyCreate;
  tbl_dream_company_policy.updateMany = originals.policyUpdateMany;
  tbl_dream_company_entry.find = originals.entryFind;
  tbl_dream_company_entry.findOneAndUpdate = originals.entryFindOneAndUpdate;
  tbl_dream_policy_evaluation.find = originals.evalFind;
  tbl_dream_policy_evaluation.findOne = originals.evalFindOne;
  tbl_dream_policy_evaluation.create = originals.evalCreate;
  tbl_company.findById = originals.companyFindById;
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

describe("S8-07 Dream Company Policy", () => {
  test("1. Policy lifecycle, versioning, and institute-scoped company designation", async () => {
    stubInfra();
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    const companyId = oid();

    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    tbl_company.findById = async () => ({ _id: companyId, company_name: "DreamCorp" });

    let savedPolicy = null;
    tbl_dream_company_policy.create = async (doc) => {
      savedPolicy = {
        _id: oid(),
        ...doc,
        save: async function () {
          return this;
        },
      };
      return savedPolicy;
    };
    tbl_dream_company_policy.findById = async () => savedPolicy;
    tbl_dream_company_policy.updateMany = async () => ({ modifiedCount: 0 });
    tbl_dream_company_entry.findOneAndUpdate = async (_q, u) => ({
      _id: oid(),
      ...u.$setOnInsert,
      ...u.$set,
    });

    const created = await createPolicy(
      { policy_name: "2026 Placement Policy", job_scope: "FULL_TIME_ONLY" },
      { userId: String(tpoA), role: "TPO" },
    );
    assert.equal(created.version, 1);
    assert.equal(created.status, DREAM_POLICY_STATUS.DRAFT);

    const updated = await updatePolicy(
      String(created._id),
      { rules: { package_threshold_enabled: true, package_threshold_ctc: 1500000 } },
      { userId: String(tpoA), role: "TPO" },
    );
    assert.equal(updated.version, 2);

    const activated = await activatePolicy(String(created._id), {
      userId: String(tpoA),
      role: "TPO",
    });
    assert.equal(activated.status, DREAM_POLICY_STATUS.ACTIVE);
    assert.equal(activated.enabled, true);

    const entry = await assignDreamCompany(
      { policy_id: String(created._id), company_id: String(companyId), priority: 1 },
      { userId: String(tpoA), role: "TPO" },
    );
    assert.equal(String(entry.institute_id), String(instA));
    assert.equal(entry.priority, 1);

    // Institute B has no active policy, so same company is NORMAL for Institute B
    tbl_dream_company_policy.find = async ({ institute_id }) =>
      String(institute_id) === String(instA) ? [activated] : [];
    tbl_dream_company_entry.find = async () => [entry];
    tbl_offer.find = async () => [];

    const evalB = await evaluateDreamCompanyPolicy({
      offer: { _id: oid(), institute_id: instB, company_id: companyId, student_id: oid() },
      persist: false,
    });
    assert.equal(evalB.policyApplied, false);
    assert.equal(evalB.companyType, DREAM_COMPANY_CLASSIFICATION.NORMAL);
  });

  test("2. Package-based classification uses S8-02 package_breakdown and respects effective dates", async () => {
    stubInfra();
    const instId = oid();
    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 3,
      job_scope: "FULL_TIME_ONLY",
      effective_from: new Date("2026-01-01"),
      effective_to: new Date("2026-12-31"),
      rules: {
        package_threshold_enabled: true,
        package_threshold_ctc: 1800000,
        max_dream_offers_accepted: 1,
      },
    };

    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [];
    tbl_offer.find = async () => [];

    const highOffer = {
      _id: oid(),
      institute_id: instId,
      company_id: oid(),
      student_id: oid(),
      employment_type: "FULL_TIME",
      package_breakdown: { total_ctc: 2000000 },
    };

    const activeEval = await evaluateDreamCompanyPolicy({
      offer: highOffer,
      atDate: new Date("2026-06-01"),
      persist: false,
    });
    assert.equal(activeEval.policyApplied, true);
    assert.equal(activeEval.companyType, DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY);
    assert.equal(activeEval.policyVersion, 3);

    const expiredEval = await evaluateDreamCompanyPolicy({
      offer: highOffer,
      atDate: new Date("2027-02-01"),
      persist: false,
    });
    assert.equal(expiredEval.policyApplied, false);
  });

  test("3. Dream offer acceptance supersedes prior accepted Normal offer & blocks subsequent offers", async () => {
    stubInfra();
    const instId = oid();
    const studentId = oid();
    const normalCompany = oid();
    const dreamCompany = oid();
    const normalOfferId = oid();
    const dreamOfferId = oid();
    const thirdOfferId = oid();

    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 1,
      job_scope: "FULL_TIME_ONLY",
      rules: {
        max_dream_offers_accepted: 1,
        allow_dream_after_normal_accept: true,
        block_lower_priority_after_dream_accept: true,
        supersede_action: OFFER_STATUS.WITHDRAWN,
      },
    };
    const dreamEntry = {
      _id: oid(),
      institute_id: instId,
      policy_id: policy._id,
      company_id: dreamCompany,
      classification: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      priority: 1,
      active: true,
    };

    const store = {
      [String(normalOfferId)]: {
        _id: normalOfferId,
        institute_id: instId,
        company_id: normalCompany,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-NORMAL",
        job_title: "Analyst",
        status: OFFER_STATUS.ACCEPTED,
        response_status: OFFER_RESPONSE_STATUS.ACCEPTED,
        offer_version: 2,
        response_history: [],
      },
      [String(dreamOfferId)]: {
        _id: dreamOfferId,
        institute_id: instId,
        company_id: dreamCompany,
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-DREAM",
        job_title: "SDE-1",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
      [String(thirdOfferId)]: {
        _id: thirdOfferId,
        institute_id: instId,
        company_id: oid(),
        application_id: oid(),
        placement_drive_id: oid(),
        job_id: oid(),
        student_id: studentId,
        offer_number: "OFF-THIRD",
        job_title: "QA",
        status: OFFER_STATUS.SENT,
        response_status: OFFER_RESPONSE_STATUS.PENDING,
        offer_version: 1,
        response_history: [],
      },
    };

    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [dreamEntry];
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

    const accepted = await acceptOffer(
      String(dreamOfferId),
      {},
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(accepted.offer.status, OFFER_STATUS.ACCEPTED);
    assert.equal(store[String(normalOfferId)].status, OFFER_STATUS.WITHDRAWN);
    assert.equal(
      store[String(normalOfferId)].response_history[0].action,
      "OFFER_SUPERSEDED_BY_DREAM_POLICY",
    );

    // Now attempting to accept third offer must be blocked by Dream Company Policy
    await assert.rejects(
      () =>
        acceptOffer(
          String(thirdOfferId),
          {},
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 409 && err.code === "DREAM_POLICY_BLOCKED",
    );
  });

  test("4. Joining Status integration: blocks new offers once student has JOINED a Dream Company", async () => {
    stubInfra();
    const instId = oid();
    const studentId = oid();
    const dreamCompany = oid();
    const joinedOfferId = oid();

    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 1,
      job_scope: "FULL_TIME_ONLY",
      rules: { block_new_offers_after_dream_joined: true },
    };
    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [
      {
        _id: oid(),
        policy_id: policy._id,
        company_id: dreamCompany,
        classification: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
        priority: 1,
        active: true,
      },
    ];
    tbl_offer.find = async () => [
      {
        _id: joinedOfferId,
        institute_id: instId,
        company_id: dreamCompany,
        student_id: studentId,
        status: OFFER_STATUS.ACCEPTED,
      },
    ];
    tbl_joining_status.find = async () => [
      { offer_id: joinedOfferId, status: JOINING_STATUS.JOINED },
    ];

    const evalResult = await evaluateDreamCompanyPolicy({
      offer: { _id: oid(), institute_id: instId, company_id: oid(), student_id: studentId },
      checkpoint: "OFFER_ACCEPTANCE",
      persist: false,
    });
    assert.equal(evalResult.allowed, false);
    assert.match(evalResult.reason, /already joined a Dream Company/i);

    const state = await getStudentDreamState(String(studentId), {
      userId: String(studentId),
      role: "Student",
      instituteId: String(instId),
    });
    assert.equal(state.state, "DREAM_COMPANY_JOINED");
  });

  test("5. Controlled Policy Override (TPO only) allows previously blocked offer & generates report", async () => {
    stubInfra();
    const instId = oid();
    const instB = oid();
    const tpoId = oid();
    const studentId = oid();
    const dreamOfferId = oid();
    const secondDreamOfferId = oid();

    const policy = {
      _id: oid(),
      institute_id: instId,
      status: DREAM_POLICY_STATUS.ACTIVE,
      enabled: true,
      version: 1,
      job_scope: "FULL_TIME_ONLY",
      rules: { max_dream_offers_accepted: 1, block_lower_priority_after_dream_accept: true },
    };
    const dreamComp1 = oid();
    const dreamComp2 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_dream_company_policy.find = async () => [policy];
    tbl_dream_company_entry.find = async () => [
      { _id: oid(), policy_id: policy._id, company_id: dreamComp1, priority: 1, active: true },
      { _id: oid(), policy_id: policy._id, company_id: dreamComp2, priority: 2, active: true },
    ];

    const secondOffer = {
      _id: secondDreamOfferId,
      institute_id: instId,
      company_id: dreamComp2,
      application_id: oid(),
      placement_drive_id: oid(),
      student_id: studentId,
      offer_number: "OFF-DREAM-2",
      status: OFFER_STATUS.SENT,
    };
    tbl_offer.findById = async () => secondOffer;
    tbl_offer.find = async () => [
      {
        _id: dreamOfferId,
        institute_id: instId,
        company_id: dreamComp1,
        student_id: studentId,
        status: OFFER_STATUS.ACCEPTED,
      },
      secondOffer,
    ];

    // Student cannot override
    await assert.rejects(
      () =>
        overridePolicyDecision(
          { offer_id: String(secondDreamOfferId), reason: "Self override attempt" },
          { userId: String(studentId), role: "Student" },
        ),
      (err) => err.statusCode === 403,
    );

    const overrideDoc = await overridePolicyDecision(
      { offer_id: String(secondDreamOfferId), reason: "Dean approved exceptional upgrade" },
      { userId: String(tpoId), role: "TPO" },
    );
    assert.equal(overrideDoc.approved_result, true);
    assert.equal(overrideDoc.original_policy_result.allowed, false);

    // With override present, evaluation now allows acceptance
    tbl_dream_policy_evaluation.findOne = async () => overrideDoc;
    const evalAfter = await evaluateDreamCompanyPolicy({
      offer: secondOffer,
      checkpoint: "OFFER_ACCEPTANCE",
      persist: false,
    });
    assert.equal(evalAfter.allowed, true);
    assert.equal(evalAfter.overridden, true);

    // Cross-institute report blocked
    await assert.rejects(
      () => getDreamPolicyReport({ institute_id: String(instB) }, { userId: String(tpoId), role: "TPO" }),
      (err) => err.statusCode === 403,
    );

    tbl_dream_policy_evaluation.find = async () => [overrideDoc];
    const report = await getDreamPolicyReport({}, { userId: String(tpoId), role: "TPO" });
    assert.equal(report.total_dream_companies, 2);
    assert.equal(report.dream_offers_accepted, 1);
    assert.equal(report.policy_overrides, 1);
  });
});
